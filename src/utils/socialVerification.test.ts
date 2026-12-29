import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOCIAL_VALIDATION_MESSAGES,
  SUPPORTED_SOCIAL_PLATFORMS,
  classifyLegacySocialRecord,
  evaluateApplicationSocialCompliance,
  isSafePublicSocialHref,
  normalizeSocialAccountStatus,
  normalizeSocialPlatformName,
  parseAndValidateSocialAccount,
  validateTwoDistinctSocialAccounts,
  validateVendorSocialAccountsArray,
} from './socialVerification.ts';

test('platform registry supports 6+ configurable platforms and normalizes aliases safely', () => {
  const ids = SUPPORTED_SOCIAL_PLATFORMS.map((p) => p.id);
  for (const required of ['Instagram', 'Facebook', 'TikTok', 'X', 'LinkedIn', 'YouTube']) {
    assert.ok(ids.includes(required as any), `Missing platform ${required}`);
  }
  assert.equal(normalizeSocialPlatformName('X (Twitter)'), 'X');
  assert.equal(normalizeSocialPlatformName('twitter'), 'X');
  assert.equal(normalizeSocialPlatformName('instagram'), 'Instagram');
  assert.equal(normalizeSocialPlatformName('IG'), 'Instagram');
  assert.equal(normalizeSocialPlatformName('tiktok'), 'TikTok');
  assert.equal(normalizeSocialPlatformName('UnknownSite'), null);
  assert.equal(normalizeSocialPlatformName(''), null);
});

test('accepts valid handles and direct profile URLs with safe normalization', () => {
  const igHandle = parseAndValidateSocialAccount('Instagram', '@prime_gadgets.ng');
  assert.equal(igHandle.valid, true);
  assert.equal(igHandle.platform, 'Instagram');
  assert.equal(igHandle.handle, '@prime_gadgets.ng');
  assert.equal(igHandle.normalizedUrl, 'https://www.instagram.com/prime_gadgets.ng/');

  const igUrl = parseAndValidateSocialAccount(
    'Instagram',
    'http://instagram.com/examplebusiness/?igsh=abc123'
  );
  assert.equal(igUrl.valid, true);
  assert.equal(igUrl.handle, '@examplebusiness');
  assert.equal(igUrl.normalizedUrl, 'https://instagram.com/examplebusiness/');

  const fbPage = parseAndValidateSocialAccount(
    'Facebook',
    'https://www.facebook.com/profile.php?id=10001234567890&ref=ts'
  );
  assert.equal(fbPage.valid, true);
  assert.equal(fbPage.normalizedUrl, 'https://www.facebook.com/profile.php?id=10001234567890');

  const ttHandle = parseAndValidateSocialAccount('TikTok', 'lagosdeals');
  assert.equal(ttHandle.valid, true);
  assert.equal(ttHandle.handle, '@lagosdeals');
  assert.equal(ttHandle.normalizedUrl, 'https://www.tiktok.com/@lagosdeals');

  const xUrl = parseAndValidateSocialAccount('X', 'https://twitter.com/urplug_ng');
  assert.equal(xUrl.valid, true);
  assert.equal(xUrl.handle, '@urplug_ng');
  assert.equal(xUrl.normalizedUrl, 'https://twitter.com/urplug_ng');

  const liHandle = parseAndValidateSocialAccount('LinkedIn', 'urplug-tech-ltd');
  assert.equal(liHandle.valid, true);
  assert.equal(liHandle.normalizedUrl, 'https://www.linkedin.com/company/urplug-tech-ltd');

  const ytUrl = parseAndValidateSocialAccount('YouTube', 'https://www.youtube.com/@urplugtv');
  assert.equal(ytUrl.valid, true);
  assert.equal(ytUrl.handle, '@urplugtv');
});

