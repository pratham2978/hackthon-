import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import {
  blindIndex,
  decrypt,
  encrypt,
  hashPassword,
  keyFromEnv,
  verifyPassword,
} from "../lib/crypto.js";
import { readSession } from "../lib/session.js";
import {
  BusyPeriod,
  Login,
  LoginToken,
  ReminderSent,
  Score,
  Send,
  User,
  UserEvent,
} from "../models/index.js";

const TOKEN_TTL_MS = 15 * 60_000;
const VERIFY_TTL_MS = 24 * 60 * 60_000;
const RESEND_GAP_MS = 60_000;
const HOUR_MS = 3_600_000;
const MAX_TOKENS_PER_HOUR = () => Number(process.env.LOGIN_TOKENS_PER_HOUR) || 200;
export const MAX_TOKENS_PER_IP_PER_HOUR = 20;
const MAX_NEXT_LEN = 2000;
const MAX_NAME_LEN = 40;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

// Serialize startEmailLogin rate-limit checks in-process so parallel requests cannot race.
let startQueue = Promise.resolve();
function serializeStart(fn) {
  const run = startQueue.then(fn, fn);
  startQueue = run.catch(() => {});
  return run;
}

export function safeNext(value) {
  if (!value || value.length > MAX_NEXT_LEN) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || /[^\x20-\x7e]/.test(value)) return "/";
  return value;
}

export function normaliseEmail(raw) {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL_SHAPE.test(email) ? email : null;
}

export function cleanDisplayName(raw) {
  if (typeof raw !== "string") return null;
  const name = Array.from(raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim())
    .slice(0, MAX_NAME_LEN)
    .join("")
    .trim();
  return name === "" ? null : name;
}

export function sessionSecret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

export function sessionFromRequest(req) {
  return readSession(req.headers.cookie ?? null, sessionSecret());
}

export async function grantAdminIfListed(uid, emailHash) {
  const listed = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (listed.length === 0) return;
  const key = keyFromEnv();
  if (listed.some((a) => blindIndex(a, key) === emailHash)) {
    await User.updateOne({ _id: uid, isAdmin: { $ne: true } }, { $set: { isAdmin: true } });
  }
}

export async function recordLogin(uid, method) {
  const now = new Date();
  await Promise.all([
    Login.create({ userId: uid, method, at: now }),
    User.updateOne({ _id: uid }, { $set: { lastLoginAt: now } }),
  ]);
}

async function userForEmail(emailHash, emailEnc, name, markVerified = true) {
  const existing = await User.findOne({ emailHash }).select("_id").lean();
  if (existing) {
    if (markVerified) {
      await User.updateOne({ _id: existing._id, emailVerified: { $ne: true } }, { $set: { emailVerified: true } });
    }
    return { uid: existing._id.toString(), isNew: false };
  }
  if (!emailEnc) return null;
  try {
    const created = await User.create({
      name: name || "Member",
      emailHash,
      emailEnc,
      emailVerified: markVerified,
    });
    return {
      uid: created._id.toString(),
      isNew: true,
      email: decrypt(emailEnc, keyFromEnv()),
      name: created.name,
    };
  } catch (err) {
    if (err?.code === 11000) {
      const raced = await User.findOne({ emailHash }).select("_id").lean();
      return raced ? { uid: raced._id.toString(), isNew: false } : null;
    }
    throw err;
  }
}

export async function startEmailLogin(
  email,
  { send, now = Date.now(), origin, next = null, ip = null, name = undefined },
) {
  const normalised = normaliseEmail(email);
  if (!normalised) return;
  const key = keyFromEnv();
  const emailHash = blindIndex(normalised, key);
  const ipHash = ip ? blindIndex(ip, key) : null;
  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);

  const inserted = await serializeStart(async () => {
    const nowDate = new Date(now);
    const recentEmail = await LoginToken.exists({
      emailHash,
      purpose: "magic",
      createdAt: { $gt: new Date(now - RESEND_GAP_MS) },
    });
    if (recentEmail) return false;

    const hourAgo = new Date(now - HOUR_MS);
    const totalHour = await LoginToken.countDocuments({ createdAt: { $gt: hourAgo } });
    if (totalHour >= MAX_TOKENS_PER_HOUR()) return false;

    if (ipHash) {
      const ipHour = await LoginToken.countDocuments({ ipHash, createdAt: { $gt: hourAgo } });
      if (ipHour >= MAX_TOKENS_PER_IP_PER_HOUR) return false;
    }

    await LoginToken.create({
      emailHash,
      emailEnc: encrypt(normalised, key),
      tokenHash,
      purpose: "magic",
      expiresAt: new Date(now + TOKEN_TTL_MS),
      createdAt: nowDate,
      ipHash,
      name: cleanDisplayName(name),
    });
    return true;
  });

  if (!inserted) return;
  const link = new URL("/api/auth/email/verify", origin);
  link.searchParams.set("token", token);
  const safe = safeNext(next);
  if (safe !== "/") link.searchParams.set("next", safe);
  try {
    await send(normalised, link.toString());
  } catch (err) {
    await LoginToken.deleteOne({ tokenHash });
    throw err;
  }
}

