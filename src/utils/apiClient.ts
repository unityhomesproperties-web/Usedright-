import type {
  AppNotification,
  CartItem,
  CategoryConfig,
  ChatAttachmentRecord,
  ChatEvidenceTag,
  ChatMessage,
  CompatibleAccessoryCandidateDto,
  CustomiseRequestDto,
  CustomiseServiceDto,
  DeliveryConfig,
  DeliveryMethod,
  DeviceListing,
  DisputeReason,
  DisputeRecord,
  DisputeResolutionType,
  DisputeStatus,
  GiftOrderDetails,
  MarketplaceState,
  ModerationFlag,
  Order,
  ParentOrderRecord,
  PayerInfoRecord,
  PaymentHold,
  PlatformConfig,
  PlatformFeeConfig,
  PolicyDocument,
  RecipientComplaintCategory,
  RecipientComplaintRecord,
  ReturnCaseDto,
  SellerVerificationState,
  StarterPackDto,
  ThirdPartyPayerDeclaration,
  VendorStorefront,
  WarrantyClaim,
  WarrantyClaimCategory,
  WarrantyClaimStatus,
  WarrantyPolicyConfig,
  WishlistItemRecord,
} from '../types/marketplace';
import type {
  MultiVendorCheckoutQuote,
  RecipientSafeOrderView,
  VendorSearchResultItem,
} from './marketplace';
import type {
  AdminRolePresetId,
  AdminSectionId,
  DepartmentScope,
  MakerCheckerApprovalItem,
  MakerCheckerThresholds,
  StaffHierarchyRole,
  StaffPermissionsMap,
  StaffProfileDto,
} from '../server/governance';

// Session bearer token is kept strictly in JS memory (never localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

export function setAuthSessionToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthSessionToken(): string | null {
  return inMemoryAuthToken;
}

export interface AuthUserSessionPayload {
  uid: string;
  email: string;
  name: string;
  phone: string;
  state: string;
  role: string;
  isSuspended: boolean;
  sessionVersion: number;
  mfaEnabled: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  primaryContactChannel?: 'phone' | 'email';
  ninStatus?: string;
  ninLast4?: string | null;
  livenessStatus?: string;
  faceMatchStatus?: string;
  profileAvatarFileId?: string | null;
  birthDay?: number | null;
  birthMonth?: number | null;
  birthdayOptIn?: boolean;
  marketingOptIn?: boolean;
  lastBirthdayNotifiedYear?: number | null;
  restrictionStatus?: string;
  restrictionReason?: string | null;
  isDemo?: boolean;
}

export interface AuthSessionResponse {
  ok: boolean;
  token: string;
  expiresAt: string;
  user: AuthUserSessionPayload;
  staffProfile: StaffProfileDto | null;
  accessibleDepartments: DepartmentScope[];
  allowedAdminSections?: AdminSectionId[];
  rolePreset?: AdminRolePresetId;
  isReadOnlyAuditor?: boolean;
  isPlatformOwner?: boolean;
}

export interface CommandCentrePayload {
  ok: boolean;
  isExecutive: boolean;
  accessibleDepartments: DepartmentScope[];
  kpis: {
    totalGmvNaira: number;
    heldFundsNaira: number;
    settledRevenueNaira: number;
    ordersCount: number;
    activeDisputesCount: number;
    pendingVendorKycCount: number;
    pendingApprovalsCount: number;
    pendingSettlementsCount: number;
    openModerationFlagsCount: number;
    overdueDispatchCount: number;
    stalledDisputesCount: number;
  };
  approvals: MakerCheckerApprovalItem[];
  staffProfiles: StaffProfileDto[];
  auditLogs: {
    id: number;
    actorId: string;
    actorRole: string;
    department: string;
    action: string;
    targetType: string;
    targetId: string;
    beforeState: Record<string, unknown> | null;
    afterState: Record<string, unknown> | null;
    reason: string;
    approvalId?: string | null;
    approverId?: string | null;
    executionStatus: string;
    createdAt: string;
  }[];
  thresholds: MakerCheckerThresholds;
  systemAlerts: {
    id: string;
    severity: 'info' | 'warning' | 'critical';
    source: string;
    title: string;
    detail: string;
    createdAt: string;
    resolved: boolean;
  }[];
  holdSummaries: (PaymentHold & { honestHoldLabel: string })[];
}

export interface ApiResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  backendUnavailable?: boolean;
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  return headers;
}

async function parseJsonSafe<T>(res: Response): Promise<{ parsed?: T; isJson: boolean }> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!text) return { isJson: contentType.includes('application/json') };
  try {
    return { parsed: JSON.parse(text) as T, isJson: true };
  } catch {
    return { isJson: false };
  }
}

async function requestJson<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  body?: unknown
): Promise<ApiResponse<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: buildAuthHeaders(body !== undefined ? { 'Content-Type': 'application/json' } : undefined),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const { parsed, isJson } = await parseJsonSafe<T & { error?: string }>(res);
    if (!isJson && (res.status === 404 || res.status === 405 || res.ok)) {
      return {
        ok: false,
        status: res.status,
        error: 'Backend API is not available in static hosting mode.',
        backendUnavailable: true,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: parsed?.error || `HTTP ${res.status}`,
        backendUnavailable: res.status === 404 && !isJson,
      };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message, backendUnavailable: true };
  }
}

const postJson = <T>(url: string, body: unknown) => requestJson<T>('POST', url, body);
const patchJson = <T>(url: string, body: unknown) => requestJson<T>('PATCH', url, body);
const putJson = <T>(url: string, body: unknown) => requestJson<T>('PUT', url, body);
const deleteJson = <T>(url: string, body?: unknown) => requestJson<T>('DELETE', url, body);
const getJson = <T>(url: string) => requestJson<T>('GET', url);

// ========== AUTHENTICATION & SESSION APIS ==========

export function firebaseLoginApi(idToken: string) {
  return postJson<AuthSessionResponse>('/api/auth/firebase', { idToken });
}

export function loginWithPasswordApi(payload: { email: string; password: string }) {
  return postJson<AuthSessionResponse>('/api/auth/login', payload);
}

export function registerAccountApi(payload: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  state?: string;
  city?: string;
  accountType: 'customer' | 'vendor';
  registeredBusinessName?: string;
  businessName?: string;
  storeName?: string;
  cacType?: 'BN' | 'RC' | 'IT' | 'LP' | 'LLP' | 'OTHER';
  cacNumber?: string;
  websiteUrl?: string;
  applicantFullName?: string;
  applicantPosition?: string;
  businessEmail?: string;
  businessPhone?: string;
  authorityConfirmed?: boolean;
  agreementAccepted?: boolean;
  termsAccepted?: boolean;
  businessType?: 'registered_business';
  socialLinks?: unknown[];
  alternativeManualVerification?: boolean;
  alternativeManualReason?: string;
  birthDay?: number | null;
  birthMonth?: number | null;
  birthdayOptIn?: boolean;
  marketingOptIn?: boolean;
  returnPolicy30DayAccepted?: boolean;
  additionalWarrantyMonths?: 0 | 3 | 6 | 12;
  warrantyCoverage?: string;
  warrantyExclusions?: string;
  warrantyCommitmentConfirmed?: boolean;
}) {
  return postJson<AuthSessionResponse & { vendorApplicationId?: string | null }>('/api/auth/register', payload);
}

export function demoPersonaLoginApi(email: string) {
  return postJson<AuthSessionResponse>('/api/auth/demo-login', { email });
}

export function fetchCurrentUserApi() {
  return getJson<{
    ok: boolean;
    user: AuthUserSessionPayload;
    staffProfile: StaffProfileDto | null;
    accessibleDepartments: DepartmentScope[];
    allowedAdminSections?: AdminSectionId[];
    rolePreset?: AdminRolePresetId;
    isReadOnlyAuditor?: boolean;
  }>('/api/auth/me');
}

export function logoutApi() {
  return postJson<{ ok: boolean }>('/api/auth/logout', {});
}

export function fetchScopedMarketplaceStateApi() {
  return getJson<MarketplaceState>('/api/state');
}

// ========== CHECKOUT, ORDERS & DELIVERY ==========

export type CampaignType =
  | 'product_discount'
  | 'flash_sale'
  | 'black_friday'
  | 'starter_pack'
  | 'free_delivery'
  | 'combo_deal'
  | 'free_gift_accessory'
  | 'buy_more_save_more'
  | 'cashback'
  | 'loyalty_seasonal'
  | 'referral_reward';

export type CampaignFundingSource =
  | 'vendor_funded'
  | 'usedright_funded'
  | 'shared_funded'
  | 'partner_funded';

