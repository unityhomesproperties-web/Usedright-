export type RegionalDetectionSource =
  | 'apple_part_number'
  | 'samsung_model_code'
  | 'vendor_confirmed_catalogue'
  | 'not_confirmed';

export interface RegionalVersionResolution {
  isConfirmed: boolean;
  label: string;
  regionName: string;
  regionCode: string | null;
  simHardwareNote?: string;
  source: RegionalDetectionSource;
  explanation: string;
}

export const REGIONAL_VERSION_EXPLANATION =
  'Regional version identifies the market variant of this device. It does not determine whether the device is genuine. SIM, eSIM and network compatibility may differ.';

interface AppleSuffixEntry {
  regionName: string;
  shortLabel: string;
  simHardwareNote?: string;
}

const APPLE_PART_SUFFIX_MAP: Record<string, AppleSuffixEntry> = {
  'LL/A': {
    regionName: 'US Version',
    shortLabel: 'US Version (LL/A)',
    simHardwareNote: 'US iPhone 14 and newer are eSIM-only (no physical SIM tray).',
  },
  'B/A': {
    regionName: 'UK / Ireland Version',
    shortLabel: 'UK Version · B/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'ZP/A': {
    regionName: 'Hong Kong / Macau Version',
    shortLabel: 'Hong Kong Version · ZP/A',
    simHardwareNote: 'Most HK models support Dual Physical Nano-SIM.',
  },
  'CH/A': {
    regionName: 'China Mainland Version',
    shortLabel: 'China Version · CH/A',
    simHardwareNote: 'Dual Physical Nano-SIM on most models; eSIM and FaceTime Audio may be restricted.',
  },
  'J/A': {
    regionName: 'Japan Version',
    shortLabel: 'Japan Version · J/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM; camera shutter sound cannot be muted in Japan.',
  },
  'AE/A': {
    regionName: 'UAE / Middle East Version',
    shortLabel: 'UAE/MEA Version · AE/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'AH/A': {
    regionName: 'Bahrain / Middle East Version',
    shortLabel: 'UAE/MEA Version · AH/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'ZA/A': {
    regionName: 'Singapore Version',
    shortLabel: 'Global (SG) Version · ZA/A',
    simHardwareNote: 'Supports Dual Physical SIM or Nano-SIM + eSIM depending on generation.',
  },
  'C/A': {
    regionName: 'Canada Version',
    shortLabel: 'Canada Version · C/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'HN/A': {
    regionName: 'India Version',
    shortLabel: 'India Version · HN/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'KH/A': {
    regionName: 'South Korea Version',
    shortLabel: 'Korea Version · KH/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'X/A': {
    regionName: 'Australia / New Zealand Version',
    shortLabel: 'Australia Version · X/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'ZD/A': {
    regionName: 'Europe Version',
    shortLabel: 'Global (EU) Version · ZD/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'DN/A': {
    regionName: 'Germany / Europe Version',
    shortLabel: 'Global (EU) Version · DN/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'FD/A': {
    regionName: 'Europe Version',
    shortLabel: 'Global (EU) Version · FD/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'QL/A': {
    regionName: 'Italy / Europe Version',
    shortLabel: 'Global (EU) Version · QL/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'QN/A': {
    regionName: 'Nordics / Europe Version',
    shortLabel: 'Global (EU) Version · QN/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'RM/A': {
    regionName: 'Europe Version',
    shortLabel: 'Global (EU) Version · RM/A',
    simHardwareNote: 'Supports physical Nano-SIM + eSIM.',
  },
  'MY/A': {
    regionName: 'Malaysia Version',
    shortLabel: 'Global (MY) Version · MY/A',
  },
  'TH/A': {
    regionName: 'Thailand Version',
    shortLabel: 'Global (TH) Version · TH/A',
  },
  'PA/A': {
    regionName: 'Indonesia Version',
    shortLabel: 'Global (ID) Version · PA/A',
  },
  'VN/A': {
    regionName: 'Vietnam Version',
    shortLabel: 'Global (VN) Version · VN/A',
  },
  'E/A': {
    regionName: 'Mexico / Latin America Version',
    shortLabel: 'Global (LATAM) Version · E/A',
  },
};

export function extractAppleRegionSuffix(partNumber?: string | null): string | null {
  const clean = (partNumber || '').trim().toUpperCase();
  if (!clean) return null;
  // Matches e.g. MQ9T3LL/A, MTQU3ZP/A, LL/A
  const match = clean.match(/([A-Z]{1,3}\/A)$/);
  if (!match) return null;
  const suffix = match[1];
  // Typical Apple prefix ends in digit or /A standalone
  if (/^[A-Z0-9]{4,6}[A-Z]{1,3}\/A$/.test(clean) || /^[A-Z]{1,3}\/A$/.test(clean)) {
    return suffix;
  }
  return suffix;
}

export function isValidAppleHardwareModelNumber(modelNum?: string | null): boolean {
  const clean = (modelNum || '').trim().toUpperCase();
  if (!clean) return false;
  return /^A\d{4}$/.test(clean);
}

