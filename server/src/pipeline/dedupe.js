import { Event, EventSource, ReminderSent, Score, UserEvent } from "../models/index.js";

const TITLE_STOP = new Set(
  "hackathon hack hackathons the a an of by and for in at on to with presents powered national level online virtual offline season edition challenge 2024 2025 2026 2027 india indian".split(
    " ",
  ),
);
const ORG_STOP = new Set(
  "the of and for in at institute institution technology university college engineering school indian india national iit iiit nit club cell society pvt ltd llp foundation".split(
    " ",
  ),
);
const TITLE_OVERLAP = 0.8;
const DATE_WINDOW_MS = 3 * 86_400_000;

export function words(text, stop) {
  const matches = String(text ?? "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return new Set((matches ?? []).filter((w) => !stop.has(w)));
}

function intersectCount(a, b) {
  let n = 0;
  for (const item of a) if (b.has(item)) n += 1;
  return n;
}

function unionCount(a, b) {
  const u = new Set(a);
  for (const item of b) u.add(item);
  return u.size;
}

export function isDuplicate(a, b) {
  for (const s of a.sources) if (b.sources.has(s)) return false;

  const ta = words(a.title, TITLE_STOP);
  const tb = words(b.title, TITLE_STOP);
  if (ta.size === 0 || tb.size === 0) return false;

  const shared = intersectCount(ta, tb);
  if (shared / Math.min(ta.size, tb.size) < TITLE_OVERLAP) return false;

  const oa = words(a.organizer, ORG_STOP);
  const ob = words(b.organizer, ORG_STOP);
  if (intersectCount(oa, ob) > 0) return true;

  if (shared / unionCount(ta, tb) < TITLE_OVERLAP) return false;

  for (const x of a.dates) {
    for (const y of b.dates) {
      if (Math.abs(x.getTime() - y.getTime()) <= DATE_WINDOW_MS) return true;
    }
  }
  return false;
}

export function findGroups(cands) {
  const sorted = [...cands].sort(
    (a, b) =>
      a.firstSeenAt.getTime() - b.firstSeenAt.getTime() ||
      String(a.id).localeCompare(String(b.id)),
  );
  const groups = [];
  for (const c of sorted) {
    let placed = false;
    for (const g of groups) {
      if (g.every((m) => isDuplicate(m, c))) {
        g.push(c);
        placed = true;
        break;
      }
    }
    if (!placed) groups.push([c]);
  }
  return groups.filter((g) => g.length > 1);
}

async function loadCandidates() {
  const events = await Event.find({ status: "open" })
    .select("title organizer firstSeenAt regDeadline startDate endDate submissionDeadline")
    .lean();
  if (events.length === 0) return [];

  const srcs = await EventSource.find({ eventId: { $in: events.map((e) => e._id) } })
    .select("eventId source")
    .lean();
  const srcByEvent = new Map();
  for (const s of srcs) {
    const k = s.eventId.toString();
    if (!srcByEvent.has(k)) srcByEvent.set(k, new Set());
    srcByEvent.get(k).add(s.source);
  }

  return events
    .filter((e) => srcByEvent.has(e._id.toString()))
    .map((e) => ({
      id: e._id.toString(),
      title: e.title,
      organizer: e.organizer ?? null,
      sources: srcByEvent.get(e._id.toString()),
      firstSeenAt: e.firstSeenAt ?? new Date(0),
      dates: [e.regDeadline, e.startDate, e.endDate, e.submissionDeadline].filter(Boolean),
    }));
}

export async function mergeEvents(keepId, dropId) {
  await EventSource.updateMany({ eventId: dropId }, { $set: { eventId: keepId } });

  const dropSaves = await UserEvent.find({ eventId: dropId }).lean();
  if (dropSaves.length > 0) {
    await UserEvent.bulkWrite(
      dropSaves.map((ue) => ({
        updateOne: {
          filter: { userId: ue.userId, eventId: keepId },
          update: {
            $setOnInsert: {
              userId: ue.userId,
              eventId: keepId,
              status: ue.status,
              snoozedUntil: ue.snoozedUntil ?? null,
              won: Boolean(ue.won),
              projectUrl: ue.projectUrl ?? null,
            },
          },
          upsert: true,
        },
      })),
    );
  }

  await Promise.all([
    UserEvent.deleteMany({ eventId: dropId }),
    Score.deleteMany({ eventId: dropId }),
    ReminderSent.deleteMany({ eventId: dropId }),
    Event.deleteOne({ _id: dropId }),
  ]);
}

export async function dedupeEvents() {
  let merged = 0;
  const groups = findGroups(await loadCandidates());
  for (const group of groups) {
    const [keep, ...rest] = group;
    for (const dup of rest) {
      console.info(
        `dedupe: merging ${JSON.stringify(dup.title)} (#${dup.id}) into ${JSON.stringify(keep.title)} (#${keep.id})`,
      );
      await mergeEvents(keep.id, dup.id);
      merged += 1;
    }
  }
  return merged;
}
