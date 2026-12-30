import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  AlertTriangle,
  Ban,
  ShoppingCart,
  Store,
} from 'lucide-react';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import { compareProductsApi } from '../../utils/apiClient';
import type {
  ComparisonSortKey,
  ProductComparisonRow,
} from '../../utils/deliveryPricingEngine';
import { formatNaira } from '../../utils/marketplace';
import { SmartImage } from '../common/SmartImage';
import { SculptedIconBadge } from '../common/SculptedIconBadge';

interface ExtendedComparisonRow extends ProductComparisonRow {
  sameDayEstimate?: {
    eligible?: boolean;
    feeNaira?: number;
    cutoffLabel?: string;
    reasonLabel?: string;
  } | null;
  vendorAvailability?: {
    storeStatus?: string;
    storeStatusLabel?: string;
    onlineNow?: boolean;
    onlinePresence?: string;
    onlinePresenceLabel?: string;
    acceptingOrdersNow?: boolean;
    canAcceptNewOrders?: boolean;
  } | null;
  originalPriceNaira?: number | null;
  conditionType?: string | null;
  repairHistory?: string | null;
  visibleDefects?: string | null;
  stockQuantity?: number | null;
  returnPolicyLabel?: string | null;
}

interface ProductComparisonModalProps {
  isOpen: boolean;
  onClose: () => void;
  listingIds: string[];
  defaultDestinationState?: string;
  onRemoveListing?: (listingId: string) => void;
  onViewProduct?: (listingId: string) => void;
  onVisitStorefront?: (vendorId: string) => void;
  onAddToCart?: (listingId: string) => void;
}

const SectionBand: React.FC<{ label: string; colSpan: number }> = ({ label, colSpan }) => (
  <tr className="bg-[#FAF8F4] border-y border-[#EAE6F0]">
    <td
      colSpan={colSpan}
      className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#4C2DA1]"
    >
      {label}
    </td>
  </tr>
);

