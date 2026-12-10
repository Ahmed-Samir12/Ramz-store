import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router';
import { Icon } from './Icon.jsx';
import { LogoMark } from './Logo.jsx';
import { keepTabInside } from '../lib/focusTrap.js';

// The public site's links, shared by the wide-screen header and the phone menu (T8.8). Section links are plain
// links, not NavLink, so only "الرئيسية" is marked as the current page.
export const SITE_LINKS = [
  { to: '/', label: 'الرئيسية', end: true },
  { to: { pathname: '/', hash: '#about' }, label: 'من نحن', section: true },
  { to: { pathname: '/', hash: '#reviews' }, label: 'آراء العملاء', section: true },
  { to: '/track', label: 'تتبع طلبك' },
];

export function SiteLinks({ firstLinkRef }) {
  return SITE_LINKS.map((link, index) => {
    const ref = index === 0 ? firstLinkRef : undefined;
    return link.section ? (
      <Link key={link.label} ref={ref} to={link.to}>
        {link.label}
      </Link>
    ) : (
      <NavLink key={link.label} ref={ref} to={link.to} end={link.end}>
        {link.label}
      </NavLink>
    );
  });
}

// Phone menu: a button in the header opens a panel from the start side (right in RTL). Same rules as the staff
// drawer (ADR-057): aria-expanded on the button, Escape and the backdrop close it, a route change closes it, the
// page behind does not scroll, focus moves in on open and back to the button on close. The panel is drawn in
// <body> (portal): the sticky header is its own stacking layer and would keep it under the chat button. It is only
// rendered while open, so its links never duplicate the header's for screen readers or tests.
export function SiteMenu({ showBooking }) {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const buttonRef = useRef(null);
  const firstLinkRef = useRef(null);
  const panelRef = useRef(null);
  const wasOpen = useRef(false);
  const panelId = useId();

  const place = pathname + hash;
  const [lastPlace, setLastPlace] = useState(place);
  if (lastPlace !== place) {
    setLastPlace(place);
    setOpen(false);
  }

  useEffect(() => {
    if (open) firstLinkRef.current?.focus();
    // preventScroll: a focus jump would stop the smooth scroll to a section the customer just picked.
    else if (wasOpen.current) buttonRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
      else keepTabInside(event, panelRef.current);
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="site-menu-btn"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="فتح القائمة"
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" size={22} />
      </button>
      {open &&
        createPortal(
          <>
            <div
              className="site-menu__backdrop"
              aria-hidden="true"
              onClick={() => setOpen(false)}
            />
            <div
              ref={panelRef}
              id={panelId}
              className="site-menu"
              role="dialog"
              aria-modal="true"
              aria-label="القائمة"
            >
              <div className="site-menu__head">
                <span className="site-menu__brand">
                  <LogoMark />
                  شركة الرمز الرقمية
                </span>
                <button
                  type="button"
                  className="site-menu__close"
                  aria-label="إغلاق القائمة"
                  onClick={() => setOpen(false)}
                >
                  <Icon name="close" size={20} />
                </button>
              </div>
              <nav className="site-menu__nav" aria-label="قائمة الجوال">
                <SiteLinks firstLinkRef={firstLinkRef} />
                <Link to="/review">شاركنا رأيك</Link>
              </nav>
              {showBooking && (
                <Link className="btn site-menu__cta" to={{ pathname: '/', hash: '#categories' }}>
                  احجز الآن
                  <Icon name="calendar" size={18} />
                </Link>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