export interface CampaignDto {
  id: string;
  vendorId: string | null;
  vendorName?: string;
  title: string;
  campaignType: CampaignType;
  discountType: 'fixed' | 'percentage' | 'free_delivery' | 'cashback' | 'free_gift' | 'credit';
  discountValue: number;
  status: 'active' | 'draft' | 'paused' | 'ended' | 'flagged';
  fundingSource: CampaignFundingSource;
  fundingShares: { vendorPct: number; platformPct: number; partnerPct?: number };
  eligibleListingIds: string[];
  eligibleCategories: string[];
  comboItems: Array<{ listingId: string; title?: string; quantity: number }>;
  promoCode: string | null;
  budgetNaira: number;
  spentNaira: number;
  maxUses: number;
  usesCount: number;
  perBuyerLimit: number;
  minPurchaseQuantity: number;
  cashbackPercent: number;
  cashbackMaxNaira: number;
  freeDeliveryThresholdNaira: number;
  freeGiftListingId: string | null;
  referralRewardNaira: number;
  termsSummary: string;
  editHistory: Array<Record<string, unknown>>;
  complaintCount: number;
  fulfilmentIssueCount: number;
  flagReason: string | null;
  featured?: boolean;
  themeVariant?: string;
  inflationAlerts?: string[];
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppliedCampaignLineDto {
  campaignId: string;
  campaignTitle: string;
  campaignType: CampaignType;
  vendorId: string | null;
  fundingSource: CampaignFundingSource;
  fundingShares: { vendorPct: number; platformPct: number; partnerPct?: number };
  discountAppliedNaira: number;
  cashbackAwardedNaira: number;
  freeDeliveryCoveredNaira: number;
  freeGiftListingId: string | null;
  freeGiftTitle?: string | null;
  promoCode?: string | null;
}

export interface CampaignCheckoutEvaluation {
  baseQuote: MultiVendorCheckoutQuote;
  campaignDiscountTotal: number;
  freeDeliverySavingsTotal: number;
  promoCreditsAppliedNaira: number;
  projectedCashbackNaira: number;
  finalPayableNaira: number;
  appliedCampaigns: AppliedCampaignLineDto[];
  promoCodeStatus: 'none' | 'applied' | 'invalid';
  promoCodeMessage?: string;
  availablePromoCreditsNaira: number;
  usedCreditIds: Array<{ creditId: string; deductNaira: number }>;
  comboInventoryRequirements: Array<{ listingId: string; quantity: number; title?: string }>;
}

export interface PromoCreditsSummaryDto {
  activeTotalNaira: number;
  isWithdrawable: false;
  credits: Array<{
    id: string;
    sourceType: string;
    campaignId?: string | null;
    sourceOrderId?: string | null;
    amountNaira: number;
    remainingNaira: number;
    isWithdrawable: false;
    status: string;
    expiresAt: string;
    createdAt: string;
  }>;
}

export interface ReferralOverviewDto {
  referralCode: string;
  referredByClaim: {
    id: string;
    referralCode: string;
    rewardAmountNaira: number;
    status: string;
    qualifiedAt?: string | null;
  } | null;
  referralsMade: Array<{
    id: string;
    status: string;
    rewardAmountNaira: number;
    qualifyingOrderId?: string | null;
    createdAt: string;
    qualifiedAt?: string | null;
  }>;
}

export function fetchAuthoritativeQuote(params: {
  cartItems: CartItem[];
  deliveryMethod: DeliveryMethod;
  referralDiscount?: number;
  promoCode?: string | null;
  applyPromoCredits?: boolean;
}) {
  return postJson<{
    quote: MultiVendorCheckoutQuote;
    campaignEvaluation?: CampaignCheckoutEvaluation;
    currency: 'NGN';
    authoritative: boolean;
  }>('/api/checkout/quote', params);
}

export function initializeCheckoutPayment(params: {
  cartItems: CartItem[];
  deliveryMethod: DeliveryMethod;
  buyerId: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  orderOwnerId?: string;
  payerInfo?: PayerInfoRecord;
  thirdPartyPayer?: ThirdPartyPayerDeclaration;
  isGift?: boolean;
  giftDetails?: GiftOrderDetails;
  deliveryAddress: {
    fullName: string;
    phone: string;
    street: string;
    city: string;
    state: string;
    landmark?: string;
  };
  referralDiscount?: number;
  promoCode?: string | null;
  applyPromoCredits?: boolean;
  idempotencyKey: string;
  demoOutcome: 'success' | 'pending' | 'failed';
  forceDemoMode?: boolean;
  acceptedPriceChanges?: boolean;
}) {
  return postJson<{
    mode: string;
    reference: string;
    amount: number;
    currency: 'NGN';
    status: 'initialized' | 'pending' | 'failed';
    message?: string;
    authorizationUrl?: string;
    quote: MultiVendorCheckoutQuote;
    campaignEvaluation?: CampaignCheckoutEvaluation;
    duplicate?: boolean;
  }>('/api/payments/initialize', params);
}

export function verifyCheckoutPayment(params: {
  reference: string;
  forceCompletePending?: boolean;
}) {
  return postJson<{
    verified: boolean;
    duplicate?: boolean;
    status?: string;
    parentOrder?: ParentOrderRecord;
    childOrders?: Order[];
    campaignEvaluation?: CampaignCheckoutEvaluation;
    error?: string;
    message?: string;
  }>('/api/payments/verify', params);
}

export function cancelPaymentSessionApi(reference: string) {
  return postJson<{ ok: boolean; reference: string; status: string }>(
    `/api/payments/${encodeURIComponent(reference)}/cancel`,
    {}
  );
}

export function submitVendorDispatchApi(
  orderId: string,
  payload: {
    dispatcherOrCourierName: string;
    dispatcherPhone?: string;
    dispatchReference: string;
    dispatchDate?: string;
    expectedDeliveryWindow: string;
    deliveryNotes?: string;
  }
) {
  return postJson<{ ok: boolean; order?: Order; message?: string }>(`/api/orders/${orderId}/dispatch`, payload);
}

export function resendDeliveryPinApi(orderId: string, buyerId: string) {
  return postJson<{ ok: boolean; code?: string; expiresAt?: string; order?: Order }>(
    `/api/orders/${orderId}/delivery-code/resend`,
    { buyerId }
  );
}

export function setAlternativeRecipientApi(
  orderId: string,
  payload: { buyerId: string; name: string; phone: string; relationship: string; note?: string }
) {
  return postJson<{ ok: boolean; order?: Order }>(`/api/orders/${orderId}/alternative-recipient`, payload);
}

export function markDeliveryFailedApi(
  orderId: string,
  payload: { vendorId?: string; reason: string; rescheduledWindow?: string }
) {
  return postJson<{ ok: boolean; order?: Order }>(`/api/orders/${orderId}/delivery-failed`, payload);
}

export function verifyDeliveryOtpApi(
  orderId: string,
  payload: { code: string; vendorId?: string; actorName?: string }
) {
  return postJson<{ verified: boolean; order?: Order; error?: string; remainingAttempts?: number }>(
    `/api/orders/${orderId}/verify-delivery-code`,
    payload
  );
}

export function confirmOrderReceiptApi(orderId: string) {
  return postJson<{ ok: boolean; order?: Order }>(`/api/orders/${orderId}/confirm-receipt`, {});
}

export function adminOverrideDeliveryApi(
  orderId: string,
  payload: { role?: 'admin'; adminName?: string; reason: string }
) {
  return postJson<{ ok: boolean; order?: Order }>(`/api/orders/${orderId}/admin-override-delivery`, payload);
}

export function submitWarrantyClaimApi(
  orderId: string,
  payload: {
    buyerId: string;
    buyerName: string;
    issueCategory: WarrantyClaimCategory;
    description: string;
    attachmentNames?: string[];
    attachmentPreviews?: string[];
  }
) {
  return postJson<{ ok: boolean; claim?: WarrantyClaim; order?: Order }>(
    `/api/orders/${orderId}/warranty-claim`,
    payload
  );
}

export function respondWarrantyClaimApi(
  orderId: string,
  claimId: string,
  payload: {
    role?: 'vendor' | 'admin';
    vendorId?: string;
    vendorName?: string;
    proposedRemedy?: WarrantyClaim['proposedRemedy'];
    vendorResponse?: string;
    nextStatus?: WarrantyClaimStatus;
    adminName?: string;
    status?: WarrantyClaimStatus;
    resolutionSummary?: string;
    adminNotes?: string;
  }
) {
  return postJson<{ ok: boolean; warrantyClaims?: WarrantyClaim[] }>(
    `/api/orders/${orderId}/warranty-claim/${claimId}/respond`,
    payload
  );
}

export function sendPersistedChatMessageApi(
  conversationId: string,
  payload: { text: string; isOfficialUpdate?: boolean }
) {
  return postJson<{ ok: boolean; message?: ChatMessage; triggers?: string[] }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
    payload
  );
}

export function openDisputeApi(payload: {
  orderId: string;
  reason: DisputeReason;
  description: string;
  requestedResolution: DisputeResolutionType;
}) {
  return postJson<{ ok: boolean; dispute?: DisputeRecord }>('/api/disputes', payload);
}

export function uploadChatAttachmentApi(payload: {
  conversationId: string;
  orderId?: string;
  senderId: string;
  senderRole: 'buyer' | 'vendor' | 'admin';
  fileName: string;
  mimeType: string;
  dataBase64: string;
  evidenceTag?: ChatEvidenceTag;
  caption?: string;
}) {
  return postJson<{ ok: boolean; attachment?: ChatAttachmentRecord; triggers?: string[] }>(
    '/api/chat/attachments',
    payload
  );
}

export function searchVendorsApi(params: { q?: string; verifiedOnly?: boolean; state?: string }) {
  const sp = new URLSearchParams();
  if (params.q) sp.set('q', params.q);
  if (params.verifiedOnly) sp.set('verifiedOnly', 'true');
  if (params.state) sp.set('state', params.state);
  return getJson<{ ok: boolean; results: VendorSearchResultItem[] }>(`/api/vendors/search?${sp.toString()}`);
}

export function toggleFollowVendorApi(vendorId: string) {
  return postJson<{
    ok: boolean;
    isFollowing: boolean;
    followedVendorIds?: string[];
    vendor?: VendorStorefront;
  }>(`/api/vendors/${vendorId}/follow`, {});
}

// ========== ADMIN COMMAND CENTRE & DEPARTMENT APIS ==========

export function fetchCommandCentreApi() {
  return getJson<CommandCentrePayload>('/api/admin/command-centre');
}

export function decideMakerCheckerApprovalApi(
  approvalId: string,
  payload: { decision: 'approved' | 'rejected'; decisionNote?: string }
) {
  return postJson<{
    ok: boolean;
    decision: 'approved' | 'rejected';
    approvalId: string;
    checkerUid: string;
    checkerName: string;
  }>(`/api/admin/approvals/${encodeURIComponent(approvalId)}/decide`, payload);
}

export function createStaffAccountApi(payload: {
  email: string;
  fullName: string;
  password?: string;
  hierarchyRole: 'super_admin' | 'department_staff';
  rolePreset?: AdminRolePresetId;
  departments: DepartmentScope[];
  permissions: StaffPermissionsMap;
  mfaRequired?: boolean;
}) {
  return postJson<{ ok: boolean; staffProfiles: StaffProfileDto[] }>('/api/admin/staff', payload);
}

export function updateStaffAccountApi(
  uid: string,
  payload: {
    hierarchyRole?: StaffHierarchyRole;
    rolePreset?: AdminRolePresetId;
    departments?: DepartmentScope[];
    permissions?: StaffPermissionsMap;
    isActive?: boolean;
    reason?: string;
  }
) {
  return patchJson<{
    ok: boolean;
    staffProfiles?: StaffProfileDto[];
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
  }>(
    `/api/admin/staff/${encodeURIComponent(uid)}`,
    payload
  );
}

export function revokeStaffSessionsApi(uid: string, reason?: string) {
  return postJson<{ ok: boolean }>(
    `/api/admin/staff/${encodeURIComponent(uid)}/revoke-sessions`,
    { reason }
  );
}

export function updateMakerCheckerThresholdsApi(
  payload: Partial<MakerCheckerThresholds> & { reason?: string }
) {
  return postJson<{ ok: boolean; thresholds: MakerCheckerThresholds }>(
    '/api/admin/thresholds',
    payload
  );
}

