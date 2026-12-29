import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import WebSocket from 'ws';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  authSessions,
  catalogueModels,
  deviceUnitPhotos,
  deviceUnits,
  fileAttachments,
  immutableAuditLogs,
  listingChangeHistory,
  listingPriceHistory,
  listings,
  orders,
  platformSettings,
  users,
  vendors,
  wsAuthTickets,
} from '../db/schema.ts';
import { createDbSession } from '../db/users.ts';
import { resolveSafeUploadPath } from './fileStorage.ts';
import {
  buildRecipientSafeOrderView,
  calculateServiceFeeKoboBreakdown,
  FEE_CONFIG_VERSION,
} from '../utils/marketplace.ts';
import { partitionCartByFulfillment } from '../utils/preorderEngine.ts';

const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3000';
const WS_BASE = BASE.replace(/^http/, 'ws');

// Minimal valid 1x1 transparent PNG (67 bytes) so binary magic-byte checks pass cleanly
const TINY_VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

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
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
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
  return { status: res.status, ok: res.ok, json, headers: res.headers };
}

async function mintWsTicket(token: string): Promise<string> {
  const r = await apiJson('/api/auth/ws-ticket', { method: 'POST', token });
  assert.equal(r.status, 200, `Expected 200 from ws-ticket, got ${r.status}: ${JSON.stringify(r.json)}`);
  assert.ok(String(r.json?.ticket || '').startsWith('wst_'), 'ws-ticket must start with wst_');
  return String(r.json.ticket);
}

function attemptWsConnect(url: string, headers: Record<string, string> = {}): Promise<{
  ok: boolean;
  statusCode?: number;
  ws?: WebSocket;
  readyMsg?: any;
}> {
  return new Promise((resolve) => {
    let settled = false;
    const ws = new WebSocket(url, { headers });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.terminate();
        resolve({ ok: false });
      }
    }, 5000);

    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        res.resume();
        resolve({ ok: false, statusCode: res.statusCode });
      }
    });

    ws.once('open', () => {
      ws.once('message', (raw) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          let parsed: any = null;
          try {
            parsed = JSON.parse(String(raw));
          } catch {
            parsed = null;
          }
          resolve({ ok: true, ws, readyMsg: parsed });
        }
      });
    });

    ws.once('error', () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ ok: false });
      }
    });
  });
}

