import { Router } from 'express';
import { z } from 'zod';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { optionalAuth, requireAuth, resolveVendorOwnerIdForUser } from '../../middleware/auth.ts';
import {
  applyCustomerReferralCode,
  CAMPAIGN_FUNDING_SOURCES,
  CAMPAIGN_TYPES,
  createVendorCampaign,
  evaluateCampaignsForCheckout,
  getCustomerPromoCredits,
  getUserReferralOverview,
  listActivePublicCampaigns,
  listVendorCampaigns,
  updateVendorCampaign,
} from '../campaignEngine.ts';
import { hasStaffPermission } from '../governance.ts';
import { HttpDomainError, loadFullMarketplaceState } from '../repository.ts';
import {
  hydrateStarterPacksIntoCart,
  mergeResolvedCfgVariationsForQuote,
  QuoteItemSchema,
} from './ordersDelivery.ts';

export const campaignsRouter = Router();

const CreateCampaignSchema = z.object({
  title: z.string().min(3).max(160),
  campaignType: z.enum(CAMPAIGN_TYPES),
  discountType: z
    .enum(['fixed', 'percentage', 'free_delivery', 'cashback', 'free_gift', 'credit'])
    .optional(),
  discountValue: z.number().finite().min(0).max(5_000_000).optional().default(0),
  status: z.enum(['active', 'draft']).optional().default('active'),
  fundingSource: z.enum(CAMPAIGN_FUNDING_SOURCES).optional().default('vendor_funded'),
  fundingShares: z
    .object({
      vendorPct: z.number().min(0).max(100),
      platformPct: z.number().min(0).max(100),
      partnerPct: z.number().min(0).max(100).optional(),
    })
    .optional(),
  eligibleListingIds: z.array(z.string().min(1)).max(100).optional().default([]),
  eligibleCategories: z.array(z.string().min(1)).max(20).optional().default([]),
  comboItems: z
    .array(
      z.object({
        listingId: z.string().min(1),
        title: z.string().optional(),
        quantity: z.number().int().min(1).max(20).default(1),
      })
    )
    .max(10)
    .optional()
    .default([]),
  promoCode: z.string().max(32).nullable().optional(),
  budgetNaira: z.number().finite().min(0).max(100_000_000).optional().default(0),
  maxUses: z.number().int().min(0).max(1_000_000).optional().default(0),
  perBuyerLimit: z.number().int().min(1).max(100).optional().default(1),
  minPurchaseQuantity: z.number().int().min(1).max(50).optional().default(1),
  cashbackPercent: z.number().finite().min(0).max(30).optional().default(0),
  cashbackMaxNaira: z.number().finite().min(0).max(1_000_000).optional().default(0),
  freeDeliveryThresholdNaira: z.number().finite().min(0).max(50_000_000).optional().default(0),
  freeGiftListingId: z.string().nullable().optional(),
  referralRewardNaira: z.number().finite().min(0).max(500_000).optional().default(0),
  termsSummary: z.string().max(500).optional().default(''),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
});

campaignsRouter.get('/campaigns/active', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const campaigns = await listActivePublicCampaigns(state.vendors);
    res.json({ ok: true, campaigns });
  } catch (err) {
    console.error('Public active campaigns error:', err);
    res.status(500).json({ error: 'Unable to load active marketplace campaigns.' });
  }
});

campaignsRouter.post('/campaigns/quote', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      cartItems: z.array(QuoteItemSchema).min(1),
      deliveryMethod: z.enum(['usedright_delivery', 'physical_pickup']).default('usedright_delivery'),
      promoCode: z.string().max(40).nullable().optional(),
      applyPromoCredits: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide valid cartItems to calculate promotional quote.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const { cartItems: hydratedCart, starterPacks } = await hydrateStarterPacksIntoCart(
      parsed.data.cartItems,
      state.listings
    );
    const quoteListings = mergeResolvedCfgVariationsForQuote(state.listings, hydratedCart);

    const evaluation = await evaluateCampaignsForCheckout({
      cartItems: hydratedCart,
      deliveryMethod: parsed.data.deliveryMethod,
      buyerUid: req.auth?.user.uid || null,
      promoCode: parsed.data.promoCode,
      applyPromoCredits: Boolean(req.auth?.user.uid && parsed.data.applyPromoCredits),
      listings: quoteListings,
      vendors: state.vendors,
      starterPacks,
      feeConfig: state.feeConfig,
      deliveryConfig: state.deliveryConfig,
    });

    res.json({ ok: true, evaluation });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Campaign quote error:', err);
    res.status(500).json({ error: 'Unable to calculate campaign discounts.' });
  }
});

