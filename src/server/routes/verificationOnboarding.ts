import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  conversations,
  disputeEvidenceItems,
  disputes,
  identityVerificationAttempts,
  sensitiveDataAccessLogs,
  users,
  vendorApplications,
  vendorKycDocuments,
  vendors as vendorsTable,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { requireAuth, resolveVendorOwnerIdForUser } from '../../middleware/auth.ts';
import { isDemoAccountEmail, isDemoModeAllowed } from '../environment.ts';
import {
  ALLOWED_KYC_DOC_MIME_TYPES,
  decodeBase64FilePayload,
  getFileAttachmentRecord,
  recordFileAccessLog,
  resolveSafeUploadPath,
  storeFileAttachment,
} from '../fileStorage.ts';
import {
  hasStaffPermission,
  isReadOnlyAuditor,
  isSuperAdminOrOwner,
  sanitizeVendorSensitiveFields,
} from '../governance.ts';
import {
  cancelLivenessSession,
  completeLivenessVerification,
  createLivenessSession,
  getIdentityProviderReadiness,
  handleIdentityWebhookEvent,
  LIVENESS_DISCLOSURE_TEXT,
  listUserIdentityConsents,
  listUserVerificationAttempts,
  maskNinLast4,
  NIN_DISCLOSURE_TEXT,
  recordIdentityConsent,
  requestCameraUnavailableManualReview,
  uploadVoluntaryProfileAvatar,
  verifyIdentityWebhookSignature,
  verifyNinWithProvider,
} from '../identityVerification.ts';
import { isValidDayForMonth } from '../birthdayEngine.ts';
import { rateLimitMiddleware } from '../rateLimit.ts';
import {
  appendImmutableAuditLog,
  loadFullMarketplaceState,
  recordVendorVerificationEvent,
  setSettingValue,
  upsertVendorRecord,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { resolvePaystackBankAccount } from './paymentsFinance.ts';
import type { VendorStorefront } from '../../types/marketplace.ts';

export const verificationOnboardingRouter = Router();

const verificationRateLimit = rateLimitMiddleware({
  keyPrefix: 'verification_onboarding',
  maxRequests: 25,
  windowMs: 60_000,
  message: 'Too many verification requests. Please wait a minute and retry.',
});

const CAC_REGEX = /^(RC|BN|IT|LP|LLP)[-\s]?\d{4,10}$/i;

export type CacRegistrationType = 'BN' | 'RC' | 'IT' | 'LP' | 'LLP' | 'OTHER';

export function normalizeCacNumber(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function validateCacNumberByType(
  cacType: CacRegistrationType,
  rawNumber: string
): { valid: boolean; normalized: string; error?: string } {
  const clean = normalizeCacNumber(rawNumber);
  if (!clean || clean.length < 4 || clean.length > 32) {
    return { valid: false, normalized: clean, error: 'CAC registration number must be 4–32 characters.' };
  }
  const digitsOnly = clean.replace(/[^A-Z0-9-]/g, '');
  if (cacType === 'OTHER') {
    return /^[A-Z0-9-]{4,32}$/.test(digitsOnly)
      ? { valid: true, normalized: digitsOnly }
      : { valid: false, normalized: clean, error: 'Enter a valid corporate registration identifier.' };
  }
  const hasPrefix = /^(RC|BN|IT|LP|LLP)[-]?/.test(clean);
  const body = clean.replace(/^(RC|BN|IT|LP|LLP)[-\s]?/, '');
  if (!/^\d{4,10}$/.test(body)) {
    return {
      valid: false,
      normalized: clean,
      error: `Enter a valid ${cacType} CAC number (e.g., ${cacType}1234567 or 1234567).`,
    };
  }
  if (hasPrefix && !clean.startsWith(cacType)) {
    return {
      valid: false,
      normalized: clean,
      error: `CAC number prefix does not match selected registration type (${cacType}).`,
    };
  }
  return { valid: true, normalized: `${cacType}${body}` };
}

export function validateSocialUrl(raw: string): { valid: boolean; normalized: string } {
  try {
    const trimmed = String(raw || '').trim();
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withScheme);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname.includes('.')) {
      return { valid: false, normalized: trimmed };
    }
    return { valid: true, normalized: u.toString() };
  } catch {
    return { valid: false, normalized: String(raw || '').trim() };
  }
}

async function resolveVendorForAuthUser(uid: string, user: any, staffProfile: any): Promise<VendorStorefront | null> {
  const state = await loadFullMarketplaceState();
  const mappedId = resolveVendorOwnerIdForUser(user, staffProfile, state.vendors);
  if (mappedId) {
    const byMapped = state.vendors.find((v) => v.id === mappedId);
    if (byMapped) return byMapped;
  }
  const dbRows = await db
    .select({ id: vendorsTable.id })
    .from(vendorsTable)
    .where(eq(vendorsTable.ownerUid, uid))
    .limit(1);
  if (dbRows[0]) {
    return state.vendors.find((v) => v.id === dbRows[0].id) || null;
  }
  return state.vendors.find((v) => v.id === uid) || null;
}

// ========== CUSTOMER & VENDOR REP IDENTITY VERIFICATION ==========

