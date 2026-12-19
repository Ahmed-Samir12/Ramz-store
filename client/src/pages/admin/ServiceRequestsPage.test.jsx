import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

// ADR-066: the admin side of customer service requests (queue, detail, create the service, WhatsApp).
const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const GROUPS = {
  groups: [
    {
      id: 9,
      categoryId: 4,
      nameAr: 'عقود',
      active: true,
      category: { nameAr: 'المنشآت', active: true },
    },
    {
      id: 7,
      categoryId: 3,
      nameAr: 'الطباعة',
      active: true,
      category: { nameAr: 'الطلابية', active: true },
    },
    {
      id: 8,
      categoryId: 3,
      nameAr: 'قديمة',
      active: false,
      category: { nameAr: 'الطلابية', active: true },
    },
  ],
};
const CATEGORIES = { categories: [{ id: 3, nameAr: 'الطلابية', active: true }] };
const COUNTS = { PENDING: 1, IN_REVIEW: 0, SERVICE_CREATED: 1, REJECTED: 0 };
const ROW = {
  id: 5,
  reference: 'SR-ABCD2345',
  requestedName: 'تجليد حراري',
  status: 'PENDING',
  categoryId: 3,
  categoryName: 'الطلابية',
  createdAt: '2026-12-18T09:00:00.000Z',
  notifiedAt: null,
  createdService: null,
};
const DETAIL = {
  ...ROW,
  source: 'WEBSITE',
  customerName: 'سارة',
  customerPhone: '966501234567',
  description: 'تجليد حراري للبحث الجامعي.',
  rejectReason: null,
  categoryActive: true,
  reviewedAt: null,
  reviewedBy: null,
  decidedAt: null,
  decidedBy: null,
  notifiedBy: null,
  anonymized: false,
  whatsappUrl: null,
};
const WA = 'https://wa.me/966501234567?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%D9%8B';
const CONVERTED = {
  ...DETAIL,
  status: 'SERVICE_CREATED',
  decidedAt: '2026-12-18T10:00:00.000Z',
  decidedBy: 'مدير',
  createdService: {
    id: 40,
    slug: 'thermal-binding',
    nameAr: 'تجليد حراري',
    pricingModel: 'FIXED',
    priceHalalas: 2500,
    priceUnitLabel: null,
    publiclyVisible: true,
    url: 'http://localhost:5173/s/thermal-binding',
  },
  whatsappUrl: WA,
};

function renderAt(path, routes) {
  const server = fakeApi({
    'GET /staff/me': ME,
    'GET /admin/service-groups': GROUPS,
    'GET /admin/categories': CATEGORIES,
    ...routes,
  });
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

describe('admin: service requests queue', () => {
  it('is in the admin menu and lists requests with reference, service, category, date and status (no phone)', async () => {
    renderAt('/admin/service-requests', {
      'GET /admin/service-requests?status=PENDING': { requests: [ROW], counts: COUNTS },
    });
    expect(
      await screen.findByRole('heading', { name: 'طلبات الخدمات الجديدة', level: 1 }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'قائمة الإدارة' });
    expect(within(nav).getByRole('link', { name: /طلبات الخدمات الجديدة/ })).toHaveAttribute(
      'href',
      '/admin/service-requests',
    );
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'SR-ABCD2345' })).toHaveAttribute(
      'href',
      '/admin/service-requests/5',
    );
    expect(within(table).getByText('تجليد حراري')).toBeInTheDocument();
    expect(within(table).getByText('الطلابية')).toBeInTheDocument();
    expect(within(table).getByText('جديد')).toBeInTheDocument();
    expect(table).not.toHaveTextContent('966501234567');
    expect(screen.getByRole('button', { name: 'جديدة (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('filters by status and by category', async () => {
    const user = userEvent.setup();
    const server = renderAt('/admin/service-requests', {
      'GET /admin/service-requests?status=PENDING': { requests: [ROW], counts: COUNTS },
      'GET /admin/service-requests?status=SERVICE_CREATED': { requests: [], counts: COUNTS },
      'GET /admin/service-requests?status=SERVICE_CREATED&categoryId=3': {
        requests: [],
        counts: COUNTS,
      },
      'GET /admin/service-requests': { requests: [ROW], counts: COUNTS },
    });
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: /أُنشئت الخدمة/ }));
    expect(await screen.findByText('لا توجد طلبات في هذه القائمة.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('التصنيف'), '3');
    await user.click(screen.getByRole('button', { name: 'الكل' }));
    const paths = server.calls
      .map((c) => c.path)
      .filter((p) => p.startsWith('/admin/service-requests'));
    expect(paths).toEqual(
      expect.arrayContaining([
        '/admin/service-requests?status=PENDING',
        '/admin/service-requests?status=SERVICE_CREATED',
        '/admin/service-requests?status=SERVICE_CREATED&categoryId=3',
        '/admin/service-requests?categoryId=3',
      ]),
    );
  });
});

