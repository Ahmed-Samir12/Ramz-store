# ADR-032: Presence, the status function and the availability board

- **Status:** Accepted, 2026-12-04. Implements T4.2 and T4.3 of ADR-009.
- **Decision:**
  1. `computeStatus` (server, pure) is the only place a status is decided. Order: offline, away, at capacity, idle, busy. **Offline beats away.** The client only displays it.
  2. "Online" is computed in SQL with the database clock, with the same `ONLINE_WINDOW_SECONDS` (180) as assignment.
  3. `POST /staff/heartbeat` (every 60 s, also the first load) locks only the employee row, stamps `last_seen_at`, and requests assignment only when the employee comes back from offline. `POST /staff/presence` toggles AVAILABLE/AWAY and requests assignment when switching to AVAILABLE. Assignment is requested after commit and not awaited.
  4. `GET /admin/availability` returns branches with per-status counts, waiting and long-waiting (over 15 minutes) paid tickets, and employees (name, status, open count, capacity, seconds since last seen). No email or phone.
  5. Both routes are limited per staff id, not per IP.
- **Pros:** one definition of "online" and "status" for assignment, the card and the board; a wrong clock on a staff computer cannot make anyone appear online; a heartbeat cannot join a lock cycle with assignment; the board cannot flicker (polling keeps the last answer).
- **Cons:** the heartbeat is one row update per employee per minute (fine at office size); the board polls instead of pushing; the third admin router repeats the guards (one more staff lookup per admin request that reaches it).
- **What can go wrong:**
  - **Logout does not end presence.** A logged-out employee stays assignable for up to 3 minutes. Fix: clear `last_seen_at` on logout (touches the auth module; not done here).
  - **Hidden tabs.** Browsers delay timers, worst case about 2 minutes. If employees flicker to offline, raise `ONLINE_WINDOW_SECONDS` to 240 (one constant, used by assignment and the board).
  - **(Done 2026-12-06, ADR-036: `usePresence` now lives in `StaffLayout`, so the heartbeat continues on the ticket page.)** **The heartbeat lives only on the employee home page.** When T4.6 adds more pages, move `usePresence` into a layout around all staff pages, or the heartbeat stops when the employee navigates away.
  - **The global limiter (600 per 15 min per IP, counted before login)** also counts heartbeats and board polling. A branch with 10 employees is about 150 heartbeats per 15 minutes plus customers. Watch for 429s; the fix is a session-keyed limit for authenticated routes.
  - `ONLINE_WINDOW_SECONDS` is the only definition of online. Do not write a second one.
- **Revisit when:** T4.6 adds more staff pages, the admin routers are consolidated (ADR-023 decision 5), or the board needs to be instant (server-sent events).
