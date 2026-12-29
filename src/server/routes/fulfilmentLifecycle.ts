import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  fileAttachments,
  fulfilmentGroups,
  orderEvidenceRecords,
  orderShipmentEvents,
  orders as ordersTable,
  preorderAlternativeProposals,
  preorderDelayRecords,
  preorderMilestones,
  refundRequests,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  requireAuth,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import {
  hasStaffPermission,
  isSuperAdminOrOwner,
} from '../governance.ts';
import {
  appendImmutableAuditLog,
  loadFullMarketplaceState,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import { resolveAppEnvironment } from '../environment.ts';
import {
  ALLOWED_CHAT_MEDIA_MIME_TYPES,
  decodeBase64FilePayload,
  getFileAttachmentRecord,
  readStoredFileBuffer,
  recordFileAccessLog,
  storeFileAttachment,
} from '../fileStorage.ts';
import {
  isOrderActionRequiredForVendor,
  matchesVendorOrderQueue,
  validatePreorderStageTransition,
  type SourcingMode,
  type VendorOrderQueueFilter,
} from '../../utils/fulfilmentEngine.ts';
import { PREORDER_STAGES } from '../../utils/preorderEngine.ts';

export const fulfilmentLifecycleRouter = Router();

const ALLOWED_EVIDENCE_MIME_TYPES = new Set<string>([
  ...Array.from(ALLOWED_CHAT_MEDIA_MIME_TYPES),
  'application/pdf',
]);

function isOwnerBuyer(orderRow: typeof ordersTable.$inferSelect, userUid: string, userEmail?: string | null): boolean {
  if (orderRow.buyerUid === userUid) return true;
  if (userEmail && orderRow.payload) {
    const pEmail = String((orderRow.payload as { buyerEmail?: string }).buyerEmail || '').toLowerCase();
    if (pEmail && pEmail === userEmail.toLowerCase()) return true;
  }
  return false;
}

function isOpsOrSuperAdmin(staffProfile: Parameters<typeof hasStaffPermission>[0]): boolean {
  return (
    hasStaffPermission(staffProfile, 'orders_operations', 'view') ||
    hasStaffPermission(staffProfile, 'orders_operations', 'manage') ||
    isSuperAdminOrOwner(staffProfile)
  );
}

function isOpsManager(staffProfile: Parameters<typeof hasStaffPermission>[0]): boolean {
  return (
    hasStaffPermission(staffProfile, 'orders_operations', 'manage') ||
    isSuperAdminOrOwner(staffProfile)
  );
}

/**
 * Unified authorised fulfilment lifecycle read for Customer, Vendor, and Admin.
 * Returns shipment group, sibling shipments in same parent checkout, timeline events,
 * preorder milestones, delay history (preserving original ETA), alternative proposals,
 * private evidence metadata (explicitly distinguishing vendor_submitted vs platform_verified),
 * and linked refund requests.
 */
fulfilmentLifecycleRouter.get('/orders/:id/lifecycle', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const [orderRow] = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, req.params.id))
      .limit(1);
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isAdmin = isOpsOrSuperAdmin(req.auth!.staffProfile);
    const isVendor = Boolean(vendorScope && vendorScope === orderRow.vendorId);
    const isBuyer = isOwnerBuyer(orderRow, req.auth!.user.uid, req.auth!.user.email);

    if (!isAdmin && !isVendor && !isBuyer) {
      res.status(403).json({ error: 'Forbidden: You do not have access to this order lifecycle.' });
      return;
    }

    const [groupRows, siblingOrderRows, events, milestones, delays, proposals, evidence, refunds] =
      await Promise.all([
        orderRow.fulfillmentGroupId
          ? db
              .select()
              .from(fulfilmentGroups)
              .where(eq(fulfilmentGroups.id, orderRow.fulfillmentGroupId))
              .limit(1)
          : Promise.resolve([]),
        orderRow.parentOrderId
          ? db
              .select({
                id: ordersTable.id,
                orderNumber: ordersTable.orderNumber,
                vendorId: ordersTable.vendorId,
                fulfillmentType: ordersTable.fulfillmentType,
                fulfillmentStatus: ordersTable.fulfillmentStatus,
                preorderStage: ordersTable.preorderStage,
                estimatedDeliveryStart: ordersTable.estimatedDeliveryStart,
                estimatedDeliveryEnd: ordersTable.estimatedDeliveryEnd,
                sourcingMode: ordersTable.sourcingMode,
              })
              .from(ordersTable)
              .where(eq(ordersTable.parentOrderId, orderRow.parentOrderId))
          : Promise.resolve([]),
        db
          .select()
          .from(orderShipmentEvents)
          .where(eq(orderShipmentEvents.orderId, orderRow.id))
          .orderBy(desc(orderShipmentEvents.createdAt)),
        db
          .select()
          .from(preorderMilestones)
          .where(eq(preorderMilestones.orderId, orderRow.id))
          .orderBy(desc(preorderMilestones.createdAt)),
        db
          .select()
          .from(preorderDelayRecords)
          .where(eq(preorderDelayRecords.orderId, orderRow.id))
          .orderBy(desc(preorderDelayRecords.extensionNumber)),
        db
          .select()
          .from(preorderAlternativeProposals)
          .where(eq(preorderAlternativeProposals.orderId, orderRow.id))
          .orderBy(desc(preorderAlternativeProposals.createdAt)),
        db
          .select()
          .from(orderEvidenceRecords)
          .where(eq(orderEvidenceRecords.orderId, orderRow.id))
          .orderBy(desc(orderEvidenceRecords.createdAt)),
        db
          .select({
            id: refundRequests.id,
            status: refundRequests.status,
            amountNaira: refundRequests.amountNaira,
            method: refundRequests.method,
            reason: refundRequests.reason,
            createdAt: refundRequests.createdAt,
            completedAt: refundRequests.completedAt,
          })
          .from(refundRequests)
          .where(eq(refundRequests.orderId, orderRow.id))
          .orderBy(desc(refundRequests.createdAt)),
      ]);

    const visibleMilestones = isAdmin
      ? milestones
      : milestones.map((m) => ({ ...m, internalNotes: '' }));

    const vendorMap = new Map(state.vendors.map((v) => [v.id, v.name]));
    const siblingShipments = siblingOrderRows.map((s) => ({
      id: s.id,
      orderNumber: s.orderNumber,
      vendorId: s.vendorId,
      vendorName: vendorMap.get(s.vendorId) || 'Vendor',
      fulfillmentType: s.fulfillmentType,
      fulfillmentStatus: s.fulfillmentStatus,
      preorderStage: s.preorderStage,
      sourcingMode: s.sourcingMode,
      estimatedDeliveryStart: s.estimatedDeliveryStart,
      estimatedDeliveryEnd: s.estimatedDeliveryEnd,
      isCurrent: s.id === orderRow.id,
    }));

    res.json({
      ok: true,
      order: {
        id: orderRow.id,
        orderNumber: orderRow.orderNumber,
        parentOrderId: orderRow.parentOrderId,
        fulfillmentType: orderRow.fulfillmentType,
        fulfillmentStatus: orderRow.fulfillmentStatus,
        preorderStage: orderRow.preorderStage,
        preorderSourcingStatus: orderRow.preorderSourcingStatus,
        sourcingMode: orderRow.sourcingMode,
        delayCount: orderRow.delayCount,
        originalEstimatedDeliveryStart:
          orderRow.originalEstimatedDeliveryStart || orderRow.estimatedDeliveryStart,
        originalEstimatedDeliveryEnd:
          orderRow.originalEstimatedDeliveryEnd || orderRow.estimatedDeliveryEnd,
        estimatedDeliveryStart: orderRow.estimatedDeliveryStart,
        estimatedDeliveryEnd: orderRow.estimatedDeliveryEnd,
        inspectionStartedAt: orderRow.inspectionStartedAt,
        inspectionExpiresAt: orderRow.inspectionExpiresAt,
        receiptConfirmedAt: orderRow.receiptConfirmedAt,
        receiptConfirmationMethod: orderRow.receiptConfirmationMethod,
        refundStatus: orderRow.refundStatus,
        disputePaused: orderRow.disputePaused,
        isDemo: orderRow.isDemo,
        preorderPolicyVersionAccepted: orderRow.preorderPolicyVersionAccepted,
      },
      fulfilmentGroup: groupRows[0] || null,
      siblingShipments,
      shipmentEvents: events,
      milestones: visibleMilestones,
      delayHistory: delays,
      alternativeProposals: proposals,
      evidenceRecords: evidence.map((ev) => ({
        ...ev,
        downloadPath: `/api/orders/${orderRow.id}/evidence/${ev.id}/download`,
        badgeLabel:
          ev.verificationStatus === 'platform_verified'
            ? 'Platform Verified'
            : ev.verificationStatus === 'rejected'
            ? 'Rejected'
            : 'Vendor-Submitted',
      })),
      refundRequests: refunds,
    });
  } catch (err) {
    console.error('Load order lifecycle error:', err);
    res.status(500).json({ error: 'Unable to load order lifecycle.' });
  }
});

