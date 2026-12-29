import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  makerCheckerApprovals,
  staffProfiles,
  users,
  vendorBankChangeRequests,
} from '../../db/schema.ts';
import {
  getOrCreateUser,
  hashPasswordScrypt,
  listAllStaffProfiles,
  revokeAllUserSessions,
} from '../../db/users.ts';
import {
  requireAnyStaff,
  requireStaffScope,
  requireSuperAdminOrOwner,
} from '../../middleware/auth.ts';
import {
  adminModerateFlag,
  adminResolveDispute,
  adminSavePolicyVersion,
  adminUpdateDeliveryConfig,
  adminUpdatePlatformFees,
  adminUpdateWarrantyConfig,
  completeOrderSettlement,
  configureAdminSettings,
} from '../../utils/transactionEngine.ts';
import {
  DEFAULT_DEMO_STAFF_PASSCODE,
  getEnvironmentReadinessSummary,
  inspectBachsConfiguration,
  isDemoModeAllowed,
} from '../environment.ts';
import { createVendorPayoutDestination, verifyBachsCredentialsSafely } from '../bachsClient.ts';
import { reverseOrderCampaignEffects } from '../campaignEngine.ts';
import { createVendorReserve, recordNegativeLiabilityForRefund } from '../payoutEngine.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import { calculateRefundFeeAdjustment } from '../../utils/marketplace.ts';
import {
  ADMIN_ROLE_PRESETS,
  AdminRolePresetId,
  ALL_DEPARTMENTS,
  canCheckerDecideApproval,
  DepartmentPermissions,
  DepartmentScope,
  formatHonestPaymentHoldLabel,
  getAccessibleDepartments,
  getAdminAllowedSections,
  isReadOnlyAuditor,
  isSuperAdminOrOwner,
  MakerCheckerThresholds,
  PLATFORM_OWNER_EMAIL,
  StaffHierarchyRole,
} from '../governance.ts';
import { jobQueue, type JobStatus, processJobQueueTick } from '../jobQueue.ts';
import {
  appendImmutableAuditLog,
  createMakerCheckerApproval,
  getMakerCheckerThresholds,
  getSettingValue,
  listImmutableAuditLogs,
  listMakerCheckerApprovals,
  listVendorVerificationAccessLogs,
  loadFullMarketplaceState,
  resolveVendorOwnerUidFromState,
  runMarketplaceLifecycleSweeper,
  setSettingValue,
  SystemAlertRecord,
  upsertDisputeRecord,
  upsertModerationFlagRecord,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
  upsertVendorRecord,
} from '../repository.ts';
import { formatNairaServer, insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { recordSettlementOrRefundLedgerEntry } from './paymentsFinance.ts';
import {
  BrandConfigUpdateSchema,
  getBrandConfig,
  saveBrandConfig,
} from '../brandConfig.ts';

export const platformAdminRouter = Router();

platformAdminRouter.get('/config/public', async (_req, res) => {
  try {
    const brandConfig = await getBrandConfig();
    res.json({ ok: true, brandConfig });
  } catch (err) {
    console.error('Public brand config error:', err);
    res.status(500).json({ error: 'Unable to load public brand configuration.' });
  }
});

platformAdminRouter.patch('/admin/brand-settings', requireSuperAdminOrOwner(), async (req, res) => {
  try {
    const parsed = BrandConfigUpdateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid brand settings payload.' });
      return;
    }
    const before = await getBrandConfig();
    const updated = await saveBrandConfig(parsed.data, req.auth!.user.uid);
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || 'super_admin',
      department: 'technical_platform',
      action: 'brand_settings_updated',
      targetType: 'platform_settings',
      targetId: 'brand_config',
      beforeState: before as unknown as Record<string, unknown>,
      afterState: updated as unknown as Record<string, unknown>,
      reason: String(req.body?.reason || 'Super Admin updated UrPlug official contact & social URLs.'),
    });
    res.json({ ok: true, brandConfig: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to save brand settings.' });
  }
});

platformAdminRouter.get('/admin/command-centre', requireAnyStaff(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const staff = req.auth!.staffProfile!;
    const accessibleDepartments = getAccessibleDepartments(staff);
    const isExecutive = isSuperAdminOrOwner(staff);
    const [approvals, staffList, auditLogs, thresholds, systemAlertsWrapper, jobMetrics] = await Promise.all([
      listMakerCheckerApprovals(),
      isExecutive ? listAllStaffProfiles() : Promise.resolve([]),
      listImmutableAuditLogs(100),
      getMakerCheckerThresholds(),
      getSettingValue<{ items: SystemAlertRecord[] }>('system_alerts', { items: [] }),
      jobQueue.getMetrics(),
    ]);

    const visibleApprovals = isExecutive
      ? approvals
      : approvals.filter((a) => accessibleDepartments.includes(a.department));

    const totalGmvNaira = state.orders.reduce((sum, o) => sum + o.totalAmount, 0);
    const heldFundsNaira = state.paymentHolds
      .filter((h) => h.status !== 'Settled' && h.status !== 'Refunded')
      .reduce((sum, h) => sum + h.grossAmount, 0);
    const settledRevenueNaira = state.paymentHolds
      .filter((h) => h.status === 'Settled')
      .reduce((sum, h) => sum + h.netVendorPayout, 0);
    const pendingApprovalsCount = visibleApprovals.filter((a) => a.status === 'pending').length;
    const activeDisputesCount = state.disputes.filter(
      (d) => d.status !== 'Resolved' && d.status !== 'Closed'
    ).length;
    const pendingVendorKycCount = state.vendors.filter(
      (v) => v.verificationStatus === 'Under Review' || v.verificationStatus === 'Needs Info'
    ).length;
    const openModerationFlagsCount = (state.moderationFlags || []).filter(
      (m) => m.status === 'Pending Review'
    ).length;
    const pendingSettlementsCount = state.paymentHolds.filter(
      (h) => h.status === 'Payment Approved for Release' && !h.isDisputed
    ).length;

    const sweeperStats = await runMarketplaceLifecycleSweeper();

    const holdSummaries = state.paymentHolds.map((h) => ({
      ...h,
      honestHoldLabel: formatHonestPaymentHoldLabel(h.status),
    }));

    const rolePreset = staff.rolePreset || 'operations';
    const allowedSections = getAdminAllowedSections(staff);
    const readOnlyAuditor = isReadOnlyAuditor(staff);

    res.json({
      ok: true,
      isExecutive,
      rolePreset,
      isReadOnlyAuditor: readOnlyAuditor,
      allowedSections,
      accessibleDepartments,
      kpis: {
        totalGmvNaira,
        heldFundsNaira,
        settledRevenueNaira,
        ordersCount: state.orders.length,
        activeDisputesCount,
        pendingVendorKycCount,
        pendingApprovalsCount,
        pendingSettlementsCount,
        openModerationFlagsCount,
        overdueDispatchCount: sweeperStats.overdueDispatchCount,
        stalledDisputesCount: sweeperStats.stalledDisputesCount,
      },
      approvals: visibleApprovals,
      staffProfiles: staffList,
      auditLogs: isExecutive || readOnlyAuditor
        ? auditLogs
        : auditLogs.filter((l) => accessibleDepartments.includes(l.department as DepartmentScope)),
      thresholds,
      systemAlerts: systemAlertsWrapper.items || [],
      holdSummaries,
      jobMetrics,
      environmentReadiness: getEnvironmentReadinessSummary(),
    });
  } catch (err) {
    console.error('Command centre telemetry error:', err);
    res.status(500).json({ error: 'Unable to load Platform Command Centre telemetry.' });
  }
});

