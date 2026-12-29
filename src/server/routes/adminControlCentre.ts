import crypto from 'node:crypto';
import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  birthdayCampaignDeliveries,
  identityVerificationAttempts,
  immutableAuditLogs,
  investigationCaseNotes,
  investigationCases,
  ledgerAccounts,
  ledgerEntries,
  listingPriceHistory,
  manualVerificationRecords,
  messages,
  paymentWebhookEvents,
  promotionsCampaigns,
  sensitiveDataAccessLogs,
  users,
  vendorApplications,
  vendorKycDocuments,
  vendorReviews,
  vendorVerificationAccessLogs,
  vendorVerificationEvents,
  vendors as vendorsTable,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { revokeAllUserSessions } from '../../db/users.ts';
import {
  assertNotReadOnlyAuditor,
  requireAdminSection,
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import {
  getLagosDateParts,
  listBirthdayRewardCampaigns,
  listBirthdayTemplates,
  resolveBirthdayRecipientRole,
  retryFailedBirthdayDelivery,
  runDailyBirthdayGreetingSweep,
  upsertBirthdayRewardCampaign,
  upsertBirthdayTemplate,
} from '../birthdayEngine.ts';
import { assertExternalNotificationAllowed, inspectBachsConfiguration, isDemoAccountEmail } from '../environment.ts';
import { retrieveBachsCheckoutSession, retrieveBachsPayment } from '../bachsClient.ts';
import { getDoubleEntryReconciliationStatus } from '../accounting.ts';
import { recordFileAccessLog } from '../fileStorage.ts';
import {
  canApproveVendorApplications,
  canRevealSensitiveNin,
  canViewMaskedNin,
  getAdminAllowedSections,
  hasStaffPermission,
  inferRolePresetFromProfile,
  isReadOnlyAuditor,
  isSuperAdminOrOwner,
  sanitizeCustomerForAdmin,
  sanitizeListingForPublic,
  sanitizeVendorSensitiveFields,
} from '../governance.ts';
import {
  decryptNinValue,
  getIdentityProviderReadiness,
  maskNinLast4,
} from '../identityVerification.ts';
import { createVendorCampaign, mapCampaignRowToDto } from '../campaignEngine.ts';
import { promotionsCampaigns as campaignsTable, paymentSessions } from '../../db/schema.ts';
import { getRealtimeConnectedCount } from '../realtimeHub.ts';
import { jobQueue } from '../jobQueue.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  appendImmutableAuditLog,
  createMakerCheckerApproval,
  getPaymentSession,
  HttpDomainError,
  listMakerCheckerApprovals,
  loadFullMarketplaceState,
  recordVendorVerificationEvent,
  resolveVendorOwnerUidFromState,
  upsertListingRecord,
  upsertVendorRecord,
  upsertVendorSocialVerifications,
} from '../repository.ts';
import {
  classifyLegacySocialRecord,
  evaluateApplicationSocialCompliance,
  normalizeSocialAccountStatus,
  normalizeSocialPlatformName,
} from '../../utils/socialVerification.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import type { VendorStorefront } from '../../types/marketplace.ts';

export const adminControlCentreRouter = Router();

