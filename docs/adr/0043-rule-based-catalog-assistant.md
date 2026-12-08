# ADR-043: Rule-based catalog assistant, no language model

- **Status:** Accepted, 2026-12-08. Your decision ("option 1": free of charge, Arabic answers to Arabic questions and
  English to English, simple, no place for a model now). Branch `feat/m6-ai-assistant`, tasks T6.1 to T6.5.
- **Amends:** ADR-010 (read-only AI assistant): the "read-only, grounded in the catalog, no write tools" rule stays and
  is now guaranteed by construction; "the backend retrieves services and gives them to the model" and "conversations
  are stored without personal identifiers" no longer apply (no model, nothing stored).
- **Supersedes:** the M6 section of `docs/build-guide.md` (Anthropic SDK, system prompt, prompt caching, `AI_*`
  settings, paid evaluation script).
- **Plan:** `docs/plans/m6-ai-assistant-plan.md`. Results of the evaluation set: `docs/chat-eval.md`.

## Context

FR-02 and FR-03 ask for a chat widget that answers questions about services, prices, requirements and branches, and
can create, change or pay for nothing. The first M6 plan (2026-12-08 morning) used the OpenAI Responses API. You
asked whether a chatbot could be free; the comparison offered four options:

| Option                                   | Cost per message     | Data leaves the server                           | Risk of a wrong price                       |
| ---------------------------------------- | -------------------- | ------------------------------------------------ | ------------------------------------------- |
| 1. Rule-based, no model (**chosen**)     | none                 | no                                               | none: every price is read from the database |
| 2. Free tier of a hosted model           | $0 until a limit     | yes; some free tiers may use it for training     | possible (the model writes the text)        |
| 3. Open model on our own server          | server cost (GPU)    | no                                               | possible; small models are weak in Arabic   |
| 4. Paid OpenAI API with a hard spend cap | ~$0.0005 per message | yes, kept 30 days by OpenAI for abuse monitoring | possible                                    |

## Decision

1. **No language model.** The module `src/modules/chat/` answers with fixed templates filled with database facts. No
   outside service is called, no new dependency, no new environment variable. As you asked, there is **no adapter or
   switch for a model** in the code.
2. **Knowledge** (`chat.repository.js`, `chat.knowledge.js`): active categories, groups, services (service AND group
   AND category active) and active branches, explicit `select` lists, no ids or form definitions. Admin text is
   cleaned of control and bidi characters. Prices are formatted from integer halalas (`80.00 ريال`, `SAR 80.00`,
   with the unit for per-unit and monthly prices).
3. **Cache:** 60 seconds in memory plus a version counter in `src/shared/catalog-cache.js`, bumped by
   `catalog-admin.service.js` after each write **commits** (`writeCatalog`). A build is cached only if the version did
   not move while it read the database. Concurrent misses share one read. `catalog-admin` never imports `chat`, and
   `chat` never imports `catalog` or `catalog-admin` (boundary test).
4. **Language:** an answer is English when the question has more English words than Arabic words, otherwise Arabic
   (digits only and empty text: Arabic). Any Latin-script language gets English. The catalog is Arabic only, so
   English answers contain Arabic names, documents and addresses.
5. **Understanding** (`chat.text.js`, `chat.policy.js`): Arabic normalisation (letter forms, diacritics, tatweel,
   Arabic-Indic and Persian digits, the article and its joined forms), a loose word comparison (equal, or same first
   4+ letters covering 75% of the shorter word with at most 2 letters difference, and without one joined و / ل / ب /
   ف), intent word lists in both languages, a small synonym list (`iqama` → إقامة, `قياس` → قدرات, ...).
6. **Service match:** each question word gives `1/n` to each of the `n` services it matches. A best score of 1 or more
   names the service(s) (ties: up to 3). Below that, the matching services are offered as "did you mean". On a
   service page the widget sends the page slug; it is used only for a price or documents question that names no
   service.
7. **Answer:** warnings first (credentials; personal numbers), then the service answer (name and price always,
   documents when asked or when nothing specific was asked), then at most 2 general topics (tracking, refund,
   duration, payment, booking, branches, hours, services, contact), else greeting, thanks or "not understood" with
   suggestions. Response: `{ lang, text, services: [{ slug, name }], suggestions }`.
