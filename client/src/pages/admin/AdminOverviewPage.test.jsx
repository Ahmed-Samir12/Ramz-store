import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

// The charts (Recharts) and this page are lazy chunks: the first test that shows a chart used to pay for compiling them
// (about 3 s alone, 25 s in the full parallel run, so it timed out; finding F13 in the M8 plan). Compile them once here,
// before any test runs, with a generous limit for this one-time cost. No assertion or test timeout changes.
beforeAll(async () => {
  await Promise.all([
    import('../../components/charts/charts.jsx'),
    import('./AdminOverviewPage.jsx'),
    import('./AdminLayout.jsx'),
  ]);
}, 60_000);

afterEach(() => vi.unstubAllGlobals());

// M7 (T7.3, T7.4, ADR-045). The page was redesigned from "two waiting counters" into the admin dashboard; the queue
// warning those first tests covered (total waiting across branches, the branches with tickets waiting > 15 minutes and
// the link to the board) is kept and still tested below, now as an operational alert.

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };

const BOARD = {
  branches: [
    {
      id: 1,
      nameAr: 'فرع الغروب',
      waiting: 3,
      waitingLong: 2,
      counts: { idle: 1, busy: 1, at_capacity: 0, away: 0, offline: 1 },
      employees: [
        {
          id: 11,
          fullName: 'سارة',
          status: 'idle',
          openTickets: 1,
          capacity: 3,
          lastSeenAgoSeconds: 5,
        },
        {
          id: 12,
          fullName: 'خالد',
          status: 'busy',
          openTickets: 2,
          capacity: 3,
          lastSeenAgoSeconds: 9,
        },
      ],
    },
    {
      id: 2,
      nameAr: 'فرع طويق',
      waiting: 1,
      waitingLong: 0,
      counts: { idle: 0, busy: 0, at_capacity: 0, away: 1, offline: 0 },
      employees: [],
    },
  ],
};

const period = (key) => ({
  key,
  days: Number.parseInt(key, 10),
  from: '2026-11-08T21:00:00.000Z',
  to: '2026-12-08T21:00:00.000Z',
  timezone: 'Asia/Riyadh',
});

const KPIS = {
  tickets: 120,
  completed: 100,
  timedOut: 4,
  avgProcessingSeconds: 3600,
  avgCustomerWaitSeconds: 7200,
  collectedHalalas: 600000,
  refundedHalalas: 20000,
  netHalalas: 580000,
};

const statuses = (counts = {}) =>
  [
    'UNPAID',
    'PAID_UNASSIGNED',
    'ASSIGNED',
    'IN_PROGRESS',
    'COMPLETED',
    'TIMED_OUT',
    'REFUND_PENDING',
    'REFUNDED',
    'REFUND_FAILED',
    'CANCELLED',
  ].map((status) => ({ status, count: counts[status] ?? 0 }));

const overview = (key = '30d', over = {}) => ({
  period: period(key),
  previousPeriod: { from: '2026-10-09T21:00:00.000Z', to: '2026-11-08T21:00:00.000Z' },
  kpis: KPIS,
  previous: { ...KPIS, tickets: 100, completed: 0 },
  open: {
    unassigned: 4,
    assigned: 2,
    inProgress: 1,
    total: 7,
    statuses: [],
    asOf: '2026-12-08T09:30:00.000Z',
  },
  byStatus: statuses({ COMPLETED: 100, TIMED_OUT: 4, PAID_UNASSIGNED: 16 }),
  refundsQueue: { pending: 1, pendingHalalas: 2500, failed: 2 },
  failedEmails: 0,
  ...over,
});

const trends = (key = '30d', granularity = 'day', buckets) => ({
  period: period(key),
  granularity,
  buckets: buckets ?? [
    {
      start: '2026-12-07',
      tickets: 5,
      completed: 4,
      timedOut: 1,
      collectedHalalas: 2500,
      refundedHalalas: 0,
    },
    {
      start: '2026-12-08',
      tickets: 3,
      completed: 2,
      timedOut: 0,
      collectedHalalas: 1500,
      refundedHalalas: 500,
    },
  ],
});

const BREAKDOWNS = {
  period: period('30d'),
  byCategory: [{ id: 1, nameAr: 'خدمات حكومية', tickets: 80 }],
  byBranch: [
    {
      id: 1,
      nameAr: 'فرع الغروب',
      tickets: 70,
      completed: 60,
      timedOut: 2,
      collectedHalalas: 350000,
    },
  ],
};

