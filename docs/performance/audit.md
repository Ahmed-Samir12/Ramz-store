# Performance audit (2026-12-11)

Branch `perf/system-audit`, cut from `main` at `9979ca1` (ADR-062 merged). Decision record: ADR-063. Before/after
numbers: [results.md](results.md).

Rule of this document: a **measured** finding has a number taken on the setup below; a **suspected** finding has a
mechanism and indirect evidence but no direct proof. Nothing here was measured on production, and production data was
never touched.

## Method and environment

| What         | Value                                                                                                                                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Machine      | Windows 10 Pro (developer laptop), Node 26.13.1                                                                                                                                                                                                                                            |
| PostgreSQL   | 17.11 in Docker (4 CPUs, 3.9 GB visible), default settings: `random_page_cost=4`, `shared_buffers=128MB`, `jit=on`                                                                                                                                                                         |
| Redis        | Docker, local, the app's own database index 2 for the measurement server                                                                                                                                                                                                                   |
| Database     | Throw-away `ramz_perf` (local only), filled by `deploy/ci/realistic-dataset.sql`: 300 000 tickets over two years, 267 000 payments, 21 000 refunds, 840 000 events; plus 20 fake employees and 1 fake admin (`example.test`). Refunds were then corrected to the app's real model (see L6) |
| Server       | `server/src/server.js` with the built client (`npm run build`), port 3100, Moyasar, Resend and SMTP **unset** (no external call possible)                                                                                                                                                  |
| Browser      | The Claude desktop app's built-in Chromium pane, viewport 1440 × 900, pane visible (a hidden pane does not run animation frames)                                                                                                                                                           |
| Steady state | The expiry and timeout jobs rewrote thousands of rows right after start (first measurements were noisy: one `moneyTotals` run took 1 150 ms). The server was stopped, due dates moved forward, `VACUUM ANALYZE` run, then everything was measured again                                    |

Tools used, all kept outside the repository (scratchpad) because they log in with a throw-away password:

- **Sidebar toggle harness** (page JavaScript): for each toggle, counts `requestAnimationFrame` callbacks in 700 ms,
  the longest frame, `long-animation-frame` entries (with script vs. style/layout split), `width` changes on each
  `.recharts-surface` (one per chart render) and DOM mutations inside `.dash-main`. 4 to 8 toggles per run.
- **Load timeline**: Resource Timing entries of `/admin` (`startTime → responseEnd` of chunks and API calls).
- **API timing**: Node script, logs in, times each admin endpoint 7 times in series (median, min, max); a second script
  fires the six dashboard calls at once, 7 rounds.
- **Query plans**: `EXPLAIN (ANALYZE, BUFFERS)` of the statistics queries with a fixed 30-day range, repeated.
- **Bundle**: `npm run build` output.
- **Redis**: `redis-cli --latency`, key families of the measurement index.

Queries per request were counted by reading the code (not by `pg_stat_statements`, which is not enabled locally).

## Overall assessment

The system is in good shape for its size. Route-level code splitting, lazy charts, index-backed statistics, bounded
list queries, single-flight polling that pauses in hidden tabs, and a heartbeat owned by one layout were all already
in place and were confirmed, not changed. One real user-facing problem was found and fixed (sidebar jank). One
database query grows with total history and is the main thing to watch as data grows (M1).

## Findings

### Critical

None found.

### High

#### H1. Sidebar collapse/expand on `/admin` janks: every chart re-renders on every animation frame (measured, fixed)

- **Location:** `client/src/styles/dashboard.css` (`.dash { transition: grid-template-columns 220ms }`),
  `client/src/components/charts/charts.jsx` (`ResponsiveContainer` without `debounce`).
- **Root cause:** the toggle animates the grid column. The page column changes width on every frame for 220 ms. Each
  chart's `ResponsiveContainer` has a `ResizeObserver` and, with Recharts' default `debounce = 0`, calls `setState` on
  every callback, so React re-renders all five overview charts (axes, grids, areas, bars, SVG text) frame after frame.
