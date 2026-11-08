# Code tour: what each file does

Start here if the code feels like a lot. Every file is small, and a request always follows the same path.

## How one request travels

```
Browser (React)
   |  fetch('/api/...')            client/src/api/http.js adds cookies and the CSRF header
   v
server/src/app.js                  the middleware, in order: id -> log -> security headers -> JSON body
   |                               -> rate limit -> session -> CSRF check
   v
modules/<name>/<name>.routes.js    "this URL goes to that controller" (validation runs first)
   v
<name>.controller.js               reads the request, calls the service, sends the JSON answer
   v
<name>.service.js                  the business rules (can throw errors like NotFoundError)
   v
<name>.repository.js               the database queries (Prisma)
   v
PostgreSQL
```

If anything throws an error, it goes straight to `shared/middleware/error-handler.js`, which sends the JSON error answer (Arabic message, English code, request id).

## The files in `server/src/`

| File                 | What it does                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server.js`          | The starter. Connects to Postgres and Redis, starts listening on the port, and shuts down cleanly. The only file you run.                                                                          |
| `app.js`             | Builds the Express app. The comments number the steps; **the order is the security design**, so don't reorder it. It is separate from `server.js` so tests can use the app without opening a port. |
| `env.js`             | Reads `.env`, checks every setting (exists, right format, secrets long enough) and stops the server with a clear message if something is wrong.                                                    |
| `config.js`          | Turns the checked settings into the values the code uses, such as `config.isProduction` and the cookie names.                                                                                      |
| `database/prisma.js` | The one Prisma client, and `runInTransaction()` for saving several things together or not at all.                                                                                                  |
| `database/redis.js`  | The one Redis client (sessions and rate limits).                                                                                                                                                   |
| `shared/errors.js`   | The error types you throw: `NotFoundError`, `ConflictError`, and so on.                                                                                                                            |
| `shared/logger.js`   | Logging, with personal data removed from the log lines.                                                                                                                                            |
| `shared/middleware/` | Small helpers that run before your code: `request-id`, `http-logger`, `security-headers`, `session`, `csrf`, `rate-limit`, `validate`, `error-handler`, `client-files`.                            |
| `modules/health/`    | The `/livez` and `/healthz` checks. A complete example of routes, controller, service and repository.                                                                                              |
| `modules/csrf/`      | `GET /api/csrf`, which gives the React app its token.                                                                                                                                              |

## The files in `client/src/`

| File              | What it does                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `main.jsx`        | Starts React: fonts, styles, router.                                                                                      |
| `App.jsx`         | The list of pages.                                                                                                        |
| `components/`     | Shared pieces: `Layout` (header and footer), `ErrorBoundary`, `Icon`.                                                     |
| `pages/`          | One file per page.                                                                                                        |
| `api/http.js`     | The only way the app talks to the server: `api.get(...)`, `api.post(...)`. It handles cookies, the CSRF token and errors. |
| `styles/base.css` | Colours, fonts and the basic layout (right-to-left).                                                                      |

## Rules of thumb

- A **controller** never talks to the database. A **repository** never knows about requests.
- Business rules (who may do what, deadlines, refunds) live in the **service**.
- Every route that accepts input uses `validate(...)` first.
- Every change that touches several tables uses `runInTransaction(...)`.
- Authorization is always decided on the server. React only decides what to show.
