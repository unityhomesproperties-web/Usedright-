export interface OptimizedImageSource {
  webpSrcSet: string;
  defaultSizes?: string;
}

const OPTIMIZED_LOCAL_WEBP_MAP: Record<string, OptimizedImageSource> = {
  // Hero carousel artwork (vertical 3:4) — 91–93% smaller than raw 1728×2304 JPEGs
  '/assets/aistudio/BB161958-5E68-4A50-8B78-22220F1FCA58_8d9d8eb6.jpeg': {
    webpSrcSet:
      '/assets/optimized/hero-preorder-600w.webp 600w, /assets/optimized/hero-preorder-960w.webp 960w',
    defaultSizes: '(max-width: 639px) 100vw, 460px',
  },
  '/assets/aistudio/C80ABAE1-EC4D-4187-B8D9-06C8D6D99CB6_eece1138.jpeg': {
    webpSrcSet:
      '/assets/optimized/hero-ready-600w.webp 600w, /assets/optimized/hero-ready-960w.webp 960w',
    defaultSizes: '(max-width: 639px) 100vw, 460px',
  },
  '/assets/aistudio/302A14D1-0FAF-41B6-B597-F8FBDD45ACE4_d4aecfc9.jpeg': {
    webpSrcSet:
      '/assets/optimized/hero-protection-600w.webp 600w, /assets/optimized/hero-protection-960w.webp 960w',
    defaultSizes: '(max-width: 639px) 100vw, 460px',
  },

  // Category & promotional tiles — rendered at ~150–200px wide
  '/assets/aistudio/IMG_2194_9ce02abd.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2194_9ce02abd-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2195_95a91caa.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2195_95a91caa-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2196_33cba3a2.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2196_33cba3a2-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2197_e7dddc99.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2197_e7dddc99-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2198_1d596984.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2198_1d596984-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2199_e785383f.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2199_e785383f-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2200_187e1578.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2200_187e1578-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2201_938a64c3.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2201_938a64c3-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2202_e77b45f7.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2202_e77b45f7-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/aistudio/IMG_2362_fd8ee2e8.jpeg': {
    webpSrcSet: '/assets/optimized/IMG_2362_fd8ee2e8-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/images/latest_deals_bundle_studio_1794735001365.jpg': {
    webpSrcSet: '/assets/optimized/latest_deals_bundle_studio_1794735001365-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/images/accessory_powerbank_studio_1794735001532.jpg': {
    webpSrcSet: '/assets/optimized/accessory_powerbank_studio_1794735001532-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/images/laptop_sleeve_hub_studio_1794735000604.jpg': {
    webpSrcSet: '/assets/optimized/laptop_sleeve_hub_studio_1794735000604-420w.webp 420w',
    defaultSizes: '(max-width: 639px) 45vw, 180px',
  },
  '/assets/images/iphone_16_black.jpg': {
    webpSrcSet: '/assets/optimized/iphone_16_black-800w.webp 800w',
    defaultSizes: '(max-width: 639px) 46vw, 320px',
  },
};

export function resolveOptimizedLocalImage(src?: string): OptimizedImageSource | null {
  if (!src) return null;
  const clean = src.split('?')[0];
  return OPTIMIZED_LOCAL_WEBP_MAP[clean] || null;
}

/**
 * Returns the exact set of slide indices that should have their image mounted in a carousel:
 * - active slide immediately
 * - next likely slide only after idle prefetch is enabled
 * - all previously loaded slides so backward navigation stays instant with zero flicker
 */
export function getMountedCarouselSlideIndices(params: {
  totalSlides: number;
  activeIndex: number;
  preloadNext: boolean;
  previouslyMounted?: ReadonlySet<number>;
}): Set<number> {
  const { totalSlides, activeIndex, preloadNext, previouslyMounted } = params;
  const mounted = new Set<number>(previouslyMounted ? Array.from(previouslyMounted) : []);
  if (totalSlides <= 0) return mounted;
  const safeActive = ((activeIndex % totalSlides) + totalSlides) % totalSlides;
  mounted.add(safeActive);
  if (preloadNext && totalSlides > 1) {
    mounted.add((safeActive + 1) % totalSlides);
  }
  return mounted;
}