/**
 * Private order evidence upload (image/PDF). Validates magic bytes, size, SHA-256,
 * and stores privately in fileStorage. Distinguishes vendor_submitted vs platform_verified.
 */
fulfilmentLifecycleRouter.post('/orders/:id/evidence', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const [orderRow] = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, req.params.id))
      .limit(1);
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isAdmin = isOpsManager(req.auth!.staffProfile);
    const isVendor = Boolean(vendorScope && vendorScope === orderRow.vendorId);
    const isBuyer = isOwnerBuyer(orderRow, req.auth!.user.uid, req.auth!.user.email);

    if (!isAdmin && !isVendor && !isBuyer) {
      res.status(403).json({ error: 'Forbidden: Only order participants or Operations staff may upload evidence.' });
      return;
    }

    const schema = z.object({
      fileName: z.string().min(1).max(160),
      mimeType: z.string().min(3).max(80),
      base64Data: z.string().min(10),
      evidenceKind: z.enum([
        'supplier_order_receipt',
        'dispatch_proof',
        'transit_waybill',
        'arrival_photo',
        'actual_unit_qc_photo',
        'mismatch_photo',
        'delivery_handover_proof',
        'return_evidence',
      ]),
      caption: z.string().max(400).optional().default(''),
      milestoneId: z.string().max(120).optional().nullable(),
      proposalId: z.string().max(120).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid evidence upload payload.' });
      return;
    }

    const mime = parsed.data.mimeType.toLowerCase().trim();
    if (!ALLOWED_EVIDENCE_MIME_TYPES.has(mime)) {
      res.status(400).json({
        error: 'Unsupported evidence file type. Allowed: JPEG, PNG, WebP, or PDF.',
      });
      return;
    }

    let buffer: Buffer;
    try {
      buffer = decodeBase64FilePayload(parsed.data.base64Data);
    } catch {
      res.status(400).json({ error: 'Invalid base64 file encoding.' });
      return;
    }

    let stored;
    try {
      stored = await storeFileAttachment({
        ownerUid: req.auth!.user.uid,
        fileName: parsed.data.fileName,
        mimeType: mime,
        buffer,
        visibility: 'private_case',
        maxBytes: 8 * 1024 * 1024,
      });
    } catch (storageErr) {
      res.status(400).json({
        error: storageErr instanceof Error ? storageErr.message : 'Unable to validate uploaded file.',
      });
      return;
    }

    const actorRole = isAdmin ? 'admin' : isVendor ? 'vendor' : 'buyer';
    const verificationStatus = isAdmin ? 'platform_verified' : 'vendor_submitted';
    const evidenceId = `evd-${crypto.randomUUID().slice(0, 12)}`;

    const [created] = await db
      .insert(orderEvidenceRecords)
      .values({
        id: evidenceId,
        orderId: orderRow.id,
        milestoneId: parsed.data.milestoneId ?? null,
        proposalId: parsed.data.proposalId ?? null,
        fileAttachmentId: stored.id,
        evidenceKind: parsed.data.evidenceKind,
        caption: parsed.data.caption,
        verificationStatus,
        uploadedByUid: req.auth!.user.uid,
        uploadedByRole: actorRole,
        reviewedByUid: isAdmin ? req.auth!.user.uid : null,
        reviewedAt: isAdmin ? new Date() : null,
        isDemo: orderRow.isDemo,
      })
      .returning();

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole,
      department: 'orders_operations',
      action: 'order_evidence_uploaded',
      targetType: 'order',
      targetId: orderRow.id,
      afterState: {
        evidenceId,
        fileAttachmentId: stored.id,
        evidenceKind: parsed.data.evidenceKind,
        verificationStatus,
      },
      reason: `Evidence uploaded (${parsed.data.evidenceKind})`,
    });

    res.status(201).json({
      ok: true,
      evidence: {
        ...created,
        downloadPath: `/api/orders/${orderRow.id}/evidence/${created.id}/download`,
        badgeLabel:
          verificationStatus === 'platform_verified' ? 'Platform Verified' : 'Vendor-Submitted',
      },
      fileAttachmentId: stored.id,
    });
  } catch (err) {
    console.error('Upload order evidence error:', err);
    res.status(500).json({ error: 'Unable to upload order evidence.' });
  }
});

