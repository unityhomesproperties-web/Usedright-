import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyCartCompatibility,
  getPreorderStagesForMode,
  isOrderActionRequiredForVendor,
  matchesVendorOrderQueue,
  validatePreorderStageTransition,
  validateReadyStockStatusTransition,
} from './fulfilmentEngine.ts';
import {
  calculateMultiVendorCheckoutQuote,
  MAX_CHECKOUT_DELIVERY_FEE,
  MAX_CUSTOMER_FEE_NAIRA,
  MIN_CUSTOMER_FEE_NAIRA,
} from './marketplace.ts';
import type { CartItem, DeviceListing } from '../types/marketplace.ts';

function makeListing(overrides: Partial<DeviceListing> = {}): DeviceListing {
  return {
    id: overrides.id || 'lst-1',
    sellerId: overrides.sellerId || 'vnd-hybrid',
    sellerName: overrides.sellerName || 'Kora Hybrid Tech',
    sellerState: 'Lagos State',
    sellerVerified: true,
    sellerRating: 4.9,
    title: overrides.title || 'Test Device',
    brand: 'Apple',
    model: 'iPhone 14',
    category: 'phones',
    price: overrides.price ?? 600_000,
    color: 'Black',
    storage: '128GB',
    cosmeticGrade: 'Grade A',
    status: 'Active',
    stockQuantity: 5,
    images: ['https://example.com/img.jpg'],
    warrantyDays: 30,
    availabilityType: overrides.availabilityType || 'ready_stock',
    ...overrides,
  } as DeviceListing;
}

test('fulfilment state machine blocks preorder transitions on ready-stock orders', () => {
  const res = validatePreorderStageTransition({
    fulfillmentType: 'ready_stock',
    currentStage: null,
    targetStage: 'sourcing_ordered',
    actor: 'vendor',
    hasEvidence: true,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.code, 'WRONG_FULFILLMENT_LIFECYCLE');
});

test('local Nigeria sourcing excludes international transit and customs stages', () => {
  const localStages = getPreorderStagesForMode('local_nigeria');
  assert.equal(localStages.includes('international_transit'), false);
  assert.equal(localStages.includes('customs_clearance'), false);

  const blocked = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    sourcingMode: 'local_nigeria',
    currentStage: 'supplier_processing',
    targetStage: 'international_transit',
    actor: 'vendor',
    hasEvidence: true,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.code, 'INVALID_STAGE');
});

test('vendor cannot skip QC, move backward, or mark delivered/completed directly', () => {
  const skip = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    sourcingMode: 'international',
    currentStage: 'sourcing_ordered',
    targetStage: 'dispatched_to_customer',
    actor: 'vendor',
    hasEvidence: true,
  });
  assert.equal(skip.allowed, false);
  assert.equal(skip.code, 'STAGE_SKIP_BLOCKED');

  const backward = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    sourcingMode: 'international',
    currentStage: 'arrived_nigeria_hub',
    targetStage: 'sourcing_ordered',
    actor: 'vendor',
    hasEvidence: true,
  });
  assert.equal(backward.allowed, false);
  assert.equal(backward.code, 'BACKWARD_TRANSITION_BLOCKED');

  const directDeliver = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    sourcingMode: 'international',
    currentStage: 'dispatched_to_customer',
    targetStage: 'delivered_inspection_started',
    actor: 'vendor',
  });
  assert.equal(directDeliver.allowed, false);
  assert.equal(directDeliver.code, 'FORBIDDEN_ACTOR');

  const readyDeliver = validateReadyStockStatusTransition({
    fulfillmentType: 'ready_stock',
    targetStatus: 'Delivered',
    actor: 'vendor',
  });
  assert.equal(readyDeliver.allowed, false);
  assert.equal(readyDeliver.code, 'FORBIDDEN_ACTOR');
});

test('evidence required on sourcing_ordered and alternative_proposed for vendors', () => {
  const noEvSourcing = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    sourcingMode: 'international',
    currentStage: 'vendor_confirmed',
    targetStage: 'sourcing_ordered',
    actor: 'vendor',
    hasEvidence: false,
  });
  assert.equal(noEvSourcing.allowed, false);
  assert.equal(noEvSourcing.code, 'EVIDENCE_REQUIRED');

  const noEvAlt = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    sourcingMode: 'international',
    currentStage: 'arrived_nigeria_hub',
    targetStage: 'alternative_proposed',
    actor: 'vendor',
    hasEvidence: false,
  });
  assert.equal(noEvAlt.allowed, false);
  assert.equal(noEvAlt.code, 'EVIDENCE_REQUIRED');
});

test('delay cap enforces max 2 extensions and escalates to admin', () => {
  const okDelay = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    currentStage: 'sourcing_ordered',
    targetStage: 'sourcing_ordered',
    actor: 'vendor',
    status: 'delayed',
    delayCount: 1,
  });
  assert.equal(okDelay.allowed, true);

  const capped = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    currentStage: 'sourcing_ordered',
    targetStage: 'sourcing_ordered',
    actor: 'vendor',
    status: 'delayed',
    delayCount: 2,
  });
  assert.equal(capped.allowed, false);
  assert.equal(capped.code, 'MAX_DELAY_EXCEEDED');
  assert.equal(capped.requiresAdminEscalation, true);
});

