import path from "node:path";
import { config } from "./config.js";
import express from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import bcrypt from "bcryptjs";
import { pool } from "./db/pool.js";
import { templates } from "./templates.js";
import {
  asyncRoute,
  errorHandler,
  requireAuth,
  requireSameOrigin,
} from "./middleware.js";
import { securityEvent } from "./security-log.js";
import {
  assert,
  cleanText,
  httpError,
  safeFileName,
  slugify,
  uuid,
} from "./utils.js";
import {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  categoryTrail,
} from "./services/categories.js";
import {
  listReviews,
  getReview,
  saveReview,
  duplicateReview,
  deleteReview,
} from "./services/reviews.js";
import {
  storeImages,
  deleteImage,
  reorderImages,
  setCover,
  setBrandLogo,
  uploadRoot,
} from "./services/images.js";
import {
  getSettings,
  updateSettings,
  changePassword,
} from "./services/settings.js";
const app = express();
app.set("trust proxy", config.trustProxy);
app.disable("x-powered-by");
// Flat query strings only (Node's querystring): no nested objects such as
// `?filter[__proto__][x]=1`, which removes a whole class of parameter-tampering tricks.
app.set("query parser", "simple");
if (config.isProduction && config.sessionSecret.length < 32)
  throw new Error(
    "SESSION_SECRET must be at least 32 characters in production.",
  );
// bcrypt hash of a random throw-away string. Comparing against it when the e-mail is
// unknown makes failed logins take the same time whether or not the account exists.
const TIMING_DUMMY_HASH =
  "$2a$12$NTk0A7MbkdQGlZBPbDUJGuWuWXYG1ktYizQUe/uOdecVtCqnlGGSS";
app.use(
  helmet({
    // The API only ever returns JSON and images, never HTML: forbid everything. (The SPA's
    // own CSP is set by Nginx in frontend/security-headers.conf.)
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: "same-origin" },
  }),
);
app.use(express.json({ limit: "1mb" }));
const PgStore = connectPgSimple(session);
app.use(
  session({
    store: new PgStore({ pool, createTableIfMissing: true }),
    secret: config.sessionSecret || "development-only-secret-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: "auto",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  }),
);
// Uploaded images. Only the exact `<review-uuid>/<image-uuid>[-thumb].webp` shape is served,
// so "..", encoded slashes and dotfiles never reach the file system (a plain static mount
// would normalise `<published-id>/../<draft-id>/…` and bypass the check below). Images of
// drafts and archived reviews are visible to the signed-in administrator only, and are
// never stored by shared caches.
const UPLOAD_FILE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.webp$/;
const uploadsRoot = path.join(uploadRoot(), "reviews");
app.get(
  "/uploads/reviews/:reviewId/:file",
  asyncRoute(async (req, res) => {
    const { reviewId, file } = req.params;
    if (!uuid(reviewId) || !UPLOAD_FILE.test(file))
      return res.status(404).end();
    const status = (
      await pool.query("SELECT status FROM reviews WHERE id=$1", [reviewId])
    ).rows[0]?.status;
    const published = status === "PUBLISHED";
    if (!status || (!published && !req.session.userId))
      return res.status(404).end();
    // Even if a browser were tricked into rendering an upload as a document, it would
    // run sandboxed with no script, plugin or network access.
    res.set(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    );
    if (!published) res.set("Cache-Control", "private, no-store");
    res.sendFile(
      `${reviewId}/${file}`,
      { root: uploadsRoot, maxAge: "7d", immutable: true, dotfiles: "deny" },
      (error) => {
        if (error && !res.headersSent)
          res.status(error.statusCode === 404 ? 404 : 500).end();
      },
    );
  }),
);
app.use("/uploads", (req, res) => res.status(404).end());
// API responses carry session-specific data: never store them in any cache.
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use("/api", requireSameOrigin);
app.get(
  "/api/health",
  asyncRoute(async (req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  }),
);
app.get("/api/templates", (req, res) => res.json(templates));
app.get(
  "/api/settings",
  asyncRoute(async (req, res) => res.json(await getSettings())),
);
app.get("/api/session", (req, res) =>
  res.json({
    authenticated: !!req.session.userId,
    email: req.session.email || null,
  }),
);
/** Per-IP limiter that counts only failed attempts (responses with status >= 400). */
function failureLimiter(limit, event, message) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    // Successful sign-ins do not count, so the administrator never locks themselves out.
    skipSuccessfulRequests: true,
    handler: (req, res, next, options) => {
      securityEvent(req, event);
      res.status(options.statusCode).json({ error: message });
    },
  });
}
// Only log what looks like an e-mail address: a password typed into the wrong field must
// never end up in the logs.
const loggableEmail = (value) =>
  /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(value)
    ? value
    : "(not an e-mail address)";
