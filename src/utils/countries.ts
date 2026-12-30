export interface CountryOption {
  code: string; // ISO 3166-1 alpha-2 uppercase
  name: string;
  featured?: boolean;
  aliases?: readonly string[];
}

/**
 * Complete maintained ISO 3166-1 country registry for preorder sourcing origin selection.
 * Featured global electronics sourcing hubs appear first for quick selection.
 */
export const FEATURED_SOURCING_COUNTRY_CODES: readonly string[] = [
  'CN',
  'US',
  'GB',
  'AE',
  'JP',
  'KR',
  'DE',
  'HK',
  'SG',
];

const RAW_COUNTRIES: ReadonlyArray<[string, string, string[]?]> = [
  // Featured sourcing hubs (also included in alphabetical lookup)
  ['CN', 'China', ['prc', 'peoples republic of china', 'mainland china', 'shenzhen']],
  ['US', 'United States', ['usa', 'u.s.', 'u.s.a.', 'united states of america', 'america']],
  ['GB', 'United Kingdom', ['uk', 'u.k.', 'great britain', 'britain', 'england', 'london']],
  ['AE', 'United Arab Emirates', ['uae', 'u.a.e.', 'dubai', 'abu dhabi', 'emirates']],
  ['JP', 'Japan', ['tokyo', 'osaka']],
  ['KR', 'South Korea', ['korea', 'republic of korea', 'seoul']],
  ['DE', 'Germany', ['deutschland', 'berlin', 'munich']],
  ['HK', 'Hong Kong', ['hong kong sar', 'hk sar']],
  ['SG', 'Singapore', ['sgp']],
  // Rest of maintained ISO 3166-1 country list (alphabetical)
  ['AF', 'Afghanistan'],
  ['AL', 'Albania'],
  ['DZ', 'Algeria'],
  ['AD', 'Andorra'],
  ['AO', 'Angola'],
  ['AG', 'Antigua and Barbuda'],
  ['AR', 'Argentina'],
  ['AM', 'Armenia'],
  ['AU', 'Australia', ['oz']],
  ['AT', 'Austria'],
  ['AZ', 'Azerbaijan'],
  ['BS', 'Bahamas'],
  ['BH', 'Bahrain'],
  ['BD', 'Bangladesh'],
  ['BB', 'Barbados'],
  ['BY', 'Belarus'],
  ['BE', 'Belgium'],
  ['BZ', 'Belize'],
  ['BJ', 'Benin'],
  ['BT', 'Bhutan'],
  ['BO', 'Bolivia'],
  ['BA', 'Bosnia and Herzegovina'],
  ['BW', 'Botswana'],
  ['BR', 'Brazil'],
  ['BN', 'Brunei'],
  ['BG', 'Bulgaria'],
  ['BF', 'Burkina Faso'],
  ['BI', 'Burundi'],
  ['CV', 'Cabo Verde', ['cape verde']],
  ['KH', 'Cambodia'],
  ['CM', 'Cameroon'],
  ['CA', 'Canada'],
  ['CF', 'Central African Republic'],
  ['TD', 'Chad'],
  ['CL', 'Chile'],
  ['CO', 'Colombia'],
  ['KM', 'Comoros'],
  ['CG', 'Congo'],
  ['CD', 'Congo (Democratic Republic)', ['drc', 'dr congo']],
  ['CR', 'Costa Rica'],
  ['CI', "Côte d'Ivoire", ['ivory coast', 'cote divoire']],
  ['HR', 'Croatia'],
  ['CU', 'Cuba'],
  ['CY', 'Cyprus'],
  ['CZ', 'Czechia', ['czech republic']],
  ['DK', 'Denmark'],
  ['DJ', 'Djibouti'],
  ['DM', 'Dominica'],
  ['DO', 'Dominican Republic'],
  ['EC', 'Ecuador'],
  ['EG', 'Egypt'],
  ['SV', 'El Salvador'],
  ['GQ', 'Equatorial Guinea'],
  ['ER', 'Eritrea'],
  ['EE', 'Estonia'],
  ['SZ', 'Eswatini', ['swaziland']],
  ['ET', 'Ethiopia'],
  ['FJ', 'Fiji'],
  ['FI', 'Finland'],
  ['FR', 'France', ['paris']],
  ['GA', 'Gabon'],
  ['GM', 'Gambia'],
  ['GE', 'Georgia'],
  ['GH', 'Ghana'],
  ['GR', 'Greece'],
  ['GD', 'Grenada'],
  ['GT', 'Guatemala'],
  ['GN', 'Guinea'],
  ['GW', 'Guinea-Bissau'],
  ['GY', 'Guyana'],
  ['HT', 'Haiti'],
  ['HN', 'Honduras'],
  ['HU', 'Hungary'],
  ['IS', 'Iceland'],
  ['IN', 'India'],
  ['ID', 'Indonesia'],
  ['IR', 'Iran'],
  ['IQ', 'Iraq'],
  ['IE', 'Ireland'],
  ['IL', 'Israel'],
  ['IT', 'Italy'],
  ['JM', 'Jamaica'],
  ['JO', 'Jordan'],
  ['KZ', 'Kazakhstan'],
  ['KE', 'Kenya'],
  ['KI', 'Kiribati'],
  ['KP', 'North Korea'],
  ['KW', 'Kuwait'],
  ['KG', 'Kyrgyzstan'],
  ['LA', 'Laos'],
  ['LV', 'Latvia'],
  ['LB', 'Lebanon'],
  ['LS', 'Lesotho'],
  ['LR', 'Liberia'],
  ['LY', 'Libya'],
  ['LI', 'Liechtenstein'],
  ['LT', 'Lithuania'],
  ['LU', 'Luxembourg'],
  ['MO', 'Macao', ['macau']],
  ['MG', 'Madagascar'],
  ['MW', 'Malawi'],
  ['MY', 'Malaysia'],
  ['MV', 'Maldives'],
  ['ML', 'Mali'],
  ['MT', 'Malta'],
  ['MH', 'Marshall Islands'],
  ['MR', 'Mauritania'],
  ['MU', 'Mauritius'],
  ['MX', 'Mexico'],
  ['FM', 'Micronesia'],
  ['MD', 'Moldova'],
  ['MC', 'Monaco'],
  ['MN', 'Mongolia'],
  ['ME', 'Montenegro'],
  ['MA', 'Morocco'],
  ['MZ', 'Mozambique'],
  ['MM', 'Myanmar', ['burma']],
  ['NA', 'Namibia'],
  ['NR', 'Nauru'],
  ['NP', 'Nepal'],
  ['NL', 'Netherlands', ['holland']],
  ['NZ', 'New Zealand'],
  ['NI', 'Nicaragua'],
  ['NE', 'Niger'],
  ['NG', 'Nigeria', ['naija', 'lagos']],
  ['MK', 'North Macedonia'],
  ['NO', 'Norway'],
  ['OM', 'Oman'],
  ['PK', 'Pakistan'],
  ['PW', 'Palau'],
  ['PS', 'Palestine'],
  ['PA', 'Panama'],
  ['PG', 'Papua New Guinea'],
  ['PY', 'Paraguay'],
  ['PE', 'Peru'],
  ['PH', 'Philippines'],
  ['PL', 'Poland'],
  ['PT', 'Portugal'],
  ['QA', 'Qatar'],
  ['RO', 'Romania'],
  ['RU', 'Russia', ['russian federation']],
  ['RW', 'Rwanda'],
  ['KN', 'Saint Kitts and Nevis'],
  ['LC', 'Saint Lucia'],
  ['VC', 'Saint Vincent and the Grenadines'],
  ['WS', 'Samoa'],
  ['SM', 'San Marino'],
  ['ST', 'Sao Tome and Principe'],
  ['SA', 'Saudi Arabia'],
  ['SN', 'Senegal'],
  ['RS', 'Serbia'],
  ['SC', 'Seychelles'],
  ['SL', 'Sierra Leone'],
  ['SK', 'Slovakia'],
  ['SI', 'Slovenia'],
  ['SB', 'Solomon Islands'],
  ['SO', 'Somalia'],
  ['ZA', 'South Africa'],
  ['SS', 'South Sudan'],
  ['ES', 'Spain'],
  ['LK', 'Sri Lanka'],
  ['SD', 'Sudan'],
  ['SR', 'Suriname'],
  ['SE', 'Sweden'],
  ['CH', 'Switzerland'],
  ['SY', 'Syria'],
  ['TW', 'Taiwan', ['taipei']],
  ['TJ', 'Tajikistan'],
  ['TZ', 'Tanzania'],
  ['TH', 'Thailand'],
  ['TL', 'Timor-Leste'],
  ['TG', 'Togo'],
  ['TO', 'Tonga'],
  ['TT', 'Trinidad and Tobago'],
  ['TN', 'Tunisia'],
  ['TR', 'Turkey', ['türkiye', 'turkiye']],
  ['TM', 'Turkmenistan'],
  ['TV', 'Tuvalu'],
  ['UG', 'Uganda'],
  ['UA', 'Ukraine'],
  ['UY', 'Uruguay'],
  ['UZ', 'Uzbekistan'],
  ['VU', 'Vanuatu'],
  ['VA', 'Vatican City'],
  ['VE', 'Venezuela'],
  ['VN', 'Vietnam'],
  ['YE', 'Yemen'],
  ['ZM', 'Zambia'],
  ['ZW', 'Zimbabwe'],
];

