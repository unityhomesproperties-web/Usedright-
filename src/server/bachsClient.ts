import {
  Bachs,
  BachsApiError,
  BachsConfigError,
  BachsWebhookError,
  webhooks,
  type BalancesResponse,
  type Bank,
  type CheckoutSessionCreated,
  type CheckoutSessionResponse,
  type PaymentResponse,
  type PayoutDestinationResponse,
  type PayoutResponse,
  type ResolveBankAccountResponse,
  type WebhookEvent,
  type WebhookHeaders,
} from '@bachs/sdk';
import {
  inspectBachsConfiguration,
  isDemoModeAllowed,
  resolveAppEnvironment,
  type BachsKeyMode,
} from './environment.ts';

export type PayoutFeeBearer = 'vendor' | 'platform' | 'shared';

export interface BachsRuntimeSettings {
  apiKey: string;
  webhookSecret: string;
  keyMode: BachsKeyMode;
  baseUrl?: string;
  payoutFeeNaira: number;
  payoutFeeBearer: PayoutFeeBearer;
}

export function resolveBachsRuntimeSettings(): BachsRuntimeSettings {
  const inspection = inspectBachsConfiguration();
  const apiKey = String(process.env.BACHS_API_KEY || '').trim();
  const webhookSecret = String(process.env.BACHS_WEBHOOK_SECRET || '').trim();
  const baseUrlRaw = String(process.env.BACHS_API_BASE_URL || '').trim();
  const rawFee = Number(process.env.BACHS_PAYOUT_FEE_NGN ?? 50);
  const payoutFeeNaira = Number.isFinite(rawFee) && rawFee >= 0 ? Math.round(rawFee) : 50;
  const rawBearer = String(process.env.BACHS_PAYOUT_FEE_BEARER || 'vendor')
    .trim()
    .toLowerCase();
  const payoutFeeBearer: PayoutFeeBearer =
    rawBearer === 'platform' || rawBearer === 'shared' ? rawBearer : 'vendor';

  return {
    apiKey,
    webhookSecret,
    keyMode: inspection.keyMode,
    ...(baseUrlRaw ? { baseUrl: baseUrlRaw } : {}),
    payoutFeeNaira,
    payoutFeeBearer,
  };
}

export function createBachsSdkClient(override?: {
  apiKey?: string;
  baseURL?: string;
  timeoutMs?: number;
}): Bachs {
  const settings = resolveBachsRuntimeSettings();
  const apiKey = String(override?.apiKey ?? settings.apiKey).trim();
  const inspection = inspectBachsConfiguration(apiKey);
  if (!apiKey || !inspection.formatValid) {
    throw new BachsConfigError(
      inspection.reason || 'BACHS_API_KEY is missing or malformed.'
    );
  }
  if (!inspection.usableForCurrentEnvironment) {
    throw new BachsConfigError(
      inspection.reason || 'BACHS_API_KEY is blocked for the current environment.'
    );
  }
  return new Bachs({
    apiKey,
    environment: inspection.keyMode === 'live' ? 'production' : 'sandbox',
    ...(override?.baseURL || settings.baseUrl
      ? { baseURL: override?.baseURL || settings.baseUrl }
      : {}),
    timeoutMs: override?.timeoutMs ?? 12_000,
    maxRetries: 1,
    logLevel: 'warn',
  });
}

export async function verifyBachsCredentialsSafely(): Promise<{
  checked: boolean;
  verified: boolean;
  statusCode?: number;
  keyMode: BachsKeyMode;
  formatValid: boolean;
  environmentPolicyValid: boolean;
  usableForCurrentEnvironment: boolean;
  webhookSecretConfigured: boolean;
  bankCount?: number;
  message: string;
}> {
  const inspection = inspectBachsConfiguration();
  const settings = resolveBachsRuntimeSettings();
  const webhookSecretConfigured = Boolean(settings.webhookSecret);

  if (!inspection.usableForCurrentEnvironment) {
    return {
      checked: false,
      verified: false,
      keyMode: inspection.keyMode,
      formatValid: inspection.formatValid,
      environmentPolicyValid: inspection.environmentPolicyValid,
      usableForCurrentEnvironment: false,
      webhookSecretConfigured,
      message: inspection.reason,
    };
  }

  try {
    const client = createBachsSdkClient();
    const bankRes = await client.banks.list({ country: 'NG' });
    const bankCount = Array.isArray(bankRes?.banks) ? bankRes.banks.length : 0;
    return {
      checked: true,
      verified: true,
      statusCode: 200,
      keyMode: inspection.keyMode,
      formatValid: inspection.formatValid,
      environmentPolicyValid: inspection.environmentPolicyValid,
      usableForCurrentEnvironment: true,
      webhookSecretConfigured,
      bankCount,
      message: `Bachs ${inspection.keyMode}-mode SDK authentication succeeded (${bankCount} Nigerian banks returned).${
        webhookSecretConfigured
          ? ' Webhook signing secret configured.'
          : ' BACHS_WEBHOOK_SECRET is not set yet.'
      }`,
    };
  } catch (err) {
    if (err instanceof BachsApiError) {
      return {
        checked: true,
        verified: false,
        statusCode: err.statusCode,
        keyMode: inspection.keyMode,
        formatValid: inspection.formatValid,
        environmentPolicyValid: inspection.environmentPolicyValid,
        usableForCurrentEnvironment: false,
        webhookSecretConfigured,
        message: `Bachs API rejected credentials (HTTP ${err.statusCode}): ${err.message}`,
      };
    }
    return {
      checked: true,
      verified: false,
      keyMode: inspection.keyMode,
      formatValid: inspection.formatValid,
      environmentPolicyValid: inspection.environmentPolicyValid,
      usableForCurrentEnvironment: false,
      webhookSecretConfigured,
      message: `Unable to reach Bachs API for credential verification: ${(err as Error).message}`,
    };
  }
}

