import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import bcrypt from "bcryptjs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const testUrl = process.env.TEST_DATABASE_URL;
const here = path.dirname(fileURLToPath(import.meta.url));
const cwd = path.join(here, "..");
async function port() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const p = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return p;
}
test(
  "database, review workflow, image validation, and authentication",
  {
    skip:
      !testUrl &&
      "Set TEST_DATABASE_URL to a separate database ending in _test.",
  },
  async () => {
    const database = new URL(testUrl);
    assert.ok(
      database.pathname.endsWith("_test"),
      "TEST_DATABASE_URL must target a database ending in _test.",
    );
    process.env.DATABASE_URL = testUrl;
    const migration = spawn(process.execPath, ["src/db/migrate.js"], {
      cwd,
      env: { ...process.env, DATABASE_URL: testUrl },
    });
    let migrationError = "";
    migration.stderr.on("data", (chunk) => (migrationError += chunk));
    const migrationCode = await new Promise((resolve) =>
      migration.on("exit", resolve),
    );
    assert.equal(migrationCode, 0, migrationError);
    const { pool } = await import("../src/db/pool.js");
    const { createCategory, updateCategory, deleteCategory } =
      await import("../src/services/categories.js");
    const {
      saveReview,
      getReview,
      deleteReview,
      duplicateReview,
      listReviews,
    } = await import("../src/services/reviews.js");
    const sharp = (await import("sharp")).default;
    const { storeImages } = await import("../src/services/images.js");
    const suffix = Date.now().toString(36);
    const product = (
      await pool.query(
        "SELECT id FROM categories WHERE root_type='PRODUCT' AND is_root=true",
      )
    ).rows[0].id;
    const food = (
      await pool.query(
        "SELECT id FROM categories WHERE root_type='FOOD' AND is_root=true",
      )
    ).rows[0].id;
    const parent = await createCategory({
      parentId: product,
      name: `Test ${suffix}`,
    });
    const nested = await createCategory({
      parentId: parent.id,
      name: "Nested",
    });
    assert.equal(nested.parent_id, parent.id);
    await assert.rejects(
      pool.query("DELETE FROM categories WHERE id=$1", [product]),
      /Root categories cannot be deleted/i,
    );
    await assert.rejects(
      updateCategory(nested.id, { parentId: food }),
      /root/i,
    );
    await assert.rejects(
      updateCategory(parent.id, { parentId: nested.id }),
      /circular/i,
    );
    const draft = await saveReview({
      title: `Test review ${suffix}`,
      categoryId: parent.id,
      summary: "A real integration fixture.",
      ratings: [
        { key: "performance", score: 8.5 },
        { key: "value", score: 7.5 },
      ],
      overallMode: "CALCULATED",
      status: "DRAFT",
      points: [{ type: "PRO", text: "Works" }],
      sections: [
        { key: "overview", content: "<p>Overview</p>" },
        { key: "performance", content: "<p><br></p>" },
      ],
      tags: ["test", "Test!"],
      reviewDate: "2025-03-10",
      notes: "private note",
    });
    assert.equal((await getReview(draft.id, true)).overall_score, "8.0");
    assert.deepEqual(
      (await getReview(draft.id, true)).sections.map((section) => section.key),
      ["overview"],
    );
    await assert.rejects(getReview(draft.id, false), /not found/i);
    // Regression: DATE values used to come back as local-midnight Date objects and each
    // save shifted review_date one day earlier when TZ was east of UTC.
    const stored = await getReview(draft.id, true);
    assert.equal(stored.review_date, "2025-03-10");
    await saveReview(
      {
        title: stored.title,
        categoryId: stored.category_id,
        summary: stored.summary,
        reviewDate: stored.review_date,
        tags: stored.tags.map((tag) => tag.name),
        notes: stored.notes,
      },
      draft.id,
    );
    assert.equal((await getReview(draft.id, true)).review_date, "2025-03-10");
    // Tags that share a slug are one tag (used to fail with a primary-key violation).
    assert.deepEqual(
      (await getReview(draft.id, true)).tags.map((tag) => tag.name),
      ["test"],
    );
    const copy = await duplicateReview(draft.id);
    assert.equal((await getReview(copy.id, true)).review_date, "2025-03-10");
    await deleteReview(copy.id);
    await assert.rejects(
      saveReview({
        title: "Bad rating",
        categoryId: parent.id,
        ratings: [{ key: "performance", score: 10.1 }],
      }),
      /between 0 and 10/i,
    );
    await assert.rejects(
      storeImages(draft.id, [
        {
          buffer: Buffer.from("not an image"),
          mimetype: "image/jpeg",
          originalname: "bad.jpg",
        },
      ]),
      /genuine/i,
    );
    const published = await saveReview(
      {
        title: `Test review ${suffix}`,
        categoryId: parent.id,
        summary: "A published fixture.",
        ratings: [{ key: "performance", score: 9 }],
        overallMode: "CALCULATED",
        status: "PUBLISHED",
      },
      draft.id,
    );
    const publicView = await getReview(published.slug, false);
    assert.equal(publicView.status, "PUBLISHED");
    // Private notes are only for the administrator.
    assert.equal("notes" in publicView, false);
    assert.equal((await getReview(published.id, true)).notes, "");
    // A lone "%" is a literal character, not a match-everything wildcard.
    assert.ok(
      !(await listReviews({ q: "%" })).some((row) => row.id === draft.id),
    );
    assert.ok(
      (await listReviews({ q: `review ${suffix}` })).some(
        (row) => row.id === draft.id,
      ),
    );
    // Concurrent uploads to one review must produce exactly one cover image.
    const png = await sharp({
      create: { width: 64, height: 48, channels: 3, background: "#c84" },
    })
      .png()
      .toBuffer();
    const file = { buffer: png, mimetype: "image/png", originalname: "t.png" };
    await Promise.all([
      storeImages(draft.id, [file]),
      storeImages(draft.id, [file]),
      storeImages(draft.id, [file]),
    ]);
    const { rows: covers } = await pool.query(
      "SELECT count(*)::int AS images, count(*) FILTER (WHERE is_cover)::int AS covers FROM review_images WHERE review_id=$1",
      [draft.id],
    );
    assert.deepEqual(covers[0], { images: 3, covers: 1 });
    await assert.rejects(
      pool.query(
        "INSERT INTO review_ratings(review_id,rating_key,rating_label,score) VALUES($1,$2,$3,$4)",
        [draft.id, "bad", "Bad", 11],
      ),
      /check constraint/i,
    );
    const email = `test-${suffix}@example.com`,
      password = "test-password-12345";
    await pool.query("INSERT INTO users(email,password_hash) VALUES($1,$2)", [
      email,
      await bcrypt.hash(password, 10),
    ]);
    const listenPort = await port(),
      server = spawn(process.execPath, ["src/server.js"], {
        cwd,
        env: {
          ...process.env,
          DATABASE_URL: testUrl,
          BACKEND_PORT: String(listenPort),
          SESSION_SECRET: "test-secret-with-at-least-thirty-two-characters",
          NODE_ENV: "test",
        },
      });
    let output = "";
    server.stderr.on("data", (chunk) => (output += chunk));
    let originalSettings;
    try {
      let ready = false;
      for (let i = 0; i < 50; i++) {
        try {
          const r = await fetch(`http://127.0.0.1:${listenPort}/api/health`);
          if (r.ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(ready, output);
      const settingsResponse = await fetch(
        `http://127.0.0.1:${listenPort}/api/settings`,
      );
      assert.equal(settingsResponse.status, 200);
      originalSettings = await settingsResponse.json();
      const denied = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/stats`,
      );
      assert.equal(denied.status, 401);
      const login = await fetch(`http://127.0.0.1:${listenPort}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);
      const allowed = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/stats`,
        { headers: { Cookie: cookie } },
      );
      assert.equal(allowed.status, 200);
      // Uploaded images follow the review's visibility: public once published, otherwise
      // only for the signed-in administrator and never stored by shared caches.
      const { rows: imageRows } = await pool.query(
        "SELECT filename FROM review_images WHERE review_id=$1 LIMIT 1",
        [draft.id],
      );
      const imageUrl = `http://127.0.0.1:${listenPort}/uploads/reviews/${draft.id}/${imageRows[0].filename}`;
      assert.equal((await fetch(imageUrl)).status, 200);
      await pool.query("UPDATE reviews SET status='DRAFT' WHERE id=$1", [
        draft.id,
      ]);
      assert.equal((await fetch(imageUrl)).status, 404);
      const adminImage = await fetch(imageUrl, { headers: { Cookie: cookie } });
      assert.equal(adminImage.status, 200);
      assert.match(adminImage.headers.get("cache-control"), /no-store/);
      assert.match(
        adminImage.headers.get("content-security-policy"),
        /sandbox/,
      );
      // A plain static mount would normalise "../" and serve the draft through any id.
      const viaTraversal = await fetch(
        `http://127.0.0.1:${listenPort}/uploads/reviews/${parent.id}/..%2f${draft.id}/${imageRows[0].filename}`,
      );
      assert.equal(viaTraversal.status, 404);
      // Fetch Metadata: a cross-site browser request is refused even without Origin.
      const crossSite = await fetch(`http://127.0.0.1:${listenPort}/api/tags`, {
        method: "POST",
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ name: "csrf" }),
      });
      assert.equal(crossSite.status, 403);
      const deniedSettings = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/settings`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      assert.equal(deniedSettings.status, 401);
      const changedSettings = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/settings`,
        {
          method: "PATCH",
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({
            ...originalSettings,
            siteName: "Test Journal",
          }),
        },
      );
      assert.equal(changedSettings.status, 200);
      assert.equal((await changedSettings.json()).siteName, "Test Journal");
      const badPassword = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/password`,
        {
          method: "PATCH",
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({
            currentPassword: "wrong",
            newPassword: "another-long-password",
          }),
        },
      );
      assert.equal(badPassword.status, 400);
      // Changing the password signs out every other session of that user.
      const second = await fetch(`http://127.0.0.1:${listenPort}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const otherCookie = second.headers.get("set-cookie")?.split(";")[0];
      const changed = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/password`,
        {
          method: "PATCH",
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({
            currentPassword: password,
            newPassword: "another-long-password",
          }),
        },
      );
      assert.equal(changed.status, 200);
      const stillSignedIn = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/stats`,
        { headers: { Cookie: cookie } },
      );
      assert.equal(stillSignedIn.status, 200);
      const revoked = await fetch(
        `http://127.0.0.1:${listenPort}/api/admin/stats`,
        { headers: { Cookie: otherCookie } },
      );
      assert.equal(revoked.status, 401);
    } finally {
      server.kill();
      if (originalSettings) {
        await pool.query("UPDATE site_settings SET site_name=$1 WHERE id=1", [
          originalSettings.siteName,
        ]);
      }
      await deleteReview(draft.id);
      await deleteCategory(nested.id);
      await deleteCategory(parent.id);
      await pool.query("DELETE FROM users WHERE email=$1", [email]);
      await pool.end();
    }
  },
);
