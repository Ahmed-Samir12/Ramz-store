#!/usr/bin/env bash
# One command for everything you do on the VPS (T8.6). You do not need to know Docker to use it.
#
#   sudo ./ramz.sh status                 what runs, which version, is it healthy
#   sudo ./ramz.sh deploy v1.2.0          install a released version (migrations, switch, smoke test)
#   sudo ./ramz.sh rollback               go back to the version that ran before
#   sudo ./ramz.sh logs [app|nginx|postgres|redis] [-f]
#   sudo ./ramz.sh restart                restart the app (no downtime: deploys the same version again)
#   sudo ./ramz.sh maintenance on|off     Arabic maintenance page for customers (payments webhooks keep working)
#   sudo ./ramz.sh smoke                  read-only health check of the public site
#   sudo ./ramz.sh create-admin           create a staff account (asks the questions; password never shown)
#   sudo ./ramz.sh import-catalog ADMIN_EMAIL [--apply]   load the service list (dry run without --apply, ADR-065)
#   sudo ./ramz.sh start | stop           start or stop everything (stop = downtime; data is kept)
#   sudo ./ramz.sh backup                 encrypted backup now, copied off-site (cron runs it every hour)
#   sudo ./ramz.sh backups                list the backups in the bucket, newest first
#   sudo ./ramz.sh restore-drill KEYFILE  restore the newest backup into a scratch database and check it
#   sudo ./ramz.sh restore KEYFILE OBJECT disaster recovery into a FRESH install (runbook first!)
#   sudo ./ramz.sh reconcile SINCE        after a restore: Moyasar payments since SINCE vs ours (read only)
#   sudo ./ramz.sh alerts                 what is firing now, and when each background job last ran
#   sudo ./ramz.sh sql "SELECT ..."       one query as the READ-ONLY backup role (for docs/alerts.md)
#   sudo ./ramz.sh customer-data export|erase CODE ADMIN_EMAIL [--yes]   a customer's privacy request (runbook)
#
# Never run `docker compose down -v`: the -v deletes the database volume.
set -euo pipefail
cd "$(dirname "$0")"

STATE=state/images.env
[[ -f "$STATE" ]] || { echo "missing $STATE (first install: docs/vps-guide.md)" >&2; exit 1; }
# shellcheck disable=SC1090
source "$STATE"
COMPOSE=(docker compose -f compose.yml)
[[ "${STAGING:-false}" == "true" ]] && COMPOSE+=(-f compose.staging.yml)
COMPOSE+=(--env-file "$STATE")
ACTIVE="${ACTIVE:-none}"

need_active() { [[ "$ACTIVE" != "none" ]] || { echo "nothing deployed yet: run ./ramz.sh deploy <version>" >&2; exit 1; }; }

# Backups, restores and deploys take turns (deploy.sh takes the same lock; why: ADR-053).
ops_lock() {
  command -v flock >/dev/null || return 0
  exec 9>state/.ops.lock
  flock -w "$1" 9 || { echo "a deploy or backup is still running (state/.ops.lock); try again later" >&2; exit 1; }
}

# ghcr.io/owner/repo:v1.2.0 -> ghcr.io/owner/repo@sha256:... (deploys always use the exact digest)
digest_of() {
  docker pull -q "$1" >/dev/null || { echo "cannot pull $1 (wrong version, or run: docker login ghcr.io)" >&2; exit 1; }
  docker image inspect --format '{{index .RepoDigests 0}}' "$1"
}

