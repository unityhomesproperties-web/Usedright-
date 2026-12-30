import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  ledgerAccounts,
  ledgerEntries,
  orders as ordersTable,
  paymentHolds as paymentHoldsTable,
  refundRequests,
  users as usersTable,
  vendorPayoutItems,
} from '../../db/schema.ts';
import {
  getDoubleEntryReconciliationStatus,
  postBalancedJournal,
  SYSTEM_LEDGER_ACCOUNTS,
  vendorClearingAccountId,
} from '../accounting.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  applyVendorManagedDeliveryToQuote,
  loadVendorDeliveryProfilesMap,
} from '../deliveryPricingService.ts';
import {
  requireAuth,
  requireStaffScope,
  requireSuperAdminOrOwner,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import {
  allocateThreePartyBachsFee,
  calculateMultiVendorCheckoutQuote,
  calculateRefundFeeAdjustment,
  DEFAULT_NIN_THRESHOLD_NAIRA,
  isLiveProcessingSplitReady,
  isValidNigerianPhone,
  MAX_CHECKOUT_DELIVERY_FEE,
  MAX_CUSTOMER_FEE_NAIRA,
  MAX_VENDOR_FEE_NAIRA,
  MIN_CUSTOMER_FEE_NAIRA,
  MIN_VENDOR_FEE_NAIRA,
  validateGiftOrderDetails,
  validatePlatformFeeConfig,
  validateThreePartyProcessingSplit,
} from '../../utils/marketplace.ts';
import {
  adminUpdatePlatformFees,
  completeOrderSettlement,
} from '../../utils/transactionEngine.ts';
import {
  assertExternalPaymentAllowed,
  inspectBachsConfiguration,
  isDemoAccountEmail,
  isDemoModeAllowed,
  resolveAppEnvironment,
} from '../environment.ts';
import {
  createBachsCheckoutSession,
  createBachsRefund,
  extractBachsProcessingFeeNaira,
  listNigerianBanksViaBachs,
  resolveBankAccountViaBachs,
  retrieveBachsCheckoutSession,
  retrieveBachsPayment,
  verifyBachsWebhookSignature,
} from '../bachsClient.ts';
import {
  allocateThreePartyBachsFeeServer,
  createVendorReserve,
  finalizeBachsPayoutWebhook,
  getVendorPayoutSummary,
  listPayoutBatches,
  listVendorReserves,
  recordNegativeLiabilityForRefund,
  releaseVendorReserve,
  runDailyVendorPayoutBatch,
} from '../payoutEngine.ts';
import { evaluateCampaignsForCheckout, reverseOrderCampaignEffects } from '../campaignEngine.ts';
import { hasStaffPermission, isSuperAdminOrOwner, requiresMakerChecker } from '../governance.ts';
import { rateLimitMiddleware } from '../rateLimit.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  appendImmutableAuditLog,
  createInventoryReservation,
  createMakerCheckerApproval,
  executeAtomicCheckoutTx,
  getMakerCheckerThresholds,
  getPaymentSession,
  getPaymentSessionByIdempotencyKey,
  HttpDomainError,
  loadFullMarketplaceState,
  recordPaymentWebhookEvent,
  releaseInventoryReservationsForSession,
  resolveVendorOwnerUidFromState,
  sanitizeOrderForViewer,
  savePaymentSession,
  setSettingValue,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
} from '../repository.ts';
import { formatNairaServer, insertNotificationIdempotent } from '../wishlistNotifications.ts';
import {
  hydrateCartItemsFromCatalog,
  hydrateStarterPacksIntoCart,
  mergeResolvedCfgVariationsForQuote,
  QuoteItemSchema,
} from './ordersDelivery.ts';
import type {
  GiftOrderDetails,
  Order,
  ParentOrderRecord,
  ThirdPartyPayerDeclaration,
} from '../../types/marketplace.ts';

export const paymentsFinanceRouter = Router();

const paymentRateLimit = rateLimitMiddleware({
  keyPrefix: 'payments_route',
  maxRequests: 40,
  windowMs: 60_000,
  message: 'Too many payment verification requests. Please wait briefly.',
});

