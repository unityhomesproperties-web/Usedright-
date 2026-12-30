import assert from 'node:assert/strict';
import test from 'node:test';
import { db } from '../db/index.ts';
import { ledgerEntries, ledgerJournals, listings, orders } from '../db/schema.ts';
import { eq } from 'drizzle-orm';

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const DEMO_PW = process.env.URPLUG_FULL_DEMO_PASSWORD || 'UrPlugDemo!2026';

async function apiJson(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

async function login(email: string): Promise<{ token: string; user: any }> {
  const res = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email, password: DEMO_PW },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.json)}`);
  assert.ok(res.json.token, `Missing token for ${email}`);
  return { token: res.json.token, user: res.json.user };
}

test('Preorder Sourcing Country, Estimated Delivery Window & One-Payment Delivery E2E', async () => {
  const preorderVendor = await login('preorder.vendor@usedright.demo');
  const buyer = await login('demo.buyer@usedright.demo');

  // 1. Verify compare & batch quote endpoints return canonical sourcing country + delivery window
  const batchRes = await apiJson('/api/delivery/quotes/batch', {
    method: 'POST',
    body: {
      destinationState: 'Abuja (FCT)',
      destinationCity: 'Wuse II',
      listingIds: ['full-demo-lst-02', 'po-demo-lst-po-iphone'],
    },
  });
  assert.equal(batchRes.status, 200, JSON.stringify(batchRes.json));
  const fullDemoQuote = batchRes.json.quotesByListingId['full-demo-lst-02'];
  assert.equal(fullDemoQuote.sourcingCountry, 'United States');
  assert.equal(fullDemoQuote.sourcingCountryCode, 'US');
  assert.equal(fullDemoQuote.estimatedDeliveryWindowLabel, 'Estimated delivery: 10–16 days');
  assert.equal(fullDemoQuote.configured, true);
  const expectedAbujaFee = Number(fullDemoQuote.deliveryEstimate.totalDeliveryFeeNaira);
  assert.ok(expectedAbujaFee > 3500, `Expected custom vendor-managed Abuja fee > 3500 legacy cap, got ${expectedAbujaFee}`);

  const unconfiguredQuote = batchRes.json.quotesByListingId['po-demo-lst-po-iphone'];
  assert.equal(unconfiguredQuote.sourcingCountry, 'China');
  assert.equal(unconfiguredQuote.sourcingCountryCode, 'CN');
  assert.equal(unconfiguredQuote.configured, false);

  // 2. Verify checkout/quote flags unconfigured preorder dispatch location (no invented fee)
  const unconfCheckoutQuote = await apiJson('/api/checkout/quote', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: 'po-demo-lst-po-iphone', quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      destinationState: 'Lagos State',
      destinationCity: 'Ikeja',
    },
  });
  assert.equal(unconfCheckoutQuote.status, 200);
  assert.ok(
    Array.isArray(unconfCheckoutQuote.json.unconfiguredPreorderVendors) &&
      unconfCheckoutQuote.json.unconfiguredPreorderVendors.length === 1,
    `Expected unconfiguredPreorderVendors, got: ${JSON.stringify(unconfCheckoutQuote.json)}`
  );

  // 3. Verify /payments/initialize blocks unconfigured preorder dispatch with 409
  const blockedInit = await apiJson('/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: 'po-demo-lst-po-iphone', quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      destinationState: 'Lagos State',
      destinationCity: 'Ikeja',
      deliveryAddress: {
        fullName: 'Demo Buyer',
        phone: '08030001122',
        street: '10 Allen Ave',
        city: 'Ikeja',
        state: 'Lagos State',
      },
      idempotencyKey: `e2e-block-${Date.now()}`,
      demoOutcome: 'success',
    },
  });
  assert.equal(blockedInit.status, 409, JSON.stringify(blockedInit.json));
  assert.equal(blockedInit.json.code, 'DELIVERY_NOT_CONFIGURED');

  // Ensure demo preorder vendor has accepted the Vendor Preorder Agreement
  const acceptPolicyRes = await apiJson('/api/preorder/policy-accept', {
    method: 'POST',
    token: preorderVendor.token,
    body: { policyType: 'vendor', context: 'e2e_preorder_test' },
  });
  assert.ok(acceptPolicyRes.ok, `Expected policy-accept ok, got ${acceptPolicyRes.status}: ${JSON.stringify(acceptPolicyRes.json)}`);

  // 4. Verify backend PATCH validation rejects free-text country & invalid delivery window
  const [origRow] = await db.select().from(listings).where(eq(listings.id, 'full-demo-lst-02'));
  assert.ok(origRow, 'full-demo-lst-02 must exist');
  const origMeta = origRow.preorderMetaJson as Record<string, any>;

  const badCountry = await apiJson('/api/vendor/listings/full-demo-lst-02/details', {
    method: 'PATCH',
    token: preorderVendor.token,
    body: {
      availabilityType: 'preorder',
      preorderMeta: {
        ...origMeta,
        sourcingCountryCode: undefined,
        sourcingCountry: 'Totally Made Up Country',
      },
    },
  });
  assert.equal(badCountry.status, 400, `Expected 400 for invalid country, got ${badCountry.status}: ${JSON.stringify(badCountry.json)}`);

  const badWindow = await apiJson('/api/vendor/listings/full-demo-lst-02/details', {
    method: 'PATCH',
    token: preorderVendor.token,
    body: {
      availabilityType: 'preorder',
      preorderMeta: {
        ...origMeta,
        estimatedDeliveryMin: 20,
        estimatedDeliveryMax: 10,
        estimatedDeliveryUnit: 'days',
      },
    },
  });
  assert.equal(badWindow.status, 400, `Expected 400 for min > max, got ${badWindow.status}: ${JSON.stringify(badWindow.json)}`);

  // 5. Full one-payment preorder checkout to Abuja (FCT) — vendor-managed fee (NOT legacy ₦3,500)
  const quoteRes = await apiJson('/api/checkout/quote', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: 'full-demo-lst-02', quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      destinationState: 'Abuja (FCT)',
      destinationCity: 'Wuse II',
    },
  });
  assert.equal(quoteRes.status, 200);
  assert.equal(quoteRes.json.quote.deliveryFeeTotal, expectedAbujaFee);
  assert.equal(quoteRes.json.deliveryPricingMode, 'vendor_managed');

  const initRes = await apiJson('/api/payments/initialize', {
    method: 'POST',
    token: buyer.token,
    body: {
      cartItems: [{ listingId: 'full-demo-lst-02', quantity: 1 }],
      deliveryMethod: 'usedright_delivery',
      destinationState: 'Abuja (FCT)',
      destinationCity: 'Wuse II',
      deliveryAddress: {
        fullName: 'Demo Buyer',
        phone: '08030001122',
        street: '14 Aminu Kano Crescent',
        city: 'Wuse II',
        state: 'Abuja (FCT)',
      },
      idempotencyKey: `e2e-po-onepay-${Date.now()}`,
      demoOutcome: 'success',
    },
  });
  assert.equal(initRes.status, 200, JSON.stringify(initRes.json));
  assert.equal(initRes.json.quote.deliveryFeeTotal, expectedAbujaFee, 'initialize must return effectiveQuote with vendor-managed fee');
  assert.equal(initRes.json.amount, initRes.json.quote.totalAmount);

  const verifyRes = await apiJson('/api/payments/verify', {
    method: 'POST',
    token: buyer.token,
    body: { reference: initRes.json.reference },
  });
  assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.json));
  assert.equal(verifyRes.json.verified, true);
  const childOrder = verifyRes.json.childOrders[0];
  assert.ok(childOrder, 'Expected child order');
  assert.equal(childOrder.deliveryFee, expectedAbujaFee);

  // 6. Verify immutable DB orderSnapshotJson & balanced ledger entry separating product vs delivery
  const [ordRow] = await db.select().from(orders).where(eq(orders.id, childOrder.id));
  assert.ok(ordRow);
  const snap = ordRow.orderSnapshotJson as Record<string, any>;
  assert.equal(snap.sourcingCountry, 'United States');
  assert.equal(snap.sourcingCountryCode, 'US');
  assert.equal(snap.estimatedDeliveryLabel, 'Estimated delivery: 10–16 days');
  assert.equal(snap.deliveryFee, expectedAbujaFee);
  assert.equal(snap.deliveryFeePaid, true);
  assert.equal(snap.deliveryIncludedInSinglePayment, true);
  assert.match(String(snap.dispatchLocationLabel || ''), /Victoria Island/i);

  const [jrn] = await db.select().from(ledgerJournals).where(eq(ledgerJournals.id, `jrn-ord-${childOrder.id}`));
  assert.ok(jrn, 'Expected balanced order_capture journal');
  const lines = await db.select().from(ledgerEntries).where(eq(ledgerEntries.journalId, jrn.id));
  const debits = lines.filter((l) => l.entryType === 'debit').reduce((s, l) => s + Number(l.amountNaira), 0);
  const credits = lines.filter((l) => l.entryType === 'credit').reduce((s, l) => s + Number(l.amountNaira), 0);
  assert.equal(debits, credits, `Journal not balanced: D=${debits} C=${credits}`);
  const prodLine = lines.find((l) => l.category === 'order_capture');
  const delLine = lines.find((l) => l.category === 'delivery_fee_allocation');
  assert.ok(prodLine, 'Expected separate order_capture product proceeds line');
  assert.ok(delLine, 'Expected separate delivery_fee_allocation line');
  assert.equal(Number(delLine.amountNaira), expectedAbujaFee);
  assert.equal(Number(prodLine.amountNaira) + Number(delLine.amountNaira), Number(childOrder.totalAmount));

  // 7. Edit listing sourcing country & window afterward -> existing order snapshot must NOT change
  const editRes = await apiJson('/api/vendor/listings/full-demo-lst-02/details', {
    method: 'PATCH',
    token: preorderVendor.token,
    body: {
      availabilityType: 'preorder',
      preorderMeta: {
        ...origMeta,
        sourcingCountryCode: 'JP',
        sourcingCountry: 'Japan',
        estimatedDeliveryMin: 3,
        estimatedDeliveryMax: 4,
        estimatedDeliveryUnit: 'weeks',
      },
      reason: 'E2E snapshot immutability check',
    },
  });
  assert.equal(editRes.status, 200, JSON.stringify(editRes.json));

  const [ordAfterEdit] = await db.select().from(orders).where(eq(orders.id, childOrder.id));
  const snapAfterEdit = ordAfterEdit.orderSnapshotJson as Record<string, any>;
  assert.equal(snapAfterEdit.sourcingCountry, 'United States');
  assert.equal(snapAfterEdit.sourcingCountryCode, 'US');
  assert.equal(snapAfterEdit.estimatedDeliveryLabel, 'Estimated delivery: 10–16 days');

  // Restore original listing metadata cleanly
  await apiJson('/api/vendor/listings/full-demo-lst-02/details', {
    method: 'PATCH',
    token: preorderVendor.token,
    body: {
      availabilityType: 'preorder',
      preorderMeta: origMeta,
      reason: 'Restore demo listing after E2E snapshot check',
    },
  });

  // 8. Vendor advances preorder milestone — no second delivery charge created
  const msRes = await apiJson(`/api/orders/${childOrder.id}/preorder-milestones`, {
    method: 'POST',
    token: preorderVendor.token,
    body: {
      stage: 'vendor_confirmed',
      status: 'completed',
      customerMessage: 'Order accepted. Nigerian delivery was already paid once at checkout.',
    },
  });
  assert.equal(msRes.ok, true, JSON.stringify(msRes.json));
  assert.equal(msRes.json.ok, true);
  const [ordAfterMs] = await db.select().from(orders).where(eq(orders.id, childOrder.id));
  assert.equal(ordAfterMs.deliveryPaymentStatus, 'paid');
  assert.equal(ordAfterMs.deliveryFee, expectedAbujaFee);
});
