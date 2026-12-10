# M8: hardening and release (T8.1–T8.8)

Branch `feat/m8-release` → `main`, 12 commits, one per task or task part. Plan, findings and decisions table:
[m8-release-plan.md](m8-release-plan.md). Start reading at [handover.md](../handover.md); opening to customers
follows [go-live-checklist.md](../go-live-checklist.md). Decisions: ADR-048 to ADR-060.

## What changes

| Task | What                                                                                                                                                                                                                                                                                   | ADR      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| T8.6 | Non-root read-only image, Docker Compose for one VPS (Nginx + certbot), owner/app/backup database roles, blue/green `deploy.sh` with smoke test and rollback, maintenance switch, CI image build + boot test + Trivy + SBOM, release workflow with a staging step and an approval gate | 048–050  |
| T8.1 | Security review against OWASP ASVS 5.0 L2 and fixes: payment form served from our origin, one guard for every admin path, route inventory test, 72 h temporary passwords, 2 h admin idle logout, secret rotation without logging everyone out                                          | 051, 052 |
| T8.2 | Hourly encrypted `pg_dump` off-site (`age`), restore and restore drill, Moyasar reconciliation list after a restore                                                                                                                                                                    | 053      |
| T8.3 | Job heartbeats, an alert check every minute, Telegram and email, outside dead-man switch                                                                                                                                                                                               | 054      |
| T8.4 | Customer data export and erase (ticket code + phone), retention for monthly agreements; no privacy page (owner's decision, lawyer review pending)                                                                                                                                      | 055      |
| T8.5 | Playwright end-to-end journey, local load test (k6 in Docker), four resilience drills, image scan evidence                                                                                                                                                                             | 056      |
| T8.8 | Dashboard redesign; customer reviews with admin approval; phone menu and homepage look; admin "close by hand" for a refund that can never succeed; icons, link previews, stale-chunk reload, "unavailable" page, print, keyboard and contrast fixes                                    | 057–060  |
| T8.7 | Runbook office procedures, go-live checklist, handover, non-functional requirements                                                                                                                                                                                                    | -        |

**Migrations (4, all additive, expand only):** `20261209110000_job_runs_and_alerts`,
`20261209120000_agreement_anonymized_at`, `20261210100000_customer_reviews`, `20261210120000_refund_manual_close`
(adds the `MANUAL` refund status; a CHECK makes it impossible without who, when and a note). Rollback to the previous
image needs no database change.

## What does not change

Booking, payment and webhook contracts; ticket states except one new path (REFUND_FAILED → REFUNDED, by an admin,
audited); assignment; deadlines; the refund rule "fetch first, never twice" (ADR-034).

## Security

- Full review in [security-review.md](../security-review.md); fixes listed in [security.md](../security.md) "T8.1".
- Every admin route goes through one guard (`requireStaff`, `requirePasswordChanged`, `requireAdmin`) and is listed
  in `test/route-inventory.test.js`; new routes (reviews, refund close) added there.
- New admin actions are CSRF-protected, rate limited and written to the audit log. Customer data leaves only with
  ticket code + phone.
- Production refuses live Moyasar keys unless `MOYASAR_ALLOW_LIVE=true` (owner only; never set in this work), refuses
  `TRUST_PROXY=0` and a Redis URL without a password.
- No secret in the repository; `deploy/env/*.example` only.

## Checks

| Check                                         | Result                                                                                                               | When / commit                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Server tests on real Postgres + Redis         | 90 files, **1455/1455**                                                                                              | 2026-12-10, 85109e8 (server unchanged since) |
| Same in `TZ=America/Los_Angeles` (PowerShell) | **1455/1455**                                                                                                        | 2026-12-10                                   |
| Server lint, typecheck                        | clean                                                                                                                | 2026-12-10                                   |
| Client tests                                  | 47 files, **377/377**                                                                                                | 2026-12-10, efc3255                          |
| Client lint (jsx-a11y on), build              | clean, build OK                                                                                                      | 2026-12-10                                   |
| Prettier                                      | clean (only an untracked local file outside git)                                                                     | 2026-12-11                                   |
| `npm audit --omit=dev`                        | 0                                                                                                                    | 2026-12-10                                   |
| Migration drift (`prisma migrate diff`)       | empty                                                                                                                | 2026-12-10                                   |
| Image scan (Trivy) + SBOM                     | 0 npm findings, no secrets; 9 Debian findings with **no fix** (below)                                                | 2026-12-10                                   |
| End-to-end, Moyasar sandbox, Chromium         | **6/6** in 2.7 min                                                                                                   | ADR-056                                      |
| Restore drill, 300k tickets                   | restore 40 s, total 45 s                                                                                             | 2026-12-10                                   |
| Load test (laptop)                            | 0 unexpected answers; **p95 targets missed** (booking 10.2 s, tracking 970 ms, webhook 2.9 s against 500/300/500 ms) | ADR-056                                      |
| Resilience drills                             | app kill: back 12 s after start; Postgres stop: 503, back in 2 s; Redis stop: requests **hang** (F21), back in 4 s   | ADR-056                                      |
| Lighthouse mobile (laptop, no compression)    | accessibility, best practices, SEO **100**; performance 33–72 (not trusted, see NOT VERIFIED)                        | ADR-060                                      |
| Contrast, 25 token pairs                      | all text pairs ≥ 4.5:1; stars fixed to 3.63:1                                                                        | ADR-060                                      |

CI on this PR is the final check of the merged state.

## Accepted risks

- 9 Debian base-image findings with no published fix (zlib1g CRITICAL `will_not_fix`; gzip, libacl1, libsystemd0,
  libudev1, libtinfo6, ncurses-base, ncurses-bin, perl-base HIGH). The scan gate fails as soon as a fix exists.
- RPO 1 hour (hourly dumps, no WAL archiving); RTO 2 hours; one VPS is one failure domain.
- No error-tracking service (logs and alert rules only).
- No privacy notice page; lawyer review pending.
- An unpaid ticket exists before payment (F19); the pay page works only in the booking browser (H6).
- A refund closed by hand is the admin's statement; the system cannot check it.
- Open findings, none blocking: F4, F9, F15, F17, F18, F21, F23, F25 ([handover.md](../handover.md)).

## NOT VERIFIED

- Anything on a real server: there is no VPS, domain, certificate, Resend account or live Moyasar account yet.
  Nginx configuration is checked by the CI boot test only.
- Moyasar sandbox payment in a real browser on staging and webhook delivery (T3.7).
- **Load targets** on the staging VPS (missed on the laptop; required go-live line).
- **Lighthouse performance** behind Nginx on staging.
- Real email delivery through Resend (T5.5).
- An outside penetration test.

## Screenshots

Home, category and tracking pages at 320, 375, 768, 1024 and 1440 px, plus the tracking page printed: attached below
(not committed). No page scrolls sideways at any width.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