describe('admin: one service request', () => {
  it('shows the customer, starts the review and rejects with an optional reason', async () => {
    const user = userEvent.setup();
    const server = renderAt('/admin/service-requests/5', {
      'GET /admin/service-requests/5': { request: DETAIL },
      'POST /admin/service-requests/5/review': { changed: true, status: 'IN_REVIEW' },
      'POST /admin/service-requests/5/reject': { changed: true, status: 'REJECTED' },
    });
    expect(await screen.findByText('سارة')).toBeInTheDocument();
    expect(screen.getByText('+966501234567')).toBeInTheDocument();
    expect(screen.getByText('تجليد حراري للبحث الجامعي.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'إنشاء الخدمة' })).toHaveAttribute(
      'href',
      '/admin/service-requests/5/create-service',
    );
    // No WhatsApp action before a service exists.
    expect(screen.queryByRole('link', { name: 'إبلاغ العميل عبر واتساب' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'بدء المراجعة' }));
    await user.click(await screen.findByRole('button', { name: 'رفض الطلب' }));
    await user.type(screen.getByLabelText(/سبب الرفض/), 'خارج نطاق عملنا');
    await user.click(screen.getByRole('button', { name: 'تأكيد الرفض' }));
    const posts = server.calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => [c.path, c.body])).toEqual([
      ['/admin/service-requests/5/review', {}],
      ['/admin/service-requests/5/reject', { reason: 'خارج نطاق عملنا' }],
    ]);
  });

  it('after the service is created: opens WhatsApp, and records the notification only after "تم إرسال الرسالة" is confirmed', async () => {
    const user = userEvent.setup();
    let notified = false;
    const server = renderAt('/admin/service-requests/5', {
      'GET /admin/service-requests/5': () => ({
        request: notified
          ? { ...CONVERTED, notifiedAt: '2026-12-18T11:00:00.000Z', notifiedBy: 'مدير' }
          : CONVERTED,
      }),
      'POST /admin/service-requests/5/notified': () => {
        notified = true;
        return {
          alreadyNotified: false,
          notifiedAt: '2026-12-18T11:00:00.000Z',
          notifiedBy: 'مدير',
        };
      },
    });
    const wa = await screen.findByRole('link', { name: 'إبلاغ العميل عبر واتساب' });
    expect(wa).toHaveAttribute('href', WA);
    expect(wa).toHaveAttribute('target', '_blank');
    expect(wa).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('button', { name: 'بدء المراجعة' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'إنشاء الخدمة' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'تم إرسال الرسالة' }));
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false); // the first click only asks
    expect(screen.getByText('هل أُرسلت الرسالة للعميل فعلاً؟')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'نعم، تم الإرسال' }));
    expect(await screen.findByText(/أُبلغ العميل بواسطة مدير/)).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
      '/admin/service-requests/5/notified',
    ]);
  });

  it('never renders a WhatsApp link that is not https://wa.me/', async () => {
    renderAt('/admin/service-requests/5', {
      'GET /admin/service-requests/5': {
        request: { ...CONVERTED, whatsappUrl: 'https://evil.example/966501234567' },
      },
    });
    expect(await screen.findByText('رقم الجوال غير صالح لإنشاء رابط واتساب.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'إبلاغ العميل عبر واتساب' })).not.toBeInTheDocument();
  });
});

describe('admin: create a service from a request', () => {
  it('pre-fills the editor, offers only visible groups, has no documents field, and posts to the request route', async () => {
    const user = userEvent.setup();
    const server = renderAt('/admin/service-requests/5/create-service', {
      'GET /admin/service-requests/5': { request: DETAIL },
      'POST /admin/service-requests/5/create-service': [
        201,
        { request: { id: 5, status: 'SERVICE_CREATED' }, service: { id: 40 } },
      ],
    });
    expect(await screen.findByLabelText('اسم الخدمة')).toHaveValue('تجليد حراري');
    expect(screen.getByLabelText('الوصف')).toHaveValue('تجليد حراري للبحث الجامعي.');
    const group = screen.getByLabelText('التصنيف / المجموعة');
    expect(group).toHaveValue('7'); // the only visible group of the request's category
    const order = within(group)
      .getAllByRole('option')
      .map((option) => option.value)
      .filter(Boolean);
    expect(order).toEqual(['7', '9']); // the request's category first
    expect(within(group).queryByRole('option', { name: /قديمة/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('المستندات المطلوبة')).not.toBeInTheDocument();
    // The visual booking-form builder is there (same editor as the catalog).
    expect(screen.getByRole('region', { name: 'حقول نموذج بيانات العميل' })).toBeInTheDocument();

    await user.clear(screen.getByLabelText('اسم الخدمة'));
    await user.type(screen.getByLabelText('اسم الخدمة'), 'تجليد حراري للأبحاث');
    await user.type(screen.getByLabelText(/المعرّف/), 'thermal-binding');
    await user.type(screen.getByLabelText('السعر بالريال'), '25');
    await user.click(screen.getByRole('button', { name: 'إنشاء الخدمة ونشرها' }));

    const post = server.calls.find((c) => c.method === 'POST');
    expect(post.path).toBe('/admin/service-requests/5/create-service');
    expect(post.body).toMatchObject({
      serviceGroupId: 7,
      slug: 'thermal-binding',
      nameAr: 'تجليد حراري للأبحاث',
      descriptionAr: 'تجليد حراري للبحث الجامعي.',
      pricingModel: 'FIXED',
      price: '25',
      formSchema: { fields: [] },
    });
    expect(post.body).not.toHaveProperty('requiredDocsAr');
    expect(post.body).not.toHaveProperty('active');
  });

  it('refuses to open the editor for a closed request', async () => {
    renderAt('/admin/service-requests/5/create-service', {
      'GET /admin/service-requests/5': { request: { ...DETAIL, status: 'REJECTED' } },
    });
    expect(await screen.findByText(/هذا الطلب مغلق/)).toBeInTheDocument();
    expect(screen.queryByLabelText('اسم الخدمة')).not.toBeInTheDocument();
  });
});
