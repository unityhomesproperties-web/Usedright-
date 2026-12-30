import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  vendorDeliveryAuditLogs,
  vendorDeliveryProfiles,
  vendorDeliveryStateRules,
  vendors as vendorsTable,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  optionalAuth,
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
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  buildAllStatesRuleSummary,
  buildProductComparison,
  calculateVendorDeliveryEstimate,
  DEFAULT_SUSPICIOUS_DELIVERY_FEE_THRESHOLD_NAIRA,
  MAX_REASONABLE_DELIVERY_FEE_NAIRA,
  validateDeliveryProfileInput,
  type ComparisonSortKey,
  type ProductComparisonItemInput,
  type ShippingClassKey,
  type VendorDeliveryStateRuleDto,
} from '../../utils/deliveryPricingEngine.ts';
import {
  matchCanonicalNigerianState,
  NIGERIA_ALL_STATES,
  NIGERIA_STATE_COUNT,
  NIGERIA_TOTAL_JURISDICTIONS,
} from '../../utils/nigerianStates.ts';
import {
  extractPreorderDispatchFromListing,
  extractShippingClassFromListing,
  loadVendorDeliveryAuditHistory,
  loadVendorDeliveryProfileByVendorId,
  loadVendorDeliveryProfilesMap,
  writeVendorDeliveryAuditLog,
} from '../deliveryPricingService.ts';
import { calculateBuyerServiceCharge } from '../../utils/marketplace.ts';
import { formatPreorderSourcingLabel, normalizePreorderDeliveryWindow } from '../../utils/preorderEngine.ts';
import { resolveCanonicalCountry } from '../../utils/countries.ts';
import { loadVendorOperationsBatch } from '../vendorAvailabilityService.ts';
import { evaluateSameDayEligibility } from '../../utils/vendorAvailabilityEngine.ts';

export const deliveryPricingRouter = Router();

const StateRuleSchema = z.object({
  stateName: z.string().min(2).max(80),
  ruleType: z.enum(['default', 'custom', 'free', 'unavailable']),
  feeNaira: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA).nullable().optional(),
  etaMinDays: z.number().int().min(0).max(60).nullable().optional(),
  etaMaxDays: z.number().int().min(0).max(60).nullable().optional(),
  notes: z.string().max(240).nullable().optional(),
});

const UpsertDeliveryProfileSchema = z.object({
  vendorId: z.string().min(1).max(120).optional(),
  dispatchCountry: z.string().min(2).max(80).optional().default('Nigeria'),
  dispatchState: z.string().min(2).max(80),
  dispatchCityOrLga: z.string().min(2).max(100),
  localAreaKeywords: z.array(z.string().min(1).max(60)).max(25).optional().default([]),
  localDeliveryFeeNaira: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA),
  sameStateDeliveryFeeNaira: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA),
  defaultInterstateFeeNaira: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA),
  localEtaMinDays: z.number().int().min(0).max(60),
  localEtaMaxDays: z.number().int().min(0).max(60),
  sameStateEtaMinDays: z.number().int().min(0).max(60),
  sameStateEtaMaxDays: z.number().int().min(0).max(60),
  interstateEtaMinDays: z.number().int().min(0).max(60),
  interstateEtaMaxDays: z.number().int().min(0).max(60),
  shippingClassSurcharges: z
    .object({
      fragile: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA).optional(),
      bulky: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA).optional(),
      oversized_monitor: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA).optional(),
    })
    .optional()
    .default({}),
  stateRules: z.array(StateRuleSchema).max(40).optional(),
  status: z.enum(['active', 'draft']).optional().default('active'),
  reason: z.string().max(240).optional(),
});

const BulkStateRulesSchema = z.object({
  vendorId: z.string().min(1).max(120).optional(),
  states: z.array(z.string().min(2).max(80)).min(1).max(37),
  ruleType: z.enum(['default', 'custom', 'free', 'unavailable']),
  feeNaira: z.number().int().min(0).max(MAX_REASONABLE_DELIVERY_FEE_NAIRA).nullable().optional(),
  etaMinDays: z.number().int().min(0).max(60).nullable().optional(),
  etaMaxDays: z.number().int().min(0).max(60).nullable().optional(),
  notes: z.string().max(240).nullable().optional(),
  reason: z.string().max(240).optional(),
});

function isAdminUser(req: any): boolean {
  const user = req.auth?.user;
  const staff = req.auth?.staffProfile;
  if (!user) return false;
  if (isSuperAdminOrOwner(staff)) return true;
  if (
    hasStaffPermission(staff, 'vendor_marketplace', 'view') ||
    hasStaffPermission(staff, 'orders_operations', 'view')
  ) {
    return true;
  }
  return false;
}

function canManageDeliveryAdmin(req: any): boolean {
  const user = req.auth?.user;
  const staff = req.auth?.staffProfile;
  if (!user) return false;
  if (isSuperAdminOrOwner(staff)) return true;
  return Boolean(
    hasStaffPermission(staff, 'vendor_marketplace', 'manage') ||
      hasStaffPermission(staff, 'orders_operations', 'manage')
  );
}

function resolveRealOwnedVendorId(req: any, vendors: Array<{ id: string }>): string | null {
  const candidate = resolveVendorOwnerIdForUser(
    req.auth!.user,
    req.auth!.staffProfile,
    vendors as any
  );
  if (!candidate) return null;
  return vendors.some((v) => v.id === candidate) ? candidate : null;
}

// 1. Canonical 36 Nigerian states + Abuja (FCT)
deliveryPricingRouter.get('/delivery/states', (_req, res) => {
  res.json({
    stateCount: NIGERIA_STATE_COUNT,
    totalJurisdictions: NIGERIA_TOTAL_JURISDICTIONS,
    states: NIGERIA_ALL_STATES,
  });
});

