import crypto from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  birthdayCampaignDeliveries,
  birthdayRewardCampaigns,
  birthdayTemplates,
  notifications as notificationsTable,
  promotionalCredits,
  users,
} from '../db/schema.ts';
import { withDbTransaction } from './dbTransaction.ts';
import { assertExternalNotificationAllowed, isDemoAccountEmail, resolveAppEnvironment } from './environment.ts';
import { appendImmutableAuditLog } from './repository.ts';
import { emitRealtimeEvent } from './realtimeHub.ts';

export interface LagosDateParts {
  year: number;
  month: number;
  day: number;
  isoDate: string;
}

export function getLagosDateParts(date: Date = new Date()): LagosDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value || date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || date.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value || date.getUTCDate());
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, isoDate };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function isValidDayForMonth(day: number, month: number): boolean {
  if (!Number.isInteger(day) || !Number.isInteger(month)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const maxDaysByMonth: Record<number, number> = {
    1: 31,
    2: 29,
    3: 31,
    4: 30,
    5: 31,
    6: 30,
    7: 31,
    8: 31,
    9: 30,
    10: 31,
    11: 30,
    12: 31,
  };
  return day <= (maxDaysByMonth[month] || 31);
}

/**
 * Pure birthday matcher anchored to Africa/Lagos calendar date.
 * - Never collects or inspects birth year.
 * - Feb 29 birthdays celebrate on Feb 28 in non-leap years.
 */
export function matchesBirthdayOnLagosDate(
  birthDay: number | null | undefined,
  birthMonth: number | null | undefined,
  lagos: Pick<LagosDateParts, 'year' | 'month' | 'day'>
): boolean {
  if (!birthDay || !birthMonth) return false;
  if (!isValidDayForMonth(birthDay, birthMonth)) return false;

  if (birthMonth === 2 && birthDay === 29) {
    if (isLeapYear(lagos.year)) {
      return lagos.month === 2 && lagos.day === 29;
    }
    return lagos.month === 2 && lagos.day === 28;
  }

  return birthMonth === lagos.month && birthDay === lagos.day;
}

export function resolveBirthdayRecipientRole(userRole: string): 'customer' | 'vendor' {
  const normalized = String(userRole || '').toLowerCase();
  if (normalized === 'vendor' || normalized.includes('seller')) return 'vendor';
  return 'customer';
}

export function renderBirthdayTemplate(
  template: string,
  vars: {
    firstName: string;
    businessName?: string;
    role: 'customer' | 'vendor';
    rewardNote?: string;
  }
): string {
  return template
    .replace(/\{\{firstName\}\}/g, vars.firstName)
    .replace(/\{\{businessName\}\}/g, vars.businessName || vars.firstName)
    .replace(/\{\{role\}\}/g, vars.role)
    .replace(/\{\{rewardNote\}\}/g, vars.rewardNote || '')
    .trim();
}

export function isEmailTransportConfigured(): boolean {
  return Boolean(
    String(process.env.SENDGRID_API_KEY || '').trim() ||
      String(process.env.RESEND_API_KEY || '').trim() ||
      String(process.env.SMTP_HOST || '').trim()
  );
}

export function isSmsTransportConfigured(): boolean {
  return Boolean(
    String(process.env.TERMII_API_KEY || '').trim() ||
      (String(process.env.TWILIO_ACCOUNT_SID || '').trim() &&
        String(process.env.TWILIO_AUTH_TOKEN || '').trim())
  );
}

async function sendEmailViaConfiguredProvider(params: {
  toEmail: string;
  subject: string;
  text: string;
}): Promise<{ ok: boolean; error?: string }> {
  const sendgridKey = String(process.env.SENDGRID_API_KEY || '').trim();
  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const fromEmail = String(process.env.BIRTHDAY_FROM_EMAIL || process.env.MAIL_FROM || 'greetings@usedright.ng').trim();

  try {
    if (resendKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [params.toEmail],
          subject: params.subject,
          text: params.text,
        }),
      });
      if (!res.ok) {
        return { ok: false, error: `Resend API error (${res.status}).` };
      }
      return { ok: true };
    }
    if (sendgridKey) {
      const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: params.toEmail }] }],
          from: { email: fromEmail },
          subject: params.subject,
          content: [{ type: 'text/plain', value: params.text }],
        }),
      });
      if (!res.ok) {
        return { ok: false, error: `SendGrid API error (${res.status}).` };
      }
      return { ok: true };
    }
    if (String(process.env.SMTP_HOST || '').trim()) {
      return {
        ok: false,
        error: 'Raw SMTP_HOST requires SENDGRID_API_KEY or RESEND_API_KEY HTTP API credentials in this runtime.',
      };
    }
    return {
      ok: false,
      error: 'External email provider not configured (SENDGRID_API_KEY/RESEND_API_KEY missing).',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Email dispatch request failed.',
    };
  }
}

