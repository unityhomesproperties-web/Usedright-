import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUYER_FEE_RATE,
  MAX_CHECKOUT_DELIVERY_FEE,
  MAX_CUSTOMER_FEE_NAIRA,
  MAX_VENDOR_FEE_NAIRA,
  MIN_CUSTOMER_FEE_NAIRA,
  MIN_VENDOR_FEE_NAIRA,
  SELLER_FEE_RATE,
  calculateBuyerServiceCharge,
  calculateCustomerServiceFeeKobo,
  calculateMultiVendorCheckoutQuote,
  calculateSellerServiceCharge,
  calculateVendorServiceFeeKobo,
} from './marketplace';
import {
  extractAppleRegionSuffix,
  isValidAppleHardwareModelNumber,
  maskSensitiveDeviceIdentifier,
  resolveDeviceRegionalVersion,
  sanitizeRegionalLabel,
} from './regionalVersion';
import {
  estimateReadingTimeMinutes,
  extractHeadingsFromEditorialHtml,
  isValidEditorialSlug,
  normalizeEditorialSlug,
  sanitizeEditorialHtml,
} from './editorialSanitizer';
import { resolveListingWarrantyDisplay } from './warranty';
import { selectHeroFeaturedGuides } from './heroGuides';
import { adminUpdatePlatformFees } from './transactionEngine';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog';
import type { DeviceListing, EditorialArticleDto, VendorStorefront } from '../types/marketplace';

test('Scope A vendor fee 0.5% (min ₦500, max ₦1,800) matches integer kobo fee schedule', () => {
  assert.equal(SELLER_FEE_RATE, 0.005);
  assert.equal(MIN_VENDOR_FEE_NAIRA, 500);
  assert.equal(MAX_VENDOR_FEE_NAIRA, 1800);

  const expected: Array<[number, number]> = [
    [10_000, 500],
    [50_000, 500],
    [100_000, 500],
    [200_000, 1000],
    [300_000, 1500],
    [360_000, 1800],
    [400_000, 1800],
    [500_000, 1800],
    [1_000_000, 1800],
  ];
  for (const [amount, fee] of expected) {
    assert.equal(
      calculateSellerServiceCharge(amount),
      fee,
      `Expected vendor fee for ₦${amount} to be ₦${fee}`
    );
  }
  const koboDetail = calculateVendorServiceFeeKobo({ eligibleSubtotalKobo: 100_000 * 100 });
  assert.equal(koboDetail.calculatedBeforeClampKobo, 50_000);
  assert.equal(koboDetail.feeKobo, 50_000);
  assert.equal(koboDetail.clampApplied, 'none');
  const minDetail = calculateVendorServiceFeeKobo({ eligibleSubtotalKobo: 20_000 * 100 });
  assert.equal(minDetail.calculatedBeforeClampKobo, 10_000);
  assert.equal(minDetail.feeKobo, 50_000);
  assert.equal(minDetail.clampApplied, 'min');
});

test('Scope A customer fee 0.3% (min ₦500, max ₦1,200) matches integer kobo fee schedule', () => {
  assert.equal(BUYER_FEE_RATE, 0.003);
  assert.equal(MIN_CUSTOMER_FEE_NAIRA, 500);
  assert.equal(MAX_CUSTOMER_FEE_NAIRA, 1200);

  const expected: Array<[number, number]> = [
    [10_000, 500],
    [50_000, 500],
    [100_000, 500],
    [166_667, 500],
    [200_000, 600],
    [300_000, 900],
    [400_000, 1200],
    [500_000, 1200],
    [1_000_000, 1200],
  ];
  for (const [amount, fee] of expected) {
    assert.equal(
      calculateBuyerServiceCharge(amount),
      fee,
      `Expected customer fee for ₦${amount} to be ₦${fee}`
    );
  }
  const maxDetail = calculateCustomerServiceFeeKobo({ eligibleSubtotalKobo: 500_000 * 100 });
  assert.equal(maxDetail.calculatedBeforeClampKobo, 150_000);
  assert.equal(maxDetail.feeKobo, 120_000);
  assert.equal(maxDetail.clampApplied, 'max');
});