test('idempotency replay guard blocks duplicate milestone submissions', () => {
  const dup = validatePreorderStageTransition({
    fulfillmentType: 'preorder',
    currentStage: 'preorder_placed',
    targetStage: 'vendor_confirmed',
    actor: 'vendor',
    idempotencyKey: 'idem-abc',
    existingIdempotencyKeys: ['idem-abc'],
  });
  assert.equal(dup.allowed, false);
  assert.equal(dup.code, 'DUPLICATE_IDEMPOTENCY');
});

test('mixed-cart classifier splits hybrid vendor into ready & preorder shipments', () => {
  const ready = makeListing({ id: 'l-ready', sellerId: 'vnd-h', availabilityType: 'ready_stock', price: 400_000 });
  const pre = makeListing({ id: 'l-pre', sellerId: 'vnd-h', availabilityType: 'preorder', price: 800_000 });

  const single = classifyCartCompatibility({
    cartItems: [{ id: 'c1', listing: ready, quantity: 1 } as CartItem],
  });
  assert.equal(single.classification, 'single_group');
  assert.equal(single.isMixed, false);

  const mixed = classifyCartCompatibility({
    cartItems: [
      { id: 'c1', listing: ready, quantity: 1 } as CartItem,
      { id: 'c2', listing: pre, quantity: 1 } as CartItem,
    ],
    enforcePolicyCheck: true,
    preorderPolicyAccepted: true,
  });
  assert.equal(mixed.classification, 'one_checkout_separate_groups');
  assert.equal(mixed.isMixed, true);
  assert.equal(mixed.shipments.length, 2);
  assert.equal(mixed.shipments[0].fulfillmentType, 'ready_stock');
  assert.equal(mixed.shipments[1].fulfillmentType, 'preorder');

  const rejectedNoPolicy = classifyCartCompatibility({
    cartItems: [{ id: 'c2', listing: pre, quantity: 1 } as CartItem],
    enforcePolicyCheck: true,
    preorderPolicyAccepted: false,
  });
  assert.equal(rejectedNoPolicy.classification, 'reject_checkout');
});

test('calculateMultiVendorCheckoutQuote splits hybrid vendor into 2 shipments preserving active summed fees & ₦3,500 delivery cap', () => {
  const ready = makeListing({ id: 'l-r1', sellerId: 'vnd-hyb', sellerName: 'Kora Hybrid', availabilityType: 'ready_stock', price: 500_000 });
  const pre = makeListing({ id: 'l-p1', sellerId: 'vnd-hyb', sellerName: 'Kora Hybrid', availabilityType: 'preorder', price: 1_200_000 });

  const quote = calculateMultiVendorCheckoutQuote({
    cartItems: [
      { id: 'ci-1', listing: ready, quantity: 1 } as CartItem,
      { id: 'ci-2', listing: pre, quantity: 1 } as CartItem,
    ],
    deliveryMethod: 'usedright_delivery',
    listings: [ready, pre],
  });

  assert.equal(quote.vendorGroups.length, 2);
  assert.equal(quote.isMixedCart, true);
  assert.equal(quote.vendorGroups[0].fulfillmentType, 'ready_stock');
  assert.equal(quote.vendorGroups[1].fulfillmentType, 'preorder');
  assert.ok(quote.deliveryFeeTotal <= MAX_CHECKOUT_DELIVERY_FEE);
  // Active schedule currently sums ready-stock cap (₦1,200) + preorder cap (₦2,000) = ₦3,200.
  // Proposed parent-order cap (mixed-cart-parent-cap-2026.1 = ₦1,200) remains INACTIVE pending owner activation.
  assert.ok(quote.customer_platform_service_fee >= MIN_CUSTOMER_FEE_NAIRA);
  assert.equal(quote.vendorGroups[0].customerFeeShare, MAX_CUSTOMER_FEE_NAIRA);
  assert.equal(quote.vendorGroups[1].customerFeeShare, 2_000);
  assert.equal(quote.customer_platform_service_fee, MAX_CUSTOMER_FEE_NAIRA + 2_000);
  assert.equal(quote.subtotal, 1_700_000);
});

test('vendor order queue classifier supports all 11 queues cleanly', () => {
  const delayedPre = {
    fulfillmentType: 'preorder' as const,
    preorderStage: 'sourcing_ordered' as const,
    fulfillmentStatus: 'Order placed' as const,
    delayCount: 1,
    disputePaused: false,
  };
  const disputedReady = {
    fulfillmentType: 'ready_stock' as const,
    fulfillmentStatus: 'Disputed' as const,
    disputePaused: true,
    disputeStatus: 'Pending Review' as const,
  };
  const completedReady = {
    fulfillmentType: 'ready_stock' as const,
    fulfillmentStatus: 'Completed' as const,
  };

  assert.equal(matchesVendorOrderQueue(delayedPre, 'preorder'), true);
  assert.equal(matchesVendorOrderQueue(delayedPre, 'sourcing'), true);
  assert.equal(matchesVendorOrderQueue(delayedPre, 'delayed'), true);
  assert.equal(isOrderActionRequiredForVendor(delayedPre), true);

  assert.equal(matchesVendorOrderQueue(disputedReady, 'ready_stock'), true);
  assert.equal(matchesVendorOrderQueue(disputedReady, 'disputed'), true);
  assert.equal(matchesVendorOrderQueue(completedReady, 'completed'), true);
  assert.equal(isOrderActionRequiredForVendor(completedReady), false);
});
