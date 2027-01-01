import dotenv from 'dotenv';
import path from 'node:path';
dotenv.config();

import { resolveDatabaseConnectionConfig } from '../src/db/connectionConfig.ts';

/**
 * Safe, repeatable staging schema initializer for a fresh Neon PostgreSQL staging branch.
 *
 * SAFETY GUARDRAILS:
 * - Refuses to run unless APP_ENV=staging AND DB_PROVIDER=neon AND SQL_HOST is unset.
 * - Requires TLS (PGSSLMODE=disable is rejected by resolveDatabaseConnectionConfig).
 * - Refuses to run against a non-empty database that lacks drizzle.__drizzle_migrations
 *   (prevents accidental execution against dev Cloud SQL or unmanaged databases).
 * - Applies the genuine reviewed baseline migration in ./drizzle/baseline (103 tables,
 *   129 FKs, 33 uniques, nin_status/rep_nin_status DEFAULT 'not_started') before
 *   calling ensureAdminControlCentreSchema() as an idempotent parity check.
 * - Never migrates dev demo orders, ledger rows, failed webhooks, dead-letter jobs,
 *   or unscanned attachment rows.
 */
async function main() {
  const appEnv = String(process.env.APP_ENV || '').trim().toLowerCase();
  const dbProvider = String(process.env.DB_PROVIDER || '').trim().toLowerCase();

  if (appEnv !== 'staging') {
    throw new Error(
      `Refusing to run initStagingSchema: APP_ENV must be "staging" (received "${appEnv || 'unset'}").`
    );
  }
  if (dbProvider !== 'neon') {
    throw new Error(
      `Refusing to run initStagingSchema: DB_PROVIDER must be "neon" (received "${dbProvider || 'unset'}").`
    );
  }

  // Will throw immediately on SQL_HOST conflict, missing DATABASE_URL, or PGSSLMODE=disable
  const resolved = resolveDatabaseConnectionConfig(process.env);
  if (resolved.mode !== 'database_url') {
    throw new Error('Staging schema initialization requires explicit DATABASE_URL mode.');
  }
  if (resolved.ssl === false) {
    throw new Error('Staging schema initialization requires TLS (sslmode=require / PGSSLMODE=require).');
  }

  // Lazy-import DB modules only after all env guardrails pass
  const { db, pool } = await import('../src/db/index.ts');
  const { migrate } = await import('drizzle-orm/node-postgres/migrator');
  const { ensureAdminControlCentreSchema } = await import('../src/db/schemaSync.ts');

  try {
    const ping = await pool.query<{ db: string; version: string }>(
      'SELECT current_database() AS db, version() AS version'
    );
    const sslCheck = await pool
      .query<{ ssl: boolean }>('SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()')
      .catch(() => ({ rows: [] as Array<{ ssl: boolean }> }));
    const existingTables = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM pg_tables WHERE schemaname = 'public'"
      )
    ).rows[0].cnt;
    const existingMig = (
      await pool.query<{ reg: string | null }>(
        "SELECT to_regclass('drizzle.__drizzle_migrations') AS reg"
      )
    ).rows[0].reg;

    if (existingTables > 0 && !existingMig) {
      throw new Error(
        `Refusing to initialize non-empty unmanaged database "${ping.rows[0]?.db}" ` +
          `(${existingTables} existing tables, no drizzle.__drizzle_migrations). ` +
          'Point DATABASE_URL at a fresh, empty Neon staging database.'
      );
    }

    console.log(
      `Connected to staging database: ${ping.rows[0]?.db} (existingTables=${existingTables}, tls=${sslCheck.rows[0]?.ssl ?? 'unknown'})`
    );

    const migrationsFolder = path.resolve(process.cwd(), 'drizzle/baseline');
    await migrate(db, { migrationsFolder });

    // Idempotent parity check for any incremental runtime indexes/columns
    await ensureAdminControlCentreSchema();

    const tables = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM pg_tables WHERE schemaname = 'public'"
      )
    ).rows[0].cnt;
    const pks = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'PRIMARY KEY'"
      )
    ).rows[0].cnt;
    const fks = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'FOREIGN KEY'"
      )
    ).rows[0].cnt;
    const uniques = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'UNIQUE'"
      )
    ).rows[0].cnt;
    const indexes = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM pg_indexes WHERE schemaname = 'public'"
      )
    ).rows[0].cnt;
    const sequences = (
      await pool.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM information_schema.sequences WHERE sequence_schema = 'public'"
      )
    ).rows[0].cnt;
    const unvalidated = (
      await pool.query<{ conname: string }>(
        "SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND NOT convalidated"
      )
    ).rows;
    const drizzleMig = (
      await pool.query<{ reg: string | null }>(
        "SELECT to_regclass('drizzle.__drizzle_migrations') AS reg"
      )
    ).rows[0].reg;
    const usersCount = (await pool.query<{ cnt: number }>('SELECT count(*)::int AS cnt FROM users')).rows[0].cnt;
    const ordersCount = (await pool.query<{ cnt: number }>('SELECT count(*)::int AS cnt FROM orders')).rows[0].cnt;
    const ledgerCount = (await pool.query<{ cnt: number }>('SELECT count(*)::int AS cnt FROM ledger_entries')).rows[0].cnt;

    const summary = {
      ok: unvalidated.length === 0 && tables === 103 && Boolean(drizzleMig),
      database: ping.rows[0]?.db,
      version: ping.rows[0]?.version,
      tlsActive: sslCheck.rows[0]?.ssl ?? null,
      tables,
      primaryKeys: pks,
      foreignKeys: fks,
      uniqueConstraints: uniques,
      indexes,
      sequences,
      unvalidatedConstraints: unvalidated.length,
      drizzleMigrationsTablePresent: Boolean(drizzleMig),
      rowCounts: {
        users: usersCount,
        orders: ordersCount,
        ledgerEntries: ledgerCount,
      },
    };

    console.log('STAGING_SCHEMA_SUMMARY:', JSON.stringify(summary, null, 2));
    if (unvalidated.length > 0) {
      throw new Error(`Found ${unvalidated.length} unvalidated constraints after schema initialization.`);
    }
    if (!drizzleMig) {
      throw new Error('drizzle.__drizzle_migrations table missing after migrate().');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('INIT_STAGING_SCHEMA_FAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
