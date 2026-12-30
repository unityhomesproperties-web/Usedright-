import {
  AccessoryItem,
  BundleItemSummary,
  CartItem,
  DeliveryConfig,
  DeliveryMethod,
  DeviceListing,
  GiftOrderDetails,
  GiftSenderVisibility,
  ListingFilters,
  Order,
  CosmeticGrade,
  PlatformConfig,
  PlatformFeeConfig,
  ProductVariation,
  PromoBadgeType,
  SpecialDiscoveryFilter,
  StarterPackDto,
  VendorStorefront,
  FunctionalTestStatus,
} from '../types/marketplace';
import { getListingVendorState, normalizeNigerianState } from './nigerianStates';
import {
  getEffectiveFunctionalStatus,
  getSimRestrictionDetails,
  hasReplacedBattery,
  hasReplacedScreen,
  normalizeCosmeticGradeKey,
  validateVendorConditionClaims,
} from './deviceCondition';
import {
  isListingPreorder,
  resolveEstimatedDeliveryDates,
  resolveSourcingModeFromListing,
  type FulfillmentType,
  type SourcingMode,
} from './fulfilmentEngine';
import { inferListingSubcategory } from './taxonomyAndCompatibility';
import {
  getListingStartingPrice,
  getVariationAvailableStock,
  isBodyReplacedListing,
  isCustomisedListing,
  isGadgetCategory,
} from './productConfig';
import {
  IPHONE_12_VARIATIONS,
  IPHONE_13_PRO_VARIATIONS,
  MACBOOK_PRO_M2_VARIATIONS,
} from '../data/variationsData';

export * from './taxonomyAndCompatibility';

// Approved UrPlug platform commercial ceilings and defaults
export const MAX_CUSTOMER_FEE_RATE = 0.003; // 0.3% strict max & default customer service fee
export const MIN_CUSTOMER_FEE_NAIRA = 500; // ₦500 minimum customer service fee per parent checkout
export const MAX_CUSTOMER_FEE_NAIRA = 1200; // ₦1,200 strict cap per parent checkout
export const CUSTOMER_FEE_CAP_NAIRA = 1200;
export const MAX_VENDOR_FEE_RATE = 0.005; // 0.5% strict max & default vendor service fee
export const MIN_VENDOR_FEE_NAIRA = 500; // ₦500 minimum vendor service fee per vendor sub-order
export const MAX_VENDOR_FEE_NAIRA = 1800; // ₦1,800 strict cap per vendor sub-order
export const VENDOR_FEE_CAP_NAIRA = 1800;
export const MAX_COMBINED_FEE_RATE = 0.008; // 0.8% max combined nominal rate before clamps
export const BUYER_FEE_RATE = 0.003; // 0.3% Ready for Delivery customer Service fee
export const SELLER_FEE_RATE = 0.005; // 0.5% Ready for Delivery Vendor Service Fee
export const FEE_CONFIG_VERSION = '2026.4';
// Pre-order fee schedule constants (applied strictly to preorder fulfilment lines)
export const PREORDER_CUSTOMER_FEE_RATE = 0.015; // 1.5% Pre-order customer Service fee (preserved)
export const MIN_PREORDER_CUSTOMER_FEE_NAIRA = 800; // ₦800 minimum
export const MAX_PREORDER_CUSTOMER_FEE_NAIRA = 2000; // ₦2,000 maximum
export const PREORDER_VENDOR_FEE_RATE = 0.005; // 0.5% Pre-order Vendor Service Fee
export const MIN_PREORDER_VENDOR_FEE_NAIRA = 1500; // ₦1,500 minimum
export const MAX_PREORDER_VENDOR_FEE_NAIRA = 3000; // ₦3,000 absolute maximum (never exceeded)
export const PREORDER_FEE_CONFIG_VERSION = 'preorder-2026.2';
export const DEFAULT_FIXED_DELIVERY_FEE = 3000; // ₦3,000 per vendor before checkout cap
export const MAX_CHECKOUT_DELIVERY_FEE = 3500; // ₦3,500 hard checkout delivery cap for customers across entire checkout
export const DEFAULT_NIN_THRESHOLD_NAIRA = 1_000_000; // ₦1,000,000 threshold requiring customer NIN verification

export type FeeClampApplied = 'none' | 'min' | 'max';

export interface ServiceFeeKoboBreakdown {
  eligibleSubtotalKobo: number;
  eligibleSubtotalNaira: number;
  rate: number;
  rateBpsScaled100k: number;
  minFeeKobo: number;
  maxFeeKobo: number;
  calculatedBeforeClampKobo: number;
  calculatedBeforeClampNaira: number;
  feeKobo: number;
  feeNaira: number;
  clampApplied: FeeClampApplied;
}

/**
 * Integer-safe currency conversion & kobo-authoritative fee calculation (zero IEEE-754 float math).
 */
export function toKobo(nairaAmount: number): number {
  if (!Number.isFinite(nairaAmount)) return 0;
  return Math.round(nairaAmount * 100);
}

export function fromKoboRound(koboAmount: number): number {
  if (!Number.isFinite(koboAmount)) return 0;
  return Math.round(koboAmount / 100);
}

export function calculateServiceFeeKoboBreakdown(params: {
  eligibleSubtotalKobo: number;
  rate: number;
  maxAllowedRate: number;
  minFeeKobo: number;
  maxFeeKobo: number;
}): ServiceFeeKoboBreakdown {
  const cleanSubtotalKobo =
    Number.isFinite(params.eligibleSubtotalKobo) && params.eligibleSubtotalKobo > 0
      ? Math.round(params.eligibleSubtotalKobo)
      : 0;
  const cleanRate = Number.isFinite(params.rate) && params.rate > 0
    ? Math.min(params.rate, params.maxAllowedRate)
    : 0;
  const rateBpsScaled100k = Math.round(cleanRate * 100_000); // e.g. 0.003 -> 300, 0.005 -> 500
  const maxFeeKobo =
    Number.isFinite(params.maxFeeKobo) && params.maxFeeKobo >= 0
      ? Math.round(params.maxFeeKobo)
      : 0;
  const rawMinKobo =
    Number.isFinite(params.minFeeKobo) && params.minFeeKobo >= 0
      ? Math.round(params.minFeeKobo)
      : 0;
  const minFeeKobo = maxFeeKobo > 0 ? Math.min(rawMinKobo, maxFeeKobo) : rawMinKobo;

  if (cleanSubtotalKobo <= 0 || rateBpsScaled100k <= 0) {
    return {
      eligibleSubtotalKobo: cleanSubtotalKobo,
      eligibleSubtotalNaira: fromKoboRound(cleanSubtotalKobo),
      rate: cleanRate,
      rateBpsScaled100k,
      minFeeKobo,
      maxFeeKobo,
      calculatedBeforeClampKobo: 0,
      calculatedBeforeClampNaira: 0,
      feeKobo: 0,
      feeNaira: 0,
      clampApplied: 'none',
    };
  }

  // Integer kobo calculation with round half-up via Math.round on integer numerator
  const calculatedBeforeClampKobo = Math.round(
    (cleanSubtotalKobo * rateBpsScaled100k) / 100_000
  );

  let feeKobo = calculatedBeforeClampKobo;
  let clampApplied: FeeClampApplied = 'none';
  if (minFeeKobo > 0 && calculatedBeforeClampKobo < minFeeKobo) {
    feeKobo = minFeeKobo;
    clampApplied = 'min';
  } else if (maxFeeKobo > 0 && calculatedBeforeClampKobo > maxFeeKobo) {
    feeKobo = maxFeeKobo;
    clampApplied = 'max';
  }

  return {
    eligibleSubtotalKobo: cleanSubtotalKobo,
    eligibleSubtotalNaira: fromKoboRound(cleanSubtotalKobo),
    rate: cleanRate,
    rateBpsScaled100k,
    minFeeKobo,
    maxFeeKobo,
    calculatedBeforeClampKobo,
    calculatedBeforeClampNaira: fromKoboRound(calculatedBeforeClampKobo),
    feeKobo,
    feeNaira: fromKoboRound(feeKobo),
    clampApplied,
  };
}

export function calculateCustomerServiceFeeKobo(params: {
  eligibleSubtotalKobo: number;
  rate?: number;
  minFeeKobo?: number;
  maxFeeKobo?: number;
}): ServiceFeeKoboBreakdown {
  const maxAllowedCapKobo = toKobo(MAX_CUSTOMER_FEE_NAIRA);
  const requestedCapKobo =
    params.maxFeeKobo !== undefined && Number.isFinite(params.maxFeeKobo) && params.maxFeeKobo >= 0
      ? Math.min(Math.round(params.maxFeeKobo), maxAllowedCapKobo)
      : maxAllowedCapKobo;
  const requestedMinKobo =
    params.minFeeKobo !== undefined && Number.isFinite(params.minFeeKobo) && params.minFeeKobo >= 0
      ? Math.min(Math.round(params.minFeeKobo), requestedCapKobo)
      : Math.min(toKobo(MIN_CUSTOMER_FEE_NAIRA), requestedCapKobo);

  return calculateServiceFeeKoboBreakdown({
    eligibleSubtotalKobo: params.eligibleSubtotalKobo,
    rate: params.rate ?? BUYER_FEE_RATE,
    maxAllowedRate: MAX_CUSTOMER_FEE_RATE,
    minFeeKobo: requestedMinKobo,
    maxFeeKobo: requestedCapKobo,
  });
}

export function calculateVendorServiceFeeKobo(params: {
  eligibleSubtotalKobo: number;
  rate?: number;
  minFeeKobo?: number;
  maxFeeKobo?: number;
}): ServiceFeeKoboBreakdown {
  const maxAllowedCapKobo = toKobo(MAX_VENDOR_FEE_NAIRA);
  const requestedCapKobo =
    params.maxFeeKobo !== undefined && Number.isFinite(params.maxFeeKobo) && params.maxFeeKobo >= 0
      ? Math.min(Math.round(params.maxFeeKobo), maxAllowedCapKobo)
      : maxAllowedCapKobo;
  const requestedMinKobo =
    params.minFeeKobo !== undefined && Number.isFinite(params.minFeeKobo) && params.minFeeKobo >= 0
      ? Math.min(Math.round(params.minFeeKobo), requestedCapKobo)
      : Math.min(toKobo(MIN_VENDOR_FEE_NAIRA), requestedCapKobo);

  return calculateServiceFeeKoboBreakdown({
    eligibleSubtotalKobo: params.eligibleSubtotalKobo,
    rate: params.rate ?? SELLER_FEE_RATE,
    maxAllowedRate: MAX_VENDOR_FEE_RATE,
    minFeeKobo: requestedMinKobo,
    maxFeeKobo: requestedCapKobo,
  });
}

export interface ThreePartyProcessingSplit {
  customerProcessingSharePct: number;
  vendorProcessingSharePct: number;
  urplugProcessingSharePct: number;
}

