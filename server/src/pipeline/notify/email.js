import { gcalLink } from "../../lib/calendar.js";
import { decrypt } from "../../lib/crypto.js";
import { istDateString } from "../../lib/ist.js";
import { sendMail } from "../../lib/mail.js";
import { unsubscribeUrl } from "../../lib/unsubscribe.js";
import { dropPicks } from "../digest.js";
import { formatDeadline } from "./discord.js";

const INK = "#2a1615";
const SOFT = "#5a3532";
const MUTE = "#7a4b47";
const CORAL = "#e5484d";
const CREAM = "#f3e7d7";
const MONO = "font-family:Menlo,Consolas,monospace;";

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const safeUrl = (url) =>
  /^https?:\/\//.test(String(url ?? "")) ? escapeHtml(url) : "#";

function gcalUrlForItem(item) {
  if (!item.deadline) return null;
  const dateStr = istDateString(item.deadline);
  return gcalLink({ title: item.title, startDate: dateStr, url: item.url, city: item.city });
}

function itemBlock(item) {
  const block = `- ${item.title} (${formatDeadline(item)})\n  ${item.url}`;
  const cal = gcalUrlForItem(item);
  return cal ? `${block}\n  Add to Google Calendar: ${cal}` : block;
}

function pickBlock(item) {
  const lines = [itemBlock(item)];
  if (item.why) lines.push(`  ${item.why}`);
  if (item.clash) lines.push(`  Clashes with ${item.clash}`);
  return lines.join("\n");
}

export function renderDigestBody(digest, siteUrl, unsubUrl = null) {
  const lines = [
    `HackRadar digest for ${digest.day}`,
    `New: ${digest.newTotal}. Closing within 3 days: ${digest.closingTotal}.`,
    "",
  ];
  if (digest.picks.length > 0) {
    lines.push("Picked for you", ...digest.picks.map(pickBlock));
    if (siteUrl) lines.push(`Everything else: ${siteUrl.replace(/\/+$/, "")}/events`);
    lines.push("");
  }
  const { kept: newItems } = dropPicks(digest.new, digest.picks);
  const { kept: closingItems } = dropPicks(digest.closing, digest.picks);
  if (newItems.length > 0) lines.push("New", ...newItems.map(itemBlock), "");
  if (closingItems.length > 0) lines.push("Closing soon", ...closingItems.map(itemBlock), "");
  lines.push("Dates, prizes and fees are copied from each platform's listing. Confirm there.", "");
  if (siteUrl) {
    lines.push(`Manage settings or stop these emails: ${siteUrl.replace(/\/+$/, "")}/settings`);
  } else {
    lines.push("Manage settings or stop these emails from your HackRadar account page.");
  }
  if (unsubUrl) {
    lines.push("", `Leave HackRadar (this also deletes your account): ${unsubUrl}`);
  }
  return `${lines.join("\n")}\n`;
}

function meta(item) {
  const where =
    item.mode === "online"
      ? "Online"
      : item.city || (item.mode ? item.mode[0].toUpperCase() + item.mode.slice(1) : "");
  return [where, item.prizeText, `from ${item.source}`].filter(Boolean).join(" · ");
}

function rowHtml(item) {
  const badge = item.deadline
    ? `<span style="float:right;background:${INK};color:${CREAM};border-radius:6px;padding:1px 8px;font-size:13px;">${escapeHtml(formatDeadline(item))}</span>`
    : "";
  const cal = gcalUrlForItem(item);
  const calLink = cal
    ? `<br><a href="${safeUrl(cal)}" style="${MONO}font-size:12px;color:#9b2b2f;">&#128197; Add to Google Calendar</a>`
    : "";
  return (
    `<div style="padding:10px 0;border-top:1.5px dashed #c9a79f;">${badge}` +
    `<a href="${safeUrl(item.url)}" style="font-family:Georgia,serif;font-size:18px;color:${INK};text-decoration:none;">${escapeHtml(item.title)}</a><br>` +
    `<span style="${MONO}font-size:12px;color:${MUTE};">${escapeHtml(meta(item))}</span>${calLink}</div>`
  );
}

