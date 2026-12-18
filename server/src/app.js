import { RedisStore } from 'connect-redis';
import cookieParser from 'cookie-parser';
import express from 'express';
import session from 'express-session';
import { config } from './config.js';
import { redis } from './database/redis.js';
import { csrfRouter } from './modules/csrf/csrf.routes.js';
import {
  requireAdmin,
  requirePasswordChanged,
  requireStaff,
} from './modules/auth/auth.middleware.js';
import { healthRouter } from './modules/health/health.routes.js';
import { NotFoundError } from './shared/errors.js';
import { logger } from './shared/logger.js';
import { clientFiles } from './shared/middleware/client-files.js';
import { csrfProtection } from './shared/middleware/csrf.js';
import { errorHandler, notFoundHandler } from './shared/middleware/error-handler.js';
import { httpLogger } from './shared/middleware/http-logger.js';
import { signalsMiddleware } from './modules/monitoring/signals.js';
import { createLimiter, globalLimitKey } from './shared/middleware/rate-limit.js';
import { requestId } from './shared/middleware/request-id.js';
import { noStore, securityHeaders } from './shared/middleware/security-headers.js';
import { SESSION_HOURS, sessionMiddleware } from './shared/middleware/session.js';
import { staffRouter } from './modules/auth/auth.routes.js';
import { employeesAdminRouter } from './modules/employees/employees.routes.js';
import { catalogAdminRouter } from './modules/catalog-admin/catalog-admin.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { trackingRouter } from './modules/tracking/tracking.routes.js';
import { reviewsAdminRouter, reviewsRouter } from './modules/reviews/reviews.routes.js';
import { chatRouter } from './modules/chat/chat.routes.js';
import { paymentsRouter, webhookRouter } from './modules/payments/payments.routes.js';
import { applePayDomainRouter } from './modules/payments/apple-pay-domain.js';
import {
  availabilityAdminRouter,
  presenceRouter,
} from './modules/availability/availability.routes.js';
import { refundsAdminRouter } from './modules/refunds/refunds.routes.js';
import { staffTicketsRouter } from './modules/staff-tickets/staff-tickets.routes.js';
import { ticketsAdminRouter } from './modules/tickets/admin-tickets.routes.js';
import { accountRouter } from './modules/account/account.routes.js';
import {
  serviceRequestsAdminRouter,
  serviceRequestsRouter,
} from './modules/service-requests/service-requests.routes.js';
import {
  adminStatisticsRouter,
  staffStatisticsRouter,
} from './modules/statistics/statistics.routes.js';

