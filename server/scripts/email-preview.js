// Renders the three customer emails to files you can open in a browser. No database, no network, no Resend account.
//   npm run email:preview            -> server/email-preview/<kind>.html and .txt
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../src/modules/notifications/email.templates.js';
import { KINDS, sampleData } from './email-samples.js';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'email-preview');
mkdirSync(out, { recursive: true });

for (const kind of KINDS) {
  const email = render(kind, sampleData(kind), { trackUrl: 'http://localhost:5173/track' });
  const base = path.join(out, kind.toLowerCase());
  writeFileSync(`${base}.html`, email.html);
  writeFileSync(`${base}.txt`, `Subject: ${email.subject}\n\n${email.text}\n`);
  console.log(`${kind}: ${base}.html  (subject: ${email.subject})`);
}
