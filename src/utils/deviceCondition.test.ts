import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog';
import {
  FLAGSHIP_IPHONE_15_PRO_MAX_LISTING,
  IPHONE_15_PRO_MODELS,
} from '../data/flagshipIphone15Data';
import { buildFlagshipGradeOptions, buildGenericGradeOptions } from './productConfig';
import { calculateSellerNetPayout, filterListings, validateDeviceListing } from './marketplace';
import { splitSingleModelNumberInput } from './regionalVersion';
import {
  applyDeviceCheckSelection,
  buildConditionStatement,
  buildDefaultDeviceChecks,
  buildFunctionalityChecklistRows,
  buildGroupedHardwareChecks,
  buildVerificationLayers,
  filterActualDisclosedIssues,
  getCategoryDeviceCheckItems,
  getEffectiveFunctionalStatus,
  getFrontCardFaultDisclosure,
  getNonDuplicatedCardStorage,
  getPrimaryCardWarning,
  isBatteryTrackedCategory,
  isSingleUnitListing,
  mapCosmeticGrade,
  qualifiesForWorksLikeNew,
  sanitizeVendorFreeText,
  validateVendorConditionClaims,
} from './deviceCondition';
import { DeviceListing } from '../types/marketplace';

test('Cosmetic grade mapping strictly maps to Excellent, Very Good, Good (never Great)', () => {
  const a = mapCosmeticGrade('Grade A');
  const b = mapCosmeticGrade('Grade B');
  const c = mapCosmeticGrade('Grade C');
  const legacyD = mapCosmeticGrade('Grade D');

  assert.equal(a.code, 'EXCELLENT');
  assert.equal(a.label, 'Excellent');
  assert.equal(b.code, 'VERY GOOD');
  assert.equal(b.label, 'Very Good');
  assert.equal(c.code, 'GOOD');
  assert.equal(c.label, 'Good');
  assert.equal(legacyD.code, 'GOOD');
});

test('Scenario 1-3: Excellent, Very Good, and Good grades qualify for "Works like new." ONLY when fully functional', () => {
  const state = createInitialMarketplaceState();
  const baseClean = state.listings.find((l) => l.id === 'ur-deal-ip14-promax-128')!;
  const gradeCGoodClean = state.listings.find((l) => l.id === 'ur-ipxr-black-64')!;

  // Scenario 1: Excellent + fully functional
  const excellentInput = { listing: { ...baseClean, cosmeticGrade: 'Grade A' as const } };
  assert.equal(qualifiesForWorksLikeNew(excellentInput), true);
  assert.equal(
    buildConditionStatement(excellentInput),
    'Nearly flawless appearance. Works like new.'
  );

  // Scenario 2: Very Good + fully functional
  const veryGoodInput = { listing: { ...baseClean, cosmeticGrade: 'Grade B' as const } };
  assert.equal(qualifiesForWorksLikeNew(veryGoodInput), true);
  assert.equal(
    buildConditionStatement(veryGoodInput),
    'Minor scratches or cosmetic marks. Works like new.'
  );

  // Scenario 3: Good (Grade C) + fully functional (iPhone XR Black 64GB)
  assert.equal(qualifiesForWorksLikeNew({ listing: gradeCGoodClean }), true);
  assert.equal(
    buildConditionStatement({ listing: gradeCGoodClean }),
    'Visible scratches, dents or signs of use. Works like new.'
  );
  assert.equal(getPrimaryCardWarning(gradeCGoodClean), null);
});

test('Scenario 4: Excellent grade + Face ID not working NEVER shows "Works like new."', () => {
  const state = createInitialMarketplaceState();
  const cleanPhone = state.listings.find((l) => l.id === 'ur-deal-ip14-promax-128')!;
  const faceIdFaultPhone: DeviceListing = {
    ...cleanPhone,
    cosmeticGrade: 'Grade A',
    faceIdStatus: 'Faulty',
    disclosedFaults: ['Face ID not working'],
    conditionReport: {
      ...(cleanPhone.conditionReport as any),
      faceIdOrFingerprint: 'Not working',
    },
  };

  assert.equal(qualifiesForWorksLikeNew({ listing: faceIdFaultPhone }), false);
  assert.equal(
    getEffectiveFunctionalStatus({ listing: faceIdFaultPhone }),
    'Functional With Disclosed Limitations'
  );
  const statement = buildConditionStatement({ listing: faceIdFaultPhone });
  assert.equal(/works like new/i.test(statement), false);
  assert.match(statement, /Face ID is not working/);
  assert.equal(getPrimaryCardWarning(faceIdFaultPhone)?.label, 'Face ID not working');

  const groups = buildGroupedHardwareChecks({
    listing: faceIdFaultPhone,
    faceIdOverride: 'Not working',
  });
  const bioGroup = groups.find((g) => g.id === 'biometrics')!;
  assert.equal(bioGroup.hasIssue, true);
  assert.equal(bioGroup.rows[0]?.state, 'issue');
});

