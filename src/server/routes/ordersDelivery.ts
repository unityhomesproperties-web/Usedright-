import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ensureDatabaseSeeded, hashDeliveryPinHmac } from '../../db/seed.ts';
import {
  optionalAuth,
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import {
  buildRecipientSafeOrderView,
  calculateMultiVendorCheckoutQuote,
  isValidNigerianPhone,
  sha256Hex,
} from '../../utils/marketplace.ts';
import {
  adminOverrideDeliveryConfirmation,
  confirmPhysicalDeliveryOrReceipt,
  markDeliveryAttemptFailed,
  reportDeliveryProblemOrReschedule,
  resendDeliveryVerificationCode,
  setOrderAlternativeRecipient,
  submitRecipientProblemReport,
  vendorArrangeDispatch,
  verifyDeliveryCodeAndStartInspection,
} from '../../utils/transactionEngine.ts';
import {
  hasStaffPermission,
  isSuperAdminOrOwner,
} from '../governance.ts';
import { FLAGSHIP_SETUP_ACCESSORIES } from '../../data/flagshipIphone15Data.ts';
import { POPULAR_ACCESSORIES } from '../../data/mockData.ts';
import {
  IPHONE_12_VARIATIONS,
  IPHONE_13_PRO_VARIATIONS,
  MACBOOK_PRO_M2_VARIATIONS,
} from '../../data/variationsData.ts';
import {
  buildConfiguredVariation,
  buildGenericGradeOptions,
} from '../../utils/productConfig.ts';
import { evaluateCampaignsForCheckout } from '../campaignEngine.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import { isDemoAccountEmail, isDemoModeAllowed } from '../environment.ts';
import { validateReadyStockStatusTransition } from '../../utils/fulfilmentEngine.ts';
import {
  applyVendorManagedDeliveryToQuote,
  loadVendorDeliveryProfilesMap,
} from '../deliveryPricingService.ts';
import {
  appendImmutableAuditLog,
  executeAtomicCheckoutTx,
  HttpDomainError,
  loadFullMarketplaceState,
  loadStarterPacksWithItems,
  resolveVendorOwnerUidFromState,
  sanitizeOrderForViewer,
  setSettingValue,
  upsertConversationAndMessage,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
} from '../repository.ts';
import {
  insertNotificationIdempotent,
  syncAppNotificationsToPg,
} from '../wishlistNotifications.ts';
import type {
  AccessoryItem,
  CartItem,
  DeliveryProblemType,
  DeviceListing,
  Order,
  ProductVariation,
  RecipientComplaintCategory,
  StarterPackDto,
} from '../../types/marketplace.ts';

import { checkPgRateLimit, extractClientIp } from '../rateLimit.ts';

export const ordersDeliveryRouter = Router();

async function checkRateLimit(key: string, maxRequests = 45, windowMs = 60_000): Promise<boolean> {
  return (await checkPgRateLimit(key, maxRequests, windowMs)).allowed;
}

function timingSafeHexMatch(aHex?: string, bHex?: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'utf8'), Buffer.from(bHex, 'utf8'));
  } catch {
    return false;
  }
}

function generateCryptoOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export const QuoteItemSchema = z.object({
  id: z.string().optional(),
  listingId: z.string().min(1).optional(),
  starterPackId: z.string().min(1).optional(),
  variationId: z.string().min(1).optional(),
  selectedUnitId: z.string().min(1).optional().nullable(),
  listing: z.any().optional(),
  selectedVariation: z.any().optional(),
  quantity: z.number().int().min(1).max(20).default(1),
  selectedAccessories: z.array(z.any()).optional(),
  includedFreeGift: z.any().optional(),
});

const CheckoutQuoteSchema = z.object({
  cartItems: z.array(QuoteItemSchema).min(1),
  deliveryMethod: z.enum(['usedright_delivery', 'physical_pickup']).default('usedright_delivery'),
  destinationState: z.string().max(80).optional().nullable(),
  destinationCity: z.string().max(100).optional().nullable(),
  referralDiscount: z.number().optional().default(0),
  promoCode: z.string().max(32).optional().nullable(),
  applyPromoCredits: z.boolean().optional().default(false),
});

function buildAuthoritativeAccessoryCatalog(
  listing: DeviceListing,
  allListings: DeviceListing[]
): Map<string, AccessoryItem> {
  const map = new Map<string, AccessoryItem>();
  const register = (acc?: AccessoryItem) => {
    if (!acc || !acc.id) return;
    if (!Number.isFinite(acc.price) || acc.price < 0) return;
    if (!map.has(acc.id)) {
      map.set(acc.id, { ...acc, price: Math.round(acc.price) });
    }
  };
  (listing.availableAccessories || []).forEach(register);
  register(FLAGSHIP_SETUP_ACCESSORIES.charger);
  register(FLAGSHIP_SETUP_ACCESSORIES.screenProtectorGift);
  POPULAR_ACCESSORIES.forEach(register);
  for (const item of allListings) {
    if (
      item.status === 'Active' &&
      (item.category === 'accessories' || item.category === 'computer_accessories')
    ) {
      register({
        id: item.id,
        name: item.title,
        price: item.price,
        description: item.cosmeticDescription || item.title,
        image: item.images?.[0] || '',
        category: 'adapter',
        vendorId: item.sellerId,
        vendorName: item.sellerName,
        stockQuantity: item.stockQuantity,
        inStock: (item.stockQuantity ?? 1) > 0,
      });
    }
  }
  return map;
}

