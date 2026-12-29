import crypto from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  users,
  vendorAvailabilitySettings,
  vendorDeliveryProfiles,
  vendorSameDayRules,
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
import { emitRealtimeEvent } from '../realtimeHub.ts';
import {
  loadVendorAvailabilitySettings,
  loadVendorOperationsBatch,
  loadVendorSameDayRules,
  recordVendorHeartbeat,
} from '../vendorAvailabilityService.ts';
import {
  DEFAULT_WEEKLY_OPERATING_HOURS,
  evaluateSameDayEligibility,
  evaluateVendorAvailability,
} from '../../utils/vendorAvailabilityEngine.ts';
import { matchCanonicalNigerianState } from '../../utils/nigerianStates.ts';

export const vendorOperationsRouter = Router();

function isAdminViewer(req: any): boolean {
  const staff = req.auth?.staffProfile;
  if (!req.auth?.user) return false;
  if (isSuperAdminOrOwner(staff)) return true;
  return Boolean(
    hasStaffPermission(staff, 'vendor_marketplace', 'view') ||
      hasStaffPermission(staff, 'orders_operations', 'view')
  );
}

function canAdminManageVendors(req: any): boolean {
  const staff = req.auth?.staffProfile;
  if (!req.auth?.user) return false;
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

// Coarse Nigeria bounding-box lookup fallback when external reverse-geocoder is unreachable.
// Coordinates are evaluated strictly in memory and NEVER stored or logged.
function coarseNigeriaStateFallback(lat: number, lng: number): { state: string; city: string } {
  if (lat >= 6.35 && lat <= 6.72 && lng >= 2.9 && lng <= 4.35) {
    return { state: 'Lagos State', city: lng >= 3.45 ? 'Lekki' : 'Ikeja' };
  }
  if (lat >= 8.7 && lat <= 9.35 && lng >= 6.95 && lng <= 7.7) {
    return { state: 'Abuja (FCT)', city: 'Wuse / Garki' };
  }
  if (lat >= 4.65 && lat <= 5.05 && lng >= 6.8 && lng <= 7.25) {
    return { state: 'Rivers State', city: 'Port Harcourt' };
  }
  if (lat >= 7.2 && lat <= 7.6 && lng >= 3.7 && lng <= 4.1) {
    return { state: 'Oyo State', city: 'Ibadan' };
  }
  if (lat >= 6.68 && lat <= 7.25 && lng >= 3.1 && lng <= 3.75) {
    return { state: 'Ogun State', city: 'Abeokuta / Mowe' };
  }
  if (lat >= 11.8 && lat <= 12.2 && lng >= 8.3 && lng <= 8.75) {
    return { state: 'Kano State', city: 'Kano' };
  }
  if (lat >= 6.25 && lat <= 6.65 && lng >= 7.3 && lng <= 7.7) {
    return { state: 'Enugu State', city: 'Enugu' };
  }
  if (lat >= 5.35 && lat <= 6.4 && lng >= 5.4 && lng <= 6.8) {
    return { state: 'Delta State', city: 'Asaba / Warri' };
  }
  return { state: 'Lagos State', city: '' };
}

// 1. Customer Delivery Preferences (GET / PUT) — stores state & optional city/LGA only, NEVER GPS
vendorOperationsRouter.get('/customer/delivery-preferences', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const [row] = await db
      .select({
        preferredDeliveryState: users.preferredDeliveryState,
        preferredDeliveryCity: users.preferredDeliveryCity,
        locationSuggestionsEnabled: users.locationSuggestionsEnabled,
        preferredLocationConfirmedAt: users.preferredLocationConfirmedAt,
        state: users.state,
      })
      .from(users)
      .where(eq(users.uid, req.auth!.user.uid))
      .limit(1);

    res.json({
      preferredDeliveryState: row?.preferredDeliveryState || row?.state || null,
      preferredDeliveryCity: row?.preferredDeliveryCity || '',
      locationSuggestionsEnabled: row?.locationSuggestionsEnabled ?? true,
      preferredLocationConfirmedAt: row?.preferredLocationConfirmedAt
        ? row.preferredLocationConfirmedAt.toISOString()
        : null,
    });
  } catch (err) {
    console.error('Get delivery preferences error:', err);
    res.status(500).json({ error: 'Unable to load delivery preferences.' });
  }
});

