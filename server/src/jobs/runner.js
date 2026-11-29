import { logger } from '../shared/logger.js';

// Runs `run` every `everyMs` milliseconds, forever, until the returned stop function is called.
//   const stop = startJob({ name: 'unpaid-ticket-expiry', everyMs: 60_000, run: expireUnpaidTickets });
// - It never overlaps with itself: if the previous run is still going, that tick is skipped.
// - A job that throws is logged and tried again at the next tick. It never crashes the server.
// - The timer is unref()'d, so it never keeps the process alive on its own.
// The first run happens after `everyMs`, not at startup.
// Every job must also be safe when two app instances run it at the same time (conditional updates, SKIP LOCKED).
export function startJob({ name, everyMs, run }) {
  let running = false;

  const timer = setInterval(async () => {
    if (running) return;
    running = true;

    try {
      await run();
    } catch (err) {
      logger.error({ err, job: name }, 'job failed');
    } finally {
      running = false;
    }
  }, everyMs);

  timer.unref();

  return () => clearInterval(timer);
}
