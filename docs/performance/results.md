# Performance results (2026-12-11)

Measured metrics only, on the setup described in [audit.md](audit.md) ("Method and environment"): developer laptop,
built client served by the server, throw-away database with 300 000 synthetic tickets, built-in Chromium pane at
1440 × 900. "Before" is `main` at `9979ca1`; "after" is branch `perf/system-audit`. Ranges are min–max over the runs
stated. Decision record: ADR-063.

## Sidebar collapse/expand on `/admin` (5 charts on screen)

Per toggle, measured for 700 ms after the click. Before: 4 toggles. After: 12 toggles (4 + 8).

| Metric                                       | Before            | After                         |
| -------------------------------------------- | ----------------- | ----------------------------- |
| Chart re-renders (all 5 charts together)     | 20–26             | 5 in every toggle             |
| DOM mutations inside the page                | 822–1 060         | 202 (238 once, during a poll) |
| Long animation frames (> 50 ms)              | 2–3               | 0–1 (in 6 of 12: none)        |
| Duration of those long frames                | 59–133 ms         | 52–111 ms                     |
| Frames painted in 700 ms (about 42 possible) | 23–29             | 32–42                         |
| Longest frame                                | 117–133 ms        | 33 ms in 10 of 12; 50–83 ms   |
| Script time inside each long frame           | 45–107 ms         | not re-split                  |
| Click handler time                           | 0.1–0.6 ms        | 0.3–0.8 ms                    |
| `ramz.sidebar.collapsed` written per click   | once (in updater) | once (in click handler)       |

Charts fit their cards after the toggle (SVG width = plot width for all five: 577/577 and 360/360 px collapsed).

## Sidebar collapse/expand on `/staff` (1 chart)

After only (not measured before): 4 toggles, 1 chart re-render each, 35–43 frames, longest frame 17 ms in 3 of 4
toggles (133 ms on the first one).

## `/admin` load timeline (warm, ms after navigation)

| Metric                                      | Before        | After (4 runs)                             |
| ------------------------------------------- | ------------- | ------------------------------------------ |
| Chart chunk requested → received            | 1 082 → 1 095 | 465 → 485, 353 → 359, 422 → 426, 281 → 288 |
| Gap `/staff/me` end → dashboard calls start | 309           | 308, 310, 339                              |
| First contentful paint                      | 164–232       | not re-measured                            |

## API (server unchanged: same numbers apply before and after)

Median of 7 calls in series, logged in as the fake admin, 30-day period.

| Endpoint                                  | Median | Min | Max |
| ----------------------------------------- | ------ | --- | --- |
| `GET /admin/statistics/overview`          | 206 ms | 185 | 623 |
| `GET /admin/statistics/trends` (day)      | 120 ms | 96  | 347 |
| `GET /admin/statistics/breakdowns`        | 51 ms  | 45  | 95  |
| `GET /admin/statistics/employees`         | 28 ms  | 26  | 85  |
| `GET /admin/availability`                 | 30 ms  | 28  | 131 |
| `GET /admin/reports/notifications?days=7` | 56 ms  | 39  | 274 |
| `GET /admin/refunds`                      | 73 ms  | 44  | 242 |
| `GET /admin/employees`                    | 17 ms  | 16  | 40  |
| `GET /staff/me`                           | 12 ms  | 11  | 77  |

These were taken before the scratch refunds were corrected to the app's model (audit L6), so the overview and trends
numbers understate M1. The six dashboard calls fired together (7 rounds, after the correction): wall time median
327 ms (298–490).

## Query plans (`EXPLAIN ANALYZE`, 30 days, quiet database)

| Query (statistics.repository.js)                                       | Execution time                           |
| ---------------------------------------------------------------------- | ---------------------------------------- |
| `ticketKpis`                                                           | 20 ms                                    |
| `statusDistribution`                                                   | 10 ms                                    |
| `openSnapshot`                                                         | 4 ms                                     |
| `operationalQueues`                                                    | 0.2 ms                                   |
| `moneyTotals` (data as shipped)                                        | 63 ms                                    |
| `moneyTotals` (refunds corrected)                                      | 75–115 ms typical, 230 ms worst (6 runs) |
| `moneyTotals` refund part, trial rewrite + partial index (not shipped) | 48–60 ms                                 |

## Bundle (`npm run build`, gzip)

| Chunk                    | Before             | After              |
| ------------------------ | ------------------ | ------------------ |
| Entry `index-*.js`       | 248.87 kB / 77.56  | 248.87 kB / 77.55  |
| `charts-*.js`            | 457.73 kB / 129.22 | 457.83 kB / 129.29 |
| `AdminOverviewPage-*.js` | 21.23 kB / 6.67    | 21.24 kB / 6.67    |
| `moyasar.umd-*.js`       | 250.67 kB / 122.64 | unchanged          |
| CSS `index-*.css`        | 72.20 kB / 13.01   | 72.22 kB / 13.01   |

## Checks

| Check                                                 | Result      |
| ----------------------------------------------------- | ----------- |
| `npm run lint`                                        | pass        |
| `npx prettier --check .`                              | pass        |
| Client tests                                          | 395 / 395   |
| Server tests (incl. integration on local `ramz_test`) | 1487 / 1487 |
| `npm run typecheck -w server`                         | pass        |
| `npm run build`                                       | pass        |
