import crypto from 'node:crypto';
import { Router } from 'express';
import { like } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { platformSettings } from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { requireAuth, resolveVendorOwnerIdForUser } from '../../middleware/auth.ts';
import type { DeviceListing } from '../../types/marketplace.ts';
import { hasStaffPermission } from '../governance.ts';
import { assertUploadedFileOwnership } from '../fileStorage.ts';
import { jobQueue, processJobQueueTick } from '../jobQueue.ts';
import {
  inferListingSubcategory,
  isValidCategorySubcategoryAssignment,
  validateCustomisedDeviceIdentity,
} from '../../utils/taxonomyAndCompatibility.ts';
import {
  buildAutoPopulatedCategorySpecs,
  lookupDeviceSpecifications,
} from '../../utils/deviceSpecs.ts';
import {
  appendImmutableAuditLog,
  insertNewListingRecord,
  loadFullMarketplaceState,
  loadVendorScopeRecords,
  resolveUserVendorScope,
} from '../repository.ts';
import {
  formatNairaServer,
  getAnonymizedWishlistCounts,
  getUserWishlistItems,
  insertNotificationIdempotent,
  listScopedNotificationsForViewer,
  markAllNotificationsReadInPg,
  markNotificationReadInPg,
  syncWishlistItemsForUser,
  toggleWishlistItemForUser,
  updateWishlistPreferencesForUser,
} from '../wishlistNotifications.ts';

export const wishlistsNotificationsRouter = Router();

wishlistsNotificationsRouter.get('/wishlists', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const items = await getUserWishlistItems(req.auth!.user.uid);
    const listingWishlistCounts = await getAnonymizedWishlistCounts();
    res.json({
      ok: true,
      items,
      savedItemIds: items.map((i) => i.listingId),
      listingWishlistCounts,
    });
  } catch (err) {
    console.error('Get wishlists error:', err);
    res.status(500).json({ error: 'Unable to load saved devices.' });
  }
});

wishlistsNotificationsRouter.post('/wishlists/toggle', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const listingId = String(req.body?.listingId || '').trim();
    if (!listingId) {
      res.status(400).json({ error: 'listingId is required.' });
      return;
    }

    const result = await toggleWishlistItemForUser({
      userUid: req.auth!.user.uid,
      listingId,
    });
    const listingWishlistCounts = await getAnonymizedWishlistCounts();

    // Enqueue background demand check if saved so vendor gets anonymized demand pulse if >= 2 watchers
    if (result.saved) {
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'wishlist.listing_changed',
        idempotencyKey: `wl-demand-${listingId}-${listingWishlistCounts[listingId] || 1}`,
        payload: { listingId, triggeredBy: 'wishlist_save' },
        maxAttempts: 3,
      });
      void processJobQueueTick({ queueName: 'default', limit: 5 }).catch(() => {});
    }

    res.json({
      ok: true,
      saved: result.saved,
      items: result.items,
      savedItemIds: result.items.map((i) => i.listingId),
      listingWishlistCounts,
    });
  } catch (err) {
    console.error('Toggle wishlist error:', err);
    res.status(500).json({ error: 'Unable to update wishlist.' });
  }
});

wishlistsNotificationsRouter.post('/wishlists/sync', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const listingIds = Array.isArray(req.body?.listingIds)
      ? req.body.listingIds.map((x: unknown) => String(x))
      : [];
    const items = await syncWishlistItemsForUser({
      userUid: req.auth!.user.uid,
      listingIds,
    });
    const listingWishlistCounts = await getAnonymizedWishlistCounts();
    res.json({
      ok: true,
      items,
      savedItemIds: items.map((i) => i.listingId),
      listingWishlistCounts,
    });
  } catch (err) {
    console.error('Sync wishlists error:', err);
    res.status(500).json({ error: 'Unable to sync saved items.' });
  }
});

const PrefsSchema = z.object({
  priceDropAlertEnabled: z.boolean().optional(),
  restockAlertEnabled: z.boolean().optional(),
  targetPriceNaira: z.number().int().positive().nullable().optional(),
});

