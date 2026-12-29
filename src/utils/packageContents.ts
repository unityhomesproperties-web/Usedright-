import { DeviceListing } from '../types/marketplace';

export type PackageContentKind =
  | 'combo_deal'
  | 'starter_pack'
  | 'device_with_extras'
  | 'device_only';

export interface ResolvedPackageContents {
  kind: PackageContentKind;
  hasAdditionalItems: boolean;
  showWhatsIncludedSection: boolean;
  summaryLabel: string;
  items: string[];
  freeGiftTitle: string | null;
}

const DEVICE_ONLY_PATTERN =
  /^(?:(?:pre-?owned|used|refurbished)\s+)?(?:device|phone|handset|unit|laptop|tablet|camera|console|watch|item)\s*(?:only)?(?:\s*\([^)]*\))?\.?$/i;

const GENERIC_PLACEHOLDER_PATTERN =
  /^(?:see\s+vendor\s+box\s+inclusions|none|n\/a|nil|nothing(?:\s+else)?|no\s+(?:extra|additional)\s+(?:items|accessories)|device\s*\+\s*[\w\s-]+warranty)\.?$/i;

export function isDeviceOnlyDescription(raw?: string | null): boolean {
  const clean = (raw || '').trim();
  if (!clean) return true;
  if (DEVICE_ONLY_PATTERN.test(clean)) return true;
  if (GENERIC_PLACEHOLDER_PATTERN.test(clean)) return true;
  return false;
}

function splitIncludedText(raw: string): string[] {
  const clean = raw.trim().replace(/\.$/, '');
  if (!clean) return [];
  const normalized = clean
    .replace(/\r?\n+/g, ',')
    .replace(/\s+\+\s+/g, ',')
    .replace(/,\s+and\s+/gi, ',')
    .replace(/\s+and\s+/gi, ',');
  return normalized
    .split(',')
    .map((part) => part.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean);
}

export function resolveListingPackageContents(
  listing: Partial<
    Pick<
      DeviceListing,
      | 'title'
      | 'promoBadge'
      | 'bundleItems'
      | 'accessoriesIncluded'
      | 'structuredDescription'
      | 'freeGift'
    >
  >
): ResolvedPackageContents {
  const bundleItems = Array.isArray(listing.bundleItems) ? listing.bundleItems : [];
  const isComboDeal = bundleItems.length >= 2;

  const badge = (listing.promoBadge || '').trim().toUpperCase();
  const titleLower = (listing.title || '').trim().toLowerCase();
  const isStarterPack =
    !isComboDeal && (badge === 'STARTER PACK' || titleLower.includes('starter pack'));

  const freeGiftTitle =
    listing.freeGift?.eligible && listing.freeGift.title?.trim()
      ? listing.freeGift.title.trim()
      : null;

  const explicitArray = Array.isArray(listing.accessoriesIncluded)
    ? listing.accessoriesIncluded.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  const rawIncludedText = (listing.structuredDescription?.includedItems || '').trim();
  const textHasExtras = !isDeviceOnlyDescription(rawIncludedText);

  if (isComboDeal) {
    const names = bundleItems.map((bi) => bi.title.trim()).filter(Boolean);
    return {
      kind: 'combo_deal',
      hasAdditionalItems: true,
      showWhatsIncludedSection: true,
      summaryLabel: textHasExtras ? rawIncludedText : names.join(' + '),
      items: names,
      freeGiftTitle,
    };
  }

  if (isStarterPack) {
    const parsedItems =
      explicitArray.length > 0
        ? explicitArray
        : textHasExtras
          ? splitIncludedText(rawIncludedText)
          : [];
    return {
      kind: 'starter_pack',
      hasAdditionalItems: parsedItems.length > 0 || Boolean(freeGiftTitle),
      showWhatsIncludedSection: true,
      summaryLabel:
        rawIncludedText ||
        (parsedItems.length > 0 ? parsedItems.join(', ') : 'Starter pack items'),
      items: parsedItems,
      freeGiftTitle,
    };
  }

  if (explicitArray.length > 0 || textHasExtras || freeGiftTitle) {
    const items =
      explicitArray.length > 0
        ? explicitArray
        : textHasExtras
          ? splitIncludedText(rawIncludedText)
          : [];
    return {
      kind: 'device_with_extras',
      hasAdditionalItems: items.length > 0 || Boolean(freeGiftTitle),
      showWhatsIncludedSection: true,
      summaryLabel: textHasExtras
        ? rawIncludedText
        : items.length > 0
          ? items.join(', ')
          : freeGiftTitle || 'Device only',
      items,
      freeGiftTitle,
    };
  }

  return {
    kind: 'device_only',
    hasAdditionalItems: false,
    showWhatsIncludedSection: false,
    summaryLabel: 'Device only',
    items: [],
    freeGiftTitle: null,
  };
}
