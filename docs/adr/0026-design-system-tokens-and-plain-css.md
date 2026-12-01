# ADR-026: Design system as CSS tokens in plain CSS (no Tailwind)

- **Status:** Accepted, 2026-11-30. Your decision (a purple SaaS identity from the reference board; the brief mentioned Tailwind, but this repo does not use it).
- **Context:** The client (ADR-018) is React with hand-written CSS, logical properties and a strict Content Security Policy. The brief lists a palette, Tajawal or IBM Plex Sans Arabic, 12-18px radii, subtle shadows and reusable components. Nothing in the repo uses Tailwind.
- **Decision:**
  - One file, `client/src/styles/tokens.css`, holds every colour, radius, space, shadow, font and text size as a CSS variable. Other CSS files use only `var(--token)`; raw hex values are not allowed outside `tokens.css`.
  - Existing class names are kept. Phase 1 re-skins them, so no page was rewritten and the 112 client tests still pass.
  - Font stays self-hosted Tajawal (`@fontsource/tajawal`), already allowed by the CSP.
  - Status colours are split into a fill (`--success`) and a readable text colour (`--success-ink`), because the brief's pure colours fail contrast as text on white.
  - Muted text is `#65678a`, not the brief's `#77799b`, because the brief colour is below 4.5:1 on the page background.
- **Pros:** no new dependency or build plugin; the CSP is untouched; one place to change the brand; logical properties keep RTL correct; small CSS payload.
- **Cons and what can go wrong:**
  1. No utility classes, so every new component needs hand-written CSS. Without discipline `site.css` becomes a dumping ground. Rule: new component styles go next to the component or in a new file once `site.css` passes about 800 lines.
  2. Two values differ from the brief (muted text, hover purple). Design review may notice; the reason is contrast and is recorded in `tokens.css`.
  3. The brief's "Tailwind theme tokens" requirement is not met on purpose. Revisit only if the team wants Tailwind; the tokens map one-to-one to a Tailwind theme.
  4. Dark mode is not supported. Tokens make it possible later but nothing was tested.
- **Verified:** lint, 112 client tests, `vite build`, and screenshots at 1280px and 390px for home, category, service, booking, track, staff login and not found, with no horizontal overflow.
- **Not verified:** a real browser against the production CSP, and screen readers.
- **Revisit when:** the admin dashboard needs dense tables and charts (Phase 5), or the team adds more designers.
