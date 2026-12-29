export type SocialPlatformId =
  | 'Instagram'
  | 'Facebook'
  | 'TikTok'
  | 'X'
  | 'LinkedIn'
  | 'YouTube';

export type SocialAccountVerificationStatus =
  | 'pending'
  | 'verified'
  | 'unable_to_verify';

export interface SocialPlatformConfig {
  id: SocialPlatformId;
  label: string;
  aliases: string[];
  allowedHosts: string[];
  handlePlaceholder: string;
  urlPlaceholder: string;
  buildUrl: (cleanHandle: string) => string;
  displayHandlePrefix: '@' | '';
  handlePattern: RegExp;
  handleHelp: string;
}

export interface SocialAccountInput {
  platform?: string | null;
  value?: string | null;
  handleOrUrl?: string | null;
  url?: string | null;
  handle?: string | null;
}

export interface NormalizedSocialAccountRecord {
  id: string;
  platform: SocialPlatformId;
  submittedValue: string;
  handle: string;
  handleOrUrl: string;
  url: string;
  normalizedUrl: string;
  submittedAt: string;
  verificationStatus: SocialAccountVerificationStatus;
  verifiedStatus: SocialAccountVerificationStatus;
  verified: boolean;
  verifiedByUid?: string | null;
  verifiedAt?: string | null;
  reviewNote?: string | null;
}

export const SOCIAL_VALIDATION_MESSAGES = {
  selectPlatform: 'Please select a social media platform.',
  fieldRequired: 'This field is required.',
  provideHandleOrUrl: 'Please provide a username or profile link.',
  mustBeDifferentPlatforms: 'You must select two different social media platforms.',
  linkHostMismatch: 'The profile link does not match the selected platform.',
  invalidHandle: 'Please enter a valid username (letters, numbers, dots, underscores, or hyphens).',
  unsafeOrInvalidUrl: 'Please enter a valid public profile link starting with https://.',
  duplicateAccount: 'Please provide two different social media accounts.',
} as const;

export const SUPPORTED_SOCIAL_PLATFORMS: readonly SocialPlatformConfig[] = [
  {
    id: 'Instagram',
    label: 'Instagram',
    aliases: ['instagram', 'ig'],
    allowedHosts: ['instagram.com', 'www.instagram.com', 'm.instagram.com'],
    handlePlaceholder: '@examplebusiness or https://www.instagram.com/examplebusiness/',
    urlPlaceholder: 'https://www.instagram.com/examplebusiness/',
    buildUrl: (h) => `https://www.instagram.com/${h}/`,
    displayHandlePrefix: '@',
    handlePattern: /^[a-zA-Z0-9._]{2,30}$/,
    handleHelp: 'Instagram username (e.g. @yourstore) or full profile URL.',
  },
  {
    id: 'Facebook',
    label: 'Facebook',
    aliases: ['facebook', 'fb'],
    allowedHosts: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.com', 'www.fb.com'],
    handlePlaceholder: 'yourstorepage or https://www.facebook.com/yourstorepage',
    urlPlaceholder: 'https://www.facebook.com/yourstorepage',
    buildUrl: (h) => `https://www.facebook.com/${h}`,
    displayHandlePrefix: '',
    handlePattern: /^[a-zA-Z0-9._-]{2,60}$/,
    handleHelp: 'Facebook page username or full page URL.',
  },
  {
    id: 'TikTok',
    label: 'TikTok',
    aliases: ['tiktok', 'tik tok'],
    allowedHosts: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'],
    handlePlaceholder: '@yourstore or https://www.tiktok.com/@yourstore',
    urlPlaceholder: 'https://www.tiktok.com/@yourstore',
    buildUrl: (h) => `https://www.tiktok.com/@${h}`,
    displayHandlePrefix: '@',
    handlePattern: /^[a-zA-Z0-9._]{2,32}$/,
    handleHelp: 'TikTok username (e.g. @yourstore) or full profile URL.',
  },
  {
    id: 'X',
    label: 'X',
    aliases: ['x', 'x (twitter)', 'twitter'],
    allowedHosts: ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
    handlePlaceholder: '@yourstore or https://x.com/yourstore',
    urlPlaceholder: 'https://x.com/yourstore',
    buildUrl: (h) => `https://x.com/${h}`,
    displayHandlePrefix: '@',
    handlePattern: /^[a-zA-Z0-9_]{2,20}$/,
    handleHelp: 'X (Twitter) handle (e.g. @yourstore) or full profile URL.',
  },
  {
    id: 'LinkedIn',
    label: 'LinkedIn',
    aliases: ['linkedin', 'linked in'],
    allowedHosts: ['linkedin.com', 'www.linkedin.com', 'ng.linkedin.com'],
    handlePlaceholder: 'your-business-name or https://www.linkedin.com/company/your-business-name',
    urlPlaceholder: 'https://www.linkedin.com/company/your-business-name',
    buildUrl: (h) => `https://www.linkedin.com/company/${h}`,
    displayHandlePrefix: '',
    handlePattern: /^[a-zA-Z0-9._-]{2,80}$/,
    handleHelp: 'LinkedIn company slug or full profile/company URL.',
  },
  {
    id: 'YouTube',
    label: 'YouTube',
    aliases: ['youtube', 'yt'],
    allowedHosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
    handlePlaceholder: '@yourstore or https://www.youtube.com/@yourstore',
    urlPlaceholder: 'https://www.youtube.com/@yourstore',
    buildUrl: (h) => `https://www.youtube.com/@${h}`,
    displayHandlePrefix: '@',
    handlePattern: /^[a-zA-Z0-9._-]{2,60}$/,
    handleHelp: 'YouTube channel handle (e.g. @yourstore) or full channel URL.',
  },
];

