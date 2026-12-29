import type {
  Category,
  CompatibilityProfile,
  CompatibleAccessoryCandidateDto,
  DeviceListing,
  VendorStorefront,
} from '../types/marketplace';

export interface SubcategoryDefinition {
  id: string;
  label: string;
}

export const CATEGORY_TAXONOMY: Record<
  string,
  {
    id: Category;
    label: string;
    shortLabel: string;
    subcategories: SubcategoryDefinition[];
  }
> = {
  phones: {
    id: 'phones',
    label: 'Phones',
    shortLabel: 'Phones',
    subcategories: [
      { id: 'iPhone', label: 'iPhone' },
      { id: 'Samsung', label: 'Samsung' },
      { id: 'Google Pixel', label: 'Google Pixel' },
      { id: 'Other Android', label: 'Other Android' },
    ],
  },
  laptops: {
    id: 'laptops',
    label: 'Laptops',
    shortLabel: 'Laptops',
    subcategories: [
      { id: 'MacBook', label: 'MacBook' },
      { id: 'Windows Laptop', label: 'Windows Laptop' },
      { id: 'Chromebook', label: 'Chromebook' },
    ],
  },
  accessories: {
    id: 'accessories',
    label: 'Accessories',
    shortLabel: 'Accessories',
    subcategories: [
      { id: 'Phone Cases', label: 'Phone Cases' },
      { id: 'Screen Protectors', label: 'Screen Protectors' },
      { id: 'Chargers', label: 'Chargers' },
      { id: 'Cables', label: 'Cables' },
      { id: 'Power Banks', label: 'Power Banks' },
      { id: 'Watch Bands', label: 'Watch Bands' },
      { id: 'Laptop Sleeves & Bags', label: 'Laptop Sleeves & Bags' },
      { id: 'Laptop Chargers', label: 'Laptop Chargers' },
      { id: 'Adapters & Hubs', label: 'Adapters & Hubs' },
      { id: 'Keyboards & Mice', label: 'Keyboards & Mice' },
      { id: 'Camera Lenses & Gear', label: 'Camera Lenses & Gear' },
      { id: 'Tripods & Mounts', label: 'Tripods & Mounts' },
      { id: 'Memory Cards & Storage', label: 'Memory Cards & Storage' },
      { id: 'Controllers & Peripherals', label: 'Controllers & Peripherals' },
      { id: 'Stands & Docks', label: 'Stands & Docks' },
      { id: 'Cases', label: 'Cases & Pouches' },
      { id: 'Other Accessories', label: 'Other Accessories' },
    ],
  },
  audio: {
    id: 'audio',
    label: 'Audio',
    shortLabel: 'Audio',
    subcategories: [
      { id: 'Wireless Earbuds', label: 'Wireless Earbuds' },
      { id: 'Wired Earphones', label: 'Wired Earphones' },
      { id: 'Over-Ear Headphones', label: 'Over-Ear Headphones' },
      { id: 'Bluetooth Speakers', label: 'Bluetooth Speakers' },
      { id: 'Portable Speakers', label: 'Portable Speakers' },
      { id: 'Soundbars', label: 'Soundbars' },
      { id: 'Home Audio Systems', label: 'Home Audio Systems' },
      { id: 'Microphones', label: 'Microphones' },
      { id: 'Studio Equipment', label: 'Studio Equipment' },
      { id: 'Earbuds', label: 'Earbuds' },
      { id: 'Headphones', label: 'Headphones' },
      { id: 'Speakers', label: 'Speakers' },
      { id: 'Other', label: 'Other' },
    ],
  },
  computer_accessories: {
    id: 'computer_accessories',
    label: 'Computer Accessories',
    shortLabel: 'Comp. Acc.',
    subcategories: [
      { id: 'Mouse', label: 'Mouse' },
      { id: 'Keyboard', label: 'Keyboard' },
      { id: 'Keyboards & Mice', label: 'Keyboards & Mice' },
      { id: 'Hub', label: 'Hub' },
      { id: 'Adapters & Hubs', label: 'Adapters & Hubs' },
      { id: 'Laptop Sleeve', label: 'Laptop Sleeve' },
      { id: 'Laptop Sleeves & Bags', label: 'Laptop Sleeves & Bags' },
      { id: 'Laptop Chargers', label: 'Laptop Chargers' },
      { id: 'Stands & Docks', label: 'Stands & Docks' },
    ],
  },
  smartwatches: {
    id: 'smartwatches',
    label: 'Smartwatches',
    shortLabel: 'Watches',
    subcategories: [
      { id: 'Apple Watch', label: 'Apple Watch' },
      { id: 'Samsung Watch', label: 'Samsung Watch' },
      { id: 'Fitness Tracker', label: 'Fitness Tracker' },
      { id: 'Sports Watch', label: 'Sports Watch' },
      { id: 'Other', label: 'Other' },
    ],
  },
  tablets: {
    id: 'tablets',
    label: 'Tablets',
    shortLabel: 'Tablets',
    subcategories: [
      { id: 'iPad', label: 'iPad' },
      { id: 'Samsung Tab', label: 'Samsung Tab' },
      { id: 'Other Tablets', label: 'Other Tablets' },
    ],
  },
  gaming: {
    id: 'gaming',
    label: 'Gaming',
    shortLabel: 'Gaming',
    subcategories: [
      { id: 'Consoles', label: 'Consoles' },
      { id: 'Handhelds', label: 'Handhelds' },
      { id: 'Controllers', label: 'Controllers' },
      { id: 'Gaming Accessories', label: 'Gaming Accessories' },
      { id: 'Physical Games', label: 'Physical Games' },
      { id: 'Other', label: 'Other' },
    ],
  },
  cameras: {
    id: 'cameras',
    label: 'Cameras',
    shortLabel: 'Cameras',
    subcategories: [
      { id: 'DSLR Camera', label: 'DSLR Camera' },
      { id: 'Mirrorless Camera', label: 'Mirrorless Camera' },
      { id: 'Compact Camera', label: 'Compact Camera' },
      { id: 'Point-and-Shoot', label: 'Point-and-Shoot' },
      { id: 'Action Camera', label: 'Action Camera' },
      { id: 'Instant Camera', label: 'Instant Camera' },
      { id: 'Camcorder', label: 'Camcorder' },
      { id: 'Cinema / Pro Video Camera', label: 'Cinema / Pro Video Camera' },
      { id: 'Mirrorless & DSLR', label: 'Mirrorless & DSLR' },
      { id: 'Action Cameras', label: 'Action Cameras' },
      { id: 'Lenses & Gear', label: 'Lenses & Gear' },
      { id: 'Other', label: 'Other' },
    ],
  },
  monitors: {
    id: 'monitors',
    label: 'Monitors & Displays',
    shortLabel: 'Monitors',
    subcategories: [
      { id: 'Gaming Monitor', label: 'Gaming Monitor' },
      { id: 'Studio / Colour-Accurate Monitor', label: 'Studio / Colour-Accurate Monitor' },
      { id: 'Office / Productivity Monitor', label: 'Office / Productivity Monitor' },
      { id: 'Ultrawide Monitor', label: 'Ultrawide Monitor' },
      { id: 'Portable Monitor', label: 'Portable Monitor' },
      { id: 'Other', label: 'Other' },
    ],
  },
  networking: {
    id: 'networking',
    label: 'Networking',
    shortLabel: 'Network',
    subcategories: [
      { id: 'Wi-Fi Router', label: 'Wi-Fi Router' },
      { id: 'Mesh System', label: 'Mesh System' },
      { id: '5G / 4G CPE Modem', label: '5G / 4G CPE Modem' },
      { id: 'Starlink Kit', label: 'Starlink Kit' },
      { id: 'Switch & Access Point', label: 'Switch & Access Point' },
      { id: 'Other', label: 'Other' },
    ],
  },
  storage: {
    id: 'storage',
    label: 'Storage Drives',
    shortLabel: 'Storage',
    subcategories: [
      { id: 'External SSD', label: 'External SSD' },
      { id: 'Internal NVMe SSD', label: 'Internal NVMe SSD' },
      { id: 'External HDD', label: 'External HDD' },
      { id: 'SD / Memory Card', label: 'SD / Memory Card' },
      { id: 'NAS Drive', label: 'NAS Drive' },
      { id: 'Other', label: 'Other' },
    ],
  },
};

