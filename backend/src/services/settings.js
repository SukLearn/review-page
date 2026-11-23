import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { pool, transaction } from "../db/pool.js";
import { assert, httpError, stripControlChars } from "../utils.js";

const fields = {
  siteName: ["site_name", 80, "Site name"],
  siteTagline: ["site_tagline", 180, "Site tagline"],
  heroEyebrow: ["hero_eyebrow", 80, "Hero eyebrow"],
  heroLead: ["hero_lead", 160, "Hero heading"],
  heroHighlight: ["hero_highlight", 160, "Highlighted heading"],
  heroDescription: ["hero_description", 500, "Hero description"],
};

const publicColumns = Object.entries(fields)
  .map(([key, [column]]) => `${column} AS "${key}"`)
  .join(", ");

export async function getSettings() {
  const { rows } = await pool.query(
    `SELECT ${publicColumns}, updated_at FROM site_settings WHERE id=1`,
  );
  return {
    ...rows[0],
    maxUploadSizeMb: config.maxUploadSizeMb,
  };
}

export async function updateSettings(input) {
  const values = Object.entries(fields).map(([key, [, max, label]]) => {
    assert(typeof input[key] === "string", `${label} is required.`);
    const value = stripControlChars(input[key]).trim();
    assert(value, `${label} is required.`);
    assert(value.length <= max, `${label} must be ${max} characters or fewer.`);
    return value;
  });
  const assignments = Object.values(fields)
    .map(([column], index) => `${column}=$${index + 1}`)
    .join(", ");
  await pool.query(
    `UPDATE site_settings SET ${assignments}, updated_at=now() WHERE id=1`,
    values,
  );
  return getSettings();
}

/**
 * Changes the administrator password and signs out every other session of that user
 * (e.g. a forgotten browser elsewhere). `keepSessionId` is the caller's own session.
 */
export async function changePassword(
  userId,
  currentPassword,
  newPassword,
  keepSessionId = null,
) {
  assert(
    typeof currentPassword === "string" && currentPassword,
    "Enter your current password.",
  );
  assert(
    typeof newPassword === "string" && newPassword.length >= 12,
    "New password must contain at least 12 characters.",
  );
  assert(
    newPassword.length <= 128,
    "New password must be 128 characters or fewer.",
  );
  assert(newPassword !== currentPassword, "Choose a different new password.");
  const user = (
    await pool.query("SELECT password_hash FROM users WHERE id=$1", [userId])
  ).rows[0];
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash)))
    throw httpError(400, "Current password is incorrect.");
  const hash = await bcrypt.hash(newPassword, 12);
  return transaction(async (client) => {
    await client.query("UPDATE users SET password_hash=$1 WHERE id=$2", [
      hash,
      userId,
    ]);
    // "session" is the connect-pg-simple store table (created on first start-up).
    const { rowCount } = await client.query(
      `DELETE FROM "session" WHERE sess->>'userId'=$1 AND sid IS DISTINCT FROM $2`,
      [userId, keepSessionId],
    );
    return rowCount; // other sessions signed out
  });
}
