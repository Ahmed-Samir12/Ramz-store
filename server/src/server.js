// Starts the server. Run with `npm run dev` (development) or `npm start` (production).
import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './database/prisma.js';
import { redis } from './database/redis.js';
import { logger } from './shared/logger.js';
import { startExpiryJob } from './modules/booking/expiry.job.js';
import { primePasswordHashing } from './shared/password.js';
import { startReconcileJob } from './modules/payments/reconcile.job.js';
import { startAssignmentJob } from './modules/tickets/assignment.job.js';
import { idle as assignmentIdle } from './modules/tickets/assignment.trigger.js';
import { startTimeoutJob } from './modules/tickets/timeout.job.js';
import { startRefundJob } from './modules/refunds/refunds.job.js';
import { startEmailJob } from './modules/notifications/email.job.js';
import { startRetentionJob } from './modules/retention/retention.job.js';
import { startAlertJob } from './modules/monitoring/alert.job.js';

// Stop right away if the database or Redis cannot be reached.
try {
  await redis.connect();
  await prisma.$queryRaw`SELECT 1`;
  await primePasswordHashing(); // the first unknown-account login must not pay for this
} catch (err) {
  logger.fatal({ err }, 'could not connect to the database or Redis');
  process.exit(1);
}

const server = createApp().listen(config.port, () => {
  // UV_THREADPOOL_SIZE is shared by argon2 (shared/password.js) and DNS lookups; review S2, ADR-042. It must be set in
  // the process environment before Node starts (the .env file is read too late for it).
  logger.info(
    {
      port: config.port,
      env: config.env,
      uvThreadpoolSize: Number(process.env.UV_THREADPOOL_SIZE) || 4,
    },
    'server listening',
  );
});

// Background jobs. Each returns a function that stops it. Add the next job (T3.5, T4.9, ...) to this list.
if (config.isProduction && !config.moyasar.enabled) {
  logger.warn('Moyasar keys are not set: customers cannot pay.');
}

if (!config.email.enabled) {
  logger.warn(
    'RESEND_API_KEY / EMAIL_FROM are not set: customer emails wait in the outbox, unsent.',
  );
}

const { telegram, emailTo, heartbeatUrl } = config.alerts;
if (config.isProduction && !telegram && !(emailTo && config.email.enabled)) {
  logger.warn(
    'No alert channel is set (ALERT_TELEGRAM_*, ALERT_EMAIL_TO): alerts are only written to the log.',
  );
}
if (config.isProduction && !heartbeatUrl) {
  logger.warn(
    'ALERT_HEARTBEAT_URL is not set: nobody notices if this server or its alert check stops.',
  );
}

const stopJobs = [
  startAlertJob(),
  startExpiryJob(),
  startAssignmentJob(),
  startTimeoutJob(),
  startRetentionJob(),
  ...(config.moyasar.enabled ? [startReconcileJob(), startRefundJob()] : []),
  ...(config.email.enabled ? [startEmailJob()] : []),
];

server.headersTimeout = 15_000; // protects against very slow clients
server.requestTimeout = 30_000;

// Stops cleanly: finish running requests, close the connections, then exit.
let stopping = false;

async function shutdown(reason, exitCode) {
  if (stopping) return;
  stopping = true;
  logger.info({ reason }, 'shutting down');

  // No new job runs while we shut down; the runs in progress, and an assignment pass a payment started, are awaited
  // before the database closes (review B3, ADR-042). The 10-second limit below still applies to all of it.
  const jobsFinished = Promise.all([...stopJobs.map((stop) => stop()), assignmentIdle()]);

  setTimeout(() => process.exit(1), 10_000).unref(); // give up after 10 seconds

  server.close(async () => {
    let code = exitCode;
    try {
      await jobsFinished;
      await prisma.$disconnect();
      await redis.close();
    } catch (err) {
      logger.error({ err }, 'error while closing connections');
      code = 1;
    }
    process.exit(code);
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => shutdown('SIGTERM', 0));
process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  shutdown('uncaughtException', 1);
});
