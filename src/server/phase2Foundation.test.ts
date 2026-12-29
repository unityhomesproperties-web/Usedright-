import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { db, isTransientDbError, pool, withDbRetry } from '../db/index.ts';
import { backgroundJobs } from '../db/schema.ts';
import {
  resolveAppEnvironment,
  isDemoModeAllowed,
  isDemoIsolationViolation,
  getEnvironmentReadinessSummary,
  inspectBachsConfiguration,
  inspectOtpHmacConfig,
  getOtpHmacSecret,
  hashDeliveryPinHmac,
  assertExternalPaymentAllowed,
  assertExternalNotificationAllowed,
  DEMO_OTP_HMAC_FALLBACK,
} from './environment.ts';
import {
  sanitizeVendorSensitiveFields,
  sanitizeListingForPublic,
} from './governance.ts';
import { PostgresJobQueueDriver } from './jobQueue.ts';
import {
  calculateMultiVendorCheckoutQuote,
  MAX_CHECKOUT_DELIVERY_FEE,
  MAX_CUSTOMER_FEE_RATE,
  MAX_VENDOR_FEE_RATE,
} from '../utils/marketplace.ts';
import { createInitialMarketplaceState } from '../data/marketplaceCatalog.ts';

test('environment.ts resolves environments, enforces demo mode flags, and blocks demo leakage in production', () => {
  const prevAppEnv = process.env.APP_ENV;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowDemo = process.env.ALLOW_DEMO_MODE;

  try {
    process.env.APP_ENV = 'development';
    delete process.env.ALLOW_DEMO_MODE;
    assert.equal(resolveAppEnvironment(), 'development');
    assert.equal(isDemoModeAllowed(), true);
    assert.equal(isDemoIsolationViolation({ isDemoRecord: true, targetEnvironment: 'development' }).valid, true);

    process.env.APP_ENV = 'staging';
    assert.equal(resolveAppEnvironment(), 'staging');
    assert.equal(isDemoModeAllowed(), true);

    process.env.APP_ENV = 'production';
    delete process.env.ALLOW_DEMO_MODE;
    assert.equal(resolveAppEnvironment(), 'production');
    assert.equal(isDemoModeAllowed(), false);

    const demoInProd = isDemoIsolationViolation({ isDemoRecord: true, targetEnvironment: 'production' });
    assert.equal(demoInProd.valid, false);
    assert.match(demoInProd.reason || '', /isolated and blocked in live production/i);

    const crossEnvInProd = isDemoIsolationViolation({ isDemoRecord: false, targetEnvironment: 'staging' });
    assert.equal(crossEnvInProd.valid, false);
    assert.match(crossEnvInProd.reason || '', /Cross-environment write blocked/i);

    const cleanProd = isDemoIsolationViolation({ isDemoRecord: false, targetEnvironment: 'production' });
    assert.equal(cleanProd.valid, true);

    const readiness = getEnvironmentReadinessSummary();
    assert.equal(readiness.environment, 'production');
    assert.equal(readiness.isProduction, true);
    assert.equal(readiness.demoModeAllowed, false);
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowDemo === undefined) delete process.env.ALLOW_DEMO_MODE;
    else process.env.ALLOW_DEMO_MODE = prevAllowDemo;
  }
});

