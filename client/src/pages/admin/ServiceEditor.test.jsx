import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';
import { buildBody } from './ServiceEditor.jsx';

afterEach(() => vi.unstubAllGlobals());

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const GROUPS = { groups: [{ id: 7, nameAr: 'الطباعة', category: { nameAr: 'الطلابية' } }] };

function renderEditor(extraRoutes = {}) {
  const server = fakeApi({
    'GET /staff/me': ME,
    'GET /admin/service-groups': GROUPS,
    'GET /admin/services': { services: [] },
    ...extraRoutes,
  });
  render(
    <MemoryRouter initialEntries={['/admin/services/new']}>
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
    formSchemaText: '{"fields":[]}',
    sortOrder: '',
  };

  it('keeps the price as text, drops the unit of a fixed price, and cleans the documents', () => {
    const { body } = buildBody(values, true);
    expect(body.price).toBe('25.50');
    expect(body.priceUnitLabel).toBeNull();
    expect(body.requiredDocsAr).toEqual(['الهوية', 'الإقامة']);
    expect(body.formSchema).toEqual({ fields: [] });
    expect(body.slug).toBe('printing');
    expect(body.sortOrder).toBe(0);
  });

  it('never sends the slug when editing', () => {
    expect(buildBody(values, false).body).not.toHaveProperty('slug');
  });

  it('reports broken JSON instead of a body', () => {
    expect(buildBody({ ...values, formSchemaText: '{"fields": [' }, true)).toEqual({
      jsonError: true,
    });
  });
});

describe('ServiceEditor', () => {
  it('does not call the API when the form JSON is invalid', async () => {
    const user = userEvent.setup();
    const server = renderEditor();
    await fillBasics(user);
    const json = screen.getByLabelText(/نموذج بيانات العميل/);
    await user.clear(json);
    await user.type(json, '{{ not json');
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByText(/ليس JSON صحيحاً/)).toBeInTheDocument();
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('posts the price as text and returns to the list after saving', async () => {
    const user = userEvent.setup();
    const server = renderEditor({ 'POST /admin/services': [201, { service: { id: 1 } }] });
    await fillBasics(user);
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByRole('heading', { name: 'الخدمات' })).toBeInTheDocument();
    const post = server.calls.find((call) => call.method === 'POST');
    expect(post.path).toBe('/admin/services');
    expect(post.body.price).toBe('25.50');
    expect(post.body.serviceGroupId).toBe(7);
  });

  it('shows the credential-field problem the server reports', async () => {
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
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    const alert = await screen.findByText(/مشاكل في النموذج/);
    expect(within(alert).getByText(/لا يُسمح بحقول تطلب كلمات مرور/)).toBeInTheDocument();
  });

  it('previews the form live and survives odd JSON', async () => {
    renderEditor();
    await screen.findByLabelText('التصنيف / المجموعة');
    const preview = screen.getByRole('complementary', { name: 'معاينة النموذج' });
    expect(within(preview).getByLabelText(/الاسم الكامل/)).toBeDisabled();
    const json = screen.getByLabelText(/نموذج بيانات العميل/);
    // fireEvent: user-event treats [ and { as key commands
    fireEvent.change(json, {
      target: { value: '{"fields":[null,5,{"type":"select","label":"x","options":[1,"a"]}]}' },
    });
    expect(within(preview).getByLabelText('x')).toBeInTheDocument();
  });
});
