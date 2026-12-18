import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.jsx';
import { fakeApi } from '../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const CTA = 'خدمة أخرى / لم تجد الخدمة المطلوبة؟';

const service = (slug, nameAr, priceHalalas = 10000, priceUnitLabel = null) => ({
  slug,
  nameAr,
  pricingModel: 'FIXED',
  priceHalalas,
  priceUnitLabel,
});

const SMALL = {
  category: {
    slug: 'student',
    nameAr: 'الخدمات الطلابية',
    serviceGroups: [
      {
        slug: 'certs',
        nameAr: 'الشهادات',
        services: [
          service('cert', 'استخراج شهادة دراسية'),
          service('print', 'طباعة بحث', 150, 'للصفحة'),
        ],
      },
    ],
  },
};

const LARGE = {
  category: {
    slug: 'student',
    nameAr: 'الخدمات الطلابية',
    serviceGroups: [
      {
        slug: 'certs',
        nameAr: 'الشهادات',
        services: [
          service('s1', 'استخراج شهادة دراسية'),
          service('s2', 'تصديق شهادة'),
          service('s3', 'ترجمة شهادة'),
        ],
      },
      {
        slug: 'print',
        nameAr: 'الطباعة',
        services: [
          service('s4', 'طباعة بحث'),
          service('s5', 'تغليف'),
          service('s6', 'تصوير مستندات'),
        ],
      },
    ],
  },
};

