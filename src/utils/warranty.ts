import {
  DeviceListing,
  DisputeReason,
  OrderWarrantyRecord,
  VendorStorefront,
  WarrantyClaimCategory,
  WarrantyPolicyConfig,
} from '../types/marketplace';

export const DEFAULT_WARRANTY_COVERED_TERMS: string[] = [
  'Hardware failures not caused by accidental impact or physical misuse',
  'Unexpected device shutdowns or motherboard failure under normal use',
  'Display failure not caused by cracked glass or external pressure',
  'Battery failure beyond normal wear and expected pre-owned health tolerance',
  'Internal component failure (charging port, speakers, mic, Face ID, or Wi-Fi/Bluetooth) present or emerging under normal use',
  'Material undisclosed technical defects present at delivery',
];

export function formatCustomerConditionLabel(condition?: string | null): string {
  const raw = String(condition || '').trim().toLowerCase();
  if (!raw) return 'Pre-owned';
  if (raw === 'brand-new' || raw === 'brand new' || raw === 'new') return 'New';
  if (raw.includes('foreign') || raw.includes('uk') || raw.includes('us') || raw.includes('pre-owned') || raw.includes('used')) {
    return 'Pre-owned';
  }
  if (raw.includes('open box') || raw.includes('open-box')) return 'Open Box';
  return String(condition);
}

export const DEFAULT_WARRANTY_EXCLUDED_TERMS: string[] = [
  'Accidental drops, cracked screens, bent frames, or impact damage after delivery',
  'Liquid spills, water submersion, or moisture corrosion after delivery',
  'Unauthorised third-party opening, board repair, or part swapping',
  'Software misuse, rooting/jailbreaking, or carrier-banned usage after delivery',
  'Specific faults explicitly disclosed on the product listing at checkout',
];

export const DEFAULT_WARRANTY_POLICY_CONFIG: WarrantyPolicyConfig = {
  defaultDurationMonths: 3,
  applicableCategories: [
    'phones',
    'laptops',
    'tablets',
    'smartwatches',
    'audio',
    'gaming',
    'cameras',
  ],
  coveredSummary: DEFAULT_WARRANTY_COVERED_TERMS,
  excludedSummary: DEFAULT_WARRANTY_EXCLUDED_TERMS,
  claimResponseSlaHours: 48,
  updatedAt: '2026-11-16T08:00:00Z',
  updatedBy: 'UrPlug Marketplace Policy',
};

export const APPROVED_DISPUTE_REASONS: DisputeReason[] = [
  'Physical damage',
  'Wrong item received',
  'Missing accessory',
  'Technical issue',
  'Device not working as advertised',
  'Package not received',
  'Other',
];

export const WARRANTY_CLAIM_CATEGORIES: WarrantyClaimCategory[] = [
  'Battery or charging failure',
  'Display or touch malfunction',
  'Motherboard / unexpected shutdown',
  'Speaker, mic or connectivity defect',
  'Camera or Face ID / biometric fault',
  'Other covered hardware defect',
];

export const ALLOWED_CHAT_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_CHAT_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
]);

export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB
export const MAX_CHAT_VIDEO_BYTES = 25 * 1024 * 1024; // 25MB

export function validateAttachmentUpload(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): {
  valid: boolean;
  mediaType?: 'image' | 'video';
  error?: string;
} {
  const mime = (input.mimeType || '').toLowerCase().trim();
  const ext = (input.fileName || '').toLowerCase();

  const isImage =
    ALLOWED_CHAT_IMAGE_MIME_TYPES.has(mime) ||
    (!mime && /\.(jpe?g|png|webp)$/.test(ext));
  const isVideo =
    ALLOWED_CHAT_VIDEO_MIME_TYPES.has(mime) ||
    (!mime && /\.(mp4|webm)$/.test(ext));

  if (!isImage && !isVideo) {
    return {
      valid: false,
      error: 'Unsupported file type. Upload JPEG, PNG, WebP images or MP4/WebM short videos only.',
    };
  }

  if (input.sizeBytes <= 0) {
    return { valid: false, error: 'Selected file appears empty.' };
  }

  if (isImage && input.sizeBytes > MAX_CHAT_IMAGE_BYTES) {
    return { valid: false, error: 'Image attachment exceeds the 8MB maximum limit.' };
  }

  if (isVideo && input.sizeBytes > MAX_CHAT_VIDEO_BYTES) {
    return { valid: false, error: 'Video attachment exceeds the 25MB maximum limit.' };
  }

  return { valid: true, mediaType: isImage ? 'image' : 'video' };
}

