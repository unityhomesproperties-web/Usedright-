import {
  isValidCanonicalNigerianState,
  matchCanonicalNigerianState,
  NIGERIA_ALL_STATES,
} from './nigerianStates.ts';

export type DeliveryRuleType = 'default' | 'custom' | 'free' | 'unavailable';
export type DeliveryZoneScope = 'local' | 'same_state' | 'interstate';
export type ShippingClassKey = 'standard' | 'fragile' | 'bulky' | 'oversized_monitor';

export const MAX_REASONABLE_DELIVERY_FEE_NAIRA = 500_000;
export const DEFAULT_SUSPICIOUS_DELIVERY_FEE_THRESHOLD_NAIRA = 25_000;

export const SHIPPING_CLASS_LABELS: Record<ShippingClassKey, string> = {
  standard: 'Standard Gadget',
  fragile: 'Fragile Handling (Cameras / Glass)',
  bulky: 'Bulky Equipment (Desktops / Consoles)',
  oversized_monitor: 'Oversized Monitor / TV Box',
};

export interface VendorDeliveryStateRuleDto {
  stateName: string; // canonical 36 states + 'Abuja (FCT)'
  ruleType: DeliveryRuleType;
  feeNaira: number | null; // 0 explicitly means free when ruleType === 'free'
  etaMinDays?: number | null;
  etaMaxDays?: number | null;
  notes?: string | null;
}

export interface VendorDeliveryProfileDto {
  id: string;
  vendorId: string;
  dispatchCountry: string;
  dispatchState: string;
  dispatchCityOrLga: string;
  localAreaKeywords: string[];
  currency: 'NGN';
  localDeliveryFeeNaira: number;
  sameStateDeliveryFeeNaira: number;
  defaultInterstateFeeNaira: number;
  localEtaMinDays: number;
  localEtaMaxDays: number;
  sameStateEtaMinDays: number;
  sameStateEtaMaxDays: number;
  interstateEtaMinDays: number;
  interstateEtaMaxDays: number;
  shippingClassSurcharges: Partial<Record<ShippingClassKey, number>>;
  profileVersion: number;
  status: 'active' | 'draft' | 'flagged_review';
  suspiciousPricingFlag: boolean;
  suspiciousPricingNotes?: string | null;
  stateRules: VendorDeliveryStateRuleDto[];
  updatedByUid?: string | null;
  updatedAt?: string;
}

export interface DeliveryEstimateResult {
  configured: boolean;
  available: boolean;
  isFree: boolean;
  zoneScope: DeliveryZoneScope;
  ruleType: DeliveryRuleType | 'unconfigured';
  dispatchLocationLabel: string;
  dispatchState: string;
  dispatchCityOrLga: string;
  destinationState: string;
  destinationCity?: string | null;
  baseFeeNaira: number | null;
  shippingClass: ShippingClassKey;
  shippingClassSurchargeNaira: number;
  totalDeliveryFeeNaira: number | null;
  etaMinDays: number | null;
  etaMaxDays: number | null;
  etaLabel: string;
  profileVersion: number | null;
  unavailableReason?: string;
  // Pre-order dual estimate separation
  expectedDispatchLabel?: string | null;
  expectedDispatchStartIso?: string | null;
  expectedDispatchEndIso?: string | null;
  estimatedArrivalStartIso?: string | null;
  estimatedArrivalEndIso?: string | null;
  estimatedArrivalLabel?: string | null;
  isGuaranteed: false;
}

export interface PreorderDispatchSchedule {
  expectedDispatchMode?: 'exact' | 'range' | 'lead_time';
  expectedDispatchDate?: string | null; // YYYY-MM-DD
  expectedDispatchStart?: string | null; // YYYY-MM-DD
  expectedDispatchEnd?: string | null; // YYYY-MM-DD
  estimatedDispatchDaysMin?: number | null;
  estimatedDispatchDaysMax?: number | null;
}

/**
 * Adds business days (skipping Saturdays & Sundays) to a base date.
 */
export function addBusinessDays(baseDate: Date, businessDays: number): Date {
  const days = Math.max(0, Math.round(businessDays));
  const result = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
  let added = 0;
  while (added < days) {
    result.setUTCDate(result.getUTCDate() + 1);
    const dow = result.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      added += 1;
    }
  }
  return result;
}

