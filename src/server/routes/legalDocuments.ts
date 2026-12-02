import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  legalAcceptances,
  legalDocumentVersions,
  privacyRightsRequests,
  users,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  assertNotReadOnlyAuditor,
  requireAdminSection,
  requireAuth,
} from '../../middleware/auth.ts';
import { canPublishLegalDocuments, isSuperAdminOrOwner } from '../governance.ts';
import {
  archiveLegalDocumentVersion,
  createLegalDocumentDraft,
  createPrivacyRightsRequest,
  detectUnresolvedPlaceholders,
  ensureLegalDocumentsSeeded,
  getActiveDocumentForPublicReader,
  getUserLegalAcceptanceSummary,
  listLegalDocumentsWithVersions,
  publishLegalDocumentVersion,
  recordLegalAcceptance,
  updateLegalDocumentDraft,
  type LegalDocumentDto,
  type LegalDocumentVersionDto,
} from '../legalDocuments.ts';
import { appendImmutableAuditLog, HttpDomainError } from '../repository.ts';

export const legalDocumentsRouter = Router();

function serializeVersion(v: LegalDocumentVersionDto | null) {
  if (!v) return null;
  return {
    ...v,
    markdownContent: v.contentMarkdown,
    effectiveDateLabel: v.effectiveDate || 'To be supplied by UrPlug',
  };
}

function serializeDocument(d: LegalDocumentDto) {
  const published = serializeVersion(d.publishedVersion);
  const draft = serializeVersion(d.latestDraftVersion);
  const audience =
    d.docType === 'vendor_terms'
      ? 'Vendors'
      : d.docType === 'customer_terms'
      ? 'Customers'
      : d.docType === 'biometric_notice'
      ? 'Verification Consent'
      : 'Customers & Vendors';

  return {
    id: d.id,
    slug: d.slug,
    docType: d.docType,
    title: d.title,
    description: d.description,
    summary: d.description,
    audience,
    isActive: true,
    requiresCounselReview: d.requiresCounselReview,
    currentPublishedVersionId: d.currentPublishedVersionId,
    isEditable: d.isEditable,
    hasPublishedVersion: Boolean(d.publishedVersion),
    publishedVersion: published,
    currentPublishedVersion: published,
    latestDraftVersion: draft,
    latestDraftPreview: !published ? draft : null,
    activeVersion: published || draft || serializeVersion(d.versions[0] || null),
    versions: d.versions.map((v) => serializeVersion(v)!),
  };
}

function serializePrivacyRequest(
  r: typeof privacyRightsRequests.$inferSelect,
  emailMap?: Map<string, string>
) {
  const normalizedStatus =
    r.status === 'submitted'
      ? 'pending'
      : r.status === 'declined'
      ? 'rejected'
      : r.status;
  return {
    id: r.id,
    userUid: r.userUid,
    email: emailMap?.get(r.userUid) || '',
    requestType: r.requestType,
    status: normalizedStatus,
    details: r.details,
    resolutionNotes: r.resolutionNotes,
    handledByUid: r.handledByUid,
    isDemo: r.isDemo,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    resolvedAt:
      r.status === 'completed' || r.status === 'declined' || r.status === 'rejected'
        ? r.updatedAt.toISOString()
        : null,
  };
}

// ========== PUBLIC & AUTHENTICATED LEGAL DOCUMENT READER ==========

legalDocumentsRouter.get('/legal/documents', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    await ensureLegalDocumentsSeeded();
    const docs = await listLegalDocumentsWithVersions();
    res.json({ ok: true, documents: docs.map(serializeDocument) });
  } catch (err) {
    console.error('List public legal docs error:', err);
    res.status(500).json({ error: 'Unable to load UrPlug legal documents.' });
  }
});

legalDocumentsRouter.get('/legal/documents/:slugOrId', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const result = await getActiveDocumentForPublicReader(String(req.params.slugOrId || ''));
    if (!result) {
      res.status(404).json({ error: 'Legal document not found.' });
      return;
    }
    res.json({
      ok: true,
      document: serializeDocument(result.document),
      activeVersion: serializeVersion(result.activeVersion),
      isDraftPreview: result.isDraftPreview,
    });
  } catch (err) {
    console.error('Read legal document error:', err);
    res.status(500).json({ error: 'Unable to load legal document.' });
  }
});