wishlistsNotificationsRouter.patch('/wishlists/:listingId/preferences', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = PrefsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid wishlist alert preference payload.' });
      return;
    }

    const updated = await updateWishlistPreferencesForUser({
      userUid: req.auth!.user.uid,
      listingId: req.params.listingId,
      priceDropAlertEnabled: parsed.data.priceDropAlertEnabled,
      restockAlertEnabled: parsed.data.restockAlertEnabled,
      targetPriceNaira: parsed.data.targetPriceNaira,
    });
    if (!updated) {
      res.status(404).json({ error: 'Saved item not found in your wishlist.' });
      return;
    }

    // Re-evaluate immediately in case target price is already met
    await jobQueue.enqueue({
      queueName: 'default',
      jobType: 'wishlist.listing_changed',
      idempotencyKey: `wl-pref-${req.auth!.user.uid}-${req.params.listingId}-${Date.now()}`,
      payload: { listingId: req.params.listingId, triggeredBy: 'preference_update' },
      maxAttempts: 3,
    });
    await processJobQueueTick({ queueName: 'default', limit: 5 });

    res.json({ ok: true, item: updated });
  } catch (err) {
    console.error('Update wishlist preferences error:', err);
    res.status(500).json({ error: 'Unable to update wishlist alert preferences.' });
  }
});

wishlistsNotificationsRouter.get('/notifications', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const staff = req.auth!.staffProfile;
    const isAdminOrStaff = Boolean(staff && staff.isActive);
    const vendorDirectory = await loadVendorScopeRecords();
    const vendorId = resolveUserVendorScope(req.auth!.user, { vendors: vendorDirectory as any });
    const items = await listScopedNotificationsForViewer({
      uid: req.auth!.user.uid,
      email: req.auth!.user.email,
      isAdminOrStaff,
      vendorId,
    });
    res.json({ ok: true, notifications: items });
  } catch (err) {
    console.error('Get notifications error:', err);
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

wishlistsNotificationsRouter.post('/notifications/:id/read', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const staff = req.auth!.staffProfile;
    const isAdminOrStaff = Boolean(staff && staff.isActive);
    const vendorDirectory = await loadVendorScopeRecords();
    const vendorId = resolveUserVendorScope(req.auth!.user, { vendors: vendorDirectory as any });
    const ok = await markNotificationReadInPg({
      notificationId: req.params.id,
      uid: req.auth!.user.uid,
      email: req.auth!.user.email,
      isAdminOrStaff,
      vendorId,
    });
    if (!ok) {
      res.status(404).json({ error: 'Notification not found for this account.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark notification read error:', err);
    res.status(500).json({ error: 'Unable to mark notification as read.' });
  }
});

wishlistsNotificationsRouter.post('/notifications/read-all', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const staff = req.auth!.staffProfile;
    const isAdminOrStaff = Boolean(staff && staff.isActive);
    const vendorDirectory = await loadVendorScopeRecords();
    const vendorId = resolveUserVendorScope(req.auth!.user, { vendors: vendorDirectory as any });
    const markedCount = await markAllNotificationsReadInPg({
      uid: req.auth!.user.uid,
      email: req.auth!.user.email,
      isAdminOrStaff,
      vendorId,
    });
    res.json({ ok: true, markedCount });
  } catch (err) {
    console.error('Mark all notifications read error:', err);
    res.status(500).json({ error: 'Unable to mark notifications as read.' });
  }
});

wishlistsNotificationsRouter.post('/jobs/wishlist-sweep', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const enq = await jobQueue.enqueue({
      queueName: 'default',
      jobType: 'wishlist.sweeper',
      idempotencyKey: `wl-manual-sweep-${req.auth!.user.uid}-${Math.floor(Date.now() / 5000)}`,
      payload: { requestedBy: req.auth!.user.uid },
      maxAttempts: 3,
    });
    const tick = await processJobQueueTick({ queueName: 'default', limit: 15 });
    res.json({ ok: true, jobId: enq.job.id, duplicate: enq.duplicate, tick });
  } catch (err) {
    console.error('Manual wishlist sweep error:', err);
    res.status(500).json({ error: 'Unable to run wishlist alert sweep.' });
  }
});

const StrictVariationSchema = z.object({
  id: z.string().min(1).max(120),
  color: z.string().min(1).max(60),
  colour: z.string().max(60).optional(),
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
  cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']).optional(),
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
  batteryReplaced: z.enum(['Original', 'Replaced', 'Unknown']).optional(),
  screenReplaced: z.boolean().optional(),
  faceIdStatus: z.enum(['Working', 'Not working', 'Not tested', 'Not applicable']).optional(),
  functionalTestStatus: z
    .enum([
      'Fully Functional',
      'Functional With Disclosed Limitations',
      'Not Working',
      'Not Tested',
      'Not Applicable',
    ])
    .optional(),
  disclosedFaults: z.array(z.string().max(300)).max(30).optional(),
  conditionDisclosures: z.array(z.string().max(300)).max(30).optional(),
  simStatus: z.string().max(120).optional(),
  unitLabel: z.string().max(120).optional(),
  specs: z.record(z.string(), z.string().max(300)).optional(),
  updatedAt: z.string().max(60).optional(),
});

