import React, { useState } from 'react';
import { CheckCircle2, LocateFixed, MapPin, ShieldCheck } from 'lucide-react';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import {
  detectApproximateNigerianLocation,
  usePreferredDeliveryLocation,
} from '../../hooks/usePreferredDeliveryLocation';

interface CustomerDeliveryPreferencesCardProps {
  isAuthenticated?: boolean;
}

export const CustomerDeliveryPreferencesCard: React.FC<CustomerDeliveryPreferencesCardProps> = ({
  isAuthenticated = true,
}) => {
  const { location, updateLocation } = usePreferredDeliveryLocation(isAuthenticated);
  const [stateDraft, setStateDraft] = useState(location.state);
  const [cityDraft, setCityDraft] = useState(location.city);
  const [suggestionsDraft, setSuggestionsDraft] = useState(location.suggestionsEnabled);
  const [detecting, setDetecting] = useState(false);
  const [pendingDetected, setPendingDetected] = useState<{
    state: string;
    city: string;
    label: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSave = () => {
    setErrorMsg(null);
    updateLocation(
      {
        state: stateDraft,
        city: cityDraft.trim(),
        suggestionsEnabled: suggestionsDraft,
      },
      isAuthenticated
    );
    setStatusMsg(`Preferred delivery location updated to ${cityDraft ? `${cityDraft.trim()}, ` : ''}${stateDraft}.`);
  };

  const handleUseCurrentLocation = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setDetecting(true);
    const res = await detectApproximateNigerianLocation();
    setDetecting(false);
    if (!res.ok || !res.state) {
      setErrorMsg(res.error || 'Could not detect approximate location.');
      return;
    }
    setPendingDetected({
      state: res.state,
      city: res.city || '',
      label: res.approximateLabel || res.state,
    });
  };

  const handleConfirmDetected = () => {
    if (!pendingDetected) return;
    setStateDraft(pendingDetected.state);
    setCityDraft(pendingDetected.city);
    updateLocation(
      {
        state: pendingDetected.state,
        city: pendingDetected.city,
        suggestionsEnabled: suggestionsDraft,
      },
      isAuthenticated
    );
    setStatusMsg(`Confirmed approximate location: ${pendingDetected.label}. Exact GPS was not saved.`);
    setPendingDetected(null);
  };

  return (
    <div
      data-testid="customer-delivery-preferences-card"
      className="bg-white rounded-2xl border border-[#D0BCFC] p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#24212B] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#5B37B7]" />
            Preferred Delivery Location
          </h3>
          <p className="text-[11px] text-[#574D66] mt-0.5">
            Used to estimate delivery fees and arrival windows nationwide. You can still shop from any vendor across Nigeria.
          </p>
        </div>
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={detecting}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] px-3 py-1.5 text-[11px] font-semibold text-[#30102F] hover:bg-[#D0BCFC]/50 disabled:opacity-60"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          {detecting ? 'Detecting…' : 'Use my current location'}
        </button>
      </div>

      {pendingDetected && (
        <div className="rounded-xl border border-[#A981FF] bg-[#F5F0FF] p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[#24212B]">
            We found your approximate delivery area:{' '}
            <strong>{pendingDetected.label}</strong>. Use this location?
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmDetected}
              className="rounded-lg bg-[#A981FF] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#9366FA]"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setPendingDetected(null)}
              className="rounded-lg border border-[#EAE6F0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#574D66]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="font-medium text-[#4B4457]">State (36 States + FCT)</span>
          <select
            data-testid="pref-delivery-state-select"
            value={stateDraft}
            onChange={(e) => setStateDraft(e.target.value)}
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:outline-none focus:border-[#A981FF]"
          >
            {NIGERIA_ALL_STATES.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#4B4457]">City / LGA (optional)</span>
          <input
            type="text"
            value={cityDraft}
            onChange={(e) => setCityDraft(e.target.value)}
            placeholder="e.g. Ikeja, Lekki, Wuse II"
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B] focus:outline-none focus:border-[#A981FF]"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 text-[11px] text-[#4B4457] cursor-pointer">
        <input
          type="checkbox"
          checked={suggestionsDraft}
          onChange={(e) => setSuggestionsDraft(e.target.checked)}
          className="rounded border-[#D0BCFC] accent-[#A981FF]"
        />
        Show delivery fee suggestions and same-day eligibility based on this state
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="inline-flex items-center gap-1.5 text-[10px] text-[#716B7B]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#5B37B7]" />
          Privacy: UrPlug never saves your exact GPS coordinates.
        </span>
        <button
          type="button"
          data-testid="pref-delivery-save-btn"
          onClick={handleSave}
          className="rounded-xl bg-[#A981FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9366FA]"
        >
          Save Preference
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          {errorMsg}
        </div>
      )}
    </div>
  );
};
