import { loadConfig } from "../config/yaml.js";
import { redact } from "../lib/discordWebhook.js";
import { Event, EventSource, Score, User } from "../models/index.js";
import { getProvider, RateLimited } from "./ai/groq.js";
import { scoreEvents } from "./ai/score.js";

let cachedPatterns = null;

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getPatterns() {
  if (cachedPatterns) return cachedPatterns;
  const topics = loadConfig("topics");
  const map = new Map();
  for (const [topic, words] of Object.entries(topics)) {
    const alts = words.map((k) => escapeRegex(String(k).toLowerCase())).join("|");
    map.set(topic, new RegExp(`(?<![a-z0-9])(?:${alts})(?![a-z0-9])`));
  }
  cachedPatterns = map;
  return map;
}

export function clearPatternCache() {
  cachedPatterns = null;
}

export function topicHits(topics, title, eventThemes, summary) {
  const text = [title, ...(eventThemes ?? []), summary ?? ""].join(" ").toLowerCase();
  const patterns = getPatterns();
  let hits = 0;
  for (const t of topics) {
    const re = patterns.get(t);
    if (re && re.test(text)) hits += 1;
  }
  return hits;
}

export async function loadCandidates() {
  const events = await Event.find({
    status: "open",
    $or: [{ kind: "hackathon" }, { kind: null }],
  })
    .select("title organizer themes summary regDeadline submissionDeadline endDate")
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

  return events.map((e) => ({
    id: e._id.toString(),
    title: e.title,
    organizer: e.organizer ?? null,
    themes: e.themes ?? [],
    summary: e.summary ?? null,
  }));
}

function matchCandidates(candidates, topics) {
  const hit = [];
  for (const c of candidates) {
    const n = topicHits(topics, c.title, c.themes, c.summary);
    if (n > 0) hit.push({ hits: n, c });
  }
  hit.sort((a, b) => b.hits - a.hits);
  return hit;
}

async function fetchDescriptions(chosen) {
  if (chosen.length === 0) return [];
  const srcs = await EventSource.find({ eventId: { $in: chosen.map((c) => c.id) } })
    .sort({ firstSeenAt: 1, _id: 1 })
    .select("eventId rawJson")
    .lean();
  const descMap = new Map();
  for (const s of srcs) {
    const k = s.eventId.toString();
    if (descMap.has(k)) continue;
    descMap.set(k, s.rawJson?.details ?? s.rawJson?.desc ?? null);
  }
  return chosen.map((c) => ({
    id: c.id,
    title: c.title,
    organizer: c.organizer,
    themes: c.themes,
    description: descMap.get(c.id) ?? null,
  }));
}

export async function shortlist(topics, limit, candidates = null, skip = new Set()) {
  const all = candidates ?? (await loadCandidates());
  const skipSet = skip instanceof Set ? skip : new Set(skip.map(String));
  const matched = matchCandidates(all, topics)
    .map((m) => m.c)
    .filter((c) => !skipSet.has(c.id))
    .slice(0, limit);
  return fetchDescriptions(matched);
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function scoreAll({
  provider = null,
  sleep = defaultSleep,
  now = Date.now,
} = {}) {
  const users = await User.find({
    onboardedAt: { $ne: null },
    digestEnabled: true,
    "preferences.themes.0": { $exists: true },
  })
    .select("preferences.themes preferences.format")
    .sort({ _id: 1 })
    .lean();

  const usersByGroup = new Map();
  for (const u of users) {
    const themes = [...(u.preferences?.themes ?? [])].sort();
    const fmt = u.preferences?.format ?? "online_near";
    const key = JSON.stringify([themes, fmt]);
    if (!usersByGroup.has(key)) usersByGroup.set(key, { topics: themes, fmt, users: [] });
    usersByGroup.get(key).users.push(u._id.toString());
  }

  if (usersByGroup.size === 0) return 0;

  const groups = [...usersByGroup.values()].sort(
    (a, b) =>
      b.users.length - a.users.length ||
      JSON.stringify([a.topics, a.fmt]).localeCompare(JSON.stringify([b.topics, b.fmt])),
  );

  const cfg = loadConfig("settings");
  const limit = cfg.rank?.shortlist ?? 12;
  const pauseMs = (cfg.ai?.batch_pause_seconds ?? 0) * 1000;
  const maxSeconds = cfg.rank?.max_seconds ?? 480;
  const maxGroups = cfg.rank?.max_groups ?? 40;
  const ai = provider ?? getProvider();

  const candidates = await loadCandidates();
  let written = 0;
  let called = false;
  let calls = 0;
  let left = 0;
  const started = now();

  for (let i = 0; i < groups.length; i++) {
    const { topics, fmt, users: groupUsers } = groups[i];
    if (calls >= maxGroups || (now() - started) / 1000 >= maxSeconds) {
      left = groups.length - i;
      break;
    }
    try {
      const matched = matchCandidates(candidates, topics).map((m) => m.c);
      if (matched.length === 0) continue;

      const scoreAgg = await Score.aggregate([
        {
          $match: {
            eventId: { $in: matched.map((m) => m.id).map((id) => Score.base.Types.ObjectId.createFromHexString(id)) },
            userId: { $in: groupUsers.map((id) => Score.base.Types.ObjectId.createFromHexString(id)) },
          },
        },
        { $group: { _id: "$eventId", count: { $sum: 1 } } },
        { $match: { count: groupUsers.length } },
      ]);
      const doneSet = new Set(scoreAgg.map((r) => r._id.toString()));
      const pendingChosen = matched.filter((m) => !doneSet.has(m.id)).slice(0, limit);
      const todo = await fetchDescriptions(pendingChosen);
      if (todo.length === 0) continue;

      if (called && pauseMs > 0) await sleep(pauseMs);
      called = true;
      calls += 1;

      const results = await scoreEvents(ai, topics, fmt, todo);
      const ops = [];
      const scoredAt = new Date();
      for (const [eid, r] of results) {
        for (const uid of groupUsers) {
          ops.push({
            updateOne: {
              filter: { userId: uid, eventId: eid },
              update: {
                $set: {
                  userId: uid,
                  eventId: eid,
                  score: r.score,
                  reason: r.reason,
                  model: ai.name,
                  scoredAt,
                },
              },
              upsert: true,
            },
          });
        }
      }
      if (ops.length > 0) {
        await Score.bulkWrite(ops);
        written += ops.length;
      }
    } catch (err) {
      if (err instanceof RateLimited) {
        left = groups.length - i;
        console.error("scoring stopped, provider rate limited:", redact(err.message));
        break;
      }
      console.error(`scoring group ${topics.join(",")} failed:`, redact(`${err.name}: ${err.message}`));
    }
  }

  if (left > 0) console.warn(`${left} topic groups left for the next run`);
  console.info(`wrote ${written} scores for ${groups.length} topic groups`);
  return written;
}

export async function scoreSafely(errors) {
  if (!process.env.GROQ_API_KEY) {
    console.warn("GROQ_API_KEY not set; skipping scoring");
    return 0;
  }
  try {
    return await scoreAll();
  } catch (err) {
    console.error("scoring failed:", err);
    errors.push(`score: ${err.name}: ${err.message}`);
    return 0;
  }
}