const CreateListingSchema = z
  .object({
    id: z.string().min(3).max(120).optional(),
    category: z.string().min(2).max(64),
    subcategory: z.string().max(80).optional(),
    condition: z.enum(['Foreign-Used', 'Brand-New']).default('Foreign-Used'),
    title: z.string().min(3).max(160),
    brand: z.string().min(1).max(80),
    model: z.string().min(1).max(120),
    modelNumber: z.string().max(80).optional(),
    modelYear: z.number().int().min(2000).max(2035).optional(),
    yearMade: z.number().int().min(2000).max(2035).optional(),
    yearMadePrecision: z.enum(['known', 'approximate', 'unknown']).optional(),
    yearPurchased: z.number().int().min(2000).max(2035).optional(),
    operatingSystem: z.string().max(80).optional(),
    storage: z.string().max(60).optional(),
    storageCapacity: z.string().max(60).optional(),
    ram: z.string().max(60).optional(),
    color: z.string().min(1).max(60).default('Black'),
    price: z.number().finite().positive().min(100).max(100_000_000),
    originalPrice: z.number().finite().positive().max(200_000_000).optional(),
    originalEstimatedPrice: z.number().finite().positive().max(200_000_000).optional(),
    cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']).default('Grade B'),
    cosmeticDescription: z.string().max(1000).optional(),
    batteryHealth: z.number().min(0).max(100).optional(),
    images: z.array(z.string().min(1)).max(20).default([]),
    colorImages: z.record(z.string(), z.array(z.string().min(1)).max(15)).optional(),
    sellerId: z.string().min(1).max(120).optional(),
    sourceCountry: z.string().max(80).default('United States'),
    batchReference: z.string().max(120).default(''),
    simStatus: z.string().max(120).optional(),
    simLockDetails: z.record(z.string(), z.any()).optional(),
    isWifiOnly: z.boolean().optional(),
    caseSize: z.string().max(60).optional(),
    connectivity: z.string().max(80).optional(),
    edition: z.string().max(80).optional(),
    faceIdStatus: z.string().max(80).optional(),
    processor: z.string().max(120).optional(),
    screenSize: z.string().max(80).optional(),
    imeiOrSerial: z.string().max(120).default(''),
    disclosedFaults: z.array(z.string().max(300)).max(30).default([]),
    disclosedFaultsList: z.array(z.record(z.string(), z.any())).max(30).optional(),
    thingsToKnow: z.array(z.string().max(300)).max(20).optional(),
    vendorDosAndDonts: z.array(z.string().max(300)).max(20).optional(),
    structuredDescription: z.record(z.string(), z.any()).optional(),
    categorySpecs: z.record(z.string(), z.string()).optional(),
    vendorSpecsOverride: z.record(z.string(), z.string().max(300)).optional(),
    conditionReport: z.record(z.string(), z.any()).default({}),
    repairHistory: z.array(z.record(z.string(), z.any())).max(30).default([]),
    warrantyDays: z.number().int().min(0).max(730).default(30),
    warrantyPolicyNotes: z.string().max(800).default('30-day vendor warranty + 24-hour physical inspection protection.'),
    deliveryFee: z.number().finite().min(0).max(50_000).default(3000),
    freeDeliveryEligible: z.boolean().optional(),
    status: z.enum(['Active', 'Paused', 'Pending Review', 'Draft']).default('Active'),
    functionalTestStatus: z
      .enum([
        'Fully Functional',
        'Functional With Disclosed Limitations',
        'Not Working',
        'Not Tested',
        'Not Applicable',
      ])
      .optional(),
    variations: z.array(StrictVariationSchema).max(120).optional(),
    stockQuantity: z.number().int().min(0).max(1000).optional(),
    totalStock: z.number().int().min(0).max(1000).optional(),
    freeGift: z.record(z.string(), z.any()).optional(),
    promoBadge: z.string().max(60).optional(),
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
  })
  .passthrough();

