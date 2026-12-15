import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createAdminRouter } from "./routes/adminRoutes.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createBusyRouter } from "./routes/busyRoutes.js";
import { createEventRouter } from "./routes/eventRoutes.js";
import { createLeaderboardRouter } from "./routes/leaderboardRoutes.js";
import { createPicksRouter } from "./routes/picksRoutes.js";
import { createPrefsRouter } from "./routes/prefsRoutes.js";
import { createProfileRouter } from "./routes/profileRoutes.js";
import { createSavesRouter } from "./routes/savesRoutes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, "../../client/dist");

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);

  // Default no-store for API JSON responses unless overridden (e.g. events cache header).
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use(createEventRouter());
  app.use(createAuthRouter());
  app.use(createPrefsRouter());
  app.use(createBusyRouter());
  app.use(createPicksRouter());
  app.use(createSavesRouter());
  app.use(createProfileRouter());
  app.use(createLeaderboardRouter());
  app.use(createAdminRouter());

  // Unmatched /api/* endpoints always return JSON 404
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  // Serve built React app in production if client/dist exists
  if (fs.existsSync(path.join(CLIENT_DIST, "index.html"))) {
    app.use(express.static(CLIENT_DIST));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(CLIENT_DIST, "index.html"));
    });
  }

  // Global error handler
  app.use((err, _req, res, _next) => {
    console.error(
      "unhandled error in route handler:",
      err instanceof Error ? err.name : "unknown",
    );
    if (!res.headersSent) {
      res.status(500).json({ error: "internal error" });
    }
  });

  return app;
}