platformAdminRouter.get('/admin/approvals', requireAnyStaff(), async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : undefined;
    const all = await listMakerCheckerApprovals(status);
    const isExec = isSuperAdminOrOwner(req.auth!.staffProfile);
    const depts = getAccessibleDepartments(req.auth!.staffProfile);
    res.json({
      ok: true,
      approvals: isExec ? all : all.filter((a) => depts.includes(a.department)),
    });
  } catch (err) {
    console.error('List approvals error:', err);
    res.status(500).json({ error: 'Unable to load Maker-Checker approval queue.' });
  }
});

platformAdminRouter.post('/admin/approvals/:id/decide', requireAnyStaff(), async (req, res) => {
  try {
    const body = req.body || {};
    const decision = body.decision === 'rejected' ? 'rejected' : 'approved';
    const decisionNote = String(body.decisionNote || '').trim();

    const rows = await db
      .select()
      .from(makerCheckerApprovals)
      .where(eq(makerCheckerApprovals.id, req.params.id))
      .limit(1);

    if (!rows[0]) {
      res.status(404).json({ error: 'Approval item not found.' });
      return;
    }

    const row = rows[0];
    const approvalItem = {
      id: row.id,
      actionType: row.actionType as any,
      department: row.department as DepartmentScope,
      targetType: row.targetType,
      targetId: row.targetId,
      makerUid: row.makerUid,
      makerName: row.makerName,
      makerRole: row.makerRole,
      checkerUid: row.checkerUid,
      checkerName: row.checkerName,
      status: row.status as any,
      amountNaira: row.amountNaira ?? 0,
      beforeState: row.beforeState,
      afterState: row.afterState,
      reason: row.reason,
      supportingData: row.supportingData || {},
      decisionNote: row.decisionNote,
      createdAt: row.createdAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() || null,
    };

    const eligibility = canCheckerDecideApproval({
      approval: approvalItem,
      checkerUid: req.auth!.user.uid,
      checkerProfile: req.auth!.staffProfile,
    });

    if (!eligibility.allowed) {
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: approvalItem.department,
        action: 'maker_checker_decision_blocked',
        targetType: approvalItem.targetType,
        targetId: approvalItem.targetId,
        reason: eligibility.reason || 'Unauthorized approval attempt',
        approvalId: approvalItem.id,
        executionStatus: 'blocked',
      });
      res.status(403).json({ error: eligibility.reason });
      return;
    }

    // Pre-check elevated action permissions BEFORE changing approval state
    if (decision === 'approved' && row.actionType === 'fee_config_change' && !isSuperAdminOrOwner(req.auth!.staffProfile)) {
      res.status(403).json({
        error: 'Forbidden: Only Super Admin / Platform Owner may manage or approve platform fee configurations.',
      });
      return;
    }

    // Enforce 24-hour cooling-off window BEFORE claiming a vendor_bank_change approval
    if (decision === 'approved' && row.actionType === 'vendor_bank_change') {
      const activeBankReqs = await db
        .select()
        .from(vendorBankChangeRequests)
        .where(
          and(
            eq(vendorBankChangeRequests.vendorId, row.targetId),
            eq(vendorBankChangeRequests.approvalId, row.id)
          )
        )
        .limit(1);
      const bankReq = activeBankReqs[0];
      if (bankReq && bankReq.status === 'cooling_off' && bankReq.coolingOffEndsAt > new Date()) {
        res.status(409).json({
          error: `Bank change cooling-off period has not elapsed yet (ends ${bankReq.coolingOffEndsAt.toISOString()}). Approval cannot bypass the 24-hour security hold.`,
          coolingOffEndsAt: bankReq.coolingOffEndsAt.toISOString(),
        });
        return;
      }
    }

    // Atomically claim the pending approval to prevent concurrent double-approval execution
    const claimedRows = await db
      .update(makerCheckerApprovals)
      .set({
        status: decision,
        checkerUid: req.auth!.user.uid,
        checkerName: req.auth!.user.name,
        decisionNote: decisionNote || (decision === 'approved' ? 'Verified and approved by Checker' : 'Rejected by Checker'),
        decidedAt: new Date(),
      })
      .where(and(eq(makerCheckerApprovals.id, row.id), eq(makerCheckerApprovals.status, 'pending')))
      .returning();

    if (claimedRows.length === 0) {
      res.status(409).json({
        error: 'This approval request has already been decided.',
      });
      return;
    }

    if (decision === 'approved') {
      const state = await loadFullMarketplaceState();
      const after = (row.afterState || {}) as Record<string, any>;

      if (row.actionType === 'settlement_release') {
        const hold = state.paymentHolds.find((h) => h.id === row.targetId);
        if (hold) {
          const next = completeOrderSettlement(state, hold.orderId);
          const nextHold = next.paymentHolds.find((h) => h.id === hold.id);
          const nextOrder = next.orders.find((o) => o.id === hold.orderId);
          if (nextHold) await upsertPaymentHoldRecord(nextHold);
          if (nextOrder) await upsertOrderRecord(nextOrder);

          await recordSettlementOrRefundLedgerEntry({
            id: `le-settle-${hold.id}`,
            transactionRef: `SETTLE-${hold.orderNumber}`,
            vendorId: hold.vendorId,
            orderId: hold.orderId,
            parentOrderId: nextOrder?.parentOrderId,
            entryType: 'debit',
            category: 'vendor_settlement',
            amountNaira: hold.netVendorPayout,
            description: `Maker-Checker settled net payout of ${formatNairaServer(hold.netVendorPayout)} to vendor for ${hold.orderNumber}`,
            isDemo: Boolean(nextOrder?.isDemoTransaction),
            metadata: {
              actorUid: req.auth!.user.uid,
              approvalId: row.id,
              holdId: hold.id,
            },
          });

          const vendorOwnerUid = resolveVendorOwnerUidFromState(
            hold.vendorId,
            next.vendors as any
          );
          await insertNotificationIdempotent({
            recipientUid: vendorOwnerUid,
            recipientRole: 'vendor',
            title: `Payout settled (${hold.orderNumber})`,
            message: `${formatNairaServer(hold.netVendorPayout)} has been cleared for settlement on ${hold.orderNumber}.`,
            type: 'order',
            category: 'order',
            orderId: hold.orderId,
            vendorId: hold.vendorId,
            actionLabel: 'View Ledger',
            dedupKey: `settle-rel-${hold.id}`,
          });

          emitRealtimeEvent({
            eventType: 'order.updated',
            recipientUids: nextOrder ? [nextOrder.orderOwnerId || nextOrder.buyerId] : undefined,
            vendorIds: [hold.vendorId],
            adminStaff: true,
            payload: { orderId: hold.orderId, paymentHoldId: hold.id, status: 'Settled' },
          });
        }
      } else if (row.actionType === 'fee_config_change') {
        const checkerIsSuperAdmin = isSuperAdminOrOwner(req.auth!.staffProfile);
        if (!checkerIsSuperAdmin) {
          res.status(403).json({
            error: 'Forbidden: Only Super Admin / Platform Owner may manage or approve platform fee configurations.',
          });
          return;
        }
        const updateRes = adminUpdatePlatformFees(state, {
          customerFeeRate: Number(after.customerFeeRate),
          vendorFeeRate: Number(after.vendorFeeRate),
          customerFeeMinNaira:
            after.customerFeeMinNaira !== undefined ? Number(after.customerFeeMinNaira) : undefined,
          vendorFeeMinNaira:
            after.vendorFeeMinNaira !== undefined ? Number(after.vendorFeeMinNaira) : undefined,
          customerFeeCapNaira:
            after.customerFeeCapNaira !== undefined ? Number(after.customerFeeCapNaira) : undefined,
          vendorFeeCapNaira:
            after.vendorFeeCapNaira !== undefined ? Number(after.vendorFeeCapNaira) : undefined,
          deliveryCapNaira:
            after.deliveryCapNaira !== undefined ? Number(after.deliveryCapNaira) : undefined,
          customerProcessingSharePct:
            after.customerProcessingSharePct !== undefined
              ? Number(after.customerProcessingSharePct)
              : undefined,
          vendorProcessingSharePct:
            after.vendorProcessingSharePct !== undefined
              ? Number(after.vendorProcessingSharePct)
              : undefined,
          urplugProcessingSharePct:
            after.urplugProcessingSharePct !== undefined
              ? Number(after.urplugProcessingSharePct)
              : undefined,
          processingSplitConfigured: after.processingSplitConfigured,
          processingSplitApproved: checkerIsSuperAdmin
            ? Boolean(after.processingSplitApproved ?? state.feeConfig?.processingSplitApproved)
            : state.feeConfig?.processingSplitApproved,
          processingSplitApprovedBy: checkerIsSuperAdmin ? req.auth!.user.name : undefined,
          vendorSpecificRates: after.vendorSpecificRates,
          promotionalLabel: after.promotionalLabel,
          effectiveDate: after.effectiveDate,
          expiryDate: after.expiryDate,
          eligibilityRules: after.eligibilityRules,
          reason: `${row.reason} (Approved by ${req.auth!.user.name})`,
          adminName: req.auth!.user.name,
        });
        await setSettingValue(
          'fee_config',
          updateRes.state.feeConfig as unknown as Record<string, unknown>,
          req.auth!.user.uid
        );
        await setSettingValue(
          'fee_audit_log',
          { items: updateRes.state.feeAuditLog || [] },
          req.auth!.user.uid
        );
      } else if (row.actionType === 'vendor_bank_change') {
        const vendor = state.vendors.find((v) => v.id === row.targetId);
        if (vendor) {
          const bankCode = after.bankCode ? String(after.bankCode) : vendor.payoutBankAccount?.bankCode;
          let nextDestId: string | undefined = undefined;
          let nextOnboardingStatus: 'not_started' | 'pending' | 'enabled' | 'restricted' = 'pending';
          let nextPayoutsEnabled = false;
          const bachsCfg = inspectBachsConfiguration();
          if (bachsCfg.usableForCurrentEnvironment && bankCode) {
            try {
              const dest = await createVendorPayoutDestination({
                vendorId: vendor.id,
                vendorName: vendor.name,
                accountNumber: String(after.accountNumber),
                bankCode,
                accountName: String(after.accountName),
                bankName: String(after.bankName),
              });
              nextDestId = dest.id;
              nextOnboardingStatus = dest.is_usable ? 'enabled' : 'pending';
              nextPayoutsEnabled = Boolean(dest.is_usable);
            } catch {
              // Keep cleared destination so batch job retries or admin inspects
            }
          }
          await upsertVendorRecord({
            ...vendor,
            bachsPayoutDestinationId: nextDestId,
            bachsOnboardingStatus: nextOnboardingStatus,
            bachsPayoutsEnabled: nextPayoutsEnabled,
            payoutBankAccount: {
              bankName: String(after.bankName),
              bankCode,
              accountNumber: String(after.accountNumber),
              accountName: String(after.accountName),
              verified: true,
              updatedAt: new Date().toISOString(),
            },
          });
          await db
            .update(vendorBankChangeRequests)
            .set({
              status: 'active',
              reviewedByUid: req.auth!.user.uid,
              reviewNotes: decisionNote || row.reason,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(vendorBankChangeRequests.vendorId, vendor.id),
                eq(vendorBankChangeRequests.approvalId, row.id)
              )
            );
        }
      } else if (row.actionType === 'vendor_reserve_create') {
        await createVendorReserve({
          vendorId: String(after.vendorId || row.targetId),
          reserveType: (after.reserveType as any) || 'rolling',
          amountNaira: Math.round(Number(after.amountNaira || row.amountNaira || 0)),
          reason: row.reason,
          releaseAt: after.releaseAt ? String(after.releaseAt) : null,
          createdByUid: row.makerUid,
        });
      } else if (row.actionType === 'refund_issue') {
        const order = state.orders.find((o) => o.id === row.targetId);
        const hold = state.paymentHolds.find((h) => h.orderId === row.targetId);
        const refundAmountNaira = Number(after.refundedAmount || row.amountNaira || 0);
        if (order && order.paymentStatus !== 'Refunded') {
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
            refundProductAmount: refundAmountNaira,
            customerFeeAmount: snapshotCustomerFee,
            vendorFeeAmount: snapshotVendorFee,
          });

          await upsertOrderRecord({
            ...order,
            paymentStatus: 'Refunded',
            fulfillmentStatus: 'Refunded',
          });
          if (hold && hold.status !== 'Refunded') {
            const wasSettled = hold.status === 'Settled';
            await upsertPaymentHoldRecord({
              ...hold,
              status: 'Refunded',
              refundedAmount: refundAmountNaira,
              feeAdjustmentAmount: refundFeeAdj.customerFeeRefund + refundFeeAdj.vendorFeeCredit,
              ...(wasSettled ? { negativeLiabilityNaira: refundAmountNaira } : {}),
            });
            if (wasSettled) {
              await recordNegativeLiabilityForRefund({
                vendorId: hold.vendorId,
                orderId: order.id,
                amountNaira: refundAmountNaira,
                reason: row.reason,
                actorUid: req.auth!.user.uid,
              });
            }
          }
          await recordSettlementOrRefundLedgerEntry({
            id: `le-refund-${order.id}-${Date.now()}`,
            transactionRef: `REFUND-${order.orderNumber}`,
            vendorId: order.vendorId || order.listing.sellerId,
            orderId: order.id,
            parentOrderId: order.parentOrderId,
            entryType: 'debit',
            category: 'refund',
            amountNaira: refundAmountNaira,
            description: `Maker-Checker refund issued for ${order.orderNumber}: ${row.reason}`,
            metadata: {
              approvalId: row.id,
              refundFeeAdjustmentCustomer: refundFeeAdj.customerFeeRefund,
              refundFeeAdjustmentVendor: refundFeeAdj.vendorFeeCredit,
              preservedFeeConfigVersion: order.feeConfigVersion,
            },
            isDemo: Boolean(order.isDemoTransaction),
          });
          await reverseOrderCampaignEffects({
            orderId: order.id,
            parentOrderId: order.parentOrderId,
            reason: row.reason,
          });
          await insertNotificationIdempotent({
            recipientUid: order.buyerId,
            recipientRole: 'buyer',
            title: `Refund processed (${order.orderNumber})`,
            message: `A refund of ${formatNairaServer(refundAmountNaira)} for ${order.orderNumber} has been issued (${row.reason}).`,
            type: 'dispute',
            category: 'order',
            orderId: order.id,
            actionLabel: 'View Order',
            dedupKey: `refund-iss-${order.id}`,
          });
          emitRealtimeEvent({
            eventType: 'order.updated',
            recipientUids: [order.orderOwnerId || order.buyerId],
            vendorIds: order.vendorId ? [order.vendorId] : undefined,
            adminStaff: true,
            payload: { orderId: order.id, status: 'Refunded' },
          });
        } else if (hold && hold.status !== 'Refunded') {
          await upsertPaymentHoldRecord({
            ...hold,
            status: 'Refunded',
            refundedAmount: refundAmountNaira,
          });
        }
      } else if (row.actionType === 'dispute_resolve') {
        const decision = after.decision === 'release_vendor' ? 'release_vendor' : 'refund_buyer';
        const next = adminResolveDispute(state, {
          disputeId: row.targetId,
          adminName: req.auth!.user.name,
          decision,
          outcomeSummary: String(after.outcomeSummary || row.reason),
        });
        const updatedDispute = next.disputes.find((d) => d.id === row.targetId);
        if (updatedDispute) await upsertDisputeRecord(updatedDispute);
        if (updatedDispute) {
          const updatedOrder = next.orders.find((o) => o.id === updatedDispute.orderId);
          const updatedHold = next.paymentHolds.find((h) => h.orderId === updatedDispute.orderId);
          if (updatedOrder) await upsertOrderRecord(updatedOrder);
          if (updatedHold) await upsertPaymentHoldRecord(updatedHold);
          if (decision === 'refund_buyer' && updatedOrder) {
            await reverseOrderCampaignEffects({
              orderId: updatedOrder.id,
              parentOrderId: updatedOrder.parentOrderId,
              reason: String(after.outcomeSummary || row.reason),
            });
          }
          emitRealtimeEvent({
            eventType: 'order.updated',
            recipientUids: [updatedDispute.buyerId],
            vendorIds: [updatedDispute.vendorId],
            adminStaff: true,
            payload: { orderId: updatedDispute.orderId, disputeId: updatedDispute.id, decision },
          });
        }
      } else if (row.actionType === 'vendor_suspend') {
        const vendor = state.vendors.find((v) => v.id === row.targetId);
        if (vendor) {
          await upsertVendorRecord({
            ...vendor,
            isSuspended: true,
            verificationStatus: 'Rejected',
            verificationBadge: false,
          });
        }
      } else if (row.actionType === 'moderation_suspend') {
        const next = adminModerateFlag(state, {
          flagId: row.targetId,
          action: 'suspend_vendor',
          adminName: req.auth!.user.name,
          note: decisionNote || row.reason,
        });
        const updatedFlag = (next.moderationFlags || []).find((f) => f.id === row.targetId);
        if (updatedFlag) await upsertModerationFlagRecord(updatedFlag);
        await setSettingValue(
          'restricted_messaging_uids',
          { items: next.restrictedMessagingUserIds || [] },
          req.auth!.user.uid
        );
      } else if (row.actionType === 'staff_permission_change') {
        await db
          .update(staffProfiles)
          .set({
            hierarchyRole: String(after.hierarchyRole || 'department_staff'),
            ...(after.rolePreset ? { rolePreset: String(after.rolePreset) } : {}),
            departments: (after.departments || []) as string[],
            permissions: (after.permissions || {}) as any,
            isActive: Boolean(after.isActive ?? true),
            updatedAt: new Date(),
          })
          .where(eq(staffProfiles.userUid, row.targetId));
        await db
          .update(users)
          .set({
            isSuspended: !Boolean(after.isActive ?? true),
            updatedAt: new Date(),
          })
          .where(eq(users.uid, row.targetId));
        if (after.isActive === false || after.permissions || after.hierarchyRole || after.rolePreset) {
          await revokeAllUserSessions(row.targetId);
        }
      }
    }

    await appendImmutableAuditLog({
      actorId: row.makerUid,
      actorRole: row.makerRole,
      department: row.department as DepartmentScope,
      action: `${row.actionType}_${decision}`,
      targetType: row.targetType,
      targetId: row.targetId,
      beforeState: row.beforeState,
      afterState: row.afterState,
      reason: decisionNote || row.reason,
      approvalId: row.id,
      approverId: req.auth!.user.uid,
      executionStatus: decision === 'approved' ? 'executed' : 'rejected',
    });

    res.json({
      ok: true,
      decision,
      approvalId: row.id,
      checkerUid: req.auth!.user.uid,
      checkerName: req.auth!.user.name,
    });
  } catch (err) {
    console.error('Approval decide error:', err);
    res.status(500).json({ error: 'Unable to process approval decision.' });
  }
});

