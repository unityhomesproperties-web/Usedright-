import {
  AccessoryItem,
  CosmeticGrade,
  DeviceListing,
  DisclosedFault,
  FunctionalTestStatus,
  PhoneConditionReport,
  ProductVariation,
} from '../types/marketplace';
import {
  buildConditionStatement,
  filterActualDisclosedIssues,
  getEffectiveFunctionalStatus,
  hasFaceIdOrBiometricFault,
  hasReplacedScreen,
  isNonCosmeticDisclosedIssue,
  qualifiesForWorksLikeNew,
} from './deviceCondition';
import {
  IPHONE_12_VARIATIONS,
  IPHONE_13_PRO_VARIATIONS,
  MACBOOK_PRO_M2_VARIATIONS,
} from '../data/variationsData';
import { formatCustomerConditionLabel } from './deviceSpecs';

export type ConfiguratorGradeKey = 'Grade C' | 'Grade B' | 'Grade A';

export interface GradeOptionCard {
  grade: ConfiguratorGradeKey;
  title: string;
  badgeLabel: string;
  description: string;
  priceDelta: number;
  price: number;
  stock: number;
  batteryHealth: number;
  disclosedIssues: DisclosedFault[];
  screenOriginality: string;
  faceIdStatus: 'Working' | 'Not working';
  cosmeticNotes: string;
  worksLikeNewEligible: boolean;
  functionalStatus: FunctionalTestStatus;
}

export interface ColorOptionConfig {
  name: string;
  hex: string;
  images: string[];
  gradeStock: Record<ConfiguratorGradeKey, number>;
}

export interface ModelConfigOption {
  id: 'iphone-15-pro-128' | 'iphone-15-pro-max-256';
  shortLabel: string;
  title: string;
  storage: string;
  screenSize: string;
  chipset: string;
  baseGradeCPrice: number;
  retailReferencePrice: number;
  rating: number;
  reviewCount: number;
  colors: ColorOptionConfig[];
}

export interface PriceHistoryPoint {
  month: string;
  label: string;
  usedRightPrice: number;
  retailPrice: number;
}

export interface ComparisonDeviceCandidate {
  id: string;
  title: string;
  storage: string;
  grade: string;
  price: number;
  batteryHealth: string;
  screenOriginality: string;
  biometricsAndIssues: string;
  simStatus: string;
  warrantyDays: number;
  image?: string;
}

export interface ComparisonSpecRow {
  label: string;
  values: string[];
}

export const GRADE_OFFSETS: Record<ConfiguratorGradeKey, number> = {
  'Grade C': 0,
  'Grade B': 45000,
  'Grade A': 90000,
};

export const GRADE_COPY: Record<
  ConfiguratorGradeKey,
  { title: string; badgeLabel: string; description: string; appearanceDescription: string }
> = {
  'Grade C': {
    title: 'Good (Grade C)',
    badgeLabel: 'Good',
    description: 'Visible scratches, dents or signs of use. Works like new.',
    appearanceDescription:
      'Visible scratches, dents or signs of use. May show noticeable cosmetic marks while passing functionality checks.',
  },
  'Grade B': {
    title: 'Very Good (Grade B)',
    badgeLabel: 'Very Good',
    description: 'Minor scratches or cosmetic marks. Works like new.',
    appearanceDescription:
      'Minor scratches or cosmetic marks. Small signs of previous use while maintaining a clean appearance.',
  },
  'Grade A': {
    title: 'Excellent (Grade A)',
    badgeLabel: 'Excellent',
    description: 'Nearly flawless appearance. Works like new.',
    appearanceDescription:
      'Nearly flawless appearance. Very little visible cosmetic wear.',
  },
};

export const COLOR_SWATCH_MAP: Record<string, string> = {
  'space black': '#1F1F23',
  'natural titanium': '#9E9A93',
  'white titanium': '#F2F1EE',
  'desert titanium': '#C8A984',
  'blue': '#3B6E9C',
  'sierra blue': '#7FA4C4',
  'black': '#1D1D1F',
  'graphite': '#4A4A4F',
  'white': '#F4F4F5',
  'pacific blue': '#2F4D5C',
  'space gray': '#585B60',
  'silver': '#D4D6D9',
  'midnight': '#232732',
  'obsidian black': '#1E2024',
  'phantom black': '#1B1B1E',
  'ultramarine': '#4166F5',
  'teal': '#2B8A88',
  'pink': '#F4A6C1',
  'starlight': '#F4EFEA',
};

export function resolveColorHex(colorName: string): string {
  const key = colorName.trim().toLowerCase();
  if (COLOR_SWATCH_MAP[key]) return COLOR_SWATCH_MAP[key];
  if (key.includes('black') || key.includes('dark') || key.includes('graphite')) return '#222226';
  if (key.includes('white') || key.includes('silver') || key.includes('pearl')) return '#F2F2F4';
  if (key.includes('blue')) return '#3B6E9C';
  if (key.includes('gold') || key.includes('desert') || key.includes('bronze')) return '#C8A984';
  if (key.includes('titanium') || key.includes('gray') || key.includes('grey')) return '#8F8C86';
  if (key.includes('green')) return '#4B6B5A';
  if (key.includes('purple')) return '#A981FF';
  return '#716B7B';
}

export function getGradePrice(baseGradeCPrice: number, grade: ConfiguratorGradeKey): number {
  return baseGradeCPrice + GRADE_OFFSETS[grade];
}

