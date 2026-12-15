import { decrypt, encrypt, keyFromEnv } from "../lib/crypto.js";
import { isDiscordWebhook } from "../lib/discordWebhook.js";
import { Place, Score, User } from "../models/index.js";

export const RADII = [50, 150, 300, 3000];
export const FORMATS = ["online_near", "online", "in_person", "anything"];
export const KINDS = ["hackathon", "contest", "workshop", "fest"];
export const LEVELS = ["top", "normal", "off"];
export const TOPICS = [
  "ai-ml",
  "web3",
  "web",
  "data",
  "hardware",
  "security",
  "design",
  "beginner",
];
export const MESSAGE_TYPES = ["digest", "ping", "reminders"];
export const CHANNELS = ["email", "discord", "whatsapp"];

export class ValidationError extends Error {
  constructor(field, message = `invalid ${field}`) {
    super(message);
    this.name = "ValidationError";
    this.field = field;
  }
}

export const DEFAULT_PREFS = {
  homeCity: "pune",
  radiusKm: 150,
  format: "online_near",
  priorities: { hackathon: "top", contest: "normal", workshop: "off", fest: "off" },
  topics: [],
  includeSocial: true,
  channels: { digest: ["email", "discord"], ping: ["discord"], reminders: ["email", "discord"] },
};

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function pickList(value, allowed, field) {
  if (!Array.isArray(value) || value.length > allowed.length) {
    throw new ValidationError(field);
  }
  const seen = new Set();
  for (const v of value) {
    if (typeof v !== "string" || !allowed.includes(v) || seen.has(v)) {
      throw new ValidationError(field);
    }
    seen.add(v);
  }
  return value;
}

