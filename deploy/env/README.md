# Environment files on the VPS

Copy each `*.example` to the same name without `.example`, replace every `REPLACE`, then:

```bash
sudo chown root:root /opt/ramz/deploy/env/*.env && sudo chmod 600 /opt/ramz/deploy/env/*.env
```

- `app.env`: the running app (DML role `ramz_app`). Variables: `docs/environment.md`.
- `postgres.env`: superuser and the three role passwords. Only read at the first start of an empty data volume.
- `redis.env`: Redis password (same as in `REDIS_URL`).
- `migrate.env`: the owner role (DDL), used only by the migration container.

Rules: never commit them, never paste them into chat or tickets, never print them in CI logs. Rotation: runbook,
"Rotating secrets". These files are not in the backups (ADR-053): their values are re-issued, not restored.