/**
 * Adds exact calendar months cleanly (clamping end-of-month e.g. Nov 30 + 3mo -> Feb 28/29).
 */
export function calculateThreeMonthWarrantyDates(
  startIso: string,
  months: number = 3
): { startDate: string; expiryDate: string } {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) {
    const fallback = new Date();
    return calculateThreeMonthWarrantyDates(fallback.toISOString(), months);
  }
  const expiry = new Date(start.getTime());
  const targetMonth = expiry.getUTCMonth() + months;
  const originalDay = expiry.getUTCDate();
  expiry.setUTCDate(1);
  expiry.setUTCMonth(targetMonth);
  const daysInTargetMonth = new Date(
    Date.UTC(expiry.getUTCFullYear(), expiry.getUTCMonth() + 1, 0)
  ).getUTCDate();
  expiry.setUTCDate(Math.min(originalDay, daysInTargetMonth));

  return {
    startDate: start.toISOString(),
    expiryDate: expiry.toISOString(),
  };
}

export function isWarrantyActive(
  warranty?: OrderWarrantyRecord,
  nowMs: number = Date.now()
): boolean {
  if (!warranty) return false;
  if (warranty.status === 'Voided' || warranty.status === 'Pending Delivery') return false;
  if (!warranty.startDate || !warranty.expiryDate) return false;
  return new Date(warranty.expiryDate).getTime() >= nowMs;
}

export function getWarrantyDaysRemaining(
  warranty?: OrderWarrantyRecord,
  nowMs: number = Date.now()
): number {
  if (!warranty?.expiryDate) return 0;
  const diff = new Date(warranty.expiryDate).getTime() - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 3600 * 1000));
}

