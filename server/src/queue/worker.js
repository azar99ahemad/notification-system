/**
 * Worker process — consume notification queue and process each message.
 *
 * Pipeline per message:
 *   1. Parse & validate
 *   2. Save to MongoDB
 *   3. Update Redis (unread count + recent list)
 *   4. Push via WebSocket (if user is online) OR via Redis Pub/Sub
 *      so any WS server instance can deliver it
 *   5. Ack on success / Nack+requeue on transient failure / Nack to DLQ after max retries
 */

require('dotenv').config();
const { connectRabbitMQ, getChannel } = require('./connection');
const { connectMongo } = require('../db/mongo');
const { redisClient, redisPub, keys } = require('../db/redis');
const Notification = require('../db/models/Notification');
const config = require('../config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function processMessage(msg, ch) {
  let data;

  try {
    data = JSON.parse(msg.content.toString());
  } catch {
    // Malformed JSON — send straight to DLQ, no retry
    console.error('[Worker] Malformed message, sending to DLQ');
    ch.nack(msg, false, false);
    return;
  }

  const retryCount = data.retryCount || 0;

  try {
    // ── Step 1: Persist to MongoDB ────────────────────────────────────────
    const saved = await Notification.findOneAndUpdate(
      { notificationId: data.notificationId },
      {
        $setOnInsert: {
          notificationId: data.notificationId,
          userId: data.userId,
          type: data.type,
          title: data.title,
          message: data.message,
          metadata: data.metadata || {},
          read: false,
          retryCount,
        },
      },
      { upsert: true, new: true }
    );

    // ── Step 2: Update Redis cache ────────────────────────────────────────
    const pipeline = redisClient.pipeline();

    // Increment unread count
    pipeline.incr(keys.unreadCount(data.userId));
    pipeline.expire(keys.unreadCount(data.userId), config.redis.unreadTTL);

    // Prepend to recent notifications list (cap at 50)
    const notifJson = JSON.stringify({
      notificationId: saved.notificationId,
      type: saved.type,
      title: saved.title,
      message: saved.message,
      read: saved.read,
      createdAt: saved.createdAt,
    });

    pipeline.lpush(keys.recentList(data.userId), notifJson);
    pipeline.ltrim(keys.recentList(data.userId), 0, 49);
    pipeline.expire(keys.recentList(data.userId), config.redis.cacheTTL);

    await pipeline.exec();

    // ── Step 3: Broadcast via Redis Pub/Sub ───────────────────────────────
    // Any WS server instance subscribed to this channel will pick it up
    // and push to the connected socket for this userId (if any).
    await redisPub.publish(
      keys.pubSubChannel,
      JSON.stringify({ event: 'notification', payload: saved })
    );

    console.log(`[Worker] Processed notification ${data.notificationId} for user ${data.userId}`);

    ch.ack(msg);
  } catch (err) {
    console.error(`[Worker] Error processing ${data.notificationId}:`, err.message);

    if (retryCount < config.retry.maxAttempts) {
      // Re-publish with incremented retry count after a delay
      await sleep(config.retry.delayMs * (retryCount + 1));

      const retryPayload = Buffer.from(
        JSON.stringify({ ...data, retryCount: retryCount + 1 })
      );

      ch.nack(msg, false, false); // Remove original from queue

      const retryCh = await getChannel();
      retryCh.publish(
        config.rabbitmq.exchange,
        config.rabbitmq.queue,
        retryPayload,
        { persistent: true, contentType: 'application/json' }
      );

      console.warn(`[Worker] Requeued ${data.notificationId} (attempt ${retryCount + 1}/${config.retry.maxAttempts})`);
    } else {
      // Max retries exceeded → dead-letter queue
      console.error(`[Worker] Max retries exceeded for ${data.notificationId} — moving to DLQ`);
      ch.nack(msg, false, false);
    }
  }
}

async function startWorker() {
  console.log('[Worker] Starting...');

  await connectMongo();
  const ch = await connectRabbitMQ();

  ch.consume(config.rabbitmq.queue, (msg) => {
    if (!msg) return; // Consumer cancelled
    processMessage(msg, ch);
  });

  console.log(`[Worker] Listening on queue: ${config.rabbitmq.queue}`);
}

startWorker().catch((err) => {
  console.error('[Worker] Fatal startup error:', err);
  process.exit(1);
});