export function buildFlagshipGradeOptions(
  model: ModelConfigOption,
  selectedColor: ColorOptionConfig
): GradeOptionCard[] {
  const isProMax = model.id === 'iphone-15-pro-max-256';
  const gradeCIssues: DisclosedFault[] = isProMax
    ? [
        {
          label: 'Face ID not working — passcode unlock only',
          description:
            'TrueDepth sensor has been disabled after glass alignment; 6-digit passcode and Apple Pay PIN unlock work reliably (battery health 82%).',
          isCritical: true,
        },
      ]
    : [
        {
          label: 'Visible light frame marks near charging port',
          description:
            'Two shallow scuffs on lower titanium frame from previous case removal; screen glass is intact and battery health is 82%.',
          isCritical: false,
        },
      ];

  const gradeBIssues: DisclosedFault[] = [
    {
      label: 'Minor cosmetic marks on titanium rail',
      description:
        'Faint hairline wear around camera ring or side frame visible under direct light; all cameras, Face ID, and display tested 100% working.',
      isCritical: false,
    },
  ];

  return [
    {
      grade: 'Grade C',
      title: GRADE_COPY['Grade C'].title,
      badgeLabel: GRADE_COPY['Grade C'].badgeLabel,
      description: isProMax
        ? 'Visible scratches, dents or signs of use. Other tested functions work as expected. Face ID is not working.'
        : GRADE_COPY['Grade C'].description,
      priceDelta: GRADE_OFFSETS['Grade C'],
      price: getGradePrice(model.baseGradeCPrice, 'Grade C'),
      stock: selectedColor.gradeStock['Grade C'],
      batteryHealth: 82,
      disclosedIssues: gradeCIssues,
      screenOriginality: 'Original, verified',
      faceIdStatus: isProMax ? 'Not working' : 'Working',
      cosmeticNotes: 'Visible scratches on titanium edges and back matte glass; screen responds cleanly.',
      worksLikeNewEligible: !isProMax,
      functionalStatus: isProMax ? 'Functional With Disclosed Limitations' : 'Fully Functional',
    },
    {
      grade: 'Grade B',
      title: GRADE_COPY['Grade B'].title,
      badgeLabel: GRADE_COPY['Grade B'].badgeLabel,
      description: GRADE_COPY['Grade B'].description,
      priceDelta: GRADE_OFFSETS['Grade B'],
      price: getGradePrice(model.baseGradeCPrice, 'Grade B'),
      stock: selectedColor.gradeStock['Grade B'],
      batteryHealth: 89,
      disclosedIssues: gradeBIssues,
      screenOriginality: 'Original, verified',
      faceIdStatus: 'Working',
      cosmeticNotes: 'Light micro-marks only visible within 15cm; display and lenses spotless.',
      worksLikeNewEligible: true,
      functionalStatus: 'Fully Functional',
    },
    {
      grade: 'Grade A',
      title: GRADE_COPY['Grade A'].title,
      badgeLabel: GRADE_COPY['Grade A'].badgeLabel,
      description: GRADE_COPY['Grade A'].description,
      priceDelta: GRADE_OFFSETS['Grade A'],
      price: getGradePrice(model.baseGradeCPrice, 'Grade A'),
      stock: selectedColor.gradeStock['Grade A'],
      batteryHealth: 95,
      disclosedIssues: [],
      screenOriginality: 'Original, verified',
      faceIdStatus: 'Working',
      cosmeticNotes: 'Nearly indistinguishable from open-box retail unit; zero screen or lens wear.',
      worksLikeNewEligible: true,
      functionalStatus: 'Fully Functional',
    },
  ];
}

export function buildGenericGradeOptions(
  listing: DeviceListing,
  selectedColorName: string,
  variations: ProductVariation[]
): GradeOptionCard[] {
  const colorVars = variations.filter(
    (v) => v.color.toLowerCase() === selectedColorName.toLowerCase()
  );

  // Derive realistic base Grade C price from listing's current grade/price
  const basePrice =
    listing.cosmeticGrade === 'Grade C'
      ? listing.price
      : listing.cosmeticGrade === 'Grade B'
      ? Math.max(50000, listing.price - GRADE_OFFSETS['Grade B'])
      : Math.max(50000, listing.price - GRADE_OFFSETS['Grade A']);

  const grades: ConfiguratorGradeKey[] = ['Grade C', 'Grade B', 'Grade A'];
  return grades.map((grade) => {
    const matchedVar = colorVars.find((v) => v.grade === grade);
    const matchesBaseListing =
      grade === listing.cosmeticGrade &&
      (selectedColorName.toLowerCase() === listing.color.toLowerCase() || colorVars.length === 0);

    const price = matchedVar?.price ?? getGradePrice(basePrice, grade);
    const stock = matchedVar
      ? matchedVar.isAvailable
        ? matchedVar.stockQuantity
        : 0
      : matchesBaseListing
      ? listing.stockQuantity ?? 1
      : grade === 'Grade A' && selectedColorName.toLowerCase().includes('white')
      ? 0
      : 1;

    const baseFaultStrings = filterActualDisclosedIssues(listing.disclosedFaults);
    const listingDisclosedFaults: DisclosedFault[] =
      listing.disclosedFaultsList && listing.disclosedFaultsList.length > 0
        ? listing.disclosedFaultsList.filter((f) => filterActualDisclosedIssues([f.label]).length > 0)
        : baseFaultStrings.map((f) => ({ label: f, description: f }));

    const nonCosmeticListingFaults = listingDisclosedFaults.filter((f) =>
      isNonCosmeticDisclosedIssue(f.label)
    );

    const cosmeticFallbackFaults: DisclosedFault[] =
      grade === 'Grade C'
        ? [
            {
              label: 'Visible cosmetic scratches or signs of use',
              description:
                'Noticeable marks on outer chassis or frame; internal hardware checked separately.',
            },
          ]
        : grade === 'Grade B'
        ? [
            {
              label: 'Minor cosmetic marks on frame',
              description: 'Small surface signs of previous use while maintaining a clean appearance.',
            },
          ]
        : [];

    const varFaults: DisclosedFault[] =
      filterActualDisclosedIssues(matchedVar?.disclosedFaults).map((f) => ({
        label: f,
        description: matchedVar?.conditionSummary || f,
      })) || [];

    const mergedRawIssues: DisclosedFault[] =
      varFaults.length > 0
        ? [...nonCosmeticListingFaults, ...varFaults]
        : matchesBaseListing && listingDisclosedFaults.length > 0
        ? listingDisclosedFaults
        : [...nonCosmeticListingFaults, ...(grade === 'Grade C' && listingDisclosedFaults.length > 0 ? listingDisclosedFaults : cosmeticFallbackFaults)];

    const resolvedIssues: DisclosedFault[] = [];
    for (const issue of mergedRawIssues) {
      if (!resolvedIssues.some((x) => x.label.toLowerCase() === issue.label.toLowerCase())) {
        resolvedIssues.push(issue);
      }
    }

    const phoneReport = listing.conditionReport as PhoneConditionReport | undefined;
    const effectiveScreenOrig = matchedVar?.screenReplaced
      ? 'Screen replaced (tested)'
      : hasReplacedScreen(listing, matchedVar)
      ? 'Screen replaced (tested)'
      : phoneReport?.screenOriginality || 'Original, verified';

    const faceIdFault = hasFaceIdOrBiometricFault(
      listing,
      matchedVar,
      undefined,
      resolvedIssues.map((i) => i.label)
    );

    const qualInput = {
      listing,
      variation: matchedVar,
      gradeOverride: grade,
      screenOriginalityOverride: effectiveScreenOrig,
      faceIdOverride: (faceIdFault ? 'Not working' : 'Working') as 'Working' | 'Not working',
      disclosedLabelsOverride: resolvedIssues.map((i) => i.label),
    };

    const worksLikeNewEligible = qualifiesForWorksLikeNew(qualInput);
    const functionalStatus = getEffectiveFunctionalStatus(qualInput);
    const qualifiedDescription = buildConditionStatement(qualInput);

    return {
      grade,
      title: GRADE_COPY[grade].title,
      badgeLabel: GRADE_COPY[grade].badgeLabel,
      description: qualifiedDescription,
      priceDelta: GRADE_OFFSETS[grade],
      price,
      stock,
      batteryHealth:
        matchedVar?.batteryHealth ??
        listing.batteryHealth ??
        phoneReport?.batteryHealth ??
        0,
      disclosedIssues: resolvedIssues,
      screenOriginality: effectiveScreenOrig,
      faceIdStatus: faceIdFault ? 'Not working' : 'Working',
      cosmeticNotes:
        matchedVar?.conditionSummary ||
        listing.cosmeticDescription ||
        GRADE_COPY[grade].appearanceDescription,
      worksLikeNewEligible,
      functionalStatus,
    };
  });
}

