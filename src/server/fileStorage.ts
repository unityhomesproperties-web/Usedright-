import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { fileAccessLogs, fileAttachments } from '../db/schema.ts';
import {
  inspectAntivirusConfig,
  scanAndPersistFileAttachment,
  type AntivirusScanResult,
} from './antivirusScanner.ts';

export const UPLOADS_ROOT_DIR = process.env.URPLUG_UPLOADS_DIR
  ? path.resolve(process.env.URPLUG_UPLOADS_DIR)
  : path.join(os.tmpdir(), 'urplug-uploads');
const LEGACY_INDEX_PATH = path.join(UPLOADS_ROOT_DIR, 'attachments-index.json');

export interface ObjectStorageRuntimeConfig {
  enabled: boolean;
  providerName: 'r2' | 's3' | 'gcs_s3_interop' | 'none';
  bucket: string | null;
  endpoint: string | null;
  region: string;
  accessKeyConfigured: boolean;
  secretKeyConfigured: boolean;
  forcePathStyle: boolean;
  signedUrlTtlSeconds: number;
  missingVars: string[];
}

export function resolveObjectStorageConfig(): ObjectStorageRuntimeConfig {
  const r2Bucket = String(process.env.R2_BUCKET || '').trim();
  const s3Bucket = String(process.env.S3_BUCKET || '').trim();
  const gcsBucket = String(process.env.GCS_BUCKET || '').trim();
  const bucket = r2Bucket || s3Bucket || gcsBucket || null;
  const providerName: ObjectStorageRuntimeConfig['providerName'] = r2Bucket
    ? 'r2'
    : s3Bucket
    ? 's3'
    : gcsBucket
    ? 'gcs_s3_interop'
    : 'none';

  const endpoint =
    String(process.env.R2_ENDPOINT || process.env.S3_ENDPOINT || '').trim() || null;
  const region =
    String(
      process.env.S3_REGION ||
        process.env.AWS_REGION ||
        (providerName === 'r2' ? 'auto' : 'us-east-1')
    ).trim() || 'us-east-1';
  const accessKey = String(
    process.env.R2_ACCESS_KEY_ID ||
      process.env.S3_ACCESS_KEY_ID ||
      process.env.AWS_ACCESS_KEY_ID ||
      ''
  ).trim();
  const secretKey = String(
    process.env.R2_SECRET_ACCESS_KEY ||
      process.env.S3_SECRET_ACCESS_KEY ||
      process.env.AWS_SECRET_ACCESS_KEY ||
      ''
  ).trim();
  const forcePathStyle =
    String(process.env.S3_FORCE_PATH_STYLE || 'false').toLowerCase() === 'true';
  const ttlRaw = Number(process.env.OBJECT_STORAGE_SIGNED_URL_TTL_SECONDS || 300);
  const signedUrlTtlSeconds =
    Number.isFinite(ttlRaw) && ttlRaw >= 30 ? Math.min(Math.round(ttlRaw), 3600) : 300;

  const missingVars: string[] = [];
  if (bucket) {
    if (!accessKey) missingVars.push(providerName === 'r2' ? 'R2_ACCESS_KEY_ID' : 'S3_ACCESS_KEY_ID');
    if (!secretKey) missingVars.push(providerName === 'r2' ? 'R2_SECRET_ACCESS_KEY' : 'S3_SECRET_ACCESS_KEY');
    if (providerName === 'r2' && !endpoint) missingVars.push('R2_ENDPOINT');
  }

  return {
    enabled: Boolean(bucket && accessKey && secretKey && (providerName !== 'r2' || endpoint)),
    providerName,
    bucket,
    endpoint,
    region,
    accessKeyConfigured: Boolean(accessKey),
    secretKeyConfigured: Boolean(secretKey),
    forcePathStyle,
    signedUrlTtlSeconds,
    missingVars,
  };
}

let cachedS3Client: { key: string; client: S3Client } | null = null;

