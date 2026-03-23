const { v4: uuidv4 } = require('uuid');
const Notification = require('../db/models/Notification');
const { redisClient, keys } = require('../db/redis');
const { publishNotification } = require('../queue/producer');
const config = require('../config');

/**
 * Create and enqueue a notification.
 * The worker handles persistence + delivery; this layer is the API entry point.
 */
async function createNotification({ userId, type, title, message, metadata }) {
  const notificationId = uuidv4();

  const payload = {
    notificationId,
    userId,
    type: type || 'info',
    title,
    message,
    metadata: metadata || {},
  };

  await publishNotification(payload);

  return { notificationId, status: 'queued' };
}

/**
 * Fetch paginated notifications for a user from MongoDB.
 * Falls back gracefully if DB is unavailable.
 */
async function getUserNotifications(userId, { page = 1, limit = 20, unreadOnly = false } = {}) {
  const query = { userId };
  if (unreadOnly) query.read = false;

  const skip = (page - 1) * limit;

  const [notifications, total] = await Promise.all([
    Notification.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Notification.countDocuments(query),
  ]);

  return { notifications, total, page, limit };
}

/**
 * Return recent notifications from Redis (fast path).
 * Falls back to MongoDB if cache is cold.
 */
async function getCachedNotifications(userId) {
  const cached = await redisClient.lrange(keys.recentList(userId), 0, 49);

  if (cached.length > 0) {
    return cached.map((item) => JSON.parse(item));
  }

  // Cache miss — hydrate from DB and populate Redis
  const { notifications } = await getUserNotifications(userId, { limit: 50 });

  if (notifications.length > 0) {
    const pipeline = redisClient.pipeline();
    for (const n of notifications) {
      pipeline.rpush(
        keys.recentList(userId),
        JSON.stringify({
          notificationId: n.notificationId,
          type: n.type,
          title: n.title,
          message: n.message,
          read: n.read,
          createdAt: n.createdAt,
        })
      );
    }
    pipeline.expire(keys.recentList(userId), config.redis.cacheTTL);
    await pipeline.exec();
  }

  return notifications;
}

/**
 * Get unread notification count from Redis (O(1)).
 */
async function getUnreadCount(userId) {
  const count = await redisClient.get(keys.unreadCount(userId));
  return parseInt(count, 10) || 0;
}

/**
 * Mark a single notification as read — updates both MongoDB and Redis.
 */
async function markAsRead(notificationId, userId) {
  const notification = await Notification.findOneAndUpdate(
    { notificationId, userId, read: false },
    { read: true },
    { new: true }
  );

  if (!notification) return null; // Already read or not found

  // Decrement Redis unread counter (floor at 0)
  const currentCount = await redisClient.get(keys.unreadCount(userId));
  if (currentCount && parseInt(currentCount, 10) > 0) {
    await redisClient.decr(keys.unreadCount(userId));
  }

  // Invalidate recent list so next read picks up updated 'read' flag
  await redisClient.del(keys.recentList(userId));

  return notification;
}

/**
 * Mark all unread notifications as read for a user.
 */
async function markAllAsRead(userId) {
  const result = await Notification.updateMany(
    { userId, read: false },
    { read: true }
  );

  // Reset counters in Redis
  await redisClient.pipeline()
    .set(keys.unreadCount(userId), 0)
    .del(keys.recentList(userId))
    .exec();

  return { modifiedCount: result.modifiedCount };
}

module.exports = {
  createNotification,
  getUserNotifications,
  getCachedNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
};
