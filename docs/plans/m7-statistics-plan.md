# M7 plan: statistics, dashboards and the personal account page

Branch `feat/m7-statistics`, cut from `main` at `b78c30f` (after the simple-email merge). Tasks T7.1 to T7.4, and
T7.5 (`/me`), which was added to the milestone on 2026-12-08. Decisions: [ADR-045](../adr/0045-recharts-and-dashboard-shell.md)
(charts and the dashboard shell) and [ADR-046](../adr/0046-self-service-account.md) (self-service account).

## 1. Starting point (verified in code on 2026-12-08)

- `/admin` showed two waiting counters. `/staff` was only a ticket list. Every page, including the dashboards,
  rendered inside the public `Layout`.
- `docs/build-guide.md` (statistics section) gave sample SQL but left the definitions open: which date a ticket
  belongs to, what "revenue" means once refunds exist, which timezone, and how a reassigned ticket is credited.
- Facts this plan depends on, checked before coding:
  - Reassignment clears `started_at` and sets a new `assigned_at`, so processing time measures the last employee's work.
  - `payments` has at most one `PAID` row per ticket (partial unique index), so joining payments to tickets for a
    branch or category cannot double count.
  - `refunds` has no success timestamp. Every success path writes a `refunded` or `refund_succeeded` ticket event
    whose `data.refundId` names the refund.
  - A refund with a null `amount_halalas` only exists on old rows, which the worker refuses. The amount falls back
    to the payment amount, meaning a full refund.

## 2. Metric definitions

These are the single source of truth. The UI hints and the tests use the same words.

| Item            | Definition                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Timezone        | **Asia/Riyadh** (UTC+3, no DST). API timestamps are ISO UTC; buckets and day boundaries are Riyadh days.                    |
| Period          | `7d`, `30d`, `90d` (default `30d`), or (admin only) `from`/`to` Riyadh dates, `to` inclusive, at most 366 days, not future. |
| Window          | `[from, to)`: Riyadh midnight to the Riyadh midnight after the last day, computed from the **database clock** in one place. |
| Previous period | The window of the same length right before. Used only for the KPI deltas.                                                   |
| Tickets         | Tickets with `paid_at` in the window. Unpaid, abandoned and never-paid cancelled tickets are not demand.                    |
| Completed       | `completed_at` in the window.                                                                                               |
| Timed out       | `timed_out_at` in the window, including tickets later refunded.                                                             |
| Open            | Snapshot now (not tied to the period): `PAID_UNASSIGNED + ASSIGNED + IN_PROGRESS`, with `asOf`.                             |
| Status counts   | For the period's tickets, a count per **current** status, all 10 statuses always present (zeros included).                  |
| Processing time | Mean of `completed_at − started_at`, for completed tickets with `started_at` set and not after `completed_at`.              |
| Customer wait   | Mean of `completed_at − paid_at` (admin only). Never mixed with processing time.                                            |
| Collected       | Sum of `payments.amount_halalas`, `status = PAID`, `payments.paid_at` in the window. Ticket prices are never used.          |
| Refunded        | `SUCCEEDED` refunds **whose payment is PAID**, dated by their success event (fallback `refunds.created_at`).                |
| Net             | Collected − refunded. Can be negative when a refund falls in a later period than its payment.                               |
| Pending refunds | `PENDING` refunds (amount and count) and the `FAILED` count. Never counted as refunded.                                     |
| Completion rate | `completed / (completed + timedOut)` for the period; `null` (shown "—") when both are 0.                                    |
| Attribution     | `tickets.employee_id` at completion or timeout: whoever held the ticket last.                                               |
| Category        | Through the service's **current** group (`services → service_groups → categories`).                                         |
| Week            | Starts on **Sunday** (Saudi working week). Empty buckets are filled with zeros by `generate_series`.                        |

Known limitations, accepted and visible in the docs:

1. **Duplicate-charge refunds are excluded.** A second charge of the same ticket is a `FAILED` payment, so it is never
   collected; its refund is left out too, which keeps net correct but means the refund total is not "all money
   returned".
2. **Moving a service to another group** moves its past tickets to the new category in the breakdown.
3. **Refund date by event.** If an event were ever missing, the refund is dated by its creation time. A
   `refunded_at` column would be cleaner, but adding it changes the refund workflow, which was out of scope.
