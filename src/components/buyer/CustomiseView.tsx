import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardList,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  CustomiseServiceDto,
  DemoRole,
  DeviceListing,
  VendorStorefront,
} from '../../types/marketplace';
import {
  createCustomiseRequestApi,
  fetchCustomiseListingsApi,
  fetchCustomiseServicesApi,
  getAuthSessionToken,
} from '../../utils/apiClient';
import { formatNaira } from '../../utils/marketplace';
import { getShortStateLabel, normalizeNigerianState } from '../../utils/nigerianStates';
import { isBodyReplacedListing } from '../../utils/productConfig';
import { SmartImage } from '../common/SmartImage';

interface CustomiseViewProps {
  vendors: VendorStorefront[];
  allListings: DeviceListing[];
  viewerRole: DemoRole;
  onViewDetails: (listing: DeviceListing) => void;
  onAddToCart: (listing: DeviceListing) => void;
  onOpenAuthModal: (mode?: 'login' | 'register', msg?: string) => void;
  onOpenMyRequests: () => void;
  onBack: () => void;
}

export const CustomiseView: React.FC<CustomiseViewProps> = ({
  vendors,
  allListings,
  viewerRole,
  onViewDetails,
  onAddToCart,
  onOpenAuthModal,
  onOpenMyRequests,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<'shop' | 'request'>('shop');
  const [customListings, setCustomListings] = useState<DeviceListing[]>([]);
  const [services, setServices] = useState<CustomiseServiceDto[]>([]);
  const [loading, setLoading] = useState(true);

  const approvedVendors = vendors.filter(
    (v) => v.verificationStatus === 'Approved' && !v.isSuspended
  );

  // Request a Customisation form state
  const [selectedVendorId, setSelectedVendorId] = useState(approvedVendors[0]?.id || '');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [mode, setMode] = useState<'customer_owned' | 'vendor_supplied'>('customer_owned');
  const [originalManufacturer, setOriginalManufacturer] = useState('Apple');
  const [originalModel, setOriginalModel] = useState('iPhone 13 Pro');
  const [requestedFinish, setRequestedFinish] = useState('');
  const [workScope, setWorkScope] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'usedright_delivery' | 'physical_pickup'>(
    'usedright_delivery'
  );
  const [referencePhotos, setReferencePhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedRequestNum, setSubmittedRequestNum] = useState<string | null>(null);

  // Path 1 Shop Filters
  const [modelQuery, setModelQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('all');
  const [styleFilter, setStyleFilter] = useState('all');
  const [bodyStatusFilter, setBodyStatusFilter] = useState<'all' | 'replaced' | 'original'>('all');
  const [shopVendorFilter, setShopVendorFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'recommended' | 'price_asc' | 'price_desc'>('recommended');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([fetchCustomiseListingsApi(), fetchCustomiseServicesApi()]).then(
      ([listRes, svcRes]) => {
        if (cancelled) return;
        const localFallback = allListings.filter(
          (l) => l.status === 'Active' && Boolean(l.isCustomised || l.customisationSpec)
        );
        setCustomListings(
          listRes.ok && listRes.data?.listings && listRes.data.listings.length > 0
            ? listRes.data.listings
            : localFallback
        );
        const loadedServices = svcRes.ok && svcRes.data?.services ? svcRes.data.services : [];
        setServices(loadedServices);
        if (!selectedVendorId && loadedServices[0]?.vendorId) {
          setSelectedVendorId(loadedServices[0].vendorId);
          setSelectedServiceId(loadedServices[0].id);
        }
        setLoading(false);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [allListings]);

  const filterMeta = useMemo(() => {
    const brands = Array.from(
      new Set(customListings.map((l) => l.customisationSpec?.originalManufacturer || l.brand).filter(Boolean))
    );
    const styles = Array.from(
      new Set(
        customListings
          .map((l) => l.customisationSpec?.requestedFinish || l.customisationSpec?.conversionStyle)
          .filter(Boolean) as string[]
      )
    );
    const vendorNames = Array.from(
      new Set(customListings.map((l) => ({ id: l.sellerId, name: l.sellerName })))
    ).filter((v, idx, arr) => arr.findIndex((x) => x.id === v.id) === idx);
    const states = Array.from(
      new Set(customListings.map((l) => l.sellerState).filter(Boolean) as string[])
    );
    return { brands, styles, vendorNames, states };
  }, [customListings]);

  const filteredCustomListings = useMemo(() => {
    const maxPrice = Number(maxPriceFilter);
    const q = modelQuery.trim().toLowerCase();
    const list = customListings.filter((item) => {
      const baseMfg = item.customisationSpec?.originalManufacturer || item.brand;
      const baseModel = item.customisationSpec?.originalModel || item.model;
      const finish = item.customisationSpec?.requestedFinish || item.customisationSpec?.conversionStyle || '';
      if (q) {
        const hay = `${item.title} ${baseMfg} ${baseModel} ${finish}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (brandFilter !== 'all' && baseMfg.toLowerCase() !== brandFilter.toLowerCase()) return false;
      if (styleFilter !== 'all' && !finish.toLowerCase().includes(styleFilter.toLowerCase())) return false;
      if (bodyStatusFilter === 'replaced' && !isBodyReplacedListing(item)) return false;
      if (bodyStatusFilter === 'original' && isBodyReplacedListing(item)) return false;
      if (shopVendorFilter !== 'all' && item.sellerId !== shopVendorFilter) return false;
      if (
        stateFilter !== 'all' &&
        (!item.sellerState ||
          normalizeNigerianState(item.sellerState) !== normalizeNigerianState(stateFilter))
      ) {
        return false;
      }
      if (Number.isFinite(maxPrice) && maxPrice > 0 && item.price > maxPrice) return false;
      return true;
    });

    if (sortOrder === 'price_asc') return [...list].sort((a, b) => a.price - b.price);
    if (sortOrder === 'price_desc') return [...list].sort((a, b) => b.price - a.price);
    return list;
  }, [
    customListings,
    modelQuery,
    brandFilter,
    styleFilter,
    bodyStatusFilter,
    shopVendorFilter,
    stateFilter,
    maxPriceFilter,
    sortOrder,
  ]);

  const handlePhotoSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, 6 - referencePhotos.length);
    const chosen = Array.from(files).slice(0, remainingSlots);
    const encoded: string[] = [];

    for (const file of chosen) {
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('read failed'));
          reader.readAsDataURL(file);
        });
        const compressed = await new Promise<string>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(dataUrl.slice(0, 340_000));
              return;
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.65));
          };
          img.onerror = () => resolve(dataUrl.slice(0, 340_000));
          img.src = dataUrl;
        });
        if (compressed) encoded.push(compressed);
      } catch {
        // skip unreadable file
      }
    }
    if (encoded.length > 0) {
      setReferencePhotos((prev) => [...prev, ...encoded].slice(0, 6));
    }
  };

  const vendorServices = services.filter(
    (s) => !selectedVendorId || s.vendorId === selectedVendorId
  );

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmittedRequestNum(null);

    if (viewerRole === 'visitor' || !getAuthSessionToken()) {
      onOpenAuthModal(
        'login',
        'Sign in to submit a tracked customisation request and approve quotes before work starts.'
      );
      return;
    }

    if (!selectedVendorId) {
      setFormError('Select an approved vendor storefront first.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createCustomiseRequestApi({
        vendorId: selectedVendorId,
        serviceId: selectedServiceId || null,
        mode,
        originalManufacturer: originalManufacturer.trim(),
        originalModel: originalModel.trim(),
        requestedFinish: requestedFinish.trim(),
        workScope: workScope.trim(),
        referenceImageIds: referencePhotos,
        deliveryMethod,
      });
      if (!res.ok || !res.data?.request) {
        setFormError(res.error || 'Unable to submit customisation request.');
        return;
      }
      setSubmittedRequestNum(res.data.request.requestNumber);
      setRequestedFinish('');
      setWorkScope('');
      setReferencePhotos([]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="customise-marketplace-view"
      className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#24212B] hover:text-[#A981FF]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        {viewerRole === 'buyer' && (
          <button
            type="button"
            onClick={onOpenMyRequests}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#EAE6F0] hover:border-[#A981FF] text-xs font-semibold text-[#24212B]"
          >
            <ClipboardList className="w-4 h-4 text-[#A981FF]" />
            My Customisation Requests
          </button>
        )}
      </div>

      {/* Hero Header */}
      <section className="rounded-2xl bg-[#24212B] text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0BCFC]">
            <Wrench className="w-4 h-4" />
            UrPlug Customise Marketplace
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
            Bespoke Hardware Finishes With Full Original-Model Honesty
          </h1>
          <p className="text-xs sm:text-sm text-[#D0BCFC]/90 leading-relaxed">
            Shop verified vendor-customised builds or commission custom housing conversions, colour finishes, and engraving. Every listing names its original base hardware and retains masked intake records.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('shop')}
            className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors min-h-[42px] ${
              activeTab === 'shop'
                ? 'bg-[#A981FF] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            Shop Customised Devices
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('request')}
            className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors min-h-[42px] ${
              activeTab === 'request'
                ? 'bg-[#A981FF] text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            Request a Customisation
          </button>
        </div>
      </section>

      {activeTab === 'shop' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-[#24212B]">
                Verified Customised Builds ({filteredCustomListings.length})
              </h2>
              <p className="text-xs text-[#716B7B]">
                Every build discloses its original manufacturer, original model, modified parts, and warranty impact.
              </p>
            </div>
          </div>

          {/* Filter Bar for Customised Devices */}
          <div
            data-testid="customise-shop-filters"
            className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs"
          >
            <input
              type="text"
              value={modelQuery}
              onChange={(e) => setModelQuery(e.target.value)}
              placeholder="Search original model or finish..."
              aria-label="Search customised devices by original model or finish"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            />
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              aria-label="Filter by original brand"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            >
              <option value="all">All Brands</option>
              {filterMeta.brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select
              value={styleFilter}
              onChange={(e) => setStyleFilter(e.target.value)}
              aria-label="Filter by customisation style"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            >
              <option value="all">All Custom Finishes</option>
              {filterMeta.styles.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={bodyStatusFilter}
              onChange={(e) => setBodyStatusFilter(e.target.value as 'all' | 'replaced' | 'original')}
              aria-label="Filter by replaced-body status"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            >
              <option value="all">Housing: All Types</option>
              <option value="replaced">Replaced-Body Builds Only</option>
              <option value="original">Original Shell Finish Only</option>
            </select>
            <select
              value={shopVendorFilter}
              onChange={(e) => setShopVendorFilter(e.target.value)}
              aria-label="Filter by vendor"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            >
              <option value="all">All Verified Vendors</option>
              {filterMeta.vendorNames.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              aria-label="Filter by vendor state"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            >
              <option value="all">All Locations</option>
              {filterMeta.states.map((st) => (
                <option key={st} value={st}>
                  {getShortStateLabel(st)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              value={maxPriceFilter}
              onChange={(e) => setMaxPriceFilter(e.target.value)}
              placeholder="Max Price (₦)"
              aria-label="Maximum price in Naira"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as any)}
              aria-label="Sort customised devices"
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
            >
              <option value="recommended">Sort: Recommended</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 text-center text-xs text-[#716B7B]">
              Loading customised devices...
            </div>
          ) : filteredCustomListings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 text-center space-y-3">
              <Wrench className="w-8 h-8 text-[#A981FF] mx-auto" />
              <div className="text-sm font-semibold text-[#24212B]">
                No custom-built units match your selected filters
              </div>
              <p className="text-xs text-[#716B7B] max-w-md mx-auto">
                Reset filters or switch to &ldquo;Request a Customisation&rdquo; to commission a tailored build directly from an approved UrPlug vendor.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('request')}
                className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold"
              >
                Request Customisation Quote
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCustomListings.map((item) => {
                const spec = item.customisationSpec;
                const hasBodyReplacement = isBodyReplacedListing(item);
                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] transition-colors overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative bg-[#FAF8F4] h-48 flex items-center justify-center p-4">
                        <SmartImage
                          src={item.images?.[0]}
                          alt={item.title}
                          category={item.category}
                          className="max-h-full max-w-full object-contain"
                        />
                        <div className="absolute top-3 left-3 flex flex-wrap gap-1">
                          <span className="px-2.5 py-1 rounded-md bg-[#24212B] text-white text-[10px] font-semibold tracking-wide">
                            CUSTOMISED
                          </span>
                          {hasBodyReplacement && (
                            <span className="px-2 py-1 rounded-md bg-[#A981FF] text-white text-[10px] font-semibold tracking-wide">
                              BODY REPLACED
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="p-4 space-y-2 text-xs">
                        <div className="text-[11px] font-medium text-[#716B7B]">
                          {item.sellerName} · {item.sellerState || 'Nigeria'}
                        </div>
                        <h3 className="text-sm font-semibold text-[#24212B] leading-snug">
                          {item.title}
                        </h3>
                        <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#24212B] space-y-1">
                          <div className="font-semibold">
                            Customised Build · Base Model:{' '}
                            {spec?.originalManufacturer || item.brand}{' '}
                            {spec?.originalModel || item.model}
                          </div>
                          {spec?.modifiedParts && spec.modifiedParts.length > 0 && (
                            <div className="text-[#4A4356]">
                              Modified: {spec.modifiedParts.join(', ')}
                            </div>
                          )}
                          {spec?.originalPartsRetained && spec.originalPartsRetained.length > 0 && (
                            <div className="text-[#4A4356]">
                              Original Retained: {spec.originalPartsRetained.join(', ')}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="p-4 pt-0 flex items-center justify-between gap-2">
                      <div className="text-base font-semibold text-[#24212B] tabular-nums">
                        {formatNaira(item.price)}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onViewDetails(item)}
                          className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-xs font-medium text-[#24212B]"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddToCart(item)}
                          className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white text-xs font-semibold"
                        >
                          Add to Cart
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Services Catalog */}
          <div className="lg:col-span-5 space-y-3">
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
              <h2 className="text-base font-semibold text-[#24212B]">
                Verified Customisation Services ({services.length})
              </h2>
              <p className="text-[#716B7B]">
                Select a service below to pre-fill the request form, or choose any approved vendor storefront.
              </p>

              {services.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-[#716B7B]">
                  Vendors can publish customisation services in Seller Dashboard. You can still request a custom quote directly using the form.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {services.map((svc) => {
                    const isSelected = selectedServiceId === svc.id;
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => {
                          setSelectedVendorId(svc.vendorId);
                          setSelectedServiceId(svc.id);
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-colors space-y-1.5 ${
                          isSelected
                            ? 'bg-[#F5F0FF] border-[#A981FF]'
                            : 'bg-[#FAF8F4] border-[#EAE6F0] hover:border-[#D0BCFC]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#24212B]">{svc.title}</span>
                          <span className="font-semibold text-[#7E4EF2] tabular-nums shrink-0">
                            {svc.basePriceNaira > 0
                              ? `From ${formatNaira(svc.basePriceNaira)}`
                              : 'Quote Based'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#716B7B]">
                          {svc.vendorName || 'Verified Vendor'} · ~{svc.turnaroundDays} days ·{' '}
                          {svc.workmanshipWarrantyMonths}m workmanship warranty
                        </div>
                        <p className="text-[11px] text-[#4A4356] line-clamp-2">{svc.description}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Quote Request Form */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-4 text-xs">
            <div>
              <h2 className="text-base font-semibold text-[#24212B]">
                Submit a Customisation Quote Request
              </h2>
              <p className="text-[#716B7B] mt-0.5">
                You review and approve the vendor&apos;s quotation and any scope changes before payment or work proceeds.
              </p>
            </div>

            {submittedRequestNum && (
              <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Request {submittedRequestNum} submitted to vendor
                </div>
                <p>
                  Track vendor quotations, handover serial verification (masked), progress photos, and scope changes inside My Customisation Requests.
                </p>
                <button
                  type="button"
                  onClick={onOpenMyRequests}
                  className="px-3.5 py-2 rounded-xl bg-[#24212B] text-white font-semibold text-xs"
                >
                  Open My Customisation Requests
                </button>
              </div>
            )}

            {formError && (
              <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmitRequest} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Approved Vendor Store *
                  </label>
                  <select
                    required
                    value={selectedVendorId}
                    onChange={(e) => {
                      setSelectedVendorId(e.target.value);
                      setSelectedServiceId('');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-[#24212B]"
                  >
                    {approvedVendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.state})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Service Option (Optional)
                  </label>
                  <select
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-[#24212B]"
                  >
                    <option value="">General Custom Quote Request</option>
                    {vendorServices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#24212B] mb-1">Device Source *</label>
                  <select
                    value={mode}
                    onChange={(e) =>
                      setMode(e.target.value as 'customer_owned' | 'vendor_supplied')
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-[#24212B]"
                  >
                    <option value="customer_owned">I am sending my own device</option>
                    <option value="vendor_supplied">Vendor supplies the base device</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Handover / Delivery Preference
                  </label>
                  <select
                    value={deliveryMethod}
                    onChange={(e) =>
                      setDeliveryMethod(
                        e.target.value as 'usedright_delivery' | 'physical_pickup'
                      )
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-[#24212B]"
                  >
                    <option value="usedright_delivery">Courier / Managed Dispatch</option>
                    <option value="physical_pickup">In-Store Handover &amp; Pickup</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Original Manufacturer *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={originalManufacturer}
                    onChange={(e) => setOriginalManufacturer(e.target.value)}
                    placeholder="e.g. Apple, Sony, Samsung"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Original Base Model *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={originalModel}
                    onChange={(e) => setOriginalModel(e.target.value)}
                    placeholder="e.g. iPhone 13 Pro, PS5 DualSense"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#24212B] mb-1">
                  Requested Finish / Conversion *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={requestedFinish}
                  onChange={(e) => setRequestedFinish(e.target.value)}
                  placeholder="e.g. Matte Titanium Gold Housing + Engraved Backplate"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#24212B] mb-1">
                  Detailed Scope &amp; Expectations *
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={workScope}
                  onChange={(e) => setWorkScope(e.target.value)}
                  placeholder="Describe colour, parts, battery/screen condition requirements, and any custom text..."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4]"
                />
              </div>

              {/* Device Condition & Reference Design Image Upload */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-medium text-[#24212B]">
                    Device Condition &amp; Reference Design Photos (Optional, up to 6)
                  </label>
                  <span className="text-[11px] text-[#716B7B]">
                    {referencePhotos.length}/6 attached
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {referencePhotos.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative w-16 h-16 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] overflow-hidden"
                    >
                      <img
                        src={src}
                        alt={`Reference upload ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setReferencePhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove photo ${idx + 1}`}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#24212B]/85 text-white flex items-center justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {referencePhotos.length < 6 && (
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-dashed border-[#A981FF] bg-[#F5F0FF] hover:bg-[#EAE1FF] text-xs font-semibold text-[#24212B]">
                      <Camera className="w-4 h-4 text-[#7E4EF2]" />
                      <span>Upload Photos</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        data-testid="customise-request-photo-input"
                        className="sr-only"
                        onChange={(e) => {
                          void handlePhotoSelect(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#7E4EF2] shrink-0 mt-0.5" />
                <span>
                  Customised customer-owned devices record a masked IMEI/serial intake log and photographic condition record before work begins. Any unexpected extra cost requires your explicit approval.
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto px-5 py-3 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white font-semibold disabled:opacity-50"
              >
                {submitting ? 'Submitting Request...' : 'Request Customisation Quote'}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
};

export default CustomiseView;
