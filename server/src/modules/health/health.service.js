import * as healthRepository from './health.repository.js';

const TIMEOUT_MS = 2_000;

// Gives up on a check that takes too long, so a stuck database cannot hang the health endpoint.
function withTimeout(promise) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// "up" or "down". The reason is not returned: the endpoint is public and errors can reveal details.
async function check(probe) {
  try {
    await withTimeout(probe());
    return 'up';
  } catch {
    return 'down';
  }
}

export async function checkReadiness() {
  const [database, redis] = await Promise.all([
    check(healthRepository.pingDatabase),
    check(healthRepository.pingRedis),
  ]);
  return { ok: database === 'up' && redis === 'up', checks: { database, redis } };
}
