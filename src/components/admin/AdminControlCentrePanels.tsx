import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  Bell,
  Cake,
  CheckCircle2,
  Eye,
  FileText,
  Landmark,
  Lock,
  MessageSquare,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  Tag,
  Truck,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  CustomiseRequestDto,
  CustomiseServiceDto,
  DeviceListing,
  Order,
  PayoutBatchDto,
  ReturnCaseDto,
  StarterPackDto,
  VendorReserveDto,
} from '../../types/marketplace';
import { formatNaira } from '../../utils/marketplace';
import {
  isSafePublicSocialHref,
  normalizeSocialAccountStatus,
  SocialAccountVerificationStatus,
} from '../../utils/socialVerification';
import {
  formatVariationAttributesSummary,
  getListingStartingPrice,
  getVariationAvailableStock,
  isBodyReplacedListing,
  isCustomisedListing,
} from '../../utils/productConfig';
import { formatCustomerConditionLabel } from '../../utils/deviceSpecs';
import { hasStaffPermission, StaffProfileDto } from '../../server/governance';
import {
  addInvestigationNoteApi,
  AdminCustomerSummary,
  AdminPromotionsResponse,
  adminResolveReturnCaseApi,
  AdminVerificationOverviewResponse,
  BirthdayDeliveryDto,
  BirthdayRewardCampaignDto,
  BirthdayTemplateDto,
  CampaignType,
  CatalogueModelDto,
  CatalogueModelRequestDto,
  createAdminReserveApi,
  createInvestigationCaseApi,
  createPlatformCampaignApi,
  decideAdminCatalogueRequestApi,
  decideVendorApplicationApi,
  decideVendorCacApi,
  fetchAdminActivityApi,
  fetchAdminCatalogueModelsApi,
  fetchAdminCatalogueRequestsApi,
  fetchAdminCustomerDetailApi,
  fetchAdminCustomersApi,
  fetchAdminCustomiseOverviewApi,
  fetchAdminFinanceLedgerApi,
  fetchAdminInvestigationsApi,
  fetchAdminListingsApi,
  fetchAdminOrdersApi,
  fetchAdminPayoutBatchesApi,
  fetchAdminPromotionsApi,
  fetchAdminReservesApi,
  fetchAdminReviewsApi,
  fetchAdminStarterPacksApi,
  fetchAdminVendorApplicationDetailApi,
  fetchAdminVendorApplicationsApi,
  fetchAdminVerificationOverviewApi,
  fetchAdminVerificationsApi,
  fetchAdminWebhooksApi,
  fetchBirthdayEngineSummaryApi,
  fetchInvestigationDetailApi,
  fetchReturnCasesApi,
  flagAdminCustomisedListingApi,
  getAuthSessionToken,
  inspectVendorCacDocApi,
  InvestigationCaseDto,
  mergeAdminCatalogueModelApi,
  moderateAdminCompatibilityLinkApi,
  moderateAdminStarterPackApi,
  moderateListingApi,
  moderatePromotionApi,
  moderateReviewApi,
  overrideAdminCampaignApi,
  PaginatedResult,
  reconcilePaymentReferenceApi,
  releaseAdminReserveApi,
  restrictCustomerAccountApi,
  retryBirthdayDeliveryApi,
  revealInvestigationMessagesApi,
  revealSensitiveNinApi,
  runAdminPayoutBatchApi,
  runBirthdayEngineApi,
  saveBirthdayRewardCampaignApi,
  saveBirthdayTemplateApi,
  sendAdminBroadcastApi,
  submitManualCacReviewApi,
  submitManualSocialReviewApi,
  updateAdminCatalogueModelApi,
  VendorApplicationDto,
  VendorOnboardingDocDto,
  verifyBachsConfigApi,
} from '../../utils/apiClient';

interface BasePanelProps {
  isReadOnly: boolean;
  staffProfile?: StaffProfileDto | null;
  onStatusBanner: (banner: { tone: 'info' | 'warn' | 'error'; text: string } | null) => void;
  onRefreshGlobal: () => Promise<void>;
}

