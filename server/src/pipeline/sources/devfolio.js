import { makeEventRecord, teamSizeText } from "../normalize.js";

const API_URL = "https://api.devfolio.co/api/hackathons";
const MAX_PAGES = 10;

const parseTs = (v) => (v ? new Date(v) : null);

export function parseDevfolioItem(item) {
  const setting = item.hackathon_setting ?? {};
  const online = Boolean(item.is_online);
  const sub = setting.subdomain || item.slug;
  const cleanSetting = { ...setting };
  delete cleanSetting.contact_email;
  const raw = { ...item, hackathon_setting: cleanSetting };

  return makeEventRecord({
    source: "devfolio",
    sourceId: item.uuid,
    url: `https://${sub}.devfolio.co/`,
    title: String(item.name ?? "").trim(),
    mode: online ? "online" : "offline",
    city: online ? null : item.city || item.state || null,
    country: online ? null : item.country ?? null,
    regDeadline: parseTs(setting.reg_ends_at),
    startDate: parseTs(item.starts_at),
    endDate: parseTs(item.ends_at),
    themes: (item.themes ?? []).map((t) => t?.name).filter(Boolean),
    teamSize: teamSizeText(item.team_min, item.team_size),
    registrations: item.participants_count ?? null,
    raw,
  });
}

export const DevfolioSource = {
  name: "devfolio",
  async fetch(client) {
    const items = new Map();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const data = await client.getJson(API_URL, {
        params: { filter: "application_open", page },
      });
      for (const item of data.result ?? []) {
        items.set(item.uuid, item);
      }
      if (page >= (data.pages ?? 1)) break;
    }
    const records = [];
    for (const item of items.values()) {
      try {
        records.push(parseDevfolioItem(item));
      } catch (err) {
        console.error(`devfolio: skipping unparseable item ${item?.uuid}:`, err);
      }
    }
    return records;
  },
};