verificationOnboardingRouter.get('/verification/status', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const uid = req.auth!.user.uid;
    const userRows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    const u = userRows[0];
    if (!u) {
      res.status(404).json({ error: 'Account record not found.' });
      return;
    }

    const [attempts, consents, vendor] = await Promise.all([
      listUserVerificationAttempts(uid),
      listUserIdentityConsents(uid),
      resolveVendorForAuthUser(uid, req.auth!.user, req.auth!.staffProfile),
    ]);

    const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email));
    const readiness = getIdentityProviderReadiness(isDemo && isDemoModeAllowed());
    const canonicalUserNinStatus =
      u.ninStatus && u.ninStatus !== 'unverified' ? u.ninStatus : 'not_started';

    res.json({
      ok: true,
      disclosures: {
        nin: NIN_DISCLOSURE_TEXT,
        liveness: LIVENESS_DISCLOSURE_TEXT,
      },
      providerReadiness: readiness,
      customer: {
        uid: u.uid,
        ninStatus: canonicalUserNinStatus,
        ninMasked: maskNinLast4(u.ninLast4),
        ninVerifiedName: u.ninVerifiedName || null,
        ninConsentRecordedAt: u.ninConsentRecordedAt ? u.ninConsentRecordedAt.toISOString() : null,
        ninVerifiedAt: u.ninVerifiedAt ? u.ninVerifiedAt.toISOString() : null,
        livenessStatus: u.livenessStatus || 'not_started',
        livenessAvatarConsent: Boolean(u.livenessAvatarConsent),
        livenessVerifiedAt: u.livenessVerifiedAt ? u.livenessVerifiedAt.toISOString() : null,
        faceMatchStatus: u.faceMatchStatus || 'not_performed',
        profileAvatarFileId: u.profileAvatarFileId,
        birthDay: u.birthDay,
        birthMonth: u.birthMonth,
        birthdayOptIn: u.birthdayOptIn,
        marketingOptIn: Boolean(u.marketingOptIn),
        lastBirthdayNotifiedYear: u.lastBirthdayNotifiedYear,
      },
      vendorRep: vendor
        ? {
            vendorId: vendor.id,
            cacStatus: vendor.cacStatus || 'not_submitted',
            cacNumber: vendor.cacNumber || '',
            repNinStatus:
              vendor.repNinStatus && vendor.repNinStatus !== 'unverified'
                ? vendor.repNinStatus
                : 'not_started',
            repLivenessStatus: vendor.repLivenessStatus || 'not_started',
            repFaceMatchStatus: vendor.repFaceMatchStatus || 'not_performed',
            bankVerificationStatus: vendor.bankVerificationStatus || 'unverified',
          }
        : null,
      consents: consents.map((c) => ({
        id: c.id,
        subjectRole: c.subjectRole,
        consentScope: c.consentScope,
        consentVersion: c.consentVersion,
        accepted: c.accepted,
        recordedAt: c.recordedAt.toISOString(),
      })),
      attempts: attempts.map((a) => ({
        id: a.id,
        subjectRole: a.subjectRole,
        verificationType: a.verificationType,
        provider: a.provider,
        status: a.status,
        maskedIdentifier: a.maskedIdentifier,
        failureReason: a.failureReason,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('Verification status error:', err);
    res.status(500).json({ error: 'Unable to load identity verification status.' });
  }
});

verificationOnboardingRouter.post(
  '/verification/consent',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        subjectRole: z.enum(['customer', 'vendor_rep']).default('customer'),
        consentScope: z.enum(['nin_verification', 'liveness_capture', 'face_match_optional']),
        accepted: z.boolean().refine((v) => v === true, 'Consent acceptance must be true.'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Explicit consent acceptance is required.',
        });
        return;
      }
      const recorded = await recordIdentityConsent({
        userUid: req.auth!.user.uid,
        subjectRole: parsed.data.subjectRole,
        consentScope: parsed.data.consentScope,
        accepted: true,
        ipAddress: req.ip,
      });
      res.status(201).json({ ok: true, consent: recorded });
    } catch (err) {
      console.error('Consent record error:', err);
      res.status(500).json({ error: 'Unable to record identity consent.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/verification/nin',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        nin: z.string().min(11).max(20),
        subjectRole: z.enum(['customer', 'vendor_rep']).default('customer'),
        consentAccepted: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide a valid 11-digit NIN.' });
        return;
      }

      const vendor =
        parsed.data.subjectRole === 'vendor_rep' ||
        req.auth!.user.role === 'seller' ||
        req.auth!.user.role === 'seller_pending' ||
        req.auth!.user.role === 'vendor'
          ? await resolveVendorForAuthUser(req.auth!.user.uid, req.auth!.user, req.auth!.staffProfile)
          : null;

      const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email));
      const result = await verifyNinWithProvider({
        uid: req.auth!.user.uid,
        vendorId: vendor?.id || null,
        subjectRole: parsed.data.subjectRole,
        nin: parsed.data.nin,
        fullName: req.auth!.user.name,
        isDemoUser: isDemo,
        actorRole: req.auth!.user.role,
        consentAccepted: parsed.data.consentAccepted,
        ipAddress: req.ip,
      });

      res.status(result.statusCode).json({
        ok: result.ok,
        ninStatus: result.ninStatus,
        ninVerifiedName: result.ninVerifiedName || null,
        ninMasked: result.maskedIdentifier,
        provider: result.provider,
        mode: result.mode,
        duplicateFlagged: result.duplicateFlagged,
        investigationCaseId: result.investigationCaseId,
        message: result.message,
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      console.error('NIN verification error:', err);
      res.status(500).json({ error: 'Unable to process NIN verification.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/verification/liveness/session',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        subjectRole: z.enum(['customer', 'vendor_rep']).default('customer'),
        consentAccepted: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid liveness session request.' });
        return;
      }

      const vendor =
        parsed.data.subjectRole === 'vendor_rep' ||
        req.auth!.user.role === 'seller' ||
        req.auth!.user.role === 'seller_pending' ||
        req.auth!.user.role === 'vendor'
          ? await resolveVendorForAuthUser(req.auth!.user.uid, req.auth!.user, req.auth!.staffProfile)
          : null;

      const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email));
      const result = await createLivenessSession({
        uid: req.auth!.user.uid,
        vendorId: vendor?.id || null,
        subjectRole: parsed.data.subjectRole,
        consentAccepted: parsed.data.consentAccepted,
        isDemoUser: isDemo,
        ipAddress: req.ip,
      });

      res.status(result.statusCode).json({
        ok: result.ok,
        sessionId: result.sessionId,
        nonceToken: result.nonceToken,
        expiresAt: result.expiresAt,
        challengeActions: result.challengeActions,
        providerStatus: result.providerStatus,
        spoofDisclosure: result.spoofDisclosure,
        message: result.message,
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      console.error('Liveness session creation error:', err);
      res.status(500).json({ error: 'Unable to initialize camera liveness session.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/verification/liveness/complete',
  requireAuth(),
  verificationRateLimit,
  express.json({ limit: '12mb' }),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        nonceToken: z.string().min(16).max(128),
        captureSource: z.string().min(3).max(40),
        imageBase64: z.string().min(40),
        mimeType: z.string().min(5).max(50),
        subjectRole: z.enum(['customer', 'vendor_rep']).default('customer'),
        blinkDetected: z.boolean().default(false),
        headTurnCompleted: z.boolean().default(false),
        headTurnDirection: z.enum(['left', 'right', 'center']).default('left'),
        saveAsProfileAvatar: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid camera liveness completion payload.',
        });
        return;
      }

      const vendor =
        parsed.data.subjectRole === 'vendor_rep' ||
        req.auth!.user.role === 'seller' ||
        req.auth!.user.role === 'seller_pending' ||
        req.auth!.user.role === 'vendor'
          ? await resolveVendorForAuthUser(req.auth!.user.uid, req.auth!.user, req.auth!.staffProfile)
          : null;

      const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email));
      const result = await completeLivenessVerification({
        uid: req.auth!.user.uid,
        vendorId: vendor?.id || null,
        subjectRole: parsed.data.subjectRole,
        nonceToken: parsed.data.nonceToken,
        captureSource: parsed.data.captureSource,
        imageBase64: parsed.data.imageBase64,
        mimeType: parsed.data.mimeType,
        blinkDetected: parsed.data.blinkDetected,
        headTurnCompleted: parsed.data.headTurnCompleted,
        headTurnDirection: parsed.data.headTurnDirection,
        saveAsProfileAvatar: parsed.data.saveAsProfileAvatar,
        isDemoUser: isDemo,
        actorRole: req.auth!.user.role,
      });

      res.status(result.statusCode).json({
        ok: result.ok,
        livenessStatus: result.livenessStatus,
        faceMatchStatus: result.faceMatchStatus,
        profileAvatarFileId: result.profileAvatarFileId,
        livenessAvatarConsent: result.livenessAvatarConsent,
        provider: result.provider,
        mode: result.mode,
        message: result.message,
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      console.error('Liveness completion error:', err);
      res.status(500).json({ error: (err as Error).message || 'Unable to verify liveness capture.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/verification/liveness/cancel',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        nonceToken: z.string().min(16).max(128),
        reason: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid nonceToken is required to cancel liveness session.' });
        return;
      }
      const result = await cancelLivenessSession({
        uid: req.auth!.user.uid,
        nonceToken: parsed.data.nonceToken,
      });
      res.status(result.statusCode).json(result);
    } catch (err) {
      console.error('Cancel liveness error:', err);
      res.status(500).json({ error: 'Unable to cancel liveness session.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/verification/liveness/manual-fallback',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        subjectRole: z.enum(['customer', 'vendor_rep']).default('customer'),
        reason: z.string().min(6).max(500),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Provide a reason (6+ chars) for manual review fallback.',
        });
        return;
      }
      const vendor =
        parsed.data.subjectRole === 'vendor_rep'
          ? await resolveVendorForAuthUser(req.auth!.user.uid, req.auth!.user, req.auth!.staffProfile)
          : null;
      const result = await requestCameraUnavailableManualReview({
        uid: req.auth!.user.uid,
        vendorId: vendor?.id || null,
        subjectRole: parsed.data.subjectRole,
        reason: parsed.data.reason,
      });
      res.status(result.statusCode).json(result);
    } catch (err) {
      console.error('Liveness manual fallback error:', err);
      res.status(500).json({ error: 'Unable to request manual liveness review.' });
    }
  }
);

