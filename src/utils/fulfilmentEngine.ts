import type { Order, CartItem, DeviceListing } from '../types/marketplace.ts';
import {
  PREORDER_MAX_DELAY_EXTENSIONS,
  type AvailabilityType,
  type PreorderStage,
  type VendorJurisdictionType,
} from './preorderEngine.ts';

export type FulfillmentType = AvailabilityType; // 'ready_stock' | 'preorder'
export type SourcingMode = VendorJurisdictionType; // 'local_nigeria' | 'international'

export type PreorderExceptionState =
  | 'sourcing_failed'
  | 'mismatch_reported'
  | 'alternative_proposed'
  | 'alternative_accepted'
  | 'alternative_rejected'
  | 'awaiting_admin_review'
  | 'cancelled_refund_pending'
  | 'refunded';

export type ExtendedPreorderStage = PreorderStage | PreorderExceptionState;

export type ReadyStockStage =
  | 'order_placed'
  | 'vendor_accepted'
  | 'preparing_device'
  | 'ready_for_dispatch'
  | 'dispatched'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivery_attempt_failed'
  | 'delivered_inspection_started'
  | 'completed'
  | 'cancelled'
  | 'disputed'
  | 'refunded';

export type EvidenceVerificationStatus =
  | 'vendor_submitted'
  | 'platform_verified'
  | 'rejected';

export type EvidenceKind =
  | 'supplier_order_receipt'
  | 'dispatch_proof'
  | 'transit_waybill'
  | 'arrival_photo'
  | 'actual_unit_qc_photo'
  | 'mismatch_photo'
  | 'delivery_handover_proof'
  | 'return_evidence';

export type FulfilmentActor = 'system' | 'vendor' | 'buyer' | 'admin';

export interface FulfilmentStageSpec {
  stage: string;
  label: string;
  description: string;
  allowedActors: FulfilmentActor[];
  requiresEvidence: boolean;
  optionalEvidence?: boolean;
  evidenceKind?: EvidenceKind;
  isException?: boolean;
  isTerminal?: boolean;
}

export const READY_STOCK_STAGE_SPECS: FulfilmentStageSpec[] = [
  { stage: 'order_placed', label: 'Order Placed & Paid', description: 'Payment confirmed and funds held securely.', allowedActors: ['system'], requiresEvidence: false },
  { stage: 'vendor_accepted', label: 'Vendor Confirmed', description: 'Vendor accepted the order and verified unit availability.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'preparing_device', label: 'Preparing Device', description: 'Device is being packed with disclosed accessories.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'ready_for_dispatch', label: 'Ready for Dispatch', description: 'Package sealed and awaiting courier handover or pickup.', allowedActors: ['vendor', 'admin'], requiresEvidence: false, optionalEvidence: true, evidenceKind: 'dispatch_proof' },
  { stage: 'dispatched', label: 'Dispatched', description: 'Handed to domestic courier with one-time Delivery Verification PIN generated.', allowedActors: ['vendor', 'admin'], requiresEvidence: false, optionalEvidence: true, evidenceKind: 'dispatch_proof' },
  { stage: 'in_transit', label: 'In Transit', description: 'Package is en route to buyer destination.', allowedActors: ['vendor', 'admin', 'system'], requiresEvidence: false },
  { stage: 'out_for_delivery', label: 'Out for Delivery', description: 'Courier is scheduled for final handover.', allowedActors: ['vendor', 'admin'], requiresEvidence: false },
  { stage: 'delivery_attempt_failed', label: 'Delivery Attempt Failed', description: 'Handover could not be completed; rescheduling required.', allowedActors: ['vendor', 'admin'], requiresEvidence: false, isException: true },
  { stage: 'delivered_inspection_started', label: 'Delivered (24h Inspection Started)', description: 'Customer confirmed physical receipt; 24-hour inspection window active.', allowedActors: ['buyer', 'system', 'admin'], requiresEvidence: false },
  { stage: 'completed', label: 'Completed', description: 'Inspection concluded cleanly with no open dispute.', allowedActors: ['buyer', 'system', 'admin'], requiresEvidence: false, isTerminal: true },
  { stage: 'cancelled', label: 'Cancelled', description: 'Order cancelled prior to completion.', allowedActors: ['admin', 'system'], requiresEvidence: false, isException: true, isTerminal: true },
  { stage: 'disputed', label: 'Disputed (Funds Held)', description: 'Open dispute or return case pauses payout release.', allowedActors: ['buyer', 'admin', 'system'], requiresEvidence: false, isException: true },
  { stage: 'refunded', label: 'Refunded', description: 'Refund payout confirmed and settled.', allowedActors: ['admin', 'system'], requiresEvidence: false, isException: true, isTerminal: true },
];

