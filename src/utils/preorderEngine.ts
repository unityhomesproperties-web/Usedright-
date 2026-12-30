import { resolveCanonicalCountry } from './countries.ts';

export type VendorOperatingModel =
  | 'available_for_delivery'
  | 'preorder_sourcing'
  | 'hybrid';

export type VendorJurisdictionType = 'local_nigeria' | 'international';

export type AvailabilityType = 'ready_stock' | 'preorder';

export type DeliveryDurationUnit = 'days' | 'weeks';

export const PREORDER_DELIVERY_LIMITS = {
  minDuration: 1,
  maxDays: 180,
  maxWeeks: 26,
} as const;

export type PreorderSourcingStatus =
  | 'not_yet_ordered'
  | 'already_ordered_supplier'
  | 'in_supplier_preparation'
  | 'in_international_transit'
  | 'arrived_nigeria_customs'
  | 'arrived_vendor_warehouse';

export type PreorderPhotoKind = 'actual_unit' | 'representative_model' | 'supplier_reference';

export interface PreorderDeliveryWindowSnapshot {
  min: number;
  max: number;
  unit: DeliveryDurationUnit;
  minDays: number;
  maxDays: number;
  label: string;
}

export interface PreorderListingMeta {
  sourcingCountry: string;
  sourcingCountryCode?: string;
  sourcingStatus: PreorderSourcingStatus;
  estimatedDispatchDaysMin?: number;
  estimatedDispatchDaysMax?: number;
  expectedDispatchMode?: 'exact' | 'range' | 'lead_time';
  expectedDispatchDate?: string | null;
  expectedDispatchStart?: string | null;
  expectedDispatchEnd?: string | null;
  estimatedDeliveryMin?: number;
  estimatedDeliveryMax?: number;
  estimatedDeliveryUnit?: DeliveryDurationUnit;
  estimatedDeliveryDaysMin: number;
  estimatedDeliveryDaysMax: number;
  dispatchLocationLabel?: string;
  supplierOrderRefProvided?: boolean;
  photoKind: PreorderPhotoKind;
  conditionExpectation: string;
  cancellationRules: string;
  delayDisclosure: string;
  additionalCustomerNotes?: string;
  warrantySummary?: string;
  customsDutyIncluded?: boolean;
  maxDelayExtensions?: number;
}

export const PREORDER_STAGES = [
  'preorder_placed',
  'vendor_confirmed',
  'policy_verified',
  'sourcing_ordered',
  'supplier_processing',
  'international_transit',
  'customs_clearance',
  'arrived_nigeria_hub',
  'vendor_inspection_qc',
  'dispatched_to_customer',
  'delivered_inspection_started',
  'completed',
] as const;

export type PreorderStage = (typeof PREORDER_STAGES)[number];

export interface PreorderStageDefinition {
  stage: PreorderStage;
  stepNumber: number;
  label: string;
  description: string;
  allowedActors: Array<'system' | 'vendor' | 'admin'>;
  requiresEvidence: boolean;
}