function resolveAuthoritativeVariationForListing(
  found: DeviceListing,
  requestedVarId: string
): ProductVariation | undefined {
  const direct = (found.variations || []).find((v) => v.id === requestedVarId);
  if (direct) return direct;

  const genericList =
    found.variations && found.variations.length > 0
      ? found.variations
      : found.id === 'dev-phone-10'
      ? IPHONE_12_VARIATIONS
      : found.id === 'dev-phone-2'
      ? IPHONE_13_PRO_VARIATIONS
      : found.id === 'dev-laptop-1'
      ? MACBOOK_PRO_M2_VARIATIONS
      : [];

  const catalogDirect = genericList.find((v) => v.id === requestedVarId);
  if (catalogDirect) return catalogDirect;

  if (!requestedVarId.startsWith('cfg-')) {
    return undefined;
  }

  if (genericList.length === 0) {
    // Single-configuration listing: only permit cfg- matching the listing's own color and grade
    const expectedId = `cfg-${found.id}-${found.color
      .toLowerCase()
      .replace(/\s+/g, '-')}-${String(found.cosmeticGrade).toLowerCase().replace(/\s+/g, '')}`;
    if (expectedId !== requestedVarId) {
      return undefined;
    }
  }

  const candidateColors = Array.from(
    new Set<string>([found.color, ...genericList.map((v) => v.color)].filter(Boolean))
  );

  for (const colorName of candidateColors) {
    const grades = buildGenericGradeOptions(found, colorName, genericList);
    for (const g of grades) {
      const expectedId = `cfg-${found.id}-${colorName
        .toLowerCase()
        .replace(/\s+/g, '-')}-${g.grade.toLowerCase().replace(/\s+/g, '')}`;
      if (expectedId === requestedVarId) {
        const matchedGeneric = genericList.find(
          (u) => u.color.toLowerCase() === colorName.toLowerCase() && u.grade === g.grade
        );
        return buildConfiguredVariation({
          id: expectedId,
          color: matchedGeneric?.color || colorName,
          storage: matchedGeneric?.storage || found.storage || found.storageCapacity,
          ram: found.ram,
          grade: g.grade,
          price: g.price,
          originalPrice: matchedGeneric?.originalPrice || found.originalPrice,
          stockQuantity: g.stock,
          batteryHealth: g.batteryHealth,
          images: matchedGeneric?.images?.length ? matchedGeneric.images : found.images,
          disclosedFaults: g.disclosedIssues.map((i) => i.label),
          conditionSummary: g.cosmeticNotes,
          simStatus: matchedGeneric?.simStatus || found.simStatus,
        });
      }
    }
  }

  return undefined;
}

export function hydrateCartItemsFromCatalog(
  rawItems: z.infer<typeof QuoteItemSchema>[],
  listings: DeviceListing[]
): CartItem[] {
  const byId = new Map(listings.map((l) => [l.id, l]));
  const hydrated: CartItem[] = [];
  for (const item of rawItems) {
    const lid = String(item.listingId || item.listing?.id || '').trim();
    if (!lid) {
      throw new HttpDomainError(400, 'Each cart item must reference a valid listingId.');
    }
    if (
      item.listing?.price !== undefined &&
      (!Number.isFinite(Number(item.listing.price)) || Number(item.listing.price) < 0)
    ) {
      throw new HttpDomainError(400, 'Listing price cannot be negative.');
    }
    const found = byId.get(lid);
    if (!found) {
      throw new HttpDomainError(404, `Listing "${lid}" was not found in the marketplace catalogue.`);
    }

    let authoritativeVariation: ProductVariation | undefined;
    const hasVariationField = item.variationId !== undefined || item.selectedVariation !== undefined;
    if (hasVariationField && item.selectedVariation !== null) {
      if (
        item.selectedVariation?.price !== undefined &&
        (!Number.isFinite(Number(item.selectedVariation.price)) ||
          Number(item.selectedVariation.price) < 0)
      ) {
        throw new HttpDomainError(400, 'Variation price cannot be negative.');
      }
      const requestedVarId = String(
        item.variationId || item.selectedVariation?.id || ''
      ).trim();
      if (!requestedVarId) {
        throw new HttpDomainError(400, 'Selected variation must specify a valid variation id.');
      }
      authoritativeVariation = resolveAuthoritativeVariationForListing(found, requestedVarId);
      if (!authoritativeVariation) {
        throw new HttpDomainError(
          400,
          `Invalid or unknown variation "${requestedVarId}" for listing "${found.title}".`
        );
      }
      if (authoritativeVariation.disabled) {
        throw new HttpDomainError(
          409,
          `Configuration "${authoritativeVariation.color}${authoritativeVariation.storage ? ` · ${authoritativeVariation.storage}` : ''}" has been disabled by the vendor.`
        );
      }
    }

    let authoritativeAccessories: AccessoryItem[] | undefined;
    if (item.selectedAccessories !== undefined) {
      if (!Array.isArray(item.selectedAccessories)) {
        throw new HttpDomainError(400, 'selectedAccessories must be an array.');
      }
      const accCatalog = buildAuthoritativeAccessoryCatalog(found, listings);
      authoritativeAccessories = [];
      for (const rawAcc of item.selectedAccessories) {
        if (!rawAcc || typeof rawAcc !== 'object') {
          throw new HttpDomainError(400, 'Each selected accessory must be an object with a valid id.');
        }
        if (
          rawAcc.price !== undefined &&
          (!Number.isFinite(Number(rawAcc.price)) || Number(rawAcc.price) < 0)
        ) {
          throw new HttpDomainError(400, 'Negative or invalid accessory prices are rejected.');
        }
        const accId = String(rawAcc.id || '').trim();
        if (!accId) {
          throw new HttpDomainError(400, 'Each selected accessory must reference a valid accessory id.');
        }
        const matchedAcc = accCatalog.get(accId);
        if (!matchedAcc) {
          throw new HttpDomainError(400, `Unknown accessory ID "${accId}" is not in the catalog.`);
        }
        if (
          matchedAcc.inStock === false ||
          (matchedAcc.stockQuantity !== undefined && matchedAcc.stockQuantity < item.quantity)
        ) {
          throw new HttpDomainError(
            409,
            `Accessory "${matchedAcc.name}" is out of stock or has insufficient quantity.`
          );
        }
        if (matchedAcc.vendorId && matchedAcc.vendorId !== found.sellerId) {
          throw new HttpDomainError(
            400,
            `Accessory "${matchedAcc.name}" belongs to another vendor and must be added as a separate cart item.`
          );
        }
        authoritativeAccessories.push({ ...matchedAcc });
      }
    }

    const hydratedListing: DeviceListing =
      authoritativeVariation &&
      !(found.variations || []).some((v) => v.id === authoritativeVariation!.id)
        ? {
            ...found,
            variations: [...(found.variations || []), authoritativeVariation],
          }
        : found;

    hydrated.push({
      id: item.id,
      listing:
        item.listing?.price !== undefined && Number(item.listing.price) > 0
          ? { ...hydratedListing, price: Number(item.listing.price) }
          : hydratedListing,
      selectedVariation: authoritativeVariation,
      selectedUnitId: item.selectedUnitId ? String(item.selectedUnitId) : undefined,
      quantity: item.quantity,
      selectedAccessories: authoritativeAccessories,
      includedFreeGift: item.includedFreeGift ? found.freeGift : undefined,
      starterPackId: item.starterPackId,
    });
  }
  return hydrated;
}

