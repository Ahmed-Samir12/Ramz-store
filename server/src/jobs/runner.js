import { logger } from '../shared/logger.js';
import { heartbeat as databaseHeartbeat } from './heartbeat.js';

// Runs `run` every `everyMs` milliseconds, forever, until the returned stop function is called.
//   const stop = startJob({ name: 'unpaid-ticket-expiry', everyMs: 60_000, run: expireUnpaidTickets });
// - It never overlaps with itself: if the previous run is still going, that tick is skipped.
// - A job that throws is logged and tried again at the next tick. It never crashes the server.
// - The timer is unref()'d, so it never keeps the process alive on its own.
// - stop() ends the timer AND returns a promise that resolves when the run in progress (if any) has finished
//   (review B3, ADR-042): shutdown awaits it before closing the database, so a run is not cut off halfway with a
//   "connection closed" error. It never rejects.
// - Every run writes a heartbeat (job_runs: started, succeeded or failed, T8.3). A heartbeat that cannot be written
//   (database down) is logged and never stops the job: the alert rules then see the job as stale, which is right.
// The first run happens after `everyMs`, not at startup.
// Every job must also be safe when two app instances run it at the same time (conditional updates, SKIP LOCKED).
export function startJob({ name, everyMs, run, heartbeat = databaseHeartbeat }) {
  /** @type {Promise<void> | null} */
  let current = null;

  const timer = setInterval(() => {
    if (current) return;
    current = (async () => {
      // Start on the next microtask: `current` is assigned before `finally` can clear it, even when `run` throws
      // synchronously (otherwise `current` would keep a settled promise and the job would never run again).
      await null;
      const beat = async (phase, ...args) => {
        try {
          await heartbeat[phase](name, ...args);
        } catch (err) {
          logger.warn({ err, job: name, phase }, 'job heartbeat not written');
        }
      };
      await beat('started');
      const startedAt = performance.now();
      try {
        await run();
        await beat('succeeded', performance.now() - startedAt);
      } catch (err) {
        logger.error({ err, job: name }, 'job failed');
        await beat('failed', err);
      } finally {
        current = null;
      }
    })();
  }, everyMs);

  timer.unref();

  return () => {
    clearInterval(timer);
    return current ?? Promise.resolve();
  };
}
