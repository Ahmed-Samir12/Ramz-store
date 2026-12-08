# ADR-046: Self-service account page (`/me`) for admins and employees

- **Status:** Accepted, 2026-12-08 (T7.5). **Amended by ADR-047** (same day): decision 4 no longer applies the new email
  at once; it waits for a link sent to the new address. These were your choices: "name freely editable, email needs the current
  password" and "reuse the existing change-password endpoint". Branch `feat/m7-statistics`.
- **Related:** ADR-020 (password hashing), ADR-021 (staff sessions and CSRF), ADR-022 (admin-provisioned accounts),
  ADR-042 (argon2 gate).

## Context

Staff could change their password only on the forced first-login page, and could not see their own account details.
T7.5 asks for one `/me` page for both roles that shows the account, allows safe edits and a password change, without a
second password system and without any way to raise one's own role or move branch.

## Decision

1. **`GET /api/v1/me`** returns `{ id, fullName, email, role, active, branch, maxOpenTickets, createdAt }` from an
   explicit select. It never returns the hash, session data or `passwordChangedAt`. `maxOpenTickets` is null for an
   admin.
2. **`PATCH /api/v1/me`** accepts only `{ fullName?, email?, currentPassword? }` with a strict schema. Any other key
   (`role`, `branchId`, `active`, `maxOpenTickets`, `password`, `passwordHash`, ...) is a 400. The update object is
   built field by field, so mass assignment is impossible even if the schema were loosened.
3. **Name** is freely editable (2 to 100 characters, the same `plainText` rules as elsewhere).
4. **Email** is the login name, so changing it requires the **current password**, checked with `verifyPassword`
   through the argon2 gate. A wrong or missing password returns the same 400 shape as `change-password`. The email is
   trimmed and lower-cased (the database CHECK requires lower case). A taken email is a 409 `EMAIL_TAKEN`.
5. **Password** changes keep using `POST /api/v1/staff/change-password`. That endpoint already has argon2id, the
   12–200 character policy, its own limiter, session regeneration, and revocation of every other session through
   `passwordChangedAt`. `/me` calls it through the existing `auth.changePassword`. The general `PATCH` can never
   change a password.
6. **Session policy.** A name or email change keeps the current session and the others. A password change keeps
   today's policy: this session is regenerated, all others end.
7. **Guards and limits.** `requireStaff, requirePasswordChanged`, any role. CSRF as for every write. Per-staff
   limiters `account-read` (120 per 15 min) and `account-update` (20 per 15 min).
8. **Audit.** `account.update_name` and `account.update_email`, with the actor and target only. Values are never
   stored in the audit row or logged.
9. **Frame.** `/me` renders inside the caller's own dashboard (`RoleLayout`): admins see the admin sidebar,
   employees the employee sidebar, with the heartbeat still running.

## Options considered

| Question           | Chosen                    | Rejected and why                                                                               |
| ------------------ | ------------------------- | ---------------------------------------------------------------------------------------------- |
| Email change       | Current password required | Free edit: a stolen session could take over the login. Admin-only: needless work for admins.   |
| Password change    | Reuse `change-password`   | A second endpoint would duplicate policy, limiter and session handling, and could drift apart. |
| Email verification | Not now                   | Needs a token mechanism, which this milestone was told not to add. Deferred (below).           |

## Consequences

- Good: no new authentication mechanism, one password path, no privilege escalation path, audited changes.
- Bad: a 409 `EMAIL_TAKEN` tells a logged-in staff member that an address belongs to another account. This is
  unavoidable with unique logins; it needs a session plus the current password, and it is limited and audited.
- Risk: an email change is not verified. A typo becomes the new login name: the person must sign in with the
  mistyped address or ask an admin to correct it. **Deferred:** a confirmation link to the new address.
- Changing the email does not end other sessions. If the email change is a sign of a takeover, the fix is a password
  change, which does.