export const SOCIAL_PLATFORM_MAP: Record<SocialPlatformId, SocialPlatformConfig> =
  SUPPORTED_SOCIAL_PLATFORMS.reduce((acc, cfg) => {
    acc[cfg.id] = cfg;
    return acc;
  }, {} as Record<SocialPlatformId, SocialPlatformConfig>);

export const SOCIAL_VERIFICATION_STATUS_LABELS: Record<SocialAccountVerificationStatus, string> = {
  pending: 'Pending',
  verified: 'Verified',
  unable_to_verify: 'Unable to Verify',
};

export function normalizeSocialPlatformName(raw?: string | null): SocialPlatformId | null {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  for (const cfg of SUPPORTED_SOCIAL_PLATFORMS) {
    if (cfg.id.toLowerCase() === cleaned || cfg.label.toLowerCase() === cleaned) {
      return cfg.id;
    }
    if (cfg.aliases.includes(cleaned)) {
      return cfg.id;
    }
  }
  return null;
}

export function normalizeSocialAccountStatus(raw?: unknown, verifiedFlag?: boolean): SocialAccountVerificationStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'verified' || s === 'approved') return 'verified';
  if (s === 'unable_to_verify' || s === 'unable to verify' || s === 'flagged' || s === 'rejected' || s === 'discrepancy') {
    return 'unable_to_verify';
  }
  if (s === 'pending' || s === 'under_review' || s === 'needs_info') return 'pending';
  return verifiedFlag ? 'verified' : 'pending';
}

function isIpOrLocalhost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true; // IPv6 literal
  return false;
}

function looksLikeUrl(raw: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return true;
  if (/^www\./i.test(raw)) return true;
  if (/^\/+/.test(raw)) return false;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(raw)) return true;
  if (/^[a-z0-9-]+\.(com|net|org|io|ng|co|tv|me|be|ly|gg|app|xyz|info|biz|ru|cn|tk)(\/|$|\?|#)/i.test(raw)) {
    return true;
  }
  return false;
}

function extractHandleFromPath(platform: SocialPlatformId, pathname: string): string {
  const segments = pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return '';

  const first = segments[0].toLowerCase();
  let rawSlug = segments[0];

  if (platform === 'LinkedIn' && ['company', 'in', 'school', 'showcase'].includes(first) && segments[1]) {
    rawSlug = segments[1];
  } else if (platform === 'YouTube' && ['c', 'channel', 'user'].includes(first) && segments[1]) {
    rawSlug = segments[1];
  } else if (platform === 'Facebook' && ['pages', 'people', 'pg'].includes(first) && segments[1]) {
    rawSlug = segments[1];
  } else if (platform === 'Facebook' && first === 'profile.php') {
    return 'profile';
  }

  const clean = rawSlug.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80);
  if (!clean) return '';
  const cfg = SOCIAL_PLATFORM_MAP[platform];
  return cfg.displayHandlePrefix ? `@${clean}` : clean;
}

