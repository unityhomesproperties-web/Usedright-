import type {
  DeviceListing,
  LaptopConditionReport,
  PhoneConditionReport,
  ProductVariation,
  VendorStorefront,
} from '../types/marketplace';
import type { CampaignDto } from './apiClient';
import { formatNaira } from './marketplace';
import {
  formatCustomerConditionLabel,
} from './deviceSpecs';
import {
  normalizePreorderDeliveryWindow,
  PREORDER_SOURCING_STATUS_LABELS,
  type PreorderPhotoKind,
  type PreorderSourcingStatus,
} from './preorderEngine';
import { getVariationAvailableStock } from './productConfig';

export interface QuickViewSpecItem {
  label: string;
  value: string;
}

export type QuickViewFulfilmentType = 'ready_stock' | 'preorder';

export interface QuickViewFulfilmentInfo {
  type: QuickViewFulfilmentType;
  isPreorder: boolean;
  badgeLabel: 'PRE-ORDER' | 'READY FOR DELIVERY';
  isNotYetInspected: boolean;
  availableStock: number | null;
  stockSummaryLabel: string;
  sourcingCountry: string | null;
  sourcingStatus: PreorderSourcingStatus | null;
  sourcingStatusLabel: string | null;
  deliveryEstimateLabel: string | null;
  deliveryEstimateNotice: string | null;
  photoKind: PreorderPhotoKind | null;
  photoKindLabel: string | null;
  conditionExpectation: string | null;
  warrantyLabel: string | null;
  deliveryFeeLabel: string | null;
}

export interface QuickViewCampaignInfo {
  id: string;
  title: string;
  campaignType: string;
  badgeLabel: string;
  discountLabel: string | null;
  endsAt: string | null;
  source: string;
}

export type QuickViewAnalyticsEventName =
  | 'quick_view_opened'
  | 'quick_view_closed'
  | 'quick_view_product_viewed'
  | 'quick_view_view_full_details'
  | 'quick_view_add_to_cart'
  | 'quick_view_add_to_wishlist'
  | 'quick_view_variant_selected'
  | 'quick_view_load_failure';

export interface QuickViewAnalyticsEvent {
  event: QuickViewAnalyticsEventName;
  listingId: string;
  category: string;
  fulfilmentType: QuickViewFulfilmentType;
  deviceType: string;
  campaignSource: string | null;
  entrySource: string | null;
  variantId: string | null;
  errorReason: string | null;
  timestamp: string;
}

type QuickViewAnalyticsListener = (event: QuickViewAnalyticsEvent) => void;

const analyticsListeners = new Set<QuickViewAnalyticsListener>();

export function subscribeQuickViewAnalytics(
  listener: QuickViewAnalyticsListener
): () => void {
  analyticsListeners.add(listener);
  return () => {
    analyticsListeners.delete(listener);
  };
}

/**
 * Emits privacy-safe, non-PII Quick View analytics events without counting opens
 * as full Product Detail Page views. No backend telemetry is fabricated.
 */
export function trackQuickViewEvent(input: {
  event: QuickViewAnalyticsEventName;
  listingId: string;
  category?: string;
  fulfilmentType?: QuickViewFulfilmentType;
  deviceType?: string;
  campaignSource?: string | null;
  entrySource?: string | null;
  variantId?: string | null;
  errorReason?: string | null;
}): QuickViewAnalyticsEvent {
  const payload: QuickViewAnalyticsEvent = {
    event: input.event,
    listingId: String(input.listingId || '').slice(0, 128),
    category: String(input.category || 'unknown').slice(0, 64),
    fulfilmentType: input.fulfilmentType === 'preorder' ? 'preorder' : 'ready_stock',
    deviceType: String(input.deviceType || 'unknown').slice(0, 64),
    campaignSource: input.campaignSource ? String(input.campaignSource).slice(0, 80) : null,
    entrySource: input.entrySource ? String(input.entrySource).slice(0, 80) : null,
    variantId: input.variantId ? String(input.variantId).slice(0, 128) : null,
    errorReason: input.errorReason ? String(input.errorReason).slice(0, 160) : null,
    timestamp: new Date().toISOString(),
  };

  for (const listener of analyticsListeners) {
    try {
      listener(payload);
    } catch {
      // Never let analytics listeners disrupt UI interactions
    }
  }

  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent<QuickViewAnalyticsEvent>('urplug:quick-view-event', {
          detail: payload,
        })
      );
    } catch {
      // Ignore environments without window event dispatch support
    }
  }

  return payload;
}

