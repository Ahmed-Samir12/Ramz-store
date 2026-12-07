# ADR-042: Review hardening: staff rate-limit key, argon2 gate, data retention, typed repositories

- **Status:** Accepted, 2026-12-07. Branch `fix/medium-review`. Comes from the whole-project review of 2026-12-07 (the
  four "medium" findings S1, S2, S3 and Q4). Amends ADR-019 (type checking, see 4) and ADR-020 (password hashing).
- **Context:** The review found four medium-severity problems, with no critical or high ones:
  - **S1.** The global limit (600 requests per 15 minutes) was keyed on the IP. An office puts every employee behind
    one IP, and the staff screens poll in the background (about 45 requests per 15 minutes per person). With 12 people
    working, or one anonymous flood from the same network, real staff got 429s.
  - **S2.** argon2id runs on libuv's thread pool: 4 threads by default, shared with the DNS lookups of `fetch` (Moyasar,
    Resend). A burst of logins (the throttle counts per IP + account, so a spread attack passes it) filled the pool.
    Every hash then waited, and so did every payment and email call.
  - **S3.** Nothing was ever deleted. Customer names, phones, emails and form answers stayed forever in `tickets`, the
    email outbox and webhook dedupe rows. That is against data minimisation (PDPL) and widens the impact of a breach.
  - **Q4.** The money and email repositories are raw SQL with no typing. A misspelled column alias or an unhandled
    "zero rows" only shows up at run time.

## Decision

1. **S1: the global limit is keyed on the staff id when a session holds one** (`globalLimitKey` in
   `shared/middleware/rate-limit.js`): `staff:<id>`, otherwise `ip:<ipKeyGenerator(ip)>` (IPv6 /56 as before). The
   session middleware now runs **before** the global limiter (`app.js`), so the limiter can read `req.session.staffId`.
   This is the server-side session, so a client cannot choose its key. CSRF still runs after the limiter.
2. **S2: argon2 runs behind a gate** (`shared/password.js`). At most `MAX_CONCURRENT_HASHES = 2` hashes run at once,
   which leaves at least 2 of the 4 pool threads free for DNS. At most `MAX_WAITING_HASHES = 20` requests wait. Beyond
   that the request gets **503 `SERVER_BUSY` with `Retry-After: 5`**. It is logged at warn level, not error, because
   load shedding is not a fault. `verifyPassword` still returns `false` for a broken hash, but lets `ServerBusyError`
   through: a busy server must never look like "wrong password". The thread-pool size is logged at startup
   (`uvThreadpoolSize`). Raising `UV_THREADPOOL_SIZE` is an operator choice, documented in the runbook. It must be set
   in the real process environment, because `.env` is read too late for it.