test('Multi-vendor checkout applies customer ₦1,200 cap ONCE per parent order and vendor (min ₦500, max ₦1,800) separately per vendor sub-order', () => {
  const baseListing = (id: string, sellerId: string, price: number): DeviceListing =>
    ({
      id,
      category: 'phones',
      condition: 'Foreign-Used',
      title: `Phone ${id}`,
      brand: 'Apple',
      model: 'iPhone 15 Pro',
      color: 'Natural Titanium',
      price,
      cosmeticGrade: 'Grade A',
      images: ['/assets/images/iphone_15_natural_titanium_1794643998199.jpg'],
      sellerId,
      sellerName: `Vendor ${sellerId}`,
      sellerVerified: true,
      sellerRating: 4.9,
      sellerSalesCount: 10,
      foreignUsedStatus: 'Verified Foreign-Used',
      sourceCountry: 'US',
      batchReference: 'B-1',
      imeiOrSerial: '351111111119999',
      disclosedFaults: [],
      conditionReport: {} as DeviceListing['conditionReport'],
      repairHistory: [],
      warrantyDays: 90,
      warrantyPolicyNotes: '3 months',
      deliveryFee: 3000,
      freeDeliveryEligible: false,
      status: 'Active',
      createdAt: '2026-12-01T00:00:00Z',
      views: 0,
      stockQuantity: 3,
      totalStock: 3,
    }) as DeviceListing;

  const v1 = { id: 'v1', name: 'Vendor 1', vendorNumber: 'U-0001', rating: 4.9, verificationBadge: true } as VendorStorefront;
  const v2 = { id: 'v2', name: 'Vendor 2', vendorNumber: 'U-0002', rating: 4.8, verificationBadge: true } as VendorStorefront;

  const deliveryConfig = {
    fixedDeliveryFee: 3000,
    freePickupEnabled: true,
    supportedDeliveryStates: ['Lagos'],
    estimatedDeliveryWindow: '1-2 days',
    deliveryNotes: '',
    updatedAt: '2026-12-01T00:00:00Z',
    updatedBy: 'Admin',
  };

  const quote = calculateMultiVendorCheckoutQuote({
    cartItems: [
      { id: 'c1', listing: baseListing('l1', 'v1', 600_000), quantity: 1 },
      { id: 'c2', listing: baseListing('l2', 'v2', 600_000), quantity: 1 },
    ],
    deliveryMethod: 'usedright_delivery',
    vendors: [v1, v2],
    deliveryConfig,
  });

  // Subtotal = ₦1,200,000 -> customer fee MUST cap at ₦1,200 ONCE
  assert.equal(quote.subtotal, 1_200_000);
  assert.equal(quote.customer_platform_service_fee, 1200);
  assert.equal(quote.customerFeeKobo, 120_000);
  assert.equal(quote.customerFeeClampApplied, 'max');
  // Each vendor ₦600,000 -> 0.5% = ₦3,000 -> capped at ₦1,800 EACH
  assert.equal(quote.vendorGroups.length, 2);
  for (const grp of quote.vendorGroups) {
    assert.equal(grp.vendor_platform_service_fee, 1800);
    assert.equal(grp.vendorFeeClampApplied, 'max');
    assert.equal(grp.netVendorPayout, 598_200);
  }
  // Delivery fee capped at ₦3,500 total and excluded from fee base
  assert.equal(quote.deliveryFeeTotal, MAX_CHECKOUT_DELIVERY_FEE);
  assert.equal(quote.totalAmount, 1_200_000 + 1200 + 3500);

  // Mixed small vendor (₦50k -> ₦500 min) + large vendor (₦400k -> ₦1,800 max)
  const mixedQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [
      { id: 'c3', listing: baseListing('l3', 'v1', 50_000), quantity: 1 },
      { id: 'c4', listing: baseListing('l4', 'v2', 400_000), quantity: 1 },
    ],
    deliveryMethod: 'usedright_delivery',
    vendors: [v1, v2],
    deliveryConfig,
  });
  // Total merchandise ₦450,000 -> 0.3% = ₦1,350 -> capped at ₦1,200 once
  assert.equal(mixedQuote.customer_platform_service_fee, 1200);
  assert.equal(mixedQuote.vendorGroups.find((g) => g.vendorId === 'v1')?.vendor_platform_service_fee, 500);
  assert.equal(mixedQuote.vendorGroups.find((g) => g.vendorId === 'v1')?.vendorFeeClampApplied, 'min');
  assert.equal(mixedQuote.vendorGroups.find((g) => g.vendorId === 'v2')?.vendor_platform_service_fee, 1800);
  assert.equal(mixedQuote.vendorGroups.find((g) => g.vendorId === 'v2')?.vendorFeeClampApplied, 'max');
});

