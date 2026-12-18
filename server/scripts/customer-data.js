// A customer's privacy request (T8.4, ADR-055; runbook "Customer data requests"). On the VPS:
//   sudo ./ramz.sh customer-data export RZ-ABCD2345 admin@ramz.example > customer-RZ-ABCD2345.json
//   sudo ./ramz.sh customer-data erase  RZ-ABCD2345 admin@ramz.example          (shows what would be erased)
//   sudo ./ramz.sh customer-data erase  RZ-ABCD2345 admin@ramz.example --yes    (erases)
// The phone number is ASKED, not passed as an argument: arguments end up in the shell history. Questions and
// messages go to stderr, so `> file` captures only the export.
import readline from 'node:readline';
import { prisma } from '../src/database/prisma.js';
import {
  eraseCustomerData,
  exportCustomerData,
} from '../src/modules/privacy/customer-data.service.js';

const [action, code, staffEmail, ...flags] = process.argv.slice(2);
const say = (text) => process.stderr.write(`${text}\n`);

function askPhone() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) =>
    rl.question('Phone number used for this booking: ', (answer) => {
      rl.close();
      resolve(answer.trim());
    }),
  );
}

if (!['export', 'erase'].includes(action) || !code || !staffEmail) {
  say(
    'usage: node scripts/customer-data.js export|erase <ticket code or SR- request reference> <your admin email> [--yes]',
  );
  process.exit(1);
}

try {
  const phone = await askPhone();
  if (action === 'export') {
    const data = await exportCustomerData({ code, phone, staffEmail });
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    say(
      `exported ${data.tickets.length} ticket(s), ${data.monthlyAgreements.length} agreement(s), ${data.serviceRequests.length} service request(s); audit row written`,
    );
  } else {
    const confirm = flags.includes('--yes');
    const result = await eraseCustomerData({ code, phone, staffEmail, confirm });
    say(`tickets: ${result.tickets.join(', ') || 'none'}`);
    say(`monthly agreements: ${result.monthlyAgreements.join(', ') || 'none'}`);
    say(`service requests: ${result.serviceRequests.join(', ') || 'none'}`);
    say(
      result.erased
        ? 'ERASED: names, phones, emails, form answers and request descriptions removed; audit row written.'
        : 'Nothing changed. Run again with --yes to erase the personal data above.',
    );
  }
} catch (err) {
  if (err.code === 'CUSTOMER_HAS_OPEN_RECORDS') {
    say(`refused: still open: ${err.details.blocking.join(', ')}. Finish or cancel them first.`);
  } else if (err.code === 'NO_MATCH') {
    say('refused: this code and phone do not match a booking (or its data was already removed).');
  } else if (err.code === 'NOT_AN_ADMIN') {
    say('refused: that email is not an active admin account.');
  } else {
    say(`failed: ${err.code ?? err.name}`); // never the message: it could hold customer data
  }
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
