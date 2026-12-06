import crypto from 'node:crypto';
import { and, desc, eq, gte, gt, lt, ne, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import {
  birthdayRewardCampaigns,
  campaignRedemptions,
  conversations,
  deliverySubsidies,
  disputes,
  immutableAuditLogs,
  inventoryReservations,
  ledgerAccounts,
  ledgerEntries,
  listingPriceHistory,
  listings,
  makerCheckerApprovals,
  messages,
  moderationFlags,
  orderCampaignSnapshots,
  orders,
  parentOrders,
  paymentHolds,
  paymentSessions,
  paymentWebhookEvents,
  platformSettings,
  promotionalCredits,
  promotionsCampaigns,
  referralClaims,
  starterPackItems,
  starterPacks,
  vendors,
  vendorSocialVerifications,
  vendorVerificationAccessLogs,
  vendorVerificationEvents,
  warrantyClaims,
} from '../db/schema.ts';
import { ensureDatabaseSeeded, hashDeliveryPinHmac } from '../db/seed.ts';
import type { UserRecordDto } from '../db/users.ts';
import {
  evaluateCampaignsPure,
  mapCampaignRowToDto,
  type CampaignCheckoutEvaluation,
} from './campaignEngine.ts';
import { withDbTransaction } from './dbTransaction.ts';
import {
  isDemoAccountEmail,
  isDemoIsolationViolation,
  isDemoModeAllowed,
  resolveAppEnvironment,
} from './environment.ts';
import { emitRealtimeEvent } from './realtimeHub.ts';
import {
  DEFAULT_MAKER_CHECKER_THRESHOLDS,
  DepartmentScope,
  hasStaffPermission,
  isSuperAdminOrOwner,
  MakerCheckerApprovalItem,
  MakerCheckerThresholds,
  sanitizeListingForPublic,
  sanitizeVendorSensitiveFields,
  StaffProfileDto,
} from './governance.ts';
import { jobQueue, processJobQueueTick } from './jobQueue.ts';
import {
  getAnonymizedWishlistCounts,
  getUserWishlistItems,
  listScopedNotificationsForViewer,
  syncAppNotificationsToPg,
} from './wishlistNotifications.ts';
import type {
  AppNotification,
  AuditLogEntry,
  BlockRecord,
  CartItem,
  ChatMessage,
  DeliveryConfig,
  DeliveryMethod,
  DeviceListing,
  DisputeRecord,
  ForeignUseEvidenceBatch,
  GiftOrderDetails,
  MarketplaceState,
  MessageConversation,
  ModerationFlag,
  Order,
  ParentOrderRecord,
  PayerInfoRecord,
  PaymentHold,
  PlatformConfig,
  PlatformFeeConfig,
  PolicyDocument,
  ProductVariation,
  RecipientComplaintRecord,
  SellerVerificationState,
  StarterPackDto,
  StarterPackItemDto,
  ThirdPartyPayerDeclaration,
  UserReport,
  VendorAgreementAcceptance,
  VendorStorefront,
  WarrantyClaim,
  WarrantyPolicyConfig,
} from '../types/marketplace.ts';
import { createMultiVendorOrdersFromCheckout } from '../utils/transactionEngine.ts';
import { calculateMultiVendorCheckoutQuote } from '../utils/marketplace.ts';
import { computeStarterPackAvailableStock } from '../utils/taxonomyAndCompatibility.ts';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog.ts';

export class HttpDomainError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export interface SystemAlertRecord {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  source: string;
  title: string;
  detail: string;
  createdAt: string;
  resolved: boolean;
}

export interface ImmutableAuditLogDto {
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
}

export async function appendImmutableAuditLog(entry: {
  actorId: string;
  actorRole: string;
  department: DepartmentScope | 'customer_action' | 'vendor_action' | 'system';
  action: string;
  targetType: string;
  targetId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  reason: string;
  approvalId?: string | null;
  approverId?: string | null;
  executionStatus?: 'executed' | 'queued' | 'rejected' | 'blocked';
  actorType?: 'staff' | 'buyer' | 'vendor' | 'system' | 'webhook';
  correlationId?: string | null;
  ipHash?: string | null;
  outcome?: 'success' | 'failure' | 'blocked';
}): Promise<ImmutableAuditLogDto> {
  const [inserted] = await db
    .insert(immutableAuditLogs)
    .values({
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      department: entry.department,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      beforeState: entry.beforeState ?? null,
      afterState: entry.afterState ?? null,
      reason: entry.reason,
      approvalId: entry.approvalId ?? null,
      approverId: entry.approverId ?? null,
      executionStatus: entry.executionStatus ?? 'executed',
      actorType: entry.actorType ?? (entry.actorRole === 'buyer' || entry.actorRole === 'seller_approved' || entry.actorRole === 'seller_pending' ? entry.actorRole : 'staff'),
      correlationId: entry.correlationId ?? null,
      ipHash: entry.ipHash ?? null,
      outcome: entry.outcome ?? (entry.executionStatus === 'blocked' || entry.executionStatus === 'rejected' ? 'blocked' : 'success'),
      environment: resolveAppEnvironment(),
    })
    .returning();

  return {
    id: inserted.id,
    actorId: inserted.actorId,
    actorRole: inserted.actorRole,
    department: inserted.department,
    action: inserted.action,
    targetType: inserted.targetType,
    targetId: inserted.targetId,
    beforeState: inserted.beforeState,
    afterState: inserted.afterState,
    reason: inserted.reason,
    approvalId: inserted.approvalId,
    approverId: inserted.approverId,
    executionStatus: inserted.executionStatus,
    createdAt: inserted.createdAt.toISOString(),
  };
}

export async function getSettingValue<T>(key: string, fallback: T): Promise<T> {
  await ensureDatabaseSeeded();
  const rows = await withDbRetry(() =>
    db.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1)
  );
  if (!rows[0]) return fallback;
  return rows[0].value as unknown as T;
}

export async function setSettingValue(
  key: string,
  value: Record<string, unknown>,
  updatedBy: string
): Promise<void> {
  await db
    .insert(platformSettings)
    .values({
      key,
      value,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: {
        value,
        updatedBy,
        updatedAt: new Date(),
      },
    });
}

export async function getMakerCheckerThresholds(): Promise<MakerCheckerThresholds> {
  const raw = await getSettingValue<Partial<MakerCheckerThresholds>>(
    'maker_checker_thresholds',
    DEFAULT_MAKER_CHECKER_THRESHOLDS
  );
  return { ...DEFAULT_MAKER_CHECKER_THRESHOLDS, ...raw };
}

export async function loadFullMarketplaceState(): Promise<MarketplaceState> {
  await ensureDatabaseSeeded();

  const nowForReservations = new Date();
  const [
    vendorRows,
    listingRows,
    activeReservationRows,
    parentOrderRows,
    orderRows,
    holdRows,
    convRows,
    msgRows,
    disputeRows,
    claimRows,
    modRows,
    settingRows,
    auditRows,
  ] = await withDbRetry(() =>
    Promise.all([
      db.select().from(vendors),
      db.select().from(listings),
      db
        .select()
        .from(inventoryReservations)
        .where(
          and(
            eq(inventoryReservations.status, 'active'),
            gt(inventoryReservations.expiresAt, nowForReservations)
          )
        ),
      db.select().from(parentOrders).orderBy(desc(parentOrders.createdAt)),
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(paymentHolds).orderBy(desc(paymentHolds.updatedAt)),
      db.select().from(conversations).orderBy(desc(conversations.updatedAt)),
      db.select().from(messages).orderBy(messages.createdAt),
      db.select().from(disputes).orderBy(desc(disputes.createdAt)),
      db.select().from(warrantyClaims).orderBy(desc(warrantyClaims.createdAt)),
      db.select().from(moderationFlags).orderBy(desc(moderationFlags.createdAt)),
      db.select().from(platformSettings),
      db.select().from(immutableAuditLogs).orderBy(desc(immutableAuditLogs.createdAt)).limit(150),
    ])
  );

  const settingsMap = new Map<string, Record<string, unknown>>(
    settingRows.map((s) => [s.key, s.value])
  );

  const msgsByConv = new Map<string, ChatMessage[]>();
  for (const m of msgRows) {
    const arr = msgsByConv.get(m.conversationId) || [];
    arr.push(m.payload as unknown as ChatMessage);
    msgsByConv.set(m.conversationId, arr);
  }

  const hydratedVendors: Array<VendorStorefront & { ownerUid?: string }> = vendorRows.map((v) => ({
    ...(v.payload as unknown as VendorStorefront),
    id: v.id,
    ...(v.ownerUid ? { ownerUid: v.ownerUid } : {}),
    vendorNumber: v.vendorNumber,
    name: v.name,
    state: v.state,
    businessType: (v.businessType as VendorStorefront['businessType']) || 'registered_business',
    cacNumber: v.cacNumber || (v.payload as any)?.cacNumber || '',
    cacStatus: (v.cacStatus as VendorStorefront['cacStatus']) || 'not_submitted',
    cacVerifiedAt: v.cacVerifiedAt ? v.cacVerifiedAt.toISOString() : null,
    cacDocumentFileId: v.cacDocumentFileId ?? null,
    repNinStatus:
      v.repNinStatus && v.repNinStatus !== 'unverified'
        ? (v.repNinStatus as VendorStorefront['repNinStatus'])
        : 'not_started',
    repLivenessStatus: (v.repLivenessStatus as VendorStorefront['repLivenessStatus']) || 'not_started',
    repFaceMatchStatus: (v.repFaceMatchStatus as VendorStorefront['repFaceMatchStatus']) || 'not_performed',
    bankVerificationStatus: (v.bankVerificationStatus as VendorStorefront['bankVerificationStatus']) || 'unverified',
    resubmissionCount: v.resubmissionCount ?? 0,
    lastVerificationNotes: v.lastVerificationNotes ?? null,
    verificationStatus: v.verificationStatus as VendorStorefront['verificationStatus'],
    identityVerificationStatus: v.identityStatus as VendorStorefront['identityVerificationStatus'],
    socialVerificationStatus: v.socialVerificationStatus as VendorStorefront['socialVerificationStatus'],
    verificationBadge: v.originVerified,
    isSuspended: v.suspended,
    payoutBankAccount: (v.payoutBank as unknown as VendorStorefront['payoutBankAccount']) || undefined,
    returnPolicy30DayAccepted: Boolean(v.returnPolicy30DayAccepted),
    returnPolicyConfirmedAt: v.returnPolicyConfirmedAt ? v.returnPolicyConfirmedAt.toISOString() : null,
    additionalWarrantyMonths: v.additionalWarrantyMonths ?? 3,
    warrantyCoverage: v.warrantyCoverage ?? null,
    warrantyExclusions: v.warrantyExclusions ?? null,
    warrantyClaimProcess: v.warrantyClaimProcess ?? null,
  }));

  const reservedByVariation = new Map<string, number>();
  const reservedTotalByListing = new Map<string, number>();
  for (const resRow of activeReservationRows) {
    const qty = Math.max(0, Number(resRow.quantity || 0));
    reservedTotalByListing.set(
      resRow.listingId,
      (reservedTotalByListing.get(resRow.listingId) || 0) + qty
    );
    if (resRow.variationId) {
      const varKey = `${resRow.listingId}::${resRow.variationId}`;
      reservedByVariation.set(varKey, (reservedByVariation.get(varKey) || 0) + qty);
    }
  }

  const hydratedListings: DeviceListing[] = listingRows.map((l) => {
    const p = l.payload as unknown as DeviceListing;
    const hydratedVariations: ProductVariation[] | undefined = Array.isArray(p.variations)
      ? p.variations.map((v) => ({
          ...v,
          reservedQuantity: reservedByVariation.get(`${l.id}::${v.id}`) || 0,
        }))
      : p.variations;
    const reservedQty = reservedTotalByListing.get(l.id) || 0;
    return {
      ...p,
      id: l.id,
      sellerId: l.vendorId,
      title: l.title,
      category: l.category,
      subcategory: l.subcategory ?? p.subcategory,
      brand: l.brand,
      price: l.priceNaira,
      stockQuantity: l.stockQuantity,
      totalStock: l.stockQuantity,
      reservedQuantity: reservedQty,
      ...(hydratedVariations ? { variations: hydratedVariations } : {}),
      cosmeticGrade: l.cosmeticGrade as DeviceListing['cosmeticGrade'],
      sellerVerified: l.verifiedVendor,
      originEvidenceReviewed: l.originVerified,
      isCustomised: Boolean(l.isCustomised ?? p.isCustomised),
      compatibilityProfile:
        (l.compatibilityProfile && Object.keys(l.compatibilityProfile).length > 0
          ? l.compatibilityProfile
          : p.compatibilityProfile) as DeviceListing['compatibilityProfile'],
      customisationSpec:
        (l.customisationSpec && Object.keys(l.customisationSpec).length > 0
          ? l.customisationSpec
          : p.customisationSpec) as DeviceListing['customisationSpec'],
      disclosedFaults: l.disclosedFaults,
      status: l.stockQuantity <= 0 && p.status === 'Active' ? 'Sold' : p.status,
      isSold: l.stockQuantity <= 0 ? true : p.isSold,
    };
  });

  const hydratedOrders: Order[] = orderRows.map((o) => {
    const p = o.payload as unknown as Order;
    return {
      ...p,
      id: o.id,
      orderNumber: o.orderNumber,
      parentOrderId: o.parentOrderId || p.parentOrderId,
      vendorId: o.vendorId,
      buyerId: o.buyerUid,
      fulfillmentStatus: o.fulfillmentStatus as Order['fulfillmentStatus'],
      paymentStatus: o.paymentStatus as Order['paymentStatus'],
      totalAmount: o.totalAmount,
      itemPrice: o.itemPrice,
      deliveryFee: o.deliveryFee,
      deliveryVerificationCodeHash: o.deliveryPinHash || p.deliveryVerificationCodeHash,
      deliveryCodeUsedAt: o.deliveryCodeUsedAt?.toISOString() || p.deliveryCodeUsedAt,
      inspectionWindowHours: o.inspectionWindowHours,
      deliveredAt: o.inspectionStartedAt?.toISOString() || p.deliveredAt,
      inspectionExpiresAt: o.inspectionExpiresAt?.toISOString() || p.inspectionExpiresAt,
      disputePaused: o.disputePaused,
    };
  });

  const hydratedConvs: MessageConversation[] = convRows.map((c) => {
    const p = c.payload as unknown as MessageConversation;
    const convMessages = msgsByConv.get(c.id) || [];
    const last = convMessages[convMessages.length - 1];
    return {
      ...p,
      id: c.id,
      vendorId: c.vendorId,
      buyerId: c.buyerUid,
      orderId: c.orderId || p.orderId,
      orderNumber: c.orderNumber || p.orderNumber,
      stage: (c.stage as MessageConversation['stage']) || p.stage,
      messages: convMessages.length > 0 ? convMessages : p.messages || [],
      lastMessage: last?.text || p.lastMessage || '',
      lastMessageTime: last?.timestamp || p.lastMessageTime || '',
    };
  });

  const platformConfig = (settingsMap.get('platform_config') as unknown as PlatformConfig) || {
    brandNewEnabled: true,
    inspectionHours: 24,
    categories: [],
  };
  const initialDefaults = createInitialMarketplaceState();
  const feeConfig =
    (settingsMap.get('fee_config') as unknown as PlatformFeeConfig) ||
    initialDefaults.feeConfig;
  const deliveryConfig =
    (settingsMap.get('delivery_config') as unknown as DeliveryConfig) ||
    initialDefaults.deliveryConfig;
  const warrantyConfig = settingsMap.get('warranty_config') as unknown as
    | WarrantyPolicyConfig
    | undefined;
  const policies = ((settingsMap.get('policies')?.items as PolicyDocument[]) || []);
  const feeAuditLog = ((settingsMap.get('fee_audit_log')?.items as any[]) || []);
  const vendorAcceptances =
    ((settingsMap.get('vendor_acceptances')?.items as VendorAgreementAcceptance[]) || []);
  const evidenceBatches =
    ((settingsMap.get('evidence_batches')?.items as ForeignUseEvidenceBatch[]) || []);
  const pendingSellerState = settingsMap.get(
    'pending_seller_state'
  ) as unknown as SellerVerificationState;
  const notifications = ((settingsMap.get('notifications')?.items as AppNotification[]) || []);
  const reports = ((settingsMap.get('reports')?.items as UserReport[]) || []);
  const blocks = ((settingsMap.get('blocks')?.items as BlockRecord[]) || []);
  const recipientComplaints =
    ((settingsMap.get('recipient_complaints')?.items as RecipientComplaintRecord[]) || []);
  const followedVendorIds = ((settingsMap.get('followed_vendor_ids')?.items as string[]) || []);
  const restrictedMessagingUserIds =
    ((settingsMap.get('restricted_messaging_uids')?.items as string[]) || []);
  const nextVendorSeq = Number(settingsMap.get('next_vendor_seq')?.value ?? 1005);

  const legacyAuditLog: AuditLogEntry[] = auditRows.map((a) => ({
    id: `aud-pg-${a.id}`,
    timestamp: a.createdAt.toISOString(),
    actorRole: (a.actorRole as AuditLogEntry['actorRole']) || 'system',
    actorName: a.actorId,
    actionType: (a.action as AuditLogEntry['actionType']) || 'admin_config_changed',
    entityRef: a.targetId,
    details: a.reason,
  }));

  return {
    platformConfig,
    feeConfig,
    feeAuditLog,
    deliveryConfig,
    warrantyConfig,
    policies,
    vendorAcceptances,
    parentOrders: parentOrderRows.map((p) => p.payload as unknown as ParentOrderRecord),
    recipientComplaints,
    listings: hydratedListings,
    vendors: hydratedVendors,
    nextVendorSeq,
    orders: hydratedOrders,
    paymentHolds: holdRows.map((h) => h.payload as unknown as PaymentHold),
    conversations: hydratedConvs,
    disputes: disputeRows.map((d) => d.payload as unknown as DisputeRecord),
    warrantyClaims: claimRows.map((c) => c.payload as unknown as WarrantyClaim),
    moderationFlags: modRows.map((m) => m.payload as unknown as ModerationFlag),
    followedVendorIds,
    restrictedMessagingUserIds,
    evidenceBatches,
    pendingSellerState,
    notifications,
    reports,
    blocks,
    auditLog: legacyAuditLog,
  };
}

