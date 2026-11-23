import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool, waitForDatabase } from "./pool.js";

const folder = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "migrations",
);
// Arbitrary constant key; serializes concurrent runners (e.g. two containers starting).
const LOCK_KEY = 7_315_420_001;

/**
 * Least privilege: when APP_DB_USER / APP_DB_PASSWORD are set, (re)create a login role that
 * can only read and write rows. The API server connects with it (see backend/Dockerfile),
 * while migrations and admin scripts keep using the owner. Even a future SQL injection
 * could then not create or drop tables, read server files, or run programs (COPY … PROGRAM).
 * Runs as the owner after every migration, so new tables are covered automatically.
 */
async function ensureAppRole(client) {
  const role = process.env.APP_DB_USER,
    password = process.env.APP_DB_PASSWORD;
  if (!role) return;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role))
    throw new Error("APP_DB_USER must be a lower-case PostgreSQL identifier.");
  if (!password || password.length < 16)
    throw new Error("APP_DB_PASSWORD must be set (at least 16 characters).");
  const { rows } = await client.query(
    "SELECT current_user AS owner, current_database() AS db",
  );
  const { owner, db } = rows[0];
  if (role === owner) return;
  // Utility statements cannot take bind parameters; format() quotes identifiers (%I) and
  // literals (%L) server-side, so the password needs no client-side escaping.
  const run = async (template, ...values) => {
    const params = [template, ...values];
    const { rows: built } = await client.query(
      `SELECT format(${params.map((_, i) => `$${i + 1}::text`).join(", ")}) AS sql`,
      params,
    );
    await client.query(built[0].sql);
  };
  const exists = await client.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [
    role,
  ]);
  if (!exists.rowCount) await run("CREATE ROLE %I LOGIN", role);
  await run(
    "ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 50 PASSWORD %L",
    role,
    password,
  );
  await run("GRANT CONNECT ON DATABASE %I TO %I", db, role);
  await run("GRANT USAGE ON SCHEMA public TO %I", role);
  await run(
    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I",
    role,
  );
  await run("REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM %I", role);
  await run(
    "ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I",
    owner,
    role,
  );
  console.log(`Runtime database role "${role}" ready (data access only).`);
}

try {
  await waitForDatabase();
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const applied = new Set(
      (await client.query("SELECT name FROM schema_migrations")).rows.map(
        (row) => row.name,
      ),
    );
    const files = (await fs.readdir(folder))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    let newlyApplied = 0;
    for (const name of files) {
      if (applied.has(name)) continue;
      try {
        await client.query("BEGIN");
        await client.query(await fs.readFile(path.join(folder, name), "utf8"));
        await client.query("INSERT INTO schema_migrations(name) VALUES($1)", [
          name,
        ]);
        await client.query("COMMIT");
        newlyApplied++;
        console.log("Applied", name);
      } catch (error) {
        await client.query("ROLLBACK");
        throw Object.assign(error, { migration: name });
      }
    }
    console.log(
      `Migrations up to date (${files.length} files, ${newlyApplied} newly applied).`,
    );
    await ensureAppRole(client);
  } finally {
    await client
      .query("SELECT pg_advisory_unlock($1)", [LOCK_KEY])
      .catch(() => {});
    client.release();
  }
} catch (error) {
  console.error(
    `Migration failed${error.migration ? ` in ${error.migration}` : ""}:`,
    error.message,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