export function createOrderWarrantySnapshot(params: {
  orderId: string;
  orderNumber: string;
  listing: DeviceListing;
  vendor?: VendorStorefront;
  warrantyConfig?: WarrantyPolicyConfig;
  deliveredAtIso?: string;
}): OrderWarrantyRecord {
  const { orderId, orderNumber, listing, vendor, warrantyConfig, deliveredAtIso } = params;
  const cfg = warrantyConfig || DEFAULT_WARRANTY_POLICY_CONFIG;
  const explicitListingMonths =
    listing.warrantyMonths !== undefined &&
    listing.warrantyMonths !== null &&
    Number.isFinite(Number(listing.warrantyMonths))
      ? Math.max(0, Math.round(Number(listing.warrantyMonths)))
      : undefined;
  const vendorMonths =
    vendor?.additionalWarrantyMonths !== undefined && vendor?.additionalWarrantyMonths !== null
      ? Math.max(0, Number(vendor.additionalWarrantyMonths))
      : undefined;
  const months =
    explicitListingMonths !== undefined
      ? explicitListingMonths
      : vendorMonths !== undefined
      ? vendorMonths
      : Math.max(0, cfg.defaultDurationMonths ?? 3);
  const vendorNumber = vendor?.vendorNumber || 'U-0001';
  const disclosedFaults = (listing.disclosedFaults || []).slice(0, 6);

  const dates =
    deliveredAtIso && months > 0
      ? calculateThreeMonthWarrantyDates(deliveredAtIso, months)
      : undefined;

  const coveredTerms = vendor?.warrantyCoverage?.trim()
    ? [vendor.warrantyCoverage.trim(), ...cfg.coveredSummary.slice(0, 2)]
    : [...cfg.coveredSummary];
  if (months === 0) {
    coveredTerms.unshift(
      'No additional vendor warranty selected; mandatory 30-day UrPlug eligible return policy and statutory Nigerian consumer rights still apply.'
    );
  }
  const excludedTerms = vendor?.warrantyExclusions?.trim()
    ? [vendor.warrantyExclusions.trim(), ...cfg.excludedSummary.slice(0, 2)]
    : [...cfg.excludedSummary];

  return {
    warrantyId: `UR-WRN-${orderNumber.replace(/^UR-ORD-/, '')}`,
    orderId,
    orderNumber,
    listingId: listing.id,
    deviceTitle: listing.title,
    serialOrImei: listing.imeiOrSerial,
    vendorId: listing.sellerId,
    vendorNumber,
    vendorName: vendor?.name || listing.sellerName,
    buyerId: '',
    durationMonths: months,
    additionalWarrantyMonths: months,
    startDate: dates?.startDate,
    expiryDate: dates?.expiryDate,
    status: months === 0 ? 'Pending Delivery' : dates ? 'Active' : 'Pending Delivery',
    coveredTerms,
    excludedTerms,
    disclosedFaultsExcluded: disclosedFaults,
    policyVersion: '2026.1',
    isImmutableSnapshot: true,
    returnWindowDays: 30,
    returnPolicy30DaySnapshot: {
      mandatory30DayReturn: true,
      returnWindowDays: 30,
      vendorFaultDeliveryRule: 'Vendor bears 100% of return delivery costs for every approved return; customer pays ₦0.',
      voluntaryGoodwillVendorSharePercent: 100,
      confirmedAt: vendor?.returnPolicyConfirmedAt ?? null,
    },
    warrantyClaimProcessSnapshot:
      vendor?.warrantyClaimProcess ||
      'Submit a warranty or return claim directly from your delivered order screen with photo/video evidence.',
  };
}

export interface ReturnPolicy30DayDetails {
  summary: string;
  eligibleSituations: string[];
  returnConditions: string[];
  howToRequest: string;
  reviewAndResolution: string;
  inspectionVsReturnNote: string;
}

export const RETURN_POLICY_30_DAY_DETAILS: ReturnPolicy30DayDetails = {
  summary:
    'Eligible for return within 30 days of verified physical delivery or collection across all UrPlug orders. Vendors cover 100% of return delivery fees on every approved return.',
  eligibleSituations: [
    'Device arrived damaged or with an undisclosed hardware fault',
    'Wrong product, model, configuration, size, dimensions, storage, colour, or condition grade delivered',
    'Specifications do not match the listing or items/accessories are missing',
    'Active iCloud/Google/MDM lock or materially inaccurate condition disclosure',
    'Pre-order could not be sourced or missed its permitted delivery window',
  ],
  returnConditions: [
    'Device must match the recorded IMEI/serial number and physical state at delivery',
    'Include all accessories and free gifts supplied in the order',
    'Remove all customer accounts (iCloud/Google) and screen passcodes before return handover',
    'Customer change-of-mind requests for accurately described items are reviewed separately from listing-mismatch claims',
  ],
  howToRequest:
    'Go to My Orders, select your delivered order, tap Request Return or message inside Order Chat within 30 days of delivery, and attach clear photo or video evidence.',
  reviewAndResolution:
    'The vendor reviews requests within 48 hours. For every approved return, the vendor is responsible for 100% of the return delivery fee and the customer pays ₦0.',
  inspectionVsReturnNote:
    'Separate from the 24-hour inspection window: the 24-hour window begins only upon verified physical receipt confirmation so you can check the device on arrival; the 30-day return policy governs eligible post-delivery returns.',
};

export interface ListingWarrantyDisplay {
  hasVendorWarranty: boolean;
  durationMonths: number | null;
  durationDaysFallback: number | null;
  shortBadgeLabel: string;
  headline: string;
  coverageSummary: string;
  coveredItems: string[];
  exclusions: string[];
  claimProcess: string;
  responsibleParty: string;
}

