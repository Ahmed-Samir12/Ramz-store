#!/usr/bin/env bash
# Maintenance switch (T8.6): `deploy/maintenance.sh on|off|status`. While on, Nginx answers 503 with the Arabic
# maintenance page for everything EXCEPT /webhooks/ (Moyasar keeps being processed while the app runs). No reload needed:
# Nginx checks the flag file on every request.
set -euo pipefail
cd "$(dirname "$0")"
FLAG=state/nginx/maintenance.on
case "${1:-status}" in
  on) touch "$FLAG" && echo "maintenance ON" ;;
  off) rm -f "$FLAG" && echo "maintenance OFF" ;;
  status) [[ -f "$FLAG" ]] && echo "maintenance ON" || echo "maintenance OFF" ;;
  *) echo "usage: maintenance.sh on|off|status" >&2; exit 2 ;;
esac