/**
 * Authorised download endpoint for private order evidence (blocks cross-user/cross-vendor IDOR).
 */
fulfilmentLifecycleRouter.get(
  '/orders/:id/evidence/:evidenceId/download',
  requireAuth(),
  async (req, res) => {
    try {
      const [orderRow] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, req.params.id))
        .limit(1);
      if (!orderRow) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const state = await loadFullMarketplaceState();
      const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
      const isAdmin = isOpsOrSuperAdmin(req.auth!.staffProfile);
      const isVendor = Boolean(vendorScope && vendorScope === orderRow.vendorId);
      const isBuyer = isOwnerBuyer(orderRow, req.auth!.user.uid, req.auth!.user.email);

      if (!isAdmin && !isVendor && !isBuyer) {
        await recordFileAccessLog({
          fileId: req.params.evidenceId,
          actorUid: req.auth!.user.uid,
          actorRole: req.auth!.user.role,
          reason: 'Denied unauthorized order evidence access attempt',
        });
        res.status(403).json({ error: 'Forbidden: You are not authorised to view this evidence file.' });
        return;
      }

      const [evRow] = await db
        .select()
        .from(orderEvidenceRecords)
        .where(
          and(
            eq(orderEvidenceRecords.id, req.params.evidenceId),
            eq(orderEvidenceRecords.orderId, orderRow.id)
          )
        )
        .limit(1);
      if (!evRow) {
        res.status(404).json({ error: 'Evidence record not found.' });
        return;
      }

      const fileRecord = await getFileAttachmentRecord(evRow.fileAttachmentId);
      if (!fileRecord) {
        res.status(404).json({ error: 'Evidence file metadata missing.' });
        return;
      }

      const buffer = await readStoredFileBuffer(fileRecord.storageKey);
      if (!buffer) {
        res.status(404).json({ error: 'Evidence file binary not found in storage.' });
        return;
      }

      await recordFileAccessLog({
        fileId: fileRecord.id,
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        reason: `Allowed order evidence download for ${orderRow.orderNumber}`,
      });

      const baseStorageName = String(fileRecord.storageKey || 'evidence').split('/').pop() || 'evidence';
      const safeFileName = baseStorageName.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', fileRecord.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buffer);
    } catch (err) {
      console.error('Download order evidence error:', err);
      res.status(500).json({ error: 'Unable to download evidence file.' });
    }
  }
);

/**
 * Staff review endpoint to explicitly mark vendor-submitted evidence as Platform Verified or Rejected.
 */
fulfilmentLifecycleRouter.post(
  '/admin/orders/:id/evidence/:evidenceId/review',
  requireAuth(),
  async (req, res) => {
    try {
      if (!isOpsManager(req.auth!.staffProfile)) {
        res.status(403).json({ error: 'Forbidden: Operations manager scope required to verify evidence.' });
        return;
      }
      const schema = z.object({
        decision: z.enum(['platform_verified', 'rejected']),
        reviewNotes: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid review decision.' });
        return;
      }

      const [updated] = await db
        .update(orderEvidenceRecords)
        .set({
          verificationStatus: parsed.data.decision,
          reviewedByUid: req.auth!.user.uid,
          reviewNotes: parsed.data.reviewNotes,
          reviewedAt: new Date(),
        })
        .where(
          and(
            eq(orderEvidenceRecords.id, req.params.evidenceId),
            eq(orderEvidenceRecords.orderId, req.params.id)
          )
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Evidence record not found for this order.' });
        return;
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'orders_operations',
        action: 'order_evidence_reviewed',
        targetType: 'order_evidence',
        targetId: updated.id,
        afterState: {
          orderId: req.params.id,
          verificationStatus: parsed.data.decision,
        },
        reason: parsed.data.reviewNotes || `Evidence marked ${parsed.data.decision}`,
      });

      res.json({ ok: true, evidence: updated });
    } catch (err) {
      console.error('Review order evidence error:', err);
      res.status(500).json({ error: 'Unable to review evidence.' });
    }
  }
);

/**
 * Append manual shipment / courier tracking or exception event (anti-replay protected).
 * NEVER fakes verified GPS telemetry; explicitly flags vendor/courier-manual vs platform-verified.
 */
