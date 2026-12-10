// Load test (T8.5, ADR-056): run by deploy/ci/load-test.sh against a LOCAL production-mode container only.
// Never point it at Moyasar, Resend, staging or production.
//
// Three phases, one after the other, so each has its own numbers:
//   booking  20 bookings/s for 60 s         target p95 < 500 ms
//   track    50 lookups/s for 60 s           target p95 < 300 ms (codes and phones from the 300k-ticket dataset)
//   pay      10 paid bookings/s for 60 s     book -> intent -> (fake) card -> gateway id -> signed webhook
// Every simulated customer has its own address (X-Forwarded-For, as Nginx sends it) and phone, so the per-address
// and per-phone limits behave as they would with real, different customers.
import { check } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

const APP = __ENV.APP_URL; // http://app:3000
const FAKE = __ENV.FAKE_URL; // http://fake-moyasar.test:8080
const WEBHOOK_SECRET = __ENV.WEBHOOK_SECRET;
const DATASET_TICKETS = Number(__ENV.DATASET_TICKETS ?? 300000);
const unexpected = new Counter('unexpected_responses');
// realistic-dataset.sql maps each hex digit of the ticket number to these letters (the code alphabet has no 0, 1, I, L, O).
const CODE_LETTERS = '23456789ABCDEFGH';
// ONLY=booking|track|pay runs one phase alone, from the start (for finding a bottleneck).
const ONLY = __ENV.ONLY;

const options_ = {
  discardResponseBodies: false,
  scenarios: {
    booking: {
      executor: 'constant-arrival-rate',
      exec: 'booking',
      rate: 20,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 40,
      maxVUs: 200,
    },
    track: {
      executor: 'constant-arrival-rate',
      exec: 'track',
      rate: 50,
      timeUnit: '1s',
      duration: '60s',
      startTime: '70s',
      preAllocatedVUs: 60,
      maxVUs: 300,
    },
    pay: {
      executor: 'constant-arrival-rate',
      exec: 'pay',
      rate: 10,
      timeUnit: '1s',
      duration: '60s',
      startTime: '140s',
      preAllocatedVUs: 60,
      maxVUs: 300,
    },
  },
  thresholds: {
    'http_req_duration{name:booking}': ['p(95)<500'],
    'http_req_duration{name:track}': ['p(95)<300'],
    'http_req_duration{name:webhook}': ['p(95)<500'],
    unexpected_responses: ['count==0'],
  },
};

if (ONLY) {
  options_.scenarios = { [ONLY]: { ...options_.scenarios[ONLY], startTime: '0s' } };
  options_.thresholds = Object.fromEntries(
    Object.entries(options_.thresholds).filter(
      ([k]) => k === 'unexpected_responses' || k.includes(ONLY === 'pay' ? 'webhook' : ONLY),
    ),
  );
}
export const options = options_;

// A different customer each iteration: address 10.x.y.z and a Saudi mobile that is not in the dataset (059...).
function customer() {
  const n = exec.scenario.iterationInTest + exec.vu.idInTest * 100000;
  return {
    ip: `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`,
    phone: `059${String(n % 10000000).padStart(7, '0')}`,
  };
}

// Production cookies are Secure (__Host-), so k6 would not send them over plain http inside the test network: the
// session and CSRF cookies are carried by hand. X-Forwarded-Proto tells the app the request came over https (Nginx).
function session(ip) {
  const cookies = {};
  const headers = () => ({
    'X-Forwarded-For': ip,
    'X-Forwarded-Proto': 'https',
    Cookie: Object.entries(cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; '),
  });
  const remember = (res) => {
    for (const [name, list] of Object.entries(res.cookies)) cookies[name] = list[0].value;
    return res;
  };
  const csrf = remember(
    http.get(`${APP}/api/v1/csrf`, { headers: headers(), tags: { name: 'csrf' }, jar: null }),
  ).json('csrfToken');
  return {
    post: (path, body, name, extra = {}) =>
      remember(
        http.post(`${APP}${path}`, JSON.stringify(body), {
          headers: {
            ...headers(),
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrf,
            ...extra,
          },
          tags: { name },
          jar: null,
        }),
      ),
  };
}

function expectStatus(res, ok, what) {
  const good = check(res, { [`${what} ${ok.join('/')}`]: (r) => ok.includes(r.status) });
  if (!good) {
    unexpected.add(1, { what, status: String(res.status) });
    // The first few per virtual user are printed, so a failure has a reason in the output.
    if (exec.vu.iterationInScenario < 2)
      console.warn(`${what}: ${res.status} ${String(res.body).slice(0, 160)}`);
  }
  return good;
}

function book(s, phone) {
  const res = s.post(
    '/api/v1/bookings',
    {
      serviceSlug: 'drill-service',
      branchId: Number(__ENV.BRANCH_ID),
      fullName: 'عميل اختبار الحمل',
      phone,
      email: 'load@example.test',
      details: {},
    },
    'booking',
    { 'Idempotency-Key': crypto.randomUUID() },
  );
  return expectStatus(res, [201], 'booking') ? res.json('publicCode') : null;
}

export function booking() {
  const c = customer();
  book(session(c.ip), c.phone);
}

export function track() {
  const c = customer();
  const g = 1 + Math.floor(Math.random() * DATASET_TICKETS); // a ticket of the realistic dataset
  // The tracking page gets a CSRF token first, like every form (one GET, tagged csrf, not counted in "track").
  const res = session(c.ip).post(
    '/api/v1/track',
    {
      publicCode: `RZ-${[...g.toString(16).toUpperCase().padStart(8, '0')].map((d) => CODE_LETTERS['0123456789ABCDEF'.indexOf(d)]).join('')}`,
      phone: `05${String(g % 100000000).padStart(8, '0')}`,
    },
    'track',
  );
  expectStatus(res, [200], 'track');
}

export function pay() {
  const c = customer();
  const s = session(c.ip);
  const code = book(s, c.phone);
  if (!code) return;
  const intent = s.post('/api/v1/payments/intent', { publicCode: code }, 'intent');
  if (!expectStatus(intent, [200], 'intent')) return;
  // The customer's card form, faked: Moyasar creates a paid payment for this intent.
  const paid = http.post(`${FAKE}/test/intents/${intent.json('intentId')}/pay`, null, {
    tags: { name: 'fake-card' },
  });
  const gatewayPaymentId = paid.json('id');
  const link = s.post(
    '/api/v1/payments/gateway-id',
    { publicCode: code, paymentId: intent.json('paymentId'), gatewayPaymentId },
    'gateway-id',
  );
  expectStatus(link, [200, 204], 'gateway-id');
  // Moyasar's webhook. In production it comes from a few Moyasar addresses; here one per payment, so the webhook
  // limiter (300 per 15 minutes per address) measures the app, not the limiter.
  const hook = http.post(
    `${APP}/webhooks/moyasar`,
    JSON.stringify({
      id: crypto.randomUUID(),
      type: 'payment_paid',
      secret_token: WEBHOOK_SECRET,
      live: false,
      data: { id: gatewayPaymentId },
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': c.ip,
        'X-Forwarded-Proto': 'https',
      },
      tags: { name: 'webhook' },
    },
  );
  expectStatus(hook, [200], 'webhook');
}
