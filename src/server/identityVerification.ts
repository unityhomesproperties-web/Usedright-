import crypto from 'node:crypto';
import fs from 'node:fs';
import { and, desc, eq, gt, lt, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  fileAttachments,
  identityConsentRecords,
  identityVerificationAttempts,
  identityVerificationSessions,
  investigationCases,
  users,
  vendors,
} from '../db/schema.ts';
import { getOtpHmacSecret, isDemoModeAllowed } from './environment.ts';
import {
  ALLOWED_AVATAR_MIME_TYPES,
  decodeBase64FilePayload,
  deleteStoredFileObject,
  storeFileAttachment,
} from './fileStorage.ts';
import { appendImmutableAuditLog } from './repository.ts';
import { emitRealtimeEvent } from './realtimeHub.ts';
import { insertNotificationIdempotent } from './wishlistNotifications.ts';
import {
  getNinProviderConfigStatus,
  getNinWebhookSecret,
  lookupNinWithAdapter,
} from './identityVerification/ninAdapter.ts';
import {
  getLivenessProviderConfigStatus,
  getLivenessWebhookSecret,
  runLivenessCheckWithAdapter,
} from './identityVerification/livenessAdapter.ts';
import {
  getFaceMatchConfigStatus,
  runOptionalFaceMatchWithAdapter,
} from './identityVerification/faceMatchAdapter.ts';
import type {
  CanonicalFaceMatchStatus,
  CanonicalLivenessStatus,
  CanonicalNinStatus,
} from './identityVerification/types.ts';

import { inArray } from 'drizzle-orm';

export const IDENTITY_CONSENT_VERSION = '2026.1-NDPA';

export const NIN_DISCLOSURE_TEXT =
  'UrPlug uses your 11-digit National Identification Number (NIN) strictly to prevent fraud, verify marketplace participant identity via an authorised Nigerian NIMC-licensed verification provider, and detect duplicate accounts. Your full NIN is never stored in plain text or ordinary logs; only a cryptographic digest, AES-256 encrypted reference, masked last 4 digits, verified name, and consent timestamp are retained.';

export const LIVENESS_DISCLOSURE_TEXT =
  'To help protect your account, we need to confirm that you are a real person. Please complete a quick live camera check. Camera verification happens live in your browser with our authorised provider; gallery uploads are strictly disabled, and facial frames are NOT saved as your profile photo unless you explicitly opt in.';

export const LIVENESS_SPOOF_HONEST_DISCLOSURE =
  'Automated browser & provider liveness detects common photo/screen spoofs, but is never 100% immune to sophisticated replay attacks; duplicate identities or risk triggers remain subject to human compliance review.';

export function normalizeAndValidateNin(raw: string): {
  valid: boolean;
  normalized: string;
  last4: string;
  error?: string;
} {
  const normalized = String(raw || '').replace(/[\s-]+/g, '').trim();
  if (!/^\d{11}$/.test(normalized)) {
    return {
      valid: false,
      normalized: '',
      last4: '',
      error: 'NIN must be exactly 11 numeric digits.',
    };
  }
  return {
    valid: true,
    normalized,
    last4: normalized.slice(-4),
  };
}

function getNinSecretKey(): string {
  return String(process.env.NIN_HMAC_SECRET || '').trim() || getOtpHmacSecret();
}

function getNinAesKey(): Buffer {
  const raw =
    String(process.env.NIN_ENCRYPTION_KEY || process.env.NIN_ENCRYPTION_SECRET || '').trim() ||
    getNinSecretKey();
  return crypto.createHash('sha256').update(`urplug-nin-aes:${raw}`).digest();
}

