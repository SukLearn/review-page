import "dotenv/config";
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
import { assert, cleanText, httpError, slugify, uuid } from "./utils.js";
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
app.set("trust proxy", 1);
app.disable("x-powered-by");
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)
)
  throw new Error(
    "SESSION_SECRET must be at least 32 characters in production.",
  );
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "same-origin" },
  }),
);
app.use(express.json({ limit: "1mb" }));
const PgStore = connectPgSimple(session);
app.use(
  session({
    store: new PgStore({ pool, createTableIfMissing: true }),
    secret: process.env.SESSION_SECRET || "development-only-secret-change-me",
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
app.use(
  "/uploads",
  express.static(uploadRoot(), { immutable: true, maxAge: "7d", index: false }),
);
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
app.post(
  "/api/login",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
  asyncRoute(async (req, res) => {
    const email = cleanText(req.body.email, 254).toLowerCase(),
      password = String(req.body.password || "");
    const user = (
      await pool.query("SELECT * FROM users WHERE email=$1", [email])
    ).rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      throw httpError(401, "Invalid email or password.");
    await new Promise((resolve, reject) =>
      req.session.regenerate((e) => (e ? reject(e) : resolve())),
    );
    req.session.userId = user.id;
    req.session.email = user.email;
    res.json({ authenticated: true, email: user.email });
  }),
);
app.post("/api/logout", requireAuth, (req, res, next) =>
  req.session.destroy((e) => (e ? next(e) : res.json({ ok: true }))),
);
app.patch(
  "/api/admin/settings",
  requireAuth,
  asyncRoute(async (req, res) => res.json(await updateSettings(req.body))),
);
app.patch(
  "/api/admin/password",
  requireAuth,
  asyncRoute(async (req, res) => {
    await changePassword(
      req.session.userId,
      req.body.currentPassword,
      req.body.newPassword,
    );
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
const maxBytes =
  Math.min(Math.max(Number(process.env.MAX_UPLOAD_SIZE_MB) || 15, 1), 100) *
  1024 *
  1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 12 },
});
app.post(
  "/api/reviews/:id/images",
  requireAuth,
  upload.array("images", 12),
  asyncRoute(async (req, res) =>
    res.status(201).json(await storeImages(req.params.id, req.files)),
  ),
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
const port = Number(process.env.BACKEND_PORT) || 4000;
app.listen(port, () => console.log(`API listening on ${port}`));
