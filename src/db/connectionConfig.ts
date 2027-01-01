export type DatabaseConnectionMode = 'database_url' | 'cloudsql_env';

export interface ResolvedDatabaseConnection {
  mode: DatabaseConnectionMode;
  connectionString?: string;
  host?: string;
  user?: string;
  password?: string;
  database?: string;
  ssl: false | { rejectUnauthorized: boolean };
}

function clean(value: string | undefined): string {
  return String(value || '').trim();
}

function resolveSslForUrl(
  databaseUrl: string,
  env: Record<string, string | undefined>,
  isProdOrStaging: boolean
): false | { rejectUnauthorized: boolean } {
  const pgSslMode = clean(env.PGSSLMODE).toLowerCase();
  if (pgSslMode === 'disable') {
    if (isProdOrStaging) {
      throw new Error(
        'PGSSLMODE=disable is forbidden in staging and production. Use TLS (PGSSLMODE=require).'
      );
    }
    return false;
  }
  if (/neon\.tech/i.test(databaseUrl) || /sslmode=require/i.test(databaseUrl) || pgSslMode === 'require') {
    return { rejectUnauthorized: true };
  }
  if (isProdOrStaging) {
    return { rejectUnauthorized: true };
  }
  return false;
}

/**
 * Pure, fail-safe PostgreSQL connection resolver for both runtime (`pg.Pool`) and Drizzle Kit.
 *
 * Conflict policy:
 * - Never silently ignore DATABASE_URL when SQL_HOST is also present.
 * - Staging, production, and `DB_PROVIDER=neon|url` deployments MUST use DATABASE_URL explicitly
 *   and reject any stray SQL_HOST / SQL_DB_NAME override.
 * - Local development continues to support AI Studio Cloud SQL (`SQL_HOST`, `SQL_USER`,
 *   `SQL_PASSWORD`, `SQL_DB_NAME`) when DATABASE_URL is absent (or `DB_PROVIDER=cloudsql`).
 */
export function resolveDatabaseConnectionConfig(
  env: Record<string, string | undefined>,
  options?: { useAdminCredentialsForCloudSql?: boolean }
): ResolvedDatabaseConnection {
  const databaseUrl = clean(env.DATABASE_URL);
  const sqlHost = clean(env.SQL_HOST);
  const sqlDbName = clean(env.SQL_DB_NAME);
  const sqlUser = clean(
    options?.useAdminCredentialsForCloudSql ? env.SQL_ADMIN_USER : env.SQL_USER
  );
  const sqlPassword = clean(
    options?.useAdminCredentialsForCloudSql ? env.SQL_ADMIN_PASSWORD : env.SQL_PASSWORD
  );
  const appEnv = clean(env.APP_ENV || env.NODE_ENV).toLowerCase();
  const isProdOrStaging = appEnv === 'production' || appEnv === 'prod' || appEnv === 'staging' || appEnv === 'stage';
  const dbProvider = clean(env.DB_PROVIDER).toLowerCase();

  // Explicit Neon / URL mode or any staging/production environment with Neon/URL intent
  if (dbProvider === 'neon' || dbProvider === 'url') {
    if (sqlHost) {
      throw new Error(
        `Database configuration conflict: DB_PROVIDER=${dbProvider} requires DATABASE_URL exclusively, ` +
          'but SQL_HOST is also set. Unset SQL_HOST to prevent connecting to an unintended database.'
      );
    }
    if (!databaseUrl) {
      throw new Error(
        `DB_PROVIDER=${dbProvider} is set, but DATABASE_URL is missing.`
      );
    }
    return {
      mode: 'database_url',
      connectionString: databaseUrl,
      ssl: resolveSslForUrl(databaseUrl, env, isProdOrStaging),
    };
  }

  // Explicit conflict detection whenever both DATABASE_URL and SQL_HOST are defined
  if (databaseUrl && sqlHost) {
    if (dbProvider === 'cloudsql' && !isProdOrStaging) {
      if (!sqlUser || !sqlPassword || !sqlDbName) {
        throw new Error(
          'DB_PROVIDER=cloudsql requires SQL_HOST, SQL_DB_NAME, and SQL credentials.'
        );
      }
      return {
        mode: 'cloudsql_env',
        host: sqlHost,
        user: sqlUser,
        password: sqlPassword,
        database: sqlDbName,
        ssl: false,
      };
    }
    throw new Error(
      'Database configuration conflict: both DATABASE_URL and SQL_HOST are set. ' +
        'Unset SQL_HOST for Neon/staging/production deployments, or remove DATABASE_URL for local Cloud SQL development.'
    );
  }

  // DATABASE_URL-only path (Neon, Render staging, production, CI)
  if (databaseUrl) {
    return {
      mode: 'database_url',
      connectionString: databaseUrl,
      ssl: resolveSslForUrl(databaseUrl, env, isProdOrStaging),
    };
  }

  // Staging/production safety: require explicit DATABASE_URL unless DB_PROVIDER=cloudsql is intentional
  if (isProdOrStaging && sqlHost && dbProvider !== 'cloudsql') {
    throw new Error(
      'Unsafe database configuration: staging/production deployments must configure DATABASE_URL explicitly ' +
        '(or set DB_PROVIDER=cloudsql explicitly if intentionally running on Cloud SQL).'
    );
  }

  // Local Cloud SQL development fallback
  if (sqlHost) {
    if (!sqlDbName || !sqlUser || !sqlPassword) {
      const missing: string[] = [];
      if (!sqlDbName) missing.push('SQL_DB_NAME');
      if (!sqlUser) {
        missing.push(options?.useAdminCredentialsForCloudSql ? 'SQL_ADMIN_USER' : 'SQL_USER');
      }
      if (!sqlPassword) {
        missing.push(options?.useAdminCredentialsForCloudSql ? 'SQL_ADMIN_PASSWORD' : 'SQL_PASSWORD');
      }
      throw new Error(
        `Incomplete Cloud SQL database configuration. Missing: ${missing.join(', ')}.`
      );
    }
    return {
      mode: 'cloudsql_env',
      host: sqlHost,
      user: sqlUser,
      password: sqlPassword,
      database: sqlDbName,
      ssl: false,
    };
  }

  throw new Error('Database is not configured: set DATABASE_URL (recommended) or local SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME.');
}
