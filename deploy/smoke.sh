#!/usr/bin/env bash
# Smoke test after every deploy (T8.6, ADR-050). Read-only: creates no ticket, no payment, no email.
#   deploy/smoke.sh https://example.com
# Env: SMOKE_RESOLVE="example.com:443:127.0.0.1" to test before DNS points here; SMOKE_INSECURE=true for a
# self-signed test certificate (CI only); SMOKE_MIN_CERT_DAYS (default 14).
set -euo pipefail
unset MSYS_NO_PATHCONV # Git Bash: let /dev/null reach a native curl as NUL
BASE=${1:?usage: smoke.sh <base url>}
HOST=$(printf '%s' "$BASE" | sed -E 's#^https?://([^/:]+).*#\1#')
CURL=(curl -sS --max-time 10)
[[ -n "${SMOKE_RESOLVE:-}" ]] && CURL+=(--resolve "$SMOKE_RESOLVE")
[[ "${SMOKE_INSECURE:-false}" == "true" ]] && CURL+=(-k)
fail=0

check() { # check NAME CONDITION-RESULT
  if [[ "$2" == "ok" ]]; then printf '  ok    %s\n' "$1"; else printf '  FAIL  %s (%s)\n' "$1" "$2"; fail=1; fi
}
# One retry on a connection-level failure (000) only: a real outage fails twice, a dropped TCP handshake does not.
status() {
  local code
  code=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$BASE$1" 2>/dev/null) || code=000
  if [[ "$code" == 000 ]]; then
    sleep 1
    code=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$BASE$1" 2>/dev/null) || code=000
  fi
  echo "$code"
}
expect() { local got; got=$(status "$1"); [[ "$got" == "$2" ]] && echo ok || echo "got $got"; }

echo "smoke test: $BASE"
check "/livez 200" "$(expect /livez 200)"
check "/healthz 200" "$(expect /healthz 200)"
check "/api/v1/catalog 200" "$(expect /api/v1/catalog 200)"
check "/api/v1/csrf 200" "$(expect /api/v1/csrf 200)"
check "unknown /api path 404" "$(expect /api/v1/does-not-exist 404)"

home=$("${CURL[@]}" -D - "$BASE/" || true)
grep -qi '^content-security-policy:' <<<"$home" && check "CSP header on /" ok || check "CSP header on /" missing
grep -qi '^strict-transport-security:' <<<"$home" && check "HSTS header" ok || check "HSTS header" missing
grep -q 'lang="ar"' <<<"$home" && check "home page in Arabic" ok || check "home page in Arabic" "no lang=ar"
if grep -qi '^server: .*[0-9]' <<<"$home"; then check "no server version" "version shown"; else check "no server version" ok; fi

pay=$("${CURL[@]}" -D - -o /dev/null "$BASE/pay/RZ-23456789" || true)
grep -qi '^content-security-policy:.*api\.moyasar\.com' <<<"$pay" && check "pay page CSP allows only Moyasar API" ok \
  || check "pay page CSP allows only Moyasar API" "header differs"

if [[ "$BASE" == https://* && "${SMOKE_INSECURE:-false}" != "true" ]]; then
  min_days=${SMOKE_MIN_CERT_DAYS:-14}
  end=$(echo | openssl s_client -servername "$HOST" -connect "$HOST:443" 2>/dev/null | openssl x509 -noout -enddate | cut -d= -f2)
  if [[ -n "$end" ]] && (( ($(date -d "$end" +%s) - $(date +%s)) / 86400 >= min_days )); then
    check "TLS certificate valid >= $min_days days" ok
  else
    check "TLS certificate valid >= $min_days days" "ends $end"
  fi
fi

exit $fail
