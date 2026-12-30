import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = (): boolean =>
  Boolean(
    process.env.DATABASE_URL ||
      (process.env.SQL_HOST &&
        process.env.SQL_USER &&
        process.env.SQL_PASSWORD &&
        process.env.SQL_DB_NAME)
  );

export const createPool = () => {
  if (!global._postgresPool) {
    const dbUrl = String(process.env.DATABASE_URL || '');
    const requiresSsl =
      process.env.PGSSLMODE === 'disable'
        ? false
        : /neon\.tech/i.test(dbUrl) || /sslmode=require/i.test(dbUrl)
        ? { rejectUnauthorized: true }
        : process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: false }
        : false;
    global._postgresPool = process.env.DATABASE_URL && !process.env.SQL_HOST
      ? new Pool({
          connectionString: process.env.DATABASE_URL,
          ssl: requiresSsl,
          max: 10,
          idleTimeoutMillis: 20000,
          connectionTimeoutMillis: 30000,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
        })
      : new Pool({
          host: process.env.SQL_HOST,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          max: 10,
          idleTimeoutMillis: 20000,
          connectionTimeoutMillis: 30000,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
        });

    global._postgresPool.on('error', (err) => {
      console.warn('Idle SQL pool client recycled after connection notice:', err?.message || err);
    });
  }
  return global._postgresPool;
};

export function isTransientDbError(err: unknown): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = err;
  while (cur && typeof cur === 'object' && !seen.has(cur)) {
    seen.add(cur);
    const rec = cur as { message?: unknown; code?: unknown; cause?: unknown };
    const msg = String(rec.message || '').toLowerCase();
    const code = String(rec.code || '').toUpperCase();
    if (
      msg.includes('connection terminated unexpectedly') ||
      msg.includes('connection terminated') ||
      msg.includes('terminating connection due to administrator command') ||
      msg.includes('server closed the connection unexpectedly') ||
      msg.includes('connection reset') ||
      msg.includes('socket hang up') ||
      msg.includes('the database system is starting up') ||
      code === 'ECONNRESET' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNREFUSED' ||
      code === 'EPIPE' ||
      code === '57P01' ||
      code === '57P02' ||
      code === '57P03' ||
      code === '08006' ||
      code === '08003' ||
      code === '08001'
    ) {
      return true;
    }
    cur = rec.cause;
  }
  return false;
}

export async function withDbRetry<T>(
  fn: () => Promise<T>,
  options?: { attempts?: number; baseDelayMs?: number }
): Promise<T> {
  const maxAttempts = Math.max(1, options?.attempts ?? 4);
  const baseDelayMs = Math.max(50, options?.baseDelayMs ?? 300);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientDbError(err)) {
        throw err;
      }
      const delayMs = baseDelayMs * attempt + Math.floor(Math.random() * 120);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

const pool = createPool();
export { pool };
export const db = drizzle(pool, { schema });
