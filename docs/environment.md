# Environment variables

Every setting the server reads, where it is needed, and who looks after it. The server checks them at start
(`server/src/env.js`) and refuses to start with a clear message naming the variable (never its value). Production
values live only in `/opt/ramz/deploy/env/*.env` on each VPS (mode 0600, owner root) and, for CI deploys, in the
GitHub environment stores. Never in git, chat, tickets or CI logs.

Legend: **R** required, **O** optional, **-** not used. Columns: dev = your machine, test = `npm test`/CI,
stg = staging VPS, prod = production VPS. Rotation: see [runbook.md](runbook.md), "Rotating secrets" (ADR-051).

## App (`deploy/env/app.env`)

| Name                       | dev | test | stg | prod | Example / rule                                                    | Owner     | Rotate                      |
| -------------------------- | --- | ---- | --- | ---- | ----------------------------------------------------------------- | --------- | --------------------------- |
| `NODE_ENV`                 | O   | set  | R   | R    | `production` on both VPS                                          | developer | -                           |
| `PORT`                     | O   | O    | O   | O    | `3000` (the image sets it)                                        | developer | -                           |
| `BASE_URL`                 | R   | R    | R   | R    | `https://ramz.example`; https required in production              | owner     | when the domain changes     |
| `LOG_LEVEL`                | O   | O    | O   | O    | `info`                                                            | developer | -                           |
| `TRUST_PROXY`              | O   | O    | R   | R    | `1` (Nginx). **Production refuses 0** (ADR-051)                   | developer | when a proxy hop is added   |
| `DATABASE_URL`             | R   | R    | R   | R    | `postgres://ramz_app:...@postgres:5432/ramz` (DML role, ADR-049)  | owner     | 12 months, or on a leak     |
| `DATABASE_SSL`             | O   | O    | O   | O    | `false` on the VPS (private Docker network)                       | developer | -                           |
| `REDIS_URL`                | R   | R    | R   | R    | `redis://:<password>@redis:6379`                                  | owner     | 12 months, with `redis.env` |
| `SESSION_SECRET`           | R   | R    | R   | R    | 48 random bytes, base64url; >= 32 chars; not a placeholder        | owner     | 12 months, or on a leak     |
| `SESSION_SECRET_PREVIOUS`  | -   | -    | O   | O    | the old value, only during a rotation (8 h)                       | owner     | removed after 8 h           |
| `CSRF_SECRET`              | R   | R    | R   | R    | 48 random bytes; different from `SESSION_SECRET`                  | owner     | 12 months, or on a leak     |
| `CSRF_SECRET_PREVIOUS`     | -   | -    | O   | O    | the old value, only during a rotation                             | owner     | removed after 8 h           |
| `CLIENT_DIST_DIR`          | O   | O    | set | set  | `/app/client/dist` (the image sets it)                            | developer | -                           |
| `MOYASAR_PUBLISHABLE_KEY`  | O   | -    | R   | R    | `pk_test_...` on staging, `pk_live_...` in production             | owner     | 12 months, or on a leak     |
| `MOYASAR_SECRET_KEY`       | O   | -    | R   | R    | `sk_test_...` / `sk_live_...`; never mixed with the other mode    | owner     | 12 months, or on a leak     |
| `MOYASAR_WEBHOOK_SECRET`   | O   | -    | R   | R    | >= 32 chars, same value as in the Moyasar dashboard webhook       | owner     | 12 months, or on a leak     |
| `MOYASAR_ALLOW_LIVE`       | -   | -    | -   | R\*  | `true` only when the owner opens live payments (T3.7 gate)        | **owner** | -                           |
| `MOYASAR_API_BASE`         | -   | -    | -   | -    | local load test only, a `.test` host (ADR-056)                    | developer | -                           |
| `RESEND_API_KEY`           | -   | -    | R   | R    | `re_...`, "sending access" only, one domain                       | owner     | 12 months, or on a leak     |
| `EMAIL_FROM`               | O   | O    | R   | R    | `شركة الرمز ... <no-reply@mail.ramz.example>` (verified domain)   | owner     | -                           |
| `EMAIL_REPLY_TO`           | O   | O    | O   | O    | a mailbox someone reads                                           | owner     | -                           |
| `SMTP_HOST/PORT/USER/PASS` | O   | O    | -   | -    | Mailtrap sandbox only; **refused in production**                  | developer | when Mailtrap says so       |
| `UV_THREADPOOL_SIZE`       | O   | -    | set | set  | `8` (process env; the image sets it; `.env` is too late, ADR-042) | developer | -                           |

