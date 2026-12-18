import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';

// T8.1 security review (docs/security-review.md, ASVS V8 "Authorization"): the inventory of EVERY route the app
// registers, with who may use it. This is the IDOR / broken-access-control net:
//  1. A new route that is not in this list fails the build, so nobody can add one without deciding who may call it.
//  2. Every staff, employee and admin route answers 401 to a visitor with no session (CSRF token sent, so a 401 is the
//     guard speaking, not the CSRF check).
//  3. Every admin route answers 403 to a logged-in employee, and every employee route 403 to an admin.
//  4. The payment routes refuse a booking code that this browser did not book (404, same as "does not exist").
// The database is never reached: the guards answer first. Only the login lookup is faked.

const mocks = vi.hoisted(() => ({
  staff: new Map(),
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
}));
vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);

const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/shared/password.js');

// public    anyone (rate limited; writes need the CSRF token)
// webhook   Moyasar's servers: own signature check (ADR-033), no session, no CSRF
// session   the login/logout flow itself
// staff     any logged-in staff member, also with a temporary password (requireStaff only)
// ready     any logged-in staff member who has replaced the temporary password
// booked    customer routes bound to the codes THIS browser booked (review H6)
// employee  EMPLOYEE role only
// admin     ADMIN role only
const INVENTORY = {
  'GET /livez': 'public',
  'GET /healthz': 'public',
  'POST /webhooks/moyasar': 'webhook',
  'GET /api/v1/csrf': 'public',
  'POST /api/v1/staff/login': 'session',
  'POST /api/v1/staff/logout': 'session',
  'GET /api/v1/staff/me': 'staff',
  'POST /api/v1/staff/change-password': 'staff',
  'POST /api/v1/staff/heartbeat': 'employee',
  'POST /api/v1/staff/presence': 'employee',
  'GET /api/v1/staff/tickets': 'employee',
  'GET /api/v1/staff/tickets/:code': 'employee',
  'POST /api/v1/staff/tickets/:code/start': 'employee',
  'POST /api/v1/staff/tickets/:code/complete': 'employee',
  'POST /api/v1/staff/tickets/:code/notified': 'employee',
  'GET /api/v1/staff/statistics/overview': 'employee',
  'GET /api/v1/staff/statistics/trends': 'employee',
  'GET /api/v1/me': 'ready',
  'PATCH /api/v1/me': 'ready',
  'POST /api/v1/me/email/confirm': 'ready',
  'DELETE /api/v1/me/email/pending': 'ready',
  'GET /api/v1/catalog': 'public',
  'GET /api/v1/categories/:slug': 'public',
  'GET /api/v1/services/:slug': 'public',
  'GET /api/v1/services/:slug/booking-options': 'public',
  'POST /api/v1/bookings': 'public',
  'POST /api/v1/track': 'public', // needs the code AND the phone number; throttled (ADR-028)
  'POST /api/v1/chat': 'public',
  'GET /api/v1/reviews': 'public', // approved reviews only, no customer data (ADR-058)
  'POST /api/v1/reviews': 'public', // needs the code AND the phone of a completed ticket; throttled with /track
  'POST /api/v1/service-requests': 'public', // ADR-066: per-IP limit, Idempotency-Key, answers a reference only
  'POST /api/v1/payments/start': 'booked',
  'POST /api/v1/payments/intent': 'booked',
  'POST /api/v1/payments/gateway-id': 'booked',
  'POST /api/v1/payments/status': 'booked',
  'GET /api/v1/admin/employees': 'admin',
  'GET /api/v1/admin/employees/:id': 'admin',
  'POST /api/v1/admin/employees': 'admin',
  'PATCH /api/v1/admin/employees/:id': 'admin',
  'POST /api/v1/admin/employees/:id/deactivate': 'admin',
  'POST /api/v1/admin/employees/:id/activate': 'admin',
  'POST /api/v1/admin/employees/:id/reset-password': 'admin',
  'GET /api/v1/admin/categories': 'admin',
  'GET /api/v1/admin/categories/:id': 'admin',
  'POST /api/v1/admin/categories': 'admin',
  'PATCH /api/v1/admin/categories/:id': 'admin',
  'GET /api/v1/admin/service-groups': 'admin',
  'GET /api/v1/admin/service-groups/:id': 'admin',
  'POST /api/v1/admin/service-groups': 'admin',
  'PATCH /api/v1/admin/service-groups/:id': 'admin',
  'GET /api/v1/admin/services': 'admin',
  'GET /api/v1/admin/services/:id': 'admin',
  'POST /api/v1/admin/services': 'admin',
  'PATCH /api/v1/admin/services/:id': 'admin',
  'GET /api/v1/admin/branches': 'admin',
  'GET /api/v1/admin/branches/:id': 'admin',
  'POST /api/v1/admin/branches': 'admin',
  'PATCH /api/v1/admin/branches/:id': 'admin',
  'GET /api/v1/admin/availability': 'admin',
  'GET /api/v1/admin/refunds': 'admin',
  'POST /api/v1/admin/refunds/:refundId/retry': 'admin',
  'POST /api/v1/admin/refunds/:refundId/close': 'admin',
  'POST /api/v1/admin/tickets/:ticketId/queue-refund': 'admin',
  'GET /api/v1/admin/tickets': 'admin',
  'GET /api/v1/admin/tickets/:ticketId/contact': 'admin',
  'GET /api/v1/admin/reports/notifications': 'admin',
  'POST /api/v1/admin/tickets/:ticketId/notified': 'admin',
  'POST /api/v1/admin/tickets/:ticketId/reassign': 'admin',
  'GET /api/v1/admin/statistics/overview': 'admin',
  'GET /api/v1/admin/statistics/trends': 'admin',
  'GET /api/v1/admin/statistics/breakdowns': 'admin',
  'GET /api/v1/admin/statistics/employees': 'admin',
  'GET /api/v1/admin/reviews': 'admin',
  'POST /api/v1/admin/reviews/:reviewId/approve': 'admin',
  'POST /api/v1/admin/reviews/:reviewId/hide': 'admin',
  // ADR-066: customer service requests. The detail shows the customer's phone (audited on every view).
  'GET /api/v1/admin/service-requests': 'admin',
  'GET /api/v1/admin/service-requests/:requestId': 'admin',
  'POST /api/v1/admin/service-requests/:requestId/review': 'admin',
  'POST /api/v1/admin/service-requests/:requestId/reject': 'admin',
  'POST /api/v1/admin/service-requests/:requestId/create-service': 'admin',
  'POST /api/v1/admin/service-requests/:requestId/notified': 'admin',
};

