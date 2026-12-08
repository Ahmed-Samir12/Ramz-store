# ADR-047: M7 follow-ups: new name, lazy pages and loader, statistics indexes, custom range, CSV, employees pages, email confirmation link

- **Status:** Accepted, 2026-12-08. Branch `feat/m7-followups` (from `feat/m7-statistics`).
- **Asked for:** "do it", after the M7 report listed five open items (no index measurement, no custom-range picker, no
  CSV export, no email verification, no employees page). The same request also asked for lazy loading, a loading
  animation, and a new company name everywhere: **شركة الرمز الرقمية للخدمات العامة والتعقيب**.
- **Amends:** ADR-046 decision 4 (an email change is no longer applied at once). **Related:** ADR-014 and ADR-040
  (email outbox), ADR-022 (admin employee API), ADR-045 (dashboard shell), ADR-042 (retention).

## 1. New company name

**Decision.** The name now appears everywhere a user or a customer reads it:

- page titles (`usePageTitle` SITE) and `index.html`;
- headers and the dashboard sidebar;
- the chat assistant (Arabic answers);
- email subjects and footers (`BRAND`);
- the WhatsApp message;
- the README, runbook and build guide, and `.env.example`.

The English chat answers keep "Al-Ramz" (an English reader cannot use an Arabic name to search or refer to it).

**Trade-offs.**

- Good: one constant per side (`BRAND` on the server, `SITE` on the client), so the next rename is two lines plus copy.
- Bad: the name has 43 characters, so the header wraps on two lines on a phone. It was checked at 375px: no sideways
  scroll.

## 2. Lazy pages and a loading animation

**Decision.**

- `lazyNamed(load, name)` wraps `React.lazy` for our named exports. These stay in the first download:
  - the home page,
  - the public frame,
  - the not-found page.

  Every other page and both dashboard frames are their own chunk.

- Each frame (`Layout`, `AdminLayout`, `StaffLayout`) has its own `Suspense` around its `Outlet`, so the header and
  sidebar stay while a page loads. A top-level `Suspense` covers the frames themselves.
- The chat widget is lazy with no fallback, so nothing flashes.
- `Loader` is three animated dots with `role="status"` and a text label. It honours `prefers-reduced-motion`.
- `index.html` has a CSS-only boot loader inside `#root`, shown until React mounts. It has no inline script and no
  inline style, so the CSP is unchanged.

**Measured.**

- The first download went from 418.6 kB (124.3 kB gzipped) to 238.3 kB (74.7 kB gzipped).
- The home page loads 5 scripts.

**Trade-offs.**

- Good: visitors download 40% less before the first page.
- Bad: the first visit to each page costs one extra round trip, which is what the loader covers.
- Test cost: the first test of a file pays for compiling the chunks, so `asyncUtilTimeout` was raised to 5 s in
  `test/setup.js`. No assertion was changed.
- Risk: after a deploy, a tab still open on the old version can ask for a chunk that no longer exists. The page then
  shows the error boundary, and a reload fixes it. Not handled automatically yet.

## 3. Statistics indexes, measured

**Method.** A throwaway database (`ramz_perf`, dropped afterwards) held:

- 300,000 tickets;
- 257,361 payments;
- 21,443 refunds;
- 428,654 events.

Each endpoint was timed (median of runs) and read with `EXPLAIN ANALYZE`.

**Decision.** Migration `20261209090000_statistics_indexes` adds partial indexes:

- `tickets(paid_at)`, `tickets(completed_at)` and `tickets(timed_out_at)`, each only where the column is set;
- `payments(paid_at) WHERE status = 'PAID'`;
- `ticket_events(created_at) WHERE type IN ('refunded', 'refund_succeeded')`.

The refunded-money query was also rewritten to start from refund events inside the period, instead of every refund.

**Results (median, before → after).**

| Endpoint               | Before | After  |
| ---------------------- | ------ | ------ |
| Overview, 30 days      | 559 ms | 232 ms |
| Trends, 90 days by day | 598 ms | 261 ms |
| Employees              | 113 ms | 43 ms  |
| Overview, 366 days     | 642 ms | 692 ms |

The 366-day overview is unchanged: a year is most of the table, so a sequential scan is the right plan. The full table
is in the plan document §5.

**Trade-offs.**

- Good: the common periods are 2–3 times faster.
- Bad: five more indexes to keep on every ticket, payment and event write. They are partial, so they are small.
- Not done: a `refunded_at` column on refunds. That would make the money query simple, but it means changing the
  refund workflow, which M7 must not touch.

## 4. Custom range and CSV export

**Custom range.**

- A "فترة مخصصة" form with from/to dates, checked in the browser (`validateRange`): both set, in order, not in the
  future, at most 366 days. The server checks the same rules again.
- The selection lives in page state, and every statistics request carries it.

**CSV export.**

- It is built in the browser from data the page already has: the employee table, joined with live presence.
- It has a BOM (Excel opens Arabic correctly) and CRLF line ends.
- **Formula injection guard:** a text cell starting with `= + - @`, a tab or a carriage return gets a leading `'`.
  Names typed by an admin cannot become formulas in Excel.

**Trade-offs.**

- Good: no new endpoint and no new server attack surface.
- Bad: the export is limited to what the table shows. That is the point: there are no customer fields.

## 5. Employees pages

**Decision.** `/admin/employees` (list and add) and `/admin/employees/:id` (edit, activate or deactivate, reset
password) use the employee API that has existed since ADR-022. No server change.

- Admin accounts are listed but not manageable here. The server refuses them with `ADMIN_ACCOUNT_PROTECTED`, and the
  page says "من سطر الأوامر".