// 2. Vendor: Get own delivery profile (or admin passing ?vendorId=)
deliveryPricingRouter.get('/vendor/delivery-profile', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const ownedVendorId = resolveRealOwnedVendorId(req, state.vendors);
    const requestedVendorId =
      typeof req.query.vendorId === 'string' && req.query.vendorId.trim()
        ? req.query.vendorId.trim()
        : null;

    let targetVendorId = ownedVendorId;
    if (requestedVendorId) {
      if (requestedVendorId !== ownedVendorId && !isAdminUser(req)) {
        res.status(403).json({
          error: 'Forbidden: You cannot view another vendor’s private delivery settings.',
        });
        return;
      }
      targetVendorId = requestedVendorId;
    }

    if (!targetVendorId) {
      res.status(403).json({ error: 'Vendor account required to manage delivery pricing.' });
      return;
    }

    const profile = await loadVendorDeliveryProfileByVendorId(targetVendorId);
    const auditLogs = await loadVendorDeliveryAuditHistory(targetVendorId, 25);
    res.json({
      vendorId: targetVendorId,
      configured: Boolean(profile),
      profile,
      statesSummary: profile ? buildAllStatesRuleSummary(profile) : [],
      auditLogs,
      suspiciousFeeThresholdNaira: DEFAULT_SUSPICIOUS_DELIVERY_FEE_THRESHOLD_NAIRA,
    });
  } catch (err) {
    console.error('Get vendor delivery profile error:', err);
    res.status(500).json({ error: 'Unable to load vendor delivery profile.' });
  }
});

