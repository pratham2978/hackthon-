import { istToday } from "../lib/ist.js";
import { BusyPeriod, Event, Score, User } from "../models/index.js";
import { clashLabel } from "./busyService.js";

export const MAX_PICKS = 6;

export function orderPicks(picks) {
  return [...picks]
    .sort(
      (a, b) =>
        Number(a.clash !== null) - Number(b.clash !== null) ||
        b.score - a.score ||
        a.id.localeCompare(b.id),
    )
    .slice(0, MAX_PICKS);
}

export async function getPicks(uid) {
  const user = await User.findById(uid).select("preferences.themes").lean();
  if (!user || !user.preferences?.themes?.length) return [];

  const scoreRows = await Score.find({ userId: uid }).lean();
  if (scoreRows.length === 0) return [];

  const eventIds = scoreRows.map((s) => s.eventId);
  const now = new Date();

  const events = await Event.find({
    _id: { $in: eventIds },
    status: "open",
    inviteOnly: { $ne: true },
  })
    .select("title mode startDate endDate submissionDeadline regDeadline")
    .lean();

  const eventMap = new Map();
  for (const e of events) {
    const dl = e.regDeadline ?? e.submissionDeadline ?? e.endDate;
    if (dl && dl < now) continue;
    eventMap.set(e._id.toString(), e);
  }

  if (eventMap.size === 0) return [];

  const periods = await BusyPeriod.find({
    userId: uid,
    endsOn: { $gte: istToday(now) },
  })
    .select("startsOn endsOn label -_id")
    .lean();

  const picks = [];
  for (const s of scoreRows) {
    const e = eventMap.get(s.eventId.toString());
    if (!e) continue;
    picks.push({
      id: e._id.toString(),
      title: e.title,
      score: s.score,
      why: s.reason && s.reason.trim() ? s.reason.trim() : null,
      clash: clashLabel(e.mode ?? null, e.startDate, e.endDate, e.submissionDeadline, periods),
    });
  }

  return orderPicks(picks);
}
