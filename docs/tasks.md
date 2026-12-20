# Implementation plan

Detailed step-by-step instructions for every task: [build-guide.md](build-guide.md).

Definition of done for every task: code reviewed, tests pass in CI, no secrets committed, the relevant ADR or doc updated, and any new endpoint has validation and an auth rule.

Order: M0, M1, M2, M3, M4 in sequence. M5 and M6 can start once M4 has begun. M7 follows M4. M8 is last.

## M0: Foundation (done 2026-10-30)

- [x] T0.1 Repository and tooling: Node 22.22.2+ or 24.15+ (`.nvmrc`, `engines`), ES modules, npm workspaces, scripts, nodemon for `npm run dev`. `npm run check` runs lint, format check, tests and the client build.
- [x] T0.2 Simple structure (ADR-019): `server.js` starts, `app.js` builds the app, `env.js` and `config.js` hold the settings, `database/` holds Prisma and Redis, modules have routes, controller, service and repository.
- [x] T0.3 Validated configuration: Zod-checked `config/env.js`, `.env.example`, fails fast, production rules, tested.
- [x] T0.4 Local infrastructure: Docker Compose (Postgres 17, Redis 7, separate `ramz_test` database). `/livez` (process) and `/healthz` (Postgres and Redis, 200 or 503).
- [x] T0.5 Lint rules: ESLint and Prettier (no import restrictions since ADR-019).
- [x] T0.6 Test setup: Vitest and Supertest, in-memory stand-ins for unit tests, integration tests gated on `TEST_DATABASE_URL` and `TEST_REDIS_URL`, fake clock helper.
- [x] T0.7 CI: lint, format, type check, tests with Postgres and Redis services, `npm audit` at high severity; Dependabot for GitHub Actions.
- [x] T0.8 Logging and errors: pino with request ids and redaction, typed errors, one error handler, Arabic HTML and JSON error responses.
- [x] T0.9 Security middleware: Helmet with nonce CSP, Redis sessions, CSRF, rate limiter factory, body limits, trust proxy.
- [x] T0.10 Documentation set: this folder, ADR per decision, PR template that asks whether a decision changed.
- [x] T0.11 React client (ADR-018, 2026-11-03): `client/` workspace with Vite, React Router, an API wrapper with CSRF handling, RTL base styles, error boundary, lint and tests; the server became a JSON API that serves the built client.

## M1: Data and identity

- [x] T1.1 Prisma schema and first migration (ADR-017) for categories, services, branches and employees. Customer details are stored as ticket snapshots in T1.2; no reusable Customer model in v1. Test database setup and integration tests.
- [x] T1.2 Workflow models: tickets, payments, refunds, ticket_events, webhook_events, email_outbox, with constraints and indexes: unique `tickets.public_code`, `payments.gateway_id`, `refunds.payment_id`; indexes on `tickets(status, due_at)`, `tickets(employee_id, status)`, `tickets(branch_id, status)`; CHECK constraints and partial indexes added by hand in the migration SQL.
- [x] T1.3 Seed script: 3 categories, 3 branches, sample services. Idempotent seeding. First admin is created separately in T1.4.

- [x] T1.4 Staff authentication: login and logout, argon2id, session regeneration, CSRF re-issue, throttling, generic error messages. Tests: wrong password, lockout, session fixation.
- [x] T1.5 Role middleware for employee and admin. Tests prove employees cannot reach admin routes.
- [x] T1.6 Admin employee management: create, edit, activate and deactivate, branch, capacity, forced password change on first login.

## M2: Catalog and booking

