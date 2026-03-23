/**
 * Unit tests for notificationService.
 * All external dependencies (Mongoose, Redis, RabbitMQ) are mocked.
 */

jest.mock('../src/db/models/Notification');
jest.mock('../src/db/redis', () => ({
  redisClient: {
    pipeline: jest.fn(() => ({
      incr: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      lpush: jest.fn().mockReturnThis(),
      ltrim: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      del: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    })),
    get: jest.fn().mockResolvedValue('5'),
    decr: jest.fn().mockResolvedValue(4),
    del: jest.fn().mockResolvedValue(1),
    lrange: jest.fn().mockResolvedValue([]),
  },
  redisPub: { publish: jest.fn().mockResolvedValue(1) },
  keys: {
    unreadCount: (id) => `notif:unread:${id}`,
    recentList: (id) => `notif:recent:${id}`,
    pubSubChannel: 'notif:pubsub',
  },
}));
jest.mock('../src/queue/producer', () => ({
  publishNotification: jest.fn().mockResolvedValue(true),
}));

const Notification = require('../src/db/models/Notification');
const { publishNotification } = require('../src/queue/producer');
const service = require('../src/services/notificationService');

describe('notificationService', () => {
  beforeEach(() => jest.clearAllMocks());

  // ── createNotification ─────────────────────────────────────────────────────
  describe('createNotification', () => {
    it('should publish to RabbitMQ and return a notificationId', async () => {
      const result = await service.createNotification({
        userId: 'user_01',
        type: 'info',
        title: 'Test',
        message: 'Hello world',
      });

      expect(publishNotification).toHaveBeenCalledTimes(1);
      expect(result).toHaveProperty('notificationId');
      expect(result.status).toBe('queued');
    });

    it('should throw if publishNotification fails', async () => {
      publishNotification.mockRejectedValueOnce(new Error('Queue unavailable'));

      await expect(
        service.createNotification({ userId: 'u1', title: 'X', message: 'Y' })
      ).rejects.toThrow('Queue unavailable');
    });
  });

  // ── getUnreadCount ─────────────────────────────────────────────────────────
  describe('getUnreadCount', () => {
    it('should return parsed integer from Redis', async () => {
      const { redisClient } = require('../src/db/redis');
      redisClient.get.mockResolvedValueOnce('12');

      const count = await service.getUnreadCount('user_01');
      expect(count).toBe(12);
    });

    it('should return 0 when Redis key is null', async () => {
      const { redisClient } = require('../src/db/redis');
      redisClient.get.mockResolvedValueOnce(null);

      const count = await service.getUnreadCount('user_new');
      expect(count).toBe(0);
    });
  });

  // ── markAsRead ─────────────────────────────────────────────────────────────
  describe('markAsRead', () => {
    it('should update the notification and decrement Redis counter', async () => {
      const mockNotif = { notificationId: 'abc', userId: 'user_01', read: true };
      Notification.findOneAndUpdate = jest.fn().mockResolvedValue(mockNotif);

      const result = await service.markAsRead('abc', 'user_01');
      expect(result).toEqual(mockNotif);
      expect(Notification.findOneAndUpdate).toHaveBeenCalledWith(
        { notificationId: 'abc', userId: 'user_01', read: false },
        { read: true },
        { new: true }
      );
    });

    it('should return null when notification not found', async () => {
      Notification.findOneAndUpdate = jest.fn().mockResolvedValue(null);

      const result = await service.markAsRead('nonexistent', 'user_01');
      expect(result).toBeNull();
    });
  });

  // ── markAllAsRead ──────────────────────────────────────────────────────────
  describe('markAllAsRead', () => {
    it('should bulk update and reset Redis', async () => {
      Notification.updateMany = jest.fn().mockResolvedValue({ modifiedCount: 5 });

      const result = await service.markAllAsRead('user_01');
      expect(result.modifiedCount).toBe(5);
      expect(Notification.updateMany).toHaveBeenCalledWith(
        { userId: 'user_01', read: false },
        { read: true }
      );
    });
  });

  // ── getUserNotifications ───────────────────────────────────────────────────
  describe('getUserNotifications', () => {
    it('should query MongoDB with correct filters', async () => {
      const mockData = [{ notificationId: 'n1' }, { notificationId: 'n2' }];
      const mockSort = { skip: jest.fn().mockReturnThis() };
      mockSort.skip.mockReturnValue({ limit: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(mockData) }) });

      Notification.find = jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue(mockSort) });
      Notification.countDocuments = jest.fn().mockResolvedValue(2);

      const result = await service.getUserNotifications('user_01', { page: 1, limit: 20 });

      expect(result.notifications).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.page).toBe(1);
    });
  });
});