fulfilmentLifecycleRouter.post('/orders/:id/shipment-events', requireAuth(), async (req, res) => {
  try {
    const [orderRow] = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, req.params.id))
      .limit(1);
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isAdmin = isOpsManager(req.auth!.staffProfile);
    const isVendor = Boolean(vendorScope && vendorScope === orderRow.vendorId);
    const isBuyer = isOwnerBuyer(orderRow, req.auth!.user.uid, req.auth!.user.email);

    if (!isAdmin && !isVendor && !isBuyer) {
      res.status(403).json({ error: 'Forbidden: Unauthorized to record shipment event.' });
      return;
    }

    const schema = z.object({
      eventType: z.enum([
        'in_transit_update',
        'out_for_delivery',
        'courier_delay',
        'pickup_delayed',
        'delivery_attempt_failed',
        'rescheduled',
        'non_receipt_reported',
        'courier_note',
      ]),
      title: z.string().min(3).max(120),
      description: z.string().max(500).optional().default(''),
      locationLabel: z.string().max(120).optional().nullable(),
      carrierName: z.string().max(120).optional().nullable(),
      trackingReference: z.string().max(120).optional().nullable(),
      idempotencyKey: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid shipment event.' });
      return;
    }

    // Buyers may ONLY report non-receipt; cannot forge courier transit or dispatch events
    if (isBuyer && !isAdmin && !isVendor && parsed.data.eventType !== 'non_receipt_reported') {
      res.status(403).json({ error: 'Forbidden: Buyers can only submit non-receipt reports.' });
      return;
    }

    // Anti-replay check
    if (parsed.data.idempotencyKey) {
      const existing = await db
        .select()
        .from(orderShipmentEvents)
        .where(
          and(
            eq(orderShipmentEvents.orderId, orderRow.id),
            eq(orderShipmentEvents.idempotencyKey, parsed.data.idempotencyKey)
          )
        )
        .limit(1);
      if (existing[0]) {
        res.status(409).json({ error: 'Duplicate shipment event submission blocked.', event: existing[0] });
        return;
      }
    }

    const isException = [
      'courier_delay',
      'pickup_delayed',
      'delivery_attempt_failed',
      'non_receipt_reported',
    ].includes(parsed.data.eventType);

    const eventId = `ose-${crypto.randomUUID().slice(0, 12)}`;
    const actorRole = isAdmin ? 'admin' : isVendor ? 'vendor' : 'buyer';
    const [created] = await db
      .insert(orderShipmentEvents)
      .values({
        id: eventId,
        orderId: orderRow.id,
        fulfillmentGroupId: orderRow.fulfillmentGroupId,
        eventSource: isAdmin ? 'admin' : isVendor ? 'courier_manual' : 'buyer',
        eventType: parsed.data.eventType,
        title: parsed.data.title,
        description: parsed.data.description,
        locationLabel: parsed.data.locationLabel ?? null,
        carrierName: parsed.data.carrierName ?? null,
        trackingReference: parsed.data.trackingReference ?? null,
        actorUid: req.auth!.user.uid,
        actorRole,
        idempotencyKey: parsed.data.idempotencyKey || eventId,
        isException,
        isPlatformVerified: isAdmin,
        metadata: {
          manualEntry: !isAdmin,
        },
      })
      .returning();

    if (parsed.data.eventType === 'non_receipt_reported') {
      await db
        .update(ordersTable)
        .set({
          disputePaused: true,
          isActionRequired: true,
          updatedAt: new Date(),
        })
        .where(eq(ordersTable.id, orderRow.id));
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole,
      department: 'orders_operations',
      action: `shipment_event_${parsed.data.eventType}`,
      targetType: 'order',
      targetId: orderRow.id,
      afterState: { eventId, title: parsed.data.title, isException },
      reason: parsed.data.description || parsed.data.title,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [orderRow.buyerUid],
      vendorIds: [orderRow.vendorId],
      adminStaff: true,
      isDemo: orderRow.isDemo,
      payload: {
        orderId: orderRow.id,
        eventId,
        eventType: parsed.data.eventType,
      },
    });

    res.status(201).json({ ok: true, event: created });
  } catch (err) {
    console.error('Create shipment event error:', err);
    res.status(500).json({ error: 'Unable to record shipment event.' });
  }
});

/**
 * Specification mismatch + alternative-product proposal (NO silent substitution!).
 * Requires evidence attachment belonging to the vendor/order/admin.
 */
fulfilmentLifecycleRouter.post(
  '/orders/:id/alternative-proposals',
  requireAuth(),
  async (req, res) => {
    try {
      const [orderRow] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, req.params.id))
        .limit(1);
      if (!orderRow) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (orderRow.fulfillmentType !== 'preorder') {
        res.status(409).json({
          error: 'Alternative sourcing proposals apply only to Pre-order orders.',
        });
        return;
      }

      const state = await loadFullMarketplaceState();
      const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
      const isAdmin = isOpsManager(req.auth!.staffProfile);
      const isVendor = Boolean(vendorScope && vendorScope === orderRow.vendorId);
      if (!isAdmin && !isVendor) {
        res.status(403).json({
          error: 'Forbidden: Only the assigned vendor or Operations staff may propose an alternative.',
        });
        return;
      }

      const schema = z.object({
        mismatchReason: z.string().min(6).max(500),
        originalSpecSummary: z.string().min(3).max(300),
        proposedTitle: z.string().min(3).max(200),
        proposedSpecSummary: z.string().min(3).max(400),
        proposedCondition: z.string().min(2).max(120),
        priceDifferenceNaira: z.number().int().min(-5_000_000).max(5_000_000).optional().default(0),
        evidenceFileId: z.string().min(1).max(120),
        expiresInHours: z.number().int().min(6).max(168).optional().default(48),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid alternative proposal.' });
        return;
      }

      // Verify evidence file exists and is authorised
      const [fileRow] = await db
        .select()
        .from(fileAttachments)
        .where(eq(fileAttachments.id, parsed.data.evidenceFileId))
        .limit(1);
      if (!fileRow) {
        res.status(400).json({ error: 'Referenced evidence file does not exist. Upload actual unit photo first.' });
        return;
      }
      if (!isAdmin && fileRow.ownerUid !== req.auth!.user.uid) {
        res.status(403).json({ error: 'Forbidden: You may only attach evidence files that you uploaded.' });
        return;
      }

      const check = validatePreorderStageTransition({
        fulfillmentType: 'preorder',
        sourcingMode: (orderRow.sourcingMode as SourcingMode) || 'international',
        currentStage: orderRow.preorderStage,
        targetStage: 'alternative_proposed',
        actor: isAdmin ? 'admin' : 'vendor',
        hasEvidence: true,
      });
      if (!check.allowed) {
        res.status(400).json({ error: check.reason });
        return;
      }

      const proposalId = `altp-${crypto.randomUUID().slice(0, 12)}`;
      const expiresAt = new Date(Date.now() + parsed.data.expiresInHours * 3600 * 1000);

      const [proposal] = await db
        .insert(preorderAlternativeProposals)
        .values({
          id: proposalId,
          orderId: orderRow.id,
          vendorId: orderRow.vendorId,
          buyerUid: orderRow.buyerUid,
          status: 'pending_customer',
          mismatchReason: parsed.data.mismatchReason,
          originalSpecSummary: parsed.data.originalSpecSummary,
          proposedTitle: parsed.data.proposedTitle,
          proposedSpecSummary: parsed.data.proposedSpecSummary,
          proposedCondition: parsed.data.proposedCondition,
          priceDifferenceNaira: parsed.data.priceDifferenceNaira,
          evidenceFileId: fileRow.id,
          proposedByUid: req.auth!.user.uid,
          expiresAt,
          isDemo: orderRow.isDemo,
        })
        .returning();

      const milestoneId = `pms-alt-${crypto.randomUUID().slice(0, 10)}`;
      await db.insert(preorderMilestones).values({
        id: milestoneId,
        orderId: orderRow.id,
        vendorId: orderRow.vendorId,
        stage: 'alternative_proposed',
        status: 'disputed',
        actorUid: req.auth!.user.uid,
        actorRole: isAdmin ? 'admin' : 'vendor',
        evidenceFileId: fileRow.id,
        customerMessage: `Specification mismatch reported: ${parsed.data.mismatchReason}. Proposed alternative: ${parsed.data.proposedTitle} (${parsed.data.proposedSpecSummary}). Please accept or reject before we proceed.`,
        metadata: { proposalId },
      });

      await db.insert(orderShipmentEvents).values({
        id: `ose-alt-${crypto.randomUUID().slice(0, 10)}`,
        orderId: orderRow.id,
        fulfillmentGroupId: orderRow.fulfillmentGroupId,
        eventSource: isAdmin ? 'admin' : 'vendor',
        eventType: 'alternative_proposed',
        title: 'Specification mismatch — Alternative proposed',
        description: `${parsed.data.proposedTitle} (${parsed.data.proposedSpecSummary}) awaiting explicit customer decision.`,
        actorUid: req.auth!.user.uid,
        actorRole: isAdmin ? 'admin' : 'vendor',
        idempotencyKey: `alt-${proposalId}`,
        isException: true,
        isPlatformVerified: isAdmin,
        metadata: { proposalId },
      });

      await db
        .update(ordersTable)
        .set({
          preorderStage: 'alternative_proposed',
          isActionRequired: true,
          updatedAt: new Date(),
        })
        .where(eq(ordersTable.id, orderRow.id));

      await insertNotificationIdempotent({
        recipientUid: orderRow.buyerUid,
        recipientRole: 'buyer',
        title: 'Action Required: Alternative Device Proposed',
        message: `Your pre-order ${orderRow.orderNumber} has a specification mismatch. Review and accept or reject the vendor's proposed alternative.`,
        type: 'order',
        category: 'order',
        orderId: orderRow.id,
        dedupKey: `alt-prop-${proposalId}`,
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: isAdmin ? 'admin' : 'vendor',
        department: 'orders_operations',
        action: 'preorder_alternative_proposed',
        targetType: 'order',
        targetId: orderRow.id,
        afterState: {
          proposalId,
          proposedTitle: parsed.data.proposedTitle,
          priceDifferenceNaira: parsed.data.priceDifferenceNaira,
        },
        reason: parsed.data.mismatchReason,
      });

      emitRealtimeEvent({
        eventType: 'order.updated',
        recipientUids: [orderRow.buyerUid],
        vendorIds: [orderRow.vendorId],
        adminStaff: true,
        isDemo: orderRow.isDemo,
        payload: { orderId: orderRow.id, proposalId, preorderStage: 'alternative_proposed' },
      });

      res.status(201).json({ ok: true, proposal });
    } catch (err) {
      console.error('Create alternative proposal error:', err);
      res.status(500).json({ error: 'Unable to submit alternative proposal.' });
    }
  }
);

