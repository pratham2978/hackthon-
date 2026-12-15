import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { connectDb, disconnectDb } from "../config/db.js";
import { loadConfig } from "../config/yaml.js";
import { decrypt, keyFromEnv } from "../lib/crypto.js";
import { redact } from "../lib/discordWebhook.js";
import { istDayStart, istToday } from "../lib/ist.js";
import {
  closePastEvents,
  closeUnlistedEvents,
  finishRun,
  startRun,
  upsertEvents,
} from "./dbOps.js";
import { dedupeEvents } from "./dedupe.js";
import { buildDigest, lastDigestAt } from "./digest.js";
import { enrichSafely } from "./enrich.js";
import { renderDiscordDigest, sendDiscordWebhook } from "./notify/discord.js";
import { digestSenderFor } from "./notify/email.js";
import { shortWhatsAppText, WhatsAppSender } from "./notify/whatsapp.js";
import { geocodeEvents, syncPlaces } from "./place.js";
import { scoreSafely } from "./rank.js";
import { sendReminders } from "./reminders.js";
import { PoliteClient } from "./sources/base.js";
import { DevfolioSource } from "./sources/devfolio.js";
import { DevpostSource } from "./sources/devpost.js";
import { UnstopSource } from "./sources/unstop.js";
import { runUserDigests } from "./userDigest.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "../../..");
const LAST_RUN_PATH = path.join(ROOT_DIR, "data", "last_run.json");

const SOURCES = {
  devpost: DevpostSource,
  unstop: UnstopSource,
  devfolio: DevfolioSource,
};

function enabledSources() {
  const switches = loadConfig("sources");
  return Object.entries(SOURCES)
    .filter(([name]) => switches[name]?.enabled)
    .map(([, src]) => src);
}

export function writeLastRun(payload, outPath = LAST_RUN_PATH) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function fetchAndStore() {
  const counts = {};
  const errors = [];
  const started = new Date();
  const client = new PoliteClient();

  for (const source of enabledSources()) {
    let records;
    try {
      records = await source.fetch(client);
    } catch (err) {
      console.error(`source ${source.name} failed:`, err);
      errors.push(`${source.name}: ${err.name}: ${err.message}`);
      counts[source.name] = 0;
      continue;
    }

    try {
      const outcomes = await upsertEvents(records);
      const tally = {};
      for (const o of outcomes) tally[o] = (tally[o] ?? 0) + 1;
      counts[source.name] = records.length;
      if (records.length === 0) {
        errors.push(`${source.name}: returned 0 listings (API change or outage?)`);
      }
      console.info(`${source.name}: ${records.length} listings`, tally);
    } catch (err) {
      console.error(`storing ${source.name} failed:`, err);
      errors.push(`${source.name} store: ${err.name}: ${err.message}`);
      counts[source.name] = 0;
    }
  }

  const todayStart = istDayStart(istToday());
  console.info(`closed ${await closePastEvents(todayStart)} past events`);
  const healthy = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([name]) => name);
  console.info(`closed ${await closeUnlistedEvents(healthy, started)} unlisted events`);

  try {
    console.info(`merged ${await dedupeEvents()} cross-platform duplicates`);
  } catch (err) {
    console.error("dedupe failed:", err);
    errors.push(`dedupe: ${err.name}: ${err.message}`);
  }

  try {
    console.info(`synced ${await syncPlaces()} places`);
    console.info(`geocoded ${await geocodeEvents()} events`);
  } catch (err) {
    console.error("places/geocode failed:", err);
    errors.push(`places: ${err.name}: ${err.message}`);
  }

  return { counts, errors };
}

async function sendSharedDigest(runId, errors) {
  const since = await lastDigestAt(runId);
  const d = await buildDigest(since, new Date());
  console.info(`digest ${d.day}: ${d.newTotal} new, ${d.closingTotal} closing soon`);
  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.warn("DISCORD_WEBHOOK_URL not set; shared digest not sent");
    return 0;
  }
  try {
    await sendDiscordWebhook(webhook, renderDiscordDigest(d));
    return 1;
  } catch (err) {
    console.error("discord send failed:", redact(err.message));
    errors.push(`discord: ${err.name}: ${err.message}`);
    return 0;
  }
}

async function sendPerUserDigests(errors) {
  if (!process.env.ENCRYPTION_KEY) {
    console.warn("ENCRYPTION_KEY not set; per-user digests skipped");
    return 0;
  }
  const key = keyFromEnv();
  const wa = new WhatsAppSender();
  const site = process.env.SITE_URL ?? "";

  try {
    const summary = await runUserDigests(new Date(), {
      discord: async (r, d) => {
        await sendDiscordWebhook(decrypt(r.discordWebhookEnc, key), renderDiscordDigest(d));
      },
      whatsapp: async (r, d) => {
        await wa.sendText(
          decrypt(r.callmebotPhoneEnc, key),
          decrypt(r.callmebotKeyEnc, key),
          shortWhatsAppText(d, site),
        );
      },
      email: digestSenderFor(key),
    });
    if (summary.failed > 0) errors.push(`user digests: ${summary.failed} failed`);
    return summary.sent;
  } catch (err) {
    console.error("user digests failed:", redact(err.message));
    errors.push(`user digests: ${err.name}`);
    return 0;
  }
}

export async function runPipeline(trigger = process.env.GITHUB_EVENT_NAME || "local") {
  let runId = null;
  let status = "failed";
  try {
    runId = await startRun(trigger);
    console.info(`run ${runId} started (trigger=${trigger})`);

    const { counts: sourceCounts, errors } = await fetchAndStore();
    await enrichSafely(errors);
    await scoreSafely(errors);

    try {
      const reminderStats = await sendReminders(istToday());
      console.info("reminders:", reminderStats);
    } catch (err) {
      console.error("reminders failed — continuing:", err);
    }

    let sent = await sendSharedDigest(runId, errors);
    sent += await sendPerUserDigests(errors);
    status = errors.length > 0 ? "partial" : "success";
    await finishRun(runId, status, sourceCounts, errors, sent);
    console.info(`run ${runId} finished: ${status}`);
    return { runId, status, sourceCounts, errors, sent };
  } finally {
    const now = new Date();
    writeLastRun({
      run_id: runId,
      trigger,
      status,
      finished_at_utc: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
      ist_date: istToday(now),
    });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  dotenv.config({ path: path.join(ROOT_DIR, ".env") });
  dotenv.config({ path: path.join(ROOT_DIR, "server", ".env") });
  connectDb()
    .then(() => runPipeline())
    .then(async () => {
      await disconnectDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("pipeline failed:", err);
      await disconnectDb().catch(() => {});
      process.exit(1);
    });
}
