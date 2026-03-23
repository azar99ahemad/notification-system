const { getChannel } = require('./connection');
const config = require('../config');

/**
 * Publish a notification event to RabbitMQ.
 *
 * @param {Object} notification - Validated notification payload
 * @returns {Promise<boolean>}
 */
async function publishNotification(notification) {
  const ch = await getChannel();

  const payload = Buffer.from(JSON.stringify({
    ...notification,
    publishedAt: new Date().toISOString(),
    retryCount: 0,
  }));

  const published = ch.publish(
    config.rabbitmq.exchange,
    config.rabbitmq.queue,
    payload,
    {
      persistent: true,         // Survives broker restart
      contentType: 'application/json',
      timestamp: Date.now(),
    }
  );

  if (!published) {
    throw new Error('RabbitMQ channel buffer full — back pressure');
  }

  console.log(`[Producer] Published notification ${notification.notificationId} for user ${notification.userId}`);
  return true;
}

module.exports = { publishNotification };
