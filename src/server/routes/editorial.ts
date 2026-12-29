import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.ts';
import { hasAdminSectionAccess, isReadOnlyAuditor } from '../governance.ts';
import { appendImmutableAuditLog } from '../repository.ts';
import {
  adminCreateArticle,
  adminDeleteArticle,
  adminListAllArticles,
  adminSetArticleStatus,
  adminUpdateArticle,
  adminUpdateHomepageOrder,
  adminUpsertEditorialCategory,
  getPublishedArticleBySlug,
  listPublishedArticles,
  listPublishedCategories,
} from '../editorialService.ts';

export const editorialRouter = Router();

function requireEditorialManager() {
  return [
    requireAuth(),
    (req: any, res: any, next: any) => {
      const profile = req.auth?.staffProfile;
      if (isReadOnlyAuditor(profile)) {
        res.status(403).json({ error: 'Forbidden: Read-Only Auditors cannot modify editorial content.' });
        return;
      }
      if (!hasAdminSectionAccess(profile, 'editorial')) {
        res.status(403).json({
          error: 'Forbidden: Super Admin or Legal/Content Admin access is required for Editorial CMS.',
        });
        return;
      }
      next();
    },
  ];
}

function requireEditorialViewer() {
  return [
    requireAuth(),
    (req: any, res: any, next: any) => {
      if (!hasAdminSectionAccess(req.auth?.staffProfile, 'editorial')) {
        res.status(403).json({
          error: 'Forbidden: Editorial CMS access required.',
        });
        return;
      }
      next();
    },
  ];
}

// ========== PUBLIC EDITORIAL ENDPOINTS ==========

editorialRouter.get('/resources/categories', async (_req, res) => {
  try {
    const categories = await listPublishedCategories();
    res.json({ ok: true, categories });
  } catch (err) {
    console.error('List resource categories error:', err);
    res.status(500).json({ error: 'Unable to load guide categories.' });
  }
});

editorialRouter.get('/resources', async (req, res) => {
  try {
    const categorySlug = req.query.category ? String(req.query.category) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;
    const tag = req.query.tag ? String(req.query.tag) : undefined;
    const homepageOnly = req.query.homepage === 'true';
    const featuredOnly = req.query.featured === 'true';
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const offset = req.query.offset ? Number(req.query.offset) : undefined;

    const result = await listPublishedArticles({
      categorySlug,
      search,
      tag,
      homepageOnly,
      featuredOnly,
      limit,
      offset,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('List published resources error:', err);
    res.status(500).json({ error: 'Unable to load Guides & Insights.' });
  }
});

editorialRouter.get('/resources/:slug', async (req, res) => {
  try {
    const detail = await getPublishedArticleBySlug(req.params.slug);
    if (!detail) {
      res.status(404).json({ error: 'Published guide not found.' });
      return;
    }
    res.json({ ok: true, ...detail });
  } catch (err) {
    console.error('Get resource detail error:', err);
    res.status(500).json({ error: 'Unable to load guide.' });
  }
});

// ========== ADMIN EDITORIAL CMS ENDPOINTS ==========

const FaqItemSchema = z.object({
  question: z.string().min(3).max(260),
  answer: z.string().min(3).max(1200),
});

const CitationItemSchema = z.object({
  label: z.string().min(2).max(180),
  url: z.string().min(2).max(500),
});

const CreateArticleSchema = z.object({
  slug: z.string().max(140).optional(),
  title: z.string().min(4).max(220),
  subtitle: z.string().max(320).optional(),
  excerpt: z.string().min(10).max(600),
  contentHtml: z.string().min(10).max(80_000),
  faqItems: z.array(FaqItemSchema).max(15).optional(),
  citations: z.array(CitationItemSchema).max(25).optional(),
  categoryId: z.string().min(2).max(100),
  authorId: z.string().max(100).optional(),
  tags: z.array(z.string().max(60)).max(20).optional(),
  relatedCategorySlugs: z.array(z.string().max(80)).max(12).optional(),
  relatedListingIds: z.array(z.string().max(120)).max(12).optional(),
  featuredImage: z.string().min(3).max(600),
  featuredImageAlt: z.string().max(240).optional(),
  seoTitle: z.string().max(220).optional(),
  metaDescription: z.string().max(400).optional(),
  canonicalUrl: z.string().max(400).optional(),
  isFeatured: z.boolean().optional(),
  showOnHomepage: z.boolean().optional(),
  homepageOrder: z.number().int().min(1).max(999).optional(),
});

editorialRouter.get('/admin/editorial/articles', ...requireEditorialViewer(), async (_req, res) => {
  try {
    const data = await adminListAllArticles();
    res.json({ ok: true, ...data });
  } catch (err) {
    console.error('Admin editorial list error:', err);
    res.status(500).json({ error: 'Unable to load editorial articles.' });
  }
});

editorialRouter.post('/admin/editorial/articles', ...requireEditorialManager(), async (req, res) => {
  try {
    const parsed = CreateArticleSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid article payload.' });
      return;
    }

    const created = await adminCreateArticle(parsed.data, req.auth!.user.uid);
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      department: 'technical_platform',
      action: 'editorial_article_created',
      targetType: 'article',
      targetId: created.id,
      afterState: { slug: created.slug, title: created.title, status: created.status },
      reason: `Created draft editorial guide "${created.title}"`,
    });

    res.status(201).json({ ok: true, article: created });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to create article.' });
  }
});

