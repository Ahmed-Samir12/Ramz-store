// Sends ONE fake customer email through the real worker code and the real Resend adapter, then prints what the outbox
// row became. Development and staging only. Needs RESEND_API_KEY and EMAIL_FROM in .env.
//
//   npm run email:send-test -- --to you@example.com [--kind BOOKING_CONFIRMED|TICKET_TIMED_OUT|TICKET_REFUNDED]
//   npm run email:send-test -- --again 42      (sends row 42 again: same idempotency key, Resend must NOT send twice)
//
// Without a verified domain, Resend only accepts EMAIL_FROM=onboarding@resend.dev and only delivers to the address of
// your Resend account (and to its test addresses delivered@ / bounced@ / complained@resend.dev).
import { parseArgs } from 'node:util';
import { config } from '../src/config.js';
import { prisma } from '../src/database/prisma.js';
import * as repo from '../src/modules/notifications/email.repository.js';
import { attemptEmail } from '../src/modules/notifications/email.service.js';
import { KINDS, SAMPLE_DATA } from './email-samples.js';

const { values } = parseArgs({
  options: { to: { type: 'string' }, kind: { type: 'string' }, again: { type: 'string' } },
});

function stop(message) {
  console.error(message);
  process.exitCode = 1;
}

async function main() {
  if (config.isProduction) return stop('Refused: never run the send test in production.');
  if (!config.email.enabled) return stop('Set RESEND_API_KEY and EMAIL_FROM in server/.env first.');

  let id;
  if (values.again) {
    id = Number(values.again);
    // Only rows this script created (no ticket) can be sent again.
    if ((await repo.resetTestEmail(id)) !== 1) return stop(`Row ${id} is not a test email.`);
  } else {
    const kind = values.kind ?? 'BOOKING_CONFIRMED';
    if (!KINDS.includes(kind)) return stop(`--kind must be one of ${KINDS.join(', ')}`);
    if (!values.to) return stop('--to <address> is required');
    id = await repo.insertTestEmail({ kind, toEmail: values.to, templateData: SAMPLE_DATA });
  }

  const claim = await repo.claimById(id);
  if (!claim) return stop(`Row ${id} cannot be claimed (not pending, or attempts used up).`);
  const outcome = await attemptEmail(claim);
  const row = await repo.readOutboxRow(id);
  console.log({
    outboxId: id,
    outcome: outcome.result,
    ...row,
    idempotencyKey: `ramz-email-${id}`,
  });
  if (row.status === 'SENT')
    console.log('Check the inbox and the Resend dashboard (Emails, filter by tag outbox_id).');
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
