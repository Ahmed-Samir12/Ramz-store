import { Writable } from 'node:stream';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// T6.3 guardrails of the chat assistant (ADR-043): the per-IP limit, the personal-data warning and the rule that a
// message never reaches the logs. Every log line of the app (HTTP logger, error handler, controller) goes to `lines`.
const mocks = vi.hoisted(() => ({ loadCatalog: vi.fn(), lines: [] }));
vi.mock('../src/modules/chat/chat.repository.js', () => ({ loadCatalog: mocks.loadCatalog }));
vi.mock('../src/shared/logger.js', async (importOriginal) => {
  const actual = await importOriginal();
  const output = new Writable({
    write(chunk, encoding, done) {
      mocks.lines.push(chunk.toString());
      done();
    },
  });
  return { ...actual, logger: actual.createLogger('trace', output) };
});

const { createApp } = await import('../src/app.js');
const { clearKnowledgeCache } = await import('../src/modules/chat/chat.knowledge.js');
const { compose } = await import('../src/modules/chat/chat.service.js');
const { looksPersonal } = await import('../src/modules/chat/chat.text.js');
const { RATE_LIMIT } = await import('../src/modules/chat/chat.policy.js');
const { seedKnowledge, seedRows } = await import('./helpers/chat-knowledge.js');

async function visitor(app = createApp()) {
  const agent = request.agent(app);
  const token = (await agent.get('/api/v1/csrf')).body.csrfToken;
  return (body) => agent.post('/api/v1/chat').set('X-CSRF-Token', token).send(body);
}

beforeEach(() => {
  clearKnowledgeCache();
  mocks.lines.length = 0;
  mocks.loadCatalog.mockReset();
  mocks.loadCatalog.mockResolvedValue(seedRows());
});

describe('chat guardrails: rate limit', () => {
  it(`answers ${RATE_LIMIT.limit} questions per IP in the window, then 429`, async () => {
    expect(RATE_LIMIT).toEqual({ windowMs: 10 * 60 * 1000, limit: 60 });
    const chat = await visitor();
    for (let i = 0; i < RATE_LIMIT.limit; i += 1) {
      expect((await chat({ message: 'hello' })).status).toBe(200);
    }
    const refused = await chat({ message: 'hello' });
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('counts invalid requests too (the limit runs before validation)', async () => {
    const chat = await visitor();
    for (let i = 0; i < RATE_LIMIT.limit; i += 1) await chat({ bad: true });
    expect((await chat({ message: 'hello' })).status).toBe(429);
  });
});

describe('chat guardrails: personal data warning', () => {
  it.each([
    ['0501234567', true],
    ['05 0123 4567', true],
    ['+966 50 123 4567', true],
    ['00966501234567', true],
    ['501234567', true],
    ['٠٥٠١٢٣٤٥٦٧', true], // Arabic-Indic digits
    ['۰۵۰۱۲۳۴۵۶۷', true], // Persian digits
    ['1012345678', true], // national ID
    ['2123456789', true], // iqama
    ['4111-1111-1111-1111', true], // card
    ['SA03 8000 0000 6080 1016 7519', true], // IBAN digits
    ['me@example.com', true],
    ['كم سعر 150 ريال', false],
    ['أبي 5 نسخ', false],
    ['RZ-ABCD2345', false],
    ['موعد 2026-12-08', false],
    ['12345678', false], // 8 digits
  ])('%s -> %s', (text, expected) => {
    expect(looksPersonal(text)).toBe(expected);
  });

  it('warns first, then still answers the question', () => {
    const answer = compose({ message: 'جوالي 0501234567 كم سعر تجديد الإقامة' }, seedKnowledge());
    expect(answer.text.startsWith('تنبيه: لا تكتب أرقامك الشخصية')).toBe(true);
    expect(answer.text).toContain('80.00 ريال');
    expect(answer.text).not.toContain('0501234567');
    expect(answer.meta.personalData).toBe(true);
  });

  it('a lone ID number gets the warning only, in the question language', () => {
    expect(compose({ message: 'my id is 1012345678' }, seedKnowledge()).text).toMatch(
      /^Warning: do not type your personal numbers/,
    );
    const arabic = compose({ message: 'هويتي 1012345678' }, seedKnowledge());
    expect(arabic.text).toContain('لا تكتب أرقامك الشخصية');
    expect(arabic.text).not.toContain('لم أفهم');
  });
});

describe('chat guardrails: logs carry metadata only', () => {
  it('no log line contains the message, the slug sent, or the answer text', async () => {
    const chat = await visitor();
    const secret = 'رقمي 0559876543 وهويتي 1098765432 email zz-secret@example.com';
    const res = await chat({
      message: `${secret} كم سعر تجديد الإقامة`,
      serviceSlug: 'business-municipal-license',
    });
    expect(res.status).toBe(200);
    await chat({ message: `${secret} ${'x'.repeat(600)}` }); // rejected (too long): still not logged

    const log = mocks.lines.join('');
    expect(log).toContain('chat answered'); // the capture works
    for (const piece of [
      '0559876543',
      '1098765432',
      'zz-secret',
      'رقمي',
      'business-municipal-license',
    ]) {
      expect(log).not.toContain(piece);
    }
    expect(log).not.toContain('80.00'); // the answer is not logged either

    const line = JSON.parse(mocks.lines.find((l) => l.includes('chat answered')));
    expect(line).toMatchObject({
      lang: 'ar',
      intents: ['price'],
      matched: 1,
      personalData: true,
    });
    expect(Object.keys(line).sort()).toEqual(
      [
        'candidates',
        'contextUsed',
        'intents',
        'lang',
        'level',
        'matched',
        'ms',
        'msg',
        'personalData',
        'requestId',
        'service',
        'time',
      ].sort(),
    );
  });
});
