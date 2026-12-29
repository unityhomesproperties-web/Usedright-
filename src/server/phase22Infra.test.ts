import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import { test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { fileAttachments, immutableAuditLogs, listingChangeHistory, listings } from '../db/schema.ts';
import {
  EICAR_TEST_SIGNATURE,
  inspectAntivirusConfig,
  scanAndPersistFileAttachment,
  scanBufferForMalware,
} from './antivirusScanner.ts';
import {
  createSignedDownloadUrl,
  deleteStoredFileObject,
  inspectUploadStorageConfig,
  storeFileAttachment,
} from './fileStorage.ts';
import {
  inspectNotificationProviders,
  normalizePhoneNumberForSms,
  sendTransactionalEmail,
  sendTransactionalSms,
} from './notifications/emailSmsProvider.ts';
import { inspectFirebaseAdminConfig } from '../lib/firebase-admin.ts';

const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3000';
const TINY_VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

async function demoLogin(email: string): Promise<{ token: string; user: any }> {
  const res = await fetch(`${BASE}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as any;
}

function startMockClamdServer(mode: 'clean_and_eicar' | 'timeout' | 'error'): Promise<{
  host: string;
  port: number;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      const received: Buffer[] = [];
      let headerParsed = false;
      let expectedCmd = '';

      socket.on('data', (chunk) => {
        received.push(Buffer.from(chunk));
        if (mode === 'timeout') {
          return; // Intentionally hang to verify fail-closed timeout handling
        }
        const buf = Buffer.concat(received);
        if (!headerParsed) {
          const nul = buf.indexOf(0);
          if (nul === -1) return;
          expectedCmd = buf.subarray(0, nul).toString('ascii');
          headerParsed = true;
        }
        // Check if EOF uint32BE(0) reached at end of INSTREAM
        const nul = buf.indexOf(0);
        const body = buf.subarray(nul + 1);
        let pos = 0;
        const payloadChunks: Buffer[] = [];
        let gotEof = false;
        while (pos + 4 <= body.length) {
          const len = body.readUInt32BE(pos);
          pos += 4;
          if (len === 0) {
            gotEof = true;
            break;
          }
          if (pos + len > body.length) break;
          payloadChunks.push(body.subarray(pos, pos + len));
          pos += len;
        }
        if (!gotEof || expectedCmd !== 'zINSTREAM') return;
        const content = Buffer.concat(payloadChunks).toString('utf8');
        if (mode === 'error') {
          socket.end('stream: InternalScannerFailure ERROR\0');
        } else if (content.includes(EICAR_TEST_SIGNATURE)) {
          socket.end('stream: Eicar-Test-Signature FOUND\0');
        } else {
          socket.end('stream: OK\0');
        }
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve({
        host: '127.0.0.1',
        port: addr.port,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

test('Phase 2.2 Infrastructure: Storage guards, ClamAV INSTREAM fail-closed scanner, notification dispatcher, Firebase config & archived visibility', async (t) => {
  const tag = `p22qa-${Date.now().toString(36)}`;
  const admin = await demoLogin('admin@usedright.demo');
  const vendor = await demoLogin('vendor@usedright.demo');
  const buyer = await demoLogin('customer@usedright.demo');

  const createdFileIds: string[] = [];
  const createdStorageKeys: string[] = [];

  const origEnv = {
    NODE_ENV: process.env.NODE_ENV,
    R2_BUCKET: process.env.R2_BUCKET,
    R2_ENDPOINT: process.env.R2_ENDPOINT,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    S3_BUCKET: process.env.S3_BUCKET,
    URPLUG_UPLOADS_DIR: process.env.URPLUG_UPLOADS_DIR,
    CLAMAV_HOST: process.env.CLAMAV_HOST,
    CLAMAV_PORT: process.env.CLAMAV_PORT,
    AV_SCAN_ENDPOINT: process.env.AV_SCAN_ENDPOINT,
  };

  t.after(async () => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const key of createdStorageKeys) {
      await deleteStoredFileObject(key).catch(() => {});
    }
    if (createdFileIds.length > 0) {
      await db.delete(immutableAuditLogs).where(inArray(immutableAuditLogs.targetId, createdFileIds)).catch(() => {});
      await db.delete(fileAttachments).where(inArray(fileAttachments.id, createdFileIds)).catch(() => {});
    }
  });

  await t.test('1. Storage config detection, production fail-closed guard & orphaned 404 honesty', async () => {
    delete process.env.R2_BUCKET;
    delete process.env.S3_BUCKET;
    delete process.env.URPLUG_UPLOADS_DIR;

    const localInfo = inspectUploadStorageConfig();
    assert.equal(localInfo.provider, 'local_ephemeral_tmp');
    assert.equal(localInfo.objectStorageActive, false);

    // Partial R2 config reports object_storage_misconfigured and blocks writes
    process.env.R2_BUCKET = 'urplug-test-bucket';
    const misInfo = inspectUploadStorageConfig();
    assert.equal(misInfo.provider, 'object_storage_misconfigured');
    assert.ok(misInfo.missingObjectStorageVars.includes('R2_ENDPOINT'));
    await assert.rejects(
      () =>
        storeFileAttachment({
          ownerUid: vendor.user.uid,
          fileName: 'blocked.png',
          mimeType: 'image/png',
          buffer: TINY_VALID_PNG,
          visibility: 'public_catalog',
        }),
      /misconfigured/i
    );
    delete process.env.R2_BUCKET;

    // Production without persistent dir or object storage fails closed
    process.env.NODE_ENV = 'production';
    await assert.rejects(
      () =>
        storeFileAttachment({
          ownerUid: vendor.user.uid,
          fileName: 'ephemeral-blocked.png',
          mimeType: 'image/png',
          buffer: TINY_VALID_PNG,
          visibility: 'public_catalog',
        }),
      /Production upload blocked/i
    );
    process.env.NODE_ENV = origEnv.NODE_ENV;

    // Signed URL returns null for local disk keys
    assert.equal(
      await createSignedDownloadUrl({ storageKey: 'local-file.png', mimeType: 'image/png' }),
      null
    );

    // Known orphaned ephemeral attachment honestly returns 404 and DB metadata stays intact
    const orphanRes = await fetch(`${BASE}/api/files/fil-1796995758608-037cbeab`);
    assert.equal(orphanRes.status, 404);
    const [orphanRow] = await db
      .select()
      .from(fileAttachments)
      .where(eq(fileAttachments.id, 'fil-1796995758608-037cbeab'))
      .limit(1);
    assert.ok(orphanRow, 'Orphaned attachment metadata row must remain preserved for audit');
  });

  await t.test('2. Antivirus scanner: clean, EICAR, unsupported, oversized, malformed, timeout, unavailable, error, repeat scan & pending 423', async () => {
    const okClamd = await startMockClamdServer('clean_and_eicar');
    const timeoutClamd = await startMockClamdServer('timeout');
    const errClamd = await startMockClamdServer('error');

    try {
      process.env.CLAMAV_HOST = okClamd.host;
      process.env.CLAMAV_PORT = String(okClamd.port);
      assert.equal(inspectAntivirusConfig().provider, 'clamd_tcp');

      // 2a. Clean test file -> 'clean'
      const cleanScan = await scanBufferForMalware({
        buffer: TINY_VALID_PNG,
        fileName: 'clean.png',
        mimeType: 'image/png',
      });
      assert.equal(cleanScan.status, 'clean');

      // 2b. EICAR standard test signature -> 'quarantined'
      const eicarBuf = Buffer.concat([TINY_VALID_PNG, Buffer.from(EICAR_TEST_SIGNATURE, 'ascii')]);
      const eicarScan = await scanBufferForMalware({
        buffer: eicarBuf,
        fileName: 'eicar.png',
        mimeType: 'image/png',
      });
      assert.equal(eicarScan.status, 'quarantined');
      assert.match(eicarScan.threatName || '', /eicar/i);

      // 2c. Store EICAR-tagged valid PNG -> automatically quarantined and blocked with 403
      const storedEicar = await storeFileAttachment({
        ownerUid: vendor.user.uid,
        fileName: 'eicar-upload.png',
        mimeType: 'image/png',
        buffer: eicarBuf,
        visibility: 'public_catalog',
      });
      createdFileIds.push(storedEicar.id);
      createdStorageKeys.push(storedEicar.storageKey);
      assert.equal(storedEicar.scanStatus, 'quarantined');
      assert.equal((await fetch(`${BASE}/api/files/${storedEicar.id}`)).status, 403);

      // 2d. Unsupported / oversized / malformed files rejected before storage
      await assert.rejects(
        () =>
          storeFileAttachment({
            ownerUid: vendor.user.uid,
            fileName: 'bad.exe',
            mimeType: 'application/x-msdownload',
            buffer: Buffer.from('MZ1234567890'),
            visibility: 'public_catalog',
          }),
        /signature/i
      );
      await assert.rejects(
        () =>
          storeFileAttachment({
            ownerUid: vendor.user.uid,
            fileName: 'huge.png',
            mimeType: 'image/png',
            buffer: Buffer.alloc(10 * 1024 * 1024 + 10),
            visibility: 'public_catalog',
          }),
        /limit/i
      );
      await assert.rejects(
        () =>
          storeFileAttachment({
            ownerUid: vendor.user.uid,
            fileName: 'fake.png',
            mimeType: 'image/png',
            buffer: Buffer.from('not-a-real-png-header'),
            visibility: 'public_catalog',
          }),
        /signature/i
      );

      // 2e. Scanner timeout -> fail-closed 'failed' (never clean)
      process.env.CLAMAV_PORT = String(timeoutClamd.port);
      const timeoutRes = await scanBufferForMalware({
        buffer: TINY_VALID_PNG,
        fileName: 'timeout.png',
        mimeType: 'image/png',
        timeoutMsOverride: 250,
      });
      assert.equal(timeoutRes.status, 'failed');
      assert.equal(timeoutRes.retryable, true);

      // 2f. Scanner unavailable -> fail-closed 'failed'
      const closedPort = timeoutClamd.port + 1;
      process.env.CLAMAV_PORT = String(closedPort);
      const unavailRes = await scanBufferForMalware({
        buffer: TINY_VALID_PNG,
        fileName: 'unavail.png',
        mimeType: 'image/png',
        timeoutMsOverride: 500,
      });
      assert.equal(unavailRes.status, 'failed');

      // 2g. Scanner ERROR response -> fail-closed 'failed'
      process.env.CLAMAV_PORT = String(errClamd.port);
      const errRes = await scanBufferForMalware({
        buffer: TINY_VALID_PNG,
        fileName: 'err.png',
        mimeType: 'image/png',
      });
      assert.equal(errRes.status, 'failed');

      // 2h. Repeated scan & pending download 423
      process.env.CLAMAV_PORT = String(okClamd.port);
      const storedClean = await storeFileAttachment({
        ownerUid: vendor.user.uid,
        fileName: 'rescan.png',
        mimeType: 'image/png',
        buffer: TINY_VALID_PNG,
        visibility: 'public_catalog',
        runScan: false,
      });
      createdFileIds.push(storedClean.id);
      createdStorageKeys.push(storedClean.storageKey);
      assert.equal(storedClean.scanStatus, 'pending');
      assert.equal((await fetch(`${BASE}/api/files/${storedClean.id}`)).status, 423);

      const repeatScan = await scanAndPersistFileAttachment({
        fileId: storedClean.id,
        buffer: TINY_VALID_PNG,
        fileName: 'rescan.png',
        mimeType: 'image/png',
      });
      assert.equal(repeatScan.status, 'clean');
      assert.equal((await fetch(`${BASE}/api/files/${storedClean.id}`)).status, 200);

      // 2i. Admin file health & rescan route RBAC
      assert.equal((await fetch(`${BASE}/api/admin/files/health`)).status, 401);
      assert.equal(
        (await fetch(`${BASE}/api/admin/files/health`, { headers: { Authorization: `Bearer ${buyer.token}` } })).status,
        403
      );
      const admHealth = await fetch(`${BASE}/api/admin/files/health`, {
        headers: { Authorization: `Bearer ${admin.token}` },
      });
      assert.equal(admHealth.status, 200);
      assert.equal(
        (
          await fetch(`${BASE}/api/admin/files/${storedClean.id}/rescan`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${buyer.token}` },
          })
        ).status,
        403
      );
    } finally {
      await okClamd.close();
      await timeoutClamd.close();
      await errClamd.close();
    }
  });

  await t.test('3. Notification provider, Firebase Admin config & HTTP AV endpoint check', async () => {
    assert.equal(normalizePhoneNumberForSms('0803 123 4567'), '2348031234567');
    assert.equal(normalizePhoneNumberForSms('+2348099998888'), '2348099998888');
    assert.equal(normalizePhoneNumberForSms('bad'), null);

    const nInfo = inspectNotificationProviders();
    assert.equal(nInfo.email.configured, false);
    assert.equal(nInfo.sms.configured, false);

    const eRes = await sendTransactionalEmail({
      toEmail: 'test@example.com',
      subject: 'Unconfigured test',
      text: 'Hello',
    });
    assert.equal(eRes.deliveryState, 'unconfigured');

    const sRes = await sendTransactionalSms({
      toPhone: '08031234567',
      text: 'Test',
    });
    assert.equal(sRes.deliveryState, 'unconfigured');

    const fbInfo = inspectFirebaseAdminConfig();
    assert.equal(fbInfo.projectId, 'qualified-factor-4kpm1');
    assert.equal(fbInfo.serviceAccountConfigured, false);

    // Quick HTTP AV endpoint mock test
    const httpAv = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'clean' }));
      });
    });
    await new Promise<void>((r) => httpAv.listen(0, '127.0.0.1', () => r()));
    const addr = httpAv.address() as net.AddressInfo;
    try {
      delete process.env.CLAMAV_HOST;
      process.env.AV_SCAN_ENDPOINT = `http://127.0.0.1:${addr.port}/scan`;
      const httpScan = await scanBufferForMalware({
        buffer: TINY_VALID_PNG,
        fileName: 'http-clean.png',
        mimeType: 'image/png',
      });
      assert.equal(httpScan.status, 'clean');
      assert.equal(httpScan.provider, 'http_endpoint');
    } finally {
      await new Promise<void>((r) => httpAv.close(() => r()));
    }
  });

  await t.test('4. Archived Phase 3 test listings hidden from customers & preserved for owner/admin', async () => {
    const archivedIds = ['dev-p3-acc-1797582398079-164', 'dev-p3-phone-1797582398109-898'];

    const anonState = (await (await fetch(`${BASE}/api/state`)).json()) as any;
    const buyerState = (await (
      await fetch(`${BASE}/api/state`, { headers: { Authorization: `Bearer ${buyer.token}` } })
    ).json()) as any;
    const adminState = (await (
      await fetch(`${BASE}/api/state`, { headers: { Authorization: `Bearer ${admin.token}` } })
    ).json()) as any;

    for (const id of archivedIds) {
      assert.equal(
        anonState.listings.some((l: any) => l.id === id),
        false,
        `Archived listing ${id} must NOT be visible to public visitors`
      );
      assert.equal(
        buyerState.listings.some((l: any) => l.id === id),
        false,
        `Archived listing ${id} must NOT be visible to ordinary buyers`
      );
      assert.equal(
        adminState.listings.some((l: any) => l.id === id),
        true,
        `Archived listing ${id} must stay visible to admin for audit history`
      );
    }

    const dbRows = await db
      .select({ id: listings.id, listingStatus: listings.listingStatus })
      .from(listings)
      .where(inArray(listings.id, archivedIds));
    assert.equal(dbRows.length, 2);
    assert.ok(dbRows.every((r) => r.listingStatus === 'archived'));

    const histRows = await db
      .select({ listingId: listingChangeHistory.listingId, changeType: listingChangeHistory.changeType })
      .from(listingChangeHistory)
      .where(inArray(listingChangeHistory.listingId, archivedIds));
    assert.ok(histRows.some((h) => h.changeType === 'archive'));
  });
});
