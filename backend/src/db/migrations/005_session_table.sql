-- Session store table (connect-pg-simple schema). Previously created lazily by the API at
-- runtime; creating it here lets the API run as a role without CREATE privileges.
CREATE TABLE IF NOT EXISTS "session" (
  "sid" varchar NOT NULL COLLATE "default" PRIMARY KEY,
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