// Deprecated upload-based liveness endpoint strictly disabled
verificationOnboardingRouter.post('/verification/liveness-selfie', requireAuth(), (_req, res) => {
  res.status(410).json({
    error:
      'File uploads for facial liveness have been removed. Use live camera capture via POST /api/verification/liveness/session and POST /api/verification/liveness/complete.',
  });
});

verificationOnboardingRouter.post(
  '/profile/avatar',
  requireAuth(),
  verificationRateLimit,
  express.json({ limit: '10mb' }),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        imageBase64: z.string().min(40),
        mimeType: z.string().min(5).max(50),
        fileName: z.string().min(1).max(160).default('profile-avatar.jpg'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid profile avatar image payload.' });
        return;
      }
      const result = await uploadVoluntaryProfileAvatar({
        uid: req.auth!.user.uid,
        imageBase64: parsed.data.imageBase64,
        mimeType: parsed.data.mimeType,
        fileName: parsed.data.fileName,
      });
      res.status(result.statusCode).json({
        ok: result.ok,
        profileAvatarFileId: result.profileAvatarFileId,
        message: result.message,
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      console.error('Profile avatar upload error:', err);
      res.status(500).json({ error: (err as Error).message || 'Unable to upload profile avatar.' });
    }
  }
);

verificationOnboardingRouter.post('/webhooks/identity/:provider', async (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');

    if (!verifyIdentityWebhookSignature({ provider, rawBody, headers: req.headers })) {
      res.status(401).json({ error: 'Invalid or unconfigured webhook signature.' });
      return;
    }

    const payload = Buffer.isBuffer(req.body)
      ? JSON.parse(rawBody.toString('utf8'))
      : req.body || {};

    const result = await handleIdentityWebhookEvent({ provider, payload });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    console.error('Identity webhook error:', err);
    res.status(500).json({ error: 'Unable to process identity webhook.' });
  }
});

// ========== PRIVACY-PRESERVING BIRTHDAY PREFERENCES (DAY + MONTH ONLY) ==========