/**
 * Lightweight request-ID + AbortController guard so rapid open/close/product
 * switching never lets stale async responses overwrite the active Quick View.
 */
export function createQuickViewRequestGuard() {
  let activeSeq = 0;
  let activeController: AbortController | null = null;

  return {
    begin(): { seq: number; signal: AbortSignal } {
      if (activeController) {
        activeController.abort();
      }
      activeSeq += 1;
      activeController = new AbortController();
      return { seq: activeSeq, signal: activeController.signal };
    },
    isCurrent(seq: number): boolean {
      return seq === activeSeq && !(activeController?.signal.aborted);
    },
    cancel(): void {
      activeSeq += 1;
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    },
  };
}

function cleanText(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      !trimmed ||
      trimmed === 'N/A' ||
      trimmed === 'n/a' ||
      trimmed === 'Unknown' ||
      trimmed === 'Standard' ||
      trimmed === 'Not specified'
    ) {
      return null;
    }
    return trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return String(value);
  }
  return null;
}

function readMapValue(
  maps: Array<Record<string, unknown> | undefined>,
  keys: string[]
): string | null {
  for (const map of maps) {
    if (!map) continue;
    for (const key of keys) {
      if (key in map) {
        const cleaned = cleanText(map[key]);
        if (cleaned) return cleaned;
      }
    }
    // Case-insensitive fallback match
    const lowerKeys = new Set(keys.map((k) => k.toLowerCase()));
    for (const [k, v] of Object.entries(map)) {
      if (lowerKeys.has(k.toLowerCase())) {
        const cleaned = cleanText(v);
        if (cleaned) return cleaned;
      }
    }
  }
  return null;
}

function formatPhotoKindLabel(kind: string | null): {
  kind: PreorderPhotoKind | null;
  label: string | null;
} {
  if (kind === 'actual_unit') {
    return { kind: 'actual_unit', label: 'Actual unit photo' };
  }
  if (kind === 'representative_model') {
    return { kind: 'representative_model', label: 'Representative model photo' };
  }
  if (kind === 'supplier_reference') {
    return { kind: 'supplier_reference', label: 'Supplier reference photo' };
  }
  return { kind: null, label: null };
}

/**
 * Checks whether a listing is publicly eligible for display in Quick View.
 * Returns a human-readable message if ineligible, or null when safe to show.
 */
export function getQuickViewEligibilityError(
  listing: DeviceListing | null | undefined,
  vendor?: VendorStorefront | null
): string | null {
  if (!listing) {
    return 'This product could not be found.';
  }
  if (vendor?.isSuspended) {
    return 'This vendor store is currently unavailable.';
  }
  const normalizedListingStatus = String(listing.listingStatus || '').trim().toLowerCase();
  if (
    normalizedListingStatus === 'archived' ||
    normalizedListingStatus === 'draft' ||
    normalizedListingStatus === 'paused' ||
    normalizedListingStatus === 'rejected' ||
    normalizedListingStatus === 'pending_review' ||
    normalizedListingStatus === 'deleted'
  ) {
    return 'This listing is no longer available for preview.';
  }
  if (listing.status && listing.status !== 'Active') {
    if (listing.status === 'Sold') {
      return 'This item has already been sold.';
    }
    return 'This listing is currently unavailable.';
  }
  if (listing.isSold) {
    return 'This item has already been sold.';
  }
  return null;
}

/**
 * Resolves the active campaign for a listing strictly suppressing paused,
 * ended, draft, future-dated, or expired campaigns.
 */