- [x] T2.1 React pages for home, category and service, fed by `GET /api/v1/catalog` and related endpoints. Server code: `modules/catalog/` (public, read-only, ADR-023).
- [x] T2.2 Admin CRUD for categories, service groups, services and branches, including the `form_schema` editor with validation. Server code: `modules/catalog-admin/` (ADMIN only, audited, ADR-023); the module split and the import rule between the two are in ADR-023. The customer form is edited with a visual builder (no JSON textarea), field names are stable, and PER_UNIT services have a locked `quantity` field (ADR-024).
- [x] T2.3 Dynamic booking form (a React component driven by the service form definition), validated on the server from the same schema. No credential fields, warning text, free-text length caps, required email. Must follow the T2.3/T2.5 requirements recorded in ADR-024 (server-computed totals, `quantity` rules, a required checkbox must be ticked).
- [x] T2.4 Branch selection step showing only active branches.
- [x] T2.5 Ticket creation: unpaid ticket, random public code, price and service name snapshots, event row. Also (ADR-024): the total is `unit price x quantity` computed on the server, and the form field definitions are snapshotted in `tickets.details`; the ticket viewer uses the snapshot.
- [x] T2.6 Booking anti-abuse (done 2026-11-29): per-IP limit 20/hour, honeypot (400, nothing saved), per-phone limit 5 unpaid per 30 minutes (429 TOO_MANY_UNPAID_TICKETS), job runner `src/jobs/runner.js`, expiry job every minute (`booking/expiry.job.js`) that cancels, fails PENDING payments and writes `ticket_expired`.
- [x] T2.7 Ticket tracking page by code plus phone, rate limited (done 2026-11-29): `POST /api/v1/track`, `modules/tracking/`, client `/track`. 10 failed lookups per IP and 10 wrong-phone attempts per code per 15 minutes, successes never counted; one 404 `TICKET_NOT_FOUND` for wrong phone and unknown code.

## M3: Payments

- [x] T3.1 Moyasar adapter behind a gateway interface (createPayment with `given_id`, getPayment, verifyWebhook, refund) using Moyasar test keys. "createPayment with given_id not used: the form creates the payment; our id travels in metadata (ADR-027)".
- [x] T3.2 Payment page with the Moyasar embedded form (CSP updated for it) and a return page that only shows the status fetched from the Moyasar API.
- [x] T3.3 Webhook endpoint: constant-time `secret_token` check, re-fetch from the API, deduplication, amount, currency and ticket match, idempotent processing. Mounted before the JSON parser; CSRF-exempt under `/webhooks/`. Tests: wrong token, replayed event, body claiming paid while the API says otherwise.
- [x] T3.4 Payment success transaction: payment paid, ticket `paid_unassigned`, `paid_at` and `due_at` set, event written, then assignment triggered.
- [x] T3.5 Reconciliation job for payments stuck in pending.
- [x] T3.6 Failed or expired payment handling: ticket cancelled, client can start a new booking.
- [ ] T3.7 Launch gate: real browser test of the pay page with the Moyasar sandbox (CSP console clean), then T4.9 and T4.10, then `MOYASAR_ALLOW_LIVE=true`.
- [x] T3.8 More payment methods (ADR-064, 2026-12-13): Apple Pay and STC Pay through the same intents and `settle()`, chosen by the server (`MOYASAR_METHODS`), Apple Pay domain file route, chat button hidden on the checkout. STC Pay proven in the sandbox (API flow).
- [ ] T3.9 Before enabling them live: Moyasar activates STC Pay on the live account; Apple Pay domain registered per hostname and a real-device payment on staging (runbook "Payment methods"). Apple Pay is **not** verified yet.
- [ ] T3.10 Bank transfer (not a Moyasar method): needs its own design (receipt upload, staff check, partial/late transfers) before any code.
- [x] Real service catalog (ADR-065, 2026-12-13): 91 services in `scripts/catalog-data.js`, import script with dry run; applied to development.
- [ ] Client review of the written descriptions, VAT/government-fee wording, and similar-looking monthly items (ADR-065). Then run the import on staging and production.

## M4: Ticket workflow and availability

- [x] T4.1 Ticket state machine module with exhaustive tests of allowed and forbidden transitions.
- [x] T4.2 Presence: availability toggle, heartbeat endpoint, effective status calculation.
- [x] T4.3 Availability queries: open count per employee and a branch availability board.
- [x] T4.4 Assignment service with the branch advisory lock. Test: 20 simultaneous paid tickets never exceed capacity and balance load.
- [x] T4.5 Draining of the unassigned queue when an employee comes online, completes a ticket, and from the sweeper.
- [x] T4.6 Employee dashboard: assigned tickets with a countdown from the server clock, ticket page with the customer's answers, Start and Complete with ownership checks (ADR-036).
- [x] T4.7 Complete action: conditional update and event row (`due_at > now()` in SQL); the completed ticket page shows the WhatsApp notify button (ADR-036).
- [x] T4.8 Admin reassignment with a reason code, original `due_at` kept, audited, race-safe against complete, the sweeper, another admin and a deactivation (ADR-037).
- [x] T4.9 Deadline sweeper with `SKIP LOCKED`; timed-out note includes employee name and ID, or "unassigned" (ADR-033).
- [x] T4.10 Refund worker per ADR-008 (ADR-034: lease, fetch first, `judge()`, backoff, `REFUND_FAILED`) and the admin refund queue (ADR-035: failed refunds of any ticket, timed-out tickets without a refund, retry and queue actions, audited).
- [x] T4.11 Race test: completion and timeout at the same instant produce exactly one outcome (50 races against two sweepers on real Postgres, plus deterministic variants; see ADR-033 update).

