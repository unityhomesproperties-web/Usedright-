import React, { useCallback, useEffect, useState } from 'react';
import {
  Globe,
  Layers,
  ShieldAlert,
  CheckCircle2,
  Clock,
  AlertTriangle,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  XCircle,
} from 'lucide-react';
import {
  getAuthSessionToken,
  updateAdminVendorOperatingModelApi,
  rejectAdminOperatingModelRequestApi,
} from '../../utils/apiClient';
import { PreorderTimelinePanel } from '../orders/PreorderTimelinePanel';
import { AdminFulfilmentOpsSection } from './AdminFulfilmentOpsSection';
import { AdminDeliveryGovernancePanel } from './AdminDeliveryGovernancePanel';

interface PreorderVendorRow {
  id: string;
  name: string;
  country: string;
  jurisdictionType: string;
  operatingModel: 'available_for_delivery' | 'preorder_only' | 'hybrid';
  sourcingRegions?: string[];
  nigerianPartnerName?: string | null;
  preorderEnabled: boolean;
  preorderMaxExposureNaira: number;
  requestedOperatingModel?: 'available_for_delivery' | 'preorder_only' | 'hybrid' | null;
  operatingModelRequestStatus?: 'pending' | 'approved' | 'rejected' | null;
  operatingModelRequestNotes?: string | null;
}

interface PreorderOversightData {
  preorderVendors: PreorderVendorRow[];
  preorderOrders: Array<{
    id: string;
    orderNumber: string;
    vendorId: string;
    totalAmount: number;
    preorderStage: string | null;
    delayCount: number;
    estimatedDeliveryEnd: string | null;
  }>;
  delayedOrdersCount: number;
  metrics?: {
    activePreorders: number;
    newPreorders: number;
    awaitingSourcing: number;
    supplierConfirmed: number;
    inTransit: number;
    awaitingArrival: number;
    delayed: number;
    approachingEta: number;
    failedSourcing: number;
    cancelled: number;
    awaitingAdminAttention: number;
    activePreorderCampaigns: number;
    campaignsAwaitingReview: number;
    preorderListingsTotal: number;
  };
  performance?: {
    totalPreorderOrders: number;
    completedCount: number;
    onTimeRatePct: number | null;
    avgSourcingDays: number | null;
    delayRatePct: number | null;
    failedSourcingRatePct: number | null;
    cancellationRatePct: number | null;
    refundRatePct: number | null;
    disputedCount: number;
    byCategory: Array<{ category: string; orders: number; delayed: number }>;
    byVendor: Array<{ vendorId: string; name: string; orders: number; delayed: number; failed: number }>;
    campaignRedemptionTotal: number;
    promotionCostByFunding: Record<string, number>;
  };
  feePolicy: {
    version: string;
    active: boolean;
    approvalStatus: string;
    customerFeeRate: number;
    customerFeeMinNaira: number;
    customerFeeMaxNaira: number;
    vendorFeeRate: number;
    vendorFeeMinNaira: number;
    vendorFeeMaxNaira: number;
  };
}

