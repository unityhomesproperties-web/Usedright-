import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  FilePlus2,
  FolderPlus,
  Globe,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EditorialArticleDto,
  EditorialAuthorDto,
  EditorialCategoryDto,
} from '../../types/marketplace';
import {
  AdminEditorialArticlePayload,
  archiveAdminEditorialArticleApi,
  createAdminEditorialArticleApi,
  deleteAdminEditorialArticleApi,
  fetchAdminEditorialArticlesApi,
  publishAdminEditorialArticleApi,
  unpublishAdminEditorialArticleApi,
  updateAdminEditorialArticleApi,
  updateAdminEditorialHomepageOrderApi,
  uploadPublicImageApi,
  upsertAdminEditorialCategoryApi,
} from '../../utils/apiClient';

interface AdminEditorialCmsPanelProps {
  isReadOnly?: boolean;
  onStatusBanner?: (banner: { tone: 'info' | 'warn' | 'error'; text: string } | null) => void;
}

interface ArticleFormState {
  id?: string;
  title: string;
  slug: string;
  subtitle: string;
  excerpt: string;
  contentHtml: string;
  categoryId: string;
  authorId: string;
  tagsText: string;
  relatedCategorySlugsText: string;
  relatedListingIdsText: string;
  featuredImage: string;
  featuredImageAlt: string;
  seoTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  isFeatured: boolean;
  showOnHomepage: boolean;
  homepageOrder: number;
  faqItems: Array<{ question: string; answer: string }>;
  citations: Array<{ label: string; url: string }>;
}

function emptyForm(defaultCategoryId: string, defaultAuthorId: string): ArticleFormState {
  return {
    title: '',
    slug: '',
    subtitle: '',
    excerpt: '',
    contentHtml: '<h2>Overview</h2>\n<p>Write practical buyer guidance grounded in UrPlug verification rules.</p>',
    categoryId: defaultCategoryId,
    authorId: defaultAuthorId,
    tagsText: '',
    relatedCategorySlugsText: 'phones',
    relatedListingIdsText: '',
    featuredImage: '',
    featuredImageAlt: '',
    seoTitle: '',
    metaDescription: '',
    canonicalUrl: '',
    isFeatured: false,
    showOnHomepage: false,
    homepageOrder: 10,
    faqItems: [],
    citations: [],
  };
}

