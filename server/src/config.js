// The settings the rest of the code uses, built from the checked environment (env.js).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOYASAR_REAL_API, env, parseEnv } from './env.js';

const serverFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function buildConfig(values) {
  const isProduction = values.NODE_ENV === 'production';
  return {
    env: values.NODE_ENV,
    isProduction,
    isTest: values.NODE_ENV === 'test',
    port: values.PORT,
    baseUrl: values.BASE_URL,
    logLevel: values.LOG_LEVEL,
    trustProxy: values.TRUST_PROXY,
    databaseUrl: values.DATABASE_URL,
    databaseSsl: values.DATABASE_SSL,
    redisUrl: values.REDIS_URL,
    // The first secret signs, every secret verifies (rotation without logging everyone out, ADR-051).
    sessionSecrets: [
      values.SESSION_SECRET,
      ...(values.SESSION_SECRET_PREVIOUS ? [values.SESSION_SECRET_PREVIOUS] : []),
    ],
    csrfSecrets: [
      values.CSRF_SECRET,
      ...(values.CSRF_SECRET_PREVIOUS ? [values.CSRF_SECRET_PREVIOUS] : []),
    ],
    clientDistDir: values.CLIENT_DIST_DIR
      ? path.resolve(values.CLIENT_DIST_DIR)
      : path.resolve(serverFolder, '..', 'client', 'dist'),
    // In production the cookie names start with __Host-, which makes browsers insist on Secure cookies.
    cookies: {
      secure: isProduction,
      sessionName: isProduction ? '__Host-rz.sid' : 'rz.sid',
      csrfName: isProduction ? '__Host-rz.csrf' : 'rz.csrf',
    },
    loginThrottle: {
      maxPerAccountAndIp: 5,
      maxPerAccount: 15,
      maxPerIp: 30,
      windowMs: 15 * 60 * 1000,
    },

    moyasar: {
      enabled: Boolean(values.MOYASAR_SECRET_KEY),
      live: values.MOYASAR_SECRET_KEY?.startsWith('sk_live_') ?? false,
      publishableKey: values.MOYASAR_PUBLISHABLE_KEY ?? null,
      secretKey: values.MOYASAR_SECRET_KEY ?? null,
      webhookSecret: values.MOYASAR_WEBHOOK_SECRET ?? null,
      apiBase: values.MOYASAR_API_BASE ?? MOYASAR_REAL_API, // a .test fake only in load tests (ADR-056)
      // ADR-064: what the pay page offers. Public values only (they go to the browser with the publishable key).
      methods: values.MOYASAR_METHODS ?? ['creditcard'],
      applePayLabel: values.MOYASAR_APPLE_PAY_LABEL ?? null,
      applePayDomainFile: values.APPLE_PAY_DOMAIN_ASSOCIATION_FILE
        ? path.resolve(values.APPLE_PAY_DOMAIN_ASSOCIATION_FILE)
        : null,
    },

    // Customer emails (M5, ADR-040, ADR-044). Resend in production, SMTP (Mailtrap) in development and tests. Off
    // until the transport's settings and EMAIL_FROM exist; the outbox keeps the rows meanwhile.
    email: emailSettings(values),

    // Alerts (T8.3, ADR-054). A channel is on when its settings exist.
    alerts: {
      telegram: values.ALERT_TELEGRAM_BOT_TOKEN
        ? { token: values.ALERT_TELEGRAM_BOT_TOKEN, chatId: values.ALERT_TELEGRAM_CHAT_ID }
        : null,
      emailTo: values.ALERT_EMAIL_TO ?? null,
      heartbeatUrl: values.ALERT_HEARTBEAT_URL ?? null,
      backupStatusFile: values.ALERT_BACKUP_STATUS_FILE ?? null,
      diskPath: values.ALERT_DISK_PATH ?? null,
      tlsHost: values.ALERT_TLS_HOST ?? null,
    },
  };
}

// The email transport follows NODE_ENV only, so a development machine can never send a real customer email by
// accident (an SMTP sandbox catches everything) and production can never send into the sandbox (env.js refuses
// SMTP_HOST there).
function emailSettings(values) {
  const from = values.EMAIL_FROM ?? null;
  const replyTo = values.EMAIL_REPLY_TO ?? null;
  if (values.NODE_ENV === 'production') {
    return {
      transport: 'resend',
      enabled: Boolean(values.RESEND_API_KEY && from),
      apiKey: values.RESEND_API_KEY ?? null,
      apiBase: 'https://api.resend.com',
      from,
      replyTo,
    };
  }
  return {
    transport: 'smtp',
    enabled: Boolean(values.SMTP_HOST && from),
    smtp: {
      host: values.SMTP_HOST ?? null,
      port: values.SMTP_PORT,
      user: values.SMTP_USER ?? null,
      pass: values.SMTP_PASS ?? null,
    },
    from,
    replyTo,
  };
}

export { parseEnv };
export const config = buildConfig(env);
