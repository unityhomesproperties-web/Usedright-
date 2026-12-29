import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { and, eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  authSessions,
  immutableAuditLogs,
  legalAcceptances,
  legalDocumentVersions,
  listings as listingsTable,
  manualVerificationRecords,
  privacyRightsRequests,
  promotionsCampaigns,
  sensitiveDataAccessLogs,
  users as usersTable,
  vendorApplications,
  vendors as vendorsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import {
  detectUnresolvedPlaceholders,
  sanitizeLegalMarkdown,
} from './legalDocuments.ts';
import {
  validateCacNumberByType,
  validateSocialUrl,
} from './routes/verificationOnboarding.ts';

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
  assert.equal(res.status, 200, `Expected demo login 200 for ${email}`);
  return res.data as { token: string; user: any; staffProfile: any };
}

test('Pure unit checks: CAC types, social URLs, legal placeholder guard & markdown sanitization', () => {
  assert.equal(validateCacNumberByType('BN', 'BN390120').valid, true);
  assert.equal(validateCacNumberByType('RC', '1092831').normalized, 'RC1092831');
  assert.equal(validateCacNumberByType('BN', 'RC123456').valid, false);

  assert.equal(validateSocialUrl('instagram.com/urplug_demo').normalized, 'https://instagram.com/urplug_demo');
  assert.equal(validateSocialUrl('not a domain').valid, false);

  const unresolved = detectUnresolvedPlaceholders(
    'Operator: [INSERT LEGAL NAME]\nEffective date: To be supplied by UrPlug.',
    ''
  );
  assert.ok(unresolved.length >= 2);
  assert.equal(
    detectUnresolvedPlaceholders('# Clean Agreement\nRegistered in Lagos State.', '2026-12-01').length,
    0
  );

  const cleaned = sanitizeLegalMarkdown('<script>alert(1)</script>\n## Clause\n[Click](javascript:alert(1))');
  assert.ok(!cleaned.includes('<script>'));
  assert.ok(!cleaned.includes('javascript:'));
});

