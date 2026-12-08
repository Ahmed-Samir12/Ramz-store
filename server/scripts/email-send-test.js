// Sends ONE fake customer email through the real worker code and the SMTP transport (ADR-044), then prints what the
// outbox row became. Development only: the email lands in your Mailtrap inbox, never in a real one. Needs SMTP_HOST,
// SMTP_USER, SMTP_PASS and EMAIL_FROM in server/.env (docs/runbook.md, "Emails in development").
//
//   npm run email:send-test -- --to anyone@example.com [--kind BOOKING_CONFIRMED|TICKET_TIMED_OUT|TICKET_REFUNDED]
//   npm run email:send-test -- --again 42      (sends row 42 again)
import { parseArgs } from 'node:util';
import { config } from '../src/config.js';
import { prisma } from '../src/database/prisma.js';
import * as repo from '../src/modules/notifications/email.repository.js';
import { attemptEmail } from '../src/modules/notifications/email.service.js';
import { KINDS, sampleData } from './email-samples.js';

const { values } = parseArgs({
  options: { to: { type: 'string' }, kind: { type: 'string' }, again: { type: 'string' } },
});

function stop(message) {
  console.error(message);
  process.exitCode = 1;
}

async function main() {
  if (config.isProduction) return stop('Refused: never run the send test in production.');
  if (!config.email.enabled)
    return stop('Set SMTP_HOST, SMTP_USER, SMTP_PASS and EMAIL_FROM in server/.env first.');

  let id;
  if (values.again) {
    id = Number(values.again);
    // Only rows this script created (no ticket) can be sent again.
    if ((await repo.resetTestEmail(id)) !== 1) return stop(`Row ${id} is not a test email.`);
  } else {
    const kind = values.kind ?? 'BOOKING_CONFIRMED';
    if (!KINDS.includes(kind)) return stop(`--kind must be one of ${KINDS.join(', ')}`);
    if (!values.to) return stop('--to <address> is required');
    id = await repo.insertTestEmail({ kind, toEmail: values.to, templateData: sampleData(kind) });
  }

  const claim = await repo.claimById(id);
  if (!claim) return stop(`Row ${id} cannot be claimed (not pending, or attempts used up).`);
  const outcome = await attemptEmail(claim);
  const row = await repo.readOutboxRow(id);
  console.log({
    outboxId: id,
    outcome: outcome.result,
    ...row,
  });
  if (row.status === 'SENT')
    console.log('Open your Mailtrap inbox (Email Testing -> Inboxes) to see it.');
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
