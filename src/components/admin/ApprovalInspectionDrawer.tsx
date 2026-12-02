import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEPARTMENT_LABELS,
  MakerCheckerApprovalItem,
} from '../../server/governance';
import { formatNaira } from '../../utils/marketplace';

interface ApprovalInspectionDrawerProps {
  approval: MakerCheckerApprovalItem | null;
  currentUserUid: string;
  canApprove: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onDecide: (approvalId: string, decision: 'approved' | 'rejected', note: string) => void;
}

export const ApprovalInspectionDrawer: React.FC<ApprovalInspectionDrawerProps> = ({
  approval,
  currentUserUid,
  canApprove,
  isSubmitting,
  onClose,
  onDecide,
}) => {
  const [decisionNote, setDecisionNote] = useState('');

  if (!approval) return null;

  const isSelfMaker = approval.makerUid === currentUserUid;
  const isPending = approval.status === 'pending';
  const canSubmitDecision = isPending && canApprove && !isSelfMaker && !isSubmitting;

  const deptInfo = DEPARTMENT_LABELS[approval.department];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Maker-Checker approval inspection drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
    >
      <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-[#EAE6F0] shadow-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-[#EAE6F0] flex items-center justify-between gap-4 sticky top-0 bg-white z-10">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#716B7B]">
              {deptInfo?.label || approval.department} · {approval.id}
            </div>
            <h3 className="text-base font-semibold text-[#211B2B] truncate">
              {approval.actionType.replace(/_/g, ' ')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspection drawer"
            className="p-2 rounded-lg text-[#716B7B] hover:text-[#211B2B] hover:bg-[#FAF9FC] min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Summary Metadata Strip (Zero-pill inline typography) */}
          <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs">
            <div>
              <div className="text-[#716B7B]">Submitted By (Maker)</div>
              <div className="font-semibold text-[#211B2B] mt-0.5">{approval.makerName}</div>
              <div className="text-[11px] text-[#716B7B] font-mono">{approval.makerRole}</div>
            </div>
            <div>
              <div className="text-[#716B7B]">Financial Exposure</div>
              <div className="font-semibold text-[#211B2B] mt-0.5 tabular-nums font-mono">
                {approval.amountNaira > 0 ? formatNaira(approval.amountNaira) : 'Policy / Access Change'}
              </div>
              <div className="text-[11px] text-[#716B7B] mt-0.5">
                {new Date(approval.createdAt).toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[#716B7B]">Target Entity</div>
              <div className="font-mono text-[#211B2B] mt-0.5 truncate">
                {approval.targetType}: {approval.targetId}
              </div>
            </div>
            <div>
              <div className="text-[#716B7B]">Queue Status</div>
              <div className="font-semibold text-[#211B2B] mt-0.5 capitalize flex items-center gap-1.5">
                {approval.status === 'pending' && <Clock className="w-3.5 h-3.5 text-[#D97706]" />}
                {approval.status === 'approved' && <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />}
                {approval.status === 'rejected' && <XCircle className="w-3.5 h-3.5 text-[#DC2626]" />}
                <span>{approval.status}</span>
              </div>
            </div>
          </div>

          {/* Maker Reason */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#211B2B]">Maker Justification</div>
            <div className="p-3.5 rounded-xl bg-white border border-[#EAE6F0] text-xs text-[#211B2B] leading-relaxed">
              {approval.reason}
            </div>
          </div>

          {/* Before vs After State Comparison */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#211B2B]">Before / After State Inspection</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] font-semibold text-[#716B7B] mb-2">Before State</div>
                <pre className="text-[11px] font-mono text-[#211B2B] whitespace-pre-wrap break-words leading-relaxed">
                  {approval.beforeState
                    ? JSON.stringify(approval.beforeState, null, 2)
                    : 'No prior snapshot'}
                </pre>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC]">
                <div className="text-[11px] font-semibold text-[#7E4EF2] mb-2">Proposed After State</div>
                <pre className="text-[11px] font-mono text-[#211B2B] whitespace-pre-wrap break-words leading-relaxed">
                  {approval.afterState
                    ? JSON.stringify(approval.afterState, null, 2)
                    : 'No target snapshot'}
                </pre>
              </div>
            </div>
          </div>

          {approval.supportingData && Object.keys(approval.supportingData).length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#211B2B]">Supporting Context</div>
              <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[11px] font-mono text-[#4A4356]">
                {JSON.stringify(approval.supportingData, null, 2)}
              </div>
            </div>
          )}

          {/* Self-Approval Guardrail Banner */}
          {isPending && isSelfMaker && (
            <div className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Self-Approval Strictly Blocked</div>
                <div className="mt-0.5 leading-relaxed">
                  You submitted this action as the Maker. UrPlug dual-control governance requires a different authorized Checker or Super Admin to approve or reject it.
                </div>
              </div>
            </div>
          )}

          {isPending && !isSelfMaker && !canApprove && (
            <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Your current role has View/Manage permissions only. An authorized Checker in{' '}
                {deptInfo?.label || approval.department} or a Super Admin must decide this request.
              </div>
            </div>
          )}

          {!isPending && (
            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs space-y-1">
              <div className="font-semibold text-[#211B2B] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                Reviewed by {approval.checkerName || approval.checkerUid || 'Checker'}
              </div>
              {approval.decisionNote && (
                <div className="text-[#4A4356]">Note: {approval.decisionNote}</div>
              )}
              {approval.decidedAt && (
                <div className="text-[11px] text-[#716B7B] font-mono">
                  {new Date(approval.decidedAt).toLocaleString()}
                </div>
              )}
            </div>
          )}

          {isPending && (
            <div className="space-y-2 pt-2 border-t border-[#EAE6F0]">
              <label htmlFor="checker-decision-note" className="block text-xs font-semibold text-[#211B2B]">
                Checker Verification Note
              </label>
              <textarea
                id="checker-decision-note"
                rows={3}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                disabled={!canSubmitDecision}
                placeholder="Document what you verified before approving or why this request is rejected..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF] disabled:bg-[#FAF9FC]"
              />
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#EAE6F0] bg-[#FAF9FC] flex items-center justify-end gap-3 sticky bottom-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#EAE6F0] bg-white text-xs font-medium text-[#211B2B] hover:bg-[#FAF9FC] min-h-[40px] whitespace-nowrap shrink-0"
          >
            Close
          </button>
          {isPending && (
            <>
              <button
                type="button"
                disabled={!canSubmitDecision}
                onClick={() => onDecide(approval.id, 'rejected', decisionNote)}
                className="px-4 py-2 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-xs font-semibold text-[#C53030] hover:bg-[#FEE2E2] disabled:opacity-45 disabled:cursor-not-allowed min-h-[40px] whitespace-nowrap shrink-0"
              >
                Reject Request
              </button>
              <button
                type="button"
                disabled={!canSubmitDecision}
                onClick={() => onDecide(approval.id, 'approved', decisionNote)}
                className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed min-h-[40px] whitespace-nowrap shrink-0"
              >
                {isSubmitting ? 'Executing...' : 'Approve & Execute'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