test('Scenario 5: Carrier SIM Locked device blocks "Works like new." and shows SIM Locked warning', () => {
  const state = createInitialMarketplaceState();
  const simLocked = state.listings.find((l) => l.id === 'dev-phone-4')!;

  assert.equal(qualifiesForWorksLikeNew({ listing: simLocked }), false);
  const statement = buildConditionStatement({ listing: simLocked });
  assert.equal(/works like new/i.test(statement), false);
  assert.match(statement, /Network locked/i);
  assert.match(getPrimaryCardWarning(simLocked)?.label || '', /SIM Locked/i);
});

test('Scenario 6: Screen-replaced device blocks "Works like new." and surfaces Screen replaced', () => {
  const state = createInitialMarketplaceState();
  const screenReplaced = state.listings.find((l) => l.id === 'dev-phone-8')!;

  assert.equal(qualifiesForWorksLikeNew({ listing: screenReplaced }), false);
  const statement = buildConditionStatement({ listing: screenReplaced });
  assert.equal(/works like new/i.test(statement), false);
  assert.match(statement, /Screen has been replaced/i);
  assert.equal(getPrimaryCardWarning(screenReplaced)?.label, 'Screen replaced');
});

test('Scenario 7: Battery-replaced device blocks "Works like new." and surfaces Battery replaced', () => {
  const state = createInitialMarketplaceState();
  const battReplaced = state.listings.find((l) => l.id === 'ur-ip13pro-batt-replaced')!;

  assert.ok(battReplaced, 'ur-ip13pro-batt-replaced must exist in seeded catalog');
  assert.equal(qualifiesForWorksLikeNew({ listing: battReplaced }), false);
  const statement = buildConditionStatement({ listing: battReplaced });
  assert.equal(/works like new/i.test(statement), false);
  assert.match(statement, /Battery has been replaced/i);
  assert.equal(getPrimaryCardWarning(battReplaced)?.label, 'Battery replaced');
});

test('Scenario 8: Wi-Fi only device blocks "Works like new." and warns prominently', () => {
  const state = createInitialMarketplaceState();
  const wifiOnly = state.listings.find((l) => l.id === 'dev-phone-3')!;

  assert.equal(qualifiesForWorksLikeNew({ listing: wifiOnly }), false);
  const statement = buildConditionStatement({ listing: wifiOnly });
  assert.equal(/works like new/i.test(statement), false);
  assert.match(statement, /Wi-Fi only/i);
  assert.equal(getPrimaryCardWarning(wifiOnly)?.label, 'Wi-Fi Only · No SIM');
});

test('Scenario 9: Partially untested device blocks "Works like new." and NEVER fabricates "Working"', () => {
  const state = createInitialMarketplaceState();
  const untested = state.listings.find((l) => l.id === 'ur-samsung-s23-untested')!;

  assert.ok(untested, 'ur-samsung-s23-untested must exist in seeded catalog');
  assert.equal(qualifiesForWorksLikeNew({ listing: untested }), false);
  assert.equal(getEffectiveFunctionalStatus({ listing: untested }), 'Not Tested');
  assert.equal(/works like new/i.test(buildConditionStatement({ listing: untested })), false);

  const rows = buildFunctionalityChecklistRows({ listing: untested });
  const touchRow = rows.find((r) => r.label === 'Touchscreen')!;
  const frontCamRow = rows.find((r) => r.label === 'Front Camera')!;
  const simRow = rows.find((r) => r.label === 'Network / SIM')!;

  assert.equal(touchRow.value, 'Not tested');
  assert.equal(touchRow.state, 'not_tested');
  assert.equal(frontCamRow.value, 'Not tested');
  assert.equal(simRow.value, 'Not tested');

  // Also test missing phone conditionReport object entirely: must NOT default to "Working properly"
  const missingReportListing: DeviceListing = {
    ...untested,
    functionalTestStatus: undefined,
    conditionReport: undefined as any,
  };
  const missingRows = buildFunctionalityChecklistRows({ listing: missingReportListing });
  assert.equal(
    missingRows.find((r) => r.label === 'Front Camera')?.value,
    'Not tested'
  );
  assert.equal(
    missingRows.find((r) => r.label === 'Charging Port')?.value,
    'Not tested'
  );
});

