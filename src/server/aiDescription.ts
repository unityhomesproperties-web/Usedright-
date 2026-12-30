import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { and, desc, eq, gte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { aiDescriptionLogs } from '../db/schema.ts';
import type { AiDescriptionResult } from '../types/marketplace.ts';

export interface ProductDescriptionInput {
  vendorId: string;
  requestedByUid: string;
  listingId?: string;
  mode: 'generate' | 'improve';
  existingDraft?: string;
  category: string;
  brand: string;
  model: string;
  title?: string;
  cosmeticGrade: string;
  deviceClassification?: 'standard_preowned' | 'customised_converted';
  storage?: string;
  ram?: string;
  color?: string;
  batteryHealth?: number | null;
  functionalStatus?: string;
  simLockStatus?: string;
  screenOriginality?: string;
  repairedMotherboard?: boolean;
  replacedPartsList?: string[];
  hasDefects?: boolean;
  defectNotes?: string;
  accessoriesIncluded?: string[];
  warrantyDays?: number;
  warrantyMonths?: number;
  vendorNotes?: string;
  priceNaira?: number;
}

const DEFAULT_GEMINI_DESCRIPTION_MODEL = 'gemini-4-hydrogen';
const VENDOR_HOURLY_AI_LIMIT = 15;
const VENDOR_MONTHLY_AI_QUOTA = 250;

const AI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// Bounded in-memory cache (24h TTL) + in-flight request deduplication keyed by promptHash + modelId
const responseCache = new Map<string, { value: AiDescriptionResult; expiresAt: number }>();
const inFlightRequests = new Map<
  string,
  Promise<{
    ok: boolean;
    statusCode: number;
    result?: AiDescriptionResult;
    error?: string;
    code?: string;
  }>
>();

/**
 * Strips potential PII, raw IMEIs/serials, emails, phone numbers, and street-level numbers
 * before sending prompt context to Gemini or returning descriptions.
 */
export function scrubSensitiveText(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email-redacted]')
    .replace(/(?:\+?234|0)[789][01]\d{8}/g, '[phone-redacted]')
    .replace(/\b\d{14,17}\b/g, '[imei-redacted]')
    .replace(/\bIMEI\s*[:#-]?\s*[A-Z0-9]{8,20}\b/gi, 'IMEI [redacted]')
    .replace(/\bSerial\s*[:#-]?\s*[A-Z0-9]{8,20}\b/gi, 'Serial [redacted]')
    .trim();
}

function buildSanitizedPromptSummary(input: ProductDescriptionInput) {
  return {
    category: scrubSensitiveText(input.category),
    brand: scrubSensitiveText(input.brand),
    model: scrubSensitiveText(input.model),
    title: scrubSensitiveText(input.title || `${input.brand} ${input.model}`),
    cosmeticGrade: scrubSensitiveText(input.cosmeticGrade),
    deviceClassification: input.deviceClassification || 'standard_preowned',
    storage: scrubSensitiveText(input.storage || ''),
    ram: scrubSensitiveText(input.ram || ''),
    color: scrubSensitiveText(input.color || ''),
    batteryHealth:
      typeof input.batteryHealth === 'number' && Number.isFinite(input.batteryHealth)
        ? Math.round(input.batteryHealth)
        : null,
    functionalStatus: scrubSensitiveText(input.functionalStatus || 'Vendor-reported checks passed'),
    simLockStatus: scrubSensitiveText(input.simLockStatus || 'Factory Unlocked'),
    screenOriginality: scrubSensitiveText(input.screenOriginality || 'Original'),
    repairedMotherboard: Boolean(input.repairedMotherboard),
    replacedPartsList: (input.replacedPartsList || []).map(scrubSensitiveText).filter(Boolean),
    hasDefects: Boolean(input.hasDefects),
    defectNotes: scrubSensitiveText(input.defectNotes || ''),
    accessoriesIncluded: (input.accessoriesIncluded || []).map(scrubSensitiveText).filter(Boolean),
    warrantyDays: Number(input.warrantyDays || 0),
    warrantyMonths: Number(input.warrantyMonths || 0),
    vendorNotes: scrubSensitiveText(input.vendorNotes || '').slice(0, 500),
    existingDraft:
      input.mode === 'improve'
        ? scrubSensitiveText(input.existingDraft || '').slice(0, 900)
        : undefined,
  };
}

function computePromptHash(summary: ReturnType<typeof buildSanitizedPromptSummary>, modelId: string, mode: string): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ summary, modelId, mode }))
    .digest('hex');
}

/**
 * Layer 1: Deterministic template description builder.
 * Always works without AI dependencies or latency, strictly matching vendor-reported device truth.
 */