export function sanitizeOrderForViewer(
  order: Order,
  viewer?: { user: UserRecordDto; staffProfile: StaffProfileDto | null } | null
): Order {
  const uid = viewer?.user.uid;
  const staff = viewer?.staffProfile;
  const isStaffOps =
    hasStaffPermission(staff, 'orders_operations', 'view') ||
    hasStaffPermission(staff, 'support_disputes', 'view') ||
    isSuperAdminOrOwner(staff);
  const isDemoBuyer = Boolean(
    viewer?.user &&
      (viewer.user.isDemo || isDemoAccountEmail(viewer.user.email)) &&
      viewer.user.email === 'customer@usedright.demo' &&
      isDemoModeAllowed()
  );
  const ownerMatch =
    Boolean(uid) &&
    (order.buyerId === uid ||
      order.orderOwnerId === uid ||
      (isDemoBuyer && order.buyerId === 'buyer-user-1'));
  const canSeePin = ownerMatch && !order.isGift;
  return {
    ...order,
    deliveryVerificationCode: canSeePin ? order.deliveryVerificationCode : undefined,
    deliveryVerificationCodeHash: undefined,
    giftDetails: order.giftDetails
      ? {
          ...order.giftDetails,
          recipientAccessTokenHash: undefined,
          recipientPortalToken:
            ownerMatch || isStaffOps ? order.giftDetails.recipientPortalToken : undefined,
        }
      : undefined,
  };
}

export function resolveVendorOwnerUidFromState(
  vendorId: string | undefined,
  vendorsList?: Array<VendorStorefront & { ownerUid?: string }>
): string {
  if (!vendorId) return 'vendor-prime-uid';
  const matched = vendorsList?.find((v) => v.id === vendorId);
  if (matched?.ownerUid) return matched.ownerUid;
  if (vendorId === 'vendor-1') return 'vendor-prime-uid';
  if (vendorId === 'vendor-pending') return 'vendor-pending-uid';
  return vendorId;
}

export function resolveUserVendorScope(
  user?: UserRecordDto | null,
  state?: MarketplaceState
): string | null {
  if (!user) return null;
  const isAllowedDemo =
    isDemoModeAllowed() && (Boolean(user.isDemo) || isDemoAccountEmail(user.email));
  if (
    isAllowedDemo &&
    (user.uid === 'vendor-prime-uid' || user.email === 'vendor@usedright.demo')
  ) {
    return 'vendor-1';
  }
  if (
    isAllowedDemo &&
    (user.uid === 'vendor-pending-uid' || user.email === 'pending@usedright.demo')
  ) {
    return 'vendor-pending';
  }
  const matched = (state?.vendors as Array<VendorStorefront & { ownerUid?: string }> | undefined)?.find(
    (v) => v.id === user.uid || (Boolean(v.ownerUid) && v.ownerUid === user.uid)
  );
  return matched?.id || null;
}

export async function buildClientStateSnapshot(
  viewer: { user: UserRecordDto; staffProfile: StaffProfileDto | null } | null
): Promise<MarketplaceState> {
  const full = await loadFullMarketplaceState();
  const staff = viewer?.staffProfile || null;
  const isAdminOrStaff = Boolean(staff && staff.isActive);
  const userVendorId = resolveUserVendorScope(viewer?.user, full);

  // Vendors always have sensitive fields (socialLinks, raw bank, kycDocuments, internal ownerUid) masked in global snapshot
  const publicVendors = full.vendors.map((v) => {
    const masked = sanitizeVendorSensitiveFields(v, false);
    const {
      kycDocuments: _omitKyc,
      ownerUid: _omitOwnerUid,
      ...rest
    } = masked as VendorStorefront & {
      kycDocuments?: unknown;
      ownerUid?: unknown;
    };
    return rest;
  });

  // Public/customer listings mask full IMEI/serial and omit platform inspection claims
  const scopedListings = full.listings.map((l) => {
    const canSeeFullSerial = isAdminOrStaff || (Boolean(userVendorId) && l.sellerId === userVendorId);
    return sanitizeListingForPublic(l, canSeeFullSerial);
  });

  if (!viewer) {
    // Public unauthenticated visitor: Catalog, Vendors, Policies, Platform Config ONLY
    return {
      ...full,
      vendors: publicVendors,
      listings: scopedListings,
      followedVendorIds: [],
      parentOrders: [],
      orders: [],
      paymentHolds: [],
      conversations: [],
      disputes: [],
      warrantyClaims: [],
      moderationFlags: [],
      recipientComplaints: [],
      notifications: [],
      wishlistItems: [],
      listingWishlistCounts: {},
      reports: [],
      blocks: [],
      auditLog: [],
    };
  }

  const uid = viewer.user.uid;
  const isDemoBuyer = Boolean(
    (viewer.user.isDemo || isDemoAccountEmail(viewer.user.email)) &&
      viewer.user.email === 'customer@usedright.demo' &&
      isDemoModeAllowed()
  );
  const matchesBuyer = (buyerId?: string, ownerId?: string) =>
    buyerId === uid ||
    ownerId === uid ||
    (isDemoBuyer && (buyerId === 'buyer-user-1' || ownerId === 'buyer-user-1'));

  const canViewOrders =
    isSuperAdminOrOwner(staff) ||
    hasStaffPermission(staff, 'orders_operations', 'view') ||
    hasStaffPermission(staff, 'support_disputes', 'view') ||
    hasStaffPermission(staff, 'finance_payments', 'view');

  const visibleOrders = full.orders
    .filter((o) => {
      if (canViewOrders) return true;
      if (userVendorId && o.vendorId === userVendorId) return true;
      return matchesBuyer(o.buyerId, o.orderOwnerId);
    })
    .map((o) => sanitizeOrderForViewer(o, viewer));

  const visibleOrderIds = new Set(visibleOrders.map((o) => o.id));

  const visibleHolds = full.paymentHolds.filter((h) => {
    if (isSuperAdminOrOwner(staff) || hasStaffPermission(staff, 'finance_payments', 'view')) {
      return true;
    }
    if (userVendorId && h.vendorId === userVendorId) return true;
    return visibleOrderIds.has(h.orderId);
  });

  const visibleConvs = full.conversations.filter((c) => {
    if (isSuperAdminOrOwner(staff) || hasStaffPermission(staff, 'support_disputes', 'view')) {
      return true;
    }
    if (userVendorId && c.vendorId === userVendorId) return true;
    return matchesBuyer(c.buyerId);
  });

  const visibleDisputes = full.disputes.filter((d) => {
    if (
      isSuperAdminOrOwner(staff) ||
      hasStaffPermission(staff, 'support_disputes', 'view') ||
      hasStaffPermission(staff, 'finance_payments', 'view')
    ) {
      return true;
    }
    if (userVendorId && d.vendorId === userVendorId) return true;
    return matchesBuyer(d.buyerId);
  });

  const visibleClaims = (full.warrantyClaims || []).filter((wc) => {
    if (isSuperAdminOrOwner(staff) || hasStaffPermission(staff, 'support_disputes', 'view')) {
      return true;
    }
    if (userVendorId && wc.vendorId === userVendorId) return true;
    return matchesBuyer(wc.buyerId);
  });

  const visibleModFlags =
    isSuperAdminOrOwner(staff) ||
    hasStaffPermission(staff, 'support_disputes', 'view') ||
    hasStaffPermission(staff, 'vendor_marketplace', 'view')
      ? full.moderationFlags || []
      : [];

  const [wishlistItems, listingWishlistCounts, initialScopedNotifs, userFollowedRows] = await Promise.all([
    getUserWishlistItems(uid),
    getAnonymizedWishlistCounts(),
    listScopedNotificationsForViewer({
      uid,
      email: viewer.user.email,
      isAdminOrStaff,
      vendorId: userVendorId,
    }),
    db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, `followed_vendors:${uid}`))
      .limit(1),
  ]);

  const userFollowedVendorIds = userFollowedRows[0]?.value?.items
    ? ((userFollowedRows[0].value.items as string[]) || [])
    : isDemoBuyer
    ? full.followedVendorIds
    : [];

  let scopedNotifications = initialScopedNotifs;
  if (scopedNotifications.length === 0 && full.notifications.length > 0) {
    await syncAppNotificationsToPg(
      full.notifications.map((n) => ({
        ...n,
        recipientUid:
          n.recipientUid ||
          (n.recipientRole === 'vendor'
            ? resolveVendorOwnerUidFromState(n.vendorId, full.vendors as any)
            : n.recipientRole === 'admin'
            ? 'admin-broadcast'
            : 'buyer-user-1'),
      }))
    );
    scopedNotifications = await listScopedNotificationsForViewer({
      uid,
      email: viewer.user.email,
      isAdminOrStaff,
      vendorId: userVendorId,
    });
  }

  return {
    ...full,
    vendors: publicVendors,
    listings: scopedListings,
    followedVendorIds: userFollowedVendorIds,
    orders: visibleOrders,
    paymentHolds: visibleHolds,
    conversations: visibleConvs,
    disputes: visibleDisputes,
    warrantyClaims: visibleClaims,
    moderationFlags: visibleModFlags,
    notifications: scopedNotifications,
    wishlistItems,
    listingWishlistCounts,
    auditLog: isAdminOrStaff ? full.auditLog : [],
  };
}