export async function hydrateStarterPacksIntoCart(
  rawItems: z.infer<typeof QuoteItemSchema>[],
  listings: DeviceListing[]
): Promise<{ cartItems: CartItem[]; starterPacks: StarterPackDto[] }> {
  const hasPack = rawItems.some((i) => Boolean(i.starterPackId));
  if (!hasPack) {
    return {
      cartItems: hydrateCartItemsFromCatalog(rawItems, listings),
      starterPacks: [],
    };
  }
  const allPacks = await loadStarterPacksWithItems({ activeOnly: false });
  const packById = new Map(allPacks.map((p) => [p.id, p]));
  const normalizedRaw = rawItems.map((item) => {
    if (!item.starterPackId) return item;
    const pack = packById.get(item.starterPackId);
    if (!pack) {
      throw new HttpDomainError(404, `Starter Pack "${item.starterPackId}" was not found.`);
    }
    if (pack.status !== 'active' || pack.flagReason) {
      throw new HttpDomainError(409, `Starter Pack "${pack.title}" is paused or unavailable.`);
    }
    return {
      ...item,
      listingId: pack.mainListingId,
    };
  });
  const baseCart = hydrateCartItemsFromCatalog(normalizedRaw, listings);
  const enrichedCart = baseCart.map((ci) => {
    if (!ci.starterPackId) return ci;
    const pack = packById.get(ci.starterPackId)!;
    return {
      ...ci,
      listing: {
        ...ci.listing,
        price: pack.packagePriceNaira ?? pack.bundlePrice ?? ci.listing.price,
        title: pack.title,
        stockQuantity: pack.availableStock ?? pack.stockQuantity ?? 1,
        totalStock: pack.availableStock ?? pack.stockQuantity ?? 1,
      },
      starterPackTitle: pack.title,
      starterPackItems: pack.items.map((pi) => ({
        listingId: pi.listingId,
        title: pi.titleSnapshot || pi.title || 'Component',
        quantity: pi.quantity ?? pi.quantityRequired ?? 1,
        quantityRequired: pi.quantityRequired ?? pi.quantity ?? 1,
        unitPrice: pi.unitPriceSnapshot ?? pi.unitPrice ?? 0,
        role: (pi.componentRole || pi.itemRole || 'accessory') as 'main_device' | 'accessory',
      })),
    };
  });
  return { cartItems: enrichedCart, starterPacks: allPacks };
}

export function mergeResolvedCfgVariationsForQuote(
  listings: DeviceListing[],
  cartItems: CartItem[]
): DeviceListing[] {
  const extraByListing = new Map<string, ProductVariation[]>();
  for (const ci of cartItems) {
    if (ci.selectedVariation) {
      const arr = extraByListing.get(ci.listing.id) || [];
      arr.push(ci.selectedVariation);
      extraByListing.set(ci.listing.id, arr);
    }
  }
  if (extraByListing.size === 0) return listings;
  return listings.map((l) => {
    const extras = extraByListing.get(l.id);
    if (!extras) return l;
    const existingIds = new Set((l.variations || []).map((v) => v.id));
    const additions = extras.filter((e) => !existingIds.has(e.id));
    if (additions.length === 0) return l;
    return { ...l, variations: [...(l.variations || []), ...additions] };
  });
}

function isOrderOwner(order: Order, userUid: string, userEmail: string, isDemoUser?: boolean): boolean {
  if (order.buyerId === userUid || order.orderOwnerId === userUid) return true;
  if (
    isDemoModeAllowed() &&
    (Boolean(isDemoUser) || isDemoAccountEmail(userEmail)) &&
    userEmail === 'customer@usedright.demo' &&
    order.buyerId === 'buyer-user-1'
  ) {
    return true;
  }
  return false;
}