export async function peekEmailToken(token, now = Date.now(), purpose = "magic") {
  if (typeof token !== "string" || token.length === 0 || token.length > 200) return false;
  const found = await LoginToken.exists({
    tokenHash: sha256(token),
    purpose,
    usedAt: null,
    expiresAt: { $gte: new Date(now) },
  });
  return Boolean(found);
}

export async function finishEmailLogin(token, now = Date.now()) {
  if (typeof token !== "string" || token.length === 0 || token.length > 200) return null;
  const used = await LoginToken.findOneAndUpdate(
    {
      tokenHash: sha256(token),
      purpose: "magic",
      usedAt: null,
      expiresAt: { $gte: new Date(now) },
    },
    { $set: { usedAt: new Date(now) } },
    { new: true },
  ).lean();
  if (!used) return null;

  const user = await userForEmail(used.emailHash, used.emailEnc, used.name ?? "Member", true);
  if (!user) return null;
  await grantAdminIfListed(user.uid, used.emailHash);
  await recordLogin(user.uid, "email");
  return user;
}

/**
 * Native MongoDB email + password sign-up (replaces Supabase Auth).
 * When `sendVerify` is provided (SMTP configured), requires clicking email verification link;
 * otherwise signs the user in immediately for smooth local development.
 */
export async function signupWithPassword({
  rawEmail,
  password,
  name,
  origin,
  sendVerify,
  now = Date.now(),
}) {
  const email = normaliseEmail(rawEmail);
  if (!email) return { ok: false, status: 400, error: "Enter a valid email address." };
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return { ok: false, status: 400, error: "Use 8 to 128 characters for the password." };
  }
  const key = keyFromEnv();
  const emailHash = blindIndex(email, key);
  const existing = await User.findOne({ emailHash }).select("_id").lean();
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: "Could not create that account. Try signing in or resetting your password.",
    };
  }

  const pwHash = await hashPassword(password);
  const displayName = cleanDisplayName(name) ?? "Member";
  const emailEnc = encrypt(email, key);
  const needsVerification = typeof sendVerify === "function";

  let created;
  try {
    created = await User.create({
      name: displayName,
      emailHash,
      emailEnc,
      emailVerified: !needsVerification,
      passwordHash: pwHash,
    });
  } catch (err) {
    if (err?.code === 11000) {
      return {
        ok: false,
        status: 409,
        error: "Could not create that account. Try signing in or resetting your password.",
      };
    }
    throw err;
  }

  const uid = created._id.toString();
  await grantAdminIfListed(uid, emailHash);

  if (needsVerification) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = sha256(token);
    await LoginToken.create({
      emailHash,
      emailEnc,
      tokenHash,
      purpose: "verify",
      expiresAt: new Date(now + VERIFY_TTL_MS),
      createdAt: new Date(now),
      name: displayName,
    });
    const link = new URL("/api/auth/password/verify", origin);
    link.searchParams.set("token", token);
    try {
      await sendVerify(email, link.toString());
    } catch (err) {
      await LoginToken.deleteOne({ tokenHash });
      await User.deleteOne({ _id: uid });
      throw err;
    }
    return { ok: true, needsVerification: true };
  }

  await recordLogin(uid, "email");
  return { ok: true, needsVerification: false, uid, isNew: true, email, name: displayName };
}

export async function verifyPasswordSignupToken(token, now = Date.now()) {
  if (typeof token !== "string" || token.length === 0 || token.length > 200) return null;
  const used = await LoginToken.findOneAndUpdate(
    {
      tokenHash: sha256(token),
      purpose: "verify",
      usedAt: null,
      expiresAt: { $gte: new Date(now) },
    },
    { $set: { usedAt: new Date(now) } },
    { new: true },
  ).lean();
  if (!used) return null;

  const user = await User.findOneAndUpdate(
    { emailHash: used.emailHash },
    { $set: { emailVerified: true } },
    { new: true },
  ).lean();
  if (!user) return null;

  const uid = user._id.toString();
  await grantAdminIfListed(uid, used.emailHash);
  await recordLogin(uid, "email");
  return {
    uid,
    isNew: true,
    email: user.emailEnc ? decrypt(user.emailEnc, keyFromEnv()) : undefined,
    name: user.name,
  };
}

