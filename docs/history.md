# Decision history

- **2026-10-27** Initial concept: AI would create requests and send payment links; TypeScript and NestJS suggested. Superseded.
- **2026-10-28** Scope changed to booking only. AI is read-only. Stack: Express, JavaScript, Pug. Four categories, three branches, 24-hour deadline with automatic refund, employee and admin dashboards, WhatsApp on completion.
- **2026-10-29** Employee availability and automatic assignment added (ADR-009); `paid_unassigned` status added. Moyasar chosen (ADR-006, ADR-008 amended). WhatsApp changed to manual (ADR-012). Email notices added (ADR-014), Resend chosen. Defaults accepted: clock from payment, 3 tickets per employee, fixed prices, 30-minute unpaid expiry, Arabic first. No e-invoicing.
- **2026-10-30** **M0 implemented.** New decisions made during implementation: ADR-015 (pg and plain SQL, proposed), ADR-016 (node-redis). Finding: a CSRF token exposed as a plain value on `res.locals` created a session for every page view because Express copies `res.locals` on render; replaced by a `csrfToken()` function (ADR-003 notes). Verified against real Postgres and Redis: health checks, sessions, CSRF, rate limit counters, graceful shutdown, fail-fast configuration.
- **2026-10-30 (later)** Prisma chosen instead of `pg` plus plain SQL (ADR-017 accepted, ADR-015 superseded). `nodemon` added for `npm run dev`. Node requirement raised to 22.18+ because the generated Prisma client is TypeScript. Prisma error messages are withheld from logs because they can contain request data. `docs/build-guide.md` added: step-by-step instructions for every task so the system can be built by hand.
- **2026-10-30 (build guide)** `docs/build-guide.md` completed: 52 tasks (M1 to M8). Prisma schema validated by assembling it as the guide instructs; assignment, deadline sweeper, completion, presence, refund lease and statistics SQL run against real PostgreSQL; utility snippets run. Dev-only moderate advisory recorded in `docs/security.md`.
- **2026-11-03** React client chosen instead of Pug (ADR-018 accepted, ADR-003 partly superseded). The repository became an npm workspace with `server/` and `client/`. The server is now a JSON API under `/api` that also serves the built client; Pug, views, nonce CSP and the form body parser were removed; `GET /api/csrf` added; the client has a CSRF-aware API wrapper, RTL base styles, an error boundary and tests. Build guide updated for React.
- **2026-11-07** Fixed the documented Node requirement: installing the dev tools (jsdom) needs Node 22.22.2+ or 24.15+, not 22.18+. Root `engines` and `.nvmrc` (24) corrected. `engine-strict=true` stays, so an old Node fails early with a clear message.
- **2026-11-08** Code simplified at your request (ADR-019): removed `composition-root.js`, `types.d.ts`, `tsc` type checking, JSDoc annotations and the Prisma import lint rule. Modules are now plain files with routes, controller, service, repository and schemas. New layout: `src/env.js`, `src/config.js`, `src/database/`, `src/shared/middleware/`, `src/modules/`. Tests rewritten in the same simple style (46 server tests, 15 client tests). Added `docs/code-tour.md`. Found while testing: Vitest sets `BASE_URL=/` on its own, so the test setup forces `BASE_URL`.

- **2026-11-16 (T1.1 database design):** Added Category, Service, Branch and Employee core models. Kept customer information as ticket-level snapshots; no Customer model in v1. Added database CHECK constraints for non-negative service prices, employee capacity, employee branch requirements and branch coordinates. Added isolated PostgreSQL integration-test setup and guarded database reset.

- **2026-11-17 (T1.2):** Added workflow models for tickets,
  payments, refunds, ticket events, webhook events and email
  outbox. Customer information is stored as ticket snapshots,
  with no reusable Customer table. Added PostgreSQL CHECK
  constraints, partial indexes and integration tests for
  financial integrity, ticket assignment and idempotency.

- **2026-11-21 (schema review + T1.3):** Added `20261121120000_integrity_constraints`: CHECK constraints tying
  `pricing_model` to price fields, ticket total = unit price × quantity, status/timestamp consistency,
  `UNIQUE(email_outbox.ticket_id, kind)` plus a foreign key, lowercase staff emails, an index for expiring
  unpaid tickets, and `ticket_events.id` changed from BigInt to Int (BigInt breaks `res.json()`).
  Renamed the Prisma relation `Ticket.MonthlyAgreement` to `monthlyAgreement`. Seed script (T1.3) rewritten
  for service groups and pricing models; sample data only until OD-13 is answered.

- **2026-11-22 (T1.6 – admin employee management):** Added `/api/admin/employees` (list, read, create, edit, activate, deactivate, reset password), guarded by `requireStaff`, `requirePasswordChanged`, `requireAdmin`. Server-generated one-time passwords (differs from the build guide, which had the admin type it); admin accounts CLI-only (ADR-022). Added `POST /api/staff/change-password`, `requirePasswordChanged`, `Employee.passwordChangedAt` (a change or reset invalidates older sessions) and the `audit_log` table. Split the auth repository into `findStaffForLogin` (returns the hash) and `findStaffForSession` (never does). Deactivation and branch changes are refused while the employee has open tickets.

## 2026-11-26: M2 T2.1 and T2.2

- Mounted the public catalog router; added admin CRUD with a formSchema validator and the no-credentials guard.
- Client: public pages, staff login and change-password, admin screens, form preview.
- Fixed: employee ids above int4 returned 500, now 400.
- Decisions: ADR-023 (the file was written later, with the catalog split). Verified: 231 server tests (real Postgres and Redis), 35 client tests.

## 2026-11-27: catalog split (ADR-023)

- `modules/catalog/` is now the public, read-only module; the admin code moved to `modules/catalog-admin/` (mounted at `/api/v1/admin`). `form-schema.js` moved to `src/shared/`. Neither catalog module may import the other (ESLint rule plus `test/module-boundaries.test.js`).
- Simplified: the generic `crud()`, `crudService()` and route/controller factories were replaced by plain functions per table; the repository lists its `select` and `data` fields by hand; the admin guards are one `router.use` and a table test proves all 16 admin routes.
- Kept (your decision): `lockBranch` (`FOR UPDATE`) in branch deactivation. Found: it does not stop a concurrent employee create, because `employees.service` reads the branch without `FOR SHARE`; the TODO is in ADR-023.
- Found: the employees router's own copy of the guards masks a missing guard in catalog-admin; the guard test mocks that router out.
- API prefix stays `/api/v1`. The 25 `404` failures and the `X-CSRF-Token undefined` failure did not reproduce on the current tree: the full server suite passed before the change (231 tests).
- Verified: 377 server tests (27 files, real Postgres and Redis), 35 client tests, lint, `prettier --check` and the client build.

## 2026-11-27 (later): visual form builder (ADR-024)

- The service editor no longer has a JSON textarea. Admins add, remove, reorder and edit fields (text, number, select, date, checkbox) with a live preview. The API and the JSON shape did not change; no migration.
- Field names are generated once (`f` + 6 random characters from `crypto.getRandomValues`) and never change. The server now refuses a type change for a name that already exists (`field_type_changed`). It cannot see a rename (documented limit).
- `quantity` is a system field: PER_UNIT services must have exactly one (number, required, min 1); FIXED and MONTHLY may not use the name. `price x maximum quantity` must fit the 32-bit ticket total (`total_exceeds_limit`). The rules run on update only when the model, price or form is touched.
- `updateService` takes `SELECT ... FOR UPDATE` on the service row. A test with two parallel edits fails without it and passes with it.
- Forms the builder cannot show are displayed read-only and left unchanged unless the admin starts a new form.
- Recorded for T2.3/T2.5: server-computed totals, ticket field snapshots, a required checkbox means ticked.