export const PREORDER_STAGE_DEFINITIONS: PreorderStageDefinition[] = [
  { stage: 'preorder_placed', stepNumber: 1, label: 'Preorder Placed & Paid', description: 'Customer accepted preorder terms and completed payment confirmation.', allowedActors: ['system'], requiresEvidence: false },
  { stage: 'vendor_confirmed', stepNumber: 2, label: 'Vendor Accepted Sourcing Order', description: 'Vendor confirmed ability to source the requested model, specs, and condition.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'policy_verified', stepNumber: 3, label: 'Compliance & Policy Check', description: 'UrPlug verified active preorder permission, exposure cap, and policy versions.', allowedActors: ['system', 'admin'], requiresEvidence: false },
  { stage: 'sourcing_ordered', stepNumber: 4, label: 'Ordered from Supplier', description: 'Vendor placed supplier purchase order (distinguished from in-transit stock).', allowedActors: ['vendor', 'admin'], requiresEvidence: true },
  { stage: 'supplier_processing', stepNumber: 5, label: 'Supplier Preparing Item', description: 'Supplier is preparing, grading, or packaging the unit for export.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'international_transit', stepNumber: 6, label: 'International Transit', description: 'Shipment has departed the sourcing country toward Nigeria.', allowedActors: ['vendor', 'admin'], requiresEvidence: true },
  { stage: 'customs_clearance', stepNumber: 7, label: 'Nigeria Customs Clearance', description: 'Shipment arrived in Nigeria and is clearing customs/logistics.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'arrived_nigeria_hub', stepNumber: 8, label: 'Arrived Vendor / Local Hub', description: 'Item is physically in Nigeria ready for final QC and serial capture.', allowedActors: ['vendor', 'admin'], requiresEvidence: true },
  { stage: 'vendor_inspection_qc', stepNumber: 9, label: 'Actual Unit QC & Photos', description: 'Vendor inspected actual unit condition and uploaded real photos before dispatch.', allowedActors: ['vendor', 'admin'], requiresEvidence: true },
  { stage: 'dispatched_to_customer', stepNumber: 10, label: 'Dispatched to Customer', description: 'Domestic courier handed over with one-time Delivery Verification PIN generated.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'delivered_inspection_started', stepNumber: 11, label: 'Delivered (24h Inspection Started)', description: 'Customer confirmed physical handover via PIN. Standard 24-hour inspection window begins.', allowedActors: ['system', 'admin'], requiresEvidence: false },
  { stage: 'completed', stepNumber: 12, label: 'Completed & Cleared', description: 'Inspection window concluded without open dispute.', allowedActors: ['system', 'admin'], requiresEvidence: false },
];

export const PREORDER_MAX_DELAY_EXTENSIONS = 2;

export const PREORDER_SOURCING_STATUS_LABELS: Record<PreorderSourcingStatus, string> = {
  not_yet_ordered: 'Not Yet Ordered (Sourced After Checkout)',
  already_ordered_supplier: 'Already Ordered from Supplier',
  in_supplier_preparation: 'In Supplier Preparation',
  in_international_transit: 'In International Transit',
  arrived_nigeria_customs: 'Arrived in Nigeria (Customs)',
  arrived_vendor_warehouse: 'Arrived Local Warehouse (Ready for QC)',
};

export function formatPreorderSourcingLabel(
  status?: PreorderSourcingStatus | string | null,
  options?: { short?: boolean }
): string {
  const key = String(status || '').trim() as PreorderSourcingStatus;
  if (options?.short) {
    switch (key) {
      case 'already_ordered_supplier':
        return 'Already Ordered from Supplier';
      case 'in_supplier_preparation':
        return 'In Supplier Preparation';
      case 'in_international_transit':
        return 'In International Transit';
      case 'arrived_nigeria_customs':
        return 'In Nigeria Customs';
      case 'arrived_vendor_warehouse':
        return 'Arrived Local Hub';
      case 'not_yet_ordered':
      default:
        return 'Sourced After Checkout';
    }
  }
  return PREORDER_SOURCING_STATUS_LABELS[key] || PREORDER_SOURCING_STATUS_LABELS.not_yet_ordered;
}

// Hard platform bounds for preorder fee schedules
export const PREORDER_VENDOR_FEE_RATE_DEFAULT = 0.005; // 0.5%
export const PREORDER_VENDOR_FEE_MIN_NAIRA = 1500; // ₦1,500 minimum
export const PREORDER_VENDOR_FEE_MAX_NAIRA = 3000; // ₦3,000 absolute maximum
export const PREORDER_CUSTOMER_FEE_RATE_DEFAULT = 0.015; // 1.5% (preserved)
export const PREORDER_CUSTOMER_FEE_MIN_NAIRA = 800; // ₦800 minimum (preserved)
export const PREORDER_CUSTOMER_FEE_MAX_NAIRA = 2000; // ₦2,000 maximum (preserved)
export const PREORDER_FEE_SCHEDULE_VERSION = 'preorder-2026.2';

// Active approved preorder fee schedule applied per preorder fulfilment line/sub-order
export const APPROVED_PREORDER_FEE_CONFIG: PreorderFeePolicyRecord = {
  version: PREORDER_FEE_SCHEDULE_VERSION,
  active: true,
  approvalStatus: 'approved',
  customerFeeRate: PREORDER_CUSTOMER_FEE_RATE_DEFAULT, // 1.5% (preserved)
  customerFeeMinNaira: PREORDER_CUSTOMER_FEE_MIN_NAIRA,
  customerFeeMaxNaira: PREORDER_CUSTOMER_FEE_MAX_NAIRA,
  vendorFeeRate: PREORDER_VENDOR_FEE_RATE_DEFAULT, // 0.5%
  vendorFeeMinNaira: PREORDER_VENDOR_FEE_MIN_NAIRA, // ₦1,500
  vendorFeeMaxNaira: PREORDER_VENDOR_FEE_MAX_NAIRA, // ₦3,000 absolute cap
  deliveryExcluded: true,
  note: 'Active preorder fee schedule: Vendor 0.5% (min ₦1,500, absolute max ₦3,000). Customer 1.5% (min ₦800, max ₦2,000). Ready-stock lines remain on 2026.4.',
};

// Compatibility export aligned to the updated preorder bounds (effective via Maker-Checker)
export const PROPOSED_PREORDER_FEE_CONFIG = {
  version: 'preorder-proposed-2026.1',
  active: false,
  approvalStatus: 'pending_approval' as const,
  customerFeeRate: PREORDER_CUSTOMER_FEE_RATE_DEFAULT, // 1.5%
  customerFeeMinNaira: PREORDER_CUSTOMER_FEE_MIN_NAIRA,
  customerFeeMaxNaira: PREORDER_CUSTOMER_FEE_MAX_NAIRA,
  vendorFeeRate: PREORDER_VENDOR_FEE_RATE_DEFAULT, // 0.5%
  vendorFeeMinNaira: PREORDER_VENDOR_FEE_MIN_NAIRA, // Updated from ₦1,000 to ₦1,500
  vendorFeeMaxNaira: PREORDER_VENDOR_FEE_MAX_NAIRA, // ₦3,000 absolute maximum
  deliveryExcluded: true,
  note: 'Preorder fee schedule draft (0.5% vendor fee, min ₦1,500, absolute max ₦3,000; 1.5% customer fee, ₦800–₦2,000). Live preorder calculations enforce the ₦3,000 absolute vendor ceiling.',
};

export interface PreorderFeePolicyRecord {
  version: string;
  active: boolean;
  approvalStatus: 'pending_approval' | 'approved' | 'rejected' | 'archived';
  customerFeeRate: number;
  customerFeeMinNaira: number;
  customerFeeMaxNaira: number;
  vendorFeeRate: number;
  vendorFeeMinNaira: number;
  vendorFeeMaxNaira: number;
  deliveryExcluded: boolean;
  note?: string;
  effectiveDate?: string;
  approvedByUid?: string;
  approvedAt?: string;
}

export function estimatePreorderProposedFees(
  merchandiseSubtotalNaira: number,
  policy: PreorderFeePolicyRecord = APPROVED_PREORDER_FEE_CONFIG
): {
  isInactivePreview: boolean;
  policyVersion: string;
  merchandiseSubtotalNaira: number;
  customerFeeNaira: number;
  vendorFeeNaira: number;
  customerClamp: 'min' | 'max' | 'none';
  vendorClamp: 'min' | 'max' | 'none';
} {
  const cleanSubtotal = Math.max(0, Math.round(merchandiseSubtotalNaira));
  if (cleanSubtotal === 0) {
    return {
      isInactivePreview: !policy.active,
      policyVersion: policy.version,
      merchandiseSubtotalNaira: 0,
      customerFeeNaira: 0,
      vendorFeeNaira: 0,
      customerClamp: 'none',
      vendorClamp: 'none',
    };
  }
  // Use integer kobo math to avoid IEEE-754 drift
  const subtotalKobo = cleanSubtotal * 100;
  const custRateScaled = Math.round(Math.max(0, policy.customerFeeRate) * 100_000);
  const rawCustomerKobo = Math.round((subtotalKobo * custRateScaled) / 100_000);
  const custMinKobo = Math.max(0, Math.round(policy.customerFeeMinNaira)) * 100;
  const custMaxKobo = Math.max(custMinKobo, Math.round(policy.customerFeeMaxNaira) * 100);
  let customerFeeKobo = rawCustomerKobo;
  let customerClamp: 'min' | 'max' | 'none' = 'none';
  if (rawCustomerKobo < custMinKobo) {
    customerFeeKobo = custMinKobo;
    customerClamp = 'min';
  } else if (rawCustomerKobo > custMaxKobo) {
    customerFeeKobo = custMaxKobo;
    customerClamp = 'max';
  }

  const vendRateScaled = Math.round(Math.max(0, policy.vendorFeeRate) * 100_000);
  const rawVendorKobo = Math.round((subtotalKobo * vendRateScaled) / 100_000);
  const hardVendorMaxKobo = PREORDER_VENDOR_FEE_MAX_NAIRA * 100;
  const vendMaxKobo = Math.min(hardVendorMaxKobo, Math.max(0, Math.round(policy.vendorFeeMaxNaira)) * 100);
  const vendMinKobo = Math.min(vendMaxKobo, Math.max(0, Math.round(policy.vendorFeeMinNaira)) * 100);
  let vendorFeeKobo = rawVendorKobo;
  let vendorClamp: 'min' | 'max' | 'none' = 'none';
  if (rawVendorKobo < vendMinKobo) {
    vendorFeeKobo = vendMinKobo;
    vendorClamp = 'min';
  } else if (rawVendorKobo > vendMaxKobo) {
    vendorFeeKobo = vendMaxKobo;
    vendorClamp = 'max';
  }

  return {
    isInactivePreview: !policy.active,
    policyVersion: policy.version,
    merchandiseSubtotalNaira: cleanSubtotal,
    customerFeeNaira: Math.round(customerFeeKobo / 100),
    vendorFeeNaira: Math.round(vendorFeeKobo / 100),
    customerClamp,
    vendorClamp,
  };
}

export function validatePreorderStageTransition(params: {
  currentStage: string | null | undefined;
  nextStage: PreorderStage;
  actorRole: 'system' | 'vendor' | 'admin';
  hasEvidenceFile: boolean;
  isDelayUpdate?: boolean;
  currentDelayCount?: number;
}): { allowed: boolean; reason?: string } {
  const targetDef = PREORDER_STAGE_DEFINITIONS.find((s) => s.stage === params.nextStage);
  if (!targetDef) {
    return { allowed: false, reason: `Unknown preorder stage: ${params.nextStage}` };
  }
  if (!targetDef.allowedActors.includes(params.actorRole)) {
    return {
      allowed: false,
      reason: `Role "${params.actorRole}" is not authorized to set stage "${targetDef.label}".`,
    };
  }
  if (params.isDelayUpdate && (params.currentDelayCount ?? 0) >= PREORDER_MAX_DELAY_EXTENSIONS && params.actorRole !== 'admin') {
    return {
      allowed: false,
      reason: `Maximum vendor delay extensions (${PREORDER_MAX_DELAY_EXTENSIONS}) reached. Admin review or customer cancellation/refund is required.`,
    };
  }
  const currentIdx = params.currentStage
    ? PREORDER_STAGE_DEFINITIONS.findIndex((s) => s.stage === params.currentStage)
    : -1;
  const targetIdx = PREORDER_STAGE_DEFINITIONS.findIndex((s) => s.stage === params.nextStage);

  if (params.actorRole === 'vendor' && targetIdx < currentIdx) {
    return { allowed: false, reason: 'Vendors cannot move a preorder backward to a previous milestone.' };
  }
  if (params.actorRole === 'vendor' && currentIdx >= 0 && targetIdx > currentIdx + 2) {
    return { allowed: false, reason: 'Milestones must progress sequentially without skipping multiple stages.' };
  }
  if (targetDef.requiresEvidence && !params.hasEvidenceFile && params.actorRole === 'vendor') {
    return {
      allowed: false,
      reason: `Stage "${targetDef.label}" requires supporting evidence upload (e.g., purchase receipt, tracking document, or actual unit photos).`,
    };
  }
  return { allowed: true };
}

export function canVendorPublishPreorder(params: {
  operatingModel?: string | null;
  preorderEnabled?: boolean | null;
  hasAcceptedPreorderAgreement: boolean;
  suspended?: boolean | null;
}): { allowed: boolean; reason?: string } {
  if (params.suspended) {
    return { allowed: false, reason: 'Suspended vendors cannot publish preorder listings.' };
  }
  if (!params.preorderEnabled) {
    return {
      allowed: false,
      reason: 'Preorder listings require explicit UrPlug Admin approval on your vendor account.',
    };
  }
  if (params.operatingModel === 'available_for_delivery') {
    return {
      allowed: false,
      reason: 'Your vendor operating model is set to "Available for Delivery" only. Request a switch to "Preorder Sourcing" or "Hybrid".',
    };
  }
  if (!params.hasAcceptedPreorderAgreement) {
    return {
      allowed: false,
      reason: 'You must accept the current Vendor Preorder Agreement before publishing any preorder listing.',
    };
  }
  return { allowed: true };
}

export function partitionCartByFulfillment<T extends { availabilityType?: string }>(items: T[]): {
  readyStockItems: T[];
  preorderItems: T[];
  isMixed: boolean;
} {
  const readyStockItems: T[] = [];
  const preorderItems: T[] = [];
  for (const item of items) {
    if (item.availabilityType === 'preorder') {
      preorderItems.push(item);
    } else {
      readyStockItems.push(item);
    }
  }
  return {
    readyStockItems,
    preorderItems,
    isMixed: readyStockItems.length > 0 && preorderItems.length > 0,
  };
}

export function normalizePreorderDeliveryWindow(
  meta: Partial<PreorderListingMeta> | Record<string, any> | null | undefined
): PreorderDeliveryWindowSnapshot | null {
  if (!meta) return null;
  const rawUnit = String(meta.estimatedDeliveryUnit || '').trim().toLowerCase();
  const unit: DeliveryDurationUnit = rawUnit === 'weeks' ? 'weeks' : 'days';

  const hasExplicitWindow =
    meta.estimatedDeliveryMin !== undefined &&
    meta.estimatedDeliveryMin !== null &&
    meta.estimatedDeliveryMin !== '' &&
    meta.estimatedDeliveryMax !== undefined &&
    meta.estimatedDeliveryMax !== null &&
    meta.estimatedDeliveryMax !== '';

  const rawMeta = meta as Record<string, any>;
  const rawMin = hasExplicitWindow
    ? Number(rawMeta.estimatedDeliveryMin)
    : Number(rawMeta.estimatedDeliveryDaysMin ?? rawMeta.sourcingDaysMin);
  const rawMax = hasExplicitWindow
    ? Number(rawMeta.estimatedDeliveryMax)
    : Number(rawMeta.estimatedDeliveryDaysMax ?? rawMeta.sourcingDaysMax);

  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMin < 1 || rawMax < rawMin) {
    return null;
  }

  const min = Math.round(rawMin);
  const max = Math.round(rawMax);
  const effectiveUnit: DeliveryDurationUnit = hasExplicitWindow ? unit : 'days';
  const multiplier = effectiveUnit === 'weeks' ? 7 : 1;
  const minDays = min * multiplier;
  const maxDays = max * multiplier;
  const unitSingular = effectiveUnit === 'weeks' ? 'week' : 'day';
  const unitPlural = effectiveUnit === 'weeks' ? 'weeks' : 'days';
  const rangeStr = min === max ? `${min} ${min === 1 ? unitSingular : unitPlural}` : `${min}–${max} ${unitPlural}`;

  return {
    min,
    max,
    unit: effectiveUnit,
    minDays,
    maxDays,
    label: `Estimated delivery: ${rangeStr}`,
  };
}

export function formatEstimatedDeliveryWindow(
  meta: Partial<PreorderListingMeta> | Record<string, any> | null | undefined,
  options?: { short?: boolean; compact?: boolean; includePrefix?: boolean }
): string {
  const win = normalizePreorderDeliveryWindow(meta);
  if (!win) return options?.compact ? 'Est. TBD' : 'Estimated delivery: Confirmed after checkout';
  if (options?.compact) {
    const unitShort = win.unit === 'weeks' ? 'w' : 'd';
    return win.min === win.max ? `${win.min}${unitShort}` : `${win.min}–${win.max}${unitShort}`;
  }
  const unitWord =
    win.unit === 'weeks'
      ? win.max === 1 ? 'week' : 'weeks'
      : win.max === 1 ? 'day' : 'days';
  const rangeStr = win.min === win.max ? `${win.min} ${unitWord}` : `${win.min}–${win.max} ${unitWord}`;
  if (options?.short) {
    return options.includePrefix === false ? rangeStr : `Est. ${rangeStr}`;
  }
  return options?.includePrefix === false ? rangeStr : `Estimated delivery: ${rangeStr}`;
}

export function normalizePreorderListingMeta(
  meta: Partial<PreorderListingMeta> | Record<string, any> | null | undefined
): Partial<PreorderListingMeta> | null {
  if (!meta) return null;
  const resolvedCountry = resolveCanonicalCountry({
    code: meta.sourcingCountryCode ? String(meta.sourcingCountryCode) : null,
    name: meta.sourcingCountry ? String(meta.sourcingCountry) : null,
  });

  const rawUnit = String(meta.estimatedDeliveryUnit || '').trim().toLowerCase();
  const unit: DeliveryDurationUnit = rawUnit === 'weeks' ? 'weeks' : 'days';
  const hasExplicitWindow =
    meta.estimatedDeliveryMin !== undefined &&
    meta.estimatedDeliveryMin !== null &&
    meta.estimatedDeliveryMin !== '' &&
    meta.estimatedDeliveryMax !== undefined &&
    meta.estimatedDeliveryMax !== null &&
    meta.estimatedDeliveryMax !== '';

  const minVal = hasExplicitWindow ? Number(meta.estimatedDeliveryMin) : Number(meta.estimatedDeliveryDaysMin);
  const maxVal = hasExplicitWindow ? Number(meta.estimatedDeliveryMax) : Number(meta.estimatedDeliveryDaysMax);
  const multiplier = hasExplicitWindow && unit === 'weeks' ? 7 : 1;

  const hasValidNums = Number.isFinite(minVal) && Number.isFinite(maxVal);

  return {
    ...(meta as Partial<PreorderListingMeta>),
    sourcingCountry: resolvedCountry ? resolvedCountry.name : String(meta.sourcingCountry || '').trim(),
    sourcingCountryCode: resolvedCountry ? resolvedCountry.code : (meta.sourcingCountryCode ? String(meta.sourcingCountryCode).trim().toUpperCase() : undefined),
    estimatedDeliveryUnit: hasExplicitWindow ? unit : 'days',
    ...(hasValidNums
      ? {
          estimatedDeliveryMin: minVal,
          estimatedDeliveryMax: maxVal,
          estimatedDeliveryDaysMin: Math.round(minVal * multiplier),
          estimatedDeliveryDaysMax: Math.round(maxVal * multiplier),
        }
      : {}),
  };
}

export function validatePreorderListingMeta(
  meta: Partial<PreorderListingMeta> | null | undefined,
  options?: { maxDays?: number; maxWeeks?: number }
): {
  valid: boolean;
  errors: string[];
  normalizedMeta?: Partial<PreorderListingMeta>;
} {
  const errors: string[] = [];
  if (!meta) {
    return { valid: false, errors: ['Preorder metadata is required for preorder listings.'] };
  }

  const maxDays = options?.maxDays ?? PREORDER_DELIVERY_LIMITS.maxDays;
  const maxWeeks = options?.maxWeeks ?? PREORDER_DELIVERY_LIMITS.maxWeeks;

  // 1. Sourcing Country (strictly against maintained ISO country registry — no free text!)
  const rawCountry = String(meta.sourcingCountry || '').trim();
  const rawCode = String(meta.sourcingCountryCode || '').trim();
  if (!rawCountry && !rawCode) {
    errors.push('Sourcing country is required for preorder listings.');
  } else {
    const resolvedCountry = resolveCanonicalCountry({
      code: rawCode || null,
      name: rawCountry || null,
    });
    if (!resolvedCountry) {
      errors.push('Please select a valid sourcing country from the supported country list.');
    } else if (rawCode && rawCountry) {
      const byName = resolveCanonicalCountry({ name: rawCountry });
      if (byName && byName.code !== resolvedCountry.code) {
        errors.push('Sourcing country code does not match the selected country name.');
      }
    }
  }

  if (!meta.sourcingStatus || !PREORDER_SOURCING_STATUS_LABELS[meta.sourcingStatus]) {
    errors.push('Select a valid sourcing status (e.g. Not Yet Ordered vs Already Ordered from Supplier).');
  }

  // 2. Estimated Delivery Window (compulsory min, max, unit: days | weeks)
  const rawUnit = meta.estimatedDeliveryUnit !== undefined && meta.estimatedDeliveryUnit !== null && String(meta.estimatedDeliveryUnit) !== ''
    ? String(meta.estimatedDeliveryUnit).trim().toLowerCase()
    : 'days';

  if (rawUnit !== 'days' && rawUnit !== 'weeks') {
    errors.push('Estimated delivery duration unit must be days or weeks.');
  }

  const unit: DeliveryDurationUnit = rawUnit === 'weeks' ? 'weeks' : 'days';
  const hasExplicitWindow =
    meta.estimatedDeliveryMin !== undefined || meta.estimatedDeliveryMax !== undefined;

  const rawMin = hasExplicitWindow ? meta.estimatedDeliveryMin : meta.estimatedDeliveryDaysMin;
  const rawMax = hasExplicitWindow ? meta.estimatedDeliveryMax : meta.estimatedDeliveryDaysMax;
  const minVal = rawMin === undefined || rawMin === null || String(rawMin) === '' ? NaN : Number(rawMin);
  const maxVal = rawMax === undefined || rawMax === null || String(rawMax) === '' ? NaN : Number(rawMax);
  const maxAllowed = unit === 'weeks' ? maxWeeks : maxDays;

  if (!Number.isFinite(minVal) || !Number.isInteger(minVal) || minVal < 1) {
    errors.push(`Minimum estimated delivery duration must be a whole number of at least 1 ${unit === 'weeks' ? 'week' : 'day'}.`);
  }
  if (!Number.isFinite(maxVal) || !Number.isInteger(maxVal) || maxVal < 1) {
    errors.push(`Maximum estimated delivery duration must be a whole number of at least 1 ${unit === 'weeks' ? 'week' : 'day'}.`);
  }
  if (Number.isFinite(minVal) && Number.isFinite(maxVal) && minVal >= 1 && maxVal >= 1) {
    if (maxVal < minVal) {
      errors.push('Maximum estimated delivery duration cannot be less than minimum duration.');
    }
    if (minVal > maxAllowed || maxVal > maxAllowed) {
      errors.push(`Estimated delivery window cannot exceed ${maxAllowed} ${unit}.`);
    }
  }

  if (!String(meta.conditionExpectation || '').trim()) {
    errors.push('Disclose expected condition grade/specs for sourced units.');
  }
  if (!String(meta.delayDisclosure || '').trim()) {
    errors.push('Provide a plain-English delay and customs risk disclosure.');
  }
  if (!meta.photoKind) {
    errors.push('Label preorder photos as Actual Unit, Representative Model, or Supplier Reference.');
  }
  if (meta.expectedDispatchStart && meta.expectedDispatchEnd) {
    const startMs = Date.parse(meta.expectedDispatchStart);
    const endMs = Date.parse(meta.expectedDispatchEnd);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      errors.push('Expected dispatch date range is invalid (end date must be on or after start date).');
    }
  }
  if (meta.expectedDispatchMode === 'exact' && meta.expectedDispatchDate) {
    if (Number.isNaN(Date.parse(meta.expectedDispatchDate))) {
      errors.push('Expected dispatch date must be a valid calendar date.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalizedMeta: errors.length === 0 ? (normalizePreorderListingMeta(meta) || undefined) : undefined,
  };
}

export const PREORDER_POLICY_SLUGS = {
  customer: 'customer-preorder-policy',
  vendor: 'vendor-preorder-agreement',
  internal: 'internal-preorder-operational-policy',
} as const;
