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
  if (listing.title.toLowerCase().includes('macbook pro 14')) return MACBOOK_PRO_M2_VARIATIONS;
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

export function getListingStartingPrice(listing: DeviceListing): ListingStartingPriceSummary {
  const vars = getEffectiveListingVariations(listing);
  if (vars.length === 0) {
    const stock = listing.stockQuantity ?? listing.totalStock ?? (listing.isSold ? 0 : 1);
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

  const available = vars.filter((v) => v.isAvailable !== false && (v.stockQuantity ?? 0) > 0);
  const pool = available.length > 0 ? available : vars;
  const prices = pool.map((v) => v.price).filter((p) => Number.isFinite(p) && p > 0);
  const minPrice = prices.length > 0 ? Math.min(...prices) : listing.price;
  const distinctPrices = new Set(prices);
  const gradeOrder: CosmeticGrade[] = ['Grade A', 'Grade B', 'Grade C', 'Grade D'];
  const presentGrades = gradeOrder.filter((g) =>
    pool.some((v) => (v.grade || v.cosmeticGrade) === g)
  );
  const totalVariationStock = available.reduce((sum, v) => sum + Math.max(0, v.stockQuantity ?? 0), 0);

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
