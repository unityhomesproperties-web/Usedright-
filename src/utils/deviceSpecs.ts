import { Category, DeviceListing } from '../types/marketplace';

export type SpecResolutionSource = 'vendor_override' | 'preset' | 'derived';

export interface StructuredDeviceSpecs {
  model: string;
  brand: string;
  series: string;
  screenSize: string;
  screenType: string;
  storageSize: string;
  operatingSystemChip: string;
  color: string;
  releaseDate: string;
  connectivity: string;
  weight: string;
  ram?: string;
  extras: Array<{ label: string; value: string }>;
  source: SpecResolutionSource;
  presetMatchedName?: string;
}

export interface SpecPresetEntry {
  key: string;
  matchTokens: string[];
  brandTokens?: string[];
  categories?: Category[];
  series: string;
  screenSize: string;
  screenType: string;
  operatingSystemChip: string;
  releaseDate: string;
  connectivity: string;
  weight: string;
  defaultRam?: string;
  extras?: Array<{ label: string; value: string }>;
}

const DEVICE_SPEC_PRESETS: SpecPresetEntry[] = [
  // Apple iPhone Flagship & Modern Lineup
  {
    key: 'iphone-16-pro-max',
    matchTokens: ['iphone 16 pro max'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 16 Pro Series',
    screenSize: '6.9-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 18 · Apple A18 Pro',
    releaseDate: 'September 2024',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '227 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-16-pro',
    matchTokens: ['iphone 16 pro'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 16 Pro Series',
    screenSize: '6.3-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 18 · Apple A18 Pro',
    releaseDate: 'September 2024',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '199 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-16e',
    matchTokens: ['iphone 16e'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 16 Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED (60Hz)',
    operatingSystemChip: 'iOS 18 · Apple A18',
    releaseDate: 'February 2025',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, USB-C',
    weight: '167 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-16-plus',
    matchTokens: ['iphone 16 plus'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 16 Series',
    screenSize: '6.7-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 18 · Apple A18',
    releaseDate: 'September 2024',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '199 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-16',
    matchTokens: ['iphone 16'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 16 Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 18 · Apple A18',
    releaseDate: 'September 2024',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '170 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-15-pro-max',
    matchTokens: ['iphone 15 pro max'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 15 Pro Series',
    screenSize: '6.7-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 17 · Apple A17 Pro',
    releaseDate: 'September 2023',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.3, USB-C',
    weight: '221 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-15-pro',
    matchTokens: ['iphone 15 pro'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 15 Pro Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 17 · Apple A17 Pro',
    releaseDate: 'September 2023',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.3, USB-C',
    weight: '187 g',
    defaultRam: '8GB',
  },
  {
    key: 'iphone-15-plus',
    matchTokens: ['iphone 15 plus'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 15 Series',
    screenSize: '6.7-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 17 · Apple A16 Bionic',
    releaseDate: 'September 2023',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, USB-C',
    weight: '201 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-15',
    matchTokens: ['iphone 15'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 15 Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 17 · Apple A16 Bionic',
    releaseDate: 'September 2023',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, USB-C',
    weight: '171 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-14-pro-max',
    matchTokens: ['iphone 14 pro max'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 14 Pro Series',
    screenSize: '6.7-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 16 · Apple A16 Bionic',
    releaseDate: 'September 2022',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, Lightning',
    weight: '240 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-14-pro',
    matchTokens: ['iphone 14 pro'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 14 Pro Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 16 · Apple A16 Bionic',
    releaseDate: 'September 2022',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, Lightning',
    weight: '206 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-14',
    matchTokens: ['iphone 14'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 14 Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 16 · Apple A15 Bionic',
    releaseDate: 'September 2022',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, Lightning',
    weight: '172 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-13-pro-max',
    matchTokens: ['iphone 13 pro max'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 13 Pro Series',
    screenSize: '6.7-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 15 · Apple A15 Bionic',
    releaseDate: 'September 2021',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '240 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-13-pro',
    matchTokens: ['iphone 13 pro'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 13 Pro Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED (120Hz ProMotion)',
    operatingSystemChip: 'iOS 15 · Apple A15 Bionic',
    releaseDate: 'September 2021',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '204 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-13',
    matchTokens: ['iphone 13'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 13 Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 15 · Apple A15 Bionic',
    releaseDate: 'September 2021',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '174 g',
    defaultRam: '4GB',
  },
  {
    key: 'iphone-12-pro-max',
    matchTokens: ['iphone 12 pro max'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 12 Pro Series',
    screenSize: '6.7-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 14 · Apple A14 Bionic',
    releaseDate: 'November 2020',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '228 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-12-pro',
    matchTokens: ['iphone 12 pro'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 12 Pro Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 14 · Apple A14 Bionic',
    releaseDate: 'October 2020',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '189 g',
    defaultRam: '6GB',
  },
  {
    key: 'iphone-12',
    matchTokens: ['iphone 12'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 12 Series',
    screenSize: '6.1-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 14 · Apple A14 Bionic',
    releaseDate: 'October 2020',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '164 g',
    defaultRam: '4GB',
  },
  {
    key: 'iphone-11-pro-max',
    matchTokens: ['iphone 11 pro max'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 11 Pro Series',
    screenSize: '6.5-inch',
    screenType: 'Super Retina XDR OLED',
    operatingSystemChip: 'iOS 13 · Apple A13 Bionic',
    releaseDate: 'September 2019',
    connectivity: '4G LTE, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '226 g',
    defaultRam: '4GB',
  },
  {
    key: 'iphone-11',
    matchTokens: ['iphone 11'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone 11 Series',
    screenSize: '6.1-inch',
    screenType: 'Liquid Retina IPS LCD',
    operatingSystemChip: 'iOS 13 · Apple A13 Bionic',
    releaseDate: 'September 2019',
    connectivity: '4G LTE, Wi-Fi 6, Bluetooth 5.0, Lightning',
    weight: '194 g',
    defaultRam: '4GB',
  },
  {
    key: 'iphone-xr',
    matchTokens: ['iphone xr'],
    brandTokens: ['apple'],
    categories: ['phones'],
    series: 'iPhone XR Series',
    screenSize: '6.1-inch',
    screenType: 'Liquid Retina IPS LCD',
    operatingSystemChip: 'iOS · Apple A12 Bionic',
    releaseDate: 'October 2018',
    connectivity: '4G LTE, Wi-Fi 5, Bluetooth 5.0, Lightning',
    weight: '194 g',
    defaultRam: '3GB',
  },
  // Samsung Galaxy Phones
  {
    key: 'galaxy-s24-ultra',
    matchTokens: ['s24 ultra'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy S24 Series',
    screenSize: '6.8-inch',
    screenType: 'Dynamic LTPO AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android 14 · Snapdragon 8 Gen 3',
    releaseDate: 'January 2024',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '232 g',
    defaultRam: '12GB',
  },
  {
    key: 'galaxy-s24',
    matchTokens: ['s24'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy S24 Series',
    screenSize: '6.2-inch',
    screenType: 'Dynamic LTPO AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android 14 · Snapdragon 8 Gen 3 / Exynos 2400',
    releaseDate: 'January 2024',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.3, USB-C',
    weight: '167 g',
    defaultRam: '8GB',
  },
  {
    key: 'galaxy-s23-ultra',
    matchTokens: ['s23 ultra'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy S23 Series',
    screenSize: '6.8-inch',
    screenType: 'Dynamic AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android 13 · Snapdragon 8 Gen 2',
    releaseDate: 'February 2023',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.3, USB-C',
    weight: '234 g',
    defaultRam: '12GB',
  },
  {
    key: 'galaxy-s23',
    matchTokens: ['s23'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy S23 Series',
    screenSize: '6.1-inch',
    screenType: 'Dynamic AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android 13 · Snapdragon 8 Gen 2',
    releaseDate: 'February 2023',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.3, USB-C',
    weight: '168 g',
    defaultRam: '8GB',
  },
  {
    key: 'galaxy-s22-ultra',
    matchTokens: ['s22 ultra'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy S22 Series',
    screenSize: '6.8-inch',
    screenType: 'Dynamic AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android 12 · Snapdragon 8 Gen 1',
    releaseDate: 'February 2022',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.2, USB-C',
    weight: '228 g',
    defaultRam: '12GB',
  },
  {
    key: 'galaxy-z-fold',
    matchTokens: ['z fold', 'fold 5', 'fold 4', 'fold 6'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy Z Fold Series',
    screenSize: '7.6-inch Foldable (6.2-inch Cover)',
    screenType: 'Foldable Dynamic AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android · Qualcomm Snapdragon Flagship',
    releaseDate: 'August 2023',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.3, USB-C',
    weight: '253 g',
    defaultRam: '12GB',
  },
  {
    key: 'galaxy-a54',
    matchTokens: ['a54', 'a55'],
    brandTokens: ['samsung'],
    categories: ['phones'],
    series: 'Galaxy A Series',
    screenSize: '6.4-inch',
    screenType: 'Super AMOLED (120Hz)',
    operatingSystemChip: 'Android 13 · Exynos Octa-Core',
    releaseDate: 'March 2023',
    connectivity: '5G, Wi-Fi 6, Bluetooth 5.3, USB-C',
    weight: '202 g',
    defaultRam: '8GB',
  },
  // Google Pixel Phones
  {
    key: 'pixel-8-pro',
    matchTokens: ['pixel 8 pro'],
    brandTokens: ['google'],
    categories: ['phones'],
    series: 'Google Pixel 8 Series',
    screenSize: '6.7-inch',
    screenType: 'LTPO OLED Super Actua (120Hz)',
    operatingSystemChip: 'Android 14 · Google Tensor G3',
    releaseDate: 'October 2023',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '213 g',
    defaultRam: '12GB',
  },
  {
    key: 'pixel-8',
    matchTokens: ['pixel 8'],
    brandTokens: ['google'],
    categories: ['phones'],
    series: 'Google Pixel 8 Series',
    screenSize: '6.2-inch',
    screenType: 'OLED Actua Display (120Hz)',
    operatingSystemChip: 'Android 14 · Google Tensor G3',
    releaseDate: 'October 2023',
    connectivity: '5G, Wi-Fi 7, Bluetooth 5.3, USB-C',
    weight: '187 g',
    defaultRam: '8GB',
  },
  {
    key: 'pixel-7-pro',
    matchTokens: ['pixel 7 pro'],
    brandTokens: ['google'],
    categories: ['phones'],
    series: 'Google Pixel 7 Series',
    screenSize: '6.7-inch',
    screenType: 'LTPO AMOLED (120Hz)',
    operatingSystemChip: 'Android 13 · Google Tensor G2',
    releaseDate: 'October 2022',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.2, USB-C',
    weight: '212 g',
    defaultRam: '12GB',
  },
  {
    key: 'pixel-7',
    matchTokens: ['pixel 7'],
    brandTokens: ['google'],
    categories: ['phones'],
    series: 'Google Pixel 7 Series',
    screenSize: '6.3-inch',
    screenType: 'AMOLED (90Hz)',
    operatingSystemChip: 'Android 13 · Google Tensor G2',
    releaseDate: 'October 2022',
    connectivity: '5G, Wi-Fi 6E, Bluetooth 5.2, USB-C',
    weight: '197 g',
    defaultRam: '8GB',
  },
  // Laptops
  {
    key: 'macbook-pro-16',
    matchTokens: ['macbook pro 16', 'macbook pro m3', 'macbook pro m2', 'macbook pro m1'],
    brandTokens: ['apple'],
    categories: ['laptops'],
    series: 'MacBook Pro Series',
    screenSize: '14.2-inch / 16.2-inch',
    screenType: 'Liquid Retina XDR (120Hz ProMotion)',
    operatingSystemChip: 'macOS · Apple Silicon M-Series',
    releaseDate: 'November 2023',
    connectivity: 'Wi-Fi 6E, Bluetooth 5.3, MagSafe 3, Thunderbolt 4',
    weight: '1.55 kg',
    defaultRam: '16GB Unified',
  },
  {
    key: 'macbook-pro',
    matchTokens: ['macbook pro'],
    brandTokens: ['apple'],
    categories: ['laptops'],
    series: 'MacBook Pro Series',
    screenSize: '14.2-inch',
    screenType: 'Liquid Retina XDR (120Hz)',
    operatingSystemChip: 'macOS · Apple Silicon / Intel Core',
    releaseDate: '2022',
    connectivity: 'Wi-Fi 6, Bluetooth 5.0, Thunderbolt / USB-C',
    weight: '1.60 kg',
    defaultRam: '16GB',
  },
  {
    key: 'macbook-air',
    matchTokens: ['macbook air'],
    brandTokens: ['apple'],
    categories: ['laptops'],
    series: 'MacBook Air Series',
    screenSize: '13.6-inch',
    screenType: 'Liquid Retina IPS Display',
    operatingSystemChip: 'macOS · Apple M-Series',
    releaseDate: '2022',
    connectivity: 'Wi-Fi 6, Bluetooth 5.3, MagSafe 3, Thunderbolt',
    weight: '1.24 kg',
    defaultRam: '8GB Unified',
  },
  {
    key: 'dell-xps',
    matchTokens: ['xps 13', 'xps 15', 'dell xps'],
    brandTokens: ['dell'],
    categories: ['laptops'],
    series: 'Dell XPS Series',
    screenSize: '13.4-inch',
    screenType: 'InfinityEdge FHD+ Anti-Glare IPS',
    operatingSystemChip: 'Windows 11 Pro · Intel Core Ultra / i7',
    releaseDate: '2023',
    connectivity: 'Wi-Fi 6E, Bluetooth 5.3, Thunderbolt 4 (USB-C)',
    weight: '1.27 kg',
    defaultRam: '16GB',
  },
  {
    key: 'dell-latitude',
    matchTokens: ['latitude'],
    brandTokens: ['dell'],
    categories: ['laptops'],
    series: 'Dell Latitude Business Series',
    screenSize: '14-inch',
    screenType: 'Full HD Anti-Glare IPS',
    operatingSystemChip: 'Windows 11 Pro · Intel Core i5 / i7',
    releaseDate: '2022',
    connectivity: 'Wi-Fi 6, Bluetooth 5.2, USB-C, HDMI, RJ-45',
    weight: '1.36 kg',
    defaultRam: '16GB',
  },
  {
    key: 'hp-elitebook',
    matchTokens: ['elitebook', 'spectre', 'envy'],
    brandTokens: ['hp'],
    categories: ['laptops'],
    series: 'HP Business & Ultrabook Series',
    screenSize: '14-inch',
    screenType: 'FHD IPS Anti-Glare LED',
    operatingSystemChip: 'Windows 11 Pro · Intel Core i5 / i7',
    releaseDate: '2022',
    connectivity: 'Wi-Fi 6E, Bluetooth 5.2, Thunderbolt 4, USB-A, HDMI',
    weight: '1.35 kg',
    defaultRam: '16GB',
  },
  {
    key: 'lenovo-thinkpad',
    matchTokens: ['thinkpad', 'x1 carbon', 't14'],
    brandTokens: ['lenovo'],
    categories: ['laptops'],
    series: 'Lenovo ThinkPad Series',
    screenSize: '14-inch',
    screenType: 'WUXGA / FHD Anti-Glare IPS',
    operatingSystemChip: 'Windows 11 Pro · Intel Core i5 / i7',
    releaseDate: '2022',
    connectivity: 'Wi-Fi 6E, Bluetooth 5.2, Thunderbolt 4, HDMI',
    weight: '1.21 kg',
    defaultRam: '16GB',
  },
  // Tablets
  {
    key: 'ipad-pro',
    matchTokens: ['ipad pro'],
    brandTokens: ['apple'],
    categories: ['tablets'],
    series: 'iPad Pro Series',
    screenSize: '11-inch / 12.9-inch',
    screenType: 'Liquid Retina / Tandem OLED (120Hz ProMotion)',
    operatingSystemChip: 'iPadOS · Apple M-Series',
    releaseDate: '2023',
    connectivity: 'Wi-Fi 6E (+ 5G on Cellular), Bluetooth 5.3, USB-C Thunderbolt',
    weight: '466 g',
    defaultRam: '8GB',
  },
  {
    key: 'ipad-air',
    matchTokens: ['ipad air'],
    brandTokens: ['apple'],
    categories: ['tablets'],
    series: 'iPad Air Series',
    screenSize: '10.9-inch',
    screenType: 'Liquid Retina IPS LCD',
    operatingSystemChip: 'iPadOS · Apple M1 / M2',
    releaseDate: '2022',
    connectivity: 'Wi-Fi 6, Bluetooth 5.0, USB-C',
    weight: '461 g',
    defaultRam: '8GB',
  },
  {
    key: 'ipad-standard',
    matchTokens: ['ipad'],
    brandTokens: ['apple'],
    categories: ['tablets'],
    series: 'Apple iPad Series',
    screenSize: '10.9-inch',
    screenType: 'Liquid Retina IPS Display',
    operatingSystemChip: 'iPadOS · Apple A-Series Bionic',
    releaseDate: 'October 2022',
    connectivity: 'Wi-Fi 6, Bluetooth 5.2, USB-C',
    weight: '477 g',
    defaultRam: '4GB',
  },
  {
    key: 'galaxy-tab',
    matchTokens: ['galaxy tab', 'tab s9', 'tab s8'],
    brandTokens: ['samsung'],
    categories: ['tablets'],
    series: 'Samsung Galaxy Tab S Series',
    screenSize: '11-inch',
    screenType: 'Dynamic AMOLED 2X (120Hz)',
    operatingSystemChip: 'Android · Snapdragon Flagship',
    releaseDate: 'August 2023',
    connectivity: 'Wi-Fi 6E (+ 5G optional), Bluetooth 5.3, USB-C',
    weight: '498 g',
    defaultRam: '8GB',
  },
  // Smartwatches
  {
    key: 'apple-watch-ultra',
    matchTokens: ['watch ultra'],
    brandTokens: ['apple'],
    categories: ['smartwatches'],
    series: 'Apple Watch Ultra Series',
    screenSize: '49mm (1.92-inch)',
    screenType: 'Always-On Retina LTPO OLED (Sapphire Crystal)',
    operatingSystemChip: 'watchOS · Apple S9 SiP',
    releaseDate: 'September 2023',
    connectivity: 'LTE + GPS, Wi-Fi, Bluetooth 5.3',
    weight: '61.4 g',
  },
  {
    key: 'apple-watch-series',
    matchTokens: ['apple watch', 'watch series', 'watch se'],
    brandTokens: ['apple'],
    categories: ['smartwatches'],
    series: 'Apple Watch Series',
    screenSize: '41mm / 45mm',
    screenType: 'Always-On Retina LTPO OLED',
    operatingSystemChip: 'watchOS · Apple SiP Dual-Core',
    releaseDate: 'September 2023',
    connectivity: 'GPS / Cellular, Wi-Fi, Bluetooth 5.3',
    weight: '38.8 g',
  },
  {
    key: 'galaxy-watch',
    matchTokens: ['galaxy watch'],
    brandTokens: ['samsung'],
    categories: ['smartwatches'],
    series: 'Samsung Galaxy Watch Series',
    screenSize: '44mm (1.5-inch)',
    screenType: 'Super AMOLED Sapphire Crystal',
    operatingSystemChip: 'Wear OS · Exynos W930',
    releaseDate: 'August 2023',
    connectivity: 'Bluetooth 5.3, Wi-Fi, NFC, GPS',
    weight: '33.3 g',
  },
  // Audio
  {
    key: 'airpods-pro',
    matchTokens: ['airpods pro'],
    brandTokens: ['apple'],
    categories: ['audio'],
    series: 'AirPods Pro Series',
    screenSize: 'N/A (In-Ear Audio)',
    screenType: 'Acoustic ANC Architecture',
    operatingSystemChip: 'Apple H2 Audio Chip',
    releaseDate: 'September 2022',
    connectivity: 'Bluetooth 5.3, MagSafe / USB-C Charging Case',
    weight: '50.8 g (with case)',
  },
  {
    key: 'sony-xm5',
    matchTokens: ['wh-1000xm', 'xm5', 'xm4'],
    brandTokens: ['sony'],
    categories: ['audio'],
    series: 'Sony 1000X Wireless Series',
    screenSize: 'N/A (Over-Ear Headphones)',
    screenType: '30mm Precision Driver Acoustic Enclosure',
    operatingSystemChip: 'Sony V1 + QN1 ANC Processors',
    releaseDate: 'May 2022',
    connectivity: 'Bluetooth 5.2 (Multipoint), USB-C, 3.5mm Aux',
    weight: '250 g',
  },
  // Gaming
  {
    key: 'playstation-5',
    matchTokens: ['ps5', 'playstation 5'],
    brandTokens: ['sony'],
    categories: ['gaming'],
    series: 'PlayStation 5 Series',
    screenSize: 'Up to 4K 120Hz HDMI Output',
    screenType: '4K HDR Console Video Output',
    operatingSystemChip: 'PlayStation OS · AMD Ryzen Zen 2 + RDNA 2',
    releaseDate: 'November 2020',
    connectivity: 'Wi-Fi 6, Gigabit Ethernet, Bluetooth 5.1, HDMI 2.1',
    weight: '3.2 kg',
    defaultRam: '16GB GDDR6',
  },
  {
    key: 'nintendo-switch',
    matchTokens: ['switch oled', 'nintendo switch'],
    brandTokens: ['nintendo'],
    categories: ['gaming'],
    series: 'Nintendo Switch Series',
    screenSize: '7.0-inch',
    screenType: 'Vibrant OLED Handheld Screen',
    operatingSystemChip: 'Horizon OS · NVIDIA Custom Tegra',
    releaseDate: 'October 2021',
    connectivity: 'Wi-Fi, Bluetooth 4.1, USB-C, Docked HDMI',
    weight: '420 g',
  },
];

function findMatchingPreset(input: {
  brand?: string;
  model?: string;
  title?: string;
  category?: Category;
}): SpecPresetEntry | undefined {
  const haystack = `${input.brand || ''} ${input.model || ''} ${input.title || ''}`
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const brandLower = (input.brand || '').toLowerCase();

  for (const preset of DEVICE_SPEC_PRESETS) {
    if (preset.categories && input.category && !preset.categories.includes(input.category)) {
      continue;
    }
    if (
      preset.brandTokens &&
      brandLower &&
      !preset.brandTokens.some((b) => brandLower.includes(b) || haystack.includes(b))
    ) {
      continue;
    }
    if (preset.matchTokens.some((token) => haystack.includes(token))) {
      return preset;
    }
  }
  return undefined;
}

function inferSeries(brand: string, model: string, category?: Category): string {
  const cleanModel = model.trim();
  if (!cleanModel) return `${brand || 'Standard'} Series`;
  if (/iphone\s*\d+\s*pro/i.test(cleanModel)) {
    const num = cleanModel.match(/iphone\s*(\d+)/i)?.[1];
    return num ? `iPhone ${num} Pro Series` : 'iPhone Pro Series';
  }
  if (/iphone\s*\d+/i.test(cleanModel)) {
    const num = cleanModel.match(/iphone\s*(\d+)/i)?.[1];
    return num ? `iPhone ${num} Series` : 'iPhone Series';
  }
  if (/galaxy\s*s\d+/i.test(cleanModel)) {
    const num = cleanModel.match(/s(\d+)/i)?.[1];
    return num ? `Galaxy S${num} Series` : 'Galaxy S Series';
  }
  if (/macbook\s*(pro|air)/i.test(cleanModel)) {
    return /pro/i.test(cleanModel) ? 'MacBook Pro Series' : 'MacBook Air Series';
  }
  if (category === 'phones') return `${brand} Smartphone Series`;
  if (category === 'laptops') return `${brand} Laptop Series`;
  if (category === 'tablets') return `${brand} Tablet Series`;
  return `${brand} ${cleanModel.split(' ').slice(0, 2).join(' ')} Series`.trim();
}

function deriveCategoryDefaults(input: {
  category?: Category;
  brand?: string;
  model?: string;
  modelYear?: number;
  yearMade?: number;
  operatingSystem?: string;
  processor?: string;
  screenSize?: string;
}): Omit<
  StructuredDeviceSpecs,
  'model' | 'brand' | 'storageSize' | 'color' | 'extras' | 'source' | 'presetMatchedName'
> {
  const brand = (input.brand || '').trim();
  const model = (input.model || '').trim();
  const yr = input.modelYear || input.yearMade;
  const isApple = brand.toLowerCase().includes('apple') || /iphone|ipad|macbook/i.test(model);

  const releaseDate = yr ? `${yr}` : '';
  const series = inferSeries(brand || 'UrPlug', model, input.category);

  switch (input.category) {
    case 'laptops':
      return {
        series,
        screenSize: input.screenSize || '14.0-inch',
        screenType: isApple ? 'Liquid Retina Display' : 'Full HD Anti-Glare IPS',
        operatingSystemChip: [
          input.operatingSystem || (isApple ? 'macOS' : 'Windows 11 Pro'),
          input.processor || (isApple ? 'Apple Silicon' : 'Intel Core / AMD Ryzen'),
        ]
          .filter(Boolean)
          .join(' · '),
        releaseDate,
        connectivity: 'Wi-Fi 6, Bluetooth 5.2, USB-C / Thunderbolt',
        weight: '1.45 kg',
      };
    case 'tablets':
      return {
        series,
        screenSize: input.screenSize || '10.9-inch',
        screenType: isApple ? 'Liquid Retina IPS' : 'AMOLED / IPS Multi-Touch',
        operatingSystemChip: [
          input.operatingSystem || (isApple ? 'iPadOS' : 'Android'),
          input.processor,
        ]
          .filter(Boolean)
          .join(' · '),
        releaseDate,
        connectivity: 'Wi-Fi 6, Bluetooth 5.2, USB-C',
        weight: '470 g',
      };
    case 'smartwatches':
      return {
        series,
        screenSize: input.screenSize || '44mm Display',
        screenType: 'Always-On OLED / AMOLED',
        operatingSystemChip: [
          input.operatingSystem || (isApple ? 'watchOS' : 'Wear OS'),
          input.processor,
        ]
          .filter(Boolean)
          .join(' · '),
        releaseDate,
        connectivity: 'Bluetooth 5.3, Wi-Fi, GPS, NFC',
        weight: '42 g',
      };
    case 'audio':
      return {
        series,
        screenSize: input.screenSize || 'Compact Acoustic Form Factor',
        screenType: 'Dynamic Driver + Active Noise Cancellation',
        operatingSystemChip: input.processor || `${brand || 'Digital'} Low-Latency DSP`,
        releaseDate,
        connectivity: 'Bluetooth 5.3, USB-C Charging',
        weight: '55 g – 250 g',
      };
    case 'gaming':
      return {
        series,
        screenSize: input.screenSize || 'Up to 4K 120Hz Output',
        screenType: '4K HDR Console / Portable Display',
        operatingSystemChip: [input.operatingSystem || 'Console OS', input.processor]
          .filter(Boolean)
          .join(' · '),
        releaseDate,
        connectivity: 'Wi-Fi 6, Bluetooth, HDMI / USB-C',
        weight: '3.2 kg',
      };
    case 'cameras':
      return {
        series,
        screenSize: input.screenSize || '3.0-inch Vari-Angle LCD',
        screenType: 'APS-C / Full-Frame Imaging Sensor',
        operatingSystemChip: input.processor || `${brand || 'Optical'} Image Processor`,
        releaseDate,
        connectivity: 'Wi-Fi, Bluetooth, USB-C, SD UHS-II',
        weight: '510 g',
      };
    case 'phone_accessories':
    case 'computer_accessories':
    case 'accessories':
      return {
        series,
        screenSize: input.screenSize || 'Standard Fit Specification',
        screenType: 'Precision Accessory Hardware',
        operatingSystemChip: input.operatingSystem || 'Universal Plug-and-Play Compatibility',
        releaseDate,
        connectivity: 'USB-C PD / MagSafe / Universal Fit',
        weight: '120 g',
      };
    case 'phones':
    default:
      return {
        series,
        screenSize: input.screenSize || '6.1-inch',
        screenType: isApple ? 'Super Retina XDR OLED' : 'AMOLED High-Refresh Display',
        operatingSystemChip: [
          input.operatingSystem || (isApple ? 'iOS' : 'Android'),
          input.processor || (isApple ? 'Apple Bionic' : 'Snapdragon / Tensor'),
        ]
          .filter(Boolean)
          .join(' · '),
        releaseDate,
        connectivity: '5G / 4G LTE, Wi-Fi 6, Bluetooth 5.2, Physical SIM + eSIM',
        weight: '185 g',
      };
  }
}

export interface LookupSpecsInput {
  category?: Category;
  brand?: string;
  model?: string;
  title?: string;
  storage?: string;
  storageCapacity?: string;
  ram?: string;
  color?: string;
  modelYear?: number;
  yearMade?: number;
  operatingSystem?: string;
  processor?: string;
  screenSize?: string;
  simStatus?: string;
  isWifiOnly?: boolean;
  categorySpecs?: Record<string, string>;
}

/**
 * Resolves clean, structured hardware specifications from the curated catalog
 * and derives sensible defaults for legacy/custom devices while respecting vendor overrides.
 */
export function lookupDeviceSpecifications(input: LookupSpecsInput): StructuredDeviceSpecs {
  const preset = findMatchingPreset(input);
  const derived = deriveCategoryDefaults(input);
  const overrides = input.categorySpecs || {};

  const getOverride = (...keys: string[]) => {
    for (const k of keys) {
      const val = overrides[k];
      if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    }
    return undefined;
  };

  const hasVendorOverride = Object.keys(overrides).some(
    (k) => typeof overrides[k] === 'string' && overrides[k].trim().length > 0
  );

  const osChipCombined =
    getOverride('Operating System / Chip', 'operatingSystemChip', 'chipset', 'osChip') ||
    (input.operatingSystem && input.processor
      ? `${input.operatingSystem} · ${input.processor}`
      : preset?.operatingSystemChip || derived.operatingSystemChip);

  let connectivity =
    getOverride('Connectivity / 5G', 'Connectivity', 'connectivity') ||
    preset?.connectivity ||
    derived.connectivity;

  if (input.isWifiOnly && !connectivity.toLowerCase().includes('wi-fi only')) {
    connectivity = `Wi-Fi Only (${connectivity.replace(/5G,\s*/i, '')})`;
  } else if (
    input.simStatus &&
    input.simStatus.toLowerCase().includes('unlocked') &&
    !connectivity.toLowerCase().includes('sim')
  ) {
    connectivity = `${connectivity} · Unlocked SIM`;
  }

  const storageSize =
    getOverride('Storage Size', 'storageSize', 'storage') ||
    input.storage ||
    input.storageCapacity ||
    'Standard';

  const ram = getOverride('RAM / Memory', 'ram') || input.ram || preset?.defaultRam;

  const knownCoreKeys = new Set([
    'model',
    'Model',
    'brand',
    'Brand',
    'series',
    'Series',
    'screenSize',
    'Screen Size',
    'screenType',
    'Screen Type',
    'storage',
    'storageSize',
    'Storage Size',
    'operatingSystemChip',
    'Operating System / Chip',
    'chipset',
    'osChip',
    'color',
    'Color',
    'Colour',
    'releaseDate',
    'Release Date',
    'connectivity',
    'Connectivity',
    'Connectivity / 5G',
    'weight',
    'Weight',
    'ram',
    'RAM / Memory',
  ]);

  const extras: Array<{ label: string; value: string }> = [
    ...(preset?.extras || []),
    ...Object.entries(overrides)
      .filter(([k, v]) => !knownCoreKeys.has(k) && typeof v === 'string' && v.trim().length > 0)
      .map(([label, value]) => ({ label, value: value.trim() })),
  ];

  return {
    model: getOverride('Model', 'model') || input.model || input.title || 'Verified Device',
    brand: getOverride('Brand', 'brand') || input.brand || 'Verified Brand',
    series: getOverride('Series', 'series') || preset?.series || derived.series,
    screenSize:
      getOverride('Screen Size', 'screenSize') ||
      input.screenSize ||
      preset?.screenSize ||
      derived.screenSize,
    screenType:
      getOverride('Screen Type', 'screenType') || preset?.screenType || derived.screenType,
    storageSize,
    operatingSystemChip: osChipCombined,
    color: getOverride('Color', 'Colour', 'color') || input.color || 'Standard Finish',
    releaseDate:
      getOverride('Release Date', 'releaseDate') ||
      preset?.releaseDate ||
      (input.modelYear ? String(input.modelYear) : derived.releaseDate),
    connectivity,
    weight: getOverride('Weight', 'weight') || preset?.weight || derived.weight,
    ram,
    extras,
    source: hasVendorOverride ? 'vendor_override' : preset ? 'preset' : 'derived',
    presetMatchedName: preset?.key,
  };
}

/**
 * Builds vendor-editable `categorySpecs` key-value map populated with automatic presets/defaults.
 */
export function buildAutoPopulatedCategorySpecs(input: LookupSpecsInput): Record<string, string> {
  const resolved = lookupDeviceSpecifications(input);
  const map: Record<string, string> = {
    Series: resolved.series,
    'Screen Size': resolved.screenSize,
    'Screen Type': resolved.screenType,
    'Operating System / Chip': resolved.operatingSystemChip,
    ...(resolved.releaseDate ? { 'Release Date': resolved.releaseDate } : {}),
    'Connectivity / 5G': resolved.connectivity,
    Weight: resolved.weight,
  };
  if (resolved.ram) {
    map['RAM / Memory'] = resolved.ram;
  }
  for (const ex of resolved.extras) {
    map[ex.label] = ex.value;
  }
  return map;
}

/**
 * Merges a listing's stored specs with the shopper's active configuration selection
 * (Color, Storage, Model, Chipset, Screen Size) for live PDP rendering.
 */
export function mergeDeviceSpecifications(
  listing: DeviceListing,
  activeVariant?: {
    storage?: string;
    color?: string;
    model?: string;
    chipset?: string;
    screenSize?: string;
    ram?: string;
    simStatus?: string;
    connectivity?: string;
    caseSize?: string;
    edition?: string;
  }
): StructuredDeviceSpecs {
  const dynamicOverrides: Record<string, string> = {
    ...(listing.categorySpecs || {}),
  };
  if (activeVariant?.connectivity) {
    dynamicOverrides['Connectivity / 5G'] = activeVariant.connectivity;
  }
  if (activeVariant?.caseSize) {
    dynamicOverrides['Case Size'] = activeVariant.caseSize;
  }
  if (activeVariant?.edition) {
    dynamicOverrides['Edition'] = activeVariant.edition;
  }
  return lookupDeviceSpecifications({
    category: listing.category,
    brand: listing.brand,
    model: activeVariant?.model || listing.model,
    title: listing.title,
    storage: activeVariant?.storage || listing.storage || listing.storageCapacity,
    storageCapacity: listing.storageCapacity,
    ram: activeVariant?.ram || listing.ram,
    color: activeVariant?.color || listing.color,
    modelYear: listing.modelYear,
    yearMade: listing.yearMade,
    operatingSystem: listing.operatingSystem,
    processor: activeVariant?.chipset || listing.processor,
    screenSize: activeVariant?.screenSize || activeVariant?.caseSize || listing.screenSize,
    simStatus: activeVariant?.simStatus || listing.simStatus,
    isWifiOnly:
      activeVariant?.connectivity?.toLowerCase().includes('wi-fi only') ||
      listing.isWifiOnly,
    categorySpecs: dynamicOverrides,
  });
}

/**
 * Formats a cosmetic grade cleanly for customer-facing UI (never exposing Grade A/B/C/D codes).
 */
export function formatCustomerConditionLabel(grade?: string | null): 'Excellent' | 'Very Good' | 'Good' {
  const normalized = (grade || '').trim().toLowerCase();
  if (normalized === 'grade a' || normalized === 'excellent' || normalized === 'a') {
    return 'Excellent';
  }
  if (normalized === 'grade c' || normalized === 'good' || normalized === 'c') {
    return 'Good';
  }
  return 'Very Good';
}
