# UrPlug Database Migration Baseline & Neon Cutover Plan

> **Scope note:** No live Cloud SQL schema or data mutations were performed. This document records the verified current state of the PostgreSQL 18.7 database and defines the safe migration-baseline and Neon PostgreSQL cutover procedure to run from an operations host with PostgreSQL client tools.

## 1. Verified Current State (Read-Only Audit)

- **Live dev engine:** PostgreSQL `18.7` (`cloud_sql_development_database`, role `ai_studio_app_user`)
- **Role privileges:** `rolsuper=false`, `rolcreatedb=false`, `rolcreaterole=false`, `rolreplication=false`
- **Schema inventory:**
  - `103` tables
  - `103` primary keys
  - `129` foreign keys
  - `33` unique constraints
  - `317` indexes
  - **`0` `__drizzle_migrations` tracking table**
- **Migration files currently in `drizzle/`:**
  - `0001_phase2_foundation.sql`
  - `0002_admin_control_centre.sql`
  - `0003_identity_campaigns_birthday.sql`
  - `0004_catalogue_and_category_uploads.sql`
  - **Gap:** No `0000_baseline.sql` exists and no `drizzle/meta/_journal.json` directory is present. Runtime startup currently relies on idempotent `schemaSync.ts` DDL sync.
- **High-volume & sensitive historical tables (DO NOT truncate or rewrite):**
  - `background_jobs`: `11,813` rows (including `133` historical `dead_letter` rows: `88` `lifecycle.sweeper`, `43` `wishlist.listing_changed`, `2` `payout.daily_batch`)
  - `immutable_audit_logs`: `3,283` rows
  - `auth_sessions`: `2,605` rows
  - `notifications`: `1,561` rows
  - `ledger_entries`: `262` rows (`198` historical single-sided demo + `64` balanced double-entry demo, `0` live)
  - `ledger_journals`: `60` rows
  - `orders`: `38` rows; `payment_webhook_events`: `36` rows; `listings`: `109` rows

## 2. Environment Constraint

This workspace container does **not** have `pg_dump`, `pg_restore`, `psql`, or `docker`. Full binary backups, isolated restore drills, and `drizzle-kit` schema diffs against Neon must be executed from a controlled operator host or CI runner with PostgreSQL client tools and credentials.

## 3. Baseline Reconciliation Procedure (Run in Isolated Staging First)

1. **Snapshot the current schema & data (from an ops host):**
   ```bash
   pg_dump --format=custom --no-owner --file=urplug_baseline_$(date +%Y%m%d).dump "$SOURCE_DATABASE_URL"
   pg_dump --schema-only --no-owner --file=urplug_schema_$(date +%Y%m%d).sql "$SOURCE_DATABASE_URL"
   ```
2. **Verify restore into a disposable database:**
   ```bash
   pg_restore --clean --if-exists --no-owner --dbname="$DISPOSABLE_DB_URL" urplug_baseline_YYYYMMDD.dump
   ```
   Confirm row counts match across `orders`, `ledger_entries`, `ledger_journals`, `immutable_audit_logs`, `listings`, and `background_jobs`.
3. **Generate Drizzle baseline metadata without mutating live DB:**
   - Run `npx drizzle-kit generate --config=src/db/drizzle.config.ts` against a clean workspace branch to produce `drizzle/meta/` and inspect the generated SQL diff against `urplug_schema_YYYYMMDD.sql`.
   - Confirm `src/db/schema.ts` covers all 103 tables, 129 foreign keys, and 33 unique constraints.
   - Reconcile historical manual migrations `0001`–`0004` so Drizzle migration journal reflects the exact baseline state (`__drizzle_migrations` seeded only after verifying schema equivalence).
4. **Keep `drizzle-kit` as a dev/CI tool:** `drizzle-kit` is now in `devDependencies`; production runtime containers use `npm ci --omit=dev` and never run schema pushes automatically.

## 4. Neon PostgreSQL Cutover Checklist

1. **Provision Neon project:** Create a dedicated production project (and staging branch) with PITR enabled and TLS enforced (`sslmode=require`). Note: `src/db/index.ts` auto-enables `{ rejectUnauthorized: true }` for `neon.tech` and `sslmode=require` URLs.
2. **Import & verify schema + approved seed/data:**
   - Test cutover first on a Neon staging branch using the disposable backup restore.
   - Confirm `getEnvironmentReadinessSummary().databaseConfigured` reports `true` with `DATABASE_URL` (no `SQL_HOST` needed).
   - Verify `GET /api/health/ready` returns `{"ready":true,"database":"connected"}`.
3. **Rehearsal checks before production DNS/env switch:**
   - Double-entry reconciliation query (`SELECT journal_id, SUM(CASE WHEN entry_type='debit' THEN amount_naira ELSE -amount_naira END) AS net FROM ledger_entries WHERE journal_id IS NOT NULL GROUP BY journal_id HAVING SUM(...) <> 0`) returns 0 rows.
   - Verify demo rows remain isolated (`is_demo = true`) or excluded from live launch database per owner policy.
   - Confirm `ALLOW_DEMO_MODE=false` in production.
4. **Switch traffic with rollback window:**
   - Put app in brief maintenance window (pause new writes), take final source `pg_dump`, restore/sync delta to Neon, switch `DATABASE_URL`, restart backend container, verify `/api/health/ready` and critical flows.
   - **Rollback:** Revert `DATABASE_URL` to the previous PostgreSQL instance and restart; preserve Neon branch snapshots for post-incident inspection.

## 5. Related Documentation
- `docs/DATABASE_OPERATIONS_AND_RECOVERY.md`
- `docs/STAGING_ACTIVATION_AND_KEY_ROTATION.md`
- `PRODUCTION_DEPLOY.md`
