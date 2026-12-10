import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';

// The REAL app: CSRF, validation, login throttle, argon2, sessions, guards. Only the database layer
// is replaced by a small in-memory table, so these tests need no Postgres and no Redis.
const mocks = vi.hoisted(() => ({
  staff: new Map(), // email -> employee row (hash included, like the table)
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { hashPassword } = await import('../src/shared/password.js');
const { ADMIN_IDLE_MINUTES, isSessionFresh } = await import('../src/modules/auth/staff-session.js');

const PASSWORD = 'correct horse battery staple';
const HOUR = 60 * 60 * 1000;
const hash = await hashPassword(PASSWORD);

function row(id, email, overrides = {}) {
  return {
    id,
    email,
    fullName: `Staff ${id}`,
    role: 'ADMIN',
    active: true,
    branchId: 1,
    mustChangePassword: false,
    passwordChangedAt: null,
    createdAt: new Date(), // the 72-hour temporary-password clock starts here (T8.1)
    passwordHash: hash,
    ...overrides,
  };
}

let app;

beforeEach(() => {
  vi.clearAllMocks();
  app = createApp(); // a new app has new in-memory throttle counters, sessions and limiter

  mocks.staff.clear();
  mocks.staff.set('admin@ramz.test', row(1, 'admin@ramz.test'));
  mocks.staff.set('other@ramz.test', row(2, 'other@ramz.test'));
  mocks.staff.set('off@ramz.test', row(3, 'off@ramz.test', { active: false }));
  mocks.staff.set('broken@ramz.test', row(4, 'broken@ramz.test', { passwordHash: PASSWORD }));

  mocks.auth.findStaffForLogin.mockImplementation(async (email) => mocks.staff.get(email) ?? null);
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const found = [...mocks.staff.values()].find((r) => r.id === id);
    if (!found) return null;
    const { passwordHash: _hash, email: _email, ...safe } = found;
    return safe;
  });
});

afterEach(() => vi.restoreAllMocks());

// ---- helpers -------------------------------------------------------------------------------------

// One browser that only asked for a CSRF token (it has an anonymous session, like the login page).
async function anonymousBrowser() {
  const agent = request.agent(app);
  const { body } = await agent.get('/api/v1/csrf');
  return { agent, csrfToken: body.csrfToken };
}

const attempt = ({ agent, csrfToken }, email, password) =>
  agent.post('/api/v1/staff/login').set('X-CSRF-Token', csrfToken).send({ email, password });

// "name=value; name2=value2" built from the Set-Cookie headers of a response (what a browser would send back).
const cookieHeader = (res) =>
  (res.headers['set-cookie'] ?? []).map((cookie) => cookie.split(';')[0]).join('; ');

const setCookieOf = (res, name) =>
  (res.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith(`${name}=`));

const sameErrorExceptRequestId = (a, b) =>
  expect({ ...a.body, error: { ...a.body.error, requestId: null } }).toEqual({
    ...b.body,
    error: { ...b.body.error, requestId: null },
  });

// ---- login: success ------------------------------------------------------------------------------

describe('login: success', () => {
  it('logs in, answers with the public staff data and a fresh CSRF token, and never leaks the hash or email', async () => {
    const { res, agent } = await loginAs(app, 'admin@ramz.test', PASSWORD);

    expect(res.status).toBe(200);
    expect(res.body.staff).toEqual({
      id: 1,
      fullName: 'Staff 1',
      role: 'ADMIN',
      mustChangePassword: false,
    });
    expect(res.body.csrfToken.length).toBeGreaterThan(20);
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordHash|admin@ramz\.test/);

    expect((await agent.get('/api/v1/staff/me')).status).toBe(200);
  });

  it('sets an HttpOnly, SameSite=Lax session cookie that expires after 8 hours', async () => {
    const { res } = await loginAs(app, 'admin@ramz.test', PASSWORD);
    const cookie = setCookieOf(res, config.cookies.sessionName);

    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    expect(cookie).toMatch(/;\s*Path=\//i);
    // express-session sends `Expires` (not Max-Age): about 8 hours from now.
    const expires = Date.parse(/;\s*Expires=([^;]+)/i.exec(cookie)[1]);
    expect(Math.abs(expires - (Date.now() + 8 * HOUR))).toBeLessThan(60 * 1000);
  });

  it('cleans the email (trim, lower case) before looking the account up', async () => {
    const { res } = await loginAs(app, '  ADMIN@Ramz.Test ', PASSWORD);

    expect(res.status).toBe(200);
    expect(mocks.auth.findStaffForLogin).toHaveBeenCalledWith('admin@ramz.test');
  });
});

// ---- login: failures -----------------------------------------------------------------------------

describe('login: every failure looks the same', () => {
  it('answers wrong password, unknown email, inactive account and an unusable stored hash with the same 401', async () => {
    const browser = await anonymousBrowser();

    const wrongPassword = await attempt(browser, 'admin@ramz.test', 'not the password');
    const unknownEmail = await attempt(browser, 'nobody@ramz.test', PASSWORD);
    const inactive = await attempt(browser, 'off@ramz.test', PASSWORD); // the right password!
    const unusableHash = await attempt(browser, 'broken@ramz.test', PASSWORD); // hash is not argon2id

    for (const res of [wrongPassword, unknownEmail, inactive, unusableHash]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
    sameErrorExceptRequestId(unknownEmail, wrongPassword);
    sameErrorExceptRequestId(inactive, wrongPassword);
    sameErrorExceptRequestId(unusableHash, wrongPassword);
  });

  it('does not log anyone in and does not set a staff session', async () => {
    const browser = await anonymousBrowser();

    const res = await attempt(browser, 'admin@ramz.test', 'not the password');

    expect(res.status).toBe(401);
    expect(res.body.staff).toBeUndefined();
    expect(res.body.csrfToken).toBeUndefined();
    expect((await browser.agent.get('/api/v1/staff/me')).status).toBe(401);
  });

  it('rejects bad input with 400 before it is counted by the throttle', async () => {
    const browser = await anonymousBrowser();
    const bad = [
      { email: 'admin@ramz.test' }, // no password
      { email: 'not-an-email', password: PASSWORD },
      { email: 'admin@ramz.test', password: '' },
      { email: 'admin@ramz.test', password: 'x'.repeat(201) },
      { email: 'admin@ramz.test', password: PASSWORD, role: 'ADMIN' }, // extra field
    ];

    for (let round = 0; round < 3; round += 1) {
      for (const body of bad) {
        const res = await browser.agent
          .post('/api/v1/staff/login')
          .set('X-CSRF-Token', browser.csrfToken)
          .send(body);
        expect(res.status).toBe(400);
      }
    }

    // 15 invalid requests used none of the 5 attempts.
    expect((await attempt(browser, 'admin@ramz.test', PASSWORD)).status).toBe(200);
  });

  it('needs the CSRF token (403) before anything else is checked', async () => {
    const res = await request(app)
      .post('/api/v1/staff/login')
      .send({ email: 'admin@ramz.test', password: PASSWORD });

    expect(res.status).toBe(403);
    expect(mocks.auth.findStaffForLogin).not.toHaveBeenCalled();
  });
});

// ---- login throttle ------------------------------------------------------------------------------

describe('login throttle (over HTTP)', () => {
  it('refuses the 6th attempt with 429 and Retry-After, even with the correct password', async () => {
    const browser = await anonymousBrowser();

    for (let i = 0; i < 5; i += 1) {
      expect((await attempt(browser, 'admin@ramz.test', 'wrong password')).status).toBe(401);
    }

    const correctButBlocked = await attempt(browser, 'admin@ramz.test', PASSWORD);

    expect(correctButBlocked.status).toBe(429);
    expect(correctButBlocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    const retryAfter = Number(correctButBlocked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);
    // The blocked request never reached the password check: only the 5 counted attempts did.
    expect(mocks.auth.findStaffForLogin).toHaveBeenCalledTimes(5);
    expect(correctButBlocked.body.staff).toBeUndefined();
  });

  it('counts an unknown email exactly like a real one, so a 429 reveals nothing about accounts', async () => {
    const real = await anonymousBrowser();
    const unknown = await anonymousBrowser();

    for (let i = 0; i < 5; i += 1) {
      await attempt(real, 'admin@ramz.test', 'wrong password');
      await attempt(unknown, 'nobody@ramz.test', 'wrong password');
    }
    const realBlocked = await attempt(real, 'admin@ramz.test', 'wrong password');
    const unknownBlocked = await attempt(unknown, 'nobody@ramz.test', 'wrong password');

    expect(realBlocked.status).toBe(429);
    expect(unknownBlocked.status).toBe(429);
    sameErrorExceptRequestId(unknownBlocked, realBlocked);
  });

  it('a successful login gives the attempts back (the pair is reset)', async () => {
    const browser = await anonymousBrowser();

    for (let i = 0; i < 4; i += 1) await attempt(browser, 'admin@ramz.test', 'wrong password');
    const success = await attempt(browser, 'admin@ramz.test', PASSWORD); // the 5th attempt: allowed
    expect(success.status).toBe(200);

    // The success reset the counter, so a full set of 5 new attempts is possible, and the 6th is blocked.
    const next = { agent: browser.agent, csrfToken: success.body.csrfToken };
    for (let i = 0; i < 5; i += 1) {
      expect((await attempt(next, 'admin@ramz.test', 'wrong password')).status).toBe(401);
    }
    expect((await attempt(next, 'admin@ramz.test', 'wrong password')).status).toBe(429);
  });

  it('blocking one account does not block another account from the same place', async () => {
    const browser = await anonymousBrowser();

    for (let i = 0; i < 6; i += 1) await attempt(browser, 'admin@ramz.test', 'wrong password');

    expect((await attempt(browser, 'admin@ramz.test', PASSWORD)).status).toBe(429);
    expect((await attempt(browser, 'other@ramz.test', PASSWORD)).status).toBe(200);
  });

  it('stops password spraying: 30 different accounts from one IP, then a block', async () => {
    const browser = await anonymousBrowser();

    for (let i = 0; i < 30; i += 1) {
      expect((await attempt(browser, `user${i}@ramz.test`, 'guess')).status).toBe(401);
    }

    const blocked = await attempt(browser, 'user-new@ramz.test', 'guess');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });
});

// ---- session: fixation, CSRF binding, lifetime ---------------------------------------------------

describe('session', () => {
  it('login gives a NEW session id: an id planted before the login is dead after it (session fixation)', async () => {
    // The attacker gets an anonymous session (cookie jar value) and makes the victim use it.
    const planted = await request(app).get('/api/v1/csrf');
    const plantedCookies = cookieHeader(planted);
    const plantedSession = setCookieOf(planted, config.cookies.sessionName);
    expect(plantedSession).toBeDefined();

    // The victim logs in while holding that session.
    const login = await request(app)
      .post('/api/v1/staff/login')
      .set('Cookie', plantedCookies)
      .set('X-CSRF-Token', planted.body.csrfToken)
      .send({ email: 'admin@ramz.test', password: PASSWORD });
    expect(login.status).toBe(200);

    const newSession = setCookieOf(login, config.cookies.sessionName);
    expect(newSession).toBeDefined();
    expect(newSession.split(';')[0]).not.toBe(plantedSession.split(';')[0]);

    // The attacker still has the old id: it is worth nothing. The victim's new id works.
    const attacker = await request(app).get('/api/v1/staff/me').set('Cookie', plantedCookies);
    expect(attacker.status).toBe(401);
    const victim = await request(app).get('/api/v1/staff/me').set('Cookie', cookieHeader(login));
    expect(victim.status).toBe(200);
  });

  it('the CSRF token from before the login stops working (it is tied to the session id)', async () => {
    const browser = await anonymousBrowser();
    const oldToken = browser.csrfToken;
    const login = await attempt(browser, 'admin@ramz.test', PASSWORD);
    expect(login.body.csrfToken).not.toBe(oldToken);

    const withOld = await browser.agent.post('/api/v1/staff/logout').set('X-CSRF-Token', oldToken);
    expect(withOld.status).toBe(403);
    expect((await browser.agent.get('/api/v1/staff/me')).status).toBe(200); // the 403 changed nothing

    const withNew = await browser.agent
      .post('/api/v1/staff/logout')
      .set('X-CSRF-Token', login.body.csrfToken);
    expect(withNew.status).toBe(204);
  });

  it('refuses requests without a session, with a garbage cookie, and with a made-up session id', async () => {
    expect((await request(app).get('/api/v1/staff/me')).status).toBe(401);

    const garbage = await request(app)
      .get('/api/v1/staff/me')
      .set('Cookie', `${config.cookies.sessionName}=not-a-real-session`);
    expect(garbage.status).toBe(401);

    const fake = await request(app)
      .get('/api/v1/staff/me')
      .set('Cookie', `${config.cookies.sessionName}=s%3Aabcdefabcdefabcdefabcdef.invalidsignature`);
    expect(fake.status).toBe(401);
  });

  it('checks the account in the database on every request: a deactivated employee is out at once', async () => {
    const { agent } = await loginAs(app, 'admin@ramz.test', PASSWORD);
    expect((await agent.get('/api/v1/staff/me')).status).toBe(200);

    mocks.staff.get('admin@ramz.test').active = false;

    expect((await agent.get('/api/v1/staff/me')).status).toBe(401);
  });

  it('takes the role from the database, not from the session', async () => {
    const { agent } = await loginAs(app, 'admin@ramz.test', PASSWORD);
    mocks.staff.get('admin@ramz.test').role = 'EMPLOYEE';

    const me = await agent.get('/api/v1/staff/me');

    expect(me.body.staff.role).toBe('EMPLOYEE');
  });

  it('a session lives 8 hours at most, even if it is used all the time (copied cookies expire)', async () => {
    // An EMPLOYEE: admins also have the 30-minute idle rule (tested below), which would end this session sooner.
    mocks.staff.set('emp@ramz.test', row(5, 'emp@ramz.test', { role: 'EMPLOYEE' }));
    const start = Date.now();
    const { res } = await loginAs(app, 'emp@ramz.test', PASSWORD);
    const cookies = cookieHeader(res);
    const me = () => request(app).get('/api/v1/staff/me').set('Cookie', cookies);

    vi.spyOn(Date, 'now').mockReturnValue(start + 7 * HOUR);
    expect((await me()).status).toBe(200);

    vi.spyOn(Date, 'now').mockReturnValue(start + 8 * HOUR + 1000);
    expect((await me()).status).toBe(401);
  });
});

// T8.1: an admin session ends after ADMIN_IDLE_MINUTES (2 hours) without activity; background polling is not activity.
describe('admin idle timeout (T8.1)', () => {
  const MINUTE = 60 * 1000;
  async function session(email) {
    const start = Date.now();
    const { res } = await loginAs(app, email, PASSWORD);
    const cookies = cookieHeader(res);
    const at = (minutes) => vi.spyOn(Date, 'now').mockReturnValue(start + minutes * MINUTE);
    const me = (background = false) => {
      const req = request(app).get('/api/v1/staff/me').set('Cookie', cookies);
      return background ? req.set('X-Ramz-Background', '1') : req;
    };
    return { at, me };
  }

  const IDLE = ADMIN_IDLE_MINUTES;

  it('is 2 hours (owner decision 2026-12-09)', () => {
    expect(IDLE).toBe(120);
  });

  it('ends an admin session after the idle time, with its own code', async () => {
    const { at, me } = await session('admin@ramz.test');
    at(10);
    expect((await me()).status).toBe(200);
    at(10 + IDLE - 1);
    expect((await me(true)).status).toBe(200); // just inside the limit (background: does not reset the clock)
    at(10 + IDLE + 1);
    const res = await me();
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_IDLE');
    at(10 + IDLE + 2);
    expect((await me()).status).toBe(401); // destroyed, not just refused once
  });

  it('keeps an admin who keeps working logged in past the idle time', async () => {
    const { at, me } = await session('admin@ramz.test');
    const step = IDLE - 10;
    for (const minute of [step, 2 * step, 3 * step]) {
      at(minute);
      expect((await me()).status).toBe(200);
    }
  });

  it('does not count background polling as activity', async () => {
    const { at, me } = await session('admin@ramz.test');
    for (const minute of [10, IDLE / 2, IDLE - 1]) {
      at(minute);
      expect((await me(true)).status).toBe(200);
    }
    at(IDLE + 1);
    expect((await me(true)).status).toBe(401);
  });

  it('does not apply to employees (their counter screen is open all shift)', async () => {
    mocks.staff.set('emp@ramz.test', row(5, 'emp@ramz.test', { role: 'EMPLOYEE' }));
    const { at, me } = await session('emp@ramz.test');
    at(5 * 60);
    expect((await me(true)).status).toBe(200);
  });
});

describe('isSessionFresh', () => {
  afterEach(() => vi.useRealTimers());

  it('is true before 8 hours and false from exactly 8 hours on', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const authenticatedAt = Date.now();

    expect(isSessionFresh({ authenticatedAt })).toBe(true);

    vi.setSystemTime(new Date(authenticatedAt + 8 * HOUR - 1));
    expect(isSessionFresh({ authenticatedAt })).toBe(true);

    vi.setSystemTime(new Date(authenticatedAt + 8 * HOUR));
    expect(isSessionFresh({ authenticatedAt })).toBe(false);
  });

  it('is false when the login time is missing or not an integer', () => {
    for (const authenticatedAt of [undefined, null, '1700000000000', 1.5, Number.NaN]) {
      expect(isSessionFresh({ authenticatedAt })).toBe(false);
    }
    expect(isSessionFresh({})).toBe(false);
  });
});

// ---- logout --------------------------------------------------------------------------------------

describe('logout', () => {
  it('destroys the session on the server and clears both cookies', async () => {
    const { agent, res: login, csrfToken } = await loginAs(app, 'admin@ramz.test', PASSWORD);
    const cookiesBefore = cookieHeader(login);

    const out = await agent.post('/api/v1/staff/logout').set('X-CSRF-Token', csrfToken);

    expect(out.status).toBe(204);
    for (const name of [config.cookies.sessionName, config.cookies.csrfName]) {
      const cleared = setCookieOf(out, name);
      expect(cleared, `${name} must be cleared`).toBeDefined();
      expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
    }

    expect((await agent.get('/api/v1/staff/me')).status).toBe(401);
    // A copied cookie is dead too: the session is gone from the store, not only from this browser.
    const replay = await request(app).get('/api/v1/staff/me').set('Cookie', cookiesBefore);
    expect(replay.status).toBe(401);
  });

  it('needs the CSRF token, and a refused logout leaves the session alive', async () => {
    const { agent } = await loginAs(app, 'admin@ramz.test', PASSWORD);

    expect((await agent.post('/api/v1/staff/logout')).status).toBe(403);
    expect((await agent.get('/api/v1/staff/me')).status).toBe(200);
  });

  it('is safe to call again, or without ever having logged in (204)', async () => {
    const browser = await anonymousBrowser();

    expect(
      (await browser.agent.post('/api/v1/staff/logout').set('X-CSRF-Token', browser.csrfToken))
        .status,
    ).toBe(204);

    const { agent, csrfToken } = await loginAs(app, 'admin@ramz.test', PASSWORD);
    await agent.post('/api/v1/staff/logout').set('X-CSRF-Token', csrfToken);
    const { body } = await agent.get('/api/v1/csrf');
    expect(
      (await agent.post('/api/v1/staff/logout').set('X-CSRF-Token', body.csrfToken)).status,
    ).toBe(204);
  });
});

// T8.1: a temporary password (new account or admin reset) works for 72 hours, then only the admin can issue a new one.
describe('temporary password expiry (T8.1)', () => {
  const ago = (hours) => new Date(Date.now() - hours * HOUR);
  const temp = (overrides) => row(9, 'temp@ramz.test', { mustChangePassword: true, ...overrides });

  it('accepts a temporary password up to 72 hours after it was issued', async () => {
    mocks.staff.set('temp@ramz.test', temp({ createdAt: ago(71) }));
    const res = await attempt(await anonymousBrowser(), 'temp@ramz.test', PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.staff.mustChangePassword).toBe(true);
  });

  it('refuses it after 72 hours with its own code, counted from the last reset', async () => {
    mocks.staff.set('temp@ramz.test', temp({ createdAt: ago(500), passwordChangedAt: ago(73) }));
    const res = await attempt(await anonymousBrowser(), 'temp@ramz.test', PASSWORD);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TEMPORARY_PASSWORD_EXPIRED');
    expect(cookieHeader(res)).not.toMatch(/sid/i); // no session was started
  });

  it('a recent reset gives an old account a fresh 72 hours', async () => {
    mocks.staff.set('temp@ramz.test', temp({ createdAt: ago(500), passwordChangedAt: ago(1) }));
    expect((await attempt(await anonymousBrowser(), 'temp@ramz.test', PASSWORD)).status).toBe(200);
  });

  it('says nothing about expiry to someone with the WRONG password', async () => {
    mocks.staff.set('temp@ramz.test', temp({ createdAt: ago(500) }));
    const res = await attempt(await anonymousBrowser(), 'temp@ramz.test', 'wrong password here');
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('never expires a password the employee chose', async () => {
    mocks.staff.set(
      'temp@ramz.test',
      temp({ mustChangePassword: false, passwordChangedAt: ago(5000) }),
    );
    expect((await attempt(await anonymousBrowser(), 'temp@ramz.test', PASSWORD)).status).toBe(200);
  });
});
