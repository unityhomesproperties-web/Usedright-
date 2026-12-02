import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialMarketplaceState,
  DEMO_BUYER,
} from '../data/marketplaceCatalog';
import {
  buildRecipientSafeOrderView,
  sanitizeGiftMessage,
  validateGiftOrderDetails,
  MAX_GIFT_MESSAGE_LENGTH,
  sha256Hex,
} from './marketplace';
import {
  adminResolveDispute,
  createMultiVendorOrdersFromCheckout,
  submitRecipientProblemReport,
  vendorArrangeDispatch,
} from './transactionEngine';

test('Gift message sanitizer removes scripts/HTML and caps at 240 chars', () => {
  const dirty = '<script>alert(1)</script><b>Happy Birthday!</b>   Enjoy your phone.';
  const cleaned = sanitizeGiftMessage(dirty);
  assert.equal(cleaned.includes('<script>'), false);
  assert.equal(cleaned.includes('<b>'), false);
  assert.equal(cleaned, 'Happy Birthday! Enjoy your phone.');

  const long = 'A'.repeat(400);
  const truncated = sanitizeGiftMessage(long);
  assert.equal(truncated.length, MAX_GIFT_MESSAGE_LENGTH);
});

test('validateGiftOrderDetails enforces recipient phone, address, instructions, and gift flags', () => {
  const invalid = validateGiftOrderDetails(
    {
      recipientName: 'T',
      recipientPhone: '123',
      street: '',
      city: '',
      state: 'Lagos State',
      deliveryInstructions: 'Call',
    },
    'usedright_delivery'
  );
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 3);

  const valid = validateGiftOrderDetails(
    {
      recipientName: 'Toluwase Adeyemi',
      recipientPhone: '08031234567',
      street: '18 Awolowo Road, Ikoyi',
      city: 'Ikoyi',
      state: 'Lagos State',
      deliveryInstructions: 'Call recipient at gatehouse 20 mins before arrival.',
      giftMessage: 'Congrats on the promotion!',
      senderVisibility: 'anonymous',
      occasion: 'Promotion / Career Milestone',
    },
    'usedright_delivery'
  );
  assert.equal(valid.valid, true);
  assert.ok(valid.giftDetails);
  assert.equal(valid.giftDetails.hidePriceFromPackage, true);
  assert.equal(valid.giftDetails.specialPackagingGuaranteed, false);
  assert.equal(valid.giftDetails.senderVisibility, 'anonymous');
  assert.ok(valid.giftDetails.recipientPortalToken);
  assert.equal(
    valid.giftDetails.recipientAccessTokenHash,
    sha256Hex(valid.giftDetails.recipientPortalToken!)
  );

  // Also ensure GiftOrderDetails objects with nested recipientAddress validate cleanly
  const nestedRes = validateGiftOrderDetails(valid.giftDetails, 'usedright_delivery');
  assert.equal(nestedRes.valid, true);
  assert.equal(nestedRes.giftDetails?.recipientAddress.street, '18 Awolowo Road, Ikoyi');
});

test('Gift order routes confidential 6-digit PIN to recipient portal and strips all prices/anonymous sender', () => {
  const seed = createInitialMarketplaceState();
  const listing = seed.listings[0];
  const validGift = validateGiftOrderDetails(
    {
      recipientName: 'Chidi Okafor',
      recipientPhone: '08098765432',
      street: '22 Ademola Adetokunbo Crescent, Wuse 2',
      city: 'Wuse 2',
      state: 'Abuja (FCT)',
      deliveryInstructions: 'Ask security for Chidi in Suite 4B.',
      giftMessage: 'Happy Birthday Chidi!',
      senderVisibility: 'anonymous',
      senderDisplayName: DEMO_BUYER.name,
      occasion: 'Birthday',
    },
    'usedright_delivery'
  );
  assert.ok(validGift.giftDetails);

  const checkoutRes = createMultiVendorOrdersFromCheckout(seed, {
    buyerId: DEMO_BUYER.id,
    buyerName: DEMO_BUYER.name,
    buyerEmail: DEMO_BUYER.email,
    buyerPhone: DEMO_BUYER.phone,
    cartItems: [
      {
        id: 'cart-gift-1',
        listing,
        selectedVariation: listing.variations?.[0],
        quantity: 1,
      },
    ],
    deliveryMethod: 'usedright_delivery',
    isGift: true,
    giftDetails: validGift.giftDetails,
    deliveryAddress: validGift.giftDetails.recipientAddress,
  });

  const giftOrder = checkoutRes.childOrders[0];
  assert.equal(giftOrder.isGift, true);

  // Dispatch sets confidential PIN and routes recipient notification instead of purchaser PIN exposure
  const dispatchRes = vendorArrangeDispatch(checkoutRes.state, {
    orderId: giftOrder.id,
    dispatcherOrCourierName: 'GIG Logistics Rider',
    dispatcherPhone: '08055551122',
    dispatchReference: 'GIG-GIFT-901',
    expectedDeliveryWindow: 'Today 2pm - 5pm',
  });
  assert.equal(dispatchRes.error, undefined);
  const dispatchedOrder = dispatchRes.state.orders.find((o) => o.id === giftOrder.id)!;
  assert.match(dispatchedOrder.deliveryVerificationCode || '', /^\d{6}$/);

  const recipientView = buildRecipientSafeOrderView(dispatchedOrder);
  assert.equal(recipientView.senderDisplayMode, 'anonymous');
  assert.equal(recipientView.senderDisplayLabel, 'Anonymous Sender');
  assert.equal(
    recipientView.deliveryVerificationCode,
    dispatchedOrder.deliveryVerificationCode
  );

  // Verify NO price leakage anywhere in serialized recipient view
  const serialized = JSON.stringify(recipientView);
  assert.equal(serialized.includes(String(dispatchedOrder.totalAmount)), false);
  assert.equal(serialized.includes(String(dispatchedOrder.itemPrice)), false);
  assert.equal(serialized.includes('customer_platform_service_fee'), false);
  assert.equal(serialized.includes(DEMO_BUYER.name), false);
});

