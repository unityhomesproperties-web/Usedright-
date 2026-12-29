import { matchCanonicalNigerianState } from './nigerianStates.ts';

export type VendorOnlinePresence = 'online_now' | 'recently_active' | 'offline';
export type VendorStoreStatus =
  | 'open'
  | 'closed'
  | 'temporarily_unavailable'
  | 'paused_by_vendor'
  | 'paused_by_admin';
export type VendorManualOverride = 'auto' | 'open' | 'closed' | 'paused';

export interface DailyOperatingWindow {
  open: boolean;
  start: string; // HH:MM (24h, Africa/Lagos)
  end: string;   // HH:MM (24h, Africa/Lagos)
}

export interface HolidayClosureEntry {
  date: string;  // YYYY-MM-DD
  label: string;
}

export type WeeklyOperatingHours = Record<string, DailyOperatingWindow>; // keys: '0'..'6' (Sun..Sat)

export interface VendorAvailabilitySettingsDto {
  vendorId: string;
  timezone: string;
  manualOverride: VendorManualOverride;
  pauseReason: string | null;
  reopensAt: string | null;
  operatingHours: WeeklyOperatingHours;
  holidayClosures: HolidayClosureEntry[];
  acceptReadyOrdersWhenClosed: boolean;
  acceptPreordersWhenClosed: boolean;
  expectedResponseLabel: string;
  acknowledgementWindowMinutes: number;
  adminPaused: boolean;
  adminPauseReason: string | null;
  updatedAt?: string;
}

export interface VendorSameDayRuleDto {
  id: string;
  vendorId: string;
  stateName: string;
  cityOrLgaPattern: string | null;
  enabled: boolean;
  feeNaira: number;
  cutoffHour: number;
  cutoffMinute: number;
  dispatchStartHour: number;
  arrivalWindowLabel: string;
  operatingDays: number[]; // 0=Sun..6=Sat
  dailyCapacity: number;
  restrictions: string | null;
  updatedAt?: string;
}

export interface EvaluatedVendorAvailability {
  vendorId: string;
  timezone: string;
  onlinePresence: VendorOnlinePresence;
  onlinePresenceLabel: string;
  storeStatus: VendorStoreStatus;
  storeStatusLabel: string;
  shortBadgeLabel: string;
  fulfilmentSummaryLabel: string;
  canAcceptReadyOrder: boolean;
  canAcceptPreorder: boolean;
  acceptsWhileClosed: boolean;
  nextReopenLabel: string | null;
  pauseReason: string | null;
  expectedResponseLabel: string;
  acknowledgementWindowMinutes: number;
  currentLagosDate: string;
  currentLagosTime: string;
  evaluatedAt: string;
  pickupEnabled?: boolean;
  pickupInstructions?: string | null;
}

export interface SameDayEstimateResult {
  eligible: boolean;
  ruleId: string | null;
  stateName: string | null;
  feeNaira: number | null;
  cutoffLabel: string | null;
  arrivalWindowLabel: string | null;
  remainingCapacity: number | null;
  dailyCapacity: number | null;
  restrictions: string | null;
  reasonCode:
    | 'eligible'
    | 'preorder_not_eligible'
    | 'store_paused'
    | 'no_rule_for_destination'
    | 'area_not_covered'
    | 'rule_disabled'
    | 'non_operating_day'
    | 'past_cutoff'
    | 'capacity_full'
    | 'invalid_destination';
  reasonLabel: string;
  nextEligibleLabel: string | null;
}

export const ONLINE_HEARTBEAT_THRESHOLD_MS = 90 * 1000; // 90 seconds
export const RECENTLY_ACTIVE_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DEFAULT_WEEKLY_OPERATING_HOURS: WeeklyOperatingHours = {
  '0': { open: false, start: '10:00', end: '16:00' }, // Sun
  '1': { open: true, start: '09:00', end: '19:00' },  // Mon
  '2': { open: true, start: '09:00', end: '19:00' },  // Tue
  '3': { open: true, start: '09:00', end: '19:00' },  // Wed
  '4': { open: true, start: '09:00', end: '19:00' },  // Thu
  '5': { open: true, start: '09:00', end: '19:00' },  // Fri
  '6': { open: true, start: '10:00', end: '18:00' },  // Sat
};