export const PREORDER_LOCAL_STAGES: PreorderStage[] = [
  'preorder_placed',
  'vendor_confirmed',
  'policy_verified',
  'sourcing_ordered',
  'supplier_processing',
  'arrived_nigeria_hub',
  'vendor_inspection_qc',
  'dispatched_to_customer',
  'delivered_inspection_started',
  'completed',
];

export const PREORDER_INTERNATIONAL_STAGES: PreorderStage[] = [
  'preorder_placed',
  'vendor_confirmed',
  'policy_verified',
  'sourcing_ordered',
  'supplier_processing',
  'international_transit',
  'customs_clearance',
  'arrived_nigeria_hub',
  'vendor_inspection_qc',
  'dispatched_to_customer',
  'delivered_inspection_started',
  'completed',
];

export const PREORDER_EXCEPTION_STAGE_SPECS: Record<PreorderExceptionState, FulfilmentStageSpec> = {
  sourcing_failed: {
    stage: 'sourcing_failed',
    label: 'Sourcing Failed',
    description: 'Vendor could not source the ordered device specification.',
    allowedActors: ['vendor', 'admin'],
    requiresEvidence: false,
    isException: true,
  },
  mismatch_reported: {
    stage: 'mismatch_reported',
    label: 'Specification Mismatch Reported',
    description: 'Arrived unit differs from ordered spec; no silent substitution allowed.',
    allowedActors: ['vendor', 'admin'],
    requiresEvidence: true,
    evidenceKind: 'mismatch_photo',
    isException: true,
  },
  alternative_proposed: {
    stage: 'alternative_proposed',
    label: 'Alternative Proposed (Awaiting Customer)',
    description: 'Vendor proposed a specific alternative device awaiting explicit customer acceptance or rejection.',
    allowedActors: ['vendor', 'admin'],
    requiresEvidence: true,
    evidenceKind: 'mismatch_photo',
    isException: true,
  },
  alternative_accepted: {
    stage: 'alternative_accepted',
    label: 'Alternative Accepted by Customer',
    description: 'Customer explicitly accepted the proposed alternative specification.',
    allowedActors: ['buyer', 'admin'],
    requiresEvidence: false,
    isException: true,
  },
  alternative_rejected: {
    stage: 'alternative_rejected',
    label: 'Alternative Rejected (Review/Refund)',
    description: 'Customer declined the proposed alternative; escalated for refund or resolution.',
    allowedActors: ['buyer', 'admin'],
    requiresEvidence: false,
    isException: true,
  },
  awaiting_admin_review: {
    stage: 'awaiting_admin_review',
    label: 'Awaiting UrPlug Admin Review',
    description: 'Case escalated to UrPlug operations for compliance, delay, or refund review.',
    allowedActors: ['system', 'vendor', 'admin'],
    requiresEvidence: false,
    isException: true,
  },
  cancelled_refund_pending: {
    stage: 'cancelled_refund_pending',
    label: 'Cancelled · Refund Pending Approval',
    description: 'Pre-order cancelled; refund queued under Maker-Checker finance approval.',
    allowedActors: ['admin', 'system'],
    requiresEvidence: false,
    isException: true,
  },
  refunded: {
    stage: 'refunded',
    label: 'Refunded',
    description: 'Pre-order refund completed and settled.',
    allowedActors: ['admin', 'system'],
    requiresEvidence: false,
    isException: true,
    isTerminal: true,
  },
};

export const PREORDER_STAGE_ACTOR_MATRIX: Record<ExtendedPreorderStage, FulfilmentActor[]> = {
  preorder_placed: ['system'],
  vendor_confirmed: ['vendor', 'admin'],
  policy_verified: ['system', 'admin'],
  sourcing_ordered: ['vendor', 'admin'],
  supplier_processing: ['vendor', 'admin'],
  international_transit: ['vendor', 'admin'],
  customs_clearance: ['vendor', 'admin'],
  arrived_nigeria_hub: ['vendor', 'admin'],
  vendor_inspection_qc: ['vendor', 'admin'],
  dispatched_to_customer: ['vendor', 'admin'],
  delivered_inspection_started: ['buyer', 'system', 'admin'],
  completed: ['buyer', 'system', 'admin'],
  sourcing_failed: ['vendor', 'admin'],
  mismatch_reported: ['vendor', 'admin'],
  alternative_proposed: ['vendor', 'admin'],
  alternative_accepted: ['buyer', 'admin'],
  alternative_rejected: ['buyer', 'admin'],
  awaiting_admin_review: ['system', 'vendor', 'admin'],
  cancelled_refund_pending: ['admin', 'system'],
  refunded: ['admin', 'system'],
};

