import { describe, expect, it } from 'vitest';
import { notificationReportQuery } from '../src/modules/tickets/admin-tickets.schemas.js';

// GET /admin/reports/notifications query (T5.3, ADR-062): ?days= keeps its old meaning; a custom range is from+to.
// "In the future" and the 90-day cap need the database clock and are covered by the integration test.
describe('notificationReportQuery', () => {
  const parse = (query) => notificationReportQuery.safeParse(query);

  it('defaults to the last 30 days, as before ADR-062', () => {
    expect(parse({}).data).toEqual({ days: 30 });
    expect(parse({ days: '7' }).data).toEqual({ days: 7 });
  });

  it('accepts a custom range and drops nothing else in', () => {
    expect(parse({ from: '2026-11-01', to: '2026-11-30' }).data).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(parse({ from: '2026-11-30', to: '2026-11-30' }).success).toBe(true);
  });

  it.each([
    [{ from: '2026-11-01' }, 'to'],
    [{ to: '2026-11-01' }, 'from'],
    [{ days: '7', from: '2026-11-01', to: '2026-11-02' }, 'days'],
    [{ from: '2026-11-02', to: '2026-11-01' }, 'to'],
    [{ from: '2026-02-30', to: '2026-03-01' }, 'from'],
    [{ from: '01-11-2026', to: '2026-11-02' }, 'from'],
    [{ days: '91' }, 'days'],
    [{ other: '1' }, ''],
  ])('refuses %j (issue on %s)', (query, path) => {
    const result = parse(query);
    expect(result.success).toBe(false);
    expect(result.error.issues.map((issue) => issue.path.join('.'))).toContain(path);
  });
});
