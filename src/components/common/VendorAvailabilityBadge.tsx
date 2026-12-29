import React from 'react';
import { Clock, PauseCircle, Zap } from 'lucide-react';
import type { EvaluatedVendorAvailability, SameDayEstimateResult } from '../../utils/vendorAvailabilityEngine';

interface VendorAvailabilityBadgeProps {
  availability?: EvaluatedVendorAvailability | null;
  sameDay?: SameDayEstimateResult | null;
  compact?: boolean;
}

export const VendorAvailabilityBadge: React.FC<VendorAvailabilityBadgeProps> = ({
  availability,
  sameDay,
  compact = false,
}) => {
  if (!availability && !sameDay?.eligible) return null;

  const statusDotClass =
    availability?.storeStatus === 'open'
      ? 'bg-emerald-500'
      : availability?.storeStatus === 'closed'
      ? 'bg-amber-500'
      : 'bg-rose-500';

  const statusTextClass =
    availability?.storeStatus === 'open'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : availability?.storeStatus === 'closed'
      ? 'text-amber-800 bg-amber-50 border-amber-200'
      : 'text-rose-700 bg-rose-50 border-rose-200';

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
        {availability && (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${statusTextClass}`}
            title={availability.fulfilmentSummaryLabel}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
            <span>{availability.shortBadgeLabel}</span>
            {availability.onlinePresence === 'online_now' && availability.storeStatus === 'open' && (
              <span className="text-emerald-600">· Online</span>
            )}
          </span>
        )}
        {sameDay?.eligible && (
          <span className="inline-flex items-center gap-0.5 rounded-full border border-[#D0BCFC] bg-[#F5F0FF] px-2 py-0.5 text-[#5B37B7]">
            <Zap className="h-3 w-3" />
            Same-day
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {availability && (
        <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border px-3 py-2 text-xs ${statusTextClass}`}>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            {availability.storeStatus === 'paused_by_admin' ||
            availability.storeStatus === 'paused_by_vendor' ? (
              <PauseCircle className="h-3.5 w-3.5" />
            ) : (
              <span className={`h-2 w-2 rounded-full ${statusDotClass}`} />
            )}
            {availability.storeStatusLabel}
          </span>
          <span className="text-[#4B4457]">· {availability.onlinePresenceLabel}</span>
          {availability.nextReopenLabel && (
            <span className="inline-flex items-center gap-1 text-[#4B4457]">
              <Clock className="h-3 w-3" />
              {availability.nextReopenLabel}
            </span>
          )}
          <span className="w-full text-[11px] opacity-90">
            {availability.fulfilmentSummaryLabel}
            {availability.pauseReason ? ` — ${availability.pauseReason}` : ''}
          </span>
        </div>
      )}
      {sameDay?.eligible && (
        <div className="flex items-start gap-2 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] px-3 py-2 text-xs text-[#24212B]">
          <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5B37B7]" />
          <div>
            <p className="font-semibold text-[#5B37B7]">
              Same-day delivery available — ₦{Number(sameDay.feeNaira || 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-[#4B4457]">
              {sameDay.reasonLabel} · {sameDay.arrivalWindowLabel}
              {typeof sameDay.remainingCapacity === 'number' && sameDay.remainingCapacity <= 5
                ? ` · ${sameDay.remainingCapacity} slots left today`
                : ''}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
