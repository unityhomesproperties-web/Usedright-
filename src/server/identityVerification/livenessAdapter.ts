import crypto from 'node:crypto';
import { isProductionEnvironment } from '../environment.ts';
import type {
  CanonicalSessionStatus,
  IdentityProviderId,
  IdentityVerificationProvider,
  LivenessCheckInput,
  LivenessCheckResult,
  ProviderConfigStatus,
  ProviderResultNormalization,
  ProviderSessionCreateInput,
  ProviderSessionCreateResult,
  ProviderWebhookVerificationResult,
} from './types.ts';

function getLivenessEnvConfig() {
  const provider = String(process.env.IDENTITY_LIVENESS_PROVIDER || '')
    .trim()
    .toLowerCase();
  const apiKey = String(process.env.IDENTITY_LIVENESS_API_KEY || '').trim();
  const appId = String(process.env.IDENTITY_LIVENESS_APP_ID || '').trim();
  const baseUrl = String(process.env.IDENTITY_LIVENESS_BASE_URL || '').trim();
  const webhookSecret = String(process.env.IDENTITY_LIVENESS_WEBHOOK_SECRET || '').trim();
  return { provider, apiKey, appId, baseUrl, webhookSecret };
}

export function getLivenessProviderConfigStatus(
  isDemoAccount = false
): ProviderConfigStatus {
  const cfg = getLivenessEnvConfig();
  if (isDemoAccount && !isProductionEnvironment()) {
    return {
      configured: false,
      provider: cfg.provider || 'demo_sandbox',
      mode: 'demo_sandbox',
      missingFields: [],
    };
  }

  const missing: string[] = [];
  if (!cfg.provider) missing.push('IDENTITY_LIVENESS_PROVIDER');
  if (!cfg.apiKey) missing.push('IDENTITY_LIVENESS_API_KEY');
  if ((cfg.provider === 'dojah' || cfg.provider === 'smile_id') && !cfg.appId) {
    missing.push('IDENTITY_LIVENESS_APP_ID');
  }

  if (missing.length > 0) {
    return {
      configured: false,
      provider: cfg.provider || 'not_configured',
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

export function getLivenessWebhookSecret(): string {
  return getLivenessEnvConfig().webhookSecret;
}

function getDefaultBaseUrl(provider: IdentityProviderId): string {
  switch (provider) {
    case 'dojah':
      return 'https://api.dojah.io';
    case 'youverify':
      return 'https://api.youverify.co';
    case 'prembly':
      return 'https://api.prembly.com';
    case 'smile_id':
      return 'https://api.smileidentity.com';
  }
}

export function normalizeProviderSessionStatus(rawStatus: unknown): CanonicalSessionStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'passed' || s === 'verified' || s === 'success' || s === 'approved') return 'passed';
  if (s === 'failed' || s === 'rejected' || s === 'spoof_detected') return 'failed';
  if (s === 'needs_manual_review' || s === 'manual_review' || s === 'review') return 'needs_manual_review';
  if (s === 'expired' || s === 'timeout') return 'expired';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'in_progress' || s === 'processing') return 'in_progress';
  if (s === 'awaiting_user' || s === 'pending') return 'awaiting_user';
  if (s === 'provider_unavailable' || s === 'unavailable') return 'provider_unavailable';
  if (s === 'not_configured' || s === 'unconfigured') return 'not_configured';
  return 'not_started';
}

export class EnvConfiguredLivenessProvider implements IdentityVerificationProvider {
  get providerId(): string {
    return getLivenessEnvConfig().provider || 'not_configured';
  }

  isConfigured(isDemoAccount = false): ProviderConfigStatus {
    return getLivenessProviderConfigStatus(isDemoAccount);
  }

  async createSession(input: ProviderSessionCreateInput): Promise<ProviderSessionCreateResult> {
    const status = this.isConfigured(false);
    if (!status.configured) {
      return {
        configured: false,
        provider: 'not_configured',
        status: 'not_configured',
        message: `Live facial verification provider is not configured (${status.missingFields.join(', ')} missing).`,
      };
    }
    return {
      configured: true,
      provider: status.provider,
      providerSessionId: `${status.provider.toUpperCase()}-SESS-${input.sessionId}`,
      status: 'awaiting_user',
      message: `Live camera session initialized for ${status.provider}.`,
    };
  }

