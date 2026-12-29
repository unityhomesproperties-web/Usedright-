import React, { useEffect, useMemo, useState } from 'react';
import {
  Truck,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Search,
  History,
  Save,
  Package,
  Ban,
} from 'lucide-react';
import { SculptedIconBadge } from '../common/SculptedIconBadge';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import {
  bulkUpdateVendorDeliveryStatesApi,
  fetchVendorDeliveryProfileApi,
  saveVendorDeliveryProfileApi,
  type DeliveryStateSummaryRow,
  type VendorDeliveryProfileResponse,
} from '../../utils/apiClient';
import { formatNaira } from '../../utils/marketplace';

interface VendorDeliverySettingsPanelProps {
  vendorId: string;
  defaultState?: string;
  defaultCity?: string;
}

export const VendorDeliverySettingsPanel: React.FC<VendorDeliverySettingsPanelProps> = ({
  vendorId,
  defaultState = 'Lagos State',
  defaultCity = 'Ikeja',
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [data, setData] = useState<VendorDeliveryProfileResponse | null>(null);

  // Base profile form state
  const [dispatchState, setDispatchState] = useState(defaultState);
  const [dispatchCityOrLga, setDispatchCityOrLga] = useState(defaultCity);
  const [localKeywordsText, setLocalKeywordsText] = useState('');
  const [localFee, setLocalFee] = useState(2000);
  const [sameStateFee, setSameStateFee] = useState(3000);
  const [interstateFee, setInterstateFee] = useState(5000);
  const [localEtaMin, setLocalEtaMin] = useState(1);
  const [localEtaMax, setLocalEtaMax] = useState(2);
  const [sameStateEtaMin, setSameStateEtaMin] = useState(1);
  const [sameStateEtaMax, setSameStateEtaMax] = useState(3);
  const [interstateEtaMin, setInterstateEtaMin] = useState(3);
  const [interstateEtaMax, setInterstateEtaMax] = useState(6);
  const [fragileSurcharge, setFragileSurcharge] = useState(0);
  const [bulkySurcharge, setBulkySurcharge] = useState(0);
  const [monitorSurcharge, setMonitorSurcharge] = useState(0);

  // 36 states + FCT matrix controls
  const [stateSearch, setStateSearch] = useState('');
  const [selectedStates, setSelectedStates] = useState<string[]>([]);
  const [bulkRuleType, setBulkRuleType] = useState<'custom' | 'free' | 'unavailable' | 'default'>('custom');
  const [bulkFee, setBulkFee] = useState(4500);
  const [bulkEtaMin, setBulkEtaMin] = useState('');
  const [bulkEtaMax, setBulkEtaMax] = useState('');
  const [bulkNote, setBulkNote] = useState('');

  const hydrateFromProfile = (res: VendorDeliveryProfileResponse) => {
    setData(res);
    const p = res.profile;
    if (p) {
      setDispatchState(p.dispatchState || defaultState);
      setDispatchCityOrLga(p.dispatchCityOrLga || defaultCity);
      setLocalKeywordsText((p.localAreaKeywords || []).join(', '));
      setLocalFee(p.localDeliveryFeeNaira);
      setSameStateFee(p.sameStateDeliveryFeeNaira);
      setInterstateFee(p.defaultInterstateFeeNaira);
      setLocalEtaMin(p.localEtaMinDays);
      setLocalEtaMax(p.localEtaMaxDays);
      setSameStateEtaMin(p.sameStateEtaMinDays);
      setSameStateEtaMax(p.sameStateEtaMaxDays);
      setInterstateEtaMin(p.interstateEtaMinDays);
      setInterstateEtaMax(p.interstateEtaMaxDays);
      setFragileSurcharge(Number(p.shippingClassSurcharges?.fragile ?? 0));
      setBulkySurcharge(Number(p.shippingClassSurcharges?.bulky ?? 0));
      setMonitorSurcharge(Number(p.shippingClassSurcharges?.oversized_monitor ?? 0));
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchVendorDeliveryProfileApi(vendorId).then((res) => {
      if (!active) return;
      if (res.ok && res.data) {
        hydrateFromProfile(res.data);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [vendorId]);

  const rows: DeliveryStateSummaryRow[] = useMemo(() => {
    if (data?.statesSummary && data.statesSummary.length > 0) {
      return data.statesSummary;
    }
    return NIGERIA_ALL_STATES.map((s) => ({
      stateName: s.value,
      shortLabel: s.shortLabel,
      isFct: Boolean(s.isFct),
      ruleType: 'default' as const,
      effectiveFeeNaira: s.value === dispatchState ? sameStateFee : interstateFee,
      isFree: (s.value === dispatchState ? sameStateFee : interstateFee) === 0,
      available: true,
      etaMinDays: s.value === dispatchState ? sameStateEtaMin : interstateEtaMin,
      etaMaxDays: s.value === dispatchState ? sameStateEtaMax : interstateEtaMax,
      notes: null,
    }));
  }, [data, dispatchState, sameStateFee, interstateFee, sameStateEtaMin, sameStateEtaMax, interstateEtaMin, interstateEtaMax]);

  const filteredRows = useMemo(() => {
    const q = stateSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.stateName.toLowerCase().includes(q) || r.shortLabel.toLowerCase().includes(q)
    );
  }, [rows, stateSearch]);

  const toggleStateSelection = (stateName: string) => {
    setSelectedStates((prev) =>
      prev.includes(stateName) ? prev.filter((s) => s !== stateName) : [...prev, stateName]
    );
  };

  const handleSaveBaseProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const res = await saveVendorDeliveryProfileApi({
      vendorId,
      dispatchCountry: 'Nigeria',
      dispatchState,
      dispatchCityOrLga: dispatchCityOrLga.trim(),
      localAreaKeywords: localKeywordsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      localDeliveryFeeNaira: Math.round(Number(localFee)),
      sameStateDeliveryFeeNaira: Math.round(Number(sameStateFee)),
      defaultInterstateFeeNaira: Math.round(Number(interstateFee)),
      localEtaMinDays: Math.round(Number(localEtaMin)),
      localEtaMaxDays: Math.round(Number(localEtaMax)),
      sameStateEtaMinDays: Math.round(Number(sameStateEtaMin)),
      sameStateEtaMaxDays: Math.round(Number(sameStateEtaMax)),
      interstateEtaMinDays: Math.round(Number(interstateEtaMin)),
      interstateEtaMaxDays: Math.round(Number(interstateEtaMax)),
      shippingClassSurcharges: {
        fragile: Math.max(0, Math.round(Number(fragileSurcharge) || 0)),
        bulky: Math.max(0, Math.round(Number(bulkySurcharge) || 0)),
        oversized_monitor: Math.max(0, Math.round(Number(monitorSurcharge) || 0)),
      },
      status: 'active',
    });
    setSaving(false);
    if (!res.ok || !res.data) {
      setFeedback({ tone: 'err', text: res.error || 'Could not save delivery profile.' });
      return;
    }
    setFeedback({
      tone: res.data.suspiciousPricingFlag ? 'warn' : 'ok',
      text: res.data.suspiciousPricingFlag
        ? `Saved (v${res.data.profile.profileVersion}) and flagged for UrPlug pricing review: ${res.data.suspiciousReasons.join(' ')}`
        : `Delivery profile v${res.data.profile.profileVersion} saved. ${res.data.notice}`,
    });
    const refreshed = await fetchVendorDeliveryProfileApi(vendorId);
    if (refreshed.ok && refreshed.data) hydrateFromProfile(refreshed.data);
  };

  const handleBulkApply = async () => {
    if (selectedStates.length === 0) {
      setFeedback({ tone: 'warn', text: 'Select at least one state from the list below first.' });
      return;
    }
    if (!data?.configured) {
      setFeedback({
        tone: 'warn',
        text: 'Save your base dispatch location and default rates above before applying state overrides.',
      });
      return;
    }
    setBulkSaving(true);
    setFeedback(null);
    const res = await bulkUpdateVendorDeliveryStatesApi({
      vendorId,
      states: selectedStates,
      ruleType: bulkRuleType,
      feeNaira: bulkRuleType === 'custom' ? Math.round(Number(bulkFee)) : bulkRuleType === 'free' ? 0 : null,
      etaMinDays: bulkEtaMin !== '' ? Math.round(Number(bulkEtaMin)) : null,
      etaMaxDays: bulkEtaMax !== '' ? Math.round(Number(bulkEtaMax)) : null,
      notes: bulkNote.trim() || null,
    });
    setBulkSaving(false);
    if (!res.ok || !res.data) {
      setFeedback({ tone: 'err', text: res.error || 'Bulk update failed.' });
      return;
    }
    setFeedback({
      tone: 'ok',
      text: `Updated ${res.data.updatedCount} destination${res.data.updatedCount === 1 ? '' : 's'} (profile v${res.data.profile.profileVersion}).`,
    });
    setSelectedStates([]);
    setBulkNote('');
    const refreshed = await fetchVendorDeliveryProfileApi(vendorId);
    if (refreshed.ok && refreshed.data) hydrateFromProfile(refreshed.data);
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-6 text-sm text-[#716B7B]">
        Loading delivery &amp; shipping settings…
      </div>
    );
  }

  const freeCount = rows.filter((r) => r.available && r.isFree).length;
  const unavailableCount = rows.filter((r) => !r.available).length;
  const customCount = rows.filter((r) => r.ruleType === 'custom').length;

  return (
    <div className="space-y-5" data-testid="vendor-delivery-settings-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#24212B] flex items-center gap-2">
            <SculptedIconBadge kind="truck" size="md" />
            Delivery &amp; Shipping Pricing (36 States + FCT)
          </h3>
          <p className="text-xs text-[#665E73] mt-0.5">
            Set your dispatch hub, default zone rates, and custom destination overrides once. Changes apply only to future checkouts—paid orders keep their original snapshot.
          </p>
        </div>
        {data?.profile && (
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full bg-[#D0BCFC]/40 px-2.5 py-1 font-semibold text-[#24212B]">
              Profile v{data.profile.profileVersion}
            </span>
            {data.profile.suspiciousPricingFlag && (
              <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-1 font-semibold text-amber-900 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Under Review
              </span>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
            feedback.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : feedback.tone === 'warn'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Base Dispatch Hub & Default Zone Pricing */}
      <form
        onSubmit={handleSaveBaseProfile}
        className="rounded-2xl border border-[#EAE6F0] bg-white p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[#24212B]">
          <SculptedIconBadge kind="mapPin" size="sm" tone="soft" />
          <span>1. Dispatch Location &amp; Default Zone Rates</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#24212B] mb-1">Dispatch State *</label>
            <select
              value={dispatchState}
              onChange={(e) => setDispatchState(e.target.value)}
              className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
            >
              {NIGERIA_ALL_STATES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#24212B] mb-1">
              Dispatch City / LGA *
            </label>
            <input
              type="text"
              required
              value={dispatchCityOrLga}
              onChange={(e) => setDispatchCityOrLga(e.target.value)}
              placeholder="e.g. Ikeja, Wuse II, Port Harcourt"
              className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#24212B] mb-1">
              Local Areas (comma-separated)
            </label>
            <input
              type="text"
              value={localKeywordsText}
              onChange={(e) => setLocalKeywordsText(e.target.value)}
              placeholder="e.g. ikeja, maryland, ogba"
              className="w-full rounded-lg border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
            />
          </div>
        </div>
        <p className="text-[11px] text-[#716B7B]">
          Only your dispatch city and state are shown publicly to customers. Your private warehouse or residential street address is never exposed.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3 space-y-2">
            <div className="text-xs font-semibold text-[#24212B]">Local Delivery</div>
            <label className="block text-[11px] text-[#665E73]">
              Fee (₦ · 0 = Free)
              <input
                type="number"
                min={0}
                value={localFee}
                onChange={(e) => setLocalFee(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
            <div className="flex items-center gap-2 text-[11px]">
              <input
                type="number"
                min={0}
                max={60}
                value={localEtaMin}
                onChange={(e) => setLocalEtaMin(Number(e.target.value))}
                aria-label="Local ETA minimum business days"
                className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-xs"
              />
              <span>–</span>
              <input
                type="number"
                min={0}
                max={60}
                value={localEtaMax}
                onChange={(e) => setLocalEtaMax(Number(e.target.value))}
                aria-label="Local ETA maximum business days"
                className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-xs"
              />
              <span className="text-[#716B7B]">biz days</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3 space-y-2">
            <div className="text-xs font-semibold text-[#24212B]">Same State</div>
            <label className="block text-[11px] text-[#665E73]">
              Fee (₦ · 0 = Free)
              <input
                type="number"
                min={0}
                value={sameStateFee}
                onChange={(e) => setSameStateFee(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
            <div className="flex items-center gap-2 text-[11px]">
              <input
                type="number"
                min={0}
                max={60}
                value={sameStateEtaMin}
                onChange={(e) => setSameStateEtaMin(Number(e.target.value))}
                aria-label="Same-state ETA minimum business days"
                className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-xs"
              />
              <span>–</span>
              <input
                type="number"
                min={0}
                max={60}
                value={sameStateEtaMax}
                onChange={(e) => setSameStateEtaMax(Number(e.target.value))}
                aria-label="Same-state ETA maximum business days"
                className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-xs"
              />
              <span className="text-[#716B7B]">biz days</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#D0BCFC] bg-[#F5F0FF]/50 p-3 space-y-2">
            <div className="text-xs font-semibold text-[#24212B]">Default Interstate</div>
            <label className="block text-[11px] text-[#665E73]">
              Fee (₦ · applies to all enabled states)
              <input
                type="number"
                min={0}
                value={interstateFee}
                onChange={(e) => setInterstateFee(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
            <div className="flex items-center gap-2 text-[11px]">
              <input
                type="number"
                min={0}
                max={60}
                value={interstateEtaMin}
                onChange={(e) => setInterstateEtaMin(Number(e.target.value))}
                aria-label="Interstate ETA minimum business days"
                className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-xs"
              />
              <span>–</span>
              <input
                type="number"
                min={0}
                max={60}
                value={interstateEtaMax}
                onChange={(e) => setInterstateEtaMax(Number(e.target.value))}
                aria-label="Interstate ETA maximum business days"
                className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-xs"
              />
              <span className="text-[#716B7B]">biz days</span>
            </div>
          </div>
        </div>

        {/* Optional Shipping-Class Handling Surcharges */}
        <div className="pt-2 border-t border-[#EAE6F0]">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#24212B] mb-2">
            <Package className="w-3.5 h-3.5 text-[#5E3AB8]" />
            <span>Optional Special Handling Surcharges (₦ per shipment)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="text-[#665E73]">
              Fragile (Cameras / Glass)
              <input
                type="number"
                min={0}
                value={fragileSurcharge}
                onChange={(e) => setFragileSurcharge(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#EAE6F0] px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
            <label className="text-[#665E73]">
              Bulky (Desktops / Consoles)
              <input
                type="number"
                min={0}
                value={bulkySurcharge}
                onChange={(e) => setBulkySurcharge(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#EAE6F0] px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
            <label className="text-[#665E73]">
              Oversized Monitor / TV Box
              <input
                type="number"
                min={0}
                value={monitorSurcharge}
                onChange={(e) => setMonitorSurcharge(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#EAE6F0] px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <span className="text-[11px] text-[#716B7B]">
            Estimated transit times are in business days and shown as estimates, not guarantees.
          </span>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#A981FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9062f7] disabled:opacity-60 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving…' : 'Save Delivery Profile'}
          </button>
        </div>
      </form>

      {/* State-Specific Overrides & Bulk Editor (36 States + FCT) */}
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-[#24212B]">
              2. State-Specific Rates &amp; Bulk Updates (36 States + FCT)
            </h4>
            <p className="text-[11px] text-[#665E73]">
              {customCount} custom · {freeCount} free · {unavailableCount} unavailable · Remaining states use your default rate.
            </p>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#716B7B] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={stateSearch}
              onChange={(e) => setStateSearch(e.target.value)}
              placeholder="Filter states…"
              className="w-full rounded-lg border border-[#EAE6F0] pl-8 pr-3 py-1.5 text-xs text-[#24212B]"
            />
          </div>
        </div>

        {/* Bulk Action Toolbar */}
        <div className="rounded-xl border border-[#D0BCFC] bg-[#F5F0FF]/50 p-3 flex flex-wrap items-end gap-2.5 text-xs">
          <div>
            <span className="block text-[10px] font-semibold uppercase text-[#5E3AB8] mb-1">
              Selected ({selectedStates.length})
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedStates(filteredRows.map((r) => r.stateName))}
                className="rounded-lg border border-[#D0BCFC] bg-white px-2 py-1 text-[11px] font-medium text-[#24212B]"
              >
                Select Visible
              </button>
              <button
                type="button"
                onClick={() => setSelectedStates([])}
                className="rounded-lg border border-[#EAE6F0] bg-white px-2 py-1 text-[11px] text-[#665E73]"
              >
                Clear
              </button>
            </div>
          </div>

          <label className="text-[11px] font-medium text-[#24212B]">
            Rule
            <select
              value={bulkRuleType}
              onChange={(e) => setBulkRuleType(e.target.value as any)}
              className="mt-1 block rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
            >
              <option value="custom">Custom Fee (₦)</option>
              <option value="free">Free Delivery (₦0)</option>
              <option value="unavailable">Unavailable (Block Checkout)</option>
              <option value="default">Reset to Default Rate</option>
            </select>
          </label>

          {bulkRuleType === 'custom' && (
            <label className="text-[11px] font-medium text-[#24212B]">
              Fee (₦)
              <input
                type="number"
                min={0}
                value={bulkFee}
                onChange={(e) => setBulkFee(Number(e.target.value))}
                className="mt-1 block w-28 rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
              />
            </label>
          )}

          <label className="text-[11px] font-medium text-[#24212B]">
            ETA Days (optional)
            <div className="flex items-center gap-1 mt-1">
              <input
                type="number"
                min={0}
                max={60}
                placeholder="Min"
                value={bulkEtaMin}
                onChange={(e) => setBulkEtaMin(e.target.value)}
                className="w-14 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                min={0}
                max={60}
                placeholder="Max"
                value={bulkEtaMax}
                onChange={(e) => setBulkEtaMax(e.target.value)}
                className="w-14 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1.5 text-xs"
              />
            </div>
          </label>

          <label className="text-[11px] font-medium text-[#24212B] flex-1 min-w-[140px]">
            Note (optional)
            <input
              type="text"
              value={bulkNote}
              onChange={(e) => setBulkNote(e.target.value)}
              placeholder="e.g. No partner hub in this region"
              className="mt-1 block w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs text-[#24212B]"
            />
          </label>

          <button
            type="button"
            disabled={bulkSaving || selectedStates.length === 0}
            onClick={handleBulkApply}
            className="rounded-xl bg-[#24212B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#A981FF] disabled:opacity-50 transition-colors"
          >
            {bulkSaving ? 'Applying…' : `Apply to ${selectedStates.length}`}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[380px] overflow-y-auto pr-1">
          {filteredRows.map((row) => {
            const checked = selectedStates.includes(row.stateName);
            return (
              <label
                key={row.stateName}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors ${
                  checked
                    ? 'border-[#A981FF] bg-[#F5F0FF]'
                    : 'border-[#EAE6F0] bg-white hover:border-[#D0BCFC]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStateSelection(row.stateName)}
                    className="accent-[#A981FF]"
                  />
                  <span className="truncate font-medium text-[#24212B]">
                    {row.stateName}
                    {row.isFct ? ' ★' : ''}
                  </span>
                </div>
                <div className="shrink-0 text-right">
                  {!row.available ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                      <Ban className="w-2.5 h-2.5" /> Unavailable
                    </span>
                  ) : row.isFree ? (
                    <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Free
                    </span>
                  ) : (
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        row.ruleType === 'custom' ? 'text-[#5E3AB8]' : 'text-[#24212B]'
                      }`}
                    >
                      {formatNaira(row.effectiveFeeNaira || 0)}
                    </span>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </div>

      {/* Audit History */}
      {data?.auditLogs && data.auditLogs.length > 0 && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-2.5">
          <h4 className="text-xs font-semibold text-[#24212B] flex items-center gap-1.5 uppercase tracking-wide">
            <History className="w-3.5 h-3.5 text-[#5E3AB8]" />
            Recent Delivery Pricing Audit History
          </h4>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {data.auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] px-3 py-1.5 text-[11px]"
              >
                <span className="font-medium text-[#24212B]">
                  {log.action.replace(/_/g, ' ')} — <span className="font-normal text-[#665E73]">{log.reason}</span>
                </span>
                <span className="text-[#716B7B]">
                  {new Date(log.createdAt).toLocaleString('en-NG')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
