import { createHmac, timingSafeEqual } from "node:crypto";
import { keyFromEnv } from "./crypto.js";

const OBJECT_ID_RE = /^([0-9a-fA-F]{24})\.([A-Za-z0-9_-]+)$/;

const mac = (uid) =>
  createHmac(
    "sha256",
    createHmac("sha256", keyFromEnv()).update("unsubscribe-v1").digest(),
  )
    .update(`unsub:${uid}`)
    .digest();

/** `<uid>.<base64url HMAC>`. No expiry: an email can be opened months later. */
export const unsubscribeToken = (uid) => {
  const id = String(uid);
  return `${id}.${mac(id).toString("base64url")}`;
};

/** Full unsubscribe URL for a site and user id, or null if siteUrl is missing. */
export function unsubscribeUrl(siteUrl, uid) {
  if (!siteUrl) return null;
  return `${siteUrl.replace(/\/+$/, "")}/api/auth/unsubscribe?token=${encodeURIComponent(unsubscribeToken(uid))}`;
}

/** The user id inside a valid token, or null. */
export function readUnsubscribeToken(token) {
  if (typeof token !== "string" || token.length > 120) return null;
  const m = OBJECT_ID_RE.exec(token);
  if (!m) return null;
  const uid = m[1];
  const given = Buffer.from(m[2], "base64url");
  const expected = mac(uid);
  return given.length === expected.length && timingSafeEqual(given, expected) ? uid : null;
}