function pickRowHtml(item) {
  let extra = "";
  if (item.why) extra += `<br><span style="font-size:13px;font-style:italic;">${escapeHtml(item.why)}</span>`;
  if (item.clash) {
    extra += `<br><span style="${MONO}font-size:12px;color:#9b2b2f;">Clashes with ${escapeHtml(item.clash)}</span>`;
  }
  const base = rowHtml(item);
  const row = base.slice(0, -"</div>".length) + extra + "</div>";
  return item.clash ? `<div style="opacity:.55;">${row}</div>` : row;
}

function picksSectionHtml(items, site) {
  if (!items || items.length === 0) return "";
  const link = site
    ? `<p style="margin:6px 0 0;font-size:13px;"><a href="${safeUrl(`${site}/events`)}" style="color:#9b2b2f;">Everything else on the site</a></p>`
    : "";
  const head = `<p style="margin:18px 0 0;${MONO}font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:${MUTE};">Picked for you</p>`;
  return head + items.map(pickRowHtml).join("") + link;
}

function sectionHtml(title, items, total) {
  if (items.length === 0 && total <= 0) return "";
  const more =
    total > items.length
      ? `<p style="margin:6px 0 0;font-size:13px;color:${MUTE};">+${total - items.length} more on the site</p>`
      : "";
  return (
    `<p style="margin:18px 0 0;${MONO}font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:${MUTE};">${escapeHtml(title)}</p>` +
    items.map(rowHtml).join("") +
    more
  );
}

export function renderDigestHtml(digest, siteUrl, unsubUrl = null) {
  const site = siteUrl ? siteUrl.replace(/\/+$/, "") : null;
  const button = site
    ? `<p style="margin:22px 0 0;"><a href="${safeUrl(`${site}/events`)}" style="display:inline-block;background:${CORAL};color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 26px;border-radius:999px;">Show me everything &rarr;</a></p>`
    : "";
  const manage = site
    ? ` <a href="${safeUrl(`${site}/settings`)}" style="color:#9b2b2f;">Turn me down</a>.`
    : "";
  const leave = unsubUrl
    ? ` Too chatty? <a href="${safeUrl(unsubUrl)}" style="color:#9b2b2f;">Unsubscribe in one click</a> (this also deletes your account).`
    : "";

  const { kept: newItems, dropped: newGone } = dropPicks(digest.new, digest.picks);
  const { kept: closingItems, dropped: closingGone } = dropPicks(digest.closing, digest.picks);

  const mascot = site
    ? `<img src="${safeUrl(`${site}/email/mascot.png`)}" width="40" height="40" alt="[^&#8255;^]" style="vertical-align:middle;border:0;${MONO}color:${CORAL};">`
    : `<span style="${MONO}color:${CORAL};">[^&#8255;^]</span>`;

  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#1f1e1d;padding:28px 12px;">` +
    `<tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">` +
    `<tr><td style="padding:0 4px 14px;font-family:Georgia,serif;font-size:22px;color:#ede6dc;">${mascot} HackRadar</td></tr>` +
    `<tr><td style="background:${CREAM};border-radius:14px;border-top:6px solid ${CORAL};padding:26px 26px 22px;font-family:Helvetica,Arial,sans-serif;color:${SOFT};font-size:15px;line-height:1.5;">` +
    `<h1 style="margin:0 0 6px;font-family:Georgia,serif;font-size:26px;color:${INK};">Rise and build</h1>` +
    `<p style="margin:0 0 4px;">I woke up early so you didn't have to. Fresh finds, still warm:</p>` +
    `<p style="margin:0;${MONO}font-size:12px;color:${MUTE};">${escapeHtml(digest.day)} · ${digest.newTotal} new · ${digest.closingTotal} closing within 3 days</p>` +
    picksSectionHtml(digest.picks, site) +
    sectionHtml("New", newItems, digest.newTotal - newGone) +
    sectionHtml("Closing soon", closingItems, digest.closingTotal - closingGone) +
    sectionHtml("Contests and other", digest.contests, digest.contestsTotal) +
    button +
    `<p style="margin:20px 0 0;font-size:12px;color:${MUTE};">Dates, prizes and fees are copied from each platform's listing. Confirm there.${manage}${leave}</p>` +
    `</td></tr></table></td></tr></table>`
  );
}

function digestSubject(digest) {
  if (digest.newTotal) return `Rise and build [o_o] ${digest.newTotal} new`;
  return `Rise and build [o_o] ${digest.closingTotal || digest.contestsTotal} to look at`;
}

