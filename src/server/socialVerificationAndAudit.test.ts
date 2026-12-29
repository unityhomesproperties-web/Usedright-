import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  immutableAuditLogs,
  manualVerificationRecords,
  users,
  vendorApplications,
  vendors,
  vendorSocialVerifications,
} from '../db/schema.ts';

async function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 3000;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function apiJson(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

test('Mandatory Two-Platform Social Verification API & Admin Approval Gate E2E', async (t) => {
  const { server, baseUrl } = await startTestServer();
  const runId = Date.now().toString(36);
  const createdUids: string[] = [];
  const createdVendorIds: string[] = [];
  const createdAppIds: string[] = [];

  t.after(async () => {
    try {
      if (createdAppIds.length > 0) {
        await db
          .delete(manualVerificationRecords)
          .where(inArray(manualVerificationRecords.applicationId, createdAppIds));
        await db
          .delete(vendorApplications)
          .where(inArray(vendorApplications.id, createdAppIds));
      }
      if (createdVendorIds.length > 0) {
        await db
          .delete(vendorSocialVerifications)
          .where(inArray(vendorSocialVerifications.vendorId, createdVendorIds));
        await db.delete(vendors).where(inArray(vendors.id, createdVendorIds));
      }
      if (createdUids.length > 0) {
        await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.actorId, createdUids));
        await db.delete(users).where(inArray(users.uid, createdUids));
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  const baseVendorBody = (suffix: string) => ({
    email: `socv-${suffix}-${runId}@example.com`,
    password: 'StrongPassword123!',
    fullName: 'Ada Social Tester',
    phone: '+2348035550199',
    state: 'Lagos State',
    city: 'Ikeja',
    accountType: 'vendor',
    registeredBusinessName: `SocialCheck Tech ${suffix} Ltd`,
    storeName: `SocialCheck ${suffix}`,
    cacType: 'RC',
    cacNumber: `RC${String(Date.now()).slice(-7)}`,
    agreementAccepted: true,
    returnPolicy30DayAccepted: true,
  });

  await t.test('rejects 0, 1, duplicate platform, empty, mismatched host, and unsafe URLs', async () => {
    // 0 accounts
    const zero = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { ...baseVendorBody('zero') },
    });
    assert.equal(zero.status, 400);

    // 1 account only
    const one = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('one'),
        socialAccounts: [{ platform: 'Instagram', value: '@only_one_store' }],
      },
    });
    assert.equal(one.status, 400);

    // Duplicate platform (Instagram + Instagram)
    const dupIg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('dupig'),
        socialAccounts: [
          { platform: 'Instagram', value: '@store_one' },
          { platform: 'Instagram', value: '@store_two' },
        ],
      },
    });
    assert.equal(dupIg.status, 400);
    assert.match(String(dupIg.data?.error || ''), /two different social media platforms/i);

    // Duplicate platform via alias (X + X (Twitter))
    const dupX = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('dupx'),
        socialAccounts: [
          { platform: 'X', value: '@store_one' },
          { platform: 'X (Twitter)', value: '@store_two' },
        ],
      },
    });
    assert.equal(dupX.status, 400);

    // Empty handle in slot 2
    const emptySlot2 = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('emp2'),
        socialAccounts: [
          { platform: 'Instagram', value: '@store_one' },
          { platform: 'Facebook', value: '   ' },
        ],
      },
    });
    assert.equal(emptySlot2.status, 400);

    // Mismatched platform URL host
    const mismatch = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('mis'),
        socialAccounts: [
          { platform: 'Instagram', value: 'https://www.tiktok.com/@wronghost' },
          { platform: 'Facebook', value: 'validfbpage' },
        ],
      },
    });
    assert.equal(mismatch.status, 400);
    assert.match(String(mismatch.data?.error || ''), /does not match the selected platform/i);

    // SSRF / unsafe URL
    const ssrf = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('ssrf'),
        socialAccounts: [
          { platform: 'Instagram', value: 'http://127.0.0.1/internal' },
          { platform: 'TikTok', value: '@validtiktok' },
        ],
      },
    });
    assert.equal(ssrf.status, 400);

    // Duplicate Instagram submitted on preorder_sourcing operating model also rejected
    const preorderDup = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('podup'),
        operatingModel: 'preorder_sourcing',
        internalInstagramPrimary: '@po_ig_one',
        internalInstagramSecondary: '@po_ig_two',
      },
    });
    assert.equal(preorderDup.status, 400);
  });

  await t.test('accepts two distinct platforms, hides publicly, enforces per-account admin verification & approval gate', async () => {
    const okReg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        ...baseVendorBody('valid'),
        socialAccounts: [
          { platform: 'Instagram', value: '@valid_urplug_store' },
          { platform: 'YouTube', value: 'https://www.youtube.com/@validurplugstore' },
        ],
      },
    });
    assert.equal(okReg.status, 201, JSON.stringify(okReg.data));
    const uid = okReg.data.user.uid as string;
    const appId = okReg.data.vendorApplicationId as string;
    assert.ok(appId);
    createdUids.push(uid);
    createdVendorIds.push(uid);
    createdAppIds.push(appId);

    // Verify DB persisted both normalized records in vendor_social_verifications
    const dbRows = await db
      .select()
      .from(vendorSocialVerifications)
      .where(eq(vendorSocialVerifications.vendorId, uid));
    assert.equal(dbRows.length, 2);
    assert.deepEqual(
      dbRows.map((r) => r.platform).sort(),
      ['Instagram', 'YouTube']
    );
    assert.ok(dbRows.every((r) => r.verified === false));

    // Confirm public /api/state NEVER exposes private vendor social links
    const pubState = await apiJson(baseUrl, '/api/state');
    assert.equal(pubState.status, 200);
    const pubVendor = (pubState.data.vendors || []).find((v: any) => v.id === uid);
    if (pubVendor) {
      assert.equal(pubVendor.socialLinks?.length || 0, 0);
    }

    // Login as Super Admin
    const adminLogin = await apiJson(baseUrl, '/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'admin@usedright.demo' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token as string;

    // Queue includes legacySocialAudit summary
    const queue = await apiJson(baseUrl, '/api/admin/vendor-applications', {
      token: adminToken,
    });
    assert.equal(queue.status, 200);
    assert.ok(queue.data.legacySocialAudit);
    assert.equal(typeof queue.data.legacySocialAudit.compliantTwoDistinct, 'number');

    // Dossier returns both accounts & blocks approval while pending
    const detail1 = await apiJson(baseUrl, `/api/admin/vendor-applications/${appId}`, {
      token: adminToken,
    });
    assert.equal(detail1.status, 200);
    const links = detail1.data.application.socialLinks as any[];
    assert.equal(links.length, 2);
    assert.equal(detail1.data.application.socialCompliance.canApprove, false);

    // Direct approval attempt while 0/2 verified -> 400
    const blocked0 = await apiJson(baseUrl, `/api/admin/vendor-applications/${appId}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { decision: 'approved', notes: 'Attempting approval before social verification.' },
    });
    assert.equal(blocked0.status, 400);

    // Mark account 1 Verified and account 2 Unable to Verify with private note
    const partialReview = await apiJson(
      baseUrl,
      `/api/admin/vendor-applications/${appId}/manual-social`,
      {
        method: 'POST',
        token: adminToken,
        body: {
          accountReviews: [
            { id: links[0].id, platform: links[0].platform, url: links[0].url, status: 'verified', note: 'Active IG page confirmed.' },
            { id: links[1].id, platform: links[1].platform, url: links[1].url, status: 'unable_to_verify', note: 'Channel temporarily private.' },
          ],
          notes: 'One verified, one could not be verified yet.',
        },
      }
    );
    assert.equal(partialReview.status, 201);
    assert.equal(partialReview.data.socialCompliance.verifiedDistinctCount, 1);
    assert.equal(partialReview.data.socialCompliance.unableToVerifyCount, 1);
    assert.equal(partialReview.data.socialCompliance.canApprove, false);

    // Direct approval attempt while 1/2 verified -> STILL 400
    const blocked1 = await apiJson(baseUrl, `/api/admin/vendor-applications/${appId}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { decision: 'approved', notes: 'Attempting approval with only one verified account.' },
    });
    assert.equal(blocked1.status, 400);

    // Mark both Verified
    const fullReview = await apiJson(
      baseUrl,
      `/api/admin/vendor-applications/${appId}/manual-social`,
      {
        method: 'POST',
        token: adminToken,
        body: {
          accountReviews: [
            { id: links[0].id, platform: links[0].platform, url: links[0].url, status: 'verified', note: 'IG verified.' },
            { id: links[1].id, platform: links[1].platform, url: links[1].url, status: 'verified', note: 'YouTube channel now public & verified.' },
          ],
          notes: 'Both mandatory social media accounts verified.',
        },
      }
    );
    assert.equal(fullReview.status, 201);
    assert.equal(fullReview.data.socialCompliance.verifiedDistinctCount, 2);
    assert.equal(fullReview.data.socialCompliance.canApprove, true);

    // Now approval SUCCEEDS
    const approveOk = await apiJson(baseUrl, `/api/admin/vendor-applications/${appId}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { decision: 'approved', notes: 'CAC and both distinct social accounts verified.' },
    });
    assert.equal(approveOk.status, 200, JSON.stringify(approveOk.data));
  });
});
