import crypto from 'node:crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  customiseHandoverRecords,
  customiseProgressEvents,
  customiseRequests,
  customiseScopeChanges,
  customiseServices,
  listings as listingsTable,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import {
  assertExternalPaymentAllowed,
  isDemoAccountEmail,
  isDemoModeAllowed,
  resolveAppEnvironment,
} from '../environment.ts';
import {
  createBachsCheckoutSession,
  retrieveBachsCheckoutSession,
} from '../bachsClient.ts';
import { hasStaffPermission, isSuperAdminOrOwner, sanitizeListingForPublic } from '../governance.ts';
import { encryptNinValue } from '../identityVerification.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  appendImmutableAuditLog,
  insertNewListingRecord,
  loadFullMarketplaceState,
  resolveVendorOwnerUidFromState,
  upsertListingRecord,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import {
  inferListingSubcategory,
  validateCustomisedDeviceIdentity,
} from '../../utils/taxonomyAndCompatibility.ts';
import type { DeviceListing } from '../../types/marketplace.ts';

export const customiseRouter = Router();

function isCustomerOwner(
  customerUid: string,
  userUid: string,
  userEmail: string,
  isDemoUser?: boolean
): boolean {
  if (customerUid === userUid) return true;
  if (isDemoUser && isDemoAccountEmail(userEmail) && userEmail === 'customer@usedright.demo' && customerUid === 'buyer-user-1') {
    return true;
  }
  return false;
}

customiseRouter.get('/customise/listings', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = req.query.vendorId ? String(req.query.vendorId) : undefined;
    const customised = state.listings.filter(
      (l) =>
        l.status === 'Active' &&
        Boolean(l.isCustomised || l.customisationSpec) &&
        (!vendorId || l.sellerId === vendorId)
    );
    res.json({
      ok: true,
      listings: customised.map((l) => sanitizeListingForPublic(l)),
    });
  } catch (err) {
    console.error('Customise listings error:', err);
    res.status(500).json({ error: 'Unable to load customised device listings.' });
  }
});

customiseRouter.get('/customise/services', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendorId = req.query.vendorId ? String(req.query.vendorId) : undefined;
    const includeInactive = req.query.includeInactive === 'true';
    const [rows, state] = await Promise.all([
      vendorId
        ? db.select().from(customiseServices).where(eq(customiseServices.vendorId, vendorId))
        : db.select().from(customiseServices),
      loadFullMarketplaceState(),
    ]);
    const vendorMap = new Map(state.vendors.map((v) => [v.id, v]));
    const services = rows
      .filter((s) => includeInactive || s.isActive)
      .map((s) => {
        const v = vendorMap.get(s.vendorId);
        return {
          ...s,
          vendorName: v?.name || 'Verified Vendor',
          vendorRating: v?.rating,
          vendorState: v?.state,
          createdAt: s.createdAt.toISOString(),
        };
      });
    res.json({ ok: true, services });
  } catch (err) {
    console.error('Customise services error:', err);
    res.status(500).json({ error: 'Unable to load customisation services.' });
  }
});

