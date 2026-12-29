import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { articleAuthors, articleCategories, articles } from './schema.ts';
import {
  estimateReadingTimeMinutes,
  extractHeadingsFromEditorialHtml,
  normalizeEditorialSlug,
  sanitizeEditorialHtml,
} from '../utils/editorialSanitizer.ts';

export const EDITORIAL_AUTHOR_SEED = {
  id: 'author-urplug-editorial',
  slug: 'urplug-editorial-team',
  name: 'UrPlug Editorial Team',
  roleTitle: 'Hardware Research & Marketplace Standards Desk',
  bio: 'The UrPlug Editorial Team produces factual pre-owned hardware buying guides, diagnostic checklists, and marketplace protection explainers for Nigerian shoppers.',
  avatarUrl: '/assets/urplug-icon-192.png',
};

export const EDITORIAL_CATEGORIES_SEED = [
  {
    id: 'ecat-smartphones',
    slug: 'smartphone-buying-guides',
    name: 'Smartphone Buying Guides',
    description: 'Practical guides on checking iPhone and Android variants, battery metrics, SIM locks, and screen originality.',
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'ecat-laptops',
    slug: 'laptop-buying-guides',
    name: 'Laptop Buying Guides',
    description: 'MacBook and Windows workstation buying checks, SSD health, battery cycle counts, and firmware lock verification.',
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'ecat-tablets',
    slug: 'tablet-buying-guides',
    name: 'Tablet Buying Guides',
    description: 'Choosing iPad and Android tablets for study, creative work, and portable productivity in Nigeria.',
    sortOrder: 3,
    isActive: true,
  },
  {
    id: 'ecat-smartwatches',
    slug: 'smartwatch-guides',
    name: 'Smartwatch Guides',
    description: 'Checking watch pairing locks, GPS vs cellular models, case sizing, and water-seal disclosures.',
    sortOrder: 4,
    isActive: true,
  },
  {
    id: 'ecat-audio',
    slug: 'audio-buying-guides',
    name: 'Audio Buying Guides',
    description: 'What to check before buying foreign-used wireless earbuds, ANC headphones, and portable speakers.',
    sortOrder: 5,
    isActive: true,
  },
  {
    id: 'ecat-cameras',
    slug: 'camera-buying-guides',
    name: 'Camera Buying Guides',
    description: 'Understanding shutter counts, sensor inspection, lens fungus checks, and battery longevity.',
    sortOrder: 6,
    isActive: true,
  },
  {
    id: 'ecat-gaming',
    slug: 'gaming-guides',
    name: 'Gaming Guides',
    description: 'Pre-owned console, handheld, and controller verification tips including HDMI port and account ban checks.',
    sortOrder: 7,
    isActive: true,
  },
  {
    id: 'ecat-accessories',
    slug: 'accessories-buying-guides',
    name: 'Accessories Buying Guides',
    description: 'USB-C PD chargers, MagSafe cases, cables, power banks, and screen protector standards explained.',
    sortOrder: 8,
    isActive: true,
  },
  {
    id: 'ecat-protection',
    slug: 'buyer-protection-inspections',
    name: 'Buyer Protection & Inspections',
    description: 'How UrPlug Delivery Verification Codes, the 24-hour inspection window, and vendor warranties work.',
    sortOrder: 9,
    isActive: true,
  },
  {
    id: 'ecat-comparisons',
    slug: 'technical-comparisons',
    name: 'Technical Comparisons',
    description: 'Clear side-by-side hardware and chipset differences without marketing hype.',
    sortOrder: 10,
    isActive: true,
  },
] as const;

interface SeedArticleInput {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  categoryId: string;
  featuredImage: string;
  featuredImageAlt: string;
  seoTitle: string;
  metaDescription: string;
  tags: string[];
  relatedCategorySlugs: string[];
  relatedListingIds: string[];
  isFeatured?: boolean;
  showOnHomepage?: boolean;
  homepageOrder?: number;
  publishedDaysAgo: number;
  rawHtml: string;
  faqs: Array<{ question: string; answer: string }>;
  citations: Array<{ label: string; url: string }>;
}