verificationOnboardingRouter.patch('/profile/birthday', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const raw = req.body || {};
    if (
      'birthYear' in raw ||
      'birth_year' in raw ||
      'year' in raw ||
      'dob' in raw ||
      'dateOfBirth' in raw
    ) {
      res.status(400).json({
        error:
          'Birth year and full date of birth are never collected. Provide only birthDay (1-31), birthMonth (1-12), and birthdayOptIn.',
      });
      return;
    }

    const schema = z
      .object({
        birthDay: z.number().int().min(1).max(31).nullable().optional(),
        birthMonth: z.number().int().min(1).max(12).nullable().optional(),
        birthdayOptIn: z.boolean(),
        marketingOptIn: z.boolean().optional(),
      })
      .strict();

    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Provide valid birthDay (1-31), birthMonth (1-12), and birthdayOptIn.',
      });
      return;
    }

    const { birthDay, birthMonth, birthdayOptIn, marketingOptIn } = parsed.data;
    if ((birthDay && !birthMonth) || (!birthDay && birthMonth)) {
      res.status(400).json({ error: 'Provide both birthDay and birthMonth together.' });
      return;
    }
    if (birthdayOptIn && (!birthDay || !birthMonth)) {
      res.status(400).json({ error: 'Select your birth day and month to opt in to birthday notifications.' });
      return;
    }
    if (birthDay && birthMonth && !isValidDayForMonth(birthDay, birthMonth)) {
      res.status(400).json({ error: 'Selected day is invalid for the chosen birth month.' });
      return;
    }

    const updateSet: {
      birthDay: number | null;
      birthMonth: number | null;
      birthdayOptIn: boolean;
      marketingOptIn?: boolean;
      updatedAt: Date;
    } = {
      birthDay: birthDay ?? null,
      birthMonth: birthMonth ?? null,
      birthdayOptIn,
      updatedAt: new Date(),
    };
    if (marketingOptIn !== undefined) {
      updateSet.marketingOptIn = marketingOptIn;
    }

    const [updatedUser] = await db
      .update(users)
      .set(updateSet)
      .where(eq(users.uid, req.auth!.user.uid))
      .returning();

    const isVendorActor =
      req.auth!.user.role.includes('seller') || req.auth!.user.role === 'vendor';

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: isVendorActor ? 'vendor' : 'buyer',
      department: 'support_disputes',
      action: 'birthday_preferences_updated',
      targetType: 'user',
      targetId: req.auth!.user.uid,
      afterState: {
        birthDay: birthDay ?? null,
        birthMonth: birthMonth ?? null,
        birthdayOptIn,
        marketingOptIn: Boolean(updatedUser?.marketingOptIn),
      },
      reason: `${isVendorActor ? 'Vendor' : 'Customer'} updated day/month birthday and marketing notification preferences (no birth year stored).`,
    });

    res.json({
      ok: true,
      birthDay: birthDay ?? null,
      birthMonth: birthMonth ?? null,
      birthdayOptIn,
      marketingOptIn: Boolean(updatedUser?.marketingOptIn),
    });
  } catch (err) {
    console.error('Birthday preferences update error:', err);
    res.status(500).json({ error: 'Unable to update birthday preferences.' });
  }
});

// ========== CAC-ONLY VENDOR ONBOARDING & KYB ==========

