import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  campaignRedemptions,
  categories,
  categoryAttributes,
  fileAttachments,
  legalAcceptances,
  legalDocuments,
  legalDocumentVersions,
  listingChangeHistory,
  listingPriceHistory,
  listings as listingsTable,
  orderShipmentEvents,
  orders as ordersTable,
  platformSettings,
  preorderDelayRecords,
  preorderMilestones,
  promotionsCampaigns,
  vendors as vendorsTable,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  optionalAuth,
  requireAdminSection,
  requireAuth,
  resolveVendorOwnerIdForUser,
} from '../../middleware/auth.ts';
import { hasStaffPermission, isSuperAdminOrOwner, sanitizeListingForPublic } from '../governance.ts';
import {
  appendImmutableAuditLog,
  getSettingValue,
  loadFullMarketplaceState,
  setSettingValue,
} from '../repository.ts';
import {
  ensureLegalDocumentsSeeded,
  recordLegalAcceptance,
} from '../legalDocuments.ts';
import { insertNotificationIdempotent } from '../wishlistNotifications.ts';
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  CATEGORY_ATTRIBUTE_SCHEMAS,
  CONDITION_CLASSIFICATIONS,
  COSMETIC_GRADE_DEFINITIONS,
  expandMarketplaceSearchQuery,
  getAdaptiveFilterKeysForCategory,
  getCategoryAttributeSchema,
  validateCategoryAttributes,
  type ConditionClassification,
} from '../../utils/categorySchemas.ts';
import {
  PREORDER_MAX_DELAY_EXTENSIONS,
  PREORDER_POLICY_SLUGS,
  PREORDER_STAGE_DEFINITIONS,
  PREORDER_STAGES,
  PROPOSED_PREORDER_FEE_CONFIG,
  canVendorPublishPreorder,
  estimatePreorderProposedFees,
  validatePreorderListingMeta,
  validatePreorderStageTransition,
  type PreorderFeePolicyRecord,
  type PreorderStage,
} from '../../utils/preorderEngine.ts';
import {
  validatePreorderStageTransition as validateFulfilmentPreorderTransition,
  type SourcingMode,
} from '../../utils/fulfilmentEngine.ts';
import { CATEGORY_TAXONOMY } from '../../utils/taxonomyAndCompatibility.ts';
import { FEE_CONFIG_VERSION } from '../../utils/marketplace.ts';

export const productUpgradeRouter = Router();

const NEW_CATEGORIES_SEED = [
  {
    id: 'cat-monitors',
    slug: 'monitors',
    label: 'Monitors & Displays',
    description: 'Gaming, studio, ultrawide, and productivity monitors with panel, resolution, refresh rate, and pixel checks.',
    brandNewEnabled: true,
    displayOrder: 9,
    isActive: true,
  },
  {
    id: 'cat-networking',
    slug: 'networking',
    label: 'Networking',
    description: 'Wi-Fi routers, mesh systems, 5G/4G modems, and Starlink kits with carrier-lock disclosure.',
    brandNewEnabled: true,
    displayOrder: 10,
    isActive: true,
  },
  {
    id: 'cat-storage',
    slug: 'storage',
    label: 'Storage Drives',
    description: 'External SSDs, NVMe drives, SD/CFexpress cards, and NAS drives with SMART/health disclosure.',
    brandNewEnabled: true,
    displayOrder: 11,
    isActive: true,
  },
];

let upgradeSeedPromise: Promise<void> | null = null;

export async function ensureProductUpgradeSeeded(): Promise<void> {
  if (upgradeSeedPromise) return upgradeSeedPromise;
  upgradeSeedPromise = (async () => {
    try {
      for (const cat of NEW_CATEGORIES_SEED) {
        await db.insert(categories).values(cat).onConflictDoNothing();
      }
      // Ensure inactive proposed preorder fee policy exists without touching live fee_config (2026.4)
      const existingPreorderFee = await db
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, 'preorder_fee_config'))
        .limit(1);
      if (existingPreorderFee.length === 0) {
        await db
          .insert(platformSettings)
          .values({
            key: 'preorder_fee_config',
            value: PROPOSED_PREORDER_FEE_CONFIG as unknown as Record<string, unknown>,
            updatedBy: 'system',
          })
          .onConflictDoNothing();
      }
      // Seed default category_attributes rows (idempotent)
      const existingCats = await db.select().from(categories);
      const catIdBySlug = new Map(existingCats.map((c) => [c.slug, c.id]));
      for (const [slug, fields] of Object.entries(CATEGORY_ATTRIBUTE_SCHEMAS)) {
        const categoryId = catIdBySlug.get(slug);
        if (!categoryId) continue;
        for (let i = 0; i < fields.length; i++) {
          const f = fields[i];
          await db
            .insert(categoryAttributes)
            .values({
              id: `catattr-${slug}-${f.key}`,
              categoryId,
              key: f.key,
              label: f.label,
              fieldType: f.fieldType,
              optionsJson: f.options || [],
              isRequired: Boolean(f.required),
              isFilterable: Boolean(f.filterable),
              helpText: f.helpText || '',
              groupName: f.groupName || 'Specifications',
              displayOrder: i,
              isActive: true,
            })
            .onConflictDoNothing();
        }
      }
    } catch (err) {
      upgradeSeedPromise = null;
      throw err;
    }
  })();
  return upgradeSeedPromise;
}

export async function hasUserAcceptedPolicySlug(userUid: string, slug: string): Promise<{
  accepted: boolean;
  versionId: string | null;
  versionNumber: string | null;
  documentId: string | null;
}> {
  await ensureLegalDocumentsSeeded();
  const [doc] = await db
    .select()
    .from(legalDocuments)
    .where(eq(legalDocuments.slug, slug))
    .limit(1);
  if (!doc) {
    return { accepted: false, versionId: null, versionNumber: null, documentId: null };
  }
  const rows = await db
    .select()
    .from(legalAcceptances)
    .where(and(eq(legalAcceptances.userUid, userUid), eq(legalAcceptances.documentId, doc.id)))
    .orderBy(desc(legalAcceptances.acceptedAt));
  if (rows.length === 0) {
    return { accepted: false, versionId: doc.currentPublishedVersionId, versionNumber: null, documentId: doc.id };
  }
  if (doc.currentPublishedVersionId) {
    const matched = rows.find((r) => r.versionId === doc.currentPublishedVersionId);
    return {
      accepted: Boolean(matched),
      versionId: doc.currentPublishedVersionId,
      versionNumber: matched?.acceptedVersion || null,
      documentId: doc.id,
    };
  }
  // Draft-only policy during pre-launch staging: allow acceptance of latest record
  return {
    accepted: true,
    versionId: rows[0].versionId,
    versionNumber: rows[0].acceptedVersion,
    documentId: doc.id,
  };
}

// ==================== 1. CATEGORY & ATTRIBUTE SCHEMA APIs ====================

productUpgradeRouter.get('/catalogue/categories-schema', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    await ensureProductUpgradeSeeded();
    const catRows = await db.select().from(categories);
    const attrRows = await db.select().from(categoryAttributes);

    const attrsByCategoryId = new Map<string, typeof attrRows>();
    for (const a of attrRows) {
      if (!a.isActive) continue;
      const list = attrsByCategoryId.get(a.categoryId) || [];
      list.push(a);
      attrsByCategoryId.set(a.categoryId, list);
    }

    const enriched = catRows
      .filter((c) => c.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => {
        const dbAttrs = (attrsByCategoryId.get(c.id) || []).sort(
          (x, y) => x.displayOrder - y.displayOrder
        );
        const taxonomyEntry = CATEGORY_TAXONOMY[c.slug];
        return {
          id: c.id,
          slug: c.slug,
          label: c.label,
          description: c.description || '',
          brandNewEnabled: c.brandNewEnabled,
          subcategories: taxonomyEntry?.subcategories || [],
          adaptiveFilterKeys: getAdaptiveFilterKeysForCategory(c.slug),
          attributes:
            dbAttrs.length > 0
              ? dbAttrs.map((a) => ({
                  id: a.id,
                  key: a.key,
                  label: a.label,
                  fieldType: a.fieldType,
                  options: a.optionsJson || [],
                  required: a.isRequired,
                  filterable: a.isFilterable,
                  helpText: a.helpText || '',
                  groupName: a.groupName || 'Specifications',
                }))
              : getCategoryAttributeSchema(c.slug),
        };
      });

    res.json({
      ok: true,
      categories: enriched,
      conditionClassifications: CONDITION_CLASSIFICATIONS,
      cosmeticGradeDefinitions: COSMETIC_GRADE_DEFINITIONS,
      preorderStages: PREORDER_STAGE_DEFINITIONS,
    });
  } catch (err) {
    console.error('Get categories schema error:', err);
    res.status(500).json({ error: 'Unable to load category schema configuration.' });
  }
});