export function extractBachsProcessingFeeNaira(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0;
  const obj = payload as Record<string, unknown>;
  const charge =
    obj.charge && typeof obj.charge === 'object'
      ? (obj.charge as Record<string, unknown>)
      : null;

  const currency = String(
    obj.currency || charge?.currency || obj.settlement_currency || 'NGN'
  ).toUpperCase();

  const rawCandidates = [
    obj.processing_fee_ngn,
    obj.processing_fee,
    obj.processingFee,
    obj.fee_ngn,
    charge?.processing_fee_ngn,
    charge?.processing_fee,
    charge?.fee_ngn,
    currency === 'NGN' ? obj.fee : undefined,
    currency === 'NGN' ? charge?.fee : undefined,
  ];

  let baseFee = 0;
  for (const val of rawCandidates) {
    if (val === undefined || val === null || val === '') continue;
    const parsed = Number(val);
    if (Number.isFinite(parsed) && parsed >= 0) {
      baseFee = parsed;
      break;
    }
  }

  const rawVat = Number(obj.vat ?? charge?.vat ?? 0);
  const vatNaira =
    currency === 'NGN' && Number.isFinite(rawVat) && rawVat > 0 ? rawVat : 0;

  return Math.max(0, Math.round(baseFee + vatNaira));
}

export async function createBachsCheckoutSession(params: {
  reference: string;
  idempotencyKey: string;
  amountNaira: number;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  successUrl: string;
  cancelUrl?: string;
  metadata?: Record<string, string | number | boolean | null>;
  expiresInMinutes?: number;
}): Promise<CheckoutSessionCreated> {
  const client = createBachsSdkClient();
  return client.checkoutSessions.create(
    {
      pricing: {
        currency: 'NGN',
        price_type: 'fixed',
        amount: Math.max(0, params.amountNaira).toFixed(2),
      },
      customer: {
        email: params.customerEmail,
        name: params.customerName,
        ...(params.customerPhone ? { phone_number: params.customerPhone } : {}),
      },
      payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
      success_url: params.successUrl,
      ...(params.cancelUrl ? { cancel_url: params.cancelUrl } : {}),
      reference: params.reference,
      metadata: params.metadata || null,
      expires_in_minutes: params.expiresInMinutes ?? 30,
    },
    { idempotencyKey: params.idempotencyKey }
  );
}

export async function retrieveBachsCheckoutSession(
  checkoutId: string
): Promise<CheckoutSessionResponse> {
  const client = createBachsSdkClient();
  return client.checkoutSessions.get(checkoutId);
}

export async function retrieveBachsPayment(paymentId: string): Promise<PaymentResponse> {
  const client = createBachsSdkClient();
  return client.payments.get(paymentId);
}

export async function retrieveBachsBalances(): Promise<BalancesResponse> {
  const client = createBachsSdkClient();
  return client.balances.get();
}

export async function listNigerianBanksViaBachs(): Promise<Bank[]> {
  const client = createBachsSdkClient();
  const res = await client.banks.list({ country: 'NG' });
  return Array.isArray(res?.banks) ? res.banks : [];
}

