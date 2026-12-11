# ADR-062: Attendance board redesign, styled report filters, custom range for the notifications report

Date: 2026-12-11. Status: Accepted.

## Context

- `/admin/availability` (حضور الموظفين, ADR-032) showed each branch's counts as one long sentence
  ("بانتظار موظف: 2 · متاح: 1 · …"), a plain table, a large empty block for a branch without employees, and no
  last-update time. It did not look like a live monitoring screen.
- `/admin/notifications` (إبلاغ العملاء, T5.3) used an unstyled browser `<select>` for the period, unlike every other
  dashboard filter. The owner asked for a "فترة مخصصة" (from/to dates) option.
- `GET /admin/reports/notifications` only accepted `?days=1..90`. A from/to range did not exist, so it could not be
  "preserved"; it had to be added. Asked the owner (2026-12-11): add `from`/`to` to the API (chosen) or offer a custom
  number of days or no custom option.
- `/me`: the account facts card sat under the profile card in the second row, leaving a gap beside the taller
  password card.

## Decision

### Attendance board (presentation only)

- `DashboardHeader` with title, subtitle, a "مباشر" dot (turns amber "البيانات قديمة" when a refresh failed), "آخر
  تحديث" and a refresh button. The dot is **not** an ARIA live region: it would speak every 15 seconds; a failed
  refresh is already announced by the error alert.
- Six `StatCard`s (total, متاح, مشغول, مكتمل السعة, غير متاح, غير متصل), summed from the server's per-branch counts.
  "غير متاح" (`away`: connected, on a break) and "غير متصل" (`offline`: no heartbeat) are separate cards with
  different colours and hints. 2×3 on phones, 3×2 on tablets and laptops, 6 in a row only at ≥ 96 rem (never 5 + 1).
- One white panel per branch: name with an icon, the existing 15-minute warning, compact counters (total, five
  statuses, بانتظار الإسناد; zeros fade), then the table. An empty branch is one dashed line, not a block.
- Table columns: الموظف (initial + name), حالة الحضور (pill with a dot), الطلبات المفتوحة ("1 / 3 طلبات" plus a thin
  bar, orange when full), الحد الأقصى للسعة, آخر ظهور. The bar is `aria-hidden`; the text carries the numbers. On
  phones (< 40 rem) each row becomes a small card with the column name before each value (`data-label`).
- One colour per status everywhere on the board: success / info (blue) / warning / neutral / danger, the same names
  as the KPI tones. `BOARD_STATUSES` in `lib/availability.js` holds labels, hints, accents and icons. Staff pages keep
  `PRESENCE_STATUS` ("في استراحة" is the employee's own wording).
- Polling is unchanged: one `usePolling('/admin/availability', 15 000)`. The hook now also returns `updatedAt` (set
  only on a successful answer) and `fetching`; both are additive, existing callers are unaffected. The refresh button
  is disabled while a request is in flight. Data stays on screen during refreshes (no skeleton after the first load).
- No status, count or capacity is computed in the client beyond adding up the server's counts.

### Notifications report filter

- A styled **native** `<select>` (`SelectField`): calendar icon, chevron, same height, radius and focus ring as the
  other dashboard filters. Native rather than a custom listbox: keyboard, screen readers and the phone's own picker
  work with no extra code, and there is no dependency. Only the closed control is styled; the open list is drawn by
  the browser.
- "فترة مخصصة" shows two native date inputs (من تاريخ / إلى تاريخ) and "تطبيق" inline (`DateRangeFields`). Choosing
  "فترة مخصصة" alone sends nothing; the figures always match the period in the header pill, which shows the range as
  Arabic dates ("من 20 نوفمبر 2026 إلى 10 ديسمبر 2026"). Checked in the browser before any request: both dates, end
  not before start, not in the future, at most 90 days (`validateRange` got an optional `maxDays`).
- The four statistics became `StatCard`s, so the page matches the other dashboards. The outstanding list, contact
  view, WhatsApp link and "تم إبلاغ العميل" confirmation are unchanged.

### API: `GET /admin/reports/notifications?from=YYYY-MM-DD&to=YYYY-MM-DD`

- Additive. `?days=` (default 30, 1..90) behaves exactly as before. `from`/`to` are Riyadh calendar days, `to`
  inclusive, the same rules as the statistics custom range (ADR-047) but capped at 90 days (`REPORT_MAX_DAYS`).
- Zod refuses: `days` together with `from`/`to`, only one of `from`/`to`, `from > to`, non-dates (`2026-02-30`).
  The service refuses `to` after today and ranges over 90 days, **against the database clock** (`customWindow`).
- The window filters only the delay statistics (as `days` always did). The outstanding list is every completed,
  un-notified ticket, whatever its age (unchanged).
- Response adds `range: { from, to }` for a custom range, `null` for `?days=`. `windowDays` is the range length.
- The repository builds the WHERE condition from fixed `sql` fragments with bound parameters; nothing from the request
  becomes SQL text. `REPORT_TIMEZONE` is repeated in `notification.policy.js` so `tickets` does not import
  `statistics`.

### Account page

- On wide screens (≥ 64 rem) the grid has named areas: profile and account facts stacked on the start side, the
  password card beside both, spanning the two rows (`grid-template-rows: auto 1fr`, so extra height goes under the
  facts, not between the cards). DOM order (profile, password, facts) and the phone layout are unchanged.

## Consequences

- Good: an admin sees availability and workload per branch at a glance; status is never colour alone (pill text,
  KPI label); every filter on every dashboard now looks like one family; the report can look at any past 90-day
  window; no new dependency.
- Bad: native date inputs show the date in the browser's own format (for example `mm/dd/yyyy` in an English
  Chrome); the applied range is repeated in Arabic in the header to compensate. The open `<select>` list cannot be
  fully styled. On phones the table uses `display: block`, which in some browsers (Safari) drops table semantics for
  screen readers; the column name is still read before each value.
- Risk: the board labels for `away`/`offline` differ from the staff-side wording on purpose. If more pages adopt the
  board, keep `BOARD_STATUSES` as the single source.
- Tests: `AvailabilityPage.test.jsx` (statuses, workload text, totals summed from server counts, per-branch counters,
  compact empty state, one request on load), `NotificationsPage.test.jsx` (custom range not sent until applied, end
  before start refused, over 90 days refused, from/to sent), `statistics.test.js` (`maxDays`),
  `notification-report.schemas.test.js` (query rules), `notifications.int.test.js` (range filters the statistics and
  is echoed, future/too long/reversed refused, mixed or partial parameters refused) against real Postgres.