productUpgradeRouter.post(
  '/admin/categories',
  requireAdminSection('orders'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      await ensureProductUpgradeSeeded();
      const schema = z.object({
        slug: z.string().min(2).max(48).regex(/^[a-z0-9_]+$/),
        label: z.string().min(2).max(80),
        description: z.string().max(400).optional().default(''),
        brandNewEnabled: z.boolean().optional().default(false),
        displayOrder: z.number().int().min(0).max(500).optional().default(50),
        isActive: z.boolean().optional().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid category payload.' });
        return;
      }
      const id = `cat-${parsed.data.slug}`;
      await db
        .insert(categories)
        .values({
          id,
          slug: parsed.data.slug,
          label: parsed.data.label,
          description: parsed.data.description,
          brandNewEnabled: parsed.data.brandNewEnabled,
          displayOrder: parsed.data.displayOrder,
          isActive: parsed.data.isActive,
        })
        .onConflictDoUpdate({
          target: categories.id,
          set: {
            label: parsed.data.label,
            description: parsed.data.description,
            brandNewEnabled: parsed.data.brandNewEnabled,
            displayOrder: parsed.data.displayOrder,
            isActive: parsed.data.isActive,
            updatedAt: new Date(),
          },
        });
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        department: 'orders_operations',
        action: 'category_upserted',
        targetType: 'category',
        targetId: id,
        afterState: parsed.data as Record<string, unknown>,
        reason: `Admin upserted category "${parsed.data.label}"`,
      });
      res.status(201).json({ ok: true, id, category: parsed.data });
    } catch (err) {
      console.error('Admin upsert category error:', err);
      res.status(500).json({ error: 'Unable to save category.' });
    }
  }
);

productUpgradeRouter.post(
  '/admin/category-attributes',
  requireAdminSection('orders'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      await ensureProductUpgradeSeeded();
      const schema = z.object({
        categorySlug: z.string().min(2).max(48),
        key: z.string().min(2).max(60).regex(/^[a-zA-Z0-9_]+$/),
        label: z.string().min(2).max(100),
        fieldType: z.enum(['text', 'textarea', 'number', 'boolean', 'select', 'multi_select', 'games_list', 'parts_list']),
        options: z.array(z.string().max(100)).max(60).optional().default([]),
        required: z.boolean().optional().default(false),
        filterable: z.boolean().optional().default(false),
        helpText: z.string().max(400).optional().default(''),
        groupName: z.string().max(80).optional().default('Specifications'),
        displayOrder: z.number().int().min(0).max(500).optional().default(20),
        isActive: z.boolean().optional().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid category attribute payload.' });
        return;
      }
      const [cat] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, parsed.data.categorySlug))
        .limit(1);
      if (!cat) {
        res.status(404).json({ error: `Category "${parsed.data.categorySlug}" not found.` });
        return;
      }
      const id = `catattr-${cat.slug}-${parsed.data.key}`;
      await db
        .insert(categoryAttributes)
        .values({
          id,
          categoryId: cat.id,
          key: parsed.data.key,
          label: parsed.data.label,
          fieldType: parsed.data.fieldType,
          optionsJson: parsed.data.options,
          isRequired: parsed.data.required,
          isFilterable: parsed.data.filterable,
          helpText: parsed.data.helpText,
          groupName: parsed.data.groupName,
          displayOrder: parsed.data.displayOrder,
          isActive: parsed.data.isActive,
        })
        .onConflictDoUpdate({
          target: categoryAttributes.id,
          set: {
            label: parsed.data.label,
            fieldType: parsed.data.fieldType,
            optionsJson: parsed.data.options,
            isRequired: parsed.data.required,
            isFilterable: parsed.data.filterable,
            helpText: parsed.data.helpText,
            groupName: parsed.data.groupName,
            displayOrder: parsed.data.displayOrder,
            isActive: parsed.data.isActive,
            updatedAt: new Date(),
          },
        });
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        department: 'orders_operations',
        action: 'category_attribute_upserted',
        targetType: 'category_attribute',
        targetId: id,
        afterState: parsed.data as Record<string, unknown>,
        reason: `Admin configured attribute "${parsed.data.label}" for ${cat.slug}`,
      });
      res.status(201).json({ ok: true, id });
    } catch (err) {
      console.error('Upsert category attribute error:', err);
      res.status(500).json({ error: 'Unable to save category attribute.' });
    }
  }
);

// ==================== 2. PREORDER FEE POLICY (STRICTLY INACTIVE BY DEFAULT) ====================

productUpgradeRouter.get('/preorder/fee-policy', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    await ensureProductUpgradeSeeded();
    const policy = await getSettingValue<PreorderFeePolicyRecord>(
      'preorder_fee_config',
      PROPOSED_PREORDER_FEE_CONFIG
    );
    const sampleEstimate = estimatePreorderProposedFees(100_000, policy);
    res.json({
      ok: true,
      liveFeeScheduleVersion: FEE_CONFIG_VERSION,
      preorderFeePolicy: {
        ...PROPOSED_PREORDER_FEE_CONFIG,
        ...policy,
        active: Boolean(policy?.active === true && policy?.approvalStatus === 'approved'),
      },
      sampleEstimateAt100k: sampleEstimate,
    });
  } catch (err) {
    console.error('Get preorder fee policy error:', err);
    res.status(500).json({ error: 'Unable to load preorder fee policy.' });
  }
});

productUpgradeRouter.put(
  '/admin/preorder/fee-policy',
  requireAuth(),
  async (req, res) => {
    try {
      if (!isSuperAdminOrOwner(req.auth!.staffProfile)) {
        res.status(403).json({ error: 'Forbidden: Only Super Admin may configure proposed preorder fee schedules.' });
        return;
      }
      const schema = z.object({
        version: z.string().min(3).max(60),
        customerFeeRate: z.number().finite().min(0).max(0.05),
        customerFeeMinNaira: z.number().int().min(0).max(20_000),
        customerFeeMaxNaira: z.number().int().min(0).max(50_000),
        vendorFeeRate: z.number().finite().min(0).max(0.05),
        vendorFeeMinNaira: z.number().int().min(0).max(3_000),
        vendorFeeMaxNaira: z.number().int().min(0).max(3_000),
        note: z.string().max(400).optional(),
        reason: z.string().min(5).max(300),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error:
            parsed.error.issues[0]?.message ||
            'Invalid preorder fee policy parameters. Pre-order vendor fee cannot exceed the ₦3,000 absolute maximum.',
        });
        return;
      }
      if (parsed.data.customerFeeMinNaira > parsed.data.customerFeeMaxNaira || parsed.data.vendorFeeMinNaira > parsed.data.vendorFeeMaxNaira) {
        res.status(400).json({ error: 'Minimum fee cannot exceed maximum cap.' });
        return;
      }
      const before = await getSettingValue<PreorderFeePolicyRecord>(
        'preorder_fee_config',
        PROPOSED_PREORDER_FEE_CONFIG
      );
      // Force active: false on direct edits; live activation requires separate approved Maker-Checker governance
      const next: PreorderFeePolicyRecord = {
        version: parsed.data.version,
        active: false,
        approvalStatus: 'pending_approval',
        customerFeeRate: parsed.data.customerFeeRate,
        customerFeeMinNaira: parsed.data.customerFeeMinNaira,
        customerFeeMaxNaira: parsed.data.customerFeeMaxNaira,
        vendorFeeRate: parsed.data.vendorFeeRate,
        vendorFeeMinNaira: parsed.data.vendorFeeMinNaira,
        vendorFeeMaxNaira: parsed.data.vendorFeeMaxNaira,
        deliveryExcluded: true,
        note: parsed.data.note || 'Updated draft — kept INACTIVE pending formal commercial/legal approval.',
      };
      await setSettingValue('preorder_fee_config', next as unknown as Record<string, unknown>, req.auth!.user.uid);
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        department: 'finance_payments',
        action: 'preorder_fee_policy_draft_updated',
        targetType: 'platform_settings',
        targetId: 'preorder_fee_config',
        beforeState: before as unknown as Record<string, unknown>,
        afterState: next as unknown as Record<string, unknown>,
        reason: parsed.data.reason,
      });
      res.json({ ok: true, preorderFeePolicy: next });
    } catch (err) {
      console.error('Update preorder fee policy error:', err);
      res.status(500).json({ error: 'Unable to update preorder fee policy draft.' });
    }
  }
);

// ==================== 3. VENDOR OPERATING MODEL & PREORDER POLICY STATUS ====================

productUpgradeRouter.get('/vendor/operating-profile', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(404).json({ error: 'No vendor profile linked to this account.' });
      return;
    }
    const [row] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1);
    if (!row) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    const agreement = await hasUserAcceptedPolicySlug(req.auth!.user.uid, PREORDER_POLICY_SLUGS.vendor);
    const gate = canVendorPublishPreorder({
      operatingModel: row.operatingModel,
      preorderEnabled: row.preorderEnabled,
      hasAcceptedPreorderAgreement: agreement.accepted,
      suspended: row.suspended,
    });
    res.json({
      ok: true,
      vendorId: row.id,
      operatingModel: row.operatingModel,
      country: row.country,
      jurisdictionType: row.jurisdictionType,
      cacRequired: true, // Platform policy: eligible Nigerian CAC registration is required for ALL vendors including overseas-based vendors
      nigerianPartnerName: row.nigerianPartnerName || null,
      requestedOperatingModel: row.requestedOperatingModel || null,
      operatingModelRequestStatus: row.operatingModelRequestStatus || null,
      operatingModelRequestNotes: row.operatingModelRequestNotes || null,
      preorderEnabled: row.preorderEnabled,
      preorderApprovedAt: row.preorderApprovedAt?.toISOString() || null,
      preorderMaxExposureNaira: row.preorderMaxExposureNaira,
      sourcingRegions: row.sourcingRegions || [],
      preorderAgreementAccepted: agreement.accepted,
      preorderAgreementVersion: agreement.versionNumber,
      canPublishPreorder: gate.allowed,
      cannotPublishReason: gate.reason || null,
    });
  } catch (err) {
    console.error('Vendor operating profile error:', err);
    res.status(500).json({ error: 'Unable to load vendor operating profile.' });
  }
});

