#!/usr/bin/env bash
# Production boot and deploy test (T8.6, ADR-049, ADR-050). Runs the REAL deploy/compose.yml and deploy/deploy.sh in
# a throw-away copy with random secrets and a self-signed certificate, then proves:
#   - the production image installs and boots (review H8) read-only, as a non-root user, with argon2 loaded;
#   - Postgres first start creates the owner/app/backup roles; migrations run as the owner;
#   - the app role cannot run DDL, TRUNCATE or read the migration table;
#   - Postgres and Redis publish no port; Redis needs its password;
#   - blue -> green -> rollback switches with no failed request (a client polls during each switch);
#   - the maintenance switch answers 503 except for /webhooks/;
#   - smoke test green through Nginx and TLS.
#   deploy/ci/boot-test.sh <app image> <migrate image>
# Needs docker compose v2, curl and openssl. Cleans up everything it created, also on failure.
set -euo pipefail
APP_IMAGE=${1:?app image}
MIGRATE_IMAGE=${2:?migrate image}
export MSYS_NO_PATHCONV=1 # Git Bash on Windows: keep container paths as they are
HERE=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d)
command -v cygpath >/dev/null && WORK=$(cygpath -m "$WORK") # Windows: a path docker understands
PROJECT=ramzci$$
export COMPOSE_PROJECT_NAME=$PROJECT HTTP_PORT=${HTTP_PORT:-18080} HTTPS_PORT=${HTTPS_PORT:-18443}
DOMAIN=ramz.test
export SMOKE_BASE="https://$DOMAIN:$HTTPS_PORT" SMOKE_RESOLVE="$DOMAIN:$HTTPS_PORT:127.0.0.1" SMOKE_INSECURE=true
COMPOSE=(docker compose -f "$WORK/compose.yml" --env-file "$WORK/state/images.env")
POLLER_PID=""