legalDocumentsRouter.get('/legal/my-acceptances', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const userType: 'customer' | 'vendor' =
      req.auth!.user.role.includes('seller') || req.auth!.user.role === 'vendor'
        ? 'vendor'
        : 'customer';
    const [summary, docs] = await Promise.all([
      getUserLegalAcceptanceSummary({ userUid: req.auth!.user.uid, userType }),
      listLegalDocumentsWithVersions(),
    ]);
    const docById = new Map(docs.map((d) => [d.id, d]));
    res.json({
      ok: true,
      acceptances: summary.acceptances,
      history: summary.acceptances,
      pendingReacceptances: summary.pendingReacceptances.map((p) => ({
        ...p,
        docType: docById.get(p.documentId)?.docType || 'customer_terms',
        publishedVersionId: p.versionId,
        publishedVersionNumber: p.versionNumber,
        effectiveDateLabel: p.effectiveDate || 'To be supplied by UrPlug',
      })),
    });
  } catch (err) {
    console.error('Legal acceptances summary error:', err);
    res.status(500).json({ error: 'Unable to load your legal acceptance history.' });
  }
});

legalDocumentsRouter.post('/legal/accept', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      documentId: z.string().min(2).max(120).optional(),
      slug: z.string().min(2).max(120).optional(),
      versionId: z.string().min(2).max(120).optional(),
      subjectRole: z.enum(['customer', 'vendor']).optional(),
      context: z.string().min(2).max(80).default('manual_acceptance'),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid legal acceptance payload.' });
      return;
    }

    const documentSlugOrId = parsed.data.documentId || parsed.data.slug;
    if (!documentSlugOrId) {
      res.status(400).json({ error: 'documentId or slug is required.' });
      return;
    }

    const derivedRole: 'customer' | 'vendor' =
      parsed.data.subjectRole ||
      (req.auth!.user.role.includes('seller') || req.auth!.user.role === 'vendor'
        ? 'vendor'
        : 'customer');

    const acceptance = await recordLegalAcceptance({
      userUid: req.auth!.user.uid,
      userType: derivedRole,
      documentSlugOrId,
      versionId: parsed.data.versionId,
      consentType: parsed.data.context,
      sessionMeta: {
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
      },
    });

    res.status(201).json({ ok: true, acceptance });
  } catch (err) {
    if (err instanceof HttpDomainError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Legal acceptance error:', err);
    res.status(500).json({ error: 'Unable to record legal acceptance.' });
  }
});

// ========== DATA SUBJECT / PRIVACY RIGHTS REQUESTS ==========

legalDocumentsRouter.get('/privacy/requests/me', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const rows = await db
      .select()
      .from(privacyRightsRequests)
      .where(eq(privacyRightsRequests.userUid, req.auth!.user.uid))
      .orderBy(desc(privacyRightsRequests.createdAt));

    const emailMap = new Map([[req.auth!.user.uid, req.auth!.user.email]]);
    res.json({
      ok: true,
      requests: rows.map((r) => serializePrivacyRequest(r, emailMap)),
    });
  } catch (err) {
    console.error('Get privacy requests error:', err);
    res.status(500).json({ error: 'Unable to load privacy rights requests.' });
  }
});

legalDocumentsRouter.post('/privacy/requests', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      requestType: z.enum([
        'access',
        'correction',
        'deletion',
        'restriction',
        'withdraw_consent',
        'objection',
      ]),
      details: z.string().min(8).max(1500),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error:
          parsed.error.issues[0]?.message ||
          'Provide requestType and details (at least 8 characters).',
      });
      return;
    }

    const created = await createPrivacyRightsRequest({
      userUid: req.auth!.user.uid,
      requestType: parsed.data.requestType,
      details: parsed.data.details,
      isDemo: req.auth!.user.email?.endsWith('.demo') || false,
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: req.auth!.user.role.includes('seller') ? 'vendor' : 'buyer',
      department: 'support_disputes',
      action: 'privacy_rights_request_submitted',
      targetType: 'privacy_rights_request',
      targetId: created.id,
      afterState: { requestType: created.requestType, status: created.status },
      reason: `User submitted ${created.requestType} privacy request.`,
    });

    const emailMap = new Map([[req.auth!.user.uid, req.auth!.user.email]]);
    res.status(201).json({ ok: true, request: serializePrivacyRequest(created, emailMap) });
  } catch (err) {
    console.error('Submit privacy request error:', err);
    res.status(500).json({ error: 'Unable to submit privacy rights request.' });
  }
});

// ========== ADMIN LEGAL DOCUMENTS CMS & PRIVACY REQUEST QUEUE ==========