export function formatShortDate(isoOrDate: Date | string): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function resolveExpectedDispatchWindow(
  schedule?: PreorderDispatchSchedule | null,
  now: Date = new Date()
): {
  mode: 'exact' | 'range' | 'lead_time' | 'unspecified';
  startDate: Date | null;
  endDate: Date | null;
  label: string;
} {
  if (!schedule) {
    return { mode: 'unspecified', startDate: null, endDate: null, label: 'Expected dispatch not yet specified' };
  }

  // Exact dispatch date
  if (schedule.expectedDispatchMode === 'exact' && schedule.expectedDispatchDate) {
    const parsed = new Date(`${schedule.expectedDispatchDate.slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        mode: 'exact',
        startDate: parsed,
        endDate: parsed,
        label: `Expected dispatch: ${formatShortDate(parsed)} (estimate)`,
      };
    }
  }

  // Date range
  if (schedule.expectedDispatchStart && schedule.expectedDispatchEnd) {
    const start = new Date(`${schedule.expectedDispatchStart.slice(0, 10)}T00:00:00.000Z`);
    const end = new Date(`${schedule.expectedDispatchEnd.slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end >= start) {
      if (start.getTime() === end.getTime()) {
        return {
          mode: 'exact',
          startDate: start,
          endDate: end,
          label: `Expected dispatch: ${formatShortDate(start)} (estimate)`,
        };
      }
      return {
        mode: 'range',
        startDate: start,
        endDate: end,
        label: `Expected dispatch: ${formatShortDate(start)} – ${formatShortDate(end)} (estimate)`,
      };
    }
  }

  // Lead-time days fallback
  const minD = Number(schedule.estimatedDispatchDaysMin);
  const maxD = Number(schedule.estimatedDispatchDaysMax);
  if (Number.isFinite(minD) && minD >= 0 && Number.isFinite(maxD) && maxD >= minD) {
    const start = addBusinessDays(now, minD);
    const end = addBusinessDays(now, maxD);
    return {
      mode: 'lead_time',
      startDate: start,
      endDate: end,
      label:
        minD === maxD
          ? `Expected dispatch: ~${minD} business days (${formatShortDate(start)})`
          : `Expected dispatch: ${minD}–${maxD} business days (${formatShortDate(start)} – ${formatShortDate(end)})`,
    };
  }

  return { mode: 'unspecified', startDate: null, endDate: null, label: 'Expected dispatch subject to supplier confirmation' };
}

export function validateDeliveryProfileInput(input: {
  dispatchState: string;
  dispatchCityOrLga: string;
  localDeliveryFeeNaira: number;
  sameStateDeliveryFeeNaira: number;
  defaultInterstateFeeNaira: number;
  localEtaMinDays: number;
  localEtaMaxDays: number;
  sameStateEtaMinDays: number;
  sameStateEtaMaxDays: number;
  interstateEtaMinDays: number;
  interstateEtaMaxDays: number;
  shippingClassSurcharges?: Partial<Record<ShippingClassKey, number>>;
  stateRules?: VendorDeliveryStateRuleDto[];
  suspiciousThresholdNaira?: number;
}): {
  valid: boolean;
  errors: string[];
  suspiciousFlag: boolean;
  suspiciousReasons: string[];
  normalizedStateRules: VendorDeliveryStateRuleDto[];
} {
  const errors: string[] = [];
  const suspiciousReasons: string[] = [];
  const threshold = input.suspiciousThresholdNaira ?? DEFAULT_SUSPICIOUS_DELIVERY_FEE_THRESHOLD_NAIRA;

  const canonicalDispatch = matchCanonicalNigerianState(input.dispatchState);
  if (!canonicalDispatch || !isValidCanonicalNigerianState(canonicalDispatch)) {
    errors.push('Select a valid Nigerian dispatch state or Abuja (FCT).');
  }
  if (!String(input.dispatchCityOrLga || '').trim() || String(input.dispatchCityOrLga).trim().length < 2) {
    errors.push('Provide your dispatch city or LGA (e.g., Ikeja, Wuse II, Port Harcourt).');
  }

  const checkFee = (val: number, label: string) => {
    if (!Number.isFinite(val) || !Number.isInteger(val)) {
      errors.push(`${label} must be a whole Naira amount.`);
      return;
    }
    if (val < 0) {
      errors.push(`${label} cannot be negative.`);
    }
    if (val > MAX_REASONABLE_DELIVERY_FEE_NAIRA) {
      errors.push(`${label} exceeds the maximum allowed limit of ₦${MAX_REASONABLE_DELIVERY_FEE_NAIRA.toLocaleString('en-NG')}.`);
    }
    if (val >= threshold) {
      suspiciousReasons.push(`${label} (₦${val.toLocaleString('en-NG')}) is above the review threshold (₦${threshold.toLocaleString('en-NG')}).`);
    }
  };

  checkFee(input.localDeliveryFeeNaira, 'Local delivery fee');
  checkFee(input.sameStateDeliveryFeeNaira, 'Same-state delivery fee');
  checkFee(input.defaultInterstateFeeNaira, 'Default interstate delivery fee');

  const checkEta = (minD: number, maxD: number, label: string) => {
    if (!Number.isInteger(minD) || !Number.isInteger(maxD) || minD < 0 || maxD < minD || maxD > 60) {
      errors.push(`${label} must be whole business days between 0 and 60 with max ≥ min.`);
    }
  };
  checkEta(input.localEtaMinDays, input.localEtaMaxDays, 'Local ETA');
  checkEta(input.sameStateEtaMinDays, input.sameStateEtaMaxDays, 'Same-state ETA');
  checkEta(input.interstateEtaMinDays, input.interstateEtaMaxDays, 'Interstate ETA');

  if (input.shippingClassSurcharges) {
    for (const [cls, fee] of Object.entries(input.shippingClassSurcharges)) {
      if (fee === undefined) continue;
      if (!['standard', 'fragile', 'bulky', 'oversized_monitor'].includes(cls)) {
        errors.push(`Unknown shipping class "${cls}".`);
      } else {
        checkFee(Number(fee), `Shipping class surcharge (${cls})`);
      }
    }
  }

  const seenStates = new Set<string>();
  const normalizedStateRules: VendorDeliveryStateRuleDto[] = [];
  for (const rawRule of input.stateRules || []) {
    const canonical = matchCanonicalNigerianState(rawRule.stateName);
    if (!canonical || !isValidCanonicalNigerianState(canonical)) {
      errors.push(`Invalid destination state rule: "${rawRule.stateName}".`);
      continue;
    }
    if (seenStates.has(canonical)) {
      errors.push(`Duplicate conflicting delivery rule for "${canonical}".`);
      continue;
    }
    seenStates.add(canonical);

    const ruleType = rawRule.ruleType;
    if (!['default', 'custom', 'free', 'unavailable'].includes(ruleType)) {
      errors.push(`Invalid rule type "${ruleType}" for ${canonical}.`);
      continue;
    }

    let feeNaira: number | null = null;
    if (ruleType === 'free') {
      feeNaira = 0; // Explicit free delivery
    } else if (ruleType === 'custom') {
      const f = Number(rawRule.feeNaira);
      checkFee(f, `${canonical} delivery fee`);
      feeNaira = Number.isFinite(f) ? Math.round(f) : 0;
    }

    if (
      rawRule.etaMinDays !== undefined &&
      rawRule.etaMinDays !== null &&
      rawRule.etaMaxDays !== undefined &&
      rawRule.etaMaxDays !== null
    ) {
      checkEta(Number(rawRule.etaMinDays), Number(rawRule.etaMaxDays), `${canonical} ETA`);
    }

    normalizedStateRules.push({
      stateName: canonical,
      ruleType,
      feeNaira,
      etaMinDays: rawRule.etaMinDays ?? null,
      etaMaxDays: rawRule.etaMaxDays ?? null,
      notes: rawRule.notes ? String(rawRule.notes).trim().slice(0, 240) : null,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    suspiciousFlag: suspiciousReasons.length > 0,
    suspiciousReasons,
    normalizedStateRules,
  };
}

export function resolveDeliveryZoneScope(params: {
  dispatchState: string;
  dispatchCityOrLga?: string;
  localAreaKeywords?: string[];
  destinationState: string;
  destinationCity?: string | null;
}): DeliveryZoneScope {
  const disp = matchCanonicalNigerianState(params.dispatchState) || params.dispatchState;
  const dest = matchCanonicalNigerianState(params.destinationState) || params.destinationState;
  if (disp !== dest) {
    return 'interstate';
  }
  const destCity = String(params.destinationCity || '').trim().toLowerCase();
  const dispCity = String(params.dispatchCityOrLga || '').trim().toLowerCase();
  if (!destCity) {
    return 'same_state';
  }
  if (dispCity && (destCity.includes(dispCity) || dispCity.includes(destCity))) {
    return 'local';
  }
  const keywords = (params.localAreaKeywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (keywords.some((k) => destCity.includes(k))) {
    return 'local';
  }
  return 'same_state';
}

export function calculateVendorDeliveryEstimate(params: {
  profile: VendorDeliveryProfileDto | null | undefined;
  destinationState: string | null | undefined;
  destinationCity?: string | null;
  shippingClass?: ShippingClassKey | null;
  fulfillmentType?: 'ready_stock' | 'preorder';
  preorderDispatch?: PreorderDispatchSchedule | null;
  now?: Date;
}): DeliveryEstimateResult {
  const shippingClass: ShippingClassKey = params.shippingClass || 'standard';
  const rawDest = String(params.destinationState || '').trim();
  const canonicalDest = matchCanonicalNigerianState(rawDest);

  if (!params.profile) {
    return {
      configured: false,
      available: false,
      isFree: false,
      zoneScope: 'interstate',
      ruleType: 'unconfigured',
      dispatchLocationLabel: 'Dispatch location not configured',
      dispatchState: '',
      dispatchCityOrLga: '',
      destinationState: canonicalDest || rawDest || 'Not selected',
      destinationCity: params.destinationCity || null,
      baseFeeNaira: null,
      shippingClass,
      shippingClassSurchargeNaira: 0,
      totalDeliveryFeeNaira: null,
      etaMinDays: null,
      etaMaxDays: null,
      etaLabel: 'Delivery not configured by vendor',
      profileVersion: null,
      unavailableReason: 'This vendor has not configured a delivery pricing profile yet.',
      isGuaranteed: false,
    };
  }

  const profile = params.profile;
  const dispatchLabel = profile.dispatchCityOrLga
    ? `${profile.dispatchCityOrLga}, ${profile.dispatchState}`
    : profile.dispatchState;

  if (!canonicalDest) {
    return {
      configured: true,
      available: false,
      isFree: false,
      zoneScope: 'interstate',
      ruleType: 'unconfigured',
      dispatchLocationLabel: dispatchLabel,
      dispatchState: profile.dispatchState,
      dispatchCityOrLga: profile.dispatchCityOrLga,
      destinationState: rawDest || 'Not selected',
      destinationCity: params.destinationCity || null,
      baseFeeNaira: null,
      shippingClass,
      shippingClassSurchargeNaira: 0,
      totalDeliveryFeeNaira: null,
      etaMinDays: null,
      etaMaxDays: null,
      etaLabel: 'Select a valid Nigerian state or Abuja (FCT) to calculate delivery',
      profileVersion: profile.profileVersion,
      unavailableReason: 'Please choose a valid Nigerian state or Abuja (FCT).',
      isGuaranteed: false,
    };
  }

  const zoneScope = resolveDeliveryZoneScope({
    dispatchState: profile.dispatchState,
    dispatchCityOrLga: profile.dispatchCityOrLga,
    localAreaKeywords: profile.localAreaKeywords,
    destinationState: canonicalDest,
    destinationCity: params.destinationCity,
  });

  const matchedRule = (profile.stateRules || []).find((r) => {
    const ruleState = matchCanonicalNigerianState(r.stateName) || r.stateName;
    return ruleState === canonicalDest;
  });

  if (matchedRule?.ruleType === 'unavailable') {
    return {
      configured: true,
      available: false,
      isFree: false,
      zoneScope,
      ruleType: 'unavailable',
      dispatchLocationLabel: dispatchLabel,
      dispatchState: profile.dispatchState,
      dispatchCityOrLga: profile.dispatchCityOrLga,
      destinationState: canonicalDest,
      destinationCity: params.destinationCity || null,
      baseFeeNaira: null,
      shippingClass,
      shippingClassSurchargeNaira: 0,
      totalDeliveryFeeNaira: null,
      etaMinDays: null,
      etaMaxDays: null,
      etaLabel: `Unavailable to ${canonicalDest}`,
      profileVersion: profile.profileVersion,
      unavailableReason:
        matchedRule.notes ||
        `This vendor does not currently deliver to ${canonicalDest}. Select a different address or choose in-store pickup if available.`,
      isGuaranteed: false,
    };
  }

  // Resolve base fee (0 strictly means free!)
  let ruleType: DeliveryRuleType = matchedRule?.ruleType || 'default';
  let baseFeeNaira = 0;

  if (matchedRule?.ruleType === 'free') {
    baseFeeNaira = 0;
  } else if (matchedRule?.ruleType === 'custom' && matchedRule.feeNaira !== null && matchedRule.feeNaira !== undefined) {
    baseFeeNaira = Math.max(0, Math.round(matchedRule.feeNaira));
    if (baseFeeNaira === 0) ruleType = 'free';
  } else {
    // Use zone default
    if (zoneScope === 'local') {
      baseFeeNaira = Math.max(0, Math.round(profile.localDeliveryFeeNaira));
    } else if (zoneScope === 'same_state') {
      baseFeeNaira = Math.max(0, Math.round(profile.sameStateDeliveryFeeNaira));
    } else {
      baseFeeNaira = Math.max(0, Math.round(profile.defaultInterstateFeeNaira));
    }
    if (baseFeeNaira === 0) ruleType = 'free';
  }

  const surcharge =
    shippingClass !== 'standard'
      ? Math.max(0, Math.round(profile.shippingClassSurcharges?.[shippingClass] ?? 0))
      : 0;
  const totalDeliveryFeeNaira = baseFeeNaira + surcharge;
  const isFree = totalDeliveryFeeNaira === 0;

  // Transit business days
  let etaMin =
    matchedRule?.etaMinDays !== null && matchedRule?.etaMinDays !== undefined
      ? matchedRule.etaMinDays
      : zoneScope === 'local'
      ? profile.localEtaMinDays
      : zoneScope === 'same_state'
      ? profile.sameStateEtaMinDays
      : profile.interstateEtaMinDays;
  let etaMax =
    matchedRule?.etaMaxDays !== null && matchedRule?.etaMaxDays !== undefined
      ? matchedRule.etaMaxDays
      : zoneScope === 'local'
      ? profile.localEtaMaxDays
      : zoneScope === 'same_state'
      ? profile.sameStateEtaMaxDays
      : profile.interstateEtaMaxDays;
  etaMin = Math.max(0, Math.round(etaMin));
  etaMax = Math.max(etaMin, Math.round(etaMax));

  const transitLabel =
    etaMin === etaMax
      ? `${etaMin} business day${etaMin === 1 ? '' : 's'} after dispatch (estimate)`
      : `${etaMin}–${etaMax} business days after dispatch (estimate)`;

  // Pre-order dual estimate calculation (Expected Dispatch vs Estimated Customer Delivery)
  const now = params.now || new Date();
  let expectedDispatchLabel: string | null = null;
  let expectedDispatchStartIso: string | null = null;
  let expectedDispatchEndIso: string | null = null;
  let estimatedArrivalStartIso: string | null = null;
  let estimatedArrivalEndIso: string | null = null;
  let estimatedArrivalLabel: string | null = null;

  if (params.fulfillmentType === 'preorder') {
    const dispatchWin = resolveExpectedDispatchWindow(params.preorderDispatch, now);
    expectedDispatchLabel = dispatchWin.label;
    expectedDispatchStartIso = dispatchWin.startDate?.toISOString() || null;
    expectedDispatchEndIso = dispatchWin.endDate?.toISOString() || null;

    if (dispatchWin.startDate && dispatchWin.endDate) {
      const arrStart = addBusinessDays(dispatchWin.startDate, etaMin);
      const arrEnd = addBusinessDays(dispatchWin.endDate, etaMax);
      estimatedArrivalStartIso = arrStart.toISOString();
      estimatedArrivalEndIso = arrEnd.toISOString();
      estimatedArrivalLabel = `Est. arrival: ${formatShortDate(arrStart)} – ${formatShortDate(arrEnd)} (not guaranteed)`;
    } else {
      estimatedArrivalLabel = `Est. transit after dispatch: ${etaMin}–${etaMax} business days (dispatch date pending)`;
    }
  } else {
    const arrStart = addBusinessDays(now, etaMin);
    const arrEnd = addBusinessDays(now, etaMax);
    estimatedArrivalStartIso = arrStart.toISOString();
    estimatedArrivalEndIso = arrEnd.toISOString();
    estimatedArrivalLabel = `Est. arrival: ${formatShortDate(arrStart)} – ${formatShortDate(arrEnd)} (estimate)`;
  }

  return {
    configured: true,
    available: true,
    isFree,
    zoneScope,
    ruleType,
    dispatchLocationLabel: dispatchLabel,
    dispatchState: profile.dispatchState,
    dispatchCityOrLga: profile.dispatchCityOrLga,
    destinationState: canonicalDest,
    destinationCity: params.destinationCity || null,
    baseFeeNaira,
    shippingClass,
    shippingClassSurchargeNaira: surcharge,
    totalDeliveryFeeNaira,
    etaMinDays: etaMin,
    etaMaxDays: etaMax,
    etaLabel: transitLabel,
    profileVersion: profile.profileVersion,
    expectedDispatchLabel,
    expectedDispatchStartIso,
    expectedDispatchEndIso,
    estimatedArrivalStartIso,
    estimatedArrivalEndIso,
    estimatedArrivalLabel,
    isGuaranteed: false,
  };
}

export interface ProductComparisonItemInput {
  listingId: string;
  title: string;
  brand: string;
  model: string;
  category: string;
  storage?: string | null;
  ram?: string | null;
  color?: string | null;
  condition?: string | null;
  batteryHealth?: number | null;
  batteryCycles?: number | null;
  warrantySummary?: string | null;
  accessoriesIncluded?: string[];
  fulfillmentType: 'ready_stock' | 'preorder';
  sourcingCountry?: string | null;
  productPriceNaira: number;
  vendorId: string;
  vendorName: string;
  vendorVerified: boolean;
  imageUrl?: string | null;
  deliveryEstimate: DeliveryEstimateResult;
  estimatedPlatformServiceFeeNaira?: number;
}

export interface ProductComparisonRow extends ProductComparisonItemInput {
  totalDeliveredPriceNaira: number | null; // null if delivery unavailable/unconfigured
  equivalenceDifferences: string[];
}

export type ComparisonSortKey =
  | 'lowest_total_delivered'
  | 'lowest_product_price'
  | 'lowest_delivery_fee'
  | 'fastest_delivery';

/**
 * Compares products across vendors using exact destination-aware Total Delivered Price
 * and explicitly surfaces material differences (storage, RAM, condition, fulfilment type)
 * so customers never mistake different configurations as identical.
 */
export function buildProductComparison(
  items: ProductComparisonItemInput[],
  sortBy: ComparisonSortKey = 'lowest_total_delivered'
): {
  rows: ProductComparisonRow[];
  hasDifferentConfigurations: boolean;
  configurationWarnings: string[];
  lowestProductPriceId: string | null;
  lowestDeliveredPriceId: string | null;
  fastestDeliveryId: string | null;
} {
  if (items.length === 0) {
    return {
      rows: [],
      hasDifferentConfigurations: false,
      configurationWarnings: [],
      lowestProductPriceId: null,
      lowestDeliveredPriceId: null,
      fastestDeliveryId: null,
    };
  }

  const ref = items[0];
  const warnings = new Set<string>();
  const rows: ProductComparisonRow[] = items.map((item) => {
    const diffs: string[] = [];
    if (String(item.model || '').toLowerCase() !== String(ref.model || '').toLowerCase()) {
      diffs.push(`Model: ${item.model || 'Unknown'}`);
      warnings.add('Selected listings include different models.');
    }
    if (String(item.storage || '').toLowerCase() !== String(ref.storage || '').toLowerCase()) {
      if (item.storage || ref.storage) {
        diffs.push(`Storage: ${item.storage || 'Unspecified'}`);
        warnings.add('Listings differ in storage capacity — compare total value accordingly.');
      }
    }
    if (String(item.ram || '').toLowerCase() !== String(ref.ram || '').toLowerCase()) {
      if (item.ram || ref.ram) {
        diffs.push(`RAM: ${item.ram || 'Unspecified'}`);
        warnings.add('Listings differ in RAM configuration.');
      }
    }
    if (String(item.condition || '').toLowerCase() !== String(ref.condition || '').toLowerCase()) {
      diffs.push(`Condition: ${item.condition || 'Unspecified'}`);
      warnings.add('Listings have different cosmetic or functional conditions.');
    }
    if (item.fulfillmentType !== ref.fulfillmentType) {
      diffs.push(item.fulfillmentType === 'preorder' ? 'Pre-order' : 'Ready for Delivery');
      warnings.add('Comparison mixes Ready-for-Delivery and Pre-order items.');
    }

    const deliveryFee =
      item.deliveryEstimate.available && item.deliveryEstimate.totalDeliveryFeeNaira !== null
        ? item.deliveryEstimate.totalDeliveryFeeNaira
        : null;
    const totalDeliveredPriceNaira =
      deliveryFee !== null ? Math.round(item.productPriceNaira) + deliveryFee : null;

    return {
      ...item,
      totalDeliveredPriceNaira,
      equivalenceDifferences: diffs,
    };
  });

  // Sort rows deterministically
  rows.sort((a, b) => {
    if (sortBy === 'lowest_product_price') {
      return a.productPriceNaira - b.productPriceNaira;
    }
    if (sortBy === 'lowest_delivery_fee') {
      const af = a.deliveryEstimate.available && a.deliveryEstimate.totalDeliveryFeeNaira !== null ? a.deliveryEstimate.totalDeliveryFeeNaira : Number.MAX_SAFE_INTEGER;
      const bf = b.deliveryEstimate.available && b.deliveryEstimate.totalDeliveryFeeNaira !== null ? b.deliveryEstimate.totalDeliveryFeeNaira : Number.MAX_SAFE_INTEGER;
      return af - bf;
    }
    if (sortBy === 'fastest_delivery') {
      const ad = a.deliveryEstimate.available && a.deliveryEstimate.etaMaxDays !== null ? a.deliveryEstimate.etaMaxDays : Number.MAX_SAFE_INTEGER;
      const bd = b.deliveryEstimate.available && b.deliveryEstimate.etaMaxDays !== null ? b.deliveryEstimate.etaMaxDays : Number.MAX_SAFE_INTEGER;
      const aBoost = a.fulfillmentType === 'preorder' ? 100 : 0;
      const bBoost = b.fulfillmentType === 'preorder' ? 100 : 0;
      return ad + aBoost - (bd + bBoost);
    }
    // Default: lowest_total_delivered (unavailable/unconfigured pushed to bottom)
    const at = a.totalDeliveredPriceNaira ?? Number.MAX_SAFE_INTEGER;
    const bt = b.totalDeliveredPriceNaira ?? Number.MAX_SAFE_INTEGER;
    if (at !== bt) return at - bt;
    return a.productPriceNaira - b.productPriceNaira;
  });

  const lowestProd = [...rows].sort((a, b) => a.productPriceNaira - b.productPriceNaira)[0]?.listingId || null;
  const availableRows = rows.filter((r) => r.totalDeliveredPriceNaira !== null);
  const lowestDel = availableRows.sort((a, b) => (a.totalDeliveredPriceNaira ?? 0) - (b.totalDeliveredPriceNaira ?? 0))[0]?.listingId || null;
  const fastest = [...rows]
    .filter((r) => r.deliveryEstimate.available && r.deliveryEstimate.etaMaxDays !== null)
    .sort((a, b) => {
      const aScore = (a.deliveryEstimate.etaMaxDays ?? 999) + (a.fulfillmentType === 'preorder' ? 100 : 0);
      const bScore = (b.deliveryEstimate.etaMaxDays ?? 999) + (b.fulfillmentType === 'preorder' ? 100 : 0);
      return aScore - bScore;
    })[0]?.listingId || null;

  return {
    rows,
    hasDifferentConfigurations: warnings.size > 0,
    configurationWarnings: Array.from(warnings),
    lowestProductPriceId: lowestProd,
    lowestDeliveredPriceId: lowestDel,
    fastestDeliveryId: fastest,
  };
}

export function buildAllStatesRuleSummary(profile: VendorDeliveryProfileDto) {
  return NIGERIA_ALL_STATES.map((s) => {
    const rule = (profile.stateRules || []).find((r) => r.stateName === s.value);
    const est = calculateVendorDeliveryEstimate({
      profile,
      destinationState: s.value,
      fulfillmentType: 'ready_stock',
    });
    return {
      stateName: s.value,
      shortLabel: s.shortLabel,
      isFct: Boolean(s.isFct),
      ruleType: rule?.ruleType || 'default',
      effectiveFeeNaira: est.available ? est.totalDeliveryFeeNaira : null,
      isFree: est.isFree,
      available: est.available,
      etaMinDays: est.etaMinDays,
      etaMaxDays: est.etaMaxDays,
      notes: rule?.notes || null,
    };
  });
}
