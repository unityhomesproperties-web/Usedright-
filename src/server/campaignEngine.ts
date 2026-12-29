import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  birthdayRewardCampaigns,
  campaignRedemptions,
  listings as listingsTable,
  orderCampaignSnapshots,
  parentOrders,
  platformSettings,
  promotionalCredits,
  promotionsCampaigns,
  referralClaims,
  users,
  vendors as vendorsTable,
} from '../db/schema.ts';
import type {
  CartItem,
  DeliveryConfig,
  DeliveryMethod,
  DeviceListing,
  PlatformFeeConfig,
  StarterPackDto,
  VendorStorefront,
} from '../types/marketplace.ts';
import {
  calculateCustomerServiceFeeKobo,
  calculateMultiVendorCheckoutQuote,
  calculateVendorServiceFeeKobo,
  fromKoboRound,
  toKobo,
  type MultiVendorCheckoutQuote,
} from '../utils/marketplace.ts';
import { resolveAppEnvironment } from './environment.ts';
import { emitRealtimeEvent } from './realtimeHub.ts';
import { appendImmutableAuditLog, HttpDomainError } from './repository.ts';
import { formatNairaServer, insertNotificationIdempotent } from './wishlistNotifications.ts';

export const CAMPAIGN_TYPES = [
  'product_discount',
  'flash_sale',
  'black_friday',
  'starter_pack',
  'free_delivery',
  'discounted_delivery',
  'combo_deal',
  'free_gift_accessory',
  'buy_more_save_more',
  'cashback',
  'loyalty_seasonal',
  'referral_reward',
] as const;

export type CampaignType = (typeof CAMPAIGN_TYPES)[number];

export const CAMPAIGN_FUNDING_SOURCES = [
  'vendor_funded',
  'usedright_funded',
  'shared_funded',
  'partner_funded',
] as const;

export type CampaignFundingSource = (typeof CAMPAIGN_FUNDING_SOURCES)[number];

