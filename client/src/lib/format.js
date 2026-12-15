const TZ = "Asia/Kolkata";

const DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const HM = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatIst(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const date = DATE.format(d);
  if (HM.format(d) === "00:00") return date;
  return `${date}, ${TIME.format(d).replace(/\s/g, " ")} IST`;
}

const SOURCE_NAMES = { mlh: "MLH", devpost: "Devpost", devfolio: "Devfolio", unstop: "Unstop" };

export function sourceLabel(key) {
  return SOURCE_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export function formatIstDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : DATE.format(d);
}
