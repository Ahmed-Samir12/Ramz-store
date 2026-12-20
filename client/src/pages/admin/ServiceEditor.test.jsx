import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { createField } from '../../lib/formBuilder.js';
import { fakeApi } from '../../test/fakeApi.js';
import { buildBody } from './ServiceEditor.jsx';

afterEach(() => vi.unstubAllGlobals());

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const GROUPS = { groups: [{ id: 7, nameAr: 'الطباعة', category: { nameAr: 'الطلابية' } }] };
const NAME = /^[a-z][a-z0-9_]{0,30}$/;

function renderEditor(extraRoutes = {}, path = '/admin/services/new') {
  const server = fakeApi({
    'GET /staff/me': ME,
    'GET /admin/service-groups': GROUPS,
    'GET /admin/services': { services: [] },
    ...extraRoutes,
  });
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

async function fillBasics(user) {
  await user.selectOptions(await screen.findByLabelText('التصنيف / المجموعة'), '7');
  await user.type(screen.getByLabelText(/المعرّف/), 'printing');
  await user.type(screen.getByLabelText('اسم الخدمة'), 'طباعة');
  await user.type(screen.getByLabelText('الوصف'), 'وصف الخدمة');
  await user.type(screen.getByLabelText('السعر بالريال'), '25.50');
}

const saveButton = () => screen.getByRole('button', { name: 'حفظ' });
const postOf = (server) => server.calls.find((call) => call.method === 'POST');

describe('buildBody', () => {
  const values = {
    serviceGroupId: '7',
    slug: 'printing',
    nameAr: 'طباعة',
    descriptionAr: 'وصف',
    pricingModel: 'FIXED',
    price: ' 25.50 ',
    priceUnitLabel: 'ignored',
    requiredDocs: 'الهوية\n\n  الإقامة  \n',
    sortOrder: '',
  };
  const fields = [{ ...createField('date', []), label: 'تاريخ' }];

  it('keeps the price as text, drops the unit of a fixed price, and cleans the documents', () => {
    const { body } = buildBody(values, true, fields);
    expect(body.price).toBe('25.50');
    expect(body.priceUnitLabel).toBeNull();
    expect(body.requiredDocsAr).toEqual(['الهوية', 'الإقامة']);
    expect(body.formSchema).toEqual({
      fields: [{ name: fields[0].name, label: 'تاريخ', type: 'date', required: false }],
    });
    expect(body.slug).toBe('printing');
    expect(body.sortOrder).toBe(0);
  });

  it('never sends the slug when editing', () => {
    expect(buildBody(values, false, fields).body).not.toHaveProperty('slug');
  });

  it('sends no formSchema at all when the old form is left as it is', () => {
    expect(buildBody(values, false, null).body).not.toHaveProperty('formSchema');
  });
});

describe('ServiceEditor: building the form', () => {
  it('has no JSON box, and shows a preview that follows what is typed', async () => {
    const user = userEvent.setup();
    renderEditor();
    await screen.findByLabelText('التصنيف / المجموعة');
    expect(screen.queryByLabelText(/JSON/)).not.toBeInTheDocument();
    const preview = screen.getByRole('complementary', { name: 'معاينة النموذج' });
    expect(within(preview).getByText('لا توجد حقول.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    expect(within(preview).getByText('بدون عنوان')).toBeInTheDocument(); // a blank label does not break it
    await user.type(screen.getByLabelText('عنوان الحقل 1'), 'اسم الطالب');
    await user.click(screen.getByLabelText('حقل إلزامي (الحقل 1)'));
    expect(within(preview).getByLabelText('اسم الطالب *')).toBeDisabled();
  });

  it('adds fields of every type with their own settings, then posts the same JSON shape as before', async () => {
    const user = userEvent.setup();
    const server = renderEditor({ 'POST /admin/services': [201, { service: { id: 1 } }] });
    await fillBasics(user);

    const add = async (type) => {
      await user.selectOptions(screen.getByLabelText('نوع الحقل الجديد'), type);
      await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    };
    await add('text');
    await add('number');
    await add('select');
    await add('date');
    await add('checkbox');

    await user.type(screen.getByLabelText('عنوان الحقل 1'), 'الاسم');
    await user.type(screen.getByLabelText('أقصى عدد حروف للحقل 1'), '50');
    await user.type(screen.getByLabelText('عنوان الحقل 2'), 'العمر');
    await user.type(screen.getByLabelText('الحد الأدنى للحقل 2'), '1');
    await user.type(screen.getByLabelText('الحد الأقصى للحقل 2'), '120');
    await user.type(screen.getByLabelText('عنوان الحقل 3'), 'النوع');
    await user.type(screen.getByLabelText('الخيار 1 للحقل 3'), 'أ');
    await user.type(screen.getByLabelText('الخيار 2 للحقل 3'), 'ب');
    await user.type(screen.getByLabelText('عنوان الحقل 4'), 'التاريخ');
    await user.type(screen.getByLabelText('عنوان الحقل 5'), 'أوافق');
    await user.click(screen.getByLabelText('يجب تحديد الخانة (الحقل 5)'));

    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'الخدمات' });
    const { formSchema } = postOf(server).body;
    expect(formSchema.fields.map((f) => [f.label, f.type, f.required])).toEqual([
      ['الاسم', 'text', false],
      ['العمر', 'number', false],
      ['النوع', 'select', false],
      ['التاريخ', 'date', false],
      ['أوافق', 'checkbox', true],
    ]);
    expect(formSchema.fields[0].maxLength).toBe(50);
    expect(formSchema.fields[1]).toMatchObject({ min: 1, max: 120 });
    expect(formSchema.fields[2].options).toEqual(['أ', 'ب']);
    const names = formSchema.fields.map((f) => f.name);
    expect(new Set(names).size).toBe(5);
    for (const name of names) expect(name).toMatch(NAME);
  });

  it('does not call the API while a field has a problem, and shows it next to that field', async () => {
    const user = userEvent.setup();
    const server = renderEditor();
    await fillBasics(user);
    await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    await user.click(saveButton());
    expect(await screen.findByText('اكتب عنوان الحقل')).toBeInTheDocument();
    expect(postOf(server)).toBeUndefined();
  });

  it('moves a field without changing its name, and removes one', async () => {
    const user = userEvent.setup();
    const server = renderEditor({ 'POST /admin/services': [201, { service: { id: 1 } }] });
    await fillBasics(user);
    await user.selectOptions(screen.getByLabelText('نوع الحقل الجديد'), 'date');
    await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    await user.type(screen.getByLabelText('عنوان الحقل 1'), 'أول');
    await user.type(screen.getByLabelText('عنوان الحقل 2'), 'ثاني');
    await user.type(screen.getByLabelText('عنوان الحقل 3'), 'ثالث');

    await user.click(screen.getByRole('button', { name: 'نقل الحقل 2 إلى الأعلى' }));
    await user.click(screen.getByRole('button', { name: 'حذف الحقل 3' }));
    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'الخدمات' });
    expect(postOf(server).body.formSchema.fields.map((f) => f.label)).toEqual(['ثاني', 'أول']);
  });

  it('stops adding at 20 fields', async () => {
    const user = userEvent.setup();
    renderEditor();
    await screen.findByLabelText('التصنيف / المجموعة');
    const add = screen.getByRole('button', { name: 'إضافة حقل' });
    for (let i = 0; i < 20; i += 1) await user.click(add);
    expect(add).toBeDisabled();
    expect(screen.getByText(/وصلت إلى الحد الأقصى/)).toBeInTheDocument();
  });

  it('shows a credential-field problem from the server next to the field it is about', async () => {
    const user = userEvent.setup();
    renderEditor({
      'POST /admin/services': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'x',
            details: [
              {
                path: 'formSchema.fields.0.label',
                code: 'custom',
                message: 'credential_field_not_allowed',
              },
            ],
          },
        },
      ],
    });
    await fillBasics(user);
    await user.click(screen.getByRole('button', { name: 'إضافة حقل' }));
    await user.type(screen.getByLabelText('عنوان الحقل 1'), 'كلمة مرور أبشر');
    await user.click(saveButton());
    const card = (await screen.findByText(/لا يُسمح بحقول تطلب كلمات مرور/)).closest('fieldset');
    expect(within(card).getByLabelText('عنوان الحقل 1')).toBeInTheDocument();
  });
});