export function resolveQuickViewCampaign(
  listing: DeviceListing,
  activeCampaigns: CampaignDto[] = [],
  nowMs: number = Date.now()
): QuickViewCampaignInfo | null {
  const matches = activeCampaigns.filter((c) => {
    if (c.status !== 'active') return false;
    if (c.startsAt) {
      const startMs = Date.parse(c.startsAt);
      if (Number.isFinite(startMs) && startMs > nowMs) return false;
    }
    if (c.endsAt) {
      const endMs = Date.parse(c.endsAt);
      if (Number.isFinite(endMs) && endMs <= nowMs) return false;
    }
    if (c.vendorId && c.vendorId !== listing.sellerId) return false;
    if (Array.isArray(c.eligibleListingIds) && c.eligibleListingIds.length > 0) {
      return c.eligibleListingIds.includes(listing.id);
    }
    if (Array.isArray(c.eligibleCategories) && c.eligibleCategories.length > 0) {
      return c.eligibleCategories.includes(listing.category);
    }
    return true;
  });

  if (matches.length === 0) return null;

  const picked =
    matches.find(
      (c) =>
        String(c.campaignType).toLowerCase().includes('holiday') ||
        c.title.toLowerCase().includes('holiday') ||
        c.title.toLowerCase().includes('christmas')
    ) ||
    matches.find((c) => c.campaignType === 'starter_pack') ||
    matches.find((c) => c.campaignType === 'black_friday') ||
    matches.find((c) => c.campaignType === 'flash_sale') ||
    matches[0];

  let badgeLabel = 'PROMO DEAL';
  let discountLabel: string | null = null;
  if (
    String(picked.campaignType).toLowerCase().includes('holiday') ||
    picked.title.toLowerCase().includes('holiday') ||
    picked.title.toLowerCase().includes('christmas')
  ) {
    badgeLabel =
      picked.discountValue && picked.discountType === 'percentage'
        ? `HOLIDAY · ${picked.discountValue}% OFF`
        : 'HOLIDAY DEAL';
  } else if (picked.campaignType === 'starter_pack') {
    badgeLabel = 'STARTER PACK';
  } else if (picked.campaignType === 'black_friday') {
    badgeLabel = 'BLACK FRIDAY';
  } else if (picked.campaignType === 'flash_sale') {
    badgeLabel = 'FLASH SALE';
  } else if (picked.discountValue > 0) {
    badgeLabel =
      picked.discountType === 'percentage'
        ? `${picked.discountValue}% OFF`
        : `${formatNaira(Number(picked.discountValue))} OFF`;
  }

  if (picked.discountValue > 0) {
    discountLabel =
      picked.discountType === 'percentage'
        ? `${picked.discountValue}% off campaign`
        : `${formatNaira(Number(picked.discountValue))} off campaign`;
  } else if (picked.discountType === 'free_delivery') {
    discountLabel = 'Free delivery campaign';
  } else if (picked.discountType === 'free_gift') {
    discountLabel = 'Includes promo gift';
  }

  return {
    id: picked.id,
    title: picked.title,
    campaignType: String(picked.campaignType),
    badgeLabel,
    discountLabel,
    endsAt: picked.endsAt || null,
    source: `campaign:${picked.id}`,
  };
}

/**
 * Resolves fulfilment-accurate state for the active listing and selected variant.
 * Never leaks ready-stock counts onto pre-order items and respects per-variant
 * fulfilment overrides for mixed-fulfilment listings.
 */
