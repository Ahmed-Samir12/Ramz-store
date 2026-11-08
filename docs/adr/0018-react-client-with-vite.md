# ADR-018: React client with Vite in a client/server monorepo (replaces the Pug part of ADR-003)

- **Status:** Accepted, 2026-11-03. Your decision.
- **Context:** You want a React front end. Milestone M0 used Pug templates, a nonce-based Content Security Policy and CSRF fields inside HTML forms.
- **Decision:**
  - The repository is an npm workspace with two packages: `client/` (React 19, Vite, React Router, plain JavaScript with JSX and JSDoc type checks) and `server/` (the Express API).
  - The server is a **JSON API under `/api`**. In production the same Express process also serves the built client files and answers browser navigations to client-side routes with `index.html`. Everything stays on **one origin**, so cookie sessions and CSRF protection from ADR-003 keep working, there is no CORS, and no token is kept in browser storage.
  - In development Vite serves the client on port 5173 and proxies `/api`, `/livez` and `/healthz` to Express on port 3000. Open http://localhost:5173.
  - CSRF: the client calls `GET /api/csrf` once, keeps the token in memory and sends it in the `X-CSRF-Token` header on every POST, PUT, PATCH and DELETE. If the server answers `CSRF_INVALID` the client fetches a new token and retries once.
  - Errors are always JSON: `{ "error": { "code", "message" (Arabic), "requestId", "details"? } }`.
  - Fonts are self-hosted (`@fontsource/tajawal`); no asset is inlined as a `data:` URI, so the strict Content Security Policy needs no exceptions.
- **Pros:** components and hooks are reused across the public site, the staff area and the admin area; interactive parts (chat, countdown, live availability board, forms driven by the service form definition) are much easier than hand-written DOM scripts; a large ecosystem and good test tools; React escapes everything by default, the same protection Pug gave.
- **Cons and what can go wrong:**
  1. **SEO.** Client-rendered pages are indexed more slowly than server-rendered HTML. If Google traffic matters to the office, add prerendering for the catalog pages or move to server-side rendering later (open decision OD-14).
  2. **More moving parts:** two packages, a build step, a dev proxy, two test setups.
  3. **Authorization must stay on the server.** Route guards in React only decide what to show. Every API call is checked again on the server.
  4. **XSS moves to JSX misuse.** `dangerouslySetInnerHTML` and `innerHTML` are banned by ESLint (`react/no-danger`, `no-restricted-syntax`). Never render HTML that came from the API.
  5. **First load size.** Split staff and admin screens into lazy-loaded routes when they exist.
  6. **Stale clients after a deploy.** Hashed asset names plus `index.html` served with `no-cache` solve it.
  7. **Content Security Policy.** It stays strict (no `unsafe-inline`, no nonce) because the Vite build emits no inline scripts. React sets styles through the CSSOM, which the policy allows. Only a real browser reports violations: open the built site and watch the console. The Moyasar form will still need explicit origins (T3.2).
- **What changed in the code:** removed `pug`, the views folder, the static `public/` folder, the nonce, the form body parser and the HTML error pages; added `GET /api/csrf`, static serving with a client-route fallback, a JSON-only error handler, and the `client/` package; CI now builds the client.
- **Verified:** 53 server tests and 15 client tests; the server serving the built client (headers, fallback for client routes, a missing asset returns a JSON 404, unknown `/api` paths never return HTML); CSRF flow through the API; the Vite dev proxy against real Postgres and Redis.
- **Not verified:** behaviour in a real browser (CSP console warnings, fonts, RTL layout), and the Moyasar payment form inside React.
- **Revisit when:** search traffic matters (prerender or SSR), or the client needs shared types with the server.