cmd=${1:-help}
shift || true
case "$cmd" in
  status)
    echo "site:     https://${DOMAIN}"
    echo "active:   app-${ACTIVE}"
    if [[ "$ACTIVE" != "none" ]]; then
      var="$(echo "$ACTIVE" | tr '[:lower:]' '[:upper:]')_IMAGE"
      echo "version:  ${!var:-unknown}"
    fi
    echo "previous: ${PREVIOUS_IMAGE:-none}"
    [[ -f state/nginx/maintenance.on ]] && echo "MAINTENANCE IS ON"
    echo
    "${COMPOSE[@]}" ps --format 'table {{.Service}}\t{{.Status}}'
    ;;
  deploy)
    version=${1:?usage: ramz.sh deploy vX.Y.Z}
    : "${REGISTRY_IMAGE:?set REGISTRY_IMAGE in $STATE (for example ghcr.io/owner/repo)}"
    app=$(digest_of "$REGISTRY_IMAGE:$version")
    migrate=$(digest_of "$REGISTRY_IMAGE-migrate:$version")
    echo "deploying $version"
    ./deploy.sh "$app" "$migrate"
    ;;
  rollback) ./deploy.sh --rollback ;;
  restart)
    need_active
    var="$(echo "$ACTIVE" | tr '[:lower:]' '[:upper:]')_IMAGE"
    ./deploy.sh "${!var}" "${MIGRATE_IMAGE:?}"
    ;;
  logs)
    svc=${1:-app}
    shift || true
    if [[ "$svc" == "app" ]]; then need_active; svc="app-$ACTIVE"; fi
    "${COMPOSE[@]}" logs --tail 200 "$@" "$svc"
    ;;
  maintenance) ./maintenance.sh "${1:-status}" ;;
  smoke) ./smoke.sh "https://$DOMAIN" ;;
  create-admin)
    need_active
    "${COMPOSE[@]}" exec "app-$ACTIVE" node scripts/create-staff.js
    ;;
  import-catalog)
    need_active
    admin=${1:?usage: ramz.sh import-catalog ADMIN_EMAIL [--apply]   (without --apply nothing is written)}
    case "${2:-}" in ""|--apply) ;; *) echo "only --apply is accepted after the email" >&2; exit 1 ;; esac
    "${COMPOSE[@]}" exec -T "app-$ACTIVE" node scripts/import-catalog.js --actor "$admin" ${2:+"$2"}
    ;;
  start)
    "${COMPOSE[@]}" up -d --wait postgres redis
    if [[ "$ACTIVE" != "none" ]]; then "${COMPOSE[@]}" up -d "app-$ACTIVE" nginx certbot; fi
    ;;
  backup)
    ops_lock 1800
    "${COMPOSE[@]}" run --rm -T backup
    ;;
  backups) "${COMPOSE[@]}" run --rm -T restore list ;;
  restore-drill)
    key=${1:?usage: ramz.sh restore-drill /path/to/ramz-backup.key [object]}
    [[ -r "$key" ]] || { echo "cannot read $key" >&2; exit 1; }
    # The key goes in on standard input and lives only in the container's RAM disk for this run.
    "${COMPOSE[@]}" run --rm -T restore drill - "${2:-}" <"$key"
    ;;
  restore)
    key=${1:?usage: ramz.sh restore /path/to/ramz-backup.key OBJECT   (OBJECT from: ramz.sh backups)}
    object=${2:?which backup: run ramz.sh backups}
    [[ -r "$key" ]] || { echo "cannot read $key" >&2; exit 1; }
    ops_lock 60
    "${COMPOSE[@]}" run --rm -T restore live - "$object" <"$key"
    # Same grants as after every migration: the app and backup roles get their rights on the restored tables.
    "${COMPOSE[@]}" exec -T postgres sh -c       'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "${RAMZ_DB:-ramz}" -v owner="${RAMZ_OWNER:-ramz_owner}" -v app="${RAMZ_APP:-ramz_app}" -v backup="${RAMZ_BACKUP:-ramz_backup}" -f /docker-entrypoint-initdb.d/sql/grants.sql'
    echo "restored. Next: deploy, then the payment reconciliation (runbook, \"Restore after a disaster\")."
    ;;
  sql)
    query=${1:?usage: ramz.sh sql "SELECT ..."}
    # The backup role can read everything and write nothing (pg_read_all_data): a typo cannot change data.
    "${COMPOSE[@]}" exec -T postgres psql -X -v ON_ERROR_STOP=1 -U "${RAMZ_BACKUP:-ramz_backup}" -d "${RAMZ_DB:-ramz}" \
      -c "$query"
    ;;
  customer-data)
    need_active
    # -T: no terminal, so "> file" receives only the export; the phone question goes to stderr and is answered on
    # stdin (never an argument: arguments end up in the shell history).
    "${COMPOSE[@]}" exec -T "app-$ACTIVE" node scripts/customer-data.js "$@"
    ;;
  alerts)
    "$0" sql "SELECT rule, firing_since, last_notified_at, last_value FROM alert_state WHERE firing_since IS NOT NULL ORDER BY firing_since"
    "$0" sql "SELECT name, last_success_at, last_error_at, last_error_code, last_duration_ms FROM job_runs ORDER BY name"
    ;;
  reconcile)
    need_active
    since=${1:?usage: ramz.sh reconcile 2026-12-09T13:00:00Z   (backup time minus 1 hour)}
    "${COMPOSE[@]}" exec -T "app-$ACTIVE" node scripts/reconcile-moyasar.js --since "$since"
    ;;
  stop)
    echo "stopping everything: the site is DOWN until ./ramz.sh start (data is kept)"
    "${COMPOSE[@]}" --profile blue --profile green stop
    ;;
  *)
    sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'
    ;;
esac
