# ADR-064: More payment methods: Apple Pay, STC Pay and mada through Moyasar

Date: 2026-12-13. Status: Accepted (code). **Not production-ready for Apple Pay** until the domain is registered and a
real device payment succeeds; **STC Pay live** needs Moyasar to activate it on the merchant account. See "Status of
each method" below.

## Context

- The owner's client wants the checkout to offer Apple Pay, STC Pay and mada (and bank transfer), as on other Saudi
  sites. Only cards were offered: `methods: ['creditcard']` with `supported_networks: ['mada','visa','mastercard']`.
- Bank transfer is not a Moyasar method. It would be a manual feature (receipt upload, staff check, partial or late
  transfers), with a different ticket lifecycle. **Out of scope here**; it needs its own decision.
- Every money rule already exists and must not change: server-side amounts, payment intents (ADR-030) that lock
  amount, currency, description and callback, our payment id as the last part of the locked description, at most 5
  attempts per ticket, server re-fetch before every decision, one idempotent `settle()`, webhook secret token compared
  in constant time, reconciliation, refunds, guest payment, live/test separation.
- The form is the self-hosted npm package `moyasar-payment-form` 2.3.3 (ADR-052). Read from its code: methods
  `creditcard`, `applepay`, `stcpay`, `samsungpay`; with `use_payment_intent` every method posts its `source` to
  `POST /v1/payment_intents/{id}/fulfill` with the intent's client secret.

### What was checked against the real Moyasar sandbox (test keys only, 2026-12-13)

- **STC Pay with intents works.** A scratch script (test keys, refuses live keys, prints only statuses) created an
  intent (201), fulfilled it with `{source:{type:'stcpay', mobile}}` (201, status `initiated`, a `transaction_url` on
  `api.moyasar.com`), posted the sandbox OTP (200, `paid`), and re-fetched the payment with the secret key: `paid`,
  the intent's amount and SAR, source `stcpay`, **description kept** (so our payment id still links it).
- The page itself, in a phone-sized browser with `MOYASAR_METHODS=applepay,stcpay,creditcard`: the STC Pay button
  and card fields render; tapping STC Pay opens Moyasar's sheet; submitting a mobile called **our**
  `/payments/intent`, then `/payments/gateway-id`; the server re-fetched the payment: `initiated`, 30.00 SAR, linked
  to our row by the description. The automated browser could not complete Moyasar's OTP field (its own widget ignored
  synthetic typing), so OTP → paid was proven through the API above, not through the page.
- **Apple Pay was NOT verified.** It needs a registered domain, HTTPS, Safari on an Apple device with a card in Wallet.
  It uses the same fulfil call as the other methods, so the server side is the same; the browser side is unproven.

## Decision

### 1. The server decides the methods (env `MOYASAR_METHODS`)

- `MOYASAR_METHODS`: comma list from `creditcard`, `applepay`, `stcpay`. Default `creditcard`. Unknown names, repeats,
  an empty list, `mada` (a network, not a method) and `samsungpay` (not requested, not reviewed) stop the server at
  start-up with the setting's name.
- `MOYASAR_APPLE_PAY_LABEL`: the merchant name in the Apple Pay sheet. Required with `applepay`; printable ASCII only
  (the form refuses Arabic there).
- `APPLE_PAY_DOMAIN_ASSOCIATION_FILE`: path to the file from Moyasar's dashboard. Required in production with
  `applepay`.
- `POST /payments/start` returns, beside the existing public values, `methods`, `supportedNetworks`
  (`['mada','visa','mastercard']`, a frozen constant in `payments.policy.js`) and `applePay: {label, country:'SA'}` or
  `null`. Only public values: the secret key and webhook secret never leave the server (a test checks for `sk_`).
- The browser only filters that list (`KNOWN_METHODS`), never adds to it. **The method cannot move money rules**: the
  amount, currency, description and callback are locked in the server-made intent before the customer picks
  anything, and `settle()` checks amount and SAR again from Moyasar's own record.

Pros: nothing is offered that Moyasar has not activated (operators enable it deliberately per environment); a typo is
a start-up error, not a broken checkout. Cons: enabling a method is a deploy (env change + restart), not a dashboard
toggle. What can go wrong: someone enables `stcpay` or `applepay` before Moyasar activates it: customers see a method
that fails. The runbook checklist makes "activated in the dashboard" the first step; a failed attempt still costs no
money and counts toward the 5-attempt limit.

### 2. No change to verification or settlement

