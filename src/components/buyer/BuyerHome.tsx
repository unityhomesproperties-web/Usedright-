import React from 'react';
import { ArrowRight } from 'lucide-react';
import {
  AccessoryItem,
  Category,
  DeviceListing,
  PlatformConfig,
  SpecialDiscoveryFilter,
  VendorStorefront,
} from '../../types/marketplace';
import type { CampaignDto } from '../../utils/apiClient';
import {
  CatalogToolbarFilters,
  filterListings,
} from '../../utils/marketplace';
import {
  isBodyReplacedListing,
  isCustomisedListing,
} from '../../utils/productConfig';
import { selectPopularDevices } from '../../utils/homeUiPolicy';
import { CATEGORY_PHOTO_MAP } from '../../data/richNigerianCatalog';
import { SmartImage } from '../common/SmartImage';
import { TrustTileIcon } from '../common/TrustGraphics';
import { HeroCarousel } from './HeroCarousel';
import { ProductCard } from './ProductCard';
import { HomeGuidesSection } from '../editorial/HomeGuidesSection';

interface BuyerHomeProps {
  listings: DeviceListing[];
  vendors?: VendorStorefront[];
  activeCampaigns?: CampaignDto[];
  platformConfig: PlatformConfig;
  customerState?: string;
  catalogFilters: CatalogToolbarFilters;
  onCatalogFiltersChange: (next: CatalogToolbarFilters) => void;
  onSelectCategory: (category: Category | 'all') => void;
  onSelectBrandCategory?: (category: Category, brandFilter: string) => void;
  onSelectSpecialDiscovery?: (discovery: SpecialDiscoveryFilter) => void;
  onSelectDeals: () => void;
  onSelectStarterPacks?: () => void;
  onShopPreorders?: () => void;
  onSelectReadyStock?: () => void;
  onViewDetails: (listing: DeviceListing) => void;
  onQuickView?: (listing: DeviceListing, triggerEl?: HTMLElement | null) => void;
  onAddToCart: (listing: DeviceListing, selectedAccessories?: AccessoryItem[]) => void;
  onOpenHowItWorks: () => void;
  onOpenBuyerProtection: () => void;
  onOpenInspectionEducationModal?: () => void;
  savedItemIds: string[];
  onToggleSave: (id: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onNavigateToExplore: (category?: Category) => void;
  onBrowseAllGuides?: () => void;
  onOpenArticle?: (slug: string) => void;
}

export const BuyerHome: React.FC<BuyerHomeProps> = ({
  listings,
  vendors,
  activeCampaigns = [],
  platformConfig,
  onSelectCategory,
  onSelectBrandCategory,
  onSelectDeals,
  onSelectStarterPacks,
  onShopPreorders,
  onSelectReadyStock,
  onViewDetails,
  onQuickView,
  onAddToCart,
  onOpenBuyerProtection,
  savedItemIds,
  onToggleSave,
  onNavigateToExplore,
  onBrowseAllGuides,
  onOpenArticle,
}) => {
  const baseActiveListings = filterListings(listings, {}, platformConfig, vendors);

  const enabledCategories = platformConfig.categories.filter(
    (c) => c.enabled && (c.id as string) !== 'other_tech'
  );

  const popularDevices = selectPopularDevices(baseActiveListings, 8);

  const latestDeals = filterListings(
    listings,
    { dealsOnly: true, sortBy: 'deals_first' },
    platformConfig,
    vendors,
    activeCampaigns
  ).slice(0, 8);

  const preOwnedPhones = baseActiveListings
    .filter((l) => l.category === 'phones' && l.condition === 'Foreign-Used')
    .slice(0, 8);

  const preOwnedLaptops = baseActiveListings
    .filter((l) => l.category === 'laptops' && l.condition === 'Foreign-Used')
    .slice(0, 4);

  const moreTechShowcase = baseActiveListings
    .filter((l) =>
      [
        'tablets',
        'smartwatches',
        'audio',
        'gaming',
        'cameras',
        'computer_accessories',
        'accessories',
      ].includes(l.category)
    )
    .slice(0, 8);

  const brandNewListings = platformConfig.brandNewEnabled
    ? baseActiveListings.filter((l) => l.condition === 'Brand-New').slice(0, 4)
    : [];

  const categoryTileOrder: Array<{
    key: string;
    label: string;
    subtitle: string;
    image: string;
    category: Category;
    brandFilter?: string;
  }> = [
    {
      key: 'iphones',
      label: 'iPhones',
      subtitle: 'iPhone 16, 15 Pro, 14 & 13',
      image: '/assets/aistudio/IMG_2197_e7dddc99.jpeg',
      category: 'phones',
      brandFilter: 'Apple',
    },
    {
      key: 'android',
      label: 'Android',
      subtitle: 'Samsung Galaxy & Google Pixel',
      image: '/assets/aistudio/IMG_2198_1d596984.jpeg',
      category: 'phones',
      brandFilter: 'Android',
    },
    ...enabledCategories
      .filter((c) => c.id !== 'phones' && c.id !== 'computer_accessories')
      .map((c) => ({
        key: c.id,
        label: c.label,
        subtitle:
          c.id === 'accessories'
            ? 'Chargers, cases, laptop & audio gear'
            : c.brands.slice(0, 3).join(', '),
        image: CATEGORY_PHOTO_MAP[c.id] || '/assets/aistudio/IMG_2196_33cba3a2.jpeg',
        category: c.id,
      })),
  ];

  const inspectionHours = platformConfig.inspectionHours || 24;

  return (
    <div className="space-y-5 sm:space-y-7 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-12 bg-[#FAF9FC] min-w-0">
      {/* 2. Featured Product & Curated Naira Hero Carousel */}
      <HeroCarousel
        onExploreDevices={() => onNavigateToExplore()}
        onSelectCategory={onSelectCategory}
        onSelectDeals={onSelectDeals}
        onShopPreorders={onShopPreorders}
        onSelectReadyStock={onSelectReadyStock}
        onOpenBuyerProtection={onOpenBuyerProtection}
      />

      {/* 3. Shop by Category */}
      <section
        aria-labelledby="home-shop-by-category"
        data-section="shop-by-category"
        className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-3.5 min-w-0"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="home-shop-by-category" className="text-base sm:text-lg font-semibold text-[#211B2B]">
              Shop by Category
            </h2>
            <p className="text-xs text-[#716B7B]">
              Verified Sellers. Transparent Devices. Smarter Purchases.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className="text-xs font-medium text-[#A981FF] hover:underline shrink-0"
          >
            View all ({baseActiveListings.length})
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {categoryTileOrder.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={() => {
                if (tile.brandFilter && onSelectBrandCategory) {
                  onSelectBrandCategory(tile.category, tile.brandFilter);
                } else {
                  onSelectCategory(tile.category);
                }
              }}
              className="group p-3 rounded-2xl bg-white border border-[#EAE6F0] shadow-sm hover:shadow-md hover:border-[#A981FF] text-left transition-all duration-200 flex flex-col gap-2.5"
            >
              <div className="aspect-[4/3] w-full rounded-xl bg-[#F7F6FA] flex items-center justify-center p-2 overflow-hidden">
                <SmartImage
                  src={tile.image}
                  alt={tile.label}
                  category={tile.category}
                  className="w-full h-full object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-200"
                />
              </div>
              <div className="px-0.5">
                <div className="text-xs sm:text-[13px] font-semibold text-[#211B2B] group-hover:text-[#A981FF] transition-colors truncate">
                  {tile.label}
                </div>
                <div className="text-[11px] text-[#716B7B] truncate">
                  {tile.subtitle}
                </div>
              </div>
            </button>
          ))}

          {/* Permanent "Shop Pre-orders" Fulfilment Destination Tile */}
          <button
            type="button"
            onClick={() => (onShopPreorders ? onShopPreorders() : onNavigateToExplore())}
            data-testid="category-tile-shop-preorders"
            className="group p-3 rounded-2xl bg-gradient-to-br from-[#30102F] via-[#3D1A46] to-[#24212B] border border-[#A981FF] shadow-sm hover:shadow-md hover:border-[#D0BCFC] text-left transition-all duration-200 flex flex-col gap-2.5"
          >
            <div className="aspect-[4/3] w-full rounded-xl bg-white/95 relative flex items-center justify-center p-2 overflow-hidden">
              <SmartImage
                src="/assets/aistudio/IMG_2362_fd8ee2e8.jpeg"
                alt="Pre-order devices sourced after checkout"
                category="laptops"
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
              />
              <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-[#30102F] border border-[#A981FF]/60 text-[9px] font-semibold text-white">
                PRE-ORDER
              </span>
            </div>
            <div className="px-0.5">
              <div className="text-xs sm:text-[13px] font-semibold text-white group-hover:text-[#D0BCFC] transition-colors truncate">
                Shop Pre-orders
              </div>
              <div className="text-[11px] text-[#D0BCFC] leading-tight line-clamp-2">
                Explore devices sourced after checkout
              </div>
            </div>
          </button>

          {/* Distinct Promotional "Latest Deals" Action Card */}
          <button
            type="button"
            onClick={onSelectDeals}
            className="group p-3 rounded-2xl bg-gradient-to-br from-[#24212B] via-[#30102F] to-[#24212B] border border-[#A981FF]/65 shadow-sm hover:shadow-md hover:border-[#B796FE] text-left transition-all duration-200 flex flex-col gap-2.5"
          >
            <div className="aspect-[4/3] w-full rounded-xl bg-white relative flex items-center justify-center p-2 overflow-hidden">
              <SmartImage
                src="/assets/images/latest_deals_bundle_studio_1794735001365.jpg"
                alt="Latest Deals & Bundle Picks"
                category="phones"
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
              />
              <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-[#24212B] border border-[#A981FF]/60 text-[9px] font-semibold text-white">
                HOLIDAY &amp; DEALS
              </span>
            </div>
            <div className="px-0.5">
              <div className="text-xs sm:text-[13px] font-semibold text-white group-hover:text-[#D0BCFC] transition-colors truncate">
                Latest Deals
              </div>
              <div className="text-[11px] text-[#D0BCFC] truncate">
                Holiday drops &amp; vendor offers
              </div>
            </div>
          </button>

          {/* Distinct "Starter Packs" Shortcut Card */}
          <button
            type="button"
            onClick={() => (onSelectStarterPacks ? onSelectStarterPacks() : onSelectDeals())}
            data-testid="category-tile-starter-packs"
            className="group p-3 rounded-2xl bg-[#FAF8F4] border border-[#D0BCFC] shadow-sm hover:shadow-md hover:border-[#A981FF] text-left transition-all duration-200 flex flex-col gap-2.5"
          >
            <div className="aspect-[4/3] w-full rounded-xl bg-white relative flex items-center justify-center p-2 overflow-hidden">
              <div className="grid grid-cols-2 gap-1.5 w-full h-full items-center relative">
                <div className="h-full w-full rounded-lg bg-[#F7F6FA] p-1 flex items-center justify-center overflow-hidden">
                  <SmartImage
                    src="/assets/images/iphone_15_natural_titanium_1794643998199.jpg"
                    alt="Device in Starter Pack"
                    category="phones"
                    className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
                  />
                </div>
                <div className="h-full w-full rounded-lg bg-[#F7F6FA] p-1 flex items-center justify-center overflow-hidden">
                  <SmartImage
                    src="/assets/images/usbc_charger_20w_studio_1794644013084.jpg"
                    alt="Accessories in Starter Pack"
                    category="accessories"
                    className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
                  />
                </div>
                <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#A981FF] text-white text-[11px] font-bold flex items-center justify-center shadow-sm">
                  +
                </span>
              </div>
              <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-[#A981FF] text-[9px] font-semibold text-white">
                PACKS
              </span>
            </div>
            <div className="px-0.5">
              <div className="text-xs sm:text-[13px] font-semibold text-[#211B2B] group-hover:text-[#A981FF] transition-colors truncate">
                Starter Packs
              </div>
              <div className="text-[11px] text-[#4A4356] truncate">
                Device + kit combos
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Subtle URPLUG Purple Ambient Wash Around Catalog Grids */}
      <div
        data-testid="home-catalog-ambient-wash"
        className="py-5 sm:py-7 bg-[radial-gradient(ellipse_at_top_left,rgba(208,188,252,0.24),transparent_48%),radial-gradient(ellipse_at_bottom_right,rgba(169,129,255,0.18),transparent_52%),linear-gradient(180deg,#FAF8F4_0%,#FFFFFF_55%,#FAF8F4_100%)] border-y border-[#D0BCFC]/40 space-y-6 sm:space-y-8"
      >
      {/* 5. Popular Devices */}
      {popularDevices.length > 0 && (
        <section
          aria-labelledby="home-popular-devices"
          data-section="popular-devices"
          className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-3.5 min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 id="home-popular-devices" className="text-base sm:text-lg font-semibold text-[#211B2B]">
                Popular Devices
              </h2>
              <p className="text-xs text-[#716B7B]">
                Ready for Delivery &amp; Pre-order picks from verified vendors with transparent disclosures
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToExplore()}
              className="text-xs font-medium text-[#A981FF] hover:underline shrink-0"
            >
              Explore all →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
            {popularDevices.map((item) => (
              <ProductCard
                key={item.id}
                listing={item}
                vendors={vendors}
                activeCampaigns={activeCampaigns}
                onViewDetails={onViewDetails}
                onQuickView={onQuickView}
                onAddToCart={onAddToCart}
                isSaved={savedItemIds.includes(item.id)}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>
        </section>
      )}

      {/* 6. Latest Deals & Bundle Picks */}
      {latestDeals.length > 0 && (
        <section
          aria-labelledby="home-latest-deals"
          data-section="latest-deals"
          className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-3.5 min-w-0"
        >
          <div className="rounded-2xl bg-gradient-to-r from-[#F5F0FF] via-[#FAF8F4] to-white border border-[#D0BCFC]/70 p-3.5 sm:p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-16 h-12 sm:w-20 sm:h-14 rounded-xl bg-white border border-[#EAE6F0] p-1 flex items-center justify-center shrink-0 overflow-hidden">
                <SmartImage
                  src="/assets/images/latest_deals_bundle_studio_1794735001365.jpg"
                  alt="Latest Deals and Bundle Picks"
                  category="phones"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <h2 id="home-latest-deals" className="text-base sm:text-lg font-semibold text-[#211B2B] truncate">
                  Latest Deals &amp; Bundle Picks
                </h2>
                <p className="text-xs text-[#4A4356] truncate">
                  Weekly price drops, starter packs, and free charger offers in Naira
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSelectDeals}
              className="text-xs font-medium text-[#7E4EF2] hover:underline shrink-0 whitespace-nowrap"
            >
              See all deals →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
            {latestDeals.map((item) => (
              <ProductCard
                key={item.id}
                listing={item}
                vendors={vendors}
                activeCampaigns={activeCampaigns}
                onViewDetails={onViewDetails}
                onQuickView={onQuickView}
                onAddToCart={onAddToCart}
                isSaved={savedItemIds.includes(item.id)}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>
        </section>
      )}

      {/* 7. Pre-Owned Phones */}
      {preOwnedPhones.length > 0 && (
        <section
          aria-labelledby="home-preowned-phones"
          data-section="preowned-phones"
          className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-3.5 min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 id="home-preowned-phones" className="text-base sm:text-lg font-semibold text-[#211B2B]">
                Pre-Owned Phones
              </h2>
              <p className="text-xs text-[#716B7B]">
                Cosmetic grade and functional status disclosed separately on every phone
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToExplore('phones')}
              className="text-xs font-medium text-[#A981FF] hover:underline shrink-0"
            >
              See all phones →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
            {preOwnedPhones.map((item) => (
              <ProductCard
                key={item.id}
                listing={item}
                vendors={vendors}
                activeCampaigns={activeCampaigns}
                onViewDetails={onViewDetails}
                onQuickView={onQuickView}
                onAddToCart={onAddToCart}
                isSaved={savedItemIds.includes(item.id)}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>
        </section>
      )}

      {/* 8. Pre-Owned Laptops */}
      {preOwnedLaptops.length > 0 && (
        <section
          aria-labelledby="home-preowned-laptops"
          data-section="preowned-laptops"
          className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-3.5 min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 id="home-preowned-laptops" className="text-base sm:text-lg font-semibold text-[#211B2B]">
                Pre-Owned Laptops
              </h2>
              <p className="text-xs text-[#716B7B]">
                Confirmed model year, battery cycle details, ports &amp; keyboard checks
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToExplore('laptops')}
              className="text-xs font-medium text-[#A981FF] hover:underline shrink-0"
            >
              See all laptops →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
            {preOwnedLaptops.map((item) => (
              <ProductCard
                key={item.id}
                listing={item}
                vendors={vendors}
                activeCampaigns={activeCampaigns}
                onViewDetails={onViewDetails}
                onQuickView={onQuickView}
                onAddToCart={onAddToCart}
                isSaved={savedItemIds.includes(item.id)}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>
        </section>
      )}

      {/* 9. Other Available Categories */}
      {(moreTechShowcase.length > 0 || (platformConfig.brandNewEnabled && brandNewListings.length > 0)) && (
        <section
          aria-labelledby="home-other-categories"
          data-section="other-categories"
          className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-6 min-w-0"
        >
          {moreTechShowcase.length > 0 && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 id="home-other-categories" className="text-base sm:text-lg font-semibold text-[#211B2B]">
                    Other Available Categories
                  </h2>
                  <p className="text-xs text-[#716B7B]">
                    Tablets, smartwatches, audio, gaming, cameras &amp; accessories
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateToExplore()}
                  className="text-xs font-medium text-[#A981FF] hover:underline shrink-0"
                >
                  Explore all →
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
                {moreTechShowcase.map((item) => (
                  <ProductCard
                    key={item.id}
                    listing={item}
                    vendors={vendors}
                    activeCampaigns={activeCampaigns}
                    onViewDetails={onViewDetails}
                    onQuickView={onQuickView}
                    onAddToCart={onAddToCart}
                    isSaved={savedItemIds.includes(item.id)}
                    onToggleSave={onToggleSave}
                  />
                ))}
              </div>
            </div>
          )}

          {platformConfig.brandNewEnabled && brandNewListings.length > 0 && (
            <div className="space-y-3.5 pt-4 border-t border-[#EAE6F0]">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7E4EF2]">
                    Separate Section
                  </span>
                  <h3 className="text-base sm:text-lg font-semibold text-[#211B2B] mt-0.5">
                    Brand-New Devices
                  </h3>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
                {brandNewListings.map((item) => (
                  <ProductCard
                    key={item.id}
                    listing={item}
                    vendors={vendors}
                    activeCampaigns={activeCampaigns}
                    onViewDetails={onViewDetails}
                    onQuickView={onQuickView}
                    onAddToCart={onAddToCart}
                    isSaved={savedItemIds.includes(item.id)}
                    onToggleSave={onToggleSave}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      </div>

      {/* 10. Why UrPlug */}
      <section
        aria-labelledby="home-why-urplug"
        data-section="why-urplug"
        className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 min-w-0"
      >
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 id="home-why-urplug" className="text-base sm:text-lg font-semibold text-[#24212B]">
                Why UrPlug
              </h2>
              <p className="text-xs sm:text-sm text-[#716B7B] mt-0.5">
                Know Exactly What You’re Buying — transparent disclosures before payment.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenBuyerProtection}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A981FF] hover:underline self-start sm:self-auto"
            >
              Read Buyer Protection Rules
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-start gap-3">
              <TrustTileIcon variant="provenance" size="sm" />
              <div>
                <h3 className="text-xs sm:text-sm font-semibold text-[#211B2B]">
                  Origin &amp; Batch Records
                </h3>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Declared origin and reviewed batch documentation are shown clearly per listing.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-start gap-3">
              <TrustTileIcon variant="disclosure" size="sm" />
              <div>
                <h3 className="text-xs sm:text-sm font-semibold text-[#211B2B]">
                  Honest Fault Disclosures
                </h3>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Replaced parts, SIM restrictions, or untested features are flagged upfront in red.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-start gap-3">
              <TrustTileIcon variant="vendor" size="sm" />
              <div>
                <h3 className="text-xs sm:text-sm font-semibold text-[#211B2B]">
                  Verified Nigerian Vendors
                </h3>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Merchants undergo identity and business documentation verification before selling.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-start gap-3">
              <TrustTileIcon variant="escrow" size="sm" />
              <div>
                <h3 className="text-xs sm:text-sm font-semibold text-[#211B2B]">
                  {inspectionHours}-Hour Post-Delivery Inspection
                </h3>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Inspection window begins only after verified physical delivery or pickup confirmation.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {onBrowseAllGuides && onOpenArticle && (
        <HomeGuidesSection
          onBrowseAllGuides={onBrowseAllGuides}
          onOpenArticle={onOpenArticle}
        />
      )}
    </div>
  );
};

export default BuyerHome;
