import { readFileSync } from 'node:fs';
import express from 'express';

// Apple Pay domain verification (ADR-064). Moyasar's dashboard (Settings, Apple Pay Domains) gives a file per hostname;
// Apple fetches it from https://<exact host>/.well-known/apple-developer-merchantid-domain-association, with no
// extension. The React fallback would otherwise answer that URL with index.html and the verification would fail.
//
// - The file is read ONCE at start-up (env APPLE_PAY_DOMAIN_ASSOCIATION_FILE): a wrong path stops the server with a
//   clear error instead of failing silently when Apple checks. Without the setting the URL is a normal 404.
// - It is public by design (Apple must read it without a session): no session, no CSRF, no personal data.
export const APPLE_PAY_DOMAIN_PATH = '/.well-known/apple-developer-merchantid-domain-association';
const MAX_BYTES = 64 * 1024; // the real file is a few kB; anything larger is not that file

export function applePayDomainRouter(filePath) {
  const router = express.Router();
  if (!filePath) return router;

  let content;
  try {
    content = readFileSync(filePath);
  } catch {
    throw new Error(`APPLE_PAY_DOMAIN_ASSOCIATION_FILE cannot be read: ${filePath}`);
  }
  if (content.length === 0 || content.length > MAX_BYTES) {
    throw new Error(
      'APPLE_PAY_DOMAIN_ASSOCIATION_FILE is empty or too large to be the association file',
    );
  }

  router.get(APPLE_PAY_DOMAIN_PATH, (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(content);
  });
  return router;
}