test('Scenario 10-12: Three Verification Layers stay strictly separate and never claim UsedRight physical inspection', () => {
  const state = createInitialMarketplaceState();
  const dealListing = state.listings.find((l) => l.id === 'ur-deal-ip14-promax-128')!;
  const flagshipVendorOnly = FLAGSHIP_IPHONE_15_PRO_MAX_LISTING;
  const untestedUnreviewed = state.listings.find((l) => l.id === 'ur-samsung-s23-untested')!;

  const layersDeal = buildVerificationLayers(dealListing);
  assert.equal(layersDeal.vendorVerification.label, 'Verified Vendor');
  assert.equal(layersDeal.originEvidence.label, 'Origin Verified');
  assert.equal(
    layersDeal.conditionDisclosure.label,
    'Vendor-Declared Condition · 24h Assessment Window'
  );
  assert.equal((layersDeal as any).physicalInspection, undefined);

  const layersVendorOnly = buildVerificationLayers(flagshipVendorOnly);
  assert.equal(layersVendorOnly.vendorVerification.label, 'Verified Vendor');
  assert.equal(layersVendorOnly.originEvidence.label, 'Origin Verified');
  assert.equal(
    layersVendorOnly.conditionDisclosure.label,
    'Vendor-Declared Condition · 24h Assessment Window'
  );

  const layersUnverifiedOrigin = buildVerificationLayers({
    ...untestedUnreviewed,
    sellerVerified: false,
  });
  assert.equal(layersUnverifiedOrigin.vendorVerification.label, 'Unverified Vendor');
  assert.equal(layersUnverifiedOrigin.originEvidence.label, 'Origin Not Verified');
  assert.equal(
    layersUnverifiedOrigin.conditionDisclosure.label,
    'Vendor-Declared Condition · 24h Assessment Window'
  );
});

test('Scenario 13: Technical filters isolate Cosmetic Grade, Functionality, SIM Lock, Battery, Screen, and Origin Reviewed', () => {
  const state = createInitialMarketplaceState();
  const simLocked = filterListings(state.listings, { simFilter: 'locked' }, state.platformConfig);
  assert.ok(simLocked.some((l) => l.id === 'dev-phone-4'));
  assert.ok(simLocked.every((l) => l.id !== 'ur-ip13-128-midnight'));

  const battReplaced = filterListings(
    state.listings,
    { batteryFilter: 'replaced' },
    state.platformConfig
  );
  assert.ok(battReplaced.some((l) => l.id === 'ur-ip13pro-batt-replaced'));

  const screenReplaced = filterListings(
    state.listings,
    { screenFilter: 'replaced' },
    state.platformConfig
  );
  assert.ok(screenReplaced.some((l) => l.id === 'dev-phone-8'));

  const untestedOnly = filterListings(
    state.listings,
    { functionalStatus: 'Not Tested' },
    state.platformConfig
  );
  assert.ok(untestedOnly.some((l) => l.id === 'ur-samsung-s23-untested'));
  assert.ok(untestedOnly.every((l) => l.id !== 'ur-ip13-128-midnight'));

  const originReviewedOnly = filterListings(
    state.listings,
    { originReviewedOnly: true },
    state.platformConfig
  );
  assert.ok(originReviewedOnly.every((l) => l.id !== 'ur-samsung-s23-untested'));
});