const PaginationBar: React.FC<{
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (next: number) => void;
}> = ({ page, totalPages, total, onPageChange }) => (
  <div className="px-4 py-3 border-t border-[#EAE6F0] bg-[#FAF9FC] flex items-center justify-between text-xs text-[#716B7B]">
    <span className="tabular-nums">
      Page {page} of {totalPages} · {total} total record{total === 1 ? '' : 's'}
    </span>
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white disabled:opacity-40 text-[#211B2B]"
      >
        Previous
      </button>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white disabled:opacity-40 text-[#211B2B]"
      >
        Next
      </button>
    </div>
  </div>
);

/* ==================== 1. CUSTOMERS DIRECTORY & DOSSIER ==================== */

export const CustomersPanel: React.FC<BasePanelProps & { onViewOrder: (orderId: string) => void }> = ({
  isReadOnly,
  staffProfile,
  onStatusBanner,
  onRefreshGlobal,
  onViewOrder,
}) => {
  const [query, setQuery] = useState('');
  const [restrictionFilter, setRestrictionFilter] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<AdminCustomerSummary> | null>(null);
  const [loading, setLoading] = useState(false);

  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [dossier, setDossier] = useState<any>(null);
  const [revealReason, setRevealReason] = useState('');
  const [isRevealed, setIsRevealed] = useState(false);

  const [restrictStatus, setRestrictStatus] = useState<'active' | 'restricted' | 'suspended'>('restricted');
  const [restrictReason, setRestrictReason] = useState('');
  const [openCaseOnRestrict, setOpenCaseOnRestrict] = useState(true);
  const [submittingRestrict, setSubmittingRestrict] = useState(false);

  const canMutate =
    !isReadOnly &&
    (!staffProfile ||
      staffProfile.hierarchyRole === 'platform_owner' ||
      staffProfile.hierarchyRole === 'super_admin' ||
      hasStaffPermission(staffProfile, 'support_disputes', 'manage') ||
      hasStaffPermission(staffProfile, 'vendor_marketplace', 'manage'));

  const canRevealPii =
    !isReadOnly &&
    (!staffProfile ||
      staffProfile.hierarchyRole === 'platform_owner' ||
      staffProfile.hierarchyRole === 'super_admin' ||
      hasStaffPermission(staffProfile, 'support_disputes', 'viewSensitive'));

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    const res = await fetchAdminCustomersApi({
      q: query.trim() || undefined,
      restrictionStatus: restrictionFilter || undefined,
      page,
      pageSize: 15,
    });
    setLoading(false);
    if (res.ok && res.data) {
      setData(res.data);
    } else if (res.error) {
      onStatusBanner({ tone: 'error', text: res.error });
    }
  }, [query, restrictionFilter, page, onStatusBanner]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const loadDossier = useCallback(
    async (uid: string, reveal = false, reason = '') => {
      const res = await fetchAdminCustomerDetailApi(
        uid,
        reveal ? { reveal: true, reason } : undefined
      );
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not load customer dossier.' });
        return;
      }
      setSelectedUid(uid);
      setDossier(res.data);
      setIsRevealed(reveal);
      if (reveal) {
        onStatusBanner({
          tone: 'info',
          text: `Audited PII reveal recorded for customer ${uid}.`,
        });
      }
    },
    [onStatusBanner]
  );

  const handleRestrictSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUid || !canMutate) return;
    setSubmittingRestrict(true);
    try {
      const res = await restrictCustomerAccountApi(selectedUid, {
        status: restrictStatus,
        reason: restrictReason.trim(),
        openInvestigationCase: openCaseOnRestrict,
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Account status update failed.' });
        return;
      }
      setRestrictReason('');
      onStatusBanner({
        tone: 'info',
        text: `Customer account set to ${restrictStatus}.${
          res.data?.investigationCaseId ? ` Investigation Case opened.` : ''
        }`,
      });
      await Promise.all([loadCustomers(), loadDossier(selectedUid, false), onRefreshGlobal()]);
    } finally {
      setSubmittingRestrict(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#A981FF]" />
              Customer Directory &amp; Account Dossiers
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Emails and phone numbers are masked by default. Identity verification records and sensitive NIN details are segregated exclusively to the Verification Centre.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#716B7B] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setPage(1);
                  setQuery(e.target.value);
                }}
                placeholder="Search name, UID, state..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>
            <select
              aria-label="Filter by restriction status"
              value={restrictionFilter}
              onChange={(e) => {
                setPage(1);
                setRestrictionFilter(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="restricted">Restricted</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Customer</th>
                <th className="py-2.5 px-4 font-medium">Masked Contact</th>
                <th className="py-2.5 px-4 font-medium">Identity / NIN Status</th>
                <th className="py-2.5 px-4 font-medium">Birthday</th>
                <th className="py-2.5 px-4 font-medium">Account Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Dossier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6F0]">
              {(data?.items || []).map((c) => (
                <tr
                  key={c.uid}
                  className={`hover:bg-[#FAF9FC] ${selectedUid === c.uid ? 'bg-[#F5F0FF]/50' : ''}`}
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#211B2B]">
                      {c.name} {c.isDemo ? '· Demo' : ''}
                    </div>
                    <div className="text-[11px] font-mono text-[#716B7B]">
                      {c.uid} · {c.state}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#4A4356]">
                    <div>{c.email}</div>
                    <div>{c.phone || '—'}</div>
                  </td>
                  <td className="py-3 px-4 text-[11px]">
                    <div className="capitalize text-[#211B2B]">
                      NIN: {c.ninStatus ? c.ninStatus.replace(/_/g, ' ') : 'Not required (under threshold)'}
                    </div>
                    <div className="text-[#716B7B]">
                      {c.ninVerifiedAt ? 'Verified for high-value orders' : 'Conditional (threshold only)'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-[11px] text-[#4A4356] tabular-nums">
                    {c.birthDay && c.birthMonth
                      ? `${c.birthDay}/${c.birthMonth} (${c.birthdayOptIn ? 'Opted in' : 'Opted out'})`
                      : 'Not set'}
                  </td>
                  <td className="py-3 px-4 capitalize font-medium">
                    <span
                      className={
                        c.restrictionStatus === 'suspended'
                          ? 'text-[#C53030]'
                          : c.restrictionStatus === 'restricted'
                          ? 'text-[#D97706]'
                          : 'text-[#16A34A]'
                      }
                    >
                      {c.restrictionStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => void loadDossier(c.uid, false)}
                      className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] font-medium text-[#211B2B]"
                    >
                      Open Dossier
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && (!data || data.items.length === 0) && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#716B7B]">
                    No customer accounts match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {data && (
          <PaginationBar
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPageChange={setPage}
          />
        )}
      </section>

      {dossier?.customer && (
        <section className="bg-white rounded-xl border border-[#D0BCFC] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EAE6F0] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#211B2B]">
                Customer Dossier: {dossier.customer.name}
              </h3>
              <p className="text-[#716B7B] font-mono text-[11px] mt-0.5">
                {dossier.customer.uid} · Email: {dossier.customer.email} · Phone: {dossier.customer.phone || '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedUid(null);
                setDossier(null);
              }}
              className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] text-[#716B7B]"
            >
              Close Dossier
            </button>
          </div>

          {canRevealPii && !isRevealed && (
            <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={revealReason}
                onChange={(e) => setRevealReason(e.target.value)}
                placeholder="Mandatory audit reason (8+ chars) to unmask customer email/phone..."
                className="flex-1 min-w-[240px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
              />
              <button
                type="button"
                disabled={revealReason.trim().length < 8}
                onClick={() => void loadDossier(dossier.customer.uid, true, revealReason.trim())}
                className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold disabled:opacity-45 inline-flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5 text-[#D0BCFC]" />
                Reveal Masked Contact (Audited)
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="font-semibold text-[#211B2B] mb-1">
                Orders ({(dossier.orders || []).length})
              </div>
              {(dossier.orders || []).slice(0, 4).map((o: Order) => (
                <div key={o.id} className="flex items-center justify-between py-1 border-t border-[#EAE6F0] first:border-t-0">
                  <span className="font-mono">{o.orderNumber}</span>
                  <button
                    type="button"
                    onClick={() => onViewOrder(o.id)}
                    className="text-[#7E4EF2] font-medium hover:underline"
                  >
                    {formatNaira(o.totalAmount)}
                  </button>
                </div>
              ))}
              {(!dossier.orders || dossier.orders.length === 0) && (
                <div className="text-[#716B7B]">No orders placed yet.</div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="font-semibold text-[#211B2B] mb-1">
                Verification Attempts ({(dossier.verificationAttempts || []).length})
              </div>
              {(dossier.verificationAttempts || []).slice(0, 4).map((a: any) => (
                <div key={a.id} className="py-1 border-t border-[#EAE6F0] first:border-t-0">
                  <div className="font-medium text-[#211B2B]">
                    {a.verificationType} · {a.status}
                  </div>
                  <div className="text-[11px] text-[#716B7B]">
                    {a.provider} · {a.maskedIdentifier}
                  </div>
                </div>
              ))}
              {(!dossier.verificationAttempts || dossier.verificationAttempts.length === 0) && (
                <div className="text-[#716B7B]">No identity verification attempts recorded.</div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
              <div className="font-semibold text-[#211B2B] mb-1">
                Disputes &amp; Investigations ({(dossier.disputes || []).length} / {(dossier.investigations || []).length})
              </div>
              {(dossier.investigations || []).slice(0, 4).map((c: InvestigationCaseDto) => (
                <div key={c.id} className="py-1 border-t border-[#EAE6F0] first:border-t-0">
                  <div className="font-mono font-semibold text-[#7E4EF2]">{c.caseNumber}</div>
                  <div className="text-[#211B2B] truncate">{c.title}</div>
                </div>
              ))}
              {(!dossier.investigations || dossier.investigations.length === 0) && (
                <div className="text-[#716B7B]">No active investigation cases linked.</div>
              )}
            </div>
          </div>

          {canMutate && (
            <form
              onSubmit={handleRestrictSubmit}
              className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
            >
              <div className="font-semibold text-[#211B2B]">Account Restriction / Suspension Control</div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Target restriction status"
                  value={restrictStatus}
                  onChange={(e) => setRestrictStatus(e.target.value as any)}
                  className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  <option value="restricted">Restrict Messaging / Buying</option>
                  <option value="suspended">Suspend &amp; Revoke Sessions</option>
                  <option value="active">Restore Active Access</option>
                </select>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={restrictReason}
                  onChange={(e) => setRestrictReason(e.target.value)}
                  placeholder="Mandatory audit reason (6+ chars)..."
                  className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <label className="flex items-center gap-1.5 px-2 text-[#4A4356]">
                  <input
                    type="checkbox"
                    checked={openCaseOnRestrict}
                    onChange={(e) => setOpenCaseOnRestrict(e.target.checked)}
                    className="accent-[#A981FF]"
                  />
                  Auto-open Investigation Case
                </label>
                <button
                  type="submit"
                  disabled={submittingRestrict}
                  className="px-4 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold"
                >
                  {submittingRestrict ? 'Saving...' : 'Apply Status'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
};

/* ==================== 2. VERIFICATION CENTRE (APPS, MANUAL CAC/SOCIAL & RESTRICTED NIN) ==================== */

export const VerificationsPanel: React.FC<BasePanelProps> = ({
  isReadOnly,
  staffProfile,
  onStatusBanner,
  onRefreshGlobal,
}) => {
  const [subTab, setSubTab] = useState<'overview' | 'vendor_apps' | 'identity'>('vendor_apps');
  const [overview, setOverview] = useState<AdminVerificationOverviewResponse | null>(null);
  const [applications, setApplications] = useState<VendorApplicationDto[]>([]);
  const [appStatusFilter, setAppStatusFilter] = useState('');
  const [appSearch, setAppSearch] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [appDetail, setAppDetail] = useState<{
    application: VendorApplicationDto;
    manualRecords: Array<Record<string, any>>;
    documents: VendorOnboardingDocDto[];
    verificationEvents: Array<Record<string, any>>;
  } | null>(null);

  const [cacResult, setCacResult] = useState<'matched' | 'discrepancy' | 'not_found' | 'pending'>('matched');
  const [cacChecklist, setCacChecklist] = useState<Record<string, boolean>>({
    cacNumberChecked: false,
    businessNameMatched: false,
    entityStatusActive: false,
    cacTypeMatches: false,
  });
  const [cacDiscrepancies, setCacDiscrepancies] = useState('');
  const [cacNotes, setCacNotes] = useState('');

  const [legacySocialAudit, setLegacySocialAudit] = useState<{
    total: number;
    compliantTwoDistinct: number;
    legacySingleAccount: number;
    legacyDuplicatePlatform: number;
    legacyNoAccounts: number;
    approvedLegacyNonCompliant: number;
  } | null>(null);
  const [accountReviewDrafts, setAccountReviewDrafts] = useState<
    Record<string, { status: SocialAccountVerificationStatus; note: string }>
  >({});
  const [socialChecklist, setSocialChecklist] = useState<Record<string, boolean>>({
    linkAccessible: false,
    storeIdentityMatched: false,
    activeCommerceHistory: false,
    contactConsistency: false,
  });
  const [socialDiscrepancies, setSocialDiscrepancies] = useState('');
  const [socialNotes, setSocialNotes] = useState('');
  const [decisionNotes, setDecisionNotes] = useState('');
  const [appOperatingModelFilter, setAppOperatingModelFilter] = useState('');
  const [approveEnablePreorder, setApproveEnablePreorder] = useState(false);
  const [approveExposureCap, setApproveExposureCap] = useState('5000000');

  const [queueData, setQueueData] = useState<any>(null);
  const [notesByVendor, setNotesByVendor] = useState<Record<string, string>>({});
  const [inspectReasonByDoc, setInspectReasonByDoc] = useState<Record<string, string>>({});
  const [previewDoc, setPreviewDoc] = useState<{
    fileName: string;
    mimeType: string;
    objectUrl: string;
  } | null>(null);

  const [revealUid, setRevealUid] = useState<string | null>(null);
  const [revealReason, setRevealReason] = useState('');
  const [revealedNinResult, setRevealedNinResult] = useState<{
    uid: string;
    name: string;
    ninMasked: string;
    ninValue: string | null;
    ninVerifiedName: string | null;
    retentionExpiresAt: string | null;
  } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);

  const canDecideVendor =
    !isReadOnly &&
    (!staffProfile ||
      staffProfile.hierarchyRole === 'platform_owner' ||
      staffProfile.hierarchyRole === 'super_admin' ||
      hasStaffPermission(staffProfile, 'vendor_marketplace', 'approve') ||
      hasStaffPermission(staffProfile, 'vendor_marketplace', 'manage'));

  const canInspectDocs =
    !isReadOnly &&
    (!staffProfile ||
      staffProfile.hierarchyRole === 'platform_owner' ||
      staffProfile.hierarchyRole === 'super_admin' ||
      hasStaffPermission(staffProfile, 'vendor_marketplace', 'viewSensitive'));

  const loadAllVerificationData = useCallback(async () => {
    const [ovRes, appsRes, qRes] = await Promise.all([
      fetchAdminVerificationOverviewApi(),
      fetchAdminVendorApplicationsApi({
        status: appStatusFilter || undefined,
        operatingModel: appOperatingModelFilter || undefined,
        q: appSearch.trim() || undefined,
      }),
      fetchAdminVerificationsApi(),
    ]);
    if (ovRes.ok && ovRes.data) setOverview(ovRes.data);
    if (appsRes.ok && appsRes.data) {
      setApplications(appsRes.data.applications || []);
      setLegacySocialAudit(appsRes.data.legacySocialAudit || null);
    }
    if (qRes.ok && qRes.data) setQueueData(qRes.data);
  }, [appStatusFilter, appOperatingModelFilter, appSearch]);

  useEffect(() => {
    void loadAllVerificationData();
  }, [loadAllVerificationData]);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    };
  }, [previewDoc]);

  const loadApplicationDetail = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetchAdminVendorApplicationDetailApi(id);
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not load vendor application details.' });
        return;
      }
      setSelectedAppId(id);
      const nextApp = res.data.application;
      setApproveEnablePreorder(
        nextApp.operatingModel === 'preorder_only' || nextApp.operatingModel === 'hybrid'
      );
      const nextDrafts: Record<string, { status: SocialAccountVerificationStatus; note: string }> = {};
      (nextApp.socialLinks || []).forEach((link, idx) => {
        const key = link.id || `soc-legacy-${idx + 1}`;
        nextDrafts[key] = {
          status: normalizeSocialAccountStatus(
            link.verificationStatus ?? link.verifiedStatus,
            Boolean(link.verified)
          ),
          note: link.reviewNote || '',
        };
      });
      setAccountReviewDrafts(nextDrafts);
      setAppDetail({
        application: nextApp,
        manualRecords: res.data.manualRecords || [],
        documents: res.data.documents || [],
        verificationEvents: res.data.verificationEvents || [],
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveManualCac = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appDetail?.application || !canDecideVendor) return;
    setBusyId('manual-cac');
    try {
      const res = await submitManualCacReviewApi(appDetail.application.id, {
        verificationSource: 'https://search.cac.gov.ng/',
        result: cacResult,
        checklist: cacChecklist,
        discrepancies: cacDiscrepancies.trim() || undefined,
        notes: cacNotes.trim(),
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not save manual CAC verification.' });
        return;
      }
      setCacNotes('');
      onStatusBanner({ tone: 'info', text: 'Manual CAC registry check recorded.' });
      await Promise.all([loadApplicationDetail(appDetail.application.id), loadAllVerificationData()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveManualSocial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appDetail?.application || !canDecideVendor) return;
    setBusyId('manual-social');
    try {
      const accountReviews = (appDetail.application.socialLinks || []).map((link, idx) => {
        const key = link.id || `soc-legacy-${idx + 1}`;
        const draft = accountReviewDrafts[key];
        return {
          id: key,
          platform: link.platform,
          url: link.url,
          status: draft?.status || normalizeSocialAccountStatus(link.verificationStatus ?? link.verifiedStatus, Boolean(link.verified)),
          note: draft?.note?.trim() || undefined,
        };
      });
      const res = await submitManualSocialReviewApi(appDetail.application.id, {
        checklist: socialChecklist,
        discrepancies: socialDiscrepancies.trim() || undefined,
        notes: socialNotes.trim() || undefined,
        accountReviews,
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not save social media verification review.' });
        return;
      }
      setSocialNotes('');
      onStatusBanner({
        tone: 'info',
        text: res.data?.socialCompliance?.canApprove
          ? 'Both mandatory social media accounts are now verified.'
          : `Per-account social media check saved (${res.data?.socialCompliance?.verifiedDistinctCount ?? 0}/2 verified).`,
      });
      await Promise.all([loadApplicationDetail(appDetail.application.id), loadAllVerificationData()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleApplicationDecision = async (
    decision: 'under_review' | 'more_info_required' | 'approved' | 'not_approved' | 'suspended' | 'reopen'
  ) => {
    if (!appDetail?.application || !canDecideVendor) return;
    const notes =
      decisionNotes.trim() ||
      `Vendor application status set to ${decision.replace(/_/g, ' ')} after compliance review.`;
    setBusyId(`decision-${decision}`);
    try {
      const res = await decideVendorApplicationApi(appDetail.application.id, {
        decision,
        notes,
        ...(decision === 'approved'
          ? {
              enablePreorder: approveEnablePreorder,
              preorderMaxExposureNaira: Number(approveExposureCap) || 0,
            }
          : {}),
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Decision could not be recorded.' });
        return;
      }
      setDecisionNotes('');
      onStatusBanner({
        tone: 'info',
        text: `Vendor application moved to ${decision.replace(/_/g, ' ')}.`,
      });
      await Promise.all([
        loadApplicationDetail(appDetail.application.id),
        loadAllVerificationData(),
        onRefreshGlobal(),
      ]);
    } finally {
      setBusyId(null);
    }
  };

  const handleCacDecision = async (
    vendorId: string,
    decision: 'approved' | 'needs_info' | 'rejected'
  ) => {
    const notes =
      (notesByVendor[vendorId] || '').trim() ||
      `Compliance CAC verification marked ${decision.replace('_', ' ')}`;
    if (notes.length < 4) {
      onStatusBanner({ tone: 'error', text: 'Enter at least 4 characters in compliance notes.' });
      return;
    }
    setBusyId(vendorId);
    try {
      const res = await decideVendorCacApi(vendorId, { decision, notes });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'CAC decision failed.' });
        return;
      }
      onStatusBanner({
        tone: 'info',
        text: `Vendor CAC verification set to ${decision.replace('_', ' ')}.`,
      });
      await Promise.all([loadAllVerificationData(), onRefreshGlobal()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleInspectDocument = async (vendorId: string, doc: VendorOnboardingDocDto) => {
    const reason = (inspectReasonByDoc[doc.id] || '').trim();
    if (reason.length < 8) {
      onStatusBanner({
        tone: 'warn',
        text: 'Enter an 8+ character audit reason before inspecting private CAC files.',
      });
      return;
    }
    setBusyId(doc.id);
    try {
      const res = await inspectVendorCacDocApi(vendorId, doc.id, reason);
      if (!res.ok || !res.data?.document?.downloadPath) {
        onStatusBanner({ tone: 'error', text: res.error || 'Document inspection blocked.' });
        return;
      }
      const token = getAuthSessionToken();
      const fileResp = await fetch(res.data.document.downloadPath, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!fileResp.ok) {
        onStatusBanner({ tone: 'error', text: 'Failed to load binary file attachment.' });
        return;
      }
      const blob = await fileResp.blob();
      if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
      setPreviewDoc({
        fileName: doc.fileName,
        mimeType: blob.type,
        objectUrl: URL.createObjectURL(blob),
      });
      onStatusBanner({
        tone: 'info',
        text: `Audited CAC document view logged for ${doc.fileName}.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevealNin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revealUid) return;
    setBusyId(`reveal-${revealUid}`);
    try {
      const res = await revealSensitiveNinApi({
        uid: revealUid,
        reason: revealReason.trim(),
      });
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Sensitive NIN reveal blocked.' });
        return;
      }
      setRevealedNinResult({
        uid: res.data.uid,
        name: res.data.name,
        ninMasked: res.data.ninMasked,
        ninValue: res.data.ninValue,
        ninVerifiedName: res.data.ninVerifiedName,
        retentionExpiresAt: res.data.retentionExpiresAt,
      });
      setRevealReason('');
      onStatusBanner({
        tone: 'warn',
        text: `Sensitive NIN reveal logged to immutable audit trail for ${res.data.uid}.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Verification Centre Header & Navigation */}
      <section className="bg-white rounded-xl border border-[#EAE6F0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'vendor_apps', label: `Vendor Applications (${applications.length})` },
              { id: 'overview', label: 'Verification Overview & Providers' },
              { id: 'identity', label: 'Identity Checks & Restricted NIN Reveal' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg border font-medium ${
                subTab === tab.id
                  ? 'bg-[#A981FF] border-[#A981FF] text-white'
                  : 'bg-[#FAF9FC] border-[#EAE6F0] text-[#4A4356]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadAllVerificationData()}
          className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B] inline-flex items-center gap-1"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#A981FF]" />
          Sync Queue
        </button>
      </section>

      {previewDoc && (
        <section className="bg-white rounded-xl border border-[#D0BCFC] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-[#211B2B]">
              Secure Document Preview: {previewDoc.fileName}
            </div>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(previewDoc.objectUrl);
                setPreviewDoc(null);
              }}
              className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] text-[#716B7B]"
            >
              Close Preview
            </button>
          </div>
          {previewDoc.mimeType.startsWith('image/') ? (
            <img
              src={previewDoc.objectUrl}
              alt={previewDoc.fileName}
              className="max-h-96 rounded-lg border border-[#EAE6F0]"
            />
          ) : (
            <iframe
              title={previewDoc.fileName}
              src={previewDoc.objectUrl}
              className="w-full h-96 rounded-lg border border-[#EAE6F0]"
            />
          )}
        </section>
      )}

      {subTab === 'overview' && overview && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
              <div className="text-[11px] text-[#716B7B]">Customer Signups (7d)</div>
              <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                {overview.kpis.totalCustomerSignups} ({overview.kpis.newSignups7d})
              </div>
            </div>
            <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
              <div className="text-[11px] text-[#716B7B]">Vendor Applications</div>
              <div className="text-lg font-semibold text-[#7E4EF2] mt-1 font-mono tabular-nums">
                {overview.kpis.totalVendorApplications}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
              <div className="text-[11px] text-[#716B7B]">Pending Identity Reviews</div>
              <div className="text-lg font-semibold text-[#D97706] mt-1 font-mono tabular-nums">
                {overview.kpis.pendingIdentityReviews}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-[#EAE6F0] p-4">
              <div className="text-[11px] text-[#716B7B]">Manual Reviews Logged</div>
              <div className="text-lg font-semibold text-[#211B2B] mt-1 font-mono tabular-nums">
                {overview.kpis.recentManualReviewsCount}
              </div>
            </div>
          </div>

          <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Identity Verification Provider Readiness (Retention: {overview.providerReadiness.retentionDays} days)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
                <div className="font-semibold text-[#211B2B]">NIN Provider</div>
                <div>{overview.providerReadiness.nin.provider} · {overview.providerReadiness.nin.mode}</div>
                <div className={overview.providerReadiness.nin.configured ? 'text-[#238653]' : 'text-[#C53030]'}>
                  {overview.providerReadiness.nin.configured
                    ? 'Configured'
                    : `Not configured (${overview.providerReadiness.nin.missingFields.join(', ')})`}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
                <div className="font-semibold text-[#211B2B]">Vendor Onboarding Verification</div>
                <div>{overview.providerReadiness.liveness.provider} · {overview.providerReadiness.liveness.mode}</div>
                <div className={overview.providerReadiness.liveness.configured ? 'text-[#238653]' : 'text-[#C53030]'}>
                  {overview.providerReadiness.liveness.configured
                    ? 'Configured'
                    : `Not configured (${overview.providerReadiness.liveness.missingFields.join(', ')})`}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
                <div className="font-semibold text-[#211B2B]">Optional Face Match</div>
                <div>{overview.providerReadiness.faceMatch.provider}</div>
                <div className="text-[#716B7B]">
                  {overview.providerReadiness.faceMatch.enabled
                    ? overview.providerReadiness.faceMatch.configured
                      ? 'Enabled & Configured'
                      : 'Enabled but missing credentials'
                    : 'Disabled by compliance policy'}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {subTab === 'vendor_apps' && (
        <div className="space-y-6">
          <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6F0] pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                  Vendor Applications Queue (Manual CAC &amp; Social Review)
                </h2>
                <p className="text-[#716B7B] mt-0.5">
                  UrPlug verifies CAC manually via the official CAC Public Search portal (https://search.cac.gov.ng/) and inspects vendor social links privately.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={appSearch}
                  onChange={(e) => setAppSearch(e.target.value)}
                  placeholder="Search business, store, CAC..."
                  className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                />
                <select
                  aria-label="Filter vendor applications by status"
                  value={appStatusFilter}
                  onChange={(e) => setAppStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  <option value="">All Statuses</option>
                  <option value="submitted">Submitted</option>
                  <option value="under_review">Under Review</option>
                  <option value="more_info_required">More Info Required</option>
                  <option value="approved">Approved</option>
                  <option value="not_approved">Not Approved</option>
                  <option value="suspended">Suspended</option>
                </select>
                <select
                  aria-label="Filter vendor applications by operating model"
                  value={appOperatingModelFilter}
                  onChange={(e) => setAppOperatingModelFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  <option value="">All Models</option>
                  <option value="available_for_delivery">Ready for Delivery</option>
                  <option value="preorder_only">Pre-order / Sourcing</option>
                  <option value="hybrid">Hybrid (Both)</option>
                </select>
              </div>
            </div>

            {legacySocialAudit && (
              <div
                data-testid="legacy-social-audit-banner"
                className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#24212B]">
                  <span className="font-semibold">Social Verification Audit:</span>
                  <span>{legacySocialAudit.compliantTwoDistinct} two-platform compliant</span>
                  <span>{legacySocialAudit.legacySingleAccount} single-account legacy</span>
                  <span>{legacySocialAudit.legacyDuplicatePlatform} duplicate-platform legacy</span>
                  <span>{legacySocialAudit.legacyNoAccounts} no-account legacy</span>
                </div>
                {legacySocialAudit.approvedLegacyNonCompliant > 0 && (
                  <span className="text-[#92400E] font-medium">
                    {legacySocialAudit.approvedLegacyNonCompliant} existing approved record(s) preserved (not auto-suspended)
                  </span>
                )}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Business &amp; Store</th>
                    <th className="py-2.5 px-3 font-medium">CAC</th>
                    <th className="py-2.5 px-3 font-medium">Applicant</th>
                    <th className="py-2.5 px-3 font-medium">Manual Checks</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6F0]">
                  {applications.map((app) => (
                    <tr
                      key={app.id}
                      className={`hover:bg-[#FAF9FC] ${selectedAppId === app.id ? 'bg-[#F5F0FF]/50' : ''}`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[#211B2B]">{app.registeredBusinessName}</div>
                        <div className="text-[11px] text-[#716B7B]">
                          Store: {app.storeName} · {app.city}, {app.state}
                          {app.country && app.country !== 'Nigeria' ? ` (${app.country})` : ''}
                        </div>
                        <div className="text-[10px] font-medium text-[#5B37B7] mt-0.5 capitalize">
                          {(app.operatingModel || 'available_for_delivery').replace(/_/g, ' ')}
                          {typeof app.internalInstagramHandlesCount === 'number' && app.internalInstagramHandlesCount > 0
                            ? ` · ${app.internalInstagramHandlesCount} private IG handle(s) on file`
                            : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {app.cacType}: {app.cacNumber}
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        <div className="text-[#211B2B]">{app.applicantFullName}</div>
                        <div className="text-[#716B7B]">{app.applicantPosition}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] capitalize">
                        <div>CAC: {(app.latestCacResult || 'pending').replace(/_/g, ' ')}</div>
                        <div className="text-[#716B7B]">
                          Social ({app.socialLinksCount ?? 0}): {(app.latestSocialResult || 'pending').replace(/_/g, ' ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 capitalize font-medium">
                        {app.status.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={busyId === app.id}
                          onClick={() => void loadApplicationDetail(app.id)}
                          className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] font-medium text-[#211B2B]"
                        >
                          Inspect Application
                        </button>
                      </td>
                    </tr>
                  ))}
                  {applications.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-[#716B7B]">
                        No vendor applications match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {appDetail?.application && (
            <section className="bg-white rounded-xl border border-[#D0BCFC] p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EAE6F0] pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#211B2B]">
                    Reviewing: {appDetail.application.registeredBusinessName} ({appDetail.application.storeName})
                  </h3>
                  <p className="text-[11px] text-[#716B7B] mt-0.5">
                    {appDetail.application.cacType} {appDetail.application.cacNumber} · {appDetail.application.city},{' '}
                    {appDetail.application.state} · Country: {appDetail.application.country || 'Nigeria'} · Model:{' '}
                    <span className="font-semibold text-[#5B37B7] capitalize">
                      {(appDetail.application.operatingModel || 'available_for_delivery').replace(/_/g, ' ')}
                    </span>{' '}
                    · Applicant: {appDetail.application.applicantFullName} (
                    {appDetail.application.applicantPosition}) · {appDetail.application.businessEmail}
                  </p>
                  {(appDetail.application.sourcingRegions?.length || appDetail.application.nigerianPartnerName) && (
                    <p className="text-[11px] text-[#4A4356] mt-0.5">
                      {appDetail.application.sourcingRegions?.length
                        ? `Sourcing regions: ${appDetail.application.sourcingRegions.join(', ')}`
                        : ''}
                      {appDetail.application.nigerianPartnerName
                        ? `${appDetail.application.sourcingRegions?.length ? ' · ' : ''}NG Partner: ${appDetail.application.nigerianPartnerName}`
                        : ''}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAppId(null);
                    setAppDetail(null);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] text-[#716B7B]"
                >
                  Close Review
                </button>
              </div>

              {/* Private Admin-Only Social Accounts (Never Shown Publicly) */}
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#211B2B]">
                    Social Media Verification Accounts (Admin Review Only — Never Shown Publicly)
                  </div>
                  {appDetail.application.socialCompliance && (
                    <span
                      data-testid="admin-social-compliance-status"
                      className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-lg border ${
                        appDetail.application.socialCompliance.canApprove
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                          : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                      }`}
                    >
                      {appDetail.application.socialCompliance.verifiedDistinctCount}/2 Distinct Platforms Verified
                    </span>
                  )}
                </div>
                {(appDetail.application.internalInstagramPrimary || appDetail.application.internalInstagramSecondary) && (
                  <div className="flex flex-wrap gap-2 text-[11px]" data-testid="admin-dossier-private-ig">
                    {appDetail.application.internalInstagramPrimary && (
                      <span className="px-3 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] font-mono text-[#30102F]">
                        IG #1 (Legacy Private): {appDetail.application.internalInstagramPrimary}
                      </span>
                    )}
                    {appDetail.application.internalInstagramSecondary && (
                      <span className="px-3 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] font-mono text-[#30102F]">
                        IG #2 (Legacy Private): {appDetail.application.internalInstagramSecondary}
                      </span>
                    )}
                  </div>
                )}
                {(appDetail.application.socialLinks || []).length === 0 ? (
                  <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#92400E]">
                    No social media accounts on file. Request updated information so the vendor provides two accounts on different platforms.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {(appDetail.application.socialLinks || []).map((link, idx) => {
                      const safeHref = isSafePublicSocialHref(link.url) ? link.url : null;
                      const status = normalizeSocialAccountStatus(
                        link.verificationStatus ?? link.verifiedStatus,
                        Boolean(link.verified)
                      );
                      return (
                        <div
                          key={link.id || `soc-${idx}`}
                          className="p-3 rounded-lg bg-white border border-[#EAE6F0] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#24212B]">{link.platform}</span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                                status === 'verified'
                                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                                  : status === 'unable_to_verify'
                                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#5B37B7]'
                              }`}
                            >
                              {status === 'verified'
                                ? 'Verified'
                                : status === 'unable_to_verify'
                                ? 'Unable to Verify'
                                : 'Pending'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#4A4356] break-all">
                            Handle: <span className="font-mono text-[#24212B]">{link.handle || link.url}</span>
                          </div>
                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-block text-[11px] text-[#5B37B7] font-medium hover:underline break-all"
                            >
                              Open public profile ↗
                            </a>
                          )}
                          {link.reviewNote && (
                            <div className="text-[11px] text-[#716B7B] pt-1 border-t border-[#F0ECF6]">
                              Internal note: {link.reviewNote}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {appDetail.application.websiteUrl && isSafePublicSocialHref(appDetail.application.websiteUrl) && (
                  <div>
                    <a
                      href={appDetail.application.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block px-3 py-1.5 rounded-lg bg-white border border-[#EAE6F0] text-[#211B2B] hover:underline"
                    >
                      Website: {appDetail.application.websiteUrl} ↗
                    </a>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Manual CAC Verification Form */}
                <form
                  onSubmit={handleSaveManualCac}
                  className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3"
                >
                  <div className="font-semibold text-[#211B2B]">
                    Manual CAC Registry Checklist
                  </div>
                  <p className="text-[11px] text-[#716B7B]">
                    Verify manually at{' '}
                    <a
                      href="https://search.cac.gov.ng/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#7E4EF2] underline"
                    >
                      https://search.cac.gov.ng/
                    </a>{' '}
                    (UrPlug does not fabricate automated CAC lookups).
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    {Object.entries({
                      cacNumberChecked: 'CAC Number Found',
                      businessNameMatched: 'Registered Name Matches',
                      entityStatusActive: 'CAC Status Active',
                      cacTypeMatches: 'CAC Type Matches',
                    }).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(cacChecklist[key])}
                          onChange={(e) =>
                            setCacChecklist((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="accent-[#A981FF]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <select
                    aria-label="Manual CAC verification result"
                    value={cacResult}
                    onChange={(e) => setCacResult(e.target.value as any)}
                    className="w-full px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  >
                    <option value="matched">CAC Matched &amp; Verified</option>
                    <option value="discrepancy">Discrepancy Found</option>
                    <option value="not_found">Not Found on CAC Portal</option>
                    <option value="pending">Pending Additional Check</option>
                  </select>
                  <input
                    type="text"
                    value={cacDiscrepancies}
                    onChange={(e) => setCacDiscrepancies(e.target.value)}
                    placeholder="Discrepancies (if any)..."
                    className="w-full px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <textarea
                    rows={2}
                    required
                    minLength={4}
                    value={cacNotes}
                    onChange={(e) => setCacNotes(e.target.value)}
                    placeholder="Manual CAC verification notes..."
                    className="w-full px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  {canDecideVendor && (
                    <button
                      type="submit"
                      disabled={busyId === 'manual-cac'}
                      className="px-3.5 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold"
                    >
                      Save Manual CAC Record
                    </button>
                  )}
                </form>

                {/* Per-Account Social Media Verification Form */}
                <form
                  onSubmit={(e) => void handleSaveManualSocial(e)}
                  className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3"
                >
                  <div className="font-semibold text-[#211B2B]">
                    Per-Account Social Media Verification
                  </div>
                  <p className="text-[11px] text-[#716B7B]">
                    Mark each submitted social account individually as Pending, Verified, or Unable to Verify. Both mandatory accounts on different platforms must be Verified before approval.
                  </p>

                  <div className="space-y-2.5">
                    {(appDetail.application.socialLinks || []).map((link, idx) => {
                      const key = link.id || `soc-legacy-${idx + 1}`;
                      const draft = accountReviewDrafts[key] || {
                        status: normalizeSocialAccountStatus(
                          link.verificationStatus ?? link.verifiedStatus,
                          Boolean(link.verified)
                        ),
                        note: link.reviewNote || '',
                      };
                      const safeHref = isSafePublicSocialHref(link.url) ? link.url : null;
                      return (
                        <div
                          key={key}
                          data-testid={`admin-social-account-row-${idx}`}
                          className="p-3 rounded-lg bg-white border border-[#EAE6F0] space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-semibold text-[#24212B]">{link.platform}</span>{' '}
                              <span className="font-mono text-[11px] text-[#4A4356]">
                                {link.handle || link.url}
                              </span>
                            </div>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] text-[#5B37B7] font-medium hover:underline"
                              >
                                View profile ↗
                              </a>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <select
                              aria-label={`Verification status for ${link.platform} account`}
                              data-testid={`admin-social-status-${idx}`}
                              value={draft.status}
                              onChange={(e) =>
                                setAccountReviewDrafts((prev) => ({
                                  ...prev,
                                  [key]: {
                                    ...draft,
                                    status: e.target.value as SocialAccountVerificationStatus,
                                  },
                                }))
                              }
                              className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[11px]"
                            >
                              <option value="pending">Pending</option>
                              <option value="verified">Verified</option>
                              <option value="unable_to_verify">Unable to Verify</option>
                            </select>
                            <input
                              type="text"
                              aria-label={`Internal review note for ${link.platform} account`}
                              value={draft.note}
                              onChange={(e) =>
                                setAccountReviewDrafts((prev) => ({
                                  ...prev,
                                  [key]: { ...draft, note: e.target.value },
                                }))
                              }
                              placeholder="Internal review note (private)..."
                              className="sm:col-span-7 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[11px]"
                            />
                          </div>
                        </div>
                      );
                    })}
                    {(appDetail.application.socialLinks || []).length === 0 && (
                      <div className="p-2.5 rounded-lg bg-white border border-[#FDE68A] text-[11px] text-[#92400E]">
                        No social accounts submitted yet.
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    {Object.entries({
                      linkAccessible: 'Link(s) Accessible',
                      storeIdentityMatched: 'Matches Store Name',
                      activeCommerceHistory: 'Active Posts / Commerce',
                      contactConsistency: 'Contact / City Matches',
                    }).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(socialChecklist[key])}
                          onChange={(e) =>
                            setSocialChecklist((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="accent-[#A981FF]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={socialDiscrepancies}
                    onChange={(e) => setSocialDiscrepancies(e.target.value)}
                    placeholder="Social discrepancies (if any)..."
                    className="w-full px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <textarea
                    rows={2}
                    value={socialNotes}
                    onChange={(e) => setSocialNotes(e.target.value)}
                    placeholder="Overall internal social review note (private)..."
                    className="w-full px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  {canDecideVendor && (
                    <button
                      type="submit"
                      data-testid="save-social-verification-btn"
                      disabled={busyId === 'manual-social' || (appDetail.application.socialLinks || []).length === 0}
                      className="px-3.5 py-1.5 rounded-lg bg-[#24212B] disabled:opacity-50 text-white font-semibold"
                    >
                      Save Social Verification
                    </button>
                  )}
                </form>
              </div>

              {canDecideVendor && (
                <div className="p-4 rounded-xl bg-[#F5F0FF]/50 border border-[#D0BCFC] space-y-3">
                  <div className="font-semibold text-[#211B2B]">
                    Application Compliance Decision ({appDetail.application.status.replace(/_/g, ' ')})
                  </div>
                  <input
                    type="text"
                    value={decisionNotes}
                    onChange={(e) => setDecisionNotes(e.target.value)}
                    placeholder="Decision note or instructions for vendor (4+ chars)..."
                    className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  {(appDetail.application.operatingModel === 'preorder_only' ||
                    appDetail.application.operatingModel === 'hybrid') && (
                    <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg bg-white border border-[#D0BCFC] text-[11px]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#30102F]">
                        <input
                          type="checkbox"
                          checked={approveEnablePreorder}
                          onChange={(e) => setApproveEnablePreorder(e.target.checked)}
                          className="accent-[#A981FF]"
                        />
                        Enable Pre-order / Sourcing capability on approval
                      </label>
                      {approveEnablePreorder && (
                        <label className="inline-flex items-center gap-1.5 text-[#4A4356]">
                          <span>Exposure cap (₦):</span>
                          <input
                            type="number"
                            min={0}
                            step={100000}
                            value={approveExposureCap}
                            onChange={(e) => setApproveExposureCap(e.target.value)}
                            className="w-28 px-2 py-1 rounded border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </label>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleApplicationDecision('under_review')}
                      className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                    >
                      Mark Under Review
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleApplicationDecision('more_info_required')}
                      className="px-3 py-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] font-medium text-[#92400E]"
                    >
                      Request More Info
                    </button>
                    {appDetail.application.socialCompliance && !appDetail.application.socialCompliance.canApprove && (
                      <div
                        data-testid="admin-approval-social-blocker"
                        className="w-full p-2.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#92400E] font-medium"
                      >
                        {appDetail.application.socialCompliance.blockerReason}
                      </div>
                    )}
                    <button
                      type="button"
                      data-testid="admin-approve-vendor-btn"
                      disabled={
                        Boolean(busyId) ||
                        Boolean(appDetail.application.socialCompliance && !appDetail.application.socialCompliance.canApprove)
                      }
                      title={
                        appDetail.application.socialCompliance && !appDetail.application.socialCompliance.canApprove
                          ? appDetail.application.socialCompliance.blockerReason || 'Both social accounts must be verified.'
                          : undefined
                      }
                      onClick={() => void handleApplicationDecision('approved')}
                      className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] disabled:bg-[#D0BCFC] disabled:text-[#30102F] disabled:opacity-100 disabled:cursor-not-allowed text-white font-semibold"
                    >
                      Approve Vendor Application
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleApplicationDecision('not_approved')}
                      className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                    >
                      Not Approved
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleApplicationDecision('suspended')}
                      className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-white text-[#C53030] font-medium"
                    >
                      Suspend Vendor
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleApplicationDecision('reopen')}
                      className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#4A4356] font-medium"
                    >
                      Reopen
                    </button>
                  </div>
                </div>
              )}

              {appDetail.manualRecords.length > 0 && (
                <div className="pt-2 border-t border-[#EAE6F0] space-y-1.5">
                  <div className="font-semibold text-[#211B2B]">Manual Review Audit History</div>
                  {appDetail.manualRecords.map((rec: any) => (
                    <div
                      key={rec.id}
                      className="p-2.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap justify-between gap-2 text-[11px]"
                    >
                      <span>
                        <strong className="uppercase">{rec.reviewType}</strong>: {rec.result} · {rec.notes}
                      </span>
                      <span className="text-[#716B7B]">{new Date(rec.createdAt).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Legacy / Uploaded KYC Compliance Docs Queue */}
          <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Uploaded CAC Compliance Documents Queue
            </h3>
            <div className="space-y-3">
              {(queueData?.vendorCacQueue || []).map((v: any) => (
                <div key={v.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#7E4EF2] mr-2">
                        {v.vendorNumber || v.id}
                      </span>
                      <strong className="text-[#211B2B]">{v.name}</strong>
                      <span className="ml-2 text-[#716B7B]">
                        CAC ({v.cacNumber || 'Pending'}): {(v.cacStatus || 'not_submitted').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <span className="font-semibold text-[#211B2B]">Store: {v.verificationStatus}</span>
                  </div>

                  {(v.documents || []).length > 0 && (
                    <div className="space-y-2">
                      {(v.documents as VendorOnboardingDocDto[]).map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3 rounded-lg bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-medium text-[#211B2B]">
                              {doc.docType.replace(/_/g, ' ')} · {doc.fileName}
                            </div>
                            <div className="text-[11px] text-[#716B7B]">
                              Review: {doc.reviewStatus} · {new Date(doc.createdAt).toLocaleString()}
                            </div>
                          </div>
                          {canInspectDocs && (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={inspectReasonByDoc[doc.id] || ''}
                                onChange={(e) =>
                                  setInspectReasonByDoc((prev) => ({ ...prev, [doc.id]: e.target.value }))
                                }
                                placeholder="Audit reason (8+ chars)"
                                className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                              />
                              <button
                                type="button"
                                disabled={busyId === doc.id}
                                onClick={() => void handleInspectDocument(v.id, doc)}
                                className="px-3 py-1 rounded-lg bg-[#211B2B] text-white font-medium inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3 text-[#D0BCFC]" />
                                Inspect File
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {canDecideVendor && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={notesByVendor[v.id] || ''}
                        onChange={(e) =>
                          setNotesByVendor((prev) => ({ ...prev, [v.id]: e.target.value }))
                        }
                        placeholder="Compliance review notes (4+ chars)..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                      />
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => void handleCacDecision(v.id, 'approved')}
                        className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                      >
                        Approve CAC
                      </button>
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => void handleCacDecision(v.id, 'needs_info')}
                        className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] font-medium"
                      >
                        Needs Info
                      </button>
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => void handleCacDecision(v.id, 'rejected')}
                        className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'identity' && (
        <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
          <div className="border-b border-[#EAE6F0] pb-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Identity Verification Queue &amp; Restricted Sensitive NIN Reveal
            </h3>
            <p className="text-[#716B7B] mt-0.5">
              NIN records are hidden by default. Masked NIN last-4 and full audited reveals are restricted solely to Identity Verification Officers and Super Admins with a written 10+ character audit justification.
            </p>
          </div>

          {revealedNinResult && (
            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-1">
              <div className="flex items-center justify-between">
                <strong className="text-[#92400E]">
                  Audited Sensitive NIN Reveal: {revealedNinResult.name} ({revealedNinResult.uid})
                </strong>
                <button
                  type="button"
                  onClick={() => setRevealedNinResult(null)}
                  className="text-[11px] underline text-[#92400E]"
                >
                  Clear Display
                </button>
              </div>
              <div className="font-mono text-[#211B2B]">
                NIN Value: {revealedNinResult.ninValue || `${revealedNinResult.ninMasked} (encrypted retention expired or not stored)`}
              </div>
              {revealedNinResult.ninVerifiedName && (
                <div className="text-[#4A4356]">Verified Name: {revealedNinResult.ninVerifiedName}</div>
              )}
            </div>
          )}

          {revealUid && (
            <form onSubmit={handleRevealNin} className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#D0BCFC] flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                minLength={10}
                value={revealReason}
                onChange={(e) => setRevealReason(e.target.value)}
                placeholder="Written audit justification (10+ characters)..."
                className="flex-1 min-w-[240px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
              />
              <button
                type="submit"
                disabled={revealReason.trim().length < 10 || busyId === `reveal-${revealUid}`}
                className="px-3.5 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold disabled:opacity-50"
              >
                Confirm Sensitive Reveal
              </button>
              <button
                type="button"
                onClick={() => {
                  setRevealUid(null);
                  setRevealReason('');
                }}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#716B7B]"
              >
                Cancel
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                <tr>
                  <th className="py-2 px-3 font-medium">Account</th>
                  {queueData?.canViewMaskedNin && (
                    <th className="py-2 px-3 font-medium">NIN Status</th>
                  )}
                  <th className="py-2 px-3 font-medium">Policy Basis</th>
                  <th className="py-2 px-3 font-medium">Account Status</th>
                  {queueData?.canRevealSensitiveNin && (
                    <th className="py-2 px-3 font-medium text-right">Restricted Access</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6F0]">
                {(queueData?.customerNinQueue || []).slice(0, 25).map((u: AdminCustomerSummary) => (
                  <tr key={u.uid}>
                    <td className="py-2 px-3">
                      <span className="font-medium text-[#211B2B]">{u.name}</span>{' '}
                      <span className="font-mono text-[11px] text-[#716B7B]">({u.uid})</span>
                    </td>
                    {queueData?.canViewMaskedNin && (
                      <td className="py-2 px-3 capitalize">
                        {u.ninStatus || 'Not required'} {u.ninLast4 ? `· ${u.ninLast4}` : ''}
                      </td>
                    )}
                    <td className="py-2 px-3 text-[#716B7B]">Conditional NIN threshold</td>
                    <td className="py-2 px-3 capitalize">{u.restrictionStatus || 'active'}</td>
                    {queueData?.canRevealSensitiveNin && (
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setRevealUid(u.uid)}
                          className="px-2.5 py-1 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F] font-medium"
                        >
                          Reveal NIN
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

/* ==================== 3. CATALOGUE MODERATION ==================== */

export const CataloguePanel: React.FC<BasePanelProps> = ({
  isReadOnly,
  staffProfile,
  onStatusBanner,
  onRefreshGlobal,
}) => {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [classificationFilter, setClassificationFilter] = useState<'all' | 'customised' | 'body_replaced' | 'grouped'>('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<DeviceListing> | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedVariantIds, setExpandedVariantIds] = useState<Record<string, boolean>>({});
  const [expandedAuditIds, setExpandedAuditIds] = useState<Record<string, boolean>>({});

  const [customiseOverview, setCustomiseOverview] = useState<{
    listings: DeviceListing[];
    services: CustomiseServiceDto[];
    requests: CustomiseRequestDto[];
  } | null>(null);
  const [compatLinkIdDraft, setCompatLinkIdDraft] = useState('');
  const [compatModReason, setCompatModReason] = useState('Inaccurate or unsafe accessory compatibility pairing');
  const [catalogueModels, setCatalogueModels] = useState<CatalogueModelDto[]>([]);
  const [catalogueRequests, setCatalogueRequests] = useState<CatalogueModelRequestDto[]>([]);
  const [requestNoteById, setRequestNoteById] = useState<Record<string, string>>({});
  const [modelStatusTab, setModelStatusTab] = useState<'all' | 'provisional' | 'approved' | 'rejected' | 'merged'>('provisional');
  const [modelSearchQ, setModelSearchQ] = useState('');
  const [modelCategoryFilter, setModelCategoryFilter] = useState('');
  const [rejectReasonByModelId, setRejectReasonByModelId] = useState<Record<string, string>>({});
  const [mergeTargetByModelId, setMergeTargetByModelId] = useState<Record<string, string>>({});
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [editModelDraft, setEditModelDraft] = useState<{
    brand: string;
    model: string;
    category: string;
    subcategory: string;
    modelYear: string;
  }>({ brand: '', model: '', category: 'phones', subcategory: '', modelYear: '' });

  const canEdit =
    !isReadOnly &&
    (!staffProfile ||
      staffProfile.hierarchyRole === 'platform_owner' ||
      staffProfile.hierarchyRole === 'super_admin' ||
      hasStaffPermission(staffProfile, 'vendor_marketplace', 'manage'));

  const loadListings = useCallback(async () => {
    const [res, custRes, modelsRes, reqRes] = await Promise.all([
      fetchAdminListingsApi({
        q: q.trim() || undefined,
        status: status || undefined,
        page,
        pageSize: 15,
      }),
      fetchAdminCustomiseOverviewApi(),
      fetchAdminCatalogueModelsApi({
        q: modelSearchQ.trim() || undefined,
        category: modelCategoryFilter || undefined,
      }),
      fetchAdminCatalogueRequestsApi(),
    ]);
    if (res.ok && res.data) setData(res.data);
    if (custRes.ok && custRes.data) {
      setCustomiseOverview({
        listings: custRes.data.listings,
        services: custRes.data.services,
        requests: custRes.data.requests,
      });
    }
    if (modelsRes.ok && modelsRes.data?.models) {
      setCatalogueModels(modelsRes.data.models);
    }
    if (reqRes.ok && reqRes.data?.requests) {
      setCatalogueRequests(reqRes.data.requests);
    }
  }, [q, status, page, modelSearchQ, modelCategoryFilter]);

  useEffect(() => {
    void loadListings();
  }, [loadListings]);

  const handleModerate = async (
    listingId: string,
    patch: { originEvidenceReviewed?: boolean; status?: 'Active' | 'Paused' }
  ) => {
    setBusyId(listingId);
    try {
      const res = await moderateListingApi(listingId, {
        ...patch,
        reason: 'Admin Control Centre catalogue moderation update',
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not update listing.' });
        return;
      }
      onStatusBanner({ tone: 'info', text: 'Listing status updated cleanly.' });
      await Promise.all([loadListings(), onRefreshGlobal()]);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden text-xs">
      <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <Package className="w-4 h-4 text-[#A981FF]" />
            Marketplace Catalogue &amp; Origin Evidence Control
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Device faults &amp; condition grades are vendor-declared. UrPlug never inspects devices physically.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search device or vendor..."
            className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
          />
          <select
            aria-label="Filter listings by status"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Paused">Paused</option>
            <option value="Draft">Draft</option>
            <option value="Sold">Sold</option>
          </select>
          <select
            aria-label="Filter listings by device classification"
            value={classificationFilter}
            onChange={(e) => setClassificationFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
          >
            <option value="all">All Classifications</option>
            <option value="grouped">Grouped Multi-Grade</option>
            <option value="customised">Customised Devices</option>
            <option value="body_replaced">Replaced-Body Devices</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
            <tr>
              <th className="py-2.5 px-4 font-medium">Device &amp; Vendor</th>
              <th className="py-2.5 px-4 font-medium">Price / Stock</th>
              <th className="py-2.5 px-4 font-medium">Origin Evidence</th>
              <th className="py-2.5 px-4 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE6F0]">
            {(data?.items || [])
              .filter((l) => {
                if (classificationFilter === 'customised') return isCustomisedListing(l);
                if (classificationFilter === 'body_replaced') return isBodyReplacedListing(l);
                if (classificationFilter === 'grouped') return Boolean(l.variations && l.variations.length > 1);
                return true;
              })
              .map((l) => {
                const startSummary = getListingStartingPrice(l);
                const custom = isCustomisedListing(l);
                const bodyRep = isBodyReplacedListing(l);
                const variantsOpen = Boolean(expandedVariantIds[l.id]);
                const auditOpen = Boolean(expandedAuditIds[l.id]);
                const auditLogs = l.recentInventoryAuditLogs || [];
                return (
              <React.Fragment key={l.id}>
              <tr className="hover:bg-[#FAF9FC]">
                <td className="py-2.5 px-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[#211B2B]">{l.title}</span>
                    {custom && (
                      <span className="px-1.5 py-0.5 rounded bg-[#24212B] text-white text-[10px] font-semibold">
                        CUSTOMISED
                      </span>
                    )}
                    {bodyRep && (
                      <span className="px-1.5 py-0.5 rounded bg-[#A981FF] text-white text-[10px] font-semibold">
                        BODY REPLACED ({l.replacedBodySpec?.partOrigin || 'Disclosed'})
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#716B7B] flex flex-wrap items-center gap-2 mt-0.5">
                    <span>
                      {l.sellerName} · {startSummary.availableGrades.join(' / ')} · {l.sellerVerified ? 'CAC Verified Vendor' : 'Unverified'}
                      {l.variations && l.variations.length > 0 ? ` · ${l.variations.length} configs` : ''}
                    </span>
                    {l.variations && l.variations.length > 0 && (
                      <button
                        type="button"
                        data-testid={`admin-inspect-variants-${l.id}`}
                        onClick={() =>
                          setExpandedVariantIds((prev) => ({ ...prev, [l.id]: !prev[l.id] }))
                        }
                        className="px-2 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] text-[#6B3FA0] font-semibold hover:border-[#A981FF]"
                      >
                        {variantsOpen ? 'Hide Variants' : `Inspect Variants (${l.variations.length})`}
                      </button>
                    )}
                    {auditLogs.length > 0 && (
                      <button
                        type="button"
                        data-testid={`admin-inspect-audit-${l.id}`}
                        onClick={() =>
                          setExpandedAuditIds((prev) => ({ ...prev, [l.id]: !prev[l.id] }))
                        }
                        className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] text-[#211B2B] font-medium hover:border-[#A981FF]"
                      >
                        {auditOpen ? 'Hide Audit Logs' : `Audit History (${auditLogs.length})`}
                      </button>
                    )}
                  </div>
                </td>
                <td className="py-2.5 px-4 font-mono tabular-nums">
                  <div>
                    {startSummary.hasMultiplePrices ? 'From ' : ''}
                    {formatNaira(startSummary.price)}
                  </div>
                  <div className="text-[11px] text-[#716B7B]">
                    Stock: {l.variations?.length ? startSummary.totalVariationStock : l.stockQuantity ?? 1}
                  </div>
                </td>
                <td className="py-2.5 px-4">
                  <button
                    type="button"
                    disabled={!canEdit || busyId === l.id}
                    onClick={() =>
                      void handleModerate(l.id, { originEvidenceReviewed: !l.originEvidenceReviewed })
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                      l.originEvidenceReviewed
                        ? 'bg-[#F5F0FF] border-[#D0BCFC] text-[#7E4EF2]'
                        : 'bg-white border-[#EAE6F0] text-[#716B7B]'
                    }`}
                  >
                    {l.originEvidenceReviewed ? 'Origin Verified' : 'Mark Origin Verified'}
                  </button>
                </td>
                <td className="py-2.5 px-4">
                  <button
                    type="button"
                    disabled={!canEdit || busyId === l.id}
                    onClick={() =>
                      void handleModerate(l.id, {
                        status: l.status === 'Active' ? 'Paused' : 'Active',
                      })
                    }
                    className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                  >
                    {l.status}
                  </button>
                </td>
              </tr>
              {variantsOpen && l.variations && l.variations.length > 0 && (
                <tr className="bg-[#FAF8F4]">
                  <td colSpan={4} className="px-4 py-3">
                    <div className="rounded-xl bg-white border border-[#EAE6F0] overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                          <tr>
                            <th className="py-2 px-3 font-medium">Configuration</th>
                            <th className="py-2 px-3 font-medium">Condition / Grade</th>
                            <th className="py-2 px-3 font-medium">Price</th>
                            <th className="py-2 px-3 font-medium">Avail / Raw</th>
                            <th className="py-2 px-3 font-medium">Reserved</th>
                            <th className="py-2 px-3 font-medium">Sold</th>
                            <th className="py-2 px-3 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EAE6F0]">
                          {l.variations.map((v) => {
                            const avail = getVariationAvailableStock(v);
                            const raw = Math.max(0, Math.floor(v.stockQuantity ?? 0));
                            const st = v.disabled ? 'Disabled' : avail <= 0 ? 'Sold Out' : 'In Stock';
                            return (
                              <tr key={v.id}>
                                <td className="py-2 px-3 font-medium text-[#211B2B]">
                                  {formatVariationAttributesSummary(v, l.category)}
                                </td>
                                <td className="py-2 px-3 text-[#4A4356]">
                                  {formatCustomerConditionLabel(v.grade || v.cosmeticGrade)} ({v.grade})
                                </td>
                                <td className="py-2 px-3 font-mono">{formatNaira(v.price)}</td>
                                <td className="py-2 px-3 font-mono">{avail} / {raw}</td>
                                <td className="py-2 px-3 font-mono">{v.reservedQuantity ?? 0}</td>
                                <td className="py-2 px-3 font-mono">{v.soldQuantity ?? 0}</td>
                                <td className="py-2 px-3">
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-semibold ${
                                      st === 'In Stock'
                                        ? 'bg-[#F0F9F4] text-[#238653]'
                                        : st === 'Disabled'
                                        ? 'bg-[#24212B] text-white'
                                        : 'bg-[#FFF5F5] text-[#C53030]'
                                    }`}
                                  >
                                    {st}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </td>
                </tr>
              )}
              {auditOpen && auditLogs.length > 0 && (
                <tr className="bg-[#FAF8F4]">
                  <td colSpan={4} className="px-4 py-3">
                    <div className="rounded-xl bg-white border border-[#EAE6F0] p-3 space-y-1.5 text-[11px]">
                      <div className="font-semibold text-[#211B2B]">Recent Inventory Audit Trail</div>
                      {auditLogs.map((log) => (
                        <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-1 border-t border-[#EAE6F0]">
                          <div>
                            <span className="font-semibold text-[#24212B]">{log.action}</span>{' '}
                            <span className="text-[#716B7B]">by {log.actorRole}</span>
                            {log.reason ? <span className="text-[#4A4356]"> — {log.reason}</span> : null}
                          </div>
                          <div className="font-mono text-[#716B7B]">
                            {log.createdAt}
                          </div>
                        </div>
                      ))}
                    </div>
                  </td>
                </tr>
              )}
              </React.Fragment>
                );
              })}
          </tbody>
        </table>
      </div>
      {data && (
        <PaginationBar
          page={data.page}
          totalPages={data.totalPages}
          total={data.total}
          onPageChange={setPage}
        />
      )}

      {/* Customise Marketplace Monitoring & Compatibility Link Governance */}
      <div className="p-5 border-t border-[#EAE6F0] bg-[#FAF9FC] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Customise Marketplace Monitoring ({customiseOverview?.listings.length ?? 0} builds ·{' '}
              {customiseOverview?.services.length ?? 0} services ·{' '}
              {customiseOverview?.requests.length ?? 0} requests)
            </h3>
            <p className="text-[11px] text-[#716B7B]">
              Audit customised device disclosures to confirm original base models are named honestly and flag misleading conversions.
            </p>
          </div>
        </div>

        {(customiseOverview?.listings || []).length > 0 && (
          <div className="space-y-2">
            {customiseOverview!.listings.map((cl) => (
              <div
                key={cl.id}
                className="p-3 rounded-xl bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="font-semibold text-[#211B2B]">
                    {cl.title}{' '}
                    <span className="ml-1 text-[11px] font-normal text-[#716B7B]">({cl.status})</span>
                  </div>
                  <div className="text-[11px] text-[#716B7B]">
                    Vendor: {cl.sellerName} · Base: {cl.customisationSpec?.originalManufacturer}{' '}
                    {cl.customisationSpec?.originalModel} → {cl.customisationSpec?.requestedFinish}
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await flagAdminCustomisedListingApi(cl.id, {
                        flagged: true,
                        pauseListing: true,
                        reason: 'Flagged by admin for customisation honesty/disclosure audit.',
                      });
                      onStatusBanner({
                        tone: res.ok ? 'warn' : 'error',
                        text: res.ok
                          ? `Flagged & paused "${cl.title}" for honesty review.`
                          : res.error || 'Could not flag customised listing.',
                      });
                      await loadListings();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                  >
                    Flag &amp; Pause Misleading Build
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {canEdit && (
          <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#211B2B]">Disable Unsafe Compatibility Link:</span>
            <input
              type="text"
              value={compatLinkIdDraft}
              onChange={(e) => setCompatLinkIdDraft(e.target.value)}
              placeholder="Link ID (e.g. link-...)"
              className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
            />
            <input
              type="text"
              value={compatModReason}
              onChange={(e) => setCompatModReason(e.target.value)}
              placeholder="Moderation reason"
              className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            />
            <button
              type="button"
              onClick={async () => {
                if (!compatLinkIdDraft.trim()) return;
                const res = await moderateAdminCompatibilityLinkApi(compatLinkIdDraft.trim(), {
                  disabled: true,
                  reason: compatModReason.trim() || 'Disabled by admin',
                });
                onStatusBanner({
                  tone: res.ok ? 'info' : 'error',
                  text: res.ok ? 'Compatibility link disabled.' : res.error || 'Moderation failed.',
                });
                setCompatLinkIdDraft('');
              }}
              className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
            >
              Disable Link
            </button>
          </div>
        )}
      </div>

      {/* Central Catalogue Models & Vendor Model Requests */}
      <div
        data-testid="admin-central-catalogue-section"
        className="p-5 border-t border-[#EAE6F0] bg-white space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#30102F]">
              Central Product Catalogue Models ({catalogueModels.length}) &amp; Vendor Model Requests ({catalogueRequests.length})
            </h3>
            <p className="text-[11px] text-[#716B7B] mt-0.5">
              Review provisional models added by vendors during product upload. Rejecting a model preserves existing vendor listings safely; merging duplicates re-links listings and units without creating copies.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={modelSearchQ}
              onChange={(e) => setModelSearchQ(e.target.value)}
              placeholder="Search model or brand..."
              className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-xs"
            />
            <select
              aria-label="Filter catalogue models by category"
              value={modelCategoryFilter}
              onChange={(e) => setModelCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-xs"
            >
              <option value="">All Categories</option>
              <option value="phones">Phones</option>
              <option value="laptops">Laptops</option>
              <option value="tablets">Tablets</option>
              <option value="smartwatches">Smartwatches</option>
              <option value="audio">Audio</option>
              <option value="cameras">Cameras</option>
              <option value="gaming">Gaming</option>
              <option value="accessories">Accessories</option>
            </select>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#EAE6F0] pb-3">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'provisional', label: 'Provisional Review' },
              { id: 'approved', label: 'Approved' },
              { id: 'rejected', label: 'Rejected' },
              { id: 'merged', label: 'Merged' },
            ] as const
          ).map((tab) => {
            const count =
              tab.id === 'all'
                ? catalogueModels.length
                : catalogueModels.filter((m) => (m.status || 'approved').toLowerCase() === tab.id).length;
            const active = modelStatusTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`admin-catalogue-tab-${tab.id}`}
                onClick={() => setModelStatusTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors tabular-nums ${
                  active
                    ? 'bg-[#30102F] text-white border-[#30102F]'
                    : 'bg-[#FAF9FC] text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Governance List of Models */}
        {(() => {
          const filteredModels = catalogueModels.filter((m) => {
            const normalizedStatus = (m.status || 'approved').toLowerCase();
            if (modelStatusTab !== 'all' && normalizedStatus !== modelStatusTab) return false;
            return true;
          });
          const approvedTargets = catalogueModels.filter(
            (m) => (m.status || 'approved').toLowerCase() === 'approved'
          );

          if (filteredModels.length === 0) {
            return (
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[#716B7B]">
                No catalogue models match this filter.
              </div>
            );
          }

          return (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {filteredModels.slice(0, 60).map((m) => {
                const st = (m.status || 'approved').toLowerCase();
                const isEditing = editingModelId === m.id;
                const linkedRequests = catalogueRequests.filter(
                  (r) =>
                    r.provisionalModelId === m.id ||
                    r.approvedCatalogueModelId === m.id ||
                    r.approvedModelId === m.id
                );
                const mergeCandidates = approvedTargets.filter((t) => t.id !== m.id);
                return (
                  <div
                    key={m.id}
                    data-testid={`admin-catalogue-model-${m.id}`}
                    className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#211B2B]">
                            {m.brand} {m.model}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-semibold uppercase text-[10px] ${
                              st === 'approved'
                                ? 'bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0]'
                                : st === 'provisional'
                                ? 'bg-[#F5F0FF] text-[#6B3FA0] border border-[#D0BCFC]'
                                : st === 'rejected'
                                ? 'bg-[#FFF5F5] text-[#C53030] border border-[#FED7D7]'
                                : 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
                            }`}
                          >
                            {st}
                          </span>
                          <span className="text-[11px] text-[#716B7B]">
                            {m.category}
                            {m.subcategory ? ` / ${m.subcategory}` : ''}
                            {m.modelYear ? ` · ${m.modelYear}` : ' · Year unspecified'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#716B7B] tabular-nums">
                          {m.associatedListingsCount ?? 0} associated listing
                          {(m.associatedListingsCount ?? 0) === 1 ? '' : 's'}
                          {m.submittedByVendorName || m.submittedByVendorId
                            ? ` · Submitted by ${m.submittedByVendorName || m.submittedByVendorId}`
                            : ''}
                          {m.createdAt
                            ? ` · Added ${new Date(m.createdAt).toLocaleDateString('en-NG')}`
                            : ''}
                          {m.mergedIntoModelId ? ` · Merged into ${m.mergedIntoModelId}` : ''}
                        </div>
                        {m.rejectionReason && (
                          <div className="text-[11px] text-[#C53030]">
                            Rejection note: {m.rejectionReason} (vendor listings preserved)
                          </div>
                        )}
                      </div>

                      {canEdit && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingModelId(null);
                              } else {
                                setEditingModelId(m.id);
                                setEditModelDraft({
                                  brand: m.brand || '',
                                  model: m.model || '',
                                  category: m.category || 'phones',
                                  subcategory: m.subcategory || '',
                                  modelYear: m.modelYear ? String(m.modelYear) : '',
                                });
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] font-medium hover:border-[#A981FF]"
                          >
                            {isEditing ? 'Cancel Edit' : 'Edit Metadata'}
                          </button>
                          {st !== 'approved' && st !== 'merged' && (
                            <button
                              type="button"
                              disabled={busyId === m.id}
                              data-testid={`admin-approve-model-${m.id}`}
                              onClick={async () => {
                                setBusyId(m.id);
                                try {
                                  const res = await updateAdminCatalogueModelApi(m.id, {
                                    status: 'approved',
                                    isActive: true,
                                    rejectionReason: null,
                                  });
                                  onStatusBanner({
                                    tone: res.ok ? 'info' : 'error',
                                    text: res.ok
                                      ? `Approved ${m.brand} ${m.model} into central catalogue.`
                                      : res.error || 'Could not approve model.',
                                  });
                                  await loadListings();
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#A981FF] hover:bg-[#9365FA] text-white font-semibold"
                            >
                              Approve
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Inline Edit Metadata Form */}
                    {isEditing && canEdit && (
                      <div className="p-3 rounded-lg bg-white border border-[#D0BCFC] grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-[#716B7B]">Brand</span>
                          <input
                            type="text"
                            value={editModelDraft.brand}
                            onChange={(e) =>
                              setEditModelDraft((prev) => ({ ...prev, brand: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-[#716B7B]">Model</span>
                          <input
                            type="text"
                            value={editModelDraft.model}
                            onChange={(e) =>
                              setEditModelDraft((prev) => ({ ...prev, model: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-[#716B7B]">Category</span>
                          <select
                            value={editModelDraft.category}
                            onChange={(e) =>
                              setEditModelDraft((prev) => ({ ...prev, category: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-[#EAE6F0] bg-[#FAF9FC]"
                          >
                            <option value="phones">phones</option>
                            <option value="laptops">laptops</option>
                            <option value="tablets">tablets</option>
                            <option value="smartwatches">smartwatches</option>
                            <option value="audio">audio</option>
                            <option value="cameras">cameras</option>
                            <option value="gaming">gaming</option>
                            <option value="accessories">accessories</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-[#716B7B]">Release Year (optional)</span>
                          <input
                            type="number"
                            value={editModelDraft.modelYear}
                            onChange={(e) =>
                              setEditModelDraft((prev) => ({ ...prev, modelYear: e.target.value }))
                            }
                            placeholder="Blank if unknown"
                            className="w-full px-2.5 py-1.5 rounded border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={async () => {
                            setBusyId(m.id);
                            try {
                              const parsedYear = editModelDraft.modelYear.trim()
                                ? Number(editModelDraft.modelYear.trim())
                                : null;
                              const res = await updateAdminCatalogueModelApi(m.id, {
                                brand: editModelDraft.brand.trim(),
                                model: editModelDraft.model.trim(),
                                category: editModelDraft.category,
                                subcategory: editModelDraft.subcategory.trim() || null,
                                modelYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : null,
                              });
                              onStatusBanner({
                                tone: res.ok ? 'info' : 'error',
                                text: res.ok
                                  ? `Updated metadata for ${editModelDraft.brand} ${editModelDraft.model}.`
                                  : res.error || 'Could not update model metadata.',
                              });
                              if (res.ok) setEditingModelId(null);
                              await loadListings();
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#30102F] text-white font-semibold"
                        >
                          Save Metadata
                        </button>
                      </div>
                    )}

                    {/* Reject & Merge controls for Provisional/Non-merged models */}
                    {canEdit && st !== 'merged' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#EAE6F0]">
                        {st !== 'rejected' && (
                          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[260px]">
                            <input
                              type="text"
                              value={rejectReasonByModelId[m.id] || ''}
                              onChange={(e) =>
                                setRejectReasonByModelId((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value,
                                }))
                              }
                              placeholder="Reason to reject (listings stay live)..."
                              className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white"
                            />
                            <button
                              type="button"
                              disabled={busyId === m.id}
                              data-testid={`admin-reject-model-${m.id}`}
                              onClick={async () => {
                                setBusyId(m.id);
                                try {
                                  const reason =
                                    rejectReasonByModelId[m.id]?.trim() ||
                                    'Needs verification — vendor listings remain preserved.';
                                  const res = await updateAdminCatalogueModelApi(m.id, {
                                    status: 'rejected',
                                    rejectionReason: reason,
                                  });
                                  onStatusBanner({
                                    tone: res.ok ? 'warn' : 'error',
                                    text: res.ok
                                      ? `Rejected ${m.brand} ${m.model}. Associated listings were preserved safely.`
                                      : res.error || 'Could not reject model.',
                                  });
                                  await loadListings();
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-semibold"
                            >
                              Reject (Preserve Listings)
                            </button>
                          </div>
                        )}
                        {mergeCandidates.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              aria-label={`Select merge target for ${m.brand} ${m.model}`}
                              value={mergeTargetByModelId[m.id] || ''}
                              onChange={(e) =>
                                setMergeTargetByModelId((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value,
                                }))
                              }
                              className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white max-w-[210px]"
                            >
                              <option value="">Merge duplicate into…</option>
                              {mergeCandidates.map((cand) => (
                                <option key={cand.id} value={cand.id}>
                                  {cand.brand} {cand.model} ({cand.category})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={busyId === m.id || !mergeTargetByModelId[m.id]}
                              data-testid={`admin-merge-model-${m.id}`}
                              onClick={async () => {
                                const targetId = mergeTargetByModelId[m.id];
                                if (!targetId) return;
                                setBusyId(m.id);
                                try {
                                  const res = await mergeAdminCatalogueModelApi(m.id, {
                                    targetModelId: targetId,
                                    reason: 'Duplicate catalogue model merged by admin',
                                  });
                                  onStatusBanner({
                                    tone: res.ok ? 'info' : 'error',
                                    text: res.ok
                                      ? `Merged ${m.brand} ${m.model} cleanly (${res.data?.updatedListingsCount ?? 0} listing(s), ${res.data?.updatedUnitsCount ?? 0} unit(s) re-linked).`
                                      : res.error || 'Could not merge model.',
                                  });
                                  await loadListings();
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] text-[#1D4ED8] font-semibold disabled:opacity-50"
                            >
                              Merge
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Linked Review History */}
                    {linkedRequests.length > 0 && (
                      <div className="pt-1.5 border-t border-[#EAE6F0] space-y-1 text-[11px]">
                        <div className="font-semibold text-[#4A4356]">Review History</div>
                        {linkedRequests.map((lr) => (
                          <div key={lr.id} className="text-[#716B7B]">
                            Request {lr.status} · {new Date(lr.createdAt).toLocaleDateString('en-NG')}
                            {lr.notes ? ` — "${lr.notes}"` : ''}
                            {lr.reviewNotes ? ` · Admin: "${lr.reviewNotes}"` : ''}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* Vendor Model Requests Queue */}
        <div className="pt-3 border-t border-[#EAE6F0] space-y-2.5">
          <h4 className="text-xs font-semibold text-[#211B2B]">
            Vendor Model Submission Requests ({catalogueRequests.length})
          </h4>
          {catalogueRequests.length === 0 ? (
            <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[#716B7B]">
              No vendor catalogue model requests submitted yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {catalogueRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  data-testid={`admin-catalogue-req-${reqItem.id}`}
                  className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[#30102F]">
                        {reqItem.brand} {reqItem.model}
                      </span>{' '}
                      <span className="text-[#716B7B]">
                        · {reqItem.category}
                        {reqItem.subcategory ? ` / ${reqItem.subcategory}` : ''}
                        {reqItem.modelYear ? ` · ${reqItem.modelYear}` : ' · Year unspecified'} · Vendor{' '}
                        {reqItem.vendorName || reqItem.vendorId}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold uppercase text-[10px] ${
                        reqItem.status === 'approved'
                          ? 'bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0]'
                          : reqItem.status === 'rejected'
                          ? 'bg-[#FFF5F5] text-[#C53030] border border-[#FED7D7]'
                          : 'bg-[#D0BCFC] text-[#30102F]'
                      }`}
                    >
                      {reqItem.status}
                    </span>
                  </div>
                  {reqItem.notes && <p className="text-[11px] text-[#4A4356]">{reqItem.notes}</p>}
                  {reqItem.status === 'pending' && canEdit && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={requestNoteById[reqItem.id] || ''}
                        onChange={(e) =>
                          setRequestNoteById((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                        }
                        placeholder="Review note (optional)..."
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                      />
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={async () => {
                          setBusyId(reqItem.id);
                          try {
                            const res = await decideAdminCatalogueRequestApi(reqItem.id, {
                              decision: 'approved',
                              reviewNotes:
                                requestNoteById[reqItem.id]?.trim() ||
                                'Approved into central UrPlug catalogue',
                            });
                            onStatusBanner({
                              tone: res.ok ? 'info' : 'error',
                              text: res.ok
                                ? `Approved ${reqItem.brand} ${reqItem.model} into central catalogue.`
                                : res.error || 'Could not approve model request.',
                            });
                            await loadListings();
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                      >
                        Approve Model
                      </button>
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={async () => {
                          setBusyId(reqItem.id);
                          try {
                            const res = await decideAdminCatalogueRequestApi(reqItem.id, {
                              decision: 'rejected',
                              reviewNotes:
                                requestNoteById[reqItem.id]?.trim() ||
                                'Duplicate or unsupported model request (existing listings preserved)',
                            });
                            onStatusBanner({
                              tone: res.ok ? 'warn' : 'error',
                              text: res.ok
                                ? `Rejected model request for ${reqItem.brand} ${reqItem.model} (listings preserved).`
                                : res.error || 'Could not reject model request.',
                            });
                            await loadListings();
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-semibold"
                      >
                        Reject (Preserve Listings)
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

/* ==================== 4. PAGINATED ORDERS MONITOR & 30-DAY RETURNS ==================== */

export const OrdersPanel: React.FC<{ onViewOrder: (orderId: string) => void }> = ({
  onViewOrder,
}) => {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<Order> | null>(null);
  const [returnCases, setReturnCases] = useState<ReturnCaseDto[]>([]);
  const [returnDecisionDraft, setReturnDecisionDraft] = useState<Record<string, string>>({});
  const [returnStatusMsg, setReturnStatusMsg] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    const [res, retRes] = await Promise.all([
      fetchAdminOrdersApi({ q: q.trim() || undefined, page, pageSize: 15 }),
      fetchReturnCasesApi(),
    ]);
    if (res.ok && res.data) setData(res.data);
    if (retRes.ok && retRes.data?.returnCases) setReturnCases(retRes.data.returnCases);
  }, [q, page]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  return (
    <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden text-xs">
      <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#A981FF]" />
            Paginated Orders &amp; Fulfillment Directory
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Track sub-order dispatch state, inspection timers, and payment hold references.
          </p>
        </div>
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
          placeholder="Search order #, buyer, vendor..."
          className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
            <tr>
              <th className="py-2.5 px-4 font-medium">Order</th>
              <th className="py-2.5 px-4 font-medium">Buyer / Vendor</th>
              <th className="py-2.5 px-4 font-medium">Fulfillment</th>
              <th className="py-2.5 px-4 font-medium">Total</th>
              <th className="py-2.5 px-4 font-medium text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE6F0]">
            {(data?.items || []).map((ord) => (
              <tr key={ord.id} className="hover:bg-[#FAF9FC]">
                <td className="py-2.5 px-4">
                  <div className="font-mono font-semibold text-[#211B2B]">
                    {ord.subOrderNumber || ord.orderNumber}
                  </div>
                  <div className="text-[11px] text-[#716B7B] truncate max-w-xs">
                    {ord.listing?.title}
                  </div>
                </td>
                <td className="py-2.5 px-4 text-[11px] text-[#4A4356]">
                  <div>Buyer: {ord.buyerName}</div>
                  <div>Vendor: {ord.vendorName || ord.listing?.sellerName}</div>
                </td>
                <td className="py-2.5 px-4 capitalize text-[#211B2B]">
                  {ord.fulfillmentStatus.replace(/_/g, ' ')}
                </td>
                <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">
                  {formatNaira(ord.totalAmount)}
                </td>
                <td className="py-2.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => onViewOrder(ord.id)}
                    className="px-3 py-1 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] font-medium text-[#211B2B]"
                  >
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && (
        <PaginationBar
          page={data.page}
          totalPages={data.totalPages}
          total={data.total}
          onPageChange={setPage}
        />
      )}

      {/* 30-Day Return Escalations Queue */}
      <div className="p-5 border-t border-[#EAE6F0] bg-[#FAF9FC] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#211B2B]">
              30-Day Return Escalations &amp; Resolution Queue ({returnCases.length})
            </h3>
            <p className="text-[11px] text-[#716B7B]">
              For every approved return, enforce 100% vendor return delivery (₦0 customer), tracked separately from original domestic delivery.
            </p>
          </div>
          {returnStatusMsg && (
            <span className="px-2.5 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B] font-medium">
              {returnStatusMsg}
            </span>
          )}
        </div>
        {returnCases.length === 0 ? (
          <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] text-[#716B7B]">
            No return cases currently filed.
          </div>
        ) : (
          <div className="space-y-2.5">
            {returnCases.map((rc) => (
              <div
                key={rc.id}
                className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-[#211B2B]">{rc.orderNumber}</span> ·{' '}
                    {rc.reason.replace(/_/g, ' ')} ·{' '}
                    <span className="text-[#716B7B]">
                      {rc.isVoluntaryGoodwill
                        ? 'Goodwill (100% vendor return delivery)'
                        : 'Vendor Fault (100% vendor return delivery)'}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] capitalize font-medium">
                    {rc.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-[#4A4356]">{rc.description}</p>
                {!['refunded', 'closed'].includes(rc.status) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={returnDecisionDraft[rc.id] || ''}
                      onChange={(e) =>
                        setReturnDecisionDraft((p) => ({ ...p, [rc.id]: e.target.value }))
                      }
                      placeholder="Admin ruling rationale..."
                      className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await adminResolveReturnCaseApi(rc.id, {
                          status: 'approved',
                          adminDecision:
                            (returnDecisionDraft[rc.id] || '').trim() ||
                            'Approved under UrPlug 30-day return policy.',
                        });
                        setReturnStatusMsg(
                          res.ok ? `Return ${rc.orderNumber} approved.` : res.error || 'Failed.'
                        );
                        await loadOrders();
                      }}
                      className="px-3 py-1 rounded-lg bg-[#A981FF] text-white font-semibold"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await adminResolveReturnCaseApi(rc.id, {
                          status: 'refunded',
                          adminDecision:
                            (returnDecisionDraft[rc.id] || '').trim() ||
                            'Refund issued to customer.',
                        });
                        setReturnStatusMsg(
                          res.ok ? `Refund marked for ${rc.orderNumber}.` : res.error || 'Failed.'
                        );
                        await loadOrders();
                      }}
                      className="px-3 py-1 rounded-lg bg-[#238653] text-white font-semibold"
                    >
                      Issue Refund
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await adminResolveReturnCaseApi(rc.id, {
                          status: 'rejected',
                          adminDecision:
                            (returnDecisionDraft[rc.id] || '').trim() ||
                            'Outside 30-day eligibility.',
                        });
                        setReturnStatusMsg(
                          res.ok ? `Return ${rc.orderNumber} rejected.` : res.error || 'Failed.'
                        );
                        await loadOrders();
                      }}
                      className="px-3 py-1 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030]"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

/* ==================== 5. PROMOTIONS & CAMPAIGN MONITORING ==================== */

export const PromotionsPanel: React.FC<BasePanelProps> = ({
  isReadOnly,
  onStatusBanner,
  onRefreshGlobal,
}) => {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminPromotionsResponse | null>(null);
  const [starterPacksData, setStarterPacksData] = useState<{
    summary: { total: number; active: number; paused: number; ended: number; flagged: number };
    starterPacks: Array<
      StarterPackDto & { ordersCount?: number; revenueNaira?: number; complaintsCount?: number }
    >;
  } | null>(null);
  const [reasonDraft, setReasonDraft] = useState('Promotion reviewed against pricing accuracy policy');
  const [showLauncher, setShowLauncher] = useState(false);

  const [newTitle, setNewTitle] = useState('UrPlug Black Friday Electronics Event');
  const [newType, setNewType] = useState<CampaignType>('black_friday');
  const [newDiscountType, setNewDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [newDiscountValue, setNewDiscountValue] = useState('12');
  const [newFundingSource, setNewFundingSource] = useState<'usedright_funded' | 'shared_funded' | 'vendor_funded' | 'partner_funded'>('usedright_funded');
  const [newPromoCode, setNewPromoCode] = useState('BLACKFRIDAY12');
  const [newBudgetNaira, setNewBudgetNaira] = useState('500000');
  const [newFeatured, setNewFeatured] = useState(true);
  const [launching, setLaunching] = useState(false);

  const loadPromos = useCallback(async () => {
    const [res, spRes] = await Promise.all([
      fetchAdminPromotionsApi({ page, pageSize: 15 }),
      fetchAdminStarterPacksApi(),
    ]);
    if (res.ok && res.data) setData(res.data);
    if (spRes.ok && spRes.data) setStarterPacksData(spRes.data);
  }, [page]);

  useEffect(() => {
    void loadPromos();
  }, [loadPromos]);

  const handleModerate = async (id: string, status: 'active' | 'paused' | 'flagged') => {
    if (isReadOnly) return;
    const res = await moderatePromotionApi(id, {
      status,
      reason: reasonDraft.trim() || 'Compliance monitoring action',
    });
    if (!res.ok) {
      onStatusBanner({ tone: 'error', text: res.error || 'Could not update campaign status.' });
      return;
    }
    onStatusBanner({ tone: 'info', text: `Campaign status updated to ${status}.` });
    await Promise.all([loadPromos(), onRefreshGlobal()]);
  };

  const handleOverride = async (
    id: string,
    action: 'pause' | 'end' | 'activate' | 'flag' | 'feature' | 'unfeature'
  ) => {
    if (isReadOnly) return;
    const res = await overrideAdminCampaignApi(id, {
      action,
      reason: reasonDraft.trim() || `Admin campaign override: ${action}`,
    });
    if (!res.ok) {
      onStatusBanner({ tone: 'error', text: res.error || 'Campaign override failed.' });
      return;
    }
    onStatusBanner({ tone: 'info', text: `Campaign ${action} applied cleanly.` });
    await Promise.all([loadPromos(), onRefreshGlobal()]);
  };

  const handleLaunchPlatformCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setLaunching(true);
    try {
      const res = await createPlatformCampaignApi({
        title: newTitle.trim(),
        campaignType: newType as any,
        discountType: newDiscountType,
        discountValue: Number(newDiscountValue) || 10,
        fundingSource: newFundingSource,
        promoCode: newPromoCode.trim() ? newPromoCode.trim().toUpperCase() : null,
        budgetNaira: Number(newBudgetNaira) || 0,
        featured: newFeatured,
        termsSummary: 'Platform-governed UrPlug campaign with real stock and transparent pricing enforcement.',
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Could not launch platform campaign.' });
        return;
      }
      setShowLauncher(false);
      onStatusBanner({
        tone: res.data?.queuedForApproval ? 'warn' : 'info',
        text: res.data?.message || (res.data?.queuedForApproval ? 'Queued for Maker-Checker finance approval.' : 'Platform campaign launched cleanly.'),
      });
      await Promise.all([loadPromos(), onRefreshGlobal()]);
    } finally {
      setLaunching(false);
    }
  };

  const fs = data?.fundingSummary;

  return (
    <div className="space-y-4 text-xs">
      {fs && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-3.5">
            <div className="text-[11px] text-[#716B7B]">Active / Total</div>
            <div className="font-mono tabular-nums font-semibold text-[#211B2B] mt-0.5">
              {fs.activeCount} / {fs.totalCampaigns}
            </div>
          </div>
          <div className="bg-[#24212B] text-white rounded-xl p-3.5">
            <div className="text-[11px] text-[#D0BCFC]">Black Friday</div>
            <div className="font-mono tabular-nums font-semibold mt-0.5">{fs.blackFridayCount}</div>
          </div>
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-3.5">
            <div className="text-[11px] text-[#716B7B]">Starter Packs</div>
            <div className="font-mono tabular-nums font-semibold text-[#7E4EF2] mt-0.5">{fs.starterPackCount}</div>
          </div>
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-3.5">
            <div className="text-[11px] text-[#716B7B]">Vendor vs Platform</div>
            <div className="font-mono tabular-nums font-semibold text-[#211B2B] mt-0.5">
              {fs.vendorFundedCount} / {fs.platformFundedCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-3.5">
            <div className="text-[11px] text-[#716B7B]">Total Budget</div>
            <div className="font-mono tabular-nums font-semibold text-[#211B2B] mt-0.5">
              {formatNaira(fs.totalBudgetNaira)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-[#EAE6F0] p-3.5">
            <div className="text-[11px] text-[#716B7B]">Discount Spent</div>
            <div className="font-mono tabular-nums font-semibold text-[#238653] mt-0.5">
              {formatNaira(fs.totalSpentNaira)}
            </div>
          </div>
        </div>
      )}

      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#A981FF]" />
              Campaign Oversight &amp; Black Friday Control Centre
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Monitor vendor/platform funding attribution, price-inflation anomaly flags, Starter Packs, and platform Black Friday campaigns.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnly && (
              <button
                type="button"
                onClick={() => setShowLauncher((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg bg-[#24212B] text-white font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-[#D0BCFC]" />
                Launch Platform / Black Friday Deal
              </button>
            )}
          </div>
        </div>

        {showLauncher && !isReadOnly && (
          <form onSubmit={handleLaunchPlatformCampaign} className="p-4 border-b border-[#EAE6F0] bg-[#FAF9FC] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Campaign title"
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              />
              <select
                aria-label="Campaign type"
                value={newType}
                onChange={(e) => setNewType(e.target.value as CampaignType)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="black_friday">Black Friday</option>
                <option value="starter_pack">Starter Pack</option>
                <option value="flash_sale">Flash Sale</option>
                <option value="product_discount">Product Discount</option>
                <option value="free_delivery">Free Delivery</option>
                <option value="combo_deal">Combo Deal</option>
                <option value="buy_more_save_more">Buy More Save More</option>
                <option value="cashback">Cashback</option>
                <option value="loyalty_seasonal">Seasonal Event</option>
              </select>
              <input
                type="text"
                value={newPromoCode}
                onChange={(e) => setNewPromoCode(e.target.value)}
                placeholder="Promo code (e.g. BLACKFRIDAY12)"
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <select
                aria-label="Discount type"
                value={newDiscountType}
                onChange={(e) => setNewDiscountType(e.target.value as 'percentage' | 'fixed')}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Naira (₦)</option>
              </select>
              <input
                type="number"
                min={1}
                value={newDiscountValue}
                onChange={(e) => setNewDiscountValue(e.target.value)}
                placeholder="Discount value"
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white font-mono"
              />
              <select
                aria-label="Funding source"
                value={newFundingSource}
                onChange={(e) => setNewFundingSource(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="usedright_funded">Platform Funded</option>
                <option value="shared_funded">Shared Funding</option>
                <option value="vendor_funded">Vendor Funded</option>
                <option value="partner_funded">Partner Funded</option>
              </select>
              <input
                type="number"
                min={0}
                value={newBudgetNaira}
                onChange={(e) => setNewBudgetNaira(e.target.value)}
                placeholder="Budget (₦)"
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[#211B2B]">
                <input
                  type="checkbox"
                  checked={newFeatured}
                  onChange={(e) => setNewFeatured(e.target.checked)}
                  className="accent-[#A981FF]"
                />
                <span>Feature prominently on Storefront</span>
              </label>
              <button
                type="submit"
                disabled={launching}
                className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
              >
                {launching ? 'Launching...' : 'Publish Campaign'}
              </button>
            </div>
          </form>
        )}

        {!isReadOnly && (
          <div className="px-5 py-2.5 border-b border-[#EAE6F0] bg-[#FAF9FC] flex items-center gap-2">
            <span className="text-[#716B7B] shrink-0">Oversight Note:</span>
            <input
              type="text"
              aria-label="Compliance or oversight note"
              value={reasonDraft}
              onChange={(e) => setReasonDraft(e.target.value)}
              placeholder="Compliance / oversight note..."
              className="flex-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
            />
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Campaign &amp; Funding</th>
                <th className="py-2.5 px-4 font-medium">Vendor &amp; Alerts</th>
                <th className="py-2.5 px-4 font-medium">Offer &amp; Usage</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Override Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6F0]">
              {(data?.items || []).map((p) => (
                <tr key={p.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#211B2B] flex flex-wrap items-center gap-1.5">
                      <span>{p.title}</span>
                      {p.featured && (
                        <span className="px-1.5 py-0.5 rounded bg-[#24212B] text-[#D0BCFC] text-[10px]">
                          Featured
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      {p.campaignType.replace(/_/g, ' ')} ·{' '}
                      <span className="font-medium text-[#4A4356]">
                        {p.fundingSource === 'usedright_funded'
                          ? 'UrPlug Funded'
                          : p.fundingSource === 'shared_funded'
                            ? 'Shared Funded'
                            : p.fundingSource === 'partner_funded'
                              ? 'Partner Funded'
                              : 'Vendor Funded'}
                      </span>
                      {p.promoCode ? ` · Code: ${p.promoCode}` : ''}
                    </div>
                    {p.flagReason && (
                      <div className="text-[11px] text-[#C53030] mt-0.5">Flag: {p.flagReason}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-[#4A4356]">
                    <div>{p.vendorName}</div>
                    {(p.complaintCount > 0 || p.fulfilmentIssueCount > 0) && (
                      <div className="text-[11px] text-[#B45309]">
                        Complaints: {p.complaintCount} · Issues: {p.fulfilmentIssueCount}
                      </div>
                    )}
                    {Array.isArray((p as any).inflationAlerts) && (p as any).inflationAlerts.length > 0 && (
                      <div className="text-[11px] text-[#C53030] font-medium mt-0.5">
                        {(p as any).inflationAlerts[0]}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">
                    <div>
                      {p.discountType === 'percentage'
                        ? `${p.discountValue}% off`
                        : p.campaignType === 'cashback'
                        ? `${p.cashbackPercent}% cashback`
                        : p.campaignType === 'free_delivery'
                        ? 'Free delivery'
                        : p.campaignType === 'discounted_delivery'
                        ? `${formatNaira(p.discountValue)} off delivery`
                        : formatNaira(p.discountValue)}
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      Uses: {p.usesCount}
                      {p.maxUses > 0 ? `/${p.maxUses}` : ''} · Spent {formatNaira(p.spentNaira)}
                      {p.budgetNaira > 0 ? ` / ${formatNaira(p.budgetNaira)}` : ''}
                    </div>
                  </td>
                  <td className="py-3 px-4 capitalize font-medium">
                    <span
                      className={`px-2 py-0.5 rounded-md border ${
                        p.status === 'active'
                          ? 'bg-[#E9F7EF] border-[#B7E4C7] text-[#238653]'
                          : p.status === 'flagged'
                          ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                          : 'bg-[#FAF9FC] border-[#EAE6F0] text-[#4A4356]'
                      }`}
                    >
                      {p.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                    {!isReadOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleOverride(p.id, p.featured ? 'unfeature' : 'feature')}
                          className="px-2 py-1 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F] font-medium"
                        >
                          {p.featured ? 'Unfeature' : 'Feature'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleModerate(p.id, 'active')}
                          className="px-2 py-1 rounded-lg bg-[#A981FF] text-white font-medium"
                        >
                          Activate
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOverride(p.id, 'pause')}
                          className="px-2 py-1 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B]"
                        >
                          Pause
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOverride(p.id, 'end')}
                          className="px-2 py-1 rounded-lg border border-[#EAE6F0] bg-white text-[#4A4356]"
                        >
                          End
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleModerate(p.id, 'flagged')}
                          className="px-2 py-1 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030]"
                        >
                          Flag Violation
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {(!data || data.items.length === 0) && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[#716B7B]">
                    No promotional campaigns launched yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {data && (
          <PaginationBar
            page={data.page}
            totalPages={data.totalPages}
            total={data.total}
            onPageChange={setPage}
          />
        )}
      </section>

      {/* Starter Packs & Bundles Moderation */}
      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Starter Packs &amp; Bundles Moderation ({starterPacksData?.summary.total ?? 0})
            </h3>
            <p className="text-[#716B7B] mt-0.5">
              Monitor vendor-built device + accessory starter packs for genuine savings, stock accuracy, and customer complaints.
            </p>
          </div>
          {starterPacksData && (
            <div className="text-[11px] text-[#716B7B] font-mono tabular-nums">
              Active: {starterPacksData.summary.active} · Paused: {starterPacksData.summary.paused} · Flagged:{' '}
              {starterPacksData.summary.flagged}
            </div>
          )}
        </div>
        <div className="divide-y divide-[#EAE6F0]">
          {(starterPacksData?.starterPacks || []).map((sp) => (
            <div
              key={sp.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="font-semibold text-[#211B2B]">
                  {sp.title}{' '}
                  <span className="ml-1 px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] text-[10px] uppercase">
                    {sp.status}
                  </span>
                </div>
                <div className="text-[11px] text-[#716B7B] mt-0.5">
                  Vendor: {sp.vendorName} · Pack: {formatNaira(sp.bundlePrice ?? sp.packagePriceNaira ?? 0)} (Save{' '}
                  {formatNaira(sp.savingsAmount ?? sp.savingsNaira ?? 0)}) · Stock: {sp.availableStock} · Orders:{' '}
                  {sp.ordersCount ?? 0} · Revenue: {formatNaira(sp.revenueNaira ?? 0)}
                </div>
              </div>
              {!isReadOnly && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await moderateAdminStarterPackApi(sp.id, {
                        status: 'active',
                        reason: reasonDraft.trim() || 'Verified starter pack savings.',
                      });
                      onStatusBanner({
                        tone: res.ok ? 'info' : 'error',
                        text: res.ok ? `Starter pack "${sp.title}" set to active.` : res.error || 'Failed.',
                      });
                      await loadPromos();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#A981FF] text-white font-medium"
                  >
                    Activate
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await moderateAdminStarterPackApi(sp.id, {
                        status: 'paused',
                        reason: reasonDraft.trim() || 'Paused for stock/pricing verification.',
                      });
                      onStatusBanner({
                        tone: res.ok ? 'warn' : 'error',
                        text: res.ok ? `Starter pack "${sp.title}" paused.` : res.error || 'Failed.',
                      });
                      await loadPromos();
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B]"
                  >
                    Pause
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await moderateAdminStarterPackApi(sp.id, {
                        status: 'flagged',
                        reason: reasonDraft.trim() || 'Misleading pricing or incompatible items.',
                      });
                      onStatusBanner({
                        tone: res.ok ? 'warn' : 'error',
                        text: res.ok ? `Starter pack "${sp.title}" flagged.` : res.error || 'Failed.',
                      });
                      await loadPromos();
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030]"
                  >
                    Flag
                  </button>
                </div>
              )}
            </div>
          ))}
          {(!starterPacksData || starterPacksData.starterPacks.length === 0) && (
            <div className="p-5 text-center text-[#716B7B]">
              No starter packs published yet.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

/* ==================== 6. REVIEWS MODERATION ==================== */

export const ReviewsPanel: React.FC<BasePanelProps> = ({ isReadOnly, onStatusBanner }) => {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<any> | null>(null);
  const [reasonDraft, setReasonDraft] = useState('Customer feedback moderation check');

  const loadReviews = useCallback(async () => {
    const res = await fetchAdminReviewsApi({ page, pageSize: 15 });
    if (res.ok && res.data) setData(res.data);
  }, [page]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const handleModerate = async (id: string, action: 'approve' | 'flag' | 'remove') => {
    if (isReadOnly) return;
    const res = await moderateReviewApi(id, {
      action,
      reason: reasonDraft.trim() || 'Admin moderation review',
    });
    if (!res.ok) {
      onStatusBanner({ tone: 'error', text: res.error || 'Review moderation failed.' });
      return;
    }
    onStatusBanner({ tone: 'info', text: `Review ${action} recorded.` });
    await loadReviews();
  };

  return (
    <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden text-xs">
      <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <Star className="w-4 h-4 text-[#A981FF]" />
            Verified Buyer Reviews Moderation
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Inspect vendor reviews and take audited moderation actions against abusive or fraudulent entries.
          </p>
        </div>
        {!isReadOnly && (
          <input
            type="text"
            value={reasonDraft}
            onChange={(e) => setReasonDraft(e.target.value)}
            placeholder="Moderation audit note..."
            className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] min-w-[220px]"
          />
        )}
      </div>

      <div className="divide-y divide-[#EAE6F0]">
        {(data?.items || []).map((rev) => (
          <div key={rev.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-semibold text-[#211B2B]">
                {rev.vendorName} · {rev.rating}/5 Stars · by {rev.reviewerName}
              </div>
              <p className="text-[#4A4356]">{rev.comment}</p>
              <div className="text-[11px] text-[#716B7B]">
                {new Date(rev.createdAt).toLocaleString()}
              </div>
            </div>
            {!isReadOnly && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleModerate(rev.id, 'approve')}
                  className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => void handleModerate(rev.id, 'flag')}
                  className="px-2.5 py-1 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] font-medium"
                >
                  Flag
                </button>
                <button
                  type="button"
                  onClick={() => void handleModerate(rev.id, 'remove')}
                  className="px-2.5 py-1 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                >
                  Remove
                </button>
              </div>
            )}
          </div>
        ))}
        {(!data || data.items.length === 0) && (
          <div className="p-6 text-center text-[#716B7B]">No vendor reviews recorded yet.</div>
        )}
      </div>
      {data && (
        <PaginationBar
          page={data.page}
          totalPages={data.totalPages}
          total={data.total}
          onPageChange={setPage}
        />
      )}
    </section>
  );
};

/* ==================== 7. NOTIFICATIONS & BIRTHDAY ENGINE ==================== */

export const NotificationsBirthdayPanel: React.FC<BasePanelProps> = ({
  isReadOnly,
  onStatusBanner,
}) => {
  const [summary, setSummary] = useState<any>(null);
  const [simDate, setSimDate] = useState('');
  const [runningSweep, setRunningSweep] = useState(false);

  const [selectedTemplateKey, setSelectedTemplateKey] = useState('bday_customer_in_app');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplActive, setTplActive] = useState(true);
  const [savingTpl, setSavingTpl] = useState(false);

  const [rewardRole, setRewardRole] = useState<'customer' | 'vendor'>('customer');
  const [rewardTitle, setRewardTitle] = useState('Annual Birthday Gift Credit');
  const [rewardAmount, setRewardAmount] = useState('5000');
  const [rewardMinOrder, setRewardMinOrder] = useState('50000');
  const [rewardExpiryDays, setRewardExpiryDays] = useState('14');
  const [rewardActive, setRewardActive] = useState(false);
  const [savingReward, setSavingReward] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const [audience, setAudience] = useState<'all_buyers' | 'all_vendors' | 'verified_vendors'>(
    'all_buyers'
  );
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  const syncTemplateEditor = useCallback(
    (templates: BirthdayTemplateDto[] | undefined, key: string) => {
      const found = (templates || []).find((t) => t.templateKey === key) || (templates || [])[0];
      if (!found) return;
      setSelectedTemplateKey(found.templateKey);
      setTplSubject(found.subject);
      setTplBody(found.bodyTemplate);
      setTplActive(found.isActive);
    },
    []
  );

  const syncRewardEditor = useCallback(
    (campaigns: BirthdayRewardCampaignDto[] | undefined, role: 'customer' | 'vendor') => {
      const found = (campaigns || []).find((c) => c.recipientRole === role);
      if (found) {
        setRewardTitle(found.title);
        setRewardAmount(String(found.creditAmountNaira));
        setRewardMinOrder(String(found.minOrderNaira));
        setRewardExpiryDays(String(found.expiryDays));
        setRewardActive(found.isActive);
      } else {
        setRewardTitle(role === 'vendor' ? 'Vendor Partner Birthday Appreciation Credit' : 'Annual Birthday Gift Credit');
        setRewardAmount('5000');
        setRewardMinOrder('50000');
        setRewardExpiryDays('14');
        setRewardActive(false);
      }
    },
    []
  );

  const loadSummary = useCallback(async () => {
    const res = await fetchBirthdayEngineSummaryApi();
    if (res.ok && res.data) {
      setSummary(res.data);
      syncTemplateEditor(res.data.templates, selectedTemplateKey);
      syncRewardEditor(res.data.rewardCampaigns, rewardRole);
    }
  }, [rewardRole, selectedTemplateKey, syncRewardEditor, syncTemplateEditor]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleRunBirthdayEngine = async (dryRun: boolean) => {
    if (isReadOnly) return;
    setRunningSweep(true);
    try {
      const res = await runBirthdayEngineApi({
        dryRun,
        simulateLagosDate: simDate.trim() || undefined,
      });
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Birthday engine run failed.' });
        return;
      }
      const r = res.data.result;
      const skippedCount = r.skippedDuplicateCount ?? r.dedupSkippedCount ?? 0;
      onStatusBanner({
        tone: 'info',
        text: `${r.dryRun ? 'Dry-run' : 'Live'} Birthday Engine (${r.lagosDate}): matched ${r.matchedCount}, delivered in-app ${r.deliveredInAppCount}, dedup-skipped ${skippedCount}, demo-suppressed ${r.suppressedExternalDemoCount}, external-failed ${r.failedExternalCount ?? 0}, credits ${r.rewardsIssuedCount ?? 0}.`,
      });
      await loadSummary();
    } finally {
      setRunningSweep(false);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const current = ((summary?.templates || []) as BirthdayTemplateDto[]).find(
      (t) => t.templateKey === selectedTemplateKey
    );
    if (!current) return;
    setSavingTpl(true);
    try {
      const res = await saveBirthdayTemplateApi({
        templateKey: current.templateKey,
        recipientRole: current.recipientRole,
        channel: current.channel,
        subject: tplSubject.trim(),
        bodyTemplate: tplBody.trim(),
        isActive: tplActive,
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Failed to save birthday template.' });
        return;
      }
      onStatusBanner({ tone: 'info', text: `Saved birthday template (${current.templateKey}).` });
      await loadSummary();
    } finally {
      setSavingTpl(false);
    }
  };

  const handleSaveRewardCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setSavingReward(true);
    try {
      const res = await saveBirthdayRewardCampaignApi({
        id: `bday-reward-${rewardRole}`,
        title: rewardTitle.trim(),
        recipientRole: rewardRole,
        creditAmountNaira: Math.max(0, Number(rewardAmount) || 0),
        minOrderNaira: Math.max(0, Number(rewardMinOrder) || 0),
        expiryDays: Math.max(1, Number(rewardExpiryDays) || 14),
        isActive: rewardActive,
      });
      if (!res.ok) {
        onStatusBanner({ tone: 'error', text: res.error || 'Failed to save birthday reward campaign.' });
        return;
      }
      onStatusBanner({
        tone: 'info',
        text: `Saved ${rewardRole} birthday reward campaign (non-withdrawable checkout credit).`,
      });
      await loadSummary();
    } finally {
      setSavingReward(false);
    }
  };

  const handleRetryDelivery = async (deliveryId: string) => {
    if (isReadOnly) return;
    setRetryingId(deliveryId);
    try {
      const res = await retryBirthdayDeliveryApi(deliveryId);
      onStatusBanner({
        tone: res.ok ? 'info' : 'warn',
        text: res.data?.message || res.error || 'Retry attempted.',
      });
      await loadSummary();
    } finally {
      setRetryingId(null);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setSendingBroadcast(true);
    try {
      const res = await sendAdminBroadcastApi({
        audience,
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
      });
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Broadcast failed.' });
        return;
      }
      setBroadcastTitle('');
      setBroadcastMessage('');
      onStatusBanner({
        tone: 'info',
        text: `Broadcast delivered in-app to ${res.data.deliveredInApp} accounts (${res.data.suppressedExternalDemo} demo external sends isolated).`,
      });
    } finally {
      setSendingBroadcast(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6F0] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Cake className="w-4 h-4 text-[#A981FF]" />
              Automated Customer &amp; Vendor Birthday Engine (Africa/Lagos)
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Day &amp; Month only (zero birth year stored), Feb 29 → Feb 28 non-leap rule, annual per-channel deduplication, optional non-withdrawable credits, and demo external isolation.
            </p>
          </div>
          <span className="font-mono font-semibold text-[#7E4EF2]">
            Lagos Date: {summary?.lagosDate || '—'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
            <div className="text-[#716B7B]">Opted-In Customers</div>
            <div className="text-lg font-semibold text-[#211B2B] font-mono tabular-nums mt-0.5">
              {summary?.optedInCustomersCount ?? summary?.optedInCount ?? 0}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
            <div className="text-[#716B7B]">Opted-In Vendors</div>
            <div className="text-lg font-semibold text-[#211B2B] font-mono tabular-nums mt-0.5">
              {summary?.optedInVendorsCount ?? 0}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
            <div className="text-[#716B7B]">Matched Today (Lagos)</div>
            <div className="text-lg font-semibold text-[#211B2B] font-mono tabular-nums mt-0.5">
              {summary?.matchedTodayCount ?? 0}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
            <div className="text-[#716B7B]">Campaign Year</div>
            <div className="text-lg font-semibold text-[#211B2B] font-mono tabular-nums mt-0.5">
              {summary?.campaignYear ?? '—'}
            </div>
          </div>
        </div>

        {!isReadOnly && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={simDate}
              onChange={(e) => setSimDate(e.target.value)}
              placeholder="Simulate Lagos date (YYYY-MM-DD)"
              className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
            />
            <button
              type="button"
              disabled={runningSweep}
              onClick={() => void handleRunBirthdayEngine(true)}
              className="px-3.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-semibold text-[#211B2B]"
            >
              Dry Run Date Preview
            </button>
            <button
              type="button"
              disabled={runningSweep}
              onClick={() => void handleRunBirthdayEngine(false)}
              className="px-3.5 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold inline-flex items-center gap-1"
            >
              <Play className="w-3.5 h-3.5" />
              Trigger Daily Birthday Sweep
            </button>
          </div>
        )}

        {(summary?.matchedTodayPreview || []).length > 0 && (
          <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] space-y-1">
            <div className="font-semibold text-[#211B2B]">
              Matched Birthday Accounts Preview ({summary.matchedTodayPreview.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {summary.matchedTodayPreview.map((m: any) => (
                <span
                  key={m.uid}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#D0BCFC] font-mono text-[11px]"
                >
                  {m.nameMasked} · {m.recipientRole || 'customer'} {m.isDemo ? '(demo)' : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {(summary?.recentDeliveries || []).length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[#EAE6F0]">
            <div className="font-semibold text-[#211B2B]">
              Recent Birthday Delivery Lifecycle Log
            </div>
            {(summary.recentDeliveries as BirthdayDeliveryDto[]).slice(0, 10).map((d) => (
              <div
                key={d.id}
                className="p-2.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-mono text-[#211B2B] font-semibold">
                    {d.userUid} · {d.recipientRole} · {d.campaignYear} · {d.channel}
                  </span>
                  <div className="text-[11px] text-[#716B7B]">
                    Template: {d.templateKey} · Stage: {d.deliveryStage} · Retries: {d.retryCount}
                    {d.rewardCreditId ? ` · Credit: ${d.rewardCreditId}` : ''}
                    {d.errorMessage ? ` · ${d.errorMessage}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded font-semibold ${
                      d.status === 'failed'
                        ? 'bg-[#FFF5F5] text-[#C53030]'
                        : d.status === 'skipped_demo'
                        ? 'bg-[#FFFBEB] text-[#92400E]'
                        : 'bg-[#ECFDF5] text-[#065F46]'
                    }`}
                  >
                    {d.status}
                  </span>
                  {!isReadOnly && d.status === 'failed' && (
                    <button
                      type="button"
                      disabled={retryingId === d.id}
                      onClick={() => void handleRetryDelivery(d.id)}
                      className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white font-semibold text-[#211B2B]"
                    >
                      {retryingId === d.id ? 'Retrying...' : 'Retry Delivery'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {!isReadOnly && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={handleSaveTemplate}
            className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Birthday Greeting Templates (Customer &amp; Vendor)
            </h3>
            <p className="text-[11px] text-[#716B7B]">
              Variables supported: <code className="font-mono">{'{{firstName}}'}</code>,{' '}
              <code className="font-mono">{'{{businessName}}'}</code>,{' '}
              <code className="font-mono">{'{{rewardNote}}'}</code>
            </p>
            <select
              aria-label="Birthday template selector"
              value={selectedTemplateKey}
              onChange={(e) => {
                setSelectedTemplateKey(e.target.value);
                syncTemplateEditor(summary?.templates, e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            >
              {((summary?.templates || []) as BirthdayTemplateDto[]).map((t) => (
                <option key={t.templateKey} value={t.templateKey}>
                  {t.recipientRole.toUpperCase()} · {t.channel} ({t.templateKey})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={tplSubject}
              onChange={(e) => setTplSubject(e.target.value)}
              placeholder="Greeting subject..."
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            />
            <textarea
              rows={3}
              required
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            />
            <label className="flex items-center gap-2 text-[#211B2B] cursor-pointer">
              <input
                type="checkbox"
                checked={tplActive}
                onChange={(e) => setTplActive(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Template active for daily scheduled sweep</span>
            </label>
            <button
              type="submit"
              disabled={savingTpl}
              className="px-4 py-2 rounded-lg bg-[#211B2B] text-white font-semibold"
            >
              {savingTpl ? 'Saving Template...' : 'Save Template'}
            </button>
          </form>

          <form
            onSubmit={handleSaveRewardCampaign}
            className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Optional Birthday Reward Credit Campaign
            </h3>
            <p className="text-[11px] text-[#716B7B]">
              Platform-funded, issued once per user per year, and strictly non-withdrawable (checkout credit only).
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Reward recipient role"
                value={rewardRole}
                onChange={(e) => {
                  const r = e.target.value as 'customer' | 'vendor';
                  setRewardRole(r);
                  syncRewardEditor(summary?.rewardCampaigns, r);
                }}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
              >
                <option value="customer">Customer Birthday Reward</option>
                <option value="vendor">Vendor Birthday Reward</option>
              </select>
              <input
                type="text"
                required
                value={rewardTitle}
                onChange={(e) => setRewardTitle(e.target.value)}
                placeholder="Campaign title"
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-[#716B7B] mb-1">Credit (NGN)</label>
                <input
                  type="number"
                  min={0}
                  value={rewardAmount}
                  onChange={(e) => setRewardAmount(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#716B7B] mb-1">Min Order (NGN)</label>
                <input
                  type="number"
                  min={0}
                  value={rewardMinOrder}
                  onChange={(e) => setRewardMinOrder(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#716B7B] mb-1">Expiry (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={rewardExpiryDays}
                  onChange={(e) => setRewardExpiryDays(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[#211B2B] cursor-pointer">
              <input
                type="checkbox"
                checked={rewardActive}
                onChange={(e) => setRewardActive(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Activate automatic once-per-year birthday checkout credit</span>
            </label>
            <button
              type="submit"
              disabled={savingReward}
              className="px-4 py-2 rounded-lg bg-[#A981FF] text-white font-semibold"
            >
              {savingReward ? 'Saving Reward...' : 'Save Reward Campaign'}
            </button>
          </form>
        </div>
      )}

      {!isReadOnly && (
        <form
          onSubmit={handleBroadcast}
          className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3"
        >
          <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#A981FF]" />
            Platform Notification Broadcast
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              aria-label="Broadcast audience"
              value={audience}
              onChange={(e) => setAudience(e.target.value as any)}
              className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            >
              <option value="all_buyers">All Customers</option>
              <option value="all_vendors">All Vendors</option>
              <option value="verified_vendors">CAC-Approved Vendors Only</option>
            </select>
            <input
              type="text"
              required
              minLength={3}
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
              placeholder="Broadcast headline..."
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
            />
          </div>
          <textarea
            rows={2}
            required
            minLength={6}
            value={broadcastMessage}
            onChange={(e) => setBroadcastMessage(e.target.value)}
            placeholder="Message body (all demo accounts are isolated from external email/SMS providers)..."
            className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
          />
          <button
            type="submit"
            disabled={sendingBroadcast}
            className="px-4 py-2 rounded-lg bg-[#211B2B] text-white font-semibold inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5 text-[#D0BCFC]" />
            {sendingBroadcast ? 'Dispatching...' : 'Dispatch Broadcast'}
          </button>
        </form>
      )}
    </div>
  );
};

/* ==================== 8. FINANCE LEDGER, BACHS PAYOUTS & RESERVES ==================== */

export const FinanceLedgerWebhooksPanel: React.FC<BasePanelProps> = ({
  isReadOnly,
  staffProfile,
  onStatusBanner,
  onRefreshGlobal,
}) => {
  const [ledgerPage, setLedgerPage] = useState(1);
  const [webhookPage, setWebhookPage] = useState(1);
  const [ledgerData, setLedgerData] = useState<any>(null);
  const [webhooksData, setWebhooksData] = useState<PaginatedResult<any> | null>(null);
  const [payoutBatches, setPayoutBatches] = useState<PayoutBatchDto[]>([]);
  const [reserves, setReserves] = useState<VendorReserveDto[]>([]);
  const [batchPreview, setBatchPreview] = useState<Record<string, any> | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [checkingBachs, setCheckingBachs] = useState(false);
  const [reserveVendorId, setReserveVendorId] = useState('v1');
  const [reserveType, setReserveType] = useState<'rolling' | 'fixed_hold' | 'negative_liability'>('rolling');
  const [reserveAmount, setReserveAmount] = useState('');
  const [reserveReason, setReserveReason] = useState('');
  const [reconcileRef, setReconcileRef] = useState('');
  const [reconciling, setReconciling] = useState(false);

  const canApproveFinance =
    !isReadOnly && hasStaffPermission(staffProfile, 'finance_payments', 'approve');

  const loadFinanceData = useCallback(async () => {
    const [lRes, wRes, bRes, rRes] = await Promise.all([
      fetchAdminFinanceLedgerApi({ page: ledgerPage, pageSize: 12 }),
      fetchAdminWebhooksApi({ page: webhookPage, pageSize: 12 }),
      fetchAdminPayoutBatchesApi(15),
      fetchAdminReservesApi(),
    ]);
    if (lRes.ok && lRes.data) setLedgerData(lRes.data);
    if (wRes.ok && wRes.data) setWebhooksData(wRes.data);
    if (bRes.ok && bRes.data?.batches) setPayoutBatches(bRes.data.batches);
    if (rRes.ok && rRes.data?.reserves) setReserves(rRes.data.reserves);
  }, [ledgerPage, webhookPage]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !reconcileRef.trim()) return;
    setReconciling(true);
    try {
      const res = await reconcilePaymentReferenceApi(reconcileRef.trim());
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Reconciliation lookup failed.' });
        return;
      }
      onStatusBanner({
        tone: 'info',
        text: `Reference ${res.data.reference}: local=${res.data.localStatus}${
          res.data.bachsStatus ? `, Bachs=${res.data.bachsStatus}` : ''
        } (${res.data.mode || 'verified'}).`,
      });
    } finally {
      setReconciling(false);
    }
  };

  const handleRunBatch = async (dryRun: boolean) => {
    if (isReadOnly) return;
    setBatchBusy(true);
    try {
      const res = await runAdminPayoutBatchApi({ dryRun });
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Bachs batch operation failed.' });
        return;
      }
      if (dryRun) {
        setBatchPreview(res.data.result);
        onStatusBanner({
          tone: 'info',
          text: `Dry-run complete: ${res.data.result.eligibleOrdersCount} eligible order(s) across ${res.data.result.eligibleVendorsCount} vendor(s).`,
        });
      } else {
        setBatchPreview(null);
        await loadFinanceData();
        await onRefreshGlobal();
        onStatusBanner({
          tone: 'info',
          text: `Bachs daily payout batch ${res.data.result.batchId} (${res.data.result.status}) disbursed ${formatNaira(res.data.result.totalPayoutNaira || 0)}.`,
        });
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const handleVerifyBachs = async () => {
    setCheckingBachs(true);
    try {
      const res = await verifyBachsConfigApi();
      if (!res.ok || !res.data) {
        onStatusBanner({ tone: 'error', text: res.error || 'Bachs credential check failed.' });
        return;
      }
      onStatusBanner({
        tone: res.data.verification.verified ? 'info' : 'warn',
        text: res.data.verification.message,
      });
    } finally {
      setCheckingBachs(false);
    }
  };

  const handleCreateReserve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const amt = Number(reserveAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const res = await createAdminReserveApi({
      vendorId: reserveVendorId.trim(),
      reserveType,
      amountNaira: amt,
      reason: reserveReason.trim(),
    });
    if (!res.ok) {
      onStatusBanner({ tone: 'error', text: res.error || 'Unable to create vendor reserve.' });
      return;
    }
    setReserveAmount('');
    setReserveReason('');
    await loadFinanceData();
    onStatusBanner({ tone: 'info', text: `Created ${reserveType} reserve for vendor ${reserveVendorId}.` });
  };

  const handleReleaseReserve = async (id: string) => {
    const res = await releaseAdminReserveApi(id, 'Finance checker reserve release verified.');
    if (!res.ok) {
      onStatusBanner({ tone: 'error', text: res.error || 'Unable to release reserve.' });
      return;
    }
    await loadFinanceData();
    onStatusBanner({ tone: 'info', text: `Released reserve ${id}.` });
  };

  return (
    <div className="space-y-6 text-xs">
      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6F0] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#A981FF]" />
              Double-Entry Ledger &amp; Bachs Reference Reconciliation
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Verify 24-hour platform settlement holds, 3-party Bachs fee splits, debit/credit journal entries, and server-side Bachs checkout records.
            </p>
          </div>
          {!isReadOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={checkingBachs}
                onClick={() => void handleVerifyBachs()}
                className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F] font-semibold"
              >
                {checkingBachs ? 'Checking Bachs...' : 'Verify Bachs SDK'}
              </button>
              <form onSubmit={handleReconcile} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={reconcileRef}
                  onChange={(e) => setReconcileRef(e.target.value)}
                  placeholder="Bachs ref (e.g. UR-BCH-...)"
                  className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
                />
                <button
                  type="submit"
                  disabled={reconciling}
                  className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                >
                  {reconciling ? 'Checking...' : 'Reconcile Ref'}
                </button>
              </form>
            </div>
          )}
        </div>

        {(ledgerData?.accounts || []).length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {ledgerData.accounts.map((acc: any) => {
              const availableNaira = Number(acc.availableBalanceNaira ?? acc.balanceNaira ?? 0);
              const heldNaira = Number(acc.heldBalanceNaira ?? 0);
              const displayTitle =
                acc.name ||
                (acc.ownerType === 'vendor'
                  ? `Vendor Clearing (${acc.ownerId})`
                  : String(acc.accountType || acc.accountCode || 'Platform Account')
                      .replace(/_/g, ' ')
                      .replace(/\b\w/g, (c) => c.toUpperCase()));
              return (
                <div key={acc.id} className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                  <div className="text-[11px] font-mono text-[#716B7B]">
                    {acc.accountCode || acc.code || acc.id} · {acc.accountType}
                  </div>
                  <div className="font-semibold text-[#211B2B] mt-0.5">{displayTitle}</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#7E4EF2] mt-1">
                    {formatNaira(availableNaira)}
                  </div>
                  {heldNaira > 0 && (
                    <div className="text-[11px] text-[#716B7B] font-mono tabular-nums mt-0.5">
                      Held in Escrow: {formatNaira(heldNaira)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="overflow-x-auto border border-[#EAE6F0] rounded-xl">
          <table className="w-full text-left">
            <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
              <tr>
                <th className="py-2 px-3 font-medium">Entry</th>
                <th className="py-2 px-3 font-medium">Direction</th>
                <th className="py-2 px-3 font-medium">Amount</th>
                <th className="py-2 px-3 font-medium">Narration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6F0]">
              {(ledgerData?.entries?.items || []).map((e: any) => (
                <tr key={e.id}>
                  <td className="py-2 px-3 font-mono text-[11px]">
                    {e.category || e.referenceType || 'entry'}:{' '}
                    {e.transactionRef || e.referenceId || e.orderId || e.id}
                  </td>
                  <td className="py-2 px-3 uppercase font-semibold">
                    {e.entryType || e.direction || 'credit'}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums">
                    {formatNaira(e.amountNaira ?? 0)}
                  </td>
                  <td className="py-2 px-3 text-[#4A4356]">
                    {e.description || e.narration || '—'}
                  </td>
                </tr>
              ))}
              {(!ledgerData?.entries?.items || ledgerData.entries.items.length === 0) && (
                <tr>
                  <td colSpan={4} className="py-5 text-center text-[#716B7B]">
                    No ledger journal entries recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {ledgerData?.entries && (
            <PaginationBar
              page={ledgerData.entries.page}
              totalPages={ledgerData.entries.totalPages}
              total={ledgerData.entries.total}
              onPageChange={setLedgerPage}
            />
          )}
        </div>
      </section>

      {/* Daily Bachs Payout Batches & Vendor Reserves */}
      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6F0] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Daily Bachs Payout Batches &amp; Vendor Reserves
            </h3>
            <p className="text-[#716B7B] mt-0.5">
              24-hour inspection + delivery confirmation gate · Configured Bachs processing fee allocation · Rolling reserves &amp; refund liability offsets.
            </p>
          </div>
          {!isReadOnly && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void handleRunBatch(true)}
                className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F] font-semibold"
              >
                Dry-Run Daily Batch
              </button>
              {canApproveFinance && (
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void handleRunBatch(false)}
                  className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                >
                  Execute Payout Batch
                </button>
              )}
            </div>
          )}
        </div>

        {batchPreview && (
          <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] space-y-1.5">
            <div className="font-semibold text-[#30102F]">
              Batch Dry-Run Preview ({batchPreview.batchDate}) —{' '}
              {batchPreview.eligibleOrdersCount} order(s) across{' '}
              {batchPreview.eligibleVendorsCount} vendor(s) · Net:{' '}
              {formatNaira(batchPreview.totalNetPayoutNaira || 0)}
            </div>
            {(batchPreview.plans || []).map((p: any) => (
              <div key={p.vendorId} className="text-[11px] text-[#4A4356]">
                {p.vendorName}: {p.holdsCount} order(s) · Gross {formatNaira(p.grossAmountNaira)} ·
                Fee -{formatNaira(p.commissionNaira)} · Gateway share -{formatNaira(p.processingShareNaira)} ·
                Reserve -{formatNaira(p.reserveDeductedNaira + p.negativeOffsetNaira)} ·
                Payout Fee -{formatNaira(p.payoutFeeVendorNaira)} →{' '}
                <strong>{formatNaira(p.netPayoutNaira)}</strong>
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto border border-[#EAE6F0] rounded-xl">
          <table className="w-full text-left">
            <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
              <tr>
                <th className="py-2 px-3 font-medium">Batch / Date</th>
                <th className="py-2 px-3 font-medium">Orders</th>
                <th className="py-2 px-3 font-medium">Net Payout</th>
                <th className="py-2 px-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6F0]">
              {payoutBatches.map((b) => (
                <tr key={b.id}>
                  <td className="py-2 px-3 font-mono text-[11px]">
                    {b.batchDate} · {b.id}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums">{b.totalOrdersCount}</td>
                  <td className="py-2 px-3 font-mono tabular-nums font-semibold">
                    {formatNaira(b.totalPayoutNaira)}
                  </td>
                  <td className="py-2 px-3 capitalize">{b.status.replace(/_/g, ' ')}</td>
                </tr>
              ))}
              {payoutBatches.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-[#716B7B]">
                    No daily Bachs payout batches executed yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {!isReadOnly && (
            <form onSubmit={handleCreateReserve} className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5">
              <div className="font-semibold text-[#211B2B]">Create Vendor Reserve / Liability</div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={reserveVendorId}
                  onChange={(e) => setReserveVendorId(e.target.value)}
                  placeholder="Vendor ID (v1)"
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono"
                />
                <select
                  value={reserveType}
                  onChange={(e) => setReserveType(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  <option value="rolling">Rolling Reserve</option>
                  <option value="fixed_hold">Fixed Hold</option>
                  <option value="negative_liability">Refund Offset</option>
                </select>
                <input
                  type="number"
                  min={100}
                  required
                  value={reserveAmount}
                  onChange={(e) => setReserveAmount(e.target.value)}
                  placeholder="Amount (₦)"
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  minLength={5}
                  required
                  value={reserveReason}
                  onChange={(e) => setReserveReason(e.target.value)}
                  placeholder="Audit reason (5+ chars)..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold"
                >
                  Apply Reserve
                </button>
              </div>
            </form>
          )}

          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2 max-h-48 overflow-y-auto">
            <div className="font-semibold text-[#211B2B]">Vendor Reserves ({reserves.length})</div>
            {reserves.length === 0 ? (
              <div className="text-[#716B7B]">No vendor reserves currently recorded.</div>
            ) : (
              reserves.map((r) => (
                <div
                  key={r.id}
                  className="p-2 rounded-lg bg-white border border-[#EAE6F0] flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-[#211B2B]">
                      {r.vendorId} · {r.reserveType.replace(/_/g, ' ')} ({r.status})
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      Remaining {formatNaira(r.remainingNaira)} · {r.reason}
                    </div>
                  </div>
                  {canApproveFinance && r.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void handleReleaseReserve(r.id)}
                      className="px-2.5 py-1 rounded-lg bg-[#F5F0FF] text-[#30102F] font-semibold"
                    >
                      Release
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EAE6F0]">
          <h3 className="text-sm font-semibold text-[#211B2B]">Bachs Webhook Delivery Log</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
              <tr>
                <th className="py-2 px-4 font-medium">Event / Reference</th>
                <th className="py-2 px-4 font-medium">Signature</th>
                <th className="py-2 px-4 font-medium">Status</th>
                <th className="py-2 px-4 font-medium">Received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6F0]">
              {(webhooksData?.items || []).map((ev) => (
                <tr key={ev.id}>
                  <td className="py-2 px-4 font-mono text-[11px]">
                    {ev.eventType} · {ev.reference || ev.providerEventId || ev.id}
                  </td>
                  <td className="py-2 px-4">
                    {ev.signatureValid ? 'HMAC Valid' : 'Invalid'}
                  </td>
                  <td className="py-2 px-4 capitalize">{ev.processingStatus}</td>
                  <td className="py-2 px-4 text-[#716B7B] tabular-nums">
                    {new Date(ev.receivedAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {(!webhooksData || webhooksData.items.length === 0) && (
                <tr>
                  <td colSpan={4} className="py-5 text-center text-[#716B7B]">
                    No payment webhook events logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {webhooksData && (
          <PaginationBar
            page={webhooksData.page}
            totalPages={webhooksData.totalPages}
            total={webhooksData.total}
            onPageChange={setWebhookPage}
          />
        )}
      </section>
    </div>
  );
};

/* ==================== 9. ACTIVITY & SENSITIVE ACCESS LOGS ==================== */

export const ActivityMonitoringPanel: React.FC = () => {
  const [page, setPage] = useState(1);
  const [department, setDepartment] = useState('');
  const [data, setData] = useState<any>(null);

  const loadActivity = useCallback(async () => {
    const res = await fetchAdminActivityApi({
      department: department || undefined,
      page,
      pageSize: 15,
    });
    if (res.ok && res.data) setData(res.data);
  }, [department, page]);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  return (
    <div className="space-y-6 text-xs">
      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#A981FF]" />
              Activity Monitoring, Audit Trail &amp; Sensitive Data Access
            </h2>
          </div>
          <select
            aria-label="Filter activity by department"
            value={department}
            onChange={(e) => {
              setPage(1);
              setDepartment(e.target.value);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
          >
            <option value="">All Departments</option>
            <option value="vendor_marketplace">Vendor &amp; Compliance</option>
            <option value="orders_operations">Orders &amp; Delivery</option>
            <option value="finance_payments">Finance &amp; Ledger</option>
            <option value="support_disputes">Support &amp; Disputes</option>
            <option value="technical_platform">Technical &amp; Platform</option>
          </select>
        </div>

        <div className="divide-y divide-[#EAE6F0]">
          {(data?.auditLogs?.items || []).map((log: any) => (
            <div key={log.id} className="px-5 py-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-semibold text-[#211B2B]">
                  {log.action.replace(/_/g, ' ')} ·{' '}
                  <span className="font-normal text-[#716B7B]">
                    {log.department} · {log.targetType}:{log.targetId}
                  </span>
                </div>
                <div className="text-[#4A4356]">{log.reason}</div>
                <div className="text-[11px] font-mono text-[#716B7B]">
                  Actor: {log.actorId} ({log.actorRole})
                </div>
              </div>
              <span className="text-[11px] text-[#716B7B] tabular-nums">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
        {data?.auditLogs && (
          <PaginationBar
            page={data.auditLogs.page}
            totalPages={data.auditLogs.totalPages}
            total={data.auditLogs.total}
            onPageChange={setPage}
          />
        )}
      </section>

      <section className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[#211B2B]">
          Sensitive Data &amp; Transcript Access Audit Log ({(data?.sensitiveAccessLogs || []).length})
        </h3>
        <div className="space-y-2">
          {(data?.sensitiveAccessLogs || []).slice(0, 12).map((s: any) => (
            <div
              key={s.id}
              className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <span className="font-semibold text-[#211B2B]">{s.targetType}</span> ·{' '}
                <span className="font-mono text-[#7E4EF2]">{s.targetId}</span> — {s.reason}
              </div>
              <span className="text-[11px] text-[#716B7B]">
                {s.actorUid} · {new Date(s.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
          {(!data?.sensitiveAccessLogs || data.sensitiveAccessLogs.length === 0) && (
            <div className="text-[#716B7B]">No sensitive PII/transcript reveals logged yet.</div>
          )}
        </div>
      </section>
    </div>
  );
};

/* ==================== 10. INVESTIGATIONS & AUDITED TRANSCRIPTS ==================== */

export const InvestigationsPanel: React.FC<BasePanelProps> = ({
  isReadOnly,
  onStatusBanner,
}) => {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);

  const [showNewForm, setShowNewForm] = useState(false);
  const [title, setTitle] = useState('');
  const [caseType, setCaseType] = useState<
    'dispute' | 'fraud_review' | 'account_restriction' | 'nin_duplicate' | 'safety_escalation'
  >('fraud_review');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [subjectType, setSubjectType] = useState<'user' | 'vendor' | 'order' | 'conversation'>('user');
  const [subjectId, setSubjectId] = useState('');
  const [conversationIdInput, setConversationIdInput] = useState('');
  const [summary, setSummary] = useState('');

  const [noteDraft, setNoteDraft] = useState('');
  const [nextCaseStatus, setNextCaseStatus] = useState<
    'open' | 'investigating' | 'awaiting_action' | 'closed'
  >('investigating');

  const [transcriptReason, setTranscriptReason] = useState('');
  const [revealedTranscript, setRevealedTranscript] = useState<any>(null);

  const loadInvestigations = useCallback(async () => {
    const res = await fetchAdminInvestigationsApi({ page, pageSize: 12 });
    if (res.ok && res.data) setData(res.data);
  }, [page]);

  useEffect(() => {
    void loadInvestigations();
  }, [loadInvestigations]);

  const openCaseDetail = async (id: string) => {
    setRevealedTranscript(null);
    const res = await fetchInvestigationDetailApi(id);
    if (!res.ok || !res.data) {
      onStatusBanner({ tone: 'error', text: res.error || 'Could not load case detail.' });
      return;
    }
    setSelectedCaseId(id);
    setDetail(res.data);
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const res = await createInvestigationCaseApi({
      title: title.trim(),
      caseType,
      severity,
      subjectType,
      subjectId: subjectId.trim(),
      conversationId: conversationIdInput.trim() || undefined,
      summary: summary.trim(),
    });
    if (!res.ok || !res.data) {
      onStatusBanner({ tone: 'error', text: res.error || 'Could not create investigation case.' });
      return;
    }
    setShowNewForm(false);
    setTitle('');
    setSubjectId('');
    setConversationIdInput('');
    setSummary('');
    onStatusBanner({ tone: 'info', text: `Opened Investigation Case ${res.data.caseNumber}.` });
    await loadInvestigations();
    await openCaseDetail(res.data.id);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCaseId || isReadOnly) return;
    const res = await addInvestigationNoteApi(selectedCaseId, {
      note: noteDraft.trim(),
      nextStatus: nextCaseStatus,
    });
    if (!res.ok) {
      onStatusBanner({ tone: 'error', text: res.error || 'Could not save case note.' });
      return;
    }
    setNoteDraft('');
    onStatusBanner({ tone: 'info', text: 'Case note appended cleanly.' });
    await Promise.all([loadInvestigations(), openCaseDetail(selectedCaseId)]);
  };

  const handleRevealTranscript = async () => {
    if (!selectedCaseId || isReadOnly) return;
    const res = await revealInvestigationMessagesApi(selectedCaseId, transcriptReason.trim());
    if (!res.ok || !res.data) {
      onStatusBanner({ tone: 'error', text: res.error || 'Transcript reveal blocked.' });
      return;
    }
    setRevealedTranscript(res.data);
    setTranscriptReason('');
    onStatusBanner({
      tone: 'info',
      text: `Audited chat transcript revealed for ${res.data.caseNumber}. Logged in sensitive access ledger.`,
    });
    await openCaseDetail(selectedCaseId);
  };

  return (
    <div className="space-y-6 text-xs">
      <section className="bg-white rounded-xl border border-[#EAE6F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#A981FF]" />
              Risk, Fraud &amp; Escalated Investigation Cases
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Private chat transcripts are hidden by default and require an active non-closed case plus an 8+ character audit reason.
            </p>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              {showNewForm ? 'Close Form' : 'Open Investigation Case'}
            </button>
          )}
        </div>

        {showNewForm && !isReadOnly && (
          <form onSubmit={handleCreateCase} className="p-5 bg-[#FAF9FC] border-b border-[#EAE6F0] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                minLength={4}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Case title..."
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              />
              <select
                value={caseType}
                onChange={(e) => setCaseType(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="fraud_review">Fraud Review</option>
                <option value="dispute">Dispute Investigation</option>
                <option value="account_restriction">Account Restriction</option>
                <option value="nin_duplicate">Duplicate NIN Alert</option>
                <option value="safety_escalation">Safety Escalation</option>
              </select>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="low">Low Severity</option>
                <option value="medium">Medium Severity</option>
                <option value="high">High Severity</option>
                <option value="critical">Critical Severity</option>
              </select>
              <select
                value={subjectType}
                onChange={(e) => setSubjectType(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="user">Customer UID</option>
                <option value="vendor">Vendor ID</option>
                <option value="order">Order ID</option>
                <option value="conversation">Conversation ID</option>
              </select>
              <input
                type="text"
                required
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                placeholder="Target UID / ID"
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white font-mono"
              />
            </div>
            <input
              type="text"
              value={conversationIdInput}
              onChange={(e) => setConversationIdInput(e.target.value)}
              placeholder="Optional Linked Transaction Conversation ID (e.g. conv-1)"
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white font-mono"
            />
            <textarea
              rows={2}
              required
              minLength={6}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Summary of investigative trigger..."
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#211B2B] text-white font-semibold"
            >
              Create Investigation Case
            </button>
          </form>
        )}

        <div className="divide-y divide-[#EAE6F0]">
          {(data?.cases?.items || []).map((c: InvestigationCaseDto) => (
            <div
              key={c.id}
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#FAF9FC]"
            >
              <div>
                <div className="font-semibold text-[#211B2B]">
                  <span className="font-mono text-[#7E4EF2] mr-2">{c.caseNumber}</span>
                  {c.title}
                </div>
                <div className="text-[11px] text-[#716B7B]">
                  {c.caseType.replace(/_/g, ' ')} · Severity: {c.severity} · Subject: {c.subjectType}:{c.subjectId}
                  {c.conversationId ? ` · Conv: ${c.conversationId}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="capitalize font-medium text-[#211B2B]">
                  {c.status.replace(/_/g, ' ')}
                </span>
                <button
                  type="button"
                  onClick={() => void openCaseDetail(c.id)}
                  className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] font-medium text-[#211B2B]"
                >
                  Open Case
                </button>
              </div>
            </div>
          ))}
          {(!data?.cases?.items || data.cases.items.length === 0) && (
            <div className="p-6 text-center text-[#716B7B]">No investigation cases filed yet.</div>
          )}
        </div>
        {data?.cases && (
          <PaginationBar
            page={data.cases.page}
            totalPages={data.cases.totalPages}
            total={data.cases.total}
            onPageChange={setPage}
          />
        )}
      </section>

      {detail?.caseRecord && (
        <section className="bg-white rounded-xl border border-[#D0BCFC] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EAE6F0] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#211B2B]">
                {detail.caseRecord.caseNumber} · {detail.caseRecord.title}
              </h3>
              <p className="text-[#4A4356] mt-0.5">{detail.caseRecord.summary}</p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] font-medium capitalize">
              {detail.caseRecord.status.replace(/_/g, ' ')}
            </span>
          </div>

          {!isReadOnly &&
            detail.caseRecord.conversationId &&
            detail.caseRecord.status !== 'closed' && (
              <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-2">
                <div className="font-semibold text-[#211B2B] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#92400E]" />
                  Audited Conversation Transcript Access ({detail.caseRecord.conversationId})
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={transcriptReason}
                    onChange={(e) => setTranscriptReason(e.target.value)}
                    placeholder="Mandatory audit justification (8+ chars)..."
                    className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <button
                    type="button"
                    disabled={transcriptReason.trim().length < 8}
                    onClick={() => void handleRevealTranscript()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold disabled:opacity-45 inline-flex items-center gap-1"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#D0BCFC]" />
                    Reveal Transcript (Audited)
                  </button>
                </div>
              </div>
            )}

          {revealedTranscript && (
            <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#D0BCFC] space-y-2">
              <div className="font-semibold text-[#211B2B]">
                Transcript: {revealedTranscript.orderNumber || revealedTranscript.conversationId} (
                {revealedTranscript.buyerName} ↔ {revealedTranscript.vendorName})
              </div>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {(revealedTranscript.messages || []).map((m: any) => (
                  <div key={m.id} className="p-2.5 rounded-lg bg-white border border-[#EAE6F0]">
                    <div className="text-[11px] font-semibold text-[#7E4EF2]">
                      {m.senderRole || m.sender} · {m.riskLevel ? `Risk: ${m.riskLevel}` : 'Standard'}
                    </div>
                    <div className="text-[#211B2B] mt-0.5">{m.text}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="font-semibold text-[#211B2B]">Case Investigator Notes ({(detail.notes || []).length})</div>
            {(detail.notes || []).map((n: any) => (
              <div key={n.id} className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] font-semibold text-[#211B2B]">
                  {n.authorName} · {new Date(n.createdAt).toLocaleString()}
                </div>
                <div className="text-[#4A4356] mt-0.5">{n.note}</div>
              </div>
            ))}
          </div>

          {!isReadOnly && (
            <form onSubmit={handleAddNote} className="flex flex-wrap gap-2 pt-2 border-t border-[#EAE6F0]">
              <select
                value={nextCaseStatus}
                onChange={(e) => setNextCaseStatus(e.target.value as any)}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
              >
                <option value="open">Open</option>
                <option value="investigating">Investigating</option>
                <option value="awaiting_action">Awaiting Action</option>
                <option value="closed">Close Case</option>
              </select>
              <input
                type="text"
                required
                minLength={3}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Add investigator note..."
                className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
              />
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
              >
                Append Note
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
};
