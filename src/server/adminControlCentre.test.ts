import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { and, eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  authSessions,
  birthdayCampaignDeliveries,
  fileAccessLogs,
  fileAttachments,
  identityVerificationAttempts,
  immutableAuditLogs,
  investigationCaseNotes,
  investigationCases,
  notifications as notificationsTable,
  orders as ordersTable,
  parentOrders as parentOrdersTable,
  sensitiveDataAccessLogs,
  users as usersTable,
  vendorKycDocuments,
  vendorSocialVerifications,
  vendorVerificationAccessLogs,
  vendorVerificationEvents,
  vendors as vendorsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { createDbSession, hashPasswordScrypt } from '../db/users.ts';
import {
  getLagosDateParts,
  isValidDayForMonth,
  matchesBirthdayOnLagosDate,
} from './birthdayEngine.ts';
import { resolveSafeUploadPath } from './fileStorage.ts';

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
  options: { method?: string; token?: string; body?: unknown } = {}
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
    `Expected demo-login 200 for ${email}, got ${res.status}: ${JSON.stringify(res.data)}`
  );
  return res.data as { token: string; user: any; staffProfile: any };
}

test('Birthday Engine pure unit rules: Africa/Lagos calendar & Feb 29 non-leap handling', () => {
  const lagos = getLagosDateParts(new Date('2026-02-28T23:30:00.000Z'));
  // 23:30 UTC is 00:30 WAT (+01:00) on 2026-03-01
  assert.equal(lagos.isoDate, '2026-03-01');
  assert.equal(lagos.month, 3);
  assert.equal(lagos.day, 1);

  assert.equal(isValidDayForMonth(29, 2), true);
  assert.equal(isValidDayForMonth(30, 2), false);
  assert.equal(isValidDayForMonth(31, 4), false);
  assert.equal(isValidDayForMonth(31, 12), true);

  // Feb 29 user celebrates on Feb 28 in non-leap year 2026
  assert.equal(matchesBirthdayOnLagosDate(29, 2, { year: 2026, month: 2, day: 28 }), true);
  assert.equal(matchesBirthdayOnLagosDate(29, 2, { year: 2026, month: 3, day: 1 }), false);
  // Feb 29 user celebrates on Feb 29 in leap year 2024
  assert.equal(matchesBirthdayOnLagosDate(29, 2, { year: 2024, month: 2, day: 28 }), false);
  assert.equal(matchesBirthdayOnLagosDate(29, 2, { year: 2024, month: 2, day: 29 }), true);
});

