import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDatabaseConnectionConfig } from './connectionConfig.ts';

test('uses DATABASE_URL with verified TLS for Neon staging when SQL_HOST is absent', () => {
  const cfg = resolveDatabaseConnectionConfig({
    APP_ENV: 'staging',
    DB_PROVIDER: 'neon',
    DATABASE_URL: 'postgresql://user:pass@ep-staging.eu-central-1.aws.neon.tech/urplug_staging?sslmode=require',
    PGSSLMODE: 'require',
  });
  assert.equal(cfg.mode, 'database_url');
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
});

test('fails closed when both DATABASE_URL and SQL_HOST are set (prevents silent wrong-DB connection)', () => {
  assert.throws(
    () =>
      resolveDatabaseConnectionConfig({
        APP_ENV: 'staging',
        DATABASE_URL: 'postgresql://user:pass@ep-staging.aws.neon.tech/urplug_staging?sslmode=require',
        SQL_HOST: '127.0.0.1',
        SQL_USER: 'dev',
        SQL_PASSWORD: 'pw',
        SQL_DB_NAME: 'dev_db',
      }),
    /conflict/i
  );

  assert.throws(
    () =>
      resolveDatabaseConnectionConfig({
        APP_ENV: 'development',
        DB_PROVIDER: 'neon',
        DATABASE_URL: 'postgresql://user:pass@ep-staging.aws.neon.tech/urplug_staging?sslmode=require',
        SQL_HOST: '127.0.0.1',
      }),
    /conflict/i
  );
});

test('blocks PGSSLMODE=disable in staging and production', () => {
  assert.throws(
    () =>
      resolveDatabaseConnectionConfig({
        APP_ENV: 'staging',
        DATABASE_URL: 'postgresql://user:pass@ep-staging.aws.neon.tech/urplug_staging',
        PGSSLMODE: 'disable',
      }),
    /PGSSLMODE=disable is forbidden/i
  );
});

test('blocks accidental SQL_HOST usage in staging without explicit DB_PROVIDER=cloudsql', () => {
  assert.throws(
    () =>
      resolveDatabaseConnectionConfig({
        APP_ENV: 'staging',
        SQL_HOST: '10.0.0.5',
        SQL_USER: 'app',
        SQL_PASSWORD: 'pw',
        SQL_DB_NAME: 'staging',
      }),
    /DATABASE_URL explicitly/i
  );
});

test('preserves local Cloud SQL development when DATABASE_URL is absent', () => {
  const cfg = resolveDatabaseConnectionConfig({
    APP_ENV: 'development',
    SQL_HOST: '127.0.0.1',
    SQL_USER: 'ai_studio_app_user',
    SQL_PASSWORD: 'dev-password',
    SQL_DB_NAME: 'cloud_sql_development_database',
  });
  assert.equal(cfg.mode, 'cloudsql_env');
  assert.equal(cfg.host, '127.0.0.1');
  assert.equal(cfg.database, 'cloud_sql_development_database');
  assert.equal(cfg.ssl, false);
});

test('supports explicit DB_PROVIDER=cloudsql in dev even if unrelated DATABASE_URL is present', () => {
  const cfg = resolveDatabaseConnectionConfig({
    APP_ENV: 'development',
    DB_PROVIDER: 'cloudsql',
    DATABASE_URL: 'postgresql://other@example.com/other',
    SQL_HOST: '127.0.0.1',
    SQL_USER: 'dev_user',
    SQL_PASSWORD: 'dev-password',
    SQL_DB_NAME: 'local_db',
  });
  assert.equal(cfg.mode, 'cloudsql_env');
  assert.equal(cfg.database, 'local_db');
});

test('uses admin credentials for drizzle-kit Cloud SQL mode and fails clearly when missing', () => {
  const cfg = resolveDatabaseConnectionConfig(
    {
      APP_ENV: 'development',
      SQL_HOST: '127.0.0.1',
      SQL_ADMIN_USER: 'admin_user',
      SQL_ADMIN_PASSWORD: 'admin-password',
      SQL_DB_NAME: 'local_db',
    },
    { useAdminCredentialsForCloudSql: true }
  );
  assert.equal(cfg.user, 'admin_user');
  assert.throws(
    () =>
      resolveDatabaseConnectionConfig(
        {
          APP_ENV: 'development',
          SQL_HOST: '127.0.0.1',
          SQL_DB_NAME: 'local_db',
        },
        { useAdminCredentialsForCloudSql: true }
      ),
    /SQL_ADMIN_USER/i
  );
});