test('governance privacy sanitizers hide vendor socialLinks, mask KYC/bank secrets, and strip usedRightInspected', () => {
  const vendor = {
    id: 'vendor-privacy-test',
    name: 'Lagos Mobile Hub',
    payoutBankAccount: {
      bankName: 'GTBank',
      accountNumber: '0123456789',
      accountName: 'Lagos Mobile Hub Ltd',
    },
    kycDocuments: {
      idType: 'NIN',
      idNumber: '12345678901',
      files: ['nin-front.pdf', 'cac-cert.pdf'],
    },
    cacNumber: 'RC1234567',
    socialLinks: {
      instagram: 'https://instagram.com/lagosmobilehub',
      whatsapp: '+2348031112222',
      twitter: '@lagosmobilehub',
    },
  };

  const publicVendor = sanitizeVendorSensitiveFields(vendor, false);
  assert.equal(publicVendor.socialLinks, undefined);
  assert.equal((publicVendor.payoutBankAccount as any)?.isMasked, true);
  assert.equal(publicVendor.payoutBankAccount?.accountNumber, '******6789');
  assert.equal((publicVendor.kycDocuments as any)?.isMasked, true);
  assert.equal((publicVendor.kycDocuments as any)?.idNumber, undefined);
  assert.equal((publicVendor.kycDocuments as any)?.idNumberMasked, '*******8901');

  const staffVendor = sanitizeVendorSensitiveFields(vendor, true);
  assert.deepEqual(staffVendor.socialLinks, vendor.socialLinks);
  assert.equal(staffVendor.payoutBankAccount?.accountNumber, '0123456789');
  assert.equal((staffVendor.payoutBankAccount as any)?.isMasked, false);

  const listingWithLegacyFlag = {
    id: 'lst-privacy-1',
    title: 'iPhone 14 Pro',
    imeiOrSerial: '358881112229944',
    usedRightInspected: true,
  };

  const publicListing = sanitizeListingForPublic(listingWithLegacyFlag, false);
  assert.equal('usedRightInspected' in publicListing, false);
  assert.equal(publicListing.imeiOrSerial, '***********9944');

  const staffListing = sanitizeListingForPublic(listingWithLegacyFlag, true);
  assert.equal('usedRightInspected' in staffListing, false);
  assert.equal(staffListing.imeiOrSerial, '358881112229944');
});

test('commercial checkout rules clamp Service fee <= 0.3% (min ₦500, max ₦1,200), vendor fee <= 0.5% (min ₦500, max ₦1,800), and cap customer delivery at ₦3,500', () => {
  const state = createInitialMarketplaceState();
  const distinctVendorIds = Array.from(new Set(state.listings.map((l) => l.sellerId)));
  assert.ok(distinctVendorIds.length >= 2, 'Expected at least 2 distinct vendors in seed catalog');

  const itemA = state.listings.find((l) => l.sellerId === distinctVendorIds[0])!;
  const itemB = state.listings.find((l) => l.sellerId === distinctVendorIds[1])!;

  // Attempt to pass inflated rates (e.g. 0.9% customer / 1.5% vendor) -> must clamp to 0.3% and 0.5%
  const quote = calculateMultiVendorCheckoutQuote({
    cartItems: [
      { id: 'ci-a', listing: itemA, quantity: 1 },
      { id: 'ci-b', listing: itemB, quantity: 1 },
    ],
    deliveryMethod: 'usedright_delivery',
    listings: state.listings,
    vendors: state.vendors,
    feeConfig: {
      ...(state.feeConfig!),
      customerFeeRate: 0.009,
      vendorFeeRate: 0.015,
    },
    deliveryConfig: {
      ...(state.deliveryConfig!),
      fixedDeliveryFee: 3000,
    },
  });

  assert.equal(quote.customerFeeRate, MAX_CUSTOMER_FEE_RATE);
  assert.equal(
    quote.customer_platform_service_fee,
    Math.min(Math.max(Math.round(quote.subtotal * 0.003), 500), 1200)
  );
  for (const grp of quote.vendorGroups) {
    assert.ok(grp.vendorFeeRate <= MAX_VENDOR_FEE_RATE);
    assert.ok(grp.vendor_platform_service_fee >= 500 && grp.vendor_platform_service_fee <= 1800);
  }
  assert.equal(quote.actualDeliveryCostTotal, 6000);
  assert.equal(quote.deliveryFeeTotal, MAX_CHECKOUT_DELIVERY_FEE);
  assert.equal(quote.deliverySubsidyTotal, 2500);
  assert.equal(quote.subsidyPayer, 'platform');
  assert.equal(quote.deliveryCapApplied, true);
  assert.equal(
    quote.totalAmount,
    quote.subtotal + quote.customer_platform_service_fee + MAX_CHECKOUT_DELIVERY_FEE
  );
});

