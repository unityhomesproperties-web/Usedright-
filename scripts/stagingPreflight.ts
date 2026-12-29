import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  inspectBachsConfiguration,
  inspectOtpHmacConfig,
  isDemoModeAllowed,
  resolveAppEnvironment,
} from '../src/server/environment.ts';
import { inspectUploadStorageConfig } from '../src/server/fileStorage.ts';
import { inspectAntivirusConfig } from '../src/server/antivirusScanner.ts';
import { inspectFirebaseAdminConfig } from '../src/lib/firebase-admin.ts';
import { inspectNotificationProviders } from '../src/server/notifications/emailSmsProvider.ts';

export type CheckStatus =
  | 'configured_unverified'
  | 'missing'
  | 'invalid'
  | 'not_applicable'
  | 'configured_local_fallback';

export interface PreflightCheckItem {
  name: string;
  category:
    | 'runtime'
    | 'database'
    | 'secrets'
    | 'payments'
    | 'storage'
    | 'antivirus'
    | 'auth'
    | 'notifications'
    | 'bundle';
  requiredFor: 'staging' | 'production' | 'both' | 'optional';
  status: CheckStatus;
  detail: string;
}

export interface PreflightReport {
  mode: 'staging' | 'production';
  resolvedEnvironment: string;
  demoModeAllowed: boolean;
  checks: PreflightCheckItem[];
  blockerCount: number;
  passed: boolean;
}

const BUNDLE_FORBIDDEN_PATTERNS = [
  'BEGIN PRIVATE KEY',
  'sk_live_',
  'sk_sandbox_',
  'BACHS_WEBHOOK_SECRET',
  'OTP_HMAC_SECRET',
  'FIREBASE_PRIVATE_KEY',
  'RESEND_API_KEY',
  'TERMII_API_KEY',
  'R2_SECRET_ACCESS_KEY',
  'SQL_PASSWORD',
];

function isStrongSecret(raw: string | undefined, minLen = 32): boolean {
  const val = String(raw || '').trim();
  return val.length >= minLen && !/\s/.test(val);
}

function scanDistBundleForLeaks(distDir: string): { scanned: boolean; leakedFiles: number } {
  if (!fs.existsSync(distDir)) return { scanned: false, leakedFiles: 0 };
  let leakedFiles = 0;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(js|mjs|css|html|json|map)$/i.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        if (BUNDLE_FORBIDDEN_PATTERNS.some((p) => content.includes(p))) {
          leakedFiles += 1;
        }
      }
    }
  };
  walk(distDir);
  return { scanned: true, leakedFiles };
}

/**
 * Evaluates staging/production readiness strictly from variable presence,
 * format rules, and non-secret metadata. NEVER returns or prints secret values.
 */
