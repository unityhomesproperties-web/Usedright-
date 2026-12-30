import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  passwordResetTokens,
  users,
  vendorApplications,
  vendors,
  wsAuthTickets,
} from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  createDbSession,
  getOrCreateUser,
  getStaffProfileByUid,
  getUserByEmail,
  hashPasswordScrypt,
  revokeAllUserSessions,
  revokeSingleSessionByToken,
  toUserRecordDto,
  verifyPasswordScrypt,
} from '../../db/users.ts';
import {
  extractBearerToken,
  optionalAuth,
  requireAuth,
} from '../../middleware/auth.ts';
import type { Response } from 'express';
import {
  getOtpHmacSecret,
  inspectOtpHmacConfig,
  isDemoAccountEmail,
  isDemoModeAllowed,
  isProductionEnvironment,
} from '../environment.ts';
import {
  getAccessibleDepartments,
  getAdminAllowedSections,
  inferRolePresetFromProfile,
  isReadOnlyAuditor,
  PLATFORM_OWNER_EMAIL,
} from '../governance.ts';
import { listLegalDocumentsWithVersions, recordLegalAcceptance } from '../legalDocuments.ts';
import { checkPgRateLimit, hashIpForAudit, rateLimitMiddleware } from '../rateLimit.ts';
import {
  appendImmutableAuditLog,
  loadFullMarketplaceState,
  setSettingValue,
  upsertVendorRecord,
  upsertVendorSocialVerifications,
} from '../repository.ts';
import { generateVendorNumber } from '../../utils/marketplace.ts';
import { isValidDayForMonth } from '../birthdayEngine.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import {
  type CacRegistrationType,
  validateCacNumberByType,
  validateSocialUrl,
} from './verificationOnboarding.ts';
import {
  isSafePublicSocialHref,
  validateVendorSocialAccountsArray,
} from '../../utils/socialVerification.ts';
import type { VendorStorefront } from '../../types/marketplace.ts';

export const authRouter = Router();

const AUTH_COOKIE_NAME = 'urplug_sid';

function setAuthSessionCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProductionEnvironment(),
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearAuthSessionCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProductionEnvironment(),
    path: '/',
  });
}

const authRateLimit = rateLimitMiddleware({
  keyPrefix: 'auth_endpoint',
  maxRequests: 30,
  windowMs: 60_000,
  message: 'Too many authentication attempts. Please wait a minute and retry.',
});

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  fullName: z.string().min(2).max(120),
  phone: z.string().optional().default(''),
  state: z.string().optional().default('Lagos State'),
  city: z.string().optional().default(''),
  preferredDeliveryState: z.string().max(80).nullable().optional(),
  preferredDeliveryCity: z.string().max(100).nullable().optional(),
  accountType: z.enum(['customer', 'vendor']).default('customer'),
  // 1-page vendor application fields (compatible with legacy registration fields too)
  registeredBusinessName: z.string().optional(),
  businessName: z.string().optional(),
  storeName: z.string().optional(),
  cacType: z.enum(['BN', 'RC', 'IT', 'LP', 'LLP', 'OTHER']).optional(),
  cacNumber: z.string().optional(),
  websiteUrl: z.string().optional(),
  applicantFullName: z.string().optional(),
  applicantPosition: z.string().optional(),
  businessEmail: z.string().email().optional(),
  businessPhone: z.string().optional(),
  authorityConfirmed: z.boolean().optional(),
  businessType: z.enum(['registered_business', 'business', 'individual']).optional(),
  operatingModel: z
    .enum(['available_for_delivery', 'preorder_sourcing', 'hybrid'])
    .optional()
    .default('available_for_delivery'),
  country: z.string().min(2).max(80).optional().default('Nigeria'),
  sourcingRegions: z.array(z.string().min(2).max(60)).max(20).optional().default([]),
  nigerianPartnerName: z.string().max(160).optional(),
  internalInstagramPrimary: z.string().max(120).optional(),
  internalInstagramSecondary: z.string().max(120).optional(),
  socialLinks: z.array(z.any()).optional(),
  socialAccounts: z
    .array(
      z.object({
        platform: z.string().max(60).optional(),
        value: z.string().max(300).optional(),
        handleOrUrl: z.string().max(300).optional(),
        url: z.string().max(300).optional(),
        handle: z.string().max(160).optional(),
      })
    )
    .max(8)
    .optional(),
  alternativeManualVerification: z.boolean().optional(),
  alternativeManualReason: z.string().optional(),
  agreementAccepted: z.boolean().optional(),
  termsAccepted: z.boolean().optional(),
  returnPolicy30DayAccepted: z.boolean().optional(),
  additionalWarrantyMonths: z
    .union([z.literal(0), z.literal(3), z.literal(6), z.literal(12)])
    .optional(),
  warrantyCoverage: z.string().max(1200).optional(),
  warrantyExclusions: z.string().max(1200).optional(),
  warrantyClaimProcess: z.string().max(800).optional(),
  warrantyCommitmentConfirmed: z.boolean().optional(),
  birthDay: z.number().int().min(1).max(31).nullable().optional(),
  birthMonth: z.number().int().min(1).max(12).nullable().optional(),
  birthdayOptIn: z.boolean().optional().default(false),
  marketingOptIn: z.boolean().optional().default(false),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/firebase', authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(idToken, true);
    if (!decoded?.uid || !decoded.email) {
      res.status(401).json({ error: 'Invalid Firebase account token.' });
      return;
    }
    if (decoded.email_verified !== true) {
      res.status(403).json({
        error: 'Verify your email address before signing into UrPlug.',
      });
      return;
    }

    const synced = await getOrCreateUser({
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name || decoded.email.split('@')[0],
      mfaEnabled: true,
      emailVerified: true,
    });

    if (synced.user.isSuspended || synced.user.restrictionStatus === 'suspended') {
      res.status(403).json({ error: 'This account is suspended.' });
      return;
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date(), emailVerified: true })
      .where(eq(users.uid, synced.user.uid));

    const session = await createDbSession({
      uid: synced.user.uid,
      role: synced.user.role,
      sessionVersion: synced.user.sessionVersion,
    });

    await appendImmutableAuditLog({
      actorId: synced.user.uid,
      actorRole: synced.user.role,
      department: synced.staffProfile ? 'technical_platform' : 'customer_action',
      action: 'firebase_google_login',
      targetType: 'user',
      targetId: synced.user.uid,
      reason: `Authenticated via Firebase Google Sign-In (${synced.user.email})`,
    });

    setAuthSessionCookie(res, session.token);

    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      user: synced.user,
      staffProfile: synced.staffProfile,
      accessibleDepartments: getAccessibleDepartments(synced.staffProfile),
      allowedAdminSections: getAdminAllowedSections(synced.staffProfile),
      rolePreset: synced.staffProfile ? inferRolePresetFromProfile(synced.staffProfile) : undefined,
      isReadOnlyAuditor: isReadOnlyAuditor(synced.staffProfile),
    });
  } catch (err) {
    console.error('Firebase auth exchange error:', err);
    res.status(401).json({ error: 'Firebase token verification failed.' });
  }
});