export async function upsertVendorRecord(
  vendor: VendorStorefront & { ownerUid?: string },
  kycDocuments?: Record<string, unknown>
) {
  await db
    .insert(vendors)
    .values({
      id: vendor.id,
      vendorNumber: vendor.vendorNumber,
      ...(vendor.ownerUid ? { ownerUid: vendor.ownerUid } : {}),
      name: vendor.name,
      state: vendor.state || 'Lagos State',
      businessType: vendor.businessType || 'registered_business',
      cacNumber: vendor.cacNumber || '',
      cacStatus: vendor.cacStatus || (vendor.verificationStatus === 'Approved' ? 'approved' : 'under_review'),
      cacVerifiedAt: vendor.cacVerifiedAt ? new Date(vendor.cacVerifiedAt) : null,
      cacDocumentFileId: vendor.cacDocumentFileId ?? null,
      repNinStatus:
        vendor.repNinStatus && vendor.repNinStatus !== ('unverified' as any)
          ? vendor.repNinStatus
          : 'not_started',
      repLivenessStatus: vendor.repLivenessStatus || 'not_started',
      repFaceMatchStatus: vendor.repFaceMatchStatus || 'not_performed',
      bankVerificationStatus: vendor.bankVerificationStatus || (vendor.payoutBankAccount?.verified ? 'verified' : 'unverified'),
      resubmissionCount: vendor.resubmissionCount ?? 0,
      lastVerificationNotes: vendor.lastVerificationNotes ?? vendor.verificationReview?.notes ?? null,
      verificationStatus: vendor.verificationStatus,
      identityStatus: vendor.identityVerificationStatus || vendor.verificationStatus,
      socialVerificationStatus: vendor.socialVerificationStatus || 'Under Review',
      kycDocuments: kycDocuments || {},
      payoutBank: (vendor.payoutBankAccount || {}) as unknown as Record<string, unknown>,
      originVerified: vendor.verificationBadge,
      suspended: Boolean(vendor.isSuspended),
      returnPolicy30DayAccepted: Boolean(vendor.returnPolicy30DayAccepted ?? true),
      returnPolicyConfirmedAt: vendor.returnPolicyConfirmedAt
        ? new Date(vendor.returnPolicyConfirmedAt)
        : null,
      additionalWarrantyMonths:
        typeof vendor.additionalWarrantyMonths === 'number' ? vendor.additionalWarrantyMonths : 3,
      ...(vendor.warrantyCoverage !== undefined ? { warrantyCoverage: vendor.warrantyCoverage } : {}),
      ...(vendor.warrantyExclusions !== undefined ? { warrantyExclusions: vendor.warrantyExclusions } : {}),
      ...(vendor.warrantyClaimProcess !== undefined ? { warrantyClaimProcess: vendor.warrantyClaimProcess } : {}),
      payload: vendor as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: vendors.id,
      set: {
        name: vendor.name,
        ...(vendor.ownerUid ? { ownerUid: vendor.ownerUid } : {}),
        state: vendor.state || 'Lagos State',
        businessType: vendor.businessType || 'registered_business',
        ...(vendor.cacNumber !== undefined ? { cacNumber: vendor.cacNumber } : {}),
        ...(vendor.cacStatus !== undefined ? { cacStatus: vendor.cacStatus } : {}),
        ...(vendor.cacVerifiedAt !== undefined
          ? { cacVerifiedAt: vendor.cacVerifiedAt ? new Date(vendor.cacVerifiedAt) : null }
          : {}),
        ...(vendor.cacDocumentFileId !== undefined
          ? { cacDocumentFileId: vendor.cacDocumentFileId }
          : {}),
        ...(vendor.repNinStatus !== undefined ? { repNinStatus: vendor.repNinStatus } : {}),
        ...(vendor.repLivenessStatus !== undefined
          ? { repLivenessStatus: vendor.repLivenessStatus }
          : {}),
        ...(vendor.repFaceMatchStatus !== undefined
          ? { repFaceMatchStatus: vendor.repFaceMatchStatus }
          : {}),
        ...(vendor.bankVerificationStatus !== undefined
          ? { bankVerificationStatus: vendor.bankVerificationStatus }
          : {}),
        ...(vendor.resubmissionCount !== undefined
          ? { resubmissionCount: vendor.resubmissionCount }
          : {}),
        ...(vendor.lastVerificationNotes !== undefined
          ? { lastVerificationNotes: vendor.lastVerificationNotes }
          : {}),
        ...(vendor.returnPolicy30DayAccepted !== undefined
          ? { returnPolicy30DayAccepted: Boolean(vendor.returnPolicy30DayAccepted) }
          : {}),
        ...(vendor.returnPolicyConfirmedAt !== undefined
          ? {
              returnPolicyConfirmedAt: vendor.returnPolicyConfirmedAt
                ? new Date(vendor.returnPolicyConfirmedAt)
                : null,
            }
          : {}),
        ...(vendor.additionalWarrantyMonths !== undefined && vendor.additionalWarrantyMonths !== null
          ? { additionalWarrantyMonths: vendor.additionalWarrantyMonths }
          : {}),
        ...(vendor.warrantyCoverage !== undefined ? { warrantyCoverage: vendor.warrantyCoverage } : {}),
        ...(vendor.warrantyExclusions !== undefined ? { warrantyExclusions: vendor.warrantyExclusions } : {}),
        ...(vendor.warrantyClaimProcess !== undefined ? { warrantyClaimProcess: vendor.warrantyClaimProcess } : {}),
        verificationStatus: vendor.verificationStatus,
        identityStatus: vendor.identityVerificationStatus || vendor.verificationStatus,
        socialVerificationStatus: vendor.socialVerificationStatus || 'Under Review',
        ...(kycDocuments ? { kycDocuments } : {}),
        payoutBank: (vendor.payoutBankAccount || {}) as unknown as Record<string, unknown>,
        originVerified: vendor.verificationBadge,
        suspended: Boolean(vendor.isSuspended),
        payload: vendor as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export async function upsertListingRecord(listing: DeviceListing) {
  const stock = listing.stockQuantity ?? listing.totalStock ?? 1;
  await db
    .insert(listings)
    .values({
      id: listing.id,
      vendorId: listing.sellerId,
      title: listing.title,
      category: listing.category,
      subcategory: listing.subcategory ?? null,
      brand: listing.brand,
      priceNaira: Math.round(listing.price),
      stockQuantity: stock,
      isSingleUnit: stock <= 1,
      cosmeticGrade: listing.cosmeticGrade,
      verifiedVendor: Boolean(listing.sellerVerified),
      originVerified: Boolean(
        listing.originEvidenceReviewed || listing.foreignUsedStatus === 'Verified Foreign-Used'
      ),
      isCustomised: Boolean(listing.isCustomised),
      compatibilityProfile: (listing.compatibilityProfile || {}) as Record<string, unknown>,
      customisationSpec: (listing.customisationSpec || {}) as Record<string, unknown>,
      disclosedFaults: listing.disclosedFaults || [],
      conditionReport: (listing.conditionReport || {}) as unknown as Record<string, unknown>,
      payload: listing as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: listings.id,
      set: {
        title: listing.title,
        category: listing.category,
        subcategory: listing.subcategory ?? null,
        priceNaira: Math.round(listing.price),
        stockQuantity: stock,
        isSingleUnit: stock <= 1,
        cosmeticGrade: listing.cosmeticGrade,
        verifiedVendor: Boolean(listing.sellerVerified),
        originVerified: Boolean(
          listing.originEvidenceReviewed || listing.foreignUsedStatus === 'Verified Foreign-Used'
        ),
        isCustomised: Boolean(listing.isCustomised),
        compatibilityProfile: (listing.compatibilityProfile || {}) as Record<string, unknown>,
        customisationSpec: (listing.customisationSpec || {}) as Record<string, unknown>,
        disclosedFaults: listing.disclosedFaults || [],
        conditionReport: (listing.conditionReport || {}) as unknown as Record<string, unknown>,
        payload: listing as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export async function insertNewListingRecord(listing: DeviceListing): Promise<boolean> {
  const stock = listing.stockQuantity ?? listing.totalStock ?? 1;
  const inserted = await db
    .insert(listings)
    .values({
      id: listing.id,
      vendorId: listing.sellerId,
      title: listing.title,
      category: listing.category,
      subcategory: listing.subcategory ?? null,
      brand: listing.brand,
      priceNaira: Math.round(listing.price),
      stockQuantity: stock,
      isSingleUnit: stock <= 1,
      cosmeticGrade: listing.cosmeticGrade,
      verifiedVendor: Boolean(listing.sellerVerified),
      originVerified: Boolean(
        listing.originEvidenceReviewed || listing.foreignUsedStatus === 'Verified Foreign-Used'
      ),
      isCustomised: Boolean(listing.isCustomised),
      compatibilityProfile: (listing.compatibilityProfile || {}) as Record<string, unknown>,
      customisationSpec: (listing.customisationSpec || {}) as Record<string, unknown>,
      disclosedFaults: listing.disclosedFaults || [],
      conditionReport: (listing.conditionReport || {}) as unknown as Record<string, unknown>,
      payload: listing as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoNothing({ target: listings.id })
    .returning({ id: listings.id });

  return inserted.length > 0;
}

export async function upsertOrderRecord(order: Order) {
  await db
    .insert(orders)
    .values({
      id: order.id,
      orderNumber: order.orderNumber,
      parentOrderId: order.parentOrderId || null,
      vendorId: order.vendorId || order.listing.sellerId,
      buyerUid: order.buyerId,
      listingId: order.listing.id,
      fulfillmentStatus: order.fulfillmentStatus,
      paymentStatus: order.paymentStatus,
      totalAmount: Math.round(order.totalAmount),
      itemPrice: Math.round(order.itemPrice),
      customerFee: Math.round(order.customer_platform_service_fee ?? order.buyerServiceCharge ?? 0),
      vendorFee: Math.round(order.vendor_platform_service_fee ?? 0),
      deliveryFee: Math.round(order.deliveryFee ?? 0),
      actualDeliveryCost: Math.round(order.actualDeliveryCost ?? order.deliveryFee ?? 0),
      customerDeliveryCharge: Math.round(order.customerDeliveryCharge ?? order.deliveryFee ?? 0),
      deliverySubsidy: Math.round(order.deliverySubsidy ?? 0),
      subsidyPayer: order.subsidyPayer || ((order.deliverySubsidy ?? 0) > 0 ? 'platform' : 'none'),
      deliveryProvider: order.deliveryProvider || 'vendor_managed',
      deliveryQuote: Math.round(order.deliveryQuote ?? order.actualDeliveryCost ?? order.deliveryFee ?? 0),
      deliveryPaymentStatus: order.deliveryPaymentStatus || ((order.deliverySubsidy ?? 0) > 0 ? 'subsidized' : 'paid'),
      deliveryPinHash: order.deliveryVerificationCodeHash || null,
      deliveryCodeUsedAt: order.deliveryCodeUsedAt ? new Date(order.deliveryCodeUsedAt) : null,
      inspectionWindowHours: order.inspectionWindowHours ?? 24,
      inspectionStartedAt: order.deliveredAt ? new Date(order.deliveredAt) : null,
      inspectionExpiresAt: order.inspectionExpiresAt ? new Date(order.inspectionExpiresAt) : null,
      disputePaused: Boolean(order.disputePaused),
      payload: order as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: orders.id,
      set: {
        fulfillmentStatus: order.fulfillmentStatus,
        paymentStatus: order.paymentStatus,
        actualDeliveryCost: Math.round(order.actualDeliveryCost ?? order.deliveryFee ?? 0),
        customerDeliveryCharge: Math.round(order.customerDeliveryCharge ?? order.deliveryFee ?? 0),
        deliverySubsidy: Math.round(order.deliverySubsidy ?? 0),
        subsidyPayer: order.subsidyPayer || ((order.deliverySubsidy ?? 0) > 0 ? 'platform' : 'none'),
        deliveryProvider: order.deliveryProvider || 'vendor_managed',
        deliveryQuote: Math.round(order.deliveryQuote ?? order.actualDeliveryCost ?? order.deliveryFee ?? 0),
        deliveryPaymentStatus: order.deliveryPaymentStatus || ((order.deliverySubsidy ?? 0) > 0 ? 'subsidized' : 'paid'),
        deliveryPinHash: order.deliveryVerificationCodeHash || null,
        deliveryCodeUsedAt: order.deliveryCodeUsedAt ? new Date(order.deliveryCodeUsedAt) : null,
        inspectionStartedAt: order.deliveredAt ? new Date(order.deliveredAt) : null,
        inspectionExpiresAt: order.inspectionExpiresAt ? new Date(order.inspectionExpiresAt) : null,
        disputePaused: Boolean(order.disputePaused),
        payload: order as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export async function upsertPaymentHoldRecord(hold: PaymentHold) {
  await db
    .insert(paymentHolds)
    .values({
      id: hold.id,
      orderId: hold.orderId,
      orderNumber: hold.orderNumber,
      vendorId: hold.vendorId,
      grossAmount: Math.round(hold.grossAmount),
      netVendorPayout: Math.round(hold.netVendorPayout),
      vendorFee: Math.round(hold.platformFeeVendor ?? hold.vendor_platform_service_fee ?? 0),
      status: hold.status,
      disputePaused: Boolean(hold.isDisputed),
      inspectionExpiresAt: hold.inspectionExpiresAt ? new Date(hold.inspectionExpiresAt) : null,
      payload: hold as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: paymentHolds.id,
      set: {
        status: hold.status,
        disputePaused: Boolean(hold.isDisputed),
        netVendorPayout: Math.round(hold.netVendorPayout),
        inspectionExpiresAt: hold.inspectionExpiresAt ? new Date(hold.inspectionExpiresAt) : null,
        payload: hold as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export async function upsertDisputeRecord(dispute: DisputeRecord) {
  await db
    .insert(disputes)
    .values({
      id: dispute.id,
      disputeNumber: dispute.disputeNumber,
      orderId: dispute.orderId,
      conversationId: dispute.conversationId,
      buyerUid: dispute.buyerId,
      vendorId: dispute.vendorId,
      reason: dispute.reason,
      status: dispute.status,
      recommendedResolution: dispute.requestedResolution,
      payload: dispute as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: disputes.id,
      set: {
        status: dispute.status,
        recommendedResolution: dispute.requestedResolution,
        payload: dispute as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export async function upsertWarrantyClaimRecord(claim: WarrantyClaim) {
  await db
    .insert(warrantyClaims)
    .values({
      id: claim.id,
      claimNumber: claim.claimNumber,
      orderId: claim.orderId,
      buyerUid: claim.buyerId,
      vendorId: claim.vendorId,
      status: claim.status,
      payload: claim as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: warrantyClaims.id,
      set: {
        status: claim.status,
        payload: claim as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

export async function upsertConversationAndMessage(
  conv: MessageConversation,
  newMessage?: ChatMessage,
  senderUid?: string
) {
  await db
    .insert(conversations)
    .values({
      id: conv.id,
      vendorId: conv.vendorId,
      buyerUid: conv.buyerId,
      orderId: conv.orderId || null,
      orderNumber: conv.orderNumber || null,
      stage: conv.stage || 'pre_purchase',
      payload: { ...conv, messages: [] } as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: conversations.id,
      set: {
        stage: conv.stage || 'pre_purchase',
        orderId: conv.orderId || null,
        orderNumber: conv.orderNumber || null,
        payload: { ...conv, messages: [] } as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });

  if (newMessage) {
    await db
      .insert(messages)
      .values({
        id: newMessage.id,
        conversationId: conv.id,
        senderRole: newMessage.sender,
        senderUid: senderUid || newMessage.sender,
        text: newMessage.text,
        isSystemMilestone: Boolean(newMessage.isOfficialUpdate || newMessage.sender === 'system'),
        riskLevel: newMessage.moderationRisk || null,
        payload: newMessage as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
  }
}

export async function upsertModerationFlagRecord(flag: ModerationFlag) {
  await db
    .insert(moderationFlags)
    .values({
      id: flag.id,
      userUid: flag.userId,
      userRole: flag.userRole,
      riskLevel: flag.riskLevel,
      status: flag.status,
      payload: flag as unknown as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: moderationFlags.id,
      set: {
        status: flag.status,
        payload: flag as unknown as Record<string, unknown>,
      },
    });
}

/**
 * Atomic PostgreSQL Transaction for Checkout & Single-Unit Stock Locking.
 * Prevents concurrent race conditions when stock_quantity === 1.
 */
export async function executeAtomicCheckoutTx(params: {
  buyerId: string;
  orderOwnerId?: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  payerInfo?: PayerInfoRecord;
  thirdPartyPayer?: ThirdPartyPayerDeclaration;
  isGift?: boolean;
  giftDetails?: GiftOrderDetails;
  cartItems: CartItem[];
  deliveryMethod: DeliveryMethod;
  referralDiscount?: number;
  promoCode?: string | null;
  applyPromoCredits?: boolean;
  expectedPayableNaira?: number;
  idempotencyKey: string;
  paymentProviderRef: string;
  isDemoTransaction: boolean;
  deliveryAddress: {
    fullName: string;
    phone: string;
    street: string;
    city: string;
    state: string;
    landmark?: string;
  };
}): Promise<{
  parentOrder: ParentOrderRecord;
  childOrders: Order[];
  duplicateSkipped?: boolean;
  campaignEvaluation?: CampaignCheckoutEvaluation;
}> {
  const isolationCheck = isDemoIsolationViolation({
    isDemoRecord: params.isDemoTransaction,
  });
  if (!isolationCheck.valid) {
    throw new HttpDomainError(403, isolationCheck.reason || 'Demo checkout is blocked in production.');
  }

  const appEnv = resolveAppEnvironment();
  const currentState = await loadFullMarketplaceState();
  const ownerUid = params.orderOwnerId || params.buyerId;

  const txOut = await withDbTransaction(async (tx) => {
    // 1. Idempotency inside transaction
    const existingParent = await tx
      .select()
      .from(parentOrders)
      .where(eq(parentOrders.idempotencyKey, params.idempotencyKey))
      .limit(1);

    if (existingParent[0]) {
      const parentObj = existingParent[0].payload as unknown as ParentOrderRecord;
      const children = await tx
        .select()
        .from(orders)
        .where(eq(orders.parentOrderId, parentObj.id));
      return {
        parentOrder: parentObj,
        childOrders: children.map((c) => c.payload as unknown as Order),
        duplicateSkipped: true,
        allNotifications: currentState.notifications,
        newNotifications: [] as AppNotification[],
        campaignEvaluation: undefined as CampaignCheckoutEvaluation | undefined,
      };
    }

    // 2. Atomic conditional stock decrement per listing, variation, & Starter Pack components in PostgreSQL
    const starterPackIdsInCart = Array.from(
      new Set(params.cartItems.map((ci) => ci.starterPackId).filter((v): v is string => Boolean(v)))
    );
    const hydratedStarterPacks: StarterPackDto[] = [];
    const txListingsRows = await tx.select().from(listings);
    const txListingStockMap = new Map(txListingsRows.map((r) => [r.id, r]));

    if (starterPackIdsInCart.length > 0) {
      for (const packId of starterPackIdsInCart) {
        const packRows = await tx
          .select()
          .from(starterPacks)
          .where(eq(starterPacks.id, packId))
          .limit(1);
        const pack = packRows[0];
        if (!pack || pack.status !== 'active' || pack.flagReason) {
          throw new HttpDomainError(409, 'Selected Starter Pack is paused, flagged, or no longer available.');
        }
        const itemRows = await tx
          .select()
          .from(starterPackItems)
          .where(eq(starterPackItems.starterPackId, packId));
        if (itemRows.length === 0) {
          throw new HttpDomainError(409, `Starter Pack "${pack.title}" has no components configured.`);
        }
        for (const comp of itemRows) {
          const compListing = txListingStockMap.get(comp.listingId);
          if (!compListing || compListing.vendorId !== pack.vendorId) {
            throw new HttpDomainError(
              409,
              `Starter Pack "${pack.title}" has an invalid or cross-vendor component and cannot be purchased.`
            );
          }
        }
        const stockById: Record<string, number> = {};
        for (const r of txListingsRows) {
          stockById[r.id] = (r.payload as any)?.status === 'Active' ? Math.max(0, r.stockQuantity) : 0;
        }
        const availableStock = computeStarterPackAvailableStock(
          itemRows.map((i) => ({ listingId: i.listingId, quantity: i.quantity })),
          stockById,
          pack.stockQuantity
        );
        hydratedStarterPacks.push({
          id: pack.id,
          vendorId: pack.vendorId,
          slug: pack.slug,
          title: pack.title,
          description: pack.description || '',
          mainListingId: pack.mainListingId,
          packagePriceNaira: pack.packagePriceNaira,
          combinedIndividualPriceNaira: pack.combinedIndividualPriceNaira,
          stockQuantity: pack.stockQuantity,
          availableStock,
          promoLabel: pack.promoLabel || 'STARTER PACK',
          campaignId: pack.campaignId,
          status: pack.status as StarterPackDto['status'],
          flagReason: pack.flagReason,
          startsAt: pack.startsAt ? pack.startsAt.toISOString() : null,
          endsAt: pack.endsAt ? pack.endsAt.toISOString() : null,
          items: itemRows.map((i) => ({
            id: i.id,
            starterPackId: i.starterPackId,
            listingId: i.listingId,
            componentRole: i.componentRole as StarterPackItemDto['componentRole'],
            quantity: i.quantity,
            quantityRequired: i.quantity,
            unitPriceSnapshot: i.unitPriceSnapshot,
            unitPrice: i.unitPriceSnapshot,
            titleSnapshot: i.titleSnapshot,
            title: i.titleSnapshot,
          })),
        });
      }
    }

    const listingIdsInCart = new Set(params.cartItems.map((ci) => ci.listing.id));
    for (const item of params.cartItems) {
      const qty = Math.max(1, Number(item.quantity || 1));

      if (item.starterPackId) {
        const pack = hydratedStarterPacks.find((p) => p.id === item.starterPackId);
        if (!pack || (pack.availableStock ?? 0) < qty) {
          throw new HttpDomainError(
            409,
            `Starter Pack "${item.starterPackTitle || item.starterPackId}" does not have sufficient stock across all components.`
          );
        }
        for (const comp of pack.items) {
          const compDeduct = qty * Math.max(1, comp.quantity ?? comp.quantityRequired ?? 1);
          const updatedCompRows = await tx
            .update(listings)
            .set({
              stockQuantity: sql`${listings.stockQuantity} - ${compDeduct}`,
              updatedAt: new Date(),
            })
            .where(and(eq(listings.id, comp.listingId), gte(listings.stockQuantity, compDeduct)))
            .returning();

          if (updatedCompRows.length === 0) {
            throw new HttpDomainError(
              409,
              `Starter Pack component "${comp.titleSnapshot || comp.title || comp.listingId}" is out of stock. No silent substitution allowed.`
            );
          }
          const compRow = updatedCompRows[0];
          const compPayload = compRow.payload as unknown as DeviceListing;
          const nextCompPayload: DeviceListing = {
            ...compPayload,
            stockQuantity: compRow.stockQuantity,
            totalStock: compRow.stockQuantity,
            status: compRow.stockQuantity <= 0 ? 'Sold' : ((compRow.payload as any).status || 'Active'),
            isSold: compRow.stockQuantity <= 0,
          };
          await tx
            .update(listings)
            .set({ payload: nextCompPayload as unknown as Record<string, unknown> })
            .where(eq(listings.id, comp.listingId));
        }

        await tx
          .update(starterPacks)
          .set({
            stockQuantity: Math.max(0, (pack.stockQuantity ?? pack.availableStock ?? 1) - qty),
            updatedAt: new Date(),
          })
          .where(eq(starterPacks.id, pack.id));
        continue;
      }

      const listingId = item.listing.id;
      const nowTx = new Date();

      // Acquire row-level FOR UPDATE lock inside the transaction before validating variation & reservation inventory
      const lockedResult = await tx.execute(
        sql`SELECT id, price_naira, stock_quantity, payload FROM listings WHERE id = ${listingId} FOR UPDATE`
      );
      const lockedRow = (lockedResult.rows || [])[0] as
        | { id: string; price_naira: number; stock_quantity: number; payload: DeviceListing }
        | undefined;

      if (!lockedRow) {
        throw new HttpDomainError(
          404,
          `Listing "${item.listing.title}" no longer exists in the catalogue.`
        );
      }

      const existingPayload = lockedRow.payload as unknown as DeviceListing;
      const otherActiveResRows = await tx
        .select()
        .from(inventoryReservations)
        .where(
          and(
            eq(inventoryReservations.listingId, listingId),
            eq(inventoryReservations.status, 'active'),
            gt(inventoryReservations.expiresAt, nowTx),
            ne(inventoryReservations.sessionReference, params.paymentProviderRef)
          )
        );
      const totalOtherReserved = otherActiveResRows.reduce(
        (sum, r) => sum + Math.max(0, Number(r.quantity || 0)),
        0
      );

      let nextVariations = existingPayload.variations;
      let nextPriceNaira = Number(lockedRow.price_naira ?? existingPayload.price ?? 0);
      let nextStockQuantity = Math.max(0, Number(lockedRow.stock_quantity ?? 0) - qty);
      let soldVarAudit:
        | {
            variationId: string;
            beforeStock: number;
            afterStock: number;
            beforeSold: number;
            afterSold: number;
            beforeListingPrice: number;
            afterListingPrice: number;
          }
        | undefined;

      if (item.selectedVariation) {
        const hasVariationsArray =
          Array.isArray(existingPayload.variations) && existingPayload.variations.length > 0;
        const varIdx = hasVariationsArray
          ? existingPayload.variations!.findIndex((v) => v.id === item.selectedVariation?.id)
          : -1;

        if (hasVariationsArray && varIdx < 0 && !item.selectedVariation.id.startsWith('cfg-')) {
          throw new HttpDomainError(
            400,
            `Configuration "${item.selectedVariation.id}" no longer exists for "${item.listing.title}". No silent substitution allowed.`
          );
        }

        if (varIdx >= 0 && existingPayload.variations) {
          const targetVar = existingPayload.variations[varIdx];
          const otherVarReserved = otherActiveResRows
            .filter((r) => r.variationId === targetVar.id)
            .reduce((sum, r) => sum + Math.max(0, Number(r.quantity || 0)), 0);
          const varAvailable = Math.max(0, Number(targetVar.stockQuantity || 0) - otherVarReserved);

          if (targetVar.disabled || targetVar.isAvailable === false || varAvailable < qty) {
            throw new HttpDomainError(
              409,
              `Inventory lock failed: configuration "${targetVar.color}${targetVar.storage ? ` · ${targetVar.storage}` : ''} · ${targetVar.grade}" is out of stock or disabled.`
            );
          }

          if (Math.round(Number(item.selectedVariation.price)) !== Math.round(targetVar.price)) {
            throw new HttpDomainError(
              409,
              `Configuration pricing for "${existingPayload.title}" updated before confirmation. Review updated checkout summary.`
            );
          }

          const beforeStock = Number(targetVar.stockQuantity || 0);
          const nextVarStock = Math.max(0, beforeStock - qty);
          const beforeSold = Number(targetVar.soldQuantity || 0);
          const afterSold = beforeSold + qty;

          nextVariations = existingPayload.variations.map((v, i) =>
            i === varIdx
              ? {
                  ...v,
                  stockQuantity: nextVarStock,
                  soldQuantity: afterSold,
                  isAvailable: !v.disabled && nextVarStock > 0,
                  updatedAt: nowTx.toISOString(),
                }
              : v
          );

          const enabledVarStockSum = nextVariations.reduce(
            (sum, v) => sum + (v.disabled ? 0 : Math.max(0, Number(v.stockQuantity || 0))),
            0
          );
          if (enabledVarStockSum >= 0 && Math.max(0, Number(lockedRow.stock_quantity || 0) - qty) >= 0) {
            nextStockQuantity = enabledVarStockSum;
          }

          const enabledInStockPrices = nextVariations
            .filter((v) => !v.disabled && v.isAvailable !== false && v.stockQuantity > 0 && v.price > 0)
            .map((v) => Math.round(v.price));
          if (enabledInStockPrices.length > 0) {
            nextPriceNaira = Math.min(...enabledInStockPrices);
          }

          soldVarAudit = {
            variationId: targetVar.id,
            beforeStock,
            afterStock: nextVarStock,
            beforeSold,
            afterSold,
            beforeListingPrice: Number(lockedRow.price_naira ?? existingPayload.price ?? 0),
            afterListingPrice: nextPriceNaira,
          };
        }
      }

      const listingAvailableBefore = Math.max(
        0,
        Number(lockedRow.stock_quantity ?? 0) - totalOtherReserved
      );
      if (listingAvailableBefore < qty && !soldVarAudit) {
        throw new HttpDomainError(
          409,
          `Inventory lock failed: "${item.listing.title}" is temporarily reserved or does not have enough stock.`
        );
      }

      const nextPayload: DeviceListing = {
        ...existingPayload,
        ...(nextVariations ? { variations: nextVariations } : {}),
        price: nextPriceNaira,
        stockQuantity: nextStockQuantity,
        totalStock: nextStockQuantity,
        status: nextStockQuantity <= 0 ? 'Sold' : ((existingPayload as any).status || 'Active'),
        isSold: nextStockQuantity <= 0,
      };

      const updatedRows = await tx
        .update(listings)
        .set({
          priceNaira: nextPriceNaira,
          stockQuantity: nextStockQuantity,
          isSingleUnit: nextStockQuantity <= 1,
          payload: nextPayload as unknown as Record<string, unknown>,
          updatedAt: nowTx,
        })
        .where(and(eq(listings.id, listingId), gte(listings.stockQuantity, qty)))
        .returning();

      if (updatedRows.length === 0) {
        throw new HttpDomainError(
          409,
          `Inventory lock failed: "${item.listing.title}" is no longer available in the requested quantity.`
        );
      }

      if (soldVarAudit) {
        await tx.insert(immutableAuditLogs).values({
          actorId: params.buyerId,
          actorRole: 'buyer',
          department: 'orders_operations',
          action: 'inventory_variation_sold',
          targetType: 'listing',
          targetId: listingId,
          beforeState: {
            variationId: soldVarAudit.variationId,
            stockQuantity: soldVarAudit.beforeStock,
            soldQuantity: soldVarAudit.beforeSold,
            startingPrice: soldVarAudit.beforeListingPrice,
          },
          afterState: {
            variationId: soldVarAudit.variationId,
            stockQuantity: soldVarAudit.afterStock,
            soldQuantity: soldVarAudit.afterSold,
            startingPrice: soldVarAudit.afterListingPrice,
            parentStockQuantity: nextStockQuantity,
          },
          reason: `Atomic checkout decremented configuration ${soldVarAudit.variationId} by ${qty} unit(s).`,
          executionStatus: 'executed',
          actorType: 'buyer',
          outcome: 'success',
          environment: appEnv,
        });
      }

      // Lock inventory for any catalog-backed accessories attached to this line item
      for (const acc of item.selectedAccessories || []) {
        if (!acc?.id || !acc.vendorId || listingIdsInCart.has(acc.id)) continue;
        const updatedAcc = await tx
          .update(listings)
          .set({
            stockQuantity: sql`${listings.stockQuantity} - ${qty}`,
            updatedAt: new Date(),
          })
          .where(and(eq(listings.id, acc.id), gte(listings.stockQuantity, qty)))
          .returning();
        if (updatedAcc.length === 0) {
          throw new HttpDomainError(
            409,
            `Accessory inventory lock failed: "${acc.name || acc.id}" does not have sufficient stock.`
          );
        }
        const accRow = updatedAcc[0];
        const nextAccPayload: DeviceListing = {
          ...(accRow.payload as unknown as DeviceListing),
          stockQuantity: accRow.stockQuantity,
          totalStock: accRow.stockQuantity,
          status: accRow.stockQuantity <= 0 ? 'Sold' : ((accRow.payload as any).status || 'Active'),
          isSold: accRow.stockQuantity <= 0,
        };
        await tx
          .update(listings)
          .set({ payload: nextAccPayload as unknown as Record<string, unknown> })
          .where(eq(listings.id, acc.id));
      }
    }

    // 3. Build multi-vendor order records using pure domain transactionEngine
    const cfgExtrasByListing = new Map<string, typeof params.cartItems[number]['selectedVariation'] extends infer V ? NonNullable<V>[] : never>();
    for (const ci of params.cartItems) {
      if (ci.selectedVariation?.id?.startsWith('cfg-')) {
        const list = cfgExtrasByListing.get(ci.listing.id) || [];
        list.push(ci.selectedVariation);
        cfgExtrasByListing.set(ci.listing.id, list);
      }
    }
    const effectiveState =
      cfgExtrasByListing.size === 0
        ? currentState
        : {
            ...currentState,
            listings: currentState.listings.map((l) => {
              const extras = cfgExtrasByListing.get(l.id);
              if (!extras) return l;
              const existingIds = new Set((l.variations || []).map((v) => v.id));
              const additions = extras.filter((e) => !existingIds.has(e.id));
              return additions.length === 0
                ? l
                : { ...l, variations: [...(l.variations || []), ...additions] };
            }),
          };
    const result = createMultiVendorOrdersFromCheckout(effectiveState, {
      ...params,
      starterPacks: hydratedStarterPacks,
    });

    // 3b. Evaluate active promotional campaigns & non-withdrawable credits inside transaction
    const [activeCampaignRows, buyerRedemptions, buyerCreditRows, birthdayRewards] = await Promise.all([
      tx.select().from(promotionsCampaigns).where(eq(promotionsCampaigns.status, 'active')),
      tx
        .select({
          campaignId: campaignRedemptions.campaignId,
          total: sql<number>`count(*)::int`,
        })
        .from(campaignRedemptions)
        .where(and(eq(campaignRedemptions.buyerUid, ownerUid), eq(campaignRedemptions.status, 'applied')))
        .groupBy(campaignRedemptions.campaignId),
      tx
        .select()
        .from(promotionalCredits)
        .where(
          and(
            eq(promotionalCredits.userUid, ownerUid),
            eq(promotionalCredits.status, 'active'),
            gte(promotionalCredits.remainingNaira, 1)
          )
        ),
      tx.select().from(birthdayRewardCampaigns),
    ]);

    const minOrderByRewardCampId = new Map<string, number>(
      birthdayRewards.map((b) => [b.id, Number(b.minOrderNaira || 0)])
    );

    const buyerRedemptionCountsByCampaign: Record<string, number> = {};
    for (const r of buyerRedemptions) {
      buyerRedemptionCountsByCampaign[r.campaignId] = Number(r.total || 0);
    }

    const baseQuoteForCampaigns = calculateMultiVendorCheckoutQuote({
      cartItems: params.cartItems,
      deliveryMethod: params.deliveryMethod,
      listings: effectiveState.listings,
      vendors: effectiveState.vendors,
      starterPacks: hydratedStarterPacks,
      feeConfig: effectiveState.feeConfig,
      deliveryConfig: effectiveState.deliveryConfig,
      referralDiscount: 0,
    });

    const campaignEval = evaluateCampaignsPure({
      baseQuote: baseQuoteForCampaigns,
      cartItems: params.cartItems,
      listings: effectiveState.listings,
      campaigns: activeCampaignRows.map((r) => mapCampaignRowToDto(r)),
      buyerRedemptionCountsByCampaign,
      availableCredits: buyerCreditRows.map((c) => ({
        id: c.id,
        remainingNaira: c.remainingNaira,
        expiresAt: c.expiresAt,
        minOrderNaira: c.campaignId ? minOrderByRewardCampId.get(c.campaignId) ?? 0 : 0,
      })),
      promoCode: params.promoCode,
      applyPromoCredits: params.applyPromoCredits,
    });

    if (
      params.expectedPayableNaira !== undefined &&
      campaignEval.finalPayableNaira > params.expectedPayableNaira
    ) {
      throw new HttpDomainError(
        409,
        'Active campaign or promotional credit changed before payment confirmation; paid amount does not cover checkout total.'
      );
    }

    // 3c. Atomically lock combo component / free gift inventory items not already in cartItems
    for (const compReq of campaignEval.comboInventoryRequirements) {
      const compQty = Math.max(1, Number(compReq.quantity || 1));
      const updatedComp = await tx
        .update(listings)
        .set({
          stockQuantity: sql`${listings.stockQuantity} - ${compQty}`,
          updatedAt: new Date(),
        })
        .where(and(eq(listings.id, compReq.listingId), gte(listings.stockQuantity, compQty)))
        .returning();

      if (updatedComp.length === 0) {
        throw new HttpDomainError(
          409,
          `Bundle/Gift inventory lock failed: "${compReq.title || compReq.listingId}" no longer has sufficient stock.`
        );
      }

      const row = updatedComp[0];
      const nextPayload: DeviceListing = {
        ...(row.payload as unknown as DeviceListing),
        stockQuantity: row.stockQuantity,
        totalStock: row.stockQuantity,
        status: row.stockQuantity <= 0 ? 'Sold' : ((row.payload as any).status || 'Active'),
        isSold: row.stockQuantity <= 0,
      };
      await tx
        .update(listings)
        .set({ payload: nextPayload as unknown as Record<string, unknown> })
        .where(eq(listings.id, compReq.listingId));
    }

    // 3d. Apply campaign totals to ParentOrder & vendor-funded-only deductions to ChildOrder/PaymentHold
    result.parentOrder = {
      ...result.parentOrder,
      totalPaid: campaignEval.finalPayableNaira,
      ...(campaignEval.campaignDiscountTotal > 0 ? { campaignDiscountTotal: campaignEval.campaignDiscountTotal } : {}),
      ...(campaignEval.freeDeliverySavingsTotal > 0 ? { freeDeliverySavingsTotal: campaignEval.freeDeliverySavingsTotal } : {}),
      ...(campaignEval.promoCreditsAppliedNaira > 0 ? { promoCreditsAppliedNaira: campaignEval.promoCreditsAppliedNaira } : {}),
      ...(campaignEval.projectedCashbackNaira > 0 ? { projectedCashbackNaira: campaignEval.projectedCashbackNaira } : {}),
    } as ParentOrderRecord;

    for (const child of result.childOrders) {
      const vendorLines = campaignEval.appliedCampaigns.filter((a) => a.vendorId === child.vendorId);
      let vendorFundedReduction = 0;
      for (const line of vendorLines) {
        const vendorShareFactor = Math.max(0, Math.min(100, line.fundingShares?.vendorPct ?? 0)) / 100;
        vendorFundedReduction += Math.round(
          (line.discountAppliedNaira + line.freeDeliveryCoveredNaira) * vendorShareFactor
        );
      }
      if (vendorFundedReduction > 0) {
        const hold = result.state.paymentHolds.find((h) => h.orderId === child.id);
        if (hold) {
          hold.netVendorPayout = Math.max(0, hold.netVendorPayout - vendorFundedReduction);
          (hold as any).vendorCampaignDiscountNaira = vendorFundedReduction;
        }
      }
    }

    // Ensure platform ledger accounts exist for tracked ledger entries
    await tx
      .insert(ledgerAccounts)
      .values([
        {
          id: 'platform-fee-acct',
          accountCode: 'UR-PLATFORM-FEE-NGN',
          accountType: 'platform_service_fee',
          ownerType: 'platform',
          ownerId: 'usedright',
          currency: 'NGN',
        },
        {
          id: 'platform-delivery-subsidy-acct',
          accountCode: 'UR-PLATFORM-DELIVERY-SUBSIDY-NGN',
          accountType: 'platform_delivery_subsidy',
          ownerType: 'platform',
          ownerId: 'usedright',
          currency: 'NGN',
        },
      ])
      .onConflictDoNothing();

    // 4. Insert ParentOrder
    await tx.insert(parentOrders).values({
      id: result.parentOrder.id,
      parentOrderNumber: result.parentOrder.parentOrderNumber,
      buyerUid: params.orderOwnerId || params.buyerId,
      idempotencyKey: params.idempotencyKey,
      subtotalAmount: Math.round(result.parentOrder.subtotalAmount),
      customerFeeRate: String(result.parentOrder.customerFeeRate ?? 0.005),
      customerServiceFee: Math.round(result.parentOrder.customer_platform_service_fee ?? 0),
      actualDeliveryCost: Math.round(
        result.parentOrder.actualDeliveryCostTotal ?? result.parentOrder.deliveryFeeTotal ?? 0
      ),
      customerDeliveryCharge: Math.round(result.parentOrder.deliveryFeeTotal ?? 0),
      deliverySubsidy: Math.round(result.parentOrder.deliverySubsidyTotal ?? 0),
      subsidyPayer:
        result.parentOrder.subsidyPayer ||
        ((result.parentOrder.deliverySubsidyTotal ?? 0) > 0 ? 'platform' : 'none'),
      deliveryProvider: result.parentOrder.deliveryProvider || 'vendor_managed',
      deliveryQuote: Math.round(
        result.parentOrder.actualDeliveryCostTotal ?? result.parentOrder.deliveryFeeTotal ?? 0
      ),
      deliveryPaymentStatus:
        (result.parentOrder.deliverySubsidyTotal ?? 0) > 0 ? 'subsidized' : 'paid',
      totalAmount: Math.round(result.parentOrder.totalPaid),
      deliveryMethod: params.deliveryMethod,
      isGift: Boolean(params.isGift),
      isDemo: params.isDemoTransaction,
      environment: appEnv,
      payload: result.parentOrder as unknown as Record<string, unknown>,
    });

    if ((result.parentOrder.deliverySubsidyTotal ?? 0) > 0) {
      await tx.insert(deliverySubsidies).values({
        id: `dsub-${result.parentOrder.id}`,
        parentOrderId: result.parentOrder.id,
        orderId: result.childOrders.length === 1 ? result.childOrders[0].id : null,
        vendorCount: result.childOrders.length,
        actualDeliveryCost: Math.round(result.parentOrder.actualDeliveryCostTotal ?? 0),
        customerDeliveryCharge: Math.round(result.parentOrder.deliveryFeeTotal ?? 0),
        deliverySubsidy: Math.round(result.parentOrder.deliverySubsidyTotal ?? 0),
        subsidyPayer: result.parentOrder.subsidyPayer || 'platform',
        deliveryProvider: result.parentOrder.deliveryProvider || 'vendor_managed',
        deliveryQuote: Math.round(result.parentOrder.actualDeliveryCostTotal ?? 0),
        deliveryPaymentStatus: 'subsidy_recorded',
        environment: appEnv,
        isDemo: params.isDemoTransaction,
      });

      await tx.insert(ledgerEntries).values({
        id: `le-dsub-${result.parentOrder.id}`,
        transactionRef: params.paymentProviderRef,
        accountId: 'platform-delivery-subsidy-acct',
        parentOrderId: result.parentOrder.id,
        entryType: 'debit',
        category: 'delivery_subsidy',
        amountNaira: Math.round(result.parentOrder.deliverySubsidyTotal ?? 0),
        currency: 'NGN',
        description: `Platform delivery subsidy covering cap excess over ₦5,000 for ${result.parentOrder.parentOrderNumber}`,
        metadata: {
          actualDeliveryCostTotal: result.parentOrder.actualDeliveryCostTotal,
          customerDeliveryCharge: result.parentOrder.deliveryFeeTotal,
        },
        environment: appEnv,
        isDemo: params.isDemoTransaction,
      });
    }

    if ((result.parentOrder.customer_platform_service_fee ?? 0) > 0) {
      await tx.insert(ledgerEntries).values({
        id: `le-cfee-${result.parentOrder.id}`,
        transactionRef: params.paymentProviderRef,
        accountId: 'platform-fee-acct',
        parentOrderId: result.parentOrder.id,
        entryType: 'credit',
        category: 'customer_service_fee',
        amountNaira: Math.round(result.parentOrder.customer_platform_service_fee ?? 0),
        currency: 'NGN',
        description: `Service fee (max 0.5%) collected on ${result.parentOrder.parentOrderNumber}`,
        metadata: {
          customerFeeRate: result.parentOrder.customerFeeRate,
        },
        environment: appEnv,
        isDemo: params.isDemoTransaction,
      });
    }

    // 5. Insert Child Orders (with HMAC Delivery PIN), Payment Holds, Ledger Entries, and Order Conversations
    for (const child of result.childOrders) {
      const pinHash = child.deliveryVerificationCode
        ? hashDeliveryPinHmac(child.id, child.deliveryVerificationCode)
        : null;
      const securedOrder: Order = {
        ...child,
        deliveryVerificationCodeHash: pinHash || undefined,
      };
      const vendorId = securedOrder.vendorId || securedOrder.listing.sellerId;

      await tx.insert(orders).values({
        id: securedOrder.id,
        orderNumber: securedOrder.orderNumber,
        parentOrderId: securedOrder.parentOrderId || result.parentOrder.id,
        vendorId,
        buyerUid: securedOrder.buyerId,
        listingId: securedOrder.listing.id,
        fulfillmentStatus: securedOrder.fulfillmentStatus,
        paymentStatus: securedOrder.paymentStatus,
        totalAmount: Math.round(securedOrder.totalAmount),
        itemPrice: Math.round(securedOrder.itemPrice),
        customerFee: Math.round(
          securedOrder.customer_platform_service_fee ?? securedOrder.buyerServiceCharge ?? 0
        ),
        vendorFee: Math.round(securedOrder.vendor_platform_service_fee ?? 0),
        deliveryFee: Math.round(securedOrder.deliveryFee ?? 0),
        actualDeliveryCost: Math.round(securedOrder.actualDeliveryCost ?? securedOrder.deliveryFee ?? 0),
        customerDeliveryCharge: Math.round(
          securedOrder.customerDeliveryCharge ?? securedOrder.deliveryFee ?? 0
        ),
        deliverySubsidy: Math.round(securedOrder.deliverySubsidy ?? 0),
        subsidyPayer: securedOrder.subsidyPayer || ((securedOrder.deliverySubsidy ?? 0) > 0 ? 'platform' : 'none'),
        deliveryProvider: securedOrder.deliveryProvider || 'vendor_managed',
        deliveryQuote: Math.round(
          securedOrder.deliveryQuote ?? securedOrder.actualDeliveryCost ?? securedOrder.deliveryFee ?? 0
        ),
        deliveryPaymentStatus:
          securedOrder.deliveryPaymentStatus || ((securedOrder.deliverySubsidy ?? 0) > 0 ? 'subsidized' : 'paid'),
        deliveryPinHash: pinHash,
        inspectionWindowHours: securedOrder.inspectionWindowHours ?? 24,
        disputePaused: false,
        isDemo: params.isDemoTransaction,
        environment: appEnv,
        payload: securedOrder as unknown as Record<string, unknown>,
      });

      const vendorAcctId = `vendor-clearing-${vendorId}`;
      await tx
        .insert(ledgerAccounts)
        .values({
          id: vendorAcctId,
          accountCode: `UR-VND-${vendorId.toUpperCase()}`,
          accountType: 'vendor_clearing',
          ownerType: 'vendor',
          ownerId: vendorId,
          currency: 'NGN',
        })
        .onConflictDoNothing();

      await tx.insert(ledgerEntries).values({
        id: `le-ord-${securedOrder.id}`,
        transactionRef: params.paymentProviderRef,
        accountId: vendorAcctId,
        orderId: securedOrder.id,
        parentOrderId: result.parentOrder.id,
        entryType: 'credit',
        category: 'order_capture',
        amountNaira: Math.round(securedOrder.totalAmount),
        currency: 'NGN',
        description: `Order payment captured for ${securedOrder.orderNumber}`,
        metadata: {
          vendorId,
          customerFee: securedOrder.customer_platform_service_fee ?? 0,
          vendorFee: securedOrder.vendor_platform_service_fee ?? 0,
        },
        environment: appEnv,
        isDemo: params.isDemoTransaction,
      });

      if ((securedOrder.vendor_platform_service_fee ?? 0) > 0) {
        await tx.insert(ledgerEntries).values({
          id: `le-vfee-${securedOrder.id}`,
          transactionRef: params.paymentProviderRef,
          accountId: 'platform-fee-acct',
          orderId: securedOrder.id,
          parentOrderId: result.parentOrder.id,
          entryType: 'credit',
          category: 'vendor_platform_fee',
          amountNaira: Math.round(securedOrder.vendor_platform_service_fee ?? 0),
          currency: 'NGN',
          description: `Vendor platform fee (max 1.0%) accrued for ${securedOrder.orderNumber}`,
          metadata: { vendorId, vendorFeeRate: securedOrder.vendorFeeRate },
          environment: appEnv,
          isDemo: params.isDemoTransaction,
        });
      }

      const hold = result.state.paymentHolds.find((h) => h.orderId === securedOrder.id);
      if (hold) {
        await tx.insert(paymentHolds).values({
          id: hold.id,
          orderId: hold.orderId,
          orderNumber: hold.orderNumber,
          vendorId: hold.vendorId,
          grossAmount: Math.round(hold.grossAmount),
          netVendorPayout: Math.round(hold.netVendorPayout),
          vendorFee: Math.round(hold.platformFeeVendor ?? hold.vendor_platform_service_fee ?? 0),
          status: hold.status,
          disputePaused: false,
          isDemo: params.isDemoTransaction,
          environment: appEnv,
          payload: hold as unknown as Record<string, unknown>,
        });
      }

      const conv = result.state.conversations.find((c) => c.orderId === securedOrder.id);
      if (conv) {
        await tx
          .insert(conversations)
          .values({
            id: conv.id,
            vendorId: conv.vendorId,
            buyerUid: conv.buyerId,
            orderId: conv.orderId || securedOrder.id,
            orderNumber: conv.orderNumber || securedOrder.orderNumber,
            stage: 'post_purchase',
            payload: { ...conv, messages: [] } as unknown as Record<string, unknown>,
          })
          .onConflictDoUpdate({
            target: conversations.id,
            set: {
              stage: 'post_purchase',
              orderId: conv.orderId || securedOrder.id,
              orderNumber: conv.orderNumber || securedOrder.orderNumber,
              updatedAt: new Date(),
            },
          });

        for (const msg of conv.messages.slice(-4)) {
          await tx
            .insert(messages)
            .values({
              id: msg.id,
              conversationId: conv.id,
              senderRole: msg.sender,
              senderUid: 'system',
              text: msg.text,
              isSystemMilestone: Boolean(msg.isOfficialUpdate || msg.sender === 'system'),
              payload: msg as unknown as Record<string, unknown>,
            })
            .onConflictDoNothing();
        }
      }
    }

    // 6. Convert active reservations if any
    await tx
      .update(inventoryReservations)
      .set({ status: 'converted' })
      .where(
        and(
          eq(inventoryReservations.sessionReference, params.paymentProviderRef),
          eq(inventoryReservations.status, 'active')
        )
      );

    // 6b. Persist Campaign Budget/Use Updates, Redemptions, Snapshots, Credits & Referral Qualification
    for (const line of campaignEval.appliedCampaigns) {
      const costNaira = Math.round(
        line.discountAppliedNaira + line.freeDeliveryCoveredNaira + line.cashbackAwardedNaira
      );
      const updatedCamp = await tx
        .update(promotionsCampaigns)
        .set({
          usesCount: sql`${promotionsCampaigns.usesCount} + 1`,
          spentNaira: sql`${promotionsCampaigns.spentNaira} + ${costNaira}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(promotionsCampaigns.id, line.campaignId),
            eq(promotionsCampaigns.status, 'active'),
            sql`(${promotionsCampaigns.maxUses} = 0 OR ${promotionsCampaigns.usesCount} < ${promotionsCampaigns.maxUses})`,
            sql`(${promotionsCampaigns.budgetNaira} = 0 OR ${promotionsCampaigns.spentNaira} + ${costNaira} <= ${promotionsCampaigns.budgetNaira})`
          )
        )
        .returning();

      if (updatedCamp.length === 0) {
        throw new HttpDomainError(
          409,
          `Campaign "${line.campaignTitle}" budget or redemption cap was reached. Refresh checkout to continue.`
        );
      }

      const targetOrder =
        (line.vendorId
          ? result.childOrders.find((c) => c.vendorId === line.vendorId)
          : undefined) || result.childOrders[0];

      if (targetOrder) {
        await tx.insert(campaignRedemptions).values({
          id: `credmp-${result.parentOrder.id}-${line.campaignId}-${crypto.randomUUID().slice(0, 6)}`,
          campaignId: line.campaignId,
          orderId: targetOrder.id,
          parentOrderId: result.parentOrder.id,
          buyerUid: ownerUid,
          discountAmount: Math.round(
            line.discountAppliedNaira + line.freeDeliveryCoveredNaira + line.cashbackAwardedNaira
          ),
          fundingSource: line.fundingSource,
          status: 'applied',
        });

        await tx.insert(orderCampaignSnapshots).values({
          id: `ocsnap-${targetOrder.id}-${line.campaignId}-${crypto.randomUUID().slice(0, 6)}`,
          orderId: targetOrder.id,
          parentOrderId: result.parentOrder.id,
          campaignId: line.campaignId,
          campaignTitle: line.campaignTitle,
          campaignType: line.campaignType,
          fundingSource: line.fundingSource,
          fundingShares: line.fundingShares,
          discountAppliedNaira: Math.round(line.discountAppliedNaira),
          cashbackAwardedNaira: Math.round(line.cashbackAwardedNaira),
          freeDeliveryCoveredNaira: Math.round(line.freeDeliveryCoveredNaira),
          freeGiftListingId: line.freeGiftListingId || null,
          status: 'applied',
        });
      }

      if (line.cashbackAwardedNaira > 0) {
        await tx.insert(promotionalCredits).values({
          id: `pcred-cb-${result.parentOrder.id}-${line.campaignId}-${crypto.randomUUID().slice(0, 6)}`,
          userUid: ownerUid,
          sourceType: 'cashback',
          campaignId: line.campaignId,
          sourceOrderId: result.parentOrder.id,
          amountNaira: Math.round(line.cashbackAwardedNaira),
          remainingNaira: Math.round(line.cashbackAwardedNaira),
          isWithdrawable: false,
          status: 'active',
          expiresAt: new Date(Date.now() + 60 * 86_400_000),
        });
      }
    }

    for (const usedCred of campaignEval.usedCreditIds) {
      const decRows = await tx
        .update(promotionalCredits)
        .set({
          remainingNaira: sql`${promotionalCredits.remainingNaira} - ${usedCred.deductNaira}`,
          status: sql`CASE WHEN ${promotionalCredits.remainingNaira} - ${usedCred.deductNaira} <= 0 THEN 'used' ELSE 'active' END`,
        })
        .where(
          and(
            eq(promotionalCredits.id, usedCred.creditId),
            eq(promotionalCredits.status, 'active'),
            gte(promotionalCredits.remainingNaira, usedCred.deductNaira)
          )
        )
        .returning();
      if (decRows.length === 0) {
        throw new HttpDomainError(409, 'Promotional credit balance changed during checkout. Please try again.');
      }
    }

    // Qualify pending referral claim on buyer's qualifying paid order (non-withdrawable credits)
    const pendingRef = await tx
      .select()
      .from(referralClaims)
      .where(and(eq(referralClaims.refereeUid, ownerUid), eq(referralClaims.status, 'pending')))
      .limit(1);

    if (pendingRef[0] && result.parentOrder.totalPaid >= 10_000) {
      const claim = pendingRef[0];
      const referrerCreditId = `pcred-ref-r-${claim.id}`;
      const refereeCreditId = `pcred-ref-e-${claim.id}`;
      const exp = new Date(Date.now() + 90 * 86_400_000);
      await tx.insert(promotionalCredits).values([
        {
          id: referrerCreditId,
          userUid: claim.referrerUid,
          sourceType: 'referral',
          campaignId: claim.campaignId,
          sourceOrderId: result.parentOrder.id,
          amountNaira: claim.rewardAmountNaira,
          remainingNaira: claim.rewardAmountNaira,
          isWithdrawable: false,
          status: 'active',
          expiresAt: exp,
        },
        {
          id: refereeCreditId,
          userUid: claim.refereeUid,
          sourceType: 'referral',
          campaignId: claim.campaignId,
          sourceOrderId: result.parentOrder.id,
          amountNaira: claim.rewardAmountNaira,
          remainingNaira: claim.rewardAmountNaira,
          isWithdrawable: false,
          status: 'active',
          expiresAt: exp,
        },
      ]);
      await tx
        .update(referralClaims)
        .set({
          status: 'qualified',
          qualifyingOrderId: result.parentOrder.id,
          rewardCreditId: referrerCreditId,
          qualifiedAt: new Date(),
        })
        .where(eq(referralClaims.id, claim.id));
    }

    // 7. Immutable Audit entry
    await tx.insert(immutableAuditLogs).values({
      actorId: params.buyerId,
      actorRole: 'buyer',
      department: 'orders_operations',
      action: 'order_created',
      targetType: 'parent_order',
      targetId: result.parentOrder.id,
      beforeState: null,
      afterState: {
        parentOrderNumber: result.parentOrder.parentOrderNumber,
        totalPaid: result.parentOrder.totalPaid,
        campaignDiscountTotal: campaignEval.campaignDiscountTotal,
        promoCreditsAppliedNaira: campaignEval.promoCreditsAppliedNaira,
        childOrderCount: result.childOrders.length,
        paymentRef: params.paymentProviderRef,
      },
      reason: 'Checkout payment verified and multi-vendor sub-orders created with atomic stock lock.',
      executionStatus: 'executed',
    });

    const createdCount = Math.max(
      0,
      result.state.notifications.length - currentState.notifications.length
    );
    const newNotifications = createdCount > 0 ? result.state.notifications.slice(0, createdCount) : [];

    return {
      parentOrder: result.parentOrder,
      childOrders: result.childOrders,
      duplicateSkipped: false,
      allNotifications: result.state.notifications,
      newNotifications,
      campaignEvaluation: campaignEval,
    };
  }, { isolationLevel: 'read committed' });

  if (!txOut.duplicateSkipped) {
    await setSettingValue('notifications', { items: txOut.allNotifications }, 'system').catch(() => {});

    const scopedNotifs: AppNotification[] = txOut.newNotifications.map((n) => ({
      ...n,
      recipientUid:
        n.recipientRole === 'vendor'
          ? resolveVendorOwnerUidFromState(n.vendorId, currentState.vendors as any)
          : n.recipientRole === 'admin'
          ? 'admin-broadcast'
          : params.orderOwnerId || params.buyerId,
    }));
    if (scopedNotifs.length > 0) {
      await syncAppNotificationsToPg(scopedNotifs).catch(() => {});
    }

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [ownerUid],
      vendorIds: Array.from(
        new Set(txOut.childOrders.map((c) => c.vendorId).filter((id): id is string => Boolean(id)))
      ),
      adminStaff: true,
      payload: {
        parentOrderId: txOut.parentOrder.id,
        parentOrderNumber: txOut.parentOrder.parentOrderNumber,
        totalPaid: txOut.parentOrder.totalPaid,
      },
    });

    const uniqueListingIds = Array.from(new Set(params.cartItems.map((c) => c.listing.id)));
    for (const lid of uniqueListingIds) {
      await jobQueue
        .enqueue({
          queueName: 'default',
          jobType: 'wishlist.listing_changed',
          idempotencyKey: `wl-ord-${txOut.parentOrder.id}-${lid}`,
          payload: { listingId: lid, triggeredBy: 'order_checkout' },
          maxAttempts: 3,
        })
        .catch(() => {});
    }
    void processJobQueueTick({ queueName: 'default', limit: 10 }).catch(() => {});
  }

  return {
    parentOrder: txOut.parentOrder,
    childOrders: txOut.childOrders,
    duplicateSkipped: txOut.duplicateSkipped,
    campaignEvaluation: txOut.campaignEvaluation,
  };
}

export async function createInventoryReservation(params: {
  listingId: string;
  variationId?: string | null;
  sessionReference: string;
  buyerUid: string;
  quantity: number;
  ttlMinutes?: number;
}) {
  const id = `res-${crypto.randomUUID()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (params.ttlMinutes ?? 15) * 60_000);
  const qty = Math.max(1, Math.round(params.quantity || 1));

  await withDbTransaction(async (tx) => {
    const lockedRes = await tx.execute(
      sql`SELECT id, stock_quantity, payload FROM listings WHERE id = ${params.listingId} FOR UPDATE`
    );
    const lockedRow = (lockedRes.rows || [])[0] as
      | { id: string; stock_quantity: number; payload: DeviceListing }
      | undefined;

    if (!lockedRow) {
      throw new HttpDomainError(404, `Listing "${params.listingId}" was not found for reservation.`);
    }

    const activeResRows = await tx
      .select()
      .from(inventoryReservations)
      .where(
        and(
          eq(inventoryReservations.listingId, params.listingId),
          eq(inventoryReservations.status, 'active'),
          gt(inventoryReservations.expiresAt, now),
          ne(inventoryReservations.sessionReference, params.sessionReference)
        )
      );

    const payload = lockedRow.payload as unknown as DeviceListing;
    if (params.variationId && Array.isArray(payload.variations) && payload.variations.length > 0) {
      const targetVar = payload.variations.find((v) => v.id === params.variationId);
      if (!targetVar && !params.variationId.startsWith('cfg-')) {
        throw new HttpDomainError(
          400,
          `Configuration "${params.variationId}" is not available on listing "${payload.title}".`
        );
      }
      if (targetVar) {
        const varOtherReserved = activeResRows
          .filter((r) => r.variationId === targetVar.id)
          .reduce((sum, r) => sum + Math.max(0, Number(r.quantity || 0)), 0);
        const varAvailable = Math.max(0, Number(targetVar.stockQuantity || 0) - varOtherReserved);
        if (targetVar.disabled || targetVar.isAvailable === false || varAvailable < qty) {
          throw new HttpDomainError(
            409,
            `Configuration "${targetVar.color}${targetVar.storage ? ` · ${targetVar.storage}` : ''}" does not have sufficient unreserved stock.`
          );
        }
      }
    } else {
      const totalOtherReserved = activeResRows.reduce(
        (sum, r) => sum + Math.max(0, Number(r.quantity || 0)),
        0
      );
      const listingAvailable = Math.max(0, Number(lockedRow.stock_quantity || 0) - totalOtherReserved);
      if (listingAvailable < qty) {
        throw new HttpDomainError(
          409,
          `Listing "${payload.title}" does not have sufficient unreserved stock.`
        );
      }
    }

    await tx.insert(inventoryReservations).values({
      id,
      listingId: params.listingId,
      variationId: params.variationId || null,
      sessionReference: params.sessionReference,
      buyerUid: params.buyerUid,
      quantity: qty,
      status: 'active',
      expiresAt,
    });
  });

  return { id, expiresAt: expiresAt.toISOString() };
}

export async function releaseInventoryReservationsForSession(sessionReference: string) {
  await db
    .update(inventoryReservations)
    .set({ status: 'released' })
    .where(
      and(
        eq(inventoryReservations.sessionReference, sessionReference),
        eq(inventoryReservations.status, 'active')
      )
    );
}

export async function loadStarterPacksWithItems(options?: {
  vendorId?: string;
  activeOnly?: boolean;
}): Promise<StarterPackDto[]> {
  await ensureDatabaseSeeded();
  const [packRows, itemRows, state] = await Promise.all([
    options?.vendorId
      ? db.select().from(starterPacks).where(eq(starterPacks.vendorId, options.vendorId)).orderBy(desc(starterPacks.createdAt))
      : db.select().from(starterPacks).orderBy(desc(starterPacks.createdAt)),
    db.select().from(starterPackItems),
    loadFullMarketplaceState(),
  ]);

  const vendorMap = new Map(state.vendors.map((v) => [v.id, v]));
  const listingMap = new Map(state.listings.map((l) => [l.id, l]));
  const stockById: Record<string, number> = {};
  for (const l of state.listings) {
    stockById[l.id] = l.status === 'Active' ? Math.max(0, l.stockQuantity ?? l.totalStock ?? 0) : 0;
  }

  const out: StarterPackDto[] = [];
  for (const p of packRows) {
    const v = vendorMap.get(p.vendorId);
    const items = itemRows
      .filter((i) => i.starterPackId === p.id)
      .map((i) => {
        const compL = listingMap.get(i.listingId);
        return {
          id: i.id,
          starterPackId: i.starterPackId,
          listingId: i.listingId,
          title: i.titleSnapshot || compL?.title || 'Pack Item',
          titleSnapshot: i.titleSnapshot,
          category: compL?.category || 'accessories',
          subcategory: compL?.subcategory,
          brand: compL?.brand,
          model: compL?.model,
          price: i.unitPriceSnapshot || compL?.price || 0,
          unitPriceSnapshot: i.unitPriceSnapshot,
          stockQuantity: compL ? Math.max(0, compL.stockQuantity ?? compL.totalStock ?? 0) : 0,
          image: compL?.images?.[0],
          quantity: i.quantity,
          quantityRequired: i.quantity,
          isRequired: true,
          itemRole: i.componentRole as StarterPackItemDto['itemRole'],
          componentRole: i.componentRole as StarterPackItemDto['componentRole'],
          listing: compL ? sanitizeListingForPublic(compL) : undefined,
        };
      });
    const availableStock = computeStarterPackAvailableStock(
      items.map((i) => ({ listingId: i.listingId, quantity: i.quantity })),
      stockById,
      p.stockQuantity
    );
    const vendorApproved = Boolean(v && v.verificationStatus === 'Approved' && !v.isSuspended);
    if (options?.activeOnly && (p.status !== 'active' || p.flagReason || !vendorApproved || availableStock <= 0)) {
      continue;
    }
    const mainL = listingMap.get(p.mainListingId);
    const savingsAmount = Math.max(0, p.combinedIndividualPriceNaira - p.packagePriceNaira);
    const savingsPercent =
      p.combinedIndividualPriceNaira > 0
        ? Math.round((savingsAmount / p.combinedIndividualPriceNaira) * 100)
        : 0;
    const category = String((p.metadata as any)?.categoryHint || mainL?.category || 'phones');
    const images = items.map((it) => it.image).filter((img): img is string => Boolean(img));
    out.push({
      id: p.id,
      vendorId: p.vendorId,
      vendorName: v?.name || mainL?.sellerName || 'Verified Vendor',
      vendorNumber: v?.vendorNumber,
      vendorState: v?.state || mainL?.sellerState,
      vendorRating: v?.rating,
      vendorVerified: v?.verificationBadge,
      vendorReturnPolicy30Day: v?.returnPolicy30DayAccepted ?? true,
      vendorAdditionalWarrantyMonths: v?.additionalWarrantyMonths ?? 3,
      slug: p.slug,
      title: p.title,
      description: p.description || '',
      mainListingId: p.mainListingId,
      mainListingTitle: mainL?.title,
      mainListing: mainL ? sanitizeListingForPublic(mainL) : undefined,
      category,
      subcategory: mainL?.subcategory,
      bundlePrice: p.packagePriceNaira,
      packagePriceNaira: p.packagePriceNaira,
      combinedIndividualPrice: p.combinedIndividualPriceNaira,
      combinedIndividualPriceNaira: p.combinedIndividualPriceNaira,
      savingsAmount,
      savingsNaira: savingsAmount,
      savingsPercent,
      stockQuantity: p.stockQuantity,
      availableStock,
      promoLabel: p.promoLabel || 'STARTER PACK',
      campaignId: p.campaignId,
      status: p.status as StarterPackDto['status'],
      flagReason: p.flagReason,
      moderationNote: p.flagReason,
      images,
      startsAt: p.startsAt ? p.startsAt.toISOString() : null,
      endsAt: p.endsAt ? p.endsAt.toISOString() : null,
      metadata: p.metadata || {},
      items,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt ? p.updatedAt.toISOString() : p.createdAt.toISOString(),
    });
  }
  return out;
}

export async function getPaymentSession(reference: string) {
  const rows = await db
    .select()
    .from(paymentSessions)
    .where(eq(paymentSessions.reference, reference))
    .limit(1);
  return rows[0] || null;
}

export async function getPaymentSessionByIdempotencyKey(key: string) {
  const rows = await db
    .select()
    .from(paymentSessions)
    .where(eq(paymentSessions.idempotencyKey, key))
    .limit(1);
  return rows[0] || null;
}

export async function savePaymentSession(params: {
  reference: string;
  idempotencyKey: string;
  buyerUid: string;
  amount: number;
  status: string;
  isDemoTransaction: boolean;
  expiresAt: Date;
  payload: Record<string, unknown>;
  verifiedAt?: Date | null;
}) {
  await db
    .insert(paymentSessions)
    .values({
      reference: params.reference,
      idempotencyKey: params.idempotencyKey,
      buyerUid: params.buyerUid,
      amount: Math.round(params.amount),
      currency: 'NGN',
      status: params.status,
      isDemoTransaction: params.isDemoTransaction,
      expiresAt: params.expiresAt,
      payload: params.payload,
      verifiedAt: params.verifiedAt ?? null,
    })
    .onConflictDoUpdate({
      target: paymentSessions.reference,
      set: {
        status: params.status,
        payload: params.payload,
        verifiedAt: params.verifiedAt ?? null,
      },
    });
}

export async function listMakerCheckerApprovals(statusFilter?: string): Promise<MakerCheckerApprovalItem[]> {
  await ensureDatabaseSeeded();
  const rows = statusFilter
    ? await db
        .select()
        .from(makerCheckerApprovals)
        .where(eq(makerCheckerApprovals.status, statusFilter))
        .orderBy(desc(makerCheckerApprovals.createdAt))
    : await db
        .select()
        .from(makerCheckerApprovals)
        .orderBy(desc(makerCheckerApprovals.createdAt));

  return rows.map((r) => ({
    id: r.id,
    actionType: r.actionType as MakerCheckerApprovalItem['actionType'],
    department: r.department as MakerCheckerApprovalItem['department'],
    targetType: r.targetType,
    targetId: r.targetId,
    makerUid: r.makerUid,
    makerName: r.makerName,
    makerRole: r.makerRole,
    checkerUid: r.checkerUid,
    checkerName: r.checkerName,
    status: r.status as MakerCheckerApprovalItem['status'],
    amountNaira: r.amountNaira ?? 0,
    beforeState: r.beforeState,
    afterState: r.afterState,
    reason: r.reason,
    supportingData: r.supportingData || {},
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() || null,
  }));
}

export async function createMakerCheckerApproval(item: {
  actionType: MakerCheckerApprovalItem['actionType'];
  department: DepartmentScope;
  targetType: string;
  targetId: string;
  makerUid: string;
  makerName: string;
  makerRole: string;
  amountNaira?: number;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  reason: string;
  supportingData?: Record<string, unknown>;
}): Promise<MakerCheckerApprovalItem> {
  const id = `mc-${Date.now()}-${crypto.randomInt(1000, 9999)}`;
  const [inserted] = await db
    .insert(makerCheckerApprovals)
    .values({
      id,
      actionType: item.actionType,
      department: item.department,
      targetType: item.targetType,
      targetId: item.targetId,
      makerUid: item.makerUid,
      makerName: item.makerName,
      makerRole: item.makerRole,
      status: 'pending',
      amountNaira: Math.round(item.amountNaira ?? 0),
      beforeState: item.beforeState,
      afterState: item.afterState,
      reason: item.reason,
      supportingData: item.supportingData || {},
    })
    .returning();

  await appendImmutableAuditLog({
    actorId: item.makerUid,
    actorRole: item.makerRole,
    department: item.department,
    action: `${item.actionType}_submitted`,
    targetType: item.targetType,
    targetId: item.targetId,
    beforeState: item.beforeState,
    afterState: item.afterState,
    reason: item.reason,
    approvalId: inserted.id,
    executionStatus: 'queued',
  });

  return {
    id: inserted.id,
    actionType: inserted.actionType as MakerCheckerApprovalItem['actionType'],
    department: inserted.department as MakerCheckerApprovalItem['department'],
    targetType: inserted.targetType,
    targetId: inserted.targetId,
    makerUid: inserted.makerUid,
    makerName: inserted.makerName,
    makerRole: inserted.makerRole,
    status: 'pending',
    amountNaira: inserted.amountNaira ?? 0,
    beforeState: inserted.beforeState,
    afterState: inserted.afterState,
    reason: inserted.reason,
    supportingData: inserted.supportingData || {},
    createdAt: inserted.createdAt.toISOString(),
  };
}

export async function listImmutableAuditLogs(limit = 120): Promise<ImmutableAuditLogDto[]> {
  await ensureDatabaseSeeded();
  const rows = await db
    .select()
    .from(immutableAuditLogs)
    .orderBy(desc(immutableAuditLogs.createdAt))
    .limit(Math.min(300, Math.max(1, limit)));

  return rows.map((r) => ({
    id: r.id,
    actorId: r.actorId,
    actorRole: r.actorRole,
    department: r.department,
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId,
    beforeState: r.beforeState,
    afterState: r.afterState,
    reason: r.reason,
    approvalId: r.approvalId,
    approverId: r.approverId,
    executionStatus: r.executionStatus,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function runMarketplaceLifecycleSweeper(): Promise<{
  expiredReservations: number;
  autoCompletedInspections: number;
  overdueDispatchCount: number;
  stalledDisputesCount: number;
}> {
  await ensureDatabaseSeeded();
  const now = new Date();

  // 1. Release expired active inventory reservations
  const expiredResRows = await db
    .update(inventoryReservations)
    .set({ status: 'expired' })
    .where(and(eq(inventoryReservations.status, 'active'), lt(inventoryReservations.expiresAt, now)))
    .returning();

  // 2. Flag overdue inspections ready for settlement clearance & count operational alerts
  const allOrders = await db.select().from(orders);
  let autoCompletedInspections = 0;
  let overdueDispatchCount = 0;
  const twoDaysAgo = Date.now() - 48 * 3600 * 1000;

  for (const o of allOrders) {
    if (
      (o.fulfillmentStatus === 'Delivered_In_Inspection' ||
        o.fulfillmentStatus === 'Buyer inspection') &&
      !o.disputePaused &&
      o.inspectionExpiresAt &&
      o.inspectionExpiresAt.getTime() <= now.getTime()
    ) {
      const payload = o.payload as unknown as Order;
      const updatedOrder: Order = {
        ...payload,
        fulfillmentStatus: 'Completed',
        inspectionRemainingSeconds: 0,
      };
      await upsertOrderRecord(updatedOrder);

      const holdRows = await db
        .select()
        .from(paymentHolds)
        .where(eq(paymentHolds.orderId, o.id))
        .limit(1);
      if (holdRows[0] && holdRows[0].status !== 'Settled' && holdRows[0].status !== 'Refunded') {
        const holdPayload = holdRows[0].payload as unknown as PaymentHold;
        await upsertPaymentHoldRecord({
          ...holdPayload,
          status: 'Payment Approved for Release',
          remainingSeconds: 0,
        });
      }
      autoCompletedInspections += 1;
    }

    if (
      (o.fulfillmentStatus === 'Order placed' || o.fulfillmentStatus === 'Seller preparing device') &&
      o.createdAt.getTime() < twoDaysAgo
    ) {
      overdueDispatchCount += 1;
    }
  }

  const allDisputes = await db.select().from(disputes);
  const stalledDisputesCount = allDisputes.filter(
    (d) =>
      d.status !== 'Resolved' &&
      d.status !== 'Closed' &&
      d.updatedAt.getTime() < twoDaysAgo
  ).length;

  return {
    expiredReservations: expiredResRows.length,
    autoCompletedInspections,
    overdueDispatchCount,
    stalledDisputesCount,
  };
}

// ==================== PHASE 2 AUDITED LOGGING & TRACKING HELPERS ====================

export async function recordVendorVerificationAccessLog(entry: {
  actorUid: string;
  actorRole: string;
  vendorId: string;
  accessType: 'kyc_bank_reveal' | 'social_links_reveal';
  reason: string;
  accessedFields: string[];
}): Promise<void> {
  await db.insert(vendorVerificationAccessLogs).values({
    actorUid: entry.actorUid,
    actorRole: entry.actorRole,
    vendorId: entry.vendorId,
    accessType: entry.accessType,
    reason: entry.reason,
    accessedFields: entry.accessedFields,
    environment: resolveAppEnvironment(),
  });
}

export async function listVendorVerificationAccessLogs(limit = 100) {
  const rows = await db
    .select()
    .from(vendorVerificationAccessLogs)
    .orderBy(desc(vendorVerificationAccessLogs.createdAt))
    .limit(Math.min(250, Math.max(1, limit)));

  return rows.map((r) => ({
    id: r.id,
    actorUid: r.actorUid,
    actorRole: r.actorRole,
    vendorId: r.vendorId,
    accessType: r.accessType,
    reason: r.reason,
    accessedFields: r.accessedFields,
    environment: r.environment,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function recordVendorVerificationEvent(entry: {
  vendorId: string;
  eventType: string;
  decision: string;
  actorUid: string;
  notes?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await db.insert(vendorVerificationEvents).values({
    id: `vve-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    vendorId: entry.vendorId,
    eventType: entry.eventType,
    decision: entry.decision,
    actorUid: entry.actorUid,
    notes: entry.notes || '',
    metadata: entry.metadata || {},
  });
}

export async function upsertVendorSocialVerifications(
  vendorId: string,
  links: Array<{
    platform?: string;
    url?: string;
    handle?: string;
    verified?: boolean;
    notes?: string;
  }>
): Promise<void> {
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const raw = String(link.url || link.handle || '').trim();
    if (!raw) continue;
    const normalizedUrl = raw.toLowerCase().replace(/\/+$/, '');
    const platform = String(link.platform || 'Website');
    await db
      .insert(vendorSocialVerifications)
      .values({
        id: `vsv-${vendorId}-${Date.now()}-${i}`,
        vendorId,
        platform,
        handleOrUrl: raw,
        normalizedUrl,
        verified: Boolean(link.verified),
        notes: link.notes || null,
      })
      .onConflictDoUpdate({
        target: [
          vendorSocialVerifications.vendorId,
          vendorSocialVerifications.platform,
          vendorSocialVerifications.normalizedUrl,
        ],
        set: {
          handleOrUrl: raw,
          verified: Boolean(link.verified),
          notes: link.notes || null,
          updatedAt: new Date(),
        },
      });
  }
}

export async function getVendorSocialLinksForStaff(vendorId: string) {
  const rows = await db
    .select()
    .from(vendorSocialVerifications)
    .where(eq(vendorSocialVerifications.vendorId, vendorId));
  return rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    handleOrUrl: r.handleOrUrl,
    normalizedUrl: r.normalizedUrl,
    verified: r.verified,
    notes: r.notes,
    verifiedAt: r.verifiedAt ? r.verifiedAt.toISOString() : null,
  }));
}

export async function recordListingPriceChange(entry: {
  listingId: string;
  previousPriceNaira: number;
  newPriceNaira: number;
  changedByUid: string;
  reason?: string;
}): Promise<void> {
  await db.insert(listingPriceHistory).values({
    listingId: entry.listingId,
    previousPriceNaira: Math.round(entry.previousPriceNaira),
    newPriceNaira: Math.round(entry.newPriceNaira),
    changedByUid: entry.changedByUid,
    reason: entry.reason || 'Vendor listing price update',
  });
}

export async function recordPaymentWebhookEvent(entry: {
  provider?: string;
  eventType: string;
  providerEventId: string;
  reference?: string;
  signatureValid: boolean;
  processingStatus: 'received' | 'processed' | 'ignored' | 'failed';
  payload: Record<string, unknown>;
  errorMessage?: string;
}): Promise<{ inserted: boolean }> {
  const insertedRows = await db
    .insert(paymentWebhookEvents)
    .values({
      id: `pwh-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      provider: entry.provider || 'paystack',
      eventType: entry.eventType,
      providerEventId: entry.providerEventId,
      reference: entry.reference || null,
      signatureValid: entry.signatureValid,
      processingStatus: entry.processingStatus,
      payload: entry.payload,
      errorMessage: entry.errorMessage || null,
      processedAt: entry.processingStatus === 'received' ? null : new Date(),
    })
    .onConflictDoNothing({ target: paymentWebhookEvents.providerEventId })
    .returning();

  if (insertedRows.length === 0) {
    // Already seen providerEventId: only transition from 'received' -> terminal status; never regress processed webhooks back to 'received'
    if (entry.processingStatus !== 'received') {
      await db
        .update(paymentWebhookEvents)
        .set({
          processingStatus: entry.processingStatus,
          errorMessage: entry.errorMessage || null,
          processedAt: new Date(),
        })
        .where(
          and(
            eq(paymentWebhookEvents.providerEventId, entry.providerEventId),
            eq(paymentWebhookEvents.processingStatus, 'received')
          )
        );
    }
    return { inserted: false };
  }
  return { inserted: true };
}

