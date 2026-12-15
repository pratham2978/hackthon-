import { loadConfig } from "../config/yaml.js";
import { Event, Place } from "../models/index.js";

const _key = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

let cachedTable = null;

function getTable() {
  if (cachedTable) return cachedTable;
  const places = loadConfig("places");
  const coords = new Map();
  const names = new Map();
  for (const [name, info] of Object.entries(places)) {
    coords.set(name, [info.lat, info.lon]);
    for (const alias of [name, ...(info.aliases ?? [])]) {
      names.set(_key(alias), name);
    }
  }
  cachedTable = { coords, names };
  return cachedTable;
}

export function clearPlaceCache() {
  cachedTable = null;
}

export function resolvePlace(city) {
  if (!city) return null;
  const { coords, names } = getTable();
  const parts = [city, ...String(city).split(",").reverse()];
  for (const part of parts) {
    const metro = names.get(_key(part));
    if (metro) return coords.get(metro);
  }
  return null;
}

const rad = (deg) => (deg * Math.PI) / 180;

export function distanceKm(a, b) {
  const [lat1, lon1] = a;
  const [lat2, lon2] = b;
  const h =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function nearCities(cities, home, radiusKm) {
  const origin = resolvePlace(home);
  if (!origin) throw new Error(`home city ${JSON.stringify(home)} is not in config/places.yaml`);
  const near = [];
  const unknown = [];
  for (const city of cities) {
    const spot = resolvePlace(city);
    if (!spot) unknown.push(city);
    else if (distanceKm(origin, spot) <= radiusKm) near.push(city);
  }
  return { near, unknown };
}

export async function syncPlaces() {
  const { coords } = getTable();
  const ops = [];
  for (const [key, [lat, lon]] of coords) {
    const name = key.charAt(0).toUpperCase() + key.slice(1);
    ops.push({
      updateOne: {
        filter: { key },
        update: { $set: { key, name, lat, lon } },
        upsert: true,
      },
    });
  }
  if (ops.length > 0) await Place.bulkWrite(ops);
  return ops.length;
}

export async function geocodeEvents() {
  const found = await Event.find({
    status: "open",
    mode: { $in: ["offline", "hybrid"] },
    city: { $ne: null },
  })
    .select("_id city")
    .lean();

  const ops = [];
  for (const ev of found) {
    const spot = resolvePlace(ev.city);
    if (spot) {
      ops.push({
        updateOne: {
          filter: { _id: ev._id },
          update: { $set: { lat: spot[0], lon: spot[1] } },
        },
      });
    }
  }
  if (ops.length > 0) await Event.bulkWrite(ops);
  return ops.length;
}