// 3. Vendor: Create or update delivery profile & optional full state rule list
deliveryPricingRouter.put('/vendor/delivery-profile', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = UpsertDeliveryProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid delivery pricing input.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const ownedVendorId = resolveRealOwnedVendorId(req, state.vendors);
    const requestedVendorId = parsed.data.vendorId || null;

    let targetVendorId = ownedVendorId;
    if (requestedVendorId && requestedVendorId !== ownedVendorId) {
      if (!canManageDeliveryAdmin(req)) {
        res.status(403).json({
          error: 'Forbidden: You cannot modify another vendor’s delivery pricing profile.',
        });
        return;
      }
      targetVendorId = requestedVendorId;
    }

    if (!targetVendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }

    const [vendorRow] = await db
      .select()
      .from(vendorsTable)
      .where(eq(vendorsTable.id, targetVendorId))
      .limit(1);
    if (!vendorRow) {
      res.status(404).json({ error: 'Vendor record not found.' });
      return;
    }

    const validation = validateDeliveryProfileInput({
      dispatchState: parsed.data.dispatchState,
      dispatchCityOrLga: parsed.data.dispatchCityOrLga,
      localDeliveryFeeNaira: parsed.data.localDeliveryFeeNaira,
      sameStateDeliveryFeeNaira: parsed.data.sameStateDeliveryFeeNaira,
      defaultInterstateFeeNaira: parsed.data.defaultInterstateFeeNaira,
      localEtaMinDays: parsed.data.localEtaMinDays,
      localEtaMaxDays: parsed.data.localEtaMaxDays,
      sameStateEtaMinDays: parsed.data.sameStateEtaMinDays,
      sameStateEtaMaxDays: parsed.data.sameStateEtaMaxDays,
      interstateEtaMinDays: parsed.data.interstateEtaMinDays,
      interstateEtaMaxDays: parsed.data.interstateEtaMaxDays,
      shippingClassSurcharges: parsed.data.shippingClassSurcharges,
      stateRules: parsed.data.stateRules as VendorDeliveryStateRuleDto[] | undefined,
    });

    if (!validation.valid) {
      res.status(400).json({
        error: validation.errors[0],
        errors: validation.errors,
      });
      return;
    }

    const canonicalDispatchState = matchCanonicalNigerianState(parsed.data.dispatchState)!;
    const existingProfile = await loadVendorDeliveryProfileByVendorId(targetVendorId);
    const now = new Date();
    const profileId = existingProfile?.id || `vdp-${targetVendorId}`;
    const nextVersion = existingProfile ? existingProfile.profileVersion + 1 : 1;
    const nextStatus = validation.suspiciousFlag ? 'flagged_review' : parsed.data.status;
    const cleanKeywords = parsed.data.localAreaKeywords
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    if (!existingProfile) {
      await db.insert(vendorDeliveryProfiles).values({
        id: profileId,
        vendorId: targetVendorId,
        dispatchCountry: parsed.data.dispatchCountry || 'Nigeria',
        dispatchState: canonicalDispatchState,
        dispatchCityOrLga: parsed.data.dispatchCityOrLga.trim(),
        localAreaKeywords: cleanKeywords,
        currency: 'NGN',
        localDeliveryFeeNaira: parsed.data.localDeliveryFeeNaira,
        sameStateDeliveryFeeNaira: parsed.data.sameStateDeliveryFeeNaira,
        defaultInterstateFeeNaira: parsed.data.defaultInterstateFeeNaira,
        localEtaMinDays: parsed.data.localEtaMinDays,
        localEtaMaxDays: parsed.data.localEtaMaxDays,
        sameStateEtaMinDays: parsed.data.sameStateEtaMinDays,
        sameStateEtaMaxDays: parsed.data.sameStateEtaMaxDays,
        interstateEtaMinDays: parsed.data.interstateEtaMinDays,
        interstateEtaMaxDays: parsed.data.interstateEtaMaxDays,
        shippingClassSurchargesJson: parsed.data.shippingClassSurcharges || {},
        profileVersion: nextVersion,
        status: nextStatus,
        suspiciousPricingFlag: validation.suspiciousFlag,
        suspiciousPricingNotes: validation.suspiciousReasons.join(' | ') || null,
        updatedByUid: req.auth!.user.uid,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await db
        .update(vendorDeliveryProfiles)
        .set({
          dispatchCountry: parsed.data.dispatchCountry || 'Nigeria',
          dispatchState: canonicalDispatchState,
          dispatchCityOrLga: parsed.data.dispatchCityOrLga.trim(),
          localAreaKeywords: cleanKeywords,
          localDeliveryFeeNaira: parsed.data.localDeliveryFeeNaira,
          sameStateDeliveryFeeNaira: parsed.data.sameStateDeliveryFeeNaira,
          defaultInterstateFeeNaira: parsed.data.defaultInterstateFeeNaira,
          localEtaMinDays: parsed.data.localEtaMinDays,
          localEtaMaxDays: parsed.data.localEtaMaxDays,
          sameStateEtaMinDays: parsed.data.sameStateEtaMinDays,
          sameStateEtaMaxDays: parsed.data.sameStateEtaMaxDays,
          interstateEtaMinDays: parsed.data.interstateEtaMinDays,
          interstateEtaMaxDays: parsed.data.interstateEtaMaxDays,
          shippingClassSurchargesJson: parsed.data.shippingClassSurcharges || {},
          profileVersion: nextVersion,
          status: nextStatus,
          suspiciousPricingFlag: validation.suspiciousFlag,
          suspiciousPricingNotes: validation.suspiciousReasons.join(' | ') || null,
          updatedByUid: req.auth!.user.uid,
          updatedAt: now,
        })
        .where(eq(vendorDeliveryProfiles.id, profileId));
    }

    // Only replace stateRules if explicitly passed in the request body
    if (Array.isArray(parsed.data.stateRules)) {
      await db
        .delete(vendorDeliveryStateRules)
        .where(eq(vendorDeliveryStateRules.profileId, profileId));

      const nonDefaultRules = validation.normalizedStateRules.filter(
        (r) => r.ruleType !== 'default' || r.etaMinDays !== null || r.etaMaxDays !== null || r.notes
      );
      if (nonDefaultRules.length > 0) {
        await db.insert(vendorDeliveryStateRules).values(
          nonDefaultRules.map((rule) => ({
            id: `vdsr-${crypto.randomUUID()}`,
            profileId,
            vendorId: targetVendorId,
            stateName: rule.stateName,
            ruleType: rule.ruleType,
            feeNaira: rule.ruleType === 'free' ? 0 : rule.ruleType === 'custom' ? rule.feeNaira : null,
            etaMinDays: rule.etaMinDays ?? null,
            etaMaxDays: rule.etaMaxDays ?? null,
            notes: rule.notes ?? null,
            updatedAt: now,
          }))
        );
      }
    }

    const updatedProfile = await loadVendorDeliveryProfileByVendorId(targetVendorId);

    await writeVendorDeliveryAuditLog({
      vendorId: targetVendorId,
      profileId,
      actorUid: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      action: existingProfile ? 'profile_updated' : 'profile_created',
      beforeSnapshot: existingProfile ? (existingProfile as unknown as Record<string, unknown>) : {},
      afterSnapshot: updatedProfile ? (updatedProfile as unknown as Record<string, unknown>) : {},
      reason:
        parsed.data.reason ||
        (existingProfile
          ? 'Vendor updated delivery pricing settings (applies to future orders only).'
          : 'Vendor created delivery pricing profile.'),
    });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      actorType: 'vendor',
      department: 'vendor_action',
      action: existingProfile ? 'vendor_delivery_profile_updated' : 'vendor_delivery_profile_created',
      targetType: 'vendor_delivery_profile',
      targetId: profileId,
      beforeState: existingProfile ? { profileVersion: existingProfile.profileVersion } : null,
      afterState: {
        vendorId: targetVendorId,
        profileVersion: nextVersion,
        suspiciousPricingFlag: validation.suspiciousFlag,
        dispatchState: canonicalDispatchState,
        dispatchCityOrLga: parsed.data.dispatchCityOrLga.trim(),
      },
      reason:
        parsed.data.reason ||
        (existingProfile
          ? 'Vendor updated delivery pricing settings (applies to future orders only).'
          : 'Vendor created delivery pricing profile.'),
    });

    emitRealtimeEvent({
      eventType: 'delivery_profile.updated',
      vendorIds: [targetVendorId],
      adminStaff: true,
      broadcastAll: !validation.suspiciousFlag,
      isDemo: vendorRow.isDemo,
      payload: {
        vendorId: targetVendorId,
        vendorName: vendorRow.name,
        profileVersion: nextVersion,
        dispatchState: canonicalDispatchState,
        dispatchCityOrLga: parsed.data.dispatchCityOrLga.trim(),
        suspiciousPricingFlag: validation.suspiciousFlag,
        updatedAt: now.toISOString(),
      },
    });

    res.json({
      ok: true,
      profile: updatedProfile,
      statesSummary: updatedProfile ? buildAllStatesRuleSummary(updatedProfile) : [],
      suspiciousPricingFlag: validation.suspiciousFlag,
      suspiciousReasons: validation.suspiciousReasons,
      notice: 'Updated rates apply to future checkouts only. Existing paid orders retain their original snapshots.',
    });
  } catch (err) {
    console.error('Upsert vendor delivery profile error:', err);
    res.status(500).json({ error: 'Unable to save vendor delivery profile.' });
  }
});