// Existing vendors can REQUEST an operating-model change; they can NEVER self-grant preorder capability.
productUpgradeRouter.post('/vendor/operating-model-request', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const vendorId = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    if (!vendorId) {
      res.status(404).json({ error: 'No vendor profile linked to this account.' });
      return;
    }
    const schema = z.object({
      requestedOperatingModel: z.enum(['available_for_delivery', 'preorder_sourcing', 'hybrid']),
      sourcingRegions: z.array(z.string().min(2).max(60)).max(20).optional().default([]),
      nigerianPartnerName: z.string().max(160).optional(),
      notes: z.string().min(6).max(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid operating model and reason (6+ chars).' });
      return;
    }
    const [existing] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }
    await db
      .update(vendorsTable)
      .set({
        requestedOperatingModel: parsed.data.requestedOperatingModel,
        operatingModelRequestStatus: 'pending',
        operatingModelRequestNotes: parsed.data.notes,
        ...(parsed.data.sourcingRegions.length > 0 ? { sourcingRegions: parsed.data.sourcingRegions } : {}),
        ...(parsed.data.nigerianPartnerName !== undefined
          ? { nigerianPartnerName: parsed.data.nigerianPartnerName.trim() || null }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(vendorsTable.id, vendorId));

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'vendor_marketplace',
      action: 'vendor_operating_model_requested',
      targetType: 'vendor',
      targetId: vendorId,
      beforeState: { operatingModel: existing.operatingModel, preorderEnabled: existing.preorderEnabled },
      afterState: {
        requestedOperatingModel: parsed.data.requestedOperatingModel,
        operatingModelRequestStatus: 'pending',
      },
      reason: parsed.data.notes,
    });

    for (const reviewer of ['staff-vendor-1', 'admin-owner-1']) {
      await insertNotificationIdempotent({
        recipientUid: reviewer,
        recipientRole: 'admin',
        title: `Operating-Model Change Request: ${existing.name}`,
        message: `${existing.name} requested switching to "${parsed.data.requestedOperatingModel.replace(/_/g, ' ')}". Admin review required.`,
        type: 'verification',
        category: 'verification',
        vendorId,
        actionLabel: 'Review Request',
        dedupKey: `omreq-${vendorId}-${parsed.data.requestedOperatingModel}-${Date.now()}`,
      });
    }

    emitRealtimeEvent({
      eventType: 'verification.updated',
      adminStaff: true,
      vendorIds: [vendorId],
      recipientUids: [existing.ownerUid || req.auth!.user.uid],
      payload: {
        vendorId,
        requestedOperatingModel: parsed.data.requestedOperatingModel,
        operatingModelRequestStatus: 'pending',
      },
    });

    res.status(201).json({
      ok: true,
      vendorId,
      operatingModel: existing.operatingModel,
      preorderEnabled: existing.preorderEnabled,
      requestedOperatingModel: parsed.data.requestedOperatingModel,
      operatingModelRequestStatus: 'pending',
      message: 'Operating-model change request submitted for Admin approval.',
    });
  } catch (err) {
    console.error('Operating model request error:', err);
    res.status(500).json({ error: 'Unable to submit operating-model change request.' });
  }
});

productUpgradeRouter.patch(
  '/admin/vendors/:id/operating-model',
  requireAdminSection('vendors'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const schema = z.object({
        operatingModel: z.enum(['available_for_delivery', 'preorder_sourcing', 'hybrid']),
        country: z.string().min(2).max(80).optional(),
        jurisdictionType: z.enum(['local_nigeria', 'international']).optional(),
        preorderEnabled: z.boolean(),
        preorderMaxExposureNaira: z.number().int().min(0).max(500_000_000).optional(),
        sourcingRegions: z.array(z.string().max(60)).max(20).optional(),
        reason: z.string().min(5).max(400),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid vendor operating model update.' });
        return;
      }
      const [existing] = await db
        .select()
        .from(vendorsTable)
        .where(eq(vendorsTable.id, req.params.id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }
      if (parsed.data.preorderEnabled && parsed.data.operatingModel === 'available_for_delivery') {
        res.status(400).json({
          error: 'Cannot enable preorder permission while operating model is "Available for Delivery" only.',
        });
        return;
      }
      const nextJurisdiction =
        parsed.data.jurisdictionType ||
        (parsed.data.country && parsed.data.country.toLowerCase() !== 'nigeria'
          ? 'international'
          : existing.jurisdictionType);

      const [updated] = await db
        .update(vendorsTable)
        .set({
          operatingModel: parsed.data.operatingModel,
          country: parsed.data.country || existing.country,
          jurisdictionType: nextJurisdiction,
          preorderEnabled: parsed.data.preorderEnabled,
          preorderApprovedAt: parsed.data.preorderEnabled ? new Date() : existing.preorderApprovedAt,
          preorderApprovedByUid: parsed.data.preorderEnabled ? req.auth!.user.uid : existing.preorderApprovedByUid,
          preorderMaxExposureNaira:
            parsed.data.preorderMaxExposureNaira ?? existing.preorderMaxExposureNaira,
          sourcingRegions: parsed.data.sourcingRegions ?? existing.sourcingRegions,
          operatingModelRequestStatus: 'approved',
          operatingModelRequestNotes: parsed.data.reason,
          updatedAt: new Date(),
        })
        .where(eq(vendorsTable.id, existing.id))
        .returning();

      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        department: 'vendor_marketplace',
        action: 'vendor_operating_model_updated',
        targetType: 'vendor',
        targetId: existing.id,
        beforeState: {
          operatingModel: existing.operatingModel,
          jurisdictionType: existing.jurisdictionType,
          preorderEnabled: existing.preorderEnabled,
          preorderMaxExposureNaira: existing.preorderMaxExposureNaira,
        },
        afterState: {
          operatingModel: updated.operatingModel,
          jurisdictionType: updated.jurisdictionType,
          preorderEnabled: updated.preorderEnabled,
          preorderMaxExposureNaira: updated.preorderMaxExposureNaira,
        },
        reason: parsed.data.reason,
      });

      emitRealtimeEvent({
        eventType: 'verification.updated',
        adminStaff: true,
        vendorIds: [updated.id],
        recipientUids: updated.ownerUid ? [updated.ownerUid] : [],
        payload: {
          vendorId: updated.id,
          operatingModel: updated.operatingModel,
          preorderEnabled: updated.preorderEnabled,
          operatingModelRequestStatus: 'approved',
        },
      });

      res.json({
        ok: true,
        vendor: {
          id: updated.id,
          name: updated.name,
          operatingModel: updated.operatingModel,
          country: updated.country,
          jurisdictionType: updated.jurisdictionType,
          preorderEnabled: updated.preorderEnabled,
          preorderMaxExposureNaira: updated.preorderMaxExposureNaira,
          sourcingRegions: updated.sourcingRegions,
          operatingModelRequestStatus: updated.operatingModelRequestStatus,
        },
      });
    } catch (err) {
      console.error('Update vendor operating model error:', err);
      res.status(500).json({ error: 'Unable to update vendor operating model.' });
    }
  }
);

productUpgradeRouter.post(
  '/admin/vendors/:id/operating-model-request/reject',
  requireAdminSection('vendors'),
  async (req, res) => {
    try {
      await ensureDatabaseSeeded();
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 5) {
        res.status(400).json({ error: 'Provide a rejection reason (5+ chars).' });
        return;
      }
      const [existing] = await db
        .select()
        .from(vendorsTable)
        .where(eq(vendorsTable.id, req.params.id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }
      await db
        .update(vendorsTable)
        .set({
          operatingModelRequestStatus: 'rejected',
          operatingModelRequestNotes: reason,
          updatedAt: new Date(),
        })
        .where(eq(vendorsTable.id, existing.id));
      await appendImmutableAuditLog({
        actorId: req.auth!.user.uid,
        actorRole: req.auth!.user.role,
        department: 'vendor_marketplace',
        action: 'vendor_operating_model_request_rejected',
        targetType: 'vendor',
        targetId: existing.id,
        afterState: { operatingModelRequestStatus: 'rejected', reason },
        reason,
      });
      emitRealtimeEvent({
        eventType: 'verification.updated',
        adminStaff: true,
        vendorIds: [existing.id],
        recipientUids: existing.ownerUid ? [existing.ownerUid] : [],
        payload: {
          vendorId: existing.id,
          operatingModelRequestStatus: 'rejected',
          reason,
        },
      });
      res.json({ ok: true, vendorId: existing.id, operatingModelRequestStatus: 'rejected' });
    } catch (err) {
      console.error('Reject operating model request error:', err);
      res.status(500).json({ error: 'Unable to reject operating-model change request.' });
    }
  }
);