export function resolveListingWarrantyDisplay(
  listing: DeviceListing,
  vendor?: VendorStorefront | null
): ListingWarrantyDisplay {
  const vendorName = vendor?.name || listing.sellerName || 'Vendor';
  const hasExplicitListingMonths =
    listing.warrantyMonths !== undefined &&
    listing.warrantyMonths !== null &&
    Number.isFinite(Number(listing.warrantyMonths));
  const hasExplicitVendorMonths =
    vendor?.additionalWarrantyMonths !== undefined &&
    vendor?.additionalWarrantyMonths !== null &&
    Number.isFinite(Number(vendor.additionalWarrantyMonths));

  if (hasExplicitListingMonths || hasExplicitVendorMonths) {
    const months = hasExplicitListingMonths
      ? Math.max(0, Math.round(Number(listing.warrantyMonths)))
      : Math.max(0, Math.round(Number(vendor!.additionalWarrantyMonths)));
    if (months === 0) {
      return {
        hasVendorWarranty: false,
        durationMonths: 0,
        durationDaysFallback: null,
        shortBadgeLabel: '0-Month Additional Warranty',
        headline: 'No Additional Vendor Warranty (30-Day Return & Statutory Rights Apply)',
        coverageSummary:
          'This vendor offers 0 months of additional warranty. Your mandatory 30-day UrPlug eligible return policy and statutory consumer protections still apply.',
        coveredItems: [
          'Mandatory 30-day return eligibility for undisclosed faults or mismatched items',
          '24-hour post-delivery inspection window before vendor payout release',
          'Statutory consumer protection under Nigerian law',
        ],
        exclusions: [
          ...DEFAULT_WARRANTY_EXCLUDED_TERMS,
          ...(listing.disclosedFaults || []).slice(0, 3),
        ],
        claimProcess:
          vendor?.warrantyClaimProcess?.trim() ||
          'Open your delivered order in My Orders and use Order Chat or Request Return within 30 days with photo/video proof.',
        responsibleParty: vendorName,
      };
    }

    return {
      hasVendorWarranty: true,
      durationMonths: months,
      durationDaysFallback: null,
      shortBadgeLabel: `${months}-Month Vendor Warranty`,
      headline: `${months}-Month Vendor Hardware Warranty`,
      coverageSummary:
        vendor?.warrantyCoverage?.trim() ||
        vendor?.warrantyPolicy?.trim() ||
        listing.warrantyPolicyNotes ||
        `Covers qualifying internal hardware defects for ${months} month${months === 1 ? '' : 's'} from verified delivery.`,
      coveredItems: vendor?.warrantyCoverage?.trim()
        ? [vendor.warrantyCoverage.trim(), ...DEFAULT_WARRANTY_COVERED_TERMS.slice(0, 3)]
        : DEFAULT_WARRANTY_COVERED_TERMS,
      exclusions: vendor?.warrantyExclusions?.trim()
        ? [vendor.warrantyExclusions.trim(), ...DEFAULT_WARRANTY_EXCLUDED_TERMS.slice(0, 3)]
        : DEFAULT_WARRANTY_EXCLUDED_TERMS,
      claimProcess:
        vendor?.warrantyClaimProcess?.trim() ||
        'Submit a warranty claim directly from your delivered order screen in My Orders with photo or video evidence. Vendor responds within 48 hours.',
      responsibleParty: vendorName,
    };
  }

  // Fallback when vendor storefront record has no additionalWarrantyMonths field:
  // inspect listing.warrantyDays accurately without inventing 6 months.
  const listingDays =
    typeof listing.warrantyDays === 'number' && Number.isFinite(listing.warrantyDays)
      ? Math.max(0, Math.round(listing.warrantyDays))
      : 0;

  if (listingDays > 0) {
    const isExactMonths = listingDays >= 30 && listingDays % 30 === 0;
    const months = isExactMonths ? Math.round(listingDays / 30) : null;
    const shortBadgeLabel = months
      ? `${months}-Month Vendor Warranty`
      : `${listingDays}-Day Vendor Warranty`;

    return {
      hasVendorWarranty: true,
      durationMonths: months,
      durationDaysFallback: listingDays,
      shortBadgeLabel,
      headline: months
        ? `${months}-Month Vendor Hardware Warranty`
        : `${listingDays}-Day Vendor Hardware Warranty`,
      coverageSummary:
        vendor?.warrantyCoverage?.trim() ||
        vendor?.warrantyPolicy?.trim() ||
        listing.warrantyPolicyNotes ||
        `Covers qualifying hardware defects for ${listingDays} days from verified delivery.`,
      coveredItems: vendor?.warrantyCoverage?.trim()
        ? [vendor.warrantyCoverage.trim(), ...DEFAULT_WARRANTY_COVERED_TERMS.slice(0, 3)]
        : DEFAULT_WARRANTY_COVERED_TERMS,
      exclusions: vendor?.warrantyExclusions?.trim()
        ? [vendor.warrantyExclusions.trim(), ...DEFAULT_WARRANTY_EXCLUDED_TERMS.slice(0, 3)]
        : DEFAULT_WARRANTY_EXCLUDED_TERMS,
      claimProcess:
        vendor?.warrantyClaimProcess?.trim() ||
        'Submit a warranty claim directly from your delivered order screen in My Orders with photo or video evidence.',
      responsibleParty: vendorName,
    };
  }

  return {
    hasVendorWarranty: false,
    durationMonths: 0,
    durationDaysFallback: 0,
    shortBadgeLabel: 'No Additional Vendor Warranty',
    headline: 'No Additional Vendor Warranty (30-Day Return & Statutory Rights Apply)',
    coverageSummary:
      'No extra vendor warranty is specified on this listing. Your mandatory 30-day eligible return policy and statutory consumer rights still apply.',
    coveredItems: [
      'Mandatory 30-day return eligibility for undisclosed defects or inaccurate descriptions',
      '24-hour post-delivery inspection window before vendor payout release',
    ],
    exclusions: DEFAULT_WARRANTY_EXCLUDED_TERMS,
    claimProcess:
      'Open your delivered order in My Orders and use Order Chat or Request Return within 30 days with photo/video evidence.',
    responsibleParty: vendorName,
  };
}

