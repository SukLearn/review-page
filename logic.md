# Fieldnotes — Technical Reference (`logic.md`)

This document explains how the project works **as it was received from the Proxmox production environment** (commit `cfff621`). It is based on reading every source file and on running the original code locally (Docker, PostgreSQL 16, Node 22) on 2026-11-23. Changes made afterwards are recorded in [`updated.md`](updated.md). Where a later change affects something described here, the text says so in a short *Note*.

---

## 1. Project overview and purpose

**Fieldnotes** is a single-author, self-hosted **review journal / CMS**. One administrator writes structured reviews of four kinds of subject:

| Review type | Root category | Typical subject |
| --- | --- | --- |
| `PRODUCT` | Product Reviews (`/products`) | Gadgets and other physical products |
| `BRAND` | Brand Reviews (`/brands`) | Companies and labels |
| `RESTAURANT` | Restaurant Reviews (`/restaurants`) | Places to eat, including individual dishes |
| `FOOD` | Food Reviews (`/food`) | Packaged food and drinks |

The administrator picks a category. The category's root decides which **template** applies, and the template supplies the form fields, rating criteria and article sections. The author fills in the form and uploads photos. The public page is then rendered automatically from the structured data, so there is no free-form page layout. Visitors can browse the category tree, search and filter, and read published reviews. Drafts and archived reviews are hidden from them.

There is **one administrator account** and no public registration. Visitors do not comment or interact beyond reading.

---

## 2. Directory and file structure

```text
review-page/
├── docker-compose.yml          3 services: postgres, backend, frontend + 2 named volumes
├── .env                        Runtime configuration (git-ignored; contains secrets)
├── .gitignore                  node_modules, dist, .env, uploads, coverage, *.log
├── README.md                   User-facing guide (references a .env.example that was missing)
│
├── backend/                    Node.js 22 + Express 4 REST API (ES modules)
│   ├── Dockerfile              node:22-alpine, `npm ci --omit=dev`, CMD runs migrate then server
│   ├── .dockerignore
│   ├── package.json            Scripts: dev, start, migrate, seed, admin, test
│   ├── src/
│   │   ├── server.js           Express app: middleware stack + every route (single file)
│   │   ├── middleware.js       asyncRoute wrapper, requireAuth, requireSameOrigin, errorHandler
│   │   ├── utils.js            httpError, slugify, uuid check, rich-text sanitizer, score parsing, assert
│   │   ├── templates.js        The 4 review templates (fields / ratings / sections) — single source of truth
│   │   ├── services/
│   │   │   ├── categories.js   Category tree CRUD + breadcrumb trail (recursive CTE)
│   │   │   ├── reviews.js      List/search, detail assembly, validation, transactional save, duplicate, delete
│   │   │   ├── images.js       Upload pipeline (sharp), delete, reorder, cover, brand logo
│   │   │   └── settings.js     Site texts (singleton row) + admin password change
│   │   └── db/
│   │       ├── pool.js         pg.Pool + transaction() helper
│   │       ├── migrate.js      Minimal SQL migration runner (schema_migrations table)
│   │       ├── create-admin.js Upserts the admin user from ADMIN_EMAIL / ADMIN_PASSWORD
│   │       ├── seed.js         Demo category paths + 4 sample published reviews
│   │       └── migrations/     001_init.sql … 004_site_settings.sql
│   └── test/
│       ├── utils.test.js       Unit tests (slugify, score, sanitizer, rich-text emptiness)
│       └── integration.test.js End-to-end test against a real PostgreSQL *_test database
│
└── frontend/                   React 18 SPA built by Vite 6, served by Nginx
    ├── Dockerfile              2-stage: node:22-alpine build → nginx:1.27-alpine
    ├── nginx.conf              SPA fallback + reverse proxy of /api and /uploads to backend:4000
    ├── vite.config.js          Dev server :3000 with proxy to localhost:4000
    ├── index.html
    ├── src/
    │   ├── main.jsx            Entry: fonts, CSS, <BrowserRouter><App/>
    │   ├── App.jsx             Session/settings bootstrap + route table + admin guard
    │   ├── api.js              fetch wrapper (JSON, same-origin cookies), XHR upload with progress
    │   ├── components.jsx      Type metadata, Header/Footer, cards, Score, Cover, Breadcrumbs, useLoad hook
    │   ├── validation.js       Client-side form validation mirroring backend rules
    │   ├── site.js             Default site texts used until /api/settings responds
    │   ├── styles.css          ~3,000 lines, responsive dark theme
    │   └── pages/
    │       ├── Public.jsx      Home, RootPage (/products…), CategoryPage, SearchPage (+ infinite "load more")
    │       ├── ReviewPage.jsx  Public review article, gallery lightbox, sidebar details, related reviews
    │       ├── Admin.jsx       Login, AdminLayout, Dashboard, Reviews table, Categories tree editor, Tags, Images
    │       ├── ReviewEditor.jsx Structured editor (template-driven), rich-text editor, uploads, image management
    │       └── Settings.jsx    Site text settings + password change
    └── test/validation.test.js Unit tests for validation.js
```

---

## 3. Technology stack and dependencies

### Runtime platform

| Layer | Technology | Version (locked) |
| --- | --- | --- |
| Database | PostgreSQL (`postgres:16-alpine`) | 16 |
| API runtime | Node.js (`node:22-alpine`) | 22 |
| Web server / proxy | Nginx (`nginx:1.27-alpine`) | 1.27 |
| Orchestration | Docker Compose | v2 syntax |

### Backend dependencies (`backend/package.json`)

