# ADR-048: Hosting and topology: one Hostinger VPS, Docker Compose, Nginx, blue/green

- **Status:** Accepted, 2026-12-09 (T8.6). Your decision: "Use recommendations, but I'll host the system on a
  Hostinger VPS with Nginx". Plan: [m8-release-plan.md](../plans/m8-release-plan.md), sections 2 and 14.
- **Related:** ADR-049 (image, roles), ADR-050 (release process), ADR-042 (retention), ADR-016 (Redis).

## Context

Nothing could be deployed (review H8). One office with three branches: a few hundred tickets a day at most, staff on
office networks, customers on phones. Background jobs (expiry, sweeper, refunds, emails, retention, reconcile) must
always run, so scale-to-zero platforms do not fit. Money moves, so every deploy must be reversible.

## Decision

1. **One KVM VPS at Hostinger** (production) and a **second, smaller one for staging**. Docker Engine + Compose v2.
   Everything is in `deploy/`: `compose.yml` (production), `compose.staging.yml` (overrides), `nginx/`, `postgres/`,
   `env/*.example`, `deploy.sh`, `smoke.sh`, `maintenance.sh`. Suggested size: 2 vCPU, 8 GB RAM (the memory limits in
   compose add up to about 3 GB with both colours running during a switch).
2. **Nginx 1.28** in a container is the only thing with published ports (80, 443). TLS from Let's Encrypt with a
   **certbot** container (webroot challenge, `renew` every 12 h); Nginx reloads itself every 6 h to pick up a renewed
   certificate. TLS 1.2/1.3, no session tickets, unknown host names dropped (`return 444`, `ssl_reject_handshake`).
   `X-Forwarded-For` is overwritten with the client address; the app runs `TRUST_PROXY=1`. A coarse per-IP flood
   guard (20 r/s, burst 80) sits in front of the app's own Redis limits. Access log is JSON, without query strings,
   with ticket codes masked (same rule as the app).
3. **Postgres 17 and Redis 7 run in containers on the same VPS** (Hostinger has no managed Postgres), on a Docker
   network with `internal: true` and no published port. Redis has a password, AOF every second and `noeviction`.
4. **Blue/green with one VM:** two compose services `app-blue` and `app-green` (profiles, one running at a time). The
   deploy script starts the idle colour, waits for `/healthz`, rewrites `state/nginx/upstream.conf` and reloads Nginx
   gracefully, runs the smoke test, then stops the old colour with SIGTERM (it drains requests and jobs, ADR-042 B3).
   Every job is already safe with two instances (`SKIP LOCKED`, conditional updates, advisory locks), so the ~30 s
   overlap is harmless.
5. **Maintenance switch:** a flag file Nginx checks on every request; it answers 503 with an Arabic page and
   `Retry-After`, **except `/webhooks/`**, which keeps reaching the app.

## Pros

- Cheap, explicit, reproducible: the same files run staging and production, and CI runs them too (`boot-test.sh`).
- No vendor lock-in: moving to another VM (for example one in Saudi Arabia) is "copy `deploy/`, restore a backup".
- Measured: 0 failed requests while switching blue -> green and back, with a client polling (boot test).

## Cons and what can go wrong

- **Single machine = single failure domain.** A VPS loss means restore from the offsite backup (RTO target 2 h,
  ADR-053). No automatic failover.
- **We patch the OS, Docker, Postgres and Redis ourselves** (unattended security upgrades on the host; image digests
  bumped by Dependabot).
- **Data location (PDPL):** as far as we know Hostinger has no data centre in Saudi Arabia. Customer data then sits
  abroad: a legal question for your lawyer before launch (T8.4). The design does not depend on the provider.
- **Docker publishes ports past `ufw`:** only Nginx publishes; the Hostinger panel firewall should allow 22, 80 and 443
  only.
- **Nginx needs the upstream host to exist when it starts** (no active health checks in open-source Nginx). After a
  VPS reboot it may restart a few times until the app container is up (`restart: unless-stopped`). The deploy script
  starts Nginx after the first app on a new server.
- **Certificate renewal is a moving part** (certbot + periodic reload). Expiry is monitored (T8.3) and checked by the
  smoke test (>= 14 days).
- **An old browser tab** may ask for a lazy chunk that the new version no longer has (ADR-047 open item); handled in
  T8.8.

## Revisit when

More than one VM is needed (load or availability), the lawyer requires hosting in the Kingdom, or a managed Postgres
with point-in-time recovery becomes available at the chosen provider.
