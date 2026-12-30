import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORY_ATTRIBUTE_SCHEMAS,
  expandMarketplaceSearchQuery,
  formatCameraKitLabel,
  formatGameFormatBadge,
  formatShutterCountBadge,
  getAdaptiveFilterKeysForCategory,
  getCategoryAttributeSchema,
  validateCategoryAttributes,
} from './categorySchemas.ts';
import {
  PROPOSED_PREORDER_FEE_CONFIG,
  canVendorPublishPreorder,
  estimatePreorderProposedFees,
  partitionCartByFulfillment,
  validatePreorderListingMeta,
  validatePreorderStageTransition,
} from './preorderEngine.ts';
import { getInspectionGuideByCategory, INSPECTION_GUIDES_BY_CATEGORY } from './inspectionGuides.ts';

test('category schemas cover gaming, cameras, monitors, phones, laptops, networking, and storage', () => {
  for (const cat of ['phones', 'laptops', 'gaming', 'cameras', 'tablets', 'smartwatches', 'audio', 'monitors', 'networking', 'storage', 'accessories']) {
    assert.ok(CATEGORY_ATTRIBUTE_SCHEMAS[cat], `Missing schema for ${cat}`);
    assert.ok(getCategoryAttributeSchema(cat).length >= 3);
  }
  const gamingFilters = getAdaptiveFilterKeysForCategory('gaming');
  assert.ok(!gamingFilters.includes('ram'), 'Gaming consoles should not show RAM filter');
  assert.ok(gamingFilters.includes('edition'));
  assert.ok(gamingFilters.includes('controllerCount'));
  assert.ok(gamingFilters.includes('availability'));

  const monitorFilters = getAdaptiveFilterKeysForCategory('monitors');
  assert.ok(monitorFilters.includes('panelType'));
  assert.ok(monitorFilters.includes('refreshRateHz'));
});

test('gaming validation blocks modded+online contradictions and vendor-account-tied transferable claims', () => {
  const badMod = validateCategoryAttributes('gaming', {
    modificationStatus: 'Modified / Jailbroken / Custom Firmware',
    onlineMultiplayerStatus: 'Supported & Clean',
    modificationDetails: '',
  });
  assert.equal(badMod.valid, false);
  assert.ok(badMod.errors.length >= 2);

  const badGame = validateCategoryAttributes('gaming', {
    gamesIncluded: [{ title: 'FC 25', format: 'vendor_account_tied', transferable: true, accountRequired: true }],
  });
  assert.equal(badGame.valid, false);

  const goodPs5 = validateCategoryAttributes('gaming', {
    platform: 'PlayStation 5',
    modelVariant: 'PS5 Fat',
    edition: 'Disc Edition',
    controllerCount: 2,
    onlineMultiplayerStatus: 'Supported & Clean',
    modificationStatus: 'Unmodified / Original Firmware',
    gamesInstalled: [
      { title: 'NBA 2K26', format: 'installed_on_console', transferable: false, accountRequired: true },
    ],
  });
  assert.equal(goodPs5.valid, true);
  assert.equal(formatGameFormatBadge('vendor_account_tied').isRisky, true);
  assert.equal(formatGameFormatBadge('physical_disc').isRisky, false);
});

test('camera validation catches body-only lens contradiction and labels shutter count honestly', () => {
  const bodyConflict = validateCategoryAttributes('cameras', {
    kitType: 'body_only',
    includedLens: 'Sony 28-70mm f/3.5-5.6',
    shutterCountStatus: 'unknown',
  });
  assert.equal(bodyConflict.valid, false);
  assert.equal(formatCameraKitLabel('body_only'), 'Body Only (No Lens Included)');

  const reported = formatShutterCountBadge(12500, 'vendor_reported');
  assert.equal(reported.isVerified, false);
  assert.match(reported.label, /Vendor reported/i);
  const verified = formatShutterCountBadge(12500, 'verified');
  assert.equal(verified.isVerified, true);
  const unknown = formatShutterCountBadge(null, 'unknown');
  assert.equal(unknown.isVerified, false);
});

test('phone validation catches replaced-parts vs no-known-repair contradiction', () => {
  const res = validateCategoryAttributes('phones', {
    repairHistoryDisclosure: 'No known repair history (Vendor reported)',
    replacedComponentsDetailed: [{ component: 'Screen', partStatus: 'third_party' }],
  });
  assert.equal(res.valid, false);
});

test('search abbreviation expansion resolves common Nigerian buyer queries', () => {
  const r1 = expandMarketplaceSearchQuery('15 Pro Max');
  assert.ok(r1.expandedTerms.some((t) => t.includes('iphone 15 pro max')));
  const r2 = expandMarketplaceSearchQuery('PS5 slim');
  assert.ok(r2.expandedTerms.some((t) => t.includes('playstation 5 slim')));
  const r3 = expandMarketplaceSearchQuery('mbp m2');
  assert.ok(r3.expandedTerms.some((t) => t.includes('macbook pro m2')));
});

