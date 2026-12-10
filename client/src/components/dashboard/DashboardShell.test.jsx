import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { DashboardShell } from './DashboardShell.jsx';

const ITEMS = [
  { to: '/admin', label: 'نظرة عامة', icon: 'grid', end: true },
  { to: '/admin/tickets', label: 'الطلبات', icon: 'ticket', badge: 3 },
];

function renderShell(path = '/admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <DashboardShell navLabel="قائمة الإدارة" items={ITEMS} identity="أحمد" onLogout={() => {}}>
        <p>المحتوى</p>
      </DashboardShell>
    </MemoryRouter>,
  );
}

const shell = (container) => container.querySelector('.dash');

afterEach(() => window.localStorage.clear());

describe('DashboardShell collapse (T8.8)', () => {
  it('starts expanded and collapses with an accessible toggle that remembers the choice', () => {
    const { container, unmount } = renderShell();
    const toggle = screen.getByRole('button', { name: 'طي القائمة الجانبية' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(shell(container)).not.toHaveClass('dash--collapsed');

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'توسيع القائمة الجانبية' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(shell(container)).toHaveClass('dash--collapsed');
    expect(window.localStorage.getItem('ramz.sidebar.collapsed')).toBe('1');

    unmount();
    const again = renderShell();
    expect(shell(again.container)).toHaveClass('dash--collapsed');
  });

  it('keeps every link named and the current page marked while collapsed', () => {
    window.localStorage.setItem('ramz.sidebar.collapsed', '1');
    renderShell('/admin/tickets');
    const nav = screen.getByRole('navigation', { name: 'قائمة الإدارة' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /الطلبات/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'نظرة عامة' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'تسجيل الخروج' })).toBeInTheDocument();
  });

  it('never remembers the mobile drawer as open', () => {
    const { container } = renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'فتح القائمة' }));
    expect(shell(container)).toHaveClass('dash--drawer-open');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(shell(container)).not.toHaveClass('dash--drawer-open');
    expect(document.body.style.overflow).toBe('');
    expect(Object.keys(window.localStorage)).not.toContain('ramz.sidebar.open');
  });
});