export function isSafePublicSocialHref(raw?: string | null): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    if (isIpOrLocalhost(u.hostname)) return false;
    return u.hostname.includes('.');
  } catch {
    return false;
  }
}

export interface ParsedSocialAccountResult {
  valid: boolean;
  error?: string;
  platform?: SocialPlatformId;
  submittedValue?: string;
  handle?: string;
  normalizedUrl?: string;
}

/**
 * Pure, SSRF-safe validation and normalization for one social media account.
 * Accepts either a username/handle or a direct public profile URL.
 * Never performs any network request.
 */
export function parseAndValidateSocialAccount(
  rawPlatform: string | null | undefined,
  rawInput: string | null | undefined
): ParsedSocialAccountResult {
  const platform = normalizeSocialPlatformName(rawPlatform);
  if (!platform) {
    return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.selectPlatform };
  }

  const submittedValue = String(rawInput ?? '').trim();
  if (!submittedValue) {
    return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl };
  }

  // Reject control characters or script-injection style payloads immediately
  if (/[\u0000-\u001F\u007F<>"]/.test(submittedValue)) {
    return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.unsafeOrInvalidUrl };
  }

  const cfg = SOCIAL_PLATFORM_MAP[platform];

  if (looksLikeUrl(submittedValue)) {
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(submittedValue)
      ? submittedValue
      : `https://${submittedValue}`;
    let parsed: URL;
    try {
      parsed = new URL(withScheme);
    } catch {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.unsafeOrInvalidUrl };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.unsafeOrInvalidUrl };
    }
    if (parsed.username || parsed.password || parsed.port) {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.unsafeOrInvalidUrl };
    }

    const hostname = parsed.hostname.toLowerCase();
    if (isIpOrLocalhost(hostname)) {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.unsafeOrInvalidUrl };
    }

    if (!cfg.allowedHosts.includes(hostname)) {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.linkHostMismatch };
    }

    const pathname = parsed.pathname.replace(/\/{2,}/g, '/');
    const isFbProfilePhp = platform === 'Facebook' && pathname.toLowerCase() === '/profile.php' && Boolean(parsed.searchParams.get('id'));
    if ((!pathname || pathname === '/') && !isFbProfilePhp) {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl };
    }

    // Reject reserved non-profile paths
    const firstSeg = pathname.split('/').filter(Boolean)[0]?.toLowerCase() || '';
    if (['login', 'signin', 'signup', 'oauth', 'settings', 'account', 'accounts', 'share', 'sharer', 'sharer.php', 'p', 'reel', 'reels', 'watch', 'explore', 'search', 'intent'].includes(firstSeg)) {
      return { valid: false, error: 'Please provide a direct business profile or page link.' };
    }

    // Normalize protocol to https and strip tracking query params (keep Facebook profile.php?id=...)
    const normalizedUrlObj = new URL(`https://${hostname}${pathname}`);
    if (isFbProfilePhp) {
      const id = parsed.searchParams.get('id') || '';
      if (!/^\d+$/.test(id)) {
        return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.unsafeOrInvalidUrl };
      }
      normalizedUrlObj.searchParams.set('id', id);
    }

    const extractedHandle = isFbProfilePhp
      ? `id:${parsed.searchParams.get('id')}`
      : extractHandleFromPath(platform, pathname);
    if (!extractedHandle) {
      return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl };
    }

    return {
      valid: true,
      platform,
      submittedValue,
      handle: extractedHandle,
      normalizedUrl: normalizedUrlObj.toString().replace(/\/+$/, platform === 'Instagram' ? '/' : ''),
    };
  }

  // Handle / username flow
  if (/\s/.test(submittedValue)) {
    return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.invalidHandle };
  }
  const cleanHandle = submittedValue.replace(/^@+/, '').replace(/\/+$/, '');
  if (!cfg.handlePattern.test(cleanHandle)) {
    return { valid: false, error: SOCIAL_VALIDATION_MESSAGES.invalidHandle };
  }

  const normalizedUrl = cfg.buildUrl(cleanHandle);
  const displayHandle = cfg.displayHandlePrefix ? `@${cleanHandle}` : cleanHandle;

  return {
    valid: true,
    platform,
    submittedValue,
    handle: displayHandle,
    normalizedUrl,
  };
}

