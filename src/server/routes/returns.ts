import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { returnCaseEvents, returnCases } from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import { MAX_CHECKOUT_DELIVERY_FEE, calculateRefundFeeAdjustment } from '../../utils/marketplace.ts';
import { isDemoAccountEmail, isDemoModeAllowed } from '../environment.ts';
import { hasStaffPermission, isSuperAdminOrOwner, requiresMakerChecker } from '../governance.ts';
import { reverseOrderCampaignEffects } from '../campaignEngine.ts';
import { recordNegativeLiabilityForRefund } from '../payoutEngine.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  appendImmutableAuditLog,
  createMakerCheckerApproval,
  getMakerCheckerThresholds,
  loadFullMarketplaceState,
  resolveVendorOwnerUidFromState,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
} from '../repository.ts';
import { formatNairaServer, insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { recordSettlementOrRefundLedgerEntry } from './paymentsFinance.ts';

export const returnsRouter = Router();

const RETURN_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const ACTIVE_RETURN_STATUSES = ['requested', 'vendor_responded', 'approved', 'escalated'] as const;

const MAX_RETURN_DELIVERY_COST_NAIRA = MAX_CHECKOUT_DELIVERY_FEE * 2;
const TERMINAL_OR_ESCALATED_VENDOR_LOCK_STATUSES = new Set([
  'refunded',
  'closed',
  'escalated',
]);

function isReturnCaseOwner(
  buyerId: string,
  userUid: string,
  userEmail: string,
  isDemoUser?: boolean
): boolean {
  if (buyerId === userUid) return true;
  if (
    isDemoModeAllowed() &&
    isDemoUser &&
    isDemoAccountEmail(userEmail) &&
    userEmail === 'customer@usedright.demo' &&
    buyerId === 'buyer-user-1'
  ) {
    return true;
  }
  return false;
}

returnsRouter.get('/returns', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const auth = req.auth!;
    const isStaff =
      isSuperAdminOrOwner(auth.staffProfile) ||
      hasStaffPermission(auth.staffProfile, 'support_disputes', 'view') ||
      hasStaffPermission(auth.staffProfile, 'orders_operations', 'view');
    const vendorScope = resolveVendorOwnerIdForUser(auth.user, auth.staffProfile, state.vendors);

    const [cases, events] = await Promise.all([
      db.select().from(returnCases).orderBy(desc(returnCases.createdAt)),
      db.select().from(returnCaseEvents).orderBy(returnCaseEvents.createdAt),
    ]);

    const visible = cases.filter((c) => {
      if (isStaff) return true;
      if (vendorScope && c.vendorId === vendorScope) return true;
      return isReturnCaseOwner(c.buyerUid, auth.user.uid, auth.user.email, auth.user.isDemo);
    });

    const eventsByCase = new Map<string, typeof events>();
    for (const ev of events) {
      const arr = eventsByCase.get(ev.returnCaseId) || [];
      arr.push(ev);
      eventsByCase.set(ev.returnCaseId, arr);
    }

    res.json({
      ok: true,
      returnCases: visible.map((c) => ({
        ...c,
        deliveredAtSnapshot: c.deliveredAtSnapshot ? c.deliveredAtSnapshot.toISOString() : null,
        returnDeadlineAt: c.returnDeadlineAt.toISOString(),
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        events: (eventsByCase.get(c.id) || []).map((e) => ({
          ...e,
          createdAt: e.createdAt.toISOString(),
        })),
      })),
    });
  } catch (err) {
    console.error('List return cases error:', err);
    res.status(500).json({ error: 'Unable to load return cases.' });
  }
});