export const PREORDER_EVIDENCE_REQUIRED_STAGES = new Set<string>([
  'sourcing_ordered',
  'international_transit',
  'arrived_nigeria_hub',
  'vendor_inspection_qc',
  'mismatch_reported',
  'alternative_proposed',
]);

export function resolveSourcingModeFromListing(
  listing?: Partial<DeviceListing> & { preorderMetaJson?: Record<string, unknown> | null } | null,
  vendorJurisdiction?: string | null
): SourcingMode {
  const metaCountry = String(
    (listing?.preorderMetaJson as { sourcingCountry?: string } | undefined)?.sourcingCountry ||
      (listing as { preorderMeta?: { sourcingCountry?: string } } | undefined)?.preorderMeta
        ?.sourcingCountry ||
      ''
  )
    .trim()
    .toLowerCase();
  if (metaCountry === 'nigeria' || metaCountry === 'ng' || metaCountry === 'local') {
    return 'local_nigeria';
  }
  if (metaCountry.length > 0) {
    return 'international';
  }
  if (vendorJurisdiction === 'local_nigeria') {
    return 'local_nigeria';
  }
  return 'international';
}

export function getPreorderStagesForMode(mode: SourcingMode): PreorderStage[] {
  return mode === 'local_nigeria' ? PREORDER_LOCAL_STAGES : PREORDER_INTERNATIONAL_STAGES;
}

export interface TransitionValidationInput {
  fulfillmentType: FulfillmentType;
  sourcingMode?: SourcingMode;
  currentStage: string | null | undefined;
  targetStage: string;
  actor: FulfilmentActor;
  status?: 'completed' | 'delayed' | 'failed' | 'disputed' | 'cancelled';
  hasEvidence?: boolean;
  delayCount?: number;
  maxDelayExtensions?: number;
  existingIdempotencyKeys?: string[];
  idempotencyKey?: string;
}

export interface TransitionValidationResult {
  allowed: boolean;
  reason?: string;
  requiresAdminEscalation?: boolean;
  code?:
    | 'OK'
    | 'WRONG_FULFILLMENT_LIFECYCLE'
    | 'INVALID_STAGE'
    | 'FORBIDDEN_ACTOR'
    | 'TERMINAL_STATE'
    | 'STAGE_SKIP_BLOCKED'
    | 'BACKWARD_TRANSITION_BLOCKED'
    | 'EVIDENCE_REQUIRED'
    | 'DUPLICATE_IDEMPOTENCY'
    | 'MAX_DELAY_EXCEEDED';
}