// ========== STAFF & PERMISSIONS MATRIX ==========

platformAdminRouter.get('/admin/staff', requireSuperAdminOrOwner(), async (_req, res) => {
  try {
    const staff = await listAllStaffProfiles();
    res.json({ ok: true, staffProfiles: staff });
  } catch (err) {
    console.error('List staff error:', err);
    res.status(500).json({ error: 'Unable to list staff accounts.' });
  }
});

const RolePresetEnum = z.enum([
  'super_admin',
  'customer_support',
  'vendor_verification',
  'identity_officer',
  'legal_content_admin',
  'finance',
  'finance_maker',
  'finance_checker',
  'risk_fraud',
  'operations',
  'read_only_auditor',
  'technical_platform',
]);

const DeptPermSchema = z.object({
  view: z.boolean(),
  manage: z.boolean(),
  approve: z.boolean(),
  viewSensitive: z.boolean(),
});

const StaffCreateSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  password: z.string().min(8).optional(),
  rolePreset: RolePresetEnum.default('operations'),
  hierarchyRole: z.enum(['super_admin', 'department_staff']).optional(),
  departments: z
    .array(
      z.enum([
        'vendor_marketplace',
        'orders_operations',
        'finance_payments',
        'support_disputes',
        'technical_platform',
      ])
    )
    .optional(),
  permissions: z.record(z.string(), DeptPermSchema).optional(),
  mfaRequired: z.boolean().default(true),
});

