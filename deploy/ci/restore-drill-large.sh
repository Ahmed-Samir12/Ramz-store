#!/usr/bin/env bash
# Backup and restore drill on a realistic amount of fake data (T8.2, ADR-053): measures how long the hourly backup and
# a full restore take at 300,000 tickets, with the real backup image and scripts. Everything runs in throw-away
# containers on a private network and is removed at the end.
#   deploy/ci/restore-drill-large.sh <migrate image>        (for example ramz-migrate:ci)
# Needs docker and openssl. Takes a few minutes; it is not part of every CI run.
set -euo pipefail
MIGRATE_IMAGE=${1:?migrate image}
export MSYS_NO_PATHCONV=1
HERE=$(cd "$(dirname "$0")/.." && pwd)
command -v cygpath >/dev/null && HERE=$(cygpath -m "$HERE") # Windows: a path docker understands
P=ramzdrill$$
NET=$P-net
PG_IMAGE=postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
S3_IMAGE=rclone/rclone:1.76.0@sha256:7cbeec24a44f206067597c0368be4de90ae19a64d5113c7d1938bd737a81e466
secret() { openssl rand -hex 24; }
SU_PW=$(secret) OWNER_PW=$(secret) BACKUP_PW=$(secret) S3_KEY=$(secret) S3_SECRET=$(secret)

cleanup() {
  docker rm -f "$P-pg" "$P-s3" >/dev/null 2>&1 || true
  docker volume rm "$P-backups" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT
say() { printf '\n== %s\n' "$*"; }
psql_su() { docker exec -i "$P-pg" psql -X -v ON_ERROR_STOP=1 -q -U postgres "$@"; }

say "scratch Postgres 17 (same image and memory limit as production) and a local S3 server"
docker network create "$NET" >/dev/null
docker run -d --name "$P-pg" --network "$NET" --network-alias postgres --memory 1g --shm-size 256m \
  -e POSTGRES_PASSWORD="$SU_PW" "$PG_IMAGE" -c shared_buffers=256MB >/dev/null
docker run -d --name "$P-s3" --network "$NET" --network-alias s3 --entrypoint sh "$S3_IMAGE" \
  -c "mkdir -p /data/drill && exec rclone serve s3 --addr :8080 --auth-key $S3_KEY,$S3_SECRET /data" >/dev/null
until docker exec "$P-pg" pg_isready -q -U postgres; do sleep 1; done
sleep 2
psql_su <<SQL
CREATE ROLE ramz_owner LOGIN PASSWORD '$OWNER_PW';
CREATE ROLE ramz_backup LOGIN PASSWORD '$BACKUP_PW';
GRANT pg_read_all_data TO ramz_backup;
CREATE DATABASE ramz OWNER ramz_owner;
SQL

say "migrations, then the fake data"
docker run --rm --network "$NET" -e DATABASE_URL="postgres://ramz_owner:$OWNER_PW@postgres:5432/ramz" \
  "$MIGRATE_IMAGE" >/dev/null
t0=$(date +%s)
psql_su -d ramz <"$HERE/ci/realistic-dataset.sql"
echo "  data generated in $(($(date +%s) - t0)) s"

say "build the backup image"
docker build -q -t ramz-backup:local "$HERE/backup" >/dev/null
KEY=$(docker run --rm --entrypoint age-keygen ramz-backup:local 2>/dev/null)
PUB=$(grep -o 'age1[0-9a-z]*' <<<"$KEY" | head -1)
ENV=(-e PGHOST=postgres -e PGDATABASE=ramz -e PGUSER=ramz_backup -e PGPASSWORD="$BACKUP_PW"
  -e BACKUP_AGE_RECIPIENT="$PUB" -e BACKUP_BUCKET=drill -e RCLONE_CONFIG_OFFSITE_TYPE=s3
  -e RCLONE_CONFIG_OFFSITE_PROVIDER=Other -e RCLONE_CONFIG_OFFSITE_ENDPOINT=http://s3:8080
  -e RCLONE_CONFIG_OFFSITE_REGION=us-east-1 -e RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID="$S3_KEY"
  -e RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY="$S3_SECRET")
HARDEN=(--read-only --tmpfs /tmp:size=64m --cap-drop ALL --security-opt no-new-privileges:true --network "$NET")

say "hourly backup (as in production: read-only role, encrypted while it streams)"
t0=$(date +%s)
docker run --rm "${HARDEN[@]}" -v "$P-backups:/backups" "${ENV[@]}" ramz-backup:local
echo "  backup wall time: $(($(date +%s) - t0)) s"

say "restore drill into a scratch database"
t0=$(date +%s)
docker run --rm -i "${HARDEN[@]}" "${ENV[@]}" -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$SU_PW" \
  --entrypoint restore.sh ramz-backup:local drill - <<<"$KEY"
echo "  drill wall time: $(($(date +%s) - t0)) s"
