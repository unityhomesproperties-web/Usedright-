import 'dotenv/config';
import crypto from 'node:crypto';
import { like } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { ensureAdminControlCentreSchema } from '../src/db/schemaSync.ts';
import {
  fulfilmentGroups,
  listings as listingsTable,
  orderShipmentEvents,
  orders as ordersTable,
  parentOrders,
  preorderDelayRecords,
  preorderMilestones,
  refundRequests,
  staffProfiles,
  users as usersTable,
  vendorAvailabilitySettings,
  vendorDeliveryProfiles,
  vendorDeliveryStateRules,
  vendorPresence,
  vendorSameDayCapacityUsage,
  vendorSameDayRules,
  vendors as vendorsTable,
} from '../src/db/schema.ts';

const isCleanup = process.argv.includes('--cleanup');
const isConfirmed = process.argv.includes('--confirm-demo-seed');
const appEnv = (process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase();

if (appEnv === 'production' || process.env.NODE_ENV === 'production') {
  console.error('REFUSED: scripts/seedFullMarketplaceDemo.ts must never run in production.');
  process.exit(1);
}

if (!isCleanup && !isConfirmed) {
  console.error(
    'REFUSED: Pass --confirm-demo-seed to seed isolated full-demo-* fixtures, or --cleanup to remove only full-demo-* fixtures.'
  );
  process.exit(1);
}

function hashDemoPassword(pw: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

const DEMO_PASSWORD = process.env.URPLUG_FULL_DEMO_PASSWORD || 'UrPlugDemo!2026';

async function cleanup() {
  console.log('Cleaning up strictly full-demo-* synthetic marketplace fixtures...');
  await db.delete(refundRequests).where(like(refundRequests.id, 'full-demo-%'));
  await db.delete(preorderDelayRecords).where(like(preorderDelayRecords.id, 'full-demo-%'));
  await db.delete(orderShipmentEvents).where(like(orderShipmentEvents.id, 'full-demo-%'));
  await db.delete(preorderMilestones).where(like(preorderMilestones.id, 'full-demo-%'));
  await db.delete(ordersTable).where(like(ordersTable.id, 'full-demo-%'));
  await db.delete(fulfilmentGroups).where(like(fulfilmentGroups.id, 'full-demo-%'));
  await db.delete(parentOrders).where(like(parentOrders.id, 'full-demo-%'));
  await db.delete(listingsTable).where(like(listingsTable.id, 'full-demo-%'));
  await db.delete(vendorSameDayCapacityUsage).where(like(vendorSameDayCapacityUsage.vendorId, 'full-demo-%'));
  await db.delete(vendorSameDayRules).where(like(vendorSameDayRules.id, 'full-demo-%'));
  await db.delete(vendorPresence).where(like(vendorPresence.vendorId, 'full-demo-%'));
  await db.delete(vendorAvailabilitySettings).where(like(vendorAvailabilitySettings.vendorId, 'full-demo-%'));
  await db.delete(vendorDeliveryStateRules).where(like(vendorDeliveryStateRules.id, 'full-demo-%'));
  await db.delete(vendorDeliveryProfiles).where(like(vendorDeliveryProfiles.id, 'full-demo-%'));
  await db.delete(vendorsTable).where(like(vendorsTable.id, 'full-demo-%'));
  await db.delete(staffProfiles).where(like(staffProfiles.userUid, 'full-demo-%'));
  await db.delete(usersTable).where(like(usersTable.uid, 'full-demo-%'));
  console.log('Cleanup complete. po-demo-* and historical ledger/file rows untouched.');
}

async function seed() {
  await ensureAdminControlCentreSchema();
  console.log('Seeding isolated, idempotent full-demo-* 16-gadget marketplace fixtures...');
  const now = new Date();
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000);
  const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

  // 1. 5 Separate Authenticated Demo Accounts (strictly @usedright.demo, isDemo: true)
  const demoUsers = [
    {
      uid: 'full-demo-usr-ready-vnd',
      email: 'ready.vendor@usedright.demo',
      name: 'Lekki Ready Vendor (Demo)',
      phone: '+2348031110001',
      role: 'seller_approved',
      state: 'Lagos State',
    },
    {
      uid: 'full-demo-usr-pre-vnd',
      email: 'preorder.vendor@usedright.demo',
      name: 'GlobalSource Pre-order Vendor (Demo)',
      phone: '+2348031110002',
      role: 'seller_approved',
      state: 'Lagos State',
    },
    {
      uid: 'full-demo-usr-hybrid-vnd',
      email: 'hybrid.vendor@usedright.demo',
      name: 'Kora Hybrid Tech Hub (Demo)',
      phone: '+2348031110003',
      role: 'seller_approved',
      state: 'Lagos State',
    },
    {
      uid: 'full-demo-usr-buyer',
      email: 'demo.buyer@usedright.demo',
      name: 'Chidi Demo Buyer',
      phone: '+2348031110004',
      role: 'buyer',
      state: 'Lagos State',
    },
    {
      uid: 'full-demo-usr-admin',
      email: 'demo.admin@usedright.demo',
      name: 'Demo Operations Admin',
      phone: '+2348031110005',
      role: 'admin',
      state: 'Lagos State',
    },
  ];

  for (const u of demoUsers) {
    await db
      .insert(usersTable)
      .values({
        uid: u.uid,
        email: u.email,
        name: u.name,
        phone: u.phone,
        role: u.role,
        state: u.state,
        passwordHash: hashDemoPassword(DEMO_PASSWORD),
        emailVerified: true,
        phoneVerified: true,
        isDemo: true,
        environment: 'development',
      })
      .onConflictDoNothing({ target: usersTable.uid });
  }

  await db
    .insert(staffProfiles)
    .values({
      userUid: 'full-demo-usr-admin',
      email: 'demo.admin@usedright.demo',
      fullName: 'Demo Operations Admin',
      hierarchyRole: 'super_admin',
      rolePreset: 'super_admin',
      departments: ['orders_operations', 'finance', 'risk_compliance'],
      permissions: {
        orders_operations: { view: true, manage: true, approve: true, viewSensitive: true },
        finance: { view: true, manage: true, approve: true, viewSensitive: true },
        risk_compliance: { view: true, manage: true, approve: true, viewSensitive: true },
      },
      isActive: true,
      mfaRequired: false,
      createdBy: 'full-demo-seed',
    })
    .onConflictDoNothing({ target: staffProfiles.userUid });

  // 2. 3 Distinct Vendor Storefronts (Ready, Pre-order Only, Hybrid)
  const demoVendors = [
    {
      id: 'full-demo-vnd-ready',
      vendorNumber: 'UR-FD-READY',
      ownerUid: 'full-demo-usr-ready-vnd',
      slug: 'lekki-ready-gadgets-demo',
      name: 'Lekki Ready Gadgets (Demo)',
      state: 'Lagos State',
      location: 'Lekki Phase 1, Lagos',
      operatingModel: 'available_for_delivery',
      country: 'Nigeria',
      jurisdictionType: 'local_nigeria',
      preorderEnabled: false,
      preorderMaxExposureNaira: 0,
      cacStatus: 'verified_manual',
    },
    {
      id: 'full-demo-vnd-preorder',
      vendorNumber: 'UR-FD-PRE',
      ownerUid: 'full-demo-usr-pre-vnd',
      slug: 'globalsource-direct-demo',
      name: 'GlobalSource Direct (Demo)',
      state: 'Lagos State',
      location: 'Victoria Island Partner Desk, Lagos',
      operatingModel: 'preorder_only',
      country: 'United States',
      jurisdictionType: 'international',
      preorderEnabled: true,
      preorderMaxExposureNaira: 25_000_000,
      cacStatus: 'verified_manual',
    },
    {
      id: 'full-demo-vnd-hybrid',
      vendorNumber: 'UR-FD-HYBRID',
      ownerUid: 'full-demo-usr-hybrid-vnd',
      slug: 'kora-hybrid-tech-demo',
      name: 'Kora Hybrid Tech Hub (Demo)',
      state: 'Lagos State',
      location: 'Ikeja GRA, Lagos',
      operatingModel: 'hybrid',
      country: 'Nigeria',
      jurisdictionType: 'local_nigeria',
      preorderEnabled: true,
      preorderMaxExposureNaira: 18_000_000,
      cacStatus: 'verified_manual',
    },
  ];

  for (const v of demoVendors) {
    await db
      .insert(vendorsTable)
      .values({
        id: v.id,
        vendorNumber: v.vendorNumber,
        ownerUid: v.ownerUid,
        name: v.name,
        state: v.state,
        city: 'Lagos',
        operatingModel: v.operatingModel,
        country: v.country,
        jurisdictionType: v.jurisdictionType,
        preorderEnabled: v.preorderEnabled,
        preorderMaxExposureNaira: v.preorderMaxExposureNaira,
        cacStatus: v.cacStatus,
        verificationStatus: 'Verified',
        identityStatus: 'Verified',
        socialVerificationStatus: 'Verified',
        sourcingRegions: v.preorderEnabled ? ['United States', 'United Kingdom', 'Nigeria'] : [],
        isDemo: true,
        environment: 'development',
        payload: {
          id: v.id,
          vendorNumber: v.vendorNumber,
          ownerUid: v.ownerUid,
          slug: v.slug,
          name: v.name,
          description: `Synthetic demo storefront (${v.operatingModel}).`,
          location: v.location,
          state: v.state,
          verificationBadge: true,
          rating: 4.8,
          operatingModel: v.operatingModel,
          preorderEnabled: v.preorderEnabled,
          jurisdictionType: v.jurisdictionType,
          isDemo: true,
        },
      })
      .onConflictDoNothing({ target: vendorsTable.id });
  }

  // 3. Exact 16 Required Synthetic Gadgets (zero fabricated inspection/battery/shutter certs)
  interface SeedGadget {
    id: string;
    vendorId: string;
    vendorName: string;
    title: string;
    brand: string;
    model: string;
    category: string;
    subcategory: string;
    price: number;
    availabilityType: 'ready_stock' | 'preorder';
    conditionType: 'brand_new' | 'open_box' | 'used_grade_a' | 'used_grade_b';
    storage?: string;
    color: string;
    sourcingCountry?: string;
    estMinDays?: number;
    estMaxDays?: number;
    attrs: Record<string, unknown>;
  }

  const GADGETS: SeedGadget[] = [
    // Phones (4)
    {
      id: 'full-demo-lst-01',
      vendorId: 'full-demo-vnd-ready',
      vendorName: 'Lekki Ready Gadgets (Demo)',
      title: 'iPhone 13 128GB Pre-owned (Demo)',
      brand: 'Apple',
      model: 'iPhone 13',
      category: 'phones',
      subcategory: 'iphones',
      price: 515_000,
      availabilityType: 'ready_stock',
      conditionType: 'used_grade_a',
      storage: '128GB',
      color: 'Midnight',
      attrs: { storage: '128GB', networkStatus: 'Factory Unlocked', conditionNote: 'Uninspected demo listing — battery health not independently certified.' },
    },
    {
      id: 'full-demo-lst-02',
      vendorId: 'full-demo-vnd-preorder',
      vendorName: 'GlobalSource Direct (Demo)',
      title: 'iPhone 14 Pro 256GB (Pre-order Demo)',
      brand: 'Apple',
      model: 'iPhone 14 Pro',
      category: 'phones',
      subcategory: 'iphones',
      price: 785_000,
      availabilityType: 'preorder',
      conditionType: 'used_grade_a',
      storage: '256GB',
      color: 'Space Black',
      sourcingCountry: 'United States',
      estMinDays: 10,
      estMaxDays: 16,
      attrs: { storage: '256GB', simType: 'eSIM Only (US)', sourcingDisclosure: 'Sourced after checkout from supplier.' },
    },
    {
      id: 'full-demo-lst-03',
      vendorId: 'full-demo-vnd-hybrid',
      vendorName: 'Kora Hybrid Tech Hub (Demo)',
      title: 'Samsung Galaxy S23 256GB Ready (Demo)',
      brand: 'Samsung',
      model: 'Galaxy S23',
      category: 'phones',
      subcategory: 'android',
      price: 540_000,
      availabilityType: 'ready_stock',
      conditionType: 'open_box',
      storage: '256GB',
      color: 'Phantom Black',
      attrs: { storage: '256GB', ram: '8GB', simType: 'Dual SIM' },
    },
    {
      id: 'full-demo-lst-04',
      vendorId: 'full-demo-vnd-hybrid',
      vendorName: 'Kora Hybrid Tech Hub (Demo)',
      title: 'Samsung Galaxy S24 Ultra 256GB (Pre-order Demo)',
      brand: 'Samsung',
      model: 'Galaxy S24 Ultra',
      category: 'phones',
      subcategory: 'android',
      price: 1_290_000,
      availabilityType: 'preorder',
      conditionType: 'brand_new',
      storage: '256GB',
      color: 'Titanium Gray',
      sourcingCountry: 'Nigeria',
      estMinDays: 4,
      estMaxDays: 7,
      attrs: { storage: '256GB', ram: '12GB', sourcingDisclosure: 'Local Nigeria distributor sourcing after order.' },
    },
    // Laptops (3)
    {
      id: 'full-demo-lst-05',
      vendorId: 'full-demo-vnd-ready',
      vendorName: 'Lekki Ready Gadgets (Demo)',
      title: 'MacBook Air M2 8GB/256GB Ready (Demo)',
      brand: 'Apple',
      model: 'MacBook Air M2',
      category: 'laptops',
      subcategory: 'macbooks',
      price: 1_120_000,
      availabilityType: 'ready_stock',
      conditionType: 'used_grade_a',
      storage: '256GB',
      color: 'Starlight',
      attrs: { processor: 'Apple M2', ram: '8GB', storage: '256GB SSD', screenSize: '13.6"' },
    },
    {
      id: 'full-demo-lst-06',
      vendorId: 'full-demo-vnd-preorder',
      vendorName: 'GlobalSource Direct (Demo)',
      title: 'MacBook Pro M3 16GB/512GB (Pre-order Demo)',
      brand: 'Apple',
      model: 'MacBook Pro M3',
      category: 'laptops',
      subcategory: 'macbooks',
      price: 2_380_000,
      availabilityType: 'preorder',
      conditionType: 'brand_new',
      storage: '512GB',
      color: 'Space Gray',
      sourcingCountry: 'United States',
      estMinDays: 12,
      estMaxDays: 20,
      attrs: { processor: 'Apple M3', ram: '16GB', storage: '512GB SSD', screenSize: '14.2"' },
    },
    {
      id: 'full-demo-lst-07',
      vendorId: 'full-demo-vnd-hybrid',
      vendorName: 'Kora Hybrid Tech Hub (Demo)',
      title: 'HP EliteBook 840 G8 Ready (Demo)',
      brand: 'HP',
      model: 'EliteBook 840 G8',
      category: 'laptops',
      subcategory: 'windows',
      price: 485_000,
      availabilityType: 'ready_stock',
      conditionType: 'used_grade_b',
      storage: '512GB',
      color: 'Silver',
      attrs: { processor: 'Intel Core i5 11th Gen', ram: '16GB', storage: '512GB NVMe', screenSize: '14"' },
    },
    // Gaming (3)
    {
      id: 'full-demo-lst-08',
      vendorId: 'full-demo-vnd-preorder',
      vendorName: 'GlobalSource Direct (Demo)',
      title: 'PlayStation 5 Slim 1TB (Pre-order Demo)',
      brand: 'Sony',
      model: 'PS5 Slim',
      category: 'gaming',
      subcategory: 'consoles',
      price: 760_000,
      availabilityType: 'preorder',
      conditionType: 'brand_new',
      storage: '1TB',
      color: 'White',
      sourcingCountry: 'United Kingdom',
      estMinDays: 9,
      estMaxDays: 15,
      attrs: { storage: '1TB SSD', edition: 'Disc Edition', regionPlug: 'UK 3-pin' },
    },
    {
      id: 'full-demo-lst-09',
      vendorId: 'full-demo-vnd-ready',
      vendorName: 'Lekki Ready Gadgets (Demo)',
      title: 'Xbox Series X 1TB Ready (Demo)',
      brand: 'Microsoft',
      model: 'Xbox Series X',
      category: 'gaming',
      subcategory: 'consoles',
      price: 695_000,
      availabilityType: 'ready_stock',
      conditionType: 'open_box',
      storage: '1TB',
      color: 'Matte Black',
      attrs: { storage: '1TB SSD', controllersIncluded: 1 },
    },
    {
      id: 'full-demo-lst-10',
      vendorId: 'full-demo-vnd-hybrid',
      vendorName: 'Kora Hybrid Tech Hub (Demo)',
      title: 'Nintendo Switch OLED (Pre-order Demo)',
      brand: 'Nintendo',
      model: 'Switch OLED',
      category: 'gaming',
      subcategory: 'handhelds',
      price: 445_000,
      availabilityType: 'preorder',
      conditionType: 'brand_new',
      storage: '64GB',
      color: 'Neon Red/Blue',
      sourcingCountry: 'Nigeria',
      estMinDays: 3,
      estMaxDays: 6,
      attrs: { storage: '64GB', display: '7-inch OLED' },
    },
    // Cameras (2)
    {
      id: 'full-demo-lst-11',
      vendorId: 'full-demo-vnd-preorder',
      vendorName: 'GlobalSource Direct (Demo)',
      title: 'Sony A6400 w/ 16-50mm Kit Lens (Pre-order Demo)',
      brand: 'Sony',
      model: 'Alpha a6400',
      category: 'cameras',
      subcategory: 'mirrorless',
      price: 1_080_000,
      availabilityType: 'preorder',
      conditionType: 'open_box',
      color: 'Black',
      sourcingCountry: 'United States',
      estMinDays: 10,
      estMaxDays: 18,
      attrs: { lensMount: 'Sony E-mount', lensIncluded: '16-50mm f/3.5-5.6 OSS', shutterCountNote: 'Not independently verified' },
    },
    {
      id: 'full-demo-lst-12',
      vendorId: 'full-demo-vnd-ready',
      vendorName: 'Lekki Ready Gadgets (Demo)',
      title: 'Canon EOS R50 Body Ready (Demo)',
      brand: 'Canon',
      model: 'EOS R50',
      category: 'cameras',
      subcategory: 'mirrorless',
      price: 920_000,
      availabilityType: 'ready_stock',
      conditionType: 'used_grade_a',
      color: 'Black',
      attrs: { sensor: '24.2MP APS-C', lensMount: 'Canon RF-S', shutterCountNote: 'Not independently verified' },
    },
    // Tablets & Accessories (4)
    {
      id: 'full-demo-lst-13',
      vendorId: 'full-demo-vnd-ready',
      vendorName: 'Lekki Ready Gadgets (Demo)',
      title: 'iPad 10th Gen 64GB Wi-Fi Ready (Demo)',
      brand: 'Apple',
      model: 'iPad 10th Gen',
      category: 'tablets',
      subcategory: 'ipads',
      price: 495_000,
      availabilityType: 'ready_stock',
      conditionType: 'open_box',
      storage: '64GB',
      color: 'Blue',
      attrs: { connectivity: 'Wi-Fi', storage: '64GB', screenSize: '10.9"' },
    },
    {
      id: 'full-demo-lst-14',
      vendorId: 'full-demo-vnd-preorder',
      vendorName: 'GlobalSource Direct (Demo)',
      title: 'Samsung Galaxy Tab S9 128GB (Pre-order Demo)',
      brand: 'Samsung',
      model: 'Galaxy Tab S9',
      category: 'tablets',
      subcategory: 'android_tablets',
      price: 960_000,
      availabilityType: 'preorder',
      conditionType: 'brand_new',
      storage: '128GB',
      color: 'Graphite',
      sourcingCountry: 'United States',
      estMinDays: 10,
      estMaxDays: 16,
      attrs: { connectivity: 'Wi-Fi', storage: '128GB', sPenIncluded: true },
    },
    {
      id: 'full-demo-lst-15',
      vendorId: 'full-demo-vnd-hybrid',
      vendorName: 'Kora Hybrid Tech Hub (Demo)',
      title: 'AirPods Pro (2nd Gen USB-C) Ready (Demo)',
      brand: 'Apple',
      model: 'AirPods Pro 2',
      category: 'accessories',
      subcategory: 'audio',
      price: 295_000,
      availabilityType: 'ready_stock',
      conditionType: 'brand_new',
      color: 'White',
      attrs: { chargingCase: 'USB-C MagSafe', anc: true },
    },
    {
      id: 'full-demo-lst-16',
      vendorId: 'full-demo-vnd-hybrid',
      vendorName: 'Kora Hybrid Tech Hub (Demo)',
      title: 'Apple Watch Series 9 45mm (Pre-order Demo)',
      brand: 'Apple',
      model: 'Watch Series 9',
      category: 'accessories',
      subcategory: 'smartwatches',
      price: 530_000,
      availabilityType: 'preorder',
      conditionType: 'brand_new',
      color: 'Midnight Aluminum',
      sourcingCountry: 'Nigeria',
      estMinDays: 4,
      estMaxDays: 7,
      attrs: { caseSize: '45mm', connectivity: 'GPS' },
    },
  ];

  for (const g of GADGETS) {
    const isPre = g.availabilityType === 'preorder';
    const preorderMeta = isPre
      ? {
          sourcingCountry: g.sourcingCountry || 'United States',
          sourcingStatus: 'not_yet_ordered',
          estimatedDispatchDaysMin: Math.max(2, (g.estMinDays || 10) - 3),
          estimatedDispatchDaysMax: Math.max(4, (g.estMaxDays || 16) - 3),
          estimatedDeliveryDaysMin: g.estMinDays || 10,
          estimatedDeliveryDaysMax: g.estMaxDays || 16,
          photoKind: 'representative_model',
          conditionExpectation: g.conditionType === 'brand_new' ? 'Brand New Sealed' : 'Grade A Pre-owned',
          cancellationRules: 'Full refund review available if sourcing fails or customer rejects any mismatch alternative.',
          delayDisclosure: 'Up to 2 delay extensions permitted before mandatory UrPlug Operations escalation.',
        }
      : null;

    await db
      .insert(listingsTable)
      .values({
        id: g.id,
        vendorId: g.vendorId,
        title: g.title,
        brand: g.brand,
        category: g.category,
        subcategory: g.subcategory,
        priceNaira: g.price,
        cosmeticGrade: g.conditionType === 'brand_new' ? 'Brand New' : 'Grade A',
        conditionReport: {
          summary: 'Vendor-disclosed synthetic demo listing. No UrPlug lab inspection certificate attached.',
          inspectionClaimed: false,
        },
        listingStatus: 'active',
        availabilityType: g.availabilityType,
        conditionType: g.conditionType,
        categoryAttributesJson: g.attrs,
        preorderMetaJson: preorderMeta,
        stockQuantity: isPre ? 10 : 5,
        isSingleUnit: false,
        verifiedVendor: true,
        isDemo: true,
        environment: 'development',
        payload: {
          id: g.id,
          sellerId: g.vendorId,
          sellerName: g.vendorName,
          sellerState: 'Lagos State',
          sellerVerified: true,
          sellerRating: 4.8,
          title: g.title,
          brand: g.brand,
          model: g.model,
          category: g.category,
          subcategory: g.subcategory,
          price: g.price,
          color: g.color,
          storage: g.storage,
          cosmeticGrade: g.conditionType === 'brand_new' ? 'Brand New' : 'Grade A',
          status: 'Active',
          availabilityType: g.availabilityType,
          preorderMeta,
          stockQuantity: isPre ? 10 : 5,
          images: ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80'],
          warrantyDays: 30,
          isDemo: true,
        },
      })
      .onConflictDoNothing({ target: listingsTable.id });
  }

  // 4. Isolated Sample Mixed Parent Order + Delayed Pre-order (Original ETA preserved!)
  await db
    .insert(parentOrders)
    .values({
      id: 'full-demo-pord-mixed-01',
      parentOrderNumber: 'UR-FD-MIX-1001',
      buyerUid: 'full-demo-usr-buyer',
      idempotencyKey: 'full-demo-idem-mix-1001',
      subtotalAmount: 1_830_000,
      eligibleSubtotalNaira: 1_830_000,
      customerServiceFee: 1_200,
      actualDeliveryCost: 5_000,
      customerDeliveryCharge: 3_500,
      deliverySubsidy: 1_500,
      subsidyPayer: 'platform',
      deliveryQuote: 3_500,
      deliveryPaymentStatus: 'paid',
      totalAmount: 1_834_700,
      deliveryMethod: 'usedright_delivery',
      isDemo: true,
      environment: 'development',
      payload: {
        id: 'full-demo-pord-mixed-01',
        parentOrderNumber: 'UR-FD-MIX-1001',
        paymentProviderRef: 'DEMO-REF-MIX-1001',
        paymentStatus: 'Paid (Demo Verified)',
        vendorCount: 1,
        shipmentCount: 2,
        isMixed: true,
        isDemo: true,
      },
    })
    .onConflictDoNothing({ target: parentOrders.id });

  // Shipment 1: Ready for Delivery
  await db
    .insert(fulfilmentGroups)
    .values({
      id: 'full-demo-fg-ready-01',
      parentOrderId: 'full-demo-pord-mixed-01',
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: 'full-demo-usr-buyer',
      shipmentNumber: 1,
      fulfillmentType: 'ready_stock',
      status: 'active',
      deliveryWindowLabel: '1–3 business days after vendor dispatch',
      subtotalNaira: 540_000,
      deliveryFeeShareNaira: 1_750,
      customerFeeShareNaira: 354,
      isDemo: true,
      environment: 'development',
    })
    .onConflictDoNothing({ target: fulfilmentGroups.id });

  await db
    .insert(ordersTable)
    .values({
      id: 'full-demo-ord-ready-01',
      orderNumber: 'UR-FD-RDY-1001',
      parentOrderId: 'full-demo-pord-mixed-01',
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: 'full-demo-usr-buyer',
      listingId: 'full-demo-lst-03',
      fulfillmentStatus: 'Vendor Accepted Order',
      paymentStatus: 'Paid (Demo Verified)',
      totalAmount: 542_104,
      itemPrice: 540_000,
      customerFee: 354,
      vendorFee: 1_800,
      deliveryFee: 1_750,
      fulfillmentType: 'ready_stock',
      fulfillmentGroupId: 'full-demo-fg-ready-01',
      isActionRequired: true,
      isDemo: true,
      environment: 'development',
      payload: {
        id: 'full-demo-ord-ready-01',
        orderNumber: 'UR-FD-RDY-1001',
        parentOrderNumber: 'UR-FD-MIX-1001',
        vendorId: 'full-demo-vnd-hybrid',
        vendorName: 'Kora Hybrid Tech Hub (Demo)',
        buyerId: 'full-demo-usr-buyer',
        buyerName: 'Chidi Demo Buyer',
        buyerEmail: 'demo.buyer@usedright.demo',
        buyerPhone: '+2348031110004',
        fulfillmentType: 'ready_stock',
        fulfillmentStatus: 'Vendor Accepted Order',
        paymentStatus: 'Paid (Demo Verified)',
        totalAmount: 542_104,
        itemPrice: 540_000,
        deliveryFee: 1_750,
        isDemoTransaction: true,
        listing: { id: 'full-demo-lst-03', title: 'Samsung Galaxy S23 256GB Ready (Demo)', category: 'phones', availabilityType: 'ready_stock', sellerId: 'full-demo-vnd-hybrid', sellerName: 'Kora Hybrid Tech Hub (Demo)', price: 540_000, images: ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80'] },
        deliveryAddress: { fullName: 'Chidi Demo Buyer', phone: '+2348031110004', street: '14 Admiralty Way', city: 'Lekki Phase 1', state: 'Lagos State' },
        events: [{ title: 'Order placed & payment confirmed (Demo)', time: '09:00', done: true }],
        createdAt: daysAgo(1).toISOString(),
      },
    })
    .onConflictDoNothing({ target: ordersTable.id });

  // Shipment 2: Local Pre-order with 1 recorded delay preserving Original ETA
  const origEnd = daysFromNow(6);
  const revEnd = daysFromNow(10);
  await db
    .insert(fulfilmentGroups)
    .values({
      id: 'full-demo-fg-pre-01',
      parentOrderId: 'full-demo-pord-mixed-01',
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: 'full-demo-usr-buyer',
      shipmentNumber: 2,
      fulfillmentType: 'preorder',
      sourcingMode: 'local_nigeria',
      status: 'active',
      originalEstimatedDeliveryStart: daysFromNow(3),
      originalEstimatedDeliveryEnd: origEnd,
      estimatedDeliveryStart: daysFromNow(6),
      estimatedDeliveryEnd: revEnd,
      deliveryWindowLabel: 'Est. 4–7 days (local sourcing)',
      subtotalNaira: 1_290_000,
      deliveryFeeShareNaira: 1_750,
      customerFeeShareNaira: 846,
      isDemo: true,
      environment: 'development',
    })
    .onConflictDoNothing({ target: fulfilmentGroups.id });

  await db
    .insert(ordersTable)
    .values({
      id: 'full-demo-ord-pre-01',
      orderNumber: 'UR-FD-PRE-1002',
      parentOrderId: 'full-demo-pord-mixed-01',
      vendorId: 'full-demo-vnd-hybrid',
      buyerUid: 'full-demo-usr-buyer',
      listingId: 'full-demo-lst-04',
      fulfillmentStatus: 'Order placed',
      paymentStatus: 'Paid (Demo Verified)',
      totalAmount: 1_292_596,
      itemPrice: 1_290_000,
      customerFee: 846,
      vendorFee: 1_800,
      deliveryFee: 1_750,
      fulfillmentType: 'preorder',
      preorderStage: 'sourcing_ordered',
      sourcingMode: 'local_nigeria',
      preorderSourcingStatus: 'already_ordered_supplier',
      fulfillmentGroupId: 'full-demo-fg-pre-01',
      originalEstimatedDeliveryStart: daysFromNow(3),
      originalEstimatedDeliveryEnd: origEnd,
      estimatedDeliveryStart: daysFromNow(6),
      estimatedDeliveryEnd: revEnd,
      delayCount: 1,
      isActionRequired: true,
      preorderPolicyVersionAccepted: '2026.1-draft',
      isDemo: true,
      environment: 'development',
      payload: {
        id: 'full-demo-ord-pre-01',
        orderNumber: 'UR-FD-PRE-1002',
        parentOrderNumber: 'UR-FD-MIX-1001',
        vendorId: 'full-demo-vnd-hybrid',
        vendorName: 'Kora Hybrid Tech Hub (Demo)',
        buyerId: 'full-demo-usr-buyer',
        buyerName: 'Chidi Demo Buyer',
        buyerEmail: 'demo.buyer@usedright.demo',
        buyerPhone: '+2348031110004',
        fulfillmentType: 'preorder',
        preorderStage: 'sourcing_ordered',
        sourcingMode: 'local_nigeria',
        delayCount: 1,
        fulfillmentStatus: 'Order placed',
        paymentStatus: 'Paid (Demo Verified)',
        totalAmount: 1_292_596,
        itemPrice: 1_290_000,
        deliveryFee: 1_750,
        isDemoTransaction: true,
        listing: { id: 'full-demo-lst-04', title: 'Samsung Galaxy S24 Ultra 256GB (Pre-order Demo)', category: 'phones', availabilityType: 'preorder', sellerId: 'full-demo-vnd-hybrid', sellerName: 'Kora Hybrid Tech Hub (Demo)', price: 1_290_000, images: ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80'] },
        deliveryAddress: { fullName: 'Chidi Demo Buyer', phone: '+2348031110004', street: '14 Admiralty Way', city: 'Lekki Phase 1', state: 'Lagos State' },
        events: [{ title: 'Pre-order placed (Demo)', time: '09:00', done: true }],
        createdAt: daysAgo(2).toISOString(),
      },
    })
    .onConflictDoNothing({ target: ordersTable.id });

  await db
    .insert(preorderDelayRecords)
    .values({
      id: 'full-demo-dly-01',
      orderId: 'full-demo-ord-pre-01',
      vendorId: 'full-demo-vnd-hybrid',
      extensionNumber: 1,
      originalEstimatedDeliveryStart: daysFromNow(3),
      originalEstimatedDeliveryEnd: origEnd,
      previousEstimatedDeliveryStart: daysFromNow(3),
      previousEstimatedDeliveryEnd: origEnd,
      revisedEstimatedDeliveryStart: daysFromNow(6),
      revisedEstimatedDeliveryEnd: revEnd,
      reason: 'Distributor stock replenishment delay (Lagos warehouse).',
      customerMessage: 'Your Galaxy S24 Ultra allocation moved back by 4 days; original estimate preserved.',
      escalatedToAdmin: false,
      recordedByUid: 'full-demo-usr-hybrid-vnd',
      recordedByRole: 'vendor',
    })
    .onConflictDoNothing({ target: preorderDelayRecords.id });

  // Deterministic Vendor-Managed Delivery Profiles & State Rules (36 States + FCT)
  const demoDeliveryProfiles = [
    {
      id: 'full-demo-delprof-ready',
      vendorId: 'full-demo-vnd-ready',
      dispatchCountry: 'Nigeria',
      dispatchState: 'Lagos State',
      dispatchCityOrLga: 'Lekki Phase 1',
      localAreaKeywords: ['lekki', 'victoria island', 'ikoyi', 'ajah'],
      localDeliveryFeeNaira: 0,
      sameStateDeliveryFeeNaira: 0,
      defaultInterstateFeeNaira: 5500,
      localEtaMinDays: 1,
      localEtaMaxDays: 2,
      sameStateEtaMinDays: 1,
      sameStateEtaMaxDays: 2,
      interstateEtaMinDays: 3,
      interstateEtaMaxDays: 6,
      shippingClassSurchargesJson: {
        standard_gadget: 0,
        laptop_fragile: 1500,
        heavy_electronics: 3500,
      },
      rules: [
        { stateName: 'Lagos State', ruleType: 'free', feeNaira: 0, etaMinDays: 1, etaMaxDays: 2, notes: 'Free Lagos courier dispatch from Lekki Phase 1.' },
        { stateName: 'Abuja (FCT)', ruleType: 'custom', feeNaira: 5000, etaMinDays: 2, etaMaxDays: 4, notes: 'Air-cargo partner to Wuse / Garki.' },
        { stateName: 'Delta State', ruleType: 'custom', feeNaira: 6000, etaMinDays: 3, etaMaxDays: 5, notes: 'Doorstep courier to Warri & Asaba.' },
        { stateName: 'Oyo State', ruleType: 'custom', feeNaira: 3500, etaMinDays: 2, etaMaxDays: 3, notes: 'Next-window van dispatch to Ibadan.' },
        { stateName: 'Rivers State', ruleType: 'custom', feeNaira: 5500, etaMinDays: 3, etaMaxDays: 5, notes: 'Port Harcourt insured courier.' },
        { stateName: 'Kano State', ruleType: 'custom', feeNaira: 6500, etaMinDays: 4, etaMaxDays: 6, notes: 'Northern hub insured dispatch.' },
        { stateName: 'Borno State', ruleType: 'unavailable', feeNaira: null, etaMinDays: null, etaMaxDays: null, notes: 'Insured courier coverage currently unavailable for this state.' },
      ],
    },
    {
      id: 'full-demo-delprof-preorder',
      vendorId: 'full-demo-vnd-preorder',
      dispatchCountry: 'Nigeria',
      dispatchState: 'Lagos State',
      dispatchCityOrLga: 'Victoria Island',
      localAreaKeywords: ['victoria island', 'ikoyi', 'lekki'],
      localDeliveryFeeNaira: 2500,
      sameStateDeliveryFeeNaira: 3500,
      defaultInterstateFeeNaira: 7000,
      localEtaMinDays: 1,
      localEtaMaxDays: 2,
      sameStateEtaMinDays: 2,
      sameStateEtaMaxDays: 3,
      interstateEtaMinDays: 4,
      interstateEtaMaxDays: 7,
      shippingClassSurchargesJson: {
        standard_gadget: 0,
        laptop_fragile: 2000,
        heavy_electronics: 4500,
      },
      rules: [
        { stateName: 'Lagos State', ruleType: 'custom', feeNaira: 2500, etaMinDays: 1, etaMaxDays: 2, notes: 'VI partner hub dispatch after import clearance.' },
        { stateName: 'Abuja (FCT)', ruleType: 'custom', feeNaira: 5500, etaMinDays: 3, etaMaxDays: 5, notes: 'Direct air parcel post-clearance.' },
        { stateName: 'Oyo State', ruleType: 'custom', feeNaira: 4000, etaMinDays: 2, etaMaxDays: 4, notes: 'Ibadan bonded courier.' },
        { stateName: 'Rivers State', ruleType: 'custom', feeNaira: 6000, etaMinDays: 3, etaMaxDays: 6, notes: 'Port Harcourt insured courier.' },
      ],
    },
    {
      id: 'full-demo-delprof-hybrid',
      vendorId: 'full-demo-vnd-hybrid',
      dispatchCountry: 'Nigeria',
      dispatchState: 'Lagos State',
      dispatchCityOrLga: 'Ikeja GRA',
      localAreaKeywords: ['ikeja', 'maryland', 'yaba', 'surulere'],
      localDeliveryFeeNaira: 2000,
      sameStateDeliveryFeeNaira: 2800,
      defaultInterstateFeeNaira: 5500,
      localEtaMinDays: 1,
      localEtaMaxDays: 2,
      sameStateEtaMinDays: 1,
      sameStateEtaMaxDays: 3,
      interstateEtaMinDays: 3,
      interstateEtaMaxDays: 6,
      shippingClassSurchargesJson: {
        standard_gadget: 0,
        laptop_fragile: 1200,
        heavy_electronics: 3000,
      },
      rules: [
        { stateName: 'Lagos State', ruleType: 'custom', feeNaira: 2000, etaMinDays: 1, etaMaxDays: 2, notes: 'Same-day/next-day Ikeja dispatch.' },
        { stateName: 'Ogun State', ruleType: 'free', feeNaira: 0, etaMinDays: 2, etaMaxDays: 3, notes: 'Free corridor delivery to Mowe, Sango & Abeokuta.' },
        { stateName: 'Abuja (FCT)', ruleType: 'custom', feeNaira: 4500, etaMinDays: 2, etaMaxDays: 4, notes: 'Express Abuja dispatch.' },
        { stateName: 'Delta State', ruleType: 'custom', feeNaira: 5500, etaMinDays: 3, etaMaxDays: 5, notes: 'Warri / Asaba hub delivery.' },
        { stateName: 'Enugu State', ruleType: 'custom', feeNaira: 5000, etaMinDays: 3, etaMaxDays: 5, notes: 'Enugu urban courier.' },
      ],
    },
  ];

  for (const prof of demoDeliveryProfiles) {
    await db
      .insert(vendorDeliveryProfiles)
      .values({
        id: prof.id,
        vendorId: prof.vendorId,
        dispatchCountry: prof.dispatchCountry,
        dispatchState: prof.dispatchState,
        dispatchCityOrLga: prof.dispatchCityOrLga,
        localAreaKeywords: prof.localAreaKeywords,
        currency: 'NGN',
        localDeliveryFeeNaira: prof.localDeliveryFeeNaira,
        sameStateDeliveryFeeNaira: prof.sameStateDeliveryFeeNaira,
        defaultInterstateFeeNaira: prof.defaultInterstateFeeNaira,
        localEtaMinDays: prof.localEtaMinDays,
        localEtaMaxDays: prof.localEtaMaxDays,
        sameStateEtaMinDays: prof.sameStateEtaMinDays,
        sameStateEtaMaxDays: prof.sameStateEtaMaxDays,
        interstateEtaMinDays: prof.interstateEtaMinDays,
        interstateEtaMaxDays: prof.interstateEtaMaxDays,
        shippingClassSurchargesJson: prof.shippingClassSurchargesJson,
        profileVersion: 1,
        status: 'active',
        suspiciousPricingFlag: false,
        updatedByUid: 'full-demo-seed',
      })
      .onConflictDoNothing({ target: vendorDeliveryProfiles.vendorId });

    for (const r of prof.rules) {
      const slug = r.stateName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await db
        .insert(vendorDeliveryStateRules)
        .values({
          id: `full-demo-delrule-${prof.vendorId.replace('full-demo-vnd-', '')}-${slug}`,
          profileId: prof.id,
          vendorId: prof.vendorId,
          stateName: r.stateName,
          ruleType: r.ruleType,
          feeNaira: r.feeNaira,
          etaMinDays: r.etaMinDays,
          etaMaxDays: r.etaMaxDays,
          notes: r.notes,
        })
        .onConflictDoNothing({ target: [vendorDeliveryStateRules.profileId, vendorDeliveryStateRules.stateName] });
    }
  }

  // 5. Vendor Availability Settings, Presence & Same-Day Rules (Africa/Lagos)
  const demoWeeklyHours = {
    '0': { open: false, start: '10:00', end: '16:00' },
    '1': { open: true, start: '09:00', end: '19:00' },
    '2': { open: true, start: '09:00', end: '19:00' },
    '3': { open: true, start: '09:00', end: '19:00' },
    '4': { open: true, start: '09:00', end: '19:00' },
    '5': { open: true, start: '09:00', end: '19:00' },
    '6': { open: true, start: '10:00', end: '18:00' },
  };

  const demoAvailConfigs = [
    {
      vendorId: 'full-demo-vnd-ready',
      manualOverride: 'open', // Always open during synthetic demo preview
      expectedResponseLabel: 'Usually responds within 30 mins (Demo)',
      acceptReadyOrdersWhenClosed: true,
      acceptPreordersWhenClosed: false,
      online: true,
    },
    {
      vendorId: 'full-demo-vnd-preorder',
      manualOverride: 'auto',
      expectedResponseLabel: 'Usually responds within 2 hours (Demo)',
      acceptReadyOrdersWhenClosed: false,
      acceptPreordersWhenClosed: true,
      online: false,
    },
    {
      vendorId: 'full-demo-vnd-hybrid',
      manualOverride: 'open',
      expectedResponseLabel: 'Usually responds within 1 hour (Demo)',
      acceptReadyOrdersWhenClosed: true,
      acceptPreordersWhenClosed: true,
      online: true,
    },
  ];

  for (const cfg of demoAvailConfigs) {
    await db
      .insert(vendorAvailabilitySettings)
      .values({
        id: `full-demo-vas-${cfg.vendorId}`,
        vendorId: cfg.vendorId,
        timezone: 'Africa/Lagos',
        manualOverride: cfg.manualOverride,
        operatingHoursJson: demoWeeklyHours,
        holidayClosuresJson: [],
        acceptReadyOrdersWhenClosed: cfg.acceptReadyOrdersWhenClosed,
        acceptPreordersWhenClosed: cfg.acceptPreordersWhenClosed,
        expectedResponseLabel: cfg.expectedResponseLabel,
        acknowledgementWindowMinutes: 120,
        adminPaused: false,
        updatedByUid: 'full-demo-seed',
      })
      .onConflictDoNothing({ target: vendorAvailabilitySettings.vendorId });

    if (cfg.online) {
      await db
        .insert(vendorPresence)
        .values({
          id: `full-demo-vpr-${cfg.vendorId}`,
          vendorId: cfg.vendorId,
          lastHeartbeatAt: new Date(),
          activeSessionCount: 1,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: vendorPresence.vendorId,
          set: { lastHeartbeatAt: new Date(), updatedAt: new Date() },
        });
    }
  }

  const demoSameDayRules = [
    {
      id: 'full-demo-sdr-ready-lagos',
      vendorId: 'full-demo-vnd-ready',
      stateName: 'Lagos State',
      cityOrLgaPattern: 'Lekki, Ikeja, Victoria Island, Yaba, Surulere',
      enabled: true,
      feeNaira: 4000,
      cutoffHour: 14,
      cutoffMinute: 0,
      dispatchStartHour: 9,
      arrivalWindowLabel: 'Same day between 2:00 PM – 7:00 PM',
      operatingDaysJson: [1, 2, 3, 4, 5, 6],
      dailyCapacity: 10,
      restrictions: 'Ready-stock items only. Covered Lagos hubs.',
    },
    {
      id: 'full-demo-sdr-ready-ogun',
      vendorId: 'full-demo-vnd-ready',
      stateName: 'Ogun State',
      cityOrLgaPattern: 'Mowe, Sango, Ibafo',
      enabled: true,
      feeNaira: 5500,
      cutoffHour: 11,
      cutoffMinute: 0,
      dispatchStartHour: 9,
      arrivalWindowLabel: 'Same day between 3:00 PM – 8:00 PM',
      operatingDaysJson: [1, 2, 3, 4, 5, 6],
      dailyCapacity: 5,
      restrictions: 'Border corridor ready-stock only.',
    },
    {
      id: 'full-demo-sdr-hybrid-lagos',
      vendorId: 'full-demo-vnd-hybrid',
      stateName: 'Lagos State',
      cityOrLgaPattern: 'Ikeja, Ogba, Maryland, Lekki, VI',
      enabled: true,
      feeNaira: 3500,
      cutoffHour: 13,
      cutoffMinute: 0,
      dispatchStartHour: 9,
      arrivalWindowLabel: 'Same day between 2:00 PM – 6:30 PM',
      operatingDaysJson: [1, 2, 3, 4, 5, 6],
      dailyCapacity: 8,
      restrictions: 'Strictly ready-stock only. Pre-orders are excluded during sourcing.',
    },
  ];

  for (const sdr of demoSameDayRules) {
    await db
      .insert(vendorSameDayRules)
      .values(sdr)
      .onConflictDoNothing({ target: vendorSameDayRules.id });
  }

  console.log('Seeded 5 demo accounts, 3 vendor profiles, 3 vendor delivery profiles, availability/same-day configs, 16 gadgets, and mixed-checkout sample orders.');
  console.log('Demo password (non-production only):', DEMO_PASSWORD);
}

(isCleanup ? cleanup() : seed())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('full-demo seed script failed:', err);
    process.exit(1);
  });
