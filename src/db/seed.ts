import crypto from 'node:crypto';
import { count, eq, inArray } from 'drizzle-orm';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog.ts';
import { db, withDbRetry } from './index.ts';
import {
  backgroundJobs,
  catalogueModels,
  categories,
  conversations,
  customiseServices,
  deliverySubsidies,
  disputeCategories,
  disputes,
  evidenceRules,
  immutableAuditLogs,
  investigationCases,
  ledgerAccounts,
  ledgerEntries,
  listingAccessoryLinks,
  listingPriceHistory,
  listings,
  makerCheckerApprovals,
  manualVerificationRecords,
  messages,
  moderationFlags,
  notifications,
  orders,
  parentOrders,
  paymentHolds,
  paymentWebhookEvents,
  platformSettings,
  promotionsCampaigns,
  staffProfiles,
  starterPackItems,
  starterPacks,
  users,
  vendorApplications,
  vendorReviews,
  vendors,
  vendorSocialVerifications,
  vendorVerificationAccessLogs,
  vendorVerificationEvents,
  warrantyClaims,
  wishlists,
} from './schema.ts';
import { ensureAdminControlCentreSchema } from './schemaSync.ts';
import { inferListingSubcategory } from '../utils/taxonomyAndCompatibility.ts';
import { CENTRAL_PARENT_MODELS } from '../utils/vendorBulk.ts';
import { ensureLegalDocumentsSeeded } from '../server/legalDocuments.ts';
import { ensureProductUpgradeSeeded } from '../server/routes/productUpgrade.ts';
import { ensureEditorialSeeded, sanitizeExistingEditorialBrandCopy } from './editorialSeed.ts';
import { syncAppNotificationsToPg } from '../server/wishlistNotifications.ts';
import { hashPasswordScrypt } from './users.ts';
import {
  DEFAULT_DEMO_ADMIN_PASSCODE,
  DEFAULT_DEMO_STAFF_PASSCODE,
  hashDeliveryPinHmac,
  isDemoAccountEmail,
  isDemoModeAllowed,
  isProductionEnvironment,
  resolveAppEnvironment,
} from '../server/environment.ts';
import {
  ADMIN_ROLE_PRESETS,
  ALL_DEPARTMENTS,
  createFullPermissionsMap,
  DEFAULT_MAKER_CHECKER_THRESHOLDS,
  PLATFORM_OWNER_EMAIL,
} from '../server/governance.ts';
import { APPROVED_DISPUTE_REASONS } from '../utils/warranty.ts';
import type { MarketplaceState, Order, VendorStorefront } from '../types/marketplace.ts';

export { hashDeliveryPinHmac };

let seedPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      await ensureAdminControlCentreSchema();
      await withDbRetry(() => ensureLegalDocumentsSeeded());
      await withDbRetry(() => ensureProductUpgradeSeeded());
      const existing = await withDbRetry(() => db.select({ total: count() }).from(listings));
      if ((existing[0]?.total ?? 0) > 0) {
        await withDbRetry(() => syncUrPlugBrandCopyIfNeeded());
        await withDbRetry(() => syncCatalogueModelsIfNeeded());
        await withDbRetry(() => ensureEditorialSeeded());
        await withDbRetry(() => sanitizeExistingEditorialBrandCopy());
        if (!isProductionEnvironment() && isDemoModeAllowed()) {
          await withDbRetry(() => syncAdminControlCentreDemoExtras());
          await withDbRetry(() => syncCategoryVariationsCatalogIfNeeded());
        }
        return;
      }
      if (isProductionEnvironment() || !isDemoModeAllowed()) {
        await withDbRetry(() => seedProductionBaselineOnly());
        return;
      }
      await withDbRetry(() => seedDatabaseFromInitialMarketplace());
    } catch (err) {
      seedPromise = null;
      console.error('Database seed check failed:', err);
      throw new Error('Failed to initialize marketplace database', { cause: err });
    }
  })();
  return seedPromise;
}

export async function resetDatabaseToSeed(): Promise<void> {
  if (isProductionEnvironment() || !isDemoModeAllowed()) {
    throw new Error('Demo database reset is strictly disabled in production.');
  }
  await ensureAdminControlCentreSchema();
  seedPromise = null;
  await seedDatabaseFromInitialMarketplace({ forceReset: true });
}

async function seedProductionBaselineOnly(): Promise<void> {
  const initial = createInitialMarketplaceState();
  for (let cIdx = 0; cIdx < initial.platformConfig.categories.length; cIdx++) {
    const cat = initial.platformConfig.categories[cIdx];
    await db
      .insert(categories)
      .values({
        id: `cat-${cat.id}`,
        slug: cat.id,
        label: cat.label,
        description: cat.description || `${cat.label} category`,
        brandNewEnabled: Boolean(initial.platformConfig.brandNewEnabled && cat.enabled),
        displayOrder: cat.sortOrder ?? cIdx,
        isActive: Boolean(cat.enabled),
      })
      .onConflictDoNothing();
  }
  for (const acct of [
    {
      id: 'platform-fee-acct',
      accountCode: 'UR-PLATFORM-FEE-NGN',
      accountType: 'platform_service_fee',
      ownerType: 'platform',
      ownerId: 'usedright',
      currency: 'NGN',
    },
    {
      id: 'platform-delivery-subsidy-acct',
      accountCode: 'UR-PLATFORM-DELIVERY-SUBSIDY-NGN',
      accountType: 'platform_delivery_subsidy',
      ownerType: 'platform',
      ownerId: 'usedright',
      currency: 'NGN',
    },
  ]) {
    await db.insert(ledgerAccounts).values(acct).onConflictDoNothing();
  }
  await db
    .insert(platformSettings)
    .values({ key: 'fee_config', value: (initial.feeConfig || {}) as unknown as Record<string, unknown>, updatedBy: 'system' })
    .onConflictDoNothing();
  await db
    .insert(platformSettings)
    .values({
      key: 'nin_threshold_config',
      value: (initial.ninThresholdConfig || { thresholdNaira: 1_000_000, enabled: true }) as unknown as Record<string, unknown>,
      updatedBy: 'system',
    })
    .onConflictDoNothing();
  await syncCatalogueModelsIfNeeded();
  await ensureEditorialSeeded();
  await sanitizeExistingEditorialBrandCopy();
}