3. **S3: a retention job** (`modules/retention/`, every hour). The periods were approved on 2026-12-07 ("Defaults I
   propose") and live in `retention.policy.js`:

   | Data                                     | Rule                                                                                                                                                                                                                                                                                  |
   | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `email_outbox`, SENT or FAILED           | after **30 days**: `template_data` → `{}` **and `to_email` → `''`**. The address was not in the approved text; it is the same personal data, so it is cleared too (the more protective reading). The row (kind, status, attempts, provider id, error code) stays as delivery history. |
   | `webhook_events`                         | rows **deleted** after **90 days**                                                                                                                                                                                                                                                    |
   | `tickets` COMPLETED, REFUNDED, CANCELLED | **24 months** after `created_at`: name, phone and email → `''`, `details.values` → `{}` (the field labels stay), `idempotency_key` and `request_fingerprint` → NULL, `anonymized_at` set, plus one `customer_data_removed` event. The status, money and times stay.                   |
   | `audit_log`, `email_suppressions`        | **kept** (who did what; forgetting a bounced address means emailing it again)                                                                                                                                                                                                         |
   - The fingerprint is removed because it is a SHA-256 of the name, phone, email and answers. For a known phone number
     it can be confirmed by guessing.
   - Tickets in TIMED_OUT or REFUND_* (money still moving) and open tickets are never touched.
   - **Single writer:** the ticket UPDATE lives in `tickets.repository.js` (`anonymizeClosed`), so
     `tickets.guard.test.js` stays true. It is not a status step, so it is not in `STEPS`.
   - **Bounded and safe with several instances:** each statement handles 500 rows; each run does at most 20 batches
     per table; batches are picked with `FOR UPDATE SKIP LOCKED` in a **CTE**. The first version used
     `WHERE id IN (SELECT … LIMIT n FOR UPDATE SKIP LOCKED)`. Postgres may run that subquery more than once, so a call
     with a limit of 2 changed 3 rows; the test caught it. A locking CTE is evaluated once.
   - **Hourly, not nightly** (the approved text said nightly). `jobs/runner.js` starts a job's first run one interval
     after boot, so a 24-hour interval would never run on a server that is redeployed every day. Each hourly run is
     cheap: the partial indexes only hold rows still to visit.
   - **Migration** `20261208090000_data_retention`: adds `tickets.anonymized_at`, partial indexes
     `tickets_retention_idx` and `email_outbox_retention_idx`, and `webhook_events_received_at_idx`. It is additive.
   - **Late complaint:** Resend can report a spam complaint weeks after sending. Once the outbox address is blank, the
     webhook answers `address_removed` (2xx) instead of failing on the suppression CHECK and being retried forever.

4. **Q4: typed repositories.** `// @ts-check` plus JSDoc on `payments`, `refunds`, `tickets`, `email` and `retention`
   repositories. `server/tsconfig.json` uses `checkJs: false` (only files with `@ts-check` report), `strict` and
   **`noUncheckedIndexedAccess`**, so `rows[0]` may be undefined and every read must say what happens then. `npm run
typecheck` is part of `npm run check`. Shared types live in `src/database/types.js` (`Db`, `Actor`, `EventData`).
   Raw-query rows get their type from the declared variable (`/** @type {Row[]} */ const rows = await db.$queryRaw…`);
   Prisma infers its generic from it.
   - **New dev dependency: `typescript` 7.0.2**, exact version. It is development only and never runs in production.
     It is the only way to check JSDoc. It is published by Microsoft and comes as native binaries per platform.
   - **This partly reverses ADR-019** (2026-11-08, your decision: "no tsc, no JSDoc type annotations"). You chose
     "Repositories only" on 2026-12-07: the rest of the code stays as ADR-019 says. Extending `@ts-check` to another
     file is a new decision.

## Pros

- Office staff are no longer limited as one person, and an anonymous flood from the same network cannot lock them out.
- A login flood degrades into fast 503s instead of starving payments and emails. Hashing is never slower than before
  for normal traffic.
- Personal data now has an end date. A breach of an old backup or database exposes far less.
- The column names and the "zero rows" cases of the money code are checked before tests run.

## Cons and risks

- **S1:** a logged-in employee's budget is personal. A stolen session can still use 600 requests per 15 minutes. This
  is the same as before for a single IP, and the per-route limits still apply.
- **S2:**
  - Two hashes at a time caps login throughput at roughly 40 logins per second (2 at a time, at 44 ms per hash measured on the dev machine with the app's parameters). That is plenty for an office,
    but a real rush (a shift start with many devices) beyond 22 concurrent logins gets 503 and retries.
  - A busy 503 still counts against the login throttle. Releasing the counter would reset it and allow unlimited
    guesses.
- **S3:**
  - Anonymization is **permanent**. A dispute about a ticket older than 24 months can only use the code, the amounts
    and the event log.
  - The admin "email problems" view loses a bounce's ticket link after 30 days. The suppression row itself stays.
  - A complaint more than 30 days late cannot suppress the address.
  - A Moyasar webhook replayed after 90 days is no longer stopped by the dedupe. It is still re-fetched from Moyasar,
    and the conditional updates move nothing twice.
- **Not covered (needs a product decision):** `monthly_package_agreements` also hold name, phone and email; the
  approved defaults did not mention them. Old backups are not touched by this job; the backup retention (M8, T8.6)
  must match these periods.
- **Q4:** types written by hand for raw SQL can still be wrong (the checker trusts them). They catch misspellings and
  missing null handling, not a wrong column type. TypeScript 7 is the new native compiler and is young; if it
  misbehaves, pin to the last 5.x release.

## Tests

- **S1** (`rate-limit.staff.int.test.js`): key unit cases; an anonymous flood from the office IP does not block a
  logged-in employee; each employee has their own budget. Removing `keyGenerator` turns both integration tests red.
- **S2** (`password.gate.test.js`): concurrency cap, queue cap, hand-off, a flood where the overflow gets 503 and never
  `false`, broken hash still `false`, and the error handler sends 503 with `Retry-After`. Removing the gate from verify
  turns the flood test red.
- **S3** (`retention.int.test.js`, 12 tests on real Postgres): every rule above, idempotence (one event per ticket), a
  batch limit per table, 4 concurrent runs, the late complaint, and the whole run. Mutations that turn tests red:
  removing the status filter, ignoring the period, removing the email status filter, removing the late-complaint guard.
  The original `IN (subquery)` form failed the batch test (3 rows for a limit of 2).
- **Q4:** `npm run typecheck` passes. A misspelled alias (`rows[0].cuont`) and a dropped zero-row guard
  (`rows[0].ticketId`) each fail it.

## Addendum, 2026-12-07: low-severity items (branch `fix/low-review`)

You chose to fix next the five low items that touch money, data or background jobs.

1. **S6: the refund finish is fenced on the claim** (`refunds.repository.js`, `refunds.service.js`).
   - `markSucceeded`, `markFailed` and `scheduleRetry` require `attempts = <claimed>`, and `finishRefund` checks
     the locked row's attempts. This is the same rule as the email worker (ADR-040). A worker whose lease ended can no
     longer close, fail or reschedule a row that another attempt owns.
   - **Lease check before the refund call.** `holdsLease` is checked right before Moyasar is asked to refund. A worker
     that stalled past its 5-minute lease (between its fetch and its refund) returns `skipped` and logs
     `refund_lease_lost`, instead of refunding a payment the next worker owns.
   - **Remaining risk.** Moyasar has no idempotency key for refunds, so the few milliseconds between that check and
     the request remain. A second _full_ refund is then refused by Moyasar. This is the same last line as before, now
     needed only in that tiny window.
2. **B2: assignment after a failed pass.** The `catch` moved inside the `do/while` of `requestAssignment`. A request
   that arrived during a pass that then threw used to wait up to a minute for the job; it now gets its pass at once.
   It stays bounded: each extra pass needs a new request.
3. **Expiry batch in a CTE.** `cancelExpiredUnpaid` now uses the same form as the retention job, and the UPDATE
   re-checks `UNPAID` on the locked row. The existing batch test passes before and after. **No test fails on the old
   form for this query**: whether Postgres re-runs the subquery depends on the plan. The change is made because the
   overshoot did happen with the same form in the retention job.
4. **B3: shutdown waits for running jobs.** `stop()` from `jobs/runner.js` now returns a promise for the run in
   progress (it never rejects). `shutdown` awaits every job and any assignment pass (`idle()`) before
   `prisma.$disconnect()`, still inside the 10-second limit.
   - **Found while doing it:** a `run` that throws _synchronously_ could have left the new runner stuck forever. Each
     run now starts on the next microtask; a test pins this.
5. **S8: payment confirmation does not wait for assignment.** `settle()` starts assignment without awaiting it, so
   the webhook and the customer's return page no longer wait through a busy branch lock (up to 5 s per pass). This is
   safe because `requestAssignment` never rejects, merges per branch, and shutdown waits for it.
   - **Cost:** tests must wait with `idle()`. The two tests that relied on the old wait now do.

**Tests and mutation checks.** Each change below was made on purpose and turned a test red:

- S6: removing the lease check (1 red), the finish fence (2 red), or the retry fence (1 red).
- B2: the old trigger (1 red).
- B3: the old runner (2 red); removing the microtask start (1 red).
- S8: awaiting assignment again (1 red: `settle` took more than 1 s while the branch lock was held).