## M5: Notifications

- [x] T5.1 WhatsApp click-to-chat link builder (`shared/whatsapp.js`, finished 2026-12-07): normalizes every Saudi mobile spelling through `shared/phone.js` (05x, 5x, 9665, +9665, 009665, spaces, dashes, Arabic-Indic digits), refuses everything else and input over 32 characters; the message (name, service, code, branch; never phone, price, ID numbers or answers) has control and bidi characters stripped. Table-driven tests in `whatsapp.test.js` (62 cases, mutation-checked) and `booking.phone.test.js`.
- [x] T5.2 Notify button (ADR-036) and Mark as notified (ADR-039, done 2026-12-07): `tickets.markNotified` in the single writer (outside `STEPS`), `POST /staff/tickets/:code/notified` (owner only) and `POST /admin/tickets/:ticketId/notified` (audited), idempotent (a second call returns the first notification), `client_notified` event; admin contact view `GET /admin/tickets/:ticketId/contact` (decision 2, audited); separate confirm button on the employee ticket page. Tests: authorization matrix, every non-completed status, double click, 30 rounds of 12 concurrent marks, repository guards mutation-checked.
- [x] T5.3 Reminders (done 2026-12-07, ADR-039 update): the employee dashboard keeps every completed, un-notified ticket (oldest first, "late" after 30 minutes, in text and colour); admin report `GET /admin/reports/notifications` (average, p90, max, outstanding count and oldest 20) and page `/admin/notifications` with contact view and mark action. Partial index `tickets_unnotified_idx`, chosen from EXPLAIN (`plans/m5-t5.3-explain.md`). Custom from/to range added 2026-12-11 (ADR-062).
- [x] T5.4 Email outbox and worker: timeout, refund and booking notices queued in the same transaction as the state change, sent with retries and backoff. Test: a crash between state change and send still yields exactly one email. Done (ADR-040): worker, templates and tests on real Postgres with a mocked provider. Real Resend delivery is NOT verified yet (no account, decision 6).
- [ ] T5.5 Resend adapter with the sending domain verified (SPF and DKIM) and a DMARC record, plus Arabic templates for booking confirmation, timed out and refunded. Bounce and complaint events flagged to admins. **Code done (ADR-041); bounce and complaint handling removed on 2026-12-08 (ADR-044: watched in the Resend dashboard instead). Left open on purpose:** the domain verification (SPF, DKIM, DMARC) and the sandbox send test are manual steps not done yet (no Resend account, decision 6; see `runbook.md`, "Email sending setup").
- [x] T5.6 Booking form collects and validates an email address; bounced addresses are flagged. Done (ADR-041 update): RFC 5321 lengths added to the schema, edge cases tested, flag on the admin open-tickets list and an "email problems" section (masked, full address on request, audited). The bounced flag and the "email problems" section were removed on 2026-12-08 (ADR-044); the validation stays.

## M6: Catalog assistant (rule-based, ADR-043)

Changed on 2026-12-08 (your decision): no language model. The assistant answers from the catalog with fixed rules, in
Arabic or English, free of charge, and stores nothing. Plan: [plans/m6-ai-assistant-plan.md](plans/m6-ai-assistant-plan.md).

- [x] T6.1 Knowledge from the catalog (done 2026-12-08): active categories, groups, services and branches only
      (`chat.repository.js`), prices formatted from integer halalas in Arabic and English, admin text cleaned; cached 60 s,
      rebuilt at once after an admin save (`shared/catalog-cache.js` version bumped after commit; a build that raced a
      commit is not cached). Tests: price formats, cache and race (unit), inactive service/group/category/branch never
      appear and an admin change is seen at once (real Postgres), module boundaries.
- [x] T6.2 `POST /api/v1/chat` (done 2026-12-08): strict body `{ message 1..500, serviceSlug? }`, CSRF and a per-IP
      limit; Arabic normalisation, intents, service scoring, page context, bilingual templates; returns
      `{ lang, text, services, suggestions }`. No write path and no outside call exist.