say() { printf '\n== %s\n' "$*"; }
fail() { printf '\nBOOT TEST FAILED: %s\n' "$*"; exit 1; }
cleanup() {
  if [[ "${KEEP_ON_FAIL:-}" == 1 && "${PASSED:-}" != 1 ]]; then echo "kept: COMPOSE_PROJECT_NAME=$PROJECT WORK=$WORK"; return; fi
  [[ -n "$POLLER_PID" ]] && docker rm -f "$POLLER_PID" >/dev/null 2>&1 || true
  "${COMPOSE[@]}" --profile blue --profile green --profile tools down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

secret() { openssl rand -hex 24; }

say "copy deploy/ to a scratch folder and write random env files"
cp -R "$HERE/." "$WORK/"
mkdir -p "$WORK/state/nginx" "$WORK/env"
APP_PW=$(secret) OWNER_PW=$(secret) BACKUP_PW=$(secret) REDIS_PW=$(secret)
cat >"$WORK/env/postgres.env" <<EOF
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$(secret)
POSTGRES_DB=postgres
RAMZ_OWNER_PASSWORD=$OWNER_PW
RAMZ_APP_PASSWORD=$APP_PW
RAMZ_BACKUP_PASSWORD=$BACKUP_PW
EOF
printf 'REDIS_PASSWORD=%s\n' "$REDIS_PW" >"$WORK/env/redis.env"
printf 'DATABASE_URL=postgres://ramz_owner:%s@postgres:5432/ramz\n' "$OWNER_PW" >"$WORK/env/migrate.env"
cat >"$WORK/env/app.env" <<EOF
NODE_ENV=production
BASE_URL=https://$DOMAIN
TRUST_PROXY=1
DATABASE_URL=postgres://ramz_app:$APP_PW@postgres:5432/ramz
REDIS_URL=redis://:$REDIS_PW@redis:6379
SESSION_SECRET=$(secret)$(secret)
CSRF_SECRET=$(secret)$(secret)
EOF
printf 'DOMAIN=%s\n' "$DOMAIN" >"$WORK/state/images.env"
printf 'upstream ramz_app {\n  server app-blue:3000;\n}\n' >"$WORK/state/nginx/upstream.conf"
chmod +x "$WORK"/*.sh

say "self-signed certificate in the letsencrypt volume"
docker volume create --label "com.docker.compose.project=$PROJECT" --label com.docker.compose.volume=letsencrypt \
  "${PROJECT}_letsencrypt" >/dev/null
docker run --rm -v "${PROJECT}_letsencrypt:/etc/letsencrypt" --entrypoint sh \
  postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7 -c \
  "mkdir -p /etc/letsencrypt/live/$DOMAIN && openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=$DOMAIN \
   -keyout /etc/letsencrypt/live/$DOMAIN/privkey.pem -out /etc/letsencrypt/live/$DOMAIN/fullchain.pem 2>/dev/null"

say "start postgres, redis (first start creates the roles)"
"${COMPOSE[@]}" up -d --wait postgres redis

say "first deploy (blue): migrations as owner, readiness, nginx, smoke"
(cd "$WORK" && ./deploy.sh "$APP_IMAGE" "$MIGRATE_IMAGE")
grep -q '^ACTIVE=blue' "$WORK/state/images.env" || fail "blue not active"

say "the app container: non-root, read-only root filesystem, argon2 loaded"
uid=$("${COMPOSE[@]}" exec -T app-blue id -u)
[[ "$uid" != "0" ]] || fail "app runs as root"
if "${COMPOSE[@]}" exec -T app-blue sh -c 'touch /app/server/src/x' 2>/dev/null; then fail "root filesystem is writable"; fi
"${COMPOSE[@]}" exec -T app-blue node -e "import('argon2').then(a=>a.hash('x')).then(()=>console.log('argon2 ok'))"
if "${COMPOSE[@]}" exec -T app-blue sh -c 'command -v npm' >/dev/null 2>&1; then fail "npm present in runtime image"; fi

say "the app role is DML only"
psql_app() { "${COMPOSE[@]}" exec -T -e PGPASSWORD="$APP_PW" postgres psql -h 127.0.0.1 -U ramz_app -d ramz -tAc "$1" 2>&1; }
for q in "CREATE TABLE evil(id int)" "DROP TABLE tickets" "TRUNCATE tickets" "ALTER TABLE tickets ADD COLUMN x int" \
  "SELECT count(*) FROM _prisma_migrations"; do
  out=$(psql_app "$q") || true
  grep -Eq 'permission denied|must be owner' <<<"$out" || fail "app role was allowed: $q"
  printf '  refused: %s\n' "$q"
done
out=$(psql_app "INSERT INTO categories(slug,name_ar) VALUES ('boot-test','x') RETURNING id")
[[ "$out" =~ ^[0-9]+ ]] || fail "app role cannot insert: $out"
psql_app "DELETE FROM categories WHERE slug='boot-test'" >/dev/null
echo "  allowed: INSERT, DELETE"

say "postgres and redis are not reachable from the host"
for svc in postgres redis; do
  published=$(docker port "$("${COMPOSE[@]}" ps -q "$svc")")
  [[ -z "$published" ]] || fail "$svc publishes a port: $published"
done
noauth=$("${COMPOSE[@]}" exec -T redis redis-cli ping 2>&1 || true)
grep -q NOAUTH <<<"$noauth" || fail "redis answered without a password: $noauth"
echo "  no published ports; redis refuses without password"

# The client polls from INSIDE the edge network (through Nginx, TLS and SNI, like a browser). A host port on Docker
# Desktop for Windows drops a connection now and then by itself (seen while writing this test: the failed request
# never reached Nginx), which would fake or hide a result about the switch.
NGINX_IMAGE=nginx:1.28-alpine@sha256:a8b39bd9cf0f83869a2162827a0caf6137ddf759d50a171451b335cecc87d236
read -r -d '' POLL_SCRIPT <<'SH' || true
total=0; bad=0
while [ ! -f /tmp/stop ]; do
  c=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 5 --connect-to ramz.test:443:nginx:443 https://ramz.test/api/v1/catalog) || c=000
  total=$((total + 1))
  [ "$c" = 200 ] || { bad=$((bad + 1)); echo "failed: $c $(date +%T)" >&2; }
  sleep 0.3 # about 3 requests a second: a busy customer, far below the Nginx and app per-IP limits
done
echo "$total $bad"
SH
switch_with_poller() { # switch_with_poller <deploy args...>
  local poller="${PROJECT}-poller" total bad
  docker run -d --name "$poller" --network "${PROJECT}_edge" --entrypoint sh "$NGINX_IMAGE" -c "$POLL_SCRIPT" >/dev/null
  POLLER_PID=$poller
  sleep 2
  (cd "$WORK" && ./deploy.sh "$@")
  sleep 2
  docker exec "$poller" touch /tmp/stop
  docker wait "$poller" >/dev/null
  read -r total bad < <(docker logs "$poller" 2>/dev/null | tail -1) || true
  docker logs "$poller" 2>&1 >/dev/null | tail -5
  docker rm "$poller" >/dev/null
  POLLER_PID=""
  echo "  requests during the switch: $total, failed: $bad"
  [[ "$bad" == 0 && "$total" -gt 10 ]] || fail "$bad of $total requests failed during the switch"
}

say "second deploy (green) while a client polls"
switch_with_poller "$APP_IMAGE" "$MIGRATE_IMAGE"
grep -q '^ACTIVE=green' "$WORK/state/images.env" || fail "green not active"
[[ "$("${COMPOSE[@]}" ps -q app-blue)" == "" || "$(docker inspect -f '{{.State.Running}}' "$("${COMPOSE[@]}" ps -aq app-blue)")" == "false" ]] \
  || fail "blue still running"

say "rollback (to blue) while a client polls"
switch_with_poller --rollback
grep -q '^ACTIVE=blue' "$WORK/state/images.env" || fail "rollback did not switch"

say "the helper script (what the owner types on the VPS)"
(cd "$WORK" && ./ramz.sh status) | tee "$WORK/status.txt"
grep -q 'active:   app-blue' "$WORK/status.txt" || fail "ramz.sh status does not show the active colour"
(cd "$WORK" && ./ramz.sh logs app) >"$WORK/applog.txt" 2>&1
grep -q 'server listening' "$WORK/applog.txt" || fail "ramz.sh logs app shows no app log"

say "maintenance switch"
(cd "$WORK" && ./ramz.sh maintenance on)
code=$(curl -sk -o "$WORK/body" -w '%{http_code}' --resolve "$SMOKE_RESOLVE" "$SMOKE_BASE/")
[[ "$code" == 503 ]] || fail "maintenance on, / answered $code"
code=$(curl -sk -o "$WORK/body" -w '%{http_code}' --resolve "$SMOKE_RESOLVE" -X POST -H 'Content-Type: application/json' \
  -d '{"id":"x","type":"payment_paid","secret_token":"wrong"}' "$SMOKE_BASE/webhooks/moyasar")
[[ "$code" != 503 ]] || fail "maintenance blocked the webhook"
echo "  / -> 503, /webhooks/moyasar -> $code (reaches the app)"
(cd "$WORK" && ./ramz.sh maintenance off)

say "graceful stop"
start=$(date +%s)
"${COMPOSE[@]}" stop -t 20 app-blue >/dev/null
echo "  app stopped in $(($(date +%s) - start)) s"
"${COMPOSE[@]}" logs app-blue 2>&1 | grep -q '"msg":"shutting down"' || fail "no clean shutdown log"

PASSED=1
printf '\nBOOT TEST PASSED\n'
