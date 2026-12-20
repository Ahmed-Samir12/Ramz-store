import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.jsx';
import { fakeApi } from '../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const SERVICE = {
  slug: 'printing',
  nameAr: 'طباعة',
  groupNameAr: 'الطباعة',
  category: { slug: 'student', nameAr: 'الخدمات الطلابية' },
  descriptionAr: '<script>alert(1)</script>\nسطر ثانٍ',
  pricingModel: 'PER_UNIT',
  priceHalalas: 150,
  priceUnitLabel: 'للنسخة',
  requiredDocsAr: ['الهوية', 'عقد <b>الإيجار</b>'],
};

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('Service page', () => {
  it('shows the price and the booking link, and renders the description as plain text', async () => {
    fakeApi({ 'GET /services/printing': { service: SERVICE } });
    const { container } = renderAt('/s/printing');
    expect(await screen.findByRole('heading', { level: 1, name: 'طباعة' })).toBeInTheDocument();
    expect(screen.getByText(/1\.50/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'احجز الخدمة' })).toHaveAttribute(
      'href',
      '/s/printing/book',
    );
    // The markup in the description is shown as text, never run.
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
  });

  it('shows the category and a price card with the unit', async () => {
    fakeApi({ 'GET /services/printing': { service: SERVICE } });
    renderAt('/s/printing');
    await screen.findByRole('heading', { level: 1, name: 'طباعة' });

    expect(screen.getByText(/الخدمات الطلابية · الطباعة/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'تفاصيل الخدمة' })).toBeInTheDocument();
    const price = screen.getByRole('complementary', { name: 'السعر' });
    expect(price).toHaveTextContent(/1\.50/);
    expect(price).toHaveTextContent('للنسخة');
  });

  // ADR-067: what to prepare, as plain text, with a note that nothing is uploaded on the site.
  it('lists the required documents and says nothing is uploaded here', async () => {
    fakeApi({ 'GET /services/printing': { service: SERVICE } });
    const { container } = renderAt('/s/printing');
    const docs = await screen.findByRole('region', { name: 'المستندات المطلوبة' });
    const items = within(docs).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['الهوية', 'عقد <b>الإيجار</b>']);
    expect(docs).toHaveTextContent('لا نطلب رفع أي مستندات أو كلمات مرور أو رموز تحقق عبر الموقع');
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });

  // [] = nothing listed; undefined = a cached page talking to the previous release's API during a deploy.
  it.each([[[]], [undefined]])('hides the section when the list is %j', async (requiredDocsAr) => {
    fakeApi({ 'GET /services/printing': { service: { ...SERVICE, requiredDocsAr } } });
    renderAt('/s/printing');
    await screen.findByRole('heading', { level: 1, name: 'طباعة' });
    expect(screen.queryByRole('heading', { name: 'المستندات المطلوبة' })).not.toBeInTheDocument();
  });

  it('offers no booking button for a service without a price', async () => {
    fakeApi({ 'GET /services/printing': { service: { ...SERVICE, priceHalalas: null } } });
    renderAt('/s/printing');
    await screen.findByRole('heading', { level: 1, name: 'طباعة' });
    expect(screen.queryByRole('link', { name: 'احجز الخدمة' })).not.toBeInTheDocument();
    expect(screen.getByText('هذه الخدمة غير متاحة للحجز حالياً.')).toBeInTheDocument();
  });

  it('shows the not-found page when the server answers 404', async () => {
    fakeApi({});
    renderAt('/s/nope');
    expect(await screen.findByRole('heading', { name: 'الصفحة غير موجودة' })).toBeInTheDocument();
  });
});
