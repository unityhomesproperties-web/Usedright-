export type CanonicalNinStatus =
  | 'not_started'
  | 'pending'
  | 'verified'
  | 'failed'
  | 'manual_review';

export type CanonicalLivenessStatus =
  | 'not_started'
  | 'pending'
  | 'awaiting_user'
  | 'in_progress'
  | 'passed'
  | 'failed'
  | 'manual_review'
  | 'needs_manual_review'
  | 'expired'
  | 'cancelled'
  | 'provider_unavailable'
  | 'not_configured';

export type CanonicalSessionStatus =
  | 'not_started'
  | 'awaiting_user'
  | 'in_progress'
  | 'passed'
  | 'failed'
  | 'needs_manual_review'
  | 'expired'
  | 'cancelled'
  | 'provider_unavailable'
  | 'not_configured';

export type CanonicalFaceMatchStatus =
  | 'not_performed'
  | 'pending'
  | 'matched'
  | 'not_matched';

export type IdentityProviderId = 'dojah' | 'youverify' | 'prembly' | 'smile_id';

export interface ProviderConfigStatus {
  configured: boolean;
  provider: string;
  mode: 'live_provider' | 'unconfigured' | 'demo_sandbox';
  missingFields: string[];
}

export interface ProviderSessionCreateInput {
  sessionId: string;
  userUid: string;
  subjectRole: 'customer' | 'vendor_rep';
  purpose: 'liveness' | 'nin' | 'face_match';
  nonceToken: string;
  callbackUrl?: string;
}

export interface ProviderSessionCreateResult {
  configured: boolean;
  provider: string;
  providerSessionId?: string;
  sessionUrl?: string;
  clientToken?: string;
  status: CanonicalSessionStatus;
  message: string;
}

export interface ProviderWebhookVerificationResult {
  valid: boolean;
  providerEventId?: string;
  reason?: string;
}

export interface ProviderResultNormalization {
  sessionId?: string;
  providerSessionId?: string;
  providerReference?: string;
  status: CanonicalSessionStatus;
  resultCode?: string;
  confidenceScore?: number;
  verifiedName?: string;
  message: string;
}

export interface IdentityVerificationProvider {
  readonly providerId: string;
  isConfigured(isDemoAccount?: boolean): ProviderConfigStatus;
  createSession(input: ProviderSessionCreateInput): Promise<ProviderSessionCreateResult>;
  getSessionStatus(providerSessionId: string): Promise<ProviderResultNormalization>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderWebhookVerificationResult;
  handleResult(payload: Record<string, unknown>): ProviderResultNormalization;
  cancelSession(providerSessionId: string): Promise<{ ok: boolean; status: CanonicalSessionStatus }>;
  requestDataDeletion(providerReference: string): Promise<{ ok: boolean; scheduled: boolean; message: string }>;
}

export interface NinLookupInput {
  nin: string; // Ephemeral in-memory only; NEVER persist or log plaintext NIN
  subjectName: string;
  subjectRole: 'customer' | 'vendor_rep';
  userUid: string;
  isDemoAccount: boolean;
}

export interface NinLookupResult {
  configured: boolean;
  provider: string;
  mode: 'live_provider' | 'unconfigured' | 'demo_sandbox';
  status: CanonicalNinStatus;
  verifiedName?: string;
  firstName?: string;
  lastName?: string;
  providerReference?: string;
  message: string;
  failClosedReason?: string;
}

export interface LivenessCheckInput {
  userUid: string;
  subjectRole: 'customer' | 'vendor_rep';
  captureSource: string;
  sessionToken: string;
  frameDataUrl: string;
  challengeResponse: {
    blinkDetected?: boolean;
    headTurnDirection?: 'left' | 'right' | 'center';
    headTurnCompleted?: boolean;
    cameraDeviceLabel?: string;
    capturedAt?: string;
  };
  isDemoAccount: boolean;
}

export interface LivenessCheckResult {
  configured: boolean;
  provider: string;
  mode: 'live_provider' | 'unconfigured' | 'demo_sandbox';
  status: CanonicalLivenessStatus;
  confidenceScore?: number;
  providerReference?: string;
  resultCode?: string;
  message: string;
  failClosedReason?: string;
}

export interface FaceMatchInput {
  userUid: string;
  subjectRole: 'customer' | 'vendor_rep';
  ninProviderReference?: string | null;
  livenessFrameDataUrl: string;
  isDemoAccount: boolean;
}

export interface FaceMatchResult {
  enabled: boolean;
  configured: boolean;
  provider: string;
  mode: 'live_provider' | 'disabled' | 'unconfigured' | 'demo_sandbox';
  status: CanonicalFaceMatchStatus;
  similarityScore?: number;
  providerReference?: string;
  message: string;
}

export interface IdentityAdapterError {
  code: 'UNCONFIGURED' | 'PROVIDER_ERROR' | 'INVALID_INPUT' | 'TIMEOUT';
  message: string;
}
