import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { ledgerAccounts, ledgerEntries } from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { requireAuth, requireStaffScope } from '../../middleware/auth.ts';
import {
  calculateMultiVendorCheckoutQuote,
  isValidNigerianPhone,
  validateGiftOrderDetails,
  validatePlatformFeeConfig,
} from '../../utils/marketplace.ts';
import {
  adminUpdatePlatformFees,
  completeOrderSettlement,
} from '../../utils/transactionEngine.ts';
import {
  assertExternalPaymentAllowed,
  inspectPaystackConfiguration,
  isDemoAccountEmail,
  isDemoModeAllowed,
  resolveAppEnvironment,
} from '../environment.ts';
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
  const acctId =
    params.category === 'refund' ? 'customer-refunds-acct' : `vendor-clearing-${params.vendorId}`;
  await db
    .insert(ledgerAccounts)
    .values({
      id: acctId,
      accountCode:
        params.category === 'refund'
          ? 'UR-CUSTOMER-REFUNDS-NGN'
          : `UR-VND-${params.vendorId.toUpperCase()}`,
      accountType: params.category === 'refund' ? 'customer_refunds' : 'vendor_clearing',
      ownerType: params.category === 'refund' ? 'platform' : 'vendor',
      ownerId: params.category === 'refund' ? 'usedright' : params.vendorId,
      currency: 'NGN',
    })
    .onConflictDoNothing();

  await db
    .insert(ledgerEntries)
    .values({
      id: params.id,
      transactionRef: params.transactionRef,
      accountId: acctId,
      orderId: params.orderId,
      parentOrderId: params.parentOrderId || null,
      entryType: params.entryType,
      category: params.category,
      amountNaira: Math.round(params.amountNaira),
      currency: 'NGN',
      description: params.description,
      metadata: params.metadata || {},
      environment: resolveAppEnvironment(),
      isDemo: params.isDemo,
    })
    .onConflictDoNothing();
}

