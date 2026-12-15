import { createHash } from "node:crypto";
import { istDayStart } from "../lib/ist.js";

const MONTHS = Object.fromEntries(
  "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").map((m, i) => [m, i + 1]),
);

const RANGE_RE =
  /^(?<m1>[A-Z][a-z]{2}) (?<d1>\d{1,2})(?:, (?<y1>\d{4}))?(?: - (?:(?<m2>[A-Z][a-z]{2}) )?(?<d2>\d{1,2}), (?<y2>\d{4}))?$/;
const TAG_RE = /<[^>]+>/g;

export { istDayStart };

/** Pad 2 digits */
const pad2 = (n) => String(n).padStart(2, "0");

/** Parse Devpost-style display ranges -> [startYmd, endYmd] or null. */
export function parseDateRange(text) {
  const m = RANGE_RE.exec(String(text ?? "").trim());
  if (!m?.groups) return null;
  const { m1, d1, y1, m2, d2, y2 } = m.groups;
  const month1 = MONTHS[m1];
  if (!month1) return null;
  if (d2 === undefined) {
    const y = Number(y1);
    const ymd = `${y}-${pad2(month1)}-${pad2(Number(d1))}`;
    return [ymd, ymd];
  }
  const endYear = Number(y2 || y1);
  const month2 = m2 ? MONTHS[m2] : month1;
  if (!month2) return null;
  const startYear = y1 ? Number(y1) : month1 > month2 ? endYear - 1 : endYear;
  return [
    `${startYear}-${pad2(month1)}-${pad2(Number(d1))}`,
    `${endYear}-${pad2(month2)}-${pad2(Number(d2))}`,
  ];
}

export function teamSizeText(lo, hi) {
  if (!lo && !hi) return null;
  if (lo === hi || !hi) return String(lo || hi);
  return `${lo || 1}-${hi}`;
}

export function cleanPrize(html) {
  if (!html) return null;
  const text = String(html).replace(TAG_RE, "").replace(/\s+/g, "");
  if (!text || !/[1-9]/.test(text)) return null;
  return text;
}

export function makeEventRecord(input) {
  return {
    source: input.source,
    sourceId: String(input.sourceId),
    url: input.url,
    title: input.title,
    organizer: input.organizer ?? null,
    mode: input.mode ?? null,
    city: input.city ?? null,
    country: input.country ?? null,
    regDeadline: input.regDeadline ?? null,
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    submissionDeadline: input.submissionDeadline ?? null,
    prizeText: input.prizeText ?? null,
    themes: Array.isArray(input.themes) ? [...input.themes] : [],
    eligibility: input.eligibility ?? null,
    teamSize: input.teamSize ?? null,
    inviteOnly: Boolean(input.inviteOnly),
    entryFee: input.entryFee ?? null,
    registrations: input.registrations ?? null,
    raw: input.raw ?? {},
  };
}

/** Stable SHA-256 hash of normalized event fields (excluding volatile registrations & raw). */
export function contentHash(rec) {
  const normDate = (d) => (d instanceof Date ? d.toISOString() : d ?? null);
  const payload = {
    city: rec.city ?? null,
    country: rec.country ?? null,
    eligibility: rec.eligibility ?? null,
    endDate: normDate(rec.endDate),
    entryFee: rec.entryFee ?? null,
    inviteOnly: Boolean(rec.inviteOnly),
    mode: rec.mode ?? null,
    organizer: rec.organizer ?? null,
    prizeText: rec.prizeText ?? null,
    regDeadline: normDate(rec.regDeadline),
    source: rec.source,
    sourceId: rec.sourceId,
    startDate: normDate(rec.startDate),
    submissionDeadline: normDate(rec.submissionDeadline),
    teamSize: rec.teamSize ?? null,
    themes: rec.themes ?? [],
    title: rec.title,
    url: rec.url,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
