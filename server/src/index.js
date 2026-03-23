const http = require('http');
const app = require('./app');
const config = require('./config');
const { connectMongo } = require('./db/mongo');
const { connectRabbitMQ } = require('./queue/connection');
const { createWebSocketServer } = require('./websocket');

async function bootstrap() {
  try {
    // ── Connect to dependencies ────────────────────────────────────────────
    await connectMongo();
    await connectRabbitMQ();

    // ── HTTP + WebSocket server (same port) ────────────────────────────────
    const httpServer = http.createServer(app);
    createWebSocketServer(httpServer); // Attaches WS to the same HTTP server

    httpServer.listen(config.server.port, () => {
      console.log(`[Server] HTTP + WebSocket listening on port ${config.server.port}`);
      console.log(`[Server] Environment: ${config.env}`);
    });

    // ── Graceful shutdown ──────────────────────────────────────────────────
    const shutdown = async (signal) => {
      console.log(`\n[Server] ${signal} received — shutting down...`);
      httpServer.close(async () => {
        const { disconnectMongo } = require('./db/mongo');
        const { closeRabbitMQ } = require('./queue/connection');
        const { redisClient, redisSub, redisPub } = require('./db/redis');

        await Promise.allSettled([
          disconnectMongo(),
          closeRabbitMQ(),
          redisClient.quit(),
          redisSub.quit(),
          redisPub.quit(),
        ]);

        console.log('[Server] Shutdown complete');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('[Server] Fatal startup error:', err);
    process.exit(1);
  }
}

bootstrap();
