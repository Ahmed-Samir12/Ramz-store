import { Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { RequireAdmin } from './auth/RequireAdmin.jsx';
import { RequireEmployee } from './auth/RequireEmployee.jsx';
import { RequireSignedIn } from './auth/RequireSignedIn.jsx';
import { StaffArea } from './auth/StaffArea.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { Layout } from './components/Layout.jsx';
import { Loader } from './components/Loader.jsx';
import { lazyNamed } from './lib/lazyNamed.js';
import { Home } from './pages/Home.jsx';
import { NotFound } from './pages/NotFound.jsx';

// Lazy loading (ADR-047). The home page, the public frame and the not-found page are in the first download: most
// visitors start there, and lazy-loading the first page would only add a round trip. Every other page, and the two
// dashboard frames, is its own chunk, fetched the first time it is needed. A visitor booking a service never
// downloads the admin or staff code.
const AccountPage = lazyNamed(() => import('./pages/account/AccountPage.jsx'), 'AccountPage');
const ConfirmEmailPage = lazyNamed(
  () => import('./pages/account/ConfirmEmailPage.jsx'),
  'ConfirmEmailPage',
);
const AdminLayout = lazyNamed(() => import('./pages/admin/AdminLayout.jsx'), 'AdminLayout');
const AdminOverviewPage = lazyNamed(
  () => import('./pages/admin/AdminOverviewPage.jsx'),
  'AdminOverviewPage',
);
const AdminTicketsPage = lazyNamed(
  () => import('./pages/admin/AdminTicketsPage.jsx'),
  'AdminTicketsPage',
);
const AvailabilityPage = lazyNamed(
  () => import('./pages/admin/AvailabilityPage.jsx'),
  'AvailabilityPage',
);
const BranchesPage = lazyNamed(() => import('./pages/admin/BranchesPage.jsx'), 'BranchesPage');
const CategoriesPage = lazyNamed(
  () => import('./pages/admin/CategoriesPage.jsx'),
  'CategoriesPage',
);
const NotificationsPage = lazyNamed(
  () => import('./pages/admin/NotificationsPage.jsx'),
  'NotificationsPage',
);
const RefundsPage = lazyNamed(() => import('./pages/admin/RefundsPage.jsx'), 'RefundsPage');
const ReviewsPage = lazyNamed(() => import('./pages/admin/ReviewsPage.jsx'), 'ReviewsPage');
const ServiceRequestsPage = lazyNamed(
  () => import('./pages/admin/ServiceRequestsPage.jsx'),
  'ServiceRequestsPage',
);
const ServiceRequestDetailPage = lazyNamed(
  () => import('./pages/admin/ServiceRequestDetailPage.jsx'),
  'ServiceRequestDetailPage',
);
const ServiceRequestCreatePage = lazyNamed(
  () => import('./pages/admin/ServiceRequestCreatePage.jsx'),
  'ServiceRequestCreatePage',
);
const ServiceEditor = lazyNamed(() => import('./pages/admin/ServiceEditor.jsx'), 'ServiceEditor');
const ServicesPage = lazyNamed(() => import('./pages/admin/ServicesPage.jsx'), 'ServicesPage');
const EmployeesPage = lazyNamed(
  () => import('./pages/admin/employees/EmployeesPage.jsx'),
  'EmployeesPage',
);
const EmployeeDetailPage = lazyNamed(
  () => import('./pages/admin/employees/EmployeeDetailPage.jsx'),
  'EmployeeDetailPage',
);
const Booking = lazyNamed(() => import('./pages/Booking.jsx'), 'Booking');
const Category = lazyNamed(() => import('./pages/Category.jsx'), 'Category');
const Pay = lazyNamed(() => import('./pages/Pay.jsx'), 'Pay');
const PayReturn = lazyNamed(() => import('./pages/PayReturn.jsx'), 'PayReturn');
const Service = lazyNamed(() => import('./pages/Service.jsx'), 'Service');
const ChangePassword = lazyNamed(
  () => import('./pages/staff/ChangePassword.jsx'),
  'ChangePassword',
);
const Login = lazyNamed(() => import('./pages/staff/Login.jsx'), 'Login');
const StaffHome = lazyNamed(() => import('./pages/staff/StaffHome.jsx'), 'StaffHome');
const StaffLayout = lazyNamed(() => import('./pages/staff/StaffLayout.jsx'), 'StaffLayout');
const StaffTicket = lazyNamed(() => import('./pages/staff/StaffTicket.jsx'), 'StaffTicket');
const StaffTicketsPage = lazyNamed(
  () => import('./pages/staff/StaffTicketsPage.jsx'),
  'StaffTicketsPage',
);
const Track = lazyNamed(() => import('./pages/Track.jsx'), 'Track');
const ReviewPage = lazyNamed(() => import('./pages/ReviewPage.jsx'), 'ReviewPage');
const RoleLayout = lazyNamed(() => import('./auth/RoleLayout.jsx'), 'RoleLayout');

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
      {/* Shows while a lazy frame loads; the frames hold their own Suspense around their page (header kept). */}
      <Suspense fallback={<Loader page />}>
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
                <Route path="employees" element={<EmployeesPage />} />
                <Route path="employees/:id" element={<EmployeeDetailPage />} />
                <Route path="availability" element={<AvailabilityPage />} />
                <Route path="refunds" element={<RefundsPage />} />
                <Route path="tickets" element={<AdminTicketsPage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="reviews" element={<ReviewsPage />} />
                <Route path="service-requests" element={<ServiceRequestsPage />} />
                <Route path="service-requests/:id" element={<ServiceRequestDetailPage />} />
                <Route
                  path="service-requests/:id/create-service"
                  element={<ServiceRequestCreatePage />}
                />
              </Route>
            </Route>

            {/* T7.5: one personal-account page for both roles, inside the right sidebar (RoleLayout). */}
            <Route path="me" element={<RequireSignedIn />}>
              <Route element={<RoleLayout />}>
                <Route index element={<AccountPage />} />
                <Route path="confirm-email" element={<ConfirmEmailPage />} />
              </Route>
            </Route>
          </Route>

          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="c/:slug" element={<Category />} />
            <Route path="s/:slug" element={<Service />} />
            <Route path="s/:slug/book" element={<Booking />} />
            <Route path="track" element={<Track />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="pay/:code" element={<Pay />} />
            <Route path="pay/:code/return" element={<PayReturn />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
