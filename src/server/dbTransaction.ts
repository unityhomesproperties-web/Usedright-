import { sql } from 'drizzle-orm';
import { db, isTransientDbError } from '../db/index.ts';

export type DbTxClient = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type TxIsolationLevel = 'read committed' | 'repeatable read' | 'serializable';

const ISOLATION_SQL: Record<TxIsolationLevel, string> = {
  'read committed': 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED',
  'repeatable read': 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ',
  serializable: 'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE',
};

function isRetryablePgError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (isTransientDbError(err)) return true;
  const code = (err as { code?: string }).code || (err as { cause?: { code?: string } }).cause?.code;
  // 40001 = serialization_failure, 40P01 = deadlock_detected
  return code === '40001' || code === '40P01';
}

/**
 * Executes a callback inside a PostgreSQL transaction.
 * Retries transient connection drops and serialization/deadlock errors (40001/40P01)
 * only when idempotentOnRetry is not explicitly false (callers must pair this with
 * DB-level idempotency keys / conditional updates or ON CONFLICT guards).
 */
export async function withDbTransaction<T>(
  fn: (tx: DbTxClient) => Promise<T>,
  options?: {
    isolationLevel?: TxIsolationLevel;
    maxRetries?: number;
    idempotentOnRetry?: boolean;
  }
): Promise<T> {
  const maxRetries =
    options?.idempotentOnRetry === false ? 0 : Math.max(0, options?.maxRetries ?? 2);
  const isolation = options?.isolationLevel;

  let attempt = 0;
  while (true) {
    try {
      return await db.transaction(async (tx) => {
        if (isolation) {
          await tx.execute(sql.raw(ISOLATION_SQL[isolation]));
        }
        return await fn(tx);
      });
    } catch (err) {
      attempt += 1;
      if (attempt > maxRetries || !isRetryablePgError(err)) {
        throw err;
      }
      const backoffMs = 25 * attempt + Math.floor(Math.random() * 40);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
}