- [x] T6.3 Guardrails (done 2026-12-08): 60 requests per IP per 10 minutes (the 61st is a 429), 500-character cap, at
      most 3 service links and 2 topics, personal-number and credentials warnings, one metadata-only log line (a test
      proves the message, the page slug and the answer never reach the logs). No budget or provider controls are needed:
      nothing is paid per message.
- [x] T6.4 Chat widget (done 2026-12-08): floating button on public pages, non-modal dialog, `role=log` with
      `aria-live=polite`, Escape returns focus, text-only rendering, links only from the validated `services`, fixed
      fallback on any error, notice against personal data, history in React state only. **Not yet checked with a real
      screen reader or a real phone.**
- [x] T6.5 Evaluation set (done 2026-12-08): 49 cases in `server/test/chat/eval.json`, run in CI; baseline 100%
      recorded in [chat-eval.md](chat-eval.md). **The questions are the developer's, written from the sample catalog**:
      real customer questions from the office are still needed.

## M7: Statistics and dashboards

- [x] T7.1 Stats queries (done 2026-12-08): `modules/statistics/`, definitions in
      [m7-statistics-plan.md](plans/m7-statistics-plan.md): Riyadh periods from the database clock, tickets by
      `paid_at`, collected from PAID payments, refunded only from SUCCEEDED refunds dated by their event, processing
      time and customer wait kept apart, zero-filled buckets. Parameterized SQL only, no customer columns. 18 tests on
      real Postgres with hand-computed results. EXPLAIN on 300,000 tickets and partial indexes added later (ADR-047).
- [x] T7.2 Employee overview (done 2026-12-08): `/staff` shows six personal KPIs and a completed-per-day chart above
      the unchanged ticket lists; `/staff/tickets` added. `GET /api/v1/staff/statistics/overview|trends` take the id
      from the session only; a test proves employee A never sees B's numbers.
- [x] T7.3 Admin overview (done 2026-12-08): `/admin` with KPIs and deltas against the previous period, trends
      (day/week/month), status, money, category and branch charts (Recharts, lazy chunk, ADR-045), operational alerts
      linking to the existing pages. Period presets and a custom range (ADR-047).
- [x] T7.4 Employee performance and availability (done 2026-12-08): sortable table (server whitelist) joined with the
      existing live availability board by id; presence is not recomputed. CSV export with a formula guard (ADR-047).
- [x] T7.5 Personal account `/me` (done 2026-12-08, ADR-046): both roles, inside their own sidebar; name editable,
      email change needs the current password, password change through the existing endpoint; strict body, audit rows,
      per-staff limits. Since ADR-047 a new email is confirmed by a link sent to it.
- [x] T7.6 M7 follow-ups (done 2026-12-08, ADR-047): new company name everywhere, lazy pages and a loader, measured
      statistics indexes, custom range, CSV export, admin employees pages, email change confirmed by a link.

## M8: Hardening and release

- [x] T8.1 Security review against an OWASP ASVS checklist and fixes. **Done 2026-12-09:**
      [security-review.md](security-review.md) (ASVS 5.0 L2, money threat model, T3.7 sandbox checklist), ADR-051,
      ADR-052. Fixes with tests: bundled payment form and strict pay CSP (H5, checked in a real browser), one explicit
      admin gate, route-inventory test (68 routes), 72 h temporary passwords, admin 2-hour idle timeout, previous
      secrets for rotation, production refuses `TRUST_PROXY=0` and Redis without a password, redaction names,
      `/healthz` no-store and limit, admin employees limit, exact argon2. **Not done here:** T3.7 itself (staging,
      sandbox cards) and an outside penetration test.
- [x] T8.2 Backups and a tested restore. Hourly encrypted dumps off-site, restore drill (CI and 300k tickets),
      payment reconciliation after a restore, deploy/backup lock (ADR-053). Not done: a drill on the real VPS and bucket
      (needs the provider choice).
- [x] T8.3 Monitoring and alerts. Job heartbeats, 15 kinds of alert rule checked every minute, Telegram and email,
      dead-man's switch, a runbook entry per rule in docs/alerts.md (ADR-054). Not done: real bot, mailbox and outside
      monitor (your accounts).
