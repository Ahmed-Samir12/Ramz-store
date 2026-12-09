import pino from 'pino';
import { config } from '../config.js';

// These fields are replaced with [redacted] before a log line is written.
// Add a name here whenever a new sensitive field appears in the code.
const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  'password_hash',
  'phone',
  'email',
  'national_id',
  'token',
  'secret',
  'secret_token',
  '*.password',
  '*.password_hash',
  '*.phone',
  '*.email',
  '*.national_id',
  '*.token',
  '*.secret',
  '*.secret_token',
  '*.details',
  // camelCase names used by the booking flow (T2.3): customer data and the form answers.
  'fullName',
  'customerName',
  'customerPhone',
  'customerEmail',
  'details',
  'idempotencyKey',
  'publicCode',
  '*.fullName',
  '*.customerName',
  '*.customerPhone',
  '*.customerEmail',
  '*.idempotencyKey',
  '*.publicCode',
  // Email outbox (T5.4): the address, the rendered data and the provider key.
  'toEmail',
  'to_email',
  'templateData',
  'template_data',
  'apiKey',
  '*.toEmail',
  '*.to_email',
  '*.templateData',
  '*.template_data',
  '*.apiKey',
  'clientSecret',
  'client_secret',
  '*.clientSecret',
  '*.client_secret',
  // Staff passwords in request bodies and service results (T8.1 review: these names were missing).
  'currentPassword',
  'newPassword',
  'temporaryPassword',
  'passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.temporaryPassword',
  '*.passwordHash',
];

// Prisma error messages repeat the request data (for example a phone number),
// so for Prisma errors only the type, code and field names are logged.
export function serializeError(err) {
  if (err && typeof err.name === 'string' && err.name.startsWith('PrismaClient')) {
    return {
      type: err.name,
      code: err.code,
      meta: { modelName: err.meta?.modelName, target: err.meta?.target },
      message: 'Prisma error (details withheld: the original message can contain request data)',
    };
  }
  return pino.stdSerializers.err(err);
}

export function createLogger(level, destination) {
  return pino(
    {
      level,
      base: { service: 'ramz-booking' },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: redactPaths, censor: '[redacted]' },
      serializers: { err: serializeError },
    },
    destination,
  );
}

export const logger = createLogger(config.logLevel);
