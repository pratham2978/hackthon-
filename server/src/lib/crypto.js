import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

function checkKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("encryption key must be exactly 32 bytes");
  }
}

/** AES-256-GCM. Format: "v1:<iv>:<tag>:<ciphertext>", each part base64, random 12-byte iv. */
export function encrypt(plain, key) {
  checkKey(key);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ct.toString("base64"),
  ].join(":");
}

/** Throws if the blob is malformed, tampered with, or the key is wrong. */
export function decrypt(blob, key) {
  checkKey(key);
  const parts = String(blob).split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("unsupported ciphertext format");
  }
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("malformed ciphertext");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(Buffer.from(parts[3], "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/** Deterministic lookup hash: hex HMAC-SHA256 of the trimmed, lower-cased value. */
export function blindIndex(value, key) {
  checkKey(key);
  return createHmac("sha256", key).update(String(value).trim().toLowerCase()).digest("hex");
}

/** Reads a base64 key from the environment; must decode to exactly 32 bytes. */
export function keyFromEnv(name = "ENCRYPTION_KEY") {
  const raw = process.env[name];
  if (!raw) throw new Error(`${name} is not set`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(`${name} must be base64 of exactly 32 bytes (got ${key.length})`);
  }
  return key;
}

/** Hashes a password with Node crypto.scrypt and a 16-byte random salt. */
export async function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new Error("password length invalid");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;
}

/** Constant-time verification of a password against a stored scrypt hash. */
export async function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const expected = Buffer.from(hexKey, "hex");
  const derived = Buffer.from(await scryptAsync(password, salt, 64));
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}
