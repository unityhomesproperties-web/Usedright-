import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { Router } from 'express';
import { db } from '../../db/index.ts';
import { disputeEvidenceItems } from '../../db/schema.ts';
import {
  requireAuth,
  requireStaffScope,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import { scanMessageForDisallowedContent } from '../../utils/marketplace.ts';
import {
  adminJoinDisputeAndUpdate,
  adminModerateFlag,
  adminResolveDispute,
  adminUpdateWarrantyClaim,
  flagOffPlatformAttempt,
  openDisputeInChat,
  submitWarrantyClaim,
  vendorRespondWarrantyClaim,
} from '../../utils/transactionEngine.ts';
import {
  ALLOWED_CHAT_IMAGE_MIME_TYPES,
  ALLOWED_CHAT_VIDEO_MIME_TYPES,
  validateAttachmentUpload,
} from '../../utils/warranty.ts';
import {
  decodeBase64FilePayload,
  getFileAttachmentRecord,
  readStoredFileBuffer,
  recordFileAccessLog,
  storeFileAttachment,
  verifyBinaryMagicBytes,
} from '../fileStorage.ts';
import { reverseOrderCampaignEffects } from '../campaignEngine.ts';
import {
  hasStaffPermission,
  isSuperAdminOrOwner,
  requiresMakerChecker,
} from '../governance.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import { isDemoAccountEmail, isDemoModeAllowed } from '../environment.ts';
import {
  appendImmutableAuditLog,
  createMakerCheckerApproval,
  getMakerCheckerThresholds,
  loadFullMarketplaceState,
  resolveVendorOwnerUidFromState,
  sanitizeOrderForViewer,
  setSettingValue,
  upsertConversationAndMessage,
  upsertDisputeRecord,
  upsertModerationFlagRecord,
  upsertOrderRecord,
  upsertPaymentHoldRecord,
  upsertWarrantyClaimRecord,
} from '../repository.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import type {
  ChatAttachmentRecord,
  ChatEvidenceTag,
  ChatMessage,
  DisputeReason,
  DisputeResolutionType,
  DisputeStatus,
  WarrantyClaimCategory,
} from '../../types/marketplace.ts';

export const supportDisputesRouter = Router();

