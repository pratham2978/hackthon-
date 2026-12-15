import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../middleware/auth.js";
import { getEvent, getPlace, listEvents, listPlaces } from "../services/eventsService.js";

const CACHE_HEADER = "public, s-maxage=300, stale-while-revalidate=600";
const KINDS = ["hackathon", "contest", "other"];

function intParam(raw, def, min, max) {
  if (raw === undefined || raw === null) return def;
  const s = String(raw);
  if (!/^\d{1,9}$/.test(s) && !/^-\d{1,9}$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

export function createEventRouter() {
  const router = Router();

  router.get(
    "/api/events",
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      if (q.length > 100) return res.status(400).json({ error: "q too long" });
      const kind = req.query.kind !== undefined ? String(req.query.kind) : null;
      if (kind !== null && !KINDS.includes(kind)) {
        return res.status(400).json({ error: "invalid kind" });
      }
      const limit = intParam(req.query.limit, 20, 1, 50);
      const offset = intParam(req.query.offset, 0, 0, 1_000_000);
      const radius = intParam(req.query.radius, 150, 1, 3000);
      if (limit === null || offset === null || radius === null) {
        return res.status(400).json({ error: "invalid number parameter" });
      }

      const filter = { limit, offset };
      if (q) filter.q = q;
      if (kind) filter.kind = kind;

      const place = typeof req.query.place === "string" ? req.query.place : "";
      if (place) {
        const at = await getPlace(place);
        if (!at) return res.status(400).json({ error: "unknown place" });
        filter.near = { ...at, radiusKm: radius };
        filter.includeOnline = true;
      }

      const data = await listEvents(filter);
      res.setHeader("Cache-Control", CACHE_HEADER);
      return res.json(data);
    }),
  );

  router.get(
    "/api/events/:id",
    asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ error: "not found" });
      }
      const event = await getEvent(req.params.id);
      if (!event) return res.status(404).json({ error: "not found" });
      res.setHeader("Cache-Control", CACHE_HEADER);
      return res.json(event);
    }),
  );

  router.get(
    "/api/places",
    asyncHandler(async (_req, res) => {
      const places = await listPlaces();
      res.setHeader("Cache-Control", CACHE_HEADER);
      return res.json(places);
    }),
  );

  return router;
}
