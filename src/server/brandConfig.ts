import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { platformSettings } from '../db/schema.ts';

export interface BrandConfigDto {
  brandName: string;
  legalEntityName: string;
  domain: string;
  canonicalUrl: string;
  supportEmail: string;
  contactPhone: string;
  socialHandle: string;
  tagline: string;
  attribution: string;
  registeredAddress: string;
  socialLinks: {
    instagram?: string;
    x?: string;
    tiktok?: string;
    facebook?: string;
    linkedin?: string;
  };
  updatedAt?: string;
  updatedBy?: string;
}

export const PROHIBITED_BRAND_PATTERNS: RegExp[] = [
  /\byourplug\b/i,
  /\byourplugapp\b/i,
  /yourplug\s*tech\s*ltd/i,
  /@yourplugapp/i,
];

export const AUTHORITATIVE_BRAND_CONFIG: BrandConfigDto = {
  brandName: 'UrPlug',
  legalEntityName: 'UrPlug Tech Ltd.',
  domain: 'Urplug.app',
  canonicalUrl: 'https://urplug.app',
  supportEmail: 'Support@urplug.app',
  contactPhone: '0704 556 3622',
  socialHandle: '@urplugapp',
  tagline: 'Know Exactly What You’re Buying.',
  attribution: 'Powered by UrPlug Tech Ltd.',
  registeredAddress: '',
  socialLinks: {
    instagram: '',
    x: '',
    tiktok: '',
    facebook: '',
    linkedin: '',
  },
};

export function assertNoProhibitedBrandTerms(input: unknown): void {
  const serialized = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  for (const pat of PROHIBITED_BRAND_PATTERNS) {
    if (pat.test(serialized)) {
      throw new Error(
        'Prohibited brand name detected (YourPlug / YourPlugApp / @yourplugapp). Only UrPlug and UrPlug Tech Ltd. are permitted.'
      );
    }
  }
}

export const BrandConfigUpdateSchema = z.object({
  registeredAddress: z.string().max(300).optional(),
  supportEmail: z.string().email().max(120).optional(),
  contactPhone: z.string().min(6).max(40).optional(),
  tagline: z.string().min(4).max(160).optional(),
  socialLinks: z
    .object({
      instagram: z.string().max(240).optional(),
      x: z.string().max(240).optional(),
      tiktok: z.string().max(240).optional(),
      facebook: z.string().max(240).optional(),
      linkedin: z.string().max(240).optional(),
    })
    .optional(),
});

function sanitizeOptionalHttpsUrl(url?: string | null): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (!/^https:\/\//i.test(clean)) return '';
  assertNoProhibitedBrandTerms(clean);
  return clean;
}

export function normalizeBrandConfig(raw?: Partial<BrandConfigDto> | null): BrandConfigDto {
  const candidate: BrandConfigDto = {
    brandName: AUTHORITATIVE_BRAND_CONFIG.brandName,
    legalEntityName: AUTHORITATIVE_BRAND_CONFIG.legalEntityName,
    domain: AUTHORITATIVE_BRAND_CONFIG.domain,
    canonicalUrl: AUTHORITATIVE_BRAND_CONFIG.canonicalUrl,
    supportEmail: String(raw?.supportEmail || AUTHORITATIVE_BRAND_CONFIG.supportEmail).trim() || AUTHORITATIVE_BRAND_CONFIG.supportEmail,
    contactPhone: String(raw?.contactPhone || AUTHORITATIVE_BRAND_CONFIG.contactPhone).trim() || AUTHORITATIVE_BRAND_CONFIG.contactPhone,
    socialHandle: AUTHORITATIVE_BRAND_CONFIG.socialHandle,
    tagline: String(raw?.tagline || AUTHORITATIVE_BRAND_CONFIG.tagline).trim() || AUTHORITATIVE_BRAND_CONFIG.tagline,
    attribution: AUTHORITATIVE_BRAND_CONFIG.attribution,
    registeredAddress: String(raw?.registeredAddress || '').trim(),
    socialLinks: {
      instagram: sanitizeOptionalHttpsUrl(raw?.socialLinks?.instagram),
      x: sanitizeOptionalHttpsUrl(raw?.socialLinks?.x),
      tiktok: sanitizeOptionalHttpsUrl(raw?.socialLinks?.tiktok),
      facebook: sanitizeOptionalHttpsUrl(raw?.socialLinks?.facebook),
      linkedin: sanitizeOptionalHttpsUrl(raw?.socialLinks?.linkedin),
    },
    ...(raw?.updatedAt ? { updatedAt: raw.updatedAt } : {}),
    ...(raw?.updatedBy ? { updatedBy: raw.updatedBy } : {}),
  };

  assertNoProhibitedBrandTerms(candidate);
  return candidate;
}

export async function getBrandConfig(): Promise<BrandConfigDto> {
  try {
    const rows = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'brand_config'))
      .limit(1);
    if (rows[0]?.value) {
      return normalizeBrandConfig(rows[0].value as Partial<BrandConfigDto>);
    }
  } catch {
    // Fallback to authoritative defaults when DB isn't initialized yet
  }
  return AUTHORITATIVE_BRAND_CONFIG;
}

export async function saveBrandConfig(
  patch: z.infer<typeof BrandConfigUpdateSchema>,
  actorUid: string
): Promise<BrandConfigDto> {
  const current = await getBrandConfig();
  assertNoProhibitedBrandTerms(patch);

  const next = normalizeBrandConfig({
    ...current,
    ...(patch.registeredAddress !== undefined ? { registeredAddress: patch.registeredAddress.trim() } : {}),
    ...(patch.supportEmail !== undefined ? { supportEmail: patch.supportEmail.trim() } : {}),
    ...(patch.contactPhone !== undefined ? { contactPhone: patch.contactPhone.trim() } : {}),
    ...(patch.tagline !== undefined ? { tagline: patch.tagline.trim() } : {}),
    socialLinks: {
      ...current.socialLinks,
      ...(patch.socialLinks || {}),
    },
    updatedAt: new Date().toISOString(),
    updatedBy: actorUid,
  });

  await db
    .insert(platformSettings)
    .values({
      key: 'brand_config',
      value: next as unknown as Record<string, unknown>,
      updatedBy: actorUid,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: {
        value: next as unknown as Record<string, unknown>,
        updatedBy: actorUid,
        updatedAt: new Date(),
      },
    });

  return next;
}
