import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from './App.jsx';

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App', () => {
  it('shows the home page with the four service categories', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('احجز خدمتك إلكترونياً');
    const list = screen.getByRole('list', { name: 'فئات الخدمات' });
    expect(list.querySelectorAll('li')).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'الخدمات الطلابية' })).toBeInTheDocument();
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
    expect(document.title).toBe('الصفحة غير موجودة | مكتبة الرمز الرقمية');
  });

  it('does not offer the booking button yet (it is disabled until M2)', () => {
    renderAt('/');
    expect(screen.getByRole('button', { name: /ابدأ الحجز/ })).toBeDisabled();
  });
});
