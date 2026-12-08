# M7: statistics, dashboards and the personal account page (T7.1–T7.5)

Branch `feat/m7-statistics` → `main`. Plan and metric definitions:
[m7-statistics-plan.md](m7-statistics-plan.md). Decisions: [ADR-045](../adr/0045-recharts-and-dashboard-shell.md),
[ADR-046](../adr/0046-self-service-account.md).

## What changes

- **Backend `modules/statistics/`**, all GET, strict queries:
  - `/api/v1/admin/statistics/overview`, `/trends`, `/breakdowns` and `/employees` (ADMIN only);
  - `/api/v1/staff/statistics/overview` and `/trends` (EMPLOYEE only; the id comes from the session).
- **Backend `modules/account/`:** `GET` and `PATCH /api/v1/me` (any staff role). Name is editable; email needs the
  current password; the password changes through the existing `POST /api/v1/staff/change-password`.
- **Client:**
  - A dashboard shell with a sidebar on desktop and a drawer on mobile, outside the public layout.
  - `/admin`: KPIs with deltas, five charts (Recharts, lazy chunk), employee performance, the live board and alerts.
  - `/staff`: six personal KPIs and a chart above the unchanged ticket lists.
  - A new `/staff/tickets` page, and `/me` for both roles.
- **One fix outside M7:** `landing()` no longer sends an employee to an `/admin` "from" (seen after an admin logout on
  a shared computer).

## What does not change

Authentication, sessions, CSRF, role middleware, payments and webhooks, refunds, ticket states, assignment, presence,
deadlines and existing API contracts. No migration.

## Security

- Every route is guarded; 401 and 403 are tested.
- Employee data is filtered in SQL on `req.staff.id`; a two-employee test covers it.
- No customer column appears in any statistics answer (tested).
- SQL is parameterized only.
- `/me`:
  - the body is strict and the update object is built field by field;
  - no hash in any answer;
  - email change re-checks the password;
  - audit rows carry no values;
  - per-staff limits.

## Checks (run on 2026-12-08, Windows, Node 24)

- `npm run lint`: clean. `npm run typecheck -w server`: clean.
- Server: 82 files, **1,340 tests passed** with `TEST_DATABASE_URL` set (real Postgres and Redis; no integration test
  skipped). New: statistics 18, account 11.
- Client: 39 files, **317 tests passed**. New: staff dashboard, account page, statistics helpers, landing (6).
- `npm run build`: ok; charts in their own lazy chunk (457 kB, 129 kB gzipped).
- `npm run audit:deps`: 0 vulnerabilities.
- Prettier: `prettier --check --end-of-line auto .` is clean. Plain `format:check` fails on this Windows checkout
  only because `core.autocrlf` gives untouched files CRLF endings (known since M6); Linux CI checks out LF.
- Browser (production build served by the server, Chromium):
  - Admin and employee dashboards, `/me` name edit (PATCH 200 through CSRF), logout and login.
  - Mobile 375 px: no sideways scroll; the drawer opens, Escape closes it and focus returns to the toggle.
  - **No CSP violation in the console.**
  - From an employee session, admin statistics return 403 and an injected `employeeId` returns 400.
  - Three problems found here, all fixed: chart labels drawn over the bars (RTL), the page scrolling sideways at
    375 px, and the post-logout landing on an admin page.

## Known gaps

- No `EXPLAIN` on a large table; no index added.
- No custom-range UI (the API accepts `from`/`to`).
- No CSV export.
- Changed emails are not verified.
- No admin employee page.
- Refunds are dated by their ticket event, since there is no `refunded_at` column.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
