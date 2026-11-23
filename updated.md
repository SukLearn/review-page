## 1. Executive summary

| Area | Outcome |
| --- | --- |
| Local run | The stack runs under Docker on this machine at **http://localhost:3210**. Ports are bound to `127.0.0.1` only. All three containers report healthy. |
| Migration | Production-only settings were identified and made configurable: the Proxmox LAN database host, LAN port exposure, proxy-hop assumptions, and the snap-Docker incompatibility. The original production `.env` is preserved as `.env.proxmox`. |
| Bugs fixed | **9 confirmed bugs in the original code**, among them review dates moving back one day on every save, private notes visible to the public, a crash-looping start-up, rich-text editors turning paragraphs into headings, failing multi-photo uploads, and a host-mode dev server that could not log in. Each fix was reproduced before and verified after. |
| Security | Notes no longer leak. Login timing no longer reveals whether an account exists. A password change revokes other sessions. The API runs as a non-root user. The site sends a CSP and other security headers. Database errors no longer expose internals. `npm audit` reports **0 vulnerabilities** (previously 6 backend and 2 frontend). |
| Reliability | Start-up waits for the database. The API survives database restarts. Nginx follows the API container across restarts. Shutdown is graceful (0.7 s instead of a 10 s forced kill). Health checks gate start-up order. |
| Performance | Image processing is ~15 % faster with byte-identical output. Review saves batch their child rows into ~10 queries instead of 6 + 2×tags + 2×relations + …. Static assets are gzip-compressed (JS 276 KB → 85 KB) and cached for a year. Admin search is debounced. |
| Tests | Backend 4 → **9** tests and frontend 3 → **6**, all passing. New regression tests fail on the original code and pass now. Also run: a 75-check API workflow, and a 21-check browser workflow in two time zones. |
| Docs | `logic.md` (technical reference), `.env.example` (previously missing), an updated `README.md`, and this file. |
| Security pass (§18) | A 130-check attack scan organised by OWASP Top 10:2025, plus malicious-upload testing (polyglots, decompression bomb, SVG/XXE, filename injection). **23 findings fixed, 130/130 checks now pass.** Hardening added: a least-privilege database role, secret-free API process, structured security logging, and decoders restricted to JPEG/PNG/WebP. |

---

## 2. Production-to-local migration details

### 2.1 What was found on this machine

- Docker 29.8 is installed as a **snap**. The user `wat` is not in the `docker` group, so every Docker command needs `sudo`.
- An earlier `docker compose up` (from before this session) had left the stack **crash-looping**. The backend repeated `getaddrinfo EAI_AGAIN postgres`, and Nginx repeated `host not found in upstream "backend"`. Recreating the containers cleared the DNS state. The underlying fragility was fixed (§13, bug 3).
- Both named volumes (`review-page_review-db-data`, `review-page_review-uploads`) existed but were **empty**: no tables and no files. **No production data was ever on this machine**, so nothing could be lost. To bring production data over, see §15.
- Node 22.22 is on the host. There is no PostgreSQL on the host, ports 3000/3210/4000/5432 were free, and 387 GB of disk is free.

### 2.2 Production-specific items and how each was handled

| Item (original) | Why it was production-specific | Local handling |
| --- | --- | --- |
| `DATABASE_URL=…@10.10.20.111:5432/…` | Proxmox LAN host, unreachable here | `.env` now uses `localhost:5432` with the password **percent-encoded**. Docker no longer uses `DATABASE_URL` at all (next row). |
| Compose built `postgres://user:${POSTGRES_PASSWORD}@postgres…` | The raw password went into a URL. It worked only because the URL parser happens to split on the *last* `@`; any `/ ? # :` would break it | Compose passes `PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE`, which node-postgres reads natively, so no escaping is needed. `DATABASE_URL` is blanked inside the container. |
| Frontend published on `0.0.0.0:3210` | The LAN-facing target of the Proxmox reverse proxy | New `FRONTEND_BIND` variable. The compose default is unchanged (`0.0.0.0`), and the local `.env` sets `127.0.0.1`. |
| `trust proxy = 1` hard-coded | Production has two hops (TLS proxy → Nginx → API), so the login rate limit keyed on the proxy's IP | New `TRUST_PROXY` variable, default `1` as before. Use `2` behind the Proxmox proxy. |
| Nginx overwrote `X-Forwarded-Proto` with `http` | Behind TLS, the session cookie was never marked `Secure` | Nginx now forwards the outer proxy's value when present. Locally it is `http`, as before. |
| `NODE_ENV=production` in `.env` | Also applied to host-mode development | Moved into `docker-compose.yml`. Host-mode runs as development. |
| Snap Docker + `no-new-privileges` | (introduced during hardening) AppArmor on snap Docker blocks **every** `exec` when this flag is set | Made opt-in: `DOCKER_NO_NEW_PRIVILEGES` (default `false`). Enable it on standard Docker Engine hosts. |
| `TZ=Asia/Tbilisi`, `MAX_UPLOAD_SIZE_MB=30`, `FRONTEND_PORT=3210`, secrets | Owner preferences / credentials | **Kept unchanged** in the local `.env`. |
| Proxmox / hardware | — | Nothing in the code depends on Proxmox, host paths, devices or GPUs. No change needed. |

### 2.3 Environment files

- **`.env.proxmox`**: an exact, untouched copy of the original production `.env` (mode `600`, git-ignored). Use it to redeploy on Proxmox (§17).
- **`.env`**: the local configuration, derived from the production file. The changes were the `DATABASE_URL` host and encoding, plus new `FRONTEND_BIND=127.0.0.1`, `TRUST_PROXY=1` and `UPLOAD_DIR=./uploads`; `NODE_ENV` was removed. The secrets are unchanged (see §15).
- **`.env.example`** (new, committed): documents every variable, with placeholder values only.
- `.gitignore` now ignores `.env.*` except `.env.example`, so `.env.proxmox` and any future `.env.local` can't be committed by accident.

---

## 3. Configuration changes

