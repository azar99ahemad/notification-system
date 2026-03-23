/**
 * Integration tests for REST API routes.
 * Uses supertest — no real DB/Redis/RabbitMQ needed.
 */

const request = require('supertest');
const app = require('../src/app');

// Mock all service methods
jest.mock('../src/services/notificationService', () => ({
  createNotification: jest.fn().mockResolvedValue({
    notificationId: 'test-uuid-1234',
    status: 'queued',
  }),
  getUserNotifications: jest.fn().mockResolvedValue({
    notifications: [],
    total: 0,
    page: 1,
    limit: 20,
  }),
  getCachedNotifications: jest.fn().mockResolvedValue([]),
  getUnreadCount: jest.fn().mockResolvedValue(3),
  markAsRead: jest.fn().mockResolvedValue({ notificationId: 'n1', read: true }),
  markAllAsRead: jest.fn().mockResolvedValue({ modifiedCount: 5 }),
}));

describe('API Routes', () => {
  // ── POST /notify ─────────────────────────────────────────────────────────
  describe('POST /api/v1/notify', () => {
    it('should return 202 with notificationId for valid payload', async () => {
      const res = await request(app)
        .post('/api/v1/notify')
        .send({ userId: 'user_01', type: 'info', title: 'Hello', message: 'World' });

      expect(res.status).toBe(202);
      expect(res.body.success).toBe(true);
      expect(res.body.data.notificationId).toBe('test-uuid-1234');
      expect(res.body.data.status).toBe('queued');
    });

    it('should return 400 when required fields are missing', async () => {
      const res = await request(app)
        .post('/api/v1/notify')
        .send({ userId: 'user_01' }); // Missing title & message

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/required/i);
    });

    it('should return 400 when userId is missing', async () => {
      const res = await request(app)
        .post('/api/v1/notify')
        .send({ title: 'Test', message: 'Body' });

      expect(res.status).toBe(400);
    });
  });

  // ── GET /notifications/:userId ────────────────────────────────────────────
  describe('GET /api/v1/notifications/:userId', () => {
    it('should return paginated notifications', async () => {
      const res = await request(app)
        .get('/api/v1/notifications/user_01')
        .query({ page: 1, limit: 10 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('notifications');
      expect(res.body.data).toHaveProperty('total');
    });
  });

  // ── GET /notifications/:userId/recent ─────────────────────────────────────
  describe('GET /api/v1/notifications/:userId/recent', () => {
    it('should return cached notifications', async () => {
      const res = await request(app).get('/api/v1/notifications/user_01/recent');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  // ── GET /notifications/:userId/unread-count ───────────────────────────────
  describe('GET /api/v1/notifications/:userId/unread-count', () => {
    it('should return unread count', async () => {
      const res = await request(app).get('/api/v1/notifications/user_01/unread-count');

      expect(res.status).toBe(200);
      expect(res.body.data.count).toBe(3);
    });
  });

  // ── PATCH /notifications/:notificationId/read ─────────────────────────────
  describe('PATCH /api/v1/notifications/:notificationId/read', () => {
    it('should mark notification as read', async () => {
      const res = await request(app)
        .patch('/api/v1/notifications/n1/read')
        .send({ userId: 'user_01' });

      expect(res.status).toBe(200);
      expect(res.body.data.read).toBe(true);
    });

    it('should return 400 without userId', async () => {
      const res = await request(app)
        .patch('/api/v1/notifications/n1/read')
        .send({});

      expect(res.status).toBe(400);
    });
  });

  // ── GET /health ───────────────────────────────────────────────────────────
  describe('GET /api/v1/health', () => {
    it('should return 200 ok', async () => {
      const res = await request(app).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });

  // ── 404 fallback ──────────────────────────────────────────────────────────
  describe('Unknown routes', () => {
    it('should return 404', async () => {
      const res = await request(app).get('/api/v1/does-not-exist');
      expect(res.status).toBe(404);
    });
  });
});
