import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Clock, Search, X } from 'lucide-react';
import { EditorialArticleDto, EditorialCategoryDto } from '../../types/marketplace';
import {
  fetchPublicEditorialArticlesApi,
  fetchPublicEditorialCategoriesApi,
} from '../../utils/apiClient';
import { SmartImage } from '../common/SmartImage';

interface ResourcesHubViewProps {
  initialCategorySlug?: string | null;
  onSelectCategorySlug?: (slug: string | null) => void;
  onOpenArticle: (slug: string) => void;
  onBackToMarketplace: () => void;
}

function formatDateLabel(iso?: string | null): string {
  if (!iso) return '2026';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '2026';
  return d.toLocaleDateString('en-NG', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const ResourcesHubView: React.FC<ResourcesHubViewProps> = ({
  initialCategorySlug = null,
  onSelectCategorySlug,
  onOpenArticle,
  onBackToMarketplace,
}) => {
  const ssrPayload = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const raw = (window as any).__URPLUG_SSR_EDITORIAL__;
    return raw?.routeType === 'hub' || raw?.routeType === 'category' || raw?.type === 'hub'
      ? raw
      : null;
  }, []);

  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategorySlug || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categories, setCategories] = useState<EditorialCategoryDto[]>(() =>
    Array.isArray(ssrPayload?.categories) ? ssrPayload.categories : []
  );
  const [articles, setArticles] = useState<EditorialArticleDto[]>(() =>
    Array.isArray(ssrPayload?.articles) ? ssrPayload.articles : []
  );
  const [loading, setLoading] = useState(!ssrPayload);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCategory(initialCategorySlug || 'all');
  }, [initialCategorySlug]);

  useEffect(() => {
    const activeCatObj = categories.find((c) => c.slug === selectedCategory);
    const title = activeCatObj
      ? `${activeCatObj.name} | Guides & Insights | UrPlug`
      : 'Guides & Insights — Nigerian Pre-Owned Tech Buying Guides | UrPlug';
    document.title = title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute(
        'content',
        activeCatObj?.description ||
          'Independent Nigerian buyer guides on inspecting used iPhones, laptops, battery cycle counts, SIM status, and accessories on UrPlug.'
      );
    }
  }, [categories, selectedCategory]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    Promise.all([
      fetchPublicEditorialCategoriesApi(),
      fetchPublicEditorialArticlesApi({
        category: selectedCategory !== 'all' ? selectedCategory : undefined,
        search: searchQuery.trim() || undefined,
        limit: 50,
      }),
    ]).then(([catRes, artRes]) => {
      if (cancelled) return;
      if (catRes.ok && catRes.data?.categories) {
        setCategories(catRes.data.categories);
      }
      if (artRes.ok && artRes.data?.articles) {
        setArticles(artRes.data.articles);
      } else if (!ssrPayload) {
        setErrorMsg(artRes.error || 'Unable to load guides right now.');
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCategory, searchQuery, ssrPayload]);

  const handleChooseCategory = (slug: string) => {
    setSelectedCategory(slug);
    onSelectCategorySlug?.(slug === 'all' ? null : slug);
  };

  const featuredArticle = useMemo(
    () => articles.find((a) => a.isFeatured) || articles[0] || null,
    [articles]
  );
  const gridArticles = useMemo(
    () => (featuredArticle && articles.length > 1 ? articles.filter((a) => a.id !== featuredArticle.id) : articles),
    [articles, featuredArticle]
  );

  return (
    <div
      data-testid="resources-hub-view"
      className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 pb-24 space-y-8 min-w-0"
    >
      {/* Breadcrumb & Back */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-[#716B7B]">
          <button
            type="button"
            onClick={onBackToMarketplace}
            className="inline-flex items-center gap-1.5 font-medium text-[#30102F] hover:text-[#7E4EF2] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </button>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-[#24212B]">Guides &amp; Insights</span>
        </div>

        <button
          type="button"
          onClick={onBackToMarketplace}
          className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#30102F] font-medium transition-colors"
        >
          Back to Marketplace
        </button>
      </nav>

      {/* Editorial Masthead */}
      <header className="bg-white rounded-2xl border border-[#EAE6F0] p-6 sm:p-8 space-y-5">
        <div className="max-w-3xl space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[#716B7B]">
            <BookOpen className="w-4 h-4 text-[#A981FF]" />
            <span>UrPlug Knowledge Hub</span>
            <span aria-hidden="true">·</span>
            <span>Know Exactly What You’re Buying.</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#24212B] [text-wrap:balance]">
            Guides &amp; Insights for Pre-Owned Tech in Nigeria
          </h1>
          <p className="text-sm text-[#4A4356] leading-relaxed">
            Practical verification guides covering regional hardware versions, battery health vs. cycle counts,
            replacement part disclosures, and UrPlug’s 24-hour post-delivery inspection window.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between pt-2 border-t border-[#EAE6F0]">
          {/* Interactive Category Filter Controls */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Guide categories">
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'all'}
              onClick={() => handleChooseCategory('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                selectedCategory === 'all'
                  ? 'bg-[#A981FF] text-white'
                  : 'bg-[#FAF8F4] border border-[#EAE6F0] text-[#30102F] hover:border-[#A981FF]'
              }`}
            >
              All Guides
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat.slug}
                onClick={() => handleChooseCategory(cat.slug)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedCategory === cat.slug
                    ? 'bg-[#A981FF] text-white'
                    : 'bg-[#FAF8F4] border border-[#EAE6F0] text-[#30102F] hover:border-[#A981FF]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72 shrink-0">
            <Search className="w-4 h-4 text-[#716B7B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search buyer guides"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search iPhone, battery, SIM, MacBook..."
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] focus:bg-white focus:outline-none focus:border-[#A981FF] text-xs text-[#24212B]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear guide search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#716B7B] hover:text-[#24212B]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-white border border-[#EAE6F0] text-xs text-[#C53030]">
          {errorMsg}
        </div>
      )}

      {/* Featured Guide */}
      {!loading && featuredArticle && (
        <a
          href={`/resources/${featuredArticle.slug}`}
          data-testid="resources-featured-article"
          onClick={(e) => {
            e.preventDefault();
            onOpenArticle(featuredArticle.slug);
          }}
          className="group grid grid-cols-1 lg:grid-cols-12 bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] overflow-hidden transition-all items-stretch"
        >
          <div className="lg:col-span-6 aspect-[16/10] lg:aspect-auto lg:h-full bg-[#FAF8F4] border-b lg:border-b-0 lg:border-r border-[#EAE6F0]/60 overflow-hidden">
            <SmartImage
              src={featuredArticle.featuredImage}
              alt={featuredArticle.featuredImageAlt || featuredArticle.title}
              category="phones"
              className={`w-full h-full transition-transform duration-200 ${
                featuredArticle.featuredImage.toLowerCase().endsWith('.svg')
                  ? 'object-contain p-2 sm:p-3 group-hover:scale-[1.01]'
                  : 'object-cover group-hover:scale-[1.02]'
              }`}
            />
          </div>
          <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#716B7B]">
                <span className="font-semibold text-[#30102F]">
                  {featuredArticle.category?.name || 'Featured Guide'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatDateLabel(featuredArticle.publishedAt || featuredArticle.updatedAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {featuredArticle.readingTimeMinutes} min read
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-semibold text-[#24212B] group-hover:text-[#7E4EF2] transition-colors leading-snug [text-wrap:balance]">
                {featuredArticle.title}
              </h2>
              {featuredArticle.subtitle && (
                <p className="text-sm font-medium text-[#4A4356]">
                  {featuredArticle.subtitle}
                </p>
              )}
              <p className="text-sm text-[#716B7B] leading-relaxed line-clamp-3">
                {featuredArticle.excerpt}
              </p>
            </div>

            <div className="pt-4 border-t border-[#EAE6F0] flex items-center justify-between text-xs">
              <span className="text-[#716B7B]">
                By {featuredArticle.author?.name || 'UrPlug Editorial Desk'}
              </span>
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D0BCFC] text-[#30102F] font-semibold">
                Read guide
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        </a>
      )}

      {/* Article Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-80 rounded-2xl bg-white border border-[#EAE6F0] animate-pulse"
            />
          ))}
        </div>
      ) : articles.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-[#24212B]">
            No published guides matched your filter.
          </p>
          <p className="text-xs text-[#716B7B]">
            Try clearing your search or switching back to all buyer guide categories.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              handleChooseCategory('all');
            }}
            className="px-4 py-2 rounded-xl bg-[#A981FF] text-white text-xs font-semibold"
          >
            Show All Guides
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {gridArticles.map((article) => (
            <a
              key={article.id}
              href={`/resources/${article.slug}`}
              data-testid={`resources-article-card-${article.slug}`}
              onClick={(e) => {
                e.preventDefault();
                onOpenArticle(article.slug);
              }}
              className="group bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] transition-all overflow-hidden flex flex-col justify-between text-left"
            >
              <div>
                <div className="aspect-[16/10] bg-[#FAF8F4] border-b border-[#EAE6F0]/60 overflow-hidden">
                  <SmartImage
                    src={article.featuredImage}
                    alt={article.featuredImageAlt || article.title}
                    category="phones"
                    className={`w-full h-full transition-transform duration-200 ${
                      article.featuredImage.toLowerCase().endsWith('.svg')
                        ? 'object-contain p-1.5 group-hover:scale-[1.01]'
                        : 'object-cover group-hover:scale-[1.02]'
                    }`}
                  />
                </div>
                <div className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#716B7B]">
                    <span className="font-medium text-[#30102F]">
                      {article.category?.name || 'Buyer Guide'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{article.readingTimeMinutes} min read</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateLabel(article.publishedAt || article.updatedAt)}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#24212B] group-hover:text-[#7E4EF2] transition-colors leading-snug line-clamp-2">
                    {article.title}
                  </h3>
                  <p className="text-xs text-[#716B7B] leading-relaxed line-clamp-3">
                    {article.excerpt}
                  </p>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-[#EAE6F0] flex items-center justify-between text-xs">
                <span className="text-[#716B7B] truncate max-w-[60%]">
                  {article.author?.name || 'UrPlug Editorial Desk'}
                </span>
                <span className="font-semibold text-[#30102F] inline-flex items-center gap-1 whitespace-nowrap">
                  Read guide
                  <ArrowRight className="w-3.5 h-3.5 text-[#A981FF]" />
                </span>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
};

export default ResourcesHubView;
