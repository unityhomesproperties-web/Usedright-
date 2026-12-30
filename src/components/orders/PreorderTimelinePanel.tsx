import React, { useEffect, useState } from 'react';
import {
  Globe,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Upload,
  ShieldCheck,
  FileText,
  XCircle,
  GitBranch,
  Package,
} from 'lucide-react';
import { SculptedIconBadge } from '../common/SculptedIconBadge';
import { getAuthSessionToken } from '../../utils/apiClient';
import {
  PREORDER_STAGE_DEFINITIONS,
  type PreorderStage,
} from '../../utils/preorderEngine';
import {
  formatSourcingModeLabel,
  getPreorderStagesForMode,
  type SourcingMode,
} from '../../utils/fulfilmentEngine';

interface MilestoneRow {
  id: string;
  stage: string;
  status: string;
  actorRole: string;
  evidenceFileId?: string | null;
  customerMessage: string;
  revisedEtaStart?: string | null;
  revisedEtaEnd?: string | null;
  createdAt: string;
}

interface DelayRow {
  id: string;
  extensionNumber: number;
  originalEstimatedDeliveryEnd?: string | null;
  previousEstimatedDeliveryEnd?: string | null;
  revisedEstimatedDeliveryEnd?: string | null;
  reason: string;
  escalatedToAdmin: boolean;
  createdAt: string;
}

interface ProposalRow {
  id: string;
  status: string;
  mismatchReason: string;
  originalSpecSummary: string;
  proposedTitle: string;
  proposedSpecSummary: string;
  proposedCondition: string;
  priceDifferenceNaira: number;
  evidenceFileId?: string | null;
  customerDecisionNotes?: string | null;
  expiresAt: string;
}

interface EvidenceRow {
  id: string;
  evidenceKind: string;
  caption?: string | null;
  verificationStatus: string;
  badgeLabel: string;
  downloadPath: string;
  uploadedByRole: string;
  createdAt: string;
}

interface SiblingShipment {
  id: string;
  orderNumber: string;
  vendorName: string;
  fulfillmentType: string;
  fulfillmentStatus: string;
  preorderStage?: string | null;
  isCurrent: boolean;
}

interface RefundRow {
  id: string;
  status: string;
  amountNaira: number;
  method: string;
  reason: string;
}

interface PreorderTimelinePanelProps {
  orderId: string;
  viewerRole: 'buyer' | 'vendor' | 'admin';
  onUpdated?: () => void;
}

