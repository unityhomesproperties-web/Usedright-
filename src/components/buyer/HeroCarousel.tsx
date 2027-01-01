import React, { memo, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Category } from '../../types/marketplace';
import {
  getMountedCarouselSlideIndices,
  resolveOptimizedLocalImage,
} from '../../utils/imageOptimization';

interface HeroSlide {
  id: string;
  image: string;
  imageAlt: string;
  ariaLabel: string;
  ctaLabel: string;
  href: string;
  action: 'preorder' | 'ready_stock' | 'buyer_protection';
  backdropClass: string;
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'preorder-sourcing-marketplace',
    image: '/assets/aistudio/BB161958-5E68-4A50-8B78-22220F1FCA58_8d9d8eb6.jpeg',
    imageAlt:
      'Pre-order & Sourcing Marketplace — Source Flagship Tech After Checkout from China, UK, Japan, and USA',
    ariaLabel: 'Explore Pre-Order & Sourcing Marketplace devices',
    ctaLabel: 'Explore Pre-Order Sourcing',
    href: '#explore?availability=preorder',
    action: 'preorder',
    backdropClass:
      'bg-[radial-gradient(circle_at_25%_20%,#EEFCF6_0%,#F1ECFF_52%,#E9E0FF_100%)]',
  },
  {
    id: 'ready-for-delivery-picks',
    image: '/assets/aistudio/C80ABAE1-EC4D-4187-B8D9-06C8D6D99CB6_eece1138.jpeg',
    imageAlt:
      'Ready for Delivery in Nigeria — Verified Stock Ready to Dispatch with upfront condition grades, battery health, and repairs',
    ariaLabel: 'Browse Ready-for-Delivery verified stock in Nigeria',
    ctaLabel: 'Browse Ready-for-Delivery Stock',
    href: '#explore?availability=ready_stock',
    action: 'ready_stock',
    backdropClass:
      'bg-[radial-gradient(circle_at_20%_20%,#EFFDF8_0%,#F4F0FF_52%,#EAE3FE_100%)]',
  },
  {
    id: 'buyer-protection-escrow',
    image: '/assets/aistudio/302A14D1-0FAF-41B6-B597-F8FBDD45ACE4_d4aecfc9.jpeg',
    imageAlt:
      'UrPlug Buyer Protection — Place Your Order & Relax. Your payment is protected from checkout to delivery',
    ariaLabel: 'See how UrPlug payment and buyer protection works',
    ctaLabel: 'See How Payment Protection Works',
    href: '#buyer-protection',
    action: 'buyer_protection',
    backdropClass:
      'bg-[radial-gradient(circle_at_75%_25%,#EFE9FF_0%,#FAF8F4_56%,#E7DCFE_100%)]',
  },
];

interface HeroCarouselProps {
  onExploreDevices?: () => void;
  onSelectCategory?: (category: Category | 'all') => void;
  onSelectDeals?: () => void;
  onShopPreorders?: () => void;
  onSelectReadyStock?: () => void;
  onOpenBuyerProtection?: () => void;
}

const SWIPE_NAV_THRESHOLD_PX = 40;
const DRAG_CLICK_CANCEL_PX = 10;
const AUTO_SLIDE_INTERVAL_MS = 5000;

