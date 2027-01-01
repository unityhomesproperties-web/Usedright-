import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  authSessions,
  backgroundJobs,
  fileAccessLogs,
  fileAttachments,
  immutableAuditLogs,
  inventoryReservations,
  ledgerEntries,
  ledgerJournals,
  listings as listingsTable,
  makerCheckerApprovals,
  notifications as notificationsTable,
  orders as ordersTable,
  passwordResetTokens,
  paymentSessions,
  rateLimitBuckets,
  refundRequests,
  users as usersTable,
  vendorBankChangeRequests,
  vendors as vendorsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import {
  getDoubleEntryReconciliationStatus,
  postBalancedJournal,
  SYSTEM_LEDGER_ACCOUNTS,
} from './accounting.ts';
import { storeFileAttachment, UPLOADS_ROOT_DIR } from './fileStorage.ts';
import { PostgresJobQueueDriver } from './jobQueue.ts';
import { checkPgRateLimit } from './rateLimit.ts';

async function apiJson(
  baseUrl: string,
  routePath: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${routePath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data };
}

async function startServerInstance() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('Phase 3 Production Launch Gate: Discrepancy Patches, Multi-Instance Concurrency & Privacy', async (t) => {
  await ensureDatabaseSeeded();

  const runId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const serverA = await startServerInstance();
  const serverB = await startServerInstance();

  const createdUids: string[] = [];
  const createdVendorIds: string[] = [];
  const createdListingIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPaymentRefs: string[] = [];
  const createdRefundIds: string[] = [];
  const createdApprovalIds: string[] = [];
  const createdBankReqIds: string[] = [];
  const createdJournalIds: string[] = [];
  const createdFileIds: string[] = [];
  const createdFileKeys: string[] = [];
  const createdJobIds: string[] = [];
  const createdRateLimitKeys: string[] = [];

  t.after(async () => {
    await serverA.close();
    await serverB.close();

    if (createdJobIds.length > 0) {
      await db.delete(backgroundJobs).where(inArray(backgroundJobs.id, createdJobIds));
    }
    if (createdRefundIds.length > 0) {
      await db.delete(refundRequests).where(inArray(refundRequests.id, createdRefundIds));
    }
    if (createdJournalIds.length > 0) {
      await db.delete(ledgerEntries).where(inArray(ledgerEntries.journalId, createdJournalIds));
      await db.delete(ledgerJournals).where(inArray(ledgerJournals.id, createdJournalIds));
    }
    if (createdPaymentRefs.length > 0) {
      await db
        .delete(inventoryReservations)
        .where(inArray(inventoryReservations.sessionReference, createdPaymentRefs));
      await db
        .delete(paymentSessions)
        .where(inArray(paymentSessions.reference, createdPaymentRefs));
    }
    if (createdBankReqIds.length > 0) {
      await db
        .delete(vendorBankChangeRequests)
        .where(inArray(vendorBankChangeRequests.id, createdBankReqIds));
    }
    if (createdApprovalIds.length > 0) {
      await db
        .delete(makerCheckerApprovals)
        .where(inArray(makerCheckerApprovals.id, createdApprovalIds));
    }
    if (createdOrderIds.length > 0) {
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdListingIds.length > 0) {
      await db
        .delete(inventoryReservations)
        .where(inArray(inventoryReservations.listingId, createdListingIds));
      await db.delete(listingsTable).where(inArray(listingsTable.id, createdListingIds));
    }
    if (createdVendorIds.length > 0) {
      await db
        .delete(vendorBankChangeRequests)
        .where(inArray(vendorBankChangeRequests.vendorId, createdVendorIds));
      await db.delete(vendorsTable).where(inArray(vendorsTable.id, createdVendorIds));
    }
    if (createdFileIds.length > 0) {
      await db.delete(fileAccessLogs).where(inArray(fileAccessLogs.fileId, createdFileIds));
      await db.delete(fileAttachments).where(inArray(fileAttachments.id, createdFileIds));
    }
    for (const key of createdFileKeys) {
      const p = path.join(UPLOADS_ROOT_DIR, key);
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    }
    if (createdRateLimitKeys.length > 0) {
      await db
        .delete(rateLimitBuckets)
        .where(inArray(rateLimitBuckets.key, createdRateLimitKeys));
    }
    if (createdUids.length > 0) {
      await db.delete(notificationsTable).where(inArray(notificationsTable.recipientUid, createdUids));
      await db.delete(passwordResetTokens).where(inArray(passwordResetTokens.userUid, createdUids));
      await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
      await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.actorId, createdUids));
      await db.delete(usersTable).where(inArray(usersTable.uid, createdUids));
    }
  });

  const superAdminLogin = await apiJson(serverA.baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'admin@usedright.demo' },
  });
  assert.equal(superAdminLogin.status, 200);
  const superAdminToken = superAdminLogin.data.token as string;

  const makerLogin = await apiJson(serverA.baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'staff-finance@usedright.demo' },
  });
  assert.equal(makerLogin.status, 200);
  const makerToken = makerLogin.data.token as string;

  const checkerLogin = await apiJson(serverB.baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'staff-finance-checker@usedright.demo' },
  });
  assert.equal(checkerLogin.status, 200);
  const checkerToken = checkerLogin.data.token as string;

  await t.test('1. DATABASE_URL config check & legacy refund bypass closed (202 queued)', async () => {
    // Verify DATABASE_URL detection works even when SQL_* vars are cleared
    const saved = {
      DATABASE_URL: process.env.DATABASE_URL,
      SQL_HOST: process.env.SQL_HOST,
      SQL_USER: process.env.SQL_USER,
      SQL_PASSWORD: process.env.SQL_PASSWORD,
      SQL_DB_NAME: process.env.SQL_DB_NAME,
    };
    try {
      delete process.env.SQL_HOST;
      delete process.env.SQL_USER;
      delete process.env.SQL_PASSWORD;
      delete process.env.SQL_DB_NAME;
      process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/urplug_test';
      assert.equal(isDatabaseConfigured(), true);
      delete process.env.DATABASE_URL;
      assert.equal(isDatabaseConfigured(), false);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // Legacy POST /api/admin/finance/refunds must queue in refund_requests (202) and NOT mutate order to Refunded
    const [sampleListing] = await db
      .select({ id: listingsTable.id, vendorId: listingsTable.vendorId })
      .from(listingsTable)
      .limit(1);
    assert.ok(sampleListing);
    const orderId = `p3-ord-${runId}`;
    createdOrderIds.push(orderId);
    await db.insert(ordersTable).values({
      id: orderId,
      orderNumber: `P3-${runId.slice(-8).toUpperCase()}`,
      vendorId: sampleListing.vendorId,
      buyerUid: 'p3-buyer-legacy-ref',
      listingId: sampleListing.id,
      fulfillmentStatus: 'Paid / Confirmed',
      paymentStatus: 'paid',
      totalAmount: 15000,
      itemPrice: 15000,
      payload: {
        id: orderId,
        orderNumber: `P3-${runId.slice(-8).toUpperCase()}`,
        buyerId: 'p3-buyer-legacy-ref',
        buyerUid: 'p3-buyer-legacy-ref',
        buyerName: 'Phase 3 Buyer',
        buyerEmail: `p3-legacy-${runId}@example.com`,
        vendorId: sampleListing.vendorId,
        listingId: sampleListing.id,
        listing: { id: sampleListing.id, sellerId: sampleListing.vendorId, title: 'Phase 3 Test Device' },
        fulfillmentStatus: 'Paid / Confirmed',
        paymentStatus: 'Paid',
        status: 'Paid / Confirmed',
        totalAmount: 15000,
        itemPrice: 15000,
        isDemoTransaction: true,
      } as any,
    });

    const legacyRefundRes = await apiJson(serverA.baseUrl, '/api/admin/finance/refunds', {
      method: 'POST',
      token: makerToken,
      body: {
        orderId,
        amountNaira: 15000,
        reason: 'Attempt legacy direct refund bypass check',
      },
    });
    assert.equal(legacyRefundRes.status, 202, JSON.stringify(legacyRefundRes.data));
    assert.equal(legacyRefundRes.data.queuedForApproval, true);
    if (legacyRefundRes.data.refundRequest?.id) {
      createdRefundIds.push(legacyRefundRes.data.refundRequest.id);
    }
    if (legacyRefundRes.data.approval?.id) {
      createdApprovalIds.push(legacyRefundRes.data.approval.id);
    }

    const [orderCheck] = await db.select().from(ordersTable).where(eq(ordersTable.id, orderId));
    assert.notEqual(orderCheck.fulfillmentStatus, 'Refunded');
  });

  await t.test('2. Premature bank-change Checker approval blocked (409) & approval stays pending', async () => {
    const [existingVendor] = await db.select().from(vendorsTable).limit(1);
    assert.ok(existingVendor);
    const vendorId = `p3-vnd-${runId}`;
    createdVendorIds.push(vendorId);
    await db.insert(vendorsTable).values({
      id: vendorId,
      vendorNumber: `VRP-${runId.slice(-6).toUpperCase()}`,
      name: 'Phase 3 Bank Hold Vendor',
      ownerUid: `p3-vnd-owner-${runId}`,
      verificationStatus: 'approved',
      payload: {
        id: vendorId,
        vendorNumber: `VRP-${runId.slice(-6).toUpperCase()}`,
        name: 'Phase 3 Bank Hold Vendor',
        businessName: 'Phase 3 Bank Hold Vendor',
        ownerUid: `p3-vnd-owner-${runId}`,
        location: 'Lagos',
        rating: 5,
        reviewCount: 0,
        isVerified: true,
        verificationStatus: 'approved',
        payoutBankAccount: {
          bankName: 'GTBank',
          bankCode: '058',
          accountName: 'Original Hold Account',
          accountNumber: '0123456789',
          verified: true,
        },
      } as any,
    });

    const approvalId = `p3-bank-app-${runId}`;
    const bankReqId = `p3-bank-req-${runId}`;
    createdApprovalIds.push(approvalId);
    createdBankReqIds.push(bankReqId);
    const futureHold = new Date(Date.now() + 23 * 60 * 60 * 1000);

    await db.insert(makerCheckerApprovals).values({
      id: approvalId,
      actionType: 'vendor_bank_change',
      department: 'finance_payments',
      targetType: 'vendor',
      targetId: vendorId,
      makerUid: `p3-vnd-owner-${runId}`,
      makerName: 'Phase 3 Vendor Owner',
      makerRole: 'vendor',
      beforeState: { bankName: 'GTBank', accountNumberMasked: '******6789' },
      afterState: {
        bankName: 'Access Bank',
        bankCode: '044',
        accountName: 'New Account',
        accountNumber: '0987654321',
        verified: true,
      },
      reason: 'Testing cooling-off block before approval',
      status: 'pending',
    });

    await db.insert(vendorBankChangeRequests).values({
      id: bankReqId,
      vendorId,
      requestedByUid: `p3-vnd-owner-${runId}`,
      bankName: 'Access Bank',
      bankCode: '044',
      accountNumberLast4: '4321',
      accountNumberEncrypted: 'enc-placeholder',
      accountName: 'New Account',
      previousBankLast4: '6789',
      status: 'cooling_off',
      stepUpVerified: true,
      stepUpMethod: 'password',
      coolingOffEndsAt: futureHold,
      approvalId,
    });

    const prematureApprove = await apiJson(serverB.baseUrl, `/api/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      token: checkerToken,
      body: { decision: 'approve', notes: 'Attempting premature approval' },
    });
    assert.equal(prematureApprove.status, 409, JSON.stringify(prematureApprove.data));
    assert.match(String(prematureApprove.data.error || ''), /cooling-off/i);

    const [stillPending] = await db
      .select({ status: makerCheckerApprovals.status })
      .from(makerCheckerApprovals)
      .where(eq(makerCheckerApprovals.id, approvalId));
    assert.equal(stillPending.status, 'pending');
  });

  await t.test('3. Ledger isolation (198 legacy demo rows excluded by default) & reconciliation check', async () => {
    const jid = `p3-jrn-${runId}`;
    createdJournalIds.push(jid);
    await postBalancedJournal({
      journalId: jid,
      transactionRef: `p3-tx-${runId}`,
      journalType: 'order_capture',
      description: 'Phase 3 isolated demo capture journal',
      isDemo: true,
      lines: [
        {
          accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
          entryType: 'debit',
          category: 'order_capture',
          amountNaira: 100750,
          description: 'Gateway clearing debit',
        },
        {
          accountId: SYSTEM_LEDGER_ACCOUNTS.platformFeeRevenue.id,
          entryType: 'credit',
          category: 'customer_service_fee',
          amountNaira: 750,
          description: 'Customer service fee credit',
        },
        {
          accountId: SYSTEM_LEDGER_ACCOUNTS.customerRefunds.id,
          entryType: 'credit',
          category: 'order_capture',
          amountNaira: 100000,
          description: 'Order principal credit',
        },
      ],
    });

    const ledgerDefault = await apiJson(serverA.baseUrl, '/api/admin/finance/ledger?page=1&pageSize=20', {
      token: superAdminToken,
    });
    assert.equal(ledgerDefault.status, 200);
    assert.equal(ledgerDefault.data.includeDemo, false);
    assert.equal(ledgerDefault.data.reconciliation.isBalanced, true);
    assert.ok(ledgerDefault.data.reconciliation.legacySingleSidedDemoRowsCount >= 198);
    const leakedDemo = (ledgerDefault.data.entries?.items || []).some((e: any) => e.isDemo === true);
    assert.equal(leakedDemo, false, 'Default ledger endpoint must not mix demo rows into live view');

    const reconSummary = await apiJson(
      serverB.baseUrl,
      '/api/admin/finance/reconciliation-summary?includeDemo=false',
      { token: superAdminToken }
    );
    assert.equal(reconSummary.status, 200);
    assert.equal(reconSummary.data.doubleEntryReconciliation.isBalanced, true);
    assert.equal(reconSummary.data.doubleEntryReconciliation.unbalancedJournalsCount, 0);

    const directRecon = await getDoubleEntryReconciliationStatus(false);
    assert.equal(directRecon.isBalanced, true);
    assert.ok(directRecon.legacySingleSidedDemoRowsCount >= 198);
  });

  await t.test('4. File upload security: magic bytes, oversized, quarantined/pending download blocks', async () => {
    // Reject renamed executable posing as PDF
    const fakeExe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00This is an executable!', 'binary');
    await assert.rejects(
      () =>
        storeFileAttachment({
          ownerUid: 'p3-file-owner',
          visibility: 'private_case',
          fileName: 'malware.pdf',
          mimeType: 'application/pdf',
          buffer: fakeExe,
        }),
      /signature/i
    );

    // Reject oversized buffer (> 10MB)
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 64, 0x25);
    await assert.rejects(
      () =>
        storeFileAttachment({
          ownerUid: 'p3-file-owner',
          visibility: 'private_case',
          fileName: 'huge.pdf',
          mimeType: 'application/pdf',
          buffer: oversized,
        }),
      /limit/i
    );

    // Reject empty file
    await assert.rejects(
      () =>
        storeFileAttachment({
          ownerUid: 'p3-file-owner',
          visibility: 'private_case',
          fileName: 'empty.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.alloc(0),
        }),
      /empty/i
    );

    // Store valid PDF and verify unscanned header + infected 403 + pending 423
    const validPdf = Buffer.from('%PDF-1.4\n% Phase 3 safe PDF check\n%%EOF\n', 'ascii');
    const stored = await storeFileAttachment({
      ownerUid: 'p3-file-owner',
      visibility: 'private_case',
      fileName: 'p3-safe.pdf',
      mimeType: 'application/pdf',
      buffer: validPdf,
    });
    createdFileIds.push(stored.id);
    createdFileKeys.push(stored.storageKey);

    const unscannedRes = await fetch(`${serverA.baseUrl}/api/files/${stored.id}`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(unscannedRes.status, 200);
    assert.equal(unscannedRes.headers.get('x-urplug-scan-status'), 'unscanned');
    assert.ok(unscannedRes.headers.get('content-disposition')?.startsWith('attachment;'));

    await db
      .update(fileAttachments)
      .set({ scanStatus: 'infected' })
      .where(eq(fileAttachments.id, stored.id));
    const infectedRes = await fetch(`${serverB.baseUrl}/api/files/${stored.id}`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(infectedRes.status, 403);

    await db
      .update(fileAttachments)
      .set({ scanStatus: 'pending' })
      .where(eq(fileAttachments.id, stored.id));
    const pendingRes = await fetch(`${serverA.baseUrl}/api/files/${stored.id}`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(pendingRes.status, 423);
  });

  await t.test('5. Multi-instance concurrency across Server A & Server B on shared PostgreSQL', async () => {
    // 5a. Shared PG rate limit bucket
    const rlKey = `p3-rl-${runId}`;
    createdRateLimitKeys.push(rlKey);
    const rlResults = await Promise.all([
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
    ]);
    assert.equal(rlResults.filter((r) => r.allowed).length, 3);

    // 5b. Concurrent password reset token redemption across Server A and Server B
    const email = `p3-conc-${runId}@example.com`;
    const reg = await apiJson(serverA.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email,
        password: 'InitialPassword123!',
        fullName: 'Phase 3 Concurrency User',
        phone: '+2348035556677',
        state: 'Lagos State',
        accountType: 'customer',
        termsAccepted: true,
      },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const userUid = reg.data.user.uid as string;
    const tokenA = reg.data.token as string;
    createdUids.push(userUid);

    const forgotRes = await apiJson(serverA.baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
    assert.equal(forgotRes.status, 200);
    const resetToken = forgotRes.data.demoPreviewResetToken as string;
    assert.ok(resetToken?.startsWith('urpw_'));

    const [reset1, reset2] = await Promise.all([
      apiJson(serverA.baseUrl, '/api/auth/reset-password', {
        method: 'POST',
        body: { token: resetToken, newPassword: 'ConcurrentPasswordA1!' },
      }),
      apiJson(serverB.baseUrl, '/api/auth/reset-password', {
        method: 'POST',
        body: { token: resetToken, newPassword: 'ConcurrentPasswordB2!' },
      }),
    ]);
    const resetStatuses = [reset1.status, reset2.status].sort();
    assert.deepEqual(resetStatuses, [200, 400], `Expected [200,400], got ${JSON.stringify(resetStatuses)}`);

    // Re-login after password reset
    const newPass = reset1.status === 200 ? 'ConcurrentPasswordA1!' : 'ConcurrentPasswordB2!';
    const relogin = await apiJson(serverB.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password: newPass },
    });
    assert.equal(relogin.status, 200);
    const freshToken = relogin.data.token as string;
    // Old token must remain revoked
    const oldCheck = await apiJson(serverA.baseUrl, '/api/auth/me', { token: tokenA });
    assert.equal(oldCheck.status, 401);

    // 5c. Concurrent wrong OTP verification attempts (atomic increment, locks at 5 with ZERO lost updates)
    const otpSend = await apiJson(serverA.baseUrl, '/api/auth/contact-otp/send', {
      method: 'POST',
      token: freshToken,
      body: { channel: 'email' },
    });
    assert.equal(otpSend.status, 200);
    const validOtp = otpSend.data.demoPreviewCode as string;
    const wrongOtp = validOtp === '000000' ? '111111' : '000000';

    const wrongAttempts = await Promise.all([
      apiJson(serverA.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: wrongOtp },
      }),
      apiJson(serverB.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: wrongOtp },
      }),
      apiJson(serverA.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: wrongOtp },
      }),
      apiJson(serverB.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: wrongOtp },
      }),
      apiJson(serverA.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: wrongOtp },
      }),
    ]);
    const lockedResponses = wrongAttempts.filter((r) => r.status === 429).length;
    assert.ok(
      lockedResponses >= 1,
      `Expected atomic lock at 5 wrong OTP attempts across A/B; statuses=${JSON.stringify(wrongAttempts.map((r) => r.status))}`
    );

    // Verify 60s per-user OTP resend cooldown holds across Server A & Server B
    const cooldownBlocked = await apiJson(serverB.baseUrl, '/api/auth/contact-otp/send', {
      method: 'POST',
      token: freshToken,
      body: { channel: 'email' },
    });
    assert.equal(cooldownBlocked.status, 429, 'Immediate OTP resend must be throttled across instances');

    // Clear lock and ONLY this ephemeral test user's cooldown bucket so we can test simultaneous VALID OTP consumption
    await db
      .update(usersTable)
      .set({ contactOtpLockedUntil: null, contactOtpAttempts: 0 })
      .where(eq(usersTable.uid, userUid));
    await db
      .delete(rateLimitBuckets)
      .where(eq(rateLimitBuckets.key, `otp-cooldown:${userUid}:email`));
    const otpSend2 = await apiJson(serverB.baseUrl, '/api/auth/contact-otp/send', {
      method: 'POST',
      token: freshToken,
      body: { channel: 'email' },
    });
    assert.equal(otpSend2.status, 200);
    const validOtp2 = otpSend2.data.demoPreviewCode as string;

    const [otpWin1, otpWin2] = await Promise.all([
      apiJson(serverA.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: validOtp2 },
      }),
      apiJson(serverB.baseUrl, '/api/auth/contact-otp/verify', {
        method: 'POST',
        token: freshToken,
        body: { channel: 'email', code: validOtp2 },
      }),
    ]);
    const otpStatuses = [otpWin1.status, otpWin2.status].sort();
    assert.deepEqual(otpStatuses, [200, 400], `Expected single-use OTP [200,400], got ${JSON.stringify(otpStatuses)}`);

    // 5d. Concurrent Maker-Checker approval decision across Server A & Server B
    const reserveQueueRes = await apiJson(serverA.baseUrl, '/api/admin/finance/reserves', {
      method: 'POST',
      token: makerToken,
      body: {
        vendorId: 'vendor-1',
        reserveType: 'rolling',
        amountNaira: 12000,
        reason: 'Phase 3 concurrent Maker-Checker approval race test',
      },
    });
    assert.equal(reserveQueueRes.status, 202, JSON.stringify(reserveQueueRes.data));
    const resAppId = reserveQueueRes.data.approval.id as string;
    createdApprovalIds.push(resAppId);

    const [dec1, dec2] = await Promise.all([
      apiJson(serverA.baseUrl, `/api/admin/approvals/${resAppId}/decide`, {
        method: 'POST',
        token: checkerToken,
        body: { decision: 'reject', notes: 'Concurrent reject A' },
      }),
      apiJson(serverB.baseUrl, `/api/admin/approvals/${resAppId}/decide`, {
        method: 'POST',
        token: checkerToken,
        body: { decision: 'reject', notes: 'Concurrent reject B' },
      }),
    ]);
    const decStatuses = [dec1.status, dec2.status].sort();
    assert.deepEqual(decStatuses, [200, 409], `Expected [200,409], got ${JSON.stringify(decStatuses)}`);

    // 5e. Concurrent background job queue claimBatch (FOR UPDATE SKIP LOCKED) + idempotency dedup
    const queue = new PostgresJobQueueDriver();
    const qName = `p3-test-queue-${runId}`;
    const idemKey = `p3-job-idem-${runId}`;
    const [enq1, enq2] = await Promise.all([
      queue.enqueue({ queueName: qName, jobType: 'p3.test', idempotencyKey: idemKey, payload: { test: true } }),
      queue.enqueue({ queueName: qName, jobType: 'p3.test', idempotencyKey: idemKey, payload: { test: true } }),
    ]);
    createdJobIds.push(enq1.job.id);
    if (enq2.job.id !== enq1.job.id) createdJobIds.push(enq2.job.id);
    assert.equal(enq1.job.id, enq2.job.id, 'Idempotent enqueue must return the same job ID');
    assert.ok(enq1.duplicate || enq2.duplicate, 'One enqueue must report duplicate=true');

    const [claim1, claim2] = await Promise.all([
      queue.claimBatch({ queueName: qName, workerId: `worker-a-${runId}`, limit: 5 }),
      queue.claimBatch({ queueName: qName, workerId: `worker-b-${runId}`, limit: 5 }),
    ]);
    assert.equal(claim1.length + claim2.length, 1, 'FOR UPDATE SKIP LOCKED must deliver job to exactly 1 worker');

    // 5f. Concurrent last-unit checkout reservation across Server A & Server B
    const [sampleVendor] = await db
      .select()
      .from(vendorsTable)
      .where(eq(vendorsTable.verificationStatus, 'approved'))
      .limit(1);
    assert.ok(sampleVendor);
    const listingId = `p3-last-unit-${runId}`;
    createdListingIds.push(listingId);
    const conditionReport = {
      screen: 'Clean',
      body: 'Minor wear',
      batteryHealth: 89,
      functionalCheck: 'Passed',
    };
    await db.insert(listingsTable).values({
      id: listingId,
      vendorId: sampleVendor.id,
      title: 'Phase 3 Single Unit Device',
      category: 'Phones',
      brand: 'Apple',
      priceNaira: 120000,
      stockQuantity: 1,
      isSingleUnit: true,
      cosmeticGrade: 'A',
      conditionReport,
      isDemo: true,
      payload: {
        id: listingId,
        sellerId: sampleVendor.id,
        sellerName: sampleVendor.name,
        title: 'Phase 3 Single Unit Device',
        category: 'Phones',
        brand: 'Apple',
        model: 'iPhone 13',
        storage: '128GB',
        color: 'Black',
        condition: 'Used - Excellent',
        cosmeticGrade: 'A',
        conditionReport,
        price: 120000,
        status: 'Active',
        stockQuantity: 1,
        quantityAvailable: 1,
        isSingleUnit: true,
        location: 'Lagos',
        images: [],
        warranty: '30-Day Inspection',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
    });

    // Live checkout must fail closed until Bachs 3-party processing fee allocation is approved
    const liveBlocked = await apiJson(serverA.baseUrl, '/api/payments/initialize', {
      method: 'POST',
      token: freshToken,
      body: {
        cartItems: [{ listingId, quantity: 1 }],
        deliveryMethod: 'physical_pickup',
        buyerPhone: '+2348035556677',
        idempotencyKey: `p3-live-block-${runId}`,
        demoOutcome: 'pending',
      },
    });
    assert.equal(liveBlocked.status, 409);
    assert.match(String(liveBlocked.data?.error || ''), /Bachs processing fee allocation/i);

    // Concurrent last-unit isolated demo checkout reservation across Server A & Server B
    const demoBuyerLogin = await apiJson(serverA.baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'customer@usedright.demo' },
    });
    assert.equal(demoBuyerLogin.status, 200);
    const demoBuyerToken = demoBuyerLogin.data.token as string;

    const [init1, init2] = await Promise.all([
      apiJson(serverA.baseUrl, '/api/payments/initialize', {
        method: 'POST',
        token: demoBuyerToken,
        body: {
          cartItems: [{ listingId, quantity: 1 }],
          deliveryMethod: 'physical_pickup',
          buyerPhone: '+2348035556677',
          idempotencyKey: `p3-idem-a-${runId}`,
          demoOutcome: 'pending',
        },
      }),
      apiJson(serverB.baseUrl, '/api/payments/initialize', {
        method: 'POST',
        token: demoBuyerToken,
        body: {
          cartItems: [{ listingId, quantity: 1 }],
          deliveryMethod: 'physical_pickup',
          buyerPhone: '+2348035556677',
          idempotencyKey: `p3-idem-b-${runId}`,
          demoOutcome: 'pending',
        },
      }),
    ]);
    const ref1 = init1.data?.reference || init1.data?.session?.reference;
    const ref2 = init2.data?.reference || init2.data?.session?.reference;
    if (ref1) createdPaymentRefs.push(ref1);
    if (ref2) createdPaymentRefs.push(ref2);
    const checkoutStatuses = [init1.status, init2.status].sort();
    assert.deepEqual(
      checkoutStatuses,
      [200, 409],
      `Expected last-unit concurrent checkout [200,409], got ${JSON.stringify(checkoutStatuses)} (${JSON.stringify([init1.data?.error, init2.data?.error])})`
    );
  });

  await t.test('6. Privacy leak check across public state and admin directory', async () => {
    const publicState = await apiJson(serverA.baseUrl, '/api/state');
    assert.equal(publicState.status, 200);
    const stateStr = JSON.stringify(publicState.data);
    assert.ok(!stateStr.includes('scrypt:'), 'Public /api/state must never leak password hashes');
    assert.ok(!stateStr.includes('pinv1:'), 'Public /api/state must never leak encrypted delivery PINs');
    assert.ok(!stateStr.includes('contactOtpHash'), 'Public /api/state must never leak OTP hashes');
    assert.ok(!stateStr.includes('deliveryVerificationCode'), 'Public /api/state must never leak plaintext delivery PINs');

    const adminCustomers = await apiJson(serverB.baseUrl, '/api/admin/customers?page=1&pageSize=10', {
      token: superAdminToken,
    });
    assert.equal(adminCustomers.status, 200);
    const custStr = JSON.stringify(adminCustomers.data);
    assert.ok(!custStr.includes('passwordHash'), 'Admin customer list must never leak passwordHash');
    assert.ok(!custStr.includes('contactOtpHash'), 'Admin customer list must never leak contactOtpHash');
    assert.ok(!custStr.includes('ninEncrypted'), 'Admin customer list must never leak raw ninEncrypted');
  });
});