describe('ServiceEditor: the quantity field of a per-unit price', () => {
  const choosePerUnit = async (user) => {
    await user.selectOptions(await screen.findByLabelText('نموذج السعر'), 'PER_UNIT');
  };

  it('is added, locked and explained when the price becomes per unit, and removed when it stops', async () => {
    const user = userEvent.setup();
    renderEditor();
    await choosePerUnit(user);
    expect(screen.getByText(/أُضيف حقل العدد/)).toBeInTheDocument();
    expect(screen.getByLabelText('عنوان الحقل 1')).toHaveValue('العدد');
    expect(screen.getByLabelText('حذف الحقل 1')).toBeDisabled();
    expect(screen.getByLabelText('الحد الأدنى للحقل 1')).toBeDisabled();
    expect(screen.getByLabelText('حقل إلزامي (الحقل 1)')).toBeDisabled();
    expect(screen.queryByLabelText('نوع الحقل 1')).not.toBeInTheDocument(); // type is locked

    await user.selectOptions(screen.getByLabelText('نموذج السعر'), 'MONTHLY');
    expect(screen.getByText(/حُذف حقل العدد/)).toBeInTheDocument();
    expect(screen.queryByLabelText('عنوان الحقل 1')).not.toBeInTheDocument();
  });

  it('is sent with the form when saving a per-unit service', async () => {
    const user = userEvent.setup();
    const server = renderEditor({ 'POST /admin/services': [201, { service: { id: 1 } }] });
    await fillBasics(user);
    await choosePerUnit(user);
    await user.type(screen.getByLabelText('وحدة السعر'), 'للنسخة');
    await user.type(screen.getByLabelText('الحد الأقصى للحقل 1'), '500');
    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'الخدمات' });
    expect(postOf(server).body.formSchema.fields[0]).toEqual({
      name: 'quantity',
      label: 'العدد',
      type: 'number',
      required: true,
      min: 1,
      max: 500,
    });
  });

  it('shows the answer of the server when the largest total is too big', async () => {
    const user = userEvent.setup();
    renderEditor({
      'POST /admin/services': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'x',
            details: [
              { path: 'formSchema.fields.0.max', code: 'custom', message: 'total_exceeds_limit' },
            ],
          },
        },
      ],
    });
    await fillBasics(user);
    await choosePerUnit(user);
    await user.type(screen.getByLabelText('وحدة السعر'), 'للنسخة');
    await user.click(saveButton());
    expect(await screen.findByText(/يتجاوز الحد المسموح للمبلغ/)).toBeInTheDocument();
  });
});

