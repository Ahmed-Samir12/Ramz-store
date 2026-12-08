# Al-Ramz Booking Platform (شركة الرمز الرقمية للخدمات العامة والتعقيب)

Online booking, payment and ticketing for an electronic services office with three branches. Clients book a service, pay through Moyasar, and the ticket goes to an available employee who has 24 hours to complete it, or the client is refunded automatically.

Stack: a **React 19 client** (Vite, React Router) and an **Express 5 API server** with PostgreSQL (Prisma) and Redis. Plain JavaScript. Node.js 22.22.2+ or 24.15+.

**Status:** milestone M0 (foundation, including the React client shell) is complete. The code is kept simple on purpose (ADR-019): read [docs/code-tour.md](docs/code-tour.md) first. See [docs/tasks.md](docs/tasks.md) and the step-by-step [docs/build-guide.md](docs/build-guide.md).

## Quick start

Requirements: Node **22.22.2 or newer on 22, or 24.15 or newer** (`node -v`), and Docker. The server itself only needs 22.18, but the test tools need the newer patch version.

```bash
docker compose up -d                  # Postgres 17 and Redis 7
cp server/.env.example server/.env    # then replace SESSION_SECRET and CSRF_SECRET (command is in the file)
npm ci                                # installs both packages and generates the Prisma client
npm run dev                           # API on :3000, React dev server on :5173
```

Open **http://localhost:5173** (the React dev server; it forwards `/api` to the API). Check the API with http://localhost:5173/healthz. Run `npm run check` before every push.

Production-style run (one process serves the API and the built client):

```bash
npm run build && npm start            # http://localhost:3000
```

## Project layout

```
client/                    React app (Vite)
  src/main.jsx             starts React
  src/App.jsx              the pages
  src/components/          Layout, ErrorBoundary, Icon
  src/pages/               one file per page
  src/api/http.js          talks to the server (cookies, CSRF token, errors)
server/                    Express JSON API
  src/server.js            starts the server
  src/app.js               builds the app (the middleware order is the security design)
  src/env.js               checks the settings in .env
  src/config.js            the settings the code uses
  src/database/            prisma.js and redis.js
  src/shared/              errors.js, logger.js, middleware/
  src/modules/<name>/      <name>.routes.js, .controller.js, .service.js, .repository.js, .schemas.js
  prisma/                  schema.prisma and migrations
  test/                    unit tests; test/integration needs Docker services
docs/                      requirements, decisions, security, tasks, build guide, code tour, runbook
```

## Rules the code base enforces

1. The server API returns JSON under `/api`. Each module has routes, controller, service and repository: the controller handles HTTP only, business rules live in the service, and only the repository talks to the database through Prisma.
2. Every endpoint validates input with Zod and has an explicit auth rule. **Authorization is always decided on the server**; React route guards only decide what to show.
3. Ownership and branch checks live in services, never only in routes.
4. The client never renders HTML from data (`dangerouslySetInnerHTML` and `innerHTML` are lint errors) and never stores data in `localStorage` or `sessionStorage`.
5. Money is integer halalas. Deadlines use the database clock.
6. No secrets in git. Configuration is validated at startup.
7. Every decision that changes goes into an ADR in `docs/adr/`.

## Documentation

Start at [docs/README.md](docs/README.md).