export function adminVerifyVendorApi(
  vendorId: string,
  payload: {
    role?: 'admin';
    decision: 'Approved' | 'Rejected' | 'Needs Info';
    identityStatus?: 'Approved' | 'Under Review' | 'Rejected' | 'Needs Info';
    socialStatus?: 'Approved' | 'Under Review' | 'Rejected' | 'Needs Info';
    notes?: string;
    adminName?: string;
    suspendVendor?: boolean;
  }
) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    vendors?: VendorStorefront[];
    pendingSellerState?: SellerVerificationState;
  }>(`/api/admin/vendors/${vendorId}/verify`, payload);
}

export function revealSensitiveVendorDataApi(vendorId: string, reason: string) {
  return postJson<{
    ok: boolean;
    vendorId: string;
    vendorNumber: string;
    kycDocuments: Record<string, unknown>;
    payoutBankAccount: Record<string, unknown>;
    loggedAt: string;
  }>(`/api/admin/vendors/${encodeURIComponent(vendorId)}/sensitive-reveal`, { reason });
}

export function revealVendorSocialLinksApi(vendorId: string, reason: string) {
  return postJson<{
    ok: boolean;
    vendorId: string;
    vendorNumber: string;
    socialVerificationStatus?: string;
    socialLinks: Array<{
      id: string;
      platform: string;
      handleOrUrl: string;
      normalizedUrl: string;
      verified: boolean;
    }>;
    normalizedSocialVerifications?: Array<{
      id: string;
      platform: string;
      handleOrUrl: string;
      normalizedUrl: string;
      verified: boolean;
    }>;
    loggedAt: string;
  }>(`/api/admin/vendors/${encodeURIComponent(vendorId)}/social-reveal`, { reason });
}

export function moderateListingApi(
  listingId: string,
  payload: {
    originEvidenceReviewed?: boolean;
    status?: DeviceListing['status'];
    rejectionReason?: string;
    reason?: string;
  }
) {
  return postJson<{ ok: boolean; listing: DeviceListing }>(
    `/api/admin/listings/${encodeURIComponent(listingId)}/moderation`,
    payload
  );
}

export function adminUpdateWarrantyPolicyApi(
  payload: Partial<WarrantyPolicyConfig> & { role?: 'admin'; adminName?: string }
) {
  return postJson<{ ok: boolean; warrantyConfig: WarrantyPolicyConfig }>(
    '/api/admin/warranty-policy',
    payload
  );
}

export function fetchAdminModerationApi() {
  return getJson<{
    ok: boolean;
    moderationFlags: ModerationFlag[];
    restrictedMessagingUserIds: string[];
  }>('/api/admin/moderation');
}

export function adminTakeModerationActionApi(
  flagId: string,
  payload: {
    role?: 'admin';
    action: 'warn' | 'restrict_messaging' | 'suspend_vendor' | 'dismiss';
    adminName?: string;
    note?: string;
  }
) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    moderationFlags?: ModerationFlag[];
    restrictedMessagingUserIds?: string[];
  }>(`/api/admin/moderation/${flagId}/action`, payload);
}

export function adminUpdateFeesApi(payload: {
  role?: 'admin';
  customerFeeRate: number;
  vendorFeeRate: number;
  vendorSpecificRates?: Record<string, number>;
  promotionalLabel?: string;
  effectiveDate?: string;
  expiryDate?: string;
  eligibilityRules?: string;
  reason: string;
  adminName?: string;
}) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    feeConfig?: PlatformFeeConfig;
  }>('/api/admin/fees', payload);
}

export function releaseSettlementHoldApi(holdId: string, reason: string) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    hold?: PaymentHold;
  }>(`/api/admin/finance/settlements/${encodeURIComponent(holdId)}/release`, { reason });
}

export function issueFinanceRefundApi(payload: {
  orderId: string;
  amountNaira: number;
  reason: string;
}) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    order?: Order;
  }>('/api/admin/finance/refunds', payload);
}

export function submitVendorBankChangeApi(payload: {
  vendorId: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  reason: string;
}) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
  }>('/api/admin/finance/vendor-bank', payload);
}

export function updateAdminDisputeApi(
  disputeId: string,
  payload: {
    newStatus?: DisputeStatus;
    publicMessage?: string;
    internalNote?: string;
  }
) {
  return postJson<{ ok: boolean; dispute: DisputeRecord }>(
    `/api/admin/disputes/${encodeURIComponent(disputeId)}/update`,
    payload
  );
}

export function resolveAdminDisputeApi(
  disputeId: string,
  payload: { decision: 'refund_buyer' | 'release_vendor'; outcomeSummary: string }
) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    dispute?: DisputeRecord;
  }>(`/api/admin/disputes/${encodeURIComponent(disputeId)}/resolve`, payload);
}

export function adminUpdateDeliveryConfigApi(payload: Partial<DeliveryConfig> & { adminName?: string }) {
  return postJson<{ ok: boolean; deliveryConfig: DeliveryConfig }>('/api/admin/delivery-config', payload);
}

export function adminUpdatePlatformConfigApi(payload: {
  brandNewEnabled?: boolean;
  inspectionHours?: number;
  categories?: CategoryConfig[];
}) {
  return postJson<{ ok: boolean; platformConfig: PlatformConfig }>('/api/admin/config', payload);
}

export function adminPublishPolicyApi(
  payload: Partial<PolicyDocument> & {
    policyId?: string;
    version: string;
    changeSummary: string;
    adminName?: string;
  }
) {
  return postJson<{ ok: boolean; policies: PolicyDocument[] }>('/api/admin/policies', payload);
}

export function runAdminSweeperApi() {
  return postJson<{ ok: boolean; result: Record<string, number> }>('/api/admin/sweeper/run', {});
}

export function recordVendorAgreementAcceptApi(payload: {
  vendorId: string;
  vendorName: string;
  agreementVersion: string;
  policyVersion: string;
  declarationsAccepted: boolean[];
  finalConsentAccepted: boolean;
  verifiedIdentityRef?: string;
}) {
  return postJson<{ ok: boolean }>('/api/vendor/agreement-accept', payload);
}

export function resetServerDemoDatabase() {
  return postJson<{ ok: boolean }>('/api/state/reset', {});
}

export function fetchGiftRecipientViewApi(orderId: string, rtok?: string) {
  const qs = rtok ? `?rtok=${encodeURIComponent(rtok)}` : '';
  return getJson<{
    ok: boolean;
    view: RecipientSafeOrderView;
    complaints: RecipientComplaintRecord[];
  }>(`/api/orders/${encodeURIComponent(orderId)}/recipient-view${qs}`);
}

export function submitGiftRecipientComplaintApi(
  orderId: string,
  payload: {
    rtok?: string;
    category: RecipientComplaintCategory;
    description: string;
    attachmentNames?: string[];
    attachmentPreviews?: string[];
  }
) {
  return postJson<{
    ok: boolean;
    complaint?: RecipientComplaintRecord;
  }>(`/api/orders/${encodeURIComponent(orderId)}/recipient-complaint`, payload);
}

// ========== WISHLIST & LIFECYCLE NOTIFICATION APIS ==========

export function fetchWishlistApi() {
  return getJson<{
    ok: boolean;
    items: WishlistItemRecord[];
    savedItemIds: string[];
    listingWishlistCounts: Record<string, number>;
  }>('/api/wishlists');
}

export function toggleWishlistApi(listingId: string) {
  return postJson<{
    ok: boolean;
    saved: boolean;
    items: WishlistItemRecord[];
    savedItemIds: string[];
    listingWishlistCounts: Record<string, number>;
  }>('/api/wishlists/toggle', { listingId });
}

export function syncWishlistApi(listingIds: string[]) {
  return postJson<{
    ok: boolean;
    items: WishlistItemRecord[];
    savedItemIds: string[];
    listingWishlistCounts: Record<string, number>;
  }>('/api/wishlists/sync', { listingIds });
}

export function updateWishlistPrefsApi(
  listingId: string,
  prefs: {
    priceDropAlertEnabled?: boolean;
    restockAlertEnabled?: boolean;
    targetPriceNaira?: number | null;
  }
) {
  return patchJson<{ ok: boolean; item: WishlistItemRecord }>(
    `/api/wishlists/${encodeURIComponent(listingId)}/preferences`,
    prefs
  );
}

export function fetchNotificationsApi() {
  return getJson<{ ok: boolean; notifications: AppNotification[] }>('/api/notifications');
}

export function markNotificationReadApi(id: string) {
  return postJson<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, {});
}

export function markAllNotificationsReadApi() {
  return postJson<{ ok: boolean; markedCount: number }>('/api/notifications/read-all', {});
}

export function triggerWishlistSweepApi() {
  return postJson<{
    ok: boolean;
    jobId: string;
    duplicate: boolean;
  }>('/api/jobs/wishlist-sweep', {});
}

export function createVendorListingApi(listing: DeviceListing) {
  return postJson<{ ok: boolean; listing: DeviceListing }>('/api/vendor/listings', listing);
}

export function updateVendorListingApi(
  id: string,
  updates: Partial<DeviceListing> & { reason?: string }
) {
  return patchJson<{ ok: boolean; listing: DeviceListing }>(
    `/api/vendor/listings/${encodeURIComponent(id)}`,
    updates
  );
}

// ========== IDENTITY VERIFICATION, BIRTHDAY & CAC VENDOR ONBOARDING ==========

export interface VerificationStatusResponse {
  ok: boolean;
  disclosures?: {
    nin: string;
    liveness: string;
  };
  providerReadiness?: {
    nin: { configured: boolean; provider: string; mode: string; missingFields: string[] };
    liveness: { configured: boolean; provider: string; mode: string; missingFields: string[] };
    faceMatch: { enabled: boolean; configured: boolean; provider: string };
    retentionDays: number;
  };
  customer: {
    uid: string;
    ninStatus: string;
    ninMasked: string;
    ninVerifiedName?: string | null;
    ninConsentRecordedAt?: string | null;
    ninVerifiedAt: string | null;
    livenessStatus: string;
    livenessAvatarConsent?: boolean;
    livenessVerifiedAt: string | null;
    faceMatchStatus: string;
    profileAvatarFileId: string | null;
    birthDay: number | null;
    birthMonth: number | null;
    birthdayOptIn: boolean;
    marketingOptIn?: boolean;
    lastBirthdayNotifiedYear: number | null;
  };
  vendorRep: {
    vendorId: string;
    cacStatus: string;
    cacNumber: string;
    repNinStatus: string;
    repLivenessStatus: string;
    repFaceMatchStatus: string;
    bankVerificationStatus: string;
  } | null;
  consents?: Array<{
    id: string;
    subjectRole: string;
    consentScope: string;
    consentVersion: string;
    accepted: boolean;
    recordedAt: string;
  }>;
  attempts: Array<{
    id: string;
    subjectRole: string;
    verificationType: string;
    provider: string;
    status: string;
    maskedIdentifier: string;
    failureReason: string | null;
    createdAt: string;
  }>;
}

