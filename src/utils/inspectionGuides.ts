export interface InspectionStep {
  title: string;
  howToCheck: string;
  whatToWatchFor: string;
}

export interface BrandSpecificDiagnosticGuide {
  brand: string;
  menuPath: string;
  summary: string;
  steps: string[];
  honestLimitation: string;
  sourceNote: string;
}

export interface CategoryInspectionGuide {
  categoryId: string;
  categoryLabel: string;
  intro: string;
  durationTip: string;
  steps: InspectionStep[];
  brandGuides?: BrandSpecificDiagnosticGuide[];
}

export const INSPECTION_GUIDES_BY_CATEGORY: CategoryInspectionGuide[] = [
  {
    categoryId: 'phones',
    categoryLabel: 'Phones',
    intro: 'Inspect physical condition, biometrics, cellular lock, cameras, battery health, and part replacement history within 24 hours of verified delivery.',
    durationTip: 'Keep your Delivery PIN confidential until handover. Inspect immediately before resetting or erasing any evidence.',
    steps: [
      { title: '1. Match IMEI, Model & Region Code', howToCheck: 'Dial *#06# and compare with Settings → General → About (iPhone) or About phone (Android). Match storage, colour, and region.', whatToWatchFor: 'Mismatched storage, unannounced eSIM-only variant (e.g., US iPhone 14+), or swapped rear housing.' },
      { title: '2. Screen, Touch & Dead Pixels', howToCheck: 'Drag an icon across every edge of the screen. Open a plain white and plain dark image at max brightness.', whatToWatchFor: 'Dead touch strips, green/pink tint, burn-in, pressure spots, or raised edges indicating poor adhesive.' },
      { title: '3. Face ID / Fingerprint / Passcode', howToCheck: 'Enroll your own Face ID or fingerprint and lock/unlock 5 times consecutively.', whatToWatchFor: 'Sensor unable to enroll, error prompts, or missing True Tone / auto-brightness calibration.' },
      { title: '4. Carrier Lock, iCloud & MDM Check', howToCheck: 'Insert your active Nigerian SIM and make a test call + check mobile data. Confirm previous Apple ID / Google Account is removed.', whatToWatchFor: '"SIM Not Supported", "Remote Management", or lingering Activation Lock prompts.' },
      { title: '5. Cameras, Speakers, Mic & Charging', howToCheck: 'Record a 10-second front and rear video with sound. Play it back and test charging cable + wireless charging if supported.', whatToWatchFor: 'Dust spots inside lenses, shaky focus, muffled earpiece, loose charging port, or overheating.' },
      { title: '6. Parts & Service History (Platform-Specific)', howToCheck: 'Follow the Apple, Samsung, or Pixel guide below to check available repair and battery records.', whatToWatchFor: 'Undisclosed "Unknown" or "Used" part messages, or mismatched repair statements.' },
    ],
    brandGuides: [
      {
        brand: 'Apple iPhone (iOS 15.2+ & iOS 18+)',
        menuPath: 'Settings → General → About → Parts and Service History',
        summary: 'Apple’s built-in screen lists replaced batteries, displays, cameras, and logic boards on supported models. This section only appears if iOS detects a replacement.',
        steps: [
          'Open Settings → General → About and check Model Name, Storage, and SIM Lock ("No SIM restrictions").',
          'Scroll to Parts and Service History (if present) and read each label carefully:',
          '• "Genuine" = new genuine Apple part calibrated properly.',
          '• "Used" (expanded in iOS 18+) = genuine Apple part pulled from another iPhone.',
          '• "Unknown" = third-party part, uncalibrated repair, or malfunctioning component (note: may limit battery health reading or affect resale value).',
          '• "Unverified" / "Finish Repair" = logic board replacement or incomplete calibration.',
          'Also check Settings → Battery → Battery Health & Charging (Cycle Count is shown natively on iPhone 15 and newer).',
        ],
        honestLimitation: 'Absence of a Parts and Service History section does NOT prove an iPhone was never repaired on older models or unsupported components. It only reflects what iOS is capable of detecting.',
        sourceNote: 'Based on Apple Support documentation for iPhone Parts and Service History.',
      },
      {
        brand: 'Samsung Galaxy (Samsung Members)',
        menuPath: 'Samsung Members app → Support → Phone diagnostics',
        summary: 'Samsung provides interactive self-diagnostics inside the official Samsung Members app (sign-in required).',
        steps: [
          'Open or install Samsung Members from the Galaxy Store or Play Store and sign in with your Samsung Account.',
          'Tap Support → Phone diagnostics (or View tests) and select "Test all".',
          'Check Battery status (reported as Normal, Weak, or Bad; newer One UI builds show extra battery details).',
          'Run the touch screen grid, cameras, speakers, microphone, buttons, fingerprint scanner, and sensors tests.',
          'Use Settings → Battery and device care → Battery for day-to-day power health.',
        ],
        honestLimitation: 'Samsung does NOT provide a public iOS-style Parts & Service History menu listing every third-party screen or battery swap. Official repair history only tracks jobs completed through Samsung Authorized Service Centers.',
        sourceNote: 'Based on Samsung Support guidance for Samsung Members diagnostics.',
      },
      {
        brand: 'Google Pixel & Other Android',
        menuPath: 'Phone app → dial *#*#7287#*#* (Pixel Diagnostics) / Settings → Battery',
        summary: 'Google Pixel phones include a built-in diagnostic suite and official store repair tracking for Google-processed repairs.',
        steps: [
          'On Pixel phones, open the Phone app and dial *#*#7287#*#* to launch Pixel Diagnostics.',
          'Test touchscreen responsiveness, dead pixels, cameras, mics, speakers, sensors, and charging.',
          'On Pixel 8a and newer, inspect Settings → Battery → Battery health and Settings → About phone → Battery information for cycle count.',
          'On other Android brands, run manufacturer diagnostic apps where available or verify each hardware feature manually.',
        ],
        honestLimitation: 'Android devices generally do NOT show a native itemized "Genuine Parts" screen in Settings like iOS. Check official repair history via Google Store → Account → Repairs (only shows authorized repairs tied to that account) and test fingerprint enrollment after any screen swap.',
        sourceNote: 'Based on Google Pixel Support & Android platform documentation.',
      },
    ],
  },
  {
    categoryId: 'laptops',
    categoryLabel: 'Laptops',
    intro: 'Verify exact CPU, RAM, storage, BIOS/MDM freedom, battery cycle count, display uniformity, keyboard, ports, and thermal stability.',
    durationTip: 'Test both on battery and plugged into the supplied charger.',
    steps: [
      { title: '1. Confirm CPU, RAM & Storage', howToCheck: 'Mac: Apple menu → About This Mac. Windows: Task Manager → Performance tab.', whatToWatchFor: 'Lower RAM, wrong generation chip, or smaller SSD than listed.' },
      { title: '2. Battery Cycles & Health', howToCheck: 'Mac: System Information → Power → Cycle Count & Condition. Windows: Run powercfg /batteryreport in Terminal.', whatToWatchFor: '"Service Recommended", sudden percentage drops, or swollen trackpad.' },
      { title: '3. BIOS / MDM / Activation Lock', howToCheck: 'Reboot and check System Settings → General → Device Management (Mac) or Windows Settings → Accounts → Access work or school.', whatToWatchFor: 'Company remote management, BIOS passwords, or lingering Apple/Microsoft locks.' },
      { title: '4. Keyboard, Trackpad, Ports & Display', howToCheck: 'Open a text editor and tap every key. Test every USB-C/HDMI/audio port and check a white screen for backlight spots.', whatToWatchFor: 'Sticky/double-typing keys, dead pixels, keyboard marks on screen, or loose hinges.' },
      { title: '5. Webcam, Mic, Speakers & Thermals', howToCheck: 'Record a brief video and play audio at high volume; open several tabs to listen for loud grinding fan noise.', whatToWatchFor: 'Crackling speakers, dead webcam, or instant overheating shutdowns.' },
    ],
  },
  {
    categoryId: 'gaming',
    categoryLabel: 'Gaming Consoles',
    intro: 'Verify edition (Disc vs Digital), storage, online/ban safety, modification status, controllers for stick drift, and exact game ownership type.',
    durationTip: 'Connect to a TV/monitor and test under actual gameplay load for 15–20 minutes.',
    steps: [
      { title: '1. Verify Edition, Storage & Firmware', howToCheck: 'Confirm exact revision (e.g. PS5 Fat/Slim Disc vs Digital, PS4 Fat/Slim/Pro) and check System Storage.', whatToWatchFor: 'Missing optical drive, smaller drive than advertised, or unexpected custom/jailbreak firmware.' },
      { title: '2. Check Online / Ban Status & Accounts', howToCheck: 'Sign in with your own PSN / Xbox / Nintendo account over Wi-Fi/Ethernet and open the official store.', whatToWatchFor: 'Console hardware ban errors, forced offline-only use, or vendor account credentials still locked as Primary.' },
      { title: '3. Test Every Included Controller', howToCheck: 'Check analog sticks for drift in calibration/game menus, test triggers, bumpers, vibration, and battery charge.', whatToWatchFor: 'Stick drift, unresponsive triggers, or third-party clones misrepresented as original.' },
      { title: '4. Disc Drive, Cooling & HDMI Port', howToCheck: 'Insert and launch a physical disc (for disc editions), inspect HDMI stability at 4K/1080p, and listen to fan volume.', whatToWatchFor: 'Disc read errors, flickering HDMI signal, overheating shutoffs, or severe coil/fan whine.' },
      { title: '5. Confirm Physical vs Installed Games', howToCheck: 'Check physical discs in box against the listing’s "Games Included" section.', whatToWatchFor: 'Pre-installed digital games tied to someone else’s account are NOT permanent transferable ownership — verify what stays after a factory reset.' },
    ],
  },
  {
    categoryId: 'cameras',
    categoryLabel: 'Cameras & Lenses',
    intro: 'Verify whether you received Body Only or a Lens Kit, check sensor & glass cleanliness, test autofocus/IBIS, and capture a test frame to verify shutter count.',
    durationTip: 'Take a plain white-wall photo at f/16 to spot sensor dust immediately.',
    steps: [
      { title: '1. Confirm Kit Contents & Mount', howToCheck: 'Match camera body, lens focal length/aperture (if kit), battery, charger, strap, and caps against the listing.', whatToWatchFor: 'Missing lens on a kit listing, wrong lens mount, or aftermarket battery not disclosed.' },
      { title: '2. Verify Shutter Count (Where Supported)', howToCheck: 'Shoot one JPEG/RAW photo and inspect EXIF data using a trusted shutter-count reader.', whatToWatchFor: 'Large gap from a vendor-reported count (note: some electronic-shutter modes do not increment mechanical counts).' },
      { title: '3. Sensor & Lens Glass Check', howToCheck: 'Shine a gentle phone light across the lens glass and inspect a bright white-wall shot at f/16 for spots.', whatToWatchFor: 'Internal fungus threads, haze, deep scratches, or stubborn dark spots on the sensor.' },
      { title: '4. Autofocus, IBIS, LCD & Ports', howToCheck: 'Test AF-S/AF-C focus lock, memory card slots, hot shoe, flip screen, mic/HDMI ports, and dials.', whatToWatchFor: 'Hunting autofocus, stiff zoom rings, flickering LCD ribbon, or corroded card pins.' },
    ],
  },
  {
    categoryId: 'tablets',
    categoryLabel: 'Tablets',
    intro: 'Check Wi-Fi vs Cellular status, display uniformity, battery, activation lock removal, and stylus/keyboard pin contacts.',
    durationTip: 'Test palm rejection and touch across the full screen.',
    steps: [
      { title: '1. Model, Storage & Wi-Fi/Cellular', howToCheck: 'Open Settings → About and confirm SIM tray/eSIM support if bought as Cellular.', whatToWatchFor: 'Wi-Fi-only unit advertised as Cellular, or lingering carrier lock.' },
      { title: '2. Display & Touch Precision', howToCheck: 'Test white/dark screens for spots or pressure bruising and swipe every corner.', whatToWatchFor: 'Ghost touch, bright pressure dots, or yellow edge tint.' },
      { title: '3. Activation Lock & Smart Connector', howToCheck: 'Verify clean factory setup with zero Apple ID / Google / MDM locks. Test speakers, cameras, and charging.', whatToWatchFor: 'Remote Management enrollment or dead magnetic charging pins.' },
    ],
  },
  {
    categoryId: 'smartwatches',
    categoryLabel: 'Smartwatches',
    intro: 'Confirm Activation Lock is removed by pairing with your phone right away, then verify case size, crown/buttons, sensors, and charging.',
    durationTip: 'Do not keep a watch that cannot pair cleanly with your own account.',
    steps: [
      { title: '1. Pair With Your Phone (Lock Check)', howToCheck: 'Factory reset and pair with your own Apple ID / Google / Samsung account immediately.', whatToWatchFor: 'Activation Lock asking for the previous owner’s passcode or email.' },
      { title: '2. Case Size, Band & Charging Puck', howToCheck: 'Verify case size (e.g. 41mm vs 45mm vs 49mm), band fit, and charging speed.', whatToWatchFor: 'Wrong strap size, missing charging cable, or rapid drain.' },
      { title: '3. Screen, Crown & Sensors', howToCheck: 'Test Digital Crown/buttons, speaker/mic, heart-rate sensor, and GPS.', whatToWatchFor: 'Deep screen cracks affecting water resistance seals (note: water resistance degrades on used watches).' },
    ],
  },
  {
    categoryId: 'audio',
    categoryLabel: 'Audio & Headphones',
    intro: 'Verify authentic pairing, left/right volume balance, ANC/transparency modes, microphone clarity, and battery drain.',
    durationTip: 'Test outdoors or during a quick voice call to check mic isolation.',
    steps: [
      { title: '1. Authenticity & Official App Pairing', howToCheck: 'Pair with your phone and open the brand’s official app (if supported) to verify firmware/serial.', whatToWatchFor: 'Serial number errors, missing ANC toggle, or plastic clone chimes.' },
      { title: '2. Left/Right Balance & ANC', howToCheck: 'Listen to clear stereo tracks across low and high volume; switch ANC on and off.', whatToWatchFor: 'Crackling bass, one quieter earbud, or feedback whistling.' },
      { title: '3. Battery & Hygiene Condition', howToCheck: 'Charge case + buds to 100%, test 20 minutes of playback, and inspect ear tips/pads.', whatToWatchFor: 'One bud draining far faster than the other or worn cushions.' },
    ],
  },
  {
    categoryId: 'monitors',
    categoryLabel: 'Monitors & Displays',
    intro: 'Check native resolution and refresh rate over the right cable, inspect for dead/stuck pixels, and check stand stability and ports.',
    durationTip: 'View full-screen black, white, red, green, and blue images in a dim room.',
    steps: [
      { title: '1. Resolution & Refresh Rate', howToCheck: 'Open OS Display Settings and confirm advertised resolution (e.g. 1440p / 4K) and Hz (e.g. 144Hz).', whatToWatchFor: 'Capped refresh rate due to faulty port or wrong cable.' },
      { title: '2. Dead Pixels, Backlight & Burn-In', howToCheck: 'Cycle full-screen solid colours and check dark grey uniformity.', whatToWatchFor: 'Dead pixels, bright hot spots, OLED burn-in logos, or vertical lines.' },
      { title: '3. Stand, Ports & Power Cable', howToCheck: 'Test HDMI, DisplayPort, USB-C PD charging (if advertised), and tilt/height adjustment.', whatToWatchFor: 'Flickering connectors, missing power brick, or wobbly stand.' },
    ],
  },
  {
    categoryId: 'storage',
    categoryLabel: 'Storage & Networking',
    intro: 'Test real read/write speed, capacity accuracy, SMART health where available, and unlocked network operation.',
    durationTip: 'Avoid trusting capacity stickers alone — verify inside Disk Utility / Disk Management.',
    steps: [
      { title: '1. Actual Capacity & Health Check', howToCheck: 'Connect to a computer and verify total usable capacity and SMART health status.', whatToWatchFor: 'Bad sectors, slow USB disconnects, or mismatched capacity.' },
      { title: '2. Speed & Lock Check (Routers)', howToCheck: 'Copy a 1–2GB test file to check transfer speed; for routers/modems, confirm SIM carrier unlock and default admin access.', whatToWatchFor: 'Locked ISP firmware or missing power adapter.' },
    ],
  },
];

export function getInspectionGuideByCategory(categoryId?: string): CategoryInspectionGuide {
  const key = String(categoryId || 'phones').toLowerCase();
  if (key === 'computer_accessories' || key === 'accessories') {
    return INSPECTION_GUIDES_BY_CATEGORY.find((g) => g.categoryId === 'laptops') || INSPECTION_GUIDES_BY_CATEGORY[0];
  }
  if (key === 'networking') {
    return INSPECTION_GUIDES_BY_CATEGORY.find((g) => g.categoryId === 'storage') || INSPECTION_GUIDES_BY_CATEGORY[0];
  }
  return INSPECTION_GUIDES_BY_CATEGORY.find((g) => g.categoryId === key) || INSPECTION_GUIDES_BY_CATEGORY[0];
}
