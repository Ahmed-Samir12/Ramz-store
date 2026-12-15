import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildConfig, parseEnv } from '../src/config.js';

const goodEnv = {
  NODE_ENV: 'test',
  BASE_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db',
  REDIS_URL: 'redis://127.0.0.1:6379',
  SESSION_SECRET: 'a'.repeat(40),
  CSRF_SECRET: 'b'.repeat(40),
};

const production = {
  ...goodEnv,
  NODE_ENV: 'production',
  BASE_URL: 'https://example.sa',
  TRUST_PROXY: '1',
  REDIS_URL: 'redis://:redis-password@redis:6379',
};

describe('parseEnv', () => {
  it('accepts valid settings and fills in defaults', () => {
    const env = parseEnv(goodEnv);
    expect(env.PORT).toBe(3000);
    expect(env.DATABASE_SSL).toBe(false);
  });

  it('names the missing setting', () => {
    const withoutSecret = { ...goodEnv };
    delete withoutSecret.SESSION_SECRET;
    expect(() => parseEnv(withoutSecret)).toThrow(/SESSION_SECRET/);
  });

  it('never prints secret values in the error', () => {
    const secret = 'too-short-secret';
    expect(() => parseEnv({ ...goodEnv, SESSION_SECRET: secret })).toThrow(/at least 32/);
    try {
      parseEnv({ ...goodEnv, SESSION_SECRET: secret });
    } catch (error) {
      expect(error.message).not.toContain(secret);
    }
  });

  it('rejects the same secret used twice', () => {
    const same = 'x'.repeat(40);
    expect(() => parseEnv({ ...goodEnv, SESSION_SECRET: same, CSRF_SECRET: same })).toThrow(
      /different/,
    );
  });

  it('rejects a bad port and wrong URL types', () => {
    expect(() => parseEnv({ ...goodEnv, PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ ...goodEnv, DATABASE_URL: 'mysql://x' })).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ ...goodEnv, REDIS_URL: 'http://x' })).toThrow(/REDIS_URL/);
  });

  it('in production: needs https and real secrets', () => {
    expect(() => parseEnv(production)).not.toThrow();
    expect(() => parseEnv({ ...production, BASE_URL: 'http://example.sa' })).toThrow(/https/);
    expect(() =>
      parseEnv({ ...production, SESSION_SECRET: `change-me-${'c'.repeat(30)}` }),
    ).toThrow(/placeholder/);
    expect(() => parseEnv({ ...production, CSRF_SECRET: `REPLACE${'c'.repeat(30)}` })).toThrow(
      /placeholder/,
    );
  });

  // T8.1 (review finding "TRUST_PROXY=0 only warns"): production refuses to start instead.
  it('in production: refuses TRUST_PROXY 0 (no Secure cookie, one shared rate-limit bucket)', () => {
    expect(() => parseEnv({ ...production, TRUST_PROXY: '0' })).toThrow(/TRUST_PROXY/);
    expect(() => parseEnv({ ...production, TRUST_PROXY: undefined })).toThrow(/TRUST_PROXY/);
    expect(parseEnv({ ...production, TRUST_PROXY: '2' }).TRUST_PROXY).toBe(2);
    expect(() => parseEnv({ ...goodEnv, NODE_ENV: 'development', TRUST_PROXY: '0' })).not.toThrow();
  });

  it('in production: Redis must require a password', () => {
    expect(() => parseEnv({ ...production, REDIS_URL: 'redis://redis:6379' })).toThrow(/REDIS_URL/);
    expect(() => parseEnv({ ...production, REDIS_URL: 'redis://user@redis:6379' })).toThrow(
      /REDIS_URL/,
    );
    expect(() =>
      parseEnv({ ...production, REDIS_URL: 'rediss://app:pw@redis:6380' }),
    ).not.toThrow();
  });
});

// T8.1 review: the live-key rule existed but had no test. Live Moyasar keys only with MOYASAR_ALLOW_LIVE=true (T3.7).
describe('live payment keys', () => {
  const live = {
    MOYASAR_SECRET_KEY: 'sk_live_xxxxxxxxxxxxxxxx',
    MOYASAR_PUBLISHABLE_KEY: 'pk_live_xxxxxxxxxxxxxxxx',
    MOYASAR_WEBHOOK_SECRET: 'w'.repeat(40),
  };
  it('production refuses live keys unless MOYASAR_ALLOW_LIVE is true', () => {
    expect(() => parseEnv({ ...production, ...live })).toThrow(/MOYASAR_ALLOW_LIVE/);
    expect(() => parseEnv({ ...production, ...live, MOYASAR_ALLOW_LIVE: 'false' })).toThrow(
      /MOYASAR_ALLOW_LIVE/,
    );
    expect(() => parseEnv({ ...production, ...live, MOYASAR_ALLOW_LIVE: 'true' })).not.toThrow();
  });
});