export const CAMERA_PRODUCT_TYPES = [
  'DSLR Camera',
  'Mirrorless Camera',
  'Compact Camera',
  'Point-and-Shoot',
  'Action Camera',
  'Instant Camera',
  'Camcorder',
  'Cinema / Pro Video Camera',
  'Other',
] as const;

export const AUDIO_PRODUCT_TYPES = [
  'Wireless Earbuds',
  'Wired Earphones',
  'Over-Ear Headphones',
  'Bluetooth Speakers',
  'Portable Speakers',
  'Soundbars',
  'Home Audio Systems',
  'Microphones',
  'Studio Equipment',
  'Other',
] as const;

export const GAMING_PRODUCT_TYPES = [
  'Consoles',
  'Handhelds',
  'Controllers',
  'Gaming Accessories',
  'Physical Games',
  'Other',
] as const;

export const ALL_16_ACCESSORY_TYPES = [
  'Phone Cases',
  'Screen Protectors',
  'Chargers',
  'Cables',
  'Power Banks',
  'Watch Bands',
  'Laptop Sleeves & Bags',
  'Laptop Chargers',
  'Adapters & Hubs',
  'Keyboards & Mice',
  'Camera Lenses & Gear',
  'Tripods & Mounts',
  'Memory Cards & Storage',
  'Controllers & Peripherals',
  'Stands & Docks',
  'Other Accessories',
] as const;

