import React, { useEffect, useState } from 'react';
import { Truck, AlertTriangle, CheckCircle2, History, ShieldCheck } from 'lucide-react';
import {
  fetchAdminDeliveryGovernanceApi,
  reviewVendorDeliveryProfileAdminApi,
} from '../../utils/apiClient';
import { formatNaira } from '../../utils/marketplace';

export const AdminDeliveryGovernancePanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [notesByVendor, setNotesByVendor] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await fetchAdminDeliveryGovernanceApi();
    if (res.ok && res.data) {
      setData(res.data);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleReview = async (vendorId: string, decision: 'clear_flag' | 'flag_review') => {
    const notes = (notesByVendor[vendorId] || '').trim() || (decision === 'clear_flag' ? 'Reviewed and cleared by Admin.' : 'Flagged for delivery pricing verification.');
    setReviewingId(vendorId);
    const res = await reviewVendorDeliveryProfileAdminApi(vendorId, decision, notes);
    setReviewingId(null);
    if (res.ok) {
      setFeedback(`Updated vendor delivery status (${decision === 'clear_flag' ? 'Cleared' : 'Flagged'}).`);
      await load();
    } else {
      setFeedback(res.error || 'Could not update review status.');
    }
  };

  if (loading) {
    return <div className="p-4 text-xs text-[#716B7B]">Loading delivery governance overview…</div>;
  }

  const summary = data?.summary || {};
  const profiles: any[] = data?.profiles || [];
  const audits: any[] = data?.recentAudits || [];

  return (
    <div className="space-y-4" data-testid="admin-delivery-governance-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#5E3AB8]" />
            Vendor Delivery Pricing Governance
          </h4>
          <p className="text-[11px] text-[#665E73]">
            Review vendor dispatch locations, 36-state + FCT coverage, free/unavailable rules, and suspicious pricing alerts (threshold: {formatNaira(summary.suspiciousThresholdNaira || 25000)}).
          </p>
        </div>
        {feedback && (
          <span className="text-[11px] font-medium text-[#5E3AB8] bg-[#F5F0FF] px-2.5 py-1 rounded-full">
            {feedback}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3">
          <div className="text-[#665E73] text-[11px]">Configured Profiles</div>
          <div className="text-lg font-bold text-[#24212B]">{summary.configuredVendorsCount || 0}</div>
        </div>
        <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3">
          <div className="text-[#665E73] text-[11px]">Unconfigured Vendors</div>
          <div className="text-lg font-bold text-[#24212B]">{summary.unconfiguredVendorsCount || 0}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-amber-800 text-[11px]">Flagged for Review</div>
          <div className="text-lg font-bold text-amber-900">{summary.flaggedCount || 0}</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#EAE6F0] bg-white">
        <table className="w-full min-w-[700px] text-xs">
          <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-left text-[11px] text-[#665E73]">
            <tr>
              <th className="py-2.5 px-3">Vendor</th>
              <th className="py-2.5 px-3">Dispatch Hub</th>
              <th className="py-2.5 px-3">Local / State / Interstate</th>
              <th className="py-2.5 px-3">Overrides</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3">Admin Review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE6F0]">
            {profiles.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[#716B7B]">
                  No vendor delivery profiles configured yet.
                </td>
              </tr>
            ) : (
              profiles.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 px-3 font-medium text-[#24212B]">
                    {p.vendorName}
                    <div className="text-[10px] text-[#716B7B]">v{p.profileVersion}</div>
                  </td>
                  <td className="py-2.5 px-3 text-[#24212B]">
                    {p.dispatchCityOrLga}, {p.dispatchState}
                  </td>
                  <td className="py-2.5 px-3 text-[#24212B]">
                    {formatNaira(p.localDeliveryFeeNaira)} / {formatNaira(p.sameStateDeliveryFeeNaira)} / {formatNaira(p.defaultInterstateFeeNaira)}
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-[#665E73]">
                    {p.customStatesCount} custom · {p.freeStatesCount} free · {p.unavailableStatesCount} unavailable
                  </td>
                  <td className="py-2.5 px-3">
                    {p.suspiciousPricingFlag || p.status === 'flagged_review' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                        <AlertTriangle className="w-3 h-3" /> Flagged
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" /> Active
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={notesByVendor[p.vendorId] || ''}
                        onChange={(e) =>
                          setNotesByVendor((prev) => ({ ...prev, [p.vendorId]: e.target.value }))
                        }
                        placeholder="Review note…"
                        className="w-28 rounded-md border border-[#EAE6F0] px-2 py-1 text-[11px]"
                      />
                      {p.suspiciousPricingFlag || p.status === 'flagged_review' ? (
                        <button
                          type="button"
                          disabled={reviewingId === p.vendorId}
                          onClick={() => handleReview(p.vendorId, 'clear_flag')}
                          className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Clear
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={reviewingId === p.vendorId}
                          onClick={() => handleReview(p.vendorId, 'flag_review')}
                          className="rounded-md bg-[#24212B] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#A981FF]"
                        >
                          Flag
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {audits.length > 0 && (
        <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3 space-y-1.5">
          <div className="text-[11px] font-semibold text-[#24212B] flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-[#5E3AB8]" />
            Recent Delivery Governance Audit Trail
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1">
            {audits.slice(0, 12).map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#24212B] bg-white rounded-lg border border-[#EAE6F0] px-2.5 py-1"
              >
                <span>
                  <ShieldCheck className="w-3 h-3 inline text-[#5E3AB8] mr-1" />
                  <strong>{a.vendorId}</strong> · {a.action.replace(/_/g, ' ')} — {a.reason}
                </span>
                <span className="text-[#716B7B]">{new Date(a.createdAt).toLocaleString('en-NG')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