supportDisputesRouter.post('/conversations/:id/messages', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const conv = state.conversations.find((c) => c.id === req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Transaction conversation not found.' });
      return;
    }

    const body = req.body || {};
    const text = String(body.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }

    const isSupportStaff =
      hasStaffPermission(req.auth!.staffProfile, 'support_disputes', 'manage') ||
      isSuperAdminOrOwner(req.auth!.staffProfile);
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isDemoBuyer =
      isDemoModeAllowed() &&
      (Boolean(req.auth!.user.isDemo) || isDemoAccountEmail(req.auth!.user.email)) &&
      req.auth!.user.email === 'customer@usedright.demo';
    const isBuyerParticipant =
      conv.buyerId === req.auth!.user.uid ||
      (isDemoBuyer && conv.buyerId === 'buyer-user-1');
    const isVendorParticipant = vendorScope === conv.vendorId;

    if (!isSupportStaff && !isBuyerParticipant && !isVendorParticipant) {
      res.status(403).json({ error: 'Forbidden: Only transaction participants or Support staff may post messages.' });
      return;
    }

    const senderRole: ChatMessage['sender'] = isSupportStaff
      ? 'admin'
      : isVendorParticipant
      ? 'vendor'
      : 'buyer';

    if (senderRole === 'buyer' || senderRole === 'vendor') {
      const scan = scanMessageForDisallowedContent(text);
      if (!scan.isSafe) {
        const flagged = flagOffPlatformAttempt(state, {
          userId: req.auth!.user.uid,
          userName: req.auth!.user.name,
          userRole: senderRole,
          orderId: conv.orderId,
          orderNumber: conv.orderNumber,
          conversationId: conv.id,
          contentType: 'chat_text',
          flaggedContent: text,
          triggers: scan.triggers,
          riskLevel: scan.riskLevel,
        });
        const newestFlag = flagged.state.moderationFlags?.[0];
        if (newestFlag) await upsertModerationFlagRecord(newestFlag);

        if (scan.shouldBlock) {
          res.status(422).json({
            error: 'Message blocked by UrPlug Safety Filter: off-platform payment or contact bypass detected.',
            triggers: scan.triggers,
            riskLevel: scan.riskLevel,
          });
          return;
        }
      }
    }

    const msg: ChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomInt(100, 999)}`,
      sender: senderRole,
      senderLabel: isSupportStaff ? `${req.auth!.user.name} (UrPlug Support)` : req.auth!.user.name,
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      dateLabel: 'Today',
      isOfficialUpdate: Boolean(body.isOfficialUpdate && isSupportStaff),
    };

    const nextConv = {
      ...conv,
      lastMessage: msg.text,
      lastMessageTime: msg.timestamp,
      messages: [...conv.messages, msg],
    };

    await upsertConversationAndMessage(nextConv, msg, req.auth!.user.uid);

    const vendorOwnerUid = resolveVendorOwnerUidFromState(conv.vendorId, state.vendors as any);
    if (senderRole === 'buyer') {
      await insertNotificationIdempotent({
        recipientUid: vendorOwnerUid,
        recipientRole: 'vendor',
        title: `New buyer message: ${conv.listingTitle || conv.orderNumber || 'Inquiry'}`,
        message: `${req.auth!.user.name}: "${text.slice(0, 110)}${text.length > 110 ? '…' : ''}"`,
        type: 'dispute',
        category: 'message',
        conversationId: conv.id,
        orderId: conv.orderId,
        vendorId: conv.vendorId,
        actionLabel: 'Reply in Chat',
        dedupKey: `msg-notif-${msg.id}-vnd`,
      });
    } else if (senderRole === 'vendor') {
      await insertNotificationIdempotent({
        recipientUid: conv.buyerId,
        recipientRole: 'buyer',
        title: `Reply from ${conv.vendorName || req.auth!.user.name}`,
        message: `"${text.slice(0, 110)}${text.length > 110 ? '…' : ''}"`,
        type: 'dispute',
        category: 'message',
        conversationId: conv.id,
        orderId: conv.orderId,
        vendorId: conv.vendorId,
        actionLabel: 'Open Chat',
        dedupKey: `msg-notif-${msg.id}-buy`,
      });
    } else {
      await Promise.all([
        insertNotificationIdempotent({
          recipientUid: conv.buyerId,
          recipientRole: 'buyer',
          title: `UrPlug Support reply (${conv.orderNumber || 'Case'})`,
          message: `"${text.slice(0, 110)}${text.length > 110 ? '…' : ''}"`,
          type: 'dispute',
          category: 'message',
          conversationId: conv.id,
          orderId: conv.orderId,
          actionLabel: 'View Case',
          dedupKey: `msg-notif-${msg.id}-sup-buy`,
        }),
        insertNotificationIdempotent({
          recipientUid: vendorOwnerUid,
          recipientRole: 'vendor',
          title: `UrPlug Support message (${conv.orderNumber || 'Case'})`,
          message: `"${text.slice(0, 110)}${text.length > 110 ? '…' : ''}"`,
          type: 'dispute',
          category: 'message',
          conversationId: conv.id,
          orderId: conv.orderId,
          vendorId: conv.vendorId,
          actionLabel: 'View Case',
          dedupKey: `msg-notif-${msg.id}-sup-vnd`,
        }),
      ]);
    }

    emitRealtimeEvent({
      eventType: 'message.created',
      recipientUids: [conv.buyerId],
      vendorIds: [conv.vendorId],
      adminStaff: true,
      payload: {
        conversationId: conv.id,
        orderId: conv.orderId,
        messageId: msg.id,
        senderRole: msg.sender,
      },
    });

    res.json({ ok: true, message: msg, conversation: nextConv });
  } catch (err) {
    console.error('Send chat message error:', err);
    res.status(500).json({ error: 'Unable to persist chat message.' });
  }
});

supportDisputesRouter.post(
  '/chat/attachments',
  requireAuth(),
  express.json({ limit: '36mb' }),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const conversationId = String(body.conversationId || '');
      const orderId = body.orderId ? String(body.orderId) : undefined;
      const fileName = String(body.fileName || 'evidence-upload').replace(/[^a-zA-Z0-9._-]/g, '_');
      const mimeType = String(body.mimeType || '').toLowerCase().trim();
      const base64DataRaw = String(body.dataBase64 || '');
      const evidenceTag = (body.evidenceTag || 'general') as ChatEvidenceTag;
      const caption = body.caption ? String(body.caption) : '';

      const conv = state.conversations.find((c) => c.id === conversationId);
      const isSupportStaff =
        hasStaffPermission(req.auth!.staffProfile, 'support_disputes', 'manage') ||
        isSuperAdminOrOwner(req.auth!.staffProfile);
      const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
      const isDemoBuyer =
        isDemoModeAllowed() &&
        (Boolean(req.auth!.user.isDemo) || isDemoAccountEmail(req.auth!.user.email)) &&
        req.auth!.user.email === 'customer@usedright.demo';
      const isParticipant =
        Boolean(conv) &&
        (conv!.buyerId === req.auth!.user.uid ||
          (isDemoBuyer && conv!.buyerId === 'buyer-user-1') ||
          vendorScope === conv!.vendorId);

      if (!conv && !isSupportStaff) {
        res.status(404).json({ error: 'Transaction conversation not found.' });
        return;
      }
      if (!isSupportStaff && !isParticipant) {
        res.status(403).json({ error: 'Forbidden: Only chat participants may upload evidence.' });
        return;
      }

      if (!ALLOWED_CHAT_IMAGE_MIME_TYPES.has(mimeType) && !ALLOWED_CHAT_VIDEO_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported file type. Upload JPEG, PNG, WebP, MP4, or WebM only.' });
        return;
      }

      const buffer = decodeBase64FilePayload(base64DataRaw);
      const validation = validateAttachmentUpload({ fileName, mimeType, sizeBytes: buffer.length });
      if (!validation.valid || !validation.mediaType) {
        res.status(400).json({ error: validation.error || 'Invalid attachment size or format.' });
        return;
      }
      if (!verifyBinaryMagicBytes(buffer, mimeType)) {
        res.status(400).json({ error: 'File contents do not match declared JPEG/PNG/WebP/MP4/WebM signature.' });
        return;
      }

      const senderRole: 'buyer' | 'vendor' | 'admin' = isSupportStaff
        ? 'admin'
        : vendorScope === conv?.vendorId
        ? 'vendor'
        : 'buyer';

      const safetyScan = scanMessageForDisallowedContent(caption, { fileName });
      if (!safetyScan.isSafe && (senderRole === 'buyer' || senderRole === 'vendor')) {
        const flagged = flagOffPlatformAttempt(state, {
          userId: req.auth!.user.uid,
          userName: req.auth!.user.name,
          userRole: senderRole,
          orderId,
          orderNumber: conv?.orderNumber,
          conversationId,
          contentType: 'chat_image',
          flaggedContent: `[Attachment: ${fileName}] ${caption}`.trim(),
          triggers: safetyScan.triggers,
          riskLevel: safetyScan.riskLevel,
        });
        const newestFlag = flagged.state.moderationFlags?.[0];
        if (newestFlag) await upsertModerationFlagRecord(newestFlag);

        if (safetyScan.shouldBlock) {
          res.status(422).json({
            error: 'Upload blocked by UrPlug Safety Filter: off-platform payment details detected.',
            triggers: safetyScan.triggers,
          });
          return;
        }
      }

      const attId = `att-${Date.now()}-${crypto.randomInt(1000, 9999)}`;
      await storeFileAttachment({
        id: attId,
        ownerUid: req.auth!.user.uid,
        fileName,
        mimeType,
        buffer,
        visibility: 'private_case',
        maxBytes: 25 * 1024 * 1024,
      });

      const activeDispute = orderId
        ? state.disputes.find((d) => d.orderId === orderId)
        : undefined;
      if (activeDispute) {
        await db
          .insert(disputeEvidenceItems)
          .values({
            id: `dev-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
            disputeId: activeDispute.id,
            uploadedByUid: req.auth!.user.uid,
            fileAttachmentId: attId,
            evidenceType: evidenceTag || 'general',
            description: caption || fileName,
          })
          .onConflictDoNothing();
      }

      const hasOpenClaimOrDispute = Boolean(
        orderId &&
          (Boolean(activeDispute) ||
            (state.warrantyClaims || []).some((w) => w.orderId === orderId))
      );

      const clientRecord: ChatAttachmentRecord = {
        id: attId,
        conversationId,
        orderId,
        senderRole,
        senderId: req.auth!.user.uid,
        mediaType: validation.mediaType,
        mimeType,
        fileName,
        sizeBytes: buffer.length,
        url: `/api/chat/attachments/${attId}`,
        evidenceTag,
        uploadedAt: new Date().toISOString(),
        immutableLocked: hasOpenClaimOrDispute,
      };

      res.json({ ok: true, attachment: clientRecord });
    } catch (err) {
      console.error('Chat attachment error:', err);
      res.status(500).json({ error: 'Unable to store chat attachment.' });
    }
  }
);

