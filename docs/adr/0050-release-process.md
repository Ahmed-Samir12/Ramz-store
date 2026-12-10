# ADR-050: Release process: tags, digests, staging first, approval, expand/contract, rollback

- **Status:** Accepted, 2026-12-09 (T8.6). Related: ADR-048 (topology), ADR-049 (image).

## Decision

1. **Versions:** git tags `vMAJOR.MINOR.PATCH`. Images go to the private GitHub Container Registry as
   `ghcr.io/<owner>/<repo>:vX.Y.Z` and `:sha-<commit>`, plus `<repo>-migrate`. **Deploys use the digest**
   (`@sha256:...`), never a tag, so the bytes tested are the bytes deployed.
2. **Pipeline** (`.github/workflows/release.yml`), on a tag: build both images, run the boot and deploy test, scan
   and SBOM, push with provenance, **deploy to staging** automatically, then **wait for a manual approval** on the
   `production` environment and deploy there. Pull requests run the same checks plus the image build (`ci.yml`).
3. **Secrets** live only in the GitHub environment stores (`SSH_HOST`, `SSH_USER`, `SSH_PRIVATE_KEY`,
   `SSH_KNOWN_HOSTS`) and in the 0600 env files on each VPS. The known-hosts line is a secret too, so the runner never
   trusts a host key on first use. The VPS pulls with its own read-only registry token.
4. **Deploy script** (`deploy/deploy.sh`): migrations (owner role) and grants, start the idle colour, readiness, switch
   Nginx, smoke test (`deploy/smoke.sh`: liveness, readiness, catalog, CSRF, 404 shape, CSP, HSTS, Arabic page, no
   server version, pay-page CSP, certificate >= 14 days), stop the old colour. A failed readiness or smoke test leaves
   or puts traffic back on the old colour.
5. **Database rule: expand/contract.** A migration must be runnable by the version that is still serving: add nullable
   columns or tables, backfill, switch the code in a later release, drop in a release after that. No down migrations
   (Prisma has none); **rollback = deploy the previous image** (`deploy.sh --rollback`), without touching the schema.
6. **Maintenance switch** (`deploy/maintenance.sh on|off`) for work that cannot be expand/contract (a restore, a
   major Postgres upgrade). Webhooks keep flowing.

## Evidence

Boot test (CI and local, 2026-12-09): first deploy, blue -> green and rollback green -> blue, each with a client
polling the API the whole time: **0 failed requests**; maintenance answers 503 on `/` while `/webhooks/moyasar`
still reaches the app; the old colour stops cleanly and logs `shutting down`.

## Pros

- Every deploy is the same script, tested in CI with the real compose file.
- Rollback is one command and does not depend on reversing SQL.

## Cons and what can go wrong

- **Environment approval on a private repository needs a paid GitHub plan.** If it is not available, the
  `production` job runs without the approval gate: then remove that job and deploy production by hand with the same
  digest (`deploy.sh <app@sha256> <migrate@sha256>`), or start it with `workflow_dispatch`. Decide at go-live (plan
  Q13).
- `sudo ./deploy.sh` needs the deploy user to run that script (or be in the `docker` group, which is root-equivalent).
  The SSH key used by CI is therefore a production credential: one key per environment, rotated yearly.
- Expand/contract is a discipline, not a check: a reviewer must look at every migration with "can the old code run on
  this?" (PR template question added).
- A rollback after a release that already **contracted** (dropped) something is impossible without a restore. That
  is why drops wait one release.

## Revisit when

There is more than one VM, or a second person deploys and needs an audit trail beyond the GitHub environment log.
