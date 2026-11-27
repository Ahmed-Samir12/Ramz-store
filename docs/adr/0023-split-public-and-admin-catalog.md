# ADR-023: Split the catalog into a public module and an admin module

- **Status:** Accepted, 2026-11-27. Your decision. Covers T2.1 (public catalog) and T2.2 (admin catalog) as they are after the split.
- **Numbering:** ADR-020 and ADR-021 were never written (no files exist and nothing refers to them): the numbers are skipped, not lost. ADR-022 exists but was missing from the index; it is listed now. `history.md` already pointed at "ADR-0023" for the T2.1/T2.2 decisions: this is that record.
- **Context:** T2.1 and T2.2 first lived together in `src/modules/catalog/`. That folder mixed anonymous, read-only, cacheable code with authenticated, writing, audited code. A change meant for one side could silently touch the other, and the public repository sat next to code that returns ids, inactive rows and `formSchema`.

## Result

| Module                       | Mounted at      | Who                   | What                                                                          |
| ---------------------------- | --------------- | --------------------- | ----------------------------------------------------------------------------- |
| `src/modules/catalog/`       | `/api/v1`       | anyone                | `GET /catalog`, `/categories/:slug`, `/services/:slug`                        |
| `src/modules/catalog-admin/` | `/api/v1/admin` | ADMIN only            | list, read, create, update for categories, service groups, services, branches |
| `src/shared/money.js`        | -               | both                  | `riyalsToHalalas`                                                             |
| `src/shared/schemas.js`      | -               | both                  | `pgId`, `pgIdParam`, `slugParam`, `newSlug`, `plainText`, `multilineText`     |
| `src/shared/form-schema.js`  | -               | admin now, T2.3 later | the booking form schema and the credential guard                              |

## Decisions

### 1. Two modules, not one

- **Decision:** public reads and admin writes are separate modules, each with routes, controller, service and repository (admin also has schemas).
- **Pros:** the public side has no write code and no auth code, so its review is short; the admin side can assume "this is an admin" everywhere; a public change cannot leak an admin field.
- **Cons:** 5 more files and one more folder; code both need (money, ids, slugs, the form schema) had to move to `shared/`.
- **What can go wrong:** shared code grows into a junk drawer; someone copies a query between modules instead of sharing it, and the two drift apart.

### 2. The dependency rule: `catalog` and `catalog-admin` never import each other

