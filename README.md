# Fieldnotes — self hosted review journal

Fieldnotes is a personal review CMS for products, brands, restaurants, and food. Pick a category, complete its structured form, add ratings and photos, then publish. The public page is rendered automatically from the saved data; no page layout or Markdown authoring is needed.

## Quick start with Docker

1. Copy `.env.example` to `.env` and replace `POSTGRES_PASSWORD`, `SESSION_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Use a long random session secret and an admin password of at least 12 characters. `FRONTEND_BIND=127.0.0.1` keeps the site private to this machine; use `0.0.0.0` when a reverse proxy on another host connects to it.
2. Start the three services:

   ```sh
   docker compose up --build -d
   ```

3. Create or reset the single administrator from the values in `.env`:

   ```sh
   docker compose exec backend npm run admin
   ```

4. Optional: load development categories and four clearly labeled sample reviews:

   ```sh
   docker compose exec backend npm run seed
   ```

5. Open `http://localhost:3000` (or the configured `FRONTEND_PORT`). Sign in through **Admin**.

The backend waits for PostgreSQL, applies pending SQL migrations, and then starts as the unprivileged `node` user. Each service has a health check, and the frontend starts once the API is healthy. The frontend Nginx service serves React (gzip, long-lived caching of hashed assets, security headers) and proxies `/api` and `/uploads` to Express, re-resolving the API container's address so it survives API restarts. PostgreSQL and uploads use named persistent volumes. The backend port is bound to localhost; publish only the frontend through your reverse proxy and configure HTTPS there (set `TRUST_PROXY=2` in that case). `SESSION_SECRET` should remain stable across restarts.

Stop with `docker compose down` (data stays in the volumes; never add `-v` unless you mean to delete it). On snap-packaged Docker, prefix commands with `sudo` unless your user is in the `docker` group.

## Create content

- **Categories:** Admin → Categories. The four root categories always exist. Add any number of nested levels, move a category to another parent under the same root, or write reviews directly inside any level. A category with children or reviews cannot be deleted.
- **Review:** Admin → Reviews → New review, or open a category while signed in and click New Review. Select a category; its root chooses the Product, Brand, Restaurant, or Food template. Fill the fields you need, ratings, pros and cons, sections, tags, related reviews, and photos. Empty optional sections do not appear publicly. Save Draft, Preview, Publish, or Archive.
- **Photos:** Drop JPEG, PNG, or WebP files into the editor. The server checks the actual image format, rotates and resizes with Sharp, strips metadata, and writes a full WebP and thumbnail to the uploads volume. After saving, reorder images and set a cover. Gallery images open in a navigable lightbox.
- **Duplicate:** Use the copy action in the review table. It copies text, details, ratings, points, tags, sections, and relations into a new draft. Images are not copied.
- **Tags and search:** Tags are reusable and clickable. Search includes title, summary, category, brand, and tags. Filter by type, category, rating, and tag; API filters also include brand, cuisine, location, price range, and price range numbers. Sorting supports newest, oldest, highest/lowest rating, and recently updated.
- **Settings:** Admin → Settings lets you edit the public site name, tagline, homepage heading and description, and change the administrator password. Forms show field specific validation as you enter values. The upload cap is shown there and remains configured by `MAX_UPLOAD_SIZE_MB`.

Drafts and archived reviews are omitted from public lists and public detail requests. A signed in administrator can open their stable URL as a preview. Example seed reviews are illustrative demo content and should be replaced with your own observations before using the site as a real review journal.

## Project layout

```text
backend/
  src/db/               PostgreSQL pool, migrations, seed, admin creation
  src/services/         category, review, and image operations
  src/server.js         Express routes and sessions
  src/templates.js      all four review form definitions
  test/                 unit and PostgreSQL integration tests
frontend/
  src/pages/           public pages, admin pages, and structured editor
  src/components.jsx   reusable cards, chrome, breadcrumbs
  src/api.js            same origin REST client and upload progress
  src/styles.css        responsive dark theme
  nginx.conf            SPA and API proxy
docker-compose.yml     frontend, backend, PostgreSQL, persistent volumes
docker-compose.dev.yml publishes PostgreSQL on 127.0.0.1 for host-mode development
.env.example           configuration template
logic.md               technical reference: how the system works
updated.md             record of the local migration and later changes
```

