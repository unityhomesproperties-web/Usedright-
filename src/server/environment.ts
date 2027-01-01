import crypto from 'node:crypto';

export type AppEnvironment = 'development' | 'staging' | 'production';
export type BachsKeyMode = 'sandbox' | 'live' | 'wrong_public_key' | 'invalid_format' | 'unset';

export const DEMO_OTP_HMAC_FALLBACK = 'usedright-demo-otp-secret-2026';
export const DEFAULT_DEMO_ADMIN_PASSCODE = 'ADMIN-DEMO-2026';
export const DEFAULT_DEMO_STAFF_PASSCODE = 'StaffDemo2026!';

export function resolveAppEnvironment(): AppEnvironment {
  const raw = String(process.env.APP_ENV || process.env.NODE_ENV || 'development')
    .trim()
    .toLowerCase();
  if (raw === 'production' || raw === 'prod') return 'production';
  if (raw === 'staging' || raw === 'stage' || raw === 'preview') return 'staging';
  return 'development';
}

export function isProductionEnvironment(): boolean {
  return resolveAppEnvironment() === 'production';
}

export function isDemoModeAllowed(): boolean {
  if (isProductionEnvironment()) {
    return false;
  }
  return process.env.ALLOW_DEMO_MODE !== 'false';
}

export function isDemoAccountEmail(email?: string | null): boolean {
  return String(email || '')
    .trim()
    .toLowerCase()
    .endsWith('@usedright.demo');
}

export function assertDemoActionAllowed(actionLabel = 'Demo operation'): void {
  if (!isDemoModeAllowed()) {
    throw new Error(`${actionLabel} is disabled in production environment.`);
  }
}

export function isDemoIsolationViolation(params: {
  isDemoRecord: boolean;
  targetEnvironment?: string;
}): { valid: boolean; reason?: string } {
  const currentEnv = resolveAppEnvironment();
  if (currentEnv === 'production' && params.isDemoRecord) {
    return {
      valid: false,
      reason: 'Demo records are strictly isolated and blocked in live production mode.',
    };
  }
  if (params.targetEnvironment && params.targetEnvironment !== currentEnv && currentEnv === 'production') {
    return {
      valid: false,
      reason: `Cross-environment write blocked (${params.targetEnvironment} -> ${currentEnv}).`,
    };
  }
  return { valid: true };
}

export function inspectOtpHmacConfig(): {
  configured: boolean;
  isUsingDefaultFallback: boolean;
  isStrongLength: boolean;
  status: 'configured_strong' | 'weak_length' | 'using_dev_fallback' | 'missing_in_production';
  reason: string;
} {
  const raw = String(process.env.OTP_HMAC_SECRET || '').trim();
  const isProd = isProductionEnvironment();

  if (!raw || raw === DEMO_OTP_HMAC_FALLBACK) {
    if (isProd) {
      return {
        configured: false,
        isUsingDefaultFallback: true,
        isStrongLength: false,
        status: 'missing_in_production',
        reason: 'OTP_HMAC_SECRET must be explicitly configured with a 32+ byte random secret in production.',
      };
    }
    return {
      configured: false,
      isUsingDefaultFallback: true,
      isStrongLength: false,
      status: 'using_dev_fallback',
      reason: 'OTP_HMAC_SECRET is not explicitly set; using development-only fallback HMAC secret.',
    };
  }

  if (raw.length < 32) {
    return {
      configured: false,
      isUsingDefaultFallback: false,
      isStrongLength: false,
      status: 'weak_length',
      reason: 'OTP_HMAC_SECRET is shorter than 32 characters; generate at least 32 random bytes (64 hex chars).',
    };
  }

  return {
    configured: true,
    isUsingDefaultFallback: false,
    isStrongLength: true,
    status: 'configured_strong',
    reason: 'Dedicated cryptographically strong OTP_HMAC_SECRET is configured.',
  };
}

export function getOtpHmacSecret(): string {
  const inspection = inspectOtpHmacConfig();
  if (isProductionEnvironment() && inspection.status !== 'configured_strong') {
    throw new Error(inspection.reason);
  }
  const raw = String(process.env.OTP_HMAC_SECRET || '').trim();
  return raw || DEMO_OTP_HMAC_FALLBACK;
}

