export type ConditionClassification =
  | 'new'
  | 'open_box'
  | 'pre_owned'
  | 'refurbished'
  | 'repaired'
  | 'for_parts';

export interface ConditionDefinition {
  id: ConditionClassification;
  label: string;
  shortLabel: string;
  summary: string;
  expectsGrade: boolean;
}

export const CONDITION_CLASSIFICATIONS: ConditionDefinition[] = [
  {
    id: 'new',
    label: 'Brand New (Sealed)',
    shortLabel: 'Brand New',
    summary: 'Factory sealed or unused retail unit with original packaging and manufacturer contents.',
    expectsGrade: false,
  },
  {
    id: 'open_box',
    label: 'Open Box',
    shortLabel: 'Open Box',
    summary: 'Unsealed for inspection or display with minimal to no real-world use. Confirm included accessories.',
    expectsGrade: true,
  },
  {
    id: 'pre_owned',
    label: 'Pre-Owned (Foreign-Used)',
    shortLabel: 'Pre-Owned',
    summary: 'Previously owned device tested for disclosed condition. Cosmetic appearance is graded separately from function.',
    expectsGrade: true,
  },
  {
    id: 'refurbished',
    label: 'Refurbished',
    shortLabel: 'Refurbished',
    summary: 'Professionally restored and tested with replaced wear components disclosed clearly.',
    expectsGrade: true,
  },
  {
    id: 'repaired',
    label: 'Repaired (Disclosed)',
    shortLabel: 'Repaired',
    summary: 'Previously repaired unit. Specific replaced parts and part origin must be disclosed honestly.',
    expectsGrade: true,
  },
  {
    id: 'for_parts',
    label: 'Not Working / For Parts',
    shortLabel: 'For Parts',
    summary: 'Sold strictly with disclosed faults or non-working status for repair or spare components.',
    expectsGrade: false,
  },
];

export interface CosmeticGradeDefinition {
  key: 'Grade A' | 'Grade B' | 'Grade C' | 'Grade D';
  customerLabel: string;
  summary: string;
  screen: string;
  body: string;
}

export const COSMETIC_GRADE_DEFINITIONS: CosmeticGradeDefinition[] = [
  {
    key: 'Grade A',
    customerLabel: 'Excellent',
    summary: 'Nearly flawless appearance with minimal visible wear at arm’s length.',
    screen: 'Clean glass with no noticeable scratches when powered on.',
    body: 'Little to no visible scuffs or marks on frame or chassis.',
  },
  {
    key: 'Grade B',
    customerLabel: 'Very Good',
    summary: 'Clean everyday appearance with light cosmetic marks from normal use.',
    screen: 'Light micro-scratches possible, invisible or barely visible during use.',
    body: 'Minor scuffs or faint marks on corners or rear housing.',
  },
  {
    key: 'Grade C',
    customerLabel: 'Good',
    summary: 'Clearly used appearance with visible wear; functional state disclosed separately.',
    screen: 'Visible scratches possible; no undisclosed cracks unless explicitly stated.',
    body: 'Noticeable dents, scuffs, or finish wear.',
  },
  {
    key: 'Grade D',
    customerLabel: 'Fair / Heavily Worn',
    summary: 'Heavy cosmetic wear or structural marks; check disclosed faults carefully.',
    screen: 'Heavy scratches, bruising, or disclosed glass damage.',
    body: 'Heavy dents, missing coatings, or frame wear.',
  },
];

export type GameDeliveryFormat =
  | 'physical_disc'
  | 'digital_code_unused'
  | 'installed_on_console'
  | 'vendor_account_tied'
  | 'transferable_license';

export interface ConsoleGameEntry {
  title: string;
  format: GameDeliveryFormat;
  platform?: string;
  transferable: boolean;
  accountRequired: boolean;
  notes?: string;
}

export type ShutterCountStatus = 'verified' | 'vendor_reported' | 'unknown';
export type CameraKitType = 'body_only' | 'camera_with_lens' | 'lens_only' | 'complete_kit';
export type PartOriginStatus = 'genuine_original' | 'genuine_used' | 'third_party' | 'repaired' | 'unknown';

export interface ReplacedComponentEntry {
  component: string;
  partStatus: PartOriginStatus;
  verifiedSource?: string;
  notes?: string;
}