export interface GenuineUnitOption {
  id: string;
  variation?: ProductVariation;
  grade: ConfiguratorGradeKey;
  title: string;
  badgeLabel: string;
  unitLabel?: string;
  storage: string;
  color: string;
  price: number;
  originalPrice?: number;
  stock: number;
  isAvailable: boolean;
  batteryHealth: number;
  disclosedIssues: DisclosedFault[];
  screenOriginality: string;
  faceIdStatus: 'Working' | 'Not working';
  cosmeticNotes: string;
  worksLikeNewEligible: boolean;
  functionalStatus: FunctionalTestStatus;
  description: string;
  images: string[];
}

export interface GenuineStorageOption {
  value: string;
  minPrice: number;
  totalStock: number;
  isAvailable: boolean;
}

export interface GenuineColorOption {
  name: string;
  hex: string;
  images: string[];
  totalStockAllStorages: number;
  stockInActiveStorage: number;
  isAvailableInActiveStorage: boolean;
  isAvailableAnywhere: boolean;
}

export function getEffectiveListingVariations(listing: DeviceListing): ProductVariation[] {
  if (listing.variations && listing.variations.length > 0) return listing.variations;
  if (listing.id === 'dev-phone-10') return IPHONE_12_VARIATIONS;
  if (listing.id === 'dev-phone-2') return IPHONE_13_PRO_VARIATIONS;
  if (listing.id === 'dev-laptop-1') return MACBOOK_PRO_M2_VARIATIONS;
  return [];
}

const GADGET_CATEGORY_SET = new Set<string>([
  'laptops',
  'tablets',
  'smartwatches',
  'audio',
  'gaming',
  'cameras',
]);

export function isGadgetCategory(category: string): boolean {
  return GADGET_CATEGORY_SET.has((category || '').toLowerCase());
}

export function isCustomisedListing(listing: DeviceListing): boolean {
  return Boolean(listing.isCustomised || listing.customisationSpec);
}

export function isBodyReplacedListing(listing: DeviceListing): boolean {
  return Boolean(listing.isBodyReplaced || listing.replacedBodySpec?.hasReplacedBody);
}

export interface ListingStartingPriceSummary {
  price: number;
  hasMultipleOptions: boolean;
  hasMultiplePrices: boolean;
  availableCount: number;
  availableGrades: CosmeticGrade[];
  hasInStockVariations: boolean;
  totalVariationStock: number;
}

export function getVariationAvailableStock(variation: ProductVariation): number {
  if (variation.disabled || variation.isAvailable === false) return 0;
  const raw = Math.max(0, Math.floor(variation.stockQuantity ?? 0));
  const reserved = Math.max(0, Math.floor(variation.reservedQuantity ?? 0));
  return Math.max(0, raw - reserved);
}

export function getListingStartingPrice(listing: DeviceListing): ListingStartingPriceSummary {
  const vars = getEffectiveListingVariations(listing);
  if (vars.length === 0) {
    const rawStock = listing.stockQuantity ?? listing.totalStock ?? (listing.isSold ? 0 : 1);
    const reserved = Math.max(0, Math.floor(listing.reservedQuantity ?? 0));
    const stock = listing.status === 'Active' ? Math.max(0, rawStock - reserved) : 0;
    return {
      price: listing.price,
      hasMultipleOptions: false,
      hasMultiplePrices: false,
      availableCount: stock > 0 ? 1 : 0,
      availableGrades: [listing.cosmeticGrade],
      hasInStockVariations: stock > 0,
      totalVariationStock: Math.max(0, stock),
    };
  }

  const enabled = vars.filter((v) => !v.disabled);
  const available = enabled.filter((v) => getVariationAvailableStock(v) > 0);
  const pool = available.length > 0 ? available : enabled.length > 0 ? enabled : vars;
  const prices = pool.map((v) => v.price).filter((p) => Number.isFinite(p) && p > 0);
  const minPrice = prices.length > 0 ? Math.min(...prices) : listing.price;
  const distinctPrices = new Set(prices);
  const gradeOrder: CosmeticGrade[] = ['Grade A', 'Grade B', 'Grade C', 'Grade D'];
  const presentGrades = gradeOrder.filter((g) =>
    pool.some((v) => (v.grade || v.cosmeticGrade) === g)
  );
  const totalVariationStock = available.reduce(
    (sum, v) => sum + getVariationAvailableStock(v),
    0
  );

  return {
    price: minPrice,
    hasMultipleOptions: pool.length > 1 || distinctPrices.size > 1,
    hasMultiplePrices: distinctPrices.size > 1,
    availableCount: available.length,
    availableGrades: presentGrades.length > 0 ? presentGrades : [listing.cosmeticGrade],
    hasInStockVariations: available.length > 0,
    totalVariationStock,
  };
}

function parseStorageSortGb(storage: string): number {
  const m = (storage || '').match(/(\d+(?:\.\d+)?)\s*(tb|gb)/i);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const n = parseFloat(m[1]);
  return m[2].toLowerCase() === 'tb' ? n * 1024 : n;
}

function normalizeConfiguratorGrade(grade?: string): ConfiguratorGradeKey {
  if (grade === 'Grade A' || grade === 'Grade B' || grade === 'Grade C') return grade;
  return 'Grade B';
}

