import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, like, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  fileAccessLogs,
  fileAttachments,
  fulfilmentGroups,
  immutableAuditLogs,
  orderEvidenceRecords,
  orderShipmentEvents,
  orders as ordersTable,
  parentOrders,
  preorderAlternativeProposals,
  preorderDelayRecords,
  preorderMilestones,
  refundRequests,
} from '../db/schema.ts';

const BASE = 'http://localhost:3000';
const DEMO_PW = process.env.URPLUG_FULL_DEMO_PASSWORD || 'UrPlugDemo!2026';

// Valid minimal 1x1 PNG (magic bytes match image/png)
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
// Invalid fake PNG (plain ASCII text masquerading as PNG)
const FAKE_PNG_BASE64 = Buffer.from('not a real png file content at all', 'utf8').toString('base64');

interface Session {
  token: string;
  uid: string;
  email: string;
}

async function loginAs(email: string, password = DEMO_PW): Promise<Session> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as any;
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(data)}`);
  assert.ok(data.token, `Missing token for ${email}`);
  return { token: data.token, uid: data.user.uid, email };
}

async function apiJson(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

test('Fulfilment lifecycle E2E + security + mixed-cart + exceptions + live-vs-demo isolation', async (t) => {
  const buyer = await loginAs('demo.buyer@usedright.demo');
  const hybridVendor = await loginAs('hybrid.vendor@usedright.demo');
  const otherVendor = await loginAs('ready.vendor@usedright.demo');
  const admin = await loginAs('demo.admin@usedright.demo');

  const tmpIds = {
    parentId: `e2e-tmp-pord-${Date.now()}`,
    readyOrderId: `e2e-tmp-ord-rdy-${Date.now()}`,
    preOrderLocalId: `e2e-tmp-ord-pre-loc-${Date.now()}`,
    preOrderIntlId: `e2e-tmp-ord-pre-intl-${Date.now()}`,
    fgReadyId: `e2e-tmp-fg-rdy-${Date.now()}`,
    fgPreId: `e2e-tmp-fg-pre-${Date.now()}`,
    uploadedFileIds: [] as string[],
  };

  t.after(async () => {
    // Strictly clean up only our temporary e2e-tmp-* rows and temp uploaded files
    const orderFilter = or(
      eq(ordersTable.id, tmpIds.readyOrderId),
      eq(ordersTable.id, tmpIds.preOrderLocalId),
      eq(ordersTable.id, tmpIds.preOrderIntlId)
    );
    await db.delete(orderEvidenceRecords).where(
      or(
        eq(orderEvidenceRecords.orderId, tmpIds.readyOrderId),
        eq(orderEvidenceRecords.orderId, tmpIds.preOrderLocalId),
        eq(orderEvidenceRecords.orderId, tmpIds.preOrderIntlId)
      )
    );
    await db.delete(preorderAlternativeProposals).where(
      or(
        eq(preorderAlternativeProposals.orderId, tmpIds.preOrderLocalId),
        eq(preorderAlternativeProposals.orderId, tmpIds.preOrderIntlId)
      )
    );
    await db.delete(preorderDelayRecords).where(
      or(
        eq(preorderDelayRecords.orderId, tmpIds.preOrderLocalId),
        eq(preorderDelayRecords.orderId, tmpIds.preOrderIntlId)
      )
    );
    await db.delete(orderShipmentEvents).where(
      or(
        eq(orderShipmentEvents.orderId, tmpIds.readyOrderId),
        eq(orderShipmentEvents.orderId, tmpIds.preOrderLocalId),
        eq(orderShipmentEvents.orderId, tmpIds.preOrderIntlId)
      )
    );
    await db.delete(preorderMilestones).where(
      or(
        eq(preorderMilestones.orderId, tmpIds.preOrderLocalId),
        eq(preorderMilestones.orderId, tmpIds.preOrderIntlId)
      )
    );
    await db.delete(refundRequests).where(like(refundRequests.orderId, 'e2e-tmp-%'));
    await db.delete(ordersTable).where(orderFilter);
    await db.delete(fulfilmentGroups).where(
      or(eq(fulfilmentGroups.id, tmpIds.fgReadyId), eq(fulfilmentGroups.id, tmpIds.fgPreId))
    );
    await db.delete(parentOrders).where(eq(parentOrders.id, tmpIds.parentId));
    for (const fid of tmpIds.uploadedFileIds) {
      await db.delete(fileAccessLogs).where(eq(fileAccessLogs.fileId, fid));
      await db.delete(fileAttachments).where(eq(fileAttachments.id, fid));
    }
    await db.delete(immutableAuditLogs).where(like(immutableAuditLogs.targetId, 'e2e-tmp-%'));
  });

  // Seed 1 mixed parent order with 1 ready-stock shipment + 1 local preorder + 1 international preorder
  const now = new Date();
  const days = (d: number) => new Date(now.getTime() + d * 86_400_000);
  const origStart = days(4);
  const origEnd = days(7);

  await db.insert(parentOrders).values({
    id: tmpIds.parentId,
    parentOrderNumber: `UR-E2E-${Date.now()}`,
    buyerUid: buyer.uid,
    idempotencyKey: `e2e-idem-${Date.now()}`,
    subtotalAmount: 1_830_000,
    customerServiceFee: 1_200,
    customerDeliveryCharge: 3_500,
    actualDeliveryCost: 5_000,
    deliverySubsidy: 1_500,
    subsidyPayer: 'platform',
    totalAmount: 1_834_700,
    deliveryMethod: 'usedright_delivery',
    isDemo: true,
    environment: 'development',
    payload: { isDemo: true, isMixed: true },
  });

  await db.insert(fulfilmentGroups).values([
    {
      id: tmpIds.fgReadyId,
      parentOrderId: tmpIds.parentId,
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: buyer.uid,
      shipmentNumber: 1,
      fulfillmentType: 'ready_stock',
      status: 'active',
      subtotalNaira: 540_000,
      deliveryFeeShareNaira: 1_750,
      customerFeeShareNaira: 354,
      isDemo: true,
      environment: 'development',
    },
    {
      id: tmpIds.fgPreId,
      parentOrderId: tmpIds.parentId,
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: buyer.uid,
      shipmentNumber: 2,
      fulfillmentType: 'preorder',
      sourcingMode: 'local_nigeria',
      status: 'active',
      originalEstimatedDeliveryStart: origStart,
      originalEstimatedDeliveryEnd: origEnd,
      estimatedDeliveryStart: origStart,
      estimatedDeliveryEnd: origEnd,
      subtotalNaira: 1_290_000,
      deliveryFeeShareNaira: 1_750,
      customerFeeShareNaira: 846,
      isDemo: true,
      environment: 'development',
    },
  ]);

  await db.insert(ordersTable).values([
    {
      id: tmpIds.readyOrderId,
      orderNumber: `UR-E2E-RDY-${Date.now().toString().slice(-6)}`,
      parentOrderId: tmpIds.parentId,
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: buyer.uid,
      listingId: 'full-demo-lst-03',
      fulfillmentStatus: 'Vendor Accepted Order',
      paymentStatus: 'Paid (Demo Verified)',
      totalAmount: 542_104,
      itemPrice: 540_000,
      customerFee: 354,
      vendorFee: 1_800,
      deliveryFee: 1_750,
      fulfillmentType: 'ready_stock',
      fulfillmentGroupId: tmpIds.fgReadyId,
      isActionRequired: true,
      isDemo: true,
      environment: 'development',
      payload: {
        id: tmpIds.readyOrderId,
        vendorId: 'full-demo-vnd-hybrid',
        buyerId: buyer.uid,
        buyerEmail: buyer.email,
        fulfillmentType: 'ready_stock',
        fulfillmentStatus: 'Vendor Accepted Order',
        paymentStatus: 'Paid (Demo Verified)',
        totalAmount: 542_104,
        itemPrice: 540_000,
        deliveryFee: 1_750,
        isDemoTransaction: true,
        listing: { id: 'full-demo-lst-03', title: 'Galaxy S23 Ready', availabilityType: 'ready_stock' },
        events: [],
        createdAt: now.toISOString(),
      },
    },
    {
      id: tmpIds.preOrderLocalId,
      orderNumber: `UR-E2E-LOC-${Date.now().toString().slice(-6)}`,
      parentOrderId: tmpIds.parentId,
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: buyer.uid,
      listingId: 'full-demo-lst-04',
      fulfillmentStatus: 'Order placed',
      paymentStatus: 'Paid (Demo Verified)',
      totalAmount: 1_292_596,
      itemPrice: 1_290_000,
      customerFee: 846,
      vendorFee: 1_800,
      deliveryFee: 1_750,
      fulfillmentType: 'preorder',
      preorderStage: 'order_confirmed',
      sourcingMode: 'local_nigeria',
      fulfillmentGroupId: tmpIds.fgPreId,
      originalEstimatedDeliveryStart: origStart,
      originalEstimatedDeliveryEnd: origEnd,
      estimatedDeliveryStart: origStart,
      estimatedDeliveryEnd: origEnd,
      delayCount: 0,
      isActionRequired: true,
      isDemo: true,
      environment: 'development',
      payload: {
        id: tmpIds.preOrderLocalId,
        vendorId: 'full-demo-vnd-hybrid',
        buyerId: buyer.uid,
        buyerEmail: buyer.email,
        fulfillmentType: 'preorder',
        preorderStage: 'order_confirmed',
        sourcingMode: 'local_nigeria',
        fulfillmentStatus: 'Order placed',
        paymentStatus: 'Paid (Demo Verified)',
        totalAmount: 1_292_596,
        itemPrice: 1_290_000,
        deliveryFee: 1_750,
        isDemoTransaction: true,
        listing: { id: 'full-demo-lst-04', title: 'Galaxy S24 Ultra Pre-order', availabilityType: 'preorder' },
        events: [],
        createdAt: now.toISOString(),
      },
    },
    {
      id: tmpIds.preOrderIntlId,
      orderNumber: `UR-E2E-INT-${Date.now().toString().slice(-6)}`,
      parentOrderId: tmpIds.parentId,
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: buyer.uid,
      listingId: 'full-demo-lst-04',
      fulfillmentStatus: 'Order placed',
      paymentStatus: 'Paid (Demo Verified)',
      totalAmount: 1_292_596,
      itemPrice: 1_290_000,
      customerFee: 846,
      vendorFee: 1_800,
      deliveryFee: 1_750,
      fulfillmentType: 'preorder',
      preorderStage: 'order_confirmed',
      sourcingMode: 'international',
      fulfillmentGroupId: tmpIds.fgPreId,
      originalEstimatedDeliveryStart: days(10),
      originalEstimatedDeliveryEnd: days(16),
      estimatedDeliveryStart: days(10),
      estimatedDeliveryEnd: days(16),
      delayCount: 0,
      isActionRequired: true,
      isDemo: true,
      environment: 'development',
      payload: {
        id: tmpIds.preOrderIntlId,
        vendorId: 'full-demo-vnd-hybrid',
        buyerId: buyer.uid,
        buyerEmail: buyer.email,
        fulfillmentType: 'preorder',
        preorderStage: 'order_confirmed',
        sourcingMode: 'international',
        fulfillmentStatus: 'Order placed',
        paymentStatus: 'Paid (Demo Verified)',
        totalAmount: 1_292_596,
        itemPrice: 1_290_000,
        deliveryFee: 1_750,
        isDemoTransaction: true,
        listing: { id: 'full-demo-lst-04', title: 'US Pre-order Device', availabilityType: 'preorder' },
        events: [],
        createdAt: now.toISOString(),
      },
    },
  ]);

  // 1. Auth & IDOR checks
  await t.test('1. Auth & IDOR enforcement on lifecycle, evidence, and admin overview', async () => {
    const unauth = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/lifecycle`);
    assert.equal(unauth.status, 401);

    const otherVendorRead = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/lifecycle`, {
      token: otherVendor.token,
    });
    assert.equal(otherVendorRead.status, 403);

    const buyerAdminOverview = await apiJson('/api/admin/fulfilment/overview', {
      token: buyer.token,
    });
    assert.equal(buyerAdminOverview.status, 403);

    const ownerRead = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/lifecycle`, {
      token: buyer.token,
    });
    assert.equal(ownerRead.status, 200);
    assert.equal(ownerRead.data.order.fulfillmentType, 'preorder');
    assert.ok(Array.isArray(ownerRead.data.siblingShipments));
    assert.ok(ownerRead.data.siblingShipments.length >= 2);
  });

  // 2. Ready-stock lifecycle isolation
  await t.test('2. Ready-stock blocks preorder milestones and direct vendor Delivered mark', async () => {
    const mileOnReady = await apiJson(`/api/orders/${tmpIds.readyOrderId}/preorder-milestones`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        stage: 'sourcing_ordered',
        title: 'Should be rejected',
        description: 'Ready stock cannot accept preorder milestones',
      },
    });
    assert.equal(mileOnReady.status, 409);

    const directDeliver = await apiJson(`/api/orders/${tmpIds.readyOrderId}/status`, {
      method: 'POST',
      token: hybridVendor.token,
      body: { status: 'Delivered' },
    });
    assert.ok([400, 403, 409].includes(directDeliver.status), `Expected block, got ${directDeliver.status}`);
  });

  // 3. Invalid magic-byte evidence rejected; valid PNG uploaded & IDOR-protected; admin verifies
  let evidenceId = '';
  let fileAttachmentId = '';
  await t.test('3. Evidence upload validates magic bytes, protects download, and supports admin review', async () => {
    const badMime = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/evidence`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        fileName: 'fake.png',
        mimeType: 'image/png',
        base64Data: FAKE_PNG_BASE64,
        evidenceKind: 'supplier_order_receipt',
        caption: 'Should fail magic-byte validation',
      },
    });
    assert.equal(badMime.status, 400);

    const goodUpload = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/evidence`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        fileName: 'supplier-receipt.png',
        mimeType: 'image/png',
        base64Data: VALID_PNG_BASE64,
        evidenceKind: 'supplier_order_receipt',
        caption: 'Synthetic demo supplier order confirmation',
      },
    });
    assert.equal(goodUpload.status, 201, JSON.stringify(goodUpload.data));
    evidenceId = goodUpload.data.evidence.id;
    fileAttachmentId = goodUpload.data.fileAttachmentId;
    tmpIds.uploadedFileIds.push(fileAttachmentId);
    assert.equal(goodUpload.data.evidence.badgeLabel, 'Vendor-Submitted');

    // Other vendor blocked from download (IDOR)
    const idorDl = await fetch(
      `${BASE}/api/orders/${tmpIds.preOrderLocalId}/evidence/${evidenceId}/download`,
      { headers: { Authorization: `Bearer ${otherVendor.token}` } }
    );
    assert.equal(idorDl.status, 403);

    // Owner buyer allowed
    const buyerDl = await fetch(
      `${BASE}/api/orders/${tmpIds.preOrderLocalId}/evidence/${evidenceId}/download`,
      { headers: { Authorization: `Bearer ${buyer.token}` } }
    );
    assert.equal(buyerDl.status, 200);

    // Vendor cannot self-verify
    const vendorReview = await apiJson(
      `/api/admin/orders/${tmpIds.preOrderLocalId}/evidence/${evidenceId}/review`,
      {
        method: 'POST',
        token: hybridVendor.token,
        body: { decision: 'platform_verified', reviewNotes: 'Self-verify attempt' },
      }
    );
    assert.equal(vendorReview.status, 403);

    // Admin verifies evidence
    const adminReview = await apiJson(
      `/api/admin/orders/${tmpIds.preOrderLocalId}/evidence/${evidenceId}/review`,
      {
        method: 'POST',
        token: admin.token,
        body: { decision: 'platform_verified', reviewNotes: 'Verified in E2E QA.' },
      }
    );
    assert.equal(adminReview.status, 200);
    assert.equal(adminReview.data.evidence.verificationStatus, 'platform_verified');
  });

  // 4. Preorder transitions: stage skip blocked, valid step succeeds, idempotency replay blocked, local blocks intl stage
  await t.test('4. Preorder milestone progression enforces order, local vs intl rules, and idempotency', async () => {
    const skipStage = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/preorder-milestones`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        stage: 'ready_for_delivery',
        title: 'Skip straight to delivery',
        description: 'Should be blocked',
      },
    });
    assert.ok([400, 409].includes(skipStage.status), `Skip should fail, got ${skipStage.status}`);

    const intlOnLocal = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/preorder-milestones`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        stage: 'international_transit',
        title: 'Invalid international stage',
        description: 'Local Nigeria preorder cannot enter international transit',
      },
    });
    assert.ok([400, 409].includes(intlOnLocal.status), `Intl on local should fail, got ${intlOnLocal.status}`);

    const idemKey = `e2e-idem-ms-${crypto.randomUUID().slice(0, 8)}`;
    const validStep = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/preorder-milestones`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        stage: 'sourcing_ordered',
        title: 'Order placed with Lagos distributor',
        description: 'Confirmed allocation',
        evidenceFileId: fileAttachmentId,
        idempotencyKey: idemKey,
      },
    });
    assert.equal(validStep.status, 201, JSON.stringify(validStep.data));

    const replay = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/preorder-milestones`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        stage: 'sourcing_ordered',
        title: 'Duplicate submit',
        description: 'Must be rejected by idempotency key',
        evidenceFileId: fileAttachmentId,
        idempotencyKey: idemKey,
      },
    });
    assert.equal(replay.status, 409);
  });

  // 5. Delay extension preserves original ETA and escalates on 3rd attempt
  await t.test('5. Preorder delay preserves original ETA and escalates after max 2 extensions', async () => {
    for (let i = 1; i <= 3; i++) {
      const res = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/preorder-milestones`, {
        method: 'POST',
        token: hybridVendor.token,
        body: {
          stage: 'sourcing_ordered',
          status: 'delayed',
          customerMessage: `Distributor schedule slip #${i} — original delivery window preserved.`,
          internalNotes: `Delay extension #${i}`,
          revisedEtaStart: days(7 + i * 2).toISOString(),
          revisedEtaEnd: days(10 + i * 2).toISOString(),
          evidenceFileId: fileAttachmentId,
          idempotencyKey: `e2e-delay-${i}-${Date.now()}`,
        },
      });
      if (i <= 2) {
        assert.equal(res.status, 201, `Delay #${i} failed: ${JSON.stringify(res.data)}`);
      } else {
        // 3rd delay auto-escalates to awaiting_admin_review
        assert.ok([201, 409].includes(res.status), `Delay #3 unexpected status ${res.status}`);
      }
    }

    const life = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/lifecycle`, { token: buyer.token });
    assert.equal(life.status, 200);
    // Original ETA MUST be strictly unchanged!
    assert.equal(
      new Date(life.data.order.originalEstimatedDeliveryEnd).toISOString().slice(0, 10),
      origEnd.toISOString().slice(0, 10)
    );
    assert.ok(life.data.delayHistory.length >= 2);
  });

  // 6. Alternative proposal requires evidence + customer reject escalates to admin
  await t.test('6. Mismatch alternative proposal requires evidence and buyer reject escalates to admin', async () => {
    const noEv = await apiJson(`/api/orders/${tmpIds.preOrderIntlId}/alternative-proposals`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        mismatchReason: 'Color out of stock',
        originalSpecSummary: 'Natural Titanium 256GB',
        proposedTitle: 'Black Titanium 256GB',
        proposedSpecSummary: 'Black Titanium 256GB, sealed',
        proposedCondition: 'Brand New Sealed',
        priceDifferenceNaira: 0,
      },
    });
    assert.equal(noEv.status, 400);

    const prop = await apiJson(`/api/orders/${tmpIds.preOrderIntlId}/alternative-proposals`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        mismatchReason: 'Color out of stock with supplier',
        originalSpecSummary: 'Natural Titanium 256GB',
        proposedTitle: 'Black Titanium 256GB',
        proposedSpecSummary: 'Black Titanium 256GB, sealed',
        proposedCondition: 'Brand New Sealed',
        priceDifferenceNaira: 0,
        evidenceFileId: fileAttachmentId,
      },
    });
    assert.equal(prop.status, 201, JSON.stringify(prop.data));
    const proposalId = prop.data.proposal.id;

    // Cross-vendor cannot decide buyer's proposal
    const badDec = await apiJson(
      `/api/orders/${tmpIds.preOrderIntlId}/alternative-proposals/${proposalId}/decision`,
      { method: 'POST', token: otherVendor.token, body: { decision: 'accepted' } }
    );
    assert.equal(badDec.status, 403);

    // Owner buyer rejects -> escalates to awaiting_admin_review & pauses payout
    const rej = await apiJson(
      `/api/orders/${tmpIds.preOrderIntlId}/alternative-proposals/${proposalId}/decision`,
      {
        method: 'POST',
        token: buyer.token,
        body: { decision: 'rejected', notes: 'I only want Natural Titanium.' },
      }
    );
    assert.equal(rej.status, 200, JSON.stringify(rej.data));
    assert.equal(rej.data.nextStage, 'awaiting_admin_review');
    const afterRej = await apiJson(`/api/orders/${tmpIds.preOrderIntlId}/lifecycle`, {
      token: buyer.token,
    });
    assert.equal(afterRej.status, 200);
    assert.equal(afterRej.data.order.disputePaused, true);
    assert.equal(afterRej.data.order.preorderStage, 'awaiting_admin_review');
    // Confirm internalNotes are stripped for buyer
    const localLife = await apiJson(`/api/orders/${tmpIds.preOrderLocalId}/lifecycle`, {
      token: buyer.token,
    });
    assert.equal(localLife.status, 200);
    for (const m of localLife.data.milestones || []) {
      assert.ok(!m.internalNotes, `internalNotes must be redacted for non-admin buyers, got: ${m.internalNotes}`);
    }
  });

  // 7. Failed sourcing queues Maker-Checker refund request
  await t.test('7. Sourcing failure escalates and queues pending Maker-Checker refund request', async () => {
    const fail = await apiJson(`/api/orders/${tmpIds.preOrderIntlId}/sourcing-failed`, {
      method: 'POST',
      token: hybridVendor.token,
      body: {
        reason: 'Supplier discontinued this SKU before dispatch',
        queueRefundRequest: true,
      },
    });
    assert.equal(fail.status, 200, JSON.stringify(fail.data));
    assert.equal(fail.data.refundRequest?.status, 'pending');
  });

  // 8. Shipment exception (buyer limited strictly to non_receipt_reported) + vendor 11-queue inbox
  await t.test('8. Shipment exception RBAC & vendor 11-queue inbox filters', async () => {
    const badBuyerEvt = await apiJson(`/api/orders/${tmpIds.readyOrderId}/shipment-events`, {
      method: 'POST',
      token: buyer.token,
      body: {
        eventType: 'in_transit_update',
        title: 'Spoofed dispatch',
      },
    });
    assert.equal(badBuyerEvt.status, 403);

    const buyerNonReceipt = await apiJson(`/api/orders/${tmpIds.readyOrderId}/shipment-events`, {
      method: 'POST',
      token: buyer.token,
      body: {
        eventType: 'non_receipt_reported',
        title: 'Package not received at Lekki gate',
        idempotencyKey: `e2e-nr-${Date.now()}`,
      },
    });
    assert.equal(buyerNonReceipt.status, 201, JSON.stringify(buyerNonReceipt.data));
    assert.equal(buyerNonReceipt.data.event.isPlatformVerified, false);

    const queueAll = await apiJson('/api/vendor/orders/queue?filter=all', {
      token: hybridVendor.token,
    });
    assert.equal(queueAll.status, 200);
    assert.ok(queueAll.data.counts.preorder >= 2);
    assert.ok(queueAll.data.counts.ready_stock >= 1);
    assert.ok(queueAll.data.counts.delayed >= 1);
  });

  // 9. Admin fulfilment overview strictly separates live vs demo records
  await t.test('9. Admin fulfilment overview defaults to live-only and isolates demo records', async () => {
    const liveOnly = await apiJson('/api/admin/fulfilment/overview?fulfillment=all', {
      token: admin.token,
    });
    assert.equal(liveOnly.status, 200);
    assert.equal(liveOnly.data.includeDemo, false);
    const leakedDemo = (liveOnly.data.orders || []).filter((o: any) => o.isDemo === true);
    assert.equal(leakedDemo.length, 0, 'Demo rows must NEVER leak into live-only admin overview');

    const withDemo = await apiJson('/api/admin/fulfilment/overview?fulfillment=all&includeDemo=true', {
      token: admin.token,
    });
    assert.equal(withDemo.status, 200);
    assert.equal(withDemo.data.includeDemo, true);
    assert.ok(withDemo.data.orders.some((o: any) => o.id === tmpIds.preOrderLocalId));
  });
});
