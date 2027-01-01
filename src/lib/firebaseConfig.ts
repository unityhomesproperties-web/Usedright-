export interface FirebaseClientConfigLike {
  projectId: string;
  apiKey: string;
  authDomain: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

export interface FirebaseClientEnvLike {
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_MEASUREMENT_ID?: string;
}

function clean(value: string | undefined): string {
  return String(value || '').trim();
}

/**
 * Resolves the Firebase Web SDK configuration safely across environments.
 * - Uses VITE_FIREBASE_* when all 4 core fields are provided (enables isolated staging/prod Firebase projects).
 * - Fails closed if only a subset of core VITE_FIREBASE_* fields are set, preventing mixed-project auth bugs.
 * - Falls back to bundled firebase-applet-config.json when no VITE_FIREBASE_* core fields are supplied.
 */
export function resolveFirebaseClientConfig(
  env: FirebaseClientEnvLike,
  fallback: FirebaseClientConfigLike
): { config: FirebaseClientConfigLike; source: 'env' | 'applet_config' } {
  const projectId = clean(env.VITE_FIREBASE_PROJECT_ID);
  const apiKey = clean(env.VITE_FIREBASE_API_KEY);
  const authDomain = clean(env.VITE_FIREBASE_AUTH_DOMAIN);
  const appId = clean(env.VITE_FIREBASE_APP_ID);

  const coreValues = [
    ['VITE_FIREBASE_PROJECT_ID', projectId],
    ['VITE_FIREBASE_API_KEY', apiKey],
    ['VITE_FIREBASE_AUTH_DOMAIN', authDomain],
    ['VITE_FIREBASE_APP_ID', appId],
  ] as const;

  const providedCount = coreValues.filter(([, value]) => Boolean(value)).length;

  if (providedCount === 0) {
    return { config: fallback, source: 'applet_config' };
  }

  if (providedCount < coreValues.length) {
    const missing = coreValues.filter(([, value]) => !value).map(([name]) => name);
    throw new Error(
      `Incomplete Firebase client environment configuration. Missing: ${missing.join(', ')}. ` +
        'Set all four core VITE_FIREBASE_* variables or leave all four unset.'
    );
  }

  const storageBucket = clean(env.VITE_FIREBASE_STORAGE_BUCKET);
  const messagingSenderId = clean(env.VITE_FIREBASE_MESSAGING_SENDER_ID);
  const measurementId = clean(env.VITE_FIREBASE_MEASUREMENT_ID);

  return {
    source: 'env',
    config: {
      projectId,
      apiKey,
      authDomain,
      appId,
      ...(storageBucket ? { storageBucket } : {}),
      ...(messagingSenderId ? { messagingSenderId } : {}),
      ...(measurementId ? { measurementId } : {}),
    },
  };
}