export async function resolveBankAccountViaBachs(params: {
  accountNumber: string;
  bankCode: string;
}): Promise<{
  verified: boolean;
  mode: 'bachs_sandbox' | 'bachs_live' | 'unavailable';
  accountName?: string;
  accountNumber?: string;
  reason?: string;
}> {
  const inspection = inspectBachsConfiguration();
  if (!inspection.usableForCurrentEnvironment) {
    return {
      verified: false,
      mode: 'unavailable',
      reason: inspection.reason || 'BACHS_API_KEY is not validly configured.',
    };
  }
  const mode = inspection.keyMode === 'live' ? 'bachs_live' : 'bachs_sandbox';
  try {
    const client = createBachsSdkClient();
    const res: ResolveBankAccountResponse = await client.banks.resolveAccount({
      account_number: params.accountNumber,
      bank_code: params.bankCode,
      country: 'NG',
    });
    if (!res?.resolved || !res.account_name) {
      return {
        verified: false,
        mode,
        reason: res?.message || 'Bachs Nigerian NUBAN account resolution could not confirm account name.',
      };
    }
    return {
      verified: true,
      mode,
      accountName: res.account_name,
      accountNumber: res.account_number || params.accountNumber,
    };
  } catch (err) {
    if (err instanceof BachsApiError) {
      return {
        verified: false,
        mode,
        reason: `Bachs NUBAN lookup rejected request (HTTP ${err.statusCode}): ${err.message}`,
      };
    }
    return {
      verified: false,
      mode: 'unavailable',
      reason: `Unable to reach Bachs bank resolver: ${(err as Error).message}`,
    };
  }
}

export async function createVendorPayoutDestination(params: {
  vendorId: string;
  vendorName: string;
  accountNumber: string;
  bankCode: string;
  accountName: string;
  bankName: string;
  idempotencyKey?: string;
}): Promise<PayoutDestinationResponse> {
  const client = createBachsSdkClient();
  return client.payoutDestinations.create(
    {
      currency: 'NGN',
      type: 'bank_account',
      destination_type: 'bank_account',
      name: `${params.vendorName} (${params.bankName})`,
      account_number: params.accountNumber,
      bank_code: params.bankCode,
      account_name: params.accountName,
      bank_name: params.bankName,
      metadata: {
        vendorId: params.vendorId,
        environment: resolveAppEnvironment(),
      },
    },
    {
      idempotencyKey:
        params.idempotencyKey ||
        `dest-${params.vendorId}-${params.bankCode}-${params.accountNumber.slice(-4)}`,
    }
  );
}

export async function getVendorPayoutDestination(
  destinationId: string
): Promise<PayoutDestinationResponse> {
  const client = createBachsSdkClient();
  return client.payoutDestinations.get(destinationId);
}

export async function createBachsPayout(params: {
  destinationId: string;
  amountNaira: number;
  reference: string;
  idempotencyKey: string;
  metadata?: Record<string, string | number | boolean | null>;
}): Promise<PayoutResponse> {
  if (resolveAppEnvironment() === 'production' && isDemoModeAllowed()) {
    throw new BachsConfigError('Demo mode cannot coexist with live Bachs payouts.');
  }
  const client = createBachsSdkClient();
  return client.payouts.create(
    {
      destination: params.destinationId,
      amount: Math.max(0, params.amountNaira).toFixed(2),
      reference: params.reference,
      metadata: params.metadata || null,
    },
    { idempotencyKey: params.idempotencyKey }
  );
}

export function verifyBachsWebhookSignature(
  rawBody: string | Uint8Array,
  headers: WebhookHeaders,
  secretOverride?: string,
  toleranceSeconds = 300
): { valid: true; event: WebhookEvent } | { valid: false; error: string } {
  const secret = String(
    secretOverride ?? process.env.BACHS_WEBHOOK_SECRET ?? ''
  ).trim();
  if (!secret) {
    return {
      valid: false,
      error: 'BACHS_WEBHOOK_SECRET is not configured.',
    };
  }
  try {
    const event = webhooks.constructEvent(rawBody, headers, secret, {
      toleranceSeconds,
    });
    return { valid: true, event };
  } catch (err) {
    if (err instanceof BachsWebhookError) {
      return { valid: false, error: err.message };
    }
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Invalid Bachs webhook signature.',
    };
  }
}

export interface BachsRefundResponse {
  id: string;
  payment_id?: string;
  amount: string | number;
  currency: string;
  status: string;
  reason?: string | null;
  reference?: string | null;
  failure_reason?: string | null;
  created_at?: string;
  [key: string]: unknown;
}

export function resolveBachsRestBaseUrl(overrideBaseUrl?: string): string {
  const settings = resolveBachsRuntimeSettings();
  const raw = String(overrideBaseUrl || settings.baseUrl || '').trim();
  if (raw) return raw.replace(/\/+$/, '');
  return settings.keyMode === 'live' ? 'https://api.bachs.io' : 'https://sandbox-api.bachs.io';
}