test('Regional version resolver accurately detects Apple suffixes, Samsung codes, and avoids false claims', () => {
  assert.equal(extractAppleRegionSuffix('MQ9T3LL/A'), 'LL/A');
  assert.equal(isValidAppleHardwareModelNumber('A2848'), true);
  assert.equal(isValidAppleHardwareModelNumber('invalid'), false);

  const usIphone = resolveDeviceRegionalVersion({
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    hardwareModelNumber: 'A2848',
    applePartNumber: 'MTQU3LL/A',
  });
  assert.equal(usIphone.isConfirmed, true);
  assert.equal(usIphone.regionCode, 'LL/A');
  assert.match(usIphone.label, /US Version/);

  const ukIphone = resolveDeviceRegionalVersion({
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    applePartNumber: 'MTQU3B/A',
  });
  assert.match(ukIphone.label, /UK Version/);

  const hkIphone = resolveDeviceRegionalVersion({
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    applePartNumber: 'MTQU3ZP/A',
  });
  assert.match(hkIphone.label, /Hong Kong Version/);

  const unknownIphone = resolveDeviceRegionalVersion({
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    applePartNumber: '',
  });
  assert.equal(unknownIphone.isConfirmed, false);
  assert.equal(unknownIphone.label, 'Region Not Confirmed');

  const samsungUs = resolveDeviceRegionalVersion({
    brand: 'Samsung',
    model: 'Galaxy S24 Ultra',
    hardwareModelNumber: 'SM-S928U1',
  });
  assert.equal(samsungUs.isConfirmed, true);
  assert.match(samsungUs.label, /US Version/);

  // Never allow "Made in USA"
  assert.equal(sanitizeRegionalLabel('Made in USA'), 'US Version');
  assert.equal(maskSensitiveDeviceIdentifier('358881112229944'), '***********9944');
});

