import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  vendorAvailabilitySettings,
  vendorDeliveryProfiles,
  vendorPresence,
  vendorSameDayCapacityUsage,
  vendorSameDayRules,
} from '../db/schema.ts';
import {
  createDefaultAvailabilitySettings,
  DEFAULT_WEEKLY_OPERATING_HOURS,
  evaluateSameDayEligibility,
  evaluateVendorAvailability,
  getLagosTimeParts,
  type EvaluatedVendorAvailability,
  type HolidayClosureEntry,
  type SameDayEstimateResult,
  type VendorAvailabilitySettingsDto,
  type VendorManualOverride,
  type VendorSameDayRuleDto,
  type WeeklyOperatingHours,
} from '../utils/vendorAvailabilityEngine.ts';

function mapSettingsRowToDto(
  row: typeof vendorAvailabilitySettings.$inferSelect
): VendorAvailabilitySettingsDto {
  return {
    vendorId: row.vendorId,
    timezone: row.timezone || 'Africa/Lagos',
    manualOverride: (row.manualOverride as VendorManualOverride) || 'auto',
    pauseReason: row.pauseReason || null,
    reopensAt: row.reopensAt || null,
    operatingHours:
      row.operatingHoursJson && Object.keys(row.operatingHoursJson).length > 0
        ? (row.operatingHoursJson as WeeklyOperatingHours)
        : { ...DEFAULT_WEEKLY_OPERATING_HOURS },
    holidayClosures: Array.isArray(row.holidayClosuresJson)
      ? (row.holidayClosuresJson as HolidayClosureEntry[])
      : [],
    acceptReadyOrdersWhenClosed: Boolean(row.acceptReadyOrdersWhenClosed),
    acceptPreordersWhenClosed: Boolean(row.acceptPreordersWhenClosed),
    expectedResponseLabel: row.expectedResponseLabel || 'Usually responds within 2 hours',
    acknowledgementWindowMinutes: Number(row.acknowledgementWindowMinutes || 120),
    adminPaused: Boolean(row.adminPaused),
    adminPauseReason: row.adminPauseReason || null,
    updatedAt: row.updatedAt?.toISOString(),
  };
}

function mapSameDayRuleRowToDto(
  row: typeof vendorSameDayRules.$inferSelect
): VendorSameDayRuleDto {
  return {
    id: row.id,
    vendorId: row.vendorId,
    stateName: row.stateName,
    cityOrLgaPattern: row.cityOrLgaPattern || null,
    enabled: Boolean(row.enabled),
    feeNaira: Number(row.feeNaira || 0),
    cutoffHour: Number(row.cutoffHour ?? 11),
    cutoffMinute: Number(row.cutoffMinute ?? 0),
    dispatchStartHour: Number(row.dispatchStartHour ?? 9),
    arrivalWindowLabel: row.arrivalWindowLabel || 'Same day between 2:00 PM – 7:00 PM',
    operatingDays: Array.isArray(row.operatingDaysJson) ? row.operatingDaysJson : [1, 2, 3, 4, 5, 6],
    dailyCapacity: Number(row.dailyCapacity ?? 10),
    restrictions: row.restrictions || null,
    updatedAt: row.updatedAt?.toISOString(),
  };
}

export async function loadVendorAvailabilitySettings(
  vendorId: string
): Promise<VendorAvailabilitySettingsDto> {
  const [row] = await db
    .select()
    .from(vendorAvailabilitySettings)
    .where(eq(vendorAvailabilitySettings.vendorId, vendorId))
    .limit(1);
  if (!row) return createDefaultAvailabilitySettings(vendorId);
  return mapSettingsRowToDto(row);
}

export async function loadVendorSameDayRules(
  vendorId: string
): Promise<VendorSameDayRuleDto[]> {
  const rows = await db
    .select()
    .from(vendorSameDayRules)
    .where(eq(vendorSameDayRules.vendorId, vendorId));
  return rows.map(mapSameDayRuleRowToDto);
}