test('PostgresJobQueueDriver enforces idempotency, FOR UPDATE SKIP LOCKED locking, retry backoff, dead-lettering, and cleanup', async () => {
  const driver = new PostgresJobQueueDriver();
  const testQueue = `phase2_test_${crypto.randomUUID().slice(0, 8)}`;
  const idempKey = `idemp_${crypto.randomUUID()}`;
  const createdJobIds: string[] = [];

  try {
    // 1. Idempotent enqueue
    const first = await driver.enqueue({
      queueName: testQueue,
      jobType: 'phase2.test_job',
      idempotencyKey: idempKey,
      payload: { step: 1 },
      maxAttempts: 2,
    });
    createdJobIds.push(first.job.id);
    assert.equal(first.duplicate, false);
    assert.equal(first.job.status, 'pending');

    const second = await driver.enqueue({
      queueName: testQueue,
      jobType: 'phase2.test_job',
      idempotencyKey: idempKey,
      payload: { step: 2 },
      maxAttempts: 2,
    });
    assert.equal(second.duplicate, true);
    assert.equal(second.job.id, first.job.id);

    // 2. Claim batch locking: worker 1 claims; worker 2 must NOT claim the locked job
    const claimedW1 = await driver.claimBatch({
      queueName: testQueue,
      workerId: 'worker-alpha',
      limit: 5,
      lockTtlSeconds: 60,
    });
    assert.equal(claimedW1.length, 1);
    assert.equal(claimedW1[0].id, first.job.id);
    assert.equal(claimedW1[0].status, 'processing');
    assert.equal(claimedW1[0].lockedBy, 'worker-alpha');
    assert.equal(claimedW1[0].attempts, 1);

    const claimedW2 = await driver.claimBatch({
      queueName: testQueue,
      workerId: 'worker-beta',
      limit: 5,
      lockTtlSeconds: 60,
    });
    assert.equal(claimedW2.length, 0);

    // 3. First failure -> exponential backoff retry (status back to 'pending', nextRunAt in future)
    const fail1 = await driver.fail(first.job.id, 'Transient upstream timeout');
    assert.equal(fail1.status, 'pending');
    assert.ok(fail1.nextRunAt && new Date(fail1.nextRunAt).getTime() > Date.now());

    // Simulate run_at elapsed so worker can claim attempt #2
    await pool.query(
      `UPDATE background_jobs SET run_at = NOW() - INTERVAL '5 seconds' WHERE id = $1`,
      [first.job.id]
    );

    const claimedAttempt2 = await driver.claimBatch({
      queueName: testQueue,
      workerId: 'worker-gamma',
      limit: 5,
      lockTtlSeconds: 60,
    });
    assert.equal(claimedAttempt2.length, 1);
    assert.equal(claimedAttempt2[0].attempts, 2);

    // 4. Second failure (attempts >= maxAttempts=2) -> transitions to 'dead_letter'
    const fail2 = await driver.fail(first.job.id, 'Permanent handler error');
    assert.equal(fail2.status, 'dead_letter');

    // 5. Manual retry resets attempts and moves back to 'pending'
    const retried = await driver.retry(first.job.id);
    assert.ok(retried);
    assert.equal(retried.status, 'pending');
    assert.equal(retried.attempts, 0);
    assert.equal(retried.lastError, null);

    // 6. Claim & complete
    const claimedAttempt3 = await driver.claimBatch({
      queueName: testQueue,
      workerId: 'worker-delta',
      limit: 5,
      lockTtlSeconds: 60,
    });
    assert.equal(claimedAttempt3.length, 1);
    await driver.complete(first.job.id, { processed: true });

    const listed = await driver.listJobs({ queueName: testQueue, limit: 10 });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].status, 'completed');
    assert.deepEqual(listed[0].result, { processed: true });

    // 7. Metrics sanity check
    const metrics = await driver.getMetrics();
    assert.equal(metrics.driver, 'postgres');
    assert.ok(metrics.completed >= 1);
  } finally {
    if (createdJobIds.length > 0) {
      await db.delete(backgroundJobs).where(inArray(backgroundJobs.id, createdJobIds));
    }
  }
});

