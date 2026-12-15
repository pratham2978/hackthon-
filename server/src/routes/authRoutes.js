import { Router } from "express";
import { keyFromEnv } from "../lib/crypto.js";
import {
  isBadRecipient,
  sendLoginEmail,
  sendResetEmail,
  sendVerifyEmail,
  sendWelcomeEmail,
  smtpConfigured,
} from "../lib/mail.js";
import { clearSessionCookie, sessionCookie, signSession } from "../lib/session.js";
import { readUnsubscribeToken, unsubscribeToken } from "../lib/unsubscribe.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { jsonBody, requireJsonHeader } from "../middleware/jsonGuard.js";
import {
  cleanDisplayName,
  deleteAccount,
  finishEmailLogin,
  finishPasswordReset,
  normaliseEmail,
  peekEmailToken,
  recordLogin,
  revokeSessions,
  safeNext,
  sessionSecret,
  setDisplayName,
  signInWithGoogle,
  signinWithPassword,
  signupWithPassword,
  startEmailLogin,
  startPasswordReset,
  verifyPasswordSignupToken,
} from "../services/authService.js";
import * as discord from "../services/discordAuth.js";
import * as google from "../services/googleAuth.js";

function originFor(req) {
  const site = process.env.SITE_URL;
  if (site) {
    try {
      return new URL(site).origin;
    } catch {
      // ignore malformed SITE_URL
    }
  }
  const proto = req.headers["x-forwarded-proto"]?.split(",")[0]?.trim() || req.protocol || "http";
  const host = req.headers.host || "localhost:5000";
  return `${proto}://${host}`;
}

function errTag(e) {
  if (!(e instanceof Error)) return "unknown";
  const code = e.code;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(code)
    ? `${e.name} ${code}`
    : e.name;
}

async function welcomeNewUser(result, req) {
  if (!result?.isNew || !result.email || !smtpConfigured()) return;
  const origin = originFor(req);
  const unsub = new URL(
    `/api/auth/unsubscribe?token=${encodeURIComponent(unsubscribeToken(result.uid))}`,
    origin,
  ).toString();
  await sendWelcomeEmail(
    result.email,
    new URL("/welcome", origin).toString(),
    unsub,
    result.name,
  ).catch((e) => console.error("welcome email failed:", errTag(e)));
}