async function seedDatabaseFromInitialMarketplace(options?: { forceReset?: boolean }): Promise<void> {
  if (isProductionEnvironment() || !isDemoModeAllowed()) {
    await seedProductionBaselineOnly();
    return;
  }
  const initial = createInitialMarketplaceState();
  const appEnv = resolveAppEnvironment();
  const adminPasscode = process.env.USEDRIGHT_ADMIN_PASSCODE || DEFAULT_DEMO_ADMIN_PASSCODE;
  const staffDemoPass = process.env.USEDRIGHT_STAFF_DEMO_PASSCODE || DEFAULT_DEMO_STAFF_PASSCODE;
  const userDemoPass = 'Demo123!';

  if (options?.forceReset) {
    // Clear mutable transactional/catalog tables in FK-safe order; never delete immutable_audit_logs
    await db.delete(ledgerEntries);
    await db.delete(deliverySubsidies);
    await db.delete(listingPriceHistory);
    await db.delete(messages);
    await db.delete(conversations);
    await db.delete(disputes);
    await db.delete(warrantyClaims);
    await db.delete(moderationFlags);
    await db.delete(notifications);
    await db.delete(wishlists);
    await db.delete(paymentHolds);
    await db.delete(paymentWebhookEvents);
    await db.delete(orders);
    await db.delete(parentOrders);
    await db.delete(listings);
    await db.delete(vendorVerificationAccessLogs);
    await db.delete(vendorSocialVerifications);
    await db.delete(vendorVerificationEvents);
    await db.delete(vendors);
    await db.delete(categories);
    await db.delete(evidenceRules);
    await db.delete(disputeCategories);
    await db.delete(ledgerAccounts);
    await db.delete(backgroundJobs);
    await db.delete(makerCheckerApprovals);
    await db.delete(platformSettings);
  }

  // 1. Seed Users & Staff RBAC hierarchy
  const seededUsers = [
    {
      uid: 'admin-owner-1',
      email: PLATFORM_OWNER_EMAIL,
      name: 'Ayodele Olayinka (Platform Owner)',
      phone: '+234 803 892 4192',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(adminPasscode),
      mfaEnabled: true,
    },
    {
      uid: 'admin-super-1',
      email: 'admin@usedright.demo',
      name: 'Adaobi Nwosu (Super Admin)',
      phone: '+234 809 412 8800',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(adminPasscode),
      mfaEnabled: true,
    },
    {
      uid: 'staff-vendor-1',
      email: 'staff-vendor@usedright.demo',
      name: 'Kemi Adeyemi (Vendor & Catalogue)',
      phone: '+234 803 111 2201',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-orders-1',
      email: 'staff-orders@usedright.demo',
      name: 'Ibrahim Musa (Orders & Operations)',
      phone: '+234 803 111 2202',
      state: 'Abuja (FCT)',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-finance-maker',
      email: 'staff-finance@usedright.demo',
      name: 'Tunde Balogun (Finance Analyst - Maker)',
      phone: '+234 803 111 2203',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-finance-checker',
      email: 'staff-finance-checker@usedright.demo',
      name: 'Chidinma Okafor (Finance Lead - Checker)',
      phone: '+234 803 111 2204',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-support-1',
      email: 'staff-support@usedright.demo',
      name: 'Ngozi Eze (Customer Service & Disputes)',
      phone: '+234 803 111 2205',
      state: 'Rivers State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-tech-1',
      email: 'staff-tech@usedright.demo',
      name: 'Damilola Sanni (Technical & Platform)',
      phone: '+234 803 111 2206',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-risk-1',
      email: 'staff-risk@usedright.demo',
      name: 'Femi Adewale (Risk & Fraud)',
      phone: '+234 803 111 2207',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-auditor-1',
      email: 'staff-auditor@usedright.demo',
      name: 'Halima Yusuf (Read-only Auditor)',
      phone: '+234 803 111 2208',
      state: 'Abuja (FCT)',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'buyer-user-1',
      email: 'customer@usedright.demo',
      name: 'Ayodele Olayinka',
      phone: '+234 803 892 4192',
      state: 'Lagos State',
      role: 'buyer',
      passwordHash: hashPasswordScrypt(userDemoPass),
      mfaEnabled: false,
      emailVerified: true,
      phoneVerified: true,
    },
    {
      uid: 'vendor-prime-uid',
      email: 'vendor@usedright.demo',
      name: 'Prime Mobile Store',
      phone: '+234 802 554 1190',
      state: 'Lagos State',
      role: 'seller_approved',
      passwordHash: hashPasswordScrypt(userDemoPass),
      mfaEnabled: false,
      emailVerified: true,
    },
    {
      uid: 'vendor-pending-uid',
      email: 'pending@usedright.demo',
      name: 'Nordic Tech Ltd',
      phone: '+234 805 229 8810',
      state: 'Abuja (FCT)',
      role: 'seller_pending',
      passwordHash: hashPasswordScrypt(userDemoPass),
      mfaEnabled: false,
      emailVerified: true,
    },
  ];

  for (const u of seededUsers) {
    const isDemoUser = u.email !== PLATFORM_OWNER_EMAIL && isDemoAccountEmail(u.email);
    await db
      .insert(users)
      .values({
        ...u,
        isDemo: isDemoUser,
        environment: appEnv,
        emailVerified: true,
        phoneVerified: Boolean((u as { phoneVerified?: boolean }).phoneVerified),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: u.email,
          name: u.name,
          role: u.role,
          isDemo: isDemoUser,
          environment: appEnv,
          emailVerified: true,
          ...((u as { phoneVerified?: boolean }).phoneVerified ? { phoneVerified: true } : {}),
          updatedAt: new Date(),
        },
      });
  }

  const staffSeeds: Array<typeof staffProfiles.$inferInsert> = [
    {
      userUid: 'admin-owner-1',
      email: PLATFORM_OWNER_EMAIL,
      fullName: 'Ayodele Olayinka (Platform Owner)',
      hierarchyRole: 'platform_owner',
      rolePreset: 'super_admin',
      departments: [...ALL_DEPARTMENTS],
      permissions: createFullPermissionsMap(),
      isActive: true,
      mfaRequired: false,
      createdBy: 'system',
    },
    {
      userUid: 'admin-super-1',
      email: 'admin@usedright.demo',
      fullName: 'Adaobi Nwosu (Super Admin)',
      hierarchyRole: 'super_admin',
      rolePreset: 'super_admin',
      departments: [...ALL_DEPARTMENTS],
      permissions: createFullPermissionsMap(),
      isActive: true,
      mfaRequired: true,
      createdBy: 'platform_owner',
    },
    {
      userUid: 'staff-vendor-1',
      email: 'staff-vendor@usedright.demo',
      fullName: 'Kemi Adeyemi (Vendor Verification)',
      hierarchyRole: 'department_staff',
      rolePreset: 'vendor_verification',
      departments: ['vendor_marketplace'],
      permissions: {
        vendor_marketplace: { view: true, manage: true, approve: true, viewSensitive: true },
      },
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-orders-1',
      email: 'staff-orders@usedright.demo',
      fullName: 'Ibrahim Musa (Operations)',
      hierarchyRole: 'department_staff',
      rolePreset: 'operations',
      departments: ['orders_operations', 'vendor_marketplace'],
      permissions: ADMIN_ROLE_PRESETS.operations.permissions as any,
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-finance-maker',
      email: 'staff-finance@usedright.demo',
      fullName: 'Tunde Balogun (Finance Analyst - Maker)',
      hierarchyRole: 'department_staff',
      rolePreset: 'finance',
      departments: ['finance_payments'],
      permissions: {
        finance_payments: { view: true, manage: true, approve: false, viewSensitive: false },
      },
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-finance-checker',
      email: 'staff-finance-checker@usedright.demo',
      fullName: 'Chidinma Okafor (Finance Lead - Checker)',
      hierarchyRole: 'department_staff',
      rolePreset: 'finance',
      departments: ['finance_payments'],
      permissions: {
        finance_payments: { view: true, manage: true, approve: true, viewSensitive: true },
      },
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-support-1',
      email: 'staff-support@usedright.demo',
      fullName: 'Ngozi Eze (Customer Support)',
      hierarchyRole: 'department_staff',
      rolePreset: 'customer_support',
      departments: ['support_disputes', 'orders_operations'],
      permissions: ADMIN_ROLE_PRESETS.customer_support.permissions as any,
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-tech-1',
      email: 'staff-tech@usedright.demo',
      fullName: 'Damilola Sanni (Technical & Platform)',
      hierarchyRole: 'department_staff',
      rolePreset: 'super_admin',
      departments: ['technical_platform'],
      permissions: {
        technical_platform: { view: true, manage: true, approve: true, viewSensitive: true },
      },
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-risk-1',
      email: 'staff-risk@usedright.demo',
      fullName: 'Femi Adewale (Risk and Fraud)',
      hierarchyRole: 'department_staff',
      rolePreset: 'risk_fraud',
      departments: [...ADMIN_ROLE_PRESETS.risk_fraud.departments],
      permissions: ADMIN_ROLE_PRESETS.risk_fraud.permissions as any,
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
    {
      userUid: 'staff-auditor-1',
      email: 'staff-auditor@usedright.demo',
      fullName: 'Halima Yusuf (Read-only Auditor)',
      hierarchyRole: 'department_staff',
      rolePreset: 'read_only_auditor',
      departments: [...ADMIN_ROLE_PRESETS.read_only_auditor.departments],
      permissions: ADMIN_ROLE_PRESETS.read_only_auditor.permissions as any,
      isActive: true,
      mfaRequired: true,
      createdBy: 'admin-owner-1',
    },
  ];

  for (const sp of staffSeeds) {
    await db
      .insert(staffProfiles)
      .values(sp)
      .onConflictDoUpdate({
        target: staffProfiles.userUid,
        set: {
          fullName: sp.fullName,
          hierarchyRole: sp.hierarchyRole,
          rolePreset: sp.rolePreset,
          departments: sp.departments,
          permissions: sp.permissions,
          isActive: sp.isActive,
          updatedAt: new Date(),
        },
      });
  }

  // 2. Seed Vendors with realistic CAC + KYC + payout bank fields
  for (let i = 0; i < initial.vendors.length; i++) {
    const v: VendorStorefront = initial.vendors[i];
    const payoutBank = v.payoutBankAccount || {
      bankName: i % 2 === 0 ? 'Guaranty Trust Bank (GTB)' : 'Zenith Bank Plc',
      accountNumber: `012345890${i}`,
      accountName: v.legalName || v.name,
      verified: v.verificationStatus === 'Approved',
      updatedAt: new Date().toISOString(),
    };
    const cacNumber = v.cacNumber || `RC-882910${i}`;
    const kycDocs = {
      idType: 'CAC Certificate + Director NIN',
      idNumber: `4492019283${i}`,
      cacNumber,
      files: ['cac-certificate.pdf', 'director-nin-front.jpg', 'shop-proof-photo.jpg'],
      submittedAt: v.agreementAcceptedAt || '2026-02-10T10:00:00.000Z',
    };
    const ownerUid =
      v.id === 'vendor-1' || v.id === 'vendor-prime'
        ? 'vendor-prime-uid'
        : v.verificationStatus === 'Under Review'
        ? 'vendor-pending-uid'
        : `vendor-owner-${v.id}`;
    const cacStatus =
      v.verificationStatus === 'Approved'
        ? 'approved'
        : v.verificationStatus === 'Rejected'
        ? 'rejected'
        : v.verificationStatus === 'Needs Info'
        ? 'needs_info'
        : 'under_review';
    const isApproved = v.verificationStatus === 'Approved';

    await db
      .insert(vendors)
      .values({
        id: v.id,
        vendorNumber: v.vendorNumber || v.id,
        ownerUid,
        name: v.name,
        state: v.state || 'Lagos State',
        verificationStatus: v.verificationStatus,
        identityStatus: v.identityVerificationStatus || v.verificationStatus,
        socialVerificationStatus: v.socialVerificationStatus || 'Under Review',
        businessType: 'registered_business',
        cacNumber,
        cacStatus,
        cacVerifiedAt: isApproved ? new Date() : null,
        repNinStatus: isApproved ? 'verified' : 'pending',
        repLivenessStatus: isApproved ? 'passed' : 'not_started',
        repFaceMatchStatus: 'not_performed',
        bankVerificationStatus: payoutBank.verified ? 'verified' : 'unverified',
        kycDocuments: kycDocs as unknown as Record<string, unknown>,
        payoutBank: payoutBank as unknown as Record<string, unknown>,
        originVerified: Boolean(v.verificationBadge),
        suspended: Boolean(v.isSuspended),
        returnPolicy30DayAccepted: true,
        returnPolicyConfirmedAt: new Date(),
        additionalWarrantyMonths: 3,
        warrantyCoverage: 'Hardware motherboard, display touch response, charging circuit, and battery stability.',
        warrantyExclusions: 'Liquid ingress, cracked screen impact after delivery, and unauthorised third-party board work.',
        warrantyClaimProcess: 'Submit claim from your UrPlug Order screen with photos or video; vendor responds within 48 hours.',
        isDemo: true,
        environment: appEnv,
        payload: {
          ...v,
          businessType: 'registered_business',
          cacNumber,
          cacStatus,
          repNinStatus: isApproved ? 'verified' : 'pending',
          repLivenessStatus: isApproved ? 'passed' : 'not_started',
          repFaceMatchStatus: 'not_performed',
          bankVerificationStatus: payoutBank.verified ? 'verified' : 'unverified',
          payoutBankAccount: payoutBank,
          returnPolicy30DayAccepted: true,
          additionalWarrantyMonths: 3,
        } as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();

    for (let sIdx = 0; sIdx < (v.socialLinks || []).length; sIdx++) {
      const link = v.socialLinks![sIdx];
      const rawUrl = String(link.handleOrUrl || link.normalizedUrl || '').trim();
      if (!rawUrl) continue;
      const normalizedUrl = (link.normalizedUrl || rawUrl).toLowerCase().replace(/\/+$/, '');
      await db
        .insert(vendorSocialVerifications)
        .values({
          id: `vsv-${v.id}-${sIdx}`,
          vendorId: v.id,
          platform: String(link.platform || 'Website'),
          handleOrUrl: rawUrl,
          normalizedUrl,
          verified: Boolean(link.verified ?? v.socialVerificationStatus === 'Approved'),
          verifiedByUid: v.socialVerificationStatus === 'Approved' ? 'staff-vendor-1' : null,
          verifiedAt: v.socialVerificationStatus === 'Approved' ? new Date() : null,
          notes: 'Seeded private vendor social verification record',
        })
        .onConflictDoNothing();
    }
  }

  // 2b. Seed Normalized Categories & Ledger Accounts & Dispute Categories
  for (let cIdx = 0; cIdx < initial.platformConfig.categories.length; cIdx++) {
    const cat = initial.platformConfig.categories[cIdx];
    await db
      .insert(categories)
      .values({
        id: `cat-${cat.id}`,
        slug: cat.id,
        label: cat.label,
        description: cat.description || `${cat.label} category`,
        brandNewEnabled: Boolean(initial.platformConfig.brandNewEnabled && cat.enabled),
        displayOrder: cat.sortOrder ?? cIdx,
        isActive: Boolean(cat.enabled),
      })
      .onConflictDoNothing();
  }

  for (let dIdx = 0; dIdx < APPROVED_DISPUTE_REASONS.length; dIdx++) {
    const reason = APPROVED_DISPUTE_REASONS[dIdx];
    const slug = reason.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const catId = `dcat-${slug}`;
    await db
      .insert(disputeCategories)
      .values({
        id: catId,
        slug,
        label: reason,
        description: `Standard UrPlug post-delivery assessment dispute category: ${reason}.`,
        slaHours: 48,
        isActive: true,
      })
      .onConflictDoNothing();

    await db
      .insert(evidenceRules)
      .values({
        id: `evr-${slug}-1`,
        disputeCategoryId: catId,
        label: 'Clear device photos or unboxing/fault video during 24h assessment window',
        requiredForResolution: true,
        acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'],
        maxSizeMb: 25,
      })
      .onConflictDoNothing();
  }

  const seedLedgerAccts = [
    {
      id: 'platform-fee-acct',
      accountCode: 'UR-PLATFORM-FEE-NGN',
      accountType: 'platform_service_fee',
      ownerType: 'platform',
      ownerId: 'usedright',
      currency: 'NGN',
    },
    {
      id: 'platform-delivery-subsidy-acct',
      accountCode: 'UR-PLATFORM-DELIVERY-SUBSIDY-NGN',
      accountType: 'platform_delivery_subsidy',
      ownerType: 'platform',
      ownerId: 'usedright',
      currency: 'NGN',
    },
  ];
  for (const acct of seedLedgerAccts) {
    await db.insert(ledgerAccounts).values(acct).onConflictDoNothing();
  }

  // 3. Seed Listings
  for (const item of initial.listings) {
    const stock = item.stockQuantity ?? item.totalStock ?? 1;
    const subcategory = item.subcategory || inferListingSubcategory(item);
    await db
      .insert(listings)
      .values({
        id: item.id,
        vendorId: item.sellerId,
        title: item.title,
        category: item.category,
        subcategory,
        brand: item.brand,
        priceNaira: Math.round(item.price),
        stockQuantity: stock,
        isSingleUnit: stock <= 1,
        isCustomised: Boolean(item.isCustomised),
        compatibilityProfile: (item.compatibilityProfile || {}) as Record<string, unknown>,
        customisationSpec: (item.customisationSpec || {}) as Record<string, unknown>,
        cosmeticGrade: item.cosmeticGrade,
        verifiedVendor: Boolean(item.sellerVerified),
        originVerified: Boolean(item.originEvidenceReviewed || item.foreignUsedStatus === 'Verified Foreign-Used'),
        disclosedFaults: item.disclosedFaults || [],
        conditionReport: (item.conditionReport || {}) as unknown as Record<string, unknown>,
        isDemo: true,
        environment: appEnv,
        payload: { ...item, subcategory } as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  // 3b. Seed serialized device_units for flagship & inventory-tracked listings
  const { syncDeviceUnitsForListing } = await import('../server/repository.ts');
  for (const flagshipId of ['dev-phone-ip15-promax', 'dev-phone-ip15-pro', 'dev-phone-ip13-demo']) {
    const flagshipItem = initial.listings.find((l) => l.id === flagshipId);
    if (flagshipItem) {
      await syncDeviceUnitsForListing(flagshipItem).catch(() => {});
    }
  }

  // 4. Seed Parent Orders & Orders
  for (const p of initial.parentOrders || []) {
    await db
      .insert(parentOrders)
      .values({
        id: p.id,
        parentOrderNumber: p.parentOrderNumber,
        buyerUid: p.buyerId,
        idempotencyKey: p.idempotencyKey || `seed-${p.id}`,
        subtotalAmount: Math.round(p.subtotalAmount),
        customerFeeRate: String(p.customerFeeRate ?? 0.003),
        customerServiceFee: Math.round(p.customer_platform_service_fee ?? 0),
        actualDeliveryCost: Math.round(p.actualDeliveryCostTotal ?? p.deliveryFeeTotal ?? 0),
        customerDeliveryCharge: Math.round(p.deliveryFeeTotal ?? 0),
        deliverySubsidy: Math.round(p.deliverySubsidyTotal ?? 0),
        subsidyPayer: p.subsidyPayer || ((p.deliverySubsidyTotal ?? 0) > 0 ? 'platform' : 'none'),
        deliveryProvider: p.deliveryProvider || 'vendor_managed',
        deliveryQuote: Math.round(p.actualDeliveryCostTotal ?? p.deliveryFeeTotal ?? 0),
        deliveryPaymentStatus: (p.deliverySubsidyTotal ?? 0) > 0 ? 'subsidized' : 'paid',
        totalAmount: Math.round(p.totalPaid),
        deliveryMethod: p.deliveryMethod,
        isGift: Boolean(p.isGift),
        isDemo: true,
        environment: appEnv,
        payload: p as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  for (const o of initial.orders) {
    const pinHash = o.deliveryVerificationCode
      ? hashDeliveryPinHmac(o.id, o.deliveryVerificationCode)
      : o.deliveryVerificationCodeHash || null;
    const sanitizedOrderPayload: Order = {
      ...o,
      deliveryVerificationCodeHash: pinHash || undefined,
    };
    await db
      .insert(orders)
      .values({
        id: o.id,
        orderNumber: o.orderNumber,
        parentOrderId: o.parentOrderId || null,
        vendorId: o.vendorId || o.listing.sellerId,
        buyerUid: o.buyerId,
        listingId: o.listing.id,
        fulfillmentStatus: o.fulfillmentStatus,
        paymentStatus: o.paymentStatus,
        totalAmount: Math.round(o.totalAmount),
        itemPrice: Math.round(o.itemPrice),
        customerFee: Math.round(o.customer_platform_service_fee ?? o.buyerServiceCharge ?? 0),
        vendorFee: Math.round(o.vendor_platform_service_fee ?? 0),
        deliveryFee: Math.round(o.deliveryFee ?? 0),
        actualDeliveryCost: Math.round(o.actualDeliveryCost ?? o.deliveryFee ?? 0),
        customerDeliveryCharge: Math.round(o.customerDeliveryCharge ?? o.deliveryFee ?? 0),
        deliverySubsidy: Math.round(o.deliverySubsidy ?? 0),
        subsidyPayer: o.subsidyPayer || ((o.deliverySubsidy ?? 0) > 0 ? 'platform' : 'none'),
        deliveryProvider: o.deliveryProvider || 'vendor_managed',
        deliveryQuote: Math.round(o.deliveryQuote ?? o.actualDeliveryCost ?? o.deliveryFee ?? 0),
        deliveryPaymentStatus: o.deliveryPaymentStatus || ((o.deliverySubsidy ?? 0) > 0 ? 'subsidized' : 'paid'),
        deliveryPinHash: pinHash,
        deliveryCodeUsedAt: o.deliveryCodeUsedAt ? new Date(o.deliveryCodeUsedAt) : null,
        inspectionWindowHours: o.inspectionWindowHours ?? 24,
        inspectionStartedAt: o.deliveredAt ? new Date(o.deliveredAt) : null,
        inspectionExpiresAt: o.inspectionExpiresAt ? new Date(o.inspectionExpiresAt) : null,
        disputePaused: Boolean(o.disputePaused),
        isDemo: true,
        environment: appEnv,
        payload: sanitizedOrderPayload as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  // 5. Seed Payment Holds, Conversations, Messages, Disputes, Claims, Moderation
  for (const h of initial.paymentHolds) {
    await db
      .insert(paymentHolds)
      .values({
        id: h.id,
        orderId: h.orderId,
        orderNumber: h.orderNumber,
        vendorId: h.vendorId,
        grossAmount: Math.round(h.grossAmount),
        netVendorPayout: Math.round(h.netVendorPayout),
        vendorFee: Math.round(h.platformFeeVendor ?? h.vendor_platform_service_fee ?? 0),
        status: h.status,
        disputePaused: Boolean(h.isDisputed),
        inspectionExpiresAt: h.inspectionExpiresAt ? new Date(h.inspectionExpiresAt) : null,
        isDemo: true,
        environment: appEnv,
        payload: h as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  for (const conv of initial.conversations) {
    await db
      .insert(conversations)
      .values({
        id: conv.id,
        vendorId: conv.vendorId,
        buyerUid: conv.buyerId,
        orderId: conv.orderId || null,
        orderNumber: conv.orderNumber || null,
        stage: conv.stage || 'pre_purchase',
        payload: { ...conv, messages: [] } as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();

    for (const msg of conv.messages) {
      await db
        .insert(messages)
        .values({
          id: msg.id,
          conversationId: conv.id,
          senderRole: msg.sender,
          senderUid: msg.sender === 'buyer' ? conv.buyerId : msg.sender === 'vendor' ? conv.vendorId : 'system',
          text: msg.text,
          isSystemMilestone: Boolean(msg.isOfficialUpdate || msg.sender === 'system'),
          riskLevel: msg.moderationRisk || null,
          payload: msg as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing();
    }
  }

  for (const d of initial.disputes) {
    await db
      .insert(disputes)
      .values({
        id: d.id,
        disputeNumber: d.disputeNumber,
        orderId: d.orderId,
        conversationId: d.conversationId,
        buyerUid: d.buyerId,
        vendorId: d.vendorId,
        reason: d.reason,
        status: d.status,
        recommendedResolution: d.requestedResolution,
        isDemo: true,
        environment: appEnv,
        payload: d as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  for (const wc of initial.warrantyClaims || []) {
    await db
      .insert(warrantyClaims)
      .values({
        id: wc.id,
        claimNumber: wc.claimNumber,
        orderId: wc.orderId,
        buyerUid: wc.buyerId,
        vendorId: wc.vendorId,
        status: wc.status,
        payload: wc as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  for (const mf of initial.moderationFlags || []) {
    await db
      .insert(moderationFlags)
      .values({
        id: mf.id,
        userUid: mf.userId,
        userRole: mf.userRole,
        riskLevel: mf.riskLevel,
        status: mf.status,
        payload: mf as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }

  // 6. Seed Platform Settings buckets
  const settingsBuckets: Array<{ key: string; value: Record<string, unknown> }> = [
    { key: 'platform_config', value: initial.platformConfig as unknown as Record<string, unknown> },
    { key: 'fee_config', value: (initial.feeConfig || {}) as unknown as Record<string, unknown> },
    { key: 'nin_threshold_config', value: (initial.ninThresholdConfig || { thresholdNaira: 1_000_000, enabled: true }) as unknown as Record<string, unknown> },
    { key: 'fee_audit_log', value: { items: initial.feeAuditLog || [] } },
    { key: 'delivery_config', value: (initial.deliveryConfig || {}) as unknown as Record<string, unknown> },
    { key: 'warranty_config', value: (initial.warrantyConfig || {}) as unknown as Record<string, unknown> },
    { key: 'policies', value: { items: initial.policies || [] } },
    { key: 'vendor_acceptances', value: { items: initial.vendorAcceptances || [] } },
    { key: 'evidence_batches', value: { items: initial.evidenceBatches || [] } },
    { key: 'pending_seller_state', value: initial.pendingSellerState as unknown as Record<string, unknown> },
    { key: 'notifications', value: { items: initial.notifications || [] } },
    { key: 'reports', value: { items: initial.reports || [] } },
    { key: 'blocks', value: { items: initial.blocks || [] } },
    { key: 'recipient_complaints', value: { items: initial.recipientComplaints || [] } },
    { key: 'followed_vendor_ids', value: { items: initial.followedVendorIds || [] } },
    { key: 'restricted_messaging_uids', value: { items: initial.restrictedMessagingUserIds || [] } },
    { key: 'next_vendor_seq', value: { value: initial.nextVendorSeq ?? 1005 } },
    { key: 'maker_checker_thresholds', value: DEFAULT_MAKER_CHECKER_THRESHOLDS as unknown as Record<string, unknown> },
    {
      key: 'system_alerts',
      value: {
        items: [
          {
            id: 'alert-bachs-1',
            severity: 'info',
            source: 'payment_webhook',
            title: 'Payment gateway reconciliation healthy',
            detail: 'Bachs X-Bachs-Signature-V2 webhook verification active; isolated demo mode active when key is unset.',
            createdAt: new Date().toISOString(),
            resolved: true,
          },
        ],
      },
    },
  ];

  for (const s of settingsBuckets) {
    await db
      .insert(platformSettings)
      .values({ key: s.key, value: s.value, updatedBy: 'system' })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: s.value, updatedAt: new Date() },
      });
  }

  // 7. Seed 2 Pending Maker-Checker Approval Items so Command Centre is immediately rich
  const firstHold = initial.paymentHolds.find((h) => h.status !== 'Settled' && h.status !== 'Refunded') || initial.paymentHolds[0];
  const seedApprovals = [
    ...(firstHold
      ? [
          {
            id: 'mc-seed-settlement-1',
            actionType: 'settlement_release',
            department: 'finance_payments',
            targetType: 'payment_hold',
            targetId: firstHold.id,
            makerUid: 'staff-finance-maker',
            makerName: 'Tunde Balogun (Finance Analyst - Maker)',
            makerRole: 'department_staff',
            status: 'pending',
            amountNaira: Math.round(firstHold.netVendorPayout),
            beforeState: {
              holdId: firstHold.id,
              orderNumber: firstHold.orderNumber,
              status: firstHold.status,
              netVendorPayout: firstHold.netVendorPayout,
            },
            afterState: {
              holdId: firstHold.id,
              orderNumber: firstHold.orderNumber,
              status: 'Settled',
              netVendorPayout: firstHold.netVendorPayout,
              settledVia: 'Platform / Bachs Settlement Ledger',
            },
            reason: `Submitted payout clearance for ${firstHold.orderNumber} (${firstHold.vendorName}) following inspection check.`,
            supportingData: {
              vendorId: firstHold.vendorId,
              vendorName: firstHold.vendorName,
              orderId: firstHold.orderId,
              orderNumber: firstHold.orderNumber,
            },
          },
        ]
      : []),
    {
      id: 'mc-seed-fee-2',
      actionType: 'fee_config_change',
      department: 'finance_payments',
      targetType: 'platform_fee_config',
      targetId: 'fee_config',
      makerUid: 'staff-finance-maker',
      makerName: 'Tunde Balogun (Finance Analyst - Maker)',
      makerRole: 'department_staff',
      status: 'pending',
      amountNaira: 0,
      beforeState: {
        customerFeeRate: 0.003,
        vendorFeeRate: 0.005,
        customerFeeMinNaira: 500,
        customerFeeCapNaira: 1200,
        vendorFeeMinNaira: 500,
        vendorFeeCapNaira: 1800,
        promotionalLabel: 'Standard Marketplace Rates',
      },
      afterState: {
        customerFeeRate: 0.0025,
        vendorFeeRate: 0.004,
        customerFeeMinNaira: 500,
        customerFeeCapNaira: 1200,
        vendorFeeMinNaira: 500,
        vendorFeeCapNaira: 1800,
        promotionalLabel: 'Verified Partner Promo (0.25% Buyer / 0.4% Vendor)',
      },
      reason: 'Proposed launch promo reduction within 0.3% buyer (min ₦500, max ₦1,200) / 0.5% vendor (min ₦500, max ₦1,800) governance bounds.',
      supportingData: {
        maxCustomerFeeRate: 0.003,
        maxVendorFeeRate: 0.005,
        customerFeeMinNaira: 500,
        customerFeeCapNaira: 1200,
        vendorFeeMinNaira: 500,
        vendorFeeCapNaira: 1800,
      },
    },
  ];

  for (const mc of seedApprovals) {
    await db.insert(makerCheckerApprovals).values(mc).onConflictDoNothing();
  }

  // 8. Append initial immutable audit log entry
  const existingLogs = await db.select({ total: count() }).from(immutableAuditLogs);
  if ((existingLogs[0]?.total ?? 0) === 0) {
    await db.insert(immutableAuditLogs).values({
      actorId: 'system',
      actorRole: 'system',
      department: 'technical_platform',
      action: 'marketplace_database_seeded',
      targetType: 'platform_settings',
      targetId: 'initial_seed',
      beforeState: null,
      afterState: {
        listingsCount: initial.listings.length,
        vendorsCount: initial.vendors.length,
        ordersCount: initial.orders.length,
      } as Record<string, unknown>,
      reason: 'Initial idempotent marketplace seed executed cleanly.',
    });
  }

  // 9. Seed persistent scoped notifications & demo buyer wishlist watchlist
  await syncAppNotificationsToPg(
    (initial.notifications || []).map((n) => ({
      ...n,
      recipientUid:
        n.recipientUid ||
        (n.recipientRole === 'vendor'
          ? 'vendor-prime-uid'
          : n.recipientRole === 'admin'
          ? 'admin-broadcast'
          : 'buyer-user-1'),
    }))
  );

  const demoWatchedListing =
    initial.listings.find((l) => l.id === 'dev-phone-ip13-demo') || initial.listings[0];
  if (demoWatchedListing) {
    const demoStock = demoWatchedListing.stockQuantity ?? demoWatchedListing.totalStock ?? 1;
    await db
      .insert(wishlists)
      .values({
        id: 'wl-seed-buyer-ip13',
        userUid: 'buyer-user-1',
        listingId: demoWatchedListing.id,
        savedPriceNaira: Math.round(demoWatchedListing.price),
        savedStockQuantity: demoStock,
        priceDropAlertEnabled: true,
        restockAlertEnabled: true,
        lastNotifiedPriceNaira: Math.round(demoWatchedListing.price),
        lastNotifiedStockState:
          demoStock <= 0 ? 'out_of_stock' : demoStock === 1 ? 'low_stock' : 'in_stock',
      })
      .onConflictDoNothing({
        target: [wishlists.userUid, wishlists.listingId],
      });
  }

  await syncAdminControlCentreDemoExtras();
  await syncCatalogueModelsIfNeeded();
  await ensureEditorialSeeded();
  await sanitizeExistingEditorialBrandCopy();
  await db
    .insert(platformSettings)
    .values({
      key: 'seed_category_variations_v4',
      value: { syncedAt: new Date().toISOString() },
    })
    .onConflictDoNothing();
}

async function syncCategoryVariationsCatalogIfNeeded(): Promise<void> {
  const marker = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'seed_category_variations_v4'))
    .limit(1);
  if (marker.length > 0) return;

  const initial = createInitialMarketplaceState();
  const appEnv = resolveAppEnvironment();

  // Ensure demo buyer starts with phoneVerified = true when phone matches default demo number
  await db
    .update(users)
    .set({ phoneVerified: true, emailVerified: true, updatedAt: new Date() })
    .where(eq(users.uid, 'buyer-user-1'));

  const targetIds = [
    'dev-phone-ip13-demo',
    'dev-laptop-1',
    'dev-tab-1',
    'dev-gadget-1',
    'dev-audio-airpods-pro2',
    'ur-bundle-ip15pm-ultra-airpods',
  ];

  for (const id of targetIds) {
    const seedListing = initial.listings.find((l) => l.id === id);
    if (!seedListing) continue;
    const rows = await db
      .select({ id: listings.id, payload: listings.payload })
      .from(listings)
      .where(eq(listings.id, id))
      .limit(1);
    const current = rows[0];
    if (!current) continue;

    const currentPayload = (current.payload || {}) as Record<string, unknown>;
    const updatedPayload = {
      ...currentPayload,
      colorImages: seedListing.colorImages ?? currentPayload.colorImages,
      caseSize: seedListing.caseSize ?? currentPayload.caseSize,
      connectivity: seedListing.connectivity ?? currentPayload.connectivity,
      edition: seedListing.edition ?? currentPayload.edition,
      variations: seedListing.variations ?? currentPayload.variations,
      bundleItems: seedListing.bundleItems ?? currentPayload.bundleItems,
      images: seedListing.images?.length ? seedListing.images : currentPayload.images,
    };

    const enabledVars = (seedListing.variations || []).filter((v) => !v.disabled);
    const inStockVars = enabledVars.filter((v) => v.isAvailable && v.stockQuantity > 0);
    const totalEnabledStock = enabledVars.reduce(
      (sum, v) => sum + (v.isAvailable ? Math.max(0, v.stockQuantity) : 0),
      0
    );
    const startingPrice =
      inStockVars.length > 0
        ? Math.min(...inStockVars.map((v) => v.price))
        : seedListing.price;

    await db
      .update(listings)
      .set({
        priceNaira: startingPrice,
        stockQuantity: totalEnabledStock > 0 ? totalEnabledStock : seedListing.stockQuantity ?? 1,
        payload: updatedPayload as any,
        updatedAt: new Date(),
      })
      .where(eq(listings.id, id));
  }

  // Upsert dedicated interactive Apple iPhone 16 (Pre-Owned Demo) listing with 45 variants
  const demoIp16 = initial.listings.find((l) => l.id === 'ur-demo-iphone-16');
  if (demoIp16) {
    const enabledVars = (demoIp16.variations || []).filter((v) => !v.disabled);
    const totalEnabledStock = enabledVars.reduce(
      (sum, v) => sum + (v.isAvailable ? Math.max(0, v.stockQuantity) : 0),
      0
    );
    await db
      .insert(listings)
      .values({
        id: demoIp16.id,
        vendorId: demoIp16.sellerId,
        title: demoIp16.title,
        category: demoIp16.category,
        subcategory: demoIp16.subcategory || null,
        brand: demoIp16.brand,
        priceNaira: demoIp16.price,
        stockQuantity: totalEnabledStock || demoIp16.stockQuantity || 40,
        isSingleUnit: false,
        isCustomised: false,
        cosmeticGrade: demoIp16.cosmeticGrade,
        verifiedVendor: demoIp16.sellerVerified,
        originVerified: Boolean(demoIp16.originEvidenceReviewed),
        disclosedFaults: demoIp16.disclosedFaults,
        conditionReport: (demoIp16.conditionReport || {}) as unknown as Record<string, unknown>,
        isDemo: true,
        environment: appEnv,
        payload: demoIp16 as unknown as Record<string, unknown>,
      })
      .onConflictDoUpdate({
        target: listings.id,
        set: {
          title: demoIp16.title,
          priceNaira: demoIp16.price,
          stockQuantity: totalEnabledStock || demoIp16.stockQuantity || 40,
          payload: demoIp16 as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
  }

  await db
    .insert(platformSettings)
    .values({
      key: 'seed_category_variations_v4',
      value: { syncedAt: new Date().toISOString() },
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: { value: { syncedAt: new Date().toISOString() }, updatedAt: new Date() },
    });
}

async function syncUrPlugBrandCopyIfNeeded(): Promise<void> {
  const keysToCheck = [
    'policies',
    'delivery_config',
    'warranty_config',
    'fee_config',
    'fee_audit_log',
    'notifications',
    'system_alerts',
  ];
  const rows = await db
    .select()
    .from(platformSettings)
    .where(inArray(platformSettings.key, keysToCheck));

  const staleRows = rows.filter((row) =>
    row.key === 'system_alerts'
      ? /usedright|paystack/i.test(JSON.stringify(row.value || {}))
      : /usedright/i.test(JSON.stringify(row.value || {}))
  );
  const feeRow = rows.find((row) => row.key === 'fee_config');
  const feeVal = (feeRow?.value || {}) as Record<string, unknown>;
  const needsDefaultVendorFeeMigration =
    Boolean(feeRow) &&
    (Number(feeVal.customerFeeRate ?? 0) > 0.003 + 1e-9 ||
      Number(feeVal.vendorFeeRate ?? 0) > 0.005 + 1e-9 ||
      Number(feeVal.maxCustomerFeeRate ?? 0) !== 0.003 ||
      Number(feeVal.maxVendorFeeRate ?? 0) !== 0.005 ||
      Number(feeVal.customerFeeMinNaira ?? 0) !== 500 ||
      Number(feeVal.customerFeeCapNaira ?? 0) !== 1200 ||
      Number(feeVal.vendorFeeMinNaira ?? 0) !== 500 ||
      Number(feeVal.vendorFeeCapNaira ?? 0) !== 1800 ||
      Number(feeVal.deliveryCapNaira ?? 0) !== 3500 ||
      feeVal.version !== '2026.4');

  const initial = createInitialMarketplaceState();

  await db
    .insert(platformSettings)
    .values({
      key: 'nin_threshold_config',
      value: (initial.ninThresholdConfig || {
        thresholdNaira: 1_000_000,
        enabled: true,
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      }) as unknown as Record<string, unknown>,
      updatedBy: 'system',
    })
    .onConflictDoNothing();

  // Align Prime Mobile Store (vendor-1) baseline additional warranty from legacy 6 months to 3 months
  const vendor1Rows = await db.select().from(vendors).where(eq(vendors.id, 'vendor-1')).limit(1);
  if (vendor1Rows[0] && vendor1Rows[0].additionalWarrantyMonths === 6) {
    const nextVendorPayload = {
      ...((vendor1Rows[0].payload as Record<string, unknown>) || {}),
      additionalWarrantyMonths: 3,
    };
    await db
      .update(vendors)
      .set({
        additionalWarrantyMonths: 3,
        payload: nextVendorPayload,
        updatedAt: new Date(),
      })
      .where(eq(vendors.id, 'vendor-1'));
  }

  if (staleRows.length === 0 && !needsDefaultVendorFeeMigration) return;

  const replaceBrand = (val: unknown): unknown => {
    if (typeof val === 'string') {
      return val
        .replace(/\bYourPlug\s*Tech\s*Ltd\.?/gi, 'UrPlug Tech Ltd.')
        .replace(/@yourplugapp/gi, '@urplugapp')
        .replace(/\bYourPlugApp\b/gi, 'UrPlug')
        .replace(/\bYourPlug\b/gi, 'UrPlug')
        .replace(/\bUsedRight\b/gi, 'UrPlug');
    }
    if (Array.isArray(val)) return val.map(replaceBrand);
    if (val && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        out[k] = replaceBrand(v);
      }
      return out;
    }
    return val;
  };

  for (const row of staleRows) {
    let nextValue: Record<string, unknown> | null = null;
    if (row.key === 'policies') {
      nextValue = { items: initial.policies || [] };
    } else if (row.key === 'system_alerts') {
      nextValue = {
        items: [
          {
            id: 'alert-bachs-1',
            severity: 'info',
            source: 'payment_webhook',
            title: 'Payment gateway reconciliation healthy',
            detail:
              'Bachs X-Bachs-Signature-V2 webhook verification active; isolated demo mode active when key is unset.',
            createdAt: new Date().toISOString(),
            resolved: true,
          },
        ],
      };
    } else {
      nextValue = replaceBrand(row.value) as Record<string, unknown>;
    }
    if (nextValue) {
      await db
        .update(platformSettings)
        .set({ value: nextValue, updatedAt: new Date() })
        .where(eq(platformSettings.key, row.key));
    }
  }

  if (needsDefaultVendorFeeMigration) {
    const cleaned = replaceBrand(feeVal) as Record<string, unknown>;
    const rawVendorRate = Number(cleaned.vendorFeeRate ?? 0.005);
    const migratedVendorRate =
      rawVendorRate === 0.007 && (feeVal.version === '2026.3' || feeVal.version === '2026.2')
        ? 0.005
        : Math.min(Math.max(0, rawVendorRate), 0.005);
    const nextFeeConfig = {
      ...cleaned,
      customerFeeRate: Math.min(Math.max(0, Number(cleaned.customerFeeRate ?? 0.003)), 0.003),
      vendorFeeRate: migratedVendorRate,
      customerFeeMinNaira: 500,
      customerFeeCapNaira: 1200,
      vendorFeeMinNaira: 500,
      vendorFeeCapNaira: 1800,
      maxCustomerFeeRate: 0.003,
      maxVendorFeeRate: 0.005,
      deliveryCapNaira: 3500,
      processingFeeSplit: cleaned.processingFeeSplit || 'three_party_configurable',
      version: '2026.4',
    };
    await db
      .update(platformSettings)
      .set({ value: nextFeeConfig, updatedAt: new Date() })
      .where(eq(platformSettings.key, 'fee_config'));
  }
}

async function syncCatalogueModelsIfNeeded(): Promise<void> {
  const existingSeedMarker = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'catalogue_seed_v2'))
    .limit(1);

  const existingCountRows = await db.select({ total: count() }).from(catalogueModels);
  const existingCount = existingCountRows[0]?.total ?? 0;

  if (existingSeedMarker[0] && existingCount > 0) return;

  for (const tpl of CENTRAL_PARENT_MODELS) {
    const specs = {
      screenSize: tpl.screenSize,
      operatingSystem: tpl.operatingSystem,
      ...(tpl.modelYear ? { modelYear: tpl.modelYear } : {}),
      defaultImage: tpl.defaultImage,
      sampleImages: tpl.sampleImages,
      chipset: tpl.operatingSystem.includes('macOS') ? 'Apple Silicon' : undefined,
    };
    const idents = {
      brand: tpl.brand,
      model: tpl.model,
      category: tpl.category,
    };
    await db
      .insert(catalogueModels)
      .values({
        id: tpl.id,
        brand: tpl.brand,
        model: tpl.model,
        category: tpl.category,
        subcategory: tpl.subcategory || (tpl.category === 'phones' && tpl.brand === 'Apple' ? 'iPhone' : undefined),
        modelYear: tpl.modelYear ?? null,
        storageOptions: tpl.storageOptions,
        ramOptions:
          tpl.ramOptions ||
          (tpl.category === 'laptops' ? ['16GB', '32GB'] : tpl.category === 'tablets' ? ['8GB', '16GB'] : []),
        connectivityOptions: tpl.connectivityOptions || [],
        caseSizeOptions: tpl.caseSizeOptions || [],
        editionOptions: tpl.editionOptions || [],
        colorOptions: (tpl.colorOptions || []).map((c: string | { name: string }) =>
          typeof c === 'string' ? c : c.name
        ),
        defaultSpecs: specs,
        specifications: specs,
        identifiers: idents,
        status: 'approved',
        isActive: true,
        createdByUid: 'system',
      })
      .onConflictDoNothing();
  }

  await db
    .insert(platformSettings)
    .values({
      key: 'catalogue_seed_v2',
      value: { seededAt: new Date().toISOString(), count: CENTRAL_PARENT_MODELS.length },
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: {
        value: { seededAt: new Date().toISOString(), count: CENTRAL_PARENT_MODELS.length },
        updatedAt: new Date(),
      },
    });
}

/**
 * Idempotently syncs the 7 Admin Control Centre role personas (Risk & Fraud, Read-only Auditor,
 * and rolePreset backfill), sample investigation case, vendor review, and promotion campaign
 * so both freshly seeded and pre-existing dev databases have all governance roles ready.
 */
async function syncAdminControlCentreDemoExtras(): Promise<void> {
  const appEnv = resolveAppEnvironment();
  const staffDemoPass = process.env.USEDRIGHT_STAFF_DEMO_PASSCODE || DEFAULT_DEMO_STAFF_PASSCODE;

  const extraUsers = [
    {
      uid: 'staff-risk-1',
      email: 'staff-risk@usedright.demo',
      name: 'Femi Adewale (Risk & Fraud)',
      phone: '+234 803 111 2207',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-auditor-1',
      email: 'staff-auditor@usedright.demo',
      name: 'Halima Yusuf (Read-only Auditor)',
      phone: '+234 803 111 2208',
      state: 'Abuja (FCT)',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-identity-1',
      email: 'staff-identity@usedright.demo',
      name: 'Bolanle Ogunleye (Identity Verification Officer)',
      phone: '+234 803 111 2209',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
    {
      uid: 'staff-legal-1',
      email: 'staff-legal@usedright.demo',
      name: 'Chuka Nwankwo (Legal & Content Admin)',
      phone: '+234 803 111 2210',
      state: 'Lagos State',
      role: 'admin',
      passwordHash: hashPasswordScrypt(staffDemoPass),
      mfaEnabled: true,
    },
  ];

  for (const u of extraUsers) {
    await db
      .insert(users)
      .values({ ...u, isDemo: true, environment: appEnv, emailVerified: true })
      .onConflictDoNothing();
  }

  const presetBackfills: Array<{
    userUid: string;
    email: string;
    fullName: string;
    hierarchyRole: string;
    rolePreset: string;
    departments: string[];
    permissions: Record<string, any>;
  }> = [
    {
      userUid: 'admin-owner-1',
      email: PLATFORM_OWNER_EMAIL,
      fullName: 'Ayodele Olayinka (Platform Owner)',
      hierarchyRole: 'platform_owner',
      rolePreset: 'super_admin',
      departments: [...ALL_DEPARTMENTS],
      permissions: createFullPermissionsMap(),
    },
    {
      userUid: 'admin-super-1',
      email: 'admin@usedright.demo',
      fullName: 'Adaobi Nwosu (Super Admin)',
      hierarchyRole: 'super_admin',
      rolePreset: 'super_admin',
      departments: [...ALL_DEPARTMENTS],
      permissions: createFullPermissionsMap(),
    },
    {
      userUid: 'staff-vendor-1',
      email: 'staff-vendor@usedright.demo',
      fullName: 'Kemi Adeyemi (Vendor Verification)',
      hierarchyRole: 'department_staff',
      rolePreset: 'vendor_verification',
      departments: ['vendor_marketplace'],
      permissions: {
        vendor_marketplace: { view: true, manage: true, approve: true, viewSensitive: true },
      },
    },
    {
      userUid: 'staff-orders-1',
      email: 'staff-orders@usedright.demo',
      fullName: 'Ibrahim Musa (Operations)',
      hierarchyRole: 'department_staff',
      rolePreset: 'operations',
      departments: ['orders_operations', 'vendor_marketplace'],
      permissions: ADMIN_ROLE_PRESETS.operations.permissions as any,
    },
    {
      userUid: 'staff-finance-maker',
      email: 'staff-finance@usedright.demo',
      fullName: 'Tunde Balogun (Finance Analyst - Maker)',
      hierarchyRole: 'department_staff',
      rolePreset: 'finance_maker',
      departments: ['finance_payments'],
      permissions: ADMIN_ROLE_PRESETS.finance_maker.permissions as any,
    },
    {
      userUid: 'staff-finance-checker',
      email: 'staff-finance-checker@usedright.demo',
      fullName: 'Chidinma Okafor (Finance Lead - Checker)',
      hierarchyRole: 'department_staff',
      rolePreset: 'finance_checker',
      departments: ['finance_payments'],
      permissions: ADMIN_ROLE_PRESETS.finance_checker.permissions as any,
    },
    {
      userUid: 'staff-support-1',
      email: 'staff-support@usedright.demo',
      fullName: 'Ngozi Eze (Customer Support)',
      hierarchyRole: 'department_staff',
      rolePreset: 'customer_support',
      departments: ['support_disputes', 'orders_operations'],
      permissions: ADMIN_ROLE_PRESETS.customer_support.permissions as any,
    },
    {
      userUid: 'staff-tech-1',
      email: 'staff-tech@usedright.demo',
      fullName: 'Damilola Sanni (Technical & Platform)',
      hierarchyRole: 'department_staff',
      rolePreset: 'technical_platform',
      departments: ['technical_platform'],
      permissions: ADMIN_ROLE_PRESETS.technical_platform.permissions as any,
    },
    {
      userUid: 'staff-risk-1',
      email: 'staff-risk@usedright.demo',
      fullName: 'Femi Adewale (Risk and Fraud)',
      hierarchyRole: 'department_staff',
      rolePreset: 'risk_fraud',
      departments: [...ADMIN_ROLE_PRESETS.risk_fraud.departments],
      permissions: ADMIN_ROLE_PRESETS.risk_fraud.permissions as any,
    },
    {
      userUid: 'staff-auditor-1',
      email: 'staff-auditor@usedright.demo',
      fullName: 'Halima Yusuf (Read-only Auditor)',
      hierarchyRole: 'department_staff',
      rolePreset: 'read_only_auditor',
      departments: [...ADMIN_ROLE_PRESETS.read_only_auditor.departments],
      permissions: ADMIN_ROLE_PRESETS.read_only_auditor.permissions as any,
    },
    {
      userUid: 'staff-identity-1',
      email: 'staff-identity@usedright.demo',
      fullName: 'Bolanle Ogunleye (Identity Verification Officer)',
      hierarchyRole: 'department_staff',
      rolePreset: 'identity_officer',
      departments: [...ADMIN_ROLE_PRESETS.identity_officer.departments],
      permissions: ADMIN_ROLE_PRESETS.identity_officer.permissions as any,
    },
    {
      userUid: 'staff-legal-1',
      email: 'staff-legal@usedright.demo',
      fullName: 'Chuka Nwankwo (Legal & Content Admin)',
      hierarchyRole: 'department_staff',
      rolePreset: 'legal_content_admin',
      departments: [...ADMIN_ROLE_PRESETS.legal_content_admin.departments],
      permissions: ADMIN_ROLE_PRESETS.legal_content_admin.permissions as any,
    },
  ];

  for (const sp of presetBackfills) {
    await db
      .insert(staffProfiles)
      .values({
        userUid: sp.userUid,
        email: sp.email,
        fullName: sp.fullName,
        hierarchyRole: sp.hierarchyRole,
        rolePreset: sp.rolePreset,
        departments: sp.departments,
        permissions: sp.permissions,
        isActive: true,
        mfaRequired: sp.hierarchyRole !== 'platform_owner',
        createdBy: 'system',
      })
      .onConflictDoNothing();
    await db
      .update(staffProfiles)
      .set({ rolePreset: sp.rolePreset })
      .where(eq(staffProfiles.userUid, sp.userUid));
  }

  // Ensure demo users have emailVerified = true and demo vendors have CAC/identity defaults
  await db
    .update(users)
    .set({ emailVerified: true })
    .where(eq(users.isDemo, true));

  for (const approvedVendorId of ['vendor-1', 'vendor-2', 'vendor-3', 'vendor-prime']) {
    await db
      .update(vendors)
      .set({
        cacStatus: 'approved',
        repNinStatus: 'verified',
        repLivenessStatus: 'passed',
        repFaceMatchStatus: 'not_performed',
        returnPolicy30DayAccepted: true,
        returnPolicyConfirmedAt: new Date(),
        additionalWarrantyMonths: 3,
        warrantyCoverage: 'Hardware logic board, display panel responsiveness, battery health, and charging circuits.',
        warrantyExclusions: 'Physical impact, liquid exposure, or unauthorised third-party hardware tampering.',
        warrantyClaimProcess: 'Submit claim directly from the delivered UrPlug order card within the warranty period.',
      })
      .where(eq(vendors.id, approvedVendorId));
  }

  await db
    .insert(investigationCases)
    .values({
      id: 'case-seed-risk-1',
      caseNumber: 'UR-CASE-2026-001',
      title: 'Pre-dispatch courier handoff audit for foreign-used stock',
      caseType: 'fraud_review',
      severity: 'medium',
      status: 'open',
      subjectType: 'vendor',
      subjectId: 'vendor-pending',
      assignedToUid: 'staff-risk-1',
      openedByUid: 'staff-risk-1',
      summary: 'Routine verification check on CAC filing and storefront evidence batch before vendor approval.',
    })
    .onConflictDoNothing();

  await db
    .insert(promotionsCampaigns)
    .values({
      id: 'promo-seed-weekend-1',
      vendorId: 'vendor-1',
      title: 'Weekend Verified Flagship Deals',
      campaignType: 'loyalty_seasonal',
      discountType: 'fixed',
      discountValue: 15000,
      status: 'active',
      fundingSource: 'vendor_funded',
      fundingShares: { vendorPct: 100, platformPct: 0 },
      termsSummary: 'Save ₦15,000 on selected flagship phones from Prime Mobile Store.',
      metadata: { maxRedemptions: 50, targetCategory: 'phones' },
    })
    .onConflictDoNothing();

  // Keep Black Friday paused & non-featured so it never dominates the homepage
  await db
    .update(promotionsCampaigns)
    .set({
      status: 'paused',
      metadata: { featured: false, badgeLabel: 'SEASONAL', themeVariant: 'charcoal' },
    })
    .where(eq(promotionsCampaigns.id, 'promo-seed-black-friday-1'));

  await db
    .insert(promotionsCampaigns)
    .values({
      id: 'promo-seed-checkout-1',
      vendorId: null,
      title: 'UrPlug Verified Tech Checkout Savings',
      campaignType: 'loyalty_seasonal',
      discountType: 'fixed',
      discountValue: 10000,
      promoCode: 'URPLUGSAVE',
      status: 'active',
      fundingSource: 'usedright_funded',
      fundingShares: { vendorPct: 0, platformPct: 100 },
      budgetNaira: 3_000_000,
      maxUses: 500,
      perBuyerLimit: 3,
      termsSummary: 'Save ₦10,000 on orders of ₦150,000+ at checkout with code URPLUGSAVE.',
      startsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      endsAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      metadata: { featured: false, badgeLabel: 'CHECKOUT PROMO', minOrderAmountNaira: 150000 },
    })
    .onConflictDoNothing();

  await db
    .insert(promotionsCampaigns)
    .values({
      id: 'promo-seed-starter-pack-1',
      vendorId: 'vendor-1',
      title: 'Flagship Starter Pack (Phone + MagSafe Charger Bundle)',
      campaignType: 'starter_pack',
      discountType: 'fixed',
      discountValue: 25000,
      status: 'active',
      fundingSource: 'vendor_funded',
      fundingShares: { vendorPct: 100, platformPct: 0 },
      eligibleListingIds: ['dev-phone-1'],
      budgetNaira: 1_500_000,
      maxUses: 100,
      perBuyerLimit: 1,
      termsSummary: 'Save ₦25,000 instantly on the UrPlug Flagship Starter Pack bundle.',
      endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      metadata: { featured: true, badgeLabel: 'STARTER PACK' },
    })
    .onConflictDoNothing();

  const pendingVendorRows = await db
    .select({ id: vendors.id })
    .from(vendors)
    .where(eq(vendors.ownerUid, 'vendor-pending-uid'))
    .limit(1);
  const pendingVendorId = pendingVendorRows[0]?.id ?? null;

  await db
    .insert(vendorApplications)
    .values({
      id: 'vapp-vendor-pending',
      userUid: 'vendor-pending-uid',
      vendorId: pendingVendorId,
      registeredBusinessName: 'Nordic Tech Gadgets Ltd',
      storeName: 'Nordic Tech Ltd',
      cacType: 'RC',
      cacNumber: 'RC7042198',
      businessCity: 'Wuse II',
      businessState: 'Abuja (FCT)',
      websiteUrl: 'https://nordictech.example.ng',
      applicantLegalName: 'Ibrahim Danjuma',
      applicantPosition: 'Managing Director',
      businessEmail: 'pending@usedright.demo',
      businessPhone: '+234 805 229 8810',
      authorityConfirmed: true,
      socialLinks: [
        {
          id: 'soc-pending-ig',
          platform: 'Instagram',
          url: 'https://instagram.com/nordictech.abuja',
          handle: '@nordictech.abuja',
          verifiedStatus: 'pending',
        },
        {
          id: 'soc-pending-li',
          platform: 'LinkedIn',
          url: 'https://linkedin.com/company/nordic-tech-ng',
          handle: 'nordic-tech-ng',
          verifiedStatus: 'pending',
        },
      ] as unknown as Array<{ platform: string; url: string; handle?: string }>,
      acceptedAgreementVersion: '1.0-draft',
      returnPolicy30DayAccepted: true,
      additionalWarrantyMonths: 3,
      warrantyCoverage: 'Hardware motherboard, screen panel, and battery stability.',
      warrantyExclusions: 'Accidental drops, water damage, and unauthorised third-party repairs.',
      warrantyCommitmentConfirmed: true,
      submittedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      status: 'submitted',
      vendorResponseNotes: 'Initial CAC & private social-media verification application submitted.',
      isDemo: true,
    })
    .onConflictDoNothing();

  await db
    .insert(manualVerificationRecords)
    .values({
      id: 'mvr-seed-pending-1',
      applicationId: 'vapp-vendor-pending',
      vendorId: pendingVendorId,
      verificationType: 'cac_manual',
      verificationSource: 'CAC Public Search Portal (https://search.cac.gov.ng/)',
      result: 'pending',
      checklist: {
        nameMatchesCac: true,
        rcBnNumberValidFormat: true,
        businessActiveOnPortal: false,
        addressConfirmed: true,
      },
      notes: 'Queued for Vendor Verification Admin manual check against CAC Public Search Portal.',
      reviewerUid: 'staff-vendor-1',
      isDemo: true,
    })
    .onConflictDoNothing();

  const sampleOrder = await db.select({ id: orders.id, vendorId: orders.vendorId }).from(orders).limit(1);
  if (sampleOrder[0]) {
    await db
      .insert(vendorReviews)
      .values({
        id: 'rev-seed-1',
        orderId: sampleOrder[0].id,
        vendorId: sampleOrder[0].vendorId,
        buyerUid: 'buyer-user-1',
        rating: 5,
        comment: 'Device cosmetic grade and battery health matched vendor disclosure exactly.',
        isVerifiedPurchase: true,
      })
      .onConflictDoNothing();
  }

  // Sync explicit single-unit fault demo listings (quantity = 1) when upgrading existing demo DBs
  for (const singleUnitId of ['dev-phone-3', 'dev-phone-8']) {
    const existingRows = await db
      .select()
      .from(listings)
      .where(eq(listings.id, singleUnitId))
      .limit(1);
    const existingRow = existingRows[0];
    if (existingRow && existingRow.isDemo && !existingRow.isSingleUnit) {
      const nextPayload = {
        ...((existingRow.payload as Record<string, unknown>) || {}),
        stockQuantity: 1,
        totalStock: 1,
      };
      await db
        .update(listings)
        .set({
          stockQuantity: 1,
          isSingleUnit: true,
          payload: nextPayload,
          updatedAt: new Date(),
        })
        .where(eq(listings.id, singleUnitId));
    }
  }

  // Backfill canonical subcategories for existing seeded listings missing one
  const allListingRows = await db.select().from(listings);
  for (const row of allListingRows) {
    if (!row.subcategory) {
      const inferred = inferListingSubcategory({
        category: row.category,
        title: row.title,
        brand: row.brand,
        model: String((row.payload as Record<string, unknown>)?.model || ''),
      });
      await db
        .update(listings)
        .set({
          subcategory: inferred,
          payload: { ...((row.payload as Record<string, unknown>) || {}), subcategory: inferred },
        })
        .where(eq(listings.id, row.id));
    }
  }

  // Seed Honestly Disclosed Customised Device Listing
  const customListingPayload = {
    id: 'dev-custom-ipxr-17pro',
    category: 'phones',
    subcategory: 'iPhone',
    condition: 'Foreign-Used',
    title: 'Apple iPhone XR 128GB — Customised 17 Pro-Style Housing (Original Model: Apple iPhone XR)',
    brand: 'Apple',
    model: 'iPhone XR',
    modelYear: 2018,
    operatingSystem: 'iOS 18',
    storage: '128GB',
    color: 'Natural Titanium Custom Shell',
    price: 315000,
    originalEstimatedPrice: 360000,
    cosmeticGrade: 'Grade A',
    cosmeticDescription: 'Brand-new CNC titanium-style aftermarket conversion shell over original Apple iPhone XR internals.',
    batteryHealth: 91,
    images: ['/assets/images/iphone15_natural_titanium.jpg'],
    sellerId: 'vendor-1',
    sellerName: 'Prime Mobile Store',
    sellerVerified: true,
    sellerRating: 4.9,
    sellerSalesCount: 142,
    foreignUsedStatus: 'Verified Foreign-Used',
    originEvidenceReviewed: true,
    functionalTestStatus: 'Fully Functional',
    sourceCountry: 'United States',
    batchReference: 'US-CUS-17XR-01',
    simStatus: 'Unlocked (Physical + eSIM)',
    faceIdStatus: 'Working',
    imeiOrSerial: '357890124455661',
    disclosedFaults: ['Aftermarket chassis housing conversion — original Apple iPhone XR board & 6.1" LCD display retained'],
    thingsToKnow: [
      'Original Apple iPhone XR logic board, Face ID module, and camera optics retained.',
      'Not an authentic iPhone 17 Pro; housing is an aftermarket conversion finished by Prime Mobile Store.',
    ],
    conditionReport: {
      batteryCondition: 'Healthy (91%)',
      screenCondition: 'Clean OEM LCD',
      faceId: 'Working',
      cameras: 'All Working',
      charging: 'Working',
      simFunctionality: 'Unlocked',
    },
    repairHistory: [
      { component: 'Rear Housing', status: 'Replaced / Customised', notes: 'Aftermarket 17 Pro-style titanium finish housing fitted' },
    ],
    warrantyDays: 90,
    warrantyPolicyNotes: '3-month Prime Mobile Store workmanship & housing warranty; mandatory 30-day UrPlug eligible return applies.',
    deliveryFee: 3500,
    freeDeliveryEligible: false,
    status: 'Active',
    createdAt: '2026-11-20T10:00:00Z',
    views: 64,
    stockQuantity: 2,
    totalStock: 2,
    isCustomised: true,
    customisationSpec: {
      originalManufacturer: 'Apple',
      originalModel: 'iPhone XR',
      requestedFinish: '17 Pro-Style Natural Titanium Housing',
      modifiedParts: ['Rear glass enclosure & triple-ring camera frame conversion', 'Aftermarket CNC titanium-finish side rail'],
      originalPartsRetained: ['Apple A12 Bionic logic board', 'OEM 6.1-inch Liquid Retina LCD', 'Original Face ID TrueDepth sensor'],
      warrantyImpactNotes: 'Original Apple manufacturer warranty does not apply; covered by Prime Mobile Store 3-month workmanship warranty + UrPlug 30-day eligible return commitment.',
      disclosureStatement: 'Transparent cosmetic housing conversion on an authentic Apple iPhone XR. Advertised honestly as Original Model: Apple iPhone XR.',
    },
    isBodyReplaced: true,
    replacedBodySpec: {
      hasReplacedBody: true,
      replacedComponents: ['full_body', 'rear_housing'],
      partOrigin: 'Aftermarket',
      evidenceAvailable: true,
      affectsStandardAccessoryFit: true,
      disclosureSummary:
        'Full outer chassis replaced with aftermarket 17 Pro-style titanium housing; standard iPhone XR cases will not fit.',
      limitations:
        'Original Apple IP68 factory water resistance seal does not apply after housing conversion.',
    },
  };

  await db
    .insert(listings)
    .values({
      id: 'dev-custom-ipxr-17pro',
      vendorId: 'vendor-1',
      title: customListingPayload.title,
      category: 'phones',
      subcategory: 'iPhone',
      brand: 'Apple',
      priceNaira: customListingPayload.price,
      stockQuantity: 2,
      isSingleUnit: false,
      isCustomised: true,
      customisationSpec: customListingPayload.customisationSpec as unknown as Record<string, unknown>,
      cosmeticGrade: 'Grade A',
      verifiedVendor: true,
      originVerified: true,
      disclosedFaults: customListingPayload.disclosedFaults,
      conditionReport: customListingPayload.conditionReport as unknown as Record<string, unknown>,
      isDemo: true,
      environment: appEnv,
      payload: customListingPayload as unknown as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: listings.id,
      set: {
        isCustomised: true,
        customisationSpec: customListingPayload.customisationSpec as unknown as Record<string, unknown>,
        payload: customListingPayload as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });

  // Ensure separated Flagship models + Customised/Replaced-Body demo items exist and stay aligned in PG
  const flagshipSyncIds = new Set(['dev-phone-ip15-promax', 'dev-phone-ip15-pro']);
  const extraDiscoverySeedIds = [
    'dev-phone-ip15-promax',
    'dev-phone-ip15-pro',
    'ur-custom-watch-ultra',
    'ur-bodyrep-phone-ip13',
    'ur-bodyrep-tablet-ipad',
  ];
  const initialForExtras = createInitialMarketplaceState();
  for (const extraId of extraDiscoverySeedIds) {
    const item = initialForExtras.listings.find((l) => l.id === extraId);
    if (!item) continue;
    const rowValues = {
      id: item.id,
      vendorId: item.sellerId,
      title: item.title,
      category: item.category,
      subcategory: item.subcategory || null,
      brand: item.brand,
      priceNaira: item.price,
      stockQuantity: item.stockQuantity ?? 2,
      isSingleUnit: false,
      isCustomised: Boolean(item.isCustomised),
      customisationSpec: (item.customisationSpec || null) as unknown as Record<string, unknown> | null,
      cosmeticGrade: item.cosmeticGrade,
      verifiedVendor: item.sellerVerified,
      originVerified: Boolean(item.originEvidenceReviewed),
      disclosedFaults: item.disclosedFaults,
      conditionReport: (item.conditionReport || {}) as unknown as Record<string, unknown>,
      isDemo: true,
      environment: appEnv,
      payload: item as unknown as Record<string, unknown>,
    };
    if (flagshipSyncIds.has(extraId)) {
      await db
        .insert(listings)
        .values(rowValues)
        .onConflictDoUpdate({
          target: listings.id,
          set: {
            title: rowValues.title,
            priceNaira: rowValues.priceNaira,
            stockQuantity: rowValues.stockQuantity,
            payload: rowValues.payload,
            updatedAt: new Date(),
          },
        });
    } else {
      await db.insert(listings).values(rowValues).onConflictDoNothing();
    }
  }

  // Seed Vendor-Owned Starter Packs (strictly same-vendor components)
  await db
    .insert(starterPacks)
    .values({
      id: 'sp-vendor1-ip15-essentials',
      vendorId: 'vendor-1',
      slug: 'prime-iphone-15-pro-max-essentials-pack',
      title: 'iPhone 15 Pro Max Creator Starter Pack',
      description: 'Vendor-curated single-store bundle combining iPhone 15 Pro Max 256GB, AirPods Pro 2 (USB-C), and Anker 737 140W USB-C Power Bank from Prime Mobile Store.',
      mainListingId: 'dev-phone-ip15-promax',
      packagePriceNaira: 1075000,
      combinedIndividualPriceNaira: 1132000,
      stockQuantity: 3,
      promoLabel: 'STARTER PACK',
      status: 'active',
      metadata: { categoryHint: 'phones', featured: true },
      isDemo: true,
      environment: appEnv,
    })
    .onConflictDoNothing();

  for (const spi of [
    {
      id: 'spi-v1-1',
      starterPackId: 'sp-vendor1-ip15-essentials',
      listingId: 'dev-phone-ip15-promax',
      componentRole: 'main_device',
      quantity: 1,
      unitPriceSnapshot: 895000,
      titleSnapshot: 'Apple iPhone 15 Pro Max — 256GB (Unlocked)',
    },
    {
      id: 'spi-v1-2',
      starterPackId: 'sp-vendor1-ip15-essentials',
      listingId: 'dev-audio-airpods-pro2',
      componentRole: 'accessory',
      quantity: 1,
      unitPriceSnapshot: 145000,
      titleSnapshot: 'Apple AirPods Pro (2nd Generation, USB-C)',
    },
    {
      id: 'spi-v1-3',
      starterPackId: 'sp-vendor1-ip15-essentials',
      listingId: 'dev-acc-anker-powerbank',
      componentRole: 'accessory',
      quantity: 1,
      unitPriceSnapshot: 92000,
      titleSnapshot: 'Anker 737 PowerCore 24,000mAh 140W Laptop & Phone Power Bank',
    },
  ]) {
    await db.insert(starterPackItems).values(spi).onConflictDoNothing();
  }

  await db
    .insert(starterPacks)
    .values({
      id: 'sp-vendor2-macbook-pro-kit',
      vendorId: 'vendor-2',
      slug: 'apex-macbook-pro-14-commuter-pack',
      title: 'MacBook Pro 14" M2 Pro Work & Sleeve Starter Pack',
      description: 'Single-store bundle by Apex Laptops combining MacBook Pro 14" M2 Pro and Tomtoc 360° Protective Laptop Sleeve.',
      mainListingId: 'dev-laptop-1',
      packagePriceNaira: 995000,
      combinedIndividualPriceNaira: 1008000,
      stockQuantity: 2,
      promoLabel: 'STARTER PACK',
      status: 'active',
      metadata: { categoryHint: 'laptops', featured: true },
      isDemo: true,
      environment: appEnv,
    })
    .onConflictDoNothing();

  for (const spi of [
    {
      id: 'spi-v2-1',
      starterPackId: 'sp-vendor2-macbook-pro-kit',
      listingId: 'dev-laptop-1',
      componentRole: 'main_device',
      quantity: 1,
      unitPriceSnapshot: 980000,
      titleSnapshot: 'Apple MacBook Pro 14" M2 Pro (16GB RAM, 512GB SSD, Space Gray)',
    },
    {
      id: 'spi-v2-2',
      starterPackId: 'sp-vendor2-macbook-pro-kit',
      listingId: 'dev-laptop-bag-tomtoc',
      componentRole: 'accessory',
      quantity: 1,
      unitPriceSnapshot: 28000,
      titleSnapshot: 'Tomtoc 360° Protective 14"–16" Laptop Bag & Sleeve',
    },
  ]) {
    await db.insert(starterPackItems).values(spi).onConflictDoNothing();
  }

  // Seed Same-Vendor Verified Accessory Compatibility Links
  for (const link of [
    {
      id: 'lal-v1-ip15-anker',
      deviceListingId: 'dev-phone-ip15-promax',
      accessoryListingId: 'dev-acc-anker-powerbank',
      vendorId: 'vendor-1',
      accessoryType: 'power_bank',
      compatibilityNotes: 'USB-C PD fast charging compatible with iPhone 15 Pro Max (USB-C). Same store: Prime Mobile Store.',
      verifiedCompatibility: true,
    },
    {
      id: 'lal-v1-ip15-airpods',
      deviceListingId: 'dev-phone-ip15-promax',
      accessoryListingId: 'dev-audio-airpods-pro2',
      vendorId: 'vendor-1',
      accessoryType: 'earbuds',
      compatibilityNotes: 'Seamless Bluetooth 5.3 + USB-C MagSafe case pairing for iPhone 15 Pro Max.',
      verifiedCompatibility: true,
    },
    {
      id: 'lal-v2-mbp14-sleeve',
      deviceListingId: 'dev-laptop-1',
      accessoryListingId: 'dev-laptop-bag-tomtoc',
      vendorId: 'vendor-2',
      accessoryType: 'laptop_sleeve',
      compatibilityNotes: 'Verified fit for 14.2" MacBook Pro M2 Pro with CornerArmor corner padding.',
      verifiedCompatibility: true,
    },
  ]) {
    await db.insert(listingAccessoryLinks).values(link).onConflictDoNothing();
  }

  // Seed Customise Services
  for (const svc of [
    {
      id: 'cs-vendor1-housing',
      vendorId: 'vendor-1',
      title: 'Rear Housing & Chassis Conversion Service',
      description: 'Replace worn rear chassis with a precision aftermarket conversion shell while retaining your original Apple logic board, OLED/LCD, and Face ID hardware.',
      compatibleModels: ['iPhone XR', 'iPhone 11', 'iPhone 12', 'iPhone 13'],
      pricingType: 'quote_based',
      basePriceNaira: 95000,
      turnaroundDays: 4,
      workmanshipWarrantyMonths: 3,
      partsWarrantyMonths: 3,
      isActive: true,
      isDemo: true,
    },
    {
      id: 'cs-vendor1-titanium-finish',
      vendorId: 'vendor-1',
      title: 'Custom Matte Titanium Finish & Precision Engraving',
      description: 'Protective custom finish treatment and precision monogram engraving for phones and laptops.',
      compatibleModels: ['iPhone 13 Pro', 'iPhone 14 Pro', 'iPhone 15 Pro Max', 'MacBook Pro 14'],
      pricingType: 'fixed',
      basePriceNaira: 65000,
      turnaroundDays: 3,
      workmanshipWarrantyMonths: 6,
      partsWarrantyMonths: 3,
      isActive: true,
      isDemo: true,
    },
  ]) {
    await db.insert(customiseServices).values(svc).onConflictDoNothing();
  }
}
