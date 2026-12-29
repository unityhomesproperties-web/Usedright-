import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  FileText,
  Landmark,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Star,
  Store,
  Tag,
  Truck,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useRealtimeEvents } from '../../hooks/useRealtimeEvents';
import {
  CategoryConfig,
  DeliveryConfig,
  DisputeStatus,
  MarketplaceState,
  PolicyDocument,
  WarrantyClaimStatus,
} from '../../types/marketplace';
import { formatNaira } from '../../utils/marketplace';
import {
  ADMIN_ROLE_PRESETS,
  AdminSectionId,
  DEPARTMENT_LABELS,
  DepartmentScope,
  getAccessibleDepartments,
  getAdminAllowedSections,
  hasAdminSectionAccess,
  hasStaffPermission,
  inferRolePresetFromProfile,
  isReadOnlyAuditor,
  isSuperAdminOrOwner,
  MakerCheckerApprovalItem,
  StaffProfileDto,
} from '../../server/governance';
import {
  AdminOverviewResponse,
  CommandCentrePayload,
  createStaffAccountApi,
  decideMakerCheckerApprovalApi,
  fetchAdminOverviewApi,
  fetchCommandCentreApi,
  getAuthSessionToken,
  revokeStaffSessionsApi,
  updateMakerCheckerThresholdsApi,
  updateStaffAccountApi,
} from '../../utils/apiClient';
import { ApprovalInspectionDrawer } from './ApprovalInspectionDrawer';
import { StaffMatrixWorkspace } from './StaffMatrixWorkspace';
import { DepartmentWorkspaces } from './DepartmentWorkspaces';
import { LegalDocumentsPanel } from './LegalDocumentsPanel';
import { PreorderGovernancePanel } from './PreorderGovernancePanel';
import { AdminEditorialCmsPanel } from '../editorial/AdminEditorialCmsPanel';
import {
  ActivityMonitoringPanel,
  CataloguePanel,
  CustomersPanel,
  FinanceLedgerWebhooksPanel,
  InvestigationsPanel,
  NotificationsBirthdayPanel,
  OrdersPanel,
  PromotionsPanel,
  ReviewsPanel,
  VerificationsPanel,
} from './AdminControlCentrePanels';

export interface AdminDashboardProps {
  state: MarketplaceState;
  currentUserUid?: string;
  staffProfile?: StaffProfileDto | null;
  adminName?: string;
  onRefreshState?: () => Promise<void>;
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
    customerFeeMinNaira?: number;
    customerFeeCapNaira?: number;
    vendorFeeRate: number;
    vendorFeeMinNaira?: number;
    vendorFeeCapNaira?: number;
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
  onAdminOverrideDelivery?: (
    orderId: string,
    reason: string
  ) => { error?: string };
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
  onExitAdmin: () => void;
}

type NavSectionId = AdminSectionId | 'approvals' | 'tech_policies';

type AdminGroupId =
  | 'command_centre'
  | 'marketplace'
  | 'orders_fulfilment'
  | 'finance_settlements'
  | 'trust_safety'
  | 'growth_promotions'
  | 'cx_communications'
  | 'system_governance';

interface AdminGroupMeta {
  id: AdminGroupId;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ReactNode;
  sections: NavSectionId[];
}

const ADMIN_GROUPS: AdminGroupMeta[] = [
  {
    id: 'command_centre',
    label: 'Command Centre',
    shortLabel: 'Command Centre',
    description: 'Executive telemetry, period KPIs, Needs Attention queue & platform health.',
    icon: <Activity className="w-4 h-4 shrink-0" />,
    sections: ['overview'],
  },
  {
    id: 'marketplace',
    label: 'Marketplace Management',
    shortLabel: 'Marketplace',
    description: 'Customers, vendors, catalogue approvals & verified product reviews.',
    icon: <Store className="w-4 h-4 shrink-0" />,
    sections: ['customers', 'vendors', 'catalogue', 'reviews'],
  },
  {
    id: 'orders_fulfilment',
    label: 'Orders & Fulfilment',
    shortLabel: 'Orders',
    description: 'Order directory, logistics SLA, delivery PIN overrides & returns.',
    icon: <Truck className="w-4 h-4 shrink-0" />,
    sections: ['orders'],
  },
  {
    id: 'finance_settlements',
    label: 'Finance & Settlements',
    shortLabel: 'Finance',
    description: 'Daily Bachs payouts, 24-hour settlement holds, refunds, fee governance & double-entry ledger.',
    icon: <Landmark className="w-4 h-4 shrink-0" />,
    sections: ['finance'],
  },
  {
    id: 'trust_safety',
    label: 'Trust, Safety & Investigations',
    shortLabel: 'Trust & Safety',
    description: 'NIN/CAC verifications, order disputes & fraud investigations.',
    icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
    sections: ['verifications', 'disputes', 'investigations'],
  },
  {
    id: 'growth_promotions',
    label: 'Growth & Promotions',
    shortLabel: 'Promotions',
    description: 'Deal campaigns, discount vouchers, combo packs & storefront highlights.',
    icon: <Tag className="w-4 h-4 shrink-0" />,
    sections: ['promotions'],
  },
  {
    id: 'cx_communications',
    label: 'Customer Experience & Comms',
    shortLabel: 'CX & Comms',
    description: 'Customer broadcasts, birthday templates, warranty support & public policies.',
    icon: <MessageSquare className="w-4 h-4 shrink-0" />,
    sections: ['notifications'],
  },
  {
    id: 'system_governance',
    label: 'System, Staff & Governance',
    shortLabel: 'System & RBAC',
    description: '9-Role RBAC matrix, Maker-Checker queue, legal & editorial CMS, audit log & platform config.',
    icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
    sections: ['staff', 'approvals', 'legal_documents', 'editorial', 'activity', 'tech_policies'],
  },
];

