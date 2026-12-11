# ADR-061: Structured branch hours (per weekday, Riyadh time) shown in Arabic 12-hour time

Date: 2026-12-11. Status: Accepted (expand step done; contract step pending, see "Follow-up").

## Context

- Branch hours were one free-text column, `branches.working_hours`, typed by the admin and shown as-is. The seed
  text was `08:00–12:00, 16:00–23:30 (Asia/Riyadh)`, so customers saw a 24-hour clock and an English timezone name
  on an Arabic page, in the booking branch picker and in the chat assistant's answers.
- The admin form was one text box ("مثل: السبت إلى الخميس، 9 ص - 9 م"). Nothing checked the text, the server could
  not reason about it, and every admin wrote it differently. The local database already holds
  `السبت الي الاثنين10 ص - 12م`, which no program can read reliably.
- The owner wants a demo where customers see normal Arabic times and admins pick hours per weekday.
- Release rule (ADR-050): migrations are expand/contract. During a blue/green switch, and after a rollback, the
  previous release reads and writes the same database.

Where hours appear (checked with a search of the code): the booking page branch picker, the chat assistant
(`branches`, `hours`, `contact` answers, Arabic and English), the admin branches table and form. The homepage and the
emails do not show hours (emails show only the branch name). Print styles cover the booking page.

## Decision

### 1. Storage: `branches.weekly_hours JSONB`, Riyadh wall-clock time

`{"sat":[{"open":"08:00","close":"12:00"},{"open":"16:00","close":"23:30"}], "sun":[...], ..., "fri":[]}`

- All seven keys, Saudi week order (Saturday first). Empty array = closed that day.
- 0 to 2 periods a day (morning and evening shift, the pattern the seed text already had), sorted, with a gap
  between them (touching periods must be entered as one).
- `"HH:MM"`, 24-hour, Latin digits, Riyadh local time. Saudi Arabia has no daylight saving, so a wall-clock time
  never shifts and no UTC conversion is needed or wanted.
- Rules live in `server/src/shared/branch-hours.js` (zod `weeklyHoursSchema`), used by the admin create/update
  routes. A database CHECK (`branches_weekly_hours_shape`) is a backstop for the shape only (keys, arrays, at most 2).

Alternatives considered:

| Option                                                | For                                                   | Against                                                                                                                                        |
| ----------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **JSONB column (chosen)**                             | One read with the branch; one validator; easy to show | The database cannot check times or order (only the shape); querying "who is open now" needs JSON functions                                     |
| A `branch_hours` table (branch, weekday, open, close) | Real `time` columns and CHECKs in SQL                 | A join on every branch read, a delete-and-insert on every save, and seven rows to keep in step; nothing in the app queries hours by time today |
| Keep free text, only format it                        | No migration                                          | Cannot be formatted: the text has no structure (see the local example above)                                                                   |
| `time` columns (`open_sat`, `close_sat`, ...)         | Typed                                                 | 28 columns for two periods; adding a third period later is another migration                                                                   |

If "open now" or booking slots ever need hours in SQL, move to a table then: the JSON converts mechanically.

### 2. Hours past midnight

A period closes on the same day it opens. The latest closing time is midnight, stored as `"24:00"` (allowed only as a
closing time) and shown as `12:00 ص`. A branch open Thursday 4 PM to 1 AM is entered as Thursday 4:00 م – 12:00 ص
and Friday 12:00 ص – 1:00 ص.

- For: no wrap-around arithmetic anywhere; "close after open" is one comparison; each day reads on its own.
- Against: an after-midnight shift shows on two days, and the customer sees Friday "12:00 ص – 1:00 ص". Riyadh
  service offices that close after midnight are rare; revisit (allow `close < open` meaning next day) if the owner
  has such a branch.

### 3. Display: Arabic 12-hour, Latin digits, no timezone label

`9:00 ص – 5:00 م`, days grouped: `السبت – الخميس: 8:00 ص – 12:00 م، 4:00 م – 11:30 م` / `الجمعة: مغلق`, and `يوميًا`
when the whole week is the same.

