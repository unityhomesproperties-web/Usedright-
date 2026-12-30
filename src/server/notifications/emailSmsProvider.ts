import crypto from 'node:crypto';

export interface NotificationDispatchResult {
  ok: boolean;
  provider: 'resend' | 'termii' | 'none';
  deliveryState: 'provider_accepted' | 'unconfigured' | 'failed';
  messageId?: string;
  statusCode?: number;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 8_000;

function isValidHttpStatusRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

export function isEmailProviderConfigured(): boolean {
  return Boolean(String(process.env.RESEND_API_KEY || '').trim());
}

export function isSmsProviderConfigured(): boolean {
  return Boolean(String(process.env.TERMII_API_KEY || '').trim());
}

export function inspectNotificationProviders() {
  const resendConfigured = isEmailProviderConfigured();
  const termiiConfigured = isSmsProviderConfigured();
  return {
    email: {
      configured: resendConfigured,
      activeProvider: resendConfigured ? 'resend' : 'none',
      mailFrom: String(process.env.MAIL_FROM || 'Support@urplug.app').trim(),
    },
    sms: {
      configured: termiiConfigured,
      activeProvider: termiiConfigured ? 'termii' : 'none',
      termiiSenderId: String(process.env.TERMII_SENDER_ID || 'UrPlug').trim(),
    },
  };
}

/**
 * Normalizes Nigerian & international phone numbers to digits-first E.164 format.
 * Examples: "0803 123 4567" -> "2348031234567", "+2348031234567" -> "2348031234567".
 */
export function normalizePhoneNumberForSms(raw: string): string | null {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1);
    return digits.length >= 10 && digits.length <= 15 ? digits : null;
  }
  if (cleaned.startsWith('0') && cleaned.length === 11) {
    return `234${cleaned.slice(1)}`;
  }
  if (cleaned.startsWith('234') && cleaned.length === 13) {
    return cleaned;
  }
  return cleaned.length >= 10 && cleaned.length <= 15 ? cleaned : null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dispatches transactional email strictly via Resend (single authoritative email provider).
 * Never logs raw tokens, OTPs, or email body contents.
 * Reports `provider_accepted` (HTTP 2xx) honestly rather than claiming inbox delivery.
 */
export async function sendTransactionalEmail(params: {
  toEmail: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey?: string;
  fromOverride?: string;
  maxAttempts?: number;
}): Promise<NotificationDispatchResult> {
  const toEmail = String(params.toEmail || '').trim().toLowerCase();
  if (!toEmail || !toEmail.includes('@')) {
    return {
      ok: false,
      provider: 'none',
      deliveryState: 'failed',
      error: 'Invalid recipient email address.',
    };
  }

  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!resendKey) {
    return {
      ok: false,
      provider: 'none',
      deliveryState: 'unconfigured',
      error: 'Email provider not configured (RESEND_API_KEY missing).',
    };
  }

  const fromEmail = String(params.fromOverride || process.env.MAIL_FROM || 'Support@urplug.app').trim();
  const idemKey = params.idempotencyKey || `urplug-mail-${crypto.randomUUID()}`;
  const attempts = Math.max(1, Math.min(params.maxAttempts ?? 2, 3));

  let lastStatus: number | undefined;
  let lastError = 'Resend API request failed.';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetchWithTimeout('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          subject: params.subject,
          text: params.text,
          ...(params.html ? { html: params.html } : {}),
        }),
      });
      lastStatus = res.status;
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { id?: string };
        return {
          ok: true,
          provider: 'resend',
          deliveryState: 'provider_accepted',
          messageId: json?.id,
          statusCode: res.status,
        };
      }
      lastError = `Resend API returned HTTP ${res.status}.`;
      if (!isValidHttpStatusRetryable(res.status) || attempt >= attempts) break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Resend network error.';
      if (attempt >= attempts) break;
    }
    await new Promise((r) => setTimeout(r, 250 * attempt));
  }

  return {
    ok: false,
    provider: 'resend',
    deliveryState: 'failed',
    statusCode: lastStatus,
    error: lastError,
  };
}

/**
 * Dispatches transactional SMS / OTP strictly via Termii (single authoritative Nigerian SMS provider).
 * Never logs raw OTP values or message text.
 * Does NOT retry on AbortError/TimeoutError so Termii cannot double-charge or send duplicate SMS.
 */
export async function sendTransactionalSms(params: {
  toPhone: string;
  text: string;
  channel?: 'generic' | 'dnd';
  maxAttempts?: number;
}): Promise<NotificationDispatchResult> {
  const normalizedPhone = normalizePhoneNumberForSms(params.toPhone);
  if (!normalizedPhone) {
    return {
      ok: false,
      provider: 'none',
      deliveryState: 'failed',
      error: 'Invalid or missing recipient phone number.',
    };
  }

  const termiiKey = String(process.env.TERMII_API_KEY || '').trim();
  if (!termiiKey) {
    return {
      ok: false,
      provider: 'none',
      deliveryState: 'unconfigured',
      error: 'SMS transport not configured (TERMII_API_KEY missing).',
    };
  }

  const senderId = String(process.env.TERMII_SENDER_ID || 'UrPlug').trim();
  const attempts = Math.max(1, Math.min(params.maxAttempts ?? 2, 3));
  let lastStatus: number | undefined;
  let lastError = 'Termii API request failed.';

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetchWithTimeout('https://api.ng.termii.com/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: normalizedPhone,
          from: senderId,
          sms: params.text,
          type: 'plain',
          channel: params.channel || 'dnd',
          api_key: termiiKey,
        }),
      });
      lastStatus = res.status;
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { message_id?: string };
        return {
          ok: true,
          provider: 'termii',
          deliveryState: 'provider_accepted',
          messageId: json?.message_id,
          statusCode: res.status,
        };
      }
      lastError = `Termii API returned HTTP ${res.status}.`;
      if (!isValidHttpStatusRetryable(res.status) || attempt >= attempts) break;
    } catch (err) {
      const isAbortOrNetwork =
        err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
      lastError = err instanceof Error ? err.message : 'Termii network error.';
      // Do not retry on timeout/abort where Termii may already have accepted the SMS
      if (isAbortOrNetwork || attempt >= attempts) break;
    }
    await new Promise((r) => setTimeout(r, 250 * attempt));
  }

  return {
    ok: false,
    provider: 'termii',
    deliveryState: 'failed',
    statusCode: lastStatus,
    error: lastError,
  };
}
