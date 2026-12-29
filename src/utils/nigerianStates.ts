import { DeviceListing, VendorStorefront } from '../types/marketplace';

export interface NigerianStateHub {
  value: string;
  label: string;
  shortLabel: string;
  hubArea: string;
  isFct?: boolean;
  geopoliticalZone?: 'South West' | 'South East' | 'South South' | 'North Central' | 'North East' | 'North West';
}

/**
 * Canonical dataset of all 36 Nigerian States plus the Federal Capital Territory (Abuja).
 * FCT is explicitly marked with `isFct: true` and is NOT counted as one of the 36 states.
 */
export const NIGERIA_ALL_STATES: NigerianStateHub[] = [
  { value: 'Abia State', label: 'Abia State (Umuahia / Aba)', shortLabel: 'Abia', hubArea: 'Aba / Umuahia', geopoliticalZone: 'South East' },
  { value: 'Adamawa State', label: 'Adamawa State (Yola)', shortLabel: 'Adamawa', hubArea: 'Yola / Jimeta', geopoliticalZone: 'North East' },
  { value: 'Akwa Ibom State', label: 'Akwa Ibom State (Uyo)', shortLabel: 'Akwa Ibom', hubArea: 'Uyo / Eket', geopoliticalZone: 'South South' },
  { value: 'Anambra State', label: 'Anambra State (Awka / Onitsha)', shortLabel: 'Anambra', hubArea: 'Onitsha / Awka / Nnewi', geopoliticalZone: 'South East' },
  { value: 'Bauchi State', label: 'Bauchi State', shortLabel: 'Bauchi', hubArea: 'Bauchi Urban', geopoliticalZone: 'North East' },
  { value: 'Bayelsa State', label: 'Bayelsa State (Yenagoa)', shortLabel: 'Bayelsa', hubArea: 'Yenagoa', geopoliticalZone: 'South South' },
  { value: 'Benue State', label: 'Benue State (Makurdi)', shortLabel: 'Benue', hubArea: 'Makurdi / Gboko', geopoliticalZone: 'North Central' },
  { value: 'Borno State', label: 'Borno State (Maiduguri)', shortLabel: 'Borno', hubArea: 'Maiduguri', geopoliticalZone: 'North East' },
  { value: 'Cross River State', label: 'Cross River State (Calabar)', shortLabel: 'Cross River', hubArea: 'Calabar', geopoliticalZone: 'South South' },
  { value: 'Delta State', label: 'Delta State (Warri / Asaba)', shortLabel: 'Delta', hubArea: 'Warri / Asaba', geopoliticalZone: 'South South' },
  { value: 'Ebonyi State', label: 'Ebonyi State (Abakaliki)', shortLabel: 'Ebonyi', hubArea: 'Abakaliki', geopoliticalZone: 'South East' },
  { value: 'Edo State', label: 'Edo State (Benin City)', shortLabel: 'Edo', hubArea: 'Benin City', geopoliticalZone: 'South South' },
  { value: 'Ekiti State', label: 'Ekiti State (Ado-Ekiti)', shortLabel: 'Ekiti', hubArea: 'Ado-Ekiti', geopoliticalZone: 'South West' },
  { value: 'Enugu State', label: 'Enugu State', shortLabel: 'Enugu', hubArea: 'Enugu Urban', geopoliticalZone: 'South East' },
  { value: 'Abuja (FCT)', label: 'Abuja (Federal Capital Territory)', shortLabel: 'Abuja', hubArea: 'CBD / Garki / Wuse / Gwarinpa', isFct: true, geopoliticalZone: 'North Central' },
  { value: 'Gombe State', label: 'Gombe State', shortLabel: 'Gombe', hubArea: 'Gombe Metropolis', geopoliticalZone: 'North East' },
  { value: 'Imo State', label: 'Imo State (Owerri)', shortLabel: 'Imo', hubArea: 'Owerri', geopoliticalZone: 'South East' },
  { value: 'Jigawa State', label: 'Jigawa State (Dutse)', shortLabel: 'Jigawa', hubArea: 'Dutse', geopoliticalZone: 'North West' },
  { value: 'Kaduna State', label: 'Kaduna State', shortLabel: 'Kaduna', hubArea: 'Kaduna North / Barnawa', geopoliticalZone: 'North West' },
  { value: 'Kano State', label: 'Kano State', shortLabel: 'Kano', hubArea: 'Kano Metropolis', geopoliticalZone: 'North West' },
  { value: 'Katsina State', label: 'Katsina State', shortLabel: 'Katsina', hubArea: 'Katsina Urban', geopoliticalZone: 'North West' },
  { value: 'Kebbi State', label: 'Kebbi State (Birnin Kebbi)', shortLabel: 'Kebbi', hubArea: 'Birnin Kebbi', geopoliticalZone: 'North West' },
  { value: 'Kogi State', label: 'Kogi State (Lokoja)', shortLabel: 'Kogi', hubArea: 'Lokoja', geopoliticalZone: 'North Central' },
  { value: 'Kwara State', label: 'Kwara State (Ilorin)', shortLabel: 'Kwara', hubArea: 'Ilorin', geopoliticalZone: 'North Central' },
  { value: 'Lagos State', label: 'Lagos State (Computer Village / Ikeja / Lekki)', shortLabel: 'Lagos', hubArea: 'Computer Village / Ikeja / Lekki', geopoliticalZone: 'South West' },
  { value: 'Nasarawa State', label: 'Nasarawa State (Lafia)', shortLabel: 'Nasarawa', hubArea: 'Lafia / Karu', geopoliticalZone: 'North Central' },
  { value: 'Niger State', label: 'Niger State (Minna)', shortLabel: 'Niger', hubArea: 'Minna / Suleja', geopoliticalZone: 'North Central' },
  { value: 'Ogun State', label: 'Ogun State (Abeokuta / Sango-Ota)', shortLabel: 'Ogun', hubArea: 'Abeokuta / Sango-Ota', geopoliticalZone: 'South West' },
  { value: 'Ondo State', label: 'Ondo State (Akure)', shortLabel: 'Ondo', hubArea: 'Akure', geopoliticalZone: 'South West' },
  { value: 'Osun State', label: 'Osun State (Osogbo)', shortLabel: 'Osun', hubArea: 'Osogbo / Ile-Ife', geopoliticalZone: 'South West' },
  { value: 'Oyo State', label: 'Oyo State (Ibadan)', shortLabel: 'Oyo', hubArea: 'Ibadan / Ring Road', geopoliticalZone: 'South West' },
  { value: 'Plateau State', label: 'Plateau State (Jos)', shortLabel: 'Plateau', hubArea: 'Jos', geopoliticalZone: 'North Central' },
  { value: 'Rivers State', label: 'Rivers State (Port Harcourt)', shortLabel: 'Rivers', hubArea: 'Port Harcourt / GRA', geopoliticalZone: 'South South' },
  { value: 'Sokoto State', label: 'Sokoto State', shortLabel: 'Sokoto', hubArea: 'Sokoto Metropolis', geopoliticalZone: 'North West' },
  { value: 'Taraba State', label: 'Taraba State (Jalingo)', shortLabel: 'Taraba', hubArea: 'Jalingo', geopoliticalZone: 'North East' },
  { value: 'Yobe State', label: 'Yobe State (Damaturu)', shortLabel: 'Yobe', hubArea: 'Damaturu', geopoliticalZone: 'North East' },
  { value: 'Zamfara State', label: 'Zamfara State (Gusau)', shortLabel: 'Zamfara', hubArea: 'Gusau', geopoliticalZone: 'North West' },
];

