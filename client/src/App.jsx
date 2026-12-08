import { Route, Routes } from 'react-router';
import { RequireAdmin } from './auth/RequireAdmin.jsx';
import { RequireEmployee } from './auth/RequireEmployee.jsx';
import { RequireSignedIn } from './auth/RequireSignedIn.jsx';
import { RoleLayout } from './auth/RoleLayout.jsx';
import { StaffArea } from './auth/StaffArea.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { Layout } from './components/Layout.jsx';
import { AccountPage } from './pages/account/AccountPage.jsx';
import { AdminLayout } from './pages/admin/AdminLayout.jsx';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage.jsx';
import { AdminTicketsPage } from './pages/admin/AdminTicketsPage.jsx';
import { AvailabilityPage } from './pages/admin/AvailabilityPage.jsx';
import { BranchesPage } from './pages/admin/BranchesPage.jsx';
import { CategoriesPage } from './pages/admin/CategoriesPage.jsx';
import { NotificationsPage } from './pages/admin/NotificationsPage.jsx';
import { RefundsPage } from './pages/admin/RefundsPage.jsx';
import { ServiceEditor } from './pages/admin/ServiceEditor.jsx';
import { ServicesPage } from './pages/admin/ServicesPage.jsx';
import { Booking } from './pages/Booking.jsx';
import { Category } from './pages/Category.jsx';
import { Home } from './pages/Home.jsx';
import { NotFound } from './pages/NotFound.jsx';
import { Pay } from './pages/Pay.jsx';
import { PayReturn } from './pages/PayReturn.jsx';
import { Service } from './pages/Service.jsx';
import { ChangePassword } from './pages/staff/ChangePassword.jsx';
import { Login } from './pages/staff/Login.jsx';
import { StaffHome } from './pages/staff/StaffHome.jsx';
import { StaffLayout } from './pages/staff/StaffLayout.jsx';
import { StaffTicket } from './pages/staff/StaffTicket.jsx';
import { StaffTicketsPage } from './pages/staff/StaffTicketsPage.jsx';
import { Track } from './pages/Track.jsx';

// The pages of the site. Add each new page here.
// Staff and admin pages are guarded in the browser for convenience, but the server always decides who may do what.
//
// Two frames (M7, ADR-045): the public <Layout> (header, footer, chat) for visitors and the two login pages, and the
// dashboard sidebar (AdminLayout / StaffLayout) for everything behind a login. One <StaffArea> (the AuthProvider)
// wraps every route that asks the server "who am I?", so logging in and moving to the dashboard keeps one session
// state.
export function App() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route element={<StaffArea />}>
          <Route element={<Layout />}>
            <Route path="staff/login" element={<Login />} />
            <Route path="staff/change-password" element={<ChangePassword />} />
          </Route>

          <Route path="staff" element={<RequireEmployee />}>
            <Route element={<StaffLayout />}>
              <Route index element={<StaffHome />} />
              <Route path="tickets" element={<StaffTicketsPage />} />
              <Route path="tickets/:code" element={<StaffTicket />} />
            </Route>
          </Route>

          <Route path="admin" element={<RequireAdmin />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminOverviewPage />} />
              <Route path="categories" element={<CategoriesPage />} />
              <Route path="services" element={<ServicesPage />} />
              <Route path="services/new" element={<ServiceEditor />} />
              <Route path="services/:id" element={<ServiceEditor />} />
              <Route path="branches" element={<BranchesPage />} />
              <Route path="availability" element={<AvailabilityPage />} />
              <Route path="refunds" element={<RefundsPage />} />
              <Route path="tickets" element={<AdminTicketsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
            </Route>
          </Route>

          {/* T7.5: one personal-account page for both roles, inside the right sidebar (RoleLayout). */}
          <Route path="me" element={<RequireSignedIn />}>
            <Route element={<RoleLayout />}>
              <Route index element={<AccountPage />} />
            </Route>
          </Route>
        </Route>

        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="c/:slug" element={<Category />} />
          <Route path="s/:slug" element={<Service />} />
          <Route path="s/:slug/book" element={<Booking />} />
          <Route path="track" element={<Track />} />
          <Route path="pay/:code" element={<Pay />} />
          <Route path="pay/:code/return" element={<PayReturn />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}
