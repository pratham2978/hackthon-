import { gcalLink } from "../../lib/calendar.js";
import { istDateString } from "../../lib/ist.js";
import { dropPicks, isDigestEmpty } from "../digest.js";

const DESCRIPTION_LIMIT = 4000;
const EMBEDS_TOTAL_BUDGET = 5600;
const TITLE_MAX = 120;
const ORGANIZER_MAX = 60;
const SUMMARY_MAX = 160;
const DISCLAIMER =
  "Dates, prizes and fees are copied from each platform's listing. Confirm on the event page.";
const COLOR_NEW = 0x5865f2;
const COLOR_CLOSING = 0xed4245;
const COLOR_CONTESTS = 0x99aab5;
const COLOR_PICKS = 0xfee75c;
const KIND_LABEL = { reg: "reg closes", submit: "submit by", ends: "ends" };
const MD_SPECIAL = /([\\*_~`|\[\]>])/g;
const TZ = "Asia/Kolkata";

export function escapeMd(text) {
  return String(text).replace(MD_SPECIAL, "\\$1");
}

export function formatDeadline(item) {
  if (!item.deadline) return "no deadline listed";
  const d = item.deadline instanceof Date ? item.deadline : new Date(item.deadline);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  let when = `${get("day")} ${get("month")}`;
  if (get("hour") !== "00" || get("minute") !== "00") {
    const timeStr = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .format(d)
      .replace(/\s+/g, " ");
    when += `, ${timeStr}`;
  }
  return `${KIND_LABEL[item.deadlineKind] ?? "deadline"} ${when}`;
}

export function trustFlags(item) {
  const flags = [];
  if (item.platforms && item.platforms.length > 1) {
    flags.push(`✅ listed on ${item.platforms.join(" + ")}`);
  }
  if (item.entryFee) {
    const fee = item.entryFee === "paid" ? "paid entry" : `${item.entryFee} entry fee`;
    flags.push(`💰 ${fee}`);
  }
  if (item.inviteOnly) flags.push("🔒 invite-only");
  if (!item.organizer && item.source !== "devfolio") flags.push("⚠️ no organiser listed");
  if (item.datesSuspect) flags.push("⚠️ dates look inconsistent, check the page");
  return flags;
}

export function formatItem(item) {
  let where =
    item.mode === "online"
      ? "Online"
      : item.city || (item.mode ? item.mode[0].toUpperCase() + item.mode.slice(1) : "?");
  if (item.mode === "hybrid") {
    where = item.city ? `Hybrid · ${item.city}` : "Hybrid";
  }
  const parts = [formatDeadline(item), where];
  if (item.organizer) parts.unshift(`by ${escapeMd(item.organizer.slice(0, ORGANIZER_MAX))}`);
  if (item.prizeText) parts.push(item.prizeText);
  if (item.registrations) parts.push(`👥 ${Number(item.registrations).toLocaleString("en-US")}`);
  parts.push(item.source);

  const title =
    item.title.length <= TITLE_MAX ? item.title : `${item.title.slice(0, TITLE_MAX - 1)}…`;
  const url = item.url.replace(/ /g, "%20").replace(/\)/g, "%29");
  let line = `**[${escapeMd(title)}](${url})**\n${parts.join(" · ")}`;
  if (item.summary) {
    let text = item.summary.trim().replace(/\s+/g, " ");
    if (text.length > SUMMARY_MAX) text = `${text.slice(0, SUMMARY_MAX - 1)}…`;
    line += `\n*${escapeMd(text)}*`;
  }
  const flags = trustFlags(item);
  let result = flags.length > 0 ? `${line}\n${flags.join(" · ")}` : line;
  if (item.deadline) {
    const dateStr = istDateString(item.deadline);
    const cal = gcalLink({ title: item.title, startDate: dateStr, url: item.url, city: item.city });
    result += `\n📅 [Add to Google Calendar](${cal})`;
  }
  return result;
}

export function formatPick(item) {
  const formatted = formatItem(item);
  const idx = formatted.indexOf("\n");
  const head = idx === -1 ? formatted : formatted.slice(0, idx);
  const rest = idx === -1 ? "" : formatted.slice(idx + 1);
  const lines = [item.clash ? `~~${head}~~` : head];
  if (rest) lines.push(rest);
  if (item.why) lines.push(`💡 ${escapeMd(item.why.trim().replace(/\s+/g, " "))}`);
  if (item.clash) lines.push(`⚠️ Clashes with ${escapeMd(item.clash)}`);
  return lines.join("\n");
}

function fitItems(items, budget, fmt) {
  const max = Math.min(budget, DESCRIPTION_LIMIT) - 40;
  const lines = [];
  let length = 0;
  for (const item of items) {
    const line = fmt(item);
    if (length + line.length + 2 > max) break;
    lines.push(line);
    length += line.length + 2;
  }
  return lines;
}

function section(title, items, total, color, budget, fmt = formatItem) {
  const lines = fitItems(items, budget, fmt);
  if (total > lines.length) {
    lines.push(`*…and ${total - lines.length} more*`);
  }
  return { title, description: lines.join("\n\n"), color };
}

export function renderDiscordDigest(digest) {
  let header = `🛰️ **HackRadar** · ${digest.day} · ${digest.openTotal} open hackathons tracked`;
  if (digest.farHidden) {
    header += `\n-# ${digest.farHidden} in-person events farther than ${digest.radiusKm} km hidden.`;
  }
  header += `\n-# ${DISCLAIMER}`;
  if (isDigestEmpty(digest)) {
    return { content: `${header}\nNothing new today and nothing closing in the next 3 days.` };
  }

  const counted = [
    digest.picks.length > 0,
    digest.newTotal > 0,
    digest.closingTotal > 0,
    digest.contestsTotal > 0,
  ].filter(Boolean).length;
  const budget = Math.floor(EMBEDS_TOTAL_BUDGET / Math.max(counted, 1));
  const embeds = [];

  let newItems = digest.new;
  let closingItems = digest.closing;
  let newGone = 0;
  let closingGone = 0;

  if (digest.picks.length > 0) {
    const lines = fitItems(digest.picks, budget, formatPick);
    if (lines.length > 0) {
      const rendered = digest.picks.slice(0, lines.length);
      embeds.push({
        title: `⭐ Picked for you (${lines.length})`,
        description: lines.join("\n\n"),
        color: COLOR_PICKS,
      });
      const dn = dropPicks(digest.new, rendered);
      newItems = dn.kept;
      newGone = dn.dropped;
      const dc = dropPicks(digest.closing, rendered);
      closingItems = dc.kept;
      closingGone = dc.dropped;
    }
  }

  const newLeft = digest.newTotal - newGone;
  const closingLeft = digest.closingTotal - closingGone;
  if (newItems.length > 0 || newLeft > 0) {
    embeds.push(section(`🆕 New (${digest.newTotal})`, newItems, newLeft, COLOR_NEW, budget));
  }
  if (closingItems.length > 0 || closingLeft > 0) {
    embeds.push(
      section(
        `⏰ Closing within 3 days (${digest.closingTotal})`,
        closingItems,
        closingLeft,
        COLOR_CLOSING,
        budget,
      ),
    );
  }
  if (digest.contestsTotal > 0) {
    embeds.push(
      section(
        `🧩 Contests & other (${digest.contestsTotal})`,
        digest.contests,
        digest.contestsTotal,
        COLOR_CONTESTS,
        budget,
      ),
    );
  }

  return { content: header, embeds, allowed_mentions: { parse: [] } };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendDiscordWebhook(
  webhookUrl,
  payload,
  { fetchImpl = fetch, sleep = defaultSleep } = {},
) {
  for (let i = 0; i < 3; i++) {
    const resp = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    if (resp.status === 429) {
      const body = await resp.json().catch(() => ({}));
      const wait = Number(body.retry_after ?? 1);
      console.warn(`discord rate limited, waiting ${wait.toFixed(1)}s`);
      await sleep(wait * 1000);
      continue;
    }
    if (!resp.ok) {
      throw new Error(`Discord webhook HTTP ${resp.status}`);
    }
    return;
  }
  throw new Error("Discord webhook failed after retries");
}
