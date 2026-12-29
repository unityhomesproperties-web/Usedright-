import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Trash2, Zap } from 'lucide-react';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import type { VendorSameDayRuleDto } from '../../utils/vendorAvailabilityEngine';

interface VendorSameDayRulesPanelProps {
  vendorId: string;
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const VendorSameDayRulesPanel: React.FC<VendorSameDayRulesPanelProps> = ({ vendorId }) => {
  const [rules, setRules] = useState<VendorSameDayRuleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/vendor/same-day-rules?vendorId=${encodeURIComponent(vendorId)}`, {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.rules)) setRules(data.rules);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId]);

  const addRule = () => {
    setRules((prev) => [
      ...prev,
      {
        id: `tmp-${Date.now()}`,
        vendorId,
        stateName: 'Lagos State',
        cityOrLgaPattern: 'Ikeja, Lekki, Victoria Island',
        enabled: true,
        feeNaira: 4000,
        cutoffHour: 11,
        cutoffMinute: 0,
        dispatchStartHour: 9,
        arrivalWindowLabel: 'Same day between 2:00 PM – 7:00 PM',
        operatingDays: [1, 2, 3, 4, 5, 6],
        dailyCapacity: 10,
        restrictions: 'Ready-stock items only',
      },
    ]);
  };

  const updateRule = (idx: number, patch: Partial<VendorSameDayRuleDto>) => {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const toggleDay = (idx: number, day: number) => {
    setRules((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const set = new Set(r.operatingDays);
        if (set.has(day) && set.size > 1) set.delete(day);
        else set.add(day);
        return { ...r, operatingDays: Array.from(set).sort() };
      })
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const resp = await fetch('/api/vendor/same-day-rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          vendorId,
          rules: rules.map((r) => ({
            id: r.id.startsWith('sdr-') ? r.id : undefined,
            stateName: r.stateName,
            cityOrLgaPattern: r.cityOrLgaPattern || null,
            enabled: r.enabled,
            feeNaira: Math.max(0, Math.round(Number(r.feeNaira || 0))),
            cutoffHour: Number(r.cutoffHour ?? 11),
            cutoffMinute: Number(r.cutoffMinute ?? 0),
            dispatchStartHour: Number(r.dispatchStartHour ?? 9),
            arrivalWindowLabel: r.arrivalWindowLabel || 'Same day 2:00 PM – 7:00 PM',
            operatingDays: r.operatingDays.length > 0 ? r.operatingDays : [1, 2, 3, 4, 5],
            dailyCapacity: Math.max(1, Math.round(Number(r.dailyCapacity || 10))),
            restrictions: r.restrictions || null,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data?.error || 'Could not save same-day delivery rules.');
      } else {
        setRules(data.rules || []);
        setMessage('Same-day / express delivery rules saved (ready-stock only).');
      }
    } catch {
      setError('Network error saving same-day rules.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-5 text-xs text-[#716B7B]">
        Loading same-day delivery rules…
      </div>
    );
  }

  return (
    <div
      data-testid="vendor-sameday-rules-panel"
      className="rounded-2xl border border-[#EAE6F0] bg-white p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#24212B] flex items-center gap-2">
            <Zap className="w-4 h-4 text-[#5B37B7]" />
            Same-Day &amp; Express Delivery Rules
          </h3>
          <p className="text-[11px] text-[#665E73] mt-0.5">
            Applies strictly to ready-stock orders before the daily Africa/Lagos (WAT) cut-off time. Never shown on pre-orders during sourcing.
          </p>
        </div>
        <button
          type="button"
          onClick={addRule}
          className="inline-flex items-center gap-1 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] px-3 py-1.5 text-[11px] font-semibold text-[#30102F]"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Zone Rule
        </button>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D0BCFC] bg-[#FAF9FC] p-4 text-center text-[#665E73]">
          No same-day delivery rules configured yet. Add a zone rule if you offer express dispatch.
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule, idx) => (
            <div
              key={rule.id}
              className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-semibold text-[#24212B]">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => updateRule(idx, { enabled: e.target.checked })}
                    className="accent-[#A981FF]"
                  />
                  Rule Enabled
                </label>
                <button
                  type="button"
                  onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-[#4B4457]">State</span>
                  <select
                    value={rule.stateName}
                    onChange={(e) => updateRule(idx, { stateName: e.target.value })}
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs"
                  >
                    {NIGERIA_ALL_STATES.map((st) => (
                      <option key={st.value} value={st.value}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#4B4457]">Covered Cities / LGAs (optional)</span>
                  <input
                    type="text"
                    value={rule.cityOrLgaPattern || ''}
                    onChange={(e) => updateRule(idx, { cityOrLgaPattern: e.target.value })}
                    placeholder="e.g. Ikeja, Lekki, VI"
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#4B4457]">Fee (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={rule.feeNaira}
                    onChange={(e) => updateRule(idx, { feeNaira: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#4B4457]">Daily Capacity (slots)</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={rule.dailyCapacity}
                    onChange={(e) => updateRule(idx, { dailyCapacity: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-[#4B4457]">Cut-off Time (WAT 24h)</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={rule.cutoffHour}
                      onChange={(e) => updateRule(idx, { cutoffHour: Number(e.target.value) })}
                      className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1.5 text-xs"
                    />
                    <span>:</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={rule.cutoffMinute}
                      onChange={(e) => updateRule(idx, { cutoffMinute: Number(e.target.value) })}
                      className="w-16 rounded-lg border border-[#EAE6F0] bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] text-[#4B4457]">Estimated Same-Day Window</span>
                  <input
                    type="text"
                    value={rule.arrivalWindowLabel}
                    onChange={(e) => updateRule(idx, { arrivalWindowLabel: e.target.value })}
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#4B4457] mr-1">Days:</span>
                {SHORT_DAYS.map((dayLabel, dIdx) => {
                  const active = rule.operatingDays.includes(dIdx);
                  return (
                    <button
                      key={dayLabel}
                      type="button"
                      onClick={() => toggleDay(idx, dIdx)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-semibold border ${
                        active
                          ? 'border-[#A981FF] bg-[#A981FF] text-white'
                          : 'border-[#EAE6F0] bg-white text-[#665E73]'
                      }`}
                    >
                      {dayLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="rounded-xl bg-[#A981FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9366FA] disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save Same-Day Rules'}
        </button>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
          {error}
        </div>
      )}
    </div>
  );
};