// Every METHOD + full path the app registers. Express 5 keeps each mounted router's path in `rawPath`.
function registeredRoutes(app) {
  const routes = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        const path = layer.route.path === '/' && prefix ? prefix : prefix + layer.route.path;
        for (const method of Object.keys(layer.route.methods)) {
          routes.push(`${method.toUpperCase()} ${path}`);
        }
      } else if (layer.handle?.stack) {
        walk(
          layer.handle.stack,
          prefix + (layer.rawPath && layer.rawPath !== '/' ? layer.rawPath : ''),
        );
      }
    }
  };
  walk(app.router.stack, '');
  return routes;
}

// A concrete URL for a pattern: any id or code works, the guard answers before the handler looks it up.
const SAMPLE = {
  ':code': 'RZ-ABCD2345',
  ':slug': 'x',
  ':id': '1',
  ':ticketId': '1',
  ':refundId': '1',
  ':requestId': '1',
};
const concrete = (path) => path.replace(/:[a-zA-Z]+/g, (param) => SAMPLE[param]);

const routesOf = (...kinds) =>
  Object.entries(INVENTORY)
    .filter(([, kind]) => kinds.includes(kind))
    .map(([route]) => route.split(' '));

const PASSWORD = 'correct horse battery staple';
const hash = await hashPassword(PASSWORD);
const row = (id, role) => ({
  id,
  fullName: `Staff ${id}`,
  role,
  active: true,
  branchId: 1,
  mustChangePassword: false,
  passwordChangedAt: null,
  createdAt: new Date(),
  passwordHash: hash,
});

let app;
beforeEach(() => {
  app = createApp({ clientDistDir: '/does/not/exist' });
  mocks.staff.clear();
  mocks.staff.set('admin@ramz.test', row(1, 'ADMIN'));
  mocks.staff.set('employee@ramz.test', row(2, 'EMPLOYEE'));
  mocks.auth.findStaffForLogin.mockImplementation(async (email) => mocks.staff.get(email) ?? null);
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const found = [...mocks.staff.values()].find((r) => r.id === id);
    if (!found) return null;
    const { passwordHash: _hash, ...safe } = found;
    return safe;
  });
});

async function anonymous() {
  const agent = request.agent(app);
  const { body } = await agent.get('/api/v1/csrf');
  return { agent, csrfToken: body.csrfToken };
}

const send = ({ agent, csrfToken }, method, path, body = {}) => {
  const req = agent[method.toLowerCase()](concrete(path));
  return method === 'GET' ? req : req.set('X-CSRF-Token', csrfToken).send(body);
};

describe('route inventory (T8.1, IDOR net)', () => {
  it('lists every registered route, and only those: add a new route here with its access class', () => {
    const registered = registeredRoutes(app).sort();
    expect(registered).toEqual(Object.keys(INVENTORY).sort());
  });

  it('every staff, employee and admin route answers 401 without a login', async () => {
    const browser = await anonymous();
    for (const [method, path] of routesOf('staff', 'ready', 'employee', 'admin')) {
      const res = await send(browser, method, path);
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('every admin route answers 403 to a logged-in employee', async () => {
    const employee = await loginAs(app, 'employee@ramz.test', PASSWORD);
    for (const [method, path] of routesOf('admin')) {
      const res = await send(employee, method, path);
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('every employee route answers 403 to a logged-in admin', async () => {
    const admin = await loginAs(app, 'admin@ramz.test', PASSWORD);
    for (const [method, path] of routesOf('employee')) {
      const res = await send(admin, method, path);
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('payment routes refuse a booking code this browser did not book (404, like a code that does not exist)', async () => {
    const browser = await anonymous();
    const publicCode = 'RZ-ABCD2345';
    const gatewayPaymentId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const bodies = {
      '/api/v1/payments/start': { publicCode },
      '/api/v1/payments/intent': { publicCode },
      '/api/v1/payments/gateway-id': {
        publicCode,
        paymentId: '9b2c1f2e-8d4a-4b6e-9f1a-2c3d4e5f6a7b',
        gatewayPaymentId,
      },
      '/api/v1/payments/status': { publicCode, gatewayPaymentId },
    };
    for (const [method, path] of routesOf('booked')) {
      const res = await send(browser, method, path, bodies[path]);
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(res.body.error.code).toBe('TICKET_NOT_FOUND');
    }
  });
});
