import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidCanonicalNigerianState,
  matchCanonicalNigerianState,
  NIGERIA_ALL_STATES,
  NIGERIA_STATE_COUNT,
  NIGERIA_TOTAL_JURISDICTIONS,
} from './nigerianStates.ts';
import {
  buildProductComparison,
  calculateVendorDeliveryEstimate,
  resolveExpectedDispatchWindow,
  validateDeliveryProfileInput,
  type VendorDeliveryProfileDto,
} from './deliveryPricingEngine.ts';

function sampleProfile(overrides?: Partial<VendorDeliveryProfileDto>): VendorDeliveryProfileDto {
  return {
    id: 'vdp-1',
    vendorId: 'vendor-a',
    dispatchCountry: 'Nigeria',
    dispatchState: 'Lagos State',
    dispatchCityOrLga: 'Ikeja',
    localAreaKeywords: ['ikeja', 'maryland', 'ogba'],
    currency: 'NGN',
    localDeliveryFeeNaira: 2000,
    sameStateDeliveryFeeNaira: 3000,
    defaultInterstateFeeNaira: 5000,
    localEtaMinDays: 1,
    localEtaMaxDays: 2,
    sameStateEtaMinDays: 1,
    sameStateEtaMaxDays: 3,
    interstateEtaMinDays: 3,
    interstateEtaMaxDays: 6,
    shippingClassSurcharges: {
      fragile: 1500,
      bulky: 3000,
      oversized_monitor: 4500,
    },
    profileVersion: 2,
    status: 'active',
    suspiciousPricingFlag: false,
    stateRules: [
      { stateName: 'Lagos State', ruleType: 'free', feeNaira: 0 },
      { stateName: 'Ogun State', ruleType: 'custom', feeNaira: 2500, etaMinDays: 1, etaMaxDays: 2 },
      { stateName: 'Delta State', ruleType: 'custom', feeNaira: 6000 },
      { stateName: 'Borno State', ruleType: 'unavailable', feeNaira: null, notes: 'No courier coverage currently.' },
    ],
    ...overrides,
  };
}

test('canonical Nigerian states dataset contains exactly 36 states + 1 FCT (37 total)', () => {
  assert.equal(NIGERIA_STATE_COUNT, 36);
  assert.equal(NIGERIA_ALL_STATES.length, 37);
  assert.equal(NIGERIA_TOTAL_JURISDICTIONS, 37);
  const fctRows = NIGERIA_ALL_STATES.filter((s) => s.isFct);
  assert.equal(fctRows.length, 1);
  assert.equal(fctRows[0].value, 'Abuja (FCT)');
  const uniqueNames = new Set(NIGERIA_ALL_STATES.map((s) => s.value));
  assert.equal(uniqueNames.size, 37);
});

test('matchCanonicalNigerianState matches aliases strictly without defaulting unknown text to Lagos', () => {
  assert.equal(matchCanonicalNigerianState('fct'), 'Abuja (FCT)');
  assert.equal(matchCanonicalNigerianState('Ibadan'), 'Oyo State');
  assert.equal(matchCanonicalNigerianState('Port Harcourt'), 'Rivers State');
  assert.equal(matchCanonicalNigerianState('Akure'), 'Ondo State');
  assert.equal(matchCanonicalNigerianState('Atlantis'), null);
  assert.equal(isValidCanonicalNigerianState('Delta State'), true);
  assert.equal(isValidCanonicalNigerianState('Fake State'), false);
});

test('free delivery (₦0) is explicit and never treated as unconfigured or unavailable', () => {
  const est = calculateVendorDeliveryEstimate({
    profile: sampleProfile(),
    destinationState: 'Lagos State',
    destinationCity: 'Ikeja',
    fulfillmentType: 'ready_stock',
  });
  assert.equal(est.configured, true);
  assert.equal(est.available, true);
  assert.equal(est.isFree, true);
  assert.equal(est.ruleType, 'free');
  assert.equal(est.totalDeliveryFeeNaira, 0);
  assert.equal(est.zoneScope, 'local');
});

test('custom interstate override, default interstate fallback, and unavailable state enforcement', () => {
  const profile = sampleProfile();
  const delta = calculateVendorDeliveryEstimate({
    profile,
    destinationState: 'Delta State',
    fulfillmentType: 'ready_stock',
  });
  assert.equal(delta.available, true);
  assert.equal(delta.isFree, false);
  assert.equal(delta.totalDeliveryFeeNaira, 6000);
  assert.equal(delta.ruleType, 'custom');
  assert.equal(delta.zoneScope, 'interstate');

  const enugu = calculateVendorDeliveryEstimate({
    profile,
    destinationState: 'Enugu State',
    fulfillmentType: 'ready_stock',
  });
  assert.equal(enugu.available, true);
  assert.equal(enugu.totalDeliveryFeeNaira, 5000);
  assert.equal(enugu.ruleType, 'default');

  const borno = calculateVendorDeliveryEstimate({
    profile,
    destinationState: 'Borno State',
    fulfillmentType: 'ready_stock',
  });
  assert.equal(borno.available, false);
  assert.equal(borno.ruleType, 'unavailable');
  assert.equal(borno.totalDeliveryFeeNaira, null);
  assert.match(borno.unavailableReason || '', /no courier coverage/i);
});