// T8.1 / ADR-051: rotation without logging everyone out.
describe('previous secrets', () => {
  it('the current secret signs and the previous one still verifies', () => {
    const cfg = buildConfig(
      parseEnv({
        ...goodEnv,
        SESSION_SECRET_PREVIOUS: 'c'.repeat(40),
        CSRF_SECRET_PREVIOUS: 'd'.repeat(40),
      }),
    );
    expect(cfg.sessionSecrets).toEqual(['a'.repeat(40), 'c'.repeat(40)]);
    expect(cfg.csrfSecrets).toEqual(['b'.repeat(40), 'd'.repeat(40)]);
    expect(buildConfig(parseEnv(goodEnv)).sessionSecrets).toEqual(['a'.repeat(40)]);
  });

  it('refuses a previous secret that is short or equal to the current one', () => {
    expect(() => parseEnv({ ...goodEnv, SESSION_SECRET_PREVIOUS: 'short' })).toThrow(
      /SESSION_SECRET_PREVIOUS/,
    );
    expect(() => parseEnv({ ...goodEnv, CSRF_SECRET_PREVIOUS: 'b'.repeat(40) })).toThrow(
      /CSRF_SECRET_PREVIOUS/,
    );
  });
});

describe('buildConfig', () => {
  it('uses plain cookie names in development and __Host- names in production', () => {
    expect(buildConfig(parseEnv(goodEnv)).cookies).toEqual({
      secure: false,
      sessionName: 'rz.sid',
      csrfName: 'rz.csrf',
    });
    expect(buildConfig(parseEnv(production)).cookies).toEqual({
      secure: true,
      sessionName: '__Host-rz.sid',
      csrfName: '__Host-rz.csrf',
    });
  });

  it('looks for the client build in ../client/dist by default', () => {
    expect(buildConfig(parseEnv(goodEnv)).clientDistDir).toMatch(/client[\\/]dist$/);
  });

  it('uses the configured client build directory', () => {
    const customPath = path.resolve('custom-client-dist');

    const result = buildConfig(
      parseEnv({
        ...goodEnv,
        CLIENT_DIST_DIR: customPath,
      }),
    );

    expect(result.clientDistDir).toBe(customPath);
  });
});