export async function recordSettlementOrRefundLedgerEntry(params: {
  id: string;
  transactionRef: string;
  vendorId: string;
  orderId: string;
  parentOrderId?: string;
  entryType: 'debit' | 'credit';
  category: 'vendor_settlement' | 'refund';
  amountNaira: number;
  description: string;
  isDemo: boolean;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const amt = Math.round(Number(params.amountNaira));
  if (!Number.isFinite(amt) || amt <= 0) return;

  const isRefund = params.category === 'refund';
  await postBalancedJournal({
    journalId: `jrn-${params.id}`,
    transactionRef: params.transactionRef,
    journalType: isRefund ? 'refund' : 'vendor_settlement',
    orderId: params.orderId,
    parentOrderId: params.parentOrderId || null,
    description: params.description,
    isDemo: params.isDemo,
    metadata: params.metadata || {},
    lines: isRefund
      ? [
          {
            id: params.id,
            accountId: SYSTEM_LEDGER_ACCOUNTS.customerRefunds.id,
            entryType: 'debit',
            category: 'refund',
            amountNaira: amt,
            description: params.description,
          },
          {
            id: `${params.id}-cr`,
            accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
            entryType: 'credit',
            category: 'gateway_clearing',
            amountNaira: amt,
            description: `Refund outflow clearing for ${params.transactionRef}`,
          },
        ]
      : [
          {
            id: params.id,
            accountId: vendorClearingAccountId(params.vendorId),
            entryType: 'debit',
            category: 'vendor_settlement',
            amountNaira: amt,
            description: params.description,
          },
          {
            id: `${params.id}-cr`,
            accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
            entryType: 'credit',
            category: 'gateway_clearing',
            amountNaira: amt,
            description: `Settlement outflow clearing for ${params.transactionRef}`,
          },
        ],
  });
}

const FALLBACK_NIGERIAN_BANKS: Array<{ code: string; name: string }> = [
  { code: '044', name: 'Access Bank' },
  { code: '058', name: 'Guaranty Trust Bank (GTBank)' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa (UBA)' },
  { code: '057', name: 'Zenith Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '214', name: 'First City Monument Bank (FCMB)' },
  { code: '035', name: 'Wema Bank' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '076', name: 'Polaris Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '50211', name: 'Kuda Microfinance Bank' },
  { code: '999992', name: 'OPay Digital Services' },
  { code: '999991', name: 'PalmPay' },
  { code: '50515', name: 'Moniepoint Microfinance Bank' },
];

paymentsFinanceRouter.get('/payments/banks', async (_req, res) => {
  const bachs = inspectBachsConfiguration();
  if (!bachs.usableForCurrentEnvironment) {
    res.json({
      ok: true,
      source: 'fallback_directory',
      banks: FALLBACK_NIGERIAN_BANKS,
    });
    return;
  }
  try {
    const banks = await listNigerianBanksViaBachs();
    res.json({
      ok: true,
      source: `bachs_${bachs.keyMode}`,
      banks: banks.length > 0 ? banks : FALLBACK_NIGERIAN_BANKS,
    });
  } catch {
    res.json({
      ok: true,
      source: 'fallback_directory',
      banks: FALLBACK_NIGERIAN_BANKS,
    });
  }
});

paymentsFinanceRouter.post('/payments/resolve-bank', requireAuth(), paymentRateLimit, async (req, res) => {
  const schema = z.object({
    accountNumber: z.string().regex(/^\d{10}$/, 'Provide a valid 10-digit NUBAN account number.'),
    bankCode: z.string().min(3).max(12),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bank details.' });
    return;
  }
  if (isDemoAccountEmail(req.auth!.user.email) && isDemoModeAllowed()) {
    res.json({
      ok: true,
      verified: true,
      mode: 'demo_isolated',
      accountName: `${req.auth!.user.name.toUpperCase()} (DEMO NUBAN VERIFIED)`,
    });
    return;
  }
  const resolved = await resolveBankAccountViaBachs(parsed.data);
  if (!resolved.verified) {
    res.status(resolved.mode === 'unavailable' ? 503 : 422).json({
      ok: false,
      verified: false,
      error: resolved.reason,
    });
    return;
  }
  res.json({
    ok: true,
    verified: true,
    mode: resolved.mode,
    accountName: resolved.accountName,
  });
});

paymentsFinanceRouter.post('/payments/initialize', requireAuth(), paymentRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const body = req.body || {};
    const parsedItems = z.array(QuoteItemSchema).min(1).safeParse(body.cartItems);
    if (!parsedItems.success) {
      res.status(400).json({
        error: 'Invalid cartItems. Provide valid listingId and integer quantity (1-20).',
      });
      return;
    }

    const deliveryMethod =
      body.deliveryMethod === 'physical_pickup' ? 'physical_pickup' : 'usedright_delivery';
    const buyerPhone = String(body.buyerPhone || req.auth!.user.phone || '+234 803 000 0000');
    const buyerEmail = req.auth!.user.email;
    const buyerName = req.auth!.user.name;
    const buyerId = req.auth!.user.uid;
    const thirdPartyPayer = body.thirdPartyPayer as ThirdPartyPayerDeclaration | undefined;
    const idempotencyKey =
      String(body.idempotencyKey || '') || `idem-${Date.now()}-${crypto.randomInt(1000, 9999)}`;
    const demoOutcome = (body.demoOutcome || 'success') as 'success' | 'pending' | 'failed';

    if (
      body.referralDiscount !== undefined &&
      (!Number.isFinite(Number(body.referralDiscount)) || Number(body.referralDiscount) !== 0)
    ) {
      res.status(400).json({
        error: 'Client-supplied referral discounts are not accepted. Discounts must be applied server-side.',
      });
      return;
    }

    if (!isValidNigerianPhone(buyerPhone)) {
      res.status(400).json({ error: 'Enter a valid Nigerian phone number.' });
      return;
    }

    const existingSession = await getPaymentSessionByIdempotencyKey(idempotencyKey);
    if (existingSession) {
      if (existingSession.buyerUid !== buyerId) {
        res.status(403).json({
          error: 'Forbidden: This idempotency key belongs to another customer session.',
        });
        return;
      }
      res.json({
        duplicate: true,
        session: {
          reference: existingSession.reference,
          amount: existingSession.amount,
          currency: existingSession.currency,
          status: existingSession.status,
          ...(existingSession.payload || {}),
        },
      });
      return;
    }

    const { cartItems, starterPacks } = await hydrateStarterPacksIntoCart(
      parsedItems.data,
      state.listings
    );
    const quoteListings = mergeResolvedCfgVariationsForQuote(state.listings, cartItems);
    const quote = calculateMultiVendorCheckoutQuote({
      cartItems,
      deliveryMethod,
      listings: quoteListings,
      vendors: state.vendors,
      starterPacks,
      feeConfig: state.feeConfig,
      deliveryConfig: state.deliveryConfig,
      referralDiscount: 0,
    });
    const authoritativeCartItems = cartItems.map((ci) => {
      if (ci.starterPackId) return ci;
      return {
        ...ci,
        listing: quoteListings.find((l) => l.id === ci.listing.id) || ci.listing,
      };
    });

    if (quote.unavailableItemIds.length > 0) {
      res.status(409).json({
        error: 'One or more items in your cart are out of stock or unavailable.',
        quote,
      });
      return;
    }

    if (quote.priceChangedItems.length > 0 && !body.acceptedPriceChanges) {
      res.status(409).json({
        error: 'Listing prices have updated since adding to cart. Review updated amounts before payment.',
        quote,
      });
      return;
    }

    const promoCode = body.promoCode ? String(body.promoCode).trim().toUpperCase() : null;
    const applyPromoCredits = Boolean(body.applyPromoCredits);
    const campaignEvaluation = await evaluateCampaignsForCheckout({
      cartItems: authoritativeCartItems,
      deliveryMethod,
      buyerUid: buyerId,
      promoCode,
      applyPromoCredits,
      listings: quoteListings,
      vendors: state.vendors,
      starterPacks,
      feeConfig: state.feeConfig,
      deliveryConfig: state.deliveryConfig,
    });

    if (promoCode && campaignEvaluation.promoCodeStatus === 'invalid') {
      res.status(400).json({
        error: campaignEvaluation.promoCodeMessage || 'Promo code is invalid or expired.',
        quote,
        campaignEvaluation,
      });
      return;
    }

    const rawEffectiveQuote = campaignEvaluation.recalculatedQuote || quote;
    const requestedDestState = String(
      body.destinationState || body.deliveryAddress?.state || ''
    ).trim();
    const requestedDestCity = String(
      body.destinationCity || body.deliveryAddress?.city || ''
    ).trim();
    const vendorIdsInCart = Array.from(
      new Set((rawEffectiveQuote.vendorGroups || []).map((g: any) => String(g.vendorId)))
    );
    const deliveryProfilesMap =
      deliveryMethod === 'usedright_delivery' && requestedDestState
        ? await loadVendorDeliveryProfilesMap(vendorIdsInCart as string[])
        : {};
    const appliedDelivery = applyVendorManagedDeliveryToQuote({
      quote: rawEffectiveQuote,
      destinationState: requestedDestState || null,
      destinationCity: requestedDestCity || null,
      deliveryMethod,
      profilesMap: deliveryProfilesMap,
    });
    if (appliedDelivery.unavailableDestinations.length > 0) {
      res.status(409).json({
        error: `Delivery unavailable to ${appliedDelivery.destinationState || requestedDestState} for: ${appliedDelivery.unavailableDestinations.map((u) => u.vendorName).join(', ')}. Choose another state or in-store pickup.`,
        code: 'DESTINATION_UNAVAILABLE',
        unavailableDestinations: appliedDelivery.unavailableDestinations,
        quote: appliedDelivery.quote,
      });
      return;
    }
    if (appliedDelivery.unconfiguredPreorderVendors.length > 0) {
      res.status(409).json({
        error: `Nigerian dispatch location and delivery pricing are not configured for: ${appliedDelivery.unconfiguredPreorderVendors.map((u) => u.vendorName).join(', ')}. Checkout cannot invent a delivery fee.`,
        code: 'DELIVERY_NOT_CONFIGURED',
        unconfiguredPreorderVendors: appliedDelivery.unconfiguredPreorderVendors,
        quote: appliedDelivery.quote,
      });
      return;
    }
    const effectiveQuote = appliedDelivery.quote;
    const deliveryDeltaNaira =
      Number(effectiveQuote.deliveryFeeTotal || 0) - Number(rawEffectiveQuote.deliveryFeeTotal || 0);
    const payableAmountNaira = Math.max(
      0,
      Math.round(campaignEvaluation.finalPayableNaira + deliveryDeltaNaira)
    );
    const promoCreditSettled = payableAmountNaira === 0;

    const isGift = Boolean(body.isGift && body.giftDetails);
    const giftDetails = body.giftDetails as GiftOrderDetails | undefined;
    if (isGift && giftDetails) {
      const gVal = validateGiftOrderDetails(giftDetails, deliveryMethod);
      if (!gVal.valid) {
        res.status(400).json({ error: gVal.errors.join(' ') });
        return;
      }
    }

    const demoAllowed = isDemoModeAllowed();
    const isRealDemoAccount = isDemoAccountEmail(req.auth!.user.email);
    if (body.forceDemoMode && !isRealDemoAccount) {
      res.status(403).json({
        error: 'Forbidden: Non-demo customer accounts cannot force simulated demo checkout.',
      });
      return;
    }
    const isDemoCaller = isRealDemoAccount;
    if (isDemoCaller && !demoAllowed) {
      res.status(403).json({
        error: 'Demo checkout is disabled in production.',
      });
      return;
    }

    // 1. Live 3-party Bachs processing fee split gate (live checkout blocked if unconfigured/unapproved)
    const splitReadiness = isLiveProcessingSplitReady(state.feeConfig, isDemoCaller);
    if (!isDemoCaller && !promoCreditSettled && !splitReadiness.ready) {
      res.status(409).json({
        error:
          splitReadiness.reason ||
          'Live checkout is blocked until Super Admin configures and explicitly approves the 3-party Bachs processing fee allocation.',
        code: 'FEE_SPLIT_NOT_CONFIGURED',
      });
      return;
    }

    // 2. Conditional NIN Verification Gate (only when payableAmountNaira >= configured threshold)
    const ninThresholdConfig = state.ninThresholdConfig || {
      thresholdNaira: DEFAULT_NIN_THRESHOLD_NAIRA,
      enabled: true,
    };
    const [buyerDbRow] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.uid, buyerId))
      .limit(1);

    if (
      ninThresholdConfig.enabled &&
      payableAmountNaira >= ninThresholdConfig.thresholdNaira
    ) {
      const currentNinStatus = String(buyerDbRow?.ninStatus || 'not_started');
      if (currentNinStatus !== 'verified' && currentNinStatus !== 'passed') {
        res.status(428).json({
          error: `NIN verification is required for individual purchases of ₦${ninThresholdConfig.thresholdNaira.toLocaleString('en-NG')} or above.`,
          code: 'NIN_REQUIRED',
          thresholdNaira: ninThresholdConfig.thresholdNaira,
          payableAmountNaira,
          ninStatus: currentNinStatus,
        });
        return;
      }
    }

    // 3. Payment-payer separation (self vs someone else) — never mutates profile name or demands 3rd-party ID
    const expectedPayerType: 'self' | 'someone_else' =
      body.expectedPayerType === 'someone_else' ||
      (thirdPartyPayer && thirdPartyPayer.relationship !== 'Self')
        ? 'someone_else'
        : 'self';
    const declaredPayerName =
      expectedPayerType === 'someone_else'
        ? String(body.declaredPayerName || thirdPartyPayer?.payerFullName || '').trim()
        : String(body.declaredPayerName || buyerName).trim();
    if (expectedPayerType === 'someone_else' && declaredPayerName.length < 2) {
      res.status(400).json({
        error: "Enter the payer's full name as it appears on their payment account.",
      });
      return;
    }

    const bachsInfo = inspectBachsConfiguration();
    const gatewayDecision = assertExternalPaymentAllowed({
      isDemoUser: isRealDemoAccount,
      forceDemoMode: isRealDemoAccount && Boolean(body.forceDemoMode),
      isDemoTransaction: isDemoCaller,
    });

    if (!isDemoCaller && !promoCreditSettled && !gatewayDecision.allowRealGateway) {
      res.status(503).json({
        error: gatewayDecision.reason || 'Bachs payment gateway is not validly configured for this environment.',
      });
      return;
    }

    const reference = `UR-BCH-${Date.now()}-${crypto.randomInt(1000, 9999)}`;
    const expiresAt = new Date(Date.now() + 30 * 60_000);

    // Reserve inventory slots (and explicit physical unit if chosen) in PostgreSQL
    if (demoOutcome !== 'failed') {
      try {
        for (const ci of cartItems) {
          if (ci.starterPackId && ci.starterPackItems?.length) {
            for (const comp of ci.starterPackItems) {
              await createInventoryReservation({
                listingId: comp.listingId,
                variationId: null,
                sessionReference: reference,
                buyerUid: buyerId,
                quantity: ci.quantity * Math.max(1, comp.quantity ?? comp.quantityRequired ?? 1),
                ttlMinutes: 15,
              });
            }
          } else {
            await createInventoryReservation({
              listingId: ci.listing.id,
              variationId: ci.selectedVariation?.id ?? null,
              unitId: (ci as { selectedUnitId?: string | null }).selectedUnitId ?? null,
              sessionReference: reference,
              buyerUid: buyerId,
              quantity: ci.quantity,
              ttlMinutes: 15,
            });
          }
        }
      } catch (reserveErr) {
        await releaseInventoryReservationsForSession(reference).catch(() => {});
        throw reserveErr;
      }
    }

    const activeProcessingSplit = splitReadiness.split || {
      customerProcessingSharePct: Number(state.feeConfig?.customerProcessingSharePct ?? 0),
      vendorProcessingSharePct: Number(state.feeConfig?.vendorProcessingSharePct ?? 50),
      urplugProcessingSharePct: Number(state.feeConfig?.urplugProcessingSharePct ?? 50),
    };
    const verifiedLegalNameSnapshot =
      (buyerDbRow as any)?.verifiedLegalName ||
      buyerDbRow?.ninVerifiedName ||
      req.auth!.user.verifiedLegalName ||
      req.auth!.user.ninVerifiedName ||
      null;

    const authoritativeOrderOwnerId = buyerId;
    const sessionPayloadBase = {
      orderOwnerId: authoritativeOrderOwnerId,
      buyerName,
      buyerEmail,
      buyerPhone,
      payerInfo: body.payerInfo,
      thirdPartyPayer,
      expectedPayerType,
      declaredPayerName,
      bachsCustomerName: buyerName,
      customerVerifiedLegalNameSnapshot: verifiedLegalNameSnapshot,
      processingSplit: activeProcessingSplit,
      ninThresholdNairaSnapshot: ninThresholdConfig.thresholdNaira,
      isGift,
      giftDetails,
      deliveryMethod,
      deliveryAddress: body.deliveryAddress,
      destinationState: appliedDelivery.destinationState || requestedDestState || undefined,
      destinationCity: requestedDestCity || undefined,
      deliveryPricingMode: appliedDelivery.deliveryPricingMode,
      deliveryQuoteSnapshot: effectiveQuote,
      cartItems: authoritativeCartItems,
      referralDiscount: 0,
      promoCode,
      applyPromoCredits,
      promoCreditSettled,
      campaignEvaluation,
    };

    if (!isDemoCaller && !promoCreditSettled && gatewayDecision.allowRealGateway) {
      const appUrlRaw = String(process.env.APP_URL || '').trim();
      const baseReturnUrl = /^https?:\/\//i.test(appUrlRaw)
        ? appUrlRaw.replace(/\/+$/, '')
        : 'https://urplug.app';
      const successUrl = `${baseReturnUrl}/?payment=bachs_return&ref=${encodeURIComponent(reference)}`;
      const cancelUrl = `${baseReturnUrl}/?payment=cancelled&ref=${encodeURIComponent(reference)}`;

      let checkoutSession;
      try {
        checkoutSession = await createBachsCheckoutSession({
          reference,
          idempotencyKey,
          amountNaira: payableAmountNaira,
          customerEmail: body.payerInfo?.payerEmail || buyerEmail,
          customerName: declaredPayerName || buyerName,
          customerPhone: body.payerInfo?.payerPhone || buyerPhone,
          successUrl,
          cancelUrl,
          expiresInMinutes: 30,
          metadata: {
            idempotencyKey,
            buyerId,
            vendorCount: quote.vendorCount,
            expectedPayerType,
            declaredPayerName,
            isGift,
            promoCode: promoCode || null,
            promoCreditsAppliedNaira: campaignEvaluation.promoCreditsAppliedNaira,
          },
        });
      } catch (bachsErr) {
        await releaseInventoryReservationsForSession(reference).catch(() => {});
        res.status(502).json({
          error: (bachsErr as Error).message || 'Bachs checkout initialization failed.',
        });
        return;
      }

      await savePaymentSession({
        reference,
        idempotencyKey,
        buyerUid: buyerId,
        amount: payableAmountNaira,
        status: 'initialized',
        paymentProvider: 'bachs',
        paymentState: checkoutSession.status || 'created',
        bachsCheckoutId: checkoutSession.checkout_id,
        estimatedBachsFeeNaira: Math.round(effectiveQuote.estimatedProcessingFeeNaira ?? 0),
        customerProcessingShareNaira: Math.round(effectiveQuote.customerProcessingShareNaira ?? 0),
        vendorProcessingShareNaira: Math.round(effectiveQuote.vendorProcessingShareNaira ?? 0),
        urplugProcessingShareNaira: Math.round(effectiveQuote.urplugProcessingShareNaira ?? 0),
        expectedPayerType,
        declaredPayerName,
        bachsCustomerName: buyerName,
        isDemoTransaction: false,
        expiresAt,
        payload: sessionPayloadBase,
      });

      res.json({
        mode: bachsInfo.keyMode === 'live' ? 'bachs_live' : 'bachs_sandbox',
        reference,
        checkoutId: checkoutSession.checkout_id,
        checkoutUrl: checkoutSession.checkout_url,
        authorizationUrl: checkoutSession.checkout_url,
        amount: payableAmountNaira,
        currency: 'NGN',
        status: 'initialized',
        quote: effectiveQuote,
        campaignEvaluation,
      });
      return;
    }

    if (!isDemoCaller && promoCreditSettled) {
      await savePaymentSession({
        reference,
        idempotencyKey,
        buyerUid: buyerId,
        amount: 0,
        status: 'initialized',
        expectedPayerType,
        declaredPayerName,
        bachsCustomerName: buyerName,
        isDemoTransaction: false,
        expiresAt,
        payload: sessionPayloadBase,
      });
      res.json({
        mode: 'promo_credits_settled',
        reference,
        amount: 0,
        currency: 'NGN',
        status: 'initialized',
        message: 'Covered 100% by promotional credits and active campaigns. Ready for final order confirmation.',
        quote: effectiveQuote,
        campaignEvaluation,
      });
      return;
    }

    const demoStatus =
      demoOutcome === 'failed' ? 'failed' : demoOutcome === 'pending' ? 'pending' : 'initialized';
    const message =
      demoOutcome === 'failed'
        ? 'Simulated card/bank decline. No paid order was created.'
        : demoOutcome === 'pending'
        ? 'Simulated bank transfer awaiting confirmation. Duplicate attempts blocked.'
        : 'Demo payment authorized ready for verification.';

    if (demoOutcome !== 'failed') {
      await savePaymentSession({
        reference,
        idempotencyKey,
        buyerUid: buyerId,
        amount: payableAmountNaira,
        status: demoStatus,
        estimatedBachsFeeNaira: Math.round(effectiveQuote.estimatedProcessingFeeNaira ?? 0),
        customerProcessingShareNaira: Math.round(effectiveQuote.customerProcessingShareNaira ?? 0),
        vendorProcessingShareNaira: Math.round(effectiveQuote.vendorProcessingShareNaira ?? 0),
        urplugProcessingShareNaira: Math.round(effectiveQuote.urplugProcessingShareNaira ?? 0),
        expectedPayerType,
        declaredPayerName,
        bachsCustomerName: buyerName,
        isDemoTransaction: true,
        expiresAt,
        payload: sessionPayloadBase,
      });
    }

    res.json({
      mode: 'demo_isolated',
      reference,
      amount: payableAmountNaira,
      currency: 'NGN',
      status: demoStatus,
      message,
      quote: effectiveQuote,
      campaignEvaluation,
    });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Payment initialize error:', err);
    res.status(500).json({ error: 'Unable to initialize payment session.' });
  }
});

paymentsFinanceRouter.post('/payments/verify', requireAuth(), paymentRateLimit, async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const reference = String(req.body?.reference || '');
    const sessionRow = await getPaymentSession(reference);
    if (!sessionRow) {
      res.status(404).json({
        verified: false,
        status: 'not_found',
        error:
          'This payment attempt was not started or could not be found. No paid order was created—your cart is still saved so you can try again safely.',
      });
      return;
    }

    const p = sessionRow.payload as any;
    const isSessionOwner =
      sessionRow.buyerUid === req.auth!.user.uid ||
      p?.orderOwnerId === req.auth!.user.uid;
    const isAuthorizedFinanceOrOps =
      isSuperAdminOrOwner(req.auth!.staffProfile) ||
      hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'view') ||
      hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'view');

    if (!isSessionOwner && !isAuthorizedFinanceOrOps) {
      res.status(403).json({
        verified: false,
        error: 'Forbidden: You can only verify or retrieve your own payment sessions.',
      });
      return;
    }

    if (sessionRow.status === 'verified' && p.parentOrder) {
      res.json({
        verified: true,
        duplicate: true,
        parentOrder: p.parentOrder as ParentOrderRecord,
        childOrders: ((p.childOrders || []) as Order[]).map((o) =>
          sanitizeOrderForViewer(o, req.auth)
        ),
      });
      return;
    }

    if (sessionRow.status === 'failed') {
      res.status(402).json({
        verified: false,
        status: 'failed',
        error: 'Payment failed. No paid order was created.',
      });
      return;
    }

    if (sessionRow.status === 'pending' && !req.body?.forceCompletePending) {
      res.status(202).json({
        verified: false,
        status: 'pending',
        message: 'Payment confirmation is pending. Do not pay twice for the same order reference.',
      });
      return;
    }

    if (sessionRow.isDemoTransaction && !isDemoModeAllowed()) {
      res.status(403).json({
        verified: false,
        error: 'Demo payment verification is disabled in production.',
      });
      return;
    }

    const bachsInfo = inspectBachsConfiguration();
    const settledViaPromoCreditsOnly = sessionRow.amount === 0 && Boolean(p?.promoCreditSettled);
    let verifiedProcessingFeeNaira = 0;
    let verifiedBachsPaymentId: string | null = sessionRow.bachsPaymentId ?? null;
    let verifiedBachsCheckoutId: string | null = sessionRow.bachsCheckoutId ?? null;
    let bachsSenderName: string | null = null;

    if (!sessionRow.isDemoTransaction && !settledViaPromoCreditsOnly) {
      if (!bachsInfo.usableForCurrentEnvironment) {
        res.status(503).json({
          verified: false,
          error: bachsInfo.reason || 'Bachs payment verification unavailable.',
        });
        return;
      }

      let bachsStatus = '';
      let rawCurrencyValue: unknown = undefined;
      let rawAmountValue: unknown = undefined;
      let feePayload: any = null;

      if (verifiedBachsCheckoutId) {
        const checkout = await retrieveBachsCheckoutSession(verifiedBachsCheckoutId);
        const providerRef = String((checkout as any).reference || '').trim();
        if (providerRef && providerRef !== sessionRow.reference) {
          res.status(402).json({
            verified: false,
            error: 'Bachs checkout reference does not match this payment session.',
          });
          return;
        }
        bachsStatus = String(checkout.payment_status || checkout.status || '').toLowerCase();
        rawCurrencyValue = checkout.currency ?? checkout.charge?.currency;
        rawAmountValue = checkout.amount ?? checkout.charge?.amount;
        verifiedBachsPaymentId = checkout.charge?.payment_id || verifiedBachsPaymentId;
        feePayload = checkout.charge || checkout;
      } else if (verifiedBachsPaymentId) {
        const payment = await retrieveBachsPayment(verifiedBachsPaymentId);
        bachsStatus = String(payment.status || '').toLowerCase();
        rawCurrencyValue = payment.currency;
        rawAmountValue = payment.amount;
        feePayload = payment;
      }

      const bachsCurrency =
        typeof rawCurrencyValue === 'string' ? rawCurrencyValue.trim().toUpperCase() : '';
      const bachsAmountNaira =
        rawAmountValue !== undefined && rawAmountValue !== null && rawAmountValue !== ''
          ? Number(rawAmountValue)
          : NaN;

      const paidSuccess =
        bachsStatus === 'succeeded' ||
        bachsStatus === 'accepted' ||
        bachsStatus === 'completed';

      if (
        !paidSuccess ||
        bachsCurrency !== 'NGN' ||
        !Number.isFinite(bachsAmountNaira) ||
        bachsAmountNaira <= 0 ||
        Math.round(bachsAmountNaira) !== Math.round(sessionRow.amount)
      ) {
        res.status(402).json({
          verified: false,
          error: 'Bachs verification mismatch or incomplete payment.',
        });
        return;
      }

      verifiedProcessingFeeNaira = extractBachsProcessingFeeNaira(feePayload);
      const rawSender =
        feePayload?.payment_method_details?.bank_transfer?.sender_name ??
        feePayload?.bank_transfer?.sender_name ??
        null;
      bachsSenderName = typeof rawSender === 'string' && rawSender.trim() ? rawSender.trim() : null;
    }

    const activeSplit = p.processingSplit || {
      customerProcessingSharePct: 0,
      vendorProcessingSharePct: 50,
      urplugProcessingSharePct: 50,
    };
    const feeSplit = allocateThreePartyBachsFeeServer(verifiedProcessingFeeNaira, activeSplit);
    const estimatedFee = Number(sessionRow.estimatedBachsFeeNaira ?? 0);
    const feeReconciliationDeltaNaira = feeSplit.totalFeeNaira - estimatedFee;

    const result = await executeAtomicCheckoutTx({
      buyerId: sessionRow.buyerUid,
      orderOwnerId: p.orderOwnerId || sessionRow.buyerUid,
      buyerName: p.buyerName,
      buyerEmail: p.buyerEmail,
      buyerPhone: p.buyerPhone,
      payerInfo: p.payerInfo ? { ...p.payerInfo, paymentProviderRef: reference } : undefined,
      thirdPartyPayer: p.thirdPartyPayer,
      expectedPayerType: p.expectedPayerType || sessionRow.expectedPayerType || 'self',
      declaredPayerName: p.declaredPayerName || sessionRow.declaredPayerName || p.buyerName,
      bachsCustomerName: p.bachsCustomerName || sessionRow.bachsCustomerName || p.buyerName,
      bachsSenderName,
      customerVerifiedLegalNameSnapshot: p.customerVerifiedLegalNameSnapshot ?? null,
      isGift: p.isGift,
      giftDetails: p.giftDetails,
      cartItems: p.cartItems,
      deliveryMethod: p.deliveryMethod,
      referralDiscount: 0,
      promoCode: p.promoCode || null,
      applyPromoCredits: Boolean(p.applyPromoCredits),
      expectedPayableNaira: sessionRow.amount,
      idempotencyKey: sessionRow.idempotencyKey,
      paymentProviderRef: reference,
      bachsProcessingFeeNaira: verifiedProcessingFeeNaira,
      isDemoTransaction: sessionRow.isDemoTransaction,
      deliveryAddress: p.deliveryAddress,
      destinationState: p.destinationState || p.deliveryAddress?.state,
      destinationCity: p.destinationCity || p.deliveryAddress?.city,
    });

    await savePaymentSession({
      reference,
      idempotencyKey: sessionRow.idempotencyKey,
      buyerUid: sessionRow.buyerUid,
      amount: sessionRow.amount,
      status: 'verified',
      paymentProvider: sessionRow.isDemoTransaction ? 'demo' : 'bachs',
      paymentState: 'succeeded',
      bachsCheckoutId: verifiedBachsCheckoutId,
      bachsPaymentId: verifiedBachsPaymentId,
      bachsProcessingFeeNaira: feeSplit.totalFeeNaira,
      customerProcessingShareNaira: feeSplit.customerShareNaira,
      urplugProcessingShareNaira: feeSplit.urplugShareNaira,
      vendorProcessingShareNaira: feeSplit.vendorShareNaira,
      actualBachsFeeNaira: feeSplit.totalFeeNaira,
      feeReconciliationDeltaNaira,
      isFeeReconciled: !sessionRow.isDemoTransaction,
      expectedPayerType: p.expectedPayerType || sessionRow.expectedPayerType || 'self',
      declaredPayerName: p.declaredPayerName || sessionRow.declaredPayerName || p.buyerName,
      bachsCustomerName: p.bachsCustomerName || sessionRow.bachsCustomerName || p.buyerName,
      bachsSenderName,
      isDemoTransaction: sessionRow.isDemoTransaction,
      expiresAt: sessionRow.expiresAt,
      verifiedAt: new Date(),
      payload: {
        ...p,
        bachsSenderName,
        parentOrder: result.parentOrder,
        childOrders: result.childOrders,
        campaignEvaluation: result.campaignEvaluation || p.campaignEvaluation,
      },
    });

    res.json({
      verified: true,
      duplicate: Boolean(result.duplicateSkipped),
      parentOrder: result.parentOrder,
      childOrders: result.childOrders.map((o) => sanitizeOrderForViewer(o, req.auth)),
      campaignEvaluation: result.campaignEvaluation || p.campaignEvaluation,
    });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ verified: false, error: err.message });
      return;
    }
    console.error('Payment verify error:', err);
    res.status(500).json({ verified: false, error: 'Unable to verify checkout payment.' });
  }
});

