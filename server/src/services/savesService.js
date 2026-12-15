import { createHmac } from "node:crypto";
import mongoose from "mongoose";
import { gcalLink, toIcsFeed } from "../lib/calendar.js";
import { istDateString } from "../lib/ist.js";
import { Event, EventSource, UserEvent } from "../models/index.js";

export function calToken(userId) {
  const secret = process.env.CAL_FEED_SECRET;
  if (!secret) throw new Error("CAL_FEED_SECRET not set");
  return createHmac("sha256", secret).update(String(userId)).digest("hex");
}

const VALID_STATUSES = new Set(["saved", "registered", "submitted", "done", "dismissed"]);
const NEXT_STATUS = {
  saved: "registered",
  registered: "submitted",
  submitted: "done",
};

function isValidTransition(current, next) {
  if (next === "dismissed") return true;
  return NEXT_STATUS[current] === next;
}

export class StatusError extends Error {
  constructor(message) {
    super(message);
    this.name = "StatusError";
  }
}

export async function upsertSave(userId, eventId) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) {
    throw new StatusError("Invalid event id");
  }
  try {
    const res = await UserEvent.findOneAndUpdate(
      { userId, eventId },
      { $setOnInsert: { userId, eventId, status: "saved" } },
      { upsert: true, new: true },
    ).lean();
    return res.status;
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await UserEvent.findOne({ userId, eventId }).select("status").lean();
      return existing?.status ?? "saved";
    }
    throw err;
  }
}

export async function updateSave(userId, eventId, patch) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) return null;
  if (patch.status !== undefined && !VALID_STATUSES.has(patch.status)) {
    throw new StatusError(`Invalid status: ${patch.status}`);
  }

  const existing = await UserEvent.findOne({ userId, eventId });
  if (!existing) return null;

  if (patch.status !== undefined && !isValidTransition(existing.status, patch.status)) {
    throw new StatusError(`Cannot transition from "${existing.status}" to "${patch.status}"`);
  }

  if (patch.status !== undefined) existing.status = patch.status;
  if (patch.won !== undefined) existing.won = patch.won;
  if ("project_url" in patch) existing.projectUrl = patch.project_url;
  await existing.save();
  return existing.status;
}

export async function deleteSave(userId, eventId) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) return false;
  const res = await UserEvent.deleteOne({ userId, eventId });
  return res.deletedCount > 0;
}

export async function listSaves(userId) {
  const userEvents = await UserEvent.find({ userId }).sort({ createdAt: -1 }).lean();
  if (userEvents.length === 0) return [];

  const eventIds = userEvents.map((ue) => ue.eventId);
  const [events, sources] = await Promise.all([
    Event.find({ _id: { $in: eventIds } })
      .select("title city startDate endDate regDeadline")
      .lean(),
    EventSource.find({ eventId: { $in: eventIds } })
      .sort({ firstSeenAt: 1, _id: 1 })
      .select("eventId url source")
      .lean(),
  ]);

  const eventMap = new Map(events.map((e) => [e._id.toString(), e]));
  const srcMap = new Map();
  for (const s of sources) {
    const k = s.eventId.toString();
    if (!srcMap.has(k)) srcMap.set(k, []);
    srcMap.get(k).push({ url: s.url, source: s.source });
  }

  const out = [];
  for (const ue of userEvents) {
    const eid = ue.eventId.toString();
    const e = eventMap.get(eid);
    if (!e) continue;
    const sourcesArr = srcMap.get(eid) ?? [];
    out.push({
      eventId: eid,
      title: e.title,
      status: ue.status,
      won: Boolean(ue.won),
      projectUrl: ue.projectUrl ?? null,
      startDate: istDateString(e.startDate),
      regDeadline: istDateString(e.regDeadline),
      sources: sourcesArr,
      gcalLink: gcalLink({
        title: e.title,
        startDate: e.startDate,
        endDate: e.endDate,
        regDeadline: e.regDeadline,
        city: e.city,
        sources: sourcesArr,
      }),
      createdAt: ue.createdAt ? ue.createdAt.toISOString() : new Date().toISOString(),
    });
  }
  return out;
}

export async function calFeed(userId) {
  const events = await listSaves(userId);
  return toIcsFeed(
    events.map((e) => ({
      id: e.eventId,
      title: e.title,
      startDate: e.startDate,
      endDate: null,
      regDeadline: e.regDeadline,
      city: null,
      sources: e.sources,
    })),
    "HackRadar",
  );
}
