import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolveDatabaseConnectionConfig } from './connectionConfig.ts';

dotenv.config();

const resolved = resolveDatabaseConnectionConfig(process.env, {
  useAdminCredentialsForCloudSql: true,
});

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials:
    resolved.mode === 'database_url'
      ? { url: resolved.connectionString! }
      : {
          host: resolved.host!,
          user: resolved.user!,
          password: resolved.password!,
          database: resolved.database!,
          ssl: false,
        },
  verbose: true,
});