- [x] T8.4 PDPL work: privacy notice (including the email provider), retention job, data deletion procedure.
      **Done 2026-12-09 (ADR-055):** customer export and erase by ticket code + phone (`ramz.sh customer-data`, admin
      only, audited, refused while anything is open, money records kept), monthly agreements anonymised after 24
      months, retention checked on a restored backup copy (300,000 tickets: the first run anonymised exactly 10,000 of 117,025 due, open tickets and payment totals unchanged). **No privacy notice on the site:** the owner removed the
      drafted `/privacy` page and booking notice line (accepted risk, ADR-055).
      **Still open (owner):** a lawyer's review: whether a notice is required, periods, transfers abroad
      ([privacy-lawyer-notes.md](privacy-lawyer-notes.md)).
- [x] T8.5 End-to-end test of the full journey in staging with sandbox payments.
      **Done locally 2026-12-10 (ADR-056), not on staging:** `npm run e2e` (Playwright, 6/6 against the Moyasar
      sandbox: book, pay with 3-D Secure, employee completes and notifies, tracking, refused 3-D Secure, automatic
      refund, admin screens), a local load test (k6, 300,000 tickets, fake Moyasar on a `.test` host) and four
      resilience drills. At the target rates nothing failed; the latency targets were missed on this computer (disk
      14 flushes/s, 4 shared CPUs) and are **NOT VERIFIED** until the load test runs on the staging VPS.
      **Still open:** webhook delivery from Moyasar (T3.7, needs staging), the load test on server hardware (your OK),
      F21 (Redis down makes requests hang instead of failing fast).
      **Checks 2026-12-10 (after the T8.8 work):** server 1455/1455 in the normal zone and in `America/Los_Angeles`
      (F23 not seen again), client 362/362, `npm audit --omit=dev` 0 vulnerabilities. Image built and scanned
      (`deploy/ci/scan.sh`): passed; 0 npm findings, no secrets, 9 Debian base findings without a published fix
      (accepted, listed in security.md). Docker cleaned up afterwards.
- [ ] T8.6 Production deployment: Dockerfile (non-root), TLS, reverse proxy, secrets handling, staging environment, rollback plan.
      **Repository side done 2026-12-09 (ADR-048, ADR-049, ADR-050, plan: [m8-release-plan.md](plans/m8-release-plan.md)):**
      multi-stage image (non-root, read-only, no npm), `deploy/` compose for one Hostinger VPS with Nginx + certbot,
      owner/app/backup database roles, explicit migrations, blue/green `deploy.sh` with smoke test and rollback,
      maintenance switch, CI image build + boot test + Trivy + SBOM, release workflow with staging and an approval gate.
      **Still open (owner, go-live checklist):** buying and installing the two VPS, DNS, the first certificate, GitHub
      environments and secrets. Nothing was run on a real VPS yet.
- [x] T8.7 Runbook and handover: manual refund, adding a service or branch, responding to alerts.
      **Done 2026-12-11:** runbook "Office procedures" (add a service, a branch, an employee, someone leaves, money
      returned by hand, daily/weekly/monthly routine; each step checked against the code) and three stale lines fixed;
      responding to alerts stays in [alerts.md](alerts.md); [go-live-checklist.md](go-live-checklist.md) with owner
      and check per line; [handover.md](handover.md); non-functional requirements in requirements.md (F7, availability
      only proposed). Findings F1-F4, F8, F10-F12 checked against the code and their status written in the plan.
      Nothing here ran on a server: every server step is a checklist line.
