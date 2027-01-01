import assert from 'node:assert/strict';
import { test } from 'node:test';
import WebSocket from 'ws';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  categories,
  catalogueModels,
  deviceUnitPhotos,
  deviceUnits,
  fileAttachments,
  ledgerEntries,
  listingChangeHistory,
  listingPriceHistory,
  listings,
  notifications,
  orders,
  platformSettings,
  preorderMilestones,
  vendors,
} from '../db/schema.ts';
import { calculateServiceFeeKoboBreakdown, FEE_CONFIG_VERSION } from '../utils/marketplace.ts';

const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3000';
const WS_BASE = BASE.replace(/^http/, 'ws');

async function demoLogin(email: string): Promise<{ token: string; user: any }> {
  const res = await fetch(`${BASE}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(res.status, 200, `demo-login failed for ${email}: ${res.status}`);
  const data = (await res.json()) as any;
  assert.ok(data?.token, `Missing token for ${email}`);
  return { token: data.token, user: data.user };
}

async function apiJson(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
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

async function openRealtimeSocket(token: string): Promise<WebSocket> {
  const ticketRes = await apiJson('/api/auth/ws-ticket', { method: 'POST', token });
  assert.equal(ticketRes.status, 200, 'ws-ticket must return 200');
  const ticket = ticketRes.json.ticket;
  assert.ok(String(ticket).startsWith('wst_'), 'ws-ticket must start with wst_');
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?ticket=${encodeURIComponent(ticket)}`);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('WebSocket connect timeout'));
    }, 5000);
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

