# ADR-028: One payment row per gateway attempt, and refund amounts

- **Status:** Accepted, 2026-12-02. Amends ADR-027.
- **Context:** The Moyasar form lets a customer retry after a decline or an abandoned 3-D Secure step. All attempts carry the same `metadata.payment_id`. ADR-027 assumed one gateway payment per local payment, so a successful retry was refunded while the ticket stayed unpaid.
- **Decision:** `settle()` creates a PENDING row for each new gateway payment id (`createAttemptPayment`) and settles it normally. Only a charge made while the ticket is already paid, cancelled, or for the wrong amount becomes a refund. Refund rows store the amount actually charged (`refunds.amount_halalas`). Moyasar metadata is accepted only if it is a UUID. The payment limiter is keyed by session, and the Moyasar CSP applies only to `/pay/:code`.
- **Pros:** a retry pays the ticket; the refund worker knows what to return; a hostile metadata value cannot cause a 500 retry loop.
- **Cons:** several payment rows per ticket, so reports must count `status = PAID`; one extra migration.
- **What can go wrong:** the refund worker (T4.10) is still missing, so refund rows are not yet paid out; a late payment after cancellation is only caught if its webhook arrives, until the daily settlement diff exists.
- **Revisit when:** moving to Moyasar Invoices or the token flow.