export const PreorderGovernancePanel: React.FC = () => {
  const [data, setData] = useState<PreorderOversightData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyVendorId, setBusyVendorId] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [rejectReasonByVendor, setRejectReasonByVendor] = useState<Record<string, string>>({});

  const loadOversight = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = getAuthSessionToken();
      const r = await fetch('/api/admin/preorder/oversight', {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json?.error || 'Unable to load preorder oversight.');
      setData(json);
    } catch (e: any) {
      setError(e?.message || 'Error loading preorder oversight');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOversight();
  }, [loadOversight]);

  const handleTogglePreorder = async (v: PreorderVendorRow, enable: boolean, nextModel?: PreorderVendorRow['operatingModel']) => {
    setBusyVendorId(v.id);
    setActionNotice(null);
    try {
      const res = await updateAdminVendorOperatingModelApi(v.id, {
        operatingModel: nextModel || v.operatingModel || 'hybrid',
        country: v.country || 'Nigeria',
        sourcingRegions: v.sourcingRegions || [],
        nigerianPartnerName: v.nigerianPartnerName || null,
        preorderEnabled: enable,
        preorderMaxExposureNaira: Number(v.preorderMaxExposureNaira || 5000000),
        notes: enable
          ? 'Approved via Admin Pre-order Governance Panel.'
          : 'Pre-order capability locked via Admin Pre-order Governance Panel.',
      });
      if (!res.ok) {
        setActionNotice(res.error || 'Could not update vendor operating model.');
        return;
      }
      setActionNotice(`Updated ${v.name}: preorder ${enable ? 'enabled' : 'locked'}.`);
      await loadOversight();
    } finally {
      setBusyVendorId(null);
    }
  };

  const handleRejectRequest = async (v: PreorderVendorRow) => {
    const reason = (rejectReasonByVendor[v.id] || '').trim() || 'Insufficient sourcing verification evidence provided.';
    setBusyVendorId(v.id);
    setActionNotice(null);
    try {
      const res = await rejectAdminOperatingModelRequestApi(v.id, { reason });
      if (!res.ok) {
        setActionNotice(res.error || 'Could not reject request.');
        return;
      }
      setActionNotice(`Rejected operating-model change request for ${v.name}.`);
      setRejectReasonByVendor((prev) => ({ ...prev, [v.id]: '' }));
      await loadOversight();
    } finally {
      setBusyVendorId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-6 text-xs text-[#716B7B]">
        Loading preorder governance, live sourcing queue &amp; performance metrics...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-[#D9534F]/30 bg-[#D9534F]/5 p-5 text-xs text-[#D9534F]">
        {error || 'Preorder oversight unavailable.'}
      </div>
    );
  }

  const m = data.metrics;
  const p = data.performance;
  const pendingRequests = data.preorderVendors.filter((v) => v.operatingModelRequestStatus === 'pending');

  return (
    <div className="space-y-4" data-testid="admin-preorder-governance-panel">
      {actionNotice && (
        <div className="rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] px-4 py-2.5 text-xs text-[#30102F] flex items-center justify-between">
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice(null)} className="underline font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {/* Primary Live Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 tabular-nums">
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4">
          <p className="text-[11px] font-semibold text-[#716B7B]">Preorder Vendors</p>
          <p className="text-xl font-bold text-[#24212B] mt-1">{data.preorderVendors.length}</p>
        </div>
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4">
          <p className="text-[11px] font-semibold text-[#716B7B]">Active Pre-orders</p>
          <p className="text-xl font-bold text-[#24212B] mt-1">{m?.activePreorders ?? data.preorderOrders.length}</p>
        </div>
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4">
          <p className="text-[11px] font-semibold text-[#716B7B]">Awaiting Sourcing</p>
          <p className="text-xl font-bold text-[#7E4EF2] mt-1">{m?.awaitingSourcing ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4">
          <p className="text-[11px] font-semibold text-[#716B7B]">In Transit / Arriving</p>
          <p className="text-xl font-bold text-[#24212B] mt-1">
            {(m?.inTransit ?? 0) + (m?.awaitingArrival ?? 0)}
          </p>
        </div>
        <div className={`rounded-2xl border p-4 ${(m?.delayed ?? data.delayedOrdersCount) > 0 ? 'border-[#FED7D7] bg-[#FFF5F5]' : 'border-[#EAE6F0] bg-white'}`}>
          <p className="text-[11px] font-semibold text-[#716B7B]">Delayed / Failed</p>
          <p className="text-xl font-bold text-[#C53030] mt-1">
            {m?.delayed ?? data.delayedOrdersCount} / {m?.failedSourcing ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-[#D0BCFC] bg-[#F5F0FF]/50 p-4">
          <p className="text-[11px] font-semibold text-[#30102F]">Needs Admin Attention</p>
          <p className="text-xl font-bold text-[#5E3AB8] mt-1">{m?.awaitingAdminAttention ?? 0}</p>
        </div>
      </div>

      {/* Proposed Inactive Fee Policy Banner */}
      <div className="rounded-2xl border border-[#A981FF]/40 bg-[#F5F0FF]/50 p-4 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#5E3AB8]" />
            Proposed Preorder Fee Schedule ({data.feePolicy.version})
          </h4>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#C53030]">
            <ShieldAlert className="w-3.5 h-3.5" />
            {data.feePolicy.active ? 'ACTIVE' : 'INACTIVE — Pending Formal Approval'}
          </span>
        </div>
        <p className="text-xs text-[#24212B]/90">
          Customer: {(data.feePolicy.customerFeeRate * 100).toFixed(1)}% (₦
          {data.feePolicy.customerFeeMinNaira.toLocaleString('en-NG')}–₦
          {data.feePolicy.customerFeeMaxNaira.toLocaleString('en-NG')}) · Vendor:{' '}
          {(data.feePolicy.vendorFeeRate * 100).toFixed(1)}% (₦
          {data.feePolicy.vendorFeeMinNaira.toLocaleString('en-NG')}–₦
          {data.feePolicy.vendorFeeMaxNaira.toLocaleString('en-NG')}) · Delivery excluded.
        </p>
        <p className="text-[11px] text-[#716B7B]">
          Live checkout strictly uses active fee schedule <strong>2026.4</strong>. Programme eligibility requires Nigerian CAC details with clear legal entity, responsible person, and any Nigerian representative relationship (overseas structures subject to manual legal review).
        </p>
      </div>

      {/* Real DB-Derived Performance Reporting */}
      {p && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-3" data-testid="admin-preorder-performance">
          <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#7E4EF2]" />
            Pre-order &amp; Sourcing Performance Report
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs tabular-nums">
            <div className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="text-[10px] text-[#716B7B]">Total Orders</div>
              <div className="font-bold text-[#24212B]">{p.totalPreorderOrders}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="text-[10px] text-[#716B7B]">On-Time Rate</div>
              <div className="font-bold text-[#238653]">{p.onTimeRatePct !== null ? `${p.onTimeRatePct}%` : '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="text-[10px] text-[#716B7B]">Delay Rate</div>
              <div className="font-bold text-[#C53030]">{p.delayRatePct !== null ? `${p.delayRatePct}%` : '—'}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="text-[10px] text-[#716B7B]">Cancel / Refund</div>
              <div className="font-bold text-[#24212B]">
                {p.cancellationRatePct !== null ? `${p.cancellationRatePct}%` : '—'} /{' '}
                {p.refundRatePct !== null ? `${p.refundRatePct}%` : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="text-[10px] text-[#716B7B]">Disputed Orders</div>
              <div className="font-bold text-[#24212B]">{p.disputedCount}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="text-[10px] text-[#716B7B]">Campaign Redemptions</div>
              <div className="font-bold text-[#7E4EF2]">{p.campaignRedemptionTotal}</div>
            </div>
          </div>
          {p.byCategory.length > 0 && (
            <div className="flex flex-wrap gap-2 text-[11px]">
              {p.byCategory.map((row) => (
                <span
                  key={row.category}
                  className="px-2.5 py-1 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0] text-[#30102F] capitalize"
                >
                  {row.category}: <strong>{row.orders}</strong> ({row.delayed} delayed)
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pending Operating-Model Change Requests */}
      {pendingRequests.length > 0 && (
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2.5 text-xs">
          <h4 className="text-sm font-bold text-[#92400E] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            Pending Operating-Model Requests ({pendingRequests.length})
          </h4>
          {pendingRequests.map((v) => (
            <div
              key={v.id}
              className="p-3 rounded-xl bg-white border border-[#FDE68A] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <div className="font-semibold text-[#24212B]">
                  {v.name} →{' '}
                  <span className="text-[#5B37B7] capitalize">
                    {(v.requestedOperatingModel || 'hybrid').replace(/_/g, ' ')}
                  </span>
                </div>
                {v.operatingModelRequestNotes && (
                  <p className="text-[11px] text-[#4A4356] mt-0.5">{v.operatingModelRequestNotes}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={rejectReasonByVendor[v.id] || ''}
                  onChange={(e) =>
                    setRejectReasonByVendor((prev) => ({ ...prev, [v.id]: e.target.value }))
                  }
                  placeholder="Rejection reason..."
                  className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] text-[11px]"
                />
                <button
                  type="button"
                  disabled={busyVendorId === v.id}
                  onClick={() => void handleTogglePreorder(v, true, v.requestedOperatingModel || 'hybrid')}
                  className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyVendorId === v.id}
                  onClick={() => void handleRejectRequest(v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-semibold"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Vendor Operating Models Table */}
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-3">
        <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
          <Globe className="w-4 h-4 text-[#A981FF]" />
          Vendor Operating Models &amp; Preorder Permissions
        </h4>
        {data.preorderVendors.length === 0 ? (
          <p className="text-xs text-[#716B7B]">
            No vendors are currently configured for preorder sourcing. All vendors default to Ready Stock (`available_for_delivery`) with `preorderEnabled = false`.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EAE6F0] text-[#716B7B]">
                  <th className="py-2 pr-3 font-semibold">Vendor</th>
                  <th className="py-2 pr-3 font-semibold">Country &amp; CAC</th>
                  <th className="py-2 pr-3 font-semibold">Model</th>
                  <th className="py-2 pr-3 font-semibold">Preorder Gate</th>
                  <th className="py-2 pr-3 font-semibold">Exposure Cap</th>
                  <th className="py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.preorderVendors.map((v) => (
                  <tr key={v.id} className="border-b border-[#EAE6F0]/60">
                    <td className="py-2 pr-3 font-semibold text-[#24212B]">{v.name}</td>
                    <td className="py-2 pr-3 text-[#716B7B]">
                      {v.country} ({v.jurisdictionType === 'international' ? 'Intl — CAC Required' : 'Local — CAC Required'})
                    </td>
                    <td className="py-2 pr-3 capitalize">{v.operatingModel.replace(/_/g, ' ')}</td>
                    <td className="py-2 pr-3">
                      {v.preorderEnabled ? (
                        <span className="inline-flex items-center gap-1 text-[#16A34A] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Enabled
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#716B7B]">
                          <Clock className="w-3.5 h-3.5" /> Locked
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      ₦{Number(v.preorderMaxExposureNaira || 0).toLocaleString('en-NG')}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        disabled={busyVendorId === v.id}
                        onClick={() => void handleTogglePreorder(v, !v.preorderEnabled)}
                        className="px-2.5 py-1 rounded-lg border border-[#D0BCFC] bg-[#FAF9FC] hover:bg-[#F5F0FF] text-[#30102F] font-semibold"
                      >
                        {v.preorderEnabled ? 'Lock Pre-order' : 'Enable Pre-order'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Pre-order Orders Oversight with Embedded Timeline */}
      {data.preorderOrders.length > 0 && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-3">
          <h4 className="text-sm font-bold text-[#24212B]">
            Active Pre-order Orders &amp; Milestone Inspection ({data.preorderOrders.length})
          </h4>
          <div className="space-y-2 text-xs">
            {data.preorderOrders.map((ord) => {
              const isOpen = expandedOrderId === ord.id;
              return (
                <div key={ord.id} className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#24212B]">{ord.orderNumber}</span>
                      <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] capitalize">
                        {(ord.preorderStage || 'preorder_placed').replace(/_/g, ' ')}
                      </span>
                      {ord.delayCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-semibold">
                          {ord.delayCount} Delay(s)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold tabular-nums">
                        ₦{Number(ord.totalAmount || 0).toLocaleString('en-NG')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedOrderId(isOpen ? null : ord.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D0BCFC] bg-white text-[#30102F] font-semibold"
                      >
                        {isOpen ? (
                          <>
                            Hide Timeline <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            Inspect Timeline <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="pt-2 border-t border-[#EAE6F0]">
                      <PreorderTimelinePanel
                        orderId={ord.id}
                        viewerRole="admin"
                        onUpdated={() => void loadOversight()}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <AdminFulfilmentOpsSection />
      <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 sm:p-5">
        <AdminDeliveryGovernancePanel />
      </div>
    </div>
  );
};
