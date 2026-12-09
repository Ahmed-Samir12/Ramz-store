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
#   sudo ./ramz.sh start | stop           start or stop everything (stop = downtime; data is kept)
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
  start)
    "${COMPOSE[@]}" up -d --wait postgres redis
    if [[ "$ACTIVE" != "none" ]]; then "${COMPOSE[@]}" up -d "app-$ACTIVE" nginx certbot; fi
    ;;
  stop)
    echo "stopping everything: the site is DOWN until ./ramz.sh start (data is kept)"
    "${COMPOSE[@]}" --profile blue --profile green stop
    ;;
  *)
    sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
    ;;
esac
