import crypto from 'node:crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  vendorDeliveryAuditLogs,
  vendorDeliveryProfiles,
  vendorDeliveryStateRules,
} from '../db/schema.ts';
import {
  calculateVendorDeliveryEstimate,
  type DeliveryEstimateResult,
  type PreorderDispatchSchedule,
  type ShippingClassKey,
  type VendorDeliveryProfileDto,
  type VendorDeliveryStateRuleDto,
} from '../utils/deliveryPricingEngine.ts';
import { matchCanonicalNigerianState } from '../utils/nigerianStates.ts';

export function mapDeliveryProfileRowsToDto(
  profileRow: typeof vendorDeliveryProfiles.$inferSelect,
  ruleRows: Array<typeof vendorDeliveryStateRules.$inferSelect>
): VendorDeliveryProfileDto {
  return {
    id: profileRow.id,
    vendorId: profileRow.vendorId,
    dispatchCountry: profileRow.dispatchCountry,
    dispatchState: profileRow.dispatchState,
    dispatchCityOrLga: profileRow.dispatchCityOrLga,
    localAreaKeywords: Array.isArray(profileRow.localAreaKeywords)
      ? profileRow.localAreaKeywords
      : [],
    currency: 'NGN',
    localDeliveryFeeNaira: profileRow.localDeliveryFeeNaira,
    sameStateDeliveryFeeNaira: profileRow.sameStateDeliveryFeeNaira,
    defaultInterstateFeeNaira: profileRow.defaultInterstateFeeNaira,
    localEtaMinDays: profileRow.localEtaMinDays,
    localEtaMaxDays: profileRow.localEtaMaxDays,
    sameStateEtaMinDays: profileRow.sameStateEtaMinDays,
    sameStateEtaMaxDays: profileRow.sameStateEtaMaxDays,
    interstateEtaMinDays: profileRow.interstateEtaMinDays,
    interstateEtaMaxDays: profileRow.interstateEtaMaxDays,
    shippingClassSurcharges: (profileRow.shippingClassSurchargesJson ||
      {}) as Partial<Record<ShippingClassKey, number>>,
    profileVersion: profileRow.profileVersion,
    status: (profileRow.status as 'active' | 'draft' | 'flagged_review') || 'active',
    suspiciousPricingFlag: Boolean(profileRow.suspiciousPricingFlag),
    suspiciousPricingNotes: profileRow.suspiciousPricingNotes || null,
    stateRules: ruleRows.map((r) => ({
      stateName: r.stateName,
      ruleType: r.ruleType as VendorDeliveryStateRuleDto['ruleType'],
      feeNaira: r.feeNaira,
      etaMinDays: r.etaMinDays,
      etaMaxDays: r.etaMaxDays,
      notes: r.notes,
    })),
    updatedByUid: profileRow.updatedByUid || null,
    updatedAt: profileRow.updatedAt?.toISOString(),
  };
}

export async function loadVendorDeliveryProfileByVendorId(
  vendorId: string
): Promise<VendorDeliveryProfileDto | null> {
  const [profile] = await db
    .select()
    .from(vendorDeliveryProfiles)
    .where(eq(vendorDeliveryProfiles.vendorId, vendorId))
    .limit(1);
  if (!profile) return null;
  const rules = await db
    .select()
    .from(vendorDeliveryStateRules)
    .where(eq(vendorDeliveryStateRules.profileId, profile.id));
  return mapDeliveryProfileRowsToDto(profile, rules);
}