\* Only with live keys. The server refuses live keys without it.

## Alerts (`deploy/env/app.env`, T8.3, ADR-054)

| Name                                                  | Secret | Default | What                                                                        |
| ----------------------------------------------------- | ------ | ------- | --------------------------------------------------------------------------- |
| `ALERT_TELEGRAM_BOT_TOKEN` / `ALERT_TELEGRAM_CHAT_ID` | token  | none    | Telegram bot and ops group (go together). Owner: you; revoke in @BotFather. |
| `ALERT_EMAIL_TO`                                      | no     | none    | Ops mailbox for alerts (needs the Resend settings).                         |
| `ALERT_HEARTBEAT_URL`                                 | yes    | none    | Ping URL of the outside monitor (dead-man's switch); https in production.   |
| `ALERT_BACKUP_STATUS_FILE`                            | no     | none    | `/backups/last-success` in compose: backup age.                             |
| `ALERT_DISK_PATH`                                     | no     | none    | `/backups` in compose: free space of the host disk.                         |
| `ALERT_TLS_HOST`                                      | no     | none    | `nginx` in compose: the certificate's expiry date.                          |

## Containers (not read by the app)

| File                    | Names                                                                                                                                                                                                                                                       | Used                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `postgres.env`          | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `RAMZ_DB`, `RAMZ_OWNER(_PASSWORD)`, `RAMZ_APP(_PASSWORD)`, `RAMZ_BACKUP(_PASSWORD)`                                                                                                                                   | first start of an empty volume; the `restore` container (superuser, to create the drill database) |
| `redis.env`             | `REDIS_PASSWORD` (same as in `REDIS_URL`)                                                                                                                                                                                                                   | every start                                                                                       |
| `migrate.env`           | `DATABASE_URL` of the **owner** role                                                                                                                                                                                                                        | `docker compose run --rm migrate` only                                                            |
| `backup.env`            | `PGHOST`, `PGDATABASE`, `PGUSER` (`ramz_backup`), `PGPASSWORD`, `BACKUP_AGE_RECIPIENT` (public key, not secret), `BACKUP_BUCKET`, `BACKUP_PREFIX`, `RCLONE_CONFIG_OFFSITE_*` (bucket endpoint and **access keys: secret**), `BACKUP_PRUNE`, `BACKUP_KEEP_*` | `ramz.sh backup` (hourly cron), `backups`, `restore-drill`, `restore` (ADR-053)                   |
| (nowhere on the server) | the **private** age key `ramz-backup.key`: owner's password manager plus an offline copy; copied to `/tmp` only for a drill or restore, then `shred`                                                                                                        | restore only                                                                                      |
| `state/images.env`      | `DOMAIN`, `ACTIVE`, `BLUE_IMAGE`, `GREEN_IMAGE`, `PREVIOUS_IMAGE`, `MIGRATE_IMAGE` (not secret)                                                                                                                                                             | `deploy.sh`                                                                                       |

## CI (`GitHub -> Settings -> Environments`)

| Environment  | Secrets                                                         | Notes                                     |
| ------------ | --------------------------------------------------------------- | ----------------------------------------- |
| `staging`    | `SSH_HOST`, `SSH_USER`, `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS`    | key only for the staging VPS              |
| `production` | same names, production values; **required reviewer: the owner** | key only for the production VPS (ADR-050) |

Tests use `TEST_DATABASE_URL` and `TEST_REDIS_URL` (CI sets them; local values in `server/.env.example`).

## Generating secrets

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # or: openssl rand -base64 48
```

Passwords inside URLs: use the base64url form (no `/`, `+` or `=` to escape).