- An edit sends only the changed fields.
- Deactivation and a password reset ask first.
- A temporary password is shown once, with a copy button, and is never stored.
- The detail page keeps the employee in its own state, updated from each answer. A reload would unmount the page and
  lose the one-time password; the tests found this.

**Known gap.** The admin employee routes have no rate limiter of their own. They are admin-only, CSRF-protected and
audited. Noted for T8.1.

## 6. Email change confirmed by a link (amends ADR-046 decision 4)

**Why it changed.** ADR-046 applied a new email at once, after the current password. A typo then became the login
name, and the person could not get back in without an admin. M7 had been told not to add a token mechanism; this
request asked for one explicitly.

**Decision.**

1. **Request.** `PATCH /me` with a new email still needs the current password, and still answers 409 `EMAIL_TAKEN`
   for an address in use. It no longer changes `email`. Instead it stores on the employee:
   - `pending_email`;
   - `email_change_token_hash`, the SHA-256 of a 32-byte random token;
   - `email_change_expires_at`, 24 h later.

   In the same transaction it queues two outbox emails:
   - `STAFF_EMAIL_CONFIRM` to the **new** address, with the link;
   - `STAFF_EMAIL_CHANGE_NOTICE` to the **old** address, with the new address masked (`n***@domain`).

   The answer shows `pendingEmail` and `pendingEmailExpiresAt`, never the token or its hash. A new request replaces
   the old one, and the old link stops working. Audit row: `account.email_change_requested`.

2. **The link** is `BASE_URL/me/confirm-email#token=…`. The template builds it from the server's own origin, so an
   outbox row holds only the token and can never point to another site. The token sits in the **fragment**: browsers
   never send it to a server, so it stays out of access logs, proxies and the Referer header. The page reads it once,
   replaces the history entry to remove it, then posts it.
3. **Confirm.** `POST /me/email/confirm {token}` needs the **same account's session**, plus CSRF. It compares the token
   hash in constant time and checks expiry. It then applies the change with a conditional update (same hash, same
   address, not expired), so a cancel or a newer request in between wins.
   - Every failure is one answer: 400 `EMAIL_CONFIRMATION_INVALID`.
   - If another account took the address meanwhile, the answer is 409 `EMAIL_TAKEN` and the pending change stays.
   - Audit row: `account.update_email`.
   - A link opened while logged out goes to the login page and comes back with its token. `landing()` accepts only
     that exact shape.
4. **Cancel.** `DELETE /me/email/pending` is idempotent. Audit row: `account.email_change_cancelled`, only when
   something was cancelled.
5. **An admin setting the email** (`PATCH /admin/employees/:id`) clears any pending change, so a late confirmation
   cannot undo the admin's choice.
6. **The token in the outbox.** The outbox row needs the raw token until it is sent. The worker blanks the template
   data of a `STAFF_EMAIL_CONFIRM` row as soon as the row is SENT or FAILED. A confirmation older than 24 h is not
   sent at all (`STALE`).
7. **Database.**
   - Migration `20261209100000_staff_email_confirmation` adds three nullable columns and two `EmailKind` values.
   - CHECK constraints: the three columns are all set or all null, and `pending_email` is lower case.
   - The migration file has a rollback.
8. **Limits.**
   - `account-update` (20 per 15 min) covers requests and cancels.
   - `account-email-confirm` (10 per 15 min) covers confirmations. The token is 256 bits, so this only stops a loop.

**Options considered.**

| Question              | Chosen                         | Rejected and why                                                                                                          |
| --------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Where the token lives | Fragment of a link to our page | Query string: logged by servers and proxies, sent in Referer. A code typed by hand: worse to use, needs a stronger limit. |
| Who may confirm       | Only the account's own session | Anyone holding the link: a forwarded or leaked email would be enough to move a login.                                     |
| What is stored        | SHA-256 of the token           | The token itself: a database leak would allow confirmations. Argon2: pointless for 256 random bits.                       |
| Old address           | Gets a notice                  | Silent: a takeover would go unnoticed. Needs the old address to approve: locks out anyone who lost it.                    |
| Sessions on change    | Kept (as ADR-046)              | End them all: the email is not a credential; a suspected takeover calls for a password change, which does end them.       |

**Consequences.**

- Good:
  - a typo can no longer lock someone out;
  - nobody can claim an address they do not read;
  - the owner hears about a change at the old address.
- Bad:
  - a change takes an email round trip;
  - if email delivery is down, nobody can change their own email, though an admin still can;
  - until the email is sent, the raw token sits in `email_outbox.template_data` for a few seconds. A database reader
    could see it, but would also need that employee's session to use it.

## Tests

- Server:
  - `account.int.test.js` (16 tests on Postgres): request, emails, hash only, confirm, single use, wrong session,
    newer link, expired, cancel, a race for the address, admin override, CSRF.
  - `email.templates.test.js`: the link origin, the token pattern, an ignored stored URL, escaping, masking.
  - `email.worker.int.test.js`: token blanked after sending, a stale confirmation not sent.
  - `account.int.test.js` now builds a fresh app per test: the in-memory per-staff limiters are keyed by id, ids
    restart after each reset, and the new tests pushed one id over the limit.
- Client:
  - `AccountPage.test.jsx`: pending notice, cancel, confirm page, refusal, no token, and a logged-out link surviving
    the login.
  - `landing.test.js`: the confirm link is accepted and nothing else is.
  - Employees pages: 7 tests.
  - Custom range and CSV: in `AdminOverviewPage.test.jsx` and `csv.test.js`.
- Changed on purpose: the ADR-046 test "changing the email needs the correct current password" now expects a pending
  change and a link, because the behaviour changed at the user's request. `EMAIL_KINDS` now lists five kinds.