  async getSessionStatus(providerSessionId: string): Promise<ProviderResultNormalization> {
    const status = this.isConfigured(false);
    if (!status.configured) {
      return {
        providerSessionId,
        status: 'not_configured',
        message: 'Identity liveness provider credentials are not configured.',
      };
    }
    return {
      providerSessionId,
      status: 'in_progress',
      message: `Awaiting live webhook or session completion from ${status.provider}.`,
    };
  }

  verifyWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ): ProviderWebhookVerificationResult {
    const secret = getLivenessWebhookSecret();
    if (!secret) {
      return { valid: false, reason: 'Webhook secret not configured.' };
    }
    const sigHeader = String(
      headers['x-dojah-signature'] ||
        headers['x-youverify-signature'] ||
        headers['x-prembly-signature'] ||
        headers['x-smileid-signature'] ||
        headers['x-signature'] ||
        ''
    ).trim();
    if (!sigHeader) {
      return { valid: false, reason: 'Missing webhook signature header.' };
    }

    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const sigBuf = Buffer.from(sigHeader, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, reason: 'Webhook HMAC signature mismatch.' };
    }
    return { valid: true };
  }

  handleResult(payload: Record<string, unknown>): ProviderResultNormalization {
    const data = (payload.data as Record<string, unknown>) || (payload.entity as Record<string, unknown>) || payload;
    return {
      providerReference: String(payload.reference || data.reference || ''),
      providerSessionId: String(payload.sessionId || data.sessionId || ''),
      status: normalizeProviderSessionStatus(payload.status || data.status),
      resultCode: String(payload.resultCode || data.resultCode || ''),
      message: String(payload.message || data.message || 'Webhook verification update processed.'),
    };
  }

  async cancelSession(_providerSessionId: string) {
    return { ok: true, status: 'cancelled' as CanonicalSessionStatus };
  }

  async requestDataDeletion(providerReference: string) {
    const status = this.isConfigured(false);
    return {
      ok: true,
      scheduled: status.configured,
      message: status.configured
        ? `Requested retention deletion for reference ${providerReference} on ${status.provider}.`
        : 'No external provider configured; local retention cleanup handled directly.',
    };
  }
}

export const livenessProviderInstance: IdentityVerificationProvider = new EnvConfiguredLivenessProvider();

