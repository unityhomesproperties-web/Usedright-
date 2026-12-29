import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { eq, inArray, or } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  authSessions,
  conversations,
  deliverySubsidies,
  inventoryReservations,
  ledgerEntries,
  listingPriceHistory,
  listings as listingsTable,
  makerCheckerApprovals,
  messages,
  notifications as notificationsTable,
  orders as ordersTable,
  parentOrders as parentOrdersTable,
  paymentHolds as paymentHoldsTable,
  paymentSessions as paymentSessionsTable,
  platformSettings,
  users as usersTable,
  vendors as vendorsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { createDbSession, hashPasswordScrypt } from '../db/users.ts';
import { isDemoModeAllowed } from './environment.ts';
import { PLATFORM_OWNER_EMAIL } from './governance.ts';
import { FLAGSHIP_IPHONE_15_PRO_MAX_LISTING } from '../data/flagshipIphone15Data.ts';
import { POPULAR_ACCESSORIES } from '../data/mockData.ts';

async function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral test port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

async function apiJson(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function demoLogin(baseUrl: string, email: string) {
  const res = await apiJson(baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email },
  });
  assert.equal(
    res.status,
    200,
    `Expected demo-login to succeed for ${email}, got ${res.status}: ${JSON.stringify(res.data)}`
  );
  assert.ok(res.data?.token, `Expected token for ${email}`);
  return res.data as { token: string; user: any; staffProfile: any };
}