/**
 * Calls the official Bachs REST refund endpoint (`POST /v1/refunds`).
 * Note: `@bachs/sdk` v2.0.0 does not bundle a typed `refunds` wrapper.
 * Standard NGN bank transfers have `is_refundable: false` and must route
 * to UrPlug's manual bank transfer refund workflow instead.
 */
export async function createBachsRefund(params: {
  paymentId: string;
  amountNaira: number;
  reason: string;
  reference?: string;
  idempotencyKey: string;
  metadata?: Record<string, string | number | boolean | null>;
  baseUrlOverride?: string;
}): Promise<{
  ok: true;
  refund: BachsRefundResponse;
} | {
  ok: false;
  code: 'not_configured' | 'not_refundable' | 'ineligible_status' | 'api_error';
  statusCode?: number;
  error: string;
}> {
  const settings = resolveBachsRuntimeSettings();
  const inspection = inspectBachsConfiguration(settings.apiKey);
  if (!inspection.usableForCurrentEnvironment) {
    return {
      ok: false,
      code: 'not_configured',
      error: inspection.reason || 'Bachs API key is not configured for automated refunds.',
    };
  }

  const baseUrl = resolveBachsRestBaseUrl(params.baseUrlOverride);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${settings.apiKey}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': params.idempotencyKey,
  };
  if (process.env.BACHS_ACCOUNT_ID) {
    headers['X-Account-Id'] = String(process.env.BACHS_ACCOUNT_ID).trim();
  }

  // First check payment eligibility (`is_refundable`) when possible
  try {
    const paymentCheckRes = await fetch(
      `${baseUrl}/v1/payments/${encodeURIComponent(params.paymentId)}`,
      { method: 'GET', headers: { Authorization: headers.Authorization, ...(headers['X-Account-Id'] ? { 'X-Account-Id': headers['X-Account-Id'] } : {}) } }
    );
    if (paymentCheckRes.ok) {
      const paymentObj = (await paymentCheckRes.json()) as Record<string, unknown>;
      if (paymentObj.is_refundable === false) {
        return {
          ok: false,
          code: 'not_refundable',
          statusCode: 422,
          error: 'Bachs reports this payment is not refundable via API (is_refundable: false). Use the manual bank transfer refund workflow.',
        };
      }
      const pStatus = String(paymentObj.status || '').toLowerCase();
      const eligible = new Set(['succeeded', 'accepted', 'underpaid', 'partially_refunded']);
      if (pStatus && !eligible.has(pStatus)) {
        return {
          ok: false,
          code: 'ineligible_status',
          statusCode: 422,
          error: `Bachs payment status "${pStatus}" is not eligible for API refund.`,
        };
      }
    }
  } catch {
    // Proceed to POST /v1/refunds which remains the authoritative eligibility gate on Bachs
  }

  try {
    const res = await fetch(`${baseUrl}/v1/refunds`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        payment_id: params.paymentId,
        amount: Math.max(0, params.amountNaira).toFixed(2),
        reason: params.reason,
        ...(params.reference ? { reference: params.reference } : {}),
        ...(params.metadata ? { metadata: params.metadata } : {}),
      }),
    });
    const text = await res.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { message: text };
    }
    if (!res.ok) {
      return {
        ok: false,
        code: 'api_error',
        statusCode: res.status,
        error: String(json?.error?.message || json?.message || `Bachs refund API returned HTTP ${res.status}.`),
      };
    }
    return { ok: true, refund: json as BachsRefundResponse };
  } catch (err) {
    return {
      ok: false,
      code: 'api_error',
      error: `Unable to reach Bachs refund API: ${(err as Error).message}`,
    };
  }
}

export async function getBachsRefund(
  refundId: string,
  baseUrlOverride?: string
): Promise<BachsRefundResponse> {
  const settings = resolveBachsRuntimeSettings();
  const inspection = inspectBachsConfiguration(settings.apiKey);
  if (!inspection.usableForCurrentEnvironment) {
    throw new BachsConfigError(inspection.reason || 'Bachs API key is not configured.');
  }
  const baseUrl = resolveBachsRestBaseUrl(baseUrlOverride);
  const res = await fetch(`${baseUrl}/v1/refunds/${encodeURIComponent(refundId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
      ...(process.env.BACHS_ACCOUNT_ID ? { 'X-Account-Id': String(process.env.BACHS_ACCOUNT_ID).trim() } : {}),
    },
  });
  if (!res.ok) {
    throw new BachsApiError(res.status, {
      code: 'refund_lookup_failed',
      message: `Bachs refund lookup failed (HTTP ${res.status})`,
    });
  }
  return (await res.json()) as BachsRefundResponse;
}

export { BachsApiError, BachsConfigError, BachsWebhookError };