8. **API:** `POST /api/v1/chat`, strict body `{ message: 1..500 chars, serviceSlug? }` (a role, a system text or a
   history is a 400), behind the session, the global limit and CSRF like `/bookings`, plus a per-IP limit of 60 per
   10 minutes. A database error is a normal 500; the widget shows its own fallback.
9. **Privacy:** nothing is stored, nothing leaves the server. One log line per answer with listed metadata fields
   only (language, intents, counts, page context used, personal-data warning, duration); never the message, the slug
   sent or the answer. A message that looks like it holds a phone, ID, card, IBAN or email gets a warning.
10. **Widget:** a floating button on public pages (not under `/staff` or `/admin`); text-only rendering; links only
    from `services` and only to `/s/<slug>`; history in React state only; a fixed fallback on any error.
11. **Evaluation set:** 49 cases in `server/test/chat/eval.json`, run in CI by `test/chat.eval.test.js`; every case
    must pass.

## Pros

- Free: no bill, no budget, no spend limit, no provider account or key to protect or rotate.
- A price, a document list or an address is always what the database says. The assistant cannot invent a fee.
- No personal data leaves the Kingdom through the chat; the privacy notice needs no AI-provider line.
- Prompt injection does not exist: the question is matched, never executed or followed.
- Fast (no network call) and available whenever the site is; deterministic, so the evaluation runs in CI.

## Cons

- It understands only what the word lists cover. Paraphrases, heavy dialect, unusual spellings and multi-part
  questions often get "not understood" (with suggestions and the branch list).
- It answers one question at a time; it does not remember the previous question (only the page it is on).
- English answers carry Arabic catalog text.
- The word lists live in code: improving them needs a developer and a deploy.

## What can go wrong

- **The wrong service is matched** when two services share words. Mitigation: the answer always names the service and
  links to it; equal scores show all of them; a single shared word only offers a choice.
- **A topic word appears in a service name** (for example "حجز" in "حجز المواعيد الحكومية"). The service answer is
  still correct; extra topic answers are capped at 2.
- **False personal-data warnings** when a message holds several numbers that join into 9+ digits ("1500 2000 3000").
  Only a warning; the question is still answered.
- **Stale answer for up to 60 s** on a second app instance after an admin change (the bump is per process).
- **Policy text drifts** from the real rules (24 hours, automatic refund, refund email). The sentences live in
  `chat.answers.js`; a change to ADR-007, ADR-008 or the emails must update them.
- **The evaluation set gives false comfort:** its questions were written by the developer from the sample catalog.
  Real questions from the office are needed (see `docs/chat-eval.md`).

## Revisit when

- Real usage (the `chat answered` log lines: share of `intents: []` with `matched: 0`) shows that many questions are
  not understood. Then: grow the word lists from the real questions first; if that is not enough, reopen the model
  question. The OpenAI research below is the starting point.
- The catalog gets English names (then English answers can use them).
- The office wants to edit the word lists or answers themselves (admin screen).

## Record: the OpenAI research of 2026-12-08 (not used)

Read on 2026-12-08 at `developers.openai.com/api/...` (the `platform.openai.com/docs` URLs redirect there): models,
pricing, deprecations, text generation, migrate to Responses, structured outputs, Responses create reference, API
overview, your data, rate limits, error codes, moderation, prompt caching, production best practices, API keys, spend
limits, RBAC, data residency, and `openai.com/enterprise-privacy/`.

- The Responses API is recommended for new projects; `store` defaults to `true` (send `false`); inputs and outputs are
  kept up to 30 days for abuse monitoring unless OpenAI approves Zero Data Retention; API data is not used for
  training by default; data residency needs eligibility and has no Saudi region.
- Cheapest suitable model: `gpt-6-luna` at $0.10 input / $0.01 cached / $0.50 output per 1M tokens, reasoning effort
  can be `none`. `gpt-5-mini` and `gpt-5-nano` shut down on 2026-12-11; `gpt-4o-mini` and `gpt-4.1-mini` on
  2027-01-14.
- Estimated cost with the seed catalog: under $0.30 a day at 500 questions; about $1.85 a day at 200 services.
- No idempotency key; `x-request-id` response header and `X-Client-Request-Id` request header; hard spend limits per
  organization, project or key return 429 (enforcement is not instantaneous).
- Not verified at the time: usage field names, Arabic support of the moderation model, the exact restricted-key
  permission, the API key format, Arabic token counts.
