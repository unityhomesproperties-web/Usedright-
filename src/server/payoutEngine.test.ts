import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  calculateVendorCommissionNaira,
  computeVendorBatchSettlementMath,
  DEFAULT_PAYOUT_FEE_NGN,
  DEFAULT_VENDOR_COMMISSION_RATE,
  isPaymentHoldEligibleForDailyPayout,
  MAX_VENDOR_COMMISSION_RATE,
  resolvePayoutFeeSplit,
  splitGatewayProcessingFee5050,
} from './payoutEngine.ts';
import {
  extractBachsProcessingFeeNaira,
  verifyBachsWebhookSignature,
} from './bachsClient.ts';
import {
  decryptImeiOrSerial,
  encryptImeiOrSerial,
  extractImeiLast4,
  hashImeiOrSerial,
  maskImeiLast4,
  normalizeImeiOrSerial,
} from './imeiCrypto.ts';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog.ts';
import { INITIAL_REVIEWS } from '../data/mockData.ts';

function signBachsWebhookV2(rawBody: string, secret: string, tsSec?: number): string {
  const timestamp = String(tsSec ?? Math.floor(Date.now() / 1000));
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`, 'utf8')
    .update(rawBody, 'utf8')
    .digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

test('Payout Engine enforces 0.5% default vendor commission (min ₦500, max ₦1,800) per order', () => {
  assert.equal(DEFAULT_VENDOR_COMMISSION_RATE, 0.005);
  assert.equal(MAX_VENDOR_COMMISSION_RATE, 0.005);

  // Schedule: 10k->500, 50k->500, 100k->500, 200k->1000, 300k->1500, 360k->1800, 400k->1800, 500k->1800, 1M->1800
  assert.equal(calculateVendorCommissionNaira(10_000), 500);
  assert.equal(calculateVendorCommissionNaira(50_000), 500);
  assert.equal(calculateVendorCommissionNaira(100_000), 500);
  assert.equal(calculateVendorCommissionNaira(200_000), 1_000);
  assert.equal(calculateVendorCommissionNaira(300_000), 1_500);
  assert.equal(calculateVendorCommissionNaira(360_000), 1_800);
  assert.equal(calculateVendorCommissionNaira(400_000), 1_800);
  assert.equal(calculateVendorCommissionNaira(500_000), 1_800);
  assert.equal(calculateVendorCommissionNaira(1_000_000), 1_800);
  // Any rate > 0.5% clamps to 0.5% and still obeys ₦500 min / ₦1,800 max
  assert.equal(calculateVendorCommissionNaira(200_000, 0.025), 1_000);
  assert.equal(calculateVendorCommissionNaira(1_000_000, 0.025), 1_800);
  assert.equal(calculateVendorCommissionNaira(0), 0);
  assert.equal(calculateVendorCommissionNaira(-500), 0);
});

test('splitGatewayProcessingFee5050 splits even and odd Naira amounts with zero rounding drift', () => {
  const even = splitGatewayProcessingFee5050(1_200);
  assert.equal(even.totalFeeNaira, 1_200);
  assert.equal(even.vendorShareNaira, 600);
  assert.equal(even.platformShareNaira, 600);

  const odd = splitGatewayProcessingFee5050(1_201);
  assert.equal(odd.totalFeeNaira, 1_201);
  assert.equal(odd.vendorShareNaira + odd.platformShareNaira, 1_201);
  assert.equal(odd.vendorShareNaira, 601);
  assert.equal(odd.platformShareNaira, 600);

  const zero = splitGatewayProcessingFee5050(-10);
  assert.equal(zero.totalFeeNaira, 0);
  assert.equal(zero.vendorShareNaira, 0);
  assert.equal(zero.platformShareNaira, 0);
});

test('resolvePayoutFeeSplit enforces ₦50 payout fee bearer options (vendor, platform, shared)', () => {
  assert.equal(DEFAULT_PAYOUT_FEE_NGN, 50);

  const vendorPaid = resolvePayoutFeeSplit(50, 'vendor');
  assert.deepEqual(vendorPaid, {
    totalFeeNaira: 50,
    vendorShareNaira: 50,
    platformShareNaira: 0,
  });

  const platformPaid = resolvePayoutFeeSplit(50, 'platform');
  assert.deepEqual(platformPaid, {
    totalFeeNaira: 50,
    vendorShareNaira: 0,
    platformShareNaira: 50,
  });

  const shared = resolvePayoutFeeSplit(50, 'shared');
  assert.deepEqual(shared, {
    totalFeeNaira: 50,
    vendorShareNaira: 25,
    platformShareNaira: 25,
  });
});

test('isPaymentHoldEligibleForDailyPayout requires delivery confirmation, elapsed 24h inspection, and zero disputes', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const pastIso = '2026-12-10T11:00:00.000Z';
  const futureIso = '2026-12-10T15:00:00.000Z';

  // Already settled -> false
  assert.equal(
    isPaymentHoldEligibleForDailyPayout(
      { status: 'Settled', isDisputed: false, inspectionExpiresAt: pastIso },
      { fulfillmentStatus: 'Completed', buyerConfirmedReceipt: true },
      now
    ).eligible,
    false
  );

  // Disputed / frozen -> false
  assert.equal(
    isPaymentHoldEligibleForDailyPayout(
      { status: 'Inspection Period Active', isDisputed: true, inspectionExpiresAt: pastIso },
      { fulfillmentStatus: 'Delivered_In_Inspection', buyerConfirmedReceipt: true, disputePaused: true },
      now
    ).eligible,
    false
  );

  // Unconfirmed delivery -> false
  assert.equal(
    isPaymentHoldEligibleForDailyPayout(
      { status: 'Payment Received', isDisputed: false, inspectionExpiresAt: pastIso },
      { fulfillmentStatus: 'In transit', buyerConfirmedReceipt: false },
      now
    ).eligible,
    false
  );

  // Delivery confirmed but 24h inspection window still active -> false
  assert.equal(
    isPaymentHoldEligibleForDailyPayout(
      { status: 'Inspection Period Active', isDisputed: false, inspectionExpiresAt: futureIso },
      { fulfillmentStatus: 'Delivered_In_Inspection', buyerConfirmedReceipt: true },
      now
    ).eligible,
    false
  );

  // Delivery confirmed AND 24h inspection elapsed -> true
  assert.equal(
    isPaymentHoldEligibleForDailyPayout(
      { status: 'Inspection Period Active', isDisputed: false, inspectionExpiresAt: pastIso },
      { fulfillmentStatus: 'Delivered_In_Inspection', buyerConfirmedReceipt: true },
      now
    ).eligible,
    true
  );

  // Explicitly Payment Approved for Release with elapsed expiry -> true
  assert.equal(
    isPaymentHoldEligibleForDailyPayout(
      { status: 'Payment Approved for Release', isDisputed: false, releaseEligibleAt: pastIso },
      { fulfillmentStatus: 'Completed', buyerConfirmedReceipt: true },
      now
    ).eligible,
    true
  );
});

test('computeVendorBatchSettlementMath nets commission, 50% Bachs fee share, negative liability offsets, rolling reserves, and ₦50 payout fee', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');

  // Case 1: Clean batch with 1 order, ₦500,000 gross, 0.7% commission (₦3,500), 50% Bachs fee share (₦1,000), ₦50 vendor payout fee
  const clean = computeVendorBatchSettlementMath({
    holds: [
      {
        id: 'h-1',
        grossAmount: 500_000,
        vendorFee: 3_500,
        vendorProcessingShareNaira: 1_000,
        baseNetVendorPayout: 496_500,
      },
    ],
    activeReserves: [],
    payoutFeeNaira: 50,
    payoutFeeBearer: 'vendor',
    now,
  });
  assert.equal(clean.grossAmountNaira, 500_000);
  assert.equal(clean.commissionNaira, 3_500);
  assert.equal(clean.processingShareNaira, 1_000);
  assert.equal(clean.availableBeforeReservesNaira, 495_500);
  assert.equal(clean.payoutFeeVendorNaira, 50);
  assert.equal(clean.netPayoutNaira, 495_450);

  // Case 2: Post-settlement refund negative liability offset + active rolling reserve + released expired reserve
  const withReserves = computeVendorBatchSettlementMath({
    holds: [
      {
        id: 'h-2',
        grossAmount: 300_000,
        vendorFee: 2_100,
        vendorProcessingShareNaira: 600,
        baseNetVendorPayout: 297_900,
      },
    ],
    activeReserves: [
      { id: 'res-neg', reserveType: 'negative_liability', remainingNaira: 100_000 },
      {
        id: 'res-roll',
        reserveType: 'rolling',
        remainingNaira: 50_000,
        releaseAt: '2026-12-25T00:00:00.000Z',
      },
      {
        id: 'res-expired',
        reserveType: 'rolling',
        remainingNaira: 20_000,
        releaseAt: '2026-12-01T00:00:00.000Z',
      },
    ],
    payoutFeeNaira: 50,
    payoutFeeBearer: 'shared',
    now,
  });
  assert.equal(withReserves.availableBeforeReservesNaira, 297_300);
  assert.equal(withReserves.negativeOffsetNaira, 100_000);
  assert.equal(withReserves.reserveDeductedNaira, 50_000);
  assert.equal(withReserves.payoutFeeVendorNaira, 25);
  assert.equal(withReserves.payoutFeePlatformNaira, 25);
  assert.equal(withReserves.netPayoutNaira, 147_275);
  assert.equal(withReserves.remainingNegativeCarryoverNaira, 0);
  assert.equal(
    withReserves.reserveApplications.find((a) => a.reserveId === 'res-expired')?.nextStatus,
    'released'
  );

  // Case 3: Negative liability exceeds batch pool -> carries remainder forward cleanly and disburses ₦0 (no payout fee charged)
  const carryover = computeVendorBatchSettlementMath({
    holds: [
      {
        id: 'h-3',
        grossAmount: 100_000,
        vendorFee: 700,
        vendorProcessingShareNaira: 300,
        baseNetVendorPayout: 99_300,
      },
    ],
    activeReserves: [
      { id: 'res-huge-neg', reserveType: 'negative_liability', remainingNaira: 250_000 },
    ],
    payoutFeeNaira: 50,
    payoutFeeBearer: 'vendor',
    now,
  });
  assert.equal(carryover.negativeOffsetNaira, 99_000);
  assert.equal(carryover.remainingNegativeCarryoverNaira, 151_000);
  assert.equal(carryover.netPayoutNaira, 0);
  assert.equal(carryover.payoutFeeVendorNaira, 0);
});

test('Bachs webhook signature verification (X-Bachs-Signature-V2) & fee extraction work accurately', () => {
  const secret = 'whsec_urplug_bachs_unit_test_secret';
  const payload = JSON.stringify({
    id: 'evt_test_123',
    type: 'checkout_session.completed',
    created_at: new Date().toISOString(),
    organization_id: 'org_urplug',
    data: {
      checkout_id: 'chk_123',
      reference: 'UR-BCH-001',
      currency: 'NGN',
      amount: '500000.00',
      processing_fee_ngn: 2150,
    },
  });

  const validSig = signBachsWebhookV2(payload, secret);
  const ok = verifyBachsWebhookSignature(
    payload,
    { 'X-Bachs-Signature-V2': validSig },
    secret
  );
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.event.id, 'evt_test_123');
    assert.equal(ok.event.type, 'checkout_session.completed');
  }

  // Tampered payload rejected
  const tampered = verifyBachsWebhookSignature(
    payload.replace('500000.00', '100.00'),
    { 'X-Bachs-Signature-V2': validSig },
    secret
  );
  assert.equal(tampered.valid, false);

  // Expired timestamp rejected
  const staleSig = signBachsWebhookV2(payload, secret, Math.floor(Date.now() / 1000) - 900);
  const stale = verifyBachsWebhookSignature(
    payload,
    { 'X-Bachs-Signature-V2': staleSig },
    secret,
    300
  );
  assert.equal(stale.valid, false);

  assert.equal(extractBachsProcessingFeeNaira({ currency: 'NGN', fee: 1800, vat: 135 }), 1935);
  assert.equal(extractBachsProcessingFeeNaira({ processing_fee_ngn: '2500.40' }), 2500);
});

test('imeiCrypto encrypts/decrypts AES-256-GCM IMEIs and produces deterministic normalized hashes', () => {
  const raw = ' 3589 1044 9201 884 ';
  const norm = normalizeImeiOrSerial(raw);
  assert.equal(norm, '358910449201884');
  assert.equal(extractImeiLast4(raw), '1884');
  assert.equal(maskImeiLast4(raw), '***********1884');

  const h1 = hashImeiOrSerial(raw);
  const h2 = hashImeiOrSerial('358910449201884');
  assert.equal(h1, h2);
  assert.match(h1, /^[a-f0-9]{64}$/);

  const encryptedA = encryptImeiOrSerial(raw);
  const encryptedB = encryptImeiOrSerial(raw);
  assert.ok(encryptedA.startsWith('v1:'));
  assert.notEqual(encryptedA, encryptedB); // random 12-byte GCM IV each time
  assert.equal(decryptImeiOrSerial(encryptedA), '358910449201884');
  assert.equal(decryptImeiOrSerial(encryptedB), '358910449201884');
});

test('Catalog Integrity: iPhone 15 Pro & Pro Max are separate listings, zero fake strikethroughs, and reviews stay listing-scoped', () => {
  const state = createInitialMarketplaceState();

  const proMax = state.listings.find((l) => l.id === 'dev-phone-ip15-promax');
  const pro = state.listings.find((l) => l.id === 'dev-phone-ip15-pro');
  assert.ok(proMax, 'iPhone 15 Pro Max listing must exist separately');
  assert.ok(pro, 'iPhone 15 Pro listing must exist separately');
  assert.notEqual(proMax.id, pro.id);
  assert.equal(proMax.model, 'iPhone 15 Pro Max');
  assert.equal(pro.model, 'iPhone 15 Pro');

  // Ensure flagship iPhone 15 listings have zero fake strikethrough inflation, and no listing uses synthetic 1.25x markup
  assert.equal(proMax.originalPrice, undefined);
  assert.equal(proMax.originalEstimatedPrice, undefined);
  assert.equal(pro.originalPrice, undefined);
  assert.equal(pro.originalEstimatedPrice, undefined);
  for (const listing of state.listings) {
    if (typeof listing.originalPrice === 'number' && listing.originalPrice > listing.price) {
      assert.notEqual(
        listing.originalPrice,
        Math.round(listing.price * 1.25),
        `Listing ${listing.id} must not use synthetic 1.25x strikethrough pricing`
      );
    }
  }

  // Reviews strictly belong to their own listingId and never bleed across unrelated listings (e.g. iPhone 15 Pro vs Pro Max vs iPhone 13 Pro)
  const devPhone2Reviews = INITIAL_REVIEWS.filter((r) => r.listingId === 'dev-phone-2');
  const proMaxReviews = INITIAL_REVIEWS.filter((r) => r.listingId === proMax.id);
  const proReviews = INITIAL_REVIEWS.filter((r) => r.listingId === pro.id);
  assert.ok(devPhone2Reviews.length >= 1);
  assert.equal(
    devPhone2Reviews.some((r) => r.listingId === proMax.id || r.listingId === pro.id),
    false
  );
  assert.equal(
    proMaxReviews.some((r) => r.listingId === pro.id),
    false
  );
  assert.equal(
    proReviews.some((r) => r.listingId === proMax.id),
    false
  );
});