platformAdminRouter.post('/admin/staff', requireSuperAdminOrOwner(), async (req, res) => {
  try {
    const parsed = StaffCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid staff account specification.' });
      return;
    }

    const input = parsed.data;
    const presetDef = ADMIN_ROLE_PRESETS[input.rolePreset as AdminRolePresetId];
    const resolvedHierarchyRole: 'super_admin' | 'department_staff' =
      input.rolePreset === 'super_admin'
        ? 'super_admin'
        : input.rolePreset === 'read_only_auditor'
        ? 'department_staff'
        : input.hierarchyRole || (presetDef.hierarchyRole === 'super_admin' ? 'super_admin' : 'department_staff');
    const resolvedDepartments =
      input.departments && input.departments.length > 0
        ? input.departments
        : [...presetDef.departments];
    const resolvedPermissions =
      input.rolePreset === 'read_only_auditor'
        ? presetDef.permissions
        : input.permissions || presetDef.permissions;

    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail === PLATFORM_OWNER_EMAIL) {
      res.status(400).json({ error: 'Platform Owner account is immutable.' });
      return;
    }

    if (!input.password && !isDemoModeAllowed()) {
      res.status(400).json({ error: 'Explicit staff password (8+ characters) is required in production.' });
      return;
    }
    const uid = `staff-${crypto.randomUUID().slice(0, 8)}`;
    const pass =
      input.password || process.env.USEDRIGHT_STAFF_DEMO_PASSCODE || DEFAULT_DEMO_STAFF_PASSCODE;
    const synced = await getOrCreateUser({
      uid,
      email: normalizedEmail,
      name: input.fullName,
      role: 'admin',
      passwordHash: hashPasswordScrypt(pass),
      mfaEnabled: input.mfaRequired,
      emailVerified: true,
    });

    await db
      .insert(staffProfiles)
      .values({
        userUid: synced.user.uid,
        email: normalizedEmail,
        fullName: input.fullName,
        hierarchyRole: resolvedHierarchyRole,
        rolePreset: input.rolePreset,
        departments: resolvedDepartments,
        permissions: resolvedPermissions as Record<string, DepartmentPermissions>,
        isActive: true,
        mfaRequired: input.mfaRequired,
        createdBy: req.auth!.user.uid,
      })
      .onConflictDoUpdate({
        target: staffProfiles.userUid,
        set: {
          fullName: input.fullName,
          hierarchyRole: resolvedHierarchyRole,
          rolePreset: input.rolePreset,
          departments: resolvedDepartments,
          permissions: resolvedPermissions as Record<string, DepartmentPermissions>,
          isActive: true,
          mfaRequired: input.mfaRequired,
          updatedAt: new Date(),
        },
      });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile!.hierarchyRole,
      department: 'technical_platform',
      action: 'staff_account_created',
      targetType: 'staff_profile',
      targetId: synced.user.uid,
      afterState: {
        email: normalizedEmail,
        rolePreset: input.rolePreset,
        hierarchyRole: resolvedHierarchyRole,
        departments: resolvedDepartments,
      },
      reason: `Staff access (${presetDef.label}) provisioned by ${req.auth!.user.name}`,
    });

    const staff = await listAllStaffProfiles();
    res.status(201).json({ ok: true, staffProfiles: staff });
  } catch (err) {
    console.error('Create staff error:', err);
    res.status(500).json({ error: 'Unable to create staff account.' });
  }
});

