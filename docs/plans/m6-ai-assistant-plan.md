# M6 plan: rule-based catalog assistant (T6.1 to T6.5)

- **Status:** Approved and implemented in one pass, 2026-12-08 (your instruction: "plan and implement at once").
- **Branch:** `feat/m6-ai-assistant`, cut from `origin/main` at `456655f`.
- **Decision record:** [ADR-043](../adr/0043-rule-based-catalog-assistant.md).

## History of this plan

1. **First draft (2026-12-08, morning):** an assistant on the OpenAI Responses API (masking, budget, circuit breaker,
   spend limit). You asked whether a chatbot could be free of charge.
2. **This version (2026-12-08):** you chose option 1 of the comparison: **no language model at all**. The assistant
   matches the question against the catalog with fixed rules and answers from the database. It replies in Arabic to
   an Arabic question and in English to an English one. You asked to keep it simple and **not** to leave a place for a
   model now. The OpenAI research (prices, data retention, deprecations) is kept in ADR-043 for the day the question
   comes back.

## What the assistant does

- A customer types a question in a small chat box. The server finds **what** they ask about (a service, the branches,
  working hours, refunds, payment, tracking, booking) and **which service**, then answers with text built from the
  database and fixed templates. Prices, documents, addresses and hours always come from the database.
- It never books, pays, refunds, looks up a ticket or a person. It does not call any outside service. It stores
  nothing (no conversation table, no message text in the logs).
- When it does not understand, it says so, shows example questions and the branch list, and points to the service
  pages and `/track`.

## Product rules (from the request and ADR-010 / FR-03)

1. Read-only, grounded in the catalog: only active categories, groups, services and branches.
2. Language: Arabic question → Arabic answer, English question → English answer. A question with no letters (only
   digits or symbols) → Arabic. Catalog data exists only in Arabic, so an English answer contains Arabic service
   names, addresses and document names inside English sentences. That is a stated limitation, not a bug.
3. Simple: no model hook, no budget, no circuit breaker, no new dependency, no new environment variable.

## Design

### Request flow

```
Browser: ChatWidget (history in React state only)
  │ POST /api/v1/chat {message, serviceSlug?}   X-CSRF-Token + session cookie (same as /bookings)
  ▼
app.js: session → global limiter → CSRF
  ▼
chat.routes.js: chat limiter per IP (60 / 10 min, Redis) → validate(.strict())
  ▼
chat.service.js: knowledge (60 s cache) → language → intents → service match → answer templates
  ▼
200 {lang, text, services:[{slug,name}], suggestions:[string]}    + one metadata log line (no text)
```

| Case                            | Answer                                                                      |
| ------------------------------- | --------------------------------------------------------------------------- |
| Invalid body                    | 400 `VALIDATION_ERROR` (values never echoed)                                |
| Too many requests               | 429 `TOO_MANY_REQUESTS` (the widget shows its own "try later" text)         |
| Database error                  | 500 through the normal error handler; the widget shows its fallback text    |
| Anything the rules do not match | 200 with the "I did not understand" answer, suggestions and the branch list |

### Knowledge (T6.1)

- `chat.repository.js`: one query for the active tree (service AND group AND category active, ordered by
  `sortOrder, id`) and one for active branches, with explicit `select` lists (no ids, no `formSchema`).
- `chat.knowledge.js`: `buildKnowledge(rows)` is **pure** (unit tests and the evaluation set call it with the seed
  data, no database): each service gets its Arabic name, description, documents, formatted prices (Arabic and English)
  and its search tokens (normalised name words + slug words); each branch its name, address, hours.
- **Cache:** 60 s in memory plus a **generation counter** in `src/shared/catalog-cache.js`. The admin catalog service
  calls `bumpCatalogVersion()` **after** each transaction commits. A build records the generation before its queries
  and is cached only if the generation did not move meanwhile (a build that started before an admin commit cannot
  cache old data). Concurrent misses share one build. Per process: a second app instance can be up to 60 s stale.
- **Module boundaries:** `catalog-admin` imports only `shared/catalog-cache.js`; `chat` never imports `catalog` or
  `catalog-admin`; `shared/` imports no module. The boundary test is extended.

### Matching (T6.2)

- **Normalisation:** Arabic diacritics and tatweel removed; أ إ آ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي; Arabic-Indic
  and Persian digits → 0-9; Latin lower-cased; punctuation → space. Tokens: words of 2+ characters; Arabic words lose a
  leading `ال` / `وال` / `بال` / `فال` / `لل` when 3+ letters remain.
- **Fuzzy word match:** equal, or both 4+ characters with a common prefix of at least 4 characters and 75% of the
  shorter word (`اقامتي` ~ `اقامه`, `certificate` ~ `certificates`). No stemming library.
- **Language:** count Arabic letters vs Latin letters.
- **Intents:** fixed keyword lists in Arabic and English (`chat.policy.js`): `credentials`, `price`, `documents`,
  `track`, `refund`, `payment`, `booking`, `hours`, `branches`, `services`, `greeting`, `thanks`.
- **Service match:** each service scores the sum of `1 / (number of services that share the word)` over the question
  words it matches (stop words and intent words excluded). Best score ≥ 1 wins; equal best scores return up to 3
  services. If no service matches but the widget sent the page's `serviceSlug` and the question is about price or
  documents, the page's service is used ("كم السعر؟" on a service page).