export function getQuickViewFulfilmentInfo(
  listing: DeviceListing,
  selectedVariation?: ProductVariation | null
): QuickViewFulfilmentInfo {
  const variantExt = selectedVariation as
    | (ProductVariation & {
        availabilityType?: string;
        preorderMeta?: Record<string, unknown> | null;
      })
    | undefined
    | null;

  const variantAvailability = cleanText(
    variantExt?.availabilityType || variantExt?.specs?.availabilityType
  )?.toLowerCase();

  const listingAvailability = cleanText(listing.availabilityType)?.toLowerCase();

  const isPreorder =
    variantAvailability === 'preorder'
      ? true
      : variantAvailability === 'ready_stock'
      ? false
      : listingAvailability === 'preorder';

  const listingMeta = (listing.preorderMeta ||
    (listing as { preorderMetaJson?: Record<string, unknown> }).preorderMetaJson ||
    {}) as Record<string, unknown>;
  const variantMeta = (variantExt?.preorderMeta || {}) as Record<string, unknown>;
  const meta: Record<string, unknown> = { ...listingMeta, ...variantMeta };

  const warrantyLabel =
    listing.warrantyDays && listing.warrantyDays > 0
      ? `${listing.warrantyDays}-day vendor warranty`
      : listing.warrantyMonths && listing.warrantyMonths > 0
      ? `${listing.warrantyMonths}-month vendor warranty`
      : null;

  const deliveryFeeLabel = listing.freeDeliveryEligible
    ? 'Free delivery eligible'
    : typeof listing.deliveryFee === 'number' && listing.deliveryFee > 0
    ? `Est. delivery from ${formatNaira(listing.deliveryFee)}`
    : null;

  if (isPreorder) {
    const rawSourcingStatus = cleanText(meta.sourcingStatus) as PreorderSourcingStatus | null;
    const sourcingStatus: PreorderSourcingStatus =
      rawSourcingStatus && rawSourcingStatus in PREORDER_SOURCING_STATUS_LABELS
        ? rawSourcingStatus
        : 'not_yet_ordered';
    const isNotYetInspected = sourcingStatus !== 'arrived_vendor_warehouse';
    const sourcingCountry = cleanText(meta.sourcingCountry || meta.sourcingRegion);

    const normalizedWin = normalizePreorderDeliveryWindow(meta);
    const deliveryEstimateLabel = normalizedWin
      ? `Est. ${normalizedWin.min === normalizedWin.max ? normalizedWin.min : `${normalizedWin.min}–${normalizedWin.max}`} ${
          normalizedWin.min === 1 && normalizedWin.max === 1
            ? normalizedWin.unit === 'weeks'
              ? 'week'
              : 'day'
            : normalizedWin.unit
        }`
      : null;

    const rawPhotoKind = cleanText(meta.photoKind);
    const { kind: photoKind, label: photoKindLabel } = formatPhotoKindLabel(
      rawPhotoKind || 'representative_model'
    );

    return {
      type: 'preorder',
      isPreorder: true,
      badgeLabel: 'PRE-ORDER',
      isNotYetInspected,
      availableStock: null,
      stockSummaryLabel: 'Sourced after order confirmation',
      sourcingCountry,
      sourcingStatus,
      sourcingStatusLabel: PREORDER_SOURCING_STATUS_LABELS[sourcingStatus],
      deliveryEstimateLabel,
      deliveryEstimateNotice: deliveryEstimateLabel
        ? 'Estimated arrival range only — international sourcing and customs timelines are not guaranteed.'
        : 'Timeline confirmed after sourcing — international arrival dates are not guaranteed.',
      photoKind,
      photoKindLabel,
      conditionExpectation: cleanText(meta.conditionExpectation),
      warrantyLabel,
      deliveryFeeLabel,
    };
  }

  const rawStock = selectedVariation
    ? getVariationAvailableStock(selectedVariation)
    : Math.max(0, (listing.stockQuantity ?? 1) - (listing.reservedQuantity ?? 0));
  const availableStock = Math.max(0, Math.floor(rawStock));

  const stockSummaryLabel =
    availableStock <= 0
      ? 'Currently out of stock'
      : availableStock === 1
      ? '1 unit ready to ship'
      : `${availableStock} units ready to ship`;

  return {
    type: 'ready_stock',
    isPreorder: false,
    badgeLabel: 'READY FOR DELIVERY',
    isNotYetInspected: false,
    availableStock,
    stockSummaryLabel,
    sourcingCountry: null,
    sourcingStatus: null,
    sourcingStatusLabel: null,
    deliveryEstimateLabel: null,
    deliveryEstimateNotice: null,
    photoKind: 'actual_unit',
    photoKindLabel: 'Actual unit photo',
    conditionExpectation: null,
    warrantyLabel,
    deliveryFeeLabel,
  };
}

export function formatQuickViewConditionLabel(
  listing: DeviceListing,
  selectedVariation?: ProductVariation | null,
  isPreorderNotYetInspected = false
): string {
  const conditionType = cleanText(listing.conditionType)?.toLowerCase();
  if (conditionType === 'new' || listing.condition === 'Brand-New') {
    return 'Brand New';
  }
  if (conditionType === 'open_box') {
    return 'Open Box';
  }
  if (conditionType === 'for_parts') {
    return 'For Parts';
  }
  const gradeRaw = selectedVariation?.cosmeticGrade || selectedVariation?.grade || listing.cosmeticGrade;
  const gradeLabel = formatCustomerConditionLabel(gradeRaw);
  if (isPreorderNotYetInspected) {
    return `Expected: ${gradeLabel}`;
  }
  return conditionType === 'refurbished'
    ? `Refurbished · ${gradeLabel}`
    : `Pre-owned · ${gradeLabel}`;
}

/**
 * Extracts at most 6 non-empty, non-fabricated, category-relevant product specs
 * from actual listing and variant fields (omitting missing or placeholder values).
 */
