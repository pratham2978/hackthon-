import { Router } from "express";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { getPicks } from "../services/picksService.js";

export function createPicksRouter() {
  const router = Router();

  router.get(
    "/api/me/picks",
    requireAuth,
    asyncHandler(async (req, res) => {
      return res.json({ picks: await getPicks(req.user.uid) });
    }),
  );

  return router;
}
