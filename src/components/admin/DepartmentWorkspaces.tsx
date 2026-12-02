import React, { useState } from 'react';
import {
  AlertOctagon,
  BookOpen,
  CheckCircle2,
  Eye,
  ExternalLink,
  Flag,
  KeyRound,
  Lock,
  MessageSquare,
  Percent,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Store,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  CategoryConfig,
  DeliveryConfig,
  DisputeStatus,
  MarketplaceState,
  PolicyDocument,
  WarrantyClaimStatus,
} from '../../types/marketplace';
import {
  BUYER_FEE_RATE,
  DEFAULT_FIXED_DELIVERY_FEE,
  formatNaira,
  SELLER_FEE_RATE,
  validatePlatformFeeConfig,
} from '../../utils/marketplace';
import {
  DepartmentScope,
  formatHonestPaymentHoldLabel,
  hasStaffPermission,
  isReadOnlyAuditor,
  StaffProfileDto,
} from '../../server/governance';
import {
  adminOverrideDeliveryApi,
  adminPublishPolicyApi,
  adminTakeModerationActionApi,
  adminUpdateDeliveryConfigApi,
  adminUpdateFeesApi,
  adminUpdatePlatformConfigApi,
  adminUpdateWarrantyPolicyApi,
  adminVerifyVendorApi,
  CommandCentrePayload,
  issueFinanceRefundApi,
  moderateListingApi,
  releaseSettlementHoldApi,
  resolveAdminDisputeApi,
  respondWarrantyClaimApi,
  revealSensitiveVendorDataApi,
  revealVendorSocialLinksApi,
  runAdminSweeperApi,
  submitVendorBankChangeApi,
  updateAdminDisputeApi,
} from '../../utils/apiClient';
import { UnifiedTransactionChat } from '../chat/UnifiedTransactionChat';

interface DepartmentWorkspacesProps {
  activeDepartment: DepartmentScope;
  state: MarketplaceState;
  staffProfile?: StaffProfileDto | null;
  commandCentre?: CommandCentrePayload | null;
  adminName: string;
  onRefreshAll: () => Promise<void>;
  onSendMessage: (
    conversationId: string,
    text: string,
    senderRole: 'buyer' | 'vendor' | 'admin'
  ) => void;
  onAdminUpdateDispute: (payload: {
    disputeId: string;
    adminName: string;
    newStatus?: DisputeStatus;
    publicMessage?: string;
    internalNote?: string;
  }) => void;
  onAdminResolveDispute: (payload: {
    disputeId: string;
    adminName: string;
    decision: 'refund_buyer' | 'release_vendor';
    outcomeSummary: string;
  }) => void;
  onConfigureAdmin: (payload: {
    brandNewEnabled?: boolean;
    inspectionHours?: number;
    categories?: CategoryConfig[];
    adminName?: string;
  }) => void;
  onAdminUpdateFees?: (payload: {
    customerFeeRate: number;
    vendorFeeRate: number;
    vendorSpecificRates?: Record<string, number>;
    promotionalLabel?: string;
    effectiveDate?: string;
    expiryDate?: string;
    eligibilityRules?: string;
    reason: string;
    adminName: string;
  }) => { errors: string[] };
  onAdminUpdateDeliveryConfig?: (
    payload: Partial<DeliveryConfig> & { adminName: string }
  ) => { error?: string };
  onAdminSavePolicy?: (payload: {
    policyId?: string;
    title: string;
    summary: string;
    version: string;
    status: PolicyDocument['status'];
    effectiveDate: string;
    changeSummary: string;
    requiresVendorReacceptance?: boolean;
    sections: PolicyDocument['sections'];
    adminName: string;
  }) => void;
  onAdminOverrideDelivery?: (orderId: string, reason: string) => { error?: string };
  onAdminVerifyVendor?: (payload: {
    vendorId: string;
    decision: 'Approved' | 'Rejected' | 'Needs Info';
    identityStatus?: 'Approved' | 'Under Review' | 'Rejected' | 'Needs Info';
    socialStatus?: 'Approved' | 'Under Review' | 'Rejected' | 'Needs Info';
    notes?: string;
    adminName: string;
  }) => { error?: string };
  onAdminModerateFlag?: (payload: {
    flagId: string;
    action: 'warn' | 'restrict_messaging' | 'suspend_vendor' | 'dismiss';
    adminName: string;
    note?: string;
  }) => { error?: string };
  onAdminUpdateWarrantyConfig?: (payload: {
    defaultDurationMonths: number;
    claimResponseSlaHours: number;
    coveredSummary: string[];
    excludedSummary: string[];
    adminName: string;
  }) => void;
  onAdminUpdateWarrantyClaim?: (payload: {
    claimId: string;
    status: WarrantyClaimStatus;
    resolutionSummary?: string;
    adminNotes?: string;
    adminName: string;
  }) => void;
  onOpenPolicyCentre?: (slug?: string) => void;
  onViewOrder: (orderId: string) => void;
}

