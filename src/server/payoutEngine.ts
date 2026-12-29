import crypto from 'node:crypto';
import { and, desc, eq, gt } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  ledgerAccounts,
  ledgerEntries,
  paymentHolds,
  payoutBatches,
  vendorBankChangeRequests,
  vendorPayoutItems,
  vendorReserves,
  vendors as vendorsTable,
} from '../db/schema.ts';
import {
  postBalancedJournal,
  SYSTEM_LEDGER_ACCOUNTS,
  vendorClearingAccountId,
} from './accounting.ts';
import type { Order, PaymentHold, VendorStorefront } from '../types/marketplace.ts';
import {
  createBachsPayout,
  createVendorPayoutDestination,
  getVendorPayoutDestination,
  resolveBachsRuntimeSettings,
  type PayoutFeeBearer,
} from './bachsClient.ts';
import { inspectBachsConfiguration, isDemoModeAllowed, resolveAppEnvironment } from './environment.ts';
import {
  appendImmutableAuditLog,
  HttpDomainError,
  loadFullMarketplaceState,
  resolveVendorOwnerUidFromState,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
  upsertVendorRecord,
} from './repository.ts';
import { emitRealtimeEvent } from './realtimeHub.ts';
import { formatNairaServer, insertNotificationIdempotent } from './wishlistNotifications.ts';
import { getLagosDateParts } from './birthdayEngine.ts';

import {
  calculateVendorServiceFeeKobo,
  fromKoboRound,
  MAX_VENDOR_FEE_NAIRA,
  MAX_VENDOR_FEE_RATE,
  MIN_VENDOR_FEE_NAIRA,
  SELLER_FEE_RATE,
  toKobo,
} from '../utils/marketplace.ts';

export const DEFAULT_VENDOR_COMMISSION_RATE = SELLER_FEE_RATE; // 0.5% default & strict max service fee
export const MAX_VENDOR_COMMISSION_RATE = MAX_VENDOR_FEE_RATE; // 0.5% strict platform cap
export const MIN_VENDOR_COMMISSION_NAIRA = MIN_VENDOR_FEE_NAIRA; // ₦500 strict vendor fee minimum
export const MAX_VENDOR_COMMISSION_CAP_NAIRA = MAX_VENDOR_FEE_NAIRA; // ₦1,800 strict vendor fee cap per sub-order
export const DEFAULT_PAYOUT_FEE_NGN = 50;

export function calculateVendorCommissionNaira(
  grossSubtotalNaira: number,
  rate: number = DEFAULT_VENDOR_COMMISSION_RATE,
  capNaira: number = MAX_VENDOR_COMMISSION_CAP_NAIRA,
  minNaira: number = MIN_VENDOR_COMMISSION_NAIRA
): number {
  if (!Number.isFinite(grossSubtotalNaira) || grossSubtotalNaira <= 0) return 0;
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return calculateVendorServiceFeeKobo({
    eligibleSubtotalKobo: toKobo(Math.round(grossSubtotalNaira)),
    rate,
    minFeeKobo: toKobo(minNaira),
    maxFeeKobo: toKobo(capNaira),
  }).feeNaira;
}

export interface ThreePartySplitPct {
  customerProcessingSharePct: number;
  vendorProcessingSharePct: number;
  urplugProcessingSharePct: number;
}

/**
 * Deterministic 3-party allocation of Bachs gateway processing fees between Customer, Vendor, and UrPlug.
 * Percentages must sum to 100%. Ensures zero rounding drift.
 */
export function allocateThreePartyBachsFeeServer(
  totalProcessingFeeNaira: number,
  split: ThreePartySplitPct
): {
  totalFeeNaira: number;
  customerShareNaira: number;
  vendorShareNaira: number;
  urplugShareNaira: number;
} {
  const totalFeeNaira = Number.isFinite(totalProcessingFeeNaira)
    ? Math.max(0, Math.round(totalProcessingFeeNaira))
    : 0;
  if (totalFeeNaira === 0) {
    return { totalFeeNaira: 0, customerShareNaira: 0, vendorShareNaira: 0, urplugShareNaira: 0 };
  }
  const customerShareNaira = Math.round((totalFeeNaira * split.customerProcessingSharePct) / 100);
  const vendorShareNaira = Math.min(
    Math.max(0, totalFeeNaira - customerShareNaira),
    Math.round((totalFeeNaira * split.vendorProcessingSharePct) / 100)
  );
  const urplugShareNaira = Math.max(0, totalFeeNaira - customerShareNaira - vendorShareNaira);
  return { totalFeeNaira, customerShareNaira, vendorShareNaira, urplugShareNaira };
}

/**
 * @deprecated Use allocateThreePartyBachsFeeServer with explicit Super Admin configured split.
 * Kept for backwards compatibility in isolated legacy test helpers.
 */
export function splitGatewayProcessingFee5050(totalProcessingFeeNaira: number): {
  totalFeeNaira: number;
  platformShareNaira: number;
  vendorShareNaira: number;
} {
  const res = allocateThreePartyBachsFeeServer(totalProcessingFeeNaira, {
    customerProcessingSharePct: 0,
    vendorProcessingSharePct: 50,
    urplugProcessingSharePct: 50,
  });
  return {
    totalFeeNaira: res.totalFeeNaira,
    platformShareNaira: res.urplugShareNaira,
    vendorShareNaira: res.vendorShareNaira,
  };
}

export function resolvePayoutFeeSplit(
  payoutFeeNaira: number = DEFAULT_PAYOUT_FEE_NGN,
  bearer: PayoutFeeBearer = 'vendor'
): {
  totalFeeNaira: number;
  vendorShareNaira: number;
  platformShareNaira: number;
} {
  const totalFeeNaira = Number.isFinite(payoutFeeNaira)
    ? Math.max(0, Math.round(payoutFeeNaira))
    : DEFAULT_PAYOUT_FEE_NGN;
  if (bearer === 'platform') {
    return { totalFeeNaira, vendorShareNaira: 0, platformShareNaira: totalFeeNaira };
  }
  if (bearer === 'shared') {
    const vendorShareNaira = Math.round(totalFeeNaira / 2);
    return {
      totalFeeNaira,
      vendorShareNaira,
      platformShareNaira: totalFeeNaira - vendorShareNaira,
    };
  }
  return { totalFeeNaira, vendorShareNaira: totalFeeNaira, platformShareNaira: 0 };
}

