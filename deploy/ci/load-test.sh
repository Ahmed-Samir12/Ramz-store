#!/usr/bin/env bash
# Load test (T8.5, ADR-056) against a LOCAL production-mode container only. Never against Moyasar, Resend, staging or
# production: payments go to a fake Moyasar on a private Docker network (fake-moyasar.test, which the app accepts only
# because .test can never be a real host), and no email transport is configured.
#   deploy/ci/load-test.sh <migrate image> <app image>        (for example ramz-migrate:ci ramz:ci)
# Postgres and the app get the production memory and CPU limits (load/stack.sh). 300,000 fake tickets first.
# Prints k6's summary and the peak CPU and memory of each container. Everything is removed at the end.
set -euo pipefail
MIGRATE_IMAGE=${1:?migrate image}
APP_IMAGE=${2:?app image}
HERE=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck source=load/stack.sh
source "$HERE/ci/load/stack.sh"
STATS=$(mktemp)
trap 'stack_cleanup; rm -f "$STATS" "${PG_SAMPLES:-}"' EXIT

stack_up 300000
steady_state
app_up

say "k6: bookings 20/s, then tracking 50/s, then paid bookings with webhooks 10/s (about 3.5 minutes)"
(while true; do
  docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' "$P-app" "$P-pg" "$P-redis" >>"$STATS"
  sleep 5
done) &
BG_PIDS+=($!)
# What Postgres is doing, every 2 s: the long-running statements and what they wait for.
PG_SAMPLES=$(mktemp)
(while true; do
  echo "--- $(date +%T)"
  sql "SELECT round(extract(epoch FROM now() - xact_start)::numeric, 1) || 's ' || state || ' ' ||
         coalesce(wait_event_type || '/' || wait_event, 'cpu') || ' ' || regexp_replace(left(query, 120), '\s+', ' ', 'g')
       FROM pg_stat_activity WHERE datname = 'ramz' AND state <> 'idle' AND pid <> pg_backend_pid()
       ORDER BY xact_start LIMIT 12" 2>/dev/null
  sleep 2
done) >"$PG_SAMPLES" &
BG_PIDS+=($!)
set +e
docker run --rm -i --network "$NET" -v "$HERE/ci/load:/load:ro" \
  -e APP_URL=http://app:3000 -e FAKE_URL=http://fake-moyasar.test:8080 -e WEBHOOK_SECRET="$WEBHOOK_SECRET" \
  -e BRANCH_ID="$BRANCH_ID" -e DATASET_TICKETS=300000 -e ONLY="${ONLY:-}" "$K6_IMAGE" run --quiet /load/load.k6.js
K6_EXIT=$?
set -e

say "peak CPU and memory (sampled every 5 s)"
for name in app pg redis; do
  awk -v n="$P-$name" '$1 == n { gsub("%", "", $2); if ($2 + 0 > cpu) cpu = $2 + 0; mem = $3 }
    END { printf "  %-6s peak CPU %5.1f%%   last memory %s\n", substr(n, index(n, "-") + 1), cpu, mem }' "$STATS"
done
say "after the run"
sql "SELECT 'tickets created in the run, by status: ' || string_agg(status || '=' || n, ' ') FROM (SELECT status::text, count(*) n FROM tickets WHERE created_at > now() - interval '10 minutes' GROUP BY 1 ORDER BY 1) s"
sql "SELECT 'payments paid in the run: ' || count(*) FROM payments WHERE status = 'PAID' AND paid_at > now() - interval '10 minutes'"
sql "SELECT 'all tickets now: ' || string_agg(status || '=' || n, ' ') FROM (SELECT status::text, count(*) n FROM tickets WHERE status IN ('PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS') GROUP BY 1 ORDER BY 1) s"
sql "SELECT 'employees: ' || count(*) || ', open tickets ' || coalesce(sum(o), 0) || ' of ' || sum(max_open_tickets) || ', last heartbeat ' || round(extract(epoch FROM now() - min(last_seen_at))) || ' s ago' FROM (SELECT e.max_open_tickets, e.last_seen_at, (SELECT count(*) FROM tickets t WHERE t.employee_id = e.id AND t.status IN ('ASSIGNED', 'IN_PROGRESS')) o FROM employees e WHERE e.email LIKE 'load%') x"
sql "SELECT 'job ' || name || ': last ' || coalesce(last_duration_ms::text, '-') || ' ms, last error ' || coalesce(last_error_code, 'none') FROM job_runs ORDER BY name"
echo "  app log lines at error level or worse: $(docker logs "$P-app" 2>&1 | grep -cE '"level":(50|60)' || true)"
if [[ -n "${SAVE_LOGS:-}" ]]; then # SAVE_LOGS=<folder>: keep the app log and the Postgres samples for diagnosis
  docker logs "$P-app" >"$SAVE_LOGS/app.log" 2>&1
  cp "$PG_SAMPLES" "$SAVE_LOGS/pg-activity.txt"
fi
echo "  their most common messages and error codes:"
docker logs "$P-app" 2>&1 | grep -E '"level":(50|60)' | grep -oE '"(msg|code|message)":"[^"]{0,120}"' |
  sort | uniq -c | sort -rn | head -10 | sed 's/^/   /'
exit "$K6_EXIT"