export const ORDER_ARRIVAL_MESSAGE_HEADLINE = 'Your order has arrived! 🎉';

export function buildOrderArrivalNotificationCopy(params: {
  orderNumber: string;
  deviceTitle: string;
  inspectionHours?: number;
  warrantyMonths?: number;
}): { headline: string; chatBody: string; notificationSummary: string } {
  const hours = Math.max(24, params.inspectionHours || 24);
  const months =
    params.warrantyMonths !== undefined && params.warrantyMonths !== null
      ? Math.max(0, Number(params.warrantyMonths))
      : 3;
  const warrantyLine =
    months > 0
      ? `You also benefit from your ${months}-month vendor hardware warranty starting today.`
      : `Your mandatory 30-day eligible return policy and statutory consumer protections apply from delivery.`;
  const chatBody = [
    `Your order has arrived! 🎉`,
    `Order ${params.orderNumber} (${params.deviceTitle}) delivery is verified.`,
    `Please take some time to carefully inspect your package and ensure everything matches your expectations. If you experience any issues, we encourage you to check your order details and start by resolving them directly through the Order Chat using the "Open Dispute" option within ${hours} hours.`,
    warrantyLine,
    `Know Exactly What You’re Buying.`,
  ].join('\n\n');

  const notificationSummary = `Your order has arrived! Inspect ${params.deviceTitle} within ${hours} hours and check Order Chat if anything needs attention.`;

  return {
    headline: ORDER_ARRIVAL_MESSAGE_HEADLINE,
    chatBody,
    notificationSummary,
  };
}