/**
 * Customer explicit accept/reject decision on a proposed alternative.
 * Rejection automatically escalates to awaiting_admin_review so refund/resolution is tracked.
 */
fulfilmentLifecycleRouter.post(
  '/orders/:id/alternative-proposals/:proposalId/decision',
  requireAuth(),
  async (req, res) => {
    try {
      const [orderRow] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, req.params.id))
        .limit(1);
      if (!orderRow) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isBuyer = isOwnerBuyer(orderRow, req.auth!.user.uid, req.auth!.user.email);
      const isAdmin = isOpsManager(req.auth!.staffProfile);
      if (!isBuyer && !isAdmin) {
        res.status(403).json({
          error: 'Forbidden: Only the customer who placed this order (or Operations Manager) can accept or reject an alternative.',
        });
        return;
      }

      const schema = z.object({
        decision: z.enum(['accepted', 'rejected']),
        notes: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid decision payload.' });
        return;
      }

      const [proposal] = await db
        .select()
        .from(preorderAlternativeProposals)
        .where(
          and(
            eq(preorderAlternativeProposals.id, req.params.proposalId),
            eq(preorderAlternativeProposals.orderId, orderRow.id)
          )
        )
        .limit(1);
      if (!proposal) {
        res.status(404).json({ error: 'Alternative proposal not found.' });
        return;
      }
      if (proposal.status !== 'pending_customer') {
        res.status(409).json({ error: `Proposal has already been ${proposal.status}.` });
        return;
      }

      const [updatedProposal] = await db
        .update(preorderAlternativeProposals)
        .set({
          status: parsed.data.decision,
          customerDecisionNotes: parsed.data.notes,
          decidedByUid: req.auth!.user.uid,
          decidedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(preorderAlternativeProposals.id, proposal.id))
        .returning();

      const nextStage =
        parsed.data.decision === 'accepted' ? 'alternative_accepted' : 'awaiting_admin_review';

      await db.insert(preorderMilestones).values({
        id: `pms-altdec-${crypto.randomUUID().slice(0, 10)}`,
        orderId: orderRow.id,
        vendorId: orderRow.vendorId,
        stage:
          parsed.data.decision === 'accepted' ? 'alternative_accepted' : 'alternative_rejected',
        status: parsed.data.decision === 'accepted' ? 'completed' : 'disputed',
        actorUid: req.auth!.user.uid,
        actorRole: isBuyer ? 'buyer' : 'admin',
        customerMessage:
          parsed.data.decision === 'accepted'
            ? `Customer accepted proposed alternative: ${proposal.proposedTitle}.`
            : `Customer rejected proposed alternative: ${proposal.proposedTitle}. Escalated for admin review & refund resolution.`,
        metadata: { proposalId: proposal.id, decision: parsed.data.decision },
      });

      await db.insert(orderShipmentEvents).values({
        id: `ose-altdec-${crypto.randomUUID().slice(0, 10)}`,
        orderId: orderRow.id,
        fulfillmentGroupId: orderRow.fulfillmentGroupId,
        eventSource: isBuyer ? 'buyer' : 'admin',
        eventType:
          parsed.data.decision === 'accepted' ? 'alternative_accepted' : 'alternative_rejected',
        title:
          parsed.data.decision === 'accepted'
            ? 'Customer accepted alternative unit'
            : 'Customer rejected alternative unit — Escalated',
        description: parsed.data.notes || `${proposal.proposedTitle} (${parsed.data.decision})`,
        actorUid: req.auth!.user.uid,
        actorRole: isBuyer ? 'buyer' : 'admin',
        idempotencyKey: `altdec-${proposal.id}`,
        isException: parsed.data.decision === 'rejected',
        isPlatformVerified: true,
        metadata: { proposalId: proposal.id },
      });

      await db
        .update(ordersTable)
        .set({
          preorderStage: nextStage,
          disputePaused: parsed.data.decision === 'rejected' ? true : orderRow.disputePaused,
          isActionRequired: true,
          updatedAt: new Date(),
        })
        .where(eq(ordersTable.id, orderRow.id));

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: isBuyer ? 'buyer' : 'admin',
        department: 'orders_operations',
        action: `preorder_alternative_${parsed.data.decision}`,
        targetType: 'order',
        targetId: orderRow.id,
        afterState: { proposalId: proposal.id, nextStage },
        reason: parsed.data.notes || `Customer ${parsed.data.decision} alternative proposal`,
      });

      emitRealtimeEvent({
        eventType: 'order.updated',
        recipientUids: [orderRow.buyerUid],
        vendorIds: [orderRow.vendorId],
        adminStaff: true,
        isDemo: orderRow.isDemo,
        payload: { orderId: orderRow.id, proposalId: proposal.id, preorderStage: nextStage },
      });

      res.json({ ok: true, proposal: updatedProposal, nextStage });
    } catch (err) {
      console.error('Decide alternative proposal error:', err);
      res.status(500).json({ error: 'Unable to record decision on alternative proposal.' });
    }
  }
);