paymentsFinanceRouter.post('/payments/:reference/cancel', requireAuth(), paymentRateLimit, async (req, res) => {
  try {
    const reference = String(req.params.reference || '');
    const sessionRow = await getPaymentSession(reference);
    if (!sessionRow) {
      res.status(404).json({ error: 'Payment session not found.' });
      return;
    }
    if (sessionRow.buyerUid !== req.auth!.user.uid) {
      res.status(403).json({ error: 'Forbidden: Only the checkout session owner may cancel it.' });
      return;
    }
    if (sessionRow.status === 'verified') {
      res.status(409).json({ error: 'Verified payments cannot be cancelled; open a return or dispute instead.' });
      return;
    }
    await releaseInventoryReservationsForSession(reference);
    await savePaymentSession({
      reference,
      idempotencyKey: sessionRow.idempotencyKey,
      buyerUid: sessionRow.buyerUid,
      amount: sessionRow.amount,
      status: 'abandoned',
      isDemoTransaction: sessionRow.isDemoTransaction,
      expiresAt: sessionRow.expiresAt,
      payload: sessionRow.payload || {},
    });
    res.json({ ok: true, status: 'abandoned', reservationsReleased: true });
  } catch (err) {
    console.error('Payment cancel error:', err);
    res.status(500).json({ error: 'Unable to cancel checkout payment session.' });
  }
});

