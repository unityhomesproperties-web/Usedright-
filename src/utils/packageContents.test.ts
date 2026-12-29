import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDeviceOnlyDescription,
  resolveListingPackageContents,
} from './packageContents.ts';
import {
  REGIONAL_VERSION_EXPLANATION,
  resolveDeviceRegionalVersion,
} from './regionalVersion.ts';
import { RICH_NIGERIAN_CATALOG_ITEMS } from '../data/richNigerianCatalog.ts';

test('isDeviceOnlyDescription detects empty and generic device-only strings without flagging genuine extras', () => {
  assert.equal(isDeviceOnlyDescription(''), true);
  assert.equal(isDeviceOnlyDescription('   '), true);
  assert.equal(isDeviceOnlyDescription('Device only'), true);
  assert.equal(isDeviceOnlyDescription('Phone only.'), true);
  assert.equal(isDeviceOnlyDescription('Device only (tested and wiped clean)'), true);
  assert.equal(isDeviceOnlyDescription('Device + 30-day warranty'), true);
  assert.equal(isDeviceOnlyDescription('See vendor box inclusions'), true);
  assert.equal(isDeviceOnlyDescription('Phone + 20W USB-C charger'), false);
  assert.equal(isDeviceOnlyDescription('Phone, Case, Screen Guard, and 20W Adapter.'), false);
});

test('regular pre-owned device with no saved accessories renders Device only and hides What’s Included', () => {
  const pkg = resolveListingPackageContents({
    title: 'iPhone 16 Black 128GB',
    structuredDescription: { overview: 'Pre-owned phone', includedItems: '' },
    accessoriesIncluded: [],
  });
  assert.equal(pkg.kind, 'device_only');
  assert.equal(pkg.showWhatsIncludedSection, false);
  assert.equal(pkg.hasAdditionalItems, false);
  assert.equal(pkg.summaryLabel, 'Device only');
  assert.deepEqual(pkg.items, []);
});

test('regular device with explicit vendor-saved accessories lists only those saved items', () => {
  const pkg = resolveListingPackageContents({
    title: 'iPhone 14 Pro 256GB',
    accessoriesIncluded: ['SIM Ejector Pin', '20W USB-C Charger'],
    structuredDescription: { overview: 'Clean phone', includedItems: 'SIM Ejector Pin, 20W USB-C Charger' },
  });
  assert.equal(pkg.kind, 'device_with_extras');
  assert.equal(pkg.showWhatsIncludedSection, true);
  assert.equal(pkg.hasAdditionalItems, true);
  assert.deepEqual(pkg.items, ['SIM Ejector Pin', '20W USB-C Charger']);
});

test('starter pack displays What’s Included with every pack item', () => {
  const pkg = resolveListingPackageContents({
    title: 'iPhone 13 Midnight 128GB + Starter Pack',
    promoBadge: 'STARTER PACK',
    structuredDescription: {
      overview: 'Complete starter pack',
      includedItems: 'Phone, Case, Screen Guard, and 20W Adapter.',
    },
  });
  assert.equal(pkg.kind, 'starter_pack');
  assert.equal(pkg.showWhatsIncludedSection, true);
  assert.deepEqual(pkg.items, ['Phone', 'Case', 'Screen Guard', '20W Adapter']);
});

test('combo deal lists every included product from bundleItems', () => {
  const pkg = resolveListingPackageContents({
    title: 'iPhone 15 Pro Max + Watch Ultra + AirPods Pack',
    bundleItems: [
      { listingId: 'b1', title: 'iPhone 15 Pro Max 256GB', price: 940000, image: '/a.jpg', category: 'phones' },
      { listingId: 'b2', title: 'Apple Watch Ultra 2 (49mm)', price: 560000, image: '/b.jpg', category: 'smartwatches' },
      { listingId: 'b3', title: 'AirPods Pro (USB-C)', price: 280000, image: '/c.jpg', category: 'audio' },
    ],
  });
  assert.equal(pkg.kind, 'combo_deal');
  assert.equal(pkg.showWhatsIncludedSection, true);
  assert.deepEqual(pkg.items, [
    'iPhone 15 Pro Max 256GB',
    'Apple Watch Ultra 2 (49mm)',
    'AirPods Pro (USB-C)',
  ]);
});

test('iPhone 16 demo listing is Device only with no invented cable and displays US Version (LL/A) from saved data', () => {
  const demo = RICH_NIGERIAN_CATALOG_ITEMS.find((item) => item.id === 'ur-demo-iphone-16');
  assert.ok(demo, 'ur-demo-iphone-16 demo listing must exist in catalog');

  const pkg = resolveListingPackageContents(demo);
  assert.equal(pkg.kind, 'device_only');
  assert.equal(pkg.showWhatsIncludedSection, false);
  assert.equal(pkg.summaryLabel, 'Device only');
  assert.equal(
    String(demo.structuredDescription?.includedItems || '').toLowerCase().includes('cable'),
    false
  );

  const region = resolveDeviceRegionalVersion({
    brand: demo.brand,
    model: demo.model,
    hardwareModelNumber: demo.hardwareModelNumber,
    applePartNumber: demo.applePartNumber,
    explicitRegionalLabel: demo.regionalVersionLabel,
  });
  assert.equal(region.isConfirmed, true);
  assert.equal(region.label, 'US Version (LL/A)');
  assert.equal(region.regionCode, 'LL/A');
  assert.equal(region.explanation, REGIONAL_VERSION_EXPLANATION);

  const unknownRegion = resolveDeviceRegionalVersion({
    brand: 'Apple',
    model: 'iPhone 16',
    hardwareModelNumber: 'A3081',
    applePartNumber: null,
    explicitRegionalLabel: null,
  });
  assert.equal(unknownRegion.isConfirmed, false);
  assert.equal(unknownRegion.label, 'Region Not Confirmed');
});
