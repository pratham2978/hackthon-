import { makeEventRecord, teamSizeText } from "../normalize.js";

const API_URL = "https://unstop.com/api/public/opportunity/search-result";
const PER_PAGE = 100;
const MAX_PAGES = 20;
const CURRENCY = { "fa-rupee": "₹", "fa-dollar": "$" };

export function entryFee(item) {
  if (!item.isPaid) return null;
  const services = item.payment_services ?? [];
  const amounts = [
    ...new Set(
      services
        .map((p) => (p?.amount ? Math.trunc(Number(p.amount)) : 0))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ].sort((a, b) => a - b);
  if (amounts.length === 0) return "paid";
  const fmt = (n) => `₹${n.toLocaleString("en-US")}`;
  return amounts.length === 1
    ? fmt(amounts[0])
    : `${fmt(amounts[0])}–${fmt(amounts[amounts.length - 1])}`;
}

export function prizeTotal(prizes = []) {
  const totals = new Map();
  for (const p of prizes ?? []) {
    if (p?.cash) {
      const sym = CURRENCY[p.currency] ?? "";
      totals.set(sym, (totals.get(sym) ?? 0) + Math.trunc(Number(p.cash)));
    }
  }
  const parts = [];
  for (const [sym, amount] of totals) {
    parts.push(`${sym}${amount.toLocaleString("en-US")}`);
  }
  return parts.join(" + ") || null;
}

const parseTs = (v) => (v ? new Date(v) : null);

export function parseUnstopItem(item) {
  const regn = item.regnRequirements ?? {};
  const address = item.address_with_country_logo ?? {};
  const mode =
    item.region === "online" || item.region === "offline" || item.region === "hybrid"
      ? item.region
      : null;
  const inPerson = mode === "offline" || mode === "hybrid";

  const eligible = (item.filters ?? [])
    .filter((f) => f?.type === "eligible" && f.name)
    .map((f) => f.name);

  const rawThemes = [
    ...(item.workfunction ?? []).map((w) => w?.name),
    ...(item.required_skills ?? []).map((s) => s?.skill_name),
  ].filter(Boolean);
  const themes = [...new Set(rawThemes)];

  return makeEventRecord({
    source: "unstop",
    sourceId: String(item.id),
    url: item.seo_url,
    title: String(item.title ?? "").trim(),
    organizer: item.organisation?.name ?? null,
    mode,
    city: inPerson ? address.city || null : null,
    country: inPerson ? address.country?.name || null : null,
    regDeadline: parseTs(regn.end_regn_dt),
    endDate: parseTs(item.end_date),
    prizeText: prizeTotal(item.prizes),
    themes,
    eligibility: eligible.join(", ") || null,
    teamSize: teamSizeText(regn.min_team_size, regn.max_team_size),
    entryFee: entryFee(item),
    registrations: item.registerCount ?? null,
    raw: item,
  });
}

export const UnstopSource = {
  name: "unstop",
  async fetch(client) {
    const items = new Map();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const resp = await client.getJson(API_URL, {
        params: {
          opportunity: "hackathons",
          oppstatus: "open",
          per_page: PER_PAGE,
          page,
        },
        headers: { Accept: "application/json" },
      });
      const data = resp.data ?? {};
      for (const item of data.data ?? []) {
        items.set(item.id, item);
      }
      if (page >= (data.last_page ?? 1)) break;
    }
    const records = [];
    for (const item of items.values()) {
      try {
        records.push(parseUnstopItem(item));
      } catch (err) {
        console.error(`unstop: skipping unparseable item ${item?.id}:`, err);
      }
    }
    return records;
  },
};
