import test from 'node:test';
import assert from 'node:assert/strict';
import type { DeviceListing, ProductVariation } from '../types/marketplace';
import {
  applyVariantAxisSelection,
  formatVariationAttributesSummary,
  getActiveVariantAxes,
  getInitialVariantSelection,
  getListingStartingPrice,
  getVariationAvailableStock,
  resolveCategoryVariantSelection,
  resolveColorGalleryImages,
} from './productConfig';
import { generateReviewedCombinationDrafts } from './vendorBulk';
import { RICH_NIGERIAN_CATALOG_ITEMS } from '../data/richNigerianCatalog';

function makePhoneListing(variations: ProductVariation[]): DeviceListing {
  return {
    id: 'test-phone-1',
    category: 'phones',
    condition: 'Foreign-Used',
    title: 'Apple iPhone 14 Pro',
    brand: 'Apple',
    model: 'iPhone 14 Pro',
    color: 'Deep Purple',
    storage: '128GB',
    price: 720000,
    cosmeticGrade: 'Grade A',
    images: ['/img/general-purple.jpg'],
    colorImages: {
      'Deep Purple': ['/img/purple-1.jpg', '/img/purple-2.jpg'],
      Silver: ['/img/silver-1.jpg'],
    },
    sellerId: 'vendor-1',
    sellerName: 'Test Vendor',
    sellerVerified: true,
    sellerRating: 4.9,
    sellerSalesCount: 50,
    foreignUsedStatus: 'Verified Foreign-Used',
    sourceCountry: 'United States',
    batchReference: 'US-2026-01',
    imeiOrSerial: '350000000001',
    disclosedFaults: [],
    conditionReport: {
      batteryHealth: 91,
      batteryReplaced: 'Original',
      screenOriginality: 'Original, verified',
      screenReplacementHistory: 'Original',
      faceIdOrFingerprint: 'Working',
      frontCamera: 'Working',
      rearCamera: 'Working',
      speakers: 'Working',
      microphone: 'Working',
      chargingPort: 'Working',
      wifi: 'Working',
      bluetooth: 'Working',
      simFunctionality: 'Working',
      networkLockStatus: 'Unlocked',
      icloudOrGoogleLock: 'Clean & Removed',
      mdmStatus: 'No MDM / Clean',
      imeiVerificationStatus: 'Verified Clean',
      otherRepairsNotes: '',
    },
    repairHistory: [],
    warrantyDays: 30,
    warrantyPolicyNotes: '30-day warranty',
    deliveryFee: 5000,
    freeDeliveryEligible: true,
    status: 'Active',
    createdAt: '2026-10-01',
    views: 10,
    variations,
  };
}

test('Category variant profiles adapt axes per product category without phone leakage', () => {
  const laptopListing = {
    ...makePhoneListing([
      {
        id: 'lap-1',
        color: 'Space Gray',
        ram: '16GB',
        storage: '512GB SSD',
        processor: 'Apple M2 Pro',
        screenSize: '14.2-inch',
        grade: 'Grade A',
        price: 1150000,
        stockQuantity: 2,
        isAvailable: true,
      },
      {
        id: 'lap-2',
        color: 'Silver',
        ram: '32GB',
        storage: '1TB SSD',
        processor: 'Apple M2 Max',
        screenSize: '16.2-inch',
        grade: 'Grade B',
        price: 1450000,
        stockQuantity: 1,
        isAvailable: true,
      },
    ]),
    category: 'laptops' as const,
  };
  const laptopKeys = getActiveVariantAxes(laptopListing, laptopListing.variations!).map((a) => a.key);
  assert.deepEqual(laptopKeys, ['color', 'ram', 'storage', 'processor', 'screenSize', 'grade']);

  const watchListing = {
    ...makePhoneListing([
      {
        id: 'watch-1',
        color: 'Natural Titanium',
        caseSize: '49mm',
        bandSize: 'M/L',
        connectivity: 'GPS + Cellular',
        grade: 'Grade A',
        price: 490000,
        stockQuantity: 2,
        isAvailable: true,
      },
      {
        id: 'watch-2',
        color: 'Black Titanium',
        caseSize: '45mm',
        bandSize: 'S/M',
        connectivity: 'GPS Only',
        grade: 'Grade B',
        price: 390000,
        stockQuantity: 1,
        isAvailable: true,
      },
    ]),
    category: 'smartwatches' as const,
  };
  const watchKeys = getActiveVariantAxes(watchListing, watchListing.variations!).map((a) => a.key);
  assert.equal(watchKeys.includes('storage'), false, 'Smartwatches must never show phone storage');
  assert.deepEqual(watchKeys, ['color', 'caseSize', 'bandSize', 'connectivity', 'grade']);

  const audioListing = {
    ...makePhoneListing([
      {
        id: 'aud-1',
        color: 'White',
        edition: 'USB-C MagSafe Case',
        connectivity: 'Bluetooth 5.3',
        grade: 'Grade A',
        price: 195000,
        stockQuantity: 3,
        isAvailable: true,
      },
    ]),
    category: 'audio' as const,
  };
  const audioKeys = getActiveVariantAxes(audioListing, audioListing.variations!).map((a) => a.key);
  assert.deepEqual(audioKeys, ['color', 'edition', 'grade']);
});