export function isPaymentHoldEligibleForDailyPayout(
  hold: Pick<
    PaymentHold,
    'status' | 'isDisputed' | 'inspectionExpiresAt' | 'releaseEligibleAt'
  > & { disputePaused?: boolean },
  order?: Pick<
    Order,
    'fulfillmentStatus' | 'buyerConfirmedReceipt' | 'deliveryCodeUsedAt' | 'disputePaused' | 'inspectionExpiresAt'
  > | null,
  now: Date = new Date()
): { eligible: boolean; reason: string } {
  if (hold.status === 'Settled' || hold.status === 'Refunded') {
    return { eligible: false, reason: `Hold is already ${hold.status}.` };
  }
  if (hold.status === 'Payout Processing') {
    return { eligible: false, reason: 'Payout is currently processing with Bachs.' };
  }
  if (hold.isDisputed || hold.disputePaused || order?.disputePaused || hold.status === 'Dispute Opened') {
    return { eligible: false, reason: 'Frozen due to active buyer dispute or admin hold.' };
  }

  const deliveryConfirmed = Boolean(
    order?.buyerConfirmedReceipt ||
      order?.deliveryCodeUsedAt ||
      order?.fulfillmentStatus === 'Completed' ||
      hold.status === 'Payment Approved for Release'
  );
  if (!deliveryConfirmed) {
    return { eligible: false, reason: 'Awaiting verified buyer delivery confirmation / PIN check.' };
  }

  const expIso = hold.releaseEligibleAt || hold.inspectionExpiresAt || order?.inspectionExpiresAt;
  if (expIso) {
    const expMs = new Date(expIso).getTime();
    if (Number.isFinite(expMs) && expMs > now.getTime()) {
      return {
        eligible: false,
        reason: `24-hour inspection window expires at ${new Date(expIso).toISOString()}.`,
      };
    }
  } else if (hold.status !== 'Payment Approved for Release') {
    return {
      eligible: false,
      reason: 'Inspection window timer has not started yet.',
    };
  }

  return { eligible: true, reason: 'Delivery confirmed and 24-hour inspection period elapsed.' };
}

export interface SettlementReserveInput {
  id: string;
  reserveType: 'rolling' | 'fixed_hold' | 'negative_liability' | string;
  remainingNaira: number;
  releaseAt?: string | Date | null;
}

export interface SettlementHoldInput {
  id: string;
  grossAmount: number;
  vendorFee: number;
  vendorProcessingShareNaira?: number;
  baseNetVendorPayout: number;
}

export function computeVendorBatchSettlementMath(params: {
  holds: SettlementHoldInput[];
  activeReserves: SettlementReserveInput[];
  payoutFeeNaira?: number;
  payoutFeeBearer?: PayoutFeeBearer;
  now?: Date;
}): {
  grossAmountNaira: number;
  commissionNaira: number;
  processingShareNaira: number;
  availableBeforeReservesNaira: number;
  negativeOffsetNaira: number;
  reserveDeductedNaira: number;
  payoutFeeVendorNaira: number;
  payoutFeePlatformNaira: number;
  netPayoutNaira: number;
  remainingNegativeCarryoverNaira: number;
  reserveApplications: Array<{
    reserveId: string;
    appliedNaira: number;
    newRemainingNaira: number;
    nextStatus: 'active' | 'offset' | 'released';
  }>;
} {
  const now = params.now || new Date();
  const grossKobo = params.holds.reduce(
    (sum, h) => sum + toKobo(Math.max(0, Math.round(h.grossAmount))),
    0
  );
  const commissionKobo = params.holds.reduce(
    (sum, h) => sum + toKobo(Math.max(0, Math.round(h.vendorFee))),
    0
  );
  const processingShareKobo = params.holds.reduce(
    (sum, h) => sum + toKobo(Math.max(0, Math.round(h.vendorProcessingShareNaira ?? 0))),
    0
  );
  const baseNetKobo = params.holds.reduce(
    (sum, h) => sum + toKobo(Math.max(0, Math.round(h.baseNetVendorPayout))),
    0
  );
  const grossAmountNaira = fromKoboRound(grossKobo);
  const commissionNaira = fromKoboRound(commissionKobo);
  const processingShareNaira = fromKoboRound(processingShareKobo);
  const availableBeforeReservesNaira = fromKoboRound(Math.max(0, baseNetKobo - processingShareKobo));

  let remainingPool = availableBeforeReservesNaira;
  let negativeOffsetNaira = 0;
  let reserveDeductedNaira = 0;
  let remainingNegativeCarryoverNaira = 0;
  const reserveApplications: Array<{
    reserveId: string;
    appliedNaira: number;
    newRemainingNaira: number;
    nextStatus: 'active' | 'offset' | 'released';
  }> = [];

  // 1. Offset negative-balance liabilities (e.g., post-payout refunds/chargebacks) first
  for (const res of params.activeReserves) {
    if (res.reserveType !== 'negative_liability') continue;
    const owed = Math.max(0, Math.round(res.remainingNaira));
    if (owed <= 0) continue;
    const applied = Math.min(remainingPool, owed);
    const left = owed - applied;
    remainingPool -= applied;
    negativeOffsetNaira += applied;
    remainingNegativeCarryoverNaira += left;
    reserveApplications.push({
      reserveId: res.id,
      appliedNaira: applied,
      newRemainingNaira: left,
      nextStatus: left === 0 ? 'offset' : 'active',
    });
  }

  // 2. Apply active rolling / fixed reserve holds whose releaseAt is in the future (or null)
  for (const res of params.activeReserves) {
    if (res.reserveType === 'negative_liability') continue;
    const holdAmt = Math.max(0, Math.round(res.remainingNaira));
    if (holdAmt <= 0) continue;
    if (res.releaseAt && new Date(res.releaseAt).getTime() <= now.getTime()) {
      reserveApplications.push({
        reserveId: res.id,
        appliedNaira: 0,
        newRemainingNaira: 0,
        nextStatus: 'released',
      });
      continue;
    }
    const applied = Math.min(remainingPool, holdAmt);
    const left = holdAmt - applied;
    remainingPool -= applied;
    reserveDeductedNaira += applied;
    reserveApplications.push({
      reserveId: res.id,
      appliedNaira: applied,
      newRemainingNaira: left,
      nextStatus: left === 0 ? 'offset' : 'active',
    });
  }

  const feeSplit = resolvePayoutFeeSplit(
    params.payoutFeeNaira ?? DEFAULT_PAYOUT_FEE_NGN,
    params.payoutFeeBearer ?? 'vendor'
  );
  const vendorFeeCharge =
    remainingPool > feeSplit.vendorShareNaira ? feeSplit.vendorShareNaira : 0;
  const netPayoutNaira = Math.max(0, remainingPool - vendorFeeCharge);

  return {
    grossAmountNaira,
    commissionNaira,
    processingShareNaira,
    availableBeforeReservesNaira,
    negativeOffsetNaira,
    reserveDeductedNaira,
    payoutFeeVendorNaira: vendorFeeCharge,
    payoutFeePlatformNaira: remainingPool > 0 ? feeSplit.platformShareNaira : 0,
    netPayoutNaira,
    remainingNegativeCarryoverNaira,
    reserveApplications,
  };
}

