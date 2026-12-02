import crypto from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import { backgroundJobs } from '../db/schema.ts';
import { resolveAppEnvironment } from './environment.ts';

export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'dead_letter';

export interface BackgroundJobRecord {
  id: string;
  queueName: string;
  jobType: string;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lockedAt: string | null;
  lockedBy: string | null;
  lockExpiresAt: string | null;
  runAt: string;
  lastError: string | null;
  result: Record<string, unknown> | null;
  completedAt: string | null;
  environment: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnqueueJobInput {
  queueName?: string;
  jobType: string;
  idempotencyKey?: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
  delaySeconds?: number;
}

export interface EnqueueJobResult {
  job: BackgroundJobRecord;
  duplicate: boolean;
}

export interface JobQueueMetrics {
  driver: 'postgres' | 'redis';
  pending: number;
  processing: number;
  completed: number;
  failed: number;
  deadLetter: number;
  oldestPendingAt: string | null;
}

/**
 * Queue driver abstraction allowing seamless replacement of PostgreSQL
 * with Redis/BullMQ in future phases without changing business logic.
 */
export interface JobQueueDriver {
  readonly driverName: 'postgres' | 'redis';
  enqueue(input: EnqueueJobInput): Promise<EnqueueJobResult>;
  claimBatch(params: {
    queueName?: string;
    workerId: string;
    limit?: number;
    lockTtlSeconds?: number;
  }): Promise<BackgroundJobRecord[]>;
  complete(jobId: string, result?: Record<string, unknown>): Promise<void>;
  fail(jobId: string, errorMessage: string): Promise<{ status: JobStatus; nextRunAt?: string }>;
  retry(jobId: string): Promise<BackgroundJobRecord | null>;
  getMetrics(): Promise<JobQueueMetrics>;
  listJobs(params?: {
    status?: JobStatus;
    queueName?: string;
    limit?: number;
  }): Promise<BackgroundJobRecord[]>;
}

function mapDrizzleRow(row: typeof backgroundJobs.$inferSelect): BackgroundJobRecord {
  return {
    id: row.id,
    queueName: row.queueName,
    jobType: row.jobType,
    idempotencyKey: row.idempotencyKey ?? null,
    payload: row.payload || {},
    status: row.status as JobStatus,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    lockedAt: row.lockedAt ? row.lockedAt.toISOString() : null,
    lockedBy: row.lockedBy ?? null,
    lockExpiresAt: row.lockExpiresAt ? row.lockExpiresAt.toISOString() : null,
    runAt: row.runAt.toISOString(),
    lastError: row.lastError ?? null,
    result: row.result ?? null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    environment: row.environment,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRawPgRow(row: Record<string, any>): BackgroundJobRecord {
  const toIso = (val: unknown): string | null => {
    if (!val) return null;
    if (val instanceof Date) return val.toISOString();
    return new Date(String(val)).toISOString();
  };
  return {
    id: String(row.id),
    queueName: String(row.queue_name),
    jobType: String(row.job_type),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    payload: (row.payload as Record<string, unknown>) || {},
    status: String(row.status) as JobStatus,
    attempts: Number(row.attempts ?? 0),
    maxAttempts: Number(row.max_attempts ?? 5),
    lockedAt: toIso(row.locked_at),
    lockedBy: row.locked_by ? String(row.locked_by) : null,
    lockExpiresAt: toIso(row.lock_expires_at),
    runAt: toIso(row.run_at) || new Date().toISOString(),
    lastError: row.last_error ? String(row.last_error) : null,
    result: (row.result as Record<string, unknown> | null) ?? null,
    completedAt: toIso(row.completed_at),
    environment: String(row.environment || 'development'),
    createdAt: toIso(row.created_at) || new Date().toISOString(),
    updatedAt: toIso(row.updated_at) || new Date().toISOString(),
  };
}

export class PostgresJobQueueDriver implements JobQueueDriver {
  readonly driverName = 'postgres' as const;

  async enqueue(input: EnqueueJobInput): Promise<EnqueueJobResult> {
    const queueName = input.queueName || 'default';
    const maxAttempts = Math.min(20, Math.max(1, input.maxAttempts ?? 5));
    const delayMs = Math.max(0, (input.delaySeconds ?? 0) * 1000);
    const runAt = new Date(Date.now() + delayMs);
    const id = `job-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const environment = resolveAppEnvironment();

    if (input.idempotencyKey) {
      const inserted = await db
        .insert(backgroundJobs)
        .values({
          id,
          queueName,
          jobType: input.jobType,
          idempotencyKey: input.idempotencyKey,
          payload: input.payload || {},
          status: 'pending',
          attempts: 0,
          maxAttempts,
          runAt,
          environment,
        })
        .onConflictDoNothing({ target: backgroundJobs.idempotencyKey })
        .returning();

      if (inserted[0]) {
        return { job: mapDrizzleRow(inserted[0]), duplicate: false };
      }

      const existing = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.idempotencyKey, input.idempotencyKey))
        .limit(1);

      if (existing[0]) {
        return { job: mapDrizzleRow(existing[0]), duplicate: true };
      }
    }

    const [created] = await db
      .insert(backgroundJobs)
      .values({
        id,
        queueName,
        jobType: input.jobType,
        idempotencyKey: input.idempotencyKey ?? null,
        payload: input.payload || {},
        status: 'pending',
        attempts: 0,
        maxAttempts,
        runAt,
        environment,
      })
      .returning();

    return { job: mapDrizzleRow(created), duplicate: false };
  }

  async claimBatch(params: {
    queueName?: string;
    workerId: string;
    limit?: number;
    lockTtlSeconds?: number;
  }): Promise<BackgroundJobRecord[]> {
    const queueName = params.queueName || 'default';
    const limit = Math.min(50, Math.max(1, params.limit ?? 10));
    const lockTtlSeconds = Math.min(3600, Math.max(10, params.lockTtlSeconds ?? 120));

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const selectSql = `
        SELECT *
        FROM background_jobs
        WHERE queue_name = $1
          AND (
            (status = 'pending' AND run_at <= NOW())
            OR (status = 'processing' AND lock_expires_at IS NOT NULL AND lock_expires_at < NOW())
          )
        ORDER BY run_at ASC, created_at ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      `;
      const selected = await client.query(selectSql, [queueName, limit]);
      if (selected.rows.length === 0) {
        await client.query('COMMIT');
        return [];
      }

      const ids = selected.rows.map((r) => String(r.id));
      const updateSql = `
        UPDATE background_jobs
        SET status = 'processing',
            locked_at = NOW(),
            locked_by = $1,
            lock_expires_at = NOW() + ($2 || ' seconds')::interval,
            attempts = attempts + 1,
            updated_at = NOW()
        WHERE id = ANY($3::text[])
        RETURNING *
      `;
      const updated = await client.query(updateSql, [params.workerId, String(lockTtlSeconds), ids]);
      await client.query('COMMIT');
      return updated.rows.map(mapRawPgRow);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async complete(jobId: string, result?: Record<string, unknown>): Promise<void> {
    await db
      .update(backgroundJobs)
      .set({
        status: 'completed',
        result: result ?? null,
        lastError: null,
        lockedAt: null,
        lockedBy: null,
        lockExpiresAt: null,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.id, jobId));
  }

  async fail(jobId: string, errorMessage: string): Promise<{ status: JobStatus; nextRunAt?: string }> {
    const rows = await db
      .select()
      .from(backgroundJobs)
      .where(eq(backgroundJobs.id, jobId))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      return { status: 'failed' };
    }

    const attempts = existing.attempts;
    const maxAttempts = existing.maxAttempts;
    const exhausted = attempts >= maxAttempts;

    if (exhausted) {
      await db
        .update(backgroundJobs)
        .set({
          status: 'dead_letter',
          lastError: errorMessage.slice(0, 2000),
          lockedAt: null,
          lockedBy: null,
          lockExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(backgroundJobs.id, jobId));
      return { status: 'dead_letter' };
    }

    const backoffSeconds = Math.min(3600, Math.pow(2, Math.max(0, attempts - 1)) * 15);
    const nextRunAt = new Date(Date.now() + backoffSeconds * 1000);
    await db
      .update(backgroundJobs)
      .set({
        status: 'pending',
        lastError: errorMessage.slice(0, 2000),
        runAt: nextRunAt,
        lockedAt: null,
        lockedBy: null,
        lockExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.id, jobId));

    return { status: 'pending', nextRunAt: nextRunAt.toISOString() };
  }

  async retry(jobId: string): Promise<BackgroundJobRecord | null> {
    const [updated] = await db
      .update(backgroundJobs)
      .set({
        status: 'pending',
        attempts: 0,
        runAt: new Date(),
        lastError: null,
        lockedAt: null,
        lockedBy: null,
        lockExpiresAt: null,
        completedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(backgroundJobs.id, jobId))
      .returning();

    return updated ? mapDrizzleRow(updated) : null;
  }

  async getMetrics(): Promise<JobQueueMetrics> {
    const res = await db.execute(sql`
      SELECT status, COUNT(*)::int AS total, MIN(CASE WHEN status = 'pending' THEN run_at ELSE NULL END) AS oldest_pending
      FROM background_jobs
      GROUP BY status
    `);
    const counts: Record<string, number> = {};
    let oldestPendingAt: string | null = null;
    for (const row of res.rows as Array<{ status: string; total: number; oldest_pending?: Date | string | null }>) {
      counts[row.status] = Number(row.total || 0);
      if (row.oldest_pending) {
        oldestPendingAt = new Date(row.oldest_pending).toISOString();
      }
    }
    return {
      driver: this.driverName,
      pending: counts.pending || 0,
      processing: counts.processing || 0,
      completed: counts.completed || 0,
      failed: counts.failed || 0,
      deadLetter: counts.dead_letter || 0,
      oldestPendingAt,
    };
  }

  async listJobs(params?: {
    status?: JobStatus;
    queueName?: string;
    limit?: number;
  }): Promise<BackgroundJobRecord[]> {
    const limit = Math.min(200, Math.max(1, params?.limit ?? 50));
    const rows = params?.status
      ? await db
          .select()
          .from(backgroundJobs)
          .where(eq(backgroundJobs.status, params.status))
          .orderBy(desc(backgroundJobs.createdAt))
          .limit(limit)
      : await db
          .select()
          .from(backgroundJobs)
          .orderBy(desc(backgroundJobs.createdAt))
          .limit(limit);

    return rows
      .filter((r) => !params?.queueName || r.queueName === params.queueName)
      .map(mapDrizzleRow);
  }
}

export type JobHandler = (payload: Record<string, unknown>, job: BackgroundJobRecord) => Promise<Record<string, unknown> | void>;

const registeredHandlers = new Map<string, JobHandler>();

export function registerJobHandler(jobType: string, handler: JobHandler): void {
  registeredHandlers.set(jobType, handler);
}

export const jobQueue: JobQueueDriver = new PostgresJobQueueDriver();

export async function processJobQueueTick(params?: {
  queueName?: string;
  workerId?: string;
  limit?: number;
}): Promise<{
  claimed: number;
  completed: number;
  failed: number;
  deadLettered: number;
}> {
  const workerId = params?.workerId || `worker-${process.pid}`;
  const jobs = await jobQueue.claimBatch({
    queueName: params?.queueName || 'default',
    workerId,
    limit: params?.limit ?? 10,
  });

  let completed = 0;
  let failed = 0;
  let deadLettered = 0;

  for (const job of jobs) {
    const handler = registeredHandlers.get(job.jobType);
    if (!handler) {
      const outcome = await jobQueue.fail(job.id, `No handler registered for jobType "${job.jobType}".`);
      if (outcome.status === 'dead_letter') deadLettered += 1;
      else failed += 1;
      continue;
    }

    try {
      const result = await handler(job.payload, job);
      await jobQueue.complete(job.id, result || { ok: true });
      completed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const outcome = await jobQueue.fail(job.id, msg);
      if (outcome.status === 'dead_letter') deadLettered += 1;
      else failed += 1;
    }
  }

  return {
    claimed: jobs.length,
    completed,
    failed,
    deadLettered,
  };
}