## 2026-11-28: T2.3–T2.6 booking implementation

- Added public booking-options and booking-creation endpoints under `/api/v1`.
- Customer information remains in ticket snapshots. No Customer model or table was introduced.
- Booking form values are validated against the service's stored form schema.
- Ticket details store compact field-definition snapshots and validated customer answers.
- Pricing is calculated on the server using integer halalas and the ADR-024 quantity rules.
- Ticket creation and the `ticket_created` event are transactional.
- The branch row is locked FOR SHARE while a booking is created (coordinating with branch deactivation). Service, group and category are read without a lock.
- Added an IP rate limit, a honeypot and a per-phone unpaid-ticket limit.
- Added Saudi mobile normalization, including Arabic-Indic digits.
- ADR-025 proposes database-backed booking idempotency. No migration has been applied.

## 2026-11-29: T2.6 anti-abuse and unpaid ticket expiry

- Added the job runner (`src/jobs/runner.js`: no overlap, survives errors, stopped on shutdown) and the expiry job (every minute, one atomic statement, `FOR UPDATE SKIP LOCKED`, batches of 500). Cancelled tickets get a `ticket_expired` event (SYSTEM) and their PENDING payments become FAILED.
- Added the per-phone limit (5 unpaid tickets in 30 minutes, HTTP 429 `TOO_MANY_UNPAID_TICKETS`), a soft limit. Numbers live in `booking.policy.js`.
- Deviations from the build guide: the honeypot answers 400 instead of a fake success (kept from T2.3); the per-phone limit is 429 instead of 409.
- No migration. Tests: runner (fake clock), expiry (real Postgres, including concurrent sweepers and the pay-versus-expire race), anti-abuse over HTTP.

## 2026-11-29: T2.7 ticket tracking

- Added `modules/tracking/` (schemas, repository, service, per-code throttle, routes) and the `/track` page. One query on code AND phone; the view is a hand-written whitelist (service, branch, status, times; `expiresAt` only while unpaid). No customer data, price, answers or employee.
- Limits count failures only: `createLimiter` got a `skipSuccessfulRequests` option (IP, 10 per 15 minutes); the per-code counter reuses the login throttle store (reserve before lookup, reset on success, HMAC keys, fixed window).
- `publicCode` added to the log redaction list. Client: `lib/ticketStatus.js` (Arabic label for every status, refund sentence, times), `formatDateTime` (Riyadh time), nav link and a "track your ticket" button on the booking success screen.
- Deviations from the build guide: failures-only counting; 400 for malformed input and 404 for no match. No migration.

## 2026-11-30: Phase 1 of the frontend redesign (ADR-026)

- Added design tokens (`tokens.css`), re-skinned `base.css` and `site.css` to the purple identity, new header and navy footer, `LogoMark` and `Breadcrumbs` components, theme colour `#5141c8`.
- Kept class names and routes; removed the old gold button variant from the pages. No API or database change.
- Tailwind was not added (see ADR-026). Two colours differ slightly from the brief for contrast.
- Missing for later phases: business contact and branch data for the footer (no endpoint), about and services pages (do not exist), payment page (T3), employee and admin dashboards, analytics and AI assistant endpoints (do not exist).
- Verification: eslint clean, 112 client tests, build, screenshots at 1280px and 390px, no horizontal overflow.

## 2026-11-30 (later): Phase 2, step 1: Home page

- Home matches the reference board: hero (title, purple lead line, text, "ابدأ الحجز", "تعرّف على الخدمات"), an inline SVG illustration (laptop, checklist, calendar, clock), tinted category cards, and a three-step "how it works" section. The header has an "احجز الآن" button that goes to `/#categories` and scrolls there.
- Data: only `GET /catalog` (name, slug, service count). Icons, tints and taglines are client presentation in `lib/categoryStyle.js` keyed by slug; an unknown slug gets a neutral fallback without a tagline.
- New files: `styles/home.css`, `components/HeroArt.jsx`; tone tokens added to `tokens.css`; the hero rules moved from `base.css` to `home.css`.
- Not built, on purpose: "featured services" (the API has no featured flag), "why choose us" (marketing claims nobody has supplied), the "الخدمات" and "عن المكتب" menu items (those pages do not exist).
- Risk: the three steps describe today's flow (book, then track). When payment (T3) ships, update step text and the test.
- Verification: eslint, prettier, 117 client tests, build, screenshots at 1280px and 390px with no horizontal overflow.

## 2026-11-30 (later): Phase 2, step 2: Category and services listing

- `/c/:slug` now has a purple banner (category icon, name, tagline, service count) and a card per service (name, price, arrow button), grouped by service group, using the category's tone.
- Search: a client-side filter over the names already loaded, shown only when a category has 6 or more services (`SEARCH_MIN_SERVICES`). It ignores Arabic letter variants (أ/إ/آ/ا, ة/ه, ى/ي), diacritics and tatweel (`lib/searchText.js`). No API change.
- New files: `styles/catalog.css`, `lib/searchText.js` (+ test), `pages/Category.test.jsx`. `Category.jsx` rewritten.
- Not built: required documents and descriptions on the cards (the list endpoint does not return them; they are on the service page), category filters beyond name search (no data for them).
- Verification: eslint, prettier, 127 client tests, build, screenshots at 1280px and 390px with no horizontal overflow.

## 2026-11-30 (later): Phase 2, step 3: Service page, and the quantity-price fix