/**
 * Declare failed sourcing -> escalates to admin review & optionally opens a pending
 * refund_requests record retaining Maker-Checker finance approval before payout.
 */
fulfilmentLifecycleRouter.post('/orders/:id/sourcing-failed', requireAuth(), async (req, res) => {
  try {
    const [orderRow] = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, req.params.id))
      .limit(1);
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (orderRow.fulfillmentType !== 'preorder') {
      res.status(409).json({ error: 'Failed sourcing workflow applies only to Pre-order orders.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isAdmin = isOpsManager(req.auth!.staffProfile);
    const isVendor = Boolean(vendorScope && vendorScope === orderRow.vendorId);
    if (!isAdmin && !isVendor) {
      res.status(403).json({ error: 'Forbidden: Only assigned vendor or Operations Manager may report failed sourcing.' });
      return;
    }

    const schema = z.object({
      reason: z.string().min(6).max(500),
      queueRefundRequest: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide a clear reason for failed sourcing.' });
      return;
    }

    const nextStage = parsed.data.queueRefundRequest ? 'cancelled_refund_pending' : 'sourcing_failed';

    await db.insert(preorderMilestones).values({
      id: `pms-fail-${crypto.randomUUID().slice(0, 10)}`,
      orderId: orderRow.id,
      vendorId: orderRow.vendorId,
      stage: 'sourcing_failed',
      status: 'failed',
      actorUid: req.auth!.user.uid,
      actorRole: isAdmin ? 'admin' : 'vendor',
      customerMessage: `Sourcing could not be completed: ${parsed.data.reason}. UrPlug Operations has escalated this order for resolution and refund review.`,
    });

    await db.insert(orderShipmentEvents).values({
      id: `ose-fail-${crypto.randomUUID().slice(0, 10)}`,
      orderId: orderRow.id,
      fulfillmentGroupId: orderRow.fulfillmentGroupId,
      eventSource: isAdmin ? 'admin' : 'vendor',
      eventType: 'sourcing_failed',
      title: 'Pre-order sourcing failed — Escalated to Admin',
      description: parsed.data.reason,
      actorUid: req.auth!.user.uid,
      actorRole: isAdmin ? 'admin' : 'vendor',
      isException: true,
      isPlatformVerified: isAdmin,
    });

    let refundRequestRow = null;
    if (parsed.data.queueRefundRequest && orderRow.paymentStatus !== 'Refunded') {
      const existingPending = await db
        .select()
        .from(refundRequests)
        .where(eq(refundRequests.orderId, orderRow.id))
        .limit(1);
      if (!existingPending[0]) {
        const [createdRefund] = await db
          .insert(refundRequests)
          .values({
            id: `refreq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            orderId: orderRow.id,
            vendorId: orderRow.vendorId,
            buyerUid: orderRow.buyerUid,
            method: 'manual_bank_transfer',
            status: 'pending',
            amountNaira: Math.round(orderRow.totalAmount),
            currency: 'NGN',
            reason: `Pre-order sourcing failed: ${parsed.data.reason}`,
            requestedByUid: req.auth!.user.uid,
            isDemo: orderRow.isDemo,
            environment: resolveAppEnvironment(),
          })
          .returning();
        refundRequestRow = createdRefund;
      } else {
        refundRequestRow = existingPending[0];
      }
    }

    await db
      .update(ordersTable)
      .set({
        preorderStage: nextStage,
        refundStatus: refundRequestRow ? 'pending_approval' : orderRow.refundStatus,
        disputePaused: true,
        isActionRequired: true,
        updatedAt: new Date(),
      })
      .where(eq(ordersTable.id, orderRow.id));

    await insertNotificationIdempotent({
      recipientUid: orderRow.buyerUid,
      recipientRole: 'buyer',
      title: 'Pre-order Sourcing Update',
      message: `Your pre-order ${orderRow.orderNumber} could not be sourced (${parsed.data.reason}). It has been escalated to UrPlug Operations for refund approval.`,
      type: 'order',
      category: 'order',
      orderId: orderRow.id,
      dedupKey: `sourcing-failed-${orderRow.id}`,
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: isAdmin ? 'admin' : 'vendor',
      department: 'orders_operations',
      action: 'preorder_sourcing_failed',
      targetType: 'order',
      targetId: orderRow.id,
      afterState: { nextStage, refundRequestId: refundRequestRow?.id || null },
      reason: parsed.data.reason,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [orderRow.buyerUid],
      vendorIds: [orderRow.vendorId],
      adminStaff: true,
      isDemo: orderRow.isDemo,
      payload: {
        orderId: orderRow.id,
        preorderStage: nextStage,
        refundRequestId: refundRequestRow?.id || null,
      },
    });

    res.status(200).json({
      ok: true,
      preorderStage: nextStage,
      refundRequest: refundRequestRow,
      message: refundRequestRow
        ? 'Failed sourcing logged and pending refund request created under Maker-Checker approval.'
        : 'Failed sourcing logged and escalated to Admin review.',
    });
  } catch (err) {
    console.error('Sourcing failed error:', err);
    res.status(500).json({ error: 'Unable to record failed sourcing escalation.' });
  }
});

/**
 * Audited admin intervention endpoint for preorder/exception resolution.
 */
fulfilmentLifecycleRouter.post(
  '/admin/orders/:id/preorder-intervention',
  requireAuth(),
  async (req, res) => {
    try {
      if (!isOpsManager(req.auth!.staffProfile)) {
        res.status(403).json({ error: 'Forbidden: Operations Manager scope required.' });
        return;
      }

      const [orderRow] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, req.params.id))
        .limit(1);
      if (!orderRow) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const schema = z.object({
        action: z.enum([
          'escalate_review',
          'pause_payout',
          'resume_order',
          'cancel_queue_refund',
          'override_stage',
        ]),
        reason: z.string().min(6).max(500),
        targetStage: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid intervention.' });
        return;
      }

      let nextStage = orderRow.preorderStage;
      let disputePaused = orderRow.disputePaused;
      let refundStatus = orderRow.refundStatus;
      let refundRequest = null;

      if (parsed.data.action === 'escalate_review') {
        nextStage = 'awaiting_admin_review';
        disputePaused = true;
      } else if (parsed.data.action === 'pause_payout') {
        disputePaused = true;
      } else if (parsed.data.action === 'resume_order') {
        disputePaused = false;
        if (parsed.data.targetStage && (PREORDER_STAGES as readonly string[]).includes(parsed.data.targetStage)) {
          nextStage = parsed.data.targetStage;
        }
      } else if (parsed.data.action === 'override_stage' && parsed.data.targetStage) {
        nextStage = parsed.data.targetStage;
      } else if (parsed.data.action === 'cancel_queue_refund') {
        nextStage = 'cancelled_refund_pending';
        disputePaused = true;
        refundStatus = 'pending_approval';
        const existingRef = await db
          .select()
          .from(refundRequests)
          .where(eq(refundRequests.orderId, orderRow.id))
          .limit(1);
        if (!existingRef[0]) {
          const [createdRef] = await db
            .insert(refundRequests)
            .values({
              id: `refreq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
              orderId: orderRow.id,
              vendorId: orderRow.vendorId,
              buyerUid: orderRow.buyerUid,
              method: 'manual_bank_transfer',
              status: 'pending',
              amountNaira: Math.round(orderRow.totalAmount),
              currency: 'NGN',
              reason: `Admin intervention cancellation: ${parsed.data.reason}`,
              requestedByUid: req.auth!.user.uid,
              isDemo: orderRow.isDemo,
              environment: resolveAppEnvironment(),
            })
            .returning();
          refundRequest = createdRef;
        } else {
          refundRequest = existingRef[0];
        }
      }

      await db
        .update(ordersTable)
        .set({
          preorderStage: nextStage,
          disputePaused,
          refundStatus,
          isActionRequired: parsed.data.action !== 'resume_order',
          updatedAt: new Date(),
        })
        .where(eq(ordersTable.id, orderRow.id));

      await db.insert(orderShipmentEvents).values({
        id: `ose-adm-${crypto.randomUUID().slice(0, 10)}`,
        orderId: orderRow.id,
        fulfillmentGroupId: orderRow.fulfillmentGroupId,
        eventSource: 'admin',
        eventType: `admin_${parsed.data.action}`,
        title: `UrPlug Operations intervention (${parsed.data.action.replace(/_/g, ' ')})`,
        description: parsed.data.reason,
        actorUid: req.auth!.user.uid,
        actorRole: 'admin',
        isException: parsed.data.action === 'cancel_queue_refund' || parsed.data.action === 'escalate_review',
        isPlatformVerified: true,
      });

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'orders_operations',
        action: `admin_intervention_${parsed.data.action}`,
        targetType: 'order',
        targetId: orderRow.id,
        beforeState: { preorderStage: orderRow.preorderStage, disputePaused: orderRow.disputePaused },
        afterState: { preorderStage: nextStage, disputePaused, refundStatus },
        reason: parsed.data.reason,
      });

      emitRealtimeEvent({
        eventType: 'order.updated',
        recipientUids: [orderRow.buyerUid],
        vendorIds: [orderRow.vendorId],
        adminStaff: true,
        isDemo: orderRow.isDemo,
        payload: { orderId: orderRow.id, preorderStage: nextStage, action: parsed.data.action },
      });

      res.json({ ok: true, preorderStage: nextStage, disputePaused, refundStatus, refundRequest });
    } catch (err) {
      console.error('Admin preorder intervention error:', err);
      res.status(500).json({ error: 'Unable to apply admin intervention.' });
    }
  }
);

