import { Route, Routes } from 'react-router';
import { RequireAdmin } from './auth/RequireAdmin.jsx';
import { StaffArea } from './auth/StaffArea.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { Layout } from './components/Layout.jsx';
import { AdminLayout } from './pages/admin/AdminLayout.jsx';
import { BranchesPage } from './pages/admin/BranchesPage.jsx';
import { CategoriesPage } from './pages/admin/CategoriesPage.jsx';
import { ServiceEditor } from './pages/admin/ServiceEditor.jsx';
import { ServicesPage } from './pages/admin/ServicesPage.jsx';
import { Category } from './pages/Category.jsx';
import { Home } from './pages/Home.jsx';
import { NotFound } from './pages/NotFound.jsx';
import { Service } from './pages/Service.jsx';
import { ChangePassword } from './pages/staff/ChangePassword.jsx';
import { Login } from './pages/staff/Login.jsx';
import { Booking } from './pages/Booking.jsx';
import { Track } from './pages/Track.jsx';
import { Pay } from './pages/Pay.jsx';
import { PayReturn } from './pages/PayReturn.jsx';
import { RequireEmployee } from './auth/RequireEmployee.jsx';
import { AvailabilityPage } from './pages/admin/AvailabilityPage.jsx';
import { RefundsPage } from './pages/admin/RefundsPage.jsx';
import { AdminTicketsPage } from './pages/admin/AdminTicketsPage.jsx';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage.jsx';
import { NotificationsPage } from './pages/admin/NotificationsPage.jsx';
import { StaffHome } from './pages/staff/StaffHome.jsx';
import { StaffLayout } from './pages/staff/StaffLayout.jsx';
import { StaffTicket } from './pages/staff/StaffTicket.jsx';

// The pages of the site. Add each new page here.
// Staff and admin pages are guarded in the browser for convenience, but the server always decides who may do what.
export function App() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="c/:slug" element={<Category />} />
          <Route path="s/:slug" element={<Service />} />
          <Route path="s/:slug/book" element={<Booking />} />
          <Route path="track" element={<Track />} />
          <Route path="pay/:code" element={<Pay />} />
          <Route path="pay/:code/return" element={<PayReturn />} />

          {/* Only these routes ask the server "who am I?" */}
          <Route element={<StaffArea />}>
            <Route path="staff/login" element={<Login />} />
            <Route path="staff/change-password" element={<ChangePassword />} />
            <Route path="staff" element={<RequireEmployee />}>
              <Route element={<StaffLayout />}>
                <Route index element={<StaffHome />} />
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
          </Route>

          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}
