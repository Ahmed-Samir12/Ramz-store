# Plan: M8 hardening and release (T8.1 to T8.8)

Written 2026-12-09 on branch `feat/m8-release` (from `origin/main` `44b2c6f`). **Phase 1 only: nothing is built yet.**
**Your decisions (Hostinger VPS, Nginx, recommendations elsewhere) are in section 14 and override the recommendations below.**
Every "state" line below was checked against the code on that commit, not against `tasks.md`. Decisions marked
**DECIDE** are yours (hosting, money, privacy, legal wording, cost); my recommendation is given with each, but nothing
that depends on them is built before you answer.

## 0. Baseline (before any change)

Local machine: Windows 10, Node 26.13.1 (CI and the image use Node 24 from `.nvmrc`), npm 12.2.3, Postgres 17 and
Redis 7 from `docker-compose.yml`.

| Check                                  | Result                                                                                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                               | OK, 0 vulnerabilities. **Warning:** npm 12 blocked the `argon2@0.45.2` install script (not in root `allowScripts`); argon2 still loads its bundled prebuilt binary (tests pass). Finding F11                                    |
| `npm run lint` (server + client)       | Clean                                                                                                                                                                                                                           |
| `npm run format:check`                 | 73 files flagged on Windows only: the repo stores LF, `core.autocrlf=true` checks out CRLF, Prettier wants LF. `prettier --check --end-of-line auto .` is clean. Environment, not code (F12)                                    |
| `npm run typecheck -w server`          | Clean                                                                                                                                                                                                                           |
| `npm test` (real Postgres and Redis)   | Server: **82 files, 1350 tests, all pass** (634 s). Client: 41 files, 340 tests, **1 failed** in the full run (`StaffDashboard.test.jsx`, a 5 s wait hit 5075 ms); the same file alone passes 8/8 in 10.8 s. Timing flake (F13) |
| `npm run build` (client)               | OK in 2.7 s. `index` 239 kB (75 kB gzip); `charts` 457 kB (129 kB gzip, lazy, admin only)                                                                                                                                       |
| `npm run audit:deps` (`--omit=dev`)    | 0 vulnerabilities                                                                                                                                                                                                               |
| `npm audit` (all, including dev tools) | 0 vulnerabilities                                                                                                                                                                                                               |

## 1. Current state vs missing

### 1.1 Review of 2026-12-05 (production readiness), checked against the current code

The review document itself is not in the repository; the findings below are the ones named in the M8 brief.

| Id  | Finding                                                                                 | State today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H5  | Payment form from a CDN with empty SRI                                                  | **Still open, and worse than reported.** `PaymentForm.jsx` loads `https://cdn.jsdelivr.net/npm/moyasar-payment-form@2.3.1/dist/moyasar.umd.min.js` with `SCRIPT_SRI = ''`, but the pay-page CSP in `security-headers.js` allows only `https://cdn.moyasar.com`. Under the production CSP the browser blocks the script, so **the form cannot load and no customer can pay**. Also: the npm package (already a pinned client dependency) ships `moyasar.umd.js`, not `.umd.min.js`; the CDN file name has never been checked against it. Dev mode hides all of this (Vite serves pages without our CSP). |
| H6  | Customer can pay only from the browser session that booked                              | **Still true** (`payments.controller.js` `ownCode`: `req.session.bookings` holds the last 5 codes). Impact is bounded by the 30-minute unpaid expiry: a customer who loses the cookie (other device, in-app browser from WhatsApp, Redis restart) must book again. **DECIDE (Q8).**                                                                                                                                                                                                                                                                                                                     |
| H8  | Nothing to deploy; `prisma` is a devDependency but `postinstall` runs `prisma generate` | **Still true.** No Dockerfile, no production compose, no proxy, no deploy workflow. `server/package.json` `postinstall: prisma generate` with `prisma` in devDependencies, so `npm ci --omit=dev` fails or skips generation; and `database/prisma.js` imports `../generated/prisma/client.ts` at run time (Node type stripping), so the generated client must exist in the image. To be proven with a real production install in T8.6.                                                                                                                                                                  |
| M   | Log redaction of `currentPassword`, `newPassword`, `temporaryPassword`, `passwordHash`  | **Still open.** `shared/logger.js` redacts `password` and `password_hash` only. Bodies are not logged today, so this is defence in depth, not a known leak.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| M   | Temporary passwords never expire                                                        | **Still open.** `mustChangePassword` has no time limit; no `temporary_password_expires_at` column.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| M   | No admin idle timeout                                                                   | **Still open.** Sessions are 8 h from the last save (`SESSION_HOURS = 8`, `rolling: false`), no idle rule. Careful: staff screens poll in the background, so "idle" must ignore polling (see T8.1).                                                                                                                                                                                                                                                                                                                                                                                                     |
| M   | Single session secret                                                                   | **Still open.** `session.js` passes one secret; `csrf.js` `getSecret` returns one. Rotation logs everyone out today.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| M   | `/healthz` public and uncached                                                          | **Still open.** Mounted before `noStore` and before every limiter; answers `{ checks: { database, redis } }` (up/down only, no error text).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| M   | Audit log detail                                                                        | Partly addressed since (ADR-039, ADR-046, ADR-047 add audit rows). To be checked route by route in the T8.1 matrix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| M   | `TRUST_PROXY=0` only warns in production                                                | **Still open** (`server.js`). Behind a proxy that means: no `Secure` cookie is ever set (login silently fails) and every visitor shares the proxy's rate-limit bucket.                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### 1.2 Other things found while reading (not in the review)

- **F1 Dependabot watches GitHub Actions only**, not npm (`.github/dependabot.yml`). `security.md` implies otherwise. **FIXED:** npm, Docker and Compose are watched too (status checked in the code 2026-12-11, T8.7).
- **F2 `argon2` uses a caret range** (`^0.45.2`) in `server/package.json`; every other dependency is exact. The lock file
  pins it, but the rule "exact versions" is broken. **FIXED:** exact `0.45.2` (status checked in the code 2026-12-11, T8.7).
