import {
  Category,
  CosmeticGrade,
  CustomisationSpec,
  DeviceListing,
  PlatformConfig,
  ProductVariation,
  ReplacedBodySpec,
  VendorStorefront,
} from '../types/marketplace';
import { PLAIN_ENGLISH_ISSUE_PRESETS, toSimpleEnglish } from './simpleEnglish';
import { validateVendorConditionClaims } from './deviceCondition';
import { validateCustomisedDeviceIdentity } from './taxonomyAndCompatibility';

export interface CentralModelTemplate {
  id: string;
  brand: string;
  model: string;
  category: Category;
  modelYear: number;
  screenSize: string;
  operatingSystem: string;
  storageOptions: string[];
  colorOptions: { name: string; hex: string }[];
  defaultImage: string;
  sampleImages: string[];
}

export const CENTRAL_PARENT_MODELS: CentralModelTemplate[] = [
  {
    id: 'tpl-ip13-promax',
    brand: 'Apple',
    model: 'iPhone 13 Pro Max',
    category: 'phones',
    modelYear: 2021,
    screenSize: '6.7-inch Super Retina XDR',
    operatingSystem: 'iOS 18',
    storageOptions: ['128GB', '256GB', '512GB', '1TB'],
    colorOptions: [
      { name: 'Sierra Blue', hex: '#698EB2' },
      { name: 'Graphite', hex: '#3B3B40' },
      { name: 'Silver', hex: '#E5E7EB' },
      { name: 'Gold', hex: '#E6CFA7' },
    ],
    defaultImage: '/assets/aistudio/IMG_2196_33cba3a2.jpeg',
    sampleImages: [
      '/assets/aistudio/IMG_2196_33cba3a2.jpeg',
      '/assets/images/iphone_15_front_screen_1794644013924.jpg',
      '/assets/images/iphone_15_white_titanium_1794643999465.jpg',
    ],
  },
  {
    id: 'tpl-ip14-promax',
    brand: 'Apple',
    model: 'iPhone 14 Pro Max',
    category: 'phones',
    modelYear: 2022,
    screenSize: '6.7-inch ProMotion OLED',
    operatingSystem: 'iOS 18',
    storageOptions: ['128GB', '256GB', '512GB', '1TB'],
    colorOptions: [
      { name: 'Deep Purple', hex: '#594A73' },
      { name: 'Space Black', hex: '#212226' },
      { name: 'Gold', hex: '#E2C99A' },
      { name: 'Silver', hex: '#EAECEF' },
    ],
    defaultImage: '/assets/aistudio/IMG_2197_e7dddc99.jpeg',
    sampleImages: [
      '/assets/aistudio/IMG_2197_e7dddc99.jpeg',
      '/assets/images/iphone_15_space_black_1794643997957.jpg',
      '/assets/images/iphone_15_front_screen_1794644013924.jpg',
    ],
  },
  {
    id: 'tpl-ip15-promax',
    brand: 'Apple',
    model: 'iPhone 15 Pro Max',
    category: 'phones',
    modelYear: 2023,
    screenSize: '6.7-inch Super Retina XDR',
    operatingSystem: 'iOS 18',
    storageOptions: ['256GB', '512GB', '1TB'],
    colorOptions: [
      { name: 'Natural Titanium', hex: '#9D978E' },
      { name: 'Space Black', hex: '#242529' },
      { name: 'White Titanium', hex: '#F3F2EE' },
      { name: 'Desert Titanium', hex: '#B9987B' },
    ],
    defaultImage: '/assets/images/iphone_15_natural_titanium_1794643998199.jpg',
    sampleImages: [
      '/assets/images/iphone_15_natural_titanium_1794643998199.jpg',
      '/assets/images/iphone_15_space_black_1794643997957.jpg',
      '/assets/images/iphone_15_front_screen_1794644013924.jpg',
    ],
  },
  {
    id: 'tpl-ip16-256',
    brand: 'Apple',
    model: 'iPhone 16 - 256GB',
    category: 'phones',
    modelYear: 2024,
    screenSize: '6.1-inch Super Retina XDR',
    operatingSystem: 'iOS 18',
    storageOptions: ['128GB', '256GB', '512GB'],
    colorOptions: [
      { name: 'Black', hex: '#232428' },
      { name: 'Ultramarine', hex: '#4B63D1' },
      { name: 'Teal', hex: '#4D908E' },
      { name: 'White', hex: '#F4F4F5' },
      { name: 'Pink', hex: '#E89AB2' },
    ],
    defaultImage: '/assets/images/iphone_15_space_black_1794643997957.jpg',
    sampleImages: [
      '/assets/images/iphone_15_space_black_1794643997957.jpg',
      '/assets/images/iphone_15_white_titanium_1794643999465.jpg',
      '/assets/images/iphone_15_front_screen_1794644013924.jpg',
    ],
  },
  {
    id: 'tpl-s24-ultra',
    brand: 'Samsung',
    model: 'Galaxy S24 Ultra',
    category: 'phones',
    modelYear: 2024,
    screenSize: '6.8-inch QHD+ AMOLED',
    operatingSystem: 'Android 14',
    storageOptions: ['256GB', '512GB', '1TB'],
    colorOptions: [
      { name: 'Titanium Gray', hex: '#717378' },
      { name: 'Titanium Black', hex: '#232428' },
      { name: 'Titanium Violet', hex: '#63537D' },
    ],
    defaultImage: '/assets/aistudio/IMG_2198_1d596984.jpeg',
    sampleImages: [
      '/assets/aistudio/IMG_2198_1d596984.jpeg',
    ],
  },
  {
    id: 'tpl-mbp-14-m1',
    brand: 'Apple',
    model: 'MacBook Pro 14 M1 Pro',
    category: 'laptops',
    modelYear: 2021,
    screenSize: '14.2-inch Liquid Retina XDR',
    operatingSystem: 'macOS Sequoia',
    storageOptions: ['512GB SSD', '1TB SSD', '2TB SSD'],
    colorOptions: [
      { name: 'Space Gray', hex: '#5D6068' },
      { name: 'Silver', hex: '#D8DCE3' },
    ],
    defaultImage: '/assets/aistudio/IMG_2200_187e1578.jpeg',
    sampleImages: [
      '/assets/aistudio/IMG_2200_187e1578.jpeg',
    ],
  },
  {
    id: 'tpl-ipad-pro-m2',
    brand: 'Apple',
    model: 'iPad Pro 11 M2',
    category: 'tablets',
    modelYear: 2022,
    screenSize: '11-inch Liquid Retina',
    operatingSystem: 'iPadOS 18',
    storageOptions: ['128GB', '256GB', '512GB'],
    colorOptions: [
      { name: 'Space Gray', hex: '#595C63' },
      { name: 'Silver', hex: '#E4E7EC' },
    ],
    defaultImage: '/assets/aistudio/IMG_2199_e785383f.jpeg',
    sampleImages: [
      '/assets/aistudio/IMG_2199_e785383f.jpeg',
    ],
  },
  {
    id: 'tpl-aw-ultra-2',
    brand: 'Apple',
    model: 'Watch Ultra 2',
    category: 'smartwatches',
    modelYear: 2023,
    screenSize: '49mm Titanium OLED',
    operatingSystem: 'watchOS 11',
    storageOptions: ['49mm · GPS + Cellular', '45mm · GPS', '41mm · GPS'],
    colorOptions: [
      { name: 'Natural Titanium', hex: '#9E9A93' },
      { name: 'Black Titanium', hex: '#222226' },
      { name: 'Silver Aluminum', hex: '#D8DCE3' },
    ],
    defaultImage: '/assets/images/samsung_watch6_1794644001300.jpg',
    sampleImages: [
      '/assets/images/samsung_watch6_1794644001300.jpg',
    ],
  },
  {
    id: 'tpl-airpods-pro-2',
    brand: 'Apple',
    model: 'AirPods Pro (2nd Gen)',
    category: 'audio',
    modelYear: 2023,
    screenSize: 'MagSafe Charging Case',
    operatingSystem: 'H2 Chip · Bluetooth 5.3',
    storageOptions: ['USB-C MagSafe Case', 'Lightning MagSafe Case'],
    colorOptions: [
      { name: 'White', hex: '#F4F4F5' },
      { name: 'Black', hex: '#1D1D1F' },
    ],
    defaultImage: '/assets/images/sony_xm5_headphones_1794643998702.jpg',
    sampleImages: [
      '/assets/images/sony_xm5_headphones_1794643998702.jpg',
    ],
  },
];

