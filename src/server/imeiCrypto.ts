import crypto from 'node:crypto';

let warnedFallbackSecret = false;

function resolveImeiSecretKey(): Buffer {
  const raw =
    process.env.IMEI_ENCRYPTION_SECRET ||
    process.env.NIN_ENCRYPTION_SECRET ||
    process.env.AUTH_SECRET ||
    '';

  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'IMEI_ENCRYPTION_SECRET (or NIN_ENCRYPTION_SECRET / AUTH_SECRET) must be configured in production.'
      );
    }
    if (!warnedFallbackSecret) {
      warnedFallbackSecret = true;
      console.warn(
        '[UrPlug Security Warning] IMEI_ENCRYPTION_SECRET is unset in non-production; using development-only fallback key.'
      );
    }
    return crypto.createHash('sha256').update('urplug-dev-imei-key-2026').digest();
  }

  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function normalizeImeiOrSerial(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function hashImeiOrSerial(raw: string): string {
  const normalized = normalizeImeiOrSerial(raw);
  const key = resolveImeiSecretKey();
  return crypto.createHmac('sha256', key).update(normalized).digest('hex');
}

export function maskImeiLast4(rawOrLast4: string): string {
  const cleaned = normalizeImeiOrSerial(rawOrLast4);
  if (!cleaned) return '****';
  if (cleaned.length <= 4) return cleaned.padStart(4, '*');
  const last4 = cleaned.slice(-4);
  return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${last4}`;
}

export function extractImeiLast4(raw: string): string {
  const cleaned = normalizeImeiOrSerial(raw);
  if (!cleaned) return '0000';
  return cleaned.slice(-4).padStart(4, '0');
}

export function encryptImeiOrSerial(raw: string): string {
  const normalized = normalizeImeiOrSerial(raw);
  if (!normalized) {
    throw new Error('Cannot encrypt empty IMEI or serial number.');
  }
  const key = resolveImeiSecretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptImeiOrSerial(payload: string): string {
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted IMEI payload format.');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = resolveImeiSecretKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}