test('rejects mismatched hosts, unsafe schemes, SSRF payloads, IP/localhost, and reserved paths', () => {
  const mismatch = parseAndValidateSocialAccount('Instagram', 'https://www.tiktok.com/@store');
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.error, SOCIAL_VALIDATION_MESSAGES.linkHostMismatch);

  const spoofHost = parseAndValidateSocialAccount('Instagram', 'https://evil-instagram.com/store');
  assert.equal(spoofHost.valid, false);
  assert.equal(spoofHost.error, SOCIAL_VALIDATION_MESSAGES.linkHostMismatch);

  const jsScheme = parseAndValidateSocialAccount('Instagram', 'javascript:alert(1)');
  assert.equal(jsScheme.valid, false);

  const dataScheme = parseAndValidateSocialAccount('Facebook', 'data:text/html,<script>alert(1)</script>');
  assert.equal(dataScheme.valid, false);

  const loopback = parseAndValidateSocialAccount('X', 'http://127.0.0.1/admin');
  assert.equal(loopback.valid, false);

  const localhost = parseAndValidateSocialAccount('YouTube', 'http://localhost:8080/@channel');
  assert.equal(localhost.valid, false);

  const creds = parseAndValidateSocialAccount('Instagram', 'https://user:pass@instagram.com/store');
  assert.equal(creds.valid, false);

  const homepageOnly = parseAndValidateSocialAccount('Instagram', 'https://www.instagram.com/');
  assert.equal(homepageOnly.valid, false);
  assert.equal(homepageOnly.error, SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl);

  const loginPage = parseAndValidateSocialAccount('Instagram', 'https://www.instagram.com/accounts/login/');
  assert.equal(loginPage.valid, false);

  assert.equal(isSafePublicSocialHref('javascript:alert(1)'), false);
  assert.equal(isSafePublicSocialHref('http://127.0.0.1/test'), false);
  assert.equal(isSafePublicSocialHref('https://www.instagram.com/urplug/'), true);
});

test('validateTwoDistinctSocialAccounts enforces exact messages and rejects duplicates', () => {
  // Missing both platforms & values
  const empty = validateTwoDistinctSocialAccounts({ platform: '', value: '' }, { platform: '', value: '' });
  assert.equal(empty.valid, false);
  assert.equal(empty.fieldErrors.platform1, SOCIAL_VALIDATION_MESSAGES.selectPlatform);
  assert.equal(empty.fieldErrors.value1, SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl);
  assert.equal(empty.fieldErrors.platform2, SOCIAL_VALIDATION_MESSAGES.selectPlatform);
  assert.equal(empty.fieldErrors.value2, SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl);

  // Duplicate Instagram + Instagram
  const sameIg = validateTwoDistinctSocialAccounts(
    { platform: 'Instagram', value: '@store_one' },
    { platform: 'Instagram', value: '@store_two' }
  );
  assert.equal(sameIg.valid, false);
  assert.equal(sameIg.formError, SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms);
  assert.equal(sameIg.fieldErrors.platform2, SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms);

  // Duplicate X + X (Twitter) alias collision
  const sameXAlias = validateTwoDistinctSocialAccounts(
    { platform: 'X', value: '@store_one' },
    { platform: 'X (Twitter)', value: '@store_two' }
  );
  assert.equal(sameXAlias.valid, false);
  assert.equal(sameXAlias.formError, SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms);

  // Valid two different platforms (mixed handle + URL)
  const valid = validateTwoDistinctSocialAccounts(
    { platform: 'Instagram', value: '@store_one' },
    { platform: 'Facebook', value: 'https://www.facebook.com/storeone' }
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.accounts?.length, 2);
  assert.equal(valid.accounts?.[0].verificationStatus, 'pending');
  assert.equal(valid.accounts?.[1].verificationStatus, 'pending');
  assert.ok(valid.accounts?.[0].submittedAt);

  // Array validator rejects 0, 1, and duplicate entries
  assert.equal(validateVendorSocialAccountsArray([]).valid, false);
  assert.equal(validateVendorSocialAccountsArray([{ platform: 'Instagram', value: '@only_one' }]).valid, false);
  assert.equal(
    validateVendorSocialAccountsArray([
      { platform: 'Instagram', value: '@store_a' },
      { platform: 'Instagram', value: '@store_b' },
    ]).valid,
    false
  );
  assert.equal(
    validateVendorSocialAccountsArray([
      { platform: 'Instagram', value: '@store_a' },
      { platform: 'TikTok', value: '@store_a' },
    ]).valid,
    true
  );
});

