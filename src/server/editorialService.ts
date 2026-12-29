import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  articleAuthors,
  articleCategories,
  articles,
  listings as listingsTable,
} from '../db/schema.ts';
import { ensureDatabaseSeeded } from '../db/seed.ts';
import { assertNoProhibitedBrandTerms, getBrandConfig } from './brandConfig.ts';
import { sanitizeListingForPublic } from './governance.ts';
import {
  escapeHtml,
  estimateReadingTimeMinutes,
  extractHeadingsFromEditorialHtml,
  isValidEditorialSlug,
  normalizeEditorialSlug,
  sanitizeEditorialHtml,
  stripHtmlToPlainText,
} from '../utils/editorialSanitizer.ts';
import type {
  DeviceListing,
  EditorialArticleDto,
  EditorialAuthorDto,
  EditorialCategoryDto,
} from '../types/marketplace.ts';

function mapCategoryRow(
  row: typeof articleCategories.$inferSelect,
  articleCount?: number
): EditorialCategoryDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    sortOrder: row.sortOrder,
    isActive: Boolean(row.isActive),
    ...(articleCount !== undefined ? { articleCount } : {}),
  };
}

function mapAuthorRow(row: typeof articleAuthors.$inferSelect): EditorialAuthorDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    roleTitle: row.roleTitle,
    bio: row.bio || '',
    avatarUrl: row.avatarUrl || '/assets/urplug-icon-192.png',
  };
}

function mapArticleRow(
  row: typeof articles.$inferSelect,
  category?: EditorialCategoryDto | null,
  author?: EditorialAuthorDto | null
): EditorialArticleDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle || '',
    excerpt: row.excerpt,
    contentHtml: row.contentHtml,
    tableOfContents: (row.tableOfContentsJson || []) as EditorialArticleDto['tableOfContents'],
    faqItems: (row.faqJson || []) as EditorialArticleDto['faqItems'],
    citations: (row.citationsJson || []) as EditorialArticleDto['citations'],
    categoryId: row.categoryId,
    category: category ?? null,
    authorId: row.authorId,
    author: author ?? null,
    tags: (row.tagsJson || []) as string[],
    relatedCategorySlugs: (row.relatedCategorySlugs || []) as string[],
    relatedListingIds: (row.relatedListingIds || []) as string[],
    featuredImage: row.featuredImage,
    featuredImageAlt: row.featuredImageAlt || row.title,
    seoTitle: row.seoTitle || row.title,
    metaDescription: row.metaDescription || row.excerpt,
    canonicalUrl: row.canonicalUrl || '',
    readingTimeMinutes: row.readingTimeMinutes || 5,
    status: (row.status as EditorialArticleDto['status']) || 'draft',
    isFeatured: Boolean(row.isFeatured),
    showOnHomepage: Boolean(row.showOnHomepage),
    homepageOrder: row.homepageOrder ?? 99,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdByUid: row.createdByUid || 'system',
    updatedByUid: row.updatedByUid || 'system',
  };
}

async function loadEditorialLookups() {
  const [catRows, authorRows] = await Promise.all([
    db.select().from(articleCategories).orderBy(asc(articleCategories.sortOrder), asc(articleCategories.name)),
    db.select().from(articleAuthors),
  ]);
  const catMap = new Map(catRows.map((c) => [c.id, mapCategoryRow(c)]));
  const authorMap = new Map(authorRows.map((a) => [a.id, mapAuthorRow(a)]));
  return { catRows, authorRows, catMap, authorMap };
}

export async function listPublishedCategories(): Promise<EditorialCategoryDto[]> {
  await ensureDatabaseSeeded();
  const [{ catRows }, pubRows] = await Promise.all([
    loadEditorialLookups(),
    db
      .select({ id: articles.id, categoryId: articles.categoryId })
      .from(articles)
      .where(eq(articles.status, 'published')),
  ]);

  const countsByCat = new Map<string, number>();
  for (const row of pubRows) {
    countsByCat.set(row.categoryId, (countsByCat.get(row.categoryId) || 0) + 1);
  }

  return catRows
    .filter((c) => c.isActive)
    .map((c) => mapCategoryRow(c, countsByCat.get(c.id) || 0));
}

