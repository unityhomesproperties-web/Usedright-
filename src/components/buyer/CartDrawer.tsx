import React from 'react';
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
import { SmartImage } from '../common/SmartImage';
import {
  ProtectedBag3DIcon,
  ProtectionShield3DIcon,
  VendorStore3DIcon,
} from '../common/UrPlug3DIcons';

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
  if (!isOpen) return null;

  const quote = calculateMultiVendorCheckoutQuote({
    cartItems: items,
    deliveryMethod: 'usedright_delivery',
    listings,
    vendors,
    starterPacks,
    feeConfig,
    deliveryConfig,
  });

  const feePctText = `${(quote.customerFeeRate * 100).toFixed(1).replace(/\.0$/, '')}%`;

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
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
    >
      <div className="w-full max-w-md bg-white h-full max-h-[100dvh] shadow-2xl flex flex-col justify-between overscroll-contain">
        <div className="p-4 sm:p-5 border-b border-[#EAE6F0] flex items-center justify-between bg-[#FAF9FC]">
          <div className="flex items-center gap-2.5">
            <ProtectedBag3DIcon className="w-7 h-7 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">
                Protected Cart ({quote.totalItemsCount})
              </h2>
              {quote.vendorCount > 1 && (
                <p className="text-[11px] text-[#716B7B]">
                  Multi-vendor order across {quote.vendorCount} verified merchants
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="p-2 rounded-lg text-[#716B7B] hover:bg-white transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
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
            quote.vendorGroups.map((group) => (
              <div
                key={group.vendorId}
                className="rounded-2xl border border-[#EAE6F0] bg-[#FAF9FC] overflow-hidden"
              >
                <div className="px-3.5 py-2.5 bg-white border-b border-[#EAE6F0] flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#211B2B] min-w-0">
                    <VendorStore3DIcon className="w-5 h-5 shrink-0" />
                    <span className="truncate">{group.vendorName}</span>
                  </div>
                  <span className="text-[11px] text-[#716B7B] shrink-0">
                    Fixed Delivery: {formatNaira(group.vendorDeliveryFee)}
                  </span>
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
                            <h3 className="text-xs font-semibold text-[#211B2B] line-clamp-2">
                              {qItem.starterPackTitle || qItem.listing.title}
                            </h3>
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
                            <div className="text-[11px] text-[#4A4356] truncate">
                              {variationSummaryText}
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
                                  + {acc.name} ({formatNaira(acc.price)})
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
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="p-4 sm:p-5 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-[#EAE6F0] bg-white space-y-3 shadow-[0_-4px_16px_rgba(33,27,43,0.05)]">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-[#716B7B]">
                <span>Product Subtotal</span>
                <span className="text-[#211B2B] font-medium tabular-nums">
                  {formatNaira(quote.subtotal)}
                </span>
              </div>
              <div className="flex justify-between items-center text-[#716B7B]">
                <span className="inline-flex items-center gap-1">
                  <span>Service fee ({feePctText})</span>
                  {onOpenFeeInfo && (
                    <button
                      type="button"
                      onClick={onOpenFeeInfo}
                      aria-label="Service fee details"
                      className="text-[#A981FF] hover:text-[#7E4EF2]"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
                <span className="text-[#211B2B] font-medium tabular-nums">
                  {formatNaira(quote.customer_platform_service_fee)}
                </span>
              </div>
              <div className="flex justify-between text-[#716B7B]">
                <span>
                  {quote.deliveryCapApplied && quote.deliverySubsidyTotal > 0
                    ? `Vendor-Managed Delivery (₦5,000 cap · ${formatNaira(quote.deliverySubsidyTotal)} subsidized)`
                    : `Vendor-Managed Delivery (${formatNaira(quote.fixedDeliveryFeePerVendor)} × ${quote.vendorCount} ${
                        quote.vendorCount === 1 ? 'vendor' : 'vendors'
                      })`}
                </span>
                <span className="text-[#211B2B] font-medium tabular-nums">
                  {formatNaira(quote.deliveryFeeTotal)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-[#211B2B] pt-2 border-t border-[#EAE6F0]">
                <span>Total</span>
                <span data-testid="cart-total-amount" className="tabular-nums">
                  {formatNaira(quote.totalAmount)}
                </span>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] flex items-center gap-2.5">
              <ProtectionShield3DIcon className="w-6 h-6 shrink-0" />
              <span>
                In-Store Pickup is {formatNaira(0)} delivery fee. Select delivery or pickup at checkout.
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onProceedToCheckout}
                data-testid="cart-proceed-checkout"
                className="w-full py-3 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-sm font-semibold flex items-center justify-center gap-2 min-h-[46px] tabular-nums"
              >
                <span>
                  Checkout · {quote.totalItemsCount} {quote.totalItemsCount === 1 ? 'item' : 'items'} · {formatNaira(quote.totalAmount)}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CartDrawer;