test('Named Gift order shows sender display name while keeping pricing completely hidden', () => {
  const seed = createInitialMarketplaceState();
  const listing = seed.listings[0];
  const validGift = validateGiftOrderDetails(
    {
      recipientName: 'Seyi Balogun',
      recipientPhone: '08031230000',
      street: '10 Bode Thomas Street, Surulere',
      city: 'Surulere',
      state: 'Lagos State',
      deliveryInstructions: 'Deliver to front desk and verify recipient PIN.',
      giftMessage: 'Happy Graduation Seyi!',
      senderVisibility: 'show_name',
      senderDisplayName: DEMO_BUYER.name,
      occasion: 'Graduation',
    },
    'usedright_delivery'
  );
  assert.ok(validGift.giftDetails);

  const checkoutRes = createMultiVendorOrdersFromCheckout(seed, {
    buyerId: DEMO_BUYER.id,
    buyerName: DEMO_BUYER.name,
    buyerEmail: DEMO_BUYER.email,
    buyerPhone: DEMO_BUYER.phone,
    cartItems: [
      {
        id: 'cart-gift-named-1',
        listing,
        selectedVariation: listing.variations?.[0],
        quantity: 1,
      },
    ],
    deliveryMethod: 'usedright_delivery',
    isGift: true,
    giftDetails: validGift.giftDetails,
    deliveryAddress: validGift.giftDetails.recipientAddress,
  });

  const giftOrder = checkoutRes.childOrders[0];
  const recipientView = buildRecipientSafeOrderView(giftOrder);
  assert.equal(recipientView.senderDisplayMode, 'named');
  assert.equal(recipientView.senderDisplayLabel, DEMO_BUYER.name);
  assert.equal(JSON.stringify(recipientView).includes(String(giftOrder.totalAmount)), false);
});

test('Gift Recipient complaint opens dispute, notifies purchaser, and resolves to buyer refund', () => {
  const seed = createInitialMarketplaceState();
  const listing = seed.listings[0];
  const validGift = validateGiftOrderDetails(
    {
      recipientName: 'Kemi Adeola',
      recipientPhone: '08077778888',
      street: '5 Akin Adesola Street, VI',
      city: 'Victoria Island',
      state: 'Lagos State',
      deliveryInstructions: 'Call Kemi on arrival.',
      senderVisibility: 'show_name',
      senderDisplayName: DEMO_BUYER.name,
    },
    'usedright_delivery'
  );
  assert.ok(validGift.giftDetails);

  const checkoutRes = createMultiVendorOrdersFromCheckout(seed, {
    buyerId: DEMO_BUYER.id,
    buyerName: DEMO_BUYER.name,
    buyerEmail: DEMO_BUYER.email,
    buyerPhone: DEMO_BUYER.phone,
    cartItems: [{ id: 'cart-gift-2', listing, quantity: 1 }],
    deliveryMethod: 'usedright_delivery',
    isGift: true,
    giftDetails: validGift.giftDetails,
    deliveryAddress: validGift.giftDetails.recipientAddress,
  });

  const giftOrder = checkoutRes.childOrders[0];
  assert.equal(giftOrder.isGift, true);

  const complaintRes = submitRecipientProblemReport(checkoutRes.state, {
    orderId: giftOrder.id,
    category: 'Undisclosed defect',
    description: 'Speaker crackles loudly when testing audio above 60% volume.',
    reporterName: giftOrder.giftDetails?.recipientName,
  });
  assert.equal(complaintRes.error, undefined);
  assert.ok(complaintRes.complaint);
  assert.ok(complaintRes.complaint.disputeId);

  const resolvedState = adminResolveDispute(complaintRes.state, {
    disputeId: complaintRes.complaint.disputeId!,
    adminName: 'UsedRight Admin',
    decision: 'refund_buyer',
    outcomeSummary: 'Full refund approved back to original payment method.',
  });

  const buyerNotifs = resolvedState.notifications.filter(
    (n) => n.recipientRole === 'buyer' && n.orderId === giftOrder.id
  );
  assert.ok(buyerNotifs.length >= 1);
  const resolvedOrder = resolvedState.orders.find((o) => o.id === giftOrder.id);
  assert.equal(resolvedOrder?.fulfillmentStatus, 'Refunded');
});

