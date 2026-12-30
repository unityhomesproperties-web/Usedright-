import React from 'react';
import { Globe, ShieldAlert, Clock, Info, MapPin, ShieldCheck } from 'lucide-react';
import {
  APPROVED_PREORDER_FEE_CONFIG,
  PREORDER_DELIVERY_LIMITS,
  PREORDER_SOURCING_STATUS_LABELS,
  estimatePreorderProposedFees,
  formatEstimatedDeliveryWindow,
  normalizePreorderDeliveryWindow,
  type DeliveryDurationUnit,
  type PreorderListingMeta,
  type PreorderPhotoKind,
  type PreorderSourcingStatus,
} from '../../utils/preorderEngine';
import { SearchableCountrySelect } from '../common/SearchableCountrySelect';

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

  const feePreview = estimatePreorderProposedFees(priceNaira, APPROVED_PREORDER_FEE_CONFIG);
  const normalizedWindow = normalizePreorderDeliveryWindow(meta);
  const currentUnit: DeliveryDurationUnit =
    meta.estimatedDeliveryUnit === 'weeks' || normalizedWindow?.unit === 'weeks' ? 'weeks' : 'days';
  const currentMin =
    meta.estimatedDeliveryMin ??
    meta.estimatedDeliveryDaysMin ??
    normalizedWindow?.min ??
    10;
  const currentMax =
    meta.estimatedDeliveryMax ??
    meta.estimatedDeliveryDaysMax ??
    normalizedWindow?.max ??
    (currentUnit === 'weeks' ? 3 : 17);

  const unitLimit =
    currentUnit === 'weeks'
      ? PREORDER_DELIVERY_LIMITS.maxWeeks
      : PREORDER_DELIVERY_LIMITS.maxDays;

  const minInt = Number(currentMin);
  const maxInt = Number(currentMax);
  const windowErrors: string[] = [];
  if (!Number.isInteger(minInt) || minInt < PREORDER_DELIVERY_LIMITS.minDuration) {
    windowErrors.push('Minimum duration must be a positive whole number.');
  }
  if (!Number.isInteger(maxInt) || maxInt < PREORDER_DELIVERY_LIMITS.minDuration) {
    windowErrors.push('Maximum duration must be a positive whole number.');
  }
  if (Number.isInteger(minInt) && Number.isInteger(maxInt) && maxInt < minInt) {
    windowErrors.push('Maximum duration must be greater than or equal to minimum duration.');
  }
  if (Number.isInteger(maxInt) && maxInt > unitLimit) {
    windowErrors.push(`Maximum allowed duration is ${unitLimit} ${currentUnit}.`);
  }

  const liveWindowLabel =
    windowErrors.length === 0
      ? formatEstimatedDeliveryWindow({
          estimatedDeliveryMin: minInt,
          estimatedDeliveryMax: maxInt,
          estimatedDeliveryUnit: currentUnit,
        })
      : null;

  const handleWindowChange = (
    nextMin: number,
    nextMax: number,
    nextUnit: DeliveryDurationUnit
  ) => {
    const multiplier = nextUnit === 'weeks' ? 7 : 1;
    onChange({
      ...meta,
      estimatedDeliveryMin: nextMin,
      estimatedDeliveryMax: nextMax,
      estimatedDeliveryUnit: nextUnit,
      estimatedDeliveryDaysMin:
        Number.isFinite(nextMin) && nextMin > 0 ? Math.round(nextMin * multiplier) : undefined,
      estimatedDeliveryDaysMax:
        Number.isFinite(nextMax) && nextMax > 0 ? Math.round(nextMax * multiplier) : undefined,
    });
  };

  return (
    <div
      data-testid="preorder-listing-fields"
      className="rounded-xl border border-[#A981FF]/50 bg-[#F5F0FF]/50 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-[#5E3AB8] shrink-0" />
          <div>
            <h4 className="text-sm font-semibold text-[#24212B] uppercase tracking-wide">
              Pre-order Sourcing &amp; Delivery Window
            </h4>
            <p className="text-[11px] text-[#716B7B]">
              Keep international sourcing country separate from your Nigerian dispatch location.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* 1. Compulsory Searchable Sourcing Country */}
        <div>
          <SearchableCountrySelect
            label="Sourcing Country"
            description="Select the country where this product will be sourced from."
            required
            selectedCode={meta.sourcingCountryCode || null}
            selectedName={meta.sourcingCountry || null}
            onSelect={(country) =>
              onChange({
                ...meta,
                sourcingCountryCode: country.code,
                sourcingCountry: country.name,
              })
            }
            placeholder="Search sourcing country (e.g. China, USA, UK)..."
            testId="sourcing-country-select"
          />
          {dispatchLocationLabel && (
            <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[#5E3AB8]">
              <MapPin className="w-3 h-3 shrink-0" />
              Nigerian dispatch hub (last-mile origin): <strong>{dispatchLocationLabel}</strong>
            </p>
          )}
        </div>

        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Current Sourcing Status *
          </label>
          <p className="text-[11px] text-[#716B7B] mb-1.5">
            Be transparent about whether stock is still to be ordered or already in transit.
          </p>
          <select
            value={meta.sourcingStatus || 'not_yet_ordered'}
            onChange={(e) =>
              onChange({ ...meta, sourcingStatus: e.target.value as PreorderSourcingStatus })
            }
            className="w-full min-h-[42px] rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:outline-none focus:border-[#A981FF]"
          >
            {Object.entries(PREORDER_SOURCING_STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {/* 2. Single Compulsory Estimated Delivery Window (NO separate sourcing/prep time fields) */}
        <div
          data-testid="estimated-delivery-window-section"
          className="md:col-span-2 rounded-xl border border-[#D0BCFC] bg-white p-3.5 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <label className="text-xs font-semibold text-[#24212B] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#5E3AB8]" />
                <span>Estimated Delivery Window *</span>
              </label>
              <p className="text-[11px] text-[#716B7B] mt-0.5">
                How long should the customer expect to wait for delivery after placing an order?
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[11px] font-medium text-[#574D66] block mb-1">
                Minimum duration
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={PREORDER_DELIVERY_LIMITS.minDuration}
                max={unitLimit}
                step={1}
                data-testid="preorder-delivery-min-input"
                value={Number.isFinite(currentMin) ? currentMin : ''}
                onChange={(e) => {
                  const val = e.target.value === '' ? NaN : Number(e.target.value);
                  handleWindowChange(val, maxInt, currentUnit);
                }}
                aria-label="Minimum estimated delivery duration"
                className="w-full min-h-[42px] rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] tabular-nums focus:outline-none focus:border-[#A981FF]"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-[#574D66] block mb-1">
                Maximum duration
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={PREORDER_DELIVERY_LIMITS.minDuration}
                max={unitLimit}
                step={1}
                data-testid="preorder-delivery-max-input"
                value={Number.isFinite(currentMax) ? currentMax : ''}
                onChange={(e) => {
                  const val = e.target.value === '' ? NaN : Number(e.target.value);
                  handleWindowChange(minInt, val, currentUnit);
                }}
                aria-label="Maximum estimated delivery duration"
                className="w-full min-h-[42px] rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] tabular-nums focus:outline-none focus:border-[#A981FF]"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-[#574D66] block mb-1">
                Unit
              </label>
              <select
                data-testid="preorder-delivery-unit-select"
                value={currentUnit}
                onChange={(e) => {
                  const nextUnit = e.target.value === 'weeks' ? 'weeks' : 'days';
                  const convertedMin =
                    nextUnit === 'weeks'
                      ? Math.max(1, Math.min(PREORDER_DELIVERY_LIMITS.maxWeeks, Math.round(minInt / 7)))
                      : Math.max(1, Math.min(PREORDER_DELIVERY_LIMITS.maxDays, Math.round(minInt * 7)));
                  const convertedMax =
                    nextUnit === 'weeks'
                      ? Math.max(convertedMin, Math.min(PREORDER_DELIVERY_LIMITS.maxWeeks, Math.round(maxInt / 7)))
                      : Math.max(convertedMin, Math.min(PREORDER_DELIVERY_LIMITS.maxDays, Math.round(maxInt * 7)));
                  handleWindowChange(
                    Number.isFinite(convertedMin) ? convertedMin : nextUnit === 'weeks' ? 2 : 10,
                    Number.isFinite(convertedMax) ? convertedMax : nextUnit === 'weeks' ? 3 : 17,
                    nextUnit
                  );
                }}
                aria-label="Estimated delivery duration unit"
                className="w-full min-h-[42px] rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:outline-none focus:border-[#A981FF]"
              >
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
              </select>
            </div>
          </div>

          {windowErrors.length > 0 ? (
            <p
              data-testid="preorder-delivery-window-error"
              role="alert"
              className="text-[11px] font-medium text-[#C53030]"
            >
              {windowErrors[0]}
            </p>
          ) : (
            <div
              data-testid="preorder-delivery-window-preview"
              className="rounded-lg bg-[#FAF8F4] border border-[#EAE6F0] px-3 py-2 text-[11px] text-[#30102F] flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-semibold">{liveWindowLabel}</span>
              <span className="text-[#716B7B]">Shown to customers as an estimate (not guaranteed)</span>
            </div>
          )}
        </div>

        {/* One-payment Delivery Rule Notice */}
        <div className="md:col-span-2 rounded-xl border border-[#D0BCFC] bg-[#FFFFFF] p-3 text-[11px] text-[#30102F] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#5E3AB8] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">One-Payment Delivery Experience</div>
            <p className="text-[#574D66] leading-relaxed">
              Include any international sourcing, freight, and customs costs in your listed selling price. Nigerian last-mile delivery is calculated from your configured Nigerian dispatch location and paid once by the customer at checkout — no second delivery payment may be requested after arrival in Nigeria.
            </p>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Image Representation Label *
          </label>
          <select
            value={meta.photoKind || 'representative_model'}
            onChange={(e) => onChange({ ...meta, photoKind: e.target.value as PreorderPhotoKind })}
            className="w-full min-h-[42px] rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          >
            <option value="representative_model">Representative Model Photo (not actual unit)</option>
            <option value="supplier_reference">Supplier Reference Photo</option>
            <option value="actual_unit">Actual Unit Photo (unit already photographed)</option>
          </select>
        </div>

        <div>
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Expected Condition Grade &amp; Spec Commitment *
          </label>
          <input
            type="text"
            value={meta.conditionExpectation || ''}
            onChange={(e) => onChange({ ...meta, conditionExpectation: e.target.value })}
            placeholder="e.g. Foreign-Used Excellent, Unlocked, ≥88% battery health"
            className="w-full min-h-[42px] rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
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
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </div>

        <div className="md:col-span-2">
          <label className="text-xs font-semibold text-[#24212B] block mb-1">
            Additional information customers should know{' '}
            <span className="font-normal text-[#716B7B]">(Optional)</span>
          </label>
          <textarea
            rows={2}
            maxLength={500}
            value={meta.additionalCustomerNotes || ''}
            onChange={(e) => onChange({ ...meta, additionalCustomerNotes: e.target.value })}
            placeholder="Concise notes on supplier availability, special accessories, regional variant details, or handling considerations."
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </div>
      </div>

      <div className="rounded-lg border border-[#EAE6F0] bg-white p-3 text-xs text-[#24212B] space-y-1">
        <div className="flex items-center gap-1.5 font-semibold text-[#5E3AB8]">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>Pre-order Service Fee Schedule ({APPROVED_PREORDER_FEE_CONFIG.version})</span>
        </div>
        <p className="text-[11px] text-[#716B7B]">
          Pre-order sub-orders apply Vendor Fee <strong>0.5% (₦1,500–₦3,000 max)</strong> and Customer Fee <strong>1.5% (₦800–₦2,000 max)</strong>, delivery excluded. Ready for Delivery items continue using <strong>2026.4</strong> (Vendor 0.5% ₦500–₦1,800; Customer 0.3% ₦500–₦1,200).
          {priceNaira > 0 && (
            <span>
              {' '}Preview at ₦{priceNaira.toLocaleString('en-NG')}: Customer ₦{feePreview.customerFeeNaira.toLocaleString('en-NG')} · Vendor ₦{feePreview.vendorFeeNaira.toLocaleString('en-NG')}.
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
