/**
 * Centralized configuration — loaded once at startup.
 * All services import from here instead of reading process.env directly.
 */
require('dotenv').config();

const config = {
  env: process.env.NODE_ENV || 'development',
  isDev: process.env.NODE_ENV !== 'production',

  server: {
    port: parseInt(process.env.PORT, 10) || 3000,
    wsPort: parseInt(process.env.WS_PORT, 10) || 3001,
  },

  mongo: {
    uri: process.env.MONGO_URI || 'mongodb://localhost:27017/notifications',
    options: {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    },
  },

  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    cacheTTL: parseInt(process.env.REDIS_CACHE_TTL, 10) || 86400,
    unreadTTL: parseInt(process.env.REDIS_UNREAD_TTL, 10) || 2592000,
  },

  rabbitmq: {
    uri: process.env.RABBITMQ_URI || 'amqp://guest:guest@localhost:5672',
    queue: process.env.RABBITMQ_QUEUE || 'notifications',
    dlq: process.env.RABBITMQ_DEAD_LETTER_QUEUE || 'notifications.dlq',
    exchange: process.env.RABBITMQ_EXCHANGE || 'notifications.exchange',
    prefetch: 10, // Max unacked messages per worker
  },

  retry: {
    maxAttempts: parseInt(process.env.MAX_RETRY_ATTEMPTS, 10) || 3,
    delayMs: parseInt(process.env.RETRY_DELAY_MS, 10) || 1000,
  },

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 60_000,
    max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 100,
  },
};

module.exports = config;
