# ADR-002: Plain JavaScript with JSDoc type checking and Zod validation

- **Status:** Accepted, 2026-10-28. **Partly superseded by [ADR-019](0019-simple-code-structure.md) on 2026-11-08:** `tsc` type checking and JSDoc types were removed. Plain JavaScript and Zod validation remain. The rest is kept as history.
- **Context:** The project requirement is JavaScript, not TypeScript.
- **Decision:** ES modules. `tsc --noEmit` with `checkJs` and `strict` runs over `src/` and `test/` in CI, reading JSDoc types. Every external input (environment, request body/query/params) is validated with Zod at the boundary.
- **Pros:** no build step, type mistakes are still caught in the editor and in CI.
- **Cons:** weaker guarantees than TypeScript, JSDoc is verbose, types can drift from reality.
- **What can go wrong:** untyped data crossing module boundaries. Mitigation: validate at boundaries, type public functions with JSDoc, keep `strict` on.
- **Revisit when:** type-related bugs recur or the team grows. Migration to TypeScript can happen file by file.
- **Update 2026-11-03:** the React client is also plain JavaScript (JSX) with JSDoc, checked by `tsc --noEmit` in `client/`.