- Bug fixed: the booking page showed only the unit price and the success screen showed only the ticket code, so a per-unit booking (price x quantity) looked wrong in the UI although the server stored the right total.
- Fix: a live price summary on the form (`lib/pricing.js` `estimateTotal`, a preview that mirrors the server's rules; the server stays the only place the real total is calculated) and a ticket summary on the success screen (`TicketSummary`) that shows the server's own `unitPriceHalalas`, `quantity` and `totalHalalas`.
- Risk: the preview repeats server pricing rules. If discounts or tax are added, replace it with a server price-preview endpoint.
- Not changed: the tracking response whitelist (T2.7) still has no price.
- Service page redesigned: lavender header with the category icon, a details card, a required-documents checklist, and a sticky price card with the booking button (below the content on phones). A service without a usable price shows "unavailable" and no booking button, matching the server.
- Verification: eslint, prettier, 137 client tests (mutation-checked: breaking the multiplication or the success total fails the tests), build, screenshots at 1280px and 390px, no horizontal overflow.

## 2026-12-01: Phase 2, step 4: Booking form

- The booking page is now a numbered steps layout: contact details, service details (only when the service has its own fields), branch cards, and an order summary beside the form (service, chosen branch, unit price, quantity, total; below the form on phones).
- `Booking.jsx` split into `StepCard`, `BranchPicker`, `BookingSuccess` and `PriceSummary` (renamed heading "ملخص الطلب"). Logic unchanged: idempotency key, honeypot, error mapping, no price sent by the browser.
- The header uses the service's category icon and tone (`booking-options` already returns the category).
- Not built: "continue to payment" (no payment until T3). The email field stays required because the server requires it.
- Risk: `.track-facts` now serves four screens (tracking, summary, success); rename it to a neutral name in a cleanup pass. `.booking-form` rules in `site.css` are no longer used by the booking page (`.booking-header` is still used by Track).
- Verification: eslint, prettier, 140 client tests, build, screenshots at 1280px and 390px with no horizontal overflow.

## 2026-12-01: Smooth scrolling and a copyable ticket code

- Smooth scrolling app-wide with CSS (`scroll-behavior: smooth` on `html`, in `base.css`), plus `scroll-padding-block-start` (5rem, 8rem on phones) so the sticky header does not cover the target. Reduced-motion users keep instant jumps (the existing rule in `tokens.css`).
- `ScrollToTop` (in `Layout`): a page change jumps to the top at once; `#section` links and moves inside the same page are left to the browser. Before this, opening another page kept the old scroll position.
- Booking success: the card scrolls into view and the heading gets focus (the form was replaced but the page stayed scrolled to the old button).
- `CopyCode`: the ticket code is a button; one click or tap copies it (clipboard API, with a select-and-copy fallback for http pages and older browsers, and a manual-copy message if both fail). Hint "اضغط على الكود لنسخه", then "تم نسخ الكود ✓". The hint is a live region.
- Risk: the scroll offsets assume the header is about 68px (116px on phones). If the header gets more items, adjust them in `base.css`.
- Verification: eslint, prettier, 153 client tests (mutation-checked), build, and a real Chromium run: animated scroll (about 20 positions), heading below the header, instant jump with reduced motion, instant page-change reset, real clipboard content.

## 2026-12-01 — Frontend redesign, phase 3: ticket tracking

- Restyled `/track` with the shared `.svc-head` header and a two-column layout (form beside the answer from 56rem, stacked below).
- New `TicketTimeline` (ordered list, `aria-current="step"`, hidden state text so colour and icon are never the only signal). Steps come from `ticketTimeline(ticket)` in `lib/ticketStatus.js`: normal path received → payment → assignment → work → done; off-path for timed out / refund pending / refunded / refund failed / cancelled.
- Decision: the timeline shows only times the T2.7 whitelist sends (createdAt, paidAt, completedAt, timedOutAt). There is no assignment or start time in the API, so those steps show no time. Inventing them would be wrong data on a customer-facing page. If wanted later, it is a server change plus a new ADR.
- Decision: step labels are nouns ("إسناد الطلب"), never equal to a status label, so the badge and the timeline never repeat the same sentence.
- `ticketTimes` replaced by `ticketDeadlines` (only the unpaid-expiry and the work deadline while the ticket is still in progress); the past times now live in the timeline.
- The payment page is deliberately NOT built: it depends on T3 (Moyasar), which does not exist yet.
- Tests: timeline steps and current marker, timeout/refund path, unpaid deadline, plus mutation check (removing `aria-current` fails 2 tests). No privacy change: the code and phone still go only in the POST body.

## 2026-12-01: M3 payments (Moyasar)

- completed

## 2026-12-02: payment review.

- Found retry-after-decline refund bug, refund rows without a consumer, per-IP limiter on shared branch IPs, non-UUID metadata 500 loop

## 2026-12-03: M4 starts (T4.1)

- Added `modules/tickets/` (transition table + single-writer repository), `shared/ticket-status.js`, the guard test and the integration test. Payments now move tickets through it. Decision: Start is required before Complete (open to change).
- Open: T4.2 to T4.11. The batch expiry statement stays in `booking.repository.js` as a documented exception.

## 2026-12-03 (later): M3 review and payment intents (ADR-030)

- Reviewed the payment module against Moyasar's current docs. Foundation kept (one idempotent settle(), API re-fetch,
  lock order, refund of money that cannot pay the ticket). Findings: browser-controlled amount and metadata; a
  non-UUID metadata value caused a 500 webhook retry loop; per-IP limiter vs shared branch IPs; webhook dedupe could
  swallow the only useful retry; reconciliation could starve; payment CSP also covered the return page; setup webhook
  events were rejected.
- Changed: payments now use payment intents (server-fixed amount, our id in the locked description), one row per
  attempt (max 5), per-session limiter, narrower CSP, `client_secret` redaction, `MOYASAR_ALLOW_LIVE` launch gate.
  Migration `payment_intent_id`. No change to the ticket or refund tables.
- Blockers before real money: T4.9 (timeout sweeper) and T4.10 (refund worker) do not exist, so queued refunds are
  not paid out. Moyasar.js >= 2.3.0 script URLs and the CSP origins must be verified in a real browser.

## 2026-12-03 (later):

- payment review (intents, T4.1 fit). Fixes: gateway answer validation, outages no longer use up attempts, webhook GUID check, PaymentForm failed state and SRI hook. T4.4 assignment service, trigger after payment commit, one-minute drain job."

## 2026-12-04:

- T4.2 presence (heartbeat, toggle), T4.3 availability board. Trigger on coming online. Admin banner for tickets unassigned over 15 minutes. Employee home page created (placeholder for T4.6)

## 2026-12-05: M4 audit and T4.9

- Audit of M4 against the code: T4.1, T4.4, T4.2, T4.3 done; T4.5 done except the hook after complete (T4.7); T4.9 to T4.11, T4.6 to T4.8 open. `tasks.md` corrected (T4.2, T4.3 ticked; T3.7 unticked, it is a launch gate that still needs T4.9, T4.10 and the real-browser test).
- T4.9 added: `tickets/timeout.{policy,repository,service,job}.js`, started from `server.js`. One transaction per ticket, SKIP LOCKED, note with employee id and name, refund row and email queued in the same transaction, assignment requested after commit (ADR-033).
- Noted for T4.10: refunds also come from `settle()` for tickets that are CANCELLED or PAID, so the worker must read the `refunds` table, not ticket status.

## 2026-12-05 (later): two integration tests exceeded the 5 s default

- `availability.int.test.js` (30 parallel heartbeats) and `timeout.int.test.js` (3 sweepers x 30 tickets) failed with `TestTimeoutError`, not with an assertion. Cause: the work is serialized by design (one employee row lock; one transaction per ticket) and the default budget is 5 s.
- Fix: a 30 s budget on those two tests only, and bulk seeding in the sweeper test (3 queries instead of 60). Assertions unchanged.
- Watch for: if "Unable to start a transaction in the given time" ever appears, the pool (10) or `maxWait` (5 s) is the real limit and the heartbeat should stop taking a row lock.

## 2026-12-06: M4 completion plan; T4.9 and the T4.10 worker confirmed done

