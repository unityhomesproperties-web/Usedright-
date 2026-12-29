import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Clock,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Layers,
  CheckCircle2,
  XCircle,
  Filter,
} from 'lucide-react';
import { getAuthSessionToken } from '../../utils/apiClient';
import { PreorderTimelinePanel } from '../orders/PreorderTimelinePanel';

interface FulfilmentOverview {
  datasetMode: string;
  includeDemo: boolean;
  fulfillmentType: string;
  analytics: {
    totalOrders: number;
    readyStockCount: number;
    preorderCount: number;
    mixedCheckoutParentCount: number;
    delayedPreorderCount: number;
    escalationCount: number;
    pendingEvidenceCount: number;
    pendingProposalCount: number;
    pendingRefundCount: number;
    avgPreorderSourcingDays: number | null;
    avgReadyStockDeliveryHours: number | null;
    sourcingSampleCount: number;
    deliverySampleCount: number;
  };
  escalations: Array<{
    id: string;
    orderNumber: string;
    vendorName: string;
    fulfillmentType: string;
    fulfillmentStatus: string;
    preorderStage: string | null;
    delayCount: number;
    disputePaused: boolean;
    totalAmount: number;
    isDemo: boolean;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    parentOrderId?: string | null;
    isMixedChild: boolean;
    vendorName: string;
    buyerName: string;
    fulfillmentType: string;
    fulfillmentStatus: string;
    preorderStage: string | null;
    sourcingMode?: string | null;
    delayCount: number;
    totalAmount: number;
    paymentStatus: string;
    disputePaused: boolean;
    isDemo: boolean;
    createdAt: string;
  }>;
  pendingEvidence: Array<{
    id: string;
    orderId: string;
    evidenceKind: string;
    caption?: string | null;
    uploadedByRole: string;
    verificationStatus: string;
    createdAt: string;
  }>;
  refundRequests: Array<{
    id: string;
    orderId: string;
    amountNaira: number;
    status: string;
    reason: string;
    isDemo: boolean;
  }>;
}