`gateway.toPayment()` keeps only id, status, amount, currency, refunded and our payment id, for every source. Apple Pay
tokens, card digits, STC Pay mobile numbers, OTPs and `transaction_url` are never read, stored or logged. `settle()`
is untouched. New tests show mada, Apple Pay and STC Pay payments map to the identical internal payment and that
`initiated`/`failed` STC Pay payments keep their status. Webhooks, reconciliation, refunds, duplicate settlement,
live/test checks are unchanged and their existing tests still pass. **No database migration.**

Pros: one settlement path to trust; nothing new to protect. Cons: reports cannot say "paid by Apple Pay" yet. If
needed later: a nullable `source_type` column on `payments` filled from Moyasar's record (never from the browser).

### 3. STC Pay: the OTP never touches our server

Moyasar's form posts the mobile to the intent and the OTP to Moyasar's `transaction_url`, both on `api.moyasar.com`
(already allowed on the pay page). Ramz never sees, stores or logs the mobile number or the OTP. After the OTP, the form
redirects to our existing return page (`?id=&status=&message=`), which ignores `status` and `message` and asks the
server, which re-fetches from Moyasar (unchanged rule: a redirect is never proof).

### 4. Apple Pay: the CSP is NOT widened

When `apple_pay` is configured the form injects `https://applepay.cdn-apple.com/jsapi/1.latest/apple-pay-sdk.js`.
**We do not allow it.** It is a mutable "latest" script that cannot be pinned with SRI, on the page that takes
payments. Apple Pay works through the browser's native `ApplePaySession` (Safari on iPhone, iPad, Mac), which the
form checks first; merchant validation goes to `https://api.moyasar.com/v1/applepay/initiate` (already allowed). The
blocked script leaves one CSP message in the console.

Pros: no unpinned third-party code with access to the payment page (XSS-equivalent supply-chain risk avoided); the
global and pay-page CSP are unchanged (a test pins "no apple.com, google.com, samsung.com or wildcard"). Cons: Apple
Pay only shows where native `ApplePaySession` exists; Apple's JS SDK would add it to some non-Safari browsers on Apple
devices (iOS 16+ Chrome/Edge through a QR flow). Revisit only if a measured share of customers needs it; the change
would be `script-src https://applepay.cdn-apple.com` on `/pay/:code` only, documented as an unpinned dependency.

SRI: not applicable to our own bundle (self-hosted, ADR-052); no hashes were added or invented.

### 5. Apple Pay domain file

`GET /.well-known/apple-developer-merchantid-domain-association` serves the configured file as `text/plain` (read once
at start-up; unreadable, empty or > 64 kB stops the server). It runs before the session, CSRF and the React fallback
(which would otherwise answer with `index.html` and fail Apple's check). Without the setting it is a 404. The file is
public by design (Apple must fetch it anonymously) and holds no secret.

Per **exact hostname**: production and staging each need their own registration and file.

### 6. Checkout page

- Heading "طريقة الدفع", a list of accepted methods from the server's list (text pills, not buttons: the real choice
  happens in Moyasar's form, which draws the official Apple Pay and STC Pay buttons), and one-line hints for Apple Pay
  (Safari on Apple devices) and STC Pay (mobile, then OTP from STC Pay).
- `on_initiating` refuses a second start while one runs (a double tap cannot use two of the 5 attempts) and, when the
  server refuses (attempt limit, expired ticket, gateway down), stops the form and shows the Arabic message instead of
  a gateway error.
- **The floating chat button is hidden on `/pay/:code`.** Found in the phone check: its fixed container covered the
  STC Pay sheet's pay button, so a phone customer could not pay with STC Pay. Still shown on the return page.

## Status of each method

| Method                                | Code             | Sandbox                                                          | Needs before production                                                                                                          |
| ------------------------------------- | ---------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| mada, Visa, Mastercard (`creditcard`) | Done (unchanged) | Proven earlier (ADR-030)                                         | Nothing new                                                                                                                      |
| STC Pay (`stcpay`)                    | Done             | API flow proven (initiated → OTP → paid, linked); page up to OTP | Moyasar activation on the live account (account manager or support); one real payment on staging and production                  |
| Apple Pay (`applepay`)                | Done             | **Not verified**                                                 | Domain registered per hostname, file deployed, real-device payment (amount rules in the runbook), only then enable in production |

## Consequences

- New env vars documented in `server/.env.example`; runbook section "Payment methods (ADR-064)" with dashboard steps,
  the manual device test plan and a production checklist.
- Tests: config validation, start-payment response, per-method mapping in the gateway, CSP pin, the well-known route,
  the form configuration, double start, Arabic refusals, the checkout list and the hidden chat button. They mock
  Moyasar; **they do not prove that Apple Pay or STC Pay work on a device**. That is the manual plan's job.
