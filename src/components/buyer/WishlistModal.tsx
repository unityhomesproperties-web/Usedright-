import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Heart,
  RefreshCw,
  ShoppingCart,
  Store,
  Trash2,
  TrendingDown,
  X,
} from 'lucide-react';
import {
  DemoRole,
  DeviceListing,
  VendorStorefront,
  WishlistItemRecord,
} from '../../types/marketplace';
import { formatNaira } from '../../utils/marketplace';
import { getShortStateLabel } from '../../utils/nigerianStates';
import { SmartImage } from '../common/SmartImage';

interface WishlistModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentRole: DemoRole;
  savedItemIds: string[];
  wishlistItems?: WishlistItemRecord[];
  listings: DeviceListing[];
  vendors?: VendorStorefront[];
  followedVendorIds?: string[];
  onToggleSave: (listingId: string) => void;
  onUpdatePrefs?: (
    listingId: string,
    prefs: {
      priceDropAlertEnabled?: boolean;
      restockAlertEnabled?: boolean;
      targetPriceNaira?: number | null;
    }
  ) => void;
  onAddToCart: (listing: DeviceListing) => void;
  onViewDetails: (listing: DeviceListing) => void;
  onViewVendorStorefront?: (vendorId: string) => void;
  onToggleFollowVendor?: (vendorId: string) => void;
  onRefreshAlerts?: () => Promise<void> | void;
  onOpenAuthModal: (mode?: 'login' | 'register', contextMessage?: string) => void;
}

