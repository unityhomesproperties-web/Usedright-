import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/index.ts';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitBucket>();

// Periodically prune expired in-memory fallback buckets to keep memory bounded
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of store.entries()) {
    if (now > v.resetAt) {
      store.delete(k);
    }
  }
}, 5 * 60_000).unref();

export function extractClientIp(req: Request): string {
  // Express computes req.ip safely using the configured `trust proxy` hop count,
  // avoiding trivial spoofing via client-supplied X-Forwarded-For headers.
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

/**
 * Concurrency-safe, multi-instance PostgreSQL rate limiter.
 * Uses an atomic INSERT ... ON CONFLICT DO UPDATE on `rate_limit_buckets`.
 */
export async function checkPgRateLimit(
  key: string,
  maxRequests = 45,
  windowMs = 60_000
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number; backend: 'postgres' | 'memory_fallback' }> {
  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
  try {
    const res = await pool.query<{ count: number; reset_at: Date }>(
      `
        INSERT INTO rate_limit_buckets (key, count, reset_at, updated_at)
        VALUES ($1, 1, NOW() + ($2 || ' seconds')::interval, NOW())
        ON CONFLICT (key) DO UPDATE SET
          count = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN 1
            ELSE rate_limit_buckets.count + 1
          END,
          reset_at = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN NOW() + ($2 || ' seconds')::interval
            ELSE rate_limit_buckets.reset_at
          END,
          updated_at = NOW()
        RETURNING count, reset_at
      `,
      [key, String(windowSec)]
    );
    const row = res.rows[0];
    const count = Number(row?.count || 1);
    const resetAtMs = row?.reset_at ? new Date(row.reset_at).getTime() : Date.now() + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - Date.now()) / 1000));
    const allowed = count <= maxRequests;
    return {
      allowed,
      remaining: Math.max(0, maxRequests - count),
      retryAfterSeconds,
      backend: 'postgres',
    };
  } catch (err) {
    console.warn('[RateLimit] PostgreSQL limiter unavailable, falling back to process memory:', (err as Error)?.message);
    const fallback = checkSlidingRateLimit(key, maxRequests, windowMs);
    return { ...fallback, backend: 'memory_fallback' };
  }
}

export async function pruneExpiredPgRateLimits(): Promise<number> {
  try {
    const res = await pool.query(`DELETE FROM rate_limit_buckets WHERE reset_at < NOW()`);
    return res.rowCount || 0;
  } catch {
    return 0;
  }
}

export function rateLimitMiddleware(options: {
  keyPrefix: string;
  maxRequests: number;
  windowMs: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const keyPart = options.keyFn ? options.keyFn(req) : extractClientIp(req);
    const key = `${options.keyPrefix}:${keyPart}`;
    const result = await checkPgRateLimit(key, options.maxRequests, options.windowMs);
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

export const pgRateLimitMiddleware = rateLimitMiddleware;