| Package | Locked | Purpose |
| --- | --- | --- |
| `express` | 4.22.3 | HTTP framework |
| `express-session` | 1.19.0 | Cookie sessions (`connect.sid`) |
| `connect-pg-simple` | 10.0.0 | Session store in PostgreSQL table `session` |
| `pg` | 8.23.0 | PostgreSQL driver / pool |
| `bcryptjs` | 2.4.3 | Password hashing (cost 12) |
| `helmet` | 8.3.0 | Security headers (CSP disabled) |
| `express-rate-limit` | 7.5.1 | Login brute-force limiter |
| `multer` | 2.4.0 | Multipart uploads (memory storage) |
| `sharp` | 0.35.4 | Image validation, rotation, resizing, WebP encoding |
| `sanitize-html` | 2.17.7 | Rich-text allowlist sanitizer |
| `dotenv` | 16.6.1 | Loads `.env` from the **current working directory** |

No dev dependencies. Tests use the built-in `node --test` runner.

### Frontend dependencies (`frontend/package.json`)

| Package | Locked | Purpose |
| --- | --- | --- |
| `react`, `react-dom` | 18.3.1 | UI |
| `react-router-dom` | 7.18.4 | Client routing (`BrowserRouter`) |
| `lucide-react` | 0.468.0 | Icons |
| `@fontsource/dm-sans`, `@fontsource/manrope` | 5.3.0 | Self-hosted web fonts (no external font CDN) |
| `vite` (dev) | 6.4.3 | Build tool / dev server |
| `@vitejs/plugin-react` (dev) | 4.7.0 | JSX/Fast Refresh |
| `prettier` (dev) | 3.9.9 | Formatter (no script wired to it) |

`npm audit` at the time of receipt reported 6 backend advisories (`multer`, `sharp`/librsvg, `body-parser`, `qs`, `sanitize-html`, `source-map-js`) and 2 frontend advisories (`vite`, `launch-editor`). All of them have semver-compatible fixes.

---

## 4. System architecture and component relationships