vendorOperationsRouter.put('/customer/delivery-preferences', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      preferredDeliveryState: z.string().min(2).max(80).nullable().optional(),
      preferredDeliveryCity: z.string().max(100).nullable().optional(),
      locationSuggestionsEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid delivery preference input.' });
      return;
    }

    let canonicalState: string | null | undefined = undefined;
    if (parsed.data.preferredDeliveryState !== undefined) {
      if (parsed.data.preferredDeliveryState === null || !parsed.data.preferredDeliveryState.trim()) {
        canonicalState = null;
      } else {
        const matched = matchCanonicalNigerianState(parsed.data.preferredDeliveryState);
        if (!matched) {
          res.status(400).json({ error: 'Please select a valid Nigerian state or Abuja (FCT).' });
          return;
        }
        canonicalState = matched;
      }
    }

    const patch: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (canonicalState !== undefined) {
      patch.preferredDeliveryState = canonicalState;
      if (canonicalState) {
        patch.state = canonicalState;
        patch.preferredLocationConfirmedAt = new Date();
      }
    }
    if (parsed.data.preferredDeliveryCity !== undefined) {
      patch.preferredDeliveryCity = parsed.data.preferredDeliveryCity?.trim() || null;
    }
    if (parsed.data.locationSuggestionsEnabled !== undefined) {
      patch.locationSuggestionsEnabled = parsed.data.locationSuggestionsEnabled;
    }

    await db.update(users).set(patch).where(eq(users.uid, req.auth!.user.uid));

    const [updated] = await db
      .select({
        preferredDeliveryState: users.preferredDeliveryState,
        preferredDeliveryCity: users.preferredDeliveryCity,
        locationSuggestionsEnabled: users.locationSuggestionsEnabled,
        preferredLocationConfirmedAt: users.preferredLocationConfirmedAt,
      })
      .from(users)
      .where(eq(users.uid, req.auth!.user.uid))
      .limit(1);

    emitRealtimeEvent({
      eventType: 'customer_location.updated',
      recipientUids: [req.auth!.user.uid],
      payload: {
        preferredDeliveryState: updated?.preferredDeliveryState || null,
        preferredDeliveryCity: updated?.preferredDeliveryCity || '',
      },
    });

    res.json({
      ok: true,
      preferredDeliveryState: updated?.preferredDeliveryState || null,
      preferredDeliveryCity: updated?.preferredDeliveryCity || '',
      locationSuggestionsEnabled: updated?.locationSuggestionsEnabled ?? true,
      preferredLocationConfirmedAt: updated?.preferredLocationConfirmedAt
        ? updated.preferredLocationConfirmedAt.toISOString()
        : null,
    });
  } catch (err) {
    console.error('Update delivery preferences error:', err);
    res.status(500).json({ error: 'Unable to save delivery preferences.' });
  }
});