test('Dynamic sold-out isolation & starting price recalculation exclude sold-out or disabled variants', () => {
  const variations: ProductVariation[] = [
    {
      id: 'v-purple-128-c',
      color: 'Deep Purple',
      storage: '128GB',
      grade: 'Grade C',
      price: 620000,
      stockQuantity: 0,
      isAvailable: false,
    },
    {
      id: 'v-purple-128-a',
      color: 'Deep Purple',
      storage: '128GB',
      grade: 'Grade A',
      price: 780000,
      stockQuantity: 2,
      reservedQuantity: 1,
      isAvailable: true,
    },
    {
      id: 'v-silver-256-b',
      color: 'Silver',
      storage: '256GB',
      grade: 'Grade B',
      price: 740000,
      stockQuantity: 3,
      isAvailable: true,
    },
    {
      id: 'v-disabled-cheap',
      color: 'Space Black',
      storage: '128GB',
      grade: 'Grade C',
      price: 490000,
      stockQuantity: 5,
      disabled: true,
      isAvailable: false,
    },
  ];

  const listing = makePhoneListing(variations);
  const summary = getListingStartingPrice(listing);

  // Cheapest available in-stock enabled option is Silver 256GB Grade B at ₦740,000
  assert.equal(summary.price, 740000);
  assert.equal(summary.hasInStockVariations, true);
  // Available stock: 0 + (2 - 1 reserved) + 3 + 0(disabled) = 4
  assert.equal(summary.totalVariationStock, 4);
  assert.equal(getVariationAvailableStock(variations[1]), 1);
  assert.equal(getVariationAvailableStock(variations[3]), 0);
});

test('Zero silent substitution clears incompatible downstream axes and blocks purchase until completed', () => {
  const variations: ProductVariation[] = [
    {
      id: 'v-purple-128-a',
      color: 'Deep Purple',
      storage: '128GB',
      grade: 'Grade A',
      price: 760000,
      stockQuantity: 2,
      isAvailable: true,
    },
    {
      id: 'v-silver-128-a',
      color: 'Silver',
      storage: '128GB',
      grade: 'Grade A',
      price: 770000,
      stockQuantity: 0,
      isAvailable: false,
    },
    {
      id: 'v-silver-256-b',
      color: 'Silver',
      storage: '256GB',
      grade: 'Grade B',
      price: 810000,
      stockQuantity: 2,
      isAvailable: true,
    },
  ];
  const listing = makePhoneListing(variations);
  const initial = getInitialVariantSelection(listing, variations);
  assert.equal(initial.variationId, 'v-purple-128-a');

  // Switch colour from Deep Purple -> Silver while 128GB & Grade A were selected.
  // Silver 128GB Grade A is sold out! Only Silver 256GB Grade B is in stock.
  const switched = applyVariantAxisSelection(listing, variations, initial, 'color', 'Silver');
  assert.equal(switched.selection.color, 'Silver');
  assert.equal(switched.selection.storage, undefined, 'Invalid storage 128GB must clear');
  assert.equal(switched.selection.grade, undefined, 'Invalid grade Grade A must clear');
  assert.equal(switched.selection.variationId, undefined, 'Must not silently bind another SKU');
  assert.ok(switched.notice && switched.notice.includes('unavailable for Silver'));

  const resolvedPartial = resolveCategoryVariantSelection(
    listing,
    variations,
    switched.selection,
    switched.notice
  );
  assert.equal(resolvedPartial.isSelectionComplete, false);
  assert.equal(resolvedPartial.isPurchaseAllowed, false);
  assert.ok(resolvedPartial.missingAxes.length >= 2);
});

