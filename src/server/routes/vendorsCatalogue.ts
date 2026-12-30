import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  catalogueModelRequests,
  catalogueModels,
  deviceUnitPhotos,
  deviceUnits as deviceUnitsTable,
  listingAccessoryLinks,
  listingChangeHistory,
  orders as ordersTable,
  productReviews,
  vendorReviews,
  vendors as vendorsTable,
} from '../../db/schema.ts';
import { assertUploadedFileOwnership } from '../fileStorage.ts';
import {
  approveVendorAiDescriptionLog,
  buildDeterministicProductDescription,
  generateGeminiProductDescription,
  getVendorAiDescriptionQuotaStatus,
} from '../aiDescription.ts';
import { withDbTransaction } from '../dbTransaction.ts';
import {
  decryptImeiOrSerial,
  encryptImeiOrSerial,
  extractImeiLast4,
  hashImeiOrSerial,
  maskImeiLast4,
} from '../imeiCrypto.ts';
import {
  inferListingSubcategory,
  isValidCategorySubcategoryAssignment,
  matchCompatibleAccessoriesPure,
  validateCustomisedDeviceIdentity,
} from '../../utils/taxonomyAndCompatibility.ts';
import {
  buildAutoPopulatedCategorySpecs,
  lookupDeviceSpecifications,
} from '../../utils/deviceSpecs.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  optionalAuth,
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import { resolveDeviceRegionalVersion } from '../../utils/regionalVersion.ts';
import { searchVendorsAndStores } from '../../utils/marketplace.ts';
import {
  adminReviewVendorVerification,
  recordVendorAgreementAcceptance,
  toggleFollowVendor,
} from '../../utils/transactionEngine.ts';
import {
  hasStaffPermission,
  requiresMakerChecker,
  sanitizeListingForPublic,
  sanitizeVendorSensitiveFields,
} from '../governance.ts';
import { jobQueue, processJobQueueTick } from '../jobQueue.ts';
import {
  appendImmutableAuditLog,
  createMakerCheckerApproval,
  getMakerCheckerThresholds,
  getSettingValue,
  getVendorSocialLinksForStaff,
  isActualVendorPhotoUrlServer,
  loadFullMarketplaceState,
  recordListingPriceChange,
  recordVendorVerificationAccessLog,
  recordVendorVerificationEvent,
  resolveVendorOwnerUidFromState,
  setSettingValue,
  syncDeviceUnitsForListing,
  upsertListingRecord,
  upsertVendorRecord,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  validateCategoryAttributes,
  type ConditionClassification,
} from '../../utils/categorySchemas.ts';
import {
  PREORDER_POLICY_SLUGS,
  canVendorPublishPreorder,
  validatePreorderListingMeta,
} from '../../utils/preorderEngine.ts';
import { hasUserAcceptedPolicySlug } from './productUpgrade.ts';
import type { DeviceListing } from '../../types/marketplace.ts';

export const vendorsCatalogueRouter = Router();

vendorsCatalogueRouter.get('/specs/lookup', (req, res) => {
  const categoryParam = req.query.category ? String(req.query.category) : undefined;
  const modelYearRaw = req.query.modelYear ? Number(req.query.modelYear) : undefined;
  const yearMadeRaw = req.query.yearMade ? Number(req.query.yearMade) : undefined;
  const input = {
    category: categoryParam as any,
    brand: req.query.brand ? String(req.query.brand) : undefined,
    model: req.query.model ? String(req.query.model) : undefined,
    title: req.query.title ? String(req.query.title) : undefined,
    storage: req.query.storage ? String(req.query.storage) : undefined,
    ram: req.query.ram ? String(req.query.ram) : undefined,
    color: req.query.color ? String(req.query.color) : undefined,
    modelYear: Number.isFinite(modelYearRaw) ? modelYearRaw : undefined,
    yearMade: Number.isFinite(yearMadeRaw) ? yearMadeRaw : undefined,
    operatingSystem: req.query.operatingSystem ? String(req.query.operatingSystem) : undefined,
    processor: req.query.processor ? String(req.query.processor) : undefined,
    screenSize: req.query.screenSize ? String(req.query.screenSize) : undefined,
    simStatus: req.query.simStatus ? String(req.query.simStatus) : undefined,
    isWifiOnly: req.query.isWifiOnly === 'true',
  };
  const specs = lookupDeviceSpecifications(input);
  const categorySpecs = buildAutoPopulatedCategorySpecs(input);
  res.json({ ok: true, specs, categorySpecs });
});

vendorsCatalogueRouter.get('/vendors/search', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const q = String(req.query.q || '');
    const verifiedOnly = req.query.verifiedOnly === 'true';
    const stateFilter = req.query.state ? String(req.query.state) : undefined;

    const results = searchVendorsAndStores(state.vendors, state.listings, q, {
      verifiedOnly,
      state: stateFilter,
      platformConfig: state.platformConfig,
    }).map((item) => ({
      ...item,
      vendor: sanitizeVendorSensitiveFields(item.vendor, false),
    }));

    res.json({ ok: true, results });
  } catch (err) {
    console.error('Vendor search error:', err);
    res.status(500).json({ error: 'Unable to search vendors right now.' });
  }
});

vendorsCatalogueRouter.post('/vendors/:id/follow', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const targetVendor = state.vendors.find((v) => v.id === req.params.id);
    if (!targetVendor) {
      res.status(404).json({ error: 'Vendor store not found.' });
      return;
    }

    const followKey = `followed_vendors:${req.auth!.user.uid}`;
    const existingFollow = await getSettingValue<{ items?: string[] }>(followKey, {});
    const currentFollowedIds = Array.isArray(existingFollow?.items)
      ? existingFollow.items
      : [];

    const toggleRes = toggleFollowVendor(
      { ...state, followedVendorIds: currentFollowedIds },
      req.params.id
    );
    await setSettingValue(
      followKey,
      { items: toggleRes.state.followedVendorIds || [] },
      req.auth!.user.uid
    );
    const updatedVendor = toggleRes.state.vendors.find((v) => v.id === req.params.id);
    if (updatedVendor) {
      await upsertVendorRecord(updatedVendor);
    }
    res.json({
      ok: true,
      isFollowing: toggleRes.isFollowing,
      followedVendorIds: toggleRes.state.followedVendorIds,
      vendor: updatedVendor ? sanitizeVendorSensitiveFields(updatedVendor, false) : undefined,
    });
  } catch (err) {
    console.error('Follow vendor error:', err);
    res.status(500).json({ error: 'Unable to update follow status.' });
  }
});

vendorsCatalogueRouter.post('/vendor/agreement-accept', requireAuth(), async (req, res) => {
  try {
    const body = req.body || {};
    if (
      !Array.isArray(body.declarationsAccepted) ||
      body.declarationsAccepted.length < 15 ||
      body.declarationsAccepted.some((v: boolean) => !v) ||
      !body.finalConsentAccepted
    ) {
      res.status(400).json({
        error: 'All 15 mandatory declarations and final agreement consent must be accepted.',
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    const targetVendorId = String(body.vendorId || vendorScope || req.auth!.user.uid);
    if (!isStaffManager && targetVendorId !== vendorScope && targetVendorId !== req.auth!.user.uid) {
      res.status(403).json({ error: 'Forbidden: You may only accept agreements for your own vendor store.' });
      return;
    }

    const matchedVendor = state.vendors.find((v) => v.id === targetVendorId);
    const next = recordVendorAgreementAcceptance(state, {
      vendorId: targetVendorId,
      vendorName: String(matchedVendor?.name || body.vendorName || req.auth!.user.name),
      agreementVersion: String(body.agreementVersion || '2026.1'),
      policyVersion: String(body.policyVersion || '2026.1'),
      declarationsAccepted: body.declarationsAccepted,
      finalConsentAccepted: true,
      verifiedIdentityRef: body.verifiedIdentityRef,
    });

    await setSettingValue(
      'vendor_acceptances',
      { items: next.vendorAcceptances || [] },
      req.auth!.user.uid
    );
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'vendor_marketplace',
      action: 'vendor_agreement_accepted',
      targetType: 'vendor',
      targetId: targetVendorId,
      reason: `Vendor accepted all 15+1 declarations (${String(body.agreementVersion || '2026.1')})`,
    });

    res.json({ ok: true, vendorAcceptances: next.vendorAcceptances });
  } catch (err) {
    console.error('Vendor agreement error:', err);
    res.status(500).json({ error: 'Could not record vendor agreement.' });
  }
});

const PatchVariationSchema = z.object({
  id: z.string().min(1).max(120),
  color: z.string().min(1).max(60),
  storage: z.string().max(60).optional(),
  ram: z.string().max(60).optional(),
  processor: z.string().max(120).optional(),
  screenSize: z.string().max(80).optional(),
  caseSize: z.string().max(60).optional(),
  bandSize: z.string().max(60).optional(),
  bandColor: z.string().max(60).optional(),
  connectivity: z.string().max(80).optional(),
  edition: z.string().max(80).optional(),
  graphics: z.string().max(120).optional(),
  keyboardLayout: z.string().max(80).optional(),
  grade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']),
  price: z.number().finite().positive().min(100).max(100_000_000),
  originalPrice: z.number().finite().positive().max(200_000_000).optional(),
  stockQuantity: z.number().int().min(0).max(1000),
  reservedQuantity: z.number().int().min(0).max(1000).optional(),
  soldQuantity: z.number().int().min(0).max(100_000).optional(),
  disabled: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  conditionSummary: z.string().max(600).optional(),
  images: z.array(z.string().min(1)).max(20).optional(),
  batteryHealth: z.number().min(0).max(100).optional(),
  batteryCycles: z.number().int().min(0).max(5000).optional(),
  disclosedFaults: z.array(z.string().max(300)).max(30).optional(),
  conditionDisclosures: z.array(z.string().max(300)).max(30).optional(),
  simStatus: z.string().max(120).optional(),
  unitLabel: z.string().max(120).optional(),
  specs: z.record(z.string(), z.string().max(300)).optional(),
  updatedAt: z.string().max(60).optional(),
});

const ListingUpdateSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  subcategory: z.string().max(80).optional(),
  price: z.number().finite().positive().min(100).max(100_000_000).optional(),
  stockQuantity: z.number().int().min(0).max(1000).optional(),
  totalStock: z.number().int().min(0).max(1000).optional(),
  status: z.enum(['Active', 'Paused', 'Pending Review', 'Draft', 'Sold', 'Archived']).optional(),
  cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']).optional(),
  disclosedFaults: z.array(z.string().max(300)).max(30).optional(),
  images: z.array(z.string().min(1)).max(20).optional(),
  colorImages: z.record(z.string(), z.array(z.string().min(1)).max(15)).optional(),
  variations: z.array(PatchVariationSchema).max(120).optional(),
  promoBadge: z.string().max(60).nullable().optional(),
  isCustomised: z.boolean().optional(),
  customisationSpec: z.record(z.string(), z.any()).optional(),
  isBodyReplaced: z.boolean().optional(),
  replacedBodySpec: z
    .object({
      hasReplacedBody: z.boolean().default(true),
      replacedComponents: z
        .array(z.enum(['front_frame', 'rear_housing', 'back_cover', 'full_body']))
        .min(1),
      partOrigin: z.enum(['Original', 'Aftermarket', 'Unknown']),
      evidenceAvailable: z.boolean().optional(),
      affectsStandardAccessoryFit: z.boolean().optional(),
      disclosureSummary: z.string().max(600).optional(),
      limitations: z.string().max(600).optional(),
    })
    .optional(),
  compatibilityProfile: z.record(z.string(), z.any()).optional(),
  categorySpecs: z.record(z.string(), z.string().max(300)).optional(),
  vendorSpecsOverride: z.record(z.string(), z.string().max(300)).optional(),
  screenSize: z.string().max(80).optional(),
  operatingSystem: z.string().max(80).optional(),
  processor: z.string().max(120).optional(),
  caseSize: z.string().max(60).optional(),
  connectivity: z.string().max(80).optional(),
  edition: z.string().max(80).optional(),
  modelYear: z.number().int().min(2005).max(2035).optional(),
  reason: z.string().max(400).optional(),
});