- **F3 CI does not run `npm run typecheck`** (already noted in the M6 findings; still true in `ci.yml`). **FIXED:** `ci.yml` runs `npm run typecheck -w server` (status checked in the code 2026-12-11, T8.7).
- **F4 `server/.env.example` has `ramz_dev_password`** while `docker-compose.yml` uses another local password, so a
  fresh copy of the example cannot reach the local database. **Still open** (status checked in the code 2026-12-11, T8.7): local setup only, not a release item; in the handover.
- **F5 No `client/public/`**: no favicon, app icons, web manifest; `index.html` has no meta description or Open Graph. **FIXED 2026-12-10 (ADR-060)**; og:image/og:url wait for the final domain.
- **F6 After a deploy an old tab fails to load a lazy chunk** (open item of ADR-047). Real with every deploy. **FIXED 2026-12-10 (ADR-060)**: one guarded reload.
- **F7 `requirements.md` has no non-functional requirements** (the brief mentions them). I will propose a short NFR
  list in T8.7 from the targets you approve here (RPO, RTO, availability, latency), not invent them now. **FIXED 2026-12-11:** in requirements.md; availability is a proposal for the owner.
- **F8 Admin employee routes have no limiter of their own** (open item of ADR-047; T8.1). **FIXED:** 30 writes per 15 minutes per admin (status checked in the code 2026-12-11, T8.7).
- **F9 Webhook limit is 300 per 15 minutes per IP.** Moyasar sends from a few IPs; a refund wave plus payments is far
  below that for 3 branches, but the 429 would make Moyasar retry, not lose events. Kept, documented.
- **F11 npm 12 blocks argon2's install script** (`allowScripts` lists only Prisma). It works because the package
  bundles prebuilt binaries; the image build must prove the same on Linux, or allow the script explicitly. **Decided:** `allowScripts` sets argon2 to `false` on purpose; the prebuilt binary works in the Linux image (T8.5 image scan and boot test) (status checked in the code 2026-12-11, T8.7).
- **F12 Prettier on Windows** flags every CRLF checkout. Fix: `.gitattributes` with `* text=auto eol=lf` so a local
  `npm run check` matches CI. **FIXED:** `.gitattributes` with `eol=lf` (T8.6) (status checked in the code 2026-12-11, T8.7).
- **F13 Client tests are timing-sensitive under load** (one 5 s wait failed in the full run, passes alone). T8.5
  looks at the slow set-up instead of raising timeouts.
- **F10 `monthly_package_agreements` hold name, phone and email and have no retention rule** (open since ADR-042;
  product decision, Q15). **FIXED:** same 24 months as tickets (Q15, T8.4) (status checked in the code 2026-12-11, T8.7).
- Good news, verified: no DDL at run time (only `pg_advisory_xact_lock`), so a DML-only database role works; every job
  is already safe with two instances (conditional updates, `SKIP LOCKED`, advisory locks); shutdown drains jobs.
- **F14 (found in T8.1, fixed) Admin routes were protected by mount order.** The employees router is mounted first at
  `/api/v1/admin` and its `router.use(guards)` runs for every admin path, so removing another router's own guard
  went unnoticed. Fixed with one explicit gate in `app.js`; the route-inventory test checks the result.
- **F15 (found in T8.1, open) ESLint 9 is out of support** (npm deprecation notice). Dev tool only. Own PR later.
- **F16 (found in T8.1, fixed) The live-Moyasar-key rule had no test.** Test added in `config.test.js`.
- **F13 update (T8.1): cause found and fixed for the two dashboard tests.** The charts (Recharts) are a lazy chunk;
  the first test that showed a chart paid for compiling it (about 3 s alone, about 25 s in the full run, so it timed
  out). Both dashboard test files now compile the chart chunk and the page once in `beforeAll`. Result: that test went
  from 3.1 s to 0.5 s, and the full client suite passed twice in a row (341/341).
- **F17 (found in T8.1, open, not reproduced) One run of 10 time-related integration files in `TZ=America/Los_Angeles`
  had 7 refund-worker failures.** Eight later runs (the same 10 files three times, refunds alone, refunds paired with
  each of the 9 other files) all passed, in Los Angeles time and in local time. The output of the failed run was not
  saved, so the cause is unknown. Leases are 10 minutes, so a slow run does not explain it. Watch for it in CI and save
  the output if it happens again (refund money logic: do not ignore it).
- **F18 (found in T8.2, open, not reproduced) Two odd test runs while Docker was busy.** In the T8.2 check run (the
  boot test was building images at the same time) the server suite had 1 failure of 1383 and the client suite reported
  only 35 files / 263 tests instead of 41 / 341. The output was cut to the summary lines, so the failing test and the
  missing files are unknown. Reruns right after, with no code change: server 1383/1383, client 341/341. Next time:
  keep the full output, and do not run the suites while the boot test runs.
- **F19 (found in T8.5, decided: keep) Booking creates an UNPAID ticket before payment.** The owner asked whether a
  ticket should exist only after payment, so an attacker cannot create many unpaid tickets. Analysis: Moyasar needs a
  server-side record of what is paid for (the intent, ADR-030) before the card form, so "create after paying" only
  moves the rows to a "pending checkout" table that an attacker can fill the same way; the real protection is the
  limits already in place (20 bookings/hour per address, 5 unpaid per phone, cancelled after 30 minutes, honeypot,
  never shown to staff or counted in statistics). Options offered: go straight to payment with tighter limits; a
  pending-checkout table (rewrites the payment path before launch); keep it. **Owner (2026-12-10): keep the flow as
  it is.** Revisit if unpaid tickets per day grow far beyond paid ones (alert idea for after launch).
- **F20 (found in T8.5, fixed) `.prettierignore` had `client/dist` and `sbom` joined into one line** (`client/distsbom`,
  T8.6), so neither was ignored. Split again; `e2e/report` and `e2e/results` added.
- **F21 (found in T8.5, open) With Redis down, requests hang instead of failing fast.** Resilience drill D: bookings
  waited past the probe's 3 s timeout while Redis was stopped (sessions and the rate limiter queue commands until it
  returns); back 4 s after Redis. Fix idea: a short command timeout / no offline queue for the session store and the
  limiter, then a clear 503. Not release-blocking (Redis on the same VPS, recovers by itself). Own PR later.
- **F22 (found in T8.5, fixed) The fake dataset's ticket codes were not valid codes** (hex has 0 and 1, which the code
  alphabet excludes), so no dataset ticket could ever be tracked. Codes now map each hex digit to an allowed letter.
