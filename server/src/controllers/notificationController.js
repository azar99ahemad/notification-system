const notificationService = require('../services/notificationService');

/**
 * POST /notify
 * Publish a notification event for a user.
 */
async function sendNotification(req, res) {
  try {
    const { userId, type, title, message, metadata } = req.body;

    if (!userId || !title || !message) {
      return res.status(400).json({
        success: false,
        error: 'userId, title, and message are required',
      });
    }

    const result = await notificationService.createNotification({
      userId,
      type,
      title,
      message,
      metadata,
    });

    return res.status(202).json({ success: true, data: result });
  } catch (err) {
    console.error('[Controller] sendNotification error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to queue notification' });
  }
}

/**
 * GET /notifications/:userId
 * Paginated list from MongoDB.
 */
async function getNotifications(req, res) {
  try {
    const { userId } = req.params;
    const { page = 1, limit = 20, unreadOnly } = req.query;

    const result = await notificationService.getUserNotifications(userId, {
      page: parseInt(page, 10),
      limit: Math.min(parseInt(limit, 10), 100),
      unreadOnly: unreadOnly === 'true',
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    console.error('[Controller] getNotifications error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch notifications' });
  }
}

/**
 * GET /notifications/:userId/recent
 * Fast read from Redis cache.
 */
async function getRecentNotifications(req, res) {
  try {
    const { userId } = req.params;
    const notifications = await notificationService.getCachedNotifications(userId);
    return res.json({ success: true, data: notifications });
  } catch (err) {
    console.error('[Controller] getRecentNotifications error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch cached notifications' });
  }
}

/**
 * GET /notifications/:userId/unread-count
 */
async function getUnreadCount(req, res) {
  try {
    const { userId } = req.params;
    const count = await notificationService.getUnreadCount(userId);
    return res.json({ success: true, data: { count } });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to get unread count' });
  }
}

/**
 * PATCH /notifications/:notificationId/read
 */
async function markAsRead(req, res) {
  try {
    const { notificationId } = req.params;
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId required' });
    }

    const updated = await notificationService.markAsRead(notificationId, userId);

    if (!updated) {
      return res.status(404).json({ success: false, error: 'Notification not found or already read' });
    }

    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to mark as read' });
  }
}

/**
 * PATCH /notifications/:userId/read-all
 */
async function markAllAsRead(req, res) {
  try {
    const { userId } = req.params;
    const result = await notificationService.markAllAsRead(userId);
    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to mark all as read' });
  }
}

module.exports = {
  sendNotification,
  getNotifications,
  getRecentNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
};
