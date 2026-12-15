# ADR-063: Throttled chart resizing, early chart download, and a measured performance baseline

Date: 2026-12-11. Status: Accepted.

## Context

- The owner reported that collapsing or expanding the dashboard sidebar on `/admin` felt slow.
- The sidebar (ADR-057, T8.8) animates the grid column width (`grid-template-columns`, 220 ms). The page column
  changes width on every frame of that animation.
- Every dashboard chart sits in Recharts' `ResponsiveContainer` (ADR-045). Its default `debounce` is 0: it re-measures
  and re-renders the whole chart on every `ResizeObserver` callback.
- Measured in a real browser against the built client and 300 000 synthetic tickets (method in
  `docs/performance/audit.md`): one toggle re-rendered the five overview charts 20 to 26 times (4 to 5 times each),
  produced 2 or 3 long animation frames of 60 to 133 ms (mostly script time from React's scheduler, almost no layout),
  and painted 23 to 29 frames in 700 ms instead of about 42.
- Separately, the Recharts chunk (the largest chunk: 458 kB, 129 kB gzip) was only requested after the statistics
  answers arrived (the charts mount once their data exists): about 1 080 ms after navigating to `/admin`, in series
  with the API calls.

## Decision

1. **Every chart re-measures at most once per 250 ms** (`RESIZE_THROTTLE_MS` in
   `client/src/components/charts/charts.jsx`, through one `ChartBox` wrapper used by all four chart types). Recharts
   turns `debounce` into a trailing-only throttle and still measures synchronously on mount, so the first paint is
   unchanged. 250 ms is longer than the 220 ms sidebar transition: one toggle costs one render per chart, after the
   motion ends.
2. **The chart plot clips** (`.chart-card__plot { overflow: hidden }`). For up to 250 ms after the card narrows, the
   chart still has its old width; it is clipped instead of overlapping the next card. Recharts keeps its tooltip inside
   the chart box, so nothing that should show is cut.
3. **The sidebar animation is kept** (220 ms, `prefers-reduced-motion` already makes it instant through the global rule
   in `tokens.css`). With the charts throttled, the remaining per-frame cost is layout only.
4. **The collapse toggle writes `localStorage` in the click handler**, not inside the state updater (updaters must be
   pure; React may call them twice). The key `ramz.sidebar.collapsed` and its values are unchanged.
5. **Dashboard pages start the chart download when their own module loads** (`preloadCharts()` in
   `components/charts/lazy.js`, called by `OverviewCharts.jsx` and `StaffHome.jsx`). Public pages never call it, so
   visitors still never download Recharts.
6. **`usePolling` ignores a replaced loop.** When the path changes (a new period), the old loop's late answer can no
   longer clear `fetching` or set an error on the new path. Intervals are unchanged.

## Alternatives considered

- **Remove the sidebar animation** (instant column change). Simplest and cheapest per frame, but the owner chose the
  animated design in T8.8 and the measured cost was the charts, not the layout. Kept as the fallback if a heavier page
  ever janks again.
- **Animate with `transform` only** (sidebar slides, page column jumps once). Compositor-only, but the page content
  would jump while the sidebar still moves, and the collapsed rail needs a real width change for the grid anyway.
  More CSS for a gain the measurements do not need.
- **Pause chart resizing during the transition** (a context flag set on `transitionstart`/`transitionend`). Exact, but
  couples the shell to the charts and breaks when the transition is skipped (reduced motion, a hidden tab). The
  throttle needs no coupling and also calms window resizes.
- **`memo` the page or the charts.** The page already does not re-render on toggle (the layouts pass it as one element;
  a test now guards this). The re-renders came from inside `ResponsiveContainer`, which `memo` cannot stop.

## Consequences

- Good: per toggle on `/admin`, chart re-renders 20–26 → 5, DOM mutations in the page ~1 000 → 202, long frames 2–3 →
  0–1, frames painted 23–29 → 32–42 of about 42 (numbers in `docs/performance/results.md`).
- Good: the chart chunk is requested at about 280–465 ms instead of about 1 080 ms after navigating to `/admin`; the API
  calls start at the same time as before (the chunk downloads during a gap that already existed).
- Bad: after any resize (sidebar, window, rotating a tablet) a chart shows its old size, clipped, for up to 250 ms.
- Bad: the one remaining chart render after the motion still costs one long frame (about 50–100 ms for five charts on
  the test machine). Acceptable: it happens after the animation, not during it.
- Risk: a Recharts upgrade could change what `debounce` means (it is a throttle today). The test
  `charts.test.jsx` checks that every chart passes it; re-measure the toggle after a Recharts major upgrade.
- Risk: `preloadCharts()` runs at module load. A future page that imports `OverviewCharts` without showing charts
  would download them anyway. Call it only from modules that always draw a chart.

## How to measure again

`docs/performance/audit.md`, "Method": the toggle harness (frames, long animation frames, chart re-renders, DOM
mutations), the resource-timing check of the chart chunk, and the API timing scripts against a throw-away database.
