#!/usr/bin/env bash
# Backup and restore drill on a realistic amount of fake data (T8.2, ADR-053): measures how long the hourly backup and
# a full restore take at 300,000 tickets, with the real backup image and scripts. Everything runs in throw-away
# containers on a private network and is removed at the end.
#   deploy/ci/restore-drill-large.sh <migrate image> [app image]   (for example ramz-migrate:ci ramz:ci)
# With the app image it also runs the real retention job on a restored copy (T8.4, plan section 7).
# Needs docker and openssl. Takes a few minutes; it is not part of every CI run.
set -euo pipefail
MIGRATE_IMAGE=${1:?migrate image}
APP_IMAGE=${2:-}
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
  docker rm -f -v "$P-pg" "$P-s3" >/dev/null 2>&1 || true # -v: the data volumes too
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

[[ -n "$APP_IMAGE" ]] || exit 0

say "retention on a restored copy (T8.4): restore into an empty database, age it one year, run the real job"
psql_su -c "CREATE DATABASE ramz_restored OWNER ramz_owner"
OBJECT=$(docker run --rm "${HARDEN[@]}" "${ENV[@]}" -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$SU_PW"   --entrypoint restore.sh ramz-backup:local list | grep -o 'hourly/[^ ]*' | head -1)
docker run --rm -i "${HARDEN[@]}" "${ENV[@]}" -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$SU_PW"   -e RAMZ_DB=ramz_restored --entrypoint restore.sh ramz-backup:local live - "$OBJECT" <<<"$KEY"
# The fake tickets are spread over the last 730 days, so none is past 24 months yet: move them one year back.
psql_su -d ramz_restored -c "UPDATE tickets SET created_at = created_at - interval '1 year'"
count() { psql_su -d ramz_restored -At -c "$1"; }
EXPECT=$(count "SELECT count(*) FROM tickets WHERE status IN ('COMPLETED','REFUNDED','CANCELLED') AND created_at < now() - interval '24 months'")
OPEN_BEFORE=$(count "SELECT count(*) FROM tickets WHERE status NOT IN ('COMPLETED','REFUNDED','CANCELLED') AND customer_name <> ''")
PAID_BEFORE=$(count "SELECT sum(amount_halalas) FROM payments")
t0=$(date +%s)
docker run --rm --network "$NET" --read-only --tmpfs /tmp:size=16m -e NODE_ENV=development -e LOG_LEVEL=warn   -e BASE_URL=http://localhost -e REDIS_URL=redis://unused:6379 -e SESSION_SECRET="$(secret)$(secret)"   -e CSRF_SECRET="$(secret)$(secret)" -e DATABASE_URL="postgres://ramz_owner:$OWNER_PW@postgres:5432/ramz_restored"   "$APP_IMAGE" node --input-type=module -e "
    const { runRetention } = await import('./src/modules/retention/retention.service.js');
    const { prisma } = await import('./src/database/prisma.js');
    console.log('  job result:', JSON.stringify(await runRetention()));
    await prisma['\x24disconnect']();" # \x24 is '$': a bare dollar sign would be read by bash
echo "  retention wall time: $(($(date +%s) - t0)) s"
DONE=$(count "SELECT count(*) FROM tickets WHERE anonymized_at IS NOT NULL AND customer_name = '' AND customer_phone = ''")
OPEN_AFTER=$(count "SELECT count(*) FROM tickets WHERE status NOT IN ('COMPLETED','REFUNDED','CANCELLED') AND customer_name <> ''")
PAID_AFTER=$(count "SELECT sum(amount_halalas) FROM payments")
# One run does at most 20 batches of 500 per table (retention.policy.js), so a backlog drains over several hours.
CAP=10000
FIRST=$(( EXPECT < CAP ? EXPECT : CAP ))
echo "  closed tickets past 24 months: $EXPECT; first run may do $FIRST; anonymized $DONE"
echo "  open tickets with data: before $OPEN_BEFORE, after $OPEN_AFTER; payments total: $PAID_BEFORE / $PAID_AFTER"
[[ "$DONE" == "$FIRST" && "$OPEN_BEFORE" == "$OPEN_AFTER" && "$PAID_BEFORE" == "$PAID_AFTER" ]] ||
  { echo "RETENTION CHECK FAILED"; exit 1; }
echo "  RETENTION CHECK PASSED"
