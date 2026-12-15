export const IST_OFFSET_MS = 330 * 60_000;
const TZ = "Asia/Kolkata";

const DATE_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const TIME_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const HM_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const YMD_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar date in Asia/Kolkata as "YYYY-MM-DD". */
export function istToday(now = new Date()) {
  return YMD_FMT.format(now);
}

/** IST "YYYY-MM-DD" for any Date or ISO timestamp; null when missing/invalid. */
export function istDateString(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : YMD_FMT.format(d);
}

/** Midnight IST (00:00:00+05:30) as a UTC Date for a "YYYY-MM-DD" string or Date. */
export function istDayStart(dayInput) {
  const ymd = typeof dayInput === "string" ? dayInput.slice(0, 10) : istToday(dayInput);
  return new Date(`${ymd}T00:00:00+05:30`);
}

/** Start of the current IST month (YYYY-MM-01 00:00 IST) as a Date. */
export function istMonthStart(now = new Date()) {
  const ymd = istToday(now);
  return new Date(`${ymd.slice(0, 7)}-01T00:00:00+05:30`);
}

/** "15 Oct 2026, 11:59 PM IST"; date only when midnight IST. */
export function formatIst(iso) {
  if (!iso) return null;
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const date = DATE_FMT.format(d);
  if (HM_FMT.format(d) === "00:00") return date;
  return `${date}, ${TIME_FMT.format(d).replace(/\s/g, " ")} IST`;
}

/** Date-only variant in IST. */
export function formatIstDate(iso) {
  if (!iso) return null;
  const d = iso instanceof Date ? iso : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : DATE_FMT.format(d);
}

/** Adds n calendar days to a "YYYY-MM-DD" string and returns "YYYY-MM-DD". */
export function addDaysYmd(ymd, n) {
  const ms = Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}
