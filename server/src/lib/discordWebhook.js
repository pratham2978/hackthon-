// Whole-string match, ASCII only: no userinfo, port, query, fragment, spaces or uppercase host.
const DISCORD_WEBHOOK =
  /^https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+$/;

/** True only for a plain https Discord webhook URL, nothing else (SSRF guard). */
export function isDiscordWebhook(url) {
  return typeof url === "string" && DISCORD_WEBHOOK.test(url);
}

const SECRET_PARTS = [
  /(\/api\/webhooks\/[0-9]+\/)[A-Za-z0-9_-]+/gi,
  /(apikey=)[^&\s]+/gi,
  /(phone=)[^&\s]+/gi,
];

/** Mask webhook tokens, CallMeBot keys, and phone query params in logs. */
export function redact(text) {
  let out = String(text ?? "");
  for (let i = 0; i < 3; i++) {
    try {
      const decoded = decodeURIComponent(out);
      if (decoded === out) break;
      out = decoded;
    } catch {
      break;
    }
  }
  for (const re of SECRET_PARTS) {
    out = out.replace(re, "$1****");
  }
  return out;
}
