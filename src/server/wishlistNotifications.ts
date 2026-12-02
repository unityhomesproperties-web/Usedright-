import crypto from 'node:crypto';
import { and, desc, eq, inArray, like, lt, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  backgroundJobs,
  disputes,
  listings as listingsTable,
  notifications as notificationsTable,
  orders as ordersTable,
  platformSettings,
  vendors as vendorsTable,
  wishlists as wishlistsTable,
} from '../db/schema.ts';
import type {
  AppNotification,
  DeviceListing,
  NotificationCategory,
  WishlistItemRecord,
} from '../types/marketplace.ts';
import { isDemoAccountEmail, isDemoModeAllowed, resolveAppEnvironment } from './environment.ts';
import { emitRealtimeEvent } from './realtimeHub.ts';

export type WishlistStockState = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface WishlistTransitionInput {
  id: string;
  userUid: string;
  listingId: string;
  savedPriceNaira: number;
  savedStockQuantity: number;
  targetPriceNaira?: number | null;
  priceDropAlertEnabled: boolean;
  restockAlertEnabled: boolean;
  lastNotifiedPriceNaira?: number | null;
  lastNotifiedStockState: string;
}

export interface EvaluatedWishlistTransition {
  alerts: Array<{
    category: 'wishlist_deal' | 'wishlist_restock';
    type: 'wishlist';
    title: string;
    message: string;
    actionLabel: string;
    dedupKey: string;
    metadata: Record<string, unknown>;
  }>;
  nextLastNotifiedPriceNaira: number | null;
  nextLastNotifiedStockState: WishlistStockState;
  changed: boolean;
}

