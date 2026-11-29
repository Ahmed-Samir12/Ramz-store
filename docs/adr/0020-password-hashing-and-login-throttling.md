# ADR-020: Password hashing and login throttling

- **Status:** Accepted. Written on 2026-11-29 for decisions implemented in T1.4; the source code already cites this number (`password.js`, `login-throttle.js`, `login-throttle.store.js`).
- **Milestone:** M1 (T1.4 staff authentication)

## Context

Staff (employees and admins) log in with email and password. The login route is the main target for guessing attacks. Customers never log in (ADR-011). ADR-013 sets the security baseline, and ADR-022 says accounts are created by an admin with a one-time password.

## Decision

**Passwords**

1. **argon2id** through the `argon2` package: 19 456 KiB memory (19 MiB), 2 passes, 1 lane, random salt per hash (`ARGON2_OPTIONS` in `shared/password.js`). This is the OWASP minimum. The parameters are stored inside each hash, so raising them later does not break old hashes.
2. **Only `$argon2id$` hashes are accepted.** Anything else in the column is a failed login, logged at error level as `unusable_hash`.
3. **Same work for every failure.** An unknown account (or an unusable hash) is verified against a real argon2id hash of a random password, so the response time does not show whether an account exists.
4. **One answer for every failure:** `401 INVALID_CREDENTIALS` for a wrong password, unknown email, inactive account and unusable hash. The real reason goes only to the server log (`staff_login_failed`, with the employee id when known; never the email or the password).
5. **Password rules.** New passwords: 12 to 200 characters, no composition rules. The login form only caps the length at 200, so the server cannot be made to hash megabytes and the form never teaches an attacker the rules. Temporary passwords: 16 URL-safe characters (96 bits of randomness).

**Throttle**

6. **Three counters, one fixed window (15 minutes)** (`config.loginThrottle`): this IP + this account (5), this account from any IP (15), this IP against any account (30). The attempt is refused with `429 TOO_MANY_REQUESTS` and a `Retry-After` header as soon as any counter is full.
7. **Reserve before checking the password, atomically.** A Lua script in Redis does it in one step: if any counter is full it answers "blocked" and changes nothing; otherwise it adds 1 to all three. The password is only checked after a reservation, so 100 parallel requests cannot all slip under the limit. A failed login keeps its reservation (that is the failure count). A successful login deletes the pair counter and gives back one attempt on the other two.
8. **The window is fixed.** The expiry is set when a counter is created and is never extended, not by more attempts and not by blocked ones. Nothing is locked permanently.
9. **Counters hold no personal data.** Keys are an HMAC-SHA256 of the values (key: `SESSION_SECRET`). IPv6 addresses are collapsed to their network (`ipKeyGenerator`). An unknown email is counted exactly like a real one, so a 429 tells an attacker nothing about accounts.
10. **Order:** CSRF check, then input validation, then the throttle, then the password check. Invalid input (400) costs no attempt.
11. **Change password has its own limiter** (20 per 15 minutes per IP). The "current password" check is a guessing oracle for someone holding a hijacked session.
12. The in-memory store exists for tests only; production uses Redis (ADR-016).

## Pros

- argon2id is memory-hard: GPU cracking of a stolen database is expensive.
- Atomic reserve-before-verify: the number of passwords an attacker can test is bounded by the limits, even under parallel requests.
- The pair counter is lower than the account counter on purpose: one attacker is stopped long before they can lock the real owner out from everywhere.
- Fixed window plus "blocked changes nothing": an attacker cannot extend or inflate a victim's lock.
- No emails or IPs in Redis.

## Cons

- Each login in flight uses about 19 MiB. Many parallel logins mean real memory use; the throttle bounds it, but size the server for it.
- Generic errors make support harder: only the server log knows the reason.
- Counters are per IP. Staff on one office network share the IP counter of 30 (only failures count; successes are refunded).

## What can go wrong

- **Accepted risk: lock-out by spreading.** With a per-account cap of 15, an attacker using 3 or more IPs can keep a specific account, including the admin, locked for the window. Nothing mitigates it yet except the `staff_login_throttled` warning in the log. Options later: alert on repeated throttling of one account, or exempt a recognised device (signed cookie).
- **Redis down.** The reserve call throws and login fails (we chose fail closed over skipping the throttle). This is by reading the code; it is not covered by a test.
- **Rotating `SESSION_SECRET`** changes every throttle key, which resets the counters (harmless, but a window of free attempts).
- **Parameters stay at the minimum** and old hashes are never upgraded: there is no rehash-on-login yet.
- Someone "simplifies" the Lua script into read-then-write: the parallel tests in `login-throttle.redis.int.test.js` fail, so keep them.

## Known gaps (from the code review of 2026-11-25)

- Temporary passwords never expire if unused (M5), and there is no breached-password list for new passwords.
- `getDummyHash()` caches a failed promise, and `primePasswordHashing()` is never called at startup, so the first unknown-account login pays for creating the dummy hash (M6).
- The throttle HMAC key is the session secret (M8): use a derived or separate key.

## Alternatives considered

- **bcrypt, scrypt, PBKDF2:** acceptable, but argon2id is the OWASP first choice.
- **Permanent lock after N failures:** rejected, anyone could lock the admin forever.
- **Per-IP limit only:** fails against many IPs. **Per-account limit only:** one attacker locks everybody out. So both exist, with the lower pair counter in front.
- **CAPTCHA:** not now (third party, accessibility cost). Revisit if abuse appears.

## Tests

- `server/test/login-throttle.test.js`: store rules (limits, blocked changes nothing, fixed window, release) and key privacy.
- `server/test/staff-auth.test.js`: every login failure looks the same, 429 and `Retry-After`, success refunds, spraying stopped.
- `server/test/integration/login-throttle.redis.int.test.js`: the Lua scripts on a real Redis (20 and 100 parallel attempts let exactly the limit through).

## Revisit when

An account is throttled repeatedly (alerting or device recognition), staff count or hardware changes (argon2 parameters, memory), or MFA is added.