// Raw-body HMAC Bachs Webhook handler (mounted with express.raw in server.ts)
paymentsFinanceRouter.post('/payments/webhook', async (req, res) => {
  let providerEventId = `evt-${crypto.randomUUID()}`;
  let eventType = 'unknown';
  let reference: string | undefined;
  let signatureValid = false;
  let parsedEvent: Record<string, any> = {};

  try {
    const rawBuffer = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const webhookSecret = String(process.env.BACHS_WEBHOOK_SECRET || '').trim();

    if (!webhookSecret) {
      res.status(503).json({
        error: 'Bachs webhook verification unavailable: BACHS_WEBHOOK_SECRET is not configured for this environment.',
      });
      return;
    }

    const verified = verifyBachsWebhookSignature(rawBuffer, req.headers as Record<string, string | string[] | undefined>, webhookSecret);
    if (!verified.valid) {
      const hashId = crypto.createHash('sha256').update(rawBuffer).digest('hex').slice(0, 24);
      await recordPaymentWebhookEvent({
        provider: 'bachs',
        eventType: 'invalid_signature',
        providerEventId: `sigfail-${hashId}`,
        signatureValid: false,
        processingStatus: 'failed',
        payload: { rawLength: rawBuffer.length },
        errorMessage: verified.error || 'Invalid Bachs webhook signature.',
      }).catch(() => {});
      res.status(401).json({ error: verified.error || 'Invalid Bachs webhook signature.' });
      return;
    }

    signatureValid = true;
    const webhookEvent = verified.event;
    parsedEvent = webhookEvent as unknown as Record<string, any>;
    eventType = String(webhookEvent.type || 'unknown');
    const eventData = (webhookEvent.data || {}) as Record<string, any>;
    reference = eventData.reference
      ? String(eventData.reference)
      : eventData.checkout_reference
      ? String(eventData.checkout_reference)
      : undefined;
    providerEventId = String(
      webhookEvent.id ||
        eventData.id ||
        `${eventType}:${reference || crypto.createHash('sha256').update(rawBuffer).digest('hex').slice(0, 16)}`
    );

    const logInsert = await recordPaymentWebhookEvent({
      provider: 'bachs',
      eventType,
      providerEventId,
      reference,
      signatureValid,
      processingStatus: 'received',
      payload: parsedEvent,
    });

    if (!logInsert.inserted) {
      res.status(200).json({ received: true, duplicate: true });
      return;
    }

    if (eventType === 'payout.completed' || eventType === 'payout.failed') {
      const payoutId = String(eventData.id || eventData.payout_id || '');
      if (payoutId) {
        const outcome = eventType === 'payout.completed' ? 'paid' : 'failed';
        const failureReason =
          eventType === 'payout.failed'
            ? String(eventData.failure_reason || 'Bachs reported payout failure.')
            : null;
        await finalizeBachsPayoutWebhook({
          payoutId,
          outcome,
          failureReason,
        });
      }
      await recordPaymentWebhookEvent({
        provider: 'bachs',
        eventType,
        providerEventId,
        reference,
        signatureValid,
        processingStatus: 'processed',
        payload: parsedEvent,
      });
      res.status(200).json({ received: true });
      return;
    }

    if (
      eventType === 'refund.created' ||
      eventType === 'refund.succeeded' ||
      eventType === 'refund.completed' ||
      eventType === 'refund.failed'
    ) {
      const bachsRefundId = String(eventData.id || eventData.refund_id || '').trim();
      if (bachsRefundId) {
        const matched = await db
          .select()
          .from(refundRequests)
          .where(eq(refundRequests.bachsRefundId, bachsRefundId))
          .limit(1);
        const reqRow = matched[0];
        if (reqRow) {
          if (eventType === 'refund.created' && reqRow.status !== 'completed') {
            await db
              .update(refundRequests)
              .set({ status: 'submitted', updatedAt: new Date() })
              .where(eq(refundRequests.id, reqRow.id));
          } else if (
            (eventType === 'refund.succeeded' || eventType === 'refund.completed') &&
            reqRow.status !== 'completed'
          ) {
            await finalizeRefundRequestCompletion({
              refundRequestId: reqRow.id,
              actorUid: 'bachs_webhook',
              providerReference: String(eventData.reference || bachsRefundId),
              evidenceNote: `Confirmed via Bachs ${eventType} webhook`,
            });
          } else if (eventType === 'refund.failed' && reqRow.status !== 'completed') {
            await db
              .update(refundRequests)
              .set({
                status: 'failed',
                failureReason: String(eventData.failure_reason || 'Bachs reported refund failure.'),
                updatedAt: new Date(),
              })
              .where(eq(refundRequests.id, reqRow.id));
          }
        }
      }
      await recordPaymentWebhookEvent({
        provider: 'bachs',
        eventType,
        providerEventId,
        reference,
        signatureValid,
        processingStatus: 'processed',
        payload: parsedEvent,
      });
      res.status(200).json({ received: true });
      return;
    }

    if (!reference) {
      await recordPaymentWebhookEvent({
        provider: 'bachs',
        eventType,
        providerEventId,
        signatureValid,
        processingStatus: 'ignored',
        payload: parsedEvent,
      });
      res.status(200).json({ received: true, ignored: true });
      return;
    }

    const sessionRow = await getPaymentSession(reference);
    if (!sessionRow || sessionRow.status === 'verified' || sessionRow.isDemoTransaction) {
      await recordPaymentWebhookEvent({
        provider: 'bachs',
        eventType,
        providerEventId,
        reference,
        signatureValid,
        processingStatus: 'ignored',
        payload: parsedEvent,
      });
      res.status(200).json({ received: true, duplicate: Boolean(sessionRow) });
      return;
    }

    if (
      eventType === 'checkout_session.expired' ||
      eventType === 'checkout.expired' ||
      eventType === 'payment.failed' ||
      eventType === 'checkout_session.failed'
    ) {
      await releaseInventoryReservationsForSession(reference);
      const isExpired = eventType.includes('expired');
      await savePaymentSession({
        reference,
        idempotencyKey: sessionRow.idempotencyKey,
        buyerUid: sessionRow.buyerUid,
        amount: sessionRow.amount,
        status: isExpired ? 'abandoned' : 'failed',
        paymentProvider: 'bachs',
        paymentState: isExpired ? 'expired' : 'failed',
        bachsCheckoutId: sessionRow.bachsCheckoutId,
        bachsPaymentId: sessionRow.bachsPaymentId,
        isDemoTransaction: sessionRow.isDemoTransaction,
        expiresAt: sessionRow.expiresAt,
        payload: sessionRow.payload || {},
      });
      await recordPaymentWebhookEvent({
        provider: 'bachs',
        eventType,
        providerEventId,
        reference,
        signatureValid,
        processingStatus: 'processed',
        payload: parsedEvent,
      });
      res.status(200).json({ received: true, reservationsReleased: true });
      return;
    }

    if (
      eventType === 'checkout_session.completed' ||
      eventType === 'checkout.completed' ||
      eventType === 'payment.succeeded'
    ) {
      const rawAmount = eventData.amount ?? eventData.charge?.amount;
      const rawCurrency = eventData.currency ?? eventData.charge?.currency;
      const webhookAmountNaira =
        rawAmount !== undefined && rawAmount !== null && rawAmount !== '' ? Number(rawAmount) : NaN;
      const webhookCurrency =
        typeof rawCurrency === 'string' ? rawCurrency.trim().toUpperCase() : '';
      if (
        webhookCurrency !== 'NGN' ||
        !Number.isFinite(webhookAmountNaira) ||
        webhookAmountNaira <= 0 ||
        Math.round(webhookAmountNaira) !== Math.round(sessionRow.amount)
      ) {
        await recordPaymentWebhookEvent({
          provider: 'bachs',
          eventType,
          providerEventId,
          reference,
          signatureValid,
          processingStatus: 'failed',
          payload: parsedEvent,
          errorMessage: 'Webhook amount or currency missing or mismatch.',
        });
        res.status(400).json({ error: 'Webhook amount or currency mismatch.' });
        return;
      }

      const processingFeeNaira = extractBachsProcessingFeeNaira(eventData.charge || eventData);
      const rawWebhookSender =
        eventData.payment_method_details?.bank_transfer?.sender_name ??
        eventData.charge?.payment_method_details?.bank_transfer?.sender_name ??
        null;
      const bachsSenderName =
        typeof rawWebhookSender === 'string' && rawWebhookSender.trim()
          ? rawWebhookSender.trim()
          : null;

      const p = sessionRow.payload as any;
      const activeSplit = p.processingSplit || {
        customerProcessingSharePct: 0,
        vendorProcessingSharePct: 50,
        urplugProcessingSharePct: 50,
      };
      const feeSplit = allocateThreePartyBachsFeeServer(processingFeeNaira, activeSplit);
      const estimatedFee = Number(sessionRow.estimatedBachsFeeNaira ?? 0);
      const feeReconciliationDeltaNaira = feeSplit.totalFeeNaira - estimatedFee;

      const result = await executeAtomicCheckoutTx({
        buyerId: sessionRow.buyerUid,
        orderOwnerId: p.orderOwnerId || sessionRow.buyerUid,
        buyerName: p.buyerName,
        buyerEmail: p.buyerEmail,
        buyerPhone: p.buyerPhone,
        payerInfo: p.payerInfo ? { ...p.payerInfo, paymentProviderRef: reference } : undefined,
        thirdPartyPayer: p.thirdPartyPayer,
        expectedPayerType: p.expectedPayerType || sessionRow.expectedPayerType || 'self',
        declaredPayerName: p.declaredPayerName || sessionRow.declaredPayerName || p.buyerName,
        bachsCustomerName: p.bachsCustomerName || sessionRow.bachsCustomerName || p.buyerName,
        bachsSenderName,
        customerVerifiedLegalNameSnapshot: p.customerVerifiedLegalNameSnapshot ?? null,
        isGift: p.isGift,
        giftDetails: p.giftDetails,
        cartItems: p.cartItems,
        deliveryMethod: p.deliveryMethod,
        referralDiscount: 0,
        promoCode: p.promoCode || null,
        applyPromoCredits: Boolean(p.applyPromoCredits),
        expectedPayableNaira: sessionRow.amount,
        idempotencyKey: sessionRow.idempotencyKey,
        paymentProviderRef: reference,
        bachsProcessingFeeNaira: processingFeeNaira,
        isDemoTransaction: sessionRow.isDemoTransaction,
        deliveryAddress: p.deliveryAddress,
      });

      await savePaymentSession({
        reference,
        idempotencyKey: sessionRow.idempotencyKey,
        buyerUid: sessionRow.buyerUid,
        amount: sessionRow.amount,
        status: 'verified',
        paymentProvider: 'bachs',
        paymentState: 'succeeded',
        bachsCheckoutId: String(eventData.checkout_id || sessionRow.bachsCheckoutId || '') || null,
        bachsPaymentId: String(eventData.payment_id || eventData.charge?.payment_id || sessionRow.bachsPaymentId || '') || null,
        bachsProcessingFeeNaira: feeSplit.totalFeeNaira,
        customerProcessingShareNaira: feeSplit.customerShareNaira,
        urplugProcessingShareNaira: feeSplit.urplugShareNaira,
        vendorProcessingShareNaira: feeSplit.vendorShareNaira,
        actualBachsFeeNaira: feeSplit.totalFeeNaira,
        feeReconciliationDeltaNaira,
        isFeeReconciled: true,
        expectedPayerType: p.expectedPayerType || sessionRow.expectedPayerType || 'self',
        declaredPayerName: p.declaredPayerName || sessionRow.declaredPayerName || p.buyerName,
        bachsCustomerName: p.bachsCustomerName || sessionRow.bachsCustomerName || p.buyerName,
        bachsSenderName,
        isDemoTransaction: sessionRow.isDemoTransaction,
        expiresAt: sessionRow.expiresAt,
        verifiedAt: new Date(),
        payload: {
          ...p,
          bachsSenderName,
          parentOrder: result.parentOrder,
          childOrders: result.childOrders,
          campaignEvaluation: result.campaignEvaluation || p.campaignEvaluation,
        },
      });
    }

    await recordPaymentWebhookEvent({
      provider: 'bachs',
      eventType,
      providerEventId,
      reference,
      signatureValid,
      processingStatus: 'processed',
      payload: parsedEvent,
    });
    res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook processing error:', err);
    await recordPaymentWebhookEvent({
      provider: 'bachs',
      eventType,
      providerEventId,
      reference,
      signatureValid,
      processingStatus: 'failed',
      payload: parsedEvent,
      errorMessage: err instanceof Error ? err.message : String(err),
    }).catch(() => {});
    res.status(400).json({ error: 'Malformed webhook payload.' });
  }
});

