// Limits of the ticket tracking page (T2.7). Both count FAILED lookups only, so a customer who checks the status of
// their own ticket again and again is never blocked by their own successes.

// Per IP address: failed lookups (wrong phone, unknown code or a badly formed request) in one window.
export const MAX_FAILED_PER_IP = 10;

// Per ticket code, from any IP: wrong-phone attempts in one window. Phones have only about 100 million possible
// values, so without this a botnet could try them all against one code.
export const MAX_FAILED_PER_CODE = 10;

// Both windows are FIXED (they never extend while someone keeps trying), so nobody can be locked out for longer than
// this by an attacker.
export const WINDOW_MS = 15 * 60 * 1000;
