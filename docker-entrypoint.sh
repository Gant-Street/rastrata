#!/bin/sh
set -eu

DATA_DIR="${RASTRATA_DATA_DIR:-/data}"

# When started as root (common on PaaS volumes like Railway or fresh VPS mounts),
# ensure the persistent SQLite data directory is private to the rastrata user and
# immediately drop privileges via exec so rastrata-service runs as PID 1 and
# receives SIGTERM directly for clean SQLite WAL flushing and shutdown backups.
if [ "$(id -u)" -eq 0 ]; then
  mkdir -p "$DATA_DIR"
  chown -R rastrata:rastrata "$DATA_DIR"
  chmod 700 "$DATA_DIR"
  exec gosu rastrata "$@"
fi

exec "$@"