export function fetchVerificationStatusApi() {
  return getJson<VerificationStatusResponse>('/api/verification/status');
}

export function recordIdentityConsentApi(payload: {
  subjectRole: 'customer' | 'vendor_rep';
  consentScope: 'nin_verification' | 'liveness_capture' | 'face_match_optional';
  accepted: boolean;
}) {
  return postJson<{
    ok: boolean;
    consent: { id: string; recordedAt: string; consentVersion: string };
  }>('/api/verification/consent', payload);
}

export function submitNinVerificationApi(payload: {
  nin: string;
  subjectRole: 'customer' | 'vendor_rep';
  consentAccepted?: boolean;
}) {
  return postJson<{
    ok: boolean;
    ninStatus: string;
    ninVerifiedName?: string | null;
    ninMasked: string;
    provider: string;
    mode?: string;
    duplicateFlagged?: boolean;
    investigationCaseId?: string | null;
    message?: string;
    error?: string;
  }>('/api/verification/nin', payload);
}

export function createLivenessSessionApi(payload: {
  subjectRole: 'customer' | 'vendor_rep';
  consentAccepted?: boolean;
}) {
  return postJson<{
    ok: boolean;
    sessionId?: string;
    nonceToken?: string;
    expiresAt?: string;
    challengeActions?: string[];
    providerStatus?: { configured: boolean; provider: string; mode: string; missingFields: string[] };
    spoofDisclosure?: string;
    message?: string;
    error?: string;
  }>('/api/verification/liveness/session', payload);
}

export function completeLivenessSessionApi(payload: {
  nonceToken: string;
  captureSource: 'live_camera';
  imageBase64: string;
  mimeType: string;
  subjectRole: 'customer' | 'vendor_rep';
  blinkDetected: boolean;
  headTurnCompleted: boolean;
  headTurnDirection?: 'left' | 'right' | 'center';
  saveAsProfileAvatar?: boolean;
}) {
  return postJson<{
    ok: boolean;
    livenessStatus: string;
    faceMatchStatus: string;
    profileAvatarFileId?: string | null;
    livenessAvatarConsent?: boolean;
    provider?: string;
    mode?: string;
    message?: string;
    error?: string;
  }>('/api/verification/liveness/complete', payload);
}

export function uploadProfileAvatarApi(payload: {
  imageBase64: string;
  mimeType: string;
  fileName: string;
}) {
  return postJson<{
    ok: boolean;
    profileAvatarFileId?: string | null;
    message?: string;
    error?: string;
  }>('/api/profile/avatar', payload);
}

export function updateBirthdayPrefsApi(payload: {
  birthDay: number | null;
  birthMonth: number | null;
  birthdayOptIn: boolean;
  marketingOptIn?: boolean;
}) {
  return patchJson<{
    ok: boolean;
    birthDay: number | null;
    birthMonth: number | null;
    birthdayOptIn: boolean;
    marketingOptIn?: boolean;
  }>('/api/profile/birthday', payload);
}

export interface VendorOnboardingDocDto {
  id: string;
  docType: 'cac_certificate' | 'status_report' | 'rep_id' | 'proof_of_address' | 'bank_proof';
  fileAttachmentId: string | null;
  fileName: string;
  reviewStatus: string;
  reviewNotes?: string | null;
  createdAt: string;
}

export interface VendorOnboardingStatusResponse {
  ok: boolean;
  vendor: VendorStorefront;
  representative: {
    uid: string;
    ninStatus: string;
    ninMasked: string;
    ninVerifiedName?: string | null;
    ninConsentRecordedAt?: string | null;
    livenessStatus: string;
    livenessAvatarConsent?: boolean;
    faceMatchStatus: string;
    profileAvatarFileId: string | null;
    birthDay?: number | null;
    birthMonth?: number | null;
    birthdayOptIn?: boolean;
    marketingOptIn?: boolean;
  } | null;
  documents: VendorOnboardingDocDto[];
}

export function fetchVendorOnboardingStatusApi() {
  return getJson<VendorOnboardingStatusResponse>('/api/vendor/onboarding/status');
}

export function uploadVendorKycDocumentApi(payload: {
  cacNumber?: string;
  businessName?: string;
  docType: VendorOnboardingDocDto['docType'];
  fileName: string;
  mimeType: string;
  fileBase64: string;
}) {
  return postJson<{
    ok: boolean;
    document: VendorOnboardingDocDto;
    vendor: VendorStorefront;
  }>('/api/vendor/onboarding/documents', payload);
}

export function verifyVendorBankNubanApi(payload: {
  accountNumber: string;
  bankCode: string;
  bankName: string;
}) {
  return postJson<{
    ok: boolean;
    verified: boolean;
    mode: string;
    accountName: string;
    vendor: VendorStorefront;
  }>('/api/vendor/onboarding/bank', payload);
}

export function resubmitVendorOnboardingApi(notes?: string) {
  return postJson<{ ok: boolean; vendor: VendorStorefront }>('/api/vendor/onboarding/resubmit', {
    notes,
  });
}

export function submitVendorPromotionApi(payload: {
  title: string;
  campaignType: 'discount_blitz' | 'free_accessory' | 'featured_deals' | 'weekend_shopping';
  discountType?: 'fixed' | 'percentage';
  discountValue: number;
}) {
  return postJson<{ ok: boolean; id: string; status: string }>('/api/vendor/promotions', payload);
}

// ========== 14-SECTION ADMIN CONTROL CENTRE APIS ==========