test('Editorial HTML sanitizer strips XSS payloads and generates deterministic headings and reading time', () => {
  assert.equal(normalizeEditorialSlug(" How to Check iPhone LL/A vs B/A! "), 'how-to-check-iphone-ll-a-vs-b-a');
  assert.equal(isValidEditorialSlug('how-to-check-iphone-ll-a-vs-b-a'), true);
  assert.equal(isValidEditorialSlug('INVALID SLUG!'), false);

  const dirty = `
    <h2>Overview</h2>
    <p onclick="alert(1)">Buyers should verify <a href="javascript:alert(2)">bad link</a> and <a href="https://support.apple.com/en-ng">Apple Support</a>.</p>
    <script>window.__pwned = true;</script>
    <img src="https://urplug.app/assets/images/iphone_15_natural_titanium_1794643998199.jpg" onerror="alert(3)" />
    <h3>Battery Checks</h3>
    <p>Inspect battery health and cycle count carefully before checkout completion.</p>
  `;
  const clean = sanitizeEditorialHtml(dirty);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onclick'), false);
  assert.equal(clean.includes('onerror'), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.ok(clean.includes('id="overview"'));
  assert.ok(clean.includes('id="battery-checks"'));
  assert.ok(clean.includes('rel="noopener noreferrer"'));

  const toc = extractHeadingsFromEditorialHtml(clean);
  assert.deepEqual(toc, [
    { id: 'overview', text: 'Overview', level: 2 },
    { id: 'battery-checks', text: 'Battery Checks', level: 3 },
  ]);
  assert.ok(estimateReadingTimeMinutes(clean) >= 1);
});

test('Warranty display prefers explicit per-listing warrantyMonths when set while preserving vendor fallback', () => {
  const vendor = { id: 'v1', name: 'Prime Mobile Store', additionalWarrantyMonths: 3 } as VendorStorefront;
  const listingDefault = {
    id: 'l1',
    sellerId: 'v1',
    sellerName: 'Prime Mobile Store',
    warrantyDays: 90,
    disclosedFaults: [],
  } as unknown as DeviceListing;

  assert.equal(resolveListingWarrantyDisplay(listingDefault, vendor).durationMonths, 3);

  const listingZero = { ...listingDefault, warrantyMonths: 0 };
  assert.equal(resolveListingWarrantyDisplay(listingZero, vendor).durationMonths, 0);
  assert.equal(resolveListingWarrantyDisplay(listingZero, vendor).hasVendorWarranty, false);

  const listingTwelve = { ...listingDefault, warrantyMonths: 12 };
  assert.equal(resolveListingWarrantyDisplay(listingTwelve, vendor).durationMonths, 12);
});

test('selectHeroFeaturedGuides prioritizes 5 ordered published guides, ignores draft/archived, and tops up safely', () => {
  const makeGuide = (overrides: Partial<EditorialArticleDto>): EditorialArticleDto => ({
    id: overrides.id || 'g-1',
    slug: overrides.slug || 'guide-1',
    title: overrides.title || 'Guide 1',
    excerpt: 'Summary',
    contentHtml: '<p>Body</p>',
    tableOfContents: [],
    faqItems: [],
    citations: [],
    categoryId: 'cat-1',
    authorId: 'auth-1',
    tags: [],
    relatedCategorySlugs: [],
    relatedListingIds: [],
    featuredImage: '/assets/guides/iphone-region-codes.svg',
    featuredImageAlt: 'Alt text',
    readingTimeMinutes: 3,
    status: 'published',
    isFeatured: true,
    showOnHomepage: true,
    homepageOrder: 1,
    publishedAt: '2026-12-01T10:00:00Z',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...overrides,
  });

  const featured = [
    makeGuide({ id: 'g-draft', slug: 'draft', homepageOrder: 0, status: 'draft' }),
    makeGuide({ id: 'g-5', slug: 'guide-5', homepageOrder: 5 }),
    makeGuide({ id: 'g-2', slug: 'guide-2', homepageOrder: 2 }),
    makeGuide({ id: 'g-1', slug: 'guide-1', homepageOrder: 1 }),
    makeGuide({ id: 'g-4', slug: 'guide-4', homepageOrder: 4 }),
    makeGuide({ id: 'g-3', slug: 'guide-3', homepageOrder: 3 }),
    makeGuide({ id: 'g-6', slug: 'guide-6', homepageOrder: 6 }),
    makeGuide({ id: 'g-arch', slug: 'archived', homepageOrder: 0, status: 'archived' }),
  ];

  const selected5 = selectHeroFeaturedGuides(featured, [], 5);
  assert.deepEqual(
    selected5.map((a) => a.slug),
    ['guide-1', 'guide-2', 'guide-3', 'guide-4', 'guide-5']
  );

  // When fewer than 3 featured articles exist, top up cleanly from general published guides
  const sparseFeatured = [makeGuide({ id: 'g-1', slug: 'guide-1', homepageOrder: 1 })];
  const fallbackPool = [
    makeGuide({ id: 'g-1', slug: 'guide-1', homepageOrder: 1 }),
    makeGuide({ id: 'g-fb-1', slug: 'fallback-1', isFeatured: false, homepageOrder: 4, publishedAt: '2026-12-05T10:00:00Z' }),
    makeGuide({ id: 'g-fb-2', slug: 'fallback-2', isFeatured: false, homepageOrder: 5, publishedAt: '2026-12-04T10:00:00Z' }),
  ];
  const toppedUp = selectHeroFeaturedGuides(sparseFeatured, fallbackPool, 5);
  assert.deepEqual(
    toppedUp.map((a) => a.slug),
    ['guide-1', 'fallback-1', 'fallback-2']
  );

  // Zero published articles returns [] cleanly
  assert.deepEqual(
    selectHeroFeaturedGuides(
      [makeGuide({ id: 'd1', slug: 'd1', status: 'draft' })],
      [makeGuide({ id: 'a1', slug: 'a1', status: 'archived' })],
      5
    ),
    []
  );
});

test('Pre-payment checkout recalculates fees on post-discount eligible subtotal and preserves order fee snapshots across fee edits', () => {
  const listing = {
    id: 'l-disc',
    category: 'phones',
    condition: 'Foreign-Used',
    title: 'iPhone 13',
    brand: 'Apple',
    model: 'iPhone 13',
    color: 'Midnight',
    price: 200_000,
    cosmeticGrade: 'Grade A',
    images: ['/assets/images/iphone_15_natural_titanium_1794643998199.jpg'],
    sellerId: 'v1',
    sellerName: 'Vendor 1',
    sellerVerified: true,
    sellerRating: 4.9,
    sellerSalesCount: 5,
    foreignUsedStatus: 'Verified Foreign-Used',
    sourceCountry: 'US',
    batchReference: 'B-2',
    imeiOrSerial: '351111111118888',
    disclosedFaults: [],
    conditionReport: {} as DeviceListing['conditionReport'],
    repairHistory: [],
    warrantyDays: 90,
    warrantyPolicyNotes: '3 months',
    deliveryFee: 3000,
    freeDeliveryEligible: false,
    status: 'Active',
    createdAt: '2026-12-01T00:00:00Z',
    views: 0,
    stockQuantity: 2,
    totalStock: 2,
  } as DeviceListing;

  const deliveryConfig = {
    fixedDeliveryFee: 3000,
    freePickupEnabled: true,
    supportedDeliveryStates: ['Lagos'],
    estimatedDeliveryWindow: '1-2 days',
    deliveryNotes: '',
    updatedAt: '2026-12-01T00:00:00Z',
    updatedBy: 'Admin',
  };

  const fullQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'ci-1', listing, quantity: 1 }],
    deliveryMethod: 'usedright_delivery',
    vendors: [{ id: 'v1', name: 'Vendor 1', vendorNumber: 'U-0001', rating: 4.9, verificationBadge: true } as VendorStorefront],
    deliveryConfig,
  });
  assert.equal(fullQuote.eligibleSubtotalNaira, 200_000);
  assert.equal(fullQuote.customer_platform_service_fee, 600);
  assert.equal(fullQuote.vendorGroups[0].vendor_platform_service_fee, 1000);

  // Apply ₦10,000 eligible merchandise discount -> fee recalculates on ₦190,000 -> customer ₦570, vendor ₦950
  const discountedQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'ci-1', listing, quantity: 1 }],
    deliveryMethod: 'usedright_delivery',
    vendors: [{ id: 'v1', name: 'Vendor 1', vendorNumber: 'U-0001', rating: 4.9, verificationBadge: true } as VendorStorefront],
    deliveryConfig,
    vendorDiscountNaira: 10_000,
  });
  assert.equal(discountedQuote.eligibleSubtotalNaira, 190_000);
  assert.equal(discountedQuote.customer_platform_service_fee, 570);
  assert.equal(discountedQuote.vendorGroups[0].vendor_platform_service_fee, 950);

  // Updating platform fees retroactively NEVER alters existing order snapshots and writes audit log
  const initialState = createInitialMarketplaceState();
  const existingOrder = initialState.orders[0];
  const prevCustomerFee = existingOrder.customer_platform_service_fee;
  const prevVendorFee = existingOrder.vendor_platform_service_fee;

  const updated = adminUpdatePlatformFees(initialState, {
    customerFeeRate: 0.002,
    customerFeeMinNaira: 500,
    customerFeeCapNaira: 1000,
    vendorFeeRate: 0.004,
    vendorFeeMinNaira: 500,
    vendorFeeCapNaira: 1500,
    reason: 'Seasonal promo fee adjustment within bounds',
    adminName: 'Super Admin',
  });
  assert.deepEqual(updated.errors, []);
  assert.equal(updated.state.orders[0].customer_platform_service_fee, prevCustomerFee);
  assert.equal(updated.state.orders[0].vendor_platform_service_fee, prevVendorFee);
  assert.ok((updated.state.feeAuditLog?.length || 0) > (initialState.feeAuditLog?.length || 0));
});