export interface GamingConsoleAttributes {
  platform?: 'PlayStation 5' | 'PlayStation 4' | 'Xbox Series X/S' | 'Xbox One' | 'Nintendo Switch' | 'Handheld PC' | 'Other';
  modelVariant?: string;
  edition?: 'Disc Edition' | 'Digital Edition' | 'OLED' | 'Standard' | 'Slim' | 'Pro' | 'Fat / Original' | 'Other';
  storageCapacity?: string;
  region?: string;
  controllerCount?: number;
  controllerType?: string;
  controllerCondition?: string;
  powerCableIncluded?: boolean;
  hdmiCableIncluded?: boolean;
  chargingDockIncluded?: boolean;
  originalBoxIncluded?: boolean;
  onlineMultiplayerStatus?: 'Supported & Clean' | 'Offline Only' | 'Unknown' | 'Restricted / Banned';
  modificationStatus?: 'Unmodified / Original Firmware' | 'Modified / Jailbroken / Custom Firmware' | 'Unknown';
  modificationDetails?: string;
  repairOrCleaningHistory?: string;
  banStatus?: 'Not Banned (Vendor Reported)' | 'Banned from Online Services' | 'Not Checked';
  gamesIncluded?: ConsoleGameEntry[];
  gamesInstalled?: ConsoleGameEntry[];
  whatsNotIncluded?: string[];
}

export interface CameraAttributes {
  kitType?: CameraKitType;
  sensorFormat?: 'Full-Frame' | 'APS-C' | 'Micro Four Thirds' | '1-Inch' | 'Medium Format' | 'Other';
  megapixels?: string;
  lensMount?: string;
  includedLens?: string;
  shutterCount?: number | null;
  shutterCountStatus?: ShutterCountStatus;
  shutterCountMethod?: string;
  videoCapabilities?: string;
  autofocusStatus?: 'Working' | 'Faulty' | 'Not tested' | 'Not applicable';
  stabilisationIbis?: 'Working' | 'Not present' | 'Faulty' | 'Not tested';
  viewfinderCondition?: string;
  sensorCondition?: string;
  lensCondition?: string;
  batteryIncluded?: boolean;
  chargerIncluded?: boolean;
  memoryCardIncluded?: string;
  originalBoxIncluded?: boolean;
  repairHistory?: string;
  whatsNotIncluded?: string[];
}

export interface MonitorAttributes {
  screenSizeInches?: number;
  panelType?: 'IPS' | 'OLED' | 'QD-OLED' | 'Mini-LED' | 'VA' | 'TN' | 'Other';
  resolution?: string;
  refreshRateHz?: number;
  responseTimeMs?: string;
  aspectRatio?: string;
  hdrSupport?: string;
  ports?: string;
  standIncluded?: boolean;
  deadPixelCheck?: 'None observed (Vendor reported)' | 'Disclosed dead/stuck pixels' | 'Not tested';
  backlightBleedNotes?: string;
  powerCableIncluded?: boolean;
  videoCableIncluded?: string;
}

export interface PhoneSpecificAttributes {
  batteryHealthStatus?: 'Reported %' | 'Normal / Unmeasured' | 'Not available in OS' | 'Unknown';
  batteryCycleCount?: number | null;
  regionCode?: string;
  simConfiguration?: 'Physical SIM' | 'eSIM Only' | 'Physical SIM + eSIM' | 'Dual Physical SIM' | 'Wi-Fi Only';
  waterDamageDisclosure?: 'No known liquid exposure' | 'Liquid indicator triggered / disclosed' | 'Unknown';
  repairHistoryDisclosure?: 'No known repair history (Vendor reported)' | 'Repairs disclosed below' | 'Unknown';
  replacedComponentsDetailed?: ReplacedComponentEntry[];
  partsAndServiceHistoryScreen?: 'No messages shown' | 'Genuine part message' | 'Used part message' | 'Unknown part message' | 'Not applicable / Android';
  whatsNotIncluded?: string[];
}

export type CategoryAttributeFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'select'
  | 'multi_select'
  | 'games_list'
  | 'parts_list';

export interface CategoryAttributeSchema {
  key: string;
  label: string;
  fieldType: CategoryAttributeFieldType;
  groupName: string;
  options?: string[];
  required?: boolean;
  filterable?: boolean;
  helpText?: string;
  placeholder?: string;
}

