import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, inArray, like } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  legalAcceptances,
  listingChangeHistory,
  listingPriceHistory,
  listings,
  notifications,
  orders,
  preorderMilestones,
  rateLimitBuckets,
  vendors,
} from '../db/schema.ts';

const BASE = 'http://127.0.0.1:3000';

async function api(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function login(email: string): Promise<string> {
  const res = await api('/api/auth/demo-login', {
    method: 'POST',
    body: { email },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.json)}`);
  return res.json.sessionToken || res.json.token;
}

test('Product-Wide Upgrade QA: Categories, Validation, Preorder Gate, IDOR, Snapshot Immutability & Milestones', async (t) => {
  await db.delete(rateLimitBuckets).where(like(rateLimitBuckets.key, '%127.0.0.1%'));
  await db.delete(rateLimitBuckets).where(like(rateLimitBuckets.key, '%::1%'));

  const suffix = crypto.randomBytes(4).toString('hex');
  const testVendorId = `pqa-vendor-${suffix}`;
  const otherVendorId = `pqa-other-${suffix}`;
  const gamingListingId = `pqa-ps5-${suffix}`;
  const cameraListingId = `pqa-cam-${suffix}`;
  const phoneListingId = `pqa-phone-${suffix}`;
  const orderId = `pqa-order-${suffix}`;

  t.after(async () => {
    await db.delete(preorderMilestones).where(eq(preorderMilestones.orderId, orderId));
    await db.delete(notifications).where(eq(notifications.orderId, orderId));
    await db.delete(orders).where(eq(orders.id, orderId));
    await db.delete(listingChangeHistory).where(inArray(listingChangeHistory.listingId, [gamingListingId, cameraListingId, phoneListingId]));
    await db.delete(listingPriceHistory).where(inArray(listingPriceHistory.listingId, [gamingListingId, cameraListingId, phoneListingId]));
    await db.delete(listings).where(inArray(listings.id, [gamingListingId, cameraListingId, phoneListingId]));
    await db.delete(vendors).where(inArray(vendors.id, [testVendorId, otherVendorId]));
    await db.delete(legalAcceptances).where(like(legalAcceptances.id, 'lacc-pre-%'));
  });

  // 1. Seed isolated QA vendors + listings (using existing demo users only via auth tokens)
  const adminToken = await login('admin@usedright.demo');
  const vendorToken = await login('vendor@usedright.demo');
  const buyerToken = await login('customer@usedright.demo');

  // Resolve real vendor ID owned by vendor@usedright.demo
  const vendorMe = await api('/api/vendor/operating-profile', { token: vendorToken });
  assert.equal(vendorMe.status, 200, `Expected 200 operating-profile, got ${vendorMe.status}: ${JSON.stringify(vendorMe.json)}`);
  const realVendorId: string = vendorMe.json.vendorId;

  // Insert synthetic other vendor + listings
  await db.insert(vendors).values([
    {
      id: otherVendorId,
      vendorNumber: `PQA-O-${suffix}`,
      ownerUid: `pqa-owner-${suffix}`,
      name: 'PQA Unrelated Vendor',
      state: 'Lagos State',
      verificationStatus: 'Verified',
      operatingModel: 'available_for_delivery',
      preorderEnabled: false,
      isDemo: true,
      payload: { id: otherVendorId, name: 'PQA Unrelated Vendor' },
    },
  ]);

  await db.insert(listings).values([
    {
      id: gamingListingId,
      vendorId: realVendorId,
      title: 'Sony PlayStation 5 Fat Disc Edition (2 Controllers)',
      category: 'gaming',
      brand: 'Sony PlayStation',
      priceNaira: 680000,
      stockQuantity: 2,
      cosmeticGrade: 'Grade A',
      conditionReport: {},
      availabilityType: 'ready_stock',
      conditionType: 'pre_owned',
      isDemo: true,
      payload: { id: gamingListingId, title: 'Sony PS5 Fat Disc', category: 'gaming', brand: 'Sony PlayStation', price: 680000, status: 'Active' },
    },
    {
      id: cameraListingId,
      vendorId: realVendorId,
      title: 'Sony A7 IV Mirrorless Camera Body',
      category: 'cameras',
      brand: 'Sony',
      priceNaira: 2100000,
      stockQuantity: 1,
      cosmeticGrade: 'Grade A',
      conditionReport: {},
      availabilityType: 'ready_stock',
      conditionType: 'pre_owned',
      isDemo: true,
      payload: { id: cameraListingId, title: 'Sony A7 IV Body', category: 'cameras', brand: 'Sony', price: 2100000, status: 'Active' },
    },
    {
      id: phoneListingId,
      vendorId: otherVendorId,
      title: 'iPhone 15 Pro Max 256GB Natural Titanium',
      category: 'phones',
      brand: 'Apple',
      priceNaira: 1450000,
      stockQuantity: 1,
      cosmeticGrade: 'Grade A',
      conditionReport: {},
      availabilityType: 'ready_stock',
      conditionType: 'pre_owned',
      isDemo: true,
      payload: { id: phoneListingId, title: 'iPhone 15 Pro Max 256GB', category: 'phones', brand: 'Apple', price: 1450000, status: 'Active' },
    },
  ]);

  // 2. Categories schema & inactive preorder fee policy
  const schemaRes = await api('/api/catalogue/categories-schema');
  assert.equal(schemaRes.status, 200);
  const slugs = schemaRes.json.categories.map((c: any) => c.slug);
  for (const s of ['phones', 'laptops', 'gaming', 'cameras', 'monitors', 'networking', 'storage']) {
    assert.ok(slugs.includes(s), `Missing category ${s}`);
  }

  const feeRes = await api('/api/preorder/fee-policy');
  assert.equal(feeRes.status, 200);
  assert.equal(feeRes.json.liveFeeScheduleVersion, '2026.4');
  assert.equal(feeRes.json.preorderFeePolicy.active, false);
  assert.equal(feeRes.json.preorderFeePolicy.approvalStatus, 'pending_approval');

  // 3. Gaming validation blocks contradictions
  const badGaming = await api(`/api/vendor/listings/${gamingListingId}/details`, {
    method: 'PATCH',
    token: vendorToken,
    body: {
      categoryAttributes: {
        modificationStatus: 'Modified / Jailbroken / Custom Firmware',
        onlineMultiplayerStatus: 'Supported & Clean',
        modificationDetails: '',
      },
    },
  });
  assert.equal(badGaming.status, 400);

  // Valid PS5 update with separate installed games
  const goodGaming = await api(`/api/vendor/listings/${gamingListingId}/details`, {
    method: 'PATCH',
    token: vendorToken,
    body: {
      priceNaira: 695000,
      categoryAttributes: {
        platform: 'PlayStation 5',
        modelVariant: 'PS5 Fat',
        edition: 'Disc Edition',
        controllerCount: 2,
        onlineMultiplayerStatus: 'Supported & Clean',
        modificationStatus: 'Unmodified / Original Firmware',
        gamesInstalled: [
          { title: 'NBA 2K26', format: 'installed_on_console', transferable: false, accountRequired: true },
          { title: 'F1 25', format: 'installed_on_console', transferable: false, accountRequired: true },
        ],
      },
      reason: 'Updated PS5 console disclosure',
    },
  });
  assert.equal(goodGaming.status, 200, JSON.stringify(goodGaming.json));

  // 4. Camera body-only contradiction rejected
  const badCam = await api(`/api/vendor/listings/${cameraListingId}/details`, {
    method: 'PATCH',
    token: vendorToken,
    body: {
      categoryAttributes: {
        kitType: 'body_only',
        includedLens: 'FE 28-70mm f/3.5-5.6',
        shutterCountStatus: 'unknown',
      },
    },
  });
  assert.equal(badCam.status, 400);

  // 5. Cross-vendor IDOR strictly blocked
  const idorEdit = await api(`/api/vendor/listings/${phoneListingId}/details`, {
    method: 'PATCH',
    token: vendorToken,
    body: { priceNaira: 1000 },
  });
  assert.equal(idorEdit.status, 403);

  const idorArchive = await api(`/api/vendor/listings/${phoneListingId}/archive`, {
    method: 'POST',
    token: vendorToken,
  });
  assert.equal(idorArchive.status, 403);

  const idorHist = await api(`/api/vendor/listings/${phoneListingId}/history`, {
    token: vendorToken,
  });
  assert.equal(idorHist.status, 403);

  // 6. Unauthorized preorder listing blocked server-side
  const preBlocked = await api(`/api/vendor/listings/${cameraListingId}/details`, {
    method: 'PATCH',
    token: vendorToken,
    body: {
      availabilityType: 'preorder',
      preorderMeta: {
        sourcingCountry: 'United States',
        sourcingStatus: 'not_yet_ordered',
        estimatedDeliveryDaysMin: 10,
        estimatedDeliveryDaysMax: 21,
        photoKind: 'representative_model',
        conditionExpectation: 'Foreign-Used Excellent',
        delayDisclosure: 'Customs clearance may take 3–5 extra days.',
      },
    },
  });
  assert.equal(preBlocked.status, 403);
  assert.equal(preBlocked.json?.code, 'PREORDER_NOT_AUTHORIZED');

  // 7. Immutable paid order snapshot check
  const snapshotBefore = { title: 'Sony PS5 Fat Disc (Original Snapshot)', price: 680000, edition: 'Disc Edition' };
  await db.insert(orders).values({
    id: orderId,
    orderNumber: `PQA-ORD-${suffix}`,
    vendorId: realVendorId,
    buyerUid: 'demo-buyer',
    listingId: gamingListingId,
    fulfillmentStatus: 'processing',
    paymentStatus: 'paid',
    totalAmount: 683000,
    itemPrice: 680000,
    orderSnapshotJson: snapshotBefore,
    fulfillmentType: 'preorder',
    preorderStage: 'vendor_confirmed',
    delayCount: 0,
    isDemo: true,
    payload: { id: orderId, orderNumber: `PQA-ORD-${suffix}` },
  });

  // Vendor edits listing price again — historical order snapshot MUST remain identical
  const editAfterOrder = await api(`/api/vendor/listings/${gamingListingId}/details`, {
    method: 'PATCH',
    token: vendorToken,
    body: { priceNaira: 720000, reason: 'Price increase for future orders' },
  });
  assert.equal(editAfterOrder.status, 200);
  const [orderAfter] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  assert.deepEqual(orderAfter.orderSnapshotJson, snapshotBefore);

  // Listing history exists and marks future-orders-only
  const histRes = await api(`/api/vendor/listings/${gamingListingId}/history`, { token: vendorToken });
  assert.equal(histRes.status, 200);
  assert.ok(histRes.json.history.length >= 2);
  assert.equal(histRes.json.history[0].appliesToFutureOrdersOnly, true);

  // 8. Preorder milestone security & evidence gates
  const buyerMs = await api(`/api/orders/${orderId}/preorder-milestones`, {
    method: 'POST',
    token: buyerToken,
    body: { stage: 'sourcing_ordered' },
  });
  assert.equal(buyerMs.status, 403);

  const noEvidence = await api(`/api/orders/${orderId}/preorder-milestones`, {
    method: 'POST',
    token: vendorToken,
    body: { stage: 'sourcing_ordered', customerMessage: 'Attempting without PO evidence' },
  });
  assert.equal(noEvidence.status, 400);

  // Admin can advance with audit log
  const adminMs = await api(`/api/orders/${orderId}/preorder-milestones`, {
    method: 'POST',
    token: adminToken,
    body: { stage: 'sourcing_ordered', customerMessage: 'PO verified by Operations' },
  });
  assert.equal(adminMs.status, 201);

  // 9. Delay extension cap enforcement (set delayCount=2 directly to verify 409 block for vendor)
  await db.update(orders).set({ delayCount: 2 }).where(eq(orders.id, orderId));
  const overDelay = await api(`/api/orders/${orderId}/preorder-milestones`, {
    method: 'POST',
    token: vendorToken,
    body: {
      stage: 'supplier_processing',
      status: 'delayed',
      revisedEtaEnd: new Date(Date.now() + 14 * 86400_000).toISOString(),
    },
  });
  assert.equal(overDelay.status, 409);

  // 10. Category-adaptive search & abbreviation expansion
  const s1 = await api('/api/catalogue/search?q=15%20Pro%20Max');
  assert.equal(s1.status, 200);
  assert.ok(s1.json.expandedTerms.some((x: string) => x.includes('iphone 15 pro max')));
  assert.ok(s1.json.items.some((x: any) => x.id === phoneListingId));

  const sGaming = await api('/api/catalogue/search?category=gaming&q=PS5');
  assert.equal(sGaming.status, 200);
  assert.ok(!sGaming.json.adaptiveFilterKeys.includes('ram'));
  assert.ok(sGaming.json.items.some((x: any) => x.id === gamingListingId));

  // 11. Archive & Restore lifecycle
  const arch = await api(`/api/vendor/listings/${cameraListingId}/archive`, { method: 'POST', token: vendorToken });
  assert.equal(arch.status, 200);
  const rest = await api(`/api/vendor/listings/${cameraListingId}/restore`, { method: 'POST', token: vendorToken });
  assert.equal(rest.status, 200);

  // 12. Admin oversight endpoint accessible
  const oversight = await api('/api/admin/preorder/oversight', { token: adminToken });
  assert.equal(oversight.status, 200);
  assert.equal(oversight.json.feePolicy.active, false);
});