supportDisputesRouter.get('/chat/attachments/:id', requireAuth(), async (req, res) => {
  try {
    const att = await getFileAttachmentRecord(req.params.id);
    if (!att) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const convId =
      (att as any).legacyConversationId ||
      state.conversations.find((c) =>
        c.messages.some((m) => (m.mediaAttachments || []).some((a) => a.id === req.params.id))
      )?.id;
    const conv = convId ? state.conversations.find((c) => c.id === convId) : undefined;
    const isSupportStaff =
      hasStaffPermission(req.auth!.staffProfile, 'support_disputes', 'view') ||
      isSuperAdminOrOwner(req.auth!.staffProfile);
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isDemoBuyer =
      isDemoModeAllowed() &&
      (Boolean(req.auth!.user.isDemo) || isDemoAccountEmail(req.auth!.user.email)) &&
      req.auth!.user.email === 'customer@usedright.demo';
    const isParticipant =
      att.ownerUid === req.auth!.user.uid ||
      (Boolean(conv) &&
        (conv!.buyerId === req.auth!.user.uid ||
          (isDemoBuyer && conv!.buyerId === 'buyer-user-1') ||
          vendorScope === conv!.vendorId));

    if (!isSupportStaff && !isParticipant) {
      res.status(403).json({ error: 'Forbidden: Only transaction participants or Support may view evidence.' });
      return;
    }

    const scanStatus = String((att as any).scanStatus || 'unscanned').toLowerCase();
    if (scanStatus === 'infected' || scanStatus === 'quarantined' || scanStatus === 'failed') {
      res.status(403).json({
        error: 'This attachment failed security scanning and is quarantined.',
        scanStatus,
      });
      return;
    }
    if (scanStatus === 'pending') {
      res.status(423).json({
        error: 'This attachment is awaiting antivirus scanning and is temporarily unavailable.',
        scanStatus,
      });
      return;
    }

    const buffer = await readStoredFileBuffer(att.storageKey);
    if (!buffer) {
      res.status(404).json({ error: 'Stored evidence file not found on server.' });
      return;
    }

    await recordFileAccessLog({
      fileId: att.id,
      actorUid: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || req.auth!.user.role,
      reason: 'Chat or dispute evidence viewed',
    }).catch(() => {});

    const resolvedMime = String(att.mimeType || 'application/octet-stream').toLowerCase();
    res.setHeader('Content-Type', resolvedMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-UrPlug-Scan-Status', scanStatus);
    if (!resolvedMime.startsWith('image/') && !resolvedMime.startsWith('video/')) {
      const safeName = String(att.storageKey || att.id).replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    res.send(buffer);
  } catch (err) {
    console.error('Get attachment error:', err);
    res.status(500).json({ error: 'Unable to retrieve attachment.' });
  }
});

supportDisputesRouter.post('/orders/:id/warranty-claim', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const isDemoBuyer =
      isDemoModeAllowed() &&
      (Boolean(req.auth!.user.isDemo) || isDemoAccountEmail(req.auth!.user.email)) &&
      req.auth!.user.email === 'customer@usedright.demo';
    const ownerMatch =
      order.buyerId === req.auth!.user.uid ||
      (isDemoBuyer && order.buyerId === 'buyer-user-1');
    if (!ownerMatch) {
      res.status(403).json({ error: 'Forbidden: Only the verified buyer may open a warranty claim.' });
      return;
    }

    const body = req.body || {};
    const claimRes = submitWarrantyClaim(state, {
      orderId: req.params.id,
      buyerId: order.buyerId,
      buyerName: req.auth!.user.name,
      issueCategory: body.issueCategory as WarrantyClaimCategory,
      description: String(body.description || ''),
      attachmentNames: Array.isArray(body.attachmentNames) ? body.attachmentNames : undefined,
      attachmentPreviews: Array.isArray(body.attachmentPreviews) ? body.attachmentPreviews : undefined,
    });

    if (claimRes.error || !claimRes.claim) {
      res.status(400).json({ error: claimRes.error || 'Could not submit warranty claim.' });
      return;
    }

    await upsertWarrantyClaimRecord(claimRes.claim);
    const updatedOrder = claimRes.state.orders.find((o) => o.id === req.params.id);
    if (updatedOrder) await upsertOrderRecord(updatedOrder);

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      department: 'support_disputes',
      action: 'warranty_claim_opened',
      targetType: 'warranty_claim',
      targetId: claimRes.claim.id,
      afterState: { claimNumber: claimRes.claim.claimNumber, issueCategory: claimRes.claim.issueCategory },
      reason: String(body.description || 'Customer submitted hardware warranty claim.'),
    });

    const vendorOwnerUid = resolveVendorOwnerUidFromState(order.vendorId, state.vendors as any);
    await insertNotificationIdempotent({
      recipientUid: vendorOwnerUid,
      recipientRole: 'vendor',
      title: `New warranty claim (${claimRes.claim.claimNumber})`,
      message: `${req.auth!.user.name} submitted a ${claimRes.claim.issueCategory} claim for ${order.orderNumber}. Respond within SLA.`,
      type: 'dispute',
      category: 'dispute',
      orderId: order.id,
      vendorId: order.vendorId,
      actionLabel: 'Review Warranty Claim',
      dedupKey: `wc-open-${claimRes.claim.id}`,
    });

    res.json({
      ok: true,
      claim: claimRes.claim,
      order: updatedOrder ? sanitizeOrderForViewer(updatedOrder, req.auth) : undefined,
    });
  } catch (err) {
    console.error('Warranty claim error:', err);
    res.status(500).json({ error: 'Unable to submit warranty claim.' });
  }
});