export async function loadTodaySameDayUsageMap(
  vendorIds: string[],
  serviceDate?: string
): Promise<Record<string, number>> {
  if (vendorIds.length === 0) return {};
  const todayStr = serviceDate || getLagosTimeParts().dateStr;
  const rows = await db
    .select()
    .from(vendorSameDayCapacityUsage)
    .where(
      and(
        inArray(vendorSameDayCapacityUsage.vendorId, vendorIds),
        eq(vendorSameDayCapacityUsage.serviceDate, todayStr)
      )
    );
  const out: Record<string, number> = {};
  for (const r of rows) {
    out[r.ruleId] = r.reservedCount;
  }
  return out;
}

export async function loadVendorOperationsBatch(params: {
  vendorIds: string[];
  vendorsMeta?: Map<string, { operatingModel?: string | null; suspended?: boolean }>;
  now?: Date;
}): Promise<{
  availabilityByVendor: Record<string, EvaluatedVendorAvailability>;
  settingsByVendor: Record<string, VendorAvailabilitySettingsDto>;
  sameDayRulesByVendor: Record<string, VendorSameDayRuleDto[]>;
  usageByRuleId: Record<string, number>;
}> {
  const uniqueIds = Array.from(new Set(params.vendorIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return {
      availabilityByVendor: {},
      settingsByVendor: {},
      sameDayRulesByVendor: {},
      usageByRuleId: {},
    };
  }
  const now = params.now || new Date();
  const todayStr = getLagosTimeParts(now).dateStr;

  const [settingRows, presenceRows, sameDayRows, usageRows, profileRows] = await Promise.all([
    db
      .select()
      .from(vendorAvailabilitySettings)
      .where(inArray(vendorAvailabilitySettings.vendorId, uniqueIds)),
    db.select().from(vendorPresence).where(inArray(vendorPresence.vendorId, uniqueIds)),
    db.select().from(vendorSameDayRules).where(inArray(vendorSameDayRules.vendorId, uniqueIds)),
    db
      .select()
      .from(vendorSameDayCapacityUsage)
      .where(
        and(
          inArray(vendorSameDayCapacityUsage.vendorId, uniqueIds),
          eq(vendorSameDayCapacityUsage.serviceDate, todayStr)
        )
      ),
    db
      .select({
        vendorId: vendorDeliveryProfiles.vendorId,
        pickupEnabled: vendorDeliveryProfiles.pickupEnabled,
        pickupInstructions: vendorDeliveryProfiles.pickupInstructions,
      })
      .from(vendorDeliveryProfiles)
      .where(inArray(vendorDeliveryProfiles.vendorId, uniqueIds)),
  ]);

  const settingsByVendor: Record<string, VendorAvailabilitySettingsDto> = {};
  for (const r of settingRows) {
    settingsByVendor[r.vendorId] = mapSettingsRowToDto(r);
  }

  const presenceByVendor = new Map<string, Date>();
  for (const p of presenceRows) {
    if (p.lastHeartbeatAt) presenceByVendor.set(p.vendorId, p.lastHeartbeatAt);
  }

  const pickupByVendor = new Map<string, { pickupEnabled: boolean; pickupInstructions: string | null }>();
  for (const pr of profileRows) {
    pickupByVendor.set(pr.vendorId, {
      pickupEnabled: Boolean(pr.pickupEnabled),
      pickupInstructions: pr.pickupInstructions || null,
    });
  }

  const sameDayRulesByVendor: Record<string, VendorSameDayRuleDto[]> = {};
  for (const r of sameDayRows) {
    const arr = sameDayRulesByVendor[r.vendorId] || [];
    arr.push(mapSameDayRuleRowToDto(r));
    sameDayRulesByVendor[r.vendorId] = arr;
  }

  const usageByRuleId: Record<string, number> = {};
  for (const u of usageRows) {
    usageByRuleId[u.ruleId] = u.reservedCount;
  }

  const availabilityByVendor: Record<string, EvaluatedVendorAvailability> = {};
  for (const vendorId of uniqueIds) {
    const meta = params.vendorsMeta?.get(vendorId);
    const pickup = pickupByVendor.get(vendorId);
    availabilityByVendor[vendorId] = evaluateVendorAvailability({
      vendorId,
      vendorSuspended: Boolean(meta?.suspended),
      operatingModel: meta?.operatingModel || null,
      settings: settingsByVendor[vendorId] || createDefaultAvailabilitySettings(vendorId),
      lastHeartbeatAt: presenceByVendor.get(vendorId) || null,
      pickupEnabled: pickup ? pickup.pickupEnabled : true,
      pickupInstructions: pickup ? pickup.pickupInstructions : null,
      now,
    });
  }

  return {
    availabilityByVendor,
    settingsByVendor,
    sameDayRulesByVendor,
    usageByRuleId,
  };
}

export async function recordVendorHeartbeat(vendorId: string): Promise<{ lastHeartbeatAt: string }> {
  const now = new Date();
  await db
    .insert(vendorPresence)
    .values({
      id: `vpr-${vendorId}`,
      vendorId,
      lastHeartbeatAt: now,
      activeSessionCount: 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: vendorPresence.vendorId,
      set: {
        lastHeartbeatAt: now,
        activeSessionCount: sql`GREATEST(1, ${vendorPresence.activeSessionCount})`,
        updatedAt: now,
      },
    });
  return { lastHeartbeatAt: now.toISOString() };
}

/**
 * Atomically checks and reserves 1 same-day delivery slot in Africa/Lagos service date.
 * Uses conditional SQL increment so concurrent checkouts cannot oversell daily capacity.
 */
export async function reserveSameDaySlotAtomic(params: {
  vendorId: string;
  ruleId: string;
  dailyCapacity: number;
  serviceDate?: string;
}): Promise<{ reserved: boolean; reservedCount: number; remaining: number }> {
  const serviceDate = params.serviceDate || getLagosTimeParts().dateStr;
  const maxCap = Math.max(0, Math.round(params.dailyCapacity));
  if (maxCap === 0) return { reserved: false, reservedCount: 0, remaining: 0 };

  // Ensure row exists
  await db
    .insert(vendorSameDayCapacityUsage)
    .values({
      id: `sdc-${crypto.randomUUID()}`,
      vendorId: params.vendorId,
      ruleId: params.ruleId,
      serviceDate,
      reservedCount: 0,
      updatedAt: new Date(),
    })
    .onConflictDoNothing({
      target: [vendorSameDayCapacityUsage.ruleId, vendorSameDayCapacityUsage.serviceDate],
    });

  const updated = await db
    .update(vendorSameDayCapacityUsage)
    .set({
      reservedCount: sql`${vendorSameDayCapacityUsage.reservedCount} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(vendorSameDayCapacityUsage.ruleId, params.ruleId),
        eq(vendorSameDayCapacityUsage.serviceDate, serviceDate),
        sql`${vendorSameDayCapacityUsage.reservedCount} < ${maxCap}`
      )
    )
    .returning();

  if (updated.length === 0) {
    return { reserved: false, reservedCount: maxCap, remaining: 0 };
  }
  const newCount = updated[0].reservedCount;
  return { reserved: true, reservedCount: newCount, remaining: Math.max(0, maxCap - newCount) };
}

export function buildVendorSameDaySummaryForDestination(params: {
  rules: VendorSameDayRuleDto[];
  usageByRuleId: Record<string, number>;
  destinationState?: string | null;
  destinationCity?: string | null;
  fulfillmentType: 'ready_stock' | 'preorder';
  availability?: EvaluatedVendorAvailability | null;
  now?: Date;
}): SameDayEstimateResult {
  return evaluateSameDayEligibility(params);
}