test('Scenario 14: Flagship variant switching separates Grade B Works like new from Grade C Face ID limitation', () => {
  const proMax = IPHONE_15_PRO_MODELS.find((m) => m.id === 'iphone-15-pro-max-256')!;
  const spaceBlack = proMax.colors.find((c) => c.name === 'Space Black')!;
  const options = buildFlagshipGradeOptions(proMax, spaceBlack);

  const gradeB = options.find((o) => o.grade === 'Grade B')!;
  const gradeC = options.find((o) => o.grade === 'Grade C')!;

  assert.match(gradeB.title, /Very Good/);
  assert.equal(gradeB.worksLikeNewEligible, true);
  assert.match(gradeB.description, /Works like new\./);

  assert.equal(gradeC.worksLikeNewEligible, false);
  assert.equal(gradeC.faceIdStatus, 'Not working');
  assert.equal(/works like new/i.test(gradeC.description), false);
});

test('Scenario 15: Vendor guardrails block misleading "Works like new", "Certified", "Refurbished", and "Renewed" claims', () => {
  const state = createInitialMarketplaceState();
  const simLocked = state.listings.find((l) => l.id === 'dev-phone-4')!;

  // Works like new blocked when SIM locked
  const invalidWorksLikeNew = validateVendorConditionClaims({
    listing: simLocked,
    descriptionText: 'Super clean phone, works like new with AT&T SIM.',
  });
  assert.equal(invalidWorksLikeNew.valid, false);
  assert.ok(invalidWorksLikeNew.errors.some((e) => e.includes('Works like new')));

  // Certified / Refurbished / Renewed blocked by validateDeviceListing
  const certifiedDraft: Partial<DeviceListing> = {
    title: 'iPhone 14 Certified by UsedRight Refurbished',
    brand: 'Apple',
    model: 'iPhone 14',
    category: 'phones',
    condition: 'Foreign-Used',
    price: 450000,
    cosmeticGrade: 'Grade A',
    batchReference: 'US-BATCH-2026-041',
    imeiOrSerial: '358911240981122',
  };
  const check = validateDeviceListing(certifiedDraft, state.platformConfig);
  assert.equal(check.valid, false);
  assert.ok(check.errors.some((e) => e.includes('Certified')));
  assert.ok(check.errors.some((e) => e.includes('Refurbished')));

  // Sanitizer strips prohibited phrasing automatically in display fallback
  const sanitized = sanitizeVendorFreeText(
    'Refurbished and Certified by UsedRight. Works like new.',
    false
  );
  assert.equal(/certified|refurbished|works like new/i.test(sanitized.cleaned), false);
});

test('Scenario 16: buildGroupedHardwareChecks organizes hardware into logical sections and preserves untested/fault states', () => {
  const state = createInitialMarketplaceState();
  const simLocked = state.listings.find((l) => l.id === 'dev-phone-4')!;
  const untested = state.listings.find((l) => l.id === 'ur-samsung-s23-untested')!;

  const simGroups = buildGroupedHardwareChecks({ listing: simLocked });
  assert.deepEqual(
    simGroups.map((g) => g.title),
    ['Display', 'Cameras', 'Biometrics', 'Connectivity', 'Battery', 'Other Features']
  );
  const connGroup = simGroups.find((g) => g.id === 'connectivity')!;
  assert.equal(connGroup.hasIssue, true);
  assert.ok(connGroup.rows.some((r) => r.label === 'Network / SIM' && r.state === 'issue'));

  const untestedGroups = buildGroupedHardwareChecks({ listing: untested });
  const cameraGroup = untestedGroups.find((g) => g.id === 'cameras')!;
  assert.equal(cameraGroup.hasUntested, true);
  assert.equal(
    cameraGroup.rows.find((r) => r.label === 'Front Camera')?.state,
    'not_tested'
  );
  assert.equal(
    cameraGroup.rows.find((r) => r.label === 'Rear Camera')?.state,
    'working'
  );
});

