import { loadConfig } from "../config/yaml.js";
import { redact } from "../lib/discordWebhook.js";
import { istDayStart, istToday } from "../lib/ist.js";
import { BusyPeriod, Event, Score, Send, User } from "../models/index.js";
import { clashLabel } from "../services/busyService.js";
import {
  deadlineOf,
  isDigestEmpty,
  nearCitiesForConfig,
  placeAllowsEvent,
  sortByDeadlineAndId,
  toDigestItems,
} from "./digest.js";
import { claimSend, markSend } from "./sends.js";

const KINDS_FOR_PRIORITY = {
  hackathon: ["hackathon"],
  contest: ["contest"],
  workshop: ["other"],
  fest: ["other"],
};
const ON = new Set(["top", "normal"]);

export function enabledKinds(priorities = {}) {
  const kinds = new Set();
  for (const [name, level] of Object.entries(priorities)) {
    if (ON.has(level)) {
      for (const k of KINDS_FOR_PRIORITY[name] ?? []) kinds.add(k);
    }
  }
  return kinds;
}

export async function recipients() {
  const users = await User.find({
    digestEnabled: true,
    onboardedAt: { $ne: null },
  })
    .sort({ _id: 1 })
    .lean();

  return users.map((u) => {
    const p = u.preferences ?? {};
    const chans = p.channels?.digest ?? [];
    const usable = [];
    for (const ch of chans) {
      if (ch === "discord" && u.discordWebhookEnc) usable.push(ch);
      else if (ch === "email" && u.emailEnc && u.emailHash && u.emailVerified !== false) usable.push(ch);
      else if (ch === "whatsapp" && u.callmebotPhoneEnc && u.callmebotKeyEnc) usable.push(ch);
    }
    return {
      userId: u._id.toString(),
      channels: usable,
      discordWebhookEnc: u.discordWebhookEnc ?? null,
      emailEnc: u.emailEnc ?? null,
      callmebotPhoneEnc: u.callmebotPhoneEnc ?? null,
      callmebotKeyEnc: u.callmebotKeyEnc ?? null,
      homeCity: p.homeCity ?? "pune",
      radiusKm: p.radiusKm ?? 150,
      format: p.format ?? "online_near",
      priorities: p.priorities ?? { hackathon: "top", contest: "normal" },
      hasThemes: Array.isArray(p.themes) && p.themes.length > 0,
    };
  });
}

async function placeAllowsForRecipient(r, openEvents) {
  if (r.format === "anything") return () => true;
  if (r.format === "online") return (e) => e.mode === "online" || e.mode == null;
  const near = await nearCitiesForConfig({ home_city: r.homeCity, radius_km: r.radiusKm });
  const nearSet = near ? new Set(near) : null;
  if (r.format === "in_person") {
    return (e) =>
      (e.mode === "offline" || e.mode === "hybrid") &&
      (nearSet === null || Boolean(e.city && nearSet.has(e.city)));
  }
  return (e) => placeAllowsEvent(e, nearSet);
}

async function picksForRecipient(r, newItems, closingItems, todayYmd, topN) {
  const combined = [...newItems, ...closingItems];
  const ids = combined.filter((i) => i.eventId != null).map((i) => i.eventId);
  if (ids.length === 0 || !r.hasThemes) return [];

  const scores = await Score.find({
    userId: r.userId,
    eventId: { $in: ids },
  }).lean();
  if (scores.length === 0) return [];

  const scoredMap = new Map(
    scores.map((s) => [s.eventId.toString(), { score: s.score, why: s.reason || null }]),
  );

  const [periods, eventDates] = await Promise.all([
    BusyPeriod.find({ userId: r.userId, endsOn: { $gte: todayYmd } })
      .sort({ startsOn: 1, endsOn: 1, _id: 1 })
      .lean(),
    Event.find({ _id: { $in: [...scoredMap.keys()] } })
      .select("startDate endDate submissionDeadline")
      .lean(),
  ]);

  const dateMap = new Map(eventDates.map((d) => [d._id.toString(), d]));
  const candidates = [];

  for (const item of combined) {
    const sc = scoredMap.get(item.eventId);
    if (!sc) continue;
    const dates = dateMap.get(item.eventId);
    const clash = clashLabel(
      item.mode,
      dates?.startDate ?? null,
      dates?.endDate ?? null,
      dates?.submissionDeadline ?? null,
      periods,
    );
    candidates.push({
      hasClash: clash !== null,
      score: sc.score,
      noDeadline: item.deadline === null,
      deadlineMs: item.deadline ? item.deadline.getTime() : Infinity,
      item: { ...item, why: sc.why, clash },
    });
  }

  candidates.sort(
    (a, b) =>
      Number(a.hasClash) - Number(b.hasClash) ||
      b.score - a.score ||
      Number(a.noDeadline) - Number(b.noDeadline) ||
      a.deadlineMs - b.deadlineMs,
  );
  return candidates.slice(0, topN).map((c) => c.item);
}

