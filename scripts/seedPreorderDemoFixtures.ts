import 'dotenv/config';
import { eq, like } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  users as usersTable,
  vendors as vendorsTable,
  listings as listingsTable,
  orders as ordersTable,
  preorderMilestones as milestonesTable,
  promotionsCampaigns as campaignsTable,
  vendorApplications as vendorApplicationsTable,
  vendorSocialVerifications as socialTable,
} from '../src/db/schema.ts';

const isCleanup = process.argv.includes('--cleanup');
const isConfirmed = process.argv.includes('--confirm-demo-seed');
const appEnv = (process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase();

if (appEnv === 'production' || process.env.NODE_ENV === 'production') {
  console.error('REFUSED: scripts/seedPreorderDemoFixtures.ts must never run in production.');
  process.exit(1);
}

if (!isCleanup && !isConfirmed) {
  console.error(
    'REFUSED: Pass --confirm-demo-seed to insert isolated po-demo-* fixtures, or --cleanup to remove only po-demo-* fixtures.'
  );
  process.exit(1);
}

async function cleanup() {
  console.log('Cleaning up strictly po-demo-* preorder fixtures...');
  await db.delete(milestonesTable).where(like(milestonesTable.id, 'po-demo-%'));
  await db.delete(ordersTable).where(like(ordersTable.id, 'po-demo-%'));
  await db.delete(campaignsTable).where(like(campaignsTable.id, 'po-demo-%'));
  await db.delete(listingsTable).where(like(listingsTable.id, 'po-demo-%'));
  await db.delete(vendorApplicationsTable).where(like(vendorApplicationsTable.id, 'po-demo-%'));
  await db.delete(socialTable).where(like(socialTable.id, 'po-demo-%'));
  await db.delete(vendorsTable).where(like(vendorsTable.id, 'po-demo-%'));
  await db.delete(usersTable).where(like(usersTable.uid, 'po-demo-%'));
  console.log('Cleanup complete. All existing ledger/dead_letter/attachment rows untouched.');
}

async function seed() {
  console.log('Seeding isolated, idempotent po-demo-* preorder ecosystem fixtures...');
  const now = new Date();
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000);

  // 0. Synthetic demo user accounts for FK integrity (never usable with real creds)
  const demoUsers = [
    { uid: 'po-demo-owner-ready', email: 'po-demo-ready@example.invalid', name: 'Lekki Ready Owner (Demo)', role: 'seller_approved', state: 'Lagos State', isDemo: true, environment: 'development' },
    { uid: 'po-demo-owner-preorder', email: 'po-demo-preorder@example.invalid', name: 'Shenzhen Direct Owner (Demo)', role: 'seller_approved', state: 'Lagos State', isDemo: true, environment: 'development' },
    { uid: 'po-demo-owner-hybrid', email: 'po-demo-hybrid@example.invalid', name: 'Ikeja Hybrid Owner (Demo)', role: 'seller_approved', state: 'Lagos State', isDemo: true, environment: 'development' },
    { uid: 'po-demo-buyer-001', email: 'po-demo-buyer@example.invalid', name: 'Demo Preorder Buyer', role: 'buyer', state: 'Lagos State', isDemo: true, environment: 'development' },
  ];
  for (const u of demoUsers) {
    await db.insert(usersTable).values(u).onConflictDoNothing({ target: usersTable.uid });
  }

  // 1. Three distinct demo vendor profiles (Ready, Pre-order Only / Overseas, Hybrid)
  const demoVendors = [
    {
      id: 'po-demo-vendor-ready',
      vendorNumber: 'UP-PODEMO-001',
      ownerUid: 'po-demo-owner-ready',
      name: 'Lekki Ready Tech (Demo)',
      city: 'Lekki Phase 1',
      state: 'Lagos State',
      verificationStatus: 'Approved',
      identityStatus: 'Verified',
      socialVerificationStatus: 'Verified',
      cacNumber: 'SYNTH-RC-PODEMO-001',
      cacStatus: 'approved',
      operatingModel: 'available_for_delivery',
      country: 'Nigeria',
      jurisdictionType: 'local_nigeria',
      preorderEnabled: false,
      preorderMaxExposureNaira: 0,
      sourcingRegions: [] as string[],
      nigerianPartnerName: null,
      isDemo: true,
      environment: 'development',
      payload: {
        id: 'po-demo-vendor-ready',
        vendorNumber: 'UP-PODEMO-001',
        name: 'Lekki Ready Tech (Demo)',
        state: 'Lagos State',
        city: 'Lekki Phase 1',
        verificationBadge: true,
        rating: 4.8,
        completedOrders: 19,
        description: 'Demo Ready-for-Delivery local Lagos gadget store.',
        warrantyPolicy: '30-Day Returns + 3-Month Demo Warranty',
        deliveryPolicy: 'Same-day Lagos dispatch.',
        operatingModel: 'available_for_delivery',
        country: 'Nigeria',
        preorderEnabled: false,
        logo: 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=256&auto=format&fit=crop&q=80',
        banner: 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=1200&auto=format&fit=crop&q=80',
        isDemo: true,
      },
    },
    {
      id: 'po-demo-vendor-preorder',
      vendorNumber: 'UP-PODEMO-002',
      ownerUid: 'po-demo-owner-preorder',
      name: 'Shenzhen Direct Import (Demo)',
      city: 'Victoria Island',
      state: 'Lagos State',
      verificationStatus: 'Approved',
      identityStatus: 'Verified',
      socialVerificationStatus: 'Verified',
      cacNumber: 'SYNTH-RC-PODEMO-002',
      cacStatus: 'approved',
      operatingModel: 'preorder_only',
      country: 'China',
      jurisdictionType: 'international',
      preorderEnabled: true,
      preorderApprovedAt: now,
      preorderApprovedByUid: 'admin-demo-seed',
      preorderMaxExposureNaira: 15000000,
      sourcingRegions: ['Shenzhen', 'Hong Kong', 'Dubai'],
      nigerianPartnerName: 'VI Clearing Partners Ltd (Synthetic Demo)',
      isDemo: true,
      environment: 'development',
      payload: {
        id: 'po-demo-vendor-preorder',
        vendorNumber: 'UP-PODEMO-002',
        name: 'Shenzhen Direct Import (Demo)',
        state: 'Lagos State',
        city: 'Victoria Island',
        verificationBadge: true,
        rating: 4.7,
        completedOrders: 12,
        description: 'Demo Pre-order / Sourcing vendor operating between Shenzhen and Lagos with mandatory Nigerian CAC.',
        warrantyPolicy: '30-Day Returns + 6-Month Hardware Warranty',
        deliveryPolicy: 'International sourcing: 10–18 business days to Lagos hub.',
        operatingModel: 'preorder_only',
        country: 'China',
        preorderEnabled: true,
        sourcingRegions: ['Shenzhen', 'Hong Kong', 'Dubai'],
        logo: 'https://images.unsplash.com/photo-1494412574643-ff11b0a5c1c3?w=256&auto=format&fit=crop&q=80',
        banner: 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=1200&auto=format&fit=crop&q=80',
        isDemo: true,
      },
    },
    {
      id: 'po-demo-vendor-hybrid',
      vendorNumber: 'UP-PODEMO-003',
      ownerUid: 'po-demo-owner-hybrid',
      name: 'Ikeja Hybrid Plug (Demo)',
      city: 'Ikeja GRA',
      state: 'Lagos State',
      verificationStatus: 'Approved',
      identityStatus: 'Verified',
      socialVerificationStatus: 'Verified',
      cacNumber: 'SYNTH-BN-PODEMO-003',
      cacStatus: 'approved',
      operatingModel: 'hybrid',
      country: 'Nigeria',
      jurisdictionType: 'local_nigeria',
      preorderEnabled: true,
      preorderApprovedAt: now,
      preorderApprovedByUid: 'admin-demo-seed',
      preorderMaxExposureNaira: 10000000,
      sourcingRegions: ['Dubai', 'London', 'Houston'],
      nigerianPartnerName: null,
      requestedOperatingModel: 'hybrid',
      operatingModelRequestStatus: 'pending',
      operatingModelRequestNotes: 'Synthetic pending expansion request for higher exposure cap review.',
      isDemo: true,
      environment: 'development',
      payload: {
        id: 'po-demo-vendor-hybrid',
        vendorNumber: 'UP-PODEMO-003',
        name: 'Ikeja Hybrid Plug (Demo)',
        state: 'Lagos State',
        city: 'Ikeja GRA',
        verificationBadge: true,
        rating: 4.9,
        completedOrders: 27,
        description: 'Demo Hybrid vendor offering both Ready-for-Delivery stock and overseas Pre-order sourcing.',
        warrantyPolicy: '30-Day Returns + 6-Month Vendor Warranty',
        deliveryPolicy: 'Same-day ready-stock pickup/delivery; 7–14 days for pre-orders.',
        operatingModel: 'hybrid',
        country: 'Nigeria',
        preorderEnabled: true,
        sourcingRegions: ['Dubai', 'London', 'Houston'],
        logo: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=256&auto=format&fit=crop&q=80',
        banner: 'https://images.unsplash.com/photo-1531297484001-80022131f5a1?w=1200&auto=format&fit=crop&q=80',
        isDemo: true,
      },
    },
  ];

  for (const v of demoVendors) {
    await db.insert(vendorsTable).values(v).onConflictDoNothing({ target: vendorsTable.id });
  }

  // Private onboarding applications (with synthetic private Instagram handles — NEVER on storefront!)
  const demoApps = [
    {
      id: 'po-demo-app-preorder',
      userUid: 'po-demo-owner-preorder',
      vendorId: 'po-demo-vendor-preorder',
      registeredBusinessName: 'Shenzhen Direct Import Demo Ltd',
      storeName: 'Shenzhen Direct Import (Demo)',
      cacType: 'RC',
      cacNumber: 'SYNTH-RC-PODEMO-002',
      businessCity: 'Victoria Island',
      businessState: 'Lagos State',
      applicantLegalName: 'Synthetic Demo Representative',
      applicantPosition: 'Director',
      businessEmail: 'po-demo-preorder@example.invalid',
      businessPhone: '+2348000000002',
      authorityConfirmed: true,
      operatingModel: 'preorder_only',
      country: 'China',
      sourcingRegions: ['Shenzhen', 'Hong Kong', 'Dubai'],
      nigerianPartnerName: 'VI Clearing Partners Ltd (Synthetic Demo)',
      internalInstagramPrimary: '@po_demo_private_ig_one',
      internalInstagramSecondary: '@po_demo_private_ig_two',
      socialLinks: [],
      status: 'approved',
      isDemo: true,
      environment: 'development',
    },
  ];
  for (const app of demoApps) {
    await db.insert(vendorApplicationsTable).values(app as any).onConflictDoNothing({ target: vendorApplicationsTable.id });
  }

  // 2. Eight realistic listings across Ready, Pre-order Only, and Hybrid
  const baseImg = 'https://images.unsplash.com/photo-1592750475338-74b7b21085ab?w=800&auto=format&fit=crop&q=80';
  const androidImg = 'https://images.unsplash.com/photo-1610945265064-0e34e5519bbf?w=800&auto=format&fit=crop&q=80';
  const laptopImg = 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80';
  const consoleImg = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=800&auto=format&fit=crop&q=80';
  const cameraImg = 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&auto=format&fit=crop&q=80';

  const demoListings = [
    {
      id: 'po-demo-lst-po-iphone',
      vendorId: 'po-demo-vendor-preorder',
      title: 'iPhone 16 Pro Max 256GB — Natural Titanium (Pre-order)',
      category: 'phones',
      brand: 'Apple',
      priceNaira: 1680000,
      stockQuantity: 5,
      cosmeticGrade: 'A+',
      availabilityType: 'preorder',
      conditionType: 'new',
      image: baseImg,
      preorderMeta: {
        sourcingCountry: 'Shenzhen / Dubai',
        sourcingStatus: 'not_yet_ordered',
        estimatedDeliveryDaysMin: 10,
        estimatedDeliveryDaysMax: 16,
        photoKind: 'representative_model',
        conditionExpectation: 'Brand new sealed international unit; actual QC photos before domestic dispatch.',
        cancellationRules: 'Eligible for full refund if sourcing fails or exceeds 2 documented vendor extensions.',
        delayDisclosure: 'Air freight and Nigerian customs clearance may add 2–5 business days during peak periods.',
        policyVersion: 'preorder-policy-2026.1',
      },
    },
    {
      id: 'po-demo-lst-po-android',
      vendorId: 'po-demo-vendor-preorder',
      title: 'Samsung Galaxy S25 Ultra 512GB — Titanium Grey (Pre-order)',
      category: 'phones',
      brand: 'Samsung',
      priceNaira: 1520000,
      stockQuantity: 4,
      cosmeticGrade: 'A+',
      availabilityType: 'preorder',
      conditionType: 'new',
      color: 'Titanium Grey',
      storage: '512GB',
      image: androidImg,
      preorderMeta: {
        sourcingCountry: 'Dubai',
        sourcingStatus: 'already_ordered_supplier',
        estimatedDeliveryDaysMin: 8,
        estimatedDeliveryDaysMax: 14,
        photoKind: 'representative_model',
        conditionExpectation: 'Factory-sealed Global Dual-SIM/eSIM unit; actual IMEI/serial captured at Lagos QC.',
        cancellationRules: 'Eligible for full refund if sourcing fails or exceeds 2 documented vendor extensions.',
        delayDisclosure: 'Flight schedule and customs inspection may extend the delivery estimate.',
        policyVersion: 'preorder-policy-2026.1',
      },
    },
    {
      id: 'po-demo-lst-po-laptop',
      vendorId: 'po-demo-vendor-preorder',
      title: 'MacBook Pro 14" M4 Pro 24GB/512GB (Pre-order)',
      category: 'laptops',
      brand: 'Apple',
      priceNaira: 2950000,
      stockQuantity: 3,
      cosmeticGrade: 'A+',
      availabilityType: 'preorder',
      conditionType: 'new',
      color: 'Space Black',
      storage: '512GB',
      image: laptopImg,
      preorderMeta: {
        sourcingCountry: 'Hong Kong',
        sourcingStatus: 'in_supplier_preparation',
        estimatedDeliveryDaysMin: 12,
        estimatedDeliveryDaysMax: 18,
        photoKind: 'representative_model',
        conditionExpectation: 'Brand new sealed Apple Silicon workstation; 6-month hardware warranty disclosed.',
        cancellationRules: 'Full refund if sourcing fails; standard 30-day return policy applies after delivery.',
        delayDisclosure: 'International air cargo and port clearance can occasionally delay arrival.',
        policyVersion: 'preorder-policy-2026.1',
      },
    },
    {
      id: 'po-demo-lst-po-ps5',
      vendorId: 'po-demo-vendor-hybrid',
      title: 'PlayStation 5 Pro 2TB Digital Edition (Pre-order)',
      category: 'gaming',
      brand: 'Sony',
      priceNaira: 1180000,
      stockQuantity: 4,
      cosmeticGrade: 'A+',
      availabilityType: 'preorder',
      conditionType: 'new',
      color: 'White',
      storage: '2TB',
      image: consoleImg,
      preorderMeta: {
        sourcingCountry: 'London',
        sourcingStatus: 'in_international_transit',
        estimatedDeliveryDaysMin: 9,
        estimatedDeliveryDaysMax: 15,
        photoKind: 'supplier_reference',
        conditionExpectation: 'Brand new UK retail box with official DualSense controller; tested upon Lagos arrival.',
        cancellationRules: 'Eligible for refund before dispatch if sourcing fails or exceeds max extensions.',
        delayDisclosure: 'Transit and customs clearance timelines are estimates, not guaranteed arrival dates.',
        policyVersion: 'preorder-policy-2026.1',
      },
    },
    {
      id: 'po-demo-lst-po-camera',
      vendorId: 'po-demo-vendor-hybrid',
      title: 'Sony Alpha A7 IV Mirrorless Body (Pre-order)',
      category: 'cameras',
      brand: 'Sony',
      priceNaira: 3100000,
      stockQuantity: 2,
      cosmeticGrade: 'A+',
      availabilityType: 'preorder',
      conditionType: 'new',
      color: 'Black',
      storage: '',
      image: cameraImg,
      preorderMeta: {
        sourcingCountry: 'Dubai',
        sourcingStatus: 'not_yet_ordered',
        estimatedDeliveryDaysMin: 10,
        estimatedDeliveryDaysMax: 16,
        photoKind: 'representative_model',
        conditionExpectation: 'Brand new mirrorless camera body only (lens sold separately); serial captured before dispatch.',
        cancellationRules: 'Full refund if supplier allocation fails; 24-hour inspection window after delivery.',
        delayDisclosure: 'Customs clearance and air freight capacity may extend estimated delivery dates.',
        policyVersion: 'preorder-policy-2026.1',
      },
    },
    {
      id: 'po-demo-lst-rs-phone',
      vendorId: 'po-demo-vendor-ready',
      title: 'iPhone 15 Pro 256GB — Blue Titanium (Ready Stock)',
      category: 'phones',
      brand: 'Apple',
      priceNaira: 1190000,
      stockQuantity: 3,
      cosmeticGrade: 'A',
      availabilityType: 'ready_stock',
      conditionType: 'pre_owned',
      image: baseImg,
    },
    {
      id: 'po-demo-lst-rs-laptop',
      vendorId: 'po-demo-vendor-ready',
      title: 'Dell XPS 13 9320 i7 16GB/512GB (Ready Stock)',
      category: 'laptops',
      brand: 'Dell',
      priceNaira: 980000,
      stockQuantity: 2,
      cosmeticGrade: 'A',
      availabilityType: 'ready_stock',
      conditionType: 'pre_owned',
      color: 'Platinum Silver',
      storage: '512GB',
      image: laptopImg,
    },
    {
      id: 'po-demo-lst-hybrid-rs',
      vendorId: 'po-demo-vendor-hybrid',
      title: 'iPhone 14 Pro Max 256GB — Space Black (Ready Stock)',
      category: 'phones',
      brand: 'Apple',
      priceNaira: 960000,
      stockQuantity: 4,
      cosmeticGrade: 'A',
      availabilityType: 'ready_stock',
      conditionType: 'pre_owned',
      image: baseImg,
    },
  ];

  for (const l of demoListings) {
    const vendor = demoVendors.find((v) => v.id === l.vendorId)!;
    await db
      .insert(listingsTable)
      .values({
        id: l.id,
        vendorId: l.vendorId,
        title: l.title,
        category: l.category,
        brand: l.brand,
        priceNaira: l.priceNaira,
        stockQuantity: l.stockQuantity,
        isSingleUnit: false,
        cosmeticGrade: l.cosmeticGrade,
        verifiedVendor: true,
        originVerified: true,
        availabilityType: l.availabilityType,
        conditionType: l.conditionType,
        listingStatus: 'active',
        preorderMetaJson: (l as any).preorderMeta || null,
        conditionReport: {
          cosmeticGrade: l.cosmeticGrade,
          functionalStatus: 'Fully Functional',
        },
        isDemo: true,
        environment: 'development',
        payload: {
          id: l.id,
          sellerId: l.vendorId,
          sellerName: vendor.name,
          sellerVerified: true,
          sellerRating: 4.8,
          sellerState: vendor.state,
          title: l.title,
          category: l.category,
          brand: l.brand,
          model: l.title,
          color: (l as any).color || 'Titanium',
          storage: (l as any).storage !== undefined ? (l as any).storage : '256GB',
          price: l.priceNaira,
          stockQuantity: l.stockQuantity,
          totalStock: l.stockQuantity,
          status: 'Active',
          cosmeticGrade: l.cosmeticGrade,
          availabilityType: l.availabilityType,
          conditionType: l.conditionType,
          preorderMeta: (l as any).preorderMeta || undefined,
          images: [l.image],
          isDemo: true,
        },
      })
      .onConflictDoNothing({ target: listingsTable.id });
  }

  // 3. Complete 14-state synthetic pre-order order fixtures (all marked isDemo: true)
  const demoOrders = [
    { id: 'po-demo-ord-placed', num: 'UP-PODEMO-1001', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-iphone', price: 1680000, fStatus: 'Order placed', pStatus: 'Paid', stage: 'preorder_placed', sStatus: 'pending', delays: 0, dispute: false, estStart: 10, estEnd: 16, note: 'New synthetic pre-order awaiting vendor confirmation.' },
    { id: 'po-demo-ord-sourcing', num: 'UP-PODEMO-1002', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-android', price: 1520000, fStatus: 'Seller preparing device', pStatus: 'Paid', stage: 'sourcing_ordered', sStatus: 'ordered', delays: 0, dispute: false, estStart: 8, estEnd: 14, note: 'Sourcing initiated with overseas supplier.' },
    { id: 'po-demo-ord-confirmed', num: 'UP-PODEMO-1003', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-iphone', price: 1680000, fStatus: 'Seller preparing device', pStatus: 'Paid', stage: 'supplier_processing', sStatus: 'confirmed', delays: 0, dispute: false, estStart: 8, estEnd: 13, note: 'Supplier confirmed allocation and export packing.' },
    { id: 'po-demo-ord-dispatched', num: 'UP-PODEMO-1004', vendorId: 'po-demo-vendor-hybrid', listingId: 'po-demo-lst-po-ps5', price: 1180000, fStatus: 'Dispatched', pStatus: 'Paid', stage: 'dispatched_to_customer', sStatus: 'dispatched', delays: 0, dispute: false, estStart: 1, estEnd: 2, note: 'Dispatched locally in Lagos with one-time delivery PIN.' },
    { id: 'po-demo-ord-transit', num: 'UP-PODEMO-1005', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-laptop', price: 2950000, fStatus: 'In transit', pStatus: 'Paid', stage: 'international_transit', sStatus: 'in_transit', delays: 0, dispute: false, estStart: 5, estEnd: 9, note: 'Air freight shipment departed sourcing hub for Lagos.' },
    { id: 'po-demo-ord-arrived', num: 'UP-PODEMO-1006', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-laptop', price: 2950000, fStatus: 'Seller preparing device', pStatus: 'Paid', stage: 'arrived_nigeria_hub', sStatus: 'arrived', delays: 0, dispute: false, estStart: 1, estEnd: 3, note: 'Arrived Nigeria hub, awaiting final QC and real unit photos.' },
    { id: 'po-demo-ord-delayed', num: 'UP-PODEMO-1007', vendorId: 'po-demo-vendor-hybrid', listingId: 'po-demo-lst-po-ps5', price: 1180000, fStatus: 'Seller preparing device', pStatus: 'Paid', stage: 'customs_clearance', sStatus: 'delayed', delays: 1, dispute: false, estStart: 4, estEnd: 8, note: 'Delay #1 reported: customs inspection backlog in Lagos.' },
    { id: 'po-demo-ord-extended', num: 'UP-PODEMO-1008', vendorId: 'po-demo-vendor-hybrid', listingId: 'po-demo-lst-po-camera', price: 3100000, fStatus: 'Seller preparing device', pStatus: 'Paid', stage: 'customs_clearance', sStatus: 'delayed', delays: 2, dispute: false, estStart: 10, estEnd: 16, note: 'Extended estimate (delay #2 max reached — admin review eligible).' },
    { id: 'po-demo-ord-failed', num: 'UP-PODEMO-1009', vendorId: 'po-demo-vendor-hybrid', listingId: 'po-demo-lst-po-camera', price: 3100000, fStatus: 'Cancelled', pStatus: 'Refunded', stage: 'sourcing_failed', sStatus: 'failed', delays: 1, dispute: false, estStart: 0, estEnd: 0, note: 'Supplier stock exhausted — simulated full refund issued.' },
    { id: 'po-demo-ord-cancelled', num: 'UP-PODEMO-1010', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-android', price: 1520000, fStatus: 'Cancelled', pStatus: 'Refunded', stage: 'preorder_placed', sStatus: 'cancelled', delays: 0, dispute: false, estStart: 0, estEnd: 0, note: 'Customer cancelled prior to supplier ordering.' },
    { id: 'po-demo-ord-refund-req', num: 'UP-PODEMO-1011', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-laptop', price: 2950000, fStatus: 'Refund requested', pStatus: 'Paid', stage: 'customs_clearance', sStatus: 'delayed', delays: 2, dispute: false, estStart: 7, estEnd: 12, note: 'Refund requested after second delivery extension.' },
    { id: 'po-demo-ord-disputed', num: 'UP-PODEMO-1012', vendorId: 'po-demo-vendor-preorder', listingId: 'po-demo-lst-po-iphone', price: 1680000, fStatus: 'Disputed', pStatus: 'Paid', stage: 'vendor_inspection_qc', sStatus: 'arrived', delays: 1, dispute: true, estStart: 2, estEnd: 5, note: 'Dispute opened during inspection review — payout paused.' },
    { id: 'po-demo-ord-delivered', num: 'UP-PODEMO-1013', vendorId: 'po-demo-vendor-hybrid', listingId: 'po-demo-lst-po-ps5', price: 1180000, fStatus: 'Delivered', pStatus: 'Paid', stage: 'delivered_inspection_started', sStatus: 'delivered', delays: 0, dispute: false, estStart: 0, estEnd: 1, note: 'Delivered with PIN verified; 24-hour inspection window active.' },
    { id: 'po-demo-ord-completed', num: 'UP-PODEMO-1014', vendorId: 'po-demo-vendor-hybrid', listingId: 'po-demo-lst-po-ps5', price: 1180000, fStatus: 'Completed', pStatus: 'Released', stage: 'completed', sStatus: 'delivered', delays: 0, dispute: false, estStart: 0, estEnd: 0, note: 'Inspection window completed without dispute; simulated settlement released.' },
  ];

  for (const o of demoOrders) {
    const listing = demoListings.find((l) => l.id === o.listingId)!;
    const vendor = demoVendors.find((v) => v.id === o.vendorId)!;
    await db
      .insert(ordersTable)
      .values({
        id: o.id,
        orderNumber: o.num,
        vendorId: o.vendorId,
        buyerUid: 'po-demo-buyer-001',
        listingId: o.listingId,
        fulfillmentStatus: o.fStatus,
        paymentStatus: o.pStatus,
        totalAmount: o.price + 1200 + 3500,
        itemPrice: o.price,
        customerFee: 1200,
        vendorFee: 1800,
        deliveryFee: 3500,
        disputePaused: o.dispute,
        fulfillmentType: 'preorder',
        preorderStage: o.stage,
        preorderSourcingStatus: o.sStatus,
        estimatedDeliveryStart: daysFromNow(o.estStart),
        estimatedDeliveryEnd: daysFromNow(o.estEnd),
        delayCount: o.delays,
        preorderPolicyVersionAccepted: 'preorder-policy-2026.1',
        feeConfigVersion: '2026.4',
        isDemo: true,
        environment: 'development',
        payload: {
          id: o.id,
          orderNumber: o.num,
          buyerName: 'Demo Preorder Buyer',
          listing: { id: listing.id, sellerId: vendor.id, sellerName: vendor.name, title: listing.title, availabilityType: 'preorder' },
          deliveryAddress: { city: 'Ikeja', state: 'Lagos State' },
          fulfillmentStatus: o.fStatus,
          paymentStatus: o.pStatus,
          fulfillmentType: 'preorder',
          preorderStage: o.stage,
          delayCount: o.delays,
          isDemo: true,
        },
      })
      .onConflictDoNothing({ target: ordersTable.id });

    await db
      .insert(milestonesTable)
      .values({
        id: `${o.id}-ms-1`,
        orderId: o.id,
        vendorId: o.vendorId,
        stage: o.stage,
        status: o.delays > 0 ? 'delayed' : o.stage === 'sourcing_failed' ? 'failed' : 'completed',
        actorUid: vendor.ownerUid,
        actorRole: 'vendor',
        customerMessage: o.note,
      })
      .onConflictDoNothing({ target: milestonesTable.id });
  }

  // 4. Nine campaign fixtures covering discount, combo, free delivery, expired, paused, max-uses-reached
  const demoCampaigns = [
    { id: 'po-demo-camp-pct', vendorId: 'po-demo-vendor-preorder', title: 'Pre-order 5% Early Bird (Demo)', campaignType: 'product_discount', discountType: 'percentage', discountValue: 5, status: 'active', promoCode: 'POEARLY5', maxUses: 50, usesCount: 4, eligibleListingIds: ['po-demo-lst-po-iphone'], comboItems: [] },
    { id: 'po-demo-camp-fixed', vendorId: 'po-demo-vendor-preorder', title: '₦50k Off Laptop Sourcing (Demo)', campaignType: 'product_discount', discountType: 'fixed', discountValue: 50000, status: 'active', promoCode: 'POMAC50K', maxUses: 20, usesCount: 2, eligibleListingIds: ['po-demo-lst-po-laptop'], comboItems: [] },
    { id: 'po-demo-camp-combo', vendorId: 'po-demo-vendor-preorder', title: 'Pre-order Phone + Laptop Combo (Demo)', campaignType: 'combo_deal', discountType: 'fixed', discountValue: 100000, status: 'active', promoCode: 'POCOMBO', maxUses: 15, usesCount: 1, eligibleListingIds: ['po-demo-lst-po-iphone', 'po-demo-lst-po-laptop'], comboItems: [{ listingId: 'po-demo-lst-po-iphone', quantity: 1 }, { listingId: 'po-demo-lst-po-laptop', quantity: 1 }] },
    { id: 'po-demo-camp-freedel', vendorId: 'po-demo-vendor-hybrid', title: 'Free Local Delivery on Ready Stock (Demo)', campaignType: 'free_delivery', discountType: 'free_delivery', discountValue: 0, status: 'active', promoCode: 'READYFREE', maxUses: 100, usesCount: 8, eligibleListingIds: ['po-demo-lst-hybrid-rs'], comboItems: [] },
    { id: 'po-demo-camp-discdel', vendorId: 'po-demo-vendor-hybrid', title: '₦2k Off Pre-order Delivery (Demo)', campaignType: 'discounted_delivery', discountType: 'fixed', discountValue: 2000, status: 'active', promoCode: 'PODEL2K', maxUses: 40, usesCount: 3, eligibleListingIds: ['po-demo-lst-po-ps5'], comboItems: [] },
    { id: 'po-demo-camp-ready', vendorId: 'po-demo-vendor-ready', title: 'Weekend Ready-Stock Flash (Demo)', campaignType: 'flash_sale', discountType: 'fixed', discountValue: 25000, status: 'active', promoCode: 'RSFLASH', maxUses: 25, usesCount: 5, eligibleListingIds: ['po-demo-lst-rs-phone'], comboItems: [] },
    { id: 'po-demo-camp-expired', vendorId: 'po-demo-vendor-preorder', title: 'Expired Pre-order Promo (Demo)', campaignType: 'product_discount', discountType: 'percentage', discountValue: 10, status: 'ended', promoCode: 'POEXP10', maxUses: 10, usesCount: 10, eligibleListingIds: ['po-demo-lst-po-android'], comboItems: [], endsAt: daysFromNow(-5) },
    { id: 'po-demo-camp-paused', vendorId: 'po-demo-vendor-hybrid', title: 'Paused Hybrid Sourcing Offer (Demo)', campaignType: 'product_discount', discountType: 'fixed', discountValue: 30000, status: 'paused', promoCode: 'POPAUSE', maxUses: 30, usesCount: 1, eligibleListingIds: ['po-demo-lst-po-camera'], comboItems: [] },
    { id: 'po-demo-camp-maxed', vendorId: 'po-demo-vendor-preorder', title: 'Maxed Out Pre-order Voucher (Demo)', campaignType: 'product_discount', discountType: 'fixed', discountValue: 15000, status: 'active', promoCode: 'POMAXED', maxUses: 2, usesCount: 2, eligibleListingIds: ['po-demo-lst-po-iphone'], comboItems: [] },
  ];

  for (const c of demoCampaigns) {
    await db
      .insert(campaignsTable)
      .values({
        id: c.id,
        vendorId: c.vendorId,
        title: c.title,
        campaignType: c.campaignType,
        discountType: c.discountType,
        discountValue: c.discountValue,
        status: c.status,
        fundingSource: 'vendor_funded',
        fundingShares: { vendorPct: 100, platformPct: 0 },
        eligibleListingIds: c.eligibleListingIds,
        comboItems: c.comboItems,
        promoCode: c.promoCode,
        budgetNaira: 500000,
        spentNaira: c.usesCount * 10000,
        maxUses: c.maxUses,
        usesCount: c.usesCount,
        startsAt: daysFromNow(-7),
        endsAt: (c as any).endsAt || daysFromNow(30),
        metadata: { isDemo: true, prefix: 'po-demo' },
      })
      .onConflictDoNothing({ target: campaignsTable.id });
  }

  console.log(
    `Seeded idempotently: ${demoVendors.length} vendors, ${demoApps.length} private onboarding app, ${demoListings.length} listings, ${demoOrders.length} preorder orders + milestones, ${demoCampaigns.length} campaigns.`
  );
}

(isCleanup ? cleanup() : seed())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fixture script failed:', err);
    process.exit(1);
  });