export interface BulkDeviceUnitDraft {
  id: string;
  storage: string;
  ram?: string;
  processor?: string;
  screenSize?: string;
  caseSize?: string;
  bandSize?: string;
  connectivity?: string;
  edition?: string;
  batteryCycles?: number;
  disabled?: boolean;
  color: string;
  grade: CosmeticGrade;
  batteryHealth: number;
  screenStatus: 'Original, verified' | 'Replaced OEM' | 'Replaced Aftermarket' | 'Minor Dead Pixels';
  biometricStatus: 'Working' | 'Not working' | 'Not applicable';
  cameraStatus: 'Working' | 'Faulty' | 'Not working';
  simStatus: string;
  disclosedFaults: string[];
  customFaultNote: string;
  price: number;
  stockQuantity: number;
  imeiOrSerial: string;
  photos: {
    front?: string;
    back?: string;
    sides?: string;
    defect?: string;
  };
}

export interface GroupedParentDraft {
  category: Category;
  brand: string;
  model: string;
  modelYear: number;
  yearMade: number;
  sourceCountry: string;
  batchReference: string;
  overview: string;
  warrantyDays: number;
  status?: 'Active' | 'Draft';
  colorImages?: Record<string, string[]>;
  isCustomised?: boolean;
  customisationSpec?: CustomisationSpec;
  isBodyReplaced?: boolean;
  replacedBodySpec?: ReplacedBodySpec;
}

