# ⚡ Real-Time Notification System

A production-ready, distributed real-time notification system built with Node.js, WebSockets, RabbitMQ, MongoDB, and Redis.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENT LAYER                            │
│         Browser (WebSocket + REST) / Mobile / Other             │
└────────────┬─────────────────────────────────┬─────────────────┘
             │ HTTP REST                        │ WebSocket (ws://)
             ▼                                  ▼
┌────────────────────────────────────────────────────────────────┐
│                      API SERVER (Express)                       │
│   POST /notify → Producer → RabbitMQ Exchange                  │
│   GET  /notifications/:userId  (MongoDB)                        │
│   GET  /notifications/:userId/recent  (Redis cache)             │
│   GET  /notifications/:userId/unread-count  (Redis counter)     │
│   WS   ?userId=<id>  (WebSocket upgrade)                        │
└──────┬─────────────────────────────────────────────────────────┘
       │ publish
       ▼
┌──────────────────────┐        ┌──────────────────────────────┐
│  RabbitMQ            │        │   Dead-Letter Queue (DLQ)    │
│  notifications       │──fail─▶│   notifications.dlq          │
│  (main queue)        │        └──────────────────────────────┘
└──────┬───────────────┘
       │ consume
       ▼
┌──────────────────────────────────────────────────────────────┐
│                    WORKER SERVICE                             │
│  1. Save to MongoDB                                           │
│  2. Update Redis (unread count + recent list)                 │
│  3. Publish to Redis Pub/Sub channel                          │
└───────────────────────────────┬──────────────────────────────┘
                                │ Redis Pub/Sub
                                ▼
┌──────────────────────────────────────────────────────────────┐
│                  WS SERVER (subscribed to Redis)             │
│   If user online  → push notification via WebSocket          │
│   If user offline → notification already in DB/Redis         │
│                     delivered on next connection/poll         │
└──────────────────────────────────────────────────────────────┘
```

### Key Design Decisions

| Concern | Solution |
|---|---|
| Real-time delivery | WebSocket (ws library) |
| Message broker | RabbitMQ with DLX/DLQ for retries |
| Persistence | MongoDB with TTL index (90-day auto-purge) |
| Fast reads | Redis — unread counter + capped recent list (50) |
| Multi-instance WS sync | Redis Pub/Sub — any WS server can deliver to any user |
| Offline delivery | Stored in MongoDB, served on reconnect or API call |
| Retries | Re-publish with incremented `retryCount`; after 3 failures → DLQ |
| Rate limiting | express-rate-limit per IP on POST /notify |
| Horizontal scaling | Stateless API + Worker; Redis Pub/Sub for WS fan-out |

---

## Project Structure

```
notification-system/
├── docker-compose.yml          # Orchestrates all services
├── client/
│   └── index.html              # Browser test dashboard
└── server/
    ├── Dockerfile
    ├── package.json
    ├── jest.config.json
    ├── .env.example
    ├── src/
    │   ├── index.js             # Entry point — HTTP + WS server
    │   ├── app.js               # Express app (middleware, routes)
    │   ├── config/
    │   │   └── index.js         # Centralised config from env vars
    │   ├── controllers/
    │   │   └── notificationController.js
    │   ├── services/
    │   │   └── notificationService.js   # Core business logic
    │   ├── routes/
    │   │   └── index.js
    │   ├── queue/
    │   │   ├── connection.js    # RabbitMQ connect + topology
    │   │   ├── producer.js      # Publish notification events
    │   │   └── worker.js        # Consumer process (run separately)
    │   ├── websocket/
    │   │   └── index.js         # WS server + Redis Pub/Sub listener
    │   └── db/
    │       ├── mongo.js         # MongoDB connection
    │       ├── redis.js         # Redis clients (cmd / pub / sub)
    │       └── models/
    │           └── Notification.js
    └── tests/
        ├── api.test.js
        ├── notificationService.test.js
        └── websocket.test.js
```

---

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose **OR**
- Node.js 20+, MongoDB 7, Redis 7, RabbitMQ 3.13 running locally

---

## Quick Start — Docker (Recommended)

```bash
# 1. Clone / enter the project
cd notification-system

# 2. Start all infrastructure + app services
docker compose up --build

# Services started:
#   mongo      → localhost:27017
#   redis      → localhost:6379
#   rabbitmq   → localhost:5672  (Management UI: localhost:15672)
#   server     → localhost:3000  (HTTP + WebSocket)
#   worker     → internal consumer
```

Open the frontend dashboard:

```bash
open client/index.html
# or just double-click it in your file manager
```

---

## Quick Start — Local (Without Docker)

```bash
# 1. Install dependencies
cd server
npm install

# 2. Copy and edit environment config
cp .env.example .env
# Edit .env to point to your local MongoDB/Redis/RabbitMQ

# 3. Start the API server (terminal 1)
npm run dev

# 4. Start the worker (terminal 2)
npm run dev:worker

# 5. Open the frontend
open ../client/index.html
```

---

## API Reference

### POST `/api/v1/notify`
Publish a notification for a user.

**Request body:**
```json
{
  "userId": "user_01",
  "type": "info",          // info | success | warning | error
  "title": "Hello",
  "message": "Welcome!",
  "metadata": {}           // optional arbitrary data
}
```

**Response `202`:**
```json
{
  "success": true,
  "data": {
    "notificationId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "queued"
  }
}
```

---

### GET `/api/v1/notifications/:userId`
Paginated notifications from MongoDB.

**Query params:** `page`, `limit`, `unreadOnly=true`

---

### GET `/api/v1/notifications/:userId/recent`
Last 50 notifications from Redis (fast path).

---

### GET `/api/v1/notifications/:userId/unread-count`
```json
{ "success": true, "data": { "count": 7 } }
```

---

### PATCH `/api/v1/notifications/:notificationId/read`
Mark a single notification as read.

**Body:** `{ "userId": "user_01" }`

---

### PATCH `/api/v1/notifications/:userId/read-all`
Mark all unread notifications as read for a user.

---

### GET `/api/v1/health`
```json
{ "status": "ok", "timestamp": "2025-01-01T00:00:00.000Z" }
```

---

## WebSocket Protocol

Connect:
```
ws://localhost:3000?userId=user_01
```

**Server → Client events:**

| Event | Payload | Description |
|---|---|---|
| `connected` | `{ userId }` | Sent on successful connection |
| `notification` | Notification object | Real-time notification delivery |
| `pong` | — | Response to client ping |

**Client → Server events:**

| Event | Payload | Description |
|---|---|---|
| `ping` | — | Keepalive; server replies with `pong` |
| `ack` | `{ notificationId }` | Acknowledge receipt |

---

## Scaling

### Scale Workers
```bash
# Run 3 worker instances (they share the queue via RabbitMQ prefetch)
docker compose up --scale worker=3
```

### Scale API Servers
Run multiple API server instances behind a load balancer (nginx, ALB, etc.). Redis Pub/Sub ensures every instance's WebSocket server receives the notification regardless of which instance processed the HTTP request.

```bash
docker compose up --scale server=3
# Add nginx upstream config pointing to server_1:3000, server_2:3000, server_3:3000
```

---

## Running Tests

```bash
cd server
npm test                   # Run all tests with coverage
npm test -- --watch        # Watch mode
npm test -- tests/api.test.js   # Single file
```

---

## RabbitMQ Management UI

Open [http://localhost:15672](http://localhost:15672)
- Username: `guest`
- Password: `guest`

You can inspect the `notifications` queue and `notifications.dlq` dead-letter queue here.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP + WS server port |
| `MONGO_URI` | `mongodb://mongo:27017/notifications` | MongoDB connection string |
| `REDIS_HOST` | `redis` | Redis hostname |
| `REDIS_PORT` | `6379` | Redis port |
| `RABBITMQ_URI` | `amqp://guest:guest@rabbitmq:5672` | RabbitMQ connection |
| `RABBITMQ_QUEUE` | `notifications` | Main queue name |
| `RABBITMQ_DEAD_LETTER_QUEUE` | `notifications.dlq` | DLQ name |
| `REDIS_CACHE_TTL` | `86400` | Recent list TTL in seconds |
| `REDIS_UNREAD_TTL` | `2592000` | Unread counter TTL in seconds |
| `MAX_RETRY_ATTEMPTS` | `3` | Max worker retries before DLQ |
| `RETRY_DELAY_MS` | `1000` | Base retry delay (exponential backoff) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate limit window |
| `RATE_LIMIT_MAX` | `100` | Max requests per window per IP |

---

## Delivery Guarantee Summary

```
Online user:
  POST /notify → RabbitMQ → Worker → Redis Pub/Sub → WebSocket → Browser ✓

Offline user:
  POST /notify → RabbitMQ → Worker → MongoDB + Redis (stored) ✓
  User reconnects → frontend loads /recent or /notifications → renders ✓

Worker failure:
  Message nacked → re-published (up to 3 retries with backoff) ✓
  After max retries → moved to DLQ for manual inspection ✓
```
