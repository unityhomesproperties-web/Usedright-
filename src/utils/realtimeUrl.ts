export interface BrowserLocationLike {
  protocol: string;
  host: string;
}

/**
 * Resolves the WebSocket URL for real-time marketplace updates.
 * - Uses VITE_WS_URL when configured (e.g. `wss://api.urplug.app/ws` on Vercel -> Render).
 * - Falls back to same-host `/ws` when unset (local dev & AI Studio preview).
 * - Only appends single-use `wst_*` tickets; never appends raw session/auth tokens.
 */
export function resolveRealtimeWsUrl(
  configuredWsUrl: string | undefined | null,
  location: BrowserLocationLike,
  ticket?: string | null
): string {
  const defaultProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let baseUrl = `${defaultProtocol}//${location.host}/ws`;

  const raw = String(configuredWsUrl || '').trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:') {
        parsed.protocol = 'wss:';
      } else if (parsed.protocol === 'http:') {
        parsed.protocol = 'ws:';
      }
      if (parsed.protocol === 'wss:' || parsed.protocol === 'ws:') {
        parsed.search = '';
        parsed.hash = '';
        const cleanPath =
          parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '/ws';
        parsed.pathname = cleanPath;
        baseUrl = parsed.toString();
      }
    } catch {
      // Malformed VITE_WS_URL safely falls back to same-host /ws
    }
  }

  const safeTicket = typeof ticket === 'string' ? ticket.trim() : '';
  if (safeTicket && safeTicket.startsWith('wst_')) {
    const url = new URL(baseUrl);
    url.searchParams.set('ticket', safeTicket);
    return url.toString();
  }

  return baseUrl;
}