export const NIGERIA_STATE_COUNT = 36;
export const NIGERIA_TOTAL_JURISDICTIONS = NIGERIA_ALL_STATES.length; // 36 states + 1 FCT = 37

// Preserved commercial hub subset for compact marketplace pills/filters
export const NIGERIAN_COMMERCIAL_HUBS: NigerianStateHub[] = [
  NIGERIA_ALL_STATES.find((s) => s.value === 'Lagos State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Abuja (FCT)')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Rivers State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Oyo State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Kano State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Ogun State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Edo State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Delta State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Enugu State')!,
  NIGERIA_ALL_STATES.find((s) => s.value === 'Kaduna State')!,
];

const KNOWN_VENDOR_DEFAULT_STATES: Record<string, string> = {
  'vendor-1': 'Lagos State',
  'vendor-2': 'Abuja (FCT)',
  'vendor-3': 'Abuja (FCT)',
  'vendor-4': 'Lagos State',
  'vendor-techvault': 'Lagos State',
  'vendor-gadgethub': 'Lagos State',
  'vendor-swiftphones': 'Rivers State',
  'vendor-apex': 'Oyo State',
};

const STATE_CITY_KEYWORDS: Array<{ state: string; tokens: string[] }> = [
  { state: 'Abuja (FCT)', tokens: ['abuja', 'fct', 'federal capital territory', 'garki', 'wuse', 'gwarinpa', 'maitama', 'asokoro', 'kubwa', 'nyanya', 'lugbe', 'cbd'] },
  { state: 'Lagos State', tokens: ['lagos', 'ikeja', 'lekki', 'victoria island', 'vi ', 'yaba', 'surulere', 'ikoyi', 'ajah', 'computer village', 'festac', 'gbagada', 'oshodi', 'ikorodu', 'epe', 'badagry', 'maryland', 'magodo'] },
  { state: 'Abia State', tokens: ['abia', 'umuahia', 'aba '] },
  { state: 'Adamawa State', tokens: ['adamawa', 'yola', 'jimeta'] },
  { state: 'Akwa Ibom State', tokens: ['akwa ibom', 'uyo', 'eket', 'ikot ekpene'] },
  { state: 'Anambra State', tokens: ['anambra', 'awka', 'onitsha', 'nnewi'] },
  { state: 'Bauchi State', tokens: ['bauchi'] },
  { state: 'Bayelsa State', tokens: ['bayelsa', 'yenagoa'] },
  { state: 'Benue State', tokens: ['benue', 'makurdi', 'gboko', 'otukpo'] },
  { state: 'Borno State', tokens: ['borno', 'maiduguri'] },
  { state: 'Cross River State', tokens: ['cross river', 'calabar', 'ikom'] },
  { state: 'Delta State', tokens: ['delta', 'warri', 'asaba', 'sapele', 'ughelli'] },
  { state: 'Ebonyi State', tokens: ['ebonyi', 'abakaliki'] },
  { state: 'Edo State', tokens: ['edo', 'benin city', 'benin', 'ekpoma', 'auchi'] },
  { state: 'Ekiti State', tokens: ['ekiti', 'ado-ekiti', 'ado ekiti'] },
  { state: 'Enugu State', tokens: ['enugu', 'nsukka'] },
  { state: 'Gombe State', tokens: ['gombe'] },
  { state: 'Imo State', tokens: ['imo ', 'owerri', 'orlu', 'okigwe'] },
  { state: 'Jigawa State', tokens: ['jigawa', 'dutse'] },
  { state: 'Kaduna State', tokens: ['kaduna', 'zaria', 'barnawa', 'kafanchan'] },
  { state: 'Kano State', tokens: ['kano'] },
  { state: 'Katsina State', tokens: ['katsina', 'funtua'] },
  { state: 'Kebbi State', tokens: ['kebbi', 'birnin kebbi'] },
  { state: 'Kogi State', tokens: ['kogi', 'lokoja', 'okene'] },
  { state: 'Kwara State', tokens: ['kwara', 'ilorin', 'offa'] },
  { state: 'Nasarawa State', tokens: ['nasarawa', 'lafia', 'karu', 'keffi', 'mararaba'] },
  { state: 'Niger State', tokens: ['niger state', 'minna', 'suleja', 'bida'] },
  { state: 'Ogun State', tokens: ['ogun', 'abeokuta', 'sango-ota', 'sango ota', 'ota', 'ijebu', 'sagamu', 'mowe', 'ibafo'] },
  { state: 'Ondo State', tokens: ['ondo', 'akure', 'ore '] },
  { state: 'Osun State', tokens: ['osun', 'osogbo', 'ile-ife', 'ife ', 'ilesa'] },
  { state: 'Oyo State', tokens: ['oyo', 'ibadan', 'ogbomoso', 'ring road'] },
  { state: 'Plateau State', tokens: ['plateau', 'jos'] },
  { state: 'Rivers State', tokens: ['rivers', 'port harcourt', 'phc', 'bonny'] },
  { state: 'Sokoto State', tokens: ['sokoto'] },
  { state: 'Taraba State', tokens: ['taraba', 'jalingo'] },
  { state: 'Yobe State', tokens: ['yobe', 'damaturu'] },
  { state: 'Zamfara State', tokens: ['zamfara', 'gusau'] },
];

