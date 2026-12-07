// The settings the rest of the code uses, built from the checked environment (env.js).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, parseEnv } from './env.js';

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
    sessionSecret: values.SESSION_SECRET,
    csrfSecret: values.CSRF_SECRET,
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
      apiBase: 'https://api.moyasar.com/v1',
    },

    // Customer emails (M5, ADR-040). Off until both settings exist; the outbox keeps the rows meanwhile.
    email: {
      enabled: Boolean(values.RESEND_API_KEY && values.EMAIL_FROM),
      apiKey: values.RESEND_API_KEY ?? null,
      from: values.EMAIL_FROM ?? null,
      replyTo: values.EMAIL_REPLY_TO ?? null,
      webhookSecret: values.RESEND_WEBHOOK_SECRET ?? null,
      apiBase: 'https://api.resend.com',
    },
  };
}

export { parseEnv };
export const config = buildConfig(env);
