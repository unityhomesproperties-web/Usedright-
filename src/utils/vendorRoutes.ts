import type { VendorNavTab } from '../components/common/Navbar';

export interface ParsedVendorRoute {
  isVendorRoute: boolean;
  tab: VendorNavTab;
  isNewProduct: boolean;
  productId?: string;
  orderId?: string;
  threadId?: string;
  isDetailRoute: boolean;
}

const SLUG_TO_TAB: Record<string, VendorNavTab> = {
  overview: 'overview',
  products: 'products',
  orders: 'orders',
  messages: 'messages',
  tools: 'tools',
  payments: 'holds',
  holds: 'holds',
  warranties: 'warranties',
  activity: 'activity',
  promotions: 'promotions',
  storefront: 'storefront',
  reviews: 'reviews',
  marketing: 'marketing',
  'foreign-use-proof': 'evidence',
  evidence: 'evidence',
  settings: 'settings',
};

const TAB_TO_SLUG: Record<VendorNavTab, string> = {
  overview: 'overview',
  products: 'products',
  orders: 'orders',
  messages: 'messages',
  tools: 'tools',
  holds: 'payments',
  warranties: 'warranties',
  activity: 'activity',
  promotions: 'promotions',
  storefront: 'storefront',
  reviews: 'reviews',
  marketing: 'marketing',
  evidence: 'foreign-use-proof',
  settings: 'settings',
};

const SECONDARY_TOOL_TABS = new Set<VendorNavTab>([
  'holds',
  'warranties',
  'activity',
  'promotions',
  'storefront',
  'reviews',
  'marketing',
  'evidence',
  'settings',
]);

export function parseVendorPathname(pathname: string): ParsedVendorRoute {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean !== '/vendor' && !clean.startsWith('/vendor/')) {
    return {
      isVendorRoute: false,
      tab: 'overview',
      isNewProduct: false,
      isDetailRoute: false,
    };
  }

  const segments = clean.split('/').filter(Boolean); // ['vendor', ...]
  const section = (segments[1] || 'overview').toLowerCase();
  const sub = segments[2] ? decodeURIComponent(segments[2]) : undefined;

  if (section === 'products') {
    if (sub === 'new') {
      return {
        isVendorRoute: true,
        tab: 'products',
        isNewProduct: true,
        isDetailRoute: true,
      };
    }
    if (sub) {
      return {
        isVendorRoute: true,
        tab: 'products',
        isNewProduct: false,
        productId: sub,
        isDetailRoute: true,
      };
    }
    return {
      isVendorRoute: true,
      tab: 'products',
      isNewProduct: false,
      isDetailRoute: false,
    };
  }

  if (section === 'orders') {
    if (sub) {
      return {
        isVendorRoute: true,
        tab: 'orders',
        isNewProduct: false,
        orderId: sub,
        isDetailRoute: true,
      };
    }
    return {
      isVendorRoute: true,
      tab: 'orders',
      isNewProduct: false,
      isDetailRoute: false,
    };
  }

  if (section === 'messages') {
    if (sub) {
      return {
        isVendorRoute: true,
        tab: 'messages',
        isNewProduct: false,
        threadId: sub,
        isDetailRoute: true,
      };
    }
    return {
      isVendorRoute: true,
      tab: 'messages',
      isNewProduct: false,
      isDetailRoute: false,
    };
  }

  const mappedTab = SLUG_TO_TAB[section] || 'overview';
  return {
    isVendorRoute: true,
    tab: mappedTab,
    isNewProduct: false,
    isDetailRoute: SECONDARY_TOOL_TABS.has(mappedTab),
  };
}

export function buildVendorPath(
  tab: VendorNavTab,
  params?: {
    isNewProduct?: boolean;
    productId?: string;
    orderId?: string;
    threadId?: string;
  }
): string {
  if (tab === 'products') {
    if (params?.isNewProduct) return '/vendor/products/new';
    if (params?.productId) return `/vendor/products/${encodeURIComponent(params.productId)}`;
    return '/vendor/products';
  }
  if (tab === 'orders') {
    if (params?.orderId) return `/vendor/orders/${encodeURIComponent(params.orderId)}`;
    return '/vendor/orders';
  }
  if (tab === 'messages') {
    if (params?.threadId) return `/vendor/messages/${encodeURIComponent(params.threadId)}`;
    return '/vendor/messages';
  }
  const slug = TAB_TO_SLUG[tab] || 'overview';
  return `/vendor/${slug}`;
}