test('Scenario 17: Positive spec notes never trigger disclosed limitation warnings on clean units (e.g. MacBook Air M1)', () => {
  const state = createInitialMarketplaceState();
  const macbookM1 = state.listings.find((l) => l.id === 'dev-laptop-6')!;
  assert.ok(macbookM1, 'dev-laptop-6 must exist');
  assert.deepEqual(macbookM1.disclosedFaults, []);
  assert.ok(
    macbookM1.thingsToKnow?.some((t) => t.includes('78 cycles')),
    'Positive battery cycle info should be preserved in thingsToKnow'
  );
  assert.equal(qualifiesForWorksLikeNew({ listing: macbookM1 }), true);
  assert.equal(
    buildConditionStatement({ listing: macbookM1 }),
    'Nearly flawless appearance. Works like new.'
  );
  assert.equal(getPrimaryCardWarning(macbookM1), null);

  const gradeOptions = buildGenericGradeOptions(macbookM1, macbookM1.color, macbookM1.variations || []);
  const gradeA = gradeOptions.find((g) => g.grade === 'Grade A')!;
  assert.equal(gradeA.worksLikeNewEligible, true);
  assert.deepEqual(gradeA.disclosedIssues, []);

  assert.deepEqual(
    filterActualDisclosedIssues([
      'Battery cycle count: 78 cycles (93% health)',
      '100% Original Apple Retina panel with True Tone',
      'Clean iCloud status',
    ]),
    []
  );
});

test('Scenario 18: buildGenericGradeOptions preserves non-cosmetic listing faults across grades', () => {
  const state = createInitialMarketplaceState();
  const untested = state.listings.find((l) => l.id === 'ur-samsung-s23-untested')!;
  const options = buildGenericGradeOptions(untested, untested.color, untested.variations || []);
  const gradeA = options.find((g) => g.grade === 'Grade A')!;
  assert.equal(gradeA.worksLikeNewEligible, false);
  assert.equal(gradeA.functionalStatus, 'Not Tested');
  assert.ok(
    gradeA.disclosedIssues.some((i) => i.label.toLowerCase().includes('partial check')),
    'Grade A on untested unit must preserve untested/partial check disclosure'
  );
});

test('Scenario 19: Front-card fault notes show ONLY on explicit single-unit (quantity === 1) fault listings', () => {
  const state = createInitialMarketplaceState();

  // Single-unit disclosed-fault listings (quantity === 1, no multi-variations)
  const wifiOnlySingle = state.listings.find((l) => l.id === 'dev-phone-3')!;
  const screenReplacedSingle = state.listings.find((l) => l.id === 'dev-phone-8')!;
  assert.equal(isSingleUnitListing(wifiOnlySingle), true);
  assert.equal(isSingleUnitListing(screenReplacedSingle), true);
  assert.equal(
    getFrontCardFaultDisclosure(wifiOnlySingle).primary?.label,
    'Wi-Fi Only · No SIM'
  );
  assert.equal(
    getFrontCardFaultDisclosure(screenReplacedSingle).primary?.label,
    'Screen replaced'
  );

  // Multi-unit and multi-variation fault listings must NOT show fault notes on the front card
  const multiUnitBattReplaced = state.listings.find((l) => l.id === 'ur-ip13pro-batt-replaced')!;
  const multiUnitPartialCheck = state.listings.find((l) => l.id === 'ur-samsung-s23-untested')!;
  const multiUnitSimLocked = state.listings.find((l) => l.id === 'dev-phone-4')!;
  const multiVariationListing = state.listings.find((l) => l.id === 'ur-deal-ip16-256')!;

  assert.equal(isSingleUnitListing(multiUnitBattReplaced), false);
  assert.equal(isSingleUnitListing(multiUnitPartialCheck), false);
  assert.equal(isSingleUnitListing(multiUnitSimLocked), false);
  assert.equal(isSingleUnitListing(multiVariationListing), false);

  assert.equal(getFrontCardFaultDisclosure(multiUnitBattReplaced).primary, null);
  assert.equal(getFrontCardFaultDisclosure(multiUnitPartialCheck).primary, null);
  assert.equal(getFrontCardFaultDisclosure(multiUnitSimLocked).primary, null);
  assert.equal(getFrontCardFaultDisclosure(multiVariationListing).primary, null);
});

