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
