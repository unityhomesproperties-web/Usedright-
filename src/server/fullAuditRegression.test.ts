import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import {
  authSessions,
  immutableAuditLogs,
  listings,
  orders,
  paymentHolds,
  returnCaseEvents,
  returnCases,
  staffProfiles,
  users,
} from '../db/schema.ts';
import { createDbSession, hashPasswordScrypt } from '../db/users.ts';
import { encryptImeiOrSerial } from './imeiCrypto.ts';
import { attachRealtimeWebSocketServer, emitRealtimeEvent } from './realtimeHub.ts';
import { extractClientIp } from './rateLimit.ts';

async function apiJson(
  baseUrl: string,
  path: string,
  opts: {
    method?: string;
    token?: string;
    body?: Record<string, unknown>;
    headers?: Record<string, string>;
  } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data, headers: res.headers };
}

test('Full Audit Security & Reliability Regression Suite', async (t) => {
  await ensureDatabaseSeeded();
  const app = createApp();
  const server = http.createServer(app);
  attachRealtimeWebSocketServer(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const [sampleListing] = await db
    .select({ id: listings.id, vendorId: listings.vendorId })
    .from(listings)
    .limit(1);
  assert.ok(sampleListing, 'Expected at least one seeded listing for regression fixtures.');
  const fixtureListingId = sampleListing.id;
  const fixtureVendorId = sampleListing.vendorId || 'vendor-1';
  const createdUids: string[] = [];
  const createdOrderIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdReturnIds: string[] = [];

  t.after(async () => {
    try {
      if (createdReturnIds.length > 0) {
        await db.delete(returnCaseEvents).where(inArray(returnCaseEvents.returnCaseId, createdReturnIds));
        await db.delete(returnCases).where(inArray(returnCases.id, createdReturnIds));
      }
      if (createdHoldIds.length > 0) {
        await db.delete(paymentHolds).where(inArray(paymentHolds.id, createdHoldIds));
      }
      if (createdOrderIds.length > 0) {
        await db.delete(orders).where(inArray(orders.id, createdOrderIds));
      }
      if (createdUids.length > 0) {
        await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.actorId, createdUids));
        await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
        await db.delete(staffProfiles).where(inArray(staffProfiles.userUid, createdUids));
        await db.delete(users).where(inArray(users.uid, createdUids));
      }
    } finally {
      server.close();
    }
  });

  await t.test('1. Readiness probe (/api/health/ready) returns 200 with DB connectivity status', async () => {
    const res = await apiJson(baseUrl, '/api/health/ready');
    assert.equal(res.status, 200);
    assert.equal(res.data.ready, true);
    assert.equal(res.data.database, 'connected');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  await t.test('2. IMEI encryption fails closed in production when secret is unset', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevImei = process.env.IMEI_ENCRYPTION_SECRET;
    const prevNin = process.env.NIN_ENCRYPTION_SECRET;
    const prevAuth = process.env.AUTH_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.IMEI_ENCRYPTION_SECRET;
      delete process.env.NIN_ENCRYPTION_SECRET;
      delete process.env.AUTH_SECRET;
      assert.throws(() => encryptImeiOrSerial('356938035643809'), /IMEI_ENCRYPTION_SECRET/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevImei !== undefined) process.env.IMEI_ENCRYPTION_SECRET = prevImei;
      if (prevNin !== undefined) process.env.NIN_ENCRYPTION_SECRET = prevNin;
      if (prevAuth !== undefined) process.env.AUTH_SECRET = prevAuth;
    }
  });

  await t.test('3. Rate limiter ignores spoofed X-Forwarded-For header', async () => {
    const fakeReq = {
      ip: '198.51.100.10',
      socket: { remoteAddress: '198.51.100.10' },
      header: (name: string) =>
        name.toLowerCase() === 'x-forwarded-for' ? '203.0.113.99, 10.0.0.1' : undefined,
    } as any;
    assert.equal(extractClientIp(fakeReq), '198.51.100.10');
  });

  await t.test('4. Login rejects suspended account only after verifying password (no enumeration)', async () => {
    const uid = `usr-susp-${runId}`;
    const email = `susp-${runId}@example.com`;
    const password = 'ValidPassword99!';
    createdUids.push(uid);
    await db.insert(users).values({
      uid,
      email,
      name: 'Suspended Audit User',
      role: 'buyer',
      passwordHash: hashPasswordScrypt(password),
      isSuspended: true,
      restrictionStatus: 'suspended',
      isDemo: true,
    });

    const wrongPw = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password: 'WrongPassword123!' },
    });
    assert.equal(wrongPw.status, 401);

    const rightPw = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(rightPw.status, 403);
  });

  await t.test('5. Contact OTP enforces channel binding and 5-attempt lockout with hash invalidation', async () => {
    const uid = `usr-otp-${runId}`;
    const email = `otp-${runId}@example.com`;
    createdUids.push(uid);
    await db.insert(users).values({
      uid,
      email,
      name: 'OTP Audit User',
      role: 'buyer',
      phone: '+2348039990001',
      passwordHash: hashPasswordScrypt('ValidPassword99!'),
      isDemo: true,
      emailVerified: false,
      phoneVerified: false,
      primaryContactChannel: 'email',
    });
    const session = await createDbSession({ uid, role: 'buyer', sessionVersion: 1 });

    // Send OTP for email
    const sendRes = await apiJson(baseUrl, '/api/auth/contact-otp/send', {
      method: 'POST',
      token: session.token,
      body: { channel: 'email' },
    });
    assert.equal(sendRes.status, 200);
    const code = sendRes.data.demoPreviewCode as string;
    assert.match(code, /^\d{6}$/);

    // Verify primaryContactChannel stays untouched until verified (switch test to phone)
    const sendPhone = await apiJson(baseUrl, '/api/auth/contact-otp/send', {
      method: 'POST',
      token: session.token,
      body: { channel: 'phone' },
    });
    assert.equal(sendPhone.status, 200);
    const phoneCode = sendPhone.data.demoPreviewCode as string;
    const [midUser] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    assert.equal(midUser.primaryContactChannel, 'email');

    // Attempt channel swap: submit phone OTP against email channel -> MUST fail!
    const swapRes = await apiJson(baseUrl, '/api/auth/contact-otp/verify', {
      method: 'POST',
      token: session.token,
      body: { channel: 'email', code: phoneCode },
    });
    assert.equal(swapRes.status, 400);

    // Exhaust 5 wrong attempts on phone channel -> MUST lock out and clear OTP hash!
    for (let i = 0; i < 4; i++) {
      const bad = await apiJson(baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: session.token,
        body: { channel: 'phone', code: '000000' },
      });
      assert.equal(bad.status, 400);
    }
    const fifth = await apiJson(baseUrl, '/api/auth/contact-otp/verify', {
      method: 'POST',
      token: session.token,
      body: { channel: 'phone', code: '000000' },
    });
    assert.equal(fifth.status, 429);

    // Even the real code must now fail because OTP hash was invalidated
    const afterLockout = await apiJson(baseUrl, '/api/auth/contact-otp/verify', {
      method: 'POST',
      token: session.token,
      body: { channel: 'phone', code: phoneCode },
    });
    assert.ok(afterLockout.status === 400 || afterLockout.status === 429);
  });

  await t.test('6. Returns enforce delivery cost cap, lock closed cases from vendor overwrite & gate direct refunds behind Finance approval', async () => {
    const buyerUid = `usr-retb-${runId}`;
    const supportUid = `usr-supp-${runId}`;
    const orderId = `ord-ret-${runId}`;
    const holdId = `hold-ret-${runId}`;
    createdUids.push(buyerUid, supportUid);
    createdOrderIds.push(orderId);
    createdHoldIds.push(holdId);

    await db.insert(users).values([
      {
        uid: buyerUid,
        email: `retb-${runId}@example.com`,
        name: 'Return Buyer',
        role: 'buyer',
        passwordHash: hashPasswordScrypt('ValidPassword99!'),
        isDemo: true,
      },
      {
        uid: supportUid,
        email: `supp-${runId}@example.com`,
        name: 'Support Staff No Finance',
        role: 'admin',
        passwordHash: hashPasswordScrypt('ValidPassword99!'),
        isDemo: true,
      },
    ]);
    await db.insert(staffProfiles).values({
      userUid: supportUid,
      email: `supp-${runId}@example.com`,
      fullName: 'Support Staff No Finance',
      hierarchyRole: 'department_staff',
      rolePreset: 'support_disputes',
      departments: ['support_disputes'],
      permissions: {
        support_disputes: { view: true, manage: true, approve: false, viewSensitive: false },
      },
      isActive: true,
    });

    const deliveredAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await db.insert(orders).values({
      id: orderId,
      orderNumber: `UR-RET-${runId.slice(-6)}`,
      vendorId: fixtureVendorId,
      buyerUid,
      listingId: fixtureListingId,
      fulfillmentStatus: 'Completed',
      paymentStatus: 'Held',
      totalAmount: 50000,
      itemPrice: 50000,
      deliveryFee: 2000,
      isDemo: true,
      payload: {
        id: orderId,
        orderNumber: `UR-RET-${runId.slice(-6)}`,
        vendorId: fixtureVendorId,
        vendorName: 'Prime Gadgets',
        buyerId: buyerUid,
        buyerName: 'Return Buyer',
        listing: { id: fixtureListingId, sellerId: fixtureVendorId, title: 'Test Phone', price: 50000 },
        itemPrice: 50000,
        deliveryFee: 2000,
        totalAmount: 50000,
        paymentStatus: 'Held',
        fulfillmentStatus: 'Completed',
        deliveredAt,
        events: [],
        isDemoTransaction: true,
      },
    });
    await db.insert(paymentHolds).values({
      id: holdId,
      orderId,
      orderNumber: `UR-RET-${runId.slice(-6)}`,
      vendorId: fixtureVendorId,
      grossAmount: 50000,
      netVendorPayout: 48000,
      status: 'Held in Escrow',
      isDemo: true,
      payload: {
        id: holdId,
        orderId,
        orderNumber: `UR-RET-${runId.slice(-6)}`,
        vendorId: fixtureVendorId,
        vendorName: 'Prime Gadgets',
        grossAmount: 50000,
        netVendorPayout: 48000,
        status: 'Held in Escrow',
        isDisputed: false,
      },
    });

    const buyerSess = await createDbSession({ uid: buyerUid, role: 'buyer', sessionVersion: 1 });
    const supportSess = await createDbSession({ uid: supportUid, role: 'admin', sessionVersion: 1 });

    // Excessive client-supplied return delivery cost (> ₦7,000) MUST be rejected
    const badCost = await apiJson(baseUrl, '/api/returns', {
      method: 'POST',
      token: buyerSess.token,
      body: {
        orderId,
        reason: 'undisclosed_fault',
        description: 'Testing delivery cost inflation attack vector rejection.',
        returnDeliveryCostNaira: 45000,
      },
    });
    assert.equal(badCost.status, 400);

    // Valid return creation succeeds
    const validRet = await apiJson(baseUrl, '/api/returns', {
      method: 'POST',
      token: buyerSess.token,
      body: {
        orderId,
        reason: 'undisclosed_fault',
        description: 'Speaker is distorted and was not disclosed in listing.',
        returnDeliveryCostNaira: 3000,
      },
    });
    assert.equal(validRet.status, 201);
    const retId = validRet.data.returnCase.id as string;
    createdReturnIds.push(retId);

    // Support staff WITHOUT finance_payments:approve MUST NOT directly issue refund below Maker-Checker threshold
    const unauthRefund = await apiJson(baseUrl, `/api/admin/returns/${retId}/resolve`, {
      method: 'POST',
      token: supportSess.token,
      body: {
        status: 'refunded',
        adminDecision: 'Attempting direct refund without finance approval scope.',
        refundAmountNaira: 1000,
      },
    });
    assert.equal(unauthRefund.status, 403);

    // Close return case, then verify vendor cannot overwrite closed case via /returns/:id/respond
    const closeRes = await apiJson(baseUrl, `/api/admin/returns/${retId}/resolve`, {
      method: 'POST',
      token: supportSess.token,
      body: {
        status: 'closed',
        adminDecision: 'Closed after review for regression check.',
      },
    });
    assert.equal(closeRes.status, 200);

    const overwriteClosed = await apiJson(baseUrl, `/api/returns/${retId}/respond`, {
      method: 'POST',
      token: supportSess.token,
      body: {
        decision: 'approved',
        response: 'Attempt to mutate closed return case.',
      },
    });
    assert.equal(overwriteClosed.status, 409);

    // Vendor/ops cannot regress Completed order back to Vendor Accepted Order
    const opsUid = `usr-ops-${runId}`;
    createdUids.push(opsUid);
    await db.insert(users).values({
      uid: opsUid,
      email: `ops-${runId}@example.com`,
      name: 'Ops Staff',
      role: 'admin',
      passwordHash: hashPasswordScrypt('ValidPassword99!'),
      isDemo: true,
    });
    await db.insert(staffProfiles).values({
      userUid: opsUid,
      email: `ops-${runId}@example.com`,
      fullName: 'Ops Staff',
      hierarchyRole: 'department_staff',
      rolePreset: 'operations',
      departments: ['orders_operations'],
      permissions: {
        orders_operations: { view: true, manage: true, approve: false, viewSensitive: false },
      },
      isActive: true,
    });
    const opsSess = await createDbSession({ uid: opsUid, role: 'admin', sessionVersion: 1 });
    const regressRes = await apiJson(baseUrl, `/api/orders/${orderId}/status`, {
      method: 'POST',
      token: opsSess.token,
      body: { status: 'Vendor Accepted Order' },
    });
    assert.equal(regressRes.status, 409);
  });

  await t.test('7. Delivery problem wrong_address_or_phone pauses hold settlement', async () => {
    const buyerUid = `usr-dlv-${runId}`;
    const orderId = `ord-dlv-${runId}`;
    const holdId = `hold-dlv-${runId}`;
    createdUids.push(buyerUid);
    createdOrderIds.push(orderId);
    createdHoldIds.push(holdId);

    await db.insert(users).values({
      uid: buyerUid,
      email: `dlv-${runId}@example.com`,
      name: 'Delivery Buyer',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('ValidPassword99!'),
      isDemo: true,
    });
    await db.insert(orders).values({
      id: orderId,
      orderNumber: `UR-DLV-${runId.slice(-6)}`,
      vendorId: fixtureVendorId,
      buyerUid,
      listingId: fixtureListingId,
      fulfillmentStatus: 'Shipped',
      paymentStatus: 'Held',
      totalAmount: 100000,
      itemPrice: 98000,
      deliveryFee: 2000,
      isDemo: true,
      payload: {
        id: orderId,
        orderNumber: `UR-DLV-${runId.slice(-6)}`,
        vendorId: fixtureVendorId,
        vendorName: 'Prime Gadgets',
        buyerId: buyerUid,
        buyerName: 'Delivery Buyer',
        listing: { id: fixtureListingId, sellerId: fixtureVendorId, title: 'Test Phone', price: 98000 },
        itemPrice: 98000,
        deliveryFee: 2000,
        totalAmount: 100000,
        paymentStatus: 'Held',
        fulfillmentStatus: 'Shipped',
        events: [],
        isDemoTransaction: true,
      },
    });
    await db.insert(paymentHolds).values({
      id: holdId,
      orderId,
      orderNumber: `UR-DLV-${runId.slice(-6)}`,
      vendorId: fixtureVendorId,
      grossAmount: 100000,
      netVendorPayout: 95000,
      status: 'Held in Escrow',
      isDemo: true,
      payload: {
        id: holdId,
        orderId,
        orderNumber: `UR-DLV-${runId.slice(-6)}`,
        vendorId: fixtureVendorId,
        vendorName: 'Prime Gadgets',
        grossAmount: 100000,
        netVendorPayout: 95000,
        status: 'Held in Escrow',
        isDisputed: false,
      },
    });

    const buyerSess = await createDbSession({ uid: buyerUid, role: 'buyer', sessionVersion: 1 });
    const probRes = await apiJson(baseUrl, `/api/orders/${orderId}/delivery-problem`, {
      method: 'POST',
      token: buyerSess.token,
      body: {
        type: 'wrong_address_or_phone',
        details: 'Rider had wrong phone number and could not reach me.',
      },
    });
    assert.equal(probRes.status, 200);
    const [updatedOrderRow] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    const [updatedHoldRow] = await db.select().from(paymentHolds).where(eq(paymentHolds.id, holdId)).limit(1);
    assert.equal((updatedOrderRow?.payload as any)?.disputePaused, true);
    assert.equal(updatedHoldRow?.status, 'Dispute Opened');
  });

  await t.test('8. WebSocket rejects mismatched cross-site Origin header and isolates demo events', async () => {
    const uid = `usr-ws-${runId}`;
    createdUids.push(uid);
    await db.insert(users).values({
      uid,
      email: `ws-${runId}@example.com`,
      name: 'WS Audit User',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('ValidPassword99!'),
      isDemo: false,
    });
    const session = await createDbSession({ uid, role: 'buyer', sessionVersion: 1 });

    // Cross-site origin MUST be rejected (403)
    const rejectedStatus = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${wsUrl}?token=${encodeURIComponent(session.token)}`, {
        headers: { Origin: 'https://evil-attacker.example.com' },
      });
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode || 0);
      });
      ws.on('open', () => {
        ws.close();
        resolve(200);
      });
      ws.on('error', () => resolve(0));
    });
    assert.equal(rejectedStatus, 403);

    // Same-host origin connects cleanly and ignores mismatched isDemo broadcast
    const receivedDemoEvents: any[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsUrl}`, {
        headers: {
          Origin: `http://127.0.0.1:${address.port}`,
          Cookie: `urplug_sid=${encodeURIComponent(session.token)}`,
        },
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.eventType === 'connection.ready') {
          const delivered = emitRealtimeEvent({
            eventType: 'order.updated',
            recipientUids: [uid],
            isDemo: true,
            payload: { secret: 'demo-only' },
          });
          assert.equal(delivered, 0);
          setTimeout(() => {
            ws.close();
            resolve();
          }, 80);
        } else {
          receivedDemoEvents.push(msg);
        }
      });
      ws.on('error', reject);
    });
    assert.equal(receivedDemoEvents.length, 0);
  });
});
