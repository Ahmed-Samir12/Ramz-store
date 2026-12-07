// Reads the settings from the environment (the .env file) and checks them.
// If something is missing or wrong, the server refuses to start and says which setting to fix.
import { existsSync } from 'node:fs';

if (existsSync('.env')) {
  process.loadEnvFile();
}

import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    BASE_URL: z.url(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must start with postgres://'),
    DATABASE_SSL: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    REDIS_URL: z.string().regex(/^rediss?:\/\//, 'must start with redis://'),
    SESSION_SECRET: z.string().min(32, 'must be at least 32 characters'),
    CSRF_SECRET: z.string().min(32, 'must be at least 32 characters'),
    CLIENT_DIST_DIR: z.string().min(1).optional(), // folder of the built React app
    // Moyasar (M3). Optional so development and tests start without them; all three go together.
    MOYASAR_PUBLISHABLE_KEY: z
      .string()
      .regex(/^pk_(test|live)_[A-Za-z0-9]+$/, 'must start with pk_test_ or pk_live_')
      .optional(),
    MOYASAR_SECRET_KEY: z
      .string()
      .regex(/^sk_(test|live)_[A-Za-z0-9]+$/, 'must start with sk_test_ or sk_live_')
      .optional(),
    MOYASAR_WEBHOOK_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
    // Live keys stay blocked in production until the refund worker (T4.10) exists. Set deliberately.
    MOYASAR_ALLOW_LIVE: z.enum(['true', 'false']).optional(),
    // Resend (M5, ADR-040). Optional: without both, the email worker does not start and emails wait in the outbox.
    RESEND_API_KEY: z
      .string()
      .regex(/^re_[A-Za-z0-9_]{8,200}$/, 'must be a Resend API key (re_...)')
      .optional(),
    // "Name <address>" or a bare address, on a domain verified in Resend (SPF/DKIM, see docs/runbook.md).
    EMAIL_FROM: z
      .string()
      .max(200)
      .regex(
        /^(?:[^<>\r\n"]{1,80} <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/,
        'must be "Name <address>" or an address',
      )
      .optional(),
    // Optional reply address for customer emails (a mailbox someone reads). A bare address.
    EMAIL_REPLY_TO: z
      .string()
      .max(254)
      .regex(/^[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,]+$/, 'must be one email address')
      .optional(),
    // Resend webhook signing secret (Svix format, "whsec_" + base64). Without it the bounce webhook answers 401.
    RESEND_WEBHOOK_SECRET: z
      .string()
      .regex(/^whsec_[A-Za-z0-9+/]{16,200}={0,2}$/, 'must be the Resend signing secret (whsec_...)')
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (env.SESSION_SECRET === env.CSRF_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CSRF_SECRET'],
        message: 'must be different from SESSION_SECRET',
      });
    }
    if (env.NODE_ENV === 'production') {
      if (!env.BASE_URL.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['BASE_URL'],
          message: 'must use https in production',
        });
      }
      for (const name of ['SESSION_SECRET', 'CSRF_SECRET']) {
        if (env[name].includes('change-me')) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'still has the placeholder value',
          });
        }
      }
    }

    const moyasar = ['MOYASAR_PUBLISHABLE_KEY', 'MOYASAR_SECRET_KEY', 'MOYASAR_WEBHOOK_SECRET'];
    const present = moyasar.filter((name) => env[name]);
    if (present.length > 0 && present.length < moyasar.length) {
      for (const name of moyasar) {
        if (!env[name]) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'is required with the other Moyasar settings',
          });
        }
      }
    }
    if (env.MOYASAR_PUBLISHABLE_KEY && env.MOYASAR_SECRET_KEY) {
      const mode = (key) => key.split('_')[1];
      if (mode(env.MOYASAR_PUBLISHABLE_KEY) !== mode(env.MOYASAR_SECRET_KEY)) {
        ctx.addIssue({
          code: 'custom',
          path: ['MOYASAR_SECRET_KEY'],
          message: 'test and live keys are mixed',
        });
      }
    }

    if (Boolean(env.RESEND_API_KEY) !== Boolean(env.EMAIL_FROM)) {
      const missing = env.RESEND_API_KEY ? 'EMAIL_FROM' : 'RESEND_API_KEY';
      ctx.addIssue({
        code: 'custom',
        path: [missing],
        message: 'RESEND_API_KEY and EMAIL_FROM go together',
      });
    }

    if (
      env.NODE_ENV === 'production' &&
      env.MOYASAR_SECRET_KEY?.startsWith('sk_live_') &&
      env.MOYASAR_ALLOW_LIVE !== 'true'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MOYASAR_ALLOW_LIVE'],
        message:
          'live Moyasar keys are blocked until the refund worker (T4.10) is done: set true on purpose',
      });
    }
  });

// Checks a set of settings. Throws an error that lists the problems (never the secret values).
export function parseEnv(source) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}

// The checked settings of this running process.
let env;
try {
  env = parseEnv(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
export { env };