export function encryptNinValue(normalizedNin: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getNinAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(normalizedNin, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptNinValue(encryptedPayload: string | null | undefined): string | null {
  if (!encryptedPayload) return null;
  const parts = String(encryptedPayload).split(':');
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getNinAesKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function getNinRetentionExpiryDate(): Date {
  const days = Math.max(1, Number(process.env.NIN_RETENTION_DAYS || 30));
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

export function hashNinHmac(normalizedNin: string): string {
  return crypto
    .createHmac('sha256', getNinSecretKey())
    .update(`nin:${normalizedNin}`)
    .digest('hex');
}

export function maskNinLast4(last4?: string | null): string {
  if (!last4) return 'Not verified';
  return `*******${String(last4).slice(-4)}`;
}

export function getIdentityProviderReadiness(isDemoAccount = false) {
  return {
    nin: getNinProviderConfigStatus(isDemoAccount),
    liveness: getLivenessProviderConfigStatus(isDemoAccount),
    faceMatch: getFaceMatchConfigStatus(),
    retentionDays: Math.max(7, Number(process.env.IDENTITY_RETENTION_DAYS || 90)),
  };
}

export async function recordIdentityConsent(params: {
  userUid: string;
  subjectRole: 'customer' | 'vendor_rep';
  consentScope: 'nin_verification' | 'liveness_capture' | 'face_match_optional';
  accepted: boolean;
  ipAddress?: string;
}): Promise<{ id: string; recordedAt: string; consentVersion: string }> {
  const disclosureText =
    params.consentScope === 'nin_verification'
      ? NIN_DISCLOSURE_TEXT
      : params.consentScope === 'liveness_capture'
      ? LIVENESS_DISCLOSURE_TEXT
      : 'Optional facial comparison against your verified NIN record portrait when explicitly enabled.';

  const id = `idc-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const ipHash = params.ipAddress
    ? crypto.createHmac('sha256', getNinSecretKey()).update(params.ipAddress).digest('hex').slice(0, 32)
    : null;

  const [inserted] = await db
    .insert(identityConsentRecords)
    .values({
      id,
      userUid: params.userUid,
      subjectRole: params.subjectRole,
      consentScope: params.consentScope,
      consentVersion: IDENTITY_CONSENT_VERSION,
      disclosureText,
      accepted: params.accepted,
      ipHash,
    })
    .returning();

  if (params.consentScope === 'nin_verification' && params.accepted) {
    await db
      .update(users)
      .set({
        ninConsentRecordedAt: inserted.recordedAt,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, params.userUid));
  }

  return {
    id: inserted.id,
    recordedAt: inserted.recordedAt.toISOString(),
    consentVersion: inserted.consentVersion,
  };
}

export async function hasRecordedConsent(
  userUid: string,
  consentScope: 'nin_verification' | 'liveness_capture' | 'face_match_optional'
): Promise<boolean> {
  const rows = await db
    .select()
    .from(identityConsentRecords)
    .where(
      and(
        eq(identityConsentRecords.userUid, userUid),
        eq(identityConsentRecords.consentScope, consentScope),
        eq(identityConsentRecords.accepted, true)
      )
    )
    .orderBy(desc(identityConsentRecords.recordedAt))
    .limit(1);
  return Boolean(rows[0]);
}

export async function listUserIdentityConsents(userUid: string) {
  return db
    .select()
    .from(identityConsentRecords)
    .where(eq(identityConsentRecords.userUid, userUid))
    .orderBy(desc(identityConsentRecords.recordedAt))
    .limit(20);
}

export async function verifyNinWithProvider(params: {
  uid: string;
  vendorId?: string | null;
  subjectRole: 'customer' | 'vendor_rep';
  nin: string;
  fullName: string;
  isDemoUser: boolean;
  actorRole: string;
  consentAccepted?: boolean;
  ipAddress?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  ninStatus: CanonicalNinStatus;
  ninVerifiedName?: string | null;
  maskedIdentifier: string;
  provider: string;
  mode: string;
  duplicateFlagged: boolean;
  investigationCaseId?: string;
  message: string;
}> {
  // Verify explicit NDPA consent prior to processing NIN
  if (params.consentAccepted === true) {
    await recordIdentityConsent({
      userUid: params.uid,
      subjectRole: params.subjectRole,
      consentScope: 'nin_verification',
      accepted: true,
      ipAddress: params.ipAddress,
    });
  }
  const consentOk = params.consentAccepted === true || (await hasRecordedConsent(params.uid, 'nin_verification'));
  if (!consentOk) {
    return {
      ok: false,
      statusCode: 400,
      ninStatus: 'not_started',
      maskedIdentifier: '',
      provider: 'consent_guard',
      mode: 'policy',
      duplicateFlagged: false,
      message: 'Explicit NDPA consent is required before submitting your NIN for verification.',
    };
  }

  const checked = normalizeAndValidateNin(params.nin);
  if (!checked.valid) {
    return {
      ok: false,
      statusCode: 400,
      ninStatus: 'failed',
      maskedIdentifier: '',
      provider: 'validation',
      mode: 'validation',
      duplicateFlagged: false,
      message: checked.error || 'Invalid NIN format.',
    };
  }

  // Cost guardrail: avoid re-calling paid NIN lookup providers when this account is already verified
  const ninHashForCache = hashNinHmac(checked.normalized);
  const [existingUserRow] = await db
    .select({
      ninStatus: users.ninStatus,
      ninHash: users.ninHash,
      ninLast4: users.ninLast4,
      ninVerifiedName: users.ninVerifiedName,
    })
    .from(users)
    .where(eq(users.uid, params.uid))
    .limit(1);
  if (
    existingUserRow &&
    existingUserRow.ninStatus === 'verified' &&
    existingUserRow.ninHash === ninHashForCache
  ) {
    return {
      ok: true,
      statusCode: 200,
      ninStatus: 'verified',
      ninVerifiedName: existingUserRow.ninVerifiedName,
      maskedIdentifier: maskNinLast4(existingUserRow.ninLast4 || checked.last4),
      provider: 'cached_pg_record',
      mode: 'cached',
      duplicateFlagged: false,
      message: 'This NIN is already verified on your account. No duplicate verification charge was incurred.',
    };
  }

  // Per-account retry throttle (max 6 NIN attempts in 60 minutes)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentAttempts = await db
    .select({ id: identityVerificationAttempts.id })
    .from(identityVerificationAttempts)
    .where(
      and(
        eq(identityVerificationAttempts.userUid, params.uid),
        eq(identityVerificationAttempts.verificationType, 'nin'),
        gt(identityVerificationAttempts.createdAt, oneHourAgo)
      )
    );
  if (recentAttempts.length >= 6 && !params.isDemoUser) {
    return {
      ok: false,
      statusCode: 429,
      ninStatus: 'manual_review',
      maskedIdentifier: maskNinLast4(checked.last4),
      provider: 'rate_guard',
      mode: 'rate_limit',
      duplicateFlagged: false,
      message: 'Too many NIN verification attempts in the last hour. Please wait before trying again.',
    };
  }

  const ninHash = hashNinHmac(checked.normalized);
  const maskedIdentifier = maskNinLast4(checked.last4);
  const attemptId = `idv-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  // Detect duplicate NIN HMAC digest across any other account (no plaintext stored)
  const duplicateRows = await db
    .select({ uid: users.uid, email: users.email, name: users.name })
    .from(users)
    .where(and(eq(users.ninHash, ninHash), ne(users.uid, params.uid)))
    .limit(5);

  if (duplicateRows.length > 0) {
    const caseId = `case-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const caseNumber = `CASE-${crypto.randomInt(100000, 999999)}`;
    await db.insert(investigationCases).values({
      id: caseId,
      caseNumber,
      title: `Duplicate NIN hash detected on ${params.subjectRole} verification`,
      caseType: 'nin_duplicate',
      severity: 'high',
      status: 'open',
      subjectType: 'user',
      subjectId: params.uid,
      openedByUid: 'system',
      summary: `Submitted NIN (${maskedIdentifier}) matched an existing HMAC digest on ${duplicateRows.length} other account(s). Held for Risk & Fraud review.`,
    });

    await db.insert(identityVerificationAttempts).values({
      id: attemptId,
      userUid: params.uid,
      vendorId: params.vendorId || null,
      subjectRole: params.subjectRole,
      verificationType: 'nin',
      provider: params.isDemoUser && isDemoModeAllowed() ? 'demo_sandbox' : 'nin_dedup_guard',
      providerReference: caseNumber,
      status: 'manual_review',
      maskedIdentifier,
      failureReason: 'Duplicate NIN digest detected across accounts.',
      metadata: { investigationCaseId: caseId, duplicateAccountCount: duplicateRows.length },
    });

    await db
      .update(users)
      .set({
        ninStatus: 'manual_review',
        ninLast4: checked.last4,
        ninHash,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, params.uid));

    if (params.vendorId) {
      await db
        .update(vendors)
        .set({ repNinStatus: 'manual_review', updatedAt: new Date() })
        .where(eq(vendors.id, params.vendorId));
    }

    await appendImmutableAuditLog({
      actorId: params.uid,
      actorRole: params.actorRole,
      actorType: params.subjectRole === 'vendor_rep' ? 'vendor' : 'buyer',
      department: 'support_disputes',
      action: 'nin_duplicate_detected',
      targetType: 'investigation_case',
      targetId: caseId,
      afterState: { maskedIdentifier, investigationCaseId: caseId, caseNumber },
      reason: 'Automated duplicate NIN HMAC hash guard triggered Risk investigation case.',
    });

    for (const riskRecipient of ['staff-risk-uid', 'owner-uid']) {
      await insertNotificationIdempotent({
        recipientUid: riskRecipient,
        recipientRole: 'admin',
        title: `Fraud Alert: Duplicate NIN (${caseNumber})`,
        message: `Account ${params.fullName} submitted a NIN (${maskedIdentifier}) matching another registered account. Case ${caseNumber} opened.`,
        type: 'safety',
        category: 'investigation',
        vendorId: params.vendorId || undefined,
        actionLabel: 'Open Investigations',
        metadata: { investigationCaseId: caseId, caseNumber, targetUid: params.uid },
        dedupKey: `nin-dup-${caseId}-${riskRecipient}`,
      });
    }

    return {
      ok: false,
      statusCode: 409,
      ninStatus: 'manual_review',
      maskedIdentifier,
      provider: 'nin_dedup_guard',
      mode: 'duplicate_guard',
      duplicateFlagged: true,
      investigationCaseId: caseId,
      message: `Duplicate NIN detected. This submission has been flagged (${caseNumber}) for Risk & Fraud compliance review.`,
    };
  }

  // Call modular provider adapter (fail-closed unconfigured unless credentials present OR demo sandbox in non-prod)
  const providerResult = await lookupNinWithAdapter({
    nin: checked.normalized,
    subjectName: params.fullName,
    subjectRole: params.subjectRole,
    userUid: params.uid,
    isDemoAccount: params.isDemoUser && isDemoModeAllowed(),
  });

  // Live-provider name-token similarity guard: flag total name mismatch for compliance review
  let finalStatus: CanonicalNinStatus = providerResult.status;
  let finalMessage = providerResult.message;
  if (providerResult.mode === 'live_provider' && providerResult.status === 'verified' && providerResult.verifiedName) {
    const tokenize = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2);
    const submittedTokens = new Set(tokenize(params.fullName));
    const verifiedTokens = tokenize(providerResult.verifiedName);
    const overlap = verifiedTokens.filter((t) => submittedTokens.has(t));
    if (submittedTokens.size > 0 && verifiedTokens.length > 0 && overlap.length === 0) {
      finalStatus = 'manual_review';
      finalMessage =
        'NIN lookup succeeded, but the verified name does not match the registered account name. Routed for compliance review.';
      await db
        .insert(investigationCases)
        .values({
          id: `case-ninm-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
          caseNumber: `CASE-${crypto.randomInt(100000, 999999)}`,
          title: 'NIN verified name mismatch requires compliance review',
          caseType: 'nin_name_mismatch',
          severity: 'medium',
          status: 'open',
          subjectType: params.vendorId ? 'vendor' : 'user',
          subjectId: params.vendorId || params.uid,
          openedByUid: 'system',
          summary: `Provider-verified NIN name did not share meaningful name tokens with account name (${maskedIdentifier}).`,
        })
        .onConflictDoNothing();
    }
  }

  await db.insert(identityVerificationAttempts).values({
    id: attemptId,
    userUid: params.uid,
    vendorId: params.vendorId || null,
    subjectRole: params.subjectRole,
    verificationType: 'nin',
    provider: providerResult.provider,
    providerReference: providerResult.providerReference || null,
    status: finalStatus,
    maskedIdentifier,
    failureReason: finalStatus === 'verified' ? null : finalMessage,
    metadata: {
      mode: providerResult.mode,
      failClosedReason: providerResult.failClosedReason || null,
    },
  });

  const ninEncrypted = encryptNinValue(checked.normalized);
  const ninRetentionExpiresAt = getNinRetentionExpiryDate();
  const userPatch: Partial<typeof users.$inferInsert> = {
    ninStatus: finalStatus,
    ninLast4: checked.last4,
    ninHash,
    ninEncrypted,
    ninRetentionExpiresAt,
    updatedAt: new Date(),
  };

  if (finalStatus === 'verified') {
    const resolvedLegalName = providerResult.verifiedName || params.fullName.toUpperCase();
    userPatch.ninVerifiedAt = new Date();
    userPatch.ninVerifiedName = resolvedLegalName;
    userPatch.verifiedLegalName = resolvedLegalName;
    userPatch.ninMismatchReported = false;
    userPatch.ninMismatchNotes = null;
    userPatch.ninProviderRef = providerResult.providerReference || null;
  }

  await db.update(users).set(userPatch).where(eq(users.uid, params.uid));

  if (params.vendorId) {
    await db
      .update(vendors)
      .set({ repNinStatus: finalStatus, updatedAt: new Date() })
      .where(eq(vendors.id, params.vendorId));
  }

  await appendImmutableAuditLog({
    actorId: params.uid,
    actorRole: params.actorRole,
    actorType: params.subjectRole === 'vendor_rep' ? 'vendor' : 'buyer',
    department: 'vendor_marketplace',
    action: `nin_${finalStatus}_${providerResult.mode}`,
    targetType: 'user',
    targetId: params.uid,
    afterState: {
      maskedIdentifier,
      ninStatus: finalStatus,
      provider: providerResult.provider,
      mode: providerResult.mode,
      subjectRole: params.subjectRole,
    },
    reason: finalMessage,
  });

  if (providerResult.mode === 'unconfigured') {
    return {
      ok: false,
      statusCode: 503,
      ninStatus: finalStatus,
      maskedIdentifier,
      provider: providerResult.provider,
      mode: providerResult.mode,
      duplicateFlagged: false,
      message: finalMessage,
    };
  }

  if (finalStatus !== 'verified') {
    return {
      ok: false,
      statusCode: finalStatus === 'manual_review' ? 202 : 422,
      ninStatus: finalStatus,
      maskedIdentifier,
      provider: providerResult.provider,
      mode: providerResult.mode,
      duplicateFlagged: false,
      message: finalMessage,
    };
  }

  return {
    ok: true,
    statusCode: 200,
    ninStatus: 'verified',
    ninVerifiedName: providerResult.verifiedName || params.fullName.toUpperCase(),
    maskedIdentifier,
    provider: providerResult.provider,
    mode: providerResult.mode,
    duplicateFlagged: false,
    message: providerResult.message,
  };
}

export async function createLivenessSession(params: {
  uid: string;
  vendorId?: string | null;
  subjectRole: 'customer' | 'vendor_rep';
  consentAccepted?: boolean;
  isDemoUser: boolean;
  ipAddress?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  sessionId?: string;
  nonceToken?: string;
  expiresAt?: string;
  challengeActions?: string[];
  providerStatus?: ReturnType<typeof getLivenessProviderConfigStatus>;
  spoofDisclosure: string;
  message: string;
}> {
  if (params.consentAccepted === true) {
    await recordIdentityConsent({
      userUid: params.uid,
      subjectRole: params.subjectRole,
      consentScope: 'liveness_capture',
      accepted: true,
      ipAddress: params.ipAddress,
    });
  }
  const consentOk = params.consentAccepted === true || (await hasRecordedConsent(params.uid, 'liveness_capture'));
  if (!consentOk) {
    return {
      ok: false,
      statusCode: 400,
      spoofDisclosure: LIVENESS_SPOOF_HONEST_DISCLOSURE,
      message: 'Accept the live camera liveness disclosure before starting capture.',
    };
  }

  // Cost guardrail: avoid starting duplicate paid liveness sessions for already-passed accounts
  const [existingLivenessUser] = await db
    .select({ livenessStatus: users.livenessStatus })
    .from(users)
    .where(eq(users.uid, params.uid))
    .limit(1);
  if (existingLivenessUser?.livenessStatus === 'passed') {
    return {
      ok: true,
      statusCode: 200,
      spoofDisclosure: LIVENESS_SPOOF_HONEST_DISCLOSURE,
      message: 'Your live facial verification is already complete. No new session is needed.',
    };
  }

  // Throttle liveness session creation (max 10 per hour for non-demo accounts)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentSessions = await db
    .select({ id: identityVerificationSessions.id })
    .from(identityVerificationSessions)
    .where(
      and(
        eq(identityVerificationSessions.userUid, params.uid),
        eq(identityVerificationSessions.verificationType, 'liveness'),
        gt(identityVerificationSessions.createdAt, oneHourAgo)
      )
    );
  if (recentSessions.length >= 10 && !params.isDemoUser) {
    return {
      ok: false,
      statusCode: 429,
      spoofDisclosure: LIVENESS_SPOOF_HONEST_DISCLOSURE,
      message: 'Too many liveness sessions started recently. Please wait 15 minutes before retrying.',
    };
  }

  const providerStatus = getLivenessProviderConfigStatus(params.isDemoUser && isDemoModeAllowed());
  const sessionId = `lvs-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const nonceToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min single-use window
  const challengeActions = ['look_center', 'blink_eyes', 'turn_head_left'];
  const providerSessionId = `${providerStatus.provider.toUpperCase()}-SESS-${sessionId}`;

  await db.insert(identityVerificationSessions).values({
    id: sessionId,
    userUid: params.uid,
    vendorId: params.vendorId || null,
    subjectRole: params.subjectRole,
    verificationType: 'liveness',
    purpose: params.subjectRole === 'vendor_rep' ? 'vendor_rep_liveness' : 'customer_liveness',
    provider: providerStatus.provider,
    providerSessionId,
    nonceToken,
    challengeActions,
    status: 'awaiting_user',
    providerStatus: providerStatus.configured ? 'awaiting_user' : providerStatus.mode === 'demo_sandbox' ? 'demo_sandbox' : 'not_configured',
    expiresAt,
  });

  await db
    .update(users)
    .set({ livenessStatus: 'awaiting_user', updatedAt: new Date() })
    .where(eq(users.uid, params.uid));

  return {
    ok: true,
    statusCode: 201,
    sessionId,
    nonceToken,
    expiresAt: expiresAt.toISOString(),
    challengeActions,
    providerStatus,
    spoofDisclosure: LIVENESS_SPOOF_HONEST_DISCLOSURE,
    message: 'Single-use live camera liveness session initialized.',
  };
}

export async function cancelLivenessSession(params: {
  uid: string;
  sessionId?: string;
  nonceToken?: string;
}): Promise<{ ok: boolean; statusCode: number; status: CanonicalLivenessStatus; message: string }> {
  const filter = params.nonceToken
    ? and(
        eq(identityVerificationSessions.nonceToken, params.nonceToken),
        eq(identityVerificationSessions.userUid, params.uid)
      )
    : params.sessionId
    ? and(
        eq(identityVerificationSessions.id, params.sessionId),
        eq(identityVerificationSessions.userUid, params.uid)
      )
    : eq(identityVerificationSessions.userUid, params.uid);

  const [updated] = await db
    .update(identityVerificationSessions)
    .set({ status: 'cancelled', cancelledAt: new Date() })
    .where(
      and(
        filter,
        inArray(identityVerificationSessions.status, ['pending', 'awaiting_user', 'in_progress'])
      )
    )
    .returning();

  if (!updated) {
    return {
      ok: false,
      statusCode: 404,
      status: 'cancelled',
      message: 'No active camera session found to cancel.',
    };
  }

  await db
    .update(users)
    .set({ livenessStatus: 'cancelled', updatedAt: new Date() })
    .where(eq(users.uid, params.uid));

  return {
    ok: true,
    statusCode: 200,
    status: 'cancelled',
    message: 'Camera verification session cancelled cleanly.',
  };
}

export async function requestCameraUnavailableManualReview(params: {
  uid: string;
  vendorId?: string | null;
  subjectRole: 'customer' | 'vendor_rep';
  reason: string;
}): Promise<{ ok: boolean; statusCode: number; livenessStatus: CanonicalLivenessStatus; caseId: string; message: string }> {
  const cleanReason = String(params.reason || '').trim();
  const subjectType = params.vendorId ? 'vendor' : 'user';
  const subjectId = params.vendorId || params.uid;

  const existingOpen = await db
    .select({ id: investigationCases.id, caseNumber: investigationCases.caseNumber })
    .from(investigationCases)
    .where(
      and(
        eq(investigationCases.subjectType, subjectType),
        eq(investigationCases.subjectId, subjectId),
        eq(investigationCases.status, 'open'),
        eq(
          investigationCases.title,
          `Camera unavailable manual verification request (${params.subjectRole})`
        )
      )
    )
    .limit(1);

  const caseId =
    existingOpen[0]?.id || `case-cam-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const caseNumber = existingOpen[0]?.caseNumber || `CASE-${crypto.randomInt(100000, 999999)}`;

  if (!existingOpen[0]) {
    await db.insert(investigationCases).values({
      id: caseId,
      caseNumber,
      title: `Camera unavailable manual verification request (${params.subjectRole})`,
      caseType: 'manual_verification',
      severity: 'low',
      status: 'open',
      subjectType,
      subjectId,
      openedByUid: params.uid,
      summary:
        cleanReason ||
        'User requested manual identity verification because a live device camera was unavailable. No gallery upload was accepted.',
    });
  }

  await db.insert(identityVerificationAttempts).values({
    id: `idv-man-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
    userUid: params.uid,
    vendorId: params.vendorId || null,
    subjectRole: params.subjectRole,
    verificationType: 'liveness',
    provider: 'manual_review_fallback',
    providerReference: caseNumber,
    status: 'needs_manual_review',
    maskedIdentifier: caseNumber,
    failureReason: null,
    metadata: { manualFallbackReason: cleanReason },
  });

  await db
    .update(users)
    .set({ livenessStatus: 'needs_manual_review', updatedAt: new Date() })
    .where(eq(users.uid, params.uid));

  if (params.vendorId) {
    await db
      .update(vendors)
      .set({ repLivenessStatus: 'needs_manual_review', updatedAt: new Date() })
      .where(eq(vendors.id, params.vendorId));
  }

  for (const reviewer of ['staff-vendor-uid', 'staff-risk-1', 'owner-uid']) {
    await insertNotificationIdempotent({
      recipientUid: reviewer,
      recipientRole: 'admin',
      title: `Manual Identity Check Requested (${caseNumber})`,
      message: `Account ${params.uid} requested manual identity review because camera capture is unavailable.`,
      type: 'verification',
      category: 'verification',
      vendorId: params.vendorId || undefined,
      actionLabel: 'Open Verification Queue',
      dedupKey: `man-cam-${caseId}-${reviewer}`,
    });
  }

  return {
    ok: true,
    statusCode: 202,
    livenessStatus: 'needs_manual_review',
    caseId,
    message: `Manual identity verification request submitted (${caseNumber}). Gallery photo uploads are never used for automated liveness.`,
  };
}

export async function completeLivenessVerification(params: {
  uid: string;
  vendorId?: string | null;
  subjectRole: 'customer' | 'vendor_rep';
  nonceToken: string;
  captureSource: string;
  imageBase64: string;
  mimeType: string;
  blinkDetected: boolean;
  headTurnCompleted: boolean;
  headTurnDirection?: 'left' | 'right' | 'center';
  saveAsProfileAvatar?: boolean;
  isDemoUser: boolean;
  actorRole: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  livenessStatus: CanonicalLivenessStatus;
  faceMatchStatus: CanonicalFaceMatchStatus;
  profileAvatarFileId?: string | null;
  livenessAvatarConsent: boolean;
  provider: string;
  mode: string;
  message: string;
}> {
  if (params.captureSource !== 'live_camera') {
    return {
      ok: false,
      statusCode: 400,
      livenessStatus: 'failed',
      faceMatchStatus: 'not_performed',
      livenessAvatarConsent: false,
      provider: 'policy_guard',
      mode: 'policy',
      message: 'Live camera capture is mandatory. Gallery or file uploads cannot be used for liveness verification.',
    };
  }

  const mime = String(params.mimeType || '').toLowerCase().trim();
  if (!ALLOWED_AVATAR_MIME_TYPES.has(mime)) {
    return {
      ok: false,
      statusCode: 400,
      livenessStatus: 'failed',
      faceMatchStatus: 'not_performed',
      livenessAvatarConsent: false,
      provider: 'validation',
      mode: 'validation',
      message: 'Unsupported camera frame format. Use JPEG, PNG, or WebP.',
    };
  }

  // Atomically consume single-use expiring session token (anti-replay)
  const now = new Date();
  const [consumedSession] = await db
    .update(identityVerificationSessions)
    .set({ status: 'in_progress', usedAt: now })
    .where(
      and(
        eq(identityVerificationSessions.nonceToken, params.nonceToken),
        eq(identityVerificationSessions.userUid, params.uid),
        inArray(identityVerificationSessions.status, ['pending', 'awaiting_user']),
        gt(identityVerificationSessions.expiresAt, now)
      )
    )
    .returning();

  if (!consumedSession) {
    return {
      ok: false,
      statusCode: 400,
      livenessStatus: 'failed',
      faceMatchStatus: 'not_performed',
      livenessAvatarConsent: false,
      provider: 'anti_replay_guard',
      mode: 'session_invalid',
      message: 'Liveness session token is invalid, expired, cancelled, or already used. Start a new camera session.',
    };
  }

  const frameDataUrl = params.imageBase64.startsWith('data:')
    ? params.imageBase64
    : `data:${mime};base64,${params.imageBase64}`;

  const demoAllowed = params.isDemoUser && isDemoModeAllowed();
  const adapterResult = await runLivenessCheckWithAdapter({
    userUid: params.uid,
    subjectRole: params.subjectRole,
    captureSource: params.captureSource,
    sessionToken: consumedSession.nonceToken,
    frameDataUrl,
    challengeResponse: {
      blinkDetected: params.blinkDetected,
      headTurnCompleted: params.headTurnCompleted,
      headTurnDirection: params.headTurnDirection || 'left',
      capturedAt: now.toISOString(),
    },
    isDemoAccount: demoAllowed,
  });

  await db
    .update(identityVerificationSessions)
    .set({
      status: adapterResult.status,
      provider: adapterResult.provider,
      resultCode: adapterResult.resultCode || null,
      providerStatus: adapterResult.status,
    })
    .where(eq(identityVerificationSessions.id, consumedSession.id));

  // Only persist live frame to private avatar storage if the user explicitly opted in!
  let storedAvatarId: string | undefined;
  const avatarConsent = Boolean(params.saveAsProfileAvatar);
  if (avatarConsent && adapterResult.status === 'passed') {
    const buffer = decodeBase64FilePayload(params.imageBase64);
    const stored = await storeFileAttachment({
      ownerUid: params.uid,
      fileName: `liveness-avatar-${Date.now()}.jpg`,
      mimeType: mime,
      buffer,
      visibility: 'private_avatar',
      maxBytes: 5 * 1024 * 1024,
    });
    storedAvatarId = stored.id;
  }

  // Optional biometric face match strictly disabled unless configured
  const userRows = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
  const faceMatchResult = await runOptionalFaceMatchWithAdapter({
    userUid: params.uid,
    subjectRole: params.subjectRole,
    ninProviderReference: userRows[0]?.ninProviderRef,
    livenessFrameDataUrl: frameDataUrl,
    isDemoAccount: demoAllowed,
  });

  await db.insert(identityVerificationAttempts).values({
    id: `idv-liv-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    userUid: params.uid,
    vendorId: params.vendorId || null,
    subjectRole: params.subjectRole,
    verificationType: 'liveness',
    provider: adapterResult.provider,
    providerReference: adapterResult.providerReference || consumedSession.id,
    status: adapterResult.status,
    maskedIdentifier: storedAvatarId || consumedSession.id,
    failureReason: adapterResult.status === 'passed' ? null : adapterResult.message,
    metadata: {
      captureSource: params.captureSource,
      blinkDetected: params.blinkDetected,
      headTurnCompleted: params.headTurnCompleted,
      avatarConsent,
      faceMatchStatus: faceMatchResult.status,
      mode: adapterResult.mode,
    },
  });

  const userUpdate: Partial<typeof users.$inferInsert> = {
    livenessStatus: adapterResult.status,
    livenessProviderRef: adapterResult.providerReference || consumedSession.id,
    livenessAvatarConsent: avatarConsent,
    faceMatchStatus: faceMatchResult.status,
    updatedAt: now,
  };
  if (adapterResult.status === 'passed') {
    userUpdate.livenessVerifiedAt = now;
  }
  if (storedAvatarId) {
    userUpdate.profileAvatarFileId = storedAvatarId;
  }
  await db.update(users).set(userUpdate).where(eq(users.uid, params.uid));

  if (params.vendorId) {
    await db
      .update(vendors)
      .set({
        repLivenessStatus: adapterResult.status,
        repFaceMatchStatus: faceMatchResult.status,
        updatedAt: now,
      })
      .where(eq(vendors.id, params.vendorId));
  }

  await appendImmutableAuditLog({
    actorId: params.uid,
    actorRole: params.actorRole,
    actorType: params.subjectRole === 'vendor_rep' ? 'vendor' : 'buyer',
    department: 'vendor_marketplace',
    action: `liveness_${adapterResult.status}_${adapterResult.mode}`,
    targetType: 'user',
    targetId: params.uid,
    afterState: {
      livenessStatus: adapterResult.status,
      faceMatchStatus: faceMatchResult.status,
      avatarConsent,
      profileAvatarFileId: storedAvatarId || null,
      subjectRole: params.subjectRole,
    },
    reason: adapterResult.message,
  });

  if (adapterResult.mode === 'unconfigured') {
    return {
      ok: false,
      statusCode: 503,
      livenessStatus: adapterResult.status,
      faceMatchStatus: faceMatchResult.status,
      profileAvatarFileId: userRows[0]?.profileAvatarFileId || null,
      livenessAvatarConsent: avatarConsent,
      provider: adapterResult.provider,
      mode: adapterResult.mode,
      message: adapterResult.message,
    };
  }

  const ok = adapterResult.status === 'passed';
  emitRealtimeEvent({
    eventType: 'verification.updated',
    recipientUids: [params.uid],
    vendorIds: params.vendorId ? [params.vendorId] : undefined,
    adminStaff: true,
    payload: {
      uid: params.uid,
      vendorId: params.vendorId || null,
      verificationType: 'liveness',
      livenessStatus: adapterResult.status,
      faceMatchStatus: faceMatchResult.status,
    },
  });
  return {
    ok,
    statusCode: ok ? 200 : adapterResult.status === 'manual_review' ? 202 : 422,
    livenessStatus: adapterResult.status,
    faceMatchStatus: faceMatchResult.status,
    profileAvatarFileId: storedAvatarId || userRows[0]?.profileAvatarFileId || null,
    livenessAvatarConsent: avatarConsent,
    provider: adapterResult.provider,
    mode: adapterResult.mode,
    message: adapterResult.message,
  };
}

export async function uploadVoluntaryProfileAvatar(params: {
  uid: string;
  imageBase64: string;
  mimeType: string;
  fileName: string;
}): Promise<{ ok: boolean; statusCode: number; profileAvatarFileId?: string; message: string }> {
  const mime = String(params.mimeType || '').toLowerCase().trim();
  if (!ALLOWED_AVATAR_MIME_TYPES.has(mime)) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Unsupported profile photo format. Upload JPEG, PNG, or WebP.',
    };
  }
  const buffer = decodeBase64FilePayload(params.imageBase64);
  const stored = await storeFileAttachment({
    ownerUid: params.uid,
    fileName: params.fileName || 'profile-avatar.jpg',
    mimeType: mime,
    buffer,
    visibility: 'private_avatar',
    maxBytes: 5 * 1024 * 1024,
  });

  await db
    .update(users)
    .set({ profileAvatarFileId: stored.id, updatedAt: new Date() })
    .where(eq(users.uid, params.uid));

  return {
    ok: true,
    statusCode: 200,
    profileAvatarFileId: stored.id,
    message: 'Profile avatar uploaded privately. This does not alter NIN or facial liveness verification status.',
  };
}

