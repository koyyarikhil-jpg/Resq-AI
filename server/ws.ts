import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';

let wss: WebSocketServer | null = null;
const connectedClients = new Set<WebSocket>();

export function initWebSocketServer(server: HttpServer) {
  if (wss) return wss;

  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    connectedClients.add(ws);
    ws.send(
      JSON.stringify({
        event: 'ws:connected',
        payload: { connectedAt: new Date().toISOString(), activeClients: connectedClients.size },
      }),
    );

    ws.on('close', () => {
      connectedClients.delete(ws);
    });

    ws.on('error', (err) => {
      console.error('WebSocket client error:', err);
      connectedClients.delete(ws);
    });
  });

  return wss;
}

export function broadcastEvent(event: string, payload: unknown) {
  const message = JSON.stringify({
    event,
    payload,
    timestamp: new Date().toISOString(),
  });

  for (const client of connectedClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

export function getActiveClientCount(): number {
  return connectedClients.size;
}