export function createEmptyUnitDraft(template?: CentralModelTemplate, index: number = 0): BulkDeviceUnitDraft {
  const cat = (template?.category || 'phones').toLowerCase();
  return {
    id: `unit-${Date.now()}-${index}`,
    storage:
      cat === 'smartwatches' || cat === 'audio'
        ? ''
        : template?.storageOptions[0] || '128GB',
    ram: cat === 'laptops' ? '16GB' : cat === 'tablets' ? '8GB' : undefined,
    processor: cat === 'laptops' ? 'Apple M1 Pro' : undefined,
    screenSize: template?.screenSize,
    caseSize: cat === 'smartwatches' ? '49mm' : undefined,
    bandSize: cat === 'smartwatches' ? 'M/L' : undefined,
    connectivity:
      cat === 'smartwatches'
        ? 'GPS + Cellular'
        : cat === 'tablets'
        ? 'Wi-Fi Only'
        : cat === 'audio'
        ? 'Bluetooth 5.3 Wireless'
        : undefined,
    edition: cat === 'audio' ? 'USB-C MagSafe Case' : undefined,
    batteryCycles: cat === 'laptops' ? 48 : undefined,
    disabled: false,
    color: template?.colorOptions[0]?.name || 'Space Black',
    grade: 'Grade A',
    batteryHealth: 90,
    screenStatus: 'Original, verified',
    biometricStatus: cat === 'smartwatches' || cat === 'audio' ? 'Not applicable' : 'Working',
    cameraStatus: cat === 'smartwatches' || cat === 'audio' ? 'Working' : 'Working',
    simStatus:
      cat === 'laptops' || cat === 'audio'
        ? 'Wi-Fi / Clean'
        : cat === 'smartwatches'
        ? 'GPS + Cellular'
        : cat === 'tablets'
        ? 'Wi-Fi Only'
        : 'Unlocked (Physical + eSIM)',
    disclosedFaults: [],
    customFaultNote: '',
    price:
      cat === 'laptops'
        ? 880000
        : cat === 'smartwatches'
        ? 420000
        : cat === 'audio'
        ? 195000
        : 420000,
    stockQuantity: 1,
    imeiOrSerial: '',
    photos: {
      front: template?.defaultImage || '/assets/aistudio/IMG_2196_33cba3a2.jpeg',
    },
  };
}

