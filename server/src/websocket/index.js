const { WebSocketServer, WebSocket } = require('ws');
const { redisSub, keys } = require('../db/redis');
const config = require('../config');

/**
 * In-memory map: userId → Set<WebSocket>
 * Supports multiple tabs / devices per user.
 */
const connections = new Map();

function registerConnection(userId, ws) {
  if (!connections.has(userId)) {
    connections.set(userId, new Set());
  }
  connections.get(userId).add(ws);
  console.log(`[WS] User ${userId} connected (${connections.get(userId).size} socket(s))`);
}

function removeConnection(userId, ws) {
  const sockets = connections.get(userId);
  if (!sockets) return;

  sockets.delete(ws);
  if (sockets.size === 0) {
    connections.delete(userId);
  }
  console.log(`[WS] User ${userId} disconnected`);
}

/**
 * Send a JSON payload to all active sockets of a user.
 * Returns true if the user was online.
 */
function sendToUser(userId, payload) {
  const sockets = connections.get(userId);
  if (!sockets || sockets.size === 0) return false;

  const data = JSON.stringify(payload);
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
  return true;
}

function isUserOnline(userId) {
  return connections.has(userId) && connections.get(userId).size > 0;
}

/**
 * Subscribe to Redis Pub/Sub channel.
 * Messages come from any worker instance — this makes WS delivery
 * work regardless of which server instance received the HTTP request.
 */
async function subscribeToRedis() {
  await redisSub.subscribe(keys.pubSubChannel, (err) => {
    if (err) console.error('[WS] Redis subscribe error:', err.message);
    else console.log(`[WS] Subscribed to Redis channel: ${keys.pubSubChannel}`);
  });

  redisSub.on('message', (channel, message) => {
    if (channel !== keys.pubSubChannel) return;

    try {
      const { event, payload } = JSON.parse(message);
      if (event === 'notification') {
        sendToUser(payload.userId, { event, data: payload });
      }
    } catch (err) {
      console.error('[WS] Failed to handle Pub/Sub message:', err.message);
    }
  });
}

/**
 * Attach the WebSocket server to an existing HTTP server (or standalone).
 */
function createWebSocketServer(httpServer) {
  const wss = new WebSocketServer(
    httpServer
      ? { server: httpServer }
      : { port: config.server.wsPort }
  );

  wss.on('listening', () => {
    const addr = wss.address();
    console.log(`[WS] Server listening on port ${addr?.port || config.server.wsPort}`);
  });

  wss.on('connection', (ws, req) => {
    // Expect: ws://host?userId=<id>
    const url = new URL(req.url, `http://${req.headers.host}`);
    const userId = url.searchParams.get('userId');

    if (!userId) {
      ws.close(1008, 'userId query param required');
      return;
    }

    ws.userId = userId;
    registerConnection(userId, ws);

    // Send ack so the client knows it's connected
    ws.send(JSON.stringify({ event: 'connected', data: { userId } }));

    // ── Heartbeat / ping-pong ───────────────────────────────────────────
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        // Client can acknowledge receipt
        if (msg.event === 'ack' && msg.notificationId) {
          console.log(`[WS] User ${userId} acked ${msg.notificationId}`);
        }

        // Respond to ping
        if (msg.event === 'ping') {
          ws.send(JSON.stringify({ event: 'pong' }));
        }
      } catch {
        // Ignore non-JSON messages
      }
    });

    ws.on('close', () => removeConnection(userId, ws));
    ws.on('error', (err) => {
      console.error(`[WS] Socket error for user ${userId}:`, err.message);
      removeConnection(userId, ws);
    });
  });

  // Ping all connections every 30s; terminate dead ones
  const heartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30_000);

  wss.on('close', () => clearInterval(heartbeat));

  // Hook into Redis Pub/Sub for cross-instance delivery
  subscribeToRedis().catch((err) =>
    console.error('[WS] Failed to subscribe to Redis:', err.message)
  );

  return wss;
}

module.exports = { createWebSocketServer, sendToUser, isUserOnline, connections };
