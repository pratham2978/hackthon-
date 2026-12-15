import { findUser, sessionFromRequest } from "../services/authService.js";

/** Populates req.user if a valid session cookie is present; never rejects. */
export async function optionalAuth(req, _res, next) {
  try {
    const session = sessionFromRequest(req);
    req.user = session ? await findUser(session.uid, session.iat) : null;
    next();
  } catch (err) {
    next(err);
  }
}

/** Rejects unauthenticated requests with 401. */
export async function requireAuth(req, res, next) {
  try {
    if (req.user === undefined) {
      const session = sessionFromRequest(req);
      req.user = session ? await findUser(session.uid, session.iat) : null;
    }
    if (!req.user) {
      return res.status(401).json({ error: "not signed in" });
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** Rejects non-admin users with 403 (or 401 if signed out). */
export async function requireAdmin(req, res, next) {
  try {
    if (req.user === undefined) {
      const session = sessionFromRequest(req);
      req.user = session ? await findUser(session.uid, session.iat) : null;
    }
    if (!req.user) return res.status(401).json({ error: "not signed in" });
    if (!req.user.isAdmin) return res.status(403).json({ error: "forbidden" });
    next();
  } catch (err) {
    next(err);
  }
}

/** Wraps async Express handlers so errors propagate to error middleware. */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
