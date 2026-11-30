import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

// Opening another page starts at its top, at once (a smooth scroll across a page change looks like a glitch).
// Links to a section (#hash) and moves inside the same page are left to the browser, which scrolls smoothly
// because of `scroll-behavior` in base.css.
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const lastPath = useRef(pathname);

  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (!hash) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, hash]);

  return null;
}