```text
                    Production (Proxmox)                         Local (this machine)
             ┌─────────────────────────────────┐
 Browser ──► │ External reverse proxy (TLS)    │ ──►  host:FRONTEND_PORT (3210)
             └─────────────────────────────────┘          │
                                                           ▼
┌──────────────────────────── docker network: review-page_default ────────────────────────────┐
│                                                                                              │
│  frontend (nginx:1.27, :80)                                                                  │
│   ├─ /            → static React build (try_files … /index.html  — SPA fallback)              │
│   ├─ /api/*       → proxy_pass http://backend:4000   (Host, X-Real-IP, X-Forwarded-*)         │
│   └─ /uploads/*   → proxy_pass http://backend:4000                                            │
│                                   │                                                          │
│  backend (node:22, :4000) ◄───────┘   published on 127.0.0.1:${BACKEND_PORT:-4000} only      │
│   ├─ Express routes  /api/*                                                                  │
│   ├─ express.static  /uploads  ──►  volume review-uploads  (/app/uploads)                    │
│   └─ pg.Pool  ───────────────────────────────┐                                               │
│                                              ▼                                               │
│  postgres (16-alpine, :5432, not published) ──►  volume review-db-data (/var/lib/postgresql) │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

All browser traffic enters through the **frontend Nginx container**, which makes the API and uploads **same-origin** with the SPA. That matters for the cookie and the CSRF origin check. The backend port is published only on host loopback, for debugging. PostgreSQL is not published at all.

Inside the backend the layering is:

```text
server.js (routing, auth guards, HTTP concerns)
   └─► services/*.js (validation + business rules + SQL)
          └─► db/pool.js (pg.Pool, transaction helper)
   └─► templates.js (template definitions shared by validation and GET /api/templates)
   └─► utils.js / middleware.js (cross-cutting helpers)
```

On the frontend, `api.js` is the only module that talks HTTP. Pages use the `useLoad(path, deps)` hook for GET requests and call `api()` directly for mutations. Review type presentation (labels, URL paths, colour "tone", glyph) is defined in `components.jsx → types`. Form structure comes from the backend through `GET /api/templates`.

---

## 5. Application startup and execution lifecycle

### 5.1 Docker Compose start order

```text
docker compose up --build -d
 1. postgres   starts → healthcheck `pg_isready` every 5 s (up to 20 retries)
 2. backend    waits for postgres "service_healthy", then runs
               sh -c "node src/db/migrate.js && node src/server.js"
 3. frontend   waits only for backend "service_started" (no health condition)
               nginx resolves the hostname `backend` once at start-up
```

### 5.2 Migration runner (`backend/src/db/migrate.js`)

1. `CREATE TABLE IF NOT EXISTS schema_migrations(name, applied_at)`.
2. Reads `migrations/*.sql`, sorted by file name.
3. For each file not already in `schema_migrations`, it runs `BEGIN` → file contents → `INSERT INTO schema_migrations` → `COMMIT` on a dedicated client. Any error causes `ROLLBACK` and a process exit with failure, and the container's restart policy retries.
4. Closes the pool.

There is no down-migration support. Migrations are written to be idempotent (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`).

### 5.3 API process (`backend/src/server.js`) — module-load order

1. `dotenv/config` loads `.env` from the working directory. In Docker there is no file. Variables come from `env_file` + `environment`.
2. `db/pool.js` creates the `pg.Pool` from `DATABASE_URL`. The fallback is `postgres://reviews:reviews@localhost:5432/reviews`.
3. `services/images.js` resolves the upload root (`UPLOAD_DIR` or `./uploads`).
4. Express app setup, in middleware order:
   1. `trust proxy = 1` (exactly one proxy hop: the frontend Nginx).
   2. Fatal check: in `NODE_ENV=production`, `SESSION_SECRET` must be at least 32 characters.
   3. `helmet` (CSP off, CORP `same-origin`).
   4. `express.json({limit:"1mb"})`.
   5. `express-session` + `connect-pg-simple` (`createTableIfMissing: true`). Cookie: `httpOnly`, `sameSite=lax`, `secure:"auto"`, 7-day `maxAge`.
   6. `/uploads` → `express.static(uploadRoot, {immutable, maxAge:"7d", index:false})`.
   7. `/api` → `requireSameOrigin` (CSRF check for non-GET methods).
   8. All routes (see §8).
   9. `/api` catch-all 404 JSON, then `errorHandler`.
5. `app.listen(BACKEND_PORT || 4000)`.

There is **no SIGTERM handler**. In the container, `sh` is PID 1 and does not forward signals to Node, so `docker stop` waits the full 10 s grace period and then kills the process.

### 5.4 Frontend boot (`main.jsx` → `App.jsx`)

1. Fonts and `styles.css` are imported. `<App/>` is rendered inside `<BrowserRouter>`.
2. `App` fires two requests in parallel:
   - `GET /api/session` → `session` state. While `null`, admin routes show "Loading workspace…".
   - `GET /api/settings` → site texts. Until it responds, `site.js` defaults are used.
3. Routes:

| Path | Component | Access |
| --- | --- | --- |
| `/` | `Home` | public |
| `/products`, `/brands`, `/restaurants`, `/food` (`/:root`) | `RootPage` | public |
| `/category/:id` | `CategoryPage` | public (shows "New Review" when signed in) |
| `/search` | `SearchPage` | public |
| `/review/:slug` | `ReviewPage` | public; drafts visible as preview to admin |
| `/login` | `Login` | public |
| `/admin`, `/admin/reviews`, `/admin/reviews/new`, `/admin/reviews/:id/edit`, `/admin/categories`, `/admin/tags`, `/admin/images`, `/admin/settings` | admin pages | `RequireAdmin` → redirects to `/login` |

The header and footer are hidden on `/admin/*`. On every path change the window scrolls to the top.

---

## 6. Core application logic

### 6.1 Templates (`backend/src/templates.js`)

Every template has `label`, `titleLabel`, `icon`, plus:

- `fields`: scalar attributes stored in `reviews.details` (JSONB). For example, PRODUCT has `brand, model, pricePaid, currency, currentPrice, purchaseDate, purchasedFrom, usagePeriod, ownershipStatus`.
- `ratings`: allowed rating keys (6 for PRODUCT/BRAND/RESTAURANT, 8 for FOOD).
- `sections`: allowed rich-text section keys (8–9 per template).

The backend uses this object as an **allowlist**. Unknown detail keys are dropped silently, and unknown rating or section keys are rejected. The same object is served to the editor through `GET /api/templates`, so the editor form is generated from server data.

### 6.2 Category tree (`services/categories.js` + `001_init.sql` trigger)

- This is an adjacency list (`categories.parent_id`). There are exactly four roots (`is_root = true`, one per `root_type`, enforced by the partial unique index `categories_one_root`). Migration 001 seeds them.
- The trigger `enforce_category_tree()` (BEFORE INSERT/UPDATE) guarantees:
  - roots cannot be moved, re-typed or un-rooted;
  - a child must stay within its parent's `root_type`;
  - there are no cycles (recursive CTE over the descendants of `NEW.id`);
  - `updated_at` is refreshed.
- Migration 003 adds the trigger `prevent_root_delete()`. `ON DELETE RESTRICT` on `parent_id` and `reviews.category_id` blocks deletion of a non-empty category. The service also checks this first, so it can return a friendly 409.
- `slug` is unique per parent (`UNIQUE(parent_id, slug)`). Public category URLs use the immutable **UUID** (`/category/:id`), so renames and moves never break links.
- `categoryTrail(id)` walks up to the root with a recursive CTE and feeds the breadcrumbs.
- `listCategories()` returns every category with `subcategory_count` and `review_count`. The review count covers **published, direct** reviews only and is computed with correlated subqueries.

### 6.3 Review save pipeline (`services/reviews.js → saveReview`)

```text
POST /api/reviews  or  PATCH /api/reviews/:id      (requireAuth)
  │
  ├─ assert uuid(id), uuid(categoryId)
  └─ transaction(client):
       1. SELECT category                          → 404 if missing
       2. (update) SELECT review FOR UPDATE        → 404; type must equal category.root_type
       3. validate(input, root) → normalized data (see below)
       4. slug: keep existing slug, or slugify(title) + "-2", "-3"… until unique
       5. INSERT or UPDATE reviews row
            published_at = first time status becomes PUBLISHED (never reset)
       6. saveChildren(): DELETE all rows of the 6 child tables for this review, then re-INSERT:
            review_ratings, review_points, review_sections, review_tags (upserting tags),
            review_relations (each related id must exist), review_dishes (image must belong to review)
  ← { id, slug, status }
```

`validate()` enforces the following:

- Title is 1–180 characters. Summary is at most 800 and **required to publish**.
- `status` ∈ DRAFT/PUBLISHED/ARCHIVED. `overallMode` ∈ MANUAL/CALCULATED.
- Ratings must use template keys with no duplicates, scores 0–10 with at most one decimal. In CALCULATED mode the overall score is the mean of the filled ratings, rounded to 0.1.
- Details: only template keys, each at most 1,000 characters, empty values dropped. Enumerations are checked for `ownershipStatus` and `priceRange`. Price fields must match `^\d+(\.\d{1,2})?$`. `website` and `mapsUrl` must be http(s) URLs.
- Sections: template keys only. Content is sanitized by `rich()`, and sections with no meaningful text are dropped, which is why empty sections never appear publicly.
- Points are PRO/CON, at most 500 characters. Tags: at most 30, each at most 60 characters, de-duplicated. Related IDs: at most 30, UUIDs only.
- Dishes are only accepted for RESTAURANT reviews. A dish row needs a name if any of its fields is filled.
- `reviewDate` must be a real `YYYY-MM-DD` date. Notes are at most 2,000 characters.

### 6.4 Review read model (`getReview`)

`GET /api/reviews/:idOrSlug` accepts a UUID or a slug. Non-admins get 404 for anything not PUBLISHED. The handler runs **8 queries in parallel**: ratings, points, sections, tags, manual relations (non-admins see only published targets), images (with computed `url` and `thumbnail_url`), dishes, and the category trail.

If there are no manual relations, a **related-reviews heuristic** returns up to 4 published reviews from the same category, the same `details.brand`, or sharing a tag. These are ranked by category match (weight 2), then brand match (weight 1), then score.

The response is the full `reviews` row (`SELECT *`) plus the assembled collections, `logo_url` and `manual_related`.

> ⚠ The full row includes the **private `notes` column**, and it is returned to anonymous visitors too (confirmed locally). See §14. *Note: fixed; see updated.md.*

### 6.5 Listing, search and filters (`listReviews`)

`GET /api/reviews`, and `GET /api/search` (which forces public mode), build a parameterized `WHERE` clause from these filters:

| Query param | Effect |
| --- | --- |
| (public) | `status='PUBLISHED'` always |
| `admin=1` + session | include all statuses; optional `status=` |
| `type` | review type (must be a template key) |
| `categoryId` | direct category only (no descendants) |
| `tag` | tag slug |
| `q` | `ILIKE %q%` over title, summary, category name, `details.brand`, tag names |
| `brand`, `cuisine`, `location`, `priceRange` | `ILIKE` on `details` keys |
| `minRating`, `maxRating` | `overall_score` bounds |
| `minPrice`, `maxPrice` | numeric `details.price` / `details.pricePaid` |
| `sort` | `newest` (default), `oldest`, `highest`, `lowest`, `updated` (whitelisted `ORDER BY`) |
| `limit`, `offset` | 1–100 (default 24), ≥ 0 |

Each row includes a `cover_url` subquery: the cover image first, otherwise the lowest `sort_order`.

### 6.6 Image pipeline (`services/images.js`)

```text
POST /api/reviews/:id/images  (multipart field "images", ≤12 files, ≤ MAX_UPLOAD_SIZE_MB each, held in memory)
  for each file:
     sharp(buffer).metadata()         → must be jpeg/png/webp AND match the client-declared MIME type
     full  = rotate() → fit inside 2400×2400 (no enlargement) → WebP q84
     thumb = rotate() → fit inside 560×560                    → WebP q76
     write <UPLOAD_DIR>/reviews/<reviewId>/<uuid>.webp and <uuid>-thumb.webp
  transaction: INSERT review_images rows; sort_order continues after existing count;
               the very first image of a review becomes the cover
  on any error: delete files written in this request
```

- EXIF metadata is stripped because sharp does not copy it unless asked. Original filenames are stored only as metadata.
- **Delete image**: both files are renamed to `*.deleting-<id>`, then the row is deleted in a transaction that promotes the next image to cover if needed. On failure the files are renamed back. On success they are removed.
- **Reorder** requires the complete list of the review's image IDs, each exactly once.
- **Cover**: exactly one per review (partial unique index `review_one_cover`).
- **Brand logo**: `reviews.logo_image_id` (migration 002) can point at one of the review's own images, BRAND reviews only. `ON DELETE SET NULL`.
- **Delete review**: the upload folder is renamed to `.deleting-<id>`, the row is deleted (children cascade), and then the folder is removed. If the DB delete fails, the folder is restored.

### 6.7 Duplicate

`POST /api/reviews/:id/duplicate` loads the review as admin and calls `saveReview` with title `"<title> (Copy)"` and status DRAFT. It copies details, ratings, points, sections, tags, manual relations and dishes, with each dish's `imageId` cleared. **Images are not copied.**

### 6.8 Site settings and password (`services/settings.js`)

- `site_settings` is a singleton row (`id = 1`, enforced by `CHECK`) holding six texts: site name, tagline, hero eyebrow, lead, highlight and description.
- `GET /api/settings` is public and adds `maxUploadSizeMb` from the environment.
- `PATCH /api/admin/settings` requires **all six** fields, trimmed and within length limits.
- `PATCH /api/admin/password` requires the current password (bcrypt compare) and a new one of 12–128 characters that differs from the old. The new hash uses cost 12. Other sessions stay valid.

### 6.9 Frontend editor specifics (`ReviewEditor.jsx`)

- The category `<select>` is disabled when editing, so a review can never change root. Changing to a category of another root clears details, ratings, sections and dishes.
- `RichEditor` is a `contentEditable` div using `document.execCommand` (headings, bold, italic, lists, links restricted to `http(s)://`). The backend sanitizes everything again.
- Save flow: create or update JSON first, then upload queued images with XHR progress, then navigate to the edit URL. If the review saved but the upload failed, the editor shows "Review saved, but image upload failed".
- Cover, logo, ordering and deletion of images only become available after the first save, once the review has an ID.
- "Related reviews" options come from `GET /api/reviews?admin=1&limit=100`, so only the 100 most recent reviews can be linked from the UI.

---

## 7. Data model and database interactions

### 7.1 Entity relationships

```mermaid
erDiagram
    categories ||--o{ categories : "parent_id (RESTRICT)"
    categories ||--o{ reviews : "category_id (RESTRICT)"
    reviews ||--o{ review_ratings : "CASCADE"
    reviews ||--o{ review_points : "CASCADE"
    reviews ||--o{ review_sections : "CASCADE"
    reviews ||--o{ review_images : "CASCADE"
    reviews ||--o{ review_dishes : "CASCADE"
    reviews ||--o{ review_tags : "CASCADE"
    tags ||--o{ review_tags : "CASCADE"
    reviews ||--o{ review_relations : "review_id / related_id CASCADE"
    review_images ||--o{ review_dishes : "image_id SET NULL"
    review_images |o--o| reviews : "logo_image_id SET NULL"
```

### 7.2 Tables

| Table | Key columns and constraints |
| --- | --- |
| `users` | `id uuid`, `email UNIQUE`, `password_hash` (bcrypt) |
| `categories` | `name ≤120`, `slug ≤140`, `description ≤600`, `parent_id`, `root_type ∈ 4 types`, `is_root`; `UNIQUE(parent_id,slug)`; root/parent `CHECK`; partial unique indexes `categories_one_root`, `categories_root_slug` |
| `reviews` | `title ≤180`, `slug ≤200 UNIQUE`, `summary ≤800`, `category_id`, `review_type`, `body`, `details jsonb`, `overall_mode`, `overall_score numeric(3,1) 0–10`, `status`, `review_date date`, `notes`, `created_at/updated_at/published_at`, `logo_image_id` |
| `review_ratings` | `rating_key`, `rating_label`, `score numeric(3,1) 0–10`, `sort_order`; `UNIQUE(review_id,rating_key)` |
| `review_points` | `type ∈ PRO/CON`, `text ≤500`, `sort_order` |
| `review_sections` | `section_key`, `title`, `content` (sanitized HTML); `UNIQUE(review_id,section_key)` |
| `tags` / `review_tags` | `tags.slug UNIQUE`; M:N join with PK `(review_id, tag_id)` |
| `review_relations` | PK `(review_id, related_id)`, `CHECK(review_id <> related_id)`; one-directional |
| `review_images` | `filename`, `thumbnail_filename`, `original_filename`, `mime_type`, `size>0`, `width>0`, `height>0`, `sort_order`, `is_cover` (one per review) |
| `review_dishes` | `name ≤120`, `price ≤60` (free text, e.g. "18 GEL"), `score`, `comment ≤500`, `image_id` |
| `site_settings` | singleton `id=1` + six text columns |
| `schema_migrations` | applied migration file names |
| `session` | created lazily by `connect-pg-simple` (`sid`, `sess json`, `expire`) |

Additional triggers: `review_root_guard` makes `reviews.review_type` match the category's `root_type` and refreshes `updated_at` on every insert or update.

Indexes: `categories_parent_idx`, `reviews_category_idx`, `reviews_status_idx`, `reviews_type_idx`, `reviews_updated_idx`, `review_tags_tag_idx`, `review_images_review_idx`, and a GIN `to_tsvector('simple', title||summary||brand)` index. **No query uses that GIN index**, because search uses `ILIKE` (see §14).

### 7.3 Data flow example — publishing a review with photos

```text
Editor (browser)                 nginx            Express                         PostgreSQL / disk
 save("PUBLISHED") ──POST /api/reviews──►  ──►  requireSameOrigin, requireAuth
                                                 saveReview → BEGIN … INSERT reviews,
                                                 children … COMMIT ─────────────────►  rows
                   ◄──────────── 201 {id, slug, status} ◄──────
 uploadImages(id) ──POST /api/reviews/id/images (multipart)──►  multer (memory) → sharp ×2 per file
                                                                 → write WebP files ──►  /app/uploads/reviews/<id>/
                                                                 → INSERT review_images ─►  rows
                   ◄──────────── 201 [image metadata] ◄──────
 navigate(/admin/reviews/<id>/edit)  → GET /api/reviews/<id> (admin view) → editor refreshes
Visitor: GET /review/<slug> (SPA) → GET /api/reviews/<slug> → GET /uploads/reviews/<id>/<file>.webp
```

### 7.4 Date handling

`review_date` is a PostgreSQL `date`. `pg` converts `date` values to a JS `Date` at **local midnight in the server's time zone** (`TZ=Asia/Tbilisi`, UTC+4). JSON serialization then produces `"2025-03-09T20:00:00.000Z"` for 2025-03-10. The editor takes `.slice(0,10)` of that string, so **each save moves the review date one day earlier**. This was reproduced locally: 03-10 → 03-09 → 03-08 → 03-07. See §14. *Note: fixed; see updated.md.*

---

## 8. API endpoints and integrations

All routes are under `/api`. Responses are JSON, and errors are `{ "error": "message" }`. "Admin" means a valid session (`requireAuth` → 401 otherwise). Every non-GET/HEAD/OPTIONS request goes through the same-origin check.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | public | `SELECT 1`; `{ok:true}` |
| GET | `/templates` | public | template definitions |
| GET | `/settings` | public | site texts + `maxUploadSizeMb` |
| GET | `/session` | public | `{authenticated, email}` |
| POST | `/login` | public, rate-limited 10/15 min per IP | `{email,password}` → regenerates session |
| POST | `/logout` | admin | destroys session |
| PATCH | `/admin/settings` | admin | update six site texts |
| PATCH | `/admin/password` | admin | `{currentPassword,newPassword}` |
| GET | `/categories` | public | all categories with counts |
| GET | `/categories/:id` | public | one category + `trail` + `children` |
| POST | `/categories` | admin | `{name, description, parentId}` |
| PATCH | `/categories/:id` | admin | rename / move / describe |
| DELETE | `/categories/:id` | admin | only if empty and not a root |
| GET | `/reviews` | public (published) / admin with `admin=1` | list + filters (§6.5) |
| GET | `/reviews/:idOrSlug` | public (published) / admin (any) | full review |
| POST | `/reviews` | admin | create |
| PATCH | `/reviews/:id` | admin | full replace of content |
| POST | `/reviews/:id/duplicate` | admin | draft copy (no images) |
| POST | `/reviews/:id/archive` | admin | set status ARCHIVED *(missing from the README table)* |
| DELETE | `/reviews/:id` | admin | delete review, children and image folder |
| POST | `/reviews/:id/images` | admin | upload (multipart `images`) |
| PATCH | `/reviews/:id/images/order` | admin | `{ids:[…]}` |
| PATCH | `/reviews/:id/images/cover` | admin | `{imageId}` |
| PATCH | `/reviews/:id/images/logo` | admin | `{imageId}`; BRAND only *(missing from the README)* |
| DELETE | `/images/:id` | admin | delete one image |
| GET | `/tags` | public | tags with usage counts |
| POST | `/tags` | admin | create / rename-by-slug |
| DELETE | `/tags/:id` | admin | remove tag from all reviews |
| GET | `/admin/stats` | admin | counts for the dashboard |
| GET | `/admin/images` | admin | 200 most recent images |
| GET | `/search` | public | alias of `/reviews` restricted to published |
| — | `/uploads/reviews/<reviewId>/<file>` | public | static WebP files (served by Express, proxied by Nginx) |

**External integrations:** none. There is no e-mail, CDN, analytics or third-party API. Fonts are bundled. The only "external" references are the user-entered `website` and `mapsUrl` links.

---

## 9. Authentication and security architecture

*Note: the security architecture was extended after the migration: least-privilege database role, Fetch Metadata CSRF check, access-controlled uploads, structured security logging and more. The table below describes the original; see `updated.md` §18 for the current state.*

| Concern | Implementation |
| --- | --- |
| Credentials | Single admin in `users`; bcrypt cost 12; set/reset through `npm run admin` from `ADMIN_EMAIL`/`ADMIN_PASSWORD` (upsert) |
| Session | `express-session`, cookie `connect.sid`, store = PostgreSQL `session` table, 7-day `maxAge`, `resave:false`, `saveUninitialized:false` (anonymous visitors get no cookie) |
| Cookie flags | `HttpOnly`, `SameSite=Lax`, `Secure` = auto (only when Express sees HTTPS via `X-Forwarded-Proto`) |
| Session fixation | `req.session.regenerate()` on login |
| CSRF | `SameSite=Lax` + `requireSameOrigin`: if an `Origin` header is present on a state-changing request, its host must equal the `Host` header (Nginx forwards `$http_host`, which keeps the port). Requests without `Origin` (curl, old clients) pass. |
| Brute force | `express-rate-limit` on `/api/login`: 10 attempts / 15 min per client IP (`trust proxy 1`) |
| Authorization | Binary: signed in or not. Admin-only behaviour is gated by `requireAuth`, and drafts are hidden by `status` filters |
| Input validation | Allowlists from templates; length limits on both sides; UUID regex for every ID path param; whitelisted sort keys; all SQL parameterized (identifiers come from code, not input) |
| XSS | Rich text sanitized server-side by an allowlist (`p br h2 h3 strong em ul ol li a blockquote`; links forced to `target=_blank rel=noopener noreferrer`; schemes http/https/mailto). The frontend renders it with `dangerouslySetInnerHTML` and everything else as text |
| Uploads | Content sniffed by sharp; MIME must match; re-encoded to WebP (strips EXIF and anything non-image); UUID file names; max 12 files; size cap from env; `limitInputPixels` 100 MP on the metadata probe |
| Headers | Helmet defaults on API responses (nosniff, frameguard, HSTS, etc.) with CSP disabled; `x-powered-by` off. **The Nginx-served SPA has no security headers.** |
| Error hygiene | 5xx → generic "An unexpected error occurred." (stack logged server-side). 4xx → message. PostgreSQL 23505/23503 → 409 and 23514 → 400, **passing the raw PostgreSQL message to the client** |
| Secrets | `.env` is git-ignored and excluded from Docker build contexts; `SESSION_SECRET` must be at least 32 characters in production |

Weaknesses found are listed in §14.

---

## 10. Background services and automated processes

| Process | Where | Behaviour |
| --- | --- | --- |
| Migrations | backend container start | `migrate.js` runs before every server start |
| Session pruning | `connect-pg-simple` timer | Deletes expired rows from `session` every 15 minutes (library default) |
| Postgres health | Docker | `pg_isready` every 5 s |
| Restart policy | Docker | `unless-stopped` on all three services |

There are no cron jobs, queues or workers. Image processing is synchronous inside the upload request.

---

## 11. Configuration and environment requirements

Configuration is read from the environment, and `.env` is loaded by `dotenv` **from the process working directory** (`backend/` when run on the host). In Docker the values come from `env_file: .env`, and `environment:` in compose overrides `DATABASE_URL`, `UPLOAD_DIR`, `BACKEND_PORT` and `TZ` for the container.

| Variable | Used by | Default | Notes |
| --- | --- | --- | --- |
| `POSTGRES_DB` / `POSTGRES_USER` | compose (postgres + backend URL) | `reviews` | |
| `POSTGRES_PASSWORD` | compose | **required** | Applied by the postgres image **only when the data volume is first initialised** |
| `DATABASE_URL` | `pool.js` | `postgres://reviews:reviews@localhost:5432/reviews` | Overridden in compose with host `postgres`. The production `.env` pointed to a Proxmox LAN host (`10.10.20.111`) |
| `BACKEND_PORT` | `server.js`, compose host port | 4000 | Container always listens on 4000 |
| `FRONTEND_PORT` | compose | 3000 | Production used **3210** |
| `UPLOAD_DIR` | `images.js`, `reviews.js` | `./uploads` | Compose forces `/app/uploads` |
| `MAX_UPLOAD_SIZE_MB` | `server.js`, `settings.js` | 15 (clamped 1–100) | Production used 30. Nginx allows bodies up to 100 MB |
| `SESSION_SECRET` | `server.js` | dev fallback string | At least 32 characters required when `NODE_ENV=production` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `create-admin.js` | — | Password at least 12 characters |
| `APP_TIMEZONE` | compose → `TZ` | `Asia/Tbilisi` | Affects `now()` display and the date bug in §7.4 |
| `NODE_ENV` | `server.js` | — | `production` enables the secret check |
| `TEST_DATABASE_URL` | integration test | — | Database name must end in `_test` |

Requirements: Docker with Compose v2, or Node 22 plus PostgreSQL 16 for host-mode development (Vite dev server on :3000 proxying to :4000).

---

## 12. Docker and infrastructure architecture

*Note: the container setup described here is the original one. The current one (non-root API, `start.sh`, health checks, body-size limits, HSTS) is in `updated.md` §12 and §18.*

| Service | Image / build | Ports | Volumes | Health / dependencies |
| --- | --- | --- | --- | --- |
| `postgres` | `postgres:16-alpine` | none published | `review-db-data:/var/lib/postgresql/data` | `pg_isready` |
| `backend` | `./backend` (node:22-alpine, prod deps only, runs as **root**) | `127.0.0.1:${BACKEND_PORT:-4000}:4000` | `review-uploads:/app/uploads` | depends on postgres healthy; **no healthcheck** |
| `frontend` | `./frontend` (build with Node, serve with nginx:1.27-alpine) | `${FRONTEND_PORT:-3000}:80` on **all interfaces** | — | depends on backend *started*; **no healthcheck** |

- Network: the default compose bridge network `review-page_default`. Services find each other through Docker DNS by service name (`postgres`, `backend`).
- Nginx resolves `backend` **once at start-up**. If the backend has no DNS record at that moment, for example because it is crash-looping, Nginx exits with `host not found in upstream "backend"`. If the backend container is later recreated with a new IP, Nginx keeps proxying to the stale address. Both failure modes were observed on this machine: the stack left by an earlier `docker compose up` was crash-looping with `getaddrinfo EAI_AGAIN postgres` in the backend and `host not found in upstream "backend"` in Nginx, until the containers were recreated.
- Nginx sets `X-Forwarded-Proto $scheme`. That is always `http` inside the stack and **overwrites** the value from an outer TLS proxy, so in production `secure:"auto"` never marks the session cookie `Secure`.
- There is no gzip and no cache headers for the hashed `/assets/*` files.
- Persistent state lives only in the two named volumes. A consistent backup needs both (see §15).

---

## 13. External dependencies and production-specific assumptions

| Item | Where | Production meaning | Local impact |
| --- | --- | --- | --- |
| `DATABASE_URL=…@10.10.20.111:5432/…` | `.env` | Private Proxmox LAN host for host-side scripts (`npm run migrate/admin/seed` from a workstation) | Unreachable here. Ignored inside Docker because compose overrides it |
| Password with `@` embedded unencoded in URLs | `.env`, compose-built `DATABASE_URL` | Works only because the WHATWG URL parser treats the *last* `@` as the separator | Any `/ ? # :` in a future password would break the connection string |
| `FRONTEND_PORT=3210`, published on `0.0.0.0` | `.env`, compose | Target of the external reverse proxy on the LAN | Exposes the site to the local network |
| TLS terminated by an outer reverse proxy | README | HTTPS in front of Nginx | Local is plain HTTP (fine for `secure:"auto"`) |
| `trust proxy = 1` | `server.js` | Correct only with a single proxy hop. With outer proxy + Nginx, `req.ip` becomes the outer proxy's IP, so the login rate limit is shared by every visitor | Locally there is exactly one hop, so it is correct |
| `APP_TIMEZONE=Asia/Tbilisi`, GEL prices, "Tbilisi" seed categories | `.env`, seed | Author's locale | Harmless |
| `MAX_UPLOAD_SIZE_MB=30` | `.env` | Large phone photos | Harmless |
| Proxmox / hardware | — | Nothing in code is Proxmox-specific (no host paths, devices, or GPU). Only the addresses and ports above | — |

---

## 14. Known limitations, technical debt and potential problems (as received)

*Note: every item below was addressed during the migration. See `updated.md` §13 for each fix and the test that guards it.*

**Confirmed bugs (reproduced locally)**

1. **Review date drifts one day earlier on every save** (§7.4). Duplicating a review drifts it again. This is data corruption whenever `TZ` is east of UTC. Separately, the public page formatted the date in the reader's time zone, so readers west of UTC saw the previous day.
2. **Private notes are exposed publicly.** `GET /api/reviews/:slug` returns `notes` to anonymous visitors.
3. **Fragile start-up.** The backend exits if the DB is unreachable on its first try, and Nginx exits if `backend` does not resolve. Together they produced a persistent crash loop on this machine.
4. **Clicking into any rich-text editor turns the paragraph into a heading.** Each editor is wrapped in a `<label>`, and a label forwards clicks to its first labelable descendant, which is the toolbar's "Heading" button (`formatBlock h2`). Typing "Plain words" into an empty editor produced `<h2>Plain words</h2>`.
5. **Several large photos cannot be uploaded together.** The editor sends all queued files in one request. With the production cap of 30 MB per file, four valid 27 MB photos (108 MB) exceed Nginx's 100 MB body limit, and the editor shows only "Upload failed.".
6. **Tags that differ only in punctuation or case break saving.** "Audio" and "audio!" share the slug `audio`, so the second link violates the `review_tags` primary key, and the whole save fails with a 409.
7. **Concurrent uploads to one review can fail.** Both requests see "no images yet" and both insert a cover, which violates `review_one_cover`. This was reproduced with three parallel uploads.
8. **The host-mode dev server cannot log in or save.** Vite's string proxy shorthand implies `changeOrigin: true`, which rewrites `Host` to `localhost:4000`. The API's Origin/Host check then rejects every write made through `localhost:3000` with 403.
9. **A search for `%` or `_` acts as a wildcard.** For example, `q=%` matches every review.

**Security**

10. When the user does not exist, login skips bcrypt, so response timing reveals whether an e-mail is the admin's.
11. Changing the password does not revoke other active sessions.
12. Raw PostgreSQL constraint messages, including table and constraint names, reach the client on 409/400 responses.
13. The SPA has no security headers (CSP, frame-ancestors, referrer policy, nosniff).
14. The backend container runs as root.
15. Outdated dependencies with published advisories (§3).
16. `X-Forwarded-Proto` is overwritten by Nginx, so cookies are never `Secure` behind TLS (§12).

**Reliability**

17. There is no `pool.on('error')` handler, so an idle-client error after a DB restart can crash the process.
18. There is no graceful shutdown: `sh -c` as PID 1 means SIGTERM is never delivered to Node.
19. The cover-image race in item 7 comes from inserting images without locking the review row.
20. There are no container healthchecks for the backend or frontend.

**Performance**

21. The upload pipeline renders the full-size and thumbnail variants one after the other, re-parses the output twice for width and height, and applies the 100-megapixel decompression guard only to the metadata probe, not to the decodes.
22. No gzip and no long-lived caching of hashed static assets.
23. The admin review search sends a request on every keystroke.
24. The GIN full-text index is never used (search is `ILIKE`) but still costs index maintenance on every write.

**Maintainability**

25. Upload directory and upload-size logic are duplicated in `server.js`, `settings.js`, `reviews.js` and `images.js`.
26. `.env.example` is referenced by the README but missing. The README API table omits `/archive` and `/images/logo`.
27. `dotenv` only reads `backend/.env` in host mode, while the documented configuration lives in the root `.env`.

**Functional limitations (by design)**

- Single admin. Tags are created implicitly on save. Relations are one-directional. Images are not duplicated. Category review counts include only published reviews filed directly in that category. The editor can only link the 100 most recent reviews as related.

---

## 15. How to run, maintain and troubleshoot

> The commands below describe the project as received. The current, verified procedure (including changes made during the migration) is in `updated.md` §16.

**Run with Docker**

```sh
cp .env.example .env              # then set secrets
docker compose up --build -d
docker compose exec backend npm run admin   # create / reset the admin from .env
docker compose exec backend npm run seed    # optional demo content
open http://localhost:${FRONTEND_PORT}
```

**Run on the host**: start PostgreSQL 16, export `DATABASE_URL`, run `npm install && npm run migrate && npm run admin && npm run dev` in `backend/`, and `npm install && npm run dev` in `frontend/`. Vite serves on :3000.

**Tests**

- `cd frontend && npm test`
- `cd backend && npm test`. Set `TEST_DATABASE_URL=postgres://…/something_test` to include the integration test.

**Backup and restore**: back up **both** volumes at the same point in time.

```sh
docker compose exec -T postgres pg_dump -U reviews reviews > reviews.sql
docker run --rm -v review-page_review-uploads:/u -v "$PWD":/b alpine tar czf /b/uploads.tgz -C /u .
```

**Troubleshooting**

| Symptom | Likely cause | Action |
| --- | --- | --- |
| backend log `getaddrinfo EAI_AGAIN postgres`, restarting | DB not reachable or stale container networking | `docker compose up -d --force-recreate backend frontend` |
| frontend log `host not found in upstream "backend"` | backend not running when Nginx started | fix the backend, then restart the frontend |
| 502 from `/api` after the backend was recreated | Nginx cached the old backend IP | `docker compose restart frontend` |
| `password authentication failed` after changing `POSTGRES_PASSWORD` | the password is only applied when the volume is first initialised | `ALTER USER … PASSWORD …` inside postgres, or restore the old value |
| 403 "Cross-origin request rejected" | site opened through a host or port different from what the proxy forwards as `Host` | access through the frontend URL, and make sure any outer proxy preserves `Host` |
| 413 on upload | file larger than `MAX_UPLOAD_SIZE_MB` | raise the variable (max 100) |
| Can't log in | admin never created, or the password changed in the UI | `docker compose exec backend npm run admin` (resets to `.env` values) |
