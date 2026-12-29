import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  Heart,
  MapPin,
  ShoppingBag,
  Star,
  Truck,
  X,
} from 'lucide-react';
import type {
  AccessoryItem,
  DeviceListing,
  ProductVariation,
  VendorStorefront,
} from '../../types/marketplace';
import type { CampaignDto } from '../../utils/apiClient';
import { formatNaira } from '../../utils/marketplace';
import { getListingVendorState, getShortStateLabel } from '../../utils/nigerianStates';
import {
  applyVariantAxisSelection,
  getEffectiveListingVariations,
  getInitialVariantSelection,
  resolveCategoryVariantSelection,
  resolveColorHex,
  type VariantAxisKey,
  type VariantSelectionState,
} from '../../utils/productConfig';
import { formatCustomerConditionLabel } from '../../utils/deviceSpecs';
import {
  createQuickViewRequestGuard,
  extractQuickViewSpecs,
  formatQuickViewConditionLabel,
  getQuickViewEligibilityError,
  getQuickViewFulfilmentInfo,
  resolveQuickViewCampaign,
  trackQuickViewEvent,
} from '../../utils/quickView';
import { SmartImage } from '../common/SmartImage';

interface ProductQuickViewModalProps {
  listing: DeviceListing | null;
  isOpen: boolean;
  entrySource?: string;
  vendors?: VendorStorefront[];
  activeCampaigns?: CampaignDto[];
  isSaved?: boolean;
  onClose: () => void;
  onViewDetails: (listing: DeviceListing) => void;
  onAddToCart: (
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation
  ) => void;
  onToggleSave?: (id: string) => void;
  onViewVendorStorefront?: (vendorId: string) => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ProductQuickViewModal: React.FC<ProductQuickViewModalProps> = ({
  listing,
  isOpen,
  entrySource = 'marketplace',
  vendors = [],
  activeCampaigns = [],
  isSaved = false,
  onClose,
  onViewDetails,
  onAddToCart,
  onToggleSave,
  onViewVendorStorefront,
  returnFocusRef,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const requestGuardRef = useRef(createQuickViewRequestGuard());
  const openedListingIdRef = useRef<string | null>(null);
  const closeHandlerRef = useRef<() => void>(() => {});

  const [variantSelection, setVariantSelection] = useState<VariantSelectionState>({});
  const [variantNotice, setVariantNotice] = useState<string | null>(null);
  const [imageIndex, setImageIndex] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [justAdded, setJustAdded] = useState(false);
  const [authoritativeStockOverride, setAuthoritativeStockOverride] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const vendor = useMemo(
    () => (listing ? vendors.find((v) => v.id === listing.sellerId) || null : null),
    [listing, vendors]
  );

  const eligibilityError = useMemo(
    () => (isOpen ? getQuickViewEligibilityError(listing, vendor) : null),
    [isOpen, listing, vendor]
  );

  const effectiveVariations = useMemo(
    () => (listing ? getEffectiveListingVariations(listing) : []),
    [listing]
  );

  // Reset modal state cleanly when opening or switching products
  useEffect(() => {
    if (!isOpen || !listing) {
      requestGuardRef.current.cancel();
      openedListingIdRef.current = null;
      return;
    }

    const vars = getEffectiveListingVariations(listing);
    setVariantSelection(vars.length > 0 ? getInitialVariantSelection(listing, vars) : {});
    setVariantNotice(null);
    setImageIndex(0);
    setJustAdded(false);
    setStatusMessage('');
    setAuthoritativeStockOverride(null);
    setRefreshError(null);

    const fulfilment = getQuickViewFulfilmentInfo(listing, null);
    const campaign = resolveQuickViewCampaign(listing, activeCampaigns);

    if (openedListingIdRef.current !== listing.id) {
      openedListingIdRef.current = listing.id;
      trackQuickViewEvent({
        event: 'quick_view_opened',
        listingId: listing.id,
        category: listing.category,
        fulfilmentType: fulfilment.type,
        deviceType: String(listing.conditionType || listing.condition || 'unknown'),
        campaignSource: campaign?.source || null,
        entrySource,
      });

      if (!eligibilityError) {
        trackQuickViewEvent({
          event: 'quick_view_product_viewed',
          listingId: listing.id,
          category: listing.category,
          fulfilmentType: fulfilment.type,
          deviceType: String(listing.conditionType || listing.condition || 'unknown'),
          campaignSource: campaign?.source || null,
          entrySource,
        });
      } else {
        trackQuickViewEvent({
          event: 'quick_view_load_failure',
          listingId: listing.id,
          category: listing.category,
          fulfilmentType: fulfilment.type,
          errorReason: eligibilityError,
          entrySource,
        });
      }
    }
  }, [isOpen, listing, activeCampaigns, entrySource, eligibilityError]);

  // Race-safe optional refresh of public units for ready-stock listings
  useEffect(() => {
    if (!isOpen || !listing || eligibilityError) return;
    const baseFulfilment = getQuickViewFulfilmentInfo(listing, null);
    if (baseFulfilment.isPreorder) {
      setIsRefreshing(false);
      return;
    }

    const { seq, signal } = requestGuardRef.current.begin();
    setIsRefreshing(true);
    setRefreshError(null);

    fetch(`/api/listings/${encodeURIComponent(listing.id)}/units`, {
      signal,
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!requestGuardRef.current.isCurrent(seq)) return;
        if (res.status === 404) {
          setRefreshError('This listing is no longer available.');
          trackQuickViewEvent({
            event: 'quick_view_load_failure',
            listingId: listing.id,
            category: listing.category,
            fulfilmentType: baseFulfilment.type,
            errorReason: 'http_404',
            entrySource,
          });
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { units?: Array<{ unitStatus?: string }> };
        if (!requestGuardRef.current.isCurrent(seq)) return;
        if (Array.isArray(data.units) && data.units.length > 0) {
          const availableCount = data.units.filter(
            (u) => !u.unitStatus || u.unitStatus === 'available'
          ).length;
          setAuthoritativeStockOverride(availableCount);
        }
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!requestGuardRef.current.isCurrent(seq)) return;
        // Fall back silently to already-loaded listing snapshot when offline/unreachable
      })
      .finally(() => {
        if (requestGuardRef.current.isCurrent(seq)) {
          setIsRefreshing(false);
        }
      });

    return () => {
      requestGuardRef.current.cancel();
    };
  }, [isOpen, listing, eligibilityError, entrySource, refreshNonce]);

  // Body scroll lock, initial focus, Escape handler, focus trap, and focus restoration
  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 10);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeHandlerRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (returnFocusRef?.current) {
        try {
          returnFocusRef.current.focus();
        } catch {
          // ignore if trigger unmounted
        }
      }
    };
  }, [isOpen]);

  const variantState = useMemo(() => {
    if (!listing || effectiveVariations.length === 0) return null;
    return resolveCategoryVariantSelection(listing, effectiveVariations, variantSelection);
  }, [listing, effectiveVariations, variantSelection]);

  const selectedVariation = variantState?.matchedVariation || null;

  const fulfilmentInfo = useMemo(() => {
    if (!listing) return null;
    const base = getQuickViewFulfilmentInfo(listing, selectedVariation);
    if (
      !base.isPreorder &&
      !selectedVariation &&
      typeof authoritativeStockOverride === 'number'
    ) {
      return {
        ...base,
        availableStock: authoritativeStockOverride,
        stockSummaryLabel:
          authoritativeStockOverride <= 0
            ? 'Currently out of stock'
            : authoritativeStockOverride === 1
            ? '1 unit ready to ship'
            : `${authoritativeStockOverride} units ready to ship`,
      };
    }
    return base;
  }, [listing, selectedVariation, authoritativeStockOverride]);

  const activeCampaign = useMemo(
    () => (listing ? resolveQuickViewCampaign(listing, activeCampaigns) : null),
    [listing, activeCampaigns]
  );

  const galleryImages = useMemo(() => {
    if (!listing) return [];
    const candidates: string[] = [];
    const pushUnique = (url?: string | null) => {
      const clean = typeof url === 'string' ? url.trim() : '';
      if (!clean) return;
      if (!candidates.includes(clean)) candidates.push(clean);
    };
    variantState?.gallery?.images?.forEach(pushUnique);
    selectedVariation?.images?.forEach(pushUnique);
    listing.images?.forEach(pushUnique);
    if (listing.image) pushUnique(listing.image);
    return candidates;
  }, [listing, variantState, selectedVariation]);

  const safeImageIndex =
    galleryImages.length > 0 ? Math.min(Math.max(0, imageIndex), galleryImages.length - 1) : 0;
  const activeImage = galleryImages[safeImageIndex] || '';

  const specs = useMemo(() => {
    if (!listing || !fulfilmentInfo) return [];
    return extractQuickViewSpecs(listing, selectedVariation, {
      isPreorderNotYetInspected: fulfilmentInfo.isNotYetInspected,
    });
  }, [listing, selectedVariation, fulfilmentInfo]);

  if (!isOpen || !listing) return null;

  const activePrice = selectedVariation?.price ?? listing.price;
  const rawOriginalPrice = selectedVariation?.originalPrice ?? listing.originalPrice ?? listing.originalEstimatedPrice;
  const showStrikethrough =
    typeof rawOriginalPrice === 'number' &&
    Number.isFinite(rawOriginalPrice) &&
    rawOriginalPrice > activePrice;

  const conditionLabel = formatQuickViewConditionLabel(
    listing,
    selectedVariation,
    Boolean(fulfilmentInfo?.isNotYetInspected)
  );

  const vendorLocation = getShortStateLabel(getListingVendorState(listing, vendors));
  const hasGenuineRating =
    typeof listing.sellerRating === 'number' &&
    Number.isFinite(listing.sellerRating) &&
    listing.sellerRating > 0;

  const isOutOfStock =
    fulfilmentInfo && !fulfilmentInfo.isPreorder
      ? (fulfilmentInfo.availableStock ?? 0) <= 0
      : false;
  const canAddToCart =
    !eligibilityError &&
    !refreshError &&
    !isOutOfStock &&
    (variantState ? variantState.isSelectionComplete : true);

  function handleClose() {
    if (listing) {
      trackQuickViewEvent({
        event: 'quick_view_closed',
        listingId: listing.id,
        category: listing.category,
        fulfilmentType: fulfilmentInfo?.type || 'ready_stock',
        campaignSource: activeCampaign?.source || null,
        entrySource,
      });
    }
    requestGuardRef.current.cancel();
    onClose();
  }
  closeHandlerRef.current = handleClose;

  const handleVariantPick = (axisKey: VariantAxisKey, value: string) => {
    if (!listing || effectiveVariations.length === 0) return;
    const result = applyVariantAxisSelection(
      listing,
      effectiveVariations,
      variantSelection,
      axisKey,
      value
    );
    setVariantSelection(result.selection);
    setVariantNotice(result.notice || null);
    setImageIndex(0);
    setJustAdded(false);

    const nextResolved = resolveCategoryVariantSelection(
      listing,
      effectiveVariations,
      result.selection
    );
    const nextFulfilment = getQuickViewFulfilmentInfo(listing, nextResolved.matchedVariation);
    trackQuickViewEvent({
      event: 'quick_view_variant_selected',
      listingId: listing.id,
      category: listing.category,
      fulfilmentType: nextFulfilment.type,
      variantId: nextResolved.matchedVariation?.id || null,
      campaignSource: activeCampaign?.source || null,
      entrySource,
    });
  };

  const handleAddToCartClick = () => {
    if (!canAddToCart) return;
    trackQuickViewEvent({
      event: 'quick_view_add_to_cart',
      listingId: listing.id,
      category: listing.category,
      fulfilmentType: fulfilmentInfo?.type || 'ready_stock',
      variantId: selectedVariation?.id || null,
      campaignSource: activeCampaign?.source || null,
      entrySource,
    });
    setJustAdded(true);
    setStatusMessage(`${listing.title} added to cart.`);
    onAddToCart(listing, undefined, selectedVariation || undefined);
    onClose();
  };

  const handleWishlistClick = () => {
    if (!onToggleSave) return;
    trackQuickViewEvent({
      event: 'quick_view_add_to_wishlist',
      listingId: listing.id,
      category: listing.category,
      fulfilmentType: fulfilmentInfo?.type || 'ready_stock',
      variantId: selectedVariation?.id || null,
      campaignSource: activeCampaign?.source || null,
      entrySource,
    });
    setStatusMessage(
      isSaved ? `${listing.title} removed from saved items.` : `${listing.title} saved.`
    );
    onToggleSave(listing.id);
  };

  const handleViewFullDetailsClick = () => {
    trackQuickViewEvent({
      event: 'quick_view_view_full_details',
      listingId: listing.id,
      category: listing.category,
      fulfilmentType: fulfilmentInfo?.type || 'ready_stock',
      variantId: selectedVariation?.id || null,
      campaignSource: activeCampaign?.source || null,
      entrySource,
    });
    requestGuardRef.current.cancel();
    onClose();
    onViewDetails(listing);
  };

  const unavailableMessage = eligibilityError || refreshError;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-[#211B2B]/55 backdrop-blur-[2px] p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-view-title"
      aria-describedby="quick-view-desc"
      data-testid="quick-view-modal"
      onClick={handleClose}
    >
      <div
        ref={dialogRef}
        className="w-full md:max-w-[840px] max-h-[90dvh] md:max-h-[90vh] flex flex-col bg-white rounded-t-3xl md:rounded-3xl shadow-2xl border border-[#EAE6F0] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-[#D0BCFC]" />
        </div>

        {/* Compact modal header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-2.5 border-b border-[#EAE6F0] shrink-0">
          <span
            id="quick-view-desc"
            className="text-[11px] font-medium text-[#716B7B] truncate pr-2"
          >
            Quick preview · {listing.brand}
          </span>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={handleClose}
            aria-label="Close quick view"
            data-testid="quick-view-close"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#4A4356] hover:bg-[#F5F0FF] hover:text-[#30102F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {unavailableMessage ? (
          <div
            data-testid="quick-view-error"
            className="p-8 sm:p-10 flex flex-col items-center text-center gap-3"
          >
            <div className="w-11 h-11 rounded-2xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-center text-[#5B37B7]">
              <AlertCircle className="w-5 h-5" />
            </div>
            <h2 id="quick-view-title" className="text-base font-semibold text-[#24212B]">
              {unavailableMessage}
            </h2>
            <p className="text-xs text-[#716B7B] max-w-sm">
              Explore other verified devices or retry checking live availability.
            </p>
            <div className="flex items-center gap-2.5 pt-2">
              {refreshError && !eligibilityError && (
                <button
                  type="button"
                  onClick={() => setRefreshNonce((n) => n + 1)}
                  className="px-4 py-2 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F] text-xs font-semibold hover:bg-[#E9DFFF]"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl bg-[#A981FF] text-white text-xs font-semibold hover:bg-[#9366FA]"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-y-auto flex-1 overscroll-contain">
              <div className="grid grid-cols-1 md:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)] gap-0">
                {/* Left Column: Lightweight Image Gallery */}
                <div className="p-3.5 sm:p-5 bg-[#FAF8F4]/70 border-b md:border-b-0 md:border-r border-[#EAE6F0] flex flex-col gap-2.5">
                  <div className="relative h-48 sm:h-56 md:h-auto md:aspect-square bg-[#F7F6FA] rounded-2xl border border-[#EAE6F0] flex items-center justify-center overflow-hidden">
                    <SmartImage
                      src={activeImage}
                      alt={listing.title}
                      category={listing.category}
                      className="w-full h-full object-cover object-center"
                    />

                    {galleryImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setImageIndex((prev) =>
                              prev === 0 ? galleryImages.length - 1 : prev - 1
                            )
                          }
                          aria-label="Previous product photo"
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 border border-[#EAE6F0] text-[#24212B] flex items-center justify-center shadow-sm hover:border-[#A981FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setImageIndex((prev) => (prev + 1) % galleryImages.length)
                          }
                          aria-label="Next product photo"
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 border border-[#EAE6F0] text-[#24212B] flex items-center justify-center shadow-sm hover:border-[#A981FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {/* Photo disclosure label */}
                    {fulfilmentInfo?.photoKindLabel && (
                      <span
                        data-testid="quick-view-photo-kind"
                        className={`absolute bottom-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                          fulfilmentInfo.isPreorder && fulfilmentInfo.photoKind !== 'actual_unit'
                            ? 'bg-[#30102F]/90 text-white border-[#A981FF]/60'
                            : 'bg-white/95 text-[#4A4356] border-[#EAE6F0]'
                        }`}
                      >
                        {fulfilmentInfo.photoKindLabel}
                      </span>
                    )}
                  </div>

                  {/* Thumbnail strip */}
                  {galleryImages.length > 1 && (
                    <div
                      className="flex items-center gap-2 overflow-x-auto pb-0.5"
                      role="group"
                      aria-label="Product thumbnails"
                    >
                      {galleryImages.slice(0, 5).map((imgUrl, idx) => (
                        <button
                          key={`${imgUrl}-${idx}`}
                          type="button"
                          onClick={() => setImageIndex(idx)}
                          aria-label={`View photo ${idx + 1}`}
                          aria-pressed={idx === safeImageIndex}
                          className={`w-12 h-12 rounded-xl bg-white border p-1 shrink-0 overflow-hidden transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF] ${
                            idx === safeImageIndex
                              ? 'border-[#A981FF] ring-1 ring-[#A981FF]'
                              : 'border-[#EAE6F0] hover:border-[#B796FE]'
                          }`}
                        >
                          <SmartImage
                            src={imgUrl}
                            alt={`${listing.title} thumbnail ${idx + 1}`}
                            category={listing.category}
                            className="w-full h-full object-contain"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right Column: Essential Decision Details */}
                <div className="p-4 sm:p-5 space-y-3">
                  {/* Fulfilment + Condition + Active Campaign */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {fulfilmentInfo?.isPreorder ? (
                        <span
                          data-testid="quick-view-fulfilment-badge"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#30102F] text-white text-[10px] font-semibold tracking-wide"
                        >
                          <Globe className="w-3 h-3 text-[#D0BCFC]" aria-hidden="true" />
                          PRE-ORDER
                        </span>
                      ) : (
                        <span
                          data-testid="quick-view-fulfilment-badge"
                          className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0] text-[10px] font-semibold tracking-wide"
                        >
                          READY FOR DELIVERY
                        </span>
                      )}
                      {activeCampaign && (
                        <span
                          data-testid="quick-view-campaign-badge"
                          className="text-[11px] font-semibold text-[#5B37B7]"
                        >
                          {activeCampaign.badgeLabel}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#716B7B]">
                      <span>{listing.brand}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#4A4356]">{conditionLabel}</span>
                    </div>

                    <h2
                      id="quick-view-title"
                      className="text-lg sm:text-[19px] font-semibold text-[#24212B] leading-snug"
                    >
                      {listing.title}
                    </h2>
                  </div>

                  {/* Price */}
                  <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
                    <span
                      data-testid="quick-view-price"
                      className="text-xl sm:text-2xl font-bold text-[#24212B]"
                    >
                      {formatNaira(activePrice)}
                    </span>
                    {showStrikethrough && (
                      <span className="text-sm text-[#716B7B] line-through">
                        {formatNaira(rawOriginalPrice!)}
                      </span>
                    )}
                    {activeCampaign?.discountLabel && (
                      <span className="text-xs font-medium text-[#5B37B7]">
                        · {activeCampaign.discountLabel}
                      </span>
                    )}
                  </div>

                  {/* Privacy-safe Vendor Identity */}
                  <div
                    data-testid="quick-view-vendor-row"
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-y border-[#EAE6F0] text-xs"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {listing.sellerVerified && (
                        <BadgeCheck
                          className="w-4 h-4 text-[#7E4EF2] shrink-0"
                          aria-label="Verified vendor"
                        />
                      )}
                      {onViewVendorStorefront ? (
                        <button
                          type="button"
                          onClick={() => {
                            requestGuardRef.current.cancel();
                            onClose();
                            onViewVendorStorefront(listing.sellerId);
                          }}
                          className="font-semibold text-[#24212B] hover:text-[#7E4EF2] hover:underline truncate"
                        >
                          {listing.sellerName}
                        </button>
                      ) : (
                        <span className="font-semibold text-[#24212B] truncate">
                          {listing.sellerName}
                        </span>
                      )}
                      {hasGenuineRating && (
                        <span className="inline-flex items-center gap-0.5 text-[#24212B] font-semibold tabular-nums shrink-0">
                          <Star
                            className="w-3 h-3 fill-[#F59E0B] text-[#F59E0B]"
                            aria-hidden="true"
                          />
                          {listing.sellerRating.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[#716B7B] shrink-0">
                      <MapPin className="w-3 h-3" aria-hidden="true" />
                      {vendorLocation}
                    </span>
                  </div>

                  {/* Fulfilment-specific Summary */}
                  {fulfilmentInfo?.isPreorder ? (
                    <div
                      data-testid="quick-view-preorder-summary"
                      className="rounded-2xl bg-[#FAF8FF] border border-[#D0BCFC] p-3 space-y-1.5 text-xs text-[#24212B]"
                    >
                      <div className="flex items-start gap-2">
                        <Clock className="w-3.5 h-3.5 text-[#5B37B7] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-semibold text-[#30102F]">
                            {fulfilmentInfo.sourcingStatusLabel}
                          </p>
                          <p className="text-[#4A4356]">
                            {fulfilmentInfo.sourcingCountry
                              ? `Sourced from ${fulfilmentInfo.sourcingCountry}`
                              : 'International sourcing order'}
                            {fulfilmentInfo.deliveryEstimateLabel
                              ? ` · ${fulfilmentInfo.deliveryEstimateLabel}`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <p className="text-[11px] text-[#5B5268] leading-snug">
                        {fulfilmentInfo.deliveryEstimateNotice}
                      </p>
                      {fulfilmentInfo.conditionExpectation && (
                        <p className="text-[11px] text-[#4A4356] leading-snug">
                          Expected condition: {fulfilmentInfo.conditionExpectation}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div
                      data-testid="quick-view-ready-summary"
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4A4356]"
                    >
                      <span
                        className={`font-semibold whitespace-nowrap ${
                          isOutOfStock ? 'text-[#C53030]' : 'text-[#238653]'
                        }`}
                      >
                        {fulfilmentInfo?.stockSummaryLabel}
                      </span>
                      {isRefreshing && (
                        <span className="text-[11px] text-[#716B7B] whitespace-nowrap">
                          Updating availability…
                        </span>
                      )}
                      {fulfilmentInfo?.deliveryFeeLabel && (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Truck className="w-3 h-3 text-[#716B7B] shrink-0" aria-hidden="true" />
                          {fulfilmentInfo.deliveryFeeLabel}
                        </span>
                      )}
                      {fulfilmentInfo?.warrantyLabel && (
                        <span className="whitespace-nowrap">
                          {fulfilmentInfo.warrantyLabel.replace('vendor warranty', 'warranty')}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Lightweight Variant Selector (only when listing has variations) */}
                  {variantState && variantState.axes.length > 0 && (
                    <div className="space-y-3" data-testid="quick-view-variants">
                      {variantState.axes.map((axis) => (
                        <div key={axis.key} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#4A4356]">{axis.shortLabel}</span>
                            <span className="font-semibold text-[#24212B]">
                              {axis.key === 'grade' && axis.selectedValue
                                ? formatCustomerConditionLabel(axis.selectedValue)
                                : axis.selectedValue || 'Select'}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {axis.options.map((opt) => {
                              const isSelected = Boolean(
                                axis.selectedValue &&
                                  opt.value.toLowerCase() === axis.selectedValue.toLowerCase()
                              );
                              const isColor = axis.key === 'color';
                              const isDisabled =
                                !opt.existsInPriorSelection && !isSelected && opt.totalStockAnywhere <= 0;
                              return (
                                <button
                                  key={`${axis.key}-${opt.value}`}
                                  type="button"
                                  disabled={isDisabled}
                                  onClick={() => handleVariantPick(axis.key, opt.value)}
                                  aria-pressed={isSelected}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF] disabled:opacity-40 disabled:cursor-not-allowed ${
                                    isSelected
                                      ? 'bg-[#F5F0FF] border-[#A981FF] text-[#30102F]'
                                      : opt.isAvailable
                                      ? 'bg-white border-[#EAE6F0] text-[#4A4356] hover:border-[#B796FE]'
                                      : 'bg-[#FAF8F4] border-dashed border-[#D0BCFC] text-[#716B7B]'
                                  }`}
                                >
                                  {isColor && (
                                    <span
                                      className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                                      style={{ backgroundColor: opt.hex || resolveColorHex(opt.value) }}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>
                                    {axis.key === 'grade'
                                      ? formatCustomerConditionLabel(opt.value)
                                      : opt.displayLabel}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                      {variantNotice && (
                        <p className="text-[11px] text-[#5B37B7]">{variantNotice}</p>
                      )}
                    </div>
                  )}

                  {/* 4–6 Category-Relevant Specs (Clean Unboxed Hairline Grid) */}
                  {specs.length > 0 && (
                    <div className="space-y-2" data-testid="quick-view-specs">
                      <h3 className="text-xs font-semibold text-[#24212B]">Key specifications</h3>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                        {specs.map((spec) => (
                          <div
                            key={spec.label}
                            className="border-b border-[#F1EDF6] pb-1.5 min-w-0"
                          >
                            <dt className="text-[11px] text-[#716B7B]">{spec.label}</dt>
                            <dd className="font-medium text-[#24212B] truncate" title={spec.value}>
                              {spec.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Sticky Bottom Action Bar (3 Essential Actions Only, Safe-Area Aware) */}
            <div className="shrink-0 px-4 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] bg-white border-t border-[#EAE6F0] flex flex-wrap sm:flex-nowrap items-center gap-2.5">
              {onToggleSave && (
                <button
                  type="button"
                  onClick={handleWishlistClick}
                  aria-label={isSaved ? `Remove ${listing.title} from saved` : `Save ${listing.title}`}
                  aria-pressed={isSaved}
                  data-testid="quick-view-save-btn"
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF] ${
                    isSaved
                      ? 'bg-[#F5F0FF] border-[#A981FF] text-[#7E4EF2]'
                      : 'bg-white border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF] hover:text-[#7E4EF2]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                </button>
              )}

              <button
                type="button"
                onClick={handleAddToCartClick}
                disabled={!canAddToCart}
                data-testid="quick-view-add-to-cart"
                className="flex-1 min-w-[140px] h-11 px-4 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] disabled:bg-[#EAE6F0] disabled:text-[#716B7B] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#30102F]"
              >
                {justAdded ? (
                  <>
                    <Check className="w-4 h-4" />
                    Added to Cart
                  </>
                ) : isOutOfStock ? (
                  'Out of Stock'
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    {fulfilmentInfo?.isPreorder ? 'Pre-order Now' : 'Add to Cart'}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleViewFullDetailsClick}
                data-testid="quick-view-full-details"
                className="w-full sm:w-auto h-10 sm:h-11 px-4 rounded-xl border border-[#D0BCFC] bg-[#FAF8FF] hover:bg-[#F1E9FF] text-[#30102F] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
              >
                View full details
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {statusMessage}
        </div>
      </div>
    </div>
  );
};

export default ProductQuickViewModal;