test('Phase 1A HTTP security verification: attacks blocked & legitimate flows succeed', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();

  const runSuffix = `${Date.now()}-${crypto.randomInt(1000, 9999)}`;
  const realCustomerUid = `p1-real-cust-${runSuffix}`;
  const realCustomerEmail = `real.customer.${runSuffix}@example.com`;
  const otherCustomerUid = `p1-other-cust-${runSuffix}`;
  const otherCustomerEmail = `other.customer.${runSuffix}@example.com`;
  const vendorBUid = `p1-vendor-b-${runSuffix}`;
  const vendorBEmail = `vendor.b.${runSuffix}@example.com`;
  const vendorBId = vendorBUid;
  const syntheticListingId = `p1-test-listing-${runSuffix}`;
  const createdListingIds: string[] = [syntheticListingId];
  const createdPaymentRefs: string[] = [];
  const createdParentOrderIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdApprovalIds: string[] = [];

  // Snapshot original fee_config & fee_audit_log so Maker-Checker test never leaves dirty settings
  const origFeeConfigRow = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'fee_config'))
    .limit(1);
  const origFeeAuditRow = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'fee_audit_log'))
    .limit(1);

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    // Restore fee settings if changed
    if (origFeeConfigRow[0]) {
      await db
        .update(platformSettings)
        .set({ value: origFeeConfigRow[0].value, updatedAt: new Date() })
        .where(eq(platformSettings.key, 'fee_config'));
    }
    if (origFeeAuditRow[0]) {
      await db
        .update(platformSettings)
        .set({ value: origFeeAuditRow[0].value, updatedAt: new Date() })
        .where(eq(platformSettings.key, 'fee_audit_log'));
    }

    // Collect any orders/parentOrders linked to our synthetic listing or buyers
    const linkedOrders = await db
      .select({ id: ordersTable.id, parentOrderId: ordersTable.parentOrderId })
      .from(ordersTable)
      .where(
        or(
          inArray(ordersTable.listingId, createdListingIds),
          inArray(ordersTable.buyerUid, [realCustomerUid, otherCustomerUid]),
          inArray(ordersTable.vendorId, [vendorBId])
        )
      );
    for (const row of linkedOrders) {
      if (!createdOrderIds.includes(row.id)) createdOrderIds.push(row.id);
      if (row.parentOrderId && !createdParentOrderIds.includes(row.parentOrderId)) {
        createdParentOrderIds.push(row.parentOrderId);
      }
    }

    // FK-safe child-before-parent cleanup ONLY for synthetic rows created by this test
    if (createdParentOrderIds.length > 0) {
      await db
        .delete(deliverySubsidies)
        .where(inArray(deliverySubsidies.parentOrderId, createdParentOrderIds));
      await db
        .delete(ledgerEntries)
        .where(inArray(ledgerEntries.parentOrderId, createdParentOrderIds));
    }
    if (createdOrderIds.length > 0) {
      await db
        .delete(ledgerEntries)
        .where(inArray(ledgerEntries.orderId, createdOrderIds));
      await db
        .delete(paymentHoldsTable)
        .where(inArray(paymentHoldsTable.orderId, createdOrderIds));
      const convRows = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(inArray(conversations.orderId, createdOrderIds));
      if (convRows.length > 0) {
        await db
          .delete(messages)
          .where(inArray(messages.conversationId, convRows.map((c) => c.id)));
        await db
          .delete(conversations)
          .where(inArray(conversations.id, convRows.map((c) => c.id)));
      }
      await db
        .delete(notificationsTable)
        .where(inArray(notificationsTable.orderId, createdOrderIds));
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdParentOrderIds.length > 0) {
      await db
        .delete(parentOrdersTable)
        .where(inArray(parentOrdersTable.id, createdParentOrderIds));
    }
    if (createdPaymentRefs.length > 0) {
      await db
        .delete(inventoryReservations)
        .where(inArray(inventoryReservations.sessionReference, createdPaymentRefs));
      await db
        .delete(paymentSessionsTable)
        .where(inArray(paymentSessionsTable.reference, createdPaymentRefs));
    }
    if (createdApprovalIds.length > 0) {
      await db
        .delete(makerCheckerApprovals)
        .where(inArray(makerCheckerApprovals.id, createdApprovalIds));
    }
    if (createdListingIds.length > 0) {
      await db
        .delete(notificationsTable)
        .where(inArray(notificationsTable.listingId, createdListingIds));
      await db
        .delete(listingPriceHistory)
        .where(inArray(listingPriceHistory.listingId, createdListingIds));
      await db
        .delete(inventoryReservations)
        .where(inArray(inventoryReservations.listingId, createdListingIds));
      await db
        .delete(listingsTable)
        .where(inArray(listingsTable.id, createdListingIds));
    }
    await db.delete(vendorsTable).where(eq(vendorsTable.id, vendorBId));
    const synthUids = [realCustomerUid, otherCustomerUid, vendorBUid];
    await db
      .delete(notificationsTable)
      .where(inArray(notificationsTable.recipientUid, synthUids));
    await db.delete(authSessions).where(inArray(authSessions.userUid, synthUids));
    await db.delete(usersTable).where(inArray(usersTable.uid, synthUids));
  });

  // Insert synthetic non-demo customer, second customer, unverified Vendor B, and synthetic test listing
  await db.insert(usersTable).values([
    {
      uid: realCustomerUid,
      email: realCustomerEmail,
      name: 'Real Customer One',
      phone: '+234 803 100 0001',
      state: 'Lagos State',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('StrongPass123!'),
      isDemo: false,
      environment: 'development',
    },
    {
      uid: otherCustomerUid,
      email: otherCustomerEmail,
      name: 'Other Customer Two',
      phone: '+234 803 100 0002',
      state: 'Lagos State',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('StrongPass123!'),
      isDemo: false,
      environment: 'development',
    },
    {
      uid: vendorBUid,
      email: vendorBEmail,
      name: 'Synthetic Unverified Vendor B',
      phone: '+234 803 100 0003',
      state: 'Abuja (FCT)',
      role: 'seller_approved',
      passwordHash: hashPasswordScrypt('StrongPass123!'),
      isDemo: false,
      environment: 'development',
    },
  ]);

  await db.insert(vendorsTable).values({
    id: vendorBId,
    vendorNumber: `UR-VND-T${runSuffix.slice(-4)}`,
    ownerUid: vendorBUid,
    name: 'Synthetic Unverified Vendor B',
    state: 'Abuja (FCT)',
    verificationStatus: 'Under Review',
    identityStatus: 'Under Review',
    socialVerificationStatus: 'Under Review',
    originVerified: false,
    suspended: false,
    isDemo: false,
    environment: 'development',
    payload: {
      id: vendorBId,
      vendorNumber: `UR-VND-T${runSuffix.slice(-4)}`,
      name: 'Synthetic Unverified Vendor B',
      state: 'Abuja (FCT)',
      location: 'Wuse II, Abuja',
      rating: 4.1,
      completedOrders: 0,
      totalSales: 0,
      followerCount: 0,
      verificationStatus: 'Under Review',
      verificationBadge: false,
      identityVerificationStatus: 'Under Review',
      socialVerificationStatus: 'Under Review',
      isSuspended: false,
    },
  });

  await db.insert(listingsTable).values({
    id: syntheticListingId,
    vendorId: 'vendor-1',
    title: 'Apple iPhone 14 Pro 256GB (Security Test Unit)',
    category: 'phones',
    brand: 'Apple',
    priceNaira: 620000,
    stockQuantity: 10,
    isSingleUnit: false,
    cosmeticGrade: 'Grade B',
    verifiedVendor: true,
    originVerified: false,
    disclosedFaults: [],
    conditionReport: {},
    isDemo: true,
    environment: 'development',
    payload: {
      id: syntheticListingId,
      category: 'phones',
      condition: 'Foreign-Used',
      title: 'Apple iPhone 14 Pro 256GB (Security Test Unit)',
      brand: 'Apple',
      model: 'iPhone 14 Pro',
      storage: '256GB',
      color: 'Space Black',
      price: 620000,
      cosmeticGrade: 'Grade B',
      images: ['/assets/placeholder.png'],
      sellerId: 'vendor-1',
      sellerName: 'Prime Mobile',
      sellerState: 'Lagos State',
      sellerVerified: true,
      sellerRating: 4.9,
      foreignUsedStatus: 'Under Review',
      originEvidenceReviewed: false,
      status: 'Active',
      stockQuantity: 10,
      totalStock: 10,
      isSold: false,
      deliveryFee: 3000,
      variations: [
        {
          id: `${syntheticListingId}-var-a`,
          color: 'Space Black',
          storage: '256GB',
          grade: 'Grade A',
          price: 680000,
          stockQuantity: 5,
          isAvailable: true,
        },
      ],
    },
  });

  const realCustomerSession = await createDbSession({
    uid: realCustomerUid,
    role: 'buyer',
    sessionVersion: 1,
  });
  const otherCustomerSession = await createDbSession({
    uid: otherCustomerUid,
    role: 'buyer',
    sessionVersion: 1,
  });
  const vendorBSession = await createDbSession({
    uid: vendorBUid,
    role: 'seller_approved',
    sessionVersion: 1,
  });

  const demoBuyer = await demoLogin(baseUrl, 'customer@usedright.demo');
  const demoVendorA = await demoLogin(baseUrl, 'vendor@usedright.demo');
  const financeMaker = await demoLogin(baseUrl, 'staff-finance@usedright.demo');
  const financeChecker = await demoLogin(baseUrl, 'staff-finance-checker@usedright.demo');
  const superAdmin = await demoLogin(baseUrl, 'admin@usedright.demo');

  await t.test('1. /api/auth/demo-login & production demo isolation', async () => {
    // Attacks in dev: real user (isDemo=false), platform owner, and non-@usedright.demo email must all return 403
    const realAttempt = await apiJson(baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: realCustomerEmail },
    });
    assert.equal(realAttempt.status, 403);

    const ownerAttempt = await apiJson(baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: PLATFORM_OWNER_EMAIL },
    });
    assert.equal(ownerAttempt.status, 403);

    const fakeDomainAttempt = await apiJson(baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'someone@gmail.com' },
    });
    assert.equal(fakeDomainAttempt.status, 403);

    // Production isolation: even if ALLOW_DEMO_MODE=true, production must deny demo mode, demo-login, and state/reset
    const prevAppEnv = process.env.APP_ENV;
    const prevAllowDemo = process.env.ALLOW_DEMO_MODE;
    try {
      process.env.APP_ENV = 'production';
      process.env.ALLOW_DEMO_MODE = 'true';

      assert.equal(isDemoModeAllowed(), false);

      const prodDemoLogin = await apiJson(baseUrl, '/api/auth/demo-login', {
        method: 'POST',
        body: { email: 'customer@usedright.demo' },
      });
      assert.equal(prodDemoLogin.status, 403);

      const prodReset = await apiJson(baseUrl, '/api/state/reset', {
        method: 'POST',
        token: superAdmin.token,
      });
      assert.equal(prodReset.status, 403);
    } finally {
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevAllowDemo === undefined) delete process.env.ALLOW_DEMO_MODE;
      else process.env.ALLOW_DEMO_MODE = prevAllowDemo;
    }

    // Legitimate: designated demo account in development succeeds
    assert.equal(demoBuyer.user.email, 'customer@usedright.demo');
    const [demoBuyerRow] = await db
      .select({ isDemo: usersTable.isDemo })
      .from(usersTable)
      .where(eq(usersTable.uid, demoBuyer.user.uid))
      .limit(1);
    assert.equal(demoBuyerRow?.isDemo, true);
  });

  await t.test('2. Super Admin-only fee governance & Maker-Checker second-approver enforced server-side', async () => {
    const beforeFee = origFeeConfigRow[0]?.value as any;
    const targetCustomerRate = 0.002;
    const targetVendorRate = 0.004;

    // Attack: Non-Super Admin staff (Finance Maker / Checker) cannot change platform fees -> must return 403
    const makerFeeAttempt = await apiJson(baseUrl, '/api/admin/fees', {
      method: 'POST',
      token: financeMaker.token,
      body: {
        customerFeeRate: targetCustomerRate,
        vendorFeeRate: targetVendorRate,
        customerFeeMinNaira: 500,
        customerFeeCapNaira: 1200,
        vendorFeeMinNaira: 500,
        vendorFeeCapNaira: 1800,
        bypassQueueForDirect: true,
        reason: 'Non-super-admin fee change attempt',
      },
    });
    assert.equal(makerFeeAttempt.status, 403);

    const checkerFeeAttempt = await apiJson(baseUrl, '/api/admin/fees', {
      method: 'POST',
      token: financeChecker.token,
      body: {
        customerFeeRate: targetCustomerRate,
        vendorFeeRate: targetVendorRate,
        reason: 'Checker direct fee change attempt',
      },
    });
    assert.equal(checkerFeeAttempt.status, 403);

    // Validation: Super Admin passing min > max must be rejected (400)
    const invalidBoundsAttempt = await apiJson(baseUrl, '/api/admin/fees', {
      method: 'POST',
      token: superAdmin.token,
      body: {
        customerFeeRate: 0.003,
        customerFeeMinNaira: 1500,
        customerFeeCapNaira: 1200,
        vendorFeeRate: 0.005,
        vendorFeeMinNaira: 500,
        vendorFeeCapNaira: 1800,
        reason: 'Invalid min > max test',
      },
    });
    assert.equal(invalidBoundsAttempt.status, 400);

    try {
      const superAdminUpdate = await apiJson(baseUrl, '/api/admin/fees', {
        method: 'POST',
        token: superAdmin.token,
        body: {
          customerFeeRate: targetCustomerRate,
          customerFeeMinNaira: 500,
          customerFeeCapNaira: 1000,
          vendorFeeRate: targetVendorRate,
          vendorFeeMinNaira: 500,
          vendorFeeCapNaira: 1500,
          effectiveDate: '2026-12-20',
          reason: 'Super Admin controlled promo adjustment',
        },
      });
      assert.equal(superAdminUpdate.status, 202);
      assert.equal(superAdminUpdate.data.ok, true);
      assert.equal(superAdminUpdate.data.queuedForApproval, true);
      const feeApprovalId = superAdminUpdate.data.approval?.id as string;
      assert.ok(feeApprovalId);
      createdApprovalIds.push(feeApprovalId);

      // Fee config must NOT mutate before independent second Super Admin approval
      const unchangedFeeRow = await db
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, 'fee_config'))
        .limit(1);
      assert.equal((unchangedFeeRow[0]?.value as any)?.customerFeeRate, beforeFee?.customerFeeRate);

      // Self-approval by the maker must be blocked with 403
      const selfApproveRes = await apiJson(baseUrl, `/api/admin/approvals/${feeApprovalId}/decide`, {
        method: 'POST',
        token: superAdmin.token,
        body: { decision: 'approve', notes: 'Self-approval attempt' },
      });
      assert.equal(selfApproveRes.status, 403);
    } finally {
      if (origFeeConfigRow[0]) {
        await db
          .update(platformSettings)
          .set({ value: origFeeConfigRow[0].value, updatedAt: new Date() })
          .where(eq(platformSettings.key, 'fee_config'));
      }
      if (origFeeAuditRow[0]) {
        await db
          .update(platformSettings)
          .set({ value: origFeeAuditRow[0].value, updatedAt: new Date() })
          .where(eq(platformSettings.key, 'fee_audit_log'));
      }
    }

    // Maker-Checker second-approver enforcement on sensitive finance operations (/api/admin/finance/vendor-bank)
    const bankQueue = await apiJson(baseUrl, '/api/admin/finance/vendor-bank', {
      method: 'POST',
      token: financeMaker.token,
      body: {
        vendorId: 'vendor-1',
        bankName: 'GTBank',
        accountNumber: '0123456789',
        accountName: 'Prime Mobile Store Ltd',
        reason: 'Maker-checker verification test for vendor bank update',
      },
    });
    assert.equal(bankQueue.status, 202);
    assert.equal(bankQueue.data.queuedForApproval, true);
    const approvalId = bankQueue.data.approval?.id as string;
    assert.ok(approvalId);
    createdApprovalIds.push(approvalId);

    // Attack: Maker cannot self-approve -> 403
    const selfApprove = await apiJson(baseUrl, `/api/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      token: financeMaker.token,
      body: { decision: 'approved', decisionNote: 'Self-approval attempt' },
    });
    assert.equal(selfApprove.status, 403);

    // Legitimate: Second Checker can decide (reject cleanly so vendor-1 bank stays unchanged) -> 200
    const checkerDecide = await apiJson(baseUrl, `/api/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      token: financeChecker.token,
      body: { decision: 'rejected', decisionNote: 'Verified second-approver workflow' },
    });
    assert.equal(checkerDecide.status, 200);
    assert.equal(checkerDecide.data.ok, true);
    assert.equal(checkerDecide.data.decision, 'rejected');
  });

  await t.test('3. Vendor listing ownership, overwrite prevention & strict schema validation', async () => {
    // Attack 1: Buyer cannot publish vendor listing -> 403
    const buyerCreate = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: realCustomerSession.token,
      body: {
        category: 'phones',
        title: 'Unauthorized Buyer Listing',
        brand: 'Apple',
        model: 'iPhone 13',
        price: 350000,
      },
    });
    assert.equal(buyerCreate.status, 403);

    // Attack 2: Vendor B cannot create listing claiming Vendor A's sellerId -> 403
    const spoofSellerCreate = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendorBSession.token,
      body: {
        category: 'phones',
        title: 'Spoofed Seller Listing',
        brand: 'Apple',
        model: 'iPhone 14',
        price: 450000,
        sellerId: 'vendor-1',
      },
    });
    assert.equal(spoofSellerCreate.status, 403);

    // Attack 3: Vendor B cannot overwrite existing Vendor A listing ID via POST -> 403
    const overwriteExisting = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendorBSession.token,
      body: {
        id: syntheticListingId,
        category: 'phones',
        title: 'Hijacked Existing Listing',
        brand: 'Apple',
        model: 'iPhone 14 Pro',
        price: 1000,
      },
    });
    assert.equal(overwriteExisting.status, 403);

    // Attack 4: Vendor B cannot PATCH Vendor A's listing -> 403
    const patchOther = await apiJson(baseUrl, `/api/vendor/listings/${syntheticListingId}`, {
      method: 'PATCH',
      token: vendorBSession.token,
      body: { price: 1000 },
    });
    assert.equal(patchOther.status, 403);

    // Attack 5: Invalid negative price rejected -> 400
    const badPriceCreate = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendorBSession.token,
      body: {
        category: 'phones',
        title: 'Negative Price Listing',
        brand: 'Apple',
        model: 'iPhone 13',
        price: -5000,
      },
    });
    assert.equal(badPriceCreate.status, 400);

    // Attack 6 (CAC-only listing gate & trust field spoofing):
    // Unapproved Vendor B cannot publish listings until CAC-approved (403)
    const vendorBListingId = `p1-vendorb-lst-${runSuffix}`;
    createdListingIds.push(vendorBListingId);
    const vendorBCreate = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendorBSession.token,
      body: {
        id: vendorBListingId,
        category: 'phones',
        title: 'Samsung Galaxy S23 256GB (Clean)',
        brand: 'Samsung',
        model: 'Galaxy S23',
        price: 510000,
        stockQuantity: 2,
        sellerVerified: true,
        originEvidenceReviewed: true,
        foreignUsedStatus: 'Verified Origin',
        sellerRating: 5.0,
      },
    });
    assert.equal(vendorBCreate.status, 403);

    // Legitimate + Spoof Guard: Approved Vendor A creates listing while attempting to spoof sellerRating=5.0 & originEvidenceReviewed=true
    const vendorAListingId = `p1-vendora-lst-${runSuffix}`;
    createdListingIds.push(vendorAListingId);
    const vendorACreate = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: demoVendorA.token,
      body: {
        id: vendorAListingId,
        category: 'phones',
        title: 'Google Pixel 8 Pro 256GB',
        brand: 'Google',
        model: 'Pixel 8 Pro',
        price: 690000,
        stockQuantity: 3,
        sellerVerified: false,
        originEvidenceReviewed: true,
        foreignUsedStatus: 'Verified Origin',
        sellerRating: 1.0,
      },
    });
    assert.equal(vendorACreate.status, 201);
    assert.equal(vendorACreate.data.listing.sellerId, 'vendor-1');
    assert.equal(vendorACreate.data.listing.sellerVerified, true);
    assert.equal(vendorACreate.data.listing.originEvidenceReviewed, false);
    assert.equal(vendorACreate.data.listing.foreignUsedStatus, 'Under Review');

    const vendorAPatch = await apiJson(baseUrl, `/api/vendor/listings/${vendorAListingId}`, {
      method: 'PATCH',
      token: demoVendorA.token,
      body: { price: 675000, stockQuantity: 4 },
    });
    assert.equal(vendorAPatch.status, 200);
    assert.equal(vendorAPatch.data.listing.price, 675000);
    assert.equal(vendorAPatch.data.listing.stockQuantity, 4);
  });

  await t.test('4. Checkout price manipulation blocked & authoritative server quotes enforced', async () => {
    // Attack 1: Unknown accessory ID -> 400
    const badAccQuote = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      body: {
        cartItems: [
          {
            listingId: syntheticListingId,
            quantity: 1,
            selectedAccessories: [{ id: 'acc-nonexistent-999', name: 'Fake', price: 0 }],
          },
        ],
      },
    });
    assert.equal(badAccQuote.status, 400);

    // Attack 2: Negative accessory price -> 400
    const negAccQuote = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      body: {
        cartItems: [
          {
            listingId: syntheticListingId,
            quantity: 1,
            selectedAccessories: [{ id: POPULAR_ACCESSORIES[0].id, price: -50000 }],
          },
        ],
      },
    });
    assert.equal(negAccQuote.status, 400);

    // Attack 3: Invalid variation ID -> 400
    const badVarQuote = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      body: {
        cartItems: [
          {
            listingId: syntheticListingId,
            variationId: 'var-fake-price-1',
            quantity: 1,
          },
        ],
      },
    });
    assert.equal(badVarQuote.status, 400);

    // Attack 4: Client-supplied referralDiscount -> 400
    const badDiscountQuote = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      body: {
        cartItems: [{ listingId: syntheticListingId, quantity: 1 }],
        referralDiscount: 500000,
      },
    });
    assert.equal(badDiscountQuote.status, 400);

    // Attack 5: Tampered listing.price=1 + tampered accessory price=1 -> server ignores client prices and uses catalog prices
    const tamperedPriceQuote = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      body: {
        cartItems: [
          {
            listingId: syntheticListingId,
            listing: { id: syntheticListingId, price: 1 },
            quantity: 1,
            selectedAccessories: [{ id: POPULAR_ACCESSORIES[0].id, price: 1 }],
          },
        ],
        deliveryMethod: 'usedright_delivery',
      },
    });
    assert.equal(tamperedPriceQuote.status, 200);
    const expectedSubtotal = 620000 + POPULAR_ACCESSORIES[0].price; // 620,000 + 3,500 = 623,500
    assert.equal(tamperedPriceQuote.data.quote.subtotal, expectedSubtotal);
    assert.ok(tamperedPriceQuote.data.quote.totalAmount >= 600000);
    assert.equal(tamperedPriceQuote.data.quote.customer_platform_service_fee, 1200);

    // Attack 6: /payments/initialize rejects tampered listing price with 409 (price changed) or charges full price; never ₦1
    const tamperedInit = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: demoBuyer.token,
      body: {
        idempotencyKey: `idem-tamper-${runSuffix}`,
        cartItems: [
          {
            listingId: syntheticListingId,
            listing: { id: syntheticListingId, price: 1 },
            quantity: 1,
          },
        ],
        deliveryMethod: 'usedright_delivery',
      },
    });
    assert.equal(tamperedInit.status, 409);

    // Legitimate: Flagship genuine variation + authoritative accessory computes exact server quote
    const varId = FLAGSHIP_IPHONE_15_PRO_MAX_LISTING.variations![0].id;
    const legitQuote = await apiJson(baseUrl, '/api/checkout/quote', {
      method: 'POST',
      body: {
        cartItems: [
          {
            listingId: FLAGSHIP_IPHONE_15_PRO_MAX_LISTING.id,
            variationId: varId,
            quantity: 1,
            selectedAccessories: [{ id: POPULAR_ACCESSORIES[0].id }],
          },
        ],
        deliveryMethod: 'usedright_delivery',
      },
    });
    assert.equal(legitQuote.status, 200);
    assert.equal(legitQuote.data.authoritative, true);
    assert.ok(legitQuote.data.quote.customer_platform_service_fee <= Math.round(legitQuote.data.quote.subtotal * 0.005));
    assert.ok(legitQuote.data.quote.deliveryFeeTotal <= 5000);
  });

  await t.test('5. Pay-for-Me routes removed & Gift Checkout + Recipient Portal security preserved', async () => {
    const deliveryAddress = {
      fullName: 'Real Customer One',
      phone: '+234 803 100 0001',
      street: '14 Admiralty Way',
      city: 'Lekki Phase 1',
      state: 'Lagos State',
    };

    // Pay-for-Me endpoint must no longer exist
    const removedReq = await apiJson(baseUrl, '/api/payment-requests', {
      method: 'POST',
      token: realCustomerSession.token,
      body: {
        cartItems: [{ listingId: syntheticListingId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress,
      },
    });
    assert.ok(removedReq.status === 404 || removedReq.status === 410);

    // Unauthenticated checkout initialization rejected (401)
    const unauthInit = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      body: {
        idempotencyKey: `idem-unauth-gift-${runSuffix}`,
        cartItems: [{ listingId: syntheticListingId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress,
      },
    });
    assert.equal(unauthInit.status, 401);

    // Authenticated Gift Checkout via /api/payments/initialize + /api/payments/verify (demo buyer)
    const giftToken = `gift-tok-${runSuffix}`;
    const giftInit = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: demoBuyer.token,
      body: {
        idempotencyKey: `idem-gift-${runSuffix}`,
        cartItems: [{ listingId: syntheticListingId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress,
        buyerPhone: '+234 803 892 4192',
        isGift: true,
        giftDetails: {
          recipientName: 'Chidi Recipient',
          recipientPhone: '+234 809 876 5432',
          recipientAddress: deliveryAddress,
          deliveryInstructions: 'Call gatehouse on arrival and ask for 6-digit PIN.',
          giftMessage: 'Happy Birthday!',
          senderVisibility: 'anonymous',
          occasion: 'Birthday',
          recipientPortalToken: giftToken,
        },
      },
    });
    assert.equal(giftInit.status, 200);
    assert.ok(giftInit.data.reference);
    createdPaymentRefs.push(giftInit.data.reference);

    const giftVerify = await apiJson(baseUrl, '/api/payments/verify', {
      method: 'POST',
      token: demoBuyer.token,
      body: { reference: giftInit.data.reference },
    });
    assert.equal(giftVerify.status, 200);
    assert.equal(giftVerify.data.verified, true);
    if (giftVerify.data.parentOrder?.id) {
      createdParentOrderIds.push(giftVerify.data.parentOrder.id);
    }
    const giftOrderId = giftVerify.data.childOrders?.[0]?.id as string;
    assert.ok(giftOrderId);
    createdOrderIds.push(giftOrderId);

    // Recipient Portal with invalid token must be rejected
    const badPortal = await apiJson(
      baseUrl,
      `/api/orders/${encodeURIComponent(giftOrderId)}/recipient-view?rtok=wrong-token`
    );
    assert.ok(badPortal.status === 403 || badPortal.status === 404);

    // Recipient Portal with valid token succeeds & hides prices/anonymous sender
    const validPortal = await apiJson(
      baseUrl,
      `/api/orders/${encodeURIComponent(giftOrderId)}/recipient-view?rtok=${encodeURIComponent(giftToken)}`
    );
    assert.equal(validPortal.status, 200);
    assert.equal(validPortal.data.view?.senderDisplayMode, 'anonymous');
    assert.equal(JSON.stringify(validPortal.data).includes('620000'), false);
  });

  await t.test('6. Payment initialize idempotency & verify ownership enforcement', async () => {
    const idempotencyKey = `idem-own-${runSuffix}`;
    const deliveryAddress = {
      fullName: 'Ayodele Demo',
      phone: '+234 803 892 4192',
      street: '10 Marina Road',
      city: 'Lagos Island',
      state: 'Lagos State',
    };

    // Demo Buyer A initializes checkout
    const initA = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: demoBuyer.token,
      body: {
        idempotencyKey,
        cartItems: [
          {
            listingId: syntheticListingId,
            variationId: `${syntheticListingId}-var-a`,
            quantity: 1,
          },
        ],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress,
        buyerPhone: '+234 803 892 4192',
      },
    });
    assert.equal(initA.status, 200);
    assert.ok(initA.data.reference);
    const refA = initA.data.reference as string;
    createdPaymentRefs.push(refA);

    // Attack 1: Customer B tries to replay Customer A's idempotencyKey -> 403
    const replayB = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: otherCustomerSession.token,
      body: {
        idempotencyKey,
        cartItems: [{ listingId: syntheticListingId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        deliveryAddress,
        buyerPhone: '+234 803 100 0002',
      },
    });
    assert.equal(replayB.status, 403);

    // Attack 2: Customer B tries to verify/retrieve Customer A's payment reference -> 403
    const verifyB = await apiJson(baseUrl, '/api/payments/verify', {
      method: 'POST',
      token: otherCustomerSession.token,
      body: { reference: refA },
    });
    assert.equal(verifyB.status, 403);

    // Legitimate 1: Customer A verifies their own payment session -> 200 & creates order at authoritative variation price
    const verifyA = await apiJson(baseUrl, '/api/payments/verify', {
      method: 'POST',
      token: demoBuyer.token,
      body: { reference: refA },
    });
    assert.equal(verifyA.status, 200);
    assert.equal(verifyA.data.verified, true);
    assert.ok(verifyA.data.parentOrder?.id);
    createdParentOrderIds.push(verifyA.data.parentOrder.id);
    for (const co of verifyA.data.childOrders || []) {
      createdOrderIds.push(co.id);
      assert.equal(co.itemPrice, 680000); // authoritative Grade A variation price
    }

    // Legitimate 2: Authorized Finance staff can inspect/retrieve verified session -> 200 (duplicate: true)
    const verifyFinance = await apiJson(baseUrl, '/api/payments/verify', {
      method: 'POST',
      token: financeChecker.token,
      body: { reference: refA },
    });
    assert.equal(verifyFinance.status, 200);
    assert.equal(verifyFinance.data.verified, true);
    assert.equal(verifyFinance.data.duplicate, true);
  });
});
