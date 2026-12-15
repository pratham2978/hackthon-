import { Router } from "express";
import mongoose from "mongoose";
import { istToday } from "../lib/ist.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { jsonBody } from "../middleware/jsonGuard.js";
import { addBusy, deleteBusy, listBusy, validateBusy } from "../services/busyService.js";
import { ValidationError } from "../services/prefsService.js";

export function createBusyRouter() {
  const router = Router();

  router.get(
    "/api/me/busy",
    requireAuth,
    asyncHandler(async (req, res) => {
      return res.json({ periods: await listBusy(req.user.uid) });
    }),
  );

  router.post(
    "/api/me/busy",
    requireAuth,
    jsonBody(8192),
    asyncHandler(async (req, res) => {
      try {
        const created = await addBusy(req.user.uid, validateBusy(req.body, istToday()));
        if (!created) return res.status(400).json({ error: "You can keep up to 20 busy periods." });
        return res.json(created);
      } catch (e) {
        if (e instanceof ValidationError) {
          return res.status(400).json({ error: e.message, field: e.field });
        }
        throw e;
      }
    }),
  );

  router.delete(
    "/api/me/busy/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ error: "not found" });
      }
      const deleted = await deleteBusy(req.user.uid, req.params.id);
      if (!deleted) return res.status(404).json({ error: "not found" });
      return res.json({ ok: true });
    }),
  );

  return router;
}