const StaffPatchSchema = z.object({
  rolePreset: RolePresetEnum.optional(),
  hierarchyRole: z.enum(['super_admin', 'department_staff']).optional(),
  departments: z
    .array(
      z.enum([
        'vendor_marketplace',
        'orders_operations',
        'finance_payments',
        'support_disputes',
        'technical_platform',
      ])
    )
    .optional(),
  permissions: z.record(z.string(), DeptPermSchema).optional(),
  isActive: z.boolean().optional(),
  reason: z.string().max(400).optional(),
});

platformAdminRouter.patch('/admin/staff/:uid', requireSuperAdminOrOwner(), async (req, res) => {
  try {
    const parsed = StaffPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid staff update payload.' });
      return;
    }

    const targetUid = req.params.uid;
    const rows = await db
      .select()
      .from(staffProfiles)
      .where(eq(staffProfiles.userUid, targetUid))
      .limit(1);
    if (!rows[0]) {
      res.status(404).json({ error: 'Staff profile not found.' });
      return;
    }

    const existing = rows[0];
    if (existing.hierarchyRole === 'platform_owner') {
      res.status(403).json({ error: 'Platform Owner privileges cannot be downgraded or deactivated.' });
      return;
    }

    const body = parsed.data;
    if (
      targetUid === req.auth!.user.uid &&
      (body.permissions || body.hierarchyRole || body.rolePreset)
    ) {
      res.status(403).json({
        error: 'Forbidden: Staff accounts cannot elevate or alter their own permissions or role preset.',
      });
      return;
    }
    const nextRolePreset = (body.rolePreset || existing.rolePreset || 'operations') as AdminRolePresetId;
    const presetDefaults = body.rolePreset ? ADMIN_ROLE_PRESETS[body.rolePreset] : null;
    const nextHierarchyRole = (
      nextRolePreset === 'read_only_auditor'
        ? 'department_staff'
        : body.hierarchyRole || presetDefaults?.hierarchyRole || existing.hierarchyRole
    ) as StaffHierarchyRole;
    const nextDepartments = (
      body.departments || presetDefaults?.departments || existing.departments
    ) as DepartmentScope[];
    const nextPermissions = (
      nextRolePreset === 'read_only_auditor'
        ? ADMIN_ROLE_PRESETS.read_only_auditor.permissions
        : body.permissions || presetDefaults?.permissions || existing.permissions
    ) as Record<string, DepartmentPermissions>;
    const nextActive = body.isActive !== undefined ? body.isActive : existing.isActive;

    const isRoleElevation =
      (nextHierarchyRole === 'super_admin' && existing.hierarchyRole !== 'super_admin') ||
      (nextRolePreset === 'super_admin' && existing.rolePreset !== 'super_admin');

    if (isRoleElevation && req.auth!.staffProfile?.hierarchyRole !== 'platform_owner') {
      const thresholds = await getMakerCheckerThresholds();
      if (thresholds.alwaysRequireRoleElevations) {
        const approval = await createMakerCheckerApproval({
          actionType: 'staff_permission_change',
          department: 'technical_platform',
          targetType: 'staff_profile',
          targetId: targetUid,
          makerUid: req.auth!.user.uid,
          makerName: req.auth!.user.name,
          makerRole: req.auth!.staffProfile!.hierarchyRole,
          beforeState: {
            hierarchyRole: existing.hierarchyRole,
            rolePreset: existing.rolePreset,
            departments: existing.departments,
            isActive: existing.isActive,
          },
          afterState: {
            hierarchyRole: nextHierarchyRole,
            rolePreset: nextRolePreset,
            departments: nextDepartments,
            permissions: nextPermissions,
            isActive: nextActive,
          },
          reason: body.reason || 'Role elevation to Super Admin queued for second Checker review.',
        });
        res.status(202).json({
          ok: true,
          queuedForApproval: true,
          approval,
          message: 'Super Admin privilege elevation queued for second Checker approval.',
        });
        return;
      }
    }

    await db
      .update(staffProfiles)
      .set({
        hierarchyRole: nextHierarchyRole,
        rolePreset: nextRolePreset,
        departments: nextDepartments,
        permissions: nextPermissions,
        isActive: nextActive,
        updatedAt: new Date(),
      })
      .where(eq(staffProfiles.userUid, targetUid));

    await db
      .update(users)
      .set({
        isSuspended: !nextActive,
        restrictionStatus: nextActive ? 'active' : 'suspended',
        updatedAt: new Date(),
      })
      .where(eq(users.uid, targetUid));

    // Immediately revoke sessions if deactivated or permissions changed
    await revokeAllUserSessions(targetUid);

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile!.hierarchyRole,
      department: 'technical_platform',
      action: nextActive ? 'staff_permissions_updated' : 'staff_account_suspended',
      targetType: 'staff_profile',
      targetId: targetUid,
      beforeState: {
        hierarchyRole: existing.hierarchyRole,
        rolePreset: existing.rolePreset,
        departments: existing.departments,
        isActive: existing.isActive,
      },
      afterState: {
        hierarchyRole: nextHierarchyRole,
        rolePreset: nextRolePreset,
        departments: nextDepartments,
        isActive: nextActive,
        sessionsRevoked: true,
      },
      reason: String(body.reason || 'Staff permissions updated and active sessions revoked.'),
    });

    const staff = await listAllStaffProfiles();
    res.json({ ok: true, staffProfiles: staff });
  } catch (err) {
    console.error('Update staff error:', err);
    res.status(500).json({ error: 'Unable to update staff permissions.' });
  }
});

