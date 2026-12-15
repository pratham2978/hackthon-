import { Router } from "express";
import { asyncHandler, optionalAuth } from "../middleware/auth.js";
import { fetchLeaderboard } from "../services/leaderboardService.js";

export function createLeaderboardRouter() {
  const router = Router();

  router.get(
    "/api/leaderboard",
    optionalAuth,
    asyncHandler(async (req, res) => {
      const period = typeof req.query.period === "string" ? req.query.period : "all";
      const theme = typeof req.query.theme === "string" ? req.query.theme : undefined;
      const city = typeof req.query.city === "string" ? req.query.city : undefined;

      const rawLimit = Number(req.query.limit ?? "50");
      const limit = Number.isFinite(rawLimit)
        ? Math.trunc(Math.min(Math.max(rawLimit, 1), 100))
        : 50;
      const rawOffset = Number(req.query.offset ?? "0");
      const offset = Number.isFinite(rawOffset) ? Math.trunc(Math.max(rawOffset, 0)) : 0;

      const result = await fetchLeaderboard({
        period,
        theme,
        city,
        limit,
        offset,
        callerUid: req.user?.uid ?? null,
      });

      return res.json(result);
    }),
  );

  return router;
}