export const PreorderTimelinePanel: React.FC<PreorderTimelinePanelProps> = ({
  orderId,
  viewerRole,
  onUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [currentStage, setCurrentStage] = useState<string | null>(null);
  const [sourcingMode, setSourcingMode] = useState<SourcingMode>('international');
  const [delayCount, setDelayCount] = useState(0);
  const [maxDelayExtensions] = useState(2);
  const [origEtaStart, setOrigEtaStart] = useState<string | null>(null);
  const [origEtaEnd, setOrigEtaEnd] = useState<string | null>(null);
  const [etaStart, setEtaStart] = useState<string | null>(null);
  const [etaEnd, setEtaEnd] = useState<string | null>(null);
  const [milestones, setMilestones] = useState<MilestoneRow[]>([]);
  const [delays, setDelays] = useState<DelayRow[]>([]);
  const [proposals, setProposals] = useState<ProposalRow[]>([]);
  const [evidenceRecords, setEvidenceRecords] = useState<EvidenceRow[]>([]);
  const [siblings, setSiblings] = useState<SiblingShipment[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Vendor milestone form
  const [nextStage, setNextStage] = useState<PreorderStage>('vendor_confirmed');
  const [status, setStatus] = useState<'completed' | 'delayed'>('completed');
  const [uploadedEvidenceFileId, setUploadedEvidenceFileId] = useState<string>('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [customerMessage, setCustomerMessage] = useState('');
  const [revisedEtaEnd, setRevisedEtaEnd] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Vendor exception forms (toggleable)
  const [exceptionTab, setExceptionTab] = useState<'none' | 'mismatch' | 'failed'>('none');
  const [mismatchReason, setMismatchReason] = useState('');
  const [origSpec, setOrigSpec] = useState('');
  const [propTitle, setPropTitle] = useState('');
  const [propSpec, setPropSpec] = useState('');
  const [propCondition, setPropCondition] = useState('Grade A Pre-owned');
  const [propDelta, setPropDelta] = useState('0');
  const [failReason, setFailReason] = useState('');
  const [decisionNote, setDecisionNote] = useState('');

  const authHeaders = () => {
    const token = getAuthSessionToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getAuthSessionToken();
      const res = await fetch(`/api/orders/${orderId}/lifecycle`, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not load preorder timeline.');
        return;
      }
      const ord = json.order || {};
      const mode: SourcingMode = ord.sourcingMode === 'local_nigeria' ? 'local_nigeria' : 'international';
      setSourcingMode(mode);
      setCurrentStage(ord.preorderStage || null);
      setDelayCount(Number(ord.delayCount || 0));
      setOrigEtaStart(ord.originalEstimatedDeliveryStart || null);
      setOrigEtaEnd(ord.originalEstimatedDeliveryEnd || null);
      setEtaStart(ord.estimatedDeliveryStart || null);
      setEtaEnd(ord.estimatedDeliveryEnd || null);
      setMilestones(Array.isArray(json.milestones) ? json.milestones : []);
      setDelays(Array.isArray(json.delayHistory) ? json.delayHistory : []);
      setProposals(Array.isArray(json.alternativeProposals) ? json.alternativeProposals : []);
      setEvidenceRecords(Array.isArray(json.evidenceRecords) ? json.evidenceRecords : []);
      setSiblings(Array.isArray(json.siblingShipments) ? json.siblingShipments : []);
      setRefunds(Array.isArray(json.refundRequests) ? json.refundRequests : []);
    } catch {
      setError('Network error while loading preorder lifecycle.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [orderId]);

  const handleFileUpload = async (file: File | null, evidenceKind: string) => {
    if (!file) return;
    setUploadingFile(true);
    setError(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch(`/api/orders/${orderId}/evidence`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          base64Data,
          evidenceKind,
          caption: `${evidenceKind.replace(/_/g, ' ')} uploaded from order workspace`,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Evidence upload failed.');
        return;
      }
      setUploadedEvidenceFileId(json.fileAttachmentId || '');
      setFeedback(`Uploaded "${file.name}" privately (${json.evidence?.badgeLabel || 'Vendor-Submitted'}).`);
      await load();
    } catch {
      setError('Network error while uploading evidence file.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleRecordMilestone = async () => {
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/preorder-milestones`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          stage: nextStage,
          status,
          evidenceFileId: uploadedEvidenceFileId || null,
          customerMessage: customerMessage.trim(),
          revisedEtaEnd: revisedEtaEnd.trim() || null,
          idempotencyKey: `ui-pms-${orderId}-${nextStage}-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not record milestone.');
        return;
      }
      setCustomerMessage('');
      setUploadedEvidenceFileId('');
      setRevisedEtaEnd('');
      setFeedback('Milestone updated and shared with customer.');
      await load();
      onUpdated?.();
    } catch {
      setError('Network error while recording milestone.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProposeAlternative = async () => {
    if (!uploadedEvidenceFileId) {
      setError('Upload actual unit evidence photo first before proposing an alternative.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/alternative-proposals`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          mismatchReason,
          originalSpecSummary: origSpec,
          proposedTitle: propTitle,
          proposedSpecSummary: propSpec,
          proposedCondition: propCondition,
          priceDifferenceNaira: Number(propDelta || 0),
          evidenceFileId: uploadedEvidenceFileId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not submit alternative proposal.');
        return;
      }
      setExceptionTab('none');
      setMismatchReason('');
      setPropTitle('');
      setPropSpec('');
      setUploadedEvidenceFileId('');
      setFeedback('Alternative proposal sent. No substitution occurs unless the customer accepts.');
      await load();
      onUpdated?.();
    } catch {
      setError('Network error submitting alternative proposal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomerDecision = async (proposalId: string, decision: 'accepted' | 'rejected') => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/alternative-proposals/${proposalId}/decision`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ decision, notes: decisionNote.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not submit decision.');
        return;
      }
      setDecisionNote('');
      setFeedback(
        decision === 'accepted'
          ? 'Alternative accepted. The vendor can now complete QC and dispatch.'
          : 'Alternative rejected and escalated to UrPlug Operations for refund review.'
      );
      await load();
      onUpdated?.();
    } catch {
      setError('Network error recording decision.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSourcingFailed = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/sourcing-failed`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ reason: failReason, queueRefundRequest: true }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not report failed sourcing.');
        return;
      }
      setExceptionTab('none');
      setFailReason('');
      setFeedback(json?.message || 'Failed sourcing escalated to UrPlug Operations.');
      await load();
      onUpdated?.();
    } catch {
      setError('Network error reporting failed sourcing.');
    } finally {
      setSubmitting(false);
    }
  };

  const applicableStages = getPreorderStagesForMode(sourcingMode);
  const activeStageIdx = applicableStages.indexOf(currentStage as PreorderStage);
  const etaChanged = origEtaEnd && etaEnd && origEtaEnd.slice(0, 10) !== etaEnd.slice(0, 10);

  return (
    <div
      data-testid="preorder-timeline-panel"
      className="rounded-2xl border border-[#D0BCFC] bg-[#F5F0FF]/50 p-4 sm:p-5 space-y-4 text-xs"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SculptedIconBadge kind="globe" size="md" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#24212B]">Pre-order Sourcing Timeline</h3>
              <span className="px-2 py-0.5 rounded bg-white border border-[#D0BCFC] text-[10px] font-semibold text-[#30102F]">
                {formatSourcingModeLabel(sourcingMode)}
              </span>
            </div>
            <p className="text-[11px] text-[#574D66]">
              Stage:{' '}
              <strong className="capitalize">{(currentStage || 'preorder_placed').replace(/_/g, ' ')}</strong>
              {' · '}Extensions used: <strong>{delayCount} / {maxDelayExtensions}</strong>
            </p>
          </div>
        </div>
        {(etaStart || etaEnd) && (
          <div className="flex flex-col items-end gap-0.5 bg-white border border-[#D0BCFC] rounded-xl px-2.5 py-1.5 text-[11px] text-[#30102F]">
            <div className="inline-flex items-center gap-1.5 font-semibold">
              <SculptedIconBadge kind="clock" size="xs" tone="soft" />
              <span>
                {etaChanged ? 'Revised ETA: ' : 'Est. Delivery: '}
                {etaStart ? new Date(etaStart).toLocaleDateString('en-NG') : '—'} –{' '}
                {etaEnd ? new Date(etaEnd).toLocaleDateString('en-NG') : '—'}
              </span>
            </div>
            {etaChanged && origEtaEnd && (
              <span className="text-[10px] text-[#716B7B] line-through">
                Original ETA: {origEtaStart ? new Date(origEtaStart).toLocaleDateString('en-NG') : '—'} –{' '}
                {new Date(origEtaEnd).toLocaleDateString('en-NG')}
              </span>
            )}
          </div>
        )}
      </div>

      <div
        data-testid="preorder-one-payment-paid-banner"
        className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-2 text-[11px] text-[#14532D] flex flex-wrap items-center justify-between gap-2"
      >
        <span className="font-semibold">
          Nigerian delivery fee paid once at checkout — no second delivery payment on arrival in Nigeria.
        </span>
      </div>

      {/* Sibling shipments in same mixed checkout */}
      {siblings.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white border border-[#EAE6F0] px-3 py-2 text-[11px]">
          <SculptedIconBadge kind="package" size="xs" tone="soft" />
          <span className="font-semibold text-[#24212B]">Same Checkout Shipments:</span>
          {siblings.map((s) => (
            <span
              key={s.id}
              className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                s.isCurrent
                  ? 'bg-[#30102F] text-white'
                  : 'bg-[#FAF8F4] border border-[#EAE6F0] text-[#4A4356]'
              }`}
            >
              {s.orderNumber} · {s.fulfillmentType === 'preorder' ? 'Pre-order' : 'Ready'}
            </span>
          ))}
        </div>
      )}

      {/* Honest stage stepper (local vs international — NO fake GPS or progress %) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        {applicableStages.map((st, idx) => {
          const def = PREORDER_STAGE_DEFINITIONS.find((d) => d.stage === st);
          const done = activeStageIdx >= 0 && idx <= activeStageIdx;
          const isCurr = idx === activeStageIdx;
          return (
            <div
              key={st}
              className={`rounded-lg border px-2 py-1.5 text-[10px] leading-tight ${
                isCurr
                  ? 'border-[#A981FF] bg-white font-semibold text-[#30102F]'
                  : done
                  ? 'border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F]'
                  : 'border-[#EAE6F0] bg-white/70 text-[#716B7B]'
              }`}
            >
              <div className="font-bold">{idx + 1}. {def?.label || st.replace(/_/g, ' ')}</div>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-[#D9534F]/40 bg-white p-3 text-[#D9534F]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="flex items-start gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-[#238653]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Active Alternative Proposals (NO silent substitution) */}
      {proposals.length > 0 && (
        <div className="space-y-2">
          {proposals.map((p) => (
            <div
              key={p.id}
              data-testid={`alternative-proposal-${p.id}`}
              className="rounded-xl border-2 border-[#FDE68A] bg-[#FEF3C7]/40 p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-[#92400E]">
                  <GitBranch className="w-4 h-4" />
                  Specification Mismatch — Proposed Alternative
                </div>
                <span className="px-2 py-0.5 rounded bg-white border border-[#FDE68A] text-[10px] font-semibold uppercase text-[#92400E]">
                  {p.status.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-[11px] text-[#4A4356]">
                <strong>Reason:</strong> {p.mismatchReason}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-white rounded-lg p-2.5 border border-[#FDE68A]/70">
                <div>
                  <div className="text-[#716B7B] text-[10px]">Originally Ordered</div>
                  <div className="font-semibold text-[#24212B]">{p.originalSpecSummary}</div>
                </div>
                <div>
                  <div className="text-[#716B7B] text-[10px]">Proposed Alternative</div>
                  <div className="font-semibold text-[#24212B]">{p.proposedTitle}</div>
                  <div className="text-[#4A4356]">{p.proposedSpecSummary} ({p.proposedCondition})</div>
                  {p.priceDifferenceNaira !== 0 && (
                    <div className="font-semibold text-[#5E3AB8]">
                      Price delta: {p.priceDifferenceNaira > 0 ? '+' : ''}₦{p.priceDifferenceNaira.toLocaleString('en-NG')}
                    </div>
                  )}
                </div>
              </div>
              {viewerRole === 'buyer' && p.status === 'pending_customer' && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Optional note for vendor / UrPlug operations..."
                    className="w-full rounded-lg border border-[#EAE6F0] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      data-testid="accept-alternative-btn"
                      onClick={() => void handleCustomerDecision(p.id, 'accepted')}
                      className="px-3.5 py-1.5 rounded-lg bg-[#238653] text-white font-semibold text-xs hover:opacity-90 disabled:opacity-50"
                    >
                      Accept Proposed Alternative
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      data-testid="reject-alternative-btn"
                      onClick={() => void handleCustomerDecision(p.id, 'rejected')}
                      className="px-3.5 py-1.5 rounded-lg bg-[#D9534F] text-white font-semibold text-xs hover:opacity-90 disabled:opacity-50"
                    >
                      Reject &amp; Escalate for Refund
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Linked Refund Status */}
      {refunds.length > 0 && (
        <div className="rounded-xl border border-[#D0BCFC] bg-white p-3 space-y-1">
          <div className="font-bold text-[#24212B]">Refund Status (Maker-Checker Protected)</div>
          {refunds.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[#4A4356]">{r.reason}</span>
              <span className="px-2 py-0.5 rounded bg-[#F5F0FF] text-[#30102F] font-semibold uppercase">
                {r.status} · ₦{Number(r.amountNaira).toLocaleString('en-NG')}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Delay History Table (Original ETA always preserved) */}
      {delays.length > 0 && (
        <div className="rounded-xl border border-[#EAE6F0] bg-white p-3 space-y-2">
          <div className="font-bold text-[#24212B]">Delay History (Original Estimate Preserved)</div>
          <div className="space-y-1.5">
            {delays.map((d) => (
              <div key={d.id} className="text-[11px] flex flex-wrap justify-between gap-2 border-b border-[#EAE6F0] pb-1.5 last:border-b-0 last:pb-0">
                <div>
                  <span className="font-semibold text-[#92400E]">Extension #{d.extensionNumber}:</span>{' '}
                  <span className="text-[#4A4356]">{d.reason}</span>
                  {d.escalatedToAdmin && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#FFF5F5] text-[#C53030] text-[10px] font-semibold">
                      Escalated
                    </span>
                  )}
                </div>
                <span className="text-[#716B7B] tabular-nums">
                  {d.originalEstimatedDeliveryEnd ? `Orig: ${new Date(d.originalEstimatedDeliveryEnd).toLocaleDateString('en-NG')}` : ''}
                  {d.revisedEstimatedDeliveryEnd ? ` → Rev: ${new Date(d.revisedEstimatedDeliveryEnd).toLocaleDateString('en-NG')}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Evidence Attachments */}
      {evidenceRecords.length > 0 && (
        <div className="rounded-xl border border-[#EAE6F0] bg-white p-3 space-y-2">
          <div className="font-bold text-[#24212B] flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#7E4EF2]" />
            Attached Evidence
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {evidenceRecords.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-[#EAE6F0] p-2.5 flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  <div className="font-semibold text-[#24212B] capitalize truncate">
                    {ev.evidenceKind.replace(/_/g, ' ')}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                        ev.verificationStatus === 'platform_verified'
                          ? 'bg-[#ECFDF5] text-[#238653]'
                          : ev.verificationStatus === 'rejected'
                          ? 'bg-[#FFF5F5] text-[#C53030]'
                          : 'bg-[#F5F0FF] text-[#30102F]'
                      }`}
                    >
                      {ev.verificationStatus === 'platform_verified' && (
                        <ShieldCheck className="w-2.5 h-2.5 inline mr-0.5" />
                      )}
                      {ev.badgeLabel}
                    </span>
                  </div>
                </div>
                <a
                  href={ev.downloadPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#5E3AB8] font-semibold hover:underline shrink-0"
                >
                  View
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Milestones Log */}
      {loading ? (
        <div className="text-[#716B7B] py-2">Loading sourcing updates...</div>
      ) : milestones.length === 0 ? (
        <div className="text-[#574D66] bg-white rounded-xl border border-[#EAE6F0] p-3">
          No pre-order milestones recorded yet.
        </div>
      ) : (
        <div className="space-y-2">
          {milestones.map((m) => (
            <div key={m.id} className="bg-white rounded-xl border border-[#EAE6F0] p-3 flex items-start gap-2.5">
              <SculptedIconBadge kind="checkCircle" size="sm" tone="brand" className="mt-0.5" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#24212B] capitalize">
                    {m.stage.replace(/_/g, ' ')}
                    {m.status === 'delayed' ? ' (Delayed)' : m.status === 'failed' ? ' (Failed)' : ''}
                  </span>
                  <span className="text-[11px] text-[#716B7B]">
                    {new Date(m.createdAt).toLocaleString('en-NG')}
                  </span>
                </div>
                {m.customerMessage && <p className="text-[#4A4356]">{m.customerMessage}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Vendor / Admin Action Workspace */}
      {(viewerRole === 'vendor' || viewerRole === 'admin') && (
        <div className="bg-white rounded-xl border border-[#EAE6F0] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-[#24212B] flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-[#7E4EF2]" />
              Pre-order Fulfilment Actions
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setExceptionTab('none')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold ${
                  exceptionTab === 'none' ? 'bg-[#30102F] text-white' : 'bg-[#FAF8F4] text-[#4A4356]'
                }`}
              >
                Milestone Update
              </button>
              <button
                type="button"
                onClick={() => setExceptionTab('mismatch')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold ${
                  exceptionTab === 'mismatch' ? 'bg-[#92400E] text-white' : 'bg-[#FEF3C7] text-[#92400E]'
                }`}
              >
                Mismatch / Alternative
              </button>
              <button
                type="button"
                onClick={() => setExceptionTab('failed')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 ${
                  exceptionTab === 'failed' ? 'bg-[#C53030] text-white' : 'bg-[#FFF5F5] text-[#C53030]'
                }`}
              >
                <XCircle className="w-3 h-3" />
                Failed Sourcing
              </button>
            </div>
          </div>

          {exceptionTab === 'none' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={nextStage}
                  onChange={(e) => setNextStage(e.target.value as PreorderStage)}
                  aria-label="Next preorder stage"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs bg-white text-[#24212B]"
                >
                  {applicableStages.map((st) => {
                    const def = PREORDER_STAGE_DEFINITIONS.find((d) => d.stage === st);
                    return (
                      <option key={st} value={st}>
                        {def?.label || st.replace(/_/g, ' ')}
                        {def?.requiresEvidence ? ' (Evidence req.)' : ''}
                      </option>
                    );
                  })}
                </select>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'completed' | 'delayed')}
                  aria-label="Milestone status"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs bg-white text-[#24212B]"
                >
                  <option value="completed">Completed</option>
                  <option value="delayed">Delayed / Extend ETA</option>
                </select>
                <label className="rounded-xl border border-dashed border-[#D0BCFC] bg-[#FAF8F4] px-2.5 py-2 text-[11px] text-[#30102F] flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#7E4EF2] shrink-0" />
                  <span className="truncate">
                    {uploadingFile
                      ? 'Uploading...'
                      : uploadedEvidenceFileId
                      ? `Evidence ready (${uploadedEvidenceFileId.slice(0, 12)}…)`
                      : 'Upload private evidence (JPG/PNG/PDF)'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) =>
                      void handleFileUpload(e.target.files?.[0] || null, 'supplier_order_receipt')
                    }
                  />
                </label>
                <input
                  type="date"
                  value={revisedEtaEnd}
                  onChange={(e) => setRevisedEtaEnd(e.target.value)}
                  aria-label="Revised ETA end date"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs text-[#24212B]"
                />
              </div>
              <input
                type="text"
                value={customerMessage}
                onChange={(e) => setCustomerMessage(e.target.value)}
                placeholder="Customer-visible milestone update message..."
                className="w-full rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs text-[#24212B]"
              />
              <button
                type="button"
                disabled={submitting || uploadingFile}
                onClick={() => void handleRecordMilestone()}
                className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold text-xs disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save Milestone Update'}
              </button>
            </div>
          )}

          {exceptionTab === 'mismatch' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-[#92400E]">
                Silent substitution is blocked. Upload photo evidence of the arrived unit and propose an alternative for explicit customer approval.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={origSpec}
                  onChange={(e) => setOrigSpec(e.target.value)}
                  placeholder="Original spec (e.g. iPhone 14 Pro 256GB Black)"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  value={propTitle}
                  onChange={(e) => setPropTitle(e.target.value)}
                  placeholder="Proposed alternative title"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  value={propSpec}
                  onChange={(e) => setPropSpec(e.target.value)}
                  placeholder="Proposed specs (color, storage, region)"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs"
                />
                <input
                  type="number"
                  value={propDelta}
                  onChange={(e) => setPropDelta(e.target.value)}
                  placeholder="Price delta in ₦ (e.g. -15000 or 0)"
                  className="rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs"
                />
              </div>
              <input
                type="text"
                value={mismatchReason}
                onChange={(e) => setMismatchReason(e.target.value)}
                placeholder="Reason for mismatch..."
                className="w-full rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs"
              />
              <label className="rounded-xl border border-dashed border-[#D0BCFC] bg-[#FAF8F4] px-2.5 py-2 text-[11px] text-[#30102F] flex items-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#7E4EF2]" />
                <span>
                  {uploadedEvidenceFileId
                    ? `Evidence ready (${uploadedEvidenceFileId.slice(0, 12)}…)`
                    : 'Upload actual unit mismatch photo (required)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileUpload(e.target.files?.[0] || null, 'mismatch_photo')
                  }
                />
              </label>
              <button
                type="button"
                disabled={submitting || uploadingFile}
                onClick={() => void handleProposeAlternative()}
                className="px-4 py-2 rounded-xl bg-[#92400E] text-white font-semibold text-xs disabled:opacity-50"
              >
                Send Alternative Proposal to Customer
              </button>
            </div>
          )}

          {exceptionTab === 'failed' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-[#C53030]">
                Declaring failed sourcing immediately pauses vendor payout, escalates to UrPlug Operations, and queues a pending refund request requiring Maker-Checker Finance approval.
              </p>
              <input
                type="text"
                value={failReason}
                onChange={(e) => setFailReason(e.target.value)}
                placeholder="Clear reason sourcing could not be fulfilled..."
                className="w-full rounded-xl border border-[#EAE6F0] px-2.5 py-2 text-xs"
              />
              <button
                type="button"
                disabled={submitting || failReason.trim().length < 6}
                onClick={() => void handleSourcingFailed()}
                className="px-4 py-2 rounded-xl bg-[#C53030] text-white font-semibold text-xs disabled:opacity-50"
              >
                Escalate Failed Sourcing &amp; Queue Refund Review
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