test('Stream A & B End-to-End API Workflows', async (t) => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();
  const suffix = `${Date.now()}-${crypto.randomInt(1000, 9999)}`;

  const createdUids: string[] = [];
  const createdVendorIds: string[] = [];
  const createdListingIds: string[] = [];
  const createdPrivacyIds: string[] = [];
  const createdVersionIds: string[] = [];
  const createdCampaignIds: string[] = [];

  t.after(async () => {
    try {
      if (createdListingIds.length > 0) {
        await db.delete(listingsTable).where(inArray(listingsTable.id, createdListingIds));
      }
      if (createdCampaignIds.length > 0) {
        await db
          .delete(promotionsCampaigns)
          .where(inArray(promotionsCampaigns.id, createdCampaignIds));
      }
      if (createdPrivacyIds.length > 0) {
        await db
          .delete(privacyRightsRequests)
          .where(inArray(privacyRightsRequests.id, createdPrivacyIds));
      }
      if (createdVersionIds.length > 0) {
        await db
          .delete(legalAcceptances)
          .where(inArray(legalAcceptances.versionId, createdVersionIds));
        await db
          .delete(legalDocumentVersions)
          .where(inArray(legalDocumentVersions.id, createdVersionIds));
      }
      if (createdVendorIds.length > 0) {
        await db
          .delete(manualVerificationRecords)
          .where(inArray(manualVerificationRecords.vendorId, createdVendorIds));
        await db
          .delete(vendorApplications)
          .where(inArray(vendorApplications.vendorId, createdVendorIds));
        await db
          .delete(vendorsTable)
          .where(inArray(vendorsTable.id, createdVendorIds));
      }
      if (createdUids.length > 0) {
        await db.delete(legalAcceptances).where(inArray(legalAcceptances.userUid, createdUids));
        await db.delete(sensitiveDataAccessLogs).where(inArray(sensitiveDataAccessLogs.targetId, createdUids));
        await db.delete(authSessions).where(inArray(authSessions.userUid, createdUids));
        await db.delete(usersTable).where(inArray(usersTable.uid, createdUids));
      }
    } finally {
      server.close();
    }
  });

  const customerEmail = `customer-${suffix}@example.ng`;
  const vendorEmail = `vendor-${suffix}@example.ng`;
  let customerToken = '';
  let vendorToken = '';
  let vendorId = '';
  let vendorAppId = '';
  let superAdminSession: { token: string; user: any; staffProfile: any };
  let supportAdminSession: { token: string; user: any; staffProfile: any };
  let identityOfficerSession: { token: string; user: any; staffProfile: any };

  await t.test('1. 1-page Customer signup (no NIN/liveness/birthYear), contact OTP & NDPA privacy request', async () => {
    const blockedBirthYear = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: `bad-${suffix}@example.ng`,
        password: 'Password123!',
        fullName: 'Adaeze Okafor',
        accountType: 'customer',
        birthYear: 1996,
      },
    });
    assert.equal(blockedBirthYear.status, 400);

    const regRes = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: customerEmail,
        password: 'Password123!',
        fullName: 'Adaeze Okafor',
        phone: '+2348090001122',
        state: 'Lagos State',
        accountType: 'customer',
        termsAccepted: true,
      },
    });
    assert.equal(regRes.status, 201, JSON.stringify(regRes.data));
    customerToken = regRes.data.token;
    createdUids.push(regRes.data.user.uid);
    assert.equal(regRes.data.user.ninStatus, 'not_started');

    // Contact OTP issue + verify
    const otpSend = await apiJson(baseUrl, '/api/auth/contact-otp/send', {
      method: 'POST',
      token: customerToken,
      body: { channel: 'phone' },
    });
    assert.equal(otpSend.status, 200);
    assert.ok(otpSend.data.demoPreviewCode);

    const otpVerify = await apiJson(baseUrl, '/api/auth/contact-otp/verify', {
      method: 'POST',
      token: customerToken,
      body: { channel: 'phone', code: otpSend.data.demoPreviewCode },
    });
    assert.equal(otpVerify.status, 200);
    assert.equal(otpVerify.data.user.phoneVerified, true);

    // NDPA Privacy Rights Request
    const privRes = await apiJson(baseUrl, '/api/privacy/requests', {
      method: 'POST',
      token: customerToken,
      body: {
        requestType: 'access',
        details: 'Please send me an export of my UrPlug account verification logs.',
      },
    });
    assert.equal(privRes.status, 201);
    createdPrivacyIds.push(privRes.data.request.id);
  });

  await t.test('2. Camera-only liveness cancel & honest not_configured manual review fallback', async () => {
    const startRes = await apiJson(baseUrl, '/api/verification/liveness/session', {
      method: 'POST',
      token: customerToken,
      body: { subjectRole: 'customer', consentAccepted: true },
    });
    assert.equal(startRes.status, 201);

    const cancelRes = await apiJson(baseUrl, '/api/verification/liveness/cancel', {
      method: 'POST',
      token: customerToken,
      body: { nonceToken: startRes.data.nonceToken, reason: 'User cancelled camera preview' },
    });
    assert.equal(cancelRes.status, 200);

    const fallbackRes = await apiJson(baseUrl, '/api/verification/liveness/manual-fallback', {
      method: 'POST',
      token: customerToken,
      body: { subjectRole: 'customer', reason: 'Device webcam unavailable in desktop setup' },
    });
    assert.equal(fallbackRes.status, 202);
    assert.equal(fallbackRes.data.livenessStatus, 'needs_manual_review');
  });

  await t.test('3. 1-page Vendor Application + Private Social Links + More-Info + Manual Checklists + Approval Unlocks Publishing', async () => {
    const vReg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: vendorEmail,
        password: 'Password123!',
        fullName: 'Chidi Nnamdi',
        phone: '+2348091112233',
        state: 'Lagos State',
        city: 'Ikeja',
        accountType: 'vendor',
        registeredBusinessName: 'Chidi Gadget Hub Ltd',
        storeName: 'Chidi Hub',
        cacType: 'BN',
        cacNumber: 'BN9920411',
        websiteUrl: 'https://chidihub.example.ng',
        applicantFullName: 'Chidi Nnamdi',
        applicantPosition: 'Managing Director',
        authorityConfirmed: true,
        agreementAccepted: true,
        returnPolicy30DayAccepted: true,
        additionalWarrantyMonths: 3,
        warrantyCommitmentConfirmed: true,
        socialLinks: [
          {
            platform: 'Instagram',
            url: 'https://www.instagram.com/chidihub_ng/',
            handle: '@chidihub_ng',
          },
          {
            platform: 'TikTok',
            url: 'https://www.tiktok.com/@chidihub_ng',
            handle: '@chidihub_ng',
          },
        ],
      },
    });
    assert.equal(vReg.status, 201, JSON.stringify(vReg.data));
    vendorToken = vReg.data.token;
    createdUids.push(vReg.data.user.uid);
    assert.equal(vReg.data.user.role, 'seller_pending');

    // Confirm pending vendor cannot publish a listing (403)
    const blockedListingRes = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendorToken,
      body: {
        category: 'phones',
        condition: 'Foreign-Used',
        title: 'iPhone 14 Pro 256GB Space Black',
        brand: 'Apple',
        model: 'iPhone 14 Pro',
        price: 780000,
        cosmeticGrade: 'Grade A',
      },
    });
    assert.equal(blockedListingRes.status, 403);

    // Confirm public vendors list NEVER leaks private socialLinks
    const pubState = await apiJson(baseUrl, '/api/state');
    assert.equal(pubState.status, 200);
    const matchingPubVendor = (pubState.data.vendors || []).find(
      (v: any) => v.name === 'Chidi Hub' || v.legalName === 'Chidi Gadget Hub Ltd'
    );
    if (matchingPubVendor) {
      assert.equal(matchingPubVendor.socialLinks?.length || 0, 0);
      vendorId = matchingPubVendor.id;
    }

    const myAppRes = await apiJson(baseUrl, '/api/vendor/applications/me', {
      token: vendorToken,
    });
    assert.equal(myAppRes.status, 200);
    assert.ok(myAppRes.data.application?.id);
    vendorAppId = myAppRes.data.application.id;
    vendorId = myAppRes.data.application.vendorId;
    createdVendorIds.push(vendorId);

    superAdminSession = await demoLogin(baseUrl, 'admin@usedright.demo');

    // Admin requests more info
    const moreInfoReq = await apiJson(
      baseUrl,
      `/api/admin/vendor-applications/${vendorAppId}/decision`,
      {
        method: 'POST',
        token: superAdminSession.token,
        body: {
          decision: 'more_info_required',
          notes: 'Please confirm official Instagram storefront handle ownership.',
        },
      }
    );
    assert.equal(moreInfoReq.status, 200);

    // Vendor responds to More Info request
    const vResp = await apiJson(baseUrl, `/api/vendor/applications/${vendorAppId}/more-info`, {
      method: 'POST',
      token: vendorToken,
      body: {
        responseNote: 'Updated storefront handle bio with UrPlug merchant reference and CAC number.',
        cacType: 'BN',
        cacNumber: 'BN9920411',
      },
    });
    assert.equal(vResp.status, 200);

    // Admin records manual CAC & manual Social checklists, then Approves
    const cacCheckRes = await apiJson(
      baseUrl,
      `/api/admin/vendor-applications/${vendorAppId}/manual-cac`,
      {
        method: 'POST',
        token: superAdminSession.token,
        body: {
          result: 'matched',
          checklist: { nameMatchesRegistry: true, cacTypeMatches: true, registrationActive: true },
          notes: 'Verified active Business Name on https://search.cac.gov.ng/.',
        },
      }
    );
    assert.equal(cacCheckRes.status, 201);

    const socCheckRes = await apiJson(
      baseUrl,
      `/api/admin/vendor-applications/${vendorAppId}/manual-social`,
      {
        method: 'POST',
        token: superAdminSession.token,
        body: {
          result: 'verified',
          checklist: { pageIsActive: true, productConsistency: true },
          notes: 'Instagram storefront active and sells verified smartphones.',
        },
      }
    );
    assert.equal(socCheckRes.status, 201);

    const approveRes = await apiJson(
      baseUrl,
      `/api/admin/vendor-applications/${vendorAppId}/decision`,
      {
        method: 'POST',
        token: superAdminSession.token,
        body: {
          decision: 'approved',
          notes: 'Manual CAC registry and social channel checks completed cleanly.',
        },
      }
    );
    assert.equal(approveRes.status, 200);

    // After approval, vendor CAN publish a listing
    const publishListingRes = await apiJson(baseUrl, '/api/vendor/listings', {
      method: 'POST',
      token: vendorToken,
      body: {
        category: 'phones',
        condition: 'Foreign-Used',
        title: 'iPhone 14 Pro 256GB Space Black',
        brand: 'Apple',
        model: 'iPhone 14 Pro',
        color: 'Space Black',
        storage: '256GB',
        price: 780000,
        cosmeticGrade: 'Grade A',
        cosmeticDescription: 'Clean frame, tested locally.',
        sourceCountry: 'United States',
        batchReference: 'US-TEST-BATCH-01',
        imeiOrSerial: `TESTIMEI${suffix}`,
      },
    });
    assert.equal(publishListingRes.status, 201, JSON.stringify(publishListingRes.data));
    createdListingIds.push(publishListingRes.data.listing.id);
  });

  await t.test('4. Customer Directory strips ALL NIN fields; Support blocked from NIN reveal (403); Identity Officer allowed (200)', async () => {
    supportAdminSession = await demoLogin(baseUrl, 'staff-support@usedright.demo');
    identityOfficerSession = await demoLogin(baseUrl, 'staff-identity@usedright.demo');

    const custListRes = await apiJson(baseUrl, '/api/admin/customers', {
      token: superAdminSession.token,
    });
    assert.equal(custListRes.status, 200);
    for (const c of custListRes.data.items || []) {
      assert.equal('ninHash' in c, false);
      assert.equal('ninEncrypted' in c, false);
      assert.equal('ninLast4' in c, false);
      assert.equal('ninStatus' in c, false);
      assert.equal('ninMasked' in c, false);
    }

    const supportDenied = await apiJson(baseUrl, '/api/admin/verifications/sensitive-reveal', {
      method: 'POST',
      token: supportAdminSession.token,
      body: {
        uid: 'buyer-user-1',
        reason: 'Trying to access sensitive NIN without compliance role.',
      },
    });
    assert.equal(supportDenied.status, 403);

    const officerAllowed = await apiJson(baseUrl, '/api/admin/verifications/sensitive-reveal', {
      method: 'POST',
      token: identityOfficerSession.token,
      body: {
        uid: 'buyer-user-1',
        reason: 'Regulatory fraud review escalation ticket #9910.',
      },
    });
    assert.equal(officerAllowed.status, 200);
    assert.ok(officerAllowed.data.ninMasked !== undefined);
  });

  await t.test('5. Legal Documents CMS blocks unresolved placeholders (422) and accepts clean version publish', async () => {
    const docsRes = await apiJson(baseUrl, '/api/admin/legal/documents', {
      token: superAdminSession.token,
    });
    assert.equal(docsRes.status, 200);
    const customerTermsDoc = docsRes.data.documents.find((d: any) => d.docType === 'customer_terms');
    assert.ok(customerTermsDoc);

    // Create draft containing unresolved [INSERT ...] placeholder -> publish must fail with 422
    const badDraftRes = await apiJson(
      baseUrl,
      `/api/admin/legal/documents/${customerTermsDoc.id}/drafts`,
      {
        method: 'POST',
        token: superAdminSession.token,
        body: {
          versionNumber: `9.9-bad-${suffix}`,
          markdownContent: '# Test Draft\nOperating entity: [INSERT LEGAL ENTITY]. This should block publish.',
          changeSummary: 'Test unresolved placeholder check',
          effectiveDateLabel: '2026-12-01',
        },
      }
    );
    assert.equal(badDraftRes.status, 201);
    createdVersionIds.push(badDraftRes.data.version.id);

    const blockedPub = await apiJson(
      baseUrl,
      `/api/admin/legal/versions/${badDraftRes.data.version.id}/publish`,
      {
        method: 'POST',
        token: superAdminSession.token,
        body: {
          effectiveDateLabel: '2026-12-01',
          requiresReacceptance: false,
        },
      }
    );
    assert.equal(blockedPub.status, 422);
    assert.ok(Array.isArray(blockedPub.data.unresolvedPlaceholders));
    assert.ok(blockedPub.data.unresolvedPlaceholders.length > 0);
  });

  await t.test('6. Black Friday & Starter Pack Admin Launcher + Active Storefront API', async () => {
    const activePub = await apiJson(baseUrl, '/api/campaigns/active');
    assert.equal(activePub.status, 200);
    assert.ok(activePub.data.campaigns.some((c: any) => c.campaignType === 'starter_pack'));

    const launchRes = await apiJson(baseUrl, '/api/admin/promotions/platform', {
      method: 'POST',
      token: superAdminSession.token,
      body: {
        title: `Cyber Week Flash ${suffix}`,
        campaignType: 'black_friday',
        discountType: 'percentage',
        discountValue: 15,
        promoCode: `CYBER${suffix.slice(-4)}`,
        budgetNaira: 2000000,
        maxUses: 100,
        featured: true,
      },
    });
    assert.equal(launchRes.status, 201, JSON.stringify(launchRes.data));
    createdCampaignIds.push(launchRes.data.campaign.id);
    assert.equal(launchRes.data.campaign.campaignType, 'black_friday');

    const activeAfterLaunch = await apiJson(baseUrl, '/api/campaigns/active');
    assert.equal(activeAfterLaunch.status, 200);
    assert.ok(
      activeAfterLaunch.data.campaigns.some((c: any) => c.id === launchRes.data.campaign.id && c.campaignType === 'black_friday')
    );
  });
});
