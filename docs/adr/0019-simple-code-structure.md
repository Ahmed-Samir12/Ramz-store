# ADR-019: Simple code structure (no wiring file, no type checking, no import rules)

- **Status:** Accepted, 2026-11-08. Your decision. It amends ADR-001 and ADR-002. **Amended by ADR-042 (2026-12-07):** the money and email repositories (and the retention repository) are type-checked with `@ts-check` + JSDoc and `npm run typecheck`; the rest of the code is unchanged.
- **Context:** The first version of the code copied the structure of a NestJS application by hand: factory functions that receive their dependencies as parameters, a `composition-root.js` that wires everything, type declarations, strict type checking through JSDoc, and an ESLint rule that limited who may import Prisma. For one developer and one office application this was more ceremony than benefit, and it made the code hard to read and learn.
- **Decision:**
  - Plain files and plain functions. Modules import what they need directly (for example `import { prisma } from '../../database/prisma.js'`). There is no dependency injection and no wiring file.
  - The layers stay, inside `src/modules/<name>/`: **routes** (the URLs) → **controller** (HTTP only) → **service** (business rules) → **repository** (database queries). Each layer only talks to the next one. A module calls another module's service, never its repository.
  - `src/database/` holds the one Prisma client and the one Redis client. `src/env.js` checks the settings and `src/config.js` turns them into the values the code uses. `src/server.js` starts the server and `src/app.js` builds the Express app.
  - No `tsc` type checking, no `types.d.ts`, no JSDoc type annotations (in the server and the client). Zod still validates all input at run time.
  - No ESLint rule about who may import Prisma. The layering is a convention that review enforces.
  - Tests use `vi.mock` to replace the database or Redis where needed, and `createApp()` with a memory session store in tests (so no Docker for unit tests).
- **Pros:** much less code to read; no indirection; a new developer can follow a request from the URL to the database by opening four small files.
- **Cons and what can go wrong:**
  1. Nothing enforces the layering any more. Business rules can leak into controllers, or a controller can call Prisma directly. Mitigation: code review and the module template in the build guide.
  2. Without type checking, mistakes like a wrong property name show up at run time, not in the editor. Mitigation: tests, Zod validation at the edges, ESLint.
  3. Modules that import singletons (`prisma`, `config`) are slightly harder to test in isolation. Mitigation: `vi.mock`, shown in `test/health.test.js`.
- **What stays exactly as secure as before:** validated settings at startup; the order of the security middleware in `app.js`; CSRF protection; strict CSP; session cookies; rate limits; the error handler; log redaction; Prisma with parameters only; transactions and conditional updates for assignment, deadlines and refunds.
- **Verified:** 46 server tests (including real Postgres and Redis) and 15 client tests; the built client served by the server, the CSRF flow and the dev proxy.
- **Revisit when:** the team grows or the code gets large enough that the missing type checking or layering rules cause repeated bugs.
