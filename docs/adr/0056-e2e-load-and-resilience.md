# ADR-056: End-to-end tests in a real browser, a local load test, resilience drills

- **Status:** Accepted, 2026-12-10 (T8.5). Related: ADR-030 (payment intents), ADR-042 (jobs), ADR-047 (the 300k
  dataset), ADR-051 (container image), ADR-053 (restore drill).

## Context

Every module had unit and integration tests on a real Postgres, but nothing had ever clicked through the site the way a
customer does: book, pay on Moyasar's form with 3-D Secure, come back, track; an employee taking the ticket; the
automatic refund of a ticket nobody finished. The Moyasar form, the return page and the browser cookies are only tested
in a browser. Nothing had measured the app under a burst either, or what a customer sees when the app, Postgres or
Redis dies.

Rules from the owner: real payments only in Moyasar's **sandbox** (`sk_test_`), never load against Moyasar, Resend,
staging or production, and no new dependency without an ADR.

## Decision (the owner chose each option on 2026-12-10)

1. **Playwright** (`@playwright/test` 1.65.2, pinned, root devDependency) with its own Chromium, in `e2e/`.
   `npm run e2e` builds the client, starts the real server on port 3100 against a separate database **`ramz_e2e`** and
   Redis db 5, and runs six tests one after another (`e2e/tests/journey.spec.js`):
   1. a customer books and pays with Moyasar's sandbox card, 3-D Secure passed;
   2. the employee sees the ticket, starts it, finishes it, opens WhatsApp (`wa.me/966…`) and confirms the customer
      was told;
   3. tracking shows "مكتمل" (completed);
   4. 3-D Secure refused: "لم تتم عملية الدفع" (not completed), the ticket stays unpaid;
   5. a paid ticket past its deadline is timed out and **refunded in the sandbox** by the real jobs;
   6. every admin screen opens with no error answer, no console error and no browser exception.
      About 3 sandbox payments per run, against the owner's own sandbox account (keys from `server/.env`).
2. **Fixtures with a guard** (`server/scripts/e2e-fixtures.js`): `setup` creates the database if needed, applies the
   migrations, empties every table and creates one branch, employee, admin, category and service with a random password
   (written to `e2e/.state.json`, git-ignored, deleted at the end); `teardown` empties it again. It refuses any database
   whose name does not end in `_e2e` or `_test`, and any Moyasar key that is not `sk_test_`
   (`server/test/e2e-fixtures.guard.test.js`). The deadline of the refund test is moved by `expire-due`, which changes
   one ticket of the e2e service only.
3. **A fake Moyasar for the load test only** (`deploy/ci/load/fake-moyasar.mjs`, no dependencies). New setting
   `MOYASAR_API_BASE`: missing means the real `https://api.moyasar.com/v1`; anything else must be a **`.test` host**
   (reserved, never resolvable on the internet) and is **refused with an `sk_live_` key**. So a mistake in the setting
   can send test traffic nowhere real, and a live key can never talk to a fake.
4. **Load test** (`deploy/ci/load-test.sh`, k6 2.4.0 in Docker pinned by digest, `deploy/ci/load/load.k6.js`) against a
   throw-away production-mode stack on a private Docker network with the production limits (app 768 MB / 1.5 CPUs,
   Postgres 1 GB) and the 300,000-ticket dataset. Three phases: 20 bookings/s, 50 track lookups/s, 10 paid bookings/s
   (intent, fake card, signed webhook). Targets: booking p95 < 500 ms, tracking p95 < 300 ms, webhook p95 < 500 ms, no
   unexpected answer.
5. **Resilience drills** (`deploy/ci/resilience-drill.sh`, same stack): kill the app mid-request; kill it mid-job; stop
   Postgres 60 s; stop Redis 60 s. A probe books twice a second and records what a customer sees and when it recovers.

## Pros

- The money path is tested as a customer lives it, including Moyasar's real form and 3-D Secure page, which no mock
  can imitate (the form reads key events: typed text that skips them is refused as "invalid date").
- The refund test runs the real sweeper and refund worker against the sandbox: the most important promise to the
  customer ("not finished in time = money back") is checked end to end.
- Load and drills run where they cannot hurt anyone, with the same limits as the server, so the numbers mean something.
- Every number in this ADR is repeatable with one command.

## Cons

- A Chromium download (~180 MB) on each developer machine and in any CI that runs it.
- The e2e suite needs the internet and the Moyasar sandbox; when the sandbox is slow or down, the suite fails for
  reasons that are not ours. That is why it is **not** in the PR checks (a manual step before a release, runbook).
- The fake Moyasar answers in microseconds; the real one takes 200 to 800 ms. The load numbers measure our app, not the
  gateway. The webhook path does call the fake to re-check each payment, as with the real API.
- A laptop under Docker Desktop is not the VPS: the numbers are a floor to compare against, not a promise.

## What can go wrong

- Moyasar changes its form or its 3-D Secure test page: the e2e selectors break. They are in one place,
  `e2e/helpers.js`.
- Someone points `DATABASE_URL` in `server/.env` at a shared database: the guard refuses unless the name ends in
  `_e2e` or `_test`. A shared database **named** `*_test` would still be emptied: never name a real one that way.
- Webhooks cannot reach a laptop, so the e2e tests prove the return page and the reconciliation, not Moyasar's
  webhook delivery (T3.7 stays NOT VERIFIED until staging).