export function validatePreorderStageTransition(
  input: TransitionValidationInput
): TransitionValidationResult {
  if (input.fulfillmentType !== 'preorder') {
    return {
      allowed: false,
      code: 'WRONG_FULFILLMENT_LIFECYCLE',
      reason: 'Pre-order milestone transitions are strictly blocked on Ready-for-Delivery orders.',
    };
  }

  if (input.idempotencyKey && input.existingIdempotencyKeys?.includes(input.idempotencyKey)) {
    return {
      allowed: false,
      code: 'DUPLICATE_IDEMPOTENCY',
      reason: 'Duplicate milestone submission detected (idempotency replay blocked).',
    };
  }

  const target = input.targetStage as ExtendedPreorderStage;
  const allowedActors = PREORDER_STAGE_ACTOR_MATRIX[target];
  if (!allowedActors) {
    return {
      allowed: false,
      code: 'INVALID_STAGE',
      reason: `Unknown pre-order stage "${input.targetStage}".`,
    };
  }

  if (!allowedActors.includes(input.actor)) {
    return {
      allowed: false,
      code: 'FORBIDDEN_ACTOR',
      reason: `Role "${input.actor}" is not permitted to transition a pre-order to "${target}".`,
    };
  }

  const current = (input.currentStage || 'preorder_placed') as ExtendedPreorderStage;
  if ((current === 'completed' || current === 'refunded') && input.actor !== 'admin') {
    return {
      allowed: false,
      code: 'TERMINAL_STATE',
      reason: `Order is already in terminal stage "${current}".`,
    };
  }

  // Handle delay extension cap enforcement
  if (input.status === 'delayed') {
    const limit = input.maxDelayExtensions ?? PREORDER_MAX_DELAY_EXTENSIONS;
    const count = input.delayCount ?? 0;
    if (count >= limit && input.actor !== 'admin') {
      return {
        allowed: false,
        code: 'MAX_DELAY_EXCEEDED',
        requiresAdminEscalation: true,
        reason: `Maximum of ${limit} delay extensions reached. Escalated to UrPlug Admin Review.`,
      };
    }
    return { allowed: true, code: 'OK' };
  }

  // Exception states follow dedicated permissions
  if (
    target === 'sourcing_failed' ||
    target === 'mismatch_reported' ||
    target === 'alternative_proposed' ||
    target === 'awaiting_admin_review'
  ) {
    if (
      (target === 'mismatch_reported' || target === 'alternative_proposed') &&
      !input.hasEvidence &&
      input.actor === 'vendor'
    ) {
      return {
        allowed: false,
        code: 'EVIDENCE_REQUIRED',
        reason: 'Actual unit evidence photo is required when reporting a mismatch or proposing an alternative.',
      };
    }
    return {
      allowed: true,
      code: 'OK',
      requiresAdminEscalation: target === 'sourcing_failed' || target === 'awaiting_admin_review',
    };
  }

  if (target === 'alternative_accepted' || target === 'alternative_rejected') {
    if (current !== 'alternative_proposed' && input.actor !== 'admin') {
      return {
        allowed: false,
        code: 'INVALID_STAGE',
        reason: 'Alternative decision is only allowed when an alternative proposal is active.',
      };
    }
    return {
      allowed: true,
      code: 'OK',
      requiresAdminEscalation: target === 'alternative_rejected',
    };
  }

  if (target === 'cancelled_refund_pending' || target === 'refunded') {
    return { allowed: true, code: 'OK' };
  }

  // Linear sequence validation for normal sourcing stages
  const mode: SourcingMode = input.sourcingMode || 'international';
  const seq = getPreorderStagesForMode(mode);
  const currentIdx = seq.indexOf(current as PreorderStage);
  const targetIdx = seq.indexOf(target as PreorderStage);

  if (targetIdx === -1) {
    if (mode === 'local_nigeria' && (target === 'international_transit' || target === 'customs_clearance')) {
      return {
        allowed: false,
        code: 'INVALID_STAGE',
        reason: `Stage "${target}" does not apply to local Nigeria sourcing orders.`,
      };
    }
  }

  // Allow resuming linear fulfilment after customer accepts an alternative
  if (current === 'alternative_accepted' && (target === 'vendor_inspection_qc' || target === 'dispatched_to_customer')) {
    return { allowed: true, code: 'OK' };
  }

  if (currentIdx !== -1 && targetIdx !== -1) {
    if (targetIdx < currentIdx && input.actor !== 'admin') {
      return {
        allowed: false,
        code: 'BACKWARD_TRANSITION_BLOCKED',
        reason: `Cannot move pre-order backward from "${current}" to "${target}".`,
      };
    }

    // Disallow vendor skipping straight past QC/arrival to dispatch or delivery
    if (
      input.actor === 'vendor' &&
      target === 'dispatched_to_customer' &&
      current !== 'vendor_inspection_qc' &&
      current !== 'dispatched_to_customer'
    ) {
      return {
        allowed: false,
        code: 'STAGE_SKIP_BLOCKED',
        reason: 'Vendor must complete "Actual Unit QC & Photos" before dispatching a pre-order.',
      };
    }

    // Prevent skipping more than 2 sequential steps (policy_verified is system/optional step 3)
    if (input.actor === 'vendor' && targetIdx - currentIdx > 2) {
      return {
        allowed: false,
        code: 'STAGE_SKIP_BLOCKED',
        reason: `Cannot skip directly from "${current}" to "${target}". Update sourcing stages sequentially.`,
      };
    }
  }

  if (PREORDER_EVIDENCE_REQUIRED_STAGES.has(target) && !input.hasEvidence && input.actor === 'vendor') {
    return {
      allowed: false,
      code: 'EVIDENCE_REQUIRED',
      reason: `Private evidence upload is required for stage "${target}".`,
    };
  }

  return { allowed: true, code: 'OK' };
}

