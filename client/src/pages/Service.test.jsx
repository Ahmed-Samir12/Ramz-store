import { render, screen } from '@testing-library/react';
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
  requiredDocsAr: ['الهوية'],
};

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('Service page', () => {
  it('shows price, documents and the booking link, and renders the description as plain text', async () => {
    fakeApi({ 'GET /services/printing': { service: SERVICE } });
    const { container } = renderAt('/s/printing');
    expect(await screen.findByRole('heading', { level: 1, name: 'طباعة' })).toBeInTheDocument();
    expect(screen.getByText(/1\.50/)).toBeInTheDocument();
    expect(screen.getByText('الهوية')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'احجز الخدمة' })).toHaveAttribute(
      'href',
      '/s/printing/book',
    );
    // The markup in the description is shown as text, never run.
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
  });

  it('shows the not-found page when the server answers 404', async () => {
    fakeApi({});
    renderAt('/s/nope');
    expect(await screen.findByRole('heading', { name: 'الصفحة غير موجودة' })).toBeInTheDocument();
  });
});
