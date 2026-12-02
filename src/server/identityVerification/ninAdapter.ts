import { isProductionEnvironment } from '../environment.ts';
import type {
  IdentityProviderId,
  NinLookupInput,
  NinLookupResult,
  ProviderConfigStatus,
} from './types.ts';

function getNinEnvConfig(): {
  provider: string;
  apiKey: string;
  appId: string;
  baseUrl: string;
  webhookSecret: string;
} {
  const provider = String(
    process.env.IDENTITY_NIN_PROVIDER ||
      process.env.IDENTITY_VERIFICATION_PROVIDER ||
      ''
  )
    .trim()
    .toLowerCase();
  const apiKey = String(
    process.env.IDENTITY_NIN_API_KEY ||
      process.env.IDENTITY_VERIFICATION_API_KEY ||
      ''
  ).trim();
  const appId = String(
    process.env.IDENTITY_NIN_APP_ID ||
      process.env.IDENTITY_VERIFICATION_APP_ID ||
      ''
  ).trim();
  const baseUrl = String(
    process.env.IDENTITY_NIN_BASE_URL ||
      process.env.IDENTITY_VERIFICATION_BASE_URL ||
      ''
  ).trim();
  const webhookSecret = String(
    process.env.IDENTITY_NIN_WEBHOOK_SECRET ||
      process.env.IDENTITY_VERIFICATION_WEBHOOK_SECRET ||
      ''
  ).trim();

  return { provider, apiKey, appId, baseUrl, webhookSecret };
}

export function getNinProviderConfigStatus(isDemoAccount = false): ProviderConfigStatus {
  const cfg = getNinEnvConfig();
  if (isDemoAccount && !isProductionEnvironment()) {
    return {
      configured: false,
      provider: cfg.provider || 'demo_sandbox',
      mode: 'demo_sandbox',
      missingFields: [],
    };
  }

  const missing: string[] = [];
  if (!cfg.provider) missing.push('IDENTITY_NIN_PROVIDER');
  if (!cfg.apiKey) missing.push('IDENTITY_NIN_API_KEY');
  if (cfg.provider === 'dojah' && !cfg.appId) missing.push('IDENTITY_NIN_APP_ID');

  if (missing.length > 0) {
    return {
      configured: false,
      provider: cfg.provider || 'unconfigured',
      mode: 'unconfigured',
      missingFields: missing,
    };
  }

  return {
    configured: true,
    provider: cfg.provider,
    mode: 'live_provider',
    missingFields: [],
  };
}

export function getNinWebhookSecret(): string {
  return getNinEnvConfig().webhookSecret;
}

function getDefaultBaseUrl(provider: IdentityProviderId): string {
  switch (provider) {
    case 'dojah':
      return 'https://api.dojah.io';
    case 'youverify':
      return 'https://api.youverify.co';
    case 'prembly':
      return 'https://api.prembly.com';
    default:
      return '';
  }
}