/**
 * Unified vendor order inbox supporting all 11 required queue filters + counts.
 */
fulfilmentLifecycleRouter.get('/vendor/orders/queue', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(403).json({ error: 'Forbidden: Vendor account required.' });
      return;
    }

    const filter = String(req.query.filter || 'all') as VendorOrderQueueFilter;
    const vendorOrders = state.orders.filter((o) => o.vendorId === vendorId);

    const queueKeys: VendorOrderQueueFilter[] = [
      'all',
      'ready_stock',
      'preorder',
      'awaiting_action',
      'sourcing',
      'ready_for_dispatch',
      'in_transit',
      'delayed',
      'completed',
      'cancelled',
      'disputed',
    ];
    const counts: Record<string, number> = {};
    for (const k of queueKeys) {
      counts[k] = vendorOrders.filter((o) => matchesVendorOrderQueue(o, k)).length;
    }

    const filtered = vendorOrders
      .filter((o) => matchesVendorOrderQueue(o, filter))
      .map((o) => ({
        ...o,
        isActionRequired: isOrderActionRequiredForVendor(o),
      }));

    res.json({
      ok: true,
      filter,
      counts,
      orders: filtered,
    });
  } catch (err) {
    console.error('Vendor order queue error:', err);
    res.status(500).json({ error: 'Unable to load vendor order queue.' });
  }
});

/**
 * Unified Admin fulfilment operations & separated analytics endpoint.
 * Strictly separates demo vs live (includeDemo=true required for demo rows)
 * and separately computes average sourcing duration vs domestic delivery duration.
 */