export async function resolvePaystackBankAccount(params: {
  accountNumber: string;
  bankCode: string;
}): Promise<{
  verified: boolean;
  mode: 'paystack_live' | 'demo_isolated' | 'unavailable';
  accountName?: string;
  reason?: string;
}> {
  const paystack = inspectPaystackConfiguration();
  const secret = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!paystack.usableForCurrentEnvironment || !secret) {
    return {
      verified: false,
      mode: 'unavailable',
      reason: paystack.reason || 'PAYSTACK_SECRET_KEY is not validly configured.',
    };
  }
  try {
    const res = await fetch(
      `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(
        params.accountNumber
      )}&bank_code=${encodeURIComponent(params.bankCode)}`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(8000),
      }
    );
    const body = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: { account_name?: string };
    };
    if (!res.ok || !body.status || !body.data?.account_name) {
      return {
        verified: false,
        mode: 'paystack_live',
        reason: body.message || `Paystack NUBAN lookup failed (HTTP ${res.status}).`,
      };
    }
    return {
      verified: true,
      mode: 'paystack_live',
      accountName: body.data.account_name,
    };
  } catch (err) {
    return {
      verified: false,
      mode: 'unavailable',
      reason: `Unable to reach Paystack bank resolver: ${(err as Error).message}`,
    };
  }
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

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
  const resolved = await resolvePaystackBankAccount(parsed.data);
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

    const payableAmountNaira = campaignEvaluation.finalPayableNaira;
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

    const paystackInfo = inspectPaystackConfiguration();
    const gatewayDecision = assertExternalPaymentAllowed({
      isDemoUser: isRealDemoAccount,
      forceDemoMode: isRealDemoAccount && Boolean(body.forceDemoMode),
      isDemoTransaction: isDemoCaller,
    });

    if (!isDemoCaller && !promoCreditSettled && !gatewayDecision.allowRealGateway) {
      res.status(503).json({
        error: gatewayDecision.reason || 'Payment gateway is not validly configured for this environment.',
      });
      return;
    }

    const reference = `UR-PSK-${Date.now()}-${crypto.randomInt(1000, 9999)}`;
    const expiresAt = new Date(Date.now() + 20 * 60_000);

    // Reserve inventory slots in PostgreSQL (skip on immediately simulated failed demo checkout)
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

    const authoritativeOrderOwnerId = buyerId;
    const sessionPayloadBase = {
      orderOwnerId: authoritativeOrderOwnerId,
      buyerName,
      buyerEmail,
      buyerPhone,
      payerInfo: body.payerInfo,
      thirdPartyPayer,
      isGift,
      giftDetails,
      deliveryMethod,
      deliveryAddress: body.deliveryAddress,
      cartItems: authoritativeCartItems,
      referralDiscount: 0,
      promoCode,
      applyPromoCredits,
      promoCreditSettled,
      campaignEvaluation,
    };

    const paystackSecret = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
    if (!isDemoCaller && !promoCreditSettled && gatewayDecision.allowRealGateway && paystackSecret) {
      const appUrlRaw = String(process.env.APP_URL || '').trim();
      const callbackUrl = /^https?:\/\//i.test(appUrlRaw) ? appUrlRaw : undefined;
      const pskRes = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paystackSecret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: body.payerInfo?.payerEmail || buyerEmail,
          amount: Math.round(payableAmountNaira * 100),
          currency: 'NGN',
          reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: {
            idempotencyKey,
            buyerId,
            vendorCount: quote.vendorCount,
            isGift,
            promoCode,
            promoCreditsAppliedNaira: campaignEvaluation.promoCreditsAppliedNaira,
          },
        }),
      });
      const pskData = (await pskRes.json()) as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string };
      };
      if (!pskRes.ok || !pskData.status) {
        await releaseInventoryReservationsForSession(reference).catch(() => {});
        res.status(502).json({
          error: pskData.message || 'Paystack initialization failed.',
        });
        return;
      }

      await savePaymentSession({
        reference,
        idempotencyKey,
        buyerUid: buyerId,
        amount: payableAmountNaira,
        status: 'initialized',
        isDemoTransaction: false,
        expiresAt,
        payload: sessionPayloadBase,
      });

      res.json({
        mode: paystackInfo.keyMode === 'test' ? 'paystack_test' : 'paystack_live',
        reference,
        authorizationUrl: pskData.data?.authorization_url,
        amount: payableAmountNaira,
        currency: 'NGN',
        status: 'initialized',
        quote,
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
        quote,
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
      quote,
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
      res.status(404).json({ error: 'Payment session not found or declined before creation.' });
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

    const paystackInfo = inspectPaystackConfiguration();
    const paystackSecret = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
    const settledViaPromoCreditsOnly = sessionRow.amount === 0 && Boolean(p?.promoCreditSettled);
    if (!sessionRow.isDemoTransaction && !settledViaPromoCreditsOnly) {
      if (!paystackInfo.usableForCurrentEnvironment || !paystackSecret) {
        res.status(503).json({
          verified: false,
          error: paystackInfo.reason || 'Paystack verification unavailable.',
        });
        return;
      }
      const verifyRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${paystackSecret}` },
        }
      );
      const pskData = (await verifyRes.json()) as {
        status?: boolean;
        data?: { status?: string; amount?: number; currency?: string; reference?: string };
      };
      const paidKobo = Math.round(sessionRow.amount * 100);
      if (
        !verifyRes.ok ||
        !pskData.status ||
        pskData.data?.status !== 'success' ||
        pskData.data?.currency !== 'NGN' ||
        pskData.data?.amount !== paidKobo ||
        (pskData.data?.reference && pskData.data.reference !== reference)
      ) {
        res.status(402).json({
          verified: false,
          error: 'Paystack verification mismatch or incomplete payment.',
        });
        return;
      }
    }

    const result = await executeAtomicCheckoutTx({
      buyerId: sessionRow.buyerUid,
      orderOwnerId: p.orderOwnerId || sessionRow.buyerUid,
      buyerName: p.buyerName,
      buyerEmail: p.buyerEmail,
      buyerPhone: p.buyerPhone,
      payerInfo: p.payerInfo ? { ...p.payerInfo, paymentProviderRef: reference } : undefined,
      thirdPartyPayer: p.thirdPartyPayer,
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
      isDemoTransaction: sessionRow.isDemoTransaction,
      deliveryAddress: p.deliveryAddress,
    });

    await savePaymentSession({
      reference,
      idempotencyKey: sessionRow.idempotencyKey,
      buyerUid: sessionRow.buyerUid,
      amount: sessionRow.amount,
      status: 'verified',
      isDemoTransaction: sessionRow.isDemoTransaction,
      expiresAt: sessionRow.expiresAt,
      verifiedAt: new Date(),
      payload: {
        ...p,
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

// Raw-body HMAC Paystack Webhook handler (mounted with express.raw in server.ts)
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
    const paystackInfo = inspectPaystackConfiguration();
    const paystackSecret = String(process.env.PAYSTACK_SECRET_KEY || '').trim();

    if (!paystackInfo.usableForCurrentEnvironment || !paystackSecret) {
      res.status(503).json({
        error: 'Paystack webhook verification unavailable: valid PAYSTACK_SECRET_KEY is not configured for this environment.',
      });
      return;
    }

    const signature = req.header('x-paystack-signature') || '';
    const expected = crypto
      .createHmac('sha512', paystackSecret)
      .update(rawBuffer)
      .digest('hex');
    signatureValid = timingSafeHexEqual(signature, expected);
    if (!signatureValid) {
      const hashId = crypto.createHash('sha256').update(rawBuffer).digest('hex').slice(0, 24);
      await recordPaymentWebhookEvent({
        eventType: 'invalid_signature',
        providerEventId: `sigfail-${hashId}`,
        signatureValid: false,
        processingStatus: 'failed',
        payload: { rawLength: rawBuffer.length },
        errorMessage: 'Invalid Paystack webhook signature.',
      }).catch(() => {});
      res.status(401).json({ error: 'Invalid Paystack webhook signature.' });
      return;
    }

    parsedEvent = JSON.parse(rawBuffer.toString('utf8'));
    eventType = String(parsedEvent?.event || 'unknown');
    reference = parsedEvent?.data?.reference ? String(parsedEvent.data.reference) : undefined;
    providerEventId = String(
      parsedEvent?.data?.id ||
        `${eventType}:${reference || crypto.createHash('sha256').update(rawBuffer).digest('hex').slice(0, 16)}`
    );

    const logInsert = await recordPaymentWebhookEvent({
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

    if (!reference) {
      await recordPaymentWebhookEvent({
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

    if (eventType === 'charge.success') {
      const expectedKobo = Math.round(sessionRow.amount * 100);
      const webhookAmount = Number(parsedEvent?.data?.amount);
      const webhookCurrency = String(parsedEvent?.data?.currency || '');
      if (webhookCurrency !== 'NGN' || webhookAmount !== expectedKobo) {
        await recordPaymentWebhookEvent({
          eventType,
          providerEventId,
          reference,
          signatureValid,
          processingStatus: 'failed',
          payload: parsedEvent,
          errorMessage: 'Webhook amount or currency mismatch.',
        });
        res.status(400).json({ error: 'Webhook amount or currency mismatch.' });
        return;
      }
      const p = sessionRow.payload as any;
      const result = await executeAtomicCheckoutTx({
        buyerId: sessionRow.buyerUid,
        orderOwnerId: p.orderOwnerId || sessionRow.buyerUid,
        buyerName: p.buyerName,
        buyerEmail: p.buyerEmail,
        buyerPhone: p.buyerPhone,
        payerInfo: p.payerInfo ? { ...p.payerInfo, paymentProviderRef: reference } : undefined,
        thirdPartyPayer: p.thirdPartyPayer,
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
        isDemoTransaction: sessionRow.isDemoTransaction,
        deliveryAddress: p.deliveryAddress,
      });

      await savePaymentSession({
        reference,
        idempotencyKey: sessionRow.idempotencyKey,
        buyerUid: sessionRow.buyerUid,
        amount: sessionRow.amount,
        status: 'verified',
        isDemoTransaction: sessionRow.isDemoTransaction,
        expiresAt: sessionRow.expiresAt,
        verifiedAt: new Date(),
        payload: {
          ...p,
          parentOrder: result.parentOrder,
          childOrders: result.childOrders,
          campaignEvaluation: result.campaignEvaluation || p.campaignEvaluation,
        },
      });
    }

    await recordPaymentWebhookEvent({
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
  requireStaffScope('finance_payments', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const customerFeeRate = Number(body.customerFeeRate);
      const vendorFeeRate = Number(body.vendorFeeRate);
      const validation = validatePlatformFeeConfig({
        customerFeeRate,
        vendorFeeRate,
        vendorSpecificRates: body.vendorSpecificRates,
      });

      if (!validation.valid) {
        res.status(400).json({ error: validation.errors.join(' '), errors: validation.errors });
        return;
      }

      const thresholds = await getMakerCheckerThresholds();
      const mc = requiresMakerChecker({
        actionType: 'fee_config_change',
        thresholds,
      });

      if (mc.required) {
        const approval = await createMakerCheckerApproval({
          actionType: 'fee_config_change',
          department: 'finance_payments',
          targetType: 'platform_fee_config',
          targetId: 'fee_config',
          makerUid: req.auth!.user.uid,
          makerName: req.auth!.user.name,
          makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
          beforeState: {
            customerFeeRate: state.feeConfig?.customerFeeRate,
            vendorFeeRate: state.feeConfig?.vendorFeeRate,
            promotionalLabel: state.feeConfig?.promotionalLabel,
          },
          afterState: {
            customerFeeRate,
            vendorFeeRate,
            vendorSpecificRates: body.vendorSpecificRates || state.feeConfig?.vendorSpecificRates || {},
            promotionalLabel: body.promotionalLabel,
            effectiveDate: body.effectiveDate,
            expiryDate: body.expiryDate,
            eligibilityRules: body.eligibilityRules,
          },
          reason: String(body.reason || 'Proposed platform service fee update'),
          supportingData: { triggerRule: mc.triggerRule },
        });

        res.status(202).json({
          ok: true,
          queuedForApproval: true,
          approval,
          message: 'Fee update submitted to Maker-Checker queue for second-approver review.',
        });
        return;
      }

      if (
        !isSuperAdminOrOwner(req.auth!.staffProfile) &&
        !hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'approve')
      ) {
        res.status(403).json({
          error: 'Forbidden: Finance Checker approval permission is required to execute fee changes.',
        });
        return;
      }

      const updateRes = adminUpdatePlatformFees(state, {
        customerFeeRate,
        vendorFeeRate,
        vendorSpecificRates: body.vendorSpecificRates,
        promotionalLabel: body.promotionalLabel,
        effectiveDate: body.effectiveDate,
        expiryDate: body.expiryDate,
        eligibilityRules: body.eligibilityRules,
        reason: String(body.reason || 'Admin configuration update'),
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
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'fee_config_changed',
        targetType: 'platform_fee_config',
        targetId: 'fee_config',
        beforeState: state.feeConfig as unknown as Record<string, unknown>,
        afterState: updateRes.state.feeConfig as unknown as Record<string, unknown>,
        reason: String(body.reason || 'Direct fee configuration update'),
      });

      res.json({
        ok: true,
        feeConfig: updateRes.state.feeConfig,
        feeAuditLog: updateRes.state.feeAuditLog,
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
            settledVia: 'Platform / Paystack Settlement Ledger',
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

      if (
        !isSuperAdminOrOwner(req.auth!.staffProfile) &&
        !hasStaffPermission(req.auth!.staffProfile, 'finance_payments', 'approve')
      ) {
        res.status(403).json({
          error: 'Forbidden: Finance Checker approval permission is required to execute refunds.',
        });
        return;
      }

      const updatedOrder: Order = {
        ...order,
        paymentStatus: 'Refunded',
        fulfillmentStatus: 'Refunded',
      };
      await upsertOrderRecord(updatedOrder);
      const hold = state.paymentHolds.find((h) => h.orderId === order.id);
      if (hold) {
        await upsertPaymentHoldRecord({
          ...hold,
          status: 'Refunded',
          refundedAmount: parsed.data.amountNaira,
        });
      }

      await recordSettlementOrRefundLedgerEntry({
        id: `le-refund-${order.id}-${Date.now()}`,
        transactionRef: `REFUND-${order.orderNumber}`,
        vendorId: order.vendorId || order.listing.sellerId,
        orderId: order.id,
        parentOrderId: order.parentOrderId,
        entryType: 'debit',
        category: 'refund',
        amountNaira: parsed.data.amountNaira,
        description: `Refund issued for ${order.orderNumber}: ${parsed.data.reason}`,
        isDemo: Boolean(order.isDemoTransaction),
        metadata: { actorUid: req.auth!.user.uid },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'finance_payments',
        action: 'refund_issued',
        targetType: 'order',
        targetId: order.id,
        beforeState: { paymentStatus: order.paymentStatus },
        afterState: { paymentStatus: 'Refunded', refundedAmount: parsed.data.amountNaira },
        reason: parsed.data.reason,
      });

      await reverseOrderCampaignEffects({
        orderId: order.id,
        parentOrderId: order.parentOrderId,
        reason: parsed.data.reason,
      });

      await insertNotificationIdempotent({
        recipientUid: order.buyerId,
        recipientRole: 'buyer',
        title: `Refund processed (${order.orderNumber})`,
        message: `A refund of ${formatNairaServer(parsed.data.amountNaira)} for ${order.orderNumber} has been issued (${parsed.data.reason}).`,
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
        payload: { orderId: order.id, orderNumber: order.orderNumber, status: 'Refunded' },
      });

      res.json({ ok: true, order: sanitizeOrderForViewer(updatedOrder, req.auth) });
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
          accountNumberMasked: vendor.payoutBankAccount?.accountNumber
            ? `******${vendor.payoutBankAccount.accountNumber.slice(-4)}`
            : 'Unset',
        },
        afterState: {
          bankName: parsed.data.bankName,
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