vendorsCatalogueRouter.patch('/vendor/listings/:id', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const existing = state.listings.find((l) => l.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaffManager && vendorScope !== existing.sellerId) {
      res.status(403).json({ error: 'Forbidden: Only the listing owner or Vendor Marketplace staff may edit this listing.' });
      return;
    }
    if (!isStaffManager && req.body?.sellerId && String(req.body.sellerId) !== existing.sellerId) {
      res.status(403).json({ error: 'Forbidden: Listing ownership cannot be reassigned.' });
      return;
    }

    const parsed = ListingUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid listing update payload.' });
      return;
    }

    const previousStock = existing.stockQuantity ?? existing.totalStock ?? 1;
    const prevVarById = new Map((existing.variations || []).map((v) => [v.id, v]));
    const nowIso = new Date().toISOString();
    const nextVariations = parsed.data.variations
      ? parsed.data.variations.map((v) => {
          const prevVar = prevVarById.get(v.id);
          const disabled = Boolean(v.disabled);
          const stockQuantity = Math.max(0, v.stockQuantity);
          return {
            ...v,
            disabled,
            stockQuantity,
            soldQuantity: v.soldQuantity ?? prevVar?.soldQuantity ?? 0,
            price: Math.round(v.price),
            originalPrice: v.originalPrice ? Math.round(v.originalPrice) : undefined,
            isAvailable: !disabled && (v.isAvailable ?? stockQuantity > 0),
            updatedAt: nowIso,
          };
        })
      : existing.variations;
    const nextStock = nextVariations && parsed.data.variations
      ? nextVariations.reduce(
          (sum, v) => sum + (v.disabled || v.isAvailable === false ? 0 : Math.max(0, v.stockQuantity)),
          0
        )
      : parsed.data.stockQuantity ?? parsed.data.totalStock ?? previousStock;

    const nextStatus =
      parsed.data.status ||
      (existing.status === 'Draft'
        ? 'Draft'
        : nextStock <= 0
        ? 'Sold'
        : existing.status === 'Sold'
        ? 'Active'
        : existing.status);

    if (
      parsed.data.subcategory !== undefined &&
      !isValidCategorySubcategoryAssignment(existing.category, parsed.data.subcategory)
    ) {
      res.status(400).json({
        error: `Subcategory "${parsed.data.subcategory}" is not valid for category "${existing.category}".`,
      });
      return;
    }

    const effectiveCustomised = parsed.data.isCustomised ?? existing.isCustomised;
    const effectiveTitle = parsed.data.title || existing.title;
    const effectiveSpec = parsed.data.customisationSpec ?? existing.customisationSpec;
    if (effectiveCustomised) {
      const honestyCheck = validateCustomisedDeviceIdentity({
        title: effectiveTitle,
        brand: existing.brand,
        model: existing.model,
        isCustomised: true,
        customisationSpec: effectiveSpec as any,
      });
      if (!honestyCheck.valid) {
        res.status(400).json({ error: honestyCheck.errors.join(' ') });
        return;
      }
    }

    const effectiveBodyReplaced =
      parsed.data.isBodyReplaced ??
      (parsed.data.replacedBodySpec?.hasReplacedBody ?? existing.isBodyReplaced);
    const effectiveBodySpec = parsed.data.replacedBodySpec ?? existing.replacedBodySpec;
    if (effectiveBodyReplaced) {
      if (!effectiveBodySpec?.replacedComponents?.length || !effectiveBodySpec?.partOrigin) {
        res.status(400).json({
          error: 'Replaced-body listings require replaced components and part origin (Original, Aftermarket, or Unknown).',
        });
        return;
      }
    }

    if (!isStaffManager && nextStatus === 'Active') {
      const vendorRecord = state.vendors.find((v) => v.id === existing.sellerId);
      if (!vendorRecord || vendorRecord.isSuspended) {
        res.status(403).json({ error: 'Suspended or unknown vendors cannot set listings to Active.' });
        return;
      }
      if (
        vendorRecord.verificationStatus !== 'Approved' ||
        vendorRecord.cacStatus !== 'approved' ||
        vendorRecord.repNinStatus === 'failed' ||
        vendorRecord.repLivenessStatus === 'failed' ||
        !vendorRecord.returnPolicy30DayAccepted
      ) {
        res.status(403).json({
          error:
            'Vendor application, CAC approval, and mandatory 30-day return confirmation must be active before setting listings to Active.',
        });
        return;
      }
    }

    const nextSubcategory =
      parsed.data.subcategory !== undefined
        ? parsed.data.subcategory.trim() || inferListingSubcategory({ ...existing, title: effectiveTitle })
        : existing.subcategory || inferListingSubcategory({ ...existing, title: effectiveTitle });

    const inStockVarPrices = (nextVariations || [])
      .filter((v) => !v.disabled && v.isAvailable !== false && v.stockQuantity > 0 && v.price > 0)
      .map((v) => v.price);
    const computedPriceFromVariations =
      parsed.data.variations && nextVariations?.length
        ? inStockVarPrices.length > 0
          ? Math.min(...inStockVarPrices)
          : Math.min(...nextVariations.map((v) => v.price))
        : undefined;

    const nextListing: DeviceListing = {
      ...existing,
      ...(parsed.data.title ? { title: parsed.data.title } : {}),
      subcategory: nextSubcategory,
      ...(parsed.data.cosmeticGrade ? { cosmeticGrade: parsed.data.cosmeticGrade } : {}),
      ...(computedPriceFromVariations !== undefined
        ? { price: Math.round(computedPriceFromVariations) }
        : parsed.data.price !== undefined
        ? { price: Math.round(parsed.data.price) }
        : {}),
      ...(parsed.data.disclosedFaults ? { disclosedFaults: parsed.data.disclosedFaults } : {}),
      ...(parsed.data.images ? { images: parsed.data.images } : {}),
      ...(parsed.data.colorImages ? { colorImages: parsed.data.colorImages } : {}),
      ...(parsed.data.variations ? { variations: nextVariations } : {}),
      ...(parsed.data.promoBadge !== undefined
        ? { promoBadge: (parsed.data.promoBadge || undefined) as any }
        : {}),
      ...(parsed.data.isCustomised !== undefined ? { isCustomised: parsed.data.isCustomised } : {}),
      ...(parsed.data.customisationSpec ? { customisationSpec: parsed.data.customisationSpec as any } : {}),
      ...(parsed.data.isBodyReplaced !== undefined ? { isBodyReplaced: parsed.data.isBodyReplaced } : {}),
      ...(parsed.data.replacedBodySpec
        ? {
            isBodyReplaced: parsed.data.isBodyReplaced ?? true,
            replacedBodySpec: { ...parsed.data.replacedBodySpec, hasReplacedBody: true },
          }
        : {}),
      ...(parsed.data.compatibilityProfile ? { compatibilityProfile: parsed.data.compatibilityProfile as any } : {}),
      ...(parsed.data.screenSize ? { screenSize: parsed.data.screenSize } : {}),
      ...(parsed.data.operatingSystem ? { operatingSystem: parsed.data.operatingSystem } : {}),
      ...(parsed.data.processor ? { processor: parsed.data.processor } : {}),
      ...(parsed.data.caseSize ? { caseSize: parsed.data.caseSize } : {}),
      ...(parsed.data.connectivity ? { connectivity: parsed.data.connectivity } : {}),
      ...(parsed.data.edition ? { edition: parsed.data.edition } : {}),
      ...(parsed.data.vendorSpecsOverride ? { vendorSpecsOverride: parsed.data.vendorSpecsOverride } : {}),
      ...(parsed.data.modelYear !== undefined ? { modelYear: parsed.data.modelYear } : {}),
      categorySpecs: buildAutoPopulatedCategorySpecs({
        category: existing.category,
        brand: existing.brand,
        model: existing.model,
        title: effectiveTitle,
        storage: existing.storage || existing.storageCapacity,
        ram: existing.ram,
        color: existing.color,
        modelYear: parsed.data.modelYear ?? existing.modelYear,
        yearMade: existing.yearMade,
        operatingSystem: parsed.data.operatingSystem ?? existing.operatingSystem,
        processor: parsed.data.processor ?? existing.processor,
        screenSize: parsed.data.screenSize ?? existing.screenSize,
        simStatus: existing.simStatus,
        isWifiOnly: existing.isWifiOnly,
        categorySpecs: {
          ...(existing.categorySpecs || {}),
          ...(parsed.data.categorySpecs || {}),
        },
      }),
      stockQuantity: nextStock,
      totalStock: nextStock,
      status: nextStatus,
      isSold: nextStatus !== 'Draft' && nextStock <= 0,
    };

    await upsertListingRecord(nextListing);
    await syncDeviceUnitsForListing(nextListing).catch((err) => {
      console.warn('syncDeviceUnitsForListing warning:', err);
    });
    if (nextListing.price !== existing.price) {
      await recordListingPriceChange({
        listingId: existing.id,
        previousPriceNaira: existing.price,
        newPriceNaira: nextListing.price,
        changedByUid: req.auth!.user.uid,
        reason: parsed.data.reason || 'Vendor/staff listing price adjustment',
      });
    }
    const variationDiffs = parsed.data.variations
      ? (nextVariations || [])
          .map((v) => {
            const prev = prevVarById.get(v.id);
            if (!prev) {
              return { variationId: v.id, change: 'added', stock: v.stockQuantity, price: v.price, disabled: Boolean(v.disabled) };
            }
            if (
              prev.stockQuantity !== v.stockQuantity ||
              prev.price !== v.price ||
              Boolean(prev.disabled) !== Boolean(v.disabled) ||
              prev.grade !== v.grade
            ) {
              return {
                variationId: v.id,
                change: 'updated',
                before: { stock: prev.stockQuantity, price: prev.price, disabled: Boolean(prev.disabled), grade: prev.grade },
                after: { stock: v.stockQuantity, price: v.price, disabled: Boolean(v.disabled), grade: v.grade },
              };
            }
            return null;
          })
          .filter(Boolean)
      : [];
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'vendor_marketplace',
      action: variationDiffs.length > 0 ? 'inventory_adjusted' : 'listing_updated',
      targetType: 'listing',
      targetId: existing.id,
      beforeState: {
        price: existing.price,
        stockQuantity: previousStock,
        status: existing.status,
      },
      afterState: {
        price: nextListing.price,
        stockQuantity: nextListing.stockQuantity,
        status: nextListing.status,
        ...(variationDiffs.length > 0 ? { variationDiffs } : {}),
      },
      reason: parsed.data.reason || 'Listing inventory or pricing updated.',
    });

    if (
      nextListing.price !== existing.price ||
      nextStock !== previousStock ||
      nextListing.status !== existing.status ||
      Boolean(parsed.data.variations)
    ) {
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'wishlist.listing_changed',
        idempotencyKey: `wl-chg-${existing.id}-${Date.now()}`,
        payload: {
          listingId: existing.id,
          previousPriceNaira: existing.price,
          previousStockQuantity: previousStock,
        },
        maxAttempts: 3,
      });
      await processJobQueueTick({ queueName: 'default', limit: 10 });
    }

    res.json({ ok: true, listing: nextListing });
  } catch (err) {
    console.error('Listing patch error:', err);
    res.status(500).json({ error: 'Failed to update listing.' });
  }
});