const ARTICLES_SEED: SeedArticleInput[] = [
  {
    id: 'art-iphone-region-codes',
    slug: 'iphone-region-codes-explained-lla-ba-zpa-cha-nigeria',
    title: 'iPhone Region Codes Explained (LL/A, B/A, ZP/A, CH/A) Before You Buy in Nigeria',
    subtitle: 'What Apple part-number suffixes actually tell you about SIM trays, eSIM, and FaceTime features.',
    excerpt:
      'Understanding Apple part numbers such as LL/A, B/A, ZP/A, and CH/A helps Nigerian buyers avoid unexpected eSIM-only restrictions or muted-shutter surprises.',
    categoryId: 'ecat-smartphones',
    featuredImage: '/assets/guides/iphone-region-codes.svg',
    featuredImageAlt: 'Diagram comparing Apple iPhone regional suffixes LL/A, B/A, ZP/A, CH/A, and J/A with SIM tray and eSIM hardware configurations',
    seoTitle: 'iPhone Region Codes Explained (LL/A, B/A, ZP/A, CH/A) | UrPlug',
    metaDescription:
      'Learn what Apple iPhone part numbers LL/A, B/A, ZP/A, J/A, and CH/A mean for physical SIM vs eSIM compatibility in Nigeria.',
    tags: ['iPhone', 'Regional Version', 'eSIM', 'Foreign-Used'],
    relatedCategorySlugs: ['phones'],
    relatedListingIds: ['dev-phone-ip15-promax', 'dev-phone-ip15-pro'],
    isFeatured: true,
    showOnHomepage: true,
    homepageOrder: 1,
    publishedDaysAgo: 18,
    rawHtml: `
      <h2>Why Regional Model Suffixes Matter</h2>
      <p>Every iPhone carries two distinct Apple identifiers in <strong>Settings &gt; General &gt; About</strong>: a four-digit hardware model number (such as <code>A2848</code>) and a longer part number ending with a regional suffix before <code>/A</code> (such as <code>MTQU3LL/A</code>). Regional codes tell you which country or region the handset was originally packaged for—they do not determine whether a phone is genuine or counterfeit.</p>
      <p>For buyers in Nigeria, the biggest practical difference between regions is <strong>SIM hardware layout</strong> and minor regional software rules.</p>
      <h2>Common Apple Suffixes You Will See on UrPlug</h2>
      <ul>
        <li><strong>LL/A (United States):</strong> Starting with the iPhone 14 series, US models have no physical Nano-SIM tray and operate strictly via dual eSIM. Major Nigerian carriers including MTN and Airtel support eSIM activation, though switching phones requires transferring an eSIM profile.</li>
        <li><strong>B/A (United Kingdom &amp; Ireland):</strong> Typically includes one physical Nano-SIM slot plus eSIM support, making physical SIM swaps straightforward while still allowing secondary travel eSIMs.</li>
        <li><strong>ZP/A (Hong Kong &amp; Macau):</strong> Many Hong Kong iPhone models ship with Dual Physical Nano-SIM trays (two physical cards side by side) without eSIM, which many multi-SIM users prefer.</li>
        <li><strong>CH/A (China Mainland):</strong> Uses Dual Physical Nano-SIM on recent generations and restricts FaceTime Audio and eSIM provisioning by region firmware.</li>
        <li><strong>J/A (Japan):</strong> Includes physical Nano-SIM plus eSIM, with a regional rule that keeps camera shutter sound active when taking photos.</li>
      </ul>
      <h2>How to Confirm Before Checkout and on Arrival</h2>
      <h3>1. Check the UrPlug Regional Version Badge</h3>
      <p>On UrPlug product pages, verified Apple part-number suffixes display a region badge directly beneath the listing title. When a vendor has not submitted a part number, UrPlug honestly displays <strong>Region Not Confirmed</strong> instead of guessing.</p>
      <h3>2. Verify SIM Status Separately</h3>
      <p>Region code and carrier lock are completely separate. A UK <code>B/A</code> phone can still be carrier-locked, and a US <code>LL/A</code> phone can be factory unlocked. Always confirm the <strong>Network / SIM</strong> field shows Unlocked (and check Carrier Lock in iOS Settings during your 24-hour arrival inspection window).</p>
    `,
    faqs: [
      {
        question: 'Does LL/A mean an iPhone is better quality than B/A or ZP/A?',
        answer: 'No. Apple manufactures devices to the same hardware quality standards regardless of regional suffix; the difference lies in SIM tray configuration, cellular bands, and minor local regulations.',
      },
      {
        question: 'Can I use an eSIM-only LL/A iPhone 15 in Nigeria?',
        answer: 'Yes, provided the phone is Carrier Unlocked and you activate an eSIM profile from a supporting Nigerian mobile network.',
      },
    ],
    citations: [
      { label: 'Apple Support: Identify your iPhone model', url: 'https://support.apple.com/en-us/108044' },
      { label: 'Apple Support: About eSIM on iPhone', url: 'https://support.apple.com/en-us/118669' },
    ],
  },
  {
    id: 'art-24h-inspection-checklist',
    slug: '24-hour-inspection-checklist-for-pre-owned-tech-orders',
    title: 'Your 24-Hour Arrival Inspection Checklist for Foreign-Used Tech Orders',
    subtitle: 'What to test immediately after confirming physical delivery and entering your Delivery Verification Code.',
    excerpt:
      'Step-by-step physical, screen, camera, biometric, SIM, and account-lock checks to run within your 24-hour UrPlug inspection window.',
    categoryId: 'ecat-protection',
    featuredImage: '/assets/guides/inspection-24h-flow.svg',
    featuredImageAlt: 'Four-stage diagram of the UrPlug 24-hour arrival inspection flow from PIN handover to hardware verification and dispute protection',
    seoTitle: '24-Hour Pre-Owned Device Inspection Checklist | UrPlug',
    metaDescription:
      'Use this practical 24-hour inspection checklist to verify screen originality, biometrics, SIM lock, and battery health when your UrPlug order arrives.',
    tags: ['Inspection', 'Buyer Protection', 'Delivery Verification Code', 'Checklist'],
    relatedCategorySlugs: ['phones', 'laptops', 'tablets'],
    relatedListingIds: ['dev-phone-ip15-pro', 'dev-laptop-1'],
    isFeatured: true,
    showOnHomepage: true,
    homepageOrder: 2,
    publishedDaysAgo: 15,
    rawHtml: `
      <h2>Before Sharing Your Delivery Verification Code</h2>
      <p>Keep your one-time Delivery Verification Code private until the courier or vendor hands the parcel directly to you. Sharing that code confirms physical receipt and starts the 24-hour inspection window during which platform settlement holds remain paused from payout release.</p>
      <p>Remember: UrPlug does not physically inspect vendor stock prior to dispatch. Vendors disclose condition details, and your 24-hour window exists so you can verify those disclosures first-hand.</p>
      <h2>Step 1: Identity and Serial Verification</h2>
      <ul>
        <li>Record an unboxing video showing the sealed package and device serial/IMEI label.</li>
        <li>Dial <code>*#06#</code> on phones or open System Settings to confirm storage capacity, colour, and hardware model match your order snapshot.</li>
      </ul>
      <h2>Step 2: Screen, Touch, and Biometric Tests</h2>
      <ul>
        <li>Test edge-to-edge touch responsiveness by dragging an app icon across every corner of the display.</li>
        <li>Verify True Tone and dark-room uniformity (no dead pixels, heavy green tint, or shadow burn-in).</li>
        <li>Register Face ID or fingerprint biometrics completely rather than relying on passcode unlock alone.</li>
      </ul>
      <h2>Step 3: Network, Audio, Charging, and Account Locks</h2>
      <ul>
        <li>Insert an active SIM card (or activate eSIM) and place a short test call to test earpiece, loudspeaker, and microphone clarity.</li>
        <li>Check <strong>Carrier Lock</strong> shows <em>No SIM restrictions</em> (unless an intentional lock was disclosed on the order).</li>
        <li>Confirm iCloud Activation Lock, Google FRP, and MDM profiles are completely absent before completing setup.</li>
      </ul>
      <h2>What to Do If Something Disagrees With the Listing</h2>
      <p>Open a dispute directly inside <strong>My Orders &gt; Order Chat</strong> within the 24-hour window and attach clear photo or video evidence so payout release stays paused while Support reviews the claim.</p>
    `,
    faqs: [
      {
        question: 'Does giving the Delivery Verification Code waive my right to dispute defects?',
        answer: 'No. Sharing the code confirms physical arrival and starts your 24-hour inspection window; it never waives your dispute rights or mandatory 30-day return eligibility.',
      },
      {
        question: 'What happens after the 24-hour window closes?',
        answer: 'If no dispute is opened within 24 hours, the order progresses toward payout settlement, while your vendor warranty (when offered) and 30-day return rules continue to govern covered post-delivery issues.',
      },
    ],
    citations: [
      { label: 'Apple Support: Check iPhone Parts & Service History', url: 'https://support.apple.com/en-us/102658' },
    ],
  },
  {
    id: 'art-battery-health-vs-cycles',
    slug: 'battery-health-percentage-vs-cycle-count-explained',
    title: 'Battery Health % vs Cycle Count: Why Both Numbers Matter on Used Phones and Laptops',
    subtitle: 'How lithium-ion wear works and why UrPlug keeps Battery Health and Cycle Count separate.',
    excerpt:
      'Battery health percentage and charge cycle count measure different things. Here is how to interpret both numbers honestly when shopping pre-owned devices.',
    categoryId: 'ecat-comparisons',
    featuredImage: '/assets/guides/battery-health-vs-cycles.svg',
    featuredImageAlt: 'Diagram comparing smartphone and laptop battery health percentage against cumulative charge cycle count',
    seoTitle: 'Battery Health % vs Cycle Count Explained | UrPlug',
    metaDescription:
      'Understand the difference between Battery Health percentage and Battery Cycle Count when buying pre-owned iPhones and MacBooks.',
    tags: ['Battery Health', 'Cycle Count', 'iPhone', 'MacBook'],
    relatedCategorySlugs: ['phones', 'laptops'],
    relatedListingIds: ['dev-phone-ip15-promax', 'dev-laptop-1'],
    isFeatured: true,
    showOnHomepage: true,
    homepageOrder: 3,
    publishedDaysAgo: 12,
    rawHtml: `
      <h2>Two Distinct Metrics, Never Interchangeable</h2>
      <p>Buyers often confuse Battery Health percentage with Battery Cycle Count, yet each measures a different aspect of lithium-ion ageing:</p>
      <ul>
        <li><strong>Battery Health (%):</strong> Estimates the current full-charge capacity compared to when the battery cell left the factory. A phone showing 88% holds roughly 88% of its original rated chemical capacity.</li>
        <li><strong>Cycle Count (CC):</strong> Counts cumulative discharge cycles equivalent to using 100% of battery capacity (for example, discharging 50% twice equals one full cycle).</li>
      </ul>
      <h2>Why Cycle Count Helps Spot Reset or Aged Cells</h2>
      <p>On laptops like Apple MacBooks (where macOS System Information reports exact cycle count directly) and iPhone 15 and newer models (where iOS Settings displays cycle count alongside manufacture date), reviewing both figures helps confirm natural wear.</p>
      <p>On older iPhones or some Android devices where the operating system does not surface cycle count directly in Settings, UrPlug separates the field cleanly as <strong>Not available from device OS</strong> or <strong>Not disclosed</strong> rather than forcing vendors to invent a number.</p>
      <h2>Practical Thresholds When Buying</h2>
      <h3>Smartphones</h3>
      <p>Original factory batteries in the 85%–95% health range typically deliver reliable daily performance without needing an immediate cell swap. Below 80%, iOS and Android devices may trigger a battery service notice and throttle peak processor draw under heavy load.</p>
      <h3>Laptops</h3>
      <p>MacBook batteries are designed by Apple to retain up to 80% capacity at 1,000 cycles on modern Apple Silicon models. Always verify the power status reads <em>Normal</em> rather than <em>Service Recommended</em>.</p>
    `,
    faqs: [
      {
        question: 'If a listing says Cycle Count Not Available, is the battery defective?',
        answer: 'Not necessarily. Many Android models and pre-iPhone 15 iOS devices do not expose raw cycle counts in user Settings without external diagnostic tools.',
      },
    ],
    citations: [
      { label: 'Apple Support: Determine battery cycle count for Mac laptops', url: 'https://support.apple.com/en-us/102888' },
      { label: 'Apple Support: iPhone battery and performance', url: 'https://support.apple.com/en-us/101575' },
    ],
  },
  {
    id: 'art-macbook-m-series-guide',
    slug: 'buying-foreign-used-macbook-m1-m2-m3-nigeria',
    title: 'Buying a Foreign-Used MacBook (M1, M2, M3) in Nigeria: Firmware, MDM & Display Checks',
    subtitle: 'Protect yourself from corporate MDM enrolment, Activation Lock, and anti-reflective coating damage.',
    excerpt:
      'Before spending big on a foreign-used MacBook Air or MacBook Pro, check MDM enterprise locks, SSD SMART status, keyboard layout, and display coating.',
    categoryId: 'ecat-laptops',
    featuredImage: '/assets/guides/macbook-mdm-display-ports.svg',
    featuredImageAlt: 'MacBook M1, M2, and M3 buying checklist diagram highlighting MDM enrollment, Activation Lock, display coating, USB-C ports, and soldered RAM',
    seoTitle: 'Buying a Foreign-Used MacBook in Nigeria | UrPlug Guide',
    metaDescription:
      'Essential checks for foreign-used M1, M2, and M3 MacBooks: MDM locks, Activation Lock, True Tone, SSD health, and battery cycle counts.',
    tags: ['MacBook', 'Apple Silicon', 'MDM Lock', 'Laptops'],
    relatedCategorySlugs: ['laptops', 'computer_accessories'],
    relatedListingIds: ['dev-laptop-1'],
    isFeatured: true,
    showOnHomepage: true,
    homepageOrder: 4,
    publishedDaysAgo: 11,
    rawHtml: `
      <h2>Why Corporate MDM Lock Is the #1 Risk on Imported Laptops</h2>
      <p>Many foreign-used business laptops originate from corporate lease turnovers. While most are cleanly decommissioned before resale, an active Mobile Device Management (MDM) profile or Activation Lock can freeze setup after a macOS erase and reinstall.</p>
      <ul>
        <li>Open <strong>System Settings &gt; Privacy &amp; Security &gt; Profiles</strong> and verify zero management profiles exist.</li>
        <li>During testing or arrival, run Terminal command <code>profiles status -type enrollment</code> to verify MDM enrolment shows <em>No</em>.</li>
      </ul>
      <h2>Display, Keyboard &amp; Thunderbolt Port Inspection</h2>
      <h3>1. Inspect Screen Uniformity &amp; Hinge Tension</h3>
      <p>Check under bright light for keyboard imprints or anti-reflective delamination on the glass, verify True Tone works if supported, and open/close the lid slowly to confirm smooth hinge resistance without creaking.</p>
      <h3>2. Test Every USB-C / Thunderbolt &amp; MagSafe Port</h3>
      <p>Plug a charger and a flash drive or hub into every single port on both sides to confirm power delivery and data transfer work evenly.</p>
      <h2>Choosing RAM and SSD Capacity</h2>
      <p>On Apple Silicon MacBooks, unified memory (RAM) and SSD storage are soldered to the system board and cannot be upgraded after purchase. Buyers doing video editing, software builds, or heavy multitasking should prioritize 16GB RAM or higher upfront.</p>
    `,
    faqs: [
      {
        question: 'Can RAM be upgraded on an M1 or M2 MacBook after buying?',
        answer: 'No. Unified memory on Apple Silicon MacBooks is integrated onto the SoC package and cannot be expanded later.',
      },
    ],
    citations: [
      { label: 'Apple Platform Deployment: Automated Device Enrollment overview', url: 'https://support.apple.com/guide/deployment/automated-device-enrollment-depeb8132c96/web' },
    ],
  },
  {
    id: 'art-windows-laptop-used-checks',
    slug: 'used-windows-business-laptops-thinkpad-latitude-elitebook-checks',
    title: 'How to Verify Pre-Owned Windows Business Laptops (ThinkPad, Latitude, EliteBook)',
    subtitle: 'Checking BIOS supervisor passwords, NVMe SSD health, battery wear, and charger wattage.',
    excerpt:
      'Business-class ThinkPad, Dell Latitude, and HP EliteBook laptops offer strong durability—if you check BIOS locks, drive health, and keyboard ports properly.',
    categoryId: 'ecat-laptops',
    featuredImage: '/assets/guides/windows-business-laptop-checks.svg',
    featuredImageAlt: 'Diagram illustrating pre-owned ThinkPad, Dell Latitude, and HP EliteBook checks for BIOS passwords, NVMe SSD health, battery report, and wattage',
    seoTitle: 'Pre-Owned Windows Laptop Inspection Guide | UrPlug',
    metaDescription:
      'Learn how to check BIOS passwords, Computrace status, NVMe SMART health, and USB-C charging on foreign-used Windows laptops.',
    tags: ['Windows Laptop', 'ThinkPad', 'Dell Latitude', 'BIOS Lock'],
    relatedCategorySlugs: ['laptops', 'computer_accessories'],
    relatedListingIds: ['dev-laptop-1'],
    publishedDaysAgo: 10,
    rawHtml: `
      <h2>Check BIOS &amp; Computrace / Absolute Persistence First</h2>
      <p>Before installing apps, reboot the laptop and press the BIOS setup key (commonly <code>F1</code> on Lenovo, <code>F2</code> on Dell, or <code>F10</code> on HP) to make sure you can enter BIOS without a supervisor password prompt and that enterprise asset-tracking locks (such as Absolute/Computrace) are not locked.</p>
      <h2>Check Battery Wear &amp; SSD Health Built into Windows</h2>
      <ul>
        <li>Run <code>powercfg /batteryreport</code> in Windows Command Prompt to view factory design capacity vs current full-charge capacity and cycle count.</li>
        <li>Inspect storage health under <strong>Settings &gt; System &gt; Storage &gt; Disks &amp; volumes</strong> to ensure the NVMe SSD reports Healthy status with no critical SMART warnings.</li>
      </ul>
      <h2>Keyboard, Webcam, Hinge &amp; Charger Verification</h2>
      <p>Test every key including backlight levels, verify the physical webcam privacy shutter slides cleanly, test Wi-Fi and Bluetooth pairing, and check that the supplied USB-C PD or barrel charger matches the laptop's wattage specification (commonly 45W, 65W, or higher for workstation GPUs).</p>
    `,
    faqs: [
      {
        question: 'Why does a locked BIOS matter if Windows boots normally?',
        answer: 'A locked BIOS prevents changing boot order, virtualisation settings, or drive encryption recovery later and may signal unresolved enterprise ownership.',
      },
    ],
    citations: [
      { label: 'Microsoft Support: Generate a battery report in Windows', url: 'https://support.microsoft.com/en-us/windows/caring-for-your-battery-in-windows-2db3e37f-5e7d-488e-9086-ed15320519e4' },
    ],
  },
  {
    id: 'art-samsung-snapdragon-vs-exynos',
    slug: 'samsung-galaxy-snapdragon-vs-exynos-sm-model-codes',
    title: 'Samsung Galaxy Model Codes (SM-S928U1 vs SM-S928B): What Buyers Need to Know',
    subtitle: 'Decoding US Snapdragon vs Global models, dual-SIM trays, and software update cadence.',
    excerpt:
      'Samsung model numbers ending in U, U1, B/DS, or N reveal chipset differences, SIM tray layouts, and carrier firmware details.',
    categoryId: 'ecat-smartphones',
    featuredImage: '/assets/guides/samsung-sm-model-codes.svg',
    featuredImageAlt: 'Diagram decoding Samsung Galaxy SM-* suffixes U1, U, B/DS, and N/0 alongside S Pen digitizer and AMOLED uniformity checks',
    seoTitle: 'Samsung Galaxy SM Model Codes Explained | UrPlug',
    metaDescription:
      'Compare Samsung SM-SxxxU1, U, B/DS, and N regional hardware codes before buying a foreign-used Galaxy smartphone in Nigeria.',
    tags: ['Samsung', 'Galaxy S Series', 'Model Codes', 'Snapdragon'],
    relatedCategorySlugs: ['phones'],
    relatedListingIds: ['ur-phone-s24-ultra'],
    publishedDaysAgo: 9,
    rawHtml: `
      <h2>Reading Samsung’s SM-* Hardware Model Code</h2>
      <p>Unlike Apple, which uses separate part-number suffixes like <code>LL/A</code>, Samsung encodes regional variants directly at the end of its hardware model code under <strong>Settings &gt; About phone</strong>.</p>
      <ul>
        <li><strong>U1 (US Factory Unlocked):</strong> Unlocked Snapdragon variant sold without carrier bloatware and broadly compatible across Nigerian LTE bands (always verify SIM unlocked status).</li>
        <li><strong>U (US Carrier Model):</strong> Hardware identical to U1, originally tied to a US mobile carrier; must be confirmed permanently network unlocked before Nigerian SIM use.</li>
        <li><strong>B or B/DS (Global / International):</strong> Typically supports Dual Physical SIM plus eSIM (<code>/DS</code>) and delivers clean international firmware updates.</li>
        <li><strong>N (South Korea) or 0 (China/Hong Kong):</strong> Regional variants that may have single-SIM or China firmware differences.</li>
      </ul>
      <h2>S Pen, AMOLED Burn-In &amp; Camera Lens Checks</h2>
      <p>On Ultra models, open the Notes app and draw across the whole screen with the S Pen to check for dead digitizer spots (often caused by magnetic cases). Open a pure white and grey screen at medium brightness to spot AMOLED burn-in or faint pink nav-bar shadows.</p>
    `,
    faqs: [
      {
        question: 'Does a Samsung Galaxy ever use Apple LL/A or B/A region codes?',
        answer: 'No. Suffixes like LL/A and B/A belong exclusively to Apple hardware. Samsung phones are identified by SM-* model codes.',
      },
    ],
    citations: [
      { label: 'Samsung Support: Find your Galaxy model number', url: 'https://www.samsung.com/us/support/answer/ANS00062247/' },
    ],
  },
  {
    id: 'art-usb-c-pd-chargers-cables',
    slug: 'usb-c-pd-chargers-wattage-safety-nigerian-buyers',
    title: 'USB-C PD Chargers & Cables: How to Pick Safe Fast Charging Without Ruining Your Battery',
    subtitle: 'Understanding USB Power Delivery, PPS, wattage negotiation, and authentic cable ratings.',
    excerpt:
      'Higher charger wattage will not fry a phone when USB Power Delivery negotiates properly—but uncertified cables and counterfeit bricks can.',
    categoryId: 'ecat-accessories',
    featuredImage: '/assets/guides/usbc-pd-wattage-safety.svg',
    featuredImageAlt: 'Diagram showing USB-C Power Delivery and PPS digital handshake matching adapter wattage safely with surge protection',
    seoTitle: 'USB-C PD Charger & Wattage Guide | UrPlug',
    metaDescription:
      'How USB-C Power Delivery (PD) and PPS fast charging work, what wattage suits iPhone vs Samsung vs laptops, and what to check before buying chargers.',
    tags: ['USB-C PD', 'Chargers', 'Cables', 'Accessories'],
    relatedCategorySlugs: ['accessories', 'phones', 'laptops'],
    relatedListingIds: ['dev-acc-anker-powerbank'],
    isFeatured: true,
    showOnHomepage: true,
    homepageOrder: 5,
    publishedDaysAgo: 8,
    rawHtml: `
      <h2>Why USB Power Delivery (PD) Is Essential</h2>
      <p>Modern iPhones, Samsung Galaxy flagships, iPads, and USB-C laptops rely on the USB-IF Power Delivery standard so the charger and device digitally handshake before raising voltage above 5V. Using a 65W or 100W certified USB-C PD charger on a phone simply lets the phone draw only its supported ceiling (e.g., 20W–45W) safely.</p>
      <h2>Matching Charger Specs to Your Device</h2>
      <ul>
        <li><strong>iPhones (iPhone 8 through iPhone 16 series):</strong> Use a 20W–30W+ USB-C PD adapter paired with an MFi USB-C-to-Lightning cable (iPhone 14 &amp; earlier) or a rated USB-C-to-USB-C cable (iPhone 15 &amp; newer).</li>
        <li><strong>Samsung Galaxy Flagships:</strong> Look for USB-C PD 3.0 with <strong>PPS (Programmable Power Supply)</strong> for Samsung Super Fast Charging (25W or 45W).</li>
        <li><strong>MacBooks &amp; USB-C Windows Laptops:</strong> Match or exceed the laptop's rated wattage—typically 30W–35W for MacBook Air and 65W–140W for MacBook Pro or workstation laptops.</li>
      </ul>
      <h2>Voltage Instability Tip for Nigerian Homes</h2>
      <p>Always plug quality GaN or OEM power adapters into a working surge protector or voltage stabilizer during unstable grid transitions to protect charging ICs on both your adapter and your device.</p>
    `,
    faqs: [
      {
        question: 'Will a 65W laptop USB-C PD charger damage my iPhone?',
        answer: 'No, provided it is a genuine USB-C PD compliant charger. The device regulates and draws only the wattage profile it requests.',
      },
    ],
    citations: [
      { label: 'USB Implementers Forum: USB Power Delivery Overview', url: 'https://www.usb.org/usb-charger-pd' },
    ],
  },
  {
    id: 'art-privacy-vs-tempered-glass',
    slug: 'privacy-vs-clear-tempered-glass-matte-hydrogel-screen-protectors',
    title: 'Privacy vs Clear Tempered Glass vs Matte vs Hydrogel Screen Protectors Compared',
    subtitle: 'Choosing the right screen guard for brightness, Face ID compatibility, and daily impact protection.',
    excerpt:
      'Compare anti-spy privacy glass, clear 9H tempered glass, matte anti-glare, and flexible hydrogel films before ordering your next screen protector.',
    categoryId: 'ecat-accessories',
    featuredImage: '/assets/guides/screen-protector-comparison.svg',
    featuredImageAlt: 'Visual comparison chart of Clear 9H tempered glass, 30-degree Privacy anti-spy glass, Matte anti-glare, and flexible Hydrogel films',
    seoTitle: 'Privacy vs Tempered Glass vs Matte vs Hydrogel Protectors | UrPlug',
    metaDescription:
      'Compare Privacy, Clear Tempered Glass, Matte, and Hydrogel screen protectors for smartphones on UrPlug.',
    tags: ['Screen Protectors', 'Privacy Glass', 'Tempered Glass', 'Accessories'],
    relatedCategorySlugs: ['accessories', 'phones'],
    relatedListingIds: [],
    publishedDaysAgo: 7,
    rawHtml: `
      <h2>Choosing Based on How You Use Your Phone</h2>
      <p>Not every screen protector behaves the same way on OLED displays, in-display fingerprint sensors, or bright outdoor sunlight:</p>
      <ul>
        <li><strong>Clear Tempered Glass (9H):</strong> Preserves maximum sharpness and colour contrast while absorbing direct drop impacts so the rigid glass cracks instead of your display.</li>
        <li><strong>Privacy (Anti-Spy) Glass:</strong> Uses micro-louver layers to darken the display from side viewing angles (typically beyond ~30°). Expect slightly reduced peak brightness, so choose a quality cut that keeps the front camera / Face ID sensor window clear.</li>
        <li><strong>Matte Anti-Glare:</strong> Diffuses harsh overhead lights and outdoor glare and resists fingerprints—helpful for heavy reading or gaming, with slight grain over white backgrounds.</li>
        <li><strong>Hydrogel Film:</strong> Ultra-thin flexible TPU film that wraps cleanly around curved-edge screens (such as older Galaxy edge displays) and works reliably with ultrasonic in-screen fingerprint readers, though it offers less shatter cushioning than rigid tempered glass.</li>
      </ul>
      <h2>Avoid Model Mismatches</h2>
      <p>Always verify the exact model generation—even phones with identical 6.1-inch diagonals can have different speaker cutouts, Dynamic Island pills, or bezel radii across generations.</p>
    `,
    faqs: [
      {
        question: 'Does a privacy screen protector block Face ID?',
        answer: 'A properly cut privacy protector leaves the TrueDepth sensor area optically clear and will not block Face ID.',
      },
    ],
    citations: [
      { label: 'Corning: Understanding Display Cover Glass Protection', url: 'https://www.corning.com/gorillaglass/worldwide/en.html' },
    ],
  },
  {
    id: 'art-ipad-buying-guide-nigeria',
    slug: 'pre-owned-ipad-buying-guide-sizing-apple-pencil-cellular',
    title: 'Pre-Owned iPad Buying Guide: Wi-Fi vs Cellular, Chip Generations & Apple Pencil Compatibility',
    subtitle: 'Avoid buying an incompatible Apple Pencil or enterprise-locked tablet.',
    excerpt:
      'Learn how to match iPad Pro, Air, and base models with the right Apple Pencil generation, check Wi-Fi vs Cellular SIM status, and verify Activation Lock.',
    categoryId: 'ecat-tablets',
    featuredImage: '/assets/guides/ipad-pencil-cellular-guide.svg',
    featuredImageAlt: 'Pre-owned iPad compatibility diagram comparing Apple Pencil generations alongside Wi-Fi Only versus Cellular GPS models',
    seoTitle: 'Pre-Owned iPad Buying Guide | UrPlug',
    metaDescription:
      'What to check when buying a pre-owned iPad: Apple Pencil compatibility, Wi-Fi vs Cellular, storage, MDM locks, and display checks.',
    tags: ['iPad', 'Tablets', 'Apple Pencil', 'Buying Guide'],
    relatedCategorySlugs: ['tablets', 'accessories'],
    relatedListingIds: ['dev-tab-1'],
    publishedDaysAgo: 6,
    rawHtml: `
      <h2>Apple Pencil Compatibility Is Not Universal</h2>
      <p>Before buying an iPad for drawing or university note-taking, check which Apple Pencil matches that exact iPad generation:</p>
      <ul>
        <li><strong>Apple Pencil Pro:</strong> Works only with newer M4 iPad Pro and M2/M3 iPad Air generations.</li>
        <li><strong>Apple Pencil (2nd Generation):</strong> Attaches magnetically to older flat-edge iPad Pro (M1/M2 &amp; 2018–2020), iPad Air (4th/5th gen), and iPad mini (6th gen).</li>
        <li><strong>Apple Pencil (USB-C) &amp; 1st Generation:</strong> Vary across base 9th/10th-gen iPads.</li>
      </ul>
      <h2>Wi-Fi Only vs Wi-Fi + Cellular</h2>
      <p>Remember that Wi-Fi Only iPads have no cellular modem or GPS hardware chip at all—only Wi-Fi + Cellular models include SIM trays or eSIM capability. On UrPlug, vendors must declare Wi-Fi Only status clearly.</p>
      <h2>Screen Backlight Bleed &amp; Chassis Straightness</h2>
      <p>Thin aluminum tablets can flex in backpacks. Lay the iPad on a flat table to confirm the frame is straight and check white screens for bright backlight pressure spots.</p>
    `,
    faqs: [
      {
        question: 'Does a Wi-Fi Only iPad have GPS navigation?',
        answer: 'Wi-Fi Only iPads estimate rough location via nearby Wi-Fi networks and lack dedicated cellular-assisted GPS hardware found on Cellular iPad models.',
      },
    ],
    citations: [
      { label: 'Apple Support: Apple Pencil compatibility', url: 'https://support.apple.com/en-us/108937' },
    ],
  },
  {
    id: 'art-apple-watch-vs-galaxy-watch',
    slug: 'buying-used-smartwatches-activation-lock-sizing-water-seals',
    title: 'Buying a Pre-Owned Smartwatch: Pairing Locks, Case Size & Water-Seal Realities',
    subtitle: 'Why unpaired Activation Lock and GPS-vs-Cellular checks matter on Apple Watch and Galaxy Watch.',
    excerpt:
      'Check iCloud Activation Lock, ecosystem compatibility, strap sizing, and realistic expectations around water resistance on pre-owned smartwatches.',
    categoryId: 'ecat-smartwatches',
    featuredImage: '/assets/guides/smartwatch-locks-sensors.svg',
    featuredImageAlt: 'Pre-owned smartwatch buying checklist highlighting iOS/Android pairing, unpaired Activation Lock, rear heart sensors, and aged water seals',
    seoTitle: 'Pre-Owned Smartwatch Buying Guide | UrPlug',
    metaDescription:
      'How to verify a pre-owned Apple Watch or Samsung Galaxy Watch: unpaired Activation Lock, case size, sensors, and water-seal precautions.',
    tags: ['Apple Watch', 'Galaxy Watch', 'Smartwatches', 'Activation Lock'],
    relatedCategorySlugs: ['smartwatches'],
    relatedListingIds: ['dev-gadget-1', 'ur-custom-watch-ultra'],
    publishedDaysAgo: 5,
    rawHtml: `
      <h2>Ecosystem Compatibility Comes First</h2>
      <p>An Apple Watch pairs exclusively with an iPhone (never Android), while Samsung Galaxy Watch Wear OS models pair primarily with Android devices. Confirm your phone OS and minimum OS version before ordering.</p>
      <h2>Verify Unpaired Status &amp; Health Sensors</h2>
      <ul>
        <li><strong>Activation Lock / Google Lock:</strong> An Apple Watch still linked to a previous owner’s Apple Account cannot be set up on your iPhone. Ensure the watch boots cleanly to the fresh pairing animation.</li>
        <li><strong>Crown, Side Button &amp; Heart Sensor:</strong> Spin the Digital Crown or rotating bezel smoothly, verify optical heart-rate LEDs illuminate on the rear crystal, and test speaker/mic clarity.</li>
      </ul>
      <h2>Water Resistance on Pre-Owned Devices</h2>
      <p>Factory water-resistance gaskets degrade naturally over years or if a screen/battery has ever been serviced. Treat pre-owned smartwatches as splash-resistant rather than submerging them during swimming unless explicitly manufacturer-new and sealed.</p>
    `,
    faqs: [
      {
        question: 'Can a GPS + Cellular smartwatch work via Bluetooth if I skip an eSIM plan?',
        answer: 'Yes. GPS + Cellular watches still function seamlessly via Bluetooth and Wi-Fi tethered to your phone without activating a cellular watch plan.',
      },
    ],
    citations: [
      { label: 'Apple Support: About Activation Lock on Apple Watch', url: 'https://support.apple.com/en-us/102542' },
    ],
  },
  {
    id: 'art-mirrorless-camera-shutter-count',
    slug: 'used-mirrorless-dslr-camera-shutter-count-sensor-inspection',
    title: 'Used Mirrorless & DSLR Camera Buying Guide: Shutter Count, Sensor Dust & Lens Checks',
    subtitle: 'Why mechanical shutter actuations, IBIS stability, and optical fungus checks protect your creative gear budget.',
    excerpt:
      'Learn what mechanical shutter count reveals, how to inspect camera sensors safely, and what to check on used mirrorless bodies and lenses.',
    categoryId: 'ecat-cameras',
    featuredImage: '/assets/guides/camera-shutter-sensor-guide.svg',
    featuredImageAlt: 'Diagram illustrating used mirrorless and DSLR camera mechanical shutter count, f/16 sensor dust test, lens fungus checks, and HDMI/card slots',
    seoTitle: 'Used Camera Buying Guide: Shutter Count & Sensor Checks | UrPlug',
    metaDescription:
      'What shutter count means on Sony, Canon, and Nikon cameras, plus sensor dust, hot pixel, and lens autofocus checks before buying used.',
    tags: ['Cameras', 'Shutter Count', 'Mirrorless', 'DSLR'],
    relatedCategorySlugs: ['cameras'],
    relatedListingIds: [],
    publishedDaysAgo: 4,
    rawHtml: `
      <h2>What Mechanical Shutter Count Tells You</h2>
      <p>Every DSLR and most mirrorless cameras with a physical focal-plane shutter record the total number of mechanical shutter actuations. Lower actuation counts indicate lighter mechanical wear on curtain blades and mirror mechanisms—though electronic silent-shutter frames do not always add to mechanical wear on every model.</p>
      <p>On UrPlug camera listings, vendors disclose recorded mechanical shutter count alongside any untested or electronic-only caveats.</p>
      <h2>5 Quick Checks During Inspection</h2>
      <ol>
        <li><strong>Sensor Cleanliness:</strong> Take a slightly out-of-focus shot of a plain bright wall at f/16—dust spots appear clearly as dark dots. Mild dust blows clean safely with a rocket blower, whereas deep scratches require costly filter glass replacement.</li>
        <li><strong>Mount Contacts &amp; Autofocus:</strong> Attach a lens and verify smooth autofocus acquisition, aperture blades closing cleanly, and zero stiff zoom/focus rings.</li>
        <li><strong>Optical Haze &amp; Fungus:</strong> Shine a small phone torch gently through the front and rear lens elements to rule out web-like fungus filaments or milky haze.</li>
        <li><strong>Card Slots, HDMI &amp; Hot Shoe:</strong> Test both SD/CFexpress card slots and check micro/full HDMI output if you shoot video.</li>
        <li><strong>Battery Swelling:</strong> Inspect third-party or older batteries to make sure they slide out of the chamber effortlessly without bulging.</li>
      </ol>
    `,
    faqs: [
      {
        question: 'Can all cameras read shutter count directly in the menu?',
        answer: 'No. Some brands require inspecting EXIF metadata from a fresh RAW/JPEG image or connecting to manufacturer service software.',
      },
    ],
    citations: [
      { label: 'Sony Support: Camera Care and Sensor Cleaning Guidelines', url: 'https://www.sony.com/electronics/support/articles/00028505' },
    ],
  },
  {
    id: 'art-pre-owned-gaming-consoles',
    slug: 'buying-used-ps5-xbox-switch-consoles-nigeria-checklist',
    title: 'Buying Pre-Owned PlayStation, Xbox & Nintendo Consoles: Bans, HDMI Ports & Controllers',
    subtitle: 'Essential hardware and online-network checks before finalizing a pre-owned console order.',
    excerpt:
      'Inspect HDMI port stability, disc drive acoustics, controller stick drift, and network ban status before settling a pre-owned console purchase.',
    categoryId: 'ecat-gaming',
    featuredImage: '/assets/guides/gaming-console-checks.svg',
    featuredImageAlt: 'Diagram of pre-owned PS5, Xbox, and Nintendo Switch checks for online network bans, HDMI pins, 15-minute load thermals, and stick drift',
    seoTitle: 'Pre-Owned Gaming Console Buying Checklist | UrPlug',
    metaDescription:
      'Check PS5, Xbox Series X/S, and Nintendo Switch consoles for online network bans, damaged HDMI ports, overheating, and controller stick drift.',
    tags: ['PS5', 'Xbox', 'Nintendo Switch', 'Gaming'],
    relatedCategorySlugs: ['gaming'],
    relatedListingIds: [],
    publishedDaysAgo: 3,
    rawHtml: `
      <h2>Check Online Store Sign-In First (Account vs Hardware Bans)</h2>
      <p>One critical hazard with used consoles is a hardware console ban from PlayStation Network, Xbox Live, or Nintendo Switch Online. During your 24-hour arrival inspection window, connect the console to Wi-Fi/Ethernet and sign into your own personal PlayStation/Xbox/Nintendo account to confirm online services connect without ban error codes.</p>
      <h2>Inspect the HDMI Port &amp; Thermal Noise</h2>
      <ul>
        <li>Look closely inside the HDMI port for bent pins or loose wiggle—frequent cable swaps can stress solder joints.</li>
        <li>Launch a demanding 3D game for 15–20 minutes to confirm cooling fans spin steadily without sudden thermal shutoffs.</li>
      </ul>
      <h2>Controller Stick Drift &amp; Disc Drive Checks</h2>
      <p>Test DualSense, Xbox, or Joy-Con analog sticks in system calibration settings to ensure cursors rest centered with zero phantom drift, and insert a physical disc (for disc-edition consoles) to test smooth motor intake and reading.</p>
    `,
    faqs: [
      {
        question: 'Should I keep the previous owner’s digital games on a used console?',
        answer: 'Never base console value on pre-installed digital games tied to another user’s account—the original owner can revoke primary console sharing anytime. Always factory-reset and use your own account.',
      },
    ],
    citations: [
      { label: 'PlayStation Support: Check PS5 system setup and network status', url: 'https://www.playstation.com/en-us/support/hardware/ps5/' },
    ],
  },
  {
    id: 'art-pre-owned-wireless-audio',
    slug: 'buying-pre-owned-airpods-anc-headphones-battery-authenticity-guide',
    title: 'Buying Pre-Owned Earbuds & ANC Headphones: Battery Symmetry, Mic & Authenticity Checks',
    subtitle: 'How to verify AirPods Pro, Sony WH-1000XM, and Bose headphones honestly.',
    excerpt:
      'Check left-vs-right earbud battery drain balance, Active Noise Cancellation seals, firmware updates, and ear-pad hygiene before settling.',
    categoryId: 'ecat-audio',
    featuredImage: '/assets/guides/wireless-audio-symmetry.svg',
    featuredImageAlt: 'Diagram comparing healthy left-versus-right wireless earbud battery drain parity against single-side cell wear plus ANC seal checks',
    seoTitle: 'Pre-Owned Earbuds & Headphones Guide | UrPlug',
    metaDescription:
      'Learn how to inspect pre-owned AirPods Pro, Sony, and Bose headphones for battery balance, ANC performance, firmware pairing, and mic clarity.',
    tags: ['Audio', 'AirPods Pro', 'ANC Headphones', 'Earbuds'],
    relatedCategorySlugs: ['audio'],
    relatedListingIds: ['dev-audio-airpods-pro2'],
    publishedDaysAgo: 2,
    rawHtml: `
      <h2>Check Left vs Right Earbud Battery Drain</h2>
      <p>Tiny wireless earbud batteries degrade faster than full-sized headphone cells. Listen for 30 minutes and inspect the battery widget: healthy pairs drain within a few percentage points of each other, whereas a steep mismatch (e.g., Left at 20%, Right at 80%) signals an aged single-side cell.</p>
      <h2>Confirm Official App &amp; Firmware Recognition</h2>
      <ul>
        <li><strong>AirPods:</strong> Check serial alignment in <strong>Settings &gt; Bluetooth &gt; (i)</strong>, verify Apple Spatial Audio and Transparency/Noise Cancellation toggles switch cleanly, and confirm Find My pairing is unlinked from any prior owner.</li>
        <li><strong>Sony / Bose / Sennheiser:</strong> Pair through the manufacturer’s official mobile companion app to verify genuine hardware detection and EQ/ANC controls.</li>
      </ul>
      <h2>Sanitization &amp; Replaceable Silicone Tips</h2>
      <p>Silicone ear tips and over-ear cushions are inexpensive consumables—swapping fresh OEM or memory-foam tips gives a clean fit and improves passive ANC isolation.</p>
    `,
    faqs: [
      {
        question: 'Are minor scuffs on a glossy charging case normal on pre-owned earbuds?',
        answer: 'Yes. Glossy white polycarbonate cases pick up micro-scratches from pockets quickly; focus primarily on hinge tightness, MagSafe/USB-C charging reliability, and balanced earbud runtime.',
      },
    ],
    citations: [
      { label: 'Apple Support: Identify your AirPods', url: 'https://support.apple.com/en-us/109525' },
    ],
  },
  {
    id: 'art-verified-vendors-and-fees-explained',
    slug: 'how-urplug-verified-vendors-3-month-warranty-and-fees-work',
    title: 'How UrPlug Verified Vendors, Warranties, and Transparent Fees Work',
    subtitle: 'Verified business checks, itemized checkout pricing, and what protects your payment between checkout and delivery.',
    excerpt:
      'Everything Nigerian shoppers and electronics merchants should know about UrPlug verification badges, vendor warranties, 30-day return eligibility, and transparent service fees.',
    categoryId: 'ecat-protection',
    featuredImage: '/assets/guides/verified-vendors-transparent-fees.svg',
    featuredImageAlt: 'Diagram explaining UrPlug Verified Vendor checks, transparent checkout fees, 24-hour post-delivery inspection, and 30-day return rules',
    seoTitle: 'How UrPlug Verified Vendors, Warranties & Fees Work | UrPlug',
    metaDescription:
      'Understand UrPlug vendor verification, per-listing warranties, mandatory 30-day return rules, and transparent itemized checkout fees.',
    tags: ['Buyer Protection', 'Service Fees', 'Warranty', 'Verified Vendors'],
    relatedCategorySlugs: ['phones', 'laptops', 'accessories'],
    relatedListingIds: ['dev-phone-ip15-promax', 'dev-laptop-1'],
    publishedDaysAgo: 1,
    rawHtml: `
      <h2>What the Verified Vendor Badge Means</h2>
      <p>Every storefront carrying the UrPlug Verified badge has completed identity and business documentation checks (including CAC registration verification and representative identity screening). Verification confirms who is operating the store—it does not mean UrPlug physically handles every item before dispatch, which is why unit condition disclosures and your 24-hour inspection window remain essential.</p>
      <h2>Transparent, Itemized Fees—No Hidden Multipliers</h2>
      <ul>
        <li><strong>Customer Service Fee:</strong> A single transparent Service fee is applied once per parent checkout order based on your post-discount eligible merchandise subtotal, supporting buyer protection, order tracking, and verification workflows. Delivery fees are always excluded.</li>
        <li><strong>Vendor Platform Service Fee:</strong> Merchants pay <strong>0.5%</strong> of eligible product value per vendor sub-order (<strong>₦500 minimum</strong>, strictly capped at <strong>₦1,800 maximum</strong> per vendor sub-order).</li>
        <li><strong>Checkout Delivery Cap:</strong> Even when ordering from multiple stores, customer delivery charges are capped at <strong>₦3,500</strong> per checkout.</li>
      </ul>
      <h2>Warranty and 30-Day Return Eligibility</h2>
      <p>Listings display the exact vendor hardware warranty duration (0, 3, 6, or 12 months—for example, 3 months where offered by the merchant) alongside UrPlug’s mandatory 30-day eligible return commitment for undisclosed faults or mismatched deliveries.</p>
    `,
    faqs: [
      {
        question: 'If I buy from two different vendors in one cart, do I pay multiple customer Service fees?',
        answer: 'No. Your Service fee is calculated once across your entire checkout order, and the ₦3,500 delivery cap also applies once per checkout.',
      },
    ],
    citations: [
      { label: 'Federal Competition and Consumer Protection Commission (FCCPC) Nigeria', url: 'https://fccpc.gov.ng/' },
    ],
  },
  {
    id: 'art-iphone-parts-service-history',
    slug: 'iphone-parts-and-service-history-genuine-used-unknown-explained',
    title: 'iPhone Parts & Service History Explained: Genuine vs Used vs Unknown',
    subtitle: 'What Apple’s iOS 15.2+ and iOS 18+ component labels actually tell Nigerian buyers — and what they do not prove.',
    excerpt: 'Learn how to inspect Settings → General → About → Parts and Service History on any foreign-used iPhone during your 24-hour inspection window.',
    categoryId: 'ecat-smartphones',
    featuredImage: '/assets/urplug-icon-192.png',
    featuredImageAlt: 'iPhone Parts and Service History guide',
    seoTitle: 'iPhone Parts and Service History Guide for Nigeria | UrPlug',
    metaDescription: 'Understand Genuine, Used, Unknown, and Unverified labels inside iPhone Parts and Service History before finalizing a pre-owned purchase.',
    tags: ['iPhone', 'Repair History', 'Parts Check', 'iOS 18'],
    relatedCategorySlugs: ['phones'],
    relatedListingIds: ['dev-phone-ip15-promax'],
    publishedDaysAgo: 0,
    rawHtml: `
      <h2>Where to Find Parts and Service History</h2>
      <p>On supported iPhones running iOS 15.2 or later, open <strong>Settings → General → About → Parts and Service History</strong>. This section only appears if iOS detects that a component (such as a battery, display, camera, or logic board) has been replaced.</p>
      <h2>What Each Label Means</h2>
      <ul>
        <li><strong>Genuine:</strong> Brand-new genuine Apple part properly calibrated to the device.</li>
        <li><strong>Used (expanded in iOS 18+):</strong> Genuine Apple component previously installed in another iPhone ("pulled" original part).</li>
        <li><strong>Unknown:</strong> Third-party (non-genuine) replacement, incomplete calibration, or malfunctioning component. Core usability remains, though metrics like Battery Health reporting may be limited and resale value may be lower.</li>
        <li><strong>Unverified / Finish Repair:</strong> Usually indicates a logic board replacement or unfinished pairing calibration.</li>
      </ul>
      <h2>Important Honest Limitation</h2>
      <p>If <strong>Parts and Service History</strong> does not appear, it does <strong>not</strong> guarantee the phone was never repaired on older models or unsupported parts. Always combine this screen with physical inspection, Face ID checks, and vendor disclosures.</p>
    `,
    faqs: [
      {
        question: 'Does a missing Parts and Service History menu mean the iPhone is 100% untouched?',
        answer: 'No. It only reflects replacements that iOS is capable of detecting on supported models and iOS versions.',
      },
    ],
    citations: [
      { label: 'Apple Support: iPhone parts and service history', url: 'https://support.apple.com/en-us/102658' },
    ],
  },
  {
    id: 'art-samsung-pixel-diagnostics',
    slug: 'samsung-members-and-google-pixel-diagnostics-honest-limits',
    title: 'Checking Pre-Owned Samsung Galaxy & Google Pixel Phones Honestly',
    subtitle: 'How to run official Samsung Members diagnostics, Pixel Diagnostics (*#*#7287#*#*), and understand Android repair-history limits.',
    excerpt: 'Android phones handle hardware diagnostics and part verification differently than iPhones. Here is what you can verify directly on the device.',
    categoryId: 'ecat-smartphones',
    featuredImage: '/assets/urplug-icon-192.png',
    featuredImageAlt: 'Samsung Members and Google Pixel diagnostics guide',
    seoTitle: 'Samsung Members & Pixel Diagnostics Guide | UrPlug',
    metaDescription: 'Step-by-step official diagnostic checks for used Samsung Galaxy and Google Pixel phones, with honest notes on repair-history visibility.',
    tags: ['Samsung', 'Google Pixel', 'Android', 'Diagnostics'],
    relatedCategorySlugs: ['phones'],
    relatedListingIds: [],
    publishedDaysAgo: 0,
    rawHtml: `
      <h2>Samsung Galaxy: Samsung Members Diagnostics</h2>
      <p>Install or open <strong>Samsung Members</strong>, sign in with a Samsung Account, and navigate to <strong>Support → Phone diagnostics → Test all</strong>. Check Battery status (Normal, Weak, or Bad), touchscreen grid, cameras, speakers, microphones, buttons, fingerprint scanner, and sensors.</p>
      <h2>Google Pixel: Built-In Pixel Diagnostics</h2>
      <p>Open the native Phone app and dial <strong>*#*#7287#*#*</strong> to launch the built-in Pixel Diagnostics suite covering display, touch, cameras, speakers, mics, sensors, and charging. On Pixel 8a and newer, review <strong>Settings → Battery → Battery health</strong> and cycle counts in About phone.</p>
      <h2>What Android Does Not Show</h2>
      <p>Unlike iOS, Samsung and Google Pixel do <strong>not</strong> offer a native itemized "Genuine vs Third-Party Parts" menu inside standard Settings. Official repair history on Samsung/Google accounts only shows jobs handled through authorized service centers—not independent third-party repairs.</p>
    `,
    faqs: [
      {
        question: 'Can I confirm every past third-party screen swap on an Android phone?',
        answer: 'Not from software settings alone. Run touch, brightness, colour uniformity, and fingerprint enrollment checks, and review the vendor’s disclosed repair notes.',
      },
    ],
    citations: [
      { label: 'Samsung Support: Run diagnostics in Samsung Members', url: 'https://www.samsung.com/us/support/' },
      { label: 'Google Store Repair History & Support', url: 'https://store.google.com/' },
    ],
  },
  {
    id: 'art-understanding-urplug-preorders',
    slug: 'how-urplug-preorders-sourcing-milestones-and-24h-inspection-work',
    title: 'How UrPlug Preorders Work: Sourcing Status, Milestones & Protection',
    subtitle: 'Understanding the difference between Ready Stock and Preorder listings, representative photos, delay rules, and inspection timing.',
    excerpt: 'Preorders open access to wider specs from verified local and international sourcing partners with milestone tracking and transparent disclosures.',
    categoryId: 'ecat-protection',
    featuredImage: '/assets/urplug-icon-192.png',
    featuredImageAlt: 'UrPlug Preorder protection guide',
    seoTitle: 'How UrPlug Preorders Work | Buyer Protection Guide',
    metaDescription: 'Learn how UrPlug distinguishes Ready Stock vs Preorder items, tracks 12 sourcing milestones, handles delays, and protects your 24-hour inspection window.',
    tags: ['Preorder', 'Buyer Protection', 'Sourcing', 'Milestones'],
    relatedCategorySlugs: ['phones', 'laptops', 'gaming', 'cameras', 'monitors'],
    relatedListingIds: [],
    publishedDaysAgo: 0,
    rawHtml: `
      <h2>Ready Stock vs Preorder Sourcing</h2>
      <p><strong>Ready Stock</strong> items are physically held in Nigeria for prompt dispatch. <strong>Preorder</strong> listings are sourced from approved local or international suppliers and clearly state whether the unit is <em>not yet ordered</em>, <em>already ordered</em>, <em>in international transit</em>, or <em>clearing customs</em>.</p>
      <h2>12-Step Milestone Tracking & Evidence</h2>
      <p>Preorder-enabled vendors must record evidence-backed milestones (supplier purchase confirmation, international transit tracking, hub arrival, and actual-unit QC photos before domestic dispatch). Delivery windows are honest estimates rather than absolute guarantees.</p>
      <h2>When Your 24-Hour Inspection Starts</h2>
      <p>Just like Ready Stock orders, your <strong>24-hour inspection window begins strictly after verified physical delivery in Nigeria</strong> using your one-time Delivery Verification PIN — never when you place or pay for the preorder.</p>
    `,
    faqs: [
      {
        question: 'Can a vendor change an order with unlimited delays?',
        answer: 'No. Vendors are limited to 2 documented delay extensions before Operations review or cancellation/refund eligibility is triggered.',
      },
    ],
    citations: [
      { label: 'UrPlug Customer Preorder Policy', url: '/policies/customer-preorder-policy' },
    ],
  },
];