ordersDeliveryRouter.post('/checkout/quote', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = CheckoutQuoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid checkout quote request. Provide cartItems with valid listingId and integer quantity.',
      });
      return;
    }
    if (
      !Number.isFinite(parsed.data.referralDiscount) ||
      parsed.data.referralDiscount !== 0
    ) {
      res.status(400).json({
        error: 'Client-supplied referral discounts are not accepted. Discounts must be verified server-side.',
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const { cartItems: hydratedCart, starterPacks } = await hydrateStarterPacksIntoCart(
      parsed.data.cartItems,
      state.listings
    );
    const quoteListings = mergeResolvedCfgVariationsForQuote(state.listings, hydratedCart);

    const quote = calculateMultiVendorCheckoutQuote({
      cartItems: hydratedCart,
      deliveryMethod: parsed.data.deliveryMethod,
      listings: quoteListings,
      vendors: state.vendors,
      starterPacks,
      feeConfig: state.feeConfig,
      deliveryConfig: state.deliveryConfig,
      referralDiscount: 0,
    });

    const campaignEvaluation = await evaluateCampaignsForCheckout({
      cartItems: hydratedCart.map((ci) => ({
        ...ci,
        listing: quoteListings.find((l) => l.id === ci.listing.id) || ci.listing,
      })),
      deliveryMethod: parsed.data.deliveryMethod,
      buyerUid: req.auth?.user.uid || null,
      promoCode: parsed.data.promoCode || null,
      applyPromoCredits: Boolean(req.auth?.user.uid && parsed.data.applyPromoCredits),
      listings: quoteListings,
      vendors: state.vendors,
      starterPacks,
      feeConfig: state.feeConfig,
      deliveryConfig: state.deliveryConfig,
    });

    const rawEffectiveQuote = campaignEvaluation.recalculatedQuote || quote;
    const vendorIdsInCart = Array.from(
      new Set((rawEffectiveQuote.vendorGroups || []).map((g: any) => String(g.vendorId)))
    );
    const profilesMap =
      parsed.data.deliveryMethod === 'usedright_delivery' && parsed.data.destinationState
        ? await loadVendorDeliveryProfilesMap(vendorIdsInCart as string[])
        : {};
    const appliedDelivery = applyVendorManagedDeliveryToQuote({
      quote: rawEffectiveQuote,
      destinationState: parsed.data.destinationState || null,
      destinationCity: parsed.data.destinationCity || null,
      deliveryMethod: parsed.data.deliveryMethod,
      profilesMap,
    });
    const effectiveQuote = appliedDelivery.quote;
    res.json({
      quote: effectiveQuote,
      deliveryPricingMode: appliedDelivery.deliveryPricingMode,
      destinationState: appliedDelivery.destinationState,
      unavailableDestinations: appliedDelivery.unavailableDestinations,
      unconfiguredPreorderVendors: appliedDelivery.unconfiguredPreorderVendors,
      campaignEvaluation,
      currency: 'NGN',
      authoritative: true,
    });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Checkout quote error:', err);
    res.status(400).json({ error: 'Unable to calculate checkout quote.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/dispatch', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const orderId = req.params.id;
    const existing = state.orders.find((o) => o.id === orderId);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isOpsStaff = hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'manage');
    if (!isOpsStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor or Operations staff may arrange dispatch.' });
      return;
    }

    const body = req.body || {};
    const code = generateCryptoOtp();

    const resDispatch = vendorArrangeDispatch(state, {
      orderId,
      dispatcherOrCourierName: String(body.dispatcherOrCourierName || ''),
      dispatcherPhone: body.dispatcherPhone,
      dispatchReference: String(body.dispatchReference || ''),
      dispatchDate: body.dispatchDate,
      expectedDeliveryWindow: String(body.expectedDeliveryWindow || '1–3 business days'),
      deliveryNotes: body.deliveryNotes,
    });

    if (resDispatch.error) {
      res.status(400).json({ error: resDispatch.error });
      return;
    }

    const hashed = hashDeliveryPinHmac(orderId, code);
    const updatedOrder = resDispatch.state.orders.find((o) => o.id === orderId)!;
    const securedOrder: Order = {
      ...updatedOrder,
      deliveryVerificationCode: code,
      deliveryVerificationCodeHash: hashed,
    };

    await upsertOrderRecord(securedOrder);
    const hold = resDispatch.state.paymentHolds.find((h) => h.orderId === orderId);
    if (hold) await upsertPaymentHoldRecord(hold);
    await setSettingValue('notifications', { items: resDispatch.state.notifications }, req.auth!.user.uid);
    const dispatchDelta = Math.max(
      0,
      resDispatch.state.notifications.length - state.notifications.length
    );
    if (dispatchDelta > 0) {
      const vendorOwnerUid = resolveVendorOwnerUidFromState(existing.vendorId, state.vendors as any);
      const freshNotifs = resDispatch.state.notifications.slice(0, dispatchDelta).map((n) => ({
        ...n,
        recipientUid:
          n.recipientRole === 'vendor'
            ? vendorOwnerUid
            : existing.buyerId,
      }));
      await syncAppNotificationsToPg(freshNotifs);
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'orders_operations',
      action: 'dispatch_confirmed',
      targetType: 'order',
      targetId: orderId,
      beforeState: { fulfillmentStatus: existing.fulfillmentStatus },
      afterState: {
        fulfillmentStatus: securedOrder.fulfillmentStatus,
        courier: securedOrder.dispatchDetails?.dispatcherOrCourierName,
      },
      reason: 'Courier dispatch details recorded and confidential 6-digit PIN generated.',
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId, status: securedOrder.fulfillmentStatus },
    });

    res.json({
      ok: true,
      order: sanitizeOrderForViewer(securedOrder, req.auth),
      message: 'Dispatch recorded and confidential 6-digit Delivery Verification PIN generated.',
    });
  } catch (err) {
    console.error('Order dispatch error:', err);
    res.status(500).json({ error: 'Unable to record order dispatch.' });
  }
});