vendorsCatalogueRouter.post(
  '/admin/vendors/:id/verify',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      const body = req.body || {};
      const decision = (body.decision || 'Approved') as 'Approved' | 'Rejected' | 'Needs Info';
      const suspendRequested = Boolean(body.suspendVendor);
      const state = await loadFullMarketplaceState();
      const targetVendor = state.vendors.find((v) => v.id === req.params.id);

      if (!targetVendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      if (suspendRequested) {
        const thresholds = await getMakerCheckerThresholds();
        const mcCheck = requiresMakerChecker({
          actionType: 'vendor_suspend',
          thresholds,
        });
        if (mcCheck.required) {
          const approval = await createMakerCheckerApproval({
            actionType: 'vendor_suspend',
            department: 'vendor_marketplace',
            targetType: 'vendor',
            targetId: targetVendor.id,
            makerUid: req.auth!.user.uid,
            makerName: req.auth!.user.name,
            makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
            beforeState: {
              vendorId: targetVendor.id,
              name: targetVendor.name,
              isSuspended: Boolean(targetVendor.isSuspended),
              verificationStatus: targetVendor.verificationStatus,
            },
            afterState: {
              vendorId: targetVendor.id,
              name: targetVendor.name,
              isSuspended: true,
              verificationStatus: 'Rejected',
            },
            reason: String(body.notes || 'High-risk vendor suspension requested.'),
            supportingData: {
              vendorNumber: targetVendor.vendorNumber,
              state: targetVendor.state,
            },
          });

          res.status(202).json({
            ok: true,
            queuedForApproval: true,
            approval,
            message: 'Vendor suspension queued for second Checker approval.',
          });
          return;
        }
      }

      if (decision === 'Approved') {
        const cacNum = String(targetVendor.cacNumber || '').trim();
        if (targetVendor.businessType === 'individual' || cacNum.length < 4) {
          res.status(400).json({
            error:
              'CAC-only business policy: Vendors must have a registered_business profile and valid CAC number before approval.',
          });
          return;
        }
        if (targetVendor.repNinStatus === 'failed' || targetVendor.repLivenessStatus === 'failed') {
          res.status(400).json({
            error:
              'Representative identity check is currently flagged as failed. Resolve or clear the check before approval.',
          });
          return;
        }
        if (!targetVendor.returnPolicy30DayAccepted) {
          res.status(400).json({
            error:
              'Mandatory 30-day return policy confirmation is required before approving this vendor store.',
          });
          return;
        }
      }

      const nextState = adminReviewVendorVerification(state, {
        vendorId: req.params.id,
        decision,
        identityStatus: body.identityStatus,
        socialStatus: body.socialStatus,
        notes: body.notes ? String(body.notes) : undefined,
        adminName: req.auth!.user.name,
      });

      const baseUpdatedVendor = nextState.vendors.find((v) => v.id === req.params.id);
      const updatedVendor = baseUpdatedVendor
        ? {
            ...baseUpdatedVendor,
            cacStatus: (decision === 'Approved'
              ? 'approved'
              : decision === 'Rejected'
              ? 'rejected'
              : 'needs_info') as 'approved' | 'rejected' | 'needs_info',
            cacVerifiedAt:
              decision === 'Approved'
                ? new Date().toISOString()
                : baseUpdatedVendor.cacVerifiedAt ?? null,
            lastVerificationNotes: body.notes
              ? String(body.notes)
              : baseUpdatedVendor.lastVerificationNotes ?? null,
          }
        : undefined;
      if (updatedVendor) {
        await upsertVendorRecord(updatedVendor);
      }
      await setSettingValue(
        'pending_seller_state',
        nextState.pendingSellerState as unknown as Record<string, unknown>,
        req.auth!.user.uid
      );

      // Update sellerVerified on vendor's listings when Verified Vendor status changes
      for (const l of nextState.listings.filter((item) => item.sellerId === req.params.id)) {
        await upsertListingRecord(l);
      }

      await recordVendorVerificationEvent({
        vendorId: req.params.id,
        eventType: 'vendor_verification_reviewed',
        decision,
        actorUid: req.auth!.user.uid,
        notes: body.notes ? String(body.notes) : `Vendor verification updated to ${decision}`,
        metadata: {
          identityStatus: updatedVendor?.identityVerificationStatus,
          socialStatus: updatedVendor?.socialVerificationStatus,
        },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: 'vendor_verification_reviewed',
        targetType: 'vendor',
        targetId: req.params.id,
        beforeState: {
          verificationStatus: targetVendor.verificationStatus,
          verificationBadge: targetVendor.verificationBadge,
        },
        afterState: {
          verificationStatus: updatedVendor?.verificationStatus,
          verificationBadge: updatedVendor?.verificationBadge,
        },
        reason: String(body.notes || `Vendor verification updated to ${decision}`),
      });

      const targetVendorUid = resolveVendorOwnerUidFromState(
        req.params.id,
        nextState.vendors as any
      );
      await insertNotificationIdempotent({
        recipientUid: targetVendorUid,
        recipientRole: 'vendor',
        title: `Store verification update: ${decision}`,
        message:
          decision === 'Approved'
            ? 'Your UrPlug store verification has been approved. Verified Storefront signals are now live for buyers.'
            : String(body.notes || `UrPlug Compliance updated your verification status to ${decision}.`),
        type: 'verification',
        category: 'verification',
        vendorId: req.params.id,
        actionLabel: 'View Store Status',
        dedupKey: `vnd-verify-${req.params.id}-${decision}-${Date.now()}`,
      });

      res.json({
        ok: true,
        vendors: nextState.vendors.map((v) => sanitizeVendorSensitiveFields(v, false)),
        pendingSellerState: nextState.pendingSellerState,
      });
    } catch (err) {
      console.error('Vendor verification error:', err);
      res.status(500).json({ error: 'Unable to update vendor verification status.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/vendors/:id/sensitive-reveal',
  requireStaffScope('vendor_marketplace', 'viewSensitive'),
  async (req, res) => {
    try {
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 8) {
        res.status(400).json({
          error: 'An explicit operational justification (at least 8 characters) is required to view sensitive KYC/bank data.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(vendorsTable)
        .where(eq(vendorsTable.id, req.params.id))
        .limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      const v = rows[0];
      await recordVendorVerificationAccessLog({
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        vendorId: v.id,
        accessType: 'kyc_bank_reveal',
        reason,
        accessedFields: ['kycDocuments', 'payoutBankAccount'],
      });
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: 'sensitive_kyc_bank_revealed',
        targetType: 'vendor',
        targetId: v.id,
        reason,
      });

      res.json({
        ok: true,
        vendorId: v.id,
        vendorNumber: v.vendorNumber,
        kycDocuments: v.kycDocuments,
        payoutBankAccount: v.payoutBank,
        loggedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Sensitive reveal error:', err);
      res.status(500).json({ error: 'Failed to retrieve sensitive vendor documents.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/vendors/:id/social-reveal',
  requireStaffScope('vendor_marketplace', 'viewSensitive'),
  async (req, res) => {
    try {
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 8) {
        res.status(400).json({
          error: 'Provide an explicit operational justification (at least 8 characters) to view private vendor social media links.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(vendorsTable)
        .where(eq(vendorsTable.id, req.params.id))
        .limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      const v = rows[0];
      const payloadLinks = ((v.payload as Record<string, any>)?.socialLinks || []) as any[];
      const normalizedSocialVerifications = await getVendorSocialLinksForStaff(v.id);

      await recordVendorVerificationAccessLog({
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        vendorId: v.id,
        accessType: 'social_links_reveal',
        reason,
        accessedFields: ['socialLinks', 'vendorSocialVerifications'],
      });
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: 'vendor_social_links_revealed',
        targetType: 'vendor',
        targetId: v.id,
        reason,
      });

      res.json({
        ok: true,
        vendorId: v.id,
        vendorNumber: v.vendorNumber,
        socialVerificationStatus: v.socialVerificationStatus,
        socialLinks: payloadLinks,
        normalizedSocialVerifications,
        loggedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Social reveal error:', err);
      res.status(500).json({ error: 'Failed to retrieve private vendor social verification links.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/listings/:id/moderation',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const target = state.listings.find((l) => l.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Listing not found.' });
        return;
      }

      const body = req.body || {};
      const nextListing: DeviceListing = {
        ...target,
        // Keep verification signals strictly distinct: Verified Vendor vs Origin Verified (UrPlug does not physically inspect devices)
        ...(body.originEvidenceReviewed !== undefined
          ? {
              originEvidenceReviewed: Boolean(body.originEvidenceReviewed),
              foreignUsedStatus: body.originEvidenceReviewed
                ? 'Verified Foreign-Used'
                : 'Under Review',
            }
          : {}),
        ...(body.status ? { status: body.status } : {}),
        ...(body.rejectionReason !== undefined
          ? { rejectionReason: String(body.rejectionReason) }
          : {}),
      };

      await upsertListingRecord(nextListing);
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: 'listing_moderation_updated',
        targetType: 'listing',
        targetId: target.id,
        beforeState: {
          status: target.status,
          originEvidenceReviewed: Boolean(target.originEvidenceReviewed),
        },
        afterState: {
          status: nextListing.status,
          originEvidenceReviewed: Boolean(nextListing.originEvidenceReviewed),
        },
        reason: String(body.reason || 'Catalogue verification & moderation update'),
      });

      const vendorOwnerUid = resolveVendorOwnerUidFromState(
        target.sellerId,
        state.vendors as any
      );
      await insertNotificationIdempotent({
        recipientUid: vendorOwnerUid,
        recipientRole: 'vendor',
        title: `Catalogue review: ${target.title}`,
        message:
          nextListing.status === 'Active'
            ? `Your listing "${target.title}" is Active${nextListing.originEvidenceReviewed ? ' with Origin Evidence Reviewed' : ''}.`
            : `Listing "${target.title}" status updated to ${nextListing.status}.${nextListing.rejectionReason ? ` Note: ${nextListing.rejectionReason}` : ''}`,
        type: 'verification',
        category: 'verification',
        listingId: target.id,
        vendorId: target.sellerId,
        actionLabel: 'Manage Listing',
        dedupKey: `lst-mod-${target.id}-${nextListing.status}-${Date.now()}`,
      });

      if (nextListing.status !== target.status && nextListing.status === 'Active') {
        await jobQueue.enqueue({
          queueName: 'default',
          jobType: 'wishlist.listing_changed',
          idempotencyKey: `wl-mod-${target.id}-${Date.now()}`,
          payload: {
            listingId: target.id,
            previousPriceNaira: target.price,
            previousStockQuantity: 0,
          },
          maxAttempts: 3,
        });
        void processJobQueueTick({ queueName: 'default', limit: 10 }).catch(() => {});
      }

      res.json({ ok: true, listing: sanitizeListingForPublic(nextListing, true) });
    } catch (err) {
      console.error('Listing moderation error:', err);
      res.status(500).json({ error: 'Unable to update listing verification flags.' });
    }
  }
);

// ========== DEVICE COMPATIBLE ACCESSORIES ENGINE & VENDOR LINKING ==========

vendorsCatalogueRouter.get('/listings/:id/compatible-accessories', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const deviceListing = state.listings.find((l) => l.id === req.params.id);
    if (!deviceListing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const linkRows = await db
      .select()
      .from(listingAccessoryLinks)
      .where(eq(listingAccessoryLinks.deviceListingId, deviceListing.id));

    const explicitLinks = linkRows.map((row) => ({
      id: row.id,
      deviceListingId: row.deviceListingId,
      accessoryListingId: row.accessoryListingId,
      vendorId: row.vendorId,
      compatibilityNote: row.compatibilityNotes || '',
      isActive: !row.disabledByAdmin && Boolean(row.verifiedCompatibility),
      disabledByAdmin: Boolean(row.disabledByAdmin),
    }));

    const accessories = matchCompatibleAccessoriesPure({
      deviceListing,
      allListings: state.listings,
      vendors: state.vendors,
      explicitLinks,
      limit: 12,
    }).map((item) => ({
      ...item,
      listing: sanitizeListingForPublic(item.listing),
    }));

    res.json({
      ok: true,
      deviceListingId: deviceListing.id,
      accessories,
    });
  } catch (err) {
    console.error('Compatible accessories lookup error:', err);
    res.status(500).json({ error: 'Unable to load compatible accessories right now.' });
  }
});

vendorsCatalogueRouter.post(
  '/vendor/listings/:id/compatible-accessories',
  requireAuth(),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        accessoryListingId: z.string().min(1).max(120),
        compatibilityNotes: z.string().trim().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid accessoryListingId is required.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const device = state.listings.find((l) => l.id === req.params.id);
      const accessory = state.listings.find((l) => l.id === parsed.data.accessoryListingId);
      if (!device || !accessory) {
        res.status(404).json({ error: 'Device or accessory listing not found.' });
        return;
      }
      if (device.id === accessory.id) {
        res.status(400).json({ error: 'A listing cannot be linked as an accessory to itself.' });
        return;
      }

      const vendorScope = resolveVendorOwnerIdForUser(
        req.auth!.user,
        req.auth!.staffProfile,
        state.vendors
      );
      const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
      if (!isStaff && vendorScope !== device.sellerId) {
        res.status(403).json({
          error: 'Forbidden: Only the owning vendor may link accessories to this device listing.',
        });
        return;
      }
      if (accessory.sellerId !== device.sellerId) {
        res.status(403).json({
          error:
            'Forbidden: Cross-vendor accessory linking is blocked. Both listings must belong to the same vendor store.',
        });
        return;
      }

      const validAccCategories = new Set(['accessories', 'computer_accessories', 'audio']);
      if (!validAccCategories.has(accessory.category)) {
        res.status(400).json({
          error: 'Only accessory or audio listings can be linked under Complete Your Setup.',
        });
        return;
      }

      const linkId = `lal-${device.id}-${accessory.id}`.slice(0, 110);
      const existingRows = await db
        .select()
        .from(listingAccessoryLinks)
        .where(
          and(
            eq(listingAccessoryLinks.deviceListingId, device.id),
            eq(listingAccessoryLinks.accessoryListingId, accessory.id)
          )
        )
        .limit(1);

      const finalId = existingRows[0]?.id || linkId || `lal-${crypto.randomUUID().slice(0, 12)}`;
      if (existingRows[0]) {
        await db
          .update(listingAccessoryLinks)
          .set({
            compatibilityNotes: parsed.data.compatibilityNotes,
            accessoryType: accessory.subcategory || accessory.category,
            verifiedCompatibility: true,
            updatedAt: new Date(),
          })
          .where(eq(listingAccessoryLinks.id, finalId));
      } else {
        await db.insert(listingAccessoryLinks).values({
          id: finalId,
          deviceListingId: device.id,
          accessoryListingId: accessory.id,
          vendorId: device.sellerId,
          accessoryType: accessory.subcategory || accessory.category,
          compatibilityNotes: parsed.data.compatibilityNotes,
          verifiedCompatibility: true,
          disabledByAdmin: false,
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        actorType: isStaff ? 'staff' : 'vendor',
        department: 'vendor_marketplace',
        action: 'compatible_accessory_linked',
        targetType: 'listing_accessory_link',
        targetId: finalId,
        afterState: {
          deviceListingId: device.id,
          accessoryListingId: accessory.id,
          vendorId: device.sellerId,
        },
        reason: parsed.data.compatibilityNotes || 'Vendor linked compatible same-store accessory.',
      });

      res.status(201).json({
        ok: true,
        link: {
          id: finalId,
          deviceListingId: device.id,
          accessoryListingId: accessory.id,
          vendorId: device.sellerId,
          compatibilityNotes: parsed.data.compatibilityNotes,
        },
      });
    } catch (err) {
      console.error('Link compatible accessory error:', err);
      res.status(500).json({ error: 'Unable to link compatible accessory.' });
    }
  }
);

vendorsCatalogueRouter.delete(
  '/vendor/listings/:id/compatible-accessories/:linkId',
  requireAuth(),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const state = await loadFullMarketplaceState();
      const rows = await db
        .select()
        .from(listingAccessoryLinks)
        .where(eq(listingAccessoryLinks.id, req.params.linkId))
        .limit(1);
      const link = rows[0];
      if (!link || link.deviceListingId !== req.params.id) {
        res.status(404).json({ error: 'Accessory link not found.' });
        return;
      }

      const vendorScope = resolveVendorOwnerIdForUser(
        req.auth!.user,
        req.auth!.staffProfile,
        state.vendors
      );
      const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
      if (!isStaff && vendorScope !== link.vendorId) {
        res.status(403).json({ error: 'Forbidden: Only the owning vendor may unlink this accessory.' });
        return;
      }

      await db.delete(listingAccessoryLinks).where(eq(listingAccessoryLinks.id, link.id));
      res.json({ ok: true, deletedId: link.id });
    } catch (err) {
      console.error('Delete accessory link error:', err);
      res.status(500).json({ error: 'Unable to remove accessory link.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/compatibility/:linkId/moderate',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        disabled: z.boolean(),
        reason: z.string().trim().min(5).max(800),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide disabled flag and moderation reason (5+ chars).' });
        return;
      }

      const rows = await db
        .select()
        .from(listingAccessoryLinks)
        .where(eq(listingAccessoryLinks.id, req.params.linkId))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Compatibility link not found.' });
        return;
      }

      const [updated] = await db
        .update(listingAccessoryLinks)
        .set({
          disabledByAdmin: parsed.data.disabled,
          adminNote: parsed.data.reason,
          updatedAt: new Date(),
        })
        .where(eq(listingAccessoryLinks.id, existing.id))
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: parsed.data.disabled ? 'compatibility_link_disabled' : 'compatibility_link_enabled',
        targetType: 'listing_accessory_link',
        targetId: existing.id,
        beforeState: { disabledByAdmin: existing.disabledByAdmin },
        afterState: { disabledByAdmin: parsed.data.disabled },
        reason: parsed.data.reason,
      });

      res.json({ ok: true, link: updated });
    } catch (err) {
      console.error('Moderate compatibility link error:', err);
      res.status(500).json({ error: 'Unable to moderate compatibility link.' });
    }
  }
);

// ========== SERIALIZED DEVICE UNITS (IMEI / SERIAL ENCRYPTION & ACTUAL PHOTO ENFORCEMENT) ==========

vendorsCatalogueRouter.get('/vendor/listings/:id/units', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'view');
    if (!isStaff && vendorScope !== listing.sellerId) {
      res.status(403).json({ error: 'Forbidden: You may only inspect serialized units for your own store.' });
      return;
    }

    const rows = await db
      .select()
      .from(deviceUnitsTable)
      .where(eq(deviceUnitsTable.listingId, listing.id));

    res.json({
      ok: true,
      listingId: listing.id,
      units: rows.map((u) => ({
        id: u.id,
        listingId: u.listingId,
        vendorId: u.vendorId,
        configurationKey: u.configurationKey,
        unitCode: u.unitCode,
        imeiMasked: maskImeiLast4(u.imeiLast4),
        imeiLast4: u.imeiLast4,
        storage: u.storage,
        ram: u.ram,
        color: u.color,
        cosmeticGrade: u.cosmeticGrade,
        unitPriceNaira: u.unitPriceNaira,
        batteryHealth: u.batteryHealth,
        batteryCycles: u.batteryCycles,
        functionalStatus: u.functionalStatus,
        simLockStatus: u.simLockStatus,
        biometricStatus: u.biometricStatus,
        screenOriginality: u.screenOriginality,
        disclosedFaults: u.disclosedFaults,
        unitPhotos: u.unitPhotos,
        hasActualPhotos: u.hasActualPhotos,
        unitStatus: u.unitStatus,
        reservedUntil: u.reservedUntil ? u.reservedUntil.toISOString() : null,
        allocatedOrderId: u.allocatedOrderId,
        conditionSummary: u.conditionSummary,
      })),
    });
  } catch (err) {
    console.error('List serialized device units error:', err);
    res.status(500).json({ error: 'Unable to load serialized units.' });
  }
});

const RegisterUnitSchema = z.object({
  id: z.string().max(120).optional(),
  configurationKey: z.string().max(120).optional().nullable(),
  imeiOrSerial: z.string().trim().min(6).max(64),
  storage: z.string().max(60).optional(),
  ram: z.string().max(60).optional(),
  color: z.string().max(60).optional(),
  cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']),
  unitPriceNaira: z.number().finite().positive(),
  batteryHealth: z.number().int().min(30).max(100).optional(),
  batteryCycles: z.number().int().min(0).max(5000).optional(),
  functionalStatus: z.string().max(100).optional().default('Fully Functional'),
  simLockStatus: z.string().max(100).optional().default('Unlocked'),
  biometricStatus: z.string().max(80).optional().default('Working'),
  screenOriginality: z.string().max(100).optional().default('Original, verified'),
  disclosedFaults: z.array(z.string().max(300)).max(20).optional().default([]),
  unitPhotos: z.array(z.string().min(1)).max(12).optional().default([]),
  conditionSummary: z.string().max(500).optional().default(''),
  targetStatus: z.enum(['available', 'draft']).optional().default('available'),
});

vendorsCatalogueRouter.post('/vendor/listings/:id/units', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaff && vendorScope !== listing.sellerId) {
      res.status(403).json({ error: 'Forbidden: Only the listing owner or staff may register serialized units.' });
      return;
    }

    const parsed = RegisterUnitSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid unit details and IMEI/Serial (6+ chars) are required.' });
      return;
    }

    const hasActualPhotos = parsed.data.unitPhotos.some((p) => isActualVendorPhotoUrlServer(p));
    if (parsed.data.targetStatus === 'available' && !hasActualPhotos) {
      res.status(400).json({
        error:
          'At least one actual vendor device photograph is required before marking a unit available/Active. Use targetStatus="draft" while photos are pending.',
      });
      return;
    }

    const imeiHash = hashImeiOrSerial(parsed.data.imeiOrSerial);
    const encryptedImei = encryptImeiOrSerial(parsed.data.imeiOrSerial);
    const imeiLast4 = extractImeiLast4(parsed.data.imeiOrSerial);
    const unitId = parsed.data.id || `du-${listing.id}-${crypto.randomUUID().slice(0, 8)}`;

    const dupRows = await db
      .select({ id: deviceUnitsTable.id })
      .from(deviceUnitsTable)
      .where(
        and(
          eq(deviceUnitsTable.vendorId, listing.sellerId),
          eq(deviceUnitsTable.imeiOrSerialHash, imeiHash)
        )
      )
      .limit(1);
    if (dupRows[0] && dupRows[0].id !== unitId) {
      res.status(409).json({
        error: 'A physical device unit with this IMEI/Serial number already exists in your store inventory.',
      });
      return;
    }

    const unitStatus = parsed.data.targetStatus === 'draft' ? 'archived' : 'available';
    await db
      .insert(deviceUnitsTable)
      .values({
        id: unitId,
        listingId: listing.id,
        vendorId: listing.sellerId,
        configurationKey: parsed.data.configurationKey || null,
        unitCode: unitId,
        imeiOrSerialHash: imeiHash,
        encryptedImei,
        imeiLast4,
        storage: parsed.data.storage || listing.storage || null,
        ram: parsed.data.ram || listing.ram || null,
        color: parsed.data.color || listing.color || null,
        cosmeticGrade: parsed.data.cosmeticGrade,
        unitPriceNaira: Math.round(parsed.data.unitPriceNaira),
        batteryHealth: parsed.data.batteryHealth ?? listing.batteryHealth ?? null,
        batteryCycles: parsed.data.batteryCycles ?? null,
        functionalStatus: parsed.data.functionalStatus,
        simLockStatus: parsed.data.simLockStatus,
        biometricStatus: parsed.data.biometricStatus,
        screenOriginality: parsed.data.screenOriginality,
        disclosedFaults: parsed.data.disclosedFaults,
        unitPhotos: parsed.data.unitPhotos,
        hasActualPhotos,
        unitStatus,
        conditionSummary: parsed.data.conditionSummary,
      })
      .onConflictDoUpdate({
        target: deviceUnitsTable.id,
        set: {
          configurationKey: parsed.data.configurationKey || null,
          imeiOrSerialHash: imeiHash,
          encryptedImei,
          imeiLast4,
          storage: parsed.data.storage || listing.storage || null,
          ram: parsed.data.ram || listing.ram || null,
          color: parsed.data.color || listing.color || null,
          cosmeticGrade: parsed.data.cosmeticGrade,
          unitPriceNaira: Math.round(parsed.data.unitPriceNaira),
          batteryHealth: parsed.data.batteryHealth ?? listing.batteryHealth ?? null,
          batteryCycles: parsed.data.batteryCycles ?? null,
          functionalStatus: parsed.data.functionalStatus,
          simLockStatus: parsed.data.simLockStatus,
          biometricStatus: parsed.data.biometricStatus,
          screenOriginality: parsed.data.screenOriginality,
          disclosedFaults: parsed.data.disclosedFaults,
          unitPhotos: parsed.data.unitPhotos,
          hasActualPhotos,
          unitStatus,
          conditionSummary: parsed.data.conditionSummary,
          updatedAt: new Date(),
        },
      });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'vendor_marketplace',
      action: 'device_unit_registered',
      targetType: 'device_unit',
      targetId: unitId,
      afterState: {
        listingId: listing.id,
        imeiLast4,
        hasActualPhotos,
        unitStatus,
      },
      reason: 'Vendor/staff registered serialized device unit with encrypted IMEI.',
    });

    res.status(201).json({
      ok: true,
      unit: {
        id: unitId,
        listingId: listing.id,
        imeiMasked: maskImeiLast4(imeiLast4),
        imeiLast4,
        hasActualPhotos,
        unitStatus,
      },
    });
  } catch (err) {
    console.error('Register serialized unit error:', err);
    res.status(500).json({ error: 'Unable to save serialized device unit.' });
  }
});

