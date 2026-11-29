import { describe, expect, it } from 'vitest';
import { throttleKeys } from '../src/modules/auth/login-throttle.js';
import { createMemoryStore } from '../src/modules/auth/login-throttle.store.js';

// The memory store follows the same rules as the Redis one (see login-throttle.store.js), so these
// tests describe the contract. The Redis scripts are tested in test/integration/login-throttle.redis.int.test.js.

function fakeNow(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
  };
}

const WINDOW = 15 * 60 * 1000;
const keys = (pair, account = 'account', ip = 'ip') => [pair, account, ip];

describe('login throttle store: reserve', () => {
  it('allows exactly `limit` attempts of one pair, then blocks with a retry time', async () => {
    const store = createMemoryStore(fakeNow().now);
    const limits = [5, 15, 30];

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect((await store.reserve(keys('pair'), limits, WINDOW)).allowed).toBe(true);
    }

    const blocked = await store.reserve(keys('pair'), limits, WINDOW);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(WINDOW);
  });

  it('a blocked request changes nothing (an attacker cannot push the account counter up)', async () => {
    const store = createMemoryStore(fakeNow().now);
    const limits = [5, 15, 30];

    for (let i = 0; i < 5; i += 1) await store.reserve(keys('pair-a'), limits, WINDOW);
    for (let i = 0; i < 50; i += 1) {
      expect((await store.reserve(keys('pair-a'), limits, WINDOW)).allowed).toBe(false);
    }

    // The account counter is at 5, not 55: two other pairs can still use up the remaining 10.
    for (const pair of ['pair-b', 'pair-c']) {
      for (let i = 0; i < 5; i += 1) {
        expect((await store.reserve(keys(pair), limits, WINDOW)).allowed).toBe(true);
      }
    }
    // Now the ACCOUNT counter (15) is full, although this pair has used nothing.
    expect((await store.reserve(keys('pair-d'), limits, WINDOW)).allowed).toBe(false);
  });

  it('the account limit applies across different pairs (many IPs, one account)', async () => {
    const store = createMemoryStore(fakeNow().now);
    const limits = [5, 15, 1000];

    for (let i = 0; i < 15; i += 1) {
      expect(
        (await store.reserve(keys(`pair-${i}`, 'victim', `ip-${i}`), limits, WINDOW)).allowed,
      ).toBe(true);
    }
    expect(
      (await store.reserve(keys('pair-new', 'victim', 'ip-new'), limits, WINDOW)).allowed,
    ).toBe(false);
    // Another account from the same places is not affected.
    expect((await store.reserve(keys('pair-new', 'other', 'ip-new'), limits, WINDOW)).allowed).toBe(
      true,
    );
  });

  it('the IP limit applies across different accounts (password spraying)', async () => {
    const store = createMemoryStore(fakeNow().now);
    const limits = [5, 15, 30];

    for (let i = 0; i < 30; i += 1) {
      expect(
        (await store.reserve(keys(`pair-${i}`, `account-${i}`, 'one-ip'), limits, WINDOW)).allowed,
      ).toBe(true);
    }
    expect(
      (await store.reserve(keys('pair-x', 'account-x', 'one-ip'), limits, WINDOW)).allowed,
    ).toBe(false);
    expect(
      (await store.reserve(keys('pair-x', 'account-x', 'another-ip'), limits, WINDOW)).allowed,
    ).toBe(true);
  });

  it('the window is FIXED: attempts and blocked attempts never extend it', async () => {
    const clock = fakeNow();
    const store = createMemoryStore(clock.now);
    const limits = [2, 100, 100];

    await store.reserve(keys('p'), limits, 1000); // t = 0: the window starts here
    clock.advance(600);
    await store.reserve(keys('p'), limits, 1000); // t = 600: second attempt, must NOT restart the window
    clock.advance(100);

    const blocked = await store.reserve(keys('p'), limits, 1000); // t = 700
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(300);

    clock.advance(301); // t = 1001: the window of the FIRST attempt is over
    expect((await store.reserve(keys('p'), limits, 1000)).allowed).toBe(true);
  });

  it('a lock always ends by itself (nothing is permanent)', async () => {
    const clock = fakeNow();
    const store = createMemoryStore(clock.now);

    for (let i = 0; i < 5; i += 1) await store.reserve(keys('p'), [5, 15, 30], WINDOW);
    expect((await store.reserve(keys('p'), [5, 15, 30], WINDOW)).allowed).toBe(false);

    clock.advance(WINDOW + 1);
    expect((await store.reserve(keys('p'), [5, 15, 30], WINDOW)).allowed).toBe(true);
  });
});

