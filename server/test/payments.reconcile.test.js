import { afterEach, describe, expect, it, vi } from 'vitest';
import { listPayments } from '../src/modules/payments/gateway.js';
import { compare, remoteSince } from '../src/modules/payments/reconcile.js';

// T8.2: the reconciliation after a restore. Read-only; no test touches the network (fetch is stubbed).
const OURS = '8f2c1d4e-7a3b-4c9d-8e1f-2a3b4c5d6e7f';
const OTHER = '1b2c3d4e-5f60-4a1b-9c2d-3e4f5a6b7c8d';
const at = (iso) => new Date(iso);
const remote = (over) => ({
  id: 'pay_1',
  status: 'paid',
  amount: 3000,
  currency: 'SAR',
  refundedHalalas: 0,
  paymentId: OURS,
  createdAt: at('2026-12-09T13:30:00Z'),
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

describe('compare (restore reconciliation)', () => {
  it('matches by gateway id, and by our payment id when the gateway id was never saved', () => {
    const lines = compare(
      [remote({ id: 'pay_a' }), remote({ id: 'pay_b', paymentId: OTHER })],
      [
        { id: 'x', gatewayId: 'pay_a', status: 'PAID', publicCode: 'RZ-AAAA2222' },
        { id: OTHER, gatewayId: null, status: 'PAID', publicCode: 'RZ-BBBB3333' },
      ],
    );
    expect(lines.map((l) => [l.kind, l.publicCode])).toEqual([
      ['OK', 'RZ-AAAA2222'],
      ['OK', 'RZ-BBBB3333'],
    ]);
  });

  it('flags money taken after the backup with no row here (the case that matters most)', () => {
    const [line] = compare([remote()], []);
    expect(line).toMatchObject({ kind: 'MISSING_HERE_MONEY_TAKEN', amount: 3000, ourStatus: null });
  });

  it('a payment that took no money and is missing needs nothing', () => {
    expect(compare([remote({ status: 'failed' })], [])[0].kind).toBe('MISSING_HERE');
  });

  it('flags an older status here (restored PENDING, paid at Moyasar)', () => {
    const [line] = compare(
      [remote()],
      [{ id: OURS, gatewayId: null, status: 'PENDING', publicCode: 'RZ-X' }],
    );
    expect(line).toMatchObject({
      kind: 'STATUS_DIFFERS',
      moyasarStatus: 'paid',
      ourStatus: 'PENDING',
    });
  });

  it('a full refund is REFUNDED; a partial refund always goes to a human', () => {
    const row = [{ id: OURS, gatewayId: 'pay_1', status: 'REFUNDED', publicCode: 'RZ-X' }];
    expect(compare([remote({ status: 'refunded', refundedHalalas: 3000 })], row)[0].kind).toBe(
      'OK',
    );
    expect(compare([remote({ refundedHalalas: 1000 })], row)[0].kind).toBe('PARTLY_REFUNDED');
  });

  it('a payment this system did not create is listed as NOT_OURS', () => {
    expect(compare([remote({ paymentId: null })], [])[0].kind).toBe('NOT_OURS');
  });
});

describe('remoteSince', () => {
  const page = (payments, nextPage) => ({ payments, nextPage });

  it('reads pages until it passes the restore time, and keeps only newer payments', async () => {
    const list = vi.fn(async (n) =>
      n === 1
        ? page(
            [
              remote({ id: 'a', createdAt: at('2026-12-09T15:00:00Z') }),
              remote({ id: 'b', createdAt: at('2026-12-09T14:00:00Z') }),
            ],
            2,
          )
        : page(
            [
              remote({ id: 'c', createdAt: at('2026-12-09T13:10:00Z') }),
              remote({ id: 'd', createdAt: at('2026-12-09T12:00:00Z') }),
            ],
            3,
          ),
    );
    const result = await remoteSince(at('2026-12-09T13:00:00Z'), { list });
    expect(result.payments.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(result.complete).toBe(true);
    expect(list).toHaveBeenCalledTimes(2); // page 3 is never asked for
  });

  it('says so when the page limit stops it before the restore time', async () => {
    const list = vi.fn(async (n) =>
      page([remote({ id: `p${n}`, createdAt: at('2026-12-09T20:00:00Z') })], n + 1),
    );
    const result = await remoteSince(at('2026-12-09T13:00:00Z'), { list, maxPages: 3 });
    expect(result).toMatchObject({ complete: false });
    expect(result.payments).toHaveLength(3);
  });
});

describe('listPayments (gateway, read only)', () => {
  it('reads one page and the next page number', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            payments: [
              {
                id: 'pay_1',
                status: 'paid',
                amount: 3000,
                currency: 'SAR',
                description: `x | ${OURS}`,
                created_at: '2026-12-09T13:30:00.000Z',
              },
            ],
            meta: { current_page: 1, next_page: 2, total_pages: 2 },
          }),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await listPayments(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/payments\?page=1$/);
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    expect(result.nextPage).toBe(2);
    expect(result.payments[0]).toMatchObject({ id: 'pay_1', paymentId: OURS, amount: 3000 });
    expect(result.payments[0].createdAt.toISOString()).toBe('2026-12-09T13:30:00.000Z');
  });

  it('refuses a malformed answer instead of guessing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ payments: [{ id: 'x', created_at: 'no' }] })),
      ),
    );
    await expect(listPayments(1)).rejects.toThrow(/Moyasar request failed/);
  });
});
