import crypto from 'node:crypto';

export type AppEnvironment = 'development' | 'staging' | 'production';
export type PaystackKeyMode = 'test' | 'live' | 'wrong_public_key' | 'invalid_format' | 'unset';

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

export function inspectPaystackConfiguration(): {
  isSet: boolean;
  keyMode: PaystackKeyMode;
  formatValid: boolean;
  environmentPolicyValid: boolean;
  usableForCurrentEnvironment: boolean;
  reason: string;
} {
  const raw = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  const environment = resolveAppEnvironment();
  const demoAllowed = isDemoModeAllowed();

  if (!raw) {
    return {
      isSet: false,
      keyMode: 'unset',
      formatValid: false,
      environmentPolicyValid: true,
      usableForCurrentEnvironment: false,
      reason: 'PAYSTACK_SECRET_KEY is not configured.',
    };
  }

  let keyMode: PaystackKeyMode = 'invalid_format';
  if (raw.startsWith('sk_test_')) keyMode = 'test';
  else if (raw.startsWith('sk_live_')) keyMode = 'live';
  else if (raw.startsWith('pk_')) keyMode = 'wrong_public_key';

  const hasWhitespace = /\s/.test(raw);
  const formatValid = (keyMode === 'test' || keyMode === 'live') && raw.length >= 24 && !hasWhitespace;

  if (!formatValid) {
    const reason =
      keyMode === 'wrong_public_key'
        ? 'PAYSTACK_SECRET_KEY contains a public key (pk_*); a Paystack secret key (sk_test_* or sk_live_*) is required.'
        : 'PAYSTACK_SECRET_KEY has an invalid or placeholder format (expected sk_test_... in dev/staging or sk_live_... in production).';
    return {
      isSet: true,
      keyMode,
      formatValid: false,
      environmentPolicyValid: false,
      usableForCurrentEnvironment: false,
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
      reason:
        'Live Paystack secret key (sk_live_*) is strictly blocked in development/staging or while ALLOW_DEMO_MODE is active. Use sk_test_* instead.',
    };
  }

  if (keyMode === 'test' && environment === 'production' && !demoAllowed) {
    return {
      isSet: true,
      keyMode,
      formatValid: true,
      environmentPolicyValid: false,
      usableForCurrentEnvironment: false,
      reason: 'Paystack test key (sk_test_*) cannot be used for live production traffic.',
    };
  }

  return {
    isSet: true,
    keyMode,
    formatValid: true,
    environmentPolicyValid: true,
    usableForCurrentEnvironment: true,
    reason:
      keyMode === 'test'
        ? 'Valid Paystack test-mode secret key format (sk_test_*); run an actual test payment and verification to confirm API connectivity.'
        : 'Valid Paystack live secret key format (sk_live_*) for production.',
  };
}

export async function verifyPaystackSecretSafely(): Promise<{
  checked: boolean;
  verified: boolean;
  statusCode?: number;
  keyMode: PaystackKeyMode;
  formatValid: boolean;
  environmentPolicyValid: boolean;
  usableForCurrentEnvironment: boolean;
  message: string;
}> {
  const inspection = inspectPaystackConfiguration();
  if (!inspection.usableForCurrentEnvironment) {
    return {
      checked: false,
      verified: false,
      keyMode: inspection.keyMode,
      formatValid: inspection.formatValid,
      environmentPolicyValid: inspection.environmentPolicyValid,
      usableForCurrentEnvironment: false,
      message: inspection.reason,
    };
  }

  const secret = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  try {
    const res = await fetch('https://api.paystack.co/bank?perPage=1', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secret}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string };
    const verified = res.ok && body.status === true;
    return {
      checked: true,
      verified,
      statusCode: res.status,
      keyMode: inspection.keyMode,
      formatValid: inspection.formatValid,
      environmentPolicyValid: inspection.environmentPolicyValid,
      usableForCurrentEnvironment: verified,
      message: verified
        ? `Paystack ${inspection.keyMode}-mode API authentication succeeded (HTTP ${res.status}). Complete an actual test payment and server-side verify to confirm checkout end-to-end.`
        : `Paystack API rejected credentials (HTTP ${res.status}): ${body.message || 'Invalid key'}.`,
    };
  } catch (err) {
    return {
      checked: true,
      verified: false,
      keyMode: inspection.keyMode,
      formatValid: inspection.formatValid,
      environmentPolicyValid: inspection.environmentPolicyValid,
      usableForCurrentEnvironment: false,
      message: `Unable to reach Paystack API for credential check: ${(err as Error).message}`,
    };
  }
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
  const paystack = inspectPaystackConfiguration();
  if (!paystack.usableForCurrentEnvironment) {
    return {
      allowRealGateway: false,
      reason: paystack.reason,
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
  const paystack = inspectPaystackConfiguration();
  const otpHmac = inspectOtpHmacConfig();
  const adminPass = String(process.env.USEDRIGHT_ADMIN_PASSCODE || '').trim();
  const staffPass = String(process.env.USEDRIGHT_STAFF_DEMO_PASSCODE || '').trim();

  return {
    environment,
    isProduction: environment === 'production',
    demoModeAllowed: isDemoModeAllowed(),
    paystackConfigured: paystack.usableForCurrentEnvironment,
    paystackStatus: paystack,
    otpHmacCustomSecretConfigured: otpHmac.configured,
    otpHmacStatus: otpHmac,
    adminPasscodeCustomConfigured: Boolean(adminPass && adminPass !== DEFAULT_DEMO_ADMIN_PASSCODE),
    staffDemoPasscodeCustomConfigured: Boolean(staffPass && staffPass !== DEFAULT_DEMO_STAFF_PASSCODE),
    databaseConfigured: Boolean(
      process.env.SQL_HOST &&
        process.env.SQL_USER &&
        process.env.SQL_PASSWORD &&
        process.env.SQL_DB_NAME
    ),
    unusedTemplateVars: ['GEMINI_API_KEY'],
  };
}
