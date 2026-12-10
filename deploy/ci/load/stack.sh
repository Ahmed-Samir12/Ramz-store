# Shared by load-test.sh and resilience-drill.sh (T8.5, ADR-056). Source it after setting HERE (the deploy folder),
# MIGRATE_IMAGE and APP_IMAGE. It builds a throw-away stack on a private Docker network, with the production memory and
# CPU limits (deploy/compose.yml), and removes all of it on exit:
#   $P-pg (Postgres 17, 1 GB)  $P-redis (256 MB)  $P-fake (fake Moyasar, fake-moyasar.test)  $P-app (768 MB, 1.5 CPUs)
# PG_ARGS="-c name=value": extra Postgres settings for a diagnosis only (for example -c synchronous_commit=off, to see
# whether the disk is the bottleneck). Never used for the numbers in ADR-056.
# No real service is ever called: payments go to the fake, and no email transport is configured.
export MSYS_NO_PATHCONV=1
command -v cygpath >/dev/null && HERE=$(cygpath -m "$HERE") # Windows: a path docker understands
P=ramzci$$
NET=$P-net
PG_IMAGE=postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
REDIS_IMAGE=$(grep -o 'redis:[^ ]*@sha256:[0-9a-f]*' "$HERE/compose.yml" | head -1)
K6_IMAGE=grafana/k6:2.4.0@sha256:3d8e5c7f1d53ec59408c2ffbd9943602a0985ffcbd4a2430ec00f3ffca89796e
secret() { openssl rand -hex 24; }
SU_PW=$(secret) OWNER_PW=$(secret) REDIS_PW=$(secret) WEBHOOK_SECRET=$(secret)
SESSION_SECRET="$(secret)$(secret)" CSRF_SECRET="$(secret)$(secret)"
BG_PIDS=()