export function matchCanonicalNigerianState(input?: string | null): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // Exact match against value, shortLabel, label, or stripped " State"
  const exact = NIGERIA_ALL_STATES.find((s) => {
    const bare = s.value.replace(/\s+State$/i, '').toLowerCase();
    return (
      s.value.toLowerCase() === lower ||
      s.shortLabel.toLowerCase() === lower ||
      s.label.toLowerCase() === lower ||
      bare === lower
    );
  });
  if (exact) return exact.value;

  // Handle common FCT aliases
  if (
    lower === 'fct' ||
    lower === 'abuja' ||
    lower === 'abuja fct' ||
    lower === 'fct abuja' ||
    lower === 'federal capital territory'
  ) {
    return 'Abuja (FCT)';
  }

  // Keyword match with trailing-space boundary for short tokens
  const padded = `${lower} `;
  for (const entry of STATE_CITY_KEYWORDS) {
    if (entry.tokens.some((t) => padded.includes(t))) {
      return entry.state;
    }
  }
  return null;
}

export function isValidCanonicalNigerianState(input?: string | null): boolean {
  if (!input) return false;
  return NIGERIA_ALL_STATES.some((s) => s.value === input);
}

export function inferStateFromLocationText(location?: string): string {
  return matchCanonicalNigerianState(location) || 'Lagos State';
}

