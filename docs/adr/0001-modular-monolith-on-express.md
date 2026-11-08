# ADR-001: Modular monolith on Express 5

- **Status:** Accepted, 2026-10-28. Supersedes the NestJS suggestion of 2026-10-27. **Amended by [ADR-019](0019-simple-code-structure.md) on 2026-11-08:** the modules now have routes, controller, service, repository and schemas, are plain files that import each other directly, and there is no `composition-root.js` and no lint rule about Prisma imports. The rest of this record is kept as history.
- **Context:** One office, a small team, one deployable is enough. The developer knows Express well.
- **Decision:** One Express 5 app with one folder per domain module under `src/modules/` (identity, catalog, tickets, payments, notifications, ai, stats). Each module has `*.routes.js` (HTTP only), `*.service.js` (business rules), `*.repository.js` (the only code that talks to the database) and `*.schemas.js` (Zod). Everything is wired together in `src/composition-root.js`.
- **Pros:** simple deployment, fast to build, familiar tool, easy to test.
- **Cons:** Express gives no structure by default, so discipline must be enforced by lint rules and review.
- **What can go wrong:** routes calling the database directly; business rules scattered across handlers; modules importing each other's internals. Mitigation: ESLint forbids database imports outside repositories (implemented in M0), modules only talk through services.
- **Revisit when:** more than three developers work on it, or one part must scale independently.
