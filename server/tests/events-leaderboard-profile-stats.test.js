import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Event, EventSource, Login, Place, Run, Score, User, UserEvent } from "../src/models/index.js";
import { getEvent, listEvents, listPlaces } from "../src/services/eventsService.js";
import { adminStats } from "../src/services/statsService.js";
import { clearTestDb, setupTestDb, teardownTestDb, withApp } from "./helpers.js";

const DAY_MS = 86_400_000;

beforeAll(async () => {
  process.env.SESSION_SECRET = "s".repeat(32);
  process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
  await setupTestDb();
});

afterAll(async () => {
  await teardownTestDb();
});

beforeEach(async () => {
  await clearTestDb();
});

async function addEvent(title, o = {}) {
  const days = o.days ?? 10;
  const doc = await Event.create({
    title,
    kind: o.kind ?? "hackathon",
    mode: o.mode === undefined ? "offline" : o.mode,
    lat: o.lat ?? null,
    lon: o.lon ?? null,
    status: o.status ?? "open",
    regDeadline: new Date(Date.now() + days * DAY_MS),
    startDate: o.startDate ?? new Date(),
    themes: o.themes ?? [],
  });
  return doc._id.toString();
}

describe("events API & service", () => {
  it("q matches case-insensitively and escapes regex special chars", async () => {
    await addEvent("Hack On Hills");
    await addEvent("Other 100% thing");
    await addEvent("Other 100x thing");
    expect((await listEvents({ limit: 20, offset: 0, q: "hills" })).items.map((i) => i.title)).toEqual([
      "Hack On Hills",
    ]);
    expect((await listEvents({ limit: 20, offset: 0, q: "100%" })).items.map((i) => i.title)).toEqual([
      "Other 100% thing",
    ]);
  });

  it("hides closed events, filters kind, sorts by deadline, and supports near + includeOnline", async () => {
    await addEvent("B late", { days: 20 });
    await addEvent("A soon", { days: 2 });
    await addEvent("C contest", { kind: "contest", days: 5 });
    await addEvent("Closed", { status: "closed" });

    expect((await listEvents({ limit: 20, offset: 0, kind: "contest" })).items.map((i) => i.title)).toEqual([
      "C contest",
    ]);
    const page1 = await listEvents({ limit: 1, offset: 0 });
    expect(page1.total).toBe(3);
    expect(page1.items.map((i) => i.title)).toEqual(["A soon"]);
    expect((await listEvents({ limit: 1, offset: 1 })).items.map((i) => i.title)).toEqual(["C contest"]);

    await clearTestDb();
    await addEvent("Karjat", { lat: 18.91, lon: 73.32 });
    await addEvent("Delhi", { lat: 28.61, lon: 77.21 });
    await addEvent("Nowhere", { lat: null, lon: null });
    await addEvent("Online", { mode: "online" });
    await addEvent("Unknown", { mode: null });

    const near = { lat: 18.5204, lon: 73.8567, radiusKm: 150 };
    expect((await listEvents({ limit: 20, offset: 0, near })).items.map((i) => i.title)).toEqual(["Karjat"]);
    const inc = await listEvents({ limit: 20, offset: 0, near, includeOnline: true });
    expect(inc.items.map((i) => i.title).sort()).toEqual(["Karjat", "Online", "Unknown"]);
    expect(inc.total).toBe(3);
  });

  it("serves HTTP event routes with validation and cache headers", async () => {
    await Place.create({ key: "pune", name: "Pune", lat: 18.5204, lon: 73.8567 });
    const karjatId = await addEvent("Karjat", { lat: 18.91, lon: 73.32 });
    await EventSource.create([
      {
        eventId: karjatId,
        source: "devfolio",
        sourceId: "a",
        url: "https://d.test/a",
        contentHash: "h",
      },
      {
        eventId: karjatId,
        source: "unstop",
        sourceId: "b",
        url: "https://u.test/b",
        contentHash: "h",
      },
    ]);
    await addEvent("Delhi", { lat: 28.61, lon: 77.21 });

    expect(await listPlaces()).toEqual([{ key: "pune", name: "Pune" }]);
    const detail = await getEvent(karjatId);
    expect(detail.sources.map((s) => s.source)).toEqual(["devfolio", "unstop"]);

    await withApp(async ({ call }) => {
      const ok = await call("GET", "/api/events?place=pune&radius=150");
      expect(ok.status).toBe(200);
      expect(ok.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600");
      const body = await ok.json();
      expect(body.items.map((i) => i.title)).toEqual(["Karjat"]);

      for (const bad of ["kind=nope", "place=atlantis", "limit=0", "limit=51", "offset=-1", "radius=3001"]) {
        expect((await call("GET", `/api/events?${bad}`)).status).toBe(400);
      }
      expect((await call("GET", "/api/events/not-an-id")).status).toBe(404);
      expect((await call("GET", `/api/events/${karjatId}`)).status).toBe(200);
    });
  });
});

describe("leaderboard & profile APIs", () => {
  it("ranks users by points, hides private profiles & url-less submissions, and returns myRank", async () => {
    const e1 = await addEvent("E1");
    const e2 = await addEvent("E2");
    const e3 = await addEvent("E3");
    const u1 = await User.create({
      name: "Alice",
      handle: "alice",
      profilePublic: true,
      preferences: { themes: ["ai-ml"], homeCity: "pune" },
    });
    const u2 = await User.create({
      name: "Bob",
      handle: "bob",
      profilePublic: true,
      preferences: { themes: ["web"], homeCity: "mumbai" },
    });
    const u3 = await User.create({
      name: "Cara",
      handle: "cara",
      profilePublic: true,
      preferences: { themes: ["ai-ml"], homeCity: "pune" },
    });
    const uPriv = await User.create({ name: "Eve", handle: "eve", profilePublic: false });

    await UserEvent.create({ userId: u1._id, eventId: e1, status: "registered" });
    await UserEvent.create({
      userId: u2._id,
      eventId: e2,
      status: "submitted",
      projectUrl: "https://devpost.com/p1",
    });
    await UserEvent.create({
      userId: u3._id,
      eventId: e3,
      status: "submitted",
      won: true,
      projectUrl: "https://devpost.com/p2",
    });
    await UserEvent.create({ userId: uPriv._id, eventId: e1, status: "registered" });

    await withApp(async ({ call }) => {
      const res = await call("GET", "/api/leaderboard?limit=2", { uid: u1._id.toString() });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.rows.map((r) => [r.handle, r.points])).toEqual([
        ["cara", 10],
        ["bob", 3],
      ]);
      expect(body.total).toBe(3);
      expect(body.myRank).toBe(3);
      expect(body.myRow.handle).toBe("alice");

      const filtered = await (await call("GET", "/api/leaderboard?theme=ai-ml&city=Pune")).json();
      expect(filtered.rows.map((r) => r.handle)).toEqual(["cara", "alice"]);
    });
  });

  it("serves public profiles, owner skipped marks, interest graph, and handle availability", async () => {
    const eid = await addEvent("Graph Hack", { themes: ["AI", "Web3"] });
    const skippedId = await addEvent("Skipped Hack");
    const u = await User.create({
      name: "Ann",
      handle: "ann-dev",
      profilePublic: false,
      termsAcceptedAt: new Date(),
    });
    await UserEvent.create({ userId: u._id, eventId: eid, status: "submitted", won: true });
    await Score.create({ userId: u._id, eventId: skippedId, score: 80, reason: "Nice fit" });

    await withApp(async ({ call }) => {
      // Private profile returns 404 to others, 200 to owner
      expect((await call("GET", "/api/profile/ann-dev")).status).toBe(404);
      const ownRes = await call("GET", "/api/profile/ann-dev", { uid: u._id.toString() });
      expect(ownRes.status).toBe(200);
      const prof = await ownRes.json();
      expect(prof.counts).toEqual({ registered: 1, submitted: 1, won: 1 });
      expect(prof.activity.map((a) => a.mark).sort()).toEqual(["skipped", "won"]);
      expect(prof.graphData.nodes.length).toBeGreaterThanOrEqual(4); // user + 2 themes + 1 event

      expect(
        (await (await call("GET", "/api/profile/handle-check?q=ann-dev")).json()).available,
      ).toBe(false);
      expect(
        (await (await call("GET", "/api/profile/handle-check?q=fresh-handle")).json()).available,
      ).toBe(true);
      expect(
        (await (await call("GET", "/api/profile/handle-check?q=admin")).json()).available,
      ).toBe(false);

      const upd = await call("PATCH", "/api/me/profile", {
        uid: u._id.toString(),
        body: { profilePublic: true },
      });
      expect(upd.status).toBe(200);
      expect((await call("GET", "/api/profile/ann-dev")).status).toBe(200);
    });
  });
});

