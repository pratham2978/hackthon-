import mongoose from "mongoose";
import { Event, EventSource, Place } from "../models/index.js";

const iso = (v) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));

function baseEvent(r) {
  return {
    id: r._id.toString(),
    title: r.title,
    kind: r.kind ?? null,
    mode: r.mode ?? null,
    city: r.city ?? null,
    organizer: r.organizer ?? null,
    regDeadline: iso(r.regDeadline),
    startDate: iso(r.startDate),
    endDate: iso(r.endDate),
    submissionDeadline: iso(r.submissionDeadline),
    prizeText: r.prizeText ?? null,
    entryFee: r.entryFee ?? null,
    teamSize: r.teamSize ?? null,
    summary: r.summary ?? null,
  };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function listEvents(f) {
  const match = { status: "open" };
  if (f.q) {
    match.title = { $regex: escapeRegex(f.q), $options: "i" };
  }
  if (f.kind) {
    match.kind = f.kind;
  }

  if (f.near) {
    const lat1 = (f.near.lat * Math.PI) / 180;
    const lon1 = (f.near.lon * Math.PI) / 180;
    const lat2 = { $degreesToRadians: "$lat" };
    const lon2 = { $degreesToRadians: "$lon" };
    const dLatDiv2 = { $divide: [{ $subtract: [lat2, lat1] }, 2] };
    const dLonDiv2 = { $divide: [{ $subtract: [lon2, lon1] }, 2] };
    const h = {
      $add: [
        { $pow: [{ $sin: dLatDiv2 }, 2] },
        {
          $multiply: [
            Math.cos(lat1),
            { $cos: lat2 },
            { $pow: [{ $sin: dLonDiv2 }, 2] },
          ],
        },
      ],
    };
    const distKm = { $multiply: [6371 * 2, { $asin: { $sqrt: { $min: [1, h] } } }] };
    const inRange = {
      $and: [
        { lat: { $ne: null } },
        { lon: { $ne: null } },
        { $expr: { $lte: [distKm, f.near.radiusKm] } },
      ],
    };
    if (f.includeOnline) {
      match.$or = [{ mode: "online" }, { mode: null }, inRange];
    } else {
      Object.assign(match, inRange);
    }
  }

  const pipeline = [
    { $match: match },
    {
      $addFields: {
        _dl: { $ifNull: ["$regDeadline", { $ifNull: ["$submissionDeadline", "$endDate"] }] },
      },
    },
    {
      $addFields: {
        _noDl: { $cond: [{ $eq: ["$_dl", null] }, 1, 0] },
      },
    },
    { $sort: { _noDl: 1, _dl: 1, _id: 1 } },
    {
      $facet: {
        items: [{ $skip: f.offset }, { $limit: f.limit }],
        total: [{ $count: "n" }],
      },
    },
  ];

  const [res] = await Event.aggregate(pipeline);
  const rows = res?.items ?? [];
  const total = res?.total?.[0]?.n ?? 0;

  const ids = rows.map((r) => r._id);
  const sourceDocs =
    ids.length > 0
      ? await EventSource.find({ eventId: { $in: ids } })
          .select("eventId source")
          .lean()
      : [];

  const byEvent = new Map();
  for (const s of sourceDocs) {
    const k = s.eventId.toString();
    if (!byEvent.has(k)) byEvent.set(k, new Set());
    byEvent.get(k).add(s.source);
  }

  const items = rows.map((r) => ({
    ...baseEvent(r),
    sources: [...(byEvent.get(r._id.toString()) ?? [])].sort(),
  }));

  return { items, total };
}

export async function getEvent(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const event = await Event.findById(id).lean();
  if (!event) return null;
  const sources = await EventSource.find({ eventId: id })
    .sort({ firstSeenAt: 1, _id: 1 })
    .select("source url")
    .lean();
  return {
    ...baseEvent(event),
    sources: sources.map((s) => ({ source: s.source, url: s.url })),
  };
}

export async function listPlaces() {
  const rows = await Place.find({}).sort({ name: 1 }).select("key name -_id").lean();
  return rows.map((r) => ({ key: r.key, name: r.name ?? r.key }));
}

export async function getPlace(key) {
  const r = await Place.findOne({ key }).select("lat lon -_id").lean();
  return r && r.lat != null && r.lon != null ? { lat: r.lat, lon: r.lon } : null;
}
