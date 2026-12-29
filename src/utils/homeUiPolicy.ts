import { DemoRole, DeviceListing } from '../types/marketplace';

export interface DemoVisibilityInput {
  role: DemoRole;
  isDev: boolean;
  search?: string;
  hasSessionDemoFlag?: boolean;
}

/**
 * Floating Demo controls are hidden from ordinary production customers.
 * They only appear in authorized contexts:
 * - Signed-in Admin role
 * - Explicit preview/demo URL flag (?demo=1 or ?preview=1) or persisted preview session
 * - Local development server (unless ?prod_preview=1 is explicitly supplied to simulate production)
 */
export function shouldShowDemoControls(input: DemoVisibilityInput): boolean {
  const search = input.search || '';
  if (/(?:\?|&)prod_preview=1(?:&|$)/.test(search)) {
    return false;
  }
  if (input.role === 'admin') {
    return true;
  }
  if (/(?:\?|&)(?:demo|preview)=1(?:&|$)/.test(search)) {
    return true;
  }
  if (input.hasSessionDemoFlag) {
    return true;
  }
  return Boolean(input.isDev);
}

/**
 * Selects top popular devices from real active inventory without fabricating fields.
 */
export function selectPopularDevices(
  activeListings: DeviceListing[],
  limit: number = 8
): DeviceListing[] {
  const targetLimit = Math.max(0, limit);
  if (targetLimit === 0 || activeListings.length === 0) return [];

  const getScore = (item: DeviceListing) =>
    (item.views || 0) + (item.modelReviewCount || 0) * 4 + (item.sellerSalesCount || 0);

  const byScore = (a: DeviceListing, b: DeviceListing) => {
    const diff = getScore(b) - getScore(a);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  };

  const preorderPool = activeListings
    .filter((l) => (l as { availabilityType?: string }).availabilityType === 'preorder')
    .sort(byScore);
  const readyPool = activeListings
    .filter((l) => (l as { availabilityType?: string }).availabilityType !== 'preorder')
    .sort(byScore);

  const takeNextDiverse = (
    pool: DeviceListing[],
    pickedIds: Set<string>,
    vendorCounts: Map<string, number>
  ): DeviceListing | undefined => {
    const remaining = pool.filter((item) => !pickedIds.has(item.id));
    if (remaining.length === 0) return undefined;
    // Prefer a vendor with the fewest picks so far while preserving real popularity order within ties
    const minCount = Math.min(
      ...remaining.map((item) => vendorCounts.get(item.sellerId || item.sellerName) || 0)
    );
    return remaining.find(
      (item) => (vendorCounts.get(item.sellerId || item.sellerName) || 0) === minCount
    );
  };

  const selected: DeviceListing[] = [];
  const pickedIds = new Set<string>();
  const vendorCounts = new Map<string, number>();

  const pushItem = (item: DeviceListing | undefined) => {
    if (!item || pickedIds.has(item.id)) return false;
    pickedIds.add(item.id);
    const vKey = item.sellerId || item.sellerName;
    vendorCounts.set(vKey, (vendorCounts.get(vKey) || 0) + 1);
    selected.push(item);
    return true;
  };

  // Interleave ready-stock and pre-order listings so both fulfilment models have fair visibility
  const desiredPreorderShare =
    preorderPool.length > 0 && readyPool.length > 0
      ? Math.min(preorderPool.length, Math.max(1, Math.floor(targetLimit / 3)))
      : preorderPool.length;
  let preorderPicked = 0;

  while (selected.length < targetLimit) {
    const shouldTryPreorder =
      preorderPool.length > 0 &&
      preorderPicked < desiredPreorderShare &&
      (selected.length % 3 === 1 || readyPool.every((r) => pickedIds.has(r.id)));

    if (shouldTryPreorder) {
      const nextPre = takeNextDiverse(preorderPool, pickedIds, vendorCounts);
      if (pushItem(nextPre)) {
        preorderPicked += 1;
        continue;
      }
    }

    const nextReady = takeNextDiverse(readyPool, pickedIds, vendorCounts);
    if (pushItem(nextReady)) continue;

    const fallbackPre = takeNextDiverse(preorderPool, pickedIds, vendorCounts);
    if (pushItem(fallbackPre)) {
      preorderPicked += 1;
      continue;
    }

    break;
  }

  return selected.slice(0, targetLimit);
}

export interface CardReviewDisplay {
  modelRating: number | null;
  modelReviewCount: number | null;
  sellerRating: number | null;
}

/**
 * Extracts verified, non-fabricated model review and seller rating metadata.
 * Never invents missing ratings or review counts.
 */
export function getCardReviewDisplay(listing: DeviceListing): CardReviewDisplay {
  const modelRating =
    typeof listing.modelRating === 'number' &&
    Number.isFinite(listing.modelRating) &&
    listing.modelRating > 0
      ? listing.modelRating
      : null;

  const modelReviewCount =
    modelRating !== null &&
    typeof listing.modelReviewCount === 'number' &&
    Number.isFinite(listing.modelReviewCount) &&
    listing.modelReviewCount > 0
      ? listing.modelReviewCount
      : null;

  const sellerRating =
    typeof listing.sellerRating === 'number' &&
    Number.isFinite(listing.sellerRating) &&
    listing.sellerRating > 0
      ? listing.sellerRating
      : null;

  return {
    modelRating,
    modelReviewCount,
    sellerRating,
  };
}
