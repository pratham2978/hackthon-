import { istDateString } from "../lib/ist.js";
import { Event, Score, User, UserEvent } from "../models/index.js";

export const RESERVED_HANDLES = new Set([
  "admin",
  "api",
  "u",
  "leaderboard",
  "terms",
  "settings",
  "events",
  "signin",
]);
export const HANDLE_RE = /^[a-z][a-z0-9-]{2,29}$/;

export class ProfileError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ProfileError";
    this.status = status;
  }
}

export function buildGraphData(activity, handle) {
  const scored = activity.filter((a) => a.mark !== "skipped");
  if (scored.length === 0) return { nodes: [], edges: [] };

  const themeWeights = new Map();
  const themeKey = new Map();
  for (const item of scored) {
    const seen = new Set();
    for (const raw of item.themes ?? []) {
      const lower = raw.trim().toLowerCase();
      if (!lower || seen.has(lower)) continue;
      seen.add(lower);
      if (!themeKey.has(lower)) themeKey.set(lower, raw.trim());
      const t = themeKey.get(lower);
      themeWeights.set(t, (themeWeights.get(t) ?? 0) + 1);
    }
  }

  const nodes = [];
  const edges = [];
  nodes.push({ id: "user", label: handle, type: "user", weight: scored.length });

  for (const [t, count] of themeWeights) {
    nodes.push({ id: `theme:${t}`, label: t, type: "theme", weight: count });
    edges.push({ source: "user", target: `theme:${t}` });
  }

  for (const item of scored) {
    const weight = item.mark === "won" ? 3 : item.mark === "submitted" ? 2 : 1;
    const label = item.title.length > 30 ? `${item.title.slice(0, 30)}…` : item.title;
    nodes.push({ id: `event:${item.eventId}`, label, type: "event", weight });
    const seen = new Set();
    for (const raw of item.themes ?? []) {
      const lower = raw.trim().toLowerCase();
      if (!lower || seen.has(lower)) continue;
      seen.add(lower);
      const t = themeKey.get(lower) ?? raw.trim();
      edges.push({ source: `event:${item.eventId}`, target: `theme:${t}` });
    }
  }

  return { nodes, edges };
}

export async function getPublicProfile(handle, callerUid) {
  const user = await User.findOne({ handle }).select("name profilePublic").lean();
  if (!user) throw new ProfileError(404, "not found");

  const uid = user._id.toString();
  const isOwn = callerUid !== undefined && uid === callerUid;
  if (!isOwn && !user.profilePublic) throw new ProfileError(404, "not found");

  const ueRows = await UserEvent.find({
    userId: uid,
    status: { $in: ["registered", "submitted", "done"] },
  }).lean();

  const ueEventIds = ueRows.map((r) => r.eventId);
  const events =
    ueEventIds.length > 0
      ? await Event.find({ _id: { $in: ueEventIds } })
          .select("title themes startDate")
          .lean()
      : [];
  const eventMap = new Map(events.map((e) => [e._id.toString(), e]));

  const joined = ueRows
    .map((ue) => ({ ue, e: eventMap.get(ue.eventId.toString()) }))
    .filter((x) => Boolean(x.e))
    .sort((a, b) => {
      const da = a.e.startDate ? a.e.startDate.getTime() : -Infinity;
      const db = b.e.startDate ? b.e.startDate.getTime() : -Infinity;
      return db - da;
    });

  const activity = [];
  let registered = 0;
  let submitted = 0;
  let won = 0;

  for (const { ue, e } of joined) {
    registered += 1;
    if (ue.status === "submitted" || ue.status === "done") submitted += 1;
    if (ue.won) won += 1;

    let mark = "registered";
    if (ue.won) mark = "won";
    else if (ue.status === "submitted" || ue.status === "done") mark = "submitted";

    const item = {
      eventId: e._id.toString(),
      title: e.title,
      startDate: istDateString(e.startDate) ?? "",
      mark,
      themes: e.themes ?? [],
    };
    if (ue.projectUrl) item.projectUrl = ue.projectUrl;
    activity.push(item);
  }

  if (isOwn) {
    const allUe = await UserEvent.find({ userId: uid }).select("eventId").lean();
    const touchedSet = new Set(allUe.map((r) => r.eventId.toString()));
    const scores = await Score.find({ userId: uid }).select("eventId").lean();
    const skippedIds = scores
      .map((s) => s.eventId)
      .filter((eid) => !touchedSet.has(eid.toString()));
    if (skippedIds.length > 0) {
      const skippedEvents = await Event.find({ _id: { $in: skippedIds } })
        .select("title startDate")
        .sort({ startDate: -1 })
        .lean();
      for (const e of skippedEvents) {
        activity.push({
          eventId: e._id.toString(),
          title: e.title,
          startDate: istDateString(e.startDate) ?? "",
          mark: "skipped",
          themes: [],
        });
      }
    }
  }

  return {
    handle,
    name: user.name,
    counts: { registered, submitted, won },
    activity,
    isOwn,
    graphData: buildGraphData(activity, handle),
  };
}

export async function getOwnProfile(uid) {
  const user = await User.findById(uid).select("handle termsAcceptedAt profilePublic").lean();
  if (!user) throw new ProfileError(404, "not found");
  return {
    handle: user.handle ?? null,
    profilePublic: Boolean(user.profilePublic),
    termsAcceptedAt: user.termsAcceptedAt ? user.termsAcceptedAt.toISOString() : null,
  };
}

export async function setProfile(uid, patch) {
  if (patch.handle !== undefined) {
    if (!HANDLE_RE.test(patch.handle)) throw new ProfileError(400, "invalid handle format");
    if (RESERVED_HANDLES.has(patch.handle)) throw new ProfileError(400, "handle is reserved");

    if (!patch.termsAccepted) {
      const user = await User.findById(uid).select("termsAcceptedAt").lean();
      if (!user || !user.termsAcceptedAt) {
        throw new ProfileError(400, "terms must be accepted to set a handle");
      }
    }
  }

  const update = {};
  if (patch.handle !== undefined) update.handle = patch.handle;
  if (patch.profilePublic !== undefined) update.profilePublic = patch.profilePublic;

  if (patch.termsAccepted === true) {
    const existing = await User.findById(uid).select("termsAcceptedAt").lean();
    if (!existing?.termsAcceptedAt) update.termsAcceptedAt = new Date();
  }

  if (Object.keys(update).length === 0) return { ok: true };

  try {
    await User.updateOne({ _id: uid }, { $set: update });
  } catch (err) {
    if (err?.code === 11000) {
      throw new ProfileError(409, "handle already taken");
    }
    throw err;
  }

  return { ok: true };
}

export async function checkHandle(handle) {
  if (!HANDLE_RE.test(handle) || RESERVED_HANDLES.has(handle)) {
    return { available: false };
  }
  const taken = await User.exists({ handle });
  return { available: !taken };
}