export function digestSenderFor(key, mailer = sendMail) {
  return async (recipient, digest) => {
    if (!recipient.emailEnc) throw new Error("no email address on file");
    const to = decrypt(recipient.emailEnc, key);
    const siteUrl = process.env.SITE_URL || null;
    const unsub = siteUrl ? unsubscribeUrl(siteUrl, recipient.userId) : null;
    const headers = unsub ? { "List-Unsubscribe": `<${unsub}>` } : undefined;
    await mailer({
      to,
      subject: digestSubject(digest),
      text: renderDigestBody(digest, siteUrl, unsub),
      html: renderDigestHtml(digest, siteUrl, unsub),
      headers,
    });
  };
}

export async function sendReminderEmail({
  recipient,
  encKey,
  title,
  eventUrl,
  dateField,
  dateValue,
  offsetDays,
  mailer = sendMail,
}) {
  if (!recipient.emailEnc) throw new Error("no email address on file");
  const to = decrypt(recipient.emailEnc, encKey);
  const siteUrl = process.env.SITE_URL || null;
  const unsub =
    siteUrl && recipient.userId ? unsubscribeUrl(siteUrl, recipient.userId) : null;

  const daysLabel =
    { 0: "today", 1: "tomorrow", 3: "in 3 days", 7: "in 7 days" }[offsetDays] ??
    `in ${offsetDays} days`;
  const fieldLabel =
    {
      reg_deadline: "registration closes",
      start_date: "starts",
      submission_deadline: "submission closes",
    }[dateField] ?? dateField;

  const subject = `\u{1F514} ${title} — ${fieldLabel} ${daysLabel}`;
  let plain = `${title}\n${fieldLabel[0].toUpperCase() + fieldLabel.slice(1)} ${daysLabel} (${dateValue}).\n${eventUrl}\n`;
  if (siteUrl) plain += `\nManage reminders: ${siteUrl.replace(/\/+$/, "")}/settings\n`;
  if (unsub) plain += `\nLeave HackRadar: ${unsub}\n`;

  const leave = unsub
    ? `<p style="margin:12px 0 0;font-size:12px;color:${MUTE};"><a href="${safeUrl(unsub)}" style="color:#9b2b2f;">Unsubscribe</a> (this also deletes your account).</p>`
    : "";
  const manage = siteUrl
    ? `<p style="margin:8px 0 0;font-size:12px;color:${MUTE};"><a href="${safeUrl(`${siteUrl.replace(/\/+$/, "")}/settings`)}" style="color:#9b2b2f;">Manage reminders</a></p>`
    : "";
  const html =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#1f1e1d;padding:28px 12px;">` +
    `<tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">` +
    `<tr><td style="padding:0 4px 14px;font-family:Georgia,serif;font-size:22px;color:#ede6dc;"><span style="${MONO}color:${CORAL};">[^&#8255;^]</span> HackRadar</td></tr>` +
    `<tr><td style="background:${CREAM};border-radius:14px;border-top:6px solid ${CORAL};padding:26px 26px 22px;font-family:Helvetica,Arial,sans-serif;color:${SOFT};font-size:15px;line-height:1.5;">` +
    `<p style="margin:0 0 4px;font-size:22px;color:${INK};">\u{1F514} Reminder</p>` +
    `<p style="margin:0 0 16px;font-family:Georgia,serif;font-size:20px;color:${INK};">${escapeHtml(title)}</p>` +
    `<p style="margin:0 0 8px;">${escapeHtml(fieldLabel[0].toUpperCase() + fieldLabel.slice(1))} <strong>${escapeHtml(daysLabel)}</strong> (${escapeHtml(String(dateValue))}).</p>` +
    `<p style="margin:0 0 16px;"><a href="${safeUrl(eventUrl)}" style="display:inline-block;background:${CORAL};color:#fff;text-decoration:none;font-weight:bold;font-size:15px;padding:10px 22px;border-radius:999px;">Open event page &rarr;</a></p>` +
    manage +
    leave +
    `<p style="margin:16px 0 0;font-size:12px;color:${MUTE};">Dates come from each platform&#39;s listing. Confirm there.</p>` +
    `</td></tr></table></td></tr></table>`;

  await mailer({
    to,
    subject,
    text: plain,
    html,
    headers: unsub ? { "List-Unsubscribe": `<${unsub}>` } : undefined,
  });
}
