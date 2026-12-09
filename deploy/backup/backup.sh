#!/usr/bin/env bash
# One encrypted backup of the database, copied off-site (T8.2, ADR-053). Run every hour by cron through
# `ramz.sh backup`. Settings: env/backup.env (see env/backup.env.example).
#
#   1. pg_dump (custom format, compressed) as the read-only role ramz_backup
#   2. encrypted with age for BACKUP_AGE_RECIPIENT while it streams: no plain copy ever touches the disk
#   3. kept in /backups (the newest 3) and uploaded to   offsite:<bucket>/<prefix>/hourly/
#      the 00:00 UTC copy also goes to daily/, and on the 1st of the month to monthly/
#   4. old copies removed: hourly after 48 h, daily after 35 days, monthly after 93 days (plan decision Q7)
#   5. /backups/last-success records time, name and size (monitoring, T8.3)
set -euo pipefail
umask 077 # the dumps are ciphertext, but still nobody else's business

: "${PGHOST:?}" "${PGDATABASE:?}" "${PGUSER:?}" "${PGPASSWORD:?}"
: "${BACKUP_AGE_RECIPIENT:?public age key (age1...)}" "${BACKUP_BUCKET:?}"
PREFIX=${BACKUP_PREFIX:-ramz}
REMOTE="offsite:${BACKUP_BUCKET}/${PREFIX}"
DIR=/backups

now=$(date -u +%Y%m%dT%H%M%SZ)
name="ramz-${now}.dump.age"
log() { echo "$(date -u +%FT%TZ) backup: $*"; }

start=$(date +%s)
log "dumping ${PGDATABASE} as ${PGUSER}"
pg_dump --format=custom --compress=6 --no-password | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" \
  >"$DIR/$name.part"
mv "$DIR/$name.part" "$DIR/$name"
size=$(stat -c %s "$DIR/$name")
# An encrypted empty dump is still a few hundred bytes; a real one is far larger. Refuse to ship a broken one.
[[ "$size" -gt 1024 ]] || { log "dump is only $size bytes: refusing it"; rm -f "$DIR/$name"; exit 1; }
log "encrypted dump $name ($size bytes) in $(($(date +%s) - start)) s"

rclone copyto --s3-no-check-bucket "$DIR/$name" "$REMOTE/hourly/$name"
if [[ "$(date -u +%H)" == "00" || "${BACKUP_FORCE_DAILY:-}" == "1" ]]; then
  rclone copyto --s3-no-check-bucket "$REMOTE/hourly/$name" "$REMOTE/daily/$name"
  if [[ "$(date -u +%d)" == "01" || "${BACKUP_FORCE_MONTHLY:-}" == "1" ]]; then
    rclone copyto --s3-no-check-bucket "$REMOTE/hourly/$name" "$REMOTE/monthly/$name"
  fi
fi
log "uploaded to $REMOTE"

# Retention. If the bucket key may not delete (the safer setup, ADR-053), set BACKUP_PRUNE=0 and let the bucket's own
# lifecycle rules remove old copies instead.
if [[ "${BACKUP_PRUNE:-1}" == "1" ]]; then
  rclone delete --min-age "${BACKUP_KEEP_HOURLY:-48h}" "$REMOTE/hourly" || log "WARNING: could not prune hourly"
  rclone delete --min-age "${BACKUP_KEEP_DAILY:-35d}" "$REMOTE/daily" || log "WARNING: could not prune daily"
  rclone delete --min-age "${BACKUP_KEEP_MONTHLY:-93d}" "$REMOTE/monthly" || log "WARNING: could not prune monthly"
fi
ls -1t "$DIR"/ramz-*.dump.age | tail -n +4 | xargs -r rm -f

printf '%s %s %s\n' "$now" "$name" "$size" >"$DIR/last-success.part"
chmod 0644 "$DIR/last-success.part" # the app reads it (read-only mount) for the backup_stale alert (T8.3)
mv "$DIR/last-success.part" "$DIR/last-success"
log "done in $(($(date +%s) - start)) s"