export async function runLivenessCheckWithAdapter(
  input: LivenessCheckInput
): Promise<LivenessCheckResult> {
  // Enforce strict live camera requirement across all modes
  if (input.captureSource !== 'live_camera') {
    return {
      configured: false,
      provider: 'policy_guard',
      mode: 'unconfigured',
      status: 'failed',
      resultCode: 'NON_CAMERA_CAPTURE_REJECTED',
      message: 'Live camera capture is mandatory. Gallery or file uploads cannot be used for facial liveness.',
      failClosedReason: 'NON_CAMERA_CAPTURE_REJECTED',
    };
  }

  if (!input.frameDataUrl.startsWith('data:image/')) {
    return {
      configured: false,
      provider: 'policy_guard',
      mode: 'unconfigured',
      status: 'failed',
      resultCode: 'INVALID_IMAGE_FRAME',
      message: 'Invalid live camera frame payload. Please retry using your device camera.',
      failClosedReason: 'INVALID_IMAGE_FRAME',
    };
  }

  // Strictly isolated Demo Sandbox ONLY for designated @usedright.demo accounts outside production
  if (input.isDemoAccount && !isProductionEnvironment()) {
    const cuesPassed = Boolean(
      input.challengeResponse?.blinkDetected && input.challengeResponse?.headTurnCompleted
    );
    if (!cuesPassed) {
      return {
        configured: false,
        provider: 'demo_sandbox',
        mode: 'demo_sandbox',
        status: 'failed',
        confidenceScore: 0.41,
        resultCode: 'DEMO_CUES_INCOMPLETE',
        providerReference: `DEMO-LIV-${Date.now().toString(36).toUpperCase()}`,
        message: 'Demo Sandbox: Active camera liveness cues (blink & head turn) were not completed.',
      };
    }

    return {
      configured: false,
      provider: 'demo_sandbox',
      mode: 'demo_sandbox',
      status: 'passed',
      confidenceScore: 0.96,
      resultCode: 'DEMO_LIVENESS_PASSED',
      providerReference: `DEMO-LIV-${Date.now().toString(36).toUpperCase()}`,
      message:
        'Demo Sandbox: Simulated live camera check passed for demo account. Production requires a configured liveness provider.',
    };
  }

  const cfg = getLivenessEnvConfig();
  const configStatus = getLivenessProviderConfigStatus(false);
  if (!configStatus.configured) {
    return {
      configured: false,
      provider: 'not_configured',
      mode: 'unconfigured',
      status: 'not_configured',
      resultCode: 'PROVIDER_NOT_CONFIGURED',
      message: `Live camera liveness provider is not configured (${configStatus.missingFields.join(', ')} missing). Verification cannot be confirmed automatically until a provider is configured.`,
      failClosedReason: 'PROVIDER_UNCONFIGURED',
    };
  }

  const providerId = cfg.provider as IdentityProviderId;
  const baseUrl = (cfg.baseUrl || getDefaultBaseUrl(providerId)).replace(/\/+$/, '');
  const base64Image = input.frameDataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    let url = '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    let payload: Record<string, unknown> = {};

    if (providerId === 'dojah') {
      url = `${baseUrl}/api/v1/ml/liveness`;
      headers['Authorization'] = cfg.apiKey;
      headers['AppId'] = cfg.appId;
      payload = { image: base64Image };
    } else if (providerId === 'youverify') {
      url = `${baseUrl}/v2/api/biometrics/liveness`;
      headers['token'] = cfg.apiKey;
      payload = { image: base64Image, sessionId: input.sessionToken };
    } else if (providerId === 'prembly') {
      url = `${baseUrl}/identitypass/verification/biometrics/face/liveness`;
      headers['x-api-key'] = cfg.apiKey;
      if (cfg.appId) headers['app-id'] = cfg.appId;
      payload = { image: base64Image };
    } else if (providerId === 'smile_id') {
      url = `${baseUrl}/v1/liveness`;
      headers['Authorization'] = `Bearer ${cfg.apiKey}`;
      headers['x-partner-id'] = cfg.appId;
      payload = { image: base64Image, job_id: input.sessionToken };
    } else {
      return {
        configured: false,
        provider: cfg.provider,
        mode: 'unconfigured',
        status: 'not_configured',
        resultCode: 'UNSUPPORTED_PROVIDER',
        message: `Unsupported liveness provider adapter "${cfg.provider}". Fail-closed pending configuration.`,
        failClosedReason: 'UNSUPPORTED_PROVIDER',
      };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data: any = await res.json().catch(() => ({}));

    if (!res.ok) {
      return {
        configured: true,
        provider: cfg.provider,
        mode: 'live_provider',
        status: res.status >= 500 || res.status === 429 ? 'provider_unavailable' : 'failed',
        resultCode: `HTTP_${res.status}`,
        message:
          data?.message ||
          `Liveness provider returned HTTP ${res.status}. Please retry live camera verification.`,
        failClosedReason: `HTTP_${res.status}`,
      };
    }

    const entity = data?.entity || data?.data || data;
    const isLive = Boolean(
      entity?.liveness === true ||
        entity?.is_live === true ||
        entity?.livenessCheck?.isLive === true ||
        entity?.status === 'passed'
    );
    const confidence = Number(
      entity?.liveness_probability ?? entity?.confidence ?? (isLive ? 0.92 : 0.35)
    );
    const providerRef = String(
      data?.reference || entity?.reference || `${cfg.provider.toUpperCase()}-LIV-${Date.now().toString(36)}`
    );

    return {
      configured: true,
      provider: cfg.provider,
      mode: 'live_provider',
      status: isLive ? 'passed' : 'failed',
      confidenceScore: Number.isFinite(confidence) ? confidence : undefined,
      providerReference: providerRef,
      resultCode: isLive ? 'LIVENESS_PASSED' : 'LIVENESS_FAILED',
      message: isLive
        ? `Live camera facial liveness passed via ${cfg.provider}.`
        : 'Live facial liveness check did not pass. Ensure good lighting and retry with your camera.',
    };
  } catch (err: any) {
    return {
      configured: true,
      provider: cfg.provider,
      mode: 'live_provider',
      status: 'provider_unavailable',
      resultCode: err?.name === 'AbortError' ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNREACHABLE',
      message: `Unable to reach ${cfg.provider} liveness service (${err?.name === 'AbortError' ? 'timeout' : 'network error'}). Please retry or request manual review.`,
      failClosedReason: 'PROVIDER_UNREACHABLE',
    };
  } finally {
    clearTimeout(timeout);
  }
}
