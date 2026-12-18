# Runbook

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
2. Moyasar dashboard (test mode for test keys, live mode for live keys; each has its own list): Settings, Webhooks, add `https://YOUR-DOMAIN/webhooks/moyasar` with the same secret. Events: `payment_paid` and `payment_failed`. Refunds need no event: the refund worker fetches the payment itself (ADR-034). Any event type is harmless, because the app treats every event as a hint and fetches the payment from Moyasar.
3. Local development: tunnel to port 3000 (`cloudflared tunnel --url http://localhost:3000`), never to the Vite port 5173.
4. Check: `curl -i -X POST <url> -H 'Content-Type: application/json' -d '{"id":"evt-test","type":"webhook_verification","secret_token":"<secret>"}'` answers 200; a wrong token answers 401 and logs `webhook_bad_token`.
5. In production the reverse proxy must forward `/webhooks/` to the app.

## Payment methods: Apple Pay, STC Pay, mada (ADR-064)

mada, Visa and Mastercard are the `creditcard` method and need nothing new. Apple Pay and STC Pay are **off** until
`MOYASAR_METHODS` names them. Enable a method only after every step of its list is done, per environment (staging and
production are separate Moyasar test/live modes and separate hostnames).

### STC Pay

1. Ask Moyasar to activate STC Pay on the account (your account manager, or Moyasar support). Test mode works in the
   sandbox without it; live mode does not.
2. Add `stcpay` to `MOYASAR_METHODS` and restart.
3. Staging, test keys: pay a ticket with any mobile except `0515555555`–`0515555559`, OTP `123456` → paid. OTP
   `111111` → insufficient balance (failed); any other OTP → invalid OTP. Check the ticket becomes PAID only after the
   server re-fetch (the return page, not the redirect, decides).
4. Production, live keys: one real small payment, then refund it from the admin page; check the refund lands.

