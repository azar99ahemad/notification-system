const amqplib = require('amqplib');
const config = require('../config');

let connection = null;
let channel = null;

/**
 * Connect to RabbitMQ and declare all required exchanges / queues.
 *
 * Topology:
 *   notifications.exchange (direct)
 *     └── notifications        (main queue, with DLX headers)
 *     └── notifications.dlq    (dead-letter queue — failed messages land here)
 */
async function connectRabbitMQ() {
  if (channel) return channel;

  connection = await amqplib.connect(config.rabbitmq.uri);

  connection.on('error', (err) => {
    console.error('[RabbitMQ] Connection error:', err.message);
    channel = null;
  });

  connection.on('close', () => {
    console.warn('[RabbitMQ] Connection closed — will retry on next use');
    channel = null;
  });

  channel = await connection.createChannel();

  // Prefetch limits how many unacked msgs a single worker holds
  await channel.prefetch(config.rabbitmq.prefetch);

  // Dead-letter exchange
  await channel.assertExchange(`${config.rabbitmq.exchange}.dlx`, 'direct', { durable: true });

  // Dead-letter queue
  await channel.assertQueue(config.rabbitmq.dlq, {
    durable: true,
    arguments: { 'x-queue-type': 'classic' },
  });

  await channel.bindQueue(
    config.rabbitmq.dlq,
    `${config.rabbitmq.exchange}.dlx`,
    config.rabbitmq.dlq
  );

  // Main exchange
  await channel.assertExchange(config.rabbitmq.exchange, 'direct', { durable: true });

  // Main queue — on rejection after max retries, route to DLX
  await channel.assertQueue(config.rabbitmq.queue, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': `${config.rabbitmq.exchange}.dlx`,
      'x-dead-letter-routing-key': config.rabbitmq.dlq,
      'x-queue-type': 'classic',
    },
  });

  await channel.bindQueue(
    config.rabbitmq.queue,
    config.rabbitmq.exchange,
    config.rabbitmq.queue
  );

  console.log('[RabbitMQ] Connected and topology declared');
  return channel;
}

async function getChannel() {
  if (!channel) await connectRabbitMQ();
  return channel;
}

async function closeRabbitMQ() {
  try {
    await channel?.close();
    await connection?.close();
  } catch (_) {}
}

module.exports = { connectRabbitMQ, getChannel, closeRabbitMQ };
