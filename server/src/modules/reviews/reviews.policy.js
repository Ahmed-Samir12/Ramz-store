// Customer reviews (T8.8, ADR-058). Limits and lengths in one place; the database checks the same lengths.

export const NAME_MIN = 2;
export const NAME_MAX = 40;
export const TEXT_MIN = 10;
export const TEXT_MAX = 600;

// Per IP, every submission counts (not only failures): a real customer writes one review, rarely two.
export const SUBMIT_LIMIT_PER_IP = 10;
export const SUBMIT_WINDOW_MS = 60 * 60 * 1000;

// How many approved reviews the homepage shows (newest first).
export const PUBLIC_LIST_SIZE = 12;

// Admin queue page size and per-admin limits.
export const ADMIN_LIST_SIZE = 100;
export const ADMIN_READ_LIMIT = 200;
export const ADMIN_ACT_LIMIT = 120;

// Only a finished service can be reviewed.
export const REVIEWABLE_STATUS = 'COMPLETED';
