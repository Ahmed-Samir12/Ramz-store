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

describe('Home page sections (T8.8)', () => {
  it('puts "من نحن", the reviews and the closing call to action after the booking steps, in that order', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderHome();

    await screen.findByRole('heading', { level: 1 });
    const order = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(order).toEqual([
      'اختر الفئة',
      'كيف يعمل الحجز؟',
      'من نحن',
      'ماذا يقول عملاؤنا؟',
      'جاهز لإنجاز خدمتك؟',
    ]);
    const about = screen.getByRole('region', { name: 'من نحن' });
    expect(about).toHaveTextContent('شركة الرمز للخدمات الرقمية والتعقيب');
    const cta = screen.getByRole('region', { name: 'جاهز لإنجاز خدمتك؟' });
    expect(within(cta).getByRole('link', { name: /اختر خدمتك/ })).toHaveAttribute(
      'href',
      '#categories',
    );
    expect(within(cta).getByRole('link', { name: 'تتبع طلبك' })).toHaveAttribute('href', '/track');
  });

  it('shows an honest empty state, never invented reviews, while there are no real ones', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderHome();

    const reviews = await screen.findByRole('region', { name: 'ماذا يقول عملاؤنا؟' });
    expect(reviews).toHaveTextContent('لا توجد آراء منشورة بعد');
    expect(within(reviews).queryByRole('list')).not.toBeInTheDocument();
    expect(within(reviews).queryByRole('blockquote')).not.toBeInTheDocument();
  });
});
