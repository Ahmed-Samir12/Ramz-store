import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout.jsx';

// The chat assistant talks to the API; it has its own tests.
vi.mock('./ChatWidget.jsx', () => ({ ChatWidget: () => null }));

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="*" element={<p>page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const bookingLink = () => screen.queryByRole('link', { name: 'احجز الآن' });

describe('Layout header (T8.8)', () => {
  it('shows "احجز الآن" on ordinary pages', () => {
    renderAt('/track');
    expect(bookingLink()).toHaveAttribute('href', '/#categories');
  });

  it.each(['/s/passport-renewal/book', '/pay/RZ-ABCD2345', '/pay/RZ-ABCD2345/return'])(
    'hides "احجز الآن" in the middle of a booking or payment: %s',
    (path) => {
      renderAt(path);
      expect(bookingLink()).toBeNull();
    },
  );

  it('keeps "احجز الآن" on the service page before booking', () => {
    renderAt('/s/passport-renewal');
    expect(bookingLink()).not.toBeNull();
  });
});

describe('Phone menu (T8.8)', () => {
  it('opens with focus on the first link, closes on Escape and gives focus back', async () => {
    const user = userEvent.setup();
    renderAt('/track');
    const button = screen.getByRole('button', { name: 'فتح القائمة' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    const menu = screen.getByRole('dialog', { name: 'القائمة' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(within(menu).getByRole('link', { name: 'الرئيسية' })).toHaveFocus();
    expect(within(menu).getByRole('link', { name: 'آراء العملاء' })).toHaveAttribute(
      'href',
      '/#reviews',
    );
    expect(within(menu).getByRole('link', { name: 'شاركنا رأيك' })).toHaveAttribute(
      'href',
      '/review',
    );
    expect(document.body.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('closes when a link is followed, and has no booking button during a booking', async () => {
    const user = userEvent.setup();
    renderAt('/s/passport-renewal/book');
    await user.click(screen.getByRole('button', { name: 'فتح القائمة' }));
    const menu = screen.getByRole('dialog', { name: 'القائمة' });
    expect(within(menu).queryByRole('link', { name: 'احجز الآن' })).toBeNull();

    await user.click(within(menu).getByRole('link', { name: 'تتبع طلبك' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Tab inside the open menu (keyboard pass T8.8)', async () => {
    const user = userEvent.setup();
    renderAt('/track');
    await user.click(screen.getByRole('button', { name: 'فتح القائمة' }));
    const menu = screen.getByRole('dialog', { name: 'القائمة' });
    const first = within(menu).getByRole('button', { name: 'إغلاق القائمة' });
    const last = within(menu).getByRole('link', { name: 'احجز الآن' });

    last.focus();
    await user.tab();
    expect(first).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it('closes from the close button', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await user.click(screen.getByRole('button', { name: 'فتح القائمة' }));
    await user.click(screen.getByRole('button', { name: 'إغلاق القائمة' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