| Setting | Before | After | Behavioural difference |
| --- | --- | --- | --- |
| DB connection in Docker | URL with interpolated password | `PG*` variables | None for valid passwords. Special characters now work. |
| `.env` loading | `dotenv` read `./.env` only (so `backend/.env` in host mode) | `src/config.js` reads `./.env`, then the repo-root `.env`. Already-set variables still win. | Host-mode tools now pick up the same `.env` as Docker. |
| `UPLOAD_DIR` (relative) | Resolved against the shell's working directory | Resolved against `backend/` | Only affects host mode started from another directory |
| `TRUST_PROXY` | fixed `1` | env, default `1` | none by default |
| `FRONTEND_BIND` | fixed `0.0.0.0` | env, default `0.0.0.0` | none by default; local `.env` uses `127.0.0.1` |
| `DOCKER_NO_NEW_PRIVILEGES` | — | env, default `false` | — |
| `PG_POOL_MAX` | pg default 10 | env, default 10 | none |
| DB pool timeouts | none (could wait forever) | connect 10 s, idle 30 s | A dead database now produces errors instead of hanging requests |
| Vite dev server | port 3000, proxy to 4000 (string shorthand) | `VITE_PORT`, `API_PROXY_TARGET` (same defaults), `changeOrigin:false` | Host-mode login and saves now work (§13, bug 8) |
| Docker logging | unbounded json-file | json-file, 10 MB × 3 per container | Disk use capped |

---

## 4. Dependencies installed, removed or updated

**npm packages** (`npm audit fix`, semver-compatible, **lockfiles only**; `package.json` ranges unchanged):

| Package | Before | After | Reason |
| --- | --- | --- | --- |
| `multer` | 2.4.0 | 2.5.0 | DoS advisory GHSA-q7qp-rjg7-q26m |
| `sharp` | 0.35.4 | 0.35.5 | librsvg CVE (GHSA-wq5f-xc86-pv6w) |
| `sanitize-html` | 2.17.7 | 2.18.2 | moderate advisory |
| `body-parser` (transitive) | <1.20.9 | 1.20.9 | DoS advisory GHSA-27r3-jxmh-p828 |
| `qs` (transitive) | ≤6.16.0 | 6.16.2 | DoS advisory GHSA-6pq8-jhm2-2vcw |
| `source-map-js` (transitive) | ≤1.2.1 | 1.2.4 | DoS advisory GHSA-68fv-2mgg-jv7q |
| `vite` (frontend dev) | 6.4.3 | 6.4.6 | GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22, launch-editor advisories |

Result: `npm audit` reports **0 vulnerabilities** in both packages.

**Container OS packages**: `su-exec` was added to the backend image (privilege drop). Both images run `apk upgrade` at build time to pick up Alpine security fixes for the base images (the IDE scanner had flagged critical/high CVEs in `node:22-alpine`).

**Host**: nothing was installed system-wide. `npm ci` populated the git-ignored `backend/node_modules` and `frontend/node_modules`. Playwright and a headless Chromium were installed **only in the session scratch directory** for UI testing and are not part of the project.

---

## 5. Files created

| File | Purpose |
| --- | --- |
| `logic.md` | Technical reference of the original system |
| `updated.md` | This record |
| `.env.example` | Documented configuration template |
| `.gitattributes` | Forces LF endings for `*.sh` so the entrypoint works on Windows checkouts |
| `docker-compose.dev.yml` | Optional overlay that publishes PostgreSQL on `127.0.0.1:${POSTGRES_HOST_PORT:-5432}` for host-mode development |
| `backend/src/config.js` | One place for env loading and parsed settings (port, upload root and size, trust proxy, secret) |
| `backend/docker-entrypoint.sh` | Fixes uploads-volume ownership once, then drops from root to `node` |
| `backend/test/config.test.js` | Unit tests: config parsing, LIKE escaping, error mapping |
| `frontend/src/format.js` | Timezone-safe `formatDate` (plain module, unit-testable) |
| `frontend/security-headers.conf` | CSP and security headers included by Nginx |
| `frontend/test/format.test.js` | Unit tests for date display in a UTC−5 reader time zone |
| `.env.proxmox` *(local, git-ignored)* | Untouched backup of the production `.env` |

## 6. Files modified

