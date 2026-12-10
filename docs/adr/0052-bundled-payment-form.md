# ADR-052: The Moyasar card form is bundled and served from our own origin

- **Status:** Accepted, 2026-12-09 (T8.1, release blocker H5). Supersedes the CDN loading in ADR-027 and ADR-030
  (the intent flow of ADR-030 is unchanged).

## Context

The pay page loaded `moyasar-payment-form@2.3.1` from `cdn.jsdelivr.net` at run time, with an empty Subresource
Integrity value. The pay-page CSP allowed `cdn.moyasar.com`, not jsDelivr, so in production the form would not have
loaded at all. And with the CDN allowed and no SRI, whoever controls that file controls the page where customers
type card numbers.

The same version is already a pinned dependency in `client/package.json`, with its integrity hash in
`package-lock.json`. Its files make no other run-time downloads for a card-only form: the only outside addresses in it
are `api.moyasar.com` (the payment API), a telemetry endpoint, and Apple, Google and Samsung Pay scripts used only when
those methods are enabled (they are not).

## Decision

- `PaymentForm.jsx` imports the package and its CSS with a dynamic `import()`. Vite builds them into their own hashed
  chunk (about 250 kB JS, 19 kB CSS), loaded only on the pay page and served from our origin.
- The pay-page CSP no longer allows any outside script, style, image or font. It adds only
  `connect-src https://api.moyasar.com` and `form-action https://api.moyasar.com` (3-D Secure posts there).
- Upgrades come as Dependabot pull requests; after each one, open `/pay/...` in a real browser and check the console.

## Evidence

Real browser on a production build (2026-12-09): the form renders with the card-network logos and the test-mode
banner, the console is empty (no CSP violation), and every resource came from our origin. Server test
`app.test.js` pins the pay-page policy. **Not verified:** a sandbox card payment and the 3-D Secure redirect (T3.7
checklist in `security-review.md`).

## Pros

- The card page runs only code that went through our review, lock file and build; no third party can change it.
- The CSP is the strictest it can be while still talking to Moyasar.
- No extra request to another host (faster, works if the CDN is down).

## Cons

- We must update the package ourselves; Moyasar fixes do not reach us until we merge and deploy them.
- The telemetry call inside the package is blocked by our CSP; Moyasar does not get its client error reports
  (privacy gain, small support loss).
- If a future version loads code at run time from another host, the CSP will block it: the upgrade check in a real
  browser catches that.

## What can go wrong

- Moyasar requires a newer form version (for example an API change): payments fail until we upgrade. Watch
  Moyasar's changelog; Dependabot opens the pull request.
- 3-D Secure needs a host our CSP does not allow: found by T3.7 row 3; add exactly that host.

## Revisit when

- Moyasar publishes an SRI-pinned build and CORS on its CDN (then either way is fine), or we enable Apple Pay or
  another method (it needs more hosts in the CSP).
