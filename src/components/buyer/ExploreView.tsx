import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
  RotateCcw,
  Globe,
  CheckCircle2,
} from 'lucide-react';
import { SculptedIconBadge } from '../common/SculptedIconBadge';
import {
  AccessoryItem,
  Category,
  CosmeticGrade,
  DeviceListing,
  PlatformConfig,
  StarterPackDto,
  VendorStorefront,
} from '../../types/marketplace';
import {
  applyCatalogToolbarFilters,
  type CatalogPriceBucket,
  type CatalogSortOption,
  CatalogToolbarFilters,
  DEFAULT_CATALOG_TOOLBAR_FILTERS,
  getSubcategoriesForCategory,
  hasActiveCatalogFilters,
} from '../../utils/marketplace';
import {
  getShortStateLabel,
  NIGERIA_ALL_STATES,
  NIGERIAN_COMMERCIAL_HUBS,
  normalizeNigerianState,
} from '../../utils/nigerianStates';
import { getAdaptiveFilterKeysForCategory } from '../../utils/categorySchemas';
import { ProductCard, type ProductCardDeliveryQuote } from './ProductCard';
import { ProductComparisonModal } from './ProductComparisonModal';
import { PromoTag3DIcon, StarterPack3DIcon } from '../common/UrPlug3DIcons';
import type { CampaignDto } from '../../utils/apiClient';
import { usePreferredDeliveryLocation } from '../../hooks/usePreferredDeliveryLocation';

const BRANDS_BY_CATEGORY: Record<string, string[]> = {
  phones: ['Apple', 'Samsung', 'Google', 'OnePlus', 'Xiaomi'],
  laptops: ['Apple', 'HP', 'Dell', 'Lenovo', 'Asus', 'Acer'],
  gaming: ['Sony PlayStation', 'Microsoft Xbox', 'Nintendo', 'Valve', 'Asus'],
  cameras: ['Sony', 'Canon', 'Nikon', 'Fujifilm', 'Panasonic', 'GoPro'],
  tablets: ['Apple', 'Samsung', 'Lenovo', 'Microsoft'],
  smartwatches: ['Apple', 'Samsung', 'Garmin', 'Google'],
  audio: ['Apple', 'Sony', 'Bose', 'JBL', 'Sennheiser', 'Beats'],
  monitors: ['LG', 'Dell', 'Samsung', 'Asus', 'BenQ', 'Apple'],
  networking: ['TP-Link', 'Ubiquiti', 'Starlink', 'MikroTik', 'Huawei'],
  storage: ['Samsung', 'SanDisk', 'WD', 'Crucial', 'Lexar', 'Seagate'],
};

interface ExploreViewProps {
  listings: DeviceListing[];
  vendors?: VendorStorefront[];
  activeCampaigns?: CampaignDto[];
  starterPacks?: StarterPackDto[];
  platformConfig: PlatformConfig;
  customerState?: string;
  initialCategory?: Category | 'all';
  dealsOnly?: boolean;
  starterPacksOnly?: boolean;
  initialSearchQuery?: string;
  catalogFilters: CatalogToolbarFilters;
  onCatalogFiltersChange: (next: CatalogToolbarFilters) => void;
  onSelectDealsRoute?: () => void;
  onSelectStarterPacksRoute?: () => void;
  onSelectCategoryRoute?: (category: Category | 'all') => void;
  onViewDetails: (item: DeviceListing) => void;
  onQuickView?: (item: DeviceListing, triggerEl?: HTMLElement | null) => void;
  onAddToCart: (item: DeviceListing, accessories?: AccessoryItem[]) => void;
  onAddStarterPackToCart?: (pack: StarterPackDto) => void;
  onViewVendorStorefront?: (vendorId: string) => void;
  savedItemIds: string[];
  onToggleSave: (id: string) => void;
  onBack?: () => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  listings,
  vendors,
  activeCampaigns = [],
  starterPacks = [],
  platformConfig,
  customerState,
  initialCategory = 'all',
  dealsOnly = false,
  starterPacksOnly = false,
  initialSearchQuery = '',
  catalogFilters,
  onCatalogFiltersChange,
  onSelectDealsRoute,
  onSelectStarterPacksRoute,
  onSelectCategoryRoute,
  onViewDetails,
  onQuickView,
  onAddToCart,
  onAddStarterPackToCart,
  onViewVendorStorefront,
  savedItemIds,
  onToggleSave,
  onBack,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [selectedCategory, setSelectedCategory] = useState<Category | 'all'>(initialCategory);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('all');
  const [dealsFilterActive, setDealsFilterActive] = useState<boolean>(dealsOnly);
  const [starterPacksFilterActive, setStarterPacksFilterActive] = useState<boolean>(starterPacksOnly);
  const [minBatteryHealth, setMinBatteryHealth] = useState<number>(0);
  const [selectedRam, setSelectedRam] = useState<string>('all');
  const [hasDisclosedFaultsOnly, setHasDisclosedFaultsOnly] = useState<boolean>(false);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const { location: preferredLocation, updateLocation: updatePreferredLocation } =
    usePreferredDeliveryLocation();
  const [batchQuotes, setBatchQuotes] = useState<Record<string, ProductCardDeliveryQuote>>({});
  const [deliveryFilterMode, setDeliveryFilterMode] = useState<
    'all' | 'delivers_to_me' | 'free_delivery' | 'same_day'
  >('all');
  const [availabilityFilters, setAvailabilityFilters] = useState<
    Array<'online_now' | 'accepting_orders' | 'available_for_delivery' | 'preorder_available'>
  >([]);
  const [backendMatchingIds, setBackendMatchingIds] = useState<string[] | null>(null);

