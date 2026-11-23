#!/bin/sh
set -e
# Runs as root only long enough to make the uploads volume writable for the unprivileged
# "node" user (volumes created by earlier image versions are owned by root), then drops
# privileges for the actual command.
if [ "$(id -u)" = "0" ]; then
  dir="${UPLOAD_DIR:-/app/uploads}"
  mkdir -p "$dir"
  if [ "$(stat -c %u "$dir")" != "$(id -u node)" ]; then
    echo "Setting ownership of $dir to user node (one-time migration)"
    chown -R node:node "$dir"
  fi
  exec su-exec node "$@"
fi
exec "$@"