export interface TwoSocialAccountsValidationResult {
  valid: boolean;
  formError?: string;
  fieldErrors: {
    platform1?: string;
    value1?: string;
    platform2?: string;
    value2?: string;
  };
  accounts?: [NormalizedSocialAccountRecord, NormalizedSocialAccountRecord];
}

export function validateTwoDistinctSocialAccounts(
  account1: SocialAccountInput | null | undefined,
  account2: SocialAccountInput | null | undefined,
  options?: {
    existingIds?: [string?, string?];
    submittedAt?: string;
  }
): TwoSocialAccountsValidationResult {
  const fieldErrors: TwoSocialAccountsValidationResult['fieldErrors'] = {};
  const submittedAt = options?.submittedAt || new Date().toISOString();

  const rawP1 = account1?.platform;
  const rawV1 = account1?.value ?? account1?.handleOrUrl ?? account1?.url ?? account1?.handle;
  const rawP2 = account2?.platform;
  const rawV2 = account2?.value ?? account2?.handleOrUrl ?? account2?.url ?? account2?.handle;

  const p1 = normalizeSocialPlatformName(rawP1);
  const p2 = normalizeSocialPlatformName(rawP2);

  if (!p1) {
    fieldErrors.platform1 = SOCIAL_VALIDATION_MESSAGES.selectPlatform;
  }
  if (!String(rawV1 ?? '').trim()) {
    fieldErrors.value1 = SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl;
  }

  if (!p2) {
    fieldErrors.platform2 = SOCIAL_VALIDATION_MESSAGES.selectPlatform;
  }
  if (!String(rawV2 ?? '').trim()) {
    fieldErrors.value2 = SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl;
  }

  if (p1 && p2 && p1 === p2) {
    fieldErrors.platform2 = SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms;
    return {
      valid: false,
      formError: SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms,
      fieldErrors,
    };
  }

  const parsed1 = p1 && String(rawV1 ?? '').trim() ? parseAndValidateSocialAccount(p1, rawV1) : null;
  if (parsed1 && !parsed1.valid) {
    fieldErrors.value1 = parsed1.error;
  }
  const parsed2 = p2 && String(rawV2 ?? '').trim() ? parseAndValidateSocialAccount(p2, rawV2) : null;
  if (parsed2 && !parsed2.valid) {
    fieldErrors.value2 = parsed2.error;
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !parsed1?.valid ||
    !parsed2?.valid ||
    !parsed1.platform ||
    !parsed2.platform ||
    !parsed1.normalizedUrl ||
    !parsed2.normalizedUrl ||
    !parsed1.handle ||
    !parsed2.handle
  ) {
    const firstError =
      fieldErrors.platform1 ||
      fieldErrors.value1 ||
      fieldErrors.platform2 ||
      fieldErrors.value2 ||
      SOCIAL_VALIDATION_MESSAGES.fieldRequired;
    return {
      valid: false,
      formError: firstError,
      fieldErrors,
    };
  }

  if (parsed1.normalizedUrl.toLowerCase() === parsed2.normalizedUrl.toLowerCase()) {
    fieldErrors.value2 = SOCIAL_VALIDATION_MESSAGES.duplicateAccount;
    return {
      valid: false,
      formError: SOCIAL_VALIDATION_MESSAGES.duplicateAccount,
      fieldErrors,
    };
  }

  const mkRecord = (
    idx: 0 | 1,
    p: Required<Pick<ParsedSocialAccountResult, 'platform' | 'submittedValue' | 'handle' | 'normalizedUrl'>>
  ): NormalizedSocialAccountRecord => ({
    id: options?.existingIds?.[idx] || `soc-${idx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    platform: p.platform,
    submittedValue: p.submittedValue,
    handle: p.handle,
    handleOrUrl: p.submittedValue,
    url: p.normalizedUrl,
    normalizedUrl: p.normalizedUrl,
    submittedAt,
    verificationStatus: 'pending',
    verifiedStatus: 'pending',
    verified: false,
    verifiedByUid: null,
    verifiedAt: null,
    reviewNote: null,
  });

  return {
    valid: true,
    fieldErrors: {},
    accounts: [
      mkRecord(0, parsed1 as Required<Pick<ParsedSocialAccountResult, 'platform' | 'submittedValue' | 'handle' | 'normalizedUrl'>>),
      mkRecord(1, parsed2 as Required<Pick<ParsedSocialAccountResult, 'platform' | 'submittedValue' | 'handle' | 'normalizedUrl'>>),
    ],
  };
}

/**
 * Validates an array of submitted social account entries for vendor registration or re-verification.
 * Requires at least two valid entries representing two different supported platforms.
 */
export function validateVendorSocialAccountsArray(
  rawList: Array<SocialAccountInput> | null | undefined,
  options?: { submittedAt?: string }
): {
  valid: boolean;
  error?: string;
  accounts?: NormalizedSocialAccountRecord[];
} {
  const list = Array.isArray(rawList) ? rawList : [];
  if (list.length === 0) {
    return { valid: false, error: 'Please provide two different social media accounts for verification.' };
  }
  if (list.length === 1) {
    const first = parseAndValidateSocialAccount(
      list[0]?.platform,
      list[0]?.value ?? list[0]?.handleOrUrl ?? list[0]?.url ?? list[0]?.handle
    );
    if (!first.valid) {
      return { valid: false, error: first.error || SOCIAL_VALIDATION_MESSAGES.provideHandleOrUrl };
    }
    return {
      valid: false,
      error: 'A second social media account on a different platform is required.',
    };
  }

  const submittedAt = options?.submittedAt || new Date().toISOString();
  const seenPlatforms = new Set<SocialPlatformId>();
  const seenUrls = new Set<string>();
  const normalized: NormalizedSocialAccountRecord[] = [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    const parsed = parseAndValidateSocialAccount(
      item?.platform,
      item?.value ?? item?.handleOrUrl ?? item?.url ?? item?.handle
    );
    if (!parsed.valid || !parsed.platform || !parsed.normalizedUrl || !parsed.handle || !parsed.submittedValue) {
      return {
        valid: false,
        error: parsed.error || SOCIAL_VALIDATION_MESSAGES.fieldRequired,
      };
    }
    if (seenPlatforms.has(parsed.platform)) {
      return {
        valid: false,
        error: SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms,
      };
    }
    const lowerUrl = parsed.normalizedUrl.toLowerCase();
    if (seenUrls.has(lowerUrl)) {
      return {
        valid: false,
        error: SOCIAL_VALIDATION_MESSAGES.duplicateAccount,
      };
    }
    seenPlatforms.add(parsed.platform);
    seenUrls.add(lowerUrl);
    normalized.push({
      id: `soc-${i + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      platform: parsed.platform,
      submittedValue: parsed.submittedValue,
      handle: parsed.handle,
      handleOrUrl: parsed.submittedValue,
      url: parsed.normalizedUrl,
      normalizedUrl: parsed.normalizedUrl,
      submittedAt,
      verificationStatus: 'pending',
      verifiedStatus: 'pending',
      verified: false,
      verifiedByUid: null,
      verifiedAt: null,
      reviewNote: null,
    });
  }

  if (seenPlatforms.size < 2) {
    return {
      valid: false,
      error: SOCIAL_VALIDATION_MESSAGES.mustBeDifferentPlatforms,
    };
  }

  return { valid: true, accounts: normalized };
}