fulfilmentLifecycleRouter.get('/admin/fulfilment/overview', requireAuth(), async (req, res) => {
  try {
    if (!isOpsOrSuperAdmin(req.auth!.staffProfile)) {
      res.status(403).json({ error: 'Forbidden: Operations staff scope required.' });
      return;
    }

    const includeDemo = req.query.includeDemo === 'true';
    const fulfilmentFilter = String(req.query.fulfillmentType || 'all'); // all | ready_stock | preorder | mixed
    const state = await loadFullMarketplaceState();

    const baseOrders = includeDemo
      ? state.orders
      : state.orders.filter((o) => !o.isDemoTransaction);

    // Detect mixed parent checkouts (having both ready_stock & preorder child orders)
    const parentTypes = new Map<string, Set<string>>();
    for (const o of baseOrders) {
      if (!o.parentOrderId) continue;
      if (!parentTypes.has(o.parentOrderId)) parentTypes.set(o.parentOrderId, new Set());
      parentTypes.get(o.parentOrderId)!.add(o.fulfillmentType || 'ready_stock');
    }
    const mixedParentIds = new Set(
      Array.from(parentTypes.entries())
        .filter(([, set]) => set.has('ready_stock') && set.has('preorder'))
        .map(([id]) => id)
    );

    const filteredOrders = baseOrders.filter((o) => {
      if (fulfilmentFilter === 'ready_stock') return (o.fulfillmentType || 'ready_stock') === 'ready_stock';
      if (fulfilmentFilter === 'preorder') return o.fulfillmentType === 'preorder';
      if (fulfilmentFilter === 'mixed') return Boolean(o.parentOrderId && mixedParentIds.has(o.parentOrderId));
      return true;
    });

    const orderIds = filteredOrders.map((o) => o.id);
    const [pendingEvidence, pendingProposals, allRefunds] = await Promise.all([
      orderIds.length > 0
        ? db
            .select()
            .from(orderEvidenceRecords)
            .where(
              and(
                inArray(orderEvidenceRecords.orderId, orderIds),
                eq(orderEvidenceRecords.verificationStatus, 'vendor_submitted')
              )
            )
            .orderBy(desc(orderEvidenceRecords.createdAt))
        : Promise.resolve([]),
      orderIds.length > 0
        ? db
            .select()
            .from(preorderAlternativeProposals)
            .where(inArray(preorderAlternativeProposals.orderId, orderIds))
            .orderBy(desc(preorderAlternativeProposals.createdAt))
        : Promise.resolve([]),
      db
        .select()
        .from(refundRequests)
        .where(includeDemo ? undefined : eq(refundRequests.isDemo, false))
        .orderBy(desc(refundRequests.createdAt))
        .limit(100),
    ]);

    // Separate sourcing duration vs domestic delivery duration accurately
    const preorderDurationsDays: number[] = [];
    const domesticDeliveryHours: number[] = [];

    for (const o of filteredOrders) {
      if (o.fulfillmentType === 'preorder' && o.deliveredAt && o.createdAt) {
        const diffDays =
          (new Date(o.deliveredAt).getTime() - new Date(o.createdAt).getTime()) /
          (1000 * 60 * 60 * 24);
        if (diffDays >= 0 && diffDays < 365) preorderDurationsDays.push(diffDays);
      }
      if ((o.fulfillmentType || 'ready_stock') === 'ready_stock' && o.deliveredAt && o.createdAt) {
        const diffHrs =
          (new Date(o.deliveredAt).getTime() - new Date(o.createdAt).getTime()) / (1000 * 60 * 60);
        if (diffHrs >= 0 && diffHrs < 720) domesticDeliveryHours.push(diffHrs);
      }
    }

    const avgPreorderSourcingDays =
      preorderDurationsDays.length > 0
        ? Number(
            (
              preorderDurationsDays.reduce((a, b) => a + b, 0) / preorderDurationsDays.length
            ).toFixed(1)
          )
        : null;
    const avgReadyStockDeliveryHours =
      domesticDeliveryHours.length > 0
        ? Number(
            (
              domesticDeliveryHours.reduce((a, b) => a + b, 0) / domesticDeliveryHours.length
            ).toFixed(1)
          )
        : null;

    const escalations = filteredOrders.filter((o) => {
      const stage = String(o.preorderStage || '');
      return (
        (o.delayCount ?? 0) >= 2 ||
        ['sourcing_failed', 'mismatch_reported', 'alternative_rejected', 'awaiting_admin_review', 'cancelled_refund_pending'].includes(stage) ||
        Boolean(o.disputePaused)
      );
    });

    res.json({
      ok: true,
      datasetMode: includeDemo ? 'demo_included' : 'live_only',
      includeDemo,
      fulfillmentType: fulfilmentFilter,
      analytics: {
        totalOrders: filteredOrders.length,
        readyStockCount: baseOrders.filter((o) => (o.fulfillmentType || 'ready_stock') === 'ready_stock').length,
        preorderCount: baseOrders.filter((o) => o.fulfillmentType === 'preorder').length,
        mixedCheckoutParentCount: mixedParentIds.size,
        delayedPreorderCount: baseOrders.filter((o) => o.fulfillmentType === 'preorder' && (o.delayCount ?? 0) > 0).length,
        escalationCount: escalations.length,
        pendingEvidenceCount: pendingEvidence.length,
        pendingProposalCount: pendingProposals.filter((p) => p.status === 'pending_customer').length,
        pendingRefundCount: allRefunds.filter((r) => r.status === 'pending').length,
        avgPreorderSourcingDays,
        avgReadyStockDeliveryHours,
        sourcingSampleCount: preorderDurationsDays.length,
        deliverySampleCount: domesticDeliveryHours.length,
      },
      escalations: escalations.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        parentOrderId: o.parentOrderId,
        vendorId: o.vendorId,
        vendorName: o.vendorName,
        fulfillmentType: o.fulfillmentType || 'ready_stock',
        fulfillmentStatus: o.fulfillmentStatus,
        preorderStage: o.preorderStage,
        delayCount: o.delayCount ?? 0,
        disputePaused: o.disputePaused,
        totalAmount: o.totalAmount,
        isDemo: Boolean(o.isDemoTransaction),
        estimatedDeliveryStart: o.estimatedDeliveryStart,
        estimatedDeliveryEnd: o.estimatedDeliveryEnd,
        originalEstimatedDeliveryEnd: o.originalEstimatedDeliveryEnd,
      })),
      orders: filteredOrders.slice(0, 120).map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        parentOrderId: o.parentOrderId,
        isMixedChild: Boolean(o.parentOrderId && mixedParentIds.has(o.parentOrderId)),
        vendorId: o.vendorId,
        vendorName: o.vendorName,
        buyerName: o.buyerName,
        fulfillmentType: o.fulfillmentType || 'ready_stock',
        fulfillmentStatus: o.fulfillmentStatus,
        preorderStage: o.preorderStage,
        sourcingMode: o.sourcingMode,
        delayCount: o.delayCount ?? 0,
        totalAmount: o.totalAmount,
        paymentStatus: o.paymentStatus,
        disputePaused: o.disputePaused,
        isDemo: Boolean(o.isDemoTransaction),
        createdAt: o.createdAt,
      })),
      pendingEvidence,
      alternativeProposals: pendingProposals.slice(0, 50),
      refundRequests: allRefunds.slice(0, 50),
    });
  } catch (err) {
    console.error('Admin fulfilment overview error:', err);
    res.status(500).json({ error: 'Unable to load fulfilment overview.' });
  }
});
