import assert from 'node:assert/strict';
import test from 'node:test';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const DEMO_PW = process.env.URPLUG_FULL_DEMO_PASSWORD || 'UrPlugDemo!2026';

async function apiJson(path: string, init: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, data };
}

async function login(email: string): Promise<string> {
  const { status, data } = await apiJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: DEMO_PW }),
  });
  assert.equal(status, 200, `Login failed for ${email}: ${JSON.stringify(data)}`);
  assert.ok(data.token, `Missing token for ${email}`);
  return data.token;
}

test('Master UX, Availability, Same-Day, Batch Quote & RBAC E2E Suite', async (t) => {
  const buyerToken = await login('demo.buyer@usedright.demo');
  const readyVndToken = await login('ready.vendor@usedright.demo');
  const hybridVndToken = await login('hybrid.vendor@usedright.demo');
  const adminToken = await login('demo.admin@usedright.demo');

  await t.test('1. Customer delivery preferences persist canonical state without GPS', async () => {
    const bad = await apiJson(
      '/api/customer/delivery-preferences',
      { method: 'PUT', body: JSON.stringify({ preferredDeliveryState: 'Narnia' }) },
      buyerToken
    );
    assert.equal(bad.status, 400);

    const put = await apiJson(
      '/api/customer/delivery-preferences',
      {
        method: 'PUT',
        body: JSON.stringify({
          preferredDeliveryState: 'Abuja',
          preferredDeliveryCity: 'Wuse II',
          locationSuggestionsEnabled: true,
        }),
      },
      buyerToken
    );
    assert.equal(put.status, 200);
    assert.equal(put.data.preferredDeliveryState, 'Abuja (FCT)');
    assert.equal(put.data.preferredDeliveryCity, 'Wuse II');

    const get = await apiJson('/api/customer/delivery-preferences', {}, buyerToken);
    assert.equal(get.status, 200);
    assert.equal(get.data.preferredDeliveryState, 'Abuja (FCT)');

    // Restore Lagos default for clean preview
    await apiJson(
      '/api/customer/delivery-preferences',
      {
        method: 'PUT',
        body: JSON.stringify({ preferredDeliveryState: 'Lagos State', preferredDeliveryCity: '' }),
      },
      buyerToken
    );
  });

  await t.test('2. Ephemeral reverse-geocode maps Lagos coords and rejects outside Nigeria', async () => {
    const lagos = await apiJson('/api/location/reverse-geocode', {
      method: 'POST',
      body: JSON.stringify({ lat: 6.5244, lng: 3.3792 }),
    });
    assert.equal(lagos.status, 200);
    assert.equal(lagos.data.inNigeria, true);
    assert.equal(lagos.data.state, 'Lagos State');
    assert.match(String(lagos.data.privacyNotice || ''), /not saved/i);

    const outside = await apiJson('/api/location/reverse-geocode', {
      method: 'POST',
      body: JSON.stringify({ lat: 51.5074, lng: -0.1278 }),
    });
    assert.equal(outside.status, 200);
    assert.equal(outside.data.inNigeria, false);
  });

  await t.test('3. Vendor availability batch & presence heartbeat work cleanly', async () => {
    const hb = await apiJson('/api/vendor/presence/heartbeat', { method: 'POST' }, readyVndToken);
    assert.equal(hb.status, 200);
    assert.equal(hb.data.vendorId, 'full-demo-vnd-ready');

    const avail = await apiJson('/api/vendors/full-demo-vnd-ready/availability?destinationState=Lagos+State');
    assert.equal(avail.status, 200);
    assert.equal(avail.data.availability.storeStatus, 'open');
    assert.equal(avail.data.availability.onlinePresence, 'online_now');

    const batch = await apiJson('/api/vendors/availability/batch', {
      method: 'POST',
      body: JSON.stringify({
        vendorIds: ['full-demo-vnd-ready', 'full-demo-vnd-preorder', 'full-demo-vnd-hybrid'],
      }),
    });
    assert.equal(batch.status, 200);
    assert.ok(batch.data.availabilityByVendor['full-demo-vnd-ready']);
    assert.ok(batch.data.availabilityByVendor['full-demo-vnd-preorder']);
    assert.ok(batch.data.availabilityByVendor['full-demo-vnd-hybrid']);
  });

  await t.test('4. Batch delivery quotes return authoritative fees and block same-day on pre-orders', async () => {
    const stateRes = await apiJson('/api/state');
    const demoListings: Array<any> = (stateRes.data.listings || []).filter((l: any) =>
      String(l.id).startsWith('full-demo-')
    );
    assert.ok(demoListings.length >= 2, 'Expected seeded full-demo listings');

    const readyListing = demoListings.find((l) => l.availabilityType !== 'preorder');
    const preListing = demoListings.find((l) => l.availabilityType === 'preorder');
    assert.ok(readyListing && preListing, 'Expected both ready and preorder demo listings');

    const bq = await apiJson('/api/delivery/quotes/batch', {
      method: 'POST',
      body: JSON.stringify({
        destinationState: 'Lagos State',
        destinationCity: 'Ikeja',
        listingIds: [readyListing.id, preListing.id],
      }),
    });
    assert.equal(bq.status, 200);
    const qPre = bq.data.quotesByListingId[preListing.id];
    const qReady = bq.data.quotesByListingId[readyListing.id];
    assert.ok(qReady && qPre);
    assert.equal(qPre.sameDayEstimate.eligible, false);
    assert.equal(qPre.sameDayEstimate.reasonCode, 'preorder_not_eligible');
    assert.ok(qPre.preorderSourcingLabel);
    assert.equal(qReady.authoritative, true);
    assert.equal(typeof qReady.deliveryEstimate.totalDeliveryFeeNaira, 'number');

    // Verify compare endpoint carries enriched availability & sameDayEstimate
    const cmp = await apiJson('/api/products/compare', {
      method: 'POST',
      body: JSON.stringify({
        destinationState: 'Lagos State',
        listingIds: [readyListing.id, preListing.id],
        sortBy: 'lowest_total_delivered',
      }),
    });
    assert.equal(cmp.status, 200);
    assert.ok(cmp.data.rows[0].vendorAvailability);
    assert.ok(cmp.data.rows[0].sameDayEstimate);
  });

  await t.test('5. RBAC & IDOR block buyers and cross-vendor mutations', async () => {
    const buyerAvail = await apiJson(
      '/api/vendor/availability-settings',
      { method: 'PUT', body: JSON.stringify({ manualOverride: 'paused' }) },
      buyerToken
    );
    assert.equal(buyerAvail.status, 403);

    const buyerSd = await apiJson(
      '/api/vendor/same-day-rules',
      { method: 'PUT', body: JSON.stringify({ rules: [] }) },
      buyerToken
    );
    assert.equal(buyerSd.status, 403);

    const crossAvail = await apiJson(
      '/api/vendor/availability-settings',
      { method: 'PUT', body: JSON.stringify({ vendorId: 'full-demo-vnd-hybrid', manualOverride: 'closed' }) },
      readyVndToken
    );
    assert.equal(crossAvail.status, 403);

    const crossSd = await apiJson(
      '/api/vendor/same-day-rules',
      { method: 'PUT', body: JSON.stringify({ vendorId: 'full-demo-vnd-ready', rules: [] }) },
      hybridVndToken
    );
    assert.equal(crossSd.status, 403);
  });

  await t.test('6. Admin pause & resume ordering overrides vendor open status cleanly', async () => {
    const pause = await apiJson(
      '/api/admin/vendors/full-demo-vnd-ready/pause-ordering',
      { method: 'POST', body: JSON.stringify({ paused: true, reason: 'E2E automated test hold' }) },
      adminToken
    );
    assert.equal(pause.status, 200);

    const checkPaused = await apiJson('/api/vendors/full-demo-vnd-ready/availability');
    assert.equal(checkPaused.status, 200);
    assert.equal(checkPaused.data.availability.storeStatus, 'paused_by_admin');
    assert.equal(checkPaused.data.availability.canAcceptReadyOrder, false);

    const resume = await apiJson(
      '/api/admin/vendors/full-demo-vnd-ready/pause-ordering',
      { method: 'POST', body: JSON.stringify({ paused: false, reason: 'E2E automated test complete' }) },
      adminToken
    );
    assert.equal(resume.status, 200);

    const checkOpen = await apiJson('/api/vendors/full-demo-vnd-ready/availability');
    assert.equal(checkOpen.data.availability.storeStatus, 'open');
  });

  await t.test('7. Payment verify returns clear customer-friendly message for missing session', async () => {
    const res = await apiJson(
      '/api/payments/verify',
      { method: 'POST', body: JSON.stringify({ reference: 'NONEXISTENT-REF-E2E-123' }) },
      buyerToken
    );
    assert.equal(res.status, 404);
    assert.equal(res.data.status, 'not_found');
    assert.match(String(res.data.error || ''), /cart is still saved/i);
  });
});
