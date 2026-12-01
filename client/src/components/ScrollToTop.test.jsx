import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollToTop } from './ScrollToTop.jsx';

let scrollTo;
beforeEach(() => {
  scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
});
afterEach(() => vi.unstubAllGlobals());

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/a']}>
      <ScrollToTop />
      <Link to="/b">to b</Link>
      <Link to="/b#part">to b section</Link>
      <Link to="/a#part">to a section</Link>
      <Routes>
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ScrollToTop', () => {
  it('does not move the page on the first render', () => {
    renderApp();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('goes to the top at once when another page opens', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(document.querySelector('a[href="/b"]'));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });

  it('leaves a link to a section of another page to that page', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(document.querySelector('a[href="/b#part"]'));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not move the page for a section link inside the same page', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(document.querySelector('a[href="/a#part"]'));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
