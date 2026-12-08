# ADR-045: Recharts for charts, and a dashboard shell outside the public layout

- **Status:** Accepted, 2026-12-08. You chose Recharts over hand-written SVG charts. Branch `feat/m7-statistics`.
- **Related:** ADR-018 (React client), ADR-026 (design tokens and plain CSS), ADR-032 (presence), ADR-036 (employee
  tickets). Plan: [m7-statistics-plan.md](../plans/m7-statistics-plan.md).

## Context

M7 needs trend, status, money, category and branch charts on `/admin`, and a completed-per-day chart on `/staff`.
`docs/design-system.md` listed "dashboard sidebar layout, charts" as not built. Until now, admin and staff pages
rendered inside the public `Layout` (site header and footer) with a top nav.

Constraints:

- A strict CSP: `style-src 'self'`, no `unsafe-inline`, no inline `<style>`.
- RTL Arabic.
- Plain CSS with tokens (ADR-026), no CSS framework.
- The public booking bundle must not grow because of admin-only charts.

## Options

| Option                | Pros                                                         | Cons                                                                            |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Hand-written SVG      | No dependency, full control, tiny                            | Tooltips, axes, scales and accessibility to write and test ourselves; slower    |
| **Recharts (chosen)** | Mature React API, SVG output, tooltips and responsive sizing | ~129 kB gzipped; a new dependency to keep updated; RTL needs manual axis tweaks |
| Chart.js / ECharts    | Very capable                                                 | Canvas: no DOM text for tests or screen readers; larger; imperative API         |

## Decision

1. **Recharts 3.11.3** (with `react-is` 19.3.1, which it needs for React 19), exact versions as in the rest of the repo.
2. **Lazy chunk.** Chart components live in `client/src/components/charts/` and are imported only through
   `React.lazy` (`charts/lazy.js`). Vite emits them as `charts-*.js` (about 457 kB, 129 kB gzipped), downloaded only
   when a dashboard renders a chart. The public pages never load it.
3. **Colours from tokens.** Charts read CSS variables at runtime (`useTokens()`), so the palette stays in
   `tokens.css`. No hex value is hard-coded in a chart.
4. **RTL.** The x-axis is reversed and the y-axis sits on the right. Bars start at zero; axes are never truncated.
   The SVG surface itself is `direction: ltr`: Recharts computes `text-anchor` for a left-to-right page, and under
   the inherited `rtl` the category labels were drawn over the bars (found in the browser, not by any test).
5. **Accessibility.** Every `ChartCard` has a one-sentence text summary and a "show as table" `<details>` with the
   same numbers. An empty period shows a message, not a flat line.
6. **CSP.** Recharts sets sizes through React `style` props. React applies these through the CSSOM
   (`element.style`), which `style-src 'self'` allows. Only `style="..."` attributes in HTML and `<style>` elements
   are blocked. **Verified on 2026-12-08** in a production build served by the server, with the real CSP header,
   in a Chromium-based browser: every chart rendered and the console showed no CSP violation. Firefox and Safari
   were not checked.
7. **Dashboard shell.** `components/dashboard/DashboardShell.jsx` has:
   - a persistent sidebar (right side, sticky, CSS grid) on wide screens;
   - on narrow screens, a drawer behind a menu button (`aria-expanded`, Escape closes it and returns focus, it also
     closes on route change);
   - a skip link to `#dash-main`.

   `AdminLayout` and `StaffLayout` use it. The dashboards moved **out of the public `Layout`**. One `StaffArea`
   (`AuthProvider`) still wraps login, change-password, `/staff`, `/admin` and `/me`, so authentication is unchanged.

8. **Presence ownership unchanged.** `StaffLayout` still owns `usePresence` (the heartbeat). `/me` for an employee
   renders inside `StaffLayout` through `RoleLayout`, so the heartbeat keeps running on every employee page. A test
   proves moving between employee pages does not start a second heartbeat.

## Consequences

- Good: real charts quickly, with tooltips and responsive sizing; tests can read the text summaries and tables; the
  booking bundle is unchanged.
- Bad: a sizeable dependency with its own update cadence and advisories (Dependabot and `npm audit` cover it).
- Risk: a future Recharts version could inject a `<style>` element and break under the CSP. The browser check above
  is the guard; it must be repeated when Recharts is upgraded.
- Risk: the admin bundle is larger, which matters on slow office connections. It is cached after the first load.
- If charts ever need to work without JavaScript, or the dependency becomes a problem, the hand-written SVG option
  stays possible: the chart components are a thin layer behind four props-only wrappers (`TrendChart`,
  `GroupedBarChart`, `HorizontalBarChart`, `DonutChart`).