export function buildGenuineUnitOption(
  listing: DeviceListing,
  variation?: ProductVariation
): GenuineUnitOption {
  const grade = normalizeConfiguratorGrade(variation?.grade || variation?.cosmeticGrade || listing.cosmeticGrade);
  const phoneReport = listing.conditionReport as PhoneConditionReport | undefined;

  const baseFaultStrings = filterActualDisclosedIssues(listing.disclosedFaults);
  const listingDisclosedFaults: DisclosedFault[] =
    listing.disclosedFaultsList && listing.disclosedFaultsList.length > 0
      ? listing.disclosedFaultsList.filter((f) => filterActualDisclosedIssues([f.label]).length > 0)
      : baseFaultStrings.map((f) => ({ label: f, description: f }));

  const nonCosmeticListingFaults = listingDisclosedFaults.filter((f) =>
    isNonCosmeticDisclosedIssue(f.label)
  );

  const varFaults: DisclosedFault[] = variation
    ? filterActualDisclosedIssues(variation.disclosedFaults).map((f) => ({
        label: f,
        description: variation.conditionSummary || f,
      }))
    : [];

  const mergedRawIssues = variation
    ? varFaults.length > 0
      ? [...nonCosmeticListingFaults, ...varFaults]
      : nonCosmeticListingFaults
    : listingDisclosedFaults;

  const resolvedIssues: DisclosedFault[] = [];
  for (const issue of mergedRawIssues) {
    if (!resolvedIssues.some((x) => x.label.toLowerCase() === issue.label.toLowerCase())) {
      resolvedIssues.push(issue);
    }
  }

  const effectiveScreenOrig = variation?.screenReplaced
    ? 'Screen replaced (tested)'
    : hasReplacedScreen(listing, variation)
    ? 'Screen replaced (tested)'
    : phoneReport?.screenOriginality || 'Original, verified';

  const faceIdFault = hasFaceIdOrBiometricFault(
    listing,
    variation,
    undefined,
    resolvedIssues.map((i) => i.label)
  );

  const qualInput = {
    listing,
    variation,
    gradeOverride: grade,
    screenOriginalityOverride: effectiveScreenOrig,
    faceIdOverride: (faceIdFault ? 'Not working' : 'Working') as 'Working' | 'Not working',
    disclosedLabelsOverride: resolvedIssues.map((i) => i.label),
  };

  const worksLikeNewEligible = qualifiesForWorksLikeNew(qualInput);
  const functionalStatus = getEffectiveFunctionalStatus(qualInput);
  const description = buildConditionStatement(qualInput);
  const stock = variation
    ? variation.isAvailable
      ? Math.max(0, variation.stockQuantity)
      : 0
    : listing.status === 'Active'
    ? Math.max(0, listing.stockQuantity ?? 1)
    : 0;

  return {
    id: variation?.id || `single-${listing.id}`,
    variation,
    grade,
    title: GRADE_COPY[grade].title,
    badgeLabel: GRADE_COPY[grade].badgeLabel,
    unitLabel: variation?.unitLabel,
    storage: variation?.storage || listing.storage || listing.storageCapacity || 'Standard',
    color: variation?.color || listing.color,
    price: variation?.price ?? listing.price,
    originalPrice: variation?.originalPrice ?? listing.originalPrice ?? listing.originalEstimatedPrice,
    stock,
    isAvailable: stock > 0,
    batteryHealth:
      variation?.batteryHealth ??
      listing.batteryHealth ??
      phoneReport?.batteryHealth ??
      0,
    disclosedIssues: resolvedIssues,
    screenOriginality: effectiveScreenOrig,
    faceIdStatus: faceIdFault ? 'Not working' : 'Working',
    cosmeticNotes:
      variation?.conditionSummary ||
      listing.cosmeticDescription ||
      GRADE_COPY[grade].appearanceDescription,
    worksLikeNewEligible,
    functionalStatus,
    description,
    images: variation?.images?.length ? variation.images : listing.images || [],
  };
}

export function buildGenuineMultiVariationConfig(
  listing: DeviceListing,
  variations: ProductVariation[],
  selection: {
    selectedStorage?: string;
    selectedColorName?: string;
    selectedVariationId?: string;
  }
): {
  storages: GenuineStorageOption[];
  activeStorage: string;
  colors: GenuineColorOption[];
  activeColorName: string;
  unitOptions: GenuineUnitOption[];
  activeUnit: GenuineUnitOption;
} {
  const fallbackStorage = listing.storage || listing.storageCapacity || 'Standard';
  const withStorage = variations.map((v) => ({
    ...v,
    storage: v.storage || fallbackStorage,
  }));

  // 1. Storages genuinely present in variations
  const storageMap = new Map<string, ProductVariation[]>();
  for (const v of withStorage) {
    const arr = storageMap.get(v.storage) || [];
    arr.push(v);
    storageMap.set(v.storage, arr);
  }
  const storages: GenuineStorageOption[] = Array.from(storageMap.entries())
    .map(([value, list]) => {
      const available = list.filter((v) => v.isAvailable && v.stockQuantity > 0);
      const pool = available.length > 0 ? available : list;
      return {
        value,
        minPrice: Math.min(...pool.map((v) => v.price)),
        totalStock: available.reduce((s, v) => s + v.stockQuantity, 0),
        isAvailable: available.length > 0,
      };
    })
    .sort((a, b) => parseStorageSortGb(a.value) - parseStorageSortGb(b.value));

  const matchedRequestedStorage = selection.selectedStorage
    ? storages.find((s) => s.value.toLowerCase() === selection.selectedStorage!.toLowerCase())
    : undefined;
  const activeStorage =
    matchedRequestedStorage?.value ||
    storages.find((s) => s.isAvailable)?.value ||
    storages[0]?.value ||
    fallbackStorage;

  // 2. Colors genuinely present in variations
  type VariationWithStorage = ProductVariation & { storage: string };
  const colorMap = new Map<string, VariationWithStorage[]>();
  for (const v of withStorage) {
    const key = v.color.trim();
    if (!key) continue;
    const existingKey = Array.from(colorMap.keys()).find(
      (k) => k.toLowerCase() === key.toLowerCase()
    );
    const targetKey = existingKey || key;
    const arr = colorMap.get(targetKey) || [];
    arr.push(v);
    colorMap.set(targetKey, arr);
  }

  const colors: GenuineColorOption[] = Array.from(colorMap.entries()).map(([name, list]) => {
    const inStorage = list.filter((v) => v.storage.toLowerCase() === activeStorage.toLowerCase());
    const availInStorage = inStorage.filter((v) => v.isAvailable && v.stockQuantity > 0);
    const availAnywhere = list.filter((v) => v.isAvailable && v.stockQuantity > 0);
    const imgMatch =
      list.find((v) => v.images && v.images.length > 0)?.images || listing.images || [];
    return {
      name,
      hex: resolveColorHex(name),
      images: imgMatch,
      totalStockAllStorages: availAnywhere.reduce((s, v) => s + v.stockQuantity, 0),
      stockInActiveStorage: availInStorage.reduce((s, v) => s + v.stockQuantity, 0),
      isAvailableInActiveStorage: availInStorage.length > 0,
      isAvailableAnywhere: availAnywhere.length > 0,
    };
  });

  const matchedColorInStorage = selection.selectedColorName
    ? colors.find(
        (c) =>
          c.name.toLowerCase() === selection.selectedColorName!.toLowerCase() &&
          c.isAvailableInActiveStorage
      )
    : undefined;
  const matchedColorExistsInStorage = selection.selectedColorName
    ? colors.find(
        (c) =>
          c.name.toLowerCase() === selection.selectedColorName!.toLowerCase() &&
          withStorage.some(
            (v) =>
              v.storage.toLowerCase() === activeStorage.toLowerCase() &&
              v.color.toLowerCase() === c.name.toLowerCase()
          )
      )
    : undefined;

  const activeColorName =
    matchedColorInStorage?.name ||
    matchedColorExistsInStorage?.name ||
    colors.find((c) => c.isAvailableInActiveStorage)?.name ||
    colors.find((c) =>
      withStorage.some(
        (v) =>
          v.storage.toLowerCase() === activeStorage.toLowerCase() &&
          v.color.toLowerCase() === c.name.toLowerCase()
      )
    )?.name ||
    colors[0]?.name ||
    listing.color;

  // 3. Genuine unit/grade options matching active (storage, color)
  const matchingVars = withStorage.filter(
    (v) =>
      v.storage.toLowerCase() === activeStorage.toLowerCase() &&
      v.color.toLowerCase() === activeColorName.toLowerCase()
  );

  const unitOptions = matchingVars
    .map((v) => buildGenuineUnitOption(listing, v))
    .sort((a, b) => {
      if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
      return a.price - b.price;
    });

  const requestedUnit = selection.selectedVariationId
    ? unitOptions.find((u) => u.id === selection.selectedVariationId)
    : undefined;
  const activeUnit =
    (requestedUnit && (requestedUnit.isAvailable || unitOptions.every((u) => !u.isAvailable))
      ? requestedUnit
      : undefined) ||
    unitOptions.find((u) => u.isAvailable) ||
    unitOptions[0] ||
    buildGenuineUnitOption(listing, undefined);

  return {
    storages,
    activeStorage,
    colors,
    activeColorName,
    unitOptions,
    activeUnit,
  };
}