- [ ] T8.8 Final look. **Part 1 done 2026-12-10 (ADR-057):** admin and employee dashboards redesigned (floating brand
      sidebar that collapses to icons with tooltips and remembers the choice; one header card with greeting, avatar,
      date, period and last update; KPI cards with icon tones and a change pill only from real comparison data; money
      figures as a compact strip; compact alerts with severity word, icon and action; softer charts); drawer focus bug
      from M7 fixed; homepage "من نحن", "ماذا يقول عملاؤنا؟" (empty state: there are no real reviews) and a closing call
      to action. Checked in the browser at 1440, 768 and 375 px with a local preview database of fake tickets
      (`ramz_design`, not committed). **Still open (part 2):** favicon and app icons, meta and Open Graph, 500 and
      maintenance pages, print styles, stale-chunk recovery (F6), Lighthouse, full keyboard pass, contrast check of
      every token pair.
      **Reviews (ADR-058), 2026-12-10:** customer review form (verified by ticket code + phone, completed tickets only),
      admin approval page, approved reviews on the homepage, dev-only sample cards; erase covers reviews.
      **Refund close by hand (ADR-059, F24), 2026-12-10:** admin action for a failed refund that can never succeed.
      **Part 2 (ADR-060), 2026-12-10:** favicon, app icons, web manifest, meta description and Open Graph (og:image and
      og:url wait for the final domain), per-page descriptions; stale-chunk reload after a deploy (F6); Nginx
      "unavailable" page for 502/504 and a clear app message; print styles (tracking page printed to PDF and checked);
      reduced motion now stops endless animations; keyboard pass of the public pages, phone menu and staff drawer
      (fixed: Tab escaped the open menu and drawer); contrast of 25 token pairs (fixed: review stars); screenshots at
      320/375/768/1024/1440 of home, category and tracking for the PR (not committed; no sideways scroll at any width).
      **Lighthouse 13.8.0 mobile, measured on this laptop against the production build served by Express (no
      compression, busy machine):** accessibility 100, best practices 100, SEO 100 on /, /track, /review, /c/student;
      performance 33 / 44 / 72 / 69. A direct measurement in the same browser at 4x CPU slowdown showed the longest
      task at about 180 ms and the page ready in about 0.5 s, so the Lighthouse performance figure mostly reflects the
      machine and the missing compression (Nginx compresses in production). **Performance NOT VERIFIED:** rerun on
      staging behind Nginx (needs your OK). Admin and employee pages were not run through Lighthouse (they need a
      login); their keyboard pass covered the drawer only.

## After M8

- [x] Branch hours per weekday, shown in Arabic 12-hour time (ADR-061), 2026-12-11. Storage, expand-only migration
      with a safe backfill, zod rules, server-side formatting for the booking page, admin table and chat assistant,
      admin weekday editor. Server tests 1471/1471 (unit and integration), client 386/386 (and new editor tests), ESLint,
      Prettier and client build pass; Playwright e2e 6/6. Checked in a browser on the e2e database: booking page,
      admin table, editor (save, live and server refusal), free-text branch, chat answers in Arabic and English. **Still open:** enter the real hours of each branch (the seed hours are samples);
      re-enter the hours of any branch still on free text (local: `test-branch`); contract step (drop
      `working_hours`) in a later release.
- [x] Performance audit and sidebar collapse fix (ADR-063), 2026-12-11. `docs/performance/audit.md` and `results.md`;
      chart resize throttle, chart chunk preload, `usePolling` replaced-loop fix, tests. **Follow-ups (open):**
- [x] Customer service requests and removal of required documents (ADR-066), 2026-12-18, branch
      `feat/customer-service-requests`. Additive migration `20261218100000_service_requests`, module
      `service-requests`, public form at the end of each category page (2026-12-19; first built per group), admin queue/detail/create-from-request reusing the
      service editor, manual WhatsApp with an audited "sent" confirmation, retention and privacy script coverage,
      documents removed from editor, admin API, service page, homepage, chat widget and assistant. **Still open:**
      owner decisions in ADR-066 (retention period, phone-only identity, privacy notice); the contract step (drop
      `required_docs_ar`) is cancelled by ADR-067.
- [x] Required documents for the 91 services, shown as information (ADR-067), 2026-12-20, branch
      `feat/required-documents`. Lists and sources in `server/scripts/catalog-documents.js`; field back in the admin
      API and editor, public API, service page and assistant; the import fills empty lists only. **Still open:** the
      client approves the lists (48 partly official, 22 our own suggestion); an owner and a date for the regular
      review; run the import on the VPS after the release (`sudo ./ramz.sh import-catalog <admin email> --apply`).
- [ ] PERF-1 Rewrite `succeededRefundsIn` (statistics) to reach payments by primary key and add a partial index on
      `refunds (created_at)` for SUCCEEDED/MANUAL, proven with `EXPLAIN (ANALYZE, BUFFERS)` on `ramz_perf` and the
      statistics integration tests (audit M1). Then measure pool wait on the first dashboard load (M3).
- [ ] PERF-2 Make `deploy/ci/realistic-dataset.sql` model refunds like the app (payment stays PAID, event carries
      `refundId`) so future measurements of M1 are honest (audit L6); re-run the restore drill afterwards.
- [ ] PERF-3 Measure on the VPS: server start time (audit L5), p95 of the six overview endpoints, and decide on
      `random_page_cost` for SSD with before/after plans.
