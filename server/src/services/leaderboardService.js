import { istMonthStart } from "../lib/ist.js";
import { User, UserEvent } from "../models/index.js";

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function eventPoints(ue) {
  const hasUrl = typeof ue.projectUrl === "string" && ue.projectUrl.length > 0;
  const isSubmitted = ue.status === "submitted" || ue.status === "done";
  if (ue.won && hasUrl && isSubmitted) return 10;
  if (isSubmitted && hasUrl) return 3;
  if (ue.status === "registered") return 1;
  return 0;
}

export async function fetchLeaderboard(opts = {}) {
  const limit = Math.min(opts.limit ?? 50, 100);
  const offset = opts.offset ?? 0;
  const callerUid = opts.callerUid ?? null;

  const userFilter = {
    handle: { $type: "string" },
    profilePublic: true,
  };
  if (opts.theme) {
    userFilter["preferences.themes"] = opts.theme;
  }
  if (opts.city) {
    userFilter["preferences.homeCity"] = {
      $regex: `^${escapeRegex(opts.city)}$`,
      $options: "i",
    };
  }

  const users = await User.find(userFilter).select("handle").lean();
  if (users.length === 0) {
    return { rows: [], total: 0 };
  }

  const userMap = new Map(users.map((u) => [u._id.toString(), u.handle]));
  const ueFilter = { userId: { $in: users.map((u) => u._id) } };
  if (opts.period === "month") {
    ueFilter.updatedAt = { $gte: istMonthStart() };
  }

  const ueDocs = await UserEvent.find(ueFilter)
    .select("userId status won projectUrl updatedAt")
    .lean();

  const statsByUser = new Map();
  for (const ue of ueDocs) {
    const uid = ue.userId.toString();
    const pts = eventPoints(ue);
    const hasUrl = typeof ue.projectUrl === "string" && ue.projectUrl.length > 0;
    const isSubmitted = ue.status === "submitted" || ue.status === "done";

    if (!statsByUser.has(uid)) {
      statsByUser.set(uid, {
        id: uid,
        handle: userMap.get(uid),
        points: 0,
        registered: 0,
        submitted: 0,
        won: 0,
        firstScoredAt: null,
      });
    }
    const acc = statsByUser.get(uid);
    acc.points += pts;
    if (ue.status === "registered") acc.registered += 1;
    if (isSubmitted && hasUrl) acc.submitted += 1;
    if (ue.won && hasUrl && isSubmitted) acc.won += 1;
    if (pts > 0 && ue.updatedAt) {
      if (!acc.firstScoredAt || ue.updatedAt < acc.firstScoredAt) {
        acc.firstScoredAt = ue.updatedAt;
      }
    }
  }

  const scored = [...statsByUser.values()].filter((r) => r.points > 0);
  scored.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const ta = a.firstScoredAt ? a.firstScoredAt.getTime() : Infinity;
    const tb = b.firstScoredAt ? b.firstScoredAt.getTime() : Infinity;
    if (ta !== tb) return ta - tb;
    return a.handle.localeCompare(b.handle);
  });

  // Standard competition rank matching SQL RANK() OVER (ORDER BY points DESC, first_scored_at ASC NULLS LAST)
  const ranked = [];
  for (let i = 0; i < scored.length; i++) {
    const cur = scored[i];
    const prev = i > 0 ? scored[i - 1] : null;
    const tied =
      prev &&
      prev.points === cur.points &&
      (prev.firstScoredAt?.getTime() ?? null) === (cur.firstScoredAt?.getTime() ?? null);
    const rank = tied ? ranked[i - 1].rank : i + 1;
    ranked.push({
      id: cur.id,
      rank,
      handle: cur.handle,
      points: cur.points,
      registered: cur.registered,
      submitted: cur.submitted,
      won: cur.won,
      isMe: callerUid !== null && cur.id === callerUid,
    });
  }

  const total = ranked.length;
  const page = ranked.slice(offset, offset + limit);
  const returnedIds = new Set(page.map((r) => r.id));

  const stripId = ({ id: _id, ...rest }) => rest;
  const rows = page.map(stripId);

  if (callerUid === null || returnedIds.has(callerUid)) {
    return { rows, total };
  }

  const mine = ranked.find((r) => r.id === callerUid);
  if (!mine) {
    return { rows, total };
  }

  const myRow = stripId(mine);
  return { rows, total, myRank: myRow.rank, myRow };
}