export const CATEGORY_ATTRIBUTE_SCHEMAS: Record<string, CategoryAttributeSchema[]> = {
  phones: [
    { key: 'simConfiguration', label: 'SIM Configuration', fieldType: 'select', groupName: 'Network & Region', options: ['Physical SIM', 'eSIM Only', 'Physical SIM + eSIM', 'Dual Physical SIM'], required: true, filterable: true, helpText: 'US iPhone 14+ models are eSIM Only with no physical SIM tray.' },
    { key: 'regionCode', label: 'Region / Variant Code', fieldType: 'text', groupName: 'Network & Region', placeholder: 'e.g. LL/A (US), ZP/A (HK), B/A (UK), SM-S918B', filterable: false, helpText: 'Enter the exact model region code if known. Do not guess.' },
    { key: 'batteryCycleCount', label: 'Battery Cycle Count (if shown)', fieldType: 'number', groupName: 'Battery & Parts', filterable: false, helpText: 'Available on iPhone 15+ and newer Pixels. Leave blank if unavailable.' },
    { key: 'partsAndServiceHistoryScreen', label: 'Parts & Service History Status', fieldType: 'select', groupName: 'Battery & Parts', options: ['No messages shown', 'Genuine part message', 'Used part message', 'Unknown part message', 'Not applicable / Android'], filterable: true, helpText: 'On iPhone (iOS 15.2+), check Settings → General → About → Parts and Service History.' },
    { key: 'repairHistoryDisclosure', label: 'Repair History Disclosure', fieldType: 'select', groupName: 'Battery & Parts', options: ['No known repair history (Vendor reported)', 'Repairs disclosed below', 'Unknown'], required: true, helpText: '“No known repair history” reflects what the vendor knows — it does not prove a device was never repaired.' },
    { key: 'waterDamageDisclosure', label: 'Liquid / Water Exposure', fieldType: 'select', groupName: 'Battery & Parts', options: ['No known liquid exposure', 'Liquid indicator triggered / disclosed', 'Unknown'] },
    { key: 'replacedComponentsDetailed', label: 'Replaced Parts Breakdown', fieldType: 'parts_list', groupName: 'Battery & Parts', helpText: 'List any replaced screen, battery, camera, or housing and its origin (Genuine / Used Genuine / Third-Party / Unknown).' },
  ],
  laptops: [
    { key: 'processor', label: 'Processor / Chip', fieldType: 'text', groupName: 'Core Hardware', required: true, filterable: true, placeholder: 'e.g. Apple M2 Pro, Intel Core i7-1265U' },
    { key: 'ram', label: 'RAM (Memory)', fieldType: 'select', groupName: 'Core Hardware', options: ['4GB', '8GB', '16GB', '18GB', '24GB', '32GB', '36GB', '48GB', '64GB', '96GB', '128GB'], required: true, filterable: true },
    { key: 'storageType', label: 'Storage Type', fieldType: 'select', groupName: 'Core Hardware', options: ['NVMe SSD', 'SATA SSD', 'HDD', 'Unified Apple SSD', 'eMMC'] },
    { key: 'gpu', label: 'Graphics (GPU)', fieldType: 'text', groupName: 'Core Hardware', placeholder: 'e.g. Integrated Iris Xe, RTX 4060 8GB', filterable: true },
    { key: 'screenSize', label: 'Screen Size & Resolution', fieldType: 'text', groupName: 'Display & Input', placeholder: 'e.g. 14.2" Liquid Retina XDR' },
    { key: 'keyboardLayout', label: 'Keyboard Layout', fieldType: 'select', groupName: 'Display & Input', options: ['US ANSI', 'UK ISO', 'Backlit US', 'Backlit UK', 'Other'] },
    { key: 'mdmBiosStatus', label: 'BIOS / MDM / Activation Lock', fieldType: 'select', groupName: 'Security & Battery', options: ['Clean & Unlocked', 'BIOS Password Present (Disclosed)', 'MDM Enrolled (Disclosed)', 'Not Checked'], required: true },
    { key: 'chargerWattage', label: 'Included Charger', fieldType: 'text', groupName: 'Security & Battery', placeholder: 'e.g. Original 67W USB-C MagSafe 3 / None' },
  ],
  gaming: [
    { key: 'platform', label: 'Console Platform', fieldType: 'select', groupName: 'Console Identity', options: ['PlayStation 5', 'PlayStation 4', 'Xbox Series X/S', 'Xbox One', 'Nintendo Switch', 'Handheld PC', 'Other'], required: true, filterable: true },
    { key: 'modelVariant', label: 'Model Revision / Form Factor', fieldType: 'text', groupName: 'Console Identity', placeholder: 'e.g. PS5 Fat, PS5 Slim, PS4 Fat, PS4 Slim, PS4 Pro, Switch OLED', filterable: true },
    { key: 'edition', label: 'Edition / Drive Type', fieldType: 'select', groupName: 'Console Identity', options: ['Disc Edition', 'Digital Edition', 'OLED', 'Standard', 'Slim', 'Pro', 'Fat / Original', 'Other'], required: true, filterable: true },
    { key: 'storageCapacity', label: 'Internal Storage', fieldType: 'select', groupName: 'Console Identity', options: ['32GB', '64GB', '500GB', '825GB', '1TB', '2TB', 'Other'], filterable: true },
    { key: 'controllerCount', label: 'Controllers Included', fieldType: 'number', groupName: 'Controllers & Accessories', required: true, filterable: true, helpText: 'Enter exact number of working controllers included.' },
    { key: 'controllerCondition', label: 'Controller Condition & Drift Check', fieldType: 'text', groupName: 'Controllers & Accessories', placeholder: 'e.g. 2 original DualSense, no stick drift observed' },
    { key: 'powerCableIncluded', label: 'Power Cable Included', fieldType: 'boolean', groupName: 'Controllers & Accessories' },
    { key: 'hdmiCableIncluded', label: 'HDMI Cable Included', fieldType: 'boolean', groupName: 'Controllers & Accessories' },
    { key: 'originalBoxIncluded', label: 'Original Box Included', fieldType: 'boolean', groupName: 'Controllers & Accessories' },
    { key: 'onlineMultiplayerStatus', label: 'Online / Multiplayer Status', fieldType: 'select', groupName: 'Software & Integrity', options: ['Supported & Clean', 'Offline Only', 'Unknown', 'Restricted / Banned'], required: true, filterable: true },
    { key: 'modificationStatus', label: 'Modification / Firmware Status', fieldType: 'select', groupName: 'Software & Integrity', options: ['Unmodified / Original Firmware', 'Modified / Jailbroken / Custom Firmware', 'Unknown'], required: true, filterable: true, helpText: 'Jailbroken or modded consoles MUST be disclosed explicitly — Sony/Nintendo/Microsoft may permanently ban modified consoles from online play.' },
    { key: 'modificationDetails', label: 'Modification Details (if modified)', fieldType: 'textarea', groupName: 'Software & Integrity', placeholder: 'Describe firmware version, hardware mods, or online restrictions.' },
    { key: 'gamesIncluded', label: 'Games Included (Physical Discs / Unused Codes)', fieldType: 'games_list', groupName: 'Games', helpText: 'Only list games with physical discs or unused redeemable codes here. Never promise vendor-account games as transferable ownership.' },
    { key: 'gamesInstalled', label: 'Games Installed on Console (Digital / Pre-Installed)', fieldType: 'games_list', groupName: 'Games', helpText: 'Clearly mark whether each installed game is tied to a vendor account or requires the buyer’s own license/subscription.' },
  ],
  cameras: [
    { key: 'kitType', label: 'Listing Format (Body vs Kit)', fieldType: 'select', groupName: 'Kit Configuration', options: ['body_only', 'camera_with_lens', 'lens_only', 'complete_kit'], required: true, filterable: true, helpText: 'Clearly state whether a lens is included so buyers never assume a body-only listing comes with one.' },
    { key: 'sensorFormat', label: 'Sensor Format', fieldType: 'select', groupName: 'Camera Specs', options: ['Full-Frame', 'APS-C', 'Micro Four Thirds', '1-Inch', 'Medium Format', 'Other'], filterable: true },
    { key: 'megapixels', label: 'Resolution (Megapixels)', fieldType: 'text', groupName: 'Camera Specs', placeholder: 'e.g. 24.2MP, 33MP, 45MP' },
    { key: 'lensMount', label: 'Lens Mount', fieldType: 'text', groupName: 'Camera Specs', placeholder: 'e.g. Sony E-Mount, Canon RF, Nikon Z, Fuji X', filterable: true },
    { key: 'includedLens', label: 'Included Lens (if kit/lens)', fieldType: 'text', groupName: 'Kit Configuration', placeholder: 'e.g. Sony FE 28-70mm f/3.5-5.6 OSS (or None — Body Only)' },
    { key: 'shutterCount', label: 'Shutter Count', fieldType: 'number', groupName: 'Condition & Verification', helpText: 'Leave blank if unknown. Electronic-only shutters may not track mechanical actuations.' },
    { key: 'shutterCountStatus', label: 'Shutter Count Source', fieldType: 'select', groupName: 'Condition & Verification', options: ['verified', 'vendor_reported', 'unknown'], required: true, filterable: true, helpText: 'Distinguish tool-verified EXIF readouts from vendor estimates or unknown counts.' },
    { key: 'videoCapabilities', label: 'Video Recording', fieldType: 'text', groupName: 'Camera Specs', placeholder: 'e.g. 4K 60fps 10-bit' },
    { key: 'autofocusStatus', label: 'Autofocus Status', fieldType: 'select', groupName: 'Condition & Verification', options: ['Working', 'Faulty', 'Not tested', 'Not applicable'], required: true },
    { key: 'stabilisationIbis', label: 'Image Stabilisation (IBIS)', fieldType: 'select', groupName: 'Condition & Verification', options: ['Working', 'Not present', 'Faulty', 'Not tested'] },
    { key: 'sensorCondition', label: 'Sensor / Dust / Fungus Check', fieldType: 'text', groupName: 'Condition & Verification', placeholder: 'e.g. Clean, no dust spots or fungus observed' },
    { key: 'lensCondition', label: 'Lens Glass Condition', fieldType: 'text', groupName: 'Condition & Verification', placeholder: 'e.g. No haze, fungus, or front-element scratches' },
    { key: 'batteryIncluded', label: 'Battery Included', fieldType: 'boolean', groupName: 'Included Accessories' },
    { key: 'chargerIncluded', label: 'Charger Included', fieldType: 'boolean', groupName: 'Included Accessories' },
    { key: 'memoryCardIncluded', label: 'Memory Card Included', fieldType: 'text', groupName: 'Included Accessories', placeholder: 'e.g. 64GB SDXC UHS-II / None' },
  ],
  tablets: [
    { key: 'connectivity', label: 'Connectivity', fieldType: 'select', groupName: 'Specs', options: ['Wi-Fi Only', 'Wi-Fi + Cellular (Unlocked)', 'Wi-Fi + Cellular (Locked)'], required: true, filterable: true },
    { key: 'screenSize', label: 'Display Size', fieldType: 'text', groupName: 'Specs', placeholder: 'e.g. 11-inch Liquid Retina', filterable: true },
    { key: 'processor', label: 'Chip / Processor', fieldType: 'text', groupName: 'Specs', placeholder: 'e.g. Apple M2, Snapdragon 8 Gen 2', filterable: true },
    { key: 'stylusCompatibility', label: 'Stylus Support', fieldType: 'text', groupName: 'Accessories', placeholder: 'e.g. Apple Pencil 2 (Not Included)' },
    { key: 'keyboardIncluded', label: 'Keyboard Case Included', fieldType: 'boolean', groupName: 'Accessories' },
    { key: 'activationLock', label: 'iCloud / Google Lock Status', fieldType: 'select', groupName: 'Security', options: ['Clean & Removed', 'Locked (Disclosed)', 'Not Checked'], required: true },
  ],
  smartwatches: [
    { key: 'caseSize', label: 'Case Size', fieldType: 'select', groupName: 'Specs', options: ['38mm', '40mm', '41mm', '42mm', '44mm', '45mm', '46mm', '47mm', '49mm', 'Other'], required: true, filterable: true },
    { key: 'connectivity', label: 'Connectivity', fieldType: 'select', groupName: 'Specs', options: ['GPS / Wi-Fi Only', 'GPS + Cellular (eSIM)', 'Bluetooth'], required: true, filterable: true },
    { key: 'bandIncluded', label: 'Strap / Band Included', fieldType: 'text', groupName: 'Accessories', placeholder: 'e.g. Midnight Sport Band M/L' },
    { key: 'chargerIncluded', label: 'Charging Puck Included', fieldType: 'boolean', groupName: 'Accessories' },
    { key: 'activationLock', label: 'Activation / Account Lock', fieldType: 'select', groupName: 'Security', options: ['Clean & Unpaired', 'Locked (Disclosed)', 'Not Checked'], required: true },
  ],
  audio: [
    { key: 'audioType', label: 'Audio Type', fieldType: 'select', groupName: 'Specs', options: ['True Wireless Earbuds', 'Over-Ear Headphones', 'On-Ear Headphones', 'Bluetooth Speaker', 'Soundbar', 'Studio Monitor', 'Microphone'], required: true, filterable: true },
    { key: 'ancSupport', label: 'Noise Cancellation (ANC)', fieldType: 'boolean', groupName: 'Specs', filterable: true },
    { key: 'connectivity', label: 'Connectivity', fieldType: 'select', groupName: 'Specs', options: ['Bluetooth', 'Wired (3.5mm / USB-C / XLR)', 'Wireless 2.4GHz + Bluetooth'], required: true, filterable: true },
    { key: 'earTipHygieneNote', label: 'Ear Tips / Pads Condition', fieldType: 'text', groupName: 'Hygiene & Condition', placeholder: 'e.g. Sanitized original tips / New replacement cushions' },
    { key: 'chargingCaseIncluded', label: 'Charging Case Included (Earbuds)', fieldType: 'boolean', groupName: 'Accessories' },
  ],
  monitors: [
    { key: 'screenSizeInches', label: 'Screen Size (Inches)', fieldType: 'number', groupName: 'Display', required: true, filterable: true },
    { key: 'panelType', label: 'Panel Type', fieldType: 'select', groupName: 'Display', options: ['IPS', 'OLED', 'QD-OLED', 'Mini-LED', 'VA', 'TN', 'Other'], required: true, filterable: true },
    { key: 'resolution', label: 'Native Resolution', fieldType: 'select', groupName: 'Display', options: ['1080p Full HD', '1440p QHD', '4K UHD', '5K Retina', 'Ultrawide QHD', 'Ultrawide 5K2K'], required: true, filterable: true },
    { key: 'refreshRateHz', label: 'Refresh Rate (Hz)', fieldType: 'select', groupName: 'Display', options: ['60', '75', '100', '120', '144', '165', '240', '360'], required: true, filterable: true },
    { key: 'ports', label: 'Video & USB Ports', fieldType: 'text', groupName: 'Connectivity', placeholder: 'e.g. 2× HDMI 2.1, DisplayPort 1.4, USB-C 90W PD' },
    { key: 'deadPixelCheck', label: 'Dead / Stuck Pixel Check', fieldType: 'select', groupName: 'Condition', options: ['None observed (Vendor reported)', 'Disclosed dead/stuck pixels', 'Not tested'], required: true },
    { key: 'standIncluded', label: 'Original Stand Included', fieldType: 'boolean', groupName: 'Included Accessories' },
    { key: 'powerCableIncluded', label: 'Power Cable Included', fieldType: 'boolean', groupName: 'Included Accessories' },
  ],
  networking: [
    { key: 'deviceType', label: 'Device Type', fieldType: 'select', groupName: 'Specs', options: ['Wi-Fi Router', 'Mesh System', '5G / 4G CPE Modem', 'Network Switch', 'Access Point', 'Starlink Kit'], required: true, filterable: true },
    { key: 'wifiStandard', label: 'Wi-Fi Standard', fieldType: 'select', groupName: 'Specs', options: ['Wi-Fi 5 (802.11ac)', 'Wi-Fi 6 (802.11ax)', 'Wi-Fi 6E', 'Wi-Fi 7', 'Ethernet Only'], filterable: true },
    { key: 'carrierLock', label: 'Carrier Lock Status', fieldType: 'select', groupName: 'Specs', options: ['Unlocked', 'Locked (Disclosed)', 'Not Applicable'], filterable: true },
  ],
  storage: [
    { key: 'storageType', label: 'Storage Media Type', fieldType: 'select', groupName: 'Specs', options: ['External SSD', 'Internal NVMe SSD', 'External HDD', 'SD / microSD Card', 'CFexpress Card', 'NAS Drive'], required: true, filterable: true },
    { key: 'capacity', label: 'Capacity', fieldType: 'select', groupName: 'Specs', options: ['64GB', '128GB', '256GB', '512GB', '1TB', '2TB', '4TB', '8TB', '16TB+'], required: true, filterable: true },
    { key: 'interface', label: 'Interface / Speed', fieldType: 'text', groupName: 'Specs', placeholder: 'e.g. USB-C 3.2 Gen 2 (1050MB/s), UHS-II V90' },
    { key: 'smartHealthStatus', label: 'Drive Health / SMART Status', fieldType: 'select', groupName: 'Condition', options: ['Healthy / Verified', 'Good', 'Degraded (Disclosed)', 'Not Checked (Brand New)', 'Not tested'] },
  ],
  accessories: [
    { key: 'accessoryType', label: 'Accessory Type', fieldType: 'text', groupName: 'Compatibility', required: true, filterable: true },
    { key: 'connectorType', label: 'Connector / Interface', fieldType: 'select', groupName: 'Compatibility', options: ['USB-C', 'Lightning', 'MagSafe', '3.5mm', 'Bluetooth', 'HDMI', 'DisplayPort', 'Universal'], filterable: true },
    { key: 'wattageRating', label: 'Wattage Rating (Chargers/Cables)', fieldType: 'number', groupName: 'Specs' },
    { key: 'compatibleModels', label: 'Compatible Devices', fieldType: 'text', groupName: 'Compatibility', placeholder: 'e.g. iPhone 15 Pro, MacBook Air M2' },
  ],
};

