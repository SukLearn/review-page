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
    const { saveReview, getReview, deleteReview } =
      await import("../src/services/reviews.js");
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
      tags: ["test"],
    });
    assert.equal((await getReview(draft.id, true)).overall_score, "8.0");
    assert.deepEqual(
      (await getReview(draft.id, true)).sections.map((section) => section.key),
      ["overview"],
    );
    await assert.rejects(getReview(draft.id, false), /not found/i);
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
    assert.equal((await getReview(published.slug, false)).status, "PUBLISHED");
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