export function generateReviewedCombinationDrafts(params: {
  category: Category;
  colors: string[];
  secondaryOptions: string[];
  rams?: string[];
  grades: CosmeticGrade[];
  basePrice: number;
  colorImages?: Record<string, string[]>;
  template?: CentralModelTemplate;
}): BulkDeviceUnitDraft[] {
  const cat = (params.category || 'phones').toLowerCase();
  const colors = params.colors.length > 0 ? params.colors : ['Black'];
  const secondaries = params.secondaryOptions.length > 0 ? params.secondaryOptions : ['Standard'];
  const rams = cat === 'laptops' && params.rams?.length ? params.rams : [undefined];
  const grades: CosmeticGrade[] = params.grades.length > 0 ? params.grades : ['Grade A'];
  const drafts: BulkDeviceUnitDraft[] = [];

  let idx = 0;
  for (const color of colors) {
    const colorPhoto =
      params.colorImages?.[color]?.[0] ||
      params.template?.defaultImage ||
      '/assets/aistudio/IMG_2196_33cba3a2.jpeg';
    for (const ram of rams) {
      for (const sec of secondaries) {
        for (const grade of grades) {
          const base = createEmptyUnitDraft(params.template, idx);
          const gradeFactor = grade === 'Grade A' ? 1 : grade === 'Grade B' ? 0.92 : 0.85;
          drafts.push({
            ...base,
            id: `unit-mat-${Date.now()}-${idx}`,
            color,
            ram: ram ?? base.ram,
            storage:
              cat === 'smartwatches' || cat === 'audio'
                ? ''
                : sec,
            caseSize: cat === 'smartwatches' ? sec : undefined,
            edition: cat === 'audio' ? sec : undefined,
            grade,
            price: Math.max(1000, Math.round((params.basePrice * gradeFactor) / 1000) * 1000),
            // Start un-stocked (0) so vendors explicitly confirm stock & prices before publishing
            stockQuantity: 0,
            photos: { front: colorPhoto },
          });
          idx += 1;
        }
      }
    }
  }
  return drafts;
}