describe('login throttle store: release (after a successful login)', () => {
  it('resets the pair and gives back one attempt on the other counters', async () => {
    const store = createMemoryStore(fakeNow().now);
    const limits = [10, 2, 10]; // the account counter is the tight one here

    await store.reserve(keys('p'), limits, WINDOW);
    await store.reserve(keys('p'), limits, WINDOW);
    expect((await store.reserve(keys('p'), limits, WINDOW)).allowed).toBe(false); // account is full (2)

    await store.release('p', ['account', 'ip']); // the account counter goes from 2 to 1

    expect((await store.reserve(keys('p'), limits, WINDOW)).allowed).toBe(true); // 1 -> 2
    expect((await store.reserve(keys('p'), limits, WINDOW)).allowed).toBe(false);
  });

  it('removes a counter that reaches zero and never fails on unknown keys', async () => {
    const store = createMemoryStore(fakeNow().now);

    await expect(
      store.release('missing-pair', ['missing-account', 'missing-ip']),
    ).resolves.toBeUndefined();

    await store.reserve(keys('p'), [5, 15, 30], WINDOW);
    await store.release('p', ['account', 'ip']);
    // Everything is back to zero: five full attempts are possible again.
    for (let i = 0; i < 5; i += 1) {
      expect((await store.reserve(keys('p'), [5, 15, 30], WINDOW)).allowed).toBe(true);
    }
  });
});

describe('login throttle keys', () => {
  it('never contain the email or the IP address (only an HMAC of them)', () => {
    const result = throttleKeys('victim@ramz.test', '203.0.113.9');

    for (const key of Object.values(result)) {
      expect(key).toMatch(/^rz:login:(pair|account|ip):[0-9a-f]{64}$/);
      expect(key).not.toContain('victim');
      expect(key).not.toContain('203.0.113.9');
    }
  });

  it('are stable for the same input and different for different input', () => {
    const a = throttleKeys('a@ramz.test', '203.0.113.9');
    const same = throttleKeys('a@ramz.test', '203.0.113.9');
    const otherEmail = throttleKeys('b@ramz.test', '203.0.113.9');
    const otherIp = throttleKeys('a@ramz.test', '203.0.113.10');

    expect(same).toEqual(a);
    expect(otherEmail.pair).not.toBe(a.pair);
    expect(otherEmail.account).not.toBe(a.account);
    expect(otherEmail.ip).toBe(a.ip);
    expect(otherIp.pair).not.toBe(a.pair);
    expect(otherIp.account).toBe(a.account);
    expect(otherIp.ip).not.toBe(a.ip);
  });

  it('collapse IPv6 addresses of one network, so changing the last bits does not help', () => {
    const one = throttleKeys('a@ramz.test', '2001:db8:1:2::1');
    const two = throttleKeys('a@ramz.test', '2001:db8:1:2:ffff:ffff:ffff:ffff');
    const elsewhere = throttleKeys('a@ramz.test', '2001:db8:9:2::1');

    expect(two.ip).toBe(one.ip);
    expect(two.pair).toBe(one.pair);
    expect(elsewhere.ip).not.toBe(one.ip);
  });
});