vendorsCatalogueRouter.post(
  '/vendor/listings/:id/units/:unitId/reveal-imei',
  requireAuth(),
  async (req, res) => {
    try {
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 8) {
        res.status(400).json({
          error: 'An operational justification (8+ chars) is required to decrypt a unit IMEI/Serial.',
        });
        return;
      }

      const state = await loadFullMarketplaceState();
      const listing = state.listings.find((l) => l.id === req.params.id);
      if (!listing) {
        res.status(404).json({ error: 'Listing not found.' });
        return;
      }

      const vendorScope = resolveVendorOwnerIdForUser(
        req.auth!.user,
        req.auth!.staffProfile,
        state.vendors
      );
      const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'viewSensitive');
      if (!isStaff && vendorScope !== listing.sellerId) {
        res.status(403).json({
          error: 'Forbidden: Only the owning vendor or authorized sensitive-access staff may decrypt IMEIs.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(deviceUnitsTable)
        .where(
          and(
            eq(deviceUnitsTable.id, req.params.unitId),
            eq(deviceUnitsTable.listingId, listing.id)
          )
        )
        .limit(1);

      const unit = rows[0];
      if (!unit) {
        res.status(404).json({ error: 'Serialized unit not found.' });
        return;
      }

      const plainImei = unit.encryptedImei ? decryptImeiOrSerial(unit.encryptedImei) : `****${unit.imeiLast4}`;
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        actorType: isStaff ? 'staff' : 'vendor',
        department: 'vendor_marketplace',
        action: 'device_unit_imei_revealed',
        targetType: 'device_unit',
        targetId: unit.id,
        reason,
      });

      res.json({
        ok: true,
        unitId: unit.id,
        imeiOrSerial: plainImei,
        imeiLast4: unit.imeiLast4,
        revealedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Reveal unit IMEI error:', err);
      res.status(500).json({ error: 'Unable to decrypt IMEI/Serial right now.' });
    }
  }
);

// ========== CENTRAL CATALOGUE MODELS & NON-BLOCKING PROVISIONAL GOVERNANCE ==========

function normalizeSearchTokens(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function serializeCatalogueModel(
  r: typeof catalogueModels.$inferSelect,
  extra?: {
    submittedByVendorName?: string | null;
    associatedListingsCount?: number;
  }
) {
  return {
    id: r.id,
    category: r.category,
    subcategory: r.subcategory,
    brand: r.brand,
    model: r.model,
    modelNumber: r.modelNumber,
    modelYear: r.modelYear ?? null,
    defaultSpecs: r.defaultSpecs || {},
    specifications: r.specifications || {},
    identifiers: r.identifiers || {},
    storageOptions: r.storageOptions || [],
    colorOptions: r.colorOptions || [],
    ramOptions: r.ramOptions || [],
    connectivityOptions: r.connectivityOptions || [],
    caseSizeOptions: r.caseSizeOptions || [],
    editionOptions: r.editionOptions || [],
    status: r.status || (r.isActive ? 'approved' : 'rejected'),
    submittedByVendorId: r.submittedByVendorId || null,
    submittedByVendorName: extra?.submittedByVendorName ?? null,
    submittedByUid: r.submittedByUid || null,
    sourceRequestId: r.sourceRequestId || null,
    mergedIntoModelId: r.mergedIntoModelId || null,
    rejectionReason: r.rejectionReason || null,
    reviewedByUid: r.reviewedByUid || null,
    reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    associatedListingsCount: extra?.associatedListingsCount ?? 0,
    isActive: r.isActive,
    createdByUid: r.createdByUid,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

vendorsCatalogueRouter.get('/catalogue/models', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rawQ = String(req.query.q || '').trim();
    const normalizedQ = normalizeSearchTokens(rawQ);
    const qCompact = normalizedQ.replace(/\s+/g, '');
    const qTokens = normalizedQ ? normalizedQ.split(/\s+/).filter(Boolean) : [];
    const category = req.query.category ? String(req.query.category).trim().toLowerCase() : '';
    const brand = req.query.brand ? String(req.query.brand).trim().toLowerCase() : '';

    const rows = await db
      .select()
      .from(catalogueModels)
      .where(eq(catalogueModels.isActive, true));

    const filtered = rows
      .filter((r) => {
        if (category) {
          const rCat = r.category.toLowerCase();
          if (category === 'accessories') {
            if (rCat !== 'accessories' && rCat !== 'computer_accessories') return false;
          } else if (rCat !== category) {
            return false;
          }
        }
        if (brand && r.brand.toLowerCase() !== brand) return false;
        if (qTokens.length > 0) {
          const rawHay = `${r.brand} ${r.model} ${r.modelNumber || ''} ${r.category} ${r.subcategory || ''}`;
          const normHay = normalizeSearchTokens(rawHay);
          const compactHay = normHay.replace(/\s+/g, '');
          const tokenHit = qTokens.every((tok) => normHay.includes(tok));
          const compactHit = Boolean(qCompact) && compactHay.includes(qCompact);
          if (!tokenHit && !compactHit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rank = (s?: string) => (s === 'approved' ? 0 : s === 'provisional' ? 1 : 2);
        const diff = rank(a.status) - rank(b.status);
        if (diff !== 0) return diff;
        return `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`);
      })
      .map((r) => serializeCatalogueModel(r));

    res.json({ ok: true, models: filtered });
  } catch (err) {
    console.error('List catalogue models error:', err);
    res.status(500).json({ error: 'Unable to load central catalogue models.' });
  }
});

vendorsCatalogueRouter.get(
  '/admin/catalogue-models',
  requireStaffScope('vendor_marketplace', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const statusFilter = req.query.status ? String(req.query.status).trim().toLowerCase() : '';
      const categoryFilter = req.query.category ? String(req.query.category).trim().toLowerCase() : '';
      const q = normalizeSearchTokens(String(req.query.q || ''));

      const [modelRows, requestRows, state] = await Promise.all([
        db.select().from(catalogueModels).orderBy(desc(catalogueModels.updatedAt)),
        db.select().from(catalogueModelRequests).orderBy(desc(catalogueModelRequests.createdAt)),
        loadFullMarketplaceState(),
      ]);

      const vendorNameMap = new Map(state.vendors.map((v) => [v.id, v.name]));
      const listingCountMap = new Map<string, number>();
      for (const l of state.listings) {
        const cmId = (l as unknown as { catalogueModelId?: string }).catalogueModelId;
        if (cmId) {
          listingCountMap.set(cmId, (listingCountMap.get(cmId) || 0) + 1);
        }
      }

      const filteredModels = modelRows
        .filter((r) => {
          if (statusFilter && (r.status || 'approved').toLowerCase() !== statusFilter) return false;
          if (categoryFilter && r.category.toLowerCase() !== categoryFilter) return false;
          if (q) {
            const hay = normalizeSearchTokens(`${r.brand} ${r.model} ${r.subcategory || ''} ${r.category}`);
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((r) =>
          serializeCatalogueModel(r, {
            submittedByVendorName: r.submittedByVendorId
              ? vendorNameMap.get(r.submittedByVendorId) || null
              : null,
            associatedListingsCount: listingCountMap.get(r.id) || 0,
          })
        );

      res.json({
        ok: true,
        models: filteredModels,
        requests: requestRows.map((r) => ({
          ...r,
          vendorName: vendorNameMap.get(r.vendorId) || r.vendorId,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin list catalogue models error:', err);
      res.status(500).json({ error: 'Unable to load central catalogue governance records.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/catalogue-models',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        category: z.string().trim().min(2).max(60),
        subcategory: z.string().trim().max(80).optional().nullable(),
        brand: z.string().trim().min(1).max(80),
        model: z.string().trim().min(1).max(120),
        modelNumber: z.string().trim().max(80).optional().nullable(),
        modelYear: z.number().int().min(1995).max(2035).optional().nullable(),
        defaultSpecs: z.record(z.string(), z.any()).optional().default({}),
        specifications: z.record(z.string(), z.any()).optional().default({}),
        identifiers: z.record(z.string(), z.any()).optional().default({}),
        storageOptions: z.array(z.string()).optional().default([]),
        colorOptions: z.array(z.string()).optional().default([]),
        ramOptions: z.array(z.string()).optional().default([]),
        connectivityOptions: z.array(z.string()).optional().default([]),
        caseSizeOptions: z.array(z.string()).optional().default([]),
        editionOptions: z.array(z.string()).optional().default([]),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid catalogue model payload.' });
        return;
      }
      const id = `cm-${parsed.data.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${parsed.data.model.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomUUID().slice(0, 4)}`;
      const [row] = await db
        .insert(catalogueModels)
        .values({
          id,
          category: parsed.data.category,
          subcategory: parsed.data.subcategory || null,
          brand: parsed.data.brand,
          model: parsed.data.model,
          modelNumber: parsed.data.modelNumber || null,
          modelYear: parsed.data.modelYear ?? null,
          defaultSpecs: parsed.data.defaultSpecs,
          specifications: parsed.data.specifications,
          identifiers: parsed.data.identifiers,
          storageOptions: parsed.data.storageOptions,
          colorOptions: parsed.data.colorOptions,
          ramOptions: parsed.data.ramOptions,
          connectivityOptions: parsed.data.connectivityOptions,
          caseSizeOptions: parsed.data.caseSizeOptions,
          editionOptions: parsed.data.editionOptions,
          status: 'approved',
          reviewedByUid: req.auth!.user.uid,
          reviewedAt: new Date(),
          isActive: true,
          createdByUid: req.auth!.user.uid,
        })
        .returning();
      res.status(201).json({ ok: true, model: serializeCatalogueModel(row) });
    } catch (err) {
      console.error('Create admin catalogue model error:', err);
      res.status(500).json({ error: 'Unable to create catalogue model.' });
    }
  }
);

vendorsCatalogueRouter.patch(
  '/admin/catalogue-models/:id',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        brand: z.string().trim().min(1).max(80).optional(),
        model: z.string().trim().min(1).max(120).optional(),
        category: z.string().trim().min(2).max(60).optional(),
        subcategory: z.string().trim().max(80).optional().nullable(),
        modelNumber: z.string().trim().max(80).optional().nullable(),
        modelYear: z.number().int().min(1995).max(2035).optional().nullable(),
        defaultSpecs: z.record(z.string(), z.any()).optional(),
        specifications: z.record(z.string(), z.any()).optional(),
        identifiers: z.record(z.string(), z.any()).optional(),
        storageOptions: z.array(z.string()).optional(),
        colorOptions: z.array(z.string()).optional(),
        ramOptions: z.array(z.string()).optional(),
        connectivityOptions: z.array(z.string()).optional(),
        caseSizeOptions: z.array(z.string()).optional(),
        editionOptions: z.array(z.string()).optional(),
        status: z.enum(['approved', 'provisional', 'rejected', 'merged']).optional(),
        rejectionReason: z.string().trim().max(500).optional().nullable(),
        isActive: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid catalogue model update.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(catalogueModels)
        .where(eq(catalogueModels.id, req.params.id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Catalogue model not found.' });
        return;
      }

      const nextStatus = parsed.data.status ?? existing.status;
      const nextIsActive =
        parsed.data.isActive !== undefined
          ? parsed.data.isActive
          : nextStatus === 'rejected' || nextStatus === 'merged'
          ? false
          : true;

      const [updated] = await db
        .update(catalogueModels)
        .set({
          ...(parsed.data.brand !== undefined ? { brand: parsed.data.brand } : {}),
          ...(parsed.data.model !== undefined ? { model: parsed.data.model } : {}),
          ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
          ...(parsed.data.subcategory !== undefined ? { subcategory: parsed.data.subcategory } : {}),
          ...(parsed.data.modelNumber !== undefined ? { modelNumber: parsed.data.modelNumber } : {}),
          ...(parsed.data.modelYear !== undefined ? { modelYear: parsed.data.modelYear } : {}),
          ...(parsed.data.defaultSpecs !== undefined ? { defaultSpecs: parsed.data.defaultSpecs } : {}),
          ...(parsed.data.specifications !== undefined ? { specifications: parsed.data.specifications } : {}),
          ...(parsed.data.identifiers !== undefined ? { identifiers: parsed.data.identifiers } : {}),
          ...(parsed.data.storageOptions !== undefined ? { storageOptions: parsed.data.storageOptions } : {}),
          ...(parsed.data.colorOptions !== undefined ? { colorOptions: parsed.data.colorOptions } : {}),
          ...(parsed.data.ramOptions !== undefined ? { ramOptions: parsed.data.ramOptions } : {}),
          ...(parsed.data.connectivityOptions !== undefined
            ? { connectivityOptions: parsed.data.connectivityOptions }
            : {}),
          ...(parsed.data.caseSizeOptions !== undefined ? { caseSizeOptions: parsed.data.caseSizeOptions } : {}),
          ...(parsed.data.editionOptions !== undefined ? { editionOptions: parsed.data.editionOptions } : {}),
          ...(parsed.data.status !== undefined
            ? {
                status: parsed.data.status,
                reviewedByUid: req.auth!.user.uid,
                reviewedAt: new Date(),
              }
            : {}),
          ...(parsed.data.rejectionReason !== undefined
            ? { rejectionReason: parsed.data.rejectionReason }
            : {}),
          isActive: nextIsActive,
          updatedAt: new Date(),
        })
        .where(eq(catalogueModels.id, req.params.id))
        .returning();

      if (parsed.data.status === 'rejected' && existing.sourceRequestId) {
        await db
          .update(catalogueModelRequests)
          .set({
            status: 'rejected',
            reviewedByUid: req.auth!.user.uid,
            reviewNotes: parsed.data.rejectionReason || 'Catalogue model rejected during review.',
            updatedAt: new Date(),
          })
          .where(eq(catalogueModelRequests.id, existing.sourceRequestId));
      } else if (parsed.data.status === 'approved' && existing.sourceRequestId) {
        await db
          .update(catalogueModelRequests)
          .set({
            status: 'approved',
            reviewedByUid: req.auth!.user.uid,
            approvedCatalogueModelId: existing.id,
            updatedAt: new Date(),
          })
          .where(eq(catalogueModelRequests.id, existing.sourceRequestId));
      }

      if (parsed.data.status === 'rejected' && existing.submittedByUid) {
        await insertNotificationIdempotent({
          recipientUid: existing.submittedByUid,
          recipientRole: 'vendor',
          title: `Catalogue Model Needs Correction: ${existing.brand} ${existing.model}`,
          message: `Your submitted model "${existing.brand} ${existing.model}" was rejected for the central catalogue (${parsed.data.rejectionReason || 'please verify model spelling and details'}). Your live listings remain safe—please re-link them or update details.`,
          type: 'store',
          category: 'store_update',
          actionLabel: 'Review Seller Dashboard',
          dedupKey: `cm-reject-${existing.id}-${Date.now()}`,
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: 'catalogue_model_updated',
        targetType: 'catalogue_model',
        targetId: updated.id,
        beforeState: {
          brand: existing.brand,
          model: existing.model,
          status: existing.status,
          isActive: existing.isActive,
        },
        afterState: {
          brand: updated.brand,
          model: updated.model,
          status: updated.status,
          isActive: updated.isActive,
        },
        reason: parsed.data.rejectionReason || 'Admin updated central catalogue model metadata.',
      });

      res.json({ ok: true, model: serializeCatalogueModel(updated) });
    } catch (err) {
      console.error('Update admin catalogue model error:', err);
      res.status(500).json({ error: 'Unable to update catalogue model.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/catalogue-models/:id/merge',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        targetModelId: z.string().trim().min(2).max(160),
        reason: z.string().trim().max(500).optional().default('Merged duplicate catalogue model.'),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide a targetModelId to merge into.' });
        return;
      }

      const sourceModelId = req.params.id;
      const targetModelId = parsed.data.targetModelId;
      if (sourceModelId === targetModelId) {
        res.status(400).json({ error: 'Cannot merge a catalogue model into itself.' });
        return;
      }

      const [sourceModel, targetModel] = await Promise.all([
        db.select().from(catalogueModels).where(eq(catalogueModels.id, sourceModelId)).limit(1),
        db.select().from(catalogueModels).where(eq(catalogueModels.id, targetModelId)).limit(1),
      ]);

      if (!sourceModel[0] || !targetModel[0]) {
        res.status(404).json({ error: 'Source or target catalogue model was not found.' });
        return;
      }
      if (!targetModel[0].isActive) {
        res.status(400).json({ error: 'Target catalogue model must be active before merging into it.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const affectedListings = state.listings.filter(
        (l) => (l as unknown as { catalogueModelId?: string }).catalogueModelId === sourceModelId
      );

      let updatedUnitsCount = 0;
      await withDbTransaction(async () => {
        const unitRows = await db
          .update(deviceUnitsTable)
          .set({
            catalogueModelId: targetModel[0].id,
            updatedAt: new Date(),
          })
          .where(eq(deviceUnitsTable.catalogueModelId, sourceModelId))
          .returning({ id: deviceUnitsTable.id });
        updatedUnitsCount = unitRows.length;

        for (const listing of affectedListings) {
          const nextListing = {
            ...listing,
            catalogueModelId: targetModel[0].id,
            brand: targetModel[0].brand,
            model: targetModel[0].model,
          } as DeviceListing;
          await upsertListingRecord(nextListing);
        }

        await db
          .update(catalogueModels)
          .set({
            status: 'merged',
            isActive: false,
            mergedIntoModelId: targetModel[0].id,
            reviewedByUid: req.auth!.user.uid,
            reviewedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(catalogueModels.id, sourceModelId));

        await db
          .update(catalogueModelRequests)
          .set({
            status: 'merged',
            mergedIntoModelId: targetModel[0].id,
            approvedCatalogueModelId: targetModel[0].id,
            reviewedByUid: req.auth!.user.uid,
            reviewNotes: parsed.data.reason,
            updatedAt: new Date(),
          })
          .where(eq(catalogueModelRequests.provisionalModelId, sourceModelId));
      });

      if (sourceModel[0].submittedByUid) {
        await insertNotificationIdempotent({
          recipientUid: sourceModel[0].submittedByUid,
          recipientRole: 'vendor',
          title: `Catalogue Model Standardized: ${targetModel[0].brand} ${targetModel[0].model}`,
          message: `Your submitted model "${sourceModel[0].brand} ${sourceModel[0].model}" was merged into verified catalogue model "${targetModel[0].brand} ${targetModel[0].model}". All existing listings were preserved seamlessly.`,
          type: 'store',
          category: 'store_update',
          actionLabel: 'View Seller Dashboard',
          dedupKey: `cm-merge-${sourceModelId}-${targetModelId}`,
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: 'catalogue_model_merged',
        targetType: 'catalogue_model',
        targetId: sourceModelId,
        beforeState: {
          brand: sourceModel[0].brand,
          model: sourceModel[0].model,
          status: sourceModel[0].status,
        },
        afterState: {
          mergedIntoModelId: targetModel[0].id,
          updatedListingsCount: affectedListings.length,
          updatedUnitsCount,
        },
        reason: parsed.data.reason,
      });

      res.json({
        ok: true,
        sourceModelId,
        targetModelId: targetModel[0].id,
        updatedListingsCount: affectedListings.length,
        updatedUnitsCount,
      });
    } catch (err) {
      console.error('Merge catalogue model error:', err);
      res.status(500).json({ error: 'Unable to merge duplicate catalogue model.' });
    }
  }
);

vendorsCatalogueRouter.get('/vendor/catalogue-requests', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Vendor account required.' });
      return;
    }
    const rows = await db
      .select()
      .from(catalogueModelRequests)
      .where(eq(catalogueModelRequests.vendorId, vendorScope))
      .orderBy(desc(catalogueModelRequests.createdAt));
    res.json({
      ok: true,
      requests: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('List vendor catalogue requests error:', err);
    res.status(500).json({ error: 'Unable to load catalogue model requests.' });
  }
});

vendorsCatalogueRouter.post('/vendor/catalogue-requests', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Only vendors can add catalogue models.' });
      return;
    }

    const schema = z.object({
      category: z.string().trim().min(2).max(60),
      subcategory: z.string().trim().max(80).optional().nullable(),
      brand: z.string().trim().min(1).max(80),
      model: z.string().trim().min(1).max(120),
      modelYear: z.number().int().min(1995).max(2035).optional().nullable(),
      notes: z.string().trim().max(500).optional().default(''),
      metadataJson: z.record(z.string(), z.any()).optional().default({}),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid model details.' });
      return;
    }

    const cleanCategory = parsed.data.category.trim().toLowerCase();
    const cleanBrand = parsed.data.brand.trim();
    const cleanModel = parsed.data.model.trim();
    const effectiveSubcategory =
      parsed.data.subcategory?.trim() ||
      inferListingSubcategory({
        category: cleanCategory as any,
        brand: cleanBrand,
        model: cleanModel,
        title: `${cleanBrand} ${cleanModel}`,
      });

    // Check if an active or provisional model already matches in this category + brand + model
    const allModelsInCategory = await db
      .select()
      .from(catalogueModels)
      .where(eq(catalogueModels.category, cleanCategory));

    const exactMatch = allModelsInCategory.find(
      (m) =>
        m.isActive &&
        m.brand.trim().toLowerCase() === cleanBrand.toLowerCase() &&
        m.model.trim().toLowerCase() === cleanModel.toLowerCase()
    );

    if (exactMatch) {
      const existingReqRows = await db
        .select()
        .from(catalogueModelRequests)
        .where(eq(catalogueModelRequests.provisionalModelId, exactMatch.id))
        .limit(1);
      res.status(200).json({
        ok: true,
        existingModelId: exactMatch.id,
        provisional: exactMatch.status === 'provisional',
        model: serializeCatalogueModel(exactMatch),
        request: existingReqRows[0]
          ? {
              ...existingReqRows[0],
              createdAt: existingReqRows[0].createdAt.toISOString(),
              updatedAt: existingReqRows[0].updatedAt.toISOString(),
            }
          : {
              id: `cmr-existing-${exactMatch.id}`,
              vendorId: vendorScope,
              requestedByUid: req.auth!.user.uid,
              category: exactMatch.category,
              subcategory: exactMatch.subcategory,
              brand: exactMatch.brand,
              model: exactMatch.model,
              modelYear: exactMatch.modelYear,
              notes: parsed.data.notes || '',
              status: exactMatch.status === 'approved' ? 'approved' : 'pending',
              provisionalModelId: exactMatch.id,
              createdAt: exactMatch.createdAt.toISOString(),
              updatedAt: exactMatch.updatedAt.toISOString(),
            },
      });
      return;
    }

    const reqId = `cmr-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
    const modelSlug = `${cleanBrand}-${cleanModel}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const provisionalModelId = `cm-prov-${modelSlug}-${crypto.randomUUID().slice(0, 4)}`;

    const resolvedSpecs = lookupDeviceSpecifications({
      category: cleanCategory as any,
      brand: cleanBrand,
      model: cleanModel,
      modelYear: parsed.data.modelYear ?? undefined,
      categorySpecs: parsed.data.metadataJson as Record<string, string>,
    });

    const defaultStorageByCategory: Record<string, string[]> = {
      phones: ['64GB', '128GB', '256GB', '512GB'],
      laptops: ['256GB SSD', '512GB SSD', '1TB SSD'],
      tablets: ['64GB', '128GB', '256GB', '512GB'],
      smartwatches: ['Standard'],
      audio: ['Standard'],
      gaming: ['Standard', '512GB', '1TB'],
      cameras: ['Body Only', 'Kit Lens Bundle'],
      accessories: ['Standard'],
      computer_accessories: ['Standard'],
    };

    const { insertedRequest, insertedModel } = await withDbTransaction(async () => {
      // Handle rare race / rejected historical model row with same (category, brand, model)
      const [provisionalRow] = await db
        .insert(catalogueModels)
        .values({
          id: provisionalModelId,
          category: cleanCategory,
          subcategory: effectiveSubcategory || null,
          brand: cleanBrand,
          model: cleanModel,
          modelYear: parsed.data.modelYear ?? null,
          defaultSpecs: resolvedSpecs as unknown as Record<string, unknown>,
          specifications: {
            ...(resolvedSpecs as unknown as Record<string, unknown>),
            ...(parsed.data.metadataJson || {}),
          },
          identifiers: {
            brand: cleanBrand,
            model: cleanModel,
            category: cleanCategory,
          },
          storageOptions: defaultStorageByCategory[cleanCategory] || ['Standard'],
          colorOptions: ['Black', 'Silver', 'White', 'Blue'],
          ramOptions: cleanCategory === 'laptops' ? ['8GB', '16GB', '32GB'] : [],
          status: 'provisional',
          submittedByVendorId: vendorScope,
          submittedByUid: req.auth!.user.uid,
          sourceRequestId: reqId,
          isActive: true,
          createdByUid: req.auth!.user.uid,
        })
        .onConflictDoUpdate({
          target: [catalogueModels.category, catalogueModels.brand, catalogueModels.model],
          set: {
            isActive: true,
            status: 'provisional',
            subcategory: effectiveSubcategory || null,
            modelYear: parsed.data.modelYear ?? null,
            submittedByVendorId: vendorScope,
            submittedByUid: req.auth!.user.uid,
            sourceRequestId: reqId,
            rejectionReason: null,
            updatedAt: new Date(),
          },
        })
        .returning();

      const [reqRow] = await db
        .insert(catalogueModelRequests)
        .values({
          id: reqId,
          vendorId: vendorScope,
          requestedByUid: req.auth!.user.uid,
          category: cleanCategory,
          subcategory: effectiveSubcategory || null,
          brand: cleanBrand,
          model: cleanModel,
          modelYear: parsed.data.modelYear ?? null,
          notes: parsed.data.notes || '',
          status: 'pending',
          provisionalModelId: provisionalRow.id,
          metadataJson: parsed.data.metadataJson || {},
          reviewHistory: [
            {
              action: 'provisional_submitted',
              actorUid: req.auth!.user.uid,
              timestamp: new Date().toISOString(),
              notes: parsed.data.notes || 'Vendor added new provisional product model during upload.',
            },
          ],
        })
        .returning();

      return { insertedRequest: reqRow, insertedModel: provisionalRow };
    });

    await insertNotificationIdempotent({
      recipientUid: 'admin-broadcast',
      recipientRole: 'admin',
      title: 'New Provisional Catalogue Model Added',
      message: `${cleanBrand} ${cleanModel} (${cleanCategory}) added as a provisional model for vendor upload and queued for admin catalogue review.`,
      type: 'admin',
      category: 'admin',
      actionLabel: 'Review Catalogue Governance',
      dedupKey: `cmr-${reqId}`,
    });

    res.status(201).json({
      ok: true,
      provisional: true,
      model: serializeCatalogueModel(insertedModel),
      request: {
        ...insertedRequest,
        createdAt: insertedRequest.createdAt.toISOString(),
        updatedAt: insertedRequest.updatedAt.toISOString(),
      },
    });
  } catch (err) {
    console.error('Create catalogue model request error:', err);
    res.status(500).json({ error: 'Unable to save new product model details.' });
  }
});

vendorsCatalogueRouter.get(
  '/admin/catalogue-requests',
  requireStaffScope('vendor_marketplace', 'view'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const [rows, state] = await Promise.all([
        db.select().from(catalogueModelRequests).orderBy(desc(catalogueModelRequests.createdAt)),
        loadFullMarketplaceState(),
      ]);
      const vendorNameMap = new Map(state.vendors.map((v) => [v.id, v.name]));
      res.json({
        ok: true,
        requests: rows.map((r) => ({
          ...r,
          vendorName: vendorNameMap.get(r.vendorId) || r.vendorId,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin list catalogue requests error:', err);
      res.status(500).json({ error: 'Unable to load catalogue model requests.' });
    }
  }
);

vendorsCatalogueRouter.post(
  '/admin/catalogue-requests/:id/decide',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        decision: z.enum(['approved', 'rejected']),
        reviewNotes: z.string().trim().max(500).optional().default(''),
        subcategory: z.string().trim().max(80).optional(),
        storageOptions: z.array(z.string()).optional(),
        colorOptions: z.array(z.string()).optional(),
        ramOptions: z.array(z.string()).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide decision ("approved" or "rejected").' });
        return;
      }

      const [reqRow] = await db
        .select()
        .from(catalogueModelRequests)
        .where(eq(catalogueModelRequests.id, req.params.id))
        .limit(1);

      if (!reqRow) {
        res.status(404).json({ error: 'Catalogue model request not found.' });
        return;
      }

      let approvedModelId: string | null = reqRow.provisionalModelId || reqRow.approvedCatalogueModelId || null;
      let decidedModelRow: typeof catalogueModels.$inferSelect | null = null;

      if (parsed.data.decision === 'approved') {
        if (reqRow.provisionalModelId) {
          const [promoted] = await db
            .update(catalogueModels)
            .set({
              status: 'approved',
              isActive: true,
              rejectionReason: null,
              reviewedByUid: req.auth!.user.uid,
              reviewedAt: new Date(),
              ...(parsed.data.subcategory ? { subcategory: parsed.data.subcategory } : {}),
              ...(parsed.data.storageOptions ? { storageOptions: parsed.data.storageOptions } : {}),
              ...(parsed.data.colorOptions ? { colorOptions: parsed.data.colorOptions } : {}),
              ...(parsed.data.ramOptions ? { ramOptions: parsed.data.ramOptions } : {}),
              updatedAt: new Date(),
            })
            .where(eq(catalogueModels.id, reqRow.provisionalModelId))
            .returning();
          if (promoted) {
            approvedModelId = promoted.id;
            decidedModelRow = promoted;
          }
        }
        if (!decidedModelRow) {
          approvedModelId =
            approvedModelId ||
            `cm-${reqRow.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${reqRow.model.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomUUID().slice(0, 4)}`;
          const resolvedSpecs = lookupDeviceSpecifications({
            category: reqRow.category as any,
            brand: reqRow.brand,
            model: reqRow.model,
            modelYear: reqRow.modelYear ?? undefined,
          });
          const [upserted] = await db
            .insert(catalogueModels)
            .values({
              id: approvedModelId,
              category: reqRow.category,
              subcategory:
                parsed.data.subcategory ||
                reqRow.subcategory ||
                inferListingSubcategory({
                  category: reqRow.category as any,
                  brand: reqRow.brand,
                  model: reqRow.model,
                  title: `${reqRow.brand} ${reqRow.model}`,
                }),
              brand: reqRow.brand,
              model: reqRow.model,
              modelYear: reqRow.modelYear ?? null,
              defaultSpecs: resolvedSpecs as unknown as Record<string, unknown>,
              storageOptions: parsed.data.storageOptions || ['Standard'],
              colorOptions: parsed.data.colorOptions || ['Black', 'Silver'],
              ramOptions: parsed.data.ramOptions || [],
              status: 'approved',
              reviewedByUid: req.auth!.user.uid,
              reviewedAt: new Date(),
              isActive: true,
              createdByUid: req.auth!.user.uid,
            })
            .onConflictDoUpdate({
              target: [catalogueModels.category, catalogueModels.brand, catalogueModels.model],
              set: {
                status: 'approved',
                isActive: true,
                rejectionReason: null,
                reviewedByUid: req.auth!.user.uid,
                reviewedAt: new Date(),
                updatedAt: new Date(),
              },
            })
            .returning();
          decidedModelRow = upserted;
          approvedModelId = upserted.id;
        }
      } else {
        // Rejection marks provisional model inactive for future picks while preserving existing vendor listings!
        if (reqRow.provisionalModelId) {
          const [rejectedRow] = await db
            .update(catalogueModels)
            .set({
              status: 'rejected',
              isActive: false,
              rejectionReason: parsed.data.reviewNotes || 'Rejected by catalogue review.',
              reviewedByUid: req.auth!.user.uid,
              reviewedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(catalogueModels.id, reqRow.provisionalModelId))
            .returning();
          decidedModelRow = rejectedRow || null;
        }
      }

      const prevHistory = Array.isArray(reqRow.reviewHistory) ? reqRow.reviewHistory : [];
      const [updated] = await db
        .update(catalogueModelRequests)
        .set({
          status: parsed.data.decision,
          reviewedByUid: req.auth!.user.uid,
          reviewNotes: parsed.data.reviewNotes || '',
          approvedCatalogueModelId: parsed.data.decision === 'approved' ? approvedModelId : null,
          reviewHistory: [
            ...prevHistory,
            {
              action: parsed.data.decision,
              actorUid: req.auth!.user.uid,
              timestamp: new Date().toISOString(),
              notes: parsed.data.reviewNotes || '',
            },
          ],
          updatedAt: new Date(),
        })
        .where(eq(catalogueModelRequests.id, reqRow.id))
        .returning();

      await insertNotificationIdempotent({
        recipientUid: reqRow.requestedByUid,
        recipientRole: 'vendor',
        title:
          parsed.data.decision === 'approved'
            ? `Catalogue Model Approved: ${reqRow.brand} ${reqRow.model}`
            : `Catalogue Model Rejected: ${reqRow.brand} ${reqRow.model}`,
        message:
          parsed.data.decision === 'approved'
            ? `"${reqRow.brand} ${reqRow.model}" is now verified in the central UrPlug catalogue.`
            : `"${reqRow.brand} ${reqRow.model}" was rejected (${parsed.data.reviewNotes || 'please check brand/model name'}). Your existing listings remain preserved—please review or re-link them from your Seller Dashboard.`,
        type: 'store',
        category: 'store_update',
        actionLabel: 'Open Seller Dashboard',
        dedupKey: `cmr-decide-${reqRow.id}-${parsed.data.decision}-${Date.now()}`,
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'vendor_marketplace',
        action: `catalogue_model_request_${parsed.data.decision}`,
        targetType: 'catalogue_model_request',
        targetId: reqRow.id,
        afterState: {
          status: parsed.data.decision,
          approvedCatalogueModelId: parsed.data.decision === 'approved' ? approvedModelId : null,
          provisionalModelId: reqRow.provisionalModelId,
        },
        reason: parsed.data.reviewNotes || `Admin ${parsed.data.decision} model ${reqRow.brand} ${reqRow.model}.`,
      });

      res.json({
        ok: true,
        request: {
          ...updated,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
        approvedModelId: parsed.data.decision === 'approved' ? approvedModelId : null,
        model: decidedModelRow ? serializeCatalogueModel(decidedModelRow) : null,
      });
    } catch (err) {
      console.error('Decide catalogue model request error:', err);
      res.status(500).json({ error: 'Unable to update catalogue model request.' });
    }
  }
);

// ========== GUIDED MULTI-STAGE LISTING & PHYSICAL UNIT CREATION ==========

function hasDisallowedClientBlobOrDataUrl(url: string): boolean {
  const s = String(url || '').trim().toLowerCase();
  return s.startsWith('blob:') || s.startsWith('data:');
}

const GuidedPhotoEntrySchema = z.object({
  photoType: z.enum(['front', 'back', 'frame', 'screen_on', 'defect', 'other']),
  url: z.string().min(4).max(800),
  fileAttachmentId: z.string().max(160).optional().nullable(),
});

const GuidedUnitSchema = z.object({
  configurationKey: z.string().min(1).max(120),
  imeiOrSerial: z.string().trim().max(64).optional().default(''),
  quantityAvailable: z.number().int().min(1).max(500).optional().default(1),
  storage: z.string().max(60).optional().default(''),
  ram: z.string().max(60).optional().default(''),
  color: z.string().max(60).optional().default('Standard'),
  cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']),
  unitPriceNaira: z.number().int().positive('Unit price must be greater than ₦0.'),
  batteryHealth: z.number().int().min(30).max(100).optional().nullable(),
  batteryCycleCount: z.number().int().min(0).max(5000).optional().nullable(),
  batteryCycleCountStatus: z
    .enum(['available', 'not_available', 'not_disclosed'])
    .optional()
    .default('not_disclosed'),
  batteryCycleCountSource: z.string().max(80).optional().nullable(),
  hardwareModelNumber: z.string().max(64).optional().nullable(),
  applePartNumber: z.string().max(64).optional().nullable(),
  regionalVersionLabel: z.string().max(120).optional().nullable(),
  cameraShutterCount: z.number().int().min(0).max(2_000_000).optional().nullable(),
  unitChecklistJson: z.record(z.string(), z.any()).optional().default({}),
  subcategorySpecsJson: z.record(z.string(), z.any()).optional().default({}),
  vendorPhotoAuthenticityConfirmed: z.boolean().optional().default(false),
  functionalStatus: z.string().max(120).optional().default('Fully Functional'),
  simLockStatus: z.string().max(120).optional().default('Unlocked'),
  biometricStatus: z.string().max(100).optional().default('Working'),
  screenOriginality: z.string().max(120).optional().default('Original'),
  repairedMotherboard: z.boolean().optional().default(false),
  replacedPartsList: z.array(z.string().max(120)).max(15).optional().default([]),
  hasDefects: z.boolean().optional().default(false),
  defectNotes: z.string().max(500).optional().default(''),
  disclosedFaults: z.array(z.string().max(200)).max(15).optional().default([]),
  unitNotes: z.string().max(500).optional().default(''),
  photoEntries: z
    .array(GuidedPhotoEntrySchema)
    .min(1, 'Upload at least 1 product photo before publishing.')
    .max(12),
});

const GuidedListingCreateSchema = z.object({
  catalogueModelId: z.string().min(2).max(160),
  category: z.string().min(2).max(60),
  subcategory: z.string().max(80).optional(),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(120),
  title: z.string().min(3).max(180),
  deviceClassification: z.enum(['standard_preowned', 'customised_converted']).default('standard_preowned'),
  customisationSpec: z
    .object({
      baseOriginalModel: z.string().optional(),
      displayModelName: z.string().optional(),
      customisationType: z.string().optional(),
      shellSwapNotes: z.string().optional(),
    })
    .optional(),
  description: z.string().min(15, 'Product description must be at least 15 characters.').max(4000),
  descriptionSource: z.enum(['manual', 'template', 'gemini']).optional().default('manual'),
  aiDescriptionLogId: z.string().max(120).optional().nullable(),
  warrantyMonths: z.number().int().min(0).max(24).optional().default(3),
  accessoriesIncluded: z.array(z.string().max(100)).max(15).optional().default([]),
  vendorPhotoAuthenticityConfirmed: z.boolean().optional(),
  targetStatus: z.enum(['Active', 'Draft']).optional().default('Active'),
  conditionType: z
    .enum(['new', 'open_box', 'pre_owned', 'refurbished', 'repaired', 'for_parts'])
    .optional()
    .default('pre_owned'),
  availabilityType: z.enum(['ready_stock', 'preorder']).optional().default('ready_stock'),
  categoryAttributes: z.record(z.string(), z.any()).optional().default({}),
  preorderMeta: z.record(z.string(), z.any()).nullable().optional(),
  units: z.array(GuidedUnitSchema).min(1, 'Add at least one configuration or unit with photos.'),
});

vendorsCatalogueRouter.post('/vendor/listings/guided', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    const sellerId =
      isStaffManager && req.body?.sellerId ? String(req.body.sellerId).trim() : vendorScope;

    if (!sellerId) {
      res.status(403).json({
        error: 'Forbidden: Only approved CAC-registered vendors may publish guided listings.',
      });
      return;
    }

    const vendorRecord = state.vendors.find((v) => v.id === sellerId);
    if (!vendorRecord || vendorRecord.isSuspended) {
      res.status(403).json({ error: 'Forbidden: Active un-suspended vendor storefront is required.' });
      return;
    }

    if (
      !isStaffManager &&
      (vendorRecord.businessType === 'individual' ||
        vendorRecord.cacStatus !== 'approved' ||
        vendorRecord.verificationStatus !== 'Approved' ||
        !vendorRecord.returnPolicy30DayAccepted)
    ) {
      res.status(403).json({
        error: 'Forbidden: Complete Business CAC & Store Verification before publishing listings.',
      });
      return;
    }

    const parsed = GuidedListingCreateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid guided listing payload.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const data = parsed.data;
    const [modelRow] = await db
      .select()
      .from(catalogueModels)
      .where(and(eq(catalogueModels.id, data.catalogueModelId), eq(catalogueModels.isActive, true)))
      .limit(1);

    if (!modelRow) {
      res.status(400).json({
        error:
          'Selected Product Model must exist and be active in the central catalogue. Submit a new model request if missing.',
      });
      return;
    }

    const effectiveSubcategory =
      data.subcategory?.trim() ||
      modelRow.subcategory ||
      inferListingSubcategory({
        category: data.category as any,
        brand: data.brand,
        model: data.model,
        title: data.title,
      });

    if (!isValidCategorySubcategoryAssignment(data.category as any, effectiveSubcategory)) {
      res.status(400).json({
        error: `Subcategory "${effectiveSubcategory}" is not valid for category "${data.category}".`,
      });
      return;
    }

    if (data.deviceClassification === 'customised_converted') {
      const honesty = validateCustomisedDeviceIdentity({
        title: data.title,
        brand: data.brand,
        model: data.model,
        isCustomised: true,
        customisationSpec: data.customisationSpec as any,
      });
      if (!honesty.valid) {
        res.status(400).json({ error: honesty.errors.join(' ') });
        return;
      }
    }

    const listingAuthenticityConfirmed = Boolean(data.vendorPhotoAuthenticityConfirmed);
    if (
      data.targetStatus === 'Active' &&
      !listingAuthenticityConfirmed &&
      !data.units.every((u) => u.vendorPhotoAuthenticityConfirmed)
    ) {
      res.status(400).json({
        error:
          'Confirm the mandatory vendor photo authenticity declaration before publishing this listing live.',
      });
      return;
    }

    // Server-side preorder authorization gate (fail closed with 403 before payload validation)
    if (data.availabilityType === 'preorder') {
      const [vendorDbRow] = await db
        .select()
        .from(vendorsTable)
        .where(eq(vendorsTable.id, sellerId))
        .limit(1);
      if (!isStaffManager) {
        const agreement = await hasUserAcceptedPolicySlug(
          req.auth!.user.uid,
          PREORDER_POLICY_SLUGS.vendor
        );
        const gate = canVendorPublishPreorder({
          operatingModel: vendorDbRow?.operatingModel,
          preorderEnabled: vendorDbRow?.preorderEnabled,
          hasAcceptedPreorderAgreement: agreement.accepted,
          suspended: vendorDbRow?.suspended,
        });
        if (!gate.allowed) {
          res.status(403).json({ error: gate.reason, code: 'PREORDER_NOT_AUTHORIZED' });
          return;
        }
      }
      const metaCheck = validatePreorderListingMeta((data.preorderMeta || undefined) as any);
      if (!metaCheck.valid) {
        res.status(400).json({
          error: metaCheck.errors.join(' '),
          errors: metaCheck.errors,
        });
        return;
      }
      if (metaCheck.normalizedMeta) {
        (data as any).preorderMeta = metaCheck.normalizedMeta;
      }
    }

    // Validate category-specific structured attributes (gaming games/mods, camera kit/shutter, laptop CPU/RAM, etc.)
    const hasCustomCatAttrs =
      data.categoryAttributes && Object.keys(data.categoryAttributes).length > 0;
    if (hasCustomCatAttrs) {
      const catCheck = validateCategoryAttributes(
        data.category,
        data.categoryAttributes,
        data.conditionType as ConditionClassification
      );
      if (!catCheck.valid) {
        res.status(400).json({
          error: catCheck.errors.join(' '),
          errors: catCheck.errors,
          warnings: catCheck.warnings,
        });
        return;
      }
    }

    // Category-aware per-unit validation:
    // - phones: strict Front/Back/Frame actual photos + 6+ char unique IMEI
    // - cameras, smartwatches, audio, gaming, tablets, laptops, accessories: 1-3+ actual photos, optional serial, quantity >= 1
    const isPhoneCategory = data.category.trim().toLowerCase() === 'phones';
    const isAccessoryCategory =
      data.category.trim().toLowerCase() === 'accessories' ||
      data.category.trim().toLowerCase() === 'computer_accessories';

    const allPhotoEntries = data.units.flatMap((u) => u.photoEntries);
    const ownershipCheck = await assertUploadedFileOwnership({
      entries: allPhotoEntries,
      actorUid: req.auth!.user.uid,
      isStaffManager,
    });
    if (ownershipCheck.ok === false) {
      res.status(ownershipCheck.status).json({ error: ownershipCheck.error });
      return;
    }

    const seenBatchHashes = new Set<string>();
    const preparedUnits: Array<{
      raw: (typeof data.units)[number];
      effectiveSerial: string;
      hasExplicitSerial: boolean;
      quantityAvailable: number;
      imeiHash: string;
      encryptedImei: string;
      imeiLast4: string;
      resolvedRegion: ReturnType<typeof resolveDeviceRegionalVersion>;
    }> = [];
    for (let idx = 0; idx < data.units.length; idx++) {
      const u = data.units[idx];
      if (u.photoEntries.some((p) => hasDisallowedClientBlobOrDataUrl(p.url) || !isActualVendorPhotoUrlServer(p.url))) {
        res.status(400).json({
          error: `Unit #${idx + 1} contains an invalid or temporary blob/data image URL. Upload real photos via /api/uploads/image first.`,
        });
        return;
      }

      const photoTypes = new Set(u.photoEntries.map((p) => p.photoType));
      if (isPhoneCategory) {
        if (!photoTypes.has('front') || !photoTypes.has('back') || !photoTypes.has('frame')) {
          res.status(400).json({
            error: `Unit #${idx + 1} must include Front, Back, and Frame actual device photographs.`,
          });
          return;
        }
      } else if (u.photoEntries.length < 1) {
        res.status(400).json({
          error: `Unit #${idx + 1} must include at least 1 real product photograph.`,
        });
        return;
      }

      if ((u.hasDefects || u.disclosedFaults.length > 0) && !photoTypes.has('defect')) {
        res.status(400).json({
          error: `Unit #${idx + 1} has disclosed defects — please upload a close-up Defect photo for buyer transparency.`,
        });
        return;
      }
      if (u.hasDefects && !u.defectNotes.trim() && u.disclosedFaults.length === 0) {
        res.status(400).json({
          error: `Unit #${idx + 1} is marked with defects — add clear defect notes explaining what buyers should know.`,
        });
        return;
      }
      if (
        u.cosmeticGrade === 'Grade A' &&
        (u.hasDefects || u.repairedMotherboard || u.replacedPartsList.length > 0 || u.disclosedFaults.length > 0)
      ) {
        res.status(400).json({
          error: `Unit #${idx + 1} cannot be listed as Grade A while disclosing defects, motherboard repair, or replaced parts. Choose Grade B, C, or D.`,
        });
        return;
      }

      const trimmedSerial = String(u.imeiOrSerial || '').trim();
      if (isPhoneCategory && trimmedSerial.length < 6) {
        res.status(400).json({
          error: `Unit #${idx + 1}: Provide a valid IMEI/Serial (6+ chars) for phone listings.`,
        });
        return;
      }
      if (!isPhoneCategory && trimmedSerial.length > 0 && trimmedSerial.length < 4) {
        res.status(400).json({
          error: `Unit #${idx + 1}: Serial number must be at least 4 characters when provided.`,
        });
        return;
      }

      const hasExplicitSerial = trimmedSerial.length >= (isPhoneCategory ? 6 : 4);
      const effectiveSerial = hasExplicitSerial
        ? trimmedSerial
        : `NOSERIAL-${Date.now().toString(36).toUpperCase()}-${idx + 1}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

      const imeiHash = hashImeiOrSerial(effectiveSerial);
      if (seenBatchHashes.has(imeiHash)) {
        res.status(409).json({
          error: `Duplicate IMEI/Serial detected across units in this submission (Unit #${idx + 1}).`,
        });
        return;
      }
      seenBatchHashes.add(imeiHash);

      if (hasExplicitSerial) {
        const existingDup = await db
          .select({ id: deviceUnitsTable.id })
          .from(deviceUnitsTable)
          .where(
            and(
              eq(deviceUnitsTable.vendorId, sellerId),
              eq(deviceUnitsTable.imeiOrSerialHash, imeiHash)
            )
          )
          .limit(1);
        if (existingDup[0]) {
          res.status(409).json({
            error: `Unit #${idx + 1} IMEI/Serial (****${extractImeiLast4(effectiveSerial)}) already exists in your store inventory.`,
          });
          return;
        }
      }

      const resolvedRegion = isPhoneCategory || data.category.toLowerCase() === 'tablets'
        ? resolveDeviceRegionalVersion({
            brand: data.brand,
            model: data.model,
            hardwareModelNumber: u.hardwareModelNumber || modelRow.modelNumber,
            applePartNumber: u.applePartNumber,
            explicitRegionalLabel: u.regionalVersionLabel,
          })
        : {
            isConfirmed: false,
            label: '',
            regionName: '',
            regionCode: null,
            source: 'not_confirmed' as const,
            explanation: '',
          };

      const quantityAvailable = isPhoneCategory
        ? 1
        : hasExplicitSerial && !isAccessoryCategory
        ? 1
        : Math.max(1, Math.min(500, Number(u.quantityAvailable || 1)));

      preparedUnits.push({
        raw: u,
        effectiveSerial,
        hasExplicitSerial,
        quantityAvailable,
        imeiHash,
        encryptedImei: encryptImeiOrSerial(effectiveSerial),
        imeiLast4: hasExplicitSerial ? extractImeiLast4(effectiveSerial) : 'N/A',
        resolvedRegion,
      });
    }

    const listingId = `dev-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const unitStatus = data.targetStatus === 'Draft' ? 'archived' : 'available';

    // Group units into clean product options (variations) deriving stock strictly from unit quantities
    const variationMap = new Map<string, any>();
    for (const pu of preparedUnits) {
      const u = pu.raw;
      const varKey = u.configurationKey;
      const existing = variationMap.get(varKey);
      const qty = unitStatus === 'available' ? pu.quantityAvailable : 0;
      if (!existing) {
        variationMap.set(varKey, {
          id: varKey,
          storage: u.storage || undefined,
          ram: u.ram || undefined,
          color: u.color || 'Standard',
          grade: u.cosmeticGrade,
          price: u.unitPriceNaira,
          stockQuantity: qty,
          soldQuantity: 0,
          batteryHealth: u.batteryHealth ?? undefined,
          batteryCycles: u.batteryCycleCount ?? undefined,
          functionalStatus: u.functionalStatus,
          simStatus: isPhoneCategory || data.category.toLowerCase() === 'tablets' ? u.simLockStatus : undefined,
          disclosedFaults: u.disclosedFaults,
          isAvailable: unitStatus === 'available',
          disabled: false,
          image: u.photoEntries[0]?.url,
          images: u.photoEntries.map((p) => p.url),
          updatedAt: new Date().toISOString(),
        });
      } else {
        existing.stockQuantity += qty;
        existing.price = Math.min(existing.price, u.unitPriceNaira);
      }
    }

    const variations = Array.from(variationMap.values());
    const minUnitPrice = Math.min(...preparedUnits.map((pu) => pu.raw.unitPriceNaira));
    const availableCount =
      unitStatus === 'available'
        ? preparedUnits.reduce((sum, pu) => sum + pu.quantityAvailable, 0)
        : 0;
    const allListingPhotos = Array.from(
      new Set(preparedUnits.flatMap((pu) => pu.raw.photoEntries.map((p) => p.url)))
    ).slice(0, 12);

    const firstUnitSubSpecs = (preparedUnits[0]?.raw.subcategorySpecsJson || {}) as Record<string, unknown>;
    const stringOverrides: Record<string, string> = {};
    for (const [k, v] of Object.entries(firstUnitSubSpecs)) {
      if (typeof v === 'string' && v.trim()) {
        stringOverrides[k] = v.trim();
      } else if (typeof v === 'boolean') {
        stringOverrides[k] = v ? 'Yes' : 'No';
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        stringOverrides[k] = String(v);
      }
    }

    const resolvedSpecs = lookupDeviceSpecifications({
      category: data.category as any,
      brand: data.brand,
      model: data.model,
      title: data.title,
      storage: preparedUnits[0]?.raw.storage,
      ram: preparedUnits[0]?.raw.ram,
      color: preparedUnits[0]?.raw.color,
      modelYear: modelRow.modelYear ?? undefined,
      categorySpecs: stringOverrides,
    });
    const autoCategorySpecs = buildAutoPopulatedCategorySpecs({
      category: data.category as any,
      brand: data.brand,
      model: data.model,
      title: data.title,
      storage: preparedUnits[0]?.raw.storage,
      ram: preparedUnits[0]?.raw.ram,
      color: preparedUnits[0]?.raw.color,
      modelYear: modelRow.modelYear ?? undefined,
      categorySpecs: stringOverrides,
    });

    const primaryUnit = preparedUnits[0];
    const effectiveCycleStatus =
      primaryUnit.raw.batteryCycleCount !== undefined && primaryUnit.raw.batteryCycleCount !== null
        ? 'available'
        : primaryUnit.raw.batteryCycleCountStatus || 'not_disclosed';

    const newListing: DeviceListing = {
      id: listingId,
      sellerId,
      sellerName: vendorRecord.name,
      sellerState: vendorRecord.state,
      sellerVerified: vendorRecord.verificationBadge,
      sellerRating: Number(vendorRecord.rating ?? 0),
      sellerSalesCount: Number(vendorRecord.completedOrders ?? 0),
      catalogueModelId: modelRow.id,
      modelYear: modelRow.modelYear ?? undefined,
      yearMade: modelRow.modelYear ?? undefined,
      yearMadePrecision: modelRow.modelYear ? 'known' : 'unknown',
      category: data.category as any,
      subcategory: effectiveSubcategory,
      brand: data.brand,
      model: data.model,
      title: data.title,
      price: minUnitPrice,
      stockQuantity: availableCount,
      totalStock: availableCount,
      status: data.targetStatus,
      isSold: availableCount <= 0 && data.targetStatus === 'Active',
      isSingleUnit: preparedUnits.length === 1 && availableCount <= 1,
      cosmeticGrade: primaryUnit.raw.cosmeticGrade,
      storage: primaryUnit.raw.storage || undefined,
      ram: primaryUnit.raw.ram || undefined,
      color: primaryUnit.raw.color || undefined,
      batteryHealth: primaryUnit.raw.batteryHealth ?? undefined,
      batteryCycleCount: primaryUnit.raw.batteryCycleCount ?? null,
      batteryCycleCountStatus: effectiveCycleStatus,
      batteryCycleCountSource: primaryUnit.raw.batteryCycleCountSource ?? undefined,
      hardwareModelNumber: primaryUnit.raw.hardwareModelNumber || modelRow.modelNumber || undefined,
      applePartNumber: primaryUnit.raw.applePartNumber || undefined,
      regionalVersionLabel: primaryUnit.resolvedRegion.label || undefined,
      regionalIdSource: primaryUnit.resolvedRegion.source,
      cameraShutterCount: primaryUnit.raw.cameraShutterCount ?? null,
      unitChecklist: primaryUnit.raw.unitChecklistJson || {},
      subcategorySpecs: primaryUnit.raw.subcategorySpecsJson || {},
      vendorPhotoAuthenticityConfirmed:
        listingAuthenticityConfirmed || Boolean(primaryUnit.raw.vendorPhotoAuthenticityConfirmed),
      functionalStatus: primaryUnit.raw.functionalStatus as any,
      simStatus:
        isPhoneCategory || data.category.toLowerCase() === 'tablets'
          ? (primaryUnit.raw.simLockStatus as any)
          : undefined,
      screenOriginality: primaryUnit.raw.screenOriginality as any,
      disclosedFaults: primaryUnit.raw.disclosedFaults,
      isCustomised: data.deviceClassification === 'customised_converted',
      deviceClassification: data.deviceClassification,
      customisationSpec: data.customisationSpec as any,
      description: data.description,
      descriptionSource: data.descriptionSource,
      structuredDescription: {
        overview: data.description,
        includedItems:
          data.accessoriesIncluded && data.accessoriesIncluded.length > 0
            ? data.accessoriesIncluded.join(', ')
            : '',
      },
      images: allListingPhotos,
      imeiOrSerial: primaryUnit.hasExplicitSerial ? maskImeiLast4(primaryUnit.imeiLast4) : '',
      warrantyDays: data.warrantyMonths * 30,
      warrantyMonths: data.warrantyMonths,
      accessoriesIncluded: data.accessoriesIncluded,
      variations,
      categorySpecs: autoCategorySpecs as any,
      specifications: resolvedSpecs as any,
      availabilityType: data.availabilityType,
      conditionType: data.conditionType,
      listingStatus: data.targetStatus === 'Draft' ? 'draft' : 'active',
      categoryAttributes: data.categoryAttributes || {},
      preorderMeta: data.availabilityType === 'preorder' ? (data.preorderMeta ?? null) : null,
      createdAt: new Date().toISOString(),
    } as unknown as DeviceListing;

    await withDbTransaction(async () => {
      await upsertListingRecord(newListing);

      for (const pu of preparedUnits) {
        const u = pu.raw;
        const unitId = `du-${listingId}-${crypto.randomUUID().slice(0, 8)}`;
        const unitCycleStatus =
          u.batteryCycleCount !== undefined && u.batteryCycleCount !== null
            ? 'available'
            : u.batteryCycleCountStatus || 'not_disclosed';
        await db.insert(deviceUnitsTable).values({
          id: unitId,
          listingId,
          vendorId: sellerId,
          configurationKey: u.configurationKey,
          unitCode: unitId,
          catalogueModelId: modelRow.id,
          hardwareModelNumber: u.hardwareModelNumber || modelRow.modelNumber || null,
          applePartNumber: u.applePartNumber || null,
          regionalVersionLabel: pu.resolvedRegion.label || null,
          regionalIdSource: pu.resolvedRegion.source || null,
          deviceClassification: data.deviceClassification,
          imeiOrSerialHash: pu.imeiHash,
          encryptedImei: pu.encryptedImei,
          imeiLast4: pu.imeiLast4,
          storage: u.storage || null,
          ram: u.ram || null,
          color: u.color || null,
          cosmeticGrade: u.cosmeticGrade,
          unitPriceNaira: u.unitPriceNaira,
          batteryHealth: u.batteryHealth ?? null,
          batteryCycles: u.batteryCycleCount ?? null,
          batteryCycleCountStatus: unitCycleStatus,
          batteryCycleCountSource: u.batteryCycleCountSource || null,
          cameraShutterCount: u.cameraShutterCount ?? null,
          warrantyMonths: data.warrantyMonths,
          unitChecklistJson: u.unitChecklistJson || {},
          subcategorySpecsJson: u.subcategorySpecsJson || {},
          vendorPhotoAuthenticityConfirmed:
            listingAuthenticityConfirmed || Boolean(u.vendorPhotoAuthenticityConfirmed),
          functionalStatus: u.functionalStatus,
          simLockStatus:
            isPhoneCategory || data.category.toLowerCase() === 'tablets'
              ? u.simLockStatus
              : 'Not applicable',
          biometricStatus: isPhoneCategory ? u.biometricStatus : 'Not applicable',
          screenOriginality: u.screenOriginality,
          repairedMotherboard: u.repairedMotherboard,
          replacedPartsList: u.replacedPartsList,
          hasDefects: u.hasDefects,
          defectNotes: u.defectNotes || '',
          disclosedFaults: u.disclosedFaults,
          unitPhotos: u.photoEntries.map((p: { url: string }) => p.url),
          hasActualPhotos: true,
          unitNotes: u.unitNotes || '',
          quantityAvailable: pu.quantityAvailable,
          unitStatus,
          conditionSummary: u.defectNotes || u.unitNotes || `${u.cosmeticGrade} verified item`,
        });

        for (let pIdx = 0; pIdx < u.photoEntries.length; pIdx++) {
          const pe = u.photoEntries[pIdx];
          await db.insert(deviceUnitPhotos).values({
            id: `dup-${unitId}-${pIdx}`,
            unitId,
            listingId,
            vendorId: sellerId,
            photoType: pe.photoType,
            fileAttachmentId: pe.fileAttachmentId || null,
            url: pe.url,
            sortOrder: pIdx,
          });
        }
      }

      if (data.aiDescriptionLogId) {
        await approveVendorAiDescriptionLog({
          logId: data.aiDescriptionLogId,
          vendorId: sellerId,
        });
      }

      await db.insert(listingChangeHistory).values({
        listingId,
        vendorId: sellerId,
        changedByUid: req.auth!.user.uid,
        changedByRole: isStaffManager ? 'staff' : 'vendor',
        changeType: 'created',
        changedFields: ['title', 'priceNaira', 'stockQuantity', 'conditionType', 'availabilityType'],
        beforeSummary: {},
        afterSummary: {
          title: data.title,
          priceNaira: minUnitPrice,
          stockQuantity: availableCount,
          conditionType: data.conditionType,
          availabilityType: data.availabilityType,
        },
        reason: 'Guided listing published',
        appliesToFutureOrdersOnly: true,
      });
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'vendor_marketplace',
      action: 'guided_listing_published',
      targetType: 'listing',
      targetId: listingId,
      afterState: {
        catalogueModelId: modelRow.id,
        unitsCount: preparedUnits.length,
        startingPrice: minUnitPrice,
        status: data.targetStatus,
        availabilityType: data.availabilityType,
        conditionType: data.conditionType,
      },
      reason: 'Vendor published guided multi-stage listing with serialized unit disclosures.',
    });

    emitRealtimeEvent({
      eventType: 'listing.updated',
      broadcastAll: true,
      vendorIds: [sellerId],
      adminStaff: true,
      payload: {
        listingId,
        vendorId: sellerId,
        priceNaira: minUnitPrice,
        stockQuantity: availableCount,
        availabilityType: data.availabilityType,
        action: 'created',
      },
    });

    res.status(201).json({
      ok: true,
      listing: sanitizeListingForPublic(newListing, true),
      unitsCreated: preparedUnits.length,
    });
  } catch (err) {
    console.error('Guided listing publish error:', err);
    res.status(500).json({ error: 'Unable to publish guided product listing.' });
  }
});

// ========== PUBLIC UNIT INSPECTION & VENDOR UNIT UPDATES ==========

vendorsCatalogueRouter.get('/listings/:id/units', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const vendor = state.vendors.find((v) => v.id === listing.sellerId);
    const normalizedStatus = String(listing.listingStatus || '').trim().toLowerCase();
    if (
      listing.status !== 'Active' ||
      listing.isSold ||
      vendor?.isSuspended ||
      (normalizedStatus && normalizedStatus !== 'active')
    ) {
      res.status(404).json({ error: 'Listing is not currently available.' });
      return;
    }

    const [unitRows, photoRows] = await Promise.all([
      db.select().from(deviceUnitsTable).where(eq(deviceUnitsTable.listingId, listing.id)),
      db.select().from(deviceUnitPhotos).where(eq(deviceUnitPhotos.listingId, listing.id)),
    ]);

    const photosByUnit = new Map<string, typeof photoRows>();
    for (const pr of photoRows) {
      const list = photosByUnit.get(pr.unitId) || [];
      list.push(pr);
      photosByUnit.set(pr.unitId, list);
    }

    // Strict public masking: never expose encryptedImei or raw IMEI
    const publicUnits = unitRows
      .filter((u) => u.unitStatus === 'available' || u.unitStatus === 'reserved')
      .map((u) => {
        const entries = (photosByUnit.get(u.id) || [])
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((p) => ({
            id: p.id,
            photoType: p.photoType,
            url: p.url,
          }));
        return {
          id: u.id,
          listingId: u.listingId,
          configurationKey: u.configurationKey,
          unitCode: u.unitCode,
          imeiMasked: maskImeiLast4(u.imeiLast4),
          imeiLast4: u.imeiLast4,
          storage: u.storage,
          ram: u.ram,
          color: u.color,
          cosmeticGrade: u.cosmeticGrade,
          unitPriceNaira: u.unitPriceNaira ?? listing.price,
          batteryHealth: u.batteryHealth,
          batteryCycleCount: u.batteryCycles,
          batteryCycleCountStatus: u.batteryCycleCountStatus || 'not_disclosed',
          batteryCycleCountSource: u.batteryCycleCountSource,
          hardwareModelNumber: u.hardwareModelNumber,
          applePartNumber: u.applePartNumber,
          regionalVersionLabel: u.regionalVersionLabel,
          regionalIdSource: u.regionalIdSource,
          cameraShutterCount: u.cameraShutterCount,
          warrantyMonths: u.warrantyMonths,
          unitChecklistJson: u.unitChecklistJson || {},
          subcategorySpecsJson: u.subcategorySpecsJson || {},
          vendorPhotoAuthenticityConfirmed: Boolean(u.vendorPhotoAuthenticityConfirmed),
          functionalStatus: u.functionalStatus,
          simLockStatus: u.simLockStatus,
          biometricStatus: u.biometricStatus,
          screenOriginality: u.screenOriginality,
          repairedMotherboard: u.repairedMotherboard,
          replacedPartsList: u.replacedPartsList || [],
          hasDefects: u.hasDefects,
          defectNotes: u.defectNotes || '',
          disclosedFaults: u.disclosedFaults || [],
          unitPhotos: entries.length > 0 ? entries.map((e) => e.url) : u.unitPhotos || [],
          photoEntries: entries,
          unitNotes: u.unitNotes || '',
          unitStatus: u.unitStatus,
          quantityAvailable: u.quantityAvailable ?? 1,
          conditionSummary: u.conditionSummary || '',
        };
      });

    res.json({ ok: true, listingId: listing.id, units: publicUnits });
  } catch (err) {
    console.error('Public listing units error:', err);
    res.status(500).json({ error: 'Unable to load available physical units.' });
  }
});

vendorsCatalogueRouter.patch('/vendor/units/:unitId', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');

    const [unit] = await db
      .select()
      .from(deviceUnitsTable)
      .where(eq(deviceUnitsTable.id, req.params.unitId))
      .limit(1);

    if (!unit) {
      res.status(404).json({ error: 'Device unit not found.' });
      return;
    }
    if (!isStaff && vendorScope !== unit.vendorId) {
      res.status(403).json({ error: 'Forbidden: You may only edit units in your own store.' });
      return;
    }
    if (unit.unitStatus === 'sold') {
      res.status(409).json({ error: 'Sold units cannot be modified.' });
      return;
    }

    const schema = z.object({
      unitPriceNaira: z.number().int().positive().optional(),
      cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']).optional(),
      batteryHealth: z.number().int().min(30).max(100).optional().nullable(),
      functionalStatus: z.string().max(120).optional(),
      simLockStatus: z.string().max(120).optional(),
      screenOriginality: z.string().max(120).optional(),
      repairedMotherboard: z.boolean().optional(),
      replacedPartsList: z.array(z.string()).optional(),
      hasDefects: z.boolean().optional(),
      defectNotes: z.string().max(500).optional(),
      unitNotes: z.string().max(500).optional(),
      unitStatus: z.enum(['available', 'archived']).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid unit update.' });
      return;
    }

    const nextGrade = parsed.data.cosmeticGrade || unit.cosmeticGrade;
    const nextDefects = parsed.data.hasDefects ?? unit.hasDefects;
    const nextMobo = parsed.data.repairedMotherboard ?? unit.repairedMotherboard;
    const nextReplaced = parsed.data.replacedPartsList ?? (unit.replacedPartsList || []);
    if (
      nextGrade === 'Grade A' &&
      (nextDefects || nextMobo || nextReplaced.length > 0)
    ) {
      res.status(400).json({
        error: 'Grade A units cannot have disclosed defects, repaired motherboard, or replaced parts.',
      });
      return;
    }

    const [updatedUnit] = await db
      .update(deviceUnitsTable)
      .set({
        ...(parsed.data.unitPriceNaira !== undefined ? { unitPriceNaira: parsed.data.unitPriceNaira } : {}),
        ...(parsed.data.cosmeticGrade !== undefined ? { cosmeticGrade: parsed.data.cosmeticGrade } : {}),
        ...(parsed.data.batteryHealth !== undefined ? { batteryHealth: parsed.data.batteryHealth } : {}),
        ...(parsed.data.functionalStatus !== undefined ? { functionalStatus: parsed.data.functionalStatus } : {}),
        ...(parsed.data.simLockStatus !== undefined ? { simLockStatus: parsed.data.simLockStatus } : {}),
        ...(parsed.data.screenOriginality !== undefined ? { screenOriginality: parsed.data.screenOriginality } : {}),
        ...(parsed.data.repairedMotherboard !== undefined ? { repairedMotherboard: parsed.data.repairedMotherboard } : {}),
        ...(parsed.data.replacedPartsList !== undefined ? { replacedPartsList: parsed.data.replacedPartsList } : {}),
        ...(parsed.data.hasDefects !== undefined ? { hasDefects: parsed.data.hasDefects } : {}),
        ...(parsed.data.defectNotes !== undefined ? { defectNotes: parsed.data.defectNotes } : {}),
        ...(parsed.data.unitNotes !== undefined ? { unitNotes: parsed.data.unitNotes } : {}),
        ...(parsed.data.unitStatus !== undefined ? { unitStatus: parsed.data.unitStatus } : {}),
        updatedAt: new Date(),
      })
      .where(eq(deviceUnitsTable.id, unit.id))
      .returning();

    // Sync derived parent listing stock & minimum price from available units
    const allUnits = await db
      .select()
      .from(deviceUnitsTable)
      .where(eq(deviceUnitsTable.listingId, unit.listingId));
    const availableUnits = allUnits.filter((u) => u.unitStatus === 'available');
    const listing = state.listings.find((l) => l.id === unit.listingId);
    if (listing) {
      const nextStock = availableUnits.length;
      const nextPrice =
        availableUnits.length > 0
          ? Math.min(...availableUnits.map((u) => u.unitPriceNaira ?? listing.price))
          : listing.price;
      const nextVariations = (listing.variations || []).map((v) => {
        const varAvail = availableUnits.filter((u) => u.configurationKey === v.id);
        return {
          ...v,
          stockQuantity: varAvail.length,
          isAvailable: !v.disabled && varAvail.length > 0,
          price:
            varAvail.length > 0
              ? Math.min(...varAvail.map((u) => u.unitPriceNaira ?? v.price))
              : v.price,
        };
      });
      await upsertListingRecord({
        ...listing,
        price: nextPrice,
        stockQuantity: nextStock,
        totalStock: nextStock,
        status: nextStock > 0 ? 'Active' : listing.status,
        isSold: nextStock === 0 && listing.status === 'Active',
        variations: nextVariations,
      });
    }

    res.json({ ok: true, unit: { ...updatedUnit, encryptedImei: undefined } });
  } catch (err) {
    console.error('Update vendor unit error:', err);
    res.status(500).json({ error: 'Unable to update device unit.' });
  }
});

// ========== PUBLIC VENDOR STOREFRONT & PRIVACY-SAFE PROFILE ==========

vendorsCatalogueRouter.get('/public/vendors/:vendorId', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendor = state.vendors.find((v) => v.id === req.params.vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor store not found.' });
      return;
    }

    const [vendorRow] = await db
      .select()
      .from(vendorsTable)
      .where(eq(vendorsTable.id, vendor.id))
      .limit(1);

    const [vendorOrders, reviewRows] = await Promise.all([
      db.select().from(ordersTable).where(eq(ordersTable.vendorId, vendor.id)),
      db
        .select()
        .from(vendorReviews)
        .where(eq(vendorReviews.vendorId, vendor.id))
        .orderBy(desc(vendorReviews.createdAt)),
    ]);

    const completedSalesCount = vendorOrders.filter(
      (o) => o.fulfillmentStatus === 'Completed'
    ).length;

    const avgRating =
      reviewRows.length > 0
        ? Math.round(
            (reviewRows.reduce((s, r) => s + Number(r.rating || 5), 0) / reviewRows.length) * 10
          ) / 10
        : vendor.rating || 5.0;

    const activeListings = state.listings
      .filter((l) => l.sellerId === vendor.id && l.status === 'Active')
      .map((l) => sanitizeListingForPublic(l, false));

    const sfSettings = (vendorRow?.publicStorefrontSettings || {}) as Record<string, unknown>;

    // Strict privacy: expose city & state only — NEVER expose street address, personal phone, email, or raw bank/CAC data
    res.json({
      ok: true,
      storefront: {
        id: vendor.id,
        vendorNumber: vendor.vendorNumber,
        name: vendor.name,
        city: vendorRow?.city || (vendor as any).city || '',
        state: vendorRow?.state || vendor.state,
        logoUrl:
          typeof sfSettings.logoUrl === 'string' && sfSettings.logoUrl
            ? sfSettings.logoUrl
            : vendorRow?.storefrontLogoFileId
            ? `/api/files/${vendorRow.storefrontLogoFileId}`
            : undefined,
        bannerUrl:
          typeof sfSettings.bannerUrl === 'string' && sfSettings.bannerUrl
            ? sfSettings.bannerUrl
            : vendorRow?.storefrontBannerFileId
            ? `/api/files/${vendorRow.storefrontBannerFileId}`
            : undefined,
        tagline: typeof sfSettings.tagline === 'string' ? sfSettings.tagline : vendor.tagline || '',
        bio: typeof sfSettings.bio === 'string' ? sfSettings.bio : vendor.bio || '',
        verificationStatus: vendor.verificationStatus,
        verificationBadge: vendor.verificationBadge,
        cacVerified: vendor.cacStatus === 'approved',
        originVerified: vendor.originVerified,
        returnPolicy30DayAccepted: vendor.returnPolicy30DayAccepted ?? true,
        additionalWarrantyMonths: vendor.additionalWarrantyMonths ?? 3,
        warrantyCoverage: vendor.warrantyCoverage,
        completedSalesCount,
        totalReviewsCount: reviewRows.length,
        rating: avgRating,
        joinedAt: vendor.joinedAt,
        listingsCount: activeListings.length,
      },
      listings: activeListings,
      reviews: reviewRows.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        rating: r.rating,
        comment: r.comment || '',
        isVerifiedPurchase: r.isVerifiedPurchase,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('Public vendor storefront error:', err);
    res.status(500).json({ error: 'Unable to load public vendor storefront.' });
  }
});

vendorsCatalogueRouter.patch('/vendor/storefront', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Only vendors may edit their store profile.' });
      return;
    }

    const schema = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      city: z.string().trim().min(2).max(80).optional(),
      state: z.string().trim().min(2).max(80).optional(),
      location: z.string().trim().min(2).max(200).optional(),
      description: z.string().trim().max(2000).optional(),
      warrantyPolicy: z.string().trim().max(800).optional(),
      deliveryPolicy: z.string().trim().max(800).optional(),
      offersPickup: z.boolean().optional(),
      pickupLocation: z.string().trim().max(300).optional().nullable(),
      tagline: z.string().trim().max(180).optional(),
      bio: z.string().trim().max(1000).optional(),
      logoUrl: z.string().max(400).optional().nullable(),
      bannerUrl: z.string().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid store profile update.' });
      return;
    }

    if (
      (parsed.data.logoUrl && hasDisallowedClientBlobOrDataUrl(parsed.data.logoUrl)) ||
      (parsed.data.bannerUrl && hasDisallowedClientBlobOrDataUrl(parsed.data.bannerUrl))
    ) {
      res.status(400).json({
        error: 'Upload storefront logo and banner via /api/uploads/image first; temporary blob URLs are blocked.',
      });
      return;
    }

    const [existingRow] = await db
      .select()
      .from(vendorsTable)
      .where(eq(vendorsTable.id, vendorScope))
      .limit(1);
    const prevSettings = (existingRow?.publicStorefrontSettings || {}) as Record<string, unknown>;
    const nextSettings = {
      ...prevSettings,
      ...(parsed.data.tagline !== undefined ? { tagline: parsed.data.tagline } : {}),
      ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.location !== undefined ? { location: parsed.data.location } : {}),
      ...(parsed.data.warrantyPolicy !== undefined ? { warrantyPolicy: parsed.data.warrantyPolicy } : {}),
      ...(parsed.data.deliveryPolicy !== undefined ? { deliveryPolicy: parsed.data.deliveryPolicy } : {}),
      ...(parsed.data.offersPickup !== undefined ? { offersPickup: parsed.data.offersPickup } : {}),
      ...(parsed.data.pickupLocation !== undefined ? { pickupLocation: parsed.data.pickupLocation } : {}),
      ...(parsed.data.logoUrl !== undefined ? { logoUrl: parsed.data.logoUrl } : {}),
      ...(parsed.data.bannerUrl !== undefined ? { bannerUrl: parsed.data.bannerUrl } : {}),
      updatedAt: new Date().toISOString(),
    };

    await db
      .update(vendorsTable)
      .set({
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.city !== undefined ? { city: parsed.data.city } : {}),
        ...(parsed.data.state !== undefined ? { state: parsed.data.state } : {}),
        publicStorefrontSettings: nextSettings,
        updatedAt: new Date(),
      })
      .where(eq(vendorsTable.id, vendorScope));

    const currentVendor = state.vendors.find((v) => v.id === vendorScope);
    let updatedVendor = currentVendor;
    if (currentVendor) {
      updatedVendor = {
        ...currentVendor,
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.state !== undefined ? { state: parsed.data.state } : {}),
        ...(parsed.data.location !== undefined ? { location: parsed.data.location } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.warrantyPolicy !== undefined ? { warrantyPolicy: parsed.data.warrantyPolicy } : {}),
        ...(parsed.data.deliveryPolicy !== undefined ? { deliveryPolicy: parsed.data.deliveryPolicy } : {}),
        ...(parsed.data.offersPickup !== undefined ? { offersPickup: parsed.data.offersPickup } : {}),
        ...(parsed.data.pickupLocation !== undefined
          ? { pickupLocation: parsed.data.pickupLocation ?? undefined }
          : {}),
        ...(parsed.data.tagline !== undefined ? { tagline: parsed.data.tagline } : {}),
        ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio } : {}),
      };
      await upsertVendorRecord(updatedVendor);
    }

    res.json({ ok: true, storefrontSettings: nextSettings, vendor: updatedVendor });
  } catch (err) {
    console.error('Update vendor storefront error:', err);
    res.status(500).json({ error: 'Unable to update store profile.' });
  }
});

// ========== TWO-LAYER PRODUCT DESCRIPTION (TEMPLATE + SERVER GEMINI AI) ==========

const DescriptionRequestSchema = z.object({
  mode: z.enum(['generate', 'improve']).default('generate'),
  existingDraft: z.string().max(1500).optional(),
  listingId: z.string().max(120).optional(),
  category: z.string().min(2).max(60),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(120),
  title: z.string().max(180).optional(),
  cosmeticGrade: z.string().min(2).max(40).default('Grade B'),
  deviceClassification: z.enum(['standard_preowned', 'customised_converted']).optional(),
  storage: z.string().max(60).optional(),
  ram: z.string().max(60).optional(),
  color: z.string().max(60).optional(),
  batteryHealth: z.number().int().min(30).max(100).nullable().optional(),
  functionalStatus: z.string().max(120).optional(),
  simLockStatus: z.string().max(120).optional(),
  screenOriginality: z.string().max(120).optional(),
  repairedMotherboard: z.boolean().optional(),
  replacedPartsList: z.array(z.string().max(100)).max(15).optional(),
  hasDefects: z.boolean().optional(),
  defectNotes: z.string().max(500).optional(),
  accessoriesIncluded: z.array(z.string().max(100)).max(15).optional(),
  warrantyDays: z.number().int().min(0).max(730).optional(),
  warrantyMonths: z.number().int().min(0).max(24).optional(),
  vendorNotes: z.string().max(600).optional(),
  priceNaira: z.number().finite().positive().optional(),
});

vendorsCatalogueRouter.get('/vendor/descriptions/quota', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Vendor account required.' });
      return;
    }
    const quota = await getVendorAiDescriptionQuotaStatus(vendorScope);
    res.json({ ok: true, quota });
  } catch (err) {
    console.error('Description quota status error:', err);
    res.status(500).json({ error: 'Unable to check AI description quota.' });
  }
});

vendorsCatalogueRouter.post('/vendor/descriptions/template', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Vendor account required.' });
      return;
    }
    const parsed = DescriptionRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product facts.' });
      return;
    }
    const result = buildDeterministicProductDescription({
      ...parsed.data,
      vendorId: vendorScope,
      requestedByUid: req.auth!.user.uid,
    });
    res.json({ ok: true, result });
  } catch (err) {
    console.error('Template description error:', err);
    res.status(500).json({ error: 'Unable to build template description.' });
  }
});

vendorsCatalogueRouter.post('/vendor/descriptions/ai', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Vendor account required.' });
      return;
    }
    const parsed = DescriptionRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product facts.' });
      return;
    }
    const aiOut = await generateGeminiProductDescription({
      ...parsed.data,
      vendorId: vendorScope,
      requestedByUid: req.auth!.user.uid,
    });
    if (!aiOut.ok) {
      res.status(aiOut.statusCode).json({
        ok: false,
        code: aiOut.code,
        error: aiOut.error,
      });
      return;
    }
    res.json({ ok: true, result: aiOut.result });
  } catch (err) {
    console.error('Gemini description route error:', err);
    res.status(500).json({ error: 'Unable to generate AI description.' });
  }
});

vendorsCatalogueRouter.post('/vendor/descriptions/approve', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Vendor account required.' });
      return;
    }
    const logId = String(req.body?.logId || '').trim();
    if (!logId) {
      res.status(400).json({ error: 'logId is required.' });
      return;
    }
    const updated = await approveVendorAiDescriptionLog({ logId, vendorId: vendorScope });
    res.json({ ok: updated });
  } catch (err) {
    console.error('Approve AI description error:', err);
    res.status(500).json({ error: 'Unable to record description approval.' });
  }
});

// ========== VERIFIED PRODUCT REVIEWS (ELIGIBLE DELIVERED/COMPLETED BUYERS ONLY) ==========

const REVIEW_ELIGIBLE_STATUSES = new Set([
  'Delivered',
  'Delivered_In_Inspection',
  'Buyer inspection',
  'Completed',
]);

vendorsCatalogueRouter.get('/listings/:id/reviews', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const rows = await db
      .select()
      .from(productReviews)
      .where(eq(productReviews.listingId, listing.id))
      .orderBy(desc(productReviews.createdAt));

    const reviews = rows.map((r) => {
      const cr = (r.criteriaRatings || {}) as Record<string, number>;
      return {
        id: r.id,
        orderId: r.orderId,
        listingId: r.listingId,
        vendorId: r.vendorId,
        buyerName: r.buyerName,
        rating: r.rating,
        criteriaRatings: {
          conditionAccuracy: Number(cr.conditionAccuracy ?? r.rating),
          deliverySpeed: Number(cr.deliverySpeed ?? r.rating),
          communication: Number(cr.communication ?? r.rating),
          packaging: Number(cr.packaging ?? r.rating),
        },
        comment: r.comment,
        verifiedPurchase: Boolean(r.verifiedPurchase),
        date: r.createdAt.toISOString(),
      };
    });

    const reviewCount = reviews.length;
    const averageRating =
      reviewCount > 0
        ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10) / 10
        : 0;

    let canSubmitReview = false;
    const eligibleOrderIds: string[] = [];

    if (req.auth?.user) {
      const uid = req.auth.user.uid;
      const viewerVendorScope = resolveVendorOwnerIdForUser(
        req.auth.user,
        req.auth.staffProfile,
        state.vendors
      );
      const isVendorOrOwner = Boolean(viewerVendorScope && viewerVendorScope === listing.sellerId);
      if (!isVendorOrOwner) {
        const buyerOrders = state.orders.filter(
          (o) =>
            (o.buyerId === uid || o.orderOwnerId === uid) &&
            o.paymentStatus !== 'Refunded' &&
            REVIEW_ELIGIBLE_STATUSES.has(o.fulfillmentStatus) &&
            (o.listing?.id === listing.id ||
              (o.items || []).some((it) => it.listing?.id === listing.id))
        );
        const alreadyReviewedOrderIds = new Set(
          rows.filter((r) => r.buyerUid === uid).map((r) => r.orderId)
        );
        for (const bo of buyerOrders) {
          if (!alreadyReviewedOrderIds.has(bo.id)) {
            eligibleOrderIds.push(bo.id);
          }
        }
        canSubmitReview = eligibleOrderIds.length > 0;
      }
    }

    res.json({
      ok: true,
      listingId: listing.id,
      reviews,
      reviewCount,
      averageRating,
      canSubmitReview,
      eligibleOrderIds,
    });
  } catch (err) {
    console.error('List product reviews error:', err);
    res.status(500).json({ error: 'Unable to load product reviews.' });
  }
});

vendorsCatalogueRouter.post('/listings/:id/reviews', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const uid = req.auth!.user.uid;
    const viewerVendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    if (
      (viewerVendorScope && viewerVendorScope === listing.sellerId) ||
      req.auth!.user.role === 'seller_approved' ||
      req.auth!.user.role === 'seller_pending'
    ) {
      res.status(403).json({
        error: 'Forbidden: Vendors cannot submit product reviews on marketplace listings.',
      });
      return;
    }

    const schema = z.object({
      orderId: z.string().min(1).max(120).optional(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().min(8, 'Review comment must be at least 8 characters.').max(1200),
      criteriaRatings: z
        .object({
          conditionAccuracy: z.number().int().min(1).max(5).optional(),
          deliverySpeed: z.number().int().min(1).max(5).optional(),
          communication: z.number().int().min(1).max(5).optional(),
          packaging: z.number().int().min(1).max(5).optional(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review submission.' });
      return;
    }

    const eligibleOrders = state.orders.filter(
      (o) =>
        (o.buyerId === uid || o.orderOwnerId === uid) &&
        o.paymentStatus !== 'Refunded' &&
        REVIEW_ELIGIBLE_STATUSES.has(o.fulfillmentStatus) &&
        (o.listing?.id === listing.id ||
          (o.items || []).some((it) => it.listing?.id === listing.id))
    );

    const targetOrder = parsed.data.orderId
      ? eligibleOrders.find((o) => o.id === parsed.data.orderId)
      : eligibleOrders[0];

    if (!targetOrder) {
      res.status(403).json({
        error:
          'Only verified buyers whose order for this product has been delivered or completed may submit a review.',
      });
      return;
    }

    const existingDup = await db
      .select({ id: productReviews.id })
      .from(productReviews)
      .where(
        and(
          eq(productReviews.orderId, targetOrder.id),
          eq(productReviews.listingId, listing.id),
          eq(productReviews.buyerUid, uid)
        )
      )
      .limit(1);

    if (existingDup[0]) {
      res.status(409).json({
        error: 'You have already submitted a verified review for this order item.',
      });
      return;
    }

    const cleanComment = parsed.data.comment.replace(/<[^>]+>/g, '').trim();
    const cr = parsed.data.criteriaRatings || {};
    const reviewId = `prev-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
    const [inserted] = await db
      .insert(productReviews)
      .values({
        id: reviewId,
        orderId: targetOrder.id,
        listingId: listing.id,
        vendorId: listing.sellerId,
        buyerUid: uid,
        buyerName: req.auth!.user.name || 'Verified Buyer',
        rating: parsed.data.rating,
        criteriaRatings: {
          conditionAccuracy: cr.conditionAccuracy ?? parsed.data.rating,
          deliverySpeed: cr.deliverySpeed ?? parsed.data.rating,
          communication: cr.communication ?? parsed.data.rating,
          packaging: cr.packaging ?? parsed.data.rating,
        },
        comment: cleanComment,
        verifiedPurchase: true,
      })
      .returning();

    res.status(201).json({
      ok: true,
      review: {
        id: inserted.id,
        orderId: inserted.orderId,
        listingId: inserted.listingId,
        vendorId: inserted.vendorId,
        buyerName: inserted.buyerName,
        rating: inserted.rating,
        criteriaRatings: inserted.criteriaRatings,
        comment: inserted.comment,
        verifiedPurchase: true,
        date: inserted.createdAt.toISOString(),
      },
    });
  } catch (err) {
    console.error('Submit product review error:', err);
    res.status(500).json({ error: 'Unable to submit verified review right now.' });
  }
});

