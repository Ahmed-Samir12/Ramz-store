# Go-live checklist

Written 2026-12-11 (T8.7). Work through it top to bottom: staging first, production second. Tick a box only when the
check in the last column passed, and write the date next to it. Commands run in `/opt/ramz/deploy` on the server
unless they say otherwise. Procedures are in the [runbook](runbook.md); what each alert means is in
[alerts.md](alerts.md).

**Owners:** _Owner_ = the business owner (accounts, money, legal, hosting decisions). _Developer_ = whoever maintains
the code. _Lawyer_ = the lawyer reviewing [privacy-lawyer-notes.md](privacy-lawyer-notes.md).

**Not done on purpose by the developer, ever:** setting `MOYASAR_ALLOW_LIVE`, putting live Moyasar keys anywhere,
accepting Let's Encrypt or provider terms, creating accounts in the owner's name.

## 1. Server and domain (staging, then production)

| Done | Item                                                                                          | Owner | Check                                                                                     |
| ---- | --------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------- |
| [ ]  | Domain bought; `A`/`AAAA` records point at the VPS (staging: a subdomain on its own VPS, Q17) | Owner | `nslookup <domain>` shows the VPS address                                                 |
| [ ]  | VPS prepared: sudo user, SSH keys only, `ufw` 22/80/443, unattended upgrades, UTC             | Owner | `ssh -o PreferredAuthentications=password <user>@<vps>` is refused; `sudo ufw status`     |
| [ ]  | Docker Engine + compose v2 from Docker's repository                                           | Owner | `docker compose version` says v2                                                          |
| [ ]  | `env/*.env` filled with new random values, `root:root`, mode 600                              | Owner | `sudo ls -l env/` shows `-rw-------`; no `REPLACE` left: `sudo grep -l REPLACE env/*.env` |
| [ ]  | TLS certificate (runbook "first install" step 8; accepting the terms is the owner's act)      | Owner | `curl -sI https://<domain>/livez` answers 200 with `strict-transport-security`            |
| [ ]  | GHCR read-only token; GitHub `production` environment with you as required reviewer (Q13)     | Owner | a release waits for your approval before production                                       |
| [ ]  | Staging only: basic auth (`nginx/staging/htpasswd`)                                           | Owner | staging asks for a password; `/webhooks/` does not                                        |

## 2. Proofs on staging (sandbox keys only)

| Done | Item                                                                                                                                                                                                                               | Owner                         | Check                                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [ ]  | Release to staging through the workflow                                                                                                                                                                                            | Developer                     | `sudo ./ramz.sh smoke` passes; `sudo ./ramz.sh status` shows the digest                                           |
| [ ]  | **T3.7:** pay with the sandbox card in a real browser; browser console shows no CSP errors                                                                                                                                         | Developer                     | screenshot of the paid ticket and of an empty console                                                             |
| [ ]  | Moyasar **sandbox** webhook set to `https://<staging>/webhooks/moyasar` with the staging secret                                                                                                                                    | Owner                         | after a sandbox payment the log shows the webhook (not `webhook_bad_token`)                                       |
| [ ]  | Timeout and automatic refund with a sandbox payment (shorten nothing: wait, or use the e2e suite)                                                                                                                                  | Developer                     | ticket ends `REFUNDED`; refund visible in the Moyasar sandbox dashboard                                           |
| [ ]  | Rollback rehearsed: release once more, then `sudo ./ramz.sh rollback`                                                                                                                                                              | Developer                     | smoke passes after the rollback; `status` shows the previous digest                                               |
| [ ]  | Backups on (runbook "Backups and restore" set-up), first restore drill                                                                                                                                                             | Owner                         | `DRILL PASSED`; a row in the runbook's drill log                                                                  |
| [ ]  | Alerts: Telegram bot and group, outside heartbeat and `/healthz` checks                                                                                                                                                            | Owner                         | stop the app 6 minutes in a quiet hour: the outside monitor alerts                                                |
| [ ]  | One in-app alert delivered (each alert rule is covered by `alerts.int.test.js`)                                                                                                                                                    | Developer                     | a Telegram message arrives, e.g. `paid_waiting` with no employee online                                           |
| [ ]  | Lighthouse mobile on staging (local result 2026-12-10: performance not trustworthy, ADR-060)                                                                                                                                       | Developer (asks first)        | performance >= 90, accessibility >= 95, best practices >= 95, SEO >= 90                                           |
| [ ]  | **Load test on the staging VPS** (`deploy/ci/load-test.sh` builds its own throw-away stack there, touches nothing of staging). On the laptop the targets were missed (booking p95 10.2 s, ADR-056). Runs only with the owner's yes | Owner decides, Developer runs | booking p95 < 500 ms, tracking < 300 ms, webhook < 500 ms, 0 unexpected answers; if missed: decide before opening |

## 3. Email (closes T5.5)

| Done | Item                                                                               | Owner | Check                                                        |
| ---- | ---------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------ |
| [ ]  | Resend account, sending domain, SPF + DKIM + DMARC (runbook "Email sending setup") | Owner | Resend shows the domain **Verified**                         |
| [ ]  | `RESEND_API_KEY` (sending only) and `EMAIL_FROM` on staging, then production       | Owner | a staging booking email arrives in Arabic; outbox row `SENT` |

Until this is done, bookings work but customers get no emails (they wait in the outbox). Decide whether to launch
without email (Owner).

## 4. Money (production)

| Done | Item                                                                                                     | Owner | Check                                                      |
| ---- | -------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------- |
| [ ]  | Moyasar live account approved for the business                                                           | Owner | live mode available in the Moyasar dashboard               |
| [ ]  | Live webhook `https://<domain>/webhooks/moyasar` with the production secret (live mode has its own list) | Owner | the dashboard's test delivery answers 200                  |
| [ ]  | Live keys `pk_live_`/`sk_live_` in `env/app.env`, typed by the owner on the server                       | Owner | the app starts; it refuses live keys without the next line |
| [ ]  | **`MOYASAR_ALLOW_LIVE=true`**: the owner's decision, after every line above it in sections 2 and 4       | Owner | `sudo ./ramz.sh restart`; smoke passes                     |
| [ ]  | Whether to make one small real payment and refund it before opening: owner's decision                    | Owner | if done: ticket `REFUNDED`, money back on the card         |

## 5. People, catalog and content (production)

| Done | Item                                                                                                       | Owner         | Check                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------- |
| [ ]  | First admin: `sudo ./ramz.sh create-admin`, then a second admin so one can never lock out all              | Owner         | both can log in and were asked to change the password          |
| [ ]  | Branches, categories and services entered (runbook "Office procedures")                                    | Owner         | each service page opens; booking reaches the payment page      |
| [ ]  | Employees created per branch and shown the dashboard                                                       | Owner         | each branch has at least two employees who logged in once      |
| [ ]  | Link preview: add `og:image` and `og:url` with the final domain to `client/index.html`                     | Developer     | a shared link shows the logo and title (any link preview tool) |
| [ ]  | Privacy: lawyer review of [privacy-lawyer-notes.md](privacy-lawyer-notes.md) (no notice page now, ADR-055) | Lawyer, Owner | written answer kept with the notes                             |
| [ ]  | On-call: who is in the Telegram group, who phones the developer, at what hours                             | Owner         | names and numbers written in the owner's own notes, not in git |

## 6. Opening day and first week

- Opening day: `sudo ./ramz.sh smoke`, one booking by staff with a real service (pay only if the owner decided to),
  watch `sudo ./ramz.sh logs` for an hour.
- Daily, weekly and monthly routine: runbook "Office procedures".
- First Monday of the month: restore drill. Any failed drill stops new releases until it passes.
