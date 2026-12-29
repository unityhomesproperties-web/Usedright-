import crypto from 'node:crypto';

export interface NotificationDispatchResult {
  ok: boolean;
  provider: 'resend' | 'sendgrid' | 'termii' | 'twilio' | 'none';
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
  return Boolean(
    String(process.env.RESEND_API_KEY || '').trim() ||
      String(process.env.SENDGRID_API_KEY || '').trim()
  );
}

export function isSmsProviderConfigured(): boolean {
  return Boolean(
    String(process.env.TERMII_API_KEY || '').trim() ||
      (String(process.env.TWILIO_ACCOUNT_SID || '').trim() &&
        String(process.env.TWILIO_AUTH_TOKEN || '').trim() &&
        String(process.env.TWILIO_FROM_NUMBER || '').trim())
  );
}

export function inspectNotificationProviders() {
  const resendConfigured = Boolean(String(process.env.RESEND_API_KEY || '').trim());
  const sendgridConfigured = Boolean(String(process.env.SENDGRID_API_KEY || '').trim());
  const termiiConfigured = Boolean(String(process.env.TERMII_API_KEY || '').trim());
  const twilioConfigured = Boolean(
    String(process.env.TWILIO_ACCOUNT_SID || '').trim() &&
      String(process.env.TWILIO_AUTH_TOKEN || '').trim() &&
      String(process.env.TWILIO_FROM_NUMBER || '').trim()
  );
  return {
    email: {
      configured: resendConfigured || sendgridConfigured,
      activeProvider: resendConfigured ? 'resend' : sendgridConfigured ? 'sendgrid' : 'none',
      mailFrom: String(process.env.MAIL_FROM || 'Support@urplug.app').trim(),
      smtpFallbackOnly: Boolean(!resendConfigured && !sendgridConfigured && process.env.SMTP_HOST),
    },
    sms: {
      configured: termiiConfigured || twilioConfigured,
      activeProvider: termiiConfigured ? 'termii' : twilioConfigured ? 'twilio' : 'none',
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

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dispatches transactional email via Resend (primary) or SendGrid (fallback).
 * Never logs raw tokens, OTPs, or email body contents.
 * Clearly reports `provider_accepted` (HTTP 2xx) rather than claiming inbox delivery.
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
  const sendgridKey = String(process.env.SENDGRID_API_KEY || '').trim();
  const fromEmail = String(params.fromOverride || process.env.MAIL_FROM || 'Support@urplug.app').trim();
  const idemKey = params.idempotencyKey || `urplug-mail-${crypto.randomUUID()}`;
  const attempts = Math.max(1, Math.min(params.maxAttempts ?? 2, 3));

  if (resendKey) {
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

  if (sendgridKey) {
    try {
      const res = await fetchWithTimeout('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: toEmail }] }],
          from: { email: fromEmail },
          subject: params.subject,
          content: [
            { type: 'text/plain', value: params.text },
            ...(params.html ? [{ type: 'text/html', value: params.html }] : []),
          ],
        }),
      });
      if (res.ok) {
        return {
          ok: true,
          provider: 'sendgrid',
          deliveryState: 'provider_accepted',
          messageId: res.headers.get('x-message-id') || undefined,
          statusCode: res.status,
        };
      }
      return {
        ok: false,
        provider: 'sendgrid',
        deliveryState: 'failed',
        statusCode: res.status,
        error: `SendGrid API returned HTTP ${res.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'sendgrid',
        deliveryState: 'failed',
        error: err instanceof Error ? err.message : 'SendGrid network error.',
      };
    }
  }

  return {
    ok: false,
    provider: 'none',
    deliveryState: 'unconfigured',
    error: String(process.env.SMTP_HOST || '').trim()
      ? 'Raw SMTP_HOST is not supported directly in this runtime; configure RESEND_API_KEY (recommended) or SENDGRID_API_KEY.'
      : 'External email provider not configured (RESEND_API_KEY or SENDGRID_API_KEY missing).',
  };
}

/**
 * Dispatches transactional SMS / OTP messages via Termii (primary) or Twilio (fallback).
 * Never logs raw OTP values or message text.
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
  const twilioSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = String(process.env.TWILIO_FROM_NUMBER || '').trim();
  const attempts = Math.max(1, Math.min(params.maxAttempts ?? 2, 3));

  if (termiiKey) {
    const senderId = String(process.env.TERMII_SENDER_ID || 'UrPlug').trim();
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

  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`, 'utf8').toString('base64');
      const body = new URLSearchParams({
        To: `+${normalizedPhone}`,
        From: twilioFrom,
        Body: params.text,
      });
      const res = await fetchWithTimeout(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { sid?: string };
        return {
          ok: true,
          provider: 'twilio',
          deliveryState: 'provider_accepted',
          messageId: json?.sid,
          statusCode: res.status,
        };
      }
      return {
        ok: false,
        provider: 'twilio',
        deliveryState: 'failed',
        statusCode: res.status,
        error: `Twilio API returned HTTP ${res.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'twilio',
        deliveryState: 'failed',
        error: err instanceof Error ? err.message : 'Twilio network error.',
      };
    }
  }

  return {
    ok: false,
    provider: 'none',
    deliveryState: 'unconfigured',
    error: 'External SMS transport not configured (TERMII_API_KEY or TWILIO_* missing).',
  };
}