export function formatNairaServer(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export function formatRelativeNotificationTime(date: Date | string): string {
  const ts = date instanceof Date ? date.getTime() : new Date(date).getTime();
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString('en-NG', { month: 'short', day: 'numeric' });
}

export function resolveListingEffectiveStock(listing: Pick<
  DeviceListing,
  'stockQuantity' | 'totalStock' | 'status' | 'isSold' | 'variations'
>): number {
  if (listing.status && listing.status !== 'Active') {
    return 0;
  }
  if (listing.variations && listing.variations.length > 0) {
    const varSum = listing.variations.reduce(
      (sum, v) => sum + (v.isAvailable === false ? 0 : Math.max(0, Number(v.stockQuantity || 0))),
      0
    );
    if (listing.stockQuantity !== undefined) {
      return Math.max(0, Math.min(Number(listing.stockQuantity), varSum > 0 ? varSum : Number(listing.stockQuantity)));
    }
    return varSum;
  }
  if (listing.isSold) return 0;
  return Math.max(0, Number(listing.stockQuantity ?? listing.totalStock ?? 0));
}

export function resolveListingEffectiveMinPrice(
  listing: Pick<DeviceListing, 'price' | 'variations'>
): number {
  const basePrice = Math.max(0, Math.round(Number(listing.price || 0)));
  if (!listing.variations || listing.variations.length === 0) return basePrice;
  const availableVarPrices = listing.variations
    .filter((v) => v.isAvailable !== false && Number(v.stockQuantity || 0) > 0 && Number(v.price || 0) > 0)
    .map((v) => Math.round(Number(v.price)));
  if (availableVarPrices.length === 0) return basePrice;
  return Math.min(basePrice || Infinity, ...availableVarPrices);
}

export function classifyWishlistStockState(
  stockQty: number,
  status?: string
): WishlistStockState {
  if ((status && status !== 'Active') || stockQty <= 0) return 'out_of_stock';
  if (stockQty === 1) return 'low_stock';
  return 'in_stock';
}

/**
 * Pure, deterministic evaluation of price drop, back-in-stock, and low-stock urgency
 * transitions for a single saved wishlist entry against current catalogue state.
 */
export function evaluateWishlistAlertTransition(
  wishlistRow: WishlistTransitionInput,
  listing: Pick<
    DeviceListing,
    'id' | 'title' | 'sellerId' | 'sellerName' | 'price' | 'stockQuantity' | 'totalStock' | 'status' | 'isSold' | 'variations'
  >,
  nowDate: Date = new Date()
): EvaluatedWishlistTransition {
  const effectiveStock = resolveListingEffectiveStock(listing);
  const currentPrice = resolveListingEffectiveMinPrice(listing);
  const nextStockState = classifyWishlistStockState(effectiveStock, listing.status);
  const prevStockState = (wishlistRow.lastNotifiedStockState || 'in_stock') as WishlistStockState;

  const alerts: EvaluatedWishlistTransition['alerts'] = [];
  let nextLastNotifiedPrice = wishlistRow.lastNotifiedPriceNaira ?? null;
  let nextRecordedStockState: WishlistStockState = prevStockState;

  const isAvailable = effectiveStock > 0 && listing.status === 'Active';

  // 1. Back-in-stock detection (transition from out_of_stock -> available)
  if (isAvailable && prevStockState === 'out_of_stock') {
    if (wishlistRow.restockAlertEnabled) {
      const dayKey = nowDate.toISOString().slice(0, 13); // hourly bucket prevents ping-pong spam
      alerts.push({
        category: 'wishlist_restock',
        type: 'wishlist',
        title: `Back in stock: ${listing.title}`,
        message: `${listing.sellerName} restocked ${listing.title} (${effectiveStock} unit${effectiveStock === 1 ? '' : 's'} at ${formatNairaServer(currentPrice)}). Covered by 24h post-delivery buyer inspection.`,
        actionLabel: 'View Device',
        dedupKey: `wl-restock-${wishlistRow.userUid}-${listing.id}-${dayKey}-${effectiveStock}`,
        metadata: {
          listingId: listing.id,
          vendorId: listing.sellerId,
          stockQuantity: effectiveStock,
          newPriceNaira: currentPrice,
          event: 'back_in_stock',
        },
      });
    }
    nextRecordedStockState = nextStockState;
  } else if (isAvailable && effectiveStock === 1 && prevStockState === 'in_stock') {
    // 2. Scarcity / last-unit warning (marketing conversion driver without fake timers)
    if (wishlistRow.restockAlertEnabled) {
      const dayKey = nowDate.toISOString().slice(0, 10);
      alerts.push({
        category: 'wishlist_restock',
        type: 'wishlist',
        title: `Only 1 unit left: ${listing.title}`,
        message: `Your saved ${listing.title} (${formatNairaServer(currentPrice)}) is down to the last unit at ${listing.sellerName}.`,
        actionLabel: 'Buy Before It Sells',
        dedupKey: `wl-lowstock-${wishlistRow.userUid}-${listing.id}-${dayKey}`,
        metadata: {
          listingId: listing.id,
          vendorId: listing.sellerId,
          stockQuantity: 1,
          newPriceNaira: currentPrice,
          event: 'low_stock',
        },
      });
    }
    nextRecordedStockState = 'low_stock';
  } else if (nextStockState !== prevStockState) {
    nextRecordedStockState = nextStockState;
  }

  // 3. Price drop detection
  const baselinePrice =
    wishlistRow.lastNotifiedPriceNaira && wishlistRow.lastNotifiedPriceNaira > 0
      ? wishlistRow.lastNotifiedPriceNaira
      : wishlistRow.savedPriceNaira;

  const targetMet =
    Boolean(wishlistRow.targetPriceNaira) &&
    wishlistRow.targetPriceNaira! > 0 &&
    currentPrice <= wishlistRow.targetPriceNaira! &&
    wishlistRow.lastNotifiedPriceNaira !== currentPrice;

  const droppedFromBaseline =
    isAvailable &&
    currentPrice > 0 &&
    baselinePrice > 0 &&
    currentPrice < baselinePrice;

  if (isAvailable && wishlistRow.priceDropAlertEnabled && (droppedFromBaseline || targetMet)) {
    const referenceHigh = Math.max(baselinePrice, wishlistRow.savedPriceNaira || currentPrice);
    const savingsNaira = Math.max(0, referenceHigh - currentPrice);
    const discountPercent =
      referenceHigh > 0 ? Math.max(1, Math.round((savingsNaira / referenceHigh) * 100)) : 0;

    if (savingsNaira > 0 || targetMet) {
      alerts.push({
        category: 'wishlist_deal',
        type: 'wishlist',
        title:
          savingsNaira > 0
            ? `Price drop (-${discountPercent}%): ${listing.title}`
            : `Target price hit: ${listing.title}`,
        message:
          savingsNaira > 0
            ? `Dropped by ${formatNairaServer(savingsNaira)} from ${formatNairaServer(referenceHigh)} to ${formatNairaServer(currentPrice)} at ${listing.sellerName}.`
            : `Now ${formatNairaServer(currentPrice)}, matching your target price of ${formatNairaServer(wishlistRow.targetPriceNaira!)}.`,
        actionLabel: 'Grab Deal',
        dedupKey: `wl-drop-${wishlistRow.userUid}-${listing.id}-${currentPrice}`,
        metadata: {
          listingId: listing.id,
          vendorId: listing.sellerId,
          previousPriceNaira: referenceHigh,
          newPriceNaira: currentPrice,
          savingsNaira,
          discountPercent,
          event: targetMet && savingsNaira === 0 ? 'target_price' : 'price_drop',
        },
      });
      nextLastNotifiedPrice = currentPrice;
    }
  } else if (isAvailable && currentPrice > baselinePrice) {
    // Reset notified price baseline upward if vendor raises price so future drops fire cleanly
    nextLastNotifiedPrice = currentPrice;
  }

  const changed =
    alerts.length > 0 ||
    nextLastNotifiedPrice !== (wishlistRow.lastNotifiedPriceNaira ?? null) ||
    nextRecordedStockState !== prevStockState;

  return {
    alerts,
    nextLastNotifiedPriceNaira: nextLastNotifiedPrice,
    nextLastNotifiedStockState: nextRecordedStockState,
    changed,
  };
}

export function evaluateVendorDemandSignal(
  listing: Pick<DeviceListing, 'id' | 'title' | 'sellerId' | 'price' | 'stockQuantity' | 'totalStock' | 'status' | 'isSold' | 'variations'>,
  watcherCount: number,
  nowDate: Date = new Date()
): {
  title: string;
  message: string;
  dedupKey: string;
  metadata: Record<string, unknown>;
} | null {
  if (watcherCount <= 0) return null;
  const stockQty = resolveListingEffectiveStock(listing);
  const weekBucket = `${nowDate.getUTCFullYear()}-w${Math.ceil(nowDate.getUTCDate() / 7)}-${nowDate.getUTCMonth() + 1}`;

  if (stockQty === 0) {
    return {
      title: `Restock opportunity: ${listing.title}`,
      message: `${watcherCount} buyer${watcherCount === 1 ? ' has' : 's have'} saved "${listing.title}", which is currently out of stock. Restock to trigger automatic buyer alerts.`,
      dedupKey: `vnd-demand-oos-${listing.sellerId}-${listing.id}-${watcherCount}-${weekBucket}`,
      metadata: {
        listingId: listing.id,
        vendorId: listing.sellerId,
        wishlistCount: watcherCount,
        stockQuantity: 0,
      },
    };
  }

  if (watcherCount >= 2) {
    return {
      title: `${watcherCount} buyers saved ${listing.title}`,
      message: `Strong buyer interest on "${listing.title}" (${formatNairaServer(listing.price)}). A small price adjustment notifies all ${watcherCount} watchers automatically.`,
      dedupKey: `vnd-demand-hot-${listing.sellerId}-${listing.id}-${Math.floor(watcherCount / 2)}-${weekBucket}`,
      metadata: {
        listingId: listing.id,
        vendorId: listing.sellerId,
        wishlistCount: watcherCount,
        stockQuantity: stockQty,
      },
    };
  }

  return null;
}

function mapDbNotificationToDto(row: typeof notificationsTable.$inferSelect): AppNotification {
  const meta = (row.metadata as Record<string, unknown>) || {};
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    time: formatRelativeNotificationTime(row.createdAt),
    read: row.isRead,
    type: (row.type as AppNotification['type']) || 'order',
    category: (row.category as NotificationCategory) || 'system',
    recipientUid: row.recipientUid,
    recipientRole: row.recipientRole as AppNotification['recipientRole'],
    orderId: row.orderId || undefined,
    conversationId: row.conversationId || undefined,
    listingId: row.listingId || undefined,
    vendorId: row.vendorId || undefined,
    actionLabel: row.actionLabel || undefined,
    metadata: meta,
    createdAt: row.createdAt.toISOString(),
    isRecipientSafe: typeof meta.isRecipientSafe === 'boolean' ? meta.isRecipientSafe : undefined,
  };
}

