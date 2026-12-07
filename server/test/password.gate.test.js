import { describe, expect, it } from 'vitest';
import { ServerBusyError } from '../src/shared/errors.js';
import {
  MAX_CONCURRENT_HASHES,
  MAX_WAITING_HASHES,
  createGate,
  hashPassword,
  hashingStats,
  verifyPassword,
} from '../src/shared/password.js';

// Review S2 (ADR-042): argon2 runs are bounded so a login flood cannot take over libuv's thread pool.
const tick = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('createGate', () => {
  it('runs at most maxActive at once, queues maxWaiting, refuses the rest with 503', async () => {
    const gate = createGate(2, 3);
    const jobs = Array.from({ length: 7 }, () => deferred());
    let running = 0;
    let peak = 0;
    const results = jobs.map((job) =>
      gate
        .run(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await job.promise;
          running -= 1;
          return 'ok';
        })
        .catch((err) => err),
    );
    await tick();
    expect(gate.stats()).toEqual({ active: 2, waiting: 3 });

    for (const job of jobs) job.resolve();
    const settled = await Promise.all(results);
    expect(settled.filter((r) => r === 'ok')).toHaveLength(5);
    const refused = settled.filter((r) => r instanceof ServerBusyError);
    expect(refused).toHaveLength(2);
    expect(refused[0]).toMatchObject({ status: 503, code: 'SERVER_BUSY', retryAfterSeconds: 5 });
    expect(peak).toBe(2);
    expect(gate.stats()).toEqual({ active: 0, waiting: 0 });
  });

  it('frees the slot when the work throws', async () => {
    const gate = createGate(1, 0);
    await expect(
      gate.run(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(gate.stats()).toEqual({ active: 0, waiting: 0 });
    expect(await gate.run(async () => 'next')).toBe('next');
  });
});

describe('password hashing behind the gate', () => {
  it('a flood gets 503 for the overflow, never a false "wrong password"', async () => {
    const hash = await hashPassword('correct horse battery staple');
    const total = MAX_CONCURRENT_HASHES + MAX_WAITING_HASHES + 5;
    const results = await Promise.all(
      Array.from({ length: total }, () =>
        verifyPassword(hash, 'correct horse battery staple').catch((err) => err),
      ),
    );
    expect(results.filter((r) => r === true)).toHaveLength(
      MAX_CONCURRENT_HASHES + MAX_WAITING_HASHES,
    );
    expect(results.filter((r) => r instanceof ServerBusyError)).toHaveLength(5);
    expect(results).not.toContain(false);
    expect(hashingStats()).toEqual({ active: 0, waiting: 0 });
  }, 30_000);

  it('still answers false for a wrong password or a broken hash', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(await verifyPassword(hash, 'wrong')).toBe(false);
    expect(await verifyPassword('$argon2id$broken', 'x')).toBe(false);
    expect(await verifyPassword('plain', 'x')).toBe(false);
  });
});

describe('error handler for SERVER_BUSY', async () => {
  const { errorHandler } = await import('../src/shared/middleware/error-handler.js');

  it('answers 503 with Retry-After and a "try again" message', () => {
    const headers = {};
    const res = {
      headersSent: false,
      locals: { requestId: 'r1' },
      set(name, value) {
        headers[name] = value;
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    errorHandler(new ServerBusyError(), {}, res, () => {});
    expect(res.statusCode).toBe(503);
    expect(headers['Retry-After']).toBe('5');
    expect(res.body.error).toMatchObject({ code: 'SERVER_BUSY', requestId: 'r1' });
    expect(res.body.error.message).toContain('حاول مرة أخرى');
  });
});