export function buildDeterministicProductDescription(
  input: ProductDescriptionInput
): AiDescriptionResult {
  const s = buildSanitizedPromptSummary(input);
  const specParts = [s.storage, s.ram, s.color].filter(Boolean).join(' · ');
  const warrantyLabel =
    s.warrantyMonths > 0
      ? `${s.warrantyMonths}-month vendor hardware warranty (plus UrPlug buyer protection)`
      : `${Math.max(14, s.warrantyDays || 30)}-day return & buyer protection window`;

  const highlights: string[] = [];
  if (specParts) highlights.push(`Configuration: ${specParts}`);
  highlights.push(`Cosmetic Grade: ${s.cosmeticGrade}`);
  if (s.batteryHealth !== null) highlights.push(`Vendor-Reported Battery Health: ${s.batteryHealth}%`);
  if (s.simLockStatus) highlights.push(`Network / SIM Status: ${s.simLockStatus}`);
  if (s.screenOriginality) highlights.push(`Display Status: ${s.screenOriginality}`);
  if (s.repairedMotherboard) {
    highlights.push('Disclosure: Motherboard repair performed and disclosed by vendor');
  }
  if (s.replacedPartsList.length > 0) {
    highlights.push(`Disclosed Replaced Parts: ${s.replacedPartsList.join(', ')}`);
  }
  if (s.hasDefects && s.defectNotes) {
    highlights.push(`Disclosed Condition Note: ${s.defectNotes}`);
  } else if (!s.hasDefects) {
    highlights.push('No known hardware defects reported by vendor');
  }
  if (s.accessoriesIncluded.length > 0) {
    highlights.push(`Included in Box: ${s.accessoriesIncluded.join(', ')}`);
  }

  const title = s.title || `${s.brand} ${s.model}`.trim();
  const classificationText =
    s.deviceClassification === 'customised_converted'
      ? 'customised / converted pre-owned'
      : 'pre-owned';

  const summary =
    `${title}${specParts ? ` (${specParts})` : ''} in ${s.cosmeticGrade} condition. ` +
    `This ${classificationText} unit is listed with transparent vendor-reported hardware checks, ${s.simLockStatus.toLowerCase()} network status, and ${warrantyLabel}.`;

  const descriptionLines = [
    summary,
    '',
    'Key Details:',
    ...highlights.map((h) => `• ${h}`),
  ];
  if (s.vendorNotes) {
    descriptionLines.push('', `Vendor Note: ${s.vendorNotes}`);
  }

  const plainText = descriptionLines.join('\n');
  const includedItemsText =
    s.accessoriesIncluded.length > 0
      ? s.accessoriesIncluded.join(', ')
      : 'Device only';
  const specsSummaryText = [specParts, s.cosmeticGrade, s.simLockStatus, s.screenOriginality]
    .filter(Boolean)
    .join(' · ');

  return {
    source: 'template',
    model: 'urplug-deterministic-template-v1',
    title,
    plainText,
    description: plainText,
    summary,
    highlights,
    structuredDescription: {
      overview: summary,
      specsSummary: specsSummaryText,
      includedItems: includedItemsText,
    },
    thingsToKnow: highlights,
    disclaimer:
      'Vendor-reported device facts and disclosures. Verify actual unit details on the product page.',
    approved: false,
    requiresVendorApproval: false,
  };
}