test('Scenario 20: Storage is suppressed when already present in product title or description', () => {
  const state = createInitialMarketplaceState();
  const inTitleListing = state.listings.find((l) => l.id === 'ur-deal-ip14-promax-128')!;
  assert.equal(getNonDuplicatedCardStorage(inTitleListing), null);

  const inDescriptionListing = state.listings.find((l) => l.id === 'dev-phone-ip13-demo')!;
  assert.equal(getNonDuplicatedCardStorage(inDescriptionListing), null);

  const laptopCapacityInTitle = state.listings.find((l) => l.id === 'dev-laptop-1')!;
  assert.equal(getNonDuplicatedCardStorage(laptopCapacityInTitle), null);

  const missingStorageTextListing: DeviceListing = {
    ...inTitleListing,
    id: 'test-no-storage-text',
    title: 'Apple iPhone 14 Pro Max Deep Purple',
    storage: '256GB',
    structuredDescription: {
      overview: 'Clean US-origin device in great working shape.',
      specsSummary: '6.7-inch 120Hz OLED, A16 Bionic, Unlocked.',
      includedItems: 'Phone and SIM pin.',
    },
    cosmeticDescription: 'Clean frame and glass.',
  };
  assert.equal(getNonDuplicatedCardStorage(missingStorageTextListing), '256GB');
});

test('Scenario 21: buildVerificationLayers never leaks batchReference or country codes in customer-facing detail', () => {
  const state = createInitialMarketplaceState();
  const dealListing = state.listings.find((l) => l.id === 'ur-deal-ip14-promax-128')!;
  const layers = buildVerificationLayers(dealListing);
  assert.equal(layers.originEvidence.detail.includes(dealListing.batchReference), false);
  assert.equal(layers.originEvidence.detail.includes(dealListing.sourceCountry), false);
  assert.match(layers.conditionDisclosure.detail, /reported by the vendor/i);
  assert.match(layers.conditionDisclosure.detail, /does not physically inspect/i);
});

test('Scenario 22: Configuration helpers never fabricate battery health, missing swatches, or fake grades on single-unit listings', async () => {
  const {
    buildGenuineMultiVariationConfig,
    buildGenuineUnitOption,
    getEffectiveListingVariations,
  } = await import('./productConfig.ts');
  const state = createInitialMarketplaceState();

  // 1. buildGenericGradeOptions must NOT invent 91/86/82 when batteryHealth is missing
  const noBatteryListing: DeviceListing = {
    ...state.listings.find((l) => l.id === 'dev-phone-3')!,
    batteryHealth: undefined,
    conditionReport: {
      ...(state.listings.find((l) => l.id === 'dev-phone-3')!.conditionReport as any),
      batteryHealth: undefined,
    },
  };
  const genericGrades = buildGenericGradeOptions(noBatteryListing, noBatteryListing.color, []);
  assert.ok(genericGrades.every((g) => g.batteryHealth === 0));

  // 2. ur-deal-ip16-256 has Black and Ultramarine variations only — unbacked White swatch must not appear
  const ip16 = state.listings.find((l) => l.id === 'ur-deal-ip16-256')!;
  const ip16Config = buildGenuineMultiVariationConfig(ip16, getEffectiveListingVariations(ip16), {});
  assert.deepEqual(
    ip16Config.colors.map((c) => c.name),
    ['Black', 'Ultramarine']
  );
  assert.deepEqual(
    ip16Config.storages.map((s) => s.value),
    ['256GB']
  );

  // 3. dev-phone-ip13-demo exposes genuine 128GB & 256GB storages and genuine color/unit options
  const ip13Demo = state.listings.find((l) => l.id === 'dev-phone-ip13-demo')!;
  const ip13Config = buildGenuineMultiVariationConfig(
    ip13Demo,
    getEffectiveListingVariations(ip13Demo),
    { selectedStorage: '256GB' }
  );
  assert.deepEqual(
    ip13Config.storages.map((s) => s.value),
    ['128GB', '256GB']
  );
  assert.equal(ip13Config.activeStorage, '256GB');
  assert.equal(ip13Config.activeColorName, 'Black');
  assert.equal(ip13Config.activeUnit.price, 315000);

  // 4. dev-phone-10 (IPHONE_12_VARIATIONS) marks Red (0 stock) unavailable everywhere
  const ip12 = state.listings.find((l) => l.id === 'dev-phone-10')!;
  const ip12Config = buildGenuineMultiVariationConfig(ip12, getEffectiveListingVariations(ip12), {});
  const redOption = ip12Config.colors.find((c) => c.name === 'Red')!;
  assert.equal(redOption.isAvailableAnywhere, false);

  // 5. Single-unit listing (dev-phone-3) preserves exact single configuration without inventing tiers
  const pixelSingle = state.listings.find((l) => l.id === 'dev-phone-3')!;
  assert.equal(getEffectiveListingVariations(pixelSingle).length, 0);
  const singleOpt = buildGenuineUnitOption(pixelSingle, undefined);
  assert.equal(singleOpt.batteryHealth, 76);
  assert.equal(singleOpt.price, 245000);
  assert.equal(singleOpt.stock, 1);
  assert.equal(singleOpt.worksLikeNewEligible, false);
});

