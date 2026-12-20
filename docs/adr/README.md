# Architecture Decision Records

One file per decision. Never delete an ADR: when a decision changes, add a new one and mark the old one **Superseded** (keep its text). Each record states the context, the decision, pros, cons and what can go wrong.

| ADR                                                           | Decision                                                                        | Status                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------- |
| [001](0001-modular-monolith-on-express.md)                    | Modular monolith on Express 5                                                   | Accepted              |
| [002](0002-javascript-with-jsdoc-and-zod.md)                  | JavaScript with JSDoc checks and Zod                                            | Accepted              |
| [003](0003-server-rendered-pug-and-cookie-sessions.md)        | Server-rendered Pug and cookie sessions                                         | Accepted              |
| [004](0004-postgres-and-integer-money.md)                     | Postgres, money as integer halalas                                              | Accepted              |
| [005](0005-ticket-state-machine-and-event-log.md)             | Ticket state machine and event log                                              | Accepted              |
| [006](0006-payments-confirmed-by-verified-webhook.md)         | Payments confirmed by webhook, re-fetched from Moyasar                          | Accepted              |
| [007](0007-24-hour-deadline-with-stored-due-at.md)            | 24-hour deadline with stored `due_at`                                           | Accepted              |
| [008](0008-automatic-refunds-with-escalation.md)              | Automatic refunds with escalation                                               | Accepted              |
| [009](0009-employee-availability-and-auto-assignment.md)      | Employee availability and auto-assignment                                       | Accepted              |
| [010](0010-read-only-ai-assistant.md)                         | Read-only AI assistant                                                          | Amended by ADR-043    |
| [011](0011-guest-checkout-and-opaque-ticket-codes.md)         | Guest checkout, opaque ticket codes                                             | Accepted              |
| [012](0012-manual-whatsapp-notification.md)                   | Manual WhatsApp notification                                                    | Accepted              |
| [013](0013-security-baseline-and-no-credentials-rule.md)      | Security baseline, no credentials rule                                          | Accepted              |
| [014](0014-email-notices-with-resend.md)                      | Email notices with Resend                                                       | Accepted              |
| [015](0015-database-access-with-pg-and-plain-sql.md)          | `pg` with plain SQL, `node-pg-migrate`                                          | Superseded by ADR-017 |
| [016](0016-node-redis-client-for-sessions-and-limits.md)      | node-redis client                                                               | Accepted              |
| [017](0017-prisma-for-database-access.md)                     | Prisma for database access                                                      | Accepted              |
| [018](0018-react-client-with-vite.md)                         | React client with Vite, client/server monorepo                                  | Accepted              |
| [019](0019-simple-code-structure.md)                          | Simple code structure, no wiring file or type checking                          | Accepted              |
| [020](0020-password-hashing-and-login-throttling.md)          | Password hashing and login throttling                                           | Accepted              |
| [021](0021-staff-sessions-and-csrf.md)                        | Staff sessions, authorization source and CSRF                                   | Accepted              |
| [022](0022-admin-provisioned-staff-accounts.md)               | Admin-provisioned staff accounts                                                | Accepted              |
| [023](0023-split-public-and-admin-catalog.md)                 | Public catalog and admin catalog are separate modules                           | Accepted              |
| [024](0024-visual-form-builder-and-quantity-field.md)         | Visual form builder, stable field names, system `quantity` field                | Accepted              |
| [025](0025-booking-idempotency-proposal.md)                   | Booking idempotency key on tickets                                              | Accepted              |
| [026](0026-design-system-tokens-and-plain-css.md)             | Design system as CSS tokens in plain CSS                                        | Accepted              |
| [027](0027-moyasar-payments.md)                               | Moyasar payments: one settle(), extra money refunded, payment CSP               | Accepted (CSP: 052)   |
| [028](0028-payment-attempts-and-refund-amount.md)             | One payment row per gateway attempt, refund amount                              | Accepted              |
| [029](0029-ticket-state-machine-single-writer.md)             | Ticket status has one writer                                                    | Accepted              |
| [030](0030-payment-intents.md)                                | Payments through Moyasar payment intents                                        | Accepted              |
| [031](0031-assignment-locking.md)                             | Assignment locking and the deactivation contract                                | Accepted              |
| [032](0032-presence-and-availability-board.md)                | Presence, status function, availability board                                   | Accepted              |
| [033](0033-deadline-sweeper.md)                               | Deadline sweeper                                                                | Accepted              |
| [034](0034-refund-worker.md)                                  | Refund worker: lease, fetch first, bounded retries                              | Accepted              |
| [035](0035-admin-refund-queue.md)                             | Admin refund queue: failed refunds of any ticket, retry, queue                  | Accepted              |
| [036](0036-employee-tickets.md)                               | Employee tickets: list, Start, Complete, WhatsApp button                        | Accepted              |
| [037](0037-admin-reassignment.md)                             | Admin reassignment: locks, deadline kept, optimistic owner check                | Accepted              |
| [038](0038-expiry-asks-moyasar.md)                            | The expiry job asks Moyasar before ending a payment                             | Accepted              |
| [039](0039-mark-as-notified.md)                               | Mark as notified: one writer, idempotent, admin contact view                    | Accepted              |
| [040](0040-email-outbox-worker.md)                            | Email outbox worker: lease, idempotency key, fenced finish                      | Accepted              |
| [041](0041-resend-adapter-and-bounces.md)                     | Resend adapter, signed bounce webhook, suppression list                         | Amended by ADR-044    |
| [042](0042-review-hardening.md)                               | Review hardening: staff rate key, argon2 gate, retention, types                 | Accepted              |
| [043](0043-rule-based-catalog-assistant.md)                   | Rule-based catalog assistant, no language model (M6)                            | Accepted              |
| [044](0044-simpler-emails.md)                                 | Simpler emails: Nodemailer + Mailtrap in dev, Resend in prod, no bounce webhook | Accepted              |
| [045](0045-recharts-and-dashboard-shell.md)                   | Recharts (lazy chunk) and a dashboard shell outside the public layout           | Accepted              |
| [046](0046-self-service-account.md)                           | Self-service account /me: name, email with password, existing password change   | Amended by ADR-047    |
| [047](0047-m7-followups.md)                                   | M7 follow-ups: name, lazy pages, indexes, range, CSV, employees, email link     | Accepted              |
| [048](0048-hosting-and-topology.md)                           | Hosting: one Hostinger VPS, Docker Compose, Nginx + certbot, blue/green         | Accepted              |
| [049](0049-container-image-and-database-roles.md)             | Container image, explicit migrations, least-privilege database roles            | Accepted              |
| [050](0050-release-process.md)                                | Release process: digests, staging first, approval, expand/contract, rollback    | Accepted              |
| [051](0051-secrets-and-rotation.md)                           | Secrets: strict production checks, rotation without logging everyone out        | Accepted              |
| [052](0052-bundled-payment-form.md)                           | Moyasar card form bundled and served from our origin (no CDN in the CSP)        | Accepted              |
| [053](0053-backups-and-restore.md)                            | Backups: hourly encrypted dumps off-site, restore drill, payment reconciliation | Accepted              |
| [054](0054-monitoring-and-alerts.md)                          | Monitoring: job heartbeats, in-app alert check, Telegram/email, dead-man switch | Accepted              |
| [055](0055-privacy-requests-and-notice.md)                    | Customer privacy requests (code + phone), agreement retention, no privacy page  | Accepted              |
| [056](0056-e2e-load-and-resilience.md)                        | Browser e2e tests (Playwright, sandbox), local load test, drills                | Accepted              |
| [057](0057-dashboard-redesign-and-reviews.md)                 | Dashboard redesign, collapsible sidebar, homepage about us and reviews (no CMS) | Accepted              |
| [058](0058-customer-reviews.md)                               | Customer reviews: verified by ticket code + phone, approved by an admin         | Accepted              |
| [059](0059-close-refund-by-hand.md)                           | An admin can close a failed refund by hand (MANUAL, note, audit)                | Accepted              |
| [060](0060-site-polish-and-release-safety.md)                 | Icons, link previews, stale-chunk reload, unavailable page, print, keyboard     | Accepted              |
| [061](0061-structured-branch-hours.md)                        | Branch hours per weekday (Riyadh time), Arabic 12-hour display, expand-only     | Accepted              |
| [062](0062-attendance-board-and-notification-filters.md)      | Attendance board redesign, styled report filters, notifications from/to range   | Accepted              |
| [064](0064-payment-methods-apple-pay-stc-pay.md)              | Apple Pay, STC Pay, mada via Moyasar: server-chosen methods, no CSP widening    | Accepted (see status) |
| [065](0065-client-service-catalog-import.md)                  | The client's 91 services: data file + idempotent import script (dry run, audit) | Accepted              |
| [066](0066-customer-service-requests.md)                      | Customer service requests published as catalog services; no required documents  | Accepted              |
| ADR                                                           | Decision                                                                        | Status                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------- |
| [001](0001-modular-monolith-on-express.md)                    | Modular monolith on Express 5                                                   | Accepted              |
| [002](0002-javascript-with-jsdoc-and-zod.md)                  | JavaScript with JSDoc checks and Zod                                            | Accepted              |
| [003](0003-server-rendered-pug-and-cookie-sessions.md)        | Server-rendered Pug and cookie sessions                                         | Accepted              |
| [004](0004-postgres-and-integer-money.md)                     | Postgres, money as integer halalas                                              | Accepted              |
| [005](0005-ticket-state-machine-and-event-log.md)             | Ticket state machine and event log                                              | Accepted              |
| [006](0006-payments-confirmed-by-verified-webhook.md)         | Payments confirmed by webhook, re-fetched from Moyasar                          | Accepted              |
| [007](0007-24-hour-deadline-with-stored-due-at.md)            | 24-hour deadline with stored `due_at`                                           | Accepted              |
| [008](0008-automatic-refunds-with-escalation.md)              | Automatic refunds with escalation                                               | Accepted              |
| [009](0009-employee-availability-and-auto-assignment.md)      | Employee availability and auto-assignment                                       | Accepted              |
| [010](0010-read-only-ai-assistant.md)                         | Read-only AI assistant                                                          | Amended by ADR-043    |
| [011](0011-guest-checkout-and-opaque-ticket-codes.md)         | Guest checkout, opaque ticket codes                                             | Accepted              |
| [012](0012-manual-whatsapp-notification.md)                   | Manual WhatsApp notification                                                    | Accepted              |
| [013](0013-security-baseline-and-no-credentials-rule.md)      | Security baseline, no credentials rule                                          | Accepted              |
| [014](0014-email-notices-with-resend.md)                      | Email notices with Resend                                                       | Accepted              |
| [015](0015-database-access-with-pg-and-plain-sql.md)          | `pg` with plain SQL, `node-pg-migrate`                                          | Superseded by ADR-017 |
| [016](0016-node-redis-client-for-sessions-and-limits.md)      | node-redis client                                                               | Accepted              |
| [017](0017-prisma-for-database-access.md)                     | Prisma for database access                                                      | Accepted              |
| [018](0018-react-client-with-vite.md)                         | React client with Vite, client/server monorepo                                  | Accepted              |
| [019](0019-simple-code-structure.md)                          | Simple code structure, no wiring file or type checking                          | Accepted              |
| [020](0020-password-hashing-and-login-throttling.md)          | Password hashing and login throttling                                           | Accepted              |
| [021](0021-staff-sessions-and-csrf.md)                        | Staff sessions, authorization source and CSRF                                   | Accepted              |
| [022](0022-admin-provisioned-staff-accounts.md)               | Admin-provisioned staff accounts                                                | Accepted              |
| [023](0023-split-public-and-admin-catalog.md)                 | Public catalog and admin catalog are separate modules                           | Accepted              |
| [024](0024-visual-form-builder-and-quantity-field.md)         | Visual form builder, stable field names, system `quantity` field                | Accepted              |
| [025](0025-booking-idempotency-proposal.md)                   | Booking idempotency key on tickets                                              | Accepted              |
| [026](0026-design-system-tokens-and-plain-css.md)             | Design system as CSS tokens in plain CSS                                        | Accepted              |
| [027](0027-moyasar-payments.md)                               | Moyasar payments: one settle(), extra money refunded, payment CSP               | Accepted (CSP: 052)   |
| [028](0028-payment-attempts-and-refund-amount.md)             | One payment row per gateway attempt, refund amount                              | Accepted              |
| [029](0029-ticket-state-machine-single-writer.md)             | Ticket status has one writer                                                    | Accepted              |
| [030](0030-payment-intents.md)                                | Payments through Moyasar payment intents                                        | Accepted              |
| [031](0031-assignment-locking.md)                             | Assignment locking and the deactivation contract                                | Accepted              |
| [032](0032-presence-and-availability-board.md)                | Presence, status function, availability board                                   | Accepted              |
| [033](0033-deadline-sweeper.md)                               | Deadline sweeper                                                                | Accepted              |
| [034](0034-refund-worker.md)                                  | Refund worker: lease, fetch first, bounded retries                              | Accepted              |
| [035](0035-admin-refund-queue.md)                             | Admin refund queue: failed refunds of any ticket, retry, queue                  | Accepted              |
| [036](0036-employee-tickets.md)                               | Employee tickets: list, Start, Complete, WhatsApp button                        | Accepted              |
| [037](0037-admin-reassignment.md)                             | Admin reassignment: locks, deadline kept, optimistic owner check                | Accepted              |
| [038](0038-expiry-asks-moyasar.md)                            | The expiry job asks Moyasar before ending a payment                             | Accepted              |
| [039](0039-mark-as-notified.md)                               | Mark as notified: one writer, idempotent, admin contact view                    | Accepted              |
| [040](0040-email-outbox-worker.md)                            | Email outbox worker: lease, idempotency key, fenced finish                      | Accepted              |
| [041](0041-resend-adapter-and-bounces.md)                     | Resend adapter, signed bounce webhook, suppression list                         | Amended by ADR-044    |
| [042](0042-review-hardening.md)                               | Review hardening: staff rate key, argon2 gate, retention, types                 | Accepted              |
| [043](0043-rule-based-catalog-assistant.md)                   | Rule-based catalog assistant, no language model (M6)                            | Accepted              |
| [044](0044-simpler-emails.md)                                 | Simpler emails: Nodemailer + Mailtrap in dev, Resend in prod, no bounce webhook | Accepted              |
| [045](0045-recharts-and-dashboard-shell.md)                   | Recharts (lazy chunk) and a dashboard shell outside the public layout           | Accepted              |
| [046](0046-self-service-account.md)                           | Self-service account /me: name, email with password, existing password change   | Amended by ADR-047    |
| [047](0047-m7-followups.md)                                   | M7 follow-ups: name, lazy pages, indexes, range, CSV, employees, email link     | Accepted              |
| [048](0048-hosting-and-topology.md)                           | Hosting: one Hostinger VPS, Docker Compose, Nginx + certbot, blue/green         | Accepted              |
| [049](0049-container-image-and-database-roles.md)             | Container image, explicit migrations, least-privilege database roles            | Accepted              |
| [050](0050-release-process.md)                                | Release process: digests, staging first, approval, expand/contract, rollback    | Accepted              |
| [051](0051-secrets-and-rotation.md)                           | Secrets: strict production checks, rotation without logging everyone out        | Accepted              |
| [052](0052-bundled-payment-form.md)                           | Moyasar card form bundled and served from our origin (no CDN in the CSP)        | Accepted              |
| [053](0053-backups-and-restore.md)                            | Backups: hourly encrypted dumps off-site, restore drill, payment reconciliation | Accepted              |
| [054](0054-monitoring-and-alerts.md)                          | Monitoring: job heartbeats, in-app alert check, Telegram/email, dead-man switch | Accepted              |
| [055](0055-privacy-requests-and-notice.md)                    | Customer privacy requests (code + phone), agreement retention, no privacy page  | Accepted              |
| [056](0056-e2e-load-and-resilience.md)                        | Browser e2e tests (Playwright, sandbox), local load test, drills                | Accepted              |
| [057](0057-dashboard-redesign-and-reviews.md)                 | Dashboard redesign, collapsible sidebar, homepage about us and reviews (no CMS) | Accepted              |
| [058](0058-customer-reviews.md)                               | Customer reviews: verified by ticket code + phone, approved by an admin         | Accepted              |
| [059](0059-close-refund-by-hand.md)                           | An admin can close a failed refund by hand (MANUAL, note, audit)                | Accepted              |
| [060](0060-site-polish-and-release-safety.md)                 | Icons, link previews, stale-chunk reload, unavailable page, print, keyboard     | Accepted              |
| [061](0061-structured-branch-hours.md)                        | Branch hours per weekday (Riyadh time), Arabic 12-hour display, expand-only     | Accepted              |
| [062](0062-attendance-board-and-notification-filters.md)      | Attendance board redesign, styled report filters, notifications from/to range   | Accepted              |
| [063](0063-chart-resize-throttle-and-performance-baseline.md) | Chart resize throttle, early chart download, measured performance baseline      | Accepted              |
| [067](0067-required-documents-as-information.md)              | Required documents shown as information, never collected                        | Accepted              |