export function validateReadyStockStatusTransition(params: {
  fulfillmentType: FulfillmentType;
  targetStatus: string;
  actor: FulfilmentActor;
}): TransitionValidationResult {
  if (params.fulfillmentType !== 'ready_stock') {
    return {
      allowed: false,
      code: 'WRONG_FULFILLMENT_LIFECYCLE',
      reason: 'Use the pre-order sourcing milestone flow for Pre-order orders instead of ready-stock status updates.',
    };
  }
  const normalized = params.targetStatus.trim().toLowerCase();
  // Never let vendors mark Delivered / Completed directly (must use verified PIN or buyer confirmation)
  if (
    params.actor === 'vendor' &&
    (normalized.includes('delivered') || normalized.includes('completed') || normalized.includes('refunded'))
  ) {
    return {
      allowed: false,
      code: 'FORBIDDEN_ACTOR',
      reason: 'Vendors cannot mark orders Delivered, Completed, or Refunded directly. Delivery requires verified handover PIN or customer receipt confirmation.',
    };
  }
  return { allowed: true, code: 'OK' };
}

export type CartCompatibilityClassification =
  | 'single_group'
  | 'one_checkout_separate_groups'
  | 'separate_checkouts_required'
  | 'reject_checkout';

export interface ShipmentPreviewGroup {
  shipmentKey: string;
  shipmentNumber: number;
  vendorId: string;
  vendorName: string;
  fulfillmentType: FulfillmentType;
  label: string;
  sourcingMode?: SourcingMode;
  estimatedWindowLabel: string;
  itemCount: number;
  subtotalNaira: number;
  itemIds: string[];
}

export interface MixedCartCompatibilityResult {
  classification: CartCompatibilityClassification;
  hasReadyStock: boolean;
  hasPreorder: boolean;
  isMixed: boolean;
  requiresPreorderPolicyAcceptance: boolean;
  shipments: ShipmentPreviewGroup[];
  warnings: string[];
  blockingReasons: string[];
}

export function isListingPreorder(listing?: Partial<DeviceListing> & { availabilityType?: string } | null): boolean {
  return String(listing?.availabilityType || 'ready_stock') === 'preorder';
}

export function resolveEstimatedDeliveryDates(params: {
  fulfillmentType: FulfillmentType;
  preorderMeta?: {
    estimatedDeliveryDaysMin?: number;
    estimatedDeliveryDaysMax?: number;
  } | null;
  now?: Date;
}): {
  startIso: string;
  endIso: string;
  label: string;
} {
  const base = params.now || new Date();
  if (params.fulfillmentType === 'preorder') {
    const minDays = Math.max(1, Math.min(120, Number(params.preorderMeta?.estimatedDeliveryDaysMin ?? 10)));
    const maxDays = Math.max(minDays, Math.min(150, Number(params.preorderMeta?.estimatedDeliveryDaysMax ?? 18)));
    const start = new Date(base.getTime() + minDays * 24 * 60 * 60 * 1000);
    const end = new Date(base.getTime() + maxDays * 24 * 60 * 60 * 1000);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      label: `Est. ${minDays}–${maxDays} days (sourced after order)`,
    };
  }
  const start = new Date(base.getTime() + 1 * 24 * 60 * 60 * 1000);
  const end = new Date(base.getTime() + 3 * 24 * 60 * 60 * 1000);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    label: '1–3 business days after vendor dispatch',
  };
}

