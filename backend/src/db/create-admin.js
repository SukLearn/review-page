import bcrypt from "bcryptjs";
import { pool, waitForDatabase } from "./pool.js";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase(),
  password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 12) {
  console.error(
    "Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) in .env.",
  );
  process.exit(1);
}
try {
  await waitForDatabase({ attempts: 5 });
  const hash = await bcrypt.hash(password, 12);
  await pool.query(
    "INSERT INTO users(email,password_hash) VALUES($1,$2) ON CONFLICT(email) DO UPDATE SET password_hash=EXCLUDED.password_hash",
    [email, hash],
  );
  console.log(`Administrator ready: ${email}`);
} finally {
  await pool.end();
}
