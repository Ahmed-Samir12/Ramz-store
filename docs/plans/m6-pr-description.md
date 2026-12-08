## M6: rule-based catalog assistant (T6.1 to T6.5), ADR-043

### What changed and why

The first M6 plan used the OpenAI API. You asked for a chatbot that costs nothing and chose **option 1: a rule-based assistant with no language model**. It answers in Arabic when the question is in Arabic and in English when it is in English. As you asked, the code has no place for a model. ADR-043 records the decision and amends ADR-010. The OpenAI research is kept in ADR-043 for later.

| Commit | What                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T6.1   | `chat.repository.js` / `chat.knowledge.js`: reads active categories, groups, services and branches only, through explicit selects. Prices are formatted from integer halalas in Arabic and English. Admin text is cleaned. Answers are cached for 60 s, plus a version counter (`shared/catalog-cache.js`) that `catalog-admin.service.js` bumps **after commit** (`writeCatalog`). A build that raced a commit is not cached. |
| T6.2   | `POST /api/v1/chat` with a strict body `{ message 1..500, serviceSlug? }`, sitting behind the session, the global limit and CSRF. Arabic text is normalised (letter forms, diacritics, digits, the article). Answers come from intent word lists, service scoring, the page context and bilingual templates. Returns `{ lang, text, services, suggestions }`.                                                                  |
| T6.3   | Guardrails: 60 requests per IP per 10 min, a 500-character cap, at most 3 service links and 2 topics, and warnings for personal numbers and credentials. One log line per answer with metadata only. A test proves the message, the slug and the answer never reach the logs.                                                                                                                                                  |
| T6.4   | `ChatWidget`: a floating button on public pages (hidden on `/staff` and `/admin`). It is a non-modal dialog with `role=log` and `aria-live=polite`; Escape returns focus to the button. It renders text only and links only to `/s/<slug>` from the validated list. It shows a fixed message on any error. History lives in React state only.                                                                                  |
| T6.5   | `server/test/chat/eval.json` has 49 cases (15 adversarial) and runs in CI, with 100% required. Three matching rules were fixed while writing it (see `docs/chat-eval.md`).                                                                                                                                                                                                                                                     |
| Docs   | ADR-043 (new), ADR-010 amended, `chat-eval.md`, `tasks.md`, runbook, security, history, and the build-guide M6 section marked as superseded.                                                                                                                                                                                                                                                                                   |

### Test evidence (local, 2026-12-08)

- Server `npm run check` (lint and tests, real Postgres and Redis, CI-style env): **81 files, 1333 tests passed**. Before M6 it was 76 files.
- Client: lint clean, **35 files, 288 tests passed**, `vite build` OK.
- Root: `prettier --check --end-of-line auto .` clean.
- Evaluation set: **49/49 (100%)**.
- Mutation checks, each caught by a failing test: removing the cache bump; removing `.strict()` on the body; logging the message.
- The knowledge-cache race test was run 25 times in a loop, with 0 failures.
- No test touches the network.

### Config and dependencies

- **No new environment variables, no new dependencies, no new secrets.** Nothing is sent outside the server.

### Risks

- It understands only what the word lists cover. Paraphrases, heavy dialect and multi-part questions get "not understood", with suggestions.
- The wrong service can be matched when two services share words. The answer always names the service it matched and links to it.
- English answers contain Arabic catalog text, because the catalog is Arabic only.
- A second app instance can serve a stale answer for up to 60 s after an admin save (the counter bump is per process).
- The policy sentences (24-hour rule, refunds) live in `chat.answers.js`. They must be updated when the policy changes.
- False personal-data warnings can appear when several numbers join into 9 or more digits. This only adds a warning; the question is still answered.

### Manual steps left

- Get 30 to 50 real customer questions from the office, add them to `eval.json`, and record the first real pass rate.
- Test the widget with a real screen reader and on a real phone.
- When the real catalog replaces the seed data, update the price cases in the same change.
- Branches have no phone number (F4), so the assistant can give addresses and hours only.

### Not verified

- Behaviour with real customer wording. The 100% is on questions the developer wrote from the sample catalog.
- Screen readers and mobile layout. Only Testing Library checks were run.
- Load beyond the unit and integration tests.

### Findings outside M6 (not fixed; listed in the plan)

- F2: local `server/.env` sets `RESEND_API_KEY` without `EMAIL_FROM`, so tests exit locally. CI is not affected.
- F3: there is no `.gitattributes`, and CRLF breaks `format:check` on Windows.
- F5: CI no longer runs `typecheck`, although ADR-042 says it is part of the check.
- F8: when Redis is down, the global limiter makes every request error.

This is not a claim of production readiness. The manual steps above are still open.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