platformAdminRouter.post(
  '/admin/staff/:uid/revoke-sessions',
  requireSuperAdminOrOwner(),
  async (req, res) => {
    try {
      await revokeAllUserSessions(req.params.uid);
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'staff_sessions_revoked',
        targetType: 'user',
        targetId: req.params.uid,
        reason: String(req.body?.reason || 'Immediate manual session revocation triggered by Super Admin.'),
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Revoke sessions error:', err);
      res.status(500).json({ error: 'Unable to revoke sessions.' });
    }
  }
);

platformAdminRouter.get('/admin/thresholds', requireAnyStaff(), async (_req, res) => {
  const thresholds = await getMakerCheckerThresholds();
  res.json({ ok: true, thresholds });
});

platformAdminRouter.post('/admin/thresholds', requireSuperAdminOrOwner(), async (req, res) => {
  try {
    const current = await getMakerCheckerThresholds();
    const body = req.body || {};
    const next: MakerCheckerThresholds = {
      settlementReleaseNaira: Number(body.settlementReleaseNaira ?? current.settlementReleaseNaira),
      refundNaira: Number(body.refundNaira ?? current.refundNaira),
      manualAdjustmentNaira: Number(body.manualAdjustmentNaira ?? current.manualAdjustmentNaira),
      alwaysRequireForSettlement:
        body.alwaysRequireForSettlement ?? current.alwaysRequireForSettlement,
      alwaysRequireFeeChanges: body.alwaysRequireFeeChanges ?? current.alwaysRequireFeeChanges,
      alwaysRequireBankAccountChanges:
        body.alwaysRequireBankAccountChanges ?? current.alwaysRequireBankAccountChanges,
      alwaysRequireRoleElevations:
        body.alwaysRequireRoleElevations ?? current.alwaysRequireRoleElevations,
      alwaysRequireHighRiskVendorActions:
        body.alwaysRequireHighRiskVendorActions ?? current.alwaysRequireHighRiskVendorActions,
      alwaysRequirePiiSensitiveReveal:
        body.alwaysRequirePiiSensitiveReveal ?? current.alwaysRequirePiiSensitiveReveal,
      updatedBy: req.auth!.user.name,
      updatedAt: new Date().toISOString(),
    };

    await setSettingValue(
      'maker_checker_thresholds',
      next as unknown as Record<string, unknown>,
      req.auth!.user.uid
    );
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile!.hierarchyRole,
      department: 'technical_platform',
      action: 'maker_checker_thresholds_updated',
      targetType: 'platform_settings',
      targetId: 'maker_checker_thresholds',
      beforeState: current as unknown as Record<string, unknown>,
      afterState: next as unknown as Record<string, unknown>,
      reason: String(body.reason || 'Updated Maker-Checker governance thresholds'),
    });

    res.json({ ok: true, thresholds: next });
  } catch (err) {
    console.error('Update thresholds error:', err);
    res.status(500).json({ error: 'Unable to update governance thresholds.' });
  }
});

