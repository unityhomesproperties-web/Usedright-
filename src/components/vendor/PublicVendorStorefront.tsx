import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  Heart,
  ShieldCheck,
  MapPin,
  Star,
  Tag,
  Megaphone,
  MessageSquare,
  Search,
  RotateCcw,
} from 'lucide-react';
import {
  AccessoryItem,
  Category,
  DeviceListing,
  PlatformConfig,
  StarterPackDto,
  VendorStorefront,
} from '../../types/marketplace';
import {
  filterListings,
  getVendorActiveStockCategories,
} from '../../utils/marketplace';
import { ProductCard } from '../buyer/ProductCard';
import { SmartImage } from '../common/SmartImage';
import {
  AnnouncementMegaphone3DIcon,
  LocationPin3DIcon,
  PromoTag3DIcon,
  RatingStar3DIcon,
  VerifiedVendor3DIcon,
} from '../common/UrPlug3DIcons';

interface PublicVendorStorefrontProps {
  vendor: VendorStorefront;
  listings: DeviceListing[];
  starterPacks?: StarterPackDto[];
  platformConfig?: PlatformConfig;
  onBack: () => void;
  onViewDetails: (item: DeviceListing) => void;
  onAddToCart: (item: DeviceListing, accessories?: AccessoryItem[]) => void;
  onAddStarterPackToCart?: (pack: StarterPackDto) => void;
  savedItemIds: string[];
  onToggleSave: (id: string) => void;
  onMessageVendor?: (listing: DeviceListing) => void;
  isFollowing?: boolean;
  onToggleFollow?: (vendorId: string) => void;
}

const PAGE_SIZE = 12;