customiseRouter.post('/vendor/customise/services', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!vendorId && !isStaff) {
      res.status(403).json({ error: 'Forbidden: Only authorised vendors may create customisation services.' });
      return;
    }

    const schema = z.object({
      title: z.string().trim().min(4).max(140),
      description: z.string().trim().min(8).max(1500),
      compatibleModels: z.array(z.string().trim().min(2).max(80)).min(1).max(30),
      pricingType: z.enum(['fixed', 'quote_based']).default('quote_based'),
      basePriceNaira: z.number().int().min(0).max(50_000_000).default(0),
      turnaroundDays: z.number().int().min(1).max(60).default(5),
      workmanshipWarrantyMonths: z.number().int().min(0).max(24).default(3),
      partsWarrantyMonths: z.number().int().min(0).max(24).default(3),
      isActive: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service payload.' });
      return;
    }

    const targetVendorId = isStaff && req.body?.vendorId ? String(req.body.vendorId) : vendorId!;
    const vendor = state.vendors.find((v) => v.id === targetVendorId);
    if (!vendor || (!isStaff && vendor.verificationStatus !== 'Approved')) {
      res.status(403).json({ error: 'Vendor store must be approved before publishing customisation services.' });
      return;
    }

    const id = `cs-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const [created] = await db
      .insert(customiseServices)
      .values({
        id,
        vendorId: targetVendorId,
        ...parsed.data,
        isDemo: Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email)),
      })
      .returning();

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: isStaff ? 'staff' : 'vendor',
      department: 'vendor_marketplace',
      action: 'customise_service_created',
      targetType: 'customise_service',
      targetId: id,
      afterState: { vendorId: targetVendorId, title: parsed.data.title },
      reason: 'Vendor published customisation service.',
    });

    res.status(201).json({
      ok: true,
      service: { ...created, vendorName: vendor.name, createdAt: created.createdAt.toISOString() },
    });
  } catch (err) {
    console.error('Create customise service error:', err);
    res.status(500).json({ error: 'Unable to save customisation service.' });
  }
});

customiseRouter.post('/vendor/customise/listings', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!vendorId && !isStaff) {
      res.status(403).json({ error: 'Forbidden: Only approved vendors may publish customised device listings.' });
      return;
    }

    const targetVendorId = isStaff && req.body?.vendorId ? String(req.body.vendorId) : vendorId!;
    const vendor = state.vendors.find((v) => v.id === targetVendorId);
    if (!vendor || vendor.isSuspended || (!isStaff && (vendor.verificationStatus !== 'Approved' || !vendor.returnPolicy30DayAccepted))) {
      res.status(403).json({
        error: 'Vendor store approval and mandatory 30-day return confirmation are required before publishing customised listings.',
      });
      return;
    }

    const schema = z.object({
      title: z.string().trim().min(6).max(160),
      category: z.enum(['phones', 'laptops', 'tablets', 'smartwatches', 'gaming']),
      subcategory: z.string().trim().max(80).optional(),
      brand: z.string().trim().min(2).max(60),
      model: z.string().trim().min(2).max(80),
      price: z.number().finite().positive().min(1000).max(100_000_000),
      stockQuantity: z.number().int().min(1).max(100).default(1),
      cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']).default('Grade A'),
      images: z.array(z.string().min(1)).min(1).max(12),
      originalManufacturer: z.string().trim().min(2).max(80),
      originalModel: z.string().trim().min(2).max(80),
      requestedFinish: z.string().trim().min(3).max(120),
      modifiedParts: z.array(z.string().trim().min(2).max(160)).min(1),
      originalPartsRetained: z.array(z.string().trim().min(2).max(160)).min(1),
      warrantyImpactNotes: z.string().trim().min(6).max(600),
      disclosureStatement: z.string().trim().min(10).max(800),
      storage: z.string().max(60).optional(),
      color: z.string().max(60).optional(),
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
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customised listing payload.' });
      return;
    }

    const d = parsed.data;
    const honestyCheck = validateCustomisedDeviceIdentity({
      title: d.title,
      brand: d.brand,
      model: d.model,
      isCustomised: true,
      customisationSpec: {
        originalManufacturer: d.originalManufacturer,
        originalModel: d.originalModel,
        requestedFinish: d.requestedFinish,
        modifiedParts: d.modifiedParts,
        originalPartsRetained: d.originalPartsRetained,
        warrantyImpactNotes: d.warrantyImpactNotes,
        disclosureStatement: d.disclosureStatement,
      },
    });
    if (!honestyCheck.valid) {
      res.status(400).json({ error: honestyCheck.errors.join(' ') });
      return;
    }

    const listingId = `dev-custom-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const subcategory = d.subcategory || inferListingSubcategory({ category: d.category, title: d.title, brand: d.brand, model: d.model });
    const listing: DeviceListing = {
      id: listingId,
      category: d.category,
      subcategory,
      condition: 'Foreign-Used',
      title: d.title,
      brand: d.brand,
      model: d.originalModel,
      storage: d.storage,
      color: d.color || d.requestedFinish,
      price: Math.round(d.price),
      cosmeticGrade: d.cosmeticGrade,
      cosmeticDescription: d.disclosureStatement,
      images: d.images,
      sellerId: vendor.id,
      sellerName: vendor.name,
      sellerState: vendor.state,
      sellerVerified: Boolean(vendor.verificationBadge),
      sellerRating: Number(vendor.rating ?? 4.8),
      sellerSalesCount: Number(vendor.completedOrders ?? 0),
      foreignUsedStatus: 'Verified Foreign-Used',
      originEvidenceReviewed: true,
      sourceCountry: 'United States',
      batchReference: `CUSTOM-${vendor.id.toUpperCase()}`,
      imeiOrSerial: `CUSTOM-${listingId.slice(-6).toUpperCase()}`,
      functionalTestStatus: 'Fully Functional',
      disclosedFaults: [`Customised build (Original Model: ${d.originalManufacturer} ${d.originalModel}) — ${d.modifiedParts.join(', ')}`],
      conditionReport: {
        otherRepairsNotes: d.disclosureStatement,
      } as any,
      repairHistory: d.modifiedParts.map((part) => ({
        component: part,
        status: 'Replaced' as const,
        notes: d.requestedFinish,
      })),
      warrantyDays: Math.max(30, (vendor.additionalWarrantyMonths ?? 3) * 30),
      warrantyPolicyNotes: d.warrantyImpactNotes,
      deliveryFee: 3000,
      freeDeliveryEligible: false,
      status: 'Active',
      createdAt: new Date().toISOString(),
      views: 0,
      stockQuantity: d.stockQuantity,
      totalStock: d.stockQuantity,
      isCustomised: true,
      customisationSpec: {
        originalManufacturer: d.originalManufacturer,
        originalModel: d.originalModel,
        requestedFinish: d.requestedFinish,
        modifiedParts: d.modifiedParts,
        originalPartsRetained: d.originalPartsRetained,
        warrantyImpactNotes: d.warrantyImpactNotes,
        disclosureStatement: d.disclosureStatement,
      },
      ...(d.isBodyReplaced || d.replacedBodySpec?.hasReplacedBody
        ? {
            isBodyReplaced: true,
            replacedBodySpec: d.replacedBodySpec || {
              hasReplacedBody: true,
              replacedComponents: ['rear_housing'],
              partOrigin: 'Aftermarket',
              evidenceAvailable: true,
              affectsStandardAccessoryFit: true,
              disclosureSummary: d.disclosureStatement,
              limitations: d.warrantyImpactNotes,
            },
          }
        : {}),
    };

    await insertNewListingRecord(listing);

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: isStaff ? 'staff' : 'vendor',
      department: 'vendor_marketplace',
      action: 'customised_listing_created',
      targetType: 'listing',
      targetId: listingId,
      afterState: {
        originalManufacturer: d.originalManufacturer,
        originalModel: d.originalModel,
        title: d.title,
      },
      reason: 'Vendor created honestly disclosed customised device listing.',
    });

    res.status(201).json({ ok: true, listing: sanitizeListingForPublic(listing) });
  } catch (err) {
    console.error('Create customised listing error:', err);
    res.status(500).json({ error: 'Unable to publish customised device listing.' });
  }
});

