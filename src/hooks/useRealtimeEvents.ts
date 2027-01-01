import { useEffect, useRef } from 'react';
import { resolveRealtimeWsUrl } from '../utils/realtimeUrl.ts';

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

    const connect = async () => {
      if (closed) return;
      const configuredWsUrl = (import.meta.env?.VITE_WS_URL as string | undefined) || undefined;
      let wsUrl = resolveRealtimeWsUrl(configuredWsUrl, window.location);
      try {
        const headers: Record<string, string> = {};
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const ticketRes = await fetch('/api/auth/ws-ticket', {
          method: 'POST',
          credentials: 'include',
          headers,
        });
        if (ticketRes.ok) {
          const data = (await ticketRes.json()) as { ticket?: string };
          if (data?.ticket && data.ticket.startsWith('wst_')) {
            wsUrl = resolveRealtimeWsUrl(configuredWsUrl, window.location, data.ticket);
          }
        } else if (ticketRes.status === 401 || ticketRes.status === 403) {
          // Do not spin reconnect loop on unauthorized session
          return;
        }
      } catch {
        // Fall back to cookie/base WS URL on transient ticket fetch failure
      }
      if (closed) return;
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
      retryTimer = setTimeout(() => {
        void connect();
      }, delayMs);
    };

    void connect();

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