const EMPLOYEES = (sort = 'completed', order = 'desc') => ({
  period: period('30d'),
  sort,
  order,
  employees: [
    {
      id: 11,
      fullName: 'سارة',
      branchId: 1,
      branchName: 'فرع الغروب',
      active: true,
      openTickets: 1,
      capacity: 3,
      completed: 30,
      timedOut: 0,
      avgProcessingSeconds: 2700,
      completionRate: 1,
    },
    {
      id: 13,
      fullName: 'منى',
      branchId: 1,
      branchName: 'فرع الغروب',
      active: true,
      openTickets: 0,
      capacity: 3,
      completed: 0,
      timedOut: 0,
      avgProcessingSeconds: null,
      completionRate: null,
    },
  ],
});

const NOTIFICATIONS = { lateAfterMinutes: 30, outstanding: { count: 3, late: 1, oldest: [] } };

// Every endpoint the dashboard calls, keyed by path with its query string, so a wrong parameter is a 404.
function routes(over = {}) {
  const map = {
    'GET /staff/me': ME,
    'GET /admin/availability': BOARD,
    'GET /admin/reports/notifications?days=7': NOTIFICATIONS,
    'GET /me': { account: { id: 1, fullName: 'مدير', role: 'ADMIN', branch: null } },
  };
  for (const key of ['7d', '30d', '90d']) {
    map[`GET /admin/statistics/overview?period=${key}`] = overview(key);
    for (const g of ['day', 'week', 'month']) {
      map[`GET /admin/statistics/trends?period=${key}&granularity=${g}`] = trends(key, g);
    }
    map[`GET /admin/statistics/breakdowns?period=${key}`] = { ...BREAKDOWNS, period: period(key) };
    map[`GET /admin/statistics/employees?period=${key}&sort=completed&order=desc`] = {
      ...EMPLOYEES(),
      period: period(key),
    };
  }
  map['GET /admin/statistics/employees?period=30d&sort=completionRate&order=desc'] = EMPLOYEES(
    'completionRate',
    'desc',
  );
  return { ...map, ...over };
}