function getS3Client(): { client: S3Client; config: ObjectStorageRuntimeConfig } | null {
  const config = resolveObjectStorageConfig();
  if (!config.enabled || !config.bucket) return null;

  const accessKeyId = String(
    process.env.R2_ACCESS_KEY_ID ||
      process.env.S3_ACCESS_KEY_ID ||
      process.env.AWS_ACCESS_KEY_ID ||
      ''
  ).trim();
  const secretAccessKey = String(
    process.env.R2_SECRET_ACCESS_KEY ||
      process.env.S3_SECRET_ACCESS_KEY ||
      process.env.AWS_SECRET_ACCESS_KEY ||
      ''
  ).trim();

  const cacheKey = `${config.providerName}|${config.bucket}|${config.endpoint || ''}|${config.region}|${config.forcePathStyle}`;
  if (cachedS3Client && cachedS3Client.key === cacheKey) {
    return { client: cachedS3Client.client, config };
  }

  const client = new S3Client({
    region: config.region,
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    maxAttempts: 3,
  });
  cachedS3Client = { key: cacheKey, client };
  return { client, config };
}

export function isObjectStorageActive(): boolean {
  return resolveObjectStorageConfig().enabled;
}

export function inspectUploadStorageConfig(): {
  provider:
    | 's3_object_storage'
    | 'r2_object_storage'
    | 'gcs_s3_interop'
    | 'local_persistent'
    | 'local_ephemeral_tmp'
    | 'object_storage_misconfigured';
  uploadsRootDir: string;
  persistentConfigured: boolean;
  objectStorageBucketConfigured: boolean;
  objectStorageActive: boolean;
  missingObjectStorageVars: string[];
  antivirusConfigured: boolean;
  antivirusProvider: 'clamd_tcp' | 'http_endpoint' | 'none';
  signedUrlTtlSeconds: number;
  warning?: string;
} {
  const objCfg = resolveObjectStorageConfig();
  const avCfg = inspectAntivirusConfig();
  const customDirConfigured = Boolean(process.env.URPLUG_UPLOADS_DIR);
  const bucketConfigured = Boolean(objCfg.bucket);

  let provider:
    | 's3_object_storage'
    | 'r2_object_storage'
    | 'gcs_s3_interop'
    | 'local_persistent'
    | 'local_ephemeral_tmp'
    | 'object_storage_misconfigured';

  if (objCfg.enabled) {
    provider =
      objCfg.providerName === 'r2'
        ? 'r2_object_storage'
        : objCfg.providerName === 'gcs_s3_interop'
        ? 'gcs_s3_interop'
        : 's3_object_storage';
  } else if (bucketConfigured) {
    provider = 'object_storage_misconfigured';
  } else if (customDirConfigured) {
    provider = 'local_persistent';
  } else {
    provider = 'local_ephemeral_tmp';
  }

  const persistentConfigured = objCfg.enabled || customDirConfigured;
  const warning =
    provider === 'object_storage_misconfigured'
      ? `Object storage bucket is configured, but required credentials/endpoint are missing: ${objCfg.missingVars.join(', ')}.`
      : provider === 'local_ephemeral_tmp' && process.env.NODE_ENV === 'production'
      ? 'URPLUG_UPLOADS_DIR and R2/S3 object storage are unset in production; ephemeral temporary storage is unsafe and blocked for production uploads.'
      : undefined;

  return {
    provider,
    uploadsRootDir: UPLOADS_ROOT_DIR,
    persistentConfigured,
    objectStorageBucketConfigured: bucketConfigured,
    objectStorageActive: objCfg.enabled,
    missingObjectStorageVars: objCfg.missingVars,
    antivirusConfigured: avCfg.configured,
    antivirusProvider: avCfg.provider,
    signedUrlTtlSeconds: objCfg.signedUrlTtlSeconds,
    ...(warning ? { warning } : {}),
  };
}

if (!resolveObjectStorageConfig().enabled && !process.env.URPLUG_UPLOADS_DIR && process.env.NODE_ENV === 'production') {
  console.warn(
    '[UrPlug Storage Warning] Neither R2/S3 object storage nor URPLUG_UPLOADS_DIR is configured in production; uploads will fail closed.'
  );
}

if (!fs.existsSync(UPLOADS_ROOT_DIR)) {
  fs.mkdirSync(UPLOADS_ROOT_DIR, { recursive: true });
}

export type FileVisibility = 'private_case' | 'vendor_kyc' | 'private_avatar' | 'public_catalog';