export function getCategoryAttributeSchema(category: string): CategoryAttributeSchema[] {
  const key = String(category || '').toLowerCase();
  if (key === 'computer_accessories') return CATEGORY_ATTRIBUTE_SCHEMAS.accessories;
  return CATEGORY_ATTRIBUTE_SCHEMAS[key] || [];
}

export function formatCameraKitLabel(kitType?: string): string {
  switch (kitType) {
    case 'body_only':
      return 'Body Only (No Lens Included)';
    case 'camera_with_lens':
      return 'Camera + Lens Kit';
    case 'lens_only':
      return 'Lens Only (No Camera Body)';
    case 'complete_kit':
      return 'Complete Kit (Body + Lens + Extras)';
    default:
      return kitType || 'Not specified';
  }
}

export function formatShutterCountBadge(
  count: number | null | undefined,
  status?: string
): { label: string; isVerified: boolean; warning?: string } {
  if (count === null || count === undefined || !Number.isFinite(Number(count)) || status === 'unknown') {
    return {
      label: 'Shutter count: Unknown / Not available',
      isVerified: false,
      warning: 'Ask the vendor before checkout if shutter actuation count matters for your workflow.',
    };
  }
  const formatted = Math.max(0, Math.round(Number(count))).toLocaleString('en-NG');
  if (status === 'verified') {
    return {
      label: `${formatted} actuations (Tool / EXIF verified)`,
      isVerified: true,
    };
  }
  return {
    label: `${formatted} actuations (Vendor reported)`,
    isVerified: false,
    warning: 'Vendor-reported count — independently verify from a raw test shot during your 24-hour inspection.',
  };
}

