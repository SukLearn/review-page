import { httpError } from "./utils.js";
export const asyncRoute = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
export function requireAuth(req, res, next) {
  if (!req.session?.userId) return next(httpError(401, "Sign in to continue."));
  next();
}
export function requireSameOrigin(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin) {
    try {
      const url = new URL(origin);
      if (url.host !== req.get("host"))
        return next(httpError(403, "Cross-origin request rejected."));
    } catch {
      return next(httpError(403, "Invalid request origin."));
    }
  }
  next();
}
export function errorHandler(err, req, res, next) {
  const status =
    err.status ||
    (err.code === "LIMIT_FILE_SIZE"
      ? 413
      : err.name === "MulterError"
        ? 400
        : err.code === "23505"
          ? 409
          : err.code === "23503"
            ? 409
            : err.code === "23514"
              ? 400
              : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({
    error:
      status >= 500
        ? "An unexpected error occurred."
        : err.code === "LIMIT_FILE_SIZE"
          ? "Image exceeds the configured upload size."
          : err.message,
  });
}