export const PublicVendorStorefront: React.FC<PublicVendorStorefrontProps> = ({
  vendor,
  listings,
  starterPacks = [],
  platformConfig,
  onBack,
  onViewDetails,
  onAddToCart,
  onAddStarterPackToCart,
  savedItemIds,
  onToggleSave,
  onMessageVendor,
  isFollowing = false,
  onToggleFollow,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<Category | 'all'>('all');
  const [storeSearch, setStoreSearch] = useState('');
  const [page, setPage] = useState(1);

  const vendorListings = useMemo(
    () =>
      filterListings(listings, { vendorId: vendor.id }, platformConfig, [vendor]).filter(
        (l) => (l.stockQuantity ?? l.totalStock ?? 1) > 0
      ),
    [listings, vendor, platformConfig]
  );

  const availableCategories = useMemo(
    () => getVendorActiveStockCategories(vendorListings, vendor.id),
    [vendorListings, vendor.id]
  );

  void starterPacks;
  void onAddStarterPackToCart;

  const displayedListings = useMemo(() => {
    const byCat =
      selectedCategory === 'all'
        ? vendorListings
        : vendorListings.filter((l) => l.category === selectedCategory);
    if (!storeSearch.trim()) return byCat;
    const q = storeSearch.toLowerCase();
    return byCat.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.model.toLowerCase().includes(q) ||
        l.brand.toLowerCase().includes(q)
    );
  }, [vendorListings, selectedCategory, storeSearch]);

  const totalPages = Math.max(1, Math.ceil(displayedListings.length / PAGE_SIZE));
  const paginatedListings = displayedListings.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const additionalWarrantyMonths = Number(vendor.additionalWarrantyMonths ?? 0);
  const warrantyHeadline =
    additionalWarrantyMonths > 0
      ? `${additionalWarrantyMonths}-Month Vendor Warranty`
      : 'Mandatory 30-Day Return Coverage (No Extra Warranty)';

  return (
    <div
      data-testid="vendor-storefront-ambient-wash"
      className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,rgba(208,188,252,0.22),transparent_48%),radial-gradient(ellipse_at_bottom_left,rgba(169,129,255,0.16),transparent_52%),#FAF8F4]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4A4356] hover:text-[#A981FF]"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Marketplace
      </button>

      {/* Storefront Banner & Header */}
      <div className="bg-white rounded-2xl border border-[#EAE6F0] overflow-hidden">
        <div className="h-36 sm:h-44 bg-[#F5F0FF] relative">
          <SmartImage
            src={vendor.banner}
            alt={`${vendor.name} storefront banner`}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 rounded-2xl border-2 border-white shadow-sm overflow-hidden bg-white -mt-10 relative shrink-0">
              <SmartImage
                src={vendor.logo}
                alt={vendor.name}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold text-[#211B2B]">{vendor.name}</h1>
                {vendor.vendorNumber && (
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] text-[#7E4EF2]">
                    {vendor.vendorNumber}
                  </span>
                )}
                {vendor.verificationBadge && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-xs font-medium text-[#211B2B]">
                    <VerifiedVendor3DIcon className="w-5 h-5 shrink-0" />
                    Verified Vendor
                  </span>
                )}
                <span
                  data-testid="storefront-30day-return-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-medium text-[#238653]"
                >
                  <RotateCcw className="w-3 h-3" />
                  30-Day Return Policy Included
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#716B7B]">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B] font-medium">
                  <LocationPin3DIcon className="w-4 h-4 shrink-0" />
                  {vendor.state || 'Lagos State'}
                </span>
                <span>{vendor.location}</span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  <RatingStar3DIcon className="w-4 h-4 shrink-0" />
                  {vendor.rating} verified rating · {vendor.completedOrders} completed orders
                </span>
                {typeof vendor.followerCount === 'number' && (
                  <span className="tabular-nums">{vendor.followerCount} followers</span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-[#4A4356] max-w-2xl pt-1">
                {vendor.description}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onToggleFollow && (
              <button
                type="button"
                onClick={() => onToggleFollow(vendor.id)}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-medium min-h-[44px] whitespace-nowrap ${
                  isFollowing
                    ? 'bg-[#F5F0FF] border-[#A981FF] text-[#30102F]'
                    : 'bg-white border-[#EAE6F0] text-[#211B2B] hover:border-[#A981FF]'
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${
                    isFollowing ? 'fill-[#A981FF] text-[#A981FF]' : 'text-[#716B7B]'
                  }`}
                />
                {isFollowing ? 'Following Store' : 'Follow Store'}
              </button>
            )}
            {onMessageVendor && vendorListings[0] && (
              <button
                type="button"
                onClick={() => onMessageVendor(vendorListings[0])}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-medium min-h-[44px] shrink-0"
              >
                <MessageSquare className="w-4 h-4" />
                Message Vendor
              </button>
            )}
          </div>
        </div>

        <div className="px-5 pb-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <span className="font-semibold text-[#211B2B] block">30-Day Returns</span>
            <span className="text-[#4A4356] block">
              Mandatory 30-day return window from verified delivery. Vendor covers return delivery on faults and 50% on voluntary goodwill returns.
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <span className="font-semibold text-[#211B2B] block">{warrantyHeadline}</span>
            <span className="text-[#4A4356] block">
              {vendor.warrantyCoverage || vendor.warrantyPolicy}
            </span>
            {vendor.warrantyExclusions && (
              <span className="text-[11px] text-[#716B7B] block">
                Exclusions: {vendor.warrantyExclusions}
              </span>
            )}
          </div>
          <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <span className="font-semibold text-[#211B2B] block">Delivery &amp; Pickup</span>
            <span className="text-[#4A4356] block">{vendor.deliveryPolicy}</span>
          </div>
        </div>
      </div>

      {/* Announcements & Promotions */}
      {(vendor.announcements?.length > 0 || vendor.promotions?.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {vendor.announcements?.slice(0, 1).map((a) => (
            <div
              key={a.id}
              className="p-4 rounded-2xl bg-white border border-[#EAE6F0] flex items-start gap-3 text-xs"
            >
              <AnnouncementMegaphone3DIcon className="w-7 h-7 shrink-0" />
              <div>
                <div className="font-semibold text-[#211B2B]">{a.title}</div>
                <p className="text-[#4A4356] mt-0.5">{a.content}</p>
              </div>
            </div>
          ))}
          {vendor.promotions?.slice(0, 1).map((p) => (
            <div
              key={p.id}
              className="p-4 rounded-2xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-start gap-3 text-xs"
            >
              <PromoTag3DIcon className="w-7 h-7 shrink-0" />
              <div>
                <div className="font-semibold text-[#211B2B]">{p.name}</div>
                <p className="text-[#4A4356] mt-0.5">{p.description}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Scoped Store Search + Active-Stock Category Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setPage(1);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium ${
              selectedCategory === 'all'
                ? 'bg-[#A981FF] text-white'
                : 'bg-white border border-[#EAE6F0] text-[#4A4356]'
            }`}
          >
            All In-Stock ({vendorListings.length})
          </button>
          {availableCategories.map((c) => (
            <button
              key={c.category}
              type="button"
              onClick={() => {
                setSelectedCategory(c.category);
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium ${
                selectedCategory === c.category
                  ? 'bg-[#A981FF] text-white'
                  : 'bg-white border border-[#EAE6F0] text-[#4A4356]'
              }`}
            >
              {c.label} ({c.count})
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#716B7B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={storeSearch}
            onChange={(e) => {
              setStoreSearch(e.target.value);
              setPage(1);
            }}
            placeholder={`Search ${vendor.name}...`}
            aria-label={`Search ${vendor.name} inventory`}
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-xs focus:outline-none focus:border-[#A981FF]"
          />
        </div>
      </div>

      {/* Store Products Grid */}
      {paginatedListings.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 text-center text-xs text-[#716B7B]">
          No active listings match this filter in {vendor.name}.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
            {paginatedListings.map((item) => (
              <ProductCard
                key={item.id}
                listing={item}
                vendors={[vendor]}
                onViewDetails={onViewDetails}
                onAddToCart={onAddToCart}
                isSaved={savedItemIds.includes(item.id)}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 pt-2 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-[#716B7B] tabular-nums">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
};

export default PublicVendorStorefront;