// 4. Vendor: Bulk update state-specific delivery rules (e.g. select 5 states and apply ₦4,500 or Free or Unavailable)
deliveryPricingRouter.put('/vendor/delivery-profile/states/bulk', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = BulkStateRulesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid bulk state update request.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const ownedVendorId = resolveRealOwnedVendorId(req, state.vendors);
    const targetVendorId = parsed.data.vendorId || ownedVendorId;
    if (!targetVendorId || (targetVendorId !== ownedVendorId && !canManageDeliveryAdmin(req))) {
      res.status(403).json({
        error: 'Forbidden: You cannot modify delivery state rules for this vendor.',
      });
      return;
    }

    const profile = await loadVendorDeliveryProfileByVendorId(targetVendorId);
    if (!profile) {
      res.status(404).json({
        error: 'Save your base dispatch location and default rates before applying bulk state rules.',
      });
      return;
    }

    const canonicalStates: string[] = [];
    for (const raw of parsed.data.states) {
      const c = matchCanonicalNigerianState(raw);
      if (!c) {
        res.status(400).json({ error: `Unrecognized Nigerian state: "${raw}".` });
        return;
      }
      if (!canonicalStates.includes(c)) canonicalStates.push(c);
    }

    if (parsed.data.ruleType === 'custom' && (parsed.data.feeNaira === null || parsed.data.feeNaira === undefined)) {
      res.status(400).json({ error: 'Provide a whole Naira fee when applying a custom rate.' });
      return;
    }

    if (
      parsed.data.etaMinDays !== undefined &&
      parsed.data.etaMinDays !== null &&
      parsed.data.etaMaxDays !== undefined &&
      parsed.data.etaMaxDays !== null &&
      parsed.data.etaMaxDays < parsed.data.etaMinDays
    ) {
      res.status(400).json({ error: 'Maximum ETA days must be greater than or equal to minimum ETA days.' });
      return;
    }

    const now = new Date();
    const suspicious =
      parsed.data.ruleType === 'custom' &&
      Number(parsed.data.feeNaira ?? 0) >= DEFAULT_SUSPICIOUS_DELIVERY_FEE_THRESHOLD_NAIRA;

    await db
      .delete(vendorDeliveryStateRules)
      .where(
        and(
          eq(vendorDeliveryStateRules.profileId, profile.id),
          inArray(vendorDeliveryStateRules.stateName, canonicalStates)
        )
      );

    if (parsed.data.ruleType !== 'default' || parsed.data.etaMinDays != null || parsed.data.notes) {
      await db.insert(vendorDeliveryStateRules).values(
        canonicalStates.map((stateName) => ({
          id: `vdsr-${crypto.randomUUID()}`,
          profileId: profile.id,
          vendorId: targetVendorId,
          stateName,
          ruleType: parsed.data.ruleType,
          feeNaira:
            parsed.data.ruleType === 'free'
              ? 0
              : parsed.data.ruleType === 'custom'
              ? Number(parsed.data.feeNaira)
              : null,
          etaMinDays: parsed.data.etaMinDays ?? null,
          etaMaxDays: parsed.data.etaMaxDays ?? null,
          notes: parsed.data.notes ?? null,
          updatedAt: now,
        }))
      );
    }

    const nextVersion = profile.profileVersion + 1;
    await db
      .update(vendorDeliveryProfiles)
      .set({
        profileVersion: nextVersion,
        suspiciousPricingFlag: suspicious || profile.suspiciousPricingFlag,
        suspiciousPricingNotes: suspicious
          ? `Bulk custom fee (₦${Number(parsed.data.feeNaira).toLocaleString('en-NG')}) set for ${canonicalStates.join(', ')}.`
          : profile.suspiciousPricingNotes,
        status: suspicious ? 'flagged_review' : profile.status,
        updatedByUid: req.auth!.user.uid,
        updatedAt: now,
      })
      .where(eq(vendorDeliveryProfiles.id, profile.id));

    const updatedProfile = await loadVendorDeliveryProfileByVendorId(targetVendorId);

    await writeVendorDeliveryAuditLog({
      vendorId: targetVendorId,
      profileId: profile.id,
      actorUid: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      action: 'bulk_updated',
      beforeSnapshot: { stateRuleCount: profile.stateRules.length, version: profile.profileVersion },
      afterSnapshot: {
        updatedStates: canonicalStates,
        ruleType: parsed.data.ruleType,
        feeNaira: parsed.data.ruleType === 'free' ? 0 : parsed.data.feeNaira ?? null,
        version: nextVersion,
      },
      reason: parsed.data.reason || `Bulk updated ${canonicalStates.length} destination states.`,
    });

    emitRealtimeEvent({
      eventType: 'delivery_profile.updated',
      vendorIds: [targetVendorId],
      adminStaff: true,
      broadcastAll: !suspicious,
      payload: {
        vendorId: targetVendorId,
        profileVersion: nextVersion,
        updatedStates: canonicalStates,
        ruleType: parsed.data.ruleType,
        suspiciousPricingFlag: suspicious,
      },
    });

    res.json({
      ok: true,
      profile: updatedProfile,
      statesSummary: updatedProfile ? buildAllStatesRuleSummary(updatedProfile) : [],
      updatedCount: canonicalStates.length,
    });
  } catch (err) {
    console.error('Bulk update delivery state rules error:', err);
    res.status(500).json({ error: 'Unable to apply bulk state delivery rules.' });
  }
});

// 5. Public privacy-safe storefront delivery info (never exposes private street addresses)
deliveryPricingRouter.get('/vendors/:id/delivery-info', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendorId = String(req.params.id || '').trim();
    const profile = await loadVendorDeliveryProfileByVendorId(vendorId);
    if (!profile || profile.status === 'draft') {
      res.json({
        vendorId,
        configured: false,
        deliveryInfo: null,
        statesSummary: [],
      });
      return;
    }

    const summary = buildAllStatesRuleSummary(profile);
    res.json({
      vendorId,
      configured: true,
      deliveryInfo: {
        dispatchCountry: profile.dispatchCountry,
        dispatchState: profile.dispatchState,
        dispatchCityOrLga: profile.dispatchCityOrLga,
        dispatchLocationLabel: `${profile.dispatchCityOrLga}, ${profile.dispatchState}`,
        currency: 'NGN',
        localDeliveryFeeNaira: profile.localDeliveryFeeNaira,
        sameStateDeliveryFeeNaira: profile.sameStateDeliveryFeeNaira,
        defaultInterstateFeeNaira: profile.defaultInterstateFeeNaira,
        localEtaMinDays: profile.localEtaMinDays,
        localEtaMaxDays: profile.localEtaMaxDays,
        sameStateEtaMinDays: profile.sameStateEtaMinDays,
        sameStateEtaMaxDays: profile.sameStateEtaMaxDays,
        interstateEtaMinDays: profile.interstateEtaMinDays,
        interstateEtaMaxDays: profile.interstateEtaMaxDays,
        shippingClassSurcharges: profile.shippingClassSurcharges,
        freeStates: summary.filter((s) => s.available && s.isFree).map((s) => s.stateName),
        unavailableStates: summary.filter((s) => !s.available).map((s) => s.stateName),
        profileVersion: profile.profileVersion,
        updatedAt: profile.updatedAt,
      },
      statesSummary: summary,
    });
  } catch (err) {
    console.error('Get public vendor delivery info error:', err);
    res.status(500).json({ error: 'Unable to load vendor delivery information.' });
  }
});

