// Fixed numbers and word lists of the chat assistant (ADR-043). Change them here, then run the evaluation set
// (test/chat.eval.test.js): it is the guard against making old answers worse.

// How long a built copy of the catalog is used before the database is read again. An admin change on THIS app
// instance is seen at once (catalog version bump); another instance sees it within this time.
export const KNOWLEDGE_TTL_MS = 60_000;

// Slug words that name a category, not a service: every student service has "student" in its slug.
export const GENERIC_SLUG_WORDS = ['student', 'individual', 'business'];