export function getSubcategoriesForCategory(category: string): SubcategoryDefinition[] {
  return CATEGORY_TAXONOMY[category]?.subcategories || [];
}

export function inferListingSubcategory(listing: Pick<
  DeviceListing,
  'category' | 'subcategory' | 'brand' | 'model' | 'title' | 'operatingSystem'
>): string {
  const hay = `${listing.brand || ''} ${listing.model || ''} ${listing.title || ''} ${listing.operatingSystem || ''}`.toLowerCase();
  if (listing.subcategory && isValidCategorySubcategoryAssignment(listing.category, listing.subcategory)) {
    return listing.subcategory;
  }

  switch (listing.category) {
    case 'phones': {
      if (hay.includes('iphone') || listing.brand?.toLowerCase() === 'apple') return 'iPhone';
      if (hay.includes('samsung') || hay.includes('galaxy')) return 'Samsung';
      if (hay.includes('pixel') || listing.brand?.toLowerCase() === 'google') return 'Google Pixel';
      return 'Other Android';
    }
    case 'laptops': {
      if (hay.includes('macbook') || listing.brand?.toLowerCase() === 'apple') return 'MacBook';
      if (hay.includes('chromebook') || hay.includes('chromeos')) return 'Chromebook';
      return 'Windows Laptop';
    }
    case 'accessories': {
      if (hay.includes('screen') || hay.includes('tempered') || hay.includes('protector') || hay.includes('guard')) {
        return 'Screen Protectors';
      }
      if (hay.includes('watch band') || hay.includes('strap')) return 'Watch Bands';
      if (hay.includes('laptop sleeve') || hay.includes('laptop bag')) return 'Laptop Sleeves & Bags';
      if (hay.includes('laptop charger') || hay.includes('magsafe') && hay.includes('mac')) return 'Laptop Chargers';
      if (hay.includes('hub') || hay.includes('adapter') || hay.includes('dongle')) return 'Adapters & Hubs';
      if (hay.includes('keyboard') || hay.includes('mouse')) return 'Keyboards & Mice';
      if (hay.includes('tripod') || hay.includes('mount') || hay.includes('gimbal')) return 'Tripods & Mounts';
      if (hay.includes('sd card') || hay.includes('memory card') || hay.includes('ssd')) return 'Memory Cards & Storage';
      if (hay.includes('stand') || hay.includes('dock')) return 'Stands & Docks';
      if (hay.includes('lens')) return 'Camera Lenses & Gear';
      if (hay.includes('case') || hay.includes('pouch') || hay.includes('magsafe armor')) return 'Phone Cases';
      if (hay.includes('cable') || hay.includes('cord')) return 'Cables';
      if (hay.includes('power bank') || hay.includes('powerbank')) return 'Power Banks';
      return 'Chargers';
    }
    case 'audio': {
      if (hay.includes('earbud') || hay.includes('airpod') || hay.includes('pods') || hay.includes('buds')) {
        return 'Wireless Earbuds';
      }
      if (hay.includes('wired')) return 'Wired Earphones';
      if (hay.includes('soundbar')) return 'Soundbars';
      if (hay.includes('mic') || hay.includes('microphone')) return 'Microphones';
      if (hay.includes('studio') || hay.includes('monitor') || hay.includes('interface')) return 'Studio Equipment';
      if (hay.includes('speaker') || hay.includes('soundlink') || hay.includes('boom')) {
        return 'Bluetooth Speakers';
      }
      return 'Over-Ear Headphones';
    }
    case 'computer_accessories': {
      if (hay.includes('mouse')) return 'Mouse';
      if (hay.includes('keyboard')) return 'Keyboard';
      if (hay.includes('sleeve') || hay.includes('bag')) return 'Laptop Sleeve';
      return 'Hub';
    }
    case 'smartwatches': {
      if (hay.includes('apple') || hay.includes('watch series') || hay.includes('watch ultra')) return 'Apple Watch';
      if (hay.includes('samsung') || hay.includes('galaxy watch')) return 'Samsung Watch';
      if (hay.includes('fitbit') || hay.includes('band') || hay.includes('tracker')) return 'Fitness Tracker';
      if (hay.includes('garmin') || hay.includes('suunto')) return 'Sports Watch';
      return 'Other';
    }
    case 'tablets': {
      if (hay.includes('ipad') || listing.brand?.toLowerCase() === 'apple') return 'iPad';
      if (hay.includes('samsung') || hay.includes('galaxy tab')) return 'Samsung Tab';
      return 'Other Tablets';
    }
    case 'gaming': {
      if (hay.includes('controller') || hay.includes('dualsense')) return 'Controllers';
      if (hay.includes('switch') || hay.includes('steam deck') || hay.includes('rog ally') || hay.includes('handheld')) {
        return 'Handhelds';
      }
      if (hay.includes('ps5') || hay.includes('xbox') || hay.includes('console')) {
        return 'Consoles';
      }
      if (hay.includes('disc') || hay.includes('game')) return 'Physical Games';
      return 'Gaming Accessories';
    }
    case 'cameras': {
      if (hay.includes('gopro') || hay.includes('action') || hay.includes('osmo action')) return 'Action Camera';
      if (hay.includes('instax') || hay.includes('polaroid') || hay.includes('instant')) return 'Instant Camera';
      if (hay.includes('camcorder')) return 'Camcorder';
      if (hay.includes('cinema') || hay.includes('fx3') || hay.includes('bmpcc')) return 'Cinema / Pro Video Camera';
      if (hay.includes('eos') && !hay.includes('eos r') || hay.includes('nikon d')) return 'DSLR Camera';
      if (hay.includes('lens') || hay.includes('tripod') || hay.includes('mic')) return 'Lenses & Gear';
      return 'Mirrorless Camera';
    }
    default:
      return '';
  }
}