// 2. Ephemeral reverse-geocode helper (zero persistence of raw GPS coordinates!)
vendorOperationsRouter.post('/location/reverse-geocode', async (req, res) => {
  try {
    const schema = z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid latitude or longitude.' });
      return;
    }
    const { lat, lng } = parsed.data;
    // Check approximate Nigeria bounds (4°N..14°N, 2.5°E..15°E)
    if (lat < 3.5 || lat > 14.5 || lng < 2.2 || lng > 15.2) {
      res.json({
        inNigeria: false,
        state: null,
        city: '',
        approximateLabel: 'Outside Nigeria',
        requiresConfirmation: true,
        source: 'bounds_check',
      });
      return;
    }

    let resolvedState: string | null = null;
    let resolvedCity = '';
    let source = 'approx_region_lookup';

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat.toFixed(3)
      )}&lon=${encodeURIComponent(lng.toFixed(3))}&zoom=10&addressdetails=1`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'UrPlugMarketplace/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const data = (await resp.json()) as any;
        const rawState = String(data?.address?.state || data?.address?.region || '').trim();
        const rawCity = String(
          data?.address?.city ||
            data?.address?.town ||
            data?.address?.county ||
            data?.address?.suburb ||
            ''
        ).trim();
        const matched = matchCanonicalNigerianState(rawState);
        if (matched) {
          resolvedState = matched;
          resolvedCity = rawCity;
          source = 'nominatim_approximate';
        }
      }
    } catch {
      // Fall through to safe local Nigeria bounding box fallback
    }

    if (!resolvedState) {
      const fb = coarseNigeriaStateFallback(lat, lng);
      resolvedState = fb.state;
      resolvedCity = fb.city;
    }

    res.json({
      inNigeria: true,
      state: resolvedState,
      city: resolvedCity,
      approximateLabel: resolvedCity ? `${resolvedCity}, ${resolvedState}` : resolvedState,
      requiresConfirmation: true,
      source,
      privacyNotice: 'Your exact GPS coordinates were not saved.',
    });
  } catch {
    res.status(500).json({ error: 'Unable to determine approximate location right now.' });
  }
});

// 3. Vendor live presence heartbeat (authenticated owner)
vendorOperationsRouter.post('/vendor/presence/heartbeat', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const state = await loadFullMarketplaceState();
    const ownedVendorId = resolveRealOwnedVendorId(req, state.vendors);
    if (!ownedVendorId) {
      res.status(403).json({ error: 'Vendor account required for presence heartbeat.' });
      return;
    }
    const hb = await recordVendorHeartbeat(ownedVendorId);
    res.json({ ok: true, vendorId: ownedVendorId, lastHeartbeatAt: hb.lastHeartbeatAt });
  } catch (err) {
    console.error('Heartbeat error:', err);
    res.status(500).json({ error: 'Unable to record presence heartbeat.' });
  }
});

// 4. Public single vendor availability & same-day info
vendorOperationsRouter.get('/vendors/:id/availability', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const vendorId = String(req.params.id || '').trim();
    const destState = typeof req.query.destinationState === 'string' ? req.query.destinationState : null;
    const destCity = typeof req.query.destinationCity === 'string' ? req.query.destinationCity : null;
    const state = await loadFullMarketplaceState();
    const vendor = state.vendors.find((v) => v.id === vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }
    const metaMap = new Map([[vendor.id, { operatingModel: vendor.operatingModel, suspended: vendor.isSuspended }]]);
    const batch = await loadVendorOperationsBatch({ vendorIds: [vendor.id], vendorsMeta: metaMap });
    const availability = batch.availabilityByVendor[vendor.id];
    const rules = batch.sameDayRulesByVendor[vendor.id] || [];
    const sameDayEstimate = destState
      ? evaluateSameDayEligibility({
          rules,
          usageByRuleId: batch.usageByRuleId,
          destinationState: destState,
          destinationCity: destCity,
          fulfillmentType: 'ready_stock',
          availability,
        })
      : null;

    res.json({
      vendorId: vendor.id,
      availability,
      sameDayRules: rules.filter((r) => r.enabled),
      sameDayEstimate,
    });
  } catch (err) {
    console.error('Public vendor availability error:', err);
    res.status(500).json({ error: 'Unable to load vendor availability.' });
  }
});

// 5. Public batch vendor availability (for Explore / Product Cards)
vendorOperationsRouter.post('/vendors/availability/batch', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      vendorIds: z.array(z.string().min(1).max(120)).min(1).max(60),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide 1 to 60 vendorIds.' });
      return;
    }
    const state = await loadFullMarketplaceState();
    const metaMap = new Map(
      state.vendors.map((v) => [v.id, { operatingModel: v.operatingModel, suspended: v.isSuspended }])
    );
    const batch = await loadVendorOperationsBatch({
      vendorIds: parsed.data.vendorIds,
      vendorsMeta: metaMap,
    });
    res.json({
      availabilityByVendor: batch.availabilityByVendor,
    });
  } catch (err) {
    console.error('Batch vendor availability error:', err);
    res.status(500).json({ error: 'Unable to load batch vendor availability.' });
  }
});

// 6. Vendor: Get/Update Availability Settings (RBAC owner-checked)
vendorOperationsRouter.get('/vendor/availability-settings', requireAuth(), async (req, res) => {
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
      if (requestedVendorId !== ownedVendorId && !isAdminViewer(req)) {
        res.status(403).json({ error: 'Forbidden: Cannot view another vendor’s availability settings.' });
        return;
      }
      targetVendorId = requestedVendorId;
    }
    if (!targetVendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }
    const vendor = state.vendors.find((v) => v.id === targetVendorId);
    const settings = await loadVendorAvailabilitySettings(targetVendorId);
    const batch = await loadVendorOperationsBatch({
      vendorIds: [targetVendorId],
      vendorsMeta: new Map([[targetVendorId, { operatingModel: vendor?.operatingModel, suspended: vendor?.isSuspended }]]),
    });
    res.json({
      vendorId: targetVendorId,
      settings,
      evaluated: batch.availabilityByVendor[targetVendorId],
    });
  } catch (err) {
    console.error('Get availability settings error:', err);
    res.status(500).json({ error: 'Unable to load availability settings.' });
  }
});

const OperatingHourSchema = z.object({
  open: z.boolean(),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
});

const UpdateAvailabilitySchema = z.object({
  vendorId: z.string().min(1).max(120).optional(),
  manualOverride: z.enum(['auto', 'open', 'closed', 'paused']).optional(),
  pauseReason: z.string().max(240).nullable().optional(),
  reopensAt: z.string().max(80).nullable().optional(),
  operatingHours: z.record(z.string(), OperatingHourSchema).optional(),
  holidayClosures: z
    .array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), label: z.string().min(1).max(80) }))
    .max(30)
    .optional(),
  acceptReadyOrdersWhenClosed: z.boolean().optional(),
  acceptPreordersWhenClosed: z.boolean().optional(),
  expectedResponseLabel: z.string().max(80).optional(),
  acknowledgementWindowMinutes: z.number().int().min(15).max(1440).optional(),
  pickupEnabled: z.boolean().optional(),
  pickupInstructions: z.string().max(300).nullable().optional(),
});

vendorOperationsRouter.put('/vendor/availability-settings', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = UpdateAvailabilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid availability settings.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }
    const state = await loadFullMarketplaceState();
    const ownedVendorId = resolveRealOwnedVendorId(req, state.vendors);
    let targetVendorId = ownedVendorId;
    if (parsed.data.vendorId) {
      if (parsed.data.vendorId !== ownedVendorId && !canAdminManageVendors(req)) {
        res.status(403).json({ error: 'Forbidden: Cannot edit another vendor’s availability settings.' });
        return;
      }
      targetVendorId = parsed.data.vendorId;
    }
    if (!targetVendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }

    const existing = await loadVendorAvailabilitySettings(targetVendorId);
    const nextHours = parsed.data.operatingHours || existing.operatingHours || DEFAULT_WEEKLY_OPERATING_HOURS;

    await db
      .insert(vendorAvailabilitySettings)
      .values({
        id: `vas-${targetVendorId}`,
        vendorId: targetVendorId,
        timezone: 'Africa/Lagos',
        manualOverride: parsed.data.manualOverride ?? existing.manualOverride,
        pauseReason:
          parsed.data.pauseReason !== undefined ? parsed.data.pauseReason : existing.pauseReason,
        reopensAt: parsed.data.reopensAt !== undefined ? parsed.data.reopensAt : existing.reopensAt,
        operatingHoursJson: nextHours,
        holidayClosuresJson: parsed.data.holidayClosures ?? existing.holidayClosures,
        acceptReadyOrdersWhenClosed:
          parsed.data.acceptReadyOrdersWhenClosed ?? existing.acceptReadyOrdersWhenClosed,
        acceptPreordersWhenClosed:
          parsed.data.acceptPreordersWhenClosed ?? existing.acceptPreordersWhenClosed,
        expectedResponseLabel:
          parsed.data.expectedResponseLabel ?? existing.expectedResponseLabel,
        acknowledgementWindowMinutes:
          parsed.data.acknowledgementWindowMinutes ?? existing.acknowledgementWindowMinutes,
        updatedByUid: req.auth!.user.uid,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: vendorAvailabilitySettings.vendorId,
        set: {
          manualOverride: parsed.data.manualOverride ?? existing.manualOverride,
          pauseReason:
            parsed.data.pauseReason !== undefined ? parsed.data.pauseReason : existing.pauseReason,
          reopensAt: parsed.data.reopensAt !== undefined ? parsed.data.reopensAt : existing.reopensAt,
          operatingHoursJson: nextHours,
          holidayClosuresJson: parsed.data.holidayClosures ?? existing.holidayClosures,
          acceptReadyOrdersWhenClosed:
            parsed.data.acceptReadyOrdersWhenClosed ?? existing.acceptReadyOrdersWhenClosed,
          acceptPreordersWhenClosed:
            parsed.data.acceptPreordersWhenClosed ?? existing.acceptPreordersWhenClosed,
          expectedResponseLabel:
            parsed.data.expectedResponseLabel ?? existing.expectedResponseLabel,
          acknowledgementWindowMinutes:
            parsed.data.acknowledgementWindowMinutes ?? existing.acknowledgementWindowMinutes,
          updatedByUid: req.auth!.user.uid,
          updatedAt: new Date(),
        },
      });

    if (parsed.data.pickupEnabled !== undefined || parsed.data.pickupInstructions !== undefined) {
      const updatePickup: Partial<typeof vendorDeliveryProfiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (parsed.data.pickupEnabled !== undefined) updatePickup.pickupEnabled = parsed.data.pickupEnabled;
      if (parsed.data.pickupInstructions !== undefined) {
        updatePickup.pickupInstructions = parsed.data.pickupInstructions?.trim() || null;
      }
      await db
        .update(vendorDeliveryProfiles)
        .set(updatePickup)
        .where(eq(vendorDeliveryProfiles.vendorId, targetVendorId));
    }

    const updated = await loadVendorAvailabilitySettings(targetVendorId);
    const vendor = state.vendors.find((v) => v.id === targetVendorId);
    const evaluated = evaluateVendorAvailability({
      vendorId: targetVendorId,
      vendorSuspended: Boolean(vendor?.isSuspended),
      operatingModel: vendor?.operatingModel || null,
      settings: updated,
      pickupEnabled: parsed.data.pickupEnabled,
      pickupInstructions: parsed.data.pickupInstructions,
    });

    emitRealtimeEvent({
      eventType: 'vendor_availability.updated',
      broadcastAll: true,
      payload: {
        vendorId: targetVendorId,
        storeStatus: evaluated.storeStatus,
        storeStatusLabel: evaluated.storeStatusLabel,
        updatedAt: evaluated.evaluatedAt,
      },
    });

    res.json({ ok: true, vendorId: targetVendorId, settings: updated, evaluated });
  } catch (err) {
    console.error('Update availability settings error:', err);
    res.status(500).json({ error: 'Unable to save availability settings.' });
  }
});

// 7. Vendor: Get/Replace Same-Day Delivery Rules (RBAC owner-checked)
vendorOperationsRouter.get('/vendor/same-day-rules', requireAuth(), async (req, res) => {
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
      if (requestedVendorId !== ownedVendorId && !isAdminViewer(req)) {
        res.status(403).json({ error: 'Forbidden: Cannot view another vendor’s same-day rules.' });
        return;
      }
      targetVendorId = requestedVendorId;
    }
    if (!targetVendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }
    const rules = await loadVendorSameDayRules(targetVendorId);
    res.json({ vendorId: targetVendorId, rules });
  } catch (err) {
    console.error('Get same-day rules error:', err);
    res.status(500).json({ error: 'Unable to load same-day rules.' });
  }
});

const SameDayRuleItemSchema = z.object({
  id: z.string().max(120).optional(),
  stateName: z.string().min(2).max(80),
  cityOrLgaPattern: z.string().max(240).nullable().optional(),
  enabled: z.boolean().default(true),
  feeNaira: z.number().int().min(0).max(500_000),
  cutoffHour: z.number().int().min(0).max(23),
  cutoffMinute: z.number().int().min(0).max(59).default(0),
  dispatchStartHour: z.number().int().min(0).max(23).default(9),
  arrivalWindowLabel: z.string().min(3).max(120),
  operatingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  dailyCapacity: z.number().int().min(1).max(500),
  restrictions: z.string().max(240).nullable().optional(),
});

vendorOperationsRouter.put('/vendor/same-day-rules', requireAuth(), async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      vendorId: z.string().min(1).max(120).optional(),
      rules: z.array(SameDayRuleItemSchema).max(37),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid same-day delivery rule configuration.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }

    const state = await loadFullMarketplaceState();
    const ownedVendorId = resolveRealOwnedVendorId(req, state.vendors);
    let targetVendorId = ownedVendorId;
    if (parsed.data.vendorId) {
      if (parsed.data.vendorId !== ownedVendorId && !canAdminManageVendors(req)) {
        res.status(403).json({ error: 'Forbidden: Cannot edit another vendor’s same-day rules.' });
        return;
      }
      targetVendorId = parsed.data.vendorId;
    }
    if (!targetVendorId) {
      res.status(403).json({ error: 'Vendor account required.' });
      return;
    }

    // Validate canonical states first
    const normalized: Array<z.infer<typeof SameDayRuleItemSchema>> = [];
    for (const r of parsed.data.rules) {
      const canonicalState = matchCanonicalNigerianState(r.stateName);
      if (!canonicalState) {
        res.status(400).json({ error: `Unrecognized Nigerian state: "${r.stateName}".` });
        return;
      }
      normalized.push({ ...r, stateName: canonicalState });
    }

    const confirmedVendorId = targetVendorId;
    await db.transaction(async (tx) => {
      await tx.delete(vendorSameDayRules).where(eq(vendorSameDayRules.vendorId, confirmedVendorId));
      for (const r of normalized) {
        await tx.insert(vendorSameDayRules).values({
          id: r.id?.startsWith('sdr-') ? r.id : `sdr-${crypto.randomUUID()}`,
          vendorId: confirmedVendorId,
          stateName: r.stateName,
          cityOrLgaPattern: r.cityOrLgaPattern?.trim() || null,
          enabled: r.enabled,
          feeNaira: r.feeNaira,
          cutoffHour: r.cutoffHour,
          cutoffMinute: r.cutoffMinute,
          dispatchStartHour: r.dispatchStartHour,
          arrivalWindowLabel: r.arrivalWindowLabel.trim(),
          operatingDaysJson: Array.from(new Set(r.operatingDays)).sort(),
          dailyCapacity: r.dailyCapacity,
          restrictions: r.restrictions?.trim() || null,
          updatedAt: new Date(),
        });
      }
    });

    const saved = await loadVendorSameDayRules(confirmedVendorId);
    emitRealtimeEvent({
      eventType: 'vendor_availability.updated',
      broadcastAll: true,
      payload: {
        vendorId: targetVendorId,
        sameDayRuleCount: saved.filter((r) => r.enabled).length,
      },
    });
    res.json({ ok: true, vendorId: targetVendorId, rules: saved });
  } catch (err) {
    console.error('Save same-day rules error:', err);
    res.status(500).json({ error: 'Unable to save same-day rules.' });
  }
});

// 8. Admin: Pause / Resume Vendor Ordering with audit trail
vendorOperationsRouter.post('/admin/vendors/:id/pause-ordering', requireAuth(), async (req, res) => {
  try {
    if (!canAdminManageVendors(req)) {
      res.status(403).json({ error: 'Forbidden: Admin vendor management permission required.' });
      return;
    }
    await ensureDatabaseSeeded();
    const vendorId = String(req.params.id || '').trim();
    const schema = z.object({
      paused: z.boolean(),
      reason: z.string().min(3).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide paused boolean and a reason (3–300 chars).' });
      return;
    }

    const existing = await loadVendorAvailabilitySettings(vendorId);
    await db
      .insert(vendorAvailabilitySettings)
      .values({
        id: `vas-${vendorId}`,
        vendorId,
        timezone: 'Africa/Lagos',
        manualOverride: existing.manualOverride,
        operatingHoursJson: existing.operatingHours,
        holidayClosuresJson: existing.holidayClosures,
        adminPaused: parsed.data.paused,
        adminPauseReason: parsed.data.paused ? parsed.data.reason : null,
        adminPausedByUid: parsed.data.paused ? req.auth!.user.uid : null,
        adminPausedAt: parsed.data.paused ? new Date() : null,
        updatedByUid: req.auth!.user.uid,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: vendorAvailabilitySettings.vendorId,
        set: {
          adminPaused: parsed.data.paused,
          adminPauseReason: parsed.data.paused ? parsed.data.reason : null,
          adminPausedByUid: parsed.data.paused ? req.auth!.user.uid : null,
          adminPausedAt: parsed.data.paused ? new Date() : null,
          updatedByUid: req.auth!.user.uid,
          updatedAt: new Date(),
        },
      });

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || 'admin',
      department: 'orders_operations',
      action: parsed.data.paused ? 'vendor_ordering_paused' : 'vendor_ordering_resumed',
      targetType: 'vendor',
      targetId: vendorId,
      beforeState: { adminPaused: existing.adminPaused },
      afterState: { adminPaused: parsed.data.paused },
      reason: parsed.data.reason,
    });

    emitRealtimeEvent({
      eventType: 'vendor_availability.updated',
      broadcastAll: true,
      payload: {
        vendorId,
        adminPaused: parsed.data.paused,
        storeStatus: parsed.data.paused ? 'paused_by_admin' : 'open',
      },
    });

    res.json({ ok: true, vendorId, adminPaused: parsed.data.paused, reason: parsed.data.reason });
  } catch (err) {
    console.error('Admin pause ordering error:', err);
    res.status(500).json({ error: 'Unable to update vendor pause state.' });
  }
});