export function resolveDeviceRegionalVersion(params: {
  brand?: string | null;
  model?: string | null;
  hardwareModelNumber?: string | null;
  applePartNumber?: string | null;
  explicitRegionalLabel?: string | null;
}): RegionalVersionResolution {
  const brandLower = (params.brand || '').trim().toLowerCase();
  const isApple = brandLower === 'apple' || (params.model || '').toLowerCase().includes('iphone') || (params.model || '').toLowerCase().includes('ipad');
  const isSamsung = brandLower === 'samsung' || (params.model || '').toLowerCase().includes('galaxy');

  if (isApple) {
    const suffix = extractAppleRegionSuffix(params.applePartNumber);
    if (suffix && APPLE_PART_SUFFIX_MAP[suffix]) {
      const entry = APPLE_PART_SUFFIX_MAP[suffix];
      return {
        isConfirmed: true,
        label: entry.shortLabel,
        regionName: entry.regionName,
        regionCode: suffix,
        simHardwareNote: entry.simHardwareNote,
        source: 'apple_part_number',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }

    // Fallback to explicit regional label only if it does not claim "Made in USA" and isn't unconfirmed
    const explicit = sanitizeRegionalLabel(params.explicitRegionalLabel);
    if (explicit && explicit !== 'Region Not Confirmed') {
      return {
        isConfirmed: true,
        label: explicit,
        regionName: explicit,
        regionCode: null,
        source: 'vendor_confirmed_catalogue',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }

    return {
      isConfirmed: false,
      label: 'Region Not Confirmed',
      regionName: 'Region Not Confirmed',
      regionCode: null,
      source: 'not_confirmed',
      explanation: REGIONAL_VERSION_EXPLANATION,
    };
  }

  if (isSamsung) {
    const hw = (params.hardwareModelNumber || '').trim().toUpperCase();
    // Never apply Apple LL/A suffix to Samsung!
    if (/^SM-[A-Z0-9]+(U1?|V|A|T|P)$/.test(hw)) {
      return {
        isConfirmed: true,
        label: `US Version · ${hw}`,
        regionName: 'US Version',
        regionCode: hw,
        simHardwareNote: 'US Snapdragon variant; check LTE/5G band support and SIM lock status.',
        source: 'samsung_model_code',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }
    if (/^SM-[A-Z0-9]+B(\/DS)?$/.test(hw) || /^SM-[A-Z0-9]+F(\/DS)?$/.test(hw)) {
      return {
        isConfirmed: true,
        label: `Global Version · ${hw}`,
        regionName: 'Global Version',
        regionCode: hw,
        simHardwareNote: 'International / Global variant with full Nigerian GSM/LTE band compatibility.',
        source: 'samsung_model_code',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }
    if (/^SM-[A-Z0-9]+N$/.test(hw)) {
      return {
        isConfirmed: true,
        label: `South Korea Version · ${hw}`,
        regionName: 'South Korea Version',
        regionCode: hw,
        source: 'samsung_model_code',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }
    if (/^SM-[A-Z0-9]+0$/.test(hw)) {
      return {
        isConfirmed: true,
        label: `China / Hong Kong Version · ${hw}`,
        regionName: 'China / Hong Kong Version',
        regionCode: hw,
        source: 'samsung_model_code',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }
    if (/^SM-[A-Z0-9]+W$/.test(hw)) {
      return {
        isConfirmed: true,
        label: `Canada Version · ${hw}`,
        regionName: 'Canada Version',
        regionCode: hw,
        source: 'samsung_model_code',
        explanation: REGIONAL_VERSION_EXPLANATION,
      };
    }
  }

  // Non-Apple / Non-Samsung explicit regional label if verified
  const explicit = sanitizeRegionalLabel(params.explicitRegionalLabel);
  if (explicit && explicit !== 'Region Not Confirmed') {
    return {
      isConfirmed: true,
      label: explicit,
      regionName: explicit,
      regionCode: params.hardwareModelNumber?.trim() || null,
      source: 'vendor_confirmed_catalogue',
      explanation: REGIONAL_VERSION_EXPLANATION,
    };
  }

  return {
    isConfirmed: false,
    label: 'Region Not Confirmed',
    regionName: 'Region Not Confirmed',
    regionCode: null,
    source: 'not_confirmed',
    explanation: REGIONAL_VERSION_EXPLANATION,
  };
}

export function sanitizeRegionalLabel(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Region Not Confirmed';
  if (/made\s+in\s+(usa|u\.s\.a\.|united\s+states|uk|china|japan)/i.test(clean)) {
    if (/usa|u\.s\.a\.|united\s+states/i.test(clean)) return 'US Version';
    if (/uk|united\s+kingdom/i.test(clean)) return 'UK Version';
    if (/china/i.test(clean)) return 'China Version';
    if (/japan/i.test(clean)) return 'Japan Version';
  }
  return clean;
}

export function maskSensitiveDeviceIdentifier(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Protected (Not Disclosed Publicly)';
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

export const SUPPORTED_APPLE_PART_SUFFIXES = Object.entries(APPLE_PART_SUFFIX_MAP).map(
  ([suffix, meta]) => ({
    suffix,
    regionName: meta.regionName,
    shortLabel: meta.shortLabel,
  })
);

export function splitSingleModelNumberInput(raw: string): {
  hardwareModelNumber: string;
  applePartNumber: string;
} {
  const clean = raw.trim();
  if (!clean) {
    return { hardwareModelNumber: '', applePartNumber: '' };
  }
  const upper = clean.toUpperCase();
  if (/[A-Z0-9]{1,8}\/A$/.test(upper)) {
    return { hardwareModelNumber: '', applePartNumber: upper };
  }
  return { hardwareModelNumber: upper, applePartNumber: '' };
}

