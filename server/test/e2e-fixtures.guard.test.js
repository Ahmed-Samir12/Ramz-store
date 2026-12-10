import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The e2e fixture script empties every table of its database (T8.5, ADR-056). Its guard must refuse any other
// database, and a live Moyasar key. Port 1 on localhost: even if the guard failed, nothing is listening there.
const script = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../scripts/e2e-fixtures.js',
);
const run = (env, command = 'teardown') =>
  spawnSync(process.execPath, [script, command], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
    encoding: 'utf8',
  });

describe('e2e fixture guard (T8.5)', () => {
  it.each(['ramz', 'ramz_production', 'postgres', 'ramz_e2e_backup', 'e2e'])(
    'refuses the database "%s"',
    (name) => {
      const result = run({ DATABASE_URL: `postgres://u:p@127.0.0.1:1/${name}` });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/refusing: database/);
    },
  );

  it('refuses a live Moyasar key even on an e2e database', () => {
    const result = run({
      DATABASE_URL: 'postgres://u:p@127.0.0.1:1/ramz_e2e',
      MOYASAR_SECRET_KEY: 'sk_live_not_a_real_key',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/not a test key/);
  });
});