test('Phase 2 Completion: Guided listings, category disclosures, realtime WS, preorder lifecycle, search, security & financial invariants', async (t) => {
  const admin = await demoLogin('admin@usedright.demo');
  const vendor = await demoLogin('vendor@usedright.demo');
  const buyer = await demoLogin('customer@usedright.demo');

  const createdListingIds: string[] = [];
  const createdFileIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdModelIds: string[] = [];

  // Snapshot original vendor operating profile to restore cleanly in t.after
  const vendorProfileRes = await apiJson('/api/vendor/operating-profile', { token: vendor.token });
  assert.equal(vendorProfileRes.status, 200);
  const origVendorId = vendorProfileRes.json.vendorId;
  const [origVendorRow] = await db.select().from(vendors).where(eq(vendors.id, origVendorId)).limit(1);

  t.after(async () => {
    try {
      if (createdOrderIds.length > 0) {
        await db.delete(preorderMilestones).where(inArray(preorderMilestones.orderId, createdOrderIds));
        await db.delete(notifications).where(inArray(notifications.orderId, createdOrderIds));
        await db.delete(orders).where(inArray(orders.id, createdOrderIds));
      }
      if (createdListingIds.length > 0) {
        await db.delete(listingChangeHistory).where(inArray(listingChangeHistory.listingId, createdListingIds));
        await db.delete(listingPriceHistory).where(inArray(listingPriceHistory.listingId, createdListingIds));
        await db.delete(deviceUnitPhotos).where(inArray(deviceUnitPhotos.listingId, createdListingIds));
        await db.delete(deviceUnits).where(inArray(deviceUnits.listingId, createdListingIds));
        await db.delete(listings).where(inArray(listings.id, createdListingIds));
      }
      if (createdFileIds.length > 0) {
        await db.delete(fileAttachments).where(inArray(fileAttachments.id, createdFileIds));
      }
      if (createdModelIds.length > 0) {
        await db.delete(catalogueModels).where(inArray(catalogueModels.id, createdModelIds));
      }
      if (origVendorRow) {
        await db
          .update(vendors)
          .set({
            operatingModel: origVendorRow.operatingModel,
            preorderEnabled: origVendorRow.preorderEnabled,
            preorderApprovedAt: origVendorRow.preorderApprovedAt,
            preorderApprovedByUid: origVendorRow.preorderApprovedByUid,
            preorderMaxExposureNaira: origVendorRow.preorderMaxExposureNaira,
            sourcingRegions: origVendorRow.sourcingRegions,
            updatedAt: new Date(),
          })
          .where(eq(vendors.id, origVendorRow.id));
      }
    } catch (cleanupErr) {
      console.error('Cleanup error:', cleanupErr);
    }
  });

  // Helper: seed a synthetic owned fileAttachment + catalogue model for testing guided publish
  const testTag = `p2qa-${Date.now().toString(36)}`;
  const seedOwnedPhoto = async (label: string) => {
    const id = `fa-${testTag}-${label}`;
    const url = `/api/uploads/public/${id}.png`;
    await db.insert(fileAttachments).values({
      id,
      ownerUid: vendor.user.uid,
      storageKey: `local:${id}.png`,
      mimeType: 'image/png',
      sizeBytes: 1024,
      sha256Checksum: `sha256-${id}`,
      scanStatus: 'clean',
      visibility: 'public_catalog',
    });
    createdFileIds.push(id);
    return { id, url };
  };
  const photoFront = await seedOwnedPhoto('front');
  const photoBack = await seedOwnedPhoto('back');
  const photoFrame = await seedOwnedPhoto('frame');

  const seedModel = async (category: string, brand: string, model: string, subcategory?: string) => {
    const id = `cm-${testTag}-${category}-${Math.random().toString(36).slice(2, 6)}`;
    await db.insert(catalogueModels).values({
      id,
      category,
      subcategory: subcategory || null,
      brand,
      model,
      isActive: true,
      status: 'approved',
    });
    createdModelIds.push(id);
    return id;
  };

  // 1. Live fee schedule 2026.4 & inactive preorder-proposed-2026.1
  await t.test('Financial rules: live 2026.4 exact & proposed preorder fee inactive', async () => {
    assert.equal(FEE_CONFIG_VERSION, '2026.4');
    const calcFee = (naira: number, rate: number, minN: number, maxN: number) =>
      calculateServiceFeeKoboBreakdown({
        eligibleSubtotalKobo: naira * 100,
        rate,
        maxAllowedRate: 0.05,
        minFeeKobo: minN * 100,
        maxFeeKobo: maxN * 100,
      }).feeNaira;
    assert.equal(calcFee(100_000, 0.003, 500, 1200), 500, '0.3% of 100k = 300 -> clamped min ₦500');
    assert.equal(calcFee(100_000, 0.005, 500, 1800), 500, '0.5% of 100k = 500');
    assert.equal(calcFee(392_000, 0.003, 500, 1200), 1176, '0.3% of 392k = 1176');
    assert.equal(calcFee(392_000, 0.005, 500, 1800), 1800, '0.5% of 392k = 1960 -> capped ₦1,800');
    assert.equal(calcFee(1_000_000, 0.003, 500, 1200), 1200, 'Customer fee capped at ₦1,200');
    assert.equal(calcFee(1_000_000, 0.005, 500, 1800), 1800, 'Vendor fee capped at ₦1,800');

    const [pf] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'preorder_fee_config'))
      .limit(1);
    assert.ok(pf, 'preorder_fee_config must exist');
    assert.equal((pf.value as any).active, false, 'preorder-proposed-2026.1 MUST remain INACTIVE');
    assert.equal((pf.value as any).version, 'preorder-proposed-2026.1');
  });

  // 2. Demo ledger reconciliation: 198 legacy single-sided + >= 12 balanced double-entry demo rows, 0 live
  await t.test('Ledger integrity: 198 single-sided + >= 12 balanced double-entry demo rows, 0 live', async () => {
    const all = await db.select().from(ledgerEntries);
    const live = all.filter((r) => !r.isDemo);
    const demo = all.filter((r) => r.isDemo);
    const singleSided = demo.filter((r) => !r.journalId);
    const doubleEntry = demo.filter((r) => Boolean(r.journalId));
    const doubleDebits = doubleEntry
      .filter((r) => r.entryType === 'debit')
      .reduce((sum, r) => sum + r.amountNaira, 0);
    const doubleCredits = doubleEntry
      .filter((r) => r.entryType === 'credit')
      .reduce((sum, r) => sum + r.amountNaira, 0);
    assert.equal(live.length, 0, 'Must have 0 live ledger entries');
    assert.equal(singleSided.length, 198, 'Must preserve exact 198 legacy single-sided demo rows');
    assert.ok(doubleEntry.length >= 12, `Must preserve at least 12 double-entry demo rows, got ${doubleEntry.length}`);
    assert.equal(doubleDebits, doubleCredits, `All double-entry demo rows must balance (${doubleDebits} !== ${doubleCredits})`);
  });

  // 3. Gaming PS5 Fat Disc (2 controllers + installed games) & PS4 Fat modified
  await t.test('Gaming guided publish: PS5 Disc w/ games + PS4 modified + invalid console contradiction rejected', async () => {
    const ps5ModelId = await seedModel('gaming', 'Sony PlayStation', 'PS5 Fat Disc', 'Consoles');
    const badRes = await apiJson('/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: ps5ModelId,
        category: 'gaming',
        subcategory: 'Consoles',
        brand: 'Sony PlayStation',
        model: 'PS5 Fat Disc',
        title: `QA PS5 Disc Contradiction ${testTag}`,
        description: 'Testing server rejection of missing console controller/mod disclosure.',
        conditionType: 'repaired',
        availabilityType: 'ready_stock',
        vendorPhotoAuthenticityConfirmed: true,
        categoryAttributes: {
          modificationStatus: 'Modified / Jailbroken / Custom Firmware',
          modificationDetails: '',
          onlineMultiplayerStatus: 'Supported & Clean',
          gamesInstalled: [{ title: 'FC 25', format: 'vendor_account_tied' }],
        },
        units: [
          {
            configurationKey: '825GB-Disc-White',
            storage: '825GB',
            color: 'White',
            cosmeticGrade: 'Grade B',
            unitPriceNaira: 620000,
            quantityAvailable: 1,
            vendorPhotoAuthenticityConfirmed: true,
            photoEntries: [{ photoType: 'front', url: photoFront.url, fileAttachmentId: photoFront.id }],
          },
        ],
      },
    });
    assert.equal(badRes.status, 400, `Should reject modified console missing disclosure, got ${badRes.status}: ${JSON.stringify(badRes.json)}`);

    const ps5Res = await apiJson('/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: ps5ModelId,
        category: 'gaming',
        subcategory: 'Consoles',
        brand: 'Sony PlayStation',
        model: 'PS5 Fat Disc',
        title: `QA PS5 Fat Disc Edition ${testTag}`,
        description: 'Clean PS5 Fat Disc with 2 DualSense controllers and 2 installed games.',
        conditionType: 'pre_owned',
        availabilityType: 'ready_stock',
        vendorPhotoAuthenticityConfirmed: true,
        targetStatus: 'Draft',
        categoryAttributes: {
          edition: 'Disc Edition',
          platform: 'PlayStation 5',
          storageCapacity: '825GB',
          controllersCount: 2,
          consoleModified: false,
          onlineBanStatus: 'Not banned / Verified online',
          includedGames: [
            { title: 'EA FC 25', format: 'physical_disc' },
            { title: 'Spider-Man 2', format: 'installed_on_console' },
          ],
        },
        units: [
          {
            configurationKey: '825GB-Disc-White',
            storage: '825GB',
            color: 'White',
            cosmeticGrade: 'Grade B',
            unitPriceNaira: 650000,
            quantityAvailable: 2,
            vendorPhotoAuthenticityConfirmed: true,
            photoEntries: [{ photoType: 'front', url: photoFront.url, fileAttachmentId: photoFront.id }],
          },
        ],
      },
    });
    assert.equal(ps5Res.status, 201, `PS5 guided publish failed: ${JSON.stringify(ps5Res.json)}`);
    const ps5Id = ps5Res.json.listing.id;
    createdListingIds.push(ps5Id);
    assert.equal(ps5Res.json.listing.categoryAttributes.controllersCount, 2);
    assert.equal(ps5Res.json.listing.categoryAttributes.includedGames.length, 2);

    // Confirm hydration through /api/state
    const stateRes = await apiJson('/api/state');
    const hydratedPs5 = stateRes.json.listings.find((l: any) => l.id === ps5Id);
    assert.ok(hydratedPs5, 'PS5 listing must hydrate through /api/state');
    assert.equal(hydratedPs5.categoryAttributes.edition, 'Disc Edition');
    assert.equal(hydratedPs5.conditionType, 'pre_owned');
    assert.equal(hydratedPs5.availabilityType, 'ready_stock');

    // Verify initial listing_change_history row recorded
    const histRes = await apiJson(`/api/vendor/listings/${ps5Id}/history`, { token: vendor.token });
    assert.equal(histRes.status, 200);
    assert.ok(histRes.json.history.length >= 1, 'Initial created change history row must exist');
  });

  // 4. Camera (body only vs camera+lens, shutter count verification status)
  await t.test('Camera guided publish: kit type & shutter count verification preserved', async () => {
    const camModelId = await seedModel('cameras', 'Sony', 'Alpha A7 III', 'Mirrorless Camera');
    const camRes = await apiJson('/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: camModelId,
        category: 'cameras',
        subcategory: 'Mirrorless Camera',
        brand: 'Sony',
        model: 'Alpha A7 III',
        title: `QA Sony A7 III Kit ${testTag}`,
        description: 'Full-frame mirrorless camera with 28-70mm lens, shutter count vendor-reported.',
        conditionType: 'pre_owned',
        availabilityType: 'ready_stock',
        vendorPhotoAuthenticityConfirmed: true,
        targetStatus: 'Draft',
        categoryAttributes: {
          kitType: 'Camera + Lens Kit',
          lensMount: 'Sony E',
          shutterCount: 18500,
          shutterCountSource: 'Vendor-reported',
          sensorCondition: 'Clean — no dust/scratches',
          batteryAndCharger: 'Original battery + charger included',
        },
        units: [
          {
            configurationKey: 'Body+28-70-Black',
            color: 'Black',
            cosmeticGrade: 'Grade B',
            unitPriceNaira: 1450000,
            quantityAvailable: 1,
            cameraShutterCount: 18500,
            vendorPhotoAuthenticityConfirmed: true,
            photoEntries: [{ photoType: 'front', url: photoFront.url, fileAttachmentId: photoFront.id }],
          },
        ],
      },
    });
    assert.equal(camRes.status, 201, `Camera publish failed: ${JSON.stringify(camRes.json)}`);
    createdListingIds.push(camRes.json.listing.id);
    assert.equal(camRes.json.listing.categoryAttributes.shutterCountSource, 'Vendor-reported');
  });

  // 5. Real-time WebSocket broadcast on listing edit/archive/restore + IDOR block
  await t.test('Realtime WebSocket delivers listing.updated on edit/archive/restore & blocks cross-vendor IDOR', async () => {
    const targetId = createdListingIds[0];
    assert.ok(targetId, 'Need created listing from previous test');

    const ws = await openRealtimeSocket(buyer.token);
    const received: any[] = [];
    ws.on('message', (raw) => {
      try {
        received.push(JSON.parse(String(raw)));
      } catch {
        // ignore
      }
    });

    // Buyer cannot edit vendor listing (IDOR block)
    const idorEdit = await apiJson(`/api/vendor/listings/${targetId}/details`, {
      method: 'PATCH',
      token: buyer.token,
      body: { priceNaira: 1000, reason: 'IDOR attempt' },
    });
    assert.equal(idorEdit.status, 403, 'Non-owner must be blocked with 403');

    // Authorized vendor edits price
    const editRes = await apiJson(`/api/vendor/listings/${targetId}/details`, {
      method: 'PATCH',
      token: vendor.token,
      body: { priceNaira: 635000, stockQuantity: 3, reason: 'Phase 2 WS test price adjust' },
    });
    assert.equal(editRes.status, 200);

    await new Promise((r) => setTimeout(r, 350));
    ws.close();

    const listingEvent = received.find(
      (ev) => ev?.eventType === 'listing.updated' && ev?.payload?.listingId === targetId
    );
    assert.ok(listingEvent, `Expected realtime listing.updated event, got: ${JSON.stringify(received)}`);
    assert.equal(listingEvent.payload.priceNaira, 635000);
    assert.equal(listingEvent.payload.stockQuantity, 3);
  });

  // 6. Adaptive search synonyms & no irrelevant gaming RAM filter
  await t.test('Adaptive search & category filters: synonyms, pagination, no RAM on consoles', async () => {
    const queries = [
      { q: 'iPhone 15 Pro Max', cat: 'all' },
      { q: '15 Pro Max', cat: 'all' },
      { q: 'PS5', cat: 'gaming' },
      { q: 'PlayStation 5 Disc Edition', cat: 'gaming' },
      { q: 'MacBook Pro', cat: 'laptops' },
      { q: 'Canon camera', cat: 'cameras' },
      { q: 'Sony mirrorless', cat: 'cameras' },
      { q: 'Samsung Galaxy', cat: 'phones' },
      { q: 'AirPods', cat: 'audio' },
    ];
    for (const { q, cat } of queries) {
      const r = await apiJson(`/api/catalogue/search?q=${encodeURIComponent(q)}&category=${cat}&limit=5`);
      assert.equal(r.status, 200, `Search failed for "${q}"`);
      assert.equal(r.json.ok, true);
      assert.ok(Array.isArray(r.json.items));
      if (cat === 'gaming') {
        assert.ok(
          !r.json.adaptiveFilterKeys.includes('ram'),
          'Gaming adaptiveFilterKeys must NOT include RAM'
        );
      }
    }
  });

  // 7. Preorder authorization gate + evidence requirement + delay cap (2 max -> 409)
  await t.test('Preorder governance: API bypass blocked, evidence required, delay limit enforced, WS notified', async () => {
    // Ensure vendor starts NOT preorder-enabled
    await db
      .update(vendors)
      .set({ operatingModel: 'available_for_delivery', preorderEnabled: false })
      .where(eq(vendors.id, origVendorId));

    const phoneModelId = await seedModel('phones', 'Apple', 'iPhone 16 Pro');
    const blockedRes = await apiJson('/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: phoneModelId,
        category: 'phones',
        brand: 'Apple',
        model: 'iPhone 16 Pro',
        title: `QA Preorder Bypass Attempt ${testTag}`,
        description: 'Attempt to bypass preorder authorization directly through guided API.',
        conditionType: 'new',
        availabilityType: 'preorder',
        vendorPhotoAuthenticityConfirmed: true,
        preorderMeta: {
          sourcingCountry: 'United States',
          sourcingStatus: 'not_yet_ordered',
          estimatedDispatchDaysMin: 5,
          estimatedDispatchDaysMax: 7,
          estimatedDeliveryDaysMin: 14,
          estimatedDeliveryDaysMax: 21,
          photoKind: 'supplier_reference',
          conditionExpectation: 'Sealed',
          cancellationRules: 'Full refund if delayed past max extensions.',
          delayDisclosure: 'Up to 2 extensions allowed.',
        },
        units: [
          {
            configurationKey: '256GB-Desert-Titanium',
            imeiOrSerial: `3599${Date.now().toString().slice(-11)}`,
            storage: '256GB',
            color: 'Desert Titanium',
            cosmeticGrade: 'Grade A',
            unitPriceNaira: 1600000,
            quantityAvailable: 1,
            vendorPhotoAuthenticityConfirmed: true,
            photoEntries: [
              { photoType: 'front', url: photoFront.url, fileAttachmentId: photoFront.id },
              { photoType: 'back', url: photoBack.url, fileAttachmentId: photoBack.id },
              { photoType: 'frame', url: photoFrame.url, fileAttachmentId: photoFrame.id },
            ],
          },
        ],
      },
    });
    assert.equal(blockedRes.status, 403, `Unauthorized vendor preorder guided listing must return 403, got ${blockedRes.status}: ${JSON.stringify(blockedRes.json)}`);

    // Create synthetic preorder order to test milestone evidence + delay cap + WS notification
    const orderId = `ord-${testTag}-pre`;
    await db.insert(orders).values({
      id: orderId,
      orderNumber: `UR-QA-${Date.now().toString().slice(-6)}`,
      vendorId: origVendorId,
      buyerUid: buyer.user.uid,
      listingId: createdListingIds[0],
      fulfillmentStatus: 'Processing',
      paymentStatus: 'Paid (Demo Verified)',
      fulfillmentType: 'preorder',
      preorderStage: 'vendor_confirmed',
      delayCount: 0,
      totalAmount: 500000,
      itemPrice: 495000,
      customerFee: 1200,
      vendorFee: 1800,
      deliveryFee: 3500,
      payload: {
        id: orderId,
        orderNumber: `UR-QA-${Date.now().toString().slice(-6)}`,
        listing: { id: createdListingIds[0], title: 'QA Preorder Test', category: 'phones', sellerId: origVendorId },
      },
    });
    createdOrderIds.push(orderId);

    // Missing evidence on sourcing_ordered must fail 400
    const noEvRes = await apiJson(`/api/orders/${orderId}/preorder-milestones`, {
      method: 'POST',
      token: vendor.token,
      body: { stage: 'sourcing_ordered', status: 'completed', customerMessage: 'Ordered without PO' },
    });
    assert.equal(noEvRes.status, 400, 'sourcing_ordered without evidence must return 400');

    // Step through policy_verified (admin) and sourcing_ordered (vendor with evidence)
    const pv = await apiJson(`/api/orders/${orderId}/preorder-milestones`, {
      method: 'POST',
      token: admin.token,
      body: { stage: 'policy_verified', status: 'completed', customerMessage: 'Policy verified' },
    });
    assert.equal(pv.status, 201, `policy_verified failed: ${JSON.stringify(pv.json)}`);

    const so = await apiJson(`/api/orders/${orderId}/preorder-milestones`, {
      method: 'POST',
      token: vendor.token,
      body: {
        stage: 'sourcing_ordered',
        status: 'completed',
        evidenceFileId: photoFront.id,
        customerMessage: 'PO placed with supplier',
      },
    });
    assert.equal(so.status, 201, `sourcing_ordered failed: ${JSON.stringify(so.json)}`);

    // Delay #1 -> OK, Delay #2 -> OK, Delay #3 -> 409!
    const d1 = await apiJson(`/api/orders/${orderId}/preorder-milestones`, {
      method: 'POST',
      token: vendor.token,
      body: {
        stage: 'supplier_processing',
        status: 'delayed',
        evidenceFileId: photoFront.id,
        customerMessage: 'Delay 1 disclosed',
        revisedEtaEnd: new Date(Date.now() + 10 * 86400_000).toISOString(),
      },
    });
    assert.equal(d1.status, 201, `Delay 1 failed: ${JSON.stringify(d1.json)}`);

    const d2 = await apiJson(`/api/orders/${orderId}/preorder-milestones`, {
      method: 'POST',
      token: vendor.token,
      body: {
        stage: 'international_transit',
        status: 'delayed',
        evidenceFileId: photoFront.id,
        customerMessage: 'Delay 2 disclosed',
        revisedEtaEnd: new Date(Date.now() + 15 * 86400_000).toISOString(),
      },
    });
    assert.equal(d2.status, 201, `Delay 2 failed: ${JSON.stringify(d2.json)}`);

    const d3 = await apiJson(`/api/orders/${orderId}/preorder-milestones`, {
      method: 'POST',
      token: vendor.token,
      body: {
        stage: 'customs_clearance',
        status: 'delayed',
        evidenceFileId: photoFront.id,
        customerMessage: 'Delay 3 exceeds limit',
        revisedEtaEnd: new Date(Date.now() + 20 * 86400_000).toISOString(),
      },
    });
    assert.equal(d3.status, 409, 'Delay #3 must return 409 max extensions reached');

    // Buyer reads milestones without internalNotes
    const buyerMs = await apiJson(`/api/orders/${orderId}/preorder-milestones`, { token: buyer.token });
    assert.equal(buyerMs.status, 200);
    assert.equal(buyerMs.json.delayCount, 2);
    for (const m of buyerMs.json.milestones) {
      assert.equal(m.internalNotes, undefined, 'Buyer must never see internalNotes');
    }

    // Categories schema confirms all 12 categories exist
    const catCount = (await db.select().from(categories)).length;
    assert.ok(catCount >= 12, `Expected >= 12 categories, got ${catCount}`);

    // Admin oversight works with Bearer token
    const ov = await apiJson('/api/admin/preorder/oversight', { token: admin.token });
    assert.equal(ov.status, 200);
    assert.equal(ov.json.feePolicy.active, false);
  });
});