verificationOnboardingRouter.get('/vendor/onboarding/status', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendor = await resolveVendorForAuthUser(
      req.auth!.user.uid,
      req.auth!.user,
      req.auth!.staffProfile
    );
    if (!vendor) {
      res.status(404).json({ error: 'No registered business vendor profile found for this account.' });
      return;
    }

    const docs = await db
      .select()
      .from(vendorKycDocuments)
      .where(eq(vendorKycDocuments.vendorId, vendor.id))
      .orderBy(desc(vendorKycDocuments.createdAt));

    const userRows = await db.select().from(users).where(eq(users.uid, req.auth!.user.uid)).limit(1);
    const u = userRows[0];

    res.json({
      ok: true,
      vendor: sanitizeVendorSensitiveFields(vendor, true),
      representative: u
        ? {
            uid: u.uid,
            ninStatus: u.ninStatus === 'unverified' ? 'not_started' : u.ninStatus,
            ninMasked: maskNinLast4(u.ninLast4),
            ninVerifiedName: u.ninVerifiedName ?? null,
            ninConsentRecordedAt: u.ninConsentRecordedAt ? u.ninConsentRecordedAt.toISOString() : null,
            livenessStatus: u.livenessStatus,
            livenessAvatarConsent: Boolean(u.livenessAvatarConsent),
            faceMatchStatus: u.faceMatchStatus,
            profileAvatarFileId: u.profileAvatarFileId,
            birthDay: u.birthDay ?? null,
            birthMonth: u.birthMonth ?? null,
            birthdayOptIn: Boolean(u.birthdayOptIn),
            marketingOptIn: Boolean(u.marketingOptIn),
          }
        : null,
      documents: docs.map((d) => ({
        id: d.id,
        docType: d.docType,
        fileAttachmentId: d.fileAttachmentId,
        fileName: d.fileName,
        reviewStatus: d.reviewStatus,
        reviewNotes: d.reviewNotes,
        createdAt: d.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('Vendor onboarding status error:', err);
    res.status(500).json({ error: 'Unable to load vendor onboarding status.' });
  }
});

verificationOnboardingRouter.post(
  '/vendor/onboarding/documents',
  requireAuth(),
  verificationRateLimit,
  express.json({ limit: '15mb' }),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        cacNumber: z.string().min(5).max(40).optional(),
        businessName: z.string().min(2).max(160).optional(),
        docType: z.enum([
          'cac_certificate',
          'status_report',
          'rep_id',
          'proof_of_address',
          'bank_proof',
        ]),
        fileName: z.string().min(1).max(200),
        mimeType: z.string().min(5).max(80),
        fileBase64: z.string().min(20),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid CAC/KYB upload payload.' });
        return;
      }

      const vendor = await resolveVendorForAuthUser(
        req.auth!.user.uid,
        req.auth!.user,
        req.auth!.staffProfile
      );
      if (!vendor) {
        res.status(404).json({ error: 'Vendor storefront profile not found.' });
        return;
      }

      const mime = parsed.data.mimeType.toLowerCase().trim();
      if (!ALLOWED_KYC_DOC_MIME_TYPES.has(mime)) {
        res.status(400).json({
          error: 'Unsupported document format. Upload PDF, JPEG, PNG, or WebP files only.',
        });
        return;
      }

      const nextCac = parsed.data.cacNumber
        ? normalizeCacNumber(parsed.data.cacNumber)
        : vendor.cacNumber || '';
      if ((parsed.data.docType === 'cac_certificate' || parsed.data.docType === 'status_report') && !CAC_REGEX.test(nextCac)) {
        res.status(400).json({
          error: 'Valid CAC registration number required (e.g., RC1234567, BN1234567, or IT123456).',
        });
        return;
      }

      const buffer = decodeBase64FilePayload(parsed.data.fileBase64);
      const stored = await storeFileAttachment({
        ownerUid: req.auth!.user.uid,
        fileName: parsed.data.fileName,
        mimeType: mime,
        buffer,
        visibility: 'vendor_kyc',
        maxBytes: 10 * 1024 * 1024,
      });

      const docId = `kdoc-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      await db.insert(vendorKycDocuments).values({
        id: docId,
        vendorId: vendor.id,
        uploadedByUid: req.auth!.user.uid,
        docType: parsed.data.docType,
        fileAttachmentId: stored.id,
        fileName: parsed.data.fileName,
        reviewStatus: 'pending',
      });

      const updatedVendor: VendorStorefront = {
        ...vendor,
        businessType: 'registered_business',
        name: parsed.data.businessName?.trim() || vendor.name,
        cacNumber: nextCac || vendor.cacNumber,
        cacStatus: 'under_review',
        cacDocumentFileId:
          parsed.data.docType === 'cac_certificate' ? stored.id : vendor.cacDocumentFileId || stored.id,
        verificationStatus: 'Under Review',
        verificationBadge: false,
      };
      await upsertVendorRecord(updatedVendor, {
        cacNumber: updatedVendor.cacNumber,
        latestDocId: docId,
        latestFileId: stored.id,
        docType: parsed.data.docType,
      });

      if (vendor.id === 'vendor-pending') {
        const state = await loadFullMarketplaceState();
        await setSettingValue(
          'pending_seller_state',
          {
            ...state.pendingSellerState,
            businessType: 'registered_business',
            businessName: updatedVendor.name,
            cacNumber: updatedVendor.cacNumber,
            status: 'Under Review',
          },
          req.auth!.user.uid
        );
      }

      await recordVendorVerificationEvent({
        vendorId: vendor.id,
        eventType: 'cac_document_uploaded',
        decision: 'Under Review',
        actorUid: req.auth!.user.uid,
        notes: `Uploaded ${parsed.data.docType} (${parsed.data.fileName})`,
        metadata: { docId, fileAttachmentId: stored.id, cacNumber: updatedVendor.cacNumber },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        actorType: 'vendor',
        department: 'vendor_marketplace',
        action: 'vendor_cac_document_uploaded',
        targetType: 'vendor',
        targetId: vendor.id,
        afterState: { docId, docType: parsed.data.docType, fileAttachmentId: stored.id, cacNumber: updatedVendor.cacNumber },
        reason: 'Vendor submitted registered business CAC/KYB document.',
      });

      for (const reviewer of ['staff-vendor-uid', 'owner-uid']) {
        await insertNotificationIdempotent({
          recipientUid: reviewer,
          recipientRole: 'admin',
          title: `CAC Document Submitted: ${updatedVendor.name}`,
          message: `${updatedVendor.name} (${updatedVendor.cacNumber || 'CAC pending'}) uploaded ${parsed.data.docType.replace('_', ' ')} for compliance verification.`,
          type: 'verification',
          category: 'verification',
          vendorId: vendor.id,
          actionLabel: 'Review CAC Queue',
          dedupKey: `cac-upload-${docId}-${reviewer}`,
        });
      }

      res.status(201).json({
        ok: true,
        document: {
          id: docId,
          docType: parsed.data.docType,
          fileAttachmentId: stored.id,
          fileName: parsed.data.fileName,
          reviewStatus: 'pending',
        },
        vendor: sanitizeVendorSensitiveFields(updatedVendor, true),
      });
    } catch (err) {
      console.error('Vendor document upload error:', err);
      res.status(400).json({ error: (err as Error).message || 'Unable to upload vendor document.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/vendor/onboarding/bank',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        accountNumber: z.string().regex(/^\d{10}$/, 'Provide a valid 10-digit NUBAN account number.'),
        bankCode: z.string().min(3).max(12),
        bankName: z.string().min(2).max(120),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bank details.' });
        return;
      }

      const vendor = await resolveVendorForAuthUser(
        req.auth!.user.uid,
        req.auth!.user,
        req.auth!.staffProfile
      );
      if (!vendor) {
        res.status(404).json({ error: 'Vendor profile not found.' });
        return;
      }

      const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email));
      let accountName = '';
      let mode = 'paystack_live';

      if (isDemo && isDemoModeAllowed()) {
        mode = 'demo_isolated';
        accountName = `${vendor.name.toUpperCase()} (DEMO NUBAN VERIFIED)`;
      } else {
        const resolved = await resolvePaystackBankAccount({
          accountNumber: parsed.data.accountNumber,
          bankCode: parsed.data.bankCode,
        });
        if (!resolved.verified || !resolved.accountName) {
          res.status(resolved.mode === 'unavailable' ? 503 : 422).json({
            ok: false,
            error: resolved.reason || 'Bank account name lookup failed.',
          });
          return;
        }
        accountName = resolved.accountName;
        mode = resolved.mode;
      }

      const updatedVendor: VendorStorefront = {
        ...vendor,
        bankVerificationStatus: 'verified',
        payoutBankAccount: {
          bankName: parsed.data.bankName.trim(),
          bankCode: parsed.data.bankCode.trim(),
          accountName,
          accountNumber: parsed.data.accountNumber,
          verified: true,
        },
      };
      await upsertVendorRecord(updatedVendor);

      await db.insert(identityVerificationAttempts).values({
        id: `idv-bank-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
        userUid: req.auth!.user.uid,
        vendorId: vendor.id,
        subjectRole: 'vendor_rep',
        verificationType: 'bank_nuban',
        provider: mode === 'demo_isolated' ? 'demo_sandbox' : 'paystack_nuban',
        status: 'passed',
        maskedIdentifier: `******${parsed.data.accountNumber.slice(-4)}`,
        metadata: { bankName: parsed.data.bankName, bankCode: parsed.data.bankCode },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        actorType: 'vendor',
        department: 'vendor_marketplace',
        action: 'vendor_bank_nuban_verified',
        targetType: 'vendor',
        targetId: vendor.id,
        afterState: {
          bankName: parsed.data.bankName,
          accountLast4: parsed.data.accountNumber.slice(-4),
          mode,
        },
        reason: 'Vendor NUBAN payout bank verified.',
      });

      res.json({
        ok: true,
        verified: true,
        mode,
        accountName,
        vendor: sanitizeVendorSensitiveFields(updatedVendor, true),
      });
    } catch (err) {
      console.error('Vendor bank verification error:', err);
      res.status(500).json({ error: 'Unable to verify vendor payout bank account.' });
    }
  }
);

