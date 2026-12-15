import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { gcalLink, toIcsFeed } from "../src/lib/calendar.js";
import { blindIndex, decrypt, encrypt, hashPassword, verifyPassword } from "../src/lib/crypto.js";
import { isDiscordWebhook, redact } from "../src/lib/discordWebhook.js";
import { clearSessionCookie, readSession, sessionCookie, signSession } from "../src/lib/session.js";
import { readUnsubscribeToken, unsubscribeToken } from "../src/lib/unsubscribe.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VALID_UID = "67656e657261746564313233";

describe("crypto & password hashing", () => {
  it("encrypts and decrypts unicode and matches existing v1 ciphertext fixture", () => {
    const fixture = JSON.parse(
      fs.readFileSync(path.join(__dirname, "fixtures/crypto/ts_v1.json"), "utf8"),
    );
    const key = Buffer.from(fixture.key_b64, "base64");
    for (const c of fixture.cases) {
      expect(decrypt(c.blob, key)).toBe(c.plain);
      const rt = encrypt(c.plain, key);
      expect(decrypt(rt, key)).toBe(c.plain);
    }
    expect(blindIndex("  Debji@EXAMPLE.com ", key)).toBe(fixture.blind_index_email);
    expect(() => decrypt("v1:bad:tag:ct", key)).toThrow();
  });

  it("hashes and verifies passwords with scrypt", async () => {
    const hash = await hashPassword("super-secret-pass");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("super-secret-pass", hash)).toBe(true);
    expect(await verifyPassword("wrong-pass", hash)).toBe(false);
  });
});

describe("session", () => {
  const secret = "s".repeat(32);
  const DAY = 86_400_000;
  const cookie = (t) => `a=b; hr_session=${t}; c=d`;

  it("round trips ObjectId string uid", () => {
    const t = signSession({ uid: VALID_UID }, secret, 1000);
    expect(readSession(cookie(t), secret, 2000)).toEqual({ uid: VALID_UID, iat: 1000 });
  });

  it("rejects tampered signature, wrong secret, or expired token", () => {
    const t = signSession({ uid: VALID_UID }, secret, 1000);
    const bad = t.slice(0, -2) + (t.endsWith("AA") ? "BB" : "AA");
    expect(readSession(cookie(bad), secret, 2000)).toBeNull();
    expect(readSession(cookie(t), "x".repeat(32), 2000)).toBeNull();
    expect(readSession(cookie(t), secret, 1000 + 30 * DAY + 1)).toBeNull();
    const forgedBody = Buffer.from(JSON.stringify({ uid: VALID_UID, exp: 9e15 })).toString("base64url");
    const sig = createHmac("sha256", "other").update(forgedBody).digest("base64url");
    expect(readSession(cookie(`${forgedBody}.${sig}`), secret, 2000)).toBeNull();
  });

  it("sets HttpOnly SameSite=Lax cookie attributes", () => {
    expect(sessionCookie("tok")).toContain("hr_session=tok; HttpOnly");
    expect(sessionCookie("tok")).toContain("SameSite=Lax; Path=/; Max-Age=2592000");
    expect(clearSessionCookie()).toContain("hr_session=; HttpOnly");
  });
});

describe("unsubscribe & webhook SSRF guard", () => {
  it("round trips unsubscribe token and rejects tampered token", () => {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const tok = unsubscribeToken(VALID_UID);
    expect(readUnsubscribeToken(tok)).toBe(VALID_UID);
    expect(readUnsubscribeToken(`${VALID_UID}.tampered`)).toBeNull();
    expect(readUnsubscribeToken("123.abc")).toBeNull();
  });

  it("validates Discord webhook URLs strictly and redacts secrets", () => {
    expect(isDiscordWebhook("https://discord.com/api/webhooks/123456/abc_DEF-9")).toBe(true);
    expect(isDiscordWebhook("https://evil.com/api/webhooks/123/abc")).toBe(false);
    expect(isDiscordWebhook("https://discord.com/api/webhooks/123/abc?x=1")).toBe(false);
    expect(
      redact("https://discord.com/api/webhooks/123/secretToken?apikey=abc123&phone=%2B9199"),
    ).toBe("https://discord.com/api/webhooks/123/****?apikey=****&phone=****");
  });
});

describe("calendar", () => {
  it("builds Google Calendar links and RFC 5545 ICS feed in IST", () => {
    const link = gcalLink({
      title: "Pune AI Hack",
      startDate: "2026-10-15T18:30:00Z", // 2026-10-16 00:00 IST
      endDate: "2026-10-17T18:30:00Z", // 2026-10-18 00:00 IST
      city: "Pune",
      sources: [{ url: "https://devfolio.co/pune" }],
    });
    expect(link).toContain("dates=20261016%2F20261018");
    const ics = toIcsFeed([
      {
        id: VALID_UID,
        title: "Pune AI Hack",
        startDate: "2026-10-16",
        endDate: "2026-10-18",
        city: "Pune",
        sources: [{ url: "https://devfolio.co/pune" }],
      },
    ]);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261016");
    expect(ics).toContain("DTEND;VALUE=DATE:20261019");
    expect(ics).toContain(`UID:${VALID_UID}@hackradar`);
  });
});
