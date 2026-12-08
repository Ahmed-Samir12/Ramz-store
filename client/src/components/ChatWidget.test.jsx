import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi } from '../test/fakeApi.js';
import { ChatWidget } from './ChatWidget.jsx';

afterEach(() => vi.unstubAllGlobals());

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ChatWidget />
    </MemoryRouter>,
  );
}

const answer = (over = {}) => ({
  lang: 'ar',
  text: 'جواب',
  services: [],
  suggestions: [],
  ...over,
});

async function openAndAsk(user, question) {
  await user.click(screen.getByRole('button', { name: 'اسأل المساعد' }));
  await user.type(screen.getByLabelText('اكتب سؤالك'), `${question}{Enter}`);
}

describe('ChatWidget', () => {
  it('opens and closes by keyboard only; Escape returns the focus to the button', async () => {
    fakeApi({ 'POST /chat': answer({ text: 'السعر: 80.00 ريال' }) });
    const user = userEvent.setup();
    renderAt('/');

    await user.tab();
    const toggle = screen.getByRole('button', { name: 'اسأل المساعد' });
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'مساعد مكتبة الرمز' });
    expect(screen.getByLabelText('اكتب سؤالك')).toHaveFocus();
    expect(
      screen.getByRole('button', { name: 'إغلاق المساعد', expanded: true }),
    ).toBeInTheDocument();

    await user.keyboard('كم السعر؟{Enter}');
    expect(await within(dialog).findByText('السعر: 80.00 ريال')).toBeInTheDocument();
    expect(within(dialog).getByRole('log')).toHaveAttribute('aria-live', 'polite');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'اسأل المساعد' })).toHaveFocus();
  });

  it('sends only the question, and the service page as context', async () => {
    const server = fakeApi({ 'POST /chat': answer() });
    const user = userEvent.setup();
    renderAt('/s/individual-residency-renewal');

    await openAndAsk(user, '  كم السعر؟  ');
    await screen.findByText('جواب');
    expect(server.calls).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/chat',
        body: { message: 'كم السعر؟', serviceSlug: 'individual-residency-renewal' },
      }),
    ]);
  });

  it('sends no context outside a service page', async () => {
    const server = fakeApi({ 'POST /chat': answer() });
    const user = userEvent.setup();
    renderAt('/track');
    await openAndAsk(user, 'hello');
    await screen.findByText('جواب');
    expect(server.calls[0].body).toEqual({ message: 'hello' });
  });

  it('shows markup from the server as text, never as HTML', async () => {
    const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
    fakeApi({ 'POST /chat': answer({ text: evil, suggestions: [evil] }) });
    const user = userEvent.setup();
    const { container } = renderAt('/');

    await openAndAsk(user, '<b>سؤال</b>');
    expect(await screen.findByText(evil, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('<b>سؤال</b>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
  });

  it('links only well-formed slugs, only to /s/<slug>', async () => {
    fakeApi({
      'POST /chat': answer({
        services: [
          { slug: 'business-commercial-registration', name: 'إصدار السجل التجاري' },
          { slug: '../admin', name: 'لوحة' },
          { slug: 'javascript:alert(1)', name: 'خبيث' },
          { slug: 'https://evil.example', name: 'خارجي' },
          { slug: 'UPPER', name: 'كبير' },
          { slug: 'ok-slug' }, // no name
          null,
        ],
      }),
    });
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'السجل التجاري');

    const link = await screen.findByRole('link', { name: 'إصدار السجل التجاري' });
    expect(link).toHaveAttribute('href', '/s/business-commercial-registration');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('suggestion chips ask their question', async () => {
    const server = fakeApi({
      'POST /chat': (path, body) =>
        body.message === 'أين فروعكم؟'
          ? answer({ text: 'فروعنا: ...' })
          : answer({ text: 'لم أفهم', suggestions: ['أين فروعكم؟'] }),
    });
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'xyz');
    await user.click(await screen.findByRole('button', { name: 'أين فروعكم؟' }));
    expect(await screen.findByText('فروعنا: ...')).toBeInTheDocument();
    expect(server.calls.map((c) => c.body.message)).toEqual(['xyz', 'أين فروعكم؟']);
  });

  it('disables sending while waiting and shows a typing indicator', async () => {
    let release;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).endsWith('/csrf')) return new Response(JSON.stringify({ csrfToken: 't' }));
        await new Promise((resolve) => {
          release = resolve;
        });
        return new Response(JSON.stringify(answer({ text: 'وصل' })), { status: 200 });
      }),
    );
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'سؤال');

    expect(await screen.findByText('المساعد يكتب الآن')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إرسال' })).toBeDisabled();
    await user.type(screen.getByLabelText('اكتب سؤالك'), 'ثاني{Enter}');
    release();
    expect(await screen.findByText('وصل')).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => String(url).endsWith('/chat'))).toHaveLength(1);
  });

  it.each([
    [
      'a server error',
      [500, { error: { code: 'INTERNAL_ERROR', message: 'secret detail' } }],
      'تعذّر الرد الآن',
    ],
    ['too many requests', [429, { error: { code: 'TOO_MANY_REQUESTS' } }], 'أسئلة كثيرة'],
    ['a malformed answer', [200, { nope: true }], 'تعذّر الرد الآن'],
  ])('shows a fixed fallback on %s, never the server message', async (name, response, expected) => {
    fakeApi({ 'POST /chat': response });
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'سؤال');
    expect(await screen.findByText(new RegExp(expected))).toBeInTheDocument();
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
  });

  it('answers the fallback in English to an English question', async () => {
    fakeApi({ 'POST /chat': [500, {}] });
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'how much is it');
    expect(await screen.findByText(/cannot answer right now/)).toBeInTheDocument();
  });

  it('a network failure also shows the fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).endsWith('/csrf')) return new Response(JSON.stringify({ csrfToken: 't' }));
        throw new TypeError('Failed to fetch');
      }),
    );
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'سؤال');
    expect(await screen.findByText(/تعذّر الرد الآن/)).toBeInTheDocument();
  });

  it('shows the personal-data notice under the input, linked to it', async () => {
    const user = userEvent.setup();
    renderAt('/');
    await user.click(screen.getByRole('button', { name: 'اسأل المساعد' }));
    expect(screen.getByLabelText('اكتب سؤالك')).toHaveAccessibleDescription(
      'لا تكتب بيانات شخصية أو كلمات مرور أو رموز تحقق هنا.',
    );
    expect(screen.getByLabelText('اكتب سؤالك')).toHaveAttribute('maxlength', '500');
  });

  it.each(['/staff', '/staff/tickets/RZ-ABCDEFGH', '/admin', '/admin/services'])(
    'is not shown on %s',
    (path) => {
      renderAt(path);
      expect(screen.queryByRole('button', { name: 'اسأل المساعد' })).not.toBeInTheDocument();
    },
  );

  it('keeps nothing in browser storage', async () => {
    fakeApi({ 'POST /chat': answer() });
    const user = userEvent.setup();
    renderAt('/');
    await openAndAsk(user, 'سؤال');
    await waitFor(() => expect(screen.getByText('جواب')).toBeInTheDocument());
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
