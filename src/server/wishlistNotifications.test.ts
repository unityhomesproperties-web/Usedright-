import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  listings as listingsTable,
  notifications as notificationsTable,
  users as usersTable,
  wishlists as wishlistsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import {
  evaluateVendorDemandSignal,
  evaluateWishlistAlertTransition,
  listScopedNotificationsForViewer,
  processWishlistListingChangedJob,
  toggleWishlistItemForUser,
  updateWishlistPreferencesForUser,
} from './wishlistNotifications.ts';

test('evaluateWishlistAlertTransition emits price drop alert and updates notified price baseline', () => {
  const result = evaluateWishlistAlertTransition(
    {
      id: 'wl-1',
      userUid: 'buyer-a',
      listingId: 'dev-1',
      savedPriceNaira: 450000,
      savedStockQuantity: 3,
      targetPriceNaira: null,
      priceDropAlertEnabled: true,
      restockAlertEnabled: true,
      lastNotifiedPriceNaira: 450000,
      lastNotifiedStockState: 'in_stock',
    },
    {
      id: 'dev-1',
      title: 'iPhone 13 Pro 256GB',
      sellerId: 'vendor-1',
      sellerName: 'Prime Devices NG',
      price: 405000,
      stockQuantity: 3,
      totalStock: 3,
      status: 'Active',
      isSold: false,
    }
  );

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].category, 'wishlist_deal');
  assert.match(result.alerts[0].title, /Price drop \(-10%\)/);
  assert.equal(result.alerts[0].metadata.savingsNaira, 45000);
  assert.equal(result.nextLastNotifiedPriceNaira, 405000);
  assert.equal(result.changed, true);
});

test('evaluateWishlistAlertTransition resets baseline upward and fires target price alert', () => {
  const raised = evaluateWishlistAlertTransition(
    {
      id: 'wl-2',
      userUid: 'buyer-a',
      listingId: 'dev-1',
      savedPriceNaira: 400000,
      savedStockQuantity: 2,
      targetPriceNaira: 390000,
      priceDropAlertEnabled: true,
      restockAlertEnabled: true,
      lastNotifiedPriceNaira: 400000,
      lastNotifiedStockState: 'in_stock',
    },
    {
      id: 'dev-1',
      title: 'Pixel 8 Pro',
      sellerId: 'vendor-1',
      sellerName: 'Prime Devices NG',
      price: 420000,
      stockQuantity: 2,
      totalStock: 2,
      status: 'Active',
      isSold: false,
    }
  );

  assert.equal(raised.alerts.length, 0);
  assert.equal(raised.nextLastNotifiedPriceNaira, 420000);

  const hitTarget = evaluateWishlistAlertTransition(
    {
      id: 'wl-2',
      userUid: 'buyer-a',
      listingId: 'dev-1',
      savedPriceNaira: 400000,
      savedStockQuantity: 2,
      targetPriceNaira: 390000,
      priceDropAlertEnabled: true,
      restockAlertEnabled: true,
      lastNotifiedPriceNaira: raised.nextLastNotifiedPriceNaira,
      lastNotifiedStockState: 'in_stock',
    },
    {
      id: 'dev-1',
      title: 'Pixel 8 Pro',
      sellerId: 'vendor-1',
      sellerName: 'Prime Devices NG',
      price: 385000,
      stockQuantity: 2,
      totalStock: 2,
      status: 'Active',
      isSold: false,
    }
  );

  assert.equal(hitTarget.alerts.length, 1);
  assert.equal(hitTarget.alerts[0].category, 'wishlist_deal');
  assert.equal(hitTarget.nextLastNotifiedPriceNaira, 385000);
});