let editorialSeedSyncDone = false;

export async function ensureEditorialSeeded(): Promise<void> {
  if (editorialSeedSyncDone) return;

  // 1. Ensure Author
  await db
    .insert(articleAuthors)
    .values(EDITORIAL_AUTHOR_SEED)
    .onConflictDoNothing({ target: articleAuthors.id });

  // 2. Ensure Categories
  for (const cat of EDITORIAL_CATEGORIES_SEED) {
    await db
      .insert(articleCategories)
      .values(cat)
      .onConflictDoNothing({ target: articleCategories.id });
  }

  // 3. Seed & sync system-owned Articles idempotently (preserves any admin-edited articles)
  const existing = await db.select({ total: count() }).from(articles);
  const existingRows =
    (existing[0]?.total ?? 0) > 0
      ? await db
          .select({
            id: articles.id,
            slug: articles.slug,
            updatedByUid: articles.updatedByUid,
            featuredImage: articles.featuredImage,
            isFeatured: articles.isFeatured,
          })
          .from(articles)
      : [];
  const existingById = new Map(existingRows.map((r) => [r.id, r]));
  const existingSlugs = new Set(existingRows.map((r) => r.slug));

  for (const item of ARTICLES_SEED) {
    const cleanSlug = normalizeEditorialSlug(item.slug);
    const sanitizedHtml = sanitizeEditorialHtml(item.rawHtml);
    const toc = extractHeadingsFromEditorialHtml(sanitizedHtml);
    const readingTimeMinutes = estimateReadingTimeMinutes(sanitizedHtml);
    const existingRow = existingById.get(item.id);

    if (existingRow) {
      // Only refresh system-seeded rows that haven't been customized by an admin
      const needsSystemSync =
        existingRow.updatedByUid === 'system' &&
        (existingRow.featuredImage !== item.featuredImage ||
          Boolean(existingRow.isFeatured) !== Boolean(item.isFeatured) ||
          item.id === 'art-verified-vendors-and-fees-explained');
      if (needsSystemSync) {
        await db
          .update(articles)
          .set({
            title: item.title,
            subtitle: item.subtitle,
            excerpt: item.excerpt,
            contentHtml: sanitizedHtml,
            tableOfContentsJson: toc,
            faqJson: item.faqs,
            citationsJson: item.citations,
            featuredImage: item.featuredImage,
            featuredImageAlt: item.featuredImageAlt,
            seoTitle: item.seoTitle,
            metaDescription: item.metaDescription,
            readingTimeMinutes,
            isFeatured: Boolean(item.isFeatured),
            showOnHomepage: Boolean(item.showOnHomepage),
            homepageOrder: item.homepageOrder ?? 99,
            updatedAt: new Date(),
          })
          .where(eq(articles.id, item.id));
      }
      continue;
    }

    if (existingSlugs.has(cleanSlug)) {
      continue;
    }

    const pubDate = new Date(Date.now() - item.publishedDaysAgo * 24 * 60 * 60 * 1000);

    await db
      .insert(articles)
      .values({
        id: item.id,
        slug: cleanSlug,
        title: item.title,
        subtitle: item.subtitle,
        excerpt: item.excerpt,
        contentHtml: sanitizedHtml,
        tableOfContentsJson: toc,
        faqJson: item.faqs,
        citationsJson: item.citations,
        categoryId: item.categoryId,
        authorId: EDITORIAL_AUTHOR_SEED.id,
        tagsJson: item.tags,
        relatedCategorySlugs: item.relatedCategorySlugs,
        relatedListingIds: item.relatedListingIds,
        featuredImage: item.featuredImage,
        featuredImageAlt: item.featuredImageAlt,
        seoTitle: item.seoTitle,
        metaDescription: item.metaDescription,
        canonicalUrl: `https://urplug.app/resources/${cleanSlug}`,
        readingTimeMinutes,
        status: 'published',
        isFeatured: Boolean(item.isFeatured),
        showOnHomepage: Boolean(item.showOnHomepage),
        homepageOrder: item.homepageOrder ?? 99,
        publishedAt: pubDate,
        createdAt: pubDate,
        updatedAt: pubDate,
        createdByUid: 'system',
        updatedByUid: 'system',
      })
      .onConflictDoNothing({ target: articles.slug });
  }

  editorialSeedSyncDone = true;
}

export async function sanitizeExistingEditorialBrandCopy(): Promise<void> {
  // Ensures no legacy brand placeholder ever persists in editorial authors if upgraded
  await db
    .update(articleAuthors)
    .set({
      name: EDITORIAL_AUTHOR_SEED.name,
      roleTitle: EDITORIAL_AUTHOR_SEED.roleTitle,
      bio: EDITORIAL_AUTHOR_SEED.bio,
      updatedAt: new Date(),
    })
    .where(eq(articleAuthors.id, EDITORIAL_AUTHOR_SEED.id));
}
