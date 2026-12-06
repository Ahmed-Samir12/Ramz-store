# Plan: finish M4 and close the production-readiness review

Written 2026-12-06 after reading the docs, every ADR, the schema and migrations, the tickets, payments, refunds,
availability and employees modules, the job runner, `server.js`, `app.js`, the test helpers and the staff and admin
client. Baseline before any change: **57 test files, 777 tests, all green** on real Postgres 17 and Redis 7
(`npx vitest run` in `server/`, 239 s).

Everything under "state" below was checked against the code, not against `tasks.md`.

## 1. State of M4

| Task                              | State in the code                                                                                                      | Evidence                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| T4.1 state machine, single writer | **Done**                                                                                                               | `ticket-state.js`, `tickets.repository.js`, `ticket-state.test.js`, `tickets.guard.test.js` |
| T4.2 presence                     | **Done**                                                                                                               | `availability.*`, `usePresence.js`, ADR-032                                                 |
| T4.3 availability board           | **Done**                                                                                                               | `GET /admin/availability`, `AvailabilityPage.jsx`                                           |
| T4.4 assignment                   | **Done**                                                                                                               | `assignment.*`, ADR-031, `assignment.int.test.js`                                           |
| T4.5 drain triggers               | **Partly**: payment, online, one-minute job and sweeper exist; "drain on complete" is missing (no complete route)      | `assignment.trigger.js` has no caller from a complete action                                |
| T4.6 employee dashboard           | **Missing**: `StaffHome.jsx` shows the presence card and "your tickets will appear here soon"; no ticket API at all    | no `modules/` file lists or reads tickets for an employee                                   |
| T4.7 complete action              | **Half**: `tickets.start` and `tickets.complete` exist (owner, status, `due_at > now()`, event) but nothing calls them | grep: only `tickets.repository.int.test.js` calls them                                      |
| T4.8 admin reassignment           | **Missing**: the table allows `IN_PROGRESS -> ASSIGNED`, but there is no repository function, route or screen          | `TRANSITIONS`, `ticket-state.test.js`                                                       |
| T4.9 deadline sweeper             | **Done**, but `tasks.md` still shows it open                                                                           | `timeout.*`, ADR-033, `timeout.int.test.js` (253 lines, 3 concurrent sweepers)              |
| T4.10 refund worker               | **Done** (merged in PR #41, 2026-12-06), but `tasks.md` and `history.md` do not say so and the ADR index stops at 033  | `modules/refunds/*`, ADR-034, `refunds.int.test.js` (14 cases), `refunds.policy.test.js`    |
| T4.10 admin queue + retry         | **Missing**: `tickets.retryRefund` exists, nothing calls it; a `REFUND_FAILED` ticket can only be fixed with SQL       | ADR-034 "what can go wrong"                                                                 |
| T4.11 race test                   | **Missing** (the building blocks are tested separately)                                                                |                                                                                             |
| T3.7 launch gate                  | **Open, not in scope**: needs a real-browser sandbox test; `MOYASAR_ALLOW_LIVE` is not touched by this plan            |                                                                                             |

### T4.10 refund worker, checked line by line against the brief

| Brief                                                                                | Code                                                                                                        |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| claim one due PENDING row, `FOR UPDATE SKIP LOCKED`, lease before calling out        | `claimNext` (`refunds.repository.js`): one `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED)`      |
| count the attempt at claim time                                                      | same statement, `attempts + 1`                                                                              |
| `getPayment` first, pure `judge()`                                                   | `attemptRefund`, `judge` in `refunds.policy.js` (done, part-refunded, currency, above charge, other status) |
| same ticket check, refuse null amount                                                | `ticketIdOfPayment` vs `refund.ticketId` (`GATEWAY_PAYMENT_MISMATCH`), `AMOUNT_MISSING`                     |
| backoff 10/20/40/80/160 min, max 6 attempts, then FAILED + REFUND_FAILED + error log | `backoffMinutes`, `MAX_ATTEMPTS = 6`, `giveUp` (`event: refund_failed`)                                     |
| success: REFUNDED through `tickets.markRefunded`, email only when the ticket moves   | `succeed`: the outbox insert is inside `if (await tickets.markRefunded(...))`                               |
| `gateway_refund_id` = gateway payment id                                             | `markSucceeded(refund.id, refund.gatewayId)`                                                                |
| registered only when Moyasar keys exist                                              | `server.js`: `...(config.moyasar.enabled ? [startReconcileJob(), startRefundJob()] : [])`                   |

Verdict: **implemented to the brief, no code change needed.** What is missing is the close-out (docs, ADR index) and
proof that its tests can fail (done in task 1 below by mutation).

## 2. Findings that shape the plan

1. **Review items are all still open in the code**, each confirmed by reading it:
   - **B4**: `cancelExpiredUnpaid` (`booking.repository.js`) cancels a ticket 45 minutes after creation and fails its
     PENDING payments even when they hold a gateway id, without asking Moyasar. A customer stuck in 3-D Secure who
     pays at minute 46 is only refunded if the webhook arrives, because reconciliation no longer sees the FAILED row.
   - **H1**: `settle()` never takes `FOR SHARE` on the branch. `deactivateBranch` locks the branch `FOR UPDATE` and
     counts unfinished tickets; a payment that commits in between leaves a `PAID_UNASSIGNED` ticket in an inactive
     branch (assignment refuses inactive branches, so it would time out and be refunded 24 h later).
   - **H2**: `updateEmployee` reads the employee with a plain `findUnique`, checks `openTickets` from that read, then
     updates `branch_id`. An assignment between the read and the update gives an employee in the old branch a ticket
     that then points at a foreign branch. No row lock on the employee.
   - **H4**: `listPaymentsToReconcile` is `ORDER BY created_at LIMIT 20` over everything PENDING with a gateway id in
     the last 24 h. Twenty never-resolving rows starve every newer one, and a row older than 24 h silently drops out
     with no alert. There is no `last_checked_at` column.
   - **H3**: `settle()` ignores a `refunded`/`voided` status for a PAID payment (`failed` or `voided` -> "already
     paid", `refunded` -> default branch). Money returned from the Moyasar dashboard is invisible to us.
     **Design trap:** our own refunds trigger `payment_refunded` webhooks too. The flag must only fire when no
     `refunds` row exists for that payment, or every automatic refund would raise a false alarm.
2. **The guard test forbids `UPDATE tickets` outside `tickets.repository.js` for any column**, not only `status`.
   Reassignment (`employee_id`) and, later, "mark notified" must therefore also live there.
3. **Reassigning needs a status-preserving step** (`ASSIGNED -> ASSIGNED`), which is not a transition and which
   `ticket-state.test.js` rejects as a self-transition. I model it as one `reassign` function whose `STEPS` entry
   lists only the status-changing source (`IN_PROGRESS`) and a separate `keeps` list for `ASSIGNED`, and extend the
   STEPS test for it. The table does not change (`IN_PROGRESS -> ASSIGNED` is already there).
4. **No `gh` CLI and the GitHub MCP server failed to connect**, so I cannot open PRs. Each task ends as a local
   branch with a PR description in the summary. I will not push anything unless asked.
5. **Cosmetic gaps in the docs**: `docs/README.md` links `open-decisions.md`, which does not exist; ADR index lacks
   034; `runbook.md` mentions `payment_refunded` "once T4.10 exists".

## 3. Order of work

One branch and one set of commits per task, branched from `main`, or from the previous task's branch when it
depends on it (said in the summary). Order as requested.

| #   | Branch                                | Task                                                                                  | New ADR                | Migration                     |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------- | ----------------------------- |
| 1   | `feat/T4.10-refund-worker-closeout`   | verify T4.10 part 1, mutation-test it, close out docs, this plan                      | none (ADR-034 exists)  | no                            |
| 2   | `feat/T4.10-admin-refund-queue`       | admin queue, retry action, audit                                                      | 035                    | no                            |
| 3   | `feat/T4.6-T4.7-employee-tickets`     | employee list, detail, Start, Complete, drain on complete, countdown, WhatsApp button | 036                    | no                            |
| 4   | `feat/T4.8-admin-reassignment`        | admin reassignment                                                                    | 037                    | no                            |
| 5   | `feat/T4.11-complete-vs-timeout-race` | 50-iteration race test, complete and timeout                                          | none (note in ADR-033) | no                            |
| 6a  | `fix/B4-expiry-asks-moyasar`          | expiry never cancels a gateway-identified payment without asking                      | 038                    | no                            |
| 6b  | `fix/H1-settle-branch-lock`           | settle takes `FOR SHARE` on the branch; closed branch -> refund                       | 039                    | no                            |
| 6c  | `fix/H2-employee-branch-move-lock`    | lock employee row (and share-lock the target branch) before a move                    | update ADR-031         | no                            |
| 6d  | `fix/H4-reconcile-last-checked`       | `last_checked_at`, fair ordering, alert on rows older than 24 h                       | 040                    | **yes** (one nullable column) |
| 6e  | `fix/H3-external-refund-webhooks`     | record and flag `payment_refunded` / `voided` for a PAID payment                      | 041                    | no                            |

**My recommendation, not applied unless you say so:** B4 and H1 move real money and decide whether live keys are safe,
so they should come before the employee screens (tasks 3 and 4). I keep your order because you set it.

## 4. Task details

Every task: unit tests for pure logic, integration tests on real Postgres, concurrency tests where concurrency is the
risk, a mutation run to prove the key tests can fail, `npm run check` (lint, Prettier, tests, client build), `tasks.md`
and `history.md` ticked honestly, and a PR description (what, why, how tested, what can go wrong).

### Task 1: T4.10 part 1 close-out (`feat/T4.10-refund-worker-closeout`)

- **Files:** `docs/plans/m4-completion-plan.md` (new), `docs/tasks.md` (tick T4.9, tick the worker half of T4.10),
  `docs/history.md`, `docs/adr/README.md` (add 034), `docs/README.md` (drop the dead link or create nothing),
  `docs/runbook.md` (refund worker, what to watch). No source change unless a mutation shows a gap.
- **Work:** mutate the worker four ways (skip the `getPayment` fetch, drop the SKIP LOCKED, count the attempt after
  the call, send `refund` for a part-refunded payment) and confirm a test goes red each time; revert each.
- **Risks:** a mutation that does not turn a test red means a missing test: then I add it in this PR.
- **Tests added:** only if a mutation survives.

### Task 2: admin refund queue (`feat/T4.10-admin-refund-queue`)

> **As built (2026-12-06):** the list is keyed on FAILED refund rows (any ticket state), and the two actions are `POST /admin/refunds/:refundId/retry` and `POST /admin/tickets/:ticketId/queue-refund`. See ADR-035. The text below is the original plan.

- **API** (all behind `requireStaff -> requirePasswordChanged -> requireAdmin`, a per-staff limiter, CSRF from `app.js`,
  zod on params): `GET /api/v1/admin/refunds` and `POST /api/v1/admin/refunds/:ticketId/retry`.
- **List** returns two groups, no customer data (ticket code, service name, branch, amount, attempts, last error code,
  times): `REFUND_FAILED` tickets, and `TIMED_OUT` tickets with no `refunds` row (flag `hasPaidPayment`).
- **Retry, lock order ticket -> payment -> refund**, one transaction with `lock_timeout`:
  - `REFUND_FAILED`: `tickets.retryRefund` (conditional, event `refund_retried`), then reset the refund row
    `WHERE status = 'FAILED'` to `PENDING`, `attempts 0`, `next_attempt_at now()`, `last_error_code NULL`.
  - `TIMED_OUT` without a refund row and with a PAID payment: insert the refund row with the amount actually charged,
    `tickets.markRefundPending` (the sweeper's own tail). Without a PAID payment: 409, a human must look.
  - audit row `refund.retry` in the same transaction.
- **Safety argument:** a retry is always safe even if the admin already refunded in the Moyasar dashboard, because the
  worker fetches first and records `done`. That makes "mark as refunded by hand" (build guide) unnecessary for now.
- **Files:** `modules/refunds/refunds.{routes,controller,schemas}.js` (new), `refunds.admin.service.js` (new),
  `refunds.repository.js` (queue reads, `resetRefund`, `insertRefund`), `app.js` (mount), client
  `pages/admin/RefundsPage.jsx` (+ test), `AdminLayout.jsx` (nav link), `App.jsx`, ADR-035, `tasks.md`, `security.md`,
  `runbook.md` (what an admin does with the queue).
- **Risks:** double click or two admins at once (the conditional updates give one winner); retrying a row whose error is
  a "needs a human" code just fails again (the page shows the code); a fourth router copying the admin guards
  (ADR-023 decision 5 asked to consolidate at the third; I follow the existing pattern and say so).
- **Tests:** guard table (visitor, employee, temp-password admin, admin) and CSRF on both routes; list shows exactly
  the two groups and no personal data; retry of `REFUND_FAILED` ends `REFUND_PENDING` + refund `PENDING`, attempts 0,
  audit and event; retry of a ticket in another status is 409 and changes nothing; two simultaneous retries: one
  winner; retry then `runRefundWorker` with the mocked gateway ends `REFUNDED` (end to end); the no-refund-row repair
  path with and without a PAID payment; invalid id is 400.

### Task 3: T4.6 + T4.7 employee workflow (`feat/T4.6-T4.7-employee-tickets`)

- **API** at `/api/v1/staff/tickets`, behind `requireStaff -> requirePasswordChanged -> requireEmployee`, per-staff
  limiters (read and write), zod, no id from the request body ever:
  - `GET /staff/tickets`: my `ASSIGNED` and `IN_PROGRESS` tickets by `due_at`, plus my `COMPLETED` tickets from the last
    24 h (so the notify button is reachable after navigating away; the reminder list is T5.3). Returns the database
    clock as `serverNow`.
  - `GET /staff/tickets/:code`: only if `employee_id = me` (otherwise 404, same answer as "no such code"). Name, service,
    branch, status, `dueAt`, `serverNow`, the answers rendered from the `details` snapshot (labels from the snapshot,
    escaped by React). **Phone only when `COMPLETED`**, and an `audit_log` row `ticket.contact_viewed` then. The email is
    never sent to an employee.
  - `POST /staff/tickets/:code/start` and `/complete`: look the ticket up by code AND `employee_id = me` (404 otherwise),
    then call `tickets.start` / `tickets.complete`, which enforce owner, status and `due_at > now()` in SQL. A `false`
    result is re-read and answered as 409 `TICKET_DEADLINE_PASSED` or 409 `TICKET_STATE_CHANGED`, never 404 and never a
    different employee's data.
  - After a successful complete (after commit, not awaited): `requestAssignment(branchId)`. This finishes T4.5.
- **WhatsApp (ADR-012):** `shared/whatsapp.js` (pure, T5.1 minimal): `wa.me/<966...>` and `encodeURIComponent` of an
  Arabic message with name, service, code and branch, never the price or the phone inside the text. The server returns
  the link on completed tickets only. **Not in this task:** "mark as notified" (T5.2) and reminders (T5.3) stay open.
- **Client:** a `StaffLayout` that owns `usePresence` (ADR-032 said to move it when a second staff page appears),
  `StaffHome` (cards with a `Countdown`), `StaffTicket` page (Start, Complete with a confirm step, WhatsApp button once
  completed), `components/Countdown.jsx` (computes `dueAt - serverNow` once, then a local timer; a wrong computer clock
  cannot mislead), `lib/ticketStatus.js` gets staff wording if needed.
- **Files (server):** `modules/staff-tickets/staff-tickets.{routes,controller,service,repository,schemas,policy}.js`,
  `shared/whatsapp.js`, `shared/schemas.js` (export the ticket code regex now private to `payments.schemas.js`; one
  import line changes there), `app.js`. **Client:** the files above, `App.jsx`, styles. ADR-036, `tasks.md` (T4.5,
  T4.6, T4.7 ticked; T5.1 ticked only if its tests are complete), `security.md`, `availability-and-assignment.md`.
- **Risks:** an IDOR through the code (covered by 404 tests with a second employee); personal data in logs (the
  controllers log nothing of the ticket); the countdown showing time left after the server refused (the server is the
  authority, the button error says so); `requestAssignment` after complete must not hold the HTTP response; the
  completed list grows until T5.2 exists (bounded by the 24 h window and a limit of 50).
- **Tests:** server unit (WhatsApp builder, list projection); integration on real Postgres: list shows only my tickets,
  another employee's code is 404 on read, start and complete, start/complete after `due_at` refused, complete twice
  (one 200, one 409), complete frees capacity and the next waiting ticket is assigned (the T4.5 hook, awaited with
  `idle()`), phone absent before completion and present after with exactly one audit row, admin and anonymous refused,
  CSRF, rate limit; client: list, countdown from `serverNow`, Start and Complete flows, error states, WhatsApp button
  only when completed, 401 goes to login.

### Task 4: T4.8 admin reassignment (`feat/T4.8-admin-reassignment`, based on task 3)

- **API:** `POST /api/v1/admin/tickets/:ticketId/reassign` `{ employeeId, reasonCode, note? }`. **Decision proposed (open
  question 1):** the reason is a code from a fixed list plus an optional note of at most 200 plain characters, so the
  audit trail is searchable and free text is the exception.
- **One transaction, lock order advisory branch -> branch `FOR SHARE` -> ticket `FOR UPDATE` -> target employee
  `FOR UPDATE`** (the contract written in ADR-031), `lock_timeout` 5 s. The branch id is read once without a lock (it
  never changes) to take the advisory lock first. Target must be active, an `EMPLOYEE`, of the ticket's branch.
- **Repository:** `tickets.reassign(db, ticketId, toEmployeeId, actor, data)`: conditional `UPDATE` on status
  `ASSIGNED` or `IN_PROGRESS`, `due_at > now()` and `employee_id <> target`; sets `status 'ASSIGNED'`, `employee_id`,
  `assigned_at = now()`, `started_at = NULL`; **never touches `due_at`**; event `reassigned` with from, to, reason code,
  `wasInProgress`. Audit row `ticket.reassign`. `touchLastAssigned` is not called (fairness is for automatic assignment).
- **Behaviour on purpose:** an `IN_PROGRESS` ticket goes back to `ASSIGNED` so the new person starts it knowingly; past
  its deadline a ticket is refused (409, the sweeper owns it); a target at capacity is allowed and the answer says
  `targetOverCapacity: true` (open question 2); a `PAID_UNASSIGNED` ticket is **not** assignable here (open question 3).
- **Races:** versus the sweeper (it needs the ticket lock and `due_at <= now()`, reassign needs `due_at > now()`: the
  two conditions cannot both hold), versus complete (same row lock, conditional update), versus another admin (second
  caller sees `employee_id = target` and gets 409), versus deactivation of the target (target row lock).
- **Files:** `tickets.repository.js` (`reassign`, `STEPS`), `ticket-state.test.js` (STEPS with `keeps`),
  `modules/tickets/reassign.{service,repository,routes,controller,schemas}.js`, `app.js`, client admin tickets action
  (a small reassign dialog on the availability board rows that list open tickets is not available today: the screen is a
  new `pages/admin/TicketsPage.jsx` listing open tickets per branch with a reassign form), ADR-037, docs.
- **Risks:** the new admin ticket list is the first admin view of tickets (no customer data in it); lock order mistakes
  (a test takes the locks in the opposite order from a second connection and expects no deadlock).
- **Tests:** wrong branch, inactive target, admin target, terminal and unassigned statuses refused; `due_at` unchanged;
  `IN_PROGRESS -> ASSIGNED` with `started_at` cleared; event and audit exactly once; two admins at once: one winner;
  reassign versus complete at the same instant (loop); reassign versus sweeper; reassign versus employee deactivation;
  guards and CSRF.

### Task 5: T4.11 race test (`feat/T4.11-complete-vs-timeout-race`, based on task 3)

- **Test only**, `test/integration/complete-timeout.race.int.test.js`, real Postgres, no mocks. 50 iterations, each with
  an `IN_PROGRESS` ticket whose `due_at` is a few milliseconds ahead (database clock), a PAID payment, then
  `Promise.all([completeAsOwner, sweepExpiredTickets()])`. Per iteration: status is `COMPLETED` or
  (`REFUND_PENDING`) and never both; if `COMPLETED` there is no `timed_out` event and no refund row; if timed out there
  is no `completed` event and `completed_at` is null; exactly one refund row and one email row in the timed-out case.
  A third phase waits until after `due_at`, sweeps again and asserts that every ticket that was not completed is now
  timed out (the "neither acted this round" interleaving is real: the two statements use different `now()` values, and
  the next sweep must still finish the job). A variant with `due_at` already past: complete must always fail.
- **Proving it can fail:** temporarily remove `AND due_at > now()` from `tickets.complete` (both outcomes appear), and
  remove the status filter in `markTimedOut`; the test must go red; both reverted.
- **Risks:** timing-dependent tests are flaky by nature; the assertions are invariants that hold for every
  interleaving, so a failure is always a real bug. Runtime budget set explicitly (30 s) like the other concurrent tests.

### Task 6: review items, each with a regression test that fails before the fix

Each starts by writing the failing test and showing it red against the unfixed code.

- **B4 (`fix/B4-expiry-asks-moyasar`):** the batch statement stops cancelling a ticket that has a PENDING payment with a
  gateway id. A new step in `booking.service.js` first asks Moyasar about those tickets' payments (network call outside
  any transaction) and runs `settle()`; only a payment Moyasar reports as `failed`, or one still `initiated` after a
  hard limit, lets the expiry proceed. A gateway error means "not now". Files: `booking.repository.js` (select the
  candidates, keep the cancel statement), `booking.service.js`, `booking.policy.js` (hard limit), ADR-038, tests with the
  mocked gateway: paid at minute 46 becomes `PAID_UNASSIGNED`, Moyasar down leaves the ticket and the payment alone,
  `initiated` past the hard limit cancels but keeps the late-payment refund path. Risk: `booking` imports `payments`
  (the dependency direction is new; no cycle, checked).
- **H1 (`fix/H1-settle-branch-lock`):** `settleInTx` reads the ticket's `branch_id`, takes `FOR SHARE` on the branch
  before the ticket lock (lock order: branch -> ticket), and if the branch is inactive treats the money like any other
  money that cannot pay the ticket: ticket `CANCELLED`, refund row for the amount charged, event
  `payment_branch_closed`. Files: `payments.repository.js`, `payments.service.js`, ADR-039. Tests: deactivate and settle
  racing in a loop never leave a paid ticket in an inactive branch; the closed-branch payment ends refunded after
  `runRefundWorker`.
- **H2 (`fix/H2-employee-branch-move-lock`):** `updateEmployee` takes the target branch `FOR SHARE` first, then the
  employee row `FOR UPDATE`, then counts open tickets inside the lock. Files: `employees.repository.js`,
  `employees.service.js`, ADR-031 update. Test: assignment and branch move racing 50 times never end with an open
  ticket in a branch the employee has left.
- **H4 (`fix/H4-reconcile-last-checked`):** migration `ALTER TABLE payments ADD COLUMN last_checked_at timestamptz(3)`,
  nullable, no default (instant, no rewrite, no lock beyond a brief catalog lock). Rollback: drop the column (nothing
  else reads it). Query orders by `COALESCE(last_checked_at, created_at)`; each check stamps the column even when the
  answer is "still pending". A second query counts PENDING payments with a gateway id older than 24 h: logs
  `event: payment_reconcile_stale` at error level and `reconcilePendingPayments` returns the count for the alert.
  Files: `schema.prisma`, migration, `payments.repository.js`, `payments.service.js`, `payments.policy.js`, ADR-040,
  runbook. Tests: 25 permanently-pending old rows do not stop a new row from being checked; a row older than 24 h is
  counted and logged.
- **H3 (`fix/H3-external-refund-webhooks`):** for a PAID payment whose Moyasar status is `refunded` or `voided`, or
  whose `refunded` amount is above zero, and which has **no** `refunds` row: write a `payment_refunded_externally` event,
  an error log with the same `event`, and change nothing else (no payment or ticket status, no email). With a refund row
  the worker already records it (`judge -> done`). Files: `payments.service.js`, `payments.repository.js`, ADR-041,
  runbook (add `payment_refunded` to the webhook events list). Tests: a worker-initiated refund followed by its
  `payment_refunded` webhook raises **no** flag; a dashboard refund raises exactly one flag, however many times the
  webhook is delivered; ticket and payment untouched.

## 5. Questions that are yours to answer (I proceed with the default if you do not object)

1. **Reassign reason:** a code list plus an optional 200-character note (default), or free text only (build guide).
   Free text in an event can hold customer details, which the rules forbid in events.
2. **Reassign to an employee already at capacity:** allowed with a visible warning flag (default), or refused.
3. **Admin assigning a `PAID_UNASSIGNED` ticket by hand** (build guide step 4): left out (default), or included.
4. **Refund retry covers `TIMED_OUT` tickets without a refund row** when a PAID payment exists (default), or the list
   only shows them.
5. **T5.1 (WhatsApp builder) delivered inside task 3**, while "mark as notified" (T5.2) stays in M5 (default).
6. **Pushing and PRs:** `gh` is not installed and the GitHub MCP server is down. Default: local branches only, PR text in
   my summary; tell me if you want me to push the branches with plain `git push`.

## 6. Not touched

`MOYASAR_ALLOW_LIVE`, production keys, CI secrets, `.env`. No new dependency is planned. T3.7 (real-browser sandbox test)
and everything in M5 to M8 stay open.
