// The one Redis client of the app (sessions and rate limits). server.js connects it at startup.
import { createClient } from 'redis';
import { config } from '../config.js';
import { logger } from '../shared/logger.js';

export const redis = createClient({
  url: config.redisUrl,
  socket: { connectTimeout: 5_000, reconnectStrategy: (retries) => Math.min(retries * 100, 3_000) },
});
redis.on('error', (err) => logger.error({ err }, 'redis client error'));
