import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { User } from "../models/index.js";

const AUTHORIZE = "https://discord.com/oauth2/authorize";
const TOKEN_URL = "https://discord.com/api/oauth2/token";
const ME_URL = "https://discord.com/api/users/@me";
const TIMEOUT_MS = 8000;
const COOKIE = "hr_oauth";
const MAX_AGE_S = 600;
const MAX_COOKIE_LEN = 4096;
const MAX_NAME_LEN = 40;

export const discordConfigured = () =>
  Boolean(process.env.DISCORD_CLIENT_ID) && Boolean(process.env.DISCORD_CLIENT_SECRET);

function secureFlag() {
  const site = process.env.SITE_URL ?? "";
  return process.env.NODE_ENV === "production" || site.startsWith("https://") ? "; Secure" : "";
}

export function authorizeUrl(state, redirectUri) {
  const u = new URL(AUTHORIZE);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", process.env.DISCORD_CLIENT_ID ?? "");
  u.searchParams.set("scope", "identify");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("prompt", "none");
  return u.toString();
}

export async function exchangeCode(code, redirectUri, fetchImpl = fetch) {
  const fail = () => new Error("discord exchange failed");
  try {
    const tokenRes = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID ?? "",
        client_secret: process.env.DISCORD_CLIENT_SECRET ?? "",
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!tokenRes.ok) throw fail();
    const token = await tokenRes.json();
    if (typeof token.access_token !== "string" || !token.access_token) throw fail();
    const meRes = await fetchImpl(ME_URL, {
      headers: { authorization: `Bearer ${token.access_token}`, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!meRes.ok) throw fail();
    const me = await meRes.json();
    if (typeof me.id !== "string" || !/^\d{1,32}$/.test(me.id)) throw fail();
    if (typeof me.username !== "string" || !me.username) throw fail();
    return { discordId: me.id, username: me.username };
  } catch {
    throw fail();
  }
}

const cleanName = (s) =>
  Array.from(String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim())
    .slice(0, MAX_NAME_LEN)
    .join("") || "Member";

export async function upsertUserByDiscord(p) {
  const existing = await User.findOne({ discordUserId: p.discordId }).select("_id").lean();
  if (existing) return { uid: existing._id.toString(), isNew: false };
  try {
    const created = await User.create({
      name: cleanName(p.username),
      discordUserId: p.discordId,
    });
    return { uid: created._id.toString(), isNew: true };
  } catch (err) {
    if (err?.code === 11000) {
      const raced = await User.findOne({ discordUserId: p.discordId }).select("_id").lean();
      if (raced) return { uid: raced._id.toString(), isNew: false };
    }
    throw err;
  }
}

const sign = (body, secret) => createHmac("sha256", secret).update(body).digest();

export const newState = () => randomBytes(32).toString("base64url");

export function oauthCookie(state, next, secret, path = "/api/auth/discord") {
  const body = Buffer.from(JSON.stringify({ state, next })).toString("base64url");
  return `${COOKIE}=${body}.${sign(body, secret).toString("base64url")}; HttpOnly${secureFlag()}; SameSite=Lax; Path=${path}; Max-Age=${MAX_AGE_S}`;
}

export const clearOauthCookie = (path = "/api/auth/discord") =>
  `${COOKIE}=; HttpOnly${secureFlag()}; SameSite=Lax; Path=${path}; Max-Age=0`;

export function readOauthCookie(cookieHeader, secret) {
  try {
    if (!cookieHeader) return null;
    const pair = cookieHeader
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${COOKIE}=`));
    if (!pair) return null;
    const token = pair.slice(COOKIE.length + 1);
    if (token.length > MAX_COOKIE_LEN) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const given = Buffer.from(parts[1], "base64url");
    const expected = sign(parts[0], secret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const data = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (typeof data.state !== "string" || typeof data.next !== "string") return null;
    return { state: data.state, next: data.next };
  } catch {
    return null;
  }
}

export function sameState(a, b) {
  const x = createHmac("sha256", "cmp").update(a).digest();
  const y = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(x, y);
}