supportDisputesRouter.post(
  '/orders/:id/warranty-claim/:claimId/respond',
  requireAuth(),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const isSupportStaff =
        hasStaffPermission(req.auth!.staffProfile, 'support_disputes', 'manage') ||
        isSuperAdminOrOwner(req.auth!.staffProfile);

      if (isSupportStaff) {
        const nextState = adminUpdateWarrantyClaim(state, {
          claimId: req.params.claimId,
          adminName: req.auth!.user.name,
          status: body.status,
          resolutionSummary: body.resolutionSummary ? String(body.resolutionSummary) : undefined,
          adminNotes: body.adminNotes ? String(body.adminNotes) : undefined,
        });
        const updated = (nextState.warrantyClaims || []).find((c) => c.id === req.params.claimId);
        if (updated) {
          await upsertWarrantyClaimRecord(updated);
          await insertNotificationIdempotent({
            recipientUid: updated.buyerId,
            recipientRole: 'buyer',
            title: `Warranty claim update (${updated.claimNumber})`,
            message: `Support updated your claim status to ${updated.status}.`,
            type: 'dispute',
            category: 'dispute',
            orderId: updated.orderId,
            actionLabel: 'View Order',
            dedupKey: `wc-adm-${updated.id}-${updated.status}-${Date.now()}`,
          });
        }
        res.json({ ok: true, warrantyClaims: nextState.warrantyClaims });
        return;
      }

      const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
      if (!vendorScope) {
        res.status(403).json({ error: 'Forbidden: Vendor or Support authorization required.' });
        return;
      }

      const rspRes = vendorRespondWarrantyClaim(state, {
        claimId: req.params.claimId,
        vendorId: vendorScope,
        vendorName: req.auth!.user.name,
        proposedRemedy: body.proposedRemedy,
        vendorResponse: String(body.vendorResponse || ''),
        nextStatus: body.nextStatus,
      });

      if (rspRes.error) {
        res.status(rspRes.error.includes('Unauthorized') ? 403 : 400).json({ error: rspRes.error });
        return;
      }

      const updated = (rspRes.state.warrantyClaims || []).find((c) => c.id === req.params.claimId);
      if (updated) {
        await upsertWarrantyClaimRecord(updated);
        await insertNotificationIdempotent({
          recipientUid: updated.buyerId,
          recipientRole: 'buyer',
          title: `Vendor responded on ${updated.claimNumber}`,
          message: `Proposed remedy: ${updated.proposedRemedy || 'Reviewed'} · Status: ${updated.status}.`,
          type: 'dispute',
          category: 'dispute',
          orderId: updated.orderId,
          actionLabel: 'Review Response',
          dedupKey: `wc-vnd-${updated.id}-${updated.status}-${Date.now()}`,
        });
      }
      res.json({ ok: true, warrantyClaims: rspRes.state.warrantyClaims });
    } catch (err) {
      console.error('Warranty claim respond error:', err);
      res.status(500).json({ error: 'Unable to update warranty claim.' });
    }
  }
);