export function createDefaultAvailabilitySettings(vendorId: string): VendorAvailabilitySettingsDto {
  return {
    vendorId,
    timezone: 'Africa/Lagos',
    manualOverride: 'auto',
    pauseReason: null,
    reopensAt: null,
    operatingHours: { ...DEFAULT_WEEKLY_OPERATING_HOURS },
    holidayClosures: [],
    acceptReadyOrdersWhenClosed: true,
    acceptPreordersWhenClosed: true,
    expectedResponseLabel: 'Usually responds within 2 hours',
    acknowledgementWindowMinutes: 120,
    adminPaused: false,
    adminPauseReason: null,
  };
}

/**
 * Extracts exact local date/time parts in Africa/Lagos (WAT, UTC+1, no DST).
 */
export function getLagosTimeParts(now: Date = new Date()): {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  dayOfWeek: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  totalMinutes: number;
} {
  // Use Intl.DateTimeFormat with Africa/Lagos
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const year = map.year || '2026';
  const month = map.month || '01';
  const day = map.day || '01';
  const rawHour = Number(map.hour || '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute || '0');
  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dayOfWeek = wdMap[map.weekday || 'Mon'] ?? 1;
  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    dayOfWeek,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
  };
}

function parseMinutes(hhmm: string | undefined, fallback: number): number {
  if (!hhmm || typeof hhmm !== 'string') return fallback;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

export function formatHourMinute12h(hour: number, minute: number): string {
  const safeH = ((hour % 24) + 24) % 24;
  const suffix = safeH >= 12 ? 'PM' : 'AM';
  const h12 = safeH % 12 === 0 ? 12 : safeH % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function evaluateOnlinePresence(
  lastHeartbeatAt: Date | string | null | undefined,
  now: Date = new Date()
): { presence: VendorOnlinePresence; label: string } {
  if (!lastHeartbeatAt) {
    return { presence: 'offline', label: 'Offline' };
  }
  const hbMs = new Date(lastHeartbeatAt).getTime();
  if (!Number.isFinite(hbMs)) {
    return { presence: 'offline', label: 'Offline' };
  }
  const ageMs = now.getTime() - hbMs;
  if (ageMs <= ONLINE_HEARTBEAT_THRESHOLD_MS) {
    return { presence: 'online_now', label: 'Online now' };
  }
  if (ageMs <= RECENTLY_ACTIVE_THRESHOLD_MS) {
    return { presence: 'recently_active', label: 'Recently active' };
  }
  return { presence: 'offline', label: 'Offline' };
}

function findNextReopenLabel(
  operatingHours: WeeklyOperatingHours,
  holidayDates: Set<string>,
  now: Date,
  lagos: ReturnType<typeof getLagosTimeParts>
): string | null {
  // Check later today first
  const todayRule = operatingHours[String(lagos.dayOfWeek)];
  if (todayRule?.open && !holidayDates.has(lagos.dateStr)) {
    const startMin = parseMinutes(todayRule.start, 9 * 60);
    if (lagos.totalMinutes < startMin) {
      return `Opens today at ${formatHourMinute12h(Math.floor(startMin / 60), startMin % 60)}`;
    }
  }
  // Check up to 7 days ahead
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
    const cParts = getLagosTimeParts(candidate);
    if (holidayDates.has(cParts.dateStr)) continue;
    const rule = operatingHours[String(cParts.dayOfWeek)];
    if (rule?.open) {
      const startMin = parseMinutes(rule.start, 9 * 60);
      const timeLabel = formatHourMinute12h(Math.floor(startMin / 60), startMin % 60);
      return offset === 1
        ? `Opens tomorrow at ${timeLabel}`
        : `Opens ${SHORT_DAY_NAMES[cParts.dayOfWeek]} at ${timeLabel}`;
    }
  }
  return null;
}

export function evaluateVendorAvailability(params: {
  vendorId: string;
  vendorSuspended?: boolean;
  operatingModel?: string | null;
  settings?: Partial<VendorAvailabilitySettingsDto> | null;
  lastHeartbeatAt?: Date | string | null;
  pickupEnabled?: boolean;
  pickupInstructions?: string | null;
  now?: Date;
}): EvaluatedVendorAvailability {
  const now = params.now || new Date();
  const base = createDefaultAvailabilitySettings(params.vendorId);
  const s: VendorAvailabilitySettingsDto = {
    ...base,
    ...(params.settings || {}),
    operatingHours:
      params.settings?.operatingHours && Object.keys(params.settings.operatingHours).length > 0
        ? params.settings.operatingHours
        : base.operatingHours,
    holidayClosures: Array.isArray(params.settings?.holidayClosures)
      ? params.settings.holidayClosures
      : [],
  };
  const lagos = getLagosTimeParts(now);
  const { presence, label: presenceLabel } = evaluateOnlinePresence(params.lastHeartbeatAt, now);
  const holidayMap = new Map<string, string>();
  for (const h of s.holidayClosures) {
    if (h?.date) holidayMap.set(h.date, h.label || 'Holiday closure');
  }
  const holidayDates = new Set(holidayMap.keys());
  const nextReopen = findNextReopenLabel(s.operatingHours, holidayDates, now, lagos);

  // 1. Admin / suspension override always wins
  if (params.vendorSuspended || s.adminPaused) {
    return {
      vendorId: params.vendorId,
      timezone: 'Africa/Lagos',
      onlinePresence: presence,
      onlinePresenceLabel: presenceLabel,
      storeStatus: 'paused_by_admin',
      storeStatusLabel: 'Ordering Paused by UrPlug',
      shortBadgeLabel: 'Paused',
      fulfilmentSummaryLabel: 'Temporarily paused from accepting new orders.',
      canAcceptReadyOrder: false,
      canAcceptPreorder: false,
      acceptsWhileClosed: false,
      nextReopenLabel: null,
      pauseReason: s.adminPauseReason || 'Store temporarily paused by marketplace operations.',
      expectedResponseLabel: s.expectedResponseLabel,
      acknowledgementWindowMinutes: s.acknowledgementWindowMinutes,
      currentLagosDate: lagos.dateStr,
      currentLagosTime: lagos.timeStr,
      evaluatedAt: now.toISOString(),
      pickupEnabled: params.pickupEnabled,
      pickupInstructions: params.pickupInstructions,
    };
  }

  // 2. Vendor manual pause
  if (s.manualOverride === 'paused') {
    return {
      vendorId: params.vendorId,
      timezone: 'Africa/Lagos',
      onlinePresence: presence,
      onlinePresenceLabel: presenceLabel,
      storeStatus: 'paused_by_vendor',
      storeStatusLabel: 'Temporarily Paused',
      shortBadgeLabel: 'Paused',
      fulfilmentSummaryLabel: 'Vendor has temporarily paused new orders.',
      canAcceptReadyOrder: false,
      canAcceptPreorder: false,
      acceptsWhileClosed: false,
      nextReopenLabel: s.reopensAt ? `Expected back ${s.reopensAt}` : nextReopen,
      pauseReason: s.pauseReason || 'Taking a short operational break.',
      expectedResponseLabel: s.expectedResponseLabel,
      acknowledgementWindowMinutes: s.acknowledgementWindowMinutes,
      currentLagosDate: lagos.dateStr,
      currentLagosTime: lagos.timeStr,
      evaluatedAt: now.toISOString(),
      pickupEnabled: params.pickupEnabled,
      pickupInstructions: params.pickupInstructions,
    };
  }

  // 3. Holiday closure (unless vendor explicitly forced 'open')
  const holidayLabel = holidayMap.get(lagos.dateStr);
  if (holidayLabel && s.manualOverride !== 'open') {
    const canReady = s.acceptReadyOrdersWhenClosed;
    const canPre = s.acceptPreordersWhenClosed;
    return {
      vendorId: params.vendorId,
      timezone: 'Africa/Lagos',
      onlinePresence: presence,
      onlinePresenceLabel: presenceLabel,
      storeStatus: 'closed',
      storeStatusLabel: `Closed (${holidayLabel})`,
      shortBadgeLabel: 'Closed',
      fulfilmentSummaryLabel:
        canReady || canPre
          ? `Closed for ${holidayLabel}. Orders placed now will be queued for confirmation.`
          : `Closed for ${holidayLabel}.`,
      canAcceptReadyOrder: canReady,
      canAcceptPreorder: canPre,
      acceptsWhileClosed: canReady || canPre,
      nextReopenLabel: nextReopen,
      pauseReason: holidayLabel,
      expectedResponseLabel: s.expectedResponseLabel,
      acknowledgementWindowMinutes: s.acknowledgementWindowMinutes,
      currentLagosDate: lagos.dateStr,
      currentLagosTime: lagos.timeStr,
      evaluatedAt: now.toISOString(),
      pickupEnabled: params.pickupEnabled,
      pickupInstructions: params.pickupInstructions,
    };
  }

  // 4. Determine Open vs Closed via manual override or weekly Africa/Lagos schedule
  let isOpen = false;
  if (s.manualOverride === 'open') {
    isOpen = true;
  } else if (s.manualOverride === 'closed') {
    isOpen = false;
  } else {
    const todayRule = s.operatingHours[String(lagos.dayOfWeek)];
    if (todayRule?.open) {
      const startMin = parseMinutes(todayRule.start, 9 * 60);
      const endMin = parseMinutes(todayRule.end, 19 * 60);
      isOpen = lagos.totalMinutes >= startMin && lagos.totalMinutes < endMin;
    }
  }

  if (isOpen) {
    const model = params.operatingModel || 'available_for_delivery';
    const fulfilmentSummaryLabel =
      model === 'preorder_sourcing'
        ? 'Accepting pre-orders'
        : model === 'hybrid'
        ? 'Open for ready stock & pre-orders'
        : 'Open for ready-stock orders';
    return {
      vendorId: params.vendorId,
      timezone: 'Africa/Lagos',
      onlinePresence: presence,
      onlinePresenceLabel: presenceLabel,
      storeStatus: 'open',
      storeStatusLabel: 'Open Now',
      shortBadgeLabel: 'Open',
      fulfilmentSummaryLabel,
      canAcceptReadyOrder: true,
      canAcceptPreorder: true,
      acceptsWhileClosed: true,
      nextReopenLabel: null,
      pauseReason: null,
      expectedResponseLabel: s.expectedResponseLabel,
      acknowledgementWindowMinutes: s.acknowledgementWindowMinutes,
      currentLagosDate: lagos.dateStr,
      currentLagosTime: lagos.timeStr,
      evaluatedAt: now.toISOString(),
      pickupEnabled: params.pickupEnabled,
      pickupInstructions: params.pickupInstructions,
    };
  }

  const canReady = s.acceptReadyOrdersWhenClosed;
  const canPre = s.acceptPreordersWhenClosed;
  return {
    vendorId: params.vendorId,
    timezone: 'Africa/Lagos',
    onlinePresence: presence,
    onlinePresenceLabel: presenceLabel,
    storeStatus: 'closed',
    storeStatusLabel: 'Closed Right Now',
    shortBadgeLabel: 'Closed',
    fulfilmentSummaryLabel:
      canReady && canPre
        ? 'Accepting orders — confirmed when store reopens'
        : canPre
        ? 'Pre-orders accepted while closed'
        : canReady
        ? 'Ready-stock orders accepted while closed'
        : 'Not accepting orders until reopening',
    canAcceptReadyOrder: canReady,
    canAcceptPreorder: canPre,
    acceptsWhileClosed: canReady || canPre,
    nextReopenLabel: nextReopen,
    pauseReason: s.pauseReason || null,
    expectedResponseLabel: s.expectedResponseLabel,
    acknowledgementWindowMinutes: s.acknowledgementWindowMinutes,
    currentLagosDate: lagos.dateStr,
    currentLagosTime: lagos.timeStr,
    evaluatedAt: now.toISOString(),
    pickupEnabled: params.pickupEnabled,
    pickupInstructions: params.pickupInstructions,
  };
}

function matchesCityPattern(pattern: string | null | undefined, city: string | null | undefined): boolean {
  if (!pattern || !pattern.trim()) return true; // Entire state covered
  if (!city || !city.trim()) return true; // State-level browsing: show eligible with area caveat in restrictions
  const normalizedCity = city.trim().toLowerCase();
  const tokens = pattern
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.some((tok) => normalizedCity.includes(tok) || tok.includes(normalizedCity));
}

function findNextSameDayEligibleLabel(
  rule: VendorSameDayRuleDto,
  now: Date
): string | null {
  const days = new Set(Array.isArray(rule.operatingDays) ? rule.operatingDays : []);
  if (days.size === 0) return null;
  const cutoffLabel = formatHourMinute12h(rule.cutoffHour, rule.cutoffMinute);
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
    const cParts = getLagosTimeParts(candidate);
    if (days.has(cParts.dayOfWeek)) {
      return offset === 1
        ? `Available tomorrow before ${cutoffLabel}`
        : `Available ${DAY_NAMES[cParts.dayOfWeek]} before ${cutoffLabel}`;
    }
  }
  return null;
}