test('Scenario 23: Simplified Device Checks adapt per category, sync replaced parts & Grade A downgrade, and handle Not Checked honestly', () => {
  assert.equal(isBatteryTrackedCategory('phones'), true);
  assert.equal(isBatteryTrackedCategory('laptops'), true);
  assert.equal(isBatteryTrackedCategory('tablets'), true);
  assert.equal(isBatteryTrackedCategory('smartwatches'), true);
  assert.equal(isBatteryTrackedCategory('accessories'), false);
  assert.equal(isBatteryTrackedCategory('cameras'), false);
  assert.equal(isBatteryTrackedCategory('audio'), false);

  const cameraChecks = getCategoryDeviceCheckItems('cameras');
  assert.ok(cameraChecks.some((c) => c.key === 'sensorShutter'));
  assert.ok(!cameraChecks.some((c) => c.key === 'biometrics'));

  const basePhoneChecks = buildDefaultDeviceChecks('phones');
  const replacedScreen = applyDeviceCheckSelection({
    category: 'phones',
    currentChecklist: basePhoneChecks,
    checkKey: 'screenTouch',
    nextStatus: 'Replaced',
    currentReplacedParts: [],
    currentCosmeticGrade: 'Grade A',
  });
  assert.equal(replacedScreen.triggeredReplacedPart, 'Screen / Display');
  assert.ok(replacedScreen.replacedPartsList.includes('Screen / Display'));
  assert.equal(replacedScreen.cosmeticGrade, 'Grade B');
  assert.equal(replacedScreen.functionalStatus, 'Functional With Disclosed Limitations');

  const uncheckedCam = applyDeviceCheckSelection({
    category: 'phones',
    currentChecklist: basePhoneChecks,
    checkKey: 'camerasFlash',
    nextStatus: 'Not Checked',
    currentReplacedParts: [],
    currentCosmeticGrade: 'Grade A',
  });
  assert.equal(uncheckedCam.hasUnchecked, true);
  assert.equal(uncheckedCam.functionalStatus, 'Partially Checked (Some Not Checked)');
  assert.equal(uncheckedCam.cosmeticGrade, 'Grade A');
});

test('Scenario 24: Single Model Number splitter, Accessories filter consolidation, and vendor payout fallback', () => {
  const applePart = splitSingleModelNumberInput('MU683LL/A');
  assert.equal(applePart.applePartNumber, 'MU683LL/A');
  assert.equal(applePart.hardwareModelNumber, '');

  const hwModel = splitSingleModelNumberInput('A2849');
  assert.equal(hwModel.hardwareModelNumber, 'A2849');
  assert.equal(hwModel.applePartNumber, '');

  const state = createInitialMarketplaceState();
  const accessoriesAndLaptopGear = filterListings(
    state.listings,
    { category: 'accessories' },
    state.platformConfig
  );
  assert.ok(
    accessoriesAndLaptopGear.some((l) => l.category === 'accessories'),
    'Accessories filter should include general accessories'
  );
  assert.ok(
    accessoriesAndLaptopGear.some((l) => l.category === 'computer_accessories'),
    'Accessories filter should include consolidated laptop/computer accessories'
  );

  // Vendor payout uses 0.5% fee clamped to [₦500, ₦1,800], never legacy 1%
  assert.equal(calculateSellerNetPayout(200000), 199000); // 200,000 - 1,000
  assert.equal(calculateSellerNetPayout(50000), 49500); // 50,000 - 500 min fee
  assert.equal(calculateSellerNetPayout(1000000), 998200); // 1,000,000 - 1,800 cap
});