export async function insertNotificationIdempotent(entry: {
  id?: string;
  recipientUid: string;
  recipientRole: 'buyer' | 'vendor' | 'admin' | 'recipient' | 'payer';
  title: string;
  message: string;
  type: AppNotification['type'];
  category?: NotificationCategory;
  orderId?: string;
  conversationId?: string;
  listingId?: string;
  vendorId?: string;
  actionLabel?: string;
  metadata?: Record<string, unknown>;
  dedupKey?: string;
  isRead?: boolean;
  createdAt?: Date;
}): Promise<{ inserted: boolean; id: string }> {
  const id = entry.id || `notif-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  // Note: UrPlug notifications recorded here are in-app only; external SMS/email dispatch
  // remains gated behind assertExternalNotificationAllowed for production non-demo recipients.
  const values = {
    id,
    recipientUid: entry.recipientUid,
    recipientRole: entry.recipientRole,
    title: entry.title,
    message: entry.message,
    type: entry.type,
    category: entry.category || entry.type,
    orderId: entry.orderId || null,
    conversationId: entry.conversationId || null,
    listingId: entry.listingId || null,
    vendorId: entry.vendorId || null,
    actionLabel: entry.actionLabel || null,
    metadata: entry.metadata || {},
    dedupKey: entry.dedupKey || null,
    isRead: Boolean(entry.isRead),
    environment: resolveAppEnvironment(),
    createdAt: entry.createdAt || new Date(),
  };

  let insertedId: string | null = null;
  if (entry.dedupKey) {
    const inserted = await db
      .insert(notificationsTable)
      .values(values)
      .onConflictDoNothing({ target: notificationsTable.dedupKey })
      .returning({ id: notificationsTable.id });
    if (inserted[0]) insertedId = inserted[0].id;
  } else {
    const inserted = await db
      .insert(notificationsTable)
      .values(values)
      .onConflictDoNothing({ target: notificationsTable.id })
      .returning({ id: notificationsTable.id });
    if (inserted[0]) insertedId = inserted[0].id;
  }

  if (insertedId) {
    emitRealtimeEvent({
      eventType: 'notification.created',
      recipientUids: [entry.recipientUid],
      vendorIds: entry.vendorId ? [entry.vendorId] : undefined,
      adminStaff: entry.recipientRole === 'admin',
      payload: {
        id: insertedId,
        title: entry.title,
        category: entry.category || entry.type,
        recipientRole: entry.recipientRole,
        orderId: entry.orderId || null,
        listingId: entry.listingId || null,
      },
    });
    return { inserted: true, id: insertedId };
  }
  return { inserted: false, id };
}

export async function syncAppNotificationsToPg(items: AppNotification[]): Promise<void> {
  for (const n of items.slice(0, 80)) {
    const role = n.recipientRole || 'buyer';
    const recipientUid =
      n.recipientUid ||
      (role === 'admin'
        ? 'admin-broadcast'
        : role === 'vendor'
        ? n.vendorId || 'vendor-broadcast'
        : 'buyer-broadcast');

    await insertNotificationIdempotent({
      id: n.id,
      recipientUid,
      recipientRole: role,
      title: n.title,
      message: n.message,
      type: n.type || 'order',
      category: n.category || (n.type as NotificationCategory) || 'system',
      orderId: n.orderId,
      conversationId: n.conversationId,
      listingId: n.listingId,
      vendorId: n.vendorId,
      actionLabel: n.actionLabel,
      metadata: {
        ...(n.metadata || {}),
        ...(typeof n.isRecipientSafe === 'boolean' ? { isRecipientSafe: n.isRecipientSafe } : {}),
      },
      dedupKey: `legacy-notif-${n.id}`,
      isRead: Boolean(n.read),
      createdAt: n.createdAt ? new Date(n.createdAt) : new Date(),
    });
  }
}

export async function listScopedNotificationsForViewer(params: {
  uid: string;
  email: string;
  isAdminOrStaff: boolean;
  vendorId: string | null;
}): Promise<AppNotification[]> {
  const isDemoBuyer =
    isDemoModeAllowed() &&
    isDemoAccountEmail(params.email) &&
    params.email === 'customer@usedright.demo';

  let rows: (typeof notificationsTable.$inferSelect)[];
  if (params.isAdminOrStaff) {
    rows = await db
      .select()
      .from(notificationsTable)
      .where(
        or(
          eq(notificationsTable.recipientRole, 'admin'),
          eq(notificationsTable.recipientUid, params.uid)
        )
      )
      .orderBy(desc(notificationsTable.createdAt))
      .limit(80);
  } else if (params.vendorId) {
    rows = await db
      .select()
      .from(notificationsTable)
      .where(
        and(
          eq(notificationsTable.recipientRole, 'vendor'),
          or(
            eq(notificationsTable.recipientUid, params.uid),
            eq(notificationsTable.recipientUid, params.vendorId),
            eq(notificationsTable.recipientUid, 'vendor-broadcast'),
            eq(notificationsTable.vendorId, params.vendorId)
          )
        )
      )
      .orderBy(desc(notificationsTable.createdAt))
      .limit(80);
  } else {
    const allowedBuyerUids = [params.uid, 'buyer-broadcast', ...(isDemoBuyer ? ['buyer-user-1'] : [])];
    rows = await db
      .select()
      .from(notificationsTable)
      .where(
        and(
          eq(notificationsTable.recipientRole, 'buyer'),
          inArray(notificationsTable.recipientUid, allowedBuyerUids)
        )
      )
      .orderBy(desc(notificationsTable.createdAt))
      .limit(80);
  }

  return rows.map(mapDbNotificationToDto);
}

export async function markNotificationReadInPg(params: {
  notificationId: string;
  uid: string;
  email: string;
  isAdminOrStaff: boolean;
  vendorId: string | null;
}): Promise<boolean> {
  const visible = await listScopedNotificationsForViewer({
    uid: params.uid,
    email: params.email,
    isAdminOrStaff: params.isAdminOrStaff,
    vendorId: params.vendorId,
  });
  if (!visible.some((n) => n.id === params.notificationId)) {
    return false;
  }
  await db
    .update(notificationsTable)
    .set({ isRead: true })
    .where(eq(notificationsTable.id, params.notificationId));
  return true;
}

export async function markAllNotificationsReadInPg(params: {
  uid: string;
  email: string;
  isAdminOrStaff: boolean;
  vendorId: string | null;
}): Promise<number> {
  const visible = await listScopedNotificationsForViewer(params);
  const unreadIds = visible.filter((n) => !n.read).map((n) => n.id);
  if (unreadIds.length === 0) return 0;
  await db
    .update(notificationsTable)
    .set({ isRead: true })
    .where(inArray(notificationsTable.id, unreadIds));
  return unreadIds.length;
}

// ==================== WISHLIST CRUD & SYNC ====================

function mapWishlistRowToDto(row: typeof wishlistsTable.$inferSelect): WishlistItemRecord {
  return {
    id: row.id,
    userUid: row.userUid,
    listingId: row.listingId,
    savedPriceNaira: row.savedPriceNaira,
    savedStockQuantity: row.savedStockQuantity,
    targetPriceNaira: row.targetPriceNaira ?? null,
    priceDropAlertEnabled: row.priceDropAlertEnabled,
    restockAlertEnabled: row.restockAlertEnabled,
    lastNotifiedPriceNaira: row.lastNotifiedPriceNaira ?? null,
    lastNotifiedStockState: (row.lastNotifiedStockState as WishlistStockState) || 'in_stock',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getUserWishlistItems(userUid: string): Promise<WishlistItemRecord[]> {
  const rows = await db
    .select()
    .from(wishlistsTable)
    .where(eq(wishlistsTable.userUid, userUid))
    .orderBy(desc(wishlistsTable.createdAt));
  return rows.map(mapWishlistRowToDto);
}

export async function getAnonymizedWishlistCounts(): Promise<Record<string, number>> {
  const rows = await db
    .select({
      listingId: wishlistsTable.listingId,
      total: sql<number>`count(*)::int`,
    })
    .from(wishlistsTable)
    .groupBy(wishlistsTable.listingId);

  const counts: Record<string, number> = {};
  for (const r of rows) {
    counts[r.listingId] = Number(r.total || 0);
  }
  return counts;
}

export async function toggleWishlistItemForUser(params: {
  userUid: string;
  listingId: string;
}): Promise<{ saved: boolean; items: WishlistItemRecord[] }> {
  const existing = await db
    .select()
    .from(wishlistsTable)
    .where(
      and(
        eq(wishlistsTable.userUid, params.userUid),
        eq(wishlistsTable.listingId, params.listingId)
      )
    )
    .limit(1);

  if (existing[0]) {
    await db.delete(wishlistsTable).where(eq(wishlistsTable.id, existing[0].id));
    const items = await getUserWishlistItems(params.userUid);
    return { saved: false, items };
  }

  const listingRows = await db
    .select()
    .from(listingsTable)
    .where(eq(listingsTable.id, params.listingId))
    .limit(1);

  const listingPayload = listingRows[0]?.payload as unknown as DeviceListing | undefined;
  const price = listingPayload
    ? resolveListingEffectiveMinPrice(listingPayload)
    : listingRows[0]?.priceNaira ?? 0;
  const stockQty = listingPayload
    ? resolveListingEffectiveStock({
        ...listingPayload,
        stockQuantity: listingRows[0]?.stockQuantity ?? listingPayload.stockQuantity,
      })
    : listingRows[0]?.stockQuantity ?? 1;
  const stockState = classifyWishlistStockState(stockQty, listingPayload?.status);

  await db
    .insert(wishlistsTable)
    .values({
      id: `wl-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      userUid: params.userUid,
      listingId: params.listingId,
      savedPriceNaira: price,
      savedStockQuantity: stockQty,
      priceDropAlertEnabled: true,
      restockAlertEnabled: true,
      lastNotifiedPriceNaira: price,
      lastNotifiedStockState: stockState,
      updatedAt: new Date(),
    })
    .onConflictDoNothing();

  const items = await getUserWishlistItems(params.userUid);
  return { saved: true, items };
}