test('evaluateWishlistAlertTransition emits back-in-stock and last-unit scarcity alerts only when enabled', () => {
  const restocked = evaluateWishlistAlertTransition(
    {
      id: 'wl-3',
      userUid: 'buyer-b',
      listingId: 'dev-2',
      savedPriceNaira: 620000,
      savedStockQuantity: 0,
      targetPriceNaira: null,
      priceDropAlertEnabled: true,
      restockAlertEnabled: true,
      lastNotifiedPriceNaira: 620000,
      lastNotifiedStockState: 'out_of_stock',
    },
    {
      id: 'dev-2',
      title: 'MacBook Air M2',
      sellerId: 'vendor-1',
      sellerName: 'Prime Devices NG',
      price: 620000,
      stockQuantity: 4,
      totalStock: 4,
      status: 'Active',
      isSold: false,
    }
  );

  assert.equal(restocked.alerts.length, 1);
  assert.equal(restocked.alerts[0].category, 'wishlist_restock');
  assert.equal(restocked.nextLastNotifiedStockState, 'in_stock');

  const lastUnit = evaluateWishlistAlertTransition(
    {
      id: 'wl-3',
      userUid: 'buyer-b',
      listingId: 'dev-2',
      savedPriceNaira: 620000,
      savedStockQuantity: 4,
      targetPriceNaira: null,
      priceDropAlertEnabled: true,
      restockAlertEnabled: true,
      lastNotifiedPriceNaira: 620000,
      lastNotifiedStockState: 'in_stock',
    },
    {
      id: 'dev-2',
      title: 'MacBook Air M2',
      sellerId: 'vendor-1',
      sellerName: 'Prime Devices NG',
      price: 620000,
      stockQuantity: 1,
      totalStock: 1,
      status: 'Active',
      isSold: false,
    }
  );

  assert.equal(lastUnit.alerts.length, 1);
  assert.match(lastUnit.alerts[0].title, /Only 1 unit left/);
  assert.equal(lastUnit.nextLastNotifiedStockState, 'low_stock');
});

test('evaluateVendorDemandSignal provides anonymized watcher metrics with zero buyer PII', () => {
  const oosSignal = evaluateVendorDemandSignal(
    {
      id: 'dev-3',
      title: 'Galaxy S23 Ultra',
      sellerId: 'vendor-1',
      price: 780000,
      stockQuantity: 0,
      totalStock: 0,
      status: 'Sold',
      isSold: true,
    },
    3
  );
  assert.ok(oosSignal);
  assert.match(oosSignal!.message, /3 buyers have saved/);
  assert.equal(oosSignal!.metadata.wishlistCount, 3);
  assert.equal((oosSignal!.metadata as Record<string, unknown>).buyerEmails, undefined);
});