export function runStagingPreflight(options?: {
  mode?: 'staging' | 'production';
  env?: NodeJS.ProcessEnv;
  distDir?: string;
}): PreflightReport {
  const mode = options?.mode ?? 'staging';
  const env = options?.env ?? process.env;
  const prevEnv = process.env;

  const isCustomEnv = Boolean(options?.env);
  if (isCustomEnv) {
    process.env = env;
  }

  try {
    const resolvedEnvironment = resolveAppEnvironment();
    const demoModeAllowed = isDemoModeAllowed();
    const otp = inspectOtpHmacConfig();
    const bachs = inspectBachsConfiguration();
    const storage = inspectUploadStorageConfig();
    const av = inspectAntivirusConfig();
    const firebase = inspectFirebaseAdminConfig();
    const notif = inspectNotificationProviders();

    const dbConfigured = Boolean(
      env.DATABASE_URL || (env.SQL_HOST && env.SQL_USER && env.SQL_PASSWORD && env.SQL_DB_NAME)
    );
    const hasOrigins = Boolean(String(env.ALLOWED_ORIGINS || '').trim());
    const hasAppUrl = /^https:\/\//i.test(String(env.APP_URL || '').trim());
    const hasWsOrigins = Boolean(String(env.ALLOWED_WS_ORIGINS || '').trim());
    const allowEphemeralInProd = String(env.ALLOW_EPHEMERAL_STORAGE_IN_PROD || '').toLowerCase() === 'true';

    const distPath = options?.distDir ?? path.join(process.cwd(), 'dist');
    const bundleScan = scanDistBundleForLeaks(distPath);

    const checks: PreflightCheckItem[] = [
      {
        name: 'ALLOW_DEMO_MODE',
        category: 'runtime',
        requiredFor: 'both',
        status: !demoModeAllowed ? 'configured_unverified' : 'invalid',
        detail: !demoModeAllowed
          ? 'Demo mode is disabled for this target environment.'
          : 'Demo mode must be disabled (ALLOW_DEMO_MODE=false) in staging and production.',
      },
      {
        name: 'APP_URL',
        category: 'runtime',
        requiredFor: 'both',
        status: hasAppUrl ? 'configured_unverified' : String(env.APP_URL || '').trim() ? 'invalid' : 'missing',
        detail: hasAppUrl
          ? 'HTTPS APP_URL is configured (verify domain reachability post-deploy).'
          : 'HTTPS APP_URL is required for payment redirects, reset links, and CORS.',
      },
      {
        name: 'ALLOWED_ORIGINS',
        category: 'runtime',
        requiredFor: 'both',
        status: hasOrigins ? 'configured_unverified' : 'missing',
        detail: hasOrigins
          ? 'Explicit CORS origin allowlist is configured.'
          : 'Set explicit comma-separated staging/production origins in ALLOWED_ORIGINS.',
      },
      {
        name: 'ALLOWED_WS_ORIGINS',
        category: 'runtime',
        requiredFor: 'both',
        status: hasWsOrigins ? 'configured_unverified' : 'missing',
        detail: hasWsOrigins
          ? 'Explicit WebSocket origin allowlist is configured.'
          : 'Set ALLOWED_WS_ORIGINS to lock down /ws upgrade origins.',
      },
      {
        name: 'DATABASE_URL / SQL_*',
        category: 'database',
        requiredFor: 'both',
        status: dbConfigured ? 'configured_unverified' : 'missing',
        detail: dbConfigured
          ? 'PostgreSQL connection variables are present (verify TLS/PGSSLMODE and isolated DB).'
          : 'Configure DATABASE_URL (or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME).',
      },
      {
        name: 'OTP_HMAC_SECRET',
        category: 'secrets',
        requiredFor: 'both',
        status:
          otp.status === 'configured_strong'
            ? 'configured_unverified'
            : otp.status === 'weak_length'
            ? 'invalid'
            : 'missing',
        detail: otp.reason,
      },
      {
        name: 'DELIVERY_PIN_ENCRYPTION_SECRET',
        category: 'secrets',
        requiredFor: 'both',
        status: isStrongSecret(env.DELIVERY_PIN_ENCRYPTION_SECRET)
          ? 'configured_unverified'
          : String(env.DELIVERY_PIN_ENCRYPTION_SECRET || '').trim()
          ? 'invalid'
          : 'missing',
        detail: isStrongSecret(env.DELIVERY_PIN_ENCRYPTION_SECRET)
          ? 'Strong 32+ char delivery PIN/bank encryption secret is set.'
          : 'Missing or shorter than 32 chars (required for AES-256-GCM handover PIN & bank encryption).',
      },
      {
        name: 'IMEI_ENCRYPTION_SECRET',
        category: 'secrets',
        requiredFor: 'both',
        status: isStrongSecret(env.IMEI_ENCRYPTION_SECRET)
          ? 'configured_unverified'
          : String(env.IMEI_ENCRYPTION_SECRET || '').trim()
          ? 'invalid'
          : 'missing',
        detail: isStrongSecret(env.IMEI_ENCRYPTION_SECRET)
          ? 'Strong 32+ char IMEI encryption secret is set.'
          : 'Missing or shorter than 32 chars.',
      },
      {
        name: 'NIN_ENCRYPTION_SECRET',
        category: 'secrets',
        requiredFor: 'production',
        status: isStrongSecret(env.NIN_ENCRYPTION_SECRET)
          ? 'configured_unverified'
          : String(env.NIN_ENCRYPTION_SECRET || '').trim()
          ? 'invalid'
          : 'missing',
        detail: isStrongSecret(env.NIN_ENCRYPTION_SECRET)
          ? 'Strong 32+ char NIN encryption secret is set.'
          : 'Missing or shorter than 32 chars.',
      },
      {
        name: 'BACHS_API_KEY',
        category: 'payments',
        requiredFor: 'both',
        status: bachs.usableForCurrentEnvironment
          ? 'configured_unverified'
          : bachs.isSet
          ? 'invalid'
          : 'missing',
        detail: bachs.reason,
      },
      {
        name: 'BACHS_WEBHOOK_SECRET',
        category: 'payments',
        requiredFor: 'both',
        status: bachs.webhookSecretConfigured ? 'configured_unverified' : 'missing',
        detail: bachs.webhookSecretConfigured
          ? 'Bachs webhook signing secret is set (verify signed event delivery).'
          : 'BACHS_WEBHOOK_SECRET is missing (webhooks will fail closed with HTTP 503).',
      },
      {
        name: 'R2_* / S3_* / GCS_BUCKET',
        category: 'storage',
        requiredFor: 'both',
        status: storage.objectStorageActive
          ? 'configured_unverified'
          : storage.provider === 'object_storage_misconfigured'
          ? 'invalid'
          : storage.provider === 'local_persistent'
          ? 'configured_local_fallback'
          : 'missing',
        detail: `Storage provider=${storage.provider}; objectStorageActive=${storage.objectStorageActive}${
          storage.missingObjectStorageVars.length
            ? `; missing=${storage.missingObjectStorageVars.join(',')}`
            : ''
        }.`,
      },
      {
        name: 'ALLOW_EPHEMERAL_STORAGE_IN_PROD',
        category: 'storage',
        requiredFor: 'production',
        status: allowEphemeralInProd ? 'invalid' : 'configured_unverified',
        detail: allowEphemeralInProd
          ? 'Ephemeral storage bypass is enabled — disable for staging/production.'
          : 'Ephemeral storage production bypass is disabled.',
      },
      {
        name: 'CLAMAV_HOST / AV_SCAN_ENDPOINT',
        category: 'antivirus',
        requiredFor: 'both',
        status: av.configured ? 'configured_unverified' : 'missing',
        detail: av.configured
          ? `Antivirus provider configured (${av.provider}); run live clean + EICAR test.`
          : 'No real antivirus daemon/endpoint configured (mock tests do not satisfy staging).',
      },
      {
        name: 'FIREBASE_PROJECT_ID / CLIENT_EMAIL / PRIVATE_KEY',
        category: 'auth',
        requiredFor: 'both',
        status: firebase.serviceAccountConfigured
          ? 'configured_unverified'
          : firebase.appletConfigPresent
          ? 'configured_local_fallback'
          : 'missing',
        detail: `credentialMode=${firebase.credentialMode}; projectId=${firebase.projectId ?? 'none'}.`,
      },
      {
        name: 'RESEND_API_KEY / SENDGRID_API_KEY',
        category: 'notifications',
        requiredFor: 'both',
        status: notif.email.configured ? 'configured_unverified' : 'missing',
        detail: notif.email.configured
          ? `Email provider configured (${notif.email.activeProvider}); verify real inbox delivery.`
          : 'No transactional email provider API key configured.',
      },
      {
        name: 'TERMII_API_KEY / TWILIO_*',
        category: 'notifications',
        requiredFor: 'both',
        status: notif.sms.configured ? 'configured_unverified' : 'missing',
        detail: notif.sms.configured
          ? `SMS provider configured (${notif.sms.activeProvider}); verify real handset delivery.`
          : 'No transactional SMS provider API key configured.',
      },
      {
        name: 'DIST_BUNDLE_SECRET_SCAN',
        category: 'bundle',
        requiredFor: 'both',
        status: !bundleScan.scanned
          ? 'not_applicable'
          : bundleScan.leakedFiles === 0
          ? 'configured_unverified'
          : 'invalid',
        detail: !bundleScan.scanned
          ? 'dist/ directory not built yet; run npm run build first.'
          : bundleScan.leakedFiles === 0
          ? 'Zero forbidden secret markers found in dist/ frontend bundle.'
          : `Detected forbidden secret marker(s) in ${bundleScan.leakedFiles} built file(s).`,
      },
    ];

    const blockerCount = checks.filter((item) => {
      const required =
        item.requiredFor === 'both' || item.requiredFor === mode;
      if (!required) return false;
      return item.status === 'missing' || item.status === 'invalid' || item.status === 'configured_local_fallback';
    }).length;

    return {
      mode,
      resolvedEnvironment,
      demoModeAllowed,
      checks,
      blockerCount,
      passed: blockerCount === 0,
    };
  } finally {
    if (isCustomEnv) {
      process.env = prevEnv;
    }
  }
}

const isCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const modeArg = process.argv.find((a) => a.startsWith('--mode='));
  const mode = modeArg === '--mode=production' ? 'production' : 'staging';
  const report = runStagingPreflight({ mode });
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) {
    process.exitCode = 1;
  }
}