## Database and template design

Common review fields live in `reviews`; category nodes live in an adjacency tree in `categories`. The database enforces one root per review type, matching review and category types, no circular category moves, score bounds, and foreign keys. A review has normalized `review_ratings`, `review_points`, `review_sections`, `review_images`, `review_dishes`, reusable `tags` through `review_tags`, and `review_relations`. Multirow review saves run in a transaction. Indexes cover category parents, status, type, slug, update time, tags, and PostgreSQL text search.

`reviews.details` is a small **validated JSONB field only for template-specific scalar attributes** such as `brand`, `model`, or `cuisine`. The backend allowlists these keys from `templates.js`. Large and relational content is kept in normalized tables. This keeps category and review integrity in SQL while allowing a template to gain an optional field without rewriting the common schema. Rich text is sanitized on the backend to supported paragraphs, headings, emphasis, links, and lists.

Public URLs use `/review/:slug`. A review slug is generated once and stays stable when its title or category changes. Category URLs use immutable IDs so moving a category does not break links.

To add another review type, add its database `root_type` and `review_type` enum checks in a new migration, seed its root category, define its fields, ratings, and sections in `backend/src/templates.js`, and add its label and colors in `frontend/src/components.jsx`. Existing common tables and review page rendering continue to work. If the new type needs a relational child entity like restaurant dishes, add a dedicated table and editor section.

## REST API overview

| Resource | Routes | Access |
| --- | --- | --- |
| Session | `GET /api/session`, `POST /api/login`, `POST /api/logout` | Login/logout as appropriate |
| Categories | `GET /api/categories`, `GET /api/categories/:id`, `POST /api/categories`, `PATCH/DELETE /api/categories/:id` | Reads public; writes admin |
| Reviews | `GET /api/reviews`, `GET /api/reviews/:id-or-slug`, `POST /api/reviews`, `PATCH/DELETE /api/reviews/:id`, `POST /api/reviews/:id/duplicate`, `POST /api/reviews/:id/archive` | Public reads published only (without private notes); admin can read drafts/write |
| Images | `POST /api/reviews/:id/images`, `PATCH /api/reviews/:id/images/order`, `PATCH /api/reviews/:id/images/cover`, `PATCH /api/reviews/:id/images/logo` (brand reviews), `DELETE /api/images/:id` | Admin |
| Tags and search | `GET /api/tags`, `POST /api/tags`, `DELETE /api/tags/:id`, `GET /api/search?q=` | Public reads; admin writes |
| Dashboard | `GET /api/admin/stats`, `GET /api/admin/images` | Admin |
| Settings | `GET /api/settings`, `PATCH /api/admin/settings`, `PATCH /api/admin/password` | Public read; admin writes |
| Templates | `GET /api/templates` | Public |

Passwords are bcrypt hashed; changing the password signs out every other session. Sessions are stored in PostgreSQL with HTTP only, same site cookies. Write requests check the request origin, and protected routes require a session. Queries are parameterized. Uploaded files use UUID names under `/uploads/reviews/{review-id}/`; raw user filenames are metadata only. The backend never serves stack traces to API clients. Set `MAX_UPLOAD_SIZE_MB` to adjust the per file upload cap.

## Local development

Use Node 22 and PostgreSQL 16 or newer. The backend reads the repository-root `.env` (or `backend/.env`), so `DATABASE_URL` there must point at a reachable server, for example `postgres://reviews:<url-encoded-password>@localhost:5432/reviews`. To use the Compose database, publish it on the loopback interface with the dev overlay:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres
```

Then, in two terminals:

```sh
cd backend
npm install
npm run migrate
npm run admin
npm run seed             # optional
npm run dev
```

```sh
cd frontend
npm install
npm run dev
```

Vite runs on port 3000 and proxies API and upload requests to port 4000. If the Docker stack already uses those ports, run the API with `BACKEND_PORT=4100 npm run dev` and Vite with `VITE_PORT=3100 API_PROXY_TARGET=http://localhost:4100 npm run dev`. Host-mode uploads are stored in `backend/uploads`, not in the Docker volume. `npm run build` in `frontend` creates the production assets.