- Audited M4 against the code (`docs/plans/m4-completion-plan.md`). T4.9 (sweeper) and the T4.10 worker (PR #41, ADR-034) are implemented to the brief; `tasks.md` and the ADR index were behind and are fixed. The dead `open-decisions.md` link was removed from `docs/README.md`.
- Proved the refund worker tests can fail: eight deliberate breakages (no part-refund guard, no ticket ownership check, no lease, refunding without judging the fetched payment, email without a ticket move, attempt not counted at claim, null amount sent, no stop after the last attempt) each turned at least one test red; all reverted.
- Still open in M4: T4.5 drain on complete, T4.6, T4.7, T4.8, T4.10 admin queue, T4.11. Review items B4, H1, H2, H3, H4 are confirmed open in the code and are planned after M4.

## 2026-12-06 (later): T4.10 part 2, the admin refund queue (ADR-035)

- `modules/refunds/` gained routes, controller, schemas and `refunds.admin.service.js`; client page `/admin/refunds`. Two actions: retry a FAILED refund (ticket back to `REFUND_PENDING` when it was `REFUND_FAILED`, refund reset with attempts 0), and queue a refund for a `TIMED_OUT` ticket that has a PAID payment. Both audited, in one transaction, no Moyasar call.
- Found while designing: a failed refund for a duplicate charge or a late payment leaves its ticket in another state, so a queue of `REFUND_FAILED` tickets would have hidden that money. The queue is keyed on the refund row instead.
- `tickets.markRefundPending` takes an optional actor, like `markRefunded`. New `test/helpers/fixtures.js` for integration tests.
- Testing note: the three admin routers mounted before a new one carry their own guards and hide a missing guard; the integration test stubs them (the removed `requireAdmin` first slipped through, then turned the test red).

## 2026-12-06 (later): T4.6 + T4.7 employee tickets (ADR-036)

- New `modules/staff-tickets/`: `GET /staff/tickets`, `GET /staff/tickets/:code`, `POST /staff/tickets/:code/start` and `/complete`. Ownership is in every query; another employee's code is the same 404 as an unknown code. The phone appears only on a completed ticket and each view writes `ticket.contact_viewed`. Complete requests assignment for the branch after the commit (T4.5 done).
- `shared/whatsapp.js` (T5.1) and the notify button on the completed ticket page. "Mark as notified" (T5.2) and reminders (T5.3) stay open.
- Client: `StaffLayout` (owns the heartbeat, as ADR-032 asked), dashboard with `Countdown` driven by the server clock, `/staff/tickets/:code` page. `ticketCode` regex moved to `shared/schemas.js` (the payments schema imports it).
- Testing note: the presence router mounted before the new one carries its own guards; the integration test stubs it (removing `requireEmployee` turned the guard test red).

## 2026-12-07: T4.8 admin reassignment (ADR-037)

- `GET /admin/tickets` and `POST /admin/tickets/:ticketId/reassign` (`modules/tickets/admin-tickets.*`), `tickets.reassign` in the single writer (conditional on status, current owner and `due_at > now()`; never writes `due_at`; clears `started_at`), `/admin/tickets` page with a move form. Reasons are codes plus an optional 200-character note. `fromEmployeeId` makes two admins on the same screen have one winner.
- Race tests (real Postgres, loops): against complete (30), the sweeper around the deadline (20), deactivation of the target (20), automatic assignment (20). Removing the target row lock made the deactivation race fail in the first two iterations, three runs out of three.
- `STEPS` got a `keeps` list for the status-preserving step; the 100-pair transition test is unchanged. `usePolling` returns `reload()`.

## 2026-12-07 (later): T4.11 complete versus timeout race test

- `test/integration/complete-timeout.race.int.test.js`: 50 races (complete against two sweepers, a few ms before the deadline), a variant after the deadline (complete must always fail), a stale-sweeper variant and a three-sweepers-one-ticket variant. 12 runs in a row passed. Red when `due_at > now()` is removed from complete, and when the sweeper stops re-checking the status.
- The first version failed 2 runs in 5 with `completed_at == due_at`: a millisecond-rounding artifact of the assertion, not a race. Documented in ADR-033.

## 2026-12-07 (later): review item B4, the expiry job asks Moyasar (ADR-038)

- Confirmed in the code: `cancelExpiredUnpaid` cancelled a ticket 45 minutes after creation and failed its gateway-identified PENDING payments without asking Moyasar; reconciliation then ignored the FAILED row. Fixed: the job asks Moyasar about those payments first (outside any transaction) and settles the answer; a gateway error keeps the ticket; such payments are never failed by us and stay PENDING for reconciliation.
- Added a guard: money Moyasar took that settle() cannot match (outcome `unknown`) keeps the ticket and logs `expiry_paid_payment_unmatched`, instead of cancelling with no refund row.
- 10 regression tests, 6 of which failed against the old code (checked by running them against HEAD's booking module). The unmatched-money test goes red when the guard is disabled. The M3 grace test in `payments.int.test.js` relied on expiry not calling the gateway and inherited a mock from an earlier test; it now sets Moyasar's answer explicitly.
- `npm run check`: lint clean, 875 tests passed.

## 2026-12-07 (later): M5 plan and T5.1

- `docs/plans/m5-notifications-plan.md`: M5 state checked against the code, the email worker design (at-least-once with Resend idempotency keys), threat model, and the product owner's eight decisions (section 8). Baseline before M5: 875 server tests, 229 client tests, all green.
- T5.1 finished: the WhatsApp link builder normalizes every Saudi mobile spelling itself and strips control and bidi characters from the message (ADR-036 update). Message content unchanged by decision: name, service, code, branch.

## 2026-12-07 (later): T5.2 mark as notified (ADR-039)

- `tickets.markNotified` (single writer, not a status step), `tickets/notification.{repository,service}.js`, employee and admin routes, admin contact view (product decision 2: admins see the phone of a completed ticket, audited). Client: separate confirm button and "notified by" line on the employee ticket page; the admin buttons come with the T5.3 report page.
- Found while testing: removing the `COMPLETED` condition from the UPDATE left the HTTP tests green, because the service re-checks the status and the 409 rolls the write back. The SQL guards are therefore tested on the repository directly; removing any of the three conditions (status, owner, not yet notified) turns them red.

## 2026-12-07 (later): T5.3 reminders and the notification-delay report

- Employee dashboard: un-notified completed tickets stay until notified (before: gone after 24 hours), oldest first, "متأخر" after 30 minutes (product decision 8). Admin report and page `/admin/notifications` (average, p90, max, outstanding).
- Migration `20261207120000_notification_reminders`: partial index `tickets_unnotified_idx`. Chosen from EXPLAIN on 50 000 seeded tickets (12 ms full scan -> 0.5 ms); the statistics query and the employee list were measured and left without a new index. Evidence: `docs/plans/m5-t5.3-explain.md`.
- An existing test expected a 30-hour-old completed ticket to disappear from the list; it now uses a notified one (the un-notified case is the new reminder test).

## 2026-12-07 (later): T5.4 email outbox worker (ADR-040)

- `modules/notifications/`: policy (numbers, backoff, error classes), templates (Arabic RTL, HTML + text, escaped,
  from `template_data` only), provider contract (stub until T5.5), repository (claim with SKIP LOCKED + lease, fenced
  finish), service and job. Registered in `server.js` only when `RESEND_API_KEY` and `EMAIL_FROM` are set.
- Migration `20261207130000_email_outbox_delivery`: `provider_message_id` (unique) and two CHECKs (closes the
  plan's finding that `email_outbox` had none).
- `shared/text.js`: `cleanText` moved out of `whatsapp.js` (re-exported there) so emails and WhatsApp clean text the
  same way.
- Tests: policy and templates (unit), 19 worker tests on real Postgres with a provider mock that models Resend's
  idempotency keys, env pairing and sender validation, log redaction. Five mutations (no SKIP LOCKED, per-attempt key,
  no fence, no lease, no circuit stop) each turned tests red. Not verified: real Resend behaviour.

## 2026-12-07 (later): T5.5 Resend adapter, bounce webhook, suppression list (ADR-041)

- Adapter with `fetch` (no SDK), signed webhook `POST /webhooks/resend` (Svix, `node:crypto`), `email_suppressions`
  (migration `20261207140000_email_suppressions`), the worker skips suppressed addresses, admin endpoints
  `/admin/email-problems` (masked) and `/admin/tickets/:id/email` (audited). Settings `EMAIL_REPLY_TO`,
  `RESEND_WEBHOOK_SECRET`.
- Found while testing: Resend's docs spell the bounce type "Permanent" and "permanent"; compared without case.
- 44 new tests (adapter, signature incl. Svix's published vector, webhook and admin on real Postgres); five mutations
  turned tests red. Not verified: real Resend (no account). DNS and sandbox test are a manual checklist in the runbook
  with no owner yet; T5.5 stays unticked in tasks.md until they are done.

## 2026-12-07 (later): T5.6 booking email and the bounced flag (ADR-041 update)

- Email schema: added the 64/63 RFC lengths; 25 edge cases tested (spaces, case, CR/LF, quoted, IP literal, Arabic and
  punycode domains refused as a known limit). A refinement crash on `""` was caught by those tests before commit.
- Admin open-tickets list shows "البريد مرتجع" / "شكوى رسائل مزعجة"; notifications page lists email problems (masked,
  audited reveal).

## 2026-12-07 (later): email dev scripts

- `npm run email:preview | email:send-test | email:webhook-test` (server). The send test uses Resend's sandbox sender,
  so emails can be tried before a domain exists. Three tests cover the new repository helpers, including "never
  re-send a real ticket's email".

## 2026-12-07 (review fixes, branch `fix/medium-review`, ADR-042)

- The whole-project review found no critical or high issue and four medium ones; you chose to fix those first, on
  their own branch and PR.
- **S1:** the global rate limit is keyed on the staff id when logged in (office staff share one IP). The session now
  runs before the limiter.
- **S2:** argon2 runs behind a gate (2 at a time, 20 waiting, then 503 `SERVER_BUSY` with `Retry-After`), so a login
  flood cannot starve the thread pool that payments and emails use for DNS.
- **S3:** a retention job (hourly). Finished emails lose address and data after 30 days, webhook dedupe rows go after
  90 days, closed tickets are anonymized 24 months after creation. Audit log and suppression list are kept. Approved
  defaults; two changes from the approved text are recorded in ADR-042 (the email address is cleared too; hourly
  instead of nightly). Found while testing: `IN (SELECT … LIMIT n FOR UPDATE SKIP LOCKED)` can change more than n rows,
  so batches are picked in a CTE. The same pattern still exists in the unpaid expiry job (`cancelExpiredUnpaid`): it
  can only exceed its batch size, not cancel a wrong ticket; left for a follow-up (done the same day, see below).
- **Q4:** `@ts-check` + JSDoc on the payments, refunds, tickets, email and retention repositories; `npm run typecheck`
  is part of `npm run check`; new dev dependency `typescript` 7.0.2. This partly reverses ADR-019 by your choice
  ("Repositories only").
- Open: `monthly_package_agreements` also hold contact data and have no retention rule yet (product decision).

## 2026-12-07 (low review items, branch `fix/low-review`, ADR-042 addendum)

- **S6:** the refund finish is fenced on the claimed attempt, and the lease is re-checked right before a refund request
  (log `refund_lease_lost`). Moyasar still has no refund idempotency key; only a few milliseconds of risk remain.
- **B2:** a request that arrives during a failing assignment pass gets its own pass at once.
- **Expiry job:** the batch is picked in a CTE, like the retention job. No test reproduces the overshoot for this query.
- **B3:** shutdown waits for running jobs and assignment before closing the database. Found and fixed while doing it:
  a synchronously throwing job could have left the new runner stuck.
- **S8:** payment confirmation no longer waits for ticket assignment.
- Still open, low: S4 (bidi characters in names), S5 (anonymous session lifetime), S7, S9, B1, Q1–Q3, Q5–Q7.

- **2026-12-08 (M6, ADR-043):** First M6 plan used the OpenAI Responses API (masking, budget, circuit breaker, spend
  limit). You asked for a free chatbot and chose option 1: **a rule-based catalog assistant with no language model**,
  Arabic answers to Arabic questions and English to English, simple, no place for a model. Built T6.1 to T6.5 on
  `feat/m6-ai-assistant`: knowledge from the active catalog with a 60 s cache cleared after admin saves
  (`shared/catalog-cache.js`), `POST /api/v1/chat`, guardrails (per-IP limit, strict body, warnings, metadata-only
  log), an accessible widget, and a 49-case evaluation set that runs in CI (100%, developer-written questions). ADR-010
  amended. The OpenAI research is kept in ADR-043. Findings outside M6 are listed in the plan (local `.env`, CRLF
  and Prettier on Windows, no branch phone numbers, typecheck missing from CI).

- **2026-12-08 (ADR-044, simpler emails):** You asked why the email code was bigger than Resend's five-line example and
  chose "simple, keep the outbox, Nodemailer and Mailtrap in dev". Kept: the outbox worker (no lost or duplicated
  emails), templates, booking email validation. Removed: the Resend bounce webhook, `email_suppressions` (dropped by a
  migration), the admin email-problems list and bounced flag, `RESEND_WEBHOOK_SECRET`. Added: SMTP transport through
  Nodemailer for development (refused in production), `SMTP_*` settings. Trade-off accepted: bounces and complaints
  are watched in the Resend dashboard, not handled by the app. Branch `refactor/simple-email`.

- **2026-12-08 (M7 statistics and dashboards, T7.5 `/me`, ADR-045, ADR-046):** Branch `feat/m7-statistics` from `main`
  `b78c30f`. Your choices: Recharts for charts; name freely editable and email only with the current password; `/me`
  reuses the existing change-password endpoint. Built:
  - `modules/statistics/` (admin overview, trends, breakdowns, employee performance; employee overview and trends).
    The metric definitions the build guide left open are now fixed in
    [m7-statistics-plan.md](plans/m7-statistics-plan.md): Riyadh periods from the database clock, tickets by
    `paid_at`, refunds only when SUCCEEDED and dated by their event, processing time and customer wait kept apart.
  - `modules/account/` (`GET`/`PATCH /api/v1/me`).
  - A dashboard shell with a sidebar, outside the public layout. The admin overview has charts, a performance table,
    the live board and alerts. The employee dashboard has its own KPIs. The `/me` page serves both roles.

  No migration, no index (no measurement needs one yet), and no change to auth, sessions, CSRF, payments, refunds,
  state transitions, assignment, presence or deadlines.

  Found in the browser, not by tests, and fixed:
  - **chart labels over the bars:** RTL flips SVG `text-anchor`; fixed by making the chart surface LTR;
  - **a 375px phone scrolled sideways:** an implicit `auto` grid track grew to the board table; fixed with
    `minmax(0, 1fr)`;
  - **already there before M7:** after an admin logs out, the login page can carry `from=/admin`, so the next employee to log
    in on that computer landed on "admins only". `landing()` now honours an `/admin` `from` only for an admin; this is
    the only change outside M7, with 6 new tests.

  Open:
  - No `EXPLAIN` on a large table.
  - No custom-range picker in the UI (the API supports it).
  - No CSV export.
  - Email changes are not verified.
  - No admin employee page in the sidebar yet.

- **2026-12-08 (M7 follow-ups, ADR-047):** Branch `feat/m7-followups` from `feat/m7-statistics`. You asked why five
  items were left open and to do them, and also asked for lazy loading, a loading animation and the new name
  **شركة الرمز الرقمية للخدمات العامة والتعقيب** everywhere. Why they had been left open:
  - CSV was optional in T7.4.
  - Email verification needs a token, which the M7 brief forbade.
  - The employees page and the range picker were outside M7.
  - The large-table EXPLAIN was simply not done.

  Built:
  - **Rename** in titles, headers, emails, WhatsApp, chat and docs.
  - **Lazy pages:** the first download went from 124 kB to 75 kB gzipped. Added a `Loader`, a CSS boot loader, and a
    `Suspense` in every frame.
  - **Indexes:** EXPLAIN on 300,000 tickets, five partial indexes, and the refund query starts from the period's
    events. The common periods are 2–3 times faster; the table is in the plan document.
  - **Custom range** and **CSV export** with a formula guard.
  - **Admin employees pages**, on the existing API.
  - **Email change confirmed by a link** to the new address: hashed token, URL fragment, same session only, a notice
    to the old address, cancel. This amends ADR-046.

  Found by tests and fixed:
  - the employee detail page lost the one-time password on reload;
  - the account tests shared one app, so the per-staff limiter carried counts across tests.

  Handled at design time: an email link opened while logged out would lose its token at the login.
  `RequireSignedIn` now keeps the fragment, and `landing()` accepts only the confirm-link shape. This is covered by a
  test and was checked in the browser: logged out, open the link, log in, the email is confirmed.

  Still open:
  - after a deploy, a tab on the old version can fail to load a chunk (a reload fixes it);
  - the admin employee routes have no limiter of their own;
  - `notifications.int.test.js` took 6.1 s (over the 5 s limit) once in a full run and passed alone (load-related,
    file untouched).

- **2026-12-09 (M8 plan and T8.6, branch `feat/m8-release`, ADR-048, ADR-049, ADR-050):** Plan
  [m8-release-plan.md](plans/m8-release-plan.md) written after reading the docs, ADRs and code, with a baseline
  (server 1350/1350 tests; one client timing flake; Prettier noise from CRLF on Windows). Your decisions: Hostinger
  VPS with Nginx, recommendations elsewhere. You then asked whether PM2 would be simpler than Docker; after the
  trade-offs (PM2: fewer concepts; Docker: the tested image is the deployed one, one-command rollback, isolation) you
  chose to keep Docker and asked for plain instructions: [vps-guide.md](vps-guide.md) and one helper,
  `deploy/ramz.sh` (status, deploy vX.Y.Z, rollback, logs, restart, maintenance, create-admin).
  Built: multi-stage image (non-root, read-only, no npm in the runtime), `deploy/` compose with Nginx + certbot,
  Postgres and Redis on an internal network, owner/app/backup database roles, explicit migrations, blue/green
  `deploy.sh`, smoke test, maintenance switch that keeps webhooks flowing, CI image job (boot test, Trivy, SBOM),
  release workflow (staging, then approval), Dependabot for npm and Docker, `.gitattributes` (LF everywhere).
  Found and fixed while proving it:
  - `npm ci --omit=dev` kept TypeScript's native compiler, Prisma Studio and PGlite in the runtime image, because
    `@prisma/client` lists `prisma` and `typescript` as optional peers ("devOptional" in the lock file). The scan
    showed 15 HIGH Go CVEs in a compiler the app never runs. Fix: `--omit=optional` as well.
  - The Prisma engines must be downloaded at build time with `openssl` present, or `migrate deploy` tries to write
    into a read-only `node_modules`.
  - The base image had Debian security fixes not yet in it: `apt-get upgrade` in the runtime stage.
  - Docker Desktop on Windows drops a host-port connection now and then; the switch test now polls from inside the
    Docker network (Nginx never saw the failed request, which proved where it was lost).
    Evidence: boot test passed (first deploy, blue -> green and rollback with 226 and 123 requests during the switches,
    0 failed; app role refused CREATE/DROP/TRUNCATE/ALTER and the migration table; no published database ports; Redis
    needs its password; maintenance 503 with webhooks still reaching the app; clean shutdown in 3 s). Scan: no fixable
    HIGH/CRITICAL; 17 unfixed Debian findings listed. **Not done: anything on a real VPS.**

- **2026-12-09 (T8.1, branch `feat/m8-release`, ADR-051, ADR-052):** You asked again why the setup is so complex;
  answer: most files are the steps any VPS needs (PM2 included), written down; extras are blue/green, staging and
  scanning. You chose to keep Docker. Then the security review against OWASP ASVS 5.0 Level 2
  ([security-review.md](security-review.md)). Release blocker H5 fixed: the Moyasar form was loaded from jsDelivr
  without integrity and the CSP did not even allow that host; it is now the pinned npm package bundled by Vite and
  served from our origin, and the pay CSP allows only `api.moyasar.com` for API calls and form posts (checked in a
  real browser: form renders, 0 CSP errors, all files from our origin; a sandbox card payment is still the T3.7 job).
  The new route-inventory test (68 routes, access class each) plus a mutation check found that admin routes were
  protected by router mount order (F14): one explicit gate added. Also: temporary passwords expire after 72 hours,
  admin sessions after 2 idle hours (background polling marked and not counted; the plan said 30 minutes, you chose 2 hours after the trade-off: a dashboard left open to watch would log out every 30 minutes), previous secrets for rotation
  and a rotation runbook (the first draft used the owner role, which cannot change passwords; corrected after
  checking `NOCREATEROLE`), production refuses `TRUST_PROXY=0` and Redis without a password, four password names
  added to log redaction, `/healthz` not cached and limited in memory, a limit on admin employee writes, exact
  argon2 with its install script deliberately blocked, a clear Arabic message when the pay link is opened in another
  browser (H6 kept). Not done: T3.7 on staging, an outside penetration test.
- **2026-12-09 (T8.1, continued):** You found 30 minutes of admin idle time too short; after the trade-off (a
  dashboard left open to watch would log out every 30 minutes; a forgotten tab stays usable longer) you chose 2 hours.
  Before committing, the two dashboard tests that kept timing out in full runs were fixed at the cause (compiling the
  lazy chart chunk during a test, F13). The Los Angeles time-zone run found one unexplained refund-worker failure that
  eight reruns did not repeat (F17, open), and showed that Git Bash on Windows drops `TZ`.
- **2026-12-09 (T8.2):** Backups. The plan asked for a 15-minute recovery point with WAL archiving; you chose hourly
  encrypted dumps (one scheduled script, simple restore, up to one hour of bookings lost). Built: the backup image
  (pg_dump + age + rclone), hourly cron, off-site upload with retention 48 h / 35 days / 93 days, restore drill,
  disaster restore that refuses a database with data, and a read-only Moyasar reconciliation for the hour after the
  backup. The drill on 300,000 fake tickets took 75 s (restore 60 s). Found while measuring: a backup and a migration
  at the same time could hang the site (table locks), so deploys and backups now take turns (ADR-053).
- **2026-12-09 (T8.3):** Monitoring. Every background job now writes a heartbeat (job_runs); one alert check a minute
  runs rules for stopped jobs, failed refunds, unmatched payments, stuck tickets, emails, database connections, 5xx and
  slow requests, refused webhooks, backup age, disk space and the certificate. Messages go to Telegram and email
  (decision Q6), once, with reminders and a resolved message; two app instances never send twice (tested on real
  Postgres). An outside monitor of your choice receives a heartbeat every minute, so a dead server also alerts.
  Each rule has check and fix steps in docs/alerts.md (ADR-054).
- **2026-12-09 (T8.4):** Privacy (PDPL; not legal advice). You chose: erase removes personal data but keeps money
  records; identity by ticket code plus phone. Built: `ramz.sh customer-data export|erase` (admin only, audited,
  refused while a booking is open or money moves) and monthly agreements anonymised 24 months after they end (Q15);
  the retention job was run on a restored backup copy of 300,000 fake tickets: exactly the 10,000 allowed per run were anonymised, open tickets and payment totals did not change. A privacy page with a cookie statement and a notice line on
  the booking form were built, shown to you in the browser, and removed at your request: the site has no privacy
  notice (accepted risk; questions for your lawyer in docs/privacy-lawyer-notes.md, ADR-055).
- **2026-12-10 (T8.5):** Testing like a customer. You asked why a browser tool was needed; after the explanation you
  chose Playwright, a few real sandbox payments per run, and a fake Moyasar only on `.test` hosts. The suite books,
  pays through Moyasar's real 3-D Secure test page, lets an employee finish the ticket, tracks it, and checks the
  automatic refund: 6/6 pass. You also asked whether a ticket should exist only after payment; after the analysis
  (an attacker could fill a "pending checkout" table just the same; limits and expiry are the protection) you kept
  the flow (F19). The load test showed nothing fails at the target rates, but this computer's disk (14 flushes a
  second) is far too slow to judge speed: that waits for the staging VPS. Killing the app, Postgres or Redis lost no
  confirmed booking and the site came back within 2 to 12 s; with Redis down requests hang instead of showing an
  error (F21, open).
- **2026-12-10 (T8.8, part 1):** New look. You sent two reference pictures and asked for the same feel with our
  names and texts. Both dashboards now share one sidebar in the brand colour that folds to icons (your choice is
  remembered in this browser only), the overview starts with one header card ("مرحباً أحمد، إليك ملخص أداء الشركة."),
  KPIs are calmer cards with the change against the previous period only when it can be computed, and alerts are
  short rows with a severity word and a link. The homepage gained "من نحن" in your words and "ماذا يقول عملاؤنا؟":
  there are no real reviews yet, so it says so instead of inventing any (ADR-057). Found on the way: the mobile menu
  never moved keyboard focus into itself (an M7 bug), fixed. Judged on a local copy with 3,000 fake tickets; your
  database was not touched.
- **2026-12-10 (T8.8, reviews):** You asked for made-up reviews shown to customers as real; I declined that part
  (it misleads customers) and you chose a dev-only preview with sample cards plus a real review form. You decided: only
  customers with a completed ticket (code + phone, like tracking), an admin approves before anything is public, and the
  customer types the name shown. Built: "شاركنا رأيك" form, "آراء العملاء" admin page (publish / hide, audited), the
  homepage shows approved reviews, and the customer-data erase now deletes reviews too (ADR-058). Tried end to end in
  the browser on the preview database.
- **2026-12-10 (T8.8, public header and homepage look):** You asked for the new sections in the navbar, a nicer phone
  header with a side menu, no "احجز الآن" on the booking page, a floating hero picture, clearer section separation and
  a background picture. Done: header links to من نحن and آراء العملاء; below 64 rem a one-row header with a ☰ side
  menu (tablets too, because the full header wrapped there); the booking button hidden while booking or paying; the
  hero picture floats (still for reduced motion); dividers and title accents between sections; a CSS-drawn background
  of soft glows and dots. No photo was added: it needs one the company owns or has a licence for.
- **2026-12-10 (refund problem on the admin page):** You saw "هناك مشكلة في الاسترجاعات" and asked whether it came from our
  code or Moyasar. Neither: two old sandbox payments made before the 3 Dec payment change (ADR-030) and one fake
  preview ticket, each stopped on purpose by the "never refund what is not provably ours" rule. The real gap was that
  such a refund could never be closed. You chose an admin action: "إغلاق يدوي" on the refunds page, with a required
  note, audited, ticket marked refunded, counted in statistics, Moyasar and the customer not contacted (ADR-059).
  The preview refund was closed through the page; the two in your dev database are left for you.
- **2026-12-10 (T8.5 finished):** Full server run in Los Angeles time through PowerShell: 1455/1455, the email race
  (F23) not seen again. You approved the image build and scan (about 2-3 GB on C:, cleaned afterwards): passed, with 9
  Debian base findings that have no fix yet (accepted, in security.md). Docker was put back to only Postgres and
  Redis; Windows keeps about 3.5 GB in Docker's disk file until it is compacted.
- **2026-12-10 (T8.8 part 2, ADR-060):** Icons, manifest and link previews; one guarded reload for old tabs after a
  deploy (F6); a calm Arabic page when the app is down (502/504, code kept so monitors and Moyasar still see it); print
  styles; reduced motion stops endless animations; Tab stays inside the phone menu and staff drawer; review stars got
  a darker colour after the contrast check. Lighthouse on this laptop: accessibility, best practices and SEO 100,
  performance 33-72, judged unreliable here (busy machine, no compression locally); left NOT VERIFIED until a staging
  run. Bundle size noted as F25.
- **2026-12-11 (T8.7):** Runbook gained "Office procedures" (services, branches, employees, leavers, routine), each
  step checked against the code; three stale lines fixed. New go-live checklist (owner and check for every line; the
  staging load test is a required line because the laptop run missed the targets), handover document, and
  non-functional requirements (only approved targets; availability proposed). The plan's early findings were checked
  against the code: F1, F2, F3, F8, F10, F12 were already fixed, F11 decided, F4 still open (local set-up only).
- **2026-12-11 (PR #50, first CI run of the branch):** `check` passed; `image` failed at the boot test's last step
  because no job had run yet. Jobs first run 60 s after the app starts, and on GitHub's faster machine only 43 s had
  passed since the rollback step restarted the app. Test-only race, not an app bug: the boot test now waits up to
  90 s for the first heartbeat. Everything before it passed (blue/green, rollback, maintenance, backup, restore drill,
  alert rules).
- **2026-12-11 (branch hours, ADR-061):** hours become structured per weekday in Riyadh time (`weekly_hours`
  JSONB, 0-2 periods a day, closing by midnight at the latest; later hours go on the next day) and are shown to
  customers as Arabic 12-hour time with Latin digits (`9:00 ص – 5:00 م`, like the prices and dates) and no
  "(Asia/Riyadh)", on the booking page and in the chat assistant (English for English questions). Admins get one row
  per weekday with an open/closed switch and hour/minute/ص-م pickers (not `<input type="time">`, which follows the
  OS locale). The server validates with zod and formats the text, so the page and the chat cannot disagree. The
  first version of the migration renamed the old column; caught before pushing as a breach of the expand/contract
  rule (ADR-050) and redone as expand-only: the old text column stays and receives an Arabic copy, and a trigger
  drops stale structured hours if an older release edits the text after a rollback. Text in another format (the
  local `test-branch`) is kept and shown as-is until an admin re-enters it. Contract step (drop `working_hours`) is
  a later release.
- **2026-12-11 (manual test checklist):** `docs/manual-test-checklist.md` added for the owner's own click-through before
  showing the system: setup, every customer, staff and admin flow, the deadline refund (moved into the past in the
  development database only), and a section of errors and unexpected behaviour (bad input, payment surprises,
  stopped Postgres/Redis/app, staff conflicts). Every expected result was checked against the code; Redis down is
  listed as the known F21 (requests wait instead of failing), not as a new bug.
- **2026-12-11 (attendance board, report filters, ADR-062):** `/admin/availability` redesigned as a live board:
  header with a "مباشر" dot, last-update time and refresh; six summary cards (unavailable/away kept apart from
  offline); one panel per branch with compact counters, a compact empty state and a table with status pills and a
  "1 / 3 طلبات" workload bar; rows become cards on phones. Polling unchanged (one request every 15 s, never two at
  once); `usePolling` additionally returns `updatedAt` and `fetching`. `/admin/notifications` got a styled native
  period select and, for "فترة مخصصة", inline من/إلى date inputs checked before any request. The API had no date
  range, so after asking the owner `GET /admin/reports/notifications` gained optional `from`/`to` (Riyadh days, `to`
  inclusive, at most 90 days, not in the future, checked against the database clock); `?days=` is unchanged and the
  response adds `range`. `/me`: account facts now sit beside the password card. Verified: 390 client tests, the server
  suite incl. the notifications integration tests on real Postgres, lint, typecheck, build, and the three pages in
  the browser against a mock API (desktop and phone).
- **2026-12-11 (performance audit, ADR-063):** evidence-based audit on a throw-away local database with 300 000
  synthetic tickets, the built client and the browser pane (`docs/performance/audit.md`, numbers in
  `docs/performance/results.md`). Root cause of the slow sidebar collapse on `/admin`: the 220 ms column-width
  transition resized the page every frame and each Recharts `ResponsiveContainer` (default `debounce` 0) re-rendered
  its chart on every resize: 20–26 chart renders and 2–3 long frames (59–133 ms, script) per toggle. Fixed with one
  `ChartBox` wrapper that throttles re-measuring to 250 ms (longer than the transition), a clip on the chart plot for
  that moment, and the `localStorage` write moved out of the state updater: now 5 renders (one per chart), 0–1 long
  frames, 32–42 of about 42 frames painted; nav, active state, reduced motion and `ramz.sidebar.collapsed` unchanged.
  The dashboards now start downloading the chart chunk when their page loads (it waited for the API before:
  ~1 080 ms → ~280–465 ms). `usePolling`: a replaced loop (new period) can no longer clear `fetching` or set an error
  on the new path. Found and **not** changed: the refunded-money total scans all payments and refunds (75–230 ms, the
  main cost of the overview; trial rewrite reached 48–60 ms, left for its own task), a ~300 ms gap before dashboard
  requests (suspected React Suspense reveal throttle), `/me` remounting the employee layout (harmless extra heartbeat,
  ADR-032 kept), and the synthetic dataset modelling refunds unlike the app. No server code, migration, interval,
  security or caching change. Checks: lint, Prettier, client 395/395, server 1487/1487, typecheck, build.
- **2026-12-13 (payment methods, ADR-064, branch `feat/payment-methods`):** Apple Pay and STC Pay added through the
  same Moyasar form, the same server-made intents and the same `settle()`; mada stays a card network. The server picks
  the methods (`MOYASAR_METHODS`, default cards only, validated at start-up), so nothing appears before Moyasar
  activates it. STC Pay with intents was proven against the sandbox API (initiated → OTP → paid, description and our
  payment id kept) before writing code, and on the page up to the OTP step. Apple Pay is coded but NOT verified (needs a
  registered domain and a real device); Apple's unpinnable `1.latest` script stays blocked by the CSP, so Apple Pay
  relies on Safari's built-in support. New public route for the Apple Pay domain file (before session, CSRF and the
  React fallback). The phone check found the floating chat button covering the STC Pay sheet's pay button: hidden on
  the checkout. No migration; no change to settlement, webhooks, refunds, attempts or expiry. Bank transfer was left
  out (not a Moyasar method; it needs its own manual-review design).
- **2026-12-13 (real service catalog, ADR-065):** the client's list (91 services: 28 individuals, 29 establishments,
  30 companies, 4 monthly packages) is now `server/prisma/catalog-data.js`, loaded by
  `scripts/import-catalog.js` (dry run by default, same validation as the admin API, writes through the admin service
  with audit, matches by slug, a second run plans nothing). New categories `companies` and `packages`; 14 new groups;
  three development samples reused (same service, new prices). Descriptions written by the developer, to be reviewed by
  the client. Applied to the development database (112 changes) and checked in the browser (category pages, home
  cards, the per-contract booking form). Samples not in the list were left visible for the owner to decide.
- **2026-12-15 (main test run, two fragile tests fixed):** on the merged `main` (payments ADR-064 and catalog ADR-065)
  lint, typecheck and 408 client tests passed; 2 of 1 517 server tests failed, both test problems, not app bugs.
  (1) The pay-page integration test assumed the default cards-only methods, so a developer's `MOYASAR_METHODS` in
  `server/.env` broke it; it now compares with the configured settings (the default stays covered by
  `config.test.js`). (2) "two claimers at once never get the same row" failed at random with 4 of 5 rows claimed:
  `next_attempt_at` is `timestamptz(3)`, and rounding to the millisecond put the value up to 0.5 ms after the true time
  in about half of 2 000 measured samples, so a claimer starting at once saw the newest row as not yet due. Harmless in
  the worker (the next poll takes it); the test now enqueues rows due one second ago. 90 more rounds passed.
- **2026-12-18 (customer service requests, ADR-066, branch `feat/customer-service-requests`):** a customer who does not
  find a service asks for it from the category page: every service group ends with "خدمة أخرى / لم تجد الخدمة
  المطلوبة؟" (also shown when the search hides every service), an in-place form (name, Saudi mobile, requested service,
  description; the group comes from the section) and an `SR-XXXXXXXX` reference. It is not a booking: no ticket,
  payment or intent. New module `service-requests`, additive migration `20261218100000_service_requests` (CHECKs for
  every status/column pair, `UNIQUE(created_service_id)`, one `(status, created_at)` index). Admin page "طلبات الخدمات
  الجديدة": queue without personal data, audited detail view, review, reject (internal reason), and create-service
  with the same `ServiceForm` and the same server validation as the catalog; the service is created, published and
  linked in one transaction (`createServiceInTransaction` extracted from catalog-admin, which still has one
  implementation), cache bumped after commit; 5 rounds of 3 concurrent admins produced exactly one service each.
  Manual WhatsApp message with name, service, price and link, plus a separate audited "تم إرسال الرسالة" confirmation.
  Covered by the 24-month retention job and the customer-data script (an `SR-` reference + phone also verifies a
  requester). Required documents removed from the product (editor, admin API, service page, homepage, chat widget,
  assistant answers and eval set); the `required_docs_ar` column kept for expand/contract. Owner decisions left open:
  retention period of request contact data, phone-only requester identity, privacy notice, contract-step release.
- **2026-12-19 (one request button per category, CI image scan; ADR-066 and ADR-049 updates):** (1) at the client's request
  "خدمة أخرى / لم تجد الخدمة المطلوبة؟" now shows once at the end of each category page instead of after every service
  group. Requests therefore belong to a category (`category_id`, migration `20261219090000_service_request_category`,
  backfilled; the table was never released), the API takes `categorySlug`, the admin filters by category and chooses the
  group when creating the service. (2) The pull request's image job failed on CVE-2026-150246 in `login`/`passwd`: not
  caused by the branch; CI reused a cached `apt-get upgrade` layer older than the Debian fix. That layer is now rebuilt
  on every CI and release run (`OS_UPDATES` build argument).
- **2026-12-20 (required documents for every service, ADR-067, branch `feat/required-documents`):** the client asked for
  المستندات المطلوبة to be researched online and shown in each service, two days after ADR-066 removed them. They are
  back as information only: no upload, nothing collected, no migration (the column had been kept). The 91 lists are in
  `server/scripts/catalog-documents.js` with a source and a trust level each: 21 follow the authority's own page
  (Ministry of Commerce, Human Resources, Balady, Education), 48 are partly official, 22 are our own suggestion because no
  authority publishes one. Several authorities state that a service is automated and needs no documents; those lists
  hold the data the office needs. The admin API now refuses an item that asks for a password, a code or a platform
  login (the booking form's check). The import fills empty lists and never overwrites an edited one. The assistant lists
  the documents only when asked. Not approved by the client yet.
- **2026-12-21 (slugs stay manual, owner decision):** asked why the admin must type a slug for every service, category,
  group and branch. Option offered: the server makes one from the Arabic name (transliterated, a number added when taken)
  and the field becomes optional. The owner chose to keep typing them: readable English addresses, and English slug words
  let the assistant match English questions. Branch slugs are not shown to customers, so they could be generated later
  with no visible effect if typing them becomes a burden.
