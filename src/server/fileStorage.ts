import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { fileAccessLogs, fileAttachments } from '../db/schema.ts';

export const UPLOADS_ROOT_DIR = process.env.URPLUG_UPLOADS_DIR
  ? path.resolve(process.env.URPLUG_UPLOADS_DIR)
  : path.join(os.tmpdir(), 'urplug-uploads');
const LEGACY_INDEX_PATH = path.join(UPLOADS_ROOT_DIR, 'attachments-index.json');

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

export async function storeFileAttachment(params: {
  id?: string;
  ownerUid: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  visibility: FileVisibility;
  maxBytes?: number;
}): Promise<{
  id: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  visibility: FileVisibility;
}> {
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
  const storageKey = `${fileId}.${ext}`;
  const destPath = resolveSafeUploadPath(storageKey);

  fs.writeFileSync(destPath, params.buffer);
  const checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');

  await db.insert(fileAttachments).values({
    id: fileId,
    ownerUid: params.ownerUid,
    storageKey,
    mimeType: mime,
    sizeBytes: params.buffer.length,
    sha256Checksum: checksum,
    scanStatus: 'clean',
    visibility: params.visibility,
  });

  return {
    id: fileId,
    storageKey,
    mimeType: mime,
    sizeBytes: params.buffer.length,
    sha256Checksum: checksum,
    visibility: params.visibility,
  };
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
          scanStatus: 'clean',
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