export function normalizeNigerianState(input?: string): string {
  const raw = (input || '').trim();
  if (!raw || raw.toLowerCase() === 'all') return 'all';
  return matchCanonicalNigerianState(raw) || raw;
}

export function getShortStateLabel(state?: string): string {
  if (!state || state === 'all') return 'All Nigeria';
  const normalized = matchCanonicalNigerianState(state) || state;
  const match = NIGERIA_ALL_STATES.find((h) => h.value === normalized);
  if (match) return match.shortLabel;
  return state.replace(/\s+State$/i, '').replace(/\s*\(FCT\)$/i, '').trim() || state;
}

export function getFullStateLabel(state?: string): string {
  if (!state || state === 'all') return 'All Nigeria';
  const normalized = matchCanonicalNigerianState(state) || state;
  const match = NIGERIA_ALL_STATES.find((h) => h.value === normalized);
  return match ? match.label : state;
}

export function getListingVendorState(
  listing: Pick<DeviceListing, 'sellerId' | 'sellerState' | 'sellerName'>,
  vendors?: VendorStorefront[]
): string {
  if (vendors && vendors.length > 0) {
    const matchedVendor = vendors.find((v) => v.id === listing.sellerId);
    if (matchedVendor) {
      if (matchedVendor.state) return matchCanonicalNigerianState(matchedVendor.state) || matchedVendor.state;
      if (matchedVendor.location) return inferStateFromLocationText(matchedVendor.location);
    }
  }
  if (listing.sellerState) {
    return matchCanonicalNigerianState(listing.sellerState) || listing.sellerState;
  }
  if (listing.sellerId && KNOWN_VENDOR_DEFAULT_STATES[listing.sellerId]) {
    return KNOWN_VENDOR_DEFAULT_STATES[listing.sellerId];
  }
  if (listing.sellerName) {
    const lowerName = listing.sellerName.toLowerCase();
    if (lowerName.includes('abuja') || lowerName.includes('silicon gate')) return 'Abuja (FCT)';
    if (lowerName.includes('swiftphones')) return 'Rivers State';
    if (lowerName.includes('apex laptops')) return 'Oyo State';
  }
  return 'Lagos State';
}

export function enrichListingsWithVendorState(
  listings: DeviceListing[],
  vendors: VendorStorefront[]
): DeviceListing[] {
  return listings.map((listing) => {
    const resolvedState = getListingVendorState(listing, vendors);
    if (listing.sellerState === resolvedState) return listing;
    return { ...listing, sellerState: resolvedState };
  });
}
