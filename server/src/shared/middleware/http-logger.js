import { pinoHttp } from 'pino-http';
import { logger } from '../logger.js';

// Health checks are called every few seconds by monitors, so they are not logged.
const quietPaths = ['/livez', '/healthz'];

// Ticket codes appear in some page paths (/pay/RZ-XXXXXXXX). They are half of what unlocks a ticket: never log them.
const CODE_IN_PATH = /RZ-?[0-9A-Z]{8}/gi;
const safePath = (url) => (url ?? '').split('?')[0].replace(CODE_IN_PATH, 'RZ-[redacted]');

// Logs one line per request: method, path (without the query string, it may hold personal data) and status.
export const httpLogger = pinoHttp({
  logger,
  genReqId: (req, res) => String(res.getHeader('X-Request-Id')),
  autoLogging: { ignore: (req) => quietPaths.includes((req.url ?? '').split('?')[0]) },
  customLogLevel: (req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, path: safePath(req.url) }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