const FEATURED_SET = new Set(FEATURED_SOURCING_COUNTRY_CODES);

export const ALL_COUNTRIES: readonly CountryOption[] = RAW_COUNTRIES.map(
  ([code, name, aliases]) => ({
    code,
    name,
    featured: FEATURED_SET.has(code),
    aliases,
  })
);

const COUNTRY_BY_CODE = new Map<string, CountryOption>();
const COUNTRY_BY_NORMALIZED_NAME = new Map<string, CountryOption>();

function normKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

for (const c of ALL_COUNTRIES) {
  COUNTRY_BY_CODE.set(c.code.toUpperCase(), c);
  COUNTRY_BY_NORMALIZED_NAME.set(normKey(c.name), c);
  for (const alias of c.aliases || []) {
    COUNTRY_BY_NORMALIZED_NAME.set(normKey(alias), c);
  }
}

export function getCountryByCode(code?: string | null): CountryOption | null {
  if (!code) return null;
  return COUNTRY_BY_CODE.get(String(code).trim().toUpperCase()) || null;
}

/**
 * Resolves a country strictly against the maintained ISO 3166-1 registry.
 * Accepts ISO code (e.g. "CN") or exact country name / canonical alias (e.g. "China", "UAE").
 * Rejects arbitrary free text (e.g. "Mars", "Overseas", "My friend abroad").
 */