4. **Processing time after a reassignment** counts only the last employee's work, by design.

## 3. API contracts

All money is integer halalas. All endpoints are `GET`, answer `Cache-Control: no-store` (global), and reject unknown
query keys with 400 (strict Zod).

### Admin (`/api/v1/admin/statistics/*`, ADMIN only, limiter `admin-statistics` 200 per 15 min per staff)

- `GET /overview?period=30d` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`
  ```
  { period: { key, days, from, to, timezone }, previousPeriod: { from, to },
    kpis: { tickets, completed, timedOut, collectedHalalas, refundedHalalas, netHalalas,
            avgProcessingSeconds, avgCustomerWaitSeconds },
    previous: { same keys },
    open: { unassigned, assigned, inProgress, total, statuses, asOf },
    byStatus: [{ status, count }],          // all 10 statuses
    refundsQueue: { pending, pendingHalalas, failed },
    failedEmails }
  ```
- `GET /trends?period=&granularity=day|week|month` →
  `{ period, granularity, buckets: [{ start, tickets, completed, timedOut, collectedHalalas, refundedHalalas }] }`
- `GET /breakdowns?period=` →
  `{ period, byCategory: [{ id, nameAr, tickets }], byBranch: [{ id, nameAr, tickets, completed, timedOut, collectedHalalas }] }`
- `GET /employees?period=&sort=&order=asc|desc` (sort from a whitelist, nulls last) →
  `{ period, employees: [{ id, fullName, branchId, branchName, active, openTickets, capacity, completed, timedOut, avgProcessingSeconds, completionRate }] }`.
  EMPLOYEE role only. An inactive employee is listed only if they finished work in the period. **No email.** Presence
  is not recomputed here: the page joins on `id` with the existing `GET /admin/availability`, so `computeStatus`
  stays the only status function.

### Employee (`/api/v1/staff/statistics/*`, EMPLOYEE only, limiter `staff-statistics` 120 per 15 min per staff)

- `GET /overview?period=7d|30d|90d` →
  `{ period, completed, timedOut, avgProcessingSeconds, open: { assigned, inProgress, total }, awaitingNotification }`
- `GET /trends?period=` → `{ period, granularity: 'day', buckets: [{ start, completed }] }`

There is **no `employeeId` parameter**. The id always comes from `req.staff.id`; sending one is a 400 (unknown key).

### Account (`/api/v1/me`, any staff role, ADR-046)

- `GET /me` → `{ account: { id, fullName, email, role, active, branch: { id, nameAr } | null, maxOpenTickets, createdAt } }`
  (`maxOpenTickets` is null for an admin). Limiter `account-read` 120 per 15 min.
- `PATCH /me` with strict `{ fullName?, email?, currentPassword? }` → `{ account }`. Limiter `account-update` 20 per
  15 min. Email change needs `currentPassword` (400 `currentPassword: required | incorrect`); a taken email is 409
  `EMAIL_TAKEN`. Password changes stay on the existing `POST /api/v1/staff/change-password`.
- **Since ADR-047:** a new email is only requested by `PATCH /me` (the answer has `pendingEmail`,
  `pendingEmailExpiresAt`); `POST /me/email/confirm {token}` applies it (400 `EMAIL_CONFIRMATION_INVALID`, 409
  `EMAIL_TAKEN`), `DELETE /me/email/pending` cancels it.

## 4. Security

- Guards on every route (`requireStaff, requirePasswordChanged` + role). 401 without a session, 403 for the wrong role
  (both tested).
- Employee scoping in SQL: every employee query takes `employeeId` as a required argument, and the controller passes
  only `req.staff.id`. A test with two employees proves A never sees B's numbers.
- Data minimisation: the statistics queries select no customer column (name, phone, email, answers). A test asserts
  the seeded customer name, phone and email never appear in any statistics response. The employee table has no email.
- SQL: `$queryRaw` tagged templates and `sqltag` fragments only; the granularity reaches SQL as a bound value checked by
  a `CASE`, never as text. DB errors go through the existing error handler (generic 500).
- `/me`: strict schema (role, branch, active, capacity, password and hash keys are 400), field-by-field data object
  (no mass assignment), explicit selects (no hash in any response), audit rows `account.update_name` and
  `account.update_email` with no values, CSRF unchanged.

## 5. Performance

- One query per dataset with database-side aggregates (`count(*) FILTER`, `sum`, `avg`, `generate_series`); the
  independent queries of one request run in parallel. No N+1: the employee table is a single grouped query.
- Existing indexes cover the open snapshot (`tickets(status, due_at)`, `tickets(employee_id, status)`,
  `tickets(branch_id, status)`). There is **no index on `tickets.paid_at`, `tickets.completed_at`,
  `tickets.timed_out_at` or `payments.paid_at`**, so the period filters scan the tickets table.
- At the expected volume (a few thousand tickets a month, a handful of admins, a 5-minute refresh, a limiter) a
  sequential scan is cheap. **No index was added**: there is no measurement that needs one, and each index slows every
  ticket write.
- **Done later (ADR-047):** `EXPLAIN ANALYZE` on a throwaway database with 300,000 tickets, 257,361 payments, 21,443
  refunds and 428,654 events. Migration `20261209090000_statistics_indexes` added partial indexes on
  `tickets(paid_at)`, `tickets(completed_at)`, `tickets(timed_out_at)` (each where set), `payments(paid_at) WHERE
status = 'PAID'` and `ticket_events(created_at)` for refund events; the refunded-money query now starts from the
  period's refund events. Median times, before → after:

  | Query                         | Before | After  |
  | ----------------------------- | ------ | ------ |
  | admin overview, 30 days       | 559 ms | 232 ms |
  | admin overview, 90 days       | 579 ms | 325 ms |
  | admin overview, 366 days      | 642 ms | 692 ms |
  | trends, 90 days by day        | 598 ms | 261 ms |
  | trends, 366 days by month     | 990 ms | 808 ms |
  | breakdowns, 30 days           | 241 ms | 169 ms |
  | employee performance, 30 days | 113 ms | 43 ms  |
  | employee overview             | 20 ms  | 20 ms  |
  | employee trends               | 19 ms  | 11 ms  |

  A year is most of the table, so the 366-day plans stay sequential scans (expected). What is left: the refunds that
  have no event are matched by a hash over all payments, and parallel workers cost about 85 ms to start. The next step,
  if needed, is a `refunded_at` column on refunds (a refund-workflow change, outside M7).

- Client: charts are a separate lazy chunk (`charts-*.js`, about 457 kB, 129 kB gzipped), loaded only by the
  dashboards; the public booking pages do not download it.

## 6. Tests

- `server/test/integration/statistics.int.test.js` (18 tests, real Postgres): a March-2025 fixture with hand-computed
  results (10 tickets, 3 completed, 5 timed out, average processing 4,500 s, customer wait 7,200 s, collected 3,260,
  refunded 450, net 2,810); the 23:30 Riyadh boundary; pending and failed payments and refunds excluded; a refund dated
  by its event; a duplicate-charge refund excluded; Sunday weeks; category and branch breakdowns; employee rows,
  sorting and completion rate; employee isolation; 401 and 403; invalid and injected queries; an empty database.
- `server/test/integration/account.int.test.js` (11 tests): both roles read and rename; email change with right, wrong
  and missing password; forbidden keys; no hash in responses; 401; CSRF; password change through the existing endpoint
  revokes a second session and keeps the current one.
- Client: `StaffDashboard.test.jsx`, `AccountPage.test.jsx`, `statistics.test.js`, and `AdminOverviewPage.test.jsx`
  (rewritten for the new page; the waiting-queue assertions are kept).

## 7. History

- **2026-12-08:** Plan written. Choices you made: Recharts for charts (over hand-written SVG); name freely editable,
  email only with the current password; `/me` reuses the existing change-password endpoint.
- **2026-12-08:** A first version added a cache-busting `&r=` parameter to refresh the dashboard. The strict schemas
  rejected it (400), so the page now owns its polling and calls `reload()`. Kept as a reminder that a strict schema is
  also a contract for the client.
- **2026-12-08:** "Employees" was left out of the admin sidebar: the admin employee API exists, but no page yet. A link
  to nothing would be worse than no link.
- **2026-12-08 (ADR-047):** You asked for the five open items. Done: measured indexes (§5), custom-range picker, CSV
  export of the employee table, employees pages (now in the sidebar), and email changes confirmed by a link. Also
  lazy pages with a loader, and the new company name.
