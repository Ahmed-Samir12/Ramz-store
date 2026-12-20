# Requirements

## Purpose and scope

The client runs an electronic services office with 3 physical branches. This platform lets clients book and pay for a service online and collect it at the branch they chose. **The system does not perform the services**: it books, charges, tracks, enforces a deadline and notifies. Staff do the work at the branch.

In scope for v1: a store with 4 categories (Student, Individual, Institutional, Corporate) and sub-services; a read-only AI assistant; a booking form per service with branch choice and a ticket code; payment through Moyasar; automatic assignment to an available employee; a 24-hour deadline with automatic refund; employee and admin dashboards; manual WhatsApp notification on completion; email notices for timeouts and refunds.

Out of scope for v1: performing government services online, collecting government credentials, online delivery of results, mobile apps, customer accounts, coupons and loyalty, e-invoicing, automatic WhatsApp.

## Glossary

| Term          | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| Ticket        | One booking of one service by one client, with a public code such as `RZ-7K3M9Q` |
| Branch        | One of the 3 physical locations                                                  |
| Open ticket   | A ticket in status `assigned` or `in_progress`                                   |
| Idle ticket   | Assigned to an employee but not started (`assigned`)                             |
| Idle employee | Online employee with zero open tickets                                           |
| Deadline      | `due_at`: 24 hours after payment is confirmed                                    |

## Functional requirements

- FR-01 The home page shows the 4 categories; each lists its sub-services.
- FR-02 Each service page shows description, price, required documents and the AI chat widget. The documents are
  information only: what to prepare, with a note that nothing is uploaded on the site (removed 2026-12-18 by ADR-066,
  back 2026-12-20 by ADR-067).
- FR-03 The AI answers questions about services, prices, required documents and branches; it says the site does not
  collect documents (ADR-067). It cannot create, change or pay for anything.
- FR-04 Choosing a service opens a booking form generated from that service's form definition.
- FR-05 The client picks one of the 3 branches.
- FR-06 Submitting the form creates an unpaid ticket with a public code and the service name, then redirects to payment.
- FR-07 After payment is confirmed the ticket becomes paid and is assigned to an employee of the chosen branch.
- FR-08 Employees see their assigned tickets with a countdown to the deadline.
- FR-09 If a ticket is not completed within 24 hours of payment, it is marked timed out with the employee name and ID in a note, the client is refunded automatically, and the client is emailed.
- FR-10 When a ticket is completed the employee sends the client a WhatsApp message manually; the system prepares the message and records who notified the client and when.
- FR-11 Each employee has an overview page with open tickets and personal stats.
- FR-12 Each employee has an availability status and open-ticket count that drive assignment and are visible to admins.
- FR-13 The admin dashboard shows overall stats, employee performance and live availability.
- FR-14 Admins manage categories, services, branches and employees, and can reassign tickets.
- FR-15 Clients can track a ticket with its code and phone number.
- FR-16 (ADR-066) At the end of each category page (once), a client who did not find a service can request one:
  full name, Saudi mobile, requested service name and a description; the category comes from the page. No email, branch,
  documents or files. The client gets an opaque reference (SR-XXXXXXXX). It is not a booking and nothing is paid.
- FR-17 (ADR-066) Admins see the requests (طلبات الخدمات الجديدة), mark one under review, reject it with an optional
  reason, or create the service from it with the normal service editor (price, pricing model, booking form). The new
  service is published in the public catalog at once and linked to the request. The admin then opens a prepared
  WhatsApp message (name, service, price, link) and confirms separately that it was sent.

## Non-functional requirements (T8.7, finding F7)

Only targets the owner approved are requirements; the last row is a proposal. Where each one is checked is in the last
column.

| Area             | Requirement                                                                                                             | Source            | Checked by                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------- |
| Data loss        | At most 1 hour of data lost if the server is lost (RPO 1 h)                                                             | Q2, ADR-053       | hourly backup + `backup_stale` alert                       |
| Recovery         | Service back within 2 hours after losing the server (RTO 2 h)                                                           | Q7, ADR-053       | monthly restore drill (time in the log)                    |
| Backup retention | 35 daily and 3 monthly copies                                                                                           | Q7, ADR-053       | bucket lifecycle rules                                     |
| Speed            | Under 20 bookings/s, 50 tracking lookups/s and 10 payments/s: p95 booking < 500 ms, tracking < 300 ms, webhook < 500 ms | ADR-056           | load test; **not met on the laptop, to verify on staging** |
| Page quality     | Lighthouse mobile: performance >= 90, accessibility >= 95, best practices >= 95, SEO >= 90                              | M8 brief          | Lighthouse on staging                                      |
| Accessibility    | Keyboard use everywhere, visible focus, WCAG AA contrast, reduced motion respected                                      | M8 brief, ADR-060 | jsx-a11y lint, keyboard pass, contrast script              |
| Sessions         | Admin logged out after 2 idle hours; employee after 8 h; temporary password valid 72 h                                  | Q10               | integration tests                                          |
| Money            | A payment is never refunded twice; no refund without fetching the payment first                                         | ADR-034           | integration tests, refund worker                           |
| Data retention   | Closed tickets anonymized after 24 months; emails 30 days; webhook rows 90 days; service requests 24 months (ADR-066)   | ADR-042, Q15      | `data-retention` job                                       |
| Availability     | **Proposal, not approved:** 99.5 % a month (about 3.6 hours down), planned maintenance excluded                         | needs the owner   | outside `/healthz` monitor                                 |
