import { Router } from "express";
import { asyncHandler, optionalAuth, requireAuth } from "../middleware/auth.js";
import { jsonBody } from "../middleware/jsonGuard.js";
import {
  checkHandle,
  getOwnProfile,
  getPublicProfile,
  ProfileError,
  setProfile,
} from "../services/profileService.js";

export function createProfileRouter() {
  const router = Router();

  // Must come before /api/profile/:handle
  router.get(
    "/api/profile/handle-check",
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      return res.json(await checkHandle(q));
    }),
  );

  router.get(
    "/api/profile/:handle",
    optionalAuth,
    asyncHandler(async (req, res) => {
      try {
        const profile = await getPublicProfile(req.params.handle, req.user?.uid);
        return res.json(profile);
      } catch (e) {
        if (e instanceof ProfileError) return res.status(e.status).json({ error: e.message });
        throw e;
      }
    }),
  );

  router.get(
    "/api/me/profile",
    requireAuth,
    asyncHandler(async (req, res) => {
      try {
        return res.json(await getOwnProfile(req.user.uid));
      } catch (e) {
        if (e instanceof ProfileError) return res.status(e.status).json({ error: e.message });
        throw e;
      }
    }),
  );

  router.patch(
    "/api/me/profile",
    requireAuth,
    jsonBody(8192),
    asyncHandler(async (req, res) => {
      const patch = {};
      if ("handle" in req.body && typeof req.body.handle === "string") {
        patch.handle = req.body.handle;
      }
      if ("termsAccepted" in req.body && typeof req.body.termsAccepted === "boolean") {
        patch.termsAccepted = req.body.termsAccepted;
      }
      if ("profilePublic" in req.body && typeof req.body.profilePublic === "boolean") {
        patch.profilePublic = req.body.profilePublic;
      }

      try {
        return res.json(await setProfile(req.user.uid, patch));
      } catch (e) {
        if (e instanceof ProfileError) return res.status(e.status).json({ error: e.message });
        throw e;
      }
    }),
  );

  return router;
}
