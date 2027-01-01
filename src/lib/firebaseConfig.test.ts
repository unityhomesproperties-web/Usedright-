import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveFirebaseClientConfig } from './firebaseConfig.ts';

const FALLBACK = {
  projectId: 'dev-fallback-project',
  apiKey: 'dev-fallback-api-key',
  authDomain: 'dev-fallback-project.firebaseapp.com',
  appId: '1:000:web:dev',
};

test('falls back to firebase-applet-config.json when no VITE_FIREBASE_* vars are set', () => {
  const result = resolveFirebaseClientConfig({}, FALLBACK);
  assert.equal(result.source, 'applet_config');
  assert.deepEqual(result.config, FALLBACK);
});

test('uses isolated staging VITE_FIREBASE_* configuration when all 4 core vars are present', () => {
  const result = resolveFirebaseClientConfig(
    {
      VITE_FIREBASE_PROJECT_ID: 'urplug-staging',
      VITE_FIREBASE_API_KEY: 'staging-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'urplug-staging.firebaseapp.com',
      VITE_FIREBASE_APP_ID: '1:123:web:staging',
      VITE_FIREBASE_STORAGE_BUCKET: 'urplug-staging.appspot.com',
    },
    FALLBACK
  );
  assert.equal(result.source, 'env');
  assert.equal(result.config.projectId, 'urplug-staging');
  assert.equal(result.config.authDomain, 'urplug-staging.firebaseapp.com');
  assert.equal(result.config.storageBucket, 'urplug-staging.appspot.com');
  assert.equal(result.config.measurementId, undefined);
});

test('fails closed on partial VITE_FIREBASE_* configuration to prevent mixed-project auth', () => {
  assert.throws(
    () =>
      resolveFirebaseClientConfig(
        {
          VITE_FIREBASE_PROJECT_ID: 'urplug-staging',
          VITE_FIREBASE_API_KEY: 'staging-key',
        },
        FALLBACK
      ),
    /Incomplete Firebase client environment configuration/i
  );
});
