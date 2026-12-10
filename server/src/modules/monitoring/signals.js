// In-memory signals for the alert rules that the database cannot answer (T8.3, ADR-054): 5xx responses, slow
// requests and refused webhooks over the last minutes. Each app instance counts its own traffic; with one active
// instance (blue/green) that is all of it. Nothing personal is kept: a time, a status code and a duration.
import { performance } from 'node:perf_hooks';

const KEEP_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 20_000; // about 20 requests a second for 15 minutes; older entries drop first
const QUIET_PATHS = new Set(['/livez', '/healthz']); // monitors call these every few seconds

/** @type {{ at: number, status: number, ms: number }[]} */
let requests = [];
/** @type {Map<string, number[]>} */
const events = new Map();

function trim(list, now, max) {
  let drop = 0;
  while (drop < list.length && (list[drop].at ?? list[drop]) < now - KEEP_MS) drop++;
  if (list.length - drop > max) drop = list.length - max;
  if (drop > 0) list.splice(0, drop);
}

export function recordRequest(status, ms, now = Date.now()) {
  requests.push({ at: now, status, ms });
  if (requests.length > MAX_REQUESTS + 1000) trim(requests, now, MAX_REQUESTS);
}

export function recordEvent(name, now = Date.now()) {
  const list = events.get(name) ?? [];
  list.push(now);
  trim(list, now, MAX_REQUESTS);
  events.set(name, list);
}

export function countEvents(name, windowMs, now = Date.now()) {
  return (events.get(name) ?? []).filter((at) => at >= now - windowMs).length;
}

// count, number of 5xx answers and the 95th percentile duration (null below 20 requests: too few to mean anything).
export function requestStats(windowMs, now = Date.now()) {
  trim(requests, now, MAX_REQUESTS);
  const recent = requests.filter((r) => r.at >= now - windowMs);
  const sorted = recent.map((r) => r.ms).sort((a, b) => a - b);
  return {
    count: recent.length,
    serverErrors: recent.filter((r) => r.status >= 500).length,
    p95Ms: sorted.length >= 20 ? Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]) : null,
  };
}

export function resetSignals() {
  requests = [];
  events.clear();
}

export function signalsMiddleware(req, res, next) {
  if (QUIET_PATHS.has(req.path)) return next();
  const started = performance.now();
  res.on('finish', () => recordRequest(res.statusCode, performance.now() - started));
  next();
}
