import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { listingAccessoryLinks, vendors as vendorsTable } from '../../db/schema.ts';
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
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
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
  loadFullMarketplaceState,
  recordListingPriceChange,
  recordVendorVerificationAccessLog,
  recordVendorVerificationEvent,
  resolveVendorOwnerUidFromState,
  setSettingValue,
  upsertListingRecord,
  upsertVendorRecord,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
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
