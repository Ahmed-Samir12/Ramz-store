// Reads the settings from the environment (the .env file) and checks them.
// If something is missing or wrong, the server refuses to start and says which setting to fix.
import { existsSync } from 'node:fs';

if (existsSync('.env')) {
  process.loadEnvFile();
}

import { z } from 'zod';

export const MOYASAR_REAL_API = 'https://api.moyasar.com/v1';

// The Moyasar form methods this system supports (ADR-064). mada is NOT a method: it is a card network inside
// `creditcard` (supported_networks). samsungpay is left out on purpose (not requested, not reviewed).
export const PAYMENT_METHODS = Object.freeze(['creditcard', 'applepay', 'stcpay']);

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
    // Only during a rotation (runbook "Rotating secrets", ADR-051): the old value keeps existing cookies and tokens
    // valid for one session lifetime while the new one signs everything new. Remove it after 8 hours.
    SESSION_SECRET_PREVIOUS: z.string().min(32, 'must be at least 32 characters').optional(),
    CSRF_SECRET_PREVIOUS: z.string().min(32, 'must be at least 32 characters').optional(),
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
    // Load tests only (T8.5, ADR-056): a fake Moyasar API. Accepted values are the real API or a host ending in
    // `.test` (a reserved name that can never exist on the internet), and never together with a live key.
    MOYASAR_API_BASE: z.url().optional(),
    // Payment methods shown on the pay page (ADR-064), comma separated: creditcard (mada, Visa, Mastercard),
    // applepay, stcpay. Default creditcard. Enable applepay or stcpay ONLY after Moyasar activated it on the account
    // (and, for Apple Pay, the exact hostname is registered): the page must never offer what cannot be paid.
    MOYASAR_METHODS: z
      .string()
      .default('creditcard')
      .transform((value, ctx) => {
        const list = value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        const unknown = list.filter((item) => !PAYMENT_METHODS.includes(item));
        if (list.length === 0 || unknown.length > 0 || new Set(list).size !== list.length) {
          ctx.addIssue({
            code: 'custom',
            message: `must be a comma-separated list of ${PAYMENT_METHODS.join(', ')} without repeats`,
          });
          return z.NEVER;
        }
        return list;
      }),
    // The merchant name in the Apple Pay sheet. Moyasar's form accepts English (printable ASCII) only.
    MOYASAR_APPLE_PAY_LABEL: z
      .string()
      .regex(/^[\x20-\x7E]{2,64}$/, 'must be 2-64 English characters (printable ASCII)')
      .optional(),
    // The domain association file downloaded from Moyasar's dashboard (Settings, Apple Pay Domains), served at
    // /.well-known/apple-developer-merchantid-domain-association. Required in production with applepay.
    APPLE_PAY_DOMAIN_ASSOCIATION_FILE: z.string().min(1).optional(),
    // Resend (M5, ADR-040): PRODUCTION only (ADR-044). Optional: without both, the email worker does not start and
    // emails wait in the outbox. Ignored outside production.
    RESEND_API_KEY: z
      .string()
      .regex(/^re_[A-Za-z0-9_]{8,200}$/, 'must be a Resend API key (re_...)')
      .optional(),
    // "Name <address>" or a bare address. In production on a domain verified in Resend (SPF/DKIM, docs/runbook.md).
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
    // SMTP: DEVELOPMENT only (ADR-044), for an email sandbox such as Mailtrap, which catches every email so nothing
    // reaches a real customer. Refused in production. Without SMTP_HOST (or EMAIL_FROM) the email worker does not start.
    SMTP_HOST: z
      .string()
      .max(253)
      .regex(/^[A-Za-z0-9.-]+$/, 'must be a host name')
      .optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(2525),
    SMTP_USER: z.string().min(1).max(200).optional(),
    SMTP_PASS: z.string().min(1).max(200).optional(),

    // Alerts (T8.3, ADR-054). Every channel is optional: without one, alerts are only logged (level error,
    // event "alert"). The bot token and the heartbeat URL are secrets.
    ALERT_TELEGRAM_BOT_TOKEN: z
      .string()
      .regex(/^\d{5,}:[A-Za-z0-9_-]{30,}$/, 'must look like 123456:ABC... (from @BotFather)')
      .optional(),
    ALERT_TELEGRAM_CHAT_ID: z
      .string()
      .regex(/^-?\d{1,20}$/, 'must be the numeric chat id')
      .optional(),
    ALERT_EMAIL_TO: z.email().max(254).optional(),
    // Dead-man's switch: an outside monitor this app calls after every alert check. If the calls stop, it alerts.
    ALERT_HEARTBEAT_URL: z.url().optional(),
    // What the container can see of the host (compose mounts the backups volume read-only at /backups).
    ALERT_BACKUP_STATUS_FILE: z.string().min(1).optional(),
    ALERT_DISK_PATH: z.string().min(1).optional(),
    // Host that serves our certificate inside the Docker network (nginx): the app reads its expiry date.
    ALERT_TLS_HOST: z
      .string()
      .regex(/^[A-Za-z0-9.-]{1,253}$/)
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
    for (const name of ['SESSION_SECRET', 'CSRF_SECRET']) {
      const previous = env[`${name}_PREVIOUS`];
      if (previous && previous === env[name]) {
        ctx.addIssue({
          code: 'custom',
          path: [`${name}_PREVIOUS`],
          message: `must differ from ${name} (it is the value being replaced)`,
        });
      }
    }
    if (env.NODE_ENV === 'production') {
      // Behind Nginx (ADR-048) the app must trust exactly the proxy hops. With 0, express-session never sets the
      // Secure cookie (every login silently fails) and every visitor shares the proxy's rate-limit bucket. Fail, do
      // not warn (review finding, T8.1).
      if (env.TRUST_PROXY < 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['TRUST_PROXY'],
          message: 'must be the number of proxy hops (1 behind Nginx) in production',
        });
      }
      // Production Redis holds sessions: it must require a password (ADR-048).
      if (!/^rediss?:\/\/[^@/]*:[^@/]+@/.test(env.REDIS_URL)) {
        ctx.addIssue({
          code: 'custom',
          path: ['REDIS_URL'],
          message: 'must include a password in production (redis://:password@host:6379)',
        });
      }
      if (!env.BASE_URL.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['BASE_URL'],
          message: 'must use https in production',
        });
      }
      for (const name of ['SESSION_SECRET', 'CSRF_SECRET']) {
        if (env[name].includes('change-me') || env[name].includes('REPLACE')) {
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

    // Emails (ADR-044): Resend in production, SMTP (Mailtrap) everywhere else.
    if (env.NODE_ENV === 'production') {
      if (Boolean(env.RESEND_API_KEY) !== Boolean(env.EMAIL_FROM)) {
        const missing = env.RESEND_API_KEY ? 'EMAIL_FROM' : 'RESEND_API_KEY';
        ctx.addIssue({
          code: 'custom',
          path: [missing],
          message: 'RESEND_API_KEY and EMAIL_FROM go together',
        });
      }
      if (env.SMTP_HOST) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_HOST'],
          message: 'is for development only: production sends through Resend',
        });
      }
    }
    if (Boolean(env.ALERT_TELEGRAM_BOT_TOKEN) !== Boolean(env.ALERT_TELEGRAM_CHAT_ID)) {
      ctx.addIssue({
        code: 'custom',
        path: [
          env.ALERT_TELEGRAM_BOT_TOKEN ? 'ALERT_TELEGRAM_CHAT_ID' : 'ALERT_TELEGRAM_BOT_TOKEN',
        ],
        message: 'ALERT_TELEGRAM_BOT_TOKEN and ALERT_TELEGRAM_CHAT_ID go together',
      });
    }
    if (
      env.NODE_ENV === 'production' &&
      env.ALERT_HEARTBEAT_URL &&
      !env.ALERT_HEARTBEAT_URL.startsWith('https://')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['ALERT_HEARTBEAT_URL'],
        message: 'must use https in production',
      });
    }
    if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASS)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.SMTP_USER ? 'SMTP_PASS' : 'SMTP_USER'],
        message: 'SMTP_USER and SMTP_PASS go together',
      });
    }

    if (env.MOYASAR_API_BASE && env.MOYASAR_API_BASE !== MOYASAR_REAL_API) {
      const host = new URL(env.MOYASAR_API_BASE).hostname;
      if (!host.endsWith('.test')) {
        ctx.addIssue({
          code: 'custom',
          path: ['MOYASAR_API_BASE'],
          message: `must be ${MOYASAR_REAL_API} or a fake on a .test host (load tests)`,
        });
      } else if (env.MOYASAR_SECRET_KEY?.startsWith('sk_live_')) {
        ctx.addIssue({
          code: 'custom',
          path: ['MOYASAR_API_BASE'],
          message: 'a fake Moyasar API is never used with a live key',
        });
      }
    }

    // Apple Pay (ADR-064): the sheet needs a merchant label, and production must serve the domain association file
    // Moyasar gave for this hostname (without it Apple refuses the domain and the button never works).
    if (env.MOYASAR_METHODS?.includes('applepay')) {
      if (!env.MOYASAR_APPLE_PAY_LABEL) {
        ctx.addIssue({
          code: 'custom',
          path: ['MOYASAR_APPLE_PAY_LABEL'],
          message: 'is required when MOYASAR_METHODS includes applepay',
        });
      }
      if (env.NODE_ENV === 'production' && !env.APPLE_PAY_DOMAIN_ASSOCIATION_FILE) {
        ctx.addIssue({
          code: 'custom',
          path: ['APPLE_PAY_DOMAIN_ASSOCIATION_FILE'],
          message: 'is required in production when MOYASAR_METHODS includes applepay',
        });
      }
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