test('shipping class surcharge applies cleanly on top of base delivery fee', () => {
  const est = calculateVendorDeliveryEstimate({
    profile: sampleProfile(),
    destinationState: 'Ogun State',
    shippingClass: 'oversized_monitor',
    fulfillmentType: 'ready_stock',
  });
  assert.equal(est.baseFeeNaira, 2500);
  assert.equal(est.shippingClassSurchargeNaira, 4500);
  assert.equal(est.totalDeliveryFeeNaira, 7000);
});

test('pre-order calculates two distinct estimates: Expected Dispatch and Estimated Arrival (skipping weekends)', () => {
  const dispatch = resolveExpectedDispatchWindow({
    expectedDispatchMode: 'range',
    expectedDispatchStart: '2027-01-10',
    expectedDispatchEnd: '2027-01-15',
  });
  assert.equal(dispatch.mode, 'range');
  assert.match(dispatch.label, /10 Jan 2027 – 15 Jan 2027/);

  const est = calculateVendorDeliveryEstimate({
    profile: sampleProfile(),
    destinationState: 'Delta State',
    fulfillmentType: 'preorder',
    preorderDispatch: {
      expectedDispatchMode: 'range',
      expectedDispatchStart: '2027-01-10',
      expectedDispatchEnd: '2027-01-15',
    },
  });
  assert.equal(est.isGuaranteed, false);
  assert.match(est.expectedDispatchLabel || '', /Expected dispatch/i);
  assert.match(est.estimatedArrivalLabel || '', /Est\. arrival/i);
  assert.ok(est.estimatedArrivalEndIso! > est.expectedDispatchEndIso!);
});

test('validateDeliveryProfileInput rejects negative fees, duplicates, and flags suspiciously high fees', () => {
  const bad = validateDeliveryProfileInput({
    dispatchState: 'Lagos State',
    dispatchCityOrLga: 'Ikeja',
    localDeliveryFeeNaira: -500,
    sameStateDeliveryFeeNaira: 3000,
    defaultInterstateFeeNaira: 30000,
    localEtaMinDays: 2,
    localEtaMaxDays: 1,
    sameStateEtaMinDays: 1,
    sameStateEtaMaxDays: 3,
    interstateEtaMinDays: 3,
    interstateEtaMaxDays: 6,
    stateRules: [
      { stateName: 'Oyo State', ruleType: 'custom', feeNaira: 4000 },
      { stateName: 'Oyo', ruleType: 'free', feeNaira: 0 },
    ],
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.suspiciousFlag, true);
  assert.ok(bad.errors.some((e) => /negative/i.test(e)));
  assert.ok(bad.errors.some((e) => /ETA/i.test(e)));
  assert.ok(bad.errors.some((e) => /Duplicate/i.test(e)));
});

test('product comparison computes accurate Total Delivered Price and flags different storage/fulfilment', () => {
  const profileA = sampleProfile({ vendorId: 'v-a', stateRules: [{ stateName: 'Delta State', ruleType: 'custom', feeNaira: 9000 }] });
  const profileB = sampleProfile({ vendorId: 'v-b', stateRules: [{ stateName: 'Delta State', ruleType: 'free', feeNaira: 0 }] });

  const comparison = buildProductComparison(
    [
      {
        listingId: 'l-1',
        title: 'iPhone 15 128GB',
        brand: 'Apple',
        model: 'iPhone 15',
        category: 'iphones',
        storage: '128GB',
        condition: 'Pre-Owned Excellent',
        fulfillmentType: 'ready_stock',
        productPriceNaira: 850000,
        vendorId: 'v-a',
        vendorName: 'Vendor A',
        vendorVerified: true,
        deliveryEstimate: calculateVendorDeliveryEstimate({ profile: profileA, destinationState: 'Delta State' }),
      },
      {
        listingId: 'l-2',
        title: 'iPhone 15 256GB',
        brand: 'Apple',
        model: 'iPhone 15',
        category: 'iphones',
        storage: '256GB',
        condition: 'Pre-Owned Excellent',
        fulfillmentType: 'preorder',
        productPriceNaira: 855000,
        vendorId: 'v-b',
        vendorName: 'Vendor B',
        vendorVerified: true,
        deliveryEstimate: calculateVendorDeliveryEstimate({ profile: profileB, destinationState: 'Delta State', fulfillmentType: 'preorder' }),
      },
    ],
    'lowest_total_delivered'
  );

  // Vendor B is ₦855,000 delivered (free delivery) vs Vendor A ₦859,000 delivered (₦9k delivery)
  assert.equal(comparison.lowestDeliveredPriceId, 'l-2');
  assert.equal(comparison.lowestProductPriceId, 'l-1');
  assert.equal(comparison.rows[0].listingId, 'l-2');
  assert.equal(comparison.rows[0].totalDeliveredPriceNaira, 855000);
  assert.equal(comparison.rows[1].totalDeliveredPriceNaira, 859000);
  assert.equal(comparison.hasDifferentConfigurations, true);
  assert.ok(comparison.configurationWarnings.some((w) => /storage/i.test(w)));
  assert.ok(comparison.configurationWarnings.some((w) => /Pre-order/i.test(w)));
});