export interface SocialComplianceEvaluation {
  hasTwoDistinctPlatforms: boolean;
  verifiedDistinctCount: number;
  pendingCount: number;
  unableToVerifyCount: number;
  distinctPlatforms: SocialPlatformId[];
  canApprove: boolean;
  blockerReason: string | null;
}

/**
 * Evaluates whether a vendor application's stored social accounts satisfy the
 * approval gate: at least 2 distinct supported platforms, and at least 2
 * distinct accounts explicitly verified by admin.
 */
export function evaluateApplicationSocialCompliance(
  socialLinks: Array<Record<string, any>> | null | undefined
): SocialComplianceEvaluation {
  const list = Array.isArray(socialLinks) ? socialLinks : [];
  const byPlatform = new Map<SocialPlatformId, SocialAccountVerificationStatus>();
  let pendingCount = 0;
  let unableToVerifyCount = 0;

  for (const raw of list) {
    const platform = normalizeSocialPlatformName(raw?.platform);
    const value = String(raw?.url || raw?.normalizedUrl || raw?.handle || raw?.handleOrUrl || '').trim();
    if (!platform || !value) continue;
    const status = normalizeSocialAccountStatus(
      raw?.verificationStatus ?? raw?.verifiedStatus,
      Boolean(raw?.verified)
    );
    if (status === 'pending') pendingCount += 1;
    if (status === 'unable_to_verify') unableToVerifyCount += 1;
    const existing = byPlatform.get(platform);
    if (!existing || status === 'verified') {
      byPlatform.set(platform, status);
    }
  }

  const distinctPlatforms = Array.from(byPlatform.keys());
  const verifiedDistinctCount = Array.from(byPlatform.values()).filter((s) => s === 'verified').length;
  const hasTwoDistinctPlatforms = distinctPlatforms.length >= 2;
  const canApprove = hasTwoDistinctPlatforms && verifiedDistinctCount >= 2;

  let blockerReason: string | null = null;
  if (distinctPlatforms.length === 0) {
    blockerReason = 'Approval blocked: vendor has not submitted two social media accounts on different platforms.';
  } else if (distinctPlatforms.length === 1) {
    blockerReason = 'Approval blocked: vendor must provide a second social media account on a different platform.';
  } else if (verifiedDistinctCount < 2) {
    blockerReason = `Approval blocked: both mandatory social media accounts must be marked Verified before approval (${verifiedDistinctCount}/2 verified).`;
  }

  return {
    hasTwoDistinctPlatforms,
    verifiedDistinctCount,
    pendingCount,
    unableToVerifyCount,
    distinctPlatforms,
    canApprove,
    blockerReason,
  };
}