supportDisputesRouter.post('/disputes', requireAuth(), async (req, res) => {
  try {
    const state = await loadFullMarketplaceState();
    const body = req.body || {};
    const order = state.orders.find((o) => o.id === String(body.orderId || ''));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const isDemoBuyer =
      isDemoModeAllowed() &&
      (Boolean(req.auth!.user.isDemo) || isDemoAccountEmail(req.auth!.user.email)) &&
      req.auth!.user.email === 'customer@usedright.demo';
    const ownerMatch =
      order.buyerId === req.auth!.user.uid ||
      (isDemoBuyer && order.buyerId === 'buyer-user-1');
    if (!ownerMatch) {
      res.status(403).json({ error: 'Forbidden: Only the order buyer may open a dispute.' });
      return;
    }

    const orderConv = state.conversations.find((c) => c.orderId === order.id);
    const disputeResult = openDisputeInChat(state, {
      orderId: order.id,
      conversationId: orderConv?.id || '',
      reason: (body.reason || 'Product not as described') as DisputeReason,
      description: String(body.description || ''),
      requestedResolution: (body.requestedResolution || 'Full Refund to Customer') as DisputeResolutionType,
    });

    const createdDispute = disputeResult.dispute || disputeResult.state.disputes[0];
    if (createdDispute) await upsertDisputeRecord(createdDispute);
    const updatedOrder = disputeResult.state.orders.find((o) => o.id === order.id);
    if (updatedOrder) await upsertOrderRecord(updatedOrder);
    const updatedHold = disputeResult.state.paymentHolds.find((h) => h.orderId === order.id);
    if (updatedHold) await upsertPaymentHoldRecord(updatedHold);
    const updatedConv = disputeResult.state.conversations.find(
      (c) => c.id === createdDispute?.conversationId
    );
    if (updatedConv) {
      await upsertConversationAndMessage(
        updatedConv,
        updatedConv.messages[updatedConv.messages.length - 1],
        'system'
      );
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: 'buyer',
      department: 'support_disputes',
      action: 'dispute_opened',
      targetType: 'dispute',
      targetId: createdDispute?.id || order.id,
      afterState: { reason: createdDispute?.reason, orderNumber: order.orderNumber },
      reason: String(body.description || 'Customer opened an inspection dispute; funds frozen.'),
    });

    if (createdDispute) {
      const vendorOwnerUid = resolveVendorOwnerUidFromState(order.vendorId, state.vendors as any);
      await Promise.all([
        insertNotificationIdempotent({
          recipientUid: vendorOwnerUid,
          recipientRole: 'vendor',
          title: `Inspection dispute opened (${order.orderNumber})`,
          message: `Buyer reported "${createdDispute.reason}". Settlement hold paused pending review.`,
          type: 'dispute',
          category: 'dispute',
          orderId: order.id,
          conversationId: createdDispute.conversationId,
          vendorId: order.vendorId,
          actionLabel: 'Respond in Case Chat',
          dedupKey: `dsp-open-${createdDispute.id}-vnd`,
        }),
        insertNotificationIdempotent({
          recipientUid: 'admin-broadcast',
          recipientRole: 'admin',
          title: `New dispute case ${createdDispute.disputeNumber}`,
          message: `${order.orderNumber} flagged for "${createdDispute.reason}" — escrow hold paused.`,
          type: 'admin',
          category: 'dispute',
          orderId: order.id,
          conversationId: createdDispute.conversationId,
          actionLabel: 'Triage Case',
          dedupKey: `dsp-open-${createdDispute.id}-adm`,
        }),
      ]);
    }

    res.json({ ok: true, dispute: createdDispute });
  } catch (err) {
    console.error('Open dispute error:', err);
    res.status(500).json({ error: 'Unable to open dispute.' });
  }
});

