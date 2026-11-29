import { Link, NavLink, Outlet } from 'react-router';

// The frame shared by every page: skip link, header, main area, footer.
export function Layout() {
  return (
    <>
      <a className="skip-link" href="#main">
        تخطَّ إلى المحتوى
      </a>
      <header className="top">
        <div className="top__inner">
          <NavLink to="/" className="logo">
            <span className="logo__mark" aria-hidden="true">
              ر
            </span>
            مكتبة الرمز الرقمية
          </NavLink>
          <nav className="nav" aria-label="القائمة الرئيسية">
            <NavLink to="/" end>
              الرئيسية
            </NavLink>
            <NavLink to="/track">تتبع طلبك</NavLink>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="foot">
        <div className="wrap">
          مكتبة الرمز الرقمية · الرياض · <Link to="/staff/login">دخول الموظفين</Link>
        </div>
      </footer>
    </>
  );
}
