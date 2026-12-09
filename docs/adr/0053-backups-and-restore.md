# ADR-053: Backups: hourly encrypted dumps off-site, restore drill, payment reconciliation after a restore

- **Status:** Accepted, 2026-12-09 (T8.2). Related: ADR-048 (topology), ADR-049 (database roles), ADR-042 (retention),
  ADR-030 (payment intents), plan decisions Q2 and Q7.

## Context

Postgres runs in a container on the one VPS (ADR-048); Hostinger offers no managed database, so backups are ours. If
the VPS or its disk is lost, everything since the last copy that left the server is lost. Money makes this worse: a
customer may have paid at Moyasar after the last backup, so a restored database knows nothing of a payment that really
happened.

The plan proposed a 15-minute recovery point with WAL archiving (WAL-G: continuous log shipping plus a nightly base
backup). On 2026-12-09 the owner chose **hourly dumps** instead, after the trade-off below.

## Decision

1. **Hourly logical backup.** Cron (`deploy/cron/ramz-backup`, minute 17) runs `ramz.sh backup`, which runs the
   `backup` container: `pg_dump --format=custom` as the read-only role `ramz_backup` (`pg_read_all_data`, ADR-049).
2. **Encrypted before it touches the disk.** The dump streams straight into `age` with the owner's **public** key. The
   private key is made on the owner's computer and never stored on the server; it lives in a password manager and on
   paper or a USB stick. A stolen server, a leaked bucket key or a curious storage provider see only ciphertext.
3. **Off-site.** `rclone` copies the file to an S3-compatible bucket at another company or region than the VPS. Which
   provider is the owner's cost decision at go-live; the scripts take only an endpoint and keys.
4. **Retention (Q7):** hourly copies 48 h, daily (the 00:00 UTC copy) 35 days, monthly (the 1st) 93 days. The last 3
   dumps also stay on the VPS for a quick restore. Short monthly retention keeps personal data removed by the retention
   job (ADR-042) at most about 3 months in backups; the privacy notice (T8.4) must say so.
5. **One image, built on the VPS** (`deploy/backup/Dockerfile`): the same pinned Postgres 17 image as the database
   (Postgres packages held during the security upgrade so `pg_dump` always matches the server), Debian's `age`, and
   `rclone` 1.76.0 copied from its official image by digest. Read-only root file system, all capabilities dropped.
6. **Restore commands:** `ramz.sh backups` (list), `ramz.sh restore-drill KEY` (newest backup into a scratch database,
   checks, drop), `ramz.sh restore KEY OBJECT` (disaster recovery). The private key goes into the container on standard
   input and lives only in its RAM disk for that one run. A live restore **refuses** any database that already has
   tables: it is only for the empty database of a fresh install.
7. **Payment reconciliation after a restore:** `ramz.sh reconcile SINCE` lists every Moyasar payment created since
   the backup time (read-only API calls) and compares it with our rows. It prints one line per difference
   (money taken but no row here, older status here, partial refund, not ours) and changes **nothing**: after a
   disaster a person decides about money, with the list in hand.
8. **Backups and deploys take turns.** `pg_dump` holds a read lock on every table for the whole dump (about 30 s at
   300,000 tickets). A migration's `ALTER TABLE` would wait behind it, and every app query would then queue behind the
   migration: the site would hang. `deploy.sh` and `ramz.sh backup` share a lock file (`flock`); a deploy waits up to
   15 minutes for a running backup.
9. **Proven in CI.** The boot test (ADR-049) runs a real backup to a local S3 server, checks that the object in the
   bucket is age ciphertext, runs the restore drill, checks that a live restore refuses a database with data, and
   that a deploy does not start while the lock is held.

## Measured (2026-12-09, this development laptop, Docker Desktop / WSL2, not the VPS)

`deploy/ci/restore-drill-large.sh` with `deploy/ci/realistic-dataset.sql`: 300,000 tickets, 267,000 payments,
21,000 refunds, 840,000 events, database 330 MB.

| Step                                | Time                                           | Size                   |
| ----------------------------------- | ---------------------------------------------- | ---------------------- |
| `pg_dump` + encryption              | 27 s                                           | 31 MB (encrypted dump) |
| Upload to the S3 server             | 5 s                                            |                        |
| Restore into a scratch database     | 60 s                                           |                        |
| Checks (counts, constraints, money) | 15 s                                           |                        |
| Whole drill                         | 75 s (114 s with container start and download) |                        |

All row counts matched, 0 constraints not valid, 13 of 13 migrations. Recovery time objective (Q7) is 2 hours; the
restore itself is a minute or two, so almost all of that time is the human steps (new VPS, install, DNS).

## Pros

- **One scheduled script**, no always-running archiver; the owner, a junior engineer new to Docker, can follow every
  step. A restore is one file and one command.
- Ciphertext everywhere outside the database; the decryption key is never on the server.
- Restores are tested by CI on every change, and the drill is one command on the VPS.
- Works with any S3-compatible provider; changing provider is changing five settings.

## Cons

- **Up to one hour of data can be lost** (the plan's WAL design: about 15 minutes). For payments the reconciliation
  list recovers the money side; bookings typed in that hour must be recreated by hand from the list and the Moyasar
  dashboard (the description holds the booking code).
- A dump every hour reads the whole database every hour: fine at 330 MB (30 s); at roughly 10x the data it becomes
  minutes of extra disk reads, and the lock window grows with it.
- **Losing the private key means losing every backup.** No one, including us, can read them without it.
- The bucket key on the server can delete backups unless the owner sets up a key without delete rights and lets the
  bucket's lifecycle rules handle retention (`BACKUP_PRUNE=0`, documented). With a full-rights key, an attacker with
  root on the VPS can delete the off-site copies too.

## What can go wrong

- **Cron stops running, or the bucket key expires**, and nobody notices: backups silently stop. Mitigation: T8.3
  alerts on `/backups/last-success` being older than 2 hours; until then, check `journalctl -t ramz-backup`.
- **The private key is lost** (laptop dies, no paper copy): every backup becomes useless. Mitigation: two copies at
  setup (password manager plus offline), checked by the monthly restore drill, which needs the key.
- **A restore loses up to an hour of bookings.** Mitigation: the reconciliation list; the runbook steps.
- **A long migration and a backup collide anyway** (lock wait over 15 minutes): the deploy fails before it changes
  anything; run it again.
- **Data stored abroad.** If the bucket is outside Saudi Arabia, backups are a transfer of personal data outside the
  Kingdom (PDPL): a question for the lawyer (plan, hosting consequences), together with the VPS location.
- Moyasar's list API changes shape: the reconciliation refuses a malformed answer instead of guessing (tested), so it
  fails loudly rather than reporting "all fine".

## Revisit when

- The business cannot accept losing an hour of bookings (then WAL-G with a 15-minute or 1-minute recovery point).
- The database passes about 3 GB, or a dump takes more than 5 minutes.
- A managed Postgres becomes available in the chosen region.
- The owner picks the bucket provider (set up the no-delete key then).