export function validateBulkUnitMatrix(
  parent: GroupedParentDraft,
  units: BulkDeviceUnitDraft[],
  platformConfig?: PlatformConfig
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const isDraft = parent.status === 'Draft';

  if (!parent.brand.trim() || !parent.model.trim()) {
    errors.push('Select or enter both Brand and Parent Model.');
  }
  if (!isDraft && !parent.batchReference.trim()) {
    errors.push('Import batch reference is required for foreign-use verification.');
  }
  if (platformConfig && platformConfig.categories.every((c) => c.id !== parent.category || !c.enabled)) {
    errors.push('Selected product category is currently disabled.');
  }
  if (units.length === 0) {
    errors.push('Add at least one physical device unit to publish.');
  }
  if (parent.isCustomised) {
    const customCheck = validateCustomisedDeviceIdentity({
      isCustomised: true,
      title: `${parent.brand} ${parent.model} Customised`,
      brand: parent.brand,
      model: parent.model,
      originalManufacturer: parent.customisationSpec?.originalManufacturer || parent.brand,
      originalModel: parent.customisationSpec?.originalModel || parent.model,
      customisationSpec: parent.customisationSpec,
    });
    if (!customCheck.valid) {
      customCheck.errors.forEach((e) => errors.push(e));
    }
  }
  if (parent.isBodyReplaced) {
    if (!parent.replacedBodySpec?.replacedComponents?.length) {
      errors.push('Select at least one replaced body component for a Replaced-Body listing.');
    }
    if (!parent.replacedBodySpec?.partOrigin) {
      errors.push('Specify the replaced-body part origin (Original, Aftermarket, or Unknown).');
    }
  }

  const seenImeis = new Set<string>();
  const activeStockedUnits = units.filter((u) => !u.disabled && u.stockQuantity > 0);
  if (!isDraft && activeStockedUnits.length === 0) {
    errors.push('At least one enabled configuration must have stock quantity of 1 or more before publishing.');
  }

  units.forEach((u, idx) => {
    const label = `Config #${idx + 1} (${u.color} ${u.storage || u.caseSize || u.edition || ''} ${u.grade})`;
    if (!isDraft && !u.imeiOrSerial.trim()) {
      errors.push(`${label}: IMEI or Serial Number is required.`);
    } else if (u.imeiOrSerial.trim()) {
      const normalized = u.imeiOrSerial.trim().toUpperCase();
      if (seenImeis.has(normalized)) {
        errors.push(`${label}: Duplicate IMEI/Serial (${normalized}) inside the same upload batch.`);
      }
      seenImeis.add(normalized);
    }
    if (!u.price || u.price <= 0) {
      errors.push(`${label}: Valid price in Naira (₦) is required.`);
    }
    if (u.stockQuantity < 0) {
      errors.push(`${label}: Stock quantity cannot be negative.`);
    }
    if (u.batteryHealth < 40 || u.batteryHealth > 100) {
      errors.push(`${label}: Battery health must be between 40% and 100%.`);
    }
    const colorPool = parent.colorImages?.[u.color] || [];
    const unitImages = [
      u.photos.front,
      u.photos.back,
      u.photos.sides,
      u.photos.defect,
      ...colorPool,
    ].filter(Boolean);
    if (!isDraft && unitImages.length === 0) {
      errors.push(`${label}: Attach at least one actual device photograph or colour gallery image.`);
    }

    const claimCheck = validateVendorConditionClaims({
      listing: {
        category: parent.category,
        cosmeticGrade: u.grade,
        simStatus: u.simStatus,
        disclosedFaults: [...u.disclosedFaults, ...(u.customFaultNote ? [u.customFaultNote] : [])],
        faceIdStatus: u.biometricStatus === 'Working' ? 'Working' : 'Faulty',
        repairHistory: [],
        conditionReport: {
          batteryHealth: u.batteryHealth,
          batteryReplaced: 'Original',
          screenOriginality: u.screenStatus,
          screenReplacementHistory: u.screenStatus,
          faceIdOrFingerprint: u.biometricStatus === 'Working' ? 'Working' : 'Not working',
          frontCamera: u.cameraStatus,
          rearCamera: u.cameraStatus,
          speakers: 'Working',
          microphone: 'Working',
          chargingPort: 'Working',
          wifi: 'Working',
          bluetooth: 'Working',
          simFunctionality: u.simStatus.toLowerCase().includes('not working') ? 'Not working' : 'Working',
          networkLockStatus: /\blocked\b/i.test(u.simStatus) ? 'Carrier Locked' : 'Unlocked',
          icloudOrGoogleLock: 'Clean & Removed',
          mdmStatus: 'No MDM / Clean',
          imeiVerificationStatus: 'Verified Clean',
          otherRepairsNotes: '',
        },
      } as unknown as DeviceListing,
      descriptionText: `${parent.overview || ''} ${u.customFaultNote || ''}`,
    });
    if (!claimCheck.valid) {
      claimCheck.errors.forEach((err) => errors.push(`${label}: ${err}`));
    }
  });

  return { valid: errors.length === 0, errors };
}