const SECTION_META: Record<NavSectionId, { label: string; icon: React.ReactNode }> = {
  overview: { label: 'Overview', icon: <Activity className="w-4 h-4 shrink-0" /> },
  customers: { label: 'Customers', icon: <Users className="w-4 h-4 shrink-0" /> },
  vendors: { label: 'Vendors', icon: <Store className="w-4 h-4 shrink-0" /> },
  verifications: { label: 'Verification Centre', icon: <UserCheck className="w-4 h-4 shrink-0" /> },
  legal_documents: { label: 'Legal & Privacy CMS', icon: <Scale className="w-4 h-4 shrink-0" /> },
  editorial: { label: 'Guides & Insights CMS', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
  catalogue: { label: 'Catalogue', icon: <Package className="w-4 h-4 shrink-0" /> },
  orders: { label: 'Orders & Delivery', icon: <Truck className="w-4 h-4 shrink-0" /> },
  disputes: { label: 'Disputes & Support', icon: <AlertOctagon className="w-4 h-4 shrink-0" /> },
  finance: { label: 'Finance & Ledger', icon: <Landmark className="w-4 h-4 shrink-0" /> },
  promotions: { label: 'Promotions', icon: <Tag className="w-4 h-4 shrink-0" /> },
  reviews: { label: 'Reviews', icon: <Star className="w-4 h-4 shrink-0" /> },
  notifications: { label: 'Notifications & Birthday', icon: <Bell className="w-4 h-4 shrink-0" /> },
  activity: { label: 'Activity Monitoring', icon: <FileText className="w-4 h-4 shrink-0" /> },
  investigations: { label: 'Investigations', icon: <ShieldAlert className="w-4 h-4 shrink-0" /> },
  staff: { label: 'Staff & RBAC', icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
  approvals: { label: 'Maker-Checker Queue', icon: <CheckCircle2 className="w-4 h-4 shrink-0" /> },
  tech_policies: { label: 'Platform Config & Policies', icon: <Wrench className="w-4 h-4 shrink-0" /> },
};

function resolveGroupForSection(section: NavSectionId, allowedGroups: AdminGroupMeta[]): AdminGroupId {
  const match = allowedGroups.find((g) => g.sections.includes(section));
  return match?.id || allowedGroups[0]?.id || 'command_centre';
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  state,
  currentUserUid = '',
  staffProfile,
  adminName = 'Staff Member',
  onRefreshState,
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
  onExitAdmin,
}) => {
  // Fail-closed authorization: no profile or inactive profile receives zero permissions
  const hasValidProfile = Boolean(staffProfile && staffProfile.isActive);
  const readOnlyAuditor = useMemo(() => isReadOnlyAuditor(staffProfile), [staffProfile]);
  const isExecutive = useMemo(() => isSuperAdminOrOwner(staffProfile), [staffProfile]);

  const accessibleDepartments = useMemo<DepartmentScope[]>(() => {
    if (!hasValidProfile) return [];
    return getAccessibleDepartments(staffProfile);
  }, [hasValidProfile, staffProfile]);

  const canonicalSections = useMemo<AdminSectionId[]>(() => {
    if (!hasValidProfile) return [];
    return getAdminAllowedSections(staffProfile);
  }, [hasValidProfile, staffProfile]);

  const allowedNavSections = useMemo<NavSectionId[]>(() => {
    if (!hasValidProfile) return [];
    const list: NavSectionId[] = [...canonicalSections];
    if (isExecutive || accessibleDepartments.length > 0) {
      list.push('approvals');
    }
    if (
      isExecutive ||
      hasStaffPermission(staffProfile, 'technical_platform', 'view')
    ) {
      list.push('tech_policies');
    }
    return list;
  }, [hasValidProfile, canonicalSections, isExecutive, accessibleDepartments.length, staffProfile]);

  const allowedGroups = useMemo(() => {
    return ADMIN_GROUPS.map((g) => ({
      ...g,
      sections: g.sections.filter((s) => allowedNavSections.includes(s)),
    })).filter((g) => g.sections.length > 0);
  }, [allowedNavSections]);

  const [activeSection, setActiveSection] = useState<NavSectionId>(
    () => allowedNavSections[0] || 'overview'
  );
  const [activeGroup, setActiveGroup] = useState<AdminGroupId>(
    () => resolveGroupForSection(allowedNavSections[0] || 'overview', allowedGroups)
  );
  const [overviewPeriod, setOverviewPeriod] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [financeTab, setFinanceTab] = useState<'ledger' | 'operations'>('operations');
  const [ordersTab, setOrdersTab] = useState<'paginated' | 'operations'>('paginated');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  useEffect(() => {
    if (allowedNavSections.length > 0 && !allowedNavSections.includes(activeSection)) {
      const nextSec = allowedNavSections[0];
      setActiveSection(nextSec);
      setActiveGroup(resolveGroupForSection(nextSec, allowedGroups));
    }
  }, [allowedNavSections, activeSection, allowedGroups]);

  const [commandCentre, setCommandCentre] = useState<CommandCentrePayload | null>(null);
  const [overviewData, setOverviewData] = useState<AdminOverviewResponse | null>(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'info' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const [selectedApproval, setSelectedApproval] = useState<MakerCheckerApprovalItem | null>(null);
  const [approvalStatusFilter, setApprovalStatusFilter] = useState<
    'pending' | 'approved' | 'rejected' | 'all'
  >('pending');
  const [isDecidingApproval, setIsDecidingApproval] = useState(false);

  const loadTelemetry = useCallback(async () => {
    if (!hasValidProfile || !getAuthSessionToken()) return;
    setLoadingTelemetry(true);
    const [ccRes, ovRes] = await Promise.all([
      fetchCommandCentreApi(),
      fetchAdminOverviewApi(overviewPeriod),
    ]);
    setLoadingTelemetry(false);
    if (ccRes.ok && ccRes.data) setCommandCentre(ccRes.data);
    if (ovRes.ok && ovRes.data) setOverviewData(ovRes.data);
  }, [hasValidProfile, overviewPeriod]);

  useEffect(() => {
    void loadTelemetry();
  }, [loadTelemetry, staffProfile?.userUid]);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadTelemetry(),
      onRefreshState ? onRefreshState() : Promise.resolve(),
    ]);
  }, [loadTelemetry, onRefreshState]);

  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtimeEvents(hasValidProfile ? getAuthSessionToken() : null, (event) => {
    if (
      event.type === 'order.updated' ||
      event.type === 'listing.updated' ||
      event.type === 'campaign.updated' ||
      event.type === 'verification.updated' ||
      event.type === 'notification.created' ||
      event.type === 'message.created'
    ) {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        void loadTelemetry();
      }, 450);
    }
  });

  useEffect(() => {
    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
    };
  }, []);

  const selectGroup = useCallback(
    (groupId: AdminGroupId) => {
      const grp = allowedGroups.find((g) => g.id === groupId);
      if (!grp) return;
      setActiveGroup(groupId);
      if (!grp.sections.includes(activeSection) && grp.sections[0]) {
        setActiveSection(grp.sections[0]);
      }
    },
    [allowedGroups, activeSection]
  );

  const navigateToTarget = useCallback(
    (targetGroup?: string, targetSection?: string, targetSubTab?: string) => {
      const candidateSection = (targetSection || 'overview') as NavSectionId;
      const validSection = allowedNavSections.includes(candidateSection)
        ? candidateSection
        : allowedNavSections[0] || 'overview';
      const groupMatch = allowedGroups.find((g) => g.id === targetGroup);
      setActiveGroup(groupMatch ? groupMatch.id : resolveGroupForSection(validSection, allowedGroups));
      setActiveSection(validSection);
      if (validSection === 'finance' && (targetSubTab === 'ledger' || targetSubTab === 'operations')) {
        setFinanceTab(targetSubTab);
      }
      if (validSection === 'orders' && (targetSubTab === 'paginated' || targetSubTab === 'operations')) {
        setOrdersTab(targetSubTab);
      }
    },
    [allowedNavSections, allowedGroups]
  );

  const effectiveKpis = useMemo(() => {
    const cc = commandCentre?.kpis;
    const ov = overviewData?.kpis;
    return {
      totalGmvNaira: cc?.totalGmvNaira ?? state.orders.reduce((s, o) => s + o.totalAmount, 0),
      heldFundsNaira:
        ov?.heldVolumeNaira ??
        cc?.heldFundsNaira ??
        state.paymentHolds
          .filter((h) => h.status !== 'Settled' && h.status !== 'Refunded')
          .reduce((s, h) => s + h.grossAmount, 0),
      settledRevenueNaira:
        ov?.processedPayoutsNaira ??
        cc?.settledRevenueNaira ??
        state.paymentHolds
          .filter((h) => h.status === 'Settled')
          .reduce((s, h) => s + h.netVendorPayout, 0),
      ordersCount: ov?.totalOrders ?? cc?.ordersCount ?? state.orders.length,
      activeOrdersCount:
        ov?.activeOrdersCount ??
        state.orders.filter(
          (o) => !['Completed', 'Refunded'].includes(o.fulfillmentStatus)
        ).length,
      completedOrdersCount:
        ov?.completedOrdersCount ??
        state.orders.filter((o) => o.fulfillmentStatus === 'Completed').length,
      successfulPaymentsCount: ov?.successfulPaymentsCount ?? 0,
      successfulPaymentsNaira: ov?.successfulPaymentsNaira ?? 0,
      failedPaymentsCount: ov?.failedPaymentsCount ?? 0,
      vendorEarningsNaira: ov?.vendorEarningsNaira ?? 0,
      eligiblePayoutsCount: ov?.eligiblePayoutsCount ?? 0,
      eligiblePayoutsNaira: ov?.eligiblePayoutsNaira ?? 0,
      platformFeesNaira: ov?.platformFeesNaira ?? 0,
      activeDisputesCount:
        ov?.openDisputes ??
        cc?.activeDisputesCount ??
        state.disputes.filter((d) => d.status !== 'Resolved' && d.status !== 'Closed').length,
      openWarrantyClaims: ov?.openWarrantyClaims ?? 0,
      pendingCacCount:
        ov?.pendingCacCount ??
        cc?.pendingVendorKycCount ??
        state.vendors.filter((v) => v.verificationStatus !== 'Approved').length,
      totalVendors: ov?.totalVendors ?? state.vendors.length,
      approvedVendorsCount:
        ov?.approvedVendorsCount ?? state.vendors.filter((v) => v.verificationStatus === 'Approved').length,
      pendingApprovalsCount: ov?.pendingApprovalsCount ?? cc?.pendingApprovalsCount ?? 0,
      totalCustomers: ov?.totalCustomers ?? 0,
      verifiedNinCount: ov?.verifiedNinCount ?? 0,
      restrictedCustomersCount: ov?.restrictedCustomersCount ?? 0,
      openInvestigationsCount: ov?.openInvestigationsCount ?? 0,
      manualCameraRequestsCount: ov?.manualCameraRequestsCount ?? 0,
      activeListings: ov?.activeListings ?? state.listings.filter((l) => l.status === 'Active').length,
      activeCampaignsCount: ov?.activeCampaignsCount ?? 0,
    };
  }, [commandCentre, overviewData, state]);

  const approvalsList = useMemo(() => {
    const raw = commandCentre?.approvals || [];
    if (isExecutive || readOnlyAuditor) return raw;
    return raw.filter((a) => accessibleDepartments.includes(a.department));
  }, [commandCentre, isExecutive, readOnlyAuditor, accessibleDepartments]);

  const pendingApprovals = useMemo(
    () => approvalsList.filter((a) => a.status === 'pending'),
    [approvalsList]
  );

  const filteredApprovals = useMemo(() => {
    if (approvalStatusFilter === 'all') return approvalsList;
    return approvalsList.filter((a) => a.status === approvalStatusFilter);
  }, [approvalsList, approvalStatusFilter]);

  const handleDecideApproval = async (
    approvalId: string,
    decision: 'approved' | 'rejected',
    note: string
  ) => {
    if (readOnlyAuditor) return;
    setIsDecidingApproval(true);
    setStatusBanner(null);
    const res = await decideMakerCheckerApprovalApi(approvalId, { decision, decisionNote: note });
    setIsDecidingApproval(false);
    if (!res.ok) {
      setStatusBanner({
        tone: 'error',
        text: res.error || 'Could not process Checker decision.',
      });
      return;
    }
    setSelectedApproval(null);
    setStatusBanner({
      tone: 'info',
      text: `Request ${approvalId} ${decision === 'approved' ? 'approved and executed' : 'rejected'} cleanly.`,
    });
    await refreshAll();
  };

  const canApproveSelected = useMemo(() => {
    if (!selectedApproval || !staffProfile || readOnlyAuditor) return false;
    if (isSuperAdminOrOwner(staffProfile)) return true;
    return hasStaffPermission(staffProfile, selectedApproval.department, 'approve');
  }, [selectedApproval, staffProfile, readOnlyAuditor]);

  const roleBadgeLabel = useMemo(() => {
    if (!staffProfile) return 'Unauthorized';
    if (staffProfile.hierarchyRole === 'platform_owner') return 'Platform Owner';
    const preset = inferRolePresetFromProfile(staffProfile);
    return ADMIN_ROLE_PRESETS[preset]?.label || 'Staff';
  }, [staffProfile]);

  const lastUpdatedLabel = useMemo(() => {
    if (!overviewData?.computedAt) return null;
    try {
      return new Intl.DateTimeFormat('en-NG', {
        timeZone: 'Africa/Lagos',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(overviewData.computedAt));
    } catch {
      return null;
    }
  }, [overviewData?.computedAt]);

  // Fail-Closed Gate UI when no valid staff profile exists
  if (!hasValidProfile) {
    return (
      <div className="min-h-[60vh] bg-[#FAF9FC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#FED7D7] p-6 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-base font-semibold text-[#211B2B]">
            Staff Authorization Profile Required
          </h1>
          <p className="text-xs text-[#716B7B]">
            Your session does not carry an active UrPlug governance profile. Access to the Admin Control Centre fails closed by default.
          </p>
          <button
            type="button"
            onClick={onExitAdmin}
            className="px-4 py-2 rounded-xl bg-[#211B2B] text-white text-xs font-semibold"
          >
            Return to Marketplace
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9FC]">
      <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row min-h-screen">
        {/* Desktop Governance Sidebar */}
        <aside
          aria-label="Admin workspace navigation"
          className="hidden lg:flex lg:w-[272px] lg:shrink-0 flex-col bg-white border-r border-[#EAE6F0] min-h-screen sticky top-0 h-screen overflow-y-auto p-4 justify-between"
        >
          <div className="space-y-4">
            <div className="px-2 pt-1 pb-3 border-b border-[#EAE6F0] space-y-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#211B2B] text-white flex items-center justify-center text-xs font-bold tracking-tight shrink-0">
                  U
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#211B2B] truncate">
                    UrPlug Admin
                  </div>
                  <div className="text-[10px] font-medium text-[#716B7B] truncate">
                    Control Centre
                  </div>
                </div>
              </div>
              <div className="pt-1">
                <div className="text-sm font-semibold text-[#211B2B] truncate">
                  {staffProfile?.fullName || adminName}
                </div>
                <div className="text-[11px] text-[#716B7B] truncate">
                  {roleBadgeLabel}
                  {staffProfile?.email ? ` · ${staffProfile.email}` : ''}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#716B7B]">
                Control Groups ({allowedGroups.length})
              </div>
              {allowedGroups.map((grp) => {
                const isActiveGrp = activeGroup === grp.id;
                const badgeCount =
                  grp.id === 'system_governance'
                    ? pendingApprovals.length
                    : grp.id === 'trust_safety'
                    ? effectiveKpis.pendingCacCount + effectiveKpis.activeDisputesCount
                    : 0;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    data-testid={`admin-group-${grp.id}`}
                    onClick={() => selectGroup(grp.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left ${
                      isActiveGrp
                        ? 'bg-[#F5F0FF] text-[#30102F] border border-[#D0BCFC]'
                        : 'text-[#4A4356] hover:bg-[#FAF9FC] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-[#A981FF]">{grp.icon}</span>
                      <span className="truncate">{grp.label}</span>
                    </span>
                    {badgeCount > 0 && (
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-[#7E4EF2] shrink-0">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[#EAE6F0] space-y-2 mt-4">
            {onOpenPolicyCentre && (
              <button
                type="button"
                onClick={() => onOpenPolicyCentre('about-urplug')}
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#211B2B] flex items-center gap-2"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#A981FF]" />
                Public Policy Reader
              </button>
            )}
            <button
              type="button"
              onClick={onExitAdmin}
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white hover:bg-[#FFF5F5] hover:border-[#FED7D7] text-xs font-medium text-[#716B7B] hover:text-[#C53030] flex items-center gap-2"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out Admin
            </button>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {mobileNavOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex"
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation menu"
            data-testid="admin-mobile-drawer"
          >
            <div
              className="fixed inset-0 bg-[#211B2B]/45 backdrop-blur-[1px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <div className="relative z-10 w-[86vw] max-w-xs bg-white h-full shadow-2xl border-r border-[#EAE6F0] flex flex-col justify-between overflow-y-auto p-4">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#EAE6F0]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#211B2B] text-white flex items-center justify-center text-xs font-bold shrink-0">
                      U
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold uppercase tracking-[0.12em] text-[#211B2B] truncate">
                        UrPlug Admin
                      </div>
                      <div className="text-[11px] font-medium text-[#7E4EF2] truncate">
                        {roleBadgeLabel}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="admin-mobile-drawer-close"
                    aria-label="Close navigation menu"
                    onClick={() => setMobileNavOpen(false)}
                    className="p-2 rounded-lg border border-[#EAE6F0] text-[#4A4356] hover:bg-[#FAF9FC]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-1 text-[11px] text-[#716B7B] truncate">
                  {staffProfile?.fullName || adminName}
                  {staffProfile?.email ? ` · ${staffProfile.email}` : ''}
                </div>

                <nav aria-label="Mobile admin sections" className="space-y-1.5">
                  {allowedGroups.map((grp) => {
                    const isActiveGrp = activeGroup === grp.id;
                    const badgeCount =
                      grp.id === 'system_governance'
                        ? pendingApprovals.length
                        : grp.id === 'trust_safety'
                        ? effectiveKpis.pendingCacCount + effectiveKpis.activeDisputesCount
                        : 0;
                    return (
                      <div key={grp.id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            selectGroup(grp.id);
                            if (grp.sections.length <= 1) setMobileNavOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium text-left transition-colors ${
                            isActiveGrp
                              ? 'bg-[#F5F0FF] text-[#30102F] border border-[#D0BCFC]'
                              : 'text-[#4A4356] hover:bg-[#FAF9FC] border border-transparent'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="text-[#A981FF]">{grp.icon}</span>
                            <span className="truncate">{grp.label}</span>
                          </span>
                          {badgeCount > 0 && (
                            <span className="font-mono tabular-nums text-[11px] font-semibold text-[#7E4EF2] shrink-0">
                              {badgeCount}
                            </span>
                          )}
                        </button>
                        {isActiveGrp && grp.sections.length > 1 && (
                          <div className="pl-6 pr-1 space-y-1">
                            {grp.sections.map((sec) => {
                              const meta = SECTION_META[sec];
                              const isActiveSec = activeSection === sec;
                              return (
                                <button
                                  key={sec}
                                  type="button"
                                  onClick={() => {
                                    setActiveSection(sec);
                                    setMobileNavOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-[11px] font-medium text-left ${
                                    isActiveSec
                                      ? 'bg-[#211B2B] text-white'
                                      : 'text-[#4A4356] hover:bg-[#FAF9FC]'
                                  }`}
                                >
                                  <span className="truncate">{meta.label}</span>
                                  {sec === 'approvals' && pendingApprovals.length > 0 && (
                                    <span className="font-mono tabular-nums text-[10px]">
                                      {pendingApprovals.length}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </nav>
              </div>

              <div className="pt-4 mt-4 border-t border-[#EAE6F0] space-y-2">
                {onOpenPolicyCentre && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onOpenPolicyCentre('about-urplug');
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-xs font-medium text-[#211B2B] flex items-center gap-2"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#A981FF]" />
                    Public Policy Reader
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onExitAdmin();
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-xs font-medium text-[#C53030] flex items-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out Admin
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="bg-white border-b border-[#EAE6F0] px-4 sm:px-6 py-3 flex items-center justify-between gap-2 sticky top-0 z-30">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                data-testid="admin-mobile-drawer-toggle"
                aria-label="Open admin navigation menu"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] hover:border-[#A981FF] shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="text-[11px] text-[#716B7B] flex items-center gap-1 min-w-0">
                  <span className="hidden sm:inline shrink-0">UrPlug Admin</span>
                  <ChevronRight className="w-3 h-3 hidden sm:inline shrink-0" />
                  <span className="truncate">
                    {allowedGroups.find((g) => g.id === activeGroup)?.shortLabel || 'Control Centre'}
                  </span>
                  <ChevronRight className="w-3 h-3 shrink-0" />
                  <span className="font-medium text-[#211B2B] truncate">
                    {SECTION_META[activeSection]?.label || activeSection}
                  </span>
                </div>
                <h1 className="text-base sm:text-lg font-semibold text-[#211B2B] leading-tight truncate">
                  {SECTION_META[activeSection]?.label || activeSection}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] text-[11px] text-[#4A4356] font-medium">
                <Clock className="w-3 h-3 text-[#7E4EF2] shrink-0" />
                <span>{overviewData?.timezone || 'Africa/Lagos'}</span>
                {lastUpdatedLabel && (
                  <span className="text-[#716B7B] font-mono tabular-nums">
                    · {lastUpdatedLabel}
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Refresh admin telemetry"
                onClick={() => void refreshAll()}
                disabled={loadingTelemetry}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-xs font-medium text-[#211B2B] inline-flex items-center gap-1.5 min-h-[36px]"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#A981FF] ${loadingTelemetry ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                aria-label="Exit admin workspace"
                onClick={onExitAdmin}
                className="lg:hidden px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-xs font-medium text-[#716B7B] inline-flex items-center gap-1.5 min-h-[36px]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Exit</span>
              </button>
            </div>
          </header>

          {/* Active Group Sub-Section Tabs (Shown whenever active group has multiple sub-modules) */}
          {(() => {
            const currentGroup = allowedGroups.find((g) => g.id === activeGroup);
            if (!currentGroup || currentGroup.sections.length <= 1) return null;
            return (
              <div
                aria-label={`${currentGroup.label} subsections`}
                className="bg-[#FAF9FC] border-b border-[#EAE6F0] px-4 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto"
              >
                {currentGroup.sections.map((sec) => {
                  const meta = SECTION_META[sec];
                  const isActiveSec = activeSection === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      data-testid={`admin-subtab-${sec}`}
                      onClick={() => setActiveSection(sec)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors ${
                        isActiveSec
                          ? 'bg-white border-[#A981FF] text-[#30102F] shadow-2xs'
                          : 'bg-transparent border-transparent text-[#4A4356] hover:bg-white hover:border-[#EAE6F0]'
                      }`}
                    >
                      <span className="text-[#A981FF]">{meta.icon}</span>
                      <span>{meta.label}</span>
                      {sec === 'approvals' && pendingApprovals.length > 0 && (
                        <span className="font-mono text-[11px] font-semibold text-[#7E4EF2]">
                          ({pendingApprovals.length})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {/* Content Body */}
          <div className="p-4 sm:p-6 space-y-6">
            {readOnlyAuditor && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] flex items-center gap-2 font-medium"
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Read-Only Auditor Mode — All mutations, approvals, and raw PII, CAC file, or chat transcript reveals are disabled server- and UI-side.
                </span>
              </div>
            )}

            {statusBanner && (
              <div
                role="status"
                className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                  statusBanner.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : statusBanner.tone === 'warn'
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
                }`}
              >
                <span>{statusBanner.text}</span>
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  className="text-[11px] underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* SECTION 1: COMMAND CENTRE OVERVIEW */}
            {activeSection === 'overview' && (
              <div className="space-y-6">
                {/* Date Period Filter Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-[#EAE6F0] px-4 py-3">
                  <div>
                    <div className="text-xs font-semibold text-[#211B2B]">
                      Real-Time Marketplace Telemetry
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      Live figures computed directly from UrPlug database tables and Bachs settlement ledger.
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-label="Overview period filter"
                    className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0]"
                  >
                    {(
                      [
                        { id: 'today', label: 'Today' },
                        { id: '7d', label: '7d' },
                        { id: '30d', label: '30d' },
                        { id: 'all', label: 'All Time' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`overview-period-${opt.id}`}
                        aria-pressed={overviewPeriod === opt.id}
                        onClick={() => setOverviewPeriod(opt.id)}
                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                          overviewPeriod === opt.id
                            ? 'bg-[#A981FF] text-white'
                            : 'text-[#4A4356] hover:text-[#211B2B]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Expanded KPI Grid */}
                <section
                  aria-label="Marketplace key metrics"
                  className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3"
                >
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Customers</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {effectiveKpis.totalCustomers}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.verifiedNinCount} NIN verified
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Vendors</div>
                    <div className="text-lg font-semibold text-[#7E4EF2] mt-1 font-mono tabular-nums">
                      {effectiveKpis.approvedVendorsCount}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      Approved · {effectiveKpis.pendingCacCount} pending CAC
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Active Listings</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {effectiveKpis.activeListings}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.activeCampaignsCount} active deal{effectiveKpis.activeCampaignsCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Orders</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {effectiveKpis.ordersCount}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.activeOrdersCount} active · {effectiveKpis.completedOrdersCount} completed
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Held Volume</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {formatNaira(effectiveKpis.heldFundsNaira)}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5">
                      24h settlement hold
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Eligible Payouts</div>
                    <div className="text-lg font-semibold text-[#238653] mt-1 font-mono tabular-nums">
                      {formatNaira(effectiveKpis.eligiblePayoutsNaira)}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.eligiblePayoutsCount} vendor hold{effectiveKpis.eligiblePayoutsCount === 1 ? '' : 's'} ready
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Paid Volume</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {formatNaira(effectiveKpis.successfulPaymentsNaira || effectiveKpis.totalGmvNaira)}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.successfulPaymentsCount} verified payment{effectiveKpis.successfulPaymentsCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Processed Payouts</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {formatNaira(effectiveKpis.settledRevenueNaira)}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5">
                      Settled to vendors
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Platform Fee Revenue</div>
                    <div className="text-lg font-semibold text-[#7E4EF2] mt-1 font-mono tabular-nums">
                      {formatNaira(effectiveKpis.platformFeesNaira)}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5">
                      Excl. Bachs gateway fees
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Open Disputes</div>
                    <div className="text-lg font-semibold text-[#C53030] mt-1 font-mono tabular-nums">
                      {effectiveKpis.activeDisputesCount}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.openWarrantyClaims} warranty claim{effectiveKpis.openWarrantyClaims === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Fraud Investigations</div>
                    <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                      {effectiveKpis.openInvestigationsCount}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5 tabular-nums">
                      {effectiveKpis.manualCameraRequestsCount} camera review{effectiveKpis.manualCameraRequestsCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
                    <div className="text-[11px] font-medium text-[#716B7B]">Pending Approvals</div>
                    <div className="text-lg font-semibold text-[#7E4EF2] mt-1 font-mono tabular-nums">
                      {effectiveKpis.pendingApprovalsCount}
                    </div>
                    <div className="text-[10px] text-[#716B7B] mt-0.5">
                      Maker-Checker dual control
                    </div>
                  </div>
                </section>

                {/* Needs Attention Action Queue & System Health Telemetry */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Clickable Needs Attention Queue */}
                  <section className="lg:col-span-7 bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[#EAE6F0] flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                        Needs Attention ({overviewData?.needsAttention?.length || 0})
                      </h2>
                      <span className="text-[11px] text-[#716B7B]">
                        Click an alert to jump directly to the queue
                      </span>
                    </div>
                    {!overviewData?.needsAttention || overviewData.needsAttention.length === 0 ? (
                      <div className="p-5 text-xs text-[#238653] font-medium flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        No critical operational bottlenecks or unhandled queues right now.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EAE6F0]">
                        {overviewData.needsAttention.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            data-testid={`needs-attention-${item.id}`}
                            onClick={() =>
                              navigateToTarget(item.targetGroup, item.targetSection, item.targetSubTab)
                            }
                            className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#FAF9FC] transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#211B2B] flex items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    item.severity === 'high'
                                      ? 'bg-[#C53030]'
                                      : item.severity === 'medium'
                                      ? 'bg-[#D97706]'
                                      : 'bg-[#7E4EF2]'
                                  }`}
                                />
                                <span className="truncate">{item.title}</span>
                              </div>
                              <div className="text-[11px] text-[#716B7B] truncate mt-0.5">
                                {item.detail}
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#7E4EF2] shrink-0">
                              <span className="font-mono tabular-nums">{item.count}</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* System Health Panel */}
                  <section className="lg:col-span-5 bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                        <Cpu className="w-4 h-4 text-[#A981FF]" />
                        System Health &amp; Queues
                      </h2>
                      <span
                        className={`text-[11px] font-semibold ${
                          overviewData?.systemHealth?.dbOk !== false
                            ? 'text-[#238653]'
                            : 'text-[#C53030]'
                        }`}
                      >
                        {overviewData?.systemHealth?.dbOk !== false ? 'DB Healthy' : 'DB Degraded'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-[11px] text-[#716B7B]">Bachs Gateway</div>
                        <div className="font-semibold text-[#211B2B] mt-0.5 truncate">
                          {overviewData?.systemHealth?.bachsMode || 'Checking...'}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-[11px] text-[#716B7B]">Live WS Clients</div>
                        <div className="font-semibold text-[#211B2B] mt-0.5 font-mono tabular-nums">
                          {overviewData?.systemHealth?.websocketConnections ?? 0} connected
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-[11px] text-[#716B7B]">Job Queue</div>
                        <div className="font-semibold text-[#211B2B] mt-0.5 font-mono tabular-nums">
                          {overviewData?.systemHealth?.queuedJobsCount ?? 0} queued
                        </div>
                        <div className="text-[10px] text-[#716B7B] mt-0.5 font-mono tabular-nums">
                          {overviewData?.systemHealth?.deadLetterJobsCount ?? 0} dead-letter
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-[11px] text-[#716B7B]">Webhook Processing</div>
                        <div
                          className={`font-semibold mt-0.5 font-mono tabular-nums ${
                            (overviewData?.systemHealth?.actionableFailedWebhooksCount ?? 0) > 0
                              ? 'text-[#C53030]'
                              : 'text-[#238653]'
                          }`}
                        >
                          {overviewData?.systemHealth?.actionableFailedWebhooksCount ?? 0} errors
                        </div>
                        <div className="text-[10px] text-[#716B7B] mt-0.5 font-mono tabular-nums">
                          {overviewData?.systemHealth?.invalidSignatureWebhookCount ?? 0} invalid probes blocked
                        </div>
                      </div>
                    </div>
                  </section>
                </div>

                {/* Pending Maker-Checker Approvals Snapshot */}
                <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                        Pending Maker-Checker Sign-Offs ({pendingApprovals.length})
                      </h2>
                      <p className="text-xs text-[#716B7B] mt-0.5">
                        Dual-control enforcement: the Maker who initiated an action cannot approve it.
                      </p>
                    </div>
                    {allowedNavSections.includes('approvals') && (
                      <button
                        type="button"
                        onClick={() => navigateToTarget('system_governance', 'approvals')}
                        className="text-xs font-medium text-[#7E4EF2] hover:underline"
                      >
                        View full queue ({approvalsList.length})
                      </button>
                    )}
                  </div>
                  {pendingApprovals.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#716B7B]">
                      No pending Maker-Checker requests awaiting Checker sign-off.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                          <tr>
                            <th className="py-2.5 px-4 font-medium">Action</th>
                            <th className="py-2.5 px-4 font-medium">Maker</th>
                            <th className="py-2.5 px-4 font-medium">Amount</th>
                            <th className="py-2.5 px-4 font-medium">Reason</th>
                            <th className="py-2.5 px-4 font-medium text-right">Inspect</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EAE6F0]">
                          {pendingApprovals.slice(0, 6).map((item) => (
                            <tr key={item.id}>
                              <td className="py-2.5 px-4 font-medium text-[#211B2B]">
                                {item.actionType.replace(/_/g, ' ')}
                              </td>
                              <td className="py-2.5 px-4 text-[#211B2B]">{item.makerName}</td>
                              <td className="py-2.5 px-4 font-mono tabular-nums">
                                {item.amountNaira > 0 ? formatNaira(item.amountNaira) : 'Governance'}
                              </td>
                              <td className="py-2.5 px-4 text-[#4A4356] truncate max-w-xs">
                                {item.reason}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => setSelectedApproval(item)}
                                  className="px-3 py-1 rounded-lg bg-[#A981FF] text-white text-[11px] font-medium"
                                >
                                  Inspect Diff
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Primary Group Shortcuts */}
                <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  {allowedGroups
                    .filter((g) => g.id !== 'command_centre')
                    .map((grp) => (
                      <div
                        key={grp.id}
                        className="bg-white rounded-xl border border-[#EAE6F0] p-4 flex flex-col justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[#211B2B] flex items-center gap-2">
                            <span className="text-[#A981FF]">{grp.icon}</span>
                            <span>{grp.label}</span>
                          </div>
                          <p className="text-[#716B7B] mt-1 leading-relaxed">{grp.description}</p>
                        </div>
                        <div className="pt-2 border-t border-[#EAE6F0] flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#716B7B]">
                            {grp.sections.length} module{grp.sections.length > 1 ? 's' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => selectGroup(grp.id)}
                            className="font-medium text-[#7E4EF2] hover:underline"
                          >
                            Open →
                          </button>
                        </div>
                      </div>
                    ))}
                </section>
              </div>
            )}

            {activeSection === 'customers' && (
              <CustomersPanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
                onViewOrder={onViewOrder}
              />
            )}

            {activeSection === 'vendors' && (
              <DepartmentWorkspaces
                activeDepartment="vendor_marketplace"
                state={state}
                staffProfile={staffProfile}
                commandCentre={commandCentre}
                adminName={staffProfile?.fullName || adminName}
                onRefreshAll={refreshAll}
                onSendMessage={onSendMessage}
                onAdminUpdateDispute={onAdminUpdateDispute}
                onAdminResolveDispute={onAdminResolveDispute}
                onConfigureAdmin={onConfigureAdmin}
                onAdminUpdateFees={onAdminUpdateFees}
                onAdminUpdateDeliveryConfig={onAdminUpdateDeliveryConfig}
                onAdminSavePolicy={onAdminSavePolicy}
                onAdminOverrideDelivery={onAdminOverrideDelivery}
                onAdminVerifyVendor={onAdminVerifyVendor}
                onAdminModerateFlag={onAdminModerateFlag}
                onAdminUpdateWarrantyConfig={onAdminUpdateWarrantyConfig}
                onAdminUpdateWarrantyClaim={onAdminUpdateWarrantyClaim}
                onOpenPolicyCentre={onOpenPolicyCentre}
                onViewOrder={onViewOrder}
              />
            )}

            {activeSection === 'verifications' && (
              <VerificationsPanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
              />
            )}

            {activeSection === 'catalogue' && (
              <CataloguePanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
              />
            )}

            {activeSection === 'orders' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setOrdersTab('paginated')}
                    className={`px-3 py-1.5 rounded-lg border font-medium ${
                      ordersTab === 'paginated'
                        ? 'bg-[#A981FF] border-[#A981FF] text-white'
                        : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                    }`}
                  >
                    Paginated Orders Directory
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrdersTab('operations')}
                    className={`px-3 py-1.5 rounded-lg border font-medium ${
                      ordersTab === 'operations'
                        ? 'bg-[#A981FF] border-[#A981FF] text-white'
                        : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                    }`}
                  >
                    Fulfillment, PIN Overrides &amp; Reports
                  </button>
                </div>

                {ordersTab === 'paginated' ? (
                  <OrdersPanel onViewOrder={onViewOrder} />
                ) : (
                  <div className="space-y-6">
                    <PreorderGovernancePanel />
                    <DepartmentWorkspaces
                      activeDepartment="orders_operations"
                    state={state}
                    staffProfile={staffProfile}
                    commandCentre={commandCentre}
                    adminName={staffProfile?.fullName || adminName}
                    onRefreshAll={refreshAll}
                    onSendMessage={onSendMessage}
                    onAdminUpdateDispute={onAdminUpdateDispute}
                    onAdminResolveDispute={onAdminResolveDispute}
                    onConfigureAdmin={onConfigureAdmin}
                    onAdminUpdateFees={onAdminUpdateFees}
                    onAdminUpdateDeliveryConfig={onAdminUpdateDeliveryConfig}
                    onAdminSavePolicy={onAdminSavePolicy}
                    onAdminOverrideDelivery={onAdminOverrideDelivery}
                    onAdminVerifyVendor={onAdminVerifyVendor}
                    onAdminModerateFlag={onAdminModerateFlag}
                    onAdminUpdateWarrantyConfig={onAdminUpdateWarrantyConfig}
                    onAdminUpdateWarrantyClaim={onAdminUpdateWarrantyClaim}
                    onOpenPolicyCentre={onOpenPolicyCentre}
                    onViewOrder={onViewOrder}
                  />
                  </div>
                )}
              </div>
            )}

            {activeSection === 'disputes' && (
              <DepartmentWorkspaces
                activeDepartment="support_disputes"
                state={state}
                staffProfile={staffProfile}
                commandCentre={commandCentre}
                adminName={staffProfile?.fullName || adminName}
                onRefreshAll={refreshAll}
                onSendMessage={onSendMessage}
                onAdminUpdateDispute={onAdminUpdateDispute}
                onAdminResolveDispute={onAdminResolveDispute}
                onConfigureAdmin={onConfigureAdmin}
                onAdminUpdateFees={onAdminUpdateFees}
                onAdminUpdateDeliveryConfig={onAdminUpdateDeliveryConfig}
                onAdminSavePolicy={onAdminSavePolicy}
                onAdminOverrideDelivery={onAdminOverrideDelivery}
                onAdminVerifyVendor={onAdminVerifyVendor}
                onAdminModerateFlag={onAdminModerateFlag}
                onAdminUpdateWarrantyConfig={onAdminUpdateWarrantyConfig}
                onAdminUpdateWarrantyClaim={onAdminUpdateWarrantyClaim}
                onOpenPolicyCentre={onOpenPolicyCentre}
                onViewOrder={onViewOrder}
              />
            )}

            {activeSection === 'finance' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setFinanceTab('operations')}
                    className={`px-3 py-1.5 rounded-lg border font-medium ${
                      financeTab === 'operations'
                        ? 'bg-[#A981FF] border-[#A981FF] text-white'
                        : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                    }`}
                  >
                    Settlements, Refunds &amp; Fee Governance
                  </button>
                  <button
                    type="button"
                    onClick={() => setFinanceTab('ledger')}
                    className={`px-3 py-1.5 rounded-lg border font-medium ${
                      financeTab === 'ledger'
                        ? 'bg-[#A981FF] border-[#A981FF] text-white'
                        : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                    }`}
                  >
                    Double-Entry Ledger, Webhooks &amp; Reconcile
                  </button>
                </div>

                {financeTab === 'ledger' ? (
                  <FinanceLedgerWebhooksPanel
                    isReadOnly={readOnlyAuditor}
                    staffProfile={staffProfile}
                    onStatusBanner={setStatusBanner}
                    onRefreshGlobal={refreshAll}
                  />
                ) : (
                  <DepartmentWorkspaces
                    activeDepartment="finance_payments"
                    state={state}
                    staffProfile={staffProfile}
                    commandCentre={commandCentre}
                    adminName={staffProfile?.fullName || adminName}
                    onRefreshAll={refreshAll}
                    onSendMessage={onSendMessage}
                    onAdminUpdateDispute={onAdminUpdateDispute}
                    onAdminResolveDispute={onAdminResolveDispute}
                    onConfigureAdmin={onConfigureAdmin}
                    onAdminUpdateFees={onAdminUpdateFees}
                    onAdminUpdateDeliveryConfig={onAdminUpdateDeliveryConfig}
                    onAdminSavePolicy={onAdminSavePolicy}
                    onAdminOverrideDelivery={onAdminOverrideDelivery}
                    onAdminVerifyVendor={onAdminVerifyVendor}
                    onAdminModerateFlag={onAdminModerateFlag}
                    onAdminUpdateWarrantyConfig={onAdminUpdateWarrantyConfig}
                    onAdminUpdateWarrantyClaim={onAdminUpdateWarrantyClaim}
                    onOpenPolicyCentre={onOpenPolicyCentre}
                    onViewOrder={onViewOrder}
                  />
                )}
              </div>
            )}

            {activeSection === 'promotions' && (
              <PromotionsPanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
              />
            )}

            {activeSection === 'reviews' && (
              <ReviewsPanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
              />
            )}

            {activeSection === 'notifications' && (
              <NotificationsBirthdayPanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
              />
            )}

            {activeSection === 'legal_documents' && (
              <LegalDocumentsPanel
                isReadOnly={readOnlyAuditor}
                canPublishLegal={
                  isExecutive ||
                  staffProfile?.rolePreset === 'legal_content_admin' ||
                  hasStaffPermission(staffProfile, 'technical_platform', 'approve')
                }
                onStatusBanner={setStatusBanner}
              />
            )}

            {activeSection === 'editorial' && hasAdminSectionAccess(staffProfile, 'editorial') && (
              <AdminEditorialCmsPanel
                isReadOnly={readOnlyAuditor}
                onStatusBanner={setStatusBanner}
              />
            )}

            {activeSection === 'activity' && <ActivityMonitoringPanel />}

            {activeSection === 'investigations' && (
              <InvestigationsPanel
                isReadOnly={readOnlyAuditor}
                staffProfile={staffProfile}
                onStatusBanner={setStatusBanner}
                onRefreshGlobal={refreshAll}
              />
            )}

            {activeSection === 'staff' && (
              <StaffMatrixWorkspace
                staffProfiles={commandCentre?.staffProfiles || []}
                isReadOnly={readOnlyAuditor}
                thresholds={
                  commandCentre?.thresholds || {
                    settlementReleaseNaira: 100000,
                    refundNaira: 50000,
                    manualAdjustmentNaira: 1,
                    alwaysRequireForSettlement: true,
                    alwaysRequireFeeChanges: true,
                    alwaysRequireBankAccountChanges: true,
                    alwaysRequireRoleElevations: true,
                    alwaysRequireHighRiskVendorActions: true,
                    alwaysRequirePiiSensitiveReveal: false,
                    updatedBy: 'system',
                    updatedAt: new Date().toISOString(),
                  }
                }
                onCreateStaff={async (payload) => {
                  const res = await createStaffAccountApi(payload);
                  if (!res.ok) {
                    setStatusBanner({
                      tone: 'error',
                      text: res.error || 'Could not provision staff account.',
                    });
                    return;
                  }
                  setStatusBanner({
                    tone: 'info',
                    text: `Staff account ${payload.email} provisioned cleanly.`,
                  });
                  await refreshAll();
                }}
                onUpdateStaffRole={async (uid, payload) => {
                  const res = await updateStaffAccountApi(uid, payload);
                  if (!res.ok) {
                    setStatusBanner({
                      tone: 'error',
                      text: res.error || 'Could not update staff role.',
                    });
                    return;
                  }
                  setStatusBanner({
                    tone: res.data?.queuedForApproval ? 'warn' : 'info',
                    text: res.data?.queuedForApproval
                      ? `Role update queued for Maker-Checker review (${res.data.approval?.id}).`
                      : 'Staff role updated cleanly.',
                  });
                  await refreshAll();
                }}
                onToggleStaffActive={async (uid, nextActive) => {
                  const res = await updateStaffAccountApi(uid, {
                    isActive: nextActive,
                    reason: nextActive ? 'Reactivated staff access' : 'Suspended staff access',
                  });
                  if (!res.ok) {
                    setStatusBanner({
                      tone: 'error',
                      text: res.error || 'Could not update staff account status.',
                    });
                    return;
                  }
                  await refreshAll();
                }}
                onRevokeSessions={async (uid) => {
                  const res = await revokeStaffSessionsApi(uid, 'Manual emergency session revocation');
                  if (!res.ok) {
                    setStatusBanner({
                      tone: 'error',
                      text: res.error || 'Could not revoke sessions.',
                    });
                    return;
                  }
                  setStatusBanner({
                    tone: 'info',
                    text: 'Active sessions revoked immediately for selected staff user.',
                  });
                  await refreshAll();
                }}
                onSaveThresholds={async (next) => {
                  const res = await updateMakerCheckerThresholdsApi(next);
                  if (!res.ok) {
                    setStatusBanner({
                      tone: 'error',
                      text: res.error || 'Could not save Maker-Checker thresholds.',
                    });
                    return;
                  }
                  await refreshAll();
                }}
              />
            )}

            {activeSection === 'approvals' && (
              <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                      Platform Maker-Checker Queue
                    </h2>
                    <p className="text-xs text-[#716B7B] mt-0.5">
                      Dual-control enforcement: the Maker who submitted a request can never approve it.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setApprovalStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-lg capitalize font-medium border ${
                          approvalStatusFilter === st
                            ? 'bg-[#A981FF] border-[#A981FF] text-white'
                            : 'bg-[#FAF9FC] border-[#EAE6F0] text-[#4A4356]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredApprovals.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#716B7B]">
                    No {approvalStatusFilter === 'all' ? '' : approvalStatusFilter} Maker-Checker requests in your scope.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                        <tr>
                          <th className="py-3 px-4 font-medium">Request / Action</th>
                          <th className="py-3 px-4 font-medium">Department</th>
                          <th className="py-3 px-4 font-medium">Maker</th>
                          <th className="py-3 px-4 font-medium">Exposure</th>
                          <th className="py-3 px-4 font-medium">Status</th>
                          <th className="py-3 px-4 font-medium">Submitted</th>
                          <th className="py-3 px-4 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAE6F0]">
                        {filteredApprovals.map((item) => (
                          <tr key={item.id} className="hover:bg-[#FAF9FC]">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[#211B2B]">
                                {item.actionType.replace(/_/g, ' ')}
                              </div>
                              <div className="text-[11px] text-[#716B7B] font-mono">
                                {item.targetType}: {item.targetId}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-[#4A4356]">
                              {DEPARTMENT_LABELS[item.department]?.shortLabel || item.department}
                            </td>
                            <td className="py-3 px-4 text-[#211B2B]">
                              <div>{item.makerName}</div>
                              <div className="text-[11px] text-[#716B7B]">{item.makerRole}</div>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-[#211B2B]">
                              {item.amountNaira > 0 ? formatNaira(item.amountNaira) : 'Governance'}
                            </td>
                            <td className="py-3 px-4 capitalize font-medium">
                              {item.status === 'pending' ? (
                                <span className="text-[#D97706] inline-flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5" /> Pending
                                </span>
                              ) : item.status === 'approved' ? (
                                <span className="text-[#16A34A] inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                                </span>
                              ) : (
                                <span className="text-[#DC2626]">{item.status}</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-[11px] text-[#716B7B] tabular-nums">
                              {new Date(item.createdAt).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedApproval(item)}
                                className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] hover:bg-[#A981FF] hover:text-white text-[#30102F] text-[11px] font-medium transition-colors whitespace-nowrap"
                              >
                                Inspect Diff
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {activeSection === 'tech_policies' && (
              <DepartmentWorkspaces
                activeDepartment="technical_platform"
                state={state}
                staffProfile={staffProfile}
                commandCentre={commandCentre}
                adminName={staffProfile?.fullName || adminName}
                onRefreshAll={refreshAll}
                onSendMessage={onSendMessage}
                onAdminUpdateDispute={onAdminUpdateDispute}
                onAdminResolveDispute={onAdminResolveDispute}
                onConfigureAdmin={onConfigureAdmin}
                onAdminUpdateFees={onAdminUpdateFees}
                onAdminUpdateDeliveryConfig={onAdminUpdateDeliveryConfig}
                onAdminSavePolicy={onAdminSavePolicy}
                onAdminOverrideDelivery={onAdminOverrideDelivery}
                onAdminVerifyVendor={onAdminVerifyVendor}
                onAdminModerateFlag={onAdminModerateFlag}
                onAdminUpdateWarrantyConfig={onAdminUpdateWarrantyConfig}
                onAdminUpdateWarrantyClaim={onAdminUpdateWarrantyClaim}
                onOpenPolicyCentre={onOpenPolicyCentre}
                onViewOrder={onViewOrder}
              />
            )}
          </div>
        </div>
      </div>

      <ApprovalInspectionDrawer
        approval={selectedApproval}
        currentUserUid={currentUserUid}
        canApprove={canApproveSelected}
        isSubmitting={isDecidingApproval}
        onClose={() => setSelectedApproval(null)}
        onDecide={(id, decision, note) => void handleDecideApproval(id, decision, note)}
      />
    </div>
  );
};

export default AdminDashboard;
