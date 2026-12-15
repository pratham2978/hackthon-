const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Converts a stored date ("YYYY-MM-DD" or ISO with time) into an IST calendar day. */
function istDay(raw) {
  if (!raw) return null;
  const s = raw instanceof Date ? raw.toISOString() : String(raw);
  const m = ISO_DATE.exec(s);
  if (!m) return null;
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(s) && s.length > 10;
  const d = new Date(hasZone ? s : `${m[0]}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
}

function ymd(d) {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function addDays(d, n) {
  return new Date(d.getTime() + n * 86_400_000);
}

function resolveRange(e) {
  const start = istDay(e.startDate) ?? istDay(e.regDeadline);
  if (!start) return null;
  const end = istDay(e.endDate) ?? start;
  return { start, end: end < start ? start : end };
}

export function gcalLink(e) {
  const params = new URLSearchParams({ action: "TEMPLATE", text: e.title });
  const range = resolveRange(e);
  if (range) {
    params.set("dates", `${ymd(range.start)}/${ymd(range.end)}`);
  }
  const url = e.sources?.[0]?.url ?? e.url;
  if (url) params.set("details", url);
  if (e.city) params.set("location", e.city);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeText(s) {
  return String(s)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

function foldLine(line) {
  const out = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, "utf8");
    if (bytes + size > 75) {
      out.push(current);
      current = " ";
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n");
}

function dtStamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function toIcsFeed(events, calName = "HackRadar") {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HackRadar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calName)}`,
  ];
  const stamp = dtStamp();
  for (const e of events) {
    const range = resolveRange(e);
    if (!range) continue;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${e.id}@hackradar`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${ymd(range.start)}`);
    lines.push(`DTEND;VALUE=DATE:${ymd(addDays(range.end, 1))}`);
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    const url = e.sources?.[0]?.url;
    if (url) lines.push(`URL:${url}`);
    if (e.city) lines.push(`LOCATION:${escapeText(e.city)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
