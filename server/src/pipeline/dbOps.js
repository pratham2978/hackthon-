import { Event, EventSource, Run } from "../models/index.js";
import { contentHash } from "./normalize.js";

export async function startRun(trigger) {
  const run = await Run.create({ trigger, startedAt: new Date(), status: "running" });
  return run._id.toString();
}

export async function finishRun(runId, status, sourceCounts, errors, notificationsSent = 0) {
  await Run.updateOne(
    { _id: runId },
    {
      $set: {
        finishedAt: new Date(),
        status,
        sourceCounts,
        errors,
        notificationsSent,
      },
    },
  );
}

function eventDocFields(rec) {
  return {
    title: rec.title,
    organizer: rec.organizer ?? null,
    mode: rec.mode ?? null,
    city: rec.city ?? null,
    country: rec.country ?? null,
    regDeadline: rec.regDeadline ?? null,
    startDate: rec.startDate ?? null,
    endDate: rec.endDate ?? null,
    submissionDeadline: rec.submissionDeadline ?? null,
    prizeText: rec.prizeText ?? null,
    themes: rec.themes ?? [],
    eligibility: rec.eligibility ?? null,
    teamSize: rec.teamSize ?? null,
    inviteOnly: Boolean(rec.inviteOnly),
    entryFee: rec.entryFee ?? null,
  };
}

/**
 * Upserts one source's normalized listings into Events + EventSources.
 * Returns outcome per record: "new" | "changed" | "same".
 */
export async function upsertEvents(recs) {
  if (!recs || recs.length === 0) return [];
  const sources = new Set(recs.map((r) => r.source));
  if (sources.size !== 1) throw new Error(`one source per call, got ${[...sources].join(",")}`);
  const source = [...sources][0];

  const existing = await EventSource.find({
    source,
    sourceId: { $in: recs.map((r) => r.sourceId) },
  })
    .select("sourceId eventId contentHash")
    .lean();

  const known = new Map(
    existing.map((row) => [row.sourceId, { eventId: row.eventId, hash: row.contentHash }]),
  );

  const outcomes = [];
  const toCreate = [];
  const toUpdate = [];
  const sameRecs = [];
  const now = new Date();

  for (const rec of recs) {
    const hash = contentHash(rec);
    const hit = known.get(rec.sourceId);
    if (!hit) {
      known.set(rec.sourceId, { eventId: null, hash });
      toCreate.push({ rec, hash });
      outcomes.push("new");
    } else if (hit.hash === hash) {
      sameRecs.push(rec);
      outcomes.push("same");
    } else {
      toUpdate.push({ rec, hash, eventId: hit.eventId });
      outcomes.push("changed");
    }
  }

  if (toCreate.length > 0) {
    const createdEvents = await Event.insertMany(
      toCreate.map(({ rec }) => ({
        ...eventDocFields(rec),
        firstSeenAt: now,
        updatedAt: now,
        status: "open",
      })),
    );
    await EventSource.insertMany(
      toCreate.map(({ rec, hash }, idx) => ({
        eventId: createdEvents[idx]._id,
        source: rec.source,
        sourceId: rec.sourceId,
        url: rec.url,
        rawJson: rec.raw ?? {},
        contentHash: hash,
        registrations: rec.registrations ?? null,
        firstSeenAt: now,
        lastSeenAt: now,
      })),
    );
  }

  if (toUpdate.length > 0) {
    await Promise.all([
      Event.bulkWrite(
        toUpdate.map(({ rec, eventId }) => ({
          updateOne: {
            filter: { _id: eventId },
            update: {
              $set: {
                ...eventDocFields(rec),
                summary: null,
                kind: null,
                updatedAt: now,
                status: "open",
              },
            },
          },
        })),
      ),
      EventSource.bulkWrite(
        toUpdate.map(({ rec, hash }) => ({
          updateOne: {
            filter: { source: rec.source, sourceId: rec.sourceId },
            update: {
              $set: {
                url: rec.url,
                rawJson: rec.raw ?? {},
                contentHash: hash,
                lastSeenAt: now,
                registrations: rec.registrations ?? null,
              },
            },
          },
        })),
      ),
    ]);
  }

  if (sameRecs.length > 0) {
    await EventSource.bulkWrite(
      sameRecs.map((rec) => ({
        updateOne: {
          filter: { source: rec.source, sourceId: rec.sourceId },
          update: {
            $set: {
              lastSeenAt: now,
              registrations: rec.registrations ?? null,
            },
          },
        },
      })),
    );

    const sameEventIds = await EventSource.find({
      source,
      sourceId: { $in: sameRecs.map((r) => r.sourceId) },
    }).distinct("eventId");

    if (sameEventIds.length > 0) {
      await Event.updateMany(
        { _id: { $in: sameEventIds }, status: "closed" },
        { $set: { status: "open", updatedAt: now } },
      );
    }
  }

  return outcomes;
}

export async function closePastEvents(todayIstStart) {
  const openEvents = await Event.find({ status: "open" })
    .select("submissionDeadline endDate regDeadline startDate")
    .lean();

  const toClose = [];
  for (const e of openEvents) {
    const lastDate = e.submissionDeadline ?? e.endDate ?? e.regDeadline ?? e.startDate;
    if (lastDate && lastDate < todayIstStart) {
      toClose.push(e._id);
    }
  }
  if (toClose.length === 0) return 0;
  const res = await Event.updateMany(
    { _id: { $in: toClose } },
    { $set: { status: "closed", updatedAt: new Date() } },
  );
  return res.modifiedCount;
}

export async function closeUnlistedEvents(healthySources, runStarted, graceDays = 3) {
  if (!healthySources || healthySources.length === 0) return 0;
  const cutoff = new Date(runStarted.getTime() - graceDays * 86_400_000);
  const healthySet = new Set(healthySources);

  const openEvents = await Event.find({ status: "open" }).select("_id").lean();
  if (openEvents.length === 0) return 0;

  const openIds = openEvents.map((e) => e._id);
  const sources = await EventSource.find({ eventId: { $in: openIds } })
    .select("eventId source lastSeenAt")
    .lean();

  const byEvent = new Map();
  for (const s of sources) {
    const k = s.eventId.toString();
    if (!byEvent.has(k)) byEvent.set(k, []);
    byEvent.get(k).push(s);
  }

  const toClose = [];
  for (const [eid, list] of byEvent) {
    if (
      list.length > 0 &&
      list.every((s) => healthySet.has(s.source) && s.lastSeenAt < cutoff)
    ) {
      toClose.push(eid);
    }
  }
  if (toClose.length === 0) return 0;
  const res = await Event.updateMany(
    { _id: { $in: toClose } },
    { $set: { status: "closed", updatedAt: new Date() } },
  );
  return res.modifiedCount;
}
