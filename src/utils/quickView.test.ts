import test from 'node:test';
import assert from 'node:assert/strict';
import type { DeviceListing, ProductVariation, VendorStorefront } from '../types/marketplace';
import type { CampaignDto } from './apiClient';
import {
  createQuickViewRequestGuard,
  extractQuickViewSpecs,
  formatQuickViewConditionLabel,
  getQuickViewEligibilityError,
  getQuickViewFulfilmentInfo,
  resolveQuickViewCampaign,
  subscribeQuickViewAnalytics,
  trackQuickViewEvent,
} from './quickView';

function makeBaseListing(overrides: Partial<DeviceListing> = {}): DeviceListing {
  return {
    id: 'lst-test-1',
    category: 'phones',
    condition: 'Foreign-Used',
    title: 'iPhone 15 Pro 256GB Natural Titanium',
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    storage: '256GB',
    ram: '8GB',
    color: 'Natural Titanium',
    price: 1180000,
    cosmeticGrade: 'Grade A',
    batteryHealth: 94,
    images: ['/assets/images/test-phone.jpg'],
    sellerId: 'vnd-1',
    sellerName: 'Prime Mobile',
    sellerVerified: true,
    sellerRating: 4.9,
    sellerSalesCount: 42,
    foreignUsedStatus: 'Verified Foreign-Used',
    sourceCountry: 'United States',
    batchReference: 'B-1',
    simStatus: 'Unlocked (eSIM + Nano)',
    screenSize: '6.1-inch',
    processor: 'A17 Pro',
    imeiOrSerial: '****1234',
    disclosedFaults: [],
    conditionReport: {
      batteryHealth: 94,
      batteryReplaced: 'Original',
      screenOriginality: 'Original, verified',
      screenReplacementHistory: 'None',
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
    freeDeliveryEligible: false,
    status: 'Active',
    createdAt: '2026-01-01T00:00:00.000Z',
    views: 10,
    stockQuantity: 4,
    reservedQuantity: 1,
    availabilityType: 'ready_stock',
    ...overrides,
  };
}

test('extractQuickViewSpecs returns max 6 relevant specs for phones and omits empties', () => {
  const specs = extractQuickViewSpecs(makeBaseListing());
  assert.ok(specs.length <= 6 && specs.length >= 4);
  assert.equal(specs[0].label, 'Storage');
  assert.equal(specs[0].value, '256GB');
  assert.ok(specs.some((s) => s.label === 'Battery Health' && s.value === '94%'));

  const sparsePhone = makeBaseListing({
    storage: '',
    ram: undefined,
    simStatus: undefined,
    screenSize: undefined,
    processor: undefined,
    batteryHealth: undefined,
    conditionReport: {} as DeviceListing['conditionReport'],
  });
  const sparseSpecs = extractQuickViewSpecs(sparsePhone);
  assert.deepEqual(sparseSpecs, [{ label: 'Color', value: 'Natural Titanium' }]);
});

test('extractQuickViewSpecs tailors fields for laptops, cameras, gaming, tablets, smartwatches, audio', () => {
  const laptop = extractQuickViewSpecs(
    makeBaseListing({
      category: 'laptops',
      processor: 'Apple M3 Pro',
      ram: '18GB Unified',
      storage: '512GB SSD',
      screenSize: '14.2-inch',
      batteryCycleCount: 42,
      batteryCycleCountStatus: 'available',
    })
  );
  assert.ok(laptop.some((s) => s.label === 'Processor' && s.value === 'Apple M3 Pro'));
  assert.ok(laptop.some((s) => s.label === 'Battery Cycles' && s.value === '42'));
  assert.ok(!laptop.some((s) => s.label === 'SIM / Network'));

  const camera = extractQuickViewSpecs(
    makeBaseListing({
      category: 'cameras',
      cameraShutterCount: 4200,
      categoryAttributes: {
        sensorFormat: 'Full-Frame',
        megapixels: '33MP',
        lensMount: 'Sony E',
        lensIncluded: 'Body Only',
      },
    })
  );
  assert.ok(camera.some((s) => s.label === 'Sensor' && s.value === 'Full-Frame'));
  assert.ok(camera.some((s) => s.label === 'Shutter Count' && s.value === '4,200'));
  assert.ok(!camera.some((s) => s.label === 'SIM / Network'));

  const gaming = extractQuickViewSpecs(
    makeBaseListing({
      category: 'gaming',
      edition: 'Disc Edition',
      storage: '1TB SSD',
      categoryAttributes: { controllersIncluded: '1 DualSense' },
    })
  );
  assert.ok(gaming.some((s) => s.label === 'Edition' && s.value === 'Disc Edition'));
  assert.ok(gaming.some((s) => s.label === 'Controllers' && s.value === '1 DualSense'));

  const tablet = extractQuickViewSpecs(
    makeBaseListing({
      category: 'tablets',
      storage: '128GB',
      screenSize: '11-inch',
      isWifiOnly: true,
      simStatus: undefined,
    })
  );
  assert.ok(tablet.some((s) => s.label === 'Connectivity' && s.value === 'Wi-Fi Only'));

  const watch = extractQuickViewSpecs(
    makeBaseListing({
      category: 'smartwatches',
      caseSize: '45mm',
      connectivity: 'GPS + Cellular',
    })
  );
  assert.ok(watch.some((s) => s.label === 'Case Size' && s.value === '45mm'));

  const audio = extractQuickViewSpecs(
    makeBaseListing({
      category: 'audio',
      connectivity: 'Bluetooth 5.3',
      categoryAttributes: { noiseCancellation: 'Active Noise Cancellation', batteryLife: '30 hrs' },
    })
  );
  assert.ok(audio.some((s) => s.label === 'ANC' && s.value === 'Active Noise Cancellation'));
  assert.ok(audio.some((s) => s.label === 'Battery Life' && s.value === '30 hrs'));
});

test('preorder Quick View hides ready-stock count, uninspected claims, and discloses representative photos', () => {
  const preorder = makeBaseListing({
    availabilityType: 'preorder',
    batteryHealth: 95,
    preorderMeta: {
      sourcingCountry: 'United Kingdom',
      sourcingStatus: 'not_yet_ordered',
      estimatedDeliveryDaysMin: 10,
      estimatedDeliveryDaysMax: 16,
      photoKind: 'representative_model',
      conditionExpectation: 'Expected clean outer shell; QC completed after arrival.',
    },
  });

  const info = getQuickViewFulfilmentInfo(preorder);
  assert.equal(info.isPreorder, true);
  assert.equal(info.badgeLabel, 'PRE-ORDER');
  assert.equal(info.isNotYetInspected, true);
  assert.equal(info.availableStock, null);
  assert.equal(info.sourcingCountry, 'United Kingdom');
  assert.equal(info.deliveryEstimateLabel, 'Est. 10–16 days');
  assert.match(info.deliveryEstimateNotice || '', /not guaranteed/i);
  assert.equal(info.photoKindLabel, 'Representative model photo');

  const specs = extractQuickViewSpecs(preorder, undefined, { isPreorderNotYetInspected: true });
  assert.ok(!specs.some((s) => s.label === 'Battery Health'));

  const cond = formatQuickViewConditionLabel(preorder, undefined, true);
  assert.match(cond, /^Expected:/);
});

test('mixed-fulfilment variant overrides isolate ready stock vs preorder stock', () => {
  const listing = makeBaseListing({ availabilityType: 'ready_stock', stockQuantity: 5, reservedQuantity: 1 });
  const preorderVar = {
    id: 'var-po',
    color: 'Desert Titanium',
    storage: '512GB',
    grade: 'Grade A',
    price: 1550000,
    stockQuantity: 10,
    isAvailable: true,
    specs: { availabilityType: 'preorder' },
  } as ProductVariation;

  const readyInfo = getQuickViewFulfilmentInfo(listing, null);
  assert.equal(readyInfo.isPreorder, false);
  assert.equal(readyInfo.availableStock, 4);

  const poInfo = getQuickViewFulfilmentInfo(listing, preorderVar);
  assert.equal(poInfo.isPreorder, true);
  assert.equal(poInfo.availableStock, null);
});

test('resolveQuickViewCampaign suppresses expired, future, and inactive campaigns', () => {
  const listing = makeBaseListing();
  const baseCampaign: CampaignDto = {
    id: 'cmp-1',
    vendorId: 'vnd-1',
    title: 'Flash Deal',
    campaignType: 'flash_sale',
    discountType: 'percentage',
    discountValue: 10,
    status: 'active',
    fundingSource: 'vendor_funded',
    fundingShares: { vendorPct: 100, platformPct: 0 },
    eligibleListingIds: [listing.id],
    eligibleCategories: [],
    comboItems: [],
    promoCode: null,
    budgetNaira: 0,
    spentNaira: 0,
    maxUses: 0,
    usesCount: 0,
    perBuyerLimit: 1,
    minPurchaseQuantity: 1,
    cashbackPercent: 0,
    cashbackMaxNaira: 0,
    freeDeliveryThresholdNaira: 0,
    freeGiftListingId: null,
    referralRewardNaira: 0,
    termsSummary: '',
    editHistory: [],
    complaintCount: 0,
    fulfilmentIssueCount: 0,
    flagReason: null,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-12-31T23:59:59.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  assert.ok(resolveQuickViewCampaign(listing, [baseCampaign], Date.parse('2026-06-01T00:00:00.000Z')));
  assert.equal(resolveQuickViewCampaign(listing, [baseCampaign], Date.parse('2027-01-02T00:00:00.000Z')), null);
  assert.equal(
    resolveQuickViewCampaign(listing, [{ ...baseCampaign, status: 'ended' }], Date.parse('2026-06-01T00:00:00.000Z')),
    null
  );
  assert.equal(
    resolveQuickViewCampaign(listing, [{ ...baseCampaign, startsAt: '2026-07-01T00:00:00.000Z' }], Date.parse('2026-06-01T00:00:00.000Z')),
    null
  );
});

test('getQuickViewEligibilityError blocks unpublished, archived, sold, and suspended-vendor listings', () => {
  assert.equal(getQuickViewEligibilityError(makeBaseListing()), null);
  assert.ok(getQuickViewEligibilityError(makeBaseListing({ status: 'Draft' })));
  assert.ok(getQuickViewEligibilityError(makeBaseListing({ status: 'Archived' })));
  assert.ok(getQuickViewEligibilityError(makeBaseListing({ status: 'Sold' })));
  assert.ok(getQuickViewEligibilityError(makeBaseListing({ listingStatus: 'rejected' })));
  assert.ok(
    getQuickViewEligibilityError(makeBaseListing(), { isSuspended: true } as VendorStorefront)
  );
});

test('request guard invalidates stale requests and analytics emits non-PII events', () => {
  const guard = createQuickViewRequestGuard();
  const r1 = guard.begin();
  const r2 = guard.begin();
  assert.equal(r1.signal.aborted, true);
  assert.equal(guard.isCurrent(r1.seq), false);
  assert.equal(guard.isCurrent(r2.seq), true);
  guard.cancel();
  assert.equal(guard.isCurrent(r2.seq), false);

  const seen: string[] = [];
  const unsub = subscribeQuickViewAnalytics((evt) => {
    seen.push(evt.event);
    assert.equal(evt.listingId, 'lst-test-1');
    assert.equal('email' in evt, false);
    assert.equal('phone' in evt, false);
  });
  trackQuickViewEvent({
    event: 'quick_view_opened',
    listingId: 'lst-test-1',
    category: 'phones',
    fulfilmentType: 'preorder',
    entrySource: 'explore',
  });
  unsub();
  assert.deepEqual(seen, ['quick_view_opened']);
});