export function resolveCanonicalCountry(params: {
  code?: string | null;
  name?: string | null;
}): CountryOption | null {
  if (params.code && String(params.code).trim()) {
    const byCode = getCountryByCode(params.code);
    if (byCode) return byCode;
    return null;
  }
  const rawName = String(params.name || '').trim();
  if (!rawName) return null;
  const byCodeDirect = getCountryByCode(rawName);
  if (byCodeDirect) return byCodeDirect;
  return COUNTRY_BY_NORMALIZED_NAME.get(normKey(rawName)) || null;
}

export function searchCountries(query: string): CountryOption[] {
  const q = normKey(query);
  if (!q) {
    const featured = FEATURED_SOURCING_COUNTRY_CODES.map((code) => COUNTRY_BY_CODE.get(code)!).filter(Boolean);
    const rest = ALL_COUNTRIES.filter((c) => !FEATURED_SET.has(c.code)).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    return [...featured, ...rest];
  }
  const startsWithMatches: CountryOption[] = [];
  const containsMatches: CountryOption[] = [];
  for (const c of ALL_COUNTRIES) {
    const nName = normKey(c.name);
    const nCode = c.code.toLowerCase();
    const aliasMatch = (c.aliases || []).some((a) => normKey(a).includes(q));
    if (nName.startsWith(q) || nCode === q) {
      startsWithMatches.push(c);
    } else if (nName.includes(q) || aliasMatch) {
      containsMatches.push(c);
    }
  }
  return [...startsWithMatches, ...containsMatches];
}