export function evaluateSameDayEligibility(params: {
  rules: VendorSameDayRuleDto[];
  usageByRuleId?: Record<string, number>;
  destinationState?: string | null;
  destinationCity?: string | null;
  fulfillmentType: 'ready_stock' | 'preorder';
  availability?: EvaluatedVendorAvailability | null;
  now?: Date;
}): SameDayEstimateResult {
  const baseUnavailable = (
    reasonCode: SameDayEstimateResult['reasonCode'],
    reasonLabel: string,
    extra: Partial<SameDayEstimateResult> = {}
  ): SameDayEstimateResult => ({
    eligible: false,
    ruleId: null,
    stateName: null,
    feeNaira: null,
    cutoffLabel: null,
    arrivalWindowLabel: null,
    remainingCapacity: null,
    dailyCapacity: null,
    restrictions: null,
    reasonCode,
    reasonLabel,
    nextEligibleLabel: null,
    ...extra,
  });

  // HARD RULE: Never offer same-day delivery during preorder sourcing period!
  if (params.fulfillmentType === 'preorder') {
    return baseUnavailable(
      'preorder_not_eligible',
      'Not available during pre-order sourcing period.'
    );
  }

  if (
    params.availability &&
    (params.availability.storeStatus === 'paused_by_admin' ||
      params.availability.storeStatus === 'paused_by_vendor')
  ) {
    return baseUnavailable(
      'store_paused',
      'Store is currently paused for new orders.'
    );
  }

  const canonicalState = matchCanonicalNigerianState(params.destinationState);
  if (!canonicalState) {
    return baseUnavailable(
      'invalid_destination',
      'Select a Nigerian state to check same-day delivery.'
    );
  }

  const stateRules = (params.rules || []).filter(
    (r) => matchCanonicalNigerianState(r.stateName) === canonicalState
  );
  if (stateRules.length === 0) {
    return baseUnavailable(
      'no_rule_for_destination',
      `Same-day delivery not offered in ${canonicalState}.`,
      { stateName: canonicalState }
    );
  }

  const enabledRules = stateRules.filter((r) => r.enabled);
  if (enabledRules.length === 0) {
    return baseUnavailable(
      'rule_disabled',
      `Same-day delivery is temporarily disabled for ${canonicalState}.`,
      { stateName: canonicalState }
    );
  }

  const matchingRule = enabledRules.find((r) =>
    matchesCityPattern(r.cityOrLgaPattern, params.destinationCity)
  );
  if (!matchingRule) {
    return baseUnavailable(
      'area_not_covered',
      `Same-day delivery covers selected areas in ${canonicalState} only.`,
      {
        stateName: canonicalState,
        restrictions: enabledRules[0]?.cityOrLgaPattern
          ? `Covered areas: ${enabledRules[0].cityOrLgaPattern}`
          : null,
      }
    );
  }

  const now = params.now || new Date();
  const lagos = getLagosTimeParts(now);
  const cutoffLabel = formatHourMinute12h(matchingRule.cutoffHour, matchingRule.cutoffMinute);
  const cutoffTotalMin = matchingRule.cutoffHour * 60 + matchingRule.cutoffMinute;
  const operatingDays = Array.isArray(matchingRule.operatingDays)
    ? matchingRule.operatingDays
    : [1, 2, 3, 4, 5, 6];
  const nextEligibleLabel = findNextSameDayEligibleLabel(matchingRule, now);

  const usedCount = params.usageByRuleId?.[matchingRule.id] || 0;
  const remaining = Math.max(0, matchingRule.dailyCapacity - usedCount);

  if (!operatingDays.includes(lagos.dayOfWeek)) {
    return baseUnavailable(
      'non_operating_day',
      `Same-day delivery does not run on ${DAY_NAMES[lagos.dayOfWeek]}s.`,
      {
        ruleId: matchingRule.id,
        stateName: canonicalState,
        feeNaira: matchingRule.feeNaira,
        cutoffLabel,
        arrivalWindowLabel: matchingRule.arrivalWindowLabel,
        remainingCapacity: remaining,
        dailyCapacity: matchingRule.dailyCapacity,
        restrictions: matchingRule.restrictions,
        nextEligibleLabel,
      }
    );
  }

  if (lagos.totalMinutes >= cutoffTotalMin) {
    return baseUnavailable(
      'past_cutoff',
      `Today's ${cutoffLabel} (WAT) cut-off has passed.`,
      {
        ruleId: matchingRule.id,
        stateName: canonicalState,
        feeNaira: matchingRule.feeNaira,
        cutoffLabel,
        arrivalWindowLabel: matchingRule.arrivalWindowLabel,
        remainingCapacity: remaining,
        dailyCapacity: matchingRule.dailyCapacity,
        restrictions: matchingRule.restrictions,
        nextEligibleLabel,
      }
    );
  }

  if (remaining <= 0) {
    return baseUnavailable(
      'capacity_full',
      `Today's same-day delivery slots are full.`,
      {
        ruleId: matchingRule.id,
        stateName: canonicalState,
        feeNaira: matchingRule.feeNaira,
        cutoffLabel,
        arrivalWindowLabel: matchingRule.arrivalWindowLabel,
        remainingCapacity: 0,
        dailyCapacity: matchingRule.dailyCapacity,
        restrictions: matchingRule.restrictions,
        nextEligibleLabel,
      }
    );
  }

  return {
    eligible: true,
    ruleId: matchingRule.id,
    stateName: canonicalState,
    feeNaira: matchingRule.feeNaira,
    cutoffLabel,
    arrivalWindowLabel: matchingRule.arrivalWindowLabel,
    remainingCapacity: remaining,
    dailyCapacity: matchingRule.dailyCapacity,
    restrictions: matchingRule.restrictions || (matchingRule.cityOrLgaPattern ? `Covered areas: ${matchingRule.cityOrLgaPattern}` : null),
    reasonCode: 'eligible',
    reasonLabel: `Order before ${cutoffLabel} (WAT) for same-day delivery`,
    nextEligibleLabel: null,
  };
}
