#!/bin/sh
# =============================================================================
# Smart Indoor Farm — Migrate TimescaleDB from DigitalOcean Droplet to Pi 5
# Usage: ./scripts/migrate-droplet-to-pi.sh [user@droplet-ip] [remote-repo-dir]
# =============================================================================
set -eu

DROPLET_SSH="${1:-root@139.59.100.44}"
DROPLET_DIR="${2:-~/IoT-Smart-Indoor-Farm}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
DUMP_FILE="migration_${TIMESTAMP}.dump"

if [ ! -f ".env" ]; then
  echo "[MIGRATE] ERROR: .env not found in current directory. Copy .env.example to .env first." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

POSTGRES_USER="${POSTGRES_USER:-farm}"
POSTGRES_DB="${POSTGRES_DB:-smartfarm}"

echo "[MIGRATE] 1/5 Dumping TimescaleDB (${POSTGRES_DB}) from ${DROPLET_SSH}..."
ssh "$DROPLET_SSH" "cd ${DROPLET_DIR} && docker compose exec -T timescaledb pg_dump -Fc -U ${POSTGRES_USER} -d ${POSTGRES_DB}" > "$DUMP_FILE"

if [ ! -s "$DUMP_FILE" ]; then
  echo "[MIGRATE] ERROR: Dump file ${DUMP_FILE} is empty; aborting before touching local DB." >&2
  rm -f "$DUMP_FILE"
  exit 1
fi
echo "[MIGRATE] Dump verified: $(ls -lh "$DUMP_FILE" | awk '{print $5}')"

echo "[MIGRATE] 2/5 Stopping local backend and ensuring timescaledb is healthy..."
docker compose stop backend
docker compose up -d timescaledb

echo "[MIGRATE] 3/5 Recreating target database and entering timescaledb_pre_restore()..."
docker compose exec -T timescaledb psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${POSTGRES_DB}' AND pid <> pg_backend_pid();" \
  -c "DROP DATABASE IF EXISTS \"${POSTGRES_DB}\";" \
  -c "CREATE DATABASE \"${POSTGRES_DB}\" OWNER \"${POSTGRES_USER}\";"

docker compose exec -T timescaledb psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
  -c "CREATE EXTENSION IF NOT EXISTS timescaledb;" \
  -c "SELECT timescaledb_pre_restore();"

echo "[MIGRATE] 4/5 Restoring dump into ${POSTGRES_DB}..."
docker compose exec -T timescaledb pg_restore --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$DUMP_FILE"

echo "[MIGRATE] 5/5 Running timescaledb_post_restore() and refreshing continuous aggregates..."
docker compose exec -T timescaledb psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
  -c "SELECT timescaledb_post_restore();" \
  -c "CALL refresh_continuous_aggregate('telemetry_15min', NULL, NULL);" \
  -c "CALL refresh_continuous_aggregate('telemetry_hourly', NULL, NULL);" \
  -c "SELECT (SELECT count(*) FROM batches) AS batches, (SELECT count(*) FROM sensor_telemetry) AS telemetry_rows, (SELECT count(*) FROM actuator_events) AS actuator_rows, (SELECT count(*) FROM telemetry_hourly) AS hourly_rows;"

docker compose start backend
echo "[MIGRATE] Migration complete! Dump kept at ${DUMP_FILE} (git-ignored)."