export function calculateConfiguredTotal(
  devicePrice: number,
  selectedAccessories: AccessoryItem[]
): number {
  const paidAddons = selectedAccessories.reduce(
    (sum, acc) => sum + (acc.price > 0 ? acc.price : 0),
    0
  );
  return Math.max(0, devicePrice + paidAddons);
}

export function buildConfiguredVariation(params: {
  id: string;
  color: string;
  storage?: string;
  ram?: string;
  grade: CosmeticGrade;
  price: number;
  originalPrice?: number;
  stockQuantity: number;
  batteryHealth?: number;
  images?: string[];
  disclosedFaults?: string[];
  conditionSummary?: string;
  simStatus?: string;
}): ProductVariation {
  return {
    id: params.id,
    color: params.color,
    storage: params.storage,
    ram: params.ram,
    grade: params.grade,
    price: params.price,
    originalPrice: params.originalPrice,
    stockQuantity: params.stockQuantity,
    isAvailable: params.stockQuantity > 0,
    batteryHealth: params.batteryHealth,
    images: params.images,
    disclosedFaults: params.disclosedFaults,
    conditionSummary: params.conditionSummary,
    simStatus: params.simStatus,
  };
}

export function generatePriceHistorySeries(
  currentPrice: number,
  grade: ConfiguratorGradeKey,
  range: '3M' | '6M' = '6M'
): PriceHistoryPoint[] {
  const retailRef = Math.round((currentPrice * 1.28) / 5000) * 5000;
  // Realistic pre-owned Nigerian Naira depreciation & FX curve
  const allPoints: PriceHistoryPoint[] = [
    {
      month: 'Jun',
      label: 'Jun 2026',
      usedRightPrice: Math.round((currentPrice * 1.11) / 5000) * 5000,
      retailPrice: retailRef + 35000,
    },
    {
      month: 'Jul',
      label: 'Jul 2026',
      usedRightPrice: Math.round((currentPrice * 1.08) / 5000) * 5000,
      retailPrice: retailRef + 25000,
    },
    {
      month: 'Aug',
      label: 'Aug 2026',
      usedRightPrice: Math.round((currentPrice * 1.05) / 5000) * 5000,
      retailPrice: retailRef + 15000,
    },
    {
      month: 'Sep',
      label: 'Sep 2026',
      usedRightPrice: Math.round((currentPrice * 1.03) / 5000) * 5000,
      retailPrice: retailRef + 10000,
    },
    {
      month: 'Oct',
      label: 'Oct 2026',
      usedRightPrice:
        grade === 'Grade C'
          ? Math.round((currentPrice * 1.02) / 5000) * 5000
          : Math.round((currentPrice * 1.01) / 5000) * 5000,
      retailPrice: retailRef + 5000,
    },
    {
      month: 'Nov',
      label: 'Nov 2026 (Now)',
      usedRightPrice: currentPrice,
      retailPrice: retailRef,
    },
  ];

  return range === '3M' ? allPoints.slice(-3) : allPoints;
}

export function buildComparisonMatrix(
  currentDevice: ComparisonDeviceCandidate,
  selectedPeers: ComparisonDeviceCandidate[]
): {
  devices: ComparisonDeviceCandidate[];
  rows: ComparisonSpecRow[];
} {
  const devices = [currentDevice, ...selectedPeers];
  const formatPrice = (n: number) => `₦${n.toLocaleString('en-NG')}`;
  const rows: ComparisonSpecRow[] = [
    {
      label: 'Price (₦)',
      values: devices.map((d) => formatPrice(d.price)),
    },
    {
      label: 'Cosmetic Grade',
      values: devices.map((d) => d.grade),
    },
    {
      label: 'Storage Capacity',
      values: devices.map((d) => d.storage),
    },
    {
      label: 'Battery Health',
      values: devices.map((d) => d.batteryHealth),
    },
    {
      label: 'Screen Originality',
      values: devices.map((d) => d.screenOriginality),
    },
    {
      label: 'Biometrics & Disclosed Issues',
      values: devices.map((d) => d.biometricsAndIssues),
    },
    {
      label: 'SIM & Network Status',
      values: devices.map((d) => d.simStatus),
    },
    {
      label: 'Hardware Warranty',
      values: devices.map((d) => (d.warrantyDays > 0 ? `${d.warrantyDays} Days` : '24h Inspection')),
    },
  ];
  return { devices, rows };
}

export type VariantAxisKey =
  | 'color'
  | 'ram'
  | 'storage'
  | 'processor'
  | 'screenSize'
  | 'caseSize'
  | 'bandSize'
  | 'connectivity'
  | 'edition'
  | 'simStatus'
  | 'grade';

export interface CategoryVariantAxisConfig {
  key: VariantAxisKey;
  shortLabel: string;
  customerHeading: string;
}

export interface VariantSelectionState {
  color?: string;
  ram?: string;
  storage?: string;
  processor?: string;
  screenSize?: string;
  caseSize?: string;
  bandSize?: string;
  connectivity?: string;
  edition?: string;
  simStatus?: string;
  grade?: ConfiguratorGradeKey;
  variationId?: string;
}

export interface VariantAxisOptionState {
  value: string;
  displayLabel: string;
  hex?: string;
  minPrice?: number;
  stockCount: number;
  totalStockAnywhere: number;
  isAvailable: boolean;
  existsInPriorSelection: boolean;
  unitOption?: GenuineUnitOption;
}

export interface ResolvedVariantAxis {
  key: VariantAxisKey;
  shortLabel: string;
  customerHeading: string;
  selectedValue?: string;
  options: VariantAxisOptionState[];
}

export interface ColorGalleryResolution {
  images: string[];
  hasDedicatedColorImages: boolean;
  matchedColor: string | null;
  fallbackReason?: string;
}

export interface ResolvedCategoryVariantState {
  axes: ResolvedVariantAxis[];
  selection: VariantSelectionState;
  matchedVariation?: ProductVariation;
  matchedUnit?: GenuineUnitOption;
  gallery: ColorGalleryResolution;
  isSelectionComplete: boolean;
  isPurchaseAllowed: boolean;
  allOutOfStock: boolean;
  missingAxes: CategoryVariantAxisConfig[];
  selectionNotice?: string;
}

