import { useEffect, useRef } from 'react';

export type RealtimeEventType =
  | 'connected'
  | 'notification.created'
  | 'order.updated'
  | 'listing.updated'
  | 'campaign.updated'
  | 'verification.updated'
  | 'message.created';

export interface RealtimeEventMessage {
  type: RealtimeEventType | string;
  eventType?: string;
  payload?: Record<string, unknown>;
  timestamp?: string;
}

export function useRealtimeEvents(
  token: string | null | undefined,
  onEvent: (event: RealtimeEventMessage) => void
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!token || typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      return;
    }

    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        attempt = 0;
      };

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data || '{}')) as RealtimeEventMessage;
          const rawType = parsed?.type || parsed?.eventType;
          if (rawType) {
            const normalizedType = rawType === 'connection.ready' ? 'connected' : rawType;
            onEventRef.current({ ...parsed, type: normalizedType });
          }
        } catch {
          // ignore malformed messages
        }
      };

      socket.onclose = () => {
        if (!closed) {
          scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // onclose handles backoff reconnect
      };
    };

    const scheduleReconnect = () => {
      if (closed) return;
      const delayMs = Math.min(20_000, 1000 * Math.pow(2, Math.min(attempt, 4)));
      attempt += 1;
      retryTimer = setTimeout(connect, delayMs);
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        try {
          socket.close();
        } catch {
          // ignore close errors
        }
      }
    };
  }, [token]);
}