export const WishlistModal: React.FC<WishlistModalProps> = ({
  isOpen,
  onClose,
  currentRole,
  savedItemIds,
  wishlistItems = [],
  listings,
  vendors = [],
  followedVendorIds = [],
  onToggleSave,
  onAddToCart,
  onViewDetails,
  onViewVendorStorefront,
  onToggleFollowVendor,
  onRefreshAlerts,
}) => {
  const [activeTab, setActiveTab] = useState<'devices' | 'stores'>('devices');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const wishlistByListingId = useMemo(
    () => new Map(wishlistItems.map((item) => [item.listingId, item])),
    [wishlistItems]
  );

  const savedListings = useMemo(() => {
    const map = new Map(listings.map((l) => [l.id, l]));
    return savedItemIds.map((id) => map.get(id)).filter((item): item is DeviceListing => Boolean(item));
  }, [listings, savedItemIds]);

  const followedVendors = useMemo(
    () => vendors.filter((v) => followedVendorIds.includes(v.id)),
    [vendors, followedVendorIds]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleManualSweep = async () => {
    if (!onRefreshAlerts) return;
    setIsRefreshing(true);
    try {
      await onRefreshAlerts();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Saved Devices and Watchlist"
      className="fixed inset-0 z-50 bg-[#211B2B]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="bg-[#FAF8F4] w-full sm:max-w-2xl max-h-[90vh] sm:rounded-2xl rounded-t-2xl border border-[#EAE6F0] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-white px-5 py-4 border-b border-[#EAE6F0] flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#F5F0FF] text-[#A981FF] flex items-center justify-center">
                <Heart className="w-4 h-4 fill-[#A981FF]" />
              </span>
              <h2 className="text-base sm:text-lg font-semibold text-[#211B2B]">
                Saved Devices &amp; Watchlist
              </h2>
            </div>
            <p className="text-xs text-[#716B7B]">
              Keep track of devices and verified Nigerian stores you want to revisit.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {currentRole !== 'visitor' && onRefreshAlerts && (
              <button
                type="button"
                onClick={handleManualSweep}
                disabled={isRefreshing}
                data-testid="wishlist-check-alerts-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#211B2B] min-h-[40px] disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#A981FF] ${isRefreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close saved watchlist"
              data-testid="wishlist-close-btn"
              className="p-2 rounded-xl border border-[#EAE6F0] bg-white hover:bg-[#FAF9FC] text-[#4A4356] min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="bg-white px-5 py-3 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-[#FAF8F4] p-1 border border-[#EAE6F0]">
            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              data-testid="wishlist-tab-devices"
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors tabular-nums ${
                activeTab === 'devices'
                  ? 'bg-white text-[#211B2B] shadow-xs border border-[#EAE6F0]'
                  : 'text-[#716B7B] hover:text-[#211B2B]'
              }`}
            >
              Devices ({savedListings.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stores')}
              data-testid="wishlist-tab-stores"
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors tabular-nums ${
                activeTab === 'stores'
                  ? 'bg-white text-[#211B2B] shadow-xs border border-[#EAE6F0]'
                  : 'text-[#716B7B] hover:text-[#211B2B]'
              }`}
            >
              Followed Stores ({followedVendors.length})
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {activeTab === 'devices' ? (
            savedListings.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 text-center space-y-2">
                <Heart className="w-8 h-8 text-[#D0BCFC] mx-auto" />
                <div className="text-sm font-semibold text-[#211B2B]">No saved devices yet</div>
                <p className="text-xs text-[#716B7B] max-w-sm mx-auto">
                  Tap the heart icon on any device card or product page to track price drops, target deals, and back-in-stock updates.
                </p>
              </div>
            ) : (
              savedListings.map((listing) => {
                const record = wishlistByListingId.get(listing.id);
                const stock = Math.max(0, Number(listing.stockQuantity ?? 0));
                const isSoldOut = stock <= 0 || listing.status === 'Sold' || listing.status !== 'Active';
                const savedPrice = record?.savedPriceNaira ?? listing.price;
                const savingsNaira = savedPrice > listing.price ? savedPrice - listing.price : 0;
                const savingsPercent =
                  savingsNaira > 0 && savedPrice > 0
                    ? Math.round((savingsNaira / savedPrice) * 100)
                    : 0;

                return (
                  <div
                    key={listing.id}
                    data-testid={`wishlist-item-${listing.id}`}
                    className="bg-white rounded-2xl border border-[#EAE6F0] p-4 space-y-3"
                  >
                    <div className="flex items-start gap-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          onViewDetails(listing);
                          onClose();
                        }}
                        className="shrink-0 rounded-xl overflow-hidden border border-[#EAE6F0]"
                      >
                        <SmartImage
                          src={listing.images[0]}
                          alt={listing.title}
                          category={listing.category}
                          className="w-20 h-20 object-cover"
                        />
                      </button>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onViewDetails(listing);
                              onClose();
                            }}
                            className="text-left text-sm font-semibold text-[#211B2B] hover:text-[#A981FF] line-clamp-2"
                          >
                            {listing.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleSave(listing.id)}
                            aria-label={`Remove ${listing.title} from wishlist`}
                            className="p-2 -m-1 rounded-lg text-[#716B7B] hover:text-[#C53030] hover:bg-[#FAF9FC] min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="text-[11px] text-[#716B7B]">
                          {listing.sellerName} · {getShortStateLabel(listing.sellerState || 'Lagos State')} · {listing.cosmeticGrade}
                        </div>

                        {/* Price & Status Row */}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 tabular-nums">
                          <span className="text-base font-semibold text-[#211B2B]">
                            {formatNaira(listing.price)}
                          </span>
                          {savingsNaira > 0 && (
                            <>
                              <span className="text-xs text-[#716B7B] line-through">
                                {formatNaira(savedPrice)}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F0F9F4] text-[#238653] border border-[#CBEAD8] text-[11px] font-semibold">
                                <TrendingDown className="w-3 h-3" />
                                Save {formatNaira(savingsNaira)} (-{savingsPercent}%)
                              </span>
                            </>
                          )}
                          {isSoldOut ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF9FC] text-[#716B7B] border border-[#EAE6F0] text-[11px] font-medium">
                              Out of Stock — Watching
                            </span>
                          ) : stock === 1 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF5F5] text-[#C53030] border border-[#FED7D7] text-[11px] font-medium">
                              Only 1 unit left
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F0F9F4] text-[#238653] border border-[#CBEAD8] text-[11px] font-medium">
                              {stock} in stock
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Action Row */}
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onViewDetails(listing);
                          onClose();
                        }}
                        className="px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#211B2B] min-h-[40px]"
                      >
                        View Device
                      </button>
                      <button
                        type="button"
                        disabled={isSoldOut}
                        onClick={() => {
                          onAddToCart(listing);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-45 text-white text-xs font-medium min-h-[40px]"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        {isSoldOut ? 'Out of Stock' : 'Add to Cart'}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : followedVendors.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 text-center space-y-2">
              <Store className="w-8 h-8 text-[#D0BCFC] mx-auto" />
              <div className="text-sm font-semibold text-[#211B2B]">No followed stores yet</div>
              <p className="text-xs text-[#716B7B] max-w-sm mx-auto">
                Follow vetted Nigerian vendors to receive instant notifications when they post fresh stock or storewide markdowns.
              </p>
            </div>
          ) : (
            followedVendors.map((vendor) => (
              <div
                key={vendor.id}
                className="bg-white rounded-2xl border border-[#EAE6F0] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-center shrink-0">
                    <Store className="w-5 h-5 text-[#A981FF]" />
                  </div>
                  <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#211B2B] flex items-center gap-1.5 truncate">
                      {vendor.name}
                      {vendor.verificationBadge && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#238653] shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      {getShortStateLabel(vendor.state || vendor.location)} · {vendor.completedOrders ?? 0} sales · {Number(vendor.rating ?? 0).toFixed(1)} rating
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onViewVendorStorefront && (
                    <button
                      type="button"
                      onClick={() => {
                        onViewVendorStorefront(vendor.id);
                        onClose();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-medium min-h-[40px]"
                    >
                      Visit Store
                    </button>
                  )}
                  {onToggleFollowVendor && (
                    <button
                      type="button"
                      onClick={() => onToggleFollowVendor(vendor.id)}
                      className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#C53030] text-xs font-medium text-[#716B7B] hover:text-[#C53030] min-h-[40px]"
                    >
                      Unfollow
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default WishlistModal;
