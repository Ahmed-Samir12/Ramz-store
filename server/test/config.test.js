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

describe('email settings (T5.4)', () => {
  const key = 're_test_0123456789abcdef';

  it('leaves the email worker off without settings', () => {
    expect(buildConfig(parseEnv(goodEnv)).email).toMatchObject({ enabled: false, apiKey: null });
  });

  it('turns it on with a key and a sender, in both sender forms', () => {
    for (const from of ['مكتبة الرمز <no-reply@ramz.example>', 'no-reply@ramz.example']) {
      const config = buildConfig(parseEnv({ ...goodEnv, RESEND_API_KEY: key, EMAIL_FROM: from }));
      expect(config.email).toMatchObject({ enabled: true, apiKey: key, from });
    }
  });

  it('needs both settings together', () => {
    expect(() => parseEnv({ ...goodEnv, RESEND_API_KEY: key })).toThrow(/EMAIL_FROM/);
    expect(() => parseEnv({ ...goodEnv, EMAIL_FROM: 'a@ramz.example' })).toThrow(/RESEND_API_KEY/);
  });

  it.each([
    'no-at-sign',
    'Ramz <a@ramz.example>\r\nBcc: x@evil.example',
    'Ramz\n <a@ramz.example>',
    'a@ramz.example, b@evil.example',
    '"Ramz" <a@ramz.example>',
  ])('refuses the sender %j (no header injection, one address)', (from) => {
    expect(() => parseEnv({ ...goodEnv, RESEND_API_KEY: key, EMAIL_FROM: from })).toThrow(
      /EMAIL_FROM/,
    );
  });

  it('refuses a key that is not a Resend key, without printing it', () => {
    let message = '';
    try {
      parseEnv({
        ...goodEnv,
        RESEND_API_KEY: 'sk_live_secretvalue123',
        EMAIL_FROM: 'a@ramz.example',
      });
    } catch (err) {
      message = err.message;
    }
    expect(message).toMatch(/RESEND_API_KEY/);
    expect(message).not.toContain('secretvalue');
  });
});

describe('email settings (T5.5)', () => {
  it('reads an optional reply address and webhook secret', () => {
    const secret = 'whsec_' + Buffer.from('a'.repeat(24)).toString('base64');
    const config = buildConfig(
      parseEnv({
        ...goodEnv,
        EMAIL_REPLY_TO: 'support@ramz.example',
        RESEND_WEBHOOK_SECRET: secret,
      }),
    );
    expect(config.email).toMatchObject({ replyTo: 'support@ramz.example', webhookSecret: secret });
    expect(buildConfig(parseEnv(goodEnv)).email).toMatchObject({
      replyTo: null,
      webhookSecret: null,
    });
  });

  it.each(['a@x.example, b@y.example', 'Ramz <a@x.example>', 'a@x.example\r\nBcc: b@y.example'])(
    'refuses the reply address %j',
    (value) => {
      expect(() => parseEnv({ ...goodEnv, EMAIL_REPLY_TO: value })).toThrow(/EMAIL_REPLY_TO/);
    },
  );

  it.each(['whsec_short', 'secret-without-prefix-0123456789', 'whsec_not base64 at all!!'])(
    'refuses the webhook secret %j, without printing it',
    (value) => {
      let message = '';
      try {
        parseEnv({ ...goodEnv, RESEND_WEBHOOK_SECRET: value });
      } catch (err) {
        message = err.message;
      }
      expect(message).toMatch(/RESEND_WEBHOOK_SECRET/);
      expect(message).not.toContain(value);
    },
  );
});
