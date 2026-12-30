import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Heart,
  Star,
  MessageSquare,
  Search,
  RotateCcw,
  Edit3,
  Upload,
  CheckCircle2,
  X,
  Globe,
  Clock,
  Tag,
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
import {
  fetchActivePublicCampaignsApi,
  fetchPublicVendorStorefrontApi,
  updateVendorStorefrontApi,
  uploadPublicImageApi,
  type CampaignDto,
  type PublicVendorStorefrontResponse,
} from '../../utils/apiClient';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import { DeliveryCheckerCard } from '../buyer/DeliveryCheckerCard';

const NIGERIA_STATE_OPTIONS: string[] = NIGERIA_ALL_STATES.map((s) => s.value);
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
  canEditStorefront?: boolean;
  onStorefrontUpdated?: () => void;
  onBack: () => void;
  onViewDetails: (item: DeviceListing) => void;
  onQuickView?: (item: DeviceListing, triggerEl?: HTMLElement | null) => void;
  onAddToCart: (item: DeviceListing, accessories?: AccessoryItem[]) => void;
  onAddStarterPackToCart?: (pack: StarterPackDto) => void;
  savedItemIds: string[];
  onToggleSave: (id: string) => void;
  onMessageVendor?: (listing: DeviceListing) => void;
  isFollowing?: boolean;
  onToggleFollow?: (vendorId: string) => void;
}

const PAGE_SIZE = 12;

