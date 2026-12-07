# Employee availability and automatic assignment

Decision record: [ADR-009](adr/0009-employee-availability-and-auto-assignment.md).

## Fields

- `employees.availability_pref`: `available` or `away`, set by the employee with a toggle.
- `employees.last_seen_at`: updated by a heartbeat every 60 seconds while the employee dashboard is open.
- `employees.max_open_tickets`: capacity, default 3, editable by an admin.
- `employees.last_assigned_at`: used for fairness.
- Open ticket count: **derived by query**, never stored.

An employee is **online** when the account is active, the preference is `available`, and `last_seen_at` is within the last 3 minutes.

## Status shown

| Status      | Rule                                                                  |
| ----------- | --------------------------------------------------------------------- |
| Idle        | online and 0 open tickets                                             |
| Busy        | online and open tickets between 1 and capacity minus 1                |
| At capacity | online and open tickets at or above capacity                          |
| Away        | preference is `away`                                                  |
| Offline     | no heartbeat for 3 minutes (checked first, so it also wins over Away) |

## Algorithm

1. Triggers: payment confirmed, an employee comes online, an employee completes a ticket (`POST /staff/tickets/:code/complete`, after the commit), a deadline timeout that frees an employee, and a job once a minute.
2. Open a transaction and take `pg_advisory_xact_lock` on the branch id. This serializes assignment within a branch.
3. Load the unassigned paid tickets of that branch, oldest first (or just the triggering ticket).
4. Candidates: active employees of that branch who are online and have fewer open tickets than their capacity.
5. Rank by open tickets ascending (idle first), then `last_assigned_at` ascending, then employee id.
6. Update the ticket (`employee_id`, status `assigned`, `assigned_at`), update the employee's `last_assigned_at`, insert an `assigned` event recording the open count at that moment, commit.
7. No candidate: the ticket stays `paid_unassigned`, the deadline keeps running, and an admin alert fires after 15 minutes.

## Edge cases

- Employee goes away or offline while holding tickets: tickets stay with them, the admin sees a warning, the deadline is unchanged.
- Employee deactivated: an admin must reassign open tickets first; the admin screen blocks deactivation until then.
- Admin reassignment (`POST /admin/tickets/:ticketId/reassign`, ADR-037): requires a reason code, keeps the original `due_at`, is written to the event log and the audit log. Only `ASSIGNED` and `IN_PROGRESS` tickets before their deadline, only to an active employee of the same branch; an `IN_PROGRESS` ticket goes back to `ASSIGNED`. A full target is allowed with a warning.
- Everyone at capacity or away: tickets wait and are assigned as soon as capacity frees up or someone comes online.
- Two payments at the same instant: the advisory lock makes them assign one after the other, so capacity is never exceeded.
- Timeout while unassigned: the note says "unassigned" and the client is refunded as usual.