export function extractQuickViewSpecs(
  listing: DeviceListing,
  selectedVariation?: ProductVariation | null,
  options?: { isPreorderNotYetInspected?: boolean }
): QuickViewSpecItem[] {
  const isPreorderUninspected =
    options?.isPreorderNotYetInspected ??
    (cleanText(listing.availabilityType)?.toLowerCase() === 'preorder' &&
      cleanText(
        (listing.preorderMeta as Record<string, unknown> | undefined)?.sourcingStatus
      ) !== 'arrived_vendor_warehouse');

  const category = String(listing.category || '').trim().toLowerCase();
  const attrs = listing.categoryAttributes as Record<string, unknown> | undefined;
  const subAttrs = listing.subcategorySpecs as Record<string, unknown> | undefined;
  const catSpecs = listing.categorySpecs as Record<string, unknown> | undefined;
  const varSpecs = selectedVariation?.specs as Record<string, unknown> | undefined;
  const maps: Array<Record<string, unknown> | undefined> = [
    varSpecs,
    attrs,
    subAttrs,
    catSpecs,
  ];

  const phoneReport = listing.conditionReport as Partial<PhoneConditionReport> | undefined;
  const laptopReport = listing.conditionReport as Partial<LaptopConditionReport> | undefined;

  const specs: QuickViewSpecItem[] = [];
  const usedLabels = new Set<string>();

  const pushSpec = (label: string, value: string | null | undefined) => {
    if (specs.length >= 6) return;
    const cleaned = cleanText(value);
    if (!cleaned) return;
    // Never show verified inspection claims on uninspected pre-orders
    if (
      isPreorderUninspected &&
      /(original,\s*verified|fully functional|works like new)/i.test(cleaned)
    ) {
      return;
    }
    const key = label.toLowerCase();
    if (usedLabels.has(key)) return;
    usedLabels.add(key);
    specs.push({ label, value: cleaned });
  };

  const storage =
    cleanText(selectedVariation?.storage) ||
    cleanText(listing.storage) ||
    cleanText(listing.storageCapacity) ||
    readMapValue(maps, ['storage', 'storageCapacity', 'Storage Size', 'capacity', 'internalStorage']);
  const ram =
    cleanText(selectedVariation?.ram) ||
    cleanText(listing.ram) ||
    cleanText(laptopReport?.ramSpecification) ||
    readMapValue(maps, ['ram', 'memory', 'RAM / Memory']);
  const processor =
    cleanText(selectedVariation?.processor) ||
    cleanText(listing.processor) ||
    cleanText(laptopReport?.processorSpecification) ||
    readMapValue(maps, ['processor', 'chipset', 'cpu', 'Operating System / Chip']);
  const screenSize =
    cleanText(selectedVariation?.screenSize) ||
    cleanText(listing.screenSize) ||
    readMapValue(maps, ['screenSize', 'Screen Size', 'displaySize']);
  const color = cleanText(selectedVariation?.color || selectedVariation?.colour || listing.color);
  const simOrConn =
    cleanText(selectedVariation?.connectivity) ||
    cleanText(listing.connectivity) ||
    cleanText(selectedVariation?.simStatus) ||
    cleanText(listing.simStatus) ||
    (listing.isWifiOnly ? 'Wi-Fi Only' : null) ||
    readMapValue(maps, ['connectivity', 'Connectivity / 5G', 'simStatus', 'network']);

  const batteryHealthNum =
    typeof selectedVariation?.batteryHealth === 'number' && selectedVariation.batteryHealth > 0
      ? Math.round(selectedVariation.batteryHealth)
      : !isPreorderUninspected &&
        typeof listing.batteryHealth === 'number' &&
        listing.batteryHealth > 0
      ? Math.round(listing.batteryHealth)
      : !isPreorderUninspected &&
        typeof phoneReport?.batteryHealth === 'number' &&
        phoneReport.batteryHealth > 0
      ? Math.round(phoneReport.batteryHealth)
      : null;

  const batteryCyclesNum =
    !isPreorderUninspected && listing.batteryCycleCountStatus !== 'not_available' && listing.batteryCycleCountStatus !== 'not_disclosed'
      ? typeof selectedVariation?.batteryCycles === 'number' && selectedVariation.batteryCycles >= 0
        ? Math.round(selectedVariation.batteryCycles)
        : typeof listing.batteryCycleCount === 'number' && listing.batteryCycleCount >= 0
        ? Math.round(listing.batteryCycleCount)
        : null
      : null;

  if (category === 'phones') {
    pushSpec('Storage', storage);
    pushSpec('RAM', ram);
    pushSpec('Color', color);
    pushSpec('SIM / Network', simOrConn);
    if (!isPreorderUninspected && batteryHealthNum) {
      pushSpec('Battery Health', `${batteryHealthNum}%`);
    }
    pushSpec('Screen', screenSize);
    pushSpec('Chipset', processor);
  } else if (category === 'laptops') {
    pushSpec('Processor', processor);
    pushSpec('RAM', ram);
    pushSpec('Storage', storage);
    pushSpec('Screen', screenSize);
    pushSpec(
      'Graphics',
      cleanText(selectedVariation?.graphics) ||
        cleanText(laptopReport?.graphics) ||
        readMapValue(maps, ['graphics', 'gpu', 'graphicsCard'])
    );
    if (!isPreorderUninspected && batteryCyclesNum !== null) {
      pushSpec('Battery Cycles', `${batteryCyclesNum}`);
    } else {
      pushSpec('Keyboard', cleanText(selectedVariation?.keyboardLayout) || cleanText(laptopReport?.keyboardLayout));
    }
    pushSpec('Color', color);
  } else if (category === 'cameras') {
    pushSpec('Camera Type', readMapValue(maps, ['cameraType', 'bodyType', 'type', 'system']));
    pushSpec('Sensor', readMapValue(maps, ['sensorFormat', 'sensor', 'sensorSize']));
    pushSpec('Megapixels', readMapValue(maps, ['megapixels', 'resolution', 'effectivePixels']));
    pushSpec('Lens Mount', readMapValue(maps, ['lensMount', 'mount']));
    if (
      !isPreorderUninspected &&
      typeof listing.cameraShutterCount === 'number' &&
      listing.cameraShutterCount > 0
    ) {
      pushSpec('Shutter Count', listing.cameraShutterCount.toLocaleString('en-NG'));
    }
    pushSpec('Lens Included', readMapValue(maps, ['lensIncluded', 'includedLens', 'kitLens']));
    pushSpec('Video', readMapValue(maps, ['videoResolution', 'video', 'maxVideo']));
  } else if (category === 'gaming') {
    pushSpec('Edition', cleanText(selectedVariation?.edition) || cleanText(listing.edition) || readMapValue(maps, ['edition', 'consoleEdition', 'discEdition']));
    pushSpec('Storage', storage);
    pushSpec('Model / Year', cleanText(listing.modelNumber) || cleanText(listing.modelYear));
    pushSpec('Controllers', readMapValue(maps, ['controllersIncluded', 'controllerCount', 'controllers']));
    pushSpec('Connectivity', simOrConn);
    pushSpec('Color', color);
  } else if (category === 'tablets') {
    pushSpec('Storage', storage);
    pushSpec('Screen', screenSize);
    pushSpec('Connectivity', simOrConn);
    pushSpec('RAM', ram);
    pushSpec('Chipset', processor);
    pushSpec('Color', color);
  } else if (category === 'smartwatches') {
    pushSpec('Case Size', cleanText(selectedVariation?.caseSize) || cleanText(listing.caseSize) || readMapValue(maps, ['caseSize', 'size']));
    pushSpec('Connectivity', simOrConn);
    pushSpec('Band', cleanText(selectedVariation?.bandColor) || cleanText(selectedVariation?.bandSize) || readMapValue(maps, ['bandType', 'bandColor', 'strap']));
    if (!isPreorderUninspected && batteryHealthNum) {
      pushSpec('Battery Health', `${batteryHealthNum}%`);
    }
    pushSpec('Color', color);
    pushSpec('Model Year', cleanText(listing.modelYear));
  } else if (category === 'audio') {
    pushSpec('Type', readMapValue(maps, ['audioType', 'formFactor', 'type', 'style']));
    pushSpec('Connectivity', simOrConn);
    pushSpec('ANC', readMapValue(maps, ['noiseCancellation', 'anc', 'activeNoiseCancellation']));
    pushSpec('Edition', cleanText(selectedVariation?.edition) || cleanText(listing.edition));
    pushSpec('Color', color);
    pushSpec('Battery Life', readMapValue(maps, ['batteryLife', 'playtime']));
  } else {
    pushSpec('Brand', cleanText(listing.brand));
    pushSpec('Model', cleanText(listing.model));
    pushSpec('Storage', storage);
    pushSpec('Screen', screenSize);
    pushSpec('Connectivity', simOrConn);
    pushSpec('Color', color);
  }

  return specs.slice(0, 6);
}
