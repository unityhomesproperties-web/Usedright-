import React, { useMemo, useState } from 'react';
import { AlertTriangle, BadgeCheck, Clock, Eye, Globe, Heart, MapPin, Star } from 'lucide-react';
import {
  DeviceListing,
  ProductColorSwatch,
  VendorStorefront,
} from '../../types/marketplace';
import {
  getFrontCardFaultDisclosure,
  getNonDuplicatedCardStorage,
} from '../../utils/deviceCondition';
import { formatNaira } from '../../utils/marketplace';
import {
  getListingVendorState,
  getShortStateLabel,
} from '../../utils/nigerianStates';
import {
  getListingStartingPrice,
  isBodyReplacedListing,
  isCustomisedListing,
  resolveColorHex,
} from '../../utils/productConfig';
import type { CampaignDto } from '../../utils/apiClient';
import { SmartImage } from '../common/SmartImage';
import { formatCustomerConditionLabel } from '../../utils/deviceSpecs';
import { formatEstimatedDeliveryWindow, formatPreorderSourcingLabel } from '../../utils/preorderEngine';
import type { SameDayEstimateResult } from '../../utils/vendorAvailabilityEngine';
import { VendorAvailabilityBadge } from '../common/VendorAvailabilityBadge';
import { SculptedIconBadge } from '../common/SculptedIconBadge';

export interface ProductCardDeliveryQuote {
  listingId: string;
  configured?: boolean;
  authoritative?: boolean;
  destinationState?: string;
  deliveryEstimate?: {
    configured?: boolean;
    available?: boolean;
    totalDeliveryFeeNaira: number | null;
    isFree?: boolean;
    estimatedArrivalLabel?: string | null;
    etaLabel?: string | null;
    expectedDispatchLabel?: string | null;
  };
  sameDayEstimate?: SameDayEstimateResult | null;
  vendorAvailability?: any;
  preorderSourcingLabel?: string | null;
  estimatedDeliveredTotalNaira?: number | null;
}

interface ProductCardProps {
  listing: DeviceListing;
  vendors?: VendorStorefront[];
  activeCampaigns?: CampaignDto[];
  deliveryQuote?: ProductCardDeliveryQuote | null;
  onViewDetails: (listing: DeviceListing) => void;
  onQuickView?: (listing: DeviceListing, triggerEl?: HTMLElement | null) => void;
  onAddToCart?: (listing: DeviceListing) => void;
  isSaved?: boolean;
  onToggleSave?: (id: string) => void;
}

function buildSwatchesForListing(listing: DeviceListing): ProductColorSwatch[] {
  if (listing.colorSwatches && listing.colorSwatches.length > 0) {
    return listing.colorSwatches;
  }

  const seen = new Map<string, ProductColorSwatch>();
  const add = (name: string, image?: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (!seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), {
        name: clean,
        hex: resolveColorHex(clean),
        image: image || listing.images[0],
      });
    }
  };

  add(listing.color, listing.images[0]);
  listing.variations?.forEach((v) => add(v.color, v.images?.[0] || listing.images[0]));
  return Array.from(seen.values());
}

