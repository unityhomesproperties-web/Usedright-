import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoPopulatedCategorySpecs,
  lookupDeviceSpecifications,
} from './deviceSpecs';
import {
  ALL_16_ACCESSORY_TYPES,
  AUDIO_PRODUCT_TYPES,
  CAMERA_PRODUCT_TYPES,
  GAMING_PRODUCT_TYPES,
  inferListingSubcategory,
} from './taxonomyAndCompatibility';
import {
  BULK_ACCESSORY_TYPES,
  buildListingsFromBulkAccessories,
  validateBulkAccessoryRows,
  type BulkAccessoryRowDraft,
} from './vendorOperations';
import {
  applyCatalogToolbarFilters,
  doesCampaignMatchListing,
  isDealListing,
  type DealCampaignMatcher,
} from './marketplace';
import type { DeviceListing, VendorStorefront } from '../types/marketplace';

test('optional release year never fabricates 2024 or Verified Model Year and omits Release Date when blank', () => {
  const specs = lookupDeviceSpecifications({
    category: 'cameras',
    brand: 'Canon',
    model: 'Eis60',
    storage: '',
    color: 'Black',
  });
  assert.equal(specs.releaseDate, '');

  const autoSpecs = buildAutoPopulatedCategorySpecs({
    category: 'cameras',
    brand: 'Canon',
    model: 'Eis60',
  });
  assert.equal(autoSpecs['Release Date'], undefined);
  assert.ok(!Object.values(autoSpecs).some((v) => String(v).includes('Verified Model Year')));

  const withYear = buildAutoPopulatedCategorySpecs({
    category: 'cameras',
    brand: 'Canon',
    model: 'Eis60',
    modelYear: 2022,
  });
  assert.equal(withYear['Release Date'], '2022');
});

test('expanded taxonomy covers all required camera, audio, gaming, and 16 accessory types', () => {
  assert.equal(CAMERA_PRODUCT_TYPES.length, 9);
  assert.equal(AUDIO_PRODUCT_TYPES.length, 10);
  assert.equal(GAMING_PRODUCT_TYPES.length, 6);
  assert.equal(ALL_16_ACCESSORY_TYPES.length, 16);

  for (const typeName of ALL_16_ACCESSORY_TYPES) {
    assert.ok(
      BULK_ACCESSORY_TYPES.includes(typeName as any),
      `Expected BULK_ACCESSORY_TYPES to include "${typeName}"`
    );
  }

  assert.equal(
    inferListingSubcategory({
      category: 'gaming',
      brand: 'Sony',
      model: 'DualSense Wireless Controller',
      title: 'PS5 DualSense Controller',
    }),
    'Controllers'
  );
  assert.equal(
    inferListingSubcategory({
      category: 'cameras',
      brand: 'Canon',
      model: 'EOS R6 II',
      title: 'Canon Mirrorless Camera',
    }),
    'Mirrorless Camera'
  );
});