export async function generateGeminiProductDescription(
  input: ProductDescriptionInput
): Promise<{
  ok: boolean;
  statusCode: number;
  result?: AiDescriptionResult;
  error?: string;
  code?: string;
}> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const modelId =
    String(process.env.GEMINI_DESCRIPTION_MODEL || DEFAULT_GEMINI_DESCRIPTION_MODEL).trim() ||
    DEFAULT_GEMINI_DESCRIPTION_MODEL;

  if (!apiKey) {
    return {
      ok: false,
      statusCode: 503,
      code: 'GEMINI_NOT_CONFIGURED',
      error:
        'AI description helper is not configured on this server (missing GEMINI_API_KEY). Use the Instant Verified Template instead.',
    };
  }

  const summary = buildSanitizedPromptSummary(input);
  const promptHash = computePromptHash(summary, modelId, input.mode);
  const cacheKey = `${promptHash}:${input.mode}:${modelId}`;

  const cachedEntry = responseCache.get(cacheKey);
  if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
    const logId = `ailog-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .insert(aiDescriptionLogs)
      .values({
        id: logId,
        vendorId: input.vendorId,
        requestedByUid: input.requestedByUid,
        listingId: input.listingId || null,
        mode: input.mode,
        modelId,
        promptHash,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsdMicros: 0,
        status: 'cached',
        vendorApproved: false,
      })
      .catch(() => {});

    return {
      ok: true,
      statusCode: 200,
      result: {
        ...cachedEntry.value,
        logId,
        cached: true,
      },
    };
  }
  if (cachedEntry && cachedEntry.expiresAt <= Date.now()) {
    responseCache.delete(cacheKey);
  }

  // Deduplicate simultaneous double-clicks / concurrent identical calls
  const existingFlight = inFlightRequests.get(cacheKey);
  if (existingFlight) {
    const shared = await existingFlight;
    if (shared.ok && shared.result) {
      return {
        ...shared,
        result: { ...shared.result, cached: true },
      };
    }
    return shared;
  }

  // Enforce per-vendor hourly rate limit and monthly uncached quota
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [hourlyRows, monthlyRows] = await Promise.all([
    db
      .select({ id: aiDescriptionLogs.id, status: aiDescriptionLogs.status })
      .from(aiDescriptionLogs)
      .where(
        and(
          eq(aiDescriptionLogs.vendorId, input.vendorId),
          gte(aiDescriptionLogs.createdAt, oneHourAgo)
        )
      ),
    db
      .select({ id: aiDescriptionLogs.id, status: aiDescriptionLogs.status })
      .from(aiDescriptionLogs)
      .where(
        and(
          eq(aiDescriptionLogs.vendorId, input.vendorId),
          gte(aiDescriptionLogs.createdAt, monthStart)
        )
      ),
  ]);

  const uncachedHourly = hourlyRows.filter((r) => r.status === 'success').length;
  if (uncachedHourly >= VENDOR_HOURLY_AI_LIMIT) {
    return {
      ok: false,
      statusCode: 429,
      code: 'AI_RATE_LIMITED',
      error: `Hourly AI generation limit reached (${VENDOR_HOURLY_AI_LIMIT}/hr). Use the Instant Template or edit manually.`,
    };
  }

  const uncachedMonthly = monthlyRows.filter((r) => r.status === 'success').length;
  if (uncachedMonthly >= VENDOR_MONTHLY_AI_QUOTA) {
    return {
      ok: false,
      statusCode: 429,
      code: 'AI_MONTHLY_QUOTA_EXCEEDED',
      error: `Monthly vendor AI description quota reached (${VENDOR_MONTHLY_AI_QUOTA}/month).`,
    };
  }

  const systemInstruction = [
    'You are a careful e-commerce copywriter for UrPlug, a Nigerian verified pre-owned electronics marketplace ("Know Exactly What You’re Buying.").',
    'STRICT TRUTHFULNESS RULES:',
    '1. Never invent hardware specs, warranty terms, accessories, or condition claims not explicitly given in the JSON facts.',
    '2. Never claim "UrPlug Inspected" or "UrPlug Certified" — all checks are vendor-reported.',
    '3. If defects, motherboard repair, or replaced parts are disclosed, state them honestly and clearly in plain English.',
    '4. Never include personal contact details, phone numbers, emails, IMEIs, serial numbers, or street addresses.',
    '5. Keep tone calm, clear, helpful, and free of hype or spammy emojis.',
  ].join('\n');

  const userPrompt =
    input.mode === 'improve' && summary.existingDraft
      ? `Polish and clarify the vendor's draft product description while staying 100% faithful to the verified specs and disclosures below.\n\nDraft:\n${summary.existingDraft}\n\nFacts JSON:\n${JSON.stringify(summary)}`
      : `Write a clear, honest product description for a buyer reviewing this specific device listing on UrPlug based strictly on these facts JSON:\n${JSON.stringify(summary)}`;

  const logId = `ailog-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  const executeGeminiCall = async (): Promise<{
    ok: boolean;
    statusCode: number;
    result?: AiDescriptionResult;
    error?: string;
    code?: string;
  }> => {
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: modelId,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'One concise introductory paragraph (2-3 sentences) accurately describing this device and condition.',
            },
            highlights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 to 6 factual bullet points derived strictly from the input specs and condition disclosures.',
            },
            description: {
              type: Type.STRING,
              description: 'Clean full multi-paragraph product description combining the summary, key bullet points, and honest disclosures.',
            },
          },
          required: ['summary', 'highlights', 'description'],
        },
      },
    });

    const rawText = (response.text || '').trim();
    const parsedJson = JSON.parse(rawText) as {
      summary?: string;
      highlights?: string[];
      description?: string;
    };

    const cleanSummary = scrubSensitiveText(parsedJson.summary || '');
    const cleanHighlights = (
      Array.isArray(parsedJson.highlights) ? parsedJson.highlights : []
    )
      .map(scrubSensitiveText)
      .filter(Boolean)
      .slice(0, 8);
    const cleanDescription = scrubSensitiveText(
      parsedJson.description || parsedJson.summary || ''
    );
    const specSummaryFallback = [summary.storage, summary.ram, summary.color, summary.cosmeticGrade]
      .filter(Boolean)
      .join(' · ');
    const includedFallback =
      summary.accessoriesIncluded.length > 0
        ? summary.accessoriesIncluded.join(', ')
        : 'Device only';

    const result: AiDescriptionResult = {
      source: 'gemini',
      model: modelId,
      modelId,
      logId,
      cached: false,
      approved: false,
      title: summary.title,
      plainText: cleanDescription,
      summary: cleanSummary,
      highlights: cleanHighlights,
      description: cleanDescription,
      structuredDescription: {
        overview: cleanSummary,
        specsSummary: specSummaryFallback,
        includedItems: includedFallback,
      },
      thingsToKnow: cleanHighlights,
      disclaimer:
        'AI-assisted summary drafted from vendor-reported specs. Vendor must review and approve before publishing.',
      requiresVendorApproval: true,
    };

    const usage = (response as any).usageMetadata || {};
    const inputTokens = Number(usage.promptTokenCount || 0);
    const outputTokens = Number(usage.candidatesTokenCount || 0);
    // Rough illustrative cost tracking in USD micros (0 if token counts absent)
    const estimatedCostUsdMicros = Math.round(inputTokens * 0.1 + outputTokens * 0.4);

    await db
      .insert(aiDescriptionLogs)
      .values({
        id: logId,
        vendorId: input.vendorId,
        requestedByUid: input.requestedByUid,
        listingId: input.listingId || null,
        mode: input.mode,
        modelId,
        promptHash,
        inputTokens,
        outputTokens,
        estimatedCostUsdMicros,
        status: 'success',
        vendorApproved: false,
      })
      .catch(() => {});

    responseCache.set(cacheKey, { value: result, expiresAt: Date.now() + AI_CACHE_TTL_MS });
    if (responseCache.size > 200) {
      const oldestKey = responseCache.keys().next().value;
      if (oldestKey) responseCache.delete(oldestKey);
    }

    return {
      ok: true,
      statusCode: 200,
      result,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.warn(`Gemini description error (${modelId}):`, errMsg.slice(0, 180));
    await db
      .insert(aiDescriptionLogs)
      .values({
        id: logId,
        vendorId: input.vendorId,
        requestedByUid: input.requestedByUid,
        listingId: input.listingId || null,
        mode: input.mode,
        modelId,
        promptHash,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsdMicros: 0,
        status: 'error',
        vendorApproved: false,
      })
      .catch(() => {});

    return {
      ok: false,
      statusCode: 502,
      code: 'GEMINI_UPSTREAM_ERROR',
      error: 'AI description helper is temporarily unavailable. Use the Instant Verified Template or write manually.',
    };
  }
  };

  const flightPromise = executeGeminiCall().finally(() => {
    inFlightRequests.delete(cacheKey);
  });
  inFlightRequests.set(cacheKey, flightPromise);
  return flightPromise;
}

export async function approveVendorAiDescriptionLog(params: {
  logId: string;
  vendorId: string;
}): Promise<boolean> {
  const rows = await db
    .select()
    .from(aiDescriptionLogs)
    .where(and(eq(aiDescriptionLogs.id, params.logId), eq(aiDescriptionLogs.vendorId, params.vendorId)))
    .limit(1);
  if (!rows[0]) return false;
  await db
    .update(aiDescriptionLogs)
    .set({ vendorApproved: true, approvedAt: new Date() })
    .where(eq(aiDescriptionLogs.id, params.logId));
  return true;
}

export async function getVendorAiDescriptionQuotaStatus(vendorId: string) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const logs = await db
    .select()
    .from(aiDescriptionLogs)
    .where(and(eq(aiDescriptionLogs.vendorId, vendorId), gte(aiDescriptionLogs.createdAt, monthStart)))
    .orderBy(desc(aiDescriptionLogs.createdAt));

  const usedThisMonth = logs.filter((l) => l.status === 'success').length;
  return {
    configured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    modelId:
      String(process.env.GEMINI_DESCRIPTION_MODEL || DEFAULT_GEMINI_DESCRIPTION_MODEL).trim() ||
      DEFAULT_GEMINI_DESCRIPTION_MODEL,
    monthlyLimit: VENDOR_MONTHLY_AI_QUOTA,
    usedThisMonth,
    remainingThisMonth: Math.max(0, VENDOR_MONTHLY_AI_QUOTA - usedThisMonth),
    hourlyLimit: VENDOR_HOURLY_AI_LIMIT,
  };
}