test('approval gate blocks until 2 distinct platforms are individually verified', () => {
  assert.equal(normalizeSocialAccountStatus('flagged'), 'unable_to_verify');
  assert.equal(normalizeSocialAccountStatus('rejected'), 'unable_to_verify');
  assert.equal(normalizeSocialAccountStatus('verified'), 'verified');
  assert.equal(normalizeSocialAccountStatus(undefined, true), 'verified');
  assert.equal(normalizeSocialAccountStatus('pending'), 'pending');

  const none = evaluateApplicationSocialCompliance([]);
  assert.equal(none.canApprove, false);

  const oneVerified = evaluateApplicationSocialCompliance([
    { platform: 'Instagram', url: 'https://www.instagram.com/a/', verificationStatus: 'verified' },
  ]);
  assert.equal(oneVerified.canApprove, false);

  const oneOfTwoVerified = evaluateApplicationSocialCompliance([
    { platform: 'Instagram', url: 'https://www.instagram.com/a/', verificationStatus: 'verified' },
    { platform: 'Facebook', url: 'https://www.facebook.com/a', verificationStatus: 'pending' },
  ]);
  assert.equal(oneOfTwoVerified.canApprove, false);
  assert.equal(oneOfTwoVerified.verifiedDistinctCount, 1);

  const oneUnable = evaluateApplicationSocialCompliance([
    { platform: 'Instagram', url: 'https://www.instagram.com/a/', verificationStatus: 'verified' },
    { platform: 'Facebook', url: 'https://www.facebook.com/a', verificationStatus: 'unable_to_verify' },
  ]);
  assert.equal(oneUnable.canApprove, false);
  assert.equal(oneUnable.unableToVerifyCount, 1);

  const twoSamePlatformVerified = evaluateApplicationSocialCompliance([
    { platform: 'Instagram', url: 'https://www.instagram.com/a/', verificationStatus: 'verified' },
    { platform: 'Instagram', url: 'https://www.instagram.com/b/', verificationStatus: 'verified' },
  ]);
  assert.equal(twoSamePlatformVerified.canApprove, false);

  const bothVerified = evaluateApplicationSocialCompliance([
    { platform: 'Instagram', url: 'https://www.instagram.com/a/', verificationStatus: 'verified' },
    { platform: 'TikTok', url: 'https://www.tiktok.com/@a', verificationStatus: 'verified' },
  ]);
  assert.equal(bothVerified.canApprove, true);
  assert.equal(bothVerified.verifiedDistinctCount, 2);
  assert.equal(bothVerified.blockerReason, null);
});

test('legacy social record classifier categorizes records without modifying data', () => {
  assert.equal(classifyLegacySocialRecord([], '', '').category, 'legacy_no_accounts');
  assert.equal(
    classifyLegacySocialRecord([{ platform: 'Instagram', url: 'https://instagram.com/one' }]).category,
    'legacy_single_account'
  );
  assert.equal(
    classifyLegacySocialRecord([], '@ig_one', '@ig_two').category,
    'legacy_duplicate_platform'
  );
  assert.equal(
    classifyLegacySocialRecord([
      { platform: 'Instagram', url: 'https://instagram.com/one' },
      { platform: 'Facebook', url: 'https://facebook.com/one' },
    ]).category,
    'compliant_two_distinct'
  );
});
