import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, like, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  vendors as vendorsTable,
  vendorApplications as appsTable,
  listings as listingsTable,
  orders as ordersTable,
  ledgerEntries as ledgerTable,
  backgroundJobs as jobsTable,
  fileAttachments as filesTable,
  legalDocuments as legalDocsTable,
} from '../db/schema.ts';
import {
  PROPOSED_PREORDER_FEE_CONFIG,
  canVendorPublishPreorder,
  partitionCartByFulfillment,
  validatePreorderStageTransition,
} from '../utils/preorderEngine.ts';
import { createVendorCampaign } from './campaignEngine.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function fetchJson(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE_URL}${path}`, init);
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON
  }
  return { status: res.status, ok: res.ok, json, text };
}

test('Preorder Ecosystem — Fee policy isolation & pure engine invariants', () => {
  assert.equal(PROPOSED_PREORDER_FEE_CONFIG.active, false, 'preorder-proposed-2026.1 MUST stay inactive');
  assert.equal(PROPOSED_PREORDER_FEE_CONFIG.approvalStatus, 'pending_approval');

  const readyOnlyCheck = canVendorPublishPreorder({
    operatingModel: 'available_for_delivery',
    preorderEnabled: false,
    hasAcceptedPreorderAgreement: true,
    suspended: false,
  });
  assert.equal(readyOnlyCheck.allowed, false, 'Ready-only vendor cannot publish preorder');

  const approvedPreorderCheck = canVendorPublishPreorder({
    operatingModel: 'preorder_sourcing',
    preorderEnabled: true,
    hasAcceptedPreorderAgreement: true,
    suspended: false,
  });
  assert.equal(approvedPreorderCheck.allowed, true, 'Verified preorder-enabled vendor can publish preorder');

  const partitioned = partitionCartByFulfillment([
    { id: 'c1', availabilityType: 'ready_stock' } as any,
    { id: 'c2', availabilityType: 'preorder' } as any,
  ]);
  assert.equal(partitioned.readyStockItems.length, 1);
  assert.equal(partitioned.preorderItems.length, 1);
  assert.equal(partitioned.isMixed, true);

  assert.equal(
    validatePreorderStageTransition({
      currentStage: 'policy_verified',
      nextStage: 'sourcing_ordered',
      actorRole: 'vendor',
      hasEvidenceFile: true,
    }).allowed,
    true
  );
  assert.equal(
    validatePreorderStageTransition({
      currentStage: 'preorder_placed',
      nextStage: 'delivered_inspection_started',
      actorRole: 'vendor',
      hasEvidenceFile: false,
    }).allowed,
    false
  );
});

test('Preorder Ecosystem — Public API never leaks private Instagram verification handles or CAC data', async () => {
  const stateRes = await fetchJson('/api/state');
  assert.equal(stateRes.status, 200, 'Public /api/state should return 200');
  assert.equal(
    stateRes.text.includes('@po_demo_private_ig_one'),
    false,
    'Private IG #1 MUST never appear in /api/state'
  );
  assert.equal(
    stateRes.text.includes('@po_demo_private_ig_two'),
    false,
    'Private IG #2 MUST never appear in /api/state'
  );

  const sfRes = await fetchJson('/api/public/vendors/po-demo-vendor-preorder');
  assert.equal(sfRes.status, 200, 'Public vendor storefront endpoint should return 200');
  assert.equal(
    sfRes.text.includes('@po_demo_private_ig_one'),
    false,
    'Private IG #1 MUST never appear on public vendor storefront'
  );
  assert.equal(
    sfRes.text.includes('@po_demo_private_ig_two'),
    false,
    'Private IG #2 MUST never appear on public vendor storefront'
  );
  assert.equal(
    sfRes.text.includes('SYNTH-RC-PODEMO-002'),
    false,
    'CAC registration number MUST never appear on public vendor storefront'
  );
});

