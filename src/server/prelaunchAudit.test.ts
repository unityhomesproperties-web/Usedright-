import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db, pool } from '../db/index.ts';
import {
  authSessions,
  immutableAuditLogs,
  inventoryReservations,
  ledgerEntries,
  listings as listingsTable,
  makerCheckerApprovals,
  notifications as notificationsTable,
  orders as ordersTable,
  parentOrders as parentOrdersTable,
  paymentHolds as paymentHoldsTable,
  paymentSessions as paymentSessionsTable,
  paymentWebhookEvents,
  payoutBatches,
  promotionsCampaigns,
  returnCaseEvents,
  returnCases,
  staffProfiles,
  users as usersTable,
  vendorPayoutItems,
  vendorReserves,
  vendors as vendorsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { createDbSession, hashPasswordScrypt } from '../db/users.ts';
import { isPaymentHoldEligibleForDailyPayout } from './payoutEngine.ts';
import {
  loadFullMarketplaceState,
  upsertListingRecord,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
  upsertVendorRecord,
} from './repository.ts';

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
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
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

function signBachsWebhook(rawBody: string, secret: string): string {
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  return `t=${ts},v1=${sig}`;
}

async function demoLogin(baseUrl: string, email: string) {
  const res = await apiJson(baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email },
  });
  assert.equal(res.status, 200, `demoLogin failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data as { token: string; user: any; staffProfile: any };
}

async function insertParentOrderRow(params: {
  id: string;
  parentOrderNumber: string;
  buyerUid: string;
  totalAmount: number;
}) {
  await db.insert(parentOrdersTable).values({
    id: params.id,
    parentOrderNumber: params.parentOrderNumber,
    buyerUid: params.buyerUid,
    idempotencyKey: `idem-${params.id}`,
    subtotalAmount: params.totalAmount - 3500,
    eligibleSubtotalNaira: params.totalAmount - 3500,
    customerServiceFee: 500,
    actualDeliveryCost: 3000,
    customerDeliveryCharge: 3000,
    totalAmount: params.totalAmount,
    deliveryMethod: 'usedright_delivery',
    isDemo: false,
    environment: 'development',
    payload: {
      id: params.id,
      parentOrderNumber: params.parentOrderNumber,
      buyerId: params.buyerUid,
      totalAmountPaid: params.totalAmount,
    },
  });
}

test('Pre-Launch Audit Regression Suite: Webhooks, Payout Locks, Returns, Maker-Checker & Custom Vendor Isolation', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();
  const runId = `${Date.now()}-${crypto.randomInt(1000, 9999)}`;

  const createdUids: string[] = [];
  const createdVendorIds: string[] = [];
  const createdListingIds: string[] = [];
  const createdCampaignIds: string[] = [];
  const createdParentOrderIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdHoldIds: string[] = [];
  const createdPaymentRefs: string[] = [];
  const createdWebhookEventIds: string[] = [];
  const createdBatchIds: string[] = [];
  const createdReserveIds: string[] = [];
  const createdApprovalIds: string[] = [];
  const createdReturnIds: string[] = [];
  const createdLedgerIds: string[] = [];

  const admin = await demoLogin(baseUrl, 'admin@usedright.demo');
  const stateRes = await apiJson(baseUrl, '/api/state');
  assert.equal(stateRes.status, 200);
  const baseListing = (stateRes.data.listings as any[]).find(
    (l) => l.sellerId === 'vendor-1' && l.status === 'Active'
  );
  const baseVendor = (stateRes.data.vendors as any[]).find((v) => v.id === 'vendor-1');
  assert.ok(baseListing, 'Expected seeded active listing');
  assert.ok(baseVendor, 'Expected seeded vendor-1');

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (createdReturnIds.length > 0) {
      await db.delete(returnCaseEvents).where(inArray(returnCaseEvents.returnCaseId, createdReturnIds));
      await db.delete(returnCases).where(inArray(returnCases.id, createdReturnIds));
    }
    if (createdApprovalIds.length > 0) {
      await db.delete(makerCheckerApprovals).where(inArray(makerCheckerApprovals.id, createdApprovalIds));
    }
    if (createdLedgerIds.length > 0) {
      await db.delete(ledgerEntries).where(inArray(ledgerEntries.id, createdLedgerIds));
    }
    if (createdOrderIds.length > 0) {
      await db.delete(ledgerEntries).where(inArray(ledgerEntries.orderId, createdOrderIds));
      await db.delete(notificationsTable).where(inArray(notificationsTable.orderId, createdOrderIds));
      await db.delete(paymentHoldsTable).where(inArray(paymentHoldsTable.orderId, createdOrderIds));
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdHoldIds.length > 0) {
      await db.delete(paymentHoldsTable).where(inArray(paymentHoldsTable.id, createdHoldIds));
    }
    if (createdParentOrderIds.length > 0) {
      await db.delete(parentOrdersTable).where(inArray(parentOrdersTable.id, createdParentOrderIds));
    }
    if (createdPaymentRefs.length > 0) {
      await db.delete(inventoryReservations).where(inArray(inventoryReservations.sessionReference, createdPaymentRefs));
      await db.delete(paymentSessionsTable).where(inArray(paymentSessionsTable.reference, createdPaymentRefs));
    }
    if (createdWebhookEventIds.length > 0) {
      await db.delete(paymentWebhookEvents).where(inArray(paymentWebhookEvents.providerEventId, createdWebhookEventIds));
    }
    if (createdBatchIds.length > 0) {
      await db.delete(vendorPayoutItems).where(inArray(vendorPayoutItems.batchId, createdBatchIds));
      await db.delete(payoutBatches).where(inArray(payoutBatches.id, createdBatchIds));
    }
    if (createdReserveIds.length > 0) {
      await db.delete(vendorReserves).where(inArray(vendorReserves.id, createdReserveIds));
    }
    if (createdCampaignIds.length > 0) {
      await db.delete(promotionsCampaigns).where(inArray(promotionsCampaigns.id, createdCampaignIds));
    }
    if (createdListingIds.length > 0) {
      await db.delete(listingsTable).where(inArray(listingsTable.id, createdListingIds));
    }
    if (createdVendorIds.length > 0) {
      await db.delete(vendorsTable).where(inArray(vendorsTable.id, createdVendorIds));
    }
    if (createdUids.length > 0) {
      await db.delete(notificationsTable).where(inArray(notificationsTable.recipientUid, createdUids));
      await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
      await db.delete(staffProfiles).where(inArray(staffProfiles.userUid, createdUids));
      await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.actorId, createdUids));
      await db.delete(usersTable).where(inArray(usersTable.uid, createdUids));
    }
  });

  // ------------------------------------------------------------------
  // 1. Fail-closed Bachs Webhook Validation & Inventory Release
  // ------------------------------------------------------------------
  await t.test('1. Webhook strictly rejects missing amount/currency and releases reservations on expiry/failure', async () => {
    const prevSecret = process.env.BACHS_WEBHOOK_SECRET;
    const testSecret = `whsec_prelaunch_${runId}`;
    process.env.BACHS_WEBHOOK_SECRET = testSecret;

    try {
      const ref1 = `PAY-AUDIT-MISS-${runId}`;
      const ref2 = `PAY-AUDIT-EXP-${runId}`;
      createdPaymentRefs.push(ref1, ref2);

      const sessionListingId = `dev-wh-${runId}`;
      createdListingIds.push(sessionListingId);
      await upsertListingRecord({
        ...baseListing,
        id: sessionListingId,
        title: `Webhook Reservation Device ${runId}`,
        price: 200000,
        stockQuantity: 2,
        totalStock: 2,
        status: 'Active',
        isSold: false,
        variations: undefined,
      });

      const now = new Date();
      const expiresAt = new Date(now.getTime() + 15 * 60_000);
      await db.insert(paymentSessionsTable).values([
        {
          reference: ref1,
          idempotencyKey: `idem-${ref1}`,
          buyerUid: 'demo-buyer-1',
          amount: 203600,
          status: 'initialized',
          paymentProvider: 'bachs',
          paymentState: 'pending',
          isDemoTransaction: false,
          expiresAt,
          payload: {},
        },
        {
          reference: ref2,
          idempotencyKey: `idem-${ref2}`,
          buyerUid: 'demo-buyer-1',
          amount: 203600,
          status: 'initialized',
          paymentProvider: 'bachs',
          paymentState: 'pending',
          isDemoTransaction: false,
          expiresAt,
          payload: {},
        },
      ]);

      await db.insert(inventoryReservations).values({
        id: `res-${runId}`,
        sessionReference: ref2,
        listingId: sessionListingId,
        buyerUid: 'demo-buyer-1',
        quantity: 1,
        status: 'active',
        expiresAt,
      });

      // Missing currency -> 400 fail-closed
      const evtMissingId = `evt-miss-${runId}`;
      createdWebhookEventIds.push(evtMissingId);
      const missingBody = JSON.stringify({
        id: evtMissingId,
        type: 'payment.succeeded',
        created_at: new Date().toISOString(),
        organization_id: 'org_urplug_test',
        data: {
          reference: ref1,
          amount: 203600,
        },
      });
      const resMissing = await fetch(`${baseUrl}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bachs-Signature-V2': signBachsWebhook(missingBody, testSecret),
        },
        body: missingBody,
      });
      assert.equal(resMissing.status, 400, 'Expected 400 when webhook omits currency');

      // Mismatched amount -> 400 fail-closed
      const evtMismatchId = `evt-mismatch-${runId}`;
      createdWebhookEventIds.push(evtMismatchId);
      const mismatchBody = JSON.stringify({
        id: evtMismatchId,
        type: 'payment.succeeded',
        created_at: new Date().toISOString(),
        organization_id: 'org_urplug_test',
        data: {
          reference: ref1,
          amount: 1000,
          currency: 'NGN',
        },
      });
      const resMismatch = await fetch(`${baseUrl}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bachs-Signature-V2': signBachsWebhook(mismatchBody, testSecret),
        },
        body: mismatchBody,
      });
      assert.equal(resMismatch.status, 400, 'Expected 400 when webhook amount mismatches session');

      // checkout_session.expired -> 200 & releases inventory reservation
      const evtExpireId = `evt-expire-${runId}`;
      createdWebhookEventIds.push(evtExpireId);
      const expireBody = JSON.stringify({
        id: evtExpireId,
        type: 'checkout_session.expired',
        created_at: new Date().toISOString(),
        organization_id: 'org_urplug_test',
        data: {
          reference: ref2,
        },
      });
      const resExpire = await fetch(`${baseUrl}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bachs-Signature-V2': signBachsWebhook(expireBody, testSecret),
        },
        body: expireBody,
      });
      assert.equal(resExpire.status, 200);
      const expireJson = await resExpire.json();
      assert.equal(expireJson.reservationsReleased, true);

      const [resRow] = await db
        .select()
        .from(inventoryReservations)
        .where(eq(inventoryReservations.sessionReference, ref2))
        .limit(1);
      assert.equal(resRow?.status, 'released', 'Inventory reservation should be released on expiry');
      const [sessRow] = await db
        .select()
        .from(paymentSessionsTable)
        .where(eq(paymentSessionsTable.reference, ref2))
        .limit(1);
      assert.equal(sessRow?.status, 'abandoned');
    } finally {
      if (prevSecret === undefined) delete process.env.BACHS_WEBHOOK_SECRET;
      else process.env.BACHS_WEBHOOK_SECRET = prevSecret;
    }
  });

  // ------------------------------------------------------------------
  // 2. Payout Advisory Lock & Bachs Payout Webhook Finalization
  // ------------------------------------------------------------------
  await t.test('2. Payout batch advisory lock blocks concurrent runs & payout webhooks finalize or revert cleanly', async () => {
    const prevSecret = process.env.BACHS_WEBHOOK_SECRET;
    const testSecret = `whsec_payout_${runId}`;
    process.env.BACHS_WEBHOOK_SECRET = testSecret;

    const lockClient = await pool.connect();
    try {
      const lockRes = await lockClient.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock(94827163) AS locked'
      );
      assert.equal(lockRes.rows[0]?.locked, true, 'Test expected to acquire payout advisory lock');

      const concurrentRes = await apiJson(baseUrl, '/api/admin/finance/payout-batches/run', {
        method: 'POST',
        token: admin.token,
        body: { dryRun: false, includeDemo: true },
      });
      assert.equal(concurrentRes.status, 409, 'Overlapping live payout batch must return 409');
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock(94827163)').catch(() => {});
      lockClient.release();
    }

    assert.equal(
      isPaymentHoldEligibleForDailyPayout({
        status: 'Payout Processing',
        isDisputed: false,
      }).eligible,
      false
    );

    try {
      const parentId = `pord-po-${runId}`;
      const orderId = `ord-po-${runId}`;
      const holdId = `hold-po-${runId}`;
      const batchId = `pbatch-po-${runId}`;
      const reserveId = `resv-po-${runId}`;
      const itemFailId = `vpitem-fail-${runId}`;
      const itemWinId = `vpitem-win-${runId}`;
      const payoutFailId = `po-fail-${runId}`;
      const payoutWinId = `po-win-${runId}`;

      createdParentOrderIds.push(parentId);
      createdOrderIds.push(orderId);
      createdHoldIds.push(holdId);
      createdBatchIds.push(batchId);
      createdReserveIds.push(reserveId);

      await insertParentOrderRow({
        id: parentId,
        parentOrderNumber: `UR-P-PO-${runId.slice(-6)}`,
        buyerUid: 'demo-buyer-1',
        totalAmount: 103500,
      });

      const nowIso = new Date().toISOString();
      await upsertOrderRecord({
        id: orderId,
        parentOrderId: parentId,
        orderNumber: `UR-PO-${runId.slice(-6)}`,
        transactionNumber: `TX-PO-${runId.slice(-6)}`,
        paymentStatus: 'Paid (Bachs Verified)',
        isDemoTransaction: false,
        buyerId: 'demo-buyer-1',
        buyerName: 'Audit Buyer',
        buyerEmail: 'audit.buyer@example.com',
        buyerPhone: '+2348000000001',
        listing: baseListing,
        vendorId: 'vendor-1',
        itemPrice: 100000,
        deliveryFee: 3000,
        buyerServiceCharge: 500,
        totalAmount: 103500,
        deliveryMethod: 'usedright_delivery',
        deliveryAddress: {
          fullName: 'Audit Buyer',
          phone: '+2348000000001',
          street: '10 Marina Road',
          city: 'Lagos',
          state: 'Lagos',
        },
        trackingNumber: `TRK-PO-${runId.slice(-6)}`,
        courierName: 'GIG Logistics',
        estimatedDelivery: '1-2 business days',
        fulfillmentStatus: 'Completed',
        payoutStatus: 'Processing',
        buyerConfirmedReceipt: true,
        events: [],
        createdAt: nowIso,
      });

      await upsertPaymentHoldRecord({
        id: holdId,
        orderId,
        orderNumber: `UR-PO-${runId.slice(-6)}`,
        transactionNumber: `TX-PO-${runId.slice(-6)}`,
        vendorId: 'vendor-1',
        vendorNumber: baseVendor.vendorNumber || 'U-0001',
        vendorName: baseVendor.name,
        buyerId: 'demo-buyer-1',
        buyerName: 'Audit Buyer',
        deviceTitle: baseListing.title || 'Test Device',
        deviceImage: baseListing.images?.[0] || 'https://example.com/device.jpg',
        grossAmount: 100000,
        platformFeeBuyer: 500,
        platformFeeVendor: 500,
        netVendorPayout: 99500,
        paymentReceivedAt: nowIso,
        inspectionHours: 24,
        status: 'Payout Processing',
        payoutBatchId: batchId,
        bachsPayoutId: payoutFailId,
        isDisputed: false,
        remainingSeconds: 0,
      });

      await db.insert(vendorReserves).values({
        id: reserveId,
        vendorId: 'vendor-1',
        reserveType: 'rolling',
        amountNaira: 10000,
        remainingNaira: 10000,
        reason: 'Audit reserve offset check',
        status: 'active',
        createdByUid: admin.user.uid,
      });

      await db.insert(payoutBatches).values({
        id: batchId,
        batchDate: '2026-12-16',
        status: 'processing',
        totalOrdersCount: 1,
        totalGrossNaira: 100000,
        totalPayoutNaira: 0,
        totalPayoutFeeNaira: 0,
        triggeredByUid: admin.user.uid,
        isDemo: false,
        environment: 'development',
      });

      await db.insert(vendorPayoutItems).values({
        id: itemFailId,
        batchId,
        vendorId: 'vendor-1',
        bachsPayoutId: payoutFailId,
        holdIds: [holdId],
        grossAmountNaira: 100000,
        commissionNaira: 500,
        processingShareNaira: 0,
        payoutFeeNaira: 0,
        reserveDeductedNaira: 10000,
        negativeOffsetNaira: 0,
        netPayoutNaira: 89500,
        status: 'payout_submitted',
        idempotencyKey: `idem-fail-${runId}`,
      });

      const evtFailId = `evt-pofail-${runId}`;
      createdWebhookEventIds.push(evtFailId);
      const failBody = JSON.stringify({
        id: evtFailId,
        type: 'payout.failed',
        created_at: new Date().toISOString(),
        organization_id: 'org_urplug_test',
        data: { id: payoutFailId, failure_reason: 'Destination bank timeout' },
      });
      const failRes = await fetch(`${baseUrl}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bachs-Signature-V2': signBachsWebhook(failBody, testSecret),
        },
        body: failBody,
      });
      assert.equal(failRes.status, 200);

      const [holdAfterFail] = await db
        .select()
        .from(paymentHoldsTable)
        .where(eq(paymentHoldsTable.id, holdId))
        .limit(1);
      assert.equal(holdAfterFail?.status, 'Payment Approved for Release');

      const [reserveAfterFail] = await db
        .select()
        .from(vendorReserves)
        .where(eq(vendorReserves.id, reserveId))
        .limit(1);
      assert.equal(reserveAfterFail?.remainingNaira, 10000, 'Reserve must NOT be depleted when payout fails');

      await db
        .update(paymentHoldsTable)
        .set({ status: 'Payout Processing', bachsPayoutId: payoutWinId })
        .where(eq(paymentHoldsTable.id, holdId));
      await db.insert(vendorPayoutItems).values({
        id: itemWinId,
        batchId,
        vendorId: 'vendor-1',
        bachsPayoutId: payoutWinId,
        holdIds: [holdId],
        grossAmountNaira: 100000,
        commissionNaira: 500,
        processingShareNaira: 0,
        payoutFeeNaira: 0,
        reserveDeductedNaira: 10000,
        negativeOffsetNaira: 0,
        netPayoutNaira: 89500,
        status: 'payout_submitted',
        idempotencyKey: `idem-win-${runId}`,
        reserveSnapshotJson: {
          capturedAt: new Date().toISOString(),
          reserveApplications: [
            {
              reserveId,
              reserveType: 'rolling',
              appliedNaira: 10000,
              newRemainingNaira: 0,
              nextStatus: 'offset',
            },
          ],
          reserveDeductedNaira: 10000,
          negativeOffsetNaira: 0,
        },
      });

      const evtWinId = `evt-powin-${runId}`;
      createdWebhookEventIds.push(evtWinId);
      const winBody = JSON.stringify({
        id: evtWinId,
        type: 'payout.completed',
        created_at: new Date().toISOString(),
        organization_id: 'org_urplug_test',
        data: { id: payoutWinId },
      });
      const winRes = await fetch(`${baseUrl}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bachs-Signature-V2': signBachsWebhook(winBody, testSecret),
        },
        body: winBody,
      });
      assert.equal(winRes.status, 200);

      const [holdAfterWin] = await db
        .select()
        .from(paymentHoldsTable)
        .where(eq(paymentHoldsTable.id, holdId))
        .limit(1);
      assert.equal(holdAfterWin?.status, 'Settled');

      const [reserveAfterWin] = await db
        .select()
        .from(vendorReserves)
        .where(eq(vendorReserves.id, reserveId))
        .limit(1);
      assert.equal(reserveAfterWin?.remainingNaira, 0);
      assert.equal(reserveAfterWin?.status, 'offset');

      const settleLedger = await db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.orderId, orderId));
      assert.ok(
        settleLedger.some((l) => l.category === 'vendor_settlement'),
        'Expected vendor_settlement ledger entry upon payout.completed'
      );
    } finally {
      if (prevSecret === undefined) delete process.env.BACHS_WEBHOOK_SECRET;
      else process.env.BACHS_WEBHOOK_SECRET = prevSecret;
    }
  });

  // ------------------------------------------------------------------
  // 3. Returns Enforcement & Maker-Checker Parity
  // ------------------------------------------------------------------
  await t.test('3. Maker-Checker approvals write ledger entries, negative_liability reserves & clear stale bank destinations', async () => {
    const checkerUid = `audit-checker-${runId}`;
    createdUids.push(checkerUid);
    const pwHash = await hashPasswordScrypt(`ChkPass!${runId}`);
    await db.insert(usersTable).values({
      uid: checkerUid,
      email: `checker.${runId}@urplug.test`,
      name: 'Audit Second Checker',
      phone: '+2348099990001',
      state: 'Lagos',
      role: 'admin',
      passwordHash: pwHash,
      emailVerified: true,
      isDemo: false,
    });
    await db.insert(staffProfiles).values({
      userUid: checkerUid,
      email: `checker.${runId}@urplug.test`,
      fullName: 'Audit Second Checker',
      rolePreset: 'super_admin',
      hierarchyRole: 'super_admin',
      departments: ['finance_payments', 'executive_super_admin'],
      permissions: {
        finance_payments: { view: true, manage: true, approve: true, viewSensitive: true },
        executive_super_admin: { view: true, manage: true, approve: true, viewSensitive: true },
      },
      status: 'active',
      isActive: true,
    } as any);
    const checkerSession = await createDbSession({
      uid: checkerUid,
      role: 'admin',
      sessionVersion: 1,
    });

    const vUid = `audit-vnd-mc-${runId}`;
    const vId = `vendor-mc-${runId}`;
    createdUids.push(vUid);
    createdVendorIds.push(vId);
    await db.insert(usersTable).values({
      uid: vUid,
      email: `vndmc.${runId}@urplug.test`,
      name: 'MC Vendor Owner',
      phone: '+2348099990002',
      state: 'Lagos',
      role: 'seller_approved',
      passwordHash: pwHash,
      emailVerified: true,
      isDemo: false,
    });
    await upsertVendorRecord({
      ...baseVendor,
      id: vId,
      vendorNumber: `U-MC-${runId.slice(-6)}`,
      ownerUid: vUid,
      name: `MC Test Store ${runId}`,
      bachsPayoutDestinationId: 'stale-dest-old-999',
      bachsPayoutsEnabled: true,
      bachsOnboardingStatus: 'enabled',
      isVerified: true,
    });

    const bankApprId = `mc-bank-${runId}`;
    createdApprovalIds.push(bankApprId);
    await db.insert(makerCheckerApprovals).values({
      id: bankApprId,
      actionType: 'vendor_bank_change',
      department: 'finance_payments',
      targetType: 'vendor',
      targetId: vId,
      makerUid: admin.user.uid,
      makerName: admin.user.name,
      makerRole: 'admin',
      status: 'pending',
      amountNaira: 0,
      afterState: {
        bankName: 'GTBank (Guaranty Trust Bank)',
        bankCode: '058',
        accountNumber: '0123456789',
        accountName: 'MC TEST STORE LTD',
      },
      reason: 'Vendor payout bank rotation test',
    });

    const bankDecideRes = await apiJson(baseUrl, `/api/admin/approvals/${bankApprId}/decide`, {
      method: 'POST',
      token: checkerSession.token,
      body: { decision: 'approved', decisionNote: 'Verified bank mandate' },
    });
    assert.equal(bankDecideRes.status, 200);

    const [updatedVendorRow] = await db
      .select()
      .from(vendorsTable)
      .where(eq(vendorsTable.id, vId))
      .limit(1);
    const fullAfterBank = await loadFullMarketplaceState();
    const mcVendorAfterBank = fullAfterBank.vendors.find((v) => v.id === vId);
    assert.notEqual(updatedVendorRow?.bachsPayoutDestinationId, 'stale-dest-old-999');
    assert.equal(mcVendorAfterBank?.payoutBankAccount?.bankCode, '058');

    const parentId = `pord-mc-${runId}`;
    const orderId = `ord-mc-${runId}`;
    const holdId = `hold-mc-${runId}`;
    const refundApprId = `mc-ref-${runId}`;
    createdParentOrderIds.push(parentId);
    createdOrderIds.push(orderId);
    createdHoldIds.push(holdId);
    createdApprovalIds.push(refundApprId);

    await insertParentOrderRow({
      id: parentId,
      parentOrderNumber: `UR-P-MC-${runId.slice(-6)}`,
      buyerUid: 'demo-buyer-1',
      totalAmount: 153500,
    });

    const nowIso = new Date().toISOString();
    await upsertOrderRecord({
      id: orderId,
      parentOrderId: parentId,
      orderNumber: `UR-MC-${runId.slice(-6)}`,
      transactionNumber: `TX-MC-${runId.slice(-6)}`,
      paymentStatus: 'Paid (Bachs Verified)',
      isDemoTransaction: false,
      buyerId: 'demo-buyer-1',
      buyerName: 'Audit Buyer',
      buyerEmail: 'audit.buyer@example.com',
      buyerPhone: '+2348000000001',
      listing: { ...baseListing, sellerId: vId },
      vendorId: vId,
      itemPrice: 150000,
      deliveryFee: 3000,
      buyerServiceCharge: 500,
      totalAmount: 153500,
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: {
        fullName: 'Audit Buyer',
        phone: '+2348000000001',
        street: '10 Marina Road',
        city: 'Lagos',
        state: 'Lagos',
      },
      trackingNumber: `TRK-MC-${runId.slice(-6)}`,
      courierName: 'GIG Logistics',
      estimatedDelivery: '1-2 business days',
      fulfillmentStatus: 'Completed',
      buyerConfirmedReceipt: true,
      events: [],
      createdAt: nowIso,
    });

    await upsertPaymentHoldRecord({
      id: holdId,
      orderId,
      orderNumber: `UR-MC-${runId.slice(-6)}`,
      transactionNumber: `TX-MC-${runId.slice(-6)}`,
      vendorId: vId,
      vendorNumber: `U-MC-${runId.slice(-6)}`,
      vendorName: `MC Test Store ${runId}`,
      buyerId: 'demo-buyer-1',
      buyerName: 'Audit Buyer',
      deviceTitle: baseListing.title || 'MC Device',
      deviceImage: baseListing.images?.[0] || 'https://example.com/device.jpg',
      grossAmount: 150000,
      platformFeeBuyer: 500,
      platformFeeVendor: 750,
      netVendorPayout: 149250,
      paymentReceivedAt: nowIso,
      inspectionHours: 24,
      status: 'Settled',
      isDisputed: false,
      remainingSeconds: 0,
    });

    await db.insert(makerCheckerApprovals).values({
      id: refundApprId,
      actionType: 'refund_issue',
      department: 'finance_payments',
      targetType: 'order',
      targetId: orderId,
      makerUid: admin.user.uid,
      makerName: admin.user.name,
      makerRole: 'admin',
      status: 'pending',
      amountNaira: 150000,
      afterState: { refundedAmount: 150000 },
      reason: 'Post-settlement return refund approval',
    });

    const refDecideRes = await apiJson(baseUrl, `/api/admin/approvals/${refundApprId}/decide`, {
      method: 'POST',
      token: checkerSession.token,
      body: { decision: 'approved', decisionNote: 'Confirmed post-settlement refund' },
    });
    assert.equal(refDecideRes.status, 200);

    const reservesForVendor = await db
      .select()
      .from(vendorReserves)
      .where(eq(vendorReserves.vendorId, vId));
    for (const r of reservesForVendor) createdReserveIds.push(r.id);
    assert.ok(
      reservesForVendor.some((r) => r.reserveType === 'negative_liability' && r.remainingNaira === 150000),
      'Expected negative_liability reserve entry after settled refund Maker-Checker approval'
    );

    const refundLedger = await db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.orderId, orderId));
    assert.ok(
      refundLedger.some((l) => l.category === 'refund'),
      'Expected refund ledger entry after Maker-Checker refund approval'
    );
  });

  // ------------------------------------------------------------------
  // 4. Custom Non-Demo Vendor Isolation, Storefront Persistence & Order Lifecycle APIs
  // ------------------------------------------------------------------
  await t.test('4. Custom non-demo vendor succeeds across dispatch, OTP, storefront persistence, promotions & buyer order endpoints', async () => {
    const pwHash = await hashPasswordScrypt(`CustVnd!${runId}`);
    const vendorOwnerUid = `cust-vnd-uid-${runId}`;
    const otherVendorUid = `other-vnd-uid-${runId}`;
    const buyerUid = `cust-buy-uid-${runId}`;
    const customVendorId = `vendor-cust-${runId}`;
    const otherVendorId = `vendor-other-${runId}`;
    const customListingId = `dev-cust-${runId}`;
    const parentId = `pord-cust-${runId}`;
    const orderId = `ord-cust-${runId}`;
    const holdId = `hold-cust-${runId}`;

    createdUids.push(vendorOwnerUid, otherVendorUid, buyerUid);
    createdVendorIds.push(customVendorId, otherVendorId);
    createdListingIds.push(customListingId);
    createdParentOrderIds.push(parentId);
    createdOrderIds.push(orderId);
    createdHoldIds.push(holdId);

    await db.insert(usersTable).values([
      {
        uid: vendorOwnerUid,
        email: `custom.vendor.${runId}@urplug.test`,
        name: 'Custom Vendor Owner',
        phone: '+2348088880001',
        state: 'Lagos',
        role: 'seller_approved',
        passwordHash: pwHash,
        emailVerified: true,
        isDemo: false,
      },
      {
        uid: otherVendorUid,
        email: `other.vendor.${runId}@urplug.test`,
        name: 'Other Vendor Owner',
        phone: '+2348088880002',
        state: 'Abuja',
        role: 'seller_approved',
        passwordHash: pwHash,
        emailVerified: true,
        isDemo: false,
      },
      {
        uid: buyerUid,
        email: `custom.buyer.${runId}@urplug.test`,
        name: 'Custom Buyer',
        phone: '+2348088880003',
        state: 'Lagos',
        role: 'buyer',
        passwordHash: pwHash,
        emailVerified: true,
        isDemo: false,
      },
    ]);

    const vSession = await createDbSession({ uid: vendorOwnerUid, role: 'seller_approved', sessionVersion: 1 });
    const otherSession = await createDbSession({ uid: otherVendorUid, role: 'seller_approved', sessionVersion: 1 });
    const bSession = await createDbSession({ uid: buyerUid, role: 'buyer', sessionVersion: 1 });

    await upsertVendorRecord({
      ...baseVendor,
      id: customVendorId,
      vendorNumber: `U-C1-${runId.slice(-6)}`,
      ownerUid: vendorOwnerUid,
      name: `Custom Vendor ${runId}`,
      state: 'Lagos',
      location: 'Ikeja Computer Village',
      isVerified: true,
    });
    await upsertVendorRecord({
      ...baseVendor,
      id: otherVendorId,
      vendorNumber: `U-C2-${runId.slice(-6)}`,
      ownerUid: otherVendorUid,
      name: `Other Vendor ${runId}`,
      state: 'Abuja',
      location: 'Wuse II',
      isVerified: true,
    });

    await upsertListingRecord({
      ...baseListing,
      id: customListingId,
      sellerId: customVendorId,
      sellerName: `Custom Vendor ${runId}`,
      title: `Custom Vendor Phone ${runId}`,
      price: 250000,
      stockQuantity: 3,
      totalStock: 3,
      status: 'Active',
      isSold: false,
      variations: undefined,
    });

    const patchStoreRes = await apiJson(baseUrl, '/api/vendor/storefront', {
      method: 'PATCH',
      token: vSession.token,
      body: {
        state: 'Rivers',
        location: '42 Aba Road, Port Harcourt',
        description: 'Verified Port Harcourt gadget store.',
        offersPickup: true,
        pickupLocation: '42 Aba Road, Port Harcourt Desk',
      },
    });
    assert.equal(patchStoreRes.status, 200);
    assert.equal(patchStoreRes.data.vendor?.state, 'Rivers');

    const reloadedState = await apiJson(baseUrl, '/api/state');
    const reloadedVendor = (reloadedState.data.vendors as any[]).find((v) => v.id === customVendorId);
    assert.equal(reloadedVendor?.state, 'Rivers');
    assert.equal(reloadedVendor?.location, '42 Aba Road, Port Harcourt');
    assert.equal(reloadedVendor?.offersPickup, true);

    const promoRes = await apiJson(baseUrl, '/api/vendor/promotions', {
      method: 'POST',
      token: vSession.token,
      body: {
        title: `Custom Vendor Promo ${runId}`,
        campaignType: 'discount_blitz',
        discountType: 'percentage',
        discountValue: 10,
      },
    });
    assert.equal(promoRes.status, 201);
    if (promoRes.data?.id) createdCampaignIds.push(promoRes.data.id);

    const bcastRes = await apiJson(baseUrl, '/api/admin/notifications/broadcast', {
      method: 'POST',
      token: admin.token,
      body: {
        title: `Seller Policy Digest ${runId}`,
        message: 'Important payout & storefront announcement for verified vendors.',
        audience: 'verified_vendors',
      },
    });
    assert.equal(bcastRes.status, 200);
    assert.ok(bcastRes.data.deliveredInApp >= 1);

    const vNotifsRes = await apiJson(baseUrl, '/api/notifications', { token: vSession.token });
    assert.equal(vNotifsRes.status, 200);
    assert.ok(
      (vNotifsRes.data.notifications as any[]).some((n) => n.title.includes(runId)),
      'Custom non-demo seller_approved vendor should receive vendor notifications'
    );

    await insertParentOrderRow({
      id: parentId,
      parentOrderNumber: `UR-P-CUST-${runId.slice(-6)}`,
      buyerUid,
      totalAmount: 253750,
    });

    const nowIso = new Date().toISOString();
    await upsertOrderRecord({
      id: orderId,
      parentOrderId: parentId,
      orderNumber: `UR-CUST-${runId.slice(-6)}`,
      transactionNumber: `TX-CUST-${runId.slice(-6)}`,
      paymentStatus: 'Paid (Bachs Verified)',
      isDemoTransaction: false,
      buyerId: buyerUid,
      orderOwnerId: buyerUid,
      buyerName: 'Custom Buyer',
      buyerEmail: `custom.buyer.${runId}@urplug.test`,
      buyerPhone: '+2348088880003',
      listing: { ...baseListing, id: customListingId, sellerId: customVendorId },
      vendorId: customVendorId,
      itemPrice: 250000,
      deliveryFee: 3000,
      buyerServiceCharge: 750,
      totalAmount: 253750,
      deliveryMethod: 'usedright_delivery',
      deliveryAddress: {
        fullName: 'Custom Buyer',
        phone: '+2348088880003',
        street: '15 Admiralty Way, Lekki',
        city: 'Lagos',
        state: 'Lagos',
      },
      trackingNumber: `TRK-CUST-${runId.slice(-6)}`,
      courierName: 'GIG Logistics',
      estimatedDelivery: '1-2 business days',
      fulfillmentStatus: 'Order placed',
      events: [],
      createdAt: nowIso,
    });

    await upsertPaymentHoldRecord({
      id: holdId,
      orderId,
      orderNumber: `UR-CUST-${runId.slice(-6)}`,
      transactionNumber: `TX-CUST-${runId.slice(-6)}`,
      vendorId: customVendorId,
      vendorNumber: `U-C1-${runId.slice(-6)}`,
      vendorName: `Custom Vendor ${runId}`,
      buyerId: buyerUid,
      buyerName: 'Custom Buyer',
      deviceTitle: `Custom Vendor Phone ${runId}`,
      deviceImage: baseListing.images?.[0] || 'https://example.com/device.jpg',
      grossAmount: 250000,
      platformFeeBuyer: 750,
      platformFeeVendor: 1250,
      netVendorPayout: 248750,
      paymentReceivedAt: nowIso,
      inspectionHours: 24,
      status: 'Payment Received',
      isDisputed: false,
      remainingSeconds: 86400,
    });

    const crossStatusRes = await apiJson(baseUrl, `/api/orders/${orderId}/status`, {
      method: 'POST',
      token: otherSession.token,
      body: { status: 'Vendor Accepted Order' },
    });
    assert.equal(crossStatusRes.status, 403, 'Other vendor must not update foreign order status');

    const acceptStatusRes = await apiJson(baseUrl, `/api/orders/${orderId}/status`, {
      method: 'POST',
      token: vSession.token,
      body: { status: 'Vendor Accepted Order' },
    });
    assert.equal(acceptStatusRes.status, 200);
    assert.equal(acceptStatusRes.data.order?.fulfillmentStatus, 'Vendor Accepted Order');

    const prepStatusRes = await apiJson(baseUrl, `/api/orders/${orderId}/status`, {
      method: 'POST',
      token: vSession.token,
      body: { status: 'Seller preparing device' },
    });
    assert.equal(prepStatusRes.status, 200);

    const dispatchRes = await apiJson(baseUrl, `/api/orders/${orderId}/dispatch`, {
      method: 'POST',
      token: vSession.token,
      body: {
        dispatcherOrCourierName: 'GIG Logistics Rider',
        dispatcherPhone: '+2348035550101',
        dispatchReference: `GIG-${runId.slice(-5)}`,
        expectedDeliveryWindow: 'Same-day',
      },
    });
    assert.equal(dispatchRes.status, 200, `Dispatch failed for custom vendor: ${JSON.stringify(dispatchRes.data)}`);

    const buyerOrdersRes = await apiJson(baseUrl, '/api/state', { token: bSession.token });
    const buyerOrder = (buyerOrdersRes.data.orders as any[]).find((o) => o.id === orderId);
    assert.ok(buyerOrder?.deliveryVerificationCode, 'Buyer must receive delivery OTP code');

    const probRes = await apiJson(baseUrl, `/api/orders/${orderId}/delivery-problem`, {
      method: 'POST',
      token: bSession.token,
      body: {
        type: 'reschedule_requested',
        details: 'Please deliver after 4pm when I am at home.',
        requestedNewDate: 'Tomorrow 4:00 PM',
      },
    });
    assert.equal(probRes.status, 200);
    assert.equal(probRes.data.order?.deliveryProblemReport?.type, 'reschedule_requested');

    const verifyCodeRes = await apiJson(baseUrl, `/api/orders/${orderId}/verify-delivery-code`, {
      method: 'POST',
      token: vSession.token,
      body: { code: buyerOrder.deliveryVerificationCode },
    });
    assert.equal(verifyCodeRes.status, 200);
    assert.equal(verifyCodeRes.data.verified, true);

    const acceptEarlyRes = await apiJson(baseUrl, `/api/orders/${orderId}/accept-early`, {
      method: 'POST',
      token: bSession.token,
    });
    assert.equal(acceptEarlyRes.status, 200);
    assert.equal(acceptEarlyRes.data.order?.fulfillmentStatus, 'Completed');

    const [clearedHold] = await db
      .select()
      .from(paymentHoldsTable)
      .where(eq(paymentHoldsTable.id, holdId))
      .limit(1);
    assert.equal(clearedHold?.status, 'Payment Approved for Release');
  });
});
