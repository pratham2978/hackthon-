import { Router } from "express";
import { asyncHandler, requireAdmin } from "../middleware/auth.js";
import { adminStats } from "../services/statsService.js";

export function createAdminRouter() {
  const router = Router();

  router.get(
    "/api/admin/stats",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      return res.json(await adminStats());
    }),
  );

  return router;
}