- `MOYASAR_API_BASE` set on the server by mistake: with a live key the app refuses to start; with a test key it would
  send payments to a `.test` host that does not exist, and every payment fails loudly (alert `gateway_errors`).

## Revisit when

- There is a staging server with a public address: run the e2e suite there to cover webhook delivery.
- Traffic grows past a few hundred bookings an hour: run the load test again on the real VPS size.
- Moyasar offers an official test harness or changes its 3-D Secure emulator.

## Evidence (2026-12-10, Windows 10, Docker Desktop, 8 GB RAM)

### End-to-end (`npm run e2e`)

6 of 6 passed in 2.7 minutes against the Moyasar sandbox (3-D Secure emulator), Chromium, `ramz_e2e` empty afterwards
and `e2e/.state.json` deleted. Found and fixed while writing it: the card name must be Latin letters (Moyasar refuses
"E2E Customer"), the deadline fixture must keep `created_at < paid_at < due_at` (database check), `/admin/tickets`
lists open tickets only, and the login page's "am I signed in?" call answers 401 by design.

### Load test (`load-test.sh`): correctness held, latency NOT VERIFIED

Docker Desktop on this computer has **4 CPUs and 4 GB** shared by the app, Postgres, Redis and k6, and its disk does
**14 flushes per second (70 ms each, `pg_test_fsync`)**; a server SSD does hundreds to thousands. Every commit waits
for one flush, so this machine cannot show what the VPS will do.

Final run (steady-state data, all three phases, 11,234 requests):

| Phase                         | Requests ok | p50    | p95    | Target     |
| ----------------------------- | ----------- | ------ | ------ | ---------- |
| booking 20/s                  | 100 %       | 1.0 s  | 10.2 s | < 500 ms ✗ |
| track 50/s (300k tickets)     | 100 %       | 187 ms | 970 ms | < 300 ms ✗ |
| webhook in paid journey 10/s  | 100 %       | 1.6 s  | 2.9 s  | < 500 ms ✗ |
| unexpected answers (any kind) | 0           |        |        | 0 ✓        |

- **What it proves:** at (almost) the target rates nothing failed. k6 could not start 189 of the planned iterations
  (all its virtual users were waiting on slow answers), so the rates reached were about 4 % below target. 502 paid
  journeys left exactly 502 paid tickets, each settled by its signed webhook; the 10 test employees filled exactly their 200 places and the other paid tickets waited; alerts
  `slow_requests` and `paid_waiting` fired. App memory stayed at 180 MB of 768 MB.
- **Why it is slow here (measured, not guessed):** Postgres samples every 2 s show no lock waits and no slow query;
  the dominant wait is `WALWrite`/`WalSync` at COMMIT (up to 1.2 s). With `synchronous_commit=off` (diagnosis only)
  booking p50 fell to 315 ms but tracking rose to 3.2 s: the CPUs, shared with k6, are the next limit.
- **Found on the way:** the first runs measured a backlog production never has (30,000 two-year-old unpaid tickets and
  15,000 paid tickets past their deadline in the fake data): booking p95 17 s while the jobs worked through it. The
  load test now starts from the state the jobs would have left (`steady_state`); the drill keeps the backlog.
- **Not a bug:** the assignment job's run took 40 to 60 s during the payment burst because each new payment asks for
  one more pass and the job joins the run in progress (ADR-042); every pass with all employees full is one query.
- **To verify:** run `deploy/ci/load-test.sh` on the staging VPS (it builds its own throw-away stack there and touches
  nothing of staging) when you allow it. Go-live checklist item.

### Resilience drills (`resilience-drill.sh`)

The probe books once and checks `/healthz` once per round (about 1 s when healthy, up to 6 s when both time out after
3 s). The app was never restarted by anything but the script, and never crashed.

| Drill                                        | What a customer saw                                 | Back after         | Data                                                                                                               |
| -------------------------------------------- | --------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| B: app killed while expiring 30,000 tickets  | (no customer traffic)                               | backlog done 206 s | killed with 27,499 left; after restart 0 left, 29,999 tickets expired with exactly one `ticket_expired` event each |
| A: app killed during requests, started again | 13 rounds failed (no answer within 3 s)             | 12 s after start   | 110 bookings confirmed, 111 in the database (one saved whose answer was lost in the kill: it expires unpaid)       |
| C: Postgres stopped 60 s                     | health 503, booking 500 (an error page), no crash   | 2 s after start    | not checked                                                                                                        |
| D: Redis stopped 60 s                        | health 503, booking **hangs until the 3 s timeout** | 4 s after start    | -                                                                                                                  |

- Alerts fired during the drills as designed: `server_errors`, `unpaid_stuck` (the backlog), `refund_failed` (the fake
  data's payment ids are not Moyasar ids, so the fake refuses their refunds; they became "needs an admin", correct).
- On the VPS, Docker's `restart: unless-stopped` restarts a crashed app; the 12 s here are the app's own start.
- **Finding F21 (open):** with Redis down, a booking waits instead of failing fast (the session store and the
  Redis-backed rate limiter queue the command until Redis returns). The customer sees a spinner, then Nginx's or the
  browser's timeout, instead of an Arabic error. It recovers by itself; Redis runs on the same VPS with no network in
  between, so a Redis-only outage is rare. Not changed in M8.
