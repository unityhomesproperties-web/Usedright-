import net from 'node:net';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { fileAttachments } from '../db/schema.ts';
import { appendImmutableAuditLog } from './repository.ts';

export type AvScanVerdict = 'clean' | 'infected' | 'quarantined' | 'failed' | 'pending' | 'unscanned';

export interface AntivirusConfigInfo {
  configured: boolean;
  provider: 'clamd_tcp' | 'http_endpoint' | 'none';
  host?: string;
  port?: number;
  endpointHost?: string;
  timeoutMs: number;
}

export interface AntivirusScanResult {
  status: AvScanVerdict;
  provider: 'clamd_tcp' | 'http_endpoint' | 'none';
  threatName?: string;
  error?: string;
  scannedAt: string;
  durationMs: number;
  retryable: boolean;
}

const DEFAULT_SCAN_TIMEOUT_MS = 10_000;
const CLAMD_CHUNK_BYTES = 64 * 1024;
// Standard safe EICAR antivirus test string (never real malware)
export const EICAR_TEST_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function resolveScanTimeoutMs(override?: number): number {
  const raw = override ?? Number(process.env.AV_SCAN_TIMEOUT_MS || DEFAULT_SCAN_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw < 100) return DEFAULT_SCAN_TIMEOUT_MS;
  return Math.min(Math.round(raw), 60_000);
}

export function inspectAntivirusConfig(): AntivirusConfigInfo {
  const clamHost = String(process.env.CLAMAV_HOST || '').trim();
  const clamPortRaw = Number(process.env.CLAMAV_PORT || 3310);
  const clamPort = Number.isInteger(clamPortRaw) && clamPortRaw > 0 && clamPortRaw <= 65535 ? clamPortRaw : 3310;
  const httpEndpoint = String(process.env.AV_SCAN_ENDPOINT || '').trim();
  const timeoutMs = resolveScanTimeoutMs();

  if (clamHost) {
    return {
      configured: true,
      provider: 'clamd_tcp',
      host: clamHost,
      port: clamPort,
      timeoutMs,
    };
  }
  if (httpEndpoint) {
    let endpointHost: string | undefined;
    try {
      const parsed = new URL(httpEndpoint);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        endpointHost = parsed.host;
      }
    } catch {
      endpointHost = undefined;
    }
    return {
      configured: Boolean(endpointHost),
      provider: endpointHost ? 'http_endpoint' : 'none',
      endpointHost,
      timeoutMs,
    };
  }
  return {
    configured: false,
    provider: 'none',
    timeoutMs,
  };
}

/**
 * Scans a buffer via ClamAV `clamd` TCP `zINSTREAM\0` protocol.
 * Protocol: send `zINSTREAM\0`, chunks of `<uint32BE len><bytes>`, terminate with `<uint32BE 0>`.
 * Response examples:
 * - `stream: OK`
 * - `stream: Eicar-Signature FOUND`
 */
function scanViaClamdTcp(params: {
  buffer: Buffer;
  host: string;
  port: number;
  timeoutMs: number;
}): Promise<{ verdict: 'clean' | 'infected' | 'failed'; threatName?: string; error?: string; retryable: boolean }> {
  return new Promise((resolve) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const socket = new net.Socket();

    const finish = (res: { verdict: 'clean' | 'infected' | 'failed'; threatName?: string; error?: string; retryable: boolean }) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(res);
    };

    socket.setTimeout(params.timeoutMs);

    socket.on('timeout', () => {
      finish({ verdict: 'failed', error: `ClamAV scan timed out after ${params.timeoutMs}ms.`, retryable: true });
    });

    socket.on('error', (err) => {
      finish({ verdict: 'failed', error: `ClamAV connection error: ${err.message}`, retryable: true });
    });

    socket.on('data', (data) => {
      chunks.push(Buffer.from(data));
      const full = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
      if (/\bOK\b/i.test(full) || /\bFOUND\b/i.test(full) || /\bERROR\b/i.test(full)) {
        if (/FOUND/i.test(full)) {
          const match = full.match(/stream:\s*(.+?)\s*FOUND/i);
          finish({
            verdict: 'infected',
            threatName: match?.[1]?.trim() || 'MalwareSignature',
            retryable: false,
          });
        } else if (/ERROR/i.test(full)) {
          finish({ verdict: 'failed', error: `ClamAV reported error: ${full}`, retryable: true });
        } else {
          finish({ verdict: 'clean', retryable: false });
        }
      }
    });

    socket.on('close', () => {
      if (!settled) {
        const full = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
        if (full && /\bOK\b/i.test(full)) {
          finish({ verdict: 'clean', retryable: false });
        } else if (full && /FOUND/i.test(full)) {
          const match = full.match(/stream:\s*(.+?)\s*FOUND/i);
          finish({
            verdict: 'infected',
            threatName: match?.[1]?.trim() || 'MalwareSignature',
            retryable: false,
          });
        } else {
          finish({ verdict: 'failed', error: 'ClamAV closed connection before returning a valid verdict.', retryable: true });
        }
      }
    });

    socket.connect(params.port, params.host, () => {
      try {
        socket.write(Buffer.from('zINSTREAM\0', 'ascii'));
        for (let offset = 0; offset < params.buffer.length; offset += CLAMD_CHUNK_BYTES) {
          const slice = params.buffer.subarray(offset, offset + CLAMD_CHUNK_BYTES);
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeUInt32BE(slice.length, 0);
          socket.write(lenBuf);
          socket.write(slice);
        }
        const eofBuf = Buffer.alloc(4);
        eofBuf.writeUInt32BE(0, 0);
        socket.write(eofBuf);
      } catch (err) {
        finish({
          verdict: 'failed',
          error: `ClamAV stream write error: ${err instanceof Error ? err.message : String(err)}`,
          retryable: true,
        });
      }
    });
  });
}

