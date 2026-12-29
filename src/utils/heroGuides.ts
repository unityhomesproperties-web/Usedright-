import type { EditorialArticleDto } from '../types/marketplace';

/**
 * Selects 3 to 5 published CMS/database guides for the homepage Hero Buyer Intelligence carousel.
 * Prioritizes featured articles ordered by homepageOrder (asc) then publishedAt (desc),
 * and safely tops up from general published guides if fewer than 3 featured guides exist.
 */
export function selectHeroFeaturedGuides(
  featuredArticles: EditorialArticleDto[],
  publishedFallbackArticles: EditorialArticleDto[] = [],
  maxSlides = 5
): EditorialArticleDto[] {
  const cap = Math.max(1, Math.min(5, maxSlides));

  const sortGuides = (list: EditorialArticleDto[]) =>
    [...list]
      .filter((art) => art && art.status === 'published' && Boolean(art.slug))
      .sort((a, b) => {
        const orderDiff = (a.homepageOrder ?? 99) - (b.homepageOrder ?? 99);
        if (orderDiff !== 0) return orderDiff;
        const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
        const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
        return bTime - aTime;
      });

  const picked: EditorialArticleDto[] = [];
  const seenIds = new Set<string>();

  for (const art of sortGuides(featuredArticles)) {
    if (picked.length >= cap) break;
    if (seenIds.has(art.id)) continue;
    seenIds.add(art.id);
    picked.push(art);
  }

  if (picked.length < 3) {
    for (const art of sortGuides(publishedFallbackArticles)) {
      if (picked.length >= cap) break;
      if (seenIds.has(art.id)) continue;
      seenIds.add(art.id);
      picked.push(art);
    }
  }

  return picked;
}