export const DepartmentWorkspaces: React.FC<DepartmentWorkspacesProps> = ({
  activeDepartment,
  state,
  staffProfile,
  commandCentre,
  adminName,
  onRefreshAll,
  onSendMessage,
  onAdminUpdateDispute,
  onAdminResolveDispute,
  onConfigureAdmin,
  onAdminUpdateFees,
  onAdminUpdateDeliveryConfig,
  onAdminSavePolicy,
  onAdminOverrideDelivery,
  onAdminVerifyVendor,
  onAdminModerateFlag,
  onAdminUpdateWarrantyConfig,
  onAdminUpdateWarrantyClaim,
  onOpenPolicyCentre,
  onViewOrder,
}) => {
  const readOnlyAuditor = isReadOnlyAuditor(staffProfile);
  const canManage = (dept: DepartmentScope) =>
    Boolean(staffProfile) && !readOnlyAuditor && hasStaffPermission(staffProfile, dept, 'manage');
  const canApprove = (dept: DepartmentScope) =>
    Boolean(staffProfile) && !readOnlyAuditor && hasStaffPermission(staffProfile, dept, 'approve');
  const canViewSensitive = (dept: DepartmentScope) =>
    Boolean(staffProfile) && !readOnlyAuditor && hasStaffPermission(staffProfile, dept, 'viewSensitive');

  const [bannerMsg, setBannerMsg] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Vendor & Marketplace state
  const [vendorReviewNote, setVendorReviewNote] = useState<Record<string, string>>({});
  const [revealVendorId, setRevealVendorId] = useState<string | null>(null);
  const [revealReason, setRevealReason] = useState('');
  const [revealedData, setRevealedData] = useState<
    Record<string, { kycDocuments: Record<string, unknown>; payoutBankAccount: Record<string, unknown>; loggedAt: string }>
  >({});
  const [socialRevealVendorId, setSocialRevealVendorId] = useState<string | null>(null);
  const [socialRevealReason, setSocialRevealReason] = useState('');
  const [revealedSocialLinks, setRevealedSocialLinks] = useState<
    Record<
      string,
      Array<{ id: string; platform: string; handleOrUrl: string; normalizedUrl: string; verified?: boolean }>
    >
  >({});

  // Orders & Operations state
  const [overrideOrderId, setOverrideOrderId] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  // Finance & Payments state
  const [settlementReason, setSettlementReason] = useState<Record<string, string>>({});
  const [refundOrderId, setRefundOrderId] = useState(state.orders[0]?.id || '');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [bankVendorId, setBankVendorId] = useState(state.vendors[0]?.id || '');
  const [bankName, setBankName] = useState('GTBank Nigeria');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [bankReason, setBankReason] = useState('');

  const [customerFeePct, setCustomerFeePct] = useState<string>(() =>
    ((state.feeConfig?.customerFeeRate ?? BUYER_FEE_RATE) * 100).toFixed(2).replace(/\.?0+$/, '')
  );
  const [vendorFeePct, setVendorFeePct] = useState<string>(() =>
    ((state.feeConfig?.vendorFeeRate ?? SELLER_FEE_RATE) * 100).toFixed(2).replace(/\.?0+$/, '')
  );
  const [promoLabel, setPromoLabel] = useState(state.feeConfig?.promotionalLabel || '');
  const [feeEffectiveDate, setFeeEffectiveDate] = useState(
    state.feeConfig?.effectiveDate || new Date().toISOString().slice(0, 10)
  );
  const [feeExpiryDate, setFeeExpiryDate] = useState(state.feeConfig?.expiryDate || '');
  const [feeReason, setFeeReason] = useState('Standard platform service fee governance update');

  // Support & Disputes state
  const [supportSubTab, setSupportSubTab] = useState<'disputes' | 'moderation' | 'warranties' | 'reports'>('disputes');
  const [selectedDisputeConvId, setSelectedDisputeConvId] = useState<string | undefined>(
    state.disputes[0]?.conversationId
  );
  const [moderationNote, setModerationNote] = useState<Record<string, string>>({});
  const [claimAdminNote, setClaimAdminNote] = useState<Record<string, string>>({});

  // Technical & Platform state
  const [fixedDeliveryFeeInput, setFixedDeliveryFeeInput] = useState<number>(
    state.deliveryConfig?.fixedDeliveryFee ?? DEFAULT_FIXED_DELIVERY_FEE
  );
  const [deliveryWindowInput, setDeliveryWindowInput] = useState(
    state.deliveryConfig?.estimatedDeliveryWindow || '1–3 business days after vendor dispatch'
  );
  const [freePickupInput, setFreePickupInput] = useState(
    state.deliveryConfig?.freePickupEnabled !== false
  );
  const [hoursInput, setHoursInput] = useState<number>(state.platformConfig.inspectionHours);
  const [warrantyMonthsInput, setWarrantyMonthsInput] = useState<number>(
    state.warrantyConfig?.defaultDurationMonths ?? 3
  );
  const [warrantySlaInput, setWarrantySlaInput] = useState<number>(
    state.warrantyConfig?.claimResponseSlaHours ?? 48
  );
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [newCategoryBrands, setNewCategoryBrands] = useState('');

  const policiesList = state.policies || [];
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>(policiesList[0]?.id || '');
  const selectedPolicy = policiesList.find((p) => p.id === selectedPolicyId) || policiesList[0];
  const [policyTitleDraft, setPolicyTitleDraft] = useState(selectedPolicy?.title || '');
  const [policySummaryDraft, setPolicySummaryDraft] = useState(selectedPolicy?.summary || '');
  const [policyVersionDraft, setPolicyVersionDraft] = useState(selectedPolicy?.currentVersion || '2026.2');
  const [policyStatusDraft, setPolicyStatusDraft] = useState<PolicyDocument['status']>(
    selectedPolicy?.status || 'Published'
  );
  const [policyChangeSummary, setPolicyChangeSummary] = useState('Operational governance policy update');
  const [policyRequireReaccept, setPolicyRequireReaccept] = useState(
    Boolean(selectedPolicy?.requiresVendorReacceptance)
  );

  const selectPolicyForEdit = (pol: PolicyDocument) => {
    setSelectedPolicyId(pol.id);
    setPolicyTitleDraft(pol.title);
    setPolicySummaryDraft(pol.summary);
    setPolicyVersionDraft(pol.currentVersion);
    setPolicyStatusDraft(pol.status);
    setPolicyRequireReaccept(pol.requiresVendorReacceptance);
  };

  // ==================== HANDLERS ====================

  const handleVendorDecision = async (
    vendorId: string,
    decision: 'Approved' | 'Rejected' | 'Needs Info',
    suspendVendor = false
  ) => {
    setBusyId(vendorId);
    setBannerMsg(null);
    const notes = vendorReviewNote[vendorId] || `Vendor ${decision} by ${adminName}`;
    try {
      const apiRes = await adminVerifyVendorApi(vendorId, {
        decision,
        identityStatus: decision === 'Approved' ? 'Approved' : decision === 'Rejected' ? 'Rejected' : 'Under Review',
        socialStatus: decision === 'Needs Info' ? 'Needs Info' : decision,
        notes,
        adminName,
        suspendVendor,
      });
      if (!apiRes.backendUnavailable) {
        if (!apiRes.ok) {
          setBannerMsg({ tone: 'error', text: apiRes.error || 'Vendor action rejected by server.' });
          return;
        }
        if (apiRes.data?.queuedForApproval) {
          setBannerMsg({
            tone: 'warn',
            text: `Queued for Maker-Checker review (${apiRes.data.approval?.id}). A second Checker must approve suspension.`,
          });
        } else {
          setBannerMsg({ tone: 'info', text: `Vendor verification saved (${decision}).` });
        }
        await onRefreshAll();
        return;
      }
      const res = onAdminVerifyVendor?.({ vendorId, decision, notes, adminName });
      setBannerMsg(
        res?.error
          ? { tone: 'error', text: res.error }
          : { tone: 'info', text: `Vendor status updated (${decision}).` }
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRevealSensitive = async (vendorId: string) => {
    setBusyId(`reveal-${vendorId}`);
    setBannerMsg(null);
    try {
      const res = await revealSensitiveVendorDataApi(vendorId, revealReason);
      if (!res.ok || !res.data) {
        setBannerMsg({ tone: 'error', text: res.error || 'Unable to reveal sensitive KYC/bank data.' });
        return;
      }
      setRevealedData((prev) => ({
        ...prev,
        [vendorId]: {
          kycDocuments: res.data!.kycDocuments,
          payoutBankAccount: res.data!.payoutBankAccount,
          loggedAt: res.data!.loggedAt,
        },
      }));
      setRevealVendorId(null);
      setRevealReason('');
      setBannerMsg({
        tone: 'info',
        text: `Sensitive KYC & bank details unlocked for ${res.data.vendorNumber}. Access logged immutably.`,
      });
      await onRefreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleRevealSocialLinks = async (vendorId: string) => {
    setBusyId(`social-${vendorId}`);
    setBannerMsg(null);
    try {
      const res = await revealVendorSocialLinksApi(vendorId, socialRevealReason);
      if (!res.ok || !res.data) {
        setBannerMsg({ tone: 'error', text: res.error || 'Unable to reveal private vendor social links.' });
        return;
      }
      const normalizedList = res.data.normalizedSocialVerifications || [];
      const list =
        normalizedList.length > 0
          ? normalizedList
          : (res.data.socialLinks || []).map((s, idx) => ({
              id: s.id || `soc-${idx}`,
              platform: s.platform || 'Link',
              handleOrUrl: s.handleOrUrl || s.normalizedUrl || '',
              normalizedUrl: s.normalizedUrl || '#',
              verified: Boolean(s.verified),
            }));
      setRevealedSocialLinks((prev) => ({
        ...prev,
        [vendorId]: list,
      }));
      setSocialRevealVendorId(null);
      setSocialRevealReason('');
      setBannerMsg({
        tone: 'info',
        text: `Private vendor social links unlocked for ${res.data.vendorNumber}. Access logged immutably.`,
      });
      await onRefreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateListing = async (
    listingId: string,
    patch: { originEvidenceReviewed?: boolean; status?: 'Active' | 'Paused' }
  ) => {
    setBusyId(listingId);
    setBannerMsg(null);
    try {
      const res = await moderateListingApi(listingId, {
        ...patch,
        reason: 'Catalogue verification check updated from Vendor & Marketplace workspace',
      });
      if (!res.ok) {
        setBannerMsg({ tone: 'error', text: res.error || 'Unable to update listing verification flags.' });
        return;
      }
      setBannerMsg({ tone: 'info', text: 'Listing verification status updated in PostgreSQL.' });
      await onRefreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleOverrideDelivery = async (orderId: string) => {
    setBusyId(orderId);
    setBannerMsg(null);
    try {
      const apiRes = await adminOverrideDeliveryApi(orderId, { reason: overrideReason });
      if (!apiRes.backendUnavailable) {
        if (!apiRes.ok) {
          setBannerMsg({ tone: 'error', text: apiRes.error || 'Delivery override failed.' });
          return;
        }
        setBannerMsg({ tone: 'info', text: 'Audited delivery override executed; inspection timer started.' });
        setOverrideOrderId(null);
        setOverrideReason('');
        await onRefreshAll();
        return;
      }
      const res = onAdminOverrideDelivery?.(orderId, overrideReason);
      if (res?.error) setBannerMsg({ tone: 'error', text: res.error });
      else {
        setBannerMsg({ tone: 'info', text: 'Delivery override applied locally.' });
        setOverrideOrderId(null);
        setOverrideReason('');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseSettlement = async (holdId: string) => {
    const reason = (settlementReason[holdId] || '24-hour customer inspection elapsed with no open dispute').trim();
    setBusyId(holdId);
    setBannerMsg(null);
    try {
      const res = await releaseSettlementHoldApi(holdId, reason);
      if (!res.ok) {
        setBannerMsg({ tone: 'error', text: res.error || 'Settlement request rejected.' });
        return;
      }
      if (res.data?.queuedForApproval) {
        setBannerMsg({
          tone: 'warn',
          text: `Settlement payout queued for Maker-Checker sign-off (${res.data.approval?.id}).`,
        });
      } else {
        setBannerMsg({ tone: 'info', text: 'Vendor settlement executed and logged.' });
      }
      await onRefreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleIssueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('refund-submit');
    setBannerMsg(null);
    try {
      const res = await issueFinanceRefundApi({
        orderId: refundOrderId,
        amountNaira: Number(refundAmount),
        reason: refundReason.trim(),
      });
      if (!res.ok) {
        setBannerMsg({ tone: 'error', text: res.error || 'Refund request rejected.' });
        return;
      }
      if (res.data?.queuedForApproval) {
        setBannerMsg({
          tone: 'warn',
          text: `Refund exceeds auto-approval threshold and was queued for Maker-Checker review (${res.data.approval?.id}).`,
        });
      } else {
        setBannerMsg({ tone: 'info', text: 'Refund processed and logged.' });
      }
      setRefundAmount('');
      setRefundReason('');
      await onRefreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleVendorBankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('bank-submit');
    setBannerMsg(null);
    try {
      const res = await submitVendorBankChangeApi({
        vendorId: bankVendorId,
        bankName: bankName.trim(),
        accountNumber: bankAccountNumber.trim(),
        accountName: bankAccountName.trim(),
        reason: bankReason.trim(),
      });
      if (!res.ok) {
        setBannerMsg({ tone: 'error', text: res.error || 'Bank account change failed validation.' });
        return;
      }
      setBannerMsg({
        tone: 'warn',
        text: `Vendor bank change queued for Checker verification (${res.data?.approval?.id}).`,
      });
      setBankAccountNumber('');
      setBankAccountName('');
      setBankReason('');
      await onRefreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveFees = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerMsg(null);
    const custRate = Number(customerFeePct) / 100;
    const vendRate = Number(vendorFeePct) / 100;
    const check = validatePlatformFeeConfig({ customerFeeRate: custRate, vendorFeeRate: vendRate });
    if (!check.valid) {
      setBannerMsg({ tone: 'error', text: check.errors.join(' ') });
      return;
    }

    setBusyId('save-fees');
    try {
      const apiRes = await adminUpdateFeesApi({
        customerFeeRate: custRate,
        vendorFeeRate: vendRate,
        promotionalLabel: promoLabel.trim() || undefined,
        effectiveDate: feeEffectiveDate,
        expiryDate: feeExpiryDate || undefined,
        reason: feeReason.trim() || 'Platform fee governance update',
      });
      if (!apiRes.backendUnavailable) {
        if (!apiRes.ok) {
          setBannerMsg({ tone: 'error', text: apiRes.error || 'Unable to update fee settings.' });
          return;
        }
        if (apiRes.data?.queuedForApproval) {
          setBannerMsg({
            tone: 'warn',
            text: `Fee change queued for Maker-Checker review (${apiRes.data.approval?.id}).`,
          });
        } else {
          setBannerMsg({ tone: 'info', text: 'Platform fee settings updated.' });
        }
        await onRefreshAll();
        return;
      }
      const res = onAdminUpdateFees?.({
        customerFeeRate: custRate,
        vendorFeeRate: vendRate,
        promotionalLabel: promoLabel.trim() || undefined,
        effectiveDate: feeEffectiveDate,
        expiryDate: feeExpiryDate || undefined,
        reason: feeReason.trim(),
        adminName,
      });
      if (res?.errors?.length) setBannerMsg({ tone: 'error', text: res.errors.join(' ') });
      else setBannerMsg({ tone: 'info', text: 'Platform fee settings saved locally.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleModerationAction = async (
    flagId: string,
    action: 'warn' | 'restrict_messaging' | 'suspend_vendor' | 'dismiss'
  ) => {
    setBusyId(flagId);
    setBannerMsg(null);
    const note = moderationNote[flagId] || `Action ${action} applied by ${adminName}`;
    try {
      const apiRes = await adminTakeModerationActionApi(flagId, { action, note, adminName });
      if (!apiRes.backendUnavailable) {
        if (!apiRes.ok) {
          setBannerMsg({ tone: 'error', text: apiRes.error || 'Moderation action failed.' });
          return;
        }
        if (apiRes.data?.queuedForApproval) {
          setBannerMsg({
            tone: 'warn',
            text: `Account suspension queued for Maker-Checker sign-off (${apiRes.data.approval?.id}).`,
          });
        } else {
          setBannerMsg({ tone: 'info', text: `Moderation action (${action}) recorded.` });
        }
        await onRefreshAll();
        return;
      }
      onAdminModerateFlag?.({ flagId, action, adminName, note });
      setBannerMsg({ tone: 'info', text: `Moderation action (${action}) saved locally.` });
    } finally {
      setBusyId(null);
    }
  };

  const renderFeedbackBanner = () =>
    bannerMsg && (
      <div
        role="status"
        className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
          bannerMsg.tone === 'error'
            ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
            : bannerMsg.tone === 'warn'
            ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
            : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
        }`}
      >
        <span>{bannerMsg.text}</span>
        <button
          type="button"
          onClick={() => setBannerMsg(null)}
          className="text-[11px] font-semibold underline shrink-0"
        >
          Dismiss
        </button>
      </div>
    );

  // ==================== 1. VENDOR & MARKETPLACE ====================
  if (activeDepartment === 'vendor_marketplace') {
    const canEdit = canManage('vendor_marketplace');
    const canReveal = canViewSensitive('vendor_marketplace');
    return (
      <div className="space-y-6">
        {renderFeedbackBanner()}

        {/* Vendor Verification Queue */}
        <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div className="border-b border-[#EAE6F0] pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <Store className="w-4 h-4 text-[#A981FF]" />
                Vendor Onboarding &amp; KYC Verification ({state.vendors.length})
              </h2>
              <p className="text-[#716B7B] mt-0.5">
                Bank numbers and KYC document IDs are masked by default. Sensitive reveal requires justification and writes to the immutable audit log.
              </p>
            </div>
          </div>

          {state.pendingSellerState && state.pendingSellerState.businessName && (
            <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#D0BCFC] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-[#7E4EF2] mr-2">
                    {state.pendingSellerState.vendorNumber || 'U-NEW'}
                  </span>
                  <strong className="text-[#211B2B]">{state.pendingSellerState.businessName}</strong>
                  <span className="text-[#716B7B]">
                    {' '}· {state.pendingSellerState.state || 'Nigeria'} · Pending Application
                  </span>
                </div>
                <span className="font-semibold text-[#7E4EF2]">{state.pendingSellerState.status}</span>
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleVendorDecision('vendor-pending', 'Approved')}
                    className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                  >
                    Approve Application
                  </button>
                  <button
                    type="button"
                    onClick={() => handleVendorDecision('vendor-pending', 'Needs Info')}
                    className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                  >
                    Request More Info
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            {state.vendors.map((v) => {
              const unlocked = revealedData[v.id];
              const maskedBank = v.payoutBankAccount?.accountNumber || '****0000';
              return (
                <div key={v.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#7E4EF2] mr-2">
                        {v.vendorNumber || v.id}
                      </span>
                      <strong className="text-[#211B2B]">{v.name}</strong>
                      <span className="text-[#716B7B]">
                        {' '}· {v.state || v.location} · Identity: {v.identityVerificationStatus || v.verificationStatus} · Social: {v.socialVerificationStatus || 'Approved'}
                      </span>
                    </div>
                    <span className={`font-semibold ${v.isSuspended ? 'text-[#C53030]' : 'text-[#211B2B]'}`}>
                      {v.isSuspended ? 'Suspended' : v.verificationStatus}
                    </span>
                  </div>

                  {/* Masked or Audited Revealed KYC / Payout Bank */}
                  <div className="p-3 rounded-lg bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-[#4A4356] font-mono">
                      {unlocked ? (
                        <>
                          <span className="text-[#16A34A] font-semibold">UNLOCKED:</span>{' '}
                          Bank: {String(unlocked.payoutBankAccount?.bankName || v.payoutBankAccount?.bankName || '')}{' '}
                          ({String(unlocked.payoutBankAccount?.accountNumber || '')}) · KYC:{' '}
                          {JSON.stringify(unlocked.kycDocuments)}
                        </>
                      ) : (
                        <>
                          Payout Bank: {v.payoutBankAccount?.bankName || 'Configured'} ·{' '}
                          {maskedBank} · CAC: {v.cacNumber ? `****${v.cacNumber.slice(-3)}` : 'Individual'}
                        </>
                      )}
                    </div>
                    {canReveal && !unlocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevealVendorId(revealVendorId === v.id ? null : v.id);
                          setRevealReason('');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] hover:border-[#A981FF] bg-[#FAF9FC] text-[11px] font-medium text-[#211B2B] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3 text-[#A981FF]" />
                        Reveal Sensitive KYC/Bank
                      </button>
                    )}
                  </div>

                  {revealVendorId === v.id && (
                    <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap gap-2 items-center">
                      <input
                        type="text"
                        value={revealReason}
                        onChange={(e) => setRevealReason(e.target.value)}
                        placeholder="Mandatory audit reason (8+ chars, e.g. Verifying CAC filing for payout review)"
                        className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                      />
                      <button
                        type="button"
                        disabled={busyId === `reveal-${v.id}` || revealReason.trim().length < 8}
                        onClick={() => handleRevealSensitive(v.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold disabled:opacity-45"
                      >
                        Confirm Audited Reveal
                      </button>
                    </div>
                  )}

                  {/* Private Social Verification Links (Audited Staff-Only Access) */}
                  <div className="p-3 rounded-lg bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-[#4A4356]">
                      {revealedSocialLinks[v.id] ? (
                        <div className="flex flex-wrap gap-3">
                          <span className="text-[#16A34A] font-semibold">SOCIAL LINKS UNLOCKED:</span>
                          {revealedSocialLinks[v.id].length > 0 ? (
                            revealedSocialLinks[v.id].map((link) => (
                              <a
                                key={link.id}
                                href={link.normalizedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#7E4EF2] hover:underline"
                              >
                                {link.platform}: {link.handleOrUrl}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ))
                          ) : (
                            <span className="text-[#716B7B]">No social links submitted.</span>
                          )}
                        </div>
                      ) : (
                        <span>
                          Social Verification Links: <strong>Private / Hidden from Public</strong> (Staff audit required)
                        </span>
                      )}
                    </div>
                    {canReveal && !revealedSocialLinks[v.id] && (
                      <button
                        type="button"
                        onClick={() => {
                          setSocialRevealVendorId(socialRevealVendorId === v.id ? null : v.id);
                          setSocialRevealReason('');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] hover:border-[#A981FF] bg-[#FAF9FC] text-[11px] font-medium text-[#211B2B] inline-flex items-center gap-1"
                      >
                        <Lock className="w-3 h-3 text-[#A981FF]" />
                        Reveal Private Social Links
                      </button>
                    )}
                  </div>

                  {socialRevealVendorId === v.id && (
                    <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap gap-2 items-center">
                      <input
                        type="text"
                        value={socialRevealReason}
                        onChange={(e) => setSocialRevealReason(e.target.value)}
                        placeholder="Mandatory audit reason (8+ chars, e.g. Reviewing vendor social channels for onboarding)"
                        className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                      />
                      <button
                        type="button"
                        disabled={busyId === `social-${v.id}` || socialRevealReason.trim().length < 8}
                        onClick={() => handleRevealSocialLinks(v.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold disabled:opacity-45"
                      >
                        Confirm Social Reveal
                      </button>
                    </div>
                  )}

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={vendorReviewNote[v.id] || ''}
                        onChange={(e) =>
                          setVendorReviewNote((prev) => ({ ...prev, [v.id]: e.target.value }))
                        }
                        placeholder="Reviewer note..."
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                      />
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => handleVendorDecision(v.id, 'Approved')}
                        className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => handleVendorDecision(v.id, 'Needs Info')}
                        className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] font-medium"
                      >
                        Needs Info
                      </button>
                      {!v.isSuspended && (
                        <button
                          type="button"
                          disabled={busyId === v.id}
                          onClick={() => handleVendorDecision(v.id, 'Rejected', true)}
                          className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                        >
                          Suspend (Maker-Checker)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Catalogue Listings Moderation (Strictly Separates Verified Vendor vs Origin Verified; no physical device inspection) */}
        <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
          <div className="border-b border-[#EAE6F0] pb-3">
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
              Catalogue Listings Verification ({state.listings.length})
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              &ldquo;Origin Verified&rdquo; is tracked independently from Vendor account verification. Device condition &amp; faults are declared by vendors; UrPlug does not physically inspect devices.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Listing &amp; Vendor</th>
                  <th className="py-2.5 px-3 font-medium">Price / Stock</th>
                  <th className="py-2.5 px-3 font-medium">Origin Verified</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6F0]">
                {state.listings.slice(0, 12).map((l) => (
                  <tr key={l.id} className="hover:bg-[#FAF9FC]">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-[#211B2B]">{l.title}</div>
                      <div className="text-[11px] text-[#716B7B]">
                        {l.sellerName} · {l.sellerVerified ? 'Verified Vendor' : 'Unverified Vendor'} · {l.cosmeticGrade}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">
                      <div>{formatNaira(l.price)}</div>
                      <div className="text-[11px] text-[#716B7B]">Qty: {l.stockQuantity ?? 1}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        disabled={!canEdit || busyId === l.id}
                        onClick={() =>
                          handleModerateListing(l.id, {
                            originEvidenceReviewed: !l.originEvidenceReviewed,
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                          l.originEvidenceReviewed
                            ? 'bg-[#F5F0FF] border-[#D0BCFC] text-[#7E4EF2]'
                            : 'bg-white border-[#EAE6F0] text-[#716B7B]'
                        }`}
                      >
                        {l.originEvidenceReviewed ? 'Origin Verified' : 'Mark Origin Verified'}
                      </button>
                    </td>
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        disabled={!canEdit || busyId === l.id}
                        onClick={() =>
                          handleModerateListing(l.id, {
                            status: l.status === 'Active' ? 'Paused' : 'Active',
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B] whitespace-nowrap"
                      >
                        {l.status}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  // ==================== 2. ORDERS & OPERATIONS ====================
  if (activeDepartment === 'orders_operations') {
    const canOverride = canApprove('orders_operations');
    return (
      <div className="space-y-6">
        {renderFeedbackBanner()}

        <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div className="border-b border-[#EAE6F0] pb-3">
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#A981FF]" />
              Sub-Order Fulfillment, Inspection Clocks &amp; PIN Overrides ({state.orders.length})
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Monitor courier dispatch, 24-hour buyer inspection timers, failed delivery attempts, and authorized delivery PIN overrides.
            </p>
          </div>

          <div className="space-y-2.5">
            {state.orders.map((ord) => (
              <div key={ord.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-[#211B2B]">
                      {ord.subOrderNumber || ord.orderNumber}
                    </span>{' '}
                    · <strong className="text-[#211B2B]">{ord.listing.title}</strong>
                    <div className="text-[11px] text-[#716B7B] mt-0.5">
                      Buyer: {ord.buyerName} · Vendor: {ord.vendorName || ord.listing.sellerName} ·{' '}
                      <span className="font-mono">{ord.fulfillmentStatus.replace(/_/g, ' ')}</span>
                      {ord.deliveryCodeAttempts ? ` · Failed PIN tries: ${ord.deliveryCodeAttempts}/5` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold tabular-nums text-[#211B2B]">
                      {formatNaira(ord.totalAmount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onViewOrder(ord.id)}
                      className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                    >
                      Inspect Order
                    </button>
                    {canOverride && !ord.deliveryCodeUsedAt && (
                      <button
                        type="button"
                        onClick={() => {
                          setOverrideOrderId(overrideOrderId === ord.id ? null : ord.id);
                          setOverrideReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-medium inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3 text-[#D0BCFC]" />
                        Override Delivery PIN
                      </button>
                    )}
                  </div>
                </div>

                {overrideOrderId === ord.id && (
                  <div className="pt-2 border-t border-[#EAE6F0] flex flex-wrap gap-2 items-center">
                    <input
                      type="text"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Mandatory audit reason (8+ chars, e.g. Verified courier signed proof)"
                      className="flex-1 min-w-[240px] px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                    <button
                      type="button"
                      disabled={busyId === ord.id || overrideReason.trim().length < 8}
                      onClick={() => handleOverrideDelivery(ord.id)}
                      className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold disabled:opacity-45"
                    >
                      Confirm Override
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // ==================== 3. FINANCE & PAYMENTS ====================
  if (activeDepartment === 'finance_payments') {
    const canManageFinance = canManage('finance_payments');
    const holds = commandCentre?.holdSummaries || state.paymentHolds.map((h) => ({
      ...h,
      honestHoldLabel: formatHonestPaymentHoldLabel(h.status),
    }));

    return (
      <div className="space-y-6">
        {renderFeedbackBanner()}

        {/* Payment Hold & Settlement Release Queue */}
        <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
          <div className="border-b border-[#EAE6F0] pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#A981FF]" />
                Platform / Paystack Payment Processing &amp; Settlements ({holds.length})
              </h2>
              <p className="text-[#716B7B] mt-0.5">
                Maker submits settlement payouts; a separate authorized Checker approves release in the Maker-Checker queue.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Order / Vendor</th>
                  <th className="py-2.5 px-3 font-medium">Gross / Net Payout</th>
                  <th className="py-2.5 px-3 font-medium">Processing Status</th>
                  <th className="py-2.5 px-3 font-medium text-right">Settlement Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6F0]">
                {holds.map((h) => {
                  const canSubmitRelease =
                    canManageFinance &&
                    !h.isDisputed &&
                    h.status !== 'Settled' &&
                    h.status !== 'Refunded';
                  return (
                    <tr key={h.id} className="hover:bg-[#FAF9FC]">
                      <td className="py-3 px-3">
                        <div className="font-mono font-semibold text-[#211B2B]">{h.orderNumber}</div>
                        <div className="text-[11px] text-[#716B7B]">
                          {h.vendorName} · {h.deviceTitle}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        <div className="text-[#211B2B] font-semibold">{formatNaira(h.netVendorPayout)} net</div>
                        <div className="text-[11px] text-[#716B7B]">Gross: {formatNaira(h.grossAmount)}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-[#211B2B]">{h.honestHoldLabel}</div>
                        <div className="text-[11px] text-[#716B7B]">
                          {h.isDisputed ? 'Dispute frozen' : `Stage: ${h.status}`}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {canSubmitRelease ? (
                          <div className="inline-flex items-center gap-2">
                            <input
                              type="text"
                              value={settlementReason[h.id] || ''}
                              onChange={(e) =>
                                setSettlementReason((prev) => ({ ...prev, [h.id]: e.target.value }))
                              }
                              placeholder="Release note..."
                              className="w-36 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={busyId === h.id}
                              onClick={() => handleReleaseSettlement(h.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold whitespace-nowrap"
                            >
                              Submit Release
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#716B7B]">{h.status}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Platform Fee Ceilings + Refunds + Bank Change */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <form onSubmit={handleSaveFees} className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Percent className="w-4 h-4 text-[#A981FF]" />
              Service Fee Governance (Hard Caps: 0.5% Customer / 1.0% Vendor)
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Service Fee (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={0.5}
                  value={customerFeePct}
                  onChange={(e) => setCustomerFeePct(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Vendor Fee (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={1.0}
                  value={vendorFeePct}
                  onChange={(e) => setVendorFeePct(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Effective Date</label>
                <input
                  type="date"
                  value={feeEffectiveDate}
                  onChange={(e) => setFeeEffectiveDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Promo Label</label>
                <input
                  type="text"
                  value={promoLabel}
                  onChange={(e) => setPromoLabel(e.target.value)}
                  placeholder="Optional promo label"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Governance Reason</label>
              <input
                type="text"
                required
                value={feeReason}
                onChange={(e) => setFeeReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            {canManageFinance && (
              <button
                type="submit"
                disabled={busyId === 'save-fees'}
                className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
              >
                Propose Fee Update (Maker-Checker)
              </button>
            )}
          </form>

          <div className="space-y-6">
            <form onSubmit={handleIssueRefund} className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#211B2B]">Issue Customer Refund</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={refundOrderId}
                  onChange={(e) => setRefundOrderId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  {state.orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} · {formatNaira(o.totalAmount)}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  required
                  min={1}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  placeholder="Refund amount (₦)"
                  className="px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono tabular-nums"
                />
              </div>
              <input
                type="text"
                required
                minLength={6}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Refund audit justification (6+ chars)..."
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
              {canManageFinance && (
                <button
                  type="submit"
                  disabled={busyId === 'refund-submit'}
                  className="px-4 py-2 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-semibold"
                >
                  Submit Refund Request
                </button>
              )}
            </form>

            <form onSubmit={handleVendorBankSubmit} className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#211B2B]">Propose Vendor Bank Account Change</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={bankVendorId}
                  onChange={(e) => setBankVendorId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  {state.vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vendorNumber} · {v.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Bank Name"
                  className="px-3 py-2 rounded-lg border border-[#EAE6F0]"
                />
                <input
                  type="text"
                  required
                  pattern="\d{10}"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  placeholder="10-digit NUBAN"
                  className="px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono"
                />
                <input
                  type="text"
                  required
                  value={bankAccountName}
                  onChange={(e) => setBankAccountName(e.target.value)}
                  placeholder="Account Holder Name"
                  className="px-3 py-2 rounded-lg border border-[#EAE6F0]"
                />
              </div>
              <input
                type="text"
                required
                minLength={6}
                value={bankReason}
                onChange={(e) => setBankReason(e.target.value)}
                placeholder="Verification reference / CAC match note..."
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
              {canManageFinance && (
                <button
                  type="submit"
                  disabled={busyId === 'bank-submit'}
                  className="px-4 py-2 rounded-lg bg-[#211B2B] text-white font-semibold"
                >
                  Queue Bank Update (Checker Required)
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 4. CUSTOMER SERVICE & DISPUTES ====================
  if (activeDepartment === 'support_disputes') {
    const canManageSupport = canManage('support_disputes');
    return (
      <div className="space-y-5 text-xs">
        {renderFeedbackBanner()}

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'disputes', label: `Disputes & Chat (${state.disputes.length})`, icon: AlertOctagon },
            {
              id: 'moderation',
              label: `Safety Moderation (${(state.moderationFlags || []).filter((f) => f.status === 'Pending Review').length})`,
              icon: ShieldAlert,
            },
            { id: 'warranties', label: `Warranty Claims (${(state.warrantyClaims || []).length})`, icon: Wrench },
            { id: 'reports', label: `User Reports (${state.reports.length})`, icon: Flag },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSupportSubTab(tab.id as any)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium border ${
                  supportSubTab === tab.id
                    ? 'bg-[#A981FF] text-white border-[#A981FF]'
                    : 'bg-white text-[#4A4356] border-[#EAE6F0]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {supportSubTab === 'disputes' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {state.disputes.map((d) => {
                const hold = state.paymentHolds.find((h) => h.orderId === d.orderId);
                return (
                  <div key={d.id} className="bg-white rounded-xl border border-[#EAE6F0] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#211B2B]">{d.disputeNumber}</span>
                      <span className="font-semibold text-[#C53030]">{d.status}</span>
                    </div>
                    <div className="font-medium text-[#211B2B] line-clamp-1">{d.listingTitle}</div>
                    <div className="text-[#716B7B]">
                      Order: <span className="font-mono">{d.orderNumber}</span> ·{' '}
                      <span className="font-mono tabular-nums text-[#211B2B]">
                        {hold ? formatNaira(hold.grossAmount) : '—'}
                      </span>
                    </div>
                    <p className="text-[#4A4356] line-clamp-2">{d.description}</p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedDisputeConvId(d.conversationId)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-medium"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Open Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewOrder(d.orderId)}
                        className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] text-[#4A4356] font-medium"
                      >
                        Order
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <UnifiedTransactionChat
              viewerRole="admin"
              viewerId="admin-1"
              conversations={state.conversations}
              orders={state.orders}
              paymentHolds={state.paymentHolds}
              disputes={state.disputes}
              warrantyClaims={state.warrantyClaims || []}
              restrictedUserIds={state.restrictedMessagingUserIds || []}
              initialConversationId={selectedDisputeConvId}
              onSendMessage={onSendMessage}
              onViewOrder={onViewOrder}
              onOpenDispute={() => {}}
              onAdminUpdateDispute={async (payload) => {
                onAdminUpdateDispute(payload);
                const res = await updateAdminDisputeApi(payload.disputeId, payload);
                if (res.ok) await onRefreshAll();
              }}
              onAdminResolveDispute={async (payload) => {
                const res = await resolveAdminDisputeApi(payload.disputeId, {
                  decision: payload.decision,
                  outcomeSummary: payload.outcomeSummary,
                });
                if (!res.backendUnavailable) {
                  if (!res.ok) {
                    setBannerMsg({ tone: 'error', text: res.error || 'Could not resolve dispute.' });
                    return;
                  }
                  if (res.data?.queuedForApproval) {
                    setBannerMsg({
                      tone: 'warn',
                      text: `High-value dispute resolution queued for Checker review (${res.data.approval?.id}).`,
                    });
                  } else {
                    setBannerMsg({ tone: 'info', text: 'Dispute resolved and ledger updated.' });
                  }
                  await onRefreshAll();
                  return;
                }
                onAdminResolveDispute(payload);
              }}
            />
          </div>
        )}

        {supportSubTab === 'moderation' && (
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Off-Platform Diversion &amp; Chat Safety Flags ({(state.moderationFlags || []).length})
            </h3>
            {(state.moderationFlags || []).map((flag) => (
              <div key={flag.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#211B2B]">{flag.userName}</strong>{' '}
                    <span className="text-[#716B7B]">
                      ({flag.userRole}) · Risk: {flag.riskLevel} · Triggers: {flag.triggers.join(', ')}
                    </span>
                  </div>
                  <span className="font-semibold text-[#211B2B]">{flag.status}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] font-mono text-[11px] text-[#211B2B]">
                  {flag.flaggedContent}
                </div>
                {canManageSupport && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={moderationNote[flag.id] || ''}
                      onChange={(e) =>
                        setModerationNote((prev) => ({ ...prev, [flag.id]: e.target.value }))
                      }
                      placeholder="Moderation note..."
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleModerationAction(flag.id, 'warn')}
                      className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium"
                    >
                      Warn User
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModerationAction(flag.id, 'restrict_messaging')}
                      className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                    >
                      Restrict Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModerationAction(flag.id, 'suspend_vendor')}
                      className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-medium"
                    >
                      Suspend (Maker-Checker)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModerationAction(flag.id, 'dismiss')}
                      className="px-3 py-1.5 rounded-lg text-[#716B7B] font-medium"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {supportSubTab === 'warranties' && (
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Hardware Warranty Claims ({(state.warrantyClaims || []).length})
            </h3>
            {(state.warrantyClaims || []).length === 0 ? (
              <p className="text-[#716B7B]">No warranty claims submitted yet.</p>
            ) : (
              (state.warrantyClaims || []).map((claim) => (
                <div key={claim.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#7E4EF2] mr-2">{claim.claimNumber}</span>
                      <strong className="text-[#211B2B]">{claim.deviceTitle}</strong>
                      <span className="text-[#716B7B]"> · {claim.issueCategory}</span>
                    </div>
                    <span className="font-semibold text-[#211B2B]">{claim.status}</span>
                  </div>
                  <p className="text-[#4A4356]">{claim.description}</p>
                  {canManageSupport && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={claimAdminNote[claim.id] || ''}
                        onChange={(e) =>
                          setClaimAdminNote((prev) => ({ ...prev, [claim.id]: e.target.value }))
                        }
                        placeholder="Support triage note..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          onAdminUpdateWarrantyClaim?.({
                            claimId: claim.id,
                            status: 'Resolved',
                            resolutionSummary: claimAdminNote[claim.id] || 'Warranty remedy verified by Support',
                            adminName,
                          });
                          await respondWarrantyClaimApi(claim.orderId, claim.id, {
                            role: 'admin',
                            status: 'Resolved',
                            resolutionSummary: claimAdminNote[claim.id] || 'Warranty remedy verified by Support',
                            adminName,
                          });
                          await onRefreshAll();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {supportSubTab === 'reports' && (
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">User Behaviour &amp; Safety Reports</h3>
            {state.reports.length === 0 ? (
              <p className="text-[#716B7B]">No user reports filed.</p>
            ) : (
              state.reports.map((rep) => (
                <div key={rep.id} className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
                  <div className="flex justify-between font-medium text-[#211B2B]">
                    <span>
                      {rep.targetName} ({rep.targetType}) — {rep.reasonCategory}
                    </span>
                    <span className="text-[#C53030]">{rep.status}</span>
                  </div>
                  <p className="text-[#4A4356]">{rep.details}</p>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  // ==================== 5. TECHNICAL & PLATFORM ====================
  const canManageTech = canManage('technical_platform');
  const systemAlerts = commandCentre?.systemAlerts || [];

  return (
    <div className="space-y-6 text-xs">
      {renderFeedbackBanner()}

      {/* System Health, Lifecycle Sweeper & Alerts */}
      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6F0] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#A981FF]" />
              Background Lifecycle Sweeper &amp; System Telemetry
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Expires stale inventory reservations and shared payment links, checks overdue vendor dispatch SLA, and records webhook alerts.
            </p>
          </div>
          {canManageTech && (
            <button
              type="button"
              disabled={busyId === 'sweeper'}
              onClick={async () => {
                setBusyId('sweeper');
                try {
                  const res = await runAdminSweeperApi();
                  if (res.ok && res.data) {
                    setBannerMsg({
                      tone: 'info',
                      text: `Lifecycle sweep complete: expired ${res.data.result.expiredReservations || 0} reservations, overdue dispatches: ${res.data.result.overdueDispatchCount || 0}.`,
                    });
                    await onRefreshAll();
                  }
                } finally {
                  setBusyId(null);
                }
              }}
              className="px-3.5 py-2 rounded-lg bg-[#211B2B] text-white font-semibold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 text-[#D0BCFC]" />
              Run Lifecycle Sweeper Now
            </button>
          )}
        </div>

        {systemAlerts.length === 0 ? (
          <p className="text-[#716B7B]">All background jobs, webhooks, and SLA monitors are healthy with zero active alerts.</p>
        ) : (
          <div className="space-y-2">
            {systemAlerts.map((al) => (
              <div key={al.id} className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-between gap-2">
                <div>
                  <strong className="text-[#211B2B]">{al.title}</strong> · <span className="text-[#4A4356]">{al.detail}</span>
                </div>
                <span className="font-mono text-[11px] uppercase text-[#92400E]">{al.severity}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Delivery, Inspection, Warranty & Category Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#211B2B]">
            Delivery, Inspection Hold &amp; Warranty Policies
          </h3>

          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
            <label className="block font-semibold text-[#211B2B]">Fixed Delivery Fee per Vendor (₦)</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={fixedDeliveryFeeInput}
                onChange={(e) => setFixedDeliveryFeeInput(Number(e.target.value))}
                className="w-32 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono tabular-nums"
              />
              <input
                type="text"
                value={deliveryWindowInput}
                onChange={(e) => setDeliveryWindowInput(e.target.value)}
                className="flex-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
              />
            </div>
            <label className="flex items-center gap-2 text-[#211B2B] pt-1">
              <input
                type="checkbox"
                checked={freePickupInput}
                onChange={(e) => setFreePickupInput(e.target.checked)}
                className="accent-[#A981FF]"
              />
              Enable ₦0 In-Store Physical Pickup option
            </label>
            {canManageTech && (
              <button
                type="button"
                onClick={async () => {
                  const res = await adminUpdateDeliveryConfigApi({
                    fixedDeliveryFee: Math.round(fixedDeliveryFeeInput),
                    estimatedDeliveryWindow: deliveryWindowInput.trim(),
                    freePickupEnabled: freePickupInput,
                    adminName,
                  });
                  if (res.backendUnavailable) {
                    onAdminUpdateDeliveryConfig?.({
                      fixedDeliveryFee: Math.round(fixedDeliveryFeeInput),
                      estimatedDeliveryWindow: deliveryWindowInput.trim(),
                      freePickupEnabled: freePickupInput,
                      adminName,
                    });
                  } else {
                    await onRefreshAll();
                  }
                  setBannerMsg({ tone: 'info', text: 'Delivery configuration saved.' });
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
              >
                Save Delivery Config
              </button>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#211B2B]">Brand-New Products Section</span>
              <button
                type="button"
                disabled={!canManageTech}
                onClick={async () => {
                  const nextVal = !state.platformConfig.brandNewEnabled;
                  const res = await adminUpdatePlatformConfigApi({ brandNewEnabled: nextVal });
                  if (res.backendUnavailable) onConfigureAdmin({ brandNewEnabled: nextVal, adminName });
                  else await onRefreshAll();
                  setBannerMsg({
                    tone: 'info',
                    text: nextVal ? 'Brand-New listings enabled.' : 'Marketplace restricted to Foreign-Used.',
                  });
                }}
                className={`px-3 py-1 rounded-lg font-medium ${
                  state.platformConfig.brandNewEnabled
                    ? 'bg-[#A981FF] text-white'
                    : 'bg-white border border-[#EAE6F0] text-[#4A4356]'
                }`}
              >
                {state.platformConfig.brandNewEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
            <label className="block font-semibold text-[#211B2B]">Inspection Hours (24h+)</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={24}
                max={168}
                value={hoursInput}
                onChange={(e) => setHoursInput(Number(e.target.value))}
                className="w-24 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono"
              />
              {canManageTech && (
                <button
                  type="button"
                  onClick={async () => {
                    const safe = Math.max(24, hoursInput);
                    setHoursInput(safe);
                    const res = await adminUpdatePlatformConfigApi({ inspectionHours: safe });
                    if (res.backendUnavailable) onConfigureAdmin({ inspectionHours: safe, adminName });
                    else await onRefreshAll();
                    setBannerMsg({ tone: 'info', text: `Inspection period saved (${safe}h).` });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                >
                  Save
                </button>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
            <div className="font-semibold text-[#211B2B]">Default Warranty Coverage Policy</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[#716B7B] mb-1">Duration (Months)</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={warrantyMonthsInput}
                  onChange={(e) => setWarrantyMonthsInput(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#716B7B] mb-1">Vendor SLA (Hours)</label>
                <input
                  type="number"
                  min={12}
                  max={120}
                  value={warrantySlaInput}
                  onChange={(e) => setWarrantySlaInput(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono"
                />
              </div>
            </div>
            {canManageTech && (
              <button
                type="button"
                onClick={async () => {
                  const res = await adminUpdateWarrantyPolicyApi({
                    defaultDurationMonths: warrantyMonthsInput,
                    claimResponseSlaHours: warrantySlaInput,
                    adminName,
                  });
                  if (res.backendUnavailable) {
                    onAdminUpdateWarrantyConfig?.({
                      defaultDurationMonths: warrantyMonthsInput,
                      claimResponseSlaHours: warrantySlaInput,
                      coveredSummary: state.warrantyConfig?.coveredSummary || [],
                      excludedSummary: state.warrantyConfig?.excludedSummary || [],
                      adminName,
                    });
                  } else await onRefreshAll();
                  setBannerMsg({ tone: 'info', text: 'Default warranty coverage updated.' });
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
              >
                Save Warranty Policy
              </button>
            )}
          </div>
        </div>

        {/* Categories & Policy Publisher */}
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Marketplace Categories ({state.platformConfig.categories.length})
            </h3>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {state.platformConfig.categories.map((cat) => (
                <div
                  key={cat.id}
                  className="p-2.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-medium text-[#211B2B]">{cat.label}</div>
                    <div className="text-[11px] text-[#716B7B]">{cat.brands.join(', ')}</div>
                  </div>
                  <button
                    type="button"
                    disabled={!canManageTech}
                    onClick={async () => {
                      const nextCats = state.platformConfig.categories.map((c) =>
                        c.id === cat.id ? { ...c, enabled: !c.enabled } : c
                      );
                      const res = await adminUpdatePlatformConfigApi({ categories: nextCats });
                      if (res.backendUnavailable) onConfigureAdmin({ categories: nextCats, adminName });
                      else await onRefreshAll();
                    }}
                    className={`px-2.5 py-1 rounded-lg font-medium ${
                      cat.enabled
                        ? 'bg-[#A981FF] text-white'
                        : 'bg-white border border-[#EAE6F0] text-[#716B7B]'
                    }`}
                  >
                    {cat.enabled ? 'Active' : 'Hidden'}
                  </button>
                </div>
              ))}
            </div>
            {canManageTech && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newCategoryLabel.trim()) return;
                  const slug = newCategoryLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
                  const newCat: CategoryConfig = {
                    id: slug,
                    label: newCategoryLabel.trim(),
                    shortLabel: newCategoryLabel.trim(),
                    description: `${newCategoryLabel.trim()} products`,
                    brands: newCategoryBrands.split(',').map((b) => b.trim()).filter(Boolean),
                    enabled: true,
                    sortOrder: state.platformConfig.categories.length + 1,
                  };
                  const nextCats = [...state.platformConfig.categories, newCat];
                  const res = await adminUpdatePlatformConfigApi({ categories: nextCats });
                  if (res.backendUnavailable) onConfigureAdmin({ categories: nextCats, adminName });
                  else await onRefreshAll();
                  setNewCategoryLabel('');
                  setNewCategoryBrands('');
                  setBannerMsg({ tone: 'info', text: `Added category "${newCat.label}".` });
                }}
                className="flex flex-wrap gap-2 pt-2 border-t border-[#EAE6F0]"
              >
                <input
                  type="text"
                  required
                  value={newCategoryLabel}
                  onChange={(e) => setNewCategoryLabel(e.target.value)}
                  placeholder="New category..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
                <input
                  type="text"
                  value={newCategoryBrands}
                  onChange={(e) => setNewCategoryBrands(e.target.value)}
                  placeholder="Brands (comma-separated)"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </form>
            )}
          </div>

          <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#A981FF]" />
                Policy Governance ({policiesList.length} Documents)
              </h3>
              {onOpenPolicyCentre && (
                <button
                  type="button"
                  onClick={() => onOpenPolicyCentre()}
                  className="text-[#7E4EF2] font-semibold hover:underline"
                >
                  Public Reader →
                </button>
              )}
            </div>
            <select
              value={selectedPolicy?.id || ''}
              onChange={(e) => {
                const pol = policiesList.find((p) => p.id === e.target.value);
                if (pol) selectPolicyForEdit(pol);
              }}
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            >
              {policiesList.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.number} · {p.title} (v{p.currentVersion} · {p.status})
                </option>
              ))}
            </select>

            {selectedPolicy && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const payload = {
                    policyId: selectedPolicy.id,
                    title: policyTitleDraft.trim() || selectedPolicy.title,
                    summary: policySummaryDraft.trim() || selectedPolicy.summary,
                    version: policyVersionDraft.trim() || selectedPolicy.currentVersion,
                    status: policyStatusDraft,
                    effectiveDate: new Date().toISOString().slice(0, 10),
                    changeSummary: policyChangeSummary.trim() || 'Policy update',
                    requiresVendorReacceptance: policyRequireReaccept,
                    sections: selectedPolicy.sections,
                    adminName,
                  };
                  const res = await adminPublishPolicyApi(payload);
                  if (res.backendUnavailable) onAdminSavePolicy?.(payload);
                  else await onRefreshAll();
                  setBannerMsg({
                    tone: 'info',
                    text: `Published policy v${payload.version} (${payload.status}).`,
                  });
                }}
                className="space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={policyVersionDraft}
                    onChange={(e) => setPolicyVersionDraft(e.target.value)}
                    placeholder="Version"
                    className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] font-mono"
                  />
                  <select
                    value={policyStatusDraft}
                    onChange={(e) => setPolicyStatusDraft(e.target.value as PolicyDocument['status'])}
                    className="px-3 py-1.5 rounded-lg border border-[#EAE6F0]"
                  >
                    <option value="Published">Published</option>
                    <option value="Draft">Draft</option>
                    <option value="Scheduled">Scheduled</option>
                    <option value="Archived">Archived</option>
                  </select>
                </div>
                <input
                  type="text"
                  required
                  value={policyChangeSummary}
                  onChange={(e) => setPolicyChangeSummary(e.target.value)}
                  placeholder="Version change summary..."
                  className="w-full px-3 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
                {canManageTech && (
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                  >
                    Publish Policy Version
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
