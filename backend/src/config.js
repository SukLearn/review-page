import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const backendDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

// Load `.env` from the working directory, then from the repository root so host-mode
// development (`cd backend && npm run dev`) picks up the same file Docker Compose uses.
// dotenv never overrides variables that are already set, so values injected by Docker
// Compose (or the shell) always take precedence over either file.
for (const file of [
  path.resolve(".env"),
  path.resolve(backendDir, "..", ".env"),
]) {
  if (fs.existsSync(file)) dotenv.config({ path: file, quiet: true });
}

const env = process.env;

/**
 * Express `trust proxy` setting. Default 1 = exactly one proxy hop (the frontend Nginx).
 * Behind an additional TLS reverse proxy set TRUST_PROXY=2 so `req.ip` (used by the login
 * rate limiter) and `req.secure` (used for the Secure cookie flag) reflect the real client.
 */
export function parseTrustProxy(value) {
  if (value === undefined || value === "") return 1;
  if (/^\d+$/.test(value)) return Number(value);
  if (value === "true") return true;
  if (value === "false") return false;
  return value; // e.g. "loopback, 10.0.0.0/8"
}

/** Per-image upload cap in MB, clamped to 1–100 (default 15), as in the original code. */
export function parseMaxUploadMb(value) {
  return Math.min(Math.max(Number(value) || 15, 1), 100);
}

const maxUploadSizeMb = parseMaxUploadMb(env.MAX_UPLOAD_SIZE_MB);

export const config = Object.freeze({
  isProduction: env.NODE_ENV === "production",
  port: Number(env.BACKEND_PORT) || 4000,
  sessionSecret: env.SESSION_SECRET || "",
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  // Relative paths resolve against backend/, not the shell's working directory.
  uploadRoot: path.resolve(backendDir, env.UPLOAD_DIR || "uploads"),
  maxUploadSizeMb,
  maxUploadBytes: maxUploadSizeMb * 1024 * 1024,
});