export async function lookupNinWithAdapter(
  input: NinLookupInput
): Promise<NinLookupResult> {
  const cfg = getNinEnvConfig();

  // Strictly isolated non-production Demo Sandbox ONLY for explicitly marked demo accounts
  if (input.isDemoAccount && !isProductionEnvironment()) {
    if (input.nin.endsWith('0000')) {
      return {
        configured: false,
        provider: 'demo_sandbox',
        mode: 'demo_sandbox',
        status: 'failed',
        message: 'Demo Sandbox: Simulated provider mismatch for test NIN ending in 0000.',
        failClosedReason: 'DEMO_SIMULATED_MISMATCH',
      };
    }
    const cleanName = input.subjectName.trim() || 'UrPlug Demo Account';
    return {
      configured: false,
      provider: 'demo_sandbox',
      mode: 'demo_sandbox',
      status: 'verified',
      verifiedName: cleanName.toUpperCase(),
      providerReference: `DEMO-NIN-${Date.now().toString(36).toUpperCase()}`,
      message:
        'Demo Sandbox: Simulated NIN verification succeeded for demo preview account. Production accounts require a live Nigerian NIMC-licensed provider.',
    };
  }

  const status = getNinProviderConfigStatus(false);
  if (!status.configured) {
    return {
      configured: false,
      provider: 'unconfigured',
      mode: 'unconfigured',
      status: 'pending',
      message: `Live NIN verification provider is not configured (${status.missingFields.join(', ')} missing). Your verification request is safely marked pending until an authorised provider is connected.`,
      failClosedReason: 'PROVIDER_UNCONFIGURED',
    };
  }

  const providerId = cfg.provider as IdentityProviderId;
  const baseUrl = (cfg.baseUrl || getDefaultBaseUrl(providerId)).replace(/\/+$/, '');
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => timeoutController.abort(), 12_000);

  try {
    let url = '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    let method: 'GET' | 'POST' = 'POST';
    let body: string | undefined;

    if (providerId === 'dojah') {
      method = 'GET';
      url = `${baseUrl}/api/v1/kyc/nin?nin=${encodeURIComponent(input.nin)}`;
      headers['Authorization'] = cfg.apiKey;
      headers['AppId'] = cfg.appId;
    } else if (providerId === 'youverify') {
      method = 'POST';
      url = `${baseUrl}/v2/api/identity/ng/nin`;
      headers['token'] = cfg.apiKey;
      body = JSON.stringify({
        id: input.nin,
        isSubjectConsent: true,
      });
    } else if (providerId === 'prembly') {
      method = 'POST';
      url = `${baseUrl}/identitypass/verification/vnin`;
      headers['x-api-key'] = cfg.apiKey;
      if (cfg.appId) headers['app-id'] = cfg.appId;
      body = JSON.stringify({
        number: input.nin,
      });
    } else {
      return {
        configured: false,
        provider: cfg.provider,
        mode: 'unconfigured',
        status: 'pending',
        message: `Unsupported NIN provider adapter "${cfg.provider}". Fail-closed pending review.`,
        failClosedReason: 'UNSUPPORTED_PROVIDER',
      };
    }

    const res = await fetch(url, {
      method,
      headers,
      body,
      signal: timeoutController.signal,
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        configured: true,
        provider: cfg.provider,
        mode: 'live_provider',
        status: res.status >= 500 || res.status === 429 ? 'manual_review' : 'failed',
        message:
          data?.message ||
          data?.error ||
          `Provider returned HTTP ${res.status}. Verification could not be confirmed automatically.`,
        failClosedReason: `HTTP_${res.status}`,
      };
    }

    // Parse only permitted identity fields (full name + provider reference); NEVER echo back NIN
    const entity = data?.entity || data?.data || data?.nin_data || data;
    const firstName = String(
      entity?.first_name || entity?.firstName || entity?.firstname || ''
    ).trim();
    const middleName = String(
      entity?.middle_name || entity?.middleName || entity?.middlename || ''
    ).trim();
    const lastName = String(
      entity?.last_name || entity?.lastName || entity?.surname || entity?.lastname || ''
    ).trim();

    const verifiedName = [firstName, middleName, lastName]
      .filter(Boolean)
      .join(' ')
      .trim() || String(entity?.full_name || entity?.fullName || '').trim();

    const providerReference = String(
      data?.verification?.reference ||
        data?.reference ||
        data?.id ||
        entity?.reference ||
        `${cfg.provider.toUpperCase()}-${Date.now().toString(36)}`
    );

    const providerVerifiedFlag =
      Boolean(data?.status === true || data?.success === true || entity?.valid === true) &&
      Boolean(verifiedName);

    if (!providerVerifiedFlag) {
      return {
        configured: true,
        provider: cfg.provider,
        mode: 'live_provider',
        status: 'failed',
        providerReference,
        message: 'NIN record did not return a verified identity match from the provider.',
      };
    }

    return {
      configured: true,
      provider: cfg.provider,
      mode: 'live_provider',
      status: 'verified',
      verifiedName: verifiedName.toUpperCase(),
      firstName,
      lastName,
      providerReference,
      message: `NIN verified via ${cfg.provider}. Please review your verified identity name below.`,
    };
  } catch (err: any) {
    // Fail-closed: network or timeout errors never falsely mark a user verified
    return {
      configured: true,
      provider: cfg.provider,
      mode: 'live_provider',
      status: 'manual_review',
      message: `Unable to reach ${cfg.provider} NIN provider (${err?.name === 'AbortError' ? 'timeout' : 'network error'}). Queued safely for retry or manual review.`,
      failClosedReason: 'PROVIDER_UNREACHABLE',
    };
  } finally {
    clearTimeout(timeout);
  }
}