ordersDeliveryRouter.get('/orders/:id/delivery-code', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!isOrderOwner(order, req.auth!.user.uid, req.auth!.user.email)) {
      res.status(403).json({
        error: 'Forbidden: Only the authenticated customer for this order may view the Delivery Verification PIN.',
      });
      return;
    }

    if (order.isGift) {
      res.status(403).json({
        error: 'Forbidden: For gift orders, the Delivery Verification PIN is reserved for the gift recipient via the Recipient Portal.',
      });
      return;
    }

    if (!order.deliveryVerificationCode) {
      res.status(404).json({ error: 'Delivery Verification PIN is not generated until dispatch.' });
      return;
    }

    res.json({
      orderId: order.id,
      orderNumber: order.orderNumber,
      deliveryVerificationCode: order.deliveryVerificationCode,
      expiresAt: order.deliveryCodeExpiresAt,
      usedAt: order.deliveryCodeUsedAt,
      warning: 'Only share this PIN when your package has arrived and you are ready to inspect it.',
    });
  } catch (err) {
    console.error('Delivery code get error:', err);
    res.status(500).json({ error: 'Unable to load delivery PIN.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/delivery-code/resend', requireAuth(), async (req, res) => {
  try {
    if (!(await checkRateLimit(`pin-resend:${req.params.id}:${req.auth!.user.uid}`, 5, 10 * 60_000))) {
      res.status(429).json({ error: 'Too many PIN resend requests. Please wait before trying again.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const orderId = req.params.id;
    const existing = state.orders.find((o) => o.id === orderId);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!isOrderOwner(existing, req.auth!.user.uid, req.auth!.user.email)) {
      res.status(403).json({ error: 'Forbidden: Only the customer for this order may resend the PIN.' });
      return;
    }

    const nextPin = generateCryptoOtp();
    const resendRes = resendDeliveryVerificationCode(state, {
      orderId,
      buyerId: existing.buyerId,
      customCode: nextPin,
    });

    if (resendRes.error) {
      res.status(400).json({ error: resendRes.error });
      return;
    }

    const hashed = hashDeliveryPinHmac(orderId, nextPin);
    const updatedOrder = resendRes.state.orders.find((o) => o.id === orderId)!;
    const secured: Order = { ...updatedOrder, deliveryVerificationCodeHash: hashed };
    await upsertOrderRecord(secured);

    res.json({
      ok: true,
      ...(existing.isGift
        ? {
            resentToRecipientOnly: true,
            message: 'A new Delivery Verification PIN was generated for the gift recipient portal.',
          }
        : { code: nextPin }),
      expiresAt: secured.deliveryCodeExpiresAt,
      order: sanitizeOrderForViewer(secured, req.auth),
    });
  } catch (err) {
    console.error('Delivery PIN resend error:', err);
    res.status(500).json({ error: 'Unable to resend delivery verification PIN.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/alternative-recipient', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const orderId = req.params.id;
    const existing = state.orders.find((o) => o.id === orderId);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!isOrderOwner(existing, req.auth!.user.uid, req.auth!.user.email)) {
      res.status(403).json({ error: 'Forbidden: Only the order customer may nominate an alternative recipient.' });
      return;
    }

    const body = req.body || {};
    const phone = String(body.phone || '');
    if (!isValidNigerianPhone(phone)) {
      res.status(400).json({ error: 'Enter a valid Nigerian phone number for the alternative recipient.' });
      return;
    }

    const altRes = setOrderAlternativeRecipient(state, {
      orderId,
      buyerId: existing.buyerId,
      name: String(body.name || ''),
      phone,
      relationship: String(body.relationship || 'Authorized Representative'),
      note: body.note ? String(body.note) : undefined,
    });

    if (altRes.error) {
      res.status(400).json({ error: altRes.error });
      return;
    }

    const updated = altRes.state.orders.find((o) => o.id === orderId)!;
    await upsertOrderRecord(updated);
    res.json({ ok: true, order: sanitizeOrderForViewer(updated, req.auth) });
  } catch (err) {
    console.error('Alt recipient error:', err);
    res.status(500).json({ error: 'Unable to update alternative recipient.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/delivery-failed', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const orderId = req.params.id;
    const existing = state.orders.find((o) => o.id === orderId);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isOpsStaff = hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'manage');
    if (!isOpsStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const body = req.body || {};
    const failRes = markDeliveryAttemptFailed(state, {
      orderId,
      actorVendorId: existing.vendorId,
      reason: String(body.reason || ''),
      rescheduledWindow: body.rescheduledWindow ? String(body.rescheduledWindow) : undefined,
    });

    if (failRes.error) {
      res.status(400).json({ error: failRes.error });
      return;
    }

    const updated = failRes.state.orders.find((o) => o.id === orderId)!;
    await upsertOrderRecord(updated);
    await insertNotificationIdempotent({
      recipientUid: existing.buyerId,
      recipientRole: 'buyer',
      title: `Delivery reschedule notice (${existing.orderNumber})`,
      message: `Courier could not complete delivery: ${String(body.reason || 'Recipient unavailable')}.`,
      type: 'order',
      category: 'order',
      orderId: existing.id,
      actionLabel: 'View Delivery Details',
      dedupKey: `dlv-fail-${existing.id}-${Date.now()}`,
    });
    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId, status: updated.fulfillmentStatus },
    });
    res.json({ ok: true, order: sanitizeOrderForViewer(updated, req.auth) });
  } catch (err) {
    console.error('Delivery failed error:', err);
    res.status(500).json({ error: 'Unable to log failed delivery attempt.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/verify-delivery-code', requireAuth(), async (req, res) => {
  try {
    if (!(await checkRateLimit(`pin-verify:${req.params.id}:${req.auth!.user.uid}`, 10, 10 * 60_000))) {
      res.status(429).json({ verified: false, error: 'Too many handover PIN verification attempts. Please wait before retrying.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const orderId = req.params.id;
    const existing = state.orders.find((o) => o.id === orderId);
    if (!existing) {
      res.status(404).json({ verified: false, error: 'Order not found.' });
      return;
    }

    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isOpsStaff = hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'manage');
    if (!isOpsStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ verified: false, error: 'Forbidden: Only the assigned vendor or Operations staff may verify handover PIN.' });
      return;
    }

    const body = req.body || {};
    let hashMatched = true;
    if (existing.deliveryVerificationCodeHash) {
      const incomingHash = hashDeliveryPinHmac(orderId, String(body.code || ''));
      hashMatched = timingSafeHexMatch(incomingHash, existing.deliveryVerificationCodeHash);
    }

    const verifyResult = verifyDeliveryCodeAndStartInspection(state, {
      orderId,
      enteredCode: hashMatched ? String(body.code || '') : '__HASH_MISMATCH__',
      actorVendorId: existing.vendorId,
      actorName: req.auth!.user.name,
    });

    const updatedRaw = verifyResult.state.orders.find((o) => o.id === orderId);
    const updated: Order | undefined =
      updatedRaw && verifyResult.verified
        ? {
            ...updatedRaw,
            receiptConfirmedAt: updatedRaw.receiptConfirmedAt || new Date().toISOString(),
            receiptConfirmationMethod: 'otp_verified',
            preorderStage:
              updatedRaw.fulfillmentType === 'preorder'
                ? 'delivered_inspection_started'
                : updatedRaw.preorderStage,
          }
        : updatedRaw;
    if (updated) await upsertOrderRecord(updated);
    const hold = verifyResult.state.paymentHolds.find((h) => h.orderId === orderId);
    if (hold) await upsertPaymentHoldRecord(hold);

    if (!verifyResult.verified) {
      res.status(400).json({
        verified: false,
        error: verifyResult.error,
        remainingAttempts: verifyResult.remainingAttempts,
      });
      return;
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'orders_operations',
      action: 'delivery_otp_verified',
      targetType: 'order',
      targetId: orderId,
      beforeState: { fulfillmentStatus: existing.fulfillmentStatus },
      afterState: {
        fulfillmentStatus: updated?.fulfillmentStatus,
        inspectionExpiresAt: updated?.inspectionExpiresAt,
      },
      reason: 'Delivery Verification PIN verified; 24-hour inspection countdown started.',
    });

    const vendorOwnerUid = resolveVendorOwnerUidFromState(existing.vendorId, state.vendors as any);
    await Promise.all([
      insertNotificationIdempotent({
        recipientUid: existing.buyerId,
        recipientRole: 'buyer',
        title: `Delivered — 24h inspection started (${existing.orderNumber})`,
        message: `Handover confirmed. Inspect your device thoroughly within 24 hours; funds stay protected until inspection ends.`,
        type: 'inspection',
        category: 'inspection',
        orderId: existing.id,
        actionLabel: 'Inspect Order',
        dedupKey: `otp-ok-${existing.id}-buy`,
      }),
      insertNotificationIdempotent({
        recipientUid: vendorOwnerUid,
        recipientRole: 'vendor',
        title: `Delivery PIN verified (${existing.orderNumber})`,
        message: `Customer handover verified. Settlement clears automatically after the 24h inspection window.`,
        type: 'order',
        category: 'order',
        orderId: existing.id,
        vendorId: existing.vendorId,
        actionLabel: 'Track Settlement',
        dedupKey: `otp-ok-${existing.id}-vnd`,
      }),
    ]);

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId: existing.id, status: updated?.fulfillmentStatus },
    });

    res.json({
      verified: true,
      order: updated ? sanitizeOrderForViewer(updated, req.auth) : undefined,
    });
  } catch (err) {
    console.error('Verify delivery code error:', err);
    res.status(500).json({ verified: false, error: 'Unable to verify delivery code.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/confirm-receipt', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const existing = state.orders.find((o) => o.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!isOrderOwner(existing, req.auth!.user.uid, req.auth!.user.email)) {
      res.status(403).json({ error: 'Forbidden: Only the authenticated buyer may confirm receipt.' });
      return;
    }

    const next = confirmPhysicalDeliveryOrReceipt(state, req.params.id, 'buyer');
    const updatedBase = next.orders.find((o) => o.id === req.params.id)!;
    const updated: Order = {
      ...updatedBase,
      receiptConfirmedAt: updatedBase.receiptConfirmedAt || new Date().toISOString(),
      receiptConfirmationMethod: 'buyer_confirmed',
      preorderStage:
        updatedBase.fulfillmentType === 'preorder'
          ? 'delivered_inspection_started'
          : updatedBase.preorderStage,
    };
    await upsertOrderRecord(updated);
    const hold = next.paymentHolds.find((h) => h.orderId === req.params.id);
    if (hold) await upsertPaymentHoldRecord(hold);

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      department: 'orders_operations',
      action: 'buyer_confirmed_receipt',
      targetType: 'order',
      targetId: req.params.id,
      beforeState: { fulfillmentStatus: existing.fulfillmentStatus },
      afterState: { fulfillmentStatus: updated.fulfillmentStatus },
      reason: 'Customer confirmed receipt on UrPlug order screen.',
    });

    const vendorOwnerUid = resolveVendorOwnerUidFromState(existing.vendorId, state.vendors as any);
    await insertNotificationIdempotent({
      recipientUid: vendorOwnerUid,
      recipientRole: 'vendor',
      title: `Buyer confirmed receipt (${existing.orderNumber})`,
      message: `${existing.buyerName} confirmed delivery on ${existing.orderNumber}. Your 24h inspection period is active.`,
      type: 'order',
      category: 'order',
      orderId: existing.id,
      vendorId: existing.vendorId,
      actionLabel: 'View Order',
      dedupKey: `rcpt-ok-${existing.id}-vnd`,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId: existing.id, status: updated.fulfillmentStatus },
    });

    res.json({ ok: true, order: sanitizeOrderForViewer(updated, req.auth) });
  } catch (err) {
    console.error('Confirm receipt error:', err);
    res.status(500).json({ error: 'Unable to confirm order receipt.' });
  }
});

ordersDeliveryRouter.post(
  '/orders/:id/admin-override-delivery',
  requireStaffScope('orders_operations', 'approve'),
  async (req, res) => {
    try {
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 8) {
        res.status(400).json({ error: 'Provide an explicit operational reason (8+ characters) for delivery override.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const existing = state.orders.find((o) => o.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const overrideRes = adminOverrideDeliveryConfirmation(state, {
        orderId: req.params.id,
        adminName: req.auth!.user.name,
        reason,
      });

      if (overrideRes.error) {
        res.status(400).json({ error: overrideRes.error });
        return;
      }

      const updated = overrideRes.state.orders.find((o) => o.id === req.params.id)!;
      await upsertOrderRecord(updated);
      const hold = overrideRes.state.paymentHolds.find((h) => h.orderId === req.params.id);
      if (hold) await upsertPaymentHoldRecord(hold);

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'orders_operations',
        action: 'delivery_otp_override',
        targetType: 'order',
        targetId: req.params.id,
        beforeState: { fulfillmentStatus: existing.fulfillmentStatus },
        afterState: { fulfillmentStatus: updated.fulfillmentStatus },
        reason,
      });

      res.json({ ok: true, order: sanitizeOrderForViewer(updated, req.auth) });
    } catch (err) {
      console.error('Delivery override error:', err);
      res.status(500).json({ error: 'Unable to override delivery confirmation.' });
    }
  }
);

// ========== GIFT RECIPIENT PORTAL ==========

ordersDeliveryRouter.get('/orders/:id/recipient-view', async (req, res) => {
  try {
    if (!(await checkRateLimit(`rcpt-view:${req.params.id}:${extractClientIp(req)}`, 20, 60_000))) {
      res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order || !order.isGift || !order.giftDetails) {
      res.status(404).json({ error: 'Gift order not found.' });
      return;
    }
    const rtok = String(req.query.rtok || '').trim();
    const rtokHash = sha256Hex(rtok);
    const storedHash = order.giftDetails.recipientAccessTokenHash;
    if (!rtok || !storedHash || !timingSafeHexMatch(storedHash, rtokHash)) {
      res.status(403).json({ error: 'Forbidden: Invalid or missing gift recipient portal token.' });
      return;
    }
    const complaints = (state.recipientComplaints || []).filter((c) => c.orderId === order.id);
    res.json({ ok: true, view: buildRecipientSafeOrderView(order), complaints });
  } catch (err) {
    console.error('Recipient view error:', err);
    res.status(500).json({ error: 'Unable to load gift recipient view.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/recipient-complaint', async (req, res) => {
  try {
    if (!(await checkRateLimit(`rcpt-complaint:${req.params.id}:${extractClientIp(req)}`, 5, 10 * 60_000))) {
      res.status(429).json({ error: 'Too many complaint submissions. Please wait before retrying.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order || !order.isGift || !order.giftDetails) {
      res.status(404).json({ error: 'Gift order not found.' });
      return;
    }
    const body = req.body || {};
    const rtok = String(body.rtok || req.query.rtok || '').trim();
    const rtokHash = sha256Hex(rtok);
    const storedHash = order.giftDetails.recipientAccessTokenHash;
    if (!rtok || !storedHash || !timingSafeHexMatch(storedHash, rtokHash)) {
      res.status(403).json({ error: 'Forbidden: Invalid or missing gift recipient portal token.' });
      return;
    }

    const subRes = submitRecipientProblemReport(state, {
      orderId: order.id,
      category: (body.category || 'Other') as RecipientComplaintCategory,
      description: String(body.description || ''),
      reporterName: body.reporterName ? String(body.reporterName) : undefined,
    });

    if (subRes.error) {
      res.status(400).json({ error: subRes.error });
      return;
    }

    await setSettingValue(
      'recipient_complaints',
      { items: subRes.state.recipientComplaints || [] },
      'recipient_portal'
    );
    const updatedOrder = subRes.state.orders.find((o) => o.id === order.id);
    if (updatedOrder) await upsertOrderRecord(updatedOrder);

    res.json({ ok: true, complaint: subRes.complaint });
  } catch (err) {
    console.error('Recipient complaint error:', err);
    res.status(500).json({ error: 'Unable to record gift recipient report.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/status', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      status: z.enum(['Vendor Accepted Order', 'Seller preparing device']),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid vendor preparation status.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const existing = state.orders.find((o) => o.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isOpsStaff = hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'manage');
    if (!isOpsStaff && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor may update preparation status.' });
      return;
    }

    const lifecycleCheck = validateReadyStockStatusTransition({
      fulfillmentType: existing.fulfillmentType === 'preorder' ? 'preorder' : 'ready_stock',
      targetStatus: parsed.data.status,
      actor: isOpsStaff ? 'admin' : 'vendor',
    });
    if (!lifecycleCheck.allowed) {
      res.status(409).json({ error: lifecycleCheck.reason });
      return;
    }

    const lockedStatuses = new Set([
      'Refunded',
      'Completed',
      'Cancelled',
      'Delivered',
      'Delivered - Inspection Window',
      'Delivered - Verification Pending',
      'Confirmed Received',
    ]);
    if (lockedStatuses.has(existing.fulfillmentStatus) || existing.paymentStatus === 'Refunded') {
      res.status(409).json({
        error: `Cannot update preparation status on ${existing.fulfillmentStatus} order.`,
      });
      return;
    }

    const eventTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const eventTitle =
      parsed.data.status === 'Vendor Accepted Order'
        ? 'Vendor accepted order'
        : 'Vendor started device preparation';

    const updatedOrder: Order = {
      ...existing,
      fulfillmentStatus: parsed.data.status,
      events: [...existing.events, { title: eventTitle, time: eventTime, done: true }],
    };
    await upsertOrderRecord(updatedOrder);

    const existingHold = state.paymentHolds.find((h) => h.orderId === existing.id);
    if (
      existingHold &&
      parsed.data.status === 'Seller preparing device' &&
      !existingHold.isDisputed &&
      existingHold.status !== 'Settled' &&
      existingHold.status !== 'Refunded' &&
      existingHold.status !== 'Payout Processing'
    ) {
      await upsertPaymentHoldRecord({ ...existingHold, status: 'Preparing Order' });
    }

    const conv = state.conversations.find((c) => c.orderId === existing.id);
    if (conv) {
      const milestoneMsg = {
        id: `msg-${Date.now()}-${crypto.randomInt(100, 999)}`,
        sender: 'system' as const,
        orderNumber: existing.orderNumber,
        text: `${eventTitle}. Funds remain safely protected on UrPlug.`,
        timestamp: eventTime,
        dateLabel: 'Today',
        isOfficialUpdate: true,
      };
      await upsertConversationAndMessage(
        { ...conv, lastMessage: eventTitle, lastMessageTime: 'Just now' },
        milestoneMsg,
        req.auth!.user.uid
      );
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'orders_operations',
      action: 'order_status_updated',
      targetType: 'order',
      targetId: existing.id,
      beforeState: { fulfillmentStatus: existing.fulfillmentStatus },
      afterState: { fulfillmentStatus: parsed.data.status },
      reason: eventTitle,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId: existing.id, status: parsed.data.status },
    });

    res.json({ ok: true, order: sanitizeOrderForViewer(updatedOrder, req.auth) });
  } catch (err) {
    console.error('Order status update error:', err);
    res.status(500).json({ error: 'Unable to update order status.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/accept-early', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const existing = state.orders.find((o) => o.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!isOrderOwner(existing, req.auth!.user.uid, req.auth!.user.email)) {
      res.status(403).json({ error: 'Forbidden: Only the authenticated buyer may approve early order completion.' });
      return;
    }

    if (existing.disputePaused || existing.paymentStatus === 'Refunded' || existing.fulfillmentStatus === 'Refunded') {
      res.status(409).json({
        error: 'Cannot approve payout release while an active dispute, return, or refund applies to this order.',
      });
      return;
    }

    if (
      existing.fulfillmentStatus !== 'Delivered_In_Inspection' &&
      existing.fulfillmentStatus !== 'Delivered' &&
      existing.fulfillmentStatus !== 'Completed'
    ) {
      res.status(409).json({
        error: 'Order must be confirmed delivered before releasing the 24-hour inspection hold.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const eventTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const msgText = `Inspection completed (${existing.orderNumber}). Buyer approved device condition; cleared for next Bachs vendor payout batch.`;

    const updatedOrder: Order = {
      ...existing,
      fulfillmentStatus: 'Completed',
      buyerConfirmedReceipt: true,
      deliveredAt: existing.deliveredAt || nowIso,
      inspectionExpiresAt: nowIso,
      inspectionRemainingSeconds: 0,
      inspectionSecondsRemaining: 0,
      events: [...existing.events, { title: msgText, time: eventTime, done: true }],
    };
    await upsertOrderRecord(updatedOrder);

    const hold = state.paymentHolds.find((h) => h.orderId === existing.id);
    if (
      hold &&
      hold.status !== 'Settled' &&
      hold.status !== 'Refunded' &&
      hold.status !== 'Payout Processing' &&
      !hold.isDisputed
    ) {
      await upsertPaymentHoldRecord({
        ...hold,
        status: 'Payment Approved for Release',
        releaseEligibleAt: nowIso,
        inspectionExpiresAt: nowIso,
        remainingSeconds: 0,
        remainingInspectionSeconds: 0,
      });
    }

    const conv = state.conversations.find((c) => c.orderId === existing.id);
    if (conv) {
      const milestoneMsg = {
        id: `msg-${Date.now()}-${crypto.randomInt(100, 999)}`,
        sender: 'system' as const,
        orderNumber: existing.orderNumber,
        text: msgText,
        timestamp: eventTime,
        dateLabel: 'Today',
        isOfficialUpdate: true,
      };
      await upsertConversationAndMessage(
        { ...conv, lastMessage: msgText, lastMessageTime: 'Just now' },
        milestoneMsg,
        req.auth!.user.uid
      );
    }

    const vendorOwnerUid = resolveVendorOwnerUidFromState(existing.vendorId, state.vendors as any);
    await insertNotificationIdempotent({
      recipientUid: vendorOwnerUid,
      recipientRole: 'vendor',
      title: `Buyer approved order (${existing.orderNumber})`,
      message: `${existing.buyerName} confirmed satisfaction with ${existing.orderNumber}. Funds are cleared for your next daily Bachs payout batch.`,
      type: 'order',
      category: 'order',
      orderId: existing.id,
      vendorId: existing.vendorId,
      actionLabel: 'View Payouts',
      dedupKey: `accept-early-${existing.id}`,
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      actorType: 'buyer',
      department: 'orders_operations',
      action: 'buyer_accepted_order_early',
      targetType: 'order',
      targetId: existing.id,
      beforeState: { fulfillmentStatus: existing.fulfillmentStatus },
      afterState: { fulfillmentStatus: 'Completed', holdStatus: 'Payment Approved for Release' },
      reason: 'Customer verified device condition early and cleared hold for daily payout batch.',
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId: existing.id, status: 'Completed', holdStatus: 'Payment Approved for Release' },
    });

    res.json({ ok: true, order: sanitizeOrderForViewer(updatedOrder, req.auth) });
  } catch (err) {
    console.error('Accept order early error:', err);
    res.status(500).json({ error: 'Unable to record early order acceptance.' });
  }
});

ordersDeliveryRouter.post('/orders/:id/delivery-problem', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      type: z.enum([
        'non_delivery',
        'damaged',
        'wrong_item',
        'overdue_dispatch',
        'reschedule_requested',
        'reschedule_delivery',
        'courier_unreachable',
        'wrong_address_or_phone',
        'delayed_delivery',
        'other',
      ]),
      details: z.string().trim().min(5).max(1500),
      requestedNewDate: z.string().trim().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide problem type and details (5+ chars).' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const existing = state.orders.find((o) => o.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!isOrderOwner(existing, req.auth!.user.uid, req.auth!.user.email)) {
      res.status(403).json({ error: 'Forbidden: Only the authenticated buyer may report a delivery problem.' });
      return;
    }

    const normalizedType: DeliveryProblemType =
      parsed.data.type === 'reschedule_delivery'
        ? 'reschedule_requested'
        : parsed.data.type === 'delayed_delivery'
        ? 'overdue_dispatch'
        : parsed.data.type === 'courier_unreachable' ||
          parsed.data.type === 'wrong_address_or_phone' ||
          parsed.data.type === 'other'
        ? 'non_delivery'
        : (parsed.data.type as DeliveryProblemType);

    const next = reportDeliveryProblemOrReschedule(state, {
      orderId: existing.id,
      type: normalizedType,
      details: parsed.data.details,
      requestedNewDate: parsed.data.requestedNewDate,
      buyerName: existing.buyerName || req.auth!.user.name,
    });

    const updatedOrder = next.orders.find((o) => o.id === existing.id)!;
    // Pause payout release on all severe issues including problems normalized to non_delivery
    const shouldPause = ['non_delivery', 'damaged', 'wrong_item'].includes(normalizedType);
    const persistedOrder: Order = shouldPause
      ? { ...updatedOrder, disputePaused: true }
      : updatedOrder;
    await upsertOrderRecord(persistedOrder);

    if (shouldPause) {
      const hold = state.paymentHolds.find((h) => h.orderId === existing.id);
      if (hold && hold.status !== 'Settled' && hold.status !== 'Refunded' && hold.status !== 'Payout Processing') {
        await upsertPaymentHoldRecord({
          ...hold,
          isDisputed: true,
          disputeReason: `Delivery problem reported (${parsed.data.type})`,
          status: 'Dispute Opened',
        });
      }
    }

    const vendorOwnerUid = resolveVendorOwnerUidFromState(existing.vendorId, state.vendors as any);
    await insertNotificationIdempotent({
      recipientUid: vendorOwnerUid,
      recipientRole: 'vendor',
      title: `Delivery update requested (${existing.orderNumber})`,
      message: `${existing.buyerName} reported ${parsed.data.type.replace('_', ' ')}: ${parsed.data.details}`,
      type: 'order',
      category: 'order',
      orderId: existing.id,
      vendorId: existing.vendorId,
      actionLabel: 'View Order',
      dedupKey: `dlv-prob-${existing.id}-${Date.now()}`,
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      actorType: 'buyer',
      department: 'orders_operations',
      action: 'delivery_problem_reported',
      targetType: 'order',
      targetId: existing.id,
      afterState: {
        type: parsed.data.type,
        requestedNewDate: parsed.data.requestedNewDate || null,
        settlementPaused: shouldPause,
      },
      reason: parsed.data.details,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [existing.orderOwnerId || existing.buyerId],
      vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
      adminStaff: true,
      payload: { orderId: existing.id, deliveryProblemReported: true, disputePaused: persistedOrder.disputePaused },
    });

    res.json({ ok: true, order: sanitizeOrderForViewer(persistedOrder, req.auth) });
  } catch (err) {
    console.error('Delivery problem report error:', err);
    res.status(500).json({ error: 'Unable to record delivery problem report.' });
  }
});

