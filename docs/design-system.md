# Design system

Source of truth: `client/src/styles/tokens.css`. Decision record: ADR-026.

## Colour tokens

| Token                                | Value                     | Use                                |
| ------------------------------------ | ------------------------- | ---------------------------------- |
| `--primary` / `--primary-hover`      | #5141c8 / #4334b0         | buttons, links, active nav         |
| `--indigo`                           | #7165ed                   | accents                            |
| `--navy`                             | #171b55                   | headings, footer                   |
| `--lavender`                         | #f0efff                   | hover and active backgrounds       |
| `--bg` / `--surface`                 | #f7f7ff / #ffffff         | page / cards                       |
| `--ink` / `--muted`                  | #171b55 / #65678a         | text                               |
| `--line` / `--line-strong`           | #e8e7f5 / #8f91b0         | decorative borders / input borders |
| `--success`, `--warning`, `--danger` | #20bf8f, #f4a340, #e45b70 | fills only                         |
| `--*-soft`, `--*-ink`                | per status                | badge background / readable text   |

Rule: status colours are never used as text on white. Use the `-ink` token.

## Shape and type

Radii `--radius-sm` to `--radius-xl` (12-18px for cards), `--radius-pill`. Spacing `--space-1` to `--space-8`. Shadows `--shadow-sm`, `--shadow-md`. Font Tajawal. `prefers-reduced-motion` disables transitions.

## Components (Phase 1)

- `Layout` (skip link, sticky header, navy footer), `LogoMark`, `Breadcrumbs`, `Icon` (adds `book`).
- CSS classes: `.btn`, `.btn--ghost`, `.btn--small`, `.card`, `.card--link`, `.badge`, `.alert`, `.table-wrap`, `.crumbs`.

## Category tones

- (--tone-purple|blue|mint|peach-bg -ink)

## Not built yet (needs backend or later phases)

Toasts, modals and dialogs (build when a screen needs them).

## Dashboards (M7, ADR-045, built 2026-12-08)

- `DashboardShell`: sidebar on the right (sticky, CSS grid) on wide screens; a drawer with a menu button on narrow
  screens (`aria-expanded`, Escape, closes on navigation). Used by `AdminLayout` and `StaffLayout`; dashboards no
  longer render inside the public `Layout`.
- `DashboardHeader`, `StatCard` (value, hint, delta against the previous period), `ChartCard` (title, text summary,
  "show as table", empty state), `PeriodSelect` (`aria-pressed` buttons), `EmptyState`, `ErrorState` (stale data
  notice), `Skeleton`.
- Charts (`components/charts/`, Recharts, lazy chunk): `TrendChart`, `GroupedBarChart`, `HorizontalBarChart`,
  `DonutChart`. Colours come from the tokens at runtime; x-axis reversed and y-axis on the right for RTL; bars from 0.
- Styles: `styles/dashboard.css`, `styles/account.css`. Tokens and logical properties only.
- `Loader` (ADR-047): three bouncing dots and a text label, `role="status"`; `page` variant fills the content area.
  Used by `Suspense` around every lazy page, by `QueryBoundary` and the route guards. `index.html` has a CSS-only
  boot loader with the company name until React mounts. Both stop moving under `prefers-reduced-motion`.
- `CustomRange` (ADR-047): "فترة مخصصة" toggle (`aria-pressed`, `aria-expanded`) opening a from/to date form with
  Arabic errors. Confirmation styles: `.confirm` (asks before a risky action), `.btn--danger`, `.temp-password`.