supportDisputesRouter.post(
  '/admin/disputes/:id/update',
  requireStaffScope('support_disputes', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const next = adminJoinDisputeAndUpdate(state, {
        disputeId: req.params.id,
        adminName: req.auth!.user.name,
        newStatus: body.newStatus as DisputeStatus | undefined,
        publicMessage: body.publicMessage ? String(body.publicMessage) : undefined,
        internalNote: body.internalNote ? String(body.internalNote) : undefined,
      });

      const updated = next.disputes.find((d) => d.id === req.params.id);
      if (!updated) {
        res.status(404).json({ error: 'Dispute not found.' });
        return;
      }
      await upsertDisputeRecord(updated);
      const conv = next.conversations.find((c) => c.id === updated.conversationId);
      if (conv && body.publicMessage) {
        await upsertConversationAndMessage(
          conv,
          conv.messages[conv.messages.length - 1],
          req.auth!.user.uid
        );
      }

      const vendorOwnerUid = resolveVendorOwnerUidFromState(updated.vendorId, state.vendors as any);
      await Promise.all([
        insertNotificationIdempotent({
          recipientUid: updated.buyerId,
          recipientRole: 'buyer',
          title: `Dispute update (${updated.disputeNumber})`,
          message: `UrPlug Support updated case status to ${updated.status}.`,
          type: 'dispute',
          category: 'dispute',
          orderId: updated.orderId,
          conversationId: updated.conversationId,
          actionLabel: 'View Case',
          dedupKey: `dsp-upd-${updated.id}-${updated.status}-${Date.now()}-b`,
        }),
        insertNotificationIdempotent({
          recipientUid: vendorOwnerUid,
          recipientRole: 'vendor',
          title: `Dispute update (${updated.disputeNumber})`,
          message: `Support updated case status to ${updated.status}.`,
          type: 'dispute',
          category: 'dispute',
          orderId: updated.orderId,
          conversationId: updated.conversationId,
          vendorId: updated.vendorId,
          actionLabel: 'View Case',
          dedupKey: `dsp-upd-${updated.id}-${updated.status}-${Date.now()}-v`,
        }),
      ]);

      res.json({ ok: true, dispute: updated });
    } catch (err) {
      console.error('Dispute update error:', err);
      res.status(500).json({ error: 'Unable to update dispute.' });
    }
  }
);

