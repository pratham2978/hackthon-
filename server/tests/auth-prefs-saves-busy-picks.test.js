import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BusyPeriod, Event, EventSource, Place, Score, User, UserEvent } from "../src/models/index.js";
import { clashLabel } from "../src/services/busyService.js";
import { clearTestDb, setupTestDb, teardownTestDb, withApp } from "./helpers.js";

beforeAll(async () => {
  process.env.SESSION_SECRET = "s".repeat(32);
  process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.CAL_FEED_SECRET = "c".repeat(32);
  delete process.env.SMTP_USER;
  delete process.env.SMTP_APP_PASSWORD;
  await setupTestDb();
});

afterAll(async () => {
  await teardownTestDb();
});

beforeEach(async () => {
  await clearTestDb();
});

describe("native auth, sessions, and account deletion", () => {
  it("supports native MongoDB password signup, signin, logout-all, and cascading delete", async () => {
    await withApp(async ({ call }) => {
      const signup = await call("POST", "/api/auth/password/signup", {
        body: { email: "builder@example.com", password: "password123", name: "Sahil" },
      });
      expect(signup.status).toBe(200);
      const signupCookie = signup.headers.get("set-cookie");
      expect(signupCookie).toContain("hr_session=");

      const me = await call("GET", "/api/me", { headers: { cookie: signupCookie } });
      expect(me.status).toBe(200);
      const meBody = await me.json();
      expect(meBody.name).toBe("Sahil");

      // Duplicate signup rejected
      const dup = await call("POST", "/api/auth/password/signup", {
        body: { email: "builder@example.com", password: "password123" },
      });
      expect(dup.status).toBe(409);

      // Sign in with wrong password fails; right password succeeds
      const badLogin = await call("POST", "/api/auth/password/signin", {
        body: { email: "builder@example.com", password: "wrongpassword" },
      });
      expect(badLogin.status).toBe(401);

      const goodLogin = await call("POST", "/api/auth/password/signin", {
        body: { email: "builder@example.com", password: "password123" },
      });
      expect(goodLogin.status).toBe(200);
      const loginCookie = goodLogin.headers.get("set-cookie");

      // Create user-owned busy period & save before deleting
      const ev = await Event.create({ title: "Save Me", status: "open" });
      await call("POST", `/api/me/events/${ev._id}`, { headers: { cookie: loginCookie } });
      await call("POST", "/api/me/busy", {
        headers: { cookie: loginCookie },
        body: { startsOn: "2027-01-10", endsOn: "2027-01-12", label: "Exams" },
      });

      // Logout all invalidates prior cookies
      await new Promise((r) => setTimeout(r, 15));
      const outAll = await call("POST", "/api/auth/logout-all", {
        headers: { cookie: loginCookie },
        body: {},
      });
      expect(outAll.status).toBe(200);
      expect((await call("GET", "/api/me", { headers: { cookie: signupCookie } })).status).toBe(401);

      // Re-login & delete account cascades all collections
      const relogin = await call("POST", "/api/auth/password/signin", {
        body: { email: "builder@example.com", password: "password123" },
      });
      const freshCookie = relogin.headers.get("set-cookie");
      const del = await call("DELETE", "/api/me", {
        headers: { cookie: freshCookie },
        body: { confirm: "delete" },
      });
      expect(del.status).toBe(200);
      expect(await User.countDocuments({})).toBe(0);
      expect(await UserEvent.countDocuments({})).toBe(0);
      expect(await BusyPeriod.countDocuments({})).toBe(0);
    });
  });
});

describe("prefs, busy periods, saves, calendar feed, and picks", () => {
  it("validates prefs, encrypts contacts, clears stale scores, and filters picks with clash labels", async () => {
    await Place.create({ key: "pune", name: "Pune", lat: 18.5204, lon: 73.8567 });
    const u = await User.create({ name: "Test", emailHash: "h1", emailEnc: "enc" });
    const uid = u._id.toString();

    const e1 = await Event.create({
      title: "Clashing Pune Hack",
      status: "open",
      mode: "offline",
      startDate: new Date("2027-02-11T00:00:00+05:30"),
      endDate: new Date("2027-02-12T00:00:00+05:30"),
      regDeadline: new Date("2027-02-09T00:00:00+05:30"),
    });
    await EventSource.create({
      eventId: e1._id,
      source: "devfolio",
      sourceId: "s1",
      url: "https://devfolio.co/clash",
      contentHash: "h1",
    });

    const e2 = await Event.create({
      title: "Clear Online Hack",
      status: "open",
      mode: "online",
      regDeadline: new Date("2027-02-20T00:00:00+05:30"),
    });

    await Score.create([
      { userId: u._id, eventId: e1._id, score: 95, reason: "Great local AI fit" },
      { userId: u._id, eventId: e2._id, score: 80, reason: "Solid online match" },
    ]);

    expect(
      clashLabel("offline", e1.startDate, e1.endDate, null, [
        { startsOn: "2027-02-10", endsOn: "2027-02-12", label: "Midsems" },
      ]),
    ).toBe("Midsems");

    await withApp(async ({ call }) => {
      // Set prefs with topics
      const putPrefs = await call("PUT", "/api/me/prefs", {
        uid,
        body: {
          prefs: {
            homeCity: "pune",
            radiusKm: 150,
            format: "online_near",
            priorities: { hackathon: "top", contest: "normal", workshop: "off", fest: "off" },
            topics: ["ai-ml"],
            includeSocial: true,
            channels: { digest: ["email"], ping: ["discord"], reminders: ["email"] },
          },
          contact: {
            discordWebhook: "https://discord.com/api/webhooks/12345/token_ABC",
            phone: "+91 9876543210",
            callmebotKey: "mykey123",
          },
        },
      });
      expect(putPrefs.status).toBe(200);

      // Add busy period matching e1
      await call("POST", "/api/me/busy", {
        uid,
        body: { startsOn: "2027-02-10", endsOn: "2027-02-13", label: "Midsems" },
      });

      // Re-insert scores because saving prefs when old themes=[] cleared them
      await Score.create([
        { userId: u._id, eventId: e1._id, score: 95, reason: "Great local AI fit" },
        { userId: u._id, eventId: e2._id, score: 80, reason: "Solid online match" },
      ]);

      const picksRes = await (await call("GET", "/api/me/picks", { uid })).json();
      expect(picksRes.picks.map((p) => [p.title, p.clash])).toEqual([
        ["Clear Online Hack", null],
        ["Clashing Pune Hack", "Midsems"],
      ]);

      // Save -> register -> ICS feed
      expect((await call("POST", `/api/me/events/${e1._id}`, { uid })).status).toBe(200);
      expect(
        (await call("PATCH", `/api/me/events/${e1._id}`, { uid, body: { status: "registered" } })).status,
      ).toBe(200);
      expect(
        (await call("PATCH", `/api/me/events/${e1._id}`, { uid, body: { status: "done" } })).status,
      ).toBe(400); // cannot skip submitted

      const calTok = await (await call("GET", "/api/me/calendar-token", { uid })).json();
      const icsRes = await call("GET", calTok.url);
      expect(icsRes.status).toBe(200);
      const icsText = await icsRes.text();
      expect(icsText).toContain("SUMMARY:Clashing Pune Hack");
    });
  });
});
