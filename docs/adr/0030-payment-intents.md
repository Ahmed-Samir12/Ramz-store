# ADR-030: Payments through Moyasar payment intents

- **Status:** Accepted, 2026-12-03. Amends ADR-027 and ADR-028; replaces the "metadata.payment_id" linking.
- **Context:** Review of M3 found that the browser chose the amount, `metadata` and `given_id` of every payment (the
  publishable key is public). A wrong amount was only detected after the charge (cancel and refund), a non-UUID
  `metadata.payment_id` caused a 500 retry loop on the webhook, and the form version pinned (1.15.0) predates intents.
- **Decision:**
  1. The server creates a payment intent (secret key) for the ticket price read from the database. The intent locks
     amount, currency, description and callback_url. The browser only fulfils it with the single-use client_secret.
  2. One intent and one `payments` row per click on "pay" (a decline consumes the intent). Maximum 5 attempts per
     ticket. The intent is created in the form's `on_initiating`, because it expires one hour after creation.
  3. Our payment id is the end of the intent's DESCRIPTION. `metadata` and `given_id` are browser-controlled and are
     never used to link a payment. A description without a UUID means "not ours" (no exception, no retry loop).
  4. Webhook dedupe no longer skips a retry: settle() is idempotent by itself and the event row is audit only.
  5. Reconciliation only checks payments that have a gateway id (abandoned page opens cannot starve it). A payment
     whose browser never reported its id AND whose webhook was lost is not found until Moyasar's webhook retries.
  6. The payments limiter is per session (offices share an IP), with a high per-IP ceiling. The payment CSP applies
     only to `/pay/<code>`. `client_secret` is redacted from logs. Live keys need `MOYASAR_ALLOW_LIVE=true`.
- **Pros:** the amount is fixed before any card is typed; tampering is impossible instead of detected; one row per
  attempt matches Moyasar's model; the secret key never reaches the browser.
- **Cons:** one more Moyasar call per attempt (a few hundred ms); Moyasar.js >= 2.3.0 is required; the client_secret
  is a credential to protect; Moyasar's script still runs on our origin (card data exposure if the CDN is
  compromised). A hosted checkout page would remove that exposure at the cost of a redirect: not chosen now.
- **What can go wrong:** the form script URL or CSP origins differ from what is configured (the form fails to load:
  test in a real browser, console open); the intent expires if the customer sits on the page for an hour (the form
  creates a new one on the next click); a refund queued by settle() is never paid until T4.10 exists (hence the gate).
- **Not verified:** the Moyasar.js 2.x CDN path, whether the form injects inline styles (the CSP has no
  `unsafe-inline`), what the `webhook_verification` event contains, and whether the payment list API can search by
  description.
