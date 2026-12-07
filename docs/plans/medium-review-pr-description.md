# Review fixes S1, S2, S3, Q4 (ADR-042)

Branch `fix/medium-review`. It was cut from `feat/m5-notifications`, so against `main` this PR **also contains all of
M5** (T5.1 to T5.6 and the email dev scripts; description: [m5-pr-description.md](m5-pr-description.md)). Review the
five commits from `290f09c` on for the review fixes. Decision record:
[ADR-042](../adr/0042-review-hardening.md).

## What changed and why

| Fix | What                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | The global rate limit is keyed on the staff id for a logged-in session (`staff:<id>`), on the IP otherwise. Office staff share one IP and background polling hit the limit. The session now runs before the limiter.                                            |
| S2  | argon2 runs behind a gate: 2 at once, 20 waiting, then 503 `SERVER_BUSY` with `Retry-After: 5` (logged at warn level). A login flood can no longer starve the libuv threads that payments and emails use for DNS. Busy never turns into "wrong password".       |
| S3  | Hourly retention job. Finished emails: address and data cleared after 30 days. `webhook_events`: deleted after 90 days. COMPLETED, REFUNDED and CANCELLED tickets: anonymized 24 months after creation, with an event. Audit log and suppression list are kept. |
| Q4  | `@ts-check` + JSDoc on the payments, refunds, tickets, email and retention repositories. `tsc` runs with `strict` and `noUncheckedIndexedAccess`. `npm run typecheck` runs in `check` and in CI. New dev dependency: `typescript` 7.0.2.                        |

## What a reviewer should know

- **Migration** `20261208090000_data_retention` is additive: the `tickets.anonymized_at` column and three indexes.
  Rollback SQL is in the file. Anonymization itself is **permanent** by design.
- **Two changes from the approved retention defaults** are recorded in ADR-042: the email address is cleared along
  with the template data, and the job runs hourly instead of nightly (a nightly interval never runs on a server that is
  redeployed daily).
- **A bug was found and fixed during testing.** `WHERE id IN (SELECT … LIMIT n FOR UPDATE SKIP LOCKED)` updated 3 rows
  for a limit of 2, so batches are now picked in a CTE. The unpaid-expiry job (`cancelExpiredUnpaid`) still uses that
  pattern. It can exceed its batch size but cannot cancel a wrong ticket. Left for a follow-up.
- **Late spam complaint.** Once an email's address has been cleared, the webhook answers `address_removed` (2xx)
  instead of a 500 that Resend would retry forever.
- **Q4 partly reverses ADR-019**, by choice and limited to the repositories. ADR-019 now carries a note.
- **`UV_THREADPOOL_SIZE`** only works from the process environment, not from `.env` (runbook "Thread pool").

## Test evidence

- `npm run check` (root) is green: lint, format, typecheck, 1,122 server tests, 249 client tests, and the build.
- New tests:
  - `rate-limit.staff.int.test.js`
  - `password.gate.test.js`
  - `retention.int.test.js` (12 tests on real Postgres, including 4 concurrent runs and per-table batch limits)
- Mutation checks: each change below was made on purpose and turned a test or typecheck red.
  - S1: limiter `keyGenerator` removed.
  - S2: gate removed from `verifyPassword`.
  - S3: ticket status filter removed, the period ignored, email status filter removed, late-complaint guard removed.
  - Q4: a misspelled alias, a dropped zero-row guard.
- Only the final tree was run through the full check; the intermediate commits were not.

## Not covered

- `monthly_package_agreements` also hold contact data and have no retention rule yet. This needs a product decision.
- Backups are not touched by the job. Backup retention (M8) must match these periods.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
