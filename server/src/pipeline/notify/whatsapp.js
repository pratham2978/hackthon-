import { gcalLink } from "../../lib/calendar.js";
import { istDateString } from "../../lib/ist.js";
import { dropPicks, isDigestEmpty } from "../digest.js";
import { formatDeadline } from "./discord.js";

const API_URL = "https://api.callmebot.com/whatsapp.php";
const MAX_CHARS = 1000;
const DEFAULT_MAX_PER_RUN = 5;
const TITLE_MAX = 80;
const PICKS_MAX = 3;
const WHY_MAX = 90;

export class WhatsAppError extends Error {
  constructor(message) {
    super(message);
    this.name = "WhatsAppError";
  }
}

export class CapReached extends WhatsAppError {
  constructor(message) {
    super(message);
    this.name = "CapReached";
  }
}

function itemLine(num, item, label = null) {
  const title =
    item.title.length <= TITLE_MAX ? item.title : `${item.title.slice(0, TITLE_MAX - 1)}…`;
  return `${label ?? `${num}.`} ${title} (${formatDeadline(item)})`;
}

function gcalSuffix(item) {
  if (!item.deadline) return "";
  const dateStr = istDateString(item.deadline);
  return `\n   gcal: ${gcalLink({ title: item.title, startDate: dateStr, url: item.url, city: item.city })}`;
}

function pickLine(num, item) {
  let line = itemLine(num, item, `Pick ${num}:`);
  if (item.why) {
    const why = item.why.length <= WHY_MAX ? item.why : `${item.why.slice(0, WHY_MAX - 1)}…`;
    line += ` - ${why}`;
  }
  if (item.clash) line += ` [clashes with ${item.clash}]`;
  return line;
}

export function shortWhatsAppText(digest, siteUrl, top = 3) {
  if (isDigestEmpty(digest)) {
    return `HackRadar ${digest.day}: Nothing new today. ${siteUrl}`;
  }
  const head = `HackRadar ${digest.day}: ${digest.newTotal} new, ${digest.closingTotal} closing soon.`;
  const picks = digest.picks.slice(0, PICKS_MAX);
  const { kept: newItems, dropped: newGone } = dropPicks(digest.new, picks);
  const { kept: closingItems, dropped: closingGone } = dropPicks(digest.closing, picks);
  const items = [...newItems, ...closingItems].slice(0, top);
  const total = digest.newTotal + digest.closingTotal - newGone - closingGone;

  const lines = [head];
  if (picks.length > 0) {
    lines.push("Picked for you:", ...picks.map((p, i) => pickLine(i + 1, p)));
    lines.push(`Everything else: ${siteUrl.replace(/\/+$/, "")}/events`);
  }
  items.forEach((item, i) => lines.push(itemLine(i + 1, item) + gcalSuffix(item)));
  if (total > items.length) lines.push(`...and ${total - items.length} more.`);

  const text = lines.join("\n");
  const tail = `\nAll details and sources: ${siteUrl}`;
  const room = MAX_CHARS - tail.length;
  return (text.length <= room ? text : `${text.slice(0, room - 1)}…`) + tail;
}

export class WhatsAppSender {
  constructor({ maxPerRun = DEFAULT_MAX_PER_RUN, fetchImpl = fetch } = {}) {
    this.maxPerRun = maxPerRun;
    this._fetch = fetchImpl;
    this._sent = 0;
  }

  async sendText(phone, apikey, text) {
    if (this._sent >= this.maxPerRun) {
      throw new CapReached(`per-run cap of ${this.maxPerRun} WhatsApp messages reached`);
    }
    const u = new URL(API_URL);
    u.searchParams.set("phone", phone);
    u.searchParams.set("apikey", apikey);
    u.searchParams.set("text", text.slice(0, MAX_CHARS));
    let resp;
    try {
      resp = await this._fetch(u.toString(), { signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      throw new WhatsAppError(`CallMeBot request failed: ${err.name}`);
    }
    if (resp.status >= 400) {
      throw new WhatsAppError(`CallMeBot returned HTTP ${resp.status}`);
    }
    this._sent += 1;
  }
}