authRouter.post('/register', authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rawBody = (req.body || {}) as Record<string, unknown>;
    if (
      'birthYear' in rawBody ||
      'birth_year' in rawBody ||
      'year' in rawBody ||
      'dob' in rawBody ||
      'dateOfBirth' in rawBody
    ) {
      res.status(400).json({
        error:
          'Birth year and full date of birth are never collected. Provide only birthDay (1-31) and birthMonth (1-12).',
      });
      return;
    }

    const parsed = RegisterSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please complete all required registration fields.',
      });
      return;
    }
    const input = parsed.data;
    const normalizedEmail = (input.businessEmail || input.email).trim().toLowerCase();
    if (
      isDemoAccountEmail(normalizedEmail) ||
      normalizedEmail === PLATFORM_OWNER_EMAIL.toLowerCase()
    ) {
      res.status(403).json({
        error: 'This email domain or address is reserved and cannot be registered.',
      });
      return;
    }
    if ((input.birthDay && !input.birthMonth) || (!input.birthDay && input.birthMonth)) {
      res.status(400).json({ error: 'Provide both birthDay and birthMonth together.' });
      return;
    }
    if (input.birthdayOptIn && (!input.birthDay || !input.birthMonth)) {
      res.status(400).json({
        error: 'Select your birth day and month to opt in to birthday greetings.',
      });
      return;
    }
    if (input.birthDay && input.birthMonth && !isValidDayForMonth(input.birthDay, input.birthMonth)) {
      res.status(400).json({ error: 'Selected birth day is invalid for the chosen birth month.' });
      return;
    }

    let normalizedVendorCac = '';
    let resolvedCacType: CacRegistrationType = input.cacType || 'RC';
    const cleanedSocialLinks: Array<{
      id: string;
      platform: string;
      submittedValue?: string;
      handleOrUrl?: string;
      url: string;
      normalizedUrl?: string;
      handle: string;
      submittedAt?: string;
      verifiedStatus: 'pending';
      verificationStatus: 'pending';
      verified: boolean;
      verifiedByUid?: string | null;
      verifiedAt?: string | null;
      reviewNote?: string | null;
    }> = [];

    if (input.accountType === 'vendor') {
      if (input.businessType === 'individual') {
        res.status(400).json({
          error:
            'Individual seller onboarding is no longer supported. Register as a CAC-registered business.',
        });
        return;
      }
      const cleanCacRaw = String(input.cacNumber || '').trim();
      if (!cleanCacRaw || cleanCacRaw.length < 4) {
        res.status(400).json({
          error: 'A valid CAC Registration Number (BN/RC/IT/LP/LLP) is mandatory for vendor applications.',
        });
        return;
      }
      if (!input.cacType) {
        const prefixMatch = /^(BN|RC|IT|LP|LLP)/i.exec(cleanCacRaw);
        if (prefixMatch) resolvedCacType = prefixMatch[1].toUpperCase() as CacRegistrationType;
      }
      const cacCheck = validateCacNumberByType(resolvedCacType, cleanCacRaw);
      if (!cacCheck.valid) {
        res.status(400).json({
          error: cacCheck.error || 'Enter a valid CAC registration number.',
        });
        return;
      }
      normalizedVendorCac = cacCheck.normalized;

      // Mandatory two-platform social media verification for ALL vendor operating models
      const rawSubmittedAccounts: Array<{
        platform?: string;
        value?: string;
        handleOrUrl?: string;
        url?: string;
        handle?: string;
      }> = [];

      if (Array.isArray(input.socialAccounts) && input.socialAccounts.length > 0) {
        for (const item of input.socialAccounts) {
          rawSubmittedAccounts.push({
            platform: String(item?.platform || '').trim(),
            value: String(item?.value ?? item?.handleOrUrl ?? item?.url ?? item?.handle ?? '').trim(),
          });
        }
      } else if (Array.isArray(input.socialLinks) && input.socialLinks.length > 0) {
        for (const item of input.socialLinks) {
          rawSubmittedAccounts.push({
            platform: String(item?.platform || '').trim(),
            value: String(item?.submittedValue ?? item?.handleOrUrl ?? item?.url ?? item?.handle ?? '').trim(),
          });
        }
      } else {
        if (String(input.internalInstagramPrimary || '').trim()) {
          rawSubmittedAccounts.push({
            platform: 'Instagram',
            value: String(input.internalInstagramPrimary || '').trim(),
          });
        }
        if (String(input.internalInstagramSecondary || '').trim()) {
          rawSubmittedAccounts.push({
            platform: 'Instagram',
            value: String(input.internalInstagramSecondary || '').trim(),
          });
        }
      }

      const socialCheck = validateVendorSocialAccountsArray(rawSubmittedAccounts);
      if (!socialCheck.valid || !socialCheck.accounts || socialCheck.accounts.length < 2) {
        res.status(400).json({
          error:
            socialCheck.error ||
            'Please provide two active business social media accounts on two different platforms.',
        });
        return;
      }
      for (const acc of socialCheck.accounts) {
        cleanedSocialLinks.push({
          ...acc,
          verifiedStatus: 'pending',
          verificationStatus: 'pending',
          verified: false,
        });
      }

      if (input.websiteUrl && String(input.websiteUrl).trim()) {
        const webCheck = validateSocialUrl(String(input.websiteUrl));
        if (!webCheck.valid || !isSafePublicSocialHref(webCheck.normalized)) {
          res.status(400).json({ error: 'Enter a valid optional business website URL (e.g. https://yourstore.ng).' });
          return;
        }
      }
      if (input.agreementAccepted !== true) {
        res.status(400).json({
          error: 'Confirm accuracy, business authority, and UrPlug Vendor Terms and Privacy Notice before submitting.',
        });
        return;
      }
      if (input.returnPolicy30DayAccepted !== true) {
        res.status(400).json({
          error: 'Vendors must confirm UrPlug’s mandatory 30-day return policy.',
        });
        return;
      }
    } else if (input.termsAccepted !== true) {
      res.status(400).json({
        error: 'Accept UrPlug Customer Terms and Conditions, Privacy Notice, Returns & Refund Policy, Warranty Policy, and Customised Devices Policy to create an account.',
      });
      return;
    }

    const existing = await getUserByEmail(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const uid = `usr-${crypto.randomUUID()}`;
    const role = input.accountType === 'vendor' ? 'seller_pending' : 'buyer';
    const passwordHash = hashPasswordScrypt(input.password);
    const displayName =
      input.accountType === 'vendor'
        ? (input.storeName || input.businessName || input.registeredBusinessName || input.fullName).trim()
        : input.fullName.trim();

    const synced = await getOrCreateUser({
      uid,
      email: normalizedEmail,
      name: displayName,
      phone: input.businessPhone || input.phone,
      state: input.state,
      role,
      passwordHash,
      emailVerified: false,
      phoneVerified: false,
      primaryContactChannel: (input.businessPhone || input.phone).trim() ? 'phone' : 'email',
      birthDay: input.birthDay ?? null,
      birthMonth: input.birthMonth ?? null,
      birthdayOptIn: Boolean(input.birthdayOptIn),
      marketingOptIn: Boolean(input.marketingOptIn),
    });

    if (input.preferredDeliveryState || input.preferredDeliveryCity) {
      const { matchCanonicalNigerianState } = await import('../../utils/nigerianStates.ts');
      const matchedState = input.preferredDeliveryState
        ? matchCanonicalNigerianState(input.preferredDeliveryState)
        : null;
      await db
        .update(users)
        .set({
          ...(matchedState ? { preferredDeliveryState: matchedState, state: matchedState, preferredLocationConfirmedAt: new Date() } : {}),
          ...(input.preferredDeliveryCity ? { preferredDeliveryCity: input.preferredDeliveryCity.trim() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.uid, synced.user.uid));
    }

    // Record legal acceptance across all 5 role-applicable documents
    try {
      const legalDocs = await listLegalDocumentsWithVersions();
      const targetSlugs =
        input.accountType === 'vendor'
          ? [
              'vendor-agreement',
              'privacy-policy',
              'returns-and-refund-policy',
              'warranty-policy',
              'customised-devices-policy',
            ]
          : [
              'customer-terms-and-conditions',
              'privacy-policy',
              'returns-and-refund-policy',
              'warranty-policy',
              'customised-devices-policy',
            ];
      for (const slug of targetSlugs) {
        const docItem = legalDocs.find((d) => d.slug === slug);
        const ver = docItem?.publishedVersion || docItem?.latestDraftVersion;
        if (docItem && ver) {
          await recordLegalAcceptance({
            userUid: synced.user.uid,
            userType: input.accountType === 'vendor' ? 'vendor' : 'customer',
            documentSlugOrId: docItem.id,
            versionId: ver.id,
            consentType: input.accountType === 'vendor' ? 'vendor_application' : 'customer_signup',
            sessionMeta: { ip: req.ip, userAgent: req.get('user-agent') || undefined },
          });
        }
      }
    } catch (legalErr) {
      console.warn('Non-blocking legal acceptance log warning:', (legalErr as Error)?.message);
    }

    let createdApplicationId: string | null = null;
    if (input.accountType === 'vendor') {
      const regBizName = (input.registeredBusinessName || input.businessName || displayName).trim();
      const storeName = (input.storeName || input.businessName || displayName).trim();
      const maxSeqFromDb = async () => {
        const rows = await db.select({ vendorNumber: vendors.vendorNumber }).from(vendors);
        const existingNumbers = new Set(rows.map((v) => v.vendorNumber));
        const maxExistingSeq = rows.reduce((max, v) => {
          const m = /^U-(\d+)$/i.exec(String(v.vendorNumber || '').trim());
          const n = m ? Number.parseInt(m[1], 10) : 0;
          return Number.isFinite(n) && n > max ? n : max;
        }, 0);
        return { existingNumbers, maxExistingSeq };
      };

      const state = await loadFullMarketplaceState();
      const { existingNumbers, maxExistingSeq } = await maxSeqFromDb();
      let seq = Math.max(Number(state.nextVendorSeq || 50), maxExistingSeq + 1);
      let vendorNum = generateVendorNumber(seq);
      while (existingNumbers.has(vendorNum)) {
        seq += 1;
        vendorNum = generateVendorNumber(seq);
      }

      const buildVendorDraft = (assignedNumber: string): VendorStorefront & { ownerUid?: string } => ({
        id: uid,
        ownerUid: uid,
        vendorNumber: assignedNumber,
        name: storeName,
        legalName: regBizName,
        businessType: 'registered_business',
        cacNumber: normalizedVendorCac,
        cacStatus: 'under_review',
        repNinStatus: 'not_started',
        repLivenessStatus: 'not_started',
        repFaceMatchStatus: 'not_performed',
        bankVerificationStatus: 'unverified',
        logo: '',
        banner: '',
        description: 'Registered business pending UrPlug manual CAC & social-media verification review.',
        location: input.city ? `${input.city.trim()}, ${input.state}` : input.state,
        state: input.state,
        rating: 0,
        completedOrders: 0,
        followerCount: 0,
        verificationStatus: 'Under Review',
        verificationBadge: false,
        identityVerificationStatus: 'Under Review',
        socialVerificationStatus: input.alternativeManualVerification ? 'Needs Info' : 'Under Review',
        socialLinks: cleanedSocialLinks as any,
        alternativeManualVerification: Boolean(input.alternativeManualVerification),
        alternativeManualReason: input.alternativeManualReason,
        warrantyPolicy: `${input.additionalWarrantyMonths ?? 3}-month vendor hardware warranty + mandatory 30-day UrPlug return guarantee`,
        deliveryPolicy: 'UrPlug courier dispatch or Lagos/state pickup',
        announcements: [],
        promotions: [],
        returnPolicy30DayAccepted: Boolean(input.returnPolicy30DayAccepted),
        returnPolicyConfirmedAt: input.returnPolicy30DayAccepted ? new Date().toISOString() : null,
        additionalWarrantyMonths: input.additionalWarrantyMonths ?? 0,
        warrantyCoverage:
          input.warrantyCoverage?.trim() ||
          'Hardware and functional defects not disclosed prior to purchase.',
        warrantyExclusions:
          input.warrantyExclusions?.trim() ||
          'Physical drop/impact damage, liquid ingress, unauthorised repairs, and disclosed listing limitations.',
        warrantyClaimProcess:
          input.warrantyClaimProcess?.trim() ||
          'Submit a warranty claim directly inside your UrPlug order within the active warranty period.',
        operatingModel: input.operatingModel || 'available_for_delivery',
        country: (input.country || 'Nigeria').trim(),
        jurisdictionType:
          (input.country || 'Nigeria').trim().toLowerCase() === 'nigeria'
            ? 'local_nigeria'
            : 'international',
        preorderEnabled: false,
        sourcingRegions: Array.isArray(input.sourcingRegions) ? input.sourcingRegions : [],
      } as any);

      let savedVendor = false;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        try {
          await upsertVendorRecord(buildVendorDraft(vendorNum), {
            idType: `CAC (${resolvedCacType}) + Private Business Social Verification`,
            idNumber: normalizedVendorCac,
            cacNumber: normalizedVendorCac,
            files: [],
          });
          savedVendor = true;
          break;
        } catch (err: any) {
          const code = err?.code || err?.cause?.code;
          const constraint = err?.constraint || err?.cause?.constraint;
          if (code === '23505' && constraint === 'vendors_vendor_number_unique') {
            const latest = await maxSeqFromDb();
            seq = Math.max(seq + 1, latest.maxExistingSeq + 1);
            vendorNum = generateVendorNumber(seq);
            while (latest.existingNumbers.has(vendorNum)) {
              seq += 1;
              vendorNum = generateVendorNumber(seq);
            }
            continue;
          }
          throw err;
        }
      }
      if (!savedVendor) {
        throw new Error('Unable to allocate unique vendor number after concurrency retries.');
      }
      await setSettingValue('next_vendor_seq', { value: seq + 1 }, uid);
      await upsertVendorSocialVerifications(uid, cleanedSocialLinks);

      createdApplicationId = `vapp-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
      await db.insert(vendorApplications).values({
        id: createdApplicationId,
        userUid: uid,
        vendorId: uid,
        registeredBusinessName: regBizName,
        storeName,
        cacType: resolvedCacType,
        cacNumber: normalizedVendorCac,
        businessCity: (input.city || input.state || 'Lagos').trim(),
        businessState: input.state,
        websiteUrl: input.websiteUrl ? String(input.websiteUrl).trim() : null,
        applicantLegalName: (input.applicantFullName || input.fullName).trim(),
        applicantPosition: (input.applicantPosition || 'Authorised Representative').trim(),
        businessEmail: normalizedEmail,
        businessPhone: (input.businessPhone || input.phone || '').trim(),
        authorityConfirmed: input.authorityConfirmed !== false,
        operatingModel: input.operatingModel || 'available_for_delivery',
        country: (input.country || 'Nigeria').trim(),
        sourcingRegions: Array.isArray(input.sourcingRegions) ? input.sourcingRegions : [],
        nigerianPartnerName: input.nigerianPartnerName ? String(input.nigerianPartnerName).trim() : null,
        internalInstagramPrimary: '',
        internalInstagramSecondary: '',
        socialLinks: cleanedSocialLinks as Array<{ platform: string; url: string; handle?: string }>,
        acceptedAgreementVersion: '1.0-draft',
        returnPolicy30DayAccepted: Boolean(input.returnPolicy30DayAccepted),
        additionalWarrantyMonths: input.additionalWarrantyMonths ?? 0,
        warrantyCoverage:
          input.warrantyCoverage?.trim() ||
          'Hardware and functional defects not disclosed prior to purchase.',
        warrantyExclusions:
          input.warrantyExclusions?.trim() ||
          'Physical drop/impact damage, liquid ingress, unauthorised repairs, and disclosed listing limitations.',
        warrantyCommitmentConfirmed: Boolean(input.warrantyCommitmentConfirmed),
        submittedAt: new Date(),
        status: 'submitted',
        vendorResponseNotes: 'Vendor application submitted via 1-page registration form.',
      });

      const { emitRealtimeEvent } = await import('../realtimeHub.ts');
      emitRealtimeEvent({
        eventType: 'verification.updated',
        adminStaff: true,
        recipientUids: [uid],
        vendorIds: [uid],
        payload: {
          applicationId: createdApplicationId,
          vendorId: uid,
          operatingModel: input.operatingModel || 'available_for_delivery',
          status: 'submitted',
        },
      });

      for (const reviewer of ['staff-vendor-1', 'admin-owner-1']) {
        await insertNotificationIdempotent({
          recipientUid: reviewer,
          recipientRole: 'admin',
          title: `New Vendor Application: ${storeName}`,
          message: `${regBizName} (${resolvedCacType}: ${normalizedVendorCac} · ${(input.operatingModel || 'available_for_delivery').replace(/_/g, ' ')}) submitted a vendor verification application.`,
          type: 'verification',
          category: 'verification',
          vendorId: uid,
          actionLabel: 'Review Application',
          dedupKey: `new-vapp-${createdApplicationId}-${reviewer}`,
        });
      }
    }

    const session = await createDbSession({
      uid: synced.user.uid,
      role: synced.user.role,
      sessionVersion: synced.user.sessionVersion,
    });

    await appendImmutableAuditLog({
      actorId: synced.user.uid,
      actorRole: synced.user.role,
      department: input.accountType === 'vendor' ? 'vendor_marketplace' : 'customer_action',
      action: 'account_registered',
      targetType: 'user',
      targetId: synced.user.uid,
      reason: `New ${input.accountType} registration completed for ${normalizedEmail}`,
    });

    setAuthSessionCookie(res, session.token);

    res.status(201).json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      user: synced.user,
      vendorApplicationId: createdApplicationId,
      staffProfile: synced.staffProfile,
      accessibleDepartments: getAccessibleDepartments(synced.staffProfile),
      allowedAdminSections: getAdminAllowedSections(synced.staffProfile),
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Unable to complete account registration.' });
  }
});

const DUMMY_PASSWORD_HASH = hashPasswordScrypt('urplug-timing-equalization-placeholder-only');

authRouter.post('/login', authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const userRow = await getUserByEmail(email);
    if (!userRow) {
      // Equalize scrypt verification timing so missing emails are harder to enumerate
      verifyPasswordScrypt(parsed.data.password, DUMMY_PASSWORD_HASH);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!verifyPasswordScrypt(parsed.data.password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.isSuspended || userRow.restrictionStatus === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended. Contact UrPlug support.' });
      return;
    }

    const staffProfile = await getStaffProfileByUid(userRow.uid);
    if (userRow.role === 'admin' && staffProfile && !staffProfile.isActive) {
      res.status(403).json({ error: 'Staff access is currently deactivated.' });
      return;
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.uid, userRow.uid));

    const userDto = toUserRecordDto(userRow);
    const session = await createDbSession({
      uid: userDto.uid,
      role: userDto.role,
      sessionVersion: userDto.sessionVersion,
    });

    await appendImmutableAuditLog({
      actorId: userDto.uid,
      actorRole: userDto.role,
      department: staffProfile ? 'technical_platform' : 'customer_action',
      action: 'password_login',
      targetType: 'user',
      targetId: userDto.uid,
      reason: `Signed in via password verification (${userDto.email})`,
    });

    setAuthSessionCookie(res, session.token);

    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      user: userDto,
      staffProfile,
      accessibleDepartments: getAccessibleDepartments(staffProfile),
      allowedAdminSections: getAdminAllowedSections(staffProfile),
      rolePreset: staffProfile ? inferRolePresetFromProfile(staffProfile) : undefined,
      isReadOnlyAuditor: isReadOnlyAuditor(staffProfile),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Authentication service error.' });
  }
});

authRouter.post('/demo-login', authRateLimit, async (req, res) => {
  try {
    if (isProductionEnvironment() || !isDemoModeAllowed()) {
      res.status(403).json({ error: 'Demo persona switching is disabled in production.' });
      return;
    }

    await ensureDatabaseSeeded();
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Demo account email is required.' });
      return;
    }

    if (!isDemoAccountEmail(email) || email === PLATFORM_OWNER_EMAIL.toLowerCase()) {
      res.status(403).json({
        error: 'Demo login is restricted strictly to designated @usedright.demo persona accounts.',
      });
      return;
    }

    const userRow = await getUserByEmail(email);
    if (!userRow) {
      res.status(404).json({ error: 'Demo persona account not found.' });
      return;
    }
    if (!userRow.isDemo) {
      res.status(403).json({
        error: 'Real customer, vendor, or staff accounts cannot be accessed via demo login.',
      });
      return;
    }
    if (userRow.isSuspended || userRow.restrictionStatus === 'suspended') {
      res.status(403).json({ error: 'This demo account is currently suspended.' });
      return;
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.uid, userRow.uid));

    const staffProfile = await getStaffProfileByUid(userRow.uid);
    const userDto = toUserRecordDto(userRow);
    const session = await createDbSession({
      uid: userDto.uid,
      role: userDto.role,
      sessionVersion: userDto.sessionVersion,
    });

    setAuthSessionCookie(res, session.token);

    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      user: userDto,
      staffProfile,
      accessibleDepartments: getAccessibleDepartments(staffProfile),
      allowedAdminSections: getAdminAllowedSections(staffProfile),
      rolePreset: staffProfile ? inferRolePresetFromProfile(staffProfile) : undefined,
      isReadOnlyAuditor: isReadOnlyAuditor(staffProfile),
      isPlatformOwner: false,
    });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Unable to open demo persona session.' });
  }
});

authRouter.get('/me', optionalAuth(), async (req, res) => {
  const auth = req.auth;
  if (!auth) {
    if (String(req.query.optional || '') === '1') {
      res.json({
        ok: true,
        authenticated: false,
        user: null,
        staffProfile: null,
        accessibleDepartments: [],
      });
      return;
    }
    res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
    });
    return;
  }
  if (auth.user.isSuspended || auth.user.restrictionStatus === 'suspended') {
    res.status(403).json({
      error: 'Your account is currently suspended. Contact UrPlug support.',
    });
    return;
  }
  const activeToken =
    auth.authSource === 'session_token' ? extractBearerToken(req) || undefined : undefined;
  res.json({
    ok: true,
    authenticated: true,
    token: activeToken,
    user: auth.user,
    staffProfile: auth.staffProfile,
    accessibleDepartments: getAccessibleDepartments(auth.staffProfile),
    allowedAdminSections: getAdminAllowedSections(auth.staffProfile),
    rolePreset: auth.staffProfile ? inferRolePresetFromProfile(auth.staffProfile) : undefined,
    isReadOnlyAuditor: isReadOnlyAuditor(auth.staffProfile),
  });
});

authRouter.post('/logout', optionalAuth(), async (req, res) => {
  const token = extractBearerToken(req);
  if (token?.startsWith('ur_')) {
    await revokeSingleSessionByToken(token);
  }
  clearAuthSessionCookie(res);
  res.json({ ok: true });
});

const OTP_MAX_FAILED_ATTEMPTS = 5;

function hashContactOtp(uid: string, channel: 'email' | 'phone', code: string): string {
  inspectOtpHmacConfig();
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`contact-otp:${uid}:${channel}:${code}`)
    .digest('hex');
}

authRouter.post('/contact-otp/send', requireAuth(), authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const channel: 'email' | 'phone' = req.body?.channel === 'email' ? 'email' : 'phone';
    const uid = req.auth!.user.uid;

    const cooldownLimit = await checkPgRateLimit(`otp-cooldown:${uid}:${channel}`, 1, 60_000);
    if (!cooldownLimit.allowed) {
      res.setHeader('Retry-After', String(cooldownLimit.retryAfterSeconds));
      res.status(429).json({
        error: `Please wait ${cooldownLimit.retryAfterSeconds} seconds before requesting another verification code.`,
      });
      return;
    }

    const sendLimit = await checkPgRateLimit(`otp-send:${uid}:${channel}`, 5, 10 * 60_000);
    if (!sendLimit.allowed) {
      res.setHeader('Retry-After', String(sendLimit.retryAfterSeconds));
      res.status(429).json({
        error: `Too many verification code requests. Please wait ${sendLimit.retryAfterSeconds} seconds before trying again.`,
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const otpHash = hashContactOtp(uid, channel, code);

    await db
      .update(users)
      .set({
        contactOtpHash: otpHash,
        contactOtpChannel: channel,
        contactOtpExpiresAt: expiresAt,
        contactOtpAttempts: 0,
        contactOtpLockedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid));

    const { isEmailProviderConfigured, isSmsProviderConfigured, sendTransactionalEmail, sendTransactionalSms } =
      await import('../notifications/emailSmsProvider.ts');
    const smsConfigured = isSmsProviderConfigured();
    const emailConfigured = isEmailProviderConfigured();
    const providerConfigured = channel === 'phone' ? smsConfigured : emailConfigured;
    const demoAllowed = isDemoModeAllowed() && !isProductionEnvironment();

    if (!providerConfigured && !demoAllowed) {
      res.status(503).json({
        ok: false,
        configured: false,
        channel,
        error: `External ${channel.toUpperCase()} OTP delivery provider is not configured. Verification cannot be sent automatically yet.`,
      });
      return;
    }

    if (providerConfigured) {
      const dispatch =
        channel === 'phone'
          ? await sendTransactionalSms({
              toPhone: req.auth!.user.phone || '',
              text: `Your UrPlug verification code is ${code}. It expires in 10 minutes. Do not share this code.`,
              channel: 'dnd',
            })
          : await sendTransactionalEmail({
              toEmail: req.auth!.user.email,
              subject: 'Your UrPlug Verification Code',
              text: `Your UrPlug verification code is ${code}. It expires in 10 minutes. Never share this code with anyone.`,
              idempotencyKey: `otp-${uid}-${Math.floor(Date.now() / 60_000)}`,
            });
      if (!dispatch.ok) {
        console.warn(`OTP dispatch failed via ${dispatch.provider}: ${dispatch.error || 'unknown'}`);
        res.status(502).json({
          ok: false,
          configured: true,
          deliveryState: dispatch.deliveryState,
          provider: dispatch.provider,
          error: `Unable to dispatch ${channel.toUpperCase()} verification code right now. Please try again shortly.`,
        });
        return;
      }
      res.json({
        ok: true,
        configured: true,
        deliveryMode: 'provider_accepted',
        provider: dispatch.provider,
        channel,
        expiresAt: expiresAt.toISOString(),
        message: `A 6-digit verification code was submitted to ${dispatch.provider} for delivery to your ${channel}.`,
      });
      return;
    }

    res.json({
      ok: true,
      configured: false,
      deliveryMode: 'demo_preview_only',
      channel,
      expiresAt: expiresAt.toISOString(),
      ...(demoAllowed ? { demoPreviewCode: code } : {}),
      message: `Preview mode: SMS/Email provider not configured; use code ${code} to test verification locally.`,
    });
  } catch (err) {
    console.error('Send contact OTP error:', err);
    res.status(500).json({ error: 'Unable to issue contact verification code.' });
  }
});

authRouter.post('/contact-otp/verify', requireAuth(), authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const code = String(req.body?.code || '').trim();
    const channel: 'email' | 'phone' = req.body?.channel === 'email' ? 'email' : 'phone';
    const uid = req.auth!.user.uid;
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter a valid 6-digit verification code.' });
      return;
    }

    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    const u = rows[0];
    if (!u) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    if (u.contactOtpLockedUntil && u.contactOtpLockedUntil.getTime() > Date.now()) {
      res.status(429).json({
        error: 'Too many incorrect verification attempts. Request a new verification code.',
      });
      return;
    }

    if (!u.contactOtpHash || !u.contactOtpExpiresAt) {
      res.status(400).json({ error: 'No active verification code found. Request a new code first.' });
      return;
    }
    if (u.contactOtpChannel && u.contactOtpChannel !== channel) {
      res.status(400).json({ error: 'Active verification code was issued for a different channel.' });
      return;
    }
    if (u.contactOtpExpiresAt.getTime() < Date.now()) {
      res.status(400).json({ error: 'Verification code has expired. Request a new code.' });
      return;
    }

    const expected = Buffer.from(hashContactOtp(u.uid, channel, code), 'hex');
    const actual = Buffer.from(u.contactOtpHash, 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      const [inc] = await db
        .update(users)
        .set({
          contactOtpAttempts: sql`COALESCE(${users.contactOtpAttempts}, 0) + 1`,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, u.uid))
        .returning({ contactOtpAttempts: users.contactOtpAttempts });
      const nextCount = Number(inc?.contactOtpAttempts || 1);
      if (nextCount >= OTP_MAX_FAILED_ATTEMPTS) {
        await db
          .update(users)
          .set({
            contactOtpHash: null,
            contactOtpChannel: null,
            contactOtpExpiresAt: null,
            contactOtpLockedUntil: new Date(Date.now() + 10 * 60_000),
            updatedAt: new Date(),
          })
          .where(eq(users.uid, u.uid));
        res.status(429).json({
          error: 'Too many incorrect attempts. This verification code has been invalidated; request a new code.',
        });
        return;
      }

      res.status(400).json({
        error: 'Incorrect verification code.',
        remainingAttempts: Math.max(0, OTP_MAX_FAILED_ATTEMPTS - nextCount),
      });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(channel === 'phone' ? { phoneVerified: true } : { emailVerified: true }),
        primaryContactChannel: channel,
        contactOtpHash: null,
        contactOtpChannel: null,
        contactOtpExpiresAt: null,
        contactOtpAttempts: 0,
        contactOtpLockedUntil: null,
        updatedAt: new Date(),
      })
      .where(and(eq(users.uid, u.uid), eq(users.contactOtpHash, u.contactOtpHash)))
      .returning();

    if (!updated) {
      res.status(400).json({ error: 'Verification code has already been used or replaced.' });
      return;
    }

    res.json({
      ok: true,
      channel,
      user: toUserRecordDto(updated),
      message: `${channel === 'phone' ? 'Phone number' : 'Email address'} verified.`,
    });
  } catch (err) {
    console.error('Verify contact OTP error:', err);
    res.status(500).json({ error: 'Unable to verify contact code.' });
  }
});

// ========== PASSWORD RESET FLOW (CUSTOMER & VENDOR) ==========

function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(String(raw || '')).digest('hex');
}

authRouter.post('/forgot-password', authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const genericMessage =
      'If an account matches that email address, a password reset link has been prepared.';
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    const emailLimit = await checkPgRateLimit(`pw-reset-email:${hashOpaqueToken(email).slice(0, 16)}`, 5, 15 * 60_000);
    if (!emailLimit.allowed) {
      res.setHeader('Retry-After', String(emailLimit.retryAfterSeconds));
      res.status(429).json({
        error: `Too many reset requests. Wait ${emailLimit.retryAfterSeconds} seconds before trying again.`,
      });
      return;
    }

    const userRow = await getUserByEmail(email);
    const demoAllowed = isDemoModeAllowed() && !isProductionEnvironment();

    if (!userRow || userRow.isSuspended || userRow.restrictionStatus === 'suspended') {
      // Anti-enumeration: identical generic 200 response
      res.json({ ok: true, message: genericMessage });
      return;
    }

    const rawResetToken = `urpw_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = hashOpaqueToken(rawResetToken);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    // Invalidate prior unused tokens for this user
    await db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.userUid, userRow.uid), isNull(passwordResetTokens.usedAt)));

    await db.insert(passwordResetTokens).values({
      id: `pwr-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      userUid: userRow.uid,
      tokenHash,
      expiresAt,
      requestedIpHash: hashIpForAudit(req),
    });

    await appendImmutableAuditLog({
      actorId: userRow.uid,
      actorRole: userRow.role,
      actorType: 'buyer',
      department: 'technical_platform',
      action: 'password_reset_requested',
      targetType: 'user',
      targetId: userRow.uid,
      reason: 'Single-use expiring password reset token issued (raw token never logged).',
    });

    const { isEmailProviderConfigured, sendTransactionalEmail } =
      await import('../notifications/emailSmsProvider.ts');
    const configuredNow = isEmailProviderConfigured();
    let deliveryState: 'provider_accepted' | 'unconfigured' | 'failed' = 'unconfigured';
    if (configuredNow) {
      const appBase = String(process.env.APP_URL || 'https://urplug.app').replace(/\/+$/, '');
      const resetLink = `${appBase}/#reset-password?token=${encodeURIComponent(rawResetToken)}`;
      const dispatch = await sendTransactionalEmail({
        toEmail: userRow.email,
        subject: 'Reset your UrPlug password',
        text: `We received a request to reset your UrPlug password. Use this single-use link (expires in 30 minutes):\n\n${resetLink}\n\nIf you did not request this, you can safely ignore this email.`,
        idempotencyKey: `pwreset-${tokenHash.slice(0, 24)}`,
      });
      deliveryState = dispatch.deliveryState;
    }

    res.json({
      ok: true,
      message: genericMessage,
      deliveryConfigured: configuredNow,
      deliveryState,
      ...(demoAllowed && !configuredNow
        ? {
            deliveryMode: 'demo_preview_only',
            demoPreviewResetToken: rawResetToken,
            expiresAt: expiresAt.toISOString(),
          }
        : {}),
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

authRouter.post('/reset-password', authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!token || token.length < 16) {
      res.status(400).json({ error: 'A valid password reset token is required.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const tokenHash = hashOpaqueToken(token);
    const now = new Date();

    // Atomic single-use token claim (prevents replay & concurrent race conditions)
    const claimedRows = await db
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, now)
        )
      )
      .returning();

    const claimed = claimedRows[0];
    if (!claimed) {
      res.status(400).json({
        error: 'This password reset token is invalid, expired, or has already been used.',
      });
      return;
    }

    const nextPasswordHash = hashPasswordScrypt(newPassword);
    await db
      .update(users)
      .set({
        passwordHash: nextPasswordHash,
        updatedAt: now,
      })
      .where(eq(users.uid, claimed.userUid));

    // Revoke ALL existing sessions and bump session_version
    await revokeAllUserSessions(claimed.userUid);
    clearAuthSessionCookie(res);

    await insertNotificationIdempotent({
      recipientUid: claimed.userUid,
      recipientRole: 'buyer',
      title: 'Password changed successfully',
      message:
        'Your UrPlug password was reset and all previous active sessions were signed out for security.',
      type: 'verification',
      category: 'system',
      dedupKey: `pw-reset-done-${claimed.id}`,
    });

    await appendImmutableAuditLog({
      actorId: claimed.userUid,
      actorRole: 'user',
      actorType: 'buyer',
      department: 'technical_platform',
      action: 'password_reset_completed',
      targetType: 'user',
      targetId: claimed.userUid,
      reason: 'Password updated using single-use reset token and all active sessions revoked.',
    });

    res.json({
      ok: true,
      message: 'Password updated successfully. All active sessions were signed out — please sign in again.',
    });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Unable to reset password.' });
  }
});

// ========== SHORT-LIVED SINGLE-USE WEBSOCKET HANDSHAKE TICKET ==========

authRouter.post('/ws-ticket', requireAuth(), authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rawTicket = `wst_${crypto.randomBytes(24).toString('base64url')}`;
    const ticketHash = hashOpaqueToken(rawTicket);
    const expiresAt = new Date(Date.now() + 60_000);

    await db.insert(wsAuthTickets).values({
      id: `wst-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      ticketHash,
      userUid: req.auth!.user.uid,
      sessionVersion: req.auth!.user.sessionVersion,
      expiresAt,
    });

    res.json({
      ok: true,
      ticket: rawTicket,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    console.error('WS ticket issue error:', err);
    res.status(500).json({ error: 'Unable to issue WebSocket authentication ticket.' });
  }
});
