import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { connectDb, disconnectDb } from "../config/db.js";
import { loadConfig } from "../config/yaml.js";
import { Event, EventSource } from "../models/index.js";
import { getProvider } from "./ai/groq.js";
import { summarizeEvents } from "./ai/summarize.js";

export async function pendingEvents(limit) {
  const events = await Event.find({ status: "open", summary: null })
    .select("title organizer themes regDeadline submissionDeadline endDate")
    .lean();

  events.sort((a, b) => {
    const da = a.regDeadline ?? a.submissionDeadline ?? a.endDate;
    const db = b.regDeadline ?? b.submissionDeadline ?? b.endDate;
    if (da && db) {
      const diff = da.getTime() - db.getTime();
      if (diff !== 0) return diff;
    } else if (da && !db) return -1;
    else if (!da && db) return 1;
    return a._id.toString().localeCompare(b._id.toString());
  });

  const chosen = limit ? events.slice(0, limit) : events;
  if (chosen.length === 0) return [];

  const srcs = await EventSource.find({ eventId: { $in: chosen.map((e) => e._id) } })
    .sort({ firstSeenAt: 1, _id: 1 })
    .select("eventId rawJson")
    .lean();

  const descMap = new Map();
  for (const s of srcs) {
    const k = s.eventId.toString();
    if (descMap.has(k)) continue;
    const desc = s.rawJson?.details ?? s.rawJson?.desc ?? null;
    descMap.set(k, desc);
  }

  return chosen.map((e) => ({
    id: e._id.toString(),
    title: e.title,
    organizer: e.organizer ?? null,
    themes: e.themes ?? [],
    description: descMap.get(e._id.toString()) ?? null,
  }));
}

export async function saveEnriched(results) {
  if (!results || results.size === 0) return;
  const ops = [];
  for (const [eid, r] of results) {
    ops.push({
      updateOne: {
        filter: { _id: eid },
        update: { $set: { summary: r.summary, kind: r.kind } },
      },
    });
  }
  await Event.bulkWrite(ops);
}

export async function enrichEvents(provider = null, limit = -1) {
  const actualLimit =
    limit === -1 ? (loadConfig("settings").ai?.max_events_per_run ?? 60) : limit;
  const events = await pendingEvents(actualLimit);
  if (events.length === 0) return 0;

  const ai = provider ?? getProvider();
  const results = await summarizeEvents(ai, events, {
    onBatch: async (batchResults) => {
      await saveEnriched(batchResults);
    },
  });
  console.info(`enriched ${results.size} of ${events.length} pending events`);
  return results.size;
}

export async function enrichSafely(errors) {
  if (!process.env.GROQ_API_KEY) {
    console.warn("GROQ_API_KEY not set; skipping enrichment");
    return 0;
  }
  try {
    return await enrichEvents();
  } catch (err) {
    console.error("enrichment failed:", err);
    errors.push(`enrich: ${err.name}: ${err.message}`);
    return 0;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  dotenv.config({ path: path.join(rootDir, ".env") });
  dotenv.config({ path: path.join(rootDir, "server", ".env") });
  const limit = process.argv.includes("--all") ? null : -1;
  connectDb()
    .then(() => enrichEvents(null, limit))
    .then(async (n) => {
      console.info(`enriched ${n} events`);
      await disconnectDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("enrich failed:", err);
      await disconnectDb().catch(() => {});
      process.exit(1);
    });
}
