import express from "express";

/**
 * Enforces application/json Content-Type and parses a JSON object body within maxBytes.
 * Matches original API responses (415 for wrong content-type, 400 for invalid/oversized JSON).
 */
export function jsonBody(maxBytes = 8192) {
  const parser = express.json({ limit: maxBytes });
  return (req, res, next) => {
    if (!req.is("application/json")) {
      return res.status(415).json({ error: "content-type must be application/json" });
    }
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return res.status(400).json({ error: "request too large" });
    }
    parser(req, res, (err) => {
      if (err) {
        if (err.type === "entity.too.large") {
          return res.status(400).json({ error: "request too large" });
        }
        return res.status(400).json({ error: "invalid JSON" });
      }
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return res.status(400).json({ error: "invalid JSON" });
      }
      next();
    });
  };
}

/** Checks Content-Type application/json for bodyless POST routes like /logout. */
export function requireJsonHeader(req, res, next) {
  if (!req.is("application/json")) {
    return res.status(415).json({ error: "content-type must be application/json" });
  }
  next();
}
