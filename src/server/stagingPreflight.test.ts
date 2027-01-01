import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateStagingReadiness } from './stagingPreflight.ts';

function validStagingEnv(): Record<string, string> {
  return {
    APP_ENV: 'staging',
    ALLOW_DEMO_MODE: 'false',
    MAINTENANCE_MODE: 'false',
    DATABASE_URL: 'postgresql://user:pass@ep-staging-123.eu-central-1.aws.neon.tech/urplug_staging?sslmode=require',
    PGSSLMODE: 'require',
    APP_URL: 'https://staging.urplug.app',
    ALLOWED_ORIGINS: 'https://staging.urplug.app',
    ALLOWED_WS_ORIGINS: 'https://staging.urplug.app',
    BACHS_API_KEY: `sk_sandbox_${crypto.randomBytes(16).toString('hex')}`,
    BACHS_WEBHOOK_SECRET: crypto.randomBytes(24).toString('hex'),
    R2_BUCKET: 'urplug-uploads-staging',
    PROD_R2_BUCKET: 'urplug-uploads-prod',
    R2_ENDPOINT: 'https://account-id.r2.cloudflarestorage.com',
    R2_ACCESS_KEY_ID: 'staging-access-key',
    R2_SECRET_ACCESS_KEY: 'staging-secret-key',
    FIREBASE_PROJECT_ID: 'urplug-staging',
    FIREBASE_CLIENT_EMAIL: 'firebase-admin@urplug-staging.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\ntest\\n-----END PRIVATE KEY-----',
    OTP_HMAC_SECRET: crypto.randomBytes(32).toString('hex'),
    DELIVERY_PIN_ENCRYPTION_SECRET: crypto.randomBytes(32).toString('hex'),
    IMEI_ENCRYPTION_SECRET: crypto.randomBytes(32).toString('hex'),
    NIN_ENCRYPTION_SECRET: crypto.randomBytes(32).toString('hex'),
    CLAMAV_HOST: 'clamav-staging.internal',
    RESEND_API_KEY: 're_staging_example_key',
    TERMII_API_KEY: 'TLstaging_example_key',
  };
}

test('valid isolated staging environment passes all blocker and warning checks', () => {
  const report = evaluateStagingReadiness(validStagingEnv());
  assert.equal(report.readyForStaging, true);
  assert.equal(report.blockerCount, 0);
  assert.equal(report.warningCount, 0);
});

test('blocks live Bachs key, production origin mixing, shared prod R2 bucket, and stray SQL_HOST', () => {
  const env = validStagingEnv();
  env.BACHS_API_KEY = `sk_live_${crypto.randomBytes(16).toString('hex')}`;
  env.ALLOWED_ORIGINS = 'https://staging.urplug.app,https://urplug.app';
  env.R2_BUCKET = 'urplug-uploads-prod';
  env.SQL_HOST = '127.0.0.1';
  env.MAINTENANCE_MODE = 'true';

  const report = evaluateStagingReadiness(env);
  assert.equal(report.readyForStaging, false);
  const failedIds = new Set(report.checks.filter((c) => !c.ok).map((c) => c.id));
  assert.equal(failedIds.has('bachs_sandbox_only'), true);
  assert.equal(failedIds.has('origin_isolation'), true);
  assert.equal(failedIds.has('r2_storage_isolation'), true);
  assert.equal(failedIds.has('database_isolation'), true);
  assert.equal(failedIds.has('maintenance_mode_disabled_on_staging'), true);
});

test('never leaks secret values in preflight check messages', () => {
  const env = validStagingEnv();
  const secretToken = env.BACHS_API_KEY;
  env.BACHS_WEBHOOK_SECRET = '';
  const report = evaluateStagingReadiness(env);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes(secretToken), false);
  assert.equal(serialized.includes(env.OTP_HMAC_SECRET), false);
});

test('blocks matching production database host and wildcard CORS origins', () => {
  const env = validStagingEnv();
  env.PROD_DATABASE_HOST = 'ep-staging-123.eu-central-1.aws.neon.tech';
  env.ALLOWED_ORIGINS = '*';
  const report = evaluateStagingReadiness(env);
  assert.equal(report.readyForStaging, false);
  const failedIds = new Set(report.checks.filter((c) => !c.ok).map((c) => c.id));
  assert.equal(failedIds.has('database_isolation'), true);
  assert.equal(failedIds.has('origin_isolation'), true);
});

test('blocks reused production Firebase project ID and warns when ALLOW_DEMO_MODE is true', () => {
  const env = validStagingEnv();
  env.PROD_FIREBASE_PROJECT_ID = 'urplug-staging';
  env.ALLOW_DEMO_MODE = 'true';
  const report = evaluateStagingReadiness(env);
  assert.equal(report.readyForStaging, false);
  const failedIds = new Set(report.checks.filter((c) => !c.ok).map((c) => c.id));
  assert.equal(failedIds.has('firebase_admin_service_account'), true);
  assert.equal(failedIds.has('allow_demo_mode_disabled'), true);
});

test('staging config excludes production Bachs API origin and backend CSP permits sandbox', () => {
  const vercelStaging = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'vercel.staging.json'), 'utf8')
  );
  const headers = vercelStaging.headers?.[0]?.headers ?? [];
  const csp = headers.find((h: { key: string; value: string }) => h.key === 'Content-Security-Policy')?.value ?? '';
  const robots = headers.find((h: { key: string; value: string }) => h.key === 'X-Robots-Tag')?.value ?? '';
  assert.equal(csp.includes('https://sandbox-api.bachs.io'), true);
  assert.equal(csp.includes('https://api.bachs.io'), false);
  assert.equal(csp.includes('https://api-staging.urplug.app'), true);
  assert.equal(csp.includes('wss://api-staging.urplug.app'), true);
  assert.equal(robots.includes('noindex'), true);

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.equal(serverSrc.includes('https://sandbox-api.bachs.io'), true);
  assert.equal(serverSrc.includes("zlib.gzipSync(payload"), true);
});