verificationOnboardingRouter.post(
  '/vendor/onboarding/policies',
  requireAuth(),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        returnPolicy30DayAccepted: z.literal(true, {
          error: 'You must confirm UrPlug’s mandatory 30-day return policy to operate on UrPlug.',
        }),
        additionalWarrantyMonths: z.union([
          z.literal(0),
          z.literal(3),
          z.literal(6),
          z.literal(12),
        ]),
        warrantyCoverage: z.string().trim().min(6).max(1000),
        warrantyExclusions: z.string().trim().min(4).max(1000),
        warrantyClaimProcess: z.string().trim().min(6).max(1000).optional(),
        warrantyCommitmentConfirmed: z.literal(true, {
          error: 'You must confirm your commitment to honour your stated warranty terms.',
        }),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid return and warranty policy submission.' });
        return;
      }

      const vendor = await resolveVendorForAuthUser(
        req.auth!.user.uid,
        req.auth!.user,
        req.auth!.staffProfile
      );
      if (!vendor) {
        res.status(404).json({ error: 'Vendor profile not found.' });
        return;
      }

      const now = new Date();
      const claimProcess =
        parsed.data.warrantyClaimProcess ||
        'Submit warranty claim through UrPlug Order Support with device serial/IMEI and fault evidence; vendor responds within 48 hours.';

      const updatedVendor: VendorStorefront = {
        ...vendor,
        returnPolicy30DayAccepted: true,
        returnPolicyConfirmedAt: now.toISOString(),
        returnPolicyAcceptedAt: now.toISOString(),
        additionalWarrantyMonths: parsed.data.additionalWarrantyMonths,
        warrantyCoverage: parsed.data.warrantyCoverage,
        warrantyExclusions: parsed.data.warrantyExclusions,
        warrantyClaimProcess: claimProcess,
        warrantyCommitmentConfirmed: true,
      };
      await upsertVendorRecord(updatedVendor);

      await db
        .update(vendorApplications)
        .set({
          returnPolicy30DayAccepted: true,
          additionalWarrantyMonths: parsed.data.additionalWarrantyMonths,
          warrantyCoverage: parsed.data.warrantyCoverage,
          warrantyExclusions: parsed.data.warrantyExclusions,
          warrantyCommitmentConfirmed: true,
          updatedAt: now,
        })
        .where(eq(vendorApplications.vendorId, vendor.id));

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        actorType: 'vendor',
        department: 'vendor_marketplace',
        action: 'vendor_return_warranty_policy_saved',
        targetType: 'vendor',
        targetId: vendor.id,
        afterState: {
          returnPolicy30DayAccepted: true,
          additionalWarrantyMonths: parsed.data.additionalWarrantyMonths,
          warrantyCommitmentConfirmed: true,
        },
        reason: 'Vendor confirmed mandatory 30-day return policy and additional warranty terms.',
      });

      res.json({
        ok: true,
        vendor: sanitizeVendorSensitiveFields(updatedVendor, true),
      });
    } catch (err) {
      console.error('Vendor onboarding policies error:', err);
      res.status(500).json({ error: 'Unable to save vendor return and warranty policy confirmation.' });
    }
  }
);

verificationOnboardingRouter.post('/vendor/onboarding/resubmit', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendor = await resolveVendorForAuthUser(
      req.auth!.user.uid,
      req.auth!.user,
      req.auth!.staffProfile
    );
    if (!vendor) {
      res.status(404).json({ error: 'Vendor profile not found.' });
      return;
    }

    const docs = await db
      .select()
      .from(vendorKycDocuments)
      .where(eq(vendorKycDocuments.vendorId, vendor.id));
    if (!vendor.cacNumber || !CAC_REGEX.test(vendor.cacNumber) || docs.length === 0) {
      res.status(400).json({
        error: 'Upload at least one valid CAC registration document and CAC number before resubmitting.',
      });
      return;
    }

    const notes = String(req.body?.notes || 'Vendor updated CAC compliance submission for re-review.').trim();
    const nextVendor: VendorStorefront = {
      ...vendor,
      businessType: 'registered_business',
      cacStatus: 'under_review',
      verificationStatus: 'Under Review',
      resubmissionCount: (vendor.resubmissionCount || 0) + 1,
      lastVerificationNotes: notes,
    };
    await upsertVendorRecord(nextVendor);

    await recordVendorVerificationEvent({
      vendorId: vendor.id,
      eventType: 'vendor_resubmitted_kyc',
      decision: 'Under Review',
      actorUid: req.auth!.user.uid,
      notes,
      metadata: { resubmissionCount: nextVendor.resubmissionCount },
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: 'vendor',
      department: 'vendor_marketplace',
      action: 'vendor_onboarding_resubmitted',
      targetType: 'vendor',
      targetId: vendor.id,
      afterState: { resubmissionCount: nextVendor.resubmissionCount, cacStatus: 'under_review' },
      reason: notes,
    });

    res.json({
      ok: true,
      vendor: sanitizeVendorSensitiveFields(nextVendor, true),
    });
  } catch (err) {
    console.error('Vendor resubmit error:', err);
    res.status(500).json({ error: 'Unable to resubmit vendor verification.' });
  }
});

