import React from 'react';
import { SlidersHorizontal, ArrowUpDown, RotateCcw } from 'lucide-react';
import { NIGERIAN_COMMERCIAL_HUBS } from '../../utils/nigerianStates';
import {
  DEFAULT_CATALOG_TOOLBAR_FILTERS,
  type CatalogPriceBucket,
  type CatalogSortOption,
  type CatalogToolbarFilters,
} from '../../utils/marketplace';
import { getAdaptiveFilterKeysForCategory } from '../../utils/categorySchemas';

export interface CatalogFilterBarProps {
  filters: CatalogToolbarFilters;
  onChange: (next: CatalogToolbarFilters) => void;
  totalCount?: number;
  activeCategory?: string;
  customerState?: string;
  locationCounts?: Record<string, number>;
  totalActiveCount?: number;
}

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

export const CatalogFilterBar: React.FC<CatalogFilterBarProps> = ({
  filters,
  onChange,
  totalCount,
  activeCategory = 'all',
  locationCounts,
  totalActiveCount,
}) => {
  const adaptiveKeys = getAdaptiveFilterKeysForCategory(activeCategory);
  const showSim = activeCategory === 'all' || adaptiveKeys.includes('simStatus');
  const showStorage = activeCategory === 'all' || adaptiveKeys.includes('storage') || adaptiveKeys.includes('storageCapacity');
  const brandOptions =
    BRANDS_BY_CATEGORY[activeCategory] || [
      'Apple',
      'Samsung',
      'Google',
      'Sony PlayStation',
      'Canon',
      'HP',
      'Dell',
      'Lenovo',
      'LG',
    ];

  const activeCount =
    (filters.brand !== 'all' ? 1 : 0) +
    (filters.storage !== 'all' ? 1 : 0) +
    (filters.grade !== 'all' ? 1 : 0) +
    (filters.priceBucket !== 'all' ? 1 : 0) +
    (filters.locationState !== 'all' ? 1 : 0) +
    (filters.simFilter && filters.simFilter !== 'all' ? 1 : 0) +
    (filters.availability && filters.availability !== 'all' ? 1 : 0) +
    (filters.originReviewedOnly ? 1 : 0);

  return (
    <div className="bg-white border-b border-[#EAE6F0] px-4 sm:px-6 lg:px-8 py-3">
      <div className="max-w-7xl mx-auto space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#24212B]">
            <SlidersHorizontal className="w-4 h-4 text-[#A981FF]" />
            <span>
              {totalCount ?? totalActiveCount ?? 0}
              {totalActiveCount !== undefined && totalCount !== undefined && totalActiveCount !== totalCount
                ? ` of ${totalActiveCount}`
                : ''}{' '}
              listings
            </span>
            {activeCount > 0 && (
              <span className="text-[11px] font-semibold text-[#5E3AB8]">
                · {activeCount} active
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeCount > 0 && (
              <button
                type="button"
                onClick={() => onChange({ ...DEFAULT_CATALOG_TOOLBAR_FILTERS })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] text-[11px] font-semibold text-[#716B7B] hover:text-[#24212B] hover:bg-[#FAF8F4] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            )}
            <div className="flex items-center gap-1.5 border border-[#EAE6F0] rounded-xl px-2.5 py-1.5 bg-[#FAF8F4]">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#716B7B]" />
              <select
                value={filters.sortBy}
                onChange={(e) =>
                  onChange({ ...filters, sortBy: e.target.value as CatalogSortOption })
                }
                aria-label="Sort listings"
                className="bg-transparent text-xs font-semibold text-[#24212B] focus:outline-none cursor-pointer"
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

        <div className="flex flex-wrap items-center gap-2 overflow-x-auto pb-0.5">
          <select
            value={filters.brand}
            onChange={(e) => onChange({ ...filters, brand: e.target.value })}
            aria-label="Filter by brand"
            className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
          >
            <option value="all">All Brands</option>
            {brandOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          {showStorage && (
            <select
              value={filters.storage}
              onChange={(e) => onChange({ ...filters, storage: e.target.value })}
              aria-label="Filter by storage"
              className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
            >
              <option value="all">Any Storage</option>
              <option value="128GB">128GB</option>
              <option value="256GB">256GB</option>
              <option value="512GB">512GB</option>
              <option value="825GB">825GB</option>
              <option value="1TB">1TB</option>
              <option value="2TB">2TB</option>
            </select>
          )}

          <select
            value={filters.grade}
            onChange={(e) =>
              onChange({
                ...filters,
                grade: e.target.value as CatalogToolbarFilters['grade'],
              })
            }
            aria-label="Filter by cosmetic appearance"
            className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
          >
            <option value="all">Any Appearance</option>
            <option value="Grade A">Excellent Only</option>
            <option value="Grade B">Very Good</option>
            <option value="Grade C">Good</option>
          </select>

          {showSim && (
            <select
              value={filters.simFilter || 'all'}
              onChange={(e) =>
                onChange({
                  ...filters,
                  simFilter: e.target.value as CatalogToolbarFilters['simFilter'],
                })
              }
              aria-label="Filter by SIM / Network"
              className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
            >
              <option value="all">Any SIM / Network</option>
              <option value="unlocked">Unlocked Only</option>
              <option value="locked">SIM Locked</option>
              <option value="wifi_only">Wi-Fi Only</option>
            </select>
          )}

          <select
            value={filters.priceBucket}
            onChange={(e) =>
              onChange({ ...filters, priceBucket: e.target.value as CatalogPriceBucket })
            }
            aria-label="Filter by price range"
            className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
          >
            <option value="all">Any Budget</option>
            <option value="under_300k">Under ₦300k</option>
            <option value="300k_600k">₦300k – ₦600k</option>
            <option value="600k_1m">₦600k – ₦1M</option>
            <option value="above_1m">Over ₦1M</option>
          </select>

          <select
            value={filters.availability || 'all'}
            onChange={(e) =>
              onChange({
                ...filters,
                availability: e.target.value as CatalogToolbarFilters['availability'],
              })
            }
            aria-label="Filter by availability"
            className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
          >
            <option value="all">Ready &amp; Preorder</option>
            <option value="ready_stock">Ready Stock Only</option>
            <option value="preorder">Preorder Only</option>
          </select>

          <select
            value={filters.locationState}
            onChange={(e) => onChange({ ...filters, locationState: e.target.value })}
            aria-label="Filter by Nigerian state"
            className="px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] focus:border-[#A981FF] focus:outline-none cursor-pointer"
          >
            <option value="all">All Nigeria States</option>
            {NIGERIAN_COMMERCIAL_HUBS.map((hub) => {
              const cnt = locationCounts?.[hub.value];
              return (
                <option key={hub.value} value={hub.value}>
                  {hub.shortLabel}
                  {cnt !== undefined ? ` (${cnt})` : ''}
                </option>
              );
            })}
          </select>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-xs font-medium text-[#24212B] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={Boolean(filters.originReviewedOnly)}
              onChange={(e) => onChange({ ...filters, originReviewedOnly: e.target.checked })}
              className="rounded border-[#EAE6F0]"
            />
            Verified Origin
          </label>
        </div>
      </div>
    </div>
  );
};