export function createAuthRouter() {
  const router = Router();

  router.post(
    "/api/auth/email/start",
    jsonBody(2048),
    asyncHandler(async (req, res) => {
      const email = normaliseEmail(req.body.email);
      if (!email) return res.status(400).json({ error: "enter a valid email address" });
      const next = typeof req.body.next === "string" ? req.body.next : null;
      try {
        const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || null;
        await startEmailLogin(email, {
          send: sendLoginEmail,
          origin: originFor(req),
          next,
          ip,
          name: req.body.name,
        });
      } catch (e) {
        console.error("email sign-in start failed:", errTag(e));
        return isBadRecipient(e)
          ? res.status(422).json({ error: "undeliverable address" })
          : res.status(502).json({ error: "could not send email" });
      }
      return res.json({ ok: true });
    }),
  );

  router.get(
    "/api/auth/email/verify",
    asyncHandler(async (req, res) => {
      const token = String(req.query.token ?? "");
      let valid = false;
      try {
        valid = await peekEmailToken(token);
      } catch (e) {
        console.error("email sign-in check failed:", errTag(e));
      }
      if (!valid) return res.redirect(302, "/signin?error=expired");
      const next = safeNext(typeof req.query.next === "string" ? req.query.next : null);
      return res.redirect(
        302,
        `/signin/confirm?token=${encodeURIComponent(token)}&next=${encodeURIComponent(next)}`,
      );
    }),
  );

  router.post(
    "/api/auth/email/verify",
    jsonBody(2048),
    asyncHandler(async (req, res) => {
      const failed = () => res.status(400).json({ ok: false });
      try {
        const token = typeof req.body.token === "string" ? req.body.token : "";
        const secret = sessionSecret();
        keyFromEnv();
        const result = await finishEmailLogin(token);
        if (!result) return failed();
        await welcomeNewUser(result, req);
        const cookie = sessionCookie(signSession({ uid: result.uid }, secret));
        res.setHeader("Set-Cookie", cookie);
        return res.json({
          ok: true,
          next: safeNext(typeof req.body.next === "string" ? req.body.next : null),
        });
      } catch (e) {
        console.error("email sign-in verify failed:", errTag(e));
        return failed();
      }
    }),
  );

  router.get("/api/auth/providers", (_req, res) => {
    res.json({
      email: true,
      discord: discord.discordConfigured(),
      google: google.googleConfigured(),
      password: true,
    });
  });

  // Native MERN email + password endpoints (replaces Supabase Auth)
  router.post(
    "/api/auth/password/signup",
    jsonBody(4096),
    asyncHandler(async (req, res) => {
      try {
        const secret = sessionSecret();
        keyFromEnv();
        const result = await signupWithPassword({
          rawEmail: req.body.email,
          password: req.body.password,
          name: req.body.name,
          origin: originFor(req),
          sendVerify: smtpConfigured() ? sendVerifyEmail : null,
        });
        if (!result.ok) {
          return res.status(result.status).json({ error: result.error });
        }
        if (result.needsVerification) {
          return res.json({ ok: true, needsVerification: true });
        }
        res.setHeader("Set-Cookie", sessionCookie(signSession({ uid: result.uid }, secret)));
        return res.json({ ok: true, needsVerification: false });
      } catch (e) {
        console.error("password signup failed:", errTag(e));
        return res.status(500).json({ error: "could not create account" });
      }
    }),
  );

  router.get(
    "/api/auth/password/verify",
    asyncHandler(async (req, res) => {
      try {
        const token = String(req.query.token ?? "");
        const secret = sessionSecret();
        keyFromEnv();
        const result = await verifyPasswordSignupToken(token);
        if (!result) return res.redirect(302, "/signin?error=expired");
        await welcomeNewUser(result, req);
        res.setHeader("Set-Cookie", sessionCookie(signSession({ uid: result.uid }, secret)));
        return res.redirect(302, "/welcome");
      } catch (e) {
        console.error("password verify failed:", errTag(e));
        return res.redirect(302, "/signin?error=expired");
      }
    }),
  );

  router.post(
    "/api/auth/password/signin",
    jsonBody(4096),
    asyncHandler(async (req, res) => {
      try {
        const secret = sessionSecret();
        keyFromEnv();
        const result = await signinWithPassword(
          req.body.email,
          req.body.password,
          smtpConfigured(),
        );
        if (!result.ok) {
          return res.status(result.status).json({ error: result.error });
        }
        res.setHeader("Set-Cookie", sessionCookie(signSession({ uid: result.uid }, secret)));
        return res.json({ ok: true });
      } catch (e) {
        console.error("password signin failed:", errTag(e));
        return res.status(401).json({ error: "sign-in failed" });
      }
    }),
  );

  router.post(
    "/api/auth/password/forgot",
    jsonBody(2048),
    asyncHandler(async (req, res) => {
      try {
        keyFromEnv();
        if (smtpConfigured()) {
          await startPasswordReset({
            rawEmail: req.body.email,
            origin: originFor(req),
            sendReset: sendResetEmail,
          });
        }
      } catch (e) {
        console.error("password forgot failed:", errTag(e));
      }
      return res.json({ ok: true });
    }),
  );

  router.post(
    "/api/auth/password/reset",
    jsonBody(4096),
    asyncHandler(async (req, res) => {
      try {
        const secret = sessionSecret();
        keyFromEnv();
        const result = await finishPasswordReset(req.body.token, req.body.password);
        if (!result.ok) {
          return res.status(400).json({ error: result.error });
        }
        res.setHeader("Set-Cookie", sessionCookie(signSession({ uid: result.uid }, secret)));
        return res.json({ ok: true });
      } catch (e) {
        console.error("password reset failed:", errTag(e));
        return res.status(400).json({ error: "could not reset password" });
      }
    }),
  );

  router.get("/api/auth/google/start", (req, res) => {
    if (!google.googleConfigured()) return res.redirect(302, "/signin?error=google");
    try {
      const state = discord.newState();
      const next = safeNext(typeof req.query.next === "string" ? req.query.next : null);
      const cookie = discord.oauthCookie(state, next, sessionSecret(), google.GOOGLE_COOKIE_PATH);
      res.setHeader("Set-Cookie", cookie);
      return res.redirect(
        302,
        google.authorizeUrl(state, `${originFor(req)}/api/auth/google/callback`),
      );
    } catch (e) {
      console.error("google sign-in start failed:", errTag(e));
      return res.redirect(302, "/signin?error=google");
    }
  });

  router.get(
    "/api/auth/google/callback",
    asyncHandler(async (req, res) => {
      const clear = discord.clearOauthCookie(google.GOOGLE_COOKIE_PATH);
      try {
        if (!google.googleConfigured()) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=google");
        }
        const secret = sessionSecret();
        const saved = discord.readOauthCookie(req.headers.cookie ?? null, secret);
        const state = String(req.query.state ?? "");
        if (!saved || !state || !discord.sameState(state, saved.state)) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=state");
        }
        const code = String(req.query.code ?? "");
        if (req.query.error !== undefined || !code || code.length > 512) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=google");
        }
        const profile = await google.exchangeCode(
          code,
          `${originFor(req)}/api/auth/google/callback`,
        );
        const result = await signInWithGoogle(profile.email, profile.name);
        if (!result) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=google");
        }
        await welcomeNewUser(result, req);
        res.setHeader("Set-Cookie", [clear, sessionCookie(signSession({ uid: result.uid }, secret))]);
        return res.redirect(302, safeNext(saved.next));
      } catch (e) {
        console.error("google sign-in failed:", errTag(e));
        res.setHeader("Set-Cookie", clear);
        return res.redirect(302, "/signin?error=google");
      }
    }),
  );

  router.get("/api/auth/discord/start", (req, res) => {
    if (!discord.discordConfigured()) return res.redirect(302, "/signin?error=discord");
    try {
      const state = discord.newState();
      const next = safeNext(typeof req.query.next === "string" ? req.query.next : null);
      const cookie = discord.oauthCookie(state, next, sessionSecret());
      res.setHeader("Set-Cookie", cookie);
      return res.redirect(
        302,
        discord.authorizeUrl(state, `${originFor(req)}/api/auth/discord/callback`),
      );
    } catch (e) {
      console.error("discord sign-in start failed:", errTag(e));
      return res.redirect(302, "/signin?error=discord");
    }
  });

  router.get(
    "/api/auth/discord/callback",
    asyncHandler(async (req, res) => {
      const clear = discord.clearOauthCookie();
      try {
        if (!discord.discordConfigured()) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=discord");
        }
        const secret = sessionSecret();
        const saved = discord.readOauthCookie(req.headers.cookie ?? null, secret);
        const state = String(req.query.state ?? "");
        if (!saved || !state || !discord.sameState(state, saved.state)) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=state");
        }
        const code = String(req.query.code ?? "");
        if (req.query.error !== undefined || !code || code.length > 512) {
          res.setHeader("Set-Cookie", clear);
          return res.redirect(302, "/signin?error=discord");
        }
        const profile = await discord.exchangeCode(
          code,
          `${originFor(req)}/api/auth/discord/callback`,
        );
        const { uid } = await discord.upsertUserByDiscord(profile);
        await recordLogin(uid, "discord");
        res.setHeader("Set-Cookie", [clear, sessionCookie(signSession({ uid }, secret))]);
        return res.redirect(302, safeNext(saved.next));
      } catch (e) {
        console.error("discord sign-in failed:", errTag(e));
        res.setHeader("Set-Cookie", clear);
        return res.redirect(302, "/signin?error=discord");
      }
    }),
  );

  router.post("/api/auth/logout", requireJsonHeader, (_req, res) => {
    res.setHeader("Set-Cookie", clearSessionCookie());
    return res.json({ ok: true });
  });

  router.post(
    "/api/auth/logout-all",
    requireJsonHeader,
    requireAuth,
    asyncHandler(async (req, res) => {
      await revokeSessions(req.user.uid);
      res.setHeader("Set-Cookie", clearSessionCookie());
      return res.json({ ok: true });
    }),
  );

  router.delete(
    "/api/me",
    jsonBody(2048),
    requireAuth,
    asyncHandler(async (req, res) => {
      if (req.body.confirm !== "delete") {
        return res.status(400).json({ error: 'confirm with {"confirm":"delete"}' });
      }
      await deleteAccount(req.user.uid);
      res.setHeader("Set-Cookie", clearSessionCookie());
      return res.json({ ok: true });
    }),
  );

  router.get("/api/auth/unsubscribe", (req, res) => {
    const token = String(req.query.token ?? "");
    return res.redirect(302, `/unsubscribe?token=${encodeURIComponent(token)}`);
  });

  router.post(
    "/api/auth/unsubscribe",
    jsonBody(2048),
    asyncHandler(async (req, res) => {
      try {
        const uid = readUnsubscribeToken(req.body.token);
        if (uid === null) return res.status(400).json({ error: "this link is not valid" });
        await deleteAccount(uid);
      } catch (e) {
        console.error("unsubscribe failed:", errTag(e));
        return res.status(500).json({ error: "could not unsubscribe" });
      }
      res.setHeader("Set-Cookie", clearSessionCookie());
      return res.json({ ok: true });
    }),
  );

  router.put(
    "/api/me/name",
    jsonBody(2048),
    requireAuth,
    asyncHandler(async (req, res) => {
      const name = cleanDisplayName(req.body.name);
      if (!name) return res.status(400).json({ error: "enter your name" });
      await setDisplayName(req.user.uid, name);
      return res.json({ ok: true, name });
    }),
  );

  router.get(
    "/api/me",
    requireAuth,
    (req, res) => res.json(req.user),
  );

  return router;
}
