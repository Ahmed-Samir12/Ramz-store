// Sends a SIGNED fake Resend event to your running server, the way Resend (Svix) would. Tests the bounce/complaint path
// without a public URL. Development and staging only. Needs RESEND_WEBHOOK_SECRET in .env (any whsec_ value you made
// up works locally; generate one with:
//   node -e "console.log('whsec_' + require('crypto').randomBytes(24).toString('base64'))"
//
//   npm run email:webhook-test -- --outbox 42 [--type bounced|complained|transient] [--url http://localhost:3000]
import { createHmac, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { config } from '../src/config.js';
import { prisma } from '../src/database/prisma.js';
import { readOutboxRow } from '../src/modules/notifications/email.repository.js';

const { values } = parseArgs({
  options: { outbox: { type: 'string' }, type: { type: 'string' }, url: { type: 'string' } },
});

const EVENTS = {
  bounced: (emailId) => ({
    type: 'email.bounced',
    data: { email_id: emailId, bounce: { type: 'Permanent', subType: 'General' } },
  }),
  transient: (emailId) => ({
    type: 'email.bounced',
    data: { email_id: emailId, bounce: { type: 'Transient', subType: 'MailboxFull' } },
  }),
  complained: (emailId) => ({ type: 'email.complained', data: { email_id: emailId } }),
};

async function main() {
  if (config.isProduction) throw new Error('Refused: never run the webhook test in production.');
  const secret = config.email.webhookSecret;
  if (!secret)
    throw new Error('Set RESEND_WEBHOOK_SECRET in server/.env (and restart the server).');
  const make = EVENTS[values.type ?? 'bounced'];
  if (!make) throw new Error(`--type must be one of ${Object.keys(EVENTS).join(', ')}`);

  const row = await readOutboxRow(Number(values.outbox));
  if (!row?.providerMessageId)
    throw new Error('--outbox must be a SENT row that has a provider message id.');

  const body = JSON.stringify({
    created_at: new Date().toISOString(),
    ...make(row.providerMessageId),
  });
  const id = `msg_${randomUUID().replaceAll('-', '')}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');

  const url = `${values.url ?? `http://localhost:${config.port}`}/webhooks/resend`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': `v1,${signature}`,
    },
    body,
  });
  console.log(`${res.status} ${await res.text()}`);
  console.log(
    'Then: admin -> "إبلاغ العملاء" -> "عناوين بريد لا نرسل إليها", or SELECT * FROM email_suppressions;',
  );
}

try {
  await main();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