export const HeroCarousel: React.FC<HeroCarouselProps> = memo(({
  onExploreDevices,
  onSelectCategory,
  onShopPreorders,
  onSelectReadyStock,
  onOpenBuyerProtection,
}) => {
  const slides = HERO_SLIDES;
  const [activeIndex, setActiveIndex] = useState(0);
  const [preloadNextEnabled, setPreloadNextEnabled] = useState(false);
  const [mountedIndices, setMountedIndices] = useState<Set<number>>(() => new Set([0]));
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isDocumentHidden, setIsDocumentHidden] = useState(false);

  const dragStartX = useRef<number | null>(null);
  const dragStartY = useRef<number | null>(null);
  const dragMovedRef = useRef(false);

  // Defer preloading Slide 2 until after initial paint so Slide 1 gets full bandwidth for LCP
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const enablePreload = () => {
      if (!cancelled) setPreloadNextEnabled(true);
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(enablePreload, { timeout: 1500 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(enablePreload, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    setMountedIndices((prev) => {
      const next = getMountedCarouselSlideIndices({
        totalSlides: slides.length,
        activeIndex,
        preloadNext: preloadNextEnabled,
        previouslyMounted: prev,
      });
      if (next.size === prev.size) return prev;
      return next;
    });
  }, [activeIndex, preloadNextEnabled, slides.length]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => setIsDocumentHidden(document.hidden);
    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    if (prefersReducedMotion || isPaused || isDocumentHidden || slides.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, AUTO_SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, isPaused, isDocumentHidden, slides.length, activeIndex]);

  const goToSlide = (nextIdx: number) => {
    const normalized = (nextIdx + slides.length) % slides.length;
    setActiveIndex(normalized);
  };

  const startDrag = (clientX: number, clientY: number) => {
    dragStartX.current = clientX;
    dragStartY.current = clientY;
    dragMovedRef.current = false;
  };

  const moveDrag = (clientX: number, clientY: number) => {
    if (dragStartX.current === null || dragStartY.current === null) return;
    const dx = Math.abs(clientX - dragStartX.current);
    const dy = Math.abs(clientY - dragStartY.current);
    if (dx > DRAG_CLICK_CANCEL_PX && dx > dy) {
      dragMovedRef.current = true;
    }
  };

  const finishDrag = (clientX: number, clientY: number) => {
    if (dragStartX.current === null || dragStartY.current === null) return;
    const dx = clientX - dragStartX.current;
    const dy = clientY - dragStartY.current;
    dragStartX.current = null;
    dragStartY.current = null;

    if (Math.abs(dx) > SWIPE_NAV_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      dragMovedRef.current = true;
      if (dx < 0) goToSlide(activeIndex + 1);
      else goToSlide(activeIndex - 1);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if ((e.target as HTMLElement)?.closest('[data-carousel-control]')) return;
    const touch = e.touches[0];
    if (!touch) return;
    setIsPaused(true);
    startDrag(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    moveDrag(touch.clientX, touch.clientY);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const touch = e.changedTouches[0];
    if (!touch) return;
    finishDrag(touch.clientX, touch.clientY);
    setIsPaused(false);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement)?.closest('[data-carousel-control]')) return;
    if (e.button !== 0) return;
    setIsPaused(true);
    startDrag(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    moveDrag(e.clientX, e.clientY);
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLElement>) => {
    finishDrag(e.clientX, e.clientY);
    setIsPaused(false);
  };

  const handleSlideNavigate = (slide: HeroSlide) => {
    if (slide.action === 'preorder' && onShopPreorders) {
      onShopPreorders();
      return;
    }
    if (slide.action === 'ready_stock' && onSelectReadyStock) {
      onSelectReadyStock();
      return;
    }
    if (slide.action === 'buyer_protection' && onOpenBuyerProtection) {
      onOpenBuyerProtection();
      return;
    }
    if (onExploreDevices) {
      onExploreDevices();
      return;
    }
    onSelectCategory?.('all');
  };

  const activeSlide = slides[activeIndex] || slides[0];

  return (
    <section
      aria-roledescription="carousel"
      aria-label="UrPlug Featured Marketplace Carousel"
      data-testid="hero-product-carousel"
      data-active-index={activeIndex}
      tabIndex={0}
      className="relative w-full overflow-hidden border-b border-[#EAE6F0] bg-[#FAF8F4] select-none touch-pan-y scroll-mt-[120px] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#A981FF]"
      onMouseEnter={() => setIsPaused(true)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        dragStartX.current = null;
        dragStartY.current = null;
        setIsPaused(false);
      }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={() => {
        dragStartX.current = null;
        dragStartY.current = null;
        setIsPaused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          goToSlide(activeIndex + 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goToSlide(activeIndex - 1);
        }
      }}
    >
      <h1 className="sr-only">
        UrPlug — Verified Pre-Owned and Pre-Order Tech Marketplace in Nigeria
      </h1>
      {/* Vertical 3:4 Artwork Stage (zero extra paragraphs over artwork) */}
      <div className="relative w-full overflow-hidden" data-testid="hero-artwork-stage">
        <div
          className={`flex ${
            prefersReducedMotion
              ? ''
              : 'transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]'
          }`}
          style={{ transform: `translateX(-${activeIndex * 100}%)` }}
        >
          {slides.map((slide, idx) => {
            const isActive = idx === activeIndex;
            const shouldMountImage = mountedIndices.has(idx);
            const optimized = resolveOptimizedLocalImage(slide.image);
            return (
              <div
                key={slide.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`Slide ${idx + 1} of ${slides.length}`}
                aria-hidden={!isActive}
                data-testid={`hero-slide-${slide.id}`}
                className={`w-full shrink-0 ${slide.backdropClass}`}
              >
                <div className="w-full aspect-[3/4] sm:aspect-auto sm:h-[490px] md:h-[530px] lg:h-[570px] xl:h-[600px] sm:py-4 sm:px-6 flex items-center justify-center gap-6 lg:gap-10 overflow-hidden">
                  {(() => {
                    const prevSlide = slides[(idx - 1 + slides.length) % slides.length];
                    const prevOpt = resolveOptimizedLocalImage(prevSlide.image);
                    return (
                      <button
                        type="button"
                        tabIndex={isActive ? 0 : -1}
                        aria-label={`Preview previous slide: ${prevSlide.ctaLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          goToSlide(idx - 1);
                        }}
                        className="hidden lg:block w-[270px] xl:w-[300px] shrink-0 aspect-[3/4] rounded-3xl overflow-hidden opacity-45 hover:opacity-80 scale-95 transition-all duration-300 shadow-[0_10px_28px_rgba(36,33,43,0.08)] ring-1 ring-[#24212B]/[0.06] bg-white cursor-pointer"
                      >
                        {shouldMountImage && (
                          <picture className="contents">
                            {prevOpt && (
                              <source type="image/webp" srcSet={prevOpt.webpSrcSet} sizes="300px" />
                            )}
                            <img
                              src={prevSlide.image}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              draggable={false}
                              className="w-full h-full object-cover object-center pointer-events-none select-none"
                            />
                          </picture>
                        )}
                      </button>
                    );
                  })()}
                  <a
                    href={slide.href}
                    tabIndex={isActive ? 0 : -1}
                    aria-label={slide.ariaLabel}
                    data-testid={`hero-link-${slide.id}`}
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onClick={(e) => {
                      if (dragMovedRef.current) {
                        e.preventDefault();
                        dragMovedRef.current = false;
                        return;
                      }
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                        return;
                      }
                      e.preventDefault();
                      handleSlideNavigate(slide);
                    }}
                    className="block w-full h-full sm:w-auto sm:max-w-full sm:aspect-[3/4] shrink-0 sm:rounded-3xl sm:overflow-hidden sm:shadow-[0_14px_40px_rgba(36,33,43,0.12)] sm:ring-1 sm:ring-[#24212B]/[0.08] bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#A981FF] cursor-pointer"
                  >
                    {shouldMountImage ? (
                      <picture className="contents">
                        {optimized && (
                          <source
                            type="image/webp"
                            srcSet={optimized.webpSrcSet}
                            sizes={optimized.defaultSizes || '(max-width: 639px) 100vw, 460px'}
                          />
                        )}
                        <img
                          src={slide.image}
                          alt={slide.imageAlt}
                          width={600}
                          height={800}
                          loading={isActive ? 'eager' : 'lazy'}
                          decoding={idx === 0 && isActive ? 'sync' : 'async'}
                          fetchPriority={idx === 0 && isActive ? 'high' : 'low'}
                          draggable={false}
                          className="w-full h-full object-cover sm:object-contain object-center pointer-events-none select-none"
                        />
                      </picture>
                    ) : (
                      <div
                        aria-hidden="true"
                        className={`w-full h-full ${slide.backdropClass}`}
                      />
                    )}
                  </a>
                  {(() => {
                    const nextSlide = slides[(idx + 1) % slides.length];
                    const nextOpt = resolveOptimizedLocalImage(nextSlide.image);
                    return (
                      <button
                        type="button"
                        tabIndex={isActive ? 0 : -1}
                        aria-label={`Preview next slide: ${nextSlide.ctaLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          goToSlide(idx + 1);
                        }}
                        className="hidden lg:block w-[270px] xl:w-[300px] shrink-0 aspect-[3/4] rounded-3xl overflow-hidden opacity-45 hover:opacity-80 scale-95 transition-all duration-300 shadow-[0_10px_28px_rgba(36,33,43,0.08)] ring-1 ring-[#24212B]/[0.06] bg-white cursor-pointer"
                      >
                        {shouldMountImage && (
                          <picture className="contents">
                            {nextOpt && (
                              <source type="image/webp" srcSet={nextOpt.webpSrcSet} sizes="300px" />
                            )}
                            <img
                              src={nextSlide.image}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              draggable={false}
                              className="w-full h-full object-cover object-center pointer-events-none select-none"
                            />
                          </picture>
                        )}
                      </button>
                    );
                  })()}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Prev/Next Arrow Controls */}
        <button
          type="button"
          data-carousel-control="true"
          aria-label="Previous hero slide"
          data-testid="hero-carousel-prev"
          onClick={(e) => {
            e.stopPropagation();
            goToSlide(activeIndex - 1);
          }}
          className="hidden sm:inline-flex items-center justify-center absolute left-4 lg:left-8 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white border border-[#EAE6F0] text-[#24212B] hover:text-[#7E4EF2] shadow-sm transition-colors z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          data-carousel-control="true"
          aria-label="Next hero slide"
          data-testid="hero-carousel-next"
          onClick={(e) => {
            e.stopPropagation();
            goToSlide(activeIndex + 1);
          }}
          className="hidden sm:inline-flex items-center justify-center absolute right-4 lg:right-8 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white border border-[#EAE6F0] text-[#24212B] hover:text-[#7E4EF2] shadow-sm transition-colors z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        {/* Subtle On-Carousel Lower Edge Controls: Clickable Link Pill + Dots (NO black button below carousel) */}
        <div
          data-carousel-control="true"
          data-testid="hero-overlay-controls"
          className="pointer-events-none absolute inset-x-0 bottom-3 sm:bottom-6 px-3 flex flex-col items-center gap-2 z-10"
        >
          <a
            href={activeSlide.href}
            aria-label={activeSlide.ariaLabel}
            data-testid="hero-active-cta"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              handleSlideNavigate(activeSlide);
            }}
            className="pointer-events-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/95 hover:bg-white border border-[#D0BCFC] hover:border-[#A981FF] text-[#24212B] hover:text-[#6B3DE8] text-[11.5px] sm:text-xs font-semibold whitespace-nowrap shadow-sm backdrop-blur-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF]"
          >
            <span>{activeSlide.ctaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#7E4EF2] shrink-0" aria-hidden="true" />
          </a>

          <div
            className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/90 backdrop-blur-xs border border-[#EAE6F0] shadow-xs"
            role="tablist"
            aria-label="Hero slide selector"
          >
            {slides.map((slide, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Go to slide ${idx + 1} of ${slides.length}`}
                  data-testid={`hero-dot-${idx}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    goToSlide(idx);
                  }}
                  className={`h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A981FF] ${
                    active
                      ? 'w-5 bg-[#A981FF]'
                      : 'w-1.5 bg-[#D0BCFC] hover:bg-[#B796FE]'
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
});

HeroCarousel.displayName = 'HeroCarousel';

export default HeroCarousel;