test('PostgreSQL wishlist persistence, price-drop & restock background job, deduplication, and buyer isolation', async (t) => {
  await ensureDatabaseSeeded();

  const testListingId = `test-wl-dev-${Date.now()}`;
  const watcherUid = `test-buyer-a-${Date.now()}`;
  const nonWatcherUid = `test-buyer-b-${Date.now()}`;

  t.after(async () => {
    await db
      .delete(notificationsTable)
      .where(inArray(notificationsTable.recipientUid, [watcherUid, nonWatcherUid]));
    await db.delete(wishlistsTable).where(eq(wishlistsTable.listingId, testListingId));
    await db.delete(listingsTable).where(eq(listingsTable.id, testListingId));
    await db.delete(usersTable).where(inArray(usersTable.uid, [watcherUid, nonWatcherUid]));
  });

  await db.insert(usersTable).values([
    {
      uid: watcherUid,
      email: `${watcherUid}@example.com`,
      name: 'Test Watcher Buyer',
      role: 'buyer',
    },
    {
      uid: nonWatcherUid,
      email: `${nonWatcherUid}@example.com`,
      name: 'Test Non-Watcher Buyer',
      role: 'buyer',
    },
  ]);

  const basePayload: Record<string, unknown> = {
    id: testListingId,
    sellerId: 'vendor-1',
    sellerName: 'Prime Devices NG',
    title: 'iPhone 14 Pro 256GB Test Unit',
    category: 'phones',
    brand: 'Apple',
    condition: 'Foreign-Used',
    cosmeticGrade: 'Excellent',
    price: 650000,
    stockQuantity: 2,
    totalStock: 2,
    status: 'Active',
    images: ['/assets/placeholder-phone.png'],
    specs: {},
    disclosedFaults: [],
    sellerRating: 4.9,
    reviewCount: 12,
    location: 'Lagos',
    sellerState: 'Lagos State',
    sourceCountry: 'United States',
    modelYear: 2022,
    yearMade: 2022,
    batchReference: 'TEST-WL-01',
  };

  await db.insert(listingsTable).values({
    id: testListingId,
    vendorId: 'vendor-1',
    title: 'iPhone 14 Pro 256GB Test Unit',
    category: 'phones',
    brand: 'Apple',
    priceNaira: 650000,
    stockQuantity: 2,
    cosmeticGrade: 'Excellent',
    conditionReport: {},
    payload: basePayload,
  });

  // 1. Toggle save for buyer A
  const toggleRes = await toggleWishlistItemForUser({
    userUid: watcherUid,
    listingId: testListingId,
  });
  assert.equal(toggleRes.saved, true);
  assert.equal(toggleRes.items.length, 1);

  // Set target price preference
  const prefRes = await updateWishlistPreferencesForUser({
    userUid: watcherUid,
    listingId: testListingId,
    targetPriceNaira: 580000,
  });
  assert.equal(prefRes?.targetPriceNaira, 580000);

  // 2. Vendor drops price to 575,000 -> run background listing-changed job
  await db
    .update(listingsTable)
    .set({
      priceNaira: 575000,
      payload: { ...basePayload, price: 575000 },
    })
    .where(eq(listingsTable.id, testListingId));

  const dropJob1 = await processWishlistListingChangedJob({
    listingId: testListingId,
    previousPriceNaira: 650000,
    previousStockQuantity: 2,
  });
  assert.equal(dropJob1.buyerAlertsCreated, 1);

  // 3. Running identical job again must deduplicate and emit 0 duplicate buyer alerts
  const dropJob2 = await processWishlistListingChangedJob({
    listingId: testListingId,
    previousPriceNaira: 650000,
    previousStockQuantity: 2,
  });
  assert.equal(dropJob2.buyerAlertsCreated, 0);

  // 4. Verify watcher A got alert, nonWatcher B got nothing
  const watcherNotifs = await listScopedNotificationsForViewer({
    uid: watcherUid,
    email: `${watcherUid}@example.com`,
    isAdminOrStaff: false,
    vendorId: null,
  });
  const nonWatcherNotifs = await listScopedNotificationsForViewer({
    uid: nonWatcherUid,
    email: `${nonWatcherUid}@example.com`,
    isAdminOrStaff: false,
    vendorId: null,
  });

  assert.equal(
    watcherNotifs.some((n) => n.listingId === testListingId && n.category === 'wishlist_deal'),
    true
  );
  assert.equal(
    nonWatcherNotifs.some((n) => n.listingId === testListingId),
    false
  );

  // 5. Simulate going out of stock then restocking -> emits restock notification
  await db
    .update(listingsTable)
    .set({
      stockQuantity: 0,
      payload: { ...basePayload, price: 575000, stockQuantity: 0, totalStock: 0, status: 'Sold', isSold: true },
    })
    .where(eq(listingsTable.id, testListingId));
  await processWishlistListingChangedJob({ listingId: testListingId, previousStockQuantity: 2 });

  await db
    .update(listingsTable)
    .set({
      stockQuantity: 3,
      payload: { ...basePayload, price: 575000, stockQuantity: 3, totalStock: 3, status: 'Active', isSold: false },
    })
    .where(eq(listingsTable.id, testListingId));
  const restockJob = await processWishlistListingChangedJob({
    listingId: testListingId,
    previousStockQuantity: 0,
  });
  assert.equal(restockJob.buyerAlertsCreated, 1);

  const afterRestockNotifs = await listScopedNotificationsForViewer({
    uid: watcherUid,
    email: `${watcherUid}@example.com`,
    isAdminOrStaff: false,
    vendorId: null,
  });
  assert.equal(
    afterRestockNotifs.some(
      (n) => n.listingId === testListingId && n.category === 'wishlist_restock'
    ),
    true
  );
});
