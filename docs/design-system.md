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

Toasts, modals and dialogs (build when a screen needs them), dashboard sidebar layout, charts.