supportDisputesRouter.post(
  '/admin/disputes/:id/resolve',
  requireStaffScope('support_disputes', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const dispute = state.disputes.find((d) => d.id === req.params.id);
      if (!dispute) {
        res.status(404).json({ error: 'Dispute not found.' });
        return;
      }

      const body = req.body || {};
      const decision = (body.decision === 'release_vendor' ? 'release_vendor' : 'refund_buyer') as
        | 'refund_buyer'
        | 'release_vendor';
      const outcomeSummary = String(body.outcomeSummary || '').trim();
      if (outcomeSummary.length < 6) {
        res.status(400).json({ error: 'Provide a clear resolution summary (6+ characters).' });
        return;
      }

      const order = state.orders.find((o) => o.id === dispute.orderId);
      const amountNaira = order?.totalAmount ?? 0;
      const thresholds = await getMakerCheckerThresholds();
      const mc = requiresMakerChecker({
        actionType: 'dispute_resolve',
        amountNaira,
        thresholds,
      });

      if (mc.required) {
        const approval = await createMakerCheckerApproval({
          actionType: 'dispute_resolve',
          department: 'support_disputes',
          targetType: 'dispute',
          targetId: dispute.id,
          makerUid: req.auth!.user.uid,
          makerName: req.auth!.user.name,
          makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
          amountNaira,
          beforeState: {
            disputeNumber: dispute.disputeNumber,
            status: dispute.status,
            orderNumber: dispute.orderNumber,
          },
          afterState: {
            disputeNumber: dispute.disputeNumber,
            status: 'Resolved',
            decision,
            outcomeSummary,
          },
          reason: outcomeSummary,
          supportingData: {
            orderId: dispute.orderId,
            triggerRule: mc.triggerRule,
          },
        });
        res.status(202).json({
          ok: true,
          queuedForApproval: true,
          approval,
          message: 'Dispute resolution with financial impact queued for Maker-Checker review.',
        });
        return;
      }

      const next = adminResolveDispute(state, {
        disputeId: dispute.id,
        adminName: req.auth!.user.name,
        decision,
        outcomeSummary,
      });

      const updatedDispute = next.disputes.find((d) => d.id === dispute.id)!;
      await upsertDisputeRecord(updatedDispute);
      const updatedOrder = next.orders.find((o) => o.id === dispute.orderId);
      if (updatedOrder) await upsertOrderRecord(updatedOrder);
      const updatedHold = next.paymentHolds.find((h) => h.orderId === dispute.orderId);
      if (updatedHold) await upsertPaymentHoldRecord(updatedHold);

      if (decision === 'refund_buyer' && updatedOrder) {
        await reverseOrderCampaignEffects({
          orderId: updatedOrder.id,
          parentOrderId: updatedOrder.parentOrderId,
          reason: outcomeSummary,
        });
      }

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'support_disputes',
        action: 'dispute_resolved',
        targetType: 'dispute',
        targetId: dispute.id,
        beforeState: { status: dispute.status },
        afterState: { status: 'Resolved', decision, outcomeSummary },
        reason: outcomeSummary,
      });

      const vendorOwnerUid = resolveVendorOwnerUidFromState(updatedDispute.vendorId, state.vendors as any);
      await Promise.all([
        insertNotificationIdempotent({
          recipientUid: updatedDispute.buyerId,
          recipientRole: 'buyer',
          title: `Dispute resolved (${updatedDispute.disputeNumber})`,
          message: outcomeSummary,
          type: 'dispute',
          category: 'dispute',
          orderId: updatedDispute.orderId,
          conversationId: updatedDispute.conversationId,
          actionLabel: 'View Resolution',
          dedupKey: `dsp-res-${updatedDispute.id}-b`,
        }),
        insertNotificationIdempotent({
          recipientUid: vendorOwnerUid,
          recipientRole: 'vendor',
          title: `Dispute resolved (${updatedDispute.disputeNumber})`,
          message: outcomeSummary,
          type: 'dispute',
          category: 'dispute',
          orderId: updatedDispute.orderId,
          conversationId: updatedDispute.conversationId,
          vendorId: updatedDispute.vendorId,
          actionLabel: 'View Resolution',
          dedupKey: `dsp-res-${updatedDispute.id}-v`,
        }),
      ]);

      emitRealtimeEvent({
        eventType: 'order.updated',
        recipientUids: [updatedDispute.buyerId],
        vendorIds: [updatedDispute.vendorId],
        adminStaff: true,
        payload: { orderId: updatedDispute.orderId, disputeId: updatedDispute.id, decision },
      });

      res.json({ ok: true, dispute: updatedDispute });
    } catch (err) {
      console.error('Dispute resolve error:', err);
      res.status(500).json({ error: 'Unable to resolve dispute.' });
    }
  }
);