// 6. Public delivery fee & ETA estimator (works unauthenticated for Product Page delivery checker!)
deliveryPricingRouter.post('/delivery/estimate', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      vendorId: z.string().min(1).max(120),
      destinationState: z.string().min(2).max(80),
      destinationCity: z.string().max(100).optional().nullable(),
      listingId: z.string().max(120).optional().nullable(),
      shippingClass: z.enum(['standard', 'fragile', 'bulky', 'oversized_monitor']).optional(),
      fulfillmentType: z.enum(['ready_stock', 'preorder']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid vendorId and Nigerian destinationState.' });
      return;
    }

    const profile = await loadVendorDeliveryProfileByVendorId(parsed.data.vendorId);
    let shippingClass: ShippingClassKey = parsed.data.shippingClass || 'standard';
    let fulfillmentType: 'ready_stock' | 'preorder' = parsed.data.fulfillmentType || 'ready_stock';
    let preorderDispatch = null;

    if (parsed.data.listingId) {
      const state = await loadFullMarketplaceState();
      const listing = state.listings.find((l) => l.id === parsed.data.listingId) as any;
      if (listing) {
        if (!parsed.data.shippingClass) {
          shippingClass = extractShippingClassFromListing(listing);
        }
        if (!parsed.data.fulfillmentType && listing.availabilityType === 'preorder') {
          fulfillmentType = 'preorder';
        }
        if (fulfillmentType === 'preorder') {
          preorderDispatch = extractPreorderDispatchFromListing(listing);
        }
      }
    }

    const estimate = calculateVendorDeliveryEstimate({
      profile: profile && profile.status !== 'draft' ? profile : null,
      destinationState: parsed.data.destinationState,
      destinationCity: parsed.data.destinationCity || null,
      shippingClass,
      fulfillmentType,
      preorderDispatch,
    });

    res.json({ estimate, authoritative: true });
  } catch (err) {
    console.error('Delivery estimate error:', err);
    res.status(500).json({ error: 'Unable to calculate delivery estimate.' });
  }
});