- **Latin digits (9:00), not Arabic-Indic (٩:٠٠):** the rest of the site already uses Latin digits for prices and
  dates (`ar-SA-u-nu-latn` in `client/src/lib/format.js`), so one page never mixes two digit styles. Switching the
  whole site is one decision for the owner (it is already noted in `format.js`), not something to do for hours alone.
- **No "(Asia/Riyadh)":** every customer is in Saudi Arabia, and all other times on the site are Riyadh time without a
  label. The admin form says "بتوقيت الرياض" once, because admins type the times.
- **Formatted once, on the server** (`summarizeWeeklyHours`, `branchHoursText`). The public API and the admin API
  send `hours: [{ days, times }]`; the client only renders it (`BranchHours.jsx`). The chat assistant uses the same
  functions, in English for English questions (`Sat – Thu: 9:00 AM – 5:00 PM`). One formatter, so the booking page
  and the chat can never disagree. Against: the admin form has no live preview of the customer text (it shows the
  table after saving).

### 4. Admin editor

One row per weekday: an open/closed switch (`role="switch"`), then opening and closing pickers made of three
`<select>`s (hour 1–12, minute in 5-minute steps plus the saved minute if it is not one of them, ص/م), an optional
second period, and "نسخ أوقات السبت لكل الأيام". Not `<input type="time">`: its display follows the operating
system's locale, so it shows 24-hour on many machines whatever the page language. Closing "12:00 ص" means midnight
(`24:00`). The editor shows Arabic messages at once for close-before-open and overlapping periods; the server's own
refusal (path `weeklyHours.thu.0.close`) appears next to the right day. The browser checks are a convenience; the
server decides.

### 5. Migration: expand only (ADR-050)

`20261211100000_branch_weekly_hours`:

1. Adds `weekly_hours JSONB NULL`. `working_hours` stays as it is (now `DEFAULT ''`).
2. Backfills only text in the seed's format (`HH:MM–HH:MM[, HH:MM–HH:MM] [(Asia/Riyadh)]`, the same validity rules as
   zod) as "every day, these periods". Any other text keeps `weekly_hours` NULL and is shown to customers exactly
   as before (minus the "(Asia/Riyadh)" label) until an admin enters the hours. Nothing is guessed, nothing is lost,
   and the migration cannot fail on unexpected text.
3. Shape CHECK on `weekly_hours`.
4. Trigger `branches_text_hours_wins`: if an UPDATE changes `working_hours` but not `weekly_hours`, and the
   transaction is not marked as this release's (`set_config('ramz.hours_writer', 'adr061', true)`), it sets
   `weekly_hours` to NULL.

This release writes both columns together: the structured hours and an Arabic text copy (`weeklyHoursText`) in
`working_hours`. So:

- the previous release, during the switch or after a rollback, shows correct 12-hour hours from `working_hours`;
- if an admin edits hours in the previous release after a rollback, the trigger drops the now-stale structured hours,
  so the text they typed is what customers see, also after the new release comes back;
- a branch inserted by the previous release has no structured hours and shows its text.

Why the transaction mark and not a value comparison: this release sometimes writes the same hours with a new text copy
(the seed on every run; any future change of the text format). A value comparison would read that as an old-release
edit and drop the hours. The mark is transaction-local, so it cannot leak to another request on a pooled connection.

Tested: on a copy of the local database (3 seed branches converted, the free-text branch kept), trigger cases in a
rolled-back transaction, the seed run twice, the realistic dataset script, integration tests.

## Consequences

- Good: customers see `9:00 ص – 5:00 م` everywhere with no timezone label; admins cannot save impossible hours; the
  chat answers come from the same data; a rollback stays correct.
- Bad: two columns describe hours until the contract step; the trigger is one more moving part (documented in the
  migration and here). Old free text keeps showing until an admin re-enters it: **the local `test-branch` needs
  this**; check every branch in the admin page before go-live.
- Risk: the seed's hours (every day, 8–12 and 4–11:30 including Friday) are SAMPLE data, like the rest of the seed.
  The real hours per branch must come from the owner.

## Follow-up (contract step, a later release)

Once this release has been live long enough that a rollback to the previous image is no longer planned, and every
branch has `weekly_hours`: drop the trigger and function, make `weekly_hours NOT NULL`, drop `working_hours` and the
legacy display path (`legacyHoursText`, the editor's legacy view).