async function scanViaHttpEndpoint(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  endpoint: string;
  timeoutMs: number;
}): Promise<{ verdict: 'clean' | 'infected' | 'failed'; threatName?: string; error?: string; retryable: boolean }> {
  let parsed: URL;
  try {
    parsed = new URL(params.endpoint);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { verdict: 'failed', error: 'AV_SCAN_ENDPOINT must use http:// or https://.', retryable: false };
    }
  } catch {
    return { verdict: 'failed', error: 'AV_SCAN_ENDPOINT is not a valid URL.', retryable: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  const apiKey = String(process.env.AV_SCAN_API_KEY || '').trim();

  try {
    const res = await fetch(parsed.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        fileName: params.fileName,
        mimeType: params.mimeType,
        sizeBytes: params.buffer.length,
        contentBase64: params.buffer.toString('base64'),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        verdict: 'failed',
        error: `AV HTTP scanner returned HTTP ${res.status}.`,
        retryable: res.status >= 500 || res.status === 429,
      };
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const rawStatus = String(json.status || json.verdict || '').toLowerCase();
    if (json.clean === true || rawStatus === 'clean' || rawStatus === 'ok') {
      return { verdict: 'clean', retryable: false };
    }
    if (json.infected === true || rawStatus === 'infected' || rawStatus === 'quarantined' || rawStatus === 'malicious') {
      return {
        verdict: 'infected',
        threatName: String(json.threatName || json.signature || 'ThreatDetected'),
        retryable: false,
      };
    }
    return {
      verdict: 'failed',
      error: 'AV HTTP scanner returned an ambiguous or unrecognized verdict (fail-closed).',
      retryable: true,
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      verdict: 'failed',
      error: isAbort
        ? `AV HTTP scan timed out after ${params.timeoutMs}ms.`
        : `AV HTTP scan request failed: ${err?.message || String(err)}`,
      retryable: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fail-closed antivirus scan dispatcher.
 * Never marks a file 'clean' unless a configured scanner explicitly verifies it.
 */
export async function scanBufferForMalware(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  timeoutMsOverride?: number;
}): Promise<AntivirusScanResult> {
  const startedAt = Date.now();
  const scannedAt = new Date().toISOString();
  const cfg = inspectAntivirusConfig();
  const timeoutMs = resolveScanTimeoutMs(params.timeoutMsOverride);

  if (!cfg.configured || cfg.provider === 'none') {
    return {
      status: 'unscanned',
      provider: 'none',
      scannedAt,
      durationMs: Date.now() - startedAt,
      retryable: true,
      error: 'No antivirus scanner configured (CLAMAV_HOST or AV_SCAN_ENDPOINT unset).',
    };
  }

  const outcome =
    cfg.provider === 'clamd_tcp' && cfg.host && cfg.port
      ? await scanViaClamdTcp({
          buffer: params.buffer,
          host: cfg.host,
          port: cfg.port,
          timeoutMs,
        })
      : await scanViaHttpEndpoint({
          buffer: params.buffer,
          fileName: params.fileName,
          mimeType: params.mimeType,
          endpoint: String(process.env.AV_SCAN_ENDPOINT || '').trim(),
          timeoutMs,
        });

  if (outcome.verdict === 'clean') {
    return {
      status: 'clean',
      provider: cfg.provider,
      scannedAt,
      durationMs: Date.now() - startedAt,
      retryable: false,
    };
  }
  if (outcome.verdict === 'infected') {
    return {
      status: 'quarantined',
      provider: cfg.provider,
      threatName: outcome.threatName,
      scannedAt,
      durationMs: Date.now() - startedAt,
      retryable: false,
    };
  }
  return {
    status: 'failed',
    provider: cfg.provider,
    error: outcome.error,
    scannedAt,
    durationMs: Date.now() - startedAt,
    retryable: outcome.retryable,
  };
}

export async function scanAndPersistFileAttachment(params: {
  fileId: string;
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  actorUid?: string;
  timeoutMsOverride?: number;
}): Promise<AntivirusScanResult> {
  const result = await scanBufferForMalware({
    buffer: params.buffer,
    fileName: params.fileName,
    mimeType: params.mimeType,
    timeoutMsOverride: params.timeoutMsOverride,
  });

  // Fail-closed: only persist 'clean' when explicitly verified by a real scanner
  const persistedStatus = result.status === 'infected' ? 'quarantined' : result.status;

  await db
    .update(fileAttachments)
    .set({ scanStatus: persistedStatus })
    .where(eq(fileAttachments.id, params.fileId));

  if (persistedStatus === 'quarantined' || persistedStatus === 'failed') {
    await appendImmutableAuditLog({
      actorId: params.actorUid || 'system-av-scanner',
      actorRole: 'system',
      actorType: 'system',
      department: 'technical_platform',
      action: persistedStatus === 'quarantined' ? 'file_quarantined_malware' : 'file_scan_failed',
      targetType: 'file_attachment',
      targetId: params.fileId,
      afterState: {
        scanStatus: persistedStatus,
        provider: result.provider,
        threatName: result.threatName || null,
        error: result.error || null,
        scannedAt: result.scannedAt,
        durationMs: result.durationMs,
      },
      reason:
        persistedStatus === 'quarantined'
          ? `File quarantined after scanner detected ${result.threatName || 'threat'}.`
          : `Fail-closed antivirus scan failure: ${result.error || 'unknown error'}`,
    }).catch(() => {});
  }

  return result;
}