export const AdminFulfilmentOpsSection: React.FC = () => {
  const [data, setData] = useState<FulfilmentOverview | null>(null);
  const [includeDemo, setIncludeDemo] = useState(false);
  const [fulfilmentFilter, setFulfilmentFilter] = useState<'all' | 'ready_stock' | 'preorder' | 'mixed'>('all');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const authHeaders = () => {
    const token = getAuthSessionToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const load = useCallback(async () => {
    setError(null);
    try {
      const token = getAuthSessionToken();
      const res = await fetch(
        `/api/admin/fulfilment/overview?includeDemo=${includeDemo}&fulfillmentType=${fulfilmentFilter}`,
        {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not load fulfilment overview.');
      setData(json);
    } catch (e: any) {
      setError(e?.message || 'Network error loading fulfilment overview.');
    }
  }, [includeDemo, fulfilmentFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReviewEvidence = async (
    orderId: string,
    evidenceId: string,
    decision: 'platform_verified' | 'rejected'
  ) => {
    setBusyId(evidenceId);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/evidence/${evidenceId}/review`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          decision,
          reviewNotes:
            decision === 'platform_verified'
              ? 'Verified by Operations manager.'
              : 'Rejected — please re-upload clear evidence.',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Review failed.');
      setNotice(`Evidence marked ${decision === 'platform_verified' ? 'Platform Verified' : 'Rejected'}.`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Evidence review failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleIntervention = async (
    orderId: string,
    action: 'escalate_review' | 'pause_payout' | 'cancel_queue_refund'
  ) => {
    setBusyId(orderId);
    setNotice(null);
    try {
      const reason =
        action === 'cancel_queue_refund'
          ? 'Admin cancelled order via Fulfilment Ops and queued Maker-Checker refund.'
          : action === 'pause_payout'
          ? 'Payout paused by Operations manager for review.'
          : 'Escalated to admin review queue.';
      const res = await fetch(`/api/admin/orders/${orderId}/preorder-intervention`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ action, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Intervention failed.');
      setNotice(`Intervention applied (${action.replace(/_/g, ' ')}).`);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Intervention failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      data-testid="admin-fulfilment-ops-section"
      className="rounded-2xl border border-[#EAE6F0] bg-white p-4 sm:p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#A981FF]" />
            Unified Fulfilment Operations &amp; Analytics
          </h4>
          <p className="text-[11px] text-[#716B7B]">
            Ready-for-delivery vs pre-order durations are separated, and demo data is excluded unless explicitly toggled on.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] px-3 py-1.5 text-[11px] font-semibold text-[#30102F] cursor-pointer">
            <input
              type="checkbox"
              data-testid="admin-include-demo-toggle"
              checked={includeDemo}
              onChange={(e) => setIncludeDemo(e.target.checked)}
              className="accent-[#A981FF]"
            />
            Include Demo Records ({includeDemo ? 'Demo Included' : 'Live Only'})
          </label>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Filter className="w-3.5 h-3.5 text-[#716B7B] mr-1" />
        {(
          [
            { key: 'all', label: 'All Orders' },
            { key: 'ready_stock', label: 'Ready for Delivery' },
            { key: 'preorder', label: 'Pre-order' },
            { key: 'mixed', label: 'Mixed Checkouts' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            data-testid={`admin-fulfilment-filter-${tab.key}`}
            onClick={() => setFulfilmentFilter(tab.key)}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
              fulfilmentFilter === tab.key
                ? 'bg-[#30102F] text-white border-[#30102F]'
                : 'bg-[#FAF8F4] text-[#30102F] border-[#EAE6F0] hover:border-[#A981FF]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-[#FED7D7] bg-[#FFF5F5] p-3 text-[#C53030] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-[#238653] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {data && (
        <>
          {/* Separated Analytics Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] text-[#716B7B]">Ready / Pre-order / Mixed</div>
              <div className="text-sm font-bold text-[#24212B] tabular-nums mt-0.5">
                {data.analytics.readyStockCount} / {data.analytics.preorderCount} / {data.analytics.mixedCheckoutParentCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] text-[#716B7B]">Avg Sourcing Duration (Pre-order)</div>
              <div className="text-sm font-bold text-[#5E3AB8] tabular-nums mt-0.5">
                {data.analytics.avgPreorderSourcingDays !== null
                  ? `${data.analytics.avgPreorderSourcingDays} days`
                  : 'No samples'}
              </div>
            </div>
            <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] text-[#716B7B]">Avg Domestic Delivery (Ready)</div>
              <div className="text-sm font-bold text-[#238653] tabular-nums mt-0.5">
                {data.analytics.avgReadyStockDeliveryHours !== null
                  ? `${data.analytics.avgReadyStockDeliveryHours} hrs`
                  : 'No samples'}
              </div>
            </div>
            <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-3">
              <div className="text-[10px] text-[#716B7B]">Escalations / Pending Evidence</div>
              <div className="text-sm font-bold text-[#C53030] tabular-nums mt-0.5">
                {data.analytics.escalationCount} / {data.analytics.pendingEvidenceCount}
              </div>
            </div>
          </div>

          {/* Evidence Verification Queue */}
          {data.pendingEvidence.length > 0 && (
            <div className="rounded-xl border border-[#D0BCFC] bg-[#F5F0FF]/40 p-3 space-y-2">
              <div className="font-bold text-[#30102F] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#7E4EF2]" />
                Vendor-Submitted Evidence Awaiting Verification ({data.pendingEvidence.length})
              </div>
              <div className="space-y-1.5">
                {data.pendingEvidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#EAE6F0] rounded-lg px-3 py-2"
                  >
                    <div>
                      <span className="font-semibold capitalize">{ev.evidenceKind.replace(/_/g, ' ')}</span>
                      <span className="text-[#716B7B] ml-2 font-mono text-[10px]">Order: {ev.orderId}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <a
                        href={`/api/orders/${ev.orderId}/evidence/${ev.id}/download`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-1 rounded border border-[#EAE6F0] text-[#5E3AB8] font-semibold"
                      >
                        Inspect
                      </a>
                      <button
                        type="button"
                        disabled={busyId === ev.id}
                        onClick={() => void handleReviewEvidence(ev.orderId, ev.id, 'platform_verified')}
                        className="px-2.5 py-1 rounded bg-[#238653] text-white font-semibold"
                      >
                        Verify
                      </button>
                      <button
                        type="button"
                        disabled={busyId === ev.id}
                        onClick={() => void handleReviewEvidence(ev.orderId, ev.id, 'rejected')}
                        className="px-2.5 py-1 rounded bg-[#C53030] text-white font-semibold inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3 h-3" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Escalations & Interventions */}
          {data.escalations.length > 0 && (
            <div className="rounded-xl border border-[#FED7D7] bg-[#FFF5F5]/50 p-3 space-y-2">
              <div className="font-bold text-[#C53030] flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                Escalation Queue ({data.escalations.length})
              </div>
              {data.escalations.map((esc) => (
                <div
                  key={esc.id}
                  className="bg-white border border-[#FED7D7] rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[#24212B]">{esc.orderNumber}</span>
                    <span className="text-[#4A4356]">{esc.vendorName}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold capitalize">
                      {(esc.preorderStage || esc.fulfillmentStatus).replace(/_/g, ' ')}
                    </span>
                    {esc.isDemo && (
                      <span className="px-1.5 py-0.5 rounded bg-[#F5F0FF] text-[#30102F] text-[10px] font-semibold">
                        DEMO
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === esc.id}
                      onClick={() => void handleIntervention(esc.id, 'pause_payout')}
                      className="px-2 py-1 rounded border border-[#EAE6F0] bg-white text-[#24212B] font-semibold"
                    >
                      Pause Payout
                    </button>
                    <button
                      type="button"
                      disabled={busyId === esc.id}
                      onClick={() => void handleIntervention(esc.id, 'cancel_queue_refund')}
                      className="px-2.5 py-1 rounded bg-[#C53030] text-white font-semibold"
                    >
                      Cancel &amp; Queue Refund
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Unified Orders Table */}
          <div className="space-y-1.5">
            {data.orders.length === 0 ? (
              <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-4 text-center text-[#716B7B]">
                No orders match this filter ({includeDemo ? 'Demo included' : 'Live only'}).
              </div>
            ) : (
              data.orders.slice(0, 25).map((ord) => {
                const isOpen = expandedOrderId === ord.id;
                return (
                  <div key={ord.id} className="rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-[#24212B]">{ord.orderNumber}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            ord.fulfillmentType === 'preorder'
                              ? 'bg-[#30102F] text-white'
                              : 'bg-[#ECFDF5] text-[#238653]'
                          }`}
                        >
                          {ord.fulfillmentType === 'preorder' ? 'PRE-ORDER' : 'READY'}
                        </span>
                        {ord.isMixedChild && (
                          <span className="px-1.5 py-0.5 rounded bg-[#D0BCFC] text-[#30102F] text-[10px] font-semibold">
                            MIXED
                          </span>
                        )}
                        {ord.isDemo && (
                          <span className="px-1.5 py-0.5 rounded border border-[#D0BCFC] bg-white text-[#5E3AB8] text-[10px] font-semibold">
                            DEMO
                          </span>
                        )}
                        <span className="text-[#4A4356]">{ord.vendorName}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums">
                          ₦{Number(ord.totalAmount || 0).toLocaleString('en-NG')}
                        </span>
                        {ord.fulfillmentType === 'preorder' && (
                          <button
                            type="button"
                            onClick={() => setExpandedOrderId(isOpen ? null : ord.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#D0BCFC] bg-white text-[#30102F] font-semibold text-[10px]"
                          >
                            {isOpen ? (
                              <>Hide <ChevronUp className="w-3 h-3" /></>
                            ) : (
                              <>Inspect <ChevronDown className="w-3 h-3" /></>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    {isOpen && ord.fulfillmentType === 'preorder' && (
                      <div className="pt-2 border-t border-[#EAE6F0]">
                        <PreorderTimelinePanel
                          orderId={ord.id}
                          viewerRole="admin"
                          onUpdated={() => void load()}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};
