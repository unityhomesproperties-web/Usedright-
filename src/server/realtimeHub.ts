import type http from 'node:http';
import type { IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { resolveSessionByToken } from '../db/users.ts';
import { isDemoAccountEmail, isDemoModeAllowed } from './environment.ts';
import { resolveUserVendorScope } from './repository.ts';

export type RealtimeEventType =
  | 'connection.ready'
  | 'notification.created'
  | 'order.updated'
  | 'listing.updated'
  | 'campaign.updated'
  | 'verification.updated'
  | 'message.created';

export interface RealtimeBroadcastPayload {
  eventType: RealtimeEventType;
  recipientUids?: string[];
  vendorIds?: string[];
  adminStaff?: boolean;
  broadcastAll?: boolean;
  payload: Record<string, unknown>;
}

interface ConnectedClientMeta {
  ws: WebSocket;
  uid: string;
  email: string;
  isDemo: boolean;
  role: string;
  vendorId: string | null;
  isAdminStaff: boolean;
  isAlive: boolean;
}

const clients = new Set<ConnectedClientMeta>();
let attachedServer: http.Server | null = null;
let wssInstance: WebSocketServer | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function extractWsToken(req: IncomingMessage): string | null {
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const qToken = parsed.searchParams.get('token')?.trim();
    if (qToken) return qToken;
  } catch {
    // ignore malformed URL
  }
  const authHeader = req.headers.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function attachRealtimeWebSocketServer(httpServer: http.Server): WebSocketServer {
  if (attachedServer === httpServer && wssInstance) {
    return wssInstance;
  }

  const wss = new WebSocketServer({ noServer: true });
  wssInstance = wss;
  attachedServer = httpServer;

  httpServer.on('upgrade', async (req, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }

    // IMPORTANT: Only claim `/ws`; leave Vite HMR or any other upgrade path untouched.
    if (pathname !== '/ws') {
      return;
    }

    try {
      const token = extractWsToken(req);
      if (!token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const resolved = token.startsWith('ur_') ? await resolveSessionByToken(token) : null;
      if (!resolved || resolved.user.isSuspended || resolved.user.restrictionStatus === 'suspended') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const vendorId = resolveUserVendorScope(resolved.user);
      const isAdminStaff = Boolean(resolved.staffProfile && resolved.staffProfile.isActive);

      wss.handleUpgrade(req, socket, head, (ws) => {
        const meta: ConnectedClientMeta = {
          ws,
          uid: resolved.user.uid,
          email: resolved.user.email,
          isDemo: Boolean(resolved.user.isDemo),
          role: resolved.user.role,
          vendorId,
          isAdminStaff,
          isAlive: true,
        };
        clients.add(meta);

        ws.on('pong', () => {
          meta.isAlive = true;
        });
        ws.on('close', () => {
          clients.delete(meta);
        });
        ws.on('error', () => {
          clients.delete(meta);
        });

        try {
          ws.send(
            JSON.stringify({
              eventType: 'connection.ready',
              payload: {
                uid: meta.uid,
                role: meta.role,
                vendorId: meta.vendorId,
                isAdminStaff: meta.isAdminStaff,
                connectedAt: new Date().toISOString(),
              },
              timestamp: new Date().toISOString(),
            })
          );
        } catch {
          clients.delete(meta);
        }
      });
    } catch {
      try {
        socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
        socket.destroy();
      } catch {
        // ignore socket cleanup errors
      }
    }
  });

  if (!heartbeatTimer) {
    heartbeatTimer = setInterval(() => {
      for (const client of clients) {
        if (!client.isAlive) {
          clients.delete(client);
          try {
            client.ws.terminate();
          } catch {
            // ignore
          }
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          clients.delete(client);
        }
      }
    }, 30_000);
    heartbeatTimer.unref();
  }

  return wss;
}

export function getRealtimeConnectedCount(): number {
  return clients.size;
}

export function emitRealtimeEvent(event: RealtimeBroadcastPayload): number {
  if (clients.size === 0) return 0;

  const uidSet = event.recipientUids ? new Set(event.recipientUids) : null;
  const vendorSet = event.vendorIds ? new Set(event.vendorIds) : null;
  const serialized = JSON.stringify({
    eventType: event.eventType,
    payload: event.payload,
    timestamp: new Date().toISOString(),
  });

  let delivered = 0;
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    let match = Boolean(event.broadcastAll);
    if (!match && uidSet) {
      const isDemoBuyer =
        isDemoModeAllowed() &&
        (client.isDemo || isDemoAccountEmail(client.email)) &&
        client.email === 'customer@usedright.demo';
      if (
        uidSet.has(client.uid) ||
        (isDemoBuyer && uidSet.has('buyer-user-1')) ||
        (uidSet.has('buyer-broadcast') &&
          (client.role === 'buyer' || client.role === 'customer')) ||
        (uidSet.has('vendor-broadcast') && Boolean(client.vendorId)) ||
        (uidSet.has('admin-broadcast') && client.isAdminStaff)
      ) {
        match = true;
      }
    }
    if (!match && vendorSet && client.vendorId && vendorSet.has(client.vendorId)) {
      match = true;
    }
    if (!match && event.adminStaff && client.isAdminStaff) {
      match = true;
    }

    if (match) {
      try {
        client.ws.send(serialized);
        delivered += 1;
      } catch {
        clients.delete(client);
      }
    }
  }
  return delivered;
}
