import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket from 'ws';

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const WS_BASE = BASE.replace(/^http/, 'ws');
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

async function openRealtimeSocket(token: string): Promise<WebSocket> {
  const ticketRes = await apiJson('/api/auth/ws-ticket', { method: 'POST', token });
  assert.equal(ticketRes.status, 200, `ws-ticket failed: ${JSON.stringify(ticketRes.json)}`);
  const ticket = ticketRes.json.ticket;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?ticket=${encodeURIComponent(ticket)}`);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('WebSocket connect timeout'));
    }, 6000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test('UrPlug Delivery Pricing, Comparison, Checkout, RBAC, Admin Governance & WebSocket E2E', async (t) => {
  const readyVendor = await login('ready.vendor@usedright.demo');
  const hybridVendor = await login('hybrid.vendor@usedright.demo');
  const buyer = await login('demo.buyer@usedright.demo');
  const admin = await login('demo.admin@usedright.demo');

  // Snapshot original ready-vendor profile to restore after tests
  const originalProfRes = await apiJson('/api/vendor/delivery-profile', {
    token: readyVendor.token,
  });
  assert.equal(originalProfRes.status, 200);
  const originalProfile = originalProfRes.json.profile;
  assert.ok(originalProfile, 'full-demo-vnd-ready delivery profile must be seeded');

  t.after(async () => {
    // Restore original ready vendor delivery profile & clear any test flag
    await apiJson('/api/vendor/delivery-profile', {
      method: 'PUT',
      token: readyVendor.token,
      body: {
        dispatchCountry: originalProfile.dispatchCountry,
        dispatchState: originalProfile.dispatchState,
        dispatchCityOrLga: originalProfile.dispatchCityOrLga,
        localAreaKeywords: originalProfile.localAreaKeywords,
        localDeliveryFeeNaira: originalProfile.localDeliveryFeeNaira,
        sameStateDeliveryFeeNaira: originalProfile.sameStateDeliveryFeeNaira,
        defaultInterstateFeeNaira: originalProfile.defaultInterstateFeeNaira,
        localEtaMinDays: originalProfile.localEtaMinDays,
        localEtaMaxDays: originalProfile.localEtaMaxDays,
        sameStateEtaMinDays: originalProfile.sameStateEtaMinDays,
        sameStateEtaMaxDays: originalProfile.sameStateEtaMaxDays,
        interstateEtaMinDays: originalProfile.interstateEtaMinDays,
        interstateEtaMaxDays: originalProfile.interstateEtaMaxDays,
        shippingClassSurcharges: originalProfile.shippingClassSurcharges,
        stateRules: originalProfile.stateRules.map((r: any) => ({
          stateName: r.stateName,
          ruleType: r.ruleType,
          feeNaira: r.feeNaira,
          etaMinDays: r.etaMinDays,
          etaMaxDays: r.etaMaxDays,
          notes: r.notes || null,
        })),
        reason: 'E2E test cleanup restore',
      },
    });
    await apiJson('/api/admin/delivery-governance/full-demo-vnd-ready/review', {
      method: 'POST',
      token: admin.token,
      body: {
        decision: 'clear_flag',
        notes: 'E2E cleanup restoring verified active profile status.',
      },
    });
  });

  await t.test('1. GET /api/delivery/states returns all 36 Nigerian states + Abuja (FCT) = 37', async () => {
    const res = await apiJson('/api/delivery/states');
    assert.equal(res.status, 200);
    assert.equal(res.json.stateCount, 36);
    assert.equal(res.json.totalJurisdictions, 37);
    assert.equal(res.json.states.length, 37);
    assert.ok(res.json.states.some((s: any) => s.value === 'Abuja (FCT)' && s.isFct === true));
  });

  await t.test('2. Public storefront delivery-info is privacy-safe (no phone/email/street leaked)', async () => {
    const res = await apiJson('/api/vendors/full-demo-vnd-ready/delivery-info');
    assert.equal(res.status, 200);
    assert.equal(res.json.configured, true);
    const info = res.json.deliveryInfo;
    assert.equal(info.dispatchState, 'Lagos State');
    assert.equal(info.dispatchCityOrLga, 'Lekki Phase 1');
    const serialized = JSON.stringify(res.json);
    assert.ok(!serialized.includes('08031110001'), 'Must not leak vendor phone');
    assert.ok(!serialized.includes('ready.vendor@usedright.demo'), 'Must not leak vendor email');
  });

  await t.test('3. Delivery estimator handles Free Lagos (₦0), Custom Delta (₦6,000), Default interstate, Unavailable Borno, and Pre-order dual estimates', async () => {
    const lagos = await apiJson('/api/delivery/estimate', {
      method: 'POST',
      body: {
        vendorId: 'full-demo-vnd-ready',
        destinationState: 'Lagos State',
        destinationCity: 'Lekki',
      },
    });
    assert.equal(lagos.status, 200);
    assert.equal(lagos.json.estimate.available, true);
    assert.equal(lagos.json.estimate.isFree, true);
    assert.equal(lagos.json.estimate.totalDeliveryFeeNaira, 0);

    const delta = await apiJson('/api/delivery/estimate', {
      method: 'POST',
      body: {
        vendorId: 'full-demo-vnd-ready',
        destinationState: 'Delta State',
      },
    });
    assert.equal(delta.status, 200);
    assert.equal(delta.json.estimate.available, true);
    assert.equal(delta.json.estimate.totalDeliveryFeeNaira, 6000);

    const kaduna = await apiJson('/api/delivery/estimate', {
      method: 'POST',
      body: {
        vendorId: 'full-demo-vnd-ready',
        destinationState: 'Kaduna State',
      },
    });
    assert.equal(kaduna.status, 200);
    assert.equal(kaduna.json.estimate.available, true);
    assert.equal(kaduna.json.estimate.totalDeliveryFeeNaira, 5500);

    const borno = await apiJson('/api/delivery/estimate', {
      method: 'POST',
      body: {
        vendorId: 'full-demo-vnd-ready',
        destinationState: 'Borno State',
      },
    });
    assert.equal(borno.status, 200);
    assert.equal(borno.json.estimate.available, false);

    const preorder = await apiJson('/api/delivery/estimate', {
      method: 'POST',
      body: {
        vendorId: 'full-demo-vnd-preorder',
        listingId: 'full-demo-lst-02',
        destinationState: 'Abuja (FCT)',
      },
    });
    assert.equal(preorder.status, 200);
    assert.equal(preorder.json.estimate.available, true);
    assert.ok(preorder.json.estimate.expectedDispatchLabel, 'Pre-order must include expectedDispatchLabel');
    assert.ok(preorder.json.estimate.estimatedArrivalLabel, 'Pre-order must include estimatedArrivalLabel');
    assert.notEqual(
      preorder.json.estimate.expectedDispatchLabel,
      preorder.json.estimate.estimatedArrivalLabel,
      'Expected dispatch and estimated customer arrival must remain distinct'
    );
  });

  await t.test('4. Product comparison API returns exact Total Delivered Price, variance warnings, and sorting', async () => {
    const res = await apiJson('/api/products/compare', {
      method: 'POST',
      body: {
        listingIds: ['full-demo-lst-01', 'full-demo-lst-03', 'full-demo-lst-04'],
        destinationState: 'Lagos State',
        sortBy: 'lowest_total_delivered',
      },
    });
    assert.equal(res.status, 200);
    const items = res.json.rows || [];
    assert.equal(items.length, 3);
    // Sorted ascending by totalDeliveredPriceNaira
    assert.ok(items[0].totalDeliveredPriceNaira <= items[1].totalDeliveredPriceNaira);
    assert.ok(items[1].totalDeliveredPriceNaira <= items[2].totalDeliveredPriceNaira);
    assert.equal(
      items[0].totalDeliveredPriceNaira,
      items[0].productPriceNaira + items[0].deliveryEstimate.totalDeliveryFeeNaira
    );
    assert.ok(items[0].estimatedPlatformServiceFeeNaira >= 500 && items[0].estimatedPlatformServiceFeeNaira <= 1200);
    assert.equal(res.json.hasDifferentConfigurations, true);
    assert.ok(
      (res.json.configurationWarnings || []).length > 0,
      'Comparing ready_stock vs preorder listings must surface configuration/fulfilment differences'
    );
  });

  await t.test('5. Checkout quote charges ONE delivery fee per shipment, separates mixed ready+preorder, and recalculates on state change', async () => {
    // 5a. Two different ready-stock items from SAME vendor (full-demo-vnd-hybrid: lst-03 & lst-07)
    const sameVendorRes = await apiJson('/api/checkout/quote', {
      method: 'POST',
      body: {
        deliveryMethod: 'usedright_delivery',
        destinationState: 'Delta State',
        cartItems: [
          { id: 'c1', listing: { id: 'full-demo-lst-03', price: 1 }, quantity: 1 },
          { id: 'c2', listing: { id: 'full-demo-lst-07', price: 1 }, quantity: 1 },
        ],
      },
    });
    assert.equal(sameVendorRes.status, 200);
    assert.equal(sameVendorRes.json.deliveryPricingMode, 'vendor_managed');
    // Should charge Delta custom rate ONCE (₦5,500), NOT 2 × ₦5,500 = ₦11,000!
    assert.equal(
      sameVendorRes.json.quote.deliveryFeeTotal,
      5500,
      `Expected 5500 for 2 ready-stock items from same vendor, got ${sameVendorRes.json.quote.deliveryFeeTotal}`
    );

    // 5b. Same vendor, mixed ready_stock + preorder = 2 distinct shipment groups
    const mixedRes = await apiJson('/api/checkout/quote', {
      method: 'POST',
      body: {
        deliveryMethod: 'usedright_delivery',
        destinationState: 'Lagos State',
        cartItems: [
          { id: 'm1', listing: { id: 'full-demo-lst-03' }, quantity: 1 },
          { id: 'm2', listing: { id: 'full-demo-lst-04' }, quantity: 1 },
        ],
      },
    });
    assert.equal(mixedRes.status, 200);
    assert.equal(mixedRes.json.quote.vendorGroups.length, 2, 'Mixed cart must create 2 shipment groups');
    assert.equal(mixedRes.json.quote.deliveryFeeTotal, 4000, '2 shipments × ₦2,000 Lagos rate = ₦4,000');

    // 5c. Multi-vendor quote recalculates dynamically when destination state changes
    const multiLagos = await apiJson('/api/checkout/quote', {
      method: 'POST',
      body: {
        deliveryMethod: 'usedright_delivery',
        destinationState: 'Lagos State',
        cartItems: [
          { id: 'v1', listing: { id: 'full-demo-lst-01' }, quantity: 1 }, // ready vendor: Free ₦0
          { id: 'v2', listing: { id: 'full-demo-lst-03' }, quantity: 1 }, // hybrid vendor: ₦2,000
        ],
      },
    });
    assert.equal(multiLagos.status, 200);
    assert.equal(multiLagos.json.quote.deliveryFeeTotal, 2000);

    const multiAbuja = await apiJson('/api/checkout/quote', {
      method: 'POST',
      body: {
        deliveryMethod: 'usedright_delivery',
        destinationState: 'Abuja (FCT)',
        cartItems: [
          { id: 'v1', listing: { id: 'full-demo-lst-01' }, quantity: 1 }, // ready vendor: ₦5,000
          { id: 'v2', listing: { id: 'full-demo-lst-03' }, quantity: 1 }, // hybrid vendor: ₦4,500
        ],
      },
    });
    assert.equal(multiAbuja.status, 200);
    assert.equal(multiAbuja.json.quote.deliveryFeeTotal, 9500);
    // Tampered client price (price: 1) ignored — subtotal must reflect real DB prices (515,000 + 540,000 = 1,055,000)
    assert.equal(multiAbuja.json.quote.subtotal, 1_055_000);
  });

  await t.test('6. Unavailable destination (Borno State) blocks /api/payments/initialize with HTTP 409', async () => {
    const quoteRes = await apiJson('/api/checkout/quote', {
      method: 'POST',
      body: {
        deliveryMethod: 'usedright_delivery',
        destinationState: 'Borno State',
        cartItems: [{ id: 'b1', listing: { id: 'full-demo-lst-01' }, quantity: 1 }],
      },
    });
    assert.equal(quoteRes.status, 200);
    assert.ok(quoteRes.json.unavailableDestinations.length > 0);

    // First confirm tampered client price (price: 1) is rejected with 409
    const tamperRes = await apiJson('/api/payments/initialize', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ id: 'b1', listing: { id: 'full-demo-lst-01', price: 1 }, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        buyerId: buyer.user.uid,
        buyerName: buyer.user.name,
        buyerEmail: buyer.user.email,
        buyerPhone: buyer.user.phone,
        deliveryAddress: {
          fullName: buyer.user.name,
          phone: buyer.user.phone,
          street: '10 Maiduguri Road',
          city: 'Maiduguri',
          state: 'Borno State',
        },
        idempotencyKey: `idem-tamper-${Date.now()}`,
        forceDemoMode: true,
        demoOutcome: 'success',
      },
    });
    assert.equal(tamperRes.status, 409, 'Tampered price must be blocked with 409');

    // Now pass accurate listing price with acceptedPriceChanges so DESTINATION_UNAVAILABLE is reached directly
    const initRes = await apiJson('/api/payments/initialize', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ id: 'b1', listing: { id: 'full-demo-lst-01', price: 515_000 }, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        buyerId: buyer.user.uid,
        buyerName: buyer.user.name,
        buyerEmail: buyer.user.email,
        buyerPhone: buyer.user.phone,
        deliveryAddress: {
          fullName: buyer.user.name,
          phone: buyer.user.phone,
          street: '10 Maiduguri Road',
          city: 'Maiduguri',
          state: 'Borno State',
        },
        idempotencyKey: `idem-del-block-${Date.now()}`,
        acceptedPriceChanges: true,
        forceDemoMode: true,
        demoOutcome: 'success',
      },
    });
    assert.equal(
      initRes.status,
      409,
      `Expected HTTP 409 for unavailable destination, got ${initRes.status}: ${JSON.stringify(initRes.json)}`
    );
    assert.equal(initRes.json.code, 'DESTINATION_UNAVAILABLE');
  });

  await t.test('7. RBAC & IDOR protection blocks cross-vendor access and customer admin access', async () => {
    const idorRead = await apiJson(
      '/api/vendor/delivery-profile?vendorId=full-demo-vnd-ready',
      { token: hybridVendor.token }
    );
    assert.equal(idorRead.status, 403, 'Cross-vendor read must return 403');

    const idorWrite = await apiJson('/api/vendor/delivery-profile', {
      method: 'PUT',
      token: hybridVendor.token,
      body: {
        vendorId: 'full-demo-vnd-ready',
        dispatchCountry: 'Nigeria',
        dispatchState: 'Lagos State',
        dispatchCityOrLga: 'Ikeja',
        localDeliveryFeeNaira: 9999,
        sameStateDeliveryFeeNaira: 9999,
        defaultInterstateFeeNaira: 9999,
        localEtaMinDays: 1,
        localEtaMaxDays: 2,
        sameStateEtaMinDays: 1,
        sameStateEtaMaxDays: 3,
        interstateEtaMinDays: 3,
        interstateEtaMaxDays: 6,
      },
    });
    assert.equal(idorWrite.status, 403, 'Cross-vendor write must return 403');

    const buyerAdmin = await apiJson('/api/admin/delivery-governance', { token: buyer.token });
    assert.equal(buyerAdmin.status, 403, 'Buyer reading admin delivery governance must return 403');

    const buyerVendor = await apiJson('/api/vendor/delivery-profile', { token: buyer.token });
    assert.equal(buyerVendor.status, 403, 'Buyer reading vendor delivery profile must return 403');
  });

  await t.test('8. WebSocket delivers delivery_profile.updated, suspicious fee flags admin governance, and admin clears flag', async () => {
    const ws = await openRealtimeSocket(admin.token);
    const events: any[] = [];
    ws.on('message', (data) => {
      try {
        events.push(JSON.parse(String(data)));
      } catch {
        // ignore non-json frames
      }
    });

    try {
      // Save with suspicious interstate fee (₦28,000 >= ₦25,000 threshold)
      const updateRes = await apiJson('/api/vendor/delivery-profile', {
        method: 'PUT',
        token: readyVendor.token,
        body: {
          dispatchCountry: originalProfile.dispatchCountry,
          dispatchState: originalProfile.dispatchState,
          dispatchCityOrLga: originalProfile.dispatchCityOrLga,
          localAreaKeywords: originalProfile.localAreaKeywords,
          localDeliveryFeeNaira: 0,
          sameStateDeliveryFeeNaira: 0,
          defaultInterstateFeeNaira: 28000,
          localEtaMinDays: 1,
          localEtaMaxDays: 2,
          sameStateEtaMinDays: 1,
          sameStateEtaMaxDays: 2,
          interstateEtaMinDays: 3,
          interstateEtaMaxDays: 6,
          shippingClassSurcharges: originalProfile.shippingClassSurcharges,
          stateRules: originalProfile.stateRules.map((r: any) => ({
            stateName: r.stateName,
            ruleType: r.ruleType,
            feeNaira: r.feeNaira,
            etaMinDays: r.etaMinDays,
            etaMaxDays: r.etaMaxDays,
            notes: r.notes || null,
          })),
          reason: 'E2E suspicious fee test',
        },
      });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.json.suspiciousPricingFlag, true);
      assert.ok(updateRes.json.profile.profileVersion > originalProfile.profileVersion);

      // Wait up to 2.5s for WebSocket event
      await new Promise((resolve) => setTimeout(resolve, 600));
      const matched = events.find((e) => e.eventType === 'delivery_profile.updated');
      assert.ok(
        matched,
        `Expected delivery_profile.updated WS event on admin socket; received: ${JSON.stringify(events.map((e) => e.eventType))}`
      );

      // Check Admin delivery governance lists flagged profile & audit trail
      const govRes = await apiJson('/api/admin/delivery-governance', { token: admin.token });
      assert.equal(govRes.status, 200);
      assert.ok(govRes.json.summary.flaggedCount >= 1);
      const flagged = govRes.json.profiles.find((p: any) => p.vendorId === 'full-demo-vnd-ready');
      assert.ok(flagged && flagged.suspiciousPricingFlag === true);
      assert.ok(govRes.json.recentAudits.length > 0);

      // Admin clears flag
      const clearRes = await apiJson('/api/admin/delivery-governance/full-demo-vnd-ready/review', {
        method: 'POST',
        token: admin.token,
        body: {
          decision: 'clear_flag',
          notes: 'Reviewed freight rate during E2E test.',
        },
      });
      assert.equal(clearRes.status, 200);
      assert.equal(clearRes.json.status, 'active');
    } finally {
      ws.close();
    }
  });
});
