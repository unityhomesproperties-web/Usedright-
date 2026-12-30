import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Trash2,
  ShieldCheck,
  ArrowRight,
  ShoppingBag,
  AlertTriangle,
  Gift,
  Pencil,
  Info,
  Store,
  RotateCcw,
  Plus,
  Minus,
  MapPin,
} from 'lucide-react';
import {
  CartItem,
  DeliveryConfig,
  DeviceListing,
  PlatformFeeConfig,
  StarterPackDto,
  VendorStorefront,
} from '../../types/marketplace';
import {
  calculateMultiVendorCheckoutQuote,
  formatNaira,
} from '../../utils/marketplace';
import { getPrimaryCardWarning, mapCosmeticGrade } from '../../utils/deviceCondition';
import {
  formatVariationAttributesSummary,
  getVariationAvailableStock,
} from '../../utils/productConfig';
import { resolveListingPackageContents } from '../../utils/packageContents';
import { SmartImage } from '../common/SmartImage';
import {
  ProtectedBag3DIcon,
  ProtectionShield3DIcon,
  VendorStore3DIcon,
} from '../common/UrPlug3DIcons';
import { usePreferredDeliveryLocation } from '../../hooks/usePreferredDeliveryLocation';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import { formatEstimatedDeliveryWindow, formatPreorderSourcingLabel } from '../../utils/preorderEngine';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  listings?: DeviceListing[];
  vendors?: VendorStorefront[];
  starterPacks?: StarterPackDto[];
  feeConfig?: PlatformFeeConfig;
  deliveryConfig?: DeliveryConfig;
  undoRemovedItem?: CartItem | null;
  onUndoRemove?: () => void;
  onRemoveItem: (cartItemId: string) => void;
  onUpdateQuantity?: (cartItemId: string, nextQuantity: number) => void;
  onEditItem?: (item: CartItem) => void;
  onContinueShopping?: () => void;
  onQuickNavigate?: (view: string) => void;
  onOpenFeeInfo?: () => void;
  onProceedToCheckout: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  listings = [],
  vendors = [],
  starterPacks = [],
  feeConfig,
  deliveryConfig,
  undoRemovedItem,
  onUndoRemove,
  onRemoveItem,
  onUpdateQuantity,
  onEditItem,
  onContinueShopping,
  onQuickNavigate,
  onOpenFeeInfo,
  onProceedToCheckout,
}) => {
  const [showServiceFeeWhy, setShowServiceFeeWhy] = useState(false);
  const { location: preferredLocation, updateLocation: updatePreferredLocation } =
    usePreferredDeliveryLocation();
  const [serverQuotes, setServerQuotes] = useState<Record<string, any>>({});

  const listingIdsKey = useMemo(
    () =>
      Array.from(new Set(items.map((it) => it.listing?.id).filter(Boolean)))
        .sort()
        .join(','),
    [items]
  );

  useEffect(() => {
    if (!isOpen || !listingIdsKey || !preferredLocation.state) return;
    let active = true;
    fetch('/api/delivery/quotes/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        destinationState: preferredLocation.state,
        destinationCity: preferredLocation.city || null,
        listingIds: listingIdsKey.split(','),
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.quotesByListingId) {
          setServerQuotes(data.quotesByListingId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, listingIdsKey, preferredLocation.state, preferredLocation.city]);

  if (!isOpen) return null;

  void onOpenFeeInfo;

  const quote = calculateMultiVendorCheckoutQuote({
    cartItems: items,
    deliveryMethod: 'usedright_delivery',
    listings,
    vendors,
    starterPacks,
    feeConfig,
    deliveryConfig,
  });

  // Authoritative per-shipment delivery fee override from server quote (matches Checkout identically!)
  const resolvedGroups = quote.vendorGroups.map((group) => {
    const firstItemId = group.items[0]?.listing?.id;
    const sq = firstItemId ? serverQuotes[firstItemId] : null;
    if (sq?.authoritative && sq.deliveryEstimate) {
      const est = sq.deliveryEstimate;
      const unavailable = est.available === false;
      const authoritativeFee =
        unavailable || est.totalDeliveryFeeNaira === null || est.totalDeliveryFeeNaira === undefined
          ? unavailable
            ? 0
            : group.vendorDeliveryFee
          : Number(est.totalDeliveryFeeNaira);
      return {
        ...group,
        vendorDeliveryFee: authoritativeFee,
        isUnavailable: unavailable,
        isFreeDelivery: !unavailable && Boolean(est.isFree),
        estimatedDeliveryWindow:
          est.estimatedArrivalLabel || est.etaLabel || group.estimatedDeliveryWindow,
        preorderSourcingLabel: sq.preorderSourcingLabel || null,
        authoritativeQuote: true,
        pickupEnabled: sq.pickupEnabled ?? true,
      };
    }
    return {
      ...group,
      isUnavailable: false,
      isFreeDelivery: group.vendorDeliveryFee === 0,
      preorderSourcingLabel: null as string | null,
      authoritativeQuote: false,
      pickupEnabled: true,
    };
  });

  const hasAuthoritativeDelivery = resolvedGroups.some((g) => g.authoritativeQuote);
  const authoritativeDeliveryTotal = resolvedGroups.reduce(
    (sum, g) => sum + (g.isUnavailable ? 0 : Number(g.vendorDeliveryFee || 0)),
    0
  );
  const hasUnavailableShipment = resolvedGroups.some((g) => g.isUnavailable);
  const displayedDeliveryTotal = hasAuthoritativeDelivery
    ? authoritativeDeliveryTotal
    : quote.deliveryFeeTotal;
  const displayedGrandTotal =
    quote.subtotal + quote.customer_platform_service_fee + displayedDeliveryTotal;

  const getCartItemMaxQty = (item: CartItem): number => {
    const isAccessory =
      item.listing.category === 'accessories' || item.listing.category === 'computer_accessories';
    const rawStock = item.selectedVariation
      ? getVariationAvailableStock(item.selectedVariation)
      : Math.max(0, (item.listing.stockQuantity ?? 1) - (item.listing.reservedQuantity ?? 0));
    if (rawStock <= 0) return 0;
    if (!isAccessory && rawStock <= 1) return 1;
    return Math.max(1, Math.min(rawStock, isAccessory ? 10 : rawStock));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex justify-end"
    >
      <div className="w-full max-w-md min-w-0 bg-white h-full max-h-[100dvh] shadow-2xl flex flex-col justify-between overflow-x-hidden overscroll-contain">
        <div className="px-4 py-3.5 sm:p-5 border-b border-[#EAE6F0] flex items-center justify-between gap-2 bg-[#FAF9FC] min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ProtectedBag3DIcon className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#211B2B] truncate">
                Protected Cart ({quote.totalItemsCount})
              </h2>
              {quote.vendorCount > 1 && (
                <p className="text-[11px] text-[#716B7B] truncate">
                  Multi-vendor order across {quote.vendorCount} verified merchants
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="p-2 rounded-lg text-[#716B7B] hover:bg-white transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5 space-y-3.5">
          {undoRemovedItem && onUndoRemove && (
            <div
              data-testid="cart-undo-banner"
              className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-between gap-2 text-xs"
            >
              <span className="text-[#30102F] truncate">
                Item removed: <strong>{undoRemovedItem.listing.title}</strong>
              </span>
              <button
                type="button"
                onClick={onUndoRemove}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#A981FF] text-white font-semibold shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Undo
              </button>
            </div>
          )}

          {items.length === 0 ? (
            <div data-testid="empty-cart-state" className="py-10 px-2 text-center space-y-5">
              <div className="flex items-center justify-center mx-auto">
                <ProtectedBag3DIcon className="w-14 h-14" />
              </div>
              <div className="space-y-1.5">
                <p className="text-base font-semibold text-[#211B2B]">Your cart is empty</p>
                <p className="text-xs text-[#716B7B] max-w-xs mx-auto leading-relaxed">
                  Explore pre-owned phones and laptops with transparent condition grades, Delivery PINs, and a 24-hour inspection window.
                </p>
              </div>

              <div className="space-y-2.5 max-w-xs mx-auto">
                <div className="text-[11px] font-medium text-[#716B7B]">Quick shortcuts</div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'iPhones', view: 'phones' },
                    { label: 'Laptops', view: 'laptops' },
                    { label: 'Latest Deals', view: 'deals' },
                    { label: 'Explore All', view: 'explore' },
                  ].map((shortcut) => (
                    <button
                      key={shortcut.view}
                      type="button"
                      onClick={() => {
                        if (onQuickNavigate) {
                          onQuickNavigate(shortcut.view);
                        } else {
                          (onContinueShopping || onClose)();
                        }
                      }}
                      className="px-3 py-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] hover:border-[#A981FF] hover:bg-[#F5F0FF] text-xs font-medium text-[#211B2B] transition-colors min-h-[42px]"
                    >
                      {shortcut.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={onContinueShopping || onClose}
                className="w-full max-w-xs inline-flex items-center justify-center gap-1.5 px-5 py-3 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold min-h-[44px] transition-colors"
              >
                Continue Shopping
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              <div
                data-testid="cart-deliver-to-row"
                className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-center gap-2 text-[11px] min-w-0 max-w-full overflow-hidden"
              >
                <span className="inline-flex items-center gap-1.5 text-[#4B4457] font-medium shrink-0 whitespace-nowrap">
                  <MapPin className="w-3.5 h-3.5 text-[#7E4EF2] shrink-0" />
                  Deliver to
                </span>
                <select
                  aria-label="Preferred delivery state"
                  data-testid="cart-destination-select"
                  value={preferredLocation.state}
                  onChange={(e) => updatePreferredLocation({ state: e.target.value })}
                  className="flex-1 min-w-0 w-full max-w-full truncate bg-white border border-[#EAE6F0] rounded-lg px-2 py-1.5 text-[11px] font-semibold text-[#24212B] focus:outline-none focus:border-[#A981FF]"
                >
                  {NIGERIA_ALL_STATES.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
              {quote.isMixedCart && (
                <div
                  data-testid="cart-mixed-shipment-banner"
                  className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] space-y-0.5"
                >
                  <div className="font-semibold">
                    Mixed Cart · {resolvedGroups.length} Separate Shipments
                  </div>
                  <p className="text-[#574D66] leading-relaxed">
                    Ready-for-delivery and pre-order items check out together under one payment but ship and are tracked independently with each vendor&apos;s delivery fee.
                  </p>
                </div>
              )}
              {resolvedGroups.map((group) => {
                const isPreorderGroup = group.fulfillmentType === 'preorder';
                const firstMeta = group.items[0]?.listing?.preorderMeta;
                const sourcingLabel =
                  group.preorderSourcingLabel ||
                  formatPreorderSourcingLabel(
                    typeof firstMeta?.sourcingStatus === 'string'
                      ? firstMeta.sourcingStatus
                      : undefined,
                    { short: true }
                  );
                return (
                <div
                  key={group.shipmentKey || group.vendorId}
                  data-testid={`cart-shipment-group-${isPreorderGroup ? 'preorder' : 'ready'}`}
                  className="rounded-2xl border border-[#EAE6F0] bg-[#FAF9FC] overflow-hidden"
                >
                  <div className="px-3 sm:px-3.5 py-2.5 bg-white border-b border-[#EAE6F0] space-y-1.5 text-xs min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-[#211B2B] min-w-0 flex-1">
                        <VendorStore3DIcon className="w-5 h-5 shrink-0" />
                        <span className="truncate">{group.vendorName}</span>
                      </div>
                      <span
                        data-testid={`cart-shipment-fee-${group.vendorId}`}
                        className={`text-[11px] font-semibold shrink-0 tabular-nums max-w-full truncate ${
                          group.isUnavailable
                            ? 'text-rose-700'
                            : group.isFreeDelivery
                            ? 'text-emerald-700'
                            : 'text-[#4B4457]'
                        }`}
                      >
                        {group.isUnavailable
                          ? `Unavailable to ${preferredLocation.state.replace(' State', '')}`
                          : group.isFreeDelivery
                          ? 'Free Delivery'
                          : `Delivery: ${formatNaira(group.vendorDeliveryFee)}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] min-w-0">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded font-semibold tracking-wide max-w-full truncate ${
                          isPreorderGroup
                            ? 'bg-[#30102F] text-white'
                            : 'bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653]'
                        }`}
                      >
                        Shipment {group.shipmentNumber || 1} ·{' '}
                        {isPreorderGroup ? `PRE-ORDER | ${sourcingLabel}` : 'READY FOR DELIVERY'}
                      </span>
                      <span className="text-[#716B7B] truncate max-w-full">
                        {isPreorderGroup
                          ? formatEstimatedDeliveryWindow(firstMeta) || group.estimatedDeliveryWindow
                          : group.estimatedDeliveryWindow}
                      </span>
                    </div>
                    {isPreorderGroup && (
                      <div className="text-[10px] text-[#574D66] flex flex-wrap items-center justify-between gap-1 pt-0.5">
                        <span>
                          Sourcing country:{' '}
                          <strong className="text-[#30102F]">
                            {String(firstMeta?.sourcingCountry || firstMeta?.sourcingRegion || 'International')}
                          </strong>
                        </span>
                        <span className="text-[#5E3AB8] font-medium">
                          One-payment delivery at checkout
                        </span>
                      </div>
                    )}
                  </div>

                <div className="p-3 space-y-3">
                  {group.items.map((qItem) => {
                    const rawCartItem =
                      items.find(
                        (it, idx) =>
                          (it.id || `${it.starterPackId || it.listing.id}-${it.selectedVariation?.id || 'base'}-${idx}`) ===
                          qItem.cartItemId
                      ) || items[0];
                    const maxQty = getCartItemMaxQty(rawCartItem);
                    const mappedGrade = mapCosmeticGrade(
                      qItem.selectedVariation?.grade || qItem.listing.cosmeticGrade
                    );
                    const itemWarning = getPrimaryCardWarning(
                      qItem.listing,
                      qItem.selectedVariation
                    );
                    const variationSummaryText =
                      formatVariationAttributesSummary(
                        qItem.selectedVariation
                          ? { ...qItem.selectedVariation, category: qItem.listing.category }
                          : qItem.listing,
                        qItem.listing.category
                      ) || mappedGrade.label;
                    const pkg = resolveListingPackageContents({
                      ...qItem.listing,
                      freeGift: rawCartItem.includedFreeGift || qItem.listing.freeGift,
                    });

                    return (
                      <div
                        key={qItem.cartItemId}
                        className="p-3 rounded-xl border border-[#EAE6F0] bg-white flex gap-3"
                      >
                        <SmartImage
                          src={qItem.selectedVariation?.images?.[0] || qItem.listing.images[0]}
                          alt={qItem.listing.title}
                          category={qItem.listing.category}
                          className="w-16 h-16 rounded-xl object-cover border border-[#EAE6F0] shrink-0"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <h3 className="text-xs font-semibold text-[#211B2B] line-clamp-2">
                                {qItem.starterPackTitle || qItem.listing.title}
                              </h3>
                              {(qItem.listing as { availabilityType?: string }).availabilityType === 'preorder' ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#30102F] text-white text-[9px] font-semibold tracking-wide">
                                  PRE-ORDER
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653] text-[9px] font-semibold tracking-wide">
                                  READY FOR DELIVERY
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveItem(qItem.cartItemId)}
                              aria-label={`Remove ${qItem.starterPackTitle || qItem.listing.title}`}
                              className="p-1 text-[#716B7B] hover:text-[#D9534F] shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {qItem.starterPackId ? (
                            <div className="space-y-0.5 text-[11px] text-[#4A4356]">
                              <div className="font-medium text-[#7E4EF2]">
                                Starter Pack ({qItem.starterPackItems?.length || 1} items)
                              </div>
                              {qItem.starterPackItems?.map((pi) => (
                                <div key={pi.listingId} className="truncate">
                                  • {pi.quantity}× {pi.title}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="text-[11px] text-[#4A4356] truncate">
                                {variationSummaryText}
                              </div>
                              {pkg.kind === 'combo_deal' ? (
                                <div
                                  data-testid="cart-package-contents"
                                  className="space-y-0.5 text-[10px] text-[#4A4356]"
                                >
                                  <div className="font-medium text-[#7E4EF2]">
                                    Combo Deal ({pkg.items.length} items included)
                                  </div>
                                  {pkg.items.map((itemTitle, pIdx) => (
                                    <div key={`${itemTitle}-${pIdx}`} className="truncate">
                                      • {itemTitle}
                                    </div>
                                  ))}
                                </div>
                              ) : pkg.kind === 'starter_pack' && pkg.items.length > 0 ? (
                                <div
                                  data-testid="cart-package-contents"
                                  className="space-y-0.5 text-[10px] text-[#4A4356]"
                                >
                                  <div className="font-medium text-[#7E4EF2]">
                                    Starter Pack ({pkg.items.length} items included)
                                  </div>
                                  {pkg.items.map((itemTitle, pIdx) => (
                                    <div key={`${itemTitle}-${pIdx}`} className="truncate">
                                      • {itemTitle}
                                    </div>
                                  ))}
                                </div>
                              ) : pkg.kind === 'device_with_extras' && pkg.items.length > 0 ? (
                                <div
                                  data-testid="cart-package-contents"
                                  className="text-[10px] text-[#4A4356] truncate"
                                >
                                  Includes: {pkg.items.join(', ')}
                                </div>
                              ) : (
                                <div
                                  data-testid="cart-package-contents"
                                  className="text-[10px] text-[#716B7B]"
                                >
                                  Package: Device only
                                </div>
                              )}
                            </div>
                          )}

                          {itemWarning && (
                            <div
                              data-testid="cart-item-disclosure"
                              className={`px-2 py-1 rounded-lg border text-[10px] font-medium flex items-center gap-1.5 ${
                                itemWarning.tone === 'danger'
                                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                                  : 'bg-[#FEF3C7]/70 border-[#FDE68A] text-[#92400E]'
                              }`}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span className="truncate">{itemWarning.label}</span>
                            </div>
                          )}

                          {qItem.selectedAccessories.length > 0 && (
                            <div className="text-[11px] text-[#4A4356] space-y-0.5">
                              {qItem.selectedAccessories.map((acc) => (
                                <div key={acc.id}>
                                  Optional add-on: + {acc.name} ({formatNaira(acc.price)})
                                </div>
                              ))}
                            </div>
                          )}

                          {rawCartItem.includedFreeGift && (
                            <div className="text-[11px] text-[#238653] font-medium flex items-center gap-1">
                              <Gift className="w-3 h-3 shrink-0" />
                              <span>FREE GIFT: {rawCartItem.includedFreeGift.title}</span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="text-sm font-semibold text-[#211B2B] tabular-nums">
                              {formatNaira(qItem.lineSubtotal)}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {onEditItem && (
                                <button
                                  type="button"
                                  onClick={() => onEditItem(rawCartItem)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#EAE6F0] hover:border-[#A981FF] text-[11px] font-medium text-[#211B2B]"
                                >
                                  <Pencil className="w-3 h-3 text-[#A981FF]" />
                                  Edit
                                </button>
                              )}

                              {maxQty > 1 && onUpdateQuantity ? (
                                <div className="inline-flex items-center rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]">
                                  <button
                                    type="button"
                                    aria-label="Decrease quantity"
                                    onClick={() =>
                                      onUpdateQuantity(
                                        qItem.cartItemId,
                                        Math.max(1, qItem.quantity - 1)
                                      )
                                    }
                                    disabled={qItem.quantity <= 1}
                                    className="px-2 py-1 text-[#211B2B] disabled:opacity-40"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="px-2 text-[11px] font-semibold tabular-nums">
                                    {qItem.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Increase quantity"
                                    onClick={() =>
                                      onUpdateQuantity(
                                        qItem.cartItemId,
                                        Math.min(maxQty, qItem.quantity + 1)
                                      )
                                    }
                                    disabled={qItem.quantity >= maxQty}
                                    className="px-2 py-1 text-[#211B2B] disabled:opacity-40"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <span
                                  data-testid="cart-single-unit-badge"
                                  className="px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] text-[10px] text-[#716B7B]"
                                >
                                  Single unit · Qty 1
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
              })}
            </>
          )}
        </div>

        {items.length > 0 && (
          <div className="px-3.5 py-3 sm:p-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-[#EAE6F0] bg-white space-y-2.5 shadow-[0_-4px_16px_rgba(33,27,43,0.05)] min-w-0 overflow-hidden">
            <div className="space-y-1 text-xs min-w-0">
              <div className="flex justify-between gap-2 text-[#716B7B]">
                <span className="truncate">Product Subtotal</span>
                <span className="text-[#211B2B] font-medium tabular-nums shrink-0">
                  {formatNaira(quote.subtotal)}
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between items-center gap-2 text-[#716B7B]">
                  <span className="inline-flex items-center gap-1 min-w-0">
                    <span className="truncate">Service fee</span>
                    <button
                      type="button"
                      aria-label="About service fee"
                      aria-expanded={showServiceFeeWhy}
                      onClick={() => setShowServiceFeeWhy((prev) => !prev)}
                      data-testid="cart-service-fee-info-btn"
                      className="w-5 h-5 rounded-full inline-flex items-center justify-center text-[#7E4EF2] hover:bg-[#F5F0FF] transition-colors shrink-0"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </span>
                  <span className="text-[#211B2B] font-medium tabular-nums shrink-0">
                    {formatNaira(quote.customer_platform_service_fee)}
                  </span>
                </div>
                {showServiceFeeWhy && (
                  <p
                    data-testid="cart-service-fee-popover"
                    className="text-[11px] text-[#30102F] bg-[#FAF8F4] border border-[#D0BCFC] rounded-xl px-3 py-2 leading-relaxed"
                  >
                    Supports secure transaction processing, order coordination, buyer support, and marketplace operations.
                  </p>
                )}
              </div>
              <div className="flex justify-between gap-2 text-[#716B7B] min-w-0">
                <span className="truncate min-w-0">
                  {hasAuthoritativeDelivery
                    ? `Delivery to ${preferredLocation.state.replace(' State', '')} (${resolvedGroups.length} ${
                        resolvedGroups.length === 1 ? 'shipment' : 'shipments'
                      })`
                    : `Estimated Delivery (${resolvedGroups.length} ${
                        resolvedGroups.length === 1 ? 'shipment' : 'shipments'
                      })`}
                </span>
                <span data-testid="cart-delivery-total" className="text-[#211B2B] font-medium tabular-nums shrink-0">
                  {hasUnavailableShipment
                    ? 'Action needed'
                    : displayedDeliveryTotal === 0
                    ? 'Free'
                    : formatNaira(displayedDeliveryTotal)}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-sm font-semibold text-[#211B2B] pt-1.5 border-t border-[#EAE6F0]">
                <span>Total</span>
                <span data-testid="cart-total-amount" className="tabular-nums shrink-0">
                  {formatNaira(displayedGrandTotal)}
                </span>
              </div>
            </div>

            <div
              data-testid="cart-delivery-protection-note"
              className="px-2.5 py-2 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[10.5px] leading-snug text-[#30102F] flex items-start gap-2 min-w-0"
            >
              <ProtectionShield3DIcon className="w-5 h-5 shrink-0 mt-0.5" />
              <span className="min-w-0">
                {hasUnavailableShipment
                  ? 'A vendor cannot ship to this state. Switch state or remove the item at checkout.'
                  : quote.isMixedCart
                  ? 'Live state delivery fees match checkout. Free pickup where offered. Pre-order and ready items ship separately.'
                  : resolvedGroups.every((g) => g.fulfillmentType === 'preorder')
                  ? 'Live state delivery fees match checkout. Free pickup where offered. Pre-orders are sourced after checkout.'
                  : 'Live state delivery fees match checkout. In-Store Pickup is free where offered.'}
              </span>
            </div>

            <button
              type="button"
              onClick={onProceedToCheckout}
              data-testid="cart-proceed-checkout"
              className="w-full py-3 px-3 sm:px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-[13px] sm:text-sm font-semibold flex items-center justify-center gap-1.5 min-h-[44px] tabular-nums transition-colors"
            >
              <span className="truncate">
                Checkout · {quote.totalItemsCount} {quote.totalItemsCount === 1 ? 'item' : 'items'} · {formatNaira(displayedGrandTotal)}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CartDrawer;