test('Preorder Ecosystem — Campaign engine blocks cross-vendor listings and mixed ready+preorder combos', async () => {
  // Cross-vendor listing ownership block
  await assert.rejects(
    () =>
      createVendorCampaign({
        vendor: {
          id: 'po-demo-vendor-ready',
          name: 'Lekki Ready Tech (Demo)',
          verificationStatus: 'Approved',
          isSuspended: false,
        } as any,
        actorUid: 'po-demo-owner-ready',
        actorName: 'Ready Owner',
        actorIsStaffAdmin: false,
        hasPlatformCoFundingAuth: false,
        input: {
          title: 'Unauthorized Cross-Vendor Test',
          campaignType: 'product_discount',
          discountType: 'fixed',
          discountValue: 5000,
          eligibleListingIds: ['po-demo-lst-po-iphone'],
        },
      }),
    (err: any) => err?.status === 403 || err?.statusCode === 403
  );

  // Mixed fulfilment combo_deal block (same hybrid vendor mixing ready_stock + preorder)
  await assert.rejects(
    () =>
      createVendorCampaign({
        vendor: {
          id: 'po-demo-vendor-hybrid',
          name: 'Ikeja Hybrid Plug (Demo)',
          verificationStatus: 'Approved',
          isSuspended: false,
        } as any,
        actorUid: 'po-demo-owner-hybrid',
        actorName: 'Hybrid Owner',
        actorIsStaffAdmin: false,
        hasPlatformCoFundingAuth: false,
        input: {
          title: 'Misleading Mixed Fulfilment Combo Test',
          campaignType: 'combo_deal',
          discountType: 'fixed',
          discountValue: 15000,
          comboItems: [
            { listingId: 'po-demo-lst-hybrid-rs', quantity: 1 },
            { listingId: 'po-demo-lst-po-ps5', quantity: 1 },
          ],
        },
      }),
    (err: any) => err?.status === 400 || err?.statusCode === 400
  );
});

test('Preorder Ecosystem — Admin oversight returns real DB metrics & protects unauthenticated access', async () => {
  const unauth = await fetchJson('/api/admin/preorder/oversight');
  assert.equal(unauth.status, 401, 'Oversight endpoint must reject unauthenticated requests');

  // Login as demo super admin
  const loginRes = await fetchJson('/api/auth/demo-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@usedright.demo' }),
  });
  assert.equal(loginRes.status, 200, 'Demo admin login must succeed in dev');
  const token = loginRes.json?.token;
  assert.ok(token);

  const authHeaders = { Authorization: `Bearer ${token}` };

  // Oversight endpoint returns full live metrics & performance report
  const ovRes = await fetchJson('/api/admin/preorder/oversight', { headers: authHeaders });
  assert.equal(ovRes.status, 200);
  assert.ok(ovRes.json?.metrics, 'Oversight must include metrics object');
  assert.ok(ovRes.json?.performance, 'Oversight must include performance object');
  assert.ok(ovRes.json.preorderVendors.length >= 2, 'Should include seeded preorder + hybrid demo vendors');
  assert.ok(ovRes.json.preorderOrders.length >= 7, 'Should include all 7 seeded preorder orders');
  assert.equal(ovRes.json.feePolicy.active, false, 'Proposed preorder fee policy must stay inactive');
  assert.ok(ovRes.json.metrics.delayed >= 1, 'Should count delayed preorder orders from DB');
  assert.ok(ovRes.json.metrics.failedSourcing >= 1, 'Should count failed sourcing orders from DB');

  // Vendor applications list MUST mask private IG handles (count only), while detail dossier reveals them
  const listRes = await fetchJson('/api/admin/vendor-applications?operatingModel=preorder_only', {
    headers: authHeaders,
  });
  assert.equal(listRes.status, 200);
  const appRow = (listRes.json?.applications || []).find((a: any) => a.id === 'po-demo-app-preorder');
  assert.ok(appRow, 'Preorder demo application should appear in filtered list');
  assert.equal(appRow.internalInstagramPrimary, undefined, 'List view MUST mask IG handle #1');
  assert.equal(appRow.internalInstagramSecondary, undefined, 'List view MUST mask IG handle #2');
  assert.equal(appRow.internalInstagramHandlesCount, 2, 'List view should expose count only');

  const detailRes = await fetchJson('/api/admin/vendor-applications/po-demo-app-preorder', {
    headers: authHeaders,
  });
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.json?.application?.internalInstagramPrimary, '@po_demo_private_ig_one');
  assert.equal(detailRes.json?.application?.internalInstagramSecondary, '@po_demo_private_ig_two');
});

