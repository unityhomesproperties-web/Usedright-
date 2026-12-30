import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  customiseHandoverRecords,
  customiseProgressEvents,
  customiseRequests,
  customiseScopeChanges,
  customiseServices,
  immutableAuditLogs,
  inventoryReservations,
  legalAcceptances,
  listingAccessoryLinks,
  listings as listingsTable,
  notifications as notificationsTable,
  orders as ordersTable,
  parentOrders as parentOrdersTable,
  paymentHolds as paymentHoldsTable,
  paymentSessions as paymentSessionsTable,
  returnCaseEvents,
  returnCases,
  starterPackItems,
  starterPacks,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { upsertListingRecord } from './repository.ts';

async function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral test port');
  }
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function apiJson(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function demoLogin(baseUrl: string, email: string) {
  const res = await apiJson(baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email },
  });
  assert.equal(res.status, 200, `demoLogin failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data as { token: string; user: any; staffProfile: any };
}

test('Phase 3 End-to-End Integration Suite: Starter Packs, Compatibility, Promo Release, 30-Day Returns, Legal CMS & Customise', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();

  const buyer = await demoLogin(baseUrl, 'customer@usedright.demo');
  const vendor = await demoLogin(baseUrl, 'vendor@usedright.demo');
  const admin = await demoLogin(baseUrl, 'admin@usedright.demo');

  const createdListingIds: string[] = [];
  const createdPackIds: string[] = [];
  const createdLinkIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdParentOrderIds: string[] = [];
  const createdPaymentRefs: string[] = [];
  const createdReturnIds: string[] = [];
  const createdCustomiseReqIds: string[] = [];
  const createdLegalAcceptanceIds: string[] = [];

  const stateRes = await apiJson(baseUrl, '/api/state');
  assert.equal(stateRes.status, 200);
  const allListings: any[] = stateRes.data.listings;

  const vendor1Phone = allListings.find(
    (l) => l.sellerId === 'vendor-1' && l.category === 'phones' && l.status === 'Active' && (l.stockQuantity ?? 1) >= 1
  );
  const otherVendorItem = allListings.find((l) => l.sellerId !== 'vendor-1' && l.status === 'Active');
  assert.ok(vendor1Phone, 'Expected an active phone listing for vendor-1');
  assert.ok(otherVendorItem, 'Expected an active listing from another vendor');

  // Create dedicated accessory listing under vendor-1 for deterministic stock/compatibility testing
  const tempAccId = `dev-p3-acc-${Date.now()}-${crypto.randomInt(100, 999)}`;
  createdListingIds.push(tempAccId);
  await upsertListingRecord({
    ...vendor1Phone,
    id: tempAccId,
    category: 'accessories',
    subcategory: 'Chargers',
    brand: 'Apple',
    model: '20W USB-C Power Adapter',
    title: 'Phase 3 Test Apple 20W Fast Charger',
    price: 25000,
    originalPrice: 32000,
    stockQuantity: 4,
    totalStock: 4,
    status: 'Active',
    isSold: false,
    variations: undefined,
    compatibilityProfile: {
      connectorType: 'Lightning',
      deviceModels: [vendor1Phone.model],
      accessoryType: 'Chargers',
    },
  });

  // Ensure phone has at least 3 stock so atomic checkout test leaves clean room
  const originalPhoneStock = vendor1Phone.stockQuantity ?? 1;
  const tempPhoneId = `dev-p3-phone-${Date.now()}-${crypto.randomInt(100, 999)}`;
  createdListingIds.push(tempPhoneId);
  await upsertListingRecord({
    ...vendor1Phone,
    id: tempPhoneId,
    title: 'Phase 3 Test Apple iPhone 13 Pro 256GB',
    model: 'iPhone 13 Pro',
    price: 380000,
    stockQuantity: 3,
    totalStock: 3,
    status: 'Active',
    isSold: false,
    variations: undefined,
  });

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (createdReturnIds.length > 0) {
      await db.delete(returnCaseEvents).where(inArray(returnCaseEvents.returnCaseId, createdReturnIds));
      await db.delete(returnCases).where(inArray(returnCases.id, createdReturnIds));
    }
    if (createdCustomiseReqIds.length > 0) {
      await db.delete(customiseProgressEvents).where(inArray(customiseProgressEvents.requestId, createdCustomiseReqIds));
      await db.delete(customiseScopeChanges).where(inArray(customiseScopeChanges.requestId, createdCustomiseReqIds));
      await db.delete(customiseHandoverRecords).where(inArray(customiseHandoverRecords.requestId, createdCustomiseReqIds));
      await db.delete(customiseRequests).where(inArray(customiseRequests.id, createdCustomiseReqIds));
    }
    if (createdPackIds.length > 0) {
      await db.delete(starterPackItems).where(inArray(starterPackItems.starterPackId, createdPackIds));
      await db.delete(starterPacks).where(inArray(starterPacks.id, createdPackIds));
    }
    if (createdLinkIds.length > 0) {
      await db.delete(listingAccessoryLinks).where(inArray(listingAccessoryLinks.id, createdLinkIds));
    }
    if (createdPaymentRefs.length > 0) {
      await db.delete(inventoryReservations).where(inArray(inventoryReservations.sessionReference, createdPaymentRefs));
      await db.delete(paymentSessionsTable).where(inArray(paymentSessionsTable.reference, createdPaymentRefs));
    }
    if (createdOrderIds.length > 0) {
      await db.delete(paymentHoldsTable).where(inArray(paymentHoldsTable.orderId, createdOrderIds));
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdParentOrderIds.length > 0) {
      await db.delete(parentOrdersTable).where(inArray(parentOrdersTable.id, createdParentOrderIds));
    }
    if (createdListingIds.length > 0) {
      await db.delete(listingsTable).where(inArray(listingsTable.id, createdListingIds));
    }
    if (createdLegalAcceptanceIds.length > 0) {
      await db.delete(legalAcceptances).where(inArray(legalAcceptances.id, createdLegalAcceptanceIds));
    }
  });

  await t.test('1. Starter Packs enforce same-vendor guard, below-individual price validation, and atomic component stock deduction', async () => {
    // Reject cross-vendor item
    const crossVendorRes = await apiJson(baseUrl, '/api/vendor/starter-packs', {
      method: 'POST',
      token: vendor.token,
      body: {
        title: 'Cross Vendor Bad Bundle',
        mainListingId: tempPhoneId,
        accessories: [{ listingId: otherVendorItem.id, quantity: 1 }],
        packagePriceNaira: 390000,
      },
    });
    assert.equal(crossVendorRes.status, 403);

    // Reject bundle price above combined individual sum (380k + 25k = 405k)
    const overpricedRes = await apiJson(baseUrl, '/api/vendor/starter-packs', {
      method: 'POST',
      token: vendor.token,
      body: {
        title: 'Overpriced Test Bundle',
        mainListingId: tempPhoneId,
        accessories: [{ listingId: tempAccId, quantity: 1 }],
        packagePriceNaira: 450000,
      },
    });
    assert.equal(overpricedRes.status, 400);

    // Create valid Starter Pack (380k + 25k = 405k -> 392k bundle)
    const validRes = await apiJson(baseUrl, '/api/vendor/starter-packs', {
      method: 'POST',
      token: vendor.token,
      body: {
        title: 'iPhone 13 Pro Power Starter Pack',
        description: 'Phone + 20W Fast Charger bundled from Prime Mobile Store.',
        mainListingId: tempPhoneId,
        accessories: [{ listingId: tempAccId, quantity: 1 }],
        packagePriceNaira: 392000,
      },
    });
    assert.equal(validRes.status, 201, JSON.stringify(validRes.data));
    const packId = validRes.data.starterPack.id;
    createdPackIds.push(packId);
    assert.equal(validRes.data.starterPack.availableStock, 3); // capped by min(3, 4)

    // Checkout & verify Starter Pack order atomically decrements both component stocks
    const initRes = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ starterPackId: packId, listingId: tempPhoneId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        buyerPhone: '+2348038924192',
        idempotencyKey: `sp-idem-${Date.now()}`,
        deliveryAddress: {
          recipientName: 'Ayodele Olayinka',
          phone: '+2348038924192',
          street: '14 Admiralty Way',
          city: 'Lekki',
          state: 'Lagos State',
        },
      },
    });
    assert.equal(initRes.status, 200, JSON.stringify(initRes.data));
    const ref = initRes.data.reference;
    assert.ok(ref, 'Expected payment reference from initialize response');
    createdPaymentRefs.push(ref);

    const verifyRes = await apiJson(baseUrl, '/api/payments/verify', {
      method: 'POST',
      token: buyer.token,
      body: { reference: ref },
    });
    assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.data));
    assert.equal(verifyRes.data.verified, true);
    createdParentOrderIds.push(verifyRes.data.parentOrder.id);
    for (const o of verifyRes.data.childOrders || []) {
      createdOrderIds.push(o.id);
      assert.equal(o.warranty?.returnWindowDays, 30);
    }

    const afterPhone = await db.select().from(listingsTable).where(eq(listingsTable.id, tempPhoneId)).limit(1);
    const afterAcc = await db.select().from(listingsTable).where(eq(listingsTable.id, tempAccId)).limit(1);
    assert.equal(afterPhone[0].stockQuantity, 2);
    assert.equal(afterAcc[0].stockQuantity, 3);
  });

  await t.test('2. Compatibility linking and Admin moderation disable exclude flagged links from PDP recommendations', async () => {
    const linkRes = await apiJson(baseUrl, `/api/vendor/listings/${tempPhoneId}/compatible-accessories`, {
      method: 'POST',
      token: vendor.token,
      body: {
        accessoryListingId: tempAccId,
        compatibilityNotes: 'Tested Lightning power delivery',
      },
    });
    assert.equal(linkRes.status, 201, JSON.stringify(linkRes.data));
    const linkId = linkRes.data.link.id;
    createdLinkIds.push(linkId);

    const beforeAdmin = await apiJson(baseUrl, `/api/listings/${tempPhoneId}/compatible-accessories`);
    assert.equal(beforeAdmin.status, 200);
    assert.ok(
      beforeAdmin.data.accessories.some((a: any) => a.listing.id === tempAccId),
      'Expected linked accessory in compatible-accessories response'
    );

    const modRes = await apiJson(baseUrl, `/api/admin/compatibility/${linkId}/moderate`, {
      method: 'POST',
      token: admin.token,
      body: { disabled: true, reason: 'Testing admin compatibility moderation guard.' },
    });
    assert.equal(modRes.status, 200);

    const afterAdmin = await apiJson(baseUrl, `/api/listings/${tempPhoneId}/compatible-accessories`);
    assert.equal(afterAdmin.status, 200);
    assert.equal(
      afterAdmin.data.accessories.some((a: any) => a.listing.id === tempAccId),
      false,
      'Admin-disabled accessory link must not be returned'
    );
  });

  await t.test('3. Checkout promo code evaluation (URPLUGSAVE) and payment cancellation releases inventory reservations', async () => {
    const quoteRes = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ listingId: tempPhoneId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        promoCode: 'URPLUGSAVE',
      },
    });
    assert.equal(quoteRes.status, 200, JSON.stringify(quoteRes.data));
    assert.equal(quoteRes.data.campaignEvaluation.promoCodeStatus, 'applied');
    assert.ok(quoteRes.data.campaignEvaluation.campaignDiscountTotal >= 10000);

    // Initialize a session (creates active inventory reservation), then cancel -> releases reservation
    const initRes = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ listingId: tempPhoneId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        buyerPhone: '+2348038924192',
        idempotencyKey: `res-rel-${Date.now()}`,
        demoOutcome: 'pending',
        deliveryAddress: {
          recipientName: 'Ayodele Olayinka',
          phone: '+2348038924192',
          street: '14 Admiralty Way',
          city: 'Lekki',
          state: 'Lagos State',
        },
      },
    });
    assert.equal(initRes.status, 200, JSON.stringify(initRes.data));
    const ref = initRes.data.reference;
    assert.ok(ref, 'Expected payment reference from initialize response');
    createdPaymentRefs.push(ref);

    const activeRows = await db
      .select()
      .from(inventoryReservations)
      .where(eq(inventoryReservations.sessionReference, ref));
    assert.ok(activeRows.some((r) => r.status === 'active'));

    const cancelRes = await apiJson(baseUrl, `/api/payments/${ref}/cancel`, {
      method: 'POST',
      token: buyer.token,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.reservationsReleased, true);

    const releasedRows = await db
      .select()
      .from(inventoryReservations)
      .where(eq(inventoryReservations.sessionReference, ref));
    assert.ok(releasedRows.every((r) => r.status === 'released'));
  });

  await t.test('4. Mandatory 30-day return case assigns 100% vendor return delivery and ₦0 customer share on approved returns', async () => {
    const deliveredOrderId = createdOrderIds[0];
    assert.ok(deliveredOrderId, 'Expected created order from test 1');
    const existingRows = await db.select().from(ordersTable).where(eq(ordersTable.id, deliveredOrderId)).limit(1);
    const existingOrder = existingRows[0];
    const nowIso = new Date().toISOString();
    await db
      .update(ordersTable)
      .set({
        fulfillmentStatus: 'Delivered',
        payload: { ...(existingOrder.payload as any), fulfillmentStatus: 'Delivered', deliveredAt: nowIso },
      })
      .where(eq(ordersTable.id, deliveredOrderId));

    const faultRes = await apiJson(baseUrl, '/api/returns', {
      method: 'POST',
      token: buyer.token,
      body: {
        orderId: deliveredOrderId,
        reason: 'undisclosed_fault',
        description: 'Speaker crackles continuously on calls, not disclosed on listing.',
        returnDeliveryCostNaira: 4000,
      },
    });
    assert.equal(faultRes.status, 201, JSON.stringify(faultRes.data));
    createdReturnIds.push(faultRes.data.returnCase.id);
    assert.equal(faultRes.data.returnCase.isVoluntaryGoodwill, false);
    assert.equal(faultRes.data.returnCase.vendorDeliveryShareNaira, 4000);
    assert.equal(faultRes.data.returnCase.buyerDeliveryShareNaira, 0);

    // Duplicate concurrent open return on the same order must be blocked with 409
    const dupReturnRes = await apiJson(baseUrl, '/api/returns', {
      method: 'POST',
      token: buyer.token,
      body: {
        orderId: deliveredOrderId,
        reason: 'goodwill_change_of_mind',
        description: 'Attempting duplicate concurrent return while first is active.',
        returnDeliveryCostNaira: 4000,
      },
    });
    assert.equal(dupReturnRes.status, 409);

    // Close the first return case so we can verify goodwill return also assigns 100% vendor / ₦0 customer delivery
    const closeFaultRes = await apiJson(baseUrl, `/api/admin/returns/${faultRes.data.returnCase.id}/resolve`, {
      method: 'POST',
      token: admin.token,
      body: {
        status: 'closed',
        adminDecision: 'Closed fault claim after buyer withdrew to file goodwill return.',
      },
    });
    assert.equal(closeFaultRes.status, 200, JSON.stringify(closeFaultRes.data));

    const goodwillRes = await apiJson(baseUrl, '/api/returns', {
      method: 'POST',
      token: buyer.token,
      body: {
        orderId: deliveredOrderId,
        reason: 'goodwill_change_of_mind',
        description: 'Device works as advertised, requesting voluntary goodwill return within 30 days.',
        returnDeliveryCostNaira: 4000,
      },
    });
    assert.equal(goodwillRes.status, 201, JSON.stringify(goodwillRes.data));
    createdReturnIds.push(goodwillRes.data.returnCase.id);
    assert.equal(goodwillRes.data.returnCase.isVoluntaryGoodwill, true);
    assert.equal(goodwillRes.data.returnCase.vendorDeliveryShareNaira, 4000);
    assert.equal(goodwillRes.data.returnCase.buyerDeliveryShareNaira, 0);
  });

  await t.test('5. Legal Documents CMS seeds all 7 documents, blocks unresolved [INSERT ...] placeholders with 422, and persists acceptance', async () => {
    const docsRes = await apiJson(baseUrl, '/api/legal/documents');
    assert.equal(docsRes.status, 200);
    const docs: any[] = docsRes.data.documents;
    assert.ok(docs.length >= 11, `Expected at least 11 seeded legal docs, got ${docs.length}`);
    const slugs = new Set(docs.map((d) => d.slug));
    for (const expectedSlug of [
      'customer-terms-and-conditions',
      'vendor-agreement',
      'privacy-policy',
      'biometric-verification-notice',
      'returns-and-refund-policy',
      'warranty-policy',
      'customised-devices-policy',
      'delivery-and-shipping-policy',
      'cancellation-policy',
      'dispute-resolution-policy',
      'payment-and-service-fee-policy',
    ]) {
      assert.ok(slugs.has(expectedSlug), `Missing legal doc slug: ${expectedSlug}`);
    }

    const returnsDoc = docs.find((d) => d.slug === 'returns-and-refund-policy');
    const draftVersionId = returnsDoc?.latestDraftVersion?.id;
    assert.ok(draftVersionId);

    const pubFail = await apiJson(baseUrl, `/api/admin/legal/versions/${draftVersionId}/publish`, {
      method: 'POST',
      token: admin.token,
      body: { effectiveDateLabel: '2026-12-01' },
    });
    assert.equal(pubFail.status, 422);
    assert.ok(Array.isArray(pubFail.data.unresolvedPlaceholders) && pubFail.data.unresolvedPlaceholders.length > 0);

    const acceptRes = await apiJson(baseUrl, '/api/legal/accept', {
      method: 'POST',
      token: buyer.token,
      body: { slug: 'returns-and-refund-policy', context: 'phase3_test_acceptance' },
    });
    assert.equal(acceptRes.status, 201, JSON.stringify(acceptRes.data));
    createdLegalAcceptanceIds.push(acceptRes.data.acceptance.id);
  });

  await t.test('6. Customise Marketplace enforces base-model honesty, masked IMEI handover, and customer scope-change approval', async () => {
    const deceptiveListing = await apiJson(baseUrl, '/api/vendor/customise/listings', {
      method: 'POST',
      token: vendor.token,
      body: {
        title: 'Brand-New iPhone 17 Pro Max 256GB Desert Titanium',
        category: 'phones',
        brand: 'Apple',
        model: 'iPhone XR',
        price: 280000,
        images: [vendor1Phone.images[0]],
        originalManufacturer: 'Apple',
        originalModel: 'iPhone XR',
        requestedFinish: '17 Pro Desert Titanium',
        modifiedParts: ['Rear Housing'],
        originalPartsRetained: ['Logic Board', 'Face ID Module'],
        warrantyImpactNotes: 'IP67 seal replaced with adhesive seal.',
        disclosureStatement: 'Original Apple iPhone XR converted into a 17 Pro style housing.',
      },
    });
    assert.equal(deceptiveListing.status, 400);

    const honestListing = await apiJson(baseUrl, '/api/vendor/customise/listings', {
      method: 'POST',
      token: vendor.token,
      body: {
        title: 'Customised iPhone XR (17 Pro Desert Titanium Housing Build)',
        category: 'phones',
        brand: 'Apple',
        model: 'iPhone XR',
        price: 260000,
        images: [vendor1Phone.images[0]],
        originalManufacturer: 'Apple',
        originalModel: 'iPhone XR',
        requestedFinish: '17 Pro Desert Titanium',
        modifiedParts: ['Rear Housing', 'New 100% Battery'],
        originalPartsRetained: ['Apple A12 Logic Board', 'Face ID Module'],
        warrantyImpactNotes: '3-month Prime Mobile warranty covers custom build workmanship.',
        disclosureStatement: 'Original Apple iPhone XR chassis upgraded to Titanium style rear frame.',
      },
    });
    assert.equal(honestListing.status, 201, JSON.stringify(honestListing.data));
    createdListingIds.push(honestListing.data.listing.id);

    // Customer submits request -> Vendor quotes -> Customer accepts & demo pays -> Vendor records masked IMEI handover -> Scope change requires approval
    const reqRes = await apiJson(baseUrl, '/api/customise/requests', {
      method: 'POST',
      token: buyer.token,
      body: {
        vendorId: 'vendor-1',
        mode: 'customer_owned',
        originalManufacturer: 'Apple',
        originalModel: 'iPhone 13 Pro',
        requestedFinish: 'Matte Emerald Titanium Frame',
        workScope: 'Replace scratched rear frame with Matte Emerald Titanium conversion kit.',
      },
    });
    assert.equal(reqRes.status, 201, JSON.stringify(reqRes.data));
    const reqId = reqRes.data.request.id;
    createdCustomiseReqIds.push(reqId);

    const quoteRes = await apiJson(baseUrl, `/api/vendor/customise/requests/${reqId}/quote`, {
      method: 'POST',
      token: vendor.token,
      body: {
        quoteAmountNaira: 95000,
        quoteNotes: 'Includes precision frame swap and fresh waterproof adhesive seal.',
      },
    });
    assert.equal(quoteRes.status, 200);

    const acceptQuoteRes = await apiJson(baseUrl, `/api/customise/requests/${reqId}/quote-decision`, {
      method: 'POST',
      token: buyer.token,
      body: { decision: 'accept' },
    });
    assert.equal(acceptQuoteRes.status, 200);

    const payRes = await apiJson(baseUrl, `/api/customise/requests/${reqId}/pay`, {
      method: 'POST',
      token: buyer.token,
    });
    assert.equal(payRes.status, 200, JSON.stringify(payRes.data));
    assert.equal(payRes.data.request.status, 'paid');

    const handoverRes = await apiJson(baseUrl, `/api/vendor/customise/requests/${reqId}/handover`, {
      method: 'POST',
      token: vendor.token,
      body: {
        direction: 'inbound_to_vendor',
        deviceIdentity: 'Apple iPhone 13 Pro 256GB',
        imeiOrSerial: '358881112224321',
        existingCondition: 'Light frame scuffs, screen clean, Face ID working.',
        accessoriesReceived: ['SIM Tray'],
      },
    });
    assert.equal(handoverRes.status, 201, JSON.stringify(handoverRes.data));
    assert.equal(handoverRes.data.handover.imeiLast4, '4321');
    assert.equal('encryptedImeiOrSerial' in handoverRes.data.handover, false);

    const scopeRes = await apiJson(baseUrl, `/api/vendor/customise/requests/${reqId}/scope-change`, {
      method: 'POST',
      token: vendor.token,
      body: {
        description: 'Replace swollen original battery cell discovered during intake.',
        additionalCostNaira: 25000,
      },
    });
    assert.equal(scopeRes.status, 201);
    const changeId = scopeRes.data.scopeChange.id;

    // Cannot mark completed while scope-change approval is pending
    const blockedComplete = await apiJson(baseUrl, `/api/vendor/customise/requests/${reqId}/progress`, {
      method: 'POST',
      token: vendor.token,
      body: { stage: 'completed', note: 'Trying to complete early' },
    });
    assert.equal(blockedComplete.status, 409);

    // Customer approves scope change -> total updates 95,000 + 25,000 = 120,000
    const approveScope = await apiJson(
      baseUrl,
      `/api/customise/requests/${reqId}/scope-change/${changeId}/decision`,
      {
        method: 'POST',
        token: buyer.token,
        body: { decision: 'approve' },
      }
    );
    assert.equal(approveScope.status, 200);

    const listReqs = await apiJson(baseUrl, '/api/customise/requests', { token: buyer.token });
    const updatedReq = listReqs.data.requests.find((r: any) => r.id === reqId);
    assert.equal(updatedReq.quoteAmountNaira, 120000);
    assert.equal(updatedReq.handovers[0].imeiLast4, '4321');
    assert.equal(updatedReq.handovers[0].encryptedImeiOrSerial, undefined);
  });

  await t.test('7. Vendor Draft -> Publish, Replaced-Body persistence, grouped variation starting price recalculation, and Starter Pack promoLabel update', async () => {
    const draftRes = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendor.token,
      body: {
        title: 'Apple iPhone 14 Pro (Replaced Back Glass, Multi-Grade Draft)',
        category: 'phones',
        condition: 'Foreign-Used',
        brand: 'Apple',
        model: 'iPhone 14 Pro',
        color: 'Space Black',
        storage: '128GB',
        price: 540000,
        cosmeticGrade: 'Grade B',
        stockQuantity: 3,
        status: 'Draft',
        images: [vendor1Phone.images[0]],
        isBodyReplaced: true,
        replacedBodySpec: {
          hasReplacedBody: true,
          replacedComponents: ['back_cover'],
          partOrigin: 'Original',
          evidenceAvailable: true,
          affectsStandardAccessoryFit: false,
          disclosureSummary: 'Rear glass replaced with OEM donor panel.',
        },
        variations: [
          {
            id: 'var-test-draft-c',
            color: 'Space Black',
            storage: '128GB',
            grade: 'Grade C',
            price: 490000,
            stockQuantity: 1,
            isAvailable: true,
            batteryHealth: 83,
          },
          {
            id: 'var-test-draft-a',
            color: 'Deep Purple',
            storage: '256GB',
            grade: 'Grade A',
            price: 590000,
            stockQuantity: 2,
            isAvailable: true,
            batteryHealth: 94,
          },
        ],
      },
    });
    assert.equal(draftRes.status, 201, JSON.stringify(draftRes.data));
    const draftId = draftRes.data.listing.id;
    createdListingIds.push(draftId);
    assert.equal(draftRes.data.listing.status, 'Draft');
    assert.equal(draftRes.data.listing.isBodyReplaced, true);
    assert.equal(draftRes.data.listing.price, 490000);

    // Publish and mark cheapest Grade C out of stock -> parent starting price recalculates to ₦590,000
    const patchRes = await apiJson(baseUrl, `/api/vendor/listings/${draftId}`, {
      method: 'PATCH',
      token: vendor.token,
      body: {
        status: 'Active',
        variations: [
          {
            id: 'var-test-draft-c',
            color: 'Space Black',
            storage: '128GB',
            grade: 'Grade C',
            price: 490000,
            stockQuantity: 0,
            isAvailable: false,
            batteryHealth: 83,
          },
          {
            id: 'var-test-draft-a',
            color: 'Deep Purple',
            storage: '256GB',
            grade: 'Grade A',
            price: 590000,
            stockQuantity: 2,
            isAvailable: true,
            batteryHealth: 94,
          },
        ],
      },
    });
    assert.equal(patchRes.status, 200, JSON.stringify(patchRes.data));
    assert.equal(patchRes.data.listing.status, 'Active');
    assert.equal(patchRes.data.listing.price, 590000);

    // Update Starter Pack promoLabel & price
    const spId = createdPackIds[0];
    if (spId) {
      const spPatch = await apiJson(baseUrl, `/api/vendor/starter-packs/${spId}`, {
        method: 'PATCH',
        token: vendor.token,
        body: {
          packagePriceNaira: 390000,
          promoLabel: '🔥 PRO STARTER PACK',
        },
      });
      assert.equal(spPatch.status, 200, JSON.stringify(spPatch.data));
      assert.equal(spPatch.data.starterPack.promoLabel, '🔥 PRO STARTER PACK');
      assert.equal(spPatch.data.starterPack.bundlePrice, 390000);
    }
  });

  void originalPhoneStock;
});

