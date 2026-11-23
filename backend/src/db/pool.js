import "../config.js";
import pg from "pg";

// PostgreSQL DATE (OID 1082) holds a calendar day. By default node-postgres turns it into a
// JS Date at *local* midnight, which serializes to the previous day in UTC whenever the
// server's TZ is east of UTC (e.g. Asia/Tbilisi) — every save then shifted review_date back
// by one day. Keep it as the plain 'YYYY-MM-DD' string instead.
pg.types.setTypeParser(1082, (value) => value);

function connectionOptions() {
  if (process.env.DATABASE_URL)
    return { connectionString: process.env.DATABASE_URL };
  // Docker Compose passes discrete PG* variables, which node-postgres reads natively and
  // which, unlike a URL, need no escaping of special characters in the password.
  if (process.env.PGHOST) return {};
  return {
    connectionString: "postgres://reviews:reviews@localhost:5432/reviews",
  };
}

export const pool = new pg.Pool({
  ...connectionOptions(),
  max: Number(process.env.PG_POOL_MAX) || 10,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  application_name: "fieldnotes-api",
});

// Without a listener, an error on an idle client (e.g. PostgreSQL restarting) is emitted as
// an unhandled 'error' event and crashes the process. The pool discards the broken client.
pool.on("error", (error) =>
  console.error("PostgreSQL idle client error:", error.message),
);

/** Retry until PostgreSQL accepts connections (used at start-up instead of crash-looping). */
export async function waitForDatabase({ attempts = 30, delayMs = 2000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query("SELECT 1");
      return;
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.warn(
        `Database not reachable (${error.code || error.message}); retry ${attempt}/${attempts - 1} in ${delayMs / 1000}s`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function transaction(fn) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    // If ROLLBACK itself fails the connection is unusable; destroy it instead of
    // returning it to the pool, and still surface the original error.
    await client.query("ROLLBACK").catch((rollbackError) => {
      broken = rollbackError;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}