// ========== 1-PAGE VENDOR APPLICATION & TARGETED MORE-INFO RESPONSE ==========

verificationOnboardingRouter.get('/vendor/applications/me', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendor = await resolveVendorForAuthUser(
      req.auth!.user.uid,
      req.auth!.user,
      req.auth!.staffProfile
    );
    const rows = vendor
      ? await db
          .select()
          .from(vendorApplications)
          .where(eq(vendorApplications.vendorId, vendor.id))
          .orderBy(desc(vendorApplications.updatedAt))
          .limit(1)
      : await db
          .select()
          .from(vendorApplications)
          .where(eq(vendorApplications.userUid, req.auth!.user.uid))
          .orderBy(desc(vendorApplications.updatedAt))
          .limit(1);

    const app = rows[0] || null;
    res.json({
      ok: true,
      application: app
        ? {
            ...app,
            ownerUid: app.userUid,
            city: app.businessCity,
            state: app.businessState,
            applicantFullName: app.applicantLegalName,
            agreementAccepted: Boolean(app.acceptedAgreementVersion),
            agreementAcceptedAt: app.submittedAt ? app.submittedAt.toISOString() : null,
            lastVendorUpdateNote: app.vendorResponseNotes ?? null,
            reviewedByUid: app.reviewerUid ?? null,
            reviewedAt: app.reviewedAt ? app.reviewedAt.toISOString() : null,
            createdAt: app.createdAt.toISOString(),
            updatedAt: app.updatedAt.toISOString(),
          }
        : null,
    });
  } catch (err) {
    console.error('Load own vendor application error:', err);
    res.status(500).json({ error: 'Unable to load vendor application status.' });
  }
});

