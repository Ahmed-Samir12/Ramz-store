# ADR-008: Automatic refunds that check state first and escalate on failure

- **Status:** Accepted, 2026-10-28. Amended 2026-10-29 for Moyasar.
- **Decision:** `timed_out` leads to `refund_pending`. A refund row has a unique constraint per payment. No idempotency key for refunds was found in the Moyasar documentation read on 2026-10-29, so a retried refund request could refund twice. Before every attempt the worker fetches the payment from Moyasar and skips the refund if it is already refunded; the `payment_refunded` webhook is treated as confirmation. Failed attempts retry with backoff; after N failures the ticket becomes `refund_failed` and appears in an admin queue. The client is emailed (ADR-014).
- **Pros:** no double refunds, no silent failures.
- **Cons:** the money may take days to reach the client's bank, and the wording shown to the client must say so.
- **What can go wrong:** money lost track of. Mitigation: daily report of tickets stuck in `refund_pending` or `refund_failed`.