export function classifyCartCompatibility(params: {
  cartItems: CartItem[];
  preorderPolicyAccepted?: boolean;
  enforcePolicyCheck?: boolean;
  unavailableItemIds?: string[];
  vendorPreorderEnabledMap?: Record<string, boolean>;
}): MixedCartCompatibilityResult {
  const warnings: string[] = [];
  const blockingReasons: string[] = [];

  if (!params.cartItems || params.cartItems.length === 0) {
    return {
      classification: 'reject_checkout',
      hasReadyStock: false,
      hasPreorder: false,
      isMixed: false,
      requiresPreorderPolicyAcceptance: false,
      shipments: [],
      warnings,
      blockingReasons: ['Your cart is empty.'],
    };
  }

  if (params.unavailableItemIds && params.unavailableItemIds.length > 0) {
    blockingReasons.push('One or more items in your cart are unavailable or out of stock.');
  }

  const groupMap = new Map<string, ShipmentPreviewGroup>();
  let hasReadyStock = false;
  let hasPreorder = false;

  for (const item of params.cartItems) {
    const qty = Math.max(1, Math.floor(Number(item.quantity || 1)));
    const listing = item.listing as DeviceListing & {
      availabilityType?: string;
      preorderMetaJson?: {
        sourcingCountry?: string;
        estimatedDeliveryDaysMin?: number;
        estimatedDeliveryDaysMax?: number;
      } | null;
    };
    const fType: FulfillmentType = isListingPreorder(listing) ? 'preorder' : 'ready_stock';
    if (fType === 'preorder') {
      hasPreorder = true;
      if (
        params.vendorPreorderEnabledMap &&
        params.vendorPreorderEnabledMap[listing.sellerId] === false
      ) {
        blockingReasons.push(
          `Vendor "${listing.sellerName}" is not currently enabled to accept pre-orders.`
        );
      }
    } else {
      hasReadyStock = true;
    }

    const shipmentKey = `${listing.sellerId}::${fType}`;
    const unitPrice = Math.round(item.selectedVariation?.price ?? listing.price ?? 0);
    const accTotal = (item.selectedAccessories || []).reduce(
      (s, a) => s + Math.round(a.price || 0) * qty,
      0
    );
    const lineTotal = unitPrice * qty + accTotal;

    if (!groupMap.has(shipmentKey)) {
      const sourcingMode =
        fType === 'preorder' ? resolveSourcingModeFromListing(listing) : undefined;
      const eta = resolveEstimatedDeliveryDates({
        fulfillmentType: fType,
        preorderMeta: listing.preorderMetaJson || null,
      });
      groupMap.set(shipmentKey, {
        shipmentKey,
        shipmentNumber: groupMap.size + 1,
        vendorId: listing.sellerId,
        vendorName: listing.sellerName,
        fulfillmentType: fType,
        label: fType === 'preorder' ? 'Pre-order Shipment' : 'Ready for Delivery Shipment',
        sourcingMode,
        estimatedWindowLabel: eta.label,
        itemCount: 0,
        subtotalNaira: 0,
        itemIds: [],
      });
    }

    const grp = groupMap.get(shipmentKey)!;
    grp.itemCount += qty;
    grp.subtotalNaira += lineTotal;
    grp.itemIds.push(item.id || listing.id);
  }

  // Sort Ready-for-Delivery shipments first so Shipment 1 is always fastest
  const shipments = Array.from(groupMap.values())
    .sort((a, b) => {
      if (a.fulfillmentType !== b.fulfillmentType) {
        return a.fulfillmentType === 'ready_stock' ? -1 : 1;
      }
      return a.vendorName.localeCompare(b.vendorName);
    })
    .map((s, idx) => ({ ...s, shipmentNumber: idx + 1 }));

  if (hasPreorder && params.enforcePolicyCheck && !params.preorderPolicyAccepted) {
    blockingReasons.push('You must acknowledge the Pre-order Policy & sourcing timeline before paying.');
  }

  if (blockingReasons.length > 0) {
    return {
      classification: 'reject_checkout',
      hasReadyStock,
      hasPreorder,
      isMixed: hasReadyStock && hasPreorder,
      requiresPreorderPolicyAcceptance: hasPreorder,
      shipments,
      warnings,
      blockingReasons,
    };
  }

  const isMixed = hasReadyStock && hasPreorder;
  if (isMixed) {
    warnings.push(
      `Your cart has Ready-for-Delivery and Pre-order items. They will be checked out together under one payment but fulfilled and tracked as ${shipments.length} separate shipments.`
    );
  } else if (shipments.length > 1) {
    warnings.push(
      `Items span ${shipments.length} vendor shipments and will be fulfilled and tracked separately under one checkout.`
    );
  }

  return {
    classification: shipments.length === 1 ? 'single_group' : 'one_checkout_separate_groups',
    hasReadyStock,
    hasPreorder,
    isMixed,
    requiresPreorderPolicyAcceptance: hasPreorder,
    shipments,
    warnings,
    blockingReasons,
  };
}

export type VendorOrderQueueFilter =
  | 'all'
  | 'ready_stock'
  | 'preorder'
  | 'awaiting_action'
  | 'sourcing'
  | 'ready_for_dispatch'
  | 'in_transit'
  | 'delayed'
  | 'completed'
  | 'cancelled'
  | 'disputed';