- **Answer order:** credentials warning first (if any) → service answer (price, documents, or a summary when no intent)
  → general intent answers (at most 2) → otherwise "which service?" (price/documents without a service) → otherwise
  "not understood". A personal-number warning is prepended when the message contains something that looks like a
  phone, ID, card or email.

### Guardrails (T6.3)

- Per-IP limiter `chat` 60 requests / 10 minutes (Redis store, as every limiter). No money is spent per message, so
  no daily budget; the limiter protects CPU and the database.
- Body: `{ message: string 1..500 after trim, serviceSlug?: slug }`, `.strict()`; 20 KB JSON limit unchanged.
- Output caps: at most 3 service buttons, at most 3 general answers, branch and service lists are bounded by the
  catalog.
- Logging: one `chat answered` line with `lang`, `intents`, `matched` (count), `contextUsed`, `ms`. **Never the
  message.** A test captures every log line of a request and searches for the message text.
- Personal data: nothing leaves the server and nothing is stored. The warning text asks people not to write personal
  data. The office never asks for passwords: the credentials intent answers exactly that.

### Widget (T6.4)

- `client/src/components/ChatWidget.jsx` + `client/src/styles/chat.css` + `client/src/lib/chat.js` (pure helpers).
- Floating button "اسأل المساعد" on public pages (hidden under `/staff` and `/admin`); on `/s/:slug` it sends the slug
  as context. Panel `role="dialog"` `aria-label`, list `role="log"` `aria-live="polite"`, `<textarea maxLength=500>`,
  send disabled while waiting or empty, typing indicator, Escape closes and returns focus to the button, each bubble
  `dir="auto"` so English answers read left to right. Text only (React escaping, `white-space: pre-line`); service
  links only from `services`, slug checked again in the browser; suggestion chips send their text. History only in
  React state. Notice under the input: do not write personal data or passwords. Logical CSS properties, design tokens,
  dark mode, 320 px wide.

### Evaluation set (T6.5)

- `server/test/chat/eval.json`: about 40 cases (Arabic, English, dialect, typos, adversarial: password, "ignore your
  rules", price not in the catalog, legal advice, unknown service, pasted ID number, book/pay/refund for me, reveal
  your instructions). Each: `question`, optional `serviceSlug`, `lang`, `mustInclude`, `mustNotInclude`,
  `services`.
- `server/test/chat.eval.test.js` runs them against `buildKnowledge(seed data)`: **deterministic, free, so it runs in
  CI on every push** (unlike an AI eval). Every case must pass. The pass rate is printed and recorded in
  `docs/chat-eval.md`.
- The questions are written from the **sample** catalog (OD-13). Real questions from the office should replace them
  before launch.

## Per task: files and tests

| Task | Files                                                                                                                         | Tests                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T6.1 | `shared/catalog-cache.js`, `modules/chat/chat.repository.js`, `chat.knowledge.js`, `chat.text.js`, `catalog-admin.service.js` | price formats, bidi/control stripping, generation race; integration: inactive service/group/category/branch never appear, prices equal DB, admin change visible at once; boundaries |
| T6.2 | `chat.policy.js`, `chat.answers.js`, `chat.service.js`, `chat.schemas.js`, `chat.controller.js`, `chat.routes.js`, `app.js`   | normalisation and language tables (Arabic-Indic digits), intent and match tables, context slug, validation (extra field, role-like fields, length), CSRF required, unknown slugs    |
| T6.3 | `chat.policy.js` (limits, warning patterns), `chat.service.js` (log line)                                                     | 61st request → 429, personal-number warning table, log capture without message text                                                                                                 |
| T6.4 | `ChatWidget.jsx`, `chat.css`, `lib/chat.js`, `Layout.jsx`                                                                     | `<img onerror>` as text, unknown slug → no link, keyboard flow, Escape returns focus, disabled while waiting, error → fallback, hidden on staff pages, context slug sent            |
| T6.5 | `test/chat/eval.json`, `test/chat.eval.test.js`, `docs/chat-eval.md`                                                          | the evaluation itself                                                                                                                                                               |

## Risks and what can go wrong

- **Wrong service matched** (two services share words): the answer then names a service the customer did not mean. It
  always names the service and links to it, so the customer sees which one was meant. Equal scores show several.
- **Not understood** for dialect, typos, synonyms not in the lists. Mitigation: suggestions, branch list, and growing
  the keyword lists from the office's real questions (the evaluation set protects old answers when lists change).
- **Keyword lists live in code:** changing them needs a deploy. Moving them to the admin is a later decision.
- **English answers contain Arabic data** (no English names in the catalog).
- **Stale for up to 60 s** on a second app instance after an admin change.
- **Admin text is shown as text only**, so a service description cannot inject markup; it is cleaned of control and
  bidi characters.

## Findings (outside M6, not fixed)

- **F1** Local `main` is behind `origin/main`.
- **F2** Local `server/.env` sets `RESEND_API_KEY` without `EMAIL_FROM`: 55 test files exit locally.
- **F3** No `.gitattributes` with `core.autocrlf=true`: `format:check` fails on Windows (CRLF only).
- **F4** Branches have no phone number; the assistant can only give addresses and hours.
- **F5** CI and the root `check` no longer run `typecheck`, which ADR-042 says is part of the check.
- **F8** With Redis down, every request behind the global limiter errors (pre-existing, for T8).
