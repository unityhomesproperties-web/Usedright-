import { isProductionEnvironment } from '../environment.ts';
import type {
  FaceMatchInput,
  FaceMatchResult,
  IdentityProviderId,
} from './types.ts';

function getFaceMatchEnvConfig() {
  const enabled = String(process.env.IDENTITY_FACE_MATCH_ENABLED || 'false').trim().toLowerCase() === 'true';
  const provider = String(process.env.IDENTITY_FACE_MATCH_PROVIDER || '')
    .trim()
    .toLowerCase();
  const apiKey = String(process.env.IDENTITY_FACE_MATCH_API_KEY || '').trim();
  const appId = String(process.env.IDENTITY_LIVENESS_APP_ID || process.env.IDENTITY_NIN_APP_ID || '').trim();
  const baseUrl = String(process.env.IDENTITY_FACE_MATCH_BASE_URL || '').trim();
  return { enabled, provider, apiKey, appId, baseUrl };
}

export function getFaceMatchConfigStatus() {
  const cfg = getFaceMatchEnvConfig();
  return {
    enabled: cfg.enabled,
    configured: cfg.enabled && Boolean(cfg.provider && cfg.apiKey),
    provider: cfg.enabled ? cfg.provider || 'unconfigured' : 'disabled',
  };
}

export async function runOptionalFaceMatchWithAdapter(
  input: FaceMatchInput
): Promise<FaceMatchResult> {
  const cfg = getFaceMatchEnvConfig();

  // Strictly optional: stays 'not_performed' unless explicitly enabled AND configured
  if (!cfg.enabled) {
    return {
      enabled: false,
      configured: false,
      provider: 'disabled',
      mode: 'disabled',
      status: 'not_performed',
      message: 'Optional facial identity matching is not enabled.',
    };
  }

  if (input.isDemoAccount && !isProductionEnvironment()) {
    return {
      enabled: true,
      configured: false,
      provider: 'demo_sandbox',
      mode: 'demo_sandbox',
      status: 'matched',
      similarityScore: 0.94,
      providerReference: `DEMO-FM-${Date.now().toString(36).toUpperCase()}`,
      message: 'Demo Sandbox: Optional face match simulated as matched.',
    };
  }

  if (!cfg.provider || !cfg.apiKey) {
    return {
      enabled: true,
      configured: false,
      provider: 'unconfigured',
      mode: 'unconfigured',
      status: 'not_performed',
      message: 'Optional facial identity matching is enabled but provider credentials are missing.',
    };
  }

  const providerId = cfg.provider as IdentityProviderId;
  const defaultBase =
    providerId === 'dojah'
      ? 'https://api.dojah.io'
      : providerId === 'youverify'
      ? 'https://api.youverify.co'
      : 'https://api.prembly.com';
  const baseUrl = (cfg.baseUrl || defaultBase).replace(/\/+$/, '');
  const base64Image = input.livenessFrameDataUrl.replace(
    /^data:image\/[a-zA-Z0-9+.-]+;base64,/,
    ''
  );

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(`${baseUrl}/api/v1/kyc/photoid/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: cfg.apiKey,
        ...(cfg.appId ? { AppId: cfg.appId } : {}),
      },
      body: JSON.stringify({
        selfie_image: base64Image,
        reference: input.ninProviderReference || undefined,
      }),
      signal: controller.signal,
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        enabled: true,
        configured: true,
        provider: cfg.provider,
        mode: 'live_provider',
        status: 'pending',
        message: `Face match provider returned HTTP ${res.status}; queued for manual review.`,
      };
    }

    const matched = Boolean(
      data?.entity?.selfie?.match === true || data?.match === true || data?.status === true
    );
    const similarity = Number(data?.entity?.selfie?.confidence_value ?? (matched ? 0.9 : 0.4));
    return {
      enabled: true,
      configured: true,
      provider: cfg.provider,
      mode: 'live_provider',
      status: matched ? 'matched' : 'not_matched',
      similarityScore: Number.isFinite(similarity) ? similarity : undefined,
      providerReference: String(data?.reference || `${cfg.provider}-FM-${Date.now()}`),
      message: matched
        ? `Facial identity matched via ${cfg.provider}.`
        : 'Facial identity comparison did not match reference record.',
    };
  } catch {
    return {
      enabled: true,
      configured: true,
      provider: cfg.provider,
      mode: 'live_provider',
      status: 'pending',
      message: 'Face match provider unreachable; kept pending review.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