export function getCategoryVariantProfile(category?: string): CategoryVariantAxisConfig[] {
  const cat = (category || 'phones').toLowerCase();
  if (cat === 'phones') {
    return [
      { key: 'color', shortLabel: 'Colour', customerHeading: 'Choose Your Colour' },
      { key: 'storage', shortLabel: 'Storage', customerHeading: 'Choose Your Storage' },
      { key: 'simStatus', shortLabel: 'SIM / Network', customerHeading: 'Choose SIM / Network' },
      { key: 'grade', shortLabel: 'Condition', customerHeading: 'Choose Your Condition' },
    ];
  }
  if (cat === 'laptops') {
    return [
      { key: 'color', shortLabel: 'Colour', customerHeading: 'Choose Your Colour' },
      { key: 'ram', shortLabel: 'RAM', customerHeading: 'Choose Your RAM' },
      { key: 'storage', shortLabel: 'Storage', customerHeading: 'Choose Your Storage' },
      { key: 'processor', shortLabel: 'Processor', customerHeading: 'Choose Your Processor' },
      { key: 'screenSize', shortLabel: 'Screen Size', customerHeading: 'Choose Screen Size' },
      { key: 'grade', shortLabel: 'Condition', customerHeading: 'Choose Your Condition' },
    ];
  }
  if (cat === 'tablets') {
    return [
      { key: 'color', shortLabel: 'Colour', customerHeading: 'Choose Your Colour' },
      { key: 'storage', shortLabel: 'Storage', customerHeading: 'Choose Your Storage' },
      { key: 'ram', shortLabel: 'RAM', customerHeading: 'Choose Your RAM' },
      { key: 'connectivity', shortLabel: 'Connectivity', customerHeading: 'Choose Your Connectivity' },
      { key: 'screenSize', shortLabel: 'Screen Size', customerHeading: 'Choose Screen Size' },
      { key: 'grade', shortLabel: 'Condition', customerHeading: 'Choose Your Condition' },
    ];
  }
  if (cat === 'smartwatches') {
    return [
      { key: 'color', shortLabel: 'Case Finish', customerHeading: 'Choose Your Colour' },
      { key: 'caseSize', shortLabel: 'Case Size', customerHeading: 'Choose Your Case Size' },
      { key: 'bandSize', shortLabel: 'Band Size', customerHeading: 'Choose Your Band Size' },
      { key: 'connectivity', shortLabel: 'Connectivity', customerHeading: 'Choose Your Connectivity' },
      { key: 'grade', shortLabel: 'Condition', customerHeading: 'Choose Your Condition' },
    ];
  }
  if (cat === 'audio') {
    return [
      { key: 'color', shortLabel: 'Colour', customerHeading: 'Choose Your Colour' },
      { key: 'edition', shortLabel: 'Edition', customerHeading: 'Choose Your Edition' },
      { key: 'connectivity', shortLabel: 'Connectivity', customerHeading: 'Choose Your Connectivity' },
      { key: 'grade', shortLabel: 'Condition', customerHeading: 'Choose Your Condition' },
    ];
  }
  return [
    { key: 'color', shortLabel: 'Colour', customerHeading: 'Choose Your Colour' },
    { key: 'storage', shortLabel: 'Storage', customerHeading: 'Choose Your Capacity / Storage' },
    { key: 'edition', shortLabel: 'Edition', customerHeading: 'Choose Your Edition / Model' },
    { key: 'connectivity', shortLabel: 'Connectivity', customerHeading: 'Choose Your Connectivity' },
    { key: 'grade', shortLabel: 'Condition', customerHeading: 'Choose Your Condition' },
  ];
}

function normalizeSimToConnectivity(simStatus?: string, category?: string): string | undefined {
  if (!simStatus) return undefined;
  const s = simStatus.trim();
  const lower = s.toLowerCase();
  const cat = (category || '').toLowerCase();
  if (cat === 'tablets') {
    if (lower.includes('wi-fi only') || lower.includes('no sim')) return 'Wi-Fi Only';
    if (lower.includes('cellular') || lower.includes('5g') || lower.includes('sim')) {
      return 'Wi-Fi + Cellular';
    }
  }
  if (cat === 'smartwatches') {
    if (lower.includes('cellular') || lower.includes('lte') || lower.includes('esim')) {
      return 'GPS + Cellular';
    }
    if (lower.includes('gps')) return 'GPS Only';
  }
  return s;
}

export function getVariationAxisValue(
  variation: ProductVariation,
  axis: VariantAxisKey,
  category?: string
): string | undefined {
  switch (axis) {
    case 'color': {
      const c = (variation.color || variation.colour || '').trim();
      return c || undefined;
    }
    case 'ram':
      return variation.ram?.trim() || undefined;
    case 'storage':
      return variation.storage?.trim() || undefined;
    case 'processor':
      return variation.processor?.trim() || undefined;
    case 'screenSize':
      return variation.screenSize?.trim() || undefined;
    case 'caseSize':
      return variation.caseSize?.trim() || undefined;
    case 'bandSize':
      return variation.bandSize?.trim() || undefined;
    case 'connectivity':
      return (
        variation.connectivity?.trim() ||
        normalizeSimToConnectivity(variation.simStatus, category) ||
        undefined
      );
    case 'edition':
      return variation.edition?.trim() || undefined;
    case 'simStatus':
      return variation.simStatus?.trim() || undefined;
    case 'grade':
      return normalizeConfiguratorGrade(variation.grade || variation.cosmeticGrade);
    default:
      return undefined;
  }
}