customiseRouter.get('/customise/requests', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const auth = req.auth!;
    const isStaff =
      isSuperAdminOrOwner(auth.staffProfile) ||
      hasStaffPermission(auth.staffProfile, 'vendor_marketplace', 'view') ||
      hasStaffPermission(auth.staffProfile, 'support_disputes', 'view');
    const vendorScope = resolveVendorOwnerIdForUser(auth.user, auth.staffProfile, state.vendors);

    const [reqRows, handovers, scopes, progress] = await Promise.all([
      db.select().from(customiseRequests).orderBy(desc(customiseRequests.createdAt)),
      db.select().from(customiseHandoverRecords).orderBy(customiseHandoverRecords.recordedAt),
      db.select().from(customiseScopeChanges).orderBy(customiseScopeChanges.createdAt),
      db.select().from(customiseProgressEvents).orderBy(customiseProgressEvents.createdAt),
    ]);

    const visible = reqRows.filter((r) => {
      if (isStaff) return true;
      if (vendorScope && r.vendorId === vendorScope) return true;
      return isCustomerOwner(r.customerUid, auth.user.uid, auth.user.email, auth.user.isDemo);
    });

    const vendorMap = new Map(state.vendors.map((v) => [v.id, v]));

    res.json({
      ok: true,
      requests: visible.map((r) => ({
        ...r,
        vendorName: vendorMap.get(r.vendorId)?.name || 'Verified Vendor',
        quoteAcceptedAt: r.quoteAcceptedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        handovers: handovers
          .filter((h) => h.requestId === r.id)
          .map((h) => ({
            id: h.id,
            requestId: h.requestId,
            direction: h.direction,
            deviceIdentity: h.deviceIdentity,
            imeiLast4: h.imeiLast4, // Never expose encrypted/raw IMEI to general API responses
            existingCondition: h.existingCondition,
            accessoriesReceived: h.accessoriesReceived,
            photoFileIds: h.photoFileIds,
            receivingPartyUid: h.receivingPartyUid,
            receivingPartyName: h.receivingPartyName,
            notes: h.notes,
            recordedAt: h.recordedAt.toISOString(),
          })),
        scopeChanges: scopes
          .filter((s) => s.requestId === r.id)
          .map((s) => ({
            ...s,
            customerDecisionAt: s.customerDecisionAt?.toISOString() ?? null,
            createdAt: s.createdAt.toISOString(),
          })),
        progressEvents: progress
          .filter((p) => p.requestId === r.id)
          .map((p) => ({
            ...p,
            createdAt: p.createdAt.toISOString(),
          })),
      })),
    });
  } catch (err) {
    console.error('List customise requests error:', err);
    res.status(500).json({ error: 'Unable to load customisation requests.' });
  }
});