test('bulk accessories enforce 1–3 photos, omit forced release year, and route laptop accessories correctly', () => {
  const baseRow: BulkAccessoryRowDraft = {
    id: 'row-1',
    accessoryType: 'Power Banks',
    brand: 'Anker',
    title: 'MagGo 10K Qi2 Power Bank',
    compatibleModels: 'iPhone 15 / 16 series',
    price: 45000,
    stockQuantity: 4,
    condition: 'Foreign-Used',
    imageUrl: '',
    imageUrls: [],
  };

  const zeroPhotos = validateBulkAccessoryRows([baseRow]);
  assert.equal(zeroPhotos.valid, false);
  assert.ok(zeroPhotos.errors.some((e) => e.toLowerCase().includes('photo')));

  const fourPhotos = validateBulkAccessoryRows([
    {
      ...baseRow,
      imageUrls: ['/api/files/1', '/api/files/2', '/api/files/3', '/api/files/4'],
      imageUrl: '/api/files/1',
    },
  ]);
  assert.equal(fourPhotos.valid, false);

  const validRow: BulkAccessoryRowDraft = {
    ...baseRow,
    imageUrls: ['/api/files/1', '/api/files/2'],
    imageUrl: '/api/files/1',
    color: 'Black',
    description: 'Compact magnetic wireless power bank.',
  };
  const validResult = validateBulkAccessoryRows([validRow]);
  assert.equal(validResult.valid, true, JSON.stringify(validResult.errors));

  const laptopStandRow: BulkAccessoryRowDraft = {
    ...validRow,
    id: 'row-2',
    accessoryType: 'Laptop Sleeves & Bags',
    title: 'Aluminum Foldable Laptop Stand',
    compatibleModels: 'MacBook Pro / Windows laptops',
  };

  const mockVendor = {
    id: 'vendor-1',
    name: 'Test Vendor',
    state: 'Lagos State',
    verificationBadge: true,
    rating: 4.8,
    completedOrders: 12,
  } as VendorStorefront;

  const built = buildListingsFromBulkAccessories([validRow, laptopStandRow], mockVendor, 'ACC-TEST');
  assert.equal(built.length, 2);
  assert.equal(built[0].category, 'accessories');
  assert.equal(built[0].modelYear, undefined);
  assert.equal(built[0].yearMade, undefined);
  assert.deepEqual(built[0].images, ['/api/files/1', '/api/files/2']);
  assert.equal(built[1].category, 'computer_accessories');
  assert.equal(built[1].modelYear, undefined);
});

test('active holiday and vendor discount campaigns match listings in deals filters', () => {
  const listing = {
    id: 'dev-cam-101',
    sellerId: 'vendor-1',
    category: 'cameras',
    brand: 'Canon',
    model: 'Eis60',
    title: 'Canon Eis60 Mirrorless Kit',
    price: 420000,
    status: 'Active',
    condition: 'Foreign-Used',
    cosmeticGrade: 'Grade A',
    images: ['/api/files/cam-1'],
    sellerName: 'Lagos Camera Hub',
    sellerVerified: true,
    sellerRating: 4.9,
    sellerSalesCount: 20,
    foreignUsedStatus: 'Verified Foreign-Used',
    warrantyDays: 90,
    disclosedFaults: [],
    createdAt: new Date().toISOString(),
  } as unknown as DeviceListing;

  const holidayCampaign: DealCampaignMatcher = {
    campaignType: 'product_discount',
    status: 'active',
    discountType: 'percentage',
    discountValue: 12,
    vendorId: 'vendor-1',
    eligibleCategories: ['cameras'],
    eligibleListingIds: [],
  };

  const expiredCampaign: DealCampaignMatcher = {
    campaignType: 'flash_sale',
    status: 'ended',
    discountType: 'percentage',
    discountValue: 20,
    eligibleCategories: ['cameras'],
    eligibleListingIds: [],
  };

  assert.equal(isDealListing(listing), false);
  assert.equal(doesCampaignMatchListing(holidayCampaign, listing), true);
  assert.equal(doesCampaignMatchListing(expiredCampaign, listing), false);
  assert.equal(isDealListing(listing, [holidayCampaign]), true);
  assert.equal(isDealListing(listing, [expiredCampaign]), false);

  const defaultToolbar = {
    sortBy: 'recommended' as const,
    priceBucket: 'all' as const,
    brand: 'all',
    color: 'all',
    storage: 'all',
    grade: 'all' as const,
    condition: 'all' as const,
    locationState: 'all',
    warrantyFilter: 'all' as const,
    deliveryFilter: 'all' as const,
    dealsOnly: false,
  };

  const filtered = applyCatalogToolbarFilters(
    [listing],
    defaultToolbar,
    undefined,
    { dealsOnly: true },
    undefined,
    [holidayCampaign]
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'dev-cam-101');

  const withoutCampaigns = applyCatalogToolbarFilters(
    [listing],
    defaultToolbar,
    undefined,
    { dealsOnly: true },
    undefined,
    []
  );
  assert.equal(withoutCampaigns.length, 0);
});
