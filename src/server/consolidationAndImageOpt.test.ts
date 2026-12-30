import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMountedCarouselSlideIndices,
  resolveOptimizedLocalImage,
} from '../utils/imageOptimization.ts';
import {
  inspectNotificationProviders,
  isEmailProviderConfigured,
  isSmsProviderConfigured,
  sendTransactionalEmail,
  sendTransactionalSms,
} from '../server/notifications/emailSmsProvider.ts';
import {
  inspectUploadStorageConfig,
  resolveObjectStorageConfig,
} from '../server/fileStorage.ts';
import {
  inspectAntivirusConfig,
  scanBufferForMalware,
} from '../server/antivirusScanner.ts';

function withTempEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('resolveOptimizedLocalImage returns responsive WebP srcSet for hero slides and category tiles', () => {
  const hero = resolveOptimizedLocalImage(
    '/assets/aistudio/BB161958-5E68-4A50-8B78-22220F1FCA58_8d9d8eb6.jpeg'
  );
  assert.ok(hero?.webpSrcSet.includes('hero-preorder-600w.webp 600w'));
  assert.ok(hero?.webpSrcSet.includes('hero-preorder-960w.webp 960w'));

  const cat = resolveOptimizedLocalImage('/assets/aistudio/IMG_2197_e7dddc99.jpeg');
  assert.ok(cat?.webpSrcSet.includes('IMG_2197_e7dddc99-420w.webp'));

  assert.equal(resolveOptimizedLocalImage('/assets/unknown-photo.jpg'), null);
});

test('getMountedCarouselSlideIndices mounts only active slide initially, then preloads next slide only', () => {
  const initial = getMountedCarouselSlideIndices({
    totalSlides: 3,
    activeIndex: 0,
    preloadNext: false,
  });
  assert.deepEqual(Array.from(initial), [0]);

  const afterIdle = getMountedCarouselSlideIndices({
    totalSlides: 3,
    activeIndex: 0,
    preloadNext: true,
    previouslyMounted: initial,
  });
  assert.deepEqual(Array.from(afterIdle).sort(), [0, 1]);

  const onSlide2 = getMountedCarouselSlideIndices({
    totalSlides: 3,
    activeIndex: 1,
    preloadNext: true,
    previouslyMounted: afterIdle,
  });
  assert.deepEqual(Array.from(onSlide2).sort(), [0, 1, 2]);
});

test('Email & SMS providers ignore removed SendGrid/Twilio env vars and standardize on Resend & Termii', async () => {
  const saved: Record<string, string | undefined> = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    TERMII_API_KEY: process.env.TERMII_API_KEY,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
  };
  delete process.env.RESEND_API_KEY;
  delete process.env.TERMII_API_KEY;
  process.env.SENDGRID_API_KEY = 'SG.deprecated-should-be-ignored';
  process.env.TWILIO_ACCOUNT_SID = 'ACdeprecated';
  process.env.TWILIO_AUTH_TOKEN = 'deprecated-token';
  process.env.TWILIO_FROM_NUMBER = '+15550000000';

  try {
    assert.equal(isEmailProviderConfigured(), false);
    assert.equal(isSmsProviderConfigured(), false);
    const status = inspectNotificationProviders();
    assert.equal(status.email.activeProvider, 'none');
    assert.equal(status.sms.activeProvider, 'none');

    const mail = await sendTransactionalEmail({
      toEmail: 'buyer@example.com',
      subject: 'Test',
      text: 'Hello',
    });
    assert.equal(mail.deliveryState, 'unconfigured');
    assert.equal(mail.provider, 'none');

    const sms = await sendTransactionalSms({
      toPhone: '08031234567',
      text: 'Test OTP',
    });
    assert.equal(sms.deliveryState, 'unconfigured');
    assert.equal(sms.provider, 'none');
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('Object storage ignores removed S3/GCS vars and requires Cloudflare R2 credentials', () => {
  withTempEnv(
    {
      R2_BUCKET: undefined,
      R2_ENDPOINT: undefined,
      R2_ACCESS_KEY_ID: undefined,
      R2_SECRET_ACCESS_KEY: undefined,
      S3_BUCKET: 'legacy-s3-bucket',
      GCS_BUCKET: 'legacy-gcs-bucket',
      URPLUG_UPLOADS_DIR: undefined,
    },
    () => {
      const cfg = resolveObjectStorageConfig();
      assert.equal(cfg.enabled, false);
      assert.equal(cfg.providerName, 'none');
      assert.equal(inspectUploadStorageConfig().provider, 'local_ephemeral_tmp');
    }
  );

  withTempEnv(
    {
      R2_BUCKET: 'urplug-r2-prod',
      R2_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
      R2_ACCESS_KEY_ID: 'r2-access-key',
      R2_SECRET_ACCESS_KEY: 'r2-secret-key',
    },
    () => {
      const cfg = resolveObjectStorageConfig();
      assert.equal(cfg.enabled, true);
      assert.equal(cfg.providerName, 'r2');
      assert.equal(cfg.region, 'auto');
      assert.equal(inspectUploadStorageConfig().provider, 'r2_object_storage');
    }
  );
});

test('Antivirus ignores removed AV_SCAN_ENDPOINT and stays fail-closed without CLAMAV_HOST', async () => {
  const savedHost = process.env.CLAMAV_HOST;
  const savedHttp = process.env.AV_SCAN_ENDPOINT;
  delete process.env.CLAMAV_HOST;
  process.env.AV_SCAN_ENDPOINT = 'https://deprecated-av.example.com/scan';
  try {
    assert.equal(inspectAntivirusConfig().configured, false);
    assert.equal(inspectAntivirusConfig().provider, 'none');
    const scan = await scanBufferForMalware({
      buffer: Buffer.from('test-payload'),
      fileName: 'test.png',
      mimeType: 'image/png',
    });
    assert.equal(scan.status, 'unscanned');
    assert.equal(scan.provider, 'none');
  } finally {
    if (savedHost === undefined) delete process.env.CLAMAV_HOST;
    else process.env.CLAMAV_HOST = savedHost;
    if (savedHttp === undefined) delete process.env.AV_SCAN_ENDPOINT;
    else process.env.AV_SCAN_ENDPOINT = savedHttp;
  }
});