export function isValidCategorySubcategoryAssignment(
  category: string,
  subcategory?: string | null
): boolean {
  if (!subcategory || !subcategory.trim()) return true;
  const defs = getSubcategoriesForCategory(category);
  if (defs.length === 0) return true;
  return defs.some((d) => d.id.toLowerCase() === subcategory.trim().toLowerCase());
}

export function getVendorActiveStockCategories(
  listings: DeviceListing[],
  vendorId: string
): Array<{ category: Category; label: string; count: number; subcategories: string[] }> {
  const vendorActive = listings.filter(
    (l) =>
      l.sellerId === vendorId &&
      l.status === 'Active' &&
      (l.stockQuantity ?? l.totalStock ?? 1) > 0
  );
  const byCat = new Map<string, { count: number; subs: Set<string> }>();
  for (const item of vendorActive) {
    const entry = byCat.get(item.category) || { count: 0, subs: new Set<string>() };
    entry.count += 1;
    const sub = inferListingSubcategory(item);
    if (sub) entry.subs.add(sub);
    byCat.set(item.category, entry);
  }
  return Array.from(byCat.entries()).map(([cat, info]) => ({
    category: cat as Category,
    label: CATEGORY_TAXONOMY[cat]?.label || cat.replace(/_/g, ' '),
    count: info.count,
    subcategories: Array.from(info.subs),
  }));
}

export function getEffectiveListingStock(listing: Pick<DeviceListing, 'stockQuantity' | 'totalStock' | 'variations' | 'status'>): number {
  if (listing.status !== 'Active') return 0;
  if (listing.variations && listing.variations.length > 0) {
    return listing.variations.reduce(
      (sum, v) => sum + (v.isAvailable === false ? 0 : Math.max(0, Number(v.stockQuantity || 0))),
      0
    );
  }
  return Math.max(0, Number(listing.stockQuantity ?? listing.totalStock ?? 0));
}