- **Decision:** enforced twice. ESLint `no-restricted-imports` (overrides in `server/eslint.config.js`) and `test/module-boundaries.test.js`. The test also sees dynamic `import()` and checks that `src/shared/` imports no module. Both were shown to fail on a deliberate violation.
- **Pros:** the rule cannot rot silently; the failure message tells you to move the code to `shared/`.
- **Cons:** this partly reverses ADR-019 ("no ESLint import rule"). It is limited to these two modules, not a general layering rule. The test is a regex over source text, so an unusual import form (a computed path) would not be seen.
- **What can go wrong:** someone disables the lint line with a comment; the test is deleted because it is "annoying". Both are visible in review.
- **Known exception to the spirit of ADR-019:** `catalog-admin.repository.js` imports `OPEN_TICKET_STATUSES` from `employees.repository.js` (a repository reaching into another module's repository). It is a constant, not a query. Move the status lists to `shared/` when M4 adds the state machine (T4.1).

### 3. Shared code lives in `src/shared/`, the form schema included

- **Decision:** `form-schema.js` goes to `src/shared/`, not to a `modules/service-form/` folder.
- **Pros:** one file does not need a module; T2.3 (server-side validation of the answers) imports it from the same place the admin side does.
- **Cons:** `shared/` now holds domain knowledge (what a booking form is), not only technical helpers.
- **What can go wrong:** T2.3 adds an "answers validator", a renderer contract and tests, and the file becomes a module. Then move it to `modules/service-form/` (one `git mv` and the import lines).

### 4. Plain functions per table instead of `crud()` / `crudService()` factories

- **Decision:** the repository, service, controller and routes each have explicit functions for categories, service groups, services and branches (`createCategory`, `updateBranch`, ...). The only helpers left are three tiny private ones in the service (`slugTaken`, `auditCreate`, `auditUpdate`) plus `orNotFound`.
- **Pros:** you can read one table top to bottom; a rule that belongs to one table (group exists, branch is empty) sits in that table's function; stack traces and the debugger show real names; no hidden callback order (`beforeCreate`, `beforeUpdate`).
- **Cons:** about twice the lines: the four admin files (repository, service, controller, routes) went from 272 to 577. Part of that is decision 6 (explicit field lists). A fix to the shared behaviour (for example how the slug conflict is detected) must be applied in four places if it is not in a helper.
- **What can go wrong:** the four copies drift (one table forgets the audit row). The route tests assert one audit row per change and the guard table covers all 16 routes, which catches the most likely drift.

### 5. Guards run once, in the catalog-admin router

- **Decision:** `catalogAdminRouter.use(requireStaff, requirePasswordChanged, requireAdmin)` is one line before any route. The old per-router repetition inside the table loop is gone. `test/catalog-admin.guards.test.js` is a table of all 16 routes x visitor / EMPLOYEE / temporary-password admin / temporary-password employee / ADMIN, and it fails if the router gets a route the table does not list or a guard moves.
- **Pros:** a new route cannot forget the guards; order is fixed (401, then `PASSWORD_CHANGE_REQUIRED`, then 403).
- **Cons:** the employees admin router (T1.6) is mounted first and has its own copy, so a catalog path still passes the guards twice (one extra staff lookup). I did not touch the employees module to remove it.
- **What can go wrong (found while testing):** that second copy hides a missing guard. With `requireAdmin` removed from catalog-admin, the behaviour rows still passed because the employees router answered 403 first. The guard-table test therefore replaces the employees router with an empty one, so it proves catalog-admin on its own. With that mock, removing `requireAdmin` fails 17 tests. Keep that mock if the employees router changes.
- **Revisit when:** a third admin module is added: move the three guards to one `adminApi` router in `app.js` and delete both copies.

> Update (ADR-024): `updateService` now also takes a row lock (`FOR UPDATE` on the service) because the quantity and form rules read the stored row. That lock is different from the branch lock in decision 7: the code that needs it is in the same transaction.

### 6. The repository lists every field it reads and writes

- **Decision:** reads use `select`; writes build `data` by hand (`{ nameAr: data.nameAr, ... }`) instead of passing the request body through. Updates have no `slug`; group updates have no `categoryId`.
- **Pros:** an extra property can never reach a column even if `.strict()` is removed by mistake (two independent layers). `test/catalog.repositories.test.js` proves it with a fake client.
- **Cons:** a new column needs a change in four places (schema, select, create `data`, update `data`).
- **What can go wrong:** someone adds a column and forgets one place: the field silently does not save. Only a test that creates a row through the repository and reads the field back would catch it; the integration tests do this for the fields they use.

### 7. Branch deactivation: a plain check, with the lock kept for now

- **Decision (your choice):** keep `lockBranch` (`SELECT ... FOR UPDATE`) and the two counts inside the deactivation transaction. A branch with active employees (`BRANCH_HAS_ACTIVE_EMPLOYEES`) or unfinished tickets, `PAID_UNASSIGNED` plus the open statuses (`BRANCH_HAS_OPEN_TICKETS`), cannot be switched off. My recommendation was to remove the lock until M3/M4; it stays because you decided so.
- **Pros:** the common case (an admin deactivates a branch that is really in use) is refused with a clear code.
- **Cons:** `FOR UPDATE` only blocks other writers that also lock the row. Plain `SELECT`s (MVCC) do not wait for it.
- **What can go wrong (real today, not only later):** `employees.service.requireActiveBranch` reads the branch with a plain `findFirst`. An employee can be created in a branch in the same instant it is deactivated: the counts run, the employee commits, the branch ends inactive with an active employee. The lock does not prevent that.
- **TODO (M3/M4 and T1.6):** every code path that puts an employee or a ticket INTO a branch must run `SELECT id FROM branches WHERE id = $1 AND active FOR SHARE` in the same transaction before the insert/update: `employees.service` (create, change branch), ticket creation (T2.5), assignment (T4.4), admin reassignment (T4.8). Only then does `FOR UPDATE` here protect anything. If those modules choose a different mechanism (for example an advisory lock per branch), delete `lockBranch`.

### 8. Mount order in `app.js` is explicit and commented

- **Decision:** after the limiter, session and CSRF (so no router needs to repeat them): csrf and staff routes, public catalog at `/api/v1`, then the admin routers at `/api/v1/admin`.
- **Pros:** the order is written next to the code; the public router has no guards and no overlap with `/admin`, so its position cannot weaken the admin side.
- **Cons:** the safety of the admin side still depends on the guards being inside its router, not on position alone.
- **What can go wrong:** a new router is mounted before step 5 and skips CSRF or the limiter. The CSRF test on all 8 write routes (guards test) and the rate-limit test on the public routes would fail, but only for the routers they cover: review new mounts against the comment in `app.js`.

### 9. The API prefix stays `/api/v1`

- **Decision:** the working tree already used `/api/v1` everywhere (server, client `http.js`, tests); the brief and the build guide say `/api`. Nothing was renamed. The client calls `/catalog`, `/admin/categories`, ... relative to its base, so its call sites did not change.
- **Pros:** no path change in this refactor; room for a future `/api/v2`.
- **Cons:** the build guide, `ADR-022` and some docs still say `/api/...`.
- **What can go wrong:** an old link or script that calls `/api/catalog` gets a JSON 404.

### 10. The no-credentials check is a speed bump (ADR-013)

- **Decision:** the deny-list in `form-schema.js` stays (Arabic normalisation, whole-word Latin matching, `credential_field_not_allowed` with the field path), and its comment and this ADR say what it is: a guard against mistakes.
- **Pros:** catches the obvious cases ("كلمة المرور", "OTP", "Absher") with the exact field named.
- **Cons:** a determined admin can write a label that passes (misspellings, other languages, a synonym).
- **What can go wrong:** the list is read as a guarantee. The real protection is the policy, the warning text on the booking form (T2.3) and the length caps on free text.

## Behaviour that did not change

Money is integer halalas and the admin types riyal text (`"25.50"`, no floats; `"25.555"`, `"-1"`, `"1e3"`, `""`, `"0"` are refused); `formSchema` is an object with at most 20 fields and 8000 characters and stable error keys; slugs are set on create only and a duplicate is `409 SLUG_TAKEN` from the unique index; there is no DELETE route; every create/update/activate/deactivate writes its audit row in the same transaction (tested against Postgres by making only the audit insert fail); ids above 2147483647 are a 400; free text is plain text. No schema or migration was touched.

## Deviations from the build guide (T2.1, T2.2)

1. Paths use `/api/v1`, the guide says `/api`.
2. The admin files are in `modules/catalog-admin/` as `catalog-admin.*`, the guide says `modules/catalog/admin.*`.
3. The guide's `Service` has a `categoryId`. The real schema has service groups and pricing models, so the admin API has four resources (categories, service groups, services, branches), not three.
4. The guide's `formSchema` editor validates a JSON string with `z.string().max(8000)` and `JSON.parse`. The API takes a JSON object and measures the serialised length.
5. The guide's `riyalsToHalalas` throws `ValidationError`; the real one returns `null` and the schema reports `invalid_price` (and also refuses zero).
6. The guide's credential regex is a single expression; the real guard normalises Arabic and matches Latin words as whole words.
7. The guide says routes are "already behind `requireRole('ADMIN')`"; the router applies `requireStaff`, `requirePasswordChanged`, `requireAdmin` itself.
8. Added beyond the guide: branch deactivation refusal, slug immutability, `.strict()` bodies, explicit `select`/`data` lists, the module boundary rule (an ESLint import rule, which T0.5 and ADR-019 had ruled out).
9. `lockBranch` was kept against the original brief (see decision 7).

## Tests added or changed

`catalog-admin.guards.test.js` (guard table, CSRF on every write), `catalog-admin.routes.test.js` (strict bodies on four tables, audit shape and same transaction, error leaks), `catalog.repositories.test.js` (public `select`/`where`, admin `data` lists), `catalog.security.test.js` (cache header only on 200, slug validation, no leaks, read-only, rate limit, no raw SQL), `module-boundaries.test.js`, `shared.validation.test.js` (renamed from `catalog.validation.test.js`, plus id and slug schemas and the five field types), and two integration files (`catalog-admin.int.test.js` gained the audit shape and the all-or-nothing test; `catalog.public.int.test.js` is new).

## Revisit when

The employees admin router loses its own guards (decision 5), M3/M4 starts (decision 7), or T2.3 grows `shared/form-schema.js` into a module (decision 3).