platformAdminRouter.get('/admin/audit-logs', requireAnyStaff(), async (req, res) => {
  try {
    const limit = Number(req.query.limit || 120);
    const logs = await listImmutableAuditLogs(limit);
    const isExec = isSuperAdminOrOwner(req.auth!.staffProfile);
    const depts = getAccessibleDepartments(req.auth!.staffProfile);
    res.json({
      ok: true,
      auditLogs: isExec
        ? logs
        : logs.filter((l) => depts.includes(l.department as DepartmentScope)),
    });
  } catch (err) {
    console.error('Audit log fetch error:', err);
    res.status(500).json({ error: 'Unable to fetch immutable audit logs.' });
  }
});

// ========== TECHNICAL & PLATFORM CONFIG ENDPOINTS ==========

platformAdminRouter.post(
  '/admin/config',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const next = configureAdminSettings(state, {
        brandNewEnabled: body.brandNewEnabled,
        inspectionHours: body.inspectionHours !== undefined ? Number(body.inspectionHours) : undefined,
        categories: body.categories,
        adminName: req.auth!.user.name,
      });
      await setSettingValue(
        'platform_config',
        next.platformConfig as unknown as Record<string, unknown>,
        req.auth!.user.uid
      );
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'admin_config_changed',
        targetType: 'platform_config',
        targetId: 'platform_config',
        afterState: next.platformConfig as unknown as Record<string, unknown>,
        reason: 'Platform configuration updated.',
      });
      res.json({ ok: true, platformConfig: next.platformConfig });
    } catch (err) {
      console.error('Platform config error:', err);
      res.status(500).json({ error: 'Unable to update platform configuration.' });
    }
  }
);

platformAdminRouter.post(
  '/admin/delivery-config',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const result = adminUpdateDeliveryConfig(state, {
        fixedDeliveryFee: body.fixedDeliveryFee !== undefined ? Number(body.fixedDeliveryFee) : undefined,
        freePickupEnabled: body.freePickupEnabled,
        supportedDeliveryStates: body.supportedDeliveryStates,
        estimatedDeliveryWindow: body.estimatedDeliveryWindow,
        deliveryNotes: body.deliveryNotes,
        adminName: req.auth!.user.name,
      });
      if (result.error) {
        res.status(400).json({ error: result.error });
        return;
      }
      await setSettingValue(
        'delivery_config',
        result.state.deliveryConfig as unknown as Record<string, unknown>,
        req.auth!.user.uid
      );
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'delivery_config_changed',
        targetType: 'delivery_config',
        targetId: 'delivery_config',
        afterState: result.state.deliveryConfig as unknown as Record<string, unknown>,
        reason: 'Delivery configuration updated.',
      });
      res.json({ ok: true, deliveryConfig: result.state.deliveryConfig });
    } catch (err) {
      console.error('Delivery config error:', err);
      res.status(500).json({ error: 'Unable to update delivery config.' });
    }
  }
);

platformAdminRouter.post(
  '/admin/warranty-policy',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const next = adminUpdateWarrantyConfig(state, {
        defaultDurationMonths:
          body.defaultDurationMonths !== undefined ? Number(body.defaultDurationMonths) : undefined,
        claimResponseSlaHours:
          body.claimResponseSlaHours !== undefined ? Number(body.claimResponseSlaHours) : undefined,
        coveredSummary: Array.isArray(body.coveredSummary) ? body.coveredSummary : undefined,
        excludedSummary: Array.isArray(body.excludedSummary) ? body.excludedSummary : undefined,
        adminName: req.auth!.user.name,
      });
      await setSettingValue(
        'warranty_config',
        next.warrantyConfig as unknown as Record<string, unknown>,
        req.auth!.user.uid
      );
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'warranty_config_changed',
        targetType: 'warranty_config',
        targetId: 'warranty_config',
        afterState: next.warrantyConfig as unknown as Record<string, unknown>,
        reason: 'Default warranty policy updated.',
      });
      res.json({ ok: true, warrantyConfig: next.warrantyConfig });
    } catch (err) {
      console.error('Warranty policy error:', err);
      res.status(500).json({ error: 'Unable to update warranty policy.' });
    }
  }
);