export async function listVendorReserves(vendorId?: string) {
  const rows = vendorId
    ? await db
        .select()
        .from(vendorReserves)
        .where(eq(vendorReserves.vendorId, vendorId))
        .orderBy(desc(vendorReserves.createdAt))
    : await db.select().from(vendorReserves).orderBy(desc(vendorReserves.createdAt));

  return rows.map((r) => ({
    ...r,
    releaseAt: r.releaseAt ? r.releaseAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createVendorReserve(params: {
  vendorId: string;
  reserveType: 'rolling' | 'fixed_hold' | 'negative_liability';
  amountNaira: number;
  reason: string;
  releaseAt?: string | null;
  createdByUid: string;
}) {
  const amount = Math.max(0, Math.round(params.amountNaira));
  const id = `vres-${params.vendorId}-${Date.now()}-${crypto.randomInt(100, 999)}`;
  const [inserted] = await db
    .insert(vendorReserves)
    .values({
      id,
      vendorId: params.vendorId,
      reserveType: params.reserveType,
      amountNaira: amount,
      remainingNaira: amount,
      reason: params.reason,
      status: 'active',
      releaseAt: params.releaseAt ? new Date(params.releaseAt) : null,
      createdByUid: params.createdByUid,
    })
    .returning();

  const allActive = await db
    .select()
    .from(vendorReserves)
    .where(eq(vendorReserves.vendorId, params.vendorId));
  const totalActive = allActive
    .filter((r) => r.status === 'active')
    .reduce((sum, r) => sum + Math.max(0, r.remainingNaira), 0);
  await db
    .update(vendorsTable)
    .set({ reserveBalanceNaira: totalActive, updatedAt: new Date() })
    .where(eq(vendorsTable.id, params.vendorId));

  return {
    ...inserted,
    releaseAt: inserted.releaseAt ? inserted.releaseAt.toISOString() : null,
    createdAt: inserted.createdAt.toISOString(),
    updatedAt: inserted.updatedAt.toISOString(),
  };
}

export async function releaseVendorReserve(params: {
  reserveId: string;
  actorUid: string;
  reason: string;
}) {
  const existing = await db
    .select()
    .from(vendorReserves)
    .where(eq(vendorReserves.id, params.reserveId))
    .limit(1);
  if (!existing[0]) return null;

  const [updated] = await db
    .update(vendorReserves)
    .set({
      status: 'released',
      remainingNaira: 0,
      updatedAt: new Date(),
    })
    .where(eq(vendorReserves.id, params.reserveId))
    .returning();

  const allActive = await db
    .select()
    .from(vendorReserves)
    .where(eq(vendorReserves.vendorId, existing[0].vendorId));
  const totalActive = allActive
    .filter((r) => r.status === 'active')
    .reduce((sum, r) => sum + Math.max(0, r.remainingNaira), 0);
  await db
    .update(vendorsTable)
    .set({ reserveBalanceNaira: totalActive, updatedAt: new Date() })
    .where(eq(vendorsTable.id, existing[0].vendorId));

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: 'staff',
    department: 'finance_payments',
    action: 'vendor_reserve_released',
    targetType: 'vendor_reserve',
    targetId: params.reserveId,
    beforeState: { remainingNaira: existing[0].remainingNaira, status: existing[0].status },
    afterState: { remainingNaira: 0, status: 'released' },
    reason: params.reason,
  });

  return {
    ...updated,
    releaseAt: updated.releaseAt ? updated.releaseAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function recordNegativeLiabilityForRefund(params: {
  vendorId: string;
  orderId: string;
  amountNaira: number;
  reason: string;
  actorUid: string;
}) {
  return createVendorReserve({
    vendorId: params.vendorId,
    reserveType: 'negative_liability',
    amountNaira: params.amountNaira,
    reason: `Refund offset for order ${params.orderId}: ${params.reason}`,
    createdByUid: params.actorUid,
  });
}

export async function listPayoutBatches(limit = 30) {
  const batches = await db
    .select()
    .from(payoutBatches)
    .orderBy(desc(payoutBatches.createdAt))
    .limit(limit);
  const items = await db
    .select()
    .from(vendorPayoutItems)
    .orderBy(desc(vendorPayoutItems.createdAt))
    .limit(limit * 10);

  return batches.map((b) => ({
    ...b,
    createdAt: b.createdAt.toISOString(),
    completedAt: b.completedAt ? b.completedAt.toISOString() : null,
    items: items
      .filter((i) => i.batchId === b.id)
      .map((i) => ({
        ...i,
        createdAt: i.createdAt.toISOString(),
        updatedAt: i.updatedAt.toISOString(),
      })),
  }));
}

export async function getVendorPayoutSummary(vendorId: string) {
  const [reserves, items, settings] = await Promise.all([
    listVendorReserves(vendorId),
    db
      .select()
      .from(vendorPayoutItems)
      .where(eq(vendorPayoutItems.vendorId, vendorId))
      .orderBy(desc(vendorPayoutItems.createdAt))
      .limit(30),
    Promise.resolve(resolveBachsRuntimeSettings()),
  ]);

  const activeReserveNaira = reserves
    .filter((r) => r.status === 'active' && r.reserveType !== 'negative_liability')
    .reduce((sum, r) => sum + Math.max(0, r.remainingNaira), 0);
  const negativeLiabilityNaira = reserves
    .filter((r) => r.status === 'active' && r.reserveType === 'negative_liability')
    .reduce((sum, r) => sum + Math.max(0, r.remainingNaira), 0);

  return {
    payoutSchedule: 'Daily automated batch (after delivery confirmation + 24h inspection)',
    payoutFeeNaira: settings.payoutFeeNaira,
    payoutFeeBearer: settings.payoutFeeBearer,
    processingFeePolicy:
      'Configurable 3-party Bachs processing fee allocation (Customer + Vendor + UrPlug = 100%)',
    activeReserveNaira,
    negativeLiabilityNaira,
    reserves,
    payoutItems: items.map((i) => ({
      ...i,
      createdAt: i.createdAt.toISOString(),
      updatedAt: i.updatedAt.toISOString(),
    })),
  };
}

const PAYOUT_BATCH_ADVISORY_LOCK_KEY = 94827163;

async function applyVendorReserveOffsetsAndClearLedger(params: {
  batchId: string;
  batchDate: string;
  vendorId: string;
  bachsPayoutId: string | null;
  holds: Array<{ hold: PaymentHold; order?: Order; isDemo: boolean }>;
  reserveApplications: Array<{
    reserveId: string;
    appliedNaira: number;
    newRemainingNaira: number;
    nextStatus: 'active' | 'offset' | 'released';
  }>;
  netPayoutNaira: number;
  payoutFeeVendorNaira: number;
  payoutFeeBearer: PayoutFeeBearer;
  hasDemoOnly: boolean;
  vendorsList: VendorStorefront[];
  notificationTitle?: string;
}) {
  const appEnv = resolveAppEnvironment();

  for (const resApp of params.reserveApplications) {
    await db
      .update(vendorReserves)
      .set({
        remainingNaira: resApp.newRemainingNaira,
        status: resApp.nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(vendorReserves.id, resApp.reserveId));
  }
  if (params.reserveApplications.length > 0) {
    const refreshedReserves = await db
      .select()
      .from(vendorReserves)
      .where(eq(vendorReserves.vendorId, params.vendorId));
    const totalRemaining = refreshedReserves
      .filter((r) => r.status === 'active')
      .reduce((s, r) => s + Math.max(0, r.remainingNaira), 0);
    await db
      .update(vendorsTable)
      .set({ reserveBalanceNaira: totalRemaining, updatedAt: new Date() })
      .where(eq(vendorsTable.id, params.vendorId));
  }

  const vendorAcctId = `vendor-clearing-${params.vendorId}`;
  await db
    .insert(ledgerAccounts)
    .values({
      id: vendorAcctId,
      accountCode: `UR-VND-${params.vendorId.toUpperCase()}`,
      accountType: 'vendor_clearing',
      ownerType: 'vendor',
      ownerId: params.vendorId,
      currency: 'NGN',
    })
    .onConflictDoNothing();

  for (const { hold, order, isDemo } of params.holds) {
    const nextHold: PaymentHold = {
      ...hold,
      status: 'Settled',
      payoutBatchId: params.batchId,
      bachsPayoutId: params.bachsPayoutId,
      payoutFeeNaira: params.payoutFeeVendorNaira,
      payoutFeeBearer: params.payoutFeeBearer,
      remainingSeconds: 0,
      remainingInspectionSeconds: 0,
    };
    await upsertPaymentHoldRecord(nextHold);
    if (order) {
      await upsertOrderRecord({
        ...order,
        payoutStatus: 'Settled',
        paymentReleasedAt: new Date().toISOString(),
      });
    }

    const settleAmt = Math.round(hold.netVendorPayout);
    if (settleAmt > 0) {
      await postBalancedJournal({
        journalId: `jrn-bsettle-${params.batchId}-${hold.id}`,
        transactionRef: params.bachsPayoutId || `BATCH-${params.batchId}`,
        journalType: 'vendor_settlement',
        orderId: hold.orderId,
        parentOrderId: order?.parentOrderId || null,
        description: `Daily Bachs batch settlement (${params.batchDate}) for ${hold.orderNumber}`,
        isDemo,
        metadata: {
          batchId: params.batchId,
          bachsPayoutId: params.bachsPayoutId,
          vendorShareProcessingFee: hold.vendorProcessingShareNaira ?? 0,
          payoutFeeVendorNaira: params.payoutFeeVendorNaira,
        },
        lines: [
          {
            id: `le-bsettle-${params.batchId}-${hold.id}`,
            accountId: vendorClearingAccountId(params.vendorId),
            entryType: 'debit',
            category: 'vendor_settlement',
            amountNaira: settleAmt,
            description: `Daily Bachs batch settlement (${params.batchDate}) for ${hold.orderNumber}`,
          },
          {
            id: `le-bsettle-cr-${params.batchId}-${hold.id}`,
            accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
            entryType: 'credit',
            category: 'gateway_clearing',
            amountNaira: settleAmt,
            description: `Gateway clearing outflow for vendor settlement ${hold.orderNumber}`,
          },
        ],
      });
    }
  }

  const vendorOwnerUid = resolveVendorOwnerUidFromState(
    params.vendorId,
    params.vendorsList as any
  );
  await insertNotificationIdempotent({
    recipientUid: vendorOwnerUid,
    recipientRole: 'vendor',
    title: params.notificationTitle || `Daily Bachs Payout Disbursed (${params.batchDate})`,
    message: `${formatNairaServer(params.netPayoutNaira)} across ${params.holds.length} order(s) settled via Bachs${
      params.hasDemoOnly ? ' (Isolated Demo Batch)' : ''
    }.`,
    type: 'order',
    category: 'order',
    vendorId: params.vendorId,
    actionLabel: 'View Ledger',
    dedupKey: `batch-settle-${params.batchId}-${params.vendorId}`,
  });

  emitRealtimeEvent({
    eventType: 'order.updated',
    vendorIds: [params.vendorId],
    adminStaff: true,
    payload: {
      batchId: params.batchId,
      vendorId: params.vendorId,
      netPayoutNaira: params.netPayoutNaira,
      status: 'Settled',
    },
  });
}

async function executeDailyVendorPayoutBatchUnlocked(params: {
  batchDate?: string;
  triggeredByUid: string;
  dryRun?: boolean;
  includeDemo?: boolean;
  vendorIdFilter?: string;
  notes?: string;
}) {
  const lagos = getLagosDateParts();
  const batchDate = params.batchDate || lagos.isoDate;
  const now = new Date();
  const appEnv = resolveAppEnvironment();
  const bachsSettings = resolveBachsRuntimeSettings();
  const bachsConfig = inspectBachsConfiguration();
  const demoAllowed = isDemoModeAllowed();
  const includeDemo = params.includeDemo ?? demoAllowed;

  const state = await loadFullMarketplaceState();
  const [allDbReserves, dbHoldRows] = await Promise.all([
    db.select().from(vendorReserves).where(eq(vendorReserves.status, 'active')),
    db.select().from(paymentHolds),
  ]);
  const dbHoldMap = new Map(dbHoldRows.map((r) => [r.id, r]));

  const eligibleByVendor = new Map<
    string,
    {
      vendor: VendorStorefront;
      holds: Array<{ hold: PaymentHold; order?: Order; isDemo: boolean }>;
    }
  >();

  for (const hold of state.paymentHolds) {
    if (params.vendorIdFilter && hold.vendorId !== params.vendorIdFilter) continue;
    const dbRow = dbHoldMap.get(hold.id);
    const isDemo = Boolean(dbRow?.isDemo || hold.orderNumber?.includes('DEMO') || false);
    const order = state.orders.find((o) => o.id === hold.orderId);
    const orderIsDemo = Boolean(order?.isDemoTransaction || isDemo);
    if (orderIsDemo && !includeDemo) continue;
    if (orderIsDemo && !demoAllowed) continue;

    const eligibility = isPaymentHoldEligibleForDailyPayout(
      {
        ...hold,
        disputePaused: Boolean(dbRow?.disputePaused || order?.disputePaused),
      },
      order,
      now
    );
    if (!eligibility.eligible) continue;

    const vendor = state.vendors.find((v) => v.id === hold.vendorId);
    if (!vendor) continue;
    const bucket = eligibleByVendor.get(vendor.id) || { vendor, holds: [] };
    bucket.holds.push({ hold, order, isDemo: orderIsDemo });
    eligibleByVendor.set(vendor.id, bucket);
  }

  const vendorPlans = Array.from(eligibleByVendor.entries()).map(([vendorId, group]) => {
    const activeReserves = allDbReserves.filter((r) => r.vendorId === vendorId);
    const holdInputs: SettlementHoldInput[] = group.holds.map(({ hold }) => {
      const dbRow = dbHoldMap.get(hold.id);
      const processingShare = Number(
        dbRow?.vendorProcessingShareNaira ?? hold.vendorProcessingShareNaira ?? 0
      );
      return {
        id: hold.id,
        grossAmount: hold.grossAmount,
        vendorFee: hold.platformFeeVendor ?? hold.vendor_platform_service_fee ?? dbRow?.vendorFee ?? 0,
        vendorProcessingShareNaira: processingShare,
        baseNetVendorPayout: hold.netVendorPayout,
      };
    });
    const math = computeVendorBatchSettlementMath({
      holds: holdInputs,
      activeReserves,
      payoutFeeNaira: bachsSettings.payoutFeeNaira,
      payoutFeeBearer: bachsSettings.payoutFeeBearer,
      now,
    });
    return {
      vendor: group.vendor,
      holds: group.holds,
      math,
      hasDemoOnly: group.holds.every((h) => h.isDemo),
    };
  });

  if (params.dryRun) {
    return {
      dryRun: true,
      batchDate,
      eligibleVendorsCount: vendorPlans.length,
      eligibleOrdersCount: vendorPlans.reduce((s, p) => s + p.holds.length, 0),
      totalGrossNaira: vendorPlans.reduce((s, p) => s + p.math.grossAmountNaira, 0),
      totalNetPayoutNaira: vendorPlans.reduce((s, p) => s + p.math.netPayoutNaira, 0),
      plans: vendorPlans.map((p) => ({
        vendorId: p.vendor.id,
        vendorName: p.vendor.name,
        holdsCount: p.holds.length,
        ...p.math,
        demoIsolated: p.hasDemoOnly,
        bachsPayoutDestinationId: p.vendor.bachsPayoutDestinationId || null,
      })),
    };
  }

  const batchId = `pbatch-${batchDate}-${crypto.randomUUID().slice(0, 8)}`;
  const [batchRow] = await db
    .insert(payoutBatches)
    .values({
      id: batchId,
      batchDate,
      status: 'processing',
      totalOrdersCount: vendorPlans.reduce((s, p) => s + p.holds.length, 0),
      totalGrossNaira: vendorPlans.reduce((s, p) => s + p.math.grossAmountNaira, 0),
      totalPayoutNaira: 0,
      totalPayoutFeeNaira: 0,
      triggeredByUid: params.triggeredByUid,
      notes:
        params.notes ||
        `Daily UrPlug vendor payout batch (${batchDate}) via Bachs settlement pipeline.`,
      isDemo: vendorPlans.length > 0 && vendorPlans.every((p) => p.hasDemoOnly),
      environment: appEnv,
    })
    .returning();

  let paidPayoutTotal = 0;
  let paidFeeTotal = 0;
  let submittedCount = 0;
  let failedCount = 0;
  const itemResults: Array<Record<string, unknown>> = [];

  const activeBankCoolingOffRows = await db
    .select({
      vendorId: vendorBankChangeRequests.vendorId,
      coolingOffEndsAt: vendorBankChangeRequests.coolingOffEndsAt,
    })
    .from(vendorBankChangeRequests)
    .where(
      and(
        eq(vendorBankChangeRequests.status, 'cooling_off'),
        gt(vendorBankChangeRequests.coolingOffEndsAt, now)
      )
    );
  const coolingOffByVendor = new Map<string, Date>();
  for (const row of activeBankCoolingOffRows) {
    coolingOffByVendor.set(row.vendorId, row.coolingOffEndsAt);
  }

  for (const plan of vendorPlans) {
    const itemId = `vpitem-${batchId}-${plan.vendor.id}`;
    const idemKey = `payout-batch-${batchId}-${plan.vendor.id}`;
    const reserveSnapshot = {
      capturedAt: now.toISOString(),
      grossAmountNaira: plan.math.grossAmountNaira,
      commissionNaira: plan.math.commissionNaira,
      processingShareNaira: plan.math.processingShareNaira,
      payoutFeeVendorNaira: plan.math.payoutFeeVendorNaira,
      reserveDeductedNaira: plan.math.reserveDeductedNaira,
      negativeOffsetNaira: plan.math.negativeOffsetNaira,
      netPayoutNaira: plan.math.netPayoutNaira,
      bankAccountLast4: plan.vendor.payoutBankAccount?.accountNumber
        ? plan.vendor.payoutBankAccount.accountNumber.slice(-4)
        : null,
      reserveApplications: plan.math.reserveApplications,
    };
    let status: 'paid' | 'payout_submitted' | 'failed' = 'paid';
    let failureReason: string | null = null;
    let bachsPayoutId: string | null = null;

    const coolingOffUntil = coolingOffByVendor.get(plan.vendor.id);
    if (coolingOffUntil) {
      status = 'failed';
      failureReason = `Payout blocked during payout bank change cooling-off period until ${coolingOffUntil.toISOString()}.`;
    } else if (plan.math.netPayoutNaira <= 0) {
      status = 'paid';
    } else if (plan.hasDemoOnly) {
      // Strictly isolated demo settlement
      bachsPayoutId = `demo-payout-${crypto.randomUUID().slice(0, 10)}`;
      status = 'paid';
    } else if (!bachsConfig.usableForCurrentEnvironment) {
      status = 'failed';
      failureReason =
        bachsConfig.reason ||
        'Bachs gateway key is not configured for live/sandbox disbursement.';
    } else {
      let destinationId = plan.vendor.bachsPayoutDestinationId || null;
      const bank = plan.vendor.payoutBankAccount;
      if (!destinationId && bank?.verified && bank.accountNumber && bank.bankCode) {
        try {
          const dest = await createVendorPayoutDestination({
            vendorId: plan.vendor.id,
            vendorName: plan.vendor.name,
            accountNumber: bank.accountNumber,
            bankCode: bank.bankCode,
            accountName: bank.accountName,
            bankName: bank.bankName,
          });
          destinationId = dest.id;
          await upsertVendorRecord({
            ...plan.vendor,
            bachsPayoutDestinationId: dest.id,
            bachsOnboardingStatus: dest.is_usable ? 'enabled' : 'pending',
            bachsPayoutsEnabled: Boolean(dest.is_usable),
          });
        } catch (destErr) {
          failureReason = `Unable to create Bachs payout destination: ${(destErr as Error).message}`;
        }
      }

      if (!destinationId) {
        status = 'failed';
        failureReason =
          failureReason ||
          'Vendor does not have a verified Bachs bank payout destination on file.';
      } else {
        try {
          const destInfo = await getVendorPayoutDestination(destinationId).catch(() => null);
          if (destInfo && destInfo.is_usable === false) {
            status = 'failed';
            failureReason = `Bachs payout destination ${destinationId} status is ${destInfo.status} (not usable yet).`;
          } else {
            const payout = await createBachsPayout({
              destinationId,
              amountNaira: plan.math.netPayoutNaira,
              reference: `UR-PO-${batchDate}-${plan.vendor.id}-${crypto.randomInt(100, 999)}`,
              idempotencyKey: idemKey,
              metadata: {
                batchId,
                vendorId: plan.vendor.id,
                holdsCount: plan.holds.length,
              },
            });
            bachsPayoutId = payout.id;
            status = payout.status === 'completed' ? 'paid' : 'payout_submitted';
          }
        } catch (payoutErr) {
          status = 'failed';
          failureReason = `Bachs payout API error: ${(payoutErr as Error).message}`;
        }
      }
    }

    await db.insert(vendorPayoutItems).values({
      id: itemId,
      batchId,
      vendorId: plan.vendor.id,
      bachsAccountId: plan.vendor.bachsAccountId || null,
      bachsPayoutId,
      holdIds: plan.holds.map((h) => h.hold.id),
      grossAmountNaira: plan.math.grossAmountNaira,
      commissionNaira: plan.math.commissionNaira,
      processingShareNaira: plan.math.processingShareNaira,
      payoutFeeNaira: plan.math.payoutFeeVendorNaira,
      reserveDeductedNaira: plan.math.reserveDeductedNaira,
      negativeOffsetNaira: plan.math.negativeOffsetNaira,
      reserveSnapshotJson: reserveSnapshot,
      netPayoutNaira: plan.math.netPayoutNaira,
      status,
      failureReason,
      idempotencyKey: idemKey,
    });

    if (status === 'failed') {
      failedCount += 1;
    } else if (status === 'payout_submitted') {
      // In-flight disbursement: lock holds as 'Payout Processing' so concurrent batches skip them,
      // but defer marking 'Settled', reserve depletion, and vendor_settlement ledger entries until payout.completed webhook.
      submittedCount += 1;
      for (const { hold, order } of plan.holds) {
        await upsertPaymentHoldRecord({
          ...hold,
          status: 'Payout Processing',
          payoutBatchId: batchId,
          bachsPayoutId,
          payoutFeeNaira: plan.math.payoutFeeVendorNaira,
          payoutFeeBearer: bachsSettings.payoutFeeBearer,
        });
        if (order) {
          await upsertOrderRecord({
            ...order,
            payoutStatus: 'Processing',
          });
        }
      }
      emitRealtimeEvent({
        eventType: 'order.updated',
        vendorIds: [plan.vendor.id],
        adminStaff: true,
        payload: {
          batchId,
          vendorId: plan.vendor.id,
          netPayoutNaira: plan.math.netPayoutNaira,
          status: 'Payout Processing',
        },
      });
    } else {
      paidPayoutTotal += plan.math.netPayoutNaira;
      paidFeeTotal += plan.math.payoutFeeVendorNaira;
      await applyVendorReserveOffsetsAndClearLedger({
        batchId,
        batchDate,
        vendorId: plan.vendor.id,
        bachsPayoutId,
        holds: plan.holds,
        reserveApplications: plan.math.reserveApplications,
        netPayoutNaira: plan.math.netPayoutNaira,
        payoutFeeVendorNaira: plan.math.payoutFeeVendorNaira,
        payoutFeeBearer: bachsSettings.payoutFeeBearer,
        hasDemoOnly: plan.hasDemoOnly,
        vendorsList: state.vendors,
      });
    }

    itemResults.push({
      vendorId: plan.vendor.id,
      vendorName: plan.vendor.name,
      status,
      failureReason,
      bachsPayoutId,
      holdsCount: plan.holds.length,
      ...plan.math,
    });
  }

  const finalStatus =
    vendorPlans.length === 0
      ? 'completed'
      : failedCount === vendorPlans.length
      ? 'failed'
      : submittedCount > 0 && failedCount === 0
      ? 'processing'
      : failedCount === 0
      ? 'completed'
      : 'partial_failed';

  await db
    .update(payoutBatches)
    .set({
      status: finalStatus,
      totalPayoutNaira: paidPayoutTotal,
      totalPayoutFeeNaira: paidFeeTotal,
      completedAt: finalStatus === 'processing' ? null : new Date(),
    })
    .where(eq(payoutBatches.id, batchId));

  await appendImmutableAuditLog({
    actorId: params.triggeredByUid,
    actorRole: params.triggeredByUid === 'system' ? 'system' : 'staff',
    actorType: params.triggeredByUid === 'system' ? 'system' : 'staff',
    department: 'finance_payments',
    action: 'daily_payout_batch_executed',
    targetType: 'payout_batch',
    targetId: batchId,
    afterState: {
      batchDate,
      status: finalStatus,
      totalOrdersCount: batchRow.totalOrdersCount,
      totalPayoutNaira: paidPayoutTotal,
      submittedCount,
      failedCount,
    },
    reason: params.notes || `Daily Bachs vendor payout batch executed for ${batchDate}.`,
  });

  return {
    dryRun: false,
    batchId,
    batchDate,
    status: finalStatus,
    totalOrdersCount: batchRow.totalOrdersCount,
    totalPayoutNaira: paidPayoutTotal,
    totalPayoutFeeNaira: paidFeeTotal,
    submittedCount,
    failedCount,
    items: itemResults,
  };
}

export async function runDailyVendorPayoutBatch(params: {
  batchDate?: string;
  triggeredByUid: string;
  dryRun?: boolean;
  includeDemo?: boolean;
  vendorIdFilter?: string;
  notes?: string;
}) {
  if (params.dryRun) {
    return executeDailyVendorPayoutBatchUnlocked(params);
  }

  const client = await pool.connect();
  let lockAcquired = false;
  try {
    const lockRes = await client.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(${PAYOUT_BATCH_ADVISORY_LOCK_KEY}) AS locked`
    );
    lockAcquired = Boolean(lockRes.rows[0]?.locked);
    if (!lockAcquired) {
      throw new HttpDomainError(
        409,
        'Another daily Bachs payout batch is currently running. Concurrent payout execution was blocked to prevent double disbursement.'
      );
    }
    return await executeDailyVendorPayoutBatchUnlocked(params);
  } finally {
    if (lockAcquired) {
      await client
        .query(`SELECT pg_advisory_unlock(${PAYOUT_BATCH_ADVISORY_LOCK_KEY})`)
        .catch(() => {});
    }
    client.release();
  }
}

export async function finalizeBachsPayoutWebhook(params: {
  payoutId: string;
  outcome: 'paid' | 'failed';
  failureReason?: string | null;
}): Promise<{ updated: number; outcome: 'paid' | 'failed' }> {
  const lockClient = await pool.connect();
  let lockAcquired = false;
  try {
    await lockClient.query(`SELECT pg_advisory_lock(${PAYOUT_BATCH_ADVISORY_LOCK_KEY})`);
    lockAcquired = true;
    return await finalizeBachsPayoutWebhookLocked(params);
  } finally {
    if (lockAcquired) {
      await lockClient
        .query(`SELECT pg_advisory_unlock(${PAYOUT_BATCH_ADVISORY_LOCK_KEY})`)
        .catch(() => {});
    }
    lockClient.release();
  }
}

async function finalizeBachsPayoutWebhookLocked(params: {
  payoutId: string;
  outcome: 'paid' | 'failed';
  failureReason?: string | null;
}): Promise<{ updated: number; outcome: 'paid' | 'failed' }> {
  const items = await db
    .select()
    .from(vendorPayoutItems)
    .where(eq(vendorPayoutItems.bachsPayoutId, params.payoutId));

  if (items.length === 0) {
    return { updated: 0, outcome: params.outcome };
  }

  const state = await loadFullMarketplaceState();
  const bachsSettings = resolveBachsRuntimeSettings();
  let updatedCount = 0;

  for (const item of items) {
    if (item.status === 'paid' && params.outcome === 'paid') continue;
    if (item.status === 'failed' && params.outcome === 'failed') continue;
    if (item.status !== 'payout_submitted' && item.status !== 'pending' && item.status !== 'transfer_submitted') {
      continue;
    }

    const updatedRows = await db
      .update(vendorPayoutItems)
      .set({
        status: params.outcome,
        failureReason: params.outcome === 'failed' ? params.failureReason || 'Bachs reported payout failure.' : null,
        updatedAt: new Date(),
      })
      .where(and(eq(vendorPayoutItems.id, item.id), eq(vendorPayoutItems.status, item.status)))
      .returning();

    if (updatedRows.length === 0) continue;
    updatedCount += 1;

    const holdIds = Array.isArray(item.holdIds) ? item.holdIds : [];
    const matchedHolds = holdIds
      .map((hid) => {
        const hold = state.paymentHolds.find((h) => h.id === hid);
        if (!hold) return null;
        const order = state.orders.find((o) => o.id === hold.orderId);
        return {
          hold,
          order,
          isDemo: Boolean(order?.isDemoTransaction || hold.orderNumber?.includes('DEMO')),
        };
      })
      .filter(Boolean) as Array<{ hold: PaymentHold; order?: Order; isDemo: boolean }>;

    if (params.outcome === 'paid') {
      const batchRows = await db
        .select()
        .from(payoutBatches)
        .where(eq(payoutBatches.id, item.batchId))
        .limit(1);
      const batchDate = batchRows[0]?.batchDate || getLagosDateParts().isoDate;

      // Strictly apply the immutable reserve snapshot recorded at payout submission time
      // instead of recomputing live reserves (prevents retroactive over/under-deduction).
      const snap = (item.reserveSnapshotJson || null) as {
        reserveApplications?: Array<{
          reserveId: string;
          appliedNaira: number;
          newRemainingNaira: number;
          nextStatus: 'active' | 'offset' | 'released';
        }>;
      } | null;
      const snapApplications = Array.isArray(snap?.reserveApplications)
        ? snap!.reserveApplications
        : [];

      await applyVendorReserveOffsetsAndClearLedger({
        batchId: item.batchId,
        batchDate,
        vendorId: item.vendorId,
        bachsPayoutId: params.payoutId,
        holds: matchedHolds,
        reserveApplications: snapApplications,
        netPayoutNaira: item.netPayoutNaira,
        payoutFeeVendorNaira: item.payoutFeeNaira,
        payoutFeeBearer: bachsSettings.payoutFeeBearer,
        hasDemoOnly: Boolean(batchRows[0]?.isDemo),
        vendorsList: state.vendors,
        notificationTitle: `Bachs Payout Completed (${batchDate})`,
      });

      if (batchRows[0]) {
        const siblingItems = await db
          .select()
          .from(vendorPayoutItems)
          .where(eq(vendorPayoutItems.batchId, item.batchId));
        const stillPending = siblingItems.some(
          (si) => si.status === 'payout_submitted' || si.status === 'pending' || si.status === 'transfer_submitted'
        );
        const anyFailed = siblingItems.some((si) => si.status === 'failed');
        const nextTotalPayout = siblingItems
          .filter((si) => si.status === 'paid')
          .reduce((s, si) => s + Math.max(0, si.netPayoutNaira), 0);
        const nextTotalFees = siblingItems
          .filter((si) => si.status === 'paid')
          .reduce((s, si) => s + Math.max(0, si.payoutFeeNaira), 0);
        await db
          .update(payoutBatches)
          .set({
            status: stillPending ? 'processing' : anyFailed ? 'partial_failed' : 'completed',
            totalPayoutNaira: nextTotalPayout,
            totalPayoutFeeNaira: nextTotalFees,
            completedAt: stillPending ? null : new Date(),
          })
          .where(eq(payoutBatches.id, item.batchId));
      }
    } else {
      // Payout failed asynchronously: unlock holds back to 'Payment Approved for Release' for retry
      for (const { hold, order } of matchedHolds) {
        if (hold.status === 'Payout Processing') {
          await upsertPaymentHoldRecord({
            ...hold,
            status: 'Payment Approved for Release',
            payoutBatchId: null,
            bachsPayoutId: null,
          });
        }
        if (order) {
          await upsertOrderRecord({
            ...order,
            payoutStatus: 'Failed - Pending Retry',
          });
        }
      }

      const vendorOwnerUid = resolveVendorOwnerUidFromState(item.vendorId, state.vendors as any);
      await insertNotificationIdempotent({
        recipientUid: vendorOwnerUid,
        recipientRole: 'vendor',
        title: 'Bachs Payout Failed — Requeued for Retry',
        message: `Disbursement of ${formatNairaServer(item.netPayoutNaira)} failed (${params.failureReason || 'Bank transfer rejected'}). Funds remain protected in escrow for retry.`,
        type: 'dispute',
        category: 'order',
        vendorId: item.vendorId,
        actionLabel: 'Check Bank Details',
        dedupKey: `payout-fail-${item.id}`,
      });

      const siblingItems = await db
        .select()
        .from(vendorPayoutItems)
        .where(eq(vendorPayoutItems.batchId, item.batchId));
      const stillPending = siblingItems.some(
        (si) => si.status === 'payout_submitted' || si.status === 'pending' || si.status === 'transfer_submitted'
      );
      const anyPaid = siblingItems.some((si) => si.status === 'paid');
      await db
        .update(payoutBatches)
        .set({
          status: stillPending ? 'processing' : anyPaid ? 'partial_failed' : 'failed',
          completedAt: stillPending ? null : new Date(),
        })
        .where(eq(payoutBatches.id, item.batchId));

      await appendImmutableAuditLog({
        actorId: 'bachs_webhook',
        actorRole: 'system',
        actorType: 'system',
        department: 'finance_payments',
        action: 'bachs_payout_failed_reverted',
        targetType: 'vendor_payout_item',
        targetId: item.id,
        afterState: {
          payoutId: params.payoutId,
          holdIds,
          failureReason: params.failureReason || 'Bachs reported payout failure.',
        },
        reason: params.failureReason || 'Async Bachs payout failure rolled holds back to Payment Approved for Release.',
      });

      emitRealtimeEvent({
        eventType: 'order.updated',
        vendorIds: [item.vendorId],
        adminStaff: true,
        payload: {
          batchId: item.batchId,
          vendorId: item.vendorId,
          status: 'Payment Approved for Release',
          payoutFailed: true,
        },
      });
    }
  }

  return { updated: updatedCount, outcome: params.outcome };
}

