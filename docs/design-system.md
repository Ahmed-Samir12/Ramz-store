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

## Dashboards, new look (T8.8 part 1, ADR-057, 2026-12-10)

- **Sidebar** (`DashboardShell`): floating panel, 1.5 rem radius, inset 1 rem from the window, brand colour with one
  light vertical gradient (`#5a4bd3` → `--primary` → `--primary-hover`). Text white (inactive items 85% white,
  5.6:1); the active item is a white pill with primary text; focus ring white. Width 16.5 rem, collapsed 5.25 rem.
- **Collapse** (wide screens, ≥ 60 rem): round toggle on the sidebar's inner edge, `aria-expanded`, chevron that turns
  with the state. Collapsed: icons only, labels shown as a navy tooltip on hover and keyboard focus, badge replaced by
  a red dot (count still in `aria-label`). Stored in `localStorage` `ramz.sidebar.collapsed`; the mobile drawer's
  open state is never stored. The column width animates (220 ms); charts re-measure at most every 250 ms
  (`RESIZE_THROTTLE_MS`, ADR-063), so a toggle costs one render per chart. Use `ChartBox` for any new chart.
- **Drawer** (narrow screens): unchanged behaviour, plus the page behind does not scroll while it is open; it becomes
  visible at once on open (so focus can move in) and hides after the slide on close.
- **`DashboardHeader`**: one white card. `name` adds an avatar initial; `meta` is `[{ icon, text }]`, shown as small
  pills under a divider; actions (period, custom range, refresh) sit at the far end of the first row.
- **`StatCard`**: icon square tinted by `tone` (the number stays navy), change pill (▲/▼, green when better, red
  when worse; "عن الفترة السابقة" kept for screen readers), `variant="strip"` for compact one-row money figures.
  Admin: 4 cards + a strip of 3 money figures. Employee: 6 cards, three by two (`kpi-grid--six`).
- **Alerts** (`.ops-alert`): white rows, 3 px start edge in the severity colour, tinted icon square, severity word
  (عاجل / تنبيه / للعلم: never colour alone), the action as a lavender pill. A count badge beside the title.
- **Live availability**: white tiles with a coloured status dot; facts as grey pills.
- **Charts**: dashed grid lines; trend areas fade from 22% to 0 so overlapping series stay readable; active dot with a
  white ring.
- Radii: cards and panels 1.25 rem, sidebar and homepage bands 1.5 rem, small controls keep the tokens.

## Homepage sections (T8.8 part 1)

Order: hero, categories, "كيف يعمل الحجز؟", "من نحن", "ماذا يقول عملاؤنا؟", closing call to action, footer.

- **من نحن** (`.about`): lavender band; the owner's paragraph on one side, three white points with a primary icon
  square on the other (stacked on phones).
- **Reviews** (`components/home/Testimonials.jsx`, data `lib/testimonials.js`, empty and frozen): empty state with a
  quote icon in a dashed card. With real entries: cards with a quote mark, optional stars (text "التقييم n من 5" for
  screen readers), the quote, name and service.
- **Call to action** (`.home-cta`): primary band (not navy: the footer right below is navy), white button "اختر
  خدمتك" to the categories and an outlined "تتبع طلبك". New button variants `.btn--light`, `.btn--outline-light`
  for dark backgrounds.

## Reviews (ADR-058)

- **Form** `/review` (`ReviewPage`): code and phone side by side on wide screens; rating as five radio buttons styled
  as stars (lower values first in the DOM, so they sit on the right in RTL; the chosen star and those before it turn
  `--warning`; the word under them names the rating); textarea with a live character count; the shown name; consent
  checkbox. Success: a centred card with a check icon saying the review waits for approval.
- **Homepage**: the section head carries a ghost button "شاركنا رأيك"; cards show approved reviews only. On the dev
  server with no approved reviews, invented samples appear under a dashed amber banner ("معاينة التطوير").
- **Admin** `/admin/reviews`: segmented tabs (waiting / published / hidden), one card per review with stars, the
  words, service, ticket code and date, and the actions نشر / حجب.

## Public header, phone menu and homepage look (T8.8)

- **Header links:** الرئيسية, من نحن (`/#about`), آراء العملاء (`/#reviews`), تتبع طلبك. The section links are plain links, so
  only الرئيسية is marked current. The footer adds شاركنا رأيك (`/review`).
- **Phones and tablets (below 64 rem, where the full header would wrap to two rows):** one-row header: a smaller logo (13 px text, 34 px mark) and a ☰ button. The button opens a
  purple side panel from the right, like the staff sidebar: links, شاركنا رأيك, and احجز الآن at the bottom. Escape,
  the backdrop, the close button or following a link closes it; focus goes in and back; the page behind does not
  scroll. It is drawn in `<body>` so it covers the chat button.