async function sendSmsViaConfiguredProvider(params: {
  toPhone: string;
  text: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanPhone = String(params.toPhone || '').trim();
  if (!cleanPhone) {
    return { ok: false, error: 'Recipient has no phone number on file.' };
  }
  const termiiKey = String(process.env.TERMII_API_KEY || '').trim();
  const twilioSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = String(process.env.TWILIO_FROM_NUMBER || '').trim();

  try {
    if (termiiKey) {
      const senderId = String(process.env.TERMII_SENDER_ID || 'UrPlug').trim();
      const res = await fetch('https://api.ng.termii.com/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: cleanPhone,
          from: senderId,
          sms: params.text,
          type: 'plain',
          channel: 'generic',
          api_key: termiiKey,
        }),
      });
      if (!res.ok) {
        return { ok: false, error: `Termii API error (${res.status}).` };
      }
      return { ok: true };
    }
    if (twilioSid && twilioToken && twilioFrom) {
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`, 'utf8').toString('base64');
      const body = new URLSearchParams({
        To: cleanPhone,
        From: twilioFrom,
        Body: params.text,
      });
      const res = await fetch(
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
      if (!res.ok) {
        return { ok: false, error: `Twilio API error (${res.status}).` };
      }
      return { ok: true };
    }
    return {
      ok: false,
      error: 'External SMS transport not configured (TERMII_API_KEY or TWILIO_* missing).',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'SMS dispatch request failed.',
    };
  }
}

const DEFAULT_BIRTHDAY_TEMPLATES = [
  {
    id: 'bday-tpl-customer-in-app',
    templateKey: 'bday_customer_in_app',
    recipientRole: 'customer',
    channel: 'in_app',
    subject: 'Happy Birthday from UrPlug',
    bodyTemplate:
      'Wishing you a wonderful birthday, {{firstName}}! Thank you for shopping trusted pre-owned tech on UrPlug. {{rewardNote}}',
    isActive: true,
    updatedByUid: 'system',
  },
  {
    id: 'bday-tpl-customer-email',
    templateKey: 'bday_customer_email',
    recipientRole: 'customer',
    channel: 'email',
    subject: 'Happy Birthday, {{firstName}} — UrPlug',
    bodyTemplate:
      'Happy Birthday, {{firstName}}! Celebrate with verified devices backed by UrPlug 24-hour inspection. {{rewardNote}}',
    isActive: true,
    updatedByUid: 'system',
  },
  {
    id: 'bday-tpl-vendor-in-app',
    templateKey: 'bday_vendor_in_app',
    recipientRole: 'vendor',
    channel: 'in_app',
    subject: 'Happy Birthday from UrPlug Partner Team',
    bodyTemplate:
      'Happy Birthday, {{firstName}} ({{businessName}})! Thank you for being a valued verified vendor partner on UrPlug. {{rewardNote}}',
    isActive: true,
    updatedByUid: 'system',
  },
  {
    id: 'bday-tpl-vendor-email',
    templateKey: 'bday_vendor_email',
    recipientRole: 'vendor',
    channel: 'email',
    subject: 'Happy Birthday, {{businessName}} — UrPlug Partner Team',
    bodyTemplate:
      'Wishing {{businessName}} a wonderful celebration and strong verified sales on UrPlug. {{rewardNote}}',
    isActive: true,
    updatedByUid: 'system',
  },
] as const;

export async function ensureDefaultBirthdayTemplates(): Promise<void> {
  for (const tpl of DEFAULT_BIRTHDAY_TEMPLATES) {
    await db
      .insert(birthdayTemplates)
      .values({ ...tpl })
      .onConflictDoNothing();
  }
}

export async function listBirthdayTemplates() {
  await ensureDefaultBirthdayTemplates();
  const rows = await db
    .select()
    .from(birthdayTemplates)
    .orderBy(asc(birthdayTemplates.recipientRole), asc(birthdayTemplates.channel));
  return rows.map((r) => ({
    ...r,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function upsertBirthdayTemplate(params: {
  templateKey: string;
  recipientRole: 'customer' | 'vendor';
  channel: 'in_app' | 'email' | 'sms';
  subject: string;
  bodyTemplate: string;
  isActive: boolean;
  actorUid: string;
}) {
  await ensureDefaultBirthdayTemplates();
  const id = `bday-tpl-${params.recipientRole}-${params.channel}`;
  const [saved] = await db
    .insert(birthdayTemplates)
    .values({
      id,
      templateKey: params.templateKey,
      recipientRole: params.recipientRole,
      channel: params.channel,
      subject: params.subject.trim(),
      bodyTemplate: params.bodyTemplate.trim(),
      isActive: params.isActive,
      updatedByUid: params.actorUid,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: birthdayTemplates.templateKey,
      set: {
        recipientRole: params.recipientRole,
        channel: params.channel,
        subject: params.subject.trim(),
        bodyTemplate: params.bodyTemplate.trim(),
        isActive: params.isActive,
        updatedByUid: params.actorUid,
        updatedAt: new Date(),
      },
    })
    .returning();

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: 'admin',
    actorType: 'staff',
    department: 'technical_platform',
    action: 'birthday_template_updated',
    targetType: 'birthday_template',
    targetId: saved.templateKey,
    afterState: {
      recipientRole: saved.recipientRole,
      channel: saved.channel,
      isActive: saved.isActive,
    },
    reason: `Updated birthday ${saved.channel} template for ${saved.recipientRole}.`,
  });

  return { ...saved, updatedAt: saved.updatedAt.toISOString() };
}

export async function listBirthdayRewardCampaigns() {
  const rows = await db
    .select()
    .from(birthdayRewardCampaigns)
    .orderBy(asc(birthdayRewardCampaigns.recipientRole));
  return rows.map((r) => ({
    ...r,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function upsertBirthdayRewardCampaign(params: {
  id?: string;
  title: string;
  recipientRole: 'customer' | 'vendor';
  creditAmountNaira: number;
  minOrderNaira: number;
  expiryDays: number;
  fundingSource?: 'usedright_funded';
  isActive: boolean;
  actorUid: string;
}) {
  const id = params.id || `bday-reward-${params.recipientRole}`;
  const [saved] = await db
    .insert(birthdayRewardCampaigns)
    .values({
      id,
      title: params.title.trim(),
      recipientRole: params.recipientRole,
      creditAmountNaira: Math.max(0, Math.round(params.creditAmountNaira)),
      minOrderNaira: Math.max(0, Math.round(params.minOrderNaira)),
      expiryDays: Math.max(1, Math.min(90, Math.round(params.expiryDays))),
      fundingSource: 'usedright_funded',
      isActive: Boolean(params.isActive),
      updatedByUid: params.actorUid,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: birthdayRewardCampaigns.id,
      set: {
        title: params.title.trim(),
        recipientRole: params.recipientRole,
        creditAmountNaira: Math.max(0, Math.round(params.creditAmountNaira)),
        minOrderNaira: Math.max(0, Math.round(params.minOrderNaira)),
        expiryDays: Math.max(1, Math.min(90, Math.round(params.expiryDays))),
        isActive: Boolean(params.isActive),
        updatedByUid: params.actorUid,
        updatedAt: new Date(),
      },
    })
    .returning();

  await appendImmutableAuditLog({
    actorId: params.actorUid,
    actorRole: 'admin',
    actorType: 'staff',
    department: 'technical_platform',
    action: 'birthday_reward_campaign_updated',
    targetType: 'birthday_reward_campaign',
    targetId: saved.id,
    afterState: {
      recipientRole: saved.recipientRole,
      creditAmountNaira: saved.creditAmountNaira,
      minOrderNaira: saved.minOrderNaira,
      expiryDays: saved.expiryDays,
      isActive: saved.isActive,
    },
    reason: `Updated birthday reward campaign (${saved.recipientRole}) — non-withdrawable checkout credit.`,
  });

  return { ...saved, updatedAt: saved.updatedAt.toISOString() };
}

export async function retryFailedBirthdayDelivery(
  deliveryId: string,
  actorUid: string
): Promise<{
  ok: boolean;
  statusCode: number;
  message: string;
  delivery?: Record<string, unknown>;
}> {
  const rows = await db
    .select()
    .from(birthdayCampaignDeliveries)
    .where(eq(birthdayCampaignDeliveries.id, deliveryId))
    .limit(1);
  const existing = rows[0];
  if (!existing) {
    return { ok: false, statusCode: 404, message: 'Birthday delivery record not found.' };
  }
  if (existing.status === 'skipped_demo' || existing.channel === 'email_suppressed_demo') {
    return {
      ok: false,
      statusCode: 400,
      message: 'Demo deliveries are permanently isolated from external channels and cannot be retried externally.',
    };
  }
  if (existing.status === 'delivered') {
    return {
      ok: false,
      statusCode: 400,
      message: 'This birthday delivery is already marked delivered.',
    };
  }

  const nextRetryCount = (existing.retryCount || 0) + 1;

  if (existing.channel === 'email') {
    const userRow = await db.select({ email: users.email, name: users.name }).from(users).where(eq(users.uid, existing.userUid)).limit(1);
    const tplRows = await db.select().from(birthdayTemplates).where(eq(birthdayTemplates.templateKey, existing.templateKey)).limit(1);
    const firstName = (userRow[0]?.name || 'Friend').split(' ')[0];
    const subject = renderBirthdayTemplate(tplRows[0]?.subject || 'Happy Birthday from UrPlug', {
      firstName,
      businessName: userRow[0]?.name || firstName,
      role: existing.recipientRole === 'vendor' ? 'vendor' : 'customer',
      rewardNote: '',
    });
    const text = renderBirthdayTemplate(
      tplRows[0]?.bodyTemplate || 'Happy Birthday, {{firstName}}! From the UrPlug team.',
      {
        firstName,
        businessName: userRow[0]?.name || firstName,
        role: existing.recipientRole === 'vendor' ? 'vendor' : 'customer',
        rewardNote: '',
      }
    );
    const sendRes = userRow[0]?.email
      ? await sendEmailViaConfiguredProvider({ toEmail: userRow[0].email, subject, text })
      : { ok: false, error: 'Recipient email address missing.' };
    if (!sendRes.ok) {
      const [updated] = await db
        .update(birthdayCampaignDeliveries)
        .set({
          status: 'failed',
          deliveryStage: 'failed',
          retryCount: nextRetryCount,
          errorMessage: sendRes.error || 'Email delivery failed.',
          updatedAt: new Date(),
        })
        .where(eq(birthdayCampaignDeliveries.id, deliveryId))
        .returning();
      return {
        ok: false,
        statusCode: 400,
        message: sendRes.error || 'Email provider is still unconfigured; retry recorded honestly as failed.',
        delivery: { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() },
      };
    }
  }

  if (existing.channel === 'sms') {
    const userRow = await db.select({ phone: users.phone, name: users.name }).from(users).where(eq(users.uid, existing.userUid)).limit(1);
    const tplRows = await db.select().from(birthdayTemplates).where(eq(birthdayTemplates.templateKey, existing.templateKey)).limit(1);
    const firstName = (userRow[0]?.name || 'Friend').split(' ')[0];
    const text = renderBirthdayTemplate(
      tplRows[0]?.bodyTemplate || 'Happy Birthday, {{firstName}}! From UrPlug.',
      {
        firstName,
        businessName: userRow[0]?.name || firstName,
        role: existing.recipientRole === 'vendor' ? 'vendor' : 'customer',
        rewardNote: '',
      }
    );
    const smsRes = await sendSmsViaConfiguredProvider({ toPhone: userRow[0]?.phone || '', text });
    if (!smsRes.ok) {
      const [updated] = await db
        .update(birthdayCampaignDeliveries)
        .set({
          status: 'failed',
          deliveryStage: 'failed',
          retryCount: nextRetryCount,
          errorMessage: smsRes.error || 'SMS delivery failed.',
          updatedAt: new Date(),
        })
        .where(eq(birthdayCampaignDeliveries.id, deliveryId))
        .returning();
      return {
        ok: false,
        statusCode: 400,
        message: smsRes.error || 'SMS provider is still unconfigured; retry recorded honestly as failed.',
        delivery: { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() },
      };
    }
  }

  const [updated] = await db
    .update(birthdayCampaignDeliveries)
    .set({
      status: existing.channel === 'in_app' ? 'delivered' : 'retried',
      deliveryStage: existing.channel === 'in_app' ? 'delivered' : 'sent',
      retryCount: nextRetryCount,
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(eq(birthdayCampaignDeliveries.id, deliveryId))
    .returning();

  await appendImmutableAuditLog({
    actorId: actorUid,
    actorRole: 'admin',
    actorType: 'staff',
    department: 'technical_platform',
    action: 'birthday_delivery_retried',
    targetType: 'birthday_delivery',
    targetId: deliveryId,
    afterState: {
      channel: updated.channel,
      status: updated.status,
      deliveryStage: updated.deliveryStage,
      retryCount: updated.retryCount,
    },
    reason: `Retried birthday delivery ${deliveryId} via ${updated.channel}.`,
  });

  return {
    ok: true,
    statusCode: 200,
    message: `Delivery ${deliveryId} retried (${updated.status}).`,
    delivery: { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() },
  };
}

export async function runDailyBirthdayGreetingSweep(params?: {
  now?: Date;
  dryRun?: boolean;
  triggeredByUid?: string;
}): Promise<{
  lagosDate: string;
  campaignYear: number;
  dryRun: boolean;
  matchedCount: number;
  deliveredInAppCount: number;
  skippedDuplicateCount: number;
  suppressedExternalDemoCount: number;
  failedExternalCount: number;
  rewardsIssuedCount: number;
  matchedRecipientsPreview: Array<{
    uid: string;
    name: string;
    role: string;
    recipientRole: 'customer' | 'vendor';
    isDemo: boolean;
    birthDay: number;
    birthMonth: number;
  }>;
}> {
  await ensureDefaultBirthdayTemplates();
  const now = params?.now || new Date();
  const lagos = getLagosDateParts(now);
  const dryRun = Boolean(params?.dryRun);

  const [candidates, templates, rewardCampaigns] = await Promise.all([
    db
      .select({
        uid: users.uid,
        email: users.email,
        phone: users.phone,
        name: users.name,
        role: users.role,
        isDemo: users.isDemo,
        isSuspended: users.isSuspended,
        restrictionStatus: users.restrictionStatus,
        birthDay: users.birthDay,
        birthMonth: users.birthMonth,
        birthdayOptIn: users.birthdayOptIn,
        lastBirthdayNotifiedYear: users.lastBirthdayNotifiedYear,
      })
      .from(users)
      .where(
        and(
          eq(users.birthdayOptIn, true),
          eq(users.isSuspended, false),
          ne(users.restrictionStatus, 'suspended')
        )
      ),
    db.select().from(birthdayTemplates).where(eq(birthdayTemplates.isActive, true)),
    db.select().from(birthdayRewardCampaigns).where(eq(birthdayRewardCampaigns.isActive, true)),
  ]);

  const matched = candidates.filter((u) =>
    matchesBirthdayOnLagosDate(u.birthDay, u.birthMonth, lagos)
  );

  let deliveredInAppCount = 0;
  let skippedDuplicateCount = 0;
  let suppressedExternalDemoCount = 0;
  let failedExternalCount = 0;
  let rewardsIssuedCount = 0;

  const matchedRecipientsPreview = matched.map((u) => ({
    uid: u.uid,
    name: u.name,
    role: u.role,
    recipientRole: resolveBirthdayRecipientRole(u.role),
    isDemo: Boolean(u.isDemo || isDemoAccountEmail(u.email)),
    birthDay: u.birthDay!,
    birthMonth: u.birthMonth!,
  }));

  if (!dryRun) {
    const appEnv = resolveAppEnvironment();
    for (const recipient of matched) {
      const recipientRole = resolveBirthdayRecipientRole(recipient.role);
      const isDemoUser = Boolean(recipient.isDemo || isDemoAccountEmail(recipient.email));
      const inAppId = `bday-del-${lagos.year}-${recipient.uid}-in_app`;
      const notificationId = `notif-bday-${lagos.year}-${crypto
        .createHash('sha1')
        .update(recipient.uid)
        .digest('hex')
        .slice(0, 12)}`;

      const template =
        templates.find((t) => t.recipientRole === recipientRole && t.channel === 'in_app') ||
        templates.find((t) => t.channel === 'in_app');
      const templateKey = template?.templateKey || `bday_${recipientRole}_in_app`;

      const rewardCampaign = rewardCampaigns.find(
        (c) => c.recipientRole === recipientRole && c.creditAmountNaira > 0
      );

      let rewardCreditId: string | null = null;
      let rewardNote = '';
      if (rewardCampaign) {
        rewardCreditId = `bday-cred-${lagos.year}-${recipient.uid}`;
        rewardNote = `We added NGN ${rewardCampaign.creditAmountNaira.toLocaleString()} non-withdrawable birthday checkout credit (valid ${rewardCampaign.expiryDays} days on orders from NGN ${rewardCampaign.minOrderNaira.toLocaleString()}).`;
      }

      const firstName = recipient.name.split(' ')[0] || recipient.name;
      const renderedTitle = renderBirthdayTemplate(
        template?.subject || 'Happy Birthday from UrPlug',
        { firstName, businessName: recipient.name, role: recipientRole, rewardNote }
      );
      const renderedBody = renderBirthdayTemplate(
        template?.bodyTemplate ||
          `Wishing you a wonderful birthday, {{firstName}}! Thank you for being part of the UrPlug community. {{rewardNote}}`,
        { firstName, businessName: recipient.name, role: recipientRole, rewardNote }
      );

      const txOutcome = await withDbTransaction(async (tx) => {
        const [insertedDelivery] = await tx
          .insert(birthdayCampaignDeliveries)
          .values({
            id: inAppId,
            userUid: recipient.uid,
            recipientRole,
            campaignYear: lagos.year,
            channel: 'in_app',
            templateKey,
            notificationId,
            rewardCreditId,
            status: 'delivered',
            deliveryStage: 'delivered',
            retryCount: 0,
          })
          .onConflictDoNothing()
          .returning({ id: birthdayCampaignDeliveries.id });

        if (!insertedDelivery) {
          return { duplicate: true, creditCreated: false };
        }

        let creditCreated = false;
        if (rewardCampaign && rewardCreditId) {
          const expiresAt = new Date(now.getTime() + rewardCampaign.expiryDays * 24 * 3600 * 1000);
          const [insertedCredit] = await tx
            .insert(promotionalCredits)
            .values({
              id: rewardCreditId,
              userUid: recipient.uid,
              sourceType: 'birthday',
              campaignId: rewardCampaign.id,
              amountNaira: rewardCampaign.creditAmountNaira,
              remainingNaira: rewardCampaign.creditAmountNaira,
              isWithdrawable: false,
              status: 'active',
              expiresAt,
            })
            .onConflictDoNothing()
            .returning({ id: promotionalCredits.id });
          creditCreated = Boolean(insertedCredit);
        }

        await tx
          .insert(notificationsTable)
          .values({
            id: notificationId,
            recipientUid: recipient.uid,
            recipientRole: recipientRole === 'vendor' ? 'vendor' : 'buyer',
            title: renderedTitle,
            message: renderedBody,
            type: 'promotion',
            category: 'birthday',
            actionLabel: rewardCreditId ? 'Use Birthday Credit' : 'Browse Store',
            dedupKey: `bday-greeting-${lagos.year}-${recipient.uid}`,
            metadata: {
              campaignYear: lagos.year,
              campaignKey: `bday-${lagos.isoDate}`,
              lagosDate: lagos.isoDate,
              recipientRole,
              templateKey,
              rewardCreditId,
              isDemoUser,
            },
            isRead: false,
            environment: appEnv,
          })
          .onConflictDoNothing({ target: notificationsTable.dedupKey });

        await tx
          .update(users)
          .set({ lastBirthdayNotifiedYear: lagos.year, updatedAt: new Date() })
          .where(eq(users.uid, recipient.uid));

        return { duplicate: false, creditCreated };
      });

      if (txOutcome.duplicate) {
        skippedDuplicateCount += 1;
        continue;
      }

      if (txOutcome.creditCreated) {
        rewardsIssuedCount += 1;
      }
      deliveredInAppCount += 1;

      emitRealtimeEvent({
        eventType: 'notification.created',
        recipientUids: [recipient.uid],
        payload: {
          notificationId,
          title: renderedTitle,
          message: renderedBody,
          category: 'birthday',
        },
      });

      const extCheck = assertExternalNotificationAllowed({
        isDemoRecord: isDemoUser,
        isDemoUser,
      });

      const emailTemplate = templates.find(
        (t) => t.recipientRole === recipientRole && t.channel === 'email'
      );
      const smsTemplate = templates.find(
        (t) => t.recipientRole === recipientRole && t.channel === 'sms'
      );

      if (!extCheck.allowed) {
        await db
          .insert(birthdayCampaignDeliveries)
          .values({
            id: `bday-del-${lagos.year}-${recipient.uid}-email_suppressed_demo`,
            userUid: recipient.uid,
            recipientRole,
            campaignYear: lagos.year,
            channel: 'email_suppressed_demo',
            templateKey: emailTemplate?.templateKey || `bday_${recipientRole}_email`,
            notificationId,
            rewardCreditId,
            status: 'skipped_demo',
            deliveryStage: 'skipped_demo',
            retryCount: 0,
          })
          .onConflictDoNothing();
        suppressedExternalDemoCount += 1;
      } else {
        if (emailTemplate) {
          const emailSub = renderBirthdayTemplate(emailTemplate.subject, {
            firstName,
            businessName: recipient.name,
            role: recipientRole,
            rewardNote,
          });
          const emailBody = renderBirthdayTemplate(emailTemplate.bodyTemplate, {
            firstName,
            businessName: recipient.name,
            role: recipientRole,
            rewardNote,
          });
          const sendRes = await sendEmailViaConfiguredProvider({
            toEmail: recipient.email,
            subject: emailSub,
            text: emailBody,
          });
          await db
            .insert(birthdayCampaignDeliveries)
            .values({
              id: `bday-del-${lagos.year}-${recipient.uid}-email`,
              userUid: recipient.uid,
              recipientRole,
              campaignYear: lagos.year,
              channel: 'email',
              templateKey: emailTemplate.templateKey,
              notificationId,
              rewardCreditId,
              status: sendRes.ok ? 'sent' : 'failed',
              deliveryStage: sendRes.ok ? 'sent' : 'failed',
              retryCount: 0,
              errorMessage: sendRes.ok ? null : sendRes.error || 'Email delivery failed.',
            })
            .onConflictDoNothing();
          if (!sendRes.ok) failedExternalCount += 1;
        }

        if (smsTemplate) {
          const smsBody = renderBirthdayTemplate(smsTemplate.bodyTemplate, {
            firstName,
            businessName: recipient.name,
            role: recipientRole,
            rewardNote,
          });
          const smsRes = await sendSmsViaConfiguredProvider({
            toPhone: recipient.phone || '',
            text: smsBody,
          });
          await db
            .insert(birthdayCampaignDeliveries)
            .values({
              id: `bday-del-${lagos.year}-${recipient.uid}-sms`,
              userUid: recipient.uid,
              recipientRole,
              campaignYear: lagos.year,
              channel: 'sms',
              templateKey: smsTemplate.templateKey,
              notificationId,
              rewardCreditId,
              status: smsRes.ok ? 'sent' : 'failed',
              deliveryStage: smsRes.ok ? 'sent' : 'failed',
              retryCount: 0,
              errorMessage: smsRes.ok ? null : smsRes.error || 'SMS delivery failed.',
            })
            .onConflictDoNothing();
          if (!smsRes.ok) failedExternalCount += 1;
        }
      }
    }

    if (params?.triggeredByUid) {
      await appendImmutableAuditLog({
        actorId: params.triggeredByUid,
        actorRole: 'admin',
        actorType: 'staff',
        department: 'technical_platform',
        action: 'birthday_sweep_executed',
        targetType: 'birthday_campaign',
        targetId: lagos.isoDate,
        afterState: {
          lagosDate: lagos.isoDate,
          matchedCount: matched.length,
          deliveredInAppCount,
          skippedDuplicateCount,
          suppressedExternalDemoCount,
          failedExternalCount,
          rewardsIssuedCount,
        },
        reason: 'Daily Africa/Lagos birthday greeting engine run.',
      });
    }
  }

  return {
    lagosDate: lagos.isoDate,
    campaignYear: lagos.year,
    dryRun,
    matchedCount: matched.length,
    deliveredInAppCount,
    skippedDuplicateCount,
    suppressedExternalDemoCount,
    failedExternalCount,
    rewardsIssuedCount,
    matchedRecipientsPreview,
  };
}
