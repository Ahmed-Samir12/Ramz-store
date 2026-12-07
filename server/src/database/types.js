// @ts-check
// Review Q4 (ADR-042): JSDoc types shared by the type-checked repositories (tsconfig.json). Types only: this file
// exports nothing at run time.

/** @typedef {typeof import('./prisma.js').prisma} AppClient The app's one Prisma client. */
/** @typedef {import('../generated/prisma/client.ts').Prisma.TransactionClient} Tx The `tx` of runInTransaction. */
/** @typedef {AppClient | Tx} Db Every repository function takes either the client or a transaction. */

/** @typedef {'SYSTEM' | 'EMPLOYEE' | 'ADMIN' | 'CUSTOMER'} ActorType */
/** @typedef {{ type: ActorType, id: number | null }} Actor Who caused a ticket event (ticket_events.actor_*). */
/**
 * @typedef {import('../generated/prisma/client.ts').Prisma.InputJsonObject} EventData ticket_events.data: ids, amounts
 *   and codes, never customer data.
 */

export {};