wishlistsNotificationsRouter.post('/vendor/listings', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    const requestedSellerId = req.body?.sellerId ? String(req.body.sellerId).trim() : undefined;

    if (!isStaffManager && !vendorScope) {
      res.status(403).json({
        error: 'Forbidden: Only verified vendors or marketplace staff may publish listings.',
      });
      return;
    }

    if (!isStaffManager && requestedSellerId && requestedSellerId !== vendorScope) {
      res.status(403).json({
        error: 'Forbidden: Vendors cannot create listings on behalf of another vendor.',
      });
      return;
    }

    const parsed = CreateListingSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid listing payload.',
        details: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const data = parsed.data;
    const sellerId = isStaffManager ? requestedSellerId || vendorScope || '' : vendorScope!;
    const vendorRecord = state.vendors.find((v) => v.id === sellerId);
    if (!vendorRecord) {
      res.status(403).json({
        error: 'Forbidden: No active vendor storefront record found for this account.',
      });
      return;
    }
    if (vendorRecord.isSuspended) {
      res.status(403).json({
        error: 'Forbidden: Suspended vendor accounts cannot publish new listings.',
      });
      return;
    }
    if (!isStaffManager) {
      if (vendorRecord.businessType === 'individual') {
        res.status(403).json({
          error: 'Forbidden: Only CAC-registered businesses may publish listings on UrPlug.',
        });
        return;
      }
      if (
        vendorRecord.cacStatus !== 'approved' ||
        vendorRecord.verificationStatus !== 'Approved' ||
        vendorRecord.repNinStatus === 'failed' ||
        vendorRecord.repLivenessStatus === 'failed' ||
        !vendorRecord.returnPolicy30DayAccepted
      ) {
        const missing: string[] = [];
        if (vendorRecord.cacStatus !== 'approved') missing.push('Business CAC Approval');
        if (vendorRecord.verificationStatus !== 'Approved') missing.push('Admin Store Approval');
        if (vendorRecord.repNinStatus === 'failed') missing.push('Resolved Representative NIN Check');
        if (vendorRecord.repLivenessStatus === 'failed') missing.push('Resolved Live Camera Liveness Check');
        if (!vendorRecord.returnPolicy30DayAccepted) missing.push('30-Day Return Policy Confirmation');
        res.status(403).json({
          error: `Forbidden: Complete ${missing.join(', ')} before publishing listings on UrPlug.`,
        });
        return;
      }
    }

    if (!isValidCategorySubcategoryAssignment(data.category, data.subcategory)) {
      res.status(400).json({
        error: `Subcategory "${data.subcategory}" is not valid for category "${data.category}".`,
      });
      return;
    }

    if (data.isCustomised) {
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

    if (data.isBodyReplaced || data.replacedBodySpec?.hasReplacedBody) {
      if (!data.replacedBodySpec?.replacedComponents?.length) {
        res.status(400).json({
          error: 'Select at least one replaced body component (Front Frame, Rear Housing, Back Cover, or Full Body).',
        });
        return;
      }
      if (!data.replacedBodySpec?.partOrigin) {
        res.status(400).json({
          error: 'Specify the replaced-body part origin (Original, Aftermarket, or Unknown).',
        });
        return;
      }
    }

    if (data.images.some((u) => String(u).trim().toLowerCase().startsWith('blob:'))) {
      res.status(400).json({ error: 'Temporary blob image URLs cannot be saved. Upload product photos first.' });
      return;
    }

    const imageEntriesToCheck: Array<{ url: string }> = [
      ...data.images.map((url) => ({ url })),
      ...(data.variations || []).flatMap((v) =>
        (v.images || [])
          .filter((u): u is string => Boolean(u))
          .map((url) => ({ url }))
      ),
      ...Object.values(data.colorImages || {})
        .flat()
        .filter((u): u is string => Boolean(u))
        .map((url) => ({ url })),
    ];
    const fileOwnership = await assertUploadedFileOwnership({
      entries: imageEntriesToCheck,
      actorUid: req.auth!.user.uid,
      isStaffManager,
    });
    if (fileOwnership.ok === false) {
      res.status(fileOwnership.status).json({ error: fileOwnership.error });
      return;
    }

    const listingId = data.id ? data.id.trim() : `dev-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const existingById = state.listings.find((l) => l.id === listingId);
    if (existingById) {
      if (existingById.sellerId !== sellerId && !isStaffManager) {
        res.status(403).json({
          error: 'Forbidden: Cannot overwrite another vendor’s listing.',
        });
        return;
      }
      res.status(409).json({
        error: `Listing "${listingId}" already exists. Use PATCH /api/vendor/listings/${listingId} to update it.`,
      });
      return;
    }

    const normalizedVariations = data.variations?.map((v) => {
      const disabled = Boolean(v.disabled);
      const stockQuantity = Math.max(0, v.stockQuantity);
      return {
        ...v,
        disabled,
        stockQuantity,
        soldQuantity: v.soldQuantity ?? 0,
        price: Math.round(v.price),
        originalPrice: v.originalPrice ? Math.round(v.originalPrice) : undefined,
        isAvailable: !disabled && (v.isAvailable ?? stockQuantity > 0),
        updatedAt: v.updatedAt || new Date().toISOString(),
      };
    });

    const computedStock = normalizedVariations?.length
      ? normalizedVariations.reduce(
          (sum, v) => sum + (v.disabled || v.isAvailable === false ? 0 : Math.max(0, v.stockQuantity)),
          0
        )
      : Math.max(0, data.stockQuantity ?? data.totalStock ?? 1);

    const subcategory =
      data.subcategory?.trim() ||
      inferListingSubcategory({
        category: data.category,
        brand: data.brand,
        model: data.model,
        title: data.title,
        operatingSystem: data.operatingSystem,
      });

    const inStockVariationPrices = (normalizedVariations || [])
      .filter((v) => !v.disabled && v.isAvailable !== false && v.stockQuantity > 0 && v.price > 0)
      .map((v) => v.price);
    const effectiveStartingPrice =
      inStockVariationPrices.length > 0
        ? Math.min(...inStockVariationPrices)
        : normalizedVariations?.length
        ? Math.min(...normalizedVariations.map((v) => v.price))
        : Math.round(data.price);

    const resolvedSpecs = lookupDeviceSpecifications({
      category: data.category,
      brand: data.brand,
      model: data.model,
      title: data.title,
      storage: data.storage || data.storageCapacity,
      storageCapacity: data.storageCapacity,
      ram: data.ram,
      color: data.color,
      modelYear: data.modelYear,
      yearMade: data.yearMade,
      operatingSystem: data.operatingSystem,
      processor: data.processor,
      screenSize: data.screenSize,
      simStatus: data.simStatus,
      isWifiOnly: data.isWifiOnly,
      categorySpecs: data.categorySpecs,
    });
    const autoCategorySpecs = buildAutoPopulatedCategorySpecs({
      category: data.category,
      brand: data.brand,
      model: data.model,
      title: data.title,
      storage: data.storage || data.storageCapacity,
      storageCapacity: data.storageCapacity,
      ram: data.ram,
      color: data.color,
      modelYear: data.modelYear,
      yearMade: data.yearMade,
      operatingSystem: data.operatingSystem,
      processor: data.processor,
      screenSize: data.screenSize,
      simStatus: data.simStatus,
      isWifiOnly: data.isWifiOnly,
      categorySpecs: data.categorySpecs,
    });

    const listing: DeviceListing = {
      id: listingId,
      category: data.category,
      subcategory,
      condition: data.condition,
      title: data.title.trim(),
      brand: data.brand.trim(),
      model: data.model.trim(),
      modelNumber: data.modelNumber,
      modelYear: data.modelYear,
      yearMade: data.yearMade,
      yearMadePrecision: data.yearMadePrecision,
      yearPurchased: data.yearPurchased,
      operatingSystem: data.operatingSystem || resolvedSpecs.operatingSystemChip.split(' · ')[0],
      storage: data.storage,
      storageCapacity: data.storageCapacity,
      ram: data.ram || resolvedSpecs.ram,
      color: data.color,
      price: effectiveStartingPrice,
      originalPrice: data.originalPrice ? Math.round(data.originalPrice) : undefined,
      originalEstimatedPrice: data.originalEstimatedPrice
        ? Math.round(data.originalEstimatedPrice)
        : undefined,
      cosmeticGrade: data.cosmeticGrade,
      cosmeticDescription: data.cosmeticDescription,
      batteryHealth: data.batteryHealth,
      images: data.images,
      ...(data.colorImages ? { colorImages: data.colorImages } : {}),
      sourceCountry: data.sourceCountry,
      batchReference: data.batchReference,
      simStatus: data.simStatus,
      simLockDetails: data.simLockDetails as any,
      isWifiOnly: data.isWifiOnly,
      ...(data.caseSize ? { caseSize: data.caseSize } : {}),
      ...(data.connectivity ? { connectivity: data.connectivity } : {}),
      ...(data.edition ? { edition: data.edition } : {}),
      faceIdStatus: data.faceIdStatus,
      processor: data.processor || resolvedSpecs.operatingSystemChip,
      screenSize: data.screenSize || resolvedSpecs.screenSize,
      imeiOrSerial: data.imeiOrSerial,
      disclosedFaults: data.disclosedFaults,
      disclosedFaultsList: data.disclosedFaultsList as any,
      thingsToKnow: data.thingsToKnow,
      vendorDosAndDonts: data.vendorDosAndDonts,
      structuredDescription: data.structuredDescription as any,
      categorySpecs: autoCategorySpecs,
      ...(data.vendorSpecsOverride ? { vendorSpecsOverride: data.vendorSpecsOverride } : {}),
      conditionReport: data.conditionReport as any,
      repairHistory: data.repairHistory as any,
      warrantyDays: data.warrantyDays,
      warrantyPolicyNotes: data.warrantyPolicyNotes,
      deliveryFee: Math.round(data.deliveryFee),
      freeDeliveryEligible: Boolean(data.freeDeliveryEligible),
      functionalTestStatus: data.functionalTestStatus,
      variations: normalizedVariations,
      freeGift: data.freeGift as any,
      ...(data.promoBadge ? { promoBadge: data.promoBadge as any } : {}),
      ...(data.isCustomised ? { isCustomised: true } : {}),
      ...(data.customisationSpec ? { customisationSpec: data.customisationSpec as any } : {}),
      ...(data.isBodyReplaced || data.replacedBodySpec?.hasReplacedBody
        ? {
            isBodyReplaced: true,
            replacedBodySpec: data.replacedBodySpec
              ? { ...data.replacedBodySpec, hasReplacedBody: true }
              : undefined,
          }
        : {}),
      ...(data.compatibilityProfile ? { compatibilityProfile: data.compatibilityProfile as any } : {}),
      // Server-derived authoritative ownership, trust, rating & initial stats:
      sellerId: vendorRecord.id,
      sellerName: vendorRecord.name,
      sellerState: vendorRecord.state,
      sellerVerified: Boolean(vendorRecord.verificationBadge),
      sellerRating: Number(vendorRecord.rating ?? 4.8),
      sellerSalesCount: Number(vendorRecord.completedOrders ?? 0),
      foreignUsedStatus: 'Under Review',
      originEvidenceReviewed: false,
      status: data.status === 'Draft' ? 'Draft' : computedStock <= 0 ? 'Paused' : data.status,
      stockQuantity: computedStock,
      totalStock: computedStock,
      isSold: false,
      createdAt: new Date().toISOString(),
      views: 0,
    };

    const inserted = await insertNewListingRecord(listing);
    if (!inserted) {
      res.status(409).json({
        error: `Listing "${listingId}" already exists.`,
      });
      return;
    }

    if (listing.status === 'Active') {
      const followerRows = await db
        .select()
        .from(platformSettings)
        .where(like(platformSettings.key, 'followed_vendors:%'));
      for (const row of followerRows) {
        const followerUid = row.key.slice('followed_vendors:'.length);
        const items = Array.isArray(row.value?.items) ? (row.value.items as string[]) : [];
        if (followerUid && items.includes(sellerId)) {
          await insertNotificationIdempotent({
            recipientUid: followerUid,
            recipientRole: 'buyer',
            title: `New listing from ${listing.sellerName || 'Followed Store'}`,
            message: `${listing.sellerName || 'A store you follow'} just listed ${listing.title} for ${formatNairaServer(listing.price)}.`,
            type: 'store',
            category: 'store_update',
            listingId: listing.id,
            vendorId: sellerId,
            actionLabel: 'View New Listing',
            dedupKey: `store-new-listing-${sellerId}-${listing.id}-${followerUid}`,
          });
        }
      }
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'vendor_marketplace',
      action: 'listing_published',
      targetType: 'listing',
      targetId: listing.id,
      afterState: { title: listing.title, price: listing.price, stockQuantity: listing.stockQuantity },
      reason: 'Vendor published new catalogue listing.',
    });

    res.status(201).json({ ok: true, listing });
  } catch (err) {
    console.error('Create listing error:', err);
    res.status(500).json({ error: 'Unable to publish listing.' });
  }
});
