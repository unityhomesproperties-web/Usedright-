import crypto from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { users, vendorApplications } from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  createDbSession,
  getOrCreateUser,
  getStaffProfileByUid,
  getUserByEmail,
  hashPasswordScrypt,
  revokeSingleSessionByToken,
  toUserRecordDto,
  verifyPasswordScrypt,
} from '../../db/users.ts';
import {
  extractBearerToken,
  requireAuth,
} from '../../middleware/auth.ts';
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
import { rateLimitMiddleware } from '../rateLimit.ts';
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
import type { VendorStorefront } from '../../types/marketplace.ts';

export const authRouter = Router();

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
  socialLinks: z.array(z.any()).optional(),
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
    const decoded = await adminAuth.verifyIdToken(idToken);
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
    let cleanedSocialLinks: Array<{
      id: string;
      platform: string;
      url: string;
      handle: string;
      verifiedStatus: 'pending';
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

      // Full 1-page vendor UI sends authorityConfirmed / socialLinks; preserve compatibility with API tests that omit optional fields
      if (Array.isArray(input.socialLinks) && input.socialLinks.length > 0) {
        for (const item of input.socialLinks) {
          const urlCheck = validateSocialUrl(String(item?.url || ''));
          if (!urlCheck.valid) {
            res.status(400).json({ error: `Enter a valid business social or website URL (${String(item?.url || '')}).` });
            return;
          }
          cleanedSocialLinks.push({
            id: `soc-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
            platform: String(item?.platform || 'Instagram').trim(),
            url: urlCheck.normalized,
            handle: String(item?.handle || urlCheck.normalized).trim(),
            verifiedStatus: 'pending',
          });
        }
      }
      if (input.websiteUrl && String(input.websiteUrl).trim()) {
        const webCheck = validateSocialUrl(String(input.websiteUrl));
        if (!webCheck.valid) {
          res.status(400).json({ error: 'Enter a valid optional business website URL (e.g. https://yourstore.ng).' });
          return;
        }
      }
      if (input.agreementAccepted === false) {
        res.status(400).json({
          error: 'Confirm accuracy, business authority, and UrPlug Vendor Terms and Privacy Notice before submitting.',
        });
        return;
      }
      if (input.returnPolicy30DayAccepted === false) {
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
      const state = await loadFullMarketplaceState();
      const existingNumbers = new Set(state.vendors.map((v) => v.vendorNumber));
      const maxExistingSeq = state.vendors.reduce((max, v) => {
        const m = /^U-(\d+)$/i.exec(String(v.vendorNumber || '').trim());
        const n = m ? Number.parseInt(m[1], 10) : 0;
        return Number.isFinite(n) && n > max ? n : max;
      }, 0);
      let seq = Math.max(Number(state.nextVendorSeq || 50), maxExistingSeq + 1);
      let vendorNum = generateVendorNumber(seq);
      while (existingNumbers.has(vendorNum)) {
        seq += 1;
        vendorNum = generateVendorNumber(seq);
      }
      const newVendor: VendorStorefront & { ownerUid?: string } = {
        id: uid,
        ownerUid: uid,
        vendorNumber: vendorNum,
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
      };
      await upsertVendorRecord(newVendor, {
        idType: `CAC (${resolvedCacType}) + Private Business Social Verification`,
        idNumber: normalizedVendorCac,
        cacNumber: normalizedVendorCac,
        files: [],
      });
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

      for (const reviewer of ['staff-vendor-1', 'admin-owner-1']) {
        await insertNotificationIdempotent({
          recipientUid: reviewer,
          recipientRole: 'admin',
          title: `New Vendor Application: ${storeName}`,
          message: `${regBizName} (${resolvedCacType}: ${normalizedVendorCac}) submitted a vendor verification application.`,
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
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.isSuspended || userRow.restrictionStatus === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended. Contact UrPlug support.' });
      return;
    }

    if (!verifyPasswordScrypt(parsed.data.password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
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

authRouter.get('/me', requireAuth(), async (req, res) => {
  const auth = req.auth!;
  res.json({
    ok: true,
    user: auth.user,
    staffProfile: auth.staffProfile,
    accessibleDepartments: getAccessibleDepartments(auth.staffProfile),
    allowedAdminSections: getAdminAllowedSections(auth.staffProfile),
    rolePreset: auth.staffProfile ? inferRolePresetFromProfile(auth.staffProfile) : undefined,
    isReadOnlyAuditor: isReadOnlyAuditor(auth.staffProfile),
  });
});

authRouter.post('/logout', requireAuth(), async (req, res) => {
  const token = extractBearerToken(req);
  if (token?.startsWith('ur_')) {
    await revokeSingleSessionByToken(token);
  }
  res.json({ ok: true });
});

function hashContactOtp(uid: string, code: string): string {
  inspectOtpHmacConfig();
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`contact-otp:${uid}:${code}`)
    .digest('hex');
}

authRouter.post('/contact-otp/send', requireAuth(), authRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const channel = req.body?.channel === 'email' ? 'email' : 'phone';
    const uid = req.auth!.user.uid;
    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const otpHash = hashContactOtp(uid, code);

    await db
      .update(users)
      .set({
        contactOtpHash: otpHash,
        contactOtpExpiresAt: expiresAt,
        primaryContactChannel: channel,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid));

    const smsConfigured = Boolean(process.env.TERMII_API_KEY || process.env.TWILIO_ACCOUNT_SID);
    const emailConfigured = Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST);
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

    res.json({
      ok: true,
      configured: providerConfigured,
      deliveryMode: providerConfigured ? 'provider_dispatched' : 'demo_preview_only',
      channel,
      expiresAt: expiresAt.toISOString(),
      ...(demoAllowed ? { demoPreviewCode: code } : {}),
      message: providerConfigured
        ? `A 6-digit verification code was sent to your ${channel}.`
        : `Preview mode: SMS/Email provider not configured; use code ${code} to test verification locally.`,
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
    const channel = req.body?.channel === 'email' ? 'email' : 'phone';
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter a valid 6-digit verification code.' });
      return;
    }

    const rows = await db.select().from(users).where(eq(users.uid, req.auth!.user.uid)).limit(1);
    const u = rows[0];
    if (!u || !u.contactOtpHash || !u.contactOtpExpiresAt) {
      res.status(400).json({ error: 'No active verification code found. Request a new code first.' });
      return;
    }
    if (u.contactOtpExpiresAt.getTime() < Date.now()) {
      res.status(400).json({ error: 'Verification code has expired. Request a new code.' });
      return;
    }

    const expected = Buffer.from(hashContactOtp(u.uid, code), 'hex');
    const actual = Buffer.from(u.contactOtpHash, 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      res.status(400).json({ error: 'Incorrect verification code.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(channel === 'phone' ? { phoneVerified: true } : { emailVerified: true }),
        contactOtpHash: null,
        contactOtpExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, u.uid))
      .returning();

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