export const ALLOWED_KYC_DOC_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_AVATAR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_CHAT_MEDIA_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
]);

export function resolveSafeUploadPath(storageKey: string): string {
  const safeKey = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(UPLOADS_ROOT_DIR, safeKey);
  if (!resolved.startsWith(UPLOADS_ROOT_DIR + path.sep)) {
    throw new Error('Unsafe storage path blocked.');
  }
  return resolved;
}

function buildObjectKey(storageKey: string, visibility: FileVisibility): string {
  const safeKey = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const prefix = visibility === 'public_catalog' ? 'public-catalog' : `private/${visibility}`;
  return `${prefix}/${safeKey}`;
}

export function verifyBinaryMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 8) return false;
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'video/mp4') {
    return buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'video/webm') {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  }
  return false;
}

export function decodeBase64FilePayload(rawBase64: string): Buffer {
  const stripped = String(rawBase64 || '').replace(/^data:[^;]+;base64,/, '');
  return Buffer.from(stripped, 'base64');
}

async function withStorageRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts) break;
      await new Promise((r) => setTimeout(r, 150 * attempt));
    }
  }
  throw lastErr;
}

function assertStorageWritable(): void {
  const info = inspectUploadStorageConfig();
  if (info.provider === 'object_storage_misconfigured') {
    throw new Error(
      `Object storage misconfigured; missing: ${info.missingObjectStorageVars.join(', ')}.`
    );
  }
  if (
    info.provider === 'local_ephemeral_tmp' &&
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_EPHEMERAL_STORAGE_IN_PROD !== 'true'
  ) {
    throw new Error(
      'Production upload blocked: configure R2/S3 object storage or persistent URPLUG_UPLOADS_DIR.'
    );
  }
}

