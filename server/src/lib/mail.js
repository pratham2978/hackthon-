import nodemailer from "nodemailer";

export function smtpConfigured() {
  return Boolean(process.env.SMTP_USER) && Boolean(process.env.SMTP_APP_PASSWORD);
}

function transport() {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_APP_PASSWORD;
  if (!user || !pass) {
    throw new Error("SMTP_USER and SMTP_APP_PASSWORD must be set to send email");
  }
  return {
    user,
    mailer: nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
    }),
  };
}

const escapeAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

export function isBadRecipient(e) {
  if (!(e instanceof Error)) return false;
  const { code, responseCode } = e;
  return (
    code === "EENVELOPE" ||
    (typeof responseCode === "number" && responseCode >= 550 && responseCode <= 553)
  );
}

function layout(o) {
  const body = o.lines
    .map((l) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#2a1615;">${l}</p>`)
    .join("");
  return (
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${o.preheader}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#1f1e1d;padding:32px 12px;">` +
    `<tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">` +
    `<tr><td style="padding:0 4px 16px;font-family:Georgia,serif;font-size:22px;color:#ede6dc;"><img src="${escapeAttr(new URL("/email/mascot.png", o.link).toString())}" width="40" height="40" alt="[^&#8255;^]" style="vertical-align:middle;border:0;color:#e5484d;font-family:Menlo,Consolas,monospace;"> HackRadar</td></tr>` +
    `<tr><td style="background:#f3e7d7;border-radius:14px;border-top:6px solid #e5484d;padding:32px 28px;font-family:Helvetica,Arial,sans-serif;">` +
    `<h1 style="margin:0 0 18px;font-family:Georgia,serif;font-size:28px;line-height:1.2;color:#2a1615;">${o.title}</h1>` +
    body +
    `<p style="margin:24px 0;"><a href="${escapeAttr(o.link)}" style="display:inline-block;background:#e5484d;color:#ffffff;text-decoration:none;font-weight:bold;font-size:17px;padding:14px 28px;border-radius:999px;">${o.cta} &rarr;</a></p>` +
    (o.ps ? `<p style="margin:0 0 14px;font-family:Georgia,serif;font-style:italic;font-size:15px;color:#9b2b2f;">${o.ps}</p>` : "") +
    `<p style="margin:0;font-size:13px;line-height:1.5;color:#5a3532;">${o.fine}</p>` +
    (o.unsub
      ? `<p style="margin:14px 0 0;font-size:12px;color:#7a4b47;">Changed your mind? <a href="${escapeAttr(o.unsub)}" style="color:#9b2b2f;">Unsubscribe in one click</a> (I'll miss you). This also deletes your account.</p>`
      : "") +
    `</td></tr>` +
    `<tr><td style="padding:16px 4px 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#a59d93;">Hackathons, contests and CTFs, found for you every morning.</td></tr>` +
    `</table></td></tr></table>`
  );
}

const from = (user) => `HackRadar <${user}>`;

export async function sendMail({ to, subject, text, html, headers }) {
  const { user, mailer } = transport();
  await mailer.sendMail({ from: from(user), to, subject, text, html, headers });
}

export async function sendLoginEmail(to, link) {
  const text = [
    "Ready for launch? [^o^] Your HackRadar sign-in link:",
    link,
    "",
    "It works once and expires in 15 minutes.",
    "Did not ask for this? Ignore this email and nothing happens.",
  ].join("\n");
  const html = layout({
    preheader: "Your one-time link is inside. It expires in 15 minutes.",
    title: "Ready for launch? [^o^]",
    lines: ["One tap and you are in. No password to remember, no password to forget."],
    cta: "Sign me in",
    link,
    fine: "The link works once and expires in 15 minutes. Did not ask for this? Ignore this email and nothing happens.",
  });
  await sendMail({ to, subject: "Your HackRadar launch link [^o^]", text, html });
}

export async function sendVerifyEmail(to, link) {
  const text = [
    "Confirm your HackRadar email address:",
    link,
    "",
    "This link expires in 24 hours.",
  ].join("\n");
  const html = layout({
    preheader: "Confirm your email to finish creating your HackRadar account.",
    title: "One tap to confirm [^o^]",
    lines: ["Confirm this email address to finish creating your HackRadar account."],
    cta: "Confirm email",
    link,
    fine: "This link expires in 24 hours. If you didn't sign up, ignore this email.",
  });
  await sendMail({ to, subject: "Confirm your HackRadar account [^o^]", text, html });
}

export async function sendResetEmail(to, link) {
  const text = [
    "Reset your HackRadar password:",
    link,
    "",
    "This link works once and expires in 15 minutes.",
  ].join("\n");
  const html = layout({
    preheader: "Your password reset link is inside.",
    title: "Reset your password",
    lines: ["Press the button below to choose a new password for your HackRadar account."],
    cta: "Reset password",
    link,
    fine: "Works once and expires in 15 minutes. Did not ask for this? Ignore this email.",
  });
  await sendMail({ to, subject: "Reset your HackRadar password", text, html });
}

export async function sendWelcomeEmail(to, setupUrl, unsubscribeUrl, name) {
  const text = [
    "Welcome aboard, builder! [^‿^]",
    "",
    "I'm the little monitor who hunts hackathons for you. I don't sleep much, and I don't miss deadlines.",
    "Tell me what to watch for:",
    setupUrl,
    "",
    "P.S. One message a morning, max. Pinky promise.",
    "",
    `Changed your mind? Unsubscribe in one click (this also deletes your account): ${unsubscribeUrl}`,
    "",
    "Dates in HackRadar come from the organisers' own listings. Reply to this email if something looks wrong.",
  ].join("\n");
  const html = layout({
    preheader: "One minute of setup and your radar is live.",
    title: "Welcome aboard, builder! [^&#8255;^]",
    lines: [
      "I'm the little monitor who hunts hackathons for you. I don't sleep much, and I don't miss deadlines.",
      "Tell me what to watch for and I'll do the rest.",
    ],
    cta: "Tweak my picks",
    link: setupUrl,
    ps: "P.S. One message a morning, max. Pinky promise.",
    unsub: unsubscribeUrl,
    fine: "Dates come straight from the organisers' own listings. Reply to this email if something looks wrong.",
  });
  await sendMail({
    to,
    subject: `You're on the radar${name && name !== "Member" ? `, ${name}` : ""} [^‿^]`,
    text,
    html,
  });
}
