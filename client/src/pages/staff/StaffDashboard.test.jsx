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
    import('./StaffHome.jsx'),
    import('./StaffLayout.jsx'),
  ]);
}, 60_000);

afterEach(() => vi.unstubAllGlobals());

// M7 T7.2 (ADR-045): the employee's own statistics on /staff, the sidebar, and the heartbeat across employee pages.
// The existing ticket behaviour of /staff stays covered by StaffHome.test.jsx.

const ME = { staff: { id: 2, fullName: 'سارة', role: 'EMPLOYEE', mustChangePassword: false } };
const ACCOUNT = {
  account: {
    id: 2,
    fullName: 'سارة',
    email: 'sara@ramz.test',
    role: 'EMPLOYEE',
    active: true,
    branch: { id: 1, nameAr: 'فرع الغروب' },
    maxOpenTickets: 3,
    createdAt: '2026-11-01T08:00:00.000Z',
  },
};
const PRESENCE = { presence: { status: 'idle', pref: 'AVAILABLE', openTickets: 1, capacity: 3 } };
const period = (key) => ({ key, days: Number.parseInt(key, 10), timezone: 'Asia/Riyadh' });
const stats = (key, over = {}) => ({
  period: period(key),
  completed: 12,
  timedOut: 1,
  avgProcessingSeconds: 5400,
  open: { assigned: 1, inProgress: 2, total: 3 },
  awaitingNotification: 4,
  ...over,
});
const trend = (key, buckets) => ({
  period: period(key),
  granularity: 'day',
  buckets: buckets ?? [
    { start: '2026-12-07', completed: 5 },
    { start: '2026-12-08', completed: 7 },
  ],
});

function routes(over = {}) {
  return {
    'GET /staff/me': ME,
    'GET /me': ACCOUNT,
    'POST /staff/heartbeat': PRESENCE,
    'GET /staff/tickets': { serverNow: '2026-12-08T10:00:00.000Z', tickets: [] },
    'GET /staff/statistics/overview?period=30d': stats('30d'),
    'GET /staff/statistics/overview?period=7d': stats('7d', { completed: 3 }),
    'GET /staff/statistics/trends?period=30d': trend('30d'),
    'GET /staff/statistics/trends?period=7d': trend('7d'),
    ...over,
  };
}

function renderAt(path = '/staff') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

// Once the lazy chart chunk is loaded (by an earlier test), Recharts renders in the same commit as the KPIs, and its
// first render in jsdom (text measured through the DOM) can take more than Testing Library's 1 s default. Only the
// waiting ceiling is longer; every assertion is unchanged. In a real browser the page renders at once.
const SLOW_RENDER = { timeout: 5000 };

const kpi = (label) => screen.getByRole('heading', { name: label }).closest('article');

describe('employee dashboard (T7.2)', () => {
  it('shows the six personal KPIs from the server', async () => {
    fakeApi(routes());
    renderAt();

    expect(
      await screen.findByRole('heading', { name: 'لوحة التحكم', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/أهلاً سارة/)).toBeInTheDocument();
    await screen.findByText('12', {}, SLOW_RENDER);
    expect(kpi('الطلبات المكتملة')).toHaveTextContent('12');
    expect(kpi('الطلبات المفتوحة')).toHaveTextContent('3');
    expect(kpi('الطلبات قيد التنفيذ')).toHaveTextContent('2');
    expect(kpi('الطلبات منتهية المهلة')).toHaveTextContent('1');
    expect(kpi('متوسط وقت الإنجاز')).toHaveTextContent('1 س 30 د');
    expect(kpi('الطلبات بانتظار إبلاغ العميل')).toHaveTextContent('4');
    expect(screen.getByText(/الفرع: فرع الغروب/)).toBeInTheDocument();
  });

  it('only ever asks for its OWN statistics: no admin endpoint, no employee id', async () => {
    const server = fakeApi(routes());
    renderAt();
    await screen.findByText('12', {}, SLOW_RENDER);
    const paths = server.calls.map((c) => c.path);
    expect(paths.some((p) => p.startsWith('/admin'))).toBe(false);
    expect(paths.some((p) => /employeeId|staffId/.test(p))).toBe(false);
  });

  it('summarises the completed-tickets chart in text, and changes period on request', async () => {
    const user = userEvent.setup();
    const server = fakeApi(routes());
    renderAt();

    const card = (await screen.findByRole('heading', { name: 'طلباتي المكتملة يومياً' })).closest(
      'section',
    );
    expect(card).toHaveTextContent('أكملت 12 طلباً');
    expect(within(card).getByRole('table')).toHaveTextContent('7');

    await user.click(screen.getByRole('button', { name: '7 أيام' }));
    await waitFor(() => expect(kpi('الطلبات المكتملة')).toHaveTextContent('3'));
    expect(server.calls.map((c) => c.path)).toContain('/staff/statistics/trends?period=7d');
  });

  it('an empty period shows an empty state, not a flat line', async () => {
    fakeApi(
      routes({
        'GET /staff/statistics/trends?period=30d': trend('30d', [
          { start: '2026-12-08', completed: 0 },
        ]),
      }),
    );
    renderAt();
    expect(await screen.findByText('لا توجد طلبات مكتملة في هذه الفترة بعد.')).toBeInTheDocument();
  });

  it('a statistics failure shows an error but the ticket lists and status card still work', async () => {
    fakeApi(
      routes({
        'GET /staff/statistics/overview?period=30d': [
          500,
          { error: { code: 'INTERNAL_ERROR', message: 'حدث خطأ في الخادم' } },
        ],
      }),
    );
    renderAt();
    expect(await screen.findByText(/تعذّر تحميل البيانات/)).toBeInTheDocument();
    expect(await screen.findByText(/لا توجد طلبات مفتوحة الآن/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'بدء استراحة' })).toBeInTheDocument();
  });
});

describe('employee sidebar and heartbeat', () => {
  it('shows the branch and the server-computed status, and marks the active page', async () => {
    fakeApi(routes());
    renderAt();
    const nav = await screen.findByRole('navigation', { name: 'قائمة الموظف' });
    expect(within(nav).getByRole('link', { name: 'لوحة التحكم' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'طلباتي' })).toHaveAttribute(
      'href',
      '/staff/tickets',
    );
    expect(within(nav).getByRole('link', { name: 'حسابي' })).toHaveAttribute('href', '/me');
    expect(await screen.findByText('حالتي: متاح')).toBeInTheDocument();
    expect(screen.getAllByText('فرع الغروب').length).toBeGreaterThan(0);
  });

  it('keeps ONE heartbeat while moving between employee pages', async () => {
    const user = userEvent.setup();
    const server = fakeApi(routes());
    renderAt();
    await screen.findByText('12', {}, SLOW_RENDER);

    const nav = screen.getByRole('navigation', { name: 'قائمة الموظف' });
    await user.click(within(nav).getByRole('link', { name: 'طلباتي' }));
    expect(await screen.findByRole('heading', { name: 'طلباتي', level: 1 })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'طلباتي' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Same layout instance: the first beat was not repeated by a remount, and the status is still shown.
    expect(server.calls.filter((c) => c.path === '/staff/heartbeat')).toHaveLength(1);
    expect(screen.getByText('حالتي: متاح')).toBeInTheDocument();
  });

  it('the heartbeat also runs on /me for an employee (same employee frame)', async () => {
    const server = fakeApi(routes());
    renderAt('/me');
    expect(await screen.findByRole('heading', { name: 'حسابي', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'قائمة الموظف' })).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.filter((c) => c.path === '/staff/heartbeat').length).toBeGreaterThan(0),
    );
  });
});
