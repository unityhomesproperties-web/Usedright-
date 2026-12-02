import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitBucket>();

// Periodically prune expired buckets to keep memory bounded
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of store.entries()) {
    if (now > v.resetAt) {
      store.delete(k);
    }
  }
}, 5 * 60_000).unref();

export function extractClientIp(req: Request): string {
  const forwarded = req.header('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim() || req.ip || 'unknown';
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function hashIpForAudit(req: Request): string {
  const ip = extractClientIp(req);
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

export function checkSlidingRateLimit(
  key: string,
  maxRequests = 45,
  windowMs = 60_000
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || now > entry.resetAt) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }
  if (entry.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.count),
    retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  };
}

export function rateLimitMiddleware(options: {
  keyPrefix: string;
  maxRequests: number;
  windowMs: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const keyPart = options.keyFn ? options.keyFn(req) : extractClientIp(req);
    const key = `${options.keyPrefix}:${keyPart}`;
    const result = checkSlidingRateLimit(key, options.maxRequests, options.windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error:
          options.message ||
          `Too many requests. Please wait ${result.retryAfterSeconds} seconds and try again.`,
      });
      return;
    }
    next();
  };
}
