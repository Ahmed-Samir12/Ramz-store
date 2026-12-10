# ADR-060: Icons and link previews, stale-chunk reload, "unavailable" page, print, keyboard and contrast fixes

Date: 2026-12-10. Status: Accepted. T8.8 part 2. Resolves findings F5 and F6 of the M8 plan; closes the open item of
ADR-047 (old tab after a deploy).

## Context

- F5: there was no `client/public/`. No favicon, no app icons, no web manifest, no meta description, no Open Graph,
  so a shared link showed a bare address and a phone's "add to home screen" showed a blank tile.
- F6: blue/green deploys (ADR-050) replace `/assets/*.js` with new hashed names. A tab opened before the deploy asks
  for an old lazy page, gets 404, and the customer sees the error page. This happens on every deploy.
- When the app container is down or restarting, Nginx answered 502/504 with its own English page, and the React app
  turned that HTML answer into "حدث خطأ غير متوقع" (unexpected error), which suggests a bug instead of "come back soon".
- The keyboard pass found that Tab walks out of the open phone menu and the open staff drawer into the page hidden
  behind the backdrop.
- The contrast check of every token pair found two pairs below WCAG targets: `--warning` (2.07:1) and `--success`
  (2.36:1) on white. Only `--warning` carries meaning as a colour on its own: the review stars.
- The global `prefers-reduced-motion` rule set animation durations to 0.01 ms but kept `infinite`, so the skeleton
  shimmer, chat dots and loader restarted endlessly (flicker and CPU).

## Decision

1. **Icons and link previews.** `client/public/`: an SVG favicon (the book mark on the brand purple), PNG 192/512, a
   maskable 512 and a 180 apple-touch icon (drawn once from the SVG with the Playwright Chromium already in the repo;
   no image tool added), and `manifest.webmanifest` (Arabic, RTL, colours from the tokens). `index.html` gets a meta
   description and Open Graph / Twitter tags. `usePageTitle(title, description)` sets the meta description per page
   (service, category, track, review), collapsed and cut to ~160 characters; pages without one restore the default.
   **No `og:image` and no `og:url` yet:** both need the final https domain (go-live checklist).
   No service worker: "installable" is not a goal, and a service worker is a second cache to get wrong on deploys.
2. **Stale chunks (F6).** `lib/staleChunks.js`: on Vite's `vite:preloadError` and on a failed lazy import in
   `lazyNamed`, reload the page once. A sessionStorage time stamp allows one reload per 30 s per tab, so a real outage
   or a broken deploy ends on the error page instead of a reload loop; if storage is blocked it never reloads. The
   server already answers 404 for a missing file with an extension (not index.html), which is what makes the import
   fail cleanly.
3. **"Service unavailable".** Nginx `error_page 502 504 @unavailable` serves `maintenance/unavailable.html` (same
   inline style as the maintenance page, strict CSP, `Retry-After: 60`, `no-store`). The status code stays 502/504,
   so Moyasar keeps retrying webhooks and monitors still see the failure. The API client maps a 502/503/504 that has
   no JSON body to `SERVICE_UNAVAILABLE` with "الخدمة غير متاحة مؤقتاً..." ; a 503 with our own JSON (maintenance)
   keeps its own code and message. A React-side "500 page" already exists (the error boundary).
4. **Print.** `styles/print.css`, imported last: on paper only the content (tracking result, ticket detail), black on
   white, no header, menus, sidebar, chat, forms or buttons. Checked by printing the tracking page to PDF.
5. **Keyboard.** `lib/focusTrap.js` `keepTabInside()` wraps Tab and Shift+Tab inside the phone menu and the staff
   drawer while they are open. The rest of the pass (order, visible 3 px focus ring, skip link, Escape) was already
   right.
6. **Contrast.** New tokens `--star` (#c27400, 3.63:1 on white, 3.19:1 on lavender) and `--star-empty` for every
   star. `--success` and `--warning` stay for borders and icons next to text, where WCAG 1.4.11 does not apply because
   the text carries the meaning.
7. **Reduced motion.** The global rule also sets `animation-iteration-count: 1`.

## Pros

- Every deploy no longer breaks open tabs; customers in the middle of a booking keep going after one reload.
- Shared links and home-screen icons look like the company, with no new dependency and no build step for icons.
- Downtime shows a calm Arabic page and an honest message in the app, without hiding the failure from monitors.

## Cons

- The reload loses what was typed on the page that failed to open (the page that was open stays intact until the
  customer navigates). Acceptable: the alternative is an error page.
- Meta descriptions set by JavaScript are only seen by crawlers that run JavaScript. Server-side rendering is out of
  scope (ADR-002 chose a client-rendered app).
- The PNG icons are files drawn once; changing the logo means drawing them again (the script is described in the
  design system).

## What can go wrong

- A deploy that is really broken (missing chunk in the new build): one reload, then the error page. The release
  checklist's smoke test catches this before traffic moves.
- If Nginx's `@unavailable` location were ever applied to `/api/webhooks`, Moyasar would still get 502 (no `=`), so
  retries keep working. Do not add `=200`.
- Turning on `proxy_intercept_errors` would replace the app's own JSON 502/503/504 answers with the HTML page, and
  every API error would become "service unavailable". Leave it off: the page is only for errors Nginx makes itself.
- `og:image` / `og:url` forgotten at go-live: links still work, just with a plain preview.

## Revisit when

- The site needs offline use or push notifications (service worker, with its own deploy plan).
- Search traffic matters enough for server-side rendering or pre-rendered pages.
