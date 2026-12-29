import fs from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface FirebaseAdminConfigStatus {
  projectId: string | null;
  credentialMode: 'service_account_env' | 'application_default' | 'unconfigured';
  serviceAccountConfigured: boolean;
  appletConfigPresent: boolean;
}

function readAppletProjectId(): string | null {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    return String(parsed?.projectId || '').trim() || null;
  } catch {
    return null;
  }
}

export function inspectFirebaseAdminConfig(): FirebaseAdminConfigStatus {
  const envProjectId = String(process.env.FIREBASE_PROJECT_ID || '').trim() || null;
  const envClientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || '').trim() || null;
  const envPrivateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').trim() || null;
  const appletProjectId = readAppletProjectId();
  const hasServiceAccount = Boolean(envProjectId && envClientEmail && envPrivateKey);

  return {
    projectId: envProjectId || appletProjectId,
    credentialMode: hasServiceAccount
      ? 'service_account_env'
      : envProjectId || appletProjectId
      ? 'application_default'
      : 'unconfigured',
    serviceAccountConfigured: hasServiceAccount,
    appletConfigPresent: Boolean(appletProjectId),
  };
}

if (!getApps().length) {
  const envProjectId = String(process.env.FIREBASE_PROJECT_ID || '').trim();
  const envClientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const envPrivateKeyRaw = String(process.env.FIREBASE_PRIVATE_KEY || '').trim();
  const fallbackProjectId = readAppletProjectId();

  if (envProjectId && envClientEmail && envPrivateKeyRaw) {
    const normalizedKey = envPrivateKeyRaw.replace(/\\n/g, '\n');
    initializeApp({
      credential: cert({
        projectId: envProjectId,
        clientEmail: envClientEmail,
        privateKey: normalizedKey,
      }),
      projectId: envProjectId,
    });
  } else if (envProjectId || fallbackProjectId) {
    initializeApp({
      projectId: envProjectId || fallbackProjectId || undefined,
    });
  } else {
    initializeApp();
  }
}

export const adminAuth = getAuth();
