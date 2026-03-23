const express = require('express');
const rateLimit = require('express-rate-limit');
const ctrl = require('../controllers/notificationController');
const config = require('../config');

const router = express.Router();

// Per-route rate limiter for the send endpoint
const sendLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please try again later.' },
});

// ── Routes ──────────────────────────────────────────────────────────────────

router.post('/notify', sendLimiter, ctrl.sendNotification);

router.get('/notifications/:userId', ctrl.getNotifications);
router.get('/notifications/:userId/recent', ctrl.getRecentNotifications);
router.get('/notifications/:userId/unread-count', ctrl.getUnreadCount);

router.patch('/notifications/:notificationId/read', ctrl.markAsRead);
router.patch('/notifications/:userId/read-all', ctrl.markAllAsRead);

// Health check
router.get('/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date() }));

module.exports = router;
