import { useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase.ts';

export interface WsMessage {
  event: string;
  payload: unknown;
  timestamp?: string;
}

export function useWebSocket(enabled: boolean, onEvent: (msg: WsMessage) => void) {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;

    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = async () => {
      if (disposed) return;
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token || disposed) {
          reconnectTimer = setTimeout(() => void connect(), 2000);
          return;
        }
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
        socket = new WebSocket(url);

        socket.onopen = () => {
          if (!disposed) setConnected(true);
        };

        socket.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(String(evt.data)) as WsMessage;
            callbackRef.current(parsed);
          } catch {
            // Ignore malformed frame
          }
        };

        socket.onclose = () => {
          if (!disposed) {
            setConnected(false);
            reconnectTimer = setTimeout(() => void connect(), 3500);
          }
        };

        socket.onerror = () => {
          socket?.close();
        };
      } catch {
        if (!disposed) {
          setConnected(false);
          reconnectTimer = setTimeout(() => void connect(), 3500);
        }
      }
    };

    void connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [enabled]);

  return { connected };
}