export type LegacySocialAuditCategory =
  | 'compliant_two_distinct'
  | 'legacy_single_account'
  | 'legacy_duplicate_platform'
  | 'legacy_no_accounts';

export function classifyLegacySocialRecord(
  socialLinks: Array<Record<string, any>> | null | undefined,
  internalInstagramPrimary?: string | null,
  internalInstagramSecondary?: string | null
): {
  category: LegacySocialAuditCategory;
  totalEntries: number;
  distinctPlatformCount: number;
  platforms: string[];
} {
  const list = Array.isArray(socialLinks) ? socialLinks : [];
  const platforms: string[] = [];
  const distinct = new Set<string>();

  for (const item of list) {
    const rawUrl = String(item?.url || item?.normalizedUrl || item?.handle || item?.handleOrUrl || '').trim();
    if (!rawUrl) continue;
    const normPlatform = normalizeSocialPlatformName(item?.platform) || String(item?.platform || 'Unknown').trim();
    platforms.push(normPlatform);
    distinct.add(normPlatform.toLowerCase());
  }

  // Account for legacy Instagram handle columns when socialLinks array is empty
  if (platforms.length === 0) {
    if (String(internalInstagramPrimary || '').trim()) {
      platforms.push('Instagram');
      distinct.add('instagram');
    }
    if (String(internalInstagramSecondary || '').trim()) {
      platforms.push('Instagram');
      distinct.add('instagram');
    }
  }

  if (platforms.length === 0) {
    return {
      category: 'legacy_no_accounts',
      totalEntries: 0,
      distinctPlatformCount: 0,
      platforms,
    };
  }
  if (distinct.size >= 2) {
    return {
      category: 'compliant_two_distinct',
      totalEntries: platforms.length,
      distinctPlatformCount: distinct.size,
      platforms,
    };
  }
  if (platforms.length >= 2 && distinct.size === 1) {
    return {
      category: 'legacy_duplicate_platform',
      totalEntries: platforms.length,
      distinctPlatformCount: 1,
      platforms,
    };
  }
  return {
    category: 'legacy_single_account',
    totalEntries: 1,
    distinctPlatformCount: 1,
    platforms,
  };
}
