import { cleanPrize, istDayStart, makeEventRecord, parseDateRange } from "../normalize.js";

const API_URL = "https://devpost.com/api/hackathons";
const PER_PAGE = 40;
const MAX_PAGES = 25;

export function parseDevpostItem(item) {
  let start = null;
  let deadline = null;
  const dates = parseDateRange(item.submission_period_dates ?? "");
  if (dates) {
    start = istDayStart(dates[0]);
    deadline = istDayStart(dates[1]);
  } else {
    console.warn(`devpost ${item.id}: unknown date format ${JSON.stringify(item.submission_period_dates)}`);
  }

  const loc = item.displayed_location ?? {};
  const online = loc.icon === "globe";
  return makeEventRecord({
    source: "devpost",
    sourceId: String(item.id),
    url: item.url,
    title: String(item.title ?? "").trim(),
    organizer: item.organization_name || null,
    mode: online ? "online" : "offline",
    city: online ? null : String(loc.location ?? "").trim() || null,
    startDate: start,
    submissionDeadline: deadline,
    endDate: deadline,
    prizeText: cleanPrize(item.prize_amount),
    themes: (item.themes ?? []).map((t) => t.name).filter(Boolean),
    inviteOnly: Boolean(item.invite_only),
    registrations: item.registrations_count ?? null,
    raw: item,
  });
}

export const DevpostSource = {
  name: "devpost",
  async fetch(client) {
    const items = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const data = await client.getJson(API_URL, {
        params: { "status[]": "open", per_page: PER_PAGE, page },
      });
      const batch = data.hackathons ?? [];
      items.push(...batch);
      if (batch.length === 0 || items.length >= (data.meta?.total_count ?? 0)) {
        break;
      }
    }
    const records = [];
    for (const item of items) {
      try {
        records.push(parseDevpostItem(item));
      } catch (err) {
        console.error(`devpost: skipping unparseable item ${item?.id}:`, err);
      }
    }
    return records;
  },
};
