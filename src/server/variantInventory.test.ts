import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  immutableAuditLogs,
  inventoryReservations,
  listings as listingsTable,
  notifications as notificationsTable,
  orders as ordersTable,
  parentOrders as parentOrdersTable,
  paymentHolds as paymentHoldsTable,
  paymentSessions as paymentSessionsTable,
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

test('Variant-Level Inventory Locking, Concurrency Race, Disabled/Tampered Guard, and Order Snapshot Preservation', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();

  const buyer = await demoLogin(baseUrl, 'customer@usedright.demo');
  const vendor = await demoLogin(baseUrl, 'vendor@usedright.demo');
  const admin = await demoLogin(baseUrl, 'admin@usedright.demo');

  const tempListingId = `dev-varlock-${Date.now()}-${crypto.randomInt(100, 999)}`;
  const varAId = `var-a-${Date.now()}`;
  const varBId = `var-b-${Date.now()}`;
  const varDisabledId = `var-dis-${Date.now()}`;

  const createdPaymentRefs: string[] = [];
  const createdOrderIds: string[] = [];
  const createdParentOrderIds: string[] = [];

  const stateRes = await apiJson(baseUrl, '/api/state');
  assert.equal(stateRes.status, 200);
  const seedTemplate =
    stateRes.data.listings.find((l: any) => l.sellerId === 'vendor-1' && !l.isCustomised && l.category === 'phones') ||
    stateRes.data.listings.find((l: any) => l.sellerId === 'vendor-1');
  assert.ok(seedTemplate, 'Expected vendor-1 template listing');

  await upsertListingRecord({
    ...seedTemplate,
    isCustomised: false,
    customisationSpec: undefined,
    id: tempListingId,
    title: 'Variant Lock Test iPhone 15 Pro',
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    price: 750000,
    status: 'Active',
    stockQuantity: 3,
    totalStock: 3,
    colorImages: {
      Blue: ['/assets/images/iphone_15_natural_titanium_1794643998199.jpg'],
      Black: ['/assets/images/iphone_15_space_black_1794643997957.jpg'],
    },
    variations: [
      {
        id: varAId,
        color: 'Blue',
        storage: '128GB',
        grade: 'Grade A',
        cosmeticGrade: 'Grade A',
        price: 750000,
        stockQuantity: 1,
        reservedQuantity: 0,
        soldQuantity: 0,
        disabled: false,
        isAvailable: true,
        batteryHealth: 95,
      },
      {
        id: varBId,
        color: 'Black',
        storage: '256GB',
        grade: 'Grade B',
        cosmeticGrade: 'Grade B',
        price: 790000,
        stockQuantity: 2,
        reservedQuantity: 0,
        soldQuantity: 0,
        disabled: false,
        isAvailable: true,
        batteryHealth: 90,
      },
      {
        id: varDisabledId,
        color: 'Black',
        storage: '128GB',
        grade: 'Grade C',
        cosmeticGrade: 'Grade C',
        price: 620000,
        stockQuantity: 3,
        reservedQuantity: 0,
        soldQuantity: 0,
        disabled: true,
        isAvailable: false,
        batteryHealth: 84,
      },
    ],
  });

  t.after(async () => {
    try {
      if (createdPaymentRefs.length > 0) {
        await db.delete(inventoryReservations).where(inArray(inventoryReservations.sessionReference, createdPaymentRefs));
        await db.delete(paymentSessionsTable).where(inArray(paymentSessionsTable.reference, createdPaymentRefs));
      }
      if (createdOrderIds.length > 0) {
        await db.delete(paymentHoldsTable).where(inArray(paymentHoldsTable.orderId, createdOrderIds));
        await db.delete(notificationsTable).where(inArray(notificationsTable.orderId, createdOrderIds));
        await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
      }
      if (createdParentOrderIds.length > 0) {
        await db.delete(parentOrdersTable).where(inArray(parentOrdersTable.id, createdParentOrderIds));
      }
      await db.delete(immutableAuditLogs).where(eq(immutableAuditLogs.targetId, tempListingId));
      await db.delete(listingsTable).where(eq(listingsTable.id, tempListingId));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 1. Reject disabled variation & unknown variationId
  const disRes = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: tempListingId, variationId: varDisabledId, quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000111',
      idempotencyKey: `idem-dis-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.equal(disRes.status, 409, 'Disabled variation must return 409');

  const unkRes = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: tempListingId, variationId: 'var-does-not-exist', quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000111',
      idempotencyKey: `idem-unk-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.ok(
    unkRes.status === 400 || unkRes.status === 409,
    `Unknown variationId must return 400 or 409, got ${unkRes.status}`
  );

  // 2. Reject negative price tampering (400) and ignore positive tampered client price in favor of DB authority
  const negTamperRes = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [
        {
          listingId: tempListingId,
          variationId: varAId,
          selectedVariation: { id: varAId, price: -100 },
          quantity: 1,
        },
      ],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000111',
      idempotencyKey: `idem-neg-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.equal(negTamperRes.status, 400, 'Negative tampered variation price must return 400');

  const tamperRes = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [
        {
          listingId: tempListingId,
          variationId: varAId,
          selectedVariation: { id: varAId, price: 1500 },
          quantity: 1,
        },
      ],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000111',
      idempotencyKey: `idem-tamper-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.equal(tamperRes.status, 200);
  createdPaymentRefs.push(tamperRes.data.reference);
  assert.equal(tamperRes.data.quote.subtotal, 750000, 'Server must charge authoritative ₦750,000, never tampered ₦1,500');
  await apiJson(baseUrl, `/api/payments/${tamperRes.data.reference}/cancel`, {
    method: 'POST',
    token: buyer.token,
  });

  // 3. Reserve last unit of varA without blocking sibling varB
  const initVarA = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: tempListingId, variationId: varAId, quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000111',
      idempotencyKey: `idem-vara-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.equal(initVarA.status, 200, JSON.stringify(initVarA.data));
  createdPaymentRefs.push(initVarA.data.reference);

  // Sibling varB remains purchasable
  const initVarB = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: tempListingId, variationId: varBId, quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000111',
      idempotencyKey: `idem-varb-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.equal(initVarB.status, 200, 'Sibling varB must remain available while varA is reserved');
  createdPaymentRefs.push(initVarB.data.reference);

  // Second checkout attempt for reserved varA fails with 409
  const blockedVarA = await apiJson(baseUrl, '/api/payments/initialize', {
    method: 'POST',
    token: admin.token,
    body: {
      cartItems: [{ listingId: tempListingId, variationId: varAId, quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: '12 Admiralty Way, Lekki',
      buyerPhone: '+2348030000222',
      idempotencyKey: `idem-blocked-${Date.now()}`,
      demoOutcome: 'pending',
    },
  });
  assert.equal(blockedVarA.status, 409, 'Reserved last unit of varA must return 409 to another buyer');

  // 4. Cancelling payment releases varA reservation
  const cancelRes = await apiJson(baseUrl, `/api/payments/${initVarA.data.reference}/cancel`, {
    method: 'POST',
    token: buyer.token,
  });
  assert.equal(cancelRes.status, 200);
  await apiJson(baseUrl, `/api/payments/${initVarB.data.reference}/cancel`, {
    method: 'POST',
    token: buyer.token,
  });

  // 5. Concurrent checkout race for last unit of varA: exactly 1 succeeds and 1 returns 409
  const [race1, race2] = await Promise.all([
    apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ listingId: tempListingId, variationId: varAId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress: '12 Admiralty Way, Lekki',
        buyerPhone: '+2348030000111',
        idempotencyKey: `idem-race1-${Date.now()}`,
        demoOutcome: 'success',
      },
    }),
    apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: admin.token,
      body: {
        cartItems: [{ listingId: tempListingId, variationId: varAId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress: '12 Admiralty Way, Lekki',
        buyerPhone: '+2348030000222',
        idempotencyKey: `idem-race2-${Date.now()}`,
        demoOutcome: 'success',
      },
    }),
  ]);
  const statuses = [race1.status, race2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409], `Concurrent race must yield one 200 and one 409, got ${statuses}`);

  const winningInit = race1.status === 200 ? race1 : race2;
  const winningToken = race1.status === 200 ? buyer.token : admin.token;
  createdPaymentRefs.push(winningInit.data.reference);

  // Verify payment & settle atomic checkout
  const verifyRes = await apiJson(baseUrl, '/api/payments/verify', {
    method: 'POST',
    token: winningToken,
    body: { reference: winningInit.data.reference },
  });
  assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.data));
  assert.equal(verifyRes.data.verified, true);
  createdParentOrderIds.push(verifyRes.data.parentOrder.id);
  const childOrder = verifyRes.data.childOrders[0];
  createdOrderIds.push(childOrder.id);

  // Check historical snapshot preserves Blue 128GB Excellent @ ₦750,000
  assert.equal(childOrder.selectedVariation?.id, varAId);
  assert.equal(childOrder.selectedVariation?.color, 'Blue');
  assert.equal(childOrder.selectedVariation?.storage, '128GB');
  assert.equal(childOrder.items?.[0]?.unitPriceSnapshot, 750000);
  assert.equal(childOrder.itemPrice, 750000);

  // Vendor now edits & disables varA and raises varB price via PATCH /api/vendor/listings/:id
  const stateAfterBuy = await apiJson(baseUrl, '/api/state');
  const updatedListing = stateAfterBuy.data.listings.find((l: any) => l.id === tempListingId);
  assert.ok(updatedListing);
  const varAAfter = updatedListing.variations.find((v: any) => v.id === varAId);
  const varBAfter = updatedListing.variations.find((v: any) => v.id === varBId);
  assert.equal(varAAfter.soldQuantity, 1);
  assert.equal(varAAfter.stockQuantity, 0);
  assert.equal(varBAfter.stockQuantity, 2, 'Sibling varB stock must stay completely intact');

  const patchRes = await apiJson(baseUrl, `/api/vendor/listings/${tempListingId}`, {
    method: 'PATCH',
    token: vendor.token,
    body: {
      variations: updatedListing.variations.map((v: any) =>
        v.id === varAId
          ? { ...v, price: 990000, disabled: true }
          : v
      ),
      reason: 'Vendor repriced and disabled sold variation',
    },
  });
  assert.equal(patchRes.status, 200, JSON.stringify(patchRes.data));

  // Verify existing order snapshot remains immutable at ₦750,000!
  const ordersAfterPatch = await apiJson(baseUrl, '/api/state', { token: winningToken });
  const fetchedOrder = ordersAfterPatch.data.orders.find((o: any) => o.id === childOrder.id);
  assert.ok(fetchedOrder);
  assert.equal(fetchedOrder.itemPrice, 750000);
  assert.equal(fetchedOrder.selectedVariation?.price, 750000);
  assert.equal(fetchedOrder.selectedVariation?.id, varAId);
});
