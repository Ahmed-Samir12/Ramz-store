import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.jsx';
import { fakeApi } from '../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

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

function renderCategory(data) {
  fakeApi({ 'GET /categories/student': data });
  return render(
    <MemoryRouter initialEntries={['/c/student']}>
      <App />
    </MemoryRouter>,
  );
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

  it('filters a long list as the visitor types, ignoring Arabic letter forms, and hides empty groups', async () => {
    const user = userEvent.setup();
    renderCategory(LARGE);
    const search = await screen.findByLabelText('ابحث عن خدمة');

    await user.type(search, 'شهاده');

    expect(screen.getByRole('link', { name: 'استخراج شهادة دراسية' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ترجمة شهادة' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'طباعة بحث' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'الطباعة' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'الشهادات' })).toBeInTheDocument();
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