// 7. Public server-authoritative Product Comparison & Total Delivered Price API
deliveryPricingRouter.post('/products/compare', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      listingIds: z.array(z.string().min(1).max(120)).min(1).max(6),
      destinationState: z.string().min(2).max(80),
      destinationCity: z.string().max(100).optional().nullable(),
      sortBy: z
        .enum(['lowest_total_delivered', 'lowest_product_price', 'lowest_delivery_fee', 'fastest_delivery'])
        .optional()
        .default('lowest_total_delivered'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide 1 to 6 listingIds and a valid Nigerian destinationState.' });
      return;
    }

    const canonicalDest = matchCanonicalNigerianState(parsed.data.destinationState);
    if (!canonicalDest) {
      res.status(400).json({ error: 'Please choose a valid Nigerian state or Abuja (FCT).' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const uniqueIds = Array.from(new Set(parsed.data.listingIds));
    const selectedListings = uniqueIds
      .map((id) => state.listings.find((l) => l.id === id))
      .filter(Boolean) as Array<any>;

    if (selectedListings.length === 0) {
      res.status(404).json({ error: 'No matching listings found to compare.' });
      return;
    }

    const vendorIds = Array.from(new Set(selectedListings.map((l) => String(l.sellerId))));
    const [profilesMap, opsBatch] = await Promise.all([
      loadVendorDeliveryProfilesMap(vendorIds),
      loadVendorOperationsBatch({
        vendorIds,
        vendorsMeta: new Map(
          state.vendors.map((v) => [v.id, { operatingModel: v.operatingModel, suspended: v.isSuspended }])
        ),
      }),
    ]);

    const extrasByListing: Record<string, Record<string, unknown>> = {};
    const compareInputs: ProductComparisonItemInput[] = selectedListings.map((listing) => {
      const vendor = state.vendors.find((v) => v.id === listing.sellerId);
      const profile = profilesMap[listing.sellerId];
      const fType: 'ready_stock' | 'preorder' =
        listing.availabilityType === 'preorder' ? 'preorder' : 'ready_stock';
      const shippingClass = extractShippingClassFromListing(listing);
      const preorderDispatch = fType === 'preorder' ? extractPreorderDispatchFromListing(listing) : null;
      const estimate = calculateVendorDeliveryEstimate({
        profile: profile && profile.status !== 'draft' ? profile : null,
        destinationState: canonicalDest,
        destinationCity: parsed.data.destinationCity || null,
        shippingClass,
        fulfillmentType: fType,
        preorderDispatch,
      });
      const availability = opsBatch.availabilityByVendor[listing.sellerId] || null;
      const sameDayEstimate = evaluateSameDayEligibility({
        rules: opsBatch.sameDayRulesByVendor[listing.sellerId] || [],
        usageByRuleId: opsBatch.usageByRuleId,
        destinationState: canonicalDest,
        destinationCity: parsed.data.destinationCity || null,
        fulfillmentType: fType,
        availability,
      });

      const condReport = listing.conditionReport || {};
      const attrs = listing.categoryAttributesJson || listing.categoryAttributes || {};
      const pMeta = listing.preorderMetaJson || listing.preorderMeta || {};
      const estimatedServiceFee = calculateBuyerServiceCharge(
        Math.round(Number(listing.price || 0)),
        state.feeConfig?.customerFeeRate,
        state.feeConfig?.customerFeeCapNaira,
        state.feeConfig?.customerFeeMinNaira
      );

      const sourcingStatus = fType === 'preorder' ? String(pMeta?.sourcingStatus || listing.preorderSourcingStatus || 'not_yet_ordered') : null;
      const rawRepairs = condReport?.repairHistory ?? condReport?.repairs ?? attrs?.repairHistory ?? null;
      const repairHistoryLabel =
        typeof rawRepairs === 'string' && rawRepairs.trim()
          ? rawRepairs.trim()
          : Array.isArray(rawRepairs) && rawRepairs.length > 0
          ? rawRepairs.join(', ')
          : condReport?.replacedParts && Array.isArray(condReport.replacedParts) && condReport.replacedParts.length > 0
          ? `Replaced: ${condReport.replacedParts.join(', ')}`
          : null;
      const rawDefects = condReport?.visibleDefects ?? condReport?.defects ?? listing.disclosedFaults ?? null;
      const visibleDefectsLabel =
        typeof rawDefects === 'string' && rawDefects.trim()
          ? rawDefects.trim()
          : Array.isArray(rawDefects) && rawDefects.length > 0
          ? rawDefects.map((d: any) => (typeof d === 'string' ? d : d?.label || d?.description || '')).filter(Boolean).join(', ')
          : null;
      const originalPriceNaira =
        typeof listing.originalPrice === 'number' && listing.originalPrice > Number(listing.price || 0)
          ? Math.round(listing.originalPrice)
          : null;
      const resolvedSourcingCountry =
        fType === 'preorder'
          ? resolveCanonicalCountry({
              code: pMeta?.sourcingCountryCode ? String(pMeta.sourcingCountryCode) : null,
              name: pMeta?.sourcingCountry ? String(pMeta.sourcingCountry) : null,
            })
          : null;
      const preorderWindow =
        fType === 'preorder' ? normalizePreorderDeliveryWindow(pMeta) : null;
      extrasByListing[listing.id] = {
        sameDayEstimate,
        vendorAvailability: availability,
        vendorOperatingModel: vendor?.operatingModel || null,
        preorderSourcingStatus: sourcingStatus,
        preorderSourcingLabel: sourcingStatus ? formatPreorderSourcingLabel(sourcingStatus, { short: true }) : null,
        sourcingCountryCode: resolvedSourcingCountry?.code || null,
        estimatedDeliveryWindow: preorderWindow,
        estimatedDeliveryWindowLabel: preorderWindow?.label || null,
        photoKind: fType === 'preorder' ? pMeta?.photoKind || 'representative_model' : 'actual_unit',
        expectedDispatchLabel: fType === 'preorder' ? estimate.expectedDispatchLabel : null,
        originalPriceNaira,
        conditionType: listing.conditionType || null,
        repairHistory: repairHistoryLabel,
        visibleDefects: visibleDefectsLabel,
        stockQuantity: typeof listing.quantity === 'number' ? listing.quantity : null,
        returnPolicyLabel: '30-day eligible return policy · 24h inspection after receipt',
      };

      return {
        listingId: listing.id,
        title: listing.title,
        brand: listing.brand || attrs.brand || '',
        model: listing.model || attrs.model || listing.title,
        category: listing.category,
        storage: listing.storage || attrs.storage || null,
        ram: attrs.ram || null,
        color: listing.color || attrs.color || null,
        condition: listing.cosmeticGrade || listing.conditionType || null,
        batteryHealth:
          typeof condReport.batteryHealth === 'number'
            ? condReport.batteryHealth
            : typeof attrs.batteryHealth === 'number'
            ? attrs.batteryHealth
            : null,
        batteryCycles:
          typeof condReport.batteryCycles === 'number'
            ? condReport.batteryCycles
            : null,
        warrantySummary:
          pMeta?.warrantySummary ||
          (vendor?.additionalWarrantyMonths
            ? `${vendor.additionalWarrantyMonths}-month vendor warranty`
            : 'Standard 30-day eligible return policy'),
        accessoriesIncluded: Array.isArray(listing.includedItems)
          ? listing.includedItems
          : Array.isArray(attrs.accessoriesIncluded)
          ? attrs.accessoriesIncluded
          : [],
        fulfillmentType: fType,
        sourcingCountry:
          fType === 'preorder'
            ? resolvedSourcingCountry?.name || pMeta?.sourcingCountry || null
            : null,
        productPriceNaira: Math.round(Number(listing.price || 0)),
        vendorId: listing.sellerId,
        vendorName: vendor?.name || listing.sellerName || 'Verified Vendor',
        vendorVerified: Boolean(vendor?.verificationBadge ?? listing.sellerVerified),
        imageUrl: Array.isArray(listing.images) ? listing.images[0] : null,
        deliveryEstimate: estimate,
        estimatedPlatformServiceFeeNaira: estimatedServiceFee,
      };
    });

    const comparison = buildProductComparison(compareInputs, parsed.data.sortBy as ComparisonSortKey);
    res.json({
      destinationState: canonicalDest,
      destinationCity: parsed.data.destinationCity || null,
      sortBy: parsed.data.sortBy,
      ...comparison,
      rows: comparison.rows.map((row) => ({
        ...row,
        ...(extrasByListing[row.listingId] || {}),
      })),
      authoritative: true,
    });
  } catch (err) {
    console.error('Product compare error:', err);
    res.status(500).json({ error: 'Unable to compare products.' });
  }
});

// 7b. Authoritative Batch Delivery Quote API (ONE engine powering Product Cards, Explore, PDP, Storefront, Cart & Checkout!)
deliveryPricingRouter.post('/delivery/quotes/batch', optionalAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      destinationState: z.string().min(2).max(80),
      destinationCity: z.string().max(100).optional().nullable(),
      listingIds: z.array(z.string().min(1).max(120)).min(1).max(80),
      availabilityFilters: z
        .array(
          z.enum([
            'online_now',
            'accepting_orders',
            'available_for_delivery',
            'preorder_available',
          ])
        )
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide destinationState and 1–80 listingIds.' });
      return;
    }
    const canonicalDest = matchCanonicalNigerianState(parsed.data.destinationState);
    if (!canonicalDest) {
      res.status(400).json({ error: 'Please select a valid Nigerian state or Abuja (FCT).' });
      return;
    }

    const state = await loadFullMarketplaceState();
    const uniqueIds = Array.from(new Set(parsed.data.listingIds));
    const listings = uniqueIds
      .map((id) => state.listings.find((l) => l.id === id))
      .filter(Boolean) as Array<any>;
    const vendorIds = Array.from(new Set(listings.map((l) => String(l.sellerId))));

    const [profilesMap, opsBatch] = await Promise.all([
      loadVendorDeliveryProfilesMap(vendorIds),
      loadVendorOperationsBatch({
        vendorIds,
        vendorsMeta: new Map(
          state.vendors.map((v) => [v.id, { operatingModel: v.operatingModel, suspended: v.isSuspended }])
        ),
      }),
    ]);

    const quoteExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const quotesByListingId: Record<string, any> = {};

    for (const listing of listings) {
      const profile = profilesMap[listing.sellerId] || null;
      const fType: 'ready_stock' | 'preorder' =
        listing.availabilityType === 'preorder' ? 'preorder' : 'ready_stock';
      const shippingClass = extractShippingClassFromListing(listing);
      const preorderDispatch = fType === 'preorder' ? extractPreorderDispatchFromListing(listing) : null;
      const pMeta = listing.preorderMetaJson || listing.preorderMeta || {};
      const sourcingStatus =
        fType === 'preorder'
          ? String(pMeta?.sourcingStatus || listing.preorderSourcingStatus || 'not_yet_ordered')
          : null;

      const estimate = calculateVendorDeliveryEstimate({
        profile: profile && profile.status !== 'draft' ? profile : null,
        destinationState: canonicalDest,
        destinationCity: parsed.data.destinationCity || null,
        shippingClass,
        fulfillmentType: fType,
        preorderDispatch,
      });

      const availability = opsBatch.availabilityByVendor[listing.sellerId] || null;
      const sameDayEstimate = evaluateSameDayEligibility({
        rules: opsBatch.sameDayRulesByVendor[listing.sellerId] || [],
        usageByRuleId: opsBatch.usageByRuleId,
        destinationState: canonicalDest,
        destinationCity: parsed.data.destinationCity || null,
        fulfillmentType: fType,
        availability,
      });

      const productPrice = Math.round(Number(listing.price || 0));
      const serviceFee = calculateBuyerServiceCharge(
        productPrice,
        state.feeConfig?.customerFeeRate,
        state.feeConfig?.customerFeeCapNaira,
        state.feeConfig?.customerFeeMinNaira
      );

      const isConfigured = Boolean(profile && profile.status !== 'draft');
      const totalDeliveredNaira =
        !estimate.available || estimate.totalDeliveryFeeNaira === null
          ? null
          : productPrice + estimate.totalDeliveryFeeNaira + serviceFee;

      const resolvedBatchCountry =
        fType === 'preorder'
          ? resolveCanonicalCountry({
              code: pMeta?.sourcingCountryCode ? String(pMeta.sourcingCountryCode) : null,
              name: pMeta?.sourcingCountry ? String(pMeta.sourcingCountry) : null,
            })
          : null;
      const batchPreorderWindow =
        fType === 'preorder' ? normalizePreorderDeliveryWindow(pMeta) : null;

      quotesByListingId[listing.id] = {
        listingId: listing.id,
        vendorId: listing.sellerId,
        quoteId: `dq-${listing.id}-${canonicalDest.replace(/\W+/g, '').toLowerCase()}-v${profile?.profileVersion || 0}`,
        quoteExpiresAt,
        destinationState: canonicalDest,
        destinationCity: parsed.data.destinationCity || null,
        configured: isConfigured,
        deliveryEstimate: estimate,
        sameDayEstimate,
        vendorAvailability: availability,
        pickupEnabled: availability?.pickupEnabled ?? true,
        fulfillmentType: fType,
        preorderSourcingStatus: sourcingStatus,
        preorderSourcingLabel: sourcingStatus
          ? formatPreorderSourcingLabel(sourcingStatus, { short: true })
          : null,
        sourcingCountry:
          fType === 'preorder'
            ? resolvedBatchCountry?.name || pMeta?.sourcingCountry || null
            : null,
        sourcingCountryCode: resolvedBatchCountry?.code || null,
        estimatedDeliveryWindow: batchPreorderWindow,
        estimatedDeliveryWindowLabel: batchPreorderWindow?.label || null,
        estimatedServiceFeeNaira: serviceFee,
        estimatedDeliveredTotalNaira: totalDeliveredNaira,
        authoritative: isConfigured,
      };
    }

    const requestedFilters = parsed.data.availabilityFilters || [];
    const matchingListingIds = listings
      .filter((listing) => {
        if (requestedFilters.length === 0) return true;
        const quote = quotesByListingId[listing.id];
        if (!quote) return false;
        const av = quote.vendorAvailability;
        return requestedFilters.every((filterKey) => {
          if (filterKey === 'online_now') {
            return Boolean(av?.onlineNow || av?.onlinePresence === 'online');
          }
          if (filterKey === 'accepting_orders') {
            if (!av) return false;
            return Boolean(
              av.acceptingOrdersNow !== false &&
                av.storeStatus !== 'closed' &&
                av.storeStatus !== 'temporarily_paused' &&
                av.storeStatus !== 'suspended' &&
                av.canAcceptNewOrders !== false
            );
          }
          if (filterKey === 'available_for_delivery') {
            return Boolean(
              quote.fulfillmentType === 'ready_stock' &&
                quote.deliveryEstimate?.available !== false &&
                (av?.canAcceptNewOrders ?? true) !== false
            );
          }
          if (filterKey === 'preorder_available') {
            return Boolean(
              quote.fulfillmentType === 'preorder' &&
                (av?.canAcceptNewOrders ?? true) !== false
            );
          }
          return true;
        });
      })
      .map((l) => String(l.id));

    res.json({
      destinationState: canonicalDest,
      destinationCity: parsed.data.destinationCity || null,
      quoteExpiresAt,
      quotesByListingId,
      appliedAvailabilityFilters: requestedFilters,
      matchingListingIds,
    });
  } catch (err) {
    console.error('Batch delivery quotes error:', err);
    res.status(500).json({ error: 'Unable to calculate delivery quotes.' });
  }
});