- **F23 (found in T8.5, open, not reproduced) The email claim race test once claimed 4 of 5 rows.** Full server run
  in `TZ=America/Los_Angeles`, right after Docker Desktop was restarted: "two claimers at once never get the same row"
  got 4 claims instead of 5 in one of its 30 rounds (no duplicate claim: the safety property held). The normal run
  before it passed 1442/1442; five reruns of the file in Los Angeles time (150 rounds) all passed. Idea checked and
  not supported: Prisma fills `next_attempt_at` with the app's clock and the claim uses the database clock, but the
  Windows clock was measured 2 ms behind the database, which makes rows due earlier, not later. Next time: log the
  row's `next_attempt_at` and `now()` when the assertion fails. **Rerun 2026-12-10 17:32 UTC** (PowerShell, Node confirmed
  `America/Los_Angeles`, UTC-8): 90 files, 1455/1455 passed, including this test. Still not reproduced; left open
  as a watch item, not a release blocker (the safety property never failed).
- **F24 (found 2026-12-10, FIXED same day by ADR-059: you chose an admin action) A failed refund that can never
  succeed had no way out.**
  The admin page said "هناك مشكلة في الاسترجاعات". Cause, checked in the data: NOT a Moyasar fault and not a code bug.
  (a) Dev database `ramz`: refunds 1 and 2 (tickets RZ-7YZ3NVB5, RZ-JZGHYNGT) are sandbox payments from 1-2 Dec,
  made before ADR-030 (3 Dec) moved the link to our id at the end of the Moyasar description. The worker fetched
  them, found no id of ours, and stopped (`GATEWAY_PAYMENT_MISMATCH`): the safety rule of ADR-034 doing its job.
  (b) Preview database `ramz_design`: refund 121 is a fake ticket from the design-preview script with an invented
  Moyasar id; its 24 h deadline passed, the timeout job queued a refund, Moyasar's sandbox answered "no such
  payment" (`GATEWAY_PAYMENT_NOT_FOUND`). Production cannot have either kind of row. The gap: "retry" only repeats
  the same check, and there is no audited admin action "refunded by hand outside the system / close without
  refund". If a real refund ever lands here (money returned by bank transfer, a payment removed at Moyasar), it
  stays REFUND_FAILED and the critical alert fires every check. Decide before go-live: add that action (with a
  required note, admin only, audited) or handle such cases in the database by runbook.
- **F25 (found 2026-12-10, open, not a release blocker) One 243 KB main script and one 62 KB stylesheet.**
  Lighthouse estimates about 93 KB of JavaScript and 49 KB of CSS unused on the home page. With compression this is
  roughly 75 KB + 12 KB over the wire. Splitting the dashboard CSS and the shared components out of the public bundle
  would help slow phones. Revisit after the staging Lighthouse run.
- **Deviation (T8.5):** the plan said the refund-path fixture would be a staging-only script guarded by a database name
  containing `staging`. Built instead: a local `ramz_e2e` database, and the guard accepts only names ending in `_e2e`
  or `_test`, so no staging or production database can ever be emptied by it. Running the suite against staging is
  not supported (it would need the staging database password on a laptop); webhook delivery stays NOT VERIFIED (T3.7).
- **Testing note (T8.1):** in Git Bash on Windows, `TZ=...` never reaches Node (MSYS drops it); Node silently uses the
  local zone. Run time-zone tests from PowerShell (`$env:TZ = 'America/Los_Angeles'`) or in CI (Linux).
- **Deviation (T8.1):** `/healthz` still returns `database` and `redis` as up/down (plan said status only): the
  deploy script and the monitors need to know which one is down; no error text is returned.

### 1.3 Release-gap list, ranked by risk

| #   | Risk class    | Gap                                                                                                                          | Task      |
| --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1   | Money         | Pay page cannot load the Moyasar form under the production CSP; no SRI (H5)                                                  | T8.1      |
| 2   | Money         | T3.7 sandbox launch gate never run (3DS, mada, failures, refunds in a real browser)                                          | T8.1/T8.5 |
| 3   | Money         | No alert on `refund_failed`, `expiry_paid_payment_unmatched`, amount mismatch, stuck reconcile: money can sit stuck silently | T8.3      |
| 4   | Money         | After a database restore, payments and refunds made after the restore point exist at Moyasar but not here                    | T8.2      |
| 5   | Data exposure | `TRUST_PROXY` misconfiguration only warns (cookies, rate limits)                                                             | T8.1      |
| 6   | Data exposure | Temporary passwords never expire; no admin idle timeout; one session secret                                                  | T8.1      |
| 7   | Data exposure | Redaction list misses the password-change field names                                                                        | T8.1      |
| 8   | Data exposure | No privacy notice, no deletion/export procedure, backup retention not aligned with ADR-042                                   | T8.4/T8.2 |
| 9   | Data exposure | Dependabot not on npm; no image scan; no SBOM                                                                                | T8.6/T8.1 |
| 10  | Downtime      | Nothing to deploy (H8): no image, proxy, TLS, compose, CI/CD, rollback                                                       | T8.6      |
| 11  | Downtime      | No job heartbeats: a dead refund or email worker is invisible                                                                | T8.3      |
| 12  | Downtime      | Stale chunk after deploy (F6)                                                                                                | T8.8      |
| 13  | Data loss     | No backups at all; no restore ever tested                                                                                    | T8.2      |
| 14  | Other         | No E2E test, no load numbers, no resilience drills                                                                           | T8.5      |
| 15  | Other         | Final look: icons, meta, privacy/maintenance/500 pages, Lighthouse, keyboard pass                                            | T8.8      |
| 16  | Other         | Runbook "Production notes" empty; no handover                                                                                | T8.7      |

## 2. Infrastructure design (DECIDE: Q1 to Q4)

### 2.1 Where it runs

