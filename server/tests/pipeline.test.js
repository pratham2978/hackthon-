import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Event, EventSource, Place, ReminderSent, User, UserEvent } from "../src/models/index.js";
import { parseReply as parseScoreReply } from "../src/pipeline/ai/score.js";
import { parseReply as parseSummaryReply, violatesRules } from "../src/pipeline/ai/summarize.js";
import { closePastEvents, closeUnlistedEvents, upsertEvents } from "../src/pipeline/dbOps.js";
import { dedupeEvents, isDuplicate } from "../src/pipeline/dedupe.js";
import { buildDigest } from "../src/pipeline/digest.js";
import { cleanPrize, contentHash, makeEventRecord, parseDateRange } from "../src/pipeline/normalize.js";
import { renderDiscordDigest } from "../src/pipeline/notify/discord.js";
import { renderDigestBody, renderDigestHtml } from "../src/pipeline/notify/email.js";
import { shortWhatsAppText } from "../src/pipeline/notify/whatsapp.js";
import { nearCities, resolvePlace, syncPlaces } from "../src/pipeline/place.js";
import { topicHits } from "../src/pipeline/rank.js";
import { dueDates, sendReminders, shouldSend } from "../src/pipeline/reminders.js";
import { PoliteClient, RobotsDisallowed } from "../src/pipeline/sources/base.js";
import { parseDevfolioItem } from "../src/pipeline/sources/devfolio.js";
import { parseDevpostItem } from "../src/pipeline/sources/devpost.js";
import { parseUnstopItem } from "../src/pipeline/sources/unstop.js";
import { clearTestDb, setupTestDb, teardownTestDb } from "./helpers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readFixture = (rel) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", rel), "utf8"));

beforeAll(async () => {
  await setupTestDb();
});

afterAll(async () => {
  await teardownTestDb();
});

beforeEach(async () => {
  await clearTestDb();
});