export function isOrderActionRequiredForVendor(order: Partial<Order>): boolean {
  const status = String(order.fulfillmentStatus || '').toLowerCase();
  const stage = String(order.preorderStage || '').toLowerCase();
  const fType = order.fulfillmentType || 'ready_stock';

  if (status.includes('cancel') || status.includes('refund') || status === 'completed') {
    return false;
  }
  if (order.disputePaused || (order.disputeStatus && order.disputeStatus !== 'None')) {
    return true;
  }
  if (fType === 'preorder') {
    return [
      'preorder_placed',
      'vendor_confirmed',
      'policy_verified',
      'arrived_nigeria_hub',
      'vendor_inspection_qc',
      'sourcing_failed',
      'mismatch_reported',
      'alternative_accepted',
      'alternative_rejected',
      'awaiting_admin_review',
    ].includes(stage) || (order.delayCount ?? 0) > 0;
  }
  return [
    'order placed',
    'vendor accepted order',
    'seller preparing device',
    'delivery attempt failed',
  ].includes(status);
}

export function matchesVendorOrderQueue(
  order: Partial<Order>,
  filter: VendorOrderQueueFilter
): boolean {
  const status = String(order.fulfillmentStatus || '').toLowerCase();
  const stage = String(order.preorderStage || '').toLowerCase();
  const fType = order.fulfillmentType || 'ready_stock';

  switch (filter) {
    case 'all':
      return true;
    case 'ready_stock':
      return fType === 'ready_stock';
    case 'preorder':
      return fType === 'preorder';
    case 'awaiting_action':
      return isOrderActionRequiredForVendor(order);
    case 'sourcing':
      return (
        fType === 'preorder' &&
        [
          'preorder_placed',
          'vendor_confirmed',
          'policy_verified',
          'sourcing_ordered',
          'supplier_processing',
          'international_transit',
          'customs_clearance',
        ].includes(stage)
      );
    case 'ready_for_dispatch':
      return (
        (fType === 'preorder' &&
          (stage === 'arrived_nigeria_hub' || stage === 'vendor_inspection_qc' || stage === 'alternative_accepted')) ||
        (fType === 'ready_stock' &&
          (status === 'seller preparing device' || status === 'ready for dispatch' || status === 'vendor accepted order'))
      );
    case 'in_transit':
      return (
        stage === 'dispatched_to_customer' ||
        stage === 'international_transit' ||
        status === 'dispatched' ||
        status === 'in transit' ||
        status === 'out for delivery'
      );
    case 'delayed':
      return (order.delayCount ?? 0) > 0 || status.includes('delay');
    case 'completed':
      return (
        stage === 'completed' ||
        status === 'completed' ||
        status === 'delivered' ||
        status.includes('delivered')
      );
    case 'cancelled':
      return (
        stage === 'cancelled_refund_pending' ||
        stage === 'refunded' ||
        stage === 'sourcing_failed' ||
        status.includes('cancel') ||
        status.includes('refund') ||
        order.paymentStatus === 'Refunded'
      );
    case 'disputed':
      return Boolean(
        order.disputePaused ||
          (order.disputeStatus && order.disputeStatus !== 'None') ||
          stage === 'mismatch_reported' ||
          stage === 'alternative_rejected' ||
          stage === 'awaiting_admin_review'
      );
    default:
      return true;
  }
}

export function formatSourcingModeLabel(mode?: string | null): string {
  return mode === 'local_nigeria'
    ? 'Local Nigeria Sourcing'
    : 'International Sourcing';
}

export function formatFulfillmentTypeBadge(
  fType?: string | null,
  sourcingStatus?: string | null
): string {
  if (fType !== 'preorder') return 'Ready for Delivery';
  switch (sourcingStatus) {
    case 'already_ordered_supplier':
      return 'Pre-order | Already Ordered from Supplier';
    case 'in_supplier_preparation':
      return 'Pre-order | In Supplier Preparation';
    case 'in_international_transit':
      return 'Pre-order | In International Transit';
    case 'arrived_nigeria_customs':
      return 'Pre-order | In Nigeria Customs';
    case 'arrived_vendor_warehouse':
      return 'Pre-order | Arrived Local Hub';
    default:
      return 'Pre-order | Sourced After Checkout';
  }
}
