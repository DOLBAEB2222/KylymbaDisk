import { useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from '../stores/auth.store';

export type WsState = 'connecting' | 'open' | 'closed';
export interface UseWebSocketOptions {
  onMessage?: (msg: any) => void;
  onOpen?: () => void;
  onClose?: () => void;
  enabled?: boolean;
  reconnectDelay?: number;
}

export function useWebSocket({
  onMessage,
  onOpen,
  onClose,
  enabled = true,
  reconnectDelay = 2000,
}: UseWebSocketOptions = {}) {
  const [state, setState] = useState<WsState>('closed');
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handlersRef = useRef<UseWebSocketOptions>({ onMessage, onOpen, onClose });
  handlersRef.current = { onMessage, onOpen, onClose };
  const user = useAuth((s) => s.user);

  const connect = useCallback(() => {
    if (!user || !enabled) return;
    if (wsRef.current && wsRef.current.readyState !== WebSocket.CLOSED) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/api/ws`;
    const ws = new WebSocket(url);
    wsRef.current = ws;
    setState('connecting');
    ws.addEventListener('open', () => {
      setState('open');
      handlersRef.current.onOpen?.();
      pingRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        }
      }, 30000);
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        handlersRef.current.onMessage?.(msg);
      } catch { /* ignore */ }
    });
    ws.addEventListener('close', () => {
      setState('closed');
      handlersRef.current.onClose?.();
      if (pingRef.current) clearInterval(pingRef.current);
      pingRef.current = null;
      if (enabled && user) {
        reconnectRef.current = setTimeout(connect, reconnectDelay);
      }
    });
    ws.addEventListener('error', () => {
      ws.close();
    });
  }, [user, enabled, reconnectDelay]);

  useEffect(() => {
    if (user && enabled) {
      connect();
    }
    return () => {
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      if (pingRef.current) clearInterval(pingRef.current);
      if (wsRef.current) wsRef.current.close();
      wsRef.current = null;
    };
  }, [user, enabled, connect]);

  const send = useCallback((data: unknown) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data));
    }
  }, []);

  return { state, send };
}