export function computeStarterPackAvailableStock(
  items:
    | Array<{ listing: DeviceListing | undefined; quantityRequired: number }>
    | Array<{ listingId: string; quantity: number }>,
  stockById?: Record<string, number>,
  packStockLimit?: number
): number {
  if (items.length === 0) return 0;
  let minPackUnits =
    typeof packStockLimit === 'number' && Number.isFinite(packStockLimit)
      ? Math.max(0, Math.floor(packStockLimit))
      : Infinity;
  for (const entry of items) {
    if ('listingId' in entry) {
      const stock = stockById ? Math.max(0, Number(stockById[entry.listingId] ?? 0)) : 0;
      const req = Math.max(1, Math.floor(entry.quantity || 1));
      const maxForItem = Math.floor(stock / req);
      if (maxForItem < minPackUnits) minPackUnits = maxForItem;
    } else {
      if (!entry.listing || entry.listing.status !== 'Active') return 0;
      const stock = getEffectiveListingStock(entry.listing);
      const req = Math.max(1, Math.floor(entry.quantityRequired || 1));
      const maxForItem = Math.floor(stock / req);
      if (maxForItem < minPackUnits) minPackUnits = maxForItem;
    }
  }
  return Number.isFinite(minPackUnits) ? Math.max(0, minPackUnits) : 0;
}

export interface ExplicitAccessoryLinkRecord {
  id: string;
  deviceListingId: string;
  accessoryListingId: string;
  vendorId: string;
  compatibilityNote?: string | null;
  sortOrder?: number;
  isActive: boolean;
  disabledByAdmin?: boolean;
}

function inferConnectorTypeForDevice(listing: DeviceListing): string {
  if (listing.compatibilityProfile?.connectorType) {
    return listing.compatibilityProfile.connectorType;
  }
  const hay = `${listing.brand} ${listing.model} ${listing.title}`.toLowerCase();
  if (listing.category === 'phones') {
    if (hay.includes('iphone')) {
      if (/iphone\s*(15|16|17)/i.test(hay)) return 'USB-C';
      return 'Lightning';
    }
    return 'USB-C';
  }
  if (listing.category === 'laptops' || listing.category === 'tablets') {
    return 'USB-C';
  }
  if (listing.category === 'smartwatches') {
    return hay.includes('apple') ? 'MagSafe' : 'Bluetooth';
  }
  return 'Universal';
}

function inferAccessoryConnectorAndModels(acc: DeviceListing): CompatibilityProfile {
  if (acc.compatibilityProfile) return acc.compatibilityProfile;
  const hay = `${acc.brand} ${acc.model} ${acc.title} ${acc.description || ''}`.toLowerCase();
  const sub = inferListingSubcategory(acc);
  let connectorType = 'Universal';
  if (hay.includes('lightning')) connectorType = 'Lightning';
  else if (hay.includes('usb-c') || hay.includes('usb c') || hay.includes('type-c') || hay.includes('type c')) {
    connectorType = 'USB-C';
  } else if (hay.includes('magsafe')) connectorType = 'MagSafe';
  else if (hay.includes('3.5mm') || hay.includes('aux')) connectorType = '3.5mm';
  else if (hay.includes('bluetooth') || hay.includes('wireless') || acc.category === 'audio') {
    connectorType = 'Bluetooth';
  }

  const deviceModels: string[] = [];
  const modelMatchPatterns = [
    /iphone\s*(11|12|13|14|15|16|xr|xs)(\s*pro(\s*max)?)?/gi,
    /macbook\s*(air|pro)?(\s*(13|14|15|16))?/gi,
    /galaxy\s*(s\d+|z\s*fold\s*\d*|a\d+)/gi,
    /pixel\s*\d+(\s*pro)?/gi,
    /ipad(\s*(pro|air|mini))?/gi,
  ];
  for (const rx of modelMatchPatterns) {
    const matches = hay.match(rx);
    if (matches) {
      for (const m of matches) deviceModels.push(m.trim());
    }
  }

  return {
    brand: acc.brand,
    connectorType,
    deviceModels,
    accessoryType: sub || acc.category,
  };
}