export interface PaginatedResult<T> {
  ok: boolean;
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminCustomerSummary {
  uid: string;
  email: string;
  name: string;
  phone: string;
  state: string;
  role: string;
  emailVerified: boolean;
  phoneVerified?: boolean;
  ninStatus?: string;
  ninLast4?: string | null;
  ninVerifiedName?: string | null;
  livenessStatus: string;
  faceMatchStatus: string;
  profileAvatarFileId: string | null;
  birthDay: number | null;
  birthMonth: number | null;
  birthdayOptIn: boolean;
  restrictionStatus: string;
  restrictionReason: string | null;
  isSuspended: boolean;
  isDemo: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AdminOverviewNeedsAttentionItem {
  id: string;
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  count: number;
  targetGroup: string;
  targetSection: string;
  targetSubTab?: string;
  recordId?: string;
}

export interface AdminOverviewResponse {
  ok: boolean;
  period?: 'today' | '7d' | '30d' | 'all';
  rolePreset: AdminRolePresetId;
  isReadOnlyAuditor: boolean;
  allowedSections: AdminSectionId[];
  kpis: {
    totalCustomers: number;
    verifiedNinCount: number;
    restrictedCustomersCount: number;
    totalVendors: number;
    approvedVendorsCount: number;
    pendingCacCount: number;
    activeListings: number;
    totalOrders: number;
    activeOrdersCount?: number;
    completedOrdersCount?: number;
    successfulPaymentsCount?: number;
    successfulPaymentsNaira?: number;
    failedPaymentsCount?: number;
    vendorEarningsNaira?: number;
    heldVolumeNaira: number;
    eligiblePayoutsCount?: number;
    eligiblePayoutsNaira?: number;
    processedPayoutsNaira?: number;
    platformFeesNaira?: number;
    openDisputes: number;
    openWarrantyClaims: number;
    pendingApprovalsCount: number;
    openInvestigationsCount: number;
    activeCampaignsCount?: number;
  };
  systemHealth?: {
    dbOk: boolean;
    paystackConfigured: boolean;
    paystackMode: string;
    websocketConnections: number;
    queuedJobsCount: number;
    processingJobsCount: number;
    failedJobsCount: number;
    deadLetterJobsCount: number;
    failedWebhooksCount: number;
  };
  needsAttention?: AdminOverviewNeedsAttentionItem[];
  openModerationFlags: ModerationFlag[];
  recentAuditLogs: Array<{
    id: number;
    actorId: string;
    actorRole: string;
    department: string;
    action: string;
    targetType: string;
    targetId: string;
    reason: string;
    createdAt: string;
  }>;
}

export function fetchAdminOverviewApi(period: 'today' | '7d' | '30d' | 'all' = 'all') {
  return getJson<AdminOverviewResponse>(`/api/admin/overview?period=${encodeURIComponent(period)}`);
}

function buildQuery(params: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export function fetchAdminCustomersApi(params: {
  q?: string;
  restrictionStatus?: string;
  ninStatus?: string;
  role?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return getJson<PaginatedResult<AdminCustomerSummary>>(`/api/admin/customers${buildQuery(params)}`);
}

export function fetchAdminCustomerDetailApi(
  uid: string,
  params?: { reveal?: boolean; reason?: string }
) {
  const qs = params?.reveal
    ? `?reveal=true&reason=${encodeURIComponent(params.reason || '')}`
    : '';
  return getJson<{
    ok: boolean;
    customer: AdminCustomerSummary;
    orders: Order[];
    disputes: DisputeRecord[];
    warrantyClaims: WarrantyClaim[];
    verificationAttempts: Array<Record<string, any>>;
    investigations: Array<Record<string, any>>;
    recentAuditLogs: Array<Record<string, any>>;
  }>(`/api/admin/customers/${encodeURIComponent(uid)}${qs}`);
}

export function restrictCustomerAccountApi(
  uid: string,
  payload: {
    status: 'active' | 'restricted' | 'suspended';
    reason: string;
    openInvestigationCase?: boolean;
  }
) {
  return postJson<{
    ok: boolean;
    customer: AdminCustomerSummary;
    investigationCaseId?: string | null;
  }>(`/api/admin/customers/${encodeURIComponent(uid)}/restrict`, payload);
}

export function fetchAdminVendorsApi(params: {
  q?: string;
  verificationStatus?: string;
  cacStatus?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return getJson<
    PaginatedResult<
      VendorStorefront & {
        listingsCount: number;
        ordersCount: number;
        openDisputesCount: number;
        kycDocumentCount: number;
      }
    >
  >(`/api/admin/vendors${buildQuery(params)}`);
}

export function fetchAdminVendorDetailApi(id: string) {
  return getJson<{
    ok: boolean;
    vendor: VendorStorefront;
    kycDocuments: VendorOnboardingDocDto[];
    verificationEvents: Array<Record<string, any>>;
    listings: DeviceListing[];
    paymentHolds: PaymentHold[];
    ordersCount: number;
    reviews: Array<Record<string, any>>;
    accessLogs: Array<Record<string, any>>;
  }>(`/api/admin/vendors/${encodeURIComponent(id)}`);
}

export function inspectVendorCacDocApi(vendorId: string, docId: string, reason: string) {
  return getJson<{
    ok: boolean;
    document: VendorOnboardingDocDto & { downloadPath: string | null };
  }>(
    `/api/admin/vendors/${encodeURIComponent(vendorId)}/documents/${encodeURIComponent(docId)}?reason=${encodeURIComponent(reason)}`
  );
}

export function fetchAdminVerificationsApi() {
  return getJson<{
    ok: boolean;
    vendorCacQueue: Array<VendorStorefront & { documents: VendorOnboardingDocDto[] }>;
    customerNinQueue: AdminCustomerSummary[];
    recentAttempts: Array<Record<string, any>>;
  }>('/api/admin/verifications');
}

export function decideVendorCacApi(
  vendorId: string,
  payload: { decision: 'approved' | 'needs_info' | 'rejected'; notes: string }
) {
  return postJson<{ ok: boolean; vendor: VendorStorefront }>(
    `/api/admin/verifications/vendors/${encodeURIComponent(vendorId)}/cac-decision`,
    payload
  );
}

export function fetchAdminListingsApi(params: {
  q?: string;
  status?: string;
  vendorId?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return getJson<PaginatedResult<DeviceListing>>(`/api/admin/listings${buildQuery(params)}`);
}

export function fetchAdminOrdersApi(params: {
  q?: string;
  status?: string;
  vendorId?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return getJson<PaginatedResult<Order>>(`/api/admin/orders${buildQuery(params)}`);
}

export function fetchAdminDisputesApi(params: { status?: string; page?: number; pageSize?: number } = {}) {
  return getJson<PaginatedResult<DisputeRecord>>(`/api/admin/disputes${buildQuery(params)}`);
}

export function fetchAdminWarrantyClaimsApi(params: { status?: string; page?: number; pageSize?: number } = {}) {
  return getJson<PaginatedResult<WarrantyClaim>>(`/api/admin/warranty-claims${buildQuery(params)}`);
}

export function fetchAdminReviewsApi(params: { page?: number; pageSize?: number } = {}) {
  return getJson<
    PaginatedResult<{
      id: string;
      vendorId: string;
      vendorName: string;
      orderId?: string | null;
      reviewerName: string;
      rating: number;
      comment: string;
      createdAt: string;
    }>
  >(`/api/admin/reviews${buildQuery(params)}`);
}

export function moderateReviewApi(
  id: string,
  payload: { action: 'approve' | 'flag' | 'remove'; reason: string }
) {
  return postJson<{ ok: boolean; reviewId: string; action: string }>(
    `/api/admin/reviews/${encodeURIComponent(id)}/moderate`,
    payload
  );
}

export interface AdminPromotionsResponse extends PaginatedResult<CampaignDto> {
  fundingSummary?: {
    totalCampaigns: number;
    activeCount: number;
    blackFridayCount: number;
    starterPackCount: number;
    vendorFundedCount: number;
    platformFundedCount: number;
    sharedFundedCount: number;
    totalBudgetNaira: number;
    totalSpentNaira: number;
  };
}

export function fetchAdminPromotionsApi(params: { page?: number; pageSize?: number } = {}) {
  return getJson<AdminPromotionsResponse>(`/api/admin/promotions${buildQuery(params)}`);
}

export function createPlatformCampaignApi(payload: {
  title: string;
  campaignType:
    | 'black_friday'
    | 'starter_pack'
    | 'flash_sale'
    | 'product_discount'
    | 'free_delivery'
    | 'combo_deal'
    | 'buy_more_save_more'
    | 'cashback'
    | 'loyalty_seasonal';
  discountType?: CampaignDto['discountType'];
  discountValue?: number;
  fundingSource?: CampaignFundingSource;
  fundingShares?: { vendorPct: number; platformPct: number; partnerPct?: number };
  promoCode?: string | null;
  eligibleCategories?: string[];
  eligibleListingIds?: string[];
  budgetNaira?: number;
  maxUses?: number;
  perBuyerLimit?: number;
  termsSummary?: string;
  featured?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
}) {
  return postJson<{
    ok: boolean;
    queuedForApproval?: boolean;
    approval?: MakerCheckerApprovalItem;
    message?: string;
    campaign?: CampaignDto;
  }>('/api/admin/promotions/platform', payload);
}

export function overrideAdminCampaignApi(
  id: string,
  payload: {
    action: 'pause' | 'end' | 'activate' | 'flag' | 'feature' | 'unfeature';
    reason: string;
  }
) {
  return postJson<{ ok: boolean; campaign: CampaignDto; featured: boolean }>(
    `/api/admin/promotions/${encodeURIComponent(id)}/override`,
    payload
  );
}

export function moderatePromotionApi(
  id: string,
  payload: { status: 'active' | 'paused' | 'flagged'; reason: string }
) {
  return postJson<{ ok: boolean; id: string; status: string; flagReason?: string | null }>(
    `/api/admin/promotions/${encodeURIComponent(id)}/moderate`,
    payload
  );
}

export function fetchAdminFinanceLedgerApi(params: { page?: number; pageSize?: number } = {}) {
  return getJson<{
    ok: boolean;
    accounts: Array<{
      id: string;
      code: string;
      name: string;
      accountType: string;
      currency: string;
      balanceNaira: number;
    }>;
    paymentHolds: PaymentHold[];
    entries: PaginatedResult<{
      id: number;
      transactionGroupId: string;
      accountId: string;
      direction: string;
      amountNaira: number;
      referenceType: string;
      referenceId: string;
      narration: string;
      createdAt: string;
    }>;
  }>(`/api/admin/finance/ledger${buildQuery(params)}`);
}

export function fetchAdminWebhooksApi(params: { page?: number; pageSize?: number } = {}) {
  return getJson<
    PaginatedResult<{
      id: string;
      provider: string;
      eventType: string;
      providerEventId?: string | null;
      reference?: string | null;
      signatureValid: boolean;
      processingStatus: string;
      errorMessage?: string | null;
      receivedAt: string;
      processedAt?: string | null;
    }>
  >(`/api/admin/finance/webhooks${buildQuery(params)}`);
}

export function reconcilePaymentReferenceApi(reference: string) {
  return postJson<{
    ok: boolean;
    mode?: string;
    reference: string;
    localStatus: string;
    localAmountNaira?: number;
    paystackStatus?: string;
    paystackAmountKobo?: number | null;
    paystackCurrency?: string;
    reconciled?: boolean;
    message?: string;
  }>(`/api/admin/finance/reconcile/${encodeURIComponent(reference)}`, {});
}

export function fetchAdminActivityApi(params: { department?: string; page?: number; pageSize?: number } = {}) {
  return getJson<{
    ok: boolean;
    auditLogs: PaginatedResult<{
      id: number;
      actorId: string;
      actorRole: string;
      department: string;
      action: string;
      targetType: string;
      targetId: string;
      reason: string;
      executionStatus: string;
      createdAt: string;
    }>;
    sensitiveAccessLogs: Array<{
      id: number;
      actorUid: string;
      actorRole: string;
      targetType: string;
      targetId: string;
      caseId?: string | null;
      reason: string;
      fieldsAccessed: string[];
      createdAt: string;
    }>;
    verificationAttempts: Array<{
      id: string;
      userUid: string;
      subjectRole: string;
      verificationType: string;
      provider: string;
      status: string;
      maskedIdentifier: string;
      createdAt: string;
    }>;
  }>(`/api/admin/activity${buildQuery(params)}`);
}

export interface BirthdayTemplateDto {
  id: string;
  templateKey: string;
  recipientRole: 'customer' | 'vendor';
  channel: 'in_app' | 'email' | 'sms';
  subject: string;
  bodyTemplate: string;
  isActive: boolean;
  updatedAt: string;
}

export interface BirthdayRewardCampaignDto {
  id: string;
  title: string;
  recipientRole: 'customer' | 'vendor';
  creditAmountNaira: number;
  minOrderNaira: number;
  expiryDays: number;
  fundingSource: string;
  isActive: boolean;
  updatedAt: string;
}

export interface BirthdayDeliveryDto {
  id: string;
  userUid: string;
  recipientRole: string;
  campaignYear: number;
  channel: string;
  templateKey: string;
  rewardCreditId?: string | null;
  status: string;
  deliveryStage: string;
  retryCount: number;
  errorMessage?: string | null;
  createdAt: string;
}

export function fetchBirthdayEngineSummaryApi() {
  return getJson<{
    ok: boolean;
    lagosDate: string;
    campaignYear: number;
    optedInCount: number;
    optedInCustomersCount?: number;
    optedInVendorsCount?: number;
    matchedTodayCount: number;
    matchedTodayPreview: Array<{
      uid: string;
      nameMasked: string;
      recipientRole?: string;
      isDemo: boolean;
    }>;
    templates?: BirthdayTemplateDto[];
    rewardCampaigns?: BirthdayRewardCampaignDto[];
    recentDeliveries: BirthdayDeliveryDto[];
  }>('/api/admin/birthday-engine/summary');
}

export function saveBirthdayTemplateApi(payload: {
  templateKey: string;
  recipientRole: 'customer' | 'vendor';
  channel: 'in_app' | 'email' | 'sms';
  subject: string;
  bodyTemplate: string;
  isActive: boolean;
}) {
  return putJson<{ ok: boolean; template: BirthdayTemplateDto }>(
    '/api/admin/birthday-engine/templates',
    payload
  );
}

export function saveBirthdayRewardCampaignApi(payload: {
  id?: string;
  title: string;
  recipientRole: 'customer' | 'vendor';
  creditAmountNaira: number;
  minOrderNaira: number;
  expiryDays: number;
  isActive: boolean;
}) {
  return putJson<{ ok: boolean; campaign: BirthdayRewardCampaignDto }>(
    '/api/admin/birthday-engine/rewards',
    payload
  );
}

export function retryBirthdayDeliveryApi(deliveryId: string) {
  return postJson<{ ok: boolean; message: string; delivery?: BirthdayDeliveryDto }>(
    `/api/admin/birthday-engine/retry/${encodeURIComponent(deliveryId)}`,
    {}
  );
}

export function runBirthdayEngineApi(payload: { dryRun?: boolean; simulateLagosDate?: string } = {}) {
  return postJson<{
    ok: boolean;
    result: {
      lagosDate: string;
      matchedCount: number;
      deliveredInAppCount: number;
      skippedDuplicateCount?: number;
      dedupSkippedCount?: number;
      suppressedExternalDemoCount: number;
      failedExternalCount?: number;
      rewardsIssuedCount?: number;
      dryRun: boolean;
    };
  }>('/api/admin/birthday-engine/run', payload);
}

export function sendAdminBroadcastApi(payload: {
  audience: 'all_buyers' | 'all_vendors' | 'verified_vendors';
  title: string;
  message: string;
}) {
  return postJson<{
    ok: boolean;
    campaignKey: string;
    targetCount: number;
    deliveredInApp: number;
    suppressedExternalDemo: number;
  }>('/api/admin/notifications/broadcast', payload);
}

export interface InvestigationCaseDto {
  id: string;
  caseNumber: string;
  title: string;
  caseType: string;
  severity: string;
  status: string;
  subjectType: string;
  subjectId: string;
  conversationId?: string | null;
  openedByUid: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
  closedAt?: string | null;
}

export function fetchAdminInvestigationsApi(params: { status?: string; page?: number; pageSize?: number } = {}) {
  return getJson<{
    ok: boolean;
    cases: PaginatedResult<InvestigationCaseDto>;
    moderationFlags: ModerationFlag[];
    reports: Array<Record<string, any>>;
  }>(`/api/admin/investigations${buildQuery(params)}`);
}

export function createInvestigationCaseApi(payload: {
  title: string;
  caseType: 'dispute' | 'fraud_review' | 'account_restriction' | 'nin_duplicate' | 'safety_escalation';
  severity: 'low' | 'medium' | 'high' | 'critical';
  subjectType: 'user' | 'vendor' | 'order' | 'conversation';
  subjectId: string;
  conversationId?: string;
  summary: string;
}) {
  return postJson<{ ok: boolean; id: string; caseNumber: string }>('/api/admin/investigations', payload);
}

export function fetchInvestigationDetailApi(id: string) {
  return getJson<{
    ok: boolean;
    caseRecord: InvestigationCaseDto;
    notes: Array<{
      id: string;
      caseId: string;
      authorUid: string;
      authorName: string;
      note: string;
      createdAt: string;
    }>;
    accessHistory: Array<{
      id: number;
      actorUid: string;
      actorRole: string;
      reason: string;
      createdAt: string;
    }>;
  }>(`/api/admin/investigations/${encodeURIComponent(id)}`);
}

export function addInvestigationNoteApi(
  id: string,
  payload: {
    note: string;
    nextStatus?: 'open' | 'investigating' | 'awaiting_action' | 'closed';
  }
) {
  return postJson<{ ok: boolean; noteId: string }>(
    `/api/admin/investigations/${encodeURIComponent(id)}/notes`,
    payload
  );
}

export function revealInvestigationMessagesApi(id: string, reason: string) {
  return postJson<{
    ok: boolean;
    caseId: string;
    caseNumber: string;
    conversationId: string;
    orderNumber?: string;
    buyerName?: string;
    vendorName?: string;
    messages: Array<{
      id: string;
      senderRole?: string;
      sender?: string;
      text: string;
      riskLevel?: string | null;
      createdAt?: string;
      timestamp?: string;
    }>;
    auditedAt: string;
  }>(`/api/admin/investigations/${encodeURIComponent(id)}/messages`, { reason });
}

// ========== CAMPAIGNS, PROMOTIONAL CREDITS & REFERRALS ==========

export function fetchActivePublicCampaignsApi() {
  return getJson<{ ok: boolean; campaigns: CampaignDto[] }>('/api/campaigns/active');
}

export function fetchCampaignCheckoutQuoteApi(params: {
  cartItems: CartItem[];
  deliveryMethod: DeliveryMethod;
  promoCode?: string | null;
  applyPromoCredits?: boolean;
}) {
  return postJson<{
    ok: boolean;
    evaluation: CampaignCheckoutEvaluation;
    quote: MultiVendorCheckoutQuote;
  }>('/api/campaigns/quote', params);
}

export function fetchPromoCreditsApi() {
  return getJson<{ ok: boolean } & PromoCreditsSummaryDto>('/api/profile/credits');
}

export function fetchReferralOverviewApi() {
  return getJson<{ ok: boolean } & ReferralOverviewDto>('/api/referrals');
}

export function applyReferralCodeApi(referralCode: string) {
  return postJson<{
    ok: boolean;
    claim: { id: string; referralCode: string; rewardAmountNaira: number; status: string };
  }>('/api/referrals/apply', { referralCode });
}

export function fetchVendorCampaignsApi() {
  return getJson<{ ok: boolean; campaigns: CampaignDto[] }>('/api/vendor/campaigns');
}

export function createVendorCampaignApi(payload: {
  title: string;
  campaignType: CampaignType;
  discountType?: CampaignDto['discountType'];
  discountValue?: number;
  status?: 'active' | 'draft';
  fundingSource?: CampaignFundingSource;
  fundingShares?: { vendorPct: number; platformPct: number; partnerPct?: number };
  eligibleListingIds?: string[];
  eligibleCategories?: string[];
  comboItems?: Array<{ listingId: string; title?: string; quantity: number }>;
  promoCode?: string | null;
  budgetNaira?: number;
  maxUses?: number;
  perBuyerLimit?: number;
  minPurchaseQuantity?: number;
  cashbackPercent?: number;
  cashbackMaxNaira?: number;
  freeDeliveryThresholdNaira?: number;
  freeGiftListingId?: string | null;
  termsSummary?: string;
  startsAt?: string | null;
  endsAt?: string | null;
}) {
  return postJson<{ ok: boolean; campaign: CampaignDto }>('/api/vendor/campaigns', payload);
}

export function updateVendorCampaignApi(
  id: string,
  payload: Partial<{
    title: string;
    discountType: CampaignDto['discountType'];
    discountValue: number;
    eligibleListingIds: string[];
    eligibleCategories: string[];
    comboItems: Array<{ listingId: string; title?: string; quantity: number }>;
    promoCode: string | null;
    budgetNaira: number;
    maxUses: number;
    perBuyerLimit: number;
    minPurchaseQuantity: number;
    cashbackPercent: number;
    cashbackMaxNaira: number;
    freeDeliveryThresholdNaira: number;
    freeGiftListingId: string | null;
    termsSummary: string;
    startsAt: string | null;
    endsAt: string | null;
    status: 'active' | 'draft' | 'paused' | 'ended';
  }>
) {
  return patchJson<{ ok: boolean; campaign: CampaignDto }>(
    `/api/vendor/campaigns/${encodeURIComponent(id)}`,
    payload
  );
}

export function setVendorCampaignStatusApi(
  id: string,
  status: 'active' | 'paused' | 'ended'
) {
  return postJson<{ ok: boolean; campaign: CampaignDto }>(
    `/api/vendor/campaigns/${encodeURIComponent(id)}/status`,
    { status }
  );
}

// ========== CONTACT OTP, LIVENESS CANCEL/FALLBACK & 1-PAGE VENDOR APPLICATION ==========

export function sendContactOtpApi(channel: 'phone' | 'email') {
  return postJson<{
    ok: boolean;
    configured: boolean;
    deliveryMode?: string;
    channel: 'phone' | 'email';
    expiresAt?: string;
    demoPreviewCode?: string;
    message?: string;
  }>('/api/auth/contact-otp/send', { channel });
}

export function verifyContactOtpApi(payload: { channel: 'phone' | 'email'; code: string }) {
  return postJson<{
    ok: boolean;
    channel: 'phone' | 'email';
    user: AuthUserSessionPayload;
    message?: string;
  }>('/api/auth/contact-otp/verify', payload);
}

export function cancelLivenessSessionApi(payload: { nonceToken: string; reason?: string }) {
  return postJson<{ ok: boolean; livenessStatus: string; message?: string }>(
    '/api/verification/liveness/cancel',
    payload
  );
}

export function requestLivenessManualFallbackApi(payload: {
  subjectRole: 'customer' | 'vendor_rep';
  reason: string;
}) {
  return postJson<{ ok: boolean; livenessStatus: string; message?: string }>(
    '/api/verification/liveness/manual-fallback',
    payload
  );
}

export interface VendorApplicationDto {
  id: string;
  vendorId: string;
  ownerUid: string;
  registeredBusinessName: string;
  storeName: string;
  cacType: 'BN' | 'RC' | 'IT' | 'LP' | 'LLP' | 'OTHER';
  cacNumber: string;
  city: string;
  state: string;
  websiteUrl?: string | null;
  applicantFullName: string;
  applicantPosition: string;
  businessEmail: string;
  businessPhone: string;
  authorityConfirmed: boolean;
  socialLinks?: Array<{
    id: string;
    platform: string;
    url: string;
    handle?: string;
    verifiedStatus?: 'pending' | 'verified' | 'flagged';
  }>;
  socialLinksCount?: number;
  documentsCount?: number;
  latestCacResult?: string;
  latestSocialResult?: string;
  agreementAccepted: boolean;
  agreementAcceptedAt: string | null;
  status: 'draft' | 'submitted' | 'under_review' | 'more_info_required' | 'approved' | 'not_approved' | 'suspended';
  reviewNotes?: string | null;
  reviewedByUid?: string | null;
  reviewedByName?: string | null;
  reviewedAt: string | null;
  lastVendorUpdateNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function fetchMyVendorApplicationApi() {
  return getJson<{ ok: boolean; application: VendorApplicationDto | null }>('/api/vendor/applications/me');
}

export function respondVendorMoreInfoApi(
  applicationId: string,
  payload: {
    responseNote: string;
    cacNumber?: string;
    cacType?: 'BN' | 'RC' | 'IT' | 'LP' | 'LLP' | 'OTHER';
    websiteUrl?: string;
    socialLinks?: Array<{ platform: string; url: string; handle?: string }>;
  }
) {
  return postJson<{ ok: boolean; application: VendorApplicationDto }>(
    `/api/vendor/applications/${encodeURIComponent(applicationId)}/more-info`,
    payload
  );
}

// ========== LEGAL DOCUMENTS CMS & PRIVACY RIGHTS ==========

export type LegalDocType =
  | 'customer_terms'
  | 'vendor_terms'
  | 'privacy_notice'
  | 'biometric_notice'
  | 'returns_policy'
  | 'warranty_policy'
  | 'customised_policy';

export interface LegalDocumentVersionDto {
  id: string;
  documentId: string;
  versionNumber: string;
  status: 'draft' | 'published' | 'archived';
  markdownContent: string;
  changeSummary: string;
  effectiveDateLabel: string;
  requiresReacceptance: boolean;
  unresolvedPlaceholders: string[];
  contentHash: string;
  createdByUid?: string | null;
  publishedByUid?: string | null;
  publishedAt?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LegalDocumentWithVersionsDto {
  id: string;
  slug: string;
  docType: LegalDocType;
  title: string;
  summary: string;
  audience: string;
  isActive: boolean;
  hasPublishedVersion?: boolean;
  publishedVersion?: LegalDocumentVersionDto | null;
  latestDraftPreview?: LegalDocumentVersionDto | null;
  activeVersion?: LegalDocumentVersionDto | null;
  currentPublishedVersion?: LegalDocumentVersionDto | null;
  latestDraftVersion?: LegalDocumentVersionDto | null;
  versions?: LegalDocumentVersionDto[];
}

export interface PrivacyRightsRequestDto {
  id: string;
  userUid: string;
  email: string;
  requestType: 'access' | 'correction' | 'deletion' | 'restriction' | 'withdraw_consent' | 'objection';
  details: string;
  status: 'pending' | 'in_review' | 'completed' | 'rejected';
  resolutionNotes?: string | null;
  handledByUid?: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

export function fetchLegalDocumentsPublicApi() {
  return getJson<{ ok: boolean; documents: LegalDocumentWithVersionsDto[] }>('/api/legal/documents');
}

export function fetchLegalDocumentApi(slugOrId: string) {
  return getJson<{
    ok: boolean;
    document: LegalDocumentWithVersionsDto;
    activeVersion: LegalDocumentVersionDto | null;
    isDraftPreview: boolean;
  }>(`/api/legal/documents/${encodeURIComponent(slugOrId)}`);
}

export function fetchMyLegalAcceptancesApi() {
  return getJson<{
    ok: boolean;
    acceptances?: Array<Record<string, any>>;
    pendingReacceptances: Array<{
      documentId: string;
      slug: string;
      docType: LegalDocType;
      title: string;
      publishedVersionId: string;
      publishedVersionNumber: string;
      effectiveDateLabel: string;
    }>;
    history: Array<Record<string, any>>;
  }>('/api/legal/my-acceptances');
}

export function acceptLegalDocumentApi(payload: {
  documentId?: string;
  slug?: string;
  versionId?: string;
  subjectRole?: 'customer' | 'vendor';
  context?: string;
}) {
  return postJson<{ ok: boolean; acceptance: Record<string, any> }>('/api/legal/accept', payload);
}

export function submitPrivacyRightsRequestApi(payload: {
  requestType: PrivacyRightsRequestDto['requestType'];
  details: string;
}) {
  return postJson<{ ok: boolean; request: PrivacyRightsRequestDto }>('/api/privacy/requests', payload);
}

export function fetchMyPrivacyRequestsApi() {
  return getJson<{ ok: boolean; requests: PrivacyRightsRequestDto[] }>('/api/privacy/requests/me');
}

export function fetchAdminLegalDocumentsApi() {
  return getJson<{
    ok: boolean;
    documents: LegalDocumentWithVersionsDto[];
    recentAcceptances: Array<Record<string, any>>;
  }>('/api/admin/legal/documents');
}

export function createAdminLegalDraftApi(
  documentId: string,
  payload: {
    versionNumber?: string;
    markdownContent: string;
    changeSummary?: string;
    effectiveDateLabel?: string;
    requiresReacceptance?: boolean;
  }
) {
  return postJson<{ ok: boolean; version: LegalDocumentVersionDto }>(
    `/api/admin/legal/documents/${encodeURIComponent(documentId)}/drafts`,
    payload
  );
}

export function updateAdminLegalDraftApi(
  versionId: string,
  payload: {
    markdownContent?: string;
    changeSummary?: string;
    effectiveDateLabel?: string;
    requiresReacceptance?: boolean;
  }
) {
  return patchJson<{ ok: boolean; version: LegalDocumentVersionDto }>(
    `/api/admin/legal/versions/${encodeURIComponent(versionId)}`,
    payload
  );
}

export function publishAdminLegalVersionApi(
  versionId: string,
  payload: {
    effectiveDateLabel?: string;
    requiresReacceptance?: boolean;
    changeSummary?: string;
  }
) {
  return postJson<{
    ok: boolean;
    version?: LegalDocumentVersionDto;
    unresolvedPlaceholders?: string[];
  }>(`/api/admin/legal/versions/${encodeURIComponent(versionId)}/publish`, payload);
}

export function archiveAdminLegalVersionApi(versionId: string) {
  return postJson<{ ok: boolean; version: LegalDocumentVersionDto }>(
    `/api/admin/legal/versions/${encodeURIComponent(versionId)}/archive`,
    {}
  );
}

export function fetchAdminPrivacyRequestsApi(status?: string) {
  return getJson<{ ok: boolean; requests: PrivacyRightsRequestDto[] }>(
    `/api/admin/privacy/requests${buildQuery({ status })}`
  );
}

export function updateAdminPrivacyRequestApi(
  id: string,
  payload: { status: PrivacyRightsRequestDto['status']; resolutionNotes: string }
) {
  return patchJson<{ ok: boolean; request: PrivacyRightsRequestDto }>(
    `/api/admin/privacy/requests/${encodeURIComponent(id)}`,
    payload
  );
}

// ========== ADMIN VERIFICATION CENTRE & RESTRICTED NIN REVEAL ==========

export interface AdminVerificationOverviewResponse {
  ok: boolean;
  providerReadiness: {
    nin: { configured: boolean; provider: string; mode: string; missingFields: string[] };
    liveness: { configured: boolean; provider: string; mode: string; missingFields: string[] };
    faceMatch: { enabled: boolean; configured: boolean; provider: string };
    retentionDays: number;
  };
  kpis: {
    totalCustomerSignups: number;
    newSignups7d: number;
    totalVendorApplications: number;
    vendorAppsByStatus: Record<string, number>;
    pendingIdentityReviews: number;
    failedIdentityChecks: number;
    recentManualReviewsCount: number;
    totalIdentityAttempts: number;
  };
  recentReviews: Array<Record<string, any>>;
}

export function fetchAdminVerificationOverviewApi() {
  return getJson<AdminVerificationOverviewResponse>('/api/admin/verification-centre/overview');
}

export function fetchAdminVendorApplicationsApi(params: { q?: string; status?: string } = {}) {
  return getJson<{ ok: boolean; applications: VendorApplicationDto[] }>(
    `/api/admin/vendor-applications${buildQuery(params)}`
  );
}

export function fetchAdminVendorApplicationDetailApi(id: string) {
  return getJson<{
    ok: boolean;
    application: VendorApplicationDto;
    manualRecords: Array<Record<string, any>>;
    documents: VendorOnboardingDocDto[];
    verificationEvents: Array<Record<string, any>>;
  }>(`/api/admin/vendor-applications/${encodeURIComponent(id)}`);
}

export function submitManualCacReviewApi(
  applicationId: string,
  payload: {
    verificationSource?: string;
    result: 'matched' | 'discrepancy' | 'not_found' | 'pending';
    checklist: Record<string, boolean>;
    discrepancies?: string;
    notes: string;
  }
) {
  return postJson<{ ok: boolean; record: Record<string, any> }>(
    `/api/admin/vendor-applications/${encodeURIComponent(applicationId)}/manual-cac`,
    payload
  );
}

export function submitManualSocialReviewApi(
  applicationId: string,
  payload: {
    result: 'verified' | 'discrepancy' | 'needs_info' | 'pending';
    checklist: Record<string, boolean>;
    discrepancies?: string;
    notes: string;
  }
) {
  return postJson<{ ok: boolean; record: Record<string, any> }>(
    `/api/admin/vendor-applications/${encodeURIComponent(applicationId)}/manual-social`,
    payload
  );
}

export function decideVendorApplicationApi(
  applicationId: string,
  payload: {
    decision: 'under_review' | 'more_info_required' | 'approved' | 'not_approved' | 'suspended' | 'reopen';
    notes: string;
  }
) {
  return postJson<{ ok: boolean; application: VendorApplicationDto }>(
    `/api/admin/vendor-applications/${encodeURIComponent(applicationId)}/decision`,
    payload
  );
}

export function revealSensitiveNinApi(payload: { uid: string; reason: string }) {
  return postJson<{
    ok: boolean;
    uid: string;
    name: string;
    ninMasked: string;
    ninValue: string | null;
    ninVerifiedName: string | null;
    ninStatus: string;
    retentionExpiresAt: string | null;
    outcome: string;
    auditedAt: string;
  }>('/api/admin/verifications/sensitive-reveal', payload);
}

// ========== STARTER PACKS, COMPATIBILITY, RETURNS, VENDOR POLICIES & CUSTOMISE ==========

export function saveVendorOnboardingPoliciesApi(payload: {
  returnPolicy30DayAccepted: true;
  additionalWarrantyMonths: 0 | 3 | 6 | 12;
  warrantyCoverage: string;
  warrantyExclusions: string;
  warrantyClaimProcess?: string;
  warrantyCommitmentConfirmed: true;
}) {
  return postJson<{ ok: boolean; vendor: VendorStorefront }>(
    '/api/vendor/onboarding/policies',
    payload
  );
}

export function fetchStarterPacksApi(params: { vendorId?: string; category?: string; q?: string } = {}) {
  return getJson<{ ok: boolean; starterPacks: StarterPackDto[] }>(
    `/api/starter-packs${buildQuery(params)}`
  );
}

export function fetchStarterPackByIdApi(id: string) {
  return getJson<{ ok: boolean; starterPack: StarterPackDto }>(
    `/api/starter-packs/${encodeURIComponent(id)}`
  );
}

export function fetchVendorStarterPacksApi(vendorId?: string) {
  return getJson<{
    ok: boolean;
    starterPacks: Array<StarterPackDto & { ordersCount?: number; revenueNaira?: number }>;
  }>(`/api/vendor/starter-packs${buildQuery({ vendorId })}`);
}

export function createVendorStarterPackApi(payload: {
  title: string;
  description?: string;
  mainListingId: string;
  accessories: Array<{ listingId: string; quantity: number }>;
  packagePriceNaira: number;
  stockQuantity?: number;
  promoLabel?: string;
  isComboDeal?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  status?: 'active' | 'paused';
  categoryHint?: string;
}) {
  return postJson<{ ok: boolean; starterPack: StarterPackDto }>(
    '/api/vendor/starter-packs',
    payload
  );
}

export function updateVendorStarterPackApi(
  id: string,
  payload: Partial<{
    title: string;
    description: string;
    packagePriceNaira: number;
    stockQuantity: number;
    promoLabel: string;
    status: 'active' | 'paused' | 'ended';
  }>
) {
  return patchJson<{ ok: boolean; starterPack: StarterPackDto }>(
    `/api/vendor/starter-packs/${encodeURIComponent(id)}`,
    payload
  );
}

export function fetchAdminStarterPacksApi() {
  return getJson<{
    ok: boolean;
    summary: { total: number; active: number; paused: number; ended: number; flagged: number };
    starterPacks: Array<
      StarterPackDto & { ordersCount?: number; revenueNaira?: number; complaintsCount?: number }
    >;
  }>('/api/admin/starter-packs');
}

export function moderateAdminStarterPackApi(
  id: string,
  payload: { status: 'active' | 'paused' | 'ended' | 'flagged'; reason: string }
) {
  return postJson<{ ok: boolean; id: string; status: string; flagReason?: string | null }>(
    `/api/admin/starter-packs/${encodeURIComponent(id)}/moderate`,
    payload
  );
}

export function fetchCompatibleAccessoriesApi(listingId: string) {
  return getJson<{
    ok: boolean;
    deviceListingId: string;
    accessories: CompatibleAccessoryCandidateDto[];
  }>(`/api/listings/${encodeURIComponent(listingId)}/compatible-accessories`);
}

export function linkVendorCompatibleAccessoryApi(
  deviceListingId: string,
  payload: { accessoryListingId: string; compatibilityNotes?: string }
) {
  return postJson<{ ok: boolean; link: Record<string, any> }>(
    `/api/vendor/listings/${encodeURIComponent(deviceListingId)}/compatible-accessories`,
    payload
  );
}

export function unlinkVendorCompatibleAccessoryApi(deviceListingId: string, linkId: string) {
  return deleteJson<{ ok: boolean; deletedId: string }>(
    `/api/vendor/listings/${encodeURIComponent(deviceListingId)}/compatible-accessories/${encodeURIComponent(linkId)}`
  );
}

export function moderateAdminCompatibilityLinkApi(
  linkId: string,
  payload: { disabled: boolean; reason: string }
) {
  return postJson<{ ok: boolean; link: Record<string, any> }>(
    `/api/admin/compatibility/${encodeURIComponent(linkId)}/moderate`,
    payload
  );
}

export function fetchReturnCasesApi() {
  return getJson<{ ok: boolean; returnCases: ReturnCaseDto[] }>('/api/returns');
}

export function createReturnCaseApi(payload: {
  orderId: string;
  reason: ReturnCaseDto['reason'];
  description: string;
  evidenceFileIds?: string[];
  returnDeliveryCostNaira?: number;
}) {
  return postJson<{ ok: boolean; returnCase: ReturnCaseDto }>('/api/returns', payload);
}

export function respondReturnCaseApi(
  returnCaseId: string,
  payload: {
    decision: 'approved' | 'rejected' | 'vendor_responded';
    response: string;
    returnDeliveryCostNaira?: number;
  }
) {
  return postJson<{ ok: boolean; returnCase: ReturnCaseDto }>(
    `/api/returns/${encodeURIComponent(returnCaseId)}/respond`,
    payload
  );
}

export function escalateReturnCaseApi(returnCaseId: string, note?: string) {
  return postJson<{ ok: boolean; returnCase: ReturnCaseDto }>(
    `/api/returns/${encodeURIComponent(returnCaseId)}/escalate`,
    { note }
  );
}

export function adminResolveReturnCaseApi(
  returnCaseId: string,
  payload: {
    status: 'approved' | 'rejected' | 'refunded' | 'closed';
    adminDecision: string;
    refundAmountNaira?: number;
  }
) {
  return postJson<{ ok: boolean; returnCase: ReturnCaseDto }>(
    `/api/admin/returns/${encodeURIComponent(returnCaseId)}/resolve`,
    payload
  );
}

export function fetchCustomiseListingsApi(vendorId?: string) {
  return getJson<{ ok: boolean; listings: DeviceListing[] }>(
    `/api/customise/listings${buildQuery({ vendorId })}`
  );
}

export function fetchCustomiseServicesApi(vendorId?: string, includeInactive?: boolean) {
  return getJson<{ ok: boolean; services: CustomiseServiceDto[] }>(
    `/api/customise/services${buildQuery({
      vendorId,
      includeInactive: includeInactive ? 'true' : undefined,
    })}`
  );
}

export function createVendorCustomiseServiceApi(payload: {
  title: string;
  description: string;
  compatibleModels: string[];
  pricingType: 'fixed' | 'quote_based';
  basePriceNaira: number;
  turnaroundDays: number;
  workmanshipWarrantyMonths: number;
  partsWarrantyMonths: number;
  isActive?: boolean;
}) {
  return postJson<{ ok: boolean; service: CustomiseServiceDto }>(
    '/api/vendor/customise/services',
    payload
  );
}

export function createVendorCustomisedListingApi(payload: {
  title: string;
  category: 'phones' | 'laptops' | 'tablets' | 'smartwatches' | 'gaming';
  subcategory?: string;
  brand: string;
  model: string;
  price: number;
  stockQuantity: number;
  cosmeticGrade?: 'Grade A' | 'Grade B' | 'Grade C' | 'Grade D';
  images: string[];
  originalManufacturer: string;
  originalModel: string;
  requestedFinish: string;
  modifiedParts: string[];
  originalPartsRetained: string[];
  warrantyImpactNotes: string;
  disclosureStatement: string;
  storage?: string;
  color?: string;
}) {
  return postJson<{ ok: boolean; listing: DeviceListing }>(
    '/api/vendor/customise/listings',
    payload
  );
}

export function fetchCustomiseRequestsApi() {
  return getJson<{ ok: boolean; requests: CustomiseRequestDto[] }>('/api/customise/requests');
}

export function createCustomiseRequestApi(payload: {
  vendorId: string;
  serviceId?: string | null;
  mode: 'customer_owned' | 'vendor_supplied';
  originalManufacturer: string;
  originalModel: string;
  requestedFinish: string;
  workScope: string;
  referenceImageIds?: string[];
  deliveryMethod?: 'usedright_delivery' | 'physical_pickup';
}) {
  return postJson<{ ok: boolean; request: CustomiseRequestDto }>('/api/customise/requests', payload);
}

export function quoteCustomiseRequestApi(
  requestId: string,
  payload: { quoteAmountNaira: number; quoteNotes: string }
) {
  return postJson<{ ok: boolean; request: CustomiseRequestDto }>(
    `/api/vendor/customise/requests/${encodeURIComponent(requestId)}/quote`,
    payload
  );
}

export function decideCustomiseQuoteApi(requestId: string, decision: 'accept' | 'reject') {
  return postJson<{ ok: boolean; request: CustomiseRequestDto }>(
    `/api/customise/requests/${encodeURIComponent(requestId)}/quote-decision`,
    { decision }
  );
}

export function payCustomiseRequestApi(requestId: string, verifyReference?: string) {
  return postJson<{
    ok: boolean;
    mode?: string;
    requiresRedirect?: boolean;
    reference?: string;
    authorizationUrl?: string;
    request?: CustomiseRequestDto;
  }>(`/api/customise/requests/${encodeURIComponent(requestId)}/pay`, { verifyReference });
}

export function recordCustomiseHandoverApi(
  requestId: string,
  payload: {
    direction: 'inbound_to_vendor' | 'outbound_to_customer';
    deviceIdentity: string;
    imeiOrSerial?: string;
    existingCondition: string;
    accessoriesReceived?: string[];
    photoFileIds?: string[];
    notes?: string;
  }
) {
  return postJson<{ ok: boolean; handover: Record<string, any> }>(
    `/api/vendor/customise/requests/${encodeURIComponent(requestId)}/handover`,
    payload
  );
}

export function updateCustomiseProgressApi(
  requestId: string,
  payload: { stage: 'in_progress' | 'completed'; note: string; photoFileIds?: string[] }
) {
  return postJson<{ ok: boolean; request: CustomiseRequestDto }>(
    `/api/vendor/customise/requests/${encodeURIComponent(requestId)}/progress`,
    payload
  );
}

export function proposeCustomiseScopeChangeApi(
  requestId: string,
  payload: { description: string; additionalCostNaira: number }
) {
  return postJson<{ ok: boolean; scopeChange: Record<string, any> }>(
    `/api/vendor/customise/requests/${encodeURIComponent(requestId)}/scope-change`,
    payload
  );
}

export function decideCustomiseScopeChangeApi(
  requestId: string,
  changeId: string,
  decision: 'approve' | 'reject'
) {
  return postJson<{ ok: boolean; scopeChange: Record<string, any> }>(
    `/api/customise/requests/${encodeURIComponent(requestId)}/scope-change/${encodeURIComponent(changeId)}/decision`,
    { decision }
  );
}

export function fetchAdminCustomiseOverviewApi() {
  return getJson<{
    ok: boolean;
    listings: DeviceListing[];
    services: CustomiseServiceDto[];
    requests: CustomiseRequestDto[];
  }>('/api/admin/customise/overview');
}

export function flagAdminCustomisedListingApi(
  listingId: string,
  payload: { flagged: boolean; pauseListing: boolean; reason: string }
) {
  return postJson<{ ok: boolean; listing: DeviceListing }>(
    `/api/admin/customise/listings/${encodeURIComponent(listingId)}/flag`,
    payload
  );
}

export function lookupDeviceSpecsApi(params: {
  category?: string;
  brand?: string;
  model?: string;
  title?: string;
  storage?: string;
  ram?: string;
  color?: string;
  modelYear?: number;
  operatingSystem?: string;
  processor?: string;
  screenSize?: string;
  simStatus?: string;
  isWifiOnly?: boolean;
}) {
  return getJson<{
    ok: boolean;
    specs: {
      model: string;
      brand: string;
      series: string;
      screenSize: string;
      screenType: string;
      storageSize: string;
      operatingSystemChip: string;
      color: string;
      releaseDate: string;
      connectivity: string;
      weight: string;
      ram?: string;
      source: 'vendor_override' | 'preset' | 'derived';
    };
    categorySpecs: Record<string, string>;
  }>(
    `/api/specs/lookup${buildQuery({
      ...params,
      isWifiOnly:
        typeof params.isWifiOnly === 'boolean' ? String(params.isWifiOnly) : undefined,
    })}`
  );
}