supportDisputesRouter.get(
  '/admin/moderation',
  requireStaffScope('support_disputes', 'view'),
  async (_req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      res.json({
        ok: true,
        moderationFlags: state.moderationFlags || [],
        restrictedMessagingUserIds: state.restrictedMessagingUserIds || [],
      });
    } catch (err) {
      console.error('Moderation fetch error:', err);
      res.status(500).json({ error: 'Unable to load moderation queue.' });
    }
  }
);

supportDisputesRouter.post(
  '/admin/moderation/:flagId/action',
  requireStaffScope('support_disputes', 'manage'),
  async (req, res) => {
    try {
      const state = await loadFullMarketplaceState();
      const body = req.body || {};
      const action = (body.action || 'warn') as
        | 'warn'
        | 'restrict_messaging'
        | 'suspend_vendor'
        | 'dismiss';

      if (action === 'suspend_vendor') {
        const flag = (state.moderationFlags || []).find((f) => f.id === req.params.flagId);
        const thresholds = await getMakerCheckerThresholds();
        if (flag && thresholds.alwaysRequireHighRiskVendorActions) {
          const approval = await createMakerCheckerApproval({
            actionType: 'moderation_suspend',
            department: 'support_disputes',
            targetType: 'moderation_flag',
            targetId: flag.id,
            makerUid: req.auth!.user.uid,
            makerName: req.auth!.user.name,
            makerRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
            beforeState: { flagStatus: flag.status, userName: flag.userName },
            afterState: { action: 'suspend_vendor', flagStatus: 'Account Suspended' },
            reason: String(body.note || 'High-risk chat bypass suspension requested'),
          });
          res.status(202).json({
            ok: true,
            queuedForApproval: true,
            approval,
            message: 'Account suspension queued for second Checker review.',
          });
          return;
        }
      }

      const next = adminModerateFlag(state, {
        flagId: req.params.flagId,
        action,
        adminName: req.auth!.user.name,
        note: body.note ? String(body.note) : undefined,
      });

      const updatedFlag = (next.moderationFlags || []).find((f) => f.id === req.params.flagId);
      if (updatedFlag) await upsertModerationFlagRecord(updatedFlag);
      await setSettingValue(
        'restricted_messaging_uids',
        { items: next.restrictedMessagingUserIds || [] },
        req.auth!.user.uid
      );

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        department: 'support_disputes',
        action: 'moderation_action_taken',
        targetType: 'moderation_flag',
        targetId: req.params.flagId,
        afterState: { action, status: updatedFlag?.status },
        reason: String(body.note || `Moderation action: ${action}`),
      });

      res.json({
        ok: true,
        moderationFlags: next.moderationFlags,
        restrictedMessagingUserIds: next.restrictedMessagingUserIds,
      });
    } catch (err) {
      console.error('Moderation action error:', err);
      res.status(500).json({ error: 'Unable to apply moderation action.' });
    }
  }
);
