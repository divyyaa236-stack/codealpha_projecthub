const WebSocket = require('ws');
const { URL } = require('node:url');
const { env } = require('../config/env');
const { createAnonClient } = require('../config/supabase');
const { requireMember } = require('../services/projectService');

function attachWebSocketServer(server) {
  const wss = new WebSocket.Server({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    const origin = request.headers.origin;
    const sameHostOrigin = (() => {
      if (!origin || typeof request.headers.host !== 'string') return false;
      try { return new URL(origin).host === request.headers.host; } catch { return false; }
    })();
    if (origin && env.allowedOrigin !== '*' && origin !== env.allowedOrigin && !sameHostOrigin) { socket.destroy(); return; }
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname !== '/') { socket.destroy(); return; }
    wss.handleUpgrade(request, socket, head, ws => {
      ws.userId = null;
      ws.accessToken = null;
      ws.subscriptions = new Set();
      ws.messageTimes = [];
      ws.authTimeout = setTimeout(() => ws.close(1008, 'Authentication required'), 5000);
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', ws => {
    ws.on('close', () => clearTimeout(ws.authTimeout));
    ws.on('message', async raw => {
      const now = Date.now(); ws.messageTimes = ws.messageTimes.filter(t => now - t < 60_000); ws.messageTimes.push(now);
      if (ws.messageTimes.length > 60) { ws.close(1008, 'Rate limit exceeded'); return; }
      let message; try { message = JSON.parse(raw.toString()); } catch { ws.send(JSON.stringify({ type: 'error', code: 'INVALID_MESSAGE' })); return; }
      if (!message || typeof message !== 'object' || Array.isArray(message)) { ws.send(JSON.stringify({ type: 'error', code: 'INVALID_MESSAGE' })); return; }

      if (!ws.userId) {
        if (message.type !== 'authenticate' || typeof message.token !== 'string' || message.token.length < 20 || message.token.length > 4096) {
          ws.close(1008, 'Authentication required');
          return;
        }
        try {
          const client = createAnonClient(message.token);
          if (!client) { ws.close(1011, 'Authentication unavailable'); return; }
          const { data, error } = await client.auth.getUser(message.token);
          if (error || !data?.user) { ws.close(1008, 'Invalid authentication'); return; }
          ws.userId = data.user.id;
          ws.accessToken = message.token;
          clearTimeout(ws.authTimeout);
          ws.send(JSON.stringify({ type: 'authenticated' }));
        } catch {
          ws.close(1011, 'Authentication unavailable');
        }
        return;
      }

      if (!['subscribe', 'unsubscribe', 'ping'].includes(message.type)) { ws.send(JSON.stringify({ type: 'error', code: 'INVALID_MESSAGE' })); return; }
      if (message.type === 'ping') { ws.send(JSON.stringify({ type: 'pong' })); return; }
      if (typeof message.projectId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.projectId)) { ws.send(JSON.stringify({ type: 'error', code: 'INVALID_PROJECT' })); return; }
      if (message.type === 'subscribe') {
        try { await requireMember(message.projectId, ws.userId, ws.accessToken); ws.subscriptions.add(message.projectId); ws.send(JSON.stringify({ type: 'subscribed', projectId: message.projectId })); }
        catch { ws.send(JSON.stringify({ type: 'error', code: 'FORBIDDEN' })); }
      } else {
        ws.subscriptions.delete(message.projectId); ws.send(JSON.stringify({ type: 'unsubscribed', projectId: message.projectId }));
      }
    });
  });

  globalThis.__projectWss = wss;
  return wss;
}

async function broadcast(wss, projectId, payload) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN || !client.subscriptions?.has(projectId)) continue;
    try {
      await requireMember(projectId, client.userId, client.accessToken);
      client.send(data);
    } catch {
      client.subscriptions.delete(projectId);
      client.send(JSON.stringify({ type: 'unsubscribed', projectId, reason: 'MEMBERSHIP_REVOKED' }));
    }
  }
}

async function publishProjectEvent(projectId, payload) {
  if (globalThis.__projectWss) await broadcast(globalThis.__projectWss, projectId, payload);
}

module.exports = { attachWebSocketServer, broadcast, publishProjectEvent };
