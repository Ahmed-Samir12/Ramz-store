// Resilience drill probe (T8.5, ADR-056): what a customer sees, twice a second, as one line per round of two.
//   node probe.mjs <app url> <seconds> <branch id>
// Each tick: GET /healthz, then one full booking (CSRF, then POST /bookings) as a new customer. Prints
//   at=<unix seconds> health=200 booking=201 ms=85   (worst of the round's two ticks; "ERR" = no answer in 3 s)
// and at the end a JSON line with the totals, so the drill script can read them.
const [base, seconds, branchId] = process.argv.slice(2);
const until = Date.now() + Number(seconds) * 1000;
let n = 0;
const totals = { bookingsOk: 0, bookingsFailed: 0, healthOk: 0, healthFailed: 0, slowest: 0 };

async function call(path, options = {}) {
  const t = Date.now();
  try {
    const res = await fetch(`${base}${path}`, { ...options, signal: AbortSignal.timeout(3000) });
    return { status: res.status, ms: Date.now() - t, res };
  } catch {
    return { status: 'ERR', ms: Date.now() - t };
  }
}

async function booking() {
  n += 1;
  const ip = `10.9.${(n >> 8) & 255}.${n & 255}`;
  const base = { 'X-Forwarded-For': ip, 'X-Forwarded-Proto': 'https' };
  const csrf = await call('/api/v1/csrf', { headers: base });
  if (csrf.status !== 200) return csrf;
  const cookie = csrf.res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const { csrfToken } = await csrf.res.json();
  return call('/api/v1/bookings', {
    method: 'POST',
    headers: {
      ...base,
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify({
      serviceSlug: 'drill-service',
      branchId: Number(branchId),
      fullName: 'عميل التمرين',
      phone: `058${String(n).padStart(7, '0')}`,
      email: 'drill@example.test',
      details: {},
    }),
  });
}

while (Date.now() < until) {
  const second = Math.floor(Date.now() / 1000);
  const rows = [];
  for (let i = 0; i < 2; i += 1) {
    const tick = Date.now();
    const health = await call('/healthz');
    const book = await booking();
    rows.push({ health, book });
    if (health.status === 200) totals.healthOk += 1;
    else totals.healthFailed += 1;
    if (book.status === 201) totals.bookingsOk += 1;
    else totals.bookingsFailed += 1;
    totals.slowest = Math.max(totals.slowest, health.ms, book.ms);
    await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - tick))));
  }
  const worst = rows.find((r) => r.health.status !== 200 || r.book.status !== 201) ?? rows[0];
  const ms = Math.max(...rows.map((r) => Math.max(r.health.ms, r.book.ms)));
  console.log(`at=${second} health=${worst.health.status} booking=${worst.book.status} ms=${ms}`);
}
console.log(`TOTALS ${JSON.stringify(totals)}`);