export function formatGameFormatBadge(format: GameDeliveryFormat): {
  label: string;
  ownershipNote: string;
  isRisky: boolean;
} {
  switch (format) {
    case 'physical_disc':
      return { label: 'Physical Disc', ownershipNote: 'Physical disc included in box — buyer keeps the disc.', isRisky: false };
    case 'digital_code_unused':
      return { label: 'Unused Digital Code', ownershipNote: 'One-time code redeemable on buyer’s own account.', isRisky: false };
    case 'transferable_license':
      return { label: 'Transferable License', ownershipNote: 'Vendor states license can transfer; verify during inspection.', isRisky: false };
    case 'installed_on_console':
      return {
        label: 'Installed on Console',
        ownershipNote: 'Pre-installed digital copy. Ownership is NOT guaranteed after console reset or account removal.',
        isRisky: true,
      };
    case 'vendor_account_tied':
      return {
        label: 'Vendor Account-Tied',
        ownershipNote: 'Tied to a third-party/vendor account. May stop working if password changes, account is recovered, or platform rules intervene.',
        isRisky: true,
      };
  }
}

export interface CategoryValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateCategoryAttributes(
  category: string,
  attrs: Record<string, unknown> | undefined | null,
  conditionType?: ConditionClassification
): CategoryValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const data = attrs && typeof attrs === 'object' ? attrs : {};
  const cat = String(category || '').toLowerCase();

  if (cat === 'gaming') {
    const modStatus = String(data.modificationStatus || '');
    const onlineStatus = String(data.onlineMultiplayerStatus || '');
    if (modStatus === 'Modified / Jailbroken / Custom Firmware') {
      if (!String(data.modificationDetails || '').trim()) {
        errors.push('Modified or jailbroken consoles require explicit modification details.');
      }
      if (onlineStatus === 'Supported & Clean') {
        errors.push(
          'Contradiction: A modified/jailbroken console cannot be marked "Supported & Clean" for online multiplayer without disclosing ban risk.'
        );
      }
      warnings.push('Modified/jailbroken console must display an online-ban and warranty warning prominently.');
    }

    const gamesIncluded = Array.isArray(data.gamesIncluded) ? data.gamesIncluded : [];
    const gamesInstalled = Array.isArray(data.gamesInstalled) ? data.gamesInstalled : [];
    for (const game of [...gamesIncluded, ...gamesInstalled]) {
      if (!game || typeof game !== 'object') continue;
      const g = game as Partial<ConsoleGameEntry>;
      if (!String(g.title || '').trim()) {
        errors.push('Every listed game entry must include a title.');
      }
      if (g.format === 'vendor_account_tied' && g.transferable === true) {
        errors.push(
          `Game "${g.title || 'Untitled'}" is marked vendor-account-tied so it cannot be advertised as transferable ownership.`
        );
      }
    }
    if (gamesIncluded.some((g: any) => g?.format === 'installed_on_console' || g?.format === 'vendor_account_tied')) {
      warnings.push(
        'Installed or vendor-account-tied games should be placed under "Games Installed" rather than "Games Included" so buyers clearly see licensing limits.'
      );
    }
    const controllerCount = Number(data.controllerCount);
    if (data.controllerCount !== undefined && (!Number.isFinite(controllerCount) || controllerCount < 0 || controllerCount > 16)) {
      errors.push('Controller count must be between 0 and 16.');
    }
  }

  if (cat === 'cameras') {
    const kitType = String(data.kitType || '');
    if (kitType === 'camera_with_lens' || kitType === 'complete_kit') {
      if (!String(data.includedLens || '').trim()) {
        warnings.push('Specify the included lens model/focal length for camera kit listings.');
      }
    }
    if (kitType === 'body_only' && String(data.includedLens || '').trim().toLowerCase() !== '' && !String(data.includedLens || '').toLowerCase().includes('none')) {
      errors.push('Body-only camera listing cannot advertise an included lens. Switch kit type to "Camera with Lens".');
    }
    const shutterStatus = String(data.shutterCountStatus || '');
    if (shutterStatus === 'verified' || shutterStatus === 'vendor_reported') {
      const sc = Number(data.shutterCount);
      if (data.shutterCount === undefined || data.shutterCount === null || !Number.isFinite(sc) || sc < 0) {
        errors.push('Enter a valid non-negative shutter count when status is verified or vendor-reported.');
      }
    }
  }

  if (cat === 'phones') {
    const parts = Array.isArray(data.replacedComponentsDetailed) ? data.replacedComponentsDetailed : [];
    const repairDisc = String(data.repairHistoryDisclosure || '');
    if (parts.length > 0 && repairDisc === 'No known repair history (Vendor reported)') {
      errors.push(
        'Contradiction: You listed replaced components, so repair history cannot be "No known repair history".'
      );
    }
  }

  if (conditionType === 'new' && String(data.modificationStatus || '') === 'Modified / Jailbroken / Custom Firmware') {
    errors.push('A Brand New sealed console cannot be marked as modified or jailbroken.');
  }

  return { valid: errors.length === 0, errors, warnings };
}

