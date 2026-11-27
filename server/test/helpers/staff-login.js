import request from 'supertest';

// Logs in through the REAL login route (CSRF, validation, throttle, argon2, session) and returns the
// browser-like agent. Use `csrfToken` in the X-CSRF-Token header of every POST/PATCH afterwards.
export async function loginAs(app, email, password) {
  const agent = request.agent(app);
  const first = await agent.get('/api/v1/csrf');
  const res = await agent
    .post('/api/v1/staff/login')
    .set('X-CSRF-Token', first.body.csrfToken)
    .send({ email, password });
  return { agent, res, csrfToken: res.body.csrfToken };
}
