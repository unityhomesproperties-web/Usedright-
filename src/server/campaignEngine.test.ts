import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUserReferralCode,
  evaluateCampaignsPure,
  isCampaignWithinScheduleAndBudget,
  validateCampaignFundingAuthorization,
  validateCampaignPayloadValues,
  type CampaignDto,
} from './campaignEngine.ts';
import { calculateMultiVendorCheckoutQuote } from '../utils/marketplace.ts';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog.ts';

function makeCampaign(overrides: Partial<CampaignDto>): CampaignDto {
  const now = new Date().toISOString();
  return {
    id: 'camp-test-1',
    vendorId: 'vendor-1',
    title: 'Test Campaign',
    campaignType: 'product_discount',
    discountType: 'percentage',
    discountValue: 10,
    status: 'active',
    fundingSource: 'vendor_funded',
    fundingShares: { vendorPct: 100, platformPct: 0 },
    eligibleListingIds: [],
    eligibleCategories: [],
    comboItems: [],
    promoCode: null,
    budgetNaira: 0,
    spentNaira: 0,
    maxUses: 0,
    usesCount: 0,
    perBuyerLimit: 1,
    minPurchaseQuantity: 1,
    cashbackPercent: 0,
    cashbackMaxNaira: 0,
    freeDeliveryThresholdNaira: 0,
    freeGiftListingId: null,
    referralRewardNaira: 0,
    termsSummary: '',
    editHistory: [],
    complaintCount: 0,
    fulfilmentIssueCount: 0,
    flagReason: null,
    startsAt: null,
    endsAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('Campaign Engine funding authorization prevents vendors from assigning platform subsidy shares', () => {
  const vendorOk = validateCampaignFundingAuthorization({
    actorIsPlatformStaff: false,
    hasPlatformCoFundingAuth: false,
    fundingSource: 'vendor_funded',
    fundingShares: { vendorPct: 100, platformPct: 0 },
  });
  assert.equal(vendorOk.valid, true);

  const vendorCoFundBlocked = validateCampaignFundingAuthorization({
    actorIsPlatformStaff: false,
    hasPlatformCoFundingAuth: false,
    fundingSource: 'shared_funded',
    fundingShares: { vendorPct: 50, platformPct: 50 },
  });
  assert.equal(vendorCoFundBlocked.valid, false);

  const staffWithoutApproveBlocked = validateCampaignFundingAuthorization({
    actorIsPlatformStaff: true,
    hasPlatformCoFundingAuth: false,
    fundingSource: 'usedright_funded',
    fundingShares: { vendorPct: 0, platformPct: 100 },
  });
  assert.equal(staffWithoutApproveBlocked.valid, false);

  const staffApprovedOk = validateCampaignFundingAuthorization({
    actorIsPlatformStaff: true,
    hasPlatformCoFundingAuth: true,
    fundingSource: 'shared_funded',
    fundingShares: { vendorPct: 60, platformPct: 40 },
  });
  assert.equal(staffApprovedOk.valid, true);
});

test('Campaign Engine validates payload bounds and schedule/budget enforcement', () => {
  assert.equal(
    validateCampaignPayloadValues({
      campaignType: 'product_discount',
      discountType: 'percentage',
      discountValue: 90,
      cashbackPercent: 0,
      cashbackMaxNaira: 0,
      freeDeliveryThresholdNaira: 0,
      minPurchaseQuantity: 1,
      budgetNaira: 100000,
      maxUses: 10,
      perBuyerLimit: 1,
    }).valid,
    false
  );

  const nowMs = Date.parse('2026-06-10T12:00:00.000Z');
  assert.equal(
    isCampaignWithinScheduleAndBudget(
      makeCampaign({ status: 'active', budgetNaira: 50000, spentNaira: 50000 }),
      nowMs
    ),
    false
  );
  assert.equal(
    isCampaignWithinScheduleAndBudget(
      makeCampaign({ status: 'active', maxUses: 5, usesCount: 5 }),
      nowMs
    ),
    false
  );
  assert.equal(
    isCampaignWithinScheduleAndBudget(
      makeCampaign({ status: 'flagged' }),
      nowMs
    ),
    false
  );
  assert.equal(
    isCampaignWithinScheduleAndBudget(
      makeCampaign({
        status: 'active',
        startsAt: '2026-06-09T00:00:00.000Z',
        endsAt: '2026-06-12T00:00:00.000Z',
      }),
      nowMs
    ),
    true
  );
});

test('evaluateCampaignsPure evaluates discounts, promo codes, free delivery, cashback, free gifts, and non-withdrawable credits', () => {
  const seed = createInitialMarketplaceState();
  const primaryListing = seed.listings.find((l) => l.status === 'Active' && l.sellerId === 'vendor-1')!;
  const giftListing = seed.listings.find(
    (l) => l.status === 'Active' && l.sellerId === 'vendor-1' && l.id !== primaryListing.id
  )!;

  const cartItems = [{ id: 'ci-1', listing: primaryListing, quantity: 1 }];
  const baseQuote = calculateMultiVendorCheckoutQuote({
    cartItems,
    deliveryMethod: 'usedright_delivery',
    listings: seed.listings,
    vendors: seed.vendors,
    feeConfig: seed.feeConfig,
    deliveryConfig: seed.deliveryConfig,
  });

  const campaigns: CampaignDto[] = [
    makeCampaign({
      id: 'camp-code',
      vendorId: 'vendor-1',
      title: 'Flash Promo Code 10%',
      campaignType: 'flash_sale',
      discountType: 'percentage',
      discountValue: 10,
      promoCode: 'SAVE10',
      budgetNaira: 500_000,
    }),
    makeCampaign({
      id: 'camp-fd',
      vendorId: 'vendor-1',
      title: 'Free Delivery Over 50k',
      campaignType: 'free_delivery',
      discountType: 'free_delivery',
      discountValue: 0,
      freeDeliveryThresholdNaira: 50_000,
    }),
    makeCampaign({
      id: 'camp-cb',
      vendorId: 'vendor-1',
      title: '5% Store Cashback',
      campaignType: 'cashback',
      discountType: 'cashback',
      discountValue: 0,
      cashbackPercent: 5,
      cashbackMaxNaira: 15_000,
    }),
    makeCampaign({
      id: 'camp-gift',
      vendorId: 'vendor-1',
      title: 'Complimentary Gift',
      campaignType: 'free_gift_accessory',
      discountType: 'free_gift',
      discountValue: 0,
      freeGiftListingId: giftListing.id,
    }),
  ];

  const evalRes = evaluateCampaignsPure({
    baseQuote,
    cartItems,
    listings: seed.listings,
    campaigns,
    buyerRedemptionCountsByCampaign: {},
    availableCredits: [
      { id: 'cred-1', remainingNaira: 5000, expiresAt: new Date(Date.now() + 86_400_000) },
      { id: 'cred-expired', remainingNaira: 9000, expiresAt: new Date(Date.now() - 86_400_000) },
    ],
    promoCode: 'save10',
    applyPromoCredits: true,
  });

  assert.equal(evalRes.promoCodeStatus, 'applied');
  assert.equal(evalRes.campaignDiscountTotal, Math.round((primaryListing.price * 10) / 100));
  assert.equal(evalRes.freeDeliverySavingsTotal, baseQuote.vendorGroups[0].vendorDeliveryFee);
  assert.equal(evalRes.promoCreditsAppliedNaira, 5000);
  assert.equal(evalRes.availablePromoCreditsNaira, 5000);
  assert.ok(evalRes.projectedCashbackNaira > 0 && evalRes.projectedCashbackNaira <= 15_000);
  assert.equal(
    evalRes.comboInventoryRequirements.some((r) => r.listingId === giftListing.id),
    true
  );
  assert.equal(
    evalRes.finalPayableNaira,
    Math.max(
      0,
      baseQuote.totalAmount -
        evalRes.campaignDiscountTotal -
        evalRes.freeDeliverySavingsTotal -
        evalRes.promoCreditsAppliedNaira
    )
  );

  // Deterministic referral code format
  assert.match(buildUserReferralCode('user-123'), /^UR-[A-F0-9]{6}$/);
});
