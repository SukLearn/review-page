import { securityEvent } from "./security-log.js";
import { httpError } from "./utils.js";
export const asyncRoute = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
export function requireAuth(req, res, next) {
  if (req.session?.userId) return next();
  securityEvent(req, "auth_required");
  next(httpError(401, "Sign in to continue."));
}
/**
 * CSRF defence for state-changing requests (SameSite=Lax cookies are the first layer):
 * - Fetch Metadata: browsers label every request with Sec-Fetch-Site; anything other than
 *   same-origin is refused, even when no Origin header is present.
 * - Origin: when present, its host must equal the Host header.
 * Non-browser clients (curl, scripts) send neither header and cannot ride on a victim's
 * cookies, so they are allowed through to the normal authentication checks.
 */
export function requireSameOrigin(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  const site = req.get("sec-fetch-site");
  let reason = null;
  if (site && site !== "same-origin" && site !== "none")
    reason = `sec-fetch-site: ${site}`;
  else if (origin) {
    try {
      if (new URL(origin).host !== req.get("host")) reason = "origin mismatch";
    } catch {
      reason = "invalid origin";
    }
  }
  if (!reason) return next();
  securityEvent(req, "csrf_rejected", {
    reason,
    origin: origin?.slice(0, 200) ?? null,
  });
  next(
    httpError(
      403,
      reason === "invalid origin"
        ? "Invalid request origin."
        : "Cross-origin request rejected.",
    ),
  );
}

// PostgreSQL error codes that are caused by client input. Their raw messages name internal
// tables and constraints, so clients get a readable explanation instead.
const postgresErrors = {
  23505: [409, "That name or title is already in use here. Choose another."],
  23503: [409, "This item is still referenced by other content."],
  23514: [400, "A value is outside the allowed range."],
  "22P02": [400, "A value has an invalid format."],
  22003: [400, "A number is out of range."],
  22021: [400, "Text contains characters that cannot be stored."],
  "22P05": [400, "Text contains characters that cannot be stored."],
};

/** Maps an error to `{ status, message }` for the API response. Exported for tests. */
export function describeError(err) {
  // body-parser: do not echo JSON parser internals ("Unexpected token … at position …").
  if (err.type === "entity.parse.failed")
    return { status: 400, message: "Request body is not valid JSON." };
  if (err.type === "entity.too.large")
    return { status: 413, message: "Request body is too large." };
  if (err.status && err.status < 500)
    return { status: err.status, message: err.message };
  if (err.code === "LIMIT_FILE_SIZE")
    return {
      status: 413,
      message: "Image exceeds the configured upload size.",
    };
  if (err.name === "MulterError") return { status: 400, message: err.message };
  // Raised by the category/review guard triggers with messages written for users.
  if (err.code === "P0001") return { status: 400, message: err.message };
  if (postgresErrors[err.code]) {
    const [status, message] = postgresErrors[err.code];
    return { status, message };
  }
  return {
    status: err.status || 500,
    message: "An unexpected error occurred.",
  };
}

export function errorHandler(err, req, res, next) {
  const { status, message } = describeError(err);
  if (status >= 500)
    console.error(`${req.method} ${req.originalUrl} failed:`, err);
  else if (err.code && /^[0-9A-Z]{5}$/.test(err.code))
    console.warn(
      `${req.method} ${req.originalUrl} -> ${status} (pg ${err.code}: ${err.message})`,
    );
  if (res.headersSent) return next(err);
  res.status(status).json({ error: message });
}