// ========== FINANCE GOVERNANCE & MAKER-CHECKER ENDPOINTS ==========

paymentsFinanceRouter.post(
  '/admin/fees',
  requireSuperAdminOrOwner(),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const customerFeeRate = Number(body.customerFeeRate);
      const vendorFeeRate = Number(body.vendorFeeRate);
      const customerFeeCapNaira =
        body.customerFeeCapNaira !== undefined
          ? Number(body.customerFeeCapNaira)
          : state.feeConfig?.customerFeeCapNaira ?? MAX_CUSTOMER_FEE_NAIRA;
      const vendorFeeCapNaira =
        body.vendorFeeCapNaira !== undefined
          ? Number(body.vendorFeeCapNaira)
          : state.feeConfig?.vendorFeeCapNaira ?? MAX_VENDOR_FEE_NAIRA;
      const customerFeeMinNaira =
        body.customerFeeMinNaira !== undefined
          ? Number(body.customerFeeMinNaira)
          : state.feeConfig?.customerFeeMinNaira ?? MIN_CUSTOMER_FEE_NAIRA;
      const vendorFeeMinNaira =
        body.vendorFeeMinNaira !== undefined
          ? Number(body.vendorFeeMinNaira)
          : state.feeConfig?.vendorFeeMinNaira ?? MIN_VENDOR_FEE_NAIRA;
      const effectiveDate =
        body.effectiveDate !== undefined
          ? String(body.effectiveDate).trim()
          : new Date().toISOString().slice(0, 10);
      const deliveryCapNaira =
        body.deliveryCapNaira !== undefined
          ? Number(body.deliveryCapNaira)
          : state.feeConfig?.deliveryCapNaira ?? MAX_CHECKOUT_DELIVERY_FEE;
      const customerProcessingSharePct =
        body.customerProcessingSharePct !== undefined
          ? Number(body.customerProcessingSharePct)
          : state.feeConfig?.customerProcessingSharePct;
      const vendorProcessingSharePct =
        body.vendorProcessingSharePct !== undefined
          ? Number(body.vendorProcessingSharePct)
          : state.feeConfig?.vendorProcessingSharePct;
      const urplugProcessingSharePct =
        body.urplugProcessingSharePct !== undefined
          ? Number(body.urplugProcessingSharePct)
          : state.feeConfig?.urplugProcessingSharePct;

      const validation = validatePlatformFeeConfig({
        customerFeeRate,
        vendorFeeRate,
        customerFeeMinNaira,
        vendorFeeMinNaira,
        customerFeeCapNaira,
        vendorFeeCapNaira,
        deliveryCapNaira,
        customerProcessingSharePct,
        vendorProcessingSharePct,
        urplugProcessingSharePct,
        vendorSpecificRates: body.vendorSpecificRates,
        effectiveDate,
      });

      if (!validation.valid) {
        res.status(400).json({ error: validation.errors.join(' '), errors: validation.errors });
        return;
      }

      const hasSplitInputs =
        customerProcessingSharePct !== undefined &&
        vendorProcessingSharePct !== undefined &&
        urplugProcessingSharePct !== undefined;
      const processingSplitConfigured =
        hasSplitInputs &&
        validateThreePartyProcessingSplit({
          customerProcessingSharePct,
          vendorProcessingSharePct,
          urplugProcessingSharePct,
        }).valid;
      const processingSplitApproved =
        Boolean(
          body.processingSplitApproved !== undefined
            ? body.processingSplitApproved
            : state.feeConfig?.processingSplitApproved
        ) && processingSplitConfigured;

      const proposedConfig = {
        customerFeeRate,
        vendorFeeRate,
        customerFeeMinNaira,
        vendorFeeMinNaira,
        customerFeeCapNaira,
        vendorFeeCapNaira,
        deliveryCapNaira,
        customerProcessingSharePct,
        vendorProcessingSharePct,
        urplugProcessingSharePct,
        processingSplitConfigured,
        processingSplitApproved,
        vendorSpecificRates: body.vendorSpecificRates,
        promotionalLabel: body.promotionalLabel,
        effectiveDate,
        expiryDate: body.expiryDate,
        eligibilityRules: body.eligibilityRules,
      };
      const reason = String(body.reason || 'Super Admin fee configuration update').trim();

      const approval = await createMakerCheckerApproval({
        actionType: 'fee_config_change',
        department: 'finance_payments',
        targetType: 'platform_fee_config',
        targetId: 'fee_config',
        makerUid: req.auth!.user.uid,
        makerName: req.auth!.user.name,
        makerRole: req.auth!.staffProfile?.hierarchyRole || 'super_admin',
        beforeState: state.feeConfig as unknown as Record<string, unknown>,
        afterState: proposedConfig as unknown as Record<string, unknown>,
        reason: reason.length >= 5 ? reason : 'Super Admin fee configuration update',
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'super_admin',
        department: 'finance_payments',
        action: 'fee_config_change_queued',
        targetType: 'platform_fee_config',
        targetId: 'fee_config',
        beforeState: state.feeConfig as unknown as Record<string, unknown>,
        afterState: proposedConfig as unknown as Record<string, unknown>,
        approvalId: approval.id,
        executionStatus: 'queued',
        reason: reason.length >= 5 ? reason : 'Super Admin fee configuration update',
      });

      res.status(202).json({
        ok: true,
        queuedForApproval: true,
        approval,
        message: 'Platform fee configuration change queued for independent Super Admin Maker-Checker approval.',
      });
    } catch (err) {
      console.error('Fee update error:', err);
      res.status(500).json({ error: 'Unable to process fee configuration update.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/settlements/:holdId/release',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const hold = state.paymentHolds.find((h) => h.id === req.params.holdId);
      if (!hold) {
        res.status(404).json({ error: 'Payment hold record not found.' });
        return;
      }
      if (hold.isDisputed) {
        res.status(409).json({ error: 'Cannot settle funds while an active dispute is open.' });
        return;
      }
      if (hold.status === 'Settled' || hold.status === 'Refunded') {
        res.status(409).json({ error: `Payment hold is already ${hold.status}.` });
        return;
      }

      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 5) {
        res.status(400).json({ error: 'Provide an operational reason (5+ characters) for payout settlement.' });
        return;
      }

      const thresholds = await getMakerCheckerThresholds();
      const mc = requiresMakerChecker({
        actionType: 'settlement_release',
        amountNaira: hold.netVendorPayout,
        thresholds,
      });

      if (mc.required) {
        const approval = await createMakerCheckerApproval({
          actionType: 'settlement_release',
          department: 'finance_payments',
          targetType: 'payment_hold',
          targetId: hold.id,
          makerUid: req.auth!.user.uid,
          makerName: req.auth!.user.name,
          makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
          amountNaira: hold.netVendorPayout,
          beforeState: {
            holdId: hold.id,
            orderNumber: hold.orderNumber,
            status: hold.status,
            netVendorPayout: hold.netVendorPayout,
          },
          afterState: {
            holdId: hold.id,
            orderNumber: hold.orderNumber,
            status: 'Settled',
            netVendorPayout: hold.netVendorPayout,
            settledVia: 'Platform / Bachs Settlement Ledger',
          },
          reason,
          supportingData: {
            orderId: hold.orderId,
            vendorId: hold.vendorId,
            vendorName: hold.vendorName,
            triggerRule: mc.triggerRule,
          },
        });
        res.status(202).json({
          ok: true,
          queuedForApproval: true,
          approval,
          message: 'Settlement release queued for second Checker approval.',
        });
        return;
      }

      if (
        !isSuperAdminOrOwner(req.auth!.staffProfile) &&
        !hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'approve')
      ) {
        res.status(403).json({
          error: 'Forbidden: Finance Checker approval permission is required to execute direct settlement release.',
        });
        return;
      }

      const settledState = completeOrderSettlement(state, hold.orderId);
      const nextHold = settledState.paymentHolds.find((h) => h.id === hold.id)!;
      const nextOrder = settledState.orders.find((o) => o.id === hold.orderId);
      await upsertPaymentHoldRecord(nextHold);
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
        description: `Settled net payout of ${formatNairaServer(hold.netVendorPayout)} to vendor for ${hold.orderNumber}`,
        isDemo: Boolean(nextOrder?.isDemoTransaction),
        metadata: { actorUid: req.auth!.user.uid, holdId: hold.id },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'settlement_released',
        targetType: 'payment_hold',
        targetId: hold.id,
        beforeState: { status: hold.status },
        afterState: { status: 'Settled', netVendorPayout: hold.netVendorPayout },
        reason,
      });

      const vendorOwnerUid = resolveVendorOwnerUidFromState(
        hold.vendorId,
        settledState.vendors as any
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

      res.json({ ok: true, hold: nextHold });
    } catch (err) {
      console.error('Settlement release error:', err);
      res.status(500).json({ error: 'Unable to process settlement release.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/refunds',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const schema = z.object({
        orderId: z.string().min(1),
        amountNaira: z.number().positive(),
        reason: z.string().min(6),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide valid orderId, refund amountNaira, and reason (6+ chars).' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const order = state.orders.find((o) => o.id === parsed.data.orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (order.paymentStatus === 'Refunded') {
        res.status(409).json({ error: 'This order has already been refunded. Duplicate refund blocked.' });
        return;
      }

      const thresholds = await getMakerCheckerThresholds();
      const mc = requiresMakerChecker({
        actionType: 'refund_issue',
        amountNaira: parsed.data.amountNaira,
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
          amountNaira: parsed.data.amountNaira,
          beforeState: {
            orderNumber: order.orderNumber,
            paymentStatus: order.paymentStatus,
            fulfillmentStatus: order.fulfillmentStatus,
            totalAmount: order.totalAmount,
          },
          afterState: {
            orderNumber: order.orderNumber,
            paymentStatus: 'Refunded',
            fulfillmentStatus: 'Refunded',
            refundedAmount: parsed.data.amountNaira,
          },
          reason: parsed.data.reason,
          supportingData: { triggerRule: mc.triggerRule },
        });
        res.status(202).json({
          ok: true,
          queuedForApproval: true,
          approval,
          message: 'Refund exceeds auto-approval threshold and was queued for Maker-Checker review.',
        });
        return;
      }

      // Close bypass: direct order mutation is disallowed; queue into dual-path refund_requests workflow
      if (Math.round(parsed.data.amountNaira) > Math.round(order.totalAmount)) {
        res.status(400).json({ error: 'Refund amount cannot exceed original order total.' });
        return;
      }
      const refundReqId = `refreq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const [createdRefundReq] = await db
        .insert(refundRequests)
        .values({
          id: refundReqId,
          orderId: order.id,
          vendorId: order.vendorId || order.listing?.sellerId || '',
          buyerUid: order.buyerId,
          method: 'manual_bank_transfer',
          status: 'pending',
          amountNaira: Math.round(parsed.data.amountNaira),
          currency: 'NGN',
          reason: parsed.data.reason,
          requestedByUid: req.auth!.user.uid,
          isDemo: Boolean(order.isDemoTransaction),
          environment: resolveAppEnvironment(),
        })
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'refund_request_created',
        targetType: 'refund_request',
        targetId: refundReqId,
        beforeState: { paymentStatus: order.paymentStatus },
        afterState: { orderId: order.id, amountNaira: Math.round(parsed.data.amountNaira), status: 'pending' },
        executionStatus: 'queued',
        reason: parsed.data.reason,
      });

      res.status(202).json({
        ok: true,
        queuedForApproval: true,
        refundRequest: createdRefundReq,
        message:
          'Direct refunds cannot bypass verification. Request queued in /api/admin/finance/refund-requests awaiting independent Finance Checker approval and execution confirmation.',
      });
    } catch (err) {
      console.error('Refund error:', err);
      res.status(500).json({ error: 'Unable to issue refund.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/vendor-bank',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const schema = z.object({
        vendorId: z.string().min(1),
        bankName: z.string().min(2),
        bankCode: z.string().trim().min(2).max(20).optional(),
        accountNumber: z.string().regex(/^\d{10}$/, 'Provide a valid 10-digit NUBAN account number.'),
        accountName: z.string().min(2),
        reason: z.string().min(6),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bank details.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const vendor = state.vendors.find((v) => v.id === parsed.data.vendorId);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      const approval = await createMakerCheckerApproval({
        actionType: 'vendor_bank_change',
        department: 'finance_payments',
        targetType: 'vendor',
        targetId: vendor.id,
        makerUid: req.auth!.user.uid,
        makerName: req.auth!.user.name,
        makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        beforeState: {
          bankName: vendor.payoutBankAccount?.bankName || 'Unset',
          bankCode: vendor.payoutBankAccount?.bankCode || undefined,
          accountNumberMasked: vendor.payoutBankAccount?.accountNumber
            ? `******${vendor.payoutBankAccount.accountNumber.slice(-4)}`
            : 'Unset',
        },
        afterState: {
          bankName: parsed.data.bankName,
          bankCode: parsed.data.bankCode || vendor.payoutBankAccount?.bankCode,
          accountNumber: parsed.data.accountNumber,
          accountName: parsed.data.accountName,
          verified: true,
        },
        reason: parsed.data.reason,
        supportingData: { vendorNumber: vendor.vendorNumber, vendorName: vendor.name },
      });

      res.status(202).json({
        ok: true,
        queuedForApproval: true,
        approval,
        message: 'Payout bank account change queued for Maker-Checker verification.',
      });
    } catch (err) {
      console.error('Vendor bank change error:', err);
      res.status(500).json({ error: 'Unable to submit payout bank change.' });
    }
  }
);

// ========== BACHS DAILY PAYOUT BATCHES & VENDOR RESERVES ==========

paymentsFinanceRouter.get(
  '/admin/finance/payout-batches',
  requireStaffScope('finance_payments', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
      const batches = await listPayoutBatches(limit);
      res.json({ ok: true, batches });
    } catch (err) {
      console.error('List payout batches error:', err);
      res.status(500).json({ error: 'Unable to load Bachs payout batches.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/payout-batches/run',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const dryRun = Boolean(req.body?.dryRun);
      if (
        !dryRun &&
        !isSuperAdminOrOwner(req.auth!.staffProfile) &&
        !hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'approve')
      ) {
        res.status(403).json({
          error: 'Forbidden: Finance Checker approval permission is required to execute live daily payout batches.',
        });
        return;
      }

      const result = await runDailyVendorPayoutBatch({
        batchDate: req.body?.batchDate ? String(req.body.batchDate) : undefined,
        triggeredByUid: req.auth!.user.uid,
        dryRun,
        includeDemo: req.body?.includeDemo !== undefined ? Boolean(req.body.includeDemo) : undefined,
        vendorIdFilter: req.body?.vendorId ? String(req.body.vendorId) : undefined,
        notes: req.body?.notes ? String(req.body.notes) : undefined,
      });

      res.json({ ok: true, result });
    } catch (err) {
      if (err instanceof HttpDomainError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('Run daily payout batch error:', err);
      res.status(500).json({ error: 'Unable to process daily Bachs payout batch.' });
    }
  }
);

paymentsFinanceRouter.get(
  '/admin/finance/reserves',
  requireStaffScope('finance_payments', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const vendorId = req.query.vendorId ? String(req.query.vendorId) : undefined;
      const reserves = await listVendorReserves(vendorId);
      res.json({ ok: true, reserves });
    } catch (err) {
      console.error('List vendor reserves error:', err);
      res.status(500).json({ error: 'Unable to load vendor reserves.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/reserves',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const schema = z.object({
        vendorId: z.string().min(1),
        reserveType: z.enum(['rolling', 'fixed_hold', 'negative_liability']).default('rolling'),
        amountNaira: z.number().positive(),
        reason: z.string().min(5),
        releaseAt: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reserve parameters.' });
        return;
      }

      const approval = await createMakerCheckerApproval({
        actionType: 'vendor_reserve_create',
        department: 'finance_payments',
        targetType: 'vendor_reserve',
        targetId: parsed.data.vendorId,
        makerUid: req.auth!.user.uid,
        makerName: req.auth!.user.name,
        makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        amountNaira: Math.round(parsed.data.amountNaira),
        beforeState: {},
        afterState: {
          vendorId: parsed.data.vendorId,
          reserveType: parsed.data.reserveType,
          amountNaira: Math.round(parsed.data.amountNaira),
          releaseAt: parsed.data.releaseAt ?? null,
        },
        reason: parsed.data.reason,
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'vendor_reserve_create_queued',
        targetType: 'vendor_reserve',
        targetId: parsed.data.vendorId,
        afterState: {
          vendorId: parsed.data.vendorId,
          reserveType: parsed.data.reserveType,
          amountNaira: Math.round(parsed.data.amountNaira),
        },
        approvalId: approval.id,
        executionStatus: 'queued',
        reason: parsed.data.reason,
      });

      res.status(202).json({
        ok: true,
        queuedForApproval: true,
        approval,
        message: 'Vendor reserve hold queued for independent Finance Checker Maker-Checker approval.',
      });
    } catch (err) {
      console.error('Create vendor reserve error:', err);
      res.status(500).json({ error: 'Unable to create vendor reserve.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/reserves/:id/release',
  requireStaffScope('finance_payments', 'approve'),
  async (req, res) => {
    try {
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 5) {
        res.status(400).json({ error: 'Provide a reason (5+ characters) to release the vendor reserve.' });
        return;
      }
      const reserve = await releaseVendorReserve({
        reserveId: req.params.id,
        actorUid: req.auth!.user.uid,
        reason,
      });
      if (!reserve) {
        res.status(404).json({ error: 'Vendor reserve not found.' });
        return;
      }
      res.json({ ok: true, reserve });
    } catch (err) {
      console.error('Release vendor reserve error:', err);
      res.status(500).json({ error: 'Unable to release vendor reserve.' });
    }
  }
);

paymentsFinanceRouter.get('/vendor/finance/payouts', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const requestedVendorId = req.query.vendorId ? String(req.query.vendorId) : undefined;
    const isStaffFinance =
      isSuperAdminOrOwner(req.auth!.staffProfile) ||
      hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'view');

    const targetVendorId = isStaffFinance && requestedVendorId ? requestedVendorId : vendorScope;
    if (!targetVendorId) {
      res.status(403).json({ error: 'Forbidden: No vendor account mapped to this session.' });
      return;
    }

    const summary = await getVendorPayoutSummary(targetVendorId);
    res.json({ ok: true, vendorId: targetVendorId, summary });
  } catch (err) {
    console.error('Vendor payout summary error:', err);
    res.status(500).json({ error: 'Unable to load vendor Bachs payout summary.' });
  }
});

// ========== SUPER ADMIN NIN THRESHOLD CONFIGURATION ==========

paymentsFinanceRouter.get(
  '/admin/nin-threshold',
  requireSuperAdminOrOwner(),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const state = await loadFullMarketplaceState();
      res.json({
        ok: true,
        ninThresholdConfig: state.ninThresholdConfig || {
          thresholdNaira: DEFAULT_NIN_THRESHOLD_NAIRA,
          enabled: true,
        },
      });
    } catch (err) {
      console.error('Get NIN threshold error:', err);
      res.status(500).json({ error: 'Unable to load NIN threshold configuration.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/nin-threshold',
  requireSuperAdminOrOwner(),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const parsed = z
        .object({
          thresholdNaira: z.number().int().min(10_000, 'Threshold must be at least ₦10,000.'),
          enabled: z.boolean().optional(),
          reason: z.string().min(3).max(400).optional(),
        })
        .safeParse({
          thresholdNaira: Math.round(Number(req.body?.thresholdNaira)),
          enabled: req.body?.enabled !== undefined ? Boolean(req.body.enabled) : true,
          reason: req.body?.reason,
        });

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid NIN threshold.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const nextConfig = {
        thresholdNaira: parsed.data.thresholdNaira,
        enabled: parsed.data.enabled ?? true,
        updatedAt: new Date().toISOString(),
        updatedBy: req.auth!.user.name,
      };

      await setSettingValue('nin_threshold_config', nextConfig, req.auth!.user.uid);
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'platform_owner',
        department: 'technical_platform',
        action: 'nin_threshold_updated',
        targetType: 'platform_settings',
        targetId: 'nin_threshold_config',
        beforeState: (state.ninThresholdConfig || {}) as Record<string, unknown>,
        afterState: nextConfig,
        reason: parsed.data.reason || 'Updated conditional customer NIN purchase threshold',
      });

      res.json({ ok: true, ninThresholdConfig: nextConfig });
    } catch (err) {
      console.error('Update NIN threshold error:', err);
      res.status(500).json({ error: 'Unable to update NIN threshold configuration.' });
    }
  }
);

// ========== AUTHORITATIVE VENDOR OVERVIEW & SETTLEMENT METRICS ==========

paymentsFinanceRouter.get('/vendor/overview-metrics', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(
      req.auth!.user,
      req.auth!.staffProfile,
      state.vendors
    );
    const requestedVendorId = req.query.vendorId ? String(req.query.vendorId) : undefined;
    const isStaffViewer =
      isSuperAdminOrOwner(req.auth!.staffProfile) ||
      hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'view') ||
      hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'view');

    const targetVendorId = isStaffViewer && requestedVendorId ? requestedVendorId : vendorScope;
    if (!targetVendorId) {
      res.status(403).json({ error: 'Forbidden: No vendor account mapped to this session.' });
      return;
    }

    const vendorOrders = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.vendorId, targetVendorId));

    const vendorHolds = await db
      .select()
      .from(paymentHoldsTable)
      .where(eq(paymentHoldsTable.vendorId, targetVendorId));

    const terminalStatuses = new Set(['Completed', 'Cancelled', 'Refunded']);
    const openOrdersCount = vendorOrders.filter(
      (o) => !terminalStatuses.has(o.fulfillmentStatus)
    ).length;

    let fundsHeldInspectionNaira = 0;
    let releasedToVendorNaira = 0;
    let paidOutNaira = 0;

    for (const h of vendorHolds) {
      const amount = Math.max(0, Number(h.netVendorPayout || 0));
      if (h.status === 'Settled') {
        paidOutNaira += amount;
      } else if (h.status === 'Payment Approved for Release') {
        releasedToVendorNaira += amount;
      } else if (h.status !== 'Refunded') {
        fundsHeldInspectionNaira += amount;
      }
    }

    const payoutSummary = await getVendorPayoutSummary(targetVendorId).catch(() => null);
    const pendingVendorPayoutNaira = Math.max(
      0,
      Math.round(
        releasedToVendorNaira -
          Math.max(0, payoutSummary?.activeReserveNaira ?? 0) -
          Math.max(0, payoutSummary?.negativeLiabilityNaira ?? 0)
      )
    );

    res.json({
      ok: true,
      vendorId: targetVendorId,
      openOrdersCount,
      totalOrdersCount: vendorOrders.length,
      completedOrdersCount: vendorOrders.filter((o) => o.fulfillmentStatus === 'Completed').length,
      pendingVendorPayoutNaira,
      fundsHeldInspectionNaira,
      releasedToVendorNaira,
      paidOutNaira,
    });
  } catch (err) {
    console.error('Vendor overview metrics error:', err);
    res.status(500).json({ error: 'Unable to load vendor overview metrics.' });
  }
});

// ========== FINANCE RECONCILIATION SUMMARY ==========

paymentsFinanceRouter.get(
  '/admin/finance/reconciliation-summary',
  requireStaffScope('finance_payments', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const includeDemo = req.query.includeDemo === 'true';
      const state = await loadFullMarketplaceState();
      const ledgerRows = await db.select().from(ledgerEntries);

      const scopedOrders = state.orders.filter((o) => includeDemo || !o.isDemoTransaction);
      const orderById = new Map(state.orders.map((o) => [o.id, o]));
      const isCancelledOrFailedOrder = (o?: Order) =>
        Boolean(
          o &&
            (o.paymentStatus === 'Failed' ||
              o.paymentStatus === 'Pending' ||
              String(o.fulfillmentStatus) === 'Cancelled')
        );

      const scopedHolds = state.paymentHolds.filter((h) => {
        const order = orderById.get(h.orderId);
        return includeDemo || !(order?.isDemoTransaction);
      });
      const scopedParentOrders = (state.parentOrders || []).filter((p) => includeDemo || !p.isDemoTransaction);
      const scopedLedger = ledgerRows.filter((le) => includeDemo || !le.isDemo);

      // Exclude failed or cancelled orders from active fee revenue
      const revenueEligibleParentOrders = scopedParentOrders.filter((po) => {
        if (po.paymentStatus === 'Failed' || po.paymentState === 'failed') return false;
        const children = (po.childOrderIds || []).map((cid) => orderById.get(cid)).filter(Boolean) as Order[];
        if (children.length > 0 && children.every((c) => isCancelledOrFailedOrder(c))) return false;
        return true;
      });
      const revenueEligibleHolds = scopedHolds.filter((h) => {
        const ord = orderById.get(h.orderId);
        return !isCancelledOrFailedOrder(ord);
      });

      const customerServiceFeeRevenueNaira = revenueEligibleParentOrders.reduce(
        (sum, po) => sum + Math.max(0, Number(po.customer_platform_service_fee ?? 0)),
        0
      );
      const vendorServiceFeeRevenueNaira = revenueEligibleHolds.reduce(
        (sum, h) => sum + Math.max(0, Number(h.platformFeeVendor ?? h.vendor_platform_service_fee ?? 0)),
        0
      );

      let gatewayProcessingCustomerShareNaira = 0;
      let gatewayProcessingVendorShareNaira = 0;
      let gatewayProcessingUrplugShareNaira = 0;
      for (const h of revenueEligibleHolds) {
        gatewayProcessingCustomerShareNaira += Math.max(0, Number(h.customerProcessingShareNaira ?? 0));
        gatewayProcessingVendorShareNaira += Math.max(0, Number(h.vendorProcessingShareNaira ?? 0));
        gatewayProcessingUrplugShareNaira += Math.max(0, Number(h.urplugProcessingShareNaira ?? 0));
      }

      let payoutFeesNaira = 0;
      for (const h of revenueEligibleHolds) {
        payoutFeesNaira += Math.max(0, Number(h.payoutFeeNaira ?? 0));
      }

      let vendorPayablesHeldNaira = 0;
      let vendorPayablesClearedNaira = 0;
      let vendorPayablesSettledNaira = 0;
      let refundLiabilitiesNaira = 0;

      for (const h of scopedHolds) {
        if (isCancelledOrFailedOrder(orderById.get(h.orderId))) continue;
        const net = Math.max(0, Number(h.netVendorPayout ?? 0));
        if (h.status === 'Settled') {
          vendorPayablesSettledNaira += net;
        } else if (h.status === 'Payment Approved for Release') {
          vendorPayablesClearedNaira += net;
        } else if (h.status === 'Refunded') {
          refundLiabilitiesNaira += Math.max(0, Number(h.refundedAmount ?? h.grossAmount ?? 0));
        } else {
          vendorPayablesHeldNaira += net;
        }
      }

      for (const ord of scopedOrders) {
        if (ord.paymentStatus === 'Refunded' && !scopedHolds.some((h) => h.orderId === ord.id)) {
          refundLiabilitiesNaira += Math.max(0, Number(ord.totalAmount ?? 0));
        }
      }

      const doubleEntryReconciliation = await getDoubleEntryReconciliationStatus(includeDemo);

      res.json({
        ok: true,
        includeDemo,
        environment: resolveAppEnvironment(),
        bachsConfigured: inspectBachsConfiguration().usableForCurrentEnvironment,
        platformFeeRevenue: {
          customerServiceFeesNaira: customerServiceFeeRevenueNaira,
          vendorServiceFeesNaira: vendorServiceFeeRevenueNaira,
          totalPlatformFeeRevenueNaira: customerServiceFeeRevenueNaira + vendorServiceFeeRevenueNaira,
          customerMinNaira: state.feeConfig?.customerFeeMinNaira ?? MIN_CUSTOMER_FEE_NAIRA,
          customerCapNaira: state.feeConfig?.customerFeeCapNaira ?? MAX_CUSTOMER_FEE_NAIRA,
          vendorMinNaira: state.feeConfig?.vendorFeeMinNaira ?? MIN_VENDOR_FEE_NAIRA,
          vendorCapNaira: state.feeConfig?.vendorFeeCapNaira ?? MAX_VENDOR_FEE_NAIRA,
        },
        gatewayProcessingCosts: {
          customerShareNaira: gatewayProcessingCustomerShareNaira,
          vendorShareNaira: gatewayProcessingVendorShareNaira,
          urplugShareNaira: gatewayProcessingUrplugShareNaira,
          totalGatewayProcessingNaira:
            gatewayProcessingCustomerShareNaira +
            gatewayProcessingVendorShareNaira +
            gatewayProcessingUrplugShareNaira,
        },
        payoutFees: {
          totalPayoutFeesNaira: payoutFeesNaira,
        },
        vendorPayables: {
          heldDuringSettlementWindowNaira: vendorPayablesHeldNaira,
          clearedForNextBatchNaira: vendorPayablesClearedNaira,
          settledTotalNaira: vendorPayablesSettledNaira,
        },
        refundLiabilities: {
          totalRefundedNaira: refundLiabilitiesNaira,
        },
        ledgerEntriesCount: scopedLedger.length,
        doubleEntryReconciliation,
      });
    } catch (err) {
      console.error('Finance reconciliation summary error:', err);
      res.status(500).json({ error: 'Unable to compute finance reconciliation summary.' });
    }
  }
);

// ========== DUAL-PATH REFUND REQUEST WORKFLOW (BACHS API + MANUAL BANK TRANSFER) ==========

async function finalizeRefundRequestCompletion(params: {
  refundRequestId: string;
  actorUid: string;
  providerReference: string;
  evidenceFileId?: string | null;
  evidenceNote?: string | null;
}) {
  const [updatedReq] = await db
    .update(refundRequests)
    .set({
      status: 'completed',
      providerReference: params.providerReference,
      ...(params.evidenceFileId ? { evidenceFileId: params.evidenceFileId } : {}),
      ...(params.evidenceNote ? { evidenceNote: params.evidenceNote } : {}),
      completedByUid: params.actorUid,
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(refundRequests.id, params.refundRequestId), eq(refundRequests.status, 'submitted')))
    .returning();

  if (!updatedReq) return null;

  const state = await loadFullMarketplaceState();
  const order = state.orders.find((o) => o.id === updatedReq.orderId);
  const hold = state.paymentHolds.find((h) => h.orderId === updatedReq.orderId);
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
      refundProductAmount: updatedReq.amountNaira,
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
        refundedAmount: updatedReq.amountNaira,
        feeAdjustmentAmount: refundFeeAdj.customerFeeRefund + refundFeeAdj.vendorFeeCredit,
        ...(wasSettled ? { negativeLiabilityNaira: updatedReq.amountNaira } : {}),
      });
      if (wasSettled) {
        await recordNegativeLiabilityForRefund({
          vendorId: hold.vendorId,
          orderId: order.id,
          amountNaira: updatedReq.amountNaira,
          reason: updatedReq.reason,
          actorUid: params.actorUid,
        });
      }
    }

    await recordSettlementOrRefundLedgerEntry({
      id: `le-refreq-${updatedReq.id}`,
      transactionRef: params.providerReference,
      vendorId: updatedReq.vendorId,
      orderId: order.id,
      parentOrderId: order.parentOrderId,
      entryType: 'debit',
      category: 'refund',
      amountNaira: updatedReq.amountNaira,
      description: `Refund completed (${updatedReq.method}) for ${order.orderNumber}: ${updatedReq.reason}`,
      metadata: {
        refundRequestId: updatedReq.id,
        method: updatedReq.method,
        providerReference: params.providerReference,
        evidenceFileId: updatedReq.evidenceFileId,
      },
      isDemo: Boolean(order.isDemoTransaction || updatedReq.isDemo),
    });

    await reverseOrderCampaignEffects({
      orderId: order.id,
      parentOrderId: order.parentOrderId,
      reason: updatedReq.reason,
    });

    await insertNotificationIdempotent({
      recipientUid: order.buyerId,
      recipientRole: 'buyer',
      title: `Refund completed (${order.orderNumber})`,
      message: `Your refund of ${formatNairaServer(updatedReq.amountNaira)} for ${order.orderNumber} has been completed (Ref: ${params.providerReference}).`,
      type: 'dispute',
      category: 'order',
      orderId: order.id,
      actionLabel: 'View Order',
      dedupKey: `refund-comp-${updatedReq.id}`,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [order.orderOwnerId || order.buyerId],
      vendorIds: order.vendorId ? [order.vendorId] : undefined,
      adminStaff: true,
      isDemo: Boolean(order.isDemoTransaction),
      payload: { orderId: order.id, status: 'Refunded', refundRequestId: updatedReq.id },
    });
  }

  return updatedReq;
}

paymentsFinanceRouter.get(
  '/admin/finance/refund-requests',
  requireStaffScope('finance_payments', 'view'),
  async (req, res) => {
    try {
      const includeDemo = req.query.includeDemo === 'true';
      const rows = includeDemo
        ? await db.select().from(refundRequests).orderBy(desc(refundRequests.createdAt)).limit(200)
        : await db
            .select()
            .from(refundRequests)
            .where(eq(refundRequests.isDemo, false))
            .orderBy(desc(refundRequests.createdAt))
            .limit(200);
      res.json({ ok: true, includeDemo, refundRequests: rows });
    } catch (err) {
      console.error('List refund requests error:', err);
      res.status(500).json({ error: 'Unable to load refund requests.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/refund-requests',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const schema = z.object({
        orderId: z.string().min(1),
        returnCaseId: z.string().optional().nullable(),
        method: z.enum(['bachs_api', 'manual_bank_transfer']).default('manual_bank_transfer'),
        amountNaira: z.number().positive(),
        reason: z.string().min(6).max(500),
        bachsPaymentId: z.string().optional().nullable(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid refund request.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const order = state.orders.find((o) => o.id === parsed.data.orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (order.paymentStatus === 'Refunded') {
        res.status(409).json({ error: 'Order has already been refunded.' });
        return;
      }
      if (Math.round(parsed.data.amountNaira) > Math.round(order.totalAmount)) {
        res.status(400).json({ error: 'Refund amount cannot exceed original order total.' });
        return;
      }

      const id = `refreq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const [created] = await db
        .insert(refundRequests)
        .values({
          id,
          orderId: order.id,
          returnCaseId: parsed.data.returnCaseId ?? null,
          vendorId: order.vendorId || order.listing.sellerId,
          buyerUid: order.buyerId,
          method: parsed.data.method,
          status: 'pending',
          amountNaira: Math.round(parsed.data.amountNaira),
          currency: 'NGN',
          reason: parsed.data.reason,
          bachsPaymentId: parsed.data.bachsPaymentId ?? null,
          requestedByUid: req.auth!.user.uid,
          isDemo: Boolean(order.isDemoTransaction),
          environment: resolveAppEnvironment(),
        })
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'refund_request_created',
        targetType: 'refund_request',
        targetId: created.id,
        afterState: { orderId: order.id, amountNaira: created.amountNaira, method: created.method, status: 'pending' },
        reason: parsed.data.reason,
      });

      res.status(201).json({
        ok: true,
        refundRequest: created,
        message: 'Refund request created in pending state. Order is not marked Refunded until payout confirmation.',
      });
    } catch (err) {
      console.error('Create refund request error:', err);
      res.status(500).json({ error: 'Unable to create refund request.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/refund-requests/:id/approve',
  requireStaffScope('finance_payments', 'approve'),
  async (req, res) => {
    try {
      const existingRows = await db
        .select()
        .from(refundRequests)
        .where(eq(refundRequests.id, req.params.id))
        .limit(1);
      const row = existingRows[0];
      if (!row) {
        res.status(404).json({ error: 'Refund request not found.' });
        return;
      }
      if (row.requestedByUid === req.auth!.user.uid) {
        res.status(403).json({
          error: 'Maker-Checker violation: You cannot approve a refund request that you created.',
        });
        return;
      }
      const [updated] = await db
        .update(refundRequests)
        .set({
          status: 'approved',
          approvedByUid: req.auth!.user.uid,
          updatedAt: new Date(),
        })
        .where(and(eq(refundRequests.id, row.id), eq(refundRequests.status, 'pending')))
        .returning();
      if (!updated) {
        res.status(409).json({ error: `Cannot approve refund request in status "${row.status}".` });
        return;
      }
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'refund_request_approved',
        targetType: 'refund_request',
        targetId: row.id,
        beforeState: { status: row.status },
        afterState: { status: 'approved' },
        reason: String(req.body?.reason || 'Finance Checker approved refund request.'),
      });
      res.json({ ok: true, refundRequest: updated });
    } catch (err) {
      console.error('Approve refund request error:', err);
      res.status(500).json({ error: 'Unable to approve refund request.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/refund-requests/:id/submit',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const existingRows = await db
        .select()
        .from(refundRequests)
        .where(eq(refundRequests.id, req.params.id))
        .limit(1);
      const row = existingRows[0];
      if (!row) {
        res.status(404).json({ error: 'Refund request not found.' });
        return;
      }
      if (row.status !== 'approved' && row.status !== 'failed') {
        res.status(409).json({
          error: `Refund request must be "approved" or "failed" (retry) before submission. Current status: "${row.status}".`,
        });
        return;
      }

      if (row.method === 'bachs_api') {
        if (!row.bachsPaymentId) {
          res.status(422).json({
            error: 'No bachsPaymentId attached to this refund request. Switch to manual_bank_transfer workflow instead.',
          });
          return;
        }
        const apiRes = await createBachsRefund({
          paymentId: row.bachsPaymentId,
          amountNaira: row.amountNaira,
          reason: row.reason,
          reference: `UR-REF-${row.id}`,
          idempotencyKey: `refund-${row.id}-attempt-${row.retryCount + 1}`,
          metadata: { orderId: row.orderId, refundRequestId: row.id },
        });
        if (!apiRes.ok) {
          const [failedRow] = await db
            .update(refundRequests)
            .set({
              status: 'failed',
              failureReason: apiRes.error,
              retryCount: row.retryCount + 1,
              updatedAt: new Date(),
            })
            .where(eq(refundRequests.id, row.id))
            .returning();
          res.status(apiRes.code === 'not_configured' ? 503 : apiRes.statusCode || 502).json({
            ok: false,
            code: apiRes.code,
            error: apiRes.error,
            refundRequest: failedRow,
          });
          return;
        }
        const [submittedRow] = await db
          .update(refundRequests)
          .set({
            status: 'submitted',
            bachsRefundId: apiRes.refund.id,
            submittedByUid: req.auth!.user.uid,
            submittedAt: new Date(),
            failureReason: null,
            retryCount: row.retryCount + 1,
            updatedAt: new Date(),
          })
          .where(eq(refundRequests.id, row.id))
          .returning();
        res.json({
          ok: true,
          refundRequest: submittedRow,
          message: 'Refund submitted to Bachs POST /v1/refunds. Awaiting webhook confirmation before marking Refunded.',
        });
        return;
      }

      // Manual bank transfer submission
      const [submittedRow] = await db
        .update(refundRequests)
        .set({
          status: 'submitted',
          submittedByUid: req.auth!.user.uid,
          submittedAt: new Date(),
          providerReference: req.body?.providerReference ? String(req.body.providerReference).trim() : row.providerReference,
          failureReason: null,
          retryCount: row.retryCount + 1,
          updatedAt: new Date(),
        })
        .where(eq(refundRequests.id, row.id))
        .returning();

      res.json({
        ok: true,
        refundRequest: submittedRow,
        message: 'Manual bank transfer refund marked submitted. Record providerReference and confirm completion once settled.',
      });
    } catch (err) {
      console.error('Submit refund request error:', err);
      res.status(500).json({ error: 'Unable to submit refund request.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/refund-requests/:id/complete',
  requireStaffScope('finance_payments', 'approve'),
  async (req, res) => {
    try {
      const schema = z.object({
        providerReference: z.string().trim().min(4, 'Provide a valid bank/provider transfer reference.'),
        evidenceFileId: z.string().trim().optional().nullable(),
        evidenceNote: z.string().trim().max(1000).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide a valid providerReference.' });
        return;
      }
      const existingRows = await db
        .select()
        .from(refundRequests)
        .where(eq(refundRequests.id, req.params.id))
        .limit(1);
      const row = existingRows[0];
      if (!row) {
        res.status(404).json({ error: 'Refund request not found.' });
        return;
      }
      if (row.requestedByUid === req.auth!.user.uid) {
        res.status(403).json({
          error: 'Maker-Checker violation: You cannot finalize a refund request that you initiated.',
        });
        return;
      }
      if (row.status !== 'submitted') {
        res.status(409).json({
          error: `Refund request must be in "submitted" status before marking completed. Current status: "${row.status}".`,
        });
        return;
      }
      const completed = await finalizeRefundRequestCompletion({
        refundRequestId: row.id,
        actorUid: req.auth!.user.uid,
        providerReference: parsed.data.providerReference,
        evidenceFileId: parsed.data.evidenceFileId ?? null,
        evidenceNote: parsed.data.evidenceNote ?? null,
      });
      if (!completed) {
        res.status(409).json({ error: 'Refund request was already finalized concurrently.' });
        return;
      }
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'refund_request_completed',
        targetType: 'refund_request',
        targetId: row.id,
        afterState: { status: 'completed', providerReference: parsed.data.providerReference },
        reason: parsed.data.evidenceNote || 'Manual refund settlement confirmed by Finance Checker.',
      });
      res.json({ ok: true, refundRequest: completed });
    } catch (err) {
      console.error('Complete refund request error:', err);
      res.status(500).json({ error: 'Unable to complete refund request.' });
    }
  }
);

paymentsFinanceRouter.post(
  '/admin/finance/refund-requests/:id/fail',
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const failureReason = String(req.body?.failureReason || '').trim();
      if (failureReason.length < 4) {
        res.status(400).json({ error: 'Provide a clear failureReason (4+ characters).' });
        return;
      }
      const [updated] = await db
        .update(refundRequests)
        .set({
          status: 'failed',
          failureReason,
          updatedAt: new Date(),
        })
        .where(and(eq(refundRequests.id, req.params.id), eq(refundRequests.status, 'submitted')))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Submitted refund request not found.' });
        return;
      }
      res.json({ ok: true, refundRequest: updated });
    } catch (err) {
      console.error('Fail refund request error:', err);
      res.status(500).json({ error: 'Unable to mark refund request as failed.' });
    }
  }
);