verificationOnboardingRouter.post(
  '/vendor/applications/:id/more-info',
  requireAuth(),
  verificationRateLimit,
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        responseNote: z.string().min(6).max(1200),
        cacNumber: z.string().max(40).optional(),
        cacType: z.enum(['BN', 'RC', 'IT', 'LP', 'LLP', 'OTHER']).optional(),
        websiteUrl: z.string().max(300).optional(),
        socialLinks: z
          .array(
            z.object({
              platform: z.string().min(2).max(40),
              url: z.string().min(4).max(300),
              handle: z.string().max(120).optional(),
            })
          )
          .max(10)
          .optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Provide response details (at least 6 characters).',
        });
        return;
      }

      const rows = await db
        .select()
        .from(vendorApplications)
        .where(eq(vendorApplications.id, req.params.id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Vendor application not found.' });
        return;
      }

      const vendor = await resolveVendorForAuthUser(
        req.auth!.user.uid,
        req.auth!.user,
        req.auth!.staffProfile
      );
      if (existing.userUid !== req.auth!.user.uid && vendor?.id !== existing.vendorId) {
        res.status(403).json({ error: 'Forbidden: You may only update your own vendor application.' });
        return;
      }

      const nextCacType = (parsed.data.cacType || existing.cacType || 'RC') as CacRegistrationType;
      let nextCacNumber = existing.cacNumber;
      if (parsed.data.cacNumber) {
        const cacCheck = validateCacNumberByType(nextCacType, parsed.data.cacNumber);
        if (!cacCheck.valid) {
          res.status(400).json({ error: cacCheck.error });
          return;
        }
        nextCacNumber = cacCheck.normalized;
      }

      let nextSocialLinks = existing.socialLinks;
      if (parsed.data.socialLinks && parsed.data.socialLinks.length > 0) {
        const cleaned = [];
        for (const s of parsed.data.socialLinks) {
          const vUrl = validateSocialUrl(s.url);
          if (!vUrl.valid) {
            res.status(400).json({ error: `Invalid social profile URL: ${s.url}` });
            return;
          }
          cleaned.push({
            id: `soc-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
            platform: s.platform.trim(),
            url: vUrl.normalized,
            handle: s.handle?.trim() || vUrl.normalized,
            verifiedStatus: 'pending' as const,
          });
        }
        nextSocialLinks = cleaned;
      }

      const [updatedApp] = await db
        .update(vendorApplications)
        .set({
          cacType: nextCacType,
          cacNumber: nextCacNumber,
          websiteUrl: parsed.data.websiteUrl !== undefined ? parsed.data.websiteUrl.trim() || null : existing.websiteUrl,
          socialLinks: nextSocialLinks,
          vendorResponseNotes: parsed.data.responseNote.trim(),
          status: 'submitted',
          updatedAt: new Date(),
        })
        .where(eq(vendorApplications.id, existing.id))
        .returning();

      const nextResubmissionCount = (vendor?.resubmissionCount || 0) + 1;
      if (vendor) {
        await upsertVendorRecord({
          ...vendor,
          cacNumber: nextCacNumber,
          verificationStatus: 'Under Review',
          socialVerificationStatus: 'Under Review',
          socialLinks: nextSocialLinks as any,
          lastVerificationNotes: `Vendor responded to request for more info: ${parsed.data.responseNote.trim()}`,
          resubmissionCount: nextResubmissionCount,
        });
      }

      const targetVendorId = existing.vendorId || vendor?.id;
      if (targetVendorId) {
        await recordVendorVerificationEvent({
          vendorId: targetVendorId,
          eventType: 'vendor_more_info_responded',
          decision: 'Under Review',
          actorUid: req.auth!.user.uid,
          notes: parsed.data.responseNote.trim(),
          metadata: { applicationId: existing.id, cacNumber: nextCacNumber },
        });
      }

      for (const reviewer of ['staff-vendor-1', 'admin-owner-1']) {
        await insertNotificationIdempotent({
          recipientUid: reviewer,
          recipientRole: 'admin',
          title: `Vendor Info Response: ${existing.storeName}`,
          message: `${existing.storeName} responded to a request for more information and is ready for re-review.`,
          type: 'verification',
          category: 'verification',
          vendorId: targetVendorId || undefined,
          actionLabel: 'Review Application',
          dedupKey: `vapp-more-info-${existing.id}-${nextResubmissionCount}-${reviewer}`,
        });
      }

      res.json({
        ok: true,
        application: {
          ...updatedApp,
          ownerUid: updatedApp.userUid,
          city: updatedApp.businessCity,
          state: updatedApp.businessState,
          applicantFullName: updatedApp.applicantLegalName,
          agreementAccepted: Boolean(updatedApp.acceptedAgreementVersion),
          agreementAcceptedAt: updatedApp.submittedAt ? updatedApp.submittedAt.toISOString() : null,
          lastVendorUpdateNote: updatedApp.vendorResponseNotes ?? null,
          reviewedByUid: updatedApp.reviewerUid ?? null,
          reviewedAt: updatedApp.reviewedAt ? updatedApp.reviewedAt.toISOString() : null,
          createdAt: updatedApp.createdAt.toISOString(),
          updatedAt: updatedApp.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      console.error('Vendor more-info response error:', err);
      res.status(500).json({ error: 'Unable to submit requested application information.' });
    }
  }
);

// ========== AUTHORIZED SECURE FILE DOWNLOADS (AUDITED) ==========

verificationOnboardingRouter.get('/files/:id', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const fileRecord = await getFileAttachmentRecord(req.params.id);
    if (!fileRecord) {
      res.status(404).json({ error: 'File attachment not found.' });
      return;
    }

    const auth = req.auth!;
    const staff = auth.staffProfile;
    const isOwner = fileRecord.ownerUid === auth.user.uid;
    let authorized = isOwner;
    let accessReason = isOwner ? 'Owner downloaded own attachment.' : '';

    if (!authorized) {
      if (isReadOnlyAuditor(staff)) {
        res.status(403).json({
          error: 'Forbidden: Read-only Auditor accounts cannot download private KYC or customer files.',
        });
        return;
      }

      if (fileRecord.visibility === 'vendor_kyc') {
        authorized =
          isSuperAdminOrOwner(staff) ||
          hasStaffPermission(staff, 'vendor_marketplace', 'viewSensitive');
        accessReason = String(req.query.reason || 'Compliance staff inspected vendor CAC/KYB file.');
      } else if (fileRecord.visibility === 'private_avatar') {
        authorized =
          isSuperAdminOrOwner(staff) ||
          hasStaffPermission(staff, 'vendor_marketplace', 'viewSensitive') ||
          hasStaffPermission(staff, 'support_disputes', 'viewSensitive');
        accessReason = String(req.query.reason || 'Authorized verification/risk staff inspected private selfie avatar.');
      } else if (fileRecord.visibility === 'private_case') {
        const evidenceRows = await db
          .select({ disputeId: disputeEvidenceItems.disputeId })
          .from(disputeEvidenceItems)
          .where(eq(disputeEvidenceItems.fileAttachmentId, fileRecord.id))
          .limit(1);
        if (evidenceRows[0]) {
          const dRows = await db
            .select()
            .from(disputes)
            .where(eq(disputes.id, evidenceRows[0].disputeId))
            .limit(1);
          const d = dRows[0];
          const vendorScope = resolveVendorOwnerIdForUser(auth.user, staff);
          if (d && (d.buyerUid === auth.user.uid || (vendorScope && d.vendorId === vendorScope))) {
            authorized = true;
            accessReason = 'Dispute participant accessed case evidence file.';
          }
        }
        const legacyConvId = (fileRecord as any).legacyConversationId;
        if (!authorized && legacyConvId) {
          const cRows = await db
            .select()
            .from(conversations)
            .where(eq(conversations.id, legacyConvId))
            .limit(1);
          const c = cRows[0];
          const vendorScope = resolveVendorOwnerIdForUser(auth.user, staff);
          if (c && (c.buyerUid === auth.user.uid || (vendorScope && c.vendorId === vendorScope))) {
            authorized = true;
            accessReason = 'Conversation participant accessed attachment.';
          }
        }
        if (
          !authorized &&
          (isSuperAdminOrOwner(staff) || hasStaffPermission(staff, 'support_disputes', 'view'))
        ) {
          authorized = true;
          accessReason = String(req.query.reason || 'Support/Dispute staff inspected case attachment.');
        }
      } else if (fileRecord.visibility === 'public_catalog') {
        authorized = true;
        accessReason = 'Public catalog asset access.';
      }
    }

    if (!authorized) {
      res.status(403).json({ error: 'Forbidden: You do not have permission to access this private file.' });
      return;
    }

    const diskPath = resolveSafeUploadPath(fileRecord.storageKey);
    if (!fs.existsSync(diskPath)) {
      res.status(404).json({ error: 'Stored file binary missing on disk.' });
      return;
    }

    await recordFileAccessLog({
      fileId: fileRecord.id,
      actorUid: auth.user.uid,
      actorRole: staff?.hierarchyRole || auth.user.role,
      reason: accessReason,
    });

    if (!isOwner && staff && (fileRecord.visibility === 'vendor_kyc' || fileRecord.visibility === 'private_avatar')) {
      await db.insert(sensitiveDataAccessLogs).values({
        actorUid: auth.user.uid,
        actorRole: staff.hierarchyRole,
        targetType: fileRecord.visibility === 'vendor_kyc' ? 'vendor_cac_docs' : 'customer_kyc',
        targetId: fileRecord.ownerUid,
        reason: accessReason,
        fieldsAccessed: ['fileAttachment', fileRecord.id],
      });
    }

    res.setHeader('Content-Type', fileRecord.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(diskPath).pipe(res);
  } catch (err) {
    console.error('Secure file download error:', err);
    res.status(500).json({ error: 'Unable to retrieve file attachment.' });
  }
});