- **احجز الآن is hidden while booking or paying** (`/s/:slug/book`, `/pay/:code`, `/pay/:code/return`), in the header
  and the phone menu: it would only pull the customer out of the flow. It stays on the service page.
- **Hero picture** floats 12 px up and down every 6 s; still for people who ask for less motion. Phones show it too,
  smaller, under the text.
- **Sections** are separated by a fading line with a small purple diamond, and each section title has a short accent
  bar under it.
- **Background (homepage only):** two soft purple and blue glows and a faint dot grid, drawn in CSS. No photo: a
  photo needs one we own or have a licence for; add it later if the company has one.
- Jumps to a section keep a 5 rem gap for the sticky header (one value now that the phone header is one row), and
  wait until the services and reviews have loaded so the target does not move after the scroll.

## Icons, link previews, print, keyboard, contrast (T8.8 part 2, ADR-060)

- **Icons:** `client/public/favicon.svg` is the source (book mark, white on `--primary`, 64 px box, radius 14). The
  PNGs (192, 512, maskable 512 with the mark at 75 % so it survives round masks, apple-touch 180) were drawn from it
  with the Playwright Chromium: set the SVG as an `<img>` at the target size and take a screenshot. Redraw them all
  if the logo changes. `manifest.webmanifest` colours: background `--bg`, theme `--primary`.
- **Page descriptions:** `usePageTitle(title, description)`; keep descriptions plain Arabic, one sentence, under 160
  characters. Pages without one fall back to the description in `index.html`.
- **Print:** `styles/print.css` (imported last). Add the class of any new site-wide chrome (bars, floating buttons) to
  its hidden list.
- **Keyboard:** any panel that covers the page (menu, drawer, dialog) keeps Tab inside with `keepTabInside()` from
  `lib/focusTrap.js`, closes on Escape, and returns focus to the button that opened it.
- **Contrast (checked 2026-12-10, 25 pairs):** all text pairs pass 4.5:1 (lowest: `--muted` on `--lavender` 4.79,
  `--success-ink` on `--success-soft` 4.74). Stars use `--star` (3.63:1 on white) and `--star-empty`.
  `--warning` (2.07:1) and `--success` (2.36:1) are too light to carry meaning alone: use them only for borders,
  dots or icons that sit next to text saying the same thing.
- **Motion:** every animation must stop under `prefers-reduced-motion`; the global rule in `tokens.css` stops endless
  ones (iteration count 1), so new animations need nothing extra unless they are driven by JavaScript.

## Attendance board and report filters (ADR-062, 2026-12-11)

- **Status colours on the admin board** (one colour per status on cards, counters and pills; text always the `-ink`
  colour): متاح success, مشغول info blue (`--tone-blue-*`), مكتمل السعة warning, غير متاح neutral (`--bg` /
  `--muted`), غير متصل danger. Source: `BOARD_STATUSES` in `lib/availability.js`.
- **`.status-pill`**: pill with a 0.5 rem dot before the word, `--text-sm` bold,
  `status-pill--{success|info|warning|neutral|danger}`. The older `.presence` badge stays for staff pages.
- **`.live-dot`**: green pill with a dot and a soft ring ("مباشر"); `--stale` turns it amber. No pulsing animation (it
  would run all day). Not an ARIA live region.
- **`.branch-board`**: one white panel per branch (1.25 rem radius, `--shadow-sm`); the panels are the divider.
  `.branch-stat` counters: number in a tinted square plus a muted label; a zero fades to `--bg` / `--muted`.
  `.branch-board__empty`: one dashed line with an icon instead of an empty block.
- **`.workload`**: "1 / 3 طلبات" over a 0.375 rem bar (primary, warning when full), at most 9 rem wide; the bar is
  decoration (`aria-hidden`).
- **`.attendance-kpis`**: six compact `StatCard`s in 2 / 3 / 6 columns (phones / ≥ 48 rem / ≥ 96 rem).
- **Phone tables** (`.attendance-table` under 40 rem): each row a card, the column name before each value via
  `data-label`.
- **`SelectField`** (`.select-field`): native `<select>` with `appearance: none`, calendar icon at the start, chevron
  at the end, 2.625 rem high, `--radius-md`, `--line-strong` border, primary border on hover, the shared 3 px primary
  focus outline, small muted label above. Use it for any dashboard dropdown filter.
- **`DateRangeFields`** (`.date-range`): من تاريخ / إلى تاريخ native date inputs (same height and border as the
  select) and a small primary "تطبيق" button; the error spans the full row; invalid inputs get a danger border. The
  applied range is repeated in Arabic in the header pill, because native inputs show the browser's own date format.
- **`.filter-bar`**: filters aligned on their bottom edge, `--space-3` gaps; stacked full width on phones.
- **Account page**: on ≥ 64 rem, profile and account facts stacked on the start side, the password card beside both.
