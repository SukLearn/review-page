#!/bin/sh
# Container start-up: apply migrations as the database owner, then run the API with the
# least-privilege runtime role (when APP_DB_USER is set) and without secrets it never
# needs, so they cannot leak from the running server process.
set -e
node src/db/migrate.js
if [ -n "$APP_DB_USER" ]; then
  export PGUSER="$APP_DB_USER" PGPASSWORD="$APP_DB_PASSWORD"
fi
unset POSTGRES_PASSWORD ADMIN_PASSWORD APP_DB_PASSWORD
exec node src/server.js
