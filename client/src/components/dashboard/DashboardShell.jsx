import { useEffect, useId, useRef, useState } from 'react';
import { keepTabInside } from '../../lib/focusTrap.js';
import { NavLink, useLocation } from 'react-router';
import { Icon } from '../Icon.jsx';
import { LogoMark } from '../Logo.jsx';
import { ScrollToTop } from '../ScrollToTop.jsx';

// The frame of every admin and employee page (M7, ADR-045; redesigned in T8.8): a floating brand-coloured sidebar on
// the right (RTL) on wide screens, an accessible drawer on narrow ones. It only lays things out: the layouts
// (AdminLayout, StaffLayout) decide the links, own the data (StaffLayout owns the presence heartbeat, ADR-032) and pass
// the page content as children.
//
// Wide screens: the sidebar can be collapsed to icons only. The choice is remembered in this browser (localStorage,
// one flag, nothing personal); labels stay in the page for screen readers and show as a tooltip on hover or keyboard
// focus. Narrow screens: a drawer. The toggle says whether it is open (aria-expanded), Escape and the backdrop close
// it, a route change closes it, the page behind does not scroll, focus moves into it when it opens and back to the
// toggle when it closes. The drawer never remembers being open.
const COLLAPSED_KEY = 'ramz.sidebar.collapsed';

function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false; // storage blocked (private mode, policy): simply start expanded
  }
}

function saveCollapsed(value) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, value ? '1' : '0');
  } catch {
    // not remembered, still works for this visit
  }
}

export function DashboardShell({ navLabel, items, identity, onLogout, children }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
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
      else keepTabInside(event, document.getElementById(sidebarId));
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden'; // the page behind the drawer stays still
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, sidebarId]);

  // The write happens in the click handler, not inside the state updater: updaters must be pure (React may call them
  // twice, StrictMode does in development), and a write per call is a side effect (performance audit, ADR-063).
  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    saveCollapsed(next);
  }

  const classes = ['dash'];
  if (open) classes.push('dash--drawer-open');
  if (collapsed) classes.push('dash--collapsed');

  return (
    <div className={classes.join(' ')}>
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
        <button
          type="button"
          className="dash-collapse"
          aria-expanded={!collapsed}
          aria-controls={sidebarId}
          onClick={toggleCollapsed}
        >
          <Icon name="chevron" size={16} />
          <span className="sr-only">
            {collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
          </span>
        </button>

        <div className="dash-sidebar__inner">
          <span className="dash-brand dash-sidebar__brand">
            <LogoMark />
            <span className="dash-sidebar__brand-name">
              شركة الرمز الرقمية للخدمات العامة والتعقيب
            </span>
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
                    <span className="dash-nav__label">{item.label}</span>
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

          <div className="dash-sidebar__foot">
            <div className="dash-identity">{identity}</div>
            <button type="button" className="dash-logout" onClick={onLogout}>
              <Icon name="logout" size={20} />
              <span className="dash-nav__label">تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </aside>

      {open && <div className="dash-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}

      <main id="dash-main" className="dash-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
