import { loadConfig } from "../config/yaml.js";
import { istDayStart, istToday } from "../lib/ist.js";
import { Event, EventSource, Run } from "../models/index.js";
import { nearCities } from "./place.js";

export function dropPicks(items, picks) {
  const ids = new Set(picks.filter((p) => p.eventId != null).map((p) => String(p.eventId)));
  const kept = items.filter((i) => !ids.has(String(i.eventId)));
  return { kept, dropped: items.length - kept.length };
}

export function deadlineOf(e) {
  return e.regDeadline ?? e.submissionDeadline ?? e.endDate ?? null;
}

export function deadlineKindOf(e) {
  if (e.regDeadline) return "reg";
  if (e.submissionDeadline) return "submit";
  if (e.endDate) return "ends";
  return null;
}

export function isDigestEmpty(d) {
  return d.newTotal === 0 && d.closingTotal === 0 && d.contestsTotal === 0;
}

export async function lastDigestAt(currentRunId) {
  const row = await Run.findOne({
    _id: { $ne: currentRunId },
    notificationsSent: { $gt: 0 },
  })
    .sort({ finishedAt: -1 })
    .select("finishedAt")
    .lean();
  return row?.finishedAt ?? null;
}

export async function nearCitiesForConfig(cfg) {
  const home = cfg.home_city ?? cfg.homeCity;
  const radius = cfg.radius_km ?? cfg.radiusKm;
  if (!home || !radius) return null;

  const cities = await Event.distinct("city", {
    status: "open",
    city: { $ne: null },
    mode: { $in: ["offline", "hybrid"] },
  });
  try {
    const { near, unknown } = nearCities(cities, home, radius);
    if (unknown.length > 0) {
      console.info("unknown places (add to config/places.yaml):", unknown.sort().join("; "));
    }
    return near;
  } catch (err) {
    console.error("place filter off: bad home_city:", err.message);
    return null;
  }
}

export async function toDigestItems(events) {
  if (events.length === 0) return [];
  const ids = events.map((e) => e._id);
  const sources = await EventSource.find({ eventId: { $in: ids } })
    .sort({ firstSeenAt: 1, _id: 1 })
    .select("eventId source url registrations")
    .lean();

  const byEvent = new Map();
  for (const s of sources) {
    const k = s.eventId.toString();
    if (!byEvent.has(k)) byEvent.set(k, []);
    byEvent.get(k).push(s);
  }

  return events
    .filter((e) => byEvent.has(e._id.toString()))
    .map((e) => {
      const list = byEvent.get(e._id.toString());
      const first = list[0];
      const platforms = [...new Set(list.map((s) => s.source))].sort();
      const datesSuspect = Boolean(
        (e.endDate && e.startDate && e.endDate < e.startDate) ||
          (e.regDeadline && e.endDate && e.regDeadline > e.endDate),
      );
      return {
        eventId: e._id.toString(),
        title: e.title,
        url: first.url,
        deadline: deadlineOf(e),
        deadlineKind: deadlineKindOf(e),
        mode: e.mode ?? null,
        city: e.city ?? null,
        prizeText: e.prizeText ?? null,
        source: first.source,
        organizer: e.organizer ?? null,
        registrations: first.registrations ?? null,
        entryFee: e.entryFee ?? null,
        inviteOnly: Boolean(e.inviteOnly),
        datesSuspect,
        summary: e.summary ?? null,
        platforms,
        why: null,
        clash: null,
      };
    });
}

export function sortByDeadlineAndId(events) {
  return [...events].sort((a, b) => {
    const da = deadlineOf(a);
    const db = deadlineOf(b);
    if (da && db) {
      const diff = da.getTime() - db.getTime();
      if (diff !== 0) return diff;
    } else if (da && !db) return -1;
    else if (!da && db) return 1;
    return a._id.toString().localeCompare(b._id.toString());
  });
}

export function placeAllowsEvent(e, nearSet) {
  if (nearSet === null) return true;
  if (e.mode === "online" || e.mode == null) return true;
  return Boolean(e.city && nearSet.has(e.city));
}

export async function buildDigest(since, now = new Date()) {
  const cfg = loadConfig("settings").digest;
  const limit = cfg.list_limit;
  const today = istDayStart(now);
  const soon = new Date(today.getTime() + (cfg.closing_soon_days + 1) * 86_400_000);
  const sinceDate = since ?? new Date(0);

  const near = await nearCitiesForConfig(cfg);
  const nearSet = near ? new Set(near) : null;

  const openEvents = sortByDeadlineAndId(await Event.find({ status: "open" }).lean());

  const isHackathon = (e) => (e.kind ?? "hackathon") === "hackathon";
  const isOther = (e) => e.kind === "contest" || e.kind === "other";
  const isNew = (e) => {
    const dl = deadlineOf(e);
    return e.firstSeenAt > sinceDate && (dl === null || dl >= soon);
  };
  const isClosing = (e) => {
    const dl = deadlineOf(e);
    return dl !== null && dl >= today && dl < soon;
  };

  const hackInRange = openEvents.filter((e) => isHackathon(e) && placeAllowsEvent(e, nearSet));
  const otherInRange = openEvents.filter((e) => isOther(e) && placeAllowsEvent(e, nearSet));

  const newEvents = hackInRange.filter(isNew);
  const closingEvents = hackInRange.filter(isClosing);
  const contestEvents = cfg.show_contests ? otherInRange.filter(isNew) : [];

  const farHidden =
    nearSet === null
      ? 0
      : openEvents.filter(
          (e) =>
            isHackathon(e) &&
            (e.mode === "offline" || e.mode === "hybrid") &&
            (!e.city || !nearSet.has(e.city)),
        ).length;

  return {
    day: istToday(now),
    new: await toDigestItems(newEvents.slice(0, limit)),
    newTotal: newEvents.length,
    closing: await toDigestItems(closingEvents.slice(0, limit)),
    closingTotal: closingEvents.length,
    openTotal: openEvents.filter(isHackathon).length,
    contests: await toDigestItems(contestEvents.slice(0, limit)),
    contestsTotal: contestEvents.length,
    farHidden,
    radiusKm: nearSet === null ? null : cfg.radius_km,
    picks: [],
  };
}