app.post(
  "/api/login",
  failureLimiter(
    10,
    "login_rate_limited",
    "Too many failed sign-in attempts. Try again in 15 minutes.",
  ),
  asyncRoute(async (req, res) => {
    const email = cleanText(req.body.email, 254).toLowerCase(),
      password = String(req.body.password || "");
    const user = (
      await pool.query("SELECT * FROM users WHERE email=$1", [email])
    ).rows[0];
    const valid = await bcrypt.compare(
      password,
      user?.password_hash || TIMING_DUMMY_HASH,
    );
    if (!user || !valid) {
      securityEvent(req, "login_failed", { email: loggableEmail(email) });
      throw httpError(401, "Invalid email or password.");
    }
    await new Promise((resolve, reject) =>
      req.session.regenerate((e) => (e ? reject(e) : resolve())),
    );
    req.session.userId = user.id;
    req.session.email = user.email;
    securityEvent(req, "login_success");
    res.json({ authenticated: true, email: user.email });
  }),
);
app.post("/api/logout", requireAuth, (req, res, next) => {
  securityEvent(req, "logout");
  req.session.destroy((e) => {
    if (e) return next(e);
    res.clearCookie("connect.sid", { path: "/" });
    res.json({ ok: true });
  });
});
app.patch(
  "/api/admin/settings",
  requireAuth,
  asyncRoute(async (req, res) => res.json(await updateSettings(req.body))),
);
app.patch(
  "/api/admin/password",
  requireAuth,
  // Guessing the current password from a hijacked session is throttled like sign-in.
  failureLimiter(
    5,
    "password_change_rate_limited",
    "Too many failed attempts. Try again in 15 minutes.",
  ),
  asyncRoute(async (req, res) => {
    try {
      const revoked = await changePassword(
        req.session.userId,
        req.body.currentPassword,
        req.body.newPassword,
        req.sessionID,
      );
      securityEvent(req, "password_changed", { otherSessionsRevoked: revoked });
    } catch (error) {
      securityEvent(req, "password_change_failed", { reason: error.message });
      throw error;
    }
    res.json({ ok: true });
  }),
);
app.get(
  "/api/categories",
  asyncRoute(async (req, res) => res.json(await listCategories())),
);
app.get(
  "/api/categories/:id",
  asyncRoute(async (req, res) => {
    assert(uuid(req.params.id), "Invalid category ID.");
    const all = await listCategories();
    const category = all.find((x) => x.id === req.params.id);
    assert(category, "Category not found.", 404);
    res.json({
      ...category,
      trail: await categoryTrail(category.id),
      children: all.filter((x) => x.parent_id === category.id),
    });
  }),
);
app.post(
  "/api/categories",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.status(201).json(await createCategory(req.body)),
  ),
);
app.patch(
  "/api/categories/:id",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.json(await updateCategory(req.params.id, req.body)),
  ),
);
app.delete(
  "/api/categories/:id",
  requireAuth,
  asyncRoute(async (req, res) => {
    await deleteCategory(req.params.id);
    res.status(204).end();
  }),
);
app.get(
  "/api/reviews",
  asyncRoute(async (req, res) =>
    res.json(
      await listReviews(
        req.query,
        !!req.session.userId && req.query.admin === "1",
      ),
    ),
  ),
);
app.get(
  "/api/reviews/:id",
  asyncRoute(async (req, res) =>
    res.json(await getReview(req.params.id, !!req.session.userId)),
  ),
);
app.post(
  "/api/reviews",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.status(201).json(await saveReview(req.body)),
  ),
);
app.patch(
  "/api/reviews/:id",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.json(await saveReview(req.body, req.params.id)),
  ),
);
app.post(
  "/api/reviews/:id/duplicate",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.status(201).json(await duplicateReview(req.params.id)),
  ),
);
app.post(
  "/api/reviews/:id/archive",
  requireAuth,
  asyncRoute(async (req, res) => {
    assert(uuid(req.params.id), "Invalid review ID.");
    const { rows } = await pool.query(
      "UPDATE reviews SET status='ARCHIVED',updated_at=now() WHERE id=$1 RETURNING id,status",
      [req.params.id],
    );
    assert(rows[0], "Review not found.", 404);
    res.json(rows[0]);
  }),
);
app.delete(
  "/api/reviews/:id",
  requireAuth,
  asyncRoute(async (req, res) => {
    await deleteReview(req.params.id);
    res.status(204).end();
  }),
);
const upload = multer({
  storage: multer.memoryStorage(),
  // Browsers send UTF-8 file names; multer's latin1 default garbled e.g. Georgian names.
  defParamCharset: "utf8",
  // Files only: any text field, extra part or header flood is refused early.
  limits: {
    fileSize: config.maxUploadBytes,
    files: 12,
    fields: 0,
    parts: 12,
    headerPairs: 20,
  },
});
/** multer, with malformed multipart bodies reported as 400 instead of 500. */
function receiveImages(req, res, next) {
  upload.array("images", 12)(req, res, (error) => {
    if (!error) return next();
    securityEvent(req, "upload_rejected", {
      reason: error.code || error.message,
    });
    next(
      error instanceof multer.MulterError
        ? error
        : httpError(400, "The upload could not be read. Please try again."),
    );
  });
}
app.post(
  "/api/reviews/:id/images",
  requireAuth,
  receiveImages,
  asyncRoute(async (req, res) => {
    try {
      res.status(201).json(await storeImages(req.params.id, req.files));
    } catch (error) {
      if (error.status === 400)
        securityEvent(req, "upload_rejected", {
          reason: error.message,
          files: (req.files || []).map((f) => ({
            name: safeFileName(f.originalname),
            type: f.mimetype,
            size: f.size,
          })),
        });
      throw error;
    }
  }),
);
app.delete(
  "/api/images/:id",
  requireAuth,
  asyncRoute(async (req, res) => {
    await deleteImage(req.params.id);
    res.status(204).end();
  }),
);
app.patch(
  "/api/reviews/:id/images/order",
  requireAuth,
  asyncRoute(async (req, res) => {
    await reorderImages(req.params.id, req.body.ids);
    res.json({ ok: true });
  }),
);
app.patch(
  "/api/reviews/:id/images/cover",
  requireAuth,
  asyncRoute(async (req, res) => {
    await setCover(req.params.id, req.body.imageId);
    res.json({ ok: true });
  }),
);
app.patch(
  "/api/reviews/:id/images/logo",
  requireAuth,
  asyncRoute(async (req, res) => {
    await setBrandLogo(req.params.id, req.body.imageId);
    res.json({ ok: true });
  }),
);
app.get(
  "/api/tags",
  asyncRoute(async (req, res) =>
    res.json(
      (
        await pool.query(
          "SELECT t.*,count(rt.review_id)::int AS review_count FROM tags t LEFT JOIN review_tags rt ON rt.tag_id=t.id GROUP BY t.id ORDER BY t.name",
        )
      ).rows,
    ),
  ),
);
app.post(
  "/api/tags",
  requireAuth,
  asyncRoute(async (req, res) => {
    const name = cleanText(req.body.name, 60);
    assert(name, "Tag name required.");
    const { rows } = await pool.query(
      "INSERT INTO tags(name,slug) VALUES($1,$2) ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name RETURNING *",
      [name, slugify(name)],
    );
    res.status(201).json(rows[0]);
  }),
);
app.delete(
  "/api/tags/:id",
  requireAuth,
  asyncRoute(async (req, res) => {
    assert(uuid(req.params.id), "Invalid tag ID.");
    await pool.query("DELETE FROM tags WHERE id=$1", [req.params.id]);
    res.status(204).end();
  }),
);
app.get(
  "/api/admin/stats",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.json(
      (
        await pool.query(
          `SELECT (SELECT count(*)::int FROM reviews) AS total_reviews,(SELECT count(*)::int FROM reviews WHERE status='PUBLISHED') AS published_reviews,(SELECT count(*)::int FROM reviews WHERE status='DRAFT') AS draft_reviews,(SELECT count(*)::int FROM categories) AS categories,(SELECT count(*)::int FROM review_images) AS images`,
        )
      ).rows[0],
    ),
  ),
);
app.get(
  "/api/admin/images",
  requireAuth,
  asyncRoute(async (req, res) =>
    res.json(
      (
        await pool.query(
          `SELECT i.*,r.title AS review_title,'/uploads/reviews/'||i.review_id||'/'||i.thumbnail_filename AS thumbnail_url FROM review_images i JOIN reviews r ON r.id=i.review_id ORDER BY i.created_at DESC LIMIT 200`,
        )
      ).rows,
    ),
  ),
);
app.get(
  "/api/search",
  asyncRoute(async (req, res) =>
    res.json(await listReviews({ ...req.query, q: req.query.q || "" }, false)),
  ),
);
app.use("/api", (req, res) =>
  res.status(404).json({ error: "API route not found." }),
);
app.use(errorHandler);

const server = app.listen(config.port, () =>
  console.log(`API listening on ${config.port}`),
);
process.on("unhandledRejection", (reason) =>
  console.error("Unhandled promise rejection:", reason),
);
// Graceful shutdown for `docker stop` / Ctrl+C: stop accepting connections, let
// in-flight requests finish (max 10 s), then close the database pool.
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down`);
    setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => pool.end().finally(() => process.exit(0)));
    server.closeIdleConnections?.();
  });
