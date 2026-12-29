import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveBachsRestBaseUrl } from './bachsClient.ts';
import { getOtpHmacSecret, isDemoModeAllowed } from './environment.ts';
import { encryptDeliveryPin } from './pinCrypto.ts';
import { encryptImeiOrSerial } from './imeiCrypto.ts';
import { sendTransactionalSms } from './notifications/emailSmsProvider.ts';
import { runStagingPreflight } from '../../scripts/stagingPreflight.ts';

function withTempEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    const next = overrides[key];
    if (next === undefined) delete process.env[key];
    else process.env[key] = next;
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

test('resolveBachsRestBaseUrl matches @bachs/sdk v2.0.0 sandbox-api.bachs.io and api.bachs.io', () => {
  withTempEnv(
    {
      APP_ENV: 'staging',
      ALLOW_DEMO_MODE: 'false',
      BACHS_API_KEY: 'sk_sandbox_test_key_0000000000000000',
      BACHS_API_BASE_URL: undefined,
    },
    () => {
      assert.equal(resolveBachsRestBaseUrl(), 'https://sandbox-api.bachs.io');
    }
  );

  withTempEnv(
    {
      APP_ENV: 'production',
      ALLOW_DEMO_MODE: 'false',
      BACHS_API_KEY: 'sk_live_test_key_000000000000000000',
      BACHS_API_BASE_URL: undefined,
    },
    () => {
      assert.equal(resolveBachsRestBaseUrl(), 'https://api.bachs.io');
    }
  );
});

test('production environment fails closed on demo mode and missing critical secrets', () => {
  withTempEnv(
    {
      APP_ENV: 'production',
      NODE_ENV: 'production',
      ALLOW_DEMO_MODE: 'true',
      OTP_HMAC_SECRET: undefined,
      DELIVERY_PIN_ENCRYPTION_SECRET: undefined,
      IMEI_ENCRYPTION_SECRET: undefined,
      NIN_ENCRYPTION_SECRET: undefined,
      AUTH_SECRET: undefined,
    },
    () => {
      assert.equal(isDemoModeAllowed(), false);
      assert.throws(() => getOtpHmacSecret(), /OTP_HMAC_SECRET/);
      assert.throws(() => encryptDeliveryPin('ord-1', '123456'), /DELIVERY_PIN_ENCRYPTION_SECRET/);
      assert.throws(() => encryptImeiOrSerial('351234567890123'), /IMEI_ENCRYPTION_SECRET/);
    }
  );
});

test('sendTransactionalSms does not retry on AbortError timeout to avoid duplicate SMS', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  };
  try {
    const savedKey = process.env.TERMII_API_KEY;
    process.env.TERMII_API_KEY = 'synthetic-termii-test-key';
    try {
      const result = await sendTransactionalSms({
        toPhone: '08031234567',
        text: 'Test message',
        maxAttempts: 3,
      });
      assert.equal(result.ok, false);
      assert.equal(result.deliveryState, 'failed');
      assert.equal(calls, 1, 'AbortError timeout must not trigger blind SMS retry');
    } finally {
      if (savedKey === undefined) delete process.env.TERMII_API_KEY;
      else process.env.TERMII_API_KEY = savedKey;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('stagingPreflight flags missing/weak vars and never leaks secret values into report JSON', () => {
  const syntheticSecret = 'SUPER_SECRET_SYNTHETIC_VALUE_NEVER_PRINT_987654321';
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'urplug-dist-check-'));
  try {
    fs.writeFileSync(path.join(tmpDist, 'index.js'), 'console.log("clean frontend");', 'utf8');
    const report = runStagingPreflight({
      mode: 'staging',
      distDir: tmpDist,
      env: {
        NODE_ENV: 'staging',
        APP_ENV: 'staging',
        ALLOW_DEMO_MODE: 'true',
        OTP_HMAC_SECRET: 'short-weak',
        BACHS_API_KEY: syntheticSecret,
        RESEND_API_KEY: syntheticSecret,
      },
    });
    const serialized = JSON.stringify(report);
    assert.equal(serialized.includes(syntheticSecret), false);
    assert.equal(serialized.includes('short-weak'), false);
    assert.equal(report.passed, false);
    assert.ok(report.blockerCount > 0);
    const otpItem = report.checks.find((c) => c.name === 'OTP_HMAC_SECRET');
    assert.equal(otpItem?.status, 'invalid');
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