campaignsRouter.get('/profile/credits', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const data = await getCustomerPromoCredits(req.auth!.user.uid);
    res.json({ ok: true, ...data });
  } catch (err) {
    console.error('Load promo credits error:', err);
    res.status(500).json({ error: 'Unable to load promotional credits.' });
  }
});

campaignsRouter.get('/referrals', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const data = await getUserReferralOverview(req.auth!.user.uid);
    res.json({ ok: true, ...data });
  } catch (err) {
    console.error('Get referrals error:', err);
    res.status(500).json({ error: 'Unable to load referral overview.' });
  }
});

campaignsRouter.post('/referrals/apply', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const referralCode = String(req.body?.referralCode || '').trim();
    const claim = await applyCustomerReferralCode({
      refereeUid: req.auth!.user.uid,
      referralCode,
    });
    res.status(201).json({
      ok: true,
      claim,
      message: 'Referral code linked. Reward credit will be unlocked automatically after your first qualifying paid order.',
    });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Apply referral code error:', err);
    res.status(500).json({ error: 'Unable to apply referral code.' });
  }
});

campaignsRouter.get('/vendor/campaigns', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(403).json({ error: 'Vendor account required to manage store campaigns.' });
      return;
    }
    const campaigns = await listVendorCampaigns(vendorId);
    res.json({ ok: true, campaigns });
  } catch (err) {
    console.error('Vendor campaigns list error:', err);
    res.status(500).json({ error: 'Unable to load store campaigns.' });
  }
});

campaignsRouter.post('/vendor/campaigns', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(403).json({ error: 'Vendor account required to launch campaigns.' });
      return;
    }
    const parsed = CreateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign details.' });
      return;
    }

    const vendor = state.vendors.find((v) => v.id === vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor storefront not found.' });
      return;
    }

    const isStaffAdmin = Boolean(req.auth!.staffProfile && req.auth!.staffProfile.isActive);
    const hasCoFundAuth =
      isStaffAdmin &&
      (hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'approve') ||
        hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'approve'));

    const campaign = await createVendorCampaign({
      vendor,
      actorUid: req.auth!.user.uid,
      actorName: req.auth!.user.name,
      actorIsStaffAdmin: isStaffAdmin,
      hasPlatformCoFundingAuth: hasCoFundAuth,
      input: parsed.data,
    });

    res.status(201).json({ ok: true, campaign });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Vendor create campaign error:', err);
    res.status(500).json({ error: 'Unable to publish campaign.' });
  }
});

campaignsRouter.patch('/vendor/campaigns/:id', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }

    const patchSchema = CreateCampaignSchema.omit({
      campaignType: true,
      fundingSource: true,
      fundingShares: true,
      referralRewardNaira: true,
    })
      .partial()
      .extend({
        status: z.enum(['active', 'draft', 'paused', 'ended']).optional(),
      });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign update.' });
      return;
    }

    const isStaffAdmin = Boolean(req.auth!.staffProfile && req.auth!.staffProfile.isActive);
    const updated = await updateVendorCampaign({
      campaignId: req.params.id,
      vendorId,
      actorUid: req.auth!.user.uid,
      actorName: req.auth!.user.name,
      actorIsStaffAdmin: isStaffAdmin,
      updates: parsed.data,
    });

    res.json({ ok: true, campaign: updated });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Vendor update campaign error:', err);
    res.status(500).json({ error: 'Unable to update campaign.' });
  }
});

campaignsRouter.post('/vendor/campaigns/:id/status', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }
    const schema = z.object({
      status: z.enum(['active', 'paused', 'ended']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid status (active, paused, ended) is required.' });
      return;
    }
    const isStaffAdmin = Boolean(req.auth!.staffProfile && req.auth!.staffProfile.isActive);
    const updated = await updateVendorCampaign({
      campaignId: req.params.id,
      vendorId,
      actorUid: req.auth!.user.uid,
      actorName: req.auth!.user.name,
      actorIsStaffAdmin: isStaffAdmin,
      updates: { status: parsed.data.status },
    });
    res.json({ ok: true, campaign: updated });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Vendor status transition error:', err);
    res.status(500).json({ error: 'Unable to change campaign status.' });
  }
});