export async function listPublishedArticles(filters?: {
  categorySlug?: string;
  search?: string;
  tag?: string;
  homepageOnly?: boolean;
  featuredOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{
  articles: EditorialArticleDto[];
  total: number;
  categories: EditorialCategoryDto[];
}> {
  await ensureDatabaseSeeded();
  const [{ catMap, authorMap }, rows, categories] = await Promise.all([
    loadEditorialLookups(),
    db
      .select()
      .from(articles)
      .where(eq(articles.status, 'published'))
      .orderBy(asc(articles.homepageOrder), desc(articles.publishedAt), desc(articles.createdAt)),
    listPublishedCategories(),
  ]);

  const catSlugFilter = filters?.categorySlug?.trim().toLowerCase() || '';
  const searchFilter = filters?.search?.trim().toLowerCase() || '';
  const tagFilter = filters?.tag?.trim().toLowerCase() || '';

  const allMapped = rows.map((r) =>
    mapArticleRow(r, catMap.get(r.categoryId) || null, authorMap.get(r.authorId) || null)
  );

  const filtered = allMapped.filter((art) => {
    if (catSlugFilter && art.category?.slug.toLowerCase() !== catSlugFilter) return false;
    if (filters?.homepageOnly && !art.showOnHomepage) return false;
    if (filters?.featuredOnly && !art.isFeatured) return false;
    if (tagFilter && !art.tags.some((t) => t.toLowerCase() === tagFilter)) return false;
    if (searchFilter) {
      const hay = `${art.title} ${art.subtitle || ''} ${art.excerpt} ${art.tags.join(' ')} ${art.category?.name || ''}`.toLowerCase();
      if (!hay.includes(searchFilter)) return false;
    }
    return true;
  });

  if (filters?.homepageOnly) {
    filtered.sort((a, b) => a.homepageOrder - b.homepageOrder);
  }

  const offset = Math.max(0, Number(filters?.offset || 0));
  const limit = Math.max(1, Math.min(100, Number(filters?.limit || 50)));
  return {
    articles: filtered.slice(offset, offset + limit),
    total: filtered.length,
    categories,
  };
}

export async function getPublishedArticleBySlug(slug: string): Promise<{
  article: EditorialArticleDto;
  relatedArticles: EditorialArticleDto[];
  relatedListings: DeviceListing[];
  categories: EditorialCategoryDto[];
} | null> {
  await ensureDatabaseSeeded();
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) return null;

  const [{ catMap, authorMap }, rows, categories] = await Promise.all([
    loadEditorialLookups(),
    db
      .select()
      .from(articles)
      .where(and(eq(articles.slug, cleanSlug), eq(articles.status, 'published')))
      .limit(1),
    listPublishedCategories(),
  ]);

  const row = rows[0];
  if (!row) return null;

  const article = mapArticleRow(
    row,
    catMap.get(row.categoryId) || null,
    authorMap.get(row.authorId) || null
  );

  const siblingRows = await db
    .select()
    .from(articles)
    .where(and(eq(articles.status, 'published'), ne(articles.id, article.id)))
    .orderBy(desc(articles.publishedAt))
    .limit(12);

  const mappedSiblings = siblingRows.map((r) =>
    mapArticleRow(r, catMap.get(r.categoryId) || null, authorMap.get(r.authorId) || null)
  );
  const sameCategory = mappedSiblings.filter((s) => s.categoryId === article.categoryId);
  const otherCategory = mappedSiblings.filter((s) => s.categoryId !== article.categoryId);
  const relatedArticles = [...sameCategory, ...otherCategory].slice(0, 3);

  // Load genuinely matching active in-stock listings from PostgreSQL
  const listingRows = await db.select().from(listingsTable);
  const activeListings = listingRows
    .map((lr) => ({
      ...(lr.payload as unknown as DeviceListing),
      id: lr.id,
      price: lr.priceNaira,
      stockQuantity: lr.stockQuantity,
      category: lr.category,
      subcategory: lr.subcategory ?? (lr.payload as any)?.subcategory,
      brand: lr.brand,
      title: lr.title,
    }))
    .filter((l) => l.status === 'Active' && (l.stockQuantity ?? 0) > 0);

  const pickedMap = new Map<string, DeviceListing>();
  for (const explicitId of article.relatedListingIds) {
    const found = activeListings.find((l) => l.id === explicitId);
    if (found) pickedMap.set(found.id, sanitizeListingForPublic(found, false));
  }
  if (pickedMap.size < 4 && article.relatedCategorySlugs.length > 0) {
    const slugSet = new Set(article.relatedCategorySlugs.map((s) => s.toLowerCase()));
    for (const item of activeListings) {
      if (pickedMap.size >= 4) break;
      const catMatch = slugSet.has(String(item.category || '').toLowerCase());
      const subMatch = slugSet.has(String(item.subcategory || '').toLowerCase());
      if (catMatch || subMatch) {
        pickedMap.set(item.id, sanitizeListingForPublic(item, false));
      }
    }
  }

  return {
    article,
    relatedArticles,
    relatedListings: Array.from(pickedMap.values()).slice(0, 4),
    categories,
  };
}

// ========== ADMIN EDITORIAL CMS OPERATIONS ==========

export async function adminListAllArticles(): Promise<{
  articles: EditorialArticleDto[];
  categories: EditorialCategoryDto[];
  authors: EditorialAuthorDto[];
}> {
  await ensureDatabaseSeeded();
  const [{ catRows, authorRows, catMap, authorMap }, rows] = await Promise.all([
    loadEditorialLookups(),
    db.select().from(articles).orderBy(desc(articles.updatedAt), desc(articles.createdAt)),
  ]);

  const countsByCat = new Map<string, number>();
  for (const r of rows) {
    if (r.status === 'published') {
      countsByCat.set(r.categoryId, (countsByCat.get(r.categoryId) || 0) + 1);
    }
  }

  return {
    articles: rows.map((r) =>
      mapArticleRow(r, catMap.get(r.categoryId) || null, authorMap.get(r.authorId) || null)
    ),
    categories: catRows.map((c) => mapCategoryRow(c, countsByCat.get(c.id) || 0)),
    authors: authorRows.map(mapAuthorRow),
  };
}

export interface AdminArticleInput {
  slug?: string;
  title: string;
  subtitle?: string;
  excerpt: string;
  contentHtml: string;
  faqItems?: Array<{ question: string; answer: string }>;
  citations?: Array<{ label: string; url: string }>;
  categoryId: string;
  authorId?: string;
  tags?: string[];
  relatedCategorySlugs?: string[];
  relatedListingIds?: string[];
  featuredImage: string;
  featuredImageAlt?: string;
  seoTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  isFeatured?: boolean;
  showOnHomepage?: boolean;
  homepageOrder?: number;
}

function sanitizeFaqAndCitations(
  faqItems?: Array<{ question: string; answer: string }>,
  citations?: Array<{ label: string; url: string }>
) {
  const cleanFaq = (faqItems || [])
    .filter((f) => f && f.question?.trim() && f.answer?.trim())
    .map((f) => {
      const question = stripHtmlToPlainText(f.question).slice(0, 260);
      const answer = stripHtmlToPlainText(f.answer).slice(0, 1200);
      assertNoProhibitedBrandTerms(`${question} ${answer}`);
      return { question, answer };
    });

  const cleanCitations = (citations || [])
    .filter((c) => c && c.label?.trim() && c.url?.trim())
    .filter((c) => /^https?:\/\//i.test(c.url.trim()) || c.url.trim().startsWith('/'))
    .map((c) => {
      const label = stripHtmlToPlainText(c.label).slice(0, 180);
      const url = c.url.trim().slice(0, 500);
      assertNoProhibitedBrandTerms(`${label} ${url}`);
      return { label, url };
    });

  return { cleanFaq, cleanCitations };
}

export async function adminCreateArticle(
  input: AdminArticleInput,
  actorUid: string
): Promise<EditorialArticleDto> {
  await ensureDatabaseSeeded();
  assertNoProhibitedBrandTerms(input);

  const rawSlug = input.slug?.trim() ? input.slug : input.title;
  const slug = normalizeEditorialSlug(rawSlug);
  if (!isValidEditorialSlug(slug)) {
    throw new Error('Provide a valid URL slug (at least 2 lowercase alphanumeric/hyphen characters).');
  }

  const existingSlug = await db
    .select({ id: articles.id })
    .from(articles)
    .where(eq(articles.slug, slug))
    .limit(1);
  if (existingSlug[0]) {
    throw new Error(`An article with slug "/resources/${slug}" already exists.`);
  }

  const safeHtml = sanitizeEditorialHtml(input.contentHtml || '');
  const toc = extractHeadingsFromEditorialHtml(safeHtml);
  const readingTimeMinutes = estimateReadingTimeMinutes(safeHtml);
  const { cleanFaq, cleanCitations } = sanitizeFaqAndCitations(input.faqItems, input.citations);

  const id = `art-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const [inserted] = await db
    .insert(articles)
    .values({
      id,
      slug,
      title: input.title.trim(),
      subtitle: (input.subtitle || '').trim(),
      excerpt: input.excerpt.trim(),
      contentHtml: safeHtml,
      tableOfContentsJson: toc,
      faqJson: cleanFaq,
      citationsJson: cleanCitations,
      categoryId: input.categoryId,
      authorId: input.authorId || 'author-urplug-editorial',
      tagsJson: (input.tags || []).map((t) => t.trim()).filter(Boolean),
      relatedCategorySlugs: (input.relatedCategorySlugs || []).map((s) => s.trim()).filter(Boolean),
      relatedListingIds: (input.relatedListingIds || []).map((s) => s.trim()).filter(Boolean),
      featuredImage: input.featuredImage.trim(),
      featuredImageAlt: (input.featuredImageAlt || input.title).trim(),
      seoTitle: (input.seoTitle || input.title).trim(),
      metaDescription: (input.metaDescription || input.excerpt).trim(),
      canonicalUrl: (input.canonicalUrl || '').trim(),
      readingTimeMinutes,
      status: 'draft',
      isFeatured: Boolean(input.isFeatured),
      showOnHomepage: Boolean(input.showOnHomepage),
      homepageOrder: Number.isFinite(input.homepageOrder) ? Number(input.homepageOrder) : 99,
      publishedAt: null,
      createdByUid: actorUid,
      updatedByUid: actorUid,
    })
    .returning();

  const { catMap, authorMap } = await loadEditorialLookups();
  return mapArticleRow(
    inserted,
    catMap.get(inserted.categoryId) || null,
    authorMap.get(inserted.authorId) || null
  );
}

export async function adminUpdateArticle(
  id: string,
  patch: Partial<AdminArticleInput>,
  actorUid: string
): Promise<EditorialArticleDto | null> {
  await ensureDatabaseSeeded();
  assertNoProhibitedBrandTerms(patch);

  const [existing] = await db.select().from(articles).where(eq(articles.id, id)).limit(1);
  if (!existing) return null;

  let nextSlug = existing.slug;
  if (patch.slug !== undefined) {
    nextSlug = normalizeEditorialSlug(patch.slug);
    if (!isValidEditorialSlug(nextSlug)) {
      throw new Error('Provide a valid URL slug (at least 2 lowercase alphanumeric/hyphen characters).');
    }
    const conflict = await db
      .select({ id: articles.id })
      .from(articles)
      .where(and(eq(articles.slug, nextSlug), ne(articles.id, id)))
      .limit(1);
    if (conflict[0]) {
      throw new Error(`Another article already uses slug "/resources/${nextSlug}".`);
    }
  }

  const nextHtml =
    patch.contentHtml !== undefined ? sanitizeEditorialHtml(patch.contentHtml) : existing.contentHtml;
  const toc = extractHeadingsFromEditorialHtml(nextHtml);
  const readingTimeMinutes = estimateReadingTimeMinutes(nextHtml);
  const { cleanFaq, cleanCitations } = sanitizeFaqAndCitations(
    patch.faqItems !== undefined ? patch.faqItems : (existing.faqJson as any),
    patch.citations !== undefined ? patch.citations : (existing.citationsJson as any)
  );

  const [updated] = await db
    .update(articles)
    .set({
      slug: nextSlug,
      ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      ...(patch.subtitle !== undefined ? { subtitle: patch.subtitle.trim() } : {}),
      ...(patch.excerpt !== undefined ? { excerpt: patch.excerpt.trim() } : {}),
      contentHtml: nextHtml,
      tableOfContentsJson: toc,
      faqJson: cleanFaq,
      citationsJson: cleanCitations,
      ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
      ...(patch.authorId !== undefined ? { authorId: patch.authorId } : {}),
      ...(patch.tags !== undefined
        ? { tagsJson: patch.tags.map((t) => t.trim()).filter(Boolean) }
        : {}),
      ...(patch.relatedCategorySlugs !== undefined
        ? { relatedCategorySlugs: patch.relatedCategorySlugs.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(patch.relatedListingIds !== undefined
        ? { relatedListingIds: patch.relatedListingIds.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(patch.featuredImage !== undefined ? { featuredImage: patch.featuredImage.trim() } : {}),
      ...(patch.featuredImageAlt !== undefined
        ? { featuredImageAlt: patch.featuredImageAlt.trim() }
        : {}),
      ...(patch.seoTitle !== undefined ? { seoTitle: patch.seoTitle.trim() } : {}),
      ...(patch.metaDescription !== undefined
        ? { metaDescription: patch.metaDescription.trim() }
        : {}),
      ...(patch.canonicalUrl !== undefined ? { canonicalUrl: patch.canonicalUrl.trim() } : {}),
      ...(patch.isFeatured !== undefined ? { isFeatured: Boolean(patch.isFeatured) } : {}),
      ...(patch.showOnHomepage !== undefined
        ? { showOnHomepage: Boolean(patch.showOnHomepage) }
        : {}),
      ...(patch.homepageOrder !== undefined
        ? { homepageOrder: Number(patch.homepageOrder) }
        : {}),
      readingTimeMinutes,
      updatedByUid: actorUid,
      updatedAt: new Date(),
    })
    .where(eq(articles.id, id))
    .returning();

  const { catMap, authorMap } = await loadEditorialLookups();
  return mapArticleRow(
    updated,
    catMap.get(updated.categoryId) || null,
    authorMap.get(updated.authorId) || null
  );
}

export async function adminSetArticleStatus(
  id: string,
  targetStatus: 'published' | 'draft' | 'archived',
  actorUid: string
): Promise<EditorialArticleDto | null> {
  await ensureDatabaseSeeded();
  const [existing] = await db.select().from(articles).where(eq(articles.id, id)).limit(1);
  if (!existing) return null;

  if (targetStatus === 'published') {
    assertNoProhibitedBrandTerms({
      title: existing.title,
      subtitle: existing.subtitle,
      excerpt: existing.excerpt,
      contentHtml: existing.contentHtml,
      seoTitle: existing.seoTitle,
      metaDescription: existing.metaDescription,
    });
    if (!isValidEditorialSlug(existing.slug)) {
      throw new Error('Cannot publish article: invalid URL slug.');
    }
    if (existing.title.trim().length < 5) {
      throw new Error('Cannot publish article: title must be at least 5 characters.');
    }
    if (existing.excerpt.trim().length < 20) {
      throw new Error('Cannot publish article: excerpt must be at least 20 characters.');
    }
    const plainBody = stripHtmlToPlainText(existing.contentHtml);
    if (plainBody.length < 50) {
      throw new Error('Cannot publish article: body content must contain at least 50 characters.');
    }
    if (!existing.featuredImage.trim()) {
      throw new Error('Cannot publish article: a featured image is required.');
    }
  }

  const [updated] = await db
    .update(articles)
    .set({
      status: targetStatus,
      ...(targetStatus === 'published'
        ? { publishedAt: existing.publishedAt || new Date() }
        : {}),
      updatedByUid: actorUid,
      updatedAt: new Date(),
    })
    .where(eq(articles.id, id))
    .returning();

  const { catMap, authorMap } = await loadEditorialLookups();
  return mapArticleRow(
    updated,
    catMap.get(updated.categoryId) || null,
    authorMap.get(updated.authorId) || null
  );
}

export async function adminDeleteArticle(id: string): Promise<boolean> {
  await ensureDatabaseSeeded();
  const deleted = await db.delete(articles).where(eq(articles.id, id)).returning({ id: articles.id });
  return deleted.length > 0;
}

export async function adminUpsertEditorialCategory(input: {
  id?: string;
  slug: string;
  name: string;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<EditorialCategoryDto> {
  await ensureDatabaseSeeded();
  assertNoProhibitedBrandTerms(input);
  const slug = normalizeEditorialSlug(input.slug || input.name);
  if (!isValidEditorialSlug(slug)) {
    throw new Error('Category slug must be at least 2 lowercase alphanumeric/hyphen characters.');
  }
  const id = input.id || `ecat-${slug}-${crypto.randomUUID().slice(0, 4)}`;

  const [row] = await db
    .insert(articleCategories)
    .values({
      id,
      slug,
      name: input.name.trim(),
      description: (input.description || '').trim(),
      sortOrder: input.sortOrder ?? 10,
      isActive: input.isActive ?? true,
    })
    .onConflictDoUpdate({
      target: articleCategories.id,
      set: {
        slug,
        name: input.name.trim(),
        description: (input.description || '').trim(),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      },
    })
    .returning();

  return mapCategoryRow(row);
}

export async function adminUpdateHomepageOrder(
  items: Array<{
    articleId: string;
    showOnHomepage: boolean;
    homepageOrder: number;
    isFeatured?: boolean;
  }>,
  actorUid: string
): Promise<void> {
  await ensureDatabaseSeeded();
  if (items.length === 0) return;
  const ids = items.map((i) => i.articleId);
  const existing = await db.select().from(articles).where(inArray(articles.id, ids));
  const validSet = new Set(existing.map((e) => e.id));
  for (const item of items) {
    if (!validSet.has(item.articleId)) continue;
    await db
      .update(articles)
      .set({
        showOnHomepage: Boolean(item.showOnHomepage),
        homepageOrder: Number(item.homepageOrder),
        ...(item.isFeatured !== undefined ? { isFeatured: Boolean(item.isFeatured) } : {}),
        updatedByUid: actorUid,
        updatedAt: new Date(),
      })
      .where(eq(articles.id, item.articleId));
  }
}

// ========== SERVER-SIDE RENDERED HTML & SEO METADATA FOR /resources* ==========

function safeJsonForInlineScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function buildHeadMetaReplacement(
  templateHtml: string,
  meta: {
    title: string;
    description: string;
    canonicalUrl: string;
    ogType: 'website' | 'article';
    ogImage?: string;
    robots?: string;
    jsonLdGraph: Record<string, unknown>[];
  }
): string {
  const escTitle = escapeHtml(meta.title);
  const escDesc = escapeHtml(meta.description);
  const escCanon = escapeHtml(meta.canonicalUrl);
  const escImg = escapeHtml(meta.ogImage || 'https://urplug.app/assets/urplug-icon-192.png');

  let out = templateHtml;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escTitle}</title>`);
  out = out.replace(
    /<meta\s+name="description"[\s\S]*?\/?>/i,
    `<meta name="description" content="${escDesc}" />`
  );
  out = out.replace(
    /<link\s+rel="canonical"[\s\S]*?\/?>/i,
    `<link rel="canonical" href="${escCanon}" />`
  );
  out = out.replace(
    /<meta\s+property="og:type"[\s\S]*?\/?>/i,
    `<meta property="og:type" content="${meta.ogType}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"[\s\S]*?\/?>/i,
    `<meta property="og:url" content="${escCanon}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"[\s\S]*?\/?>/i,
    `<meta property="og:title" content="${escTitle}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"[\s\S]*?\/?>/i,
    `<meta property="og:description" content="${escDesc}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"[\s\S]*?\/?>/i,
    `<meta name="twitter:title" content="${escTitle}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"[\s\S]*?\/?>/i,
    `<meta name="twitter:description" content="${escDesc}" />`
  );

  const extraHeadTags = [
    `<meta property="og:image" content="${escImg}" />`,
    `<meta name="twitter:image" content="${escImg}" />`,
    meta.robots ? `<meta name="robots" content="${escapeHtml(meta.robots)}" />` : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  const jsonLdScript = `<script type="application/ld+json">${safeJsonForInlineScript({
    '@context': 'https://schema.org',
    '@graph': meta.jsonLdGraph,
  })}</script>`;

  out = out.replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i, jsonLdScript);
  out = out.replace('</head>', `    ${extraHeadTags}\n  </head>`);
  return out;
}

export async function renderEditorialSsrHtml(params: {
  templateHtml: string;
  requestPath: string;
}): Promise<{ status: number; html: string }> {
  const brand = await getBrandConfig();
  const baseUrl = brand.canonicalUrl || 'https://urplug.app';
  const cleanPath = params.requestPath.replace(/\/+$/, '') || '/';

  // Case 1: /resources (Guides & Insights Hub)
  if (cleanPath === '/resources') {
    const data = await listPublishedArticles({ limit: 50 });
    const title = `Guides & Insights — ${brand.brandName} Buying Guides & Protection Hub`;
    const description =
      'Practical Nigerian pre-owned tech buying guides, battery & SIM lock diagnostics, and UrPlug inspection protection explainers.';
    const canonicalUrl = `${baseUrl}/resources`;

    const ssrListHtml = data.articles
      .map(
        (a) =>
          `<article data-slug="${escapeHtml(a.slug)}"><h2><a href="/resources/${escapeHtml(a.slug)}">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.excerpt)}</p></article>`
      )
      .join('\n');

    const withMeta = buildHeadMetaReplacement(params.templateHtml, {
      title,
      description,
      canonicalUrl,
      ogType: 'website',
      jsonLdGraph: [
        {
          '@type': 'Organization',
          name: brand.legalEntityName,
          alternateName: brand.brandName,
          url: baseUrl,
          email: brand.supportEmail,
        },
        {
          '@type': 'CollectionPage',
          name: 'UrPlug Guides & Insights',
          description,
          url: canonicalUrl,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Guides & Insights', item: canonicalUrl },
          ],
        },
      ],
    });

    const hydrationPayload = safeJsonForInlineScript({
      routeType: 'hub',
      categories: data.categories,
      articles: data.articles,
    });

    const html = withMeta.replace(
      '<div id="root"></div>',
      `<div id="root"><main class="urplug-ssr-resources" style="display:none"><h1>UrPlug Guides &amp; Insights</h1><p>${escapeHtml(description)}</p>${ssrListHtml}</main></div><script>window.__URPLUG_SSR_EDITORIAL__=${hydrationPayload};</script>`
    );

    return { status: 200, html };
  }

  // Case 2: /resources/category/:slug
  const catMatch = cleanPath.match(/^\/resources\/category\/([^/]+)$/);
  if (catMatch) {
    const catSlug = decodeURIComponent(catMatch[1]).toLowerCase();
    const data = await listPublishedArticles({ categorySlug: catSlug, limit: 50 });
    const category = data.categories.find((c) => c.slug.toLowerCase() === catSlug);
    if (!category) {
      const notFoundHtml = buildHeadMetaReplacement(params.templateHtml, {
        title: `Guide Category Not Found — ${brand.brandName}`,
        description: 'The requested guide category could not be found on UrPlug.',
        canonicalUrl: `${baseUrl}/resources`,
        ogType: 'website',
        robots: 'noindex, nofollow',
        jsonLdGraph: [
          { '@type': 'Organization', name: brand.legalEntityName, url: baseUrl },
        ],
      }).replace(
        '<div id="root"></div>',
        `<div id="root"><main style="display:none"><h1>Category Not Found</h1><p><a href="/resources">Back to Guides &amp; Insights</a></p></main></div>`
      );
      return { status: 404, html: notFoundHtml };
    }

    const title = `${category.name} — ${brand.brandName} Guides & Insights`;
    const description = category.description || `Browse ${category.name} on UrPlug.`;
    const canonicalUrl = `${baseUrl}/resources/category/${category.slug}`;

    const ssrListHtml = data.articles
      .map(
        (a) =>
          `<article><h2><a href="/resources/${escapeHtml(a.slug)}">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.excerpt)}</p></article>`
      )
      .join('\n');

    const withMeta = buildHeadMetaReplacement(params.templateHtml, {
      title,
      description,
      canonicalUrl,
      ogType: 'website',
      jsonLdGraph: [
        {
          '@type': 'CollectionPage',
          name: category.name,
          description,
          url: canonicalUrl,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Guides & Insights', item: `${baseUrl}/resources` },
            { '@type': 'ListItem', position: 3, name: category.name, item: canonicalUrl },
          ],
        },
      ],
    });

    const hydrationPayload = safeJsonForInlineScript({
      routeType: 'category',
      activeCategorySlug: category.slug,
      categories: data.categories,
      articles: data.articles,
    });

    const html = withMeta.replace(
      '<div id="root"></div>',
      `<div id="root"><main style="display:none"><h1>${escapeHtml(category.name)}</h1><p>${escapeHtml(description)}</p>${ssrListHtml}</main></div><script>window.__URPLUG_SSR_EDITORIAL__=${hydrationPayload};</script>`
    );

    return { status: 200, html };
  }

  // Case 3: /resources/:slug
  const slugMatch = cleanPath.match(/^\/resources\/([^/]+)$/);
  if (slugMatch) {
    const slug = decodeURIComponent(slugMatch[1]).toLowerCase();
    const detail = await getPublishedArticleBySlug(slug);
    if (!detail) {
      const notFoundHtml = buildHeadMetaReplacement(params.templateHtml, {
        title: `Guide Not Found — ${brand.brandName}`,
        description: 'This guide is unavailable, draft, or removed on UrPlug.',
        canonicalUrl: `${baseUrl}/resources`,
        ogType: 'website',
        robots: 'noindex, nofollow',
        jsonLdGraph: [
          { '@type': 'Organization', name: brand.legalEntityName, url: baseUrl },
        ],
      }).replace(
        '<div id="root"></div>',
        `<div id="root"><main style="display:none"><h1>Guide Not Found</h1><p><a href="/resources">Browse all published UrPlug Guides &amp; Insights</a></p></main></div>`
      );
      return { status: 404, html: notFoundHtml };
    }

    const { article, relatedArticles, relatedListings, categories } = detail;
    const rawTitle = article.seoTitle || article.title;
    const title = new RegExp(`\\|\\s*${brand.brandName}$`, 'i').test(rawTitle)
      ? rawTitle
      : `${rawTitle} | ${brand.brandName}`;
    const description = article.metaDescription || article.excerpt;
    const canonicalUrl = article.canonicalUrl || `${baseUrl}/resources/${article.slug}`;
    const ogImage = article.featuredImage.startsWith('http')
      ? article.featuredImage
      : `${baseUrl}${article.featuredImage.startsWith('/') ? '' : '/'}${article.featuredImage}`;

    const graph: Record<string, unknown>[] = [
      {
        '@type': 'Organization',
        name: brand.legalEntityName,
        alternateName: brand.brandName,
        url: baseUrl,
        email: brand.supportEmail,
      },
      {
        '@type': 'BlogPosting',
        headline: article.title,
        description,
        image: ogImage,
        datePublished: article.publishedAt || article.createdAt,
        dateModified: article.updatedAt,
        mainEntityOfPage: canonicalUrl,
        author: {
          '@type': 'Organization',
          name: article.author?.name || 'UrPlug Editorial Team',
        },
        publisher: {
          '@type': 'Organization',
          name: brand.legalEntityName,
          url: baseUrl,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
          { '@type': 'ListItem', position: 2, name: 'Guides & Insights', item: `${baseUrl}/resources` },
          ...(article.category
            ? [
                {
                  '@type': 'ListItem',
                  position: 3,
                  name: article.category.name,
                  item: `${baseUrl}/resources/category/${article.category.slug}`,
                },
                { '@type': 'ListItem', position: 4, name: article.title, item: canonicalUrl },
              ]
            : [{ '@type': 'ListItem', position: 3, name: article.title, item: canonicalUrl }]),
        ],
      },
    ];

    if (article.faqItems.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: article.faqItems.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: f.answer,
          },
        })),
      });
    }

    const withMeta = buildHeadMetaReplacement(params.templateHtml, {
      title,
      description,
      canonicalUrl,
      ogType: 'article',
      ogImage,
      jsonLdGraph: graph,
    });

    const hydrationPayload = safeJsonForInlineScript({
      routeType: 'article',
      article,
      relatedArticles,
      relatedListings,
      categories,
    });

    const ssrArticleHtml = `<article class="urplug-ssr-article" style="display:none"><header><h1>${escapeHtml(article.title)}</h1>${article.subtitle ? `<p>${escapeHtml(article.subtitle)}</p>` : ''}</header><div class="urplug-ssr-body">${article.contentHtml}</div></article>`;

    const html = withMeta.replace(
      '<div id="root"></div>',
      `<div id="root"><main>${ssrArticleHtml}</main></div><script>window.__URPLUG_SSR_EDITORIAL__=${hydrationPayload};</script>`
    );

    return { status: 200, html };
  }

  return { status: 404, html: params.templateHtml };
}
