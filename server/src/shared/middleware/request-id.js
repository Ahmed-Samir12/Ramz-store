import { randomUUID } from 'node:crypto';

// Gives every request its own id. It appears in logs and in error responses,
// so a customer can quote it to support. IDs sent by the browser are ignored on purpose.
export function requestId(req, res, next) {
  const id = randomUUID();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
