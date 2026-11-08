# Requirements

## Purpose and scope

The client runs an electronic services office with 3 physical branches. This platform lets clients book and pay for a service online and collect it at the branch they chose. **The system does not perform the services**: it books, charges, tracks, enforces a deadline and notifies. Staff do the work at the branch.

In scope for v1: a store with 4 categories (Student, Individual, Institutional, Corporate) and sub-services; a read-only AI assistant; a booking form per service with branch choice and a ticket code; payment through Moyasar; automatic assignment to an available employee; a 24-hour deadline with automatic refund; employee and admin dashboards; manual WhatsApp notification on completion; email notices for timeouts and refunds.

Out of scope for v1: performing government services online, collecting government credentials, online delivery of results, mobile apps, customer accounts, coupons and loyalty, e-invoicing, automatic WhatsApp.

## Glossary

| Term          | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| Ticket        | One booking of one service by one client, with a public code such as `RZ-7K3M9Q` |
| Branch        | One of the 3 physical locations                                                  |
| Open ticket   | A ticket in status `assigned` or `in_progress`                                   |
| Idle ticket   | Assigned to an employee but not started (`assigned`)                             |
| Idle employee | Online employee with zero open tickets                                           |
| Deadline      | `due_at`: 24 hours after payment is confirmed                                    |

## Functional requirements

- FR-01 The home page shows the 4 categories; each lists its sub-services.
- FR-02 Each service page shows description, price, required documents and the AI chat widget.
- FR-03 The AI answers questions about services, prices, requirements and branches. It cannot create, change or pay for anything.
- FR-04 Choosing a service opens a booking form generated from that service's form definition.
- FR-05 The client picks one of the 3 branches.
- FR-06 Submitting the form creates an unpaid ticket with a public code and the service name, then redirects to payment.
- FR-07 After payment is confirmed the ticket becomes paid and is assigned to an employee of the chosen branch.
- FR-08 Employees see their assigned tickets with a countdown to the deadline.
- FR-09 If a ticket is not completed within 24 hours of payment, it is marked timed out with the employee name and ID in a note, the client is refunded automatically, and the client is emailed.
- FR-10 When a ticket is completed the employee sends the client a WhatsApp message manually; the system prepares the message and records who notified the client and when.
- FR-11 Each employee has an overview page with open tickets and personal stats.
- FR-12 Each employee has an availability status and open-ticket count that drive assignment and are visible to admins.
- FR-13 The admin dashboard shows overall stats, employee performance and live availability.
- FR-14 Admins manage categories, services, branches and employees, and can reassign tickets.
- FR-15 Clients can track a ticket with its code and phone number.
