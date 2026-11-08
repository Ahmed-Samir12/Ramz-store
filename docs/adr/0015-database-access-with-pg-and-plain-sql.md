# ADR-015: Database access with `pg`, plain SQL in repositories, `node-pg-migrate` for migrations

- **Status:** **Superseded by [ADR-017](0017-prisma-for-database-access.md)** on 2026-10-30. You chose Prisma. The text below is kept as history.
- **Context:** The ticket workflow depends on row locks, advisory locks, `FOR UPDATE SKIP LOCKED`, conditional updates and `RETURNING`. These are first-class in SQL and awkward in an ORM.
- **Decision:** Use the `pg` driver with plain, parameterized SQL inside `*.repository.js` files. `src/shared/db.js` provides the pool and a tested `withTransaction` helper. Migrations (M1, T1.1) are plain SQL files run by `node-pg-migrate`. Only repositories, the pool factory and `src/server.js` may import the driver (ESLint rule).
- **Pros:** full control of locking and transactions; every query is visible and reviewable; no generated client or hidden queries; fewer moving parts.
- **Cons:** more boilerplate than an ORM; no generated types (use JSDoc typedefs per repository); SQL injection is possible if someone concatenates strings.
- **What can go wrong:** string-built SQL. Mitigation: parameters only, reviewed in every PR; consider a lint rule that forbids template literals in `db.query(...)` calls.
- **Alternative:** Prisma works in plain JavaScript and is familiar from other projects, but the locking logic would need `$queryRaw` anyway.
- **Revisit when:** the schema grows large enough that an ORM's productivity outweighs the loss of control.
