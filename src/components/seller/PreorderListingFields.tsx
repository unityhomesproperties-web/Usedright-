import React from 'react';
import { Globe, ShieldAlert, Clock, Info, Calendar, MapPin } from 'lucide-react';
import {
  PREORDER_SOURCING_STATUS_LABELS,
  PROPOSED_PREORDER_FEE_CONFIG,
  estimatePreorderProposedFees,
  type PreorderListingMeta,
  type PreorderPhotoKind,
  type PreorderSourcingStatus,
} from '../../utils/preorderEngine';
import {
  addBusinessDays,
  formatShortDate,
  resolveExpectedDispatchWindow,
} from '../../utils/deliveryPricingEngine';

interface PreorderListingFieldsProps {
  enabled: boolean;
  canPublishPreorder: boolean;
  cannotPublishReason?: string | null;
  priceNaira?: number;
  dispatchLocationLabel?: string;
  interstateEtaMinDays?: number;
  interstateEtaMaxDays?: number;
  meta: Partial<PreorderListingMeta>;
  onChange: (next: Partial<PreorderListingMeta>) => void;
  onAcceptAgreement?: () => void;
}

export const PreorderListingFields: React.FC<PreorderListingFieldsProps> = ({
  enabled,
  canPublishPreorder,
  cannotPublishReason,
  priceNaira = 0,
  dispatchLocationLabel,
  interstateEtaMinDays = 3,
  interstateEtaMaxDays = 6,
  meta,
  onChange,
  onAcceptAgreement,
}) => {
  if (!enabled) return null;

  if (!canPublishPreorder) {
    return (
      <div className="rounded-xl border border-[#D9534F]/40 bg-[#D9534F]/5 p-4 space-y-2 text-sm text-[#24212B]">
        <div className="flex items-center gap-2 font-semibold text-[#D9534F]">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>Pre-order Publishing Locked by Backend Governance</span>
        </div>
        <p className="text-xs text-[#24212B]/90">
          {cannotPublishReason ||
            'Your vendor account requires explicit UrPlug Admin approval, a Preorder Sourcing / Hybrid operating model, and acceptance of the Vendor Preorder Agreement.'}
        </p>
        {onAcceptAgreement && (
          <button
            type="button"
            onClick={onAcceptAgreement}
            className="rounded-lg bg-[#24212B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#A981FF] transition-colors"
          >
            Review &amp; Accept Vendor Preorder Agreement
          </button>
        )}
      </div>
    );
  }

  const dispatchMode = meta.expectedDispatchMode || 'range';
  const feePreview = estimatePreorderProposedFees(priceNaira, PROPOSED_PREORDER_FEE_CONFIG);
  const dispatchPreview = resolveExpectedDispatchWindow({
    expectedDispatchMode: dispatchMode,
    expectedDispatchDate: meta.expectedDispatchDate,
    expectedDispatchStart: meta.expectedDispatchStart,
    expectedDispatchEnd: meta.expectedDispatchEnd,
    estimatedDispatchDaysMin: meta.estimatedDispatchDaysMin,
    estimatedDispatchDaysMax: meta.estimatedDispatchDaysMax,
  });

  const arrivalPreviewLabel =
    dispatchPreview.startDate && dispatchPreview.endDate
      ? `Est. arrival after dispatch (${interstateEtaMinDays}–${interstateEtaMaxDays} business days): ${formatShortDate(
          addBusinessDays(dispatchPreview.startDate, interstateEtaMinDays)
        )} – ${formatShortDate(addBusinessDays(dispatchPreview.endDate, interstateEtaMaxDays))}`
      : `Est. arrival: ${interstateEtaMinDays}–${interstateEtaMaxDays} business days after expected dispatch`;

  const dateRangeInvalid =
    dispatchMode === 'range' &&
    meta.expectedDispatchStart &&
    meta.expectedDispatchEnd &&
    meta.expectedDispatchEnd < meta.expectedDispatchStart;

  return (
    <div className="rounded-xl border border-[#A981FF]/50 bg-[#F5F0FF]/50 p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-[#5E3AB8] shrink-0" />
          <div>
            <h4 className="text-sm font-semibold text-[#24212B] uppercase tracking-wide">
              Pre-order &amp; Delivery Information
            </h4>
            <p className="text-[11px] text-[#716B7B]">
              Keep sourcing origin, expected dispatch date, and customer delivery estimate distinct.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Sourcing Country / Origin *
          </label>
          <input
            type="text"
            value={meta.sourcingCountry || ''}
            onChange={(e) => onChange({ ...meta, sourcingCountry: e.target.value })}
            placeholder="e.g. China, United Kingdom, UAE, Nigeria"
            className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
          {dispatchLocationLabel && (
            <p className="mt-1 flex items-center gap-1 text-[10px] text-[#5E3AB8]">
              <MapPin className="w-3 h-3 shrink-0" />
              Final domestic dispatch from: <strong>{dispatchLocationLabel}</strong>
            </p>
          )}
        </div>

        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Current Sourcing Status *
          </label>
          <select
            value={meta.sourcingStatus || 'not_yet_ordered'}
            onChange={(e) =>
              onChange({ ...meta, sourcingStatus: e.target.value as PreorderSourcingStatus })
            }
            className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          >
            {Object.entries(PREORDER_SOURCING_STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {/* Expected Dispatch Schedule (distinct from Customer Delivery Date) */}
        <div className="md:col-span-2 rounded-lg border border-[#D0BCFC] bg-white p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#24212B]">
              <Calendar className="w-3.5 h-3.5 text-[#5E3AB8]" />
              <span>Expected Dispatch Window *</span>
            </div>
            <div className="inline-flex rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] p-0.5 text-[11px]">
              {(
                [
                  { id: 'range', label: 'Date Range' },
                  { id: 'exact', label: 'Specific Date' },
                  { id: 'lead_time', label: 'Lead Time (Days)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...meta, expectedDispatchMode: opt.id })}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    dispatchMode === opt.id
                      ? 'bg-[#A981FF] text-white'
                      : 'text-[#665E73] hover:text-[#24212B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {dispatchMode === 'exact' && (
            <div className="max-w-xs">
              <label className="text-[11px] text-[#716B7B] block mb-1">
                Expected date ready to leave your dispatch hub
              </label>
              <input
                type="date"
                value={meta.expectedDispatchDate || ''}
                onChange={(e) => onChange({ ...meta, expectedDispatchDate: e.target.value })}
                className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-1.5 text-xs text-[#24212B]"
              />
            </div>
          )}

          {dispatchMode === 'range' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-[#716B7B] block mb-1">Earliest Dispatch Date</label>
                <input
                  type="date"
                  value={meta.expectedDispatchStart || ''}
                  onChange={(e) => onChange({ ...meta, expectedDispatchStart: e.target.value })}
                  className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-1.5 text-xs text-[#24212B]"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#716B7B] block mb-1">Latest Dispatch Date</label>
                <input
                  type="date"
                  value={meta.expectedDispatchEnd || ''}
                  onChange={(e) => onChange({ ...meta, expectedDispatchEnd: e.target.value })}
                  className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-1.5 text-xs text-[#24212B]"
                />
              </div>
            </div>
          )}

          {dispatchMode === 'lead_time' && (
            <div className="flex items-center gap-2 max-w-sm">
              <input
                type="number"
                min={1}
                max={120}
                value={meta.estimatedDispatchDaysMin ?? 7}
                onChange={(e) =>
                  onChange({ ...meta, estimatedDispatchDaysMin: Number(e.target.value) })
                }
                aria-label="Minimum dispatch lead time business days"
                className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
              />
              <span className="text-xs text-[#716B7B]">to</span>
              <input
                type="number"
                min={1}
                max={120}
                value={meta.estimatedDispatchDaysMax ?? 14}
                onChange={(e) =>
                  onChange({ ...meta, estimatedDispatchDaysMax: Number(e.target.value) })
                }
                aria-label="Maximum dispatch lead time business days"
                className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
              />
              <span className="text-[11px] text-[#716B7B] whitespace-nowrap">business days</span>
            </div>
          )}

          {dateRangeInvalid && (
            <p className="text-[11px] font-medium text-[#D9534F]">
              Latest dispatch date must be on or after the earliest dispatch date.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
            <div className="rounded-md bg-[#FAF9FC] border border-[#EAE6F0] px-2.5 py-1.5 text-[#24212B]">
              <span className="block text-[10px] font-semibold uppercase text-[#5E3AB8]">
                1. Expected Dispatch
              </span>
              {dispatchPreview.label}
            </div>
            <div className="rounded-md bg-[#FAF9FC] border border-[#EAE6F0] px-2.5 py-1.5 text-[#24212B]">
              <span className="block text-[10px] font-semibold uppercase text-[#5E3AB8]">
                2. Estimated Customer Arrival
              </span>
              {arrivalPreviewLabel} (not guaranteed)
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Overall Delivery Estimate (Days Min – Max) *
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={180}
              value={meta.estimatedDeliveryDaysMin ?? 10}
              onChange={(e) =>
                onChange({ ...meta, estimatedDeliveryDaysMin: Number(e.target.value) })
              }
              aria-label="Minimum delivery estimate days"
              className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-2 text-xs text-[#24212B]"
            />
            <span className="text-xs text-[#716B7B]">to</span>
            <input
              type="number"
              min={1}
              max={180}
              value={meta.estimatedDeliveryDaysMax ?? 21}
              onChange={(e) =>
                onChange({ ...meta, estimatedDeliveryDaysMax: Number(e.target.value) })
              }
              aria-label="Maximum delivery estimate days"
              className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-2 text-xs text-[#24212B]"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Image Representation Label *
          </label>
          <select
            value={meta.photoKind || 'representative_model'}
            onChange={(e) => onChange({ ...meta, photoKind: e.target.value as PreorderPhotoKind })}
            className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          >
            <option value="representative_model">Representative Model Photo (not actual unit)</option>
            <option value="supplier_reference">Supplier Reference Photo</option>
            <option value="actual_unit">Actual Unit Photo (unit already photographed)</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Expected Condition Grade &amp; Spec Commitment *
          </label>
          <input
            type="text"
            value={meta.conditionExpectation || ''}
            onChange={(e) => onChange({ ...meta, conditionExpectation: e.target.value })}
            placeholder="e.g. Foreign-Used Excellent, Unlocked, ≥88% battery health; actual QC photos before domestic dispatch"
            className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </div>

        <div className="md:col-span-2">
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Delay &amp; Customs Risk Disclosure *
          </label>
          <textarea
            rows={2}
            value={meta.delayDisclosure || ''}
            onChange={(e) => onChange({ ...meta, delayDisclosure: e.target.value })}
            placeholder="Explain potential freight/customs delays. Maximum 2 documented vendor extensions before Admin review."
            className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </div>

        <div className="md:col-span-2">
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Additional information customers should know <span className="font-normal text-[#716B7B]">(Optional)</span>
          </label>
          <textarea
            rows={2}
            maxLength={500}
            value={meta.additionalCustomerNotes || ''}
            onChange={(e) => onChange({ ...meta, additionalCustomerNotes: e.target.value })}
            placeholder="Concise notes on supplier availability, special accessories, regional variant details, or handling considerations."
            className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </div>
      </div>

      <div className="rounded-lg border border-[#EAE6F0] bg-white p-3 text-xs text-[#24212B] space-y-1">
        <div className="flex items-center gap-1.5 font-semibold text-[#5E3AB8]">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>Fee Schedule Status (Proposed Pre-order Policy — INACTIVE)</span>
        </div>
        <p className="text-[11px] text-[#716B7B]">
          Live orders currently use standard fee schedule <strong>2026.4</strong> (Customer 0.3% ₦500–₦1,200; Vendor 0.5% ₦500–₦1,800). The proposed preorder schedule (Customer 1.5% ₦800–₦2,000; Vendor 0.5% ₦1,000–₦3,000, delivery excluded) is stored inactive pending formal approval.
          {priceNaira > 0 && (
            <span>
              {' '}Preview at ₦{priceNaira.toLocaleString('en-NG')}: Customer ~₦{feePreview.customerFeeNaira.toLocaleString('en-NG')} · Vendor ~₦{feePreview.vendorFeeNaira.toLocaleString('en-NG')}.
            </span>
          )}
        </p>
        <div className="flex items-center gap-1.5 text-[11px] text-[#24212B]/80 pt-1">
          <Clock className="w-3.5 h-3.5 text-[#5E3AB8]" />
          <span>The customer’s 24-hour inspection window starts strictly after verified delivery in Nigeria.</span>
        </div>
      </div>
    </div>
  );
};