export async function validatePrefs(input) {
  if (!isObj(input)) throw new ValidationError("prefs");
  const { homeCity, radiusKm, format, priorities, topics, includeSocial, channels } = input;

  if (typeof homeCity !== "string" || homeCity.length === 0 || homeCity.length > 64) {
    throw new ValidationError("homeCity");
  }
  const known = await Place.exists({ key: homeCity });
  if (!known) throw new ValidationError("homeCity");

  if (typeof radiusKm !== "number" || !RADII.includes(radiusKm)) {
    throw new ValidationError("radiusKm");
  }
  if (typeof format !== "string" || !FORMATS.includes(format)) {
    throw new ValidationError("format");
  }

  if (!isObj(priorities)) throw new ValidationError("priorities");
  const prio = {};
  for (const k of KINDS) {
    const v = priorities[k];
    if (typeof v !== "string" || !LEVELS.includes(v)) throw new ValidationError("priorities");
    prio[k] = v;
  }

  const topicList = pickList(topics, TOPICS, "topics");
  if (typeof includeSocial !== "boolean") throw new ValidationError("includeSocial");

  if (!isObj(channels)) throw new ValidationError("channels");
  const chans = {};
  for (const t of MESSAGE_TYPES) {
    chans[t] = pickList(channels[t], CHANNELS, "channels");
  }

  return {
    homeCity,
    radiusKm,
    format,
    priorities: prio,
    topics: topicList,
    includeSocial,
    channels: chans,
  };
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const PHONE_SHAPE = /^[0-9 +-]{7,20}$/;
const KEY_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

export function validateContact(input) {
  if (input === undefined || input === null) return {};
  if (!isObj(input)) throw new ValidationError("contact");
  const out = {};
  if (input.email !== undefined) {
    if (typeof input.email !== "string") throw new ValidationError("email");
    const e = input.email.trim().toLowerCase();
    if (e !== "" && (e.length > 254 || !EMAIL_SHAPE.test(e))) throw new ValidationError("email");
    out.email = e;
  }
  if (input.phone !== undefined) {
    if (typeof input.phone !== "string") throw new ValidationError("phone");
    const p = input.phone.trim();
    if (p !== "" && (!PHONE_SHAPE.test(p) || !/[0-9]/.test(p))) throw new ValidationError("phone");
    out.phone = p;
  }
  if (input.callmebotKey !== undefined) {
    if (typeof input.callmebotKey !== "string") throw new ValidationError("callmebotKey");
    const k = input.callmebotKey.trim();
    if (k !== "" && !KEY_SHAPE.test(k)) throw new ValidationError("callmebotKey");
    out.callmebotKey = k;
  }
  if (input.discordWebhook !== undefined) {
    if (typeof input.discordWebhook !== "string") {
      throw new ValidationError("discordWebhook", "That is not a Discord webhook URL.");
    }
    const w = input.discordWebhook.trim();
    if (w !== "" && !isDiscordWebhook(w)) {
      throw new ValidationError("discordWebhook", "That is not a Discord webhook URL.");
    }
    out.discordWebhook = w;
  }
  return out;
}

export async function getPrefs(uid) {
  const user = await User.findById(uid)
    .select(
      "preferences emailEnc emailHash callmebotPhoneEnc callmebotKeyEnc discordWebhookEnc",
    )
    .lean();
  if (!user) return null;

  const needsKey = Boolean(user.emailEnc || user.callmebotPhoneEnc);
  const key = needsKey ? keyFromEnv() : null;

  const contact = {
    email: user.emailEnc ? decrypt(user.emailEnc, key) : null,
    emailLocked: Boolean(user.emailHash),
    phone: user.callmebotPhoneEnc ? decrypt(user.callmebotPhoneEnc, key) : null,
    hasCallmebotKey: Boolean(user.callmebotKeyEnc),
    discordWebhookSet: Boolean(user.discordWebhookEnc),
  };

  const p = user.preferences;
  const prefs = p?.homeCity
    ? {
        homeCity: p.homeCity,
        radiusKm: Number(p.radiusKm),
        format: p.format,
        priorities: {
          hackathon: p.priorities?.hackathon ?? "top",
          contest: p.priorities?.contest ?? "normal",
          workshop: p.priorities?.workshop ?? "off",
          fest: p.priorities?.fest ?? "off",
        },
        topics: p.themes ?? [],
        includeSocial: p.includeSocial ?? true,
        channels: {
          digest: p.channels?.digest ?? ["email", "discord"],
          ping: p.channels?.ping ?? ["discord"],
          reminders: p.channels?.reminders ?? ["email", "discord"],
        },
      }
    : DEFAULT_PREFS;

  return { ...prefs, contact };
}

export async function savePrefs(uid, prefs, contact = {}) {
  const needsKey = Boolean(
    contact.email || contact.phone || contact.callmebotKey || contact.discordWebhook,
  );
  const key = needsKey ? keyFromEnv() : null;

  const user = await User.findById(uid).select("emailHash onboardedAt preferences").lean();
  if (!user) throw new Error("user not found");

  const oldThemes = user.preferences?.themes ?? [];
  const oldFormat = user.preferences?.format;
  const sameTopics = (a, b) =>
    a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
  const scoresStale =
    prefs.topics.length === 0 ||
    !oldFormat ||
    oldFormat !== prefs.format ||
    !sameTopics(oldThemes, prefs.topics);

  if (scoresStale) {
    await Score.deleteMany({ userId: uid });
  }

  const update = {
    "preferences.homeCity": prefs.homeCity,
    "preferences.radiusKm": prefs.radiusKm,
    "preferences.format": prefs.format,
    "preferences.priorities": prefs.priorities,
    "preferences.themes": prefs.topics,
    "preferences.includeSocial": prefs.includeSocial,
    "preferences.channels": prefs.channels,
  };
  if (!user.onboardedAt) {
    update.onboardedAt = new Date();
  }

  const locked = Boolean(user.emailHash);
  const setEnc = (field, val) => {
    if (val === undefined) return;
    update[field] = val === "" ? null : encrypt(val, key);
  };
  if (!locked) setEnc("emailEnc", contact.email);
  setEnc("callmebotPhoneEnc", contact.phone);
  setEnc("callmebotKeyEnc", contact.callmebotKey);
  setEnc("discordWebhookEnc", contact.discordWebhook);

  await User.updateOne({ _id: uid }, { $set: update });
}
