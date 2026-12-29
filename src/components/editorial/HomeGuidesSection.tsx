import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Clock } from 'lucide-react';
import { EditorialArticleDto } from '../../types/marketplace';
import { fetchPublicEditorialArticlesApi } from '../../utils/apiClient';
import { SmartImage } from '../common/SmartImage';

interface HomeGuidesSectionProps {
  onBrowseAllGuides: () => void;
  onOpenArticle: (slug: string) => void;
}

function formatGuideDate(iso?: string | null): string {
  if (!iso) return 'Updated 2026';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Updated 2026';
  return parsed.toLocaleDateString('en-NG', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const HomeGuidesSection: React.FC<HomeGuidesSectionProps> = ({
  onBrowseAllGuides,
  onOpenArticle,
}) => {
  const [articles, setArticles] = useState<EditorialArticleDto[]>(() => {
    if (typeof window !== 'undefined') {
      const ssr = (window as any).__URPLUG_SSR_EDITORIAL__;
      if ((ssr?.routeType === 'hub' || ssr?.type === 'hub') && Array.isArray(ssr.articles)) {
        return ssr.articles.slice(0, 4);
      }
    }
    return [];
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetchPublicEditorialArticlesApi({ homepage: true, limit: 4 });
      if (cancelled) return;
      if (res.ok && res.data?.articles && res.data.articles.length > 0) {
        setArticles(res.data.articles.slice(0, 4));
        return;
      }
      const fallbackRes = await fetchPublicEditorialArticlesApi({ limit: 3 });
      if (!cancelled && fallbackRes.ok && fallbackRes.data?.articles) {
        setArticles(fallbackRes.data.articles.slice(0, 3));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (articles.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Buyer guides and insights"
      data-testid="home-guides-section"
      className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-4 space-y-4 min-w-0"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#EAE6F0] pt-6">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#716B7B]">
            <BookOpen className="w-3.5 h-3.5 text-[#A981FF]" />
            <span>UrPlug Buyer Intelligence</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[#24212B]">
            Guides &amp; Insights
          </h2>
          <p className="text-xs text-[#716B7B]">
            Practical checklists for inspecting pre-owned phones, laptops, batteries, and regional device models in Nigeria.
          </p>
        </div>

        <a
          href="/resources"
          data-testid="home-browse-all-guides"
          onClick={(e) => {
            e.preventDefault();
            onBrowseAllGuides();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <span>Browse all guides</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </a>
      </div>

      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          articles.length <= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
        } gap-4`}
      >
        {articles.map((article) => (
          <a
            key={article.id}
            href={`/resources/${article.slug}`}
            data-testid={`home-guide-card-${article.slug}`}
            onClick={(e) => {
              e.preventDefault();
              onOpenArticle(article.slug);
            }}
            className="group bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] transition-all overflow-hidden flex flex-col text-left"
          >
            <div className="aspect-[16/10] bg-[#FAF8F4] border-b border-[#EAE6F0]/60 overflow-hidden shrink-0">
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

            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#716B7B]">
                  <span className="font-medium text-[#30102F]">
                    {article.category?.name || 'Buyer Guide'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {article.readingTimeMinutes} min read
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-[#24212B] group-hover:text-[#7E4EF2] transition-colors line-clamp-2 leading-snug">
                  {article.title}
                </h3>
                <p className="text-xs text-[#716B7B] line-clamp-2 leading-relaxed">
                  {article.excerpt}
                </p>
              </div>

              <div className="pt-2 border-t border-[#EAE6F0] flex items-center justify-between text-[11px] text-[#716B7B]">
                <span>{formatGuideDate(article.publishedAt || article.updatedAt)}</span>
                <span className="font-semibold text-[#30102F] inline-flex items-center gap-1">
                  Read guide
                  <ArrowRight className="w-3 h-3 text-[#A981FF]" />
                </span>
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
};

export default HomeGuidesSection;
