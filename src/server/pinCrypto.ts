import crypto from 'node:crypto';

let warnedFallbackPinSecret = false;

function resolveDeliveryPinEncryptionKey(): Buffer {
  const raw =
    process.env.DELIVERY_PIN_ENCRYPTION_SECRET ||
    process.env.IMEI_ENCRYPTION_SECRET ||
    process.env.NIN_ENCRYPTION_SECRET ||
    process.env.AUTH_SECRET ||
    '';

  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'DELIVERY_PIN_ENCRYPTION_SECRET (or IMEI_ENCRYPTION_SECRET / AUTH_SECRET) must be configured in production.'
      );
    }
    if (!warnedFallbackPinSecret) {
      warnedFallbackPinSecret = true;
      console.warn(
        '[UrPlug Security Warning] DELIVERY_PIN_ENCRYPTION_SECRET is unset in non-production; using development-only fallback key.'
      );
    }
    return crypto.createHash('sha256').update('urplug-dev-delivery-pin-key-2026').digest();
  }

  return crypto.createHash('sha256').update(`urplug-pin-v1:${raw}`, 'utf8').digest();
}

export function encryptDeliveryPin(orderId: string, pin: string): string {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) {
    throw new Error('Cannot encrypt empty delivery verification PIN.');
  }
  const key = resolveDeliveryPinEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(orderId), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(cleanPin, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `pinv1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptDeliveryPin(orderId: string, encryptedPayload: string | null | undefined): string | undefined {
  if (!encryptedPayload || typeof encryptedPayload !== 'string') return undefined;
  const parts = encryptedPayload.split(':');
  if (parts.length !== 4 || parts[0] !== 'pinv1') return undefined;
  try {
    const [, ivB64, tagB64, dataB64] = parts;
    const key = resolveDeliveryPinEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAAD(Buffer.from(String(orderId), 'utf8'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return undefined;
  }
}

export function encryptSensitiveBankNumber(raw: string): string {
  const clean = String(raw || '').trim();
  const key = resolveDeliveryPinEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('urplug-bank-account', 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `bankv1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptSensitiveBankNumber(encryptedPayload: string | null | undefined): string | undefined {
  if (!encryptedPayload || typeof encryptedPayload !== 'string') return undefined;
  const parts = encryptedPayload.split(':');
  if (parts.length !== 4 || parts[0] !== 'bankv1') return undefined;
  try {
    const [, ivB64, tagB64, dataB64] = parts;
    const key = resolveDeliveryPinEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAAD(Buffer.from('urplug-bank-account', 'utf8'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return undefined;
  }
}