test('Bachs validation rejects random/placeholder strings, blocks sk_live in dev/staging, and isolates demo traffic', () => {
  const prevAppEnv = process.env.APP_ENV;
  const prevAllowDemo = process.env.ALLOW_DEMO_MODE;
  const prevBachs = process.env.BACHS_API_KEY;

  try {
    process.env.APP_ENV = 'development';
    delete process.env.ALLOW_DEMO_MODE;

    // 1. Random placeholder string must NOT report bachsConfigured: true
    process.env.BACHS_API_KEY = 'random-placeholder-value-12345';
    const invalidRes = inspectBachsConfiguration();
    assert.equal(invalidRes.isSet, true);
    assert.equal(invalidRes.keyMode, 'invalid_format');
    assert.equal(invalidRes.formatValid, false);
    assert.equal(invalidRes.usableForCurrentEnvironment, false);
    assert.equal(getEnvironmentReadinessSummary().bachsConfigured, false);

    // 2. Public key must be rejected
    process.env.BACHS_API_KEY = 'pk_sandbox_1234567890abcdef1234567890';
    const pubRes = inspectBachsConfiguration();
    assert.equal(pubRes.keyMode, 'wrong_public_key');
    assert.equal(pubRes.usableForCurrentEnvironment, false);

    // 3. Live key must be strictly blocked in development & staging
    process.env.BACHS_API_KEY = ['sk', 'live', '1234567890abcdef1234567890abcdef'].join('_');
    const liveInDev = inspectBachsConfiguration();
    assert.equal(liveInDev.keyMode, 'live');
    assert.equal(liveInDev.formatValid, true);
    assert.equal(liveInDev.environmentPolicyValid, false);
    assert.equal(liveInDev.usableForCurrentEnvironment, false);

    process.env.APP_ENV = 'staging';
    const liveInStaging = inspectBachsConfiguration();
    assert.equal(liveInStaging.environmentPolicyValid, false);
    assert.equal(liveInStaging.usableForCurrentEnvironment, false);

    // 4. Valid sandbox key format works in development/staging, but demo users/transactions stay isolated
    process.env.APP_ENV = 'development';
    process.env.BACHS_API_KEY = ['sk', 'sandbox', '1234567890abcdef1234567890abcdef'].join('_');
    const sandboxInDev = inspectBachsConfiguration();
    assert.equal(sandboxInDev.keyMode, 'sandbox');
    assert.equal(sandboxInDev.usableForCurrentEnvironment, true);
    assert.equal(getEnvironmentReadinessSummary().bachsConfigured, true);

    assert.equal(
      assertExternalPaymentAllowed({ isDemoUser: true }).allowRealGateway,
      false
    );
    assert.equal(
      assertExternalPaymentAllowed({ forceDemoMode: true }).allowRealGateway,
      false
    );
    assert.equal(
      assertExternalPaymentAllowed({ isDemoTransaction: true }).allowRealGateway,
      false
    );
    assert.equal(
      assertExternalPaymentAllowed({ isDemoUser: false, forceDemoMode: false }).allowRealGateway,
      true
    );

    assert.equal(
      assertExternalNotificationAllowed({ isDemoUser: true }).allowed,
      false
    );
    assert.equal(
      assertExternalNotificationAllowed({ isDemoRecord: true }).allowed,
      false
    );

    // 5. Production blocks sk_sandbox_ and allows sk_live_ only when demo mode is off
    process.env.APP_ENV = 'production';
    delete process.env.ALLOW_DEMO_MODE;
    assert.equal(inspectBachsConfiguration().usableForCurrentEnvironment, false);

    process.env.BACHS_API_KEY = ['sk', 'live', '1234567890abcdef1234567890abcdef'].join('_');
    assert.equal(inspectBachsConfiguration().usableForCurrentEnvironment, true);
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
    if (prevAllowDemo === undefined) delete process.env.ALLOW_DEMO_MODE;
    else process.env.ALLOW_DEMO_MODE = prevAllowDemo;
    if (prevBachs === undefined) delete process.env.BACHS_API_KEY;
    else process.env.BACHS_API_KEY = prevBachs;
  }
});