describe("admin stats", () => {
  it("computes IST day series, half-open 7d windows, channel adoption, and latest pipeline run", async () => {
    const NOW = new Date("2026-10-15T10:00:00Z"); // 15:30 IST on 15 Oct 2026
    const u1 = await User.create({
      name: "Ann",
      createdAt: new Date("2026-10-14T20:00:00Z"), // 15 Oct IST
      onboardedAt: new Date("2026-10-14T20:00:00Z"),
      preferences: { channels: { digest: ["email"], ping: [], reminders: [] } },
    });
    const u2 = await User.create({
      name: "Bob",
      createdAt: new Date("2026-10-10T05:00:00Z"),
      onboardedAt: new Date("2026-10-10T05:00:00Z"),
      preferences: { channels: { digest: ["discord"], ping: [], reminders: ["whatsapp"] } },
    });
    await User.create({
      name: "Cy",
      createdAt: new Date("2026-09-20T05:00:00Z"),
      preferences: null,
    });
    await Login.create({ userId: u1._id, method: "discord", at: new Date("2026-10-15T05:00:00Z") });
    await Login.create({ userId: u1._id, method: "email", at: new Date("2026-10-14T18:29:00Z") }); // 14 Oct 23:59 IST
    await Login.create({ userId: u2._id, method: "email", at: new Date("2026-10-14T23:30:00Z") }); // 15 Oct 05:00 IST
    await Run.create({ startedAt: new Date("2026-10-14T23:17:00Z"), status: "partial", notificationsSent: 7 });

    const s = await adminStats(NOW);
    expect(s.totalUsers).toBe(3);
    expect(s.newUsers7d).toBe(2);
    expect(s.activeUsers7d).toBe(2);
    expect(s.onboardedPct).toBe(66.7);
    expect(s.loginsByDay).toHaveLength(30);
    expect(s.loginsByDay.at(-1)).toEqual({ day: "2026-10-15", discord: 1, email: 1, google: 0 });
    expect(s.loginsByDay.at(-2)).toEqual({ day: "2026-10-14", discord: 0, email: 1, google: 0 });
    expect(s.channelAdoption).toEqual({ email: 1, discord: 1, whatsapp: 1 });
    expect(s.lastPipelineRun.status).toBe("partial");
    expect(s.lastPipelineRun.notificationsSent).toBe(7);
  });
});
