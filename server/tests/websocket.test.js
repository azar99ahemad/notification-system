/**
 * Unit tests for WebSocket connection manager (no real WS server).
 */

// We only test the in-memory helpers — not the actual WS server lifecycle
const { WebSocket } = require('ws');

// Inline a minimal version of the connection registry for testing
const connections = new Map();

function registerConnection(userId, ws) {
  if (!connections.has(userId)) connections.set(userId, new Set());
  connections.get(userId).add(ws);
}

function removeConnection(userId, ws) {
  const sockets = connections.get(userId);
  if (!sockets) return;
  sockets.delete(ws);
  if (sockets.size === 0) connections.delete(userId);
}

function isUserOnline(userId) {
  return connections.has(userId) && connections.get(userId).size > 0;
}

function sendToUser(userId, payload) {
  const sockets = connections.get(userId);
  if (!sockets || sockets.size === 0) return false;
  const data = JSON.stringify(payload);
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
  return true;
}

// Mock WebSocket
function mockWS(readyState = WebSocket.OPEN) {
  return {
    readyState,
    send: jest.fn(),
    close: jest.fn(),
  };
}

describe('WebSocket connection manager', () => {
  beforeEach(() => connections.clear());

  it('should register a connection', () => {
    const ws = mockWS();
    registerConnection('user_01', ws);
    expect(isUserOnline('user_01')).toBe(true);
  });

  it('should support multiple sockets per user', () => {
    const ws1 = mockWS();
    const ws2 = mockWS();
    registerConnection('user_01', ws1);
    registerConnection('user_01', ws2);
    expect(connections.get('user_01').size).toBe(2);
  });

  it('should remove user from map when last socket disconnects', () => {
    const ws = mockWS();
    registerConnection('user_01', ws);
    removeConnection('user_01', ws);
    expect(isUserOnline('user_01')).toBe(false);
  });

  it('should NOT remove user when one of two sockets disconnects', () => {
    const ws1 = mockWS();
    const ws2 = mockWS();
    registerConnection('user_01', ws1);
    registerConnection('user_01', ws2);
    removeConnection('user_01', ws1);
    expect(isUserOnline('user_01')).toBe(true);
  });

  it('should send message to all open sockets', () => {
    const ws1 = mockWS(WebSocket.OPEN);
    const ws2 = mockWS(WebSocket.OPEN);
    registerConnection('user_01', ws1);
    registerConnection('user_01', ws2);
    const result = sendToUser('user_01', { event: 'test' });
    expect(result).toBe(true);
    expect(ws1.send).toHaveBeenCalledWith(JSON.stringify({ event: 'test' }));
    expect(ws2.send).toHaveBeenCalledWith(JSON.stringify({ event: 'test' }));
  });

  it('should skip closed sockets when sending', () => {
    const ws1 = mockWS(WebSocket.OPEN);
    const ws2 = mockWS(WebSocket.CLOSED);
    registerConnection('user_01', ws1);
    registerConnection('user_01', ws2);
    sendToUser('user_01', { event: 'test' });
    expect(ws1.send).toHaveBeenCalledTimes(1);
    expect(ws2.send).not.toHaveBeenCalled();
  });

  it('should return false when user is offline', () => {
    const result = sendToUser('ghost_user', { event: 'test' });
    expect(result).toBe(false);
  });
});
