# ADR-022: Admin-provisioned staff accounts

- **Status:** Accepted, 2026-11-22.
- **Decision:** There is no public registration. Employees are created by an admin (`POST /api/admin/employees`) with a server-generated one-time password, shown once and stored only as an argon2id hash. The account has `mustChangePassword = true`: until the employee changes it, `requirePasswordChanged` blocks every staff route except change-password, `me` and logout. Admin accounts are created only from the command line and are not manageable through the API. A password change or reset sets `passwordChangedAt`, which invalidates every older session. Every change writes an `audit_log` row in the same transaction.
- **Pros:** no public attack surface; an admin cannot pick a weak password; a stolen admin session cannot create admins or lock out the last admin; a leaked temporary password dies at the first change.
- **Cons:** the admin sees the password once and may pass it on insecurely; admin recovery needs server access; CLI actions are not in the audit log.
- **What can go wrong:** a future staff route forgets `requirePasswordChanged`, so a temporary password works there; the assignment code (T4.4) assigns to an employee being deactivated.
- **Revisit when:** more than ~30 staff or high turnover (move to emailed invite links, needs M5), or when audit of CLI actions is required.
