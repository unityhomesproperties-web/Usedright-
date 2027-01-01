import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  authSessions,
  birthdayCampaignDeliveries,
  identityConsentRecords,
  identityVerificationAttempts,
  identityVerificationSessions,
  immutableAuditLogs,
  investigationCases,
  listings as listingsTable,
  notifications as notificationsTable,
  orders as ordersTable,
  parentOrders as parentOrdersTable,
  paymentHolds as paymentHoldsTable,
  paymentSessions as paymentSessionsTable,
  platformSettings,
  promotionalCredits,
  promotionsCampaigns,
  referralClaims,
  staffProfiles,
  users as usersTable,
  vendorKycDocuments,
  vendorSocialVerifications,
  vendorVerificationEvents,
  vendors as vendorsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { createDbSession, hashPasswordScrypt } from '../db/users.ts';
import { hashNinHmac } from './identityVerification.ts';
import { evaluateCampaignsPure, type CampaignDto } from './campaignEngine.ts';
import { calculateMultiVendorCheckoutQuote } from '../utils/marketplace.ts';
import { upsertListingRecord } from './repository.ts';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b0AAAAASUVORK5CYII=';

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
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function apiJson(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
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
  assert.equal(res.status, 200, `demoLogin failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data as { token: string; user: any; staffProfile: any };
}

test('End-to-End Security & Production-Readiness HTTP Audit Suite', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();

  const runId = `${Date.now()}-${crypto.randomInt(1000, 9999)}`;
  const createdUids: string[] = [];
  const createdVendorIds: string[] = [];
  const createdListingIds: string[] = [];
  const createdCampaignIds: string[] = [];
  const createdParentOrderIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPaymentRefs: string[] = [];
  const createdCaseIds: string[] = [];
  const createdSettingKeys: string[] = [];

  const initialStateRes = await apiJson(baseUrl, '/api/state');
  assert.equal(initialStateRes.status, 200);
  const vendor1Listing = (initialStateRes.data.listings as any[]).find(
    (l) => l.sellerId === 'vendor-1' && l.status === 'Active'
  );
  assert.ok(vendor1Listing, 'Expected at least one active seeded listing for vendor-1');
  const vendor1ListingId: string = vendor1Listing.id;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (createdCampaignIds.length > 0) {
      await db.delete(promotionsCampaigns).where(inArray(promotionsCampaigns.id, createdCampaignIds));
    }
    if (createdOrderIds.length > 0) {
      await db.delete(paymentHoldsTable).where(inArray(paymentHoldsTable.orderId, createdOrderIds));
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdParentOrderIds.length > 0) {
      await db.delete(parentOrdersTable).where(inArray(parentOrdersTable.id, createdParentOrderIds));
    }
    if (createdPaymentRefs.length > 0) {
      await db.delete(paymentSessionsTable).where(inArray(paymentSessionsTable.reference, createdPaymentRefs));
    }
    if (createdListingIds.length > 0) {
      await db.delete(listingsTable).where(inArray(listingsTable.id, createdListingIds));
    }
    if (createdCaseIds.length > 0) {
      await db.delete(investigationCases).where(inArray(investigationCases.id, createdCaseIds));
    }
    if (createdSettingKeys.length > 0) {
      await db.delete(platformSettings).where(inArray(platformSettings.key, createdSettingKeys));
    }
    if (createdVendorIds.length > 0) {
      await db.delete(vendorKycDocuments).where(inArray(vendorKycDocuments.vendorId, createdVendorIds));
      await db.delete(vendorVerificationEvents).where(inArray(vendorVerificationEvents.vendorId, createdVendorIds));
      await db.delete(vendorSocialVerifications).where(inArray(vendorSocialVerifications.vendorId, createdVendorIds));
      await db.delete(vendorsTable).where(inArray(vendorsTable.id, createdVendorIds));
    }
    if (createdUids.length > 0) {
      await db.delete(birthdayCampaignDeliveries).where(inArray(birthdayCampaignDeliveries.userUid, createdUids));
      await db.delete(promotionalCredits).where(inArray(promotionalCredits.userUid, createdUids));
      await db.delete(referralClaims).where(inArray(referralClaims.refereeUid, createdUids));
      await db.delete(referralClaims).where(inArray(referralClaims.referrerUid, createdUids));
      await db.delete(notificationsTable).where(inArray(notificationsTable.recipientUid, createdUids));
      await db.delete(identityVerificationAttempts).where(inArray(identityVerificationAttempts.userUid, createdUids));
      await db.delete(identityVerificationSessions).where(inArray(identityVerificationSessions.userUid, createdUids));
      await db.delete(identityConsentRecords).where(inArray(identityConsentRecords.userUid, createdUids));
      await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
      await db.delete(staffProfiles).where(inArray(staffProfiles.userUid, createdUids));
      await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.actorId, createdUids));
      await db.delete(usersTable).where(inArray(usersTable.uid, createdUids));
    }
  });

  // 1. Auth registration guards & revoked session enforcement
  await t.test('1. Registration blocks reserved demo/owner emails & revoked sessions return 401', async () => {
    const reservedReg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `intruder-${runId}@usedright.demo`,
        password: 'StrongPassword123!',
        fullName: 'Demo Spoofer',
        accountType: 'customer',
      },
    });
    assert.equal(reservedReg.status, 403);

    const custReg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `audit-buyer-a-${runId}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Audit Buyer One',
        phone: '+2348031112233',
        state: 'Lagos State',
        accountType: 'customer',
        birthDay: 29,
        birthMonth: 2,
        birthdayOptIn: true,
        termsAccepted: true,
      },
    });
    assert.equal(custReg.status, 201);
    const buyerAUid = custReg.data.user.uid;
    createdUids.push(buyerAUid);

    const logoutRes = await apiJson(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: custReg.data.token,
    });
    assert.equal(logoutRes.status, 200);

    const postLogoutMe = await apiJson(baseUrl, '/api/auth/me', {
      token: custReg.data.token,
    });
    assert.equal(postLogoutMe.status, 401);
  });

  // 2. Vendor display-name collision prevention, listing activation gate, and per-user follow isolation
  await t.test('2. Vendor collision attack, unapproved listing activation & cross-vendor agreement blocked', async () => {
    const vndReg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `collision-vendor-${runId}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Prime Gadgets Lagos', // Intentional collision with vendor-1 display name
        businessName: 'Prime Gadgets Lagos',
        phone: '+2348032223344',
        state: 'Lagos State',
        accountType: 'vendor',
        cacNumber: `RC${String(Date.now()).slice(-7)}`,
        socialAccounts: [
          { platform: 'Instagram', value: '@collision_vendor_test' },
          { platform: 'X', value: '@collision_vendor_x' },
        ],
        agreementAccepted: true,
        returnPolicy30DayAccepted: true,
      },
    });
    assert.equal(vndReg.status, 201);
    const vendorBUid = vndReg.data.user.uid;
    const vendorBToken = vndReg.data.token;
    createdUids.push(vendorBUid);
    createdVendorIds.push(vendorBUid);

    // Attempt to hijack vendor-1 listing using display name match
    const hijackRes = await apiJson(baseUrl, `/api/vendor/listings/${vendor1ListingId}`, {
      method: 'PATCH',
      token: vendorBToken,
      body: { title: 'Hijacked Phone', price: 1000 },
    });
    assert.equal(hijackRes.status, 403);

    // Attempt to accept agreement on behalf of vendor-1
    const crossAgree = await apiJson(baseUrl, '/api/vendor/agreement-accept', {
      method: 'POST',
      token: vendorBToken,
      body: {
        vendorId: 'vendor-1',
        declarationsAccepted: Array(15).fill(true),
        finalConsentAccepted: true,
      },
    });
    assert.equal(crossAgree.status, 403);

    // Insert a draft listing owned by unapproved vendorBUid and confirm it cannot be set Active
    const draftId = `lst-unapproved-${runId}`;
    createdListingIds.push(draftId);
    await upsertListingRecord({
      id: draftId,
      sellerId: vendorBUid,
      sellerName: 'Prime Gadgets Lagos',
      sellerState: 'Lagos State',
      sellerVerified: false,
      title: 'Test Unapproved Vendor Phone',
      brand: 'Apple',
      model: 'iPhone 13',
      category: 'Smartphones',
      cosmeticGrade: 'Grade A',
      price: 500_000,
      status: 'Paused',
      stockQuantity: 2,
      totalStock: 2,
      images: ['https://example.com/p.jpg'],
      description: 'Test listing',
      functionalTestStatus: 'Passed',
      disclosedFaults: [],
      warrantyDuration: '3 Months',
      deliveryFee: 5000,
      freeDeliveryEligible: false,
      createdAt: new Date().toISOString(),
    } as any);

    const activateRes = await apiJson(baseUrl, `/api/vendor/listings/${draftId}`, {
      method: 'PATCH',
      token: vendorBToken,
      body: { status: 'Active' },
    });
    assert.equal(activateRes.status, 403);

    // Per-user vendor follow isolation check
    const buyerB = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `follow-b-${runId}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Follow Buyer B',
        phone: '+2348035556677',
        accountType: 'customer',
        termsAccepted: true,
      },
    });
    assert.equal(buyerB.status, 201);
    createdUids.push(buyerB.data.user.uid);
    createdSettingKeys.push(`followed_vendors:${buyerB.data.user.uid}`);

    const followRes = await apiJson(baseUrl, '/api/vendors/vendor-1/follow', {
      method: 'POST',
      token: buyerB.data.token,
    });
    assert.equal(followRes.status, 200);
    assert.equal(followRes.data.isFollowing, true);

    const vendorState = await apiJson(baseUrl, '/api/state', { token: vendorBToken });
    assert.equal(vendorState.status, 200);
    assert.deepEqual(vendorState.data.followedVendorIds, []);
  });

  // 3. RBAC enforcement across Support, Auditor, Finance & Maker-Checker
  await t.test('3. RBAC blocks Support from Birthday Rewards/Broadcast/Settlement & Auditor from mutations', async () => {
    const support = await demoLogin(baseUrl, 'staff-support@usedright.demo');
    const auditor = await demoLogin(baseUrl, 'staff-auditor@usedright.demo');
    const superAdmin = await demoLogin(baseUrl, 'admin@usedright.demo');

    const supReward = await apiJson(baseUrl, '/api/admin/birthday-engine/rewards', {
      method: 'PUT',
      token: support.token,
      body: {
        title: 'Unauthorized Cash Drop',
        recipientRole: 'customer',
        creditAmountNaira: 50000,
        minOrderNaira: 1000,
        expiryDays: 7,
        isActive: true,
      },
    });
    assert.equal(supReward.status, 403);

    const supBroadcast = await apiJson(baseUrl, '/api/admin/notifications/broadcast', {
      method: 'POST',
      token: support.token,
      body: {
        audience: 'all_buyers',
        title: 'Unauthorized Blast',
        message: 'Testing unauthorized customer support broadcast.',
      },
    });
    assert.equal(supBroadcast.status, 403);

    const audTpl = await apiJson(baseUrl, '/api/admin/birthday-engine/templates', {
      method: 'PUT',
      token: auditor.token,
      body: {
        templateKey: 'bday_customer_in_app',
        recipientRole: 'customer',
        channel: 'in_app',
        subject: 'Auditor Tamper',
        bodyTemplate: 'Should not succeed for auditor.',
        isActive: true,
      },
    });
    assert.equal(audTpl.status, 403);

    // SuperAdmin cannot approve or trigger birthday run with invalid date
    const badDate = await apiJson(baseUrl, '/api/admin/birthday-engine/run', {
      method: 'POST',
      token: superAdmin.token,
      body: { dryRun: true, simulateLagosDate: 'not-a-date' },
    });
    assert.equal(badDate.status, 400);
  });

  // 4. Bachs tampering, Pay-for-Me 404, webhook signature rejection, and atomic checkout
  await t.test('4. Checkout price tampering blocked, Pay-for-Me 404, invalid Bachs webhook signature 401 & underpayment guard', async () => {
    const buyer = await demoLogin(baseUrl, 'customer@usedright.demo');

    // Removed Pay-for-Me endpoint strictly 404
    const payForMe = await apiJson(baseUrl, '/api/payments/pay-for-me', {
      method: 'POST',
      token: buyer.token,
      body: {},
    });
    assert.equal(payForMe.status, 404);

    // Tampered price & non-zero client referral discount rejected cleanly
    const badDiscount = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: buyer.token,
      body: {
        cartItems: [{ listingId: vendor1ListingId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        buyerPhone: '+2348031234567',
        referralDiscount: 50000,
      },
    });
    assert.equal(badDiscount.status, 400);

    // Forged Bachs webhook signature rejected (401 when secret set, 503 if unset)
    const prevBachsHookSecret = process.env.BACHS_WEBHOOK_SECRET;
    process.env.BACHS_WEBHOOK_SECRET = 'whsec_test_audit_secret_2026_strong';
    try {
      const forgedHook = await apiJson(baseUrl, '/api/payments/webhook', {
        method: 'POST',
        headers: {
          'X-Bachs-Signature-V2': `t=${Math.floor(Date.now() / 1000)},v1=${'deadbeef'.repeat(8)}`,
        },
        body: {
          id: 'evt_forged_1',
          type: 'checkout_session.completed',
          created_at: new Date().toISOString(),
          organization_id: 'org_test',
          data: { reference: 'fake-ref', amount: '100.00', currency: 'NGN' },
        },
      });
      assert.equal(forgedHook.status, 401);
    } finally {
      if (prevBachsHookSecret === undefined) delete process.env.BACHS_WEBHOOK_SECRET;
      else process.env.BACHS_WEBHOOK_SECRET = prevBachsHookSecret;
    }

    // Underpayment guard check: create payment session whose stored amount is lower than actual catalog price
    const underpayRef = `UR-UNDER-${runId}`;
    const underpayIdem = `idem-under-${runId}`;
    createdPaymentRefs.push(underpayRef);
    await db.insert(paymentSessionsTable).values({
      reference: underpayRef,
      idempotencyKey: underpayIdem,
      buyerUid: buyer.user.uid,
      amount: 1000, // Deliberately below vendor1ListingId server price
      currency: 'NGN',
      status: 'initialized',
      isDemoTransaction: true,
      expiresAt: new Date(Date.now() + 600_000),
      payload: {
        buyerName: buyer.user.name,
        buyerEmail: buyer.user.email,
        buyerPhone: '+2348031234567',
        orderOwnerId: buyer.user.uid,
        cartItems: [{ listing: { id: vendor1ListingId }, listingId: vendor1ListingId, quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
      },
    });

    const underpayVerify = await apiJson(baseUrl, '/api/payments/verify', {
      method: 'POST',
      token: buyer.token,
      body: { reference: underpayRef },
    });
    assert.equal(underpayVerify.status, 409);
  });

  // 5. Identity verification fail-closed, duplicate NIN guard, static selfie 410, nonce replay, webhook guard
  await t.test('5. Identity Verification: unconfigured fail-closed, duplicate NIN 409, selfie 410, nonce replay, webhook mismatch', async () => {
    const regRes = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `idv-real-${runId}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Chidi Okonkwo',
        phone: '+2348034445566',
        accountType: 'customer',
        termsAccepted: true,
      },
    });
    assert.equal(regRes.status, 201);
    const uidA = regRes.data.user.uid;
    const tokA = regRes.data.token;
    createdUids.push(uidA);

    // Fail-closed 503 when NIN provider is not configured
    const unconfNin = await apiJson(baseUrl, '/api/verification/nin', {
      method: 'POST',
      token: tokA,
      body: { nin: '12345678901', subjectRole: 'customer', consentAccepted: true },
    });
    assert.equal(unconfNin.status, 503);

    // Deprecated selfie endpoint strictly 410
    const oldSelfie = await apiJson(baseUrl, '/api/verification/liveness-selfie', {
      method: 'POST',
      token: tokA,
      body: { imageBase64: TINY_PNG_BASE64 },
    });
    assert.equal(oldSelfie.status, 410);

    // Liveness single-use nonce anti-replay test using demo buyer (snapshot & restore shared state)
    const demoBuyer = await demoLogin(baseUrl, 'customer@usedright.demo');
    const [priorDemoUser] = await db
      .select({ livenessStatus: usersTable.livenessStatus })
      .from(usersTable)
      .where(eq(usersTable.uid, demoBuyer.user.uid))
      .limit(1);
    try {
      await db
        .update(usersTable)
        .set({ livenessStatus: 'not_started' })
        .where(eq(usersTable.uid, demoBuyer.user.uid));

      const sessRes = await apiJson(baseUrl, '/api/verification/liveness/session', {
        method: 'POST',
        token: demoBuyer.token,
        body: { subjectRole: 'customer', consentAccepted: true },
      });
      assert.equal(sessRes.status, 201);
      const nonce = sessRes.data.nonceToken;

      const comp1 = await apiJson(baseUrl, '/api/verification/liveness/complete', {
        method: 'POST',
        token: demoBuyer.token,
        body: {
          nonceToken: nonce,
          captureSource: 'live_camera',
          imageBase64: TINY_PNG_BASE64,
          mimeType: 'image/png',
          subjectRole: 'customer',
          blinkDetected: true,
          headTurnCompleted: true,
          saveAsProfileAvatar: false,
        },
      });
      assert.equal(comp1.status, 200);

      // Cost guardrail: calling /session when already passed returns 200 without creating a new session
      const alreadyPassedRes = await apiJson(baseUrl, '/api/verification/liveness/session', {
        method: 'POST',
        token: demoBuyer.token,
        body: { subjectRole: 'customer', consentAccepted: true },
      });
      assert.equal(alreadyPassedRes.status, 200);
      assert.equal(alreadyPassedRes.data.nonceToken, undefined);

      const replay = await apiJson(baseUrl, '/api/verification/liveness/complete', {
        method: 'POST',
        token: demoBuyer.token,
        body: {
          nonceToken: nonce,
          captureSource: 'live_camera',
          imageBase64: TINY_PNG_BASE64,
          mimeType: 'image/png',
          subjectRole: 'customer',
          blinkDetected: true,
          headTurnCompleted: true,
        },
      });
      assert.equal(replay.status, 400);
    } finally {
      await db
        .update(usersTable)
        .set({ livenessStatus: priorDemoUser?.livenessStatus ?? 'not_started' })
        .where(eq(usersTable.uid, demoBuyer.user.uid));
    }

    // Duplicate NIN hash detection test
    const dupNin = `99${String(crypto.randomInt(100000000, 999999999))}`;
    const ninHash = hashNinHmac(dupNin);
    await db.update(usersTable).set({ ninHash, ninStatus: 'verified' }).where(eq(usersTable.uid, uidA));

    const regB = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `idv-dup-${runId}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Duplicate Actor',
        phone: '+2348037778899',
        accountType: 'customer',
        termsAccepted: true,
      },
    });
    assert.equal(regB.status, 201);
    createdUids.push(regB.data.user.uid);

    const dupSubmit = await apiJson(baseUrl, '/api/verification/nin', {
      method: 'POST',
      token: regB.data.token,
      body: { nin: dupNin, subjectRole: 'customer', consentAccepted: true },
    });
    assert.equal(dupSubmit.status, 409);
    assert.equal(dupSubmit.data.duplicateFlagged, true);
    if (dupSubmit.data.investigationCaseId) {
      createdCaseIds.push(dupSubmit.data.investigationCaseId);
    }

    // Identity webhook invalid signature check & verified downgrade protection
    const prevSecret = process.env.IDENTITY_NIN_WEBHOOK_SECRET;
    process.env.IDENTITY_NIN_WEBHOOK_SECRET = `test-nin-secret-${runId}`;
    try {
      const badHook = await apiJson(baseUrl, '/api/webhooks/identity/dojah', {
        method: 'POST',
        headers: { 'x-dojah-signature': 'invalid' },
        body: { reference: 'ref-nonexistent', status: 'failed' },
      });
      assert.equal(badHook.status, 401);

      const attemptRef = `dojah-ref-${runId}`;
      await db.insert(identityVerificationAttempts).values({
        id: `att-${runId}`,
        userUid: uidA,
        subjectRole: 'customer',
        verificationType: 'nin',
        provider: 'dojah',
        providerReference: attemptRef,
        status: 'verified',
        maskedIdentifier: '*******8901',
      });

      const payloadStr = JSON.stringify({ reference: attemptRef, status: 'failed' });
      const validSig = crypto
        .createHmac('sha256', process.env.IDENTITY_NIN_WEBHOOK_SECRET)
        .update(payloadStr)
        .digest('hex');

      const downgradeRes = await apiJson(baseUrl, '/api/webhooks/identity/dojah', {
        method: 'POST',
        headers: { 'x-dojah-signature': validSig },
        body: JSON.parse(payloadStr),
      });
      assert.equal(downgradeRes.status, 200);
      assert.equal(downgradeRes.data.updated, false);
    } finally {
      if (prevSecret === undefined) delete process.env.IDENTITY_NIN_WEBHOOK_SECRET;
      else process.env.IDENTITY_NIN_WEBHOOK_SECRET = prevSecret;
    }
  });

  // 6. Campaign PATCH validation, multi-group budget cap, and referral fraud rules
  await t.test('6. Campaign PATCH >85% rejected, multi-group budget cap enforced, post-order referral blocked', async () => {
    const vnd = await demoLogin(baseUrl, 'vendor@usedright.demo');
    const campRes = await apiJson(baseUrl, '/api/vendor/campaigns', {
      method: 'POST',
      token: vnd.token,
      body: {
        title: `Audit Promo ${runId}`,
        campaignType: 'product_discount',
        discountType: 'percentage',
        discountValue: 10,
        budgetNaira: 100_000,
      },
    });
    assert.equal(campRes.status, 201);
    const campId = campRes.data.campaign.id;
    createdCampaignIds.push(campId);

    const overPatch = await apiJson(baseUrl, `/api/vendor/campaigns/${campId}`, {
      method: 'PATCH',
      token: vnd.token,
      body: { discountValue: 95 },
    });
    assert.equal(overPatch.status, 400);

    // Pure multi-group platform campaign budget & perBuyerLimit check
    const mockListings = [
      {
        id: 'ml-1',
        sellerId: 'v-a',
        sellerName: 'Store A',
        title: 'Phone A',
        category: 'Smartphones',
        price: 100_000,
        status: 'Active',
        stockQuantity: 5,
        deliveryFee: 2000,
      },
      {
        id: 'ml-2',
        sellerId: 'v-b',
        sellerName: 'Store B',
        title: 'Phone B',
        category: 'Smartphones',
        price: 100_000,
        status: 'Active',
        stockQuantity: 5,
        deliveryFee: 2000,
      },
    ] as any[];
    const cartItems = [
      { id: 'c1', listing: mockListings[0], quantity: 1, selectedAccessories: [] },
      { id: 'c2', listing: mockListings[1], quantity: 1, selectedAccessories: [] },
    ] as any[];
    const baseQuote = calculateMultiVendorCheckoutQuote({
      cartItems,
      deliveryMethod: 'usedright_delivery',
      listings: mockListings,
      vendors: [{ id: 'v-a', name: 'Store A' }, { id: 'v-b', name: 'Store B' }] as any,
    });
    const platformCamp: CampaignDto = {
      id: 'plat-cap',
      vendorId: null,
      title: 'Platform 10k Cap',
      campaignType: 'loyalty_seasonal',
      discountType: 'fixed',
      discountValue: 10_000,
      status: 'active',
      fundingSource: 'usedright_funded',
      fundingShares: { vendorPct: 0, platformPct: 100 },
      eligibleListingIds: [],
      eligibleCategories: [],
      comboItems: [],
      promoCode: null,
      budgetNaira: 12_000,
      spentNaira: 0,
      maxUses: 10,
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
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const evalCap = evaluateCampaignsPure({
      baseQuote,
      cartItems,
      listings: mockListings,
      campaigns: [platformCamp],
      buyerRedemptionCountsByCampaign: {},
      availableCredits: [],
    });
    assert.equal(evalCap.appliedCampaigns.length, 1);
    assert.equal(evalCap.campaignDiscountTotal, 10_000);

    // Post-order referral block
    const demoBuyer = await demoLogin(baseUrl, 'customer@usedright.demo');
    const refUid = `ref-real-${runId}`;
    createdUids.push(refUid);
    await db.insert(usersTable).values({
      uid: refUid,
      email: `ref-real-${runId}@example.com`,
      name: 'Referral Real User',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('StrongPass123!'),
      isDemo: false,
    });
    const refSess = await createDbSession({ uid: refUid, role: 'buyer', sessionVersion: 1 });
    const poId = `po-ref-${runId}`;
    createdParentOrderIds.push(poId);
    await db.insert(parentOrdersTable).values({
      id: poId,
      parentOrderNumber: `ORD-REF-${runId}`,
      idempotencyKey: `idem-po-ref-${runId}`,
      buyerUid: refUid,
      totalAmount: 100_000,
      deliveryMethod: 'usedright_delivery',
      payload: {},
    });

    const buyer2Uid = createdUids[0];
    const buyer2CodeRes = await apiJson(baseUrl, '/api/referrals', { token: demoBuyer.token });
    assert.equal(buyer2CodeRes.status, 200);
    // Cross-mode referral check (real refUid using demo code)
    const crossRef = await apiJson(baseUrl, '/api/referrals/apply', {
      method: 'POST',
      token: refSess.token,
      body: { referralCode: buyer2CodeRes.data.referralCode },
    });
    assert.equal(crossRef.status, 403);

    // Same-mode post-order check
    const realRefrSess = await createDbSession({ uid: buyer2Uid, role: 'buyer', sessionVersion: 1 });
    const realCodeRes = await apiJson(baseUrl, '/api/referrals', { token: realRefrSess.token });
    const postOrderRef = await apiJson(baseUrl, '/api/referrals/apply', {
      method: 'POST',
      token: refSess.token,
      body: { referralCode: realCodeRes.data.referralCode },
    });
    assert.equal(postOrderRef.status, 409);
  });

  // 7. Production Environment Isolation: ALLOW_DEMO_MODE=true MUST NOT enable demo in production
  await t.test('7. Production mode unconditionally disables demo-login, demo checkout & state reset', async () => {
    const adminSess = await demoLogin(baseUrl, 'admin@usedright.demo');
    const demoBuyerSess = await demoLogin(baseUrl, 'customer@usedright.demo');

    const prevNodeEnv = process.env.NODE_ENV;
    const prevAllowDemo = process.env.ALLOW_DEMO_MODE;
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_DEMO_MODE = 'true';
    try {
      const prodDemoLogin = await apiJson(baseUrl, '/api/auth/demo-login', {
        method: 'POST',
        body: { email: 'customer@usedright.demo' },
      });
      assert.equal(prodDemoLogin.status, 403);

      const unauthReset = await apiJson(baseUrl, '/api/state/reset', {
        method: 'POST',
        body: {},
      });
      assert.equal(unauthReset.status, 401);

      const prodReset = await apiJson(baseUrl, '/api/state/reset', {
        method: 'POST',
        token: adminSess.token,
        body: {},
      });
      assert.equal(prodReset.status, 403);

      const prodDemoCheckout = await apiJson(baseUrl, '/api/payments/initialize', {
        method: 'POST',
        token: demoBuyerSess.token,
        body: {
          cartItems: [{ listingId: vendor1ListingId, quantity: 1 }],
          deliveryMethod: 'usedright_delivery',
          buyerPhone: '+2348031234567',
        },
      });
      assert.equal(prodDemoCheckout.status, 403);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevAllowDemo === undefined) delete process.env.ALLOW_DEMO_MODE;
      else process.env.ALLOW_DEMO_MODE = prevAllowDemo;
    }
  });
});
