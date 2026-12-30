import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateMultiVendorCheckoutQuote,
  PREORDER_FEE_CONFIG_VERSION,
} from '../utils/marketplace';
import {
  APPROVED_PREORDER_FEE_CONFIG,
  estimatePreorderProposedFees,
  PREORDER_VENDOR_FEE_MAX_NAIRA,
  PREORDER_VENDOR_FEE_MIN_NAIRA,
} from '../utils/preorderEngine';
import { createOrderWarrantySnapshot } from '../utils/warranty';
import { INITIAL_POLICIES, VENDOR_REGISTRATION_DECLARATIONS } from '../data/policiesCatalog';
import { CORE_LEGAL_DOCUMENT_SEEDS } from './legalDocuments';
import { ARTICLES_SEED } from '../db/editorialSeed';
import type { CartItem, DeviceListing, VendorStorefront } from '../types/marketplace';

function makeListing(
  overrides: Partial<DeviceListing> & {
    id: string;
    vendorId: string;
    price: number;
    availabilityType?: 'ready_stock' | 'preorder';
  }
): DeviceListing {
  return {
    title: `Test Device ${overrides.id}`,
    brand: 'Apple',
    category: 'phones',
    model: 'iPhone 15',
    storage: '256GB',
    ram: '6GB',
    color: 'Black',
    conditionGrade: 'Excellent',
    batteryHealth: 95,
    simStatus: 'Unlocked',
    images: ['/assets/urplug-icon-192.png'],
    description: 'Clean test device',
    inStock: true,
    stockCount: 5,
    warrantyMonths: 3,
    sellerId: overrides.vendorId,
    sellerName: `Vendor ${overrides.vendorId}`,
    sellerState: 'Lagos State',
    sellerRating: 4.8,
    sellerVerified: true,
    ...overrides,
  } as DeviceListing;
}

function makeVendor(overrides: Partial<VendorStorefront> & { id: string }): VendorStorefront {
  return {
    name: `Vendor ${overrides.id}`,
    businessName: `Vendor ${overrides.id}`,
    vendorNumber: `UR-VND-${overrides.id.slice(-3).toUpperCase()}`,
    location: 'Ikeja, Lagos',
    state: 'Lagos State',
    isVerified: true,
    operatingModel: 'hybrid',
    preorderEnabled: true,
    ...overrides,
  } as VendorStorefront;
}

test('1. Ready for Delivery vendor fee enforces 0.5%, min ₦500, max ₦1,800 and customer fee 0.3% (₦500–₦1,200)', () => {
  const vendor = makeVendor({ id: 'v-r4d', operatingModel: 'ready_stock', preorderEnabled: false });

  // Low price hits min clamp: 0.5% of ₦50,000 = ₦250 → ₦500; customer 0.3% = ₦150 → ₦500
  const lowListing = makeListing({ id: 'l-r4d-low', vendorId: vendor.id, price: 50_000, availabilityType: 'ready_stock' });
  const lowQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'c1', listing: lowListing, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [lowListing],
    vendors: [vendor],
  });
  assert.equal(lowQuote.vendorGroups[0].vendor_platform_service_fee, 500);
  assert.equal(lowQuote.vendorGroups[0].feeScheduleId, 'r4d-vendor-fee');
  assert.equal(lowQuote.customer_platform_service_fee, 500);

  // Mid price hits rate: 0.5% of ₦200,000 = ₦1,000; customer 0.3% = ₦600
  const midListing = makeListing({ id: 'l-r4d-mid', vendorId: vendor.id, price: 200_000, availabilityType: 'ready_stock' });
  const midQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'c2', listing: midListing, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [midListing],
    vendors: [vendor],
  });
  assert.equal(midQuote.vendorGroups[0].vendor_platform_service_fee, 1_000);
  assert.equal(midQuote.customer_platform_service_fee, 600);

  // High price hits max cap: 0.5% of ₦1,000,000 = ₦5,000 → ₦1,800; customer 0.3% = ₦3,000 → ₦1,200
  const highListing = makeListing({ id: 'l-r4d-high', vendorId: vendor.id, price: 1_000_000, availabilityType: 'ready_stock' });
  const highQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'c3', listing: highListing, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [highListing],
    vendors: [vendor],
  });
  assert.equal(highQuote.vendorGroups[0].vendor_platform_service_fee, 1_800);
  assert.equal(highQuote.customer_platform_service_fee, 1_200);
});