test('resolveColorGalleryImages switches strictly per colour and flags missing colour galleries honestly', () => {
  const listing = makePhoneListing([
    {
      id: 'v-1',
      color: 'Deep Purple',
      storage: '128GB',
      grade: 'Grade A',
      price: 760000,
      stockQuantity: 1,
      isAvailable: true,
    },
    {
      id: 'v-2',
      color: 'Silver',
      storage: '128GB',
      grade: 'Grade A',
      price: 760000,
      stockQuantity: 1,
      isAvailable: true,
    },
    {
      id: 'v-3',
      color: 'Gold',
      storage: '128GB',
      grade: 'Grade A',
      price: 760000,
      stockQuantity: 1,
      isAvailable: true,
    },
  ]);

  const silverGallery = resolveColorGalleryImages(listing, listing.variations!, 'Silver');
  assert.equal(silverGallery.hasDedicatedColorImages, true);
  assert.deepEqual(silverGallery.images, ['/img/silver-1.jpg']);

  const goldGallery = resolveColorGalleryImages(listing, listing.variations!, 'Gold');
  assert.equal(goldGallery.hasDedicatedColorImages, false);
  assert.ok(goldGallery.fallbackReason?.includes('did not upload colour-specific photos'));
});

test('Customer variant summary uses customer-friendly labels without raw Grade A/B/C codes', () => {
  const summary = formatVariationAttributesSummary(
    {
      color: 'Space Gray',
      ram: '16GB',
      storage: '512GB SSD',
      grade: 'Grade B',
    },
    'laptops'
  );
  assert.equal(summary.includes('Grade B'), false);
  assert.ok(summary.includes('Very Good'));
  assert.ok(summary.includes('16GB RAM'));
  assert.ok(summary.includes('512GB SSD'));
});

test('Controlled vendor combination generator initializes rows with 0 stock until reviewed', () => {
  const drafts = generateReviewedCombinationDrafts({
    category: 'smartwatches',
    colors: ['Natural Titanium', 'Black Titanium'],
    secondaryOptions: ['49mm', '45mm'],
    grades: ['Grade A', 'Grade B'],
    basePrice: 450000,
  });
  assert.equal(drafts.length, 8);
  assert.equal(
    drafts.every((d) => d.stockQuantity === 0),
    true,
    'Generated matrix combinations must start at 0 stock to prevent accidental blind publishing'
  );
  assert.equal(drafts[0].caseSize, '49mm');
  assert.equal(drafts[0].storage, '');
});

