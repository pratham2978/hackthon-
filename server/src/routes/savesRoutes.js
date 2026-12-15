import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { jsonBody } from "../middleware/jsonGuard.js";
import {
  calFeed,
  calToken,
  deleteSave,
  listSaves,
  StatusError,
  updateSave,
  upsertSave,
} from "../services/savesService.js";

export function createSavesRouter() {
  const router = Router();

  router.get(
    "/api/me/events",
    requireAuth,
    asyncHandler(async (req, res) => {
      const items = await listSaves(req.user.uid);
      return res.json({ items });
    }),
  );

  router.post(
    "/api/me/events/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ error: "not found" });
      }
      const status = await upsertSave(req.user.uid, req.params.id);
      return res.json({ status });
    }),
  );

  router.patch(
    "/api/me/events/:id",
    requireAuth,
    jsonBody(8192),
    asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ error: "not found" });
      }
      const patch = {};
      if ("status" in req.body && typeof req.body.status === "string") {
        patch.status = req.body.status;
      }
      if ("won" in req.body && typeof req.body.won === "boolean") {
        patch.won = req.body.won;
      }
      if ("project_url" in req.body) {
        patch.project_url = req.body.project_url === null ? null : String(req.body.project_url);
      }

      try {
        const status = await updateSave(req.user.uid, req.params.id, patch);
        if (status === null) return res.status(404).json({ error: "not found" });
        return res.json({ status });
      } catch (e) {
        if (e instanceof StatusError) return res.status(400).json({ error: e.message });
        throw e;
      }
    }),
  );

  router.delete(
    "/api/me/events/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ error: "not found" });
      }
      if (!(await deleteSave(req.user.uid, req.params.id))) {
        return res.status(404).json({ error: "not found" });
      }
      return res.json({ ok: true });
    }),
  );

  router.get("/api/me/calendar-token", requireAuth, (req, res) => {
    const token = calToken(req.user.uid);
    const url = `/api/me/calendar.ics?token=${token}&user=${req.user.uid}`;
    return res.json({ token, url });
  });

  router.get(
    "/api/me/calendar.ics",
    asyncHandler(async (req, res) => {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const userParam = typeof req.query.user === "string" ? req.query.user : "";
      if (!token || !mongoose.Types.ObjectId.isValid(userParam)) {
        return res.status(401).json({ error: "invalid token" });
      }
      let expected;
      try {
        expected = calToken(userParam);
      } catch {
        return res.status(500).json({ error: "calendar feed not configured" });
      }
      if (token !== expected) return res.status(401).json({ error: "invalid token" });
      const ics = await calFeed(userParam);
      res.setHeader("Content-Type", "text/calendar; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-store");
      return res.send(ics);
    }),
  );

  return router;
}