function evaluatePureAccessoryCompatibility(
  device: DeviceListing,
  accessory: DeviceListing
): { compatible: boolean; score: number; reason: string } {
  if (device.id === accessory.id) return { compatible: false, score: 0, reason: '' };
  const isAccessoryListing =
    accessory.category === 'accessories' ||
    accessory.category === 'computer_accessories' ||
    accessory.category === 'audio';
  if (!isAccessoryListing) return { compatible: false, score: 0, reason: '' };

  const deviceHay = `${device.brand} ${device.model} ${device.title}`.toLowerCase();
  const accHay = `${accessory.brand} ${accessory.model} ${accessory.title} ${accessory.structuredDescription?.compatibilityInfo || ''}`.toLowerCase();
  const deviceSub = inferListingSubcategory(device);
  const accSub = inferListingSubcategory(accessory);
  const deviceConn = inferConnectorTypeForDevice(device);
  const accProfile = inferAccessoryConnectorAndModels(accessory);
  const accConn = accProfile.connectorType || 'Universal';

  // Hard incompatibility guards for model-specific accessories
  if (accSub === 'Cases' || accSub === 'Screen Protectors' || accSub === 'Laptop Sleeve') {
    if (device.category === 'phones' && accSub === 'Laptop Sleeve') {
      return { compatible: false, score: 0, reason: '' };
    }
    if (device.category === 'laptops' && (accSub === 'Cases' || accSub === 'Screen Protectors')) {
      return { compatible: false, score: 0, reason: '' };
    }
    const explicitModels = (accProfile.deviceModels || []).map((m) => m.toLowerCase());
    if (explicitModels.length > 0) {
      const normalizedDeviceModel = device.model.toLowerCase().trim();
      const modelHit = explicitModels.some(
        (m) => normalizedDeviceModel.includes(m) || m.includes(normalizedDeviceModel) || deviceHay.includes(m)
      );
      if (!modelHit) {
        return { compatible: false, score: 0, reason: '' };
      }
      return { compatible: true, score: 92, reason: `Tailored fit for ${device.model}` };
    }
    if (accHay.includes(device.model.toLowerCase())) {
      return { compatible: true, score: 90, reason: `Exact fit for ${device.model}` };
    }
    // Never blindly match a generic case/screen protector without explicit model compatibility
    return { compatible: false, score: 0, reason: '' };
  }

  // Chargers & Cables connector guard
  if (accSub === 'Chargers' || accSub === 'Cables' || accSub === 'Hub') {
    if (device.category === 'phones' && accSub === 'Hub') {
      return { compatible: false, score: 0, reason: '' };
    }
    if (accConn === 'Lightning' && deviceConn !== 'Lightning') {
      return { compatible: false, score: 0, reason: '' };
    }
    if (accConn === 'MagSafe' && deviceSub !== 'iPhone' && deviceSub !== 'Apple Watch' && deviceSub !== 'MacBook') {
      return { compatible: false, score: 0, reason: '' };
    }
    if (accConn === 'USB-C' && deviceConn === 'USB-C') {
      return {
        compatible: true,
        score: accessory.brand.toLowerCase() === device.brand.toLowerCase() ? 88 : 80,
        reason: `USB-C power & sync compatible with ${device.model}`,
      };
    }
    if (accConn === 'Lightning' && deviceConn === 'Lightning') {
      return { compatible: true, score: 88, reason: `Lightning compatible with ${device.model}` };
    }
    if (accConn === 'Universal') {
      return { compatible: true, score: 70, reason: `Universal charging compatibility for ${device.model}` };
    }
  }

  // Audio / Power banks / Computer mice & keyboards
  if (accSub === 'Power Banks') {
    return { compatible: true, score: 75, reason: `Portable backup power for ${device.model}` };
  }
  if (accessory.category === 'audio') {
    if (accConn === 'Bluetooth' || accConn === 'Universal') {
      const sameEcosystem = accessory.brand.toLowerCase() === device.brand.toLowerCase();
      return {
        compatible: true,
        score: sameEcosystem ? 86 : 74,
        reason: sameEcosystem ? `Seamless ${device.brand} wireless audio pairing` : `Bluetooth wireless audio compatible`,
      };
    }
  }
  if (accessory.category === 'computer_accessories' && (device.category === 'laptops' || device.category === 'tablets')) {
    if (accSub === 'Mouse' || accSub === 'Keyboard') {
      return { compatible: true, score: 82, reason: `Works with ${device.model} via Bluetooth / USB-C` };
    }
  }

  return { compatible: false, score: 0, reason: '' };
}

