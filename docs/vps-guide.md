# Running the system on the Hostinger VPS (for someone new to Docker)

This is the short, practical guide. The full reference is in [runbook.md](runbook.md) ("Production" sections) and the
decisions are in ADR-048, ADR-049 and ADR-050.

## 1. Five words you need

| Word           | What it means here                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Image**      | A frozen, finished copy of the app (code + Node + libraries), built by GitHub when you release a version. It never changes. Each one has a version name (`v1.2.0`) and an exact fingerprint (`sha256:...`).              |
| **Container**  | A running copy of an image. Ours: `app-blue` or `app-green` (the app), `nginx` (the front door: HTTPS), `certbot` (renews the HTTPS certificate), `postgres` (the database), `redis` (logins and rate limits).           |
| **Volume**     | A folder Docker keeps on the VPS disk for data that must survive restarts: the database, Redis, the certificates. Deleting a container does **not** delete its volume.                                                   |
| **Compose**    | The file `deploy/compose.yml` that lists all containers and how they connect. You do not edit it day to day.                                                                                                             |
| **Blue/green** | There are two app slots. One serves customers; a new version starts in the other one, is checked, then traffic moves to it. The old one stops only after that. Customers see no downtime, and going back is one command. |

You will almost never type `docker` yourself. Everything goes through **one script: `deploy/ramz.sh`**.

## 2. Everyday commands (on the VPS)

Log in with `ssh <you>@<vps address>`, then:

```bash
cd /opt/ramz/deploy
sudo ./ramz.sh status            # what runs, which version, is each part healthy
sudo ./ramz.sh smoke             # quick read-only check of the public site
sudo ./ramz.sh logs              # last 200 lines of the app log   (add -f to follow live, Ctrl+C to stop)
sudo ./ramz.sh logs nginx        # web server log (also: postgres, redis)
sudo ./ramz.sh deploy v1.2.0     # install a released version
sudo ./ramz.sh rollback          # go back to the version that ran before
sudo ./ramz.sh restart           # restart the app without downtime
sudo ./ramz.sh maintenance on    # show the Arabic maintenance page (off: maintenance off)
sudo ./ramz.sh create-admin      # create a staff account
sudo ./ramz.sh backup            # make a backup now (it also runs by itself every hour)
sudo ./ramz.sh backups           # list the backups in the off-site bucket
sudo ./ramz.sh alerts            # what is wrong right now, and when each background job last ran
```

## 3. "I changed the code. How do I put it live?"

You never copy code to the server. You **release a version** from your computer and GitHub builds it.

1. On your computer, on `main`, with every check green (`npm run check`):

   ```bash
   git pull
   git tag v1.2.0                 # next version number: see "Version numbers" below
   git push origin v1.2.0
   ```

2. GitHub -> your repository -> **Actions** -> "Release". It runs all tests, builds the image, scans it, and
   **deploys to staging** by itself (if staging is set up).
3. Open staging in the browser and check what you changed.
4. Back in the "Release" run, the `production` job waits for you: **Review deployments -> Approve**. It then deploys
   to production and runs the smoke test. Done.

If the approval button is not available (it needs a paid GitHub plan on a private repository), deploy production by
hand after step 3:

```bash
ssh <you>@<production vps>
cd /opt/ramz/deploy && sudo ./ramz.sh deploy v1.2.0
```

What happens during a deploy (you see each line): database migrations run -> the new version starts in the free slot
-> it is checked -> customers are moved to it -> the smoke test runs -> the old version stops. If anything fails before
the move, customers stay on the old version. If the smoke test fails after the move, they are moved back.

**Version numbers:** `vMAJOR.MINOR.PATCH`. A bug fix: `v1.2.0` -> `v1.2.1`. A new feature: `v1.2.1` -> `v1.3.0`.
Never reuse a number.

## 4. "Something is wrong after an update"

```bash
cd /opt/ramz/deploy
sudo ./ramz.sh rollback          # back to the previous version, in about a minute, no downtime
sudo ./ramz.sh smoke
```

Then fix the code, release `v1.2.2`, and deploy that. Rollback does not undo database changes; that is why every
database change must still work with the previous version (the pull request checklist asks this).

## 5. Changing a setting or a secret (for example the Moyasar key)

```bash
sudo nano /opt/ramz/deploy/env/app.env   # change the line, save (Ctrl+O, Enter), exit (Ctrl+X)
sudo ./ramz.sh restart                    # the app reads settings only when it starts
```

If the app refuses to start, `sudo ./ramz.sh logs` names the wrong setting (never its value), and customers stay on
the old copy. Every setting: [environment.md](environment.md).

## 6. Things you must never do

- **`docker compose down -v`**: the `-v` deletes the database. (`sudo ./ramz.sh stop` is the safe way to stop.)
- Edit files inside a running container, or install things in it: the next deploy throws it away.
- Put secrets into git, chat, tickets or screenshots. They live only in `/opt/ramz/deploy/env/*.env`.
- Open the database or Redis to the internet, or add ports to `compose.yml`.
- Set `MOYASAR_ALLOW_LIVE=true` before the payment checklist (T3.7) is done.
- Put the backup **private** key (`ramz-backup.key`) on the server for longer than one drill or restore.

## 7. First install (once per VPS)

Follow [runbook.md](runbook.md), "Production: first install on a VPS". In short: Ubuntu 24.04, SSH keys only, firewall
22/80/443, install Docker, copy `deploy/` to `/opt/ramz/deploy`, fill `env/*.env` from the examples, set `DOMAIN` and
`REGISTRY_IMAGE` in `state/images.env`, start the database, log in to the registry, get the first certificate,
`sudo ./ramz.sh deploy v1.0.0`, `sudo ./ramz.sh create-admin`.

## 8. Backups: what you must remember

- A backup runs by itself every hour and goes to a bucket outside Hostinger, encrypted. You do nothing day to day.
- The backups can only be opened with **your key file** `ramz-backup.key`. It is not on the server, on purpose: a
  thief who gets the server cannot read the backups. **If you lose the key, every backup is useless.** Keep it in
  your password manager and on paper or a USB stick.
- Once a month, test that a backup really restores (15 minutes): runbook, "Monthly restore drill".
- If the server is ever lost: runbook, "Restore after a disaster". It ends with a list of payments made in the last
  hour before the backup, which you check by hand in the Moyasar dashboard.
- See if backups are running: `journalctl -t ramz-backup --since today` (one `backup: done` per hour).

## 9. Alerts: when your phone says something is wrong

- Messages come to the Telegram group (and email, if set). Each names a rule, for example `[CRITICAL] refund_failed`.
- Open [alerts.md](alerts.md), find the rule name, follow its steps. Each has "Check" and "Fix".
- CRITICAL is about money or the site being down: act now. WARNING can wait for working hours.
- A CRITICAL message repeats every hour until fixed; you get one RESOLVED message when it is over.
- If the outside monitor says the heartbeat stopped, the server or the app is down: `sudo ./ramz.sh status` first.

## 10. When the server restarts

Nothing to do: every container has `restart: unless-stopped`, so Docker starts them again after a reboot. Check with
`sudo ./ramz.sh status`. If Nginx shows "Restarting" for a minute, it is waiting for the app to come up; that is
normal.
