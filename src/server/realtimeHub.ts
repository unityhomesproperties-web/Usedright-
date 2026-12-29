import crypto from 'node:crypto';
import type http from 'node:http';
import type { IncomingMessage } from 'node:http';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from '../db/index.ts';
import { wsAuthTickets } from '../db/schema.ts';
import {
  getStaffProfileByUid,
  getUserByUid,
  resolveSessionByToken,
  toUserRecordDto,
} from '../db/users.ts';
import { isDemoAccountEmail, isDemoModeAllowed } from './environment.ts';
import { loadVendorScopeRecords, resolveUserVendorScope } from './repository.ts';

export type RealtimeEventType =
  | 'connection.ready'
  | 'notification.created'
  | 'order.updated'
  | 'listing.updated'
  | 'campaign.updated'
  | 'verification.updated'
  | 'delivery_profile.updated'
  | 'vendor_availability.updated'
  | 'customer_location.updated'
  | 'message.created';

export interface RealtimeBroadcastPayload {
  eventType: RealtimeEventType;
  recipientUids?: string[];
  vendorIds?: string[];
  adminStaff?: boolean;
  broadcastAll?: boolean;
  isDemo?: boolean;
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

function parseCookieValue(cookieHeader: string | undefined, cookieName: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === cookieName) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return part.slice(eqIdx + 1).trim();
      }
    }
  }
  return null;
}

type WsAuthCandidate =
  | { kind: 'session'; token: string }
  | { kind: 'ticket'; ticket: string }
  | { kind: 'forbidden_query_token' }
  | { kind: 'none' };

function extractWsAuthCandidate(req: IncomingMessage): WsAuthCandidate {
  const cookieToken = parseCookieValue(req.headers.cookie, 'urplug_sid');
  let qTicket: string | null = null;
  let hasLegacyQueryToken = false;
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    qTicket = parsed.searchParams.get('ticket')?.trim() || null;
    if (parsed.searchParams.has('token')) {
      hasLegacyQueryToken = true;
    }
  } catch {
    // ignore malformed URL
  }
  if (qTicket && qTicket.startsWith('wst_')) {
    return { kind: 'ticket', ticket: qTicket };
  }
  if (cookieToken && cookieToken.startsWith('ur_')) {
    return { kind: 'session', token: cookieToken };
  }
  const authHeader = req.headers.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith('ur_')) {
      return { kind: 'session', token };
    }
  }
  if (hasLegacyQueryToken) {
    return { kind: 'forbidden_query_token' };
  }
  return { kind: 'none' };
}

async function consumeWsAuthTicket(rawTicket: string) {
  const ticketHash = crypto.createHash('sha256').update(rawTicket).digest('hex');
  const now = new Date();
  const claimedRows = await db
    .update(wsAuthTickets)
    .set({ consumedAt: now })
    .where(
      and(
        eq(wsAuthTickets.ticketHash, ticketHash),
        isNull(wsAuthTickets.consumedAt),
        gt(wsAuthTickets.expiresAt, now)
      )
    )
    .returning();
  const claimed = claimedRows[0];
  if (!claimed) return null;

  const userRow = await getUserByUid(claimed.userUid);
  if (
    !userRow ||
    userRow.isSuspended ||
    userRow.restrictionStatus === 'suspended' ||
    userRow.sessionVersion !== claimed.sessionVersion
  ) {
    return null;
  }
  const staffProfile = await getStaffProfileByUid(userRow.uid);
  return {
    user: toUserRecordDto(userRow),
    staffProfile,
  };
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

    // Validate Origin header on browser-initiated upgrades to prevent cross-site WebSocket hijacking
    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader.trim()) {
      let originAllowed = false;
      try {
        const originUrl = new URL(originHeader);
        const reqHost = String(req.headers.host || '').toLowerCase();
        const originHost = originUrl.host.toLowerCase();
        const configuredOrigins = String(process.env.ALLOWED_WS_ORIGINS || process.env.APP_URL || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (originHost && reqHost && originHost === reqHost) {
          originAllowed = true;
        } else if (
          isDemoModeAllowed() &&
          (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1')
        ) {
          originAllowed = true;
        } else if (
          configuredOrigins.some((allowed) => {
            try {
              return new URL(allowed).origin === originUrl.origin;
            } catch {
              return allowed.replace(/\/+$/, '') === originUrl.origin;
            }
          })
        ) {
          originAllowed = true;
        }
      } catch {
        originAllowed = false;
      }
      if (!originAllowed) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    try {
      const candidate = extractWsAuthCandidate(req);
      if (candidate.kind === 'none' || candidate.kind === 'forbidden_query_token') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const resolved =
        candidate.kind === 'ticket'
          ? await consumeWsAuthTicket(candidate.ticket)
          : await resolveSessionByToken(candidate.token);

      if (!resolved || resolved.user.isSuspended || resolved.user.restrictionStatus === 'suspended') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const vendorDirectory = await loadVendorScopeRecords();
      const vendorId = resolveUserVendorScope(resolved.user, { vendors: vendorDirectory as any });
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

export async function closeRealtimeWebSocketServer(): Promise<void> {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  for (const client of clients) {
    try {
      client.ws.terminate();
    } catch {
      // ignore
    }
  }
  clients.clear();
  if (wssInstance) {
    await new Promise<void>((resolve) => {
      try {
        wssInstance?.close(() => resolve());
      } catch {
        resolve();
      }
    });
    wssInstance = null;
    attachedServer = null;
  }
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

    // Enforce demo vs non-demo isolation whenever caller flags the event scope
    if (typeof event.isDemo === 'boolean' && !client.isAdminStaff && client.isDemo !== event.isDemo) {
      continue;
    }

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