export interface CampaignDto {
  id: string;
  vendorId: string | null;
  vendorName?: string;
  title: string;
  campaignType: CampaignType;
  discountType: 'fixed' | 'percentage' | 'free_delivery' | 'cashback' | 'free_gift' | 'credit';
  discountValue: number;
  status: 'active' | 'draft' | 'paused' | 'ended' | 'flagged';
  fundingSource: CampaignFundingSource;
  fundingShares: { vendorPct: number; platformPct: number; partnerPct?: number };
  eligibleListingIds: string[];
  eligibleCategories: string[];
  comboItems: Array<{ listingId: string; title?: string; quantity: number }>;
  promoCode: string | null;
  budgetNaira: number;
  spentNaira: number;
  maxUses: number;
  usesCount: number;
  perBuyerLimit: number;
  minPurchaseQuantity: number;
  cashbackPercent: number;
  cashbackMaxNaira: number;
  freeDeliveryThresholdNaira: number;
  freeGiftListingId: string | null;
  referralRewardNaira: number;
  termsSummary: string;
  editHistory: Array<Record<string, unknown>>;
  complaintCount: number;
  fulfilmentIssueCount: number;
  flagReason: string | null;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppliedCampaignLineDto {
  campaignId: string;
  campaignTitle: string;
  campaignType: CampaignType;
  vendorId: string | null;
  fundingSource: CampaignFundingSource;
  fundingShares: { vendorPct: number; platformPct: number; partnerPct?: number };
  discountAppliedNaira: number;
  cashbackAwardedNaira: number;
  freeDeliveryCoveredNaira: number;
  freeGiftListingId: string | null;
  freeGiftTitle?: string | null;
  promoCode?: string | null;
}

export interface CampaignCheckoutEvaluation {
  baseQuote: MultiVendorCheckoutQuote;
  recalculatedQuote?: MultiVendorCheckoutQuote;
  campaignDiscountTotal: number;
  freeDeliverySavingsTotal: number;
  promoCreditsAppliedNaira: number;
  projectedCashbackNaira: number;
  finalPayableNaira: number;
  appliedCampaigns: AppliedCampaignLineDto[];
  promoCodeStatus: 'none' | 'applied' | 'invalid';
  promoCodeMessage?: string;
  availablePromoCreditsNaira: number;
  usedCreditIds: Array<{ creditId: string; deductNaira: number }>;
  comboInventoryRequirements: Array<{ listingId: string; quantity: number; title?: string }>;
}

export function mapCampaignRowToDto(
  row: typeof promotionsCampaigns.$inferSelect,
  vendorName?: string
): CampaignDto {
  return {
    id: row.id,
    vendorId: row.vendorId ?? null,
    ...(vendorName ? { vendorName } : {}),
    title: row.title,
    campaignType: row.campaignType as CampaignType,
    discountType: (row.discountType || 'fixed') as CampaignDto['discountType'],
    discountValue: row.discountValue,
    status: row.status as CampaignDto['status'],
    fundingSource: (row.fundingSource || 'vendor_funded') as CampaignFundingSource,
    fundingShares: row.fundingShares || { vendorPct: 100, platformPct: 0 },
    eligibleListingIds: Array.isArray(row.eligibleListingIds) ? row.eligibleListingIds : [],
    eligibleCategories: Array.isArray(row.eligibleCategories) ? row.eligibleCategories : [],
    comboItems: Array.isArray(row.comboItems) ? row.comboItems : [],
    promoCode: row.promoCode || null,
    budgetNaira: row.budgetNaira,
    spentNaira: row.spentNaira,
    maxUses: row.maxUses,
    usesCount: row.usesCount,
    perBuyerLimit: row.perBuyerLimit,
    minPurchaseQuantity: row.minPurchaseQuantity,
    cashbackPercent: row.cashbackPercent,
    cashbackMaxNaira: row.cashbackMaxNaira,
    freeDeliveryThresholdNaira: row.freeDeliveryThresholdNaira,
    freeGiftListingId: row.freeGiftListingId || null,
    referralRewardNaira: row.referralRewardNaira,
    termsSummary: row.termsSummary || '',
    editHistory: Array.isArray(row.editHistory) ? row.editHistory : [],
    complaintCount: row.complaintCount,
    fulfilmentIssueCount: row.fulfilmentIssueCount,
    flagReason: row.flagReason || null,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function validateCampaignFundingAuthorization(params: {
  actorIsPlatformStaff: boolean;
  hasPlatformCoFundingAuth: boolean;
  fundingSource: CampaignFundingSource;
  fundingShares: { vendorPct: number; platformPct: number; partnerPct?: number };
}): { valid: boolean; error?: string } {
  const vendorPct = Math.round(Number(params.fundingShares.vendorPct || 0));
  const platformPct = Math.round(Number(params.fundingShares.platformPct || 0));
  const partnerPct = Math.round(Number(params.fundingShares.partnerPct || 0));

  if (vendorPct < 0 || platformPct < 0 || partnerPct < 0 || vendorPct + platformPct + partnerPct !== 100) {
    return { valid: false, error: 'Funding shares must be non-negative percentages totaling 100%.' };
  }

  if (params.fundingSource === 'vendor_funded' && (vendorPct !== 100 || platformPct !== 0 || partnerPct !== 0)) {
    return { valid: false, error: 'Vendor-funded campaigns must assign 100% funding share to the vendor.' };
  }

  if (!params.actorIsPlatformStaff) {
    if (params.fundingSource !== 'vendor_funded' || platformPct > 0 || partnerPct > 0) {
      return {
        valid: false,
        error: 'Vendors can only publish 100% vendor-funded campaigns. Platform or co-funded shares require UrPlug authorization.',
      };
    }
  } else if (
    (params.fundingSource === 'usedright_funded' || params.fundingSource === 'shared_funded' || platformPct > 0) &&
    !params.hasPlatformCoFundingAuth
  ) {
    return {
      valid: false,
      error: 'Platform-funded or co-funded campaigns require explicit finance/promotions authorization.',
    };
  }

  return { valid: true };
}

export function validateCampaignPayloadValues(input: {
  campaignType: CampaignType;
  discountType: string;
  discountValue: number;
  cashbackPercent: number;
  cashbackMaxNaira: number;
  freeDeliveryThresholdNaira: number;
  minPurchaseQuantity: number;
  budgetNaira: number;
  maxUses: number;
  perBuyerLimit: number;
  startsAt?: string | null;
  endsAt?: string | null;
}): { valid: boolean; error?: string } {
  if (input.discountValue < 0) return { valid: false, error: 'Discount value cannot be negative.' };
  if (input.discountType === 'percentage' && input.discountValue > 85) {
    return { valid: false, error: 'Percentage discount cannot exceed 85%.' };
  }
  if (input.cashbackPercent < 0 || input.cashbackPercent > 30) {
    return { valid: false, error: 'Cashback percentage must be between 0% and 30%.' };
  }
  if (input.budgetNaira < 0 || input.maxUses < 0 || input.perBuyerLimit < 0) {
    return { valid: false, error: 'Budget and usage caps must be non-negative.' };
  }
  if (input.minPurchaseQuantity < 1) {
    return { valid: false, error: 'Minimum purchase quantity must be at least 1.' };
  }
  if (input.startsAt && input.endsAt) {
    const s = new Date(input.startsAt).getTime();
    const e = new Date(input.endsAt).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) {
      return { valid: false, error: 'Campaign end date must be strictly after the start date.' };
    }
  }
  return { valid: true };
}

export function isCampaignWithinScheduleAndBudget(
  campaign: Pick<
    CampaignDto,
    'status' | 'startsAt' | 'endsAt' | 'budgetNaira' | 'spentNaira' | 'maxUses' | 'usesCount'
  >,
  nowMs: number = Date.now()
): boolean {
  if (campaign.status !== 'active') return false;
  if (campaign.startsAt) {
    const startMs = new Date(campaign.startsAt).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (campaign.endsAt) {
    const endMs = new Date(campaign.endsAt).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  if (campaign.maxUses > 0 && campaign.usesCount >= campaign.maxUses) return false;
  if (campaign.budgetNaira > 0 && campaign.spentNaira >= campaign.budgetNaira) return false;
  return true;
}

/**
 * Pure server-side campaign & promotional credit evaluator.
 */
export function evaluateCampaignsPure(params: {
  baseQuote: MultiVendorCheckoutQuote;
  cartItems: CartItem[];
  listings: DeviceListing[];
  campaigns: CampaignDto[];
  buyerRedemptionCountsByCampaign: Record<string, number>;
  availableCredits: Array<{ id: string; remainingNaira: number; expiresAt: Date; minOrderNaira?: number | null }>;
  promoCode?: string | null;
  applyPromoCredits?: boolean;
  now?: Date;
}): CampaignCheckoutEvaluation {
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const normalizedCode = String(params.promoCode || '').trim().toUpperCase();
  const listingById = new Map(params.listings.map((l) => [l.id, l]));

  const activeCampaigns = params.campaigns.filter((c) => {
    if (!isCampaignWithinScheduleAndBudget(c, nowMs)) return false;
    const usedByBuyer = params.buyerRedemptionCountsByCampaign[c.id] || 0;
    if (c.perBuyerLimit > 0 && usedByBuyer >= c.perBuyerLimit) return false;
    return true;
  });

  const remainingBudgetByCampaign = new Map<string, number>();
  const checkoutUsesByCampaign = new Map<string, number>();
  const getRemainingBudget = (c: CampaignDto) => {
    if (c.budgetNaira <= 0) return Number.MAX_SAFE_INTEGER;
    if (!remainingBudgetByCampaign.has(c.id)) {
      remainingBudgetByCampaign.set(c.id, Math.max(0, c.budgetNaira - c.spentNaira));
    }
    return remainingBudgetByCampaign.get(c.id)!;
  };
  const canUseCampaignAgainInCheckout = (c: CampaignDto) => {
    const inCheckout = checkoutUsesByCampaign.get(c.id) || 0;
    const priorBuyer = params.buyerRedemptionCountsByCampaign[c.id] || 0;
    if (c.perBuyerLimit > 0 && priorBuyer + inCheckout >= c.perBuyerLimit) return false;
    if (c.maxUses > 0 && c.usesCount + inCheckout >= c.maxUses) return false;
    if (c.budgetNaira > 0 && getRemainingBudget(c) <= 0) return false;
    return true;
  };
  const recordCampaignUsage = (c: CampaignDto, spendNaira: number) => {
    checkoutUsesByCampaign.set(c.id, (checkoutUsesByCampaign.get(c.id) || 0) + 1);
    if (c.budgetNaira > 0 && spendNaira > 0) {
      remainingBudgetByCampaign.set(c.id, Math.max(0, getRemainingBudget(c) - spendNaira));
    }
  };

  let promoCodeMatched = false;
  let campaignDiscountTotal = 0;
  let freeDeliverySavingsTotal = 0;
  let projectedCashbackNaira = 0;
  const vendorDiscountByVendorId = new Map<string, number>();
  const vendorFundedMerchDiscountByVendorId = new Map<string, number>();
  const vendorFundedDeliveryByVendorId = new Map<string, number>();
  const freeDeliveryByVendorId = new Map<string, number>();
  const getVendorFundingRatio = (c: CampaignDto): number => {
    if (c.fundingSource === 'usedright_funded' || c.fundingSource === 'partner_funded') return 0;
    if (c.fundingSource === 'vendor_funded') return 1;
    const pct = Number(c.fundingShares?.vendorPct ?? 0);
    return Math.max(0, Math.min(100, pct)) / 100;
  };
  const appliedCampaigns: AppliedCampaignLineDto[] = [];
  const comboReqMap = new Map<string, { listingId: string; quantity: number; title?: string }>();

  // Track combo bundle listings natively in cart (so component stock is locked atomically)
  for (const ci of params.cartItems) {
    const bundleComponents = (ci.listing as any).bundleItems as
      | Array<{ listingId: string; title?: string; quantity?: number }>
      | undefined;
    if (Array.isArray(bundleComponents) && bundleComponents.length > 0) {
      for (const comp of bundleComponents) {
        if (!comp?.listingId) continue;
        const addQty = Math.max(1, Number(comp.quantity || 1)) * Math.max(1, ci.quantity);
        const existing = comboReqMap.get(comp.listingId);
        comboReqMap.set(comp.listingId, {
          listingId: comp.listingId,
          title: comp.title || existing?.title,
          quantity: (existing?.quantity || 0) + addQty,
        });
      }
    }
  }

  for (const group of params.baseQuote.vendorGroups) {
    const groupQty = group.items.reduce((sum, i) => sum + i.quantity, 0);
    const matchingForGroup = activeCampaigns.filter((c) => !c.vendorId || c.vendorId === group.vendorId);

    // Separate delivery, cashback, free gift, and price-discount campaigns
    let bestDiscountCampaign: { camp: CampaignDto; amount: number } | null = null;

    for (const camp of matchingForGroup) {
      if (!canUseCampaignAgainInCheckout(camp)) continue;

      // Check promo code requirement if campaign has one OR if user typed a code
      const campCode = (camp.promoCode || '').trim().toUpperCase();
      if (campCode) {
        if (!normalizedCode || normalizedCode !== campCode) continue;
        promoCodeMatched = true;
      }

      // Compute eligible items within this vendor group
      const eligibleItems = group.items.filter((it) => {
        if (camp.eligibleListingIds.length > 0 && !camp.eligibleListingIds.includes(it.listing.id)) {
          return false;
        }
        if (
          camp.eligibleCategories.length > 0 &&
          !camp.eligibleCategories.includes(it.listing.category)
        ) {
          return false;
        }
        return true;
      });
      if (eligibleItems.length === 0) continue;

      const eligibleQty = eligibleItems.reduce((sum, i) => sum + i.quantity, 0);
      if (eligibleQty < Math.max(1, camp.minPurchaseQuantity || 1)) continue;
      const eligibleSubtotal = eligibleItems.reduce((sum, i) => sum + i.lineSubtotal, 0);
      const remainingBudget = getRemainingBudget(camp);

      if (camp.campaignType === 'free_delivery' || camp.campaignType === 'discounted_delivery') {
        if (
          group.vendorDeliveryFee > 0 &&
          group.vendorSubtotal >= Math.max(0, camp.freeDeliveryThresholdNaira || 0)
        ) {
          const rawCovered =
            camp.campaignType === 'free_delivery'
              ? group.vendorDeliveryFee
              : camp.discountType === 'percentage'
              ? Math.round((group.vendorDeliveryFee * Math.min(100, Math.max(0, camp.discountValue))) / 100)
              : Math.round(Math.max(0, camp.discountValue));
          const covered = Math.min(rawCovered, group.vendorDeliveryFee, remainingBudget);
          if (covered > 0 && !appliedCampaigns.some((a) => a.vendorId === group.vendorId && a.freeDeliveryCoveredNaira > 0)) {
            freeDeliverySavingsTotal += covered;
            freeDeliveryByVendorId.set(
              group.vendorId,
              (freeDeliveryByVendorId.get(group.vendorId) || 0) + covered
            );
            const vendorDelivShare = Math.round(covered * getVendorFundingRatio(camp));
            if (vendorDelivShare > 0) {
              vendorFundedDeliveryByVendorId.set(
                group.vendorId,
                (vendorFundedDeliveryByVendorId.get(group.vendorId) || 0) + vendorDelivShare
              );
            }
            recordCampaignUsage(camp, covered);
            appliedCampaigns.push({
              campaignId: camp.id,
              campaignTitle: camp.title,
              campaignType: camp.campaignType,
              vendorId: camp.vendorId,
              fundingSource: camp.fundingSource,
              fundingShares: camp.fundingShares,
              discountAppliedNaira: 0,
              cashbackAwardedNaira: 0,
              freeDeliveryCoveredNaira: covered,
              freeGiftListingId: null,
              promoCode: camp.promoCode,
            });
          }
        }
        continue;
      }

      if (camp.campaignType === 'cashback') {
        if (camp.cashbackPercent > 0) {
          const rawCb = Math.round((eligibleSubtotal * camp.cashbackPercent) / 100);
          const capCb = camp.cashbackMaxNaira > 0 ? Math.min(rawCb, camp.cashbackMaxNaira) : rawCb;
          const boundedCb = Math.min(capCb, remainingBudget);
          if (boundedCb > 0) {
            projectedCashbackNaira += boundedCb;
            recordCampaignUsage(camp, boundedCb);
            appliedCampaigns.push({
              campaignId: camp.id,
              campaignTitle: camp.title,
              campaignType: camp.campaignType,
              vendorId: camp.vendorId,
              fundingSource: camp.fundingSource,
              fundingShares: camp.fundingShares,
              discountAppliedNaira: 0,
              cashbackAwardedNaira: boundedCb,
              freeDeliveryCoveredNaira: 0,
              freeGiftListingId: null,
              promoCode: camp.promoCode,
            });
          }
        }
        continue;
      }

      if (camp.campaignType === 'free_gift_accessory' && camp.freeGiftListingId) {
        const giftListing = listingById.get(camp.freeGiftListingId);
        if (giftListing && giftListing.status === 'Active' && (giftListing.stockQuantity ?? 0) > 0) {
          recordCampaignUsage(camp, 0);
          appliedCampaigns.push({
            campaignId: camp.id,
            campaignTitle: camp.title,
            campaignType: camp.campaignType,
            vendorId: camp.vendorId,
            fundingSource: camp.fundingSource,
            fundingShares: camp.fundingShares,
            discountAppliedNaira: 0,
            cashbackAwardedNaira: 0,
            freeDeliveryCoveredNaira: 0,
            freeGiftListingId: giftListing.id,
            freeGiftTitle: giftListing.title,
            promoCode: camp.promoCode,
          });
          const existingReq = comboReqMap.get(giftListing.id);
          comboReqMap.set(giftListing.id, {
            listingId: giftListing.id,
            title: giftListing.title,
            quantity: (existingReq?.quantity || 0) + 1,
          });
        }
        continue;
      }

      // Monetary discount campaigns: product_discount, flash_sale, black_friday, starter_pack, combo_deal, buy_more_save_more, loyalty_seasonal, referral_reward
      if (
        (camp.campaignType === 'combo_deal' || camp.campaignType === 'starter_pack') &&
        camp.comboItems.length > 0
      ) {
        const allComboInCart = camp.comboItems.every((ci) => {
          const inGroup = group.items.find((i) => i.listing.id === ci.listingId);
          return Boolean(inGroup && inGroup.quantity >= Math.max(1, ci.quantity || 1));
        });
        if (!allComboInCart) continue;

        // Reserve component stock atomically for Starter Packs & Combo Deals
        for (const ci of camp.comboItems) {
          const requiredQty = Math.max(1, ci.quantity || 1);
          const existingReq = comboReqMap.get(ci.listingId);
          if (!existingReq || existingReq.quantity < requiredQty) {
            comboReqMap.set(ci.listingId, {
              listingId: ci.listingId,
              title: ci.title || existingReq?.title,
              quantity: requiredQty,
            });
          }
        }
      }

      if (camp.campaignType === 'buy_more_save_more' && groupQty < Math.max(2, camp.minPurchaseQuantity)) {
        continue;
      }

      let rawDiscount = 0;
      if (camp.discountType === 'percentage') {
        rawDiscount = Math.round((eligibleSubtotal * Math.min(85, camp.discountValue)) / 100);
      } else {
        rawDiscount = Math.round(camp.discountValue);
      }
      const bounded = Math.min(rawDiscount, eligibleSubtotal, remainingBudget);
      if (bounded > 0 && (!bestDiscountCampaign || bounded > bestDiscountCampaign.amount)) {
        bestDiscountCampaign = { camp, amount: bounded };
      }
    }

    if (bestDiscountCampaign) {
      campaignDiscountTotal += bestDiscountCampaign.amount;
      vendorDiscountByVendorId.set(
        group.vendorId,
        (vendorDiscountByVendorId.get(group.vendorId) || 0) + bestDiscountCampaign.amount
      );
      const vendorMerchShare = Math.round(
        bestDiscountCampaign.amount * getVendorFundingRatio(bestDiscountCampaign.camp)
      );
      if (vendorMerchShare > 0) {
        vendorFundedMerchDiscountByVendorId.set(
          group.vendorId,
          (vendorFundedMerchDiscountByVendorId.get(group.vendorId) || 0) + vendorMerchShare
        );
      }
      recordCampaignUsage(bestDiscountCampaign.camp, bestDiscountCampaign.amount);
      appliedCampaigns.push({
        campaignId: bestDiscountCampaign.camp.id,
        campaignTitle: bestDiscountCampaign.camp.title,
        campaignType: bestDiscountCampaign.camp.campaignType,
        vendorId: bestDiscountCampaign.camp.vendorId,
        fundingSource: bestDiscountCampaign.camp.fundingSource,
        fundingShares: bestDiscountCampaign.camp.fundingShares,
        discountAppliedNaira: bestDiscountCampaign.amount,
        cashbackAwardedNaira: 0,
        freeDeliveryCoveredNaira: 0,
        freeGiftListingId: null,
        promoCode: bestDiscountCampaign.camp.promoCode,
      });
    }
  }

  // Pre-payment integer-kobo fee recalculation on post-discount eligible merchandise subtotals
  const recalculatedVendorGroups = params.baseQuote.vendorGroups.map((group) => {
    const merchDiscount = vendorDiscountByVendorId.get(group.vendorId) || 0;
    const vendorFundedMerch = vendorFundedMerchDiscountByVendorId.get(group.vendorId) || 0;
    const vendorFundedDeliv = vendorFundedDeliveryByVendorId.get(group.vendorId) || 0;
    const deliveryCovered = freeDeliveryByVendorId.get(group.vendorId) || 0;
    const postDiscountEligible = Math.max(0, group.vendorEligibleSubtotal - merchDiscount);
    const postDiscountEligibleKobo = toKobo(postDiscountEligible);
    const vFee = calculateVendorServiceFeeKobo({
      eligibleSubtotalKobo: postDiscountEligibleKobo,
      rate: group.vendorFeeRate,
      minFeeKobo: toKobo(group.vendorFeeMinNaira),
      maxFeeKobo: toKobo(group.vendorFeeCapNaira),
    });
    // Deduct strictly the vendor-funded share of merchandise & delivery discounts from vendor proceeds.
    // Platform-funded subsidies preserve the vendor's full merchandise subtotal minus platform fee.
    const vendorNetKobo = Math.max(
      0,
      toKobo(group.vendorEligibleSubtotal) -
        toKobo(vendorFundedMerch) -
        toKobo(vendorFundedDeliv) -
        vFee.feeKobo
    );
    return {
      ...group,
      vendorEligibleSubtotal: postDiscountEligible,
      vendorEligibleSubtotalKobo: postDiscountEligibleKobo,
      vendorDeliveryFee: Math.max(0, group.vendorDeliveryFee - deliveryCovered),
      vendor_platform_service_fee: vFee.feeNaira,
      vendorFeeKobo: vFee.feeKobo,
      vendorFeeCalculatedBeforeClampKobo: vFee.calculatedBeforeClampKobo,
      vendorFeeClampApplied: vFee.clampApplied,
      netVendorPayoutKobo: vendorNetKobo,
      netVendorPayout: fromKoboRound(vendorNetKobo),
    };
  });

  const postDiscountEligibleTotal = recalculatedVendorGroups.reduce(
    (sum, grp) => sum + grp.vendorEligibleSubtotal,
    0
  );
  const postDiscountEligibleKobo = toKobo(postDiscountEligibleTotal);
  const cFee = calculateCustomerServiceFeeKobo({
    eligibleSubtotalKobo: postDiscountEligibleKobo,
    rate: params.baseQuote.customerFeeRate,
    minFeeKobo: toKobo(params.baseQuote.customerFeeMinNaira),
    maxFeeKobo: toKobo(params.baseQuote.customerFeeCapNaira),
  });

  let allocatedCustFee = 0;
  for (let i = 0; i < recalculatedVendorGroups.length; i++) {
    const grp = recalculatedVendorGroups[i];
    if (i === recalculatedVendorGroups.length - 1) {
      grp.customerFeeShare = Math.max(0, cFee.feeNaira - allocatedCustFee);
    } else if (postDiscountEligibleTotal > 0) {
      const share = Math.round((grp.vendorEligibleSubtotal / postDiscountEligibleTotal) * cFee.feeNaira);
      grp.customerFeeShare = share;
      allocatedCustFee += share;
    } else {
      grp.customerFeeShare = 0;
    }
  }

  const effectiveDeliveryFeeTotal = Math.max(
    0,
    params.baseQuote.deliveryFeeTotal - freeDeliverySavingsTotal
  );
  const payableBeforeCredits = Math.max(
    0,
    postDiscountEligibleTotal +
      cFee.feeNaira +
      effectiveDeliveryFeeTotal +
      (params.baseQuote.customerProcessingShareNaira ?? 0) -
      (params.baseQuote.platformDiscountNaira ?? 0)
  );

  const recalculatedQuote: MultiVendorCheckoutQuote = {
    ...params.baseQuote,
    vendorGroups: recalculatedVendorGroups,
    eligibleSubtotalNaira: postDiscountEligibleTotal,
    eligibleSubtotalKobo: postDiscountEligibleKobo,
    vendorDiscountNaira: params.baseQuote.vendorDiscountNaira + campaignDiscountTotal,
    customer_platform_service_fee: cFee.feeNaira,
    customerFeeKobo: cFee.feeKobo,
    customerFeeCalculatedBeforeClampKobo: cFee.calculatedBeforeClampKobo,
    customerFeeClampApplied: cFee.clampApplied,
    deliveryFeeTotal: effectiveDeliveryFeeTotal,
    totalAmount: payableBeforeCredits,
  };

  // Available active non-withdrawable credits sorted by soonest expiry
  const validCredits = params.availableCredits
    .filter((c) => c.remainingNaira > 0 && c.expiresAt.getTime() > nowMs)
    .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());

  const availablePromoCreditsNaira = validCredits.reduce((s, c) => s + c.remainingNaira, 0);

  let promoCreditsAppliedNaira = 0;
  const usedCreditIds: Array<{ creditId: string; deductNaira: number }> = [];
  if (params.applyPromoCredits && payableBeforeCredits > 0 && validCredits.length > 0) {
    let remainingPayable = payableBeforeCredits;
    for (const credit of validCredits) {
      if (remainingPayable <= 0) break;
      if (credit.minOrderNaira && payableBeforeCredits < credit.minOrderNaira) {
        continue;
      }
      const deduct = Math.min(remainingPayable, credit.remainingNaira);
      if (deduct > 0) {
        usedCreditIds.push({ creditId: credit.id, deductNaira: deduct });
        promoCreditsAppliedNaira += deduct;
        remainingPayable -= deduct;
      }
    }
  }

  const finalPayableNaira = Math.max(0, payableBeforeCredits - promoCreditsAppliedNaira);

  let promoCodeStatus: CampaignCheckoutEvaluation['promoCodeStatus'] = 'none';
  let promoCodeMessage: string | undefined;
  if (normalizedCode) {
    if (promoCodeMatched) {
      promoCodeStatus = 'applied';
      promoCodeMessage = `Promo code ${normalizedCode} applied.`;
    } else {
      promoCodeStatus = 'invalid';
      promoCodeMessage = `Promo code "${normalizedCode}" is inactive, expired, or ineligible for items in your cart.`;
    }
  }

  return {
    baseQuote: params.baseQuote,
    recalculatedQuote,
    campaignDiscountTotal,
    freeDeliverySavingsTotal,
    promoCreditsAppliedNaira,
    projectedCashbackNaira,
    finalPayableNaira,
    appliedCampaigns,
    promoCodeStatus,
    promoCodeMessage,
    availablePromoCreditsNaira,
    usedCreditIds,
    comboInventoryRequirements: Array.from(comboReqMap.values()),
  };
}

// ==================== DB-BACKED CAMPAIGN OPERATIONS ====================

export async function listActivePublicCampaigns(vendors?: VendorStorefront[]): Promise<CampaignDto[]> {
  const rows = await db
    .select()
    .from(promotionsCampaigns)
    .where(eq(promotionsCampaigns.status, 'active'))
    .orderBy(desc(promotionsCampaigns.createdAt));

  const nowMs = Date.now();
  return rows
    .map((r) => {
      const vName = r.vendorId ? vendors?.find((v) => v.id === r.vendorId)?.name : 'UrPlug Platform';
      return mapCampaignRowToDto(r, vName);
    })
    .filter((c) => isCampaignWithinScheduleAndBudget(c, nowMs));
}

export async function listVendorCampaigns(vendorId: string): Promise<CampaignDto[]> {
  const rows = await db
    .select()
    .from(promotionsCampaigns)
    .where(eq(promotionsCampaigns.vendorId, vendorId))
    .orderBy(desc(promotionsCampaigns.createdAt));
  return rows.map((r) => mapCampaignRowToDto(r));
}

export async function createVendorCampaign(params: {
  vendor: VendorStorefront;
  actorUid: string;
  actorName: string;
  actorIsStaffAdmin: boolean;
  hasPlatformCoFundingAuth: boolean;
  input: {
    title: string;
    campaignType: CampaignType;
    discountType?: CampaignDto['discountType'];
    discountValue?: number;
    status?: 'active' | 'draft';
    fundingSource?: CampaignFundingSource;
    fundingShares?: { vendorPct: number; platformPct: number; partnerPct?: number };
    eligibleListingIds?: string[];
    eligibleCategories?: string[];
    comboItems?: Array<{ listingId: string; title?: string; quantity: number }>;
    promoCode?: string | null;
    budgetNaira?: number;
    maxUses?: number;
    perBuyerLimit?: number;
    minPurchaseQuantity?: number;
    cashbackPercent?: number;
    cashbackMaxNaira?: number;
    freeDeliveryThresholdNaira?: number;
    freeGiftListingId?: string | null;
    referralRewardNaira?: number;
    termsSummary?: string;
    startsAt?: string | null;
    endsAt?: string | null;
  };
}): Promise<CampaignDto> {
  if (!params.actorIsStaffAdmin) {
    if (params.vendor.isSuspended) {
      throw new HttpDomainError(403, 'Suspended vendor accounts cannot create or launch campaigns.');
    }
    if (params.vendor.verificationStatus !== 'Approved') {
      throw new HttpDomainError(403, 'Complete vendor onboarding verification before launching storefront campaigns.');
    }
  }

  // Validate listing ownership & combo fulfilment compatibility (prevent cross-vendor and misleading mixed-stock combos)
  const referencedIds = Array.from(
    new Set([
      ...(params.input.eligibleListingIds || []),
      ...(params.input.comboItems || []).map((ci) => ci.listingId),
    ].filter(Boolean))
  );
  if (referencedIds.length > 0) {
    const dbListings = await db
      .select({
        id: listingsTable.id,
        vendorId: listingsTable.vendorId,
        availabilityType: listingsTable.availabilityType,
      })
      .from(listingsTable)
      .where(inArray(listingsTable.id, referencedIds));
    const foundById = new Map(dbListings.map((row) => [row.id, row]));

    if (!params.actorIsStaffAdmin) {
      for (const lid of referencedIds) {
        const found = foundById.get(lid);
        if (!found) {
          throw new HttpDomainError(404, `Referenced listing "${lid}" was not found.`);
        }
        if (found.vendorId !== params.vendor.id) {
          throw new HttpDomainError(
            403,
            'Forbidden: Campaigns and combo deals can only include listings owned by your store.'
          );
        }
      }
    }

    if (params.input.campaignType === 'combo_deal' && (params.input.comboItems || []).length > 1) {
      const availTypes = new Set(
        (params.input.comboItems || [])
          .map((ci) => foundById.get(ci.listingId)?.availabilityType || 'ready_stock')
      );
      if (availTypes.size > 1) {
        throw new HttpDomainError(
          400,
          'Combo deals cannot mix Ready for Delivery and Pre-order items in one bundle promise. Create separate compatible bundles instead.'
        );
      }
    }
  }

  const fundingSource = params.input.fundingSource || 'vendor_funded';
  const fundingShares = params.input.fundingShares || { vendorPct: 100, platformPct: 0 };
  const authCheck = validateCampaignFundingAuthorization({
    actorIsPlatformStaff: params.actorIsStaffAdmin,
    hasPlatformCoFundingAuth: params.hasPlatformCoFundingAuth,
    fundingSource,
    fundingShares,
  });
  if (!authCheck.valid) {
    throw new HttpDomainError(403, authCheck.error || 'Unauthorized campaign funding configuration.');
  }

  const discountType =
    params.input.discountType ||
    (params.input.campaignType === 'free_delivery'
      ? 'free_delivery'
      : params.input.campaignType === 'cashback'
      ? 'cashback'
      : params.input.campaignType === 'free_gift_accessory'
      ? 'free_gift'
      : 'percentage');

  const valCheck = validateCampaignPayloadValues({
    campaignType: params.input.campaignType,
    discountType,
    discountValue: Number(params.input.discountValue || 0),
    cashbackPercent: Number(params.input.cashbackPercent || 0),
    cashbackMaxNaira: Number(params.input.cashbackMaxNaira || 0),
    freeDeliveryThresholdNaira: Number(params.input.freeDeliveryThresholdNaira || 0),
    minPurchaseQuantity: Number(params.input.minPurchaseQuantity || 1),
    budgetNaira: Number(params.input.budgetNaira || 0),
    maxUses: Number(params.input.maxUses || 0),
    perBuyerLimit: Number(params.input.perBuyerLimit || 1),
    startsAt: params.input.startsAt,
    endsAt: params.input.endsAt,
  });
  if (!valCheck.valid) {
    throw new HttpDomainError(400, valCheck.error || 'Invalid campaign parameters.');
  }

  const id = `camp-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const status = params.input.status === 'draft' ? 'draft' : 'active';
  const normalizedPromoCode = params.input.promoCode
    ? params.input.promoCode.trim().toUpperCase().slice(0, 32)
    : null;

  const historyEntry = {
    action: 'created',
    actorUid: params.actorUid,
    actorName: params.actorName,
    status,
    timestamp: new Date().toISOString(),
  };

  const [inserted] = await db
    .insert(promotionsCampaigns)
    .values({
      id,
      vendorId: params.vendor.id,
      title: params.input.title.trim(),
      campaignType: params.input.campaignType,
      discountType,
      discountValue: Math.round(Number(params.input.discountValue || 0)),
      status,
      fundingSource,
      fundingShares,
      eligibleListingIds: params.input.eligibleListingIds || [],
      eligibleCategories: params.input.eligibleCategories || [],
      comboItems: params.input.comboItems || [],
      promoCode: normalizedPromoCode,
      budgetNaira: Math.round(Number(params.input.budgetNaira || 0)),
      spentNaira: 0,
      maxUses: Math.round(Number(params.input.maxUses || 0)),
      usesCount: 0,
      perBuyerLimit: Math.max(1, Math.round(Number(params.input.perBuyerLimit || 1))),
      minPurchaseQuantity: Math.max(1, Math.round(Number(params.input.minPurchaseQuantity || 1))),
      cashbackPercent: Math.round(Number(params.input.cashbackPercent || 0)),
      cashbackMaxNaira: Math.round(Number(params.input.cashbackMaxNaira || 0)),
      freeDeliveryThresholdNaira: Math.round(Number(params.input.freeDeliveryThresholdNaira || 0)),
      freeGiftListingId: params.input.freeGiftListingId || null,
      referralRewardNaira: Math.round(Number(params.input.referralRewardNaira || 0)),
      termsSummary: String(params.input.termsSummary || ''),
      editHistory: [historyEntry],
      startsAt: params.input.startsAt ? new Date(params.input.startsAt) : null,
      endsAt: params.input.endsAt ? new Date(params.input.endsAt) : null,
      metadata: { createdByUid: params.actorUid, directPublish: true },
    })
    .returning();

  const dto = mapCampaignRowToDto(inserted, params.vendor.name);

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: params.actorIsStaffAdmin ? 'staff' : 'vendor',
    actorType: params.actorIsStaffAdmin ? 'staff' : 'vendor',
    department: 'vendor_marketplace',
    action: 'vendor_campaign_created',
    targetType: 'promotion_campaign',
    targetId: id,
    beforeState: null,
    afterState: { title: dto.title, campaignType: dto.campaignType, status: dto.status, fundingSource: dto.fundingSource },
    reason: 'Direct vendor campaign launch (no pre-approval required).',
  });

  emitRealtimeEvent({
    eventType: 'campaign.updated',
    vendorIds: [params.vendor.id],
    adminStaff: true,
    broadcastAll: dto.status === 'active',
    payload: { campaignId: dto.id, vendorId: params.vendor.id, status: dto.status, title: dto.title },
  });

  return dto;
}

export async function updateVendorCampaign(params: {
  campaignId: string;
  vendorId: string;
  actorUid: string;
  actorName: string;
  actorIsStaffAdmin: boolean;
  updates: Partial<{
    title: string;
    discountType: CampaignDto['discountType'];
    discountValue: number;
    eligibleListingIds: string[];
    eligibleCategories: string[];
    comboItems: Array<{ listingId: string; title?: string; quantity: number }>;
    promoCode: string | null;
    budgetNaira: number;
    maxUses: number;
    perBuyerLimit: number;
    minPurchaseQuantity: number;
    cashbackPercent: number;
    cashbackMaxNaira: number;
    freeDeliveryThresholdNaira: number;
    freeGiftListingId: string | null;
    termsSummary: string;
    startsAt: string | null;
    endsAt: string | null;
    status: 'active' | 'draft' | 'paused' | 'ended';
  }>;
}): Promise<CampaignDto> {
  const existingRows = await db
    .select()
    .from(promotionsCampaigns)
    .where(eq(promotionsCampaigns.id, params.campaignId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) throw new HttpDomainError(404, 'Campaign not found.');
  if (!params.actorIsStaffAdmin && existing.vendorId !== params.vendorId) {
    throw new HttpDomainError(403, 'Forbidden: You can only edit your own store campaigns.');
  }
  if (!params.actorIsStaffAdmin && existing.status === 'flagged' && params.updates.status === 'active') {
    throw new HttpDomainError(
      403,
      'This campaign was flagged by UrPlug Compliance and must be reviewed before re-activation.'
    );
  }
  if (!params.actorIsStaffAdmin && existing.vendorId) {
    const vendorRows = await db
      .select({
        verificationStatus: vendorsTable.verificationStatus,
        suspended: vendorsTable.suspended,
      })
      .from(vendorsTable)
      .where(eq(vendorsTable.id, existing.vendorId))
      .limit(1);
    const vRow = vendorRows[0];
    if (vRow && (vRow.suspended || vRow.verificationStatus !== 'Approved')) {
      throw new HttpDomainError(
        403,
        'Only active, approved vendor stores may modify or reactivate promotional campaigns.'
      );
    }
  }

  const mergedValidation = validateCampaignPayloadValues({
    campaignType: existing.campaignType as CampaignType,
    discountType: params.updates.discountType ?? existing.discountType,
    discountValue:
      params.updates.discountValue !== undefined
        ? Number(params.updates.discountValue)
        : existing.discountValue,
    cashbackPercent:
      params.updates.cashbackPercent !== undefined
        ? Number(params.updates.cashbackPercent)
        : existing.cashbackPercent,
    cashbackMaxNaira:
      params.updates.cashbackMaxNaira !== undefined
        ? Number(params.updates.cashbackMaxNaira)
        : existing.cashbackMaxNaira,
    freeDeliveryThresholdNaira:
      params.updates.freeDeliveryThresholdNaira !== undefined
        ? Number(params.updates.freeDeliveryThresholdNaira)
        : existing.freeDeliveryThresholdNaira,
    minPurchaseQuantity:
      params.updates.minPurchaseQuantity !== undefined
        ? Number(params.updates.minPurchaseQuantity)
        : existing.minPurchaseQuantity,
    budgetNaira:
      params.updates.budgetNaira !== undefined
        ? Number(params.updates.budgetNaira)
        : existing.budgetNaira,
    maxUses:
      params.updates.maxUses !== undefined ? Number(params.updates.maxUses) : existing.maxUses,
    perBuyerLimit:
      params.updates.perBuyerLimit !== undefined
        ? Number(params.updates.perBuyerLimit)
        : existing.perBuyerLimit,
    startsAt:
      params.updates.startsAt !== undefined
        ? params.updates.startsAt
        : existing.startsAt?.toISOString() ?? null,
    endsAt:
      params.updates.endsAt !== undefined
        ? params.updates.endsAt
        : existing.endsAt?.toISOString() ?? null,
  });
  if (!mergedValidation.valid) {
    throw new HttpDomainError(400, mergedValidation.error || 'Invalid campaign update parameters.');
  }

  const nextHistory = [
    ...(Array.isArray(existing.editHistory) ? existing.editHistory : []),
    {
      action: 'edited',
      actorUid: params.actorUid,
      actorName: params.actorName,
      changedFields: Object.keys(params.updates),
      timestamp: new Date().toISOString(),
    },
  ].slice(-40);

  const [updated] = await db
    .update(promotionsCampaigns)
    .set({
      ...(params.updates.title !== undefined ? { title: params.updates.title.trim() } : {}),
      ...(params.updates.discountType !== undefined ? { discountType: params.updates.discountType } : {}),
      ...(params.updates.discountValue !== undefined
        ? { discountValue: Math.round(params.updates.discountValue) }
        : {}),
      ...(params.updates.eligibleListingIds !== undefined
        ? { eligibleListingIds: params.updates.eligibleListingIds }
        : {}),
      ...(params.updates.eligibleCategories !== undefined
        ? { eligibleCategories: params.updates.eligibleCategories }
        : {}),
      ...(params.updates.comboItems !== undefined ? { comboItems: params.updates.comboItems } : {}),
      ...(params.updates.promoCode !== undefined
        ? {
            promoCode: params.updates.promoCode
              ? params.updates.promoCode.trim().toUpperCase().slice(0, 32)
              : null,
          }
        : {}),
      ...(params.updates.budgetNaira !== undefined ? { budgetNaira: Math.round(params.updates.budgetNaira) } : {}),
      ...(params.updates.maxUses !== undefined ? { maxUses: Math.round(params.updates.maxUses) } : {}),
      ...(params.updates.perBuyerLimit !== undefined
        ? { perBuyerLimit: Math.max(1, Math.round(params.updates.perBuyerLimit)) }
        : {}),
      ...(params.updates.minPurchaseQuantity !== undefined
        ? { minPurchaseQuantity: Math.max(1, Math.round(params.updates.minPurchaseQuantity)) }
        : {}),
      ...(params.updates.cashbackPercent !== undefined
        ? { cashbackPercent: Math.round(params.updates.cashbackPercent) }
        : {}),
      ...(params.updates.cashbackMaxNaira !== undefined
        ? { cashbackMaxNaira: Math.round(params.updates.cashbackMaxNaira) }
        : {}),
      ...(params.updates.freeDeliveryThresholdNaira !== undefined
        ? { freeDeliveryThresholdNaira: Math.round(params.updates.freeDeliveryThresholdNaira) }
        : {}),
      ...(params.updates.freeGiftListingId !== undefined
        ? { freeGiftListingId: params.updates.freeGiftListingId }
        : {}),
      ...(params.updates.termsSummary !== undefined ? { termsSummary: params.updates.termsSummary } : {}),
      ...(params.updates.startsAt !== undefined
        ? { startsAt: params.updates.startsAt ? new Date(params.updates.startsAt) : null }
        : {}),
      ...(params.updates.endsAt !== undefined
        ? { endsAt: params.updates.endsAt ? new Date(params.updates.endsAt) : null }
        : {}),
      ...(params.updates.status !== undefined ? { status: params.updates.status } : {}),
      editHistory: nextHistory,
      updatedAt: new Date(),
    })
    .where(eq(promotionsCampaigns.id, existing.id))
    .returning();

  const dto = mapCampaignRowToDto(updated);

  emitRealtimeEvent({
    eventType: 'campaign.updated',
    vendorIds: dto.vendorId ? [dto.vendorId] : undefined,
    adminStaff: true,
    broadcastAll: true,
    payload: { campaignId: dto.id, vendorId: dto.vendorId, status: dto.status, title: dto.title },
  });

  return dto;
}

export async function evaluateCampaignsForCheckout(params: {
  cartItems: CartItem[];
  deliveryMethod: DeliveryMethod;
  buyerUid?: string | null;
  promoCode?: string | null;
  applyPromoCredits?: boolean;
  listings: DeviceListing[];
  vendors: VendorStorefront[];
  starterPacks?: StarterPackDto[];
  feeConfig?: PlatformFeeConfig;
  deliveryConfig?: DeliveryConfig;
}): Promise<CampaignCheckoutEvaluation> {
  const baseQuote = calculateMultiVendorCheckoutQuote({
    cartItems: params.cartItems,
    deliveryMethod: params.deliveryMethod,
    listings: params.listings,
    vendors: params.vendors,
    starterPacks: params.starterPacks,
    feeConfig: params.feeConfig,
    deliveryConfig: params.deliveryConfig,
    referralDiscount: 0,
  });

  const activeRows = await db
    .select()
    .from(promotionsCampaigns)
    .where(eq(promotionsCampaigns.status, 'active'));

  const campaigns = activeRows.map((r) => mapCampaignRowToDto(r));
  const buyerCounts: Record<string, number> = {};
  let availableCredits: Array<{ id: string; remainingNaira: number; expiresAt: Date; minOrderNaira?: number | null }> = [];

  if (params.buyerUid) {
    const [redemptions, creditRows, bdayRewardRows] = await Promise.all([
      db
        .select({
          campaignId: campaignRedemptions.campaignId,
          total: sql<number>`count(*)::int`,
        })
        .from(campaignRedemptions)
        .where(
          and(
            eq(campaignRedemptions.buyerUid, params.buyerUid),
            eq(campaignRedemptions.status, 'applied')
          )
        )
        .groupBy(campaignRedemptions.campaignId),
      db
        .select()
        .from(promotionalCredits)
        .where(
          and(
            eq(promotionalCredits.userUid, params.buyerUid),
            eq(promotionalCredits.status, 'active'),
            gte(promotionalCredits.remainingNaira, 1)
          )
        ),
      db.select({ id: birthdayRewardCampaigns.id, minOrderNaira: birthdayRewardCampaigns.minOrderNaira }).from(birthdayRewardCampaigns),
    ]);

    const minOrderByRewardId = new Map(bdayRewardRows.map((b) => [b.id, b.minOrderNaira]));
    for (const r of redemptions) {
      buyerCounts[r.campaignId] = Number(r.total || 0);
    }
    availableCredits = creditRows.map((c) => ({
      id: c.id,
      remainingNaira: c.remainingNaira,
      expiresAt: c.expiresAt,
      minOrderNaira: c.sourceType === 'birthday' && c.campaignId ? minOrderByRewardId.get(c.campaignId) ?? 0 : 0,
    }));
  }

  return evaluateCampaignsPure({
    baseQuote,
    cartItems: params.cartItems,
    listings: params.listings,
    campaigns,
    buyerRedemptionCountsByCampaign: buyerCounts,
    availableCredits,
    promoCode: params.promoCode,
    applyPromoCredits: params.applyPromoCredits,
  });
}

export async function getCustomerPromoCredits(userUid: string) {
  const rows = await db
    .select()
    .from(promotionalCredits)
    .where(eq(promotionalCredits.userUid, userUid))
    .orderBy(desc(promotionalCredits.createdAt));

  const nowMs = Date.now();
  const activeTotalNaira = rows
    .filter((c) => c.status === 'active' && c.remainingNaira > 0 && c.expiresAt.getTime() > nowMs)
    .reduce((sum, c) => sum + c.remainingNaira, 0);

  return {
    activeTotalNaira,
    isWithdrawable: false as const,
    credits: rows.map((c) => ({
      id: c.id,
      sourceType: c.sourceType,
      campaignId: c.campaignId,
      sourceOrderId: c.sourceOrderId,
      amountNaira: c.amountNaira,
      remainingNaira: c.remainingNaira,
      isWithdrawable: false,
      status: c.status,
      expiresAt: c.expiresAt.toISOString(),
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

export function buildUserReferralCode(uid: string): string {
  const hash = crypto.createHash('sha256').update(`usedright-ref:${uid}`).digest('hex').slice(0, 6).toUpperCase();
  return `UR-${hash}`;
}

export async function resolveReferrerUidByCode(referralCode: string): Promise<string | null> {
  const clean = referralCode.trim().toUpperCase();
  if (!clean) return null;
  const allUsers = await db.select({ uid: users.uid }).from(users);
  for (const u of allUsers) {
    if (buildUserReferralCode(u.uid) === clean) {
      return u.uid;
    }
  }
  return null;
}

export async function applyCustomerReferralCode(params: {
  refereeUid: string;
  referralCode: string;
}): Promise<{ id: string; referralCode: string; rewardAmountNaira: number; status: string }> {
  const cleanCode = params.referralCode.trim().toUpperCase();
  if (!cleanCode) {
    throw new HttpDomainError(400, 'Enter a valid referral code.');
  }
  const referrerUid = await resolveReferrerUidByCode(cleanCode);
  if (!referrerUid) {
    throw new HttpDomainError(404, 'Referral code not found.');
  }
  if (referrerUid === params.refereeUid) {
    throw new HttpDomainError(400, 'Self-referral is not allowed.');
  }

  const [[referrerUser], [refereeUser], existingOrders, existingClaims] = await Promise.all([
    db.select({ uid: users.uid, isDemo: users.isDemo }).from(users).where(eq(users.uid, referrerUid)).limit(1),
    db.select({ uid: users.uid, isDemo: users.isDemo }).from(users).where(eq(users.uid, params.refereeUid)).limit(1),
    db.select({ id: parentOrders.id }).from(parentOrders).where(eq(parentOrders.buyerUid, params.refereeUid)).limit(1),
    db.select().from(referralClaims).where(eq(referralClaims.refereeUid, params.refereeUid)).limit(1),
  ]);

  if (!referrerUser || !refereeUser) {
    throw new HttpDomainError(404, 'Referral account not found.');
  }
  if (Boolean(referrerUser.isDemo) !== Boolean(refereeUser.isDemo)) {
    throw new HttpDomainError(403, 'Demo and live customer accounts cannot cross-refer.');
  }
  if (existingOrders[0]) {
    throw new HttpDomainError(409, 'Referral codes can only be applied before your first UrPlug order.');
  }
  if (existingClaims[0]) {
    throw new HttpDomainError(409, 'A referral code has already been applied to this account.');
  }

  const activeReferralCampaign = await db
    .select()
    .from(promotionsCampaigns)
    .where(
      and(
        eq(promotionsCampaigns.campaignType, 'referral_reward'),
        eq(promotionsCampaigns.status, 'active')
      )
    )
    .limit(1);

  const rewardAmountNaira = activeReferralCampaign[0]?.referralRewardNaira || 2000;
  const id = `ref-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  await db.insert(referralClaims).values({
    id,
    campaignId: activeReferralCampaign[0]?.id || null,
    referrerUid,
    refereeUid: params.refereeUid,
    referralCode: cleanCode,
    rewardAmountNaira,
    status: 'pending',
  });

  return {
    id,
    referralCode: cleanCode,
    rewardAmountNaira,
    status: 'pending',
  };
}

export async function getUserReferralOverview(uid: string) {
  const code = buildUserReferralCode(uid);
  const [madeClaims, usedClaim] = await Promise.all([
    db
      .select()
      .from(referralClaims)
      .where(eq(referralClaims.referrerUid, uid))
      .orderBy(desc(referralClaims.createdAt)),
    db
      .select()
      .from(referralClaims)
      .where(eq(referralClaims.refereeUid, uid))
      .limit(1),
  ]);

  return {
    referralCode: code,
    referredByClaim: usedClaim[0]
      ? {
          id: usedClaim[0].id,
          referralCode: usedClaim[0].referralCode,
          rewardAmountNaira: usedClaim[0].rewardAmountNaira,
          status: usedClaim[0].status,
          qualifiedAt: usedClaim[0].qualifiedAt ? usedClaim[0].qualifiedAt.toISOString() : null,
        }
      : null,
    referralsMade: madeClaims.map((c) => ({
      id: c.id,
      status: c.status,
      rewardAmountNaira: c.rewardAmountNaira,
      qualifyingOrderId: c.qualifyingOrderId,
      createdAt: c.createdAt.toISOString(),
      qualifiedAt: c.qualifiedAt ? c.qualifiedAt.toISOString() : null,
    })),
  };
}

/**
 * Reverses promotional credits, campaign snapshots, redemptions, and referral rewards when an order is refunded.
 */
export async function reverseOrderCampaignEffects(params: {
  orderId: string;
  parentOrderId?: string | null;
  reason: string;
}): Promise<{ reversedCredits: number; reversedRedemptions: number; clawedBackReferrals: number }> {
  const now = new Date();
  let reversedCredits = 0;
  let reversedRedemptions = 0;
  let clawedBackReferrals = 0;

  // 1. Reverse credits earned from this order
  const orderFilters = params.parentOrderId
    ? or(
        eq(promotionalCredits.sourceOrderId, params.orderId),
        eq(promotionalCredits.sourceOrderId, params.parentOrderId)
      )
    : eq(promotionalCredits.sourceOrderId, params.orderId);

  const earnedCredits = await db
    .select()
    .from(promotionalCredits)
    .where(and(orderFilters, eq(promotionalCredits.status, 'active')));

  for (const c of earnedCredits) {
    await db
      .update(promotionalCredits)
      .set({
        status: 'reversed',
        remainingNaira: 0,
        reversedAt: now,
      })
      .where(eq(promotionalCredits.id, c.id));
    reversedCredits += 1;
  }

  // 2. Mark order campaign snapshots & redemptions reversed
  const snapFilter = params.parentOrderId
    ? or(
        eq(orderCampaignSnapshots.orderId, params.orderId),
        eq(orderCampaignSnapshots.parentOrderId, params.parentOrderId)
      )
    : eq(orderCampaignSnapshots.orderId, params.orderId);

  await db
    .update(orderCampaignSnapshots)
    .set({ status: 'reversed' })
    .where(snapFilter);

  const redFilter = params.parentOrderId
    ? or(
        eq(campaignRedemptions.orderId, params.orderId),
        eq(campaignRedemptions.parentOrderId, params.parentOrderId)
      )
    : eq(campaignRedemptions.orderId, params.orderId);

  const reds = await db
    .select()
    .from(campaignRedemptions)
    .where(and(redFilter, eq(campaignRedemptions.status, 'applied')));

  for (const r of reds) {
    await db
      .update(campaignRedemptions)
      .set({ status: 'reversed', reversedAt: now })
      .where(eq(campaignRedemptions.id, r.id));
    reversedRedemptions += 1;
  }

  // 3. Claw back referral claims tied to this order
  const refFilter = params.parentOrderId
    ? or(
        eq(referralClaims.qualifyingOrderId, params.orderId),
        eq(referralClaims.qualifyingOrderId, params.parentOrderId)
      )
    : eq(referralClaims.qualifyingOrderId, params.orderId);

  const qualifiedRefs = await db
    .select()
    .from(referralClaims)
    .where(and(refFilter, eq(referralClaims.status, 'qualified')));

  for (const rc of qualifiedRefs) {
    await db
      .update(referralClaims)
      .set({ status: 'clawed_back', clawedBackAt: now })
      .where(eq(referralClaims.id, rc.id));
    if (rc.rewardCreditId) {
      await db
        .update(promotionalCredits)
        .set({ status: 'reversed', remainingNaira: 0, reversedAt: now })
        .where(eq(promotionalCredits.id, rc.rewardCreditId));
    }
    clawedBackReferrals += 1;
  }

  return { reversedCredits, reversedRedemptions, clawedBackReferrals };
}