customiseRouter.post('/customise/requests', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      vendorId: z.string().min(1).max(120),
      serviceId: z.string().max(120).optional().nullable(),
      mode: z.enum(['customer_owned', 'vendor_supplied']).default('customer_owned'),
      originalManufacturer: z.string().trim().min(2).max(80),
      originalModel: z.string().trim().min(2).max(80),
      requestedFinish: z.string().trim().min(3).max(160),
      workScope: z.string().trim().min(10).max(2000),
      referenceImageIds: z.array(z.string().max(350_000)).max(6).optional().default([]),
      deliveryMethod: z.enum(['usedright_delivery', 'physical_pickup']).optional().default('usedright_delivery'),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customisation request.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendor = state.vendors.find((v) => v.id === parsed.data.vendorId);
    if (!vendor || vendor.isSuspended || vendor.verificationStatus !== 'Approved') {
      res.status(404).json({ error: 'Selected vendor storefront is not active or approved.' });
      return;
    }

    const reqId = `creq-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const reqNumber = `UR-CUS-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`;
    const isDemo = Boolean(req.auth!.user.isDemo || isDemoAccountEmail(req.auth!.user.email));

    const [created] = await db
      .insert(customiseRequests)
      .values({
        id: reqId,
        requestNumber: reqNumber,
        customerUid: req.auth!.user.uid,
        vendorId: vendor.id,
        serviceId: parsed.data.serviceId || null,
        mode: parsed.data.mode,
        originalManufacturer: parsed.data.originalManufacturer,
        originalModel: parsed.data.originalModel,
        requestedFinish: parsed.data.requestedFinish,
        workScope: parsed.data.workScope,
        referenceImageIds: parsed.data.referenceImageIds,
        status: 'submitted',
        paymentStatus: 'unpaid',
        deliveryMethod: parsed.data.deliveryMethod,
        isDemo,
      })
      .returning();

    await db.insert(customiseProgressEvents).values({
      id: `cprog-${reqId}-1`,
      requestId: reqId,
      actorUid: req.auth!.user.uid,
      actorRole: 'buyer',
      stage: 'submitted',
      note: `Customisation request submitted for ${parsed.data.originalManufacturer} ${parsed.data.originalModel} (${parsed.data.requestedFinish}).`,
      photoFileIds: parsed.data.referenceImageIds,
    });

    const vendorUid = resolveVendorOwnerUidFromState(vendor.id, state.vendors as any);
    await insertNotificationIdempotent({
      recipientUid: vendorUid,
      recipientRole: 'vendor',
      title: `New Customise request ${reqNumber}`,
      message: `Customer requested ${parsed.data.requestedFinish} on ${parsed.data.originalManufacturer} ${parsed.data.originalModel}. Review scope and submit quote.`,
      type: 'order',
      category: 'order',
      vendorId: vendor.id,
      dedupKey: `creq-new-${reqId}`,
    });

    res.status(201).json({
      ok: true,
      request: {
        ...created,
        vendorName: vendor.name,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
        handovers: [],
        scopeChanges: [],
        progressEvents: [],
      },
    });
  } catch (err) {
    console.error('Create customise request error:', err);
    res.status(500).json({ error: 'Unable to submit customisation request.' });
  }
});

customiseRouter.post('/vendor/customise/requests/:id/quote', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      quoteAmountNaira: z.number().finite().positive().min(1000).max(50_000_000),
      quoteNotes: z.string().trim().min(5).max(1500),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide quote amount and scope notes.' });
      return;
    }

    const rows = await db
      .select()
      .from(customiseRequests)
      .where(eq(customiseRequests.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Customisation request not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor may submit a quotation.' });
      return;
    }

    const [updated] = await db
      .update(customiseRequests)
      .set({
        quoteAmountNaira: Math.round(parsed.data.quoteAmountNaira),
        quoteNotes: parsed.data.quoteNotes,
        status: 'quoted',
        updatedAt: new Date(),
      })
      .where(eq(customiseRequests.id, existing.id))
      .returning();

    await db.insert(customiseProgressEvents).values({
      id: `cprog-${existing.id}-q-${Date.now()}`,
      requestId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: 'vendor',
      stage: 'quoted',
      note: `Vendor submitted quote: ₦${Math.round(parsed.data.quoteAmountNaira).toLocaleString()} — ${parsed.data.quoteNotes}`,
    });

    await insertNotificationIdempotent({
      recipientUid: existing.customerUid,
      recipientRole: 'buyer',
      title: `Quotation ready for ${existing.requestNumber}`,
      message: `Vendor quoted ₦${Math.round(parsed.data.quoteAmountNaira).toLocaleString()} for your customisation request. Review and approve or decline.`,
      type: 'order',
      category: 'order',
      dedupKey: `creq-quote-${existing.id}-${Date.now()}`,
    });

    res.json({ ok: true, request: updated });
  } catch (err) {
    console.error('Submit customise quote error:', err);
    res.status(500).json({ error: 'Unable to submit quotation.' });
  }
});

customiseRouter.post('/customise/requests/:id/quote-decision', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const decision = req.body?.decision === 'accept' ? 'accept' : req.body?.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      res.status(400).json({ error: 'Decision must be "accept" or "reject".' });
      return;
    }

    const rows = await db
      .select()
      .from(customiseRequests)
      .where(eq(customiseRequests.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Customisation request not found.' });
      return;
    }
    if (
      !isCustomerOwner(
        existing.customerUid,
        req.auth!.user.uid,
        req.auth!.user.email,
        req.auth!.user.isDemo
      )
    ) {
      res.status(403).json({ error: 'Forbidden: Only the requesting customer may accept or decline the quote.' });
      return;
    }
    if (existing.status !== 'quoted' || !existing.quoteAmountNaira) {
      res.status(409).json({ error: 'No pending quotation is ready for decision on this request.' });
      return;
    }

    const nextStatus = decision === 'accept' ? 'quote_accepted' : 'quote_rejected';
    const [updated] = await db
      .update(customiseRequests)
      .set({
        status: nextStatus,
        ...(decision === 'accept' ? { quoteAcceptedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(customiseRequests.id, existing.id))
      .returning();

    await db.insert(customiseProgressEvents).values({
      id: `cprog-${existing.id}-qd-${Date.now()}`,
      requestId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: 'buyer',
      stage: nextStatus,
      note:
        decision === 'accept'
          ? `Customer approved quotation of ₦${existing.quoteAmountNaira.toLocaleString()}. Awaiting verified payment before work starts.`
          : 'Customer declined the submitted quotation.',
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      actorType: 'buyer',
      department: 'orders_operations',
      action: `customise_quote_${decision}ed`,
      targetType: 'customise_request',
      targetId: existing.id,
      afterState: { status: nextStatus, quoteAmountNaira: existing.quoteAmountNaira },
      reason: `Customer ${decision}ed customisation quotation.`,
    });

    res.json({ ok: true, request: updated });
  } catch (err) {
    console.error('Customise quote decision error:', err);
    res.status(500).json({ error: 'Unable to record quotation decision.' });
  }
});

customiseRouter.post('/customise/requests/:id/pay', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rows = await db
      .select()
      .from(customiseRequests)
      .where(eq(customiseRequests.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Customisation request not found.' });
      return;
    }
    if (
      !isCustomerOwner(
        existing.customerUid,
        req.auth!.user.uid,
        req.auth!.user.email,
        req.auth!.user.isDemo
      )
    ) {
      res.status(403).json({ error: 'Forbidden: Only the requesting customer may pay for this request.' });
      return;
    }
    if (existing.status !== 'quote_accepted' || !existing.quoteAmountNaira) {
      res.status(409).json({ error: 'Quote must be accepted by customer before payment.' });
      return;
    }
    if (existing.paymentStatus !== 'unpaid') {
      res.status(409).json({ error: 'This customisation request has already been paid.' });
      return;
    }

    const isDemoUser = isDemoAccountEmail(req.auth!.user.email);
    const gatewayDecision = assertExternalPaymentAllowed({
      isDemoUser,
      isDemoTransaction: isDemoUser,
    });

    if (!isDemoUser && !gatewayDecision.allowRealGateway) {
      res.status(503).json({
        error:
          gatewayDecision.reason ||
          'Online payment gateway is not configured in this environment. Real payments cannot be marked paid without Bachs confirmation.',
      });
      return;
    }

    if (isDemoUser && !isDemoModeAllowed()) {
      res.status(403).json({ error: 'Demo customisation payment is disabled in production.' });
      return;
    }

    if (isDemoUser) {
      const paymentReference = `UR-CUS-DEMO-${Date.now()}-${crypto.randomInt(100, 999)}`;
      const [updated] = await db
        .update(customiseRequests)
        .set({
          paymentStatus: 'demo_paid',
          paymentReference,
          status: 'paid',
          updatedAt: new Date(),
        })
        .where(eq(customiseRequests.id, existing.id))
        .returning();

      await db.insert(customiseProgressEvents).values({
        id: `cprog-${existing.id}-pay-${Date.now()}`,
        requestId: existing.id,
        actorUid: req.auth!.user.uid,
        actorRole: 'buyer',
        stage: 'paid',
        note: `Isolated demo payment verified (${paymentReference}) for ₦${existing.quoteAmountNaira.toLocaleString()}.`,
      });
      res.json({ ok: true, mode: 'demo_isolated', request: updated });
      return;
    }

    // Live / Sandbox Bachs checkout session initialization & verification flow
    const reference = req.body?.verifyReference
      ? String(req.body.verifyReference)
      : `UR-CUS-BCH-${Date.now()}-${crypto.randomInt(1000, 9999)}`;

    if (req.body?.verifyReference || req.body?.checkoutId) {
      const checkoutId = String(req.body?.checkoutId || '').trim();
      if (!checkoutId) {
        res.status(400).json({ error: 'Provide Bachs checkoutId to verify customisation payment.' });
        return;
      }
      const sessionData = await retrieveBachsCheckoutSession(checkoutId);
      const paidNaira = Number(sessionData.amount ?? 0);
      const paymentDone =
        sessionData.status === 'completed' ||
        sessionData.payment_status === 'succeeded' ||
        sessionData.charge?.status === 'succeeded';
      if (
        !paymentDone ||
        String(sessionData.currency || 'NGN').toUpperCase() !== 'NGN' ||
        Math.round(paidNaira) !== Math.round(existing.quoteAmountNaira)
      ) {
        res.status(402).json({ error: 'Bachs verification failed or payment amount mismatch.' });
        return;
      }
      const [updated] = await db
        .update(customiseRequests)
        .set({
          paymentStatus: 'verified_paid',
          paymentReference: sessionData.reference || reference,
          status: 'paid',
          updatedAt: new Date(),
        })
        .where(eq(customiseRequests.id, existing.id))
        .returning();
      res.json({ ok: true, mode: 'bachs_verified', request: updated });
      return;
    }

    const appBaseUrl = /^https?:\/\//i.test(String(process.env.APP_URL || '').trim())
      ? String(process.env.APP_URL).trim().replace(/\/+$/, '')
      : 'https://urplug.app';
    const createdSession = await createBachsCheckoutSession({
      reference,
      idempotencyKey: `cus-pay-${existing.id}-${reference}`,
      amountNaira: existing.quoteAmountNaira,
      customerEmail: req.auth!.user.email,
      customerName: req.auth!.user.name,
      successUrl: `${appBaseUrl}/?customise_ref=${encodeURIComponent(reference)}`,
      cancelUrl: `${appBaseUrl}/`,
      metadata: { customiseRequestId: existing.id },
    });
    res.json({
      ok: true,
      mode: 'bachs_checkout',
      requiresRedirect: true,
      reference,
      checkoutId: createdSession.checkout_id,
      authorizationUrl: createdSession.checkout_url,
    });
  } catch (err) {
    console.error('Customise pay error:', err);
    res.status(500).json({ error: 'Unable to process customisation payment.' });
  }
});

customiseRouter.post('/vendor/customise/requests/:id/handover', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      direction: z.enum(['inbound_to_vendor', 'outbound_to_customer']).default('inbound_to_vendor'),
      deviceIdentity: z.string().trim().min(4).max(200),
      imeiOrSerial: z.string().trim().min(4).max(80).optional(),
      existingCondition: z.string().trim().min(6).max(1000),
      accessoriesReceived: z.array(z.string().max(120)).max(15).optional().default([]),
      photoFileIds: z.array(z.string().max(200)).max(10).optional().default([]),
      notes: z.string().max(1000).optional().default(''),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid device handover record.' });
      return;
    }

    const rows = await db
      .select()
      .from(customiseRequests)
      .where(eq(customiseRequests.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Customisation request not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor may record handover.' });
      return;
    }

    const rawImei = parsed.data.imeiOrSerial?.trim();
    const encryptedImeiOrSerial = rawImei ? encryptNinValue(rawImei) : null;
    const imeiLast4 = rawImei ? rawImei.slice(-4) : null;
    const handoverId = `chand-${existing.id}-${Date.now()}`;

    const [created] = await db
      .insert(customiseHandoverRecords)
      .values({
        id: handoverId,
        requestId: existing.id,
        direction: parsed.data.direction,
        deviceIdentity: parsed.data.deviceIdentity,
        encryptedImeiOrSerial,
        imeiLast4,
        existingCondition: parsed.data.existingCondition,
        accessoriesReceived: parsed.data.accessoriesReceived,
        photoFileIds: parsed.data.photoFileIds,
        receivingPartyUid: req.auth!.user.uid,
        receivingPartyName: req.auth!.user.name,
        notes: parsed.data.notes || '',
      })
      .returning();

    if (parsed.data.direction === 'inbound_to_vendor' && existing.status === 'paid') {
      await db
        .update(customiseRequests)
        .set({ status: 'handover_recorded', updatedAt: new Date() })
        .where(eq(customiseRequests.id, existing.id));
    }

    await db.insert(customiseProgressEvents).values({
      id: `cprog-${existing.id}-hand-${Date.now()}`,
      requestId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: 'vendor',
      stage: parsed.data.direction === 'inbound_to_vendor' ? 'handover_recorded' : 'outbound_handover',
      note: `Recorded ${parsed.data.direction} handover (${parsed.data.deviceIdentity}${imeiLast4 ? ` · ID ****${imeiLast4}` : ''}).`,
      photoFileIds: parsed.data.photoFileIds,
    });

    res.status(201).json({
      ok: true,
      handover: {
        id: created.id,
        requestId: created.requestId,
        direction: created.direction,
        deviceIdentity: created.deviceIdentity,
        imeiLast4: created.imeiLast4,
        existingCondition: created.existingCondition,
        accessoriesReceived: created.accessoriesReceived,
        photoFileIds: created.photoFileIds,
        receivingPartyUid: created.receivingPartyUid,
        receivingPartyName: created.receivingPartyName,
        notes: created.notes,
        recordedAt: created.recordedAt.toISOString(),
      },
    });
  } catch (err) {
    console.error('Customise handover error:', err);
    res.status(500).json({ error: 'Unable to record device handover.' });
  }
});

customiseRouter.post('/vendor/customise/requests/:id/progress', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      stage: z.enum(['in_progress', 'completed']),
      note: z.string().trim().min(5).max(1500),
      photoFileIds: z.array(z.string().max(200)).max(10).optional().default([]),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide stage and progress notes (5+ chars).' });
      return;
    }

    const rows = await db
      .select()
      .from(customiseRequests)
      .where(eq(customiseRequests.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Customisation request not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor may log progress.' });
      return;
    }

    if (existing.paymentStatus === 'unpaid') {
      res.status(409).json({
        error: 'Verified payment is required before customisation work can start or complete.',
      });
      return;
    }

    if (existing.mode === 'customer_owned') {
      const handovers = await db
        .select()
        .from(customiseHandoverRecords)
        .where(eq(customiseHandoverRecords.requestId, existing.id));
      if (!handovers.some((h) => h.direction === 'inbound_to_vendor')) {
        res.status(409).json({
          error: 'Record inbound customer device handover (with condition & masked serial/IMEI) before starting work.',
        });
        return;
      }
    }

    const pendingScopes = await db
      .select()
      .from(customiseScopeChanges)
      .where(eq(customiseScopeChanges.requestId, existing.id));
    if (
      parsed.data.stage === 'completed' &&
      pendingScopes.some((s) => s.status === 'pending_customer')
    ) {
      res.status(409).json({
        error: 'Cannot mark job completed while a scope-change proposal is awaiting customer decision.',
      });
      return;
    }

    const nextCompletionImages =
      parsed.data.stage === 'completed' && parsed.data.photoFileIds.length > 0
        ? parsed.data.photoFileIds
        : existing.completionImageIds;

    const [updated] = await db
      .update(customiseRequests)
      .set({
        status: parsed.data.stage,
        completionImageIds: nextCompletionImages,
        updatedAt: new Date(),
      })
      .where(eq(customiseRequests.id, existing.id))
      .returning();

    await db.insert(customiseProgressEvents).values({
      id: `cprog-${existing.id}-${Date.now()}`,
      requestId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: 'vendor',
      stage: parsed.data.stage,
      note: parsed.data.note,
      photoFileIds: parsed.data.photoFileIds,
    });

    await insertNotificationIdempotent({
      recipientUid: existing.customerUid,
      recipientRole: 'buyer',
      title: `Customisation update: ${existing.requestNumber}`,
      message:
        parsed.data.stage === 'completed'
          ? `Your customisation job ${existing.requestNumber} is marked completed with evidence uploaded.`
          : `Vendor updated progress on ${existing.requestNumber}: ${parsed.data.note}`,
      type: 'order',
      category: 'order',
      dedupKey: `creq-prog-${existing.id}-${Date.now()}`,
    });

    res.json({ ok: true, request: updated });
  } catch (err) {
    console.error('Customise progress error:', err);
    res.status(500).json({ error: 'Unable to update customisation progress.' });
  }
});

customiseRouter.post('/vendor/customise/requests/:id/scope-change', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      description: z.string().trim().min(6).max(1200),
      additionalCostNaira: z.number().int().min(0).max(20_000_000),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide scope change description and additional cost.' });
      return;
    }

    const rows = await db
      .select()
      .from(customiseRequests)
      .where(eq(customiseRequests.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Customisation request not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor may propose scope changes.' });
      return;
    }

    const scId = `csc-${existing.id}-${Date.now()}`;
    const [created] = await db
      .insert(customiseScopeChanges)
      .values({
        id: scId,
        requestId: existing.id,
        proposedByUid: req.auth!.user.uid,
        description: parsed.data.description,
        additionalCostNaira: parsed.data.additionalCostNaira,
        status: 'pending_customer',
      })
      .returning();

    await db
      .update(customiseRequests)
      .set({ status: 'scope_change_pending', updatedAt: new Date() })
      .where(eq(customiseRequests.id, existing.id));

    await db.insert(customiseProgressEvents).values({
      id: `cprog-${existing.id}-sc-${Date.now()}`,
      requestId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: 'vendor',
      stage: 'scope_change_pending',
      note: `Proposed scope change (+₦${parsed.data.additionalCostNaira.toLocaleString()}): ${parsed.data.description}`,
    });

    await insertNotificationIdempotent({
      recipientUid: existing.customerUid,
      recipientRole: 'buyer',
      title: `Additional work approval needed: ${existing.requestNumber}`,
      message: `Vendor proposed a scope change (+₦${parsed.data.additionalCostNaira.toLocaleString()}). Approve or decline before work proceeds.`,
      type: 'order',
      category: 'order',
      dedupKey: `creq-sc-${scId}`,
    });

    res.status(201).json({ ok: true, scopeChange: created });
  } catch (err) {
    console.error('Customise scope change error:', err);
    res.status(500).json({ error: 'Unable to submit scope change.' });
  }
});

customiseRouter.post(
  '/customise/requests/:id/scope-change/:changeId/decision',
  requireAuth(),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const decision = req.body?.decision === 'approve' ? 'approved' : req.body?.decision === 'reject' ? 'rejected' : null;
      if (!decision) {
        res.status(400).json({ error: 'Decision must be "approve" or "reject".' });
        return;
      }

      const reqRows = await db
        .select()
        .from(customiseRequests)
        .where(eq(customiseRequests.id, req.params.id))
        .limit(1);
      const existingReq = reqRows[0];
      if (!existingReq) {
        res.status(404).json({ error: 'Customisation request not found.' });
        return;
      }
      if (
        !isCustomerOwner(
          existingReq.customerUid,
          req.auth!.user.uid,
          req.auth!.user.email,
          req.auth!.user.isDemo
        )
      ) {
        res.status(403).json({ error: 'Forbidden: Only the requesting customer may decide on scope changes.' });
        return;
      }

      const scRows = await db
        .select()
        .from(customiseScopeChanges)
        .where(eq(customiseScopeChanges.id, req.params.changeId))
        .limit(1);
      const sc = scRows[0];
      if (!sc || sc.requestId !== existingReq.id) {
        res.status(404).json({ error: 'Scope change record not found.' });
        return;
      }

      const [updatedSc] = await db
        .update(customiseScopeChanges)
        .set({ status: decision, customerDecisionAt: new Date() })
        .where(eq(customiseScopeChanges.id, sc.id))
        .returning();

      await db
        .update(customiseRequests)
        .set({
          status: existingReq.paymentStatus === 'unpaid' ? 'quote_accepted' : 'in_progress',
          ...(decision === 'approved' && existingReq.quoteAmountNaira !== null
            ? { quoteAmountNaira: existingReq.quoteAmountNaira + sc.additionalCostNaira }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(customiseRequests.id, existingReq.id));

      await db.insert(customiseProgressEvents).values({
        id: `cprog-${existingReq.id}-scd-${Date.now()}`,
        requestId: existingReq.id,
        actorUid: req.auth!.user.uid,
        actorRole: 'buyer',
        stage: `scope_change_${decision}`,
        note: `Customer ${decision} additional scope change (${sc.description}).`,
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: 'buyer',
        actorType: 'buyer',
        department: 'orders_operations',
        action: `customise_scope_change_${decision}`,
        targetType: 'customise_request',
        targetId: existingReq.id,
        afterState: { changeId: sc.id, decision, additionalCostNaira: sc.additionalCostNaira },
        reason: `Customer ${decision} vendor scope-change request.`,
      });

      res.json({ ok: true, scopeChange: updatedSc });
    } catch (err) {
      console.error('Customise scope decision error:', err);
      res.status(500).json({ error: 'Unable to record scope-change decision.' });
    }
  }
);

customiseRouter.get(
  '/admin/customise/overview',
  requireStaffScope('vendor_marketplace', 'view'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const [services, requests, state] = await Promise.all([
        db.select().from(customiseServices).orderBy(desc(customiseServices.createdAt)),
        db.select().from(customiseRequests).orderBy(desc(customiseRequests.createdAt)),
        loadFullMarketplaceState(),
      ]);
      const customisedListings = state.listings.filter(
        (l) => Boolean(l.isCustomised || l.customisationSpec)
      );
      res.json({
        ok: true,
        listings: customisedListings.map((l) => sanitizeListingForPublic(l, true)),
        services: services.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
        requests: requests.map((r) => ({
          ...r,
          quoteAcceptedAt: r.quoteAcceptedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin customise overview error:', err);
      res.status(500).json({ error: 'Unable to load admin Customise monitoring overview.' });
    }
  }
);

customiseRouter.post(
  '/admin/customise/listings/:id/flag',
  requireStaffScope('vendor_marketplace', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        flagged: z.boolean().default(true),
        pauseListing: z.boolean().default(true),
        reason: z.string().trim().min(5).max(800),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide moderation reason (5+ chars).' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const target = state.listings.find((l) => l.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Customised listing not found.' });
        return;
      }

      const nextListing: DeviceListing = {
        ...target,
        status: parsed.data.flagged && parsed.data.pauseListing ? 'Paused' : target.status,
        rejectionReason: parsed.data.flagged ? parsed.data.reason : undefined,
      };
      await upsertListingRecord(nextListing);

      await db
        .update(listingsTable)
        .set({ updatedAt: new Date() })
        .where(eq(listingsTable.id, target.id));

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: parsed.data.flagged ? 'customised_listing_flagged' : 'customised_listing_unflagged',
        targetType: 'listing',
        targetId: target.id,
        beforeState: { status: target.status },
        afterState: { status: nextListing.status, flagged: parsed.data.flagged },
        reason: parsed.data.reason,
      });

      res.json({ ok: true, listing: sanitizeListingForPublic(nextListing, true) });
    } catch (err) {
      console.error('Admin flag customise listing error:', err);
      res.status(500).json({ error: 'Unable to flag customised listing.' });
    }
  }
);