export function hashDeliveryPinHmac(orderId: string, code: string): string {
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${orderId}:${code.trim().toUpperCase()}`)
    .digest('hex');
}

export function inspectBachsConfiguration(overrideKey?: string): {
  isSet: boolean;
  keyMode: BachsKeyMode;
  formatValid: boolean;
  environmentPolicyValid: boolean;
  usableForCurrentEnvironment: boolean;
  webhookSecretConfigured: boolean;
  reason: string;
} {
  const raw = String(overrideKey ?? process.env.BACHS_API_KEY ?? '').trim();
  const webhookSecretConfigured = Boolean(String(process.env.BACHS_WEBHOOK_SECRET || '').trim());
  const environment = resolveAppEnvironment();
  const demoAllowed = isDemoModeAllowed();

  if (!raw) {
    return {
      isSet: false,
      keyMode: 'unset',
      formatValid: false,
      environmentPolicyValid: true,
      usableForCurrentEnvironment: false,
      webhookSecretConfigured,
      reason: 'BACHS_API_KEY is not configured.',
    };
  }

  let keyMode: BachsKeyMode = 'invalid_format';
  if (raw.startsWith('sk_sandbox_')) keyMode = 'sandbox';
  else if (raw.startsWith('sk_live_')) keyMode = 'live';
  else if (raw.startsWith('pk_')) keyMode = 'wrong_public_key';

  const hasWhitespace = /\s/.test(raw);
  const formatValid = (keyMode === 'sandbox' || keyMode === 'live') && raw.length >= 24 && !hasWhitespace;

  if (!formatValid) {
    const reason =
      keyMode === 'wrong_public_key'
        ? 'BACHS_API_KEY contains a public key (pk_*); a Bachs secret API key (sk_sandbox_* or sk_live_*) is required.'
        : 'BACHS_API_KEY has an invalid or placeholder format (expected sk_sandbox_... in dev/staging or sk_live_... in production).';
    return {
      isSet: true,
      keyMode,
      formatValid: false,
      environmentPolicyValid: false,
      usableForCurrentEnvironment: false,
      webhookSecretConfigured,
      reason,
    };
  }

  if (keyMode === 'live' && (environment !== 'production' || demoAllowed)) {
    return {
      isSet: true,
      keyMode,
      formatValid: true,
      environmentPolicyValid: false,
      usableForCurrentEnvironment: false,
      webhookSecretConfigured,
      reason:
        'Live Bachs secret key (sk_live_*) is strictly blocked in development/staging or while ALLOW_DEMO_MODE is active. Use sk_sandbox_* instead.',
    };
  }

  if (keyMode === 'sandbox' && environment === 'production' && !demoAllowed) {
    return {
      isSet: true,
      keyMode,
      formatValid: true,
      environmentPolicyValid: false,
      usableForCurrentEnvironment: false,
      webhookSecretConfigured,
      reason: 'Bachs sandbox key (sk_sandbox_*) cannot be used for live production traffic.',
    };
  }

  return {
    isSet: true,
    keyMode,
    formatValid: true,
    environmentPolicyValid: true,
    usableForCurrentEnvironment: true,
    webhookSecretConfigured,
    reason:
      keyMode === 'sandbox'
        ? 'Valid Bachs sandbox secret key format (sk_sandbox_*); run credential verification and a sandbox checkout to confirm end-to-end.'
        : 'Valid Bachs live secret key format (sk_live_*) for production.',
  };
}

export function assertExternalPaymentAllowed(params: {
  isDemoUser?: boolean;
  forceDemoMode?: boolean;
  isDemoTransaction?: boolean;
}): { allowRealGateway: boolean; reason?: string } {
  if (params.forceDemoMode || params.isDemoTransaction || params.isDemoUser) {
    return {
      allowRealGateway: false,
      reason: 'Demo accounts and demo checkout sessions are strictly isolated from real payment gateways.',
    };
  }
  const bachs = inspectBachsConfiguration();
  if (!bachs.usableForCurrentEnvironment) {
    return {
      allowRealGateway: false,
      reason: bachs.reason,
    };
  }
  return { allowRealGateway: true };
}

export function assertExternalNotificationAllowed(params: {
  isDemoRecord?: boolean;
  isDemoUser?: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.isDemoRecord || params.isDemoUser || isDemoModeAllowed()) {
    if (params.isDemoRecord || params.isDemoUser) {
      return {
        allowed: false,
        reason: 'External customer notifications (SMS/Email/Push) are strictly blocked for demo records and demo users.',
      };
    }
  }
  return { allowed: true };
}

export function getEnvironmentReadinessSummary() {
  const environment = resolveAppEnvironment();
  const bachs = inspectBachsConfiguration();
  const otpHmac = inspectOtpHmacConfig();
  const adminPass = String(process.env.USEDRIGHT_ADMIN_PASSCODE || '').trim();
  const staffPass = String(process.env.USEDRIGHT_STAFF_DEMO_PASSCODE || '').trim();

  const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const geminiModel = String(process.env.GEMINI_DESCRIPTION_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';

  return {
    environment,
    isProduction: environment === 'production',
    demoModeAllowed: isDemoModeAllowed(),
    bachsConfigured: bachs.usableForCurrentEnvironment,
    bachsWebhookSecretConfigured: bachs.webhookSecretConfigured,
    bachsStatus: bachs,
    otpHmacCustomSecretConfigured: otpHmac.configured,
    otpHmacStatus: otpHmac,
    adminPasscodeCustomConfigured: Boolean(adminPass && adminPass !== DEFAULT_DEMO_ADMIN_PASSCODE),
    staffDemoPasscodeCustomConfigured: Boolean(staffPass && staffPass !== DEFAULT_DEMO_STAFF_PASSCODE),
    geminiConfigured: Boolean(geminiKey),
    geminiModel,
    databaseConfigured: Boolean(
      process.env.DATABASE_URL ||
        (process.env.SQL_HOST &&
          process.env.SQL_USER &&
          process.env.SQL_PASSWORD &&
          process.env.SQL_DB_NAME)
    ),
    unusedTemplateVars: [],
  };
}