- **Evidence:** per toggle (4 runs): 20–26 chart re-renders for 5 charts, 822–1 060 DOM mutations in `.dash-main`, 2–3
  long animation frames of 59–133 ms, 23–29 frames painted in 700 ms (about 42 possible). Long-animation-frame
  attribution: 45–107 ms of each long frame was script (`MessagePort.onmessage`, React's scheduler), style and layout
  about 0 ms. Not the cause (checked): `transition: all` (not used), state held too high (the page is passed as one
  element and does not re-render; now guarded by a test), `localStorage` during render (it was in a state updater, a
  purity issue, not a cost).
- **Impact:** every admin who collapses the sidebar on the overview; the employee dashboard has one chart, so a
  smaller effect.
- **Fix:** one `ChartBox` wrapper with `debounce={RESIZE_THROTTLE_MS}` (250 ms, Recharts makes it a trailing-only
  throttle, the first measure stays synchronous); `.chart-card__plot { overflow: hidden }` for the moment the chart
  still has its old width; the `localStorage` write moved from the state updater to the click handler. Animation,
  `prefers-reduced-motion` handling (global rule in `tokens.css`), the `ramz.sidebar.collapsed` key, nav and active
  state unchanged.
- **Result:** 5 chart re-renders (one per chart), 202 DOM mutations, 0–1 long frames (52–111 ms, after the motion),
  32–42 frames painted. Employee dashboard: 1 chart re-render per toggle, 42–43 frames, 17 ms longest frame after the
  first toggle. See results.md.
- **Risk:** a chart shows its old size, clipped, for up to 250 ms after any resize. A Recharts upgrade could change the
  meaning of `debounce` (test `charts.test.jsx` checks it is passed).
- **How to measure:** the toggle harness above on `/admin` with the five charts loaded.

### Medium

#### M1. The refunded-money total scans every payment and refund ever made (measured, not fixed)

- **Location:** `server/src/modules/statistics/statistics.repository.js`, `succeededRefundsIn()` used by
  `moneyTotals()` (twice per `/admin/statistics/overview`: current and previous period) and `trendBuckets()` (once per
  `/admin/statistics/trends`).
- **Root cause:** the first branch joins refund events of the period to `payments` by `ticket_id`; the second branch
  reads refunds of the period, but `refunds` has no index on `created_at`. With PostgreSQL's default
  `random_page_cost = 4` (also the production default: `deploy/compose.yml` sets only `shared_buffers`), the planner
  prefers hash joins over a **parallel sequential scan of all 267 000 payments**, twice, plus a sequential scan of
  all refunds. The cost grows with all history, not with the period.
- **Evidence:** `EXPLAIN (ANALYZE, BUFFERS)` of `moneyTotals` for 30 days, quiet database: 75–115 ms typical, up to
  230 ms (6 runs); the rest of the overview queries take 0.2–20 ms each. API medians in series: overview 206 ms,
  trends 120 ms, breakdowns 51 ms, employees 28 ms, availability 30 ms, notifications 56 ms.
- **Tried:** a partial index `refunds (created_at) WHERE status IN ('SUCCEEDED','MANUAL')` plus index-friendly joins
  (`LATERAL ... OFFSET 0`, refund id parsed to a number) brought it to 48–60 ms; the planner still hashed all 21 000
  refunds and all refund events. Not shipped: a 2× gain on a 5-minute poll does not justify changing the SQL that
  defines the money totals (ADR-047, ADR-059) in an audit branch, and an index must be proven by a plan that wins.
- **Impact:** today small (one admin, 5-minute refresh). At 10× history the overview would take about 1–2 s.
- **Proposed fix (later, own task):** rewrite `succeededRefundsIn` to start from the period's refunds and events and
  reach payments by primary key, add the partial index above, prove both with `EXPLAIN` on `ramz_perf`, keep the
  statistics integration tests green. Consider `random_page_cost = 1.1` on the VPS (SSD) as a separate ops decision,
  measured before and after.
- **Needs production monitoring:** response time of `/admin/statistics/overview` and `/trends` (they are in the access
  log as `responseTime`).

#### M2. The chart chunk was downloaded after the statistics answered (measured, fixed)

- **Location:** `client/src/components/charts/lazy.js`, `OverviewCharts.jsx`, `StaffHome.jsx`.
- **Root cause:** charts mount only when their data exists, so `import('./charts.jsx')` started after the API answers:
  chunk → API → chunk, in series.
- **Evidence:** `/admin` load timeline: chart chunk `1 082 → 1 095 ms`, after the six API calls (`617 → 791…1 311 ms`).
- **Fix:** `preloadCharts()` at module load of the two dashboard pages. Public pages never call it.
- **Result:** chart chunk at `281–465 ms`, before the API calls; API start unchanged relative to `/staff/me` (3 runs:
  308, 310, 339 ms gap). On localhost the chunk takes 6–20 ms, so the user-visible gain is small here; on a real
  network it removes one round trip plus 129 kB (gzip) from the critical path. Not measured on a throttled network.
- **Risk:** a page that imports `OverviewCharts` without drawing charts would download them.

#### M3. First dashboard load: the six statistics calls contend (measured, not fixed)

- **Evidence:** fired together from Node (7 rounds), the six calls finish in 327 ms (median wall time; overview 247,
  trends 326 ms). In the browser, warm: 169–692 ms per call. One cold load (first after a restart) took 862–1 357 ms
  per call. In series their sum is about 490 ms.
- **Suspected cause:** about 20 queries start at once (overview alone runs 8) against a pool of 10 connections
  (`server/src/database/prisma.js`, `max: 10`) and a 4-CPU database that also starts parallel workers for M1's scans.
  Pool wait time was not measured.
- **Proposed:** fix M1 first (it is most of the CPU), then measure pool wait before touching the pool size.
- **Needs production monitoring:** p95 of the six endpoints on the first load of the day.

### Low

#### L1. `usePolling`: a replaced loop could clear `fetching` or set an error on the new path (measured by test, fixed)

- **Location:** `client/src/hooks/usePolling.js`.
- **Root cause:** when the path changed (a new period), the old loop's `finally` ran `setFetching(false)` after the new
  loop had set it to `true`; a late 401/403 of the old loop wrote its error into the new state.
- **Evidence:** two new tests in `usePolling.test.js` fail on `main`'s hook and pass now.
- **Fix:** a `cancelled` flag set by the effect cleanup; only the live loop touches the state. Intervals, the
  single-flight rule, hidden-tab pause and 401/403 stop are unchanged.
- **Not done:** aborting the old request. The server does not cancel a query when the browser aborts, so it would only
  free a browser connection.

#### L2. `localStorage` write inside a React state updater (code reading, fixed)

- `DashboardShell.toggleCollapsed` wrote storage inside `setCollapsed(value => …)`. Updaters must be pure (StrictMode
  calls them twice in development). Moved to the click handler; a test checks exactly one write per click under
  `StrictMode` and that the page inside does not re-render.

#### L3. About 300 ms between "who am I" and the dashboard requests (measured gap, cause suspected, not fixed)

- **Evidence:** `/staff/me` ends at 175–343 ms, the dashboard calls start 308–339 ms later in every run, although every
  chunk has finished downloading about 240 ms before.
- **Suspected cause:** React 19 throttles revealing Suspense content after a fallback (about 300 ms), and `usePolling`
  starts in an effect, after that commit. Not proven (no React profiler trace).
- **Possible fix (not done):** start the requests before the page commits (a route loader). An architecture change for
  about 0.3 s once per visit: not worth it in an audit.

#### L4. Entering or leaving `/me` remounts the employee layout (measured, not fixed, by design)

- **Evidence:** `/staff/tickets → /me → /staff` sent `/staff/heartbeat` and `/me` again on each switch (all 200).
- **Cause:** `/me` is under `RoleLayout` (T7.5), a different route tree from `/staff`, so `StaffLayout` (and its
  heartbeat, ADR-032) unmounts and mounts again. Harmless: a heartbeat is idempotent and the extra request is one per
  navigation.
- **Not changed:** the heartbeat must stay owned by `StaffLayout` (ADR-032). A shared parent route for `/staff` and
  `/me` would avoid the remount; a routing change for its own task.

#### L5. Server takes about 12–16 s to start listening (single observation, not investigated)

- `livez` refused connections for about 12 s after `node server/src/server.js` on this laptop (one run with timing).
  Candidates: loading the generated Prisma client (`.ts` through Node's type stripping), `primePasswordHashing()`.
  Matters for rollbacks and container restarts; measure on the VPS before acting.

#### L6. The synthetic dataset does not model refunds like the app (measured, not fixed)

- `deploy/ci/realistic-dataset.sql` marks refunded payments `REFUNDED` and writes `refund_succeeded` events without
  `refundId`. The app never sets a payment to `REFUNDED` and always writes `refundId`. With the script as it is, the
  refund branch of M1 matches nothing and looks cheap (63 ms vs 178 ms after correcting the data). For this audit the
  scratch data was corrected by two `UPDATE`s. Fixing the script changes the restore drill's dataset; own task.

#### L7. Chart chunk size (measured, accepted)

- `charts-*.js` 458 kB (129 kB gzip), already lazy (ADR-045) and now preloaded only on dashboards. Replacing Recharts
  is not justified by any measured problem.

## Checked and fine (no change)

- **Route splitting:** every page except the home page is its own chunk (ADR-047). Entry `index-*.js` 249 kB (77.6 kB
  gzip), CSS 72 kB (13 kB gzip). The Moyasar form is its own chunk (251 kB, 123 kB gzip), loaded only on the pay page;
  untouched.
- **Polling:** `usePolling` never overlaps requests, waits in hidden tabs, stops on 401/403. No duplicate request on
  `/admin` or `/staff` (production build; React StrictMode double effects are development only). Intervals unchanged:
  statistics 5 min, live board 30 s on the overview and 15 s on `/admin/availability`, employee tickets 30 s,
  heartbeat 60 s.
- **Heartbeat:** sent once on entering the employee area, then every 60 s, from `StaffLayout` only (ADR-032).
- **Unbounded queries:** every `findMany` without `take` reads a small configuration table (categories, services,
  branches, employees) or one customer's own rows (privacy export); every raw list query has a `LIMIT`.
- **Statistics plans:** `ticketKpis` 20 ms, `statusDistribution` 10 ms, `openSnapshot` 4 ms (index-only scan),
  `operationalQueues` 0.2 ms, all index-backed (ADR-047 indexes).
- **Availability board:** three queries in parallel, 30 ms at the API.
- **Redis:** latency 0.29 ms average (max 1 ms, 79 samples); the measurement index held only sessions and rate-limit
  keys. Instance-wide command statistics include the server test suite running at the same time, so per-request
  Redis time is not attributed here.
- **Security:** no change to sessions, CSRF, rate limits, auth, webhook verification or validation. No caching was
  added (no shared cache of user, payment or ticket data).

## Could not be measured here

- Production latency, real network (3G/4G), real phones, the VPS's CPU and disk.
- Event-loop delay under load (no `monitorEventLoopDelay` instrumentation; the k6 load test of ADR-056 is the place).
- Connection-pool wait time (M3).
- Background jobs at steady state over hours.
