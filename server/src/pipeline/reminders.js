import { decrypt, keyFromEnv } from "../lib/crypto.js";
import { istDateString } from "../lib/ist.js";
import { Event, EventSource, ReminderSent, User, UserEvent } from "../models/index.js";
import { sendDiscordWebhook } from "./notify/discord.js";
import { sendReminderEmail } from "./notify/email.js";
import { WhatsAppSender } from "./notify/whatsapp.js";

export function dueDates(status, regDeadline, startDate, submissionDeadline) {
  if (status === "saved") {
    return regDeadline ? [{ dateField: "reg_deadline", dateValue: regDeadline }] : [];
  }
  if (status === "registered") {
    const res = [];
    if (startDate) res.push({ dateField: "start_date", dateValue: startDate });
    if (submissionDeadline) {
      res.push({ dateField: "submission_deadline", dateValue: submissionDeadline });
    }
    return res;
  }
  return [];
}

export function shouldSend(targetYmd, todayYmd, offsetDays) {
  const diffDays = Math.round(
    (Date.parse(`${targetYmd}T00:00:00Z`) - Date.parse(`${todayYmd}T00:00:00Z`)) / 86_400_000,
  );
  return diffDays === offsetDays;
}

async function sendViaChannel({
  channel,
  title,
  eventUrl,
  dateField,
  dateValue,
  offsetDays,
  recipient,
  encKey,
  waSender,
}) {
  const daysLabel =
    { 0: "today", 1: "tomorrow", 7: "in 7 days", 3: "in 3 days" }[offsetDays] ??
    `in ${offsetDays} days`;
  const fieldLabel =
    {
      reg_deadline: "registration closes",
      start_date: "starts",
      submission_deadline: "submission closes",
    }[dateField] ?? dateField;
  const msg = `\u{1F514} Reminder: **${title}** — ${fieldLabel} ${daysLabel} (${dateValue}).\n${eventUrl}`;

  if (channel === "discord" && recipient.discordWebhookEnc) {
    const webhook = decrypt(recipient.discordWebhookEnc, encKey);
    await sendDiscordWebhook(webhook, { content: msg });
  } else if (
    channel === "whatsapp" &&
    recipient.callmebotPhoneEnc &&
    recipient.callmebotKeyEnc
  ) {
    const phone = decrypt(recipient.callmebotPhoneEnc, encKey);
    const key = decrypt(recipient.callmebotKeyEnc, encKey);
    const plain = `\u{1F514} ${title}: ${fieldLabel} ${daysLabel}. ${eventUrl}`;
    await waSender.sendText(phone, key, plain);
  } else if (channel === "email" && recipient.emailEnc) {
    await sendReminderEmail({
      recipient,
      encKey,
      title,
      eventUrl,
      dateField,
      dateValue,
      offsetDays,
    });
  }
}

export async function sendReminders(todayIstYmd, dryRun = false) {
  let sent = 0;
  let skipped = 0;
  const errors = [];

  let encKey = null;
  if (!dryRun) {
    try {
      encKey = keyFromEnv();
    } catch {
      console.warn("ENCRYPTION_KEY not set or invalid; reminders will be dry-run only");
      dryRun = true;
    }
  }

  const ueRows = await UserEvent.find({ status: { $in: ["saved", "registered"] } }).lean();
  if (ueRows.length === 0) return { sent, skipped, errors };

  const userIds = [...new Set(ueRows.map((r) => r.userId))];
  const eventIds = [...new Set(ueRows.map((r) => r.eventId))];

  const [users, events, sources] = await Promise.all([
    User.find({ _id: { $in: userIds } }).lean(),
    Event.find({ _id: { $in: eventIds } })
      .select("title regDeadline startDate submissionDeadline")
      .lean(),
    EventSource.find({ eventId: { $in: eventIds } })
      .sort({ _id: 1 })
      .select("eventId url")
      .lean(),
  ]);

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));
  const eventMap = new Map(events.map((e) => [e._id.toString(), e]));
  const urlMap = new Map();
  for (const s of sources) {
    const k = s.eventId.toString();
    if (!urlMap.has(k)) urlMap.set(k, s.url);
  }

  const waSender = new WhatsAppSender();

  for (const ue of ueRows) {
    const u = userMap.get(ue.userId.toString());
    const e = eventMap.get(ue.eventId.toString());
    if (!u || !e) continue;

    const regD = istDateString(e.regDeadline);
    const startD = istDateString(e.startDate);
    const subD = istDateString(e.submissionDeadline);
    const due = dueDates(ue.status, regD, startD, subD);

    const channels = u.preferences?.channels?.reminders ?? ["discord"];
    const offsets = u.preferences?.reminderOffsets ?? [7, 3, 1, 0];
    const recipient = {
      userId: u._id.toString(),
      discordWebhookEnc: u.discordWebhookEnc,
      emailEnc: u.emailEnc,
      callmebotPhoneEnc: u.callmebotPhoneEnc,
      callmebotKeyEnc: u.callmebotKeyEnc,
    };

    for (const { dateField, dateValue } of due) {
      const dateValueObj = new Date(`${dateValue}T00:00:00Z`);
      for (const offset of offsets) {
        if (!shouldSend(dateValue, todayIstYmd, offset)) {
          skipped += 1;
          continue;
        }
        for (const channel of channels) {
          const already = await ReminderSent.exists({
            userId: u._id,
            eventId: e._id,
            dateField,
            dateValue: dateValueObj,
            offsetDays: offset,
            channel,
          });
          if (already) {
            skipped += 1;
            continue;
          }
          if (dryRun) {
            console.info(`dry_run: would send ${channel} reminder to user ${u._id} for event ${e._id}`);
            sent += 1;
            continue;
          }
          try {
            await sendViaChannel({
              channel,
              title: e.title,
              eventUrl: urlMap.get(e._id.toString()) ?? "",
              dateField,
              dateValue,
              offsetDays: offset,
              recipient,
              encKey,
              waSender,
            });
            await ReminderSent.updateOne(
              {
                userId: u._id,
                eventId: e._id,
                dateField,
                dateValue: dateValueObj,
                offsetDays: offset,
                channel,
              },
              { $setOnInsert: { sentAt: new Date() } },
              { upsert: true },
            );
            sent += 1;
          } catch (err) {
            console.warn(
              `reminder failed user=${u._id} event=${e._id} channel=${channel}: ${err.message}`,
            );
            errors.push(err.message);
          }
        }
      }
    }
  }

  return { sent, skipped, errors };
}
