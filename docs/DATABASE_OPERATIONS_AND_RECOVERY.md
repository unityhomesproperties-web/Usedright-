# UsedRight Database Operations, Migrations, Environment Separation & Recovery

## 1. Architecture & Connection Governance
- **Database Engine**: Cloud SQL for PostgreSQL (`europe-west3`) managed with Drizzle ORM (`src/db/schema.ts`, `src/db/drizzle.config.ts`).
- **Connection Pooling**: Managed singleton PostgreSQL pool (`src/db/index.ts`, `max: 10`, `connectionTimeoutMillis: 15000`).
- **Transaction Helper**: Use `withDbTransaction()` in `src/server/dbTransaction.ts` for multi-table financial, inventory, delivery subsidy, and audit writes. Serialization/deadlock conflicts (`40001`, `40P01`) automatically retry with jitter up to 3 attempts.

## 2. Schema & Migration Workflow
1. Update `src/db/schema.ts` with normalized tables, foreign key constraints, unique constraints, and performance indexes.
2. Record forward SQL migration notes in `drizzle/` (e.g. `drizzle/0001_phase2_foundation.sql`) or generate Drizzle migration artifacts with `npx drizzle-kit generate`.
3. Apply schema updates safely via Cloud SQL `UpdateSchema` and verify against `information_schema.columns` and `information_schema.tables`.
4. Never use destructive `DROP TABLE` / `TRUNCATE` in production migrations. Non-nullable columns on populated tables must always be added with `DEFAULT` values or a multi-step backfill.

## 3. Environment Separation (`development` | `staging` | `production`)
- Resolved by `src/server/environment.ts` from `APP_ENV` (fallback `NODE_ENV`).
- Transactional tables (`users`, `vendors`, `listings`, `parent_orders`, `orders`, `payment_sessions`, `payment_holds`, `delivery_subsidies`, `ledger_entries`, `background_jobs`, `immutable_audit_logs`) store `environment` and `is_demo` markers.
- **Production Safety Gates**:
  - `POST /api/state/reset` requires **both** `Platform Owner / Super Admin` authentication **and** `isDemoModeAllowed()` (`false` in production unless explicitly overridden for staging).
  - Demo-mode payment transactions are blocked from running as production settlements when `APP_ENV=production` and `ALLOW_DEMO_MODE !== 'true'`.

## 4. Backup & Point-in-Time Recovery (PITR) Procedure
- **Automated Daily Backups**: Cloud SQL instance automated daily snapshots enabled with transaction log retention (PITR enabled in `europe-west3`).
- **Pre-Migration Checklist**:
  1. Verify a recent on-demand Cloud SQL backup snapshot exists before applying any breaking schema change.
  2. Export a logical snapshot using `pg_dump --format=custom --no-owner --dbname="$SQL_DB_NAME" > usedright_pre_deploy.dump` during maintenance windows.
  3. Test restoration into a staging Cloud SQL clone (`gcloud sql instances clone`) before executing irreversible data backfills.
- **Recovery / Rollback Steps**:
  1. Freeze write traffic or scale backend workers down.
  2. For point-in-time recovery, clone the Cloud SQL instance to the pre-incident timestamp (`gcloud sql instances clone --point-in-time`).
  3. Re-point `SQL_HOST` secret to verified clone or restore from `.dump` with `pg_restore --clean --if-exists`.
  4. Verify `GET /api/admin/system/readiness` and `background_jobs` dead-letter queue status before restoring traffic.

## 5. Background Job Queue (`background_jobs`) Operations
- PostgreSQL-backed durable queue using `SELECT ... FOR UPDATE SKIP LOCKED` with worker lock TTL (`lock_expires_at`), idempotency key deduplication, exponential backoff retries (`attempts < max_attempts`), and `dead_letter` isolation.
- Designed behind the swappable `JobQueueDriver` interface in `src/server/jobQueue.ts` so Redis/BullMQ can be attached in future without rewriting domain handlers.
- Staff monitoring endpoints:
  - `GET /api/admin/jobs` — view pending, processing, completed, failed, and dead-letter jobs + queue metrics.
  - `POST /api/admin/jobs/run` — trigger a manual worker tick.
  - `POST /api/admin/jobs/:id/retry` — reset a failed/dead-letter job to `pending`.