export interface SearchExpansionResult {
  normalizedQuery: string;
  expandedTerms: string[];
}

const ABBREVIATION_MAP: Array<[RegExp, string]> = [
  [/\bpm\b/g, 'pro max'],
  [/\bmbp\b/g, 'macbook pro'],
  [/\bmba\b/g, 'macbook air'],
  [/\bps5\b/g, 'playstation 5'],
  [/\bps4\b/g, 'playstation 4'],
  [/\bxbx\b/g, 'xbox series x'],
  [/\bxbs\b/g, 'xbox series s'],
  [/\bs24u\b/g, 's24 ultra'],
  [/\bs23u\b/g, 's23 ultra'],
  [/\b15pm\b/g, 'iphone 15 pro max'],
  [/\b16pm\b/g, 'iphone 16 pro max'],
  [/\b14pm\b/g, 'iphone 14 pro max'],
  [/\b13pm\b/g, 'iphone 13 pro max'],
  [/\b15 pro max\b/g, 'iphone 15 pro max'],
  [/\b16 pro max\b/g, 'iphone 16 pro max'],
  [/\b14 pro max\b/g, 'iphone 14 pro max'],
  [/\b13 pro max\b/g, 'iphone 13 pro max'],
  [/\b12 pro max\b/g, 'iphone 12 pro max'],
  [/\b11 pro max\b/g, 'iphone 11 pro max'],
];

