import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_COUNTRIES,
  FEATURED_SOURCING_COUNTRY_CODES,
  resolveCanonicalCountry,
  searchCountries,
} from './countries.ts';
import {
  formatEstimatedDeliveryWindow,
  normalizePreorderDeliveryWindow,
  validatePreorderListingMeta,
} from './preorderEngine.ts';

test('country registry includes all required sourcing hubs and rejects free text', () => {
  const requiredCodes = ['CN', 'US', 'GB', 'AE', 'JP', 'KR', 'DE', 'HK', 'SG'];
  for (const code of requiredCodes) {
    assert.ok(FEATURED_SOURCING_COUNTRY_CODES.includes(code), `Missing featured code ${code}`);
    assert.ok(ALL_COUNTRIES.some((c) => c.code === code), `Missing country ${code}`);
  }

  assert.equal(resolveCanonicalCountry({ name: 'Dubai' })?.code, 'AE');
  assert.equal(resolveCanonicalCountry({ name: 'UK' })?.code, 'GB');
  assert.equal(resolveCanonicalCountry({ name: 'USA' })?.code, 'US');
  assert.equal(resolveCanonicalCountry({ code: 'CN' })?.name, 'China');
  assert.equal(resolveCanonicalCountry({ name: 'Mars Colony' }), null);
  assert.equal(resolveCanonicalCountry({ code: 'ZZ' }), null);
  assert.ok(searchCountries('korea').some((c) => c.code === 'KR'));
});

test('validatePreorderListingMeta enforces canonical sourcing country and rejects mismatches', () => {
  const baseValid = {
    sourcingCountryCode: 'CN',
    sourcingCountry: 'China',
    sourcingStatus: 'not_yet_ordered' as const,
    estimatedDeliveryMin: 10,
    estimatedDeliveryMax: 17,
    estimatedDeliveryUnit: 'days' as const,
    photoKind: 'supplier_reference' as const,
    conditionExpectation: 'Factory sealed or Grade A verified before dispatch.',
    delayDisclosure: 'Customs or freight delays may extend ETA up to 2 extensions.',
  };

  const ok = validatePreorderListingMeta(baseValid);
  assert.equal(ok.valid, true, ok.errors.join('; '));
  assert.equal(ok.normalizedMeta?.sourcingCountryCode, 'CN');
  assert.equal(ok.normalizedMeta?.sourcingCountry, 'China');
  assert.equal(ok.normalizedMeta?.estimatedDeliveryDaysMin, 10);
  assert.equal(ok.normalizedMeta?.estimatedDeliveryDaysMax, 17);

  const missingCountry = validatePreorderListingMeta({
    ...baseValid,
    sourcingCountryCode: undefined,
    sourcingCountry: undefined,
  });
  assert.equal(missingCountry.valid, false);
  assert.match(missingCountry.errors.join(' '), /sourcing country/i);

  const freeTextCountry = validatePreorderListingMeta({
    ...baseValid,
    sourcingCountryCode: undefined,
    sourcingCountry: 'Atlantis Import Hub',
  });
  assert.equal(freeTextCountry.valid, false);
  assert.match(freeTextCountry.errors.join(' '), /dropdown|valid/i);

  const mismatchedCountry = validatePreorderListingMeta({
    ...baseValid,
    sourcingCountryCode: 'CN',
    sourcingCountry: 'United States',
  });
  assert.equal(mismatchedCountry.valid, false);
  assert.match(mismatchedCountry.errors.join(' '), /match/i);
});

test('estimated delivery window validates days/weeks bounds and formats consistently', () => {
  const weeksMeta = {
    sourcingCountryCode: 'JP',
    sourcingCountry: 'Japan',
    sourcingStatus: 'not_yet_ordered' as const,
    estimatedDeliveryMin: 2,
    estimatedDeliveryMax: 3,
    estimatedDeliveryUnit: 'weeks' as const,
    photoKind: 'representative_model' as const,
    conditionExpectation: 'Verified prior to dispatch.',
    delayDisclosure: 'Freight delays possible.',
  };

  const okWeeks = validatePreorderListingMeta(weeksMeta);
  assert.equal(okWeeks.valid, true, okWeeks.errors.join('; '));
  assert.equal(okWeeks.normalizedMeta?.estimatedDeliveryDaysMin, 14);
  assert.equal(okWeeks.normalizedMeta?.estimatedDeliveryDaysMax, 21);
  assert.equal(formatEstimatedDeliveryWindow(weeksMeta), 'Estimated delivery: 2–3 weeks');
  assert.equal(formatEstimatedDeliveryWindow({ estimatedDeliveryMin: 10, estimatedDeliveryMax: 17, estimatedDeliveryUnit: 'days' }), 'Estimated delivery: 10–17 days');
  assert.equal(normalizePreorderDeliveryWindow({ estimatedDeliveryMin: 1, estimatedDeliveryMax: 1, estimatedDeliveryUnit: 'weeks' })?.label, 'Estimated delivery: 1 week');

  assert.equal(validatePreorderListingMeta({ ...weeksMeta, estimatedDeliveryMin: 0 }).valid, false);
  assert.equal(validatePreorderListingMeta({ ...weeksMeta, estimatedDeliveryMin: 4, estimatedDeliveryMax: 2 }).valid, false);
  assert.equal(validatePreorderListingMeta({ ...weeksMeta, estimatedDeliveryMin: 1.5, estimatedDeliveryMax: 3 }).valid, false);
  assert.equal(validatePreorderListingMeta({ ...weeksMeta, estimatedDeliveryMax: 27, estimatedDeliveryUnit: 'weeks' }).valid, false);
  assert.equal(validatePreorderListingMeta({ ...weeksMeta, estimatedDeliveryMax: 181, estimatedDeliveryUnit: 'days' }).valid, false);
});