export function validateThreePartyProcessingSplit(
  input: Partial<ThreePartyProcessingSplit>
): { valid: boolean; errors: string[]; normalized?: ThreePartyProcessingSplit } {
  const errors: string[] = [];
  const c = Number(input.customerProcessingSharePct);
  const v = Number(input.vendorProcessingSharePct);
  const u = Number(input.urplugProcessingSharePct);

  if (!Number.isFinite(c) || c < 0 || c > 100) {
    errors.push('Customer processing fee share percentage must be between 0% and 100%.');
  }
  if (!Number.isFinite(v) || v < 0 || v > 100) {
    errors.push('Vendor processing fee share percentage must be between 0% and 100%.');
  }
  if (!Number.isFinite(u) || u < 0 || u > 100) {
    errors.push('UrPlug processing fee share percentage must be between 0% and 100%.');
  }

  if (errors.length === 0) {
    const sum = Math.round((c + v + u) * 100) / 100;
    if (Math.abs(sum - 100) > 0.01) {
      errors.push(`Three-party processing fee split must sum strictly to 100% (currently ${sum}%).`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    normalized: {
      customerProcessingSharePct: Math.round(c * 100) / 100,
      vendorProcessingSharePct: Math.round(v * 100) / 100,
      urplugProcessingSharePct: Math.round(u * 100) / 100,
    },
  };
}

export function isLiveProcessingSplitReady(
  feeConfig: PlatformFeeConfig | undefined | null,
  isDemo: boolean
): {
  ready: boolean;
  reason?: string;
  split: ThreePartyProcessingSplit | null;
} {
  if (feeConfig) {
    const hasFields =
      feeConfig.customerProcessingSharePct !== undefined &&
      feeConfig.vendorProcessingSharePct !== undefined &&
      feeConfig.urplugProcessingSharePct !== undefined;
    if (hasFields) {
      const check = validateThreePartyProcessingSplit({
        customerProcessingSharePct: feeConfig.customerProcessingSharePct,
        vendorProcessingSharePct: feeConfig.vendorProcessingSharePct,
        urplugProcessingSharePct: feeConfig.urplugProcessingSharePct,
      });
      if (isDemo && check.valid && check.normalized) {
        return { ready: true, split: check.normalized };
      }
      if (
        !isDemo &&
        feeConfig.processingSplitConfigured === true &&
        feeConfig.processingSplitApproved === true &&
        check.valid &&
        check.normalized
      ) {
        return { ready: true, split: check.normalized };
      }
      if (!isDemo) {
        return {
          ready: false,
          reason: !check.valid
            ? check.errors[0]
            : 'Live checkout is blocked until Super Admin configures and explicitly approves the 3-party Bachs processing fee allocation.',
          split: null,
        };
      }
    }
  }

  if (isDemo) {
    // Isolated demo-mode simulation fallback only (never applied to live payments)
    return {
      ready: true,
      split: {
        customerProcessingSharePct: 0,
        vendorProcessingSharePct: 50,
        urplugProcessingSharePct: 50,
      },
    };
  }

  return {
    ready: false,
    reason:
      'Live checkout is blocked: Super Admin must configure and approve the 3-party Bachs processing fee percentages (Customer + Vendor + UrPlug = 100%) before live payments can start.',
    split: null,
  };
}

export function allocateThreePartyBachsFee(
  totalProcessingFeeNaira: number,
  split: ThreePartyProcessingSplit
): {
  totalFeeNaira: number;
  customerShareNaira: number;
  vendorShareNaira: number;
  urplugShareNaira: number;
} {
  const totalFeeNaira = Number.isFinite(totalProcessingFeeNaira)
    ? Math.max(0, Math.round(totalProcessingFeeNaira))
    : 0;
  if (totalFeeNaira === 0) {
    return {
      totalFeeNaira: 0,
      customerShareNaira: 0,
      vendorShareNaira: 0,
      urplugShareNaira: 0,
    };
  }

  const customerShareNaira = Math.round((totalFeeNaira * split.customerProcessingSharePct) / 100);
  const vendorShareNaira = Math.min(
    Math.max(0, totalFeeNaira - customerShareNaira),
    Math.round((totalFeeNaira * split.vendorProcessingSharePct) / 100)
  );
  const urplugShareNaira = Math.max(0, totalFeeNaira - customerShareNaira - vendorShareNaira);

  return {
    totalFeeNaira,
    customerShareNaira,
    vendorShareNaira,
    urplugShareNaira,
  };
}

export function calculateBuyerServiceCharge(
  itemPrice: number,
  rate: number = BUYER_FEE_RATE,
  capNaira: number = MAX_CUSTOMER_FEE_NAIRA,
  minNaira: number = MIN_CUSTOMER_FEE_NAIRA
): number {
  if (!Number.isFinite(itemPrice) || itemPrice <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  return calculateCustomerServiceFeeKobo({
    eligibleSubtotalKobo: toKobo(Math.round(itemPrice)),
    rate,
    minFeeKobo: toKobo(minNaira),
    maxFeeKobo: toKobo(capNaira),
  }).feeNaira;
}

export function calculateSellerServiceCharge(
  itemPrice: number,
  rate: number = SELLER_FEE_RATE,
  capNaira: number = MAX_VENDOR_FEE_NAIRA,
  minNaira: number = MIN_VENDOR_FEE_NAIRA
): number {
  if (!Number.isFinite(itemPrice) || itemPrice <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  return calculateVendorServiceFeeKobo({
    eligibleSubtotalKobo: toKobo(Math.round(itemPrice)),
    rate,
    minFeeKobo: toKobo(minNaira),
    maxFeeKobo: toKobo(capNaira),
  }).feeNaira;
}

export function calculateSellerNetPayout(
  itemPrice: number,
  rate: number = SELLER_FEE_RATE,
  capNaira: number = MAX_VENDOR_FEE_NAIRA,
  minNaira: number = MIN_VENDOR_FEE_NAIRA
): number {
  const cleanSubtotalKobo = toKobo(Math.max(0, Math.round(itemPrice)));
  const feeKobo = calculateVendorServiceFeeKobo({
    eligibleSubtotalKobo: cleanSubtotalKobo,
    rate,
    minFeeKobo: toKobo(minNaira),
    maxFeeKobo: toKobo(capNaira),
  }).feeKobo;
  return fromKoboRound(Math.max(0, cleanSubtotalKobo - feeKobo));
}

export function calculateOrderFinancials(
  itemPrice: number,
  deliveryFee: number,
  accessoriesPrice: number = 0,
  referralDiscount: number = 0,
  customerFeeRate: number = BUYER_FEE_RATE,
  customerFeeCapNaira: number = MAX_CUSTOMER_FEE_NAIRA,
  customerFeeMinNaira: number = MIN_CUSTOMER_FEE_NAIRA
) {
  const subtotal = Math.round(itemPrice) + Math.round(accessoriesPrice);
  const effectiveDeliveryFee = Math.min(Math.max(0, Math.round(deliveryFee)), MAX_CHECKOUT_DELIVERY_FEE);
  const feeBreakdown = calculateCustomerServiceFeeKobo({
    eligibleSubtotalKobo: toKobo(subtotal),
    rate: customerFeeRate,
    minFeeKobo: toKobo(customerFeeMinNaira),
    maxFeeKobo: toKobo(customerFeeCapNaira),
  });
  const serviceCharge = feeBreakdown.feeNaira;
  const total = Math.max(0, subtotal + serviceCharge + effectiveDeliveryFee - Math.round(referralDiscount));
  return {
    itemPrice: Math.round(itemPrice),
    accessoriesPrice: Math.round(accessoriesPrice),
    subtotal,
    eligibleSubtotalKobo: feeBreakdown.eligibleSubtotalKobo,
    serviceCharge,
    customer_platform_service_fee: serviceCharge,
    customerFeeKobo: feeBreakdown.feeKobo,
    customerFeeCalculatedBeforeClampKobo: feeBreakdown.calculatedBeforeClampKobo,
    customerFeeClampApplied: feeBreakdown.clampApplied,
    customerFeeRate: feeBreakdown.rate,
    customerFeeMinNaira: fromKoboRound(feeBreakdown.minFeeKobo),
    customerFeeCapNaira: fromKoboRound(feeBreakdown.maxFeeKobo),
    deliveryFee: effectiveDeliveryFee,
    referralDiscount: Math.round(referralDiscount),
    total,
  };
}

export function validatePlatformFeeConfig(input: {
  customerFeeRate: number;
  vendorFeeRate: number;
  customerFeeMinNaira?: number;
  vendorFeeMinNaira?: number;
  customerFeeCapNaira?: number;
  vendorFeeCapNaira?: number;
  deliveryCapNaira?: number;
  customerProcessingSharePct?: number;
  vendorProcessingSharePct?: number;
  urplugProcessingSharePct?: number;
  vendorSpecificRates?: Record<string, number>;
  effectiveDate?: string;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!Number.isFinite(input.customerFeeRate) || input.customerFeeRate < 0) {
    errors.push('Customer service fee rate cannot be negative.');
  } else if (input.customerFeeRate > MAX_CUSTOMER_FEE_RATE + 1e-9) {
    errors.push('Customer service fee cannot exceed the maximum 0.3% limit.');
  }

  if (!Number.isFinite(input.vendorFeeRate) || input.vendorFeeRate < 0) {
    errors.push('Vendor Platform Service Fee rate cannot be negative.');
  } else if (input.vendorFeeRate > MAX_VENDOR_FEE_RATE + 1e-9) {
    errors.push('Vendor Platform Service Fee cannot exceed the maximum 0.5% limit.');
  }

  const effectiveCustomerCap =
    input.customerFeeCapNaira !== undefined ? input.customerFeeCapNaira : MAX_CUSTOMER_FEE_NAIRA;
  if (input.customerFeeCapNaira !== undefined) {
    if (!Number.isFinite(input.customerFeeCapNaira) || input.customerFeeCapNaira < 0) {
      errors.push('Customer service fee cap cannot be negative.');
    } else if (input.customerFeeCapNaira > MAX_CUSTOMER_FEE_NAIRA) {
      errors.push(`Customer service fee cap cannot exceed ₦${MAX_CUSTOMER_FEE_NAIRA.toLocaleString('en-NG')}.`);
    }
  }

  if (input.customerFeeMinNaira !== undefined) {
    if (!Number.isFinite(input.customerFeeMinNaira) || input.customerFeeMinNaira < 0) {
      errors.push('Customer service fee minimum cannot be negative.');
    } else if (input.customerFeeMinNaira > effectiveCustomerCap) {
      errors.push(
        `Customer service fee minimum (₦${Math.round(input.customerFeeMinNaira).toLocaleString('en-NG')}) cannot exceed the customer cap (₦${Math.round(effectiveCustomerCap).toLocaleString('en-NG')}).`
      );
    } else if (input.customerFeeMinNaira > MAX_CUSTOMER_FEE_NAIRA) {
      errors.push(`Customer service fee minimum cannot exceed ₦${MAX_CUSTOMER_FEE_NAIRA.toLocaleString('en-NG')}.`);
    }
  }

  const effectiveVendorCap =
    input.vendorFeeCapNaira !== undefined ? input.vendorFeeCapNaira : MAX_VENDOR_FEE_NAIRA;
  if (input.vendorFeeCapNaira !== undefined) {
    if (!Number.isFinite(input.vendorFeeCapNaira) || input.vendorFeeCapNaira < 0) {
      errors.push('Vendor service fee cap cannot be negative.');
    } else if (input.vendorFeeCapNaira > MAX_VENDOR_FEE_NAIRA) {
      errors.push(`Vendor service fee cap cannot exceed ₦${MAX_VENDOR_FEE_NAIRA.toLocaleString('en-NG')}.`);
    }
  }

  if (input.vendorFeeMinNaira !== undefined) {
    if (!Number.isFinite(input.vendorFeeMinNaira) || input.vendorFeeMinNaira < 0) {
      errors.push('Vendor service fee minimum cannot be negative.');
    } else if (input.vendorFeeMinNaira > effectiveVendorCap) {
      errors.push(
        `Vendor service fee minimum (₦${Math.round(input.vendorFeeMinNaira).toLocaleString('en-NG')}) cannot exceed the vendor cap (₦${Math.round(effectiveVendorCap).toLocaleString('en-NG')}).`
      );
    } else if (input.vendorFeeMinNaira > MAX_VENDOR_FEE_NAIRA) {
      errors.push(`Vendor service fee minimum cannot exceed ₦${MAX_VENDOR_FEE_NAIRA.toLocaleString('en-NG')}.`);
    }
  }

  if (input.effectiveDate !== undefined) {
    const trimmedDate = String(input.effectiveDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(trimmedDate) || Number.isNaN(Date.parse(trimmedDate))) {
      errors.push('Effective date must be a valid YYYY-MM-DD calendar date.');
    }
  }

  if (input.deliveryCapNaira !== undefined) {
    if (!Number.isFinite(input.deliveryCapNaira) || input.deliveryCapNaira < 0) {
      errors.push('Delivery fee cap cannot be negative.');
    } else if (input.deliveryCapNaira > MAX_CHECKOUT_DELIVERY_FEE) {
      errors.push(`Checkout delivery fee cap cannot exceed ₦${MAX_CHECKOUT_DELIVERY_FEE.toLocaleString('en-NG')}.`);
    }
  }

  const anyProcessingProvided =
    input.customerProcessingSharePct !== undefined ||
    input.vendorProcessingSharePct !== undefined ||
    input.urplugProcessingSharePct !== undefined;
  if (anyProcessingProvided) {
    const splitValidation = validateThreePartyProcessingSplit({
      customerProcessingSharePct: input.customerProcessingSharePct,
      vendorProcessingSharePct: input.vendorProcessingSharePct,
      urplugProcessingSharePct: input.urplugProcessingSharePct,
    });
    errors.push(...splitValidation.errors);
  }

  if (input.vendorSpecificRates) {
    for (const [vendorId, rate] of Object.entries(input.vendorSpecificRates)) {
      if (!Number.isFinite(rate) || rate < 0 || rate > MAX_VENDOR_FEE_RATE + 1e-9) {
        errors.push(`Negotiated vendor rate for ${vendorId} must be between 0% and 0.5%.`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface VendorQuoteGroup {
  vendorId: string;
  vendorName: string;
  vendorState: string;
  vendorNumber: string;
  vendorRating: number;
  vendorVerified: boolean;
  shipmentKey?: string;
  shipmentNumber?: number;
  fulfillmentType?: FulfillmentType;
  sourcingMode?: SourcingMode;
  estimatedDeliveryStart?: string;
  estimatedDeliveryEnd?: string;
  preorderSourcingStatus?: string;
  pickupLocation: string;
  pickupHours: string;
  pickupInstructions: string;
  items: {
    cartItemId: string;
    listing: DeviceListing;
    selectedVariation?: CartItem['selectedVariation'];
    selectedUnitId?: string;
    quantity: number;
    unitPrice: number;
    accessoriesTotal: number;
    lineSubtotal: number;
    selectedAccessories: NonNullable<CartItem['selectedAccessories']>;
    starterPackId?: string;
    starterPackTitle?: string;
    starterPackItems?: { listingId: string; title: string; quantity: number; role: string }[];
  }[];
  vendorSubtotal: number;
  vendorEligibleSubtotal: number;
  vendorEligibleSubtotalKobo: number;
  vendorDeliveryFee: number;
  actualVendorDeliveryFee: number;
  vendorDeliverySubsidy: number;
  customerFeeShare: number;
  customerProcessingShareNaira: number;
  vendorProcessingShareNaira: number;
  urplugProcessingShareNaira: number;
  vendorFeeRate: number;
  vendor_platform_service_fee: number;
  vendorFeeKobo: number;
  vendorFeeCalculatedBeforeClampKobo: number;
  vendorFeeClampApplied: FeeClampApplied;
  vendorFeeMinNaira: number;
  vendorFeeCapNaira: number;
  feeScheduleId?: 'r4d-vendor-fee' | 'preorder-vendor-fee';
  feeScheduleVersion?: string;
  netVendorPayout: number;
  netVendorPayoutKobo: number;
  estimatedDeliveryWindow: string;
}

export interface MultiVendorCheckoutQuote {
  vendorGroups: VendorQuoteGroup[];
  vendorCount: number;
  totalItemsCount: number;
  subtotal: number;
  eligibleSubtotalNaira: number;
  eligibleSubtotalKobo: number;
  vendorDiscountNaira: number;
  platformDiscountNaira: number;
  customerFeeRate: number;
  customer_platform_service_fee: number;
  customerFeeKobo: number;
  customerFeeCalculatedBeforeClampKobo: number;
  customerFeeClampApplied: FeeClampApplied;
  customerFeeMinNaira: number;
  customerFeeCapNaira: number;
  customerProcessingSharePct: number;
  vendorProcessingSharePct: number;
  urplugProcessingSharePct: number;
  customerProcessingShareNaira: number;
  vendorProcessingShareNaira: number;
  urplugProcessingShareNaira: number;
  estimatedProcessingFeeNaira?: number;
  processingSplitReady: boolean;
  processingSplitBlockReason?: string;
  feeConfigVersion: string;
  deliveryFeeTotal: number;
  actualDeliveryCostTotal: number;
  deliverySubsidyTotal: number;
  subsidyPayer: 'platform' | 'vendor' | 'none';
  deliveryCapApplied: boolean;
  deliveryCapLimit: number;
  deliveryProvider: string;
  fixedDeliveryFeePerVendor: number;
  referralDiscount: number;
  totalAmount: number;
  unavailableItemIds: string[];
  priceChangedItems: { listingId: string; title: string; oldPrice: number; newPrice: number }[];
  hasBlockingIssues: boolean;
  isMixedCart?: boolean;
  hasReadyStockItems?: boolean;
  hasPreorderItems?: boolean;
}

export function calculateMultiVendorCheckoutQuote(params: {
  cartItems: CartItem[];
  deliveryMethod: DeliveryMethod;
  listings?: DeviceListing[];
  vendors?: VendorStorefront[];
  starterPacks?: StarterPackDto[];
  feeConfig?: PlatformFeeConfig;
  preorderFeeConfig?: {
    version?: string;
    active?: boolean;
    customerFeeRate?: number;
    customerFeeMinNaira?: number;
    customerFeeMaxNaira?: number;
    vendorFeeRate?: number;
    vendorFeeMinNaira?: number;
    vendorFeeMaxNaira?: number;
  };
  deliveryConfig?: DeliveryConfig;
  referralDiscount?: number;
  vendorDiscountNaira?: number;
  platformDiscountNaira?: number;
  estimatedBachsProcessingFeeNaira?: number;
  isDemo?: boolean;
}): MultiVendorCheckoutQuote {
  const {
    cartItems,
    deliveryMethod,
    listings = [],
    vendors = [],
    starterPacks = [],
    feeConfig,
    preorderFeeConfig,
    deliveryConfig,
    referralDiscount = 0,
    vendorDiscountNaira = 0,
    platformDiscountNaira = 0,
    estimatedBachsProcessingFeeNaira = 0,
    isDemo = true,
  } = params;

  const customerFeeRate = Math.min(
    Math.max(0, feeConfig?.customerFeeRate ?? BUYER_FEE_RATE),
    MAX_CUSTOMER_FEE_RATE
  );
  const customerFeeCapNaira = Math.min(
    Math.max(0, Math.round(feeConfig?.customerFeeCapNaira ?? MAX_CUSTOMER_FEE_NAIRA)),
    MAX_CUSTOMER_FEE_NAIRA
  );
  const customerFeeMinNaira = Math.min(
    Math.max(0, Math.round(feeConfig?.customerFeeMinNaira ?? MIN_CUSTOMER_FEE_NAIRA)),
    customerFeeCapNaira
  );
  const defaultVendorFeeRate = Math.min(
    Math.max(0, feeConfig?.vendorFeeRate ?? SELLER_FEE_RATE),
    MAX_VENDOR_FEE_RATE
  );
  const vendorFeeCapNaira = Math.min(
    Math.max(0, Math.round(feeConfig?.vendorFeeCapNaira ?? MAX_VENDOR_FEE_NAIRA)),
    MAX_VENDOR_FEE_NAIRA
  );
  const vendorFeeMinNaira = Math.min(
    Math.max(0, Math.round(feeConfig?.vendorFeeMinNaira ?? MIN_VENDOR_FEE_NAIRA)),
    vendorFeeCapNaira
  );
  const deliveryCapLimit = Math.min(
    Math.max(0, feeConfig?.deliveryCapNaira ?? MAX_CHECKOUT_DELIVERY_FEE),
    MAX_CHECKOUT_DELIVERY_FEE
  );
  const fixedPerVendorFee =
    deliveryMethod === 'physical_pickup'
      ? 0
      : Math.max(0, Math.round(deliveryConfig?.fixedDeliveryFee ?? DEFAULT_FIXED_DELIVERY_FEE));

  const unavailableItemIds: string[] = [];
  const priceChangedItems: { listingId: string; title: string; oldPrice: number; newPrice: number }[] = [];

  const groupMap = new Map<string, VendorQuoteGroup>();

  for (let idx = 0; idx < cartItems.length; idx++) {
    const item = cartItems[idx];
    const cartItemId = item.id || `${item.starterPackId || item.listing.id}-${item.selectedVariation?.id || 'base'}-${idx}`;
    const latestListing = listings.find((l) => l.id === item.listing.id);
    const activeListing = latestListing || item.listing;
    const matchedPack = item.starterPackId
      ? starterPacks.find((p) => p.id === item.starterPackId)
      : undefined;

    const effectiveVariations =
      latestListing?.variations && latestListing.variations.length > 0
        ? latestListing.variations
        : latestListing?.id === 'dev-phone-10'
        ? IPHONE_12_VARIATIONS
        : latestListing?.id === 'dev-phone-2'
        ? IPHONE_13_PRO_VARIATIONS
        : latestListing?.id === 'dev-laptop-1'
        ? MACBOOK_PRO_M2_VARIATIONS
        : [];
    const matchedEffectiveVar =
      item.selectedVariation && effectiveVariations.length > 0
        ? effectiveVariations.find((v) => v.id === item.selectedVariation?.id)
        : undefined;

    if (item.starterPackId && matchedPack) {
      if (matchedPack.status !== 'active' || (matchedPack.availableStock ?? matchedPack.stockQuantity ?? 0) < item.quantity) {
        unavailableItemIds.push(cartItemId);
      }
    } else if (latestListing) {
      if (latestListing.status !== 'Active') {
        unavailableItemIds.push(cartItemId);
      } else if (item.selectedVariation && effectiveVariations.length > 0 && !item.selectedVariation.id.startsWith('cfg-')) {
        if (
          !matchedEffectiveVar ||
          matchedEffectiveVar.disabled ||
          !matchedEffectiveVar.isAvailable ||
          getVariationAvailableStock(matchedEffectiveVar) < item.quantity
        ) {
          unavailableItemIds.push(cartItemId);
        }
      } else if (item.selectedVariation && item.selectedVariation.id.startsWith('cfg-')) {
        if (
          item.selectedVariation.disabled ||
          !item.selectedVariation.isAvailable ||
          getVariationAvailableStock(item.selectedVariation) < item.quantity
        ) {
          unavailableItemIds.push(cartItemId);
        }
      } else if (
        Math.max(0, (latestListing.stockQuantity ?? latestListing.totalStock ?? 1) - (latestListing.reservedQuantity ?? 0)) <
        item.quantity
      ) {
        unavailableItemIds.push(cartItemId);
      }
    }

    const quotedUnitPrice = Math.round(item.selectedVariation?.price ?? item.listing.price);
    const authoritativeUnitPrice = Math.round(
      matchedPack
        ? matchedPack.packagePriceNaira ?? matchedPack.bundlePrice ?? quotedUnitPrice
        : latestListing
        ? matchedEffectiveVar
          ? matchedEffectiveVar.price
          : item.selectedVariation?.id.startsWith('cfg-')
          ? item.selectedVariation.price
          : latestListing.price
        : quotedUnitPrice
    );

    if ((matchedPack || latestListing) && authoritativeUnitPrice !== quotedUnitPrice) {
      priceChangedItems.push({
        listingId: activeListing.id,
        title: matchedPack ? matchedPack.title : activeListing.title,
        oldPrice: quotedUnitPrice,
        newPrice: authoritativeUnitPrice,
      });
    }

    const qty = Math.max(1, Math.floor(Number(item.quantity || 1)));
    const selectedAccessories = item.selectedAccessories || [];
    for (const acc of selectedAccessories) {
      if (!Number.isFinite(acc.price) || acc.price < 0) {
        throw new Error(`Invalid accessory price for "${acc.name || acc.id}".`);
      }
    }
    const accessoriesTotal = selectedAccessories.reduce((sum, a) => sum + Math.round(a.price) * qty, 0);
    const lineSubtotal = authoritativeUnitPrice * qty + accessoriesTotal;

    const vendorId = activeListing.sellerId;
    const vendorRecord = vendors.find((v) => v.id === vendorId);
    const activeListingAny = activeListing as DeviceListing & {
      availabilityType?: string;
      preorderMeta?: { sourcingCountry?: string; sourcingStatus?: string; estimatedDeliveryDaysMin?: number; estimatedDeliveryDaysMax?: number } | null;
      preorderMetaJson?: { sourcingCountry?: string; sourcingStatus?: string; estimatedDeliveryDaysMin?: number; estimatedDeliveryDaysMax?: number } | null;
    };
    const itemFulfillmentType: FulfillmentType = isListingPreorder(activeListingAny)
      ? 'preorder'
      : 'ready_stock';
    const shipmentKey = `${vendorId}::${itemFulfillmentType}`;

    if (!groupMap.has(shipmentKey)) {
      const configuredRate =
        feeConfig?.vendorSpecificRates?.[vendorId] ??
        vendorRecord?.negotiatedVendorFeeRate ??
        defaultVendorFeeRate;
      const clampedVendorRate = Math.min(Math.max(0, configuredRate), MAX_VENDOR_FEE_RATE);
      const sourcingMode: SourcingMode | undefined =
        itemFulfillmentType === 'preorder'
          ? resolveSourcingModeFromListing(
              activeListingAny,
              (vendorRecord as { jurisdictionType?: string } | undefined)?.jurisdictionType
            )
          : undefined;
      const pMeta = activeListingAny.preorderMeta || activeListingAny.preorderMetaJson || null;
      const eta = resolveEstimatedDeliveryDates({
        fulfillmentType: itemFulfillmentType,
        preorderMeta: pMeta,
      });

      groupMap.set(shipmentKey, {
        vendorId,
        vendorName: vendorRecord?.name || activeListing.sellerName,
        vendorState: vendorRecord?.state || activeListing.sellerState || 'Lagos State',
        vendorNumber: vendorRecord?.vendorNumber || `UR-VND-${vendorId.slice(-3).toUpperCase()}`,
        vendorRating: vendorRecord?.rating || activeListing.sellerRating || 4.8,
        vendorVerified: vendorRecord?.verificationBadge ?? activeListing.sellerVerified,
        shipmentKey,
        fulfillmentType: itemFulfillmentType,
        sourcingMode,
        estimatedDeliveryStart: eta.startIso,
        estimatedDeliveryEnd: eta.endIso,
        preorderSourcingStatus:
          itemFulfillmentType === 'preorder'
            ? pMeta?.sourcingStatus || 'not_yet_ordered'
            : undefined,
        pickupLocation: vendorRecord?.pickupLocation || vendorRecord?.location || 'Vendor Storefront Desk, Ikeja',
        pickupHours: vendorRecord?.pickupHours || 'Mon–Sat, 9:00 AM – 6:00 PM',
        pickupInstructions:
          vendorRecord?.pickupInstructions ||
          'Present your confidential Pickup Verification Code and valid government ID at the collection desk.',
        items: [],
        vendorSubtotal: 0,
        vendorEligibleSubtotal: 0,
        vendorEligibleSubtotalKobo: 0,
        vendorDeliveryFee: fixedPerVendorFee,
        actualVendorDeliveryFee: fixedPerVendorFee,
        vendorDeliverySubsidy: 0,
        customerFeeShare: 0,
        customerProcessingShareNaira: 0,
        vendorProcessingShareNaira: 0,
        urplugProcessingShareNaira: 0,
        vendorFeeRate: clampedVendorRate,
        vendor_platform_service_fee: 0,
        vendorFeeKobo: 0,
        vendorFeeCalculatedBeforeClampKobo: 0,
        vendorFeeClampApplied: 'none',
        vendorFeeMinNaira,
        vendorFeeCapNaira,
        netVendorPayout: 0,
        netVendorPayoutKobo: 0,
        estimatedDeliveryWindow:
          deliveryMethod === 'physical_pickup'
            ? itemFulfillmentType === 'preorder'
              ? `${eta.label} (in-store pickup once arrived)`
              : 'Ready once vendor confirms pickup slot'
            : itemFulfillmentType === 'preorder'
            ? eta.label
            : deliveryConfig?.estimatedDeliveryWindow || '1–3 business days after vendor dispatch',
      });
    }

    const group = groupMap.get(shipmentKey)!;
    group.items.push({
      cartItemId,
      listing: activeListing,
      selectedVariation: item.selectedVariation,
      selectedUnitId: item.selectedUnitId,
      quantity: qty,
      unitPrice: authoritativeUnitPrice,
      accessoriesTotal,
      lineSubtotal,
      selectedAccessories,
      starterPackId: matchedPack?.id || item.starterPackId,
      starterPackTitle: matchedPack?.title || item.starterPackTitle,
      starterPackItems: matchedPack
        ? matchedPack.items.map((pi) => ({
            listingId: pi.listingId,
            title: pi.titleSnapshot || pi.title || 'Component',
            quantity: pi.quantity ?? pi.quantityRequired ?? 1,
            quantityRequired: pi.quantityRequired ?? pi.quantity ?? 1,
            unitPrice: pi.unitPriceSnapshot ?? pi.unitPrice ?? 0,
            role: (pi.componentRole || pi.itemRole || 'accessory') as 'main_device' | 'accessory',
          }))
        : item.starterPackItems,
    });
    group.vendorSubtotal += lineSubtotal;
  }

  const vendorGroups = Array.from(groupMap.values())
    .sort((a, b) => {
      const fa = a.fulfillmentType === 'preorder' ? 1 : 0;
      const fb = b.fulfillmentType === 'preorder' ? 1 : 0;
      if (fa !== fb) return fa - fb;
      return a.vendorName.localeCompare(b.vendorName);
    })
    .map((g, idx) => ({ ...g, shipmentNumber: idx + 1 }));
  const hasReadyStockItems = vendorGroups.some((g) => g.fulfillmentType !== 'preorder');
  const hasPreorderItems = vendorGroups.some((g) => g.fulfillmentType === 'preorder');
  const isMixedCart = hasReadyStockItems && hasPreorderItems;
  let subtotal = 0;
  let actualDeliveryCostTotal = 0;
  let totalItemsCount = 0;

  for (const group of vendorGroups) {
    subtotal += group.vendorSubtotal;
    actualDeliveryCostTotal += group.actualVendorDeliveryFee;
    totalItemsCount += group.items.reduce((sum, i) => sum + i.quantity, 0);
  }

  const appliedVendorDiscount = Math.min(Math.max(0, Math.round(vendorDiscountNaira)), subtotal);
  const eligibleSubtotalNaira = Math.max(0, subtotal - appliedVendorDiscount);
  const appliedPlatformDiscount = Math.min(
    Math.max(0, Math.round(platformDiscountNaira) + Math.round(referralDiscount)),
    eligibleSubtotalNaira
  );

  // Resolve Pre-order vendor & customer fee schedule (hard-clamped at absolute max ₦3,000 for preorder vendors)
  const poVendorFeeRate = Math.max(0, preorderFeeConfig?.vendorFeeRate ?? PREORDER_VENDOR_FEE_RATE);
  const poVendorFeeCapNaira = Math.min(
    MAX_PREORDER_VENDOR_FEE_NAIRA,
    Math.max(0, Math.round(preorderFeeConfig?.vendorFeeMaxNaira ?? MAX_PREORDER_VENDOR_FEE_NAIRA))
  );
  const poVendorFeeMinNaira = Math.min(
    poVendorFeeCapNaira,
    Math.max(0, Math.round(preorderFeeConfig?.vendorFeeMinNaira ?? MIN_PREORDER_VENDOR_FEE_NAIRA))
  );
  const poFeeVersion = preorderFeeConfig?.version || PREORDER_FEE_CONFIG_VERSION;

  let allocatedVendorDiscount = 0;
  for (let i = 0; i < vendorGroups.length; i++) {
    const group = vendorGroups[i];
    const groupDiscount =
      i === vendorGroups.length - 1
        ? Math.max(0, appliedVendorDiscount - allocatedVendorDiscount)
        : subtotal > 0
        ? Math.round((group.vendorSubtotal / subtotal) * appliedVendorDiscount)
        : 0;
    allocatedVendorDiscount += groupDiscount;
    group.vendorEligibleSubtotal = Math.max(0, group.vendorSubtotal - groupDiscount);
    const vendorEligibleKobo = toKobo(group.vendorEligibleSubtotal);
    group.vendorEligibleSubtotalKobo = vendorEligibleKobo;

    // Select authoritative fee schedule strictly by actual product fulfilment model (never hybrid account label)
    const isPreorderGroup = group.fulfillmentType === 'preorder';
    const effectiveRate = isPreorderGroup ? poVendorFeeRate : group.vendorFeeRate;
    const effectiveMinNaira = isPreorderGroup ? poVendorFeeMinNaira : vendorFeeMinNaira;
    const effectiveCapNaira = isPreorderGroup ? poVendorFeeCapNaira : vendorFeeCapNaira;
    const maxAllowedRateForGroup = isPreorderGroup ? Math.max(0.05, poVendorFeeRate) : MAX_VENDOR_FEE_RATE;

    // Delivery fee & Bachs processing share excluded from platform fees; computed strictly in integer kobo
    const vFeeBreakdown = calculateServiceFeeKoboBreakdown({
      eligibleSubtotalKobo: vendorEligibleKobo,
      rate: effectiveRate,
      maxAllowedRate: maxAllowedRateForGroup,
      minFeeKobo: toKobo(effectiveMinNaira),
      maxFeeKobo: toKobo(effectiveCapNaira),
    });
    group.vendorFeeRate = effectiveRate;
    group.vendorFeeMinNaira = effectiveMinNaira;
    group.vendorFeeCapNaira = effectiveCapNaira;
    group.feeScheduleId = isPreorderGroup ? 'preorder-vendor-fee' : 'r4d-vendor-fee';
    group.feeScheduleVersion = isPreorderGroup ? poFeeVersion : (feeConfig?.version || FEE_CONFIG_VERSION);
    group.vendor_platform_service_fee = vFeeBreakdown.feeNaira;
    group.vendorFeeKobo = vFeeBreakdown.feeKobo;
    group.vendorFeeCalculatedBeforeClampKobo = vFeeBreakdown.calculatedBeforeClampKobo;
    group.vendorFeeClampApplied = vFeeBreakdown.clampApplied;
    group.netVendorPayoutKobo = Math.max(0, vendorEligibleKobo - vFeeBreakdown.feeKobo);
    group.netVendorPayout = fromKoboRound(group.netVendorPayoutKobo);
  }

  // Enforce strict ₦3,500 maximum checkout delivery fee across entire order; platform records any excess as subsidy
  const deliveryFeeTotal =
    deliveryMethod === 'physical_pickup'
      ? 0
      : Math.min(actualDeliveryCostTotal, deliveryCapLimit);
  const deliverySubsidyTotal = Math.max(0, actualDeliveryCostTotal - deliveryFeeTotal);
  const subsidyPayer: 'platform' | 'none' = deliverySubsidyTotal > 0 ? 'platform' : 'none';
  const deliveryCapApplied =
    deliveryMethod !== 'physical_pickup' && actualDeliveryCostTotal > deliveryCapLimit;

  // Allocate capped customer delivery charge proportionally across vendor groups
  if (deliveryMethod === 'physical_pickup' || actualDeliveryCostTotal === 0) {
    for (const group of vendorGroups) {
      group.vendorDeliveryFee = 0;
      group.vendorDeliverySubsidy = 0;
    }
  } else {
    let allocatedDelivery = 0;
    for (let i = 0; i < vendorGroups.length; i++) {
      const group = vendorGroups[i];
      if (i === vendorGroups.length - 1) {
        group.vendorDeliveryFee = Math.max(0, deliveryFeeTotal - allocatedDelivery);
      } else {
        const share = Math.round(
          (group.actualVendorDeliveryFee / actualDeliveryCostTotal) * deliveryFeeTotal
        );
        group.vendorDeliveryFee = share;
        allocatedDelivery += share;
      }
      group.vendorDeliverySubsidy = Math.max(
        0,
        group.actualVendorDeliveryFee - group.vendorDeliveryFee
      );
    }
  }

  // Buyer Service Fee calculated strictly in integer kobo by fulfilment model (delivery & processing excluded)
  const readyEligibleKobo = vendorGroups
    .filter((g) => g.fulfillmentType !== 'preorder')
    .reduce((sum, g) => sum + g.vendorEligibleSubtotalKobo, 0);
  const preorderEligibleKobo = vendorGroups
    .filter((g) => g.fulfillmentType === 'preorder')
    .reduce((sum, g) => sum + g.vendorEligibleSubtotalKobo, 0);
  const eligibleSubtotalKobo = toKobo(eligibleSubtotalNaira);

  const poCustomerFeeRate = Math.max(0, preorderFeeConfig?.customerFeeRate ?? PREORDER_CUSTOMER_FEE_RATE);
  const poCustomerFeeMaxNaira = Math.max(0, Math.round(preorderFeeConfig?.customerFeeMaxNaira ?? MAX_PREORDER_CUSTOMER_FEE_NAIRA));
  const poCustomerFeeMinNaira = Math.min(
    poCustomerFeeMaxNaira,
    Math.max(0, Math.round(preorderFeeConfig?.customerFeeMinNaira ?? MIN_PREORDER_CUSTOMER_FEE_NAIRA))
  );

  const readyCustomerFeeBreakdown =
    readyEligibleKobo > 0
      ? calculateCustomerServiceFeeKobo({
          eligibleSubtotalKobo: readyEligibleKobo,
          rate: customerFeeRate,
          minFeeKobo: toKobo(customerFeeMinNaira),
          maxFeeKobo: toKobo(customerFeeCapNaira),
        })
      : {
          feeKobo: 0,
          feeNaira: 0,
          calculatedBeforeClampKobo: 0,
          clampApplied: 'none' as FeeClampApplied,
        };

  const preorderCustomerFeeBreakdown =
    preorderEligibleKobo > 0
      ? calculateServiceFeeKoboBreakdown({
          eligibleSubtotalKobo: preorderEligibleKobo,
          rate: poCustomerFeeRate,
          maxAllowedRate: Math.max(0.05, poCustomerFeeRate),
          minFeeKobo: toKobo(poCustomerFeeMinNaira),
          maxFeeKobo: toKobo(poCustomerFeeMaxNaira),
        })
      : {
          feeKobo: 0,
          feeNaira: 0,
          calculatedBeforeClampKobo: 0,
          clampApplied: 'none' as FeeClampApplied,
        };

  const totalCustomerFeeKobo = readyCustomerFeeBreakdown.feeKobo + preorderCustomerFeeBreakdown.feeKobo;
  const customerFeeBreakdown = {
    feeKobo: totalCustomerFeeKobo,
    feeNaira: fromKoboRound(totalCustomerFeeKobo),
    calculatedBeforeClampKobo:
      readyCustomerFeeBreakdown.calculatedBeforeClampKobo +
      preorderCustomerFeeBreakdown.calculatedBeforeClampKobo,
    clampApplied:
      preorderEligibleKobo > 0 && readyEligibleKobo === 0
        ? preorderCustomerFeeBreakdown.clampApplied
        : readyCustomerFeeBreakdown.clampApplied,
  };
  const customer_platform_service_fee = customerFeeBreakdown.feeNaira;

  // Allocate customer fee share accurately per vendor group matching its fulfilment line schedule
  const readyGroups = vendorGroups.filter((g) => g.fulfillmentType !== 'preorder');
  const poGroups = vendorGroups.filter((g) => g.fulfillmentType === 'preorder');
  let allocatedReadyCustFee = 0;
  for (let i = 0; i < readyGroups.length; i++) {
    const g = readyGroups[i];
    if (i === readyGroups.length - 1) {
      g.customerFeeShare = Math.max(0, readyCustomerFeeBreakdown.feeNaira - allocatedReadyCustFee);
    } else if (readyEligibleKobo > 0) {
      const share = Math.round((g.vendorEligibleSubtotalKobo / readyEligibleKobo) * readyCustomerFeeBreakdown.feeNaira);
      g.customerFeeShare = share;
      allocatedReadyCustFee += share;
    }
  }
  let allocatedPoCustFee = 0;
  for (let i = 0; i < poGroups.length; i++) {
    const g = poGroups[i];
    if (i === poGroups.length - 1) {
      g.customerFeeShare = Math.max(0, preorderCustomerFeeBreakdown.feeNaira - allocatedPoCustFee);
    } else if (preorderEligibleKobo > 0) {
      const share = Math.round((g.vendorEligibleSubtotalKobo / preorderEligibleKobo) * preorderCustomerFeeBreakdown.feeNaira);
      g.customerFeeShare = share;
      allocatedPoCustFee += share;
    }
  }

  // Configurable 3-party Bachs processing fee allocation
  const splitStatus = isLiveProcessingSplitReady(feeConfig, isDemo);
  const activeSplit: ThreePartyProcessingSplit = splitStatus.split || {
    customerProcessingSharePct: 0,
    vendorProcessingSharePct: 0,
    urplugProcessingSharePct: 0,
  };
  const allocatedProcessing = allocateThreePartyBachsFee(
    estimatedBachsProcessingFeeNaira,
    activeSplit
  );

  let remCustProc = allocatedProcessing.customerShareNaira;
  let remVendProc = allocatedProcessing.vendorShareNaira;
  let remUrpProc = allocatedProcessing.urplugShareNaira;
  for (let i = 0; i < vendorGroups.length; i++) {
    const group = vendorGroups[i];
    const isLast = i === vendorGroups.length - 1;
    const ratio = eligibleSubtotalNaira > 0 ? group.vendorEligibleSubtotal / eligibleSubtotalNaira : 0;
    const cShare = isLast ? remCustProc : Math.round(allocatedProcessing.customerShareNaira * ratio);
    const vShare = isLast ? remVendProc : Math.round(allocatedProcessing.vendorShareNaira * ratio);
    const uShare = isLast ? remUrpProc : Math.round(allocatedProcessing.urplugShareNaira * ratio);
    group.customerProcessingShareNaira = Math.max(0, cShare);
    group.vendorProcessingShareNaira = Math.max(0, vShare);
    group.urplugProcessingShareNaira = Math.max(0, uShare);
    remCustProc = Math.max(0, remCustProc - group.customerProcessingShareNaira);
    remVendProc = Math.max(0, remVendProc - group.vendorProcessingShareNaira);
    remUrpProc = Math.max(0, remUrpProc - group.urplugProcessingShareNaira);
  }

  const totalAmount = Math.max(
    0,
    eligibleSubtotalNaira +
      customer_platform_service_fee +
      deliveryFeeTotal +
      allocatedProcessing.customerShareNaira -
      appliedPlatformDiscount
  );

  return {
    vendorGroups,
    vendorCount: vendorGroups.length,
    totalItemsCount,
    subtotal,
    eligibleSubtotalNaira,
    eligibleSubtotalKobo,
    vendorDiscountNaira: appliedVendorDiscount,
    platformDiscountNaira: appliedPlatformDiscount,
    customerFeeRate,
    customer_platform_service_fee,
    customerFeeKobo: customerFeeBreakdown.feeKobo,
    customerFeeCalculatedBeforeClampKobo: customerFeeBreakdown.calculatedBeforeClampKobo,
    customerFeeClampApplied: customerFeeBreakdown.clampApplied,
    customerFeeMinNaira,
    customerFeeCapNaira,
    customerProcessingSharePct: activeSplit.customerProcessingSharePct,
    vendorProcessingSharePct: activeSplit.vendorProcessingSharePct,
    urplugProcessingSharePct: activeSplit.urplugProcessingSharePct,
    customerProcessingShareNaira: allocatedProcessing.customerShareNaira,
    vendorProcessingShareNaira: allocatedProcessing.vendorShareNaira,
    urplugProcessingShareNaira: allocatedProcessing.urplugShareNaira,
    processingSplitReady: splitStatus.ready,
    processingSplitBlockReason: splitStatus.reason,
    feeConfigVersion: feeConfig?.version || FEE_CONFIG_VERSION,
    deliveryFeeTotal,
    actualDeliveryCostTotal,
    deliverySubsidyTotal,
    subsidyPayer,
    deliveryCapApplied,
    deliveryCapLimit,
    deliveryProvider: deliveryMethod === 'physical_pickup' ? 'in_store_pickup' : 'vendor_managed',
    fixedDeliveryFeePerVendor: fixedPerVendorFee,
    referralDiscount: appliedPlatformDiscount,
    totalAmount,
    unavailableItemIds,
    priceChangedItems,
    hasBlockingIssues: unavailableItemIds.length > 0 || priceChangedItems.length > 0,
    isMixedCart,
    hasReadyStockItems,
    hasPreorderItems,
  };
}

export function calculateRefundFeeAdjustment(params: {
  originalEligibleSubtotal: number;
  refundProductAmount: number;
  customerFeeAmount: number;
  vendorFeeAmount: number;
}) {
  const { originalEligibleSubtotal, refundProductAmount, customerFeeAmount, vendorFeeAmount } = params;
  if (originalEligibleSubtotal <= 0 || refundProductAmount <= 0) {
    return { ratio: 0, customerFeeRefund: 0, vendorFeeCredit: 0 };
  }
  const ratio = Math.min(1, refundProductAmount / originalEligibleSubtotal);
  return {
    ratio,
    customerFeeRefund: Math.round(customerFeeAmount * ratio),
    vendorFeeCredit: Math.round(vendorFeeAmount * ratio),
  };
}

export const ORDER_STAGES_8 = [
  'Payment confirmed',
  'Order received by vendor',
  'Vendor preparing order',
  'Dispatch arranged',
  'Dispatched',
  'Delivered',
  'Inspection period active',
  'Order completed',
] as const;

export function getOrderStageIndex(order: Order): number {
  const status = order.fulfillmentStatus;
  if (status === 'Completed') return 7;
  if (
    status === 'Delivered_In_Inspection' ||
    status === 'Buyer inspection' ||
    status === 'Disputed' ||
    status === 'Dispute_Opened'
  ) {
    return 6;
  }
  if (status === 'Delivered') return 5;
  if (status === 'In transit' || status === 'Ready for Pickup') return 4;
  if (status === 'Awaiting courier collection' || order.dispatchDetails?.dispatchStatus === 'dispatch_arranged') {
    return 3;
  }
  if (status === 'Seller preparing device') return 2;
  if (status === 'Vendor Accepted Order') return 1;
  return 0;
}

/**
 * Formats a number to Nigerian Naira string (e.g. ₦420,000)
 */
export function formatNaira(amount: number | null | undefined): string {
  const safeAmount = typeof amount === 'number' && Number.isFinite(amount) ? amount : Number(amount ?? 0);
  return `₦${(Number.isFinite(safeAmount) ? safeAmount : 0).toLocaleString('en-NG')}`;
}

/**
 * Formats remaining inspection seconds as readable countdown text
 */
export function formatCountdown(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0h 00m';
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

/**
 * Scans chat text (and optional attachment metadata/OCR hint) for off-platform diversion,
 * returning 3-tier risk level, exact triggers, and whether direct high-risk diversion should be blocked.
 */
export type ModerationRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface SafetyScanResult {
  isSafe: boolean;
  warnings: string[];
  warningMessage?: string;
  riskLevel: ModerationRiskLevel;
  triggers: string[];
  shouldBlock: boolean;
}

export function scanMessageForDisallowedContent(
  text: string,
  attachmentMeta?: { fileName?: string; ocrHint?: string }
): SafetyScanResult {
  const warnings: string[] = [];
  const triggers: string[] = [];
  let riskScore = 0;

  const combined = [text, attachmentMeta?.fileName || '', attachmentMeta?.ocrHint || '']
    .filter(Boolean)
    .join(' ');
  const compactDigits = combined.replace(/[\s\-().]/g, '');

  // 1. Nigerian & international phone numbers (compact or obfuscated digits)
  const phonePattern = /(?:\+?234|0)[789][01]\d{8}|\b\d{3}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/;
  if (phonePattern.test(compactDigits)) {
    warnings.push('Phone numbers detected. For your safety, keep all communications on UrPlug.');
    triggers.push('phone_number');
    riskScore += 2;
  }

  // 2. Messaging app solicitation (WhatsApp, Telegram, etc.)
  const whatsappPattern = /\b(whatsapp|what's\s?app|whatapp|watsapp|wa\.me|dm\s*me\s*on|chat\s*me\s*on|reach\s*me\s*on|call\s*me\s*on)\b/i;
  if (whatsappPattern.test(combined)) {
    warnings.push('External messaging requests (e.g. WhatsApp) remove your UrPlug payment protection.');
    triggers.push('whatsapp_or_external_chat');
    riskScore += 3;
  }

  const telegramOrSocialDmPattern =
    /\b(telegram|t\.me\/|instagram\.com|ig\s*:|tiktok\.com|facebook\.com|snapchat|dm\s*@|handle\s*:)\b/i;
  if (telegramOrSocialDmPattern.test(combined)) {
    warnings.push('External social or Telegram contact handles remove your UrPlug buyer protection.');
    triggers.push('social_or_telegram_handle');
    riskScore += 2;
  }

  // Standalone @handle (exclude common email domain syntax handled separately)
  if (/(?:^|\s)@[a-zA-Z0-9_.]{3,25}\b/.test(text)) {
    if (!triggers.includes('social_or_telegram_handle')) {
      warnings.push('Social media @handles detected. Keep all negotiations inside UrPlug.');
      triggers.push('social_handle');
      riskScore += 1;
    }
  }

  // 3. Email addresses
  const emailPattern = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
  if (emailPattern.test(combined)) {
    warnings.push('Email addresses detected. Direct off-platform transactions are not covered by buyer protection.');
    triggers.push('email_address');
    riskScore += 2;
  }

  // 4. External URLs / payment links
  const externalLinkPattern = /(https?:\/\/[^\s]+|\b(?:paystack\.com|flutterwave\.com|bit\.ly|tinyurl\.com|selar\.co)\/[^\s]*)/i;
  if (externalLinkPattern.test(combined)) {
    warnings.push('External links or third-party payment links are not allowed in order chat.');
    triggers.push('external_payment_or_url');
    riskScore += 3;
  }

  // 5. Direct bank transfer / NUBAN account solicitation
  const bankKeywordPattern =
    /\b(bank\s*transfer|account\s*number|acct\s*no|send\s*to\s*my\s*account|pay\s*directly|pay\s*into|transfer\s*directly|send\s*outside|zenith|gtb|gtbank|access\s*bank|uba|kuda|opay|palmpay|moniepoint|first\s*bank)\b/i;
  const hasTenDigitAccount = /\b\d{10}\b/.test(compactDigits);
  const hasDirectPaymentPhrase = /\b(send\s*to|transfer|pay\s*directly|pay\s*into|outside\s*(?:usedright|urplug)|avoid\s*fee)\b/i.test(
    combined
  );

  if (bankKeywordPattern.test(combined) && (/\b\d{8,11}\b/.test(compactDigits) || hasDirectPaymentPhrase)) {
    warnings.push('Direct bank transfer details detected. Never send money outside UrPlug checkout.');
    triggers.push('bank_transfer_diversion');
    riskScore += 4;
  } else if (hasTenDigitAccount && /(acct|account|bank|naira|transfer|send)/i.test(combined)) {
    warnings.push('Direct bank account number detected. Complete all payments strictly through UrPlug checkout.');
    triggers.push('bank_account_number');
    riskScore += 3;
  }

  // 6. Suspicious image filename/OCR indicator
  if (attachmentMeta?.fileName && /(whatsapp|acct|account|bank_slip|opay|palmpay|transfer_details)/i.test(attachmentMeta.fileName)) {
    triggers.push('suspicious_attachment_name');
    riskScore += 1;
  }

  let riskLevel: ModerationRiskLevel = 'LOW';
  if (riskScore >= 4 || triggers.includes('bank_transfer_diversion') || triggers.includes('external_payment_or_url')) {
    riskLevel = 'HIGH';
  } else if (riskScore >= 2) {
    riskLevel = 'MEDIUM';
  }

  const shouldBlock = riskLevel === 'HIGH';

  return {
    isSafe: warnings.length === 0,
    warnings,
    warningMessage: warnings.length > 0 ? warnings[0] : undefined,
    riskLevel,
    triggers,
    shouldBlock,
  };
}

export type CatalogSortOption =
  | 'recommended'
  | 'price_asc'
  | 'price_desc'
  | 'top_rated'
  | 'newest'
  | 'deals_first';

export type CatalogPriceBucket = 'all' | 'under_300k' | '300k_600k' | '600k_1m' | 'above_1m';

export interface CatalogToolbarFilters {
  sortBy: CatalogSortOption;
  priceBucket: CatalogPriceBucket;
  brand: string;
  color: string;
  storage: string;
  grade: CosmeticGrade | 'all';
  locationState: string;
  functionalStatus?: FunctionalTestStatus | 'all';
  simFilter?: 'all' | 'unlocked' | 'locked' | 'wifi_only';
  batteryFilter?: 'all' | 'original' | 'replaced';
  screenFilter?: 'all' | 'original' | 'replaced';
  originReviewedOnly?: boolean;
  bodyReplacedOnly?: boolean;
  customisedOnly?: boolean;
  availability?: 'all' | 'ready_stock' | 'preorder';
  specialDiscovery?: SpecialDiscoveryFilter | null;
}

export const DEFAULT_CATALOG_TOOLBAR_FILTERS: CatalogToolbarFilters = {
  sortBy: 'recommended',
  priceBucket: 'all',
  brand: 'all',
  color: 'all',
  storage: 'all',
  grade: 'all',
  locationState: 'all',
  functionalStatus: 'all',
  simFilter: 'all',
  batteryFilter: 'all',
  screenFilter: 'all',
  originReviewedOnly: false,
  bodyReplacedOnly: false,
  customisedOnly: false,
  availability: 'all',
  specialDiscovery: null,
};

export function hasActiveCatalogFilters(filters: CatalogToolbarFilters): boolean {
  return (
    filters.sortBy !== 'recommended' ||
    filters.priceBucket !== 'all' ||
    filters.brand !== 'all' ||
    filters.color !== 'all' ||
    filters.storage !== 'all' ||
    filters.grade !== 'all' ||
    filters.locationState !== 'all' ||
    (Boolean(filters.functionalStatus) && filters.functionalStatus !== 'all') ||
    (Boolean(filters.simFilter) && filters.simFilter !== 'all') ||
    (Boolean(filters.batteryFilter) && filters.batteryFilter !== 'all') ||
    (Boolean(filters.screenFilter) && filters.screenFilter !== 'all') ||
    Boolean(filters.originReviewedOnly) ||
    Boolean(filters.bodyReplacedOnly) ||
    Boolean(filters.customisedOnly) ||
    (Boolean(filters.availability) && filters.availability !== 'all') ||
    Boolean(filters.specialDiscovery)
  );
}

export function getPriceRangeForBucket(bucket: CatalogPriceBucket): [number, number] | undefined {
  switch (bucket) {
    case 'under_300k':
      return [0, 299999];
    case '300k_600k':
      return [300000, 600000];
    case '600k_1m':
      return [600001, 1000000];
    case 'above_1m':
      return [1000001, Number.MAX_SAFE_INTEGER];
    default:
      return undefined;
  }
}

export interface DealCampaignMatcher {
  status: string;
  vendorId?: string | null;
  campaignType?: string;
  discountType?: string;
  discountValue?: number;
  eligibleListingIds?: string[];
  eligibleCategories?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
}

export function doesCampaignMatchListing(
  campaign: DealCampaignMatcher,
  listing: DeviceListing
): boolean {
  if (campaign.status !== 'active') return false;
  const now = Date.now();
  if (campaign.startsAt) {
    const startMs = Date.parse(campaign.startsAt);
    if (Number.isFinite(startMs) && startMs > now) return false;
  }
  if (campaign.endsAt) {
    const endMs = Date.parse(campaign.endsAt);
    if (Number.isFinite(endMs) && endMs < now) return false;
  }
  if (campaign.vendorId && campaign.vendorId !== listing.sellerId) return false;
  const ids = campaign.eligibleListingIds || [];
  const cats = campaign.eligibleCategories || [];
  if (ids.length > 0) {
    return ids.includes(listing.id);
  }
  if (cats.length > 0) {
    return cats.includes(listing.category);
  }
  // Vendor-wide or platform-wide active promo/discount campaigns with no explicit narrowing apply to eligible items
  return Boolean(
    campaign.vendorId === listing.sellerId ||
      campaign.campaignType === 'black_friday' ||
      campaign.campaignType === 'flash_sale' ||
      campaign.campaignType === 'starter_pack' ||
      campaign.campaignType === 'promo_discount' ||
      campaign.campaignType === 'holiday' ||
      (typeof campaign.discountValue === 'number' && campaign.discountValue > 0)
  );
}

export function isDealListing(
  item: DeviceListing,
  activeCampaigns?: DealCampaignMatcher[]
): boolean {
  if (
    item.promoBadge ||
    (item.originalPrice && item.originalPrice > item.price) ||
    item.freeGift
  ) {
    return true;
  }
  if (activeCampaigns && activeCampaigns.length > 0) {
    return activeCampaigns.some((c) => doesCampaignMatchListing(c, item));
  }
  return false;
}

export function isStarterPackListing(item: DeviceListing): boolean {
  const badge = (item.promoBadge || '').toUpperCase();
  const titleLower = (item.title || '').toLowerCase();
  return Boolean(
    item.isComboBundle ||
      badge.includes('STARTER PACK') ||
      badge.includes('COMBO') ||
      badge.includes('GIFT PACK') ||
      (item.bundleItems && item.bundleItems.length >= 2) ||
      titleLower.includes('starter pack')
  );
}

/**
 * Filter and sort listings across all active categories while respecting platform Brand-New toggle.
 */
export function filterListings(
  listings: DeviceListing[],
  filters: ListingFilters,
  platformConfig?: PlatformConfig,
  vendors?: VendorStorefront[],
  activeCampaigns?: DealCampaignMatcher[]
): DeviceListing[] {
  const enabledCategoryIds = platformConfig
    ? new Set(platformConfig.categories.filter((c) => c.enabled).map((c) => c.id))
    : null;

  return listings
    .filter((item) => {
      if (item.status !== 'Active') {
        return false;
      }

      const isAccessoryCategory =
        item.category === 'accessories' || item.category === 'computer_accessories';
      if (
        platformConfig &&
        !platformConfig.brandNewEnabled &&
        item.condition === 'Brand-New' &&
        !isAccessoryCategory
      ) {
        return false;
      }

      if (enabledCategoryIds && !enabledCategoryIds.has(item.category)) {
        return false;
      }

      if (filters.condition && filters.condition !== 'all') {
        if (item.condition !== filters.condition) return false;
      }

      if (filters.availability && filters.availability !== 'all') {
        const itemAvail = item.availabilityType || 'ready_stock';
        if (itemAvail !== filters.availability) return false;
      }

      if (filters.category && filters.category !== 'all') {
        if (filters.category === 'accessories') {
          if (item.category !== 'accessories' && item.category !== 'computer_accessories') {
            return false;
          }
        } else if (item.category !== filters.category) {
          return false;
        }
      }

      if (filters.subcategory && filters.subcategory !== 'all') {
        const sub = inferListingSubcategory(item);
        if (sub.toLowerCase() !== filters.subcategory.toLowerCase()) return false;
      }

      if (filters.customisedOnly) {
        if (!isCustomisedListing(item)) return false;
      }

      if (filters.bodyReplacedOnly) {
        if (!isBodyReplacedListing(item)) return false;
      }

      if (filters.deviceGroup && filters.deviceGroup !== 'all') {
        if (filters.deviceGroup === 'phones' && item.category !== 'phones') return false;
        if (filters.deviceGroup === 'gadgets' && !isGadgetCategory(item.category)) return false;
      }

      if (filters.specialDiscovery) {
        if (filters.specialDiscovery === 'customised_phones') {
          if (!isCustomisedListing(item) || item.category !== 'phones') return false;
        } else if (filters.specialDiscovery === 'replaced_body_phones') {
          if (!isBodyReplacedListing(item) || item.category !== 'phones') return false;
        }
      }

      if (filters.customisationStyle && filters.customisationStyle !== 'all') {
        const needle = filters.customisationStyle.toLowerCase();
        const customHay = `${item.customisationSpec?.requestedFinish || ''} ${item.customisationSpec?.conversionStyle || ''} ${item.title}`.toLowerCase();
        if (!customHay.includes(needle)) return false;
      }

      if (filters.dealsOnly && !isDealListing(item, activeCampaigns)) {
        return false;
      }

      if (filters.starterPacksOnly && !isStarterPackListing(item)) {
        return false;
      }

      if (filters.searchQuery && filters.searchQuery.trim() !== '') {
        const q = filters.searchQuery.toLowerCase();
        const match =
          item.title.toLowerCase().includes(q) ||
          item.brand.toLowerCase().includes(q) ||
          item.model.toLowerCase().includes(q) ||
          item.color.toLowerCase().includes(q) ||
          (item.colorSwatches &&
            item.colorSwatches.some((sw) => sw.name.toLowerCase().includes(q))) ||
          (item.customisationSpec?.originalModel?.toLowerCase().includes(q) ?? false) ||
          (item.customisationSpec?.requestedFinish?.toLowerCase().includes(q) ?? false) ||
          (item.replacedBodySpec?.disclosureSummary?.toLowerCase().includes(q) ?? false) ||
          (item.promoBadge ? item.promoBadge.toLowerCase().includes(q) : false) ||
          (item.storage ? item.storage.toLowerCase().includes(q) : false) ||
          item.sellerName.toLowerCase().includes(q) ||
          (item.disclosedFaults && item.disclosedFaults.some((f) => f.toLowerCase().includes(q)));
        if (!match) return false;
      }

      if (filters.brands && filters.brands.length > 0) {
        const normalizedBrands = filters.brands.map((b) => b.toLowerCase());
        if (normalizedBrands.includes('android')) {
          const isApple = item.brand.toLowerCase() === 'apple';
          const isAndroid =
            !isApple &&
            (item.category === 'phones' ||
              Boolean(item.operatingSystem?.toLowerCase().includes('android')));
          if (!isAndroid) return false;
        } else if (!normalizedBrands.includes(item.brand.toLowerCase())) {
          return false;
        }
      }

      if (filters.colors && filters.colors.length > 0) {
        const hasMatchingColor = filters.colors.some((c) => {
          const needle = c.toLowerCase();
          if (item.color.toLowerCase().includes(needle)) return true;
          if (item.title.toLowerCase().includes(needle)) return true;
          if (item.colorSwatches?.some((sw) => sw.name.toLowerCase().includes(needle))) return true;
          if (item.variations?.some((v) => v.isAvailable !== false && v.stockQuantity > 0 && v.color.toLowerCase().includes(needle))) return true;
          return false;
        });
        if (!hasMatchingColor) return false;
      }

      const effectivePrice = getListingStartingPrice(item).price;
      if (filters.priceRange) {
        const [min, max] = filters.priceRange;
        const variationMatchesRange = item.variations?.some(
          (v) => v.isAvailable !== false && v.stockQuantity > 0 && v.price >= min && v.price <= max
        );
        if (!variationMatchesRange && (effectivePrice < min || effectivePrice > max)) return false;
      }

      if (filters.cosmeticGrades && filters.cosmeticGrades.length > 0) {
        const normalizedAllowed = filters.cosmeticGrades.map((g) => normalizeCosmeticGradeKey(g));
        const itemGrade = normalizeCosmeticGradeKey(item.cosmeticGrade);
        const varGradeMatch = item.variations?.some(
          (v) =>
            v.isAvailable !== false &&
            v.stockQuantity > 0 &&
            normalizedAllowed.includes(normalizeCosmeticGradeKey(v.grade || v.cosmeticGrade || item.cosmeticGrade))
        );
        if (!normalizedAllowed.includes(itemGrade) && !varGradeMatch) return false;
      }

      if (filters.minBatteryHealth !== undefined && filters.minBatteryHealth > 0) {
        if (item.category === 'phones') {
          const health = item.batteryHealth || 0;
          if (health < filters.minBatteryHealth) return false;
        }
      }

      if (filters.storage && filters.storage.length > 0) {
        const hasStorage = filters.storage.some((s) => {
          const needle = s.toLowerCase();
          return (
            (item.storage || item.storageCapacity || '').toLowerCase().includes(needle) ||
            item.title.toLowerCase().includes(needle) ||
            Boolean(item.variations?.some((v) => v.isAvailable !== false && v.stockQuantity > 0 && (v.storage || '').toLowerCase().includes(needle)))
          );
        });
        if (!hasStorage) return false;
      }

      if (filters.ram && filters.ram.length > 0) {
        if (!item.ram) return false;
        const hasRam = filters.ram.some((r) => item.ram?.toLowerCase().includes(r.toLowerCase()));
        if (!hasRam) return false;
      }

      if (filters.batteryAssessmentType && filters.batteryAssessmentType.length > 0) {
        if (
          !item.batteryAssessmentType ||
          !filters.batteryAssessmentType.includes(item.batteryAssessmentType)
        ) {
          return false;
        }
      }

      if (filters.hasFreeGiftOnly) {
        if (!item.freeGift) return false;
      }

      if (filters.hasDisclosedFaultsOnly) {
        if (
          (!item.disclosedFaultsList || item.disclosedFaultsList.length === 0) &&
          (!item.disclosedFaults || item.disclosedFaults.length === 0)
        ) {
          return false;
        }
      }

      if (filters.vendorId) {
        if (item.sellerId !== filters.vendorId) return false;
      }

      if (filters.faceIdOnly) {
        if (item.category === 'phones' && item.faceIdStatus !== 'Working') return false;
      }

      if (filters.functionalStatus && filters.functionalStatus !== 'all') {
        const effectiveStatus = getEffectiveFunctionalStatus({ listing: item });
        if (effectiveStatus !== filters.functionalStatus) return false;
      }

      if (filters.simFilter && filters.simFilter !== 'all') {
        const sim = getSimRestrictionDetails(item);
        if (filters.simFilter === 'unlocked' && sim.type !== 'unlocked') return false;
        if (filters.simFilter === 'locked' && sim.type !== 'carrier_locked') return false;
        if (filters.simFilter === 'wifi_only' && sim.type !== 'wifi_only') return false;
      }

      if (filters.batteryFilter && filters.batteryFilter !== 'all') {
        const replaced = hasReplacedBattery(item);
        if (filters.batteryFilter === 'replaced' && !replaced) return false;
        if (filters.batteryFilter === 'original' && replaced) return false;
      }

      if (filters.screenFilter && filters.screenFilter !== 'all') {
        const replaced = hasReplacedScreen(item);
        if (filters.screenFilter === 'replaced' && !replaced) return false;
        if (filters.screenFilter === 'original' && replaced) return false;
      }

      if (filters.originReviewedOnly) {
        const originReviewed =
          item.originEvidenceReviewed !== undefined
            ? item.originEvidenceReviewed
            : item.foreignUsedStatus === 'Verified Foreign-Used';
        if (!originReviewed) return false;
      }

      if (filters.locationState && filters.locationState !== 'all') {
        const targetState = normalizeNigerianState(filters.locationState);
        const listingState = normalizeNigerianState(getListingVendorState(item, vendors));
        if (listingState !== targetState) return false;
      }

      return true;
    })
    .sort((a, b) => {
      const startA = getListingStartingPrice(a).price;
      const startB = getListingStartingPrice(b).price;
      switch (filters.sortBy) {
        case 'price_asc':
          return startA - startB;
        case 'price_desc':
          return startB - startA;
        case 'top_rated': {
          const ratingA = a.modelRating ?? a.sellerRating ?? 0;
          const ratingB = b.modelRating ?? b.sellerRating ?? 0;
          return ratingB - ratingA || (b.views || 0) - (a.views || 0);
        }
        case 'deals_first': {
          const promoRank = (item: DeviceListing) => {
            if (item.promoBadge === 'DEAL OF THE WEEK') return 3;
            if (item.promoBadge) return 2;
            if (item.originalPrice && item.originalPrice > item.price) return 1;
            return 0;
          };
          const diff = promoRank(b) - promoRank(a);
          if (diff !== 0) return diff;
          const discA = a.originalPrice ? (a.originalPrice - startA) / a.originalPrice : 0;
          const discB = b.originalPrice ? (b.originalPrice - startB) / b.originalPrice : 0;
          return discB - discA;
        }
        case 'newest':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'condition': {
          const gradeRank: Record<CosmeticGrade, number> = {
            'Grade A': 4,
            'Grade B': 3,
            'Grade C': 2,
            'Grade D': 1,
          };
          return gradeRank[b.cosmeticGrade] - gradeRank[a.cosmeticGrade];
        }
        case 'recommended':
        default:
          if (filters.vendorId) {
            const orderA = a.displayOrder ?? 9999;
            const orderB = b.displayOrder ?? 9999;
            if (orderA !== orderB) return orderA - orderB;
          }
          return (
            (b.sellerRating ?? 0) * 100 - (a.sellerRating ?? 0) * 100 ||
            (b.views || 0) - (a.views || 0)
          );
      }
    });
}

export function searchListingsWithQuickChip(
  listings: DeviceListing[],
  query: string,
  platformConfig?: PlatformConfig,
  vendors?: VendorStorefront[],
  locationState?: string
): DeviceListing[] {
  const trimmed = query.trim();
  const isDealsQuery = trimmed.toLowerCase() === 'deals';
  return filterListings(
    listings,
    {
      searchQuery: isDealsQuery ? '' : trimmed,
      dealsOnly: isDealsQuery,
      sortBy: isDealsQuery ? 'deals_first' : 'recommended',
      locationState: locationState && locationState !== 'all' ? locationState : undefined,
    },
    platformConfig,
    vendors
  );
}

export function applyCatalogToolbarFilters(
  listings: DeviceListing[],
  toolbar: CatalogToolbarFilters,
  platformConfig?: PlatformConfig,
  extra?: Partial<ListingFilters>,
  vendors?: VendorStorefront[],
  activeCampaigns?: DealCampaignMatcher[]
): DeviceListing[] {
  return filterListings(
    listings,
    {
      ...extra,
      sortBy: toolbar.sortBy,
      priceRange: getPriceRangeForBucket(toolbar.priceBucket),
      brands: toolbar.brand !== 'all' ? [toolbar.brand] : extra?.brands,
      colors: toolbar.color !== 'all' ? [toolbar.color] : extra?.colors,
      storage: toolbar.storage !== 'all' ? [toolbar.storage] : extra?.storage,
      cosmeticGrades: toolbar.grade !== 'all' ? [toolbar.grade] : extra?.cosmeticGrades,
      functionalStatus:
        toolbar.functionalStatus && toolbar.functionalStatus !== 'all'
          ? toolbar.functionalStatus
          : extra?.functionalStatus,
      simFilter:
        toolbar.simFilter && toolbar.simFilter !== 'all'
          ? toolbar.simFilter
          : extra?.simFilter,
      batteryFilter:
        toolbar.batteryFilter && toolbar.batteryFilter !== 'all'
          ? toolbar.batteryFilter
          : extra?.batteryFilter,
      screenFilter:
        toolbar.screenFilter && toolbar.screenFilter !== 'all'
          ? toolbar.screenFilter
          : extra?.screenFilter,
      originReviewedOnly: toolbar.originReviewedOnly || extra?.originReviewedOnly,
      bodyReplacedOnly: toolbar.bodyReplacedOnly || extra?.bodyReplacedOnly,
      customisedOnly: toolbar.customisedOnly || extra?.customisedOnly,
      availability:
        toolbar.availability && toolbar.availability !== 'all'
          ? toolbar.availability
          : extra?.availability,
      specialDiscovery: toolbar.specialDiscovery || extra?.specialDiscovery,
      locationState:
        toolbar.locationState && toolbar.locationState !== 'all'
          ? toolbar.locationState
          : extra?.locationState,
    },
    platformConfig,
    vendors,
    activeCampaigns
  );
}

const DEFAULT_ALLOWED_CATEGORIES = [
  'phones',
  'laptops',
  'tablets',
  'smartwatches',
  'audio',
  'gaming',
  'cameras',
  'computer_accessories',
  'accessories',
];

/**
 * Validates whether a seller has all mandatory disclosures to submit a device listing.
 * Blocks Brand-New listings when platformConfig.brandNewEnabled is false.
 */
export function validateDeviceListing(
  listing: Partial<DeviceListing>,
  platformConfig?: PlatformConfig
): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const allowedCategories = platformConfig
    ? platformConfig.categories.filter((c) => c.enabled).map((c) => c.id)
    : DEFAULT_ALLOWED_CATEGORIES;

  if (!listing.title || listing.title.trim().length < 3) {
    errors.push('Device title is required.');
  }
  if (!listing.brand) {
    errors.push('Brand must be selected.');
  }
  if (!listing.model) {
    errors.push('Model must be specified.');
  }
  if (!listing.category || !allowedCategories.includes(listing.category)) {
    errors.push('Please select a valid active product category.');
  }
  if (!listing.condition || !['Foreign-Used', 'Brand-New'].includes(listing.condition)) {
    errors.push('Condition must be explicitly declared as Foreign-Used or Brand-New.');
  }
  if (platformConfig && !platformConfig.brandNewEnabled && listing.condition === 'Brand-New') {
    errors.push('Brand-new devices are currently disabled on UrPlug. Only Foreign-Used products are permitted.');
  }
  if (!listing.price || listing.price <= 0) {
    errors.push('Valid price in Nigerian Naira is required.');
  }
  if (!listing.cosmeticGrade) {
    errors.push('Cosmetic Grade (Excellent / Grade A, Very Good / Grade B, or Good / Grade C) must be selected.');
  }
  if (!listing.batchReference || listing.batchReference.trim() === '') {
    errors.push('Device must be linked to an approved Foreign-Use batch manifest or airway bill.');
  }
  if (!listing.imeiOrSerial || listing.imeiOrSerial.trim() === '') {
    errors.push('IMEI (for phones) or Serial Number is required for verification.');
  }

  const combinedClaimsText = [
    listing.title || '',
    listing.cosmeticDescription || '',
    listing.structuredDescription?.overview || '',
    listing.structuredDescription?.productCondition || '',
  ].join(' ');
  if (combinedClaimsText.trim() && listing.category) {
    const claimCheck = validateVendorConditionClaims({
      listing: listing as DeviceListing,
      descriptionText: combinedClaimsText,
    });
    if (!claimCheck.valid) {
      errors.push(...claimCheck.errors);
    }
  }

  if (listing.isBodyReplaced || listing.replacedBodySpec?.hasReplacedBody) {
    if (!listing.replacedBodySpec?.replacedComponents?.length) {
      errors.push('Select at least one replaced body component (Front Frame, Rear Housing, Back Cover, or Full Body).');
    }
    if (!listing.replacedBodySpec?.partOrigin) {
      errors.push('Specify the replaced-body part origin (Original, Aftermarket, or Unknown).');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export const LAGOS_STANDARD_DELIVERY_FEE = 3000;

export function generateOrderId(): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `UR-ORD-2026-${rand}`;
}

export function generateSubOrderId(index: number = 1): string {
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `UR-SUB-2026-${rand}-${index}`;
}

export function generateTransactionId(): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `UR-TXN-2026-${rand}`;
}

export function generatePickupOtp(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `UR-PICK-${rand}`;
}

export function generateDeliveryVerificationCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function generateVendorNumber(seq: number): string {
  const safeSeq = Math.max(1, Math.floor(seq));
  return `U-${String(safeSeq).padStart(4, '0')}`;
}

export function normalizeSocialUrl(
  platform:
    | 'Instagram'
    | 'Facebook'
    | 'TikTok'
    | 'X'
    | 'X (Twitter)'
    | 'Website'
    | 'LinkedIn'
    | 'YouTube',
  rawInput: string
): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanHandle = trimmed.replace(/^@+/, '').replace(/\/+$/, '');
  switch (platform) {
    case 'Instagram':
      return `https://instagram.com/${cleanHandle}`;
    case 'TikTok':
      return `https://tiktok.com/@${cleanHandle}`;
    case 'Facebook':
      return `https://facebook.com/${cleanHandle}`;
    case 'X':
    case 'X (Twitter)':
      return `https://x.com/${cleanHandle}`;
    case 'LinkedIn':
      return `https://linkedin.com/company/${cleanHandle}`;
    case 'YouTube':
      return `https://youtube.com/@${cleanHandle}`;
    default:
      return `https://${cleanHandle}`;
  }
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export interface VendorSearchResultItem {
  vendor: VendorStorefront;
  matchType: 'id' | 'exact' | 'prefix' | 'partial' | 'fuzzy' | 'browse';
  activeListingsCount: number;
  previewListings: DeviceListing[];
}

export function searchVendorsAndStores(
  vendors: VendorStorefront[],
  listings: DeviceListing[],
  query: string,
  options?: {
    verifiedOnly?: boolean;
    state?: string;
    platformConfig?: PlatformConfig;
  }
): VendorSearchResultItem[] {
  const rawQ = (query || '').trim().toLowerCase();
  const normalizedIdQuery = rawQ.replace(/[^a-z0-9]/g, '');
  const stateFilter = options?.state && options.state !== 'all' ? normalizeNigerianState(options.state) : undefined;

  const activeByVendor = new Map<string, DeviceListing[]>();
  for (const item of listings) {
    if (item.status !== 'Active') continue;
    const isAccessoryCategory =
      item.category === 'accessories' || item.category === 'computer_accessories';
    if (
      options?.platformConfig &&
      !options.platformConfig.brandNewEnabled &&
      item.condition === 'Brand-New' &&
      !isAccessoryCategory
    ) {
      continue;
    }
    const existing = activeByVendor.get(item.sellerId) || [];
    existing.push(item);
    activeByVendor.set(item.sellerId, existing);
  }

  const results: (VendorSearchResultItem & { score: number })[] = [];

  for (const vendor of vendors) {
    if (vendor.isSuspended) continue;
    if (options?.verifiedOnly && !vendor.verificationBadge) continue;
    if (stateFilter && normalizeNigerianState(vendor.state || vendor.location) !== stateFilter) {
      continue;
    }

    const vendorListings = activeByVendor.get(vendor.id) || [];
    const nameLower = vendor.name.toLowerCase();
    const numLower = (vendor.vendorNumber || '').toLowerCase();
    const compactNum = numLower.replace(/[^a-z0-9]/g, '');
    const locationLower = (vendor.location || '').toLowerCase();
    const stateLower = (vendor.state || '').toLowerCase();

    let matchType: VendorSearchResultItem['matchType'] | null = null;
    let score = 0;

    if (!rawQ) {
      matchType = 'browse';
      score = vendor.verificationBadge ? 10 : 5;
    } else if (numLower === rawQ || (normalizedIdQuery.length >= 2 && compactNum === normalizedIdQuery)) {
      matchType = 'id';
      score = 100;
    } else if (numLower.includes(rawQ) || (normalizedIdQuery.length >= 3 && compactNum.includes(normalizedIdQuery))) {
      matchType = 'id';
      score = 88;
    } else if (nameLower === rawQ) {
      matchType = 'exact';
      score = 95;
    } else if (nameLower.startsWith(rawQ)) {
      matchType = 'prefix';
      score = 85;
    } else if (
      nameLower.includes(rawQ) ||
      locationLower.includes(rawQ) ||
      stateLower.includes(rawQ) ||
      vendor.description.toLowerCase().includes(rawQ)
    ) {
      matchType = 'partial';
      score = nameLower.includes(rawQ) ? 75 : 55;
    } else if (rawQ.length >= 3) {
      // Typo-tolerant token fuzzy check
      const tokens = nameLower.split(/\s+/).filter(Boolean);
      const qTokens = rawQ.split(/\s+/).filter(Boolean);
      const maxEdits = rawQ.length >= 6 ? 2 : 1;
      const wholeDist = levenshteinDistance(rawQ, nameLower);
      const tokenMatch = qTokens.some((qt) =>
        tokens.some((t) => levenshteinDistance(qt, t) <= (qt.length >= 6 ? 2 : 1))
      );
      if (wholeDist <= maxEdits || tokenMatch) {
        matchType = 'fuzzy';
        score = 45;
      }
    }

    if (matchType) {
      results.push({
        vendor,
        matchType,
        activeListingsCount: vendorListings.length,
        previewListings: vendorListings.slice(0, 3),
        score: score + (vendor.verificationBadge ? 5 : 0) + vendor.rating,
      });
    }
  }

  return results
    .sort((a, b) => b.score - a.score || b.vendor.completedOrders - a.vendor.completedOrders)
    .map(({ score: _s, ...rest }) => rest);
}

export function generateDisputeId(): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `UR-DSP-2026-${rand}`;
}

/**
 * Checks whether blocking is restricted due to an active order with payment held or open dispute.
 */
export function checkBlockingRestriction(
  buyerIdOrActiveHold: string | boolean,
  vendorId?: string,
  orders?: Order[]
): { isRestricted: boolean; allowed: boolean; reason?: string; activeOrderNumber?: string } {
  if (typeof buyerIdOrActiveHold === 'boolean') {
    if (buyerIdOrActiveHold) {
      return {
        isRestricted: true,
        allowed: false,
        reason:
          'You cannot block this account while an active order or dispute is being handled by UrPlug. You can still report a problem or contact support.',
      };
    }
    return { isRestricted: false, allowed: true };
  }

  const buyerId = buyerIdOrActiveHold;
  const activeStatuses: string[] = [
    'Order placed',
    'Seller preparing device',
    'Awaiting courier collection',
    'In transit',
    'Delivered',
    'Buyer inspection',
    'Delivered_In_Inspection',
    'Disputed',
    'Dispute_Opened',
    'Ready for Pickup',
  ];

  const activeOrder = (orders || []).find(
    (o) =>
      (o.buyerId === buyerId || o.listing.sellerId === buyerId) &&
      (o.listing.sellerId === vendorId ||
        o.buyerId === vendorId ||
        (o.items && o.items.some((i) => i.listing.sellerId === vendorId))) &&
      activeStatuses.includes(o.fulfillmentStatus)
  );

  if (activeOrder) {
    return {
      isRestricted: true,
      allowed: false,
      activeOrderNumber: activeOrder.orderNumber,
      reason:
        'You cannot block this account while an active order is under review or payment hold. You can still report a problem or contact UrPlug Support.',
    };
  }

  return { isRestricted: false, allowed: true };
}

export const NIGERIAN_BANKS = [
  'Access Bank',
  'GTBank (Guaranty Trust Bank)',
  'Zenith Bank',
  'UBA (United Bank for Africa)',
  'First Bank of Nigeria',
  'Fidelity Bank',
  'Stanbic IBTC Bank',
  'Kuda Microfinance Bank',
  'Moniepoint MFB',
  'OPay Digital Services',
  'Wema Bank (ALAT)',
  'Providus Bank',
];

export function validateNigerianBankAccount(input: {
  bankName: string;
  accountNumber: string;
  accountName: string;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const bank = (input.bankName || '').trim();
  const acct = (input.accountNumber || '').replace(/\s+/g, '');
  const name = (input.accountName || '').trim();

  if (!bank) {
    errors.push('Select your Nigerian bank.');
  }
  if (!/^\d{10}$/.test(acct)) {
    errors.push('NUBAN account number must be exactly 10 digits.');
  }
  if (name.length < 3) {
    errors.push('Enter the matching account holder name.');
  }

  return { valid: errors.length === 0, errors };
}

export const DEMO_OTP_CODE = '4829';

export function isValidNigerianPhone(phone: string): boolean {
  const digits = (phone || '').replace(/[\s\-()]/g, '');
  return /^(?:\+?234|0)?[789][01]\d{8}$/.test(digits);
}

export function verifySimulatedOtp(
  entered: string,
  expected: string = DEMO_OTP_CODE
): boolean {
  return entered.trim() === expected.trim();
}

export function buildComboBundleListing(params: {
  vendor: VendorStorefront;
  primaryListing: DeviceListing;
  secondaryListings: DeviceListing[];
  bundlePrice: number;
  promoTag: Extract<PromoBadgeType, 'COMBO DEAL' | 'GIFT PACK'>;
  customTitle?: string;
}): {
  valid: boolean;
  error?: string;
  listing?: DeviceListing;
  savings?: number;
  discountPercent?: number;
} {
  const { vendor, primaryListing, secondaryListings, bundlePrice, promoTag, customTitle } = params;
  if (!secondaryListings || secondaryListings.length === 0) {
    return { valid: false, error: 'Select at least one companion item to bundle.' };
  }

  const allItems = [primaryListing, ...secondaryListings];
  const originalSum = allItems.reduce((sum, item) => sum + item.price, 0);

  if (!bundlePrice || bundlePrice < 1000) {
    return { valid: false, error: 'Enter a valid bundle price in Naira (₦).' };
  }
  if (bundlePrice >= originalSum) {
    return {
      valid: false,
      error: `Bundle price (${formatNaira(bundlePrice)}) must be lower than combined price (${formatNaira(originalSum)}).`,
    };
  }

  const savings = originalSum - bundlePrice;
  const discountPercent = Math.round((savings / originalSum) * 100);
  const bundleItems: BundleItemSummary[] = allItems.map((item) => ({
    listingId: item.id,
    title: item.model || item.title,
    image: item.images[0] || '',
    price: item.price,
  }));

  const combinedImages = Array.from(
    new Set(allItems.flatMap((i) => i.images.slice(0, 1)).filter(Boolean))
  );

  const title =
    customTitle?.trim() ||
    `${primaryListing.model} + ${secondaryListings.map((s) => s.model).join(' + ')} Combo`;

  const listing: DeviceListing = {
    ...primaryListing,
    id: `ur-combo-${Date.now()}`,
    title,
    model: title,
    price: bundlePrice,
    originalPrice: originalSum,
    priceHasStartingPrefix: false,
    promoBadge: promoTag,
    images: combinedImages.length > 0 ? combinedImages : primaryListing.images,
    bundleItems,
    stockQuantity: Math.min(
      ...allItems.map((i) => i.stockQuantity ?? i.totalStock ?? 1)
    ),
    totalStock: Math.min(...allItems.map((i) => i.stockQuantity ?? i.totalStock ?? 1)),
    cosmeticDescription: `Verified vendor ${promoTag.toLowerCase()} saving buyers ${formatNaira(savings)} (${discountPercent}% off individual prices).`,
    structuredDescription: {
      overview: `Bundled multi-item package from ${vendor.name}: ${allItems
        .map((i) => i.title)
        .join(' + ')}.`,
      includedItems: allItems.map((i) => i.title).join(' + '),
      specsSummary: `Combined value ${formatNaira(originalSum)} — bundle savings ${formatNaira(savings)}.`,
    },
    sellerId: vendor.id,
    sellerName: vendor.name,
    sellerState: vendor.state || 'Lagos State',
    sellerVerified: vendor.verificationBadge,
    sellerRating: vendor.rating,
    sellerSalesCount: vendor.completedOrders,
    displayOrder: 0,
    createdAt: new Date().toISOString().slice(0, 10),
    views: 1,
    variations: undefined,
  };

  return { valid: true, listing, savings, discountPercent };
}

export const MAX_GIFT_MESSAGE_LENGTH = 240;

/**
 * Strips script/style blocks, HTML tags, dangerous schemes, and control characters from gift messages.
 */
export function sanitizeGiftMessage(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const withoutScripts = raw
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const collapsed = withoutScripts.replace(/\s+/g, ' ').trim();
  return collapsed.slice(0, MAX_GIFT_MESSAGE_LENGTH);
}

/**
 * Validates and normalizes Send as a Gift details (works for phone, laptop, and multi-vendor orders).
 */
export function validateGiftOrderDetails(
  input: Partial<{
    recipientName: string;
    recipientPhone: string;
    street: string;
    city: string;
    state: string;
    landmark?: string;
    recipientAddress?: {
      fullName?: string;
      phone?: string;
      street?: string;
      city?: string;
      state?: string;
      landmark?: string;
    };
    deliveryInstructions?: string;
    giftMessage?: string;
    senderVisibility?: GiftSenderVisibility;
    senderDisplayName?: string;
    occasion?: string;
    recipientPortalToken?: string;
  }>,
  deliveryMethod: DeliveryMethod = 'usedright_delivery'
): { valid: boolean; errors: string[]; giftDetails?: GiftOrderDetails } {
  const errors: string[] = [];
  const recipientName = (input.recipientName || input.recipientAddress?.fullName || '').trim();
  const recipientPhone = (input.recipientPhone || input.recipientAddress?.phone || '').trim();
  const street = (input.street || input.recipientAddress?.street || '').trim();
  const city = (input.city || input.recipientAddress?.city || '').trim();
  const state = normalizeNigerianState(
    (input.state || input.recipientAddress?.state || '').trim() || 'Lagos State'
  );
  const landmark = (input.landmark || input.recipientAddress?.landmark || '').trim() || undefined;

  if (recipientName.length < 2) {
    errors.push('Enter the gift recipient’s full name.');
  }
  if (!isValidNigerianPhone(recipientPhone)) {
    errors.push('Enter a valid Nigerian phone number for the gift recipient.');
  }
  if (deliveryMethod === 'usedright_delivery') {
    if (street.length < 5) {
      errors.push('Enter the gift recipient’s full street delivery address.');
    }
    if (city.length < 2) {
      errors.push('Enter the gift recipient’s city or area.');
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const visibility: GiftSenderVisibility =
    input.senderVisibility === 'anonymous' ? 'anonymous' : 'show_name';
  const cleanedMessage = sanitizeGiftMessage(input.giftMessage);
  const cleanedInstructions = sanitizeGiftMessage(input.deliveryInstructions).slice(0, 200);
  const cleanedOccasion = sanitizeGiftMessage(input.occasion).slice(0, 60);
  const cleanedSenderName =
    visibility === 'show_name'
      ? sanitizeGiftMessage(input.senderDisplayName).slice(0, 80)
      : undefined;

  const portalToken =
    input.recipientPortalToken ||
    generateRandomUrlToken(18);

  return {
    valid: true,
    errors: [],
    giftDetails: {
      isGift: true,
      recipientName,
      recipientPhone,
      recipientAddress: {
        fullName: recipientName,
        phone: recipientPhone,
        street:
          deliveryMethod === 'physical_pickup'
            ? street || 'Vendor In-Store Pickup Desk'
            : street,
        city:
          deliveryMethod === 'physical_pickup'
            ? city || 'In-Store Pickup'
            : city,
        state,
        landmark,
      },
      deliveryInstructions: cleanedInstructions || undefined,
      giftMessage: cleanedMessage || undefined,
      senderVisibility: visibility,
      senderDisplayName: cleanedSenderName || undefined,
      occasion: cleanedOccasion || undefined,
      hidePriceFromPackage: true,
      specialPackagingGuaranteed: false,
      recipientAccessTokenHash: sha256Hex(portalToken),
      recipientPortalToken: portalToken,
    },
  };
}

export function generateRecipientComplaintNumber(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `UR-GFT-CMP-${num}`;
}

export function generateRandomUrlToken(byteLength: number = 24): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_';
  let out = '';
  const globalCrypto = typeof globalThis !== 'undefined' ? (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => void } }).crypto : undefined;
  if (globalCrypto && typeof globalCrypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(byteLength);
    globalCrypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) {
      out += chars[bytes[i] % chars.length];
    }
    return out;
  }
  for (let i = 0; i < byteLength; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Pure TypeScript SHA-256 digest matching Node `crypto.createHash('sha256')` across server, browser, and unit tests.
 */
export function sha256Hex(input: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const utf8 = unescape(encodeURIComponent(input));
  const bytes: number[] = [];
  for (let i = 0; i < utf8.length; i += 1) bytes.push(utf8.charCodeAt(i));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  bytes.push((highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff);
  bytes.push((lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  for (let offset = 0; offset < bytes.length; offset += 64) {
    const w = new Array<number>(64);
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export interface RecipientSafeOrderView {
  orderId: string;
  orderNumber: string;
  parentOrderNumber?: string;
  fulfillmentStatus: Order['fulfillmentStatus'];
  deliveryMethod: DeliveryMethod;
  vendorName: string;
  vendorState: string;
  deviceTitle: string;
  deviceImage: string;
  deviceSpecsLabel: string;
  disclosedFaults: string[];
  estimatedDelivery: string;
  trackingNumber: string;
  courierName: string;
  dispatchReference?: string;
  dispatcherPhone?: string;
  pickupLocation?: string;
  pickupHours?: string;
  recipientName: string;
  recipientCityState: string;
  deliveryInstructions?: string;
  giftMessage?: string;
  occasion?: string;
  senderDisplayMode: 'named' | 'anonymous';
  senderDisplayLabel: string;
  deliveryVerificationCode?: string;
  deliveryCodeExpiresAt?: string;
  deliveryCodeUsedAt?: string;
  inspectionWindowHours: number;
  inspectionRemainingSeconds: number;
  warrantyDurationMonths: number;
  warrantyStatus?: string;
  hidePriceFromPackage: true;
  specialPackagingGuaranteed: false;
  events: Order['events'];
}

/**
 * Strips ALL payment, price, fee, buyer billing/contact info, and anonymous sender identity from an Order for gift recipient views.
 */
export function buildRecipientSafeOrderView(order: Order): RecipientSafeOrderView {
  const isAnon = order.giftDetails?.senderVisibility === 'anonymous';
  const senderLabel = isAnon
    ? 'Anonymous Sender'
    : order.giftDetails?.senderDisplayName || order.buyerName;

  const v = order.selectedVariation;
  const specsLabel = v
    ? `${v.color}${v.storage ? ` · ${v.storage}` : ''}${v.ram ? ` · ${v.ram}` : ''} · ${v.grade}`
    : `${order.listing.color}${order.listing.storage ? ` · ${order.listing.storage}` : ''} · ${order.listing.cosmeticGrade}`;

  const recipientAddr = order.giftDetails?.recipientAddress || order.deliveryAddress;

  return {
    orderId: order.id,
    orderNumber: order.subOrderNumber || order.orderNumber,
    parentOrderNumber: order.parentOrderNumber,
    fulfillmentStatus: order.fulfillmentStatus,
    deliveryMethod: order.deliveryMethod || 'usedright_delivery',
    vendorName: order.vendorName || order.listing.sellerName,
    vendorState: order.listing.sellerState || 'Lagos State',
    deviceTitle: order.listing.title,
    deviceImage: v?.images?.[0] || order.listing.images[0] || '',
    deviceSpecsLabel: specsLabel,
    disclosedFaults: order.selectedVariation?.disclosedFaults || order.listing.disclosedFaults || [],
    estimatedDelivery: order.estimatedDelivery,
    trackingNumber: order.trackingNumber,
    courierName: order.dispatchDetails?.dispatcherOrCourierName || order.courierName,
    dispatchReference: order.dispatchDetails?.dispatchReference,
    dispatcherPhone: order.dispatchDetails?.dispatcherPhone,
    pickupLocation: order.pickupLocation,
    pickupHours: order.pickupHours,
    recipientName: order.giftDetails?.recipientName || order.deliveryAddress.fullName,
    recipientCityState: `${recipientAddr.city}, ${recipientAddr.state}`,
    deliveryInstructions: order.giftDetails?.deliveryInstructions,
    giftMessage: order.giftDetails?.giftMessage,
    occasion: order.giftDetails?.occasion,
    senderDisplayMode: isAnon ? 'anonymous' : 'named',
    senderDisplayLabel: senderLabel,
    deliveryVerificationCode: order.deliveryVerificationCode,
    deliveryCodeExpiresAt: order.deliveryCodeExpiresAt,
    deliveryCodeUsedAt: order.deliveryCodeUsedAt,
    inspectionWindowHours: Math.max(24, order.inspectionWindowHours || 24),
    inspectionRemainingSeconds: order.inspectionRemainingSeconds ?? order.inspectionSecondsRemaining ?? 86400,
    warrantyDurationMonths: order.warranty?.durationMonths || 3,
    warrantyStatus: order.warranty?.status,
    hidePriceFromPackage: true,
    specialPackagingGuaranteed: false,
    events: (order.events || []).map((ev) => {
      const redact = (val: string) =>
        val
          .replace(/₦[\d,]+(?:\.\d{1,2})?/g, '[amount hidden]')
          .replace(/NGN\s*[\d,]+(?:\.\d{1,2})?/gi, '[amount hidden]')
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[contact hidden]');
      return {
        ...ev,
        title: redact(String(ev.title || '')),
        ...(ev.description !== undefined ? { description: redact(String(ev.description || '')) } : {}),
      };
    }),
  };
}

export function getCartItemMaxQuantity(
  listing: DeviceListing,
  selectedVariation?: ProductVariation
): number {
  const isAccessory =
    listing.category === 'accessories' || listing.category === 'computer_accessories';
  const rawStock = selectedVariation
    ? getVariationAvailableStock(selectedVariation)
    : Math.max(0, (listing.stockQuantity ?? 1) - (listing.reservedQuantity ?? 0));
  if (!isAccessory && rawStock <= 1) return 1;
  return Math.max(1, Math.min(rawStock, isAccessory ? 10 : rawStock));
}

export function buildCartConfigurationKey(
  listingId: string,
  selectedVariation?: ProductVariation,
  selectedAccessories?: AccessoryItem[],
  selectedUnitId?: string
): string {
  const accKey = (selectedAccessories || [])
    .map((a) => a.id)
    .sort()
    .join(',');
  return `${listingId}::${selectedVariation?.id || 'base'}::${selectedUnitId || 'any'}::${accKey}`;
}

export function addOrMergeCartItem(
  cartItems: CartItem[],
  params: {
    listing: DeviceListing;
    selectedAccessories?: AccessoryItem[];
    selectedVariation?: ProductVariation;
    selectedUnitId?: string;
  }
): CartItem[] {
  const { listing, selectedAccessories, selectedVariation, selectedUnitId } = params;
  const maxQty = selectedUnitId ? 1 : getCartItemMaxQuantity(listing, selectedVariation);
  const targetKey = buildCartConfigurationKey(
    listing.id,
    selectedVariation,
    selectedAccessories,
    selectedUnitId
  );
  const existingIndex = cartItems.findIndex(
    (item) =>
      buildCartConfigurationKey(
        item.listing.id,
        item.selectedVariation,
        item.selectedAccessories,
        item.selectedUnitId
      ) === targetKey
  );

  if (existingIndex >= 0) {
    return cartItems.map((item, idx) => {
      if (idx !== existingIndex) return item;
      const nextQty = Math.min(maxQty, Math.max(1, (item.quantity || 1) + 1));
      return {
        ...item,
        listing,
        selectedVariation,
        selectedUnitId,
        selectedAccessories,
        includedFreeGift: listing.freeGift,
        quantity: nextQty,
      };
    });
  }

  return [
    ...cartItems,
    {
      id: `cart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      listing,
      selectedVariation,
      selectedUnitId,
      quantity: 1,
      selectedAccessories,
      includedFreeGift: listing.freeGift,
    },
  ];
}

export function updateCartItemQuantityWithStockLimit(
  cartItems: CartItem[],
  cartItemId: string,
  nextQuantity: number,
  getKey: (item: CartItem, idx: number) => string
): CartItem[] {
  if (nextQuantity <= 0) {
    return cartItems.filter((it, idx) => getKey(it, idx) !== cartItemId);
  }
  return cartItems.map((it, idx) => {
    if (getKey(it, idx) !== cartItemId) return it;
    const maxQty = getCartItemMaxQuantity(it.listing, it.selectedVariation);
    return {
      ...it,
      quantity: Math.min(maxQty, Math.max(1, nextQuantity)),
    };
  });
}
