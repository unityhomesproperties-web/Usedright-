import React, { useEffect, useState } from 'react';
import { CheckCircle2, Ban } from 'lucide-react';
import { SculptedIconBadge } from '../common/SculptedIconBadge';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import { estimateDeliveryApi } from '../../utils/apiClient';
import type { DeliveryEstimateResult } from '../../utils/deliveryPricingEngine';
import { formatNaira } from '../../utils/marketplace';
import { VendorAvailabilityBadge } from '../common/VendorAvailabilityBadge';
import { usePreferredDeliveryLocation } from '../../hooks/usePreferredDeliveryLocation';

interface DeliveryCheckerCardProps {
  vendorId: string;
  listingId?: string;
  productPriceNaira?: number;
  fulfillmentType?: 'ready_stock' | 'preorder';
  sourcingCountry?: string | null;
  defaultDestinationState?: string;
  defaultDestinationCity?: string;
  compact?: boolean;
}

export const DeliveryCheckerCard: React.FC<DeliveryCheckerCardProps> = ({
  vendorId,
  listingId,
  productPriceNaira,
  fulfillmentType = 'ready_stock',
  sourcingCountry,
  defaultDestinationState = 'Lagos State',
  defaultDestinationCity = '',
  compact = false,
}) => {
  const { location: preferredLocation } = usePreferredDeliveryLocation();
  const [destinationState, setDestinationState] = useState(
    preferredLocation.confirmed && preferredLocation.state
      ? preferredLocation.state
      : defaultDestinationState && defaultDestinationState !== 'all'
      ? defaultDestinationState
      : 'Lagos State'
  );
  const [destinationCity, setDestinationCity] = useState(
    defaultDestinationCity || preferredLocation.city || ''
  );
  const [loading, setLoading] = useState(false);
  const [estimate, setEstimate] = useState<DeliveryEstimateResult | null>(null);
  const [availability, setAvailability] = useState<any>(null);
  const [sameDayEstimate, setSameDayEstimate] = useState<any>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      estimateDeliveryApi({
        vendorId,
        destinationState,
        destinationCity: destinationCity.trim() || null,
        listingId: listingId || null,
        fulfillmentType,
      }),
      fetch(
        `/api/vendors/${encodeURIComponent(vendorId)}/availability?destinationState=${encodeURIComponent(
          destinationState
        )}&destinationCity=${encodeURIComponent(destinationCity.trim())}`
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([res, availRes]) => {
      if (!active) return;
      if (res.ok && res.data?.estimate) {
        setEstimate(res.data.estimate);
      } else {
        setEstimate(null);
      }
      if (availRes?.availability) setAvailability(availRes.availability);
      // HARD RULE: Never show same-day badge on preorder listings
      setSameDayEstimate(fulfillmentType === 'preorder' ? null : availRes?.sameDayEstimate || null);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [vendorId, destinationState, destinationCity, listingId, fulfillmentType]);

  const totalDelivered =
    estimate?.available &&
    estimate.totalDeliveryFeeNaira !== null &&
    typeof productPriceNaira === 'number'
      ? productPriceNaira + estimate.totalDeliveryFeeNaira
      : null;

  return (
    <div
      data-testid="delivery-checker-card"
      className={`rounded-2xl border border-[#D0BCFC] bg-[#FAF9FC] ${
        compact ? 'p-3.5 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#24212B]">
          <SculptedIconBadge kind="truck" size="sm" />
          <span>Delivery &amp; Shipping</span>
        </div>
        {estimate?.configured && estimate.dispatchLocationLabel && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[#5E3AB8] font-medium">
            <SculptedIconBadge kind="mapPin" size="xs" tone="soft" />
            Dispatch from: {estimate.dispatchLocationLabel}
          </span>
        )}
      </div>

      {(availability || sameDayEstimate?.eligible) && (
        <VendorAvailabilityBadge
          availability={availability}
          sameDay={sameDayEstimate}
          compact={false}
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="text-[11px] font-medium text-[#665E73]">
          Destination State (36 States + FCT)
          <select
            aria-label="Select destination state for delivery estimate"
            value={destinationState}
            onChange={(e) => setDestinationState(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-2 text-xs text-[#24212B]"
          >
            {NIGERIA_ALL_STATES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.value}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] font-medium text-[#665E73]">
          City / LGA (optional)
          <input
            type="text"
            value={destinationCity}
            onChange={(e) => setDestinationCity(e.target.value)}
            placeholder="e.g. Ikeja, Warri, Wuse II"
            className="mt-1 w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-2 text-xs text-[#24212B]"
          />
        </label>
      </div>

      {loading ? (
        <div className="text-xs text-[#716B7B] py-1">Checking delivery fee &amp; transit time…</div>
      ) : !estimate ? (
        <div className="text-xs text-[#716B7B] py-1">
          Unable to calculate delivery right now. Exact fee will be confirmed at checkout.
        </div>
      ) : !estimate.configured ? (
        <div
          data-testid="delivery-unconfigured-notice"
          className="rounded-xl border border-[#D0BCFC] bg-[#FAF8F4] px-3 py-2.5 text-xs text-[#30102F]"
        >
          {fulfillmentType === 'preorder'
            ? 'This vendor has not configured a Nigerian dispatch location and delivery rates yet. No delivery fee is estimated until configured — checkout is paused to prevent surprise fees.'
            : 'This vendor has not configured state-level delivery rates yet. Final fee will be confirmed before checkout.'}
        </div>
      ) : !estimate.available ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900 flex items-start gap-2">
          <Ban className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div>
            <div className="font-semibold">Delivery Unavailable to {estimate.destinationState}</div>
            <p className="text-[11px] mt-0.5">{estimate.unavailableReason}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[#EAE6F0] bg-white p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-[#24212B]">
              {estimate.isFree ? (
                <>
                  <SculptedIconBadge kind="checkCircle" size="xs" tone="emerald" />
                  <span className="text-emerald-700 tabular-nums">Free Delivery to {estimate.destinationState}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#5E3AB8]" />
                  <span>
                    Delivery Fee: <strong>{formatNaira(estimate.totalDeliveryFeeNaira || 0)}</strong>
                  </span>
                </>
              )}
            </div>
            <span className="text-[10px] uppercase font-semibold tracking-wide rounded-full bg-[#D0BCFC]/40 text-[#24212B] px-2 py-0.5">
              {estimate.zoneScope.replace('_', ' ')}
            </span>
          </div>

          {estimate.shippingClassSurchargeNaira > 0 && (
            <p className="text-[11px] text-[#665E73]">
              Includes {formatNaira(estimate.shippingClassSurchargeNaira)} special handling surcharge ({estimate.shippingClass.replace('_', ' ')}).
            </p>
          )}

          {fulfillmentType === 'preorder' && (
            <div className="space-y-1 pt-1 border-t border-[#EAE6F0] text-[11px] text-[#24212B]">
              {sourcingCountry && (
                <div>
                  <strong className="text-[#5E3AB8]">Sourcing Country:</strong> {sourcingCountry}{' '}
                  <span className="text-[#716B7B]">
                    → Last-mile Nigerian dispatch from {estimate.dispatchLocationLabel}
                  </span>
                </div>
              )}
              <p className="text-[#574D66]">
                Paid once at checkout — no second Nigerian delivery fee after arrival in Nigeria.
              </p>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-[11px] text-[#665E73]">
            <SculptedIconBadge kind="clock" size="xs" tone="soft" />
            <span>
              {estimate.estimatedArrivalLabel || estimate.etaLabel}
              {' · '}
              {estimate.etaLabel}
            </span>
          </div>

          {totalDelivered !== null && (
            <div className="flex items-center justify-between pt-2 border-t border-[#EAE6F0] text-xs">
              <span className="text-[#665E73]">
                Est. Total Delivered Price (before platform service fee)
              </span>
              <strong className="text-sm text-[#24212B]">{formatNaira(totalDelivered)}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