export function matchCompatibleAccessoriesPure(params: {
  deviceListing: DeviceListing;
  allListings: DeviceListing[];
  vendors: VendorStorefront[];
  explicitLinks?: ExplicitAccessoryLinkRecord[];
  limit?: number;
}): CompatibleAccessoryCandidateDto[] {
  const { deviceListing, allListings, vendors, explicitLinks = [], limit = 8 } = params;
  const vendorMap = new Map(vendors.map((v) => [v.id, v]));
  const linkByAccessoryId = new Map<string, ExplicitAccessoryLinkRecord>();
  const disabledAccessoryIds = new Set<string>();

  for (const link of explicitLinks) {
    if (link.deviceListingId !== deviceListing.id) continue;
    if (link.disabledByAdmin || !link.isActive) {
      disabledAccessoryIds.add(link.accessoryListingId);
      continue;
    }
    linkByAccessoryId.set(link.accessoryListingId, link);
  }

  const candidates: CompatibleAccessoryCandidateDto[] = [];

  for (const item of allListings) {
    if (item.id === deviceListing.id) continue;
    if (item.status !== 'Active') continue;
    if (disabledAccessoryIds.has(item.id)) continue;

    const stock = getEffectiveListingStock(item);
    if (stock <= 0) continue;

    const sellerVendor = vendorMap.get(item.sellerId);
    if (sellerVendor?.isSuspended) continue;

    const explicitLink = linkByAccessoryId.get(item.id);
    const sameVendor = item.sellerId === deviceListing.sellerId;

    if (explicitLink) {
      candidates.push({
        linkId: explicitLink.id,
        source: 'explicit_link',
        sameVendor,
        matchScore: sameVendor ? 200 : 120,
        matchReason:
          explicitLink.compatibilityNote?.trim() ||
          (sameVendor
            ? `Verified accessory by ${sellerVendor?.name || item.sellerName}`
            : `Compatible accessory`),
        vendorId: item.sellerId,
        vendorName: sellerVendor?.name || item.sellerName,
        vendorVerified: Boolean(sellerVendor?.verificationBadge ?? item.sellerVerified),
        listing: item,
        availableStock: stock,
      });
      continue;
    }

    const evalRes = evaluatePureAccessoryCompatibility(deviceListing, item);
    if (!evalRes.compatible) continue;

    candidates.push({
      source: 'compatibility_engine',
      sameVendor,
      matchScore: evalRes.score + (sameVendor ? 100 : 0),
      matchReason: evalRes.reason,
      vendorId: item.sellerId,
      vendorName: sellerVendor?.name || item.sellerName,
      vendorVerified: Boolean(sellerVendor?.verificationBadge ?? item.sellerVerified),
      listing: item,
      availableStock: stock,
    });
  }

  // Strictly prioritize same-vendor available accessories FIRST, then explicit links, then matchScore
  candidates.sort((a, b) => {
    if (a.sameVendor !== b.sameVendor) return a.sameVendor ? -1 : 1;
    if (a.matchScore !== b.matchScore) return b.matchScore - a.matchScore;
    return a.listing.price - b.listing.price;
  });

  return candidates.slice(0, limit);
}

/**
 * Prevents custom device conversions from misrepresenting an older chassis/logic board as a newer factory model.
 */
export function validateCustomisedDeviceIdentity(input: {
  title: string;
  brand?: string;
  model?: string;
  originalManufacturer?: string;
  originalModel?: string;
  isCustomised?: boolean;
  customisationSpec?: {
    originalManufacturer?: string;
    originalModel?: string;
    requestedFinish?: string;
    modifiedParts?: string[];
    originalPartsRetained?: string[];
    warrantyImpactNotes?: string;
    disclosureStatement?: string;
  };
}): { valid: boolean; error?: string; errors: string[] } {
  const title = (input.title || '').trim();
  const origMfr = (
    input.originalManufacturer ||
    input.customisationSpec?.originalManufacturer ||
    input.brand ||
    ''
  ).trim();
  const origModel = (
    input.originalModel ||
    input.customisationSpec?.originalModel ||
    input.model ||
    ''
  ).trim();
  const titleLower = title.toLowerCase();
  const errors: string[] = [];

  if (input.isCustomised) {
    if (!origMfr || origMfr.length < 2 || !origModel || origModel.length < 2) {
      errors.push(
        'Customised devices must explicitly specify the original manufacturer and original model.'
      );
    } else if (!titleLower.includes(origModel.toLowerCase())) {
      errors.push(
        `Customised device title must truthfully name the original base model ("${origModel}") rather than advertising the conversion housing alone.`
      );
    }
    if (/\bbrand[- ]new\s+iphone\s*17/i.test(titleLower) || /\bfactory\s+original\b/i.test(titleLower)) {
      errors.push(
        'Customised devices cannot be advertised as factory original or brand-new newer-generation hardware.'
      );
    }
  }

  return {
    valid: errors.length === 0,
    error: errors[0],
    errors,
  };
}

