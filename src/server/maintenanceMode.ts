import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const MAINTENANCE_BYPASS_COOKIE = 'urplug_maint_bypass';
const BYPASS_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const ALLOWED_STATIC_PATHS = new Set([
  '/coming-soon.html',
  '/assets/urplug-logo.png',
  '/assets/urplug-icon.png',
  '/assets/urplug-icon-192.png',
  '/favicon.ico',
]);

const ALWAYS_ALLOWED_API_PATHS = new Set([
  '/api/health',
  '/api/health/ready',
  '/api/payments/webhook',
  '/api/webhooks/identity',
  '/api/maintenance/status',
  '/api/maintenance/bypass',
  '/api/maintenance/logout',
]);

const PUBLIC_MARKETPLACE_API_PREFIXES = [
  '/api/state',
  '/api/vendors/search',
  '/api/catalogue',
  '/api/resources',
  '/api/preorder/fee-policy',
  '/api/payments/banks',
  '/api/legal/documents',
  '/api/explainer-media',
];

export function isMaintenanceModeEnabled(): boolean {
  const raw = String(process.env.MAINTENANCE_MODE || '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

export function getMaintenanceBypassSecret(): string | null {
  const raw = String(process.env.MAINTENANCE_BYPASS_SECRET || '').trim();
  return raw.length >= 24 ? raw : null;
}

export function createMaintenanceBypassToken(
  secret: string,
  nowMs = Date.now(),
  ttlMs = BYPASS_TTL_MS
): string {
  const exp = Math.floor((nowMs + ttlMs) / 1000);
  const payload = String(exp);
  const sig = crypto.createHmac('sha256', secret).update(`urplug-maint:${payload}`).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyMaintenanceBypassToken(
  token: string | undefined | null,
  secret: string | null,
  nowMs = Date.now()
): boolean {
  if (!token || !secret) return false;
  const parts = String(token).trim().split('.');
  if (parts.length !== 2) return false;
  const [payload, providedSig] = parts;
  if (!/^\d+$/.test(payload) || !/^[a-f0-9]{64}$/i.test(providedSig)) return false;

  const expMs = Number(payload) * 1000;
  if (!Number.isFinite(expMs) || expMs <= nowMs) return false;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`urplug-maint:${payload}`)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(
      Buffer.from(providedSig, 'hex'),
      Buffer.from(expectedSig, 'hex')
    );
  } catch {
    return false;
  }
}

export function verifyBypassSecretInput(candidate: unknown, secret: string | null): boolean {
  if (!secret || typeof candidate !== 'string') return false;
  const a = Buffer.from(candidate.trim(), 'utf8');
  const b = Buffer.from(secret, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

export function isAlwaysAllowedPath(pathname: string): boolean {
  return ALLOWED_STATIC_PATHS.has(pathname) || ALWAYS_ALLOWED_API_PATHS.has(pathname);
}

export function isPublicMarketplaceApiPath(pathname: string): boolean {
  return PUBLIC_MARKETPLACE_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function hasMaintenanceAuthBypass(req: Pick<Request, 'headers'>): boolean {
  const secret = getMaintenanceBypassSecret();
  const bypassCookie = parseCookie(req.headers.cookie, MAINTENANCE_BYPASS_COOKIE);
  return verifyMaintenanceBypassToken(bypassCookie, secret);
}

export function setMaintenanceRobotsHeaders(res: Response): void {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Retry-After', '86400');
}

export function createMaintenanceMiddleware(comingSoonHtmlPath: string, readHtml: (p: string) => string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isMaintenanceModeEnabled()) {
      next();
      return;
    }

    const pathname = req.path || '/';

    // Always emit noindex headers on public maintenance traffic
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');

    // Keep Coming Soon static assets, health checks, webhooks, and maintenance endpoints open
    if (isAlwaysAllowedPath(pathname)) {
      next();
      return;
    }

    // Never expose unfinished robots/sitemap entries while under maintenance
    if (pathname === '/robots.txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.send('User-agent: *\nDisallow: /\n');
      return;
    }
    if (pathname === '/sitemap.xml') {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n');
      return;
    }

    // Authorized session cookie, bearer token, or signed maintenance bypass cookie may proceed
    if (hasMaintenanceAuthBypass(req)) {
      next();
      return;
    }

    // Keep /api/auth/* open so authorized developers/staff/vendors can authenticate
    if (pathname.startsWith('/api/auth/')) {
      next();
      return;
    }

    // Restrict unauthenticated public marketplace discovery APIs (leave protected routes to their own auth middleware)
    if (pathname.startsWith('/api/')) {
      if (isPublicMarketplaceApiPath(pathname)) {
        setMaintenanceRobotsHeaders(res);
        res.status(503).json({
          ok: false,
          maintenance: true,
          error: 'UrPlug is currently under construction. Public marketplace access is temporarily disabled.',
        });
        return;
      }
      next();
      return;
    }

    // All frontend HTML routes (/, /products, /product/:slug, /vendors, /cart, /checkout, /admin, /resources, etc.)
    setMaintenanceRobotsHeaders(res);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(503).send(readHtml(comingSoonHtmlPath));
  };
}
