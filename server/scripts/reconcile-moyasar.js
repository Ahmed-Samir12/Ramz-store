// After a database restore: list every Moyasar payment since the backup time and compare it with our rows (T8.2).
// READ ONLY: it changes nothing here and nothing at Moyasar.
//   ramz.sh reconcile 2026-12-09T13:00:00Z        (on the VPS; the time printed by `ramz.sh backups`, minus 1 hour)
//   node scripts/reconcile-moyasar.js --since 2026-12-09T13:00:00Z
// Prints no customer data: the ticket code, amounts, statuses and Moyasar's payment id only.
// Exit code 0 = everything matches, 2 = differences to handle (runbook "Restore after a disaster").
import { prisma } from '../src/database/prisma.js';
import { compare, remoteSince } from '../src/modules/payments/reconcile.js';

const HELP = {
  MISSING_HERE_MONEY_TAKEN:
    'money taken, no row here: find the booking (Moyasar dashboard, description) and recreate or refund it',
  MISSING_HERE: 'no money taken, no row here: nothing to do',
  STATUS_DIFFERS:
    'our status is older than Moyasar: check the ticket; the reconciliation job may settle it',
  PARTLY_REFUNDED: 'partly refunded at Moyasar: handle by hand (ADR-034)',
  NOT_OURS: 'not created by this system (no payment id in the description): ignore or check',
  OK: '',
};

const arg = process.argv.indexOf('--since');
const since = new Date(arg > -1 ? process.argv[arg + 1] : NaN);
if (Number.isNaN(since.getTime())) {
  console.error('usage: node scripts/reconcile-moyasar.js --since 2026-12-09T13:00:00Z');
  process.exit(1);
}

try {
  const { payments, complete } = await remoteSince(since);
  const rows = await prisma.payment.findMany({
    where: {
      OR: [
        { gatewayId: { in: payments.map((p) => p.id) } },
        { id: { in: payments.map((p) => p.paymentId).filter(Boolean) } },
      ],
    },
    select: { id: true, gatewayId: true, status: true, ticket: { select: { publicCode: true } } },
  });
  const local = rows.map((r) => ({ ...r, publicCode: r.ticket.publicCode }));
  const lines = compare(payments, local);

  console.log(
    `Moyasar payments since ${since.toISOString()}: ${payments.length}${complete ? '' : ' (INCOMPLETE: page limit reached)'}`,
  );
  const problems = lines.filter((l) => l.kind !== 'OK' && l.kind !== 'MISSING_HERE');
  for (const l of lines) {
    if (l.kind === 'OK') continue;
    console.log(
      [
        l.kind,
        l.createdAt.toISOString(),
        l.gatewayId,
        `${(l.amount / 100).toFixed(2)} ${l.currency}`,
        `moyasar=${l.moyasarStatus}`,
        `ours=${l.ourStatus ?? '-'}`,
        l.publicCode ?? '-',
        HELP[l.kind],
      ].join(' | '),
    );
  }
  console.log(
    `OK: ${lines.length - lines.filter((l) => l.kind !== 'OK').length}, to handle: ${problems.length}`,
  );
  process.exitCode = problems.length || !complete ? 2 : 0;
} catch (err) {
  console.error(`reconciliation failed: ${err.message}`); // GatewayError never carries a response body
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
