import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoPopulatedCategorySpecs,
  formatCustomerConditionLabel,
  lookupDeviceSpecifications,
  mergeDeviceSpecifications,
} from './deviceSpecs';
import type { DeviceListing } from '../types/marketplace';

test('lookupDeviceSpecifications auto-populates known iPhone and laptop models accurately', () => {
  const iphoneSpecs = lookupDeviceSpecifications({
    category: 'phones',
    brand: 'Apple',
    model: 'iPhone 15 Pro Max',
    storage: '256GB',
    color: 'Natural Titanium',
  });
  assert.equal(iphoneSpecs.source, 'preset');
  assert.equal(iphoneSpecs.brand, 'Apple');
  assert.equal(iphoneSpecs.model, 'iPhone 15 Pro Max');
  assert.equal(iphoneSpecs.series, 'iPhone 15 Pro Series');
  assert.equal(iphoneSpecs.screenSize, '6.7-inch');
  assert.ok(iphoneSpecs.screenType.includes('ProMotion'));
  assert.ok(iphoneSpecs.operatingSystemChip.includes('A17 Pro'));
  assert.equal(iphoneSpecs.storageSize, '256GB');
  assert.equal(iphoneSpecs.color, 'Natural Titanium');
  assert.equal(iphoneSpecs.releaseDate, 'September 2023');
  assert.ok(iphoneSpecs.connectivity.includes('5G'));
  assert.equal(iphoneSpecs.weight, '221 g');

  const laptopSpecs = lookupDeviceSpecifications({
    category: 'laptops',
    brand: 'Apple',
    model: 'MacBook Pro M3',
    storage: '512GB SSD',
    color: 'Space Black',
  });
  assert.equal(laptopSpecs.source, 'preset');
  assert.equal(laptopSpecs.series, 'MacBook Pro Series');
  assert.ok(laptopSpecs.operatingSystemChip.includes('macOS'));
  assert.equal(laptopSpecs.weight, '1.55 kg');
});

test('lookupDeviceSpecifications gracefully derives specs for legacy/unknown models and respects vendor overrides', () => {
  const derivedSpecs = lookupDeviceSpecifications({
    category: 'phones',
    brand: 'Tecno',
    model: 'Phantom V2',
    storage: '256GB',
    color: 'Black',
    modelYear: 2024,
  });
  assert.equal(derivedSpecs.source, 'derived');
  assert.equal(derivedSpecs.brand, 'Tecno');
  assert.equal(derivedSpecs.model, 'Phantom V2');
  assert.equal(derivedSpecs.releaseDate, '2024');
  assert.ok(derivedSpecs.connectivity.includes('5G'));

  const overridden = lookupDeviceSpecifications({
    category: 'phones',
    brand: 'Apple',
    model: 'iPhone 14 Pro',
    storage: '256GB',
    color: 'Deep Purple',
    categorySpecs: {
      'Screen Size': '6.12-inch Custom Calibrated',
      Weight: '205 g',
      'SIM Slot Type': 'Dual eSIM (US Variant)',
    },
  });
  assert.equal(overridden.source, 'vendor_override');
  assert.equal(overridden.screenSize, '6.12-inch Custom Calibrated');
  assert.equal(overridden.weight, '205 g');
  assert.ok(
    overridden.extras.some(
      (e) => e.label === 'SIM Slot Type' && e.value === 'Dual eSIM (US Variant)'
    )
  );

  const autoMap = buildAutoPopulatedCategorySpecs({
    category: 'tablets',
    brand: 'Apple',
    model: 'iPad Air M2',
  });
  assert.equal(autoMap['Series'], 'iPad Air Series');
  assert.ok(autoMap['Operating System / Chip'].includes('iPadOS'));
});

test('mergeDeviceSpecifications reflects active shopper storage and color configuration cleanly', () => {
  const legacyListing = {
    id: 'legacy-1',
    category: 'phones',
    condition: 'Foreign-Used',
    title: 'Samsung Galaxy S23 Ultra 256GB',
    brand: 'Samsung',
    model: 'Galaxy S23 Ultra',
    color: 'Phantom Black',
    storage: '256GB',
    price: 900000,
    cosmeticGrade: 'Grade A',
    images: [],
    sellerId: 'v-1',
    sellerName: 'Test Store',
    sellerVerified: true,
    sellerRating: 4.9,
    sellerSalesCount: 50,
    foreignUsedStatus: 'Verified Foreign-Used',
    sourceCountry: 'United States',
    batchReference: 'US-01',
    imeiOrSerial: '123456789012345',
    disclosedFaults: [],
    conditionReport: {} as any,
    repairHistory: [],
    warrantyDays: 90,
    warrantyPolicyNotes: '90 days',
    deliveryFee: 3000,
    freeDeliveryEligible: false,
    status: 'Active',
    createdAt: '2026-01-01T00:00:00Z',
    views: 10,
  } as DeviceListing;

  const merged = mergeDeviceSpecifications(legacyListing, {
    storage: '512GB',
    color: 'Green',
  });
  assert.equal(merged.storageSize, '512GB');
  assert.equal(merged.color, 'Green');
  assert.equal(merged.series, 'Galaxy S23 Series');
  assert.ok(merged.operatingSystemChip.includes('Snapdragon 8 Gen 2'));
});

test('formatCustomerConditionLabel outputs ONLY Excellent, Very Good, or Good without Grade A/B/C codes', () => {
  assert.equal(formatCustomerConditionLabel('Grade A'), 'Excellent');
  assert.equal(formatCustomerConditionLabel('Grade B'), 'Very Good');
  assert.equal(formatCustomerConditionLabel('Grade C'), 'Good');
  assert.equal(formatCustomerConditionLabel('Excellent'), 'Excellent');
  assert.equal(formatCustomerConditionLabel('Very Good'), 'Very Good');
  assert.equal(formatCustomerConditionLabel('Good'), 'Good');
  assert.equal(formatCustomerConditionLabel(undefined), 'Very Good');
  for (const val of ['Grade A', 'Grade B', 'Grade C', 'Grade D']) {
    assert.ok(!/grade/i.test(formatCustomerConditionLabel(val)));
  }
});