describe("sources, normalize, and robots.txt", () => {
  it("parses real Devpost, Unstop, and Devfolio fixtures accurately", () => {
    const devpost = readFixture("devpost/open_page2_2026-10-14.json");
    const dpRecs = devpost.hackathons.map(parseDevpostItem);
    expect(dpRecs.length).toBeGreaterThan(0);
    expect(dpRecs[0].source).toBe("devpost");
    expect(contentHash(dpRecs[0])).toHaveLength(64);

    const unstop = readFixture("unstop/open_hackathons_2026-10-14.json");
    const uRecs = unstop.data.data.map(parseUnstopItem);
    expect(uRecs.length).toBeGreaterThan(0);
    expect(uRecs[0].source).toBe("unstop");

    const devfolio = readFixture("devfolio/hackathons.json");
    const dfRecs = devfolio.result.map(parseDevfolioItem);
    expect(dfRecs.length).toBeGreaterThan(0);
    expect(dfRecs[0].source).toBe("devfolio");
    expect(dfRecs[0].raw.hackathon_setting.contact_email).toBeUndefined();
  });

  it("enforces robots.txt disallow rules via PoliteClient", async () => {
    const mockFetch = async (url) => {
      if (url.endsWith("/robots.txt")) {
        return new Response("User-agent: *\nDisallow: /api/private/\nAllow: /api/public/\n", {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const client = new PoliteClient({ fetchImpl: mockFetch, minInterval: 0, sleep: async () => {} });
    await expect(client.getJson("https://example.test/api/public/list")).resolves.toEqual({ ok: true });
    await expect(client.getJson("https://example.test/api/private/secret")).rejects.toBeInstanceOf(
      RobotsDisallowed,
    );
  });

  it("parses Devpost date ranges and prizes cleanly", () => {
    expect(parseDateRange("Dec 15, 2026 - Jan 10, 2027")).toEqual(["2026-12-15", "2027-01-10"]);
    expect(parseDateRange("Oct 12 - 24, 2026")).toEqual(["2026-10-12", "2026-10-24"]);
    expect(cleanPrize("$<span>138,000</span>")).toBe("$138,000");
    expect(cleanPrize("$0")).toBeNull();
  });
});

describe("places, dbOps, dedupe, and AI sanitization", () => {
  it("resolves city aliases and filters within radius", async () => {
    expect(resolvePlace("Hinjewadi, Pune")).toEqual(resolvePlace("pune"));
    const { near, unknown } = nearCities(["Mumbai", "Delhi", "Atlantis"], "pune", 150);
    expect(near).toEqual(["Mumbai"]);
    expect(unknown).toEqual(["Atlantis"]);
    expect(await syncPlaces()).toBeGreaterThan(10);
    expect(await Place.exists({ key: "pune" })).toBeTruthy();
  });

  it("upserts, detects changes, closes past/unlisted, and deduplicates cross-platform events", async () => {
    const r1 = makeEventRecord({
      source: "devfolio",
      sourceId: "df-1",
      url: "https://hackpune.devfolio.co/",
      title: "Pune AI Builders Hackathon 2026",
      organizer: "COEP Tech",
      regDeadline: new Date("2027-05-01T00:00:00Z"),
    });
    const r2 = makeEventRecord({
      source: "unstop",
      sourceId: "us-1",
      url: "https://unstop.com/hackathons/pune-ai-builders",
      title: "Pune AI Builders Hackathon",
      organizer: "COEP Tech Club",
      regDeadline: new Date("2027-05-01T00:00:00Z"),
    });

    expect(await upsertEvents([r1])).toEqual(["new"]);
    expect(await upsertEvents([r1])).toEqual(["same"]);
    expect(await upsertEvents([r2])).toEqual(["new"]);

    const merged = await dedupeEvents();
    expect(merged).toBe(1);
    expect(await Event.countDocuments({ status: "open" })).toBe(1);
    expect(await EventSource.countDocuments({})).toBe(2);

    // Past event closing
    const past = makeEventRecord({
      source: "devpost",
      sourceId: "dp-old",
      url: "https://old.devpost.com/",
      title: "Old Hackathon",
      endDate: new Date("2020-01-01T00:00:00Z"),
    });
    await upsertEvents([past]);
    expect(await closePastEvents(new Date("2026-01-01T00:00:00Z"))).toBe(1);
    expect(await closeUnlistedEvents(["devfolio"], new Date("2035-01-01T00:00:00Z"), 3)).toBe(0);
  });

  it("sanitizes AI summaries and scores against dates/prices/links", () => {
    expect(violatesRules("Win ₹50,000 before Oct 20!")).toBe(true);
    expect(violatesRules("Build an open-source AI assistant with your team.")).toBe(false);

    const sum = parseSummaryReply(
      JSON.stringify({
        events: [
          { id: 1, kind: "hackathon", summary: "Build web tools for students." },
          { id: 2, kind: "contest", summary: "Win $5000 prize pool!" },
        ],
      }),
      [1, 2],
    );
    expect(sum.get("1")).toEqual({ summary: "Build web tools for students.", kind: "hackathon" });
    expect(sum.get("2")).toEqual({ summary: "", kind: "contest" });

    const sc = parseScoreReply(
      JSON.stringify({
        events: [
          { id: 1, score: 88, reason: "Matches your AI and web interests." },
          { id: 2, score: 70, reason: "Closes tomorrow! Check https://x.com" },
        ],
      }),
      [1, 2],
    );
    expect(sc.get("1")).toEqual({ score: 88, reason: "Matches your AI and web interests." });
    expect(sc.get("2")).toEqual({ score: 70, reason: "" });

    expect(topicHits(["ai-ml", "web3"], "GenAI Agents Sprint", ["LLM"], null)).toBe(1);
  });

  it("builds digests, reminders, and notification payloads", async () => {
    const rec = makeEventRecord({
      source: "devfolio",
      sourceId: "df-dig",
      url: "https://sprint.devfolio.co/",
      title: "Weekend Sprint",
      mode: "online",
      regDeadline: new Date("2026-10-17T00:00:00+05:30"),
      themes: ["AI"],
    });
    await upsertEvents([rec]);

    const now = new Date("2026-10-15T05:00:00+05:30");
    const d = await buildDigest(null, now);
    expect(d.closingTotal).toBe(1);
    expect(renderDiscordDigest(d).embeds).toHaveLength(1);
    expect(renderDigestBody(d, "https://hackradar.test")).toContain("Weekend Sprint");
    expect(renderDigestHtml(d, "https://hackradar.test")).toContain("Rise and build");
    expect(shortWhatsAppText(d, "https://hackradar.test")).toContain("Weekend Sprint");

    // Reminder dry-run check
    expect(dueDates("saved", "2026-10-18", "2026-10-20", null)).toEqual([
      { dateField: "reg_deadline", dateValue: "2026-10-18" },
    ]);
    expect(shouldSend("2026-10-18", "2026-10-15", 3)).toBe(true);

    const u = await User.create({ name: "RemUser" });
    const ev = await Event.findOne({ title: "Weekend Sprint" });
    await UserEvent.create({ userId: u._id, eventId: ev._id, status: "saved" });
    const remStats = await sendReminders("2026-10-16", true); // 1 day before 2026-10-17
    expect(remStats.sent).toBe(2); // email + discord default reminder channels
    expect(await ReminderSent.countDocuments({})).toBe(0);
    expect(isDuplicate({ sources: new Set(["a"]), title: "X", organizer: "Y", dates: [] }, { sources: new Set(["a"]), title: "X", organizer: "Y", dates: [] })).toBe(false);
  });
});