function parseNumericAxisMetric(val: string): number {
  const m = val.match(/(\d+(?:\.\d+)?)\s*(tb|gb|mm|inch|"|in)?/i);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const num = parseFloat(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'tb') return num * 1024;
  return num;
}

function sortAxisValues(axis: VariantAxisKey, values: string[]): string[] {
  if (axis === 'grade') {
    const rank: Record<string, number> = { 'Grade A': 0, 'Grade B': 1, 'Grade C': 2 };
    return [...values].sort((a, b) => (rank[a] ?? 9) - (rank[b] ?? 9));
  }
  if (axis === 'storage' || axis === 'ram' || axis === 'caseSize') {
    return [...values].sort((a, b) => {
      const diff = parseNumericAxisMetric(a) - parseNumericAxisMetric(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
  }
  return values;
}

function variationMatchesAxis(
  variation: ProductVariation,
  axis: VariantAxisKey,
  value: string,
  category?: string
): boolean {
  const vVal = getVariationAxisValue(variation, axis, category);
  if (!vVal) return false;
  return vVal.toLowerCase() === value.trim().toLowerCase();
}

export function resolveColorGalleryImages(
  listing: DeviceListing,
  variations: ProductVariation[],
  activeColor?: string
): ColorGalleryResolution {
  const fallbackImages = (listing.images || []).filter(Boolean);
  if (!activeColor || !activeColor.trim()) {
    return {
      images: fallbackImages,
      hasDedicatedColorImages: fallbackImages.length > 0,
      matchedColor: listing.color || null,
    };
  }

  const targetLower = activeColor.trim().toLowerCase();

  // 1. Explicit listing.colorImages map from vendor upload/edit
  if (listing.colorImages) {
    const mapEntry = Object.entries(listing.colorImages).find(
      ([k, imgs]) => k.trim().toLowerCase() === targetLower && Array.isArray(imgs) && imgs.some(Boolean)
    );
    if (mapEntry) {
      const imgs = mapEntry[1].filter(Boolean);
      return {
        images: imgs,
        hasDedicatedColorImages: true,
        matchedColor: mapEntry[0],
      };
    }
  }

  // 2. Variation-level images matching the selected colour
  const matchingVarImages: string[] = [];
  for (const v of variations) {
    if ((v.color || v.colour || '').trim().toLowerCase() === targetLower && v.images?.length) {
      for (const img of v.images) {
        if (img && !matchingVarImages.includes(img)) {
          matchingVarImages.push(img);
        }
      }
    }
  }
  if (matchingVarImages.length > 0) {
    return {
      images: matchingVarImages,
      hasDedicatedColorImages: true,
      matchedColor: activeColor.trim(),
    };
  }

  // 3. Swatch image if vendor mapped it on listing.colorSwatches
  const matchingSwatch = listing.colorSwatches?.find(
    (sw) => sw.name.trim().toLowerCase() === targetLower && Boolean(sw.image)
  );
  if (matchingSwatch?.image) {
    return {
      images: [matchingSwatch.image],
      hasDedicatedColorImages: true,
      matchedColor: matchingSwatch.name,
    };
  }

  // 4. Listing primary colour matches selected colour -> listing.images belong to this colour
  if (listing.color && listing.color.trim().toLowerCase() === targetLower && fallbackImages.length > 0) {
    return {
      images: fallbackImages,
      hasDedicatedColorImages: true,
      matchedColor: listing.color,
    };
  }

  // Honest fallback: never falsely claim shared images are colour-specific
  return {
    images: fallbackImages,
    hasDedicatedColorImages: false,
    matchedColor: null,
    fallbackReason: `Vendor did not upload colour-specific photos for ${activeColor.trim()}; showing general listing photos.`,
  };
}

export function getActiveVariantAxes(
  listing: DeviceListing,
  variations: ProductVariation[]
): CategoryVariantAxisConfig[] {
  const enabledVars = variations.filter((v) => !v.disabled);
  const pool = enabledVars.length > 0 ? enabledVars : variations;
  const profile = getCategoryVariantProfile(listing.category);
  const cat = (listing.category || '').toLowerCase();

  return profile.filter((axis) => {
    const distinctValues = new Set<string>();
    for (const v of pool) {
      const val = getVariationAxisValue(v, axis.key, listing.category);
      if (val) distinctValues.add(val.toLowerCase());
    }
    if (distinctValues.size === 0) return false;
    if (axis.key === 'color' || axis.key === 'grade') return true;
    if (
      axis.key === 'processor' ||
      axis.key === 'screenSize' ||
      axis.key === 'simStatus' ||
      axis.key === 'bandSize'
    ) {
      return distinctValues.size >= 2;
    }
    if (axis.key === 'connectivity' && cat !== 'tablets' && cat !== 'smartwatches') {
      return distinctValues.size >= 2;
    }
    return true;
  });
}

export function getInitialVariantSelection(
  listing: DeviceListing,
  variations: ProductVariation[]
): VariantSelectionState {
  const enabled = variations.filter((v) => !v.disabled);
  const inStock = enabled
    .filter((v) => getVariationAvailableStock(v) > 0)
    .sort((a, b) => a.price - b.price);
  const pick = inStock[0] || enabled[0] || variations[0];
  if (!pick) return {};

  const activeAxes = getActiveVariantAxes(listing, variations);
  const next: VariantSelectionState = {
    variationId: pick.id,
  };
  for (const ax of activeAxes) {
    const val = getVariationAxisValue(pick, ax.key, listing.category);
    if (val) {
      (next as Record<string, string | undefined>)[ax.key] = val;
    }
  }
  return next;
}

export function applyVariantAxisSelection(
  listing: DeviceListing,
  variations: ProductVariation[],
  currentSelection: VariantSelectionState,
  clickedAxis: VariantAxisKey,
  clickedValue: string
): { selection: VariantSelectionState; invalidatedAxes: VariantAxisKey[]; notice?: string } {
  const enabledVars = variations.filter((v) => !v.disabled);
  const activeAxes = getActiveVariantAxes(listing, variations);
  const next: VariantSelectionState = {
    ...currentSelection,
    [clickedAxis]: clickedValue,
    variationId: undefined,
  };

  const inStockWithClicked = enabledVars.filter(
    (v) =>
      getVariationAvailableStock(v) > 0 &&
      variationMatchesAxis(v, clickedAxis, clickedValue, listing.category)
  );
  const allWithClicked = enabledVars.filter((v) =>
    variationMatchesAxis(v, clickedAxis, clickedValue, listing.category)
  );
  let workingPool = listing.allowSoldOutSelection
    ? allWithClicked
    : inStockWithClicked.length > 0
    ? inStockWithClicked
    : allWithClicked;

  const invalidatedAxes: VariantAxisKey[] = [];
  const previousInvalidLabels: string[] = [];

  for (const ax of activeAxes) {
    if (ax.key === clickedAxis) continue;
    const currentVal = (next as Record<string, string | undefined>)[ax.key];
    if (!currentVal) continue;

    const narrowedInStock = workingPool.filter(
      (v) =>
        getVariationAvailableStock(v) > 0 &&
        variationMatchesAxis(v, ax.key, currentVal, listing.category)
    );
    const narrowedAll = workingPool.filter((v) =>
      variationMatchesAxis(v, ax.key, currentVal, listing.category)
    );
    const narrowedAny = listing.allowSoldOutSelection
      ? narrowedAll
      : narrowedInStock.length > 0
      ? narrowedInStock
      : inStockWithClicked.length === 0
      ? narrowedAll
      : [];

    if (narrowedAny.length > 0) {
      workingPool = narrowedAny;
    } else {
      (next as Record<string, string | undefined>)[ax.key] = undefined;
      invalidatedAxes.push(ax.key);
      previousInvalidLabels.push(
        ax.key === 'grade' ? formatCustomerConditionLabel(currentVal) : currentVal
      );
    }
  }

  // Bind variationId strictly only when every active axis is selected and resolves
  const allComplete = activeAxes.every((ax) =>
    Boolean((next as Record<string, string | undefined>)[ax.key])
  );
  if (allComplete) {
    const exactMatches = enabledVars.filter((v) =>
      activeAxes.every((ax) => {
        const selVal = (next as Record<string, string | undefined>)[ax.key];
        return selVal ? variationMatchesAxis(v, ax.key, selVal, listing.category) : true;
      })
    );
    const bestMatch =
      exactMatches.find((v) => getVariationAvailableStock(v) > 0) || exactMatches[0];
    next.variationId = bestMatch?.id;
  }

  let notice: string | undefined;
  if (invalidatedAxes.length > 0) {
    const clickedLabel =
      clickedAxis === 'grade' ? formatCustomerConditionLabel(clickedValue) : clickedValue;
    const axisNames = invalidatedAxes
      .map((k) => activeAxes.find((a) => a.key === k)?.shortLabel || k)
      .join(' & ');
    notice = `${previousInvalidLabels.join(' · ')} is unavailable for ${clickedLabel}. Please select an available ${axisNames}.`;
  }

  return { selection: next, invalidatedAxes, notice };
}

export function resolveCategoryVariantSelection(
  listing: DeviceListing,
  variations: ProductVariation[],
  selection: VariantSelectionState,
  selectionNotice?: string
): ResolvedCategoryVariantState {
  const enabledVars = variations.filter((v) => !v.disabled);
  const activeAxes = getActiveVariantAxes(listing, variations);
  const allOutOfStock =
    enabledVars.length === 0 || enabledVars.every((v) => getVariationAvailableStock(v) <= 0);

  let priorPool = enabledVars;
  const resolvedAxes: ResolvedVariantAxis[] = [];

  for (let i = 0; i < activeAxes.length; i++) {
    const ax = activeAxes[i];
    const rawValues: string[] = [];
    for (const v of enabledVars) {
      const val = getVariationAxisValue(v, ax.key, listing.category);
      if (val && !rawValues.some((r) => r.toLowerCase() === val.toLowerCase())) {
        rawValues.push(val);
      }
    }
    const orderedValues = sortAxisValues(ax.key, rawValues);
    const selectedVal = (selection as Record<string, string | undefined>)[ax.key];

    const options: VariantAxisOptionState[] = orderedValues.map((val) => {
      const allForOption = enabledVars.filter((v) =>
        variationMatchesAxis(v, ax.key, val, listing.category)
      );
      const totalStockAnywhere = allForOption.reduce(
        (sum, v) => sum + getVariationAvailableStock(v),
        0
      );

      // For axis 0 (or if prior axes aren't selected yet), evaluate against priorPool
      const matchingPrior = priorPool.filter((v) =>
        variationMatchesAxis(v, ax.key, val, listing.category)
      );
      const inStockPrior = matchingPrior.filter((v) => getVariationAvailableStock(v) > 0);
      const stockCount = inStockPrior.reduce((sum, v) => sum + getVariationAvailableStock(v), 0);

      const pricePool =
        inStockPrior.length > 0
          ? inStockPrior
          : matchingPrior.length > 0
          ? matchingPrior
          : allForOption;
      const prices = pricePool.map((v) => v.price).filter((p) => Number.isFinite(p) && p > 0);
      const minPrice = prices.length > 0 ? Math.min(...prices) : undefined;

      let unitOption: GenuineUnitOption | undefined;
      if (ax.key === 'grade') {
        const repVar =
          inStockPrior.sort((a, b) => a.price - b.price)[0] ||
          matchingPrior[0] ||
          allForOption[0];
        if (repVar) {
          unitOption = buildGenuineUnitOption(listing, repVar);
          // Reflect aggregated stock under priorPool on the unitOption for accuracy
          unitOption = {
            ...unitOption,
            stock: stockCount,
            isAvailable: stockCount > 0,
          };
        }
      }

      return {
        value: val,
        displayLabel: ax.key === 'grade' ? formatCustomerConditionLabel(val) : val,
        hex: ax.key === 'color' ? resolveColorHex(val) : undefined,
        minPrice,
        stockCount,
        totalStockAnywhere,
        isAvailable: ax.key === 'color' ? totalStockAnywhere > 0 : stockCount > 0,
        existsInPriorSelection: matchingPrior.length > 0,
        unitOption,
      };
    });

    resolvedAxes.push({
      key: ax.key,
      shortLabel: ax.shortLabel,
      customerHeading: ax.customerHeading,
      selectedValue: selectedVal,
      options,
    });

    if (selectedVal) {
      priorPool = priorPool.filter((v) =>
        variationMatchesAxis(v, ax.key, selectedVal, listing.category)
      );
    }
  }

  const missingAxes = activeAxes.filter(
    (ax) => !(selection as Record<string, string | undefined>)[ax.key]
  );

  let matchedVariation: ProductVariation | undefined;
  if (missingAxes.length === 0 && enabledVars.length > 0) {
    const exactPool = enabledVars.filter((v) =>
      activeAxes.every((ax) => {
        const selVal = (selection as Record<string, string | undefined>)[ax.key];
        return selVal ? variationMatchesAxis(v, ax.key, selVal, listing.category) : true;
      })
    );
    const byId = selection.variationId
      ? exactPool.find((v) => v.id === selection.variationId)
      : undefined;
    matchedVariation =
      byId || exactPool.find((v) => getVariationAvailableStock(v) > 0) || exactPool[0];
  }

  const matchedUnit = matchedVariation
    ? buildGenuineUnitOption(listing, matchedVariation)
    : undefined;

  const isSelectionComplete =
    enabledVars.length > 0 ? missingAxes.length === 0 && Boolean(matchedVariation) : true;

  const matchedAvailableStock = matchedVariation
    ? getVariationAvailableStock(matchedVariation)
    : listing.status === 'Active'
    ? Math.max(0, (listing.stockQuantity ?? 1) - (listing.reservedQuantity ?? 0))
    : 0;

  const isPurchaseAllowed =
    listing.status === 'Active' && isSelectionComplete && matchedAvailableStock > 0;

  const gallery = resolveColorGalleryImages(listing, enabledVars, selection.color);

  return {
    axes: resolvedAxes,
    selection,
    matchedVariation,
    matchedUnit,
    gallery,
    isSelectionComplete,
    isPurchaseAllowed,
    allOutOfStock,
    missingAxes,
    selectionNotice,
  };
}

export interface VariantSummarySource {
  category?: string;
  color?: string;
  colour?: string;
  ram?: string;
  storage?: string;
  storageCapacity?: string;
  caseSize?: string;
  bandSize?: string;
  edition?: string;
  connectivity?: string;
  simStatus?: string;
  grade?: string;
  cosmeticGrade?: string;
}

export function formatVariationAttributesSummary(
  source: VariantSummarySource,
  category?: string
): string {
  const cat = (category || source.category || '').toLowerCase();
  const color = (source.color || source.colour || '').trim();
  const ram = source.ram?.trim();
  const storage = (source.storage || source.storageCapacity || '').trim();
  const caseSize = source.caseSize?.trim();
  const bandSize = source.bandSize?.trim();
  const edition = source.edition?.trim();
  const connectivity =
    source.connectivity?.trim() ||
    normalizeSimToConnectivity(source.simStatus, cat);
  const gradeRaw = source.grade || source.cosmeticGrade;
  const conditionLabel = gradeRaw ? formatCustomerConditionLabel(gradeRaw) : undefined;

  const parts: string[] = [];
  const pushUnique = (val?: string) => {
    if (!val) return;
    const trimmed = val.trim();
    if (!trimmed) return;
    if (!parts.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
      parts.push(trimmed);
    }
  };

  pushUnique(color);
  if (cat === 'laptops' || cat === 'tablets') {
    if (ram) pushUnique(ram.toLowerCase().includes('ram') ? ram : `${ram} RAM`);
    pushUnique(storage);
    pushUnique(connectivity);
  } else if (cat === 'smartwatches') {
    pushUnique(caseSize);
    pushUnique(bandSize);
    pushUnique(connectivity);
  } else if (cat === 'audio') {
    pushUnique(edition);
    pushUnique(connectivity);
  } else {
    pushUnique(storage);
    pushUnique(ram ? (ram.toLowerCase().includes('ram') ? ram : `${ram} RAM`) : undefined);
    pushUnique(edition);
    pushUnique(connectivity);
  }
  pushUnique(conditionLabel);

  return parts.join(' · ');
}