function parsePagination(query: Record<string, any>) {
  const page = Math.max(1, Number.parseInt(String(query.page || '1'), 10) || 1);
  const pageSize = Math.min(100, Math.max(5, Number.parseInt(String(query.pageSize || '20'), 10) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function paginateSlice<T>(items: T[], page: number, pageSize: number) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

// ========== 1. OVERVIEW ==========

type OverviewPeriod = 'today' | '7d' | '30d' | 'all';

function resolvePeriodCutoff(periodRaw: unknown): { period: OverviewPeriod; cutoffMs: number | null } {
  const val = String(periodRaw || 'all').trim().toLowerCase();
  const now = Date.now();
  if (val === 'today') {
    const lagos = getLagosDateParts(new Date(now));
    // Africa/Lagos (WAT) is UTC+1 year-round with no DST
    const startOfLagosDay = new Date(`${lagos.isoDate}T00:00:00+01:00`);
    return { period: 'today', cutoffMs: startOfLagosDay.getTime() };
  }
  if (val === '7d') return { period: '7d', cutoffMs: now - 7 * 24 * 60 * 60 * 1000 };
  if (val === '30d') return { period: '30d', cutoffMs: now - 30 * 24 * 60 * 60 * 1000 };
  return { period: 'all', cutoffMs: null };
}

function isWithinCutoff(isoOrDate: unknown, cutoffMs: number | null): boolean {
  if (cutoffMs === null) return true;
  if (!isoOrDate) return false;
  const ts = isoOrDate instanceof Date ? isoOrDate.getTime() : new Date(String(isoOrDate)).getTime();
  return Number.isFinite(ts) && ts >= cutoffMs;
}

adminControlCentreRouter.get(
  '/admin/overview',
  requireAdminSection('overview', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { period, cutoffMs } = resolvePeriodCutoff(req.query.period);
      const state = await loadFullMarketplaceState();
      const [
        allUsers,
        openCases,
        pendingApprovals,
        recentAudit,
        payTxRows,
        webhookRows,
        campaignRows,
        jobMetrics,
      ] = await Promise.all([
        db.select().from(users),
        db.select().from(investigationCases).orderBy(desc(investigationCases.createdAt)),
        listMakerCheckerApprovals('pending'),
        db.select().from(immutableAuditLogs).orderBy(desc(immutableAuditLogs.createdAt)).limit(20),
        db.select().from(paymentSessions),
        db.select().from(paymentWebhookEvents).orderBy(desc(paymentWebhookEvents.receivedAt)).limit(200),
        db.select().from(campaignsTable),
        jobQueue.getMetrics(),
      ]);

      const customerUsers = allUsers.filter((u) => u.role === 'buyer' || u.role === 'seller' || u.role === 'vendor');
      const filteredOrders = state.orders.filter((o) => isWithinCutoff(o.createdAt, cutoffMs));
      const completedOrdersCount = filteredOrders.filter((o) =>
        ['Delivered', 'Delivered_In_Inspection', 'Buyer inspection', 'Completed'].includes(o.fulfillmentStatus)
      ).length;
      const activeOrdersCount = filteredOrders.filter(
        (o) => !['Completed', 'Refunded'].includes(o.fulfillmentStatus)
      ).length;

      const filteredTx = payTxRows.filter((tx) => isWithinCutoff(tx.createdAt, cutoffMs));
      const successfulTx = filteredTx.filter((tx) =>
        ['verified', 'paid', 'success'].includes(String(tx.status).toLowerCase())
      );
      const failedTx = filteredTx.filter((tx) =>
        ['failed', 'abandoned', 'error', 'expired'].includes(String(tx.status).toLowerCase())
      );

      const pendingCacCount = state.vendors.filter(
        (v) => !v.cacStatus || v.cacStatus === 'under_review' || v.cacStatus === 'needs_info' || v.cacStatus === 'not_submitted'
      ).length;
      const filteredHolds = state.paymentHolds.filter((h) => isWithinCutoff(h.createdAt, cutoffMs));
      const heldVolumeNaira = filteredHolds
        .filter((h) => h.status !== 'Settled' && h.status !== 'Refunded')
        .reduce((sum, h) => sum + Number(h.grossAmount || 0), 0);
      const eligibleHolds = filteredHolds.filter((h) => h.status === 'Payment Approved for Release');
      const eligiblePayoutsNaira = eligibleHolds.reduce((sum, h) => sum + Number(h.netVendorPayout || 0), 0);
      const settledHolds = filteredHolds.filter((h) => h.status === 'Settled');
      const processedPayoutsNaira = settledHolds.reduce((sum, h) => sum + Number(h.netVendorPayout || 0), 0);
      const vendorEarningsNaira = filteredHolds
        .filter((h) => h.status !== 'Refunded')
        .reduce((sum, h) => sum + Number(h.netVendorPayout || 0), 0);
      const platformFeesNaira = filteredOrders
        .filter(
          (o) =>
            o.paymentStatus !== 'Failed' &&
            o.paymentStatus !== 'Pending' &&
            String(o.fulfillmentStatus) !== 'Cancelled'
        )
        .reduce(
          (sum, o) =>
            sum +
            Number(o.customer_platform_service_fee ?? o.buyerServiceCharge ?? 0) +
            Number(o.vendor_platform_service_fee ?? 0),
          0
        );

      const failedWebhookRows = webhookRows.filter((w) => w.processingStatus === 'failed');
      const invalidSignatureWebhookCount = failedWebhookRows.filter(
        (w) => w.signatureValid === false || w.eventType === 'invalid_signature'
      ).length;
      const actionableFailedWebhooksCount = failedWebhookRows.length - invalidSignatureWebhookCount;
      const failedWebhooksCount = failedWebhookRows.length;
      const openDisputesList = state.disputes.filter((d) => d.status !== 'Resolved' && d.status !== 'Closed');
      const openCasesList = openCases.filter((c) => c.status !== 'closed');
      const manualCameraRequestsCount = openCasesList.filter(
        (c) =>
          c.caseType === 'manual_verification' ||
          c.title.startsWith('Camera unavailable manual verification request')
      ).length;
      const activeFraudInvestigationsCount = openCasesList.length - manualCameraRequestsCount;
      const activeCampaignsCount = campaignRows.filter((c) => c.status === 'active').length;
      const bachsInfo = inspectBachsConfiguration();

      const needsAttention: Array<{
        id: string;
        severity: 'high' | 'medium' | 'info';
        title: string;
        detail: string;
        count: number;
        targetGroup: string;
        targetSection: string;
        targetSubTab?: string;
        recordId?: string;
      }> = [];

      if (pendingCacCount > 0) {
        needsAttention.push({
          id: 'attn-cac-queue',
          severity: 'high',
          title: `${pendingCacCount} Vendor Onboarding / CAC Review${pendingCacCount === 1 ? '' : 's'} Pending`,
          detail: 'Verify registered CAC documents & representative identity before enabling publishing.',
          count: pendingCacCount,
          targetGroup: 'trust_safety',
          targetSection: 'verifications',
        });
      }
      if (pendingApprovals.length > 0) {
        needsAttention.push({
          id: 'attn-maker-checker',
          severity: 'high',
          title: `${pendingApprovals.length} Maker-Checker Approval${pendingApprovals.length === 1 ? '' : 's'} Awaiting Sign-Off`,
          detail: 'High-impact financial or governance changes require second-approver Checker review.',
          count: pendingApprovals.length,
          targetGroup: 'system_governance',
          targetSection: 'approvals',
          recordId: pendingApprovals[0]?.id,
        });
      }
      if (openDisputesList.length > 0) {
        needsAttention.push({
          id: 'attn-open-disputes',
          severity: 'high',
          title: `${openDisputesList.length} Open Order Dispute${openDisputesList.length === 1 ? '' : 's'}`,
          detail: 'Active post-delivery disputes pausing settlement release until resolution.',
          count: openDisputesList.length,
          targetGroup: 'trust_safety',
          targetSection: 'disputes',
          recordId: openDisputesList[0]?.id,
        });
      }
      if (activeFraudInvestigationsCount > 0) {
        needsAttention.push({
          id: 'attn-investigations',
          severity: openCasesList.some((c) => c.severity === 'high' || c.severity === 'critical') ? 'high' : 'medium',
          title: `${activeFraudInvestigationsCount} Open Risk / Investigation Case${activeFraudInvestigationsCount === 1 ? '' : 's'}`,
          detail: 'Duplicate NIN alerts, risk flags, and audited evidence reviews.',
          count: activeFraudInvestigationsCount,
          targetGroup: 'trust_safety',
          targetSection: 'investigations',
          recordId: openCasesList[0]?.id,
        });
      }
      if (manualCameraRequestsCount > 0) {
        needsAttention.push({
          id: 'attn-manual-verifications',
          severity: 'info',
          title: `${manualCameraRequestsCount} Manual Verification Queue Item${manualCameraRequestsCount === 1 ? '' : 's'}`,
          detail: 'Camera-unavailable manual identity reviews (separate from fraud investigations).',
          count: manualCameraRequestsCount,
          targetGroup: 'trust_safety',
          targetSection: 'verifications',
        });
      }
      if (eligibleHolds.length > 0) {
        needsAttention.push({
          id: 'attn-eligible-payouts',
          severity: 'medium',
          title: `${eligibleHolds.length} Eligible Vendor Settlement${eligibleHolds.length === 1 ? '' : 's'} Ready`,
          detail: '24-hour inspection completed; ready for Maker-Checker payout release.',
          count: eligibleHolds.length,
          targetGroup: 'finance_settlements',
          targetSection: 'finance',
          targetSubTab: 'operations',
        });
      }
      if (actionableFailedWebhooksCount > 0 || jobMetrics.failed > 0 || jobMetrics.deadLetter > 0) {
        const totalIssues = actionableFailedWebhooksCount + jobMetrics.failed + jobMetrics.deadLetter;
        needsAttention.push({
          id: 'attn-system-failures',
          severity: jobMetrics.failed > 0 || actionableFailedWebhooksCount > 0 ? 'high' : 'medium',
          title: `${totalIssues} Actionable Job / Webhook Issue${totalIssues === 1 ? '' : 's'}`,
          detail: `${jobMetrics.deadLetter} dead-letter jobs · ${jobMetrics.failed} failed jobs · ${actionableFailedWebhooksCount} processing errors (${invalidSignatureWebhookCount} invalid-signature probes blocked).`,
          count: totalIssues,
          targetGroup: 'system_governance',
          targetSection: 'tech_policies',
        });
      }

      res.json({
        ok: true,
        period,
        timezone: 'Africa/Lagos',
        computedAt: new Date().toISOString(),
        rolePreset: inferRolePresetFromProfile(req.auth!.staffProfile),
        isReadOnlyAuditor: isReadOnlyAuditor(req.auth!.staffProfile),
        allowedSections: getAdminAllowedSections(req.auth!.staffProfile),
        kpis: {
          totalCustomers: customerUsers.filter((u) => isWithinCutoff(u.createdAt, cutoffMs)).length,
          verifiedNinCount: customerUsers.filter((u) => u.ninStatus === 'verified').length,
          restrictedCustomersCount: customerUsers.filter(
            (u) => u.restrictionStatus !== 'active' || u.isSuspended
          ).length,
          totalVendors: state.vendors.length,
          approvedVendorsCount: state.vendors.filter((v) => v.verificationStatus === 'Approved').length,
          pendingCacCount,
          activeListings: state.listings.filter((l) => l.status === 'Active').length,
          totalOrders: filteredOrders.length,
          activeOrdersCount,
          completedOrdersCount,
          successfulPaymentsCount: successfulTx.length,
          successfulPaymentsNaira: successfulTx.reduce((s, t) => s + Number(t.amount || 0), 0),
          failedPaymentsCount: failedTx.length,
          vendorEarningsNaira,
          heldVolumeNaira,
          eligiblePayoutsCount: eligibleHolds.length,
          eligiblePayoutsNaira,
          processedPayoutsNaira,
          platformFeesNaira,
          openDisputes: openDisputesList.length,
          openWarrantyClaims: (state.warrantyClaims || []).filter(
            (w) => w.status !== 'Resolved' && w.status !== 'Rejected'
          ).length,
          pendingApprovalsCount: pendingApprovals.length,
          openInvestigationsCount: activeFraudInvestigationsCount,
          manualCameraRequestsCount,
          activeCampaignsCount,
        },
        systemHealth: {
          dbOk: true,
          bachsConfigured: bachsInfo.isSet && bachsInfo.usableForCurrentEnvironment,
          bachsWebhookSecretConfigured: bachsInfo.webhookSecretConfigured,
          bachsMode: bachsInfo.isSet
            ? `${bachsInfo.keyMode.toUpperCase()} (${bachsInfo.usableForCurrentEnvironment ? 'Active' : 'Policy Blocked'})`
            : 'Not Configured',
          websocketConnections: getRealtimeConnectedCount(),
          queuedJobsCount: jobMetrics.pending,
          processingJobsCount: jobMetrics.processing,
          failedJobsCount: jobMetrics.failed,
          deadLetterJobsCount: jobMetrics.deadLetter,
          failedWebhooksCount,
          invalidSignatureWebhookCount,
          actionableFailedWebhooksCount,
        },
        needsAttention,
        openModerationFlags: (state.moderationFlags || []).filter((f) => f.status !== 'Dismissed'),
        recentAuditLogs: recentAudit.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin overview error:', err);
      res.status(500).json({ error: 'Unable to load admin overview.' });
    }
  }
);

// ========== 2. CUSTOMERS & RESTRICTION CONTROLS ==========

adminControlCentreRouter.get(
  '/admin/customers',
  requireAdminSection('customers', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const q = String(req.query.q || '').trim().toLowerCase();
      const restrictionFilter = String(req.query.restrictionStatus || '').trim();
      const roleFilter = String(req.query.role || '').trim();

      const rows = await db.select().from(users).orderBy(desc(users.createdAt));
      const filtered = rows.filter((u) => {
        if (roleFilter && u.role !== roleFilter) return false;
        if (!roleFilter && u.role === 'admin') return false;
        if (restrictionFilter && u.restrictionStatus !== restrictionFilter) return false;
        if (q) {
          // Strict Customer Directory privacy: do not index or search by NIN fields
          const hay = `${u.name} ${u.uid} ${u.state || ''}`.toLowerCase();
          if (!hay.includes(q) && !u.email.toLowerCase().includes(q)) return false;
        }
        return true;
      });

      const paged = paginateSlice(
        filtered.map((u) =>
          sanitizeCustomerForAdmin(u, false, {
            includeContactDetails: false,
            includeNinSummary: false,
          })
        ),
        page,
        pageSize
      );
      res.json({ ok: true, ...paged });
    } catch (err) {
      console.error('Admin customers list error:', err);
      res.status(500).json({ error: 'Unable to list customer accounts.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/customers/:uid',
  requireAdminSection('customers', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const targetRows = await db
        .select()
        .from(users)
        .where(eq(users.uid, req.params.uid))
        .limit(1);
      const userRow = targetRows[0];
      if (!userRow) {
        res.status(404).json({ error: 'Customer account not found.' });
        return;
      }

      const wantReveal = req.query.reveal === 'true';
      const revealReason = String(req.query.reason || '').trim();
      const staff = req.auth!.staffProfile;

      if (wantReveal) {
        if (!assertNotReadOnlyAuditor(staff, res)) return;
        if (!isSuperAdminOrOwner(staff) && !hasStaffPermission(staff, 'support_disputes', 'viewSensitive')) {
          res.status(403).json({ error: 'Forbidden: viewSensitive permission required to unmask customer PII.' });
          return;
        }
        if (revealReason.length < 8) {
          res.status(400).json({ error: 'Provide an explicit operational reason (8+ chars) to unmask customer PII.' });
          return;
        }
        await db.insert(sensitiveDataAccessLogs).values({
          actorUid: req.auth!.user.uid,
          actorRole: staff?.hierarchyRole || 'department_staff',
          targetType: 'customer_kyc',
          targetId: userRow.uid,
          reason: revealReason,
          fieldsAccessed: ['email', 'phone'],
        });
        await appendImmutableAuditLog({
          actorId: req.auth!.user.uid,
          actorRole: staff?.hierarchyRole || 'department_staff',
          actorType: 'staff',
          department: 'support_disputes',
          action: 'customer_contact_revealed',
          targetType: 'user',
          targetId: userRow.uid,
          reason: revealReason,
        });
      }

      const [state, attempts, cases, auditRows] = await Promise.all([
        loadFullMarketplaceState(),
        db
          .select()
          .from(identityVerificationAttempts)
          .where(eq(identityVerificationAttempts.userUid, userRow.uid))
          .orderBy(desc(identityVerificationAttempts.createdAt))
          .limit(20),
        db
          .select()
          .from(investigationCases)
          .where(eq(investigationCases.subjectId, userRow.uid))
          .orderBy(desc(investigationCases.createdAt)),
        db
          .select()
          .from(immutableAuditLogs)
          .where(eq(immutableAuditLogs.targetId, userRow.uid))
          .orderBy(desc(immutableAuditLogs.createdAt))
          .limit(25),
      ]);

      res.json({
        ok: true,
        customer: sanitizeCustomerForAdmin(userRow, false, {
          includeContactDetails: wantReveal,
          includeNinSummary: false,
        }),
        orders: state.orders.filter((o) => o.buyerId === userRow.uid || o.orderOwnerId === userRow.uid),
        disputes: state.disputes.filter((d) => d.buyerId === userRow.uid),
        warrantyClaims: (state.warrantyClaims || []).filter((w) => w.buyerId === userRow.uid),
        verificationAttempts: attempts.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
        investigations: cases.map((c) => ({
          ...c,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
          closedAt: c.closedAt ? c.closedAt.toISOString() : null,
        })),
        recentAuditLogs: auditRows.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin customer dossier error:', err);
      res.status(500).json({ error: 'Unable to load customer dossier.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/customers/:uid/restrict',
  requireAdminSection('customers', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (
        !isSuperAdminOrOwner(staff) &&
        !hasStaffPermission(staff, 'support_disputes', 'manage') &&
        !hasStaffPermission(staff, 'vendor_marketplace', 'manage')
      ) {
        res.status(403).json({ error: 'Forbidden: Manage permission in Support or Vendor Compliance required.' });
        return;
      }

      const schema = z.object({
        status: z.enum(['active', 'restricted', 'suspended']),
        reason: z.string().min(6).max(500),
        openInvestigationCase: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide valid status and reason (6+ chars).' });
        return;
      }

      const existingRows = await db.select().from(users).where(eq(users.uid, req.params.uid)).limit(1);
      const target = existingRows[0];
      if (!target) {
        res.status(404).json({ error: 'Customer account not found.' });
        return;
      }
      if (target.role === 'admin' && !isSuperAdminOrOwner(staff)) {
        res.status(403).json({ error: 'Only Super Admin or Platform Owner may restrict staff/admin accounts.' });
        return;
      }

      const isSuspended = parsed.data.status === 'suspended';
      await db
        .update(users)
        .set({
          restrictionStatus: parsed.data.status,
          isSuspended,
          restrictionReason: parsed.data.status === 'active' ? null : parsed.data.reason,
          restrictedByUid: parsed.data.status === 'active' ? null : req.auth!.user.uid,
          restrictedAt: parsed.data.status === 'active' ? null : new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.uid, target.uid));

      if (isSuspended) {
        await revokeAllUserSessions(target.uid);
      }

      let createdCaseId: string | null = null;
      if (parsed.data.openInvestigationCase && parsed.data.status !== 'active') {
        createdCaseId = `case-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        await db.insert(investigationCases).values({
          id: createdCaseId,
          caseNumber: `CASE-${crypto.randomInt(100000, 999999)}`,
          title: `Account ${parsed.data.status}: ${target.name}`,
          caseType: 'account_restriction',
          severity: isSuspended ? 'high' : 'medium',
          status: 'open',
          subjectType: 'user',
          subjectId: target.uid,
          openedByUid: req.auth!.user.uid,
          summary: parsed.data.reason,
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'support_disputes',
        action: `account_restriction_${parsed.data.status}`,
        targetType: 'user',
        targetId: target.uid,
        beforeState: {
          restrictionStatus: target.restrictionStatus,
          isSuspended: target.isSuspended,
        },
        afterState: {
          restrictionStatus: parsed.data.status,
          isSuspended,
          investigationCaseId: createdCaseId,
        },
        reason: parsed.data.reason,
      });

      await insertNotificationIdempotent({
        recipientUid: target.uid,
        recipientRole:
          target.role === 'vendor' ||
          target.role === 'seller' ||
          target.role === 'seller_approved' ||
          target.role === 'seller_pending'
            ? 'vendor'
            : 'buyer',
        title:
          parsed.data.status === 'active'
            ? 'Account restriction lifted'
            : `Account status updated: ${parsed.data.status}`,
        message:
          parsed.data.status === 'active'
            ? 'Your UrPlug account has been restored to full active access.'
            : `Your account was placed on ${parsed.data.status} status. Reason: ${parsed.data.reason}`,
        type: 'safety',
        category: 'safety',
        dedupKey: `acct-restr-${target.uid}-${parsed.data.status}-${Date.now()}`,
      });

      const refreshed = await db.select().from(users).where(eq(users.uid, target.uid)).limit(1);
      res.json({
        ok: true,
        customer: sanitizeCustomerForAdmin(refreshed[0], false),
        investigationCaseId: createdCaseId,
      });
    } catch (err) {
      console.error('Customer restriction error:', err);
      res.status(500).json({ error: 'Unable to update account restriction status.' });
    }
  }
);

// ========== 3. VENDORS, CAC DOCUMENTS & VERIFICATION QUEUE ==========

adminControlCentreRouter.get(
  '/admin/vendors',
  requireAdminSection('vendors', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const q = String(req.query.q || '').trim().toLowerCase();
      const verificationFilter = String(req.query.verificationStatus || '').trim();
      const cacFilter = String(req.query.cacStatus || '').trim();

      const [state, docs] = await Promise.all([
        loadFullMarketplaceState(),
        db.select().from(vendorKycDocuments),
      ]);

      const filtered = state.vendors.filter((v) => {
        if (verificationFilter && v.verificationStatus !== verificationFilter) return false;
        if (cacFilter && (v.cacStatus || 'not_submitted') !== cacFilter) return false;
        if (q) {
          const hay = `${v.name} ${v.vendorNumber} ${v.cacNumber || ''} ${v.state || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const enriched = filtered.map((v) => ({
        ...sanitizeVendorSensitiveFields(v, false),
        listingsCount: state.listings.filter((l) => l.sellerId === v.id).length,
        ordersCount: state.orders.filter((o) => o.vendorId === v.id).length,
        openDisputesCount: state.disputes.filter(
          (d) => d.vendorId === v.id && d.status !== 'Resolved' && d.status !== 'Closed'
        ).length,
        kycDocumentCount: docs.filter((d) => d.vendorId === v.id).length,
      }));

      res.json({ ok: true, ...paginateSlice(enriched, page, pageSize) });
    } catch (err) {
      console.error('Admin vendors list error:', err);
      res.status(500).json({ error: 'Unable to load vendors directory.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/vendors/:id',
  requireAdminSection('vendors', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const state = await loadFullMarketplaceState();
      const vendor = state.vendors.find((v) => v.id === req.params.id);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      const [docs, events, reviews, accessLogs] = await Promise.all([
        db
          .select()
          .from(vendorKycDocuments)
          .where(eq(vendorKycDocuments.vendorId, vendor.id))
          .orderBy(desc(vendorKycDocuments.createdAt)),
        db
          .select()
          .from(vendorVerificationEvents)
          .where(eq(vendorVerificationEvents.vendorId, vendor.id))
          .orderBy(desc(vendorVerificationEvents.createdAt)),
        db
          .select()
          .from(vendorReviews)
          .where(eq(vendorReviews.vendorId, vendor.id))
          .orderBy(desc(vendorReviews.createdAt)),
        db
          .select()
          .from(vendorVerificationAccessLogs)
          .where(eq(vendorVerificationAccessLogs.vendorId, vendor.id))
          .orderBy(desc(vendorVerificationAccessLogs.createdAt))
          .limit(30),
      ]);

      res.json({
        ok: true,
        vendor: sanitizeVendorSensitiveFields(vendor, false),
        kycDocuments: docs.map((d) => ({
          ...d,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        })),
        verificationEvents: events.map((e) => ({
          ...e,
          createdAt: e.createdAt.toISOString(),
        })),
        listings: state.listings
          .filter((l) => l.sellerId === vendor.id)
          .map((l) => sanitizeListingForPublic(l, false)),
        paymentHolds: state.paymentHolds.filter((h) => h.vendorId === vendor.id),
        ordersCount: state.orders.filter((o) => o.vendorId === vendor.id).length,
        reviews: reviews.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
        accessLogs: accessLogs.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
      });
    } catch (err) {
      console.error('Admin vendor detail error:', err);
      res.status(500).json({ error: 'Unable to load vendor dossier.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/vendors/:id/documents/:docId',
  requireAdminSection('vendors', 'view'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (!isSuperAdminOrOwner(staff) && !hasStaffPermission(staff, 'vendor_marketplace', 'viewSensitive')) {
        res.status(403).json({
          error: 'Forbidden: vendor_marketplace:viewSensitive capability required to inspect CAC documents.',
        });
        return;
      }

      const reason = String(req.query.reason || '').trim();
      if (reason.length < 8) {
        res.status(400).json({
          error: 'Provide an operational reason (8+ characters) to inspect private CAC compliance documents.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(vendorKycDocuments)
        .where(eq(vendorKycDocuments.id, req.params.docId))
        .limit(1);
      const doc = rows[0];
      if (!doc || doc.vendorId !== req.params.id) {
        res.status(404).json({ error: 'Vendor KYC document not found.' });
        return;
      }

      await db.insert(sensitiveDataAccessLogs).values({
        actorUid: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        targetType: 'vendor_cac_docs',
        targetId: doc.vendorId,
        reason,
        fieldsAccessed: ['docId', doc.id, doc.docType],
      });

      if (doc.fileAttachmentId) {
        await recordFileAccessLog({
          fileId: doc.fileAttachmentId,
          actorUid: req.auth!.user.uid,
          actorRole: staff?.hierarchyRole || 'department_staff',
          reason,
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: 'vendor_cac_document_inspected',
        targetType: 'vendor',
        targetId: doc.vendorId,
        afterState: { docId: doc.id, docType: doc.docType },
        reason,
      });

      res.json({
        ok: true,
        document: {
          ...doc,
          createdAt: doc.createdAt.toISOString(),
          updatedAt: doc.updatedAt.toISOString(),
          downloadPath: doc.fileAttachmentId
            ? `/api/files/${doc.fileAttachmentId}?reason=${encodeURIComponent(reason)}`
            : null,
        },
      });
    } catch (err) {
      console.error('Vendor document reveal error:', err);
      res.status(500).json({ error: 'Unable to inspect vendor CAC document.' });
    }
  }
);

// ========== 4. VERIFICATIONS CENTRE (LIVE OVERVIEW, VENDOR APPLICATIONS, MANUAL CAC & SOCIAL REVIEW, RESTRICTED NIN REVEAL) ==========

adminControlCentreRouter.get(
  '/admin/verification-centre/overview',
  requireAdminSection('verifications', 'view'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const now7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const [allUsers, appRows, manualRows, attempts] = await Promise.all([
        db.select().from(users),
        db.select().from(vendorApplications).orderBy(desc(vendorApplications.updatedAt)),
        db.select().from(manualVerificationRecords).orderBy(desc(manualVerificationRecords.createdAt)).limit(25),
        db.select().from(identityVerificationAttempts).orderBy(desc(identityVerificationAttempts.createdAt)).limit(60),
      ]);

      const customers = allUsers.filter((u) => u.role === 'buyer');
      const newCustomers7d = customers.filter((u) => u.createdAt.getTime() >= now7d).length;
      const appsByStatus = {
        draft: appRows.filter((a) => a.status === 'draft').length,
        submitted: appRows.filter((a) => a.status === 'submitted').length,
        under_review: appRows.filter((a) => a.status === 'under_review').length,
        more_info_required: appRows.filter((a) => a.status === 'more_info_required').length,
        approved: appRows.filter((a) => a.status === 'approved').length,
        not_approved: appRows.filter((a) => a.status === 'not_approved').length,
        suspended: appRows.filter((a) => a.status === 'suspended').length,
      };

      const pendingIdentity = allUsers.filter(
        (u) => u.role !== 'admin' && (u.ninStatus === 'manual_review' || u.livenessStatus === 'manual_review' || u.livenessStatus === 'needs_manual_review')
      ).length;
      const failedIdentity = allUsers.filter(
        (u) => u.role !== 'admin' && (u.ninStatus === 'failed' || u.livenessStatus === 'failed')
      ).length;

      res.json({
        ok: true,
        providerReadiness: getIdentityProviderReadiness(false),
        kpis: {
          totalCustomerSignups: customers.length,
          newSignups7d: newCustomers7d,
          totalVendorApplications: appRows.length,
          vendorAppsByStatus: appsByStatus,
          pendingIdentityReviews: pendingIdentity,
          failedIdentityChecks: failedIdentity,
          recentManualReviewsCount: manualRows.length,
          totalIdentityAttempts: attempts.length,
        },
        recentReviews: manualRows.map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Verification centre overview error:', err);
      res.status(500).json({ error: 'Unable to load verification centre overview.' });
    }
  }
);

function serializeAdminVendorApplication(app: typeof vendorApplications.$inferSelect) {
  const compliance = evaluateApplicationSocialCompliance(app.socialLinks as any);
  const legacy = classifyLegacySocialRecord(
    app.socialLinks as any,
    app.internalInstagramPrimary,
    app.internalInstagramSecondary
  );
  const normalizedSocialLinks = (Array.isArray(app.socialLinks) ? app.socialLinks : []).map((raw: any, idx: number) => {
    const status = normalizeSocialAccountStatus(
      raw?.verificationStatus ?? raw?.verifiedStatus,
      Boolean(raw?.verified)
    );
    return {
      ...raw,
      id: raw?.id || `soc-legacy-${idx + 1}`,
      platform: normalizeSocialPlatformName(raw?.platform) || String(raw?.platform || 'Instagram'),
      url: String(raw?.normalizedUrl || raw?.url || '').trim(),
      handle: String(raw?.handle || raw?.handleOrUrl || raw?.url || '').trim(),
      verificationStatus: status,
      verifiedStatus: status,
      verified: status === 'verified',
      verifiedByUid: raw?.verifiedByUid ?? null,
      verifiedAt: raw?.verifiedAt ?? null,
      reviewNote: raw?.reviewNote ?? null,
    };
  });
  return {
    ...app,
    ownerUid: app.userUid,
    city: app.businessCity,
    state: app.businessState,
    applicantFullName: app.applicantLegalName,
    agreementAccepted: Boolean(app.acceptedAgreementVersion),
    agreementAcceptedAt: app.submittedAt ? app.submittedAt.toISOString() : null,
    lastVendorUpdateNote: app.vendorResponseNotes ?? null,
    reviewedByUid: app.reviewerUid ?? null,
    reviewedAt: app.reviewedAt ? app.reviewedAt.toISOString() : null,
    socialLinks: normalizedSocialLinks,
    socialCompliance: {
      ...compliance,
      legacyCategory: legacy.category,
    },
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
  };
}

adminControlCentreRouter.get(
  '/admin/vendor-applications',
  requireAdminSection('verifications', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const q = String(req.query.q || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim();
      const operatingModelFilter = String(req.query.operatingModel || '').trim();
      const countryFilter = String(req.query.country || '').trim().toLowerCase();
      const [appRows, manualRows, docRows] = await Promise.all([
        db.select().from(vendorApplications).orderBy(desc(vendorApplications.updatedAt)),
        db.select().from(manualVerificationRecords).orderBy(desc(manualVerificationRecords.createdAt)),
        db.select().from(vendorKycDocuments).orderBy(desc(vendorKycDocuments.createdAt)),
      ]);

      const legacySocialAudit = {
        total: appRows.length,
        compliantTwoDistinct: 0,
        legacySingleAccount: 0,
        legacyDuplicatePlatform: 0,
        legacyNoAccounts: 0,
        approvedLegacyNonCompliant: 0,
      };
      for (const app of appRows) {
        const cls = classifyLegacySocialRecord(
          app.socialLinks as any,
          app.internalInstagramPrimary,
          app.internalInstagramSecondary
        );
        if (cls.category === 'compliant_two_distinct') legacySocialAudit.compliantTwoDistinct += 1;
        else if (cls.category === 'legacy_single_account') legacySocialAudit.legacySingleAccount += 1;
        else if (cls.category === 'legacy_duplicate_platform') legacySocialAudit.legacyDuplicatePlatform += 1;
        else legacySocialAudit.legacyNoAccounts += 1;
        if (app.status === 'approved' && cls.category !== 'compliant_two_distinct') {
          legacySocialAudit.approvedLegacyNonCompliant += 1;
        }
      }

      const filtered = appRows.filter((app) => {
        if (statusFilter && app.status !== statusFilter) return false;
        if (operatingModelFilter && app.operatingModel !== operatingModelFilter) return false;
        if (countryFilter && !String(app.country || 'nigeria').toLowerCase().includes(countryFilter)) return false;
        if (q) {
          const hay = `${app.registeredBusinessName} ${app.storeName} ${app.cacNumber} ${app.businessEmail} ${app.applicantLegalName} ${app.businessState} ${app.country || ''} ${app.operatingModel || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      res.json({
        ok: true,
        legacySocialAudit,
        applications: filtered.map((app) => {
          const checks = manualRows.filter(
            (m) => m.applicationId === app.id || (app.vendorId && m.vendorId === app.vendorId)
          );
          const latestCacCheck = checks.find((m) => m.verificationType === 'cac_manual') || null;
          const latestSocialCheck = checks.find((m) => m.verificationType === 'social_manual') || null;
          const docs = app.vendorId ? docRows.filter((d) => d.vendorId === app.vendorId) : [];
          return {
            ...serializeAdminVendorApplication(app),
            socialLinks: undefined, // Retrieved in single-application audited detail view
            internalInstagramPrimary: undefined, // Private onboarding handle: dossier detail only
            internalInstagramSecondary: undefined,
            internalInstagramHandlesCount:
              (app.internalInstagramPrimary ? 1 : 0) + (app.internalInstagramSecondary ? 1 : 0),
            socialLinksCount: Array.isArray(app.socialLinks) ? app.socialLinks.length : 0,
            documentsCount: docs.length,
            latestCacResult: latestCacCheck?.result || 'pending',
            latestSocialResult: latestSocialCheck?.result || 'pending',
          };
        }),
      });
    } catch (err) {
      console.error('List vendor applications error:', err);
      res.status(500).json({ error: 'Unable to load vendor application queue.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/vendor-applications/:id',
  requireAdminSection('verifications', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const appRows = await db
        .select()
        .from(vendorApplications)
        .where(eq(vendorApplications.id, req.params.id))
        .limit(1);
      const app = appRows[0];
      if (!app) {
        res.status(404).json({ error: 'Vendor application not found.' });
        return;
      }

      const targetVendorId = app.vendorId;
      const [manualRows, docRows, events] = await Promise.all([
        db
          .select()
          .from(manualVerificationRecords)
          .where(eq(manualVerificationRecords.applicationId, app.id))
          .orderBy(desc(manualVerificationRecords.createdAt)),
        targetVendorId
          ? db
              .select()
              .from(vendorKycDocuments)
              .where(eq(vendorKycDocuments.vendorId, targetVendorId))
              .orderBy(desc(vendorKycDocuments.createdAt))
          : Promise.resolve([]),
        targetVendorId
          ? db
              .select()
              .from(vendorVerificationEvents)
              .where(eq(vendorVerificationEvents.vendorId, targetVendorId))
              .orderBy(desc(vendorVerificationEvents.createdAt))
          : Promise.resolve([]),
      ]);

      res.json({
        ok: true,
        application: serializeAdminVendorApplication(app),
        manualRecords: manualRows.map((m) => ({
          ...m,
          checkType: m.verificationType,
          createdAt: m.createdAt.toISOString(),
        })),
        documents: docRows.map((d) => ({
          ...d,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        })),
        verificationEvents: events.map((e) => ({
          ...e,
          createdAt: e.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Vendor application detail error:', err);
      res.status(500).json({ error: 'Unable to load vendor application dossier.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/vendor-applications/:id/manual-cac',
  requireAdminSection('verifications', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (!canApproveVendorApplications(staff) && !hasStaffPermission(staff, 'vendor_marketplace', 'manage')) {
        res.status(403).json({ error: 'Forbidden: Vendor verification manage permission required.' });
        return;
      }

      const schema = z.object({
        verificationSource: z.string().min(4).max(200).default('CAC Public Search Portal (https://search.cac.gov.ng/)'),
        result: z.enum(['matched', 'discrepancy', 'not_found', 'pending']),
        checklist: z.record(z.string(), z.boolean()).default({}),
        discrepancies: z.string().max(600).optional(),
        notes: z.string().min(4).max(1000),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide manual CAC verification checklist & notes.' });
        return;
      }

      const appRows = await db
        .select()
        .from(vendorApplications)
        .where(eq(vendorApplications.id, req.params.id))
        .limit(1);
      const app = appRows[0];
      if (!app) {
        res.status(404).json({ error: 'Vendor application not found.' });
        return;
      }

      const recordId = `mvr-cac-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
      const combinedNotes = parsed.data.discrepancies
        ? `${parsed.data.notes}\nDiscrepancies: ${parsed.data.discrepancies}`
        : parsed.data.notes;
      const [inserted] = await db
        .insert(manualVerificationRecords)
        .values({
          id: recordId,
          applicationId: app.id,
          vendorId: app.vendorId,
          userUid: app.userUid,
          verificationType: 'cac_manual',
          verificationSource: parsed.data.verificationSource,
          result: parsed.data.result,
          checklist: parsed.data.checklist,
          notes: combinedNotes,
          reviewerUid: req.auth!.user.uid,
          isDemo: app.isDemo,
        })
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: 'vendor_manual_cac_checked',
        targetType: 'vendor_application',
        targetId: app.id,
        afterState: { result: parsed.data.result, verificationSource: parsed.data.verificationSource },
        reason: parsed.data.notes,
      });

      res.status(201).json({
        ok: true,
        record: { ...inserted, checkType: inserted.verificationType, createdAt: inserted.createdAt.toISOString() },
      });
    } catch (err) {
      console.error('Manual CAC review error:', err);
      res.status(500).json({ error: 'Unable to save manual CAC verification check.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/vendor-applications/:id/manual-social',
  requireAdminSection('verifications', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (!canApproveVendorApplications(staff) && !hasStaffPermission(staff, 'vendor_marketplace', 'manage')) {
        res.status(403).json({ error: 'Forbidden: Vendor verification manage permission required.' });
        return;
      }

      const schema = z.object({
        result: z.enum(['verified', 'discrepancy', 'needs_info', 'pending']).optional(),
        checklist: z.record(z.string(), z.boolean()).default({}),
        discrepancies: z.string().max(600).optional(),
        notes: z.string().max(1000).optional().default(''),
        accountReviews: z
          .array(
            z.object({
              id: z.string().max(120).optional(),
              platform: z.string().min(1).max(60),
              url: z.string().max(300).optional(),
              status: z.enum(['pending', 'verified', 'unable_to_verify']),
              note: z.string().max(600).optional(),
            })
          )
          .max(10)
          .optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide valid social verification review details.' });
        return;
      }

      if (!parsed.data.accountReviews?.length && (!parsed.data.notes || parsed.data.notes.trim().length < 4)) {
        res.status(400).json({ error: 'Provide either per-account reviews or review notes (at least 4 characters).' });
        return;
      }

      const appRows = await db
        .select()
        .from(vendorApplications)
        .where(eq(vendorApplications.id, req.params.id))
        .limit(1);
      const app = appRows[0];
      if (!app) {
        res.status(404).json({ error: 'Vendor application not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const reviewerUid = req.auth!.user.uid;
      let updatedLinks: Array<Record<string, any>> = Array.isArray(app.socialLinks)
        ? (app.socialLinks as Array<Record<string, any>>).map((l, idx) => ({
            ...l,
            id: l.id || `soc-legacy-${idx + 1}`,
          }))
        : [];

      if (parsed.data.accountReviews && parsed.data.accountReviews.length > 0) {
        updatedLinks = updatedLinks.map((existingLink) => {
          const existingNormPlatform = normalizeSocialPlatformName(existingLink.platform) || String(existingLink.platform || '');
          const match = parsed.data.accountReviews!.find((rev) => {
            if (rev.id && existingLink.id && rev.id === existingLink.id) return true;
            if (rev.url && existingLink.url && rev.url.toLowerCase() === String(existingLink.url).toLowerCase()) return true;
            const revNormPlatform = normalizeSocialPlatformName(rev.platform) || rev.platform;
            return revNormPlatform.toLowerCase() === existingNormPlatform.toLowerCase();
          });
          if (!match) return existingLink;
          return {
            ...existingLink,
            verificationStatus: match.status,
            verifiedStatus: match.status,
            verified: match.status === 'verified',
            verifiedByUid: reviewerUid,
            verifiedAt: nowIso,
            reviewNote: (match.note || '').trim() || existingLink.reviewNote || null,
          };
        });
      } else {
        const linkStatus =
          parsed.data.result === 'verified'
            ? 'verified'
            : parsed.data.result === 'discrepancy'
            ? 'unable_to_verify'
            : 'pending';
        updatedLinks = updatedLinks.map((l) => ({
          ...l,
          verificationStatus: linkStatus,
          verifiedStatus: linkStatus,
          verified: linkStatus === 'verified',
          verifiedByUid: reviewerUid,
          verifiedAt: nowIso,
          reviewNote: parsed.data.notes?.trim() || l.reviewNote || null,
        }));
      }

      const compliance = evaluateApplicationSocialCompliance(updatedLinks);
      const legacy = classifyLegacySocialRecord(
        updatedLinks,
        app.internalInstagramPrimary,
        app.internalInstagramSecondary
      );
      const derivedOverallResult = parsed.data.accountReviews?.length
        ? compliance.canApprove
          ? 'verified'
          : compliance.unableToVerifyCount > 0
          ? 'discrepancy'
          : 'pending'
        : parsed.data.result || 'pending';

      await db
        .update(vendorApplications)
        .set({
          socialLinks: updatedLinks as Array<{ platform: string; url: string; handle?: string }>,
          updatedAt: new Date(),
        })
        .where(eq(vendorApplications.id, app.id));

      if (app.vendorId) {
        await upsertVendorSocialVerifications(
          app.vendorId,
          updatedLinks.map((l) => ({
            platform: l.platform,
            url: l.url,
            handle: l.handle,
            verified: l.verificationStatus === 'verified',
            verificationStatus: l.verificationStatus,
            verifiedByUid: reviewerUid,
            verifiedAt: nowIso,
            notes: l.reviewNote || (l.verificationStatus === 'unable_to_verify' ? '[status:unable_to_verify]' : undefined),
          }))
        );
        const stateSnap = await loadFullMarketplaceState();
        const linkedVendor = stateSnap.vendors.find((v) => v.id === app.vendorId);
        if (linkedVendor) {
          await upsertVendorRecord({
            ...linkedVendor,
            socialLinks: updatedLinks as any,
            socialVerificationStatus: compliance.canApprove
              ? 'Approved'
              : compliance.unableToVerifyCount > 0
              ? 'Needs Info'
              : 'Under Review',
          });
        }
      }

      const summaryNote =
        parsed.data.notes?.trim() ||
        `Per-account social verification updated (${compliance.verifiedDistinctCount}/2 verified).`;
      const recordId = `mvr-soc-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
      const combinedNotes = parsed.data.discrepancies
        ? `${summaryNote}\nDiscrepancies: ${parsed.data.discrepancies}`
        : summaryNote;
      const [inserted] = await db
        .insert(manualVerificationRecords)
        .values({
          id: recordId,
          applicationId: app.id,
          vendorId: app.vendorId,
          userUid: app.userUid,
          verificationType: 'social_manual',
          verificationSource: 'Private Business Social Channels Review',
          result: derivedOverallResult,
          checklist: parsed.data.checklist,
          notes: combinedNotes,
          reviewerUid,
          isDemo: app.isDemo,
        })
        .returning();

      await appendImmutableAuditLog({
        actorId: reviewerUid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: 'vendor_manual_social_checked',
        targetType: 'vendor_application',
        targetId: app.id,
        afterState: {
          result: derivedOverallResult,
          verifiedDistinctCount: compliance.verifiedDistinctCount,
          accountStatuses: updatedLinks.map((l) => ({
            platform: l.platform,
            status: l.verificationStatus,
          })),
        },
        reason: summaryNote,
      });

      res.status(201).json({
        ok: true,
        record: { ...inserted, checkType: inserted.verificationType, createdAt: inserted.createdAt.toISOString() },
        socialLinks: updatedLinks,
        socialCompliance: { ...compliance, legacyCategory: legacy.category },
      });
    } catch (err) {
      console.error('Manual social review error:', err);
      res.status(500).json({ error: 'Unable to save manual social verification check.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/vendor-applications/:id/decision',
  requireAdminSection('verifications', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (!canApproveVendorApplications(staff) && !hasStaffPermission(staff, 'vendor_marketplace', 'manage')) {
        res.status(403).json({ error: 'Forbidden: Vendor verification permission required.' });
        return;
      }

      const schema = z.object({
        decision: z.enum([
          'under_review',
          'more_info_required',
          'approved',
          'not_approved',
          'suspended',
          'reopen',
        ]),
        notes: z.string().min(4).max(1000),
        enablePreorder: z.boolean().optional(),
        preorderMaxExposureNaira: z.number().int().min(0).max(500_000_000).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide decision and review notes (4+ chars).' });
        return;
      }

      const isFinalDecision = ['approved', 'not_approved', 'suspended', 'reopen'].includes(parsed.data.decision);
      if (isFinalDecision && !canApproveVendorApplications(staff)) {
        res.status(403).json({
          error: 'Forbidden: Only Vendor Verification Admin or Super Admin may approve, reject, suspend, or reopen applications.',
        });
        return;
      }

      const appRows = await db
        .select()
        .from(vendorApplications)
        .where(eq(vendorApplications.id, req.params.id))
        .limit(1);
      const app = appRows[0];
      if (!app) {
        res.status(404).json({ error: 'Vendor application not found.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const vendor = state.vendors.find((v) => v.id === app.vendorId);

      const nextAppStatus = parsed.data.decision === 'reopen' ? 'under_review' : parsed.data.decision;
      if (nextAppStatus === 'approved') {
        const socialCompliance = evaluateApplicationSocialCompliance(app.socialLinks as any);
        if (!socialCompliance.canApprove) {
          res.status(400).json({
            error:
              socialCompliance.blockerReason ||
              'Approval blocked: both mandatory social media accounts on different platforms must be verified first.',
          });
          return;
        }
      }
      if (
        nextAppStatus === 'approved' &&
        !app.returnPolicy30DayAccepted &&
        !vendor?.returnPolicy30DayAccepted
      ) {
        res.status(400).json({
          error:
            'Vendor must confirm UrPlug’s mandatory 30-day return policy and additional warranty terms before approval.',
        });
        return;
      }

      const now = new Date();
      const [updatedApp] = await db
        .update(vendorApplications)
        .set({
          status: nextAppStatus,
          reviewOutcome: parsed.data.decision,
          reviewNotes: parsed.data.notes,
          reviewerUid: req.auth!.user.uid,
          reviewedAt: now,
          ...(nextAppStatus === 'approved' ? { approvedAt: now } : {}),
          updatedAt: now,
        })
        .where(eq(vendorApplications.id, app.id))
        .returning();

      const nextVendorVerStatus: VendorStorefront['verificationStatus'] =
        nextAppStatus === 'approved'
          ? 'Approved'
          : nextAppStatus === 'not_approved' || nextAppStatus === 'suspended'
          ? 'Rejected'
          : nextAppStatus === 'more_info_required'
          ? 'Needs Info'
          : 'Under Review';

      const nextCacStatus =
        nextAppStatus === 'approved'
          ? 'approved'
          : nextAppStatus === 'not_approved'
          ? 'rejected'
          : nextAppStatus === 'more_info_required'
          ? 'needs_info'
          : 'under_review';

      if (vendor) {
        const updatedVendor: VendorStorefront = {
          ...vendor,
          name: app.storeName || vendor.name,
          legalName: app.registeredBusinessName || vendor.legalName,
          cacNumber: app.cacNumber || vendor.cacNumber,
          cacStatus: nextCacStatus,
          cacVerifiedAt: nextAppStatus === 'approved' ? now.toISOString() : vendor.cacVerifiedAt ?? null,
          verificationStatus: nextVendorVerStatus,
          verificationBadge: nextAppStatus === 'approved',
          isSuspended: nextAppStatus === 'suspended',
          lastVerificationNotes: parsed.data.notes,
          returnPolicy30DayAccepted: Boolean(app.returnPolicy30DayAccepted || vendor.returnPolicy30DayAccepted),
          returnPolicyConfirmedAt:
            vendor.returnPolicyConfirmedAt ||
            vendor.returnPolicyAcceptedAt ||
            (app.returnPolicy30DayAccepted && app.updatedAt ? app.updatedAt.toISOString() : null),
          returnPolicyAcceptedAt:
            vendor.returnPolicyAcceptedAt ||
            vendor.returnPolicyConfirmedAt ||
            (app.returnPolicy30DayAccepted && app.updatedAt ? app.updatedAt.toISOString() : null),
          additionalWarrantyMonths: ((app.additionalWarrantyMonths ?? vendor.additionalWarrantyMonths ?? 3) as 0 | 3 | 6 | 12),
          warrantyCoverage: app.warrantyCoverage || vendor.warrantyCoverage,
          warrantyExclusions: app.warrantyExclusions || vendor.warrantyExclusions,
          warrantyClaimProcess: vendor.warrantyClaimProcess,
          warrantyCommitmentConfirmed: Boolean(app.warrantyCommitmentConfirmed || vendor.warrantyCommitmentConfirmed),
          socialVerificationStatus:
            nextAppStatus === 'approved'
              ? 'Approved'
              : nextAppStatus === 'more_info_required'
              ? 'Needs Info'
              : nextAppStatus === 'not_approved' || nextAppStatus === 'suspended'
              ? 'Rejected'
              : 'Under Review',
        };
        await upsertVendorRecord(updatedVendor);

        // Sync operating model & optional unified preorder capability approval in the same review decision
        const canEnablePreorder =
          nextAppStatus === 'approved' &&
          parsed.data.enablePreorder === true &&
          (app.operatingModel === 'preorder_sourcing' || app.operatingModel === 'hybrid');
        await db
          .update(vendorsTable)
          .set({
            operatingModel: app.operatingModel || 'available_for_delivery',
            country: app.country || 'Nigeria',
            jurisdictionType:
              String(app.country || 'Nigeria').trim().toLowerCase() === 'nigeria'
                ? 'local_nigeria'
                : 'international',
            sourcingRegions: Array.isArray(app.sourcingRegions) ? app.sourcingRegions : [],
            nigerianPartnerName: app.nigerianPartnerName || null,
            ...(nextAppStatus === 'approved' && parsed.data.enablePreorder !== undefined
              ? {
                  preorderEnabled: canEnablePreorder,
                  ...(canEnablePreorder
                    ? {
                        preorderApprovedAt: now,
                        preorderApprovedByUid: req.auth!.user.uid,
                        preorderMaxExposureNaira: parsed.data.preorderMaxExposureNaira ?? 5_000_000,
                      }
                    : {}),
                }
              : {}),
            updatedAt: now,
          })
          .where(eq(vendorsTable.id, vendor.id));

        const { emitRealtimeEvent } = await import('../realtimeHub.ts');
        emitRealtimeEvent({
          eventType: 'verification.updated',
          adminStaff: true,
          vendorIds: [vendor.id],
          recipientUids: app.userUid ? [app.userUid] : [],
          payload: {
            applicationId: app.id,
            vendorId: vendor.id,
            status: nextAppStatus,
            operatingModel: app.operatingModel || 'available_for_delivery',
            preorderEnabled: canEnablePreorder,
          },
        });

        for (const l of state.listings.filter((item) => item.sellerId === vendor.id)) {
          await upsertListingRecord({
            ...l,
            sellerVerified: nextAppStatus === 'approved',
          });
        }
      }

      if (nextAppStatus === 'approved') {
        await db
          .update(users)
          .set({ role: 'seller_approved', isSuspended: false, restrictionStatus: 'active', updatedAt: now })
          .where(eq(users.uid, app.userUid));
      } else if (nextAppStatus === 'suspended') {
        await db
          .update(users)
          .set({ isSuspended: true, restrictionStatus: 'suspended', restrictionReason: parsed.data.notes, updatedAt: now })
          .where(eq(users.uid, app.userUid));
        await revokeAllUserSessions(app.userUid);
      } else if (parsed.data.decision === 'reopen' || nextAppStatus === 'under_review' || nextAppStatus === 'more_info_required') {
        await db
          .update(users)
          .set({ role: 'seller_pending', isSuspended: false, restrictionStatus: 'active', updatedAt: now })
          .where(eq(users.uid, app.userUid));
      }

      if (app.vendorId) {
        await recordVendorVerificationEvent({
          vendorId: app.vendorId,
          eventType: `application_${nextAppStatus}`,
          decision: nextVendorVerStatus,
          actorUid: req.auth!.user.uid,
          notes: parsed.data.notes,
          metadata: { applicationId: app.id, decision: parsed.data.decision },
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: `vendor_application_${nextAppStatus}`,
        targetType: 'vendor_application',
        targetId: app.id,
        beforeState: { status: app.status },
        afterState: { status: nextAppStatus, vendorStatus: nextVendorVerStatus },
        reason: parsed.data.notes,
      });

      await insertNotificationIdempotent({
        recipientUid: app.userUid,
        recipientRole: 'vendor',
        title:
          nextAppStatus === 'approved'
            ? 'Vendor Application Approved'
            : nextAppStatus === 'more_info_required'
            ? 'More Information Required for Your Application'
            : `Vendor Application Update: ${nextAppStatus.replace(/_/g, ' ')}`,
        message:
          nextAppStatus === 'approved'
            ? `Your UrPlug vendor application for ${app.storeName} is approved! You can now publish listings.`
            : parsed.data.notes,
        type: 'verification',
        category: 'verification',
        vendorId: app.vendorId || undefined,
        actionLabel: nextAppStatus === 'approved' ? 'Open Seller Dashboard' : 'View Application Status',
        dedupKey: `vapp-dec-${app.id}-${nextAppStatus}-${Date.now()}`,
      });

      res.json({
        ok: true,
        application: serializeAdminVendorApplication(updatedApp),
      });
    } catch (err) {
      console.error('Vendor application decision error:', err);
      res.status(500).json({ error: 'Unable to record vendor application decision.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/verifications',
  requireAdminSection('verifications', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const staff = req.auth!.staffProfile;
      const allowMaskedNin = canViewMaskedNin(staff);
      const allowRevealNin = canRevealSensitiveNin(staff);

      const [state, docs, userRows, attempts] = await Promise.all([
        loadFullMarketplaceState(),
        db.select().from(vendorKycDocuments).orderBy(desc(vendorKycDocuments.createdAt)),
        db.select().from(users).orderBy(desc(users.updatedAt)),
        db
          .select()
          .from(identityVerificationAttempts)
          .orderBy(desc(identityVerificationAttempts.createdAt))
          .limit(60),
      ]);

      const vendorCacQueue = state.vendors.map((v) => ({
        ...sanitizeVendorSensitiveFields(v, false),
        documents: docs
          .filter((d) => d.vendorId === v.id)
          .map((d) => ({
            id: d.id,
            docType: d.docType,
            fileAttachmentId: d.fileAttachmentId,
            fileName: d.fileName,
            reviewStatus: d.reviewStatus,
            reviewNotes: d.reviewNotes,
            createdAt: d.createdAt.toISOString(),
          })),
      }));

      const customerNinQueue = allowMaskedNin
        ? userRows
            .filter((u) => u.role !== 'admin')
            .map((u) =>
              sanitizeCustomerForAdmin(u, false, {
                includeContactDetails: false,
                includeNinSummary: true,
              })
            )
        : [];

      res.json({
        ok: true,
        canViewMaskedNin: allowMaskedNin,
        canRevealSensitiveNin: allowRevealNin,
        vendorCacQueue,
        customerNinQueue,
        recentAttempts: attempts.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Verifications queue error:', err);
      res.status(500).json({ error: 'Unable to load verifications queue.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/verifications/sensitive-reveal',
  requireAdminSection('verifications', 'view'),
  async (req, res) => {
    try {
      const staff = req.auth!.staffProfile;
      if (!assertNotReadOnlyAuditor(staff, res)) return;
      if (!canRevealSensitiveNin(staff)) {
        res.status(403).json({
          error: 'Forbidden: Only Identity Verification Officer or Super Admin may reveal decrypted NIN details.',
        });
        return;
      }

      const schema = z.object({
        uid: z.string().min(2).max(120),
        reason: z.string().min(10).max(500),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: 'Provide target user uid and a detailed compliance justification (at least 10 characters).',
        });
        return;
      }

      const rows = await db
        .select()
        .from(users)
        .where(eq(users.uid, parsed.data.uid))
        .limit(1);
      const targetUser = rows[0];
      if (!targetUser) {
        res.status(404).json({ error: 'Customer or vendor user not found.' });
        return;
      }

      const decryptedNin = decryptNinValue(targetUser.ninEncrypted);
      const outcome = decryptedNin ? 'revealed_encrypted_record' : 'masked_only_no_encrypted_payload';

      await db.insert(sensitiveDataAccessLogs).values({
        actorUid: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        targetType: 'customer_nin_reveal',
        targetId: targetUser.uid,
        reason: parsed.data.reason,
        outcome,
        fieldsAccessed: decryptedNin
          ? ['ninDecrypted', 'ninVerifiedName', 'ninLast4']
          : ['ninMasked', 'ninVerifiedName'],
        sessionMeta: { rolePreset: inferRolePresetFromProfile(staff) },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: 'sensitive_nin_revealed',
        targetType: 'user',
        targetId: targetUser.uid,
        afterState: { outcome, ninMasked: maskNinLast4(targetUser.ninLast4) },
        reason: parsed.data.reason,
      });

      res.json({
        ok: true,
        uid: targetUser.uid,
        name: targetUser.name,
        ninMasked: maskNinLast4(targetUser.ninLast4),
        ninValue: decryptedNin,
        ninVerifiedName: targetUser.ninVerifiedName || null,
        ninStatus: targetUser.ninStatus,
        retentionExpiresAt: targetUser.ninRetentionExpiresAt
          ? targetUser.ninRetentionExpiresAt.toISOString()
          : null,
        outcome,
        auditedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Sensitive NIN reveal error:', err);
      res.status(500).json({ error: 'Unable to process audited sensitive NIN reveal.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/verifications/vendors/:id/cac-decision',
  requireAdminSection('verifications', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (!isSuperAdminOrOwner(staff) && !hasStaffPermission(staff, 'vendor_marketplace', 'manage')) {
        res.status(403).json({ error: 'Forbidden: vendor_marketplace:manage permission required.' });
        return;
      }

      const schema = z.object({
        decision: z.enum(['approved', 'needs_info', 'rejected']),
        notes: z.string().min(4).max(600),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide valid decision and notes (4+ chars).' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const vendor = state.vendors.find((v) => v.id === req.params.id);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      if (parsed.data.decision === 'approved') {
        const cacNum = String(vendor.cacNumber || '').trim();
        if (vendor.businessType === 'individual' || cacNum.length < 6) {
          res.status(400).json({
            error: 'CAC-only business policy: Vendor must submit a valid registered business CAC number before approval.',
          });
          return;
        }
      }

      const repVerified =
        vendor.repNinStatus === 'verified' && vendor.repLivenessStatus === 'passed';
      const fullyApproved = parsed.data.decision === 'approved' && repVerified;

      const statusLabel: VendorStorefront['verificationStatus'] =
        fullyApproved
          ? 'Approved'
          : parsed.data.decision === 'approved'
          ? 'Under Review'
          : parsed.data.decision === 'rejected'
          ? 'Rejected'
          : 'Needs Info';

      const updatedVendor: VendorStorefront = {
        ...vendor,
        businessType: 'registered_business',
        cacStatus: parsed.data.decision,
        cacVerifiedAt: parsed.data.decision === 'approved' ? new Date().toISOString() : vendor.cacVerifiedAt ?? null,
        lastVerificationNotes:
          parsed.data.decision === 'approved' && !repVerified
            ? `${parsed.data.notes} (CAC approved — awaiting representative NIN + live camera liveness before store activation)`
            : parsed.data.notes,
        verificationStatus: statusLabel,
        verificationBadge: fullyApproved,
        identityVerificationStatus: statusLabel,
        verificationReview: {
          reviewedBy: req.auth!.user.name,
          reviewedAt: new Date().toISOString(),
          notes: parsed.data.notes,
          decision: parsed.data.decision === 'approved' ? 'Approved' : parsed.data.decision === 'rejected' ? 'Rejected' : 'Needs Info',
        },
      };

      await upsertVendorRecord(updatedVendor);
      await db
        .update(vendorKycDocuments)
        .set({
          reviewStatus: parsed.data.decision,
          reviewedByUid: req.auth!.user.uid,
          reviewNotes: parsed.data.notes,
          updatedAt: new Date(),
        })
        .where(eq(vendorKycDocuments.vendorId, vendor.id));

      for (const l of state.listings.filter((item) => item.sellerId === vendor.id)) {
        await upsertListingRecord({
          ...l,
          sellerVerified: fullyApproved,
        });
      }

      await recordVendorVerificationEvent({
        vendorId: vendor.id,
        eventType: 'cac_verification_decision',
        decision: statusLabel,
        actorUid: req.auth!.user.uid,
        notes: parsed.data.notes,
        metadata: {
          cacStatus: parsed.data.decision,
          cacNumber: vendor.cacNumber,
          repNinStatus: vendor.repNinStatus,
          repLivenessStatus: vendor.repLivenessStatus,
          fullyApproved,
        },
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: `vendor_cac_${parsed.data.decision}`,
        targetType: 'vendor',
        targetId: vendor.id,
        beforeState: { cacStatus: vendor.cacStatus, verificationStatus: vendor.verificationStatus },
        afterState: { cacStatus: parsed.data.decision, verificationStatus: statusLabel, fullyApproved },
        reason: parsed.data.notes,
      });

      const dbRow = await db
        .select({ ownerUid: vendorsTable.ownerUid })
        .from(vendorsTable)
        .where(eq(vendorsTable.id, vendor.id))
        .limit(1);
      const notifyUid =
        dbRow[0]?.ownerUid ||
        (vendor.id === 'vendor-1'
          ? 'vendor-prime-uid'
          : vendor.id === 'vendor-pending'
          ? 'vendor-pending-uid'
          : vendor.id);

      await insertNotificationIdempotent({
        recipientUid: notifyUid,
        recipientRole: 'vendor',
        title: fullyApproved
          ? 'Store Verification Approved'
          : `CAC Verification Decision: ${parsed.data.decision.toUpperCase()}`,
        message: fullyApproved
          ? `Your CAC registration (${vendor.cacNumber}) and representative identity checks are approved. Your store listings can now go live.`
          : parsed.data.decision === 'approved'
          ? `Your CAC registration (${vendor.cacNumber}) is approved. Complete Representative NIN & Live Camera Liveness in Onboarding to unlock listing publication.`
          : `Compliance review note: ${parsed.data.notes}`,
        type: 'verification',
        category: 'verification',
        vendorId: vendor.id,
        actionLabel: 'Open Onboarding',
        dedupKey: `cac-dec-${vendor.id}-${parsed.data.decision}-${Date.now()}`,
      });

      res.json({
        ok: true,
        vendor: sanitizeVendorSensitiveFields(updatedVendor, false),
      });
    } catch (err) {
      console.error('CAC decision error:', err);
      res.status(500).json({ error: 'Unable to record CAC verification decision.' });
    }
  }
);

// ========== 5. CATALOGUE & ORDERS ==========

adminControlCentreRouter.get(
  '/admin/listings',
  requireAdminSection('catalogue', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const q = String(req.query.q || '').trim().toLowerCase();
      const status = String(req.query.status || '').trim();
      const vendorId = String(req.query.vendorId || '').trim();
      const [state, auditRows] = await Promise.all([
        loadFullMarketplaceState(),
        db
          .select()
          .from(immutableAuditLogs)
          .where(eq(immutableAuditLogs.targetType, 'listing'))
          .orderBy(desc(immutableAuditLogs.createdAt))
          .limit(200),
      ]);

      const auditByListing = new Map<string, Array<{
        id: number;
        action: string;
        actorId: string;
        actorRole: string;
        reason: string;
        beforeState: Record<string, unknown> | null;
        afterState: Record<string, unknown> | null;
        createdAt: string;
      }>>();
      for (const row of auditRows) {
        const list = auditByListing.get(row.targetId) || [];
        if (list.length < 10) {
          list.push({
            id: row.id,
            action: row.action,
            actorId: row.actorId,
            actorRole: row.actorRole,
            reason: row.reason,
            beforeState: row.beforeState,
            afterState: row.afterState,
            createdAt: row.createdAt.toISOString(),
          });
          auditByListing.set(row.targetId, list);
        }
      }

      const filtered = state.listings.filter((l) => {
        if (status && l.status !== status) return false;
        if (vendorId && l.sellerId !== vendorId) return false;
        if (q) {
          const hay = `${l.title} ${l.brand} ${l.sellerName} ${l.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      res.json({
        ok: true,
        ...paginateSlice(
          filtered.map((l) => ({
            ...sanitizeListingForPublic(l, false),
            recentInventoryAuditLogs: auditByListing.get(l.id) || [],
          })),
          page,
          pageSize
        ),
      });
    } catch (err) {
      console.error('Admin listings error:', err);
      res.status(500).json({ error: 'Unable to load admin catalogue.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/orders',
  requireAdminSection('orders', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const q = String(req.query.q || '').trim().toLowerCase();
      const status = String(req.query.status || '').trim();
      const vendorId = String(req.query.vendorId || '').trim();
      const state = await loadFullMarketplaceState();

      const filtered = state.orders.filter((o) => {
        if (status && o.fulfillmentStatus !== status) return false;
        if (vendorId && o.vendorId !== vendorId) return false;
        if (q) {
          const hay = `${o.orderNumber} ${o.buyerName} ${o.vendorName || ''} ${o.listing?.title || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      res.json({ ok: true, ...paginateSlice(filtered, page, pageSize) });
    } catch (err) {
      console.error('Admin orders error:', err);
      res.status(500).json({ error: 'Unable to load admin orders.' });
    }
  }
);

// ========== 6. DISPUTES & WARRANTY CLAIMS ==========

adminControlCentreRouter.get(
  '/admin/disputes',
  requireAdminSection('disputes', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const status = String(req.query.status || '').trim();
      const state = await loadFullMarketplaceState();
      const filtered = state.disputes.filter((d) => (!status ? true : d.status === status));
      res.json({ ok: true, ...paginateSlice(filtered, page, pageSize) });
    } catch (err) {
      console.error('Admin disputes error:', err);
      res.status(500).json({ error: 'Unable to load disputes queue.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/warranty-claims',
  requireAdminSection('disputes', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const status = String(req.query.status || '').trim();
      const state = await loadFullMarketplaceState();
      const filtered = (state.warrantyClaims || []).filter((w) => (!status ? true : w.status === status));
      res.json({ ok: true, ...paginateSlice(filtered, page, pageSize) });
    } catch (err) {
      console.error('Admin warranty claims error:', err);
      res.status(500).json({ error: 'Unable to load warranty claims queue.' });
    }
  }
);

// ========== 7. REVIEWS MODERATION ==========

adminControlCentreRouter.get(
  '/admin/reviews',
  requireAdminSection('reviews', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const rows = await db
        .select()
        .from(vendorReviews)
        .orderBy(desc(vendorReviews.createdAt));

      const state = await loadFullMarketplaceState();
      const enriched = rows.map((r) => {
        const vendor = state.vendors.find((v) => v.id === r.vendorId);
        return {
          ...r,
          vendorName: vendor?.name || r.vendorId,
          createdAt: r.createdAt.toISOString(),
        };
      });
      res.json({ ok: true, ...paginateSlice(enriched, page, pageSize) });
    } catch (err) {
      console.error('Admin reviews error:', err);
      res.status(500).json({ error: 'Unable to load reviews.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/reviews/:id/moderate',
  requireAdminSection('reviews', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        action: z.enum(['approve', 'flag', 'remove']),
        reason: z.string().min(4).max(400),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide moderation action and reason (4+ chars).' });
        return;
      }

      const rows = await db
        .select()
        .from(vendorReviews)
        .where(eq(vendorReviews.id, req.params.id))
        .limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      if (parsed.data.action === 'remove') {
        await db.delete(vendorReviews).where(eq(vendorReviews.id, rows[0].id));
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'support_disputes',
        action: `review_${parsed.data.action}`,
        targetType: 'vendor_review',
        targetId: rows[0].id,
        beforeState: { rating: rows[0].rating, vendorId: rows[0].vendorId },
        afterState: { action: parsed.data.action },
        reason: parsed.data.reason,
      });

      res.json({ ok: true, reviewId: rows[0].id, action: parsed.data.action });
    } catch (err) {
      console.error('Moderate review error:', err);
      res.status(500).json({ error: 'Unable to moderate review.' });
    }
  }
);

// ========== 8. PROMOTIONS & CAMPAIGNS ==========

adminControlCentreRouter.get(
  '/admin/promotions',
  requireAdminSection('promotions', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const [rows, priceHistoryRows, state] = await Promise.all([
        db
          .select()
          .from(promotionsCampaigns)
          .orderBy(desc(promotionsCampaigns.createdAt)),
        db
          .select()
          .from(listingPriceHistory)
          .orderBy(desc(listingPriceHistory.createdAt))
          .limit(200),
        loadFullMarketplaceState(),
      ]);

      const historyByListing = new Map<string, Array<{ previous: number; next: number }>>();
      for (const h of priceHistoryRows) {
        const list = historyByListing.get(h.listingId) || [];
        list.push({ previous: h.previousPriceNaira, next: h.newPriceNaira });
        historyByListing.set(h.listingId, list);
      }

      const enriched = rows.map((p) => {
        const vendor = p.vendorId ? state.vendors.find((v) => v.id === p.vendorId) : null;
        const dto = mapCampaignRowToDto(p, vendor?.name || p.vendorId || 'UrPlug Platform');
        const meta = (p.metadata || {}) as Record<string, unknown>;

        // Detect suspicious pre-promotion price inflation (>25% price hike before promo)
        const inflationAlerts: string[] = [];
        for (const lid of dto.eligibleListingIds) {
          const listing = state.listings.find((l) => l.id === lid);
          const changes = historyByListing.get(lid) || [];
          const spiked = changes.some(
            (c) => c.previous > 0 && (c.next - c.previous) / c.previous >= 0.25
          );
          if (spiked) {
            inflationAlerts.push(`${listing?.title || lid}: +25% recent price increase before campaign`);
          }
        }

        return {
          ...dto,
          featured: Boolean(meta.featured || dto.campaignType === 'black_friday'),
          themeVariant: typeof meta.themeVariant === 'string' ? meta.themeVariant : undefined,
          inflationAlerts,
        };
      });

      const fundingSummary = {
        totalCampaigns: enriched.length,
        activeCount: enriched.filter((c) => c.status === 'active').length,
        blackFridayCount: enriched.filter((c) => c.campaignType === 'black_friday').length,
        starterPackCount: enriched.filter((c) => c.campaignType === 'starter_pack').length,
        vendorFundedCount: enriched.filter((c) => c.fundingSource === 'vendor_funded').length,
        platformFundedCount: enriched.filter((c) => c.fundingSource === 'usedright_funded').length,
        sharedFundedCount: enriched.filter((c) => c.fundingSource === 'shared_funded').length,
        totalBudgetNaira: enriched.reduce((sum, c) => sum + c.budgetNaira, 0),
        totalSpentNaira: enriched.reduce((sum, c) => sum + c.spentNaira, 0),
      };

      res.json({ ok: true, fundingSummary, ...paginateSlice(enriched, page, pageSize) });
    } catch (err) {
      console.error('Admin promotions error:', err);
      res.status(500).json({ error: 'Unable to load promotions campaigns.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/promotions/platform',
  requireAdminSection('promotions', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      const schema = z.object({
        title: z.string().min(3).max(160),
        campaignType: z.enum([
          'black_friday',
          'starter_pack',
          'flash_sale',
          'product_discount',
          'free_delivery',
          'discounted_delivery',
          'combo_deal',
          'buy_more_save_more',
          'cashback',
          'loyalty_seasonal',
        ]),
        discountType: z.enum(['fixed', 'percentage', 'free_delivery', 'cashback', 'free_gift', 'credit']).default('percentage'),
        discountValue: z.number().finite().min(0).max(5_000_000).default(10),
        fundingSource: z.enum(['usedright_funded', 'shared_funded', 'vendor_funded', 'partner_funded']).default('usedright_funded'),
        fundingShares: z
          .object({
            vendorPct: z.number().min(0).max(100),
            platformPct: z.number().min(0).max(100),
            partnerPct: z.number().min(0).max(100).optional(),
          })
          .optional(),
        promoCode: z.string().max(32).nullable().optional(),
        eligibleCategories: z.array(z.string()).max(20).optional().default([]),
        eligibleListingIds: z.array(z.string()).max(100).optional().default([]),
        budgetNaira: z.number().finite().min(0).max(100_000_000).default(1_000_000),
        maxUses: z.number().int().min(0).max(1_000_000).default(500),
        perBuyerLimit: z.number().int().min(1).max(100).default(2),
        termsSummary: z.string().max(500).default('Platform-wide UrPlug promotional campaign.'),
        featured: z.boolean().default(true),
        startsAt: z.string().nullable().optional(),
        endsAt: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid platform campaign payload.' });
        return;
      }

      const d = parsed.data;
      const shares = d.fundingShares || (
        d.fundingSource === 'usedright_funded'
          ? { vendorPct: 0, platformPct: 100 }
          : d.fundingSource === 'shared_funded'
          ? { vendorPct: 50, platformPct: 50 }
          : { vendorPct: 100, platformPct: 0 }
      );

      if (
        (d.fundingSource === 'usedright_funded' || shares.platformPct > 0) &&
        !isSuperAdminOrOwner(staff) &&
        !hasStaffPermission(staff, 'finance_payments', 'approve')
      ) {
        const approval = await createMakerCheckerApproval({
          actionType: 'manual_financial_adjustment',
          department: 'finance_payments',
          targetType: 'promotion_campaign',
          targetId: 'platform_campaign_new',
          makerUid: req.auth!.user.uid,
          makerName: req.auth!.user.name,
          makerRole: staff?.hierarchyRole || 'department_staff',
          amountNaira: Math.round(d.budgetNaira),
          beforeState: null,
          afterState: { ...d, fundingShares: shares },
          reason: `Platform-funded ${d.campaignType} campaign launch (${d.title}) requires Checker approval.`,
        });
        res.status(202).json({
          ok: true,
          queuedForApproval: true,
          approval,
          message: 'Platform-funded campaign queued for Finance/Super Admin Checker approval.',
        });
        return;
      }

      const id = `camp-plat-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
      const [inserted] = await db
        .insert(promotionsCampaigns)
        .values({
          id,
          vendorId: null,
          title: d.title.trim(),
          campaignType: d.campaignType,
          discountType: d.discountType,
          discountValue: Math.round(d.discountValue),
          status: 'active',
          fundingSource: d.fundingSource,
          fundingShares: shares,
          eligibleListingIds: d.eligibleListingIds,
          eligibleCategories: d.eligibleCategories,
          promoCode: d.promoCode ? d.promoCode.trim().toUpperCase().slice(0, 32) : null,
          budgetNaira: Math.round(d.budgetNaira),
          maxUses: d.maxUses,
          perBuyerLimit: d.perBuyerLimit,
          termsSummary: d.termsSummary,
          startsAt: d.startsAt ? new Date(d.startsAt) : null,
          endsAt: d.endsAt ? new Date(d.endsAt) : null,
          metadata: {
            featured: d.featured,
            themeVariant: d.campaignType === 'black_friday' ? 'charcoal' : 'lavender',
            createdByUid: req.auth!.user.uid,
          },
        })
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: 'platform_campaign_launched',
        targetType: 'promotion_campaign',
        targetId: inserted.id,
        afterState: { title: inserted.title, campaignType: inserted.campaignType, fundingSource: inserted.fundingSource },
        reason: d.termsSummary,
      });

      emitRealtimeEvent({
        eventType: 'campaign.updated',
        adminStaff: true,
        broadcastAll: true,
        payload: { campaignId: inserted.id, status: 'active', title: inserted.title },
      });

      res.status(201).json({ ok: true, campaign: mapCampaignRowToDto(inserted, 'UrPlug Platform') });
    } catch (err) {
      console.error('Create platform campaign error:', err);
      res.status(500).json({ error: 'Unable to create platform campaign.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/promotions/:id/override',
  requireAdminSection('promotions', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        action: z.enum(['pause', 'end', 'activate', 'flag', 'feature', 'unfeature']),
        reason: z.string().min(4).max(400),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide override action and reason (4+ chars).' });
        return;
      }

      const rows = await db
        .select()
        .from(promotionsCampaigns)
        .where(eq(promotionsCampaigns.id, req.params.id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Campaign not found.' });
        return;
      }

      const prevMeta = (existing.metadata || {}) as Record<string, unknown>;
      const nextStatus =
        parsed.data.action === 'pause'
          ? 'paused'
          : parsed.data.action === 'end'
          ? 'ended'
          : parsed.data.action === 'flag'
          ? 'flagged'
          : parsed.data.action === 'activate'
          ? 'active'
          : existing.status;

      const nextMeta = {
        ...prevMeta,
        ...(parsed.data.action === 'feature' ? { featured: true } : {}),
        ...(parsed.data.action === 'unfeature' ? { featured: false } : {}),
      };

      const [updated] = await db
        .update(promotionsCampaigns)
        .set({
          status: nextStatus,
          flagReason: parsed.data.action === 'flag' ? parsed.data.reason : parsed.data.action === 'activate' ? null : existing.flagReason,
          metadata: nextMeta,
          updatedAt: new Date(),
        })
        .where(eq(promotionsCampaigns.id, existing.id))
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: `promotion_override_${parsed.data.action}`,
        targetType: 'promotion_campaign',
        targetId: existing.id,
        beforeState: { status: existing.status, featured: Boolean(prevMeta.featured) },
        afterState: { status: updated.status, featured: Boolean(nextMeta.featured) },
        reason: parsed.data.reason,
      });

      emitRealtimeEvent({
        eventType: 'campaign.updated',
        vendorIds: existing.vendorId ? [existing.vendorId] : undefined,
        adminStaff: true,
        broadcastAll: true,
        payload: { campaignId: updated.id, status: updated.status },
      });

      res.json({ ok: true, campaign: mapCampaignRowToDto(updated), featured: Boolean(nextMeta.featured) });
    } catch (err) {
      console.error('Override promotion error:', err);
      res.status(500).json({ error: 'Unable to apply promotion override.' });
    }
  }
);

adminControlCentreRouter.post('/vendor/promotions', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      title: z.string().min(3).max(140),
      campaignType: z.enum([
        'product_discount',
        'flash_sale',
        'black_friday',
        'starter_pack',
        'free_delivery',
        'discounted_delivery',
        'combo_deal',
        'free_gift_accessory',
        'buy_more_save_more',
        'cashback',
        'loyalty_seasonal',
        'referral_reward',
        'discount_blitz',
        'free_accessory',
        'featured_deals',
        'weekend_shopping',
      ]),
      discountType: z.enum(['fixed', 'percentage', 'free_delivery', 'cashback', 'free_gift', 'credit']).default('fixed'),
      discountValue: z.number().int().min(0).max(500_000),
      fundingSource: z.enum(['vendor_funded', 'usedright_funded', 'shared_funded', 'partner_funded']).optional(),
      fundingShares: z
        .object({
          vendorPct: z.number().min(0).max(100),
          platformPct: z.number().min(0).max(100),
          partnerPct: z.number().min(0).max(100).optional(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign details.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorScope) {
      res.status(403).json({ error: 'Forbidden: Verified vendor storefront required.' });
      return;
    }
    const vendor = state.vendors.find((v) => v.id === vendorScope);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor storefront not found.' });
      return;
    }

    const mappedType =
      parsed.data.campaignType === 'discount_blitz'
        ? 'product_discount'
        : parsed.data.campaignType === 'free_accessory'
        ? 'free_gift_accessory'
        : parsed.data.campaignType === 'featured_deals'
        ? 'flash_sale'
        : parsed.data.campaignType === 'weekend_shopping'
        ? 'loyalty_seasonal'
        : parsed.data.campaignType;

    const actorIsStaffAdmin =
      isSuperAdminOrOwner(req.auth!.staffProfile) ||
      hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'approve');

    const created = await createVendorCampaign({
      vendor,
      actorUid: req.auth!.user.uid,
      actorName: req.auth!.user.name,
      actorIsStaffAdmin,
      hasPlatformCoFundingAuth: actorIsStaffAdmin,
      input: {
        title: parsed.data.title,
        campaignType: mappedType,
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue,
        status: 'active',
        fundingSource: parsed.data.fundingSource,
        fundingShares: parsed.data.fundingShares,
      },
    });

    res.status(201).json({ ok: true, id: created.id, status: created.status, campaign: created });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Submit vendor promotion error:', err);
    res.status(500).json({ error: 'Unable to submit promotion campaign.' });
  }
});

adminControlCentreRouter.post(
  '/admin/promotions/:id/moderate',
  requireAdminSection('promotions', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        status: z.enum(['active', 'paused', 'flagged']),
        reason: z.string().min(4).max(400),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide status and compliance reason (4+ chars).' });
        return;
      }

      const existing = await db
        .select()
        .from(promotionsCampaigns)
        .where(eq(promotionsCampaigns.id, req.params.id))
        .limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Promotion campaign not found.' });
        return;
      }

      const nextFlagReason =
        parsed.data.status === 'flagged' || parsed.data.status === 'paused'
          ? parsed.data.reason
          : null;

      await db
        .update(promotionsCampaigns)
        .set({
          status: parsed.data.status,
          flagReason: nextFlagReason,
          updatedAt: new Date(),
        })
        .where(eq(promotionsCampaigns.id, existing[0].id));

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'vendor_marketplace',
        action: `promotion_${parsed.data.status}`,
        targetType: 'promotion_campaign',
        targetId: existing[0].id,
        beforeState: { status: existing[0].status, flagReason: existing[0].flagReason },
        afterState: { status: parsed.data.status, flagReason: nextFlagReason },
        reason: parsed.data.reason,
      });

      if (existing[0].vendorId) {
        const vendorRow = await db
          .select({ ownerUid: vendorsTable.ownerUid })
          .from(vendorsTable)
          .where(eq(vendorsTable.id, existing[0].vendorId))
          .limit(1);
        const vendorOwnerUid =
          vendorRow[0]?.ownerUid ||
          (existing[0].vendorId === 'vendor-1' ? 'vendor-prime-uid' : existing[0].vendorId);
        await insertNotificationIdempotent({
          recipientUid: vendorOwnerUid,
          recipientRole: 'vendor',
          title: `Campaign ${parsed.data.status.toUpperCase()}: ${existing[0].title}`,
          message: `UrPlug Compliance updated campaign status to ${parsed.data.status}: ${parsed.data.reason}`,
          type: 'admin',
          category: 'admin',
          vendorId: existing[0].vendorId,
          actionLabel: 'Review Campaign',
          dedupKey: `camp-mod-${existing[0].id}-${parsed.data.status}-${Date.now()}`,
        });
      }

      emitRealtimeEvent({
        eventType: 'campaign.updated',
        vendorIds: existing[0].vendorId ? [existing[0].vendorId] : undefined,
        adminStaff: true,
        broadcastAll: true,
        payload: {
          campaignId: existing[0].id,
          vendorId: existing[0].vendorId,
          status: parsed.data.status,
          flagReason: nextFlagReason,
        },
      });

      res.json({ ok: true, id: existing[0].id, status: parsed.data.status, flagReason: nextFlagReason });
    } catch (err) {
      console.error('Moderate promotion error:', err);
      res.status(500).json({ error: 'Unable to moderate promotion campaign.' });
    }
  }
);

// ========== 9. FINANCE LEDGER, WEBHOOKS & BACHS RECONCILIATION ==========

adminControlCentreRouter.get(
  '/admin/finance/ledger',
  requireAdminSection('finance', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const includeDemo = req.query.includeDemo === 'true';
      const [accounts, entries, state, reconciliation] = await Promise.all([
        db.select().from(ledgerAccounts),
        includeDemo
          ? db.select().from(ledgerEntries).orderBy(desc(ledgerEntries.createdAt))
          : db
              .select()
              .from(ledgerEntries)
              .where(eq(ledgerEntries.isDemo, false))
              .orderBy(desc(ledgerEntries.createdAt)),
        loadFullMarketplaceState(),
        getDoubleEntryReconciliationStatus(includeDemo),
      ]);

      const pagedEntries = paginateSlice(
        entries.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
        page,
        pageSize
      );
      res.json({
        ok: true,
        includeDemo,
        reconciliation,
        accounts: accounts.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
          updatedAt: a.updatedAt.toISOString(),
        })),
        paymentHolds: includeDemo
          ? state.paymentHolds
          : state.paymentHolds.filter((h) => {
              const ord = state.orders.find((o) => o.id === h.orderId);
              return !ord?.isDemoTransaction;
            }),
        entries: pagedEntries,
      });
    } catch (err) {
      console.error('Admin finance ledger error:', err);
      res.status(500).json({ error: 'Unable to load finance ledger.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/finance/webhooks',
  requireAdminSection('finance', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const events = await db
        .select()
        .from(paymentWebhookEvents)
        .orderBy(desc(paymentWebhookEvents.receivedAt));
      res.json({
        ok: true,
        ...paginateSlice(
          events.map((ev) => ({
            id: ev.id,
            provider: ev.provider,
            eventType: ev.eventType,
            providerEventId: ev.providerEventId,
            reference: ev.reference,
            signatureValid: ev.signatureValid,
            processingStatus: ev.processingStatus,
            errorMessage: ev.errorMessage,
            receivedAt: ev.receivedAt.toISOString(),
            processedAt: ev.processedAt ? ev.processedAt.toISOString() : null,
          })),
          page,
          pageSize
        ),
      });
    } catch (err) {
      console.error('Admin webhooks list error:', err);
      res.status(500).json({ error: 'Unable to load payment webhook logs.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/finance/reconcile/:reference',
  requireAdminSection('finance', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const staff = req.auth!.staffProfile;
      if (!isSuperAdminOrOwner(staff) && !hasStaffPermission(staff, 'finance_payments', 'manage')) {
        res.status(403).json({ error: 'Forbidden: finance_payments:manage capability required.' });
        return;
      }

      const session = await getPaymentSession(req.params.reference);
      if (!session) {
        res.status(404).json({ error: 'Payment session reference not found.' });
        return;
      }

      if (session.isDemoTransaction) {
        res.json({
          ok: true,
          mode: 'demo_isolated',
          reference: session.reference,
          localStatus: session.status,
          reconciled: true,
          message: 'Isolated demo session inspected locally; live Bachs API was not called.',
        });
        return;
      }

      const bachs = inspectBachsConfiguration();
      if (!bachs.usableForCurrentEnvironment) {
        res.status(503).json({ error: bachs.reason || 'Bachs API key not usable for reconciliation.' });
        return;
      }

      let bachsStatus = 'unknown';
      let bachsAmountNaira: number | null = null;
      let bachsCurrency = 'NGN';
      if (session.bachsCheckoutId) {
        const checkout = await retrieveBachsCheckoutSession(session.bachsCheckoutId);
        bachsStatus = String(checkout.payment_status || checkout.status || 'unknown');
        bachsAmountNaira = checkout.amount !== undefined ? Number(checkout.amount) : null;
        bachsCurrency = String(checkout.currency || 'NGN');
      } else if (session.bachsPaymentId) {
        const payment = await retrieveBachsPayment(session.bachsPaymentId);
        bachsStatus = String(payment.status || 'unknown');
        bachsAmountNaira = payment.amount !== undefined ? Number(payment.amount) : null;
        bachsCurrency = String(payment.currency || 'NGN');
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: staff?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'finance_payments',
        action: 'payment_session_reconciled',
        targetType: 'payment_session',
        targetId: session.reference,
        afterState: {
          localStatus: session.status,
          bachsStatus,
          bachsCheckoutId: session.bachsCheckoutId || null,
          bachsPaymentId: session.bachsPaymentId || null,
        },
        reason: 'Manual finance reconciliation check against Bachs.',
      });

      res.json({
        ok: true,
        reference: session.reference,
        localStatus: session.status,
        localAmountNaira: session.amount,
        bachsStatus,
        bachsAmountNaira,
        bachsCurrency,
        bachsCheckoutId: session.bachsCheckoutId || null,
        bachsPaymentId: session.bachsPaymentId || null,
      });
    } catch (err) {
      console.error('Reconcile reference error:', err);
      res.status(500).json({ error: 'Unable to reconcile payment session.' });
    }
  }
);

// ========== 10. ACTIVITY & SENSITIVE DATA ACCESS LOGS ==========

adminControlCentreRouter.get(
  '/admin/activity',
  requireAdminSection('activity', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const department = String(req.query.department || '').trim();

      const [audits, sensLogs, idAttempts] = await Promise.all([
        db.select().from(immutableAuditLogs).orderBy(desc(immutableAuditLogs.createdAt)).limit(300),
        db.select().from(sensitiveDataAccessLogs).orderBy(desc(sensitiveDataAccessLogs.createdAt)).limit(150),
        db
          .select()
          .from(identityVerificationAttempts)
          .orderBy(desc(identityVerificationAttempts.createdAt))
          .limit(100),
      ]);

      const filteredAudits = audits.filter((a) => (!department ? true : a.department === department));

      res.json({
        ok: true,
        auditLogs: paginateSlice(
          filteredAudits.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
          page,
          pageSize
        ),
        sensitiveAccessLogs: sensLogs.map((s) => ({
          ...s,
          createdAt: s.createdAt.toISOString(),
        })),
        verificationAttempts: idAttempts.map((v) => ({
          ...v,
          createdAt: v.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin activity error:', err);
      res.status(500).json({ error: 'Unable to load activity and audit logs.' });
    }
  }
);

// ========== 11. BIRTHDAY NOTIFICATION ENGINE & ADMIN BROADCASTS ==========

adminControlCentreRouter.get(
  '/admin/birthday-engine/summary',
  requireAdminSection('notifications', 'view'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const lagos = getLagosDateParts();
      const [optedInUsers, deliveries, preview, templates, rewardCampaigns] = await Promise.all([
        db
          .select({
            uid: users.uid,
            role: users.role,
            birthDay: users.birthDay,
            birthMonth: users.birthMonth,
            birthdayOptIn: users.birthdayOptIn,
            isDemo: users.isDemo,
          })
          .from(users)
          .where(eq(users.birthdayOptIn, true)),
        db
          .select()
          .from(birthdayCampaignDeliveries)
          .orderBy(desc(birthdayCampaignDeliveries.createdAt))
          .limit(60),
        runDailyBirthdayGreetingSweep({ dryRun: true }),
        listBirthdayTemplates(),
        listBirthdayRewardCampaigns(),
      ]);

      const optedInCustomersCount = optedInUsers.filter(
        (u) => resolveBirthdayRecipientRole(u.role) === 'customer'
      ).length;
      const optedInVendorsCount = optedInUsers.filter(
        (u) => resolveBirthdayRecipientRole(u.role) === 'vendor'
      ).length;

      res.json({
        ok: true,
        lagosDate: lagos.isoDate,
        campaignYear: lagos.year,
        optedInCount: optedInUsers.length,
        optedInCustomersCount,
        optedInVendorsCount,
        matchedTodayCount: preview.matchedCount,
        matchedTodayPreview: preview.matchedRecipientsPreview.map((m) => ({
          uid: m.uid,
          nameMasked: m.name,
          recipientRole: m.recipientRole,
          isDemo: m.isDemo,
        })),
        templates,
        rewardCampaigns,
        recentDeliveries: deliveries.map((d) => ({
          ...d,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Birthday summary error:', err);
      res.status(500).json({ error: 'Unable to load birthday engine summary.' });
    }
  }
);

adminControlCentreRouter.put(
  '/admin/birthday-engine/templates',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        templateKey: z.string().min(3).max(80),
        recipientRole: z.enum(['customer', 'vendor']),
        channel: z.enum(['in_app', 'email', 'sms']),
        subject: z.string().min(3).max(160),
        bodyTemplate: z.string().min(10).max(800),
        isActive: z.boolean().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid birthday template fields.' });
        return;
      }

      const template = await upsertBirthdayTemplate({
        ...parsed.data,
        actorUid: req.auth!.user.uid,
      });
      res.json({ ok: true, template });
    } catch (err) {
      console.error('Birthday template update error:', err);
      res.status(500).json({ error: 'Unable to update birthday template.' });
    }
  }
);

adminControlCentreRouter.put(
  '/admin/birthday-engine/rewards',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        id: z.string().min(3).max(80).optional(),
        title: z.string().min(3).max(140),
        recipientRole: z.enum(['customer', 'vendor']),
        creditAmountNaira: z.number().int().min(0).max(500_000),
        minOrderNaira: z.number().int().min(0).max(5_000_000),
        expiryDays: z.number().int().min(1).max(90),
        isActive: z.boolean(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid birthday reward campaign fields.' });
        return;
      }

      const campaign = await upsertBirthdayRewardCampaign({
        ...parsed.data,
        fundingSource: 'usedright_funded',
        actorUid: req.auth!.user.uid,
      });
      res.json({ ok: true, campaign });
    } catch (err) {
      console.error('Birthday reward campaign update error:', err);
      res.status(500).json({ error: 'Unable to update birthday reward campaign.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/birthday-engine/retry/:deliveryId',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const result = await retryFailedBirthdayDelivery(
        String(req.params.deliveryId || ''),
        req.auth!.user.uid
      );
      res.status(result.statusCode).json(result);
    } catch (err) {
      console.error('Birthday delivery retry error:', err);
      res.status(500).json({ error: 'Unable to retry birthday delivery.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/birthday-engine/run',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const dryRun = Boolean(req.body?.dryRun);
      const customIso = req.body?.simulateLagosDate ? String(req.body.simulateLagosDate) : '';
      const simulatedDate = customIso ? new Date(`${customIso}T10:00:00+01:00`) : new Date();
      if (Number.isNaN(simulatedDate.getTime())) {
        res.status(400).json({ error: 'Invalid simulateLagosDate value.' });
        return;
      }

      const result = await runDailyBirthdayGreetingSweep({
        now: simulatedDate,
        dryRun,
        triggeredByUid: req.auth!.user.uid,
      });

      res.json({ ok: true, result });
    } catch (err) {
      console.error('Birthday engine run error:', err);
      res.status(500).json({ error: 'Unable to execute birthday greeting sweep.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/notifications/broadcast',
  requireStaffScope('technical_platform', 'manage'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        audience: z.enum(['all_buyers', 'all_vendors', 'verified_vendors']),
        title: z.string().min(4).max(120),
        message: z.string().min(8).max(600),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide audience, title, and message.' });
        return;
      }

      const [allUsers, state] = await Promise.all([db.select().from(users), loadFullMarketplaceState()]);
      const verifiedVendors = state.vendors.filter((v) => v.verificationStatus === 'Approved');
      const verifiedVendorIds = new Set(verifiedVendors.map((v) => v.id));
      const verifiedOwnerUids = new Set(
        verifiedVendors.map((v) =>
          resolveVendorOwnerUidFromState(v.id, state.vendors as any)
        )
      );

      const isVendorRole = (role: string) =>
        role === 'seller' ||
        role === 'vendor' ||
        role === 'seller_approved' ||
        role === 'seller_pending';

      const targets = allUsers.filter((u) => {
        if (u.isSuspended || u.restrictionStatus === 'suspended') return false;
        if (parsed.data.audience === 'all_buyers') return u.role === 'buyer';
        if (parsed.data.audience === 'all_vendors') return isVendorRole(u.role);
        if (parsed.data.audience === 'verified_vendors') {
          return (
            isVendorRole(u.role) &&
            (verifiedOwnerUids.has(u.uid) || verifiedVendorIds.has(u.uid))
          );
        }
        return false;
      });

      let deliveredInApp = 0;
      let suppressedExternalDemo = 0;
      const campaignKey = `bcast-${Date.now()}`;

      for (const t of targets) {
        const isDemo = Boolean(t.isDemo || isDemoAccountEmail(t.email));
        const extCheck = assertExternalNotificationAllowed({ isDemoRecord: isDemo, isDemoUser: isDemo });
        if (!extCheck.allowed) suppressedExternalDemo += 1;

        const ins = await insertNotificationIdempotent({
          recipientUid: t.uid,
          recipientRole: t.role === 'buyer' ? 'buyer' : 'vendor',
          title: parsed.data.title,
          message: parsed.data.message,
          type: 'promotion',
          category: 'admin',
          dedupKey: `${campaignKey}-${t.uid}`,
          metadata: { campaignKey, externalSuppressedDemo: !extCheck.allowed },
        });
        if (ins.inserted) deliveredInApp += 1;
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'technical_platform',
        action: 'admin_notification_broadcast',
        targetType: 'notification_campaign',
        targetId: campaignKey,
        afterState: {
          audience: parsed.data.audience,
          deliveredInApp,
          suppressedExternalDemo,
        },
        reason: `Admin broadcast: ${parsed.data.title}`,
      });

      res.json({
        ok: true,
        campaignKey,
        targetCount: targets.length,
        deliveredInApp,
        suppressedExternalDemo,
      });
    } catch (err) {
      console.error('Notification broadcast error:', err);
      res.status(500).json({ error: 'Unable to send notification broadcast.' });
    }
  }
);

// ========== 12. INVESTIGATIONS & AUDITED CASE CHAT ACCESS ==========

adminControlCentreRouter.get(
  '/admin/investigations',
  requireAdminSection('investigations', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const { page, pageSize } = parsePagination(req.query);
      const status = String(req.query.status || '').trim();
      const [cases, state] = await Promise.all([
        db.select().from(investigationCases).orderBy(desc(investigationCases.createdAt)),
        loadFullMarketplaceState(),
      ]);

      const filtered = cases.filter((c) => (!status ? true : c.status === status));
      res.json({
        ok: true,
        cases: paginateSlice(
          filtered.map((c) => ({
            ...c,
            createdAt: c.createdAt.toISOString(),
            updatedAt: c.updatedAt.toISOString(),
            closedAt: c.closedAt ? c.closedAt.toISOString() : null,
          })),
          page,
          pageSize
        ),
        moderationFlags: state.moderationFlags || [],
        reports: state.reports || [],
      });
    } catch (err) {
      console.error('Admin investigations list error:', err);
      res.status(500).json({ error: 'Unable to load investigations.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/investigations',
  requireAdminSection('investigations', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        title: z.string().min(5).max(160),
        caseType: z
          .enum(['dispute', 'fraud_review', 'account_restriction', 'nin_duplicate', 'safety_escalation'])
          .default('fraud_review'),
        severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
        subjectType: z.enum(['user', 'vendor', 'order', 'conversation']),
        subjectId: z.string().min(1).max(120),
        conversationId: z.string().max(120).optional(),
        summary: z.string().min(8).max(800),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid investigation case fields.' });
        return;
      }

      const id = `case-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const caseNumber = `CASE-${crypto.randomInt(100000, 999999)}`;
      await db.insert(investigationCases).values({
        id,
        caseNumber,
        title: parsed.data.title,
        caseType: parsed.data.caseType,
        severity: parsed.data.severity,
        status: 'open',
        subjectType: parsed.data.subjectType,
        subjectId: parsed.data.subjectId,
        conversationId: parsed.data.conversationId || null,
        openedByUid: req.auth!.user.uid,
        summary: parsed.data.summary,
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'support_disputes',
        action: 'investigation_case_opened',
        targetType: 'investigation_case',
        targetId: id,
        afterState: { caseNumber, caseType: parsed.data.caseType, severity: parsed.data.severity },
        reason: parsed.data.summary,
      });

      res.status(201).json({ ok: true, id, caseNumber });
    } catch (err) {
      console.error('Create investigation case error:', err);
      res.status(500).json({ error: 'Unable to open investigation case.' });
    }
  }
);

adminControlCentreRouter.get(
  '/admin/investigations/:id',
  requireAdminSection('investigations', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const rows = await db
        .select()
        .from(investigationCases)
        .where(eq(investigationCases.id, req.params.id))
        .limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Investigation case not found.' });
        return;
      }

      const notes = await db
        .select()
        .from(investigationCaseNotes)
        .where(eq(investigationCaseNotes.caseId, rows[0].id))
        .orderBy(desc(investigationCaseNotes.createdAt));

      const accessHistory = await db
        .select()
        .from(sensitiveDataAccessLogs)
        .where(eq(sensitiveDataAccessLogs.caseId, rows[0].id))
        .orderBy(desc(sensitiveDataAccessLogs.createdAt));

      res.json({
        ok: true,
        caseRecord: {
          ...rows[0],
          createdAt: rows[0].createdAt.toISOString(),
          updatedAt: rows[0].updatedAt.toISOString(),
          closedAt: rows[0].closedAt ? rows[0].closedAt.toISOString() : null,
        },
        notes: notes.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })),
        accessHistory: accessHistory.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
      });
    } catch (err) {
      console.error('Get investigation detail error:', err);
      res.status(500).json({ error: 'Unable to load investigation case.' });
    }
  }
);

adminControlCentreRouter.post(
  '/admin/investigations/:id/notes',
  requireAdminSection('investigations', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      const schema = z.object({
        note: z.string().min(4).max(1000),
        nextStatus: z.enum(['open', 'investigating', 'awaiting_action', 'closed']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide investigation note (4+ chars).' });
        return;
      }

      const rows = await db
        .select()
        .from(investigationCases)
        .where(eq(investigationCases.id, req.params.id))
        .limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Investigation case not found.' });
        return;
      }

      const noteId = `cnote-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
      await db.insert(investigationCaseNotes).values({
        id: noteId,
        caseId: rows[0].id,
        authorUid: req.auth!.user.uid,
        authorName: req.auth!.user.name,
        note: parsed.data.note,
      });

      if (parsed.data.nextStatus) {
        await db
          .update(investigationCases)
          .set({
            status: parsed.data.nextStatus,
            closedAt: parsed.data.nextStatus === 'closed' ? new Date() : null,
            updatedAt: new Date(),
          })
          .where(eq(investigationCases.id, rows[0].id));
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'support_disputes',
        action: 'investigation_case_note_added',
        targetType: 'investigation_case',
        targetId: rows[0].id,
        afterState: { nextStatus: parsed.data.nextStatus || rows[0].status },
        reason: parsed.data.note,
      });

      res.status(201).json({ ok: true, noteId });
    } catch (err) {
      console.error('Add investigation note error:', err);
      res.status(500).json({ error: 'Unable to save investigation note.' });
    }
  }
);

async function handleAuditedCaseMessagesReveal(req: any, res: any) {
  try {
    if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
    const staff = req.auth!.staffProfile;
    if (!isSuperAdminOrOwner(staff) && !hasStaffPermission(staff, 'support_disputes', 'view')) {
      res.status(403).json({
        error: 'Forbidden: Only Customer Support, Risk/Fraud, or Super Admin may inspect case conversation logs.',
      });
      return;
    }

    const reason = String(req.body?.reason || req.query?.reason || '').trim();
    if (reason.length < 8) {
      res.status(400).json({
        error: 'Provide a written operational justification (8+ characters) before accessing transaction chat transcripts.',
      });
      return;
    }

    const caseRows = await db
      .select()
      .from(investigationCases)
      .where(eq(investigationCases.id, req.params.id))
      .limit(1);
    const caseRecord = caseRows[0];
    if (!caseRecord) {
      res.status(404).json({ error: 'Active investigation case not found.' });
      return;
    }
    if (caseRecord.status === 'closed') {
      res.status(409).json({
        error: 'Investigation case is closed. Reopen the case before inspecting conversation transcripts.',
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const conv =
      (caseRecord.conversationId
        ? state.conversations.find((c) => c.id === caseRecord.conversationId)
        : undefined) ||
      (caseRecord.subjectType === 'conversation'
        ? state.conversations.find((c) => c.id === caseRecord.subjectId)
        : caseRecord.subjectType === 'order'
        ? state.conversations.find((c) => c.orderId === caseRecord.subjectId)
        : state.conversations.find(
            (c) => c.buyerId === caseRecord.subjectId || c.vendorId === caseRecord.subjectId
          ));

    if (!conv) {
      res.status(404).json({ error: 'No transaction conversation is linked to this investigation case.' });
      return;
    }

    const dbMsgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conv.id));

    await db.insert(sensitiveDataAccessLogs).values({
      actorUid: req.auth!.user.uid,
      actorRole: staff?.hierarchyRole || 'department_staff',
      targetType: 'conversation_messages',
      targetId: conv.id,
      caseId: caseRecord.id,
      reason,
      fieldsAccessed: ['conversationId', 'messages.text', 'messages.senderRole'],
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: staff?.hierarchyRole || 'department_staff',
      actorType: 'staff',
      department: 'support_disputes',
      action: 'investigation_messages_revealed',
      targetType: 'conversation',
      targetId: conv.id,
      afterState: { caseId: caseRecord.id, caseNumber: caseRecord.caseNumber, messageCount: conv.messages.length },
      reason,
    });

    res.json({
      ok: true,
      caseId: caseRecord.id,
      caseNumber: caseRecord.caseNumber,
      conversationId: conv.id,
      orderNumber: conv.orderNumber,
      buyerName: conv.buyerName,
      vendorName: conv.vendorName,
      messages: dbMsgs.length > 0
        ? dbMsgs.map((m) => ({
            id: m.id,
            senderRole: m.senderRole,
            text: m.text,
            riskLevel: m.riskLevel,
            createdAt: m.createdAt.toISOString(),
          }))
        : conv.messages,
      auditedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Audited case messages reveal error:', err);
    res.status(500).json({ error: 'Unable to retrieve investigation conversation transcript.' });
  }
}

adminControlCentreRouter.post(
  '/admin/investigations/:id/messages',
  requireAdminSection('investigations', 'view'),
  handleAuditedCaseMessagesReveal
);

adminControlCentreRouter.get(
  '/admin/investigations/:id/messages',
  requireAdminSection('investigations', 'view'),
  handleAuditedCaseMessagesReveal
);
