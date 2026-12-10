#!/usr/bin/env bash
# Blue/green deploy on one VPS (T8.6, ADR-048, ADR-050).
#
#   deploy/deploy.sh <app image> <migrate image>      deploy a new version (run migrations first)
#   deploy/deploy.sh --rollback                        switch back to the previous image, no migration
#
# Images should be given by digest (ghcr.io/<owner>/ramz@sha256:...). Steps, each one stops the deploy on failure:
#   1. pull; 2. migrations with the OWNER role, then grants (expand/contract only: the running version must keep
#   working on the new schema); 3. start the idle colour; 4. wait for /healthz; 5. switch Nginx (graceful reload);
#   6. smoke test through Nginx; on failure switch back; 7. stop the old colour (SIGTERM, drains in-flight work).
# Never prints a secret. Needs: docker compose v2, curl, and the env files in deploy/env (see env/README.md).
set -euo pipefail
cd "$(dirname "$0")"

STATE=state/images.env
UPSTREAM=state/nginx/upstream.conf
COMPOSE=(docker compose -f compose.yml)
[[ "${STAGING:-false}" == "true" ]] && COMPOSE+=(-f compose.staging.yml)
COMPOSE+=(--env-file "$STATE")

log() { printf '%s deploy: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "FAILED: $*"; exit 1; }

# Deploys and backups take turns (T8.2, ADR-053): pg_dump holds a read lock on every table, a migration's ALTER TABLE
# would wait behind it, and every app query would then queue behind the migration. Wait up to 15 min for a backup.
if command -v flock >/dev/null; then
  exec 9>state/.ops.lock
  flock -w "${OPS_LOCK_WAIT:-900}" 9 || die "a backup or another deploy is still running (state/.ops.lock)"
fi

[[ -f "$STATE" ]] || die "$STATE is missing (copy state/images.env.example and set DOMAIN)"
# shellcheck disable=SC1090
source "$STATE"
: "${DOMAIN:?DOMAIN missing in $STATE}"
ACTIVE="${ACTIVE:-none}"

set_state() { # set_state KEY VALUE (rewrites the line, keeps the others)
  local key=$1 value=$2
  if grep -q "^${key}=" "$STATE"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$STATE"
  else
    printf '%s=%s\n' "$key" "$value" >>"$STATE"
  fi
}

write_upstream() { # write_upstream blue|green
  local tmp="$UPSTREAM.tmp"
  printf 'upstream ramz_app {\n  server app-%s:3000;\n  keepalive 16;\n}\n' "$1" >"$tmp"
  mv "$tmp" "$UPSTREAM" # same directory: atomic rename
}

reload_nginx() { # graceful reload; first deploy: start Nginx (it needs the upstream host to exist, so it starts last)
  if [[ -n "$("${COMPOSE[@]}" ps -q --status running nginx 2>/dev/null)" ]]; then
    "${COMPOSE[@]}" exec -T nginx nginx -t -q && "${COMPOSE[@]}" exec -T nginx nginx -s reload
  else
    "${COMPOSE[@]}" up -d --no-deps nginx certbot && sleep 3
  fi
}

wait_ready() { # wait_ready colour seconds
  local colour=$1 deadline=$((SECONDS + $2))
  while ((SECONDS < deadline)); do
    if "${COMPOSE[@]}" exec -T "app-$colour" node -e \
      "fetch('http://127.0.0.1:3000/healthz',{signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" \
      >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

ROLLBACK=false
if [[ "${1:-}" == "--rollback" ]]; then
  ROLLBACK=true
  [[ -n "${PREVIOUS_IMAGE:-}" ]] || die "no PREVIOUS_IMAGE recorded in $STATE"
  APP_IMAGE=$PREVIOUS_IMAGE
else
  APP_IMAGE=${1:?usage: deploy.sh <app image> <migrate image> | --rollback}
  MIGRATE_IMAGE_NEW=${2:?usage: deploy.sh <app image> <migrate image>}
fi

case "$ACTIVE" in
  blue) NEXT=green ;;
  *) NEXT=blue ;;
esac
CURRENT_IMAGE_VAR="$(echo "$ACTIVE" | tr '[:lower:]' '[:upper:]')_IMAGE"
CURRENT_IMAGE="${!CURRENT_IMAGE_VAR:-}"
log "active=$ACTIVE next=$NEXT rollback=$ROLLBACK"

# 1. Images (a local image is used as it is: lets CI test without a registry).
for image in "$APP_IMAGE" ${MIGRATE_IMAGE_NEW:+"$MIGRATE_IMAGE_NEW"}; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull -q "$image" >/dev/null || die "cannot pull $image"
done

# 2. Migrations (not on rollback: the previous version must run on the current schema; that is the expand/contract rule).
if [[ "$ROLLBACK" == "false" ]]; then
  set_state MIGRATE_IMAGE "$MIGRATE_IMAGE_NEW"
  export MIGRATE_IMAGE="$MIGRATE_IMAGE_NEW"
  log "running migrations"
  "${COMPOSE[@]}" run --rm -T migrate || die "migration failed; nothing was switched"
  # Grants again: tables created by this migration get the default privileges, the migration table stays private.
  "${COMPOSE[@]}" exec -T postgres sh -c \
    'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "${RAMZ_DB:-ramz}" -v owner="${RAMZ_OWNER:-ramz_owner}" -v app="${RAMZ_APP:-ramz_app}" -v backup="${RAMZ_BACKUP:-ramz_backup}" -f /docker-entrypoint-initdb.d/sql/grants.sql' \
    || die "grants failed"
fi

# 3. Start the idle colour with the new image.
NEXT_VAR="$(echo "$NEXT" | tr '[:lower:]' '[:upper:]')_IMAGE"
set_state "$NEXT_VAR" "$APP_IMAGE"
export "$NEXT_VAR=$APP_IMAGE"
log "starting app-$NEXT"
"${COMPOSE[@]}" up -d --no-deps --force-recreate "app-$NEXT"

# 4. Readiness.
if ! wait_ready "$NEXT" 90; then
  "${COMPOSE[@]}" logs --tail 40 "app-$NEXT" || true
  "${COMPOSE[@]}" stop "app-$NEXT" || true
  die "app-$NEXT never became ready; traffic still on $ACTIVE"
fi

# 5. Switch.
cp -f "$UPSTREAM" "$UPSTREAM.before" 2>/dev/null || true
write_upstream "$NEXT"
reload_nginx || {
  [[ -f "$UPSTREAM.before" ]] && mv -f "$UPSTREAM.before" "$UPSTREAM"
  die "nginx refused the new upstream"
}
log "traffic switched to app-$NEXT"

# 6. Smoke test through Nginx; switch back on failure.
if ! ./smoke.sh "${SMOKE_BASE:-https://$DOMAIN}"; then
  if [[ "$ACTIVE" != "none" ]]; then
    write_upstream "$ACTIVE"
    reload_nginx || true
    log "switched back to app-$ACTIVE"
  fi
  "${COMPOSE[@]}" stop "app-$NEXT" || true
  die "smoke test failed"
fi

# 7. Drain and stop the old colour.
if [[ "$ACTIVE" != "none" ]]; then
  log "stopping app-$ACTIVE (drains running requests and jobs)"
  "${COMPOSE[@]}" stop -t 20 "app-$ACTIVE" || true
fi
[[ -n "$CURRENT_IMAGE" ]] && set_state PREVIOUS_IMAGE "$CURRENT_IMAGE"
set_state ACTIVE "$NEXT"
rm -f "$UPSTREAM.before"
log "done: app-$NEXT runs $APP_IMAGE"