test('iPhone 16 Pre-Owned Demo has 45 variants, exact pricing matrix, 5 inspectable sold-out combos, and colour galleries', () => {
  const ip16 = RICH_NIGERIAN_CATALOG_ITEMS.find((l) => l.id === 'ur-demo-iphone-16');
  assert.ok(ip16, 'ur-demo-iphone-16 listing must exist');
  assert.equal(ip16.allowSoldOutSelection, true);
  assert.equal(ip16.variations?.length, 45);

  const colors = ['Black', 'White', 'Pink', 'Teal', 'Ultramarine'];
  const expectedPrices: Record<string, Record<string, number>> = {
    '128GB': { 'Grade A': 500000, 'Grade B': 480000, 'Grade C': 455000 },
    '256GB': { 'Grade A': 580000, 'Grade B': 555000, 'Grade C': 530000 },
    '512GB': { 'Grade A': 680000, 'Grade B': 650000, 'Grade C': 620000 },
  };

  for (const color of colors) {
    const gallery = resolveColorGalleryImages(ip16, ip16.variations!, color);
    assert.equal(gallery.hasDedicatedColorImages, true);
    assert.equal(gallery.images.length, 3);
    assert.ok(gallery.images[0].includes(`iphone_16_${color.toLowerCase()}.jpg`));

    for (const [storage, gradeMap] of Object.entries(expectedPrices)) {
      for (const [grade, expectedPrice] of Object.entries(gradeMap)) {
        const foundVariant: ProductVariation | undefined = ip16.variations!.find(
          (v) => v.color === color && v.storage === storage && v.grade === grade
        );
        assert.ok(foundVariant, `Missing variation ${color} ${storage} ${grade}`);
        assert.equal(foundVariant.price, expectedPrice);
      }
    }
  }

  const soldOut = ip16.variations!.filter((v) => !v.isAvailable || v.stockQuantity <= 0);
  assert.equal(soldOut.length, 5);

  // Selecting sold-out Black 128GB Grade A keeps axes intact and disables purchase
  const initial = getInitialVariantSelection(ip16, ip16.variations!);
  let step = applyVariantAxisSelection(ip16, ip16.variations!, initial, 'color', 'Black');
  step = applyVariantAxisSelection(ip16, ip16.variations!, step.selection, 'storage', '128GB');
  step = applyVariantAxisSelection(ip16, ip16.variations!, step.selection, 'grade', 'Grade A');
  const resolvedSoldOut = resolveCategoryVariantSelection(ip16, ip16.variations!, step.selection);
  assert.equal(resolvedSoldOut.isSelectionComplete, true);
  assert.equal(resolvedSoldOut.isPurchaseAllowed, false);
  assert.equal(resolvedSoldOut.matchedVariation?.stockQuantity, 0);

  // Good (Grade C) 256GB discloses Screen replaced (tested) with Face ID Working
  let good256 = applyVariantAxisSelection(ip16, ip16.variations!, initial, 'color', 'Teal');
  good256 = applyVariantAxisSelection(ip16, ip16.variations!, good256.selection, 'storage', '256GB');
  good256 = applyVariantAxisSelection(ip16, ip16.variations!, good256.selection, 'grade', 'Grade C');
  const resolvedGood256 = resolveCategoryVariantSelection(ip16, ip16.variations!, good256.selection);
  assert.equal(resolvedGood256.isPurchaseAllowed, true);
  assert.equal(resolvedGood256.matchedVariation?.price, 530000);
  assert.equal(resolvedGood256.matchedVariation?.screenReplaced, true);
  assert.equal(resolvedGood256.matchedUnit?.faceIdStatus, 'Working');
  assert.ok(resolvedGood256.matchedUnit?.disclosedIssues.some((i) => /screen replaced/i.test(i.label)));
});

test('3-item Apple Bundle enforces category-aware spec isolation without IMEI/SIM bleed', () => {
  const bundle = RICH_NIGERIAN_CATALOG_ITEMS.find((l) => l.id === 'ur-bundle-ip15pm-ultra-airpods');
  assert.ok(bundle?.bundleItems);
  assert.equal(bundle.bundleItems.length, 3);

  const phoneItem = bundle.bundleItems[0];
  const watchItem = bundle.bundleItems[1];
  const audioItem = bundle.bundleItems[2];

  assert.equal(phoneItem.category, 'phones');
  assert.equal(watchItem.category, 'smartwatches');
  assert.equal(audioItem.category, 'audio');

  const watchText = JSON.stringify(watchItem.specs || {});
  assert.equal(/imei|face id|physical sim/i.test(watchText), false);
  const audioText = JSON.stringify(audioItem.specs || {});
  assert.equal(/imei|face id|cellular|sim/i.test(audioText), false);
});