| Option                                                      | Pros                                                                                        | Cons / what goes wrong                                                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. One VM + Docker Compose** (recommended)                | Cheapest; everything explicit and reproducible; same compose for staging; no vendor lock-in | You own OS patching, disk, Docker updates; one machine is one failure domain (RTO = rebuild time)                                                             |
| B. Managed container platform (Cloud Run, App Service, ...) | No OS to patch; rolling deploys built in                                                    | Background jobs need an always-on instance (scale-to-zero breaks the sweeper and refunds); fewer providers in KSA; harder to reason about egress IPs and cost |
| C. Kubernetes                                               | Standard for many services                                                                  | Far too much for one app and one office                                                                                                                       |

**Region and PDPL (not legal advice; your lawyer confirms):** the data is personal data of people in Saudi Arabia
(names, phones, emails, form answers). The PDPL and its transfer regulation allow transfers abroad only under
conditions; hosting **inside the Kingdom** removes that question for the database and backups. Options to check for
price and availability at the time of purchase: Google Cloud Dammam (`me-central2`), Oracle Cloud Jeddah/Riyadh,
Alibaba Cloud via SCCC (Riyadh), STC Cloud; AWS has announced a Saudi region (verify it is open). GCC (Bahrain, UAE,
Qatar) is cheaper in some cases but is a transfer abroad.
**Processors outside KSA we already depend on:** Moyasar (Saudi), **Resend (US)** for customer emails (name, email,
ticket code leave the Kingdom), and any error tracker / uptime monitor / log service. These go into the privacy notice
(T8.4) and need your lawyer's view.

### 2.2 Postgres (DECIDE: Q2)

| Option                                                                     | Backups / PITR                                                    | Upgrades                              | Cost                            | Risk                                                                                |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------- |
| **Managed Postgres in the same region** (recommended if offered in-region) | Automatic daily + PITR (typically 7 days), tested by the provider | Provider-run, scheduled               | Higher (roughly 2-4x a VM disk) | Vendor-specific restore steps; still need our own logical dump offsite              |
| Postgres 17 container on the VM                                            | Ours: nightly `pg_dump` + WAL archiving (WAL-G) to object storage | Ours (major upgrades by dump/restore) | Lowest                          | Our scripts are the only thing between us and data loss; disk-full stops everything |

Either way we keep **our own encrypted logical dump offsite** and a **restore drill** (T8.2): a provider backup we
never restored does not count.

### 2.3 Reverse proxy (DECIDE: Q3): **Caddy recommended**

- Caddy: automatic TLS issue and renewal, HTTP/2 and 3, gzip/zstd, one short config file, active health checks for
  two upstreams. Con: smaller ecosystem than Nginx; certificate state lives in a volume (lose it and we re-issue,
  rate limits apply).
- Nginx + certbot: very well known; two moving parts (renewal cron, reload hook); more config to get wrong.
- Either way: `TRUST_PROXY=1` (exactly one hop); a cloud load balancer in front makes it 2.

### 2.4 Redis role

| Data in Redis                  | Lost on restart without persistence                                                                          | Acceptable?                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Sessions (`rz:sess:`)          | Staff log in again; a customer's `bookings` list is gone (cannot pay an unpaid ticket from that browser, H6) | For staff yes; for a customer mid-payment no -> keep persistence on |
| Rate limits (`rz:rl:`)         | Counters reset (an attacker gets a fresh window once)                                                        | Yes                                                                 |
| Login throttle, daily counters | Reset                                                                                                        | Yes, rare                                                           |

Production Redis: AOF `everysec` on a volume, `requirepass` (or an ACL user), `maxmemory` with `noeviction` (evicting
sessions or counters silently is worse than an error), no published port.

### 2.5 Deploys with one app instance (DECIDE: Q4)

- **Stop/start:** honest downtime of about 10-20 s per deploy (SIGTERM drain up to 10 s, then boot). Webhooks during
  that time get a connection error and Moyasar retries; reconciliation catches the rest.
- **Blue/green on one VM (recommended):** start the new container next to the old one, wait for `/healthz`, Caddy
  switches upstreams, old one gets SIGTERM and drains. Near-zero downtime. Safe because every job is already
  two-instance safe (`SKIP LOCKED`, conditional updates, advisory locks) and sessions live in Redis. It requires
  **expand/contract migrations** (2.7). Cost: two copies run for ~30 s (memory), and the old tab problem (F6).
- With two permanent instances nothing in the code changes; the pool (10 each) counts double against Postgres
  `max_connections`, and the in-process catalog cache is per instance (60 s staleness on the other, already
  documented).

### 2.6 Container design (T8.6)