describe('email settings (T5.4, ADR-044)', () => {
  const key = 're_test_0123456789abcdef';
  const sandbox = { SMTP_HOST: 'sandbox.smtp.mailtrap.io', SMTP_USER: 'u1', SMTP_PASS: 'p1' };

  it('leaves the email worker off without settings', () => {
    expect(buildConfig(parseEnv(goodEnv)).email).toMatchObject({
      transport: 'smtp',
      enabled: false,
    });
    expect(buildConfig(parseEnv(production)).email).toMatchObject({
      transport: 'resend',
      enabled: false,
      apiKey: null,
    });
  });

  it('production sends through Resend with a key and a sender, in both sender forms', () => {
    for (const from of ['شركة الرمز <no-reply@ramz.example>', 'no-reply@ramz.example']) {
      const config = buildConfig(
        parseEnv({ ...production, RESEND_API_KEY: key, EMAIL_FROM: from }),
      );
      expect(config.email).toMatchObject({ transport: 'resend', enabled: true, apiKey: key, from });
    }
  });

  it('development sends through SMTP, default port 2525, and ignores a Resend key', () => {
    const config = buildConfig(
      parseEnv({ ...goodEnv, ...sandbox, RESEND_API_KEY: key, EMAIL_FROM: 'a@ramz.example' }),
    );
    expect(config.email).toEqual({
      transport: 'smtp',
      enabled: true,
      smtp: { host: 'sandbox.smtp.mailtrap.io', port: 2525, user: 'u1', pass: 'p1' },
      from: 'a@ramz.example',
      replyTo: null,
    });
    expect(config.email).not.toHaveProperty('apiKey');
  });

  it('development stays off without EMAIL_FROM or SMTP_HOST', () => {
    expect(buildConfig(parseEnv({ ...goodEnv, ...sandbox })).email.enabled).toBe(false);
    expect(buildConfig(parseEnv({ ...goodEnv, EMAIL_FROM: 'a@ramz.example' })).email.enabled).toBe(
      false,
    );
  });

  it('production needs the Resend key and the sender together', () => {
    expect(() => parseEnv({ ...production, RESEND_API_KEY: key })).toThrow(/EMAIL_FROM/);
    expect(() => parseEnv({ ...production, EMAIL_FROM: 'a@ramz.example' })).toThrow(
      /RESEND_API_KEY/,
    );
  });

  it('production refuses SMTP (the sandbox would swallow real customer emails)', () => {
    expect(() =>
      parseEnv({ ...production, ...sandbox, RESEND_API_KEY: key, EMAIL_FROM: 'a@ramz.example' }),
    ).toThrow(/SMTP_HOST/);
  });

  it('needs SMTP_USER and SMTP_PASS together, without printing the password', () => {
    expect(() => parseEnv({ ...goodEnv, SMTP_HOST: 'h.example', SMTP_USER: 'u1' })).toThrow(
      /SMTP_PASS/,
    );
    let message = '';
    try {
      parseEnv({ ...goodEnv, SMTP_HOST: 'h.example', SMTP_PASS: 'very-secret-pass' });
    } catch (err) {
      message = err.message;
    }
    expect(message).toMatch(/SMTP_USER/);
    expect(message).not.toContain('very-secret-pass');
  });

  it.each(['smtp://h.example', 'h.example:2525', 'h example'])(
    'refuses the SMTP host %j',
    (host) => {
      expect(() => parseEnv({ ...goodEnv, SMTP_HOST: host })).toThrow(/SMTP_HOST/);
    },
  );

  it.each([
    'no-at-sign',
    'Ramz <a@ramz.example>\r\nBcc: x@evil.example',
    'Ramz\n <a@ramz.example>',
    'a@ramz.example, b@evil.example',
    '"Ramz" <a@ramz.example>',
  ])('refuses the sender %j (no header injection, one address)', (from) => {
    expect(() => parseEnv({ ...production, RESEND_API_KEY: key, EMAIL_FROM: from })).toThrow(
      /EMAIL_FROM/,
    );
  });

  it('refuses a key that is not a Resend key, without printing it', () => {
    let message = '';
    try {
      parseEnv({
        ...production,
        RESEND_API_KEY: 'sk_live_secretvalue123',
        EMAIL_FROM: 'a@ramz.example',
      });
    } catch (err) {
      message = err.message;
    }
    expect(message).toMatch(/RESEND_API_KEY/);
    expect(message).not.toContain('secretvalue');
  });

  it('reads an optional reply address', () => {
    const config = buildConfig(parseEnv({ ...goodEnv, EMAIL_REPLY_TO: 'support@ramz.example' }));
    expect(config.email.replyTo).toBe('support@ramz.example');
    expect(buildConfig(parseEnv(goodEnv)).email.replyTo).toBeNull();
  });

  it.each(['a@x.example, b@y.example', 'Ramz <a@x.example>', 'a@x.example\r\nBcc: b@y.example'])(
    'refuses the reply address %j',
    (value) => {
      expect(() => parseEnv({ ...goodEnv, EMAIL_REPLY_TO: value })).toThrow(/EMAIL_REPLY_TO/);
    },
  );
});

describe('alert settings (T8.3)', () => {
  const TOKEN = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef012';

  it('Telegram token and chat id go together, and must look right', () => {
    expect(() => parseEnv({ ...goodEnv, ALERT_TELEGRAM_BOT_TOKEN: TOKEN })).toThrow(
      /ALERT_TELEGRAM_CHAT_ID/,
    );
    expect(() => parseEnv({ ...goodEnv, ALERT_TELEGRAM_CHAT_ID: '-100123' })).toThrow(
      /ALERT_TELEGRAM_BOT_TOKEN/,
    );
    expect(() =>
      parseEnv({ ...goodEnv, ALERT_TELEGRAM_BOT_TOKEN: 'nope', ALERT_TELEGRAM_CHAT_ID: '1' }),
    ).toThrow(/BotFather/);
    const cfg = buildConfig(
      parseEnv({ ...goodEnv, ALERT_TELEGRAM_BOT_TOKEN: TOKEN, ALERT_TELEGRAM_CHAT_ID: '-100123' }),
    );
    expect(cfg.alerts.telegram).toEqual({ token: TOKEN, chatId: '-100123' });
  });

  it('every alert setting is optional; without them alerts are only logged', () => {
    expect(buildConfig(parseEnv(goodEnv)).alerts).toEqual({
      telegram: null,
      emailTo: null,
      heartbeatUrl: null,
      backupStatusFile: null,
      diskPath: null,
      tlsHost: null,
    });
  });

  it('the dead-man heartbeat URL must be https in production', () => {
    expect(() =>
      parseEnv({ ...production, ALERT_HEARTBEAT_URL: 'http://hc.example/ping/x' }),
    ).toThrow(/ALERT_HEARTBEAT_URL/);
    expect(() =>
      parseEnv({ ...production, ALERT_HEARTBEAT_URL: 'https://hc.example/ping/x' }),
    ).not.toThrow();
  });
});

