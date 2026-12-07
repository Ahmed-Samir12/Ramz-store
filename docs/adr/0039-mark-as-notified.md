# ADR-039: Mark as notified

- **Status:** Accepted, 2026-12-07. Implements T5.2 of ADR-012 through the single writer of ADR-029. Plan:
  [m5-notifications-plan.md](../plans/m5-notifications-plan.md) (decisions 1 and 2).
- **Context:** ADR-012 makes WhatsApp manual: the employee opens a prepared `wa.me` link, sends the message from their
  own phone, then confirms. The columns `notified_at`, `notified_by_id` and the CHECK `tickets_notified_pair` exist
  since the first migration, but nothing wrote them. `tickets.guard.test.js` forbids `UPDATE tickets` outside
  `tickets.repository.js`, whatever the column, and `STEPS` in that file must list status transitions only
  (`ticket-state.test.js` walks it). The product owner decided that admins may also mark a ticket and see the customer's
  phone of a completed ticket (decision 2).
- **Decision:**
  1. `tickets.markNotified(db, ticketId, actor, { ownerId })` in `tickets.repository.js`, **outside `STEPS`** (the
     status stays `COMPLETED`). One conditional `UPDATE ... WHERE status = 'COMPLETED' AND notified_at IS NULL` (plus
     `employee_id = ownerId` on the employee path), database clock, and a `client_notified` event (actor EMPLOYEE or
     ADMIN, data `{}`) in the same transaction only when a row moved.
  2. `tickets/notification.service.js` holds the use case for both routes: run the update, re-read the row (READ
     COMMITTED: the new statement sees a concurrent winner's commit), and answer. Not mine or unknown -> `404`; not
     COMPLETED -> `409 TICKET_NOT_COMPLETED` with the current status; already notified -> `200` with **the first
     notification** and `alreadyNotified: true`. Idempotent by construction: a double click, two tabs or a concurrent
     admin give one event and the same answer.
  3. Routes: `POST /api/v1/staff/tickets/:code/notified` (employee guards, per-employee action limit, the code resolved
     with the owner filter, ADR-036) and `POST /api/v1/admin/tickets/:ticketId/notified` (admin guards, per-admin
     limit, audit row `ticket.notified_marked` in the same transaction). No body: the actor and the time come from the
     server. CSRF from `app.js`.
  4. `GET /api/v1/admin/tickets/:ticketId/contact` (decision 2): name, phone and the WhatsApp link of a COMPLETED
     ticket only (the phone is selected by a SQL `CASE`, as in ADR-036), and every view writes `ticket.contact_viewed`
     in the same transaction. Never the email.
  5. Client: the WhatsApp button stays a plain link; a separate "تم إبلاغ العميل" button asks "هل أرسلت الرسالة للعميل
     فعلاً؟" before posting, then the page shows who notified and when.
- **Pros:** one writer and one rule for both roles; the database settles races (proven: 30 rounds of 12 concurrent
  marks, employees and an admin mixed, always one event); no customer data in events; every view of a phone leaves a
  trace.
- **Cons:** the confirmation is trust-based (ADR-012): the system cannot see the WhatsApp message. An admin who marks a
  ticket is recorded as the notifier even if an employee sent the message. The service re-checks what the UPDATE already
  checked (status, owner), so the SQL guards are tested directly on the repository (a service-level test cannot see a
  missing SQL condition because the service rolls back).
- **What can go wrong:**
  - An employee marks without sending. Mitigation: the delay report (T5.3) and the tracking page; nothing technical.
  - A future status after COMPLETED (none exists) would make the ticket unmarkable. The UPDATE names the status
    explicitly, so the failure would be visible (409), not silent.
  - The admin contact route widens who sees phones. Every view is audited; the audit log must be reviewed (M7/M8).
- **Revisit when:** WhatsApp becomes automatic (ADR-012's upgrade path) or a ticket can be reopened after completion.

- **Update (2026-12-07, T5.3): reminders and the delay report.**
  1. The employee list (`GET /staff/tickets`) has three groups: open tickets by deadline, then **every** completed
     ticket whose customer was not notified (oldest first, however old), then tickets notified in the last 24 hours.
     Each item carries `notifiedAt` and `notifyLate` (database clock, `notified_at IS NULL` and completed at least
     `NOTIFY_LATE_MINUTES` = 30 minutes ago, product decision 8). The page marks late items in text ("متأخر"), not only in
     colour. Before this, a completed ticket left the dashboard after 24 hours whether or not the customer was told.
  2. `GET /api/v1/admin/reports/notifications?days=30` (admin, 1 to 90 days, unknown parameters refused): count,
     average, p90 (`percentile_cont(0.9)`) and maximum of `notified_at - completed_at` for tickets completed in the
     window, plus the exact count of outstanding tickets, how many are late, and the 20 oldest (code, service, branch,
     employee, waiting minutes). No customer data. Admin page `/admin/notifications` with the contact view and the mark
     action.
  3. **One index, chosen from EXPLAIN** (`plans/m5-t5.3-explain.md`, 50 000 tickets): the partial index
     `tickets_unnotified_idx ON tickets (completed_at) WHERE status = 'COMPLETED' AND notified_at IS NULL` (migration
     `notification_reminders`) turned the outstanding list from a 12 ms full scan into a 0.5 ms index scan, and it only
     ever holds the outstanding rows. No index for the 30-day statistics (admin-only, a full scan of 26 to 53 ms at 50 000
     rows) or the employee list (3 ms on `tickets_employee_id_status_idx`); revisit at about a million tickets.
  - **Risk:** an employee with more than about 30 forgotten tickets sees only the oldest (the list stops at 50). The
    admin report always shows the exact count.
