# ADR-049: Container image, explicit migrations and least-privilege database roles

- **Status:** Accepted, 2026-12-09 (T8.6). Closes review H8. Related: ADR-048 (topology), ADR-050 (release).

## Context

`prisma` is a devDependency but `server/package.json` runs `prisma generate` in `postinstall`, and the server imports
the generated client (`src/generated/prisma/client.ts`) at run time. A plain `npm ci --omit=dev` therefore either
fails or ships no client. The app connected as one all-powerful database user, and nothing said how migrations run in
production.

## Decision

1. **Multi-stage `Dockerfile`** (repository root), base `node:24-bookworm-slim` pinned by digest:
   - `build`: installs everything (the Prisma engines download for the image's libssl, so `openssl` is installed
     first), `postinstall` generates the client, the React app is built.
   - `prod-deps`: `npm ci --omit=dev --ignore-scripts --workspace server`: no Prisma CLI, no client libraries, no
     install scripts. argon2 loads the prebuilt binary it ships (proved by the boot test, which hashes a password).
   - `runtime` (default): the server source, the generated client copied from `build`, the built client. **npm, npx,
     corepack and yarn are removed** (not needed to run, and they carry their own dependencies). Files owned by root,
     process runs as `node` (uid 1000); `HEALTHCHECK` is `node scripts/healthcheck.js` against `/livez`.
   - `migrate`: the build stage with `prisma migrate deploy` as its command, run as a one-off container.
2. **H8 resolved this way:** `prisma` stays a devDependency (the CLI and its engines never reach the runtime image).
   A bare `npm ci --omit=dev` outside Docker is **not supported** for production; the image is the only way to run it.
3. **Runtime hardening in compose:** read-only root filesystem, `tmpfs /tmp`, `cap_drop: ALL`, `no-new-privileges`,
   `init: true` (Docker's tini as PID 1: signals reach Node, zombies are reaped), memory, CPU and PID limits, log
   rotation.
4. **Database roles** (`deploy/postgres/roles.sql`, `grants.sql`, created at the first start of the Postgres volume by
   `init/10-roles.sh`):
   - `ramz_owner`: owns the database and every table; used only by the `migrate` container. Not a superuser.
   - `ramz_app`: `SELECT, INSERT, UPDATE, DELETE` on tables, `USAGE, SELECT` on sequences, through default privileges
     so tables of later migrations are covered. No DDL, no `TRUNCATE`, no access to `_prisma_migrations`.
   - `ramz_backup`: `pg_read_all_data`, for `pg_dump`.
   - The superuser (`postgres`) is used only for the first start and maintenance through the local socket.
   - `grants.sql` runs again after every migration (deploy.sh), so it stays true.
5. **Migrations are an explicit deploy step, never at app boot**, and must follow expand/contract (ADR-050).
6. **Scan and SBOM:** `deploy/ci/scan.sh` runs Trivy 0.70.0 (pinned image, not the GitHub Action): fails on HIGH or
   CRITICAL with a fix available, fails on any secret in a layer, writes CycloneDX SBOMs (Trivy for the image,
   `npm sbom` for the server's production dependencies). Accepted findings go into `.trivyignore` with a reason.

7. **OS updates are never served from the build cache (update 2026-12-19).** The image job failed on CVE-2026-150246
   (`login`, `passwd`; fixed in 1:4.13.1+dfsg1-0+deb12u1) on a pull request that changed no dependency. The runtime
   stage does run `apt-get upgrade`, but its text never changes, so CI reused the cached layer built before Debian
   published the fix. The Dockerfile now takes `ARG OS_UPDATES` before that step, and CI and the release pass the run id
   and attempt: the layer is rebuilt on every run. In the release both runtime builds get the same value, so the pushed
   image reuses the layer that was tested and scanned.
   - **Pros:** fixes arrive without anyone noticing a red build first; re-running a failed job is enough; the scan keeps
     its strict rule. **Cons:** the upgrade and the copies after it run on every build, and the cache grows
     faster (GitHub evicts old entries). The build depends on the Debian mirror being up.
   - **Rejected:** adding the CVE to `.trivyignore` (a fix exists, so it would only hide it); a newer base digest alone
     (right until the next fix); `no-cache` for the whole build (also repeats `npm ci` and the React build).
   - **What can still go wrong:** a fix that Debian has not published yet, or one inside an npm package, still needs a
     person. Local builds use the cache as before: pass `--build-arg OS_UPDATES=$(date +%s)` to refresh.

## Evidence

`deploy/ci/boot-test.sh` (runs in CI on every pull request and before every release push) builds nothing itself; it
takes the two images and proves: first start creates the roles; migrations apply as the owner; the app boots on a
read-only filesystem as uid 1000 without npm; argon2 hashes; `CREATE TABLE`, `DROP`, `TRUNCATE`, `ALTER` and reading
`_prisma_migrations` are refused for `ramz_app` while `INSERT`/`DELETE` work; Postgres and Redis publish no port and
Redis refuses a client without the password; then the deploy behaviour of ADR-050.

## Pros

- A stolen app database password cannot drop or alter a table, or rewrite the migration history.
- Smaller attack surface: no compiler, no npm, no Prisma CLI in the running image; nothing writable but `/tmp`.
- The image that passed the tests is the one deployed (by digest).

## Cons and what can go wrong

- Debian slim has more OS packages (and CVE reports) than distroless. Distroless Node 24 was **24.14.0** on
  2026-12-09 while slim had **24.23.0**: we chose the current Node patch level. Revisit if the scan noise grows.
- A migration that needs a superuser feature (an extension) fails as `ramz_owner`; the extension must then be created
  by hand as `postgres` first. None does today.
- `grants.sql` must keep running after migrations; a deploy done by hand without it leaves new tables unreadable for the
  app (visible at once as errors; the fix is to run it).
- The migrate image is large (it is the build stage). It is only pulled at deploy time.

## Revisit when

Prisma ships a runtime that needs no generated TypeScript, Node drops type stripping, or a distroless image keeps pace
with Node patch releases.

## Scan result and accepted findings (2026-12-09)

Trivy 0.70.0 on the runtime image after the fixes: **no HIGH or CRITICAL finding with a fix available**; no secret
in any layer. Left: 17 HIGH/CRITICAL findings in Debian 12 packages that Debian has **not fixed** (`affected`,
`fix_deferred`, `will_not_fix`), so no update can remove them today:

| Package(s)                                         | CVE            | Debian status | Why it is accepted for now                                                     |
| -------------------------------------------------- | -------------- | ------------- | ------------------------------------------------------------------------------ |
| util-linux family (mount, libblkid, libmount, ...) | CVE-2026-53613 | affected      | Mount tools; the app never runs them, the container has no capabilities        |
| zlib1g                                             | CVE-2023-45853 | will_not_fix  | The flaw is in minizip, which nothing in the image uses; Node has its own zlib |
| libsystemd0, libudev1                              | CVE-2026-16742 | fix_deferred  | Libraries only; no systemd runs in the container                               |
| perl-base, gzip, libacl1, ncurses                  | see report     | deferred/none | Base system tools the app never calls                                          |

Owner: the developer. Review: at every release (the scan prints them) and when Debian publishes fixes; the next base
image digest from Dependabot usually removes some.
