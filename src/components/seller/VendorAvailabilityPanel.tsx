import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, PauseCircle, Store } from 'lucide-react';
import {
  DEFAULT_WEEKLY_OPERATING_HOURS,
  type EvaluatedVendorAvailability,
  type VendorAvailabilitySettingsDto,
  type VendorManualOverride,
} from '../../utils/vendorAvailabilityEngine';

interface VendorAvailabilityPanelProps {
  vendorId: string;
}

const DAY_LABELS = [
  { key: '1', name: 'Mon' },
  { key: '2', name: 'Tue' },
  { key: '3', name: 'Wed' },
  { key: '4', name: 'Thu' },
  { key: '5', name: 'Fri' },
  { key: '6', name: 'Sat' },
  { key: '0', name: 'Sun' },
];

export const VendorAvailabilityPanel: React.FC<VendorAvailabilityPanelProps> = ({ vendorId }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<VendorAvailabilitySettingsDto | null>(null);
  const [evaluated, setEvaluated] = useState<EvaluatedVendorAvailability | null>(null);
  const [pickupEnabled, setPickupEnabled] = useState(true);
  const [pickupInstructions, setPickupInstructions] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/vendor/availability-settings?vendorId=${encodeURIComponent(vendorId)}`, {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.settings) return;
        setSettings(data.settings);
        setEvaluated(data.evaluated || null);
        if (typeof data.evaluated?.pickupEnabled === 'boolean') {
          setPickupEnabled(data.evaluated.pickupEnabled);
        }
        setPickupInstructions(data.evaluated?.pickupInstructions || '');
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId]);

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const resp = await fetch('/api/vendor/availability-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          vendorId,
          manualOverride: settings.manualOverride,
          pauseReason: settings.pauseReason || null,
          reopensAt: settings.reopensAt || null,
          operatingHours: settings.operatingHours,
          acceptReadyOrdersWhenClosed: settings.acceptReadyOrdersWhenClosed,
          acceptPreordersWhenClosed: settings.acceptPreordersWhenClosed,
          expectedResponseLabel: settings.expectedResponseLabel,
          acknowledgementWindowMinutes: settings.acknowledgementWindowMinutes,
          pickupEnabled,
          pickupInstructions: pickupInstructions.trim() || null,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data?.error || 'Could not save store availability.');
      } else {
        setSettings(data.settings);
        setEvaluated(data.evaluated || null);
        setMessage('Store availability and operating hours saved (Africa/Lagos).');
      }
    } catch {
      setError('Network error saving availability settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-5 text-xs text-[#716B7B]">
        Loading store availability settings…
      </div>
    );
  }

  return (
    <div
      data-testid="vendor-availability-panel"
      className="rounded-2xl border border-[#EAE6F0] bg-white p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#24212B] flex items-center gap-2">
            <Store className="w-4 h-4 text-[#5B37B7]" />
            Store Availability &amp; Operating Hours
          </h3>
          <p className="text-[11px] text-[#665E73] mt-0.5">
            Online Presence (heartbeat) is tracked separately from your scheduled Africa/Lagos store hours.
          </p>
        </div>
        {evaluated && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
              evaluated.storeStatus === 'open'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : evaluated.storeStatus === 'closed'
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {evaluated.storeStatus === 'paused_by_admin' ||
            evaluated.storeStatus === 'paused_by_vendor' ? (
              <PauseCircle className="w-3.5 h-3.5" />
            ) : (
              <Clock className="w-3.5 h-3.5" />
            )}
            {evaluated.storeStatusLabel}
          </span>
        )}
      </div>

      {settings.adminPaused && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 text-[11px]">
          <strong>Admin Hold Active:</strong> {settings.adminPauseReason || 'Ordering paused by UrPlug operations.'}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="space-y-1">
          <span className="font-medium text-[#4B4457]">Store Mode</span>
          <select
            value={settings.manualOverride}
            onChange={(e) =>
              setSettings({ ...settings, manualOverride: e.target.value as VendorManualOverride })
            }
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          >
            <option value="auto">Follow weekly schedule (Auto)</option>
            <option value="open">Force Open now</option>
            <option value="closed">Force Closed</option>
            <option value="paused">Temporarily Pause Orders</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#4B4457]">Expected Response Label</span>
          <input
            type="text"
            value={settings.expectedResponseLabel || ''}
            onChange={(e) => setSettings({ ...settings, expectedResponseLabel: e.target.value })}
            placeholder="Usually responds within 2 hours"
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#4B4457]">Pause / Closure Note</span>
          <input
            type="text"
            value={settings.pauseReason || ''}
            onChange={(e) => setSettings({ ...settings, pauseReason: e.target.value })}
            placeholder="Optional customer-facing note"
            className="w-full rounded-xl border border-[#EAE6F0] bg-white px-3 py-2 text-xs text-[#24212B]"
          />
        </label>
      </div>

      <div className="space-y-2">
        <div className="font-medium text-[#4B4457]">Weekly Hours (Africa/Lagos WAT)</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {DAY_LABELS.map((d) => {
            const cur =
              settings.operatingHours[d.key] ||
              DEFAULT_WEEKLY_OPERATING_HOURS[d.key] || { open: false, start: '09:00', end: '18:00' };
            return (
              <div
                key={d.key}
                className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#24212B]">{d.name}</span>
                  <label className="inline-flex items-center gap-1 text-[10px]">
                    <input
                      type="checkbox"
                      checked={cur.open}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          operatingHours: {
                            ...settings.operatingHours,
                            [d.key]: { ...cur, open: e.target.checked },
                          },
                        })
                      }
                      className="accent-[#A981FF]"
                    />
                    Open
                  </label>
                </div>
                {cur.open && (
                  <div className="flex items-center gap-1">
                    <input
                      type="time"
                      value={cur.start}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          operatingHours: {
                            ...settings.operatingHours,
                            [d.key]: { ...cur, start: e.target.value },
                          },
                        })
                      }
                      className="w-full rounded border border-[#EAE6F0] bg-white px-1.5 py-1 text-[11px]"
                    />
                    <span className="text-[#716B7B]">–</span>
                    <input
                      type="time"
                      value={cur.end}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          operatingHours: {
                            ...settings.operatingHours,
                            [d.key]: { ...cur, end: e.target.value },
                          },
                        })
                      }
                      className="w-full rounded border border-[#EAE6F0] bg-white px-1.5 py-1 text-[11px]"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <div className="space-y-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3">
          <label className="flex items-center gap-2 text-[#24212B] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.acceptReadyOrdersWhenClosed}
              onChange={(e) =>
                setSettings({ ...settings, acceptReadyOrdersWhenClosed: e.target.checked })
              }
              className="accent-[#A981FF]"
            />
            Accept ready-stock orders while closed (confirmed on reopen)
          </label>
          <label className="flex items-center gap-2 text-[#24212B] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.acceptPreordersWhenClosed}
              onChange={(e) =>
                setSettings({ ...settings, acceptPreordersWhenClosed: e.target.checked })
              }
              className="accent-[#A981FF]"
            />
            Accept pre-orders while closed
          </label>
        </div>

        <div className="space-y-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3">
          <label className="flex items-center gap-2 text-[#24212B] cursor-pointer font-medium">
            <input
              type="checkbox"
              checked={pickupEnabled}
              onChange={(e) => setPickupEnabled(e.target.checked)}
              className="accent-[#A981FF]"
            />
            Allow In-Store Physical Pickup (₦0 fee)
          </label>
          {pickupEnabled && (
            <input
              type="text"
              value={pickupInstructions}
              onChange={(e) => setPickupInstructions(e.target.value)}
              placeholder="Pickup hours / area hint (no private residential address)"
              className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-[11px]"
            />
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="rounded-xl bg-[#A981FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9366FA] disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save Availability Settings'}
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