// 8. Admin: Delivery governance overview (all vendor profiles, suspicious flags, coverage summary, audits)
deliveryPricingRouter.get('/admin/delivery-governance', requireAuth(), async (req, res) => {
  try {
    if (!isAdminUser(req)) {
      res.status(403).json({ error: 'Forbidden: Admin access required.' });
      return;
    }
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const profilesMap = await loadVendorDeliveryProfilesMap();

    const profiles = Object.values(profilesMap).map((profile) => {
      const vendor = state.vendors.find((v) => v.id === profile.vendorId);
      const summary = buildAllStatesRuleSummary(profile);
      return {
        ...profile,
        vendorName: vendor?.name || profile.vendorId,
        vendorNumber: vendor?.vendorNumber || '',
        operatingModel: (vendor as any)?.operatingModel || 'available_for_delivery',
        freeStatesCount: summary.filter((s) => s.available && s.isFree).length,
        unavailableStatesCount: summary.filter((s) => !s.available).length,
        customStatesCount: summary.filter((s) => s.ruleType === 'custom').length,
      };
    });

    const unconfiguredVendors = state.vendors
      .filter((v) => !profilesMap[v.id])
      .map((v) => ({ id: v.id, name: v.name, state: v.state }));

    const recentAudits = await db
      .select()
      .from(vendorDeliveryAuditLogs)
      .orderBy(desc(vendorDeliveryAuditLogs.createdAt))
      .limit(50);

    res.json({
      summary: {
        configuredVendorsCount: profiles.length,
        unconfiguredVendorsCount: unconfiguredVendors.length,
        flaggedCount: profiles.filter((p) => p.suspiciousPricingFlag || p.status === 'flagged_review').length,
        suspiciousThresholdNaira: DEFAULT_SUSPICIOUS_DELIVERY_FEE_THRESHOLD_NAIRA,
      },
      profiles,
      unconfiguredVendors,
      recentAudits: recentAudits.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('Admin delivery governance error:', err);
    res.status(500).json({ error: 'Unable to load delivery governance overview.' });
  }
});

// 9. Admin: Clear or flag a vendor delivery profile for suspicious pricing review
deliveryPricingRouter.post('/admin/delivery-governance/:vendorId/review', requireAuth(), async (req, res) => {
  try {
    if (!canManageDeliveryAdmin(req)) {
      res.status(403).json({ error: 'Forbidden: Operations/Vendor management permission required.' });
      return;
    }
    const schema = z.object({
      decision: z.enum(['clear_flag', 'flag_review']),
      notes: z.string().min(3).max(400),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide decision (clear_flag | flag_review) and review notes.' });
      return;
    }

    const vendorId = String(req.params.vendorId || '').trim();
    const profile = await loadVendorDeliveryProfileByVendorId(vendorId);
    if (!profile) {
      res.status(404).json({ error: 'Vendor delivery profile not found.' });
      return;
    }

    const isClearing = parsed.data.decision === 'clear_flag';
    await db
      .update(vendorDeliveryProfiles)
      .set({
        suspiciousPricingFlag: !isClearing,
        status: isClearing ? 'active' : 'flagged_review',
        suspiciousPricingNotes: parsed.data.notes.trim(),
        updatedByUid: req.auth!.user.uid,
        updatedAt: new Date(),
      })
      .where(eq(vendorDeliveryProfiles.id, profile.id));

    await writeVendorDeliveryAuditLog({
      vendorId,
      profileId: profile.id,
      actorUid: req.auth!.user.uid,
      actorRole: req.auth!.user.role,
      action: isClearing ? 'admin_cleared' : 'admin_flagged',
      beforeSnapshot: { status: profile.status, suspiciousPricingFlag: profile.suspiciousPricingFlag },
      afterSnapshot: { status: isClearing ? 'active' : 'flagged_review', suspiciousPricingFlag: !isClearing },
      reason: parsed.data.notes.trim(),
    });

    emitRealtimeEvent({
      eventType: 'delivery_profile.updated',
      vendorIds: [vendorId],
      adminStaff: true,
      payload: {
        vendorId,
        decision: parsed.data.decision,
        status: isClearing ? 'active' : 'flagged_review',
      },
    });

    res.json({ ok: true, vendorId, status: isClearing ? 'active' : 'flagged_review' });
  } catch (err) {
    console.error('Admin review delivery profile error:', err);
    res.status(500).json({ error: 'Unable to review vendor delivery profile.' });
  }
});
