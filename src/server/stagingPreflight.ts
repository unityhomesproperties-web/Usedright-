import { DEMO_OTP_HMAC_FALLBACK } from './environment.ts';

export type StagingCheckSeverity = 'blocker' | 'warning' | 'info';

export interface StagingCheckItem {
  id: string;
  severity: StagingCheckSeverity;
  ok: boolean;
  message: string;
  envVars: string[];
}

export interface StagingPreflightReport {
  readyForStaging: boolean;
  blockerCount: number;
  warningCount: number;
  checks: StagingCheckItem[];
}

function get(env: Record<string, string | undefined>, key: string): string {
  return String(env[key] || '').trim();
}

function parseOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Pure, side-effect-free staging isolation validator.
 * Never returns or logs secret values — only variable names and boolean readiness checks.
 */
export function evaluateStagingReadiness(
  env: Record<string, string | undefined>
): StagingPreflightReport {
  const checks: StagingCheckItem[] = [];

  const appEnv = get(env, 'APP_ENV').toLowerCase();
  checks.push({
    id: 'app_env_staging',
    severity: 'blocker',
    ok: appEnv === 'staging',
    message:
      appEnv === 'staging'
        ? 'APP_ENV is explicitly set to staging.'
        : `APP_ENV must be "staging" on staging backends (received "${appEnv || 'unset'}").`,
    envVars: ['APP_ENV'],
  });

  const maintRaw = get(env, 'MAINTENANCE_MODE').toLowerCase();
  const maintDisabled = !maintRaw || maintRaw === 'false' || maintRaw === '0' || maintRaw === 'no';
  checks.push({
    id: 'maintenance_mode_disabled_on_staging',
    severity: 'warning',
    ok: maintDisabled,
    message: maintDisabled
      ? 'MAINTENANCE_MODE is disabled for the protected staging backend.'
      : 'MAINTENANCE_MODE is enabled on staging; authorised testers will see Coming Soon instead of the app.',
    envVars: ['MAINTENANCE_MODE'],
  });

  // Database isolation: require external Neon/PostgreSQL URL with SSL, no stray SQL_HOST override
  const dbUrl = get(env, 'DATABASE_URL');
  const sqlHost = get(env, 'SQL_HOST');
  const prodDbMarker = get(env, 'PROD_DATABASE_HOST').toLowerCase();
  let dbOk = false;
  let dbMessage = 'DATABASE_URL must be configured for the isolated Neon staging branch with sslmode=require.';
  if (sqlHost) {
    dbMessage = 'SQL_HOST is set alongside staging config; unset SQL_HOST on Render so DATABASE_URL is always used.';
  } else if (dbUrl) {
    try {
      const parsed = new URL(dbUrl);
      const host = parsed.hostname.toLowerCase();
      const hasSsl = /sslmode=require/i.test(dbUrl) || /neon\.tech/i.test(host);
      const isLocal = host === 'localhost' || host === '127.0.0.1';
      const matchesProdHost = Boolean(prodDbMarker && host.includes(prodDbMarker));
      if (isLocal) {
        dbMessage = 'DATABASE_URL points to localhost; staging requires an isolated remote PostgreSQL branch.';
      } else if (matchesProdHost) {
        dbMessage = 'DATABASE_URL matches PROD_DATABASE_HOST; staging must NEVER connect to production.';
      } else if (!hasSsl) {
        dbMessage = 'DATABASE_URL must enforce TLS (include ?sslmode=require).';
      } else {
        dbOk = true;
        dbMessage = 'Isolated remote PostgreSQL DATABASE_URL with TLS is configured.';
      }
    } catch {
      dbMessage = 'DATABASE_URL is not a valid PostgreSQL connection URI.';
    }
  }
  checks.push({
    id: 'database_isolation',
    severity: 'blocker',
    ok: dbOk,
    message: dbMessage,
    envVars: ['DATABASE_URL', 'PGSSLMODE', 'SQL_HOST'],
  });

  // Origin / CORS / WebSocket isolation (no wildcards, no production apex origin mixed in)
  const appUrl = get(env, 'APP_URL').replace(/\/+$/, '');
  const allowedOrigins = parseOrigins(get(env, 'ALLOWED_ORIGINS'));
  const allowedWsOrigins = parseOrigins(get(env, 'ALLOWED_WS_ORIGINS'));
  const prodOrigins = new Set(['https://urplug.app', 'https://www.urplug.app']);
  const originHasWildcard =
    allowedOrigins.includes('*') || allowedWsOrigins.includes('*');
  const originMixesProd =
    prodOrigins.has(appUrl) ||
    allowedOrigins.some((o) => prodOrigins.has(o)) ||
    allowedWsOrigins.some((o) => prodOrigins.has(o));
  const originsOk =
    Boolean(appUrl && appUrl.startsWith('https://')) &&
    allowedOrigins.length > 0 &&
    allowedWsOrigins.length > 0 &&
    !originHasWildcard &&
    !originMixesProd;
  checks.push({
    id: 'origin_isolation',
    severity: 'blocker',
    ok: originsOk,
    message: originsOk
      ? 'APP_URL, ALLOWED_ORIGINS, and ALLOWED_WS_ORIGINS are explicitly isolated to HTTPS staging origins.'
      : originHasWildcard
      ? 'Wildcard "*" origins are forbidden in ALLOWED_ORIGINS / ALLOWED_WS_ORIGINS.'
      : originMixesProd
      ? 'Staging origin configuration must not include production https://urplug.app.'
      : 'APP_URL, ALLOWED_ORIGINS, and ALLOWED_WS_ORIGINS must all be set to explicit https:// staging origins.',
    envVars: ['APP_URL', 'ALLOWED_ORIGINS', 'ALLOWED_WS_ORIGINS'],
  });

  // Payments isolation: Bachs sandbox only (NEVER sk_live_*)
  const bachsKey = get(env, 'BACHS_API_KEY');
  const bachsWebhookSecret = get(env, 'BACHS_WEBHOOK_SECRET');
  const isLiveKey = bachsKey.startsWith('sk_live_');
  const isValidSandboxKey = bachsKey.startsWith('sk_sandbox_') && bachsKey.length >= 24 && !/\s/.test(bachsKey);
  checks.push({
    id: 'bachs_sandbox_only',
    severity: 'blocker',
    ok: isValidSandboxKey && Boolean(bachsWebhookSecret),
    message: isLiveKey
      ? 'BLOCKED: Live Bachs key (sk_live_*) is forbidden in staging. Use sk_sandbox_* only.'
      : !isValidSandboxKey
      ? 'BACHS_API_KEY must be a valid sandbox secret key (sk_sandbox_*) for staging checkout tests.'
      : !bachsWebhookSecret
      ? 'BACHS_WEBHOOK_SECRET is required to verify signed Bachs sandbox webhooks.'
      : 'Bachs sandbox secret key and webhook secret are configured.',
    envVars: ['BACHS_API_KEY', 'BACHS_WEBHOOK_SECRET'],
  });

  // Storage isolation: separate R2 staging bucket
  const r2Bucket = get(env, 'R2_BUCKET');
  const r2Endpoint = get(env, 'R2_ENDPOINT');
  const r2Access = get(env, 'R2_ACCESS_KEY_ID');
  const r2Secret = get(env, 'R2_SECRET_ACCESS_KEY');
  const prodBucket = get(env, 'PROD_R2_BUCKET');
  const r2Complete = Boolean(r2Bucket && r2Endpoint && r2Access && r2Secret);
  const r2MatchesProd = Boolean(r2Bucket && prodBucket && r2Bucket.toLowerCase() === prodBucket.toLowerCase());
  checks.push({
    id: 'r2_storage_isolation',
    severity: 'blocker',
    ok: r2Complete && !r2MatchesProd,
    message: r2MatchesProd
      ? 'R2_BUCKET matches PROD_R2_BUCKET; staging must use a dedicated R2 bucket.'
      : r2Complete
      ? 'Dedicated Cloudflare R2 bucket and credentials are configured.'
      : 'Cloudflare R2 staging bucket credentials are incomplete (R2_BUCKET, R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).',
    envVars: ['R2_BUCKET', 'R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
  });

  // Firebase Admin service account & project isolation
  const fbProjectId = get(env, 'FIREBASE_PROJECT_ID');
  const prodFbProjectId = get(env, 'PROD_FIREBASE_PROJECT_ID');
  const fbMatchesProd = Boolean(
    fbProjectId && prodFbProjectId && fbProjectId.toLowerCase() === prodFbProjectId.toLowerCase()
  );
  const fbReady = Boolean(
    fbProjectId && get(env, 'FIREBASE_CLIENT_EMAIL') && get(env, 'FIREBASE_PRIVATE_KEY')
  );
  checks.push({
    id: 'firebase_admin_service_account',
    severity: 'blocker',
    ok: fbReady && !fbMatchesProd,
    message: fbMatchesProd
      ? 'FIREBASE_PROJECT_ID matches PROD_FIREBASE_PROJECT_ID; staging must use a separate Firebase project.'
      : fbReady
      ? 'Firebase Admin SDK service account env vars are configured.'
      : 'FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY are required on Render staging.',
    envVars: ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'],
  });

  // Demo mode isolation warning
  const allowDemoRaw = get(env, 'ALLOW_DEMO_MODE').toLowerCase();
  checks.push({
    id: 'allow_demo_mode_disabled',
    severity: 'warning',
    ok: allowDemoRaw === 'false',
    message:
      allowDemoRaw === 'false'
        ? 'ALLOW_DEMO_MODE is explicitly false for clean sandbox staging validation.'
        : 'ALLOW_DEMO_MODE should be set to "false" on staging so sandbox checkout/notifications behave like production.',
    envVars: ['ALLOW_DEMO_MODE'],
  });

  // Cryptographic secrets (strong >= 32 chars, no fallback)
  const requiredSecrets = [
    'OTP_HMAC_SECRET',
    'DELIVERY_PIN_ENCRYPTION_SECRET',
    'IMEI_ENCRYPTION_SECRET',
    'NIN_ENCRYPTION_SECRET',
  ];
  const weakOrMissing = requiredSecrets.filter((name) => {
    const val = get(env, name);
    return !val || val.length < 32 || (name === 'OTP_HMAC_SECRET' && val === DEMO_OTP_HMAC_FALLBACK);
  });
  checks.push({
    id: 'crypto_secrets_strong',
    severity: 'blocker',
    ok: weakOrMissing.length === 0,
    message:
      weakOrMissing.length === 0
        ? 'All four encryption/HMAC secrets are set with strong length (>=32 chars).'
        : `Missing or weak (<32 chars) staging secrets: ${weakOrMissing.join(', ')}.`,
    envVars: requiredSecrets,
  });

  // Antivirus & Messaging (warnings: staging can boot, but full E2E sign-off requires them)
  checks.push({
    id: 'clamav_configured',
    severity: 'warning',
    ok: Boolean(get(env, 'CLAMAV_HOST')),
    message: get(env, 'CLAMAV_HOST')
      ? 'ClamAV TCP scanner host is configured.'
      : 'CLAMAV_HOST is unset; upload malware scanning remains fail-closed until ClamAV is provisioned.',
    envVars: ['CLAMAV_HOST', 'CLAMAV_PORT'],
  });

  checks.push({
    id: 'resend_configured',
    severity: 'warning',
    ok: Boolean(get(env, 'RESEND_API_KEY')),
    message: get(env, 'RESEND_API_KEY')
      ? 'Resend transactional email API key is configured.'
      : 'RESEND_API_KEY is unset; transactional emails report unconfigured.',
    envVars: ['RESEND_API_KEY', 'MAIL_FROM'],
  });

  checks.push({
    id: 'termii_configured',
    severity: 'warning',
    ok: Boolean(get(env, 'TERMII_API_KEY')),
    message: get(env, 'TERMII_API_KEY')
      ? 'Termii SMS/OTP API key is configured.'
      : 'TERMII_API_KEY is unset; SMS/OTP delivery reports unconfigured.',
    envVars: ['TERMII_API_KEY', 'TERMII_SENDER_ID'],
  });

  checks.push({
    id: 'gemini_optional',
    severity: 'info',
    ok: true,
    message: get(env, 'GEMINI_API_KEY')
      ? 'Optional GEMINI_API_KEY is configured.'
      : 'Optional GEMINI_API_KEY is unset (not required for core marketplace flows).',
    envVars: ['GEMINI_API_KEY'],
  });

  const blockerCount = checks.filter((c) => c.severity === 'blocker' && !c.ok).length;
  const warningCount = checks.filter((c) => c.severity === 'warning' && !c.ok).length;

  return {
    readyForStaging: blockerCount === 0,
    blockerCount,
    warningCount,
    checks,
  };
}