productUpgradeRouter.get('/preorder/policy-status', requireAuth(), async (req, res) => {
  try {
    const [customerStatus, vendorStatus] = await Promise.all([
      hasUserAcceptedPolicySlug(req.auth!.user.uid, PREORDER_POLICY_SLUGS.customer),
      hasUserAcceptedPolicySlug(req.auth!.user.uid, PREORDER_POLICY_SLUGS.vendor),
    ]);
    res.json({
      ok: true,
      customerPolicy: { slug: PREORDER_POLICY_SLUGS.customer, ...customerStatus },
      vendorAgreement: { slug: PREORDER_POLICY_SLUGS.vendor, ...vendorStatus },
    });
  } catch (err) {
    console.error('Preorder policy status error:', err);
    res.status(500).json({ error: 'Unable to check preorder policy acceptance status.' });
  }
});

productUpgradeRouter.post('/preorder/policy-accept', requireAuth(), async (req, res) => {
  try {
    const schema = z.object({
      policyType: z.enum(['customer', 'vendor']),
      context: z.string().min(2).max(80).optional().default('preorder_flow'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preorder policy acceptance request.' });
      return;
    }
    const slug =
      parsed.data.policyType === 'vendor'
        ? PREORDER_POLICY_SLUGS.vendor
        : PREORDER_POLICY_SLUGS.customer;

    await ensureLegalDocumentsSeeded();
    const [doc] = await db.select().from(legalDocuments).where(eq(legalDocuments.slug, slug)).limit(1);
    if (!doc) {
      res.status(404).json({ error: 'Preorder policy document not found.' });
      return;
    }
    // If document is already published, use the canonical recordLegalAcceptance flow.
    // If it is in pre-launch draft review, store an acceptance against the latest version transparently.
    if (doc.currentPublishedVersionId) {
      const acceptance = await recordLegalAcceptance({
        userUid: req.auth!.user.uid,
        userType: parsed.data.policyType,
        documentSlugOrId: slug,
        consentType: parsed.data.context,
        sessionMeta: {
          ipAddress: req.ip,
          userAgent: req.get('user-agent') || undefined,
        },
      });
      res.status(201).json({ ok: true, acceptance, isDraftAcceptance: false });
      return;
    }
    const [latestVersion] = await db
      .select()
      .from(legalDocumentVersions)
      .where(eq(legalDocumentVersions.documentId, doc.id))
      .orderBy(desc(legalDocumentVersions.createdAt))
      .limit(1);
    if (!latestVersion) {
      res.status(404).json({ error: 'No version available for this preorder policy.' });
      return;
    }
    const acceptanceId = `lacc-pre-${crypto.randomUUID().slice(0, 12)}`;
    const ipHash = crypto
      .createHash('sha256')
      .update(String(req.ip || 'unknown'))
      .digest('hex')
      .slice(0, 32);
    await db.insert(legalAcceptances).values({
      id: acceptanceId,
      userUid: req.auth!.user.uid,
      userType: parsed.data.policyType,
      documentId: doc.id,
      versionId: latestVersion.id,
      acceptedVersion: latestVersion.versionNumber,
      acceptedContentHash: latestVersion.contentHash,
      consentType: parsed.data.context,
      sessionMeta: { ipHash, userAgent: req.get('user-agent') || '', isDraftAcceptance: true },
    });
    res.status(201).json({
      ok: true,
      acceptance: { id: acceptanceId, slug, versionNumber: latestVersion.versionNumber },
      isDraftAcceptance: true,
    });
  } catch (err) {
    console.error('Preorder policy accept error:', err);
    res.status(500).json({ error: 'Unable to record preorder policy acceptance.' });
  }
});

// ==================== 4. LISTING EXTENDED UPDATE, ARCHIVE & CHANGE HISTORY ====================

productUpgradeRouter.patch('/vendor/listings/:id/details', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const [existing] = await db
      .select()
      .from(listingsTable)
      .where(eq(listingsTable.id, req.params.id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaffManager && vendorScope !== existing.vendorId) {
      res.status(403).json({
        error: 'Forbidden: Only the listing owner or authorized marketplace staff may edit this listing.',
      });
      return;
    }

    const schema = z.object({
      title: z.string().min(3).max(180).optional(),
      priceNaira: z.number().int().min(100).max(200_000_000).optional(),
      stockQuantity: z.number().int().min(0).max(5000).optional(),
      conditionType: z.enum(['new', 'open_box', 'pre_owned', 'refurbished', 'repaired', 'for_parts']).optional(),
      cosmeticGrade: z.enum(['Grade A', 'Grade B', 'Grade C', 'Grade D']).optional(),
      availabilityType: z.enum(['ready_stock', 'preorder']).optional(),
      listingStatus: z.enum(['active', 'paused', 'draft', 'sold', 'archived']).optional(),
      categoryAttributes: z.record(z.string(), z.any()).optional(),
      preorderMeta: z.record(z.string(), z.any()).nullable().optional(),
      disclosedFaults: z.array(z.string().max(300)).max(30).optional(),
      reason: z.string().max(300).optional().default('Vendor listing edit'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid listing detail update payload.' });
      return;
    }

    const nextConditionType = (parsed.data.conditionType || existing.conditionType || 'pre_owned') as ConditionClassification;
    const nextAvailability = parsed.data.availabilityType || existing.availabilityType || 'ready_stock';

    // Strict server-side category attribute validation
    if (parsed.data.categoryAttributes) {
      const catCheck = validateCategoryAttributes(
        existing.category,
        parsed.data.categoryAttributes,
        nextConditionType
      );
      if (!catCheck.valid) {
        res.status(400).json({
          error: catCheck.errors.join(' '),
          errors: catCheck.errors,
          warnings: catCheck.warnings,
        });
        return;
      }
    }

    // Strict server-side preorder authorization gate
    if (nextAvailability === 'preorder') {
      const [vendorRow] = await db
        .select()
        .from(vendorsTable)
        .where(eq(vendorsTable.id, existing.vendorId))
        .limit(1);
      const agreement = await hasUserAcceptedPolicySlug(req.auth!.user.uid, PREORDER_POLICY_SLUGS.vendor);
      if (!isStaffManager) {
        const gate = canVendorPublishPreorder({
          operatingModel: vendorRow?.operatingModel,
          preorderEnabled: vendorRow?.preorderEnabled,
          hasAcceptedPreorderAgreement: agreement.accepted,
          suspended: vendorRow?.suspended,
        });
        if (!gate.allowed) {
          res.status(403).json({ error: gate.reason, code: 'PREORDER_NOT_AUTHORIZED' });
          return;
        }
      }
      const effectiveMeta = (parsed.data.preorderMeta ?? existing.preorderMetaJson) as any;
      const metaCheck = validatePreorderListingMeta(effectiveMeta);
      if (!metaCheck.valid) {
        res.status(400).json({ error: metaCheck.errors.join(' '), errors: metaCheck.errors });
        return;
      }
      if (parsed.data.preorderMeta !== undefined && metaCheck.normalizedMeta) {
        parsed.data.preorderMeta = metaCheck.normalizedMeta as Record<string, any>;
      }
    }

    const changedFields: string[] = [];
    const beforeSummary: Record<string, unknown> = {};
    const afterSummary: Record<string, unknown> = {};

    const payload = { ...(existing.payload || {}) } as Record<string, unknown>;
    if (parsed.data.title !== undefined && parsed.data.title !== existing.title) {
      changedFields.push('title');
      beforeSummary.title = existing.title;
      afterSummary.title = parsed.data.title;
      payload.title = parsed.data.title;
    }
    if (parsed.data.priceNaira !== undefined && parsed.data.priceNaira !== existing.priceNaira) {
      changedFields.push('priceNaira');
      beforeSummary.priceNaira = existing.priceNaira;
      afterSummary.priceNaira = parsed.data.priceNaira;
      payload.price = parsed.data.priceNaira;
    }
    if (parsed.data.stockQuantity !== undefined && parsed.data.stockQuantity !== existing.stockQuantity) {
      changedFields.push('stockQuantity');
      beforeSummary.stockQuantity = existing.stockQuantity;
      afterSummary.stockQuantity = parsed.data.stockQuantity;
      payload.stockQuantity = parsed.data.stockQuantity;
    }
    if (parsed.data.conditionType && parsed.data.conditionType !== existing.conditionType) {
      changedFields.push('conditionType');
      beforeSummary.conditionType = existing.conditionType;
      afterSummary.conditionType = parsed.data.conditionType;
      payload.conditionType = parsed.data.conditionType;
    }
    if (parsed.data.cosmeticGrade && parsed.data.cosmeticGrade !== existing.cosmeticGrade) {
      changedFields.push('cosmeticGrade');
      beforeSummary.cosmeticGrade = existing.cosmeticGrade;
      afterSummary.cosmeticGrade = parsed.data.cosmeticGrade;
      payload.cosmeticGrade = parsed.data.cosmeticGrade;
    }
    if (parsed.data.availabilityType && parsed.data.availabilityType !== existing.availabilityType) {
      changedFields.push('availabilityType');
      beforeSummary.availabilityType = existing.availabilityType;
      afterSummary.availabilityType = parsed.data.availabilityType;
      payload.availabilityType = parsed.data.availabilityType;
    }
    if (parsed.data.listingStatus && parsed.data.listingStatus !== existing.listingStatus) {
      changedFields.push('listingStatus');
      beforeSummary.listingStatus = existing.listingStatus;
      afterSummary.listingStatus = parsed.data.listingStatus;
      payload.status =
        parsed.data.listingStatus === 'active'
          ? 'Active'
          : parsed.data.listingStatus === 'paused'
          ? 'Paused'
          : parsed.data.listingStatus === 'archived'
          ? 'Archived'
          : parsed.data.listingStatus === 'draft'
          ? 'Draft'
          : 'Sold';
    }
    if (parsed.data.categoryAttributes !== undefined) {
      changedFields.push('categoryAttributes');
      beforeSummary.categoryAttributes = existing.categoryAttributesJson || {};
      afterSummary.categoryAttributes = parsed.data.categoryAttributes;
      payload.categoryAttributes = parsed.data.categoryAttributes;
    }
    if (parsed.data.preorderMeta !== undefined) {
      changedFields.push('preorderMeta');
      beforeSummary.preorderMeta = existing.preorderMetaJson || null;
      afterSummary.preorderMeta = parsed.data.preorderMeta;
      payload.preorderMeta = parsed.data.preorderMeta;
    }
    if (parsed.data.disclosedFaults !== undefined) {
      changedFields.push('disclosedFaults');
      beforeSummary.disclosedFaults = existing.disclosedFaults || [];
      afterSummary.disclosedFaults = parsed.data.disclosedFaults;
      payload.disclosedFaults = parsed.data.disclosedFaults;
    }

    const [updated] = await db
      .update(listingsTable)
      .set({
        title: parsed.data.title ?? existing.title,
        priceNaira: parsed.data.priceNaira ?? existing.priceNaira,
        stockQuantity: parsed.data.stockQuantity ?? existing.stockQuantity,
        conditionType: nextConditionType,
        cosmeticGrade: parsed.data.cosmeticGrade ?? existing.cosmeticGrade,
        availabilityType: nextAvailability,
        listingStatus: parsed.data.listingStatus ?? existing.listingStatus,
        archivedAt:
          parsed.data.listingStatus === 'archived'
            ? new Date()
            : parsed.data.listingStatus === 'active'
            ? null
            : existing.archivedAt,
        categoryAttributesJson:
          parsed.data.categoryAttributes !== undefined
            ? parsed.data.categoryAttributes
            : existing.categoryAttributesJson,
        preorderMetaJson:
          parsed.data.preorderMeta !== undefined
            ? parsed.data.preorderMeta
            : existing.preorderMetaJson,
        disclosedFaults: parsed.data.disclosedFaults ?? existing.disclosedFaults,
        payload,
        updatedAt: new Date(),
      })
      .where(eq(listingsTable.id, existing.id))
      .returning();

    if (changedFields.length > 0) {
      const changeType =
        changedFields.length === 1 && changedFields[0] === 'priceNaira'
          ? 'price'
          : changedFields.length === 1 && changedFields[0] === 'stockQuantity'
          ? 'stock'
          : changedFields.length === 1 && changedFields[0] === 'listingStatus'
          ? parsed.data.listingStatus === 'archived'
            ? 'archive'
            : 'status'
          : changedFields.includes('preorderMeta') || changedFields.includes('availabilityType')
          ? 'preorder'
          : changedFields.includes('categoryAttributes')
          ? 'specs'
          : 'full_edit';

      await db.insert(listingChangeHistory).values({
        listingId: existing.id,
        vendorId: existing.vendorId,
        changedByUid: req.auth!.user.uid,
        changedByRole: isStaffManager ? 'staff' : 'vendor',
        changeType,
        changedFields,
        beforeSummary,
        afterSummary,
        reason: parsed.data.reason,
        appliesToFutureOrdersOnly: true,
      });

      if (parsed.data.priceNaira !== undefined && parsed.data.priceNaira !== existing.priceNaira) {
        await db.insert(listingPriceHistory).values({
          listingId: existing.id,
          previousPriceNaira: existing.priceNaira,
          newPriceNaira: parsed.data.priceNaira,
          changedByUid: req.auth!.user.uid,
          reason: parsed.data.reason,
        });
      }
    }

    emitRealtimeEvent({
      eventType: 'listing.updated',
      broadcastAll: true,
      vendorIds: [existing.vendorId],
      adminStaff: true,
      payload: {
        listingId: updated.id,
        vendorId: existing.vendorId,
        priceNaira: updated.priceNaira,
        stockQuantity: updated.stockQuantity,
        listingStatus: updated.listingStatus,
        availabilityType: updated.availabilityType,
        changedFields,
      },
    });

    res.json({
      ok: true,
      listing: {
        id: updated.id,
        title: updated.title,
        priceNaira: updated.priceNaira,
        stockQuantity: updated.stockQuantity,
        conditionType: updated.conditionType,
        cosmeticGrade: updated.cosmeticGrade,
        availabilityType: updated.availabilityType,
        listingStatus: updated.listingStatus,
        categoryAttributes: updated.categoryAttributesJson,
        preorderMeta: updated.preorderMetaJson,
      },
      changedFields,
      note: 'Historical paid order snapshots remain completely unchanged.',
    });
  } catch (err) {
    console.error('Extended listing edit error:', err);
    res.status(500).json({ error: 'Unable to update listing details.' });
  }
});

productUpgradeRouter.post('/vendor/listings/:id/archive', requireAuth(), async (req, res) => {
  try {
    const [existing] = await db
      .select()
      .from(listingsTable)
      .where(eq(listingsTable.id, req.params.id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaffManager && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the listing owner may archive this listing.' });
      return;
    }
    const payload = { ...(existing.payload || {}), status: 'Archived' };
    await db
      .update(listingsTable)
      .set({ listingStatus: 'archived', archivedAt: new Date(), payload, updatedAt: new Date() })
      .where(eq(listingsTable.id, existing.id));
    await db.insert(listingChangeHistory).values({
      listingId: existing.id,
      vendorId: existing.vendorId,
      changedByUid: req.auth!.user.uid,
      changedByRole: isStaffManager ? 'staff' : 'vendor',
      changeType: 'archive',
      changedFields: ['listingStatus'],
      beforeSummary: { listingStatus: existing.listingStatus },
      afterSummary: { listingStatus: 'archived' },
      reason: String(req.body?.reason || 'Listing archived by vendor'),
      appliesToFutureOrdersOnly: true,
    });
    emitRealtimeEvent({
      eventType: 'listing.updated',
      broadcastAll: true,
      vendorIds: [existing.vendorId],
      adminStaff: true,
      payload: {
        listingId: existing.id,
        vendorId: existing.vendorId,
        listingStatus: 'archived',
        action: 'archived',
      },
    });
    res.json({ ok: true, id: existing.id, listingStatus: 'archived' });
  } catch (err) {
    console.error('Archive listing error:', err);
    res.status(500).json({ error: 'Unable to archive listing.' });
  }
});

productUpgradeRouter.post('/vendor/listings/:id/restore', requireAuth(), async (req, res) => {
  try {
    const [existing] = await db
      .select()
      .from(listingsTable)
      .where(eq(listingsTable.id, req.params.id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffManager = hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'manage');
    if (!isStaffManager && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the listing owner may restore this listing.' });
      return;
    }
    const payload = { ...(existing.payload || {}), status: 'Active' };
    await db
      .update(listingsTable)
      .set({ listingStatus: 'active', archivedAt: null, payload, updatedAt: new Date() })
      .where(eq(listingsTable.id, existing.id));
    await db.insert(listingChangeHistory).values({
      listingId: existing.id,
      vendorId: existing.vendorId,
      changedByUid: req.auth!.user.uid,
      changedByRole: isStaffManager ? 'staff' : 'vendor',
      changeType: 'restore',
      changedFields: ['listingStatus'],
      beforeSummary: { listingStatus: existing.listingStatus },
      afterSummary: { listingStatus: 'active' },
      reason: String(req.body?.reason || 'Listing restored by vendor'),
      appliesToFutureOrdersOnly: true,
    });
    emitRealtimeEvent({
      eventType: 'listing.updated',
      broadcastAll: true,
      vendorIds: [existing.vendorId],
      adminStaff: true,
      payload: {
        listingId: existing.id,
        vendorId: existing.vendorId,
        listingStatus: 'active',
        action: 'restored',
      },
    });
    res.json({ ok: true, id: existing.id, listingStatus: 'active' });
  } catch (err) {
    console.error('Restore listing error:', err);
    res.status(500).json({ error: 'Unable to restore listing.' });
  }
});

productUpgradeRouter.get('/vendor/listings/:id/history', requireAuth(), async (req, res) => {
  try {
    const [existing] = await db
      .select()
      .from(listingsTable)
      .where(eq(listingsTable.id, req.params.id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isStaffViewer =
      hasStaffPermission(req.auth!.staffProfile, 'vendor_marketplace', 'view') ||
      isSuperAdminOrOwner(req.auth!.staffProfile);
    if (!isStaffViewer && vendorScope !== existing.vendorId) {
      res.status(403).json({ error: 'Forbidden: Only the listing owner or staff may inspect edit history.' });
      return;
    }
    const history = await db
      .select()
      .from(listingChangeHistory)
      .where(eq(listingChangeHistory.listingId, existing.id))
      .orderBy(desc(listingChangeHistory.createdAt))
      .limit(100);
    res.json({ ok: true, listingId: existing.id, history });
  } catch (err) {
    console.error('Listing history error:', err);
    res.status(500).json({ error: 'Unable to load listing edit history.' });
  }
});

// ==================== 5. PREORDER MILESTONE LIFECYCLE & ADMIN OVERSIGHT ====================

productUpgradeRouter.get('/orders/:id/preorder-milestones', requireAuth(), async (req, res) => {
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
    const isStaffViewer =
      hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'view') ||
      isSuperAdminOrOwner(req.auth!.staffProfile);
    const isOwner = orderRow.buyerUid === req.auth!.user.uid;
    const isOrderVendor = vendorScope === orderRow.vendorId;
    if (!isOwner && !isOrderVendor && !isStaffViewer) {
      res.status(403).json({ error: 'Forbidden: You are not authorized to view this order timeline.' });
      return;
    }
    const rows = await db
      .select()
      .from(preorderMilestones)
      .where(eq(preorderMilestones.orderId, orderRow.id))
      .orderBy(preorderMilestones.createdAt);
    res.json({
      ok: true,
      orderId: orderRow.id,
      fulfillmentType: orderRow.fulfillmentType,
      currentStage: orderRow.preorderStage,
      delayCount: orderRow.delayCount,
      maxDelayExtensions: PREORDER_MAX_DELAY_EXTENSIONS,
      estimatedDeliveryStart: orderRow.estimatedDeliveryStart?.toISOString() || null,
      estimatedDeliveryEnd: orderRow.estimatedDeliveryEnd?.toISOString() || null,
      stageDefinitions: PREORDER_STAGE_DEFINITIONS,
      milestones: rows.map((r) => ({
        ...r,
        internalNotes: isStaffViewer ? r.internalNotes : undefined,
      })),
    });
  } catch (err) {
    console.error('Get preorder milestones error:', err);
    res.status(500).json({ error: 'Unable to load preorder milestones.' });
  }
});

productUpgradeRouter.post('/orders/:id/preorder-milestones', requireAuth(), async (req, res) => {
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
        error: 'Pre-order milestones cannot be recorded on a Ready-for-Delivery order.',
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const vendorScope = resolveVendorOwnerIdForUser(req.auth!.user, req.auth!.staffProfile, state.vendors);
    const isAdminActor =
      hasStaffPermission(req.auth!.staffProfile, 'orders_operations', 'manage') ||
      isSuperAdminOrOwner(req.auth!.staffProfile);
    const isOrderVendor = vendorScope === orderRow.vendorId;
    if (!isAdminActor && !isOrderVendor) {
      res.status(403).json({ error: 'Forbidden: Only the assigned vendor or Operations staff may update preorder milestones.' });
      return;
    }

    const schema = z.object({
      stage: z.enum(PREORDER_STAGES),
      status: z.enum(['completed', 'delayed', 'failed', 'disputed', 'cancelled']).optional().default('completed'),
      evidenceFileId: z.string().max(120).optional().nullable(),
      customerMessage: z.string().max(600).optional().default(''),
      internalNotes: z.string().max(600).optional().default(''),
      revisedEtaStart: z.string().optional().nullable(),
      revisedEtaEnd: z.string().optional().nullable(),
      sourcingStatus: z.string().max(80).optional(),
      idempotencyKey: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preorder milestone update.' });
      return;
    }

    if (parsed.data.idempotencyKey) {
      const priorEv = await db
        .select()
        .from(orderShipmentEvents)
        .where(
          and(
            eq(orderShipmentEvents.orderId, orderRow.id),
            eq(orderShipmentEvents.idempotencyKey, parsed.data.idempotencyKey)
          )
        )
        .limit(1);
      if (priorEv[0]) {
        res.status(409).json({ error: 'Duplicate milestone submission blocked (idempotency replay).' });
        return;
      }
    }

    // Validate evidence file existence & ownership when supplied
    let validEvidenceFileId: string | null = null;
    if (parsed.data.evidenceFileId) {
      const [fileRow] = await db
        .select()
        .from(fileAttachments)
        .where(eq(fileAttachments.id, parsed.data.evidenceFileId))
        .limit(1);
      if (!fileRow) {
        res.status(400).json({
          error: 'Referenced evidenceFileId does not exist. Upload a private evidence file first.',
        });
        return;
      }
      if (!isAdminActor && fileRow.ownerUid !== req.auth!.user.uid) {
        res.status(403).json({
          error: 'Forbidden: You may only attach evidence files owned by your account.',
        });
        return;
      }
      validEvidenceFileId = fileRow.id;
    }

    const isDelayUpdate = parsed.data.status === 'delayed' || Boolean(parsed.data.revisedEtaEnd);
    const engineCheck = validateFulfilmentPreorderTransition({
      fulfillmentType: 'preorder',
      sourcingMode: (orderRow.sourcingMode as SourcingMode) || 'international',
      currentStage: orderRow.preorderStage,
      targetStage: parsed.data.stage,
      actor: isAdminActor ? 'admin' : 'vendor',
      status: isDelayUpdate ? 'delayed' : parsed.data.status,
      hasEvidence: Boolean(validEvidenceFileId),
      delayCount: orderRow.delayCount,
    });
    if (!engineCheck.allowed) {
      if (engineCheck.requiresAdminEscalation && isDelayUpdate) {
        await db
          .update(ordersTable)
          .set({
            preorderStage: 'awaiting_admin_review',
            disputePaused: true,
            isActionRequired: true,
            updatedAt: new Date(),
          })
          .where(eq(ordersTable.id, orderRow.id));
        res.status(409).json({
          error: engineCheck.reason,
          escalatedToAdmin: true,
          preorderStage: 'awaiting_admin_review',
        });
        return;
      }
      res.status(400).json({ error: engineCheck.reason });
      return;
    }

    const milestoneId = `pms-${crypto.randomUUID().slice(0, 12)}`;
    const nextEtaStart = parsed.data.revisedEtaStart ? new Date(parsed.data.revisedEtaStart) : orderRow.estimatedDeliveryStart;
    const nextEtaEnd = parsed.data.revisedEtaEnd ? new Date(parsed.data.revisedEtaEnd) : orderRow.estimatedDeliveryEnd;
    const nextDelayCount = isDelayUpdate ? orderRow.delayCount + 1 : orderRow.delayCount;

    await db.insert(preorderMilestones).values({
      id: milestoneId,
      orderId: orderRow.id,
      vendorId: orderRow.vendorId,
      stage: parsed.data.stage,
      status: parsed.data.status,
      actorUid: req.auth!.user.uid,
      actorRole: isAdminActor ? 'admin' : 'vendor',
      evidenceFileId: validEvidenceFileId,
      customerMessage: parsed.data.customerMessage,
      internalNotes: isAdminActor ? parsed.data.internalNotes : '',
      revisedEtaStart: nextEtaStart || null,
      revisedEtaEnd: nextEtaEnd || null,
      metadata: {
        ...(parsed.data.sourcingStatus ? { sourcingStatus: parsed.data.sourcingStatus } : {}),
        ...(parsed.data.idempotencyKey ? { idempotencyKey: parsed.data.idempotencyKey } : {}),
        evidenceVerification: isAdminActor ? 'platform_verified' : 'vendor_submitted',
      },
    });

    if (isDelayUpdate) {
      await db.insert(preorderDelayRecords).values({
        id: `dly-${crypto.randomUUID().slice(0, 12)}`,
        orderId: orderRow.id,
        vendorId: orderRow.vendorId,
        extensionNumber: nextDelayCount,
        originalEstimatedDeliveryStart: orderRow.originalEstimatedDeliveryStart || orderRow.estimatedDeliveryStart || null,
        originalEstimatedDeliveryEnd: orderRow.originalEstimatedDeliveryEnd || orderRow.estimatedDeliveryEnd || null,
        previousEstimatedDeliveryStart: orderRow.estimatedDeliveryStart || null,
        previousEstimatedDeliveryEnd: orderRow.estimatedDeliveryEnd || null,
        revisedEstimatedDeliveryStart: nextEtaStart || null,
        revisedEstimatedDeliveryEnd: nextEtaEnd || null,
        reason: parsed.data.customerMessage || `Delay extension #${nextDelayCount}`,
        customerMessage: parsed.data.customerMessage || `Updated delivery estimate (extension #${nextDelayCount}).`,
        evidenceFileId: validEvidenceFileId,
        escalatedToAdmin: nextDelayCount >= PREORDER_MAX_DELAY_EXTENSIONS,
        recordedByUid: req.auth!.user.uid,
        recordedByRole: isAdminActor ? 'admin' : 'vendor',
      });
    }

    await db.insert(orderShipmentEvents).values({
      id: `ose-pms-${crypto.randomUUID().slice(0, 10)}`,
      orderId: orderRow.id,
      fulfillmentGroupId: orderRow.fulfillmentGroupId,
      eventSource: isAdminActor ? 'admin' : 'vendor',
      eventType: isDelayUpdate ? 'preorder_delayed' : parsed.data.stage,
      title: isDelayUpdate
        ? `Pre-order ETA revised (Delay #${nextDelayCount})`
        : `Milestone: ${parsed.data.stage.replace(/_/g, ' ')}`,
      description: parsed.data.customerMessage || `Updated to ${parsed.data.stage.replace(/_/g, ' ')}.`,
      actorUid: req.auth!.user.uid,
      actorRole: isAdminActor ? 'admin' : 'vendor',
      idempotencyKey: parsed.data.idempotencyKey || milestoneId,
      isException: isDelayUpdate || parsed.data.status === 'failed' || parsed.data.status === 'disputed',
      isPlatformVerified: isAdminActor,
      metadata: {
        milestoneId,
        evidenceFileId: validEvidenceFileId,
      },
    });

    await db
      .update(ordersTable)
      .set({
        preorderStage: parsed.data.stage,
        preorderSourcingStatus: parsed.data.sourcingStatus || orderRow.preorderSourcingStatus,
        // Preserve original ETA strictly — NEVER overwrite originalEstimatedDeliveryStart/End on delay!
        originalEstimatedDeliveryStart:
          orderRow.originalEstimatedDeliveryStart || orderRow.estimatedDeliveryStart || null,
        originalEstimatedDeliveryEnd:
          orderRow.originalEstimatedDeliveryEnd || orderRow.estimatedDeliveryEnd || null,
        estimatedDeliveryStart: nextEtaStart || null,
        estimatedDeliveryEnd: nextEtaEnd || null,
        delayCount: nextDelayCount,
        isActionRequired:
          parsed.data.stage === 'arrived_nigeria_hub' ||
          parsed.data.stage === 'vendor_inspection_qc' ||
          isDelayUpdate,
        updatedAt: new Date(),
      })
      .where(eq(ordersTable.id, orderRow.id));

    await insertNotificationIdempotent({
      recipientUid: orderRow.buyerUid,
      recipientRole: 'buyer',
      title: isDelayUpdate ? 'Preorder Timeline Update' : 'Preorder Milestone Reached',
      message:
        parsed.data.customerMessage ||
        `Your preorder ${orderRow.orderNumber} updated to stage: ${parsed.data.stage.replace(/_/g, ' ')}.`,
      type: 'order',
      category: 'order',
      orderId: orderRow.id,
      dedupKey: `preorder-ms-${milestoneId}`,
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      department: 'orders_operations',
      action: 'preorder_milestone_recorded',
      targetType: 'order',
      targetId: orderRow.id,
      afterState: { stage: parsed.data.stage, status: parsed.data.status, delayCount: nextDelayCount, evidenceFileId: validEvidenceFileId },
      reason: parsed.data.customerMessage || `Preorder moved to ${parsed.data.stage}`,
    });

    emitRealtimeEvent({
      eventType: 'order.updated',
      recipientUids: [orderRow.buyerUid],
      vendorIds: [orderRow.vendorId],
      adminStaff: true,
      isDemo: orderRow.isDemo,
      payload: {
        orderId: orderRow.id,
        orderNumber: orderRow.orderNumber,
        preorderStage: parsed.data.stage,
        milestoneId,
        delayCount: nextDelayCount,
        status: parsed.data.status,
      },
    });

    res.status(201).json({
      ok: true,
      milestoneId,
      stage: parsed.data.stage,
      delayCount: nextDelayCount,
      originalEstimatedDeliveryEnd:
        orderRow.originalEstimatedDeliveryEnd || orderRow.estimatedDeliveryEnd || null,
      estimatedDeliveryEnd: nextEtaEnd || null,
    });
  } catch (err) {
    console.error('Record preorder milestone error:', err);
    res.status(500).json({ error: 'Unable to record preorder milestone.' });
  }
});

productUpgradeRouter.get(
  '/admin/preorder/oversight',
  requireAdminSection('orders'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      await ensureProductUpgradeSeeded();
      const [allVendors, preorderOrders, preorderListings, allCampaigns, allRedemptions, feePolicy] = await Promise.all([
        db.select().from(vendorsTable),
        db
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.fulfillmentType, 'preorder'))
          .orderBy(desc(ordersTable.createdAt))
          .limit(200),
        db
          .select({ id: listingsTable.id, vendorId: listingsTable.vendorId, category: listingsTable.category, listingStatus: listingsTable.listingStatus })
          .from(listingsTable)
          .where(eq(listingsTable.availabilityType, 'preorder')),
        db.select().from(promotionsCampaigns),
        db.select().from(campaignRedemptions),
        getSettingValue<PreorderFeePolicyRecord>('preorder_fee_config', PROPOSED_PREORDER_FEE_CONFIG),
      ]);

      const nowMs = Date.now();
      const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
      const vendorNameById = new Map(allVendors.map((v) => [v.id, v.name]));
      const preorderListingIdSet = new Set(preorderListings.map((l) => l.id));
      const preorderVendorIds = new Set(
        allVendors
          .filter((v) => v.preorderEnabled || v.operatingModel !== 'available_for_delivery')
          .map((v) => v.id)
      );

      const categoryByListingId = new Map(preorderListings.map((l) => [l.id, l.category]));

      const activePreorders = preorderOrders.filter(
        (o) => !['Completed', 'Cancelled', 'Refunded'].includes(String(o.fulfillmentStatus || '')) && o.preorderStage !== 'completed'
      );
      const countStage = (stages: string[]) =>
        preorderOrders.filter((o) => stages.includes(String(o.preorderStage || ''))).length;

      const delayedOrders = preorderOrders.filter((o) => (o.delayCount || 0) > 0);
      const failedSourcingOrders = preorderOrders.filter(
        (o) =>
          String(o.fulfillmentStatus || '').toLowerCase().includes('fail') ||
          String(o.preorderSourcingStatus || '') === 'failed' ||
          String(o.preorderStage || '') === 'sourcing_failed'
      );
      const cancelledOrders = preorderOrders.filter((o) => String(o.fulfillmentStatus || '') === 'Cancelled');
      const refundedOrders = preorderOrders.filter(
        (o) => String(o.fulfillmentStatus || '') === 'Refunded' || String(o.paymentStatus || '') === 'Refunded'
      );
      const disputedOrders = preorderOrders.filter(
        (o) =>
          String(o.fulfillmentStatus || '') === 'Disputed' ||
          String(o.fulfillmentStatus || '') === 'Dispute_Opened' ||
          Boolean(o.disputePaused)
      );
      const completedOrders = preorderOrders.filter(
        (o) => o.preorderStage === 'completed' || String(o.fulfillmentStatus || '') === 'Completed'
      );
      const approachingEtaCount = activePreorders.filter((o) => {
        if (!o.estimatedDeliveryEnd) return false;
        const diff = o.estimatedDeliveryEnd.getTime() - nowMs;
        return diff > 0 && diff <= threeDaysMs;
      }).length;

      const activePreorderCampaigns = allCampaigns.filter((c) => {
        const touchesPreorderListing = Array.isArray(c.eligibleListingIds) && c.eligibleListingIds.some((id) => preorderListingIdSet.has(id));
        const belongsToPreorderVendor = Boolean(c.vendorId && preorderVendorIds.has(c.vendorId));
        return c.status === 'active' && (touchesPreorderListing || belongsToPreorderVendor);
      });
      const campaignsAwaitingReview = allCampaigns.filter((c) => c.status === 'draft' || c.status === 'flagged').length;

      const byVendorMap = new Map<string, { vendorId: string; name: string; orders: number; delayed: number; failed: number }>();
      const byCategoryMap = new Map<string, { category: string; orders: number; delayed: number }>();
      for (const l of preorderListings) {
        if (!byCategoryMap.has(l.category)) {
          byCategoryMap.set(l.category, { category: l.category, orders: 0, delayed: 0 });
        }
      }
      for (const o of preorderOrders) {
        const cat = categoryByListingId.get(o.listingId) || 'other';
        const catRow = byCategoryMap.get(cat) || { category: cat, orders: 0, delayed: 0 };
        catRow.orders += 1;
        if ((o.delayCount || 0) > 0) catRow.delayed += 1;
        byCategoryMap.set(cat, catRow);

        const prev = byVendorMap.get(o.vendorId) || {
          vendorId: o.vendorId,
          name: vendorNameById.get(o.vendorId) || o.vendorId,
          orders: 0,
          delayed: 0,
          failed: 0,
        };
        prev.orders += 1;
        if ((o.delayCount || 0) > 0) prev.delayed += 1;
        if (String(o.preorderSourcingStatus || '') === 'failed' || String(o.preorderStage || '') === 'sourcing_failed') {
          prev.failed += 1;
        }
        byVendorMap.set(o.vendorId, prev);
      }

      const promoCostByFunding: Record<string, number> = {};
      for (const c of allCampaigns) {
        const key = c.fundingSource || 'vendor_funded';
        promoCostByFunding[key] = (promoCostByFunding[key] || 0) + Number(c.spentNaira || 0);
      }

      const total = preorderOrders.length;
      const pct = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
      const completedDurationsDays = completedOrders
        .map((o) => Math.max(0, (o.updatedAt.getTime() - o.createdAt.getTime()) / (24 * 60 * 60 * 1000)))
        .filter((d) => Number.isFinite(d));
      const avgSourcingDays =
        completedDurationsDays.length > 0
          ? Math.round((completedDurationsDays.reduce((a, b) => a + b, 0) / completedDurationsDays.length) * 10) / 10
          : null;
      const onTimeCompletedCount = completedOrders.filter((o) => (o.delayCount || 0) === 0).length;

      const preorderVendors = allVendors
        .filter((v) => v.preorderEnabled || v.operatingModel !== 'available_for_delivery' || v.jurisdictionType === 'international' || v.operatingModelRequestStatus === 'pending')
        .map((v) => ({
          id: v.id,
          name: v.name,
          country: v.country,
          jurisdictionType: v.jurisdictionType,
          operatingModel: v.operatingModel,
          preorderEnabled: v.preorderEnabled,
          preorderMaxExposureNaira: v.preorderMaxExposureNaira,
          sourcingRegions: v.sourcingRegions,
          nigerianPartnerName: v.nigerianPartnerName || null,
          requestedOperatingModel: v.requestedOperatingModel || null,
          operatingModelRequestStatus: v.operatingModelRequestStatus || null,
          operatingModelRequestNotes: v.operatingModelRequestNotes || null,
        }));

      res.json({
        ok: true,
        preorderVendors,
        preorderOrders: preorderOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          vendorId: o.vendorId,
          vendorName: vendorNameById.get(o.vendorId) || o.vendorId,
          totalAmount: o.totalAmount,
          fulfillmentStatus: o.fulfillmentStatus,
          preorderStage: o.preorderStage,
          preorderSourcingStatus: o.preorderSourcingStatus,
          delayCount: o.delayCount,
          estimatedDeliveryEnd: o.estimatedDeliveryEnd?.toISOString() || null,
          createdAt: o.createdAt.toISOString(),
        })),
        delayedOrdersCount: delayedOrders.length,
        metrics: {
          activePreorders: activePreorders.length,
          newPreorders: countStage(['preorder_placed']),
          awaitingSourcing: countStage(['vendor_confirmed', 'policy_verified']),
          supplierConfirmed: countStage(['sourcing_ordered', 'supplier_processing']),
          inTransit: countStage(['international_transit']),
          awaitingArrival: countStage(['customs_clearance', 'arrived_nigeria_hub', 'vendor_inspection_qc']),
          delayed: delayedOrders.length,
          approachingEta: approachingEtaCount,
          failedSourcing: failedSourcingOrders.length,
          cancelled: cancelledOrders.length,
          awaitingAdminAttention:
            preorderVendors.filter((v) => v.operatingModelRequestStatus === 'pending').length +
            delayedOrders.filter((o) => (o.delayCount || 0) >= PREORDER_MAX_DELAY_EXTENSIONS).length +
            disputedOrders.length,
          activePreorderCampaigns: activePreorderCampaigns.length,
          campaignsAwaitingReview,
          preorderListingsTotal: preorderListings.length,
        },
        performance: {
          totalPreorderOrders: total,
          completedCount: completedOrders.length,
          onTimeRatePct: completedOrders.length > 0 ? Math.round((onTimeCompletedCount / completedOrders.length) * 1000) / 10 : null,
          avgSourcingDays,
          delayRatePct: pct(delayedOrders.length),
          failedSourcingRatePct: pct(failedSourcingOrders.length),
          cancellationRatePct: pct(cancelledOrders.length),
          refundRatePct: pct(refundedOrders.length),
          disputedCount: disputedOrders.length,
          byCategory: Array.from(byCategoryMap.values()),
          byVendor: Array.from(byVendorMap.values()),
          campaignRedemptionTotal: allRedemptions.length,
          promotionCostByFunding: promoCostByFunding,
        },
        feePolicy: { ...PROPOSED_PREORDER_FEE_CONFIG, ...feePolicy },
      });
    } catch (err) {
      console.error('Admin preorder oversight error:', err);
      res.status(500).json({ error: 'Unable to load preorder oversight summary.' });
    }
  }
);