stack_cleanup() {
  for pid in "${BG_PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
  # -v: also the containers' anonymous volumes (Postgres keeps ~1 GB of data in one per run; without -v they pile up)
  docker rm -f -v "$P-pg" "$P-redis" "$P-fake" "$P-app" "$P-probe" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap stack_cleanup EXIT
say() { printf '\n== %s\n' "$*"; }
psql_su() { docker exec -i "$P-pg" psql -X -v ON_ERROR_STOP=1 -q -U postgres "$@"; }
sql() { psql_su -d ramz -At -c "$1"; }

# stack_up <tickets>: databases, migrations, the fake dataset (<tickets> tickets) and 10 online employees.
stack_up() {
  local tickets=$1
  say "Postgres 17 (1 GB), Redis with a password, the fake Moyasar"
  docker network create "$NET" >/dev/null
  docker run -d --name "$P-pg" --network "$NET" --network-alias postgres --memory 1g --shm-size 256m \
    -e POSTGRES_PASSWORD="$SU_PW" "$PG_IMAGE" -c shared_buffers=256MB ${PG_ARGS:-} >/dev/null
  docker run -d --name "$P-redis" --network "$NET" --network-alias redis --memory 256m "$REDIS_IMAGE" \
    redis-server --requirepass "$REDIS_PW" --appendonly yes --appendfsync everysec --save "" \
    --maxmemory 200mb --maxmemory-policy noeviction >/dev/null
  docker run -d --name "$P-fake" --network "$NET" --network-alias fake-moyasar.test \
    -v "$HERE/ci/load:/load:ro" --entrypoint node "$APP_IMAGE" /load/fake-moyasar.mjs >/dev/null
  until docker exec "$P-pg" pg_isready -q -U postgres; do sleep 1; done
  sleep 2
  psql_su <<SQL
CREATE ROLE ramz_owner LOGIN PASSWORD '$OWNER_PW';
CREATE DATABASE ramz OWNER ramz_owner;
SQL
  say "migrations, $tickets fake tickets, 10 employees in the test branch"
  docker run --rm --network "$NET" -e DATABASE_URL="postgres://ramz_owner:$OWNER_PW@postgres:5432/ramz" \
    "$MIGRATE_IMAGE" >/dev/null
  local t0
  t0=$(date +%s)
  sed "s/^\\\\set tickets [0-9]*/\\\\set tickets $tickets/" "$HERE/ci/realistic-dataset.sql" | psql_su -d ramz
  echo "  data generated in $(($(date +%s) - t0)) s"
  psql_su -d ramz <<'SQL'
INSERT INTO employees (email, full_name, password_hash, role, branch_id, must_change_password, max_open_tickets,
                       last_seen_at, updated_at)
SELECT 'load' || g || '@ramz.test', 'موظف ' || g, 'not-a-login', 'EMPLOYEE',
       (SELECT id FROM branches WHERE slug = 'drill-branch'), false, 20, now(), now()
FROM generate_series(1, 10) g;
ANALYZE;
SQL
  BRANCH_ID=$(sql "SELECT id FROM branches WHERE slug = 'drill-branch'")
  # "Online" means a heartbeat in the last 3 minutes: keep the 10 employees online. Errors are ignored on purpose:
  # the resilience drill stops Postgres.
  (while sleep 60; do sql "UPDATE employees SET last_seen_at = now() WHERE email LIKE 'load%'" >/dev/null 2>&1; done) &
  BG_PIDS+=($!)
}

# steady_state: the dataset as the jobs would have left it on a server that runs every day (load test only; the
# resilience drill keeps the backlog on purpose). Without this, the app's first minutes go to expiring 30,000 two-year-old
# unpaid tickets and timing out 15,000 paid tickets long past their deadline, and the load test measures that instead
# of everyday traffic (first run 2026-12-10: booking p95 17 s, ADR-056).
steady_state() {
  say "bring the dataset to a steady state (what the expiry job and the timeout sweeper would have done)"
  sql "UPDATE tickets SET status = 'CANCELLED' WHERE status = 'UNPAID' AND created_at < now() - interval '1 hour'" >/dev/null
  sql "UPDATE tickets SET status = 'TIMED_OUT', timed_out_at = due_at WHERE status = 'PAID_UNASSIGNED' AND due_at < now()" >/dev/null
  sql "VACUUM ANALYZE tickets" >/dev/null
  echo "  left waiting for the jobs: $(sql "SELECT count(*) FROM tickets WHERE status IN ('UNPAID', 'PAID_UNASSIGNED')") tickets"
}

# app_up: the app in production mode, with the limits and hardening of deploy/compose.yml.
app_up() {
  say "the app in production mode (768 MB, 1.5 CPUs, read-only, no capabilities)"
  docker run -d --name "$P-app" --network "$NET" --network-alias app --memory 768m --cpus 1.5 --read-only \
    --tmpfs /tmp:size=64m --cap-drop ALL --security-opt no-new-privileges:true \
    -e NODE_ENV=production -e BASE_URL=https://ramz.test -e TRUST_PROXY=1 -e LOG_LEVEL=warn \
    -e DATABASE_URL="postgres://ramz_owner:$OWNER_PW@postgres:5432/ramz" \
    -e REDIS_URL="redis://:$REDIS_PW@redis:6379" \
    -e SESSION_SECRET="$SESSION_SECRET" -e CSRF_SECRET="$CSRF_SECRET" \
    -e MOYASAR_SECRET_KEY="sk_test_$(secret)" -e MOYASAR_PUBLISHABLE_KEY="pk_test_$(secret)" \
    -e MOYASAR_WEBHOOK_SECRET="$WEBHOOK_SECRET" -e MOYASAR_API_BASE=http://fake-moyasar.test:8080/v1 \
    "$APP_IMAGE" >/dev/null
  wait_healthy 120
}

# wait_healthy <seconds>: until the app's Docker health check says healthy. Prints the seconds it took.
wait_healthy() {
  local t0 status
  t0=$(date +%s)
  while (($(date +%s) - t0 < $1)); do
    status=$(docker inspect -f '{{.State.Health.Status}}' "$P-app" 2>/dev/null || echo gone)
    if [[ "$status" == healthy ]]; then
      echo "  healthy after $(($(date +%s) - t0)) s"
      return 0
    fi
    sleep 1
  done
  echo "  NOT healthy after $1 s"
  docker logs --tail 30 "$P-app"
  return 1
}
