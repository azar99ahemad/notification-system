const Redis = require('ioredis');
const config = require('../config');

const redisOptions = {
  host: config.redis.host,
  port: config.redis.port,
  password: config.redis.password || undefined,
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: false,
  retryStrategy(times) {
    const delay = Math.min(times * 200, 5000);
    console.warn(`[Redis] Reconnecting in ${delay}ms (attempt ${times})`);
    return delay;
  },
};

// Primary client for commands (get/set/etc.)
const redisClient = new Redis(redisOptions);

// Dedicated subscriber client — cannot be used for commands while subscribed
const redisSub = new Redis(redisOptions);

// Dedicated publisher client
const redisPub = new Redis(redisOptions);

redisClient.on('connect', () => console.log('[Redis] Client connected'));
redisClient.on('error', (err) => console.error('[Redis] Client error:', err.message));

redisSub.on('connect', () => console.log('[Redis] Subscriber connected'));
redisSub.on('error', (err) => console.error('[Redis] Subscriber error:', err.message));

// ─── Key helpers ────────────────────────────────────────────────────────────

const keys = {
  unreadCount: (userId) => `notif:unread:${userId}`,
  recentList: (userId) => `notif:recent:${userId}`,
  pubSubChannel: 'notif:pubsub',
};

module.exports = { redisClient, redisSub, redisPub, keys };
