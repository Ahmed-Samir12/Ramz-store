# ADR-027: Moyasar payments (M3)

- **Status:** Accepted, 2026-12-01. Amends ADR-006.
- **Decision:**
  1. **One `settle()` for every path.** The return page, the webhook and the reconciliation job all re-fetch the
     payment from Moyasar and call the same idempotent function. ADR-006 said "only the webhook marks paid"; the
     return page now does too, because it trusts only the API response, exactly like the webhook. Faster for the
     customer, same security.
  2. **Money that cannot pay the ticket is kept and refunded**: wrong amount (ticket cancelled), arrived after expiry,
     or a second charge for an already paid ticket. Each gets a `refunds` row and an event (`payment_mismatch`,
     `payment_after_cancel`, `payment_duplicate`). A duplicate charge's payment row is FAILED ("did not pay the
     ticket") because `payments_one_paid_per_ticket` allows one PAID per ticket. **The refund worker (T4.10) must
     decide from Moyasar's status, never from this column.**
  3. **Expiry grace:** a ticket with a PENDING payment that already has a gateway id gets 15 more minutes. (Amended 2026-12-07, ADR-038: after the grace the expiry job asks Moyasar first and never fails such a payment itself.)
  4. **Payment CSP only on `/pay/...`**: `cdn.moyasar.com` (script, style, img, font), `api.moyasar.com` (connect,
     form-action). Links into `/pay` use `reloadDocument`, because a single-page app keeps the CSP of its first load.
  5. **Codes stay out of API URLs** (POST bodies) and are redacted from logged page paths.
  6. **Webhook:** before the global JSON parser (64 KB limit), session and CSRF; constant-time token; ignores events
     of the other mode; the event row is written in the settle transaction (rollback means Moyasar retries).
- **What can go wrong:** Moyasar changes its form origins (watch the browser console on `/pay`); the metadata filter
  of the list API differs from what `findPaymentByLocalId` sends (reconciliation then only covers payments whose id
  the browser reported); a webhook slower than Moyasar's timeout is retried (harmless: idempotent).
- **Not verified:** the form script version, the list filter, real 3-D Secure in a browser.
