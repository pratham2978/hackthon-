import { Router } from "express";
import { decrypt, keyFromEnv } from "../lib/crypto.js";
import { isDiscordWebhook } from "../lib/discordWebhook.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { jsonBody, requireJsonHeader } from "../middleware/jsonGuard.js";
import { User } from "../models/index.js";
import {
  getPrefs,
  savePrefs,
  validateContact,
  validatePrefs,
  ValidationError,
} from "../services/prefsService.js";

export function createPrefsRouter() {
  const router = Router();

  router.get(
    "/api/me/prefs",
    requireAuth,
    asyncHandler(async (req, res) => {
      const found = await getPrefs(req.user.uid);
      if (!found) return res.status(401).json({ error: "not signed in" });
      const { contact, ...prefs } = found;
      return res.json({ prefs, contact });
    }),
  );

  router.put(
    "/api/me/prefs",
    requireAuth,
    jsonBody(8192),
    asyncHandler(async (req, res) => {
      try {
        const prefs = await validatePrefs(req.body.prefs);
        const contact = validateContact(req.body.contact);
        await savePrefs(req.user.uid, prefs, contact);
      } catch (e) {
        if (e instanceof ValidationError) {
          return res.status(400).json({ error: e.message, field: e.field });
        }
        throw e;
      }
      return res.json({ ok: true });
    }),
  );

  router.post(
    "/api/me/prefs/test-discord",
    requireAuth,
    requireJsonHeader,
    asyncHandler(async (req, res) => {
      const fail = (reason) => res.json({ ok: false, reason });
      const user = await User.findById(req.user.uid).select("discordWebhookEnc").lean();
      if (!user?.discordWebhookEnc) return fail("No webhook is saved yet.");

      let url;
      try {
        url = decrypt(user.discordWebhookEnc, keyFromEnv());
      } catch {
        return fail("The saved webhook could not be read. Paste it again and save.");
      }
      if (!isDiscordWebhook(url)) {
        return fail("The saved webhook is not a valid Discord webhook. Paste it again and save.");
      }

      try {
        const r = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            content: "HackRadar test message. If you see this, your webhook works.",
          }),
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        if (r.ok) return res.json({ ok: true });
        return fail("Discord did not accept the message. Check that the webhook still exists.");
      } catch {
        return fail("Could not reach Discord. Try again in a moment.");
      }
    }),
  );

  return router;
}
