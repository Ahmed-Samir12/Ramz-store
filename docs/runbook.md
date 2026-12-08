# Runbook (development)

## First run

```bash
docker compose up -d                  # Postgres 17 and Redis 7, plus a separate ramz_test database
cp server/.env.example server/.env    # then replace both secrets (see the comment in the file)
npm ci                                # installs client and server; also runs `prisma generate`
npm run dev                           # API on http://localhost:3000, React on http://localhost:5173
```

Open **http://localhost:5173**. In development the browser only talks to the Vite server, which forwards `/api`, `/livez` and `/healthz` to the API, so cookies and CSRF behave exactly as in production.

Needs Node 22.22.2+ or 24.15+ (`.nvmrc` says 24): the server alone needs 22.18+, because the generated Prisma client is TypeScript and runs through Node's built-in type stripping. `nodemon` is a dev dependency of the server, so `npm run dev` uses the local copy even if you also have it installed globally.

Check it: `curl localhost:5173/livez` and `curl localhost:5173/healthz` (the second needs Postgres and Redis).

## Everyday commands (run from the repository root)

| Command                                             | What it does                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`                                       | API (nodemon, readable logs) and the React dev server together               |
| `npm run dev -w server` / `npm run dev -w client`   | Only one of them                                                             |
| `npm run check`                                     | Lint, format check, tests and the client build (run before every push)       |
| `npm test`                                          | Unit tests of both packages (no Docker needed)                               |
| `TEST_DATABASE_URL=... TEST_REDIS_URL=... npm test` | Also runs the server integration tests (values are in `server/.env.example`) |
| `npm run build`                                     | Builds the React app into `client/dist`                                      |
| `npm start`                                         | Starts the API; it serves `client/dist` too (production-style, port 3000)    |
| `npm run format`                                    | Auto-format everything                                                       |
| `npm run db:migrate -- --name x`                    | Create and apply a migration in development (`prisma migrate dev`)           |
| `npm run db:deploy`                                 | Apply existing migrations (staging and production)                           |
| `npm run db:generate`                               | Regenerate the Prisma client after editing the schema                        |
| `npm run db:studio`                                 | Browse the data in Prisma Studio                                             |
| `npm run audit:deps`                                | Dependency audit                                                             |

## Moyasar webhook

1. Generate a secret (32+ characters): `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` and set `MOYASAR_WEBHOOK_SECRET`.
2. Moyasar dashboard (test mode for test keys, live mode for live keys; each has its own list): Settings, Webhooks, add `https://YOUR-DOMAIN/webhooks/moyasar` with the same secret. Events: `payment_paid`, `payment_failed` (plus `payment_refunded` once T4.10 exists).
3. Local development: tunnel to port 3000 (`cloudflared tunnel --url http://localhost:3000`), never to the Vite port 5173.
4. Check: `curl -i -X POST <url> -H 'Content-Type: application/json' -d '{"id":"evt-test","type":"webhook_verification","secret_token":"<secret>"}'` answers 200; a wrong token answers 401 and logs `webhook_bad_token`.
5. In production the reverse proxy must forward `/webhooks/` to the app.

## Unpaid ticket expiry (ADR-038)

The expiry job cancels unpaid tickets after 30 minutes. A ticket whose customer already submitted a card (a payment with a gateway id) gets 15 more minutes, then the job **asks Moyasar** about that payment before deciding; it never fails such a payment itself.