returnsRouter.post('/returns', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      orderId: z.string().min(1).max(120),
      reason: z.enum([
        'defective_or_damaged',
        'wrong_item',
        'spec_mismatch',
        'wrong_size_or_dimensions',
        'wrong_model_or_configuration',
        'inaccurate_condition',
        'undisclosed_fault',
        'missing_items',
        'preorder_delay_or_unfulfilled',
        'goodwill_change_of_mind',
      ]),
      description: z.string().trim().min(10).max(2000),
      evidenceFileIds: z.array(z.string().min(1).max(200)).max(10).optional().default([]),
      returnDeliveryCostNaira: z
        .number()
        .int()
        .min(0)
        .max(MAX_RETURN_DELIVERY_COST_NAIRA)
        .optional()
        .default(3000),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid return request payload.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const order = state.orders.find((o) => o.id === parsed.data.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (
      !isReturnCaseOwner(
        order.buyerId,
        req.auth!.user.uid,
        req.auth!.user.email,
        req.auth!.user.isDemo
      )
    ) {
      res.status(403).json({ error: 'Forbidden: You may only request a return for your own order.' });
      return;
    }

    if (order.paymentStatus === 'Refunded' || order.fulfillmentStatus === 'Refunded') {
      res.status(409).json({ error: 'This order has already been refunded.' });
      return;
    }

    const existingActiveReturn = await db
      .select({ id: returnCases.id, status: returnCases.status })
      .from(returnCases)
      .where(
        and(
          eq(returnCases.orderId, order.id),
          inArray(returnCases.status, [...ACTIVE_RETURN_STATUSES])
        )
      )
      .limit(1);
    if (existingActiveReturn[0]) {
      res.status(409).json({
        error: `An active return request already exists for this order (status: ${existingActiveReturn[0].status}).`,
      });
      return;
    }

    if (!order.deliveredAt) {
      res.status(400).json({
        error:
          'Mandatory 30-day return window starts at verified delivery. Confirm delivery first or report a non-delivery issue.',
      });
      return;
    }

    const deliveredMs = new Date(order.deliveredAt).getTime();
    const deadlineMs = deliveredMs + RETURN_WINDOW_MS;
    if (Date.now() > deadlineMs) {
      res.status(400).json({
        error:
          'The 30-day voluntary return window from verified delivery has elapsed. Statutory consumer rights still apply via Support.',
      });
      return;
    }

    const vendorId = order.vendorId || order.listing.sellerId;
    const isVoluntaryGoodwill = parsed.data.reason === 'goodwill_change_of_mind';
    const deliveryCost = Math.min(
      MAX_RETURN_DELIVERY_COST_NAIRA,
      Math.max(0, Math.round(parsed.data.returnDeliveryCostNaira || 3000))
    );
    // UrPlug Return Delivery Policy: For EVERY approved return, the vendor pays 100% of return delivery; customer pays ₦0.
    const vendorDeliveryShareNaira = deliveryCost;
    const buyerDeliveryShareNaira = 0;

    const caseId = `ret-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const caseNumber = `UR-RET-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`;
    const deadlineDate = new Date(deadlineMs);

    const [created] = await db
      .insert(returnCases)
      .values({
        id: caseId,
        caseNumber,
        orderId: order.id,
        buyerUid: req.auth!.user.uid,
        vendorId,
        reason: parsed.data.reason,
        description: parsed.data.description,
        isVoluntaryGoodwill,
        evidenceFileIds: parsed.data.evidenceFileIds,
        status: 'requested',
        returnDeliveryCostNaira: deliveryCost,
        vendorDeliveryShareNaira,
        buyerDeliveryShareNaira,
        refundAmountNaira: Math.round(order.totalAmount || order.itemPrice || 0),
        deliveredAtSnapshot: new Date(deliveredMs),
        returnDeadlineAt: deadlineDate,
        policyVersionSnapshot: order.warranty?.policyVersion || '2026.1',
        isDemo: Boolean(order.isDemoTransaction),
      })
      .returning();

    // Freeze escrow / settlement while the 30-day return case is active
    await upsertOrderRecord({
      ...order,
      disputePaused: true,
    });
    const hold = state.paymentHolds.find((h) => h.orderId === order.id);
    if (hold && hold.status !== 'Settled' && hold.status !== 'Refunded') {
      await upsertPaymentHoldRecord({
        ...hold,
        isDisputed: true,
        disputeReason: `30-day return case ${caseNumber} (${parsed.data.reason})`,
        status: hold.status === 'Payout Processing' ? hold.status : 'Dispute Opened',
      });
    }

    await db.insert(returnCaseEvents).values({
      id: `retev-${caseId}-1`,
      returnCaseId: caseId,
      actorUid: req.auth!.user.uid,
      actorRole: 'buyer',
      eventType: 'return_requested',
      message: `Buyer requested a 30-day return (${parsed.data.reason}). Settlement paused and evidence preserved immutably.`,
      metadata: {
        isVoluntaryGoodwill,
        vendorDeliveryShareNaira,
        buyerDeliveryShareNaira,
        evidenceCount: parsed.data.evidenceFileIds.length,
      },
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      actorType: 'buyer',
      department: 'support_disputes',
      action: 'return_case_submitted',
      targetType: 'return_case',
      targetId: caseId,
      afterState: {
        orderId: order.id,
        reason: parsed.data.reason,
        isVoluntaryGoodwill,
        vendorDeliveryShareNaira,
        buyerDeliveryShareNaira,
        settlementPaused: true,
      },
      reason: 'Customer opened mandatory 30-day eligible return case.',
    });

    const vendorUid = resolveVendorOwnerUidFromState(vendorId, state.vendors as any);
    await insertNotificationIdempotent({
      recipientUid: vendorUid,
      recipientRole: 'vendor',
      title: `Return request ${caseNumber}`,
      message: `Customer opened a 30-day return request on order ${order.orderNumber}. Review buyer evidence and respond.`,
      type: 'dispute',
      category: 'dispute',
      orderId: order.id,
      vendorId,
      dedupKey: `ret-new-${caseId}`,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [req.auth!.user.uid, vendorUid],
      vendorIds: [vendorId],
      adminStaff: true,
      payload: { returnCaseId: caseId, orderId: order.id, status: 'requested', disputePaused: true },
    });

    res.status(201).json({
      ok: true,
      returnCase: {
        ...created,
        deliveredAtSnapshot: created.deliveredAtSnapshot?.toISOString() ?? null,
        returnDeadlineAt: created.returnDeadlineAt.toISOString(),
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
        events: [],
      },
    });
  } catch (err) {
    console.error('Create return case error:', err);
    res.status(500).json({ error: 'Unable to submit return request.' });
  }
});

returnsRouter.post('/returns/:id/respond', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      decision: z.enum(['approved', 'rejected', 'vendor_responded']),
      response: z.string().trim().min(4).max(1500),
      returnDeliveryCostNaira: z.number().int().min(0).max(50000).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide decision and vendor response notes (4+ chars).' });
      return;
    }

    const rows = await db
      .select()
      .from(returnCases)
      .where(eq(returnCases.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Return case not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaff = hasStaffPermission(req.auth!.staffProfile, 'support_disputes', 'manage');
    if (!isStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor may respond to this return case.' });
      return;
    }

    if (TERMINAL_OR_ESCALATED_VENDOR_LOCK_STATUSES.has(existing.status)) {
      res.status(409).json({
        error: `Cannot update return case while status is "${existing.status}".`,
      });
      return;
    }

    // Only platform staff may adjust return delivery cost; vendors cannot unilaterally shift delivery charges.
    // On every approved return, vendor bears 100% of return delivery fee and customer pays ₦0.
    const nextCost =
      isStaff && parsed.data.returnDeliveryCostNaira !== undefined
        ? Math.min(MAX_RETURN_DELIVERY_COST_NAIRA, Math.max(0, parsed.data.returnDeliveryCostNaira))
        : existing.returnDeliveryCostNaira;
    const vendorShare = nextCost;
    const buyerShare = 0;

    // Note: Never overwrite or delete buyer's evidenceFileIds
    const [updated] = await db
      .update(returnCases)
      .set({
        status: parsed.data.decision,
        vendorResponse: parsed.data.response,
        returnDeliveryCostNaira: nextCost,
        vendorDeliveryShareNaira: vendorShare,
        buyerDeliveryShareNaira: buyerShare,
        updatedAt: new Date(),
      })
      .where(eq(returnCases.id, existing.id))
      .returning();

    await db.insert(returnCaseEvents).values({
      id: `retev-${existing.id}-${Date.now()}`,
      returnCaseId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: isStaff ? 'admin' : 'vendor',
      eventType: `vendor_${parsed.data.decision}`,
      message: parsed.data.response,
      metadata: {
        vendorDeliveryShareNaira: vendorShare,
        buyerDeliveryShareNaira: buyerShare,
      },
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: isStaff ? 'staff' : 'vendor',
      department: 'support_disputes',
      action: `return_case_${parsed.data.decision}`,
      targetType: 'return_case',
      targetId: existing.id,
      beforeState: { status: existing.status },
      afterState: { status: parsed.data.decision, vendorShare, buyerShare },
      reason: parsed.data.response,
    });

    await insertNotificationIdempotent({
      recipientUid: existing.buyerUid,
      recipientRole: 'buyer',
      title: `Vendor response on return ${existing.caseNumber}`,
      message: `Vendor marked return ${existing.caseNumber} as "${parsed.data.decision}". ${parsed.data.decision === 'rejected' ? 'You can escalate to UrPlug Support for evidence review.' : ''}`,
      type: 'dispute',
      category: 'dispute',
      orderId: existing.orderId,
      dedupKey: `ret-vnd-resp-${existing.id}-${Date.now()}`,
    });

    res.json({
      ok: true,
      returnCase: {
        ...updated,
        deliveredAtSnapshot: updated.deliveredAtSnapshot?.toISOString() ?? null,
        returnDeadlineAt: updated.returnDeadlineAt.toISOString(),
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (err) {
    console.error('Vendor respond return error:', err);
    res.status(500).json({ error: 'Unable to record vendor response.' });
  }
});

returnsRouter.post('/returns/:id/escalate', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rows = await db
      .select()
      .from(returnCases)
      .where(eq(returnCases.id, req.params.id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Return case not found.' });
      return;
    }
    if (
      !isReturnCaseOwner(
        existing.buyerUid,
        req.auth!.user.uid,
        req.auth!.user.email,
        req.auth!.user.isDemo
      )
    ) {
      res.status(403).json({ error: 'Forbidden: Only the buyer may escalate their return case.' });
      return;
    }

    const note = String(req.body?.note || 'Buyer escalated return case to UrPlug Support for evidence review.').trim();
    const [updated] = await db
      .update(returnCases)
      .set({ status: 'escalated', updatedAt: new Date() })
      .where(eq(returnCases.id, existing.id))
      .returning();

    await db.insert(returnCaseEvents).values({
      id: `retev-${existing.id}-esc-${Date.now()}`,
      returnCaseId: existing.id,
      actorUid: req.auth!.user.uid,
      actorRole: 'buyer',
      eventType: 'escalated_to_admin',
      message: note,
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      actorType: 'buyer',
      department: 'support_disputes',
      action: 'return_case_escalated',
      targetType: 'return_case',
      targetId: existing.id,
      afterState: { status: 'escalated' },
      reason: note,
    });

    res.json({ ok: true, returnCase: updated });
  } catch (err) {
    console.error('Escalate return case error:', err);
    res.status(500).json({ error: 'Unable to escalate return case.' });
  }
});

returnsRouter.post(
  '/admin/returns/:id/resolve',
  requireStaffScope('support_disputes', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        status: z.enum(['approved', 'rejected', 'refunded', 'closed']),
        adminDecision: z.string().trim().min(6).max(1500),
        refundAmountNaira: z.number().int().min(0).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide resolution status and decision notes (6+ chars).' });
        return;
      }

      const rows = await db
        .select()
        .from(returnCases)
        .where(eq(returnCases.id, req.params.id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Return case not found.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const order = state.orders.find((o) => o.id === existing.orderId);
      const hold = order ? state.paymentHolds.find((h) => h.orderId === order.id) : undefined;
      const maxRefund = Math.round(order?.totalAmount || existing.refundAmountNaira || 0);
      const refundAmount =
        parsed.data.refundAmountNaira !== undefined
          ? parsed.data.refundAmountNaira
          : existing.refundAmountNaira;
      if (refundAmount > maxRefund) {
        res.status(400).json({
          error: `Refund amount (₦${refundAmount.toLocaleString()}) cannot exceed order total (₦${maxRefund.toLocaleString()}).`,
        });
        return;
      }

      if (
        parsed.data.status === 'refunded' &&
        (existing.status === 'refunded' || order?.paymentStatus === 'Refunded')
      ) {
        res.status(409).json({ error: 'This return or order has already been refunded. Duplicate refund blocked.' });
        return;
      }

      if (parsed.data.status === 'refunded' && order) {
        const thresholds = await getMakerCheckerThresholds();
        const mc = requiresMakerChecker({
          actionType: 'refund_issue',
          amountNaira: refundAmount,
          thresholds,
        });

        if (mc.required) {
          const approval = await createMakerCheckerApproval({
            actionType: 'refund_issue',
            department: 'finance_payments',
            targetType: 'order',
            targetId: order.id,
            makerUid: req.auth!.user.uid,
            makerName: req.auth!.user.name,
            makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
            amountNaira: refundAmount,
            beforeState: {
              orderNumber: order.orderNumber,
              paymentStatus: order.paymentStatus,
              fulfillmentStatus: order.fulfillmentStatus,
              returnCaseId: existing.id,
            },
            afterState: {
              orderNumber: order.orderNumber,
              paymentStatus: 'Refunded',
              fulfillmentStatus: 'Refunded',
              refundedAmount: refundAmount,
              returnCaseId: existing.id,
            },
            reason: `${parsed.data.adminDecision} (Return ${existing.caseNumber})`,
            supportingData: { triggerRule: mc.triggerRule, returnCaseNumber: existing.caseNumber },
          });

          await db
            .update(returnCases)
            .set({
              status: 'approved',
              adminDecision: `${parsed.data.adminDecision} [Refund queued for Maker-Checker review]`,
              refundAmountNaira: refundAmount,
              updatedAt: new Date(),
            })
            .where(eq(returnCases.id, existing.id));

          res.status(202).json({
            ok: true,
            queuedForApproval: true,
            approval,
            message: 'Return approved; refund exceeds auto-approval threshold and was queued for Maker-Checker review.',
          });
          return;
        }

        if (
          !isSuperAdminOrOwner(req.auth!.staffProfile) &&
          !hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'approve')
        ) {
          res.status(403).json({
            error:
              'Forbidden: Finance Checker approval permission is required to directly issue refunds.',
          });
          return;
        }
      }

      let refundReference = existing.refundReference;
      if (parsed.data.status === 'refunded') {
        refundReference = refundReference || `UR-RFD-RET-${Date.now().toString().slice(-6)}`;
        if (order) {
          const snapshotEligibleSubtotal = Number(
            order.eligibleSubtotalNaira ?? order.feeBaseAmount ?? order.itemPrice ?? 0
          );
          const snapshotCustomerFee = Number(
            order.customer_platform_service_fee ?? order.buyerServiceCharge ?? hold?.platformFeeBuyer ?? 0
          );
          const snapshotVendorFee = Number(
            order.vendor_platform_service_fee ?? hold?.platformFeeVendor ?? 0
          );
          const refundFeeAdj = calculateRefundFeeAdjustment({
            originalEligibleSubtotal: snapshotEligibleSubtotal,
            refundProductAmount: refundAmount,
            customerFeeAmount: snapshotCustomerFee,
            vendorFeeAmount: snapshotVendorFee,
          });

          await upsertOrderRecord({
            ...order,
            paymentStatus: 'Refunded',
            fulfillmentStatus: 'Refunded',
            disputePaused: false,
          });
          if (hold && hold.status !== 'Refunded') {
            const wasSettled = hold.status === 'Settled';
            await upsertPaymentHoldRecord({
              ...hold,
              status: 'Refunded',
              isDisputed: false,
              refundedAmount: refundAmount,
              feeAdjustmentAmount: refundFeeAdj.customerFeeRefund + refundFeeAdj.vendorFeeCredit,
              ...(wasSettled ? { negativeLiabilityNaira: refundAmount } : {}),
            });
            if (wasSettled) {
              await recordNegativeLiabilityForRefund({
                vendorId: hold.vendorId,
                orderId: order.id,
                amountNaira: refundAmount,
                reason: `${parsed.data.adminDecision} (Return ${existing.caseNumber})`,
                actorUid: req.auth!.user.uid,
              });
            }
          }
          await recordSettlementOrRefundLedgerEntry({
            id: `le-ret-rfd-${existing.id}`,
            transactionRef: refundReference,
            vendorId: existing.vendorId,
            orderId: order.id,
            parentOrderId: order.parentOrderId,
            entryType: 'debit',
            category: 'refund',
            amountNaira: refundAmount,
            description: `Return case ${existing.caseNumber} refund tracked`,
            metadata: {
              returnCaseId: existing.id,
              refundFeeAdjustmentCustomer: refundFeeAdj.customerFeeRefund,
              refundFeeAdjustmentVendor: refundFeeAdj.vendorFeeCredit,
              preservedFeeConfigVersion: order.feeConfigVersion,
            },
            isDemo: existing.isDemo,
          });

          await reverseOrderCampaignEffects({
            orderId: order.id,
            parentOrderId: order.parentOrderId,
            reason: `${parsed.data.adminDecision} (Return ${existing.caseNumber})`,
          });

          await insertNotificationIdempotent({
            recipientUid: order.buyerId,
            recipientRole: 'buyer',
            title: `Return refund processed (${order.orderNumber})`,
            message: `A refund of ${formatNairaServer(refundAmount)} for return ${existing.caseNumber} has been processed.`,
            type: 'dispute',
            category: 'order',
            orderId: order.id,
            actionLabel: 'View Order',
            dedupKey: `ret-rfd-${existing.id}`,
          });

          emitRealtimeEvent({
            eventType: 'order.updated',
            recipientUids: [order.orderOwnerId || order.buyerId],
            vendorIds: [existing.vendorId],
            adminStaff: true,
            payload: { orderId: order.id, returnCaseId: existing.id, status: 'Refunded' },
          });
        }
      } else if ((parsed.data.status === 'rejected' || parsed.data.status === 'closed') && order) {
        const hasOpenDispute = state.disputes.some(
          (d) =>
            d.orderId === order.id &&
            d.status !== 'Resolved' &&
            !String(d.status).toLowerCase().includes('resolved')
        );
        if (!hasOpenDispute) {
          await upsertOrderRecord({
            ...order,
            disputePaused: false,
          });
          if (hold && hold.status === 'Dispute Opened') {
            const expMs = hold.inspectionExpiresAt ? new Date(hold.inspectionExpiresAt).getTime() : NaN;
            const restoredStatus =
              order.buyerConfirmedReceipt || (Number.isFinite(expMs) && expMs <= Date.now())
                ? 'Payment Approved for Release'
                : 'Inspection Period Active';
            await upsertPaymentHoldRecord({
              ...hold,
              isDisputed: false,
              status: restoredStatus,
            });
          }
        }
      }

      // Record separate vendor return-delivery liability (100% vendor responsibility, ₦0 customer charge)
      if (
        (parsed.data.status === 'approved' || parsed.data.status === 'refunded') &&
        existing.status !== 'approved' &&
        existing.status !== 'refunded' &&
        Number(existing.returnDeliveryCostNaira || 0) > 0
      ) {
        const returnDeliveryFee = Math.round(existing.returnDeliveryCostNaira);
        await recordNegativeLiabilityForRefund({
          vendorId: existing.vendorId,
          orderId: existing.orderId,
          amountNaira: returnDeliveryFee,
          reason: `Return delivery fee (100% vendor responsibility, separate from original domestic delivery) for ${existing.caseNumber}`,
          actorUid: req.auth!.user.uid,
        });
      }

      const [updated] = await db
        .update(returnCases)
        .set({
          status: parsed.data.status,
          adminDecision: parsed.data.adminDecision,
          vendorDeliveryShareNaira: Math.round(existing.returnDeliveryCostNaira || 0),
          buyerDeliveryShareNaira: 0,
          refundAmountNaira: refundAmount,
          refundReference,
          updatedAt: new Date(),
        })
        .where(eq(returnCases.id, existing.id))
        .returning();

      await db.insert(returnCaseEvents).values({
        id: `retev-${existing.id}-adm-${Date.now()}`,
        returnCaseId: existing.id,
        actorUid: req.auth!.user.uid,
        actorRole: 'admin',
        eventType: `admin_resolved_${parsed.data.status}`,
        message: parsed.data.adminDecision,
        metadata: {
          refundAmountNaira: refundAmount,
          refundReference,
          vendorDeliveryShareNaira: Math.round(existing.returnDeliveryCostNaira || 0),
          buyerDeliveryShareNaira: 0,
        },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'support_disputes',
        action: `return_case_admin_${parsed.data.status}`,
        targetType: 'return_case',
        targetId: existing.id,
        beforeState: { status: existing.status },
        afterState: { status: parsed.data.status, refundAmount, refundReference },
        reason: parsed.data.adminDecision,
      });

      res.json({ ok: true, returnCase: updated });
    } catch (err) {
      console.error('Admin resolve return case error:', err);
      res.status(500).json({ error: 'Unable to resolve return case.' });
    }
  }
);