function renderAt(path = '/admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const kpi = (label) => screen.getByRole('heading', { name: label }).closest('article');

describe('admin dashboard (M7)', () => {
  it('shows the seven KPIs from the server, with honest comparisons only', async () => {
    fakeApi(routes());
    renderAt();

    expect(await screen.findByRole('heading', { name: 'نظرة عامة', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/مرحباً مدير/)).toBeInTheDocument();
    await screen.findByText('120');

    expect(kpi('إجمالي التذاكر')).toHaveTextContent('120');
    expect(kpi('إجمالي التذاكر')).toHaveTextContent(/20.*عن الفترة السابقة/); // 120 vs 100
    // The previous period had 0 completed: no invented "+100%".
    expect(kpi('الطلبات المكتملة')).toHaveTextContent('100');
    expect(kpi('الطلبات المكتملة')).not.toHaveTextContent('عن الفترة السابقة');
    expect(kpi('الطلبات المفتوحة')).toHaveTextContent('7');
    expect(kpi('الطلبات منتهية المهلة')).toHaveTextContent('4');
    expect(kpi('إجمالي الإيرادات المحصلة')).toHaveTextContent('6,000.00');
    expect(kpi('المبالغ المستردة')).toHaveTextContent('200.00');
    expect(kpi('صافي المبالغ المحصلة')).toHaveTextContent('5,800.00');
    expect(screen.getByText(/آخر تحديث/)).toBeInTheDocument();
  });

  it('warns about paid tickets waiting, by branch, with a link to the board (kept from T4)', async () => {
    fakeApi(routes());
    renderAt();

    const alerts = await screen.findByRole('heading', { name: 'تنبيهات تشغيلية' });
    const section = alerts.closest('section');
    await waitFor(() =>
      expect(section).toHaveTextContent('يوجد 2 طلب مدفوع ينتظر الإسناد منذ أكثر من 15 دقيقة'),
    );
    expect(section).toHaveTextContent('فرع الغروب: 2 طلب');
    expect(
      within(section).getAllByRole('link', { name: 'فتح لوحة حضور الموظفين' })[0],
    ).toHaveAttribute('href', '/admin/availability');
    // Failed and pending refunds, late notifications: each linked to its page.
    expect(section).toHaveTextContent('2 استرداد فشل');
    expect(within(section).getAllByRole('link', { name: 'فتح الاستردادات' })[0]).toHaveAttribute(
      'href',
      '/admin/refunds',
    );
    expect(within(section).getByRole('link', { name: 'فتح إبلاغ العملاء' })).toHaveAttribute(
      'href',
      '/admin/notifications',
    );

    // The live panel adds up the board across branches: 3 + 1 waiting.
    const live = screen.getByRole('heading', { name: 'الحضور الآن' }).closest('section');
    expect(
      within(live).getByText('بانتظار موظف', { selector: 'dt' }).nextSibling,
    ).toHaveTextContent('4');
    expect(
      within(live).getByText('تجاوزت 15 دقيقة', { selector: 'dt' }).nextSibling,
    ).toHaveTextContent('2');
  });

  it('says so when there is nothing to act on', async () => {
    fakeApi(
      routes({
        'GET /admin/availability': {
          branches: [{ ...BOARD.branches[1], waiting: 0, waitingLong: 0 }],
        },
        'GET /admin/statistics/overview?period=30d': overview('30d', {
          refundsQueue: { pending: 0, pendingHalalas: 0, failed: 0 },
        }),
        'GET /admin/reports/notifications?days=7': {
          lateAfterMinutes: 30,
          outstanding: { count: 0, late: 0, oldest: [] },
        },
      }),
    );
    renderAt();
    expect(await screen.findByText('لا توجد تنبيهات تشغيلية الآن.')).toBeInTheDocument();
  });

  it('changing the period asks the server for that period', async () => {
    const user = userEvent.setup();
    const server = fakeApi(routes());
    renderAt();
    await screen.findByText('120');

    await user.click(screen.getByRole('button', { name: '7 أيام' }));

    await waitFor(() =>
      expect(server.calls.map((c) => c.path)).toEqual(
        expect.arrayContaining([
          '/admin/statistics/overview?period=7d',
          '/admin/statistics/trends?period=7d&granularity=day',
          '/admin/statistics/breakdowns?period=7d',
          '/admin/statistics/employees?period=7d&sort=completed&order=desc',
        ]),
      ),
    );
    expect(screen.getByRole('button', { name: '7 أيام' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a custom range is checked first, then asked for with from/to (ADR-047)', async () => {
    const user = userEvent.setup();
    const custom = {
      key: 'custom',
      days: 30,
      from: '2026-10-31T21:00:00.000Z',
      to: '2026-11-30T21:00:00.000Z',
      timezone: 'Asia/Riyadh',
    };
    const q = 'from=2026-11-01&to=2026-11-30';
    const server = fakeApi(
      routes({
        [`GET /admin/statistics/overview?${q}`]: { ...overview('30d'), period: custom },
        [`GET /admin/statistics/trends?${q}&granularity=day`]: {
          ...trends('30d', 'day'),
          period: custom,
        },
        [`GET /admin/statistics/breakdowns?${q}`]: { ...BREAKDOWNS, period: custom },
        [`GET /admin/statistics/employees?${q}&sort=completed&order=desc`]: {
          ...EMPLOYEES(),
          period: custom,
        },
      }),
    );
    renderAt();
    await screen.findByText('120');

    await user.click(screen.getByRole('button', { name: 'فترة مخصصة' }));
    const form = screen.getByRole('form', { name: 'فترة مخصصة' });
    const [from, to] = within(form).getAllByDisplayValue('');
    // Wrong order: answered in the page, no request.
    await user.type(from, '2026-11-30');
    await user.type(to, '2026-11-01');
    await user.click(within(form).getByRole('button', { name: 'عرض' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('يجب أن يسبق');
    expect(server.calls.some((c) => c.path.includes('from='))).toBe(false);

    await user.clear(from);
    await user.type(from, '2026-11-01');
    await user.clear(to);
    await user.type(to, '2026-11-30');
    await user.click(within(form).getByRole('button', { name: 'عرض' }));

    await waitFor(() =>
      expect(server.calls.map((c) => c.path)).toEqual(
        expect.arrayContaining([
          `/admin/statistics/overview?${q}`,
          `/admin/statistics/trends?${q}&granularity=day`,
          `/admin/statistics/breakdowns?${q}`,
          `/admin/statistics/employees?${q}&sort=completed&order=desc`,
        ]),
      ),
    );
    expect(screen.getByRole('button', { name: 'فترة مخصصة' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByText(/الفترة: من 1 .+ إلى 30 /)).toBeInTheDocument();
  });

  it('exports the employee table as CSV, built in the browser (ADR-047)', async () => {
    const user = userEvent.setup();
    const created = [];
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (blob) => {
        created.push(blob);
        return 'blob:test';
      },
      revokeObjectURL: () => {},
    });
    HTMLAnchorElement.prototype.click = vi.fn();
    fakeApi(routes());
    renderAt();
    await screen.findByText('منى');

    await user.click(screen.getByRole('button', { name: 'تصدير CSV' }));
    expect(created).toHaveLength(1);
    const text = await created[0].text();
    expect(text).toContain('"الموظف","الفرع"');
    expect(text).toContain('"سارة","فرع الغروب","نشط","متاح","1","3","30","0","45","100"');
    expect(text).toContain('"منى","فرع الغروب","نشط","","0","3","0","0","",""');
    expect(text).not.toMatch(/@|email/i);
  });

  it('charts carry a text summary and a data table; an empty period says so', async () => {
    fakeApi(
      routes({
        'GET /admin/statistics/trends?period=30d&granularity=day': trends('30d', 'day', [
          {
            start: '2026-12-08',
            tickets: 0,
            completed: 0,
            timedOut: 0,
            collectedHalalas: 0,
            refundedHalalas: 0,
          },
        ]),
      }),
    );
    renderAt();

    const status = await screen.findByRole('heading', { name: 'توزيع الطلبات حسب الحالة' });
    const card = status.closest('section');
    expect(card).toHaveTextContent('120 طلباً مدفوعاً');
    expect(within(card).getByText('عرض البيانات كجدول')).toBeInTheDocument();
    expect(within(card).getByRole('table')).toHaveTextContent('انتهت المهلة');

    const trend = screen.getByRole('heading', { name: 'حركة الطلبات' }).closest('section');
    expect(trend).toHaveTextContent('لا توجد بيانات في هذه الفترة.');
  });

  it('lists employee performance with "—" for no data, sortable through the server', async () => {
    const user = userEvent.setup();
    const server = fakeApi(routes());
    renderAt();

    const table = (await screen.findByRole('heading', { name: 'أداء الموظفين' })).closest(
      'section',
    );
    const rows = await within(table).findAllByRole('row');
    expect(rows[1]).toHaveTextContent('سارة');
    expect(rows[1]).toHaveTextContent('متاح'); // live status joined from the board
    expect(rows[1]).toHaveTextContent('100');
    expect(rows[2]).toHaveTextContent('منى');
    expect(rows[2]).toHaveTextContent('—');
    expect(table).not.toHaveTextContent('@');

    await user.click(within(table).getByRole('button', { name: 'نسبة الإنجاز' }));
    await waitFor(() =>
      expect(server.calls.map((c) => c.path)).toContain(
        '/admin/statistics/employees?period=30d&sort=completionRate&order=desc',
      ),
    );
  });

  it('keeps the live board when the statistics fail, and shows an error with retry', async () => {
    fakeApi(
      routes({
        'GET /admin/statistics/overview?period=30d': [
          500,
          { error: { code: 'INTERNAL_ERROR', message: 'حدث خطأ في الخادم' } },
        ],
      }),
    );
    renderAt();
    expect((await screen.findAllByText(/تعذّر تحميل البيانات/)).length).toBeGreaterThan(0);
    const live = screen.getByRole('heading', { name: 'الحضور الآن' }).closest('section');
    await waitFor(() => expect(live).toHaveTextContent('فرع الغروب'));
  });
});

describe('admin sidebar', () => {
  it('marks the current page and links only to real pages, including حسابي', async () => {
    fakeApi(routes());
    renderAt();
    const nav = await screen.findByRole('navigation', { name: 'قائمة الإدارة' });
    expect(within(nav).getByRole('link', { name: 'نظرة عامة' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'الطلبات' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'حسابي' })).toHaveAttribute('href', '/me');
    // ADR-047: the employees page now exists, so the sidebar links to it (before, no page meant no link).
    expect(within(nav).getByRole('link', { name: 'الموظفون' })).toHaveAttribute(
      'href',
      '/admin/employees',
    );
  });

  it('the mobile menu button opens and closes the drawer and says so', async () => {
    const user = userEvent.setup();
    fakeApi(routes());
    renderAt();
    const toggle = await screen.findByRole('button', { name: 'فتح القائمة' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'إغلاق القائمة' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'فتح القائمة' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('logout from the sidebar ends the session', async () => {
    const user = userEvent.setup();
    const server = fakeApi({ ...routes(), 'POST /staff/logout': {} });
    renderAt();
    await user.click(await screen.findByRole('button', { name: 'تسجيل الخروج' }));
    await waitFor(() => expect(server.calls.some((c) => c.path === '/staff/logout')).toBe(true));
  });
});
