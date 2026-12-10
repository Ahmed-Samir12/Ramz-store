#!/usr/bin/env bash
# Resilience drills (T8.5, ADR-056), LOCAL only, on a throw-away stack with the production limits (load/stack.sh).
#   deploy/ci/resilience-drill.sh <migrate image> <app image>        (for example ramz-migrate:ci ramz:ci)
# A probe (load/probe.mjs) acts as a customer twice a second: /healthz, then a full booking. Four drills:
#   A  the app is killed (SIGKILL) in the middle of requests, then started again (Docker's restart policy does that
#      on the server; here the script does it, because Docker does not restart a container that was killed by hand)
#   B  the app is killed while the expiry job is half-way through a backlog of 30,000 old unpaid tickets
#   C  Postgres is stopped for 60 s
#   D  Redis is stopped for 60 s
# For each: what the customer saw, how long until bookings worked again, and whether the data stayed consistent.
set -euo pipefail
MIGRATE_IMAGE=${1:?migrate image}
APP_IMAGE=${2:?app image}
HERE=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck source=load/stack.sh
source "$HERE/ci/load/stack.sh"
LOGS=$(mktemp -d)
trap 'stack_cleanup; rm -rf "$LOGS"' EXIT

# probe <name> <seconds>: start the probe in the background; its lines go to $LOGS/<name>.
probe() {
  docker run -d --name "$P-probe" --network "$NET" -v "$HERE/ci/load:/load:ro" --entrypoint node "$APP_IMAGE" \
    /load/probe.mjs http://app:3000 "$2" "$BRANCH_ID" >/dev/null
  PROBE_LOG="$LOGS/$1"
}
probe_wait() {
  docker wait "$P-probe" >/dev/null
  docker logs "$P-probe" >"$PROBE_LOG" 2>&1
  docker rm "$P-probe" >/dev/null
}
# report <event start> <event end>: probe rounds with a failed answer, first fully good second after the end, totals.
report() {
  awk -v s="$1" -v e="$2" '
    /^at=/ {
      split($1, a, "="); t = a[2]; ok = ($2 == "health=200" && $3 == "booking=201")
      if (!ok) bad++
      if (!ok && t < s) early++
      if (t >= s && !ok && !firstbad) firstbad = t
      if (t >= e && ok && !back) back = t
      split($4, m, "="); if (m[2] + 0 > slow) slow = m[2] + 0
    }
    /^TOTALS/ { totals = $2 }
    END {
      printf "  probe rounds with a failed answer: %d (before the event: %d)\n", bad, early
      print "  (a round is 2 requests: about 1 s when healthy, up to 6 s when both time out)"
      if (firstbad) printf "  first failure %d s after the event started\n", firstbad - s
      if (back) printf "  bookings and health fully back %d s after the event ended\n", back - e
      else print "  NOT back before the probe ended"
      printf "  slowest single answer: %d ms\n  probe totals: %s\n", slow, totals
    }' "$PROBE_LOG"
  echo "  failed answers seen:"
  grep -o 'health=[^ ]* booking=[^ ]*' "$PROBE_LOG" | grep -v 'health=200 booking=201' | sort | uniq -c | sed 's/^/   /'
}
app_restarts_check() {
  echo "  app container still running: $(docker inspect -f '{{.State.Running}}' "$P-app"), restarted by itself: no (no restart policy here; Node exits on a fatal error)"
}

stack_up 300000
OLD_UNPAID="status = 'UNPAID' AND created_at < now() - interval '30 minutes'"
EXPIRED_EVENTS="SELECT count(*) FROM ticket_events WHERE type = 'ticket_expired'"
echo "  old unpaid tickets waiting for the expiry job: $(sql "SELECT count(*) FROM tickets WHERE $OLD_UNPAID")"

# ---- B first: the backlog only exists before the app's first expiry run. -----------------------------------------
app_up
say "B: kill the app while the expiry job works through the backlog"
before=$(sql "SELECT count(*) FROM tickets WHERE $OLD_UNPAID")
while true; do
  left=$(sql "SELECT count(*) FROM tickets WHERE $OLD_UNPAID")
  ((left < before)) && break
  sleep 0.2
done
docker kill -s KILL "$P-app" >/dev/null
killed_at=$(date +%s)
left=$(sql "SELECT count(*) FROM tickets WHERE $OLD_UNPAID")
echo "  killed with $left of $before old unpaid tickets still to cancel"
docker start "$P-app" >/dev/null
wait_healthy 120
t0=$(date +%s)
while (($(sql "SELECT count(*) FROM tickets WHERE $OLD_UNPAID") > 0)); do
  (($(date +%s) - t0 > 400)) && break
  sleep 2
done
echo "  backlog left after restart: $(sql "SELECT count(*) FROM tickets WHERE $OLD_UNPAID") ($(($(date +%s) - killed_at)) s after the kill)"
cancelled=$(sql "SELECT count(*) FROM tickets t WHERE status = 'CANCELLED' AND EXISTS (SELECT 1 FROM ticket_events e WHERE e.ticket_id = t.id AND e.type = 'ticket_expired')")
echo "  consistency: expired tickets $cancelled, ticket_expired events $(sql "$EXPIRED_EVENTS"), tickets with two expiry events $(sql "SELECT count(*) FROM (SELECT ticket_id FROM ticket_events WHERE type = 'ticket_expired' GROUP BY 1 HAVING count(*) > 1) d")"

# ---- A: kill in the middle of requests. --------------------------------------------------------------------------
say "A: kill the app in the middle of requests, start it again"
probe a 75
sleep 15
s=$(date +%s)
docker kill -s KILL "$P-app" >/dev/null
docker start "$P-app" >/dev/null
e=$(date +%s)
probe_wait
report "$s" "$e"
ok=$(grep -o '"bookingsOk":[0-9]*' "$PROBE_LOG" | cut -d: -f2)
echo "  consistency: the probe got $ok bookings confirmed (201); the database has $(sql "SELECT count(*) FROM tickets WHERE customer_phone LIKE '96658%'") of its tickets (more is fine: an answer lost in the kill)"

# ---- C: Postgres down 60 s. --------------------------------------------------------------------------------------
say "C: stop Postgres for 60 s"
probe c 130
sleep 15
s=$(date +%s)
docker stop -t 30 "$P-pg" >/dev/null
sleep 60
docker start "$P-pg" >/dev/null
e=$(date +%s)
probe_wait
report "$s" "$e"
app_restarts_check

# ---- D: Redis down 60 s. -----------------------------------------------------------------------------------------
say "D: stop Redis for 60 s"
probe d 130
sleep 15
s=$(date +%s)
docker stop "$P-redis" >/dev/null
sleep 60
docker start "$P-redis" >/dev/null
e=$(date +%s)
probe_wait
report "$s" "$e"
app_restarts_check

say "app log lines at error level or worse during the drills: $(docker logs "$P-app" 2>&1 | grep -cE '"level":(50|60)' || true)"
docker logs "$P-app" 2>&1 | grep -E '"level":(50|60)' | grep -o '"msg":"[^"]*"' | sort | uniq -c | sort -rn | head -10
