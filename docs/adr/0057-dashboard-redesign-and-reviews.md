# ADR-057: Dashboard redesign, collapsible sidebar, homepage "about us" and reviews without a CMS

Date: 2026-12-10. Status: Accepted. Part of T8.8 (final look), part 1.

## Context

The owner asked for a more polished look for the admin and employee dashboards (two reference pictures: a
brand-coloured floating sidebar that folds to icons, white KPI cards, rounded panels) and for two homepage sections:
"من نحن" (about us) and "ماذا يقول عملاؤنا؟" (what customers say). Constraints from the brief: keep our names and
texts, no fake data, no changes to auth, payments, assignment, ticket states or API contracts, no migration, no
new dependency.

There are no customer reviews anywhere: no table, no file, no screen to collect them.

## Decision

1. **One shell for both areas.** `DashboardShell` (used by AdminLayout and StaffLayout) gains a desktop "collapse to
   icons" mode. The layouts keep owning data (StaffLayout keeps the presence heartbeat); the shell only lays out.
2. **The collapse choice is stored in `localStorage`** under `ramz.sidebar.collapsed` ("1"/"0"). One flag, nothing
   personal, per browser. Read in a `try` (blocked storage simply starts expanded). The mobile drawer's open state is
   **never** stored: a drawer that reopens by itself on the next page would cover the content.
3. **Collapsed labels stay in the DOM** and become a tooltip on hover and keyboard focus, so screen readers and the
   accessible names of links do not change. The badge count is hidden visually and replaced by a red dot; its
   `aria-label` still says how many items wait.
4. **Reviews come from a frozen, empty list in the code** (`client/src/lib/testimonials.js`). With no entries the
   section shows an honest empty state. A real review is added by a developer, with the customer's written consent
   kept outside the repository. No CMS, no table, no admin screen now.
5. **"من نحن" uses the owner's text only**; the three points under it repeat what that text says (individuals and
   students, institutions and companies, ordering, tracking and paying online). No year, licence, award or count.
6. **Visuals:** the sidebar uses the primary token with a light vertical gradient (the only gradient in the
   dashboards); KPI tones tint only the icon square; the change against the previous period is a small pill and is
   shown only when `periodDelta` can compute it (unchanged rule from ADR-045).

## Pros

- One component for both areas: a fix or change lands once.
- No backend, schema or contract change; the risk is limited to presentation.
- The reviews block can never show something invented; adding real reviews later is a one-line data change.
- Accessibility kept: names unchanged, focus moves into the drawer, `aria-expanded` on both toggles, white focus ring
  on the purple sidebar, text contrast on the sidebar 5.6:1 or better.

## Cons

- Reviews need a developer and a deploy to change. Fine for a handful; not for many.
- `localStorage` is per browser: an admin on two computers sets the preference twice.
- Collapsed tooltips are CSS only (no positioning library): a very long label could run past the window edge. Our
  labels are short.

## What can go wrong

- Someone adds a review without consent, or edits a real one. Mitigation: the comment in `testimonials.js` states
  the rule; reviewers of the PR must check it. A later moderated feature would fix this properly.
- A future nav item with a long label would be cut with an ellipsis in the expanded sidebar (16.5 rem).
- If the brand colour token changes, the sidebar gradient's lighter top colour (`#5a4bd3`) is hard-coded and must be
  changed too.

## Found while doing this

The M7 drawer transitioned `visibility` together with the slide, so at the moment React focused the first link the
drawer was still hidden and focus stayed on the menu button (seen in the browser, 2026-12-10). Opening now shows the
drawer at once; closing still hides it only after the slide.

## Revisit when

- Customers start sending reviews regularly (then: a table, a moderation screen, consent recorded with the review).
- Staff ask for the sidebar choice to follow them across devices (then: a user setting on the server).
- Dark mode is approved (Q11), because the sidebar colours are fixed values on top of tokens.
