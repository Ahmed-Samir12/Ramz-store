import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { e2eEnv } from './playwright.config.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Empties ramz_e2e and deletes the fixture file with the random password (T8.5).
export default function teardown() {
  execFileSync(process.execPath, ['--env-file=.env', 'scripts/e2e-fixtures.js', 'teardown'], {
    cwd: path.join(here, '../server'),
    env: { ...process.env, ...e2eEnv },
    stdio: 'inherit',
  });
  rmSync(path.join(here, '.state.json'), { force: true });
}