legalDocumentsRouter.get(
  '/admin/legal/documents',
  requireAdminSection('legal_documents', 'view'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      await ensureLegalDocumentsSeeded();
      const [docs, acceptancesRows] = await Promise.all([
        listLegalDocumentsWithVersions(),
        db.select().from(legalAcceptances).orderBy(desc(legalAcceptances.acceptedAt)).limit(200),
      ]);

      res.json({
        ok: true,
        documents: docs.map(serializeDocument),
        recentAcceptances: acceptancesRows.map((a) => ({
          ...a,
          subjectRole: a.userType,
          versionNumber: a.acceptedVersion,
          acceptanceContext: a.consentType,
          acceptedAt: a.acceptedAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('Admin legal docs list error:', err);
      res.status(500).json({ error: 'Unable to load legal documents CMS.' });
    }
  }
);

legalDocumentsRouter.post(
  '/admin/legal/documents/:id/drafts',
  requireAdminSection('legal_documents', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      if (!canPublishLegalDocuments(req.auth!.staffProfile)) {
        res.status(403).json({
          error: 'Forbidden: Only Legal / Content Admin or Super Admin may author legal document drafts.',
        });
        return;
      }

      const schema = z.object({
        versionNumber: z.string().min(1).max(40).optional(),
        markdownContent: z.string().min(40).max(120_000),
        changeSummary: z.string().max(400).optional().default('Updated legal draft'),
        effectiveDateLabel: z.string().max(120).optional(),
        requiresReacceptance: z.boolean().optional().default(false),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error:
            parsed.error.issues[0]?.message ||
            'Provide valid Markdown legal content (40+ chars).',
        });
        return;
      }

      const versionNumber =
        parsed.data.versionNumber?.trim() ||
        `v${Date.now().toString(36).slice(-5)}-draft`;

      const draft = await createLegalDocumentDraft({
        documentId: req.params.id,
        versionNumber,
        contentMarkdown: parsed.data.markdownContent,
        changeSummary: parsed.data.changeSummary,
        effectiveDate: parsed.data.effectiveDateLabel,
        requiresReacceptance: parsed.data.requiresReacceptance,
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      });

      res.status(201).json({ ok: true, version: serializeVersion(draft) });
    } catch (err) {
      if (err instanceof HttpDomainError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('Create legal draft error:', err);
      res.status(400).json({ error: (err as Error).message || 'Unable to create legal draft.' });
    }
  }
);

legalDocumentsRouter.patch(
  '/admin/legal/versions/:versionId',
  requireAdminSection('legal_documents', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      if (!canPublishLegalDocuments(req.auth!.staffProfile)) {
        res.status(403).json({
          error: 'Forbidden: Only Legal / Content Admin or Super Admin may edit legal drafts.',
        });
        return;
      }

      const schema = z.object({
        markdownContent: z.string().min(40).max(120_000).optional(),
        changeSummary: z.string().max(400).optional(),
        effectiveDateLabel: z.string().max(120).optional(),
        requiresReacceptance: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid legal draft update.' });
        return;
      }

      const updated = await updateLegalDocumentDraft({
        versionId: req.params.versionId,
        contentMarkdown: parsed.data.markdownContent,
        changeSummary: parsed.data.changeSummary,
        effectiveDate: parsed.data.effectiveDateLabel,
        requiresReacceptance: parsed.data.requiresReacceptance,
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      });

      res.json({ ok: true, version: serializeVersion(updated) });
    } catch (err) {
      if (err instanceof HttpDomainError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const msg = (err as Error).message || 'Unable to update legal draft.';
      const status = /immutable|only draft/i.test(msg) ? 409 : /not found/i.test(msg) ? 404 : 400;
      res.status(status).json({ error: msg });
    }
  }
);

legalDocumentsRouter.post(
  '/admin/legal/versions/:versionId/publish',
  requireAdminSection('legal_documents', 'mutate'),
  async (req, res) => {
    const schema = z.object({
      effectiveDateLabel: z.string().min(3).max(120).optional(),
      requiresReacceptance: z.boolean().optional(),
      changeSummary: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      if (!canPublishLegalDocuments(req.auth!.staffProfile)) {
        res.status(403).json({
          error: 'Forbidden: Only Legal / Content Admin or Super Admin may publish legal document versions.',
        });
        return;
      }

      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid publish options.' });
        return;
      }

      const published = await publishLegalDocumentVersion({
        versionId: req.params.versionId,
        effectiveDate: parsed.data.effectiveDateLabel,
        requiresReacceptance: parsed.data.requiresReacceptance,
        changeSummary: parsed.data.changeSummary,
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      });

      res.json({ ok: true, version: serializeVersion(published) });
    } catch (err) {
      if (err instanceof HttpDomainError) {
        let unresolvedPlaceholders: string[] = [];
        if (err.status === 422) {
          const rows = await db
            .select()
            .from(legalDocumentVersions)
            .where(eq(legalDocumentVersions.id, req.params.versionId))
            .limit(1);
          if (rows[0]) {
            unresolvedPlaceholders = detectUnresolvedPlaceholders(
              rows[0].contentMarkdown,
              parsed.success ? parsed.data.effectiveDateLabel ?? rows[0].effectiveDate : rows[0].effectiveDate
            );
          }
        }
        res.status(err.status).json({
          ok: false,
          error: err.message,
          unresolvedPlaceholders,
        });
        return;
      }
      console.error('Publish legal version error:', err);
      res.status(500).json({ error: 'Unable to publish legal document version.' });
    }
  }
);

legalDocumentsRouter.post(
  '/admin/legal/versions/:versionId/archive',
  requireAdminSection('legal_documents', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      if (!canPublishLegalDocuments(req.auth!.staffProfile)) {
        res.status(403).json({
          error: 'Forbidden: Only Legal / Content Admin or Super Admin may archive legal document versions.',
        });
        return;
      }
      const archived = await archiveLegalDocumentVersion({
        versionId: req.params.versionId,
        reason: String(req.body?.reason || 'Archived legal document version by admin.'),
        actorUid: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      });
      res.json({ ok: true, version: serializeVersion(archived) });
    } catch (err) {
      if (err instanceof HttpDomainError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(400).json({ error: (err as Error).message || 'Unable to archive legal document version.' });
    }
  }
);

legalDocumentsRouter.get(
  '/admin/privacy/requests',
  requireAdminSection('legal_documents', 'view'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const statusFilter = String(req.query.status || '').trim();
      const [rows, userRows] = await Promise.all([
        db.select().from(privacyRightsRequests).orderBy(desc(privacyRightsRequests.createdAt)),
        db.select({ uid: users.uid, email: users.email }).from(users),
      ]);
      const emailMap = new Map(userRows.map((u) => [u.uid, u.email]));

      const serialized = rows.map((r) => serializePrivacyRequest(r, emailMap));
      const filtered = statusFilter
        ? serialized.filter((r) => r.status === statusFilter)
        : serialized;
      res.json({
        ok: true,
        requests: filtered,
      });
    } catch (err) {
      console.error('Admin privacy requests error:', err);
      res.status(500).json({ error: 'Unable to load privacy rights requests.' });
    }
  }
);

legalDocumentsRouter.patch(
  '/admin/privacy/requests/:id',
  requireAdminSection('legal_documents', 'mutate'),
  async (req, res) => {
    try {
      if (!assertNotReadOnlyAuditor(req.auth!.staffProfile, res)) return;
      if (!canPublishLegalDocuments(req.auth!.staffProfile) && !isSuperAdminOrOwner(req.auth!.staffProfile)) {
        res.status(403).json({ error: 'Forbidden: Legal / Content Admin or Super Admin required.' });
        return;
      }

      const schema = z.object({
        status: z.enum(['pending', 'in_review', 'completed', 'rejected']),
        resolutionNotes: z.string().min(4).max(800),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide status and resolutionNotes (4+ chars).' });
        return;
      }

      const existing = await db
        .select()
        .from(privacyRightsRequests)
        .where(eq(privacyRightsRequests.id, req.params.id))
        .limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Privacy rights request not found.' });
        return;
      }

      const dbStatus = parsed.data.status === 'pending' ? 'submitted' : parsed.data.status;
      const [updated] = await db
        .update(privacyRightsRequests)
        .set({
          status: dbStatus,
          resolutionNotes: parsed.data.resolutionNotes,
          handledByUid: req.auth!.user.uid,
          updatedAt: new Date(),
        })
        .where(eq(privacyRightsRequests.id, existing[0].id))
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
        actorType: 'staff',
        department: 'technical_platform',
        action: 'privacy_rights_request_updated',
        targetType: 'privacy_rights_request',
        targetId: updated.id,
        beforeState: { status: existing[0].status },
        afterState: { status: updated.status },
        reason: parsed.data.resolutionNotes,
      });

      const userRow = await db
        .select({ uid: users.uid, email: users.email })
        .from(users)
        .where(eq(users.uid, updated.userUid))
        .limit(1);
      const emailMap = new Map(userRow.map((u) => [u.uid, u.email]));

      res.json({
        ok: true,
        request: serializePrivacyRequest(updated, emailMap),
      });
    } catch (err) {
      console.error('Update privacy request error:', err);
      res.status(500).json({ error: 'Unable to update privacy rights request.' });
    }
  }
);