function slugifyTitle(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export const AdminEditorialCmsPanel: React.FC<AdminEditorialCmsPanelProps> = ({
  isReadOnly = false,
  onStatusBanner,
}) => {
  const [articles, setArticles] = useState<EditorialArticleDto[]>([]);
  const [categories, setCategories] = useState<EditorialCategoryDto[]>([]);
  const [authors, setAuthors] = useState<EditorialAuthorDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'archived'>('all');
  const [editingForm, setEditingForm] = useState<ArticleFormState | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    title: string;
    subtitle: string;
    excerpt: string;
    categoryName: string;
    featuredImage: string;
    featuredImageAlt: string;
    seoTitle: string;
    metaDescription: string;
    canonicalUrl: string;
    slug: string;
  } | null>(null);

  // Category creation / editing form
  const [showCatForm, setShowCatForm] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const loadAll = async () => {
    setLoading(true);
    const res = await fetchAdminEditorialArticlesApi();
    if (res.ok && res.data?.ok) {
      setArticles(res.data.articles || []);
      setCategories(res.data.categories || []);
      setAuthors(res.data.authors || []);
    } else {
      onStatusBanner?.({
        tone: 'error',
        text: res.error || 'Unable to load editorial CMS articles.',
      });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredArticles = useMemo(() => {
    if (statusFilter === 'all') return articles;
    return articles.filter((a) => a.status === statusFilter);
  }, [articles, statusFilter]);

  const startCreate = () => {
    setEditingForm(
      emptyForm(
        categories[0]?.id || 'ecat-buying-guides',
        authors[0]?.id || 'author-urplug-editorial'
      )
    );
  };

  const startEdit = (art: EditorialArticleDto) => {
    setEditingForm({
      id: art.id,
      title: art.title,
      slug: art.slug,
      subtitle: art.subtitle || '',
      excerpt: art.excerpt,
      contentHtml: art.contentHtml,
      categoryId: art.categoryId,
      authorId: art.authorId,
      tagsText: (art.tags || []).join(', '),
      relatedCategorySlugsText: (art.relatedCategorySlugs || []).join(', '),
      relatedListingIdsText: (art.relatedListingIds || []).join(', '),
      featuredImage: art.featuredImage,
      featuredImageAlt: art.featuredImageAlt || art.title,
      seoTitle: art.seoTitle || '',
      metaDescription: art.metaDescription || '',
      canonicalUrl: art.canonicalUrl || '',
      isFeatured: art.isFeatured,
      showOnHomepage: art.showOnHomepage,
      homepageOrder: art.homepageOrder || 10,
      faqItems: art.faqItems || [],
      citations: art.citations || [],
    });
  };

  const handleUploadFeaturedImage = async (file: File | undefined) => {
    if (!file || !editingForm) return;
    setBusyId('upload-img');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const uploadRes = await uploadPublicImageApi({
        imageBase64: base64,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
        category: 'catalog_photo',
      });
      if (!uploadRes.ok || !uploadRes.data?.url) {
        onStatusBanner?.({
          tone: 'error',
          text: uploadRes.error || 'Image upload failed.',
        });
        return;
      }
      setEditingForm((prev) =>
        prev ? { ...prev, featuredImage: uploadRes.data!.url } : prev
      );
      onStatusBanner?.({ tone: 'info', text: 'Featured image uploaded cleanly.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingForm || isReadOnly) return;
    setBusyId('save-article');
    try {
      const payload: AdminEditorialArticlePayload = {
        title: editingForm.title.trim(),
        slug: (editingForm.slug || slugifyTitle(editingForm.title)).trim(),
        subtitle: editingForm.subtitle.trim(),
        excerpt: editingForm.excerpt.trim(),
        contentHtml: editingForm.contentHtml,
        categoryId: editingForm.categoryId,
        authorId: editingForm.authorId,
        tags: editingForm.tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        relatedCategorySlugs: editingForm.relatedCategorySlugsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        relatedListingIds: editingForm.relatedListingIdsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        featuredImage: editingForm.featuredImage.trim(),
        featuredImageAlt: (editingForm.featuredImageAlt || editingForm.title).trim(),
        seoTitle: editingForm.seoTitle.trim() || undefined,
        metaDescription: editingForm.metaDescription.trim() || undefined,
        canonicalUrl: editingForm.canonicalUrl.trim() || undefined,
        isFeatured: editingForm.isFeatured,
        showOnHomepage: editingForm.showOnHomepage,
        homepageOrder: Number(editingForm.homepageOrder) || 99,
        faqItems: editingForm.faqItems.filter((f) => f.question.trim() && f.answer.trim()),
        citations: editingForm.citations.filter((c) => c.label.trim() && c.url.trim()),
      };

      const res = editingForm.id
        ? await updateAdminEditorialArticleApi(editingForm.id, payload)
        : await createAdminEditorialArticleApi(payload);

      if (!res.ok) {
        onStatusBanner?.({
          tone: 'error',
          text: res.error || 'Could not save guide article.',
        });
        return;
      }

      onStatusBanner?.({
        tone: 'info',
        text: editingForm.id
          ? `Updated guide "${res.data?.article?.title || payload.title}".`
          : `Created draft guide "${res.data?.article?.title || payload.title}".`,
      });
      setEditingForm(null);
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleLifecycle = async (
    id: string,
    action: 'publish' | 'unpublish' | 'archive' | 'delete'
  ) => {
    if (isReadOnly) return;
    setBusyId(id);
    try {
      const res =
        action === 'publish'
          ? await publishAdminEditorialArticleApi(id)
          : action === 'unpublish'
          ? await unpublishAdminEditorialArticleApi(id)
          : action === 'archive'
          ? await archiveAdminEditorialArticleApi(id)
          : await deleteAdminEditorialArticleApi(id);
      if (!res.ok) {
        onStatusBanner?.({ tone: 'error', text: res.error || `Unable to ${action} article.` });
        return;
      }
      onStatusBanner?.({ tone: 'info', text: `Article ${action} completed.` });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleHomepage = async (art: EditorialArticleDto) => {
    if (isReadOnly) return;
    setBusyId(art.id);
    try {
      const nextShow = !art.showOnHomepage;
      const res = await updateAdminEditorialHomepageOrderApi([
        {
          articleId: art.id,
          showOnHomepage: nextShow,
          homepageOrder: nextShow ? Math.min(art.homepageOrder || 4, 10) : 99,
        },
      ]);
      if (!res.ok) {
        onStatusBanner?.({ tone: 'error', text: res.error || 'Failed updating homepage slot.' });
        return;
      }
      onStatusBanner?.({
        tone: 'info',
        text: nextShow
          ? `"${art.title}" enabled for homepage Guides & Insights.`
          : `"${art.title}" removed from homepage Guides & Insights.`,
      });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleHeroFeatured = async (art: EditorialArticleDto) => {
    if (isReadOnly) return;
    setBusyId(art.id);
    try {
      const nextFeatured = !art.isFeatured;
      const res = await updateAdminEditorialHomepageOrderApi([
        {
          articleId: art.id,
          showOnHomepage: nextFeatured ? true : art.showOnHomepage,
          homepageOrder: art.homepageOrder || 5,
          isFeatured: nextFeatured,
        },
      ]);
      if (!res.ok) {
        onStatusBanner?.({ tone: 'error', text: res.error || 'Failed updating featured hero guide.' });
        return;
      }
      onStatusBanner?.({
        tone: 'info',
        text: nextFeatured
          ? `"${art.title}" featured in homepage Hero Intelligence carousel.`
          : `"${art.title}" removed from Hero Intelligence carousel.`,
      });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleReorderGuide = async (art: EditorialArticleDto, delta: -1 | 1) => {
    if (isReadOnly) return;
    const ordered = [...articles].sort((a, b) => (a.homepageOrder || 99) - (b.homepageOrder || 99));
    const idx = ordered.findIndex((x) => x.id === art.id);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const target = ordered[swapIdx];
    const currentOrder = idx + 1;
    const targetOrder = swapIdx + 1;
    setBusyId(art.id);
    try {
      const res = await updateAdminEditorialHomepageOrderApi([
        {
          articleId: art.id,
          showOnHomepage: art.showOnHomepage,
          homepageOrder: targetOrder,
          isFeatured: art.isFeatured,
        },
        {
          articleId: target.id,
          showOnHomepage: target.showOnHomepage,
          homepageOrder: currentOrder,
          isFeatured: target.isFeatured,
        },
      ]);
      if (!res.ok) {
        onStatusBanner?.({ tone: 'error', text: res.error || 'Failed reordering guide priority.' });
        return;
      }
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const openPreviewFromForm = () => {
    if (!editingForm) return;
    const catNameResolved =
      categories.find((c) => c.id === editingForm.categoryId)?.name || 'Buyer Guide';
    const cleanSlug = editingForm.slug || slugifyTitle(editingForm.title || 'guide-preview');
    setPreviewTarget({
      title: editingForm.title || 'Untitled Buyer Guide',
      subtitle: editingForm.subtitle,
      excerpt: editingForm.excerpt || 'Summary preview appears here once entered.',
      categoryName: catNameResolved,
      featuredImage: editingForm.featuredImage || '/assets/guides/iphone-region-codes.svg',
      featuredImageAlt: editingForm.featuredImageAlt || editingForm.title || 'Guide visual preview',
      seoTitle: editingForm.seoTitle || editingForm.title || 'UrPlug Guide',
      metaDescription: editingForm.metaDescription || editingForm.excerpt,
      canonicalUrl: editingForm.canonicalUrl || `https://urplug.app/resources/${cleanSlug}`,
      slug: cleanSlug,
    });
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !catName.trim()) return;
    setBusyId('save-cat');
    try {
      const res = await upsertAdminEditorialCategoryApi({
        ...(editingCatId ? { id: editingCatId } : {}),
        name: catName.trim(),
        slug: (catSlug || slugifyTitle(catName)).trim(),
        description: catDesc.trim(),
        sortOrder: categories.length + 1,
        isActive: true,
      });
      if (!res.ok) {
        onStatusBanner?.({ tone: 'error', text: res.error || 'Failed to save category.' });
        return;
      }
      setEditingCatId(undefined);
      setCatName('');
      setCatSlug('');
      setCatDesc('');
      setShowCatForm(false);
      onStatusBanner?.({ tone: 'info', text: `Saved category "${res.data?.category?.name}".` });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div data-testid="admin-editorial-cms-panel" className="space-y-6 text-xs">
      {/* Header Toolbar */}
      <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#A981FF]" />
            Guides &amp; Insights Editorial CMS (/resources)
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Create, edit, publish, archive, and control homepage priority order for SEO buyer guides.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/resources"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-[#30102F] font-medium"
          >
            <Globe className="w-3.5 h-3.5 text-[#A981FF]" />
            Open /resources
            <ExternalLink className="w-3 h-3" />
          </a>

          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={() => setShowCatForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#30102F] font-medium"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#A981FF]" />
                New Category
              </button>
              <button
                type="button"
                data-testid="admin-new-article-btn"
                onClick={startCreate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                New Guide Article
              </button>
            </>
          )}
        </div>
      </div>

      {/* Category Creation / Editing Form */}
      {showCatForm && !isReadOnly && (
        <form
          onSubmit={handleSaveCategory}
          className="bg-white rounded-xl border border-[#D0BCFC] p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[#211B2B]">
              {editingCatId ? 'Edit Editorial Category' : 'Create Editorial Category'}
            </div>
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setEditingCatId(cat.id);
                      setCatName(cat.name);
                      setCatSlug(cat.slug);
                      setCatDesc(cat.description || '');
                    }}
                    className={`px-2 py-0.5 rounded border text-[11px] ${
                      editingCatId === cat.id
                        ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F] font-semibold'
                        : 'bg-[#FAF8F4] border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Category name (e.g. Battery Care)"
              value={catName}
              onChange={(e) => {
                setCatName(e.target.value);
                if (!catSlug && !editingCatId) setCatSlug(slugifyTitle(e.target.value));
              }}
              className="px-3 py-2 rounded-lg border border-[#EAE6F0]"
            />
            <input
              type="text"
              required
              placeholder="URL slug (e.g. battery-care)"
              value={catSlug}
              onChange={(e) => setCatSlug(slugifyTitle(e.target.value))}
              className="px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono"
            />
            <input
              type="text"
              placeholder="Short SEO category description"
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#EAE6F0]"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busyId === 'save-cat'}
              className="px-4 py-2 rounded-lg bg-[#A981FF] text-white font-semibold"
            >
              {editingCatId ? 'Update Category' : 'Save Category'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingCatId(undefined);
                setCatName('');
                setCatSlug('');
                setCatDesc('');
                setShowCatForm(false);
              }}
              className="px-3 py-2 rounded-lg border border-[#EAE6F0] text-[#4A4356]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Article Create / Edit Form */}
      {editingForm && !isReadOnly && (
        <form
          onSubmit={handleSaveArticle}
          data-testid="admin-editorial-form"
          className="bg-white rounded-xl border border-[#D0BCFC] p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#EAE6F0] pb-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              {editingForm.id ? 'Edit Editorial Guide' : 'Create Draft Editorial Guide'}
            </h3>
            <button
              type="button"
              onClick={() => setEditingForm(null)}
              className="text-[#716B7B] hover:text-[#211B2B]"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Title *</label>
              <input
                type="text"
                required
                value={editingForm.title}
                onChange={(e) => {
                  const val = e.target.value;
                  setEditingForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          title: val,
                          slug: prev.id ? prev.slug : slugifyTitle(val),
                        }
                      : prev
                  );
                }}
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">
                URL Slug (/resources/...) *
              </label>
              <input
                type="text"
                required
                value={editingForm.slug}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, slug: slugifyTitle(e.target.value) } : prev
                  )
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Category *</label>
              <select
                value={editingForm.categoryId}
                onChange={(e) =>
                  setEditingForm((prev) => (prev ? { ...prev, categoryId: e.target.value } : prev))
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Author</label>
              <select
                value={editingForm.authorId}
                onChange={(e) =>
                  setEditingForm((prev) => (prev ? { ...prev, authorId: e.target.value } : prev))
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
              >
                {authors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.roleTitle})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Subtitle</label>
              <input
                type="text"
                value={editingForm.subtitle}
                onChange={(e) =>
                  setEditingForm((prev) => (prev ? { ...prev, subtitle: e.target.value } : prev))
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">
                Featured Image URL (Topic Diagram or Uploaded Photo) *
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="/assets/guides/... or /api/files/..."
                  value={editingForm.featuredImage}
                  onChange={(e) =>
                    setEditingForm((prev) =>
                      prev ? { ...prev, featuredImage: e.target.value } : prev
                    )
                  }
                  className="flex-1 px-3 py-2 rounded-lg border border-[#EAE6F0]"
                />
                <label className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] cursor-pointer shrink-0 font-medium text-[#30102F]">
                  <Upload className="w-3.5 h-3.5 text-[#A981FF]" />
                  Upload
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadFeaturedImage(e.target.files?.[0])}
                  />
                </label>
              </div>
              {editingForm.featuredImage && (
                <div className="mt-2 flex items-center gap-3 p-2 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0]">
                  <img
                    src={editingForm.featuredImage}
                    alt={editingForm.featuredImageAlt || 'Featured visual preview'}
                    className="w-24 h-15 object-contain rounded bg-white border border-[#EAE6F0] shrink-0"
                  />
                  <div className="min-w-0 flex-1 text-[11px] text-[#716B7B] truncate">
                    {editingForm.featuredImage}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block font-medium text-[#211B2B] mb-1">
              Excerpt (20+ chars) *
            </label>
            <textarea
              rows={2}
              required
              value={editingForm.excerpt}
              onChange={(e) =>
                setEditingForm((prev) => (prev ? { ...prev, excerpt: e.target.value } : prev))
              }
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
            />
          </div>

          <div>
            <label className="block font-medium text-[#211B2B] mb-1">
              Article Body HTML (h2/h3 headings auto-generate the Table of Contents) *
            </label>
            <textarea
              rows={8}
              required
              value={editingForm.contentHtml}
              onChange={(e) =>
                setEditingForm((prev) => (prev ? { ...prev, contentHtml: e.target.value } : prev))
              }
              className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono text-[11px]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">SEO Title</label>
              <input
                type="text"
                value={editingForm.seoTitle}
                onChange={(e) =>
                  setEditingForm((prev) => (prev ? { ...prev, seoTitle: e.target.value } : prev))
                }
                placeholder="Defaults to article title"
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Meta Description</label>
              <input
                type="text"
                value={editingForm.metaDescription}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, metaDescription: e.target.value } : prev
                  )
                }
                placeholder="Defaults to excerpt"
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Canonical URL</label>
              <input
                type="url"
                value={editingForm.canonicalUrl}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, canonicalUrl: e.target.value } : prev
                  )
                }
                placeholder="https://urplug.app/resources/..."
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">
                Related Categories (comma-separated)
              </label>
              <input
                type="text"
                value={editingForm.relatedCategorySlugsText}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, relatedCategorySlugsText: e.target.value } : prev
                  )
                }
                placeholder="phones, laptops, accessories"
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Tags (comma-separated)</label>
              <input
                type="text"
                value={editingForm.tagsText}
                onChange={(e) =>
                  setEditingForm((prev) => (prev ? { ...prev, tagsText: e.target.value } : prev))
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">
                Featured Image Alt Text *
              </label>
              <input
                type="text"
                required
                placeholder="Describe what the visual explains for accessibility & SEO"
                value={editingForm.featuredImageAlt}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, featuredImageAlt: e.target.value } : prev
                  )
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Homepage / Hero Order</label>
              <input
                type="number"
                min={1}
                max={999}
                value={editingForm.homepageOrder}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, homepageOrder: Number(e.target.value) || 99 } : prev
                  )
                }
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 font-medium text-[#30102F]">
              <input
                type="checkbox"
                checked={editingForm.isFeatured}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, isFeatured: e.target.checked } : prev
                  )
                }
                className="accent-[#A981FF]"
              />
              Featured in Homepage Hero Carousel &amp; /resources
            </label>
            <label className="flex items-center gap-2 font-medium text-[#30102F]">
              <input
                type="checkbox"
                checked={editingForm.showOnHomepage}
                onChange={(e) =>
                  setEditingForm((prev) =>
                    prev ? { ...prev, showOnHomepage: e.target.checked } : prev
                  )
                }
                className="accent-[#A981FF]"
              />
              Show in Homepage Guides &amp; Insights Grid
            </label>
          </div>

          {/* FAQ Editor */}
          <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#211B2B]">
                Structured FAQs (powers FAQPage JSON-LD)
              </span>
              <button
                type="button"
                onClick={() =>
                  setEditingForm((prev) =>
                    prev
                      ? { ...prev, faqItems: [...prev.faqItems, { question: '', answer: '' }] }
                      : prev
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#EAE6F0] hover:border-[#A981FF] font-medium"
              >
                <Plus className="w-3 h-3" />
                Add FAQ
              </button>
            </div>
            {editingForm.faqItems.map((faq, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                <input
                  type="text"
                  placeholder="Question"
                  value={faq.question}
                  onChange={(e) =>
                    setEditingForm((prev) => {
                      if (!prev) return prev;
                      const next = [...prev.faqItems];
                      next[idx] = { ...next[idx], question: e.target.value };
                      return { ...prev, faqItems: next };
                    })
                  }
                  className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  placeholder="Answer"
                  value={faq.answer}
                  onChange={(e) =>
                    setEditingForm((prev) => {
                      if (!prev) return prev;
                      const next = [...prev.faqItems];
                      next[idx] = { ...next[idx], answer: e.target.value };
                      return { ...prev, faqItems: next };
                    })
                  }
                  className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEditingForm((prev) =>
                      prev
                        ? { ...prev, faqItems: prev.faqItems.filter((_, i) => i !== idx) }
                        : prev
                    )
                  }
                  className="sm:col-span-1 py-1.5 text-[#C53030] hover:underline"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={busyId === 'save-article'}
              className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
            >
              {editingForm.id ? 'Save Article Changes' : 'Save Draft Guide'}
            </button>
            <button
              type="button"
              data-testid="admin-editorial-preview-btn"
              onClick={openPreviewFromForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D0BCFC] bg-[#FAF8F4] hover:bg-[#D0BCFC]/40 text-[#30102F] font-semibold"
            >
              <Eye className="w-3.5 h-3.5 text-[#A981FF]" />
              Live Preview
            </button>
            <button
              type="button"
              onClick={() => setEditingForm(null)}
              className="px-3 py-2 rounded-lg border border-[#EAE6F0] text-[#4A4356]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Status Filter + Articles Table */}
      <div className="bg-white rounded-xl border border-[#EAE6F0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0]">
            {(['all', 'published', 'draft', 'archived'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-md font-medium capitalize transition-colors ${
                  statusFilter === st
                    ? 'bg-[#A981FF] text-white'
                    : 'text-[#4A4356] hover:text-[#211B2B]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0] text-[#30102F]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-[#716B7B]">Loading editorial articles...</div>
        ) : filteredArticles.length === 0 ? (
          <div className="py-10 text-center text-[#716B7B]">No editorial guides found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#FAF9FC] border-b border-[#EAE6F0] text-[#716B7B]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Guide</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Hero &amp; Homepage Priority</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6F0]">
                {[...filteredArticles]
                  .sort((a, b) => (a.homepageOrder || 99) - (b.homepageOrder || 99))
                  .map((art) => (
                  <tr key={art.id} className="hover:bg-[#FAF9FC]">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={art.featuredImage}
                          alt={art.featuredImageAlt || art.title}
                          className="w-14 h-9 rounded border border-[#EAE6F0] bg-[#FAF8F4] object-contain shrink-0"
                        />
                        <div>
                          <div className="font-semibold text-[#211B2B]">{art.title}</div>
                          <div className="text-[11px] font-mono text-[#716B7B]">
                            /resources/{art.slug} · {art.readingTimeMinutes} min
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#4A4356]">
                      {art.category?.name || art.categoryId}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded font-medium capitalize ${
                          art.status === 'published'
                            ? 'bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0]'
                            : art.status === 'archived'
                            ? 'bg-[#FAF8F4] text-[#716B7B] border border-[#EAE6F0]'
                            : 'bg-[#FFF8EB] text-[#B45309] border border-[#FCD34D]'
                        }`}
                      >
                        {art.status}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`admin-hero-toggle-${art.id}`}
                          aria-label={`${art.isFeatured ? 'Remove from' : 'Feature in'} homepage Hero carousel: ${art.title}`}
                          disabled={isReadOnly || busyId === art.id}
                          onClick={() => handleToggleHeroFeatured(art)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                            art.isFeatured
                              ? 'bg-[#A981FF] border-[#A981FF] text-white'
                              : 'bg-white border-[#EAE6F0] text-[#716B7B]'
                          }`}
                          title="Toggle featured in homepage Hero Intelligence carousel"
                        >
                          <Star className="w-3 h-3" />
                          {art.isFeatured ? 'Hero' : 'Std'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Toggle homepage grid visibility for ${art.title}`}
                          disabled={isReadOnly || busyId === art.id}
                          onClick={() => handleToggleHomepage(art)}
                          className={`px-2 py-1 rounded border text-[11px] font-medium ${
                            art.showOnHomepage
                              ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F]'
                              : 'bg-white border-[#EAE6F0] text-[#716B7B]'
                          }`}
                        >
                          {art.showOnHomepage ? `Grid (#${art.homepageOrder})` : 'Hidden'}
                        </button>
                        {!isReadOnly && (
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={busyId === art.id}
                              onClick={() => handleReorderGuide(art, -1)}
                              aria-label={`Move ${art.title} up`}
                              className="p-1 rounded border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#30102F]"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === art.id}
                              onClick={() => handleReorderGuide(art, 1)}
                              aria-label={`Move ${art.title} down`}
                              className="p-1 rounded border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#30102F]"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-label={`Preview ${art.title}`}
                          onClick={() =>
                            setPreviewTarget({
                              title: art.title,
                              subtitle: art.subtitle || '',
                              excerpt: art.excerpt,
                              categoryName: art.category?.name || 'Buyer Guide',
                              featuredImage: art.featuredImage,
                              featuredImageAlt: art.featuredImageAlt || art.title,
                              seoTitle: art.seoTitle || art.title,
                              metaDescription: art.metaDescription || art.excerpt,
                              canonicalUrl:
                                art.canonicalUrl || `https://urplug.app/resources/${art.slug}`,
                              slug: art.slug,
                            })
                          }
                          className="p-1.5 rounded border border-[#EAE6F0] text-[#30102F] hover:border-[#A981FF]"
                          title="Preview slide, card & SEO"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {!isReadOnly && (
                          <>
                            <button
                              type="button"
                              aria-label={`Edit ${art.title}`}
                              onClick={() => startEdit(art)}
                              className="p-1.5 rounded border border-[#EAE6F0] text-[#30102F] hover:border-[#A981FF]"
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {art.status !== 'published' ? (
                              <button
                                type="button"
                                disabled={busyId === art.id}
                                onClick={() => handleLifecycle(art.id, 'publish')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#238653] text-white font-medium"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Publish
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === art.id}
                                onClick={() => handleLifecycle(art.id, 'unpublish')}
                                className="px-2.5 py-1 rounded border border-[#EAE6F0] bg-white text-[#4A4356] font-medium"
                              >
                                Unpublish
                              </button>
                            )}
                            {art.status !== 'archived' && (
                              <button
                                type="button"
                                aria-label={`Archive ${art.title}`}
                                disabled={busyId === art.id}
                                onClick={() => handleLifecycle(art.id, 'archive')}
                                className="p-1.5 rounded border border-[#EAE6F0] text-[#716B7B] hover:text-[#211B2B]"
                                title="Archive"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Delete ${art.title}`}
                              disabled={busyId === art.id}
                              onClick={() => handleLifecycle(art.id, 'delete')}
                              className="p-1.5 rounded border border-[#EAE6F0] text-[#C53030] hover:bg-[#FFF5F5]"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Preview Modal: Hero Carousel Slide + Home Card + SEO Canonical Snippet */}
      {previewTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Guide visual and SEO preview"
          data-testid="admin-editorial-live-preview-modal"
          className="fixed inset-0 z-50 bg-[#24212B]/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-[#EAE6F0] max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#EAE6F0] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#24212B]">
                  Live Hero Slide, Guide Card &amp; SEO Preview
                </h3>
                <p className="text-[11px] text-[#716B7B]">
                  Alt text: {previewTarget.featuredImageAlt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                aria-label="Close live preview"
                className="p-1.5 rounded-lg border border-[#EAE6F0] text-[#716B7B] hover:text-[#24212B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#716B7B]">
                Homepage Hero Slide Preview
              </div>
              <div className="rounded-2xl border border-[#D0BCFC] bg-[#FAF8F4] overflow-hidden grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-5 p-5 flex flex-col justify-center gap-2">
                  <span className="inline-flex w-fit px-2.5 py-0.5 rounded-md bg-[#D0BCFC] text-[#30102F] text-[11px] font-semibold">
                    {previewTarget.categoryName}
                  </span>
                  <div className="text-base font-semibold text-[#24212B] leading-snug">
                    {previewTarget.title}
                  </div>
                  <p className="text-xs text-[#4A4356] line-clamp-2">{previewTarget.excerpt}</p>
                  <span className="inline-flex items-center gap-1.5 w-fit px-3.5 py-2 rounded-xl bg-[#A981FF] text-white text-xs font-medium mt-1">
                    Read Guide
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="md:col-span-7 aspect-[16/10] bg-[#FAF8F4] border-t md:border-t-0 md:border-l border-[#EAE6F0] overflow-hidden">
                  <img
                    src={previewTarget.featuredImage}
                    alt={previewTarget.featuredImageAlt}
                    className={`w-full h-full ${
                      previewTarget.featuredImage.toLowerCase().endsWith('.svg')
                        ? 'object-contain p-2'
                        : 'object-cover'
                    }`}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#716B7B]">
                Search &amp; Canonical Preview
              </div>
              <div className="text-xs font-mono text-[#238653] break-all">
                {previewTarget.canonicalUrl}
              </div>
              <div className="text-sm font-semibold text-[#30102F]">
                {previewTarget.seoTitle}
              </div>
              <div className="text-xs text-[#4A4356]">{previewTarget.metaDescription}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminEditorialCmsPanel;
