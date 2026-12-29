import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import WebSocket from 'ws';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  authSessions,
  fileAttachments,
  immutableAuditLogs,
  ledgerEntries,
  ledgerJournals,
  listings as listingsTable,
  makerCheckerApprovals,
  orders as ordersTable,
  passwordResetTokens,
  platformSettings,
  rateLimitBuckets,
  refundRequests,
  users as usersTable,
  vendorBankChangeRequests,
  vendors as vendorsTable,
  wsAuthTickets,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import {
  getDoubleEntryReconciliationStatus,
  postBalancedJournal,
  SYSTEM_LEDGER_ACCOUNTS,
  validateBalancedJournalLines,
} from './accounting.ts';
import { createBachsRefund } from './bachsClient.ts';
import { decryptDeliveryPin, encryptDeliveryPin } from './pinCrypto.ts';
import { checkPgRateLimit } from './rateLimit.ts';
import { attachRealtimeWebSocketServer, closeRealtimeWebSocketServer } from './realtimeHub.ts';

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

test('Phase 2 Security Remediation, Financial Integrity & Production Readiness', async (t) => {
  await ensureDatabaseSeeded();

  const runId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const app = createApp();
  const server = http.createServer(app);
  attachRealtimeWebSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${address.port}`;

  const createdUids: string[] = [];
  const createdVendorIds: string[] = [];
  const createdJournalIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdRefundIds: string[] = [];
  const createdApprovalIds: string[] = [];
  const createdFileIds: string[] = [];
  const createdRateLimitKeys: string[] = [];

  const origFeeConfigRow = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'fee_config'))
    .limit(1);

  t.after(async () => {
    await closeRealtimeWebSocketServer();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (origFeeConfigRow[0]) {
      await db
        .update(platformSettings)
        .set({ value: origFeeConfigRow[0].value, updatedAt: new Date() })
        .where(eq(platformSettings.key, 'fee_config'));
    }

    if (createdRefundIds.length > 0) {
      await db.delete(refundRequests).where(inArray(refundRequests.id, createdRefundIds));
    }
    if (createdJournalIds.length > 0) {
      await db.delete(ledgerEntries).where(inArray(ledgerEntries.journalId, createdJournalIds));
      await db.delete(ledgerJournals).where(inArray(ledgerJournals.id, createdJournalIds));
    }
    if (createdApprovalIds.length > 0) {
      await db
        .delete(makerCheckerApprovals)
        .where(inArray(makerCheckerApprovals.id, createdApprovalIds));
    }
    if (createdOrderIds.length > 0) {
      await db.delete(ordersTable).where(inArray(ordersTable.id, createdOrderIds));
    }
    if (createdVendorIds.length > 0) {
      await db
        .delete(vendorBankChangeRequests)
        .where(inArray(vendorBankChangeRequests.vendorId, createdVendorIds));
      await db.delete(vendorsTable).where(inArray(vendorsTable.id, createdVendorIds));
    }
    if (createdFileIds.length > 0) {
      await db.delete(fileAttachments).where(inArray(fileAttachments.id, createdFileIds));
    }
    if (createdRateLimitKeys.length > 0) {
      await db
        .delete(rateLimitBuckets)
        .where(inArray(rateLimitBuckets.key, createdRateLimitKeys));
    }
    if (createdUids.length > 0) {
      await db.delete(wsAuthTickets).where(inArray(wsAuthTickets.userUid, createdUids));
      await db.delete(passwordResetTokens).where(inArray(passwordResetTokens.userUid, createdUids));
      await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
      await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.actorId, createdUids));
      await db.delete(usersTable).where(inArray(usersTable.uid, createdUids));
    }
  });

  // Seed admin / finance maker / finance checker via demo login (non-prod test environment)
  const superAdminLogin = await apiJson(baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'admin@usedright.demo' },
  });
  assert.equal(superAdminLogin.status, 200);
  const superAdminToken = superAdminLogin.data.token as string;

  const makerLogin = await apiJson(baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'staff-finance@usedright.demo' },
  });
  assert.equal(makerLogin.status, 200);
  const makerToken = makerLogin.data.token as string;

  const checkerLogin = await apiJson(baseUrl, '/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'staff-finance-checker@usedright.demo' },
  });
  assert.equal(checkerLogin.status, 200);
  const checkerToken = checkerLogin.data.token as string;

  await t.test('1. Double-entry balanced journal invariant & legacy demo isolation', async () => {
    // Reject unbalanced lines
    const unbalanced = validateBalancedJournalLines([
      {
        accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
        entryType: 'debit',
        category: 'order_capture',
        amountNaira: 10000,
        description: 'Debit mismatch',
      },
      {
        accountId: SYSTEM_LEDGER_ACCOUNTS.platformFeeRevenue.id,
        entryType: 'credit',
        category: 'customer_service_fee',
        amountNaira: 9500,
        description: 'Credit mismatch',
      },
    ]);
    assert.equal(unbalanced.valid, false);
    assert.match(unbalanced.error || '', /unbalanced/i);

    // Reject single-sided entry
    const singleSided = validateBalancedJournalLines([
      {
        accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
        entryType: 'credit',
        category: 'order_capture',
        amountNaira: 5000,
        description: 'Single-sided rejected',
      },
    ]);
    assert.equal(singleSided.valid, false);

    // postBalancedJournal must reject unbalanced lines before writing
    await assert.rejects(
      () =>
        postBalancedJournal({
          journalId: `p2-bad-${runId}`,
          transactionRef: `p2-bad-tx-${runId}`,
          journalType: 'adjustment',
          description: 'Must fail unbalanced',
          isDemo: true,
          lines: [
            {
              accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
              entryType: 'debit',
              category: 'p2_bad',
              amountNaira: 1000,
              description: 'Debit',
            },
            {
              accountId: SYSTEM_LEDGER_ACCOUNTS.platformFeeRevenue.id,
              entryType: 'credit',
              category: 'p2_bad',
              amountNaira: 900,
              description: 'Credit',
            },
          ],
        }),
      /unbalanced/i
    );

    // Balanced journal succeeds atomically
    const jid = `p2-jrn-${runId}`;
    createdJournalIds.push(jid);
    const posted = await postBalancedJournal({
      journalId: jid,
      transactionRef: `p2-tx-${runId}`,
      journalType: 'adjustment',
      description: 'Phase 2 double-entry unit check',
      isDemo: true,
      lines: [
        {
          accountId: SYSTEM_LEDGER_ACCOUNTS.gatewayClearing.id,
          entryType: 'debit',
          category: 'p2_test_debit',
          amountNaira: 12000,
          description: 'Test debit leg',
        },
        {
          accountId: SYSTEM_LEDGER_ACCOUNTS.platformFeeRevenue.id,
          entryType: 'credit',
          category: 'p2_test_credit',
          amountNaira: 12000,
          description: 'Test credit leg',
        },
      ],
    });
    assert.equal(posted.totalDebitNaira, 12000);
    assert.equal(posted.totalCreditNaira, 12000);

    // Non-demo reconciliation isolates legacy demo rows and preserves the 198 historical demo entries
    const reconNonDemo = await getDoubleEntryReconciliationStatus(false);
    assert.equal(reconNonDemo.isBalanced, true);
    assert.ok(
      reconNonDemo.legacySingleSidedDemoRowsCount >= 198,
      `Expected >= 198 preserved legacy demo rows, got ${reconNonDemo.legacySingleSidedDemoRowsCount}`
    );
  });

  await t.test('2. Dual-path refund state machine & mocked Bachs POST /v1/refunds check', async () => {
    // Pick an existing listing + vendor for FK safety
    const [sampleListing] = await db.select({ id: listingsTable.id, vendorId: listingsTable.vendorId }).from(listingsTable).limit(1);
    assert.ok(sampleListing, 'Expected at least one seeded listing');
    const orderId = `p2-ord-${runId}`;
    createdOrderIds.push(orderId);
    await db.insert(ordersTable).values({
      id: orderId,
      orderNumber: `P2-${runId.slice(-8).toUpperCase()}`,
      vendorId: sampleListing.vendorId,
      buyerUid: 'p2-buyer-refund',
      listingId: sampleListing.id,
      fulfillmentStatus: 'Paid / Confirmed',
      paymentStatus: 'paid',
      totalAmount: 50000,
      itemPrice: 50000,
      payload: {
        id: orderId,
        orderNumber: `P2-${runId.slice(-8).toUpperCase()}`,
        buyerId: 'p2-buyer-refund',
        buyerUid: 'p2-buyer-refund',
        buyerName: 'Phase Two Refund Buyer',
        buyerEmail: `p2-refund-${runId}@example.com`,
        vendorId: sampleListing.vendorId,
        listingId: sampleListing.id,
        listing: { id: sampleListing.id, sellerId: sampleListing.vendorId, title: 'Phase 2 Test Device' },
        fulfillmentStatus: 'Paid / Confirmed',
        paymentStatus: 'Paid',
        status: 'Paid / Confirmed',
        totalAmount: 50000,
        itemPrice: 50000,
        paymentReference: `p2-pay-${runId}`,
        paymentMode: 'demo',
      } as any,
    });

    // Maker creates manual refund request
    const createRes = await apiJson(baseUrl, '/api/admin/finance/refund-requests', {
      method: 'POST',
      token: makerToken,
      body: {
        orderId,
        amountNaira: 50000,
        method: 'manual_bank_transfer',
        reason: 'Phase 2 dual-path refund verification test',
      },
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
    const reqId = createRes.data.refundRequest.id as string;
    createdRefundIds.push(reqId);
    assert.equal(createRes.data.refundRequest.status, 'pending');

    // Maker cannot self-approve
    const selfApprove = await apiJson(baseUrl, `/api/admin/finance/refund-requests/${reqId}/approve`, {
      method: 'POST',
      token: makerToken,
      body: { notes: 'Self approve attempt' },
    });
    assert.equal(selfApprove.status, 403);

    // Order must NOT be Refunded yet
    const [orderBefore] = await db.select().from(ordersTable).where(eq(ordersTable.id, orderId));
    assert.notEqual(orderBefore.fulfillmentStatus, 'Refunded');

    // Independent Checker approves
    const approveRes = await apiJson(baseUrl, `/api/admin/finance/refund-requests/${reqId}/approve`, {
      method: 'POST',
      token: checkerToken,
      body: { notes: 'Verified eligible refund' },
    });
    assert.equal(approveRes.status, 200, JSON.stringify(approveRes.data));
    assert.equal(approveRes.data.refundRequest.status, 'approved');

    // Submit manual refund -> submitted (still NOT Refunded!)
    const submitRes = await apiJson(baseUrl, `/api/admin/finance/refund-requests/${reqId}/submit`, {
      method: 'POST',
      token: makerToken,
      body: { providerReference: `manual-ref-${runId}` },
    });
    assert.equal(submitRes.status, 200, JSON.stringify(submitRes.data));
    assert.equal(submitRes.data.refundRequest.status, 'submitted');

    const [orderMid] = await db.select().from(ordersTable).where(eq(ordersTable.id, orderId));
    assert.notEqual(orderMid.fulfillmentStatus, 'Refunded');

    // Maker cannot self-complete
    const selfComplete = await apiJson(baseUrl, `/api/admin/finance/refund-requests/${reqId}/complete`, {
      method: 'POST',
      token: makerToken,
      body: { providerReference: `bank-tx-${runId}` },
    });
    assert.equal(selfComplete.status, 403);

    // Checker completes with confirmed bank reference -> NOW order marks Refunded & balanced journal posted
    const completeRes = await apiJson(baseUrl, `/api/admin/finance/refund-requests/${reqId}/complete`, {
      method: 'POST',
      token: checkerToken,
      body: { providerReference: `bank-tx-${runId}`, notes: 'Bank transfer receipt verified' },
    });
    assert.equal(completeRes.status, 200, JSON.stringify(completeRes.data));
    assert.equal(completeRes.data.refundRequest.status, 'completed');

    const [orderAfter] = await db.select().from(ordersTable).where(eq(ordersTable.id, orderId));
    assert.equal(orderAfter.fulfillmentStatus, 'Refunded');

    // Track journal created by refund for cleanup
    const linkedJournals = await db
      .select({ id: ledgerJournals.id })
      .from(ledgerJournals)
      .where(eq(ledgerJournals.orderId, orderId));
    for (const j of linkedJournals) createdJournalIds.push(j.id);
    assert.ok(linkedJournals.length >= 1, 'Expected balanced refund journal row');

    // Test createBachsRefund against local mock Bachs HTTP server (is_refundable: false & happy path)
    let mockRefundable = false;
    const mockBachs = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && req.url?.startsWith('/v1/payments/')) {
        res.end(
          JSON.stringify({
            id: 'pay_mock_1',
            status: 'succeeded',
            is_refundable: mockRefundable,
          })
        );
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/refunds') {
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 'ref_mock_1', status: 'pending', amount: '50000.00' }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: 'Not found' }));
    });
    await new Promise<void>((resolve) => mockBachs.listen(0, '127.0.0.1', resolve));
    const mockPort = (mockBachs.address() as { port: number }).port;
    const mockBaseUrl = `http://127.0.0.1:${mockPort}`;
    const prevKey = process.env.BACHS_API_KEY;
    process.env.BACHS_API_KEY = 'sk_sandbox_mock_phase2_key_1234567890';
    try {
      const notRefundableRes = await createBachsRefund({
        paymentId: 'pay_mock_1',
        amountNaira: 50000,
        reason: 'Test non-refundable',
        idempotencyKey: `idem-nr-${runId}`,
        baseUrlOverride: mockBaseUrl,
      });
      assert.equal(notRefundableRes.ok, false);
      if (!notRefundableRes.ok) {
        assert.equal(notRefundableRes.code, 'not_refundable');
      }

      mockRefundable = true;
      const okRefundRes = await createBachsRefund({
        paymentId: 'pay_mock_1',
        amountNaira: 50000,
        reason: 'Test refundable',
        idempotencyKey: `idem-ok-${runId}`,
        baseUrlOverride: mockBaseUrl,
      });
      assert.equal(okRefundRes.ok, true);
      if (okRefundRes.ok) {
        assert.equal(okRefundRes.refund.id, 'ref_mock_1');
      }
    } finally {
      if (prevKey === undefined) delete process.env.BACHS_API_KEY;
      else process.env.BACHS_API_KEY = prevKey;
      await new Promise<void>((resolve) => mockBachs.close(() => resolve()));
    }
  });

  await t.test('3. Vendor explicit policy acceptance enforcement & forgot/reset password lifecycle', async () => {
    // Missing agreementAccepted / returnPolicy30DayAccepted must return 400
    const rejectedVendor = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `p2-vnd-reject-${runId}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Policy Reject Ltd',
        businessName: 'Policy Reject Ltd',
        phone: '+2348031112233',
        state: 'Lagos State',
        accountType: 'vendor',
        businessType: 'registered_business',
        cacNumber: 'RC9988776',
        agreementAccepted: false,
        returnPolicy30DayAccepted: true,
      },
    });
    assert.equal(rejectedVendor.status, 400);

    // Register customer to test forgot/reset password + session revocation + WS ticket
    const email = `p2-user-${runId}@example.com`;
    const reg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email,
        password: 'OldStrongPassword123!',
        fullName: 'Phase Two Tester',
        phone: '+2348034445566',
        state: 'Lagos State',
        accountType: 'customer',
        termsAccepted: true,
      },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const userUid = reg.data.user.uid as string;
    const oldSessionToken = reg.data.token as string;
    createdUids.push(userUid);

    // Anti-enumeration: unknown email returns generic 200
    const unknownForgot = await apiJson(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: `nobody-${runId}@example.com` },
    });
    assert.equal(unknownForgot.status, 200);
    assert.equal(unknownForgot.data.ok, true);
    assert.equal(unknownForgot.data.demoPreviewResetToken, undefined);

    // Known email returns generic 200 (+ demoPreviewResetToken in non-prod demo mode)
    const knownForgot = await apiJson(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
    assert.equal(knownForgot.status, 200);
    const resetToken = knownForgot.data.demoPreviewResetToken as string;
    assert.ok(resetToken && resetToken.startsWith('urpw_'));

    // Audit log must never contain raw token
    const pwrAudits = await db
      .select()
      .from(immutableAuditLogs)
      .where(eq(immutableAuditLogs.actorId, userUid));
    assert.ok(!JSON.stringify(pwrAudits).includes(resetToken));

    // Reset password succeeds
    const resetRes = await apiJson(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'NewStrongPassword456!' },
    });
    assert.equal(resetRes.status, 200);

    // Replay of same token is blocked
    const replayRes = await apiJson(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'AnotherPassword789!' },
    });
    assert.equal(replayRes.status, 400);

    // Old session token is immediately revoked via sessionVersion bump
    const oldMe = await apiJson(baseUrl, '/api/auth/me', { token: oldSessionToken });
    assert.equal(oldMe.status, 401);

    // Login with new password succeeds
    const relogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password: 'NewStrongPassword456!' },
    });
    assert.equal(relogin.status, 200);
    const freshToken = relogin.data.token as string;

    // WebSocket auth: reject ?token=ur_..., allow single-use ticket, reject ticket replay
    const legacyWsRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?token=${encodeURIComponent(freshToken)}`);
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode === 401);
      });
      ws.on('error', () => resolve(true));
    });
    assert.equal(legacyWsRejected, true);

    const ticketRes = await apiJson(baseUrl, '/api/auth/ws-ticket', {
      method: 'POST',
      token: freshToken,
    });
    assert.equal(ticketRes.status, 200);
    const ticket = ticketRes.data.ticket as string;
    assert.ok(ticket.startsWith('wst_'));

    const firstWsConnected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?ticket=${encodeURIComponent(ticket)}`);
      ws.once('message', (raw) => {
        const msg = JSON.parse(String(raw));
        ws.close();
        resolve(msg.eventType === 'connection.ready');
      });
      ws.on('error', () => resolve(false));
    });
    assert.equal(firstWsConnected, true);

    // Replaying the consumed ticket must fail with 401
    const replayWsRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?ticket=${encodeURIComponent(ticket)}`);
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode === 401);
      });
      ws.on('error', () => resolve(true));
    });
    assert.equal(replayWsRejected, true);
  });

  await t.test('4. PostgreSQL rate limiting, encrypted delivery PIN, honest file scan & security headers', async () => {
    // PG shared rate limit concurrency test
    const rlKey = `p2-rl-test-${runId}`;
    createdRateLimitKeys.push(rlKey);
    const attempts = await Promise.all([
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
      checkPgRateLimit(rlKey, 3, 60_000),
    ]);
    const allowedCount = attempts.filter((a) => a.allowed).length;
    assert.equal(allowedCount, 3, `Expected exactly 3 allowed requests under concurrency, got ${allowedCount}`);

    // Encrypted delivery PIN round-trip + AAD binding
    const encryptedPin = encryptDeliveryPin('ord-aad-1', '482910');
    assert.ok(encryptedPin.startsWith('pinv1:'));
    assert.ok(!encryptedPin.includes('482910'));
    assert.equal(decryptDeliveryPin('ord-aad-1', encryptedPin), '482910');
    assert.equal(decryptDeliveryPin('ord-wrong-aad', encryptedPin), undefined);

    // Security headers on /api/health
    const healthRes = await apiJson(baseUrl, '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(healthRes.headers.get('content-security-policy')?.includes("default-src 'self'"));
    assert.ok(healthRes.data.storage && typeof healthRes.data.storage.provider === 'string');

    // Reserve creation requires Maker-Checker queueing (202)
    const reserveRes = await apiJson(baseUrl, '/api/admin/finance/reserves', {
      method: 'POST',
      token: makerToken,
      body: {
        vendorId: 'vendor-1',
        reserveType: 'rolling',
        amountNaira: 15000,
        reason: 'Phase 2 Maker-Checker reserve queue test',
      },
    });
    assert.equal(reserveRes.status, 202, JSON.stringify(reserveRes.data));
    assert.equal(reserveRes.data.queuedForApproval, true);
    createdApprovalIds.push(reserveRes.data.approval.id);

    // Super Admin fee change pre-check & Maker-Checker self-approval block
    const feeQueueRes = await apiJson(baseUrl, '/api/admin/fees', {
      method: 'POST',
      token: superAdminToken,
      body: {
        customerFeeRate: 0.003,
        customerFeeMinNaira: 500,
        customerFeeCapNaira: 1200,
        vendorFeeRate: 0.005,
        vendorFeeMinNaira: 500,
        vendorFeeCapNaira: 1800,
        reason: 'Phase 2 Maker-Checker fee check',
      },
    });
    assert.equal(feeQueueRes.status, 202);
    const feeAppId = feeQueueRes.data.approval.id as string;
    createdApprovalIds.push(feeAppId);

    // Non-Super-Admin Finance Checker attempting to approve fee_config_change must fail with 403
    // WITHOUT mutating the approval status away from pending
    const badRoleApprove = await apiJson(baseUrl, `/api/admin/approvals/${feeAppId}/decide`, {
      method: 'POST',
      token: checkerToken,
      body: { decision: 'approve', notes: 'Unauthorized role attempt' },
    });
    assert.equal(badRoleApprove.status, 403);
    const [stillPending] = await db
      .select()
      .from(makerCheckerApprovals)
      .where(eq(makerCheckerApprovals.id, feeAppId));
    assert.equal(stillPending.status, 'pending');

    // Honest file storage scanStatus check (check fileStorage module directly + /files/:id headers)
    const { storeFileAttachment } = await import('./fileStorage.ts');
    const pdfBuf = Buffer.from('%PDF-1.4\n% Phase 2 test PDF\n%%EOF\n', 'ascii');
    const stored = await storeFileAttachment({
      ownerUid: 'p2-owner',
      visibility: 'private_case',
      fileName: 'p2-test.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuf,
    });
    createdFileIds.push(stored.id);
    const [storedRow] = await db
      .select({ scanStatus: fileAttachments.scanStatus })
      .from(fileAttachments)
      .where(eq(fileAttachments.id, stored.id))
      .limit(1);
    assert.equal(storedRow?.scanStatus, 'unscanned');

    // Super Admin downloads PDF -> must get attachment disposition & X-UrPlug-Scan-Status: unscanned
    const dlRes = await fetch(`${baseUrl}/api/files/${stored.id}`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-urplug-scan-status'), 'unscanned');
    assert.ok(dlRes.headers.get('content-disposition')?.startsWith('attachment;'));

    // Cleanup temp uploaded PDF file
    const maybeDiskPath = path.join(path.resolve(process.env.URPLUG_UPLOADS_DIR || '/tmp/urplug-uploads'), stored.storageKey);
    if (fs.existsSync(maybeDiskPath)) {
      fs.unlinkSync(maybeDiskPath);
    }
  });
});