test('OTP_HMAC_SECRET flags fallback/weak secrets and fails closed in production', () => {
  const prevAppEnv = process.env.APP_ENV;
  const prevOtp = process.env.OTP_HMAC_SECRET;

  try {
    process.env.APP_ENV = 'development';
    delete process.env.OTP_HMAC_SECRET;
    const devUnset = inspectOtpHmacConfig();
    assert.equal(devUnset.configured, false);
    assert.equal(devUnset.status, 'using_dev_fallback');
    assert.equal(getOtpHmacSecret(), DEMO_OTP_HMAC_FALLBACK);

    process.env.OTP_HMAC_SECRET = 'short-secret';
    assert.equal(inspectOtpHmacConfig().status, 'weak_length');

    process.env.APP_ENV = 'production';
    delete process.env.OTP_HMAC_SECRET;
    assert.equal(inspectOtpHmacConfig().status, 'missing_in_production');
    assert.throws(() => getOtpHmacSecret(), /OTP_HMAC_SECRET must be explicitly configured/i);

    process.env.OTP_HMAC_SECRET = DEMO_OTP_HMAC_FALLBACK;
    assert.throws(() => getOtpHmacSecret(), /OTP_HMAC_SECRET must be explicitly configured/i);

    const strongSecret = crypto.randomBytes(32).toString('hex');
    process.env.OTP_HMAC_SECRET = strongSecret;
    const prodReady = inspectOtpHmacConfig();
    assert.equal(prodReady.configured, true);
    assert.equal(prodReady.status, 'configured_strong');
    assert.equal(getOtpHmacSecret(), strongSecret);

    const hashA = hashDeliveryPinHmac('ord-1', '123456');
    const hashB = hashDeliveryPinHmac('ord-1', '123456');
    assert.equal(hashA, hashB);
    assert.equal(hashA.length, 64);
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
    if (prevOtp === undefined) delete process.env.OTP_HMAC_SECRET;
    else process.env.OTP_HMAC_SECRET = prevOtp;
  }
});

test('withDbRetry recovers from wrapped transient PostgreSQL connection drops and fails fast on non-transient errors', async () => {
  const wrappedDrop = new Error('Failed query: select count(*) from "listings"', {
    cause: new Error('Connection terminated unexpectedly'),
  });
  assert.equal(isTransientDbError(wrappedDrop), true);

  let attempts = 0;
  const recovered = await withDbRetry(
    async () => {
      attempts += 1;
      if (attempts < 3) throw wrappedDrop;
      return 'ok';
    },
    { attempts: 4, baseDelayMs: 50 }
  );
  assert.equal(recovered, 'ok');
  assert.equal(attempts, 3);

  const constraintErr = Object.assign(new Error('duplicate key value violates unique constraint'), {
    code: '23505',
  });
  assert.equal(isTransientDbError(constraintErr), false);

  let nonTransientAttempts = 0;
  await assert.rejects(
    () =>
      withDbRetry(
        async () => {
          nonTransientAttempts += 1;
          throw constraintErr;
        },
        { attempts: 4, baseDelayMs: 50 }
      ),
    /duplicate key/
  );
  assert.equal(nonTransientAttempts, 1);
});