export async function storeFileAttachment(params: {
  id?: string;
  ownerUid: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  visibility: FileVisibility;
  maxBytes?: number;
  runScan?: boolean;
}): Promise<{
  id: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  visibility: FileVisibility;
  scanStatus: string;
  storageProvider: string;
  scanResult?: AntivirusScanResult;
}> {
  assertStorageWritable();

  const mime = params.mimeType.toLowerCase().trim();
  const maxBytes = params.maxBytes ?? 10 * 1024 * 1024;
  if (!params.buffer || params.buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (params.buffer.length > maxBytes) {
    throw new Error(`Uploaded file exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit.`);
  }
  if (!verifyBinaryMagicBytes(params.buffer, mime)) {
    throw new Error(`File contents do not match declared signature (${mime}).`);
  }

  const fileId = params.id || `fil-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const ext =
    mime === 'application/pdf'
      ? 'pdf'
      : mime.split('/')[1]?.replace('jpeg', 'jpg') || 'bin';
  const fileKey = `${fileId}.${ext}`;
  const checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');

  const s3 = getS3Client();
  let storageKey = fileKey;
  let storageProvider = 'local';

  if (s3 && s3.config.bucket) {
    const objectKey = buildObjectKey(fileKey, params.visibility);
    await withStorageRetry(() =>
      s3.client.send(
        new PutObjectCommand({
          Bucket: s3.config.bucket!,
          Key: objectKey,
          Body: params.buffer,
          ContentType: mime,
          CacheControl:
            params.visibility === 'public_catalog'
              ? 'public, max-age=86400'
              : 'private, no-store',
          Metadata: {
            fileid: fileId,
            visibility: params.visibility,
            sha256: checksum,
          },
        })
      )
    );
    storageKey = `s3:${objectKey}`;
    storageProvider = s3.config.providerName;
  } else {
    const destPath = resolveSafeUploadPath(fileKey);
    fs.writeFileSync(destPath, params.buffer);
    storageProvider = process.env.URPLUG_UPLOADS_DIR ? 'local_persistent' : 'local_ephemeral_tmp';
  }

  const avCfg = inspectAntivirusConfig();
  // Never falsely report 'clean' when no antivirus scanning service is configured.
  const initialScanStatus = avCfg.configured ? 'pending' : 'unscanned';

  await db.insert(fileAttachments).values({
    id: fileId,
    ownerUid: params.ownerUid,
    storageKey,
    mimeType: mime,
    sizeBytes: params.buffer.length,
    sha256Checksum: checksum,
    scanStatus: initialScanStatus,
    visibility: params.visibility,
  });

  let finalScanStatus = initialScanStatus;
  let scanResult: AntivirusScanResult | undefined;

  if (avCfg.configured && params.runScan !== false) {
    scanResult = await scanAndPersistFileAttachment({
      fileId,
      buffer: params.buffer,
      fileName: params.fileName || fileKey,
      mimeType: mime,
      actorUid: params.ownerUid,
    });
    finalScanStatus = scanResult.status === 'infected' ? 'quarantined' : scanResult.status;
  }

  return {
    id: fileId,
    storageKey,
    mimeType: mime,
    sizeBytes: params.buffer.length,
    sha256Checksum: checksum,
    visibility: params.visibility,
    scanStatus: finalScanStatus,
    storageProvider,
    ...(scanResult ? { scanResult } : {}),
  };
}

function isS3StorageKey(storageKey: string): boolean {
  return String(storageKey || '').startsWith('s3:');
}

function extractS3ObjectKey(storageKey: string): string {
  return String(storageKey || '').slice(3).replace(/^\/+/, '');
}

export async function readStoredFileBuffer(storageKey: string): Promise<Buffer | null> {
  if (isS3StorageKey(storageKey)) {
    const s3 = getS3Client();
    if (!s3 || !s3.config.bucket) {
      throw new Error('Object storage client is not configured to read this s3: file key.');
    }
    const key = extractS3ObjectKey(storageKey);
    try {
      const resp = await withStorageRetry(() =>
        s3.client.send(
          new GetObjectCommand({
            Bucket: s3.config.bucket!,
            Key: key,
          })
        )
      );
      if (!resp.Body) return null;
      const bytes = await resp.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err: any) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        return null;
      }
      throw err;
    }
  }

  const diskPath = resolveSafeUploadPath(storageKey);
  if (!fs.existsSync(diskPath)) return null;
  return fs.readFileSync(diskPath);
}

export async function storedFileExists(storageKey: string): Promise<boolean> {
  if (isS3StorageKey(storageKey)) {
    const s3 = getS3Client();
    if (!s3 || !s3.config.bucket) return false;
    try {
      await s3.client.send(
        new HeadObjectCommand({
          Bucket: s3.config.bucket,
          Key: extractS3ObjectKey(storageKey),
        })
      );
      return true;
    } catch {
      return false;
    }
  }
  const diskPath = resolveSafeUploadPath(storageKey);
  return fs.existsSync(diskPath);
}

export async function getStoredObjectMetadata(storageKey: string): Promise<{
  exists: boolean;
  sizeBytes?: number;
  contentType?: string;
  etag?: string;
  provider: string;
}> {
  if (isS3StorageKey(storageKey)) {
    const s3 = getS3Client();
    if (!s3 || !s3.config.bucket) {
      return { exists: false, provider: 'object_storage_misconfigured' };
    }
    try {
      const head = await s3.client.send(
        new HeadObjectCommand({
          Bucket: s3.config.bucket,
          Key: extractS3ObjectKey(storageKey),
        })
      );
      return {
        exists: true,
        sizeBytes: head.ContentLength,
        contentType: head.ContentType,
        etag: head.ETag,
        provider: s3.config.providerName,
      };
    } catch {
      return { exists: false, provider: s3.config.providerName };
    }
  }
  const diskPath = resolveSafeUploadPath(storageKey);
  if (!fs.existsSync(diskPath)) {
    return { exists: false, provider: 'local' };
  }
  const stat = fs.statSync(diskPath);
  return { exists: true, sizeBytes: stat.size, provider: 'local' };
}

export async function deleteStoredFileObject(storageKey: string): Promise<boolean> {
  if (isS3StorageKey(storageKey)) {
    const s3 = getS3Client();
    if (!s3 || !s3.config.bucket) return false;
    await withStorageRetry(() =>
      s3.client.send(
        new DeleteObjectCommand({
          Bucket: s3.config.bucket!,
          Key: extractS3ObjectKey(storageKey),
        })
      )
    );
    return true;
  }
  const diskPath = resolveSafeUploadPath(storageKey);
  if (fs.existsSync(diskPath)) {
    fs.unlinkSync(diskPath);
    return true;
  }
  return false;
}

/**
 * Generates a short-lived pre-signed GET URL for S3/R2-backed files.
 * Returns null when storage is local-disk (serve via authenticated `/api/files/:id` route).
 */
export async function createSignedDownloadUrl(params: {
  storageKey: string;
  mimeType: string;
  expiresInSeconds?: number;
  forceAttachment?: boolean;
}): Promise<{ url: string; expiresInSeconds: number } | null> {
  if (!isS3StorageKey(params.storageKey)) return null;
  const s3 = getS3Client();
  if (!s3 || !s3.config.bucket) return null;

  const ttl = Math.max(
    30,
    Math.min(params.expiresInSeconds ?? s3.config.signedUrlTtlSeconds, 3600)
  );
  const safeName = path.basename(extractS3ObjectKey(params.storageKey)).replace(/[^a-zA-Z0-9._-]/g, '_');

  const cmd = new GetObjectCommand({
    Bucket: s3.config.bucket,
    Key: extractS3ObjectKey(params.storageKey),
    ResponseContentType: params.mimeType,
    ...(params.forceAttachment
      ? { ResponseContentDisposition: `attachment; filename="${safeName}"` }
      : {}),
  });
  const url = await getSignedUrl(s3.client, cmd, { expiresIn: ttl });
  return { url, expiresInSeconds: ttl };
}

export async function getFileAttachmentRecord(fileId: string) {
  const rows = await db
    .select()
    .from(fileAttachments)
    .where(eq(fileAttachments.id, fileId))
    .limit(1);
  if (rows[0]) {
    return rows[0];
  }

  // Fallback read from legacy attachments-index.json if present for pre-migration chat files
  try {
    if (fs.existsSync(LEGACY_INDEX_PATH)) {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_INDEX_PATH, 'utf8')) as Record<string, any>;
      const match = legacy[fileId];
      if (match && match.diskFileName) {
        return {
          id: fileId,
          ownerUid: String(match.senderId || 'legacy'),
          storageKey: String(match.diskFileName),
          mimeType: String(match.mimeType || 'application/octet-stream'),
          sizeBytes: Number(match.sizeBytes || 0),
          sha256Checksum: '',
          scanStatus: 'unscanned',
          visibility: 'private_case',
          createdAt: new Date(match.uploadedAt || Date.now()),
          legacyConversationId: match.conversationId ? String(match.conversationId) : undefined,
        };
      }
    }
  } catch {
    // Ignore corrupt legacy JSON
  }
  return null;
}

export async function recordFileAccessLog(params: {
  fileId: string;
  actorUid: string;
  actorRole: string;
  reason: string;
}): Promise<void> {
  // Only insert FK log if row exists in file_attachments table
  const rows = await db
    .select({ id: fileAttachments.id })
    .from(fileAttachments)
    .where(eq(fileAttachments.id, params.fileId))
    .limit(1);
  if (!rows[0]) return;

  await db.insert(fileAccessLogs).values({
    fileId: params.fileId,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    reason: params.reason,
  });
}

export function extractUploadedFileIdFromUrl(url?: string | null): string | null {
  const clean = String(url || '').trim();
  if (!clean) return null;
  const match = clean.match(/(?:^|\/)api\/files\/([a-zA-Z0-9._-]+)/i);
  return match?.[1] ? match[1] : null;
}

export async function assertUploadedFileOwnership(params: {
  entries: Array<{ url?: string | null; fileAttachmentId?: string | null }>;
  actorUid: string;
  isStaffManager?: boolean;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (params.isStaffManager) {
    return { ok: true };
  }
  const checkedIds = new Set<string>();
  for (const entry of params.entries) {
    const fileId = entry.fileAttachmentId?.trim() || extractUploadedFileIdFromUrl(entry.url);
    if (!fileId || checkedIds.has(fileId)) continue;
    checkedIds.add(fileId);

    const record = await getFileAttachmentRecord(fileId);
    if (!record) {
      return {
        ok: false,
        status: 400,
        error: `Uploaded file "${fileId}" could not be found. Please re-upload your photo.`,
      };
    }
    if (record.ownerUid !== params.actorUid) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Uploaded product media belongs to another user or vendor account.',
      };
    }
  }
  return { ok: true };
}
