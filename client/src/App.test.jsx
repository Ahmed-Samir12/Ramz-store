import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { fakeApi } from './test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const CATALOG = {
  categories: [
    {
      slug: 'student',
      nameAr: 'الخدمات الطلابية',
      serviceGroups: [{ slug: 'g', nameAr: 'مجموعة', services: [{ slug: 'a' }, { slug: 'b' }] }],
    },
    { slug: 'business', nameAr: 'خدمات الأعمال', serviceGroups: [] },
  ],
};

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App', () => {
  it('shows the home page with the categories from the API', async () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('كل خدماتك في مكان واحد');
    expect(screen.getByRole('status')).toHaveTextContent('جارٍ التحميل');
    const list = await screen.findByRole('list', { name: 'فئات الخدمات' });
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'الخدمات الطلابية' })).toHaveAttribute(
      'href',
      '/c/student',
    );
    expect(screen.getByText('2 خدمة')).toBeInTheDocument();
  });

  it('shows an error with a retry button when the catalog cannot be loaded', async () => {
    fakeApi({
      'GET /catalog': [500, { error: { code: 'INTERNAL', message: 'حدث خطأ في الخادم' } }],
    });
    renderAt('/');
    expect(await screen.findByRole('alert')).toHaveTextContent('حدث خطأ في الخادم');
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
  });

  it('shows an Arabic not-found page with a way back home', () => {
    renderAt('/does-not-exist');
    expect(screen.getByRole('heading', { name: 'الصفحة غير موجودة' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'العودة إلى الصفحة الرئيسية' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('has landmarks and a skip link for keyboard and screen reader users', () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderAt('/');
    expect(screen.getByRole('link', { name: 'تخطَّ إلى المحتوى' })).toHaveAttribute(
      'href',
      '#main',
    );
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'القائمة الرئيسية' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('sets the page title', () => {
    renderAt('/does-not-exist');
    expect(document.title).toBe('الصفحة غير موجودة | شركة الرمز الرقمية للخدمات العامة والتعقيب');
  });

  it('the hero button jumps to the categories (a link, not a dead button)', () => {
    fakeApi({ 'GET /catalog': CATALOG });
    renderAt('/');
    expect(screen.getByRole('link', { name: 'ابدأ الحجز' })).toHaveAttribute('href', '#categories');
  });
});
