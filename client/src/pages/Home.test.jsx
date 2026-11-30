import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.jsx';
import { fakeApi } from '../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const CATALOG = {
  categories: [
    {
      slug: 'student',
      nameAr: 'الخدمات الطلابية',
      serviceGroups: [{ slug: 'g1', nameAr: 'مجموعة', services: [{ slug: 'a' }, { slug: 'b' }] }],
    },
    { slug: 'new-one', nameAr: 'فئة جديدة', serviceGroups: [] },
  ],
};

function renderHome(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <App />
    </MemoryRouter>,
  );
}

describe('Home page', () => {
  it('shows the hero and the way into the categories', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderHome();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'كل خدماتك في مكان واحد' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ابدأ الحجز' })).toHaveAttribute('href', '#categories');
  });

  it('lists the categories from the API as links with their service count', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderHome();

    const list = await screen.findByRole('list', { name: 'فئات الخدمات' });
    const student = within(list).getByRole('link', { name: 'الخدمات الطلابية' });
    expect(student).toHaveAttribute('href', '/c/student');
    expect(within(list).getByText('2 خدمة')).toBeInTheDocument();
    // A category without a client-side tagline still renders, without an empty paragraph.
    expect(within(list).getByRole('link', { name: 'فئة جديدة' })).toHaveAttribute(
      'href',
      '/c/new-one',
    );
    expect(within(list).getByText('0 خدمة')).toBeInTheDocument();
  });

  it('shows an empty message when there are no categories', async () => {
    fakeApi({ 'GET /catalog': { categories: [] } });
    renderHome();
    expect(await screen.findByText('لا توجد خدمات متاحة حالياً.')).toBeInTheDocument();
  });

  it('has a header booking button that goes to the categories', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderHome();
    await screen.findByRole('list', { name: 'فئات الخدمات' });

    expect(screen.getByRole('link', { name: 'احجز الآن' })).toHaveAttribute('href', '/#categories');
  });

  it('describes the real booking steps', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderHome();
    expect(await screen.findByRole('heading', { name: 'كيف يعمل الحجز؟' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'تابع طلبك' })).toBeInTheDocument();
  });
});