export async function itemsFor(r, since, now = new Date(), preloadedOpen = null) {
  const cfg = loadConfig("settings").digest;
  const limit = cfg.list_limit;
  const today = istDayStart(now);
  const soon = new Date(today.getTime() + (cfg.closing_soon_days + 1) * 86_400_000);
  const sinceDate = since ?? new Date(0);

  const kinds = enabledKinds(r.priorities);
  const hasHack = kinds.has("hackathon");
  const otherKinds = new Set([...kinds].filter((k) => k !== "hackathon"));

  const openEvents = preloadedOpen ?? sortByDeadlineAndId(await Event.find({ status: "open" }).lean());
  const placeOk = await placeAllowsForRecipient(r, openEvents);

  const isNew = (e) => {
    const dl = deadlineOf(e);
    return e.firstSeenAt > sinceDate && (dl === null || dl >= soon);
  };
  const isClosing = (e) => {
    const dl = deadlineOf(e);
    return dl !== null && dl >= today && dl < soon;
  };

  const hackPlaced = hasHack
    ? openEvents.filter((e) => (e.kind ?? "hackathon") === "hackathon" && placeOk(e))
    : [];
  const otherPlaced =
    otherKinds.size > 0
      ? openEvents.filter((e) => otherKinds.has(e.kind ?? "hackathon") && placeOk(e))
      : [];

  const newEvents = hackPlaced.filter(isNew);
  const closingEvents = hackPlaced.filter(isClosing);
  const contestEvents = otherPlaced.filter(isNew);

  const newItems = await toDigestItems(newEvents.slice(0, limit));
  const closingItems = await toDigestItems(closingEvents.slice(0, limit));
  const contestsItems = await toDigestItems(contestEvents.slice(0, limit));

  let picks = [];
  try {
    picks = await picksForRecipient(r, newItems, closingItems, istToday(now), cfg.top_n);
  } catch (err) {
    console.error(`user ${r.userId} picks failed, sending without:`, redact(`${err.name}: ${err.message}`));
  }

  return {
    day: istToday(now),
    new: newItems,
    newTotal: newEvents.length,
    closing: closingItems,
    closingTotal: closingEvents.length,
    openTotal: hackPlaced.length,
    contests: contestsItems,
    contestsTotal: contestEvents.length,
    farHidden: 0,
    radiusKm: null,
    picks,
  };
}

async function lastSentAt(userId) {
  const row = await Send.findOne({ userId, status: "sent" })
    .sort({ sentAt: -1 })
    .select("sentAt")
    .lean();
  return row?.sentAt ?? null;
}

export async function runUserDigests(now, senders) {
  const istDate = istToday(now);
  const summary = { sent: 0, failed: 0, empty: 0, alreadySent: 0 };
  const recs = await recipients();
  const openEvents = sortByDeadlineAndId(await Event.find({ status: "open" }).lean());

  for (const r of recs) {
    try {
      const current = await itemsFor(r, await lastSentAt(r.userId), now, openEvents);
      if (isDigestEmpty(current)) {
        summary.empty += 1;
        console.info(`user ${r.userId}: nothing new to send today`);
        continue;
      }
      for (const channel of r.channels) {
        const sender = senders[channel];
        if (!sender) continue;
        if (!(await claimSend(r.userId, istDate, channel))) {
          summary.alreadySent += 1;
          continue;
        }
        try {
          await sender(r, current);
          await markSend(r.userId, istDate, channel, "sent");
          summary.sent += 1;
        } catch (err) {
          await markSend(r.userId, istDate, channel, "failed");
          summary.failed += 1;
          console.error(
            `user ${r.userId} ${channel} send failed:`,
            redact(`${err.name}: ${err.message}`),
          );
        }
      }
    } catch (err) {
      summary.failed += 1;
      console.error(
        `user ${r.userId} digest build failed:`,
        redact(`${err.name}: ${err.message}`),
      );
    }
  }

  console.info(
    `user digests: ${summary.sent} sent, ${summary.failed} failed, ${summary.empty} empty, ${summary.alreadySent} already sent`,
  );
  return summary;
}