test('2. Pre-order vendor fee enforces 0.5%, min ₦1,500, absolute max ₦3,000 and customer fee 1.5% (₦800–₦2,000)', () => {
  const vendor = makeVendor({ id: 'v-po', operatingModel: 'preorder_only', preorderEnabled: true });

  // Low price hits min clamp: 0.5% of ₦100,000 = ₦500 → ₦1,500; customer 1.5% = ₦1,500 (within ₦800–₦2,000)
  const lowPo = makeListing({ id: 'l-po-low', vendorId: vendor.id, price: 100_000, availabilityType: 'preorder' });
  const lowQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'p1', listing: lowPo, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [lowPo],
    vendors: [vendor],
  });
  assert.equal(lowQuote.vendorGroups[0].vendor_platform_service_fee, 1_500);
  assert.equal(lowQuote.vendorGroups[0].feeScheduleId, 'preorder-vendor-fee');
  assert.equal(lowQuote.vendorGroups[0].feeScheduleVersion, PREORDER_FEE_CONFIG_VERSION);
  assert.equal(lowQuote.customer_platform_service_fee, 1_500);

  // Mid price hits rate: 0.5% of ₦400,000 = ₦2,000; customer 1.5% = ₦6,000 → ₦2,000
  const midPo = makeListing({ id: 'l-po-mid', vendorId: vendor.id, price: 400_000, availabilityType: 'preorder' });
  const midQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'p2', listing: midPo, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [midPo],
    vendors: [vendor],
  });
  assert.equal(midQuote.vendorGroups[0].vendor_platform_service_fee, 2_000);
  assert.equal(midQuote.customer_platform_service_fee, 2_000);

  // Very high price hits absolute max ₦3,000 even at ₦10,000,000
  const hugePo = makeListing({ id: 'l-po-huge', vendorId: vendor.id, price: 10_000_000, availabilityType: 'preorder' });
  const hugeQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'p3', listing: hugePo, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [hugePo],
    vendors: [vendor],
    preorderFeeConfig: { vendorFeeMaxNaira: 99_999 }, // Attempted override above ₦3,000 must still clamp!
  });
  assert.equal(hugeQuote.vendorGroups[0].vendor_platform_service_fee, 3_000);
  assert.equal(hugeQuote.customer_platform_service_fee, 2_000);

  // Very small preorder hits customer min ₦800
  const tinyPo = makeListing({ id: 'l-po-tiny', vendorId: vendor.id, price: 20_000, availabilityType: 'preorder' });
  const tinyQuote = calculateMultiVendorCheckoutQuote({
    cartItems: [{ id: 'p4', listing: tinyPo, quantity: 1 } as CartItem],
    deliveryMethod: 'physical_pickup',
    listings: [tinyPo],
    vendors: [vendor],
  });
  assert.equal(tinyQuote.vendorGroups[0].vendor_platform_service_fee, 1_500);
  assert.equal(tinyQuote.customer_platform_service_fee, 800);

  // Helper hard cap verification
  const preview = estimatePreorderProposedFees(5_000_000, {
    ...APPROVED_PREORDER_FEE_CONFIG,
    vendorFeeMaxNaira: 10_000,
  });
  assert.equal(preview.vendorFeeNaira, PREORDER_VENDOR_FEE_MAX_NAIRA);
  assert.equal(PREORDER_VENDOR_FEE_MIN_NAIRA, 1_500);
  assert.equal(PREORDER_VENDOR_FEE_MAX_NAIRA, 3_000);
});

test('3. Hybrid vendor mixed cart prices each product line by its own fulfilment model', () => {
  const hybridVendor = makeVendor({ id: 'v-hybrid', operatingModel: 'hybrid', preorderEnabled: true });
  const r4dItem = makeListing({ id: 'l-h-r4d', vendorId: hybridVendor.id, price: 1_000_000, availabilityType: 'ready_stock' });
  const poItem = makeListing({ id: 'l-h-po', vendorId: hybridVendor.id, price: 1_000_000, availabilityType: 'preorder' });

  const quote = calculateMultiVendorCheckoutQuote({
    cartItems: [
      { id: 'hc1', listing: r4dItem, quantity: 1 } as CartItem,
      { id: 'hc2', listing: poItem, quantity: 1 } as CartItem,
    ],
    deliveryMethod: 'physical_pickup',
    listings: [r4dItem, poItem],
    vendors: [hybridVendor],
  });

  assert.equal(quote.vendorGroups.length, 2, 'Hybrid vendor cart must split into separate R4D and Pre-order shipment groups');
  const r4dGroup = quote.vendorGroups.find((g) => g.fulfillmentType !== 'preorder');
  const poGroup = quote.vendorGroups.find((g) => g.fulfillmentType === 'preorder');
  assert.ok(r4dGroup && poGroup);
  assert.equal(r4dGroup.feeScheduleId, 'r4d-vendor-fee');
  assert.equal(r4dGroup.vendor_platform_service_fee, 1_800);
  assert.equal(poGroup.feeScheduleId, 'preorder-vendor-fee');
  assert.equal(poGroup.vendor_platform_service_fee, 3_000);
  // Customer fee: R4D ₦1,200 + Pre-order ₦2,000 = ₦3,200
  assert.equal(quote.customer_platform_service_fee, 3_200);
});

