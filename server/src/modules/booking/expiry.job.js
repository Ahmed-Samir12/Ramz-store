import { startJob } from '../../jobs/runner.js';
import { EXPIRY_JOB_EVERY_MS } from './booking.policy.js';
import { expireUnpaidTickets } from './booking.service.js';

// Cancels abandoned bookings. Started by server.js; the returned function stops it.
export function startExpiryJob() {
  return startJob({
    name: 'unpaid-ticket-expiry',
    everyMs: EXPIRY_JOB_EVERY_MS,
    run: expireUnpaidTickets,
  });
}