  const toggleAvailabilityFilter = (
    key: 'online_now' | 'accepting_orders' | 'available_for_delivery' | 'preorder_available'
  ) => {
    setAvailabilityFilters((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  useEffect(() => {
    setSelectedCategory(initialCategory);
    setSelectedSubcategory('all');
  }, [initialCategory]);

  useEffect(() => {
    setDealsFilterActive(dealsOnly);
  }, [dealsOnly]);

  useEffect(() => {
    setStarterPacksFilterActive(starterPacksOnly);
  }, [starterPacksOnly]);

  useEffect(() => {
    setSearchQuery(initialSearchQuery);
  }, [initialSearchQuery]);

  // Close sheet on Escape and lock body scroll while open
  useEffect(() => {
    if (!filtersSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [filtersSheetOpen]);

  const enabledCategories = platformConfig.categories.filter(
    (c) =>
      c.enabled &&
      (c.id as string) !== 'other_tech' &&
      c.id !== 'computer_accessories'
  );

  const availableSubcategories = useMemo(
    () => (selectedCategory === 'all' ? [] : getSubcategoriesForCategory(selectedCategory)),
    [selectedCategory]
  );

  const adaptiveKeys = useMemo(
    () => getAdaptiveFilterKeysForCategory(selectedCategory),
    [selectedCategory]
  );

  const showPhoneFilters = selectedCategory === 'phones';
  const showLaptopRamFilter = selectedCategory === 'laptops';
  const showStorageFilter =
    selectedCategory === 'all' ||
    selectedCategory === 'phones' ||
    selectedCategory === 'laptops' ||
    selectedCategory === 'tablets' ||
    selectedCategory === 'gaming' ||
    adaptiveKeys.includes('storage') ||
    adaptiveKeys.includes('storageCapacity');

  const brandOptions =
    BRANDS_BY_CATEGORY[selectedCategory] || [
      'Apple',
      'Samsung',
      'Google',
      'HP',
      'Dell',
      'Lenovo',
      'Sony PlayStation',
      'Canon',
      'LG',
    ];

  // Clear category-specific filters cleanly when switching to a category that does not support them
  const handleSelectCategory = (cat: Category | 'all') => {
    setDealsFilterActive(false);
    setStarterPacksFilterActive(false);
    setSelectedCategory(cat);
    setSelectedSubcategory('all');
    const nextFilters: CatalogToolbarFilters = { ...catalogFilters, specialDiscovery: undefined };
    if (cat !== 'all' && cat !== 'phones') {
      nextFilters.simFilter = 'all';
      nextFilters.batteryFilter = 'all';
      nextFilters.screenFilter = 'all';
      setMinBatteryHealth(0);
    }
    if (cat !== 'all' && cat !== 'laptops') {
      setSelectedRam('all');
    }
    onCatalogFiltersChange(nextFilters);
    onSelectCategoryRoute?.(cat);
  };

  void starterPacks;
  void onAddStarterPackToCart;
  void onViewVendorStorefront;

  const baseExtraOptions = useMemo(
    () => ({
      category: selectedCategory,
      subcategory: selectedSubcategory !== 'all' ? selectedSubcategory : undefined,
      dealsOnly: dealsFilterActive,
      starterPacksOnly: starterPacksFilterActive,
      searchQuery,
      minBatteryHealth: minBatteryHealth > 0 ? minBatteryHealth : undefined,
      ram: selectedRam !== 'all' ? [selectedRam] : undefined,
      hasDisclosedFaultsOnly,
    }),
    [
      selectedCategory,
      selectedSubcategory,
      dealsFilterActive,
      starterPacksFilterActive,
      searchQuery,
      minBatteryHealth,
      selectedRam,
      hasDisclosedFaultsOnly,
    ]
  );

  // Fulfilment counts computed for the current category/search/filters so the segmented switch stays honest
  const fulfilmentCounts = useMemo(() => {
    const allMatching = applyCatalogToolbarFilters(
      listings,
      { ...catalogFilters, availability: 'all' },
      platformConfig,
      baseExtraOptions,
      vendors,
      activeCampaigns
    );
    let ready = 0;
    let preorder = 0;
    for (const item of allMatching) {
      if ((item as { availabilityType?: string }).availabilityType === 'preorder') {
        preorder += 1;
      } else {
        ready += 1;
      }
    }
    return { all: allMatching.length, ready, preorder };
  }, [listings, catalogFilters, platformConfig, baseExtraOptions, vendors, activeCampaigns]);

  const filtered = useMemo(() => {
    return applyCatalogToolbarFilters(
      listings,
      catalogFilters,
      platformConfig,
      baseExtraOptions,
      vendors,
      activeCampaigns
    );
  }, [listings, vendors, activeCampaigns, catalogFilters, platformConfig, baseExtraOptions]);

  const handleReset = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedSubcategory('all');
    setDealsFilterActive(false);
    setStarterPacksFilterActive(false);
    setMinBatteryHealth(0);
    setSelectedRam('all');
    setHasDisclosedFaultsOnly(false);
    setDeliveryFilterMode('all');
    setAvailabilityFilters([]);
    setBackendMatchingIds(null);
    onCatalogFiltersChange(DEFAULT_CATALOG_TOOLBAR_FILTERS);
  };

  const activeAvailability = catalogFilters.availability || 'all';

  const activeCategoryLabel =
    catalogFilters.specialDiscovery === 'customised_phones'
      ? 'Customised Phones'
      : catalogFilters.specialDiscovery === 'replaced_body_phones'
      ? 'Replaced-Body Phones'
      : starterPacksFilterActive
      ? 'Starter Packs & Bundles'
      : dealsFilterActive
      ? 'Latest Deals & Holiday Offers'
      : activeAvailability === 'preorder' && selectedCategory === 'all'
      ? 'Shop Pre-orders'
      : activeAvailability === 'ready_stock' && selectedCategory === 'all'
      ? 'Ready for Delivery'
      : selectedCategory === 'all'
      ? 'Explore Devices'
      : selectedCategory === 'computer_accessories'
      ? 'Accessories'
      : enabledCategories.find((c) => c.id === selectedCategory)?.label || 'Explore';

  const activeSheetFilterCount = useMemo(() => {
    let count = 0;
    if (catalogFilters.brand !== 'all') count += 1;
    if (catalogFilters.storage !== 'all') count += 1;
    if (catalogFilters.priceBucket !== 'all') count += 1;
    if (catalogFilters.locationState !== 'all') count += 1;
    if (catalogFilters.grade !== 'all') count += 1;
    if (catalogFilters.functionalStatus && catalogFilters.functionalStatus !== 'all') count += 1;
    if (showPhoneFilters && catalogFilters.simFilter && catalogFilters.simFilter !== 'all') count += 1;
    if (showPhoneFilters && catalogFilters.batteryFilter && catalogFilters.batteryFilter !== 'all') count += 1;
    if (showPhoneFilters && catalogFilters.screenFilter && catalogFilters.screenFilter !== 'all') count += 1;
    if (showPhoneFilters && minBatteryHealth > 0) count += 1;
    if (showLaptopRamFilter && selectedRam !== 'all') count += 1;
    if (catalogFilters.originReviewedOnly) count += 1;
    if (hasDisclosedFaultsOnly) count += 1;
    return count;
  }, [catalogFilters, showPhoneFilters, showLaptopRamFilter, minBatteryHealth, selectedRam, hasDisclosedFaultsOnly]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onClear: () => void }> = [];
    if (searchQuery.trim()) {
      chips.push({
        id: 'search',
        label: `Search: "${searchQuery.trim()}"`,
        onClear: () => setSearchQuery(''),
      });
    }
    if (activeAvailability === 'preorder') {
      chips.push({
        id: 'availability',
        label: 'Pre-order',
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, availability: 'all' }),
      });
    } else if (activeAvailability === 'ready_stock') {
      chips.push({
        id: 'availability',
        label: 'Ready for Delivery',
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, availability: 'all' }),
      });
    }
    if (selectedCategory !== 'all') {
      chips.push({
        id: 'category',
        label:
          selectedCategory === 'computer_accessories'
            ? 'Accessories'
            : enabledCategories.find((c) => c.id === selectedCategory)?.label || selectedCategory,
        onClear: () => handleSelectCategory('all'),
      });
    }
    if (selectedSubcategory !== 'all') {
      chips.push({
        id: 'subcategory',
        label: selectedSubcategory,
        onClear: () => setSelectedSubcategory('all'),
      });
    }
    if (dealsFilterActive) {
      chips.push({
        id: 'deals',
        label: 'Latest Deals',
        onClear: () => setDealsFilterActive(false),
      });
    }
    if (starterPacksFilterActive) {
      chips.push({
        id: 'starter_packs',
        label: 'Starter Packs',
        onClear: () => setStarterPacksFilterActive(false),
      });
    }
    if (catalogFilters.brand !== 'all') {
      chips.push({
        id: 'brand',
        label: `Brand: ${catalogFilters.brand}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, brand: 'all' }),
      });
    }
    if (catalogFilters.storage !== 'all') {
      chips.push({
        id: 'storage',
        label: `Storage: ${catalogFilters.storage}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, storage: 'all' }),
      });
    }
    if (catalogFilters.priceBucket !== 'all') {
      const priceLabels: Record<string, string> = {
        under_300k: 'Under ₦300k',
        '300k_600k': '₦300k – ₦600k',
        '600k_1m': '₦600k – ₦1M',
        above_1m: 'Over ₦1M',
      };
      chips.push({
        id: 'price',
        label: priceLabels[catalogFilters.priceBucket] || catalogFilters.priceBucket,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, priceBucket: 'all' }),
      });
    }
    if (catalogFilters.locationState !== 'all') {
      chips.push({
        id: 'state',
        label: `Location: ${getShortStateLabel(catalogFilters.locationState)}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, locationState: 'all' }),
      });
    }
    if (catalogFilters.grade !== 'all') {
      const gradeNames: Record<string, string> = {
        'Grade A': 'Excellent',
        'Grade B': 'Very Good',
        'Grade C': 'Good',
      };
      chips.push({
        id: 'grade',
        label: `Condition: ${gradeNames[catalogFilters.grade] || catalogFilters.grade}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, grade: 'all' }),
      });
    }
    if (catalogFilters.functionalStatus && catalogFilters.functionalStatus !== 'all') {
      chips.push({
        id: 'functional',
        label: catalogFilters.functionalStatus,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, functionalStatus: 'all' }),
      });
    }
    if (catalogFilters.simFilter && catalogFilters.simFilter !== 'all') {
      chips.push({
        id: 'sim',
        label: `SIM: ${catalogFilters.simFilter.replace(/_/g, ' ')}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, simFilter: 'all' }),
      });
    }
    if (catalogFilters.batteryFilter && catalogFilters.batteryFilter !== 'all') {
      chips.push({
        id: 'battery_origin',
        label: `Battery: ${catalogFilters.batteryFilter}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, batteryFilter: 'all' }),
      });
    }
    if (catalogFilters.screenFilter && catalogFilters.screenFilter !== 'all') {
      chips.push({
        id: 'screen_origin',
        label: `Screen: ${catalogFilters.screenFilter}`,
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, screenFilter: 'all' }),
      });
    }
    if (minBatteryHealth > 0) {
      chips.push({
        id: 'min_battery',
        label: `Battery ${minBatteryHealth}%+`,
        onClear: () => setMinBatteryHealth(0),
      });
    }
    if (selectedRam !== 'all') {
      chips.push({
        id: 'ram',
        label: `RAM: ${selectedRam}`,
        onClear: () => setSelectedRam('all'),
      });
    }
    if (catalogFilters.originReviewedOnly) {
      chips.push({
        id: 'origin',
        label: 'Origin evidence reviewed',
        onClear: () => onCatalogFiltersChange({ ...catalogFilters, originReviewedOnly: false }),
      });
    }
    if (hasDisclosedFaultsOnly) {
      chips.push({
        id: 'faults',
        label: 'Disclosed issues only',
        onClear: () => setHasDisclosedFaultsOnly(false),
      });
    }
    return chips;
  }, [
    searchQuery,
    activeAvailability,
    selectedCategory,
    selectedSubcategory,
    dealsFilterActive,
    starterPacksFilterActive,
    catalogFilters,
    minBatteryHealth,
    selectedRam,
    hasDisclosedFaultsOnly,
    enabledCategories,
    onCatalogFiltersChange,
  ]);

  const anyExtraDirty =
    hasActiveCatalogFilters(catalogFilters) ||
    searchQuery.trim() !== '' ||
    selectedSubcategory !== 'all' ||
    starterPacksFilterActive ||
    dealsFilterActive ||
    minBatteryHealth > 0 ||
    selectedRam !== 'all' ||
    hasDisclosedFaultsOnly ||
    deliveryFilterMode !== 'all' ||
    availabilityFilters.length > 0;

  const filteredIdsKey = useMemo(
    () => filtered.slice(0, 80).map((it) => it.id).join(','),
    [filtered]
  );

  const availabilityFiltersKey = useMemo(
    () => [...availabilityFilters].sort().join(','),
    [availabilityFilters]
  );

  useEffect(() => {
    if (!filteredIdsKey || !preferredLocation.state) {
      setBackendMatchingIds(null);
      return;
    }
    let active = true;
    fetch('/api/delivery/quotes/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        destinationState: preferredLocation.state,
        destinationCity: preferredLocation.city || null,
        listingIds: filteredIdsKey.split(','),
        availabilityFilters: availabilityFiltersKey ? availabilityFiltersKey.split(',') : [],
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.quotesByListingId) {
          setBatchQuotes(data.quotesByListingId);
        }
        if (availabilityFiltersKey && Array.isArray(data.matchingListingIds)) {
          setBackendMatchingIds(data.matchingListingIds);
        } else {
          setBackendMatchingIds(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [filteredIdsKey, preferredLocation.state, preferredLocation.city, availabilityFiltersKey]);

  const displayedListings = useMemo(() => {
    const allowedSet =
      availabilityFilters.length > 0 && backendMatchingIds !== null
        ? new Set(backendMatchingIds)
        : null;
    return filtered.filter((item) => {
      if (allowedSet && !allowedSet.has(item.id)) return false;
      if (deliveryFilterMode === 'all') return true;
      const q = batchQuotes[item.id];
      if (!q) return deliveryFilterMode === 'delivers_to_me';
      if (deliveryFilterMode === 'delivers_to_me') {
        return q.deliveryEstimate?.available !== false;
      }
      if (deliveryFilterMode === 'free_delivery') {
        return q.authoritative && Boolean(q.deliveryEstimate?.isFree);
      }
      if (deliveryFilterMode === 'same_day') {
        return Boolean(q.sameDayEstimate?.eligible);
      }
      return true;
    });
  }, [filtered, deliveryFilterMode, batchQuotes, availabilityFilters.length, backendMatchingIds]);

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-5 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-12 space-y-4 min-w-0">
      {/* Clean Top Discovery Control Card */}
      <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5 sm:p-5 space-y-3.5">
        {/* Title Row */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                className="mt-0.5 w-8 h-8 rounded-full border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] flex items-center justify-center text-[#211B2B] shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {dealsFilterActive && !starterPacksFilterActive && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#24212B] border border-[#A981FF]/60 text-[10px] font-semibold text-white whitespace-nowrap shrink-0">
                    DEALS
                  </span>
                )}
                {starterPacksFilterActive && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#A981FF] text-[10px] font-semibold text-white whitespace-nowrap shrink-0">
                    <StarterPack3DIcon className="w-4 h-4 shrink-0" />
                    STARTER PACKS
                  </span>
                )}
                {activeAvailability === 'preorder' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#30102F] border border-[#A981FF]/60 text-[10px] font-semibold text-white whitespace-nowrap shrink-0">
                    <Globe className="w-3 h-3 text-[#D0BCFC]" aria-hidden="true" />
                    PRE-ORDER
                  </span>
                )}
                <h1 className="text-lg sm:text-xl font-semibold text-[#211B2B] truncate">
                  {activeCategoryLabel}
                </h1>
              </div>
              <p className="text-xs text-[#716B7B] mt-0.5 flex flex-wrap items-center gap-1.5">
                <span>
                  {activeAvailability === 'preorder'
                    ? 'Devices sourced after checkout with clear timelines and status tracking.'
                    : activeAvailability === 'ready_stock'
                    ? 'Devices currently available in Nigeria for fast dispatch.'
                    : 'Compare Ready for Delivery and Pre-order tech from verified vendors.'}
                </span>
                {customerState &&
                  customerState !== 'all' &&
                  catalogFilters.locationState === 'all' && (
                    <button
                      type="button"
                      onClick={() =>
                        onCatalogFiltersChange({
                          ...catalogFilters,
                          locationState: normalizeNigerianState(customerState),
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FAF9FC] border border-[#EAE6F0] hover:border-[#A981FF] text-[11px] font-medium text-[#211B2B]"
                    >
                      <MapPin className="w-3 h-3 text-[#A981FF]" />
                      {getShortStateLabel(customerState)} only
                    </button>
                  )}
              </p>
            </div>
          </div>
        </div>

        {/* 1. Prominent Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#716B7B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search products by brand, model, or seller"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search iPhone 15, MacBook Pro M4, PS5, Sony camera..."
            className="w-full pl-10 pr-9 py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] focus:outline-none focus:border-[#A981FF] focus:bg-white"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear filter search"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#716B7B] hover:text-[#211B2B]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 2. Prominent Fulfilment Segmented Switch */}
        <div
          role="tablist"
          aria-label="Filter by fulfilment type"
          data-testid="explore-fulfilment-switch"
          className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#F5F2FA] border border-[#EAE6F0]"
        >
          {(
            [
              { key: 'all', label: 'All Devices', shortLabel: 'All Devices', count: fulfilmentCounts.all },
              { key: 'ready_stock', label: 'Ready for Delivery', shortLabel: 'Ready Stock', count: fulfilmentCounts.ready },
              { key: 'preorder', label: 'Pre-order', shortLabel: 'Pre-order', count: fulfilmentCounts.preorder },
            ] as const
          ).map((tab) => {
            const isActive = activeAvailability === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`explore-fulfilment-${tab.key}`}
                onClick={() =>
                  onCatalogFiltersChange({
                    ...catalogFilters,
                    availability: tab.key,
                  })
                }
                className={`px-2 sm:px-3 py-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-all flex items-center justify-center gap-1.5 min-h-[40px] ${
                  isActive
                    ? tab.key === 'preorder'
                      ? 'bg-[#30102F] text-white shadow-sm'
                      : 'bg-white text-[#211B2B] shadow-sm border border-[#D0BCFC]/70'
                    : 'text-[#4A4356] hover:text-[#211B2B]'
                }`}
              >
                {tab.key === 'preorder' && (
                  <Globe className={`w-3.5 h-3.5 shrink-0 hidden sm:inline ${isActive ? 'text-[#D0BCFC]' : 'text-[#7E4EF2]'}`} />
                )}
                {tab.key === 'ready_stock' && (
                  <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 hidden sm:inline ${isActive ? 'text-[#238653]' : 'text-[#716B7B]'}`} />
                )}
                <span className="sm:hidden truncate">{tab.shortLabel}</span>
                <span className="hidden sm:inline truncate">{tab.label}</span>
                <span
                  className={`hidden sm:inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                    isActive
                      ? tab.key === 'preorder'
                        ? 'bg-white/15 text-[#D0BCFC]'
                        : 'bg-[#F5F0FF] text-[#5B37B7]'
                      : 'bg-white/70 text-[#716B7B]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* 3. Horizontal Category Shortcut Pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => handleSelectCategory('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
              selectedCategory === 'all' &&
              !dealsFilterActive &&
              !starterPacksFilterActive &&
              !catalogFilters.specialDiscovery
                ? 'bg-[#A981FF] text-white'
                : 'bg-[#FAF9FC] border border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
            }`}
          >
            All Categories
          </button>

          {enabledCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => handleSelectCategory(cat.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                selectedCategory === cat.id &&
                !dealsFilterActive &&
                !starterPacksFilterActive &&
                !catalogFilters.specialDiscovery
                  ? 'bg-[#A981FF] text-white'
                  : 'bg-[#FAF9FC] border border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
              }`}
            >
              {cat.label}
            </button>
          ))}

          <button
            type="button"
            data-testid="explore-filter-starter-packs"
            onClick={() => {
              setStarterPacksFilterActive(true);
              setDealsFilterActive(false);
              setSelectedCategory('all');
              setSelectedSubcategory('all');
              onCatalogFiltersChange({ ...catalogFilters, specialDiscovery: undefined });
              onSelectStarterPacksRoute?.();
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1.5 shrink-0 ${
              starterPacksFilterActive
                ? 'bg-[#A981FF] text-white'
                : 'bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B] hover:border-[#A981FF]'
            }`}
          >
            <StarterPack3DIcon className="w-4 h-4 shrink-0" />
            Starter Packs
          </button>

          <button
            type="button"
            onClick={() => {
              setDealsFilterActive(true);
              setStarterPacksFilterActive(false);
              setSelectedCategory('all');
              setSelectedSubcategory('all');
              onCatalogFiltersChange({ ...catalogFilters, specialDiscovery: undefined });
              onSelectDealsRoute?.();
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1.5 shrink-0 ${
              dealsFilterActive
                ? 'bg-[#24212B] text-white border border-[#A981FF]'
                : 'bg-[#FAF8F4] border border-[#D0BCFC] text-[#24212B] hover:border-[#A981FF]'
            }`}
          >
            <PromoTag3DIcon className="w-4 h-4 shrink-0" />
            Latest Deals
          </button>
        </div>

        {/* Subcategory Pills when a specific category is selected */}
        {availableSubcategories.length > 0 && (
          <div data-testid="explore-subcategory-pills" className="flex flex-wrap gap-1.5 pt-2 border-t border-[#EAE6F0]">
            <button
              type="button"
              onClick={() => setSelectedSubcategory('all')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                selectedSubcategory === 'all'
                  ? 'bg-[#24212B] text-white'
                  : 'bg-[#FAF9FC] border border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
              }`}
            >
              All {enabledCategories.find((c) => c.id === selectedCategory)?.shortLabel || 'Types'}
            </button>
            {availableSubcategories.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSelectedSubcategory(sub.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  selectedSubcategory === sub.id
                    ? 'bg-[#24212B] text-white'
                    : 'bg-[#FAF9FC] border border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {/* 4. Compact Action Row: Single Filters Button + Separate Sort Control + Visible Result Count */}
        <div className="pt-2.5 border-t border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              data-testid="explore-open-filters-sheet"
              onClick={() => setFiltersSheetOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold min-h-[38px] transition-colors ${
                activeSheetFilterCount > 0
                  ? 'bg-[#F5F0FF] border-[#A981FF] text-[#30102F]'
                  : 'bg-[#FAF9FC] border-[#EAE6F0] text-[#211B2B] hover:border-[#A981FF]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#7E4EF2]" />
              <span>Filters</span>
              {activeSheetFilterCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#A981FF] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {activeSheetFilterCount}
                </span>
              )}
            </button>

            <span
              data-testid="explore-result-count"
              className="text-xs font-medium text-[#716B7B] tabular-nums whitespace-nowrap"
            >
              {filtered.length} listing{filtered.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {anyExtraDirty && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#4A4356] min-h-[38px]"
              >
                <RotateCcw className="w-3 h-3 text-[#7E4EF2]" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] min-h-[38px]">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#716B7B] shrink-0" />
              <select
                value={catalogFilters.sortBy}
                onChange={(e) =>
                  onCatalogFiltersChange({
                    ...catalogFilters,
                    sortBy: e.target.value as CatalogSortOption,
                  })
                }
                aria-label="Sort listings"
                data-testid="explore-sort-select"
                className="bg-transparent text-xs font-semibold text-[#211B2B] focus:outline-none cursor-pointer"
              >
                <option value="recommended">Recommended</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="top_rated">Highest Rated</option>
                <option value="deals_first">Best Deals First</option>
                <option value="newest">Newest Arrivals</option>
              </select>
            </div>
          </div>
        </div>

        {/* 5. Active Filter Chips */}
        {activeFilterChips.length > 0 && (
          <div data-testid="explore-active-chips" className="flex flex-wrap items-center gap-1.5 pt-1">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] font-medium text-[#30102F] hover:border-[#A981FF]"
              >
                <span>{chip.label}</span>
                <X className="w-3 h-3 text-[#7E4EF2]" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Grid (Full Width, Generous Card Breathing Room) */}
      {/* Location-Aware Delivery Quote Bar (never restricts national discovery) */}
      <div
        data-testid="explore-delivering-to-bar"
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#D0BCFC] bg-[#F5F0FF]/70 px-3.5 py-2.5 text-xs overflow-hidden"
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <MapPin className="w-3.5 h-3.5 text-[#5B37B7] shrink-0" />
            <span className="font-semibold text-[#24212B]">Delivering to</span>
          </div>
          <select
            aria-label="Choose your delivery state for live fees"
            data-testid="explore-destination-select"
            value={preferredLocation.state}
            onChange={(e) => updatePreferredLocation({ state: e.target.value })}
            className="w-full sm:w-auto max-w-full min-w-0 rounded-lg border border-[#D0BCFC] bg-white px-2 py-1 text-xs font-semibold text-[#24212B] focus:outline-none focus:border-[#A981FF] truncate"
          >
            {NIGERIA_ALL_STATES.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
          <span className="hidden lg:inline text-[11px] text-[#574D66] shrink-0">
            Showing live delivery fees nationwide across Nigeria
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 w-full">
          {(
            [
              { key: 'all', label: 'All Vendors' },
              { key: 'delivers_to_me', label: `Delivers to ${getShortStateLabel(preferredLocation.state)}` },
              { key: 'free_delivery', label: 'Free Delivery' },
              { key: 'same_day', label: 'Same-day' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.key}
              type="button"
              data-testid={`explore-delivery-chip-${chip.key}`}
              onClick={() => {
                setDeliveryFilterMode(chip.key);
                if (chip.key === 'all') {
                  setAvailabilityFilters([]);
                  setBackendMatchingIds(null);
                }
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                deliveryFilterMode === chip.key && (chip.key !== 'all' || availabilityFilters.length === 0)
                  ? 'bg-[#A981FF] text-white'
                  : 'bg-white border border-[#EAE6F0] text-[#4B4457] hover:border-[#A981FF]'
              }`}
            >
              {chip.label}
            </button>
          ))}
          <span className="hidden sm:inline text-[#D0BCFC] mx-0.5" aria-hidden="true">|</span>
          {(
            [
              { key: 'online_now', label: 'Online Now' },
              { key: 'accepting_orders', label: 'Open & Accepting Orders' },
              { key: 'available_for_delivery', label: 'Available for Delivery' },
              { key: 'preorder_available', label: 'Pre-order Available' },
            ] as const
          ).map((chip) => {
            const active = availabilityFilters.includes(chip.key);
            return (
              <button
                key={chip.key}
                type="button"
                aria-pressed={active}
                data-testid={`explore-availability-chip-${chip.key}`}
                onClick={() => toggleAvailabilityFilter(chip.key)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#24212B] text-white border border-[#24212B]'
                    : 'bg-white border border-[#D0BCFC] text-[#30102F] hover:border-[#A981FF]'
                }`}
              >
                {chip.key === 'online_now' && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-emerald-400' : 'bg-emerald-500'}`}
                    aria-hidden="true"
                  />
                )}
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {displayedListings.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[#211B2B]">
            {availabilityFilters.length > 0
              ? 'No listings match the selected vendor availability filters.'
              : deliveryFilterMode !== 'all'
              ? `No listings match "${deliveryFilterMode.replace(/_/g, ' ')}" for ${preferredLocation.state}.`
              : activeAvailability === 'preorder'
              ? 'No matching pre-order listings found.'
              : starterPacksFilterActive
              ? 'No matching Starter Packs found.'
              : 'No matching devices found.'}
          </p>
          <p className="text-xs text-[#716B7B]">
            Try clearing a filter or switching between All Devices, Ready for Delivery, and Pre-order.
          </p>
          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white text-xs font-semibold"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div
          data-testid="explore-grid-ambient-wash"
          className="rounded-3xl p-2.5 sm:p-4 bg-[radial-gradient(ellipse_at_top_left,rgba(208,188,252,0.24),transparent_52%),radial-gradient(ellipse_at_bottom_right,rgba(169,129,255,0.18),transparent_55%),#FAF8F4] border border-[#D0BCFC]/45"
        >
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
            {displayedListings.map((item) => {
              const inCompare = compareIds.includes(item.id);
              return (
                <div key={item.id} className="relative flex flex-col h-full">
                  <div className="flex-1 flex flex-col">
                    <ProductCard
                      listing={item}
                      vendors={vendors}
                      activeCampaigns={activeCampaigns}
                      deliveryQuote={batchQuotes[item.id] || null}
                      onViewDetails={onViewDetails}
                      onQuickView={onQuickView}
                      onAddToCart={onAddToCart}
                      isSaved={savedItemIds.includes(item.id)}
                      onToggleSave={onToggleSave}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={inCompare ? `Remove ${item.title} from compare` : `Add ${item.title} to compare`}
                    onClick={() =>
                      setCompareIds((prev) =>
                        prev.includes(item.id)
                          ? prev.filter((id) => id !== item.id)
                          : prev.length < 4
                          ? [...prev, item.id]
                          : prev
                      )
                    }
                    className={`mt-1.5 inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                      inCompare
                        ? 'border-[#A981FF] bg-[#A981FF] text-white'
                        : 'border-[#EAE6F0] bg-white text-[#665E73] hover:border-[#A981FF] hover:text-[#24212B]'
                    }`}
                  >
                    <SculptedIconBadge kind="scale" size="xs" tone={inCompare ? 'dark' : 'soft'} />
                    <span className="truncate">{inCompare ? 'Selected to Compare' : 'Compare Delivered Price'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {compareIds.length > 0 && (
        <div
          data-testid="explore-compare-bar"
          className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-2xl border border-[#A981FF] bg-[#24212B] px-4 py-2.5 text-white shadow-xl max-w-[92vw]"
        >
          <SculptedIconBadge kind="scale" size="sm" />
          <span className="text-xs font-medium whitespace-nowrap tabular-nums">
            {compareIds.length} / 4 selected
          </span>
          <button
            type="button"
            onClick={() => setCompareModalOpen(true)}
            className="rounded-xl bg-[#A981FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9062f7] whitespace-nowrap"
          >
            Compare ({compareIds.length})
          </button>
          <button
            type="button"
            onClick={() => setCompareIds([])}
            aria-label="Clear compare list"
            className="p-1 text-[#D0BCFC] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <ProductComparisonModal
        isOpen={compareModalOpen}
        onClose={() => setCompareModalOpen(false)}
        listingIds={compareIds}
        defaultDestinationState={
          preferredLocation.state || (catalogFilters.locationState !== 'all' ? catalogFilters.locationState : 'Lagos State')
        }
        onRemoveListing={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
        onViewProduct={(id) => {
          const found = listings.find((l) => l.id === id);
          if (found) onViewDetails(found);
        }}
        onVisitStorefront={
          onViewVendorStorefront
            ? (vendorId) => onViewVendorStorefront(vendorId)
            : undefined
        }
        onAddToCart={(id) => {
          const found = listings.find((l) => l.id === id);
          if (found) onAddToCart(found);
        }}
      />

      {/* Accessible Category-Scoped Filters Bottom Sheet Modal */}
      {filtersSheetOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-[#211B2B]/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Filter devices"
          data-testid="explore-filters-sheet"
          onClick={() => setFiltersSheetOpen(false)}
        >
          <div
            className="w-full md:max-w-lg max-h-[88vh] flex flex-col bg-white rounded-t-3xl md:rounded-3xl shadow-2xl border border-[#EAE6F0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile Grab Handle + Header */}
            <div className="px-5 pt-3 pb-3 border-b border-[#EAE6F0] shrink-0">
              <div className="w-10 h-1 rounded-full bg-[#D0BCFC] mx-auto mb-3 md:hidden" />
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#211B2B]">
                    Filters
                    {selectedCategory !== 'all' && (
                      <span className="ml-1.5 text-xs font-medium text-[#7E4EF2]">
                        · {enabledCategories.find((c) => c.id === selectedCategory)?.label || selectedCategory}
                      </span>
                    )}
                  </h2>
                  <p className="text-[11px] text-[#716B7B]">
                    Only filters relevant to your selected category are shown.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFiltersSheetOpen(false)}
                  aria-label="Close filters"
                  className="w-8 h-8 rounded-full bg-[#FAF9FC] border border-[#EAE6F0] flex items-center justify-center text-[#4A4356] hover:border-[#A981FF]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
              {/* Brand & Price */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Brand</label>
                  <select
                    value={catalogFilters.brand}
                    onChange={(e) =>
                      onCatalogFiltersChange({ ...catalogFilters, brand: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                  >
                    <option value="all">All Brands</option>
                    {brandOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Budget (₦)</label>
                  <select
                    value={catalogFilters.priceBucket}
                    onChange={(e) =>
                      onCatalogFiltersChange({
                        ...catalogFilters,
                        priceBucket: e.target.value as CatalogPriceBucket,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                  >
                    <option value="all">Any Budget</option>
                    <option value="under_300k">Under ₦300k</option>
                    <option value="300k_600k">₦300k – ₦600k</option>
                    <option value="600k_1m">₦600k – ₦1M</option>
                    <option value="above_1m">Over ₦1M</option>
                  </select>
                </div>
              </div>

              {/* Location & Storage */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">
                    Vendor Location (State)
                  </label>
                  <select
                    aria-label="Filter by vendor state in Nigeria"
                    value={catalogFilters.locationState}
                    onChange={(e) =>
                      onCatalogFiltersChange({ ...catalogFilters, locationState: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                  >
                    <option value="all">All Nigeria (Nationwide)</option>
                    {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                      <option key={hub.value} value={hub.value}>
                        {hub.label}
                      </option>
                    ))}
                  </select>
                </div>

                {showStorageFilter && (
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Storage</label>
                    <select
                      value={catalogFilters.storage}
                      onChange={(e) =>
                        onCatalogFiltersChange({ ...catalogFilters, storage: e.target.value })
                      }
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                    >
                      <option value="all">Any Storage</option>
                      <option value="128GB">128GB</option>
                      <option value="256GB">256GB</option>
                      <option value="512GB">512GB</option>
                      <option value="825GB">825GB</option>
                      <option value="1TB">1TB</option>
                      <option value="2TB">2TB</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Condition & Functionality */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">
                    Cosmetic Condition
                  </label>
                  <select
                    aria-label="Filter by condition"
                    value={catalogFilters.grade}
                    onChange={(e) =>
                      onCatalogFiltersChange({
                        ...catalogFilters,
                        grade: e.target.value as CosmeticGrade | 'all',
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                  >
                    <option value="all">All Conditions</option>
                    <option value="Grade A">Excellent</option>
                    <option value="Grade B">Very Good</option>
                    <option value="Grade C">Good</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">
                    Functionality Status
                  </label>
                  <select
                    aria-label="Filter by functionality status"
                    value={catalogFilters.functionalStatus || 'all'}
                    onChange={(e) =>
                      onCatalogFiltersChange({
                        ...catalogFilters,
                        functionalStatus: e.target.value as CatalogToolbarFilters['functionalStatus'],
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                  >
                    <option value="all">All Functionality Statuses</option>
                    <option value="Fully Functional">Fully Functional</option>
                    <option value="Functional With Disclosed Limitations">
                      Disclosed Limitations
                    </option>
                    <option value="Not Tested">Not Tested</option>
                  </select>
                </div>
              </div>

              {/* Strictly Category-Scoped Phone Filters */}
              {showPhoneFilters && (
                <div
                  data-testid="filters-section-phones"
                  className="pt-3 border-t border-[#EAE6F0] space-y-3"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7E4EF2]">
                    Phone-Specific Filters
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">
                        SIM / Network Status
                      </label>
                      <select
                        aria-label="Filter by SIM and network status"
                        value={catalogFilters.simFilter || 'all'}
                        onChange={(e) =>
                          onCatalogFiltersChange({
                            ...catalogFilters,
                            simFilter: e.target.value as CatalogToolbarFilters['simFilter'],
                          })
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                      >
                        <option value="all">Any SIM / Network</option>
                        <option value="unlocked">SIM Unlocked</option>
                        <option value="locked">SIM Locked</option>
                        <option value="wifi_only">Wi-Fi Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">
                        Min Battery Health: {minBatteryHealth > 0 ? `${minBatteryHealth}%` : 'Any'}
                      </label>
                      <select
                        value={minBatteryHealth}
                        onChange={(e) => setMinBatteryHealth(Number(e.target.value))}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                      >
                        <option value={0}>Any Battery Health</option>
                        <option value={80}>80% and above</option>
                        <option value={85}>85% and above</option>
                        <option value={90}>90% and above</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">
                        Battery History
                      </label>
                      <select
                        aria-label="Filter by battery history"
                        value={catalogFilters.batteryFilter || 'all'}
                        onChange={(e) =>
                          onCatalogFiltersChange({
                            ...catalogFilters,
                            batteryFilter: e.target.value as CatalogToolbarFilters['batteryFilter'],
                          })
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                      >
                        <option value="all">Any Battery Status</option>
                        <option value="original">Original Battery Only</option>
                        <option value="replaced">Battery Replaced</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">
                        Screen History
                      </label>
                      <select
                        aria-label="Filter by screen history"
                        value={catalogFilters.screenFilter || 'all'}
                        onChange={(e) =>
                          onCatalogFiltersChange({
                            ...catalogFilters,
                            screenFilter: e.target.value as CatalogToolbarFilters['screenFilter'],
                          })
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                      >
                        <option value="all">Any Screen Status</option>
                        <option value="original">Original Screen Only</option>
                        <option value="replaced">Screen Replaced</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Strictly Category-Scoped Laptop Filters */}
              {showLaptopRamFilter && (
                <div
                  data-testid="filters-section-laptops"
                  className="pt-3 border-t border-[#EAE6F0] space-y-2"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7E4EF2]">
                    Laptop-Specific Filters
                  </p>
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Laptop RAM</label>
                    <select
                      value={selectedRam}
                      onChange={(e) => setSelectedRam(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
                    >
                      <option value="all">Any RAM</option>
                      <option value="8GB">8GB</option>
                      <option value="16GB">16GB</option>
                      <option value="32GB">32GB</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Verification & Deal Checkboxes */}
              <div className="pt-3 border-t border-[#EAE6F0] space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(catalogFilters.originReviewedOnly)}
                    onChange={(e) =>
                      onCatalogFiltersChange({
                        ...catalogFilters,
                        originReviewedOnly: e.target.checked,
                      })
                    }
                    className="rounded border-[#EAE6F0] accent-[#A981FF] w-4 h-4"
                  />
                  <span className="text-[#211B2B]">Origin evidence reviewed only</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={starterPacksFilterActive}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setStarterPacksFilterActive(checked);
                      if (checked) setDealsFilterActive(false);
                    }}
                    className="rounded border-[#EAE6F0] accent-[#A981FF] w-4 h-4"
                  />
                  <span className="text-[#211B2B]">Starter Packs &amp; vendor bundles only</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dealsFilterActive}
                    onChange={(e) => setDealsFilterActive(e.target.checked)}
                    className="rounded border-[#EAE6F0] accent-[#A981FF] w-4 h-4"
                  />
                  <span className="text-[#211B2B]">Deals &amp; Bundle discounts only</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasDisclosedFaultsOnly}
                    onChange={(e) => setHasDisclosedFaultsOnly(e.target.checked)}
                    className="rounded border-[#EAE6F0] accent-[#A981FF] w-4 h-4"
                  />
                  <span className="text-[#211B2B]">Value deals with disclosed issues</span>
                </label>
              </div>
            </div>

            {/* Sticky Sheet Footer */}
            <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-[#EAE6F0] bg-white flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-semibold text-[#4A4356] min-h-[44px]"
              >
                Reset All
              </button>
              <button
                type="button"
                data-testid="explore-filters-apply"
                onClick={() => setFiltersSheetOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white text-xs sm:text-sm font-semibold min-h-[44px] tabular-nums"
              >
                Show {filtered.length} Result{filtered.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExploreView;