function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string; fileName: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({
        base64,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name || 'storefront.jpg',
      });
    };
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const PublicVendorStorefront: React.FC<PublicVendorStorefrontProps> = ({
  vendor,
  listings,
  starterPacks = [],
  platformConfig,
  canEditStorefront = false,
  onStorefrontUpdated,
  onBack,
  onViewDetails,
  onQuickView,
  onAddToCart,
  onAddStarterPackToCart,
  savedItemIds,
  onToggleSave,
  onMessageVendor,
  isFollowing = false,
  onToggleFollow,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<Category | 'all'>('all');
  const [fulfillmentTab, setFulfillmentTab] = useState<'all' | 'ready_stock' | 'preorder'>('all');
  const [storeSearch, setStoreSearch] = useState('');
  const [page, setPage] = useState(1);
  const [storeCampaigns, setStoreCampaigns] = useState<CampaignDto[]>([]);

  const [publicPayload, setPublicPayload] = useState<PublicVendorStorefrontResponse | null>(null);
  const [editingOpen, setEditingOpen] = useState(false);
  const [editName, setEditName] = useState(vendor.name);
  const [editCity, setEditCity] = useState('');
  const [editState, setEditState] = useState(vendor.state || 'Lagos State');
  const [editTagline, setEditTagline] = useState(vendor.tagline || '');
  const [editBio, setEditBio] = useState(vendor.bio || vendor.description || '');
  const [editLogoUrl, setEditLogoUrl] = useState(vendor.logo || '');
  const [editBannerUrl, setEditBannerUrl] = useState(vendor.banner || '');
  const [uploadingMedia, setUploadingMedia] = useState<'logo' | 'banner' | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const loadPublicStorefront = useCallback(async () => {
    const res = await fetchPublicVendorStorefrontApi(vendor.id);
    if (res.ok && res.data?.storefront) {
      setPublicPayload(res.data);
      setEditName(res.data.storefront.name || vendor.name);
      setEditCity(res.data.storefront.city || '');
      setEditState(res.data.storefront.state || vendor.state || 'Lagos State');
      setEditTagline(res.data.storefront.tagline || '');
      setEditBio(res.data.storefront.bio || vendor.description || '');
      setEditLogoUrl(res.data.storefront.logoUrl || vendor.logo || '');
      setEditBannerUrl(res.data.storefront.bannerUrl || vendor.banner || '');
    }
  }, [vendor.id, vendor.name, vendor.state, vendor.description, vendor.logo, vendor.banner]);

  useEffect(() => {
    setPublicPayload(null);
    setEditingOpen(false);
    setProfileFeedback(null);
    setFulfillmentTab('all');
    void loadPublicStorefront();
    void fetchActivePublicCampaignsApi().then((res) => {
      if (res.ok && res.data?.campaigns) {
        setStoreCampaigns(
          res.data.campaigns.filter((c) => c.vendorId === vendor.id && c.status === 'active')
        );
      }
    });
  }, [loadPublicStorefront, vendor.id]);

  const sf = publicPayload?.storefront;
  const displayName = sf?.name || vendor.name;
  const displayLogo = sf?.logoUrl || vendor.logo;
  const displayBanner = sf?.bannerUrl || vendor.banner;
  const displayTagline = sf?.tagline || vendor.tagline || '';
  const displayBio = sf?.bio || vendor.bio || vendor.description;
  const displayCity = sf?.city?.trim() || '';
  const displayState = sf?.state?.trim() || vendor.state || 'Lagos State';
  const displayCityState = displayCity ? `${displayCity}, ${displayState}` : displayState;
  const displayRating = typeof sf?.rating === 'number' ? sf.rating : vendor.rating;
  const displayCompletedSales =
    typeof sf?.completedSalesCount === 'number' ? sf.completedSalesCount : vendor.completedOrders;
  const publicReviews = useMemo(() => publicPayload?.reviews || [], [publicPayload]);
  const displayReviewCount =
    typeof sf?.totalReviewsCount === 'number' ? sf.totalReviewsCount : publicReviews.length;

  const sourceListings = publicPayload?.listings?.length ? publicPayload.listings : listings;

  const vendorListings = useMemo(
    () =>
      filterListings(sourceListings, { vendorId: vendor.id }, platformConfig, [vendor]).filter(
        (l) => (l.stockQuantity ?? l.totalStock ?? 1) > 0
      ),
    [sourceListings, vendor, platformConfig]
  );

  const availableCategories = useMemo(
    () => getVendorActiveStockCategories(vendorListings, vendor.id),
    [vendorListings, vendor.id]
  );

  void starterPacks;
  void onAddStarterPackToCart;

  const readyListingsCount = useMemo(
    () => vendorListings.filter((l) => l.availabilityType !== 'preorder').length,
    [vendorListings]
  );
  const preorderListingsCount = useMemo(
    () => vendorListings.filter((l) => l.availabilityType === 'preorder').length,
    [vendorListings]
  );
  const vendorOperatingModel: 'available_for_delivery' | 'preorder_only' | 'hybrid' =
    (sf as any)?.operatingModel ||
    (vendor as any)?.operatingModel ||
    (readyListingsCount > 0 && preorderListingsCount > 0
      ? 'hybrid'
      : preorderListingsCount > 0
      ? 'preorder_only'
      : 'available_for_delivery');
  const showFulfillmentTabs =
    vendorOperatingModel === 'hybrid' || (readyListingsCount > 0 && preorderListingsCount > 0);

  const displayedListings = useMemo(() => {
    const byFulfillment =
      fulfillmentTab === 'all'
        ? vendorListings
        : fulfillmentTab === 'preorder'
        ? vendorListings.filter((l) => l.availabilityType === 'preorder')
        : vendorListings.filter((l) => l.availabilityType !== 'preorder');
    const byCat =
      selectedCategory === 'all'
        ? byFulfillment
        : byFulfillment.filter((l) => l.category === selectedCategory);
    if (!storeSearch.trim()) return byCat;
    const q = storeSearch.toLowerCase();
    return byCat.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.model.toLowerCase().includes(q) ||
        l.brand.toLowerCase().includes(q)
    );
  }, [vendorListings, fulfillmentTab, selectedCategory, storeSearch]);

  const totalPages = Math.max(1, Math.ceil(displayedListings.length / PAGE_SIZE));
  const paginatedListings = displayedListings.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const additionalWarrantyMonths = Number(
    sf?.additionalWarrantyMonths ?? vendor.additionalWarrantyMonths ?? 0
  );
  const warrantyHeadline =
    additionalWarrantyMonths > 0
      ? `${additionalWarrantyMonths}-Month Vendor Warranty`
      : 'Mandatory 30-Day Return Coverage (No Extra Warranty)';

  const handleUploadStoreMedia = async (kind: 'logo' | 'banner', file: File) => {
    setUploadingMedia(kind);
    setProfileFeedback(null);
    try {
      const payload = await readFileAsBase64(file);
      const res = await uploadPublicImageApi({
        imageBase64: payload.base64,
        mimeType: payload.mimeType,
        fileName: payload.fileName,
        category: 'storefront_media',
      });
      if (!res.ok || !res.data?.url) {
        setProfileFeedback({
          tone: 'err',
          text: res.error || `Could not upload storefront ${kind}.`,
        });
        return;
      }
      if (kind === 'logo') setEditLogoUrl(res.data.url);
      else setEditBannerUrl(res.data.url);
      setProfileFeedback({
        tone: 'ok',
        text: `Storefront ${kind} uploaded. Click "Save Store Profile" to publish.`,
      });
    } catch (err: any) {
      setProfileFeedback({ tone: 'err', text: err?.message || 'Image upload failed.' });
    } finally {
      setUploadingMedia(null);
    }
  };

  const handleSaveStoreProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const sanitizeUrl = (val: string) => {
        const t = val.trim();
        if (!t || t.startsWith('blob:') || t.startsWith('data:')) return undefined;
        return t;
      };
      const res = await updateVendorStorefrontApi({
        name: editName.trim() || undefined,
        city: editCity.trim() || undefined,
        state: editState.trim() || undefined,
        tagline: editTagline.trim(),
        bio: editBio.trim(),
        logoUrl: sanitizeUrl(editLogoUrl),
        bannerUrl: sanitizeUrl(editBannerUrl),
      });
      if (!res.ok) {
        setProfileFeedback({
          tone: 'err',
          text: res.error || 'Could not update store profile.',
        });
        return;
      }
      await loadPublicStorefront();
      onStorefrontUpdated?.();
      setEditingOpen(false);
      setProfileFeedback({ tone: 'ok', text: 'Public store profile updated.' });
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div
      data-testid="vendor-storefront-ambient-wash"
      className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,rgba(208,188,252,0.22),transparent_48%),radial-gradient(ellipse_at_bottom_left,rgba(169,129,255,0.16),transparent_52%),#FAF8F4]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-12 space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4A4356] hover:text-[#A981FF]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Marketplace
        </button>

        {profileFeedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              profileFeedback.tone === 'ok'
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#238653]'
                : 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
            }`}
          >
            <span>{profileFeedback.text}</span>
            <button
              type="button"
              onClick={() => setProfileFeedback(null)}
              className="underline font-semibold"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Storefront Banner & Header */}
        <div className="bg-white rounded-2xl border border-[#EAE6F0] overflow-hidden">
          <div className="h-36 sm:h-44 bg-[#F5F0FF] relative">
            <SmartImage
              src={displayBanner}
              alt={`${displayName} storefront banner`}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-16 h-16 rounded-2xl border-2 border-white shadow-sm overflow-hidden bg-white -mt-10 relative shrink-0">
                <SmartImage
                  src={displayLogo}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-semibold text-[#30102F]">{displayName}</h1>
                  {vendor.vendorNumber && (
                    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] text-[#7E4EF2]">
                      {vendor.vendorNumber}
                    </span>
                  )}
                  {(sf?.verificationBadge ?? vendor.verificationBadge) && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#D0BCFC] text-xs font-semibold text-[#30102F]">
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
                  <span
                    data-testid="storefront-operating-model-badge"
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                      vendorOperatingModel === 'preorder_only'
                        ? 'bg-[#30102F] text-white'
                        : vendorOperatingModel === 'hybrid'
                        ? 'bg-[#F5F0FF] border border-[#A981FF] text-[#30102F]'
                        : 'bg-[#FAF8F4] border border-[#EAE6F0] text-[#4A4356]'
                    }`}
                  >
                    {vendorOperatingModel === 'preorder_only' ? (
                      <>
                        <Globe className="w-3 h-3 text-[#D0BCFC]" />
                        Pre-order / Sourcing Vendor
                      </>
                    ) : vendorOperatingModel === 'hybrid' ? (
                      <>
                        <Clock className="w-3 h-3 text-[#7E4EF2]" />
                        Ready for Delivery &amp; Pre-order
                      </>
                    ) : (
                      'Ready for Delivery'
                    )}
                  </span>
                </div>
                {displayTagline && (
                  <p className="text-xs font-medium text-[#5B37B7]">{displayTagline}</p>
                )}
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#716B7B]">
                  <span
                    data-testid="storefront-public-location"
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] font-medium"
                  >
                    <LocationPin3DIcon className="w-4 h-4 shrink-0" />
                    {displayCityState}
                  </span>
                  <span
                    data-testid="storefront-sales-summary"
                    className="flex items-center gap-1.5 tabular-nums text-[#30102F]"
                  >
                    <RatingStar3DIcon className="w-4 h-4 shrink-0" />
                    {Number(displayRating) > 0 && displayReviewCount > 0
                      ? `${Number(displayRating).toFixed(1)} (${displayReviewCount} review${displayReviewCount === 1 ? '' : 's'})`
                      : 'No reviews yet'}{' '}
                    · {displayCompletedSales} completed sale
                    {displayCompletedSales === 1 ? '' : 's'}
                  </span>
                  {typeof vendor.followerCount === 'number' && (
                    <span className="tabular-nums">{vendor.followerCount} followers</span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-[#4A4356] max-w-2xl pt-1">{displayBio}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canEditStorefront && (
                <button
                  type="button"
                  data-testid="storefront-edit-profile-btn"
                  onClick={() => setEditingOpen((prev) => !prev)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#A981FF] bg-[#F5F0FF] text-[#30102F] text-xs font-semibold min-h-[44px] whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4" />
                  {editingOpen ? 'Close Profile Editor' : 'Edit Store Profile'}
                </button>
              )}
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

          {/* Owner Inline Store Profile Editor */}
          {canEditStorefront && editingOpen && (
            <form
              data-testid="storefront-edit-form"
              onSubmit={handleSaveStoreProfile}
              className="mx-5 mb-5 p-4 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#30102F]">Edit Public Store Profile</h2>
                  <p className="text-[11px] text-[#716B7B]">
                    Only your city and state appear publicly. Street addresses and personal phone numbers remain private.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingOpen(false)}
                  aria-label="Close editor"
                  className="p-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#4A4356]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">Store Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#30102F]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">Public City</label>
                  <input
                    type="text"
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    placeholder="e.g. Ikeja"
                    className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#30102F]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">Public State</label>
                  <select
                    value={editState}
                    onChange={(e) => setEditState(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#30102F]"
                  >
                    {NIGERIA_STATE_OPTIONS.map((st: string) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#30102F] mb-1">Store Tagline</label>
                <input
                  type="text"
                  maxLength={180}
                  value={editTagline}
                  onChange={(e) => setEditTagline(e.target.value)}
                  placeholder="Short headline for buyers visiting your storefront"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#30102F]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#30102F] mb-1">Store Bio / About</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#30102F]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-white border border-[#EAE6F0] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-[#30102F]">Store Logo</div>
                    <div className="text-[11px] text-[#716B7B] truncate max-w-[200px]">
                      {editLogoUrl ? 'Uploaded & ready' : 'No custom logo'}
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] cursor-pointer font-medium text-[#30102F]">
                    <Upload className="w-3.5 h-3.5 text-[#A981FF]" />
                    {uploadingMedia === 'logo' ? 'Uploading...' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadStoreMedia('logo', f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <div className="p-3 rounded-lg bg-white border border-[#EAE6F0] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-[#30102F]">Store Banner</div>
                    <div className="text-[11px] text-[#716B7B] truncate max-w-[200px]">
                      {editBannerUrl ? 'Uploaded & ready' : 'No custom banner'}
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] cursor-pointer font-medium text-[#30102F]">
                    <Upload className="w-3.5 h-3.5 text-[#A981FF]" />
                    {uploadingMedia === 'banner' ? 'Uploading...' : 'Upload Banner'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadStoreMedia('banner', f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#EAE6F0] bg-white text-[#4A4356] font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || uploadingMedia !== null}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {savingProfile ? 'Saving...' : 'Save Store Profile'}
                </button>
              </div>
            </form>
          )}

          <div className="px-5 pb-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
              <span className="font-semibold text-[#211B2B] block">30-Day Returns</span>
              <span className="text-[#4A4356] block">
                Mandatory 30-day return window from verified delivery. For every approved return, the vendor covers 100% of return delivery (₦0 customer).
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
              <span className="font-semibold text-[#211B2B] block">{warrantyHeadline}</span>
              <span className="text-[#4A4356] block">
                {sf?.warrantyCoverage || vendor.warrantyCoverage || vendor.warrantyPolicy}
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

        {/* Public Storefront Delivery & Shipping Checker (Privacy-Safe) */}
        <DeliveryCheckerCard
          vendorId={vendor.id}
          defaultDestinationState={displayState}
          compact
        />

        {/* Active Public Vendor Campaigns */}
        {storeCampaigns.length > 0 && (
          <section
            data-testid="storefront-active-campaigns"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
          >
            {storeCampaigns.slice(0, 6).map((camp) => (
              <div
                key={camp.id}
                className="p-4 rounded-2xl bg-white border border-[#D0BCFC] flex items-start gap-3 text-xs"
              >
                <div className="w-8 h-8 rounded-xl bg-[#F5F0FF] flex items-center justify-center shrink-0">
                  <Tag className="w-4 h-4 text-[#7E4EF2]" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-[#30102F] truncate">{camp.title}</div>
                  <div className="text-[11px] text-[#5B37B7] font-medium capitalize mt-0.5">
                    {camp.campaignType.replace(/_/g, ' ')}
                    {camp.discountValue
                      ? ` · ${
                          camp.discountType === 'percentage'
                            ? `${camp.discountValue}% off`
                            : `₦${Number(camp.discountValue).toLocaleString('en-NG')} off`
                        }`
                      : ''}
                  </div>
                  {camp.promoCode && (
                    <span className="inline-block mt-1 font-mono text-[10px] px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#D0BCFC] text-[#30102F]">
                      Code: {camp.promoCode}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Hybrid Storefront Ready vs Pre-order Filter Tabs */}
        {showFulfillmentTabs && (
          <div
            data-testid="storefront-fulfillment-tabs"
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Filter storefront by fulfilment type"
          >
            {(
              [
                { key: 'all', label: `All Listings (${vendorListings.length})` },
                { key: 'ready_stock', label: `Ready for Delivery (${readyListingsCount})` },
                { key: 'preorder', label: `Pre-order / Sourcing (${preorderListingsCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={fulfillmentTab === tab.key}
                onClick={() => {
                  setFulfillmentTab(tab.key);
                  setPage(1);
                }}
                className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  fulfillmentTab === tab.key
                    ? 'bg-[#30102F] text-white border-[#30102F]'
                    : 'bg-white text-[#30102F] border-[#D0BCFC] hover:border-[#A981FF]'
                }`}
              >
                {tab.label}
              </button>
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
              placeholder={`Search ${displayName}...`}
              aria-label={`Search ${displayName} inventory`}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-xs focus:outline-none focus:border-[#A981FF]"
            />
          </div>
        </div>

        {/* Store Products Grid */}
        {paginatedListings.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 text-center text-xs text-[#716B7B]">
            No active listings match this filter in {displayName}.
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
                  onQuickView={onQuickView}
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

        {/* Verified Storefront Buyer Reviews */}
        <section
          data-testid="storefront-verified-reviews"
          className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#30102F] flex items-center gap-2">
              <Star className="w-4 h-4 fill-[#A981FF] text-[#A981FF]" />
              Verified Customer Reviews ({displayReviewCount})
            </h2>
            <span className="text-xs text-[#716B7B] tabular-nums">
              {displayCompletedSales} completed sale{displayCompletedSales === 1 ? '' : 's'}
              {Number(displayRating) > 0 && displayReviewCount > 0
                ? ` · ${Number(displayRating).toFixed(1)} avg rating`
                : ''}
            </span>
          </div>
          {publicReviews.length === 0 ? (
            <p className="text-xs text-[#716B7B]">
              No completed-order reviews published yet for {displayName}.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {publicReviews.slice(0, 6).map((rev) => (
                <div
                  key={rev.id}
                  className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#30102F] tabular-nums">
                      {rev.rating}.0 ★
                    </span>
                    <span className="text-[11px] text-[#716B7B]">
                      {rev.isVerifiedPurchase ? 'Verified Purchase · ' : ''}
                      {new Date(rev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-[#4A4356] leading-relaxed">
                    {rev.comment || 'Smooth delivery and verified condition.'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default PublicVendorStorefront;