Ramz never sees or stores the mobile number or OTP (Moyasar's form sends them to `api.moyasar.com`). Never ask a
customer for their OTP by phone or chat.

### Apple Pay

1. Moyasar dashboard → Settings → Apple Pay Domains → add the **exact** hostname customers use (for example
   `booking.example.sa`, not the bare domain unless that is the site). No Apple Developer account is needed.
2. Download Association. Copy the file to the server (for example `/etc/ramz/apple-developer-merchantid-domain-association`,
   readable by the app user; in Docker mount it read-only) and set `APPLE_PAY_DOMAIN_ASSOCIATION_FILE` to it.
3. Set `MOYASAR_APPLE_PAY_LABEL` (English, for example `Ramz`), add `applepay` to `MOYASAR_METHODS`, restart.
4. Check `curl -i https://HOST/.well-known/apple-developer-merchantid-domain-association` answers 200 `text/plain` with
   the file (not the React page). The shipped nginx already sends it to the app (HTTPS `location /`); certbot's
   `acme-challenge` path lives only on port 80, so the two never meet.
5. Dashboard: Validate, then Register.
6. Device test (test keys, staging): Safari on an iPhone/iPad/Mac with a real card in Wallet (no test cards exist).
   In test mode the **amount** decides the result: 200.00–300.00 SAR → paid; 1301.00–1400.00 SAR → declined. Use a test
   service priced in that range on staging only. Check: button appears, sheet shows the label and amount, paid ticket
   becomes PAID through the server check, a declined one stays UNPAID with an Arabic message and can retry.
7. Production: register the production hostname separately (steps 1–5), one real small payment, refund it.

Known limits: the Apple Pay button appears only where Safari's built-in Apple Pay exists (iPhone, iPad, Mac). Apple's
extra script is blocked on purpose by our CSP (ADR-064 §4); one console message about it is expected.

### Manual test plan (every release that touches payments)

| #   | Case                                                        | Expected                                                                                   |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Cards only (default) on a phone                             | Pills مدى, Visa, Mastercard; no wallet hints; card payment with a Moyasar test card → PAID |
| 2   | `stcpay` on, phone                                          | STC Pay button; mobile → OTP sheet; `123456` → return page → PAID                          |
| 3   | STC Pay, wrong OTP                                          | Error in the sheet; ticket stays UNPAID; a new attempt works                               |
| 4   | STC Pay, abandoned at OTP                                   | Ticket stays UNPAID; reconciliation leaves it; expiry cancels it on time                   |
| 5   | `applepay` on, Chrome on Android/Windows                    | No Apple Pay button, the rest works                                                        |
| 6   | `applepay` on, Safari on iPhone, 250.00 SAR                 | Apple Pay sheet with the label; paid → PAID                                                |
| 7   | Apple Pay declined amount                                   | Sheet error; UNPAID; retry possible                                                        |
| 8   | Double tap on pay                                           | One `/payments/intent` request (Network tab); attempts counter +1                          |
| 9   | 6th attempt                                                 | Arabic "تجاوزت عدد محاولات الدفع…"; no form start                                          |
| 10  | Edit the return URL to `?status=paid` for an unpaid payment | Page waits/says not paid; ticket stays UNPAID                                              |
| 11  | Webhook replay (same event twice)                           | One PAID, one assignment                                                                   |
| 12  | Refund an STC Pay and an Apple Pay payment                  | Refund succeeds at Moyasar; ticket REFUNDED                                                |

### Production checklist (payment methods)

- [ ] Live keys, `MOYASAR_ALLOW_LIVE=true`, live webhook with its own secret (section above).
- [ ] STC Pay activated by Moyasar for the live account before `stcpay` is enabled.
- [ ] Apple Pay: production hostname registered and validated, file served, label set, real-device payment done.
- [ ] `MOYASAR_METHODS` lists only the methods that passed the above.
- [ ] Manual test plan rows 1, 2 and 6 done on production with a small amount, then refunded.

## Service catalog import (ADR-065)

The client's services live in `server/scripts/catalog-data.js`. To load or update them in an environment:

1. Dry run (writes nothing). Read every line: CREATE/UPDATE and the "Not in the file" list.
   - Your computer (development database), from `server/`: `node --env-file=.env scripts/import-catalog.js --actor <admin email>`
   - The VPS (staging or production), from the deploy folder: `sudo ./ramz.sh import-catalog <admin email>`
2. Apply: the same command with `--apply` at the end. Each row is saved with an audit entry under that admin. The
   admin must exist and be active (on a new server: `sudo ./ramz.sh create-admin` first).
3. Run the dry run again: it must say `services +0 ~0`.
4. Rows "not in the file" are left alone. Hide the ones that should not be sold from the admin screen.

After the first import the admin screen is the source of truth. Only re-run a file that was updated to match it,
otherwise the file's names, descriptions, prices and order win over later screen edits. The chat assistant picks up the
change within its cache lifetime.

## Unpaid ticket expiry (ADR-038)

The expiry job cancels unpaid tickets after 30 minutes. A ticket whose customer already submitted a card (a payment with a gateway id) gets 15 more minutes, then the job **asks Moyasar** about that payment before deciding; it never fails such a payment itself.

- **Normal:** Moyasar says paid -> the ticket becomes paid; failed or unknown -> cancelled; still `initiated` -> cancelled, the payment stays `PENDING` and reconciliation refunds it if it succeeds later.
- **Watch:** warnings `event: expiry_gateway_unavailable` (Moyasar could not be asked; the ticket waits for the next run. A steady stream means Moyasar is down or the keys are wrong) and errors `event: expiry_paid_payment_unmatched` (Moyasar took money for a payment we could not match to a local row; the ticket stays unpaid. Look up the ticket's payments in the Moyasar dashboard and refund or pay it by hand).

## Refunds (ADR-034)

The refund worker runs every minute, only when Moyasar keys are set. It never refunds without fetching the payment first and never retries a refund blindly after a timeout.

- **Normal:** a timed-out ticket goes `TIMED_OUT -> REFUND_PENDING`, the worker refunds, the ticket becomes `REFUNDED` and a `TICKET_REFUNDED` email row is queued (sent by the email worker, ADR-040).
- **Normal, rare:** a warning with `event: refund_lease_lost` means a worker stalled for more than 5 minutes between fetching a payment and refunding it, and left the refund to the next attempt (ADR-042). Many of them mean the worker is starved (CPU, database) and should be looked at.
- **Watch:** error logs with `event: refund_failed` (a refund that needs a person: the ticket is `REFUND_FAILED`, the refund row has a `last_error_code`) and warnings with `event: refund_retry` (a burst of `HTTP_401` means a wrong key and burns attempts for every refund).
- **Codes that need a person, not a retry:** `GATEWAY_PARTLY_REFUNDED`, `REFUND_EXCEEDS_CHARGE`, `GATEWAY_CURRENCY_NOT_SAR`, `GATEWAY_STATUS_*`, `GATEWAY_PAYMENT_MISMATCH`, `AMOUNT_MISSING`, `NO_GATEWAY_ID`.
- **The queue:** admin page `/admin/refunds` (API `GET /admin/refunds`). It lists every FAILED refund (whatever its ticket state) with the reason code, and timed-out tickets that have no refund row. **Retry** puts the refund back in front of the worker (attempts reset to 0); it is safe even if you already refunded in the Moyasar dashboard, because the worker fetches the payment first and records the refund as done. For `GATEWAY_PARTLY_REFUNDED`, `REFUND_EXCEEDS_CHARGE`, `GATEWAY_PAYMENT_MISMATCH` and the other "needs a person" codes, look at the payment in the dashboard first. A timed-out ticket with no PAID payment cannot be queued: find the money in Moyasar by hand.

## Customer notification (WhatsApp, ADR-012, ADR-039)

- **Normal:** after Complete, the employee opens the WhatsApp button, sends the prepared message from their phone, then presses "تم إبلاغ العميل" and confirms. The system sends nothing itself.
- **Watch:** `/admin/notifications` shows how long customers wait and every completed ticket whose customer was not told (red and "متأخر" after 30 minutes). An admin can open the contact (each view is audited as `ticket.contact_viewed`) and mark the ticket after sending the message.
- **Index:** `tickets_unnotified_idx` only holds outstanding tickets. If the report slows down, check `EXPLAIN` of the queries in `tickets/notification.repository.js` (see `docs/plans/m5-t5.3-explain.md`).

## Customer emails (ADR-040, ADR-044)

- **Transport follows `NODE_ENV`:** production sends through Resend; development and tests send through SMTP
  (Nodemailer) to Mailtrap. The job `email-worker` runs every 30 s only when its transport is configured
  (production: `RESEND_API_KEY` + `EMAIL_FROM`; development: `SMTP_HOST` + `EMAIL_FROM`). Otherwise the server
  logs a warning at startup and emails wait in `email_outbox` (booking confirmations older than 24 h are then dropped
  as `STALE` when the worker starts).
- Health: `SELECT status, count(*) FROM email_outbox GROUP BY status;` and the oldest due row:
  `SELECT min(next_attempt_at) FROM email_outbox WHERE status = 'PENDING';`. Watch the log events `email_failed`
  (error) and `email_provider_config` (key, domain or SMTP login refused).
- A FAILED row is final. Codes: `HTTP_4xx_*` (Resend refused this email), `HTTP_422_SMTP_REJECTED` (the SMTP server
  refused it), `INVALID_ADDRESS`, `TEMPLATE_*` (a bug: report it), `STALE`, `ATTEMPTS_EXHAUSTED`,
  `IDEMPOTENCY_PAYLOAD_CHANGED`.
- Resend a FAILED email **only if you are sure it was not delivered** (production: check the Resend dashboard by the
  tag `outbox_id`). Within 24 h of the first attempt the idempotency key stops a duplicate; after that it does not:
  `UPDATE email_outbox SET status = 'PENDING', attempts = 0, next_attempt_at = now(), last_error_code = NULL WHERE id = <id> AND status = 'FAILED';`
- **Bounces and complaints are not handled by the app** (ADR-044). Once a week in production, open Resend -> Emails
  and filter on Bounced and Complained. Above about 2%, tell the developer (ADR-044, "Revisit when").

## Emails in development: Mailtrap (ADR-044)

1. **See them, no account:** `npm run email:preview -w server`, then open `server/email-preview/*.html` in a browser
   (`.txt` files hold the plain-text part). The sample name contains HTML on purpose: it must show as text.
2. **Send them to a sandbox inbox:**
   - Sign up at mailtrap.io (free plan). Email Testing -> Inboxes -> your inbox -> Integration -> SMTP.
   - Copy the four values into `server/.env` yourself (never into chat or git): `SMTP_HOST`, `SMTP_PORT`,
     `SMTP_USER`, `SMTP_PASS`, and set `EMAIL_FROM` (any address, for example `Ramz Test <no-reply@ramz.test>`).
   - `npm run email:send-test -w server -- --to anyone@example.com`. Also try `--kind TICKET_TIMED_OUT` and
     `--kind TICKET_REFUNDED`. The email appears in the Mailtrap inbox, not in anyone's real mailbox.
   - Or run the app (`npm run dev`) and book a ticket: the worker sends within 30 s.
   - The script prints the outbox row: `SENT`, or the error code (`HTTP_401_SMTP_AUTH` means a wrong user or
     password).
3. Mailtrap's free plan has a monthly limit; when it is reached, emails retry with backoff and then fail. That only
   affects development.

The send-test script refuses to run in production. `--again` only works on rows the script created (no ticket).

## Email sending setup for production (manual, ADR-041, ADR-044) — NOT DONE YET

**Owner: TBD (whoever owns the domain's DNS and the Resend account). Status 2026-12-08: no Resend account (decision 6).**
Customer emails stay unsent in production until every box is ticked.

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
       `RESEND_API_KEY`; set `EMAIL_FROM` (for example `شركة الرمز الرقمية للخدمات العامة والتعقيب <no-reply@mail.<domain>>`) and, if someone
       reads replies, `EMAIL_REPLY_TO`. Never commit the key. Do NOT set `SMTP_*` (the server refuses to start).
5. [ ] **Send test on staging** (`NODE_ENV=production`, so it uses Resend):
   - Book a test ticket with your own address and with `delivered@resend.dev`: one email each, Arabic, right-to-left,
     the text part readable. Check `email_outbox`: `SENT` with a `provider_message_id`.
   - Stop the network to Resend for a minute (or use a wrong key): the row retries (`email_retry`), nothing duplicated
     afterwards.
6. [ ] Privacy notice line for T8.4: customers get booking, timeout and refund emails that include their name.

## Data retention (ADR-042)

- The `data-retention` job runs every hour (first run one hour after start). Periods are in
  `server/src/modules/retention/retention.policy.js`: emails 30 days, webhook rows 90 days, closed tickets 24 months,
  ended monthly package agreements 24 months after their last period (T8.4, ADR-055). One run does at most 10,000 rows
  per table; a larger backlog drains over the next hours.
- A run that removed something logs `retention_run` with counts only.
- **Permanent:** anonymized tickets and cleared emails cannot be restored from the database. Change a period only with a
  new decision in ADR-042, and keep the backup retention in line with it (and any privacy notice, if one is published later).
- Check what is waiting:
  `SELECT count(*) FROM tickets WHERE anonymized_at IS NULL AND status IN ('COMPLETED','REFUNDED','CANCELLED') AND created_at < now() - interval '24 months';`

## Customer data requests (T8.4, ADR-055)

A customer asks (phone, email, in a branch) for a copy of their data or for its removal. Draft procedure; the
response time and wording are for the lawyer to confirm (docs/privacy-lawyer-notes.md).

1. Ask for the **ticket code** and the **phone number used for that booking**. Without both, do not act; record the
   request and ask the owner.
2. Export (a copy):
   `sudo ./ramz.sh customer-data export RZ-XXXXXXXX you@company > /root/customer-RZ-XXXXXXXX.json`
   It asks for the phone. Send the file **only to the email address inside it**, then delete it from the server
   (`shred -u`). It lists every booking with the same phone and email.
3. Erase: first `sudo ./ramz.sh customer-data erase RZ-XXXXXXXX you@company` (shows what would be erased, changes
   nothing), then the same with `--yes`. Name, phone, email and answers are removed; ticket numbers, prices,
   payments and refunds stay (money records). **Cannot be undone.**
4. "refused: still open": a booking is not finished, money is moving, or a monthly agreement runs. Finish or cancel
   it first, then erase.
5. Every export and erase is in the audit log (`customer.data_exported`, `customer.data_erased` with the code).
6. **Service requests (ADR-066).** The export and erase also cover every custom service request sent with the same
   phone. A customer who only sent a request (no booking) gives the request reference instead of a ticket code:
   `sudo ./ramz.sh customer-data export SR-XXXXXXXX you@company`. That file has **no email address** in it: hand it
   over in a branch, or ask the owner how to send it (open decision, ADR-066). Erase blanks name, phone,
   description and the internal reject reason; the reference, requested service name, status and the service
   created from it stay. A service request never blocks an erase.
7. **After any restore from a backup**, repeat the erases done since that backup was taken (list them:
   `sudo ./ramz.sh sql "SELECT created_at, target_id FROM audit_log WHERE action = 'customer.data_erased' ORDER BY 1"`),
   because the backup still had the data. Backups are kept 93 days at most.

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

## Office procedures (admin pages, T8.7)

Everything here is done in the admin pages; nothing needs the server. Every change is in the audit log.

**Add a service:**

1. **الخدمات** (`/admin/services`) -> new service: group, Arabic name, description, price model and price, required
   documents, and the booking form (the fields the customer fills in). The preview shows the form as the customer
   sees it.
2. The address (`slug`, the `/s/<slug>` part) **can never change** after saving, because customers and search engines
   keep links. Use short Latin words, for example `passport-renewal`.
3. Save, open the service page in a private window and go through the booking up to the payment page (do not pay in
   production). A service is offered at every active branch: there is no per-branch list.
4. To stop selling a service, switch it off; do not delete it. Its open tickets continue normally.
5. If the price or the documents change, update the chat assistant's sentences too (see "Chat assistant").

**Add a branch:**

1. **الفروع** (`/admin/branches`) -> new branch: name, address, and hours per weekday (open/closed switch, opening
   and closing time in Riyadh time; a shift past midnight continues on the next day, ADR-061). The `slug` never
   changes.
2. **Give it employees before customers can choose it.** A paid ticket at a branch with nobody available waits, and
   `paid_waiting` fires after 15 minutes ([alerts.md](alerts.md)). Add at least two employees (below) first.
3. To close a branch: move or deactivate its employees and finish or reassign its open tickets, then switch it off.
   The page refuses before that (`BRANCH_HAS_ACTIVE_EMPLOYEES`, `BRANCH_HAS_OPEN_TICKETS`).

**A new employee:**

1. **الموظفون** (`/admin/employees`) -> add: full name, work email, branch, how many open tickets at once (default 3).
2. The page shows a **temporary password once**, valid 72 hours. Give it face to face or by phone, never in a group
   chat. At the first login they choose their own password.
3. Show them: the availability switch (tickets are assigned only while it is on and the dashboard is open), Start,
   Complete, then the WhatsApp message and **تم إبلاغ العميل**.
4. Forgotten password: **إعادة تعيين كلمة المرور** on their page. Their current sessions end and a new temporary
   password shows once.

**Someone leaves (same day):**

1. Reassign their open tickets (**الطلبات**, reassign, with a reason). **إيقاف الحساب** is refused while they hold
   tickets (`EMPLOYEE_HAS_OPEN_TICKETS`).
2. **إيقاف الحساب** on their page. The account is checked on every request, so they are out at once.
3. If they knew a server secret or had VPS access: rotate those secrets ("Rotating secrets") and remove their SSH key.

**Money returned by hand:** "A refund that keeps failing" below. Never change payment or refund rows in SQL.

**Daily (first weeks, then as needed):** the Telegram alerts; **الاستردادات** (refund queue); **إبلاغ العملاء**
(customers not told yet); **آراء العملاء** (review queue); failed emails:
`sudo ./ramz.sh sql "SELECT status, count(*) FROM email_outbox GROUP BY status"`.

**Weekly:** Resend bounces and complaints ("Customer emails"); `sudo ./ramz.sh backups` lists recent copies; disk
(`df -h /`; the `disk_low` alert also watches it). **Monthly:** the restore drill (first Monday), server updates
(`apt`), Dependabot pull requests.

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
- **503 `SERVER_BUSY` on login**: more than 22 logins or password changes at the same moment (2 hashing, 20 waiting). It clears in seconds; the client may retry after `Retry-After`. Logged as `SERVER_BUSY` at warn level. If it happens in normal use, see "Thread pool" above.
- **`npm install` fails with `Cannot read properties of null (reading 'edgesOut')`** (older npm): run `npm install --legacy-peer-deps` once to create `package-lock.json`, then use `npm ci` normally.

## Production: first install on a VPS (T8.6, ADR-048, ADR-049)

Do this once per server (staging first, then production). Everything runs from `/opt/ramz/deploy`. New to Docker?
Read [vps-guide.md](vps-guide.md) first: day to day you only use `deploy/ramz.sh`.

1. **Server:** Hostinger KVM VPS, Ubuntu 24.04 LTS, 2 vCPU / 8 GB suggested. Create a sudo user, SSH keys only
   (`PasswordAuthentication no`, `PermitRootLogin no`), `unattended-upgrades` on, time zone UTC. Hostinger panel
   firewall and `ufw`: allow 22, 80, 443 only. Docker publishes past `ufw`, which is why only Nginx has published
   ports.
2. **Docker:** install Docker Engine and the compose plugin from Docker's own apt repository. `docker compose version`
   must say v2.
3. **Files:** copy the repository's `deploy/` folder to `/opt/ramz/deploy` (git clone and a symlink, or rsync).
4. **Secrets:** in `deploy/env/`, copy each `*.example` without `.example`, replace every `REPLACE` with a value from
   `openssl rand -base64 48 | tr '+/' '-_' | tr -d '='`, then
   `sudo chown root:root env/*.env && sudo chmod 600 env/*.env`. The app's `DATABASE_URL` uses `ramz_app`;
   `migrate.env` uses `ramz_owner`; `REDIS_URL` carries the Redis password. Every variable:
   [environment.md](environment.md).
5. **State:** `cp state/images.env.example state/images.env` and set `DOMAIN` and `REGISTRY_IMAGE`.
6. **Database and Redis:** `docker compose --env-file state/images.env up -d --wait postgres redis`. The first start
   creates the database and the three roles (`postgres/init/10-roles.sh`).
7. **Registry login (read only):** a GitHub fine-grained token with `read:packages` only:
   `echo "$TOKEN" | docker login ghcr.io -u <github user> --password-stdin`.
8. **TLS certificate (first time):** DNS `A`/`AAAA` records must already point at the VPS and port 80 must be free:
   `docker compose --env-file state/images.env run --rm -p 80:80 --entrypoint certbot certbot certonly --standalone -d "$DOMAIN" --email <ops mailbox> --agree-tos --no-eff-email`.
   Running this accepts the Let's Encrypt terms: the owner does it. Renewals then happen in the `certbot` container
   through the webroot; Nginx reloads every 6 h.
9. **Staging only:** `htpasswd -c deploy/nginx/staging/htpasswd <user>` (package `apache2-utils`) and always deploy
   with `STAGING=true` (deploy.sh then adds `compose.staging.yml`).
10. **First deploy:**
    `sudo ./deploy.sh ghcr.io/<owner>/<repo>@sha256:<app> ghcr.io/<owner>/<repo>-migrate@sha256:<migrate>` (digests
    from the release workflow). It migrates, starts `app-blue`, starts Nginx, runs the smoke test.
11. **First admin:** `docker compose --env-file state/images.env exec app-blue node scripts/create-staff.js` (asks for
    the details; the password is never echoed).

## Production: deploy, rollback, maintenance (ADR-050)

- **Normal deploy:** push a tag `vX.Y.Z`. The release workflow tests, scans, pushes, deploys to staging, then waits for
  your approval on `production`. By hand: `sudo ./deploy.sh <app@sha256> <migrate@sha256>`.
- **What deploy.sh does:** migrate (owner role) + grants -> start the idle colour -> wait for `/healthz` -> switch
  Nginx (graceful reload) -> smoke test -> stop the old colour (SIGTERM, drains for up to 20 s). A failure before the
  switch leaves traffic where it was; a failed smoke test switches back.
- **Rollback:** `sudo ./deploy.sh --rollback` (previous image, no migration). It works because every migration is
  expand/contract (PR template). Then `./smoke.sh https://$DOMAIN`.
- **Smoke test any time:** `./smoke.sh https://$DOMAIN` (read-only).
- **Maintenance:** `./maintenance.sh on` -> everything answers 503 with the Arabic page except `/webhooks/`;
  `./maintenance.sh off`. For a restore or a major Postgres upgrade, not for normal deploys.
- **App down or too slow (ADR-060):** Nginx answers 502/504 with `nginx/maintenance/unavailable.html` (Arabic, `Retry-After: 60`).
  The code stays 502/504 on purpose: monitors and Moyasar must still see the failure. In the app, API calls show
  "الخدمة غير متاحة مؤقتاً". Check `docker compose ... ps` and the app logs.
- **Old tabs after a deploy (F6, ADR-060):** a tab opened before the deploy reloads itself once when it asks for a
  page file that no longer exists. If customers report a page that keeps showing the error screen right after a
  deploy, the new build is missing a file: roll back.
- **Which version runs:** `cat state/images.env` (`ACTIVE` and its `*_IMAGE` digest).
- **Logs:** `docker compose --env-file state/images.env logs --tail 200 app-blue` (or `app-green`, `nginx`,
  `postgres`). JSON, rotated at 5 x 20 MB per container.

## Rotating secrets (ADR-051)

Do it once a year, at once if a secret may have leaked, and whenever someone who knew it leaves. Never paste a secret
into chat, a ticket or a screenshot. Every name, who owns it and how often: [environment.md](environment.md).

**Session or CSRF secret (nobody is logged out):**

1. `sudo nano /opt/ramz/deploy/env/app.env`: copy the current `SESSION_SECRET` value into a new line
   `SESSION_SECRET_PREVIOUS=...`, then set `SESSION_SECRET` to a new value (`openssl rand -base64 48`). Same for
   `CSRF_SECRET` / `CSRF_SECRET_PREVIOUS`.
2. `sudo ./ramz.sh restart`. New logins use the new secret; existing sessions and forms still work with the old one.
3. **8 hours later** (the longest session): delete the two `_PREVIOUS` lines and `sudo ./ramz.sh restart` again.
   If the secret leaked, skip the waiting: do not set `_PREVIOUS` at all. Everyone logs in again; that is the point.
   The login and tracking throttle counters reset once (they are keyed with the session secret). Accepted.

**Database passwords (`ramz_app`, `ramz_owner`, `ramz_backup`):** in a maintenance window of a few minutes.

1. `sudo ./ramz.sh maintenance on`.
2. As the database superuser (the roles themselves may not change passwords: they are `NOCREATEROLE`):
   `docker compose -f compose.yml --env-file state/images.env exec postgres sh -c 'psql -U "$POSTGRES_USER" -d ramz -c "\password ramz_app"'`
   and type the new password twice (not shown, not logged). Same with `ramz_owner` or `ramz_backup`.
3. Put the new value where that role is used: `ramz_app` in `env/app.env` (`DATABASE_URL`), `ramz_owner` in
   `env/migrate.env` (`DATABASE_URL`), `ramz_backup` in the backup settings (T8.2); and in `env/postgres.env`
   (`RAMZ_*_PASSWORD`, read only on a fresh install, kept in step so a rebuild matches).
4. `sudo ./ramz.sh restart`, `sudo ./ramz.sh maintenance off`, `sudo ./ramz.sh smoke`.

**Redis password:** change `REDIS_PASSWORD` in `env/redis.env` and the password in `REDIS_URL` in `env/app.env`, then
`docker compose -f compose.yml --env-file state/images.env up -d redis` and `sudo ./ramz.sh restart`. Everyone is
logged out (sessions live in Redis behind the old password). Do it outside office hours.

**Moyasar keys and webhook secret:** create the new key in the Moyasar dashboard, put it in `env/app.env`,
`sudo ./ramz.sh restart`, then revoke the old key in the dashboard. For the webhook secret, change it in the dashboard
and in `MOYASAR_WEBHOOK_SECRET` within a few minutes of each other; webhooks rejected in between are caught by the
return page and the reconciliation job.

**Resend API key:** create a new key, update `RESEND_API_KEY`, restart, delete the old key. Emails queue in the outbox
while the app restarts; none is lost.

**SSH deploy key (GitHub `SSH_PRIVATE_KEY`):** make a new key pair, add the public key to the VPS user's
`~/.ssh/authorized_keys`, replace the GitHub environment secret, run a release to staging, then remove the old public
key from the VPS.

## Backups and restore (T8.2, ADR-053)

Every hour (minute 17) the VPS makes an encrypted copy of the whole database and sends it to an off-site bucket. Up to
one hour of data can be lost if the server dies; payments from that hour are recovered with the reconciliation list.

**Set up (once per VPS, after the first install):**

1. **Key pair, on YOUR computer** (never on the server): install `age` (`winget install FiloSottile.age` on Windows,
   `brew install age`, or `apt install age`), then `age-keygen -o ramz-backup.key`. It prints `Public key: age1...`.
   Save `ramz-backup.key` in your password manager **and** on paper or a USB stick kept somewhere safe. Without it no
   backup can ever be read.
2. **Bucket:** create a private bucket at an S3-compatible provider (another company or region than Hostinger; the
   provider is your cost decision). Create an access key limited to that bucket. Safer: a key that may write but not
   delete, plus lifecycle rules in the bucket (hourly/ 2 days, daily/ 35 days, monthly/ 93 days) and
   `BACKUP_PRUNE=0`.
3. **Settings:** `cp env/backup.env.example env/backup.env`, fill it in (the `ramz_backup` password is
   `RAMZ_BACKUP_PASSWORD` from `env/postgres.env`; the public key goes in `BACKUP_AGE_RECIPIENT`), then
   `sudo chown root:root env/backup.env && sudo chmod 600 env/backup.env`.
4. **Build the image and test:** `docker compose --env-file state/images.env build backup`, then
   `sudo ./ramz.sh backup` must end with `backup: done`, and `sudo ./ramz.sh backups` must list it.
5. **Turn on the hourly run:**
   `sudo install -m 0644 -o root -g root /opt/ramz/deploy/cron/ramz-backup /etc/cron.d/ramz-backup`.
   Check the next hour with `journalctl -t ramz-backup --since -2h`.
6. **First restore drill** (below), now, while you remember where the key is.

**Monthly restore drill (15 minutes, first Monday of the month):** copy the key to the server only for the drill:
`scp ramz-backup.key <you>@<vps>:/tmp/k`, then `sudo ./ramz.sh restore-drill /tmp/k && shred -u /tmp/k`. It restores
the newest backup into a scratch database, compares row counts with the live database, checks every constraint and
prints `DRILL PASSED` with the time. Write the date and time taken in the drill log below. A failed drill is a
release-blocking incident: fix it before anything else.

**Restore after a disaster (the VPS or its disk is gone):**

1. `sudo ./ramz.sh maintenance on` if anything still runs. Tell the team that bookings are paused.
2. New VPS: follow "Production: first install on a VPS" steps 1 to 7 with the **same** `env/*.env` values (from your
   password manager). Start only Postgres and Redis. Do **not** deploy yet.
3. Set up backups (steps 3 and 4 above, skipping the test backup), copy the key to `/tmp/k`, then
   `sudo ./ramz.sh backups` and pick the newest file, for example `hourly/ramz-20261209T1317Z.dump.age`.
4. `sudo ./ramz.sh restore /tmp/k hourly/ramz-20261209T1317Z.dump.age && shred -u /tmp/k`. It refuses a database
   that already has tables. It applies the grants at the end.
5. Certificate (first install step 8), then `sudo ./ramz.sh deploy <the version that was running>` and
   `sudo ./ramz.sh smoke`. Keep maintenance on.
6. **Money:** `sudo ./ramz.sh reconcile <backup time minus 1 hour>`, for example `2026-12-09T12:17:00Z`. It changes
   nothing; it lists every Moyasar payment since then that differs from ours:
   - `MISSING_HERE_MONEY_TAKEN`: the customer paid after the backup. Find the booking code in the Moyasar dashboard
     (payment description), recreate the booking with the customer, or refund it in the Moyasar dashboard.
   - `STATUS_DIFFERS`: our row is older than Moyasar. The reconciliation job settles most of these within minutes;
     run the command again after 15 minutes and handle what is left by hand.
   - `PARTLY_REFUNDED`: by hand (ADR-034). `NOT_OURS`: not made by this system; check, usually ignore.
     Keep the list until every line is handled. Exit code 0 means nothing to handle.
7. `sudo ./ramz.sh maintenance off`. Write down what happened (time lost, payments handled) in the incident log.

**Drill log:**

| Date       | Where              | Backup restored         | Data                                                     | Restore | Total | By     |
| ---------- | ------------------ | ----------------------- | -------------------------------------------------------- | ------- | ----- | ------ |
| 2026-12-09 | dev laptop (WSL2)  | fake data, 330 MB       | 300k tickets                                             | 60 s    | 75 s  | Claude |
| 2026-12-09 | CI boot test stack | fresh install (schema)  | 13 migrations, empty                                     | 6 s     | 9 s   | Claude |
| 2026-12-10 | dev laptop (WSL2)  | fake data, 300k tickets | 300k tickets + retention job on the restored copy (T8.4) | 40 s    | 45 s  | Claude |

## Alerts (T8.3, ADR-054)

Once a minute the app checks for problems (stopped jobs, failed refunds, old backups, low disk, expiring certificate
and more) and sends a message. What each alert means and what to do: [alerts.md](alerts.md). Two read-only helpers:
`sudo ./ramz.sh alerts` (what is firing, when each job last ran) and `sudo ./ramz.sh sql "SELECT ..."`.

**Set up (once per VPS; until then alerts are only in the log):**

1. **Telegram:** in Telegram, talk to `@BotFather`, `/newbot`, keep the token it gives you (a secret). Create a group
   "Ramz ops", add the bot and the people on call, send one message in the group, then open
   `https://api.telegram.org/bot<token>/getUpdates` in a browser and read `"chat":{"id":-100...}`. Put both in
   `env/app.env`: `ALERT_TELEGRAM_BOT_TOKEN=...`, `ALERT_TELEGRAM_CHAT_ID=-100...`.
2. **Email (optional, needs Resend):** `ALERT_EMAIL_TO=` an ops mailbox, not a customer-facing one.
3. **Outside monitor (dead-man's switch), your choice of provider:** create (a) a "heartbeat" or "cron" check that
   expects a ping every minute with 5 minutes of grace, and put its ping URL in `ALERT_HEARTBEAT_URL=` (a secret);
   (b) an HTTP check of `https://<domain>/healthz` every minute. Send both to the same Telegram group or to your
   phone.
4. `sudo ./ramz.sh restart`. The startup log must no longer warn about missing alert channels.
5. **Test it:** `sudo ./ramz.sh maintenance on` does not trigger anything (on purpose); instead stop the app for 6
   minutes in a quiet hour (`sudo ./ramz.sh stop`, wait, `sudo ./ramz.sh start`) and confirm the outside monitor
   alerted. Write the date in the drill log of "Backups and restore".

## Before a release: end-to-end, load test, resilience drills (T8.5, ADR-056)

These are manual checks, not part of the PR checks: the end-to-end suite needs the internet and Moyasar's sandbox,
and the load test takes about 10 minutes. All three run on your own computer only.

**End-to-end (a real browser).** Needs Docker's Postgres and Redis running (`docker compose up -d postgres redis`) and
`server/.env` with **sandbox** Moyasar keys (`pk_test_`, `sk_test_`). Once per computer: `npx playwright install
chromium` (about 180 MB).

```powershell
npm run e2e
```

It builds the client, creates and empties the database `ramz_e2e` (never your `ramz` database: the script refuses any
name that does not end in `_e2e` or `_test`, and any key that is not `sk_test_`), starts the server on port 3100 and
runs six tests: book and pay with 3-D Secure, the employee finishes the ticket and notifies the customer, tracking,
a refused 3-D Secure, the automatic refund, every admin screen. About 3 minutes and 3 sandbox payments. When a test
fails: `npx playwright show-report e2e/report` shows screenshots and a step-by-step trace. Without sandbox keys the
payment tests are skipped, not failed.

**Load test** (Docker; builds nothing, uses the images you built):

```powershell
docker build --target migrate -t ramz-migrate:ci .
```

```powershell
docker build --target runtime -t ramz:ci .
```

```powershell
bash deploy/ci/load-test.sh ramz-migrate:ci ramz:ci
```

It starts a private copy of the stack with the server's memory and CPU limits, 300,000 fake tickets and a fake
Moyasar, then sends 20 bookings/s, 50 track lookups/s and 10 paid bookings/s (with webhooks). It fails when a target
in ADR-056 is missed. Compare the numbers with the last run in ADR-056; a big change means a slow query or a new
bottleneck.

**Resilience drills:**

```powershell
bash deploy/ci/resilience-drill.sh ramz-migrate:ci ramz:ci
```

It kills the app in the middle of requests and of a job, stops Postgres for 60 s and stops Redis for 60 s, and prints
what a customer saw and how long recovery took. Expected results are in ADR-056.

Never point any of these at Moyasar's live API, Resend, staging or production.

Options of the load test, for finding a bottleneck: `ONLY=booking|track|pay` runs one phase alone,
`SAVE_LOGS=<folder>` keeps the app log and Postgres samples (every 2 s), `PG_ARGS="-c synchronous_commit=off"` shows
whether the disk is the limit (diagnosis only: never compare its numbers with the targets).

## Customer reviews (T8.8, ADR-058)

- Customers post from **شاركنا رأيك** (`/review`, also linked from the homepage and from a completed ticket on the
  tracking page). Nothing is public until an admin approves it.
- Review queue: admin menu **آراء العملاء** (`/admin/reviews`). Tabs: waiting, published, hidden. **نشر** publishes,
  **حجب** hides; both can be reversed later and both are in the audit log.
- Hide a review that contains a phone number, an email, another person's name, insults, or anything not about our
  service. Never edit the words; if the customer wants a change, they can ask for erase and post again.
- No alert for new reviews yet: look at the queue once a day in the first weeks.
- A customer asks to remove their review: `ramz.sh customer-data erase` deletes it with the rest of their data.

## A refund that keeps failing (ADR-059)

The admin page shows "هناك مشكلة في الاسترجاعات" and the `refund_failed` alert fires. Open **الاستردادات**.

1. Read the reason. Network or Moyasar errors (`HTTP_5xx`, "تعذّر الاتصال بالبوابة"): wait for Moyasar, then **إعادة
   المحاولة**. Retrying is always safe: the worker asks Moyasar first and never pays twice.
2. Reasons marked "راجع الدفعة في لوحة موسيار" (not ours, not found, partly refunded, amount too high): open the
   payment in the Moyasar dashboard first.
3. If the customer must still get the money and Moyasar can do it: refund it in the Moyasar dashboard, then **إعادة
   المحاولة** (the worker sees it and records it).
4. If the money went back outside the system (bank transfer), or it was a test payment that took no money: **إغلاق
   يدوي**, write how and when the money went back (a transfer reference), confirm. The ticket becomes "مسترد", the
   amount counts as refunded, nothing is sent to Moyasar or the customer, and it cannot be undone. Tell the customer
   yourself.