function formatCardTitle(
  listing: DeviceListing,
  swatches: ProductColorSwatch[],
  activeColor: string
): string {
  if (!activeColor || activeColor.toLowerCase() === listing.color.toLowerCase()) {
    return listing.title;
  }
  const baseColor = listing.color;
  if (baseColor && listing.title.toLowerCase().includes(baseColor.toLowerCase())) {
    const regex = new RegExp(baseColor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    return listing.title.replace(regex, activeColor);
  }
  for (const sw of swatches) {
    if (listing.title.toLowerCase().includes(sw.name.toLowerCase())) {
      const regex = new RegExp(sw.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      return listing.title.replace(regex, activeColor);
    }
  }
  return `${listing.title} (${activeColor})`;
}

function resolveCampaignBadgeForListing(
  listing: DeviceListing,
  activeCampaigns: CampaignDto[] = []
): string | undefined {
  const matches = activeCampaigns.filter((c) => {
    if (c.status !== 'active') return false;
    if (c.vendorId && c.vendorId !== listing.sellerId) return false;
    if (c.eligibleListingIds.length > 0) {
      return c.eligibleListingIds.includes(listing.id);
    }
    if (c.eligibleCategories.length > 0) {
      return c.eligibleCategories.includes(listing.category);
    }
    return true;
  });
  if (matches.length === 0) return undefined;
  const holiday = matches.find(
    (c) =>
      String(c.campaignType).toLowerCase().includes('holiday') ||
      c.title.toLowerCase().includes('holiday') ||
      c.title.toLowerCase().includes('christmas')
  );
  if (holiday) {
    return holiday.discountValue && holiday.discountType === 'percentage'
      ? `HOLIDAY · ${holiday.discountValue}% OFF`
      : 'HOLIDAY DEAL';
  }
  if (matches.some((c) => c.campaignType === 'starter_pack')) return 'STARTER PACK';
  if (matches.some((c) => c.campaignType === 'black_friday')) return 'BLACK FRIDAY';
  if (matches.some((c) => c.campaignType === 'flash_sale')) return 'FLASH SALE';
  const discounted = matches.find((c) => Number(c.discountValue || 0) > 0);
  if (discounted) {
    return discounted.discountType === 'percentage'
      ? `${discounted.discountValue}% OFF`
      : `${formatNaira(Number(discounted.discountValue))} OFF`;
  }
  return 'PROMO DEAL';
}

export const ProductCard: React.FC<ProductCardProps> = React.memo(({
  listing,
  vendors,
  activeCampaigns,
  deliveryQuote,
  onViewDetails,
  onQuickView,
  onAddToCart,
  isSaved = false,
  onToggleSave,
}) => {
  const swatches = useMemo(() => buildSwatchesForListing(listing), [listing]);
  const [selectedColor, setSelectedColor] = useState<string>(
    swatches[0]?.name || listing.color
  );

  const activeSwatch =
    swatches.find((sw) => sw.name.toLowerCase() === selectedColor.toLowerCase()) || swatches[0];
  const displayImage = activeSwatch?.image || listing.images[0];
  const displayTitle = formatCardTitle(listing, swatches, activeSwatch?.name || listing.color);

  const startingPriceSummary = useMemo(
    () => getListingStartingPrice(listing),
    [listing]
  );
  const effectiveCardPrice = startingPriceSummary.price;
  const showStartingPrefix = Boolean(
    listing.priceHasStartingPrefix || startingPriceSummary.hasMultiplePrices
  );

  const isCustomised = isCustomisedListing(listing);
  const isBodyReplaced = isBodyReplacedListing(listing);

  const campaignBadge = useMemo(
    () => resolveCampaignBadgeForListing(listing, activeCampaigns),
    [listing, activeCampaigns]
  );
  const promoLabel =
    listing.promoBadge ||
    campaignBadge ||
    (isCustomised ? 'CUSTOMISED' : undefined) ||
    (isBodyReplaced ? 'BODY REPLACED' : undefined) ||
    (listing.freeGift ? 'FREE GIFT' : undefined);
  const isDealOfWeek = promoLabel === 'DEAL OF THE WEEK';
  const isBlackFriday = promoLabel === 'BLACK FRIDAY';
  const isFlashSale = promoLabel === 'FLASH SALE';
  const isStarterPackBadge = promoLabel === 'STARTER PACK';
  const isComboBundle = Boolean(listing.bundleItems && listing.bundleItems.length >= 2);
  const isPreorder = listing.availabilityType === 'preorder';
  const preorderMeta = listing.preorderMeta;

  const nonDuplicatedStorage = useMemo(
    () => getNonDuplicatedCardStorage(listing, displayTitle),
    [listing, displayTitle]
  );

  const frontFaultDisclosure = useMemo(
    () => getFrontCardFaultDisclosure(listing),
    [listing]
  );

  const vendorLocation = useMemo(
    () => getShortStateLabel(getListingVendorState(listing, vendors)),
    [listing, vendors]
  );

  const hasSellerRating =
    typeof listing.sellerRating === 'number' &&
    Number.isFinite(listing.sellerRating) &&
    listing.sellerRating > 0;

  return (
    <article
      data-testid={`product-card-${listing.id}`}
      className="group bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] transition-all duration-200 p-3 flex flex-col justify-between"
    >
      <div>
        {/* 1. Clean Aspect-Square Image Stage (Promo/Deal Badge Top-Left + Wishlist Heart Top-Right; No Condition Grade Badges) */}
        <div className="aspect-square bg-[#F7F6FA] rounded-xl relative flex items-center justify-center p-2.5 overflow-hidden">
          <button
            type="button"
            onClick={() => onViewDetails(listing)}
            className="w-full h-full flex items-center justify-center focus:outline-none"
            aria-label={`View details for ${displayTitle}`}
          >
            {isComboBundle && listing.bundleItems ? (
              <div
                className={`grid gap-1.5 w-full h-full items-center relative ${
                  listing.bundleItems.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {listing.bundleItems.slice(0, 3).map((bItem, bIdx) => (
                  <div
                    key={`${bItem.listingId}-${bIdx}`}
                    className="h-full w-full rounded-lg bg-white border border-[#EAE6F0] p-1 flex items-center justify-center overflow-hidden"
                  >
                    <SmartImage
                      src={bItem.image || displayImage}
                      alt={bItem.title}
                      category={bItem.category || listing.category}
                      sizes="100px"
                      className="w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                ))}
                <span className="px-1.5 h-5 rounded-md bg-[#30102F]/90 text-white border border-[#D0BCFC]/60 text-[10px] font-semibold flex items-center justify-center shadow-sm absolute bottom-9 sm:bottom-8 right-1.5 pointer-events-none">
                  {listing.bundleItems.length} in 1
                </span>
              </div>
            ) : (
              <SmartImage
                src={displayImage}
                alt={displayTitle}
                category={listing.category}
                sizes="(max-width: 639px) 46vw, (max-width: 1023px) 30vw, 240px"
                className="w-full h-full object-contain mix-blend-multiply group-hover:scale-[1.03] transition-transform duration-200"
              />
            )}
          </button>

          {/* Promotions / Classification Badges Top-Left (Safe clearance from Save heart) */}
          {(promoLabel || (isBodyReplaced && promoLabel !== 'BODY REPLACED')) && (
            <div className="absolute top-2 left-2 right-11 flex flex-wrap items-center gap-1 pointer-events-none">
              {promoLabel && (
                <span
                  data-testid="card-promo-badge"
                  className={`px-1.5 sm:px-2 py-0.5 rounded-md text-[8px] sm:text-[9px] font-semibold tracking-wide truncate max-w-full ${
                    isBlackFriday || isDealOfWeek
                      ? 'bg-[#24212B] text-white border border-[#A981FF]/60'
                      : isFlashSale || isStarterPackBadge
                      ? 'bg-[#A981FF] text-white border border-[#B796FE]'
                      : promoLabel === 'GIFT PACK'
                      ? 'bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0]'
                      : 'bg-[#F5F0FF] text-[#24212B] border border-[#D0BCFC]'
                  }`}
                >
                  {isDealOfWeek ? 'DEAL OF THE WEEK' : isFlashSale ? 'FLASH SALE' : promoLabel}
                </span>
              )}
              {isBodyReplaced && promoLabel !== 'BODY REPLACED' && (
                <span
                  data-testid="card-body-replaced-badge"
                  className="px-1.5 py-0.5 rounded-md bg-[#24212B] text-[#D0BCFC] border border-[#A981FF]/45 text-[8px] sm:text-[9px] font-semibold tracking-wide truncate max-w-full"
                >
                  BODY REPLACED
                </span>
              )}
            </div>
          )}

          {/* Consistent Fulfilment Label Bottom-Left + Unobtrusive Quick View Trigger Bottom-Right */}
          <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
            <div className="min-w-0 flex items-center">
              {isPreorder ? (
                <span
                  data-testid="card-preorder-badge"
                  className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md bg-[#30102F]/95 text-white border border-[#A981FF]/60 text-[8px] sm:text-[9px] font-semibold tracking-wide whitespace-nowrap shadow-xs max-w-full truncate"
                >
                  <Globe className="w-2.5 h-2.5 text-[#D0BCFC] shrink-0" aria-hidden="true" />
                  PRE-ORDER
                </span>
              ) : (
                <span
                  data-testid="card-ready-badge"
                  className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-md bg-white/95 text-[#238653] border border-[#A7F3D0] text-[7.5px] sm:text-[9px] font-semibold tracking-tight sm:tracking-wide whitespace-nowrap shadow-xs max-w-full truncate"
                >
                  READY FOR DELIVERY
                </span>
              )}
            </div>
            {onQuickView && (
              <button
                type="button"
                data-testid={`quick-view-trigger-${listing.id}`}
                aria-label={`Quick view ${displayTitle}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickView(listing, e.currentTarget);
                }}
                className="pointer-events-auto shrink-0 inline-flex items-center justify-center gap-1 w-7 h-7 sm:w-auto sm:h-6 sm:px-2 rounded-full sm:rounded-md bg-white/95 hover:bg-[#30102F] text-[#30102F] hover:text-white border border-[#D0BCFC] hover:border-[#30102F] text-[10px] font-semibold shadow-xs transition-all duration-150 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
              >
                <Eye className="w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline whitespace-nowrap">Quick View</span>
              </button>
            )}
          </div>

          {/* Save Heart Button (Top-Right) */}
          {onToggleSave && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave(listing.id);
              }}
              aria-label={isSaved ? `Remove ${listing.title} from saved` : `Save ${listing.title}`}
              className={`absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                isSaved
                  ? 'bg-[#A981FF] border-[#A981FF] text-white'
                  : 'bg-white/95 border-[#EAE6F0] text-[#716B7B] hover:border-[#A981FF] hover:text-[#A981FF]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        {/* 2. Vendor Store Name & Rating (Unboxed, Scannable Seller Credibility) */}
        <div
          data-testid="card-vendor-row"
          className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-[#4A4356]"
        >
          <span className="inline-flex items-center gap-1 font-medium truncate min-w-0">
            {listing.sellerVerified && (
              <SculptedIconBadge kind="shieldCheck" size="xs" label="Verified vendor" />
            )}
            <span className="truncate">{listing.sellerName}</span>
          </span>
          {hasSellerRating && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-[#211B2B] tabular-nums shrink-0">
              <Star className="w-3 h-3 fill-[#F59E0B] text-[#F59E0B]" aria-hidden="true" />
              <span>{listing.sellerRating.toFixed(1)}</span>
            </span>
          )}
        </div>

        {/* 3. Crisp Product Title (plus non-duplicated storage only if missing from title & description) */}
        <button
          type="button"
          onClick={() => onViewDetails(listing)}
          className="text-left block w-full mt-1"
        >
          <h3 className="text-[13px] font-medium text-[#211B2B] group-hover:text-[#7E4EF2] transition-colors line-clamp-2 leading-snug min-h-[2.25rem]">
            {displayTitle}
            {nonDuplicatedStorage ? ` · ${nonDuplicatedStorage}` : ''}
          </h3>
        </button>

        {isComboBundle && listing.bundleItems && (
          <div
            data-testid={`bundle-card-items-${listing.id}`}
            className="mt-1.5 text-[10px] text-[#4A4356] leading-snug line-clamp-2"
          >
            Includes: {listing.bundleItems.map((bi) => bi.title).join(' + ')}
          </div>
        )}

        {/* Customised / Replaced-Body & Multi-Grade Compact Line */}
        {isCustomised && listing.customisationSpec && (
          <div className="mt-1 text-[10px] font-medium text-[#5B37B7] truncate">
            Base: {listing.customisationSpec.originalManufacturer} {listing.customisationSpec.originalModel}
          </div>
        )}
        {!isCustomised && isBodyReplaced && listing.replacedBodySpec && (
          <div className="mt-1 text-[10px] font-medium text-[#4A4356] truncate">
            Housing: {listing.replacedBodySpec.partOrigin} replacement
          </div>
        )}
        {isPreorder && (
          <div
            data-testid="card-preorder-meta"
            className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-[#5B37B7] truncate max-w-full"
          >
            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {preorderMeta?.sourcingCountry
                ? `${preorderMeta.sourcingCountry} · `
                : ''}
              {formatEstimatedDeliveryWindow(preorderMeta, { compact: true }) ||
                deliveryQuote?.preorderSourcingLabel ||
                formatPreorderSourcingLabel(
                  typeof preorderMeta?.sourcingStatus === 'string'
                    ? preorderMeta.sourcingStatus
                    : undefined,
                  { short: true }
                )}
            </span>
          </div>
        )}

        {/* 4. Concise Fault Note ONLY for Explicit Single-Unit (quantity === 1) Disclosed-Fault Listings */}
        {frontFaultDisclosure.primary && (
          <div
            data-testid="card-limitation-warning"
            className={`mt-1.5 px-2 py-1 rounded-lg border text-[10px] font-medium flex items-center gap-1.5 ${
              frontFaultDisclosure.primary.tone === 'danger'
                ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                : 'bg-[#FAF8F4] border-[#D0BCFC] text-[#24212B]'
            }`}
          >
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {frontFaultDisclosure.primary.label}
              {frontFaultDisclosure.extraCount > 0
                ? ` · +${frontFaultDisclosure.extraCount} more`
                : ''}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Price, Vendor Location & Swatch/Bundle Row */}
      <div className="pt-2 mt-1.5 space-y-2">
        {/* 5. Dominant Naira Price + Genuine Strikethrough Only */}
        <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums">
          <span className="text-[14px] font-semibold text-[#211B2B]">
            {showStartingPrefix ? 'From ' : ''}
            {formatNaira(effectiveCardPrice)}
          </span>
          {listing.originalPrice && listing.originalPrice > effectiveCardPrice && (
            <span className="text-[11px] text-[#716B7B] line-through">
              {formatNaira(listing.originalPrice)}
            </span>
          )}
        </div>

        {/* Authoritative Delivery Quote & Vendor Availability */}
        {deliveryQuote && (
          <div className="space-y-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5 text-[#4B4457]">
              <SculptedIconBadge kind="truck" size="xs" tone="soft" />
              {deliveryQuote.authoritative && deliveryQuote.deliveryEstimate?.available === false ? (
                <span className="font-medium text-rose-700">
                  Unavailable to {getShortStateLabel(deliveryQuote.destinationState || '')}
                </span>
              ) : deliveryQuote.authoritative && deliveryQuote.deliveryEstimate?.isFree ? (
                <span className="font-semibold text-emerald-700">
                  Free delivery
                  {deliveryQuote.destinationState
                    ? ` to ${getShortStateLabel(deliveryQuote.destinationState)}`
                    : ''}
                </span>
              ) : deliveryQuote.authoritative &&
                typeof deliveryQuote.deliveryEstimate?.totalDeliveryFeeNaira === 'number' ? (
                <span className="tabular-nums">
                  +{formatNaira(deliveryQuote.deliveryEstimate.totalDeliveryFeeNaira)} delivery
                </span>
              ) : (
                <span className="text-[#716B7B]">Check delivery at checkout</span>
              )}
            </div>
            <VendorAvailabilityBadge
              availability={deliveryQuote.vendorAvailability}
              sameDay={deliveryQuote.sameDayEstimate}
              compact
            />
          </div>
        )}

        {/* 6. Vendor Location & Color Swatches (or Add Bundle Action) */}
        {isComboBundle && onAddToCart ? (
          <div className="space-y-1.5">
            <div
              data-testid="card-vendor-location"
              className="inline-flex items-center gap-1 text-[11px] text-[#716B7B]"
            >
              <MapPin className="w-3 h-3 text-[#716B7B] shrink-0" aria-hidden="true" />
              <span className="truncate">{vendorLocation}</span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddToCart(listing);
              }}
              className="w-full py-1.5 px-2.5 rounded-xl bg-[#F5F0FF] hover:bg-[#A981FF] text-[#30102F] hover:text-white border border-[#D0BCFC] text-[11px] font-semibold transition-colors"
            >
              Add Bundle
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-1.5 min-h-[20px]">
            <div
              data-testid="card-vendor-location"
              className="inline-flex items-center gap-1 text-[11px] text-[#716B7B] min-w-0"
            >
              <MapPin className="w-3 h-3 text-[#716B7B] shrink-0" aria-hidden="true" />
              <span className="truncate">{vendorLocation}</span>
            </div>
            {swatches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0" role="group" aria-label="Color swatches">
                {swatches.slice(0, 5).map((sw) => {
                  const isActive = sw.name.toLowerCase() === (activeSwatch?.name || '').toLowerCase();
                  return (
                    <button
                      key={sw.name}
                      type="button"
                      title={sw.name}
                      aria-label={`Preview ${listing.model} in ${sw.name}`}
                      aria-pressed={isActive}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedColor(sw.name);
                      }}
                      className={`w-4 h-4 rounded-full border border-black/15 transition-all ${
                        isActive ? 'ring-2 ring-[#A981FF] ring-offset-1 scale-105' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
});

ProductCard.displayName = 'ProductCard';

export default ProductCard;