test('preorder fee policy enforces approved ₦1,500–₦3,000 vendor bounds and keeps draft preview inactive', () => {
  assert.equal(PROPOSED_PREORDER_FEE_CONFIG.active, false);
  assert.equal(PROPOSED_PREORDER_FEE_CONFIG.approvalStatus, 'pending_approval');

  const low = estimatePreorderProposedFees(20_000);
  assert.equal(low.isInactivePreview, false);
  assert.equal(low.customerFeeNaira, 800);
  assert.equal(low.vendorFeeNaira, 1500);

  const mid = estimatePreorderProposedFees(100_000);
  assert.equal(mid.isInactivePreview, false);
  assert.equal(mid.customerFeeNaira, 1500);
  assert.equal(mid.vendorFeeNaira, 1500);

  const high = estimatePreorderProposedFees(1_000_000);
  assert.equal(high.isInactivePreview, false);
  assert.equal(high.customerFeeNaira, 2000);
  assert.equal(high.vendorFeeNaira, 3000);

  const draftPreview = estimatePreorderProposedFees(20_000, PROPOSED_PREORDER_FEE_CONFIG);
  assert.equal(draftPreview.isInactivePreview, true);
  assert.equal(draftPreview.customerFeeNaira, 800);
  assert.equal(draftPreview.vendorFeeNaira, 1500);
});

test('preorder permission, milestone evidence, delay limits, and mixed cart separation', () => {
  assert.equal(canVendorPublishPreorder({ operatingModel: 'available_for_delivery', preorderEnabled: false, hasAcceptedPreorderAgreement: false }).allowed, false);
  assert.equal(canVendorPublishPreorder({ operatingModel: 'preorder_sourcing', preorderEnabled: true, hasAcceptedPreorderAgreement: false }).allowed, false);
  assert.equal(canVendorPublishPreorder({ operatingModel: 'hybrid', preorderEnabled: true, hasAcceptedPreorderAgreement: true }).allowed, true);

  assert.equal(validatePreorderStageTransition({
    currentStage: 'vendor_confirmed',
    nextStage: 'sourcing_ordered',
    actorRole: 'vendor',
    hasEvidenceFile: false,
  }).allowed, false);

  assert.equal(validatePreorderStageTransition({
    currentStage: 'vendor_confirmed',
    nextStage: 'sourcing_ordered',
    actorRole: 'vendor',
    hasEvidenceFile: true,
  }).allowed, true);

  assert.equal(validatePreorderStageTransition({
    currentStage: 'supplier_processing',
    nextStage: 'international_transit',
    actorRole: 'vendor',
    hasEvidenceFile: true,
    isDelayUpdate: true,
    currentDelayCount: 2,
  }).allowed, false);

  assert.equal(validatePreorderStageTransition({
    currentStage: 'supplier_processing',
    nextStage: 'completed',
    actorRole: 'vendor',
    hasEvidenceFile: true,
  }).allowed, false);

  const validMeta = validatePreorderListingMeta({
    sourcingCountry: 'United States',
    sourcingStatus: 'not_yet_ordered',
    estimatedDispatchDaysMin: 7,
    estimatedDispatchDaysMax: 14,
    estimatedDeliveryDaysMin: 10,
    estimatedDeliveryDaysMax: 21,
    photoKind: 'representative_model',
    conditionExpectation: 'Foreign-Used Excellent',
    cancellationRules: 'Full refund if not sourced within ETA',
    delayDisclosure: 'Customs clearance may add 3–5 business days.',
  });
  assert.equal(validMeta.valid, true);

  const part = partitionCartByFulfillment([
    { id: '1', availabilityType: 'ready_stock' },
    { id: '2', availabilityType: 'preorder' },
  ]);
  assert.equal(part.isMixed, true);
  assert.equal(part.readyStockItems.length, 1);
  assert.equal(part.preorderItems.length, 1);
});

test('inspection guides cover all key categories and manufacturer caveats honestly', () => {
  const ids = INSPECTION_GUIDES_BY_CATEGORY.map((g) => g.categoryId);
  for (const id of ['phones', 'laptops', 'gaming', 'cameras', 'tablets', 'smartwatches', 'audio', 'monitors', 'storage']) {
    assert.ok(ids.includes(id), `Missing inspection guide for ${id}`);
  }
  const phoneGuide = getInspectionGuideByCategory('phones');
  assert.ok(phoneGuide.brandGuides?.some((b) => b.brand.includes('Apple iPhone') && b.menuPath.includes('Parts and Service History')));
  assert.ok(phoneGuide.brandGuides?.some((b) => b.brand.includes('Samsung') && b.menuPath.includes('Samsung Members')));
  assert.ok(phoneGuide.brandGuides?.some((b) => b.brand.includes('Google Pixel') && b.honestLimitation.includes('do NOT show')));
});
