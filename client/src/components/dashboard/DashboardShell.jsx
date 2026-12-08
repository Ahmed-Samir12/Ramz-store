import { useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Icon } from '../Icon.jsx';
import { LogoMark } from '../Logo.jsx';
import { ScrollToTop } from '../ScrollToTop.jsx';

// The frame of every admin and employee page (M7, ADR-045): a persistent sidebar on the right (RTL) on wide screens,
// an accessible drawer on narrow ones. It only lays things out: the layouts (AdminLayout, StaffLayout) decide the
// links, own the data (StaffLayout owns the presence heartbeat, ADR-032) and pass the page content as children.
//
// Drawer rules: the toggle says whether it is open (aria-expanded), Escape and the backdrop close it, a route change
// closes it, focus moves into it when it opens and back to the toggle when it closes. On wide screens CSS shows the
// sidebar always and hides the toggle (styles/dashboard.css).
export function DashboardShell({ navLabel, items, identity, onLogout, children }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const toggleRef = useRef(null);
  const firstLinkRef = useRef(null);
  const wasOpen = useRef(false);
  const sidebarId = useId();

  // Close on navigation (render-time reset, no effect needed).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (open) firstLinkRef.current?.focus();
    else if (wasOpen.current) toggleRef.current?.focus();
    wasOpen.current = open;
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className={open ? 'dash dash--drawer-open' : 'dash'}>
      <ScrollToTop />
      <a className="skip-link" href="#dash-main">
        تخطَّ إلى المحتوى
      </a>

      <header className="dash-topbar">
        <button
          ref={toggleRef}
          type="button"
          className="dash-topbar__toggle"
          aria-expanded={open}
          aria-controls={sidebarId}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name={open ? 'close' : 'menu'} size={22} />
          <span className="sr-only">{open ? 'إغلاق القائمة' : 'فتح القائمة'}</span>
        </button>
        <span className="dash-brand">
          <LogoMark />
          شركة الرمز الرقمية للخدمات العامة والتعقيب
        </span>
      </header>

      <aside id={sidebarId} className="dash-sidebar">
        <span className="dash-brand dash-sidebar__brand">
          <LogoMark />
          شركة الرمز الرقمية للخدمات العامة والتعقيب
        </span>

        <nav className="dash-nav" aria-label={navLabel}>
          <ul>
            {items.map((item, index) => (
              <li key={item.to}>
                <NavLink
                  ref={index === 0 ? firstLinkRef : undefined}
                  to={item.to}
                  end={item.end}
                  className="dash-nav__link"
                >
                  <Icon name={item.icon} size={20} />
                  <span>{item.label}</span>
                  {item.badge ? (
                    <span className="dash-nav__badge" aria-label={`${item.badge} بحاجة لمتابعة`}>
                      {item.badge}
                    </span>
                  ) : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="dash-identity">{identity}</div>

        <button type="button" className="dash-logout" onClick={onLogout}>
          <Icon name="logout" size={20} />
          تسجيل الخروج
        </button>
      </aside>

      {open && <div className="dash-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}

      <main id="dash-main" className="dash-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
