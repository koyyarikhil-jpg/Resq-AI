import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { adminAuth } from '../src/lib/firebase-admin.ts';

interface ClientMeta {
  uid: string;
  email: string;
  isAlive: boolean;
}

let wss: WebSocketServer | null = null;
const connectedClients = new Map<WebSocket, ClientMeta>();
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function extractTokenFromRequest(req: IncomingMessage): string | null {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const token = url.searchParams.get('token')?.trim();
    return token && token.length > 20 ? token : null;
  } catch {
    return null;
  }
}

export function initWebSocketServer(server: HttpServer) {
  if (wss) return wss;

  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    const queryToken = extractTokenFromRequest(req);
    let authenticated = false;

    const finalizeAuth = (uid: string, email: string) => {
      authenticated = true;
      connectedClients.set(ws, { uid, email, isAlive: true });
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            event: 'ws:connected',
            payload: {
              connectedAt: new Date().toISOString(),
              activeClients: connectedClients.size,
              userEmail: email,
            },
          }),
        );
      }
    };

    if (queryToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(queryToken);
        finalizeAuth(decoded.uid, decoded.email ?? decoded.uid);
      } catch {
        ws.close(4001, 'Unauthorized WebSocket token');
        return;
      }
    } else {
      // Allow brief auth handshake message for clients that prefer post-open auth
      const authTimeout = setTimeout(() => {
        if (!authenticated) {
          ws.close(4001, 'Authentication timeout');
        }
      }, 5000);

      ws.once('message', async (raw) => {
        clearTimeout(authTimeout);
        try {
          const parsed = JSON.parse(String(raw)) as { event?: string; token?: string };
          if (parsed.event === 'ws:auth' && typeof parsed.token === 'string') {
            const decoded = await adminAuth.verifyIdToken(parsed.token.trim());
            finalizeAuth(decoded.uid, decoded.email ?? decoded.uid);
            return;
          }
        } catch {
          // Fall through to close
        }
        ws.close(4001, 'Unauthorized WebSocket session');
      });
    }

    ws.on('pong', () => {
      const meta = connectedClients.get(ws);
      if (meta) {
        meta.isAlive = true;
      }
    });

    ws.on('close', () => {
      connectedClients.delete(ws);
    });

    ws.on('error', (err) => {
      console.error('WebSocket client error:', err);
      connectedClients.delete(ws);
    });
  });

  if (!heartbeatTimer) {
    heartbeatTimer = setInterval(() => {
      for (const [client, meta] of connectedClients.entries()) {
        if (!meta.isAlive) {
          connectedClients.delete(client);
          client.terminate();
          continue;
        }
        meta.isAlive = false;
        if (client.readyState === WebSocket.OPEN) {
          client.ping();
        }
      }
    }, 30000);
  }

  return wss;
}

export function broadcastEvent(event: string, payload: unknown) {
  const message = JSON.stringify({
    event,
    payload,
    timestamp: new Date().toISOString(),
  });

  for (const [client] of connectedClients.entries()) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

export function getActiveClientCount(): number {
  return connectedClients.size;
}