test('Phase 2.1 Acceptance: WS multi-client isolation, file scan gating, gifting privacy, IDOR/RBAC, mixed cart & fees', async (t) => {
  const tag = `p21qa-${Date.now().toString(36)}`;
  const admin = await demoLogin('admin@usedright.demo');

  const tempUids: string[] = [];
  const tempVendorIds: string[] = [];
  const tempOrderIds: string[] = [];
  const tempListingIds: string[] = [];
  const tempFileIds: string[] = [];
  const tempModelIds: string[] = [];
  const tempDiskPaths: string[] = [];
  const openSockets: WebSocket[] = [];

  const createTempUserAndSession = async (label: string, role: 'buyer' | 'vendor') => {
    const uid = `${tag}-u-${label}`;
    const email = `${uid}@example.test`;
    await db.insert(users).values({
      uid,
      email,
      name: `QA ${label}`,
      phone: '+2348000000000',
      state: 'Lagos State',
      role,
      isSuspended: false,
      sessionVersion: 1,
      mfaEnabled: false,
      isDemo: true,
      emailVerified: true,
    });
    tempUids.push(uid);
    const session = await createDbSession({ uid, role, sessionVersion: 1, ttlHours: 1 });
    return { uid, email, token: session.token };
  };

  const createTempVendor = async (label: string, ownerUid: string) => {
    const vendorId = `${tag}-v-${label}`;
    await db.insert(vendors).values({
      id: vendorId,
      vendorNumber: `V-${tag.toUpperCase()}-${label.toUpperCase()}`,
      ownerUid,
      name: `QA Store ${label}`,
      city: 'Ikeja',
      state: 'Lagos State',
      verificationStatus: 'Verified',
      identityStatus: 'Verified',
      socialVerificationStatus: 'Verified',
      originVerified: true,
      suspended: false,
      isDemo: true,
      payload: {
        id: vendorId,
        vendorNumber: `V-${tag.toUpperCase()}-${label.toUpperCase()}`,
        ownerUid,
        name: `QA Store ${label}`,
        city: 'Ikeja',
        state: 'Lagos State',
        verificationStatus: 'Verified',
        identityStatus: 'Verified',
        socialVerificationStatus: 'Verified',
        originVerified: true,
        suspended: false,
      },
    });
    tempVendorIds.push(vendorId);
    return vendorId;
  };

  t.after(async () => {
    for (const ws of openSockets) {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    }
    for (const p of tempDiskPaths) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    if (tempOrderIds.length > 0) {
      await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.targetId, tempOrderIds)).catch(() => {});
      await db.delete(orders).where(inArray(orders.id, tempOrderIds)).catch(() => {});
    }
    if (tempListingIds.length > 0) {
      await db.delete(listingChangeHistory).where(inArray(listingChangeHistory.listingId, tempListingIds)).catch(() => {});
      await db.delete(listingPriceHistory).where(inArray(listingPriceHistory.listingId, tempListingIds)).catch(() => {});
      await db.delete(deviceUnitPhotos).where(inArray(deviceUnitPhotos.listingId, tempListingIds)).catch(() => {});
      await db.delete(deviceUnits).where(inArray(deviceUnits.listingId, tempListingIds)).catch(() => {});
      await db.delete(listings).where(inArray(listings.id, tempListingIds)).catch(() => {});
    }
    if (tempFileIds.length > 0) {
      await db.delete(fileAttachments).where(inArray(fileAttachments.id, tempFileIds)).catch(() => {});
    }
    if (tempModelIds.length > 0) {
      await db.delete(catalogueModels).where(inArray(catalogueModels.id, tempModelIds)).catch(() => {});
    }
    if (tempVendorIds.length > 0) {
      await db.delete(vendors).where(inArray(vendors.id, tempVendorIds)).catch(() => {});
    }
    if (tempUids.length > 0) {
      await db.delete(wsAuthTickets).where(inArray(wsAuthTickets.userUid, tempUids)).catch(() => {});
      await db.delete(authSessions).where(inArray(authSessions.userUid, tempUids)).catch(() => {});
      await db.delete(users).where(inArray(users.uid, tempUids)).catch(() => {});
    }
  });

  // Seed 2 distinct customers & 2 distinct vendors (all isolated and removed in t.after)
  const customerA = await createTempUserAndSession('custA', 'buyer');
  const customerB = await createTempUserAndSession('custB', 'buyer');
  const vendorUserA = await createTempUserAndSession('vendA', 'vendor');
  const vendorUserB = await createTempUserAndSession('vendB', 'vendor');
  const vendorIdA = await createTempVendor('A', vendorUserA.uid);
  const vendorIdB = await createTempVendor('B', vendorUserB.uid);

  const listingIdA = `${tag}-list-A`;
  await db.insert(listings).values({
    id: listingIdA,
    vendorId: vendorIdA,
    title: `QA Phone A ${tag}`,
    category: 'phones',
    brand: 'Apple',
    priceNaira: 250000,
    stockQuantity: 2,
    cosmeticGrade: 'Grade A',
    conditionReport: { summary: 'Tested clean QA device' },
    listingStatus: 'active',
    isDemo: true,
    payload: {
      id: listingIdA,
      title: `QA Phone A ${tag}`,
      category: 'phones',
      brand: 'Apple',
      model: 'iPhone 13',
      sellerId: vendorIdA,
      sellerName: 'QA Store A',
      cosmeticGrade: 'Grade A',
      priceNaira: 250000,
      stockQuantity: 2,
      images: [],
    },
  });
  tempListingIds.push(listingIdA);

  const orderIdA = `${tag}-ord-A`;
  const rtokRaw = `rtok_${crypto.randomBytes(16).toString('hex')}`;
  const rtokHash = crypto.createHash('sha256').update(rtokRaw).digest('hex');
  await db.insert(orders).values({
    id: orderIdA,
    orderNumber: `UR-${tag.toUpperCase()}-A`,
    vendorId: vendorIdA,
    buyerUid: customerA.uid,
    listingId: listingIdA,
    fulfillmentStatus: 'Processing',
    paymentStatus: 'Paid (Demo Verified)',
    fulfillmentType: 'ready_stock',
    totalAmount: 254250,
    itemPrice: 250000,
    customerFee: 750,
    vendorFee: 1250,
    deliveryFee: 3500,
    payload: {
      id: orderIdA,
      orderNumber: `UR-${tag.toUpperCase()}-A`,
      orderOwnerId: customerA.uid,
      buyerId: customerA.uid,
      vendorId: vendorIdA,
      vendorName: 'QA Store A',
      fulfillmentStatus: 'Processing',
      paymentStatus: 'Paid (Demo Verified)',
      deliveryMethod: 'usedright_delivery',
      itemPrice: 250000,
      customerServiceFee: 750,
      vendorServiceFee: 1250,
      deliveryFee: 3500,
      totalPaid: 254250,
      buyerEmail: 'secret-buyer@example.com',
      buyerPhone: '+2348012345678',
      isGift: true,
      giftDetails: {
        recipientName: 'Ada Lovelace',
        recipientPhone: '+2348099998888',
        recipientAddress: {
          fullName: 'Ada Lovelace',
          phone: '+2348099998888',
          street: '14 Admiralty Way',
          city: 'Lekki',
          state: 'Lagos State',
        },
        senderVisibility: 'anonymous',
        senderDisplayName: 'Secret Purchaser Name',
        giftMessage: 'Enjoy your new phone!',
        recipientAccessTokenHash: rtokHash,
        hidePriceFromPackage: true,
      },
      deliveryAddress: {
        fullName: 'Ada Lovelace',
        phone: '+2348099998888',
        street: '14 Admiralty Way',
        city: 'Lekki',
        state: 'Lagos State',
      },
      deliveryVerificationCode: '482910',
      listing: {
        id: listingIdA,
        title: `QA Phone A ${tag}`,
        category: 'phones',
        sellerId: vendorIdA,
        sellerName: 'QA Store A',
        sellerState: 'Lagos State',
        images: [],
      },
      events: [
        {
          title: 'Order placed',
          time: '10:00 AM',
          done: true,
          description: 'Paid ₦254,250 (NGN 254250) by secret-buyer@example.com',
        },
      ],
    },
  });
  tempOrderIds.push(orderIdA);

  // 1. WebSocket Security & 2-Customer / 2-Vendor Isolation
  await t.test('WebSocket rejects unauth, ?token=, forged Origin, ticket replay; isolates 2 customers & 2 vendors; allows reconnect', async () => {
    const unauth = await attemptWsConnect(`${WS_BASE}/ws`);
    assert.equal(unauth.ok, false);
    assert.equal(unauth.statusCode, 401, 'Unauthenticated WS upgrade must return 401');

    const legacyToken = await attemptWsConnect(`${WS_BASE}/ws?token=${encodeURIComponent(customerA.token)}`);
    assert.equal(legacyToken.ok, false);
    assert.equal(legacyToken.statusCode, 401, 'Legacy ?token= query param must return 401');

    const freshTicketForOrigin = await mintWsTicket(customerA.token);
    const badOrigin = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(freshTicketForOrigin)}`, {
      Origin: 'https://evil-attacker.example.com',
    });
    assert.equal(badOrigin.ok, false);
    assert.equal(badOrigin.statusCode, 403, 'Forged cross-site Origin must return 403');

    // Valid ticket connects + replay fails 401
    const ticketCA = await mintWsTicket(customerA.token);
    const connCA = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(ticketCA)}`);
    assert.equal(connCA.ok, true, 'Customer A must connect with valid wst_ ticket');
    assert.equal(connCA.readyMsg?.eventType, 'connection.ready');
    openSockets.push(connCA.ws!);

    const replayCA = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(ticketCA)}`);
    assert.equal(replayCA.ok, false);
    assert.equal(replayCA.statusCode, 401, 'Replayed single-use wst_ ticket must return 401');

    // Connect Customer B, Vendor A, Vendor B
    const connCB = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(await mintWsTicket(customerB.token))}`);
    const connVA = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(await mintWsTicket(vendorUserA.token))}`);
    const connVB = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(await mintWsTicket(vendorUserB.token))}`);
    assert.ok(connCB.ok && connVA.ok && connVB.ok, 'Customer B, Vendor A, Vendor B must connect');
    openSockets.push(connCB.ws!, connVA.ws!, connVB.ws!);

    const msgsCA: any[] = [];
    const msgsCB: any[] = [];
    const msgsVA: any[] = [];
    const msgsVB: any[] = [];
    const collect = (ws: WebSocket, arr: any[]) =>
      ws.on('message', (raw) => {
        try {
          arr.push(JSON.parse(String(raw)));
        } catch {
          // ignore
        }
      });
    collect(connCA.ws!, msgsCA);
    collect(connCB.ws!, msgsCB);
    collect(connVA.ws!, msgsVA);
    collect(connVB.ws!, msgsVB);

    // Trigger real order status update on Order A by Vendor A
    const statusRes = await apiJson(`/api/orders/${orderIdA}/status`, {
      method: 'POST',
      token: vendorUserA.token,
      body: { status: 'Vendor Accepted Order' },
    });
    assert.equal(statusRes.status, 200, `Vendor A status update failed: ${JSON.stringify(statusRes.json)}`);

    await new Promise((r) => setTimeout(r, 400));

    const findOrderEv = (arr: any[]) =>
      arr.find((m) => m?.eventType === 'order.updated' && m?.payload?.orderId === orderIdA);

    assert.ok(findOrderEv(msgsCA), 'Customer A MUST receive order.updated for Order A');
    assert.ok(findOrderEv(msgsVA), 'Vendor A MUST receive order.updated for Order A');
    assert.equal(findOrderEv(msgsCB), undefined, 'Customer B MUST NOT receive Order A event');
    assert.equal(findOrderEv(msgsVB), undefined, 'Vendor B MUST NOT receive Order A event');
    assert.equal(findOrderEv(msgsCA)?.payload?.internalNotes, undefined, 'No internalNotes in WS payload');

    // Reconnect test with fresh ticket
    connCA.ws!.close();
    await new Promise((r) => setTimeout(r, 150));
    const reconnCA = await attemptWsConnect(`${WS_BASE}/ws?ticket=${encodeURIComponent(await mintWsTicket(customerA.token))}`);
    assert.equal(reconnCA.ok, true, 'Reconnect with fresh wst_ ticket must succeed');
    openSockets.push(reconnCA.ws!);
  });

  // 2. public_catalog Antivirus Scan Gating & Ephemeral 404 Honesty
  await t.test('public_catalog file downloads enforce scanStatus (clean=200, pending=423, quarantined/infected/failed=403) & missing ephemeral 404 stays honest', async () => {
    const storageKey = `${tag}-scan.png`;
    const diskPath = resolveSafeUploadPath(storageKey);
    fs.writeFileSync(diskPath, TINY_VALID_PNG);
    tempDiskPaths.push(diskPath);

    const fileId = `fil-${tag}-scan`;
    await db.insert(fileAttachments).values({
      id: fileId,
      ownerUid: vendorUserA.uid,
      storageKey,
      mimeType: 'image/png',
      sizeBytes: TINY_VALID_PNG.length,
      sha256Checksum: crypto.createHash('sha256').update(TINY_VALID_PNG).digest('hex'),
      scanStatus: 'clean',
      visibility: 'public_catalog',
    });
    tempFileIds.push(fileId);

    const cleanRes = await fetch(`${BASE}/api/files/${fileId}`);
    assert.equal(cleanRes.status, 200);
    assert.equal(cleanRes.headers.get('x-urplug-scan-status'), 'clean');
    assert.equal(cleanRes.headers.get('x-content-type-options'), 'nosniff');

    await db.update(fileAttachments).set({ scanStatus: 'pending' }).where(eq(fileAttachments.id, fileId));
    const pendingRes = await fetch(`${BASE}/api/files/${fileId}`);
    assert.equal(pendingRes.status, 423, 'Pending scan public file must return 423');

    for (const badStatus of ['quarantined', 'infected', 'failed']) {
      await db.update(fileAttachments).set({ scanStatus: badStatus }).where(eq(fileAttachments.id, fileId));
      const badRes = await fetch(`${BASE}/api/files/${fileId}`);
      assert.equal(badRes.status, 403, `${badStatus} public file must return 403`);
    }

    // Confirm known ephemeral missing file still honestly returns 404 (not suppressed or faked)
    const missingRes = await fetch(`${BASE}/api/files/fil-1796995758608-037cbeab`);
    assert.equal(missingRes.status, 404, 'Missing ephemeral /tmp binary must honestly return 404');
  });

  // 3. Gift Recipient Portal Token Security & Financial/Contact Redaction
  await t.test('Gift recipient portal enforces rtok hash matching, strips financials & redacts timeline leaks, hides PIN from purchaser', async () => {
    const noTok = await apiJson(`/api/orders/${orderIdA}/recipient-view`);
    assert.equal(noTok.status, 403, 'Missing rtok must return 403');

    const badTok = await apiJson(`/api/orders/${orderIdA}/recipient-view?rtok=wrong-token`);
    assert.equal(badTok.status, 403, 'Invalid rtok must return 403');

    const badComplaint = await apiJson(`/api/orders/${orderIdA}/recipient-complaint`, {
      method: 'POST',
      body: { rtok: 'wrong-token', category: 'Damaged', description: 'Unauthorized test' },
    });
    assert.equal(badComplaint.status, 403, 'Invalid rtok complaint must return 403');

    const validView = await apiJson(`/api/orders/${orderIdA}/recipient-view?rtok=${encodeURIComponent(rtokRaw)}`);
    assert.equal(validView.status, 200, `Valid rtok view failed: ${JSON.stringify(validView.json)}`);
    const v = validView.json.view;
    assert.equal(v.totalPaid, undefined);
    assert.equal(v.itemPrice, undefined);
    assert.equal(v.customerServiceFee, undefined);
    assert.equal(v.vendorServiceFee, undefined);
    assert.equal(v.buyerEmail, undefined);
    assert.equal(v.buyerPhone, undefined);
    assert.equal(v.senderDisplayMode, 'anonymous');
    assert.equal(v.senderDisplayLabel, 'Anonymous Sender');
    assert.equal(v.hidePriceFromPackage, true);
    const evDesc = String(v.events?.[0]?.description || '');
    assert.ok(!evDesc.includes('254,250') && !evDesc.includes('NGN 254250'), `Amount leaked in event description: ${evDesc}`);
    assert.ok(!evDesc.includes('secret-buyer@example.com'), `Email leaked in event description: ${evDesc}`);
    assert.ok(evDesc.includes('[amount hidden]') && evDesc.includes('[contact hidden]'));

    // Direct unit check on buildRecipientSafeOrderView sanitizer
    const unitView = buildRecipientSafeOrderView({
      id: orderIdA,
      orderNumber: 'UR-UNIT',
      fulfillmentStatus: 'Processing',
      deliveryMethod: 'usedright_delivery',
      itemPrice: 100000,
      deliveryFee: 2000,
      totalPaid: 102500,
      isGift: true,
      giftDetails: {
        recipientName: 'Test',
        recipientPhone: '+2348000000001',
        recipientAddress: { fullName: 'Test', phone: '+2348000000001', street: '1 St', city: 'Yaba', state: 'Lagos State' },
        senderVisibility: 'anonymous',
        senderDisplayName: 'Hidden Giver',
        hidePriceFromPackage: true,
      },
      deliveryAddress: { fullName: 'Test', phone: '+2348000000001', street: '1 St', city: 'Yaba', state: 'Lagos State' },
      listing: { id: listingIdA, title: 'Test', category: 'phones', sellerId: vendorIdA, sellerName: 'S', sellerState: 'Lagos State', images: [] },
      events: [{ title: 'Note', time: '12:00', done: true, description: 'Charged ₦99,500 by a@b.co' }],
    } as any);
    assert.ok(unitView.events[0].description?.includes('[amount hidden]'));
    assert.ok(unitView.events[0].description?.includes('[contact hidden]'));

    // Purchaser must NOT see gift recipient delivery PIN via read or resend endpoints
    const buyerPinRes = await apiJson(`/api/orders/${orderIdA}/delivery-code`, { token: customerA.token });
    assert.equal(buyerPinRes.status, 403, `Gift purchaser must not retrieve recipient delivery PIN, got ${buyerPinRes.status}`);
    const buyerResendRes = await apiJson(`/api/orders/${orderIdA}/delivery-code/resend`, {
      method: 'POST',
      token: customerA.token,
    });
    assert.equal(buyerResendRes.status, 200);
    assert.equal(buyerResendRes.json.code, undefined, 'Gift purchaser must not receive raw PIN on resend');
    assert.equal(buyerResendRes.json.resentToRecipientOnly, true);
  });

  // 4. IDOR / RBAC / Preorder Governance Security Matrix
  await t.test('IDOR & RBAC matrix blocks cross-customer, customer->vendor, cross-vendor & unauth admin oversight', async () => {
    const crossCustPin = await apiJson(`/api/orders/${orderIdA}/delivery-code`, { token: customerB.token });
    assert.equal(crossCustPin.status, 403, 'Customer B must be blocked from Customer A order PIN');

    const custStatus = await apiJson(`/api/orders/${orderIdA}/status`, {
      method: 'POST',
      token: customerA.token,
      body: { status: 'Seller preparing device' },
    });
    assert.equal(custStatus.status, 403, 'Customer must not update vendor order status');

    const crossVendStatus = await apiJson(`/api/orders/${orderIdA}/status`, {
      method: 'POST',
      token: vendorUserB.token,
      body: { status: 'Seller preparing device' },
    });
    assert.equal(crossVendStatus.status, 403, 'Vendor B must not update Vendor A order status');

    const crossVendEdit = await apiJson(`/api/vendor/listings/${listingIdA}/details`, {
      method: 'PATCH',
      token: vendorUserB.token,
      body: { priceNaira: 1000, reason: 'Cross-vendor IDOR attempt' },
    });
    assert.equal(crossVendEdit.status, 403, 'Vendor B must not edit Vendor A listing');

    const crossVendHist = await apiJson(`/api/vendor/listings/${listingIdA}/history`, {
      token: vendorUserB.token,
    });
    assert.equal(crossVendHist.status, 403, 'Vendor B must not view Vendor A listing history');

    const unauthAdmin = await apiJson('/api/admin/preorder/oversight');
    assert.equal(unauthAdmin.status, 401, 'Unauthenticated admin oversight must return 401');

    const custAdmin = await apiJson('/api/admin/preorder/oversight', { token: customerA.token });
    assert.equal(custAdmin.status, 403, 'Buyer must be blocked from admin oversight');

    const adminOv = await apiJson('/api/admin/preorder/oversight', { token: admin.token });
    assert.equal(adminOv.status, 200);
    assert.equal(adminOv.json.feePolicy.version, 'preorder-proposed-2026.1');
    assert.equal(adminOv.json.feePolicy.active, false);
  });

  // 5. Mixed Cart Partitioning & Live Fee Schedule 2026.4 Clamps
  await t.test('Mixed cart separates ready_stock vs preorder; live fee schedule 2026.4 clamps preserved', async () => {
    const part = partitionCartByFulfillment([
      { id: 'item-1', availabilityType: 'ready_stock' },
      { id: 'item-2', availabilityType: 'preorder' },
    ]);
    assert.equal(part.isMixed, true);
    assert.equal(part.readyStockItems.length, 1);
    assert.equal(part.preorderItems.length, 1);

    assert.equal(FEE_CONFIG_VERSION, '2026.4');
    const cMin = calculateServiceFeeKoboBreakdown({ eligibleSubtotalKobo: 50_000_00, rate: 0.003, maxAllowedRate: 0.05, minFeeKobo: 500_00, maxFeeKobo: 1200_00 });
    const cMax = calculateServiceFeeKoboBreakdown({ eligibleSubtotalKobo: 2_000_000_00, rate: 0.003, maxAllowedRate: 0.05, minFeeKobo: 500_00, maxFeeKobo: 1200_00 });
    const vMin = calculateServiceFeeKoboBreakdown({ eligibleSubtotalKobo: 50_000_00, rate: 0.005, maxAllowedRate: 0.05, minFeeKobo: 500_00, maxFeeKobo: 1800_00 });
    const vMax = calculateServiceFeeKoboBreakdown({ eligibleSubtotalKobo: 2_000_000_00, rate: 0.005, maxAllowedRate: 0.05, minFeeKobo: 500_00, maxFeeKobo: 1800_00 });
    assert.equal(cMin.feeNaira, 500);
    assert.equal(cMax.feeNaira, 1200);
    assert.equal(vMin.feeNaira, 500);
    assert.equal(vMax.feeNaira, 1800);

    const [pf] = await db.select().from(platformSettings).where(eq(platformSettings.key, 'preorder_fee_config')).limit(1);
    assert.equal((pf?.value as any)?.active, false);
  });
});