- `Dockerfile` (multi-stage), base `node:24-bookworm-slim@sha256:<digest>` pinned by digest (recorded in an ADR,
  bumped by Dependabot's `docker` ecosystem).
  1. `build`: `npm ci` (all deps; `postinstall` generates the Prisma client), `npm run build -w client`.
  2. `prod-deps`: `npm ci --omit=dev --ignore-scripts --workspace server` (no Prisma CLI, no client deps; argon2
     ships prebuilt binaries, to be proven), then copy `server/src/generated` from `build`.
  3. `runtime`: `gcr.io/distroless/nodejs24-debian12:nonroot@sha256:<digest>` (no shell, no package manager, fewer
     CVEs) or `node:24-bookworm-slim` as user `node` if distroless proves awkward; app files read-only, `USER nonroot`,
     `HEALTHCHECK` through a tiny `node scripts/healthcheck.js` (no curl in distroless), `NODE_ENV=production`,
     `UV_THREADPOOL_SIZE=8`.
  4. `migrate`: `build` stage plus `prisma migrate deploy` as entrypoint; run as a one-off container with the DDL role.
- **Resolving H8:** keep `prisma` a devDependency (the CLI and its engines never reach the runtime image); production
  installs use `--ignore-scripts` and copy the generated client. Plain `npm ci --omit=dev` on a bare machine becomes
  documented as unsupported, and **CI builds the image and boots it against Postgres and Redis** (proof, not a claim).
- PID 1: compose `init: true` (Docker's bundled tini) so SIGTERM reaches Node and zombies are reaped.
- Root filesystem read-only, `tmpfs: /tmp`, `cap_drop: [ALL]`, `security_opt: no-new-privileges:true`.
- `.dockerignore`: `.env*`, `node_modules`, `.git`, `docs`, tests, `email-preview`, coverage. No secret ever in a
  layer; checked with `docker history` and a Trivy secret scan.
- CI: Trivy image + filesystem scan (fail on HIGH/CRITICAL with a fix available), SBOM in CycloneDX with
  `npm sbom` (built into npm, no new dependency) and Trivy for the OS layer, uploaded as artifacts.
- **Database roles (least privilege):** `ramz_owner` owns the schema and runs migrations (DDL); `ramz_app` has only
  `SELECT, INSERT, UPDATE, DELETE` on tables and `USAGE, SELECT` on sequences, via `ALTER DEFAULT PRIVILEGES` so new
  tables are covered; `ramz_backup` has `pg_read_all_data` for dumps. A SQL bootstrap script creates them. A test
  connects as `ramz_app` and proves `CREATE TABLE` and `DROP` are refused. Never auto-migrate at boot.
- `deploy/compose.prod.yml`: `caddy`, `app` (blue/green as two services or one service scaled), `postgres` and
  `redis` only if Q2 says "on the VM"; networks `edge` (caddy <-> app) and `data` (`internal: true`: app <-> postgres,
  redis); only Caddy publishes 80/443; `restart: unless-stopped`; memory and CPU limits; `json-file` logging with
  `max-size: 20m, max-file: 5`; named volumes. `deploy/compose.staging.yml` overrides: Moyasar **test** keys, own
  domain, own database, `X-Robots-Tag: noindex`, basic auth at Caddy.

### 2.7 Release process

- Tags `vMAJOR.MINOR.PATCH`; image tags `vX.Y.Z` and `sha-<short>`; deploys reference the **digest**.
- Workflow `release.yml`: on a tag, run all checks, build, scan, SBOM, push to GHCR (private), deploy to the
  `staging` environment, run the smoke test, then wait for **manual approval** on the `production` environment
  (required reviewer: you). Secrets live only in the GitHub environment store; nothing is printed.
  Note: environment protection rules on a **private** repository need a paid GitHub plan (Q13).
- Deploy script on the VM (`deploy/deploy.sh <digest>`): pull, run `migrate` (DDL role), start green, wait for
  readiness, switch Caddy, smoke test, drain blue. On a failed smoke test: switch back.
- **Rollback rule:** every migration must be runnable by the previous app version (expand/contract: add columns
  nullable, backfill, switch code, drop in a later release). A rollback is "deploy the previous digest", never
  "migrate down". Prisma has no down migrations; we do not write them.
- Smoke test (`scripts/ops/smoke.sh`): `/livez`, `/healthz`, home page, `GET /api/v1/catalog`, `GET /api/csrf`, one
  CSP header check on `/pay/RZ-...`, TLS expiry > 14 days.
- **Maintenance switch:** a file flag Caddy checks; it serves a static Arabic maintenance page with 503 and
  `Retry-After` for everything **except `/webhooks/moyasar`** while the app is up (or 503 to it while the app is
  down, so Moyasar retries; reconciliation is the backstop).

## 3. Config and secrets

- A full **environment matrix** (`docs/environment.md`): name, required in dev/test/staging/prod, example, owner,
  rotation period. Today's variables: `NODE_ENV, PORT, BASE_URL, LOG_LEVEL, TRUST_PROXY, DATABASE_URL, DATABASE_SSL,
REDIS_URL, SESSION_SECRET, CSRF_SECRET, CLIENT_DIST_DIR, MOYASAR_PUBLISHABLE_KEY, MOYASAR_SECRET_KEY,
MOYASAR_WEBHOOK_SECRET, MOYASAR_ALLOW_LIVE, RESEND_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO, SMTP_*`, plus process-level
  `UV_THREADPOOL_SIZE`. New ones from this plan: `SESSION_SECRET_PREVIOUS`, `CSRF_SECRET_PREVIOUS` (optional),
  alert-channel settings (after Q6), `MIGRATE_DATABASE_URL` (migrate container only).
- Fail fast at boot (extend `env.js`): **production refuses `TRUST_PROXY=0`** (decision: fail, not warn: a broken
  cookie or a shared rate-limit bucket is worse than a refused start); production requires `REDIS_URL` with a
  password; production refuses `sk_test_` keys unless `STAGING=true` is set (so test keys cannot run in production by
  accident) - to confirm.
- Secrets on the VM: one `0600` env file per environment owned by root, written by the deploy job from GitHub
  environment secrets. Pros: simple, no extra service. Cons: readable by root and by `docker inspect`. Alternative
  (Docker secrets as files + `_FILE` variables) is safer against `docker inspect` but adds code; I recommend the env
  file for launch.
- Generation: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` (already in the
  runbook).
- **Rotation:**
  - `SESSION_SECRET`: express-session accepts a list (first signs, all verify). Add `SESSION_SECRET_PREVIOUS`; rotate,
    wait 8 h (session life), remove the previous one. Nobody is logged out.
  - `CSRF_SECRET`: tokens are short-lived and bound to the session; csrf-csrf takes an array of secrets for
    validation (to verify in the installed version); same two-step rotation, else every open form gets one
    `CSRF_INVALID` and the client retries once (already built).
  - DB password: create the new password on the role, update env, blue/green deploy, done (Postgres has no "two
    passwords"; the switch is atomic per connection).
  - Redis password: ACL with two users during the switch.
  - Moyasar secret key: new key in the dashboard, deploy, revoke old. Webhook secret: Moyasar has one secret per
    webhook; to rotate without loss, accept **old or new** for a short window (constant-time compare against both).
  - Resend key: create new (sending only), deploy, delete old.
  - Periods: proposal 12 months for all, immediately on staff departure or suspected leak.

## 4. Security review (T8.1)

- `docs/security-review.md`: **OWASP ASVS 5.0, Level 2**, chapter by chapter (V1 encoding, V2 validation and
  business logic, V3 web frontend, V4 API, V6 authentication, V7 sessions, V8 authorization, V9 tokens (n/a mostly),
  V11 cryptography, V12 TLS, V13 configuration, V14 data protection, V15 secure coding and dependencies, V16 logging
  and errors). Each line: status (pass / fixed in this PR / accepted risk with owner / n/a) and evidence (file and
  line, test name, or command output).
- **IDOR matrix as a test:** a route-inventory test walks the Express router stack and fails if any route is missing
  from a table that says, for each of anonymous, customer-with-code, employee, other employee, admin, what the answer
  must be. Then it calls each cell. A new route without an entry turns CI red.
- Fixes already known (each with a regression test): H5 (self-host the form), TRUST_PROXY fatal, redaction names,
  `/healthz` no-store + limiter + status only, temporary-password expiry (proposal 72 h), admin idle timeout
  (proposal 30 min idle for admins, counting only requests the user makes, not background polling; employees keep
  8 h), session and CSRF previous secrets, admin employees limiter (F8), Dependabot for npm and Docker, exact
  `argon2` version, typecheck in CI.
- Business-logic abuse to test: booking spam (limits exist: prove), payment replay and webhook replay, amount
  tampering, refund double-spend, ticket-code guessing (code space 32^8 with limits: compute the expected guesses),
  enumeration through `/track` (same 404 for wrong phone and unknown code: prove timing is not a side channel either).
- **Money threat model** (table in the review): forged webhook (token + re-fetch), replayed webhook (dedupe + conditional
  updates + re-fetch), amount tampering (intent locks the amount server-side; webhook compares amount and currency),
  double refund (lease + fence + Moyasar refuses a second full refund; the remaining ms window stays an accepted
  risk), wrong-branch money (H1 lock), deadline races (T4.11 tests). Each row gets the test that proves it.
- **Payment page (H5):** copy `moyasar.umd.js` and `moyasar.css` from the pinned `moyasar-payment-form@2.3.1`
  (integrity already pinned in `package-lock.json`) into the build at `/vendor/moyasar/2.3.1/` by a small Vite step;
  CSP on `/pay/...` becomes `script-src 'self'`, `style-src 'self'`, `connect-src 'self' https://api.moyasar.com`,
  `form-action 'self' https://api.moyasar.com` plus whatever the browser proves is needed for 3DS; verify in a real
  browser (form renders, zero CSP violations, posts and redirects with a sandbox card) on a production build.
  Fallback if Moyasar's form loads more code at run time: pin hashes and allow exactly those origins.
- **T3.7 manual sandbox checklist** in `docs/t3.7-sandbox-checklist.md`: mada, Visa, Mastercard, 3DS success, 3DS
  fail, abandon, webhook down (block it at Caddy), late payment after expiry, duplicate charge, refund; a table with
  expected outcome (ticket status, payment rows, refund rows, email rows, logs) and empty "actual" and "date"
  columns you fill on staging. I cannot run it against your staging.

## 5. Backups and recovery (T8.2)

> **As built (2026-12-09, ADR-053):** the owner chose hourly dumps without WAL archiving (RPO 1 h). Everything else
> below was built as written; the drill numbers are in ADR-053 and the runbook drill log.

- What: Postgres (all data). Configuration: the compose files and Caddyfile are in git. Secrets: **not** backed up in
  plain text; their recovery is "re-issue from the provider dashboards" (documented per secret). Redis: not backed up
  (sessions and counters; see 2.4).
- How: managed PITR if Q2 = managed; otherwise WAL-G continuous archiving + nightly base backup. **Plus in all cases**
  a nightly `pg_dump -Fc` with the `ramz_backup` role, encrypted with `age` (public key on the server, private key
  offline with you), copied to object storage in a second location, retention 35 daily + 12 monthly.
- **Retention vs ADR-042:** a backup can hold data the retention job already removed. With 12 monthly copies, the
  longest a removed record survives is 12 months after removal. The privacy notice must say so; alternatively keep
  monthly copies for 3 months only. **DECIDE (Q7).**
- **Targets to approve (Q7):** proposal **RPO 15 min** (WAL/PITR) or **24 h** (dump only); **RTO 2 h**.
- **After any restore: money reconciliation.** Payments, refunds and webhooks after the restore point exist at
  Moyasar but not here. A script lists Moyasar payments since the restore time (API, read-only) and compares them with
  our `payments` rows; differences are a manual list for the admin. This is the 3 a.m. step nobody remembers.
- **Restore drill** (`scripts/ops/restore-drill.sh`, runs in a container): fetch the latest dump, restore into a
  scratch database, check `prisma migrate status`, row counts per table against the dump's catalog, every constraint
  valid, a fixed set of queries (statistics overview, open tickets, refund queue), record the duration. Run it here
  on a realistic dataset (300k tickets, like the M7 EXPLAIN) and write the real numbers into the runbook and the ADR.

## 6. Monitoring and alerts (T8.3)

> **As built (2026-12-09, ADR-054):** the recommended design (in-app evaluator, Telegram and email, outside monitor
> with a dead-man's switch). Error rate, p95 and refused webhooks are counted in app memory instead of from logs
> (logs stay on the VPS, Q5). Backup age, disk and certificate are read through a read-only mount and from Nginx.
> Backup age threshold is 3 h (hourly backups, ADR-053), not 26 h.

- Endpoints: `/livez` (process only, cheap) and `/healthz` (DB and Redis, 2 s timeouts, already) stay; `/healthz`
  gets `no-store`, a limiter and a status-only body.
- **Job heartbeats:** a `job_runs` table (name, last_started_at, last_success_at, last_error_at, last_error_code),
  written by `jobs/runner.js` (additive migration). Postgres rather than Redis: survives a Redis restart and is in the
  backup.
- **Alert evaluator (recommended design):** one job that runs SQL rules every minute and sends to the channel you
  choose, plus an **external uptime monitor** that checks `/healthz` and TLS expiry and receives a
  **dead-man's-switch** ping from the evaluator (if the app or the evaluator dies, the outside service alerts).
  Alternative: Prometheus + Alertmanager + Grafana (+ Loki) on the VM: standard and powerful, but four more services
  to run and secure for one office. Alternative: a hosted observability SaaS: data leaves the Kingdom (logs contain no
  personal data by design, but still a processor). **DECIDE (Q5, Q6).**
- Error tracking: (a) none at launch, error logs with request ids + an error-rate rule (recommended: no new processor,
  no new dependency); (b) Sentry SaaS with PII scrubbing (new dependency, data abroad); (c) self-hosted GlitchTip (a
  whole extra stack). ADR either way.
- Alert rules (each documented with meaning, severity, three diagnostic commands, fix):
  `refund_failed` / REFUND_FAILED tickets; tickets `PAID_UNASSIGNED` over 15 min; webhook `webhook_bad_token` spike and
  5xx on `/webhooks`; job failure or stale heartbeat (expiry, assignment drain, timeout sweeper, refund worker, email
  worker, retention, reconcile); `email_outbox` FAILED rows and oldest PENDING age; amount mismatch /
  `expiry_paid_payment_unmatched`; DB connections near the pool limit (10 per instance); disk space; certificate
  expiry; backup failure or age > 26 h; error rate and p95 latency (from the request log line, which gets a
  `responseTime`).
- Logs: JSON to stdout, Docker `json-file` rotation; shipping to a log service is optional (Q5).

## 7. PDPL and privacy (T8.4) - not legal advice

- Verify retention against a **restored backup copy** (run the retention job there, check counts).
- Customer request procedure: export (`scripts/ops/customer-data.js --export --code RZ-...` with phone check) and
  erase (same anonymisation as the retention job, early). Kept: payments, refunds, ticket events and the audit log
  (money records and who-did-what; the period is for your lawyer and accountant to confirm). Every run writes an
  audit row.
- Arabic privacy page `/privacy` and cookie statement (session and CSRF cookies only, no analytics, no third-party
  cookies on our pages; Moyasar's form runs on our page and talks to Moyasar). Processors: Moyasar, Resend (US),
  hosting provider, monitoring if any. Retention periods generated from `retention.policy.js` values, so the page
  cannot drift from the code (a test compares them).
- A visible note in the docs: **the text must be reviewed by a qualified Saudi lawyer before launch.** Also for the
  lawyer: breach notification duty and timeline, whether a DPO / records of processing are needed, transfers to
  Resend.

**As built (2026-12-09, ADR-055):** the script is `server/scripts/customer-data.js`, run as
`ramz.sh customer-data export|erase CODE ADMIN_EMAIL [--yes]` (phone asked on the terminal). Agreements use the
same 24 months (Q15). **No privacy page or notice:** built, then removed at the owner's request (accepted risk). Retention was checked on a restored backup copy by the large drill (2026-12-10: 117,025 due, first run anonymised 10,000 in 45 s, open tickets and payments unchanged)
(`deploy/ci/restore-drill-large.sh ramz-migrate:ci ramz:ci`). Lawyer questions: [privacy-lawyer-notes.md](../privacy-lawyer-notes.md).

## 8. Final look (T8.8)

Audit every page at 320, 375, 768, 1024, 1440 px in RTL with Playwright screenshots (attached to the PR, not
committed): spacing, type scale, focus and hover states, skeletons, empty and error states, long Arabic text, Arabic
digits policy (one rule everywhere), validation messages, button states. Add favicon, app icons, web manifest, meta
description and Open Graph per page, 500 and maintenance pages, print styles for the ticket and tracking pages,
`prefers-reduced-motion` everywhere (exists only in some files today), stale-chunk recovery (F6). Dark mode only if
you approve (Q11; I recommend no). Lighthouse mobile on a production build: targets performance >= 90,
accessibility >= 95, best practices >= 95, SEO >= 90, measured and reported as they are. jsx-a11y clean, keyboard
pass of the customer journey and of staff/admin workflows, contrast check of every token pair.

## 9. End-to-end, load and resilience (T8.5)

- Playwright suite (`e2e/`, any `BASE_URL`): browse -> book -> pay with the sandbox 3DS test card -> employee sees the
  ticket -> start -> complete -> mark notified -> tracking shows the status; refund path with a **staging-only SQL
  script** that moves `due_at` into the past (guarded: refuses unless the database name contains `staging` or
  `ramz_test`); admin views. Payment steps skip unless sandbox keys are present. Creates and removes its own data.
  New dev dependency `@playwright/test` (ADR, pinned). I cannot run it against your staging: run instructions in the
  runbook. Locally it runs against the production-mode container (payment steps skipped without keys).
- Load (k6 through its Docker image, no npm dependency) against a **local** production-mode container with 300k
  tickets: booking burst, track lookups, webhook burst with real signatures (a local fake Moyasar API answers the
  re-fetch), concurrent assignment. Targets for a 3-branch office (proposal): 20 bookings/s burst with p95 < 500 ms,
  50 track lookups/s p95 < 300 ms, 0 errors other than designed 429s. Expected bottlenecks: pool of 10, argon2 gate,
  per-IP limiter. Never against Moyasar, Resend, your staging or production without your explicit OK.
- Drills (local): kill the app mid-request and mid-job; stop Postgres 60 s; stop Redis; record behaviour and recovery
  time.

## 10. Go-live checklist and handover (T8.7)

`docs/go-live-checklist.md`, each line with owner and a verification command or screenshot: domain and DNS, TLS,
Resend domain (SPF, DKIM, DMARC; closes T5.5), Moyasar live account, webhook URL and secret, T3.7 results,
`MOYASAR_ALLOW_LIVE` decision (yours; I never set it), first admin (`scripts/create-staff.js`), branches and services
entry, employee onboarding, backup and restore drill result, each alert fired once, privacy notice published and
lawyer-reviewed, rollback rehearsed on staging, on-call contact, first-week routine (daily: alerts, refund queue,
notifications report, email FAILED rows; weekly: Resend bounces, backups, disk). The runbook's empty "Production
notes" is replaced with tested procedures (manual refund, add a service or branch, respond to each alert).

## 11. ADRs this work adds (next free number 048)

048 hosting and topology; 049 container and migration roles; 050 secrets and rotation; 051 payment-form self-hosting;
052 backups, RPO and RTO; 053 monitoring, alerts and error tracking; 054 privacy and customer requests; 055 release
process; 056 E2E and load tooling (Playwright, k6). Each: context, decision, pros, cons, what can go wrong, revisit
when.

## 12. Order of work

1. **T8.6** container, compose, proxy, CI/CD, staging: every later proof (real CSP, restore, load, E2E) needs the
   production-mode image.
2. **T8.1** security review and fixes, including the payment page (gap 1 is a launch blocker).
3. **T8.2** backups and restore drill (needs the image and the roles).
4. **T8.3** monitoring and alerts (needs heartbeats migration and the evaluator).
5. **T8.4** PDPL (needs the restored copy from T8.2).
6. **T8.5** E2E and load: **moved before T8.8** (change from the brief): the Playwright set-up is reused for the
   screenshot audit of T8.8, and its tests then guard the visual changes.
7. **T8.8** final look.
8. **T8.7** runbook, go-live checklist, handover (last: it documents what exists).

One commit per task (`T8.x: ...`), `npm run check` + typecheck + audit green before each. No push to `main`, no force
push. One PR at the end.

## 13. Questions for you (answers needed before Phase 2)

1. **Q1 Hosting:** provider and region (KSA recommended), and monthly budget.
2. **Q2 Postgres:** managed in-region (recommended if offered) or container on the VM?
3. **Q3 Proxy:** Caddy (recommended) or Nginx + certbot?
4. **Q4 Deploys:** blue/green on one VM (recommended) or stop/start with ~15 s downtime?
5. **Q5 Error tracking and logs:** none at launch + log rules (recommended), Sentry SaaS, or self-hosted GlitchTip?
   Ship logs anywhere?
6. **Q6 Alert routing:** Telegram bot, email, WhatsApp (paid API), SMS? Who is on call?
7. **Q7 Targets:** RPO 15 min or 24 h; RTO 2 h; backup retention 35 daily + 12 monthly or shorter?
8. **Q8 H6:** accept "pay only from the booking browser" for launch (recommended, with a clear message), or add
   "pay with code + phone"?
9. **Q9 Secret rotation:** add `*_PREVIOUS` secrets (recommended, small)?
10. **Q10 Session rules:** temporary password valid 72 h; admin idle timeout 30 min (polling ignored); employees 8 h?
11. **Q11 Dark mode:** no (recommended)?
12. **Q12 Registry:** GHCR private (recommended)?
13. **Q13 GitHub plan:** is the repository private, and on which plan (manual approval on environments)?
14. **Q14 Dependabot:** add npm (grouped weekly) and Docker ecosystems (recommended)?
15. **Q15 `monthly_package_agreements` retention:** same 24 months as tickets?
16. **Q16 New dev tools:** `@playwright/test` as a dev dependency, k6 and Lighthouse run from Docker/npx only
    (no dependency)?
17. **Q17 Staging:** a second small VM or the same VM with a separate compose project? (Separate VM recommended: a
    staging mistake cannot touch production data.)

## 14. Decisions (2026-12-09)

Your answer: "Use recommendations, but I'll host the system on a **Hostinger VPS** with **Nginx**." What that fixes:

| Q   | Decision                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | **Hostinger KVM VPS** (yours). One VM, Docker Compose. Staging: a second small VPS (Q17).                                                                                                                                                                                          |
| Q2  | **Postgres 17 in a container on the VPS** (Hostinger offers no managed Postgres). Backups are ours. **Changed 2026-12-09 (owner): hourly encrypted `pg_dump` off-site, no WAL archiving: RPO 1 h** (T8.2, ADR-053).                                                                |
| Q3  | **Nginx** (your choice instead of Caddy) in a pinned container, TLS from Let's Encrypt through a **certbot** container (webroot challenge), renewal twice a day, Nginx reloaded after a renewal. Certificate expiry is monitored (T8.3) because renewal is now a moving part.      |
| Q4  | Blue/green on the VPS: the deploy script starts the new container, waits for `/healthz`, rewrites the Nginx upstream include and runs `nginx -s reload` (graceful), then drains the old one. Nginx open source has no active health checks: the script does them before switching. |
| Q5  | No error-tracking service at launch; error logs with request ids and log-based alert rules. Logs stay on the VPS (rotated).                                                                                                                                                        |
| Q6  | Alert channel: **Telegram bot + email** (recommendation). Bot token and chat id are secrets you create; until they exist the evaluator logs alerts only.                                                                                                                           |
| Q7  | RPO 1 h (was 15 min, see Q2), RTO 2 h, backups 35 daily + 3 monthly (shorter monthly keeps removed personal data at most ~3 months in backups).                                                                                                                                    |
| Q8  | H6 accepted for launch, with a clear Arabic message on the pay page when the browser is not the booking one.                                                                                                                                                                       |
| Q9  | `SESSION_SECRET_PREVIOUS` and `CSRF_SECRET_PREVIOUS` supported.                                                                                                                                                                                                                    |
| Q10 | Temporary password valid 72 h; admin idle timeout 2 h (background polling does not count); employees 8 h as today. **Changed 2026-12-09: 30 min -> 2 h (owner).**                                                                                                                  |
| Q11 | No dark mode.                                                                                                                                                                                                                                                                      |
| Q12 | GHCR private registry.                                                                                                                                                                                                                                                             |
| Q13 | Unknown: the workflow uses a `production` environment with required reviewers; if the plan does not allow it on a private repository, the deploy job stays manual (`workflow_dispatch`) and that is written down.                                                                  |
| Q14 | Dependabot for npm (grouped, weekly) and Docker.                                                                                                                                                                                                                                   |
| Q15 | `monthly_package_agreements`: same 24 months as tickets.                                                                                                                                                                                                                           |
| Q16 | `@playwright/test` as a dev dependency; k6 and Lighthouse only through Docker/npx.                                                                                                                                                                                                 |
| Q17 | Staging on a separate small VPS.                                                                                                                                                                                                                                                   |

**Consequences you must know (not decided by me):**

- **Data location (PDPL).** As far as I know Hostinger has **no data centre in Saudi Arabia** (check the location list
  in hPanel when you buy). Hosting abroad makes the database, backups and logs a **transfer of personal data outside
  the Kingdom**. That is a question for your lawyer before launch, and the privacy notice (T8.4) must name the country.
  If the lawyer says data must stay in KSA, the same compose files run unchanged on a Saudi VM; only the host changes.
- **Offsite backups** need a second place that is not the VPS (a VPS loss must not take the backups with it). Any
  S3-compatible bucket works; the dumps are encrypted before they leave the VPS, so the bucket provider sees only
  ciphertext. Which provider is a cost decision for you at go-live; the scripts take an endpoint and keys from env.
- **Docker and the VPS firewall:** ports published by Docker bypass `ufw`. Only Nginx publishes ports (80, 443);
  Postgres and Redis are on an internal network with no published port. Hostinger's panel firewall should also allow
  only 22, 80 and 443.