export function verifyIdentityWebhookSignature(params: {
  provider: string;
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
}): boolean {
  const secret =
    params.provider === 'liveness' ? getLivenessWebhookSecret() : getNinWebhookSecret();
  if (!secret) return false;

  const sigHeader = String(
    params.headers['x-dojah-signature'] ||
      params.headers['x-youverify-signature'] ||
      params.headers['x-prembly-signature'] ||
      params.headers['x-smileid-signature'] ||
      params.headers['x-signature'] ||
      ''
  ).trim();
  if (!sigHeader) return false;

  // Optional webhook timestamp replay protection if header supplied
  const tsHeader = String(params.headers['x-webhook-timestamp'] || '').trim();
  if (tsHeader) {
    const tsMs = Number(tsHeader) > 1e12 ? Number(tsHeader) : Number(tsHeader) * 1000;
    if (Number.isFinite(tsMs) && Math.abs(Date.now() - tsMs) > 15 * 60 * 1000) {
      return false;
    }
  }

  const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
  const sigBuf = Buffer.from(sigHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function handleIdentityWebhookEvent(params: {
  provider: string;
  payload: Record<string, any>;
}): Promise<{ ok: boolean; updated: boolean; message: string }> {
  const ref = String(
    params.payload?.reference || params.payload?.data?.reference || params.payload?.entity?.reference || ''
  ).trim();
  const eventId = String(
    params.payload?.eventId || params.payload?.event_id || params.payload?.id || ''
  ).trim();
  if (!ref) {
    return { ok: false, updated: false, message: 'Missing provider reference in webhook payload.' };
  }

  const attempts = await db
    .select()
    .from(identityVerificationAttempts)
    .where(eq(identityVerificationAttempts.providerReference, ref))
    .limit(1);
  if (!attempts[0]) {
    return { ok: true, updated: false, message: 'No matching local verification attempt found.' };
  }

  const attempt = attempts[0];
  const namedProviders = new Set(['dojah', 'youverify', 'prembly', 'faceki', 'smile_id']);
  if (
    namedProviders.has(params.provider.toLowerCase()) &&
    attempt.provider.toLowerCase() !== params.provider.toLowerCase()
  ) {
    return {
      ok: false,
      updated: false,
      message: 'Webhook provider does not match verification attempt provider.',
    };
  }

  // Idempotency & anti-replay check on associated verification session if present
  const linkedSessions = await db
    .select()
    .from(identityVerificationSessions)
    .where(eq(identityVerificationSessions.providerSessionId, ref))
    .limit(1);
  const linkedSession = linkedSessions[0];
  if (linkedSession) {
    if (linkedSession.userUid !== attempt.userUid) {
      return { ok: false, updated: false, message: 'Webhook session-to-user binding mismatch.' };
    }
    const existingIds = Array.isArray(linkedSession.webhookEventIds) ? linkedSession.webhookEventIds : [];
    if (eventId && existingIds.includes(eventId)) {
      return { ok: true, updated: false, message: `Webhook event ${eventId} already processed.` };
    }
    if (eventId) {
      await db
        .update(identityVerificationSessions)
        .set({ webhookEventIds: [...existingIds, eventId] })
        .where(eq(identityVerificationSessions.id, linkedSession.id));
    }
  }

  // Prevent replay/downgrade once attempt reached terminal verified/passed status
  if (attempt.status === 'verified' || attempt.status === 'passed') {
    return {
      ok: true,
      updated: false,
      message: `Verification attempt ${attempt.id} is already in terminal ${attempt.status} state.`,
    };
  }

  const eventStatusRaw = String(params.payload?.status || params.payload?.data?.status || '').toLowerCase();
  const isSuccess = eventStatusRaw === 'verified' || eventStatusRaw === 'passed' || eventStatusRaw === 'success';
  const nextStatus =
    attempt.verificationType === 'liveness'
      ? isSuccess
        ? 'passed'
        : eventStatusRaw === 'manual_review' || eventStatusRaw === 'needs_manual_review'
        ? 'needs_manual_review'
        : 'failed'
      : isSuccess
      ? 'verified'
      : 'failed';

  await db
    .update(identityVerificationAttempts)
    .set({ status: nextStatus })
    .where(eq(identityVerificationAttempts.id, attempt.id));

  if (attempt.verificationType === 'nin') {
    await db
      .update(users)
      .set({
        ninStatus: nextStatus,
        ...(nextStatus === 'verified' ? { ninVerifiedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.uid, attempt.userUid));
    if (attempt.vendorId) {
      await db
        .update(vendors)
        .set({ repNinStatus: nextStatus, updatedAt: new Date() })
        .where(eq(vendors.id, attempt.vendorId));
    }
  } else if (attempt.verificationType === 'liveness') {
    await db
      .update(users)
      .set({
        livenessStatus: nextStatus,
        ...(nextStatus === 'passed' ? { livenessVerifiedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.uid, attempt.userUid));
    if (attempt.vendorId) {
      await db
        .update(vendors)
        .set({ repLivenessStatus: nextStatus, updatedAt: new Date() })
        .where(eq(vendors.id, attempt.vendorId));
    }
  }

  await appendImmutableAuditLog({
    actorId: `webhook:${params.provider}`,
    actorRole: 'system',
    actorType: 'system',
    department: 'technical_platform',
    action: 'identity_webhook_processed',
    targetType: 'user',
    targetId: attempt.userUid,
    afterState: { provider: params.provider, reference: ref, status: nextStatus },
    reason: 'Processed HMAC-verified asynchronous identity verification webhook.',
  });

  emitRealtimeEvent({
    eventType: 'verification.updated',
    recipientUids: [attempt.userUid],
    vendorIds: attempt.vendorId ? [attempt.vendorId] : undefined,
    adminStaff: true,
    payload: {
      uid: attempt.userUid,
      vendorId: attempt.vendorId || null,
      verificationType: attempt.verificationType,
      status: nextStatus,
    },
  });

  return { ok: true, updated: true, message: `Updated ${attempt.verificationType} status to ${nextStatus}.` };
}

export async function runIdentityRetentionCleanup(): Promise<{
  expiredSessionsMarked: number;
  oldFilesPurged: number;
  expiredNinEncryptedPurged: number;
}> {
  const now = new Date();
  const expired = await db
    .update(identityVerificationSessions)
    .set({ status: 'expired' })
    .where(
      and(
        inArray(identityVerificationSessions.status, ['pending', 'awaiting_user', 'in_progress']),
        lt(identityVerificationSessions.expiresAt, now)
      )
    )
    .returning({ id: identityVerificationSessions.id });

  const purgedNin = await db
    .update(users)
    .set({ ninEncrypted: null, updatedAt: now })
    .where(lt(users.ninRetentionExpiresAt, now))
    .returning({ uid: users.uid });

  const retentionDays = Math.max(7, Number(process.env.IDENTITY_RETENTION_DAYS || 90));
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  // Purge temporary non-profile avatars older than retention window
  const oldFiles = await db
    .select()
    .from(fileAttachments)
    .where(
      and(
        eq(fileAttachments.visibility, 'private_avatar'),
        lt(fileAttachments.createdAt, cutoff)
      )
    )
    .limit(50);

  let oldFilesPurged = 0;
  for (const f of oldFiles) {
    const activeOwner = await db
      .select({ uid: users.uid })
      .from(users)
      .where(eq(users.profileAvatarFileId, f.id))
      .limit(1);
    if (activeOwner[0]) continue; // Keep explicitly consented active profile avatars

    try {
      await deleteStoredFileObject(f.storageKey);
    } catch {
      // Ignore storage deletion error on retention cleanup
    }
    await db.delete(fileAttachments).where(eq(fileAttachments.id, f.id));
    oldFilesPurged += 1;
  }

  return {
    expiredSessionsMarked: expired.length,
    oldFilesPurged,
    expiredNinEncryptedPurged: purgedNin.length,
  };
}

export async function listUserVerificationAttempts(uid: string) {
  return db
    .select()
    .from(identityVerificationAttempts)
    .where(eq(identityVerificationAttempts.userUid, uid))
    .orderBy(desc(identityVerificationAttempts.createdAt))
    .limit(20);
}