export function expandMarketplaceSearchQuery(rawQuery: string): SearchExpansionResult {
  const cleaned = String(rawQuery || '').toLowerCase().replace(/[^\w\s./"-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return { normalizedQuery: '', expandedTerms: [] };
  const terms = new Set<string>([cleaned]);
  let expanded = cleaned;
  for (const [pattern, replacement] of ABBREVIATION_MAP) {
    if (pattern.test(expanded)) {
      const next = expanded.replace(pattern, replacement);
      terms.add(next);
      expanded = next;
    }
  }
  // If user enters "15 pro max" also match "iphone 15 pro max"
  if (/^\d{1,2}\s+(pro|pro max|plus|mini|air)$/i.test(cleaned)) {
    terms.add(`iphone ${cleaned}`);
  }
  return {
    normalizedQuery: cleaned,
    expandedTerms: Array.from(terms),
  };
}

export function getAdaptiveFilterKeysForCategory(category: string): string[] {
  const cat = String(category || '').toLowerCase();
  switch (cat) {
    case 'phones':
      return ['availability', 'brand', 'storage', 'conditionType', 'grade', 'simStatus', 'batteryTier', 'price', 'state'];
    case 'laptops':
      return ['availability', 'brand', 'ram', 'storage', 'processor', 'conditionType', 'grade', 'price', 'state'];
    case 'gaming':
      return ['availability', 'brand', 'platform', 'edition', 'storageCapacity', 'controllerCount', 'modificationStatus', 'conditionType', 'grade', 'price', 'state'];
    case 'cameras':
      return ['availability', 'brand', 'kitType', 'sensorFormat', 'lensMount', 'shutterCountStatus', 'conditionType', 'grade', 'price', 'state'];
    case 'tablets':
      return ['availability', 'brand', 'storage', 'connectivity', 'conditionType', 'grade', 'price', 'state'];
    case 'smartwatches':
      return ['availability', 'brand', 'caseSize', 'connectivity', 'conditionType', 'grade', 'price', 'state'];
    case 'audio':
      return ['availability', 'brand', 'audioType', 'connectivity', 'ancSupport', 'conditionType', 'grade', 'price', 'state'];
    case 'monitors':
      return ['availability', 'brand', 'panelType', 'resolution', 'refreshRateHz', 'conditionType', 'grade', 'price', 'state'];
    case 'networking':
      return ['availability', 'brand', 'deviceType', 'wifiStandard', 'carrierLock', 'conditionType', 'price', 'state'];
    case 'storage':
      return ['availability', 'brand', 'storageType', 'capacity', 'conditionType', 'price', 'state'];
    default:
      return ['availability', 'brand', 'conditionType', 'grade', 'price', 'state'];
  }
}