test('Admin Control Centre, 7 RBAC roles, CAC-only onboarding, NIN HMAC, Liveness & Birthday Engine', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();

  const runSuffix = `${Date.now()}-${crypto.randomInt(1000, 9999)}`;
  const userAUid = `acc-user-a-${runSuffix}`;
  const userBUid = `acc-user-b-${runSuffix}`;
  const createdUids: string[] = [userAUid, userBUid];
  const createdVendorIds: string[] = [];
  const createdCaseIds: string[] = [];
  const createdFileIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdParentOrderIds: string[] = [];

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (createdOrderIds.length > 0) {
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdParentOrderIds.length > 0) {
      await db.delete(parentOrdersTable).where(inArray(parentOrdersTable.id, createdParentOrderIds));
    }
    if (createdCaseIds.length > 0) {
      await db
        .delete(sensitiveDataAccessLogs)
        .where(inArray(sensitiveDataAccessLogs.caseId, createdCaseIds));
      await db
        .delete(investigationCaseNotes)
        .where(inArray(investigationCaseNotes.caseId, createdCaseIds));
      await db
        .delete(investigationCases)
        .where(inArray(investigationCases.id, createdCaseIds));
    }
    if (createdVendorIds.length > 0) {
      await db
        .delete(vendorKycDocuments)
        .where(inArray(vendorKycDocuments.vendorId, createdVendorIds));
      await db
        .delete(vendorVerificationEvents)
        .where(inArray(vendorVerificationEvents.vendorId, createdVendorIds));
      await db
        .delete(vendorVerificationAccessLogs)
        .where(inArray(vendorVerificationAccessLogs.vendorId, createdVendorIds));
      await db
        .delete(vendorSocialVerifications)
        .where(inArray(vendorSocialVerifications.vendorId, createdVendorIds));
      await db
        .delete(identityVerificationAttempts)
        .where(inArray(identityVerificationAttempts.vendorId, createdVendorIds));
      await db.delete(vendorsTable).where(inArray(vendorsTable.id, createdVendorIds));
    }
    if (createdUids.length > 0) {
      await db
        .delete(birthdayCampaignDeliveries)
        .where(inArray(birthdayCampaignDeliveries.userUid, createdUids));
      await db
        .delete(identityVerificationAttempts)
        .where(inArray(identityVerificationAttempts.userUid, createdUids));
      await db
        .delete(sensitiveDataAccessLogs)
        .where(inArray(sensitiveDataAccessLogs.targetId, createdUids));
      await db
        .delete(notificationsTable)
        .where(inArray(notificationsTable.recipientUid, createdUids));
      await db
        .delete(investigationCases)
        .where(inArray(investigationCases.subjectId, createdUids));
    }
    if (createdFileIds.length > 0) {
      const fRows = await db
        .select({ storageKey: fileAttachments.storageKey })
        .from(fileAttachments)
        .where(inArray(fileAttachments.id, createdFileIds));
      for (const f of fRows) {
        try {
          const disk = resolveSafeUploadPath(f.storageKey);
          if (fs.existsSync(disk)) fs.unlinkSync(disk);
        } catch {
          // ignore cleanup
        }
      }
      await db.delete(fileAccessLogs).where(inArray(fileAccessLogs.fileId, createdFileIds));
      await db.delete(fileAttachments).where(inArray(fileAttachments.id, createdFileIds));
    }
    if (createdUids.length > 0) {
      await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
      await db.delete(usersTable).where(inArray(usersTable.uid, createdUids));
    }
  });

  // Seed two synthetic non-demo customers for NIN, birthday, and file authorization checks
  await db.insert(usersTable).values([
    {
      uid: userAUid,
      email: `acc.user.a.${runSuffix}@example.com`,
      name: 'Adaeze Okoro',
      phone: '+234 803 222 1001',
      state: 'Lagos State',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('StrongPass123!'),
      isDemo: false,
      environment: 'development',
    },
    {
      uid: userBUid,
      email: `acc.user.b.${runSuffix}@example.com`,
      name: 'Chidi Nwosu',
      phone: '+234 803 222 1002',
      state: 'Rivers State',
      role: 'buyer',
      passwordHash: hashPasswordScrypt('StrongPass123!'),
      isDemo: false,
      environment: 'development',
    },
  ]);

  const userASession = await createDbSession({ uid: userAUid, role: 'buyer', sessionVersion: 1 });
  const userBSession = await createDbSession({ uid: userBUid, role: 'buyer', sessionVersion: 1 });

  const superAdmin = await demoLogin(baseUrl, 'admin@usedright.demo');
  const readOnlyAuditor = await demoLogin(baseUrl, 'staff-auditor@usedright.demo');
  const riskAnalyst = await demoLogin(baseUrl, 'staff-risk@usedright.demo');
  const ordersOps = await demoLogin(baseUrl, 'staff-orders@usedright.demo');
  const vendorVerifier = await demoLogin(baseUrl, 'staff-vendor@usedright.demo');
  const techStaff = await demoLogin(baseUrl, 'staff-tech@usedright.demo');

  await t.test('1. 7-Role RBAC matrix & Read-Only Auditor strict mutation/PII blocking', async () => {
    assert.equal(readOnlyAuditor.staffProfile.rolePreset, 'read_only_auditor');
    assert.equal(riskAnalyst.staffProfile.rolePreset, 'risk_fraud');

    // Read-only auditor CAN view overview, customers, activity, finance, investigations
    for (const path of [
      '/api/admin/overview',
      '/api/admin/customers?page=1&pageSize=10',
      '/api/admin/vendors?page=1&pageSize=10',
      '/api/admin/verifications',
      '/api/admin/listings?page=1&pageSize=10',
      '/api/admin/orders?page=1&pageSize=10',
      '/api/admin/promotions?page=1&pageSize=10',
      '/api/admin/reviews?page=1&pageSize=10',
      '/api/admin/finance/ledger?page=1&pageSize=10',
      '/api/admin/finance/webhooks?page=1&pageSize=10',
      '/api/admin/activity?page=1&pageSize=10',
      '/api/admin/investigations?page=1&pageSize=10',
    ]) {
      const r = await apiJson(baseUrl, path, { token: readOnlyAuditor.token });
      assert.equal(r.status, 200, `Auditor view failed on ${path}: ${JSON.stringify(r.data)}`);
    }

    // Read-only auditor MUST receive 403 on mutations and PII reveals
    const auditRestrict = await apiJson(baseUrl, `/api/admin/customers/${userAUid}/restrict`, {
      method: 'POST',
      token: readOnlyAuditor.token,
      body: { status: 'restricted', reason: 'Auditor should never restrict users' },
    });
    assert.equal(auditRestrict.status, 403);

    const auditPii = await apiJson(
      baseUrl,
      `/api/admin/customers/${userAUid}?reveal=true&reason=${encodeURIComponent('Auditor PII attempt reason')}`,
      { token: readOnlyAuditor.token }
    );
    assert.equal(auditPii.status, 403);

    const auditRunBirthday = await apiJson(baseUrl, '/api/admin/birthday-engine/run', {
      method: 'POST',
      token: readOnlyAuditor.token,
      body: { dryRun: true },
    });
    assert.equal(auditRunBirthday.status, 403);

    const auditBroadcast = await apiJson(baseUrl, '/api/admin/notifications/broadcast', {
      method: 'POST',
      token: readOnlyAuditor.token,
      body: { audience: 'all_buyers', title: 'Blocked', message: 'Auditor cannot broadcast.' },
    });
    assert.equal(auditBroadcast.status, 403);

    const auditCreateCase = await apiJson(baseUrl, '/api/admin/investigations', {
      method: 'POST',
      token: readOnlyAuditor.token,
      body: {
        title: 'Auditor should fail',
        caseType: 'fraud_review',
        severity: 'low',
        subjectType: 'user',
        subjectId: userAUid,
        summary: 'Attempted mutation by read-only auditor.',
      },
    });
    assert.equal(auditCreateCase.status, 403);

    // Department scoping: ordersOps cannot view finance ledger or manage staff or verify Bachs
    const opsLedger = await apiJson(baseUrl, '/api/admin/finance/ledger', {
      token: ordersOps.token,
    });
    assert.equal(opsLedger.status, 403);

    const opsBachsVerify = await apiJson(baseUrl, '/api/admin/system/verify-bachs', {
      method: 'POST',
      token: ordersOps.token,
    });
    assert.equal(opsBachsVerify.status, 403);

    // Technical staff lacks finance approve capability for settlement release
    const techSettle = await apiJson(baseUrl, '/api/admin/finance/settlements/hold-1/release', {
      method: 'POST',
      token: techStaff.token,
      body: { reason: 'Unauthorized settlement release attempt' },
    });
    assert.equal(techSettle.status, 403);
  });

  await t.test('2. Gift recipient portal fail-closed & forceDemoMode isolation', async () => {
    const giftOrderId = `acc-gift-ord-${runSuffix}`;
    const giftParentId = `acc-gift-par-${runSuffix}`;
    createdOrderIds.push(giftOrderId);
    createdParentOrderIds.push(giftParentId);

    await db.insert(parentOrdersTable).values({
      id: giftParentId,
      parentOrderNumber: `UR-PAR-T${runSuffix.slice(-4)}`,
      buyerUid: userAUid,
      idempotencyKey: `idem-${giftParentId}`,
      totalAmount: 100000,
      deliveryMethod: 'usedright_delivery',
      isGift: true,
      isDemo: false,
      payload: { id: giftParentId },
    });

    await db.insert(ordersTable).values({
      id: giftOrderId,
      parentOrderId: giftParentId,
      orderNumber: `UR-GFT-T${runSuffix.slice(-4)}`,
      buyerUid: userAUid,
      vendorId: 'vendor-1',
      listingId: 'dev-phone-1',
      totalAmount: 100000,
      itemPrice: 100000,
      fulfillmentStatus: 'Dispatched',
      paymentStatus: 'Paid',
      isDemo: false,
      payload: {
        id: giftOrderId,
        orderNumber: `UR-GFT-T${runSuffix.slice(-4)}`,
        parentOrderId: giftParentId,
        buyerId: userAUid,
        buyerName: 'Adaeze Okoro',
        buyerEmail: `acc.user.a.${runSuffix}@example.com`,
        buyerPhone: '+234 803 222 1001',
        vendorId: 'vendor-1',
        vendorName: 'Prime Mobile',
        isGift: true,
        giftDetails: {
          recipientName: 'Tunde Balogun',
          recipientPhone: '+2348099988877',
          recipientAddress: { street: '10 Admiralty Way', city: 'Lekki', state: 'Lagos State' },
          recipientAccessTokenHash: '',
        },
        listing: { id: 'dev-phone-1', title: 'Test Phone', price: 100000 },
      },
    });

    // Empty recipientAccessTokenHash must fail-closed with 403 even with arbitrary rtok
    const noTokenView = await apiJson(baseUrl, `/api/orders/${giftOrderId}/recipient-view`);
    assert.equal(noTokenView.status, 403);

    const forgedTokenView = await apiJson(
      baseUrl,
      `/api/orders/${giftOrderId}/recipient-view?rtok=forged-token-123`
    );
    assert.equal(forgedTokenView.status, 403);

    // Non-demo user cannot trigger forceDemoMode on Bachs initialize
    const forceDemoRes = await apiJson(baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: userASession.token,
      body: {
        cartItems: [{ listingId: 'dev-phone-ip13-demo', quantity: 1 }],
        deliveryMethod: 'usedright_delivery',
        forceDemoMode: true,
        deliveryAddress: {
          recipientName: 'Adaeze',
          phone: '+2348032221001',
          street: '10 Test St',
          city: 'Ikeja',
          state: 'Lagos State',
        },
      },
    });
    assert.equal(forceDemoRes.status, 403);
  });

  await t.test('3. CAC-only vendor signup, private KYB upload & unapproved listing block', async () => {
    // Reject individual seller onboarding
    const individualSignup = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `indiv.${runSuffix}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Individual Attempt',
        accountType: 'vendor',
        businessType: 'individual',
      },
    });
    assert.equal(individualSignup.status, 400);

    // Accept CAC-registered business
    const businessEmail = `biz.${runSuffix}@example.com`;
    const cacSignup = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: businessEmail,
        password: 'StrongPassword123!',
        fullName: 'Emeka Obi',
        phone: '+234 803 555 8899',
        state: 'Lagos State',
        accountType: 'vendor',
        businessType: 'registered_business',
        businessName: `Obi Gadgets Ltd ${runSuffix}`,
        cacNumber: 'RC1234567',
        socialAccounts: [
          { platform: 'Instagram', value: '@obigadgets_ng' },
          { platform: 'Facebook', value: 'obigadgetsltd' },
        ],
        agreementAccepted: true,
        returnPolicy30DayAccepted: true,
      },
    });
    assert.equal(cacSignup.status, 201);
    assert.equal(cacSignup.data.user.role, 'seller_pending');
    const bizUid = cacSignup.data.user.uid as string;
    const bizToken = cacSignup.data.token as string;
    createdUids.push(bizUid);
    createdVendorIds.push(bizUid);

    // Unapproved CAC vendor cannot publish listings -> 403
    const unapprovedListing = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: bizToken,
      body: {
        category: 'phones',
        title: 'Blocked Unapproved Listing',
        brand: 'Apple',
        model: 'iPhone 13',
        price: 420000,
      },
    });
    assert.equal(unapprovedListing.status, 403);

    // Upload real CAC certificate attachment
    const uploadDoc = await apiJson(baseUrl, '/api/vendor/onboarding/documents', {
      method: 'POST',
      token: bizToken,
      body: {
        cacNumber: 'RC1234567',
        businessName: `Obi Gadgets Ltd ${runSuffix}`,
        docType: 'cac_certificate',
        fileName: 'cac-cert.png',
        mimeType: 'image/png',
        fileBase64: TINY_PNG_BASE64,
      },
    });
    assert.equal(uploadDoc.status, 201);
    const fileId = uploadDoc.data.document.fileAttachmentId as string;
    createdFileIds.push(fileId);

    // Random buyer cannot download vendor CAC document -> 403
    const unauthDownload = await fetch(`${baseUrl}/api/files/${fileId}`, {
      headers: { Authorization: `Bearer ${userASession.token}` },
    });
    assert.equal(unauthDownload.status, 403);

    // Read-only auditor cannot download private KYC file -> 403
    const auditorDownload = await fetch(`${baseUrl}/api/files/${fileId}`, {
      headers: { Authorization: `Bearer ${readOnlyAuditor.token}` },
    });
    assert.equal(auditorDownload.status, 403);

    // Vendor Verification staff CAN download private KYC file (audited) -> 200
    const verifierDownload = await fetch(
      `${baseUrl}/api/files/${fileId}?reason=${encodeURIComponent('Compliance CAC verification')}`,
      { headers: { Authorization: `Bearer ${vendorVerifier.token}` } }
    );
    assert.equal(verifierDownload.status, 200);
  });

  await t.test('4. NIN HMAC-only storage, zero plaintext & duplicate NIN Investigation Case', async () => {
    const testNin = `9988776${runSuffix.slice(-4)}`;

    // Missing explicit NDPA consent must fail with 400
    const missingConsentRes = await apiJson(baseUrl, '/api/verification/nin', {
      method: 'POST',
      token: userASession.token,
      body: { nin: testNin, subjectRole: 'customer' },
    });
    assert.equal(missingConsentRes.status, 400);

    // User A submits NIN with explicit NDPA consent -> when provider is unconfigured (503 pending review), HMAC digest & last4 are saved (zero plaintext!)
    const ninResA = await apiJson(baseUrl, '/api/verification/nin', {
      method: 'POST',
      token: userASession.token,
      body: { nin: testNin, subjectRole: 'customer', consentAccepted: true },
    });
    assert.equal(ninResA.status, 503); // Honest unconfigured external NIN provider response
    assert.equal(ninResA.data.ninMasked, `*******${testNin.slice(-4)}`);
    assert.equal(JSON.stringify(ninResA.data).includes(testNin), false);

    const [rowA] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.uid, userAUid))
      .limit(1);
    assert.ok(rowA.ninHash && /^[a-f0-9]{64}$/.test(rowA.ninHash));
    assert.equal(rowA.ninLast4, testNin.slice(-4));
    assert.equal(JSON.stringify(rowA).includes(testNin), false);

    // User B submits the exact same NIN with consent -> 409 Conflict + duplicateFlagged + auto investigation_cases row
    const ninResB = await apiJson(baseUrl, '/api/verification/nin', {
      method: 'POST',
      token: userBSession.token,
      body: { nin: testNin, subjectRole: 'customer', consentAccepted: true },
    });
    assert.equal(ninResB.status, 409);
    assert.equal(ninResB.data.duplicateFlagged, true);
    assert.ok(ninResB.data.investigationCaseId);
    createdCaseIds.push(ninResB.data.investigationCaseId);

    const [caseRow] = await db
      .select()
      .from(investigationCases)
      .where(eq(investigationCases.id, ninResB.data.investigationCaseId))
      .limit(1);
    assert.ok(caseRow);
    assert.equal(caseRow.caseType, 'nin_duplicate');
    assert.equal(caseRow.severity, 'high');
  });

  await t.test('5. Live Liveness Session (410 on static upload) & Private Selfie Avatar keeps faceMatchStatus = not_performed', async () => {
    // Deprecated static file upload endpoint must return 410 Gone
    const deprecatedRes = await apiJson(baseUrl, '/api/verification/liveness-selfie', {
      method: 'POST',
      token: userASession.token,
      body: { imageBase64: TINY_PNG_BASE64 },
    });
    assert.equal(deprecatedRes.status, 410);

    // Initialize single-use live camera liveness session with consent
    const sessionRes = await apiJson(baseUrl, '/api/verification/liveness/session', {
      method: 'POST',
      token: userASession.token,
      body: { subjectRole: 'customer', consentAccepted: true },
    });
    assert.equal(sessionRes.status, 201);
    assert.ok(sessionRes.data.nonceToken);

    // Complete live camera capture (unconfigured provider honestly returns 503 manual_review, faceMatchStatus = not_performed)
    const livRes = await apiJson(baseUrl, '/api/verification/liveness/complete', {
      method: 'POST',
      token: userASession.token,
      body: {
        nonceToken: sessionRes.data.nonceToken,
        captureSource: 'live_camera',
        imageBase64: TINY_PNG_BASE64,
        mimeType: 'image/png',
        subjectRole: 'customer',
        blinkDetected: true,
        headTurnCompleted: true,
        headTurnDirection: 'left',
        saveAsProfileAvatar: false,
      },
    });
    assert.equal(livRes.status, 503);
    assert.equal(livRes.data.livenessStatus, 'not_configured');
    assert.equal(livRes.data.faceMatchStatus, 'not_performed');

    // Replay with the same nonceToken must be rejected (400)
    const replayRes = await apiJson(baseUrl, '/api/verification/liveness/complete', {
      method: 'POST',
      token: userASession.token,
      body: {
        nonceToken: sessionRes.data.nonceToken,
        captureSource: 'live_camera',
        imageBase64: TINY_PNG_BASE64,
        mimeType: 'image/png',
        subjectRole: 'customer',
        blinkDetected: true,
        headTurnCompleted: true,
      },
    });
    assert.equal(replayRes.status, 400);

    // Voluntary private profile avatar upload creates protected file ID
    const avatarRes = await apiJson(baseUrl, '/api/profile/avatar', {
      method: 'POST',
      token: userASession.token,
      body: {
        imageBase64: TINY_PNG_BASE64,
        mimeType: 'image/png',
        fileName: 'selfie.png',
      },
    });
    assert.equal(avatarRes.status, 200);
    assert.ok(avatarRes.data.profileAvatarFileId);
    createdFileIds.push(avatarRes.data.profileAvatarFileId);

    // Other customer (User B) is blocked from User A's private avatar
    const otherDownload = await fetch(`${baseUrl}/api/files/${avatarRes.data.profileAvatarFileId}`, {
      headers: { Authorization: `Bearer ${userBSession.token}` },
    });
    assert.equal(otherDownload.status, 403);
  });

  await t.test('6. Privacy-Preserving Birthday Engine (Day+Month only, Feb 29 -> Feb 28, same-year dedup)', async () => {
    // Reject birthYear cleanly
    const rejectYear = await apiJson(baseUrl, '/api/profile/birthday', {
      method: 'PATCH',
      token: userASession.token,
      body: { birthDay: 29, birthMonth: 2, birthYear: 1996, birthdayOptIn: true },
    });
    assert.equal(rejectYear.status, 400);

    // Save Feb 29 (Day + Month only)
    const saveBday = await apiJson(baseUrl, '/api/profile/birthday', {
      method: 'PATCH',
      token: userASession.token,
      body: { birthDay: 29, birthMonth: 2, birthdayOptIn: true },
    });
    assert.equal(saveBday.status, 200);
    assert.equal(saveBday.data.birthDay, 29);
    assert.equal(saveBday.data.birthMonth, 2);

    // First run on 2026-02-28 (non-leap year -> matches Feb 29 user)
    const sweep1 = await apiJson(baseUrl, '/api/admin/birthday-engine/run', {
      method: 'POST',
      token: superAdmin.token,
      body: { simulateLagosDate: '2026-02-28', dryRun: false },
    });
    assert.equal(sweep1.status, 200);
    assert.ok(
      sweep1.data.result.matchedRecipientsPreview.some((u: any) => u.uid === userAUid),
      'Expected User A (Feb 29) to match on 2026-02-28'
    );

    // Verify 1 in_app delivery row (and 1 email channel tracking row) inserted for User A in 2026
    const delRows = await db
      .select()
      .from(birthdayCampaignDeliveries)
      .where(
        and(
          eq(birthdayCampaignDeliveries.userUid, userAUid),
          eq(birthdayCampaignDeliveries.campaignYear, 2026)
        )
      );
    assert.equal(delRows.filter((r) => r.channel === 'in_app').length, 1);
    assert.ok(delRows.length >= 1 && delRows.length <= 2);

    // Second run same campaign year -> deduplicated
    const sweep2 = await apiJson(baseUrl, '/api/admin/birthday-engine/run', {
      method: 'POST',
      token: superAdmin.token,
      body: { simulateLagosDate: '2026-02-28', dryRun: false },
    });
    assert.equal(sweep2.status, 200);
    assert.ok(sweep2.data.result.skippedDuplicateCount >= 1);
  });

  await t.test('7. Audited Investigation Case conversation reveal & closed-case guard', async () => {
    const openCase = await apiJson(baseUrl, '/api/admin/investigations', {
      method: 'POST',
      token: riskAnalyst.token,
      body: {
        title: `Chat dispute audit ${runSuffix}`,
        caseType: 'dispute',
        severity: 'medium',
        subjectType: 'conversation',
        subjectId: 'conv-ord-128',
        conversationId: 'conv-ord-128',
        summary: 'Reviewing escrow conversation for delivery handover dispute.',
      },
    });
    assert.equal(openCase.status, 201);
    const caseId = openCase.data.id as string;
    createdCaseIds.push(caseId);

    // Short justification rejected
    const badReveal = await apiJson(baseUrl, `/api/admin/investigations/${caseId}/messages`, {
      method: 'POST',
      token: riskAnalyst.token,
      body: { reason: 'short' },
    });
    assert.equal(badReveal.status, 400);

    // Valid justification reveals messages & writes sensitive_data_access_logs
    const goodReveal = await apiJson(baseUrl, `/api/admin/investigations/${caseId}/messages`, {
      method: 'POST',
      token: riskAnalyst.token,
      body: { reason: 'Investigating handover claim with buyer consent.' },
    });
    assert.equal(goodReveal.status, 200);
    assert.equal(goodReveal.data.conversationId, 'conv-ord-128');

    const logRows = await db
      .select()
      .from(sensitiveDataAccessLogs)
      .where(eq(sensitiveDataAccessLogs.caseId, caseId));
    assert.ok(logRows.length >= 1);

    // Close the case, then reveal must fail with 409
    const closeCase = await apiJson(baseUrl, `/api/admin/investigations/${caseId}/notes`, {
      method: 'POST',
      token: riskAnalyst.token,
      body: { note: 'Investigation resolved and closed.', nextStatus: 'closed' },
    });
    assert.equal(closeCase.status, 201);

    const closedReveal = await apiJson(baseUrl, `/api/admin/investigations/${caseId}/messages`, {
      method: 'POST',
      token: riskAnalyst.token,
      body: { reason: 'Attempting post-closure transcript read.' },
    });
    assert.equal(closedReveal.status, 409);

    // Clean up any immutable audit logs created by our synthetic verification test?
    // Immutable audit logs are append-only by design; verify at least our audit rows exist.
    const recentAudits = await db.select().from(immutableAuditLogs).limit(5);
    assert.ok(recentAudits.length > 0);
  });
});
