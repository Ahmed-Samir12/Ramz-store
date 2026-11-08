# ADR-012: Manual WhatsApp notification by the employee

- **Status:** Accepted, 2026-10-29. Supersedes the automatic outbox design of 2026-10-28.
- **Decision:** The system does not send WhatsApp messages. When an employee completes a ticket, the ticket page shows a "Notify client on WhatsApp" button that opens a click-to-chat link (`wa.me` with the client's phone in international format and a prepared Arabic message containing the ticket code and branch name). The employee sends it from their own WhatsApp, then confirms, which records `notified_at`, `notified_by` and a `client_notified` event. Completed tickets not yet notified stay highlighted on the employee dashboard, and the admin board shows the delay.
- **Pros:** no WhatsApp API, template approval, per-message cost or provider outage; quick to build.
- **Cons:** depends on employees remembering to send; the system cannot verify the message was sent (the confirmation is trust-based); the message comes from a personal or shared business number.
- **What can go wrong:** the client never learns the service is ready, or a wrong number gets the message. Mitigation: not-yet-notified highlight, admin report of notification delay, phone validation, tracking page.
- **Revisit when:** volume makes manual sending a bottleneck. The outbox design (ADR-014) is the upgrade path.