platformAdminRouter.post(
  '/admin/policies',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const next = adminSavePolicyVersion(state, {
        policyId: body.policyId,
        title: String(body.title || ''),
        slug: body.slug,
        category: body.category,
        summary: String(body.summary || ''),
        version: String(body.version || '1.0.1'),
        status: body.status || 'Published',
        effectiveDate: String(body.effectiveDate || new Date().toISOString().slice(0, 10)),
        changeSummary: String(body.changeSummary || 'Policy update'),
        requiresVendorReacceptance: Boolean(body.requiresVendorReacceptance),
        sections: Array.isArray(body.sections) ? body.sections : [],
        adminName: req.auth!.user.name,
      });
      await setSettingValue('policies', { items: next.policies || [] }, req.auth!.user.uid);
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'policy_published',
        targetType: 'policy_document',
        targetId: String(body.policyId || body.slug || 'policy'),
        afterState: { version: body.version, status: body.status },
        reason: String(body.changeSummary || 'Policy version published'),
      });
      res.json({ ok: true, policies: next.policies });
    } catch (err) {
      console.error('Policy publish error:', err);
      res.status(500).json({ error: 'Unable to publish policy version.' });
    }
  }
);

platformAdminRouter.post(
  '/admin/sweeper/run',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const result = await runMarketplaceLifecycleSweeper();
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'lifecycle_sweeper_executed',
        targetType: 'system',
        targetId: 'marketplace_sweeper',
        afterState: result as unknown as Record<string, unknown>,
        reason: 'Manual background lifecycle & expiry sweep executed.',
      });
      res.json({ ok: true, result });
    } catch (err) {
      console.error('Sweeper run error:', err);
      res.status(500).json({ error: 'Unable to run lifecycle sweeper.' });
    }
  }
);

// ========== BACKGROUND JOB QUEUE, SYSTEM READINESS & SENSITIVE ACCESS LOGS ==========

platformAdminRouter.get(
  '/admin/jobs',
  requireStaffScope('technical_platform', 'view'),
  async (req, res) => {
    try {
      const status = req.query.status ? (String(req.query.status) as JobStatus) : undefined;
      const queueName = req.query.queueName ? String(req.query.queueName) : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const [metrics, jobs] = await Promise.all([
        jobQueue.getMetrics(),
        jobQueue.listJobs({ status, queueName, limit }),
      ]);
      res.json({ ok: true, metrics, jobs });
    } catch (err) {
      console.error('Job queue list error:', err);
      res.status(500).json({ error: 'Unable to load background jobs.' });
    }
  }
);

platformAdminRouter.post(
  '/admin/jobs/run',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const queueName = req.body?.queueName ? String(req.body.queueName) : 'default';
      const limit = req.body?.limit ? Number(req.body.limit) : 10;
      const tickResult = await processJobQueueTick({
        queueName,
        workerId: `manual-${req.auth!.user.uid}`,
        limit,
      });
      const metrics = await jobQueue.getMetrics();
      res.json({ ok: true, tickResult, metrics });
    } catch (err) {
      console.error('Job queue run error:', err);
      res.status(500).json({ error: 'Unable to execute background job batch.' });
    }
  }
);

platformAdminRouter.post(
  '/admin/jobs/:id/retry',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const job = await jobQueue.retry(req.params.id);
      if (!job) {
        res.status(404).json({ error: 'Background job not found.' });
        return;
      }
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile!.hierarchyRole,
        department: 'technical_platform',
        action: 'background_job_requeued',
        targetType: 'background_job',
        targetId: job.id,
        afterState: { status: job.status, jobType: job.jobType },
        reason: String(req.body?.reason || 'Manual dead-letter / failed job retry triggered by staff.'),
      });
      res.json({ ok: true, job });
    } catch (err) {
      console.error('Job retry error:', err);
      res.status(500).json({ error: 'Unable to retry background job.' });
    }
  }
);

platformAdminRouter.get('/admin/system/readiness', requireAnyStaff(), async (req, res) => {
  try {
    const jobMetrics = await jobQueue.getMetrics();
    const verifyBachs =
      req.query.verifyBachs === '1' ? await verifyBachsCredentialsSafely() : undefined;
    res.json({
      ok: true,
      readiness: getEnvironmentReadinessSummary(),
      ...(verifyBachs ? { bachsVerification: verifyBachs } : {}),
      jobMetrics,
    });
  } catch (err) {
    console.error('System readiness error:', err);
    res.status(500).json({ error: 'Unable to load system readiness status.' });
  }
});

platformAdminRouter.post(
  '/admin/system/verify-bachs',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      const verification = await verifyBachsCredentialsSafely();
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'technical_platform',
        action: 'bachs_config_checked',
        targetType: 'system',
        targetId: 'BACHS_API_KEY',
        afterState: {
          checked: verification.checked,
          verified: verification.verified,
          statusCode: verification.statusCode ?? null,
          keyMode: verification.keyMode,
          formatValid: verification.formatValid,
          environmentPolicyValid: verification.environmentPolicyValid,
          webhookSecretConfigured: verification.webhookSecretConfigured,
        },
        reason: 'Safe non-secret Bachs SDK configuration verification performed.',
      });
      res.json({ ok: true, verification });
    } catch (err) {
      console.error('Verify Bachs config error:', err);
      res.status(500).json({ error: 'Unable to verify Bachs configuration.' });
    }
  }
);

platformAdminRouter.get(
  '/admin/audit-logs/verification-access',
  requireStaffScope('vendor_marketplace', 'viewSensitive'),
  async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const logs = await listVendorVerificationAccessLogs(limit);
      res.json({ ok: true, accessLogs: logs });
    } catch (err) {
      console.error('Verification access logs error:', err);
      res.status(500).json({ error: 'Unable to load vendor verification access logs.' });
    }
  }
);

