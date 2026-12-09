import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorCode } from '../src/jobs/heartbeat.js';
import { backupAge } from '../src/modules/monitoring/alert.checks.js';
import { deliver, pingHeartbeat, sendTelegram } from '../src/modules/monitoring/alert.notify.js';
import { firingMessage } from '../src/modules/monitoring/alert.service.js';
import {
  countEvents,
  recordEvent,
  recordRequest,
  requestStats,
  resetSignals,
} from '../src/modules/monitoring/signals.js';

afterEach(() => {
  vi.unstubAllGlobals();
  resetSignals();
});

describe('signals (in memory)', () => {
  const NOW = 1_000_000_000;

  it('counts 5xx and the p95 over the window only', () => {
    recordRequest(500, 10, NOW - 6 * 60 * 1000); // outside 5 minutes
    for (let i = 1; i <= 100; i++) recordRequest(i <= 3 ? 502 : 200, i * 10, NOW - 1000);
    expect(requestStats(5 * 60 * 1000, NOW)).toEqual({ count: 100, serverErrors: 3, p95Ms: 950 });
  });

  it('gives no p95 below 20 requests', () => {
    for (let i = 0; i < 19; i++) recordRequest(200, 5000, NOW);
    expect(requestStats(5 * 60 * 1000, NOW).p95Ms).toBeNull();
  });

  it('counts named events in a window', () => {
    recordEvent('webhook_rejected', NOW - 20 * 60 * 1000);
    recordEvent('webhook_rejected', NOW - 60 * 1000);
    recordEvent('webhook_rejected', NOW);
    expect(countEvents('webhook_rejected', 15 * 60 * 1000, NOW)).toBe(2);
  });
});

describe('heartbeat error codes', () => {
  it('keeps a short code and never the message', () => {
    expect(errorCode(Object.assign(new Error('secret customer data'), { code: 'P1001' }))).toBe(
      'P1001',
    );
    expect(errorCode(new TypeError('x'))).toBe('TypeError');
    expect(errorCode(undefined)).toBe('Error');
    expect(errorCode({ code: 'a b<c>'.repeat(30) })).toMatch(/^[A-Za-z0-9_.-]{80}$/);
  });
});

describe('backup age', () => {
  it('reads the time the backup container writes', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ramz-'));
    const file = path.join(dir, 'last-success');
    await writeFile(file, '20261209T100000Z ramz-20261209T100000Z.dump.age 31138221\n');
    expect(await backupAge(file, Date.parse('2026-12-09T12:30:00Z'))).toEqual({ ageSeconds: 9000 });
    await writeFile(file, 'garbage');
    expect(await backupAge(file)).toEqual({ ageSeconds: null });
    expect(await backupAge(path.join(dir, 'missing'))).toEqual({ ageSeconds: null });
    await rm(dir, { recursive: true });
  });
});

describe('alert channels', () => {
  const TOKEN = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef012';
  const cfg = (alerts, emailEnabled = true) => ({
    baseUrl: 'https://ramz.example',
    email: { enabled: emailEnabled },
    alerts: { telegram: null, emailTo: null, ...alerts },
  });

  it('Telegram: posts the text to the chat; a failure never shows the token', async () => {
    const fetchMock = vi.fn(
      async () => new Response('{"ok":false,"description":"bad"}', { status: 401 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const err = await sendTelegram('hi', { token: TOKEN, chatId: '-100' }).catch((e) => e);
    expect(err.message).toBe('telegram failed (401)');
    expect(JSON.stringify(err)).not.toContain(TOKEN);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      chat_id: '-100',
      text: 'hi',
    });
  });

  it('delivered when one channel takes it; not delivered when every channel fails', async () => {
    const both = cfg({ telegram: { token: TOKEN, chatId: '1' }, emailTo: 'ops@ramz.example' });
    const ok = vi.fn().mockResolvedValue();
    const bad = vi.fn().mockRejectedValue(new Error('down'));
    expect(
      (await deliver({ text: 't' }, both, { sendTelegram: bad, sendAlertEmail: ok })).delivered,
    ).toBe(true);
    const result = await deliver({ text: 't' }, both, { sendTelegram: bad, sendAlertEmail: bad });
    expect(result).toMatchObject({ delivered: false });
    expect(result.failures).toHaveLength(2);
  });

  it('no channel: only logged, counts as delivered; email needs the email transport', async () => {
    const send = vi.fn();
    expect(
      await deliver({ text: 't' }, cfg({}), { sendTelegram: send, sendAlertEmail: send }),
    ).toEqual({
      delivered: true,
      failures: [],
    });
    await deliver({ text: 't' }, cfg({ emailTo: 'ops@ramz.example' }, false), {
      sendTelegram: send,
      sendAlertEmail: send,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('dead-man heartbeat: a GET, and an error on a non-2xx answer', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await pingHeartbeat('https://hc.example/ping/abc');
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    await expect(pingHeartbeat('https://hc.example/ping/abc')).rejects.toThrow(
      'heartbeat failed (404)',
    );
  });

  it('the message names the rule, the site, the time and where to look; no customer data fields exist', () => {
    const m = firingMessage(
      {
        rule: 'job_stale:refund-worker',
        severity: 'critical',
        summary: 'job refund-worker last succeeded 9 minutes ago',
      },
      new Date('2026-12-09T09:05:00Z'),
      cfg({}),
    );
    expect(m.subject).toBe('[Ramz CRITICAL] job_stale:refund-worker');
    expect(m.text).toContain('on ramz.example');
    expect(m.text).toContain('Firing since 2026-12-09 09:05 UTC');
    expect(m.text).toContain('section "job_stale"');
  });
});