export const SCREEN_PROTECTOR_SUBTYPES = [
  'Privacy',
  'Tempered Glass',
  'Matte',
  'Hydrogel',
] as const;

export const CHARGER_CONNECTOR_TYPES = ['USB-C', 'Lightning', 'MagSafe', 'Universal'] as const;

export interface AccessoryAttributeSummary {
  subcategory: string;
  screenProtectorType?: string;
  compatibleDevices?: string;
  material?: string;
  magsafeCompatible?: boolean;
  wattage?: string;
  connectorType?: string;
  capacityMah?: string;
}

export function extractAccessorySubcategoryAttributes(
  listing: Pick<
    DeviceListing,
    'category' | 'subcategory' | 'brand' | 'model' | 'title' | 'description' | 'operatingSystem' | 'subcategorySpecs' | 'compatibilityProfile' | 'categorySpecs'
  >
): AccessoryAttributeSummary {
  const sub = inferListingSubcategory(listing);
  const hay = `${listing.title || ''} ${listing.model || ''} ${listing.description || ''} ${JSON.stringify(listing.categorySpecs || {})}`.toLowerCase();
  const rawSpecs = (listing.subcategorySpecs || {}) as Record<string, unknown>;

  let screenProtectorType =
    typeof rawSpecs.screenProtectorType === 'string' ? rawSpecs.screenProtectorType : undefined;
  if (!screenProtectorType && sub === 'Screen Protectors') {
    if (hay.includes('privacy') || hay.includes('anti-spy')) screenProtectorType = 'Privacy';
    else if (hay.includes('matte') || hay.includes('anti-glare')) screenProtectorType = 'Matte';
    else if (hay.includes('hydrogel')) screenProtectorType = 'Hydrogel';
    else if (hay.includes('tempered') || hay.includes('9h') || hay.includes('glass')) screenProtectorType = 'Tempered Glass';
  }

  const connectorType =
    typeof rawSpecs.connectorType === 'string'
      ? rawSpecs.connectorType
      : listing.compatibilityProfile?.connectorType ||
        (hay.includes('usb-c') || hay.includes('type-c')
          ? 'USB-C'
          : hay.includes('lightning')
          ? 'Lightning'
          : hay.includes('magsafe')
          ? 'MagSafe'
          : undefined);

  const wattageMatch = hay.match(/\b(\d{2,3})\s*w\b/i);
  const wattage =
    typeof rawSpecs.wattage === 'string'
      ? rawSpecs.wattage
      : listing.compatibilityProfile?.wattageRating
      ? `${listing.compatibilityProfile.wattageRating}W`
      : wattageMatch
      ? `${wattageMatch[1]}W`
      : undefined;

  const mahMatch = hay.match(/\b(\d{4,5})\s*mah\b/i);
  const capacityMah =
    typeof rawSpecs.capacityMah === 'string'
      ? rawSpecs.capacityMah
      : mahMatch
      ? `${mahMatch[1]}mAh`
      : undefined;

  const magsafeCompatible =
    typeof rawSpecs.magsafeCompatible === 'boolean'
      ? rawSpecs.magsafeCompatible
      : hay.includes('magsafe') || undefined;

  const compatibleDevices =
    typeof rawSpecs.compatibleDevices === 'string'
      ? rawSpecs.compatibleDevices
      : listing.compatibilityProfile?.deviceModels?.length
      ? listing.compatibilityProfile.deviceModels.join(', ')
      : undefined;

  return {
    subcategory: sub,
    screenProtectorType,
    compatibleDevices,
    material: typeof rawSpecs.material === 'string' ? rawSpecs.material : undefined,
    magsafeCompatible,
    wattage,
    connectorType,
    capacityMah,
  };
}

