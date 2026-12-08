import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { LogoMark } from './Logo.jsx';
import { Icon } from './Icon.jsx';
import { ScrollToTop } from './ScrollToTop.jsx';
import { lazyNamed } from '../lib/lazyNamed.js';
import { Loader } from './Loader.jsx';

// The chat widget is not needed for the first paint: its own chunk, loaded after the page (ADR-047).
const ChatWidget = lazyNamed(() => import('./ChatWidget.jsx'), 'ChatWidget');

// The frame shared by every page: skip link, header, main area, footer, and the chat assistant (hidden on staff pages).
export function Layout() {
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
            شركة الرمز الرقمية للخدمات العامة والتعقيب
          </NavLink>
          <nav className="nav" aria-label="القائمة الرئيسية">
            <NavLink to="/" end>
              الرئيسية
            </NavLink>
            <NavLink to="/track">تتبع طلبك</NavLink>
          </nav>
          <Link className="btn btn--small" to={{ pathname: '/', hash: '#categories' }}>
            احجز الآن
            <Icon name="calendar" size={18} />
          </Link>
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
              <Link to="/track">تتبع طلبك</Link>
            </li>
            <li>
              <Link to="/staff/login">دخول الموظفين</Link>
            </li>
          </ul>
          <p className="foot__note">احجز خدماتك الإلكترونية واستلمها من أقرب فرع.</p>
        </div>
      </footer>
      <Suspense fallback={null}>
        <ChatWidget />
      </Suspense>
    </>
  );
}
