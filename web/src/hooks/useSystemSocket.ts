import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseSystemSocketOpts<T = unknown> {
  onTick?: (data: T) => void;
  onOpen?: () => void;
  onClose?: () => void;
  /** Set false to skip opening the connection (e.g. before login). */
  enabled?: boolean;
}

const PING_INTERVAL_MS = 15_000;
const MAX_RECONNECTS = 30;
const BASE_RECONNECT_MS = 500;
const MAX_RECONNECT_MS = 15_000;
const CATCH_RECONNECT_MS = 2_000;
const MAX_BACKOFF_EXP = 5;
const STALE_AFTER_MS = PING_INTERVAL_MS * 3;

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null;
}

function safeParse(raw: string): { type?: string; data?: unknown } | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) return null;
    const out: { type?: string; data?: unknown } = {};
    if (typeof parsed.type === 'string') out.type = parsed.type;
    if ('data' in parsed) out.data = parsed.data;
    return out;
  } catch {
    return null;
  }
}

function isDynamicPayload(x: unknown): x is Record<string, unknown> {
  // The SystemDynamic shape has at least a `mem` and `network` field.
  // A loose check is enough to reject totally unrelated frames
  // without re-implementing the full type in JS.
  if (!isObject(x)) return false;
  return 'mem' in x || 'network' in x || 'currentLoad' in x;
}

function buildWsUrl(): string {
  // Honor VITE_API_URL if set so REST and WS share an origin (important
  // for cross-host deployments).
  const envBase = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (envBase) {
    try {
      const u = new URL(envBase);
      const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${u.host}/api/system/ws`;
    } catch {
      // fall through to same-origin
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/system/ws`;
}

function computeBackoff(attempts: number): number {
  // "Full jitter" — random in [0, cap) so a server restart doesn't
  // trigger a thundering herd of reconnects on the same schedule.
  const exp = Math.min(attempts, MAX_BACKOFF_EXP);
  const cap = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** exp);
  return Math.floor(Math.random() * cap);
}

export function useSystemSocket<T = unknown>(opts: UseSystemSocketOpts<T>) {
  const { enabled = true } = opts;
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  // Holds the last received frame timestamp so a half-open socket (where
  // the server stopped talking but TCP hasn't reset) is detected.
  const lastFrameRef = useRef(0);
  // Mount sentinel for `reconnect()` so a call after unmount doesn't
  // bump the ref and try to setState.
  const mountedRef = useRef(true);
  // Version counter; the effect's polling tick observes a change and
  // force-closes the current socket to trigger a fresh backoff'd
  // reconnect.
  const reconnectRequestRef = useRef(0);

  const reconnect = useCallback(() => {
    if (!mountedRef.current) return;
    setError(null);
    reconnectRequestRef.current += 1;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }
    let stopped = false;
    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let staleTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let attempts = 0;
    const seenReconnectRequest = { value: reconnectRequestRef.current };

    const stopTimers = () => {
      if (pingTimer != null) { clearInterval(pingTimer); pingTimer = null; }
      if (staleTimer != null) { clearInterval(staleTimer); staleTimer = null; }
    };

    const startTimers = () => {
      stopTimers();
      pingTimer = window.setInterval(() => {
        if (stopped) return;
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
        }
      }, PING_INTERVAL_MS);
      // Application-layer staleness watchdog: if we haven't seen any
      // frame in STALE_AFTER_MS, treat the socket as half-dead.
      staleTimer = window.setInterval(() => {
        if (stopped) return;
        if (lastFrameRef.current && Date.now() - lastFrameRef.current > STALE_AFTER_MS && ws) {
          try { ws.close(4000, 'stale'); } catch { /* ignore */ }
        }
      }, PING_INTERVAL_MS);
    };

    const open = () => {
      if (stopped) return;
      if (attempts > MAX_RECONNECTS) {
        setError('WS permanently disconnected');
        return;
      }
      try {
        ws = new WebSocket(buildWsUrl());

        ws.onopen = () => {
          if (stopped) { try { ws?.close(); } catch { /* ignore */ } return; }
          setConnected(true);
          setError(null);
          attempts = 0;
          lastFrameRef.current = Date.now();
          startTimers();
          optsRef.current.onOpen?.();
        };
        ws.onmessage = (ev) => {
          if (stopped) return;
          lastFrameRef.current = Date.now();
          const msg = safeParse(typeof ev.data === 'string' ? ev.data : '');
          if (!msg) return;
          if (msg.type === 'tick' && isDynamicPayload(msg.data)) {
            optsRef.current.onTick?.(msg.data as T);
          }
        };
        ws.onerror = () => {
          if (stopped) return;
          setError('WS error');
        };
        ws.onclose = () => {
          if (stopped) return;
          setConnected(false);
          stopTimers();
          optsRef.current.onClose?.();
          attempts += 1;
          reconnectTimer = window.setTimeout(open, computeBackoff(attempts));
        };
      } catch (e) {
        if (stopped) return;
        setError((e as Error).message);
        // On synchronous construction failure (CSP, bad URL), still
        // apply exponential backoff with jitter — same path as onclose.
        attempts += 1;
        reconnectTimer = window.setTimeout(open, computeBackoff(attempts));
      }
    };

    open();

    // External reconnect: if `reconnect()` was called, observe the
    // bumped counter and force a fresh attempt at full backoff.
    const tick = window.setInterval(() => {
      if (stopped) return;
      if (reconnectRequestRef.current !== seenReconnectRequest.value) {
        seenReconnectRequest.value = reconnectRequestRef.current;
        attempts = 0;
        try { ws?.close(); } catch { /* ignore */ }
      }
    }, 250);

    return () => {
      stopped = true;
      stopTimers();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(tick);
      if (ws) {
        ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
        try { ws.close(); } catch { /* ignore */ }
      }
    };
  }, [enabled]);

  return { connected, error, reconnect };
}