export const ProductComparisonModal: React.FC<ProductComparisonModalProps> = ({
  isOpen,
  onClose,
  listingIds,
  defaultDestinationState = 'Lagos State',
  onRemoveListing,
  onViewProduct,
  onVisitStorefront,
  onAddToCart,
}) => {
  const [destinationState, setDestinationState] = useState(
    defaultDestinationState && defaultDestinationState !== 'all'
      ? defaultDestinationState
      : 'Lagos State'
  );
  const [sortBy, setSortBy] = useState<ComparisonSortKey>('lowest_total_delivered');
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<ExtendedComparisonRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [lowestDeliveredId, setLowestDeliveredId] = useState<string | null>(null);
  const [lowestProductId, setLowestProductId] = useState<string | null>(null);
  const [fastestId, setFastestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || listingIds.length === 0) return;
    let active = true;
    setLoading(true);
    setError(null);
    compareProductsApi({
      listingIds,
      destinationState,
      sortBy,
    }).then((res) => {
      if (!active) return;
      if (res.ok && res.data) {
        setRows(res.data.rows as ExtendedComparisonRow[]);
        setWarnings(res.data.configurationWarnings || []);
        setLowestDeliveredId(res.data.lowestDeliveredPriceId);
        setLowestProductId(res.data.lowestProductPriceId);
        setFastestId(res.data.fastestDeliveryId);
      } else {
        setError(res.error || 'Unable to compare products.');
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isOpen, listingIds, destinationState, sortBy]);

  const highestBatteryId = useMemo(() => {
    let bestId: string | null = null;
    let bestVal = -1;
    for (const r of rows) {
      if (typeof r.batteryHealth === 'number' && r.batteryHealth > bestVal) {
        bestVal = r.batteryHealth;
        bestId = r.listingId;
      }
    }
    return rows.filter((r) => typeof r.batteryHealth === 'number').length > 1 ? bestId : null;
  }, [rows]);

  if (!isOpen) return null;

  const totalCols = rows.length + 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compare products and total delivered price"
      className="fixed inset-0 z-[80] bg-[#24212B]/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5"
    >
      <div className="w-full max-w-6xl max-h-[92dvh] rounded-2xl bg-white shadow-2xl border border-[#EAE6F0] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#EAE6F0] bg-[#FAF9FC] flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <SculptedIconBadge kind="scale" size="md" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-[#24212B] tabular-nums leading-tight">
                Compare Total Delivered Price ({rows.length})
              </h2>
              <p className="text-[11px] text-[#574D66] leading-snug mt-0.5">
                Product Price + Destination Delivery Fee — platform service fee shown separately below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="shrink-0 p-1.5 rounded-lg text-[#574D66] hover:bg-white border border-transparent hover:border-[#EAE6F0] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Destination & Sort Controls */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-[#EAE6F0] flex flex-wrap items-center gap-3 bg-white text-xs">
          <label className="flex items-center gap-2 font-medium text-[#24212B]">
            <span>Deliver to:</span>
            <select
              value={destinationState}
              onChange={(e) => setDestinationState(e.target.value)}
              className="rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] px-2.5 py-1.5 text-xs text-[#24212B]"
            >
              {NIGERIA_ALL_STATES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.value}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 font-medium text-[#24212B]">
            <span>Sort by:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ComparisonSortKey)}
              className="rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] px-2.5 py-1.5 text-xs text-[#24212B]"
            >
              <option value="lowest_total_delivered">Lowest Total Delivered Price</option>
              <option value="lowest_product_price">Lowest Product Price</option>
              <option value="lowest_delivery_fee">Lowest Delivery Fee</option>
              <option value="fastest_delivery">Fastest Estimated Delivery</option>
            </select>
          </label>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-3 sm:p-5 space-y-3.5">
          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Configuration Differences Detected
              </div>
              <ul className="list-disc pl-5 text-[11px] space-y-0.5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-[#716B7B]">
              Calculating authoritative delivery fees and total delivered prices…
            </div>
          ) : error ? (
            <div className="py-8 text-center text-sm text-rose-700">{error}</div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#716B7B]">
              Select up to 4 products from Explore to compare specs, availability, and total delivered costs side-by-side.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#EAE6F0]">
              <table className="w-full min-w-[540px] sm:min-w-[700px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#EAE6F0] bg-white text-left">
                    <th className="p-2.5 sm:p-3 w-28 sm:w-44 text-[#574D66] font-semibold align-bottom">Attribute</th>
                    {rows.map((row) => {
                      const isOnline = Boolean(
                        row.vendorAvailability?.onlineNow ||
                          row.vendorAvailability?.onlinePresence === 'online'
                      );
                      return (
                        <th key={row.listingId} className="p-3 align-top min-w-[205px] border-l border-[#EAE6F0]">
                          <div className="space-y-2">
                            <div className="relative h-24 w-full rounded-xl overflow-hidden bg-[#FAF9FC] border border-[#EAE6F0]">
                              <SmartImage
                                src={row.imageUrl || ''}
                                alt={row.title}
                                className="w-full h-full object-contain p-1.5"
                              />
                              {onRemoveListing && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveListing(row.listingId)}
                                  aria-label={`Remove ${row.title} from comparison`}
                                  className="absolute top-1 right-1 rounded-md bg-white/95 p-1 text-[#574D66] border border-[#EAE6F0] hover:text-rose-600 shadow-xs"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="font-bold text-[#24212B] leading-snug">{row.title}</div>
                            <div className="flex flex-wrap gap-1">
                              {row.listingId === lowestDeliveredId && (
                                <span className="rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 px-1.5 py-0.5 text-[10px] font-semibold">
                                  Lowest Delivered Cost
                                </span>
                              )}
                              {row.listingId === lowestProductId && row.listingId !== lowestDeliveredId && (
                                <span className="rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] px-1.5 py-0.5 text-[10px] font-semibold">
                                  Lowest Item Price
                                </span>
                              )}
                              {row.listingId === highestBatteryId && (
                                <span className="rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] px-1.5 py-0.5 text-[10px] font-semibold">
                                  Highest Battery Health
                                </span>
                              )}
                              {row.listingId === fastestId && (
                                <span className="rounded-md bg-[#24212B] text-white px-1.5 py-0.5 text-[10px] font-semibold">
                                  Fastest Est. Delivery
                                </span>
                              )}
                              {isOnline && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 px-1.5 py-0.5 text-[10px] font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                                  Online Now
                                </span>
                              )}
                            </div>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6F0]">
                  {/* A. Product Identity */}
                  <SectionBand label="A. Product Identity" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Brand &amp; Model</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[#24212B]">
                        {[r.brand, r.model].filter(Boolean).join(' · ') || 'Not provided'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Storage / RAM / Color</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[#24212B]">
                        <div>
                          {r.storage || r.ram || r.color
                            ? [r.storage, r.ram, r.color].filter(Boolean).join(' · ')
                            : 'Not provided'}
                        </div>
                        {r.equivalenceDifferences.length > 0 && (
                          <div className="mt-0.5 text-[10px] font-medium text-amber-800">
                            Differs: {r.equivalenceDifferences.join(', ')}
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* B. Condition & Disclosures */}
                  <SectionBand label="B. Condition & Disclosures" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Condition / Grade</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[#24212B]">
                        {r.condition || r.conditionType || 'Unknown'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Battery Health</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[#24212B] tabular-nums">
                        {r.batteryHealth != null
                          ? `${r.batteryHealth}%${r.batteryCycles != null ? ` (${r.batteryCycles} cycles)` : ''}`
                          : 'Not provided'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Repairs / Visible Defects</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[11px] text-[#4A4356]">
                        <div>Repairs: {r.repairHistory || 'Not provided'}</div>
                        <div>Defects: {r.visibleDefects || 'Not provided'}</div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Accessories Included</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[11px] text-[#4A4356]">
                        {r.accessoriesIncluded && r.accessoriesIncluded.length > 0
                          ? r.accessoriesIncluded.join(', ')
                          : 'Not provided'}
                      </td>
                    ))}
                  </tr>

                  {/* C. Vendor & Availability */}
                  <SectionBand label="C. Vendor & Availability" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Vendor</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0]">
                        <div className="flex items-center gap-1.5 font-semibold text-[#24212B]">
                          <span>{r.vendorName}</span>
                          {r.vendorVerified && (
                            <SculptedIconBadge kind="shieldCheck" size="xs" label="Verified vendor" />
                          )}
                        </div>
                        {r.vendorAvailability ? (
                          <div className="text-[10px] text-[#574D66] mt-0.5 space-y-0.5">
                            <div>
                              {r.vendorAvailability.storeStatusLabel || 'Status unknown'} ·{' '}
                              {r.vendorAvailability.onlinePresenceLabel || 'Presence unknown'}
                            </div>
                            <div>
                              Orders:{' '}
                              {r.vendorAvailability.acceptingOrdersNow === false ||
                              r.vendorAvailability.canAcceptNewOrders === false
                                ? 'Paused'
                                : 'Accepting'}
                            </div>
                          </div>
                        ) : (
                          <div className="text-[10px] text-[#716B7B] mt-0.5">Availability unknown</div>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Fulfilment Type</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0]">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            r.fulfillmentType === 'preorder'
                              ? 'bg-[#D0BCFC]/60 text-[#30102F]'
                              : 'bg-[#24212B] text-white'
                          }`}
                        >
                          {r.fulfillmentType === 'preorder' ? 'Pre-order' : 'Ready for Delivery'}
                        </span>
                        {r.fulfillmentType === 'preorder' ? (
                          <div className="text-[10px] text-[#574D66] mt-1 space-y-0.5">
                            <div>Sourcing country: {r.sourcingCountry || 'Not provided'}</div>
                            {(r as any).estimatedDeliveryWindowLabel && (
                              <div className="font-medium text-[#30102F]">
                                {(r as any).estimatedDeliveryWindowLabel}
                              </div>
                            )}
                          </div>
                        ) : r.stockQuantity != null ? (
                          <div className="text-[10px] text-[#574D66] mt-1 tabular-nums">
                            Stock: {r.stockQuantity} {r.stockQuantity === 1 ? 'unit' : 'units'}
                          </div>
                        ) : null}
                      </td>
                    ))}
                  </tr>

                  {/* D. Price */}
                  <SectionBand label="D. Price" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Product Price</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] tabular-nums">
                        <div className="font-semibold text-[#24212B]">
                          {formatNaira(r.productPriceNaira)}
                        </div>
                        {r.originalPriceNaira && r.originalPriceNaira > r.productPriceNaira && (
                          <div className="text-[10px] text-[#716B7B]">
                            <span className="line-through mr-1">
                              {formatNaira(r.originalPriceNaira)}
                            </span>
                            <span className="text-emerald-700 font-semibold">
                              Save {formatNaira(r.originalPriceNaira - r.productPriceNaira)}
                            </span>
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* E. Delivery & Same-day */}
                  <SectionBand label="E. Delivery & Same-day" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">
                      Delivery to {destinationState.replace(/\s+State$/i, '')}
                    </td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] tabular-nums">
                        {!r.deliveryEstimate.configured ? (
                          <span className="text-[#716B7B]">Not configured</span>
                        ) : !r.deliveryEstimate.available ? (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                            <Ban className="w-3.5 h-3.5" /> Unavailable
                          </span>
                        ) : r.deliveryEstimate.isFree ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                            <SculptedIconBadge kind="checkCircle" size="xs" tone="emerald" />
                            Free (₦0)
                          </span>
                        ) : (
                          <span className="font-semibold text-[#24212B]">
                            {formatNaira(r.deliveryEstimate.totalDeliveryFeeNaira || 0)}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Dispatch &amp; Arrival Est.</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[11px] text-[#24212B] space-y-1">
                        <div className="flex items-center gap-1.5 text-[#30102F]">
                          <SculptedIconBadge kind="truck" size="xs" tone="soft" />
                          <span>{r.deliveryEstimate.dispatchLocationLabel || 'Not provided'}</span>
                        </div>
                        {r.deliveryEstimate.expectedDispatchLabel && (
                          <div className="text-[10px] text-[#574D66]">
                            {r.deliveryEstimate.expectedDispatchLabel}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 text-[#574D66]">
                          <SculptedIconBadge kind="clock" size="xs" tone="soft" />
                          <span>
                            {r.deliveryEstimate.estimatedArrivalLabel || r.deliveryEstimate.etaLabel || 'Estimate unavailable'}
                          </span>
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Same-day Delivery</td>
                    {rows.map((r) => {
                      const sd = r.sameDayEstimate;
                      return (
                        <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[11px]">
                          {r.fulfillmentType === 'preorder' ? (
                            <span className="text-[#716B7B]">Not applicable (Pre-order)</span>
                          ) : sd?.eligible ? (
                            <div className="font-semibold text-[#4C2DA1] tabular-nums">
                              Available · {formatNaira(sd.feeNaira || 0)}
                              <div className="text-[10px] font-normal text-[#574D66]">
                                Order before {sd.cutoffLabel} (WAT)
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#716B7B]">
                              {sd?.reasonLabel || 'Not offered'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* F. Total Delivered Cost */}
                  <SectionBand label="F. Total Delivered Cost" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Est. Service Fee</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[#574D66] tabular-nums">
                        {r.estimatedPlatformServiceFeeNaira !== undefined
                          ? formatNaira(r.estimatedPlatformServiceFeeNaira)
                          : 'Calculated at checkout'}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-[#F5F0FF]/70">
                    <td className="px-3 py-2.5 font-bold text-[#24212B]">Total Delivered (Incl. Fee)</td>
                    {rows.map((r) => {
                      const totalWithFee =
                        r.totalDeliveredPriceNaira !== null
                          ? r.totalDeliveredPriceNaira + (r.estimatedPlatformServiceFeeNaira || 0)
                          : null;
                      return (
                        <td key={r.listingId} className="px-3 py-2.5 border-l border-[#EAE6F0] font-bold text-sm text-[#24212B] tabular-nums">
                          {totalWithFee !== null ? (
                            <>
                              {formatNaira(totalWithFee)}
                              <div className="text-[10px] font-normal text-[#574D66]">
                                {formatNaira(r.totalDeliveredPriceNaira || 0)} before service fee
                              </div>
                            </>
                          ) : (
                            <span className="text-xs font-medium text-rose-700">
                              {r.deliveryEstimate.configured ? 'Unavailable' : 'Rate not configured'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* G. Warranty & Buyer Protection */}
                  <SectionBand label="G. Warranty & Buyer Protection" colSpan={totalCols} />
                  <tr>
                    <td className="px-3 py-2 text-[#574D66] font-medium">Warranty &amp; Returns</td>
                    {rows.map((r) => (
                      <td key={r.listingId} className="px-3 py-2 border-l border-[#EAE6F0] text-[11px] text-[#4A4356] space-y-0.5">
                        <div className="font-medium text-[#24212B]">
                          {r.warrantySummary || 'Not provided'}
                        </div>
                        <div>{r.returnPolicyLabel || '30-day eligible return policy · 24h inspection after receipt'}</div>
                      </td>
                    ))}
                  </tr>

                  {/* Actions */}
                  {(onViewProduct || onVisitStorefront || onAddToCart) && (
                    <tr className="bg-white">
                      <td className="px-3 py-3 text-[11px] font-medium text-[#574D66]">Actions</td>
                      {rows.map((r) => (
                        <td key={r.listingId} className="px-3 py-3 border-l border-[#EAE6F0] space-y-1.5 align-top">
                          {onAddToCart && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onAddToCart(r.listingId);
                              }}
                              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#A981FF] px-3 py-2 text-xs font-semibold text-white hover:bg-[#9062f7] transition-colors"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                              Add to Cart
                            </button>
                          )}
                          <div className="flex gap-1.5">
                            {onViewProduct && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onViewProduct(r.listingId);
                                }}
                                className="flex-1 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] px-2.5 py-1.5 text-[11px] font-semibold text-[#30102F] hover:border-[#A981FF] transition-colors"
                              >
                                View Product
                              </button>
                            )}
                            {onVisitStorefront && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onVisitStorefront(r.vendorId);
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#4A4356] hover:border-[#A981FF] hover:text-[#24212B] transition-colors"
                              >
                                <Store className="w-3 h-3" />
                                Store
                              </button>
                            )}
                          </div>
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
