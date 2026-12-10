#!/usr/bin/env bash
# Restore a backup (T8.2, ADR-053). Needs the PRIVATE age key, which is never stored on the server: ramz.sh mounts the
# key file read-only for this one run.
#
#   restore.sh drill /key/age.key [object]   restore into a scratch database, check it, print timings, drop it
#   restore.sh live  /key/age.key  object    disaster recovery into the EMPTY database of a fresh install
#   restore.sh list                           the backups in the bucket, newest first
#
# object = a path under the prefix, for example hourly/ramz-20261209T1300Z.dump.age (default for drill: the newest
# hourly one). Connects as the database superuser (env/postgres.env): only it may create and drop databases.
set -euo pipefail

PREFIX=${BACKUP_PREFIX:-ramz}
REMOTE="offsite:${BACKUP_BUCKET:?}/${PREFIX}"
export PGHOST=${PGHOST:-postgres} PGUSER="${POSTGRES_USER:?}" PGPASSWORD="${POSTGRES_PASSWORD:?}"
LIVE_DB=${RAMZ_DB:-ramz}
log() { echo "$(date -u +%FT%TZ) restore: $*"; }
sql() { psql -X -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }

newest() { rclone lsf --files-only "$REMOTE/hourly" | sort | tail -n 1 | sed 's|^|hourly/|'; }

# Streams object -> decrypt -> pg_restore. Nothing decrypted is written to disk.
restore_into() {
  local db=$1 key=$2 object=$3
  shift 3
  rclone cat "$REMOTE/$object" | age --decrypt --identity "$key" |
    pg_restore --exit-on-error --no-password -d "$db" "$@"
}

# "-" as the key file: read the key from standard input into the RAM disk (ramz.sh does this, because the key file on
# the host belongs to root and this container runs as the postgres user). It is gone when the container stops.
read_key() {
  if [[ "$1" == "-" ]]; then
    umask 077
    cat >/tmp/age.key
    echo /tmp/age.key
  else
    echo "$1"
  fi
}

mode=${1:-}
case "$mode" in
  list)
    for tier in hourly daily monthly; do
      rclone lsl "$REMOTE/$tier" 2>/dev/null | sort -k2,3 -r | sed "s|ramz-| $tier/ramz-|"
    done
    ;;

  drill)
    key=$(read_key "${2:?key file}")
    object=${3:-$(newest)}
    [[ -n "$object" && "$object" != "hourly/" ]] || { log "no backup found in $REMOTE/hourly"; exit 1; }
    db="ramz_drill_$(date -u +%Y%m%d%H%M%S)"
    log "drill: $object -> scratch database $db"
    t0=$(date +%s)
    sql postgres "CREATE DATABASE \"$db\""
    trap 'sql postgres "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" >/dev/null 2>&1 || true' EXIT
    # Ownership and grants do not matter in a scratch copy; leaving them out keeps the drill independent of roles.
    restore_into "$db" "$key" "$object" --no-owner --no-privileges
    t1=$(date +%s)
    log "restored in $((t1 - t0)) s"

    echo "--- checks"
    echo "migrations (backup / live): $(sql "$db" 'SELECT count(*) FROM _prisma_migrations') / $(sql "$LIVE_DB" 'SELECT count(*) FROM _prisma_migrations')"
    echo "newest migration in backup: $(sql "$db" 'SELECT migration_name FROM _prisma_migrations ORDER BY finished_at DESC NULLS LAST LIMIT 1')"
    invalid=$(sql "$db" "SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND NOT c.convalidated")
    echo "constraints not valid: $invalid"
    echo "rows per table (backup / live now):"
    for table in $(sql "$db" "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"); do
      printf '  %-28s %10s / %s\n' "$table" "$(sql "$db" "SELECT count(*) FROM \"$table\"")" \
        "$(sql "$LIVE_DB" "SELECT count(*) FROM \"$table\"" 2>/dev/null || echo '-')"
    done
    echo "newest ticket in backup: $(sql "$db" 'SELECT max(created_at) FROM tickets')"
    echo "tickets by status: $(sql "$db" "SELECT string_agg(status || '=' || n, ' ') FROM (SELECT status::text, count(*) n FROM tickets GROUP BY 1 ORDER BY 1) s")"
    echo "payments PAID total (SAR): $(sql "$db" "SELECT (coalesce(sum(amount_halalas), 0) / 100.0)::numeric(14,2) FROM payments WHERE status = 'PAID'")"
    t2=$(date +%s)
    [[ "$invalid" == "0" ]] || { log "DRILL FAILED: $invalid constraints are not valid"; exit 1; }
    log "DRILL PASSED: restore $((t1 - t0)) s, checks $((t2 - t1)) s, total $((t2 - t0)) s (scratch database dropped)"
    ;;

  live)
    key=$(read_key "${2:?key file}")
    object=${3:?which backup: run restore.sh list}
    tables=$(sql "$LIVE_DB" "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
    [[ "$tables" == "0" ]] || {
      log "refusing: database $LIVE_DB already has $tables tables. A live restore only goes into the empty database of a fresh install (runbook)."
      exit 1
    }
    log "restoring $object into $LIVE_DB (objects owned by ${RAMZ_OWNER:=ramz_owner})"
    t0=$(date +%s)
    restore_into "$LIVE_DB" "$key" "$object" --role="$RAMZ_OWNER"
    log "restored in $(($(date +%s) - t0)) s. Next: grants, deploy, reconciliation (runbook, \"Restore after a disaster\")"
    ;;

  *)
    sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
