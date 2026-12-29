import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../../server.ts';
import { db } from '../db/index.ts';
import {
  catalogueModelRequests,
  catalogueModels,
  deviceUnits,
  fileAttachments,
  listings as listingsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';

// Valid 1x1 PNG pixel encoded in base64
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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
  assert.equal(res.status, 200, `demoLogin failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data as { token: string; user: any; staffProfile: any };
}

async function uploadTestPng(baseUrl: string, token: string, fileName: string) {
  const res = await apiJson(baseUrl, '/api/uploads/image', {
    method: 'POST',
    token,
    body: {
      imageBase64: TINY_PNG_BASE64,
      mimeType: 'image/png',
      fileName,
      category: 'catalog_photo',
    },
  });
  assert.equal(res.status, 201, `Upload failed: ${JSON.stringify(res.data)}`);
  assert.ok(String(res.data.url).startsWith('/api/files/'));
  return { fileId: String(res.data.fileId), url: String(res.data.url) };
}

test('Vendor Upload Overhaul: non-blocking provisional Canon Eis60, multi-category photos, security checks, and admin governance', async () => {
  await ensureDatabaseSeeded();
  const { server, baseUrl } = await startTestServer();

  const createdListingIds: string[] = [];
  const createdModelIds: string[] = [];
  const createdRequestIds: string[] = [];
  const createdFileIds: string[] = [];

  try {
    const vendor = await demoLogin(baseUrl, 'vendor@usedright.demo');
    const buyer = await demoLogin(baseUrl, 'customer@usedright.demo');
    const admin = await demoLogin(baseUrl, 'admin@usedright.demo');

    // 1) Upload 3 real PNG images as vendor, and 1 as buyer (to test cross-user file ownership blocking)
    const img1 = await uploadTestPng(baseUrl, vendor.token, 'canon-front.png');
    const img2 = await uploadTestPng(baseUrl, vendor.token, 'canon-back.png');
    const img3 = await uploadTestPng(baseUrl, vendor.token, 'acc-detail.png');
    const buyerImg = await uploadTestPng(baseUrl, buyer.token, 'other-user.png');
    createdFileIds.push(img1.fileId, img2.fileId, img3.fileId, buyerImg.fileId);

    // 2) Reject invalid MIME type and blob/data URLs
    const badMime = await apiJson(baseUrl, '/api/uploads/image', {
      method: 'POST',
      token: vendor.token,
      body: {
        imageBase64: TINY_PNG_BASE64,
        mimeType: 'application/pdf',
        fileName: 'bad.pdf',
      },
    });
    assert.equal(badMime.status, 400);

    // 3) Missing camera model flow: Canon Eis60 with BLANK release year (non-blocking provisional model)
    const uniqueSuffix = crypto.randomInt(1000, 9999);
    const reqModelName = `Eis60-${uniqueSuffix}`;
    const createReqRes = await apiJson(baseUrl, '/api/vendor/catalogue-requests', {
      method: 'POST',
      token: vendor.token,
      body: {
        category: 'cameras',
        subcategory: 'Mirrorless Camera',
        brand: 'Canon',
        model: reqModelName,
        modelYear: null,
        notes: 'Vendor test submission for missing camera model',
      },
    });
    assert.equal(createReqRes.status, 201, JSON.stringify(createReqRes.data));
    assert.equal(createReqRes.data.ok, true);
    assert.equal(createReqRes.data.provisional, true);
    assert.equal(createReqRes.data.model.status, 'provisional');
    assert.equal(createReqRes.data.model.isActive, true);
    assert.equal(createReqRes.data.model.modelYear, null);

    const provisionalModelId = String(createReqRes.data.model.id);
    const requestId = String(createReqRes.data.request.id);
    createdModelIds.push(provisionalModelId);
    createdRequestIds.push(requestId);

    // 4) Cross-user file ownership check: vendor must be blocked (403) from attaching buyer's uploaded file
    const hijackRes = await apiJson(baseUrl, '/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: provisionalModelId,
        category: 'cameras',
        subcategory: 'Mirrorless Camera',
        brand: 'Canon',
        model: reqModelName,
        title: `Canon ${reqModelName} Body`,
        description: 'Clean mirrorless camera body with original cap and strap tested properly.',
        vendorPhotoAuthenticityConfirmed: true,
        targetStatus: 'Active',
        units: [
          {
            configurationKey: 'default',
            cosmeticGrade: 'Grade A',
            unitPriceNaira: 450000,
            photoEntries: [{ photoType: 'front', url: buyerImg.url, fileAttachmentId: buyerImg.fileId }],
          },
        ],
      },
    });
    assert.equal(hijackRes.status, 403, `Expected 403 for cross-user image attachment, got ${hijackRes.status}`);

    // 5) Publish Canon Eis60 immediately using provisional model + 2 uploaded photos + NO release year
    const publishCamRes = await apiJson(baseUrl, '/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: provisionalModelId,
        category: 'cameras',
        subcategory: 'Mirrorless Camera',
        brand: 'Canon',
        model: reqModelName,
        title: `Canon ${reqModelName} Mirrorless Camera`,
        description: 'Pre-owned mirrorless camera body with clean sensor, battery, and original strap.',
        warrantyMonths: 3,
        accessoriesIncluded: ['Battery', 'Charger', 'Strap'],
        vendorPhotoAuthenticityConfirmed: true,
        targetStatus: 'Active',
        units: [
          {
            configurationKey: 'body-only',
            quantityAvailable: 2,
            color: 'Black',
            cosmeticGrade: 'Grade A',
            unitPriceNaira: 485000,
            cameraShutterCount: 4200,
            subcategorySpecsJson: {
              'Camera Type': 'Mirrorless',
              'Lens Mount': 'RF Mount',
              'Megapixels': '24.2 MP',
              'Video Resolution': '4K 60fps',
            },
            photoEntries: [
              { photoType: 'front', url: img1.url, fileAttachmentId: img1.fileId },
              { photoType: 'back', url: img2.url, fileAttachmentId: img2.fileId },
            ],
          },
        ],
      },
    });
    assert.equal(publishCamRes.status, 201, JSON.stringify(publishCamRes.data));
    const camListingId = String(publishCamRes.data.listing.id);
    createdListingIds.push(camListingId);
    assert.equal(publishCamRes.data.listing.status, 'Active');
    assert.equal(publishCamRes.data.listing.images.length, 2);

    // Reload from DB and verify persistence of blank modelYear and 2 photos
    const [dbCamListing] = await db
      .select()
      .from(listingsTable)
      .where(eq(listingsTable.id, camListingId))
      .limit(1);
    assert.ok(dbCamListing);
    const camPayload = (dbCamListing.payload || {}) as Record<string, any>;
    assert.equal(camPayload.modelYear ?? null, null);
    assert.equal((camPayload.images as string[]).length, 2);

    const unitsApi = await apiJson(baseUrl, `/api/listings/${camListingId}/units`);
    assert.equal(unitsApi.status, 200);
    assert.equal(unitsApi.data.units[0].quantityAvailable, 2);
    assert.equal(unitsApi.data.units[0].subcategorySpecsJson['Lens Mount'], 'RF Mount');

    // 6) Publish accessory with 3 uploaded photos and quantityAvailable=7 (non-phone, no IMEI needed)
    const accModelsRes = await apiJson(baseUrl, '/api/catalogue/models?category=accessories');
    assert.equal(accModelsRes.status, 200);
    assert.ok(accModelsRes.data.models.length > 0, 'Expected seeded accessory models');
    const accModel = accModelsRes.data.models[0];

    const publishAccRes = await apiJson(baseUrl, '/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: accModel.id,
        category: 'accessories',
        brand: accModel.brand,
        model: accModel.model,
        title: `${accModel.brand} ${accModel.model} Multi-Photo Pack`,
        description: 'Quality verified accessory pack with 3 real photos and ready Lagos stock.',
        vendorPhotoAuthenticityConfirmed: true,
        targetStatus: 'Active',
        units: [
          {
            configurationKey: 'standard-pack',
            quantityAvailable: 7,
            color: 'Black',
            cosmeticGrade: 'Grade A',
            unitPriceNaira: 32000,
            photoEntries: [
              { photoType: 'front', url: img1.url, fileAttachmentId: img1.fileId },
              { photoType: 'back', url: img2.url, fileAttachmentId: img2.fileId },
              { photoType: 'other', url: img3.url, fileAttachmentId: img3.fileId },
            ],
          },
        ],
      },
    });
    assert.equal(publishAccRes.status, 201, JSON.stringify(publishAccRes.data));
    const accListingId = String(publishAccRes.data.listing.id);
    createdListingIds.push(accListingId);
    assert.equal(publishAccRes.data.listing.images.length, 3);

    // 7) Phone regression: must block publishing when missing mandatory 3 slots or IMEI
    const phoneModelsRes = await apiJson(baseUrl, '/api/catalogue/models?category=phones');
    assert.ok(phoneModelsRes.data.models.length > 0);
    const phoneModel = phoneModelsRes.data.models[0];
    const badPhoneRes = await apiJson(baseUrl, '/api/vendor/listings/guided', {
      method: 'POST',
      token: vendor.token,
      body: {
        catalogueModelId: phoneModel.id,
        category: 'phones',
        brand: phoneModel.brand,
        model: phoneModel.model,
        title: `${phoneModel.brand} ${phoneModel.model} Missing IMEI`,
        description: 'Testing strict phone validation rules for IMEI and 3-slot photography.',
        vendorPhotoAuthenticityConfirmed: true,
        targetStatus: 'Active',
        units: [
          {
            configurationKey: '128gb-black',
            imeiOrSerial: '',
            storage: '128GB',
            color: 'Black',
            cosmeticGrade: 'Grade A',
            unitPriceNaira: 400000,
            photoEntries: [{ photoType: 'front', url: img1.url, fileAttachmentId: img1.fileId }],
          },
        ],
      },
    });
    assert.equal(badPhoneRes.status, 400);

    // 8) Unauthorized admin catalogue governance check -> 403 for vendor/buyer
    const unauthAdminRes = await apiJson(baseUrl, `/api/admin/catalogue-models/${provisionalModelId}`, {
      method: 'PATCH',
      token: vendor.token,
      body: { status: 'approved' },
    });
    assert.equal(unauthAdminRes.status, 403);

    // 9) Admin rejects provisional model -> associated listing MUST remain preserved & Active
    const rejectRes = await apiJson(baseUrl, `/api/admin/catalogue-models/${provisionalModelId}`, {
      method: 'PATCH',
      token: admin.token,
      body: { status: 'rejected', rejectionReason: 'Spelling verification needed' },
    });
    assert.equal(rejectRes.status, 200, JSON.stringify(rejectRes.data));
    assert.equal(rejectRes.data.model.status, 'rejected');

    const [listingAfterReject] = await db
      .select()
      .from(listingsTable)
      .where(eq(listingsTable.id, camListingId))
      .limit(1);
    assert.ok(listingAfterReject, 'Listing must NEVER be deleted when catalogue model is rejected');
    assert.equal(((listingAfterReject.payload || {}) as Record<string, any>).status, 'Active');

    // 10) Admin approves then merges duplicate into an approved target model without duplicating listings
    const approveRes = await apiJson(baseUrl, `/api/admin/catalogue-models/${provisionalModelId}`, {
      method: 'PATCH',
      token: admin.token,
      body: { status: 'approved', isActive: true, rejectionReason: null },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.model.status, 'approved');

    const targetCamModelRes = await apiJson(baseUrl, '/api/catalogue/models?category=cameras');
    const mergeTarget = targetCamModelRes.data.models.find((m: any) => m.id !== provisionalModelId);
    if (mergeTarget) {
      const mergeRes = await apiJson(
        baseUrl,
        `/api/admin/catalogue-models/${provisionalModelId}/merge`,
        {
          method: 'POST',
          token: admin.token,
          body: { targetModelId: mergeTarget.id, reason: 'Integration test merge verification' },
        }
      );
      assert.equal(mergeRes.status, 200, JSON.stringify(mergeRes.data));
      assert.ok(mergeRes.data.updatedListingsCount >= 1);

      const [listingAfterMerge] = await db
        .select()
        .from(listingsTable)
        .where(eq(listingsTable.id, camListingId))
        .limit(1);
      assert.equal(
        ((listingAfterMerge.payload || {}) as Record<string, any>).catalogueModelId,
        mergeTarget.id
      );
    }
  } finally {
    // Clean up test rows in PostgreSQL
    if (createdListingIds.length > 0) {
      await db.delete(deviceUnits).where(inArray(deviceUnits.listingId, createdListingIds));
      await db.delete(listingsTable).where(inArray(listingsTable.id, createdListingIds));
    }
    if (createdRequestIds.length > 0) {
      await db
        .delete(catalogueModelRequests)
        .where(inArray(catalogueModelRequests.id, createdRequestIds));
    }
    if (createdModelIds.length > 0) {
      await db.delete(catalogueModels).where(inArray(catalogueModels.id, createdModelIds));
    }
    if (createdFileIds.length > 0) {
      await db.delete(fileAttachments).where(inArray(fileAttachments.id, createdFileIds));
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