- **Normal:** Moyasar says paid -> the ticket becomes paid; failed or unknown -> cancelled; still `initiated` -> cancelled, the payment stays `PENDING` and reconciliation refunds it if it succeeds later.
- **Watch:** warnings `event: expiry_gateway_unavailable` (Moyasar could not be asked; the ticket waits for the next run. A steady stream means Moyasar is down or the keys are wrong) and errors `event: expiry_paid_payment_unmatched` (Moyasar took money for a payment we could not match to a local row; the ticket stays unpaid. Look up the ticket's payments in the Moyasar dashboard and refund or pay it by hand).

## Refunds (ADR-034)

The refund worker runs every minute, only when Moyasar keys are set. It never refunds without fetching the payment first and never retries a refund blindly after a timeout.

- **Normal:** a timed-out ticket goes `TIMED_OUT -> REFUND_PENDING`, the worker refunds, the ticket becomes `REFUNDED` and a `TICKET_REFUNDED` email row is queued (the email worker is T5.4).
- **Normal, rare:** a warning with `event: refund_lease_lost` means a worker stalled for more than 5 minutes between fetching a payment and refunding it, and left the refund to the next attempt (ADR-042). Many of them mean the worker is starved (CPU, database) and should be looked at.
- **Watch:** error logs with `event: refund_failed` (a refund that needs a person: the ticket is `REFUND_FAILED`, the refund row has a `last_error_code`) and warnings with `event: refund_retry` (a burst of `HTTP_401` means a wrong key and burns attempts for every refund).
- **Codes that need a person, not a retry:** `GATEWAY_PARTLY_REFUNDED`, `REFUND_EXCEEDS_CHARGE`, `GATEWAY_CURRENCY_NOT_SAR`, `GATEWAY_STATUS_*`, `GATEWAY_PAYMENT_MISMATCH`, `AMOUNT_MISSING`, `NO_GATEWAY_ID`.
- **The queue:** admin page `/admin/refunds` (API `GET /admin/refunds`). It lists every FAILED refund (whatever its ticket state) with the reason code, and timed-out tickets that have no refund row. **Retry** puts the refund back in front of the worker (attempts reset to 0); it is safe even if you already refunded in the Moyasar dashboard, because the worker fetches the payment first and records the refund as done. For `GATEWAY_PARTLY_REFUNDED`, `REFUND_EXCEEDS_CHARGE`, `GATEWAY_PAYMENT_MISMATCH` and the other "needs a person" codes, look at the payment in the dashboard first. A timed-out ticket with no PAID payment cannot be queued: find the money in Moyasar by hand.

## Customer notification (WhatsApp, ADR-012, ADR-039)

- **Normal:** after Complete, the employee opens the WhatsApp button, sends the prepared message from their phone, then presses "تم إبلاغ العميل" and confirms. The system sends nothing itself.
- **Watch:** `/admin/notifications` shows how long customers wait and every completed ticket whose customer was not told (red and "متأخر" after 30 minutes). An admin can open the contact (each view is audited as `ticket.contact_viewed`) and mark the ticket after sending the message.
- **Index:** `tickets_unnotified_idx` only holds outstanding tickets. If the report slows down, check `EXPLAIN` of the queries in `tickets/notification.repository.js` (see `docs/plans/m5-t5.3-explain.md`).

## Customer emails (ADR-040)

- The job `email-worker` runs every 30 s only when `RESEND_API_KEY` and `EMAIL_FROM` are set; otherwise the server
  logs a warning at startup and emails wait in `email_outbox` (booking confirmations older than 24 h are then dropped as
  `STALE` when the worker starts).
- Health: `SELECT status, count(*) FROM email_outbox GROUP BY status;` and the oldest due row:
  `SELECT min(next_attempt_at) FROM email_outbox WHERE status = 'PENDING';`. Watch the log events `email_failed`
  (error) and `email_provider_config` (key or domain refused).
- A FAILED row is final. Codes: `HTTP_4xx_*` (Resend refused this email), `INVALID_ADDRESS`, `SUPPRESSED` (the address
  bounced permanently or complained, ADR-041), `TEMPLATE_*` (a bug:
  report it), `STALE`, `ATTEMPTS_EXHAUSTED`, `IDEMPOTENCY_PAYLOAD_CHANGED`.
- Resend a FAILED email **only if you are sure it was not delivered** (check the Resend dashboard by the tag
  `outbox_id`). Within 24 h of the first attempt the idempotency key stops a duplicate; after that it does not:
  `UPDATE email_outbox SET status = 'PENDING', attempts = 0, next_attempt_at = now(), last_error_code = NULL WHERE id = <id> AND status = 'FAILED';`

## Trying the emails before you own a domain (ADR-041)

Three levels, cheapest first. None of them sends to a customer.

1. **See them, no account:** `npm run email:preview -w server`, then open `server/email-preview/*.html` in a browser
   (`.txt` files hold the plain-text part). The sample name contains HTML on purpose: it must show as text.
2. **Really send, Resend account but no domain.** Resend's sandbox sender works without DNS. It only delivers to the
   address you signed up with, plus its test inboxes.
   - Sign up at resend.com, then API Keys -> Create, permission **Sending access**.
   - In `server/.env`: `RESEND_API_KEY=re_...` and `EMAIL_FROM=Ramz Test <onboarding@resend.dev>`. Restart nothing:
     the script reads `.env` itself.
   - `npm run email:send-test -w server -- --to <your Resend signup address>`. Also try
     `--kind TICKET_TIMED_OUT` and `--kind TICKET_REFUNDED`.
   - Test inboxes: `--to delivered@resend.dev`, `--to bounced@resend.dev`, `--to complained@resend.dev`. They show in
     the Resend dashboard (Emails) with their outcome.
   - Prove there is no duplicate: `npm run email:send-test -w server -- --again <outboxId>`. It reuses the same
     idempotency key, so the dashboard must still show ONE email. This is the check ADR-040 relies on.
   - The script prints the outbox row: `SENT` with a `providerMessageId`, or the error code (for example
     `HTTP_403_...` means a wrong key or a `from` that is not `onboarding@resend.dev`).
3. **Bounces and complaints, no public URL:** set `RESEND_WEBHOOK_SECRET` to any value you generate (the command is in
   `server/scripts/resend-webhook-test.js`), start the server (`npm run dev`), then
   `npm run email:webhook-test -w server -- --outbox <id of a SENT row> --type bounced` (or `complained`,
   `transient`). Check the admin page "إبلاغ العملاء" -> "عناوين بريد لا نرسل إليها".
   - **The real Resend webhook** needs a public HTTPS URL. Use a tunnel such as `cloudflared tunnel --url
http://localhost:3000` (or ngrok). Add `https://<tunnel>/webhooks/resend` in Resend -> Webhooks with
     `email.bounced` and `email.complained`, put **that webhook's** signing secret in `RESEND_WEBHOOK_SECRET`, restart,
     then send to `bounced@resend.dev`. Write down the real `bounce.type` value it sends.

Limits of this sandbox: emails come from `resend.dev`, not our name. Deliverability (spam folder, DMARC) can only be
judged after the real domain is verified (next section). The send-test and webhook-test scripts refuse to run in
production. `--again` only works on rows the script created (no ticket).

## Email sending setup (manual, ADR-041) — NOT DONE YET

**Owner: TBD (whoever owns the domain's DNS and the Resend account). Status 2026-12-07: no Resend account (decision 6).**
Customer emails stay unsent until every box is ticked.

1. [ ] Create the Resend account (team owned by the business, not a person). Turn on 2FA.
2. [ ] Add the sending domain in Resend (a subdomain such as `mail.<domain>` keeps the main domain's reputation apart).
3. [ ] DNS, exactly as the Resend dashboard shows them for that domain:
   - [ ] **SPF**: the `TXT` (and `MX` for the bounce subdomain) records Resend lists. If the domain already has an SPF
         record, merge into ONE record: two SPF records make both invalid.
   - [ ] **DKIM**: the `TXT` record `resend._domainkey...` with the public key.
   - [ ] **DMARC**: `_dmarc.<domain>` `TXT` `v=DMARC1; p=none; rua=mailto:<a mailbox someone reads>`. Start with `p=none`,
         read the reports for two weeks, then move to `p=quarantine`.
   - [ ] Wait until Resend shows the domain **Verified**.
4. [ ] API key with **Sending access only**, restricted to that domain. Put it in the server's secret store as
       `RESEND_API_KEY`; set `EMAIL_FROM` (for example `مكتبة الرمز الرقمية <no-reply@mail.<domain>>`) and, if someone
       reads replies, `EMAIL_REPLY_TO`. Never commit the key.
5. [ ] Webhook in Resend: `https://<host>/webhooks/resend`, events `email.bounced` and `email.complained`. Copy its
       signing secret into `RESEND_WEBHOOK_SECRET`.
6. [ ] **Sandbox send test** (staging, before production):
   - Book a test ticket with your own address and with `delivered@resend.dev`: one email each, Arabic, right-to-left,
     the text part readable. Check `email_outbox`: `SENT` with a `provider_message_id`.
   - Book with `bounced@resend.dev`: the webhook arrives (log `resend_webhook`), `email_suppressions` gets the address.
     **Record the real `bounce.type` value** and compare it with ADR-041 (the docs spell it two ways).
   - Book with `complained@resend.dev`: suppressed as `COMPLAINED`.
   - Send a webhook with a wrong signature (curl): 401.
   - Stop the network to Resend for a minute (or use a wrong key): the row retries (`email_retry`), nothing duplicated
     afterwards.
7. [ ] Privacy notice line for T8.4: customers get booking, timeout and refund emails that include their name.

Unsuppress an address (only when the customer confirms the mailbox works again):
`DELETE FROM email_suppressions WHERE email = lower('<address>');` — write who asked and why in the ticket notes.

## Data retention (ADR-042)

- The `data-retention` job runs every hour (first run one hour after start). Periods are in
  `server/src/modules/retention/retention.policy.js`: emails 30 days, webhook rows 90 days, closed tickets 24 months.
- A run that removed something logs `retention_run` with counts only.
- **Permanent:** anonymized tickets and cleared emails cannot be restored from the database. Change a period only with a
  new decision in ADR-042, and keep the privacy notice (T8.4) and the backup retention in line with it.
- Check what is waiting:
  `SELECT count(*) FROM tickets WHERE anonymized_at IS NULL AND status IN ('COMPLETED','REFUNDED','CANCELLED') AND created_at < now() - interval '24 months';`

## Thread pool (ADR-042)

- argon2 and DNS lookups share libuv's pool (default 4 threads). The startup log line `server listening` shows
  `uvThreadpoolSize`.
- To raise it, set `UV_THREADPOOL_SIZE` (for example 8) in the **process environment** (systemd unit, container
  env, PM2 config). Putting it in `server/.env` does not work: Node creates the pool before the app reads that file.
- The hash gate (2 at a time) stays the same whatever the pool size; it only protects the other threads.

## Chat assistant (ADR-043)

- **What it is:** a rule-based assistant at `POST /api/v1/chat` and a floating button on public pages. No AI
  provider, no key, no cost per message, nothing stored. It reads the public catalog; an admin save is visible at
  once on the same instance, within 60 seconds on another one.
- **Improving answers:** the word lists, synonyms and limits are in `server/src/modules/chat/chat.policy.js`, the
  sentences in `chat.answers.js`. After a change, `npm test -w server` runs the evaluation set
  (`server/test/chat/eval.json`): every case must pass. Add the office's real questions there.
- **Reading usage:** one `chat answered` log line per answer with `lang`, `intents`, `matched`, `candidates`,
  `contextUsed`, `personalData` and `ms`, never the text. Many lines with `intents: []` and `matched: 0` mean
  questions are not understood: ask the office which questions customers ask and extend the lists.
- **Turning it off:** there is no switch (your choice, "keep it simple"). To hide it, remove `<ChatWidget />` from
  `client/src/components/Layout.jsx` and deploy; the route can stay.
- **When policies change** (24-hour rule, refunds, refund email), update the sentences in `chat.answers.js` in the
  same change.

## Troubleshooting

- **`Invalid configuration` on start**: the message names the variables; fix `server/.env`. Secrets must be at least 32 characters and different from each other.
- **Blank page or 404 on http://localhost:3000**: the client is not built. Use http://localhost:5173 in development, or run `npm run build` first.
- **`/api` calls fail with a network error in development**: the API is not running or not on port 3000 (set `API_ORIGIN` for Vite if you changed `PORT`).
- **403 `CSRF_INVALID` on every POST**: cookies are being blocked or you opened the API port directly instead of http://localhost:5173. The client retries once with a new token; a second failure means the cookie is not being sent.
- **`Cannot find module .../generated/prisma/...`**: run `npm run db:generate`.
- **`EBADENGINE ... Unsupported engine` during `npm install`**: your Node is older than the tools need (22.22.2+ or 24.15+). Run `node -v`, then install the latest 24.x LTS from nodejs.org (or `nvm install 24` with nvm-windows). Run npm commands in the repository root.
- **`Unknown file extension ".ts"`**: your Node is older than 22.18. Run `node -v` and upgrade.
- **Prisma CLI cannot download engines**: your network blocks `binaries.prisma.sh`. Allow it or use another network.
- **Cannot connect to Postgres/Redis on Windows**: use `127.0.0.1` rather than `localhost` in the URLs (already the default in `server/.env.example`).
- **No cookies in production**: `TRUST_PROXY` must be at least 1 behind a TLS-terminating proxy, otherwise `Secure` cookies are never set.
- **429 responses during load tests**: the global limit is 600 requests per 15 minutes per IP for anonymous requests, and per employee for a logged-in session (ADR-042).
- **503 `SERVER_BUSY` on login**: more than 22 logins or password changes at the same moment (2 hashing, 20 waiting). It clears in seconds; the client may retry after `Retry-After`. Logged as `SERVER_BUSY` at warn level. If it happens in normal use, see "Thread pool" below.
- **`npm install` fails with `Cannot read properties of null (reading 'edgesOut')`** (older npm): run `npm install --legacy-peer-deps` once to create `package-lock.json`, then use `npm ci` normally.

## Production notes (completed in T8.6)

Deployment, TLS, secrets handling, backups and alerts are defined in milestone M8. Do not deploy before T8.1 (security review) is done.