export function buildGroupedListingFromBulkUnits(
  parent: GroupedParentDraft,
  units: BulkDeviceUnitDraft[],
  vendor: VendorStorefront,
  template?: CentralModelTemplate
): DeviceListing {
  const sortedByPrice = [...units]
    .filter((u) => !u.disabled)
    .sort((a, b) => a.price - b.price);
  const leadUnit = sortedByPrice[0] || units[0];

  // Build strict per-colour gallery map without mixing images between colours
  const colorImagesMap: Record<string, string[]> = {};
  if (parent.colorImages) {
    for (const [colorName, urls] of Object.entries(parent.colorImages)) {
      const cleaned = (urls || []).map((s) => s.trim()).filter(Boolean);
      if (cleaned.length > 0) {
        colorImagesMap[colorName] = Array.from(new Set(cleaned));
      }
    }
  }
  units.forEach((u) => {
    const unitPhotos = [u.photos.front, u.photos.back, u.photos.sides, u.photos.defect].filter(
      (x): x is string => Boolean(x && x.trim())
    );
    if (unitPhotos.length > 0) {
      const existing = colorImagesMap[u.color] || [];
      colorImagesMap[u.color] = Array.from(new Set([...existing, ...unitPhotos]));
    }
  });

  const allImages: string[] = [];
  Object.values(colorImagesMap).forEach((imgs) => {
    imgs.forEach((img) => {
      if (img && !allImages.includes(img)) allImages.push(img);
    });
  });

  const mergedFaults = Array.from(
    new Set(
      units.flatMap((u) => [
        ...u.disclosedFaults,
        ...(u.customFaultNote.trim() ? [u.customFaultNote.trim()] : []),
      ])
    )
  );

  const variations: ProductVariation[] = units.map((u, idx) => {
    const unitPhotos = [u.photos.front, u.photos.back, u.photos.sides, u.photos.defect].filter(
      (x): x is string => Boolean(x)
    );
    const colorPhotos = colorImagesMap[u.color] || [];
    const resolvedUnitPhotos = Array.from(new Set([...unitPhotos, ...colorPhotos]));
    const unitFaults = [
      ...u.disclosedFaults,
      ...(u.customFaultNote.trim() ? [u.customFaultNote.trim()] : []),
    ];
    const cleanStock = Math.max(0, Math.floor(u.stockQuantity));
    const isDisabled = Boolean(u.disabled);

    return {
      id: `var-bulk-${Date.now()}-${idx}`,
      unitLabel: `Unit #${idx + 1}`,
      color: u.color,
      ...(u.storage?.trim() ? { storage: u.storage.trim() } : {}),
      ...(u.ram?.trim() ? { ram: u.ram.trim() } : {}),
      ...(u.processor?.trim() ? { processor: u.processor.trim() } : {}),
      ...(u.screenSize?.trim() ? { screenSize: u.screenSize.trim() } : {}),
      ...(u.caseSize?.trim() ? { caseSize: u.caseSize.trim() } : {}),
      ...(u.bandSize?.trim() ? { bandSize: u.bandSize.trim() } : {}),
      ...(u.connectivity?.trim() ? { connectivity: u.connectivity.trim() } : {}),
      ...(u.edition?.trim() ? { edition: u.edition.trim() } : {}),
      ...(typeof u.batteryCycles === 'number' && u.batteryCycles > 0
        ? { batteryCycles: u.batteryCycles }
        : {}),
      grade: u.grade,
      cosmeticGrade: u.grade,
      price: u.price,
      stockQuantity: cleanStock,
      reservedQuantity: 0,
      soldQuantity: 0,
      disabled: isDisabled,
      isAvailable: !isDisabled && cleanStock > 0,
      batteryHealth: u.batteryHealth,
      simStatus: u.simStatus,
      images: resolvedUnitPhotos.length > 0 ? resolvedUnitPhotos : undefined,
      disclosedFaults: unitFaults,
      disclosedFaultsList: unitFaults.map((f, fIdx) => ({
        id: `vf-${Date.now()}-${idx}-${fIdx}`,
        label: toSimpleEnglish(f).label,
        description:
          PLAIN_ENGLISH_ISSUE_PRESETS.find((p) => p.label === f)?.description ||
          toSimpleEnglish(f).explanation,
        isCritical: true,
      })),
      conditionSummary: `${u.grade} · Battery ${u.batteryHealth}%${
        u.batteryCycles ? ` (${u.batteryCycles} cycles)` : ''
      } · Screen: ${u.screenStatus} · Biometrics: ${u.biometricStatus}`,
    };
  });

  const colorSwatchNames = Array.from(new Set(units.map((u) => u.color)));
  const colorSwatches = colorSwatchNames.map((name) => {
    const matchTemplate = template?.colorOptions.find((c) => c.name === name);
    const matchUnit = units.find((u) => u.color === name);
    return {
      name,
      hex: matchTemplate?.hex || '#211B2B',
      image: colorImagesMap[name]?.[0] || matchUnit?.photos.front || allImages[0],
    };
  });

  const totalStock = variations.reduce(
    (sum, v) => sum + (!v.disabled && v.isAvailable ? v.stockQuantity : 0),
    0
  );
  const customFinishSuffix =
    parent.isCustomised && parent.customisationSpec?.requestedFinish
      ? ` — ${parent.customisationSpec.requestedFinish} (Original Model: ${
          parent.customisationSpec.originalManufacturer || parent.brand
        } ${parent.customisationSpec.originalModel || parent.model})`
      : '';
  const uniqueStorages = Array.from(new Set(units.map((u) => u.storage).filter(Boolean)));
  const titleStorageLabel =
    uniqueStorages.length > 1
      ? `${leadUnit.storage}+`
      : leadUnit.storage;

  return {
    id: `dev-grp-${Date.now()}`,
    category: parent.category,
    condition: 'Foreign-Used',
    title: `${parent.brand.trim()} ${parent.model.trim()}${titleStorageLabel ? ` (${titleStorageLabel})` : ''}${customFinishSuffix}`,
    brand: parent.brand.trim(),
    model: parent.model.trim(),
    modelYear: parent.modelYear,
    yearMade: parent.yearMade,
    yearMadePrecision: 'known',
    operatingSystem: template?.operatingSystem,
    storage: leadUnit.storage || undefined,
    ram: leadUnit.ram || undefined,
    processor: leadUnit.processor || undefined,
    caseSize: leadUnit.caseSize || undefined,
    connectivity: leadUnit.connectivity || undefined,
    edition: leadUnit.edition || undefined,
    color: leadUnit.color,
    price: leadUnit.price,
    priceHasStartingPrefix: units.length > 1,
    cosmeticGrade: leadUnit.grade,
    cosmeticDescription:
      parent.overview.trim() ||
      `Verified pre-owned ${parent.brand} ${parent.model} (${units.length} checked unit${
        units.length > 1 ? 's' : ''
      } in batch ${parent.batchReference || 'Draft'}).`,
    batteryHealth: leadUnit.batteryHealth,
    images: allImages.length > 0 ? allImages : ['/assets/aistudio/IMG_2196_33cba3a2.jpeg'],
    ...(Object.keys(colorImagesMap).length > 0 ? { colorImages: colorImagesMap } : {}),
    colorSwatches,
    sellerId: vendor.id,
    sellerName: vendor.name,
    sellerState: vendor.state || 'Lagos State',
    sellerVerified: vendor.verificationBadge,
    sellerRating: vendor.rating,
    sellerSalesCount: vendor.completedOrders,
    foreignUsedStatus: 'Verified Foreign-Used',
    originEvidenceReviewed: parent.status !== 'Draft',
    sourceCountry: parent.sourceCountry,
    batchReference: parent.batchReference.trim() || 'DRAFT-BATCH',
    simStatus: leadUnit.simStatus,
    faceIdStatus: leadUnit.biometricStatus === 'Working' ? 'Working' : 'Faulty',
    screenSize: leadUnit.screenSize || template?.screenSize,
    imeiOrSerial: units.map((u) => u.imeiOrSerial.trim()).join(', '),
    disclosedFaults: mergedFaults,
    disclosedFaultsList: mergedFaults.map((label, idx) => ({
      id: `flt-${Date.now()}-${idx}`,
      label: toSimpleEnglish(label).label,
      description:
        PLAIN_ENGLISH_ISSUE_PRESETS.find((p) => p.label === label)?.description ||
        toSimpleEnglish(label).explanation,
      isCritical: true,
    })),
    structuredDescription: {
      overview:
        parent.overview.trim() ||
        `Grouped batch of ${units.length} pre-owned ${parent.brand} ${parent.model} configuration(s), each independently graded and stocked.`,
      specsSummary: `${leadUnit.screenSize || template?.screenSize || ''}${
        leadUnit.storage ? ` · Storage from ${leadUnit.storage}` : ''
      }`,
      includedItems: 'Device (tested and wiped clean) + protective transit pouch',
      previousRepairs: units.some((u) => u.screenStatus !== 'Original, verified')
        ? 'Screen replacement disclosed per unit above.'
        : 'No previous internal repairs disclosed.',
      knownLimitations: mergedFaults.length > 0 ? mergedFaults.join('; ') : 'None disclosed.',
    },
    conditionReport: {
      batteryHealth: leadUnit.batteryHealth,
      batteryReplaced: 'Original',
      screenOriginality: leadUnit.screenStatus,
      screenReplacementHistory: leadUnit.screenStatus,
      faceIdOrFingerprint:
        leadUnit.biometricStatus === 'Working' ? 'Working' : 'Not working',
      frontCamera: leadUnit.cameraStatus,
      rearCamera: leadUnit.cameraStatus,
      speakers: 'Working',
      microphone: 'Working',
      chargingPort: 'Working',
      wifi: 'Working',
      bluetooth: 'Working',
      simFunctionality: leadUnit.simStatus.toLowerCase().includes('not working')
        ? 'Not working'
        : 'Working',
      networkLockStatus: /\blocked\b/i.test(leadUnit.simStatus)
        ? 'Carrier Locked'
        : 'Unlocked',
      icloudOrGoogleLock: 'Clean & Removed',
      mdmStatus: 'No MDM / Clean',
      imeiVerificationStatus: 'Verified Clean',
      otherRepairsNotes: `${units.length} configuration(s) inspected under batch ${parent.batchReference || 'Draft'}.`,
    },
    repairHistory: [],
    warrantyDays: parent.warrantyDays,
    warrantyPolicyNotes: vendor.warrantyPolicy,
    deliveryFee: 5000,
    freeDeliveryEligible: leadUnit.price >= 500000,
    status: parent.status === 'Draft' ? 'Draft' : totalStock <= 0 ? 'Paused' : 'Active',
    displayOrder: 0,
    createdAt: new Date().toISOString().slice(0, 10),
    views: 1,
    variations,
    stockQuantity: totalStock,
    totalStock,
    ...(parent.isCustomised
      ? {
          isCustomised: true,
          customisationSpec: parent.customisationSpec,
        }
      : {}),
    ...(parent.isBodyReplaced
      ? {
          isBodyReplaced: true,
          replacedBodySpec: parent.replacedBodySpec,
        }
      : {}),
  };
}

/**
 * Reorders a vendor's listing sequence and updates explicit displayOrder indices across all listings.
 */
export function reorderVendorListingSequence(
  allListings: DeviceListing[],
  vendorId: string,
  sourceId: string,
  targetId: string
): DeviceListing[] {
  if (sourceId === targetId) return allListings;
  const vendorItems = allListings
    .filter((l) => l.sellerId === vendorId)
    .sort(
      (a, b) =>
        (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999) ||
        b.sellerRating * 100 - a.sellerRating * 100 ||
        (b.views || 0) - (a.views || 0)
    );

  const fromIdx = vendorItems.findIndex((l) => l.id === sourceId);
  const toIdx = vendorItems.findIndex((l) => l.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return allListings;

  const reordered = [...vendorItems];
  const [moved] = reordered.splice(fromIdx, 1);
  reordered.splice(toIdx, 0, moved);

  const rankMap = new Map<string, number>();
  reordered.forEach((item, idx) => rankMap.set(item.id, idx + 1));

  return allListings.map((l) =>
    rankMap.has(l.id) ? { ...l, displayOrder: rankMap.get(l.id)! } : l
  );
}