export async function loadVendorDeliveryProfilesMap(
  vendorIds?: string[]
): Promise<Record<string, VendorDeliveryProfileDto>> {
  const profiles =
    vendorIds && vendorIds.length > 0
      ? await db
          .select()
          .from(vendorDeliveryProfiles)
          .where(inArray(vendorDeliveryProfiles.vendorId, vendorIds))
      : await db.select().from(vendorDeliveryProfiles);

  if (profiles.length === 0) return {};

  const profileIds = profiles.map((p) => p.id);
  const allRules = await db
    .select()
    .from(vendorDeliveryStateRules)
    .where(inArray(vendorDeliveryStateRules.profileId, profileIds));

  const rulesByProfile = new Map<string, Array<typeof vendorDeliveryStateRules.$inferSelect>>();
  for (const r of allRules) {
    const arr = rulesByProfile.get(r.profileId) || [];
    arr.push(r);
    rulesByProfile.set(r.profileId, arr);
  }

  const out: Record<string, VendorDeliveryProfileDto> = {};
  for (const p of profiles) {
    out[p.vendorId] = mapDeliveryProfileRowsToDto(p, rulesByProfile.get(p.id) || []);
  }
  return out;
}

export async function loadVendorDeliveryAuditHistory(vendorId: string, limit = 30) {
  const rows = await db
    .select()
    .from(vendorDeliveryAuditLogs)
    .where(eq(vendorDeliveryAuditLogs.vendorId, vendorId))
    .orderBy(desc(vendorDeliveryAuditLogs.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    vendorId: r.vendorId,
    profileId: r.profileId,
    actorUid: r.actorUid,
    actorRole: r.actorRole,
    action: r.action,
    beforeSnapshot: r.beforeSnapshot || {},
    afterSnapshot: r.afterSnapshot || {},
    reason: r.reason || '',
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function writeVendorDeliveryAuditLog(params: {
  vendorId: string;
  profileId?: string | null;
  actorUid: string;
  actorRole: string;
  action:
    | 'profile_created'
    | 'profile_updated'
    | 'state_rule_updated'
    | 'bulk_updated'
    | 'admin_flagged'
    | 'admin_cleared';
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  reason?: string;
}) {
  await db.insert(vendorDeliveryAuditLogs).values({
    id: `vdal-${crypto.randomUUID()}`,
    vendorId: params.vendorId,
    profileId: params.profileId || null,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    action: params.action,
    beforeSnapshot: params.beforeSnapshot || {},
    afterSnapshot: params.afterSnapshot || {},
    reason: params.reason || '',
  });
}

export function extractShippingClassFromListing(listing: Record<string, unknown>): ShippingClassKey {
  const attrs = (listing.categoryAttributesJson || listing.categoryAttributes || {}) as Record<
    string,
    unknown
  >;
  const raw = String(
    listing.shippingClass || attrs.shippingClass || ''
  ).toLowerCase();
  if (raw === 'fragile' || raw === 'bulky' || raw === 'oversized_monitor') {
    return raw;
  }
  const cat = String(listing.category || '').toLowerCase();
  if (cat === 'monitors' || cat === 'tvs') return 'oversized_monitor';
  if (cat === 'cameras' || cat === 'lenses') return 'fragile';
  return 'standard';
}

export function extractPreorderDispatchFromListing(
  listing: Record<string, unknown>
): PreorderDispatchSchedule | null {
  const meta = (listing.preorderMetaJson || listing.preorderMeta || null) as Record<
    string,
    unknown
  > | null;
  if (!meta) return null;
  return {
    expectedDispatchMode: (meta.expectedDispatchMode as PreorderDispatchSchedule['expectedDispatchMode']) || undefined,
    expectedDispatchDate: meta.expectedDispatchDate ? String(meta.expectedDispatchDate) : null,
    expectedDispatchStart: meta.expectedDispatchStart ? String(meta.expectedDispatchStart) : null,
    expectedDispatchEnd: meta.expectedDispatchEnd ? String(meta.expectedDispatchEnd) : null,
    estimatedDispatchDaysMin:
      meta.estimatedDispatchDaysMin !== undefined ? Number(meta.estimatedDispatchDaysMin) : null,
    estimatedDispatchDaysMax:
      meta.estimatedDispatchDaysMax !== undefined ? Number(meta.estimatedDispatchDaysMax) : null,
  };
}

/**
 * Re-prices shipment-level vendor delivery fees on a MultiVendorCheckoutQuote when
 * a valid Nigerian destinationState is provided and vendors have active relational
 * Vendor Delivery Profiles.
 *
 * CRITICAL RULES:
 * - Groups strictly by shipment (`vendorId::fulfillmentType`), NOT multiplied per product.
 * - Free delivery (₦0) stays explicitly ₦0.
 * - Unavailable destinations mark `hasBlockingIssues = true` and populate `unavailableDestinationVendors`.
 * - Does NOT silently impose the legacy flat ₦3,500 cap on vendor-managed routes!
 * - Preserves normal platform service fees untouched.
 */
export function applyVendorManagedDeliveryToQuote(params: {
  quote: any;
  destinationState?: string | null;
  destinationCity?: string | null;
  deliveryMethod: string;
  profilesMap: Record<string, VendorDeliveryProfileDto>;
}) {
  const { quote, destinationCity, deliveryMethod, profilesMap } = params;
  const canonicalDest = matchCanonicalNigerianState(params.destinationState);
  if (deliveryMethod === 'physical_pickup' || !canonicalDest) {
    return {
      quote,
      deliveryPricingMode: deliveryMethod === 'physical_pickup' ? 'physical_pickup' : 'legacy_unselected_destination',
      destinationState: canonicalDest || null,
      unavailableDestinations: [] as Array<{ vendorId: string; vendorName: string; reason: string }>,
    };
  }

  let appliedAnyVendorManaged = false;
  let newDeliveryTotal = 0;
  let newActualDeliveryTotal = 0;
  let newDeliverySubsidyTotal = 0;
  const unavailableDestinations: Array<{ vendorId: string; vendorName: string; reason: string }> = [];

  const updatedGroups = (quote.vendorGroups || []).map((group: any) => {
    const profile = profilesMap[group.vendorId];
    if (!profile || profile.status === 'draft') {
      // Fall back to existing legacy rate on this group if vendor has no active profile yet
      newDeliveryTotal += Number(group.vendorDeliveryFee || 0);
      newActualDeliveryTotal += Number(group.actualVendorDeliveryFee || group.vendorDeliveryFee || 0);
      newDeliverySubsidyTotal += Number(group.vendorDeliverySubsidy || 0);
      return {
        ...group,
        deliveryPricingMode: 'legacy_default',
      };
    }

    appliedAnyVendorManaged = true;

    // Pick highest handling surcharge class within this single shipment (never double-charge base fee!)
    const classOrder: Record<ShippingClassKey, number> = {
      standard: 0,
      fragile: 1,
      bulky: 2,
      oversized_monitor: 3,
    };
    let highestClass: ShippingClassKey = 'standard';
    let firstPreorderDispatch: PreorderDispatchSchedule | null = null;
    for (const item of group.items || []) {
      const cls = extractShippingClassFromListing(item.listing || {});
      if (classOrder[cls] > classOrder[highestClass]) {
        highestClass = cls;
      }
      if (!firstPreorderDispatch && group.fulfillmentType === 'preorder') {
        firstPreorderDispatch = extractPreorderDispatchFromListing(item.listing || {});
      }
    }

    const estimate: DeliveryEstimateResult = calculateVendorDeliveryEstimate({
      profile,
      destinationState: canonicalDest,
      destinationCity: destinationCity || null,
      shippingClass: highestClass,
      fulfillmentType: group.fulfillmentType === 'preorder' ? 'preorder' : 'ready_stock',
      preorderDispatch: firstPreorderDispatch,
    });

    if (!estimate.available || estimate.totalDeliveryFeeNaira === null) {
      unavailableDestinations.push({
        vendorId: group.vendorId,
        vendorName: group.vendorName,
        reason:
          estimate.unavailableReason ||
          `${group.vendorName} does not deliver to ${canonicalDest}.`,
      });
      return {
        ...group,
        deliveryPricingMode: 'vendor_managed',
        deliveryEstimate: estimate,
        deliveryAvailable: false,
        deliveryUnavailableReason:
          estimate.unavailableReason || `Unavailable to ${canonicalDest}.`,
        dispatchLocationLabel: estimate.dispatchLocationLabel,
        destinationState: canonicalDest,
        deliveryProfileVersion: profile.profileVersion,
        vendorDeliveryFee: 0,
        actualVendorDeliveryFee: 0,
        vendorDeliverySubsidy: 0,
      };
    }

    const shipmentFee = Math.max(0, Math.round(estimate.totalDeliveryFeeNaira));
    newDeliveryTotal += shipmentFee;
    newActualDeliveryTotal += shipmentFee;

    return {
      ...group,
      deliveryPricingMode: 'vendor_managed',
      deliveryAvailable: true,
      isFreeDelivery: estimate.isFree,
      deliveryRuleType: estimate.ruleType,
      deliveryZoneScope: estimate.zoneScope,
      dispatchLocationLabel: estimate.dispatchLocationLabel,
      destinationState: canonicalDest,
      deliveryProfileVersion: profile.profileVersion,
      shippingClass: highestClass,
      shippingClassSurchargeNaira: estimate.shippingClassSurchargeNaira,
      baseDeliveryFeeNaira: estimate.baseFeeNaira,
      vendorDeliveryFee: shipmentFee,
      actualVendorDeliveryFee: shipmentFee,
      vendorDeliverySubsidy: 0,
      estimatedDeliveryWindow:
        group.fulfillmentType === 'preorder'
          ? estimate.estimatedArrivalLabel || estimate.etaLabel
          : estimate.etaLabel,
      expectedDispatchLabel: estimate.expectedDispatchLabel || null,
      estimatedDeliveryStart:
        estimate.estimatedArrivalStartIso || group.estimatedDeliveryStart,
      estimatedDeliveryEnd:
        estimate.estimatedArrivalEndIso || group.estimatedDeliveryEnd,
      deliveryEstimate: estimate,
    };
  });

  if (!appliedAnyVendorManaged) {
    return {
      quote,
      deliveryPricingMode: 'legacy_platform_capped',
      destinationState: canonicalDest,
      unavailableDestinations,
    };
  }

  const eligibleSubtotal = Number(quote.eligibleSubtotalNaira ?? quote.subtotal ?? 0);
  const customerFee = Number(quote.customer_platform_service_fee ?? 0);
  const platformDiscount = Number(quote.platformDiscountNaira ?? 0);
  const referralDiscount = Number(quote.referralDiscount ?? 0);
  const customerProcessingShare = Number(quote.customerProcessingShareNaira ?? 0);

  const nextTotal = Math.max(
    0,
    eligibleSubtotal +
      customerFee +
      newDeliveryTotal +
      customerProcessingShare -
      platformDiscount -
      referralDiscount
  );

  const nextQuote = {
    ...quote,
    vendorGroups: updatedGroups,
    deliveryFeeTotal: newDeliveryTotal,
    actualDeliveryCostTotal: newActualDeliveryTotal,
    deliverySubsidyTotal: newDeliverySubsidyTotal,
    subsidyPayer: newDeliverySubsidyTotal > 0 ? 'platform' : 'none',
    deliveryCapApplied: false, // Vendor-managed pricing does NOT silently apply legacy ₦3,500 cap
    deliveryPricingMode: 'vendor_managed',
    destinationState: canonicalDest,
    destinationCity: destinationCity || null,
    totalAmount: nextTotal,
    unavailableDestinations,
    hasBlockingIssues: Boolean(quote.hasBlockingIssues) || unavailableDestinations.length > 0,
  };

  return {
    quote: nextQuote,
    deliveryPricingMode: 'vendor_managed',
    destinationState: canonicalDest,
    unavailableDestinations,
  };
}