editorialRouter.patch('/admin/editorial/articles/:id', ...requireEditorialManager(), async (req, res) => {
  try {
    const parsed = CreateArticleSchema.partial().safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid article update.' });
      return;
    }

    const updated = await adminUpdateArticle(req.params.id, parsed.data, req.auth!.user.uid);
    if (!updated) {
      res.status(404).json({ error: 'Article not found.' });
      return;
    }

    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      department: 'technical_platform',
      action: 'editorial_article_updated',
      targetType: 'article',
      targetId: updated.id,
      afterState: { slug: updated.slug, title: updated.title, status: updated.status },
      reason: `Updated editorial guide "${updated.title}"`,
    });

    res.json({ ok: true, article: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to update article.' });
  }
});

editorialRouter.post('/admin/editorial/articles/:id/publish', ...requireEditorialManager(), async (req, res) => {
  try {
    const updated = await adminSetArticleStatus(req.params.id, 'published', req.auth!.user.uid);
    if (!updated) {
      res.status(404).json({ error: 'Article not found.' });
      return;
    }
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      department: 'technical_platform',
      action: 'editorial_article_published',
      targetType: 'article',
      targetId: updated.id,
      afterState: { slug: updated.slug, status: 'published' },
      reason: `Published editorial guide "${updated.title}"`,
    });
    res.json({ ok: true, article: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to publish article.' });
  }
});

editorialRouter.post('/admin/editorial/articles/:id/unpublish', ...requireEditorialManager(), async (req, res) => {
  try {
    const updated = await adminSetArticleStatus(req.params.id, 'draft', req.auth!.user.uid);
    if (!updated) {
      res.status(404).json({ error: 'Article not found.' });
      return;
    }
    res.json({ ok: true, article: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to unpublish article.' });
  }
});

editorialRouter.post('/admin/editorial/articles/:id/archive', ...requireEditorialManager(), async (req, res) => {
  try {
    const updated = await adminSetArticleStatus(req.params.id, 'archived', req.auth!.user.uid);
    if (!updated) {
      res.status(404).json({ error: 'Article not found.' });
      return;
    }
    res.json({ ok: true, article: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to archive article.' });
  }
});

editorialRouter.delete('/admin/editorial/articles/:id', ...requireEditorialManager(), async (req, res) => {
  try {
    const deleted = await adminDeleteArticle(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Article not found.' });
      return;
    }
    await appendImmutableAuditLog({
      actorId: req.auth!.user.uid,
      actorRole: req.auth!.staffProfile?.hierarchyRole || 'department_staff',
      department: 'technical_platform',
      action: 'editorial_article_deleted',
      targetType: 'article',
      targetId: req.params.id,
      reason: 'Admin deleted editorial article.',
    });
    res.json({ ok: true, deletedId: req.params.id });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to delete article.' });
  }
});

editorialRouter.post('/admin/editorial/categories', ...requireEditorialManager(), async (req, res) => {
  try {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      name: z.string().min(2).max(120),
      description: z.string().max(400).optional(),
      sortOrder: z.number().int().min(0).max(999).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category.' });
      return;
    }
    const category = await adminUpsertEditorialCategory(parsed.data);
    res.status(201).json({ ok: true, category });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to save editorial category.' });
  }
});

editorialRouter.patch('/admin/editorial/categories/:id', ...requireEditorialManager(), async (req, res) => {
  try {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      name: z.string().min(2).max(120),
      description: z.string().max(400).optional(),
      sortOrder: z.number().int().min(0).max(999).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category update.' });
      return;
    }
    const category = await adminUpsertEditorialCategory({
      ...parsed.data,
      id: req.params.id,
    });
    res.json({ ok: true, category });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to update editorial category.' });
  }
});

editorialRouter.post('/admin/editorial/homepage-order', ...requireEditorialManager(), async (req, res) => {
  try {
    const schema = z.object({
      items: z
        .array(
          z.object({
            articleId: z.string().min(1),
            showOnHomepage: z.boolean(),
            homepageOrder: z.number().int().min(1).max(999),
            isFeatured: z.boolean().optional(),
          })
        )
        .min(1)
        .max(50),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide homepage order items array.' });
      return;
    }
    await adminUpdateHomepageOrder(parsed.data.items, req.auth!.user.uid);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to update homepage guide order.' });
  }
});
