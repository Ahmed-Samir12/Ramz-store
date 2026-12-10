# ADR-051: Secrets: where they live, strict production checks, rotation without logging everyone out

- **Status:** Accepted, 2026-12-09 (T8.1). Related: ADR-048 (topology), ADR-050 (release), ADR-021 (sessions).

## Context

Production runs on one VPS with Docker Compose (ADR-048). Secrets: the session and CSRF secrets, three database
passwords, the Redis password, the Moyasar keys and webhook secret, the Resend key, the SSH deploy key. Before T8.1:

- Rotating `SESSION_SECRET` or `CSRF_SECRET` logged every staff member out and broke every open form.
- `TRUST_PROXY=0` in production only logged a warning. Behind Nginx that means the Secure session cookie is never set
  (every login silently fails) and every visitor shares one rate-limit bucket.
- Nothing stopped a production Redis URL without a password.
- There was no written rotation procedure.

## Decision

1. **Where:** only in `0600` env files on each VPS (`/opt/ramz/deploy/env/*.env`) and in the GitHub environment
   secret stores (deploy SSH key and known-hosts line). Never in git, images, logs, chat or tickets. The image scan
   checks every layer for secrets (ADR-049).
2. **Previous secrets:** `SESSION_SECRET_PREVIOUS` and `CSRF_SECRET_PREVIOUS` (optional). The current secret signs,
   both verify (express-session and csrf-csrf both accept a list). They must be at least 32 characters and different
   from the current value. They are removed after 8 hours (the longest session).
3. **Production refuses to start** with `TRUST_PROXY` below 1, with a Redis URL that has no password, and with a
   placeholder secret (`change-me` or `REPLACE`), on top of the earlier rules (https `BASE_URL`, no SMTP, live Moyasar
   keys only with `MOYASAR_ALLOW_LIVE=true`). A refused start leaves customers on the old version (blue/green).
4. **Rotation procedure** per secret in the runbook ("Rotating secrets"). Owner and interval per secret in
   `environment.md`: yearly, at once on a suspected leak, and when someone who knew it leaves.
5. The login and tracking throttle keys are HMACs with the **current** session secret only, so a rotation resets
   those counters once.

## Pros

- A routine rotation logs nobody out; a leak can still log everyone out on purpose (do not set `_PREVIOUS`).
- The two most damaging misconfigurations now fail loudly on the first start instead of silently in production.
- One written procedure per secret; no secret is shared between two roles.

## Cons

- Two more optional settings to understand; forgetting to delete `_PREVIOUS` keeps an old secret valid (low risk:
  it is still a secret; the runbook says to delete it after 8 hours).
- Database and Redis rotation still need a short maintenance window or log everyone out.
- No secret manager (Vault, cloud KMS): the VPS disk is the vault. Root on the VPS means all secrets.

## What can go wrong

- A typo in a new secret makes the app refuse to start: the deploy stops before the switch and customers stay on the
  old version; `ramz.sh logs` names the setting (never the value).
- The VPS disk or a backup of it leaks: every secret leaks. Backups of the database are encrypted separately (T8.2);
  the env files are not in those backups and must be kept by the owner in a password manager.
- A future second proxy hop (a CDN in front of Nginx) needs `TRUST_PROXY=2`, otherwise rate limits key on the CDN's
  address.

## Revisit when

- There is more than one server or more than one person with root: move to a secret manager.
- A CDN or load balancer is added in front of Nginx (`TRUST_PROXY`).