describe('ServiceEditor: editing a saved service', () => {
  const SAVED = {
    id: 5,
    serviceGroupId: 7,
    slug: 'printing',
    nameAr: 'طباعة',
    descriptionAr: 'وصف',
    pricingModel: 'FIXED',
    priceHalalas: 2550,
    priceUnitLabel: null,
    requiredDocsAr: [],
    sortOrder: 0,
    active: true,
    formSchema: {
      fields: [
        { name: 'full_name', label: 'الاسم', type: 'text', required: true, maxLength: 100 },
        { name: 'kind', label: 'النوع', type: 'select', required: false, options: ['أ', 'ب'] },
      ],
    },
  };
  const open = (service = SAVED) =>
    renderEditor(
      {
        'GET /admin/services/5': { service },
        'PATCH /admin/services/5': { service },
      },
      '/admin/services/5',
    );
  const patchOf = (server) => server.calls.find((call) => call.method === 'PATCH');

  it('loads the fields, locks the type of a saved field, and keeps names when labels change and fields move', async () => {
    const user = userEvent.setup();
    const server = open();
    expect(await screen.findByLabelText('عنوان الحقل 1')).toHaveValue('الاسم');
    expect(screen.queryByLabelText('نوع الحقل 1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('نوع الحقل 2')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('عنوان الحقل 1'));
    await user.type(screen.getByLabelText('عنوان الحقل 1'), 'اسم العميل');
    await user.click(screen.getByRole('button', { name: 'نقل الحقل 1 إلى الأسفل' }));
    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'الخدمات' });

    const { formSchema, ...rest } = patchOf(server).body;
    expect(rest).not.toHaveProperty('slug');
    expect(formSchema.fields.map((f) => [f.name, f.label])).toEqual([
      ['kind', 'النوع'],
      ['full_name', 'اسم العميل'],
    ]);
  });

  it('adds the quantity field when an old per-unit service has none, so saving repairs it', async () => {
    open({ ...SAVED, pricingModel: 'PER_UNIT', priceUnitLabel: 'للنسخة' });
    expect(await screen.findByLabelText('عنوان الحقل 1')).toHaveValue('العدد');
    expect(screen.getByLabelText('عنوان الحقل 2')).toHaveValue('الاسم');
  });

  it('shows a form the builder cannot represent read-only, and leaves it alone when saving', async () => {
    const user = userEvent.setup();
    const odd = { fields: [{ name: 'a', label: 'x', type: 'file', required: true }], extra: 1 };
    const server = open({ ...SAVED, formSchema: odd });
    expect(await screen.findByText(/بصيغة قديمة/)).toBeInTheDocument();
    expect(screen.getByText(/"type": "file"/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'إضافة حقل' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'معاينة النموذج' })).not.toBeInTheDocument();

    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'الخدمات' });
    expect(patchOf(server).body).not.toHaveProperty('formSchema');
  });

  it('starts a new form on request, replacing the old one', async () => {
    const user = userEvent.setup();
    const server = open({ ...SAVED, formSchema: { fields: 'broken' } });
    await user.click(await screen.findByRole('button', { name: 'ابدأ نموذجاً جديداً' }));
    expect(screen.getByRole('button', { name: 'إضافة حقل' })).toBeInTheDocument();
    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'الخدمات' });
    expect(patchOf(server).body.formSchema).toEqual({ fields: [] });
  });
});
