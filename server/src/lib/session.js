import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "hr_session";
const MAX_AGE_S = 30 * 24 * 60 * 60;
const MAX_TOKEN_LEN = 512;
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

const sign = (body, secret) => createHmac("sha256", secret).update(body).digest();

function secureFlag() {
  const site = process.env.SITE_URL ?? "";
  return process.env.NODE_ENV === "production" || site.startsWith("https://") ? "; Secure" : "";
}

/** Token = base64url(JSON {uid, iat, exp}) + "." + base64url(HMAC-SHA256). */
export function signSession(payload, secret, now = Date.now()) {
  const uid = String(payload.uid);
  const body = Buffer.from(
    JSON.stringify({ uid, iat: now, exp: now + MAX_AGE_S * 1000 }),
  ).toString("base64url");
  return `${body}.${sign(body, secret).toString("base64url")}`;
}

export function readSession(cookieHeader, secret, now = Date.now()) {
  try {
    if (!cookieHeader) return null;
    const pair = cookieHeader
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${COOKIE}=`));
    if (!pair) return null;
    const token = pair.slice(COOKIE.length + 1);
    if (token.length > MAX_TOKEN_LEN) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const given = Buffer.from(sig, "base64url");
    const expected = sign(body, secret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (
      typeof data.uid !== "string" ||
      !OBJECT_ID_RE.test(data.uid) ||
      typeof data.exp !== "number" ||
      now > data.exp
    ) {
      return null;
    }
    return { uid: data.uid, iat: typeof data.iat === "number" ? data.iat : 0 };
  } catch {
    return null;
  }
}

export function sessionCookie(token) {
  return `${COOKIE}=${token}; HttpOnly${secureFlag()}; SameSite=Lax; Path=/; Max-Age=${MAX_AGE_S}`;
}

export function clearSessionCookie() {
  return `${COOKIE}=; HttpOnly${secureFlag()}; SameSite=Lax; Path=/; Max-Age=0`;
}