test('4. Return policy snapshot, legal CMS drafts, policies catalog, and blog articles reflect updated rules', () => {
  const sampleListing = makeListing({ id: 'l-snap', vendorId: 'v-snap', price: 250_000 });
  const sampleVendor = makeVendor({ id: 'v-snap' });
  const snap = createOrderWarrantySnapshot({
    orderId: 'ord-test-snap',
    orderNumber: 'UP-TEST-001',
    listing: sampleListing,
    vendor: sampleVendor,
  });
  assert.equal(snap.returnPolicy30DaySnapshot?.voluntaryGoodwillVendorSharePercent, 100);

  const policySlugs = new Set(CORE_LEGAL_DOCUMENT_SEEDS.map((s) => s.slug));
  for (const required of [
    'customer-terms-and-conditions',
    'vendor-agreement',
    'privacy-policy',
    'returns-and-refund-policy',
    'warranty-policy',
    'delivery-and-shipping-policy',
    'cancellation-policy',
    'dispute-resolution-policy',
    'payment-and-service-fee-policy',
    'customer-preorder-policy',
    'vendor-preorder-agreement',
  ]) {
    assert.ok(policySlugs.has(required), `Missing legal seed slug: ${required}`);
  }

  const vendorDeclsJoined = VENDOR_REGISTRATION_DECLARATIONS.join(' ');
  assert.ok(vendorDeclsJoined.includes('100% of return delivery'), 'Declarations must state 100% vendor return delivery');
  assert.ok(vendorDeclsJoined.includes('₦1,500'), 'Declarations must mention Pre-order vendor min ₦1,500');
  assert.ok(vendorDeclsJoined.includes('₦3,000'), 'Declarations must mention Pre-order vendor max ₦3,000');

  const policiesText = JSON.stringify(INITIAL_POLICIES);
  assert.ok(!policiesText.includes('50% vendor goodwill'), 'No stale 50% vendor goodwill text allowed in INITIAL_POLICIES');

  // Unique slugs and at least 14 new/updated educational guides present
  const slugs = new Set(ARTICLES_SEED.map((a) => a.slug));
  assert.equal(slugs.size, ARTICLES_SEED.length, 'Editorial article slugs must be unique');
  for (const requiredArticleId of [
    'art-verified-vendors-and-fees-explained',
    'art-understanding-urplug-preorders',
    'art-ready-for-delivery-vs-preorder',
    'art-how-to-buy-preorder-safely',
    'art-what-sourcing-country-means',
    'art-estimated-delivery-window-guide',
    'art-nigerian-domestic-delivery-fees-explained',
    'art-full-cost-before-payment',
    'art-return-policy-mismatch-guide',
    'art-who-pays-return-delivery',
    'art-condition-grades-and-warranties',
    'art-track-and-manage-preorder',
    'art-vendor-guide-to-preorders',
    'art-vendor-service-fees-explained',
    'art-vendor-configure-nigerian-dispatch',
    'art-delayed-or-unfulfilled-preorders',
  ]) {
    assert.ok(ARTICLES_SEED.some((a) => a.id === requiredArticleId), `Missing article: ${requiredArticleId}`);
  }
});

test('5. Firebase usage strictly excludes Firestore, Realtime Database, and Firebase Storage', () => {
  const disallowed = /from\s+['"](?:firebase\/firestore|firebase\/database|firebase\/storage|firebase-admin\/firestore|firebase-admin\/database|firebase-admin\/storage)['"]/;
  const scanDir = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        scanDir(full);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
        const content = fs.readFileSync(full, 'utf8');
        assert.ok(!disallowed.test(content), `Disallowed Firebase product import found in ${full}`);
      }
    }
  };
  scanDir('src');
});