export async function signinWithPassword(rawEmail, password, requireVerified = false) {
  const email = normaliseEmail(rawEmail);
  if (!email || typeof password !== "string" || !password) {
    return { ok: false, status: 401, error: "That email and password do not match." };
  }
  const key = keyFromEnv();
  const emailHash = blindIndex(email, key);
  const user = await User.findOne({ emailHash }).lean();
  if (!user || !user.passwordHash) {
    return { ok: false, status: 401, error: "That email and password do not match." };
  }
  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    return { ok: false, status: 401, error: "That email and password do not match." };
  }
  if (requireVerified && !user.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: "That email and password do not match, or the email is not confirmed yet.",
    };
  }
  const uid = user._id.toString();
  await grantAdminIfListed(uid, emailHash);
  await recordLogin(uid, "email");
  return { ok: true, uid };
}

export async function startPasswordReset({ rawEmail, origin, sendReset, now = Date.now() }) {
  const email = normaliseEmail(rawEmail);
  if (!email || typeof sendReset !== "function") return;
  const key = keyFromEnv();
  const emailHash = blindIndex(email, key);
  const user = await User.findOne({ emailHash }).select("_id").lean();
  if (!user) return;

  const recent = await LoginToken.exists({
    emailHash,
    purpose: "reset",
    createdAt: { $gt: new Date(now - RESEND_GAP_MS) },
  });
  if (recent) return;

  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  await LoginToken.create({
    emailHash,
    emailEnc: encrypt(email, key),
    tokenHash,
    purpose: "reset",
    expiresAt: new Date(now + TOKEN_TTL_MS),
    createdAt: new Date(now),
  });
  const link = new URL("/signin", origin);
  link.searchParams.set("reset_token", token);
  try {
    await sendReset(email, link.toString());
  } catch (err) {
    await LoginToken.deleteOne({ tokenHash });
    throw err;
  }
}

export async function finishPasswordReset(token, newPassword, now = Date.now()) {
  if (typeof token !== "string" || token.length === 0 || token.length > 200) {
    return { ok: false, error: "That reset link has expired or was already used." };
  }
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
    return { ok: false, error: "Use 8 to 128 characters for the password." };
  }
  const used = await LoginToken.findOneAndUpdate(
    {
      tokenHash: sha256(token),
      purpose: "reset",
      usedAt: null,
      expiresAt: { $gte: new Date(now) },
    },
    { $set: { usedAt: new Date(now) } },
    { new: true },
  ).lean();
  if (!used) {
    return { ok: false, error: "That reset link has expired or was already used." };
  }
  const pwHash = await hashPassword(newPassword);
  const user = await User.findOneAndUpdate(
    { emailHash: used.emailHash },
    { $set: { passwordHash: pwHash, emailVerified: true, sessionsValidAfter: new Date(now) } },
    { new: true },
  ).lean();
  if (!user) {
    return { ok: false, error: "Account not found." };
  }
  const uid = user._id.toString();
  await recordLogin(uid, "email");
  return { ok: true, uid };
}

export async function signInWithGoogle(rawEmail, name) {
  const email = normaliseEmail(rawEmail);
  if (!email) return null;
  const key = keyFromEnv();
  const emailHash = blindIndex(email, key);
  const user = await userForEmail(emailHash, encrypt(email, key), name, true);
  if (!user) return null;
  await grantAdminIfListed(user.uid, emailHash);
  await recordLogin(user.uid, "google");
  return user;
}

export async function findUser(uid, iat = Date.now()) {
  if (!mongoose.Types.ObjectId.isValid(uid)) return null;
  const r = await User.findById(uid)
    .select("name onboardedAt isAdmin sessionsValidAfter handle")
    .lean();
  if (!r) return null;
  if (r.sessionsValidAfter && iat < r.sessionsValidAfter.getTime()) return null;
  return {
    uid: r._id.toString(),
    name: r.name,
    onboarded: r.onboardedAt !== null && r.onboardedAt !== undefined,
    isAdmin: Boolean(r.isAdmin),
    handle: r.handle ?? null,
  };
}

export async function setDisplayName(uid, name) {
  await User.updateOne({ _id: uid }, { $set: { name } });
}

export async function revokeSessions(uid) {
  await User.updateOne({ _id: uid }, { $set: { sessionsValidAfter: new Date() } });
}

export async function deleteAccount(uid) {
  if (!mongoose.Types.ObjectId.isValid(uid)) return;
  await Promise.all([
    User.deleteOne({ _id: uid }),
    UserEvent.deleteMany({ userId: uid }),
    Score.deleteMany({ userId: uid }),
    ReminderSent.deleteMany({ userId: uid }),
    BusyPeriod.deleteMany({ userId: uid }),
    Login.deleteMany({ userId: uid }),
    Send.deleteMany({ userId: uid }),
  ]);
}