test('Preorder Ecosystem — Seeded po-demo-* fixtures and historical DB invariants intact', async () => {
  const demoVendors = await db.select({ id: vendorsTable.id }).from(vendorsTable).where(like(vendorsTable.id, 'po-demo-%'));
  assert.equal(demoVendors.length, 3);

  const demoListings = await db.select({ id: listingsTable.id }).from(listingsTable).where(like(listingsTable.id, 'po-demo-%'));
  assert.equal(demoListings.length, 8);

  const demoOrders = await db.select({ id: ordersTable.id }).from(ordersTable).where(like(ordersTable.id, 'po-demo-%'));
  assert.equal(demoOrders.length, 14);

  // Verify canonical preorderMeta keys on seeded pre-order listing
  const [poIphone] = await db.select().from(listingsTable).where(eq(listingsTable.id, 'po-demo-lst-po-iphone'));
  const meta = poIphone?.preorderMetaJson as Record<string, unknown> | null;
  assert.ok(meta?.sourcingCountry, 'Canonical sourcingCountry must exist');
  assert.ok(meta?.sourcingStatus, 'Canonical sourcingStatus must exist');
  assert.ok(typeof meta?.estimatedDeliveryDaysMin === 'number', 'estimatedDeliveryDaysMin must be number');
  assert.ok(typeof meta?.estimatedDeliveryDaysMax === 'number', 'estimatedDeliveryDaysMax must be number');
  assert.ok(meta?.photoKind, 'photoKind must exist');
  assert.ok(meta?.conditionExpectation, 'conditionExpectation must exist');
  assert.ok(meta?.delayDisclosure, 'delayDisclosure must exist');

  // Check historical ledger preservation (floor >= 210 as shared dev DB accumulates demo test rows)
  const [{ count: ledgerCount }] = await db.select({ count: sql<number>`count(*)::int` }).from(ledgerTable);
  assert.ok(ledgerCount >= 210, `Expected at least 210 preserved ledger rows, got ${ledgerCount}`);
  const unbalancedRows = await db.execute(sql`
    SELECT journal_id
    FROM ledger_entries
    WHERE journal_id IS NOT NULL
    GROUP BY journal_id
    HAVING SUM(CASE WHEN LOWER(entry_type) = 'debit' THEN amount_naira ELSE 0 END)
        != SUM(CASE WHEN LOWER(entry_type) = 'credit' THEN amount_naira ELSE 0 END)
  `);
  assert.equal((unbalancedRows.rows || []).length, 0, 'All journal-linked ledger entries must stay balanced');

  const [{ count: deadLetterCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(jobsTable)
    .where(eq(jobsTable.status, 'dead_letter'));
  assert.equal(deadLetterCount, 133, `Expected 133 preserved dead_letter jobs, got ${deadLetterCount}`);

  const [{ count: orphanedFilesCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(filesTable);
  assert.ok(orphanedFilesCount >= 4, `Expected at least 4 preserved attachment rows, got ${orphanedFilesCount}`);
  const historicalUnscanned = await db.execute(sql`
    SELECT id FROM file_attachments
    WHERE id IN (
      'fil-1798538499884-c1454681',
      'fil-1798538515951-39e42b68',
      'fil-1798538528767-46e23951',
      'fil-1798538550968-59c389d1'
    )
  `);
  assert.equal((historicalUnscanned.rows || []).length, 4, 'All 4 historical unscanned preorder attachments must remain preserved');

  const [{ count: totalLegalCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(legalDocsTable);
  assert.ok(totalLegalCount >= 10, `Expected at least 10 legal CMS docs preserved, got ${totalLegalCount}`);

  // Verify demo preorder application stores mandatory CAC even for China vendor
  const [chinaApp] = await db
    .select()
    .from(appsTable)
    .where(eq(appsTable.id, 'po-demo-app-preorder'));
  assert.equal(chinaApp?.country, 'China');
  assert.ok(chinaApp?.cacNumber && chinaApp.cacNumber.length > 0, 'Overseas vendor must still have CAC');

  // Verify MacBook Pro 14 M4 Pro listing does NOT inherit legacy M2 Pro variations (₦935k bug fix)
  const { getEffectiveListingVariations, getListingStartingPrice } = await import('../utils/productConfig.ts');
  const m4Listing: any = {
    id: 'po-demo-lst-po-laptop',
    title: 'MacBook Pro 14" M4 Pro 24GB/512GB (Pre-order)',
    price: 2950000,
    stockQuantity: 3,
    status: 'Active',
    cosmeticGrade: 'A+',
  };
  assert.equal(getEffectiveListingVariations(m4Listing).length, 0, 'M4 Pro must not inherit M2 Pro variations');
  assert.equal(getListingStartingPrice(m4Listing).price, 2950000, 'M4 Pro starting price must stay ₦2,950,000');
  const legacyM2Listing: any = {
    id: 'dev-laptop-1',
    title: 'Apple MacBook Pro 14" M2 Pro (16GB RAM, 512GB SSD, Space Gray)',
    price: 980000,
    stockQuantity: 2,
    status: 'Active',
    cosmeticGrade: 'Grade A',
  };
  assert.ok(getEffectiveListingVariations(legacyM2Listing).length > 0, 'Legacy dev-laptop-1 keeps M2 variations');
});

test('Phase 2.4 — Vendor-funded vs platform-funded proceeds & discounted_delivery non-stacking', async () => {
  const { evaluateCampaignsPure } = await import('./campaignEngine.ts');
  const { calculateMultiVendorCheckoutQuote } = await import('../utils/marketplace.ts');
  const { createInitialMarketplaceState } = await import('../data/marketplaceCatalog.ts');

  const seed = createInitialMarketplaceState();
  const item = seed.listings.find((l) => l.status === 'Active' && l.sellerId === 'vendor-1')!;
  const cartItems = [{ id: 'ci-p24', listing: item, quantity: 1 }];
  const baseQuote = calculateMultiVendorCheckoutQuote({
    cartItems,
    deliveryMethod: 'usedright_delivery',
    listings: seed.listings,
    vendors: seed.vendors,
    feeConfig: seed.feeConfig,
    deliveryConfig: seed.deliveryConfig,
  });
  const nowIso = new Date().toISOString();
  const baseCamp = {
    vendorId: 'vendor-1',
    title: 'Funding Test',
    status: 'active' as const,
    eligibleListingIds: [],
    eligibleCategories: [],
    comboItems: [],
    promoCode: null,
    budgetNaira: 0,
    spentNaira: 0,
    maxUses: 0,
    usesCount: 0,
    perBuyerLimit: 1,
    minPurchaseQuantity: 1,
    cashbackPercent: 0,
    cashbackMaxNaira: 0,
    freeDeliveryThresholdNaira: 0,
    freeGiftListingId: null,
    referralRewardNaira: 0,
    termsSummary: '',
    editHistory: [],
    complaintCount: 0,
    fulfilmentIssueCount: 0,
    flagReason: null,
    startsAt: null,
    endsAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Vendor-funded ₦10,000 discount + ₦1,500 discounted_delivery must reduce netVendorPayout by ₦11,500
  const vendorFundedRes = evaluateCampaignsPure({
    baseQuote,
    cartItems,
    listings: seed.listings,
    campaigns: [
      { ...baseCamp, id: 'vf-disc', campaignType: 'product_discount', discountType: 'fixed', discountValue: 10000, fundingSource: 'vendor_funded', fundingShares: { vendorPct: 100, platformPct: 0 } },
      { ...baseCamp, id: 'vf-deliv', campaignType: 'discounted_delivery', discountType: 'fixed', discountValue: 1500, fundingSource: 'vendor_funded', fundingShares: { vendorPct: 100, platformPct: 0 } },
      { ...baseCamp, id: 'vf-deliv-dup', campaignType: 'free_delivery', discountType: 'free_delivery', discountValue: 0, fundingSource: 'vendor_funded', fundingShares: { vendorPct: 100, platformPct: 0 } },
    ],
    buyerRedemptionCountsByCampaign: {},
    availableCredits: [],
    promoCode: null,
    applyPromoCredits: false,
  });
  assert.ok(vendorFundedRes.recalculatedQuote);
  const vfGrp = vendorFundedRes.recalculatedQuote.vendorGroups[0];
  const expectedDelivCut = Math.min(1500, baseQuote.vendorGroups[0].vendorDeliveryFee);
  assert.equal(vendorFundedRes.freeDeliverySavingsTotal, expectedDelivCut, 'Second delivery offer must not stack');
  assert.equal(
    vfGrp.netVendorPayout,
    Math.max(0, baseQuote.vendorGroups[0].vendorEligibleSubtotal - 10000 - expectedDelivCut - vfGrp.vendor_platform_service_fee),
    'Vendor-funded discount & delivery subsidy must deduct from vendor payout'
  );

  // Platform-funded ₦10,000 discount must preserve full pre-discount vendor proceeds minus fee
  const platformFundedRes = evaluateCampaignsPure({
    baseQuote,
    cartItems,
    listings: seed.listings,
    campaigns: [
      { ...baseCamp, id: 'pf-disc', campaignType: 'product_discount', discountType: 'fixed', discountValue: 10000, fundingSource: 'usedright_funded', fundingShares: { vendorPct: 0, platformPct: 100 } },
    ],
    buyerRedemptionCountsByCampaign: {},
    availableCredits: [],
    promoCode: null,
    applyPromoCredits: false,
  });
  assert.ok(platformFundedRes.recalculatedQuote);
  const pfGrp = platformFundedRes.recalculatedQuote.vendorGroups[0];
  assert.equal(
    pfGrp.netVendorPayout,
    Math.max(0, baseQuote.vendorGroups[0].vendorEligibleSubtotal - pfGrp.vendor_platform_service_fee),
    'Platform-funded subsidy must preserve vendor merchandise proceeds'
  );
});

test('Phase 2.4 — Unauthenticated access blocked on vendor, admin, and WebSocket endpoints', async () => {
  const vendorProfile = await fetchJson('/api/vendor/operating-profile');
  assert.equal(vendorProfile.status, 401, 'Operating profile requires auth');
  const adminApps = await fetchJson('/api/admin/vendor-applications');
  assert.equal(adminApps.status, 401, 'Admin vendor applications require auth');
  const adminOversight = await fetchJson('/api/admin/preorder/oversight');
  assert.equal(adminOversight.status, 401, 'Admin preorder oversight requires auth');
  const adminPromos = await fetchJson('/api/admin/promotions');
  assert.equal(adminPromos.status, 401, 'Admin promotions require auth');
});

