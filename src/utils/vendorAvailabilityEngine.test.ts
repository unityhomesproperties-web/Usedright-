import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_WEEKLY_OPERATING_HOURS,
  evaluateOnlinePresence,
  evaluateSameDayEligibility,
  evaluateVendorAvailability,
  getLagosTimeParts,
  type VendorSameDayRuleDto,
} from './vendorAvailabilityEngine.ts';

test('getLagosTimeParts converts UTC to Africa/Lagos (UTC+1)', () => {
  // 2026-12-28 is Monday. 09:30 UTC === 10:30 WAT
  const d = new Date('2026-12-28T09:30:00Z');
  const parts = getLagosTimeParts(d);
  assert.equal(parts.dateStr, '2026-12-28');
  assert.equal(parts.timeStr, '10:30');
  assert.equal(parts.dayOfWeek, 1);
});

test('evaluateOnlinePresence strictly distinguishes online, recently active, and offline', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  assert.equal(evaluateOnlinePresence(new Date(now.getTime() - 30_000), now).presence, 'online_now');
  assert.equal(evaluateOnlinePresence(new Date(now.getTime() - 5 * 60_000), now).presence, 'recently_active');
  assert.equal(evaluateOnlinePresence(new Date(now.getTime() - 60 * 60_000), now).presence, 'offline');
  assert.equal(evaluateOnlinePresence(null, now).presence, 'offline');
});

test('evaluateVendorAvailability honors operating hours, manual pause, and admin pause priority', () => {
  // Monday 10:30 WAT (open)
  const monMorning = new Date('2026-12-28T09:30:00Z');
  const openRes = evaluateVendorAvailability({
    vendorId: 'v1',
    operatingModel: 'hybrid',
    settings: { operatingHours: DEFAULT_WEEKLY_OPERATING_HOURS, manualOverride: 'auto' },
    lastHeartbeatAt: new Date(monMorning.getTime() - 15_000),
    now: monMorning,
  });
  assert.equal(openRes.storeStatus, 'open');
  assert.equal(openRes.onlinePresence, 'online_now');
  assert.equal(openRes.canAcceptReadyOrder, true);

  // Monday 22:00 WAT (closed, accepting queued orders)
  const monNight = new Date('2026-12-28T21:00:00Z');
  const closedRes = evaluateVendorAvailability({
    vendorId: 'v1',
    settings: {
      operatingHours: DEFAULT_WEEKLY_OPERATING_HOURS,
      manualOverride: 'auto',
      acceptReadyOrdersWhenClosed: true,
      acceptPreordersWhenClosed: true,
    },
    now: monNight,
  });
  assert.equal(closedRes.storeStatus, 'closed');
  assert.equal(closedRes.acceptsWhileClosed, true);
  assert.match(closedRes.nextReopenLabel || '', /tomorrow at 9:00 AM/i);

  // Admin pause overrides manual open
  const adminPaused = evaluateVendorAvailability({
    vendorId: 'v1',
    settings: { manualOverride: 'open', adminPaused: true, adminPauseReason: 'Compliance review' },
    now: monMorning,
  });
  assert.equal(adminPaused.storeStatus, 'paused_by_admin');
  assert.equal(adminPaused.canAcceptReadyOrder, false);
  assert.equal(adminPaused.canAcceptPreorder, false);
});

test('evaluateSameDayEligibility blocks pre-orders, respects cutoff time, city pattern, and daily capacity', () => {
  const rule: VendorSameDayRuleDto = {
    id: 'sd-1',
    vendorId: 'v1',
    stateName: 'Lagos State',
    cityOrLgaPattern: 'Ikeja, Lekki, Victoria Island',
    enabled: true,
    feeNaira: 4000,
    cutoffHour: 11,
    cutoffMinute: 0,
    dispatchStartHour: 9,
    arrivalWindowLabel: 'Same day 2:00 PM – 7:00 PM',
    operatingDays: [1, 2, 3, 4, 5, 6],
    dailyCapacity: 2,
    restrictions: null,
  };

  const beforeCutoff = new Date('2026-12-28T09:30:00Z'); // Mon 10:30 WAT
  const afterCutoff = new Date('2026-12-28T11:30:00Z'); // Mon 12:30 WAT

  // 1. Pre-order ALWAYS blocked
  const preRes = evaluateSameDayEligibility({
    rules: [rule],
    destinationState: 'Lagos State',
    destinationCity: 'Ikeja',
    fulfillmentType: 'preorder',
    now: beforeCutoff,
  });
  assert.equal(preRes.eligible, false);
  assert.equal(preRes.reasonCode, 'preorder_not_eligible');

  // 2. Ready stock before cutoff with capacity -> eligible
  const okRes = evaluateSameDayEligibility({
    rules: [rule],
    usageByRuleId: { 'sd-1': 1 },
    destinationState: 'Lagos State',
    destinationCity: 'Lekki Phase 1',
    fulfillmentType: 'ready_stock',
    now: beforeCutoff,
  });
  assert.equal(okRes.eligible, true);
  assert.equal(okRes.feeNaira, 4000);
  assert.equal(okRes.remainingCapacity, 1);

  // 3. Past cutoff -> ineligible with nextEligibleLabel
  const lateRes = evaluateSameDayEligibility({
    rules: [rule],
    destinationState: 'Lagos State',
    destinationCity: 'Ikeja',
    fulfillmentType: 'ready_stock',
    now: afterCutoff,
  });
  assert.equal(lateRes.eligible, false);
  assert.equal(lateRes.reasonCode, 'past_cutoff');
  assert.match(lateRes.nextEligibleLabel || '', /tomorrow before 11:00 AM/i);

  // 4. Capacity full -> ineligible
  const fullRes = evaluateSameDayEligibility({
    rules: [rule],
    usageByRuleId: { 'sd-1': 2 },
    destinationState: 'Lagos State',
    destinationCity: 'Ikeja',
    fulfillmentType: 'ready_stock',
    now: beforeCutoff,
  });
  assert.equal(fullRes.eligible, false);
  assert.equal(fullRes.reasonCode, 'capacity_full');

  // 5. Area outside covered LGAs -> ineligible
  const areaRes = evaluateSameDayEligibility({
    rules: [rule],
    destinationState: 'Lagos State',
    destinationCity: 'Epe',
    fulfillmentType: 'ready_stock',
    now: beforeCutoff,
  });
  assert.equal(areaRes.eligible, false);
  assert.equal(areaRes.reasonCode, 'area_not_covered');
});
