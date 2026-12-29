import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  ListOrdered,
  ShieldCheck,
} from 'lucide-react';
import {
  DeviceListing,
  EditorialArticleDto,
  VendorStorefront,
} from '../../types/marketplace';
import { fetchPublicEditorialArticleBySlugApi } from '../../utils/apiClient';
import { sanitizeEditorialHtml } from '../../utils/editorialSanitizer';
import { SmartImage } from '../common/SmartImage';
import { ProductCard } from '../buyer/ProductCard';

interface ArticleDetailViewProps {
  slug: string;
  vendors?: VendorStorefront[];
  savedItemIds?: string[];
  onToggleSave?: (id: string) => void;
  onViewListing: (listing: DeviceListing) => void;
  onQuickView?: (listing: DeviceListing, triggerEl?: HTMLElement | null) => void;
  onAddToCart?: (listing: DeviceListing) => void;
  onOpenArticle: (slug: string) => void;
  onBackToResources: (categorySlug?: string | null) => void;
  onBackToMarketplace: () => void;
}

function formatLongDate(iso?: string | null): string {
  if (!iso) return '2026';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '2026';
  return d.toLocaleDateString('en-NG', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export const ArticleDetailView: React.FC<ArticleDetailViewProps> = ({
  slug,
  vendors,
  savedItemIds = [],
  onToggleSave,
  onViewListing,
  onQuickView,
  onAddToCart,
  onOpenArticle,
  onBackToResources,
  onBackToMarketplace,
}) => {
  const ssrData = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const raw = (window as any).__URPLUG_SSR_EDITORIAL__;
    if ((raw?.routeType === 'article' || raw?.type === 'article') && raw.article?.slug === slug) {
      return raw as {
        article: EditorialArticleDto;
        relatedArticles: EditorialArticleDto[];
        relatedListings: DeviceListing[];
      };
    }
    if (raw?.type === 'not_found' && raw.slug === slug) {
      return 'not_found' as const;
    }
    return null;
  }, [slug]);

  const [article, setArticle] = useState<EditorialArticleDto | null>(() =>
    ssrData && ssrData !== 'not_found' ? ssrData.article : null
  );
  const [relatedArticles, setRelatedArticles] = useState<EditorialArticleDto[]>(() =>
    ssrData && ssrData !== 'not_found' ? ssrData.relatedArticles || [] : []
  );
  const [relatedListings, setRelatedListings] = useState<DeviceListing[]>(() =>
    ssrData && ssrData !== 'not_found' ? ssrData.relatedListings || [] : []
  );
  const [notFound, setNotFound] = useState(ssrData === 'not_found');
  const [loading, setLoading] = useState(!ssrData);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  useEffect(() => {
    let cancelled = false;
    if (!ssrData) {
      setLoading(true);
      setNotFound(false);
    }
    fetchPublicEditorialArticleBySlugApi(slug).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data?.article) {
        setArticle(res.data.article);
        setRelatedArticles(res.data.relatedArticles || []);
        setRelatedListings(res.data.relatedListings || []);
        setNotFound(false);
        const rawSeoTitle = res.data.article.seoTitle || res.data.article.title;
        document.title = /\|\s*UrPlug$/i.test(rawSeoTitle) ? rawSeoTitle : `${rawSeoTitle} | UrPlug`;
        const metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) {
          metaDesc.setAttribute(
            'content',
            res.data.article.metaDescription || res.data.article.excerpt
          );
        }
      } else if (res.status === 404 || !res.ok) {
        setNotFound(true);
        setArticle(null);
        document.title = 'Guide Not Found | UrPlug';
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, ssrData]);

  if (loading && !article && !notFound) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-8 w-48 rounded-lg bg-white border border-[#EAE6F0] animate-pulse" />
        <div className="h-72 rounded-2xl bg-white border border-[#EAE6F0] animate-pulse" />
        <div className="h-96 rounded-2xl bg-white border border-[#EAE6F0] animate-pulse" />
      </div>
    );
  }

  if (notFound || !article) {
    return (
      <div
        data-testid="resource-article-not-found"
        className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4"
      >
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 space-y-4">
          <h1 className="text-xl font-semibold text-[#24212B]">Guide Not Found</h1>
          <p className="text-sm text-[#716B7B] leading-relaxed">
            This guide may have been unpublished, archived, or moved. Explore all active Nigerian buyer guides or return to the UrPlug marketplace.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onBackToResources(null)}
              className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold transition-colors"
            >
              Browse Guides &amp; Insights
            </button>
            <button
              type="button"
              onClick={onBackToMarketplace}
              className="px-4 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] text-[#30102F] text-xs font-semibold"
            >
              Back to Marketplace
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <article
      data-testid="resource-article-detail"
      className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 pb-24 space-y-8 min-w-0"
    >
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[#716B7B]">
          <button
            type="button"
            onClick={onBackToMarketplace}
            className="text-[#30102F] font-medium hover:text-[#7E4EF2] transition-colors"
          >
            Home
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => onBackToResources(null)}
            className="text-[#30102F] font-medium hover:text-[#7E4EF2] transition-colors"
          >
            Guides &amp; Insights
          </button>
          {article.category && (
            <>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                onClick={() => onBackToResources(article.category!.slug)}
                className="text-[#30102F] font-medium hover:text-[#7E4EF2] transition-colors"
              >
                {article.category.name}
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onBackToResources(null)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#30102F] font-medium transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          All Guides
        </button>
      </nav>

      {/* Article Hero */}
      <header className="bg-white rounded-2xl border border-[#EAE6F0] overflow-hidden">
        <div className="p-6 sm:p-10 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#716B7B]">
            <span className="font-semibold text-[#30102F]">
              {article.category?.name || 'Buyer Guide'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Published {formatLongDate(article.publishedAt || article.createdAt)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {article.readingTimeMinutes} min read
            </span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-[#24212B] leading-tight max-w-4xl [text-wrap:balance]">
            {article.title}
          </h1>

          {article.subtitle && (
            <p className="text-base sm:text-lg text-[#4A4356] max-w-3xl leading-relaxed">
              {article.subtitle}
            </p>
          )}

          {article.author && (
            <div className="pt-2 flex flex-wrap items-center gap-3 text-xs text-[#716B7B]">
              <div>
                <span className="font-semibold text-[#24212B]">{article.author.name}</span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span>{article.author.roleTitle}</span>
              </div>
            </div>
          )}
        </div>

        <div className="aspect-[16/10] max-h-[480px] w-full bg-[#FAF8F4] border-t border-[#EAE6F0] overflow-hidden">
          <SmartImage
            src={article.featuredImage}
            alt={article.featuredImageAlt || article.title}
            category="phones"
            className={`w-full h-full ${
              article.featuredImage.toLowerCase().endsWith('.svg')
                ? 'object-contain p-2 sm:p-4'
                : 'object-cover'
            }`}
          />
        </div>
      </header>

      {/* Main Reader Grid + Sticky TOC */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {article.tableOfContents && article.tableOfContents.length > 0 && (
          <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#24212B]">
              <ListOrdered className="w-4 h-4 text-[#A981FF]" />
              <span>In This Guide</span>
            </div>
            <nav aria-label="Table of contents" className="space-y-1.5 text-xs">
              {article.tableOfContents.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className={`block py-1 text-[#4A4356] hover:text-[#7E4EF2] transition-colors ${
                    item.level === 3 ? 'pl-4 text-[11px] text-[#716B7B]' : 'font-medium'
                  }`}
                >
                  {item.text}
                </a>
              ))}
            </nav>

            <div className="pt-3 border-t border-[#EAE6F0] space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#30102F]">
                <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                <span>UrPlug Buying Standard</span>
              </div>
              <p className="text-[11px] text-[#716B7B] leading-relaxed">
                Every order on UrPlug includes a 24-hour post-delivery inspection window and verified vendor disclosures before settlement release.
              </p>
            </div>
          </aside>
        )}

        <div
          className={
            article.tableOfContents && article.tableOfContents.length > 0
              ? 'lg:col-span-8 space-y-8 min-w-0'
              : 'lg:col-span-12 max-w-3xl mx-auto space-y-8 min-w-0'
          }
        >
          {/* Sanitized Editorial HTML Body */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-6 sm:p-10">
            <div
              data-testid="article-prose-body"
              className="urplug-editorial-prose"
              dangerouslySetInnerHTML={{ __html: sanitizeEditorialHtml(article.contentHtml) }}
            />

            {article.tags && article.tags.length > 0 && (
              <div className="mt-8 pt-4 border-t border-[#EAE6F0] flex flex-wrap items-center gap-2 text-xs text-[#716B7B]">
                <span className="font-medium text-[#30102F]">Topics:</span>
                <span>{article.tags.join(' · ')}</span>
              </div>
            )}
          </div>

          {/* FAQ Accordion (Matches FAQPage JSON-LD) */}
          {article.faqItems && article.faqItems.length > 0 && (
            <section
              aria-label="Frequently asked questions"
              className="bg-white rounded-2xl border border-[#EAE6F0] p-6 sm:p-8 space-y-4"
            >
              <h2 className="text-lg font-semibold text-[#24212B]">
                Frequently Asked Questions
              </h2>
              <div className="divide-y divide-[#EAE6F0]">
                {article.faqItems.map((faq, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={`${faq.question}-${idx}`} className="py-3 first:pt-0 last:pb-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        className="w-full flex items-center justify-between gap-4 text-left py-1 text-sm font-semibold text-[#24212B] hover:text-[#7E4EF2] transition-colors"
                      >
                        <span>{faq.question}</span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-[#A981FF] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#716B7B] shrink-0" />
                        )}
                      </button>
                      {isOpen && (
                        <p className="mt-2 text-sm text-[#4A4356] leading-relaxed">
                          {faq.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Citations & References */}
          {article.citations && article.citations.length > 0 && (
            <section className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-3">
              <h2 className="text-sm font-semibold text-[#24212B]">
                References &amp; Manufacturer Standards
              </h2>
              <ul className="space-y-2 text-xs">
                {article.citations.map((cit, idx) => (
                  <li key={`${cit.url}-${idx}`}>
                    <a
                      href={cit.url}
                      target={cit.url.startsWith('http') ? '_blank' : undefined}
                      rel={cit.url.startsWith('http') ? 'noopener noreferrer' : undefined}
                      className="inline-flex items-center gap-1.5 text-[#30102F] hover:text-[#7E4EF2] underline underline-offset-2"
                    >
                      <span>{cit.label}</span>
                      <ExternalLink className="w-3 h-3 text-[#716B7B]" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Author Box */}
          {article.author && (
            <section className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-1.5">
              <div className="text-xs font-medium text-[#716B7B]">Editorial Author</div>
              <div className="text-sm font-semibold text-[#24212B]">
                {article.author.name} ·{' '}
                <span className="font-normal text-[#4A4356]">{article.author.roleTitle}</span>
              </div>
              {article.author.bio && (
                <p className="text-xs text-[#716B7B] leading-relaxed">{article.author.bio}</p>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Live Matching UrPlug Listings */}
      {relatedListings.length > 0 && (
        <section aria-label="Matching verified listings" className="space-y-4 pt-4 border-t border-[#EAE6F0]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-[#24212B]">
                Live Verified Devices on UrPlug
              </h2>
              <p className="text-xs text-[#716B7B]">
                Active vendor listings matching this guide’s recommendations
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToMarketplace}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#30102F] hover:text-[#7E4EF2]"
            >
              Explore marketplace
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {relatedListings.slice(0, 4).map((listing) => (
              <ProductCard
                key={listing.id}
                listing={listing}
                vendors={vendors}
                onViewDetails={onViewListing}
                onQuickView={onQuickView}
                onAddToCart={onAddToCart}
                isSaved={savedItemIds.includes(listing.id)}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>
        </section>
      )}

      {/* Related Guides */}
      {relatedArticles.length > 0 && (
        <section aria-label="Related guides" className="space-y-4 pt-4 border-t border-[#EAE6F0]">
          <h2 className="text-lg font-semibold text-[#24212B]">More Guides from UrPlug</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {relatedArticles.slice(0, 3).map((rel) => (
              <a
                key={rel.id}
                href={`/resources/${rel.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenArticle(rel.slug);
                }}
                className="group bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] p-4 space-y-2 transition-all"
              >
                <div className="text-[11px] text-[#716B7B]">
                  {rel.category?.name || 'Guide'} · {rel.readingTimeMinutes} min read
                </div>
                <h3 className="text-sm font-semibold text-[#24212B] group-hover:text-[#7E4EF2] line-clamp-2">
                  {rel.title}
                </h3>
                <p className="text-xs text-[#716B7B] line-clamp-2">{rel.excerpt}</p>
              </a>
            ))}
          </div>
        </section>
      )}
    </article>
  );
};

export default ArticleDetailView;