## Security

The API runs as an unprivileged user and connects to PostgreSQL with the least-privilege `APP_DB_USER` role; the superuser and admin passwords are removed from its environment. Uploads must be genuine JPEG, PNG, or WebP (magic bytes, declared type and decoder must agree; all other image decoders are disabled), are re-encoded to WebP (which strips EXIF/GPS and anything hidden in the file), stored under random names, and served with a sandboxing CSP. Images of unpublished reviews are only served to the signed-in administrator. State-changing requests are checked with `Origin` and Fetch Metadata (`Sec-Fetch-Site`), sign-in and password changes are throttled after failed attempts, and API responses are never cached.

Security events (sign-ins, failures, rate limiting, CSRF and upload rejections, password changes) are logged as one JSON line each:

```sh
docker compose logs backend | grep '"type":"security"'
```

## Tests and backups

`cd frontend && npm test` checks client validation and date formatting. `cd backend && npm test` runs backend unit tests. To run database integration tests, create a **separate** PostgreSQL database whose name ends in `_test`, then set `TEST_DATABASE_URL` and run `npm test`. With Docker:

```sh
docker compose exec postgres createdb -U reviews reviews_test     # once
docker compose exec backend sh -c 'TEST_DATABASE_URL="postgres://$PGUSER:$(node -e "process.stdout.write(encodeURIComponent(process.env.PGPASSWORD))")@postgres:5432/reviews_test" npm test'
``` The integration suite applies migrations, tests nested categories, prohibited moves, review draft and publication, empty section removal, settings, rating constraints, image rejection, auth, and deletion. The suite refuses a database without the `_test` suffix.

Back up both the PostgreSQL volume and the uploads volume together. A SQL dump alone does not include images. For Docker, use `docker compose exec postgres pg_dump -U reviews reviews > reviews.sql`, and archive the `review-uploads` volume through your preferred volume backup tool. Restore both to matching points in time.

## Environment variables

| Variable | Meaning |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Docker PostgreSQL credentials; Compose passes them to the API as `PG*` variables, so special characters need no escaping |
| `DATABASE_URL` | PostgreSQL URL for host-mode tools only (percent-encode special characters); ignored inside Docker |
| `BACKEND_PORT`, `FRONTEND_PORT` | Host ports, default 4000 and 3000 |
| `FRONTEND_BIND` | Interface the site is published on: `127.0.0.1` (this machine) or `0.0.0.0` (network, the default) |
| `TRUST_PROXY` | Proxy hops in front of the API: `1` (bundled Nginx, default) or `2` (an extra TLS reverse proxy) |
| `UPLOAD_DIR` | Host-mode upload folder, relative to `backend/`; Docker always uses its volume |
| `MAX_UPLOAD_SIZE_MB` | Maximum size of one image, default 15 (1–100) |
| `SESSION_SECRET` | Long random signing secret (at least 32 characters in production) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Credentials used by `npm run admin` |
| `APP_TIMEZONE` | Deployment timezone, default `Asia/Tbilisi` |
| `DOCKER_NO_NEW_PRIVILEGES` | `true` enables the Docker `no-new-privileges` flag; keep `false` on snap-packaged Docker, where it blocks every exec |
| `POSTGRES_HOST_PORT` | Loopback port used by `docker-compose.dev.yml`, default 5432 |
| `PG_POOL_MAX` | API connection pool size, default 10 |
| `APP_DB_USER`, `APP_DB_PASSWORD` | Least-privilege database role the API runs as (rows only: no DDL, file or program access); created at start-up. Leave `APP_DB_USER` empty to run as the owner |
| `NODE_ENV` | Set to `production` by `docker-compose.yml`; leave unset for host development |