// ==================== 6. CATEGORY-ADAPTIVE SERVER SEARCH ====================

productUpgradeRouter.get('/catalogue/search', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    await ensureProductUpgradeSeeded();
    const state = await loadFullMarketplaceState();
    const rawQ = String(req.query.q || '').trim();
    const category = String(req.query.category || 'all').toLowerCase();
    const availability = String(req.query.availability || 'all').toLowerCase();
    const conditionType = String(req.query.conditionType || 'all').toLowerCase();
    const brand = String(req.query.brand || 'all').toLowerCase();
    const stateFilter = String(req.query.state || 'all').toLowerCase();
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const ram = String(req.query.ram || '').toLowerCase();
    const edition = String(req.query.edition || '').toLowerCase();
    const platform = String(req.query.platform || '').toLowerCase();
    const kitType = String(req.query.kitType || '').toLowerCase();
    const panelType = String(req.query.panelType || '').toLowerCase();
    const sortBy = String(req.query.sortBy || 'recommended');
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(60, Math.max(1, Number(req.query.limit || 24) || 24));

    const { expandedTerms } = expandMarketplaceSearchQuery(rawQ);
    const dbRows = await db.select().from(listingsTable);
    const dbById = new Map(dbRows.map((r) => [r.id, r]));

    let matches = state.listings.filter((l) => {
      const dbRow = dbById.get(l.id);
      if (dbRow?.listingStatus === 'archived' || dbRow?.listingStatus === 'paused') return false;
      if (l.status === 'Archived' || l.status === 'Paused') return false;
      if (category !== 'all' && String(l.category).toLowerCase() !== category) return false;
      const effectiveAvail = dbRow?.availabilityType || (l as any).availabilityType || 'ready_stock';
      if (availability !== 'all' && effectiveAvail !== availability) return false;
      const effectiveCond = dbRow?.conditionType || (l as any).conditionType || 'pre_owned';
      if (conditionType !== 'all' && effectiveCond !== conditionType) return false;
      if (brand !== 'all' && String(l.brand || '').toLowerCase() !== brand) return false;
      if (stateFilter !== 'all' && !String((l as any).vendorState || (l as any).city || '').toLowerCase().includes(stateFilter)) return false;
      if (Number.isFinite(minPrice) && l.price < (minPrice as number)) return false;
      if (Number.isFinite(maxPrice) && l.price > (maxPrice as number)) return false;

      const attrs = (dbRow?.categoryAttributesJson || (l as any).categoryAttributes || {}) as Record<string, unknown>;
      if (ram && !String(l.ram || attrs.ram || '').toLowerCase().includes(ram)) return false;
      if (edition && !String(attrs.edition || l.edition || l.title || '').toLowerCase().includes(edition)) return false;
      if (platform && !String(attrs.platform || l.title || '').toLowerCase().includes(platform)) return false;
      if (kitType && String(attrs.kitType || '').toLowerCase() !== kitType) return false;
      if (panelType && String(attrs.panelType || '').toLowerCase() !== panelType) return false;

      if (expandedTerms.length > 0) {
        const haystack = [
          l.title,
          l.brand,
          l.model,
          l.category,
          l.subcategory || '',
          l.storage || '',
          l.ram || '',
          JSON.stringify(attrs),
        ]
          .join(' ')
          .toLowerCase();
        return expandedTerms.some((term) => term.split(' ').every((tok) => haystack.includes(tok)));
      }
      return true;
    });

    if (sortBy === 'price_asc') matches = [...matches].sort((a, b) => a.price - b.price);
    else if (sortBy === 'price_desc') matches = [...matches].sort((a, b) => b.price - a.price);

    const total = matches.length;
    const offset = (page - 1) * limit;
    const items = matches.slice(offset, offset + limit).map((l) => {
      const dbRow = dbById.get(l.id);
      return {
        ...sanitizeListingForPublic(l),
        availabilityType: dbRow?.availabilityType || 'ready_stock',
        conditionType: dbRow?.conditionType || 'pre_owned',
        categoryAttributes: dbRow?.categoryAttributesJson || {},
        preorderMeta: dbRow?.preorderMetaJson || null,
      };
    });

    res.json({
      ok: true,
      query: rawQ,
      expandedTerms,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      adaptiveFilterKeys: getAdaptiveFilterKeysForCategory(category),
      items,
    });
  } catch (err) {
    console.error('Catalogue search error:', err);
    res.status(500).json({ error: 'Unable to search catalogue.' });
  }
});