| File | Summary |
| --- | --- |
| `docker-compose.yml` | `PG*` connection, healthchecks for backend and frontend, health-gated start order, `init: true`, `NODE_ENV`, `FRONTEND_BIND`, optional `no-new-privileges`, log rotation |
| `backend/Dockerfile` | `NODE_ENV=production`, `apk upgrade`, `su-exec`, npm cache cleaned, entrypoint, `exec node` so Node receives signals |
| `frontend/Dockerfile` | `apk upgrade`, copies `security-headers.conf` |
| `frontend/nginx.conf` | Dynamic upstream resolution, forwarded-proto pass-through, gzip, cache headers, `/healthz`, `server_tokens off`, 120 s API read timeout |
| `backend/src/db/pool.js` | DATE type parser (date-drift fix), `PG*` support, pool `error` handler, timeouts, `waitForDatabase()`, safer `transaction()` |
| `backend/src/db/migrate.js` | Waits for the DB, advisory lock against concurrent runners, a single query for applied migrations, clear failure message and exit code |
| `backend/src/db/create-admin.js` | Uses the shared config loader, waits for the DB |
| `backend/src/server.js` | Config-driven settings, timing-safe login, cookie cleared on logout, password change revokes other sessions, graceful SIGTERM/SIGINT, unhandled-rejection logging |
| `backend/src/middleware.js` | `describeError()`: friendly messages for PostgreSQL errors, trigger (`P0001`) errors become 400, request context in logs |
| `backend/src/utils.js` | `containsPattern()` escapes `% _ \` for `ILIKE` |
| `backend/src/services/reviews.js` | Notes hidden from the public, tag de-duplication by slug, literal search, batched child writes, duplicate keeps the date |
| `backend/src/services/images.js` | Parallel encode, pixel limit on every decode, review-row lock (single cover), shared config |
| `backend/src/services/settings.js` | Shared upload cap, password change and session revocation in one transaction |
| `backend/src/services/categories.js` | Removed now-redundant local `P0001` handling |
| `backend/test/integration.test.js` | Regression tests for bugs 1, 2, 6, 7 and 9, and for session revocation |
| `frontend/src/api.js` | One upload request per file, aggregated progress, clear per-file and 413 messages |
| `frontend/src/components.jsx` | `date()` uses `formatDate`, new `useDebouncedValue` hook |
| `frontend/src/pages/ReviewEditor.jsx` | Rich-text fields are no longer `<label>`s (heading bug), accessible `role="textbox"` editor, partial-upload handling |
| `frontend/src/pages/Admin.jsx` | Debounced review search |
| `frontend/src/styles.css` | `.rich-field` styles reproducing the former label look |
| `frontend/vite.config.js` | Configurable port and proxy target, `changeOrigin:false` |
| `backend/.dockerignore`, `frontend/.dockerignore` | Also exclude `.env.*`, plus `coverage` for the frontend |
| `backend/package-lock.json`, `frontend/package-lock.json` | Security updates (§4) |
| `.gitignore` | `.env.*` ignored except `.env.example` |
| `README.md` | Correct quick start, host-mode workflow, missing API routes, all environment variables, Docker test command |

## 7. Files removed

**None.** No source, data, volume or backup was deleted. A temporary git worktree of the original commit was used to run the new tests against the old code and was removed afterwards.

---

## 8. Architecture and code improvements

Each change is described as **What / Why / Effect / Behaviour change**.

1. **Central configuration (`config.js`).** *What:* one module loads `.env` and exports parsed settings. *Why:* upload root and size logic were duplicated four times, with slightly different path resolution. *Effect:* one definition, unit-tested. *Behaviour:* host mode also reads the root `.env`, and a relative `UPLOAD_DIR` resolves against `backend/`.
2. **Single error-mapping function (`describeError`).** *What:* maps errors to `{status, message}`. *Why:* raw PostgreSQL messages reached users ("duplicate key value violates unique constraint "categories_parent_id_slug_key""), and trigger errors were only translated in one service. *Effect:* consistent, readable 4xx messages; details stay in the server log. *Behaviour:* 409/400 texts changed, status codes unchanged.
3. **Batched child-row persistence.** *What:* one data-modifying CTE deletes the six child tables, followed by multi-row `INSERT`s and set-based existence checks (`= ANY($1)`). *Why:* round trips grew with content size. *Effect:* about 10 statements per save regardless of size. *Behaviour:* none (same transaction semantics).
4. **Accessible rich-text field.** *What:* `RichEditor` renders its own caption (`<span id>`) with `role="textbox" aria-multiline aria-labelledby`. *Why:* the wrapping `<label>` caused bug 4. *Effect:* correct editing, and screen readers still announce the field name. *Behaviour:* clicking into the editor no longer creates headings.
5. **Reusable `useDebouncedValue` hook and `formatDate` module.** Small, tested building blocks instead of inline logic.

No architectural rewrite was done. Routes stay in `server.js`, and the service layout, schema and API paths are unchanged.

---

## 9. Performance optimizations

| Change | Measurement |
| --- | --- |
| Image variants encoded concurrently (`Promise.all`) and output dimensions taken from `toBuffer({resolveWithObject})` | 24 MP JPEG: 826 → 709 ms. 12 MP PNG: 929 → 769 ms. **Byte-identical output.** A "decode once via raw buffer" variant was benchmarked too and rejected: no faster, and it changed the thumbnails. |
| Batched review child writes | Constant ~10 statements per save, previously 6 + one per rating, point and section + 2 per tag + 2 per relation + up to 2 per dish |
| Nginx gzip | Main JS bundle 275,824 → 84,941 bytes on the wire. JSON API responses are compressed too. |
| Cache headers | `/assets/*` (content-hashed): `max-age=31536000, immutable`. `index.html`: `no-cache`, so new deployments are picked up immediately. |
| Debounced admin search | One request per typing pause (300 ms) instead of one per keystroke |
| One upload request per file | Peak API memory is bounded by one image (≤ `MAX_UPLOAD_SIZE_MB`) instead of up to 12 at once. Four 27 MB photos upload in 5.4 s, where the batch previously failed. |
| Graceful shutdown | `docker compose stop backend`: **0.7 s** (previously the full 10 s grace period and then SIGKILL) |

Not changed on purpose: the unused GIN full-text index. Switching search to full-text would change matching behaviour (substring → word), and dropping the index needs a schema migration for a negligible gain at this data size. It is listed in §15.

---

## 10. Security improvements

| Change | Detail |
| --- | --- |
| Private notes no longer public | `getReview` strips `notes` unless the caller is signed in (bug 2) |
| Timing-safe login | When the e-mail is unknown, bcrypt still runs against a constant dummy hash, so response time no longer reveals the admin e-mail |
| Password change revokes other sessions | In the same transaction: `DELETE FROM "session" WHERE sess->>'userId'=$1 AND sid IS DISTINCT FROM <current>` |
| Logout clears the cookie | `clearCookie("connect.sid")` after the session is destroyed |
| Non-root API | The entrypoint `chown`s the uploads volume once, then `su-exec node`. Verified: `node src/server.js` runs as `node`. |
| SPA security headers | CSP (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, …), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `server_tokens off`. Verified: zero CSP violations across the full browser workflow. |
| Decompression-bomb guard on every decode | `limitInputPixels: 100 MP` on the actual resize pipelines, not only the metadata probe |
| No internal details in errors | §8 item 2 |
| Secure cookie behind TLS | `X-Forwarded-Proto` is passed through, and `TRUST_PROXY` is configurable |
| Literal search patterns | `%`, `_` and `\` in user input are escaped for `ILIKE` |
| Dependencies | 0 known vulnerabilities (§4). OS packages are upgraded at image build. |
| Secrets | Not in any trackable file (scanned all 55 files against the real values). `.env.*` is git-ignored. Excluded from Docker build contexts. |
| Optional `no-new-privileges` | Available through `DOCKER_NO_NEW_PRIVILEGES=true` where the Docker package supports it |

Unchanged, by design: the same-origin check still lets requests without an `Origin` header through. Browsers always send `Origin` on cross-site POST/PATCH/DELETE, and `SameSite=Lax` already withholds the cookie there.

---

## 11. Database changes and migrations

- **No schema changes and no new migration files.** The four existing migrations are untouched.
- The migration runner now waits for the database, takes a PostgreSQL advisory lock (safe if two API containers start together), and reports `Migrations up to date (N files, M newly applied)`.
- The `DATE` column `review_date` is now read as `'YYYY-MM-DD'` text (pg type parser). **API contract change:** `review_date` is returned as `"2025-03-10"` instead of `"2025-03-09T20:00:00.000Z"`. The SPA is the only consumer and was adjusted.
- **Data created locally:**
  - the schema (migrations 001–004 applied to the previously empty volume);
  - the administrator from `.env` (`npm run admin`);
  - the demo content (`npm run seed`: 16 categories and 4 sample reviews);
  - a separate **`reviews_test`** database for integration tests.

  All test data written during verification was deleted, including 9 test login sessions. The demo content and the admin remain.

---

## 12. Docker and infrastructure changes

| Aspect | Before | After |
| --- | --- | --- |
| API process user | root | `node` (entrypoint drops privileges; volume ownership migrated once) |
| PID 1 | `sh` (signals not forwarded) | `docker-init` (tini), with Node `exec`'d |
| Health checks | postgres only | postgres, backend (`/api/health`), frontend (`/healthz`) |
| Start order | frontend after backend *started* | frontend after backend *healthy* |
| Backend start when DB is down | exit, then restart loop | waits up to 30 × 2 s |
| Nginx upstream | resolved once at start | resolved per request through `127.0.0.11` (10 s cache) |
| Site exposure | `0.0.0.0:3210` | `${FRONTEND_BIND}` (local `127.0.0.1`) |
| Logs | unbounded | 10 MB × 3 per container |
| Volumes | `review-db-data`, `review-uploads` | **unchanged** (same names, same data) |
| Dev overlay | — | `docker-compose.dev.yml` (PostgreSQL on `127.0.0.1:5432`) |

Not changed on purpose: no explicit compose `name:`. Volume names derive from the directory name (`review-page_…`), and pinning a name could make an existing production checkout in a differently named directory start with empty volumes.

---

## 13. Bugs discovered and resolved

| # | Bug (original code) | Evidence before | Fix | Evidence after |
| --- | --- | --- | --- | --- |
| 1 | **Review date moved back one day on every save** and on duplicate (TZ east of UTC). The public page also showed the previous day to readers west of UTC. | API round-trip: 03-10 → 03-09 → 03-08 → 03-07. New York browser showed "Mar 9". | pg DATE parser returns text; `formatDate` formats calendar days in UTC; duplicate passes the date through | Stable across 3 saves and a duplicate; "Mar 10, 2025" in New York and Tbilisi browsers; unit and integration tests |
| 2 | **Private notes returned to anonymous visitors** | Anonymous `GET /api/reviews/:slug` contained `notes` | Stripped for non-admins | Integration test plus API probe |
| 3 | **Crash loop at start-up** (DB/DNS not ready → backend exits → Nginx exits) | Existing containers looping with `EAI_AGAIN` and `host not found in upstream` | `waitForDatabase`, dynamic Nginx resolution, health-gated order | Backend recreated onto a *new IP* (`.0.3` → `.0.5`) while the same Nginx process kept serving. PostgreSQL restarted under load: API recovered in ~1 s with 0 container restarts. |
| 4 | **Clicking into a rich-text editor made the paragraph an `<h2>`** | Typing "Plain words" produced `<h2>Plain words</h2>` | Field is no longer a `<label>` | Produces plain text; browser test asserts there is no `h2` on the published page |
| 5 | **Several large photos failed to upload together** (one request > Nginx 100 MB) | 4 × 27 MB → HTML 413, editor showed "Upload failed." | One request per file, uploaded files removed from the queue | 4 × 27 MB saved through the editor in 5.4 s |
| 6 | **Tags differing in case or punctuation broke saving** | `["test","Test!"]` → `duplicate key … review_tags_pkey` | De-duplicate by slug | Integration test |
| 7 | **Concurrent uploads could fail** with two covers | 3 parallel uploads → `duplicate key … review_one_cover` | `SELECT … FOR UPDATE` on the review row | Integration test (3 parallel uploads → exactly 1 cover) plus API workflow |
| 8 | **Host-mode dev server: every login/save returned 403** | Vite's string proxy implies `changeOrigin:true` | `changeOrigin:false` | Login, admin API and upload through Vite: 200/200/201 |
| 9 | **`%`/`_` in search acted as wildcards** | `q=%` matched every review | `containsPattern()` escaping | Unit and integration tests |
| 10 | API could crash on an idle-connection error | No `pool.on('error')` | Handler added | Logged `PostgreSQL idle client error …` during the DB restart; process kept running |
| 11 | `docker stop` always waited 10 s and then killed | `sh` as PID 1 | `init: true`, `exec node`, signal handler | Stop in 0.7 s with a clean `SIGTERM received, shutting down` log |

The regression tests for bugs 1, 2, 6, 7 and 9, and for session revocation, were run against the **original code** (temporary worktree of commit `cfff621`). Each one failed there, and each passes now.

---

## 14. Tests performed and results

All results below are from actual runs on 2026-11-23.

| Suite | Before (original) | After |
| --- | --- | --- |
| Backend `npm test` in the container (unit + PostgreSQL integration on `reviews_test`) | 5/5 pass | **9/9 pass** |
| Backend `npm test` on the host (Node 22, Compose DB through the dev overlay) | — | **9/9 pass** |
| Frontend `npm test` | 3/3 pass | **6/6 pass** |
| New regression tests run on the original code | — | **fail on original** (as intended), pass now |
| API workflow (75 checks through Nginx; temporary data removed afterwards) | — | **75/75 pass** |
| Browser workflow (Playwright/Chromium, 21 checks), browser TZ `America/New_York` | 19/20 (date shown a day early) | **21/21 pass** |
| Browser workflow, browser TZ `Asia/Tbilisi` | — | **21/21 pass** |
| `npm audit` backend / frontend | 6 / 2 advisories | **0 / 0** |
| Production build (`vite build`) | OK | OK |

**API workflow coverage:**

- **Auth:** anonymous/session/401, generic message for an unknown user, login, logout.
- **Templates and settings.**
- **Categories:** create, nested, friendly duplicate 409, cross-root move 400, cycle 400, root delete 400, detail with trail, non-empty delete 409.
- **Reviews:** draft create, calculated score, unknown detail keys dropped, script stripped, empty section dropped, tag de-duplication, date, admin vs public notes, draft hidden, publish, validation errors.
- **Search and filters:** literal `%`, restaurant filters, tag filter, invalid filter 400.
- **Images:** 3 concurrent uploads, fake image 400, MIME mismatch 400, one cover, dimensions, thumbnails served, reorder, partial reorder 400, set cover, logo restricted to brands, dish image link, cover promotion after delete.
- **Duplicate and archive, relations** (unknown id 400), **tags admin, stats, media list, settings** (update, validation, restore), **CSRF** 403, unknown route/review 404, invalid id 400, cleanup.

**Browser workflow coverage:**

- **Public pages:** home, root, category, header search, review page.
- **Admin flow:** login form, dashboard, then a new restaurant review in the editor (category, title, summary, date, ratings, calculated mode, rich text, photo). Publish, then reload the editor to check the date, save again and check again.
- **Published page:** public search, then the public page (date, cover image, rich text as a paragraph, calculated 8.8).
- **Admin table:** search, delete through the UI.
- **Settings and logout:** settings page, logout, and the `/admin` → `/login` redirect.
- **Throughout:** **no console errors or CSP violations**.

**Infrastructure checks:**

- Loopback-only bindings (`127.0.0.1:3210`, `127.0.0.1:4000`; 5432 not published).
- Process users (`node`, `nginx`).
- Security, gzip and cache headers.
- Full `docker compose down` / `up --build`: volumes kept, 4 reviews before and after, cold start including build 19 s.
- Login rate limiter returned 429 after repeated test logins, which confirms it works.
- Logs free of unexpected errors.

---

## 15. Remaining limitations and known issues

**Needs your decision or action**

- **Production data is not here.** Only code and configuration were copied from Proxmox. To bring it over, back up **both** volumes there at the same moment and restore them here:

  ```sh
  # on Proxmox
  docker compose exec -T postgres pg_dump -U reviews -Fc reviews > reviews.dump
  docker run --rm -v <project>_review-uploads:/u -v "$PWD":/b alpine tar czf /b/uploads.tgz -C /u .
  # here (stack running; replaces the local demo content)
  sudo docker compose exec -T postgres pg_restore -U reviews -d reviews --clean --if-exists < reviews.dump
  sudo docker run --rm -v review-page_review-uploads:/u -v "$PWD":/b alpine sh -c 'tar xzf /b/uploads.tgz -C /u && chown -R 1000:1000 /u'
  ```

  (`1000` is the `node` user inside the API image.)
- **The local `.env` reuses the production secrets** (database password, session secret, admin password), so the credentials you know still work. If this copy is shared or the machine is less trusted than the server, rotate them:
  - `ADMIN_PASSWORD`: change it, then run `npm run admin`.
  - `SESSION_SECRET`: change it; this signs everyone out.
  - `POSTGRES_PASSWORD`: also run `ALTER USER reviews PASSWORD '…'` inside the database, because the variable only applies when the volume is first created.
- **Docker needs `sudo` here** (snap package, user not in the `docker` group). I did not change group membership: membership in `docker` is root-equivalent, so that's your call (`sudo usermod -aG docker wat`, then log in again).
- **Demo content** from `npm run seed` is live on the local site. Replace or delete it before real use.

**Technical limitations (unchanged on purpose)**

- The GIN full-text index is unused (§9).
- The login rate limiter is in memory: per process, and it resets on restart.
- Single administrator.
- The editor's "Related reviews" picker lists the 100 most recent reviews.
- Category review counts include direct, published reviews only.
- `npm run dev` in `frontend` still binds Vite to `0.0.0.0` (original behaviour), so the dev server is reachable from the LAN while running.
- Uploads are now **per file**: if the 3rd of 4 photos fails, the first two stay attached (previously all-or-nothing). The editor says so and keeps the failed files queued for retry.
- The CSP blocks inline scripts and third-party origins. Future features that need them (analytics, embeds) must extend `frontend/security-headers.conf`.
- Host-mode and Docker can share one database but keep uploads in different places (`backend/uploads` vs the volume).
- Observed on this host only: the snap Docker CLI sometimes printed nothing for `docker ps`/`logs`. Running the same command again, or with `--debug`, showed the output. This is not caused by the project.

---

## 16. Starting, stopping and verifying locally

All commands are run from the project directory: `/home/wat/Rarerly Accessed/review-page`.

```sh
# start (build if needed) — site at http://localhost:3210
sudo docker compose exec backend npm run admin   # create/reset admin from .env
sudo docker compose exec backend npm run seed    # optional demo content

# logs
sudo docker compose logs -f backend frontend

# quick verification
curl -s http://localhost:3210/healthz            # ok
curl -s http://localhost:3210/api/health         # {"ok":true}
curl -sI http://localhost:3210/ | grep -i content-security-policy

# tests
(cd frontend && npm test)
sudo docker compose exec backend sh -c 'TEST_DATABASE_URL="postgres://$PGUSER:$(node -e "process.stdout.write(encodeURIComponent(process.env.PGPASSWORD))")@postgres:5432/reviews_test" npm test'
```

Host-mode development (optional):

```sh
sudo docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres
(cd backend && BACKEND_PORT=4100 npm run dev)                                        # terminal 1
(cd frontend && VITE_PORT=3100 API_PROXY_TARGET=http://localhost:4100 npm run dev)   # terminal 2
# http://localhost:3100 ; afterwards: sudo docker compose up -d postgres  (unpublishes 5432)
```

---

## 17. Important environment variables and configuration requirements

Every variable is documented in `.env.example`. These matter most:

| Variable | Local value | Production (Proxmox) recommendation |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | unchanged from production | — (applied only when the volume is first created) |
| `DATABASE_URL` | `…@localhost:5432/reviews`, password percent-encoded | only needed for host-side tools |
| `FRONTEND_PORT` / `FRONTEND_BIND` | `3210` / `127.0.0.1` | `3210` / `0.0.0.0` (default) so the reverse proxy can connect |
| `TRUST_PROXY` | `1` | **`2`** (TLS proxy + Nginx), so the rate limit and Secure cookies see the real client |
| `DOCKER_NO_NEW_PRIVILEGES` | `false` (snap Docker) | `true` if Proxmox runs a standard Docker Engine package |
| `MAX_UPLOAD_SIZE_MB` | `30` | `30` |
| `SESSION_SECRET` | unchanged (≥ 32 chars, required in production mode) | keep stable |
| `APP_TIMEZONE` | `Asia/Tbilisi` | `Asia/Tbilisi` |

To redeploy these changes on Proxmox:

1. Copy `.env.proxmox` back as `.env`.
2. Add `TRUST_PROXY=2`, plus `DOCKER_NO_NEW_PRIVILEGES=true` if supported.
3. Run `docker compose up -d --build` **from a directory with the same name as before**, so the existing `<dir>_review-db-data` / `<dir>_review-uploads` volumes are reused.

On first start, the API logs `Setting ownership of /app/uploads to user node (one-time migration)`.

---

## 18. Security hardening — OWASP Top 10:2025 (second pass, 2026-11-23)

### 18.1 Method

The running stack was attacked black-box through Nginx (`http://localhost:3210`), exactly as a visitor or attacker would reach it, with a 130-check scanner organised by the OWASP Top 10:2025 categories. Code review covered what black-box testing cannot see, such as which decoders parse an upload, the database privileges, and the process environment.

The same scan ran before and after the fixes:

| | Checks | Passed | Failed |
| --- | --- | --- | --- |
| Before (code as of §1–17) | 124 | 98 | 26 (23 real findings, 3 scanner bugs I corrected) |
| After | 130 (7 new checks for the new defences) | **130** | **0** |

Upload attack payloads tested:

- **Polyglots:** a JPEG with PHP + `<script>` in EXIF, a COM segment and trailing HTML, plus EXIF GPS coordinates; a PNG with PHP/JS in a `tEXt` chunk and HTML after `IEND`.
- **Disguised content:** an SVG with XXE (`file:///etc/passwd`), SSRF (`http://127.0.0.1:4000`) and `onload`/`<script>`; HTML and PHP files sent as `image/jpeg`; a GIF-magic HTML file; GIF and TIFF.
- **Decoder abuse:** a real 144-megapixel decompression bomb (420 KB on disk); truncated and header-only images.
- **Malicious filenames:**
  - path traversal, Unix and Windows (`../../../../tmp/evil.php.png`, `..\..\..\evil.png`);
  - HTML/script injection (`<img src=x onerror=…>.png`);
  - null byte (`shell.php%00.png`) and double extension (`shell.php.png`);
  - encoded CR/LF header injection;
  - right-to-left override (`photo<RLO>gnp.exe`);
  - a 400-character name, the reserved name `CON`, and `.htaccess`;
  - shell metacharacters (`$(touch /tmp/pwned);`id``);
  - terminal escape codes;
  - Georgian UTF-8.
- **Protocol abuse:** 13 files, a wrong field name, an empty upload, truncated and malformed multipart, unauthenticated and cross-origin uploads.

### 18.2 Findings fixed

Severity is for this single-admin, self-hosted site. *Mitigated* means another existing layer (SameSite cookies, random UUIDs, admin-only routes) already limited the impact.

| # | OWASP | Finding (before) | Severity | Fix | Verified by |
| --- | --- | --- | --- | --- | --- |
| S1 | A01 | **Images of draft/archived reviews were public**: `/uploads/...` was a plain static mount. A shared cache could also keep an admin's view of a draft image (`Cache-Control: public`). | Medium (URLs are random UUIDs) | `/uploads` is now an explicit route. It serves only `<review-uuid>/<image-uuid>[-thumb].webp`, checks the review's status (published → public; otherwise admin only with `private, no-store`), and returns 404 for anything else. A plain gate in front of a static mount would have been bypassable with `/<published-id>/../<draft-id>/…` because `send` normalises `..` inside the root; the exact-shape route closes that. | scan, integration test, browser |
| S2 | A01 | **CSRF without `Origin` header**: a request with `Sec-Fetch-Site: cross-site`/`same-site` and no `Origin` was accepted. | Low (SameSite=Lax mitigated) | Fetch Metadata check: browser requests must be `same-origin` (or `none`). Origin/Host check kept. | scan, integration test |
| S3 | A02 | API responses had **no `Cache-Control`**, so session-specific JSON could be stored by browsers or proxies | Medium | `Cache-Control: no-store` on all `/api` responses | scan |
| S4 | A02 | No CSP on API responses; no **sandbox CSP on uploaded files** | Low | API: `default-src 'none'; frame-ancestors 'none'`. Uploads: `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox` (images still display when opened directly; verified in Chromium) | scan, browser |
| S5 | A02 | No HSTS when served over HTTPS through the outer proxy | Low | Nginx sends `Strict-Transport-Security: max-age=15552000` only when `X-Forwarded-Proto` is `https` | scan |
| S6 | A02/A10 | Malformed JSON echoed parser internals (`Unexpected end of JSON input`) | Low | Generic "Request body is not valid JSON." (413 for oversized bodies) | scan |
| S7 | A05/A08 | **Every libvips decoder was reachable from an upload.** `metadata()` ran *before* the format allowlist, so SVG (librsvg), TIFF, GIF, HEIF etc. were parsed even though they were then rejected. This is the attack surface of decoder CVEs such as the librsvg one patched in §4. | Medium (admin-only route) | Magic bytes, declared MIME type and decoder verdict must all agree. `sharp.block()` disables every loader except JPEG/PNG/WebP for the whole process. | unit tests (TIFF no longer decodes) |
| S8 | A10 | **Truncated/corrupt image → 500** | Low | Decoder failures → 400 ("corrupt or incomplete"); pixel-limit → 400 ("dimensions too large") | scan |
| S9 | A10 | **Malformed or truncated multipart → 500** (`Unexpected end of form`, `Malformed part header`, also triggered by control characters in a filename) | Low | Non-Multer parser errors → 400. Upload requests accept files only (`fields: 0`, `parts: 12`, `headerPairs: 20`). | scan |
| S10 | A05 | **Unsanitised original filenames** stored and shown in the admin UI: CR/LF and control characters, terminal escapes, RTL-override disguises (`photo<RLO>gnp.exe` displays as `photoexe.png`), 200-character names | Low (React escaped them; the name was never used on disk) | `safeFileName()`: basename only; control, zero-width and bidi characters removed; NFC; max 120 characters with the extension kept. Files are still stored as `<uuid>.webp`. | scan, unit tests |
| S11 | — | UTF-8 filenames garbled (Georgian `სურათი.png` became mojibake) | Functional | multer `defParamCharset: "utf8"` | scan |
| S12 | A10 | **NUL byte in any text field or the search → 500** (`invalid byte sequence for encoding "UTF8": 0x00`) | Low | `cleanText`/`rich`/settings strip C0/C1 control characters (keeping tab and newline); PostgreSQL 22021/22P05/22003 map to 400 as a backstop | scan, unit tests |
| S13 | A10 | **`offset=1e400` / huge offsets → 500** (`LIMIT/OFFSET` were interpolated into SQL: `OFFSET Infinity`) | Low | Pagination parsed as bounded integers (`offset ≤ 10,000`) and **bound as parameters** | scan |
| S14 | A10 | **20,000 pros/cons → 500** (overflowed PostgreSQL's 65,535 bind parameters) | Low (admin-only) | Hard limits per list: ratings 50, sections 50, points 100, tags 100, related 100, dishes 50 | scan |
| S15 | A07 | Successful sign-ins counted towards the 10-attempt limit (the admin locked themselves out after a few logins); password change was not throttled | Low | Limiters count failures only. The password-change endpoint is also throttled (5 failures / 15 min). JSON error messages. | scan |
| S16 | A09 | **No security logging**: failed logins, CSRF rejections, rate limiting and upload rejections were invisible | Medium | `security-log.js`: one JSON line per event (`login_success`, `login_failed`, `login_rate_limited`, `logout`, `auth_required`, `csrf_rejected`, `upload_rejected`, `password_changed`, `password_change_failed`, …) with time, IP, path and user. JSON encoding prevents log injection. Passwords are never logged, and e-mail is only logged if it looks like an address. | scan (incl. log-injection and no-password checks) |
| S17 | A05 (defence in depth) | **The API connected to PostgreSQL as a superuser** (the image's `POSTGRES_USER`). Any future SQL injection could have run `COPY … TO PROGRAM` (commands in the DB container), read server files, or dropped tables. | High impact / no current injection | New runtime role `APP_DB_USER` (`reviews_app`): `SELECT/INSERT/UPDATE/DELETE` only, no DDL, read-only on `schema_migrations`, `NOSUPERUSER NOCREATEDB NOCREATEROLE`, 50 connections. It is created or updated by `migrate.js` (as owner) on every start, with default privileges so future tables are covered. `start.sh` runs migrations as owner, then the API as the role. The session table moved into migration `005` so the role needs no `CREATE`. | scan: as the role, `CREATE TABLE`, `DROP TABLE`, `COPY TO PROGRAM`, `pg_read_file`, `ALTER ROLE … SUPERUSER`, `CREATE ROLE` and writing `schema_migrations` are all denied (probes run inside `BEGIN…ROLLBACK`); `pg_stat_activity` shows the API connected as `reviews_app` |
| S18 | A02 | The running API process held the **database superuser password and the admin password** in its environment (all of `.env` via `env_file`) | Medium | `start.sh` unsets `POSTGRES_PASSWORD`, `ADMIN_PASSWORD` and `APP_DB_PASSWORD` before `exec node`. Admin scripts run via `docker compose exec` still receive them. | scan (reads `/proc/<pid>/environ` of the API) |

Also hardened, though not failing before: Nginx now accepts large bodies (≤ 100 MB) **only** on the image-upload route and 2 MB elsewhere. Previously anyone could make Nginx buffer 100 MB requests to `/api/login`. The query string parser is now "simple" (no nested `a[b][c]` objects), and template lookups use own properties only (`?type=__proto__`).

One issue I caused and corrected: writing the bidi/zero-width ranges for S10 initially placed **literal invisible Unicode control characters** in `utils.js` and its test (a "Trojan Source" pattern, CVE-2021-42574). They were replaced with `\uXXXX` escapes, and a scan confirms no such characters remain in any source file.

### 18.3 Verified secure, no change needed

| OWASP | What was attacked | Result |
| --- | --- | --- |
| A01 | All 20 admin endpoints without a session; drafts by id, slug and `admin=1&status=DRAFT`; private notes; 11 path-traversal variants (`..`, `%2e%2e`, `..%2f`, double encoding, `\`, `%00`, `..;`); directory listing; staged-deletion dotfolders; mass assignment (`slug`, `review_type`, `id`, timestamps); cross-review image IDOR (cover, reorder); CORS from foreign origins | All blocked |
| A02 | 15 paths for source, config, git and secrets (`/.env`, `/.env.proxmox`, `/.git/config`, `/docker-compose.yml`, …); stack traces; TRACE; `/assets/` listing; `X-Powered-By`; server version | Nothing exposed |
| A03 | `npm audit` on both packages; `npm audit signatures` (npm 10) | 0 vulnerabilities; 121 + 75 packages with verified registry signatures (25 + 40 with provenance attestations) |
| A04 | Cookie flags; `Secure` behind HTTPS; bcrypt cost 12 | Correct |
| A05 | **SQL injection**: 15 query parameters × 11 payloads (quotes, tautologies, `UNION`, stacked `DROP`, `pg_sleep` time-based, casts) + review/category paths + search + login | No 5xx, no SQL errors, no delays, tautology returns nothing, tables intact |
| A05 | **Stored XSS**: 19 payloads in rich text (event handlers, `javascript:`/obfuscated/entity-encoded/whitespace-prefixed URLs, `data:` URLs, `<iframe>`, `<svg>`, `<math>` and namespace tricks, mXSS via comments/`<noscript>`, `<form action>`, `<base>`, `<style>`) and in every plain field | All stripped by the sanitizer; plain text is escaped by React; CSP forbids inline script; no dialog fired in the browser test |
| A05 | Operator/object injection in login, type confusion, prototype pollution via JSON and query string, CRLF in paths | Handled (4xx or no effect) |
| Upload | Polyglot JPEG/PNG | Accepted as images, **re-encoded to clean WebP**: none of `<?php`, `<script`, `<html`, `system(`, `Exif`, `GPS` remain in the stored file. Stored as `<uuid>.webp`, served as `image/webp` + `nosniff` + sandbox CSP |
| Upload | SVG/XXE, HTML, PHP, GIF, TIFF, GIF-magic HTML, MIME mismatch, 144 MP bomb | All rejected with 400; the bomb is refused instantly without decoding |
| Upload | Every malicious filename | Stored as a UUID; nothing written outside the uploads volume (checked inside the container: no `evil*`, no `.php`, no `/tmp/pwned`) |
| A07 | Session fixation (attacker-chosen cookie); logout invalidation; weak new password; user enumeration by timing (median of known vs unknown e-mail); brute force with a spoofed `X-Forwarded-For` | Fixation replaced; logout server-side; timing equal; throttled to 429 despite spoofed IPs |
| A08 | Tampered cookie signature; forged unsigned session id | Rejected |

### 18.4 Files

- **Created:**
  - `backend/src/security-log.js`
  - `backend/start.sh`
  - `backend/src/db/migrations/005_session_table.sql`
  - `backend/test/security.test.js`
- **Modified:**
  - `backend/src/server.js` (uploads route, CSP/no-store, limiters, multipart handling, security events, query parser)
  - `backend/src/middleware.js` (Fetch Metadata CSRF, error mapping, auth logging)
  - `backend/src/utils.js` (`stripControlChars`, `safeFileName`)
  - `backend/src/services/images.js` (magic bytes, `sharp.block`, decoder errors → 400)
  - `backend/src/services/reviews.js` (bound pagination, list limits, own-property template check)
  - `backend/src/services/settings.js` (control characters, revoked-session count)
  - `backend/src/db/migrate.js` (runtime role)
  - `backend/Dockerfile` (`start.sh`)
  - `backend/test/integration.test.js` (upload visibility, traversal, Fetch Metadata)
  - `frontend/nginx.conf` (HSTS map, body limits)
  - `frontend/security-headers.conf` (HSTS)
  - `.env.example` and `README.md` (new variables, Security section)
- **Local `.env`:** added `APP_DB_USER=reviews_app` and a random 40-character `APP_DB_PASSWORD`.
- **Database:** migration 005 applied (no-op for the existing session table); role `reviews_app` created. No data changed.

### 18.5 Test results after the security pass

| Suite | Result |
| --- | --- |
| Security scan (130 checks, OWASP Top 10:2025 + uploader) | **130/130** (baseline 98/124) |
| Backend unit + integration (container) | **13/13** (4 new security unit tests; integration extended) |
| Frontend unit | 6/6 |
| API workflow regression | 75/75 |
| Browser workflow (New York and Tbilisi time zones) | 21/21 each, no console errors or CSP violations |
| Browser: draft image visible to admin in the editor, opens directly despite the sandbox CSP, 404 when logged out | 3/3 |
| Four 27 MB photos through the editor | saved in 5.5 s |
| `npm audit` / `npm audit signatures` | 0 vulnerabilities / all signatures verified |

### 18.6 Residual risks and recommendations

- **Single-factor admin login.** There is no MFA. In production, consider restricting `/admin` and `/api/login` at the Proxmox reverse proxy (VPN, IP allowlist or proxy authentication), or adding TOTP as a feature.
- **Rate limits are in memory and per IP.** They reset when the API restarts. There is no per-account lockout, which would let an attacker lock the admin out. With `TRUST_PROXY` wrong in production, every visitor shares one IP, so **set `TRUST_PROXY=2` behind the Proxmox proxy**.
- **Alerting.** Security events are logged (rotated 3 × 10 MB) but nothing pages you. Ship `docker compose logs backend | grep '"type":"security"'` to your log system, or alert on `login_rate_limited`.
- **Caching after unpublishing.** Images of a review viewed while published can remain in browsers' caches for up to 7 days after it is unpublished.
- **bcryptjs input length.** bcryptjs uses only the first 72 bytes of a password. Longer passphrases are still accepted but gain nothing beyond that.
- **`style-src 'unsafe-inline'`.** It is needed by the rich-text editor. `script-src` stays strict.
- **Base images** are pinned by tag (`node:22-alpine`, `nginx:1.27-alpine`, `postgres:16-alpine`), not digest. Rebuild regularly (`docker compose build --pull`) to get patched layers.
- **Production rollout:** add `APP_DB_USER`/`APP_DB_PASSWORD` to the Proxmox `.env`. On first start, migration 005 and the role are created automatically and existing data is untouched. If `APP_DB_USER` is left empty, the API keeps running as the owner.