function renderCategory(data, routes = {}) {
  const server = fakeApi({ 'GET /categories/student': data, ...routes });
  render(
    <MemoryRouter initialEntries={['/c/student']}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

describe('Category page', () => {
  it('shows the banner, the breadcrumbs and a card per service with its price', async () => {
    renderCategory(SMALL);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'الخدمات الطلابية' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 خدمة/)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'مسار التصفح' })).toBeInTheDocument();

    const link = screen.getByRole('link', { name: 'استخراج شهادة دراسية' });
    expect(link).toHaveAttribute('href', '/s/cert');
    // Each price sits in the same card as its service (the exact text has direction marks, so match the digits).
    expect(link.closest('li')).toHaveTextContent(/100\.00/);
    expect(screen.getByRole('link', { name: 'طباعة بحث' }).closest('li')).toHaveTextContent(
      /1\.50.*للصفحة/,
    );
  });

  it('has no search box for a short list', async () => {
    renderCategory(SMALL);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByLabelText('ابحث عن خدمة')).not.toBeInTheDocument();
  });

  it('filters a long list as the visitor types, ignoring Arabic letter forms; a group without matches keeps its request button', async () => {
    const user = userEvent.setup();
    renderCategory(LARGE);
    const search = await screen.findByLabelText('ابحث عن خدمة');

    await user.type(search, 'شهاده');

    expect(screen.getByRole('link', { name: 'استخراج شهادة دراسية' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ترجمة شهادة' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'طباعة بحث' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'الشهادات' })).toBeInTheDocument();
    // ADR-066: the group stays, says it has no match, and still offers the custom request.
    const printing = screen.getByRole('region', { name: 'الطباعة' });
    expect(
      within(printing).getByText('لا توجد خدمات تطابق بحثك في هذه المجموعة.'),
    ).toBeInTheDocument();
    expect(within(printing).getByRole('button', { name: CTA })).toBeInTheDocument();
  });

  it('tells the visitor when nothing matches, and brings the list back when cleared', async () => {
    const user = userEvent.setup();
    renderCategory(LARGE);
    const search = await screen.findByLabelText('ابحث عن خدمة');

    await user.type(search, 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('لا توجد خدمات تطابق بحثك.');

    await user.clear(search);
    expect(within(document.body).getAllByRole('link', { name: /.+/ }).length).toBeGreaterThan(6);
    expect(screen.queryByText('لا توجد خدمات تطابق بحثك.')).not.toBeInTheDocument();
  });

  it('shows an empty message for a category without services', async () => {
    renderCategory({
      category: { slug: 'student', nameAr: 'الخدمات الطلابية', serviceGroups: [] },
    });
    expect(await screen.findByText('لا توجد خدمات في هذه الفئة حالياً.')).toBeInTheDocument();
  });
});

// ADR-066: "خدمة أخرى / لم تجد الخدمة المطلوبة؟" after every service group.
describe('custom service request', () => {
  const groupRegion = (name) => screen.getByRole('region', { name });

  async function openForm(user, group = 'الطباعة', routes = {}) {
    const server = renderCategory(LARGE, routes);
    await screen.findByRole('heading', { level: 1 });
    const button = within(groupRegion(group)).getByRole('button', { name: CTA });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    return { server, form: within(groupRegion(group)).getByRole('form') };
  }

  async function fill(user, form, over = {}) {
    const values = {
      'الاسم الكامل': 'سارة',
      'رقم الجوال': '٠٥٠١٢٣٤٥٦٧',
      'اسم الخدمة المطلوبة': 'تجليد حراري',
      'وصف الخدمة والتفاصيل': 'تجليد حراري للبحث الجامعي بغلاف شفاف.',
      ...over,
    };
    for (const [label, value] of Object.entries(values)) {
      if (value) await user.type(within(form).getByLabelText(label), value);
    }
  }

  it('every group has its own button, even when the search matches nothing', async () => {
    const user = userEvent.setup();
    renderCategory(LARGE);
    const search = await screen.findByLabelText('ابحث عن خدمة');
    expect(screen.getAllByRole('button', { name: CTA })).toHaveLength(2);
    await user.type(search, 'zzz');
    expect(screen.getAllByRole('button', { name: CTA })).toHaveLength(2);
    expect(within(groupRegion('الشهادات')).getByRole('button', { name: CTA })).toBeVisible();
  });

  it('asks only for name, mobile, service and description: no email, branch or file fields', async () => {
    const user = userEvent.setup();
    const { form } = await openForm(user);
    expect(within(form).getByLabelText('الاسم الكامل')).toBeInTheDocument();
    expect(within(form).getByLabelText('رقم الجوال')).toHaveAttribute('type', 'tel');
    expect(within(form).queryByLabelText(/البريد|email/i)).not.toBeInTheDocument();
    expect(within(form).queryByLabelText(/الفرع/)).not.toBeInTheDocument();
    expect(within(form).queryByRole('combobox')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(document.querySelector('input[type="email"]')).toBeNull();
  });

  it('checks required fields and the phone before sending anything', async () => {
    const user = userEvent.setup();
    const { server, form } = await openForm(user);
    await user.click(within(form).getByRole('button', { name: 'إرسال الطلب' }));
    expect(within(form).getAllByText('هذا الحقل مطلوب.')).toHaveLength(4);
    await fill(user, form, { 'رقم الجوال': '0112345678', 'وصف الخدمة والتفاصيل': 'قصير' });
    await user.click(within(form).getByRole('button', { name: 'إرسال الطلب' }));
    expect(within(form).getByText('أدخل رقم جوال سعودي صحيحاً.')).toBeInTheDocument();
    expect(within(form).getByText('اكتب 10 أحرف على الأقل.')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('sends the group of the clicked button with an Idempotency-Key, and shows the reference', async () => {
    const user = userEvent.setup();
    const { server, form } = await openForm(user, 'الطباعة', {
      'POST /service-requests': [201, { request: { reference: 'SR-ABCD2345' } }],
    });
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: 'إرسال الطلب' }));

    expect(await screen.findByRole('heading', { name: 'تم استلام طلبك' })).toHaveFocus();
    expect(screen.getByText('SR-ABCD2345')).toBeInTheDocument();
    expect(screen.getByText(/وسيراجعه فريق المكتب/)).toBeInTheDocument();
    const post = server.calls.find((c) => c.method === 'POST');
    expect(post.path).toBe('/service-requests');
    expect(post.body).toEqual({
      groupSlug: 'print',
      fullName: 'سارة',
      phone: '0501234567',
      requestedName: 'تجليد حراري',
      description: 'تجليد حراري للبحث الجامعي بغلاف شفاف.',
      website: '',
    });
    expect(post.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    // Not a booking: nothing about payment or tickets is called.
    expect(server.calls.some((c) => /bookings|payments/.test(c.path))).toBe(false);
  });

  it('shows the busy state, then the server error, and keeps the typed values', async () => {
    const user = userEvent.setup();
    let release;
    const { form } = await openForm(user, 'الشهادات', {
      'POST /service-requests': () =>
        new Promise((resolve) => {
          release = () =>
            resolve([409, { error: { code: 'DUPLICATE_SERVICE_REQUEST', message: 'dup' } }]);
        }),
    });
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: 'إرسال الطلب' }));
    expect(await within(form).findByRole('button', { name: 'جارٍ الإرسال…' })).toBeDisabled();
    release();
    expect(await within(form).findByRole('alert')).toHaveTextContent('لديك طلب مماثل قيد المراجعة');
    expect(within(form).getByLabelText('اسم الخدمة المطلوبة')).toHaveValue('تجليد حراري');
  });

  it('shows the server field error for a refused phone', async () => {
    const user = userEvent.setup();
    const { form } = await openForm(user, 'الطباعة', {
      'POST /service-requests': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'x',
            details: [{ path: 'phone', code: 'custom', message: 'invalid_saudi_mobile' }],
          },
        },
      ],
    });
    await fill(user, form);
    await user.click(within(form).getByRole('button', { name: 'إرسال الطلب' }));
    expect(await within(form).findByText('أدخل رقم جوال سعودي صحيحاً.')).toBeInTheDocument();
  });
});