export async function syncWishlistItemsForUser(params: {
  userUid: string;
  listingIds: string[];
}): Promise<WishlistItemRecord[]> {
  const uniqueIds = Array.from(new Set(params.listingIds.map((s) => String(s).trim()).filter(Boolean))).slice(0, 60);
  if (uniqueIds.length > 0) {
    const validListings = await db
      .select()
      .from(listingsTable)
      .where(inArray(listingsTable.id, uniqueIds));

    for (const l of validListings) {
      const p = l.payload as unknown as DeviceListing;
      const price = resolveListingEffectiveMinPrice({ ...p, price: l.priceNaira });
      const stockQty = resolveListingEffectiveStock({ ...p, stockQuantity: l.stockQuantity });
      const stockState = classifyWishlistStockState(stockQty, p?.status);
      await db
        .insert(wishlistsTable)
        .values({
          id: `wl-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          userUid: params.userUid,
          listingId: l.id,
          savedPriceNaira: price,
          savedStockQuantity: stockQty,
          priceDropAlertEnabled: true,
          restockAlertEnabled: true,
          lastNotifiedPriceNaira: price,
          lastNotifiedStockState: stockState,
          updatedAt: new Date(),
        })
        .onConflictDoNothing({
          target: [wishlistsTable.userUid, wishlistsTable.listingId],
        });
    }
  }
  return getUserWishlistItems(params.userUid);
}

export async function updateWishlistPreferencesForUser(params: {
  userUid: string;
  listingId: string;
  priceDropAlertEnabled?: boolean;
  restockAlertEnabled?: boolean;
  targetPriceNaira?: number | null;
}): Promise<WishlistItemRecord | null> {
  const existing = await db
    .select()
    .from(wishlistsTable)
    .where(
      and(
        eq(wishlistsTable.userUid, params.userUid),
        eq(wishlistsTable.listingId, params.listingId)
      )
    )
    .limit(1);

  if (!existing[0]) return null;

  const [updated] = await db
    .update(wishlistsTable)
    .set({
      ...(params.priceDropAlertEnabled !== undefined
        ? { priceDropAlertEnabled: params.priceDropAlertEnabled }
        : {}),
      ...(params.restockAlertEnabled !== undefined
        ? { restockAlertEnabled: params.restockAlertEnabled }
        : {}),
      ...(params.targetPriceNaira !== undefined
        ? {
            targetPriceNaira:
              params.targetPriceNaira && params.targetPriceNaira > 0
                ? Math.round(params.targetPriceNaira)
                : null,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(wishlistsTable.id, existing[0].id))
    .returning();

  return updated ? mapWishlistRowToDto(updated) : null;
}

// ==================== BACKGROUND WORKERS ====================

async function resolveVendorOwnerUid(vendorId: string): Promise<string> {
  const rows = await db
    .select({ ownerUid: vendorsTable.ownerUid })
    .from(vendorsTable)
    .where(eq(vendorsTable.id, vendorId))
    .limit(1);
  if (rows[0]?.ownerUid) return rows[0].ownerUid;
  if (vendorId === 'vendor-1') return 'vendor-prime-uid';
  if (vendorId === 'vendor-pending') return 'vendor-pending-uid';
  return vendorId;
}

export async function processWishlistListingChangedJob(payload: {
  listingId?: string;
  previousPriceNaira?: number;
  previousStockQuantity?: number;
}): Promise<{
  evaluatedWatchers: number;
  buyerAlertsCreated: number;
  vendorAlertsCreated: number;
  followerAlertsCreated: number;
}> {
  const listingId = String(payload.listingId || '').trim();
  if (!listingId) {
    return {
      evaluatedWatchers: 0,
      buyerAlertsCreated: 0,
      vendorAlertsCreated: 0,
      followerAlertsCreated: 0,
    };
  }

  const listingRows = await db
    .select()
    .from(listingsTable)
    .where(eq(listingsTable.id, listingId))
    .limit(1);
  if (!listingRows[0]) {
    return {
      evaluatedWatchers: 0,
      buyerAlertsCreated: 0,
      vendorAlertsCreated: 0,
      followerAlertsCreated: 0,
    };
  }

  const row = listingRows[0];
  const p = row.payload as unknown as DeviceListing;
  const listing: DeviceListing = {
    ...p,
    id: row.id,
    sellerId: row.vendorId,
    title: row.title,
    price: row.priceNaira,
    stockQuantity: row.stockQuantity,
    totalStock: row.stockQuantity,
    status: row.stockQuantity <= 0 && p.status === 'Active' ? 'Sold' : p.status,
    isSold: row.stockQuantity <= 0,
  };

  const watchers = await db
    .select()
    .from(wishlistsTable)
    .where(eq(wishlistsTable.listingId, listingId));

  let buyerAlertsCreated = 0;
  let vendorAlertsCreated = 0;
  let followerAlertsCreated = 0;

  for (const w of watchers) {
    const evalRes = evaluateWishlistAlertTransition(w, listing);
    for (const alert of evalRes.alerts) {
      const ins = await insertNotificationIdempotent({
        recipientUid: w.userUid,
        recipientRole: 'buyer',
        title: alert.title,
        message: alert.message,
        type: alert.type,
        category: alert.category,
        listingId: listing.id,
        vendorId: listing.sellerId,
        actionLabel: alert.actionLabel,
        metadata: alert.metadata,
        dedupKey: alert.dedupKey,
      });
      if (ins.inserted) buyerAlertsCreated += 1;
    }

    if (evalRes.changed) {
      await db
        .update(wishlistsTable)
        .set({
          lastNotifiedPriceNaira: evalRes.nextLastNotifiedPriceNaira,
          lastNotifiedStockState: evalRes.nextLastNotifiedStockState,
          updatedAt: new Date(),
        })
        .where(eq(wishlistsTable.id, w.id));
    }
  }

  // Vendor demand / out-of-stock intelligence (anonymized watcher count only)
  const vendorSignal = evaluateVendorDemandSignal(listing, watchers.length);
  if (vendorSignal) {
    const vendorOwnerUid = await resolveVendorOwnerUid(listing.sellerId);
    const ins = await insertNotificationIdempotent({
      recipientUid: vendorOwnerUid,
      recipientRole: 'vendor',
      title: vendorSignal.title,
      message: vendorSignal.message,
      type: 'promotion',
      category: 'vendor_demand',
      listingId: listing.id,
      vendorId: listing.sellerId,
      actionLabel: 'Manage Stock & Price',
      metadata: vendorSignal.metadata,
      dedupKey: vendorSignal.dedupKey,
    });
    if (ins.inserted) vendorAlertsCreated += 1;
  }

  // Notify followers if vendor dropped price by >= 10% on an active listing
  const prevPrice = Number(payload.previousPriceNaira || 0);
  if (
    prevPrice > 0 &&
    listing.status === 'Active' &&
    resolveListingEffectiveStock(listing) > 0 &&
    listing.price <= Math.round(prevPrice * 0.9)
  ) {
    const followerRows = await db
      .select()
      .from(platformSettings)
      .where(like(platformSettings.key, 'followed_vendors:%'));
    const pct = Math.round(((prevPrice - listing.price) / prevPrice) * 100);
    for (const row of followerRows) {
      const followerUid = row.key.slice('followed_vendors:'.length);
      const followedVendorIds = Array.isArray(row.value?.items) ? (row.value.items as string[]) : [];
      if (followerUid && followedVendorIds.includes(listing.sellerId)) {
        const ins = await insertNotificationIdempotent({
          recipientUid: followerUid,
          recipientRole: 'buyer',
          title: `Store Deal (${pct}% off): ${listing.sellerName}`,
          message: `${listing.sellerName} discounted ${listing.title} from ${formatNairaServer(prevPrice)} to ${formatNairaServer(listing.price)}.`,
          type: 'store',
          category: 'store_update',
          listingId: listing.id,
          vendorId: listing.sellerId,
          actionLabel: 'View Store Deal',
          metadata: { previousPriceNaira: prevPrice, newPriceNaira: listing.price, discountPercent: pct },
          dedupKey: `store-deal-${listing.sellerId}-${listing.id}-${listing.price}-${followerUid}`,
        });
        if (ins.inserted) followerAlertsCreated += 1;
      }
    }
  }

  if (buyerAlertsCreated > 0 || vendorAlertsCreated > 0 || followerAlertsCreated > 0 || prevPrice !== listing.price) {
    emitRealtimeEvent({
      eventType: 'listing.updated',
      broadcastAll: true,
      payload: {
        listingId: listing.id,
        vendorId: listing.sellerId,
        priceNaira: listing.price,
        stockQuantity: resolveListingEffectiveStock(listing),
        status: listing.status,
      },
    });
  }

  return {
    evaluatedWatchers: watchers.length,
    buyerAlertsCreated,
    vendorAlertsCreated,
    followerAlertsCreated,
  };
}

/**
 * Full background sweeper evaluating:
 *  - All wishlist watchers for missed price drops, restocks, or low-stock urgency
 *  - Active 24h inspection timers nearing expiry (< 6 hours left)
 *  - Overdue vendor dispatch SLA (> 48 hours unshipped)
 *  - Dead-letter background jobs alert for Platform/Tech staff
 */
export async function processWishlistAndLifecycleAlertsSweep(): Promise<{
  watchersEvaluated: number;
  wishlistAlertsCreated: number;
  inspectionExpiryAlerts: number;
  slaOperationalAlerts: number;
}> {
  const [allWishlists, allListings, allOrders, allDisputes] = await Promise.all([
    db.select().from(wishlistsTable),
    db.select().from(listingsTable),
    db.select().from(ordersTable),
    db.select().from(disputes),
  ]);

  const listingById = new Map<string, DeviceListing>();
  const watchersPerListing = new Map<string, number>();
  for (const w of allWishlists) {
    watchersPerListing.set(w.listingId, (watchersPerListing.get(w.listingId) || 0) + 1);
  }

  for (const row of allListings) {
    const p = row.payload as unknown as DeviceListing;
    listingById.set(row.id, {
      ...p,
      id: row.id,
      sellerId: row.vendorId,
      title: row.title,
      price: row.priceNaira,
      stockQuantity: row.stockQuantity,
      totalStock: row.stockQuantity,
      status: row.stockQuantity <= 0 && p.status === 'Active' ? 'Sold' : p.status,
      isSold: row.stockQuantity <= 0,
    });
  }

  let wishlistAlertsCreated = 0;
  for (const w of allWishlists) {
    const listing = listingById.get(w.listingId);
    if (!listing) continue;
    const evalRes = evaluateWishlistAlertTransition(w, listing);
    for (const alert of evalRes.alerts) {
      const ins = await insertNotificationIdempotent({
        recipientUid: w.userUid,
        recipientRole: 'buyer',
        title: alert.title,
        message: alert.message,
        type: alert.type,
        category: alert.category,
        listingId: listing.id,
        vendorId: listing.sellerId,
        actionLabel: alert.actionLabel,
        metadata: alert.metadata,
        dedupKey: alert.dedupKey,
      });
      if (ins.inserted) wishlistAlertsCreated += 1;
    }

    if (evalRes.changed) {
      await db
        .update(wishlistsTable)
        .set({
          lastNotifiedPriceNaira: evalRes.nextLastNotifiedPriceNaira,
          lastNotifiedStockState: evalRes.nextLastNotifiedStockState,
          updatedAt: new Date(),
        })
        .where(eq(wishlistsTable.id, w.id));
    }
  }

  // Vendor demand summary alerts for high-demand or sold-out watched items
  for (const [listingId, watcherCount] of watchersPerListing.entries()) {
    const listing = listingById.get(listingId);
    if (!listing) continue;
    const sig = evaluateVendorDemandSignal(listing, watcherCount);
    if (sig) {
      const vendorOwnerUid = await resolveVendorOwnerUid(listing.sellerId);
      await insertNotificationIdempotent({
        recipientUid: vendorOwnerUid,
        recipientRole: 'vendor',
        title: sig.title,
        message: sig.message,
        type: 'promotion',
        category: 'vendor_demand',
        listingId: listing.id,
        vendorId: listing.sellerId,
        actionLabel: 'Manage Stock & Price',
        metadata: sig.metadata,
        dedupKey: sig.dedupKey,
      });
    }
  }

  const nowMs = Date.now();
  const sixHoursMs = 6 * 3600 * 1000;
  const twoDaysAgoMs = nowMs - 48 * 3600 * 1000;
  const dayBucket = new Date(nowMs).toISOString().slice(0, 10);

  let inspectionExpiryAlerts = 0;
  let slaOperationalAlerts = 0;

  for (const o of allOrders) {
    if (
      (o.fulfillmentStatus === 'Delivered_In_Inspection' ||
        o.fulfillmentStatus === 'Buyer inspection') &&
      !o.disputePaused &&
      o.inspectionExpiresAt
    ) {
      const remainingMs = o.inspectionExpiresAt.getTime() - nowMs;
      if (remainingMs > 0 && remainingMs <= sixHoursMs) {
        const hoursLeft = Math.max(1, Math.ceil(remainingMs / 3600_000));
        const ins = await insertNotificationIdempotent({
          recipientUid: o.buyerUid,
          recipientRole: 'buyer',
          title: `Inspection window ends in ~${hoursLeft}h (${o.orderNumber})`,
          message: `Test your device thoroughly before your 24h inspection window closes. If anything differs from vendor disclosures, open a dispute in chat before expiry.`,
          type: 'inspection',
          category: 'inspection',
          orderId: o.id,
          actionLabel: 'Inspect Order',
          dedupKey: `insp-exp-${o.id}`,
        });
        if (ins.inserted) inspectionExpiryAlerts += 1;
      }
    }

    if (
      (o.fulfillmentStatus === 'Order placed' || o.fulfillmentStatus === 'Seller preparing device') &&
      o.createdAt.getTime() < twoDaysAgoMs
    ) {
      const vendorOwnerUid = await resolveVendorOwnerUid(o.vendorId);
      const insVendor = await insertNotificationIdempotent({
        recipientUid: vendorOwnerUid,
        recipientRole: 'vendor',
        title: `Dispatch SLA reminder (${o.orderNumber})`,
        message: `Order ${o.orderNumber} has awaited dispatch for over 48 hours. Record courier details to avoid automatic escalation.`,
        type: 'order',
        category: 'order',
        orderId: o.id,
        vendorId: o.vendorId,
        actionLabel: 'Arrange Dispatch',
        dedupKey: `vnd-sla-${o.id}-${dayBucket}`,
      });
      if (insVendor.inserted) slaOperationalAlerts += 1;
    }
  }

  // Admin / Staff operational alerts: stalled disputes & dead-letter jobs
  const stalledDisputes = allDisputes.filter(
    (d) =>
      d.status !== 'Resolved' &&
      d.status !== 'Closed' &&
      d.updatedAt.getTime() < twoDaysAgoMs
  );
  if (stalledDisputes.length > 0) {
    const ins = await insertNotificationIdempotent({
      recipientUid: 'admin-broadcast',
      recipientRole: 'admin',
      title: `${stalledDisputes.length} dispute(s) awaiting SLA review`,
      message: `Stalled disputes older than 48h need Support team follow-up to preserve buyer/vendor trust.`,
      type: 'admin',
      category: 'admin',
      orderId: stalledDisputes[0]?.orderId || undefined,
      actionLabel: 'Open Support Queue',
      dedupKey: `adm-stalled-disputes-${dayBucket}-${stalledDisputes.length}`,
    });
    if (ins.inserted) slaOperationalAlerts += 1;
  }

  const deadJobs = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.status, 'dead_letter'));
  if ((deadJobs[0]?.total ?? 0) > 0) {
    const ins = await insertNotificationIdempotent({
      recipientUid: 'admin-broadcast',
      recipientRole: 'admin',
      title: `${deadJobs[0].total} background job(s) in dead-letter queue`,
      message: `Inspect Technical & Platform job queue metrics in Command Centre to retry failed background workers.`,
      type: 'admin',
      category: 'admin',
      actionLabel: 'View Job Queue',
      dedupKey: `adm-dlq-${dayBucket}-${deadJobs[0].total}`,
    });
    if (ins.inserted) slaOperationalAlerts += 1;
  }

  return {
    watchersEvaluated: allWishlists.length,
    wishlistAlertsCreated,
    inspectionExpiryAlerts,
    slaOperationalAlerts,
  };
}
