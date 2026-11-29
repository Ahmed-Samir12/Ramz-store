import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import * as controller from './booking.controller.js';
import { bookingSlugParams, createBookingBody, requireIdempotencyKey } from './booking.schemas.js';

export function bookingRouter(useRedis = !config.isTest) {
  const router = Router();

  const bySlug = validate({
    params: bookingSlugParams,
  });

  const createBody = validate({
    body: createBookingBody,
  });

  const bookingLimiter = createLimiter(
    {
      name: 'booking',
      windowMs: 60 * 60 * 1000,
      limit: 20,
    },
    useRedis,
  );

  router.get('/services/:slug/booking-options', bySlug, controller.options);

  // Order: the limit counts first, then the cheap header check, then the body.
  router.post('/bookings', bookingLimiter, requireIdempotencyKey, createBody, controller.create);

  return router;
}
