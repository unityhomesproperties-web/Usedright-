import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog';
import {
  getCardReviewDisplay,
  selectPopularDevices,
  shouldShowDemoControls,
} from './homeUiPolicy';

test('shouldShowDemoControls hides Demo button for ordinary customers in production', () => {
  assert.equal(
    shouldShowDemoControls({ role: 'visitor', isDev: false, search: '' }),
    false
  );
  assert.equal(
    shouldShowDemoControls({ role: 'buyer', isDev: false, search: '' }),
    false
  );
  assert.equal(
    shouldShowDemoControls({ role: 'seller_approved', isDev: false, search: '' }),
    false
  );
  assert.equal(
    shouldShowDemoControls({ role: 'visitor', isDev: true, search: '?prod_preview=1' }),
    false
  );
});

test('shouldShowDemoControls shows Demo button only in authorized admin/preview/dev contexts', () => {
  assert.equal(
    shouldShowDemoControls({ role: 'admin', isDev: false, search: '' }),
    true
  );
  assert.equal(
    shouldShowDemoControls({ role: 'visitor', isDev: false, search: '?demo=1' }),
    true
  );
  assert.equal(
    shouldShowDemoControls({ role: 'visitor', isDev: false, search: '?preview=1' }),
    true
  );
  assert.equal(
    shouldShowDemoControls({
      role: 'visitor',
      isDev: false,
      search: '',
      hasSessionDemoFlag: true,
    }),
    true
  );
  assert.equal(
    shouldShowDemoControls({ role: 'visitor', isDev: true, search: '' }),
    true
  );
});

test('getCardReviewDisplay never fabricates missing modelRating or reviewCount', () => {
  const seed = createInitialMarketplaceState();
  const baseListing = seed.listings[0];

  const withRatings = getCardReviewDisplay({
    ...baseListing,
    modelRating: 4.89,
    modelReviewCount: 114,
    sellerRating: 4.9,
  });
  assert.equal(withRatings.modelRating, 4.89);
  assert.equal(withRatings.modelReviewCount, 114);
  assert.equal(withRatings.sellerRating, 4.9);

  const withoutModelRatings = getCardReviewDisplay({
    ...baseListing,
    modelRating: undefined,
    modelReviewCount: undefined,
    sellerRating: 4.8,
    views: 350,
  });
  assert.equal(withoutModelRatings.modelRating, null);
  assert.equal(withoutModelRatings.modelReviewCount, null);
  assert.equal(withoutModelRatings.sellerRating, 4.8);
});

test('selectPopularDevices selects real existing listings deterministically within limit', () => {
  const seed = createInitialMarketplaceState();
  const popular = selectPopularDevices(seed.listings, 4);
  assert.equal(popular.length, 4);
  const ids = new Set(popular.map((d) => d.id));
  assert.equal(ids.size, 4);
  assert.ok(popular.every((d) => seed.listings.some((s) => s.id === d.id)));
});

test('selectPopularDevices balances ready_stock and preorder items across distinct vendors', () => {
  const seed = createInitialMarketplaceState();
  const base = seed.listings[0];
  const mixed = [
    { ...base, id: 'r1', sellerId: 'v1', sellerName: 'V1', views: 500, availabilityType: 'ready_stock' },
    { ...base, id: 'r2', sellerId: 'v1', sellerName: 'V1', views: 490, availabilityType: 'ready_stock' },
    { ...base, id: 'r3', sellerId: 'v2', sellerName: 'V2', views: 300, availabilityType: 'ready_stock' },
    { ...base, id: 'p1', sellerId: 'v3', sellerName: 'V3', views: 100, availabilityType: 'preorder' },
    { ...base, id: 'p2', sellerId: 'v4', sellerName: 'V4', views: 90, availabilityType: 'preorder' },
  ] as any;
  const picks = selectPopularDevices(mixed, 4);
  assert.equal(picks.length, 4);
  const preorderCount = picks.filter((p: any) => p.availabilityType === 'preorder').length;
  const readyCount = picks.filter((p: any) => p.availabilityType !== 'preorder').length;
  assert.ok(preorderCount >= 1, 'Expected at least 1 preorder item in Popular Devices');
  assert.ok(readyCount >= 1, 'Expected at least 1 ready_stock item in Popular Devices');
  const uniqueVendors = new Set(picks.map((p) => p.sellerId));
  assert.ok(uniqueVendors.size >= 3, 'Expected vendor diversity in Popular Devices');
});