// Builds the Express app (it does not start listening: server.js does that).
// The ORDER of the lines below matters. Do not move them around without reading the notes.
export function createApp({
  clientDistDir = config.clientDistDir,
  useRedis = !config.isTest,
  applePayDomainFile = config.moyasar.applePayDomainFile,
} = {}) {
  const app = express();

  app.set('trust proxy', config.trustProxy); // needed behind a proxy, or every visitor has the same IP
  app.disable('x-powered-by');

  // 1. Every request gets an id and a log line, and every answer gets the security headers.
  app.use(requestId);
  app.use(httpLogger);
  app.use(signalsMiddleware); // 5xx count and response times for the alert rules (T8.3), in memory only
  app.use(securityHeaders(config));

  // 2. Health checks come early: monitors must always get an answer, with no session or limits.
  app.use(healthRouter);
  // 2b. Apple Pay domain verification file (ADR-064): public, static, no session; 404 unless configured.
  app.use(applePayDomainRouter(applePayDomainFile));

  // 3. The React app's files (only if it was built).
  const client = clientFiles(clientDistDir);
  if (client.found) {
    app.use(client.assets);
  } else if (config.isProduction) {
    logger.warn({ clientDistDir }, 'client build not found: run `npm run build` first');
  }

  // 4. Everything below is dynamic: no caching, small JSON bodies only.
  app.use(noStore);

  // 4b. Payment webhooks (server to server): own JSON limit, before the global parser, rate limit, session and CSRF.
  app.use(webhookRouter(useRedis));

  app.use(express.json({ limit: '20kb' }));

  // 5. Protection: session, then rate limit, then CSRF check (in this order).
  //    The session comes first so the global limit can count a logged-in staff member on their own instead of their
  //    office IP (review S1, ADR-042). Loading it is cheap for anonymous floods: a request without a validly signed
  //    session cookie never touches the store.
  app.use(cookieParser());
  const sessionStore = useRedis
    ? new RedisStore({ client: redis, prefix: 'rz:sess:', ttl: SESSION_HOURS * 60 * 60 })
    : new session.MemoryStore();
  app.use(sessionMiddleware(sessionStore));
  app.use(
    createLimiter(
      { name: 'global', windowMs: 15 * 60 * 1000, limit: 600, keyGenerator: globalLimitKey },
      useRedis,
    ),
  );
  app.use(csrfProtection);

  // 6. The API. Add each new module's router here. By now the request has passed the rate limit, the
  //    session and the CSRF check (step 5), so no router below needs to repeat them.
  //    Mount order, on purpose:
  //      a. csrf + staff login: they set up or end the session.
  //      b. public catalog (anonymous, GET only) at /api/v1. It has no guards, and its three paths
  //         (/catalog, /categories/:slug, /services/:slug) never overlap with /admin.
  //      c. admin routers at /api/v1/admin, behind ONE explicit gate (T8.1): requireStaff -> requirePasswordChanged ->
  //         requireAdmin for every /api/v1/admin path, including paths no router answers. Before T8.1 this protection
  //         came from the employees router being mounted first (its guards run for every request that enters it); the
  //         security review found that this depended on mount order. Each router still carries its own guards as a
  //         second layer; requireStaff loads the staff member once per request, so the layers cost no extra query.
  //         test/route-inventory.test.js checks the result for every route.
  //    The modules catalog and catalog-admin never import each other (eslint.config.js and
  //    test/module-boundaries.test.js).
  app.use('/api/v1', csrfRouter);
  app.use('/api/v1', staffRouter(useRedis));
  app.use('/api/v1/staff', presenceRouter(useRedis)); // after staffRouter: login, logout, me are answered there first
  app.use('/api/v1/staff/tickets', staffTicketsRouter(useRedis));
  app.use('/api/v1/staff/statistics', staffStatisticsRouter(useRedis)); // M7: the employee's own numbers (ADR-045)
  app.use('/api/v1/me', accountRouter(useRedis)); // T7.5: the logged-in staff member's own account (ADR-046)

  app.use('/api/v1', catalogRouter);
  app.use('/api/v1', bookingRouter(useRedis));
  app.use('/api/v1', trackingRouter(useRedis));
  app.use('/api/v1', reviewsRouter(useRedis)); // customer reviews (ADR-058)
  app.use('/api/v1', chatRouter(useRedis)); // rule-based assistant, read-only (ADR-043)
  app.use('/api/v1', paymentsRouter(useRedis));
  app.use('/api/v1', serviceRequestsRouter(useRedis)); // a customer asks for a missing service (ADR-066)

  app.use('/api/v1/admin', requireStaff, requirePasswordChanged, requireAdmin);
  app.use('/api/v1/admin', employeesAdminRouter(useRedis));
  app.use('/api/v1/admin', catalogAdminRouter);
  app.use('/api/v1/admin', availabilityAdminRouter(useRedis));
  app.use('/api/v1/admin', refundsAdminRouter(useRedis));
  app.use('/api/v1/admin', ticketsAdminRouter(useRedis));
  app.use('/api/v1/admin', adminStatisticsRouter(useRedis)); // M7, read only (ADR-045)
  app.use('/api/v1/admin', reviewsAdminRouter(useRedis)); // approve or hide customer reviews (ADR-058)
  app.use('/api/v1/admin', serviceRequestsAdminRouter(useRedis)); // review and publish customer requests (ADR-066)

  // 7. Unknown /api URLs are a JSON 404. Other pages belong to React (index.html).
  app.use('/api', (req, res, next) => next(new NotFoundError()));
  if (client.found) app.use(client.fallback);

  // 8. Anything left is a 404; errors always end up in the error handler.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
