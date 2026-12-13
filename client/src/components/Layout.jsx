import { Suspense } from 'react';
import { Link, NavLink, Outlet, matchPath, useLocation } from 'react-router';
import { LogoMark } from './Logo.jsx';
import { Icon } from './Icon.jsx';
import { ScrollToTop } from './ScrollToTop.jsx';
import { lazyNamed } from '../lib/lazyNamed.js';
import { Loader } from './Loader.jsx';
import { SiteLinks, SiteMenu } from './SiteMenu.jsx';

// The chat widget is not needed for the first paint: its own chunk, loaded after the page (ADR-047).
const ChatWidget = lazyNamed(() => import('./ChatWidget.jsx'), 'ChatWidget');

// Pages in the middle of a booking or a payment: the header's "احجز الآن" would only pull the customer away (T8.8).
const BOOKING_FLOW = ['/s/:slug/book', '/pay/:code', '/pay/:code/return'];
// ADR-064: no floating chat button on the checkout itself. Moyasar's STC Pay (and Apple Pay) steps open as sheets pinned
// to the bottom of a phone screen, exactly where the button sits; it covered the sheet's pay button. The return page
// keeps it (help is useful there, and no sheet opens).
const CHECKOUT = '/pay/:code';

// The frame shared by every page: skip link, header, main area, footer, and the chat assistant (hidden on staff pages).
export function Layout() {
  const { pathname } = useLocation();
  const showBooking = !BOOKING_FLOW.some((pattern) => matchPath(pattern, pathname));
  const showChat = !matchPath(CHECKOUT, pathname);
  return (
    <>
      <ScrollToTop />
      <a className="skip-link" href="#main">
        تخطَّ إلى المحتوى
      </a>
      <header className="top">
        <div className="top__inner">
          <NavLink to="/" className="logo">
            <LogoMark />
            <span className="logo__text">شركة الرمز الرقمية للخدمات العامة والتعقيب</span>
          </NavLink>
          <nav className="nav" aria-label="القائمة الرئيسية">
            <SiteLinks />
          </nav>
          {showBooking && (
            <Link className="btn btn--small top__cta" to={{ pathname: '/', hash: '#categories' }}>
              احجز الآن
              <Icon name="calendar" size={18} />
            </Link>
          )}
          <SiteMenu showBooking={showBooking} />
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<Loader page />}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="foot">
        <div className="foot__inner">
          <p className="foot__brand">
            <LogoMark />
            شركة الرمز الرقمية للخدمات العامة والتعقيب
          </p>
          <ul className="foot__links">
            <li>
              <Link to="/">الرئيسية</Link>
            </li>
            <li>
              <Link to={{ pathname: '/', hash: '#about' }}>من نحن</Link>
            </li>
            <li>
              <Link to={{ pathname: '/', hash: '#reviews' }}>آراء العملاء</Link>
            </li>
            <li>
              <Link to="/review">شاركنا رأيك</Link>
            </li>
            <li>
              <Link to="/track">تتبع طلبك</Link>
            </li>
            <li>
              <Link to="/staff/login">دخول الموظفين</Link>
            </li>
          </ul>
          <p className="foot__note">احجز خدماتك الإلكترونية واستلمها من أقرب فرع.</p>
        </div>
      </footer>
      {showChat && (
        <Suspense fallback={null}>
          <ChatWidget />
        </Suspense>
      )}
    </>
  );
}