describe('fake Moyasar API for load tests (T8.5)', () => {
  it('defaults to the real API', () => {
    expect(buildConfig(parseEnv(goodEnv)).moyasar.apiBase).toBe('https://api.moyasar.com/v1');
  });

  it('accepts only a .test host, never any other address', () => {
    expect(
      buildConfig(parseEnv({ ...goodEnv, MOYASAR_API_BASE: 'http://fake-moyasar.test:8080/v1' }))
        .moyasar.apiBase,
    ).toBe('http://fake-moyasar.test:8080/v1');
    for (const bad of [
      'https://evil.example/v1',
      'https://api.moyasar.com.evil.example/v1',
      'http://localhost:8080/v1',
      'https://fake.test.example.com/v1',
    ]) {
      expect(() => parseEnv({ ...goodEnv, MOYASAR_API_BASE: bad })).toThrow(/MOYASAR_API_BASE/);
    }
  });

  it('refuses a fake API together with a live key', () => {
    expect(() =>
      parseEnv({
        ...goodEnv,
        MOYASAR_SECRET_KEY: `sk_live_${'a'.repeat(40)}`,
        MOYASAR_PUBLISHABLE_KEY: `pk_live_${'a'.repeat(40)}`,
        MOYASAR_WEBHOOK_SECRET: 'w'.repeat(40),
        MOYASAR_API_BASE: 'http://fake-moyasar.test/v1',
      }),
    ).toThrow(/never used with a live key/);
  });
});

// ADR-064: the pay page offers only methods named here; Apple Pay needs a label and, in production, its domain file.
describe('payment methods', () => {
  it('defaults to card payments only (mada, Visa, Mastercard)', () => {
    expect(parseEnv(goodEnv).MOYASAR_METHODS).toEqual(['creditcard']);
    expect(buildConfig(parseEnv(goodEnv)).moyasar.methods).toEqual(['creditcard']);
  });

  it('accepts the supported methods, trimmed', () => {
    const env = parseEnv({
      ...goodEnv,
      MOYASAR_METHODS: 'creditcard, stcpay ,applepay',
      MOYASAR_APPLE_PAY_LABEL: 'Ramz',
    });
    expect(env.MOYASAR_METHODS).toEqual(['creditcard', 'stcpay', 'applepay']);
  });

  it.each(['mada', 'samsungpay', 'creditcard,creditcard', '', ' , ', 'CREDITCARD'])(
    'refuses MOYASAR_METHODS=%j (mada is a card network, not a method)',
    (value) => {
      expect(() => parseEnv({ ...goodEnv, MOYASAR_METHODS: value })).toThrow(/MOYASAR_METHODS/);
    },
  );

  it('Apple Pay needs an English label', () => {
    const apple = { ...goodEnv, MOYASAR_METHODS: 'creditcard,applepay' };
    expect(() => parseEnv(apple)).toThrow(/MOYASAR_APPLE_PAY_LABEL/);
    expect(() => parseEnv({ ...apple, MOYASAR_APPLE_PAY_LABEL: 'الرمز' })).toThrow(
      /MOYASAR_APPLE_PAY_LABEL/,
    );
    expect(() => parseEnv({ ...apple, MOYASAR_APPLE_PAY_LABEL: 'Ramz' })).not.toThrow();
  });

  it('production with Apple Pay needs the domain association file', () => {
    const apple = { ...production, MOYASAR_METHODS: 'applepay', MOYASAR_APPLE_PAY_LABEL: 'Ramz' };
    expect(() => parseEnv(apple)).toThrow(/APPLE_PAY_DOMAIN_ASSOCIATION_FILE/);
    expect(() =>
      parseEnv({ ...apple, APPLE_PAY_DOMAIN_ASSOCIATION_FILE: '/etc/ramz/apple-pay' }),
    ).not.toThrow();
  });
});
