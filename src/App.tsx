import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { ArrowLeft, ShieldCheck, Store } from 'lucide-react';
import {
  AccessoryItem,
  AppNotification,
  CartItem,
  Category,
  CategoryConfig,
  ChatAttachmentRecord,
  CustomerAddress,
  DeliveryConfig,
  DeliveryMethod,
  DeliveryProblemType,
  DemoRole,
  DeviceListing,
  DisputeReason,
  DisputeResolutionType,
  DisputeStatus,
  ForeignUseEvidenceBatch,
  GiftOrderDetails,
  MarketplaceState,
  MessageConversation,
  ModerationRiskLevel,
  Order,
  OrderStatus,
  ParentOrderRecord,
  PaymentHold,
  PolicyDocument,
  ProductVariation,
  RecipientComplaintCategory,
  RecipientComplaintRecord,
  StarterPackDto,
  UserReport,
  VendorSocialLink,
  VendorStorefront,
  WarrantyClaimCategory,
  WarrantyClaimStatus,
} from './types/marketplace';
import {
  createInitialMarketplaceState,
  DEMO_ADMIN_CREDENTIALS,
  DEMO_BUYER,
} from './data/marketplaceCatalog';
import { VENDOR_REGISTRATION_DECLARATIONS } from './data/policiesCatalog';
import {
  addOrMergeCartItem,
  applyCatalogToolbarFilters,
  BUYER_FEE_RATE,
  calculateSellerServiceCharge,
  CatalogToolbarFilters,
  DEFAULT_CATALOG_TOOLBAR_FILTERS,
  filterListings,
  scanMessageForDisallowedContent,
  updateCartItemQuantityWithStockLimit,
} from './utils/marketplace';
import { shouldShowDemoControls } from './utils/homeUiPolicy';
import { shouldHideFooterTrustStack } from './utils/orderStatusUi';
import {
  enrichListingsWithVendorState,
  getListingVendorState,
  inferStateFromLocationText,
  NIGERIAN_COMMERCIAL_HUBS,
  normalizeNigerianState,
} from './utils/nigerianStates';
import {
  adminJoinDisputeAndUpdate,
  adminModerateFlag,
  adminOverrideDeliveryConfirmation,
  adminResolveDispute,
  adminReviewVendorVerification,
  adminSavePolicyVersion,
  adminUpdateDeliveryConfig,
  adminUpdatePlatformFees,
  adminUpdateWarrantyClaim,
  adminUpdateWarrantyConfig,
  advanceInspectionTimer,
  completeOrderSettlement,
  configureAdminSettings,
  confirmPhysicalDeliveryOrReceipt,
  flagOffPlatformAttempt,
  markDeliveryAttemptFailed,
  openDisputeInChat,
  recordVendorAgreementAcceptance,
  reportDeliveryProblemOrReschedule,
  resendDeliveryVerificationCode,
  setOrderAlternativeRecipient,
  simulateDispatch,
  simulatePayment,
  submitRecipientProblemReport,
  submitWarrantyClaim,
  toggleFollowVendor,
  updateListingSafely,
  vendorArrangeDispatch,
  vendorRespondWarrantyClaim,
  verifyDeliveryCodeAndStartInspection,
} from './utils/transactionEngine';
import {
  acceptLegalDocumentApi,
  adminOverrideDeliveryApi,
  adminPublishPolicyApi,
  adminTakeModerationActionApi,
  adminUpdateDeliveryConfigApi,
  adminUpdateFeesApi,
  adminUpdateWarrantyPolicyApi,
  adminVerifyVendorApi,
  AuthSessionResponse,
  AuthUserSessionPayload,
  type CampaignDto,
  confirmOrderReceiptApi,
  createVendorListingApi,
  demoPersonaLoginApi,
  fetchActivePublicCampaignsApi,
  fetchCurrentUserApi,
  fetchLegalDocumentApi,
  fetchMyLegalAcceptancesApi,
  fetchNotificationsApi,
  fetchScopedMarketplaceStateApi,
  fetchStarterPacksApi,
  getAuthSessionToken,
  type LegalDocumentVersionDto,
  logoutApi,
  markAllNotificationsReadApi,
  markDeliveryFailedApi,
  markNotificationReadApi,
  openDisputeApi,
  recordVendorAgreementAcceptApi,
  resendDeliveryPinApi,
  resetServerDemoDatabase,
  resolveAdminDisputeApi,
  respondWarrantyClaimApi,
  sendPersistedChatMessageApi,
  setAlternativeRecipientApi,
  setAuthSessionToken,
  submitGiftRecipientComplaintApi,
  submitVendorDispatchApi,
  submitWarrantyClaimApi,
  syncWishlistApi,
  toggleFollowVendorApi,
  toggleWishlistApi,
  triggerWishlistSweepApi,
  updateAdminDisputeApi,
  updateVendorListingApi,
  updateWishlistPrefsApi,
  acceptOrderEarlyApi,
  reportDeliveryProblemApi,
  updateOrderStatusApi,
  verifyDeliveryOtpApi,
} from './utils/apiClient';
import { buildVendorPath, parseVendorPathname } from './utils/vendorRoutes';
import { useRealtimeEvents } from './hooks/useRealtimeEvents';
import type { DepartmentScope, StaffProfileDto } from './server/governance';
import { Navbar, VendorNavTab } from './components/common/Navbar';
import { Footer } from './components/common/Footer';
import { BuyerHome } from './components/buyer/BuyerHome';
import { CustomiseView } from './components/buyer/CustomiseView';
import { ExploreView } from './components/buyer/ExploreView';
import { ProductDetailsView } from './components/buyer/ProductDetailsView';
import { ProductQuickViewModal } from './components/buyer/ProductQuickViewModal';
import { CatalogFilterBar } from './components/buyer/CatalogFilterBar';
import { LiveSearchOverlay } from './components/buyer/LiveSearchOverlay';
import { CartDrawer } from './components/buyer/CartDrawer';
import { CheckoutModal, CheckoutDraftState } from './components/buyer/CheckoutModal';
import { CustomerProfileView, CustomerSubScreen } from './components/buyer/CustomerProfileView';
import { UnifiedTransactionChat } from './components/chat/UnifiedTransactionChat';
import { OrderDetailView } from './components/orders/OrderDetailView';
import { GiftRecipientPortalView } from './components/orders/GiftRecipientPortalView';
import { VendorsDirectoryView } from './components/vendor/VendorsDirectoryView';
import { PublicVendorStorefront } from './components/vendor/PublicVendorStorefront';
import { SellerDashboard } from './components/seller/SellerDashboard';
import { PendingSellerView } from './components/seller/PendingSellerView';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { AuthModal } from './components/auth/AuthModal';
import { HowItWorksModal } from './components/common/HowItWorksModal';
import { BuyerProtectionModal } from './components/common/BuyerProtectionModal';
import { InspectionEducationModal } from './components/common/InspectionEducationModal';
import { PolicyCentreModal } from './components/policy/PolicyCentreModal';
import { DemoControlsBar } from './components/common/DemoControlsBar';
import { WishlistModal } from './components/buyer/WishlistModal';
import { LegalMarkdownViewer } from './components/legal/LegalMarkdownViewer';
import { ResourcesHubView } from './components/editorial/ResourcesHubView';
import { ArticleDetailView } from './components/editorial/ArticleDetailView';

const STORAGE_STATE_KEY = 'usedright_marketplace_state_v2';
const STORAGE_SAVED_KEY = 'usedright_saved_items_v2';
const STORAGE_BUYER_PROFILE_KEY = 'usedright_buyer_profile_v1';
const STORAGE_ADDRESSES_KEY = 'usedright_saved_addresses_v1';

const DEFAULT_SAVED_ADDRESSES: CustomerAddress[] = [
  {
    id: 'addr-default-1',
    label: 'Home (Lekki Phase 1)',
    fullName: DEMO_BUYER.name,
    phone: DEMO_BUYER.phone,
    street: '14 Admiralty Way, Lekki Phase 1',
    city: 'Lagos Island',
    state: 'Lagos State',
    landmark: 'Opposite Admiralty Mall',
    isDefault: true,
  },
];

function loadInitialState(): MarketplaceState {
  const seed = createInitialMarketplaceState();
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MarketplaceState;
      if (parsed && parsed.platformConfig && Array.isArray(parsed.listings)) {
        // Sanitize categories: remove 'other_tech', rename 'computer_accessories' -> 'Laptop Accessories'
        const sanitizedCategories = (parsed.platformConfig.categories || [])
          .filter((c) => (c.id as string) !== 'other_tech')
          .map((c) =>
            c.id === 'computer_accessories'
              ? {
                  ...c,
                  label: 'Laptop Accessories',
                  shortLabel: 'Laptop Gear',
                  description: 'Padded laptop sleeves, USB-C laptop chargers & laptop bags',
                }
              : c
          );

        // Remove retired router/monitor listings and merge any newly added rich catalog items
        const retiredIds = new Set(['dev-other-tplink-ax55', 'dev-pcgear-dell-27']);
        const seedById = new Map(seed.listings.map((item) => [item.id, item]));
        const existingClean = parsed.listings
          .filter((l) => !retiredIds.has(l.id))
          .map((l) => {
            const seedMatch = seedById.get(l.id);
            const mergedReport =
              seedMatch &&
              l.conditionReport &&
              'simFunctionality' in l.conditionReport &&
              'simFunctionality' in seedMatch.conditionReport &&
              !(l.conditionReport as any).touchscreen
                ? {
                    ...l.conditionReport,
                    touchscreen: (seedMatch.conditionReport as any).touchscreen,
                  }
                : l.conditionReport;
            return {
              ...l,
              title: seedMatch ? seedMatch.title : l.title,
              cosmeticDescription: seedMatch?.cosmeticDescription ?? l.cosmeticDescription,
              conditionReport: mergedReport,
              originEvidenceReviewed:
                l.originEvidenceReviewed ??
                seedMatch?.originEvidenceReviewed ??
                (l.foreignUsedStatus === 'Verified Foreign-Used'),
              functionalTestStatus: l.functionalTestStatus ?? seedMatch?.functionalTestStatus,
              bundleItems:
                seedMatch?.bundleItems &&
                (seedMatch.bundleItems.length > (l.bundleItems?.length ?? 0) ||
                  seedMatch.bundleItems.some((bi) => Boolean(bi.specs)))
                  ? seedMatch.bundleItems
                  : l.bundleItems,
              allowSoldOutSelection: l.allowSoldOutSelection ?? seedMatch?.allowSoldOutSelection,
              variations:
                seedMatch?.id === 'ur-demo-iphone-16' && seedMatch.variations
                  ? seedMatch.variations
                  : l.variations,
              promoBadge: seedMatch?.promoBadge || l.promoBadge,
              isBodyReplaced: l.isBodyReplaced ?? seedMatch?.isBodyReplaced,
              replacedBodySpec: l.replacedBodySpec ?? seedMatch?.replacedBodySpec,
            };
          });
        const existingIds = new Set(existingClean.map((l) => l.id));
        const missingNewCatalog = seed.listings.filter(
          (l) =>
            (l.id.startsWith('ur-') ||
              l.id === 'dev-phone-ip15-promax' ||
              l.id === 'dev-custom-ipxr-17pro' ||
              l.id === 'dev-laptop-bag-tomtoc') &&
            !existingIds.has(l.id)
        );

        // Merge any newly seeded sample orders, holds, and conversations if missing from older localStorage
        const existingOrderIds = new Set((parsed.orders || []).map((o) => o.id));
        const missingOrders = seed.orders.filter((o) => !existingOrderIds.has(o.id));
        const existingHoldIds = new Set((parsed.paymentHolds || []).map((h) => h.id));
        const missingHolds = seed.paymentHolds.filter((h) => !existingHoldIds.has(h.id));
        const existingConvIds = new Set((parsed.conversations || []).map((c) => c.id));
        const missingConvs = seed.conversations.filter((c) => !existingConvIds.has(c.id));

        // Hydrate vendor states, permanent IDs, social links & merge newly seeded catalog vendors
        const seedVendorById = new Map(seed.vendors.map((v) => [v.id, v]));
        const hydratedVendors: VendorStorefront[] = (parsed.vendors || seed.vendors).map((v) => {
          const seedVendor = seedVendorById.get(v.id);
          return {
            ...v,
            vendorNumber: v.vendorNumber || seedVendor?.vendorNumber || v.id,
            state:
              v.state ||
              seedVendor?.state ||
              inferStateFromLocationText(v.location),
            socialVerificationStatus:
              v.socialVerificationStatus || seedVendor?.socialVerificationStatus,
            identityVerificationStatus:
              v.identityVerificationStatus || seedVendor?.identityVerificationStatus,
            followerCount: v.followerCount ?? seedVendor?.followerCount,
            isSuspended: v.isSuspended ?? seedVendor?.isSuspended,
          };
        });
        const existingVendorIds = new Set(hydratedVendors.map((v) => v.id));
        const missingVendors = seed.vendors.filter((v) => !existingVendorIds.has(v.id));
        const mergedVendors = [...hydratedVendors, ...missingVendors];

        // Hydrate policies & merge any missing seeded documents
        const existingPolicies = parsed.policies || [];
        const existingPolicySlugs = new Set(existingPolicies.map((p) => p.slug));
        const missingPolicies = (seed.policies || []).filter((p) => !existingPolicySlugs.has(p.slug));
        const mergedPolicies =
          existingPolicies.length > 0
            ? [...existingPolicies, ...missingPolicies]
            : seed.policies || [];

        // Hydrate order fields (6-digit Delivery PIN & 3-Month Warranty) for seeded orders
        const seedOrderById = new Map(seed.orders.map((o) => [o.id, o]));
        const hydratedExistingOrders = (parsed.orders || []).map((o) => {
          const sOrd = seedOrderById.get(o.id);
          return {
            ...o,
            deliveryVerificationCode:
              o.deliveryVerificationCode || sOrd?.deliveryVerificationCode,
            deliveryCodeGeneratedAt:
              o.deliveryCodeGeneratedAt || sOrd?.deliveryCodeGeneratedAt,
            deliveryCodeExpiresAt:
              o.deliveryCodeExpiresAt || sOrd?.deliveryCodeExpiresAt,
            dispatchDetails: o.dispatchDetails || sOrd?.dispatchDetails,
            warranty: o.warranty || sOrd?.warranty,
            isGift: o.isGift ?? sOrd?.isGift,
            giftDetails: o.giftDetails || sOrd?.giftDetails,
            payerInfo: o.payerInfo || sOrd?.payerInfo,
            refundTargetSummary: o.refundTargetSummary || sOrd?.refundTargetSummary,
          };
        });

        // Merge any newly seeded RecipientComplaints and Notifications
        const existingComplaintIds = new Set((parsed.recipientComplaints || []).map((c) => c.id));
        const missingComplaints = (seed.recipientComplaints || []).filter(
          (c) => !existingComplaintIds.has(c.id)
        );
        const existingNotifIds = new Set((parsed.notifications || []).map((n) => n.id));
        const missingNotifs = (seed.notifications || []).filter((n) => !existingNotifIds.has(n.id));

        return {
          ...parsed,
          platformConfig: {
            ...parsed.platformConfig,
            categories:
              sanitizedCategories.length > 0
                ? sanitizedCategories
                : seed.platformConfig.categories,
          },
          feeConfig: parsed.feeConfig || seed.feeConfig,
          feeAuditLog: parsed.feeAuditLog || seed.feeAuditLog || [],
          deliveryConfig: parsed.deliveryConfig || seed.deliveryConfig,
          warrantyConfig: parsed.warrantyConfig || seed.warrantyConfig,
          warrantyClaims: parsed.warrantyClaims || seed.warrantyClaims || [],
          moderationFlags: parsed.moderationFlags || seed.moderationFlags || [],
          restrictedMessagingUserIds:
            parsed.restrictedMessagingUserIds || seed.restrictedMessagingUserIds || [],
          followedVendorIds: parsed.followedVendorIds || seed.followedVendorIds || [],
          nextVendorSeq: parsed.nextVendorSeq || seed.nextVendorSeq || 10,
          policies: mergedPolicies,
          vendorAcceptances: parsed.vendorAcceptances || seed.vendorAcceptances || [],
          parentOrders: parsed.parentOrders || seed.parentOrders || [],
          recipientComplaints: [...(parsed.recipientComplaints || []), ...missingComplaints],
          notifications: [...missingNotifs, ...(parsed.notifications || [])],
          vendors: mergedVendors,
          pendingSellerState: {
            ...seed.pendingSellerState,
            ...parsed.pendingSellerState,
            vendorNumber:
              parsed.pendingSellerState?.vendorNumber ||
              seed.pendingSellerState.vendorNumber,
            socialLinks:
              parsed.pendingSellerState?.socialLinks ||
              seed.pendingSellerState.socialLinks,
            socialVerificationStatus:
              parsed.pendingSellerState?.socialVerificationStatus ||
              seed.pendingSellerState.socialVerificationStatus,
            state:
              parsed.pendingSellerState?.state ||
              seed.pendingSellerState.state ||
              'Lagos State',
          },
          listings: [...missingNewCatalog, ...existingClean],
          orders: [...missingOrders, ...hydratedExistingOrders],
          paymentHolds: [...missingHolds, ...(parsed.paymentHolds || [])],
          conversations: [...missingConvs, ...(parsed.conversations || [])],
          reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
        };
      }
    }
  } catch {
    // fallback to clean seed
  }
  return {
    ...seed,
    reviews: seed.reviews || [],
  };
}

function parseUrlRouteParams(): {
  giftOrder?: { orderId: string; rtok?: string };
} {
  if (typeof window === 'undefined') return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const giftOrderId = params.get('gift_order')?.trim();
    if (giftOrderId) {
      return {
        giftOrder: {
          orderId: giftOrderId,
          rtok: params.get('rtok')?.trim() || undefined,
        },
      };
    }
  } catch {
    // ignore malformed URL params
  }
  return {};
}

function parseResourcesPathname(pathname: string): {
  isResourcesRoute: boolean;
  categorySlug: string | null;
  articleSlug: string | null;
} {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/resources') {
    return { isResourcesRoute: true, categorySlug: null, articleSlug: null };
  }
  if (clean.startsWith('/resources/category/')) {
    const slug = decodeURIComponent(clean.slice('/resources/category/'.length)).trim() || null;
    return { isResourcesRoute: true, categorySlug: slug, articleSlug: null };
  }
  if (clean.startsWith('/resources/')) {
    const slug = decodeURIComponent(clean.slice('/resources/'.length)).trim() || null;
    return { isResourcesRoute: true, categorySlug: null, articleSlug: slug };
  }
  return { isResourcesRoute: false, categorySlug: null, articleSlug: null };
}

function parseDemoListingPathname(pathname: string): string | null {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/demo/iphone-16') return 'ur-demo-iphone-16';
  return null;
}

export default function App() {
  const initialRouteParams = useMemo(() => parseUrlRouteParams(), []);
  const initialDemoListingId = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseDemoListingPathname(window.location.pathname)
        : null,
    []
  );
  const initialVendorRoute = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseVendorPathname(window.location.pathname)
        : parseVendorPathname('/'),
    []
  );
  const initialResourcesRoute = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseResourcesPathname(window.location.pathname)
        : parseResourcesPathname('/'),
    []
  );
  const [state, setState] = useState<MarketplaceState>(() => loadInitialState());
  const [role, setRole] = useState<DemoRole>('visitor');
  const [authSession, setAuthSession] = useState<{
    user: AuthUserSessionPayload;
    staffProfile: StaffProfileDto | null;
    accessibleDepartments: DepartmentScope[];
  } | null>(null);
  const [buyerProfile, setBuyerProfile] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_BUYER_PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          id: parsed.id || DEMO_BUYER.id,
          name: parsed.name || DEMO_BUYER.name,
          email: parsed.email || DEMO_BUYER.email,
          phone: parsed.phone || DEMO_BUYER.phone,
          state: parsed.state || 'Lagos State',
        };
      }
    } catch {
      // fallback to default buyer profile
    }
    return {
      id: DEMO_BUYER.id,
      name: DEMO_BUYER.name,
      email: DEMO_BUYER.email,
      phone: DEMO_BUYER.phone,
      state: 'Lagos State',
    };
  });

  // Navigation & Sub-views + Universal Back History + Token-Scoped Public Views
  const initialViewName = initialRouteParams.giftOrder
    ? 'gift_recipient_portal'
    : initialDemoListingId
      ? 'product_details'
      : initialResourcesRoute.articleSlug
        ? 'resource_article'
        : initialResourcesRoute.isResourcesRoute
          ? 'resources'
          : 'home';
  const [activeView, setActiveView] = useState<string>(initialViewName);
  const [activeResourceCategorySlug, setActiveResourceCategorySlug] = useState<string | null>(
    initialResourcesRoute.categorySlug
  );
  const [activeResourceArticleSlug, setActiveResourceArticleSlug] = useState<string | null>(
    initialResourcesRoute.articleSlug
  );
  const [viewHistory, setViewHistory] = useState<string[]>([]);
  const activeViewRef = useRef<string>(initialViewName);
  activeViewRef.current = activeView;
  const [activeGiftPortal, setActiveGiftPortal] = useState<{
    orderId: string;
    rtok?: string;
  } | null>(initialRouteParams.giftOrder || null);

  const [pendingVendorRoute, setPendingVendorRoute] = useState<string | null>(() =>
    initialVendorRoute.isVendorRoute && typeof window !== 'undefined'
      ? window.location.pathname
      : null
  );
  const [vendorTab, setVendorTab] = useState<VendorNavTab>(
    initialVendorRoute.isVendorRoute ? initialVendorRoute.tab : 'overview'
  );
  const [isNewVendorProduct, setIsNewVendorProduct] = useState<boolean>(
    initialVendorRoute.isVendorRoute ? initialVendorRoute.isNewProduct : false
  );
  const [selectedVendorProductId, setSelectedVendorProductId] = useState<string | null>(
    initialVendorRoute.isVendorRoute && initialVendorRoute.productId
      ? initialVendorRoute.productId
      : null
  );
  const [customerSubScreen, setCustomerSubScreen] = useState<CustomerSubScreen>('overview');
  const [selectedListingId, setSelectedListingId] = useState<string | null>(initialDemoListingId);
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    initialVendorRoute.isVendorRoute && initialVendorRoute.orderId
      ? initialVendorRoute.orderId
      : null
  );
  const [selectedConversationId, setSelectedConversationId] = useState<string | undefined>(
    initialVendorRoute.isVendorRoute && initialVendorRoute.threadId
      ? initialVendorRoute.threadId
      : undefined
  );
  const [openDisputeInChatFlag, setOpenDisputeInChatFlag] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchOverlayOpen, setIsSearchOverlayOpen] = useState<boolean>(false);
  const [catalogFilters, setCatalogFilters] = useState<CatalogToolbarFilters>(
    DEFAULT_CATALOG_TOOLBAR_FILTERS
  );
  const [browseReturnState, setBrowseReturnState] = useState<{
    view: string;
    scrollY: number;
  }>({ view: 'home', scrollY: 0 });

  // Cart & Checkout
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);
  const [undoRemovedItem, setUndoRemovedItem] = useState<CartItem | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [directCheckout, setDirectCheckout] = useState<{
    listing: DeviceListing | null;
    accessories: AccessoryItem[];
    variation: ProductVariation | null;
    unitId?: string | null;
  }>({ listing: null, accessories: [], variation: null, unitId: null });
  const [checkoutDraft, setCheckoutDraft] = useState<CheckoutDraftState>({
    deliveryMethod: 'usedright_delivery',
    fullName: DEMO_BUYER.name,
    phone: '',
    street: '14 Admiralty Way, Lekki Phase 1',
    city: 'Lagos Island',
    stateName: 'Lagos State',
  });
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ADDRESSES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return DEFAULT_SAVED_ADDRESSES;
  });

  // Saved Items
  const [savedItemIds, setSavedItemIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SAVED_KEY);
      return raw ? JSON.parse(raw) : ['dev-phone-ip13-demo'];
    } catch {
      return ['dev-phone-ip13-demo'];
    }
  });
  const savedItemIdsRef = useRef<string[]>(savedItemIds);
  useEffect(() => {
    savedItemIdsRef.current = savedItemIds;
  }, [savedItemIds]);

  // Modals & Auth Gating
  const [wishlistModalOpen, setWishlistModalOpen] = useState(false);
  const [quickViewListing, setQuickViewListing] = useState<DeviceListing | null>(null);
  const [quickViewSource, setQuickViewSource] = useState<string>('marketplace');
  const quickViewTriggerRef = useRef<HTMLElement | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [authNavTab, setAuthNavTab] = useState<'profile' | 'orders'>('profile');
  const [authContextMessage, setAuthContextMessage] = useState<string | undefined>(undefined);
  const [pendingAuthAction, setPendingAuthAction] = useState<((nextRole: DemoRole) => void) | null>(
    null
  );
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [protectionModalOpen, setProtectionModalOpen] = useState(false);
  const [inspectionGuideOpen, setInspectionGuideOpen] = useState(false);
  const [inspectionGuideDefaultTab, setInspectionGuideDefaultTab] = useState<string>('phones');
  const openInspectionGuide = (category?: string) => {
    setInspectionGuideDefaultTab(category || 'phones');
    setInspectionGuideOpen(true);
  };
  const [policyModalSlug, setPolicyModalSlug] = useState<string | null>(null);
  const [activeCampaigns, setActiveCampaigns] = useState<CampaignDto[]>([]);
  const [starterPacks, setStarterPacks] = useState<StarterPackDto[]>([]);
  const [pendingReacceptance, setPendingReacceptance] = useState<{
    documentId: string;
    slug: string;
    title: string;
    publishedVersionId: string;
    publishedVersionNumber: string;
    effectiveDateLabel: string;
    version: LegalDocumentVersionDto | null;
  } | null>(null);
  const [acceptingLegalDoc, setAcceptingLegalDoc] = useState(false);

  const refreshStateFromServer = useCallback(async () => {
    const hadToken = Boolean(getAuthSessionToken());
    const [res, campaignsRes, spRes, meRes] = await Promise.all([
      fetchScopedMarketplaceStateApi(),
      fetchActivePublicCampaignsApi(),
      fetchStarterPacksApi(),
      fetchCurrentUserApi(!hadToken),
    ]);
    if (campaignsRes.ok && campaignsRes.data?.campaigns) {
      setActiveCampaigns(campaignsRes.data.campaigns);
    }
    if (spRes.ok && spRes.data?.starterPacks) {
      setStarterPacks(spRes.data.starterPacks);
    }
    let hasSession = hadToken;
    if (meRes && meRes.ok && meRes.data?.user) {
      hasSession = true;
      if (meRes.data.token && !getAuthSessionToken()) {
        setAuthSessionToken(meRes.data.token);
      }
      const freshUser = meRes.data.user;
      setAuthSession({
        user: freshUser,
        staffProfile: meRes.data.staffProfile || null,
        accessibleDepartments: meRes.data.accessibleDepartments || [],
      });
      if (!hadToken) {
        const mappedRole: DemoRole =
          freshUser.role === 'customer' || freshUser.role === 'buyer'
            ? 'buyer'
            : (freshUser.role as DemoRole);
        setRole(mappedRole);
      }
      if (freshUser.role === 'buyer' || freshUser.role === 'customer') {
        setBuyerProfile((prev) => ({
          ...prev,
          id: freshUser.uid || prev.id,
          name: freshUser.name || prev.name,
          email: freshUser.email || prev.email,
          phone: freshUser.phone || prev.phone,
          state: freshUser.state || prev.state,
        }));
      }
    }
    if (!res.ok || !res.data) return;
    const serverState = res.data;
    setState((prev) => ({
      ...prev,
      listings:
        serverState.listings && serverState.listings.length > 0
          ? serverState.listings
          : prev.listings,
      vendors:
        serverState.vendors && serverState.vendors.length > 0
          ? serverState.vendors
          : prev.vendors,
      policies:
        serverState.policies && serverState.policies.length > 0
          ? serverState.policies
          : prev.policies,
      platformConfig: serverState.platformConfig || prev.platformConfig,
      feeConfig: serverState.feeConfig || prev.feeConfig,
      deliveryConfig: serverState.deliveryConfig || prev.deliveryConfig,
      warrantyConfig: serverState.warrantyConfig || prev.warrantyConfig,
      ninThresholdConfig: serverState.ninThresholdConfig || prev.ninThresholdConfig,
      feeAuditLog: serverState.feeAuditLog || prev.feeAuditLog,
      followedVendorIds: hasSession
        ? serverState.followedVendorIds || []
        : prev.followedVendorIds,
      parentOrders: hasSession ? serverState.parentOrders || [] : [],
      orders: hasSession ? serverState.orders || [] : [],
      paymentHolds: hasSession ? serverState.paymentHolds || [] : [],
      conversations: hasSession ? serverState.conversations || [] : [],
      disputes: hasSession ? serverState.disputes || [] : [],
      warrantyClaims: hasSession ? serverState.warrantyClaims || [] : [],
      moderationFlags: hasSession ? serverState.moderationFlags || [] : [],
      recipientComplaints: hasSession ? serverState.recipientComplaints || [] : [],
      notifications: hasSession ? serverState.notifications || [] : [],
      wishlistItems: hasSession ? serverState.wishlistItems || [] : [],
      listingWishlistCounts: hasSession ? serverState.listingWishlistCounts || {} : {},
      reports: hasSession ? serverState.reports || [] : [],
      blocks: hasSession ? serverState.blocks || [] : [],
      auditLog: hasSession ? serverState.auditLog || [] : [],
    }));
    if (hasSession && Array.isArray(serverState.wishlistItems)) {
      setSavedItemIds(serverState.wishlistItems.map((w: { listingId: string }) => w.listingId));
    }
  }, []);

  useEffect(() => {
    void refreshStateFromServer();
  }, [refreshStateFromServer]);

  const promptedDirectVendorRef = useRef(false);
  useEffect(() => {
    if (
      !promptedDirectVendorRef.current &&
      initialVendorRoute.isVendorRoute &&
      role === 'visitor' &&
      !initialRouteParams.giftOrder
    ) {
      promptedDirectVendorRef.current = true;
      setAuthModalMode('login');
      setAuthContextMessage('Sign in with your approved vendor account to continue to your Vendor Workspace.');
      setAuthModalOpen(true);
    }
  }, [initialVendorRoute.isVendorRoute, initialRouteParams.giftOrder, role]);

  const realtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeWsToken = role === 'visitor' ? null : getAuthSessionToken();
  useRealtimeEvents(activeWsToken, (event) => {
    if (event.type === 'connected') return;
    if (realtimeRefreshTimerRef.current) clearTimeout(realtimeRefreshTimerRef.current);
    realtimeRefreshTimerRef.current = setTimeout(() => {
      void refreshStateFromServer();
    }, 350);
  });

  // Persist authoritative MarketplaceState & saved IDs
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota limits
    }
  }, [state]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(savedItemIds));
    } catch {
      // ignore
    }
  }, [savedItemIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BUYER_PROFILE_KEY, JSON.stringify(buyerProfile));
    } catch {
      // ignore
    }
  }, [buyerProfile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ADDRESSES_KEY, JSON.stringify(savedAddresses));
    } catch {
      // ignore
    }
  }, [savedAddresses]);

  const pushVendorHistoryPath = useCallback(
    (
      tab: VendorNavTab,
      params?: {
        isNewProduct?: boolean;
        productId?: string;
        orderId?: string;
        threadId?: string;
      },
      replace = false
    ) => {
      if (typeof window === 'undefined' || !window.history) return;
      const targetPath = buildVendorPath(tab, params);
      if (window.location.pathname === targetPath && !replace) return;
      try {
        const statePayload = {
          view: params?.orderId ? 'order_details' : 'seller_dashboard',
          vendorPath: targetPath,
        };
        if (replace && window.history.replaceState) {
          window.history.replaceState(statePayload, '', targetPath);
        } else if (window.history.pushState) {
          window.history.pushState(statePayload, '', targetPath);
        }
      } catch {
        // ignore sandboxed history restrictions
      }
    },
    []
  );

  const commitViewTransition = useCallback((nextView: string, pushBrowser = true) => {
    const prevView = activeViewRef.current;
    if (prevView && prevView !== nextView) {
      setViewHistory((hist) => [...hist.slice(-19), prevView]);
      if (pushBrowser && typeof window !== 'undefined' && window.history?.pushState) {
        try {
          if (nextView === 'seller_dashboard') {
            const vendorUrl = buildVendorPath('overview');
            window.history.pushState({ view: nextView, vendorPath: vendorUrl }, '', vendorUrl);
          } else if (nextView !== 'resources' && nextView !== 'resource_article') {
            const targetUrl = nextView === 'home' ? '/' : `/#${nextView}`;
            window.history.pushState({ view: nextView }, '', targetUrl);
          }
        } catch {
          // ignore sandboxed history restrictions
        }
      }
    }
    setActiveView(nextView);
  }, []);

  const handleUniversalBack = useCallback(() => {
    setViewHistory((hist) => {
      if (hist.length === 0) {
        setActiveView('home');
        if (
          typeof window !== 'undefined' &&
          window.history?.pushState &&
          (window.location.pathname.startsWith('/vendor') ||
            window.location.pathname.startsWith('/resources'))
        ) {
          try {
            window.history.pushState({ view: 'home' }, '', '/');
          } catch {
            // ignore
          }
        }
        return [];
      }
      const prev = hist[hist.length - 1];
      setActiveView(prev || 'home');
      if (
        typeof window !== 'undefined' &&
        window.history?.pushState &&
        prev !== 'seller_dashboard' &&
        (window.location.pathname.startsWith('/vendor') ||
          window.location.pathname.startsWith('/resources'))
      ) {
        try {
          window.history.pushState({ view: prev || 'home' }, '', prev === 'home' ? '/' : `/#${prev}`);
        } catch {
          // ignore
        }
      }
      return hist.slice(0, -1);
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = (ev: PopStateEvent) => {
      const parsedDemoId = parseDemoListingPathname(window.location.pathname);
      if (parsedDemoId) {
        setSelectedListingId(parsedDemoId);
        setActiveView('product_details');
        return;
      }
      const parsedResources = parseResourcesPathname(window.location.pathname);
      if (parsedResources.isResourcesRoute) {
        setActiveResourceCategorySlug(parsedResources.categorySlug);
        setActiveResourceArticleSlug(parsedResources.articleSlug);
        setActiveView(parsedResources.articleSlug ? 'resource_article' : 'resources');
        return;
      }
      const parsedVendor = parseVendorPathname(window.location.pathname);
      if (parsedVendor.isVendorRoute) {
        setVendorTab(parsedVendor.tab);
        setIsNewVendorProduct(parsedVendor.isNewProduct);
        setSelectedVendorProductId(parsedVendor.productId || null);
        if (parsedVendor.threadId) {
          setSelectedConversationId(parsedVendor.threadId);
        }
        if (role === 'visitor') {
          setPendingVendorRoute(window.location.pathname);
          setActiveView('home');
          return;
        }
        if (parsedVendor.orderId) {
          setSelectedOrderId(parsedVendor.orderId);
          setActiveView('order_details');
        } else {
          setActiveView('seller_dashboard');
        }
        return;
      }
      setIsNewVendorProduct(false);
      setSelectedVendorProductId(null);
      const target = (ev.state && typeof ev.state.view === 'string' && ev.state.view) || null;
      if (target) {
        setActiveView(target);
      } else {
        handleUniversalBack();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [handleUniversalBack, role]);

  // Live 1-second timer advancing active post-delivery inspection countdowns
  useEffect(() => {
    const interval = setInterval(() => {
      setState((prev) => {
        const tickingOrders = prev.orders.filter(
          (o) =>
            !o.disputePaused &&
            (o.fulfillmentStatus === 'Delivered' ||
              o.fulfillmentStatus === 'Buyer inspection' ||
              o.fulfillmentStatus === 'Delivered_In_Inspection') &&
            (o.inspectionRemainingSeconds ?? o.inspectionSecondsRemaining ?? 0) > 0
        );
        if (tickingOrders.length === 0) return prev;
        let next = prev;
        for (const ord of tickingOrders) {
          next = advanceInspectionTimer(next, ord.id, 1);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const activeCategories = useMemo(
    () =>
      state.platformConfig.categories
        .filter((c) => c.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [state.platformConfig.categories]
  );

  const primaryVendor = useMemo(() => {
    const u = authSession?.user;
    if (u) {
      if (u.uid === 'vendor-prime-uid' || u.email === 'vendor@usedright.demo') {
        const prime = state.vendors.find((v) => v.id === 'vendor-1');
        if (prime) return prime;
      }
      if (u.uid === 'vendor-pending-uid' || u.email === 'pending@usedright.demo') {
        const pending = state.vendors.find(
          (v) => v.id === 'vendor-pending' || v.id === 'vendor-nordic'
        );
        if (pending) return pending;
      }
      const owned = state.vendors.find(
        (v) =>
          (v as VendorStorefront & { ownerUid?: string }).ownerUid === u.uid ||
          v.id === u.uid
      );
      if (owned) return owned;
    }
    return state.vendors.find((v) => v.id === 'vendor-1') || state.vendors[0];
  }, [authSession, state.vendors]);

  const openAuthPrompt = useCallback(
    (
      mode: 'login' | 'register' = 'login',
      contextMessage?: string,
      afterLogin?: (nextRole: DemoRole) => void,
      navTab: 'profile' | 'orders' = 'profile'
    ) => {
      setAuthModalMode(mode);
      setAuthContextMessage(contextMessage);
      setPendingAuthAction(() => afterLogin || null);
      setAuthNavTab(navTab);
      setAuthModalOpen(true);
    },
    []
  );

  const handleAuthSessionEstablished = useCallback(
    (session: AuthSessionResponse) => {
      setAuthSessionToken(session.token);
      setAuthSession({
        user: session.user,
        staffProfile: session.staffProfile,
        accessibleDepartments: session.accessibleDepartments || [],
      });
      const isBuyerSession =
        session.user.role === 'buyer' || session.user.role === 'customer';
      if (isBuyerSession) {
        setBuyerProfile((prev) => ({
          ...prev,
          id: session.user.uid || prev.id,
          email: session.user.email || prev.email,
          name: session.user.name || prev.name,
          phone: session.user.phone || prev.phone,
          state: session.user.state || prev.state,
        }));
      }
      void (async () => {
        if (isBuyerSession && savedItemIdsRef.current.length > 0) {
          await syncWishlistApi(savedItemIdsRef.current);
        }
        await refreshStateFromServer();
        if (!session.user.email?.endsWith('.demo') && session.user.role !== 'admin') {
          const legalRes = await fetchMyLegalAcceptancesApi();
          if (
            legalRes.ok &&
            legalRes.data?.pendingReacceptances &&
            legalRes.data.pendingReacceptances.length > 0
          ) {
            const first = legalRes.data.pendingReacceptances[0];
            const docRes = await fetchLegalDocumentApi(first.slug);
            setPendingReacceptance({
              documentId: first.documentId,
              slug: first.slug,
              title: first.title,
              publishedVersionId: first.publishedVersionId,
              publishedVersionNumber: first.publishedVersionNumber,
              effectiveDateLabel: first.effectiveDateLabel,
              version: docRes.ok && docRes.data?.activeVersion ? docRes.data.activeVersion : null,
            });
          } else {
            setPendingReacceptance(null);
          }
        } else {
          setPendingReacceptance(null);
        }
      })();
    },
    [refreshStateFromServer]
  );

  const handleLoginSuccess = (
    nextRole: DemoRole,
    userEmail?: string,
    userName?: string,
    userState?: string
  ) => {
    setRole(nextRole);
    const normalizedUserState =
      userState && userState !== 'all' ? normalizeNigerianState(userState) : undefined;
    if (nextRole === 'buyer' && (userEmail || userName || normalizedUserState)) {
      setBuyerProfile((prev) => ({
        ...prev,
        email: userEmail || prev.email,
        name: userName || prev.name,
        state: normalizedUserState || prev.state,
      }));
      if (normalizedUserState) {
        setCheckoutDraft((prev) => ({ ...prev, stateName: normalizedUserState }));
      }
    }
    if (nextRole === 'seller_pending' && (userName || normalizedUserState)) {
      setState((prev) => ({
        ...prev,
        pendingSellerState: {
          ...prev.pendingSellerState,
          businessName: userName || prev.pendingSellerState.businessName,
          state: normalizedUserState || prev.pendingSellerState.state || 'Lagos State',
        },
      }));
    }
    setAuthModalOpen(false);
    setAuthContextMessage(undefined);

    if (pendingAuthAction) {
      const action = pendingAuthAction;
      setPendingAuthAction(null);
      action(nextRole);
      return;
    }

    if (nextRole === 'admin') {
      setPendingVendorRoute(null);
      commitViewTransition('admin_dashboard');
    } else if (nextRole === 'seller_approved' || nextRole === 'seller_pending') {
      if (pendingVendorRoute) {
        const parsed = parseVendorPathname(pendingVendorRoute);
        setPendingVendorRoute(null);
        setVendorTab(parsed.tab);
        setIsNewVendorProduct(parsed.isNewProduct);
        setSelectedVendorProductId(parsed.productId || null);
        if (parsed.threadId) setSelectedConversationId(parsed.threadId);
        if (parsed.orderId) {
          setSelectedOrderId(parsed.orderId);
          setActiveView('order_details');
          pushVendorHistoryPath('orders', { orderId: parsed.orderId }, true);
        } else {
          setActiveView('seller_dashboard');
          pushVendorHistoryPath(
            parsed.tab,
            {
              isNewProduct: parsed.isNewProduct,
              productId: parsed.productId,
              threadId: parsed.threadId,
            },
            true
          );
        }
      } else {
        setVendorTab('overview');
        setIsNewVendorProduct(false);
        setSelectedVendorProductId(null);
        setActiveView('seller_dashboard');
        pushVendorHistoryPath('overview');
      }
    } else if (
      nextRole === 'buyer' &&
      (activeView === 'admin_dashboard' || activeView === 'seller_dashboard')
    ) {
      setPendingVendorRoute(null);
      commitViewTransition('home');
    }
  };

  const handleSignOut = () => {
    void logoutApi();
    setAuthSessionToken(null);
    setAuthSession(null);
    setRole('visitor');
    setPendingAuthAction(null);
    setPendingVendorRoute(null);
    setIsNewVendorProduct(false);
    setSelectedVendorProductId(null);
    setViewHistory([]);
    if (
      ['profile', 'messages', 'seller_dashboard', 'admin_dashboard', 'order_details'].includes(
        activeView
      )
    ) {
      setActiveView('home');
      if (typeof window !== 'undefined' && window.history?.pushState && window.location.pathname.startsWith('/vendor')) {
        try {
          window.history.pushState({ view: 'home' }, '', '/');
        } catch {
          // ignore
        }
      }
    }
    void refreshStateFromServer();
  };

  const handleDemoRoleSwitch = async (nextRole: DemoRole) => {
    if (nextRole === 'visitor') {
      handleSignOut();
      return;
    }
    const emailByRole: Record<Exclude<DemoRole, 'visitor'>, string> = {
      buyer: 'customer@usedright.demo',
      seller_approved: 'vendor@usedright.demo',
      seller_pending: 'pending@usedright.demo',
      admin: 'admin@usedright.demo',
    };
    const res = await demoPersonaLoginApi(emailByRole[nextRole]);
    if (res.ok && res.data) {
      handleAuthSessionEstablished(res.data);
      handleLoginSuccess(
        nextRole,
        res.data.user.email,
        res.data.user.name,
        res.data.user.state
      );
      return;
    }
    handleLoginSuccess(nextRole);
  };

  const handleNavigate = (view: string, extra?: any) => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setAuthModalOpen(false);
    setPendingAuthAction(null);
    setAuthContextMessage(undefined);

    if (
      view === 'home' ||
      view === 'explore' ||
      view === 'deals' ||
      view === 'starter_packs' ||
      activeCategories.some((c) => c.id === view)
    ) {
      if (
        (!extra?.preserveBrandFilter && catalogFilters.brand !== 'all') ||
        (!extra?.preserveSpecialDiscovery && catalogFilters.specialDiscovery)
      ) {
        setCatalogFilters((prev) => ({
          ...prev,
          ...(extra?.preserveBrandFilter ? {} : { brand: 'all' }),
          ...(extra?.preserveSpecialDiscovery ? {} : { specialDiscovery: undefined }),
        }));
      }
    }

    if (view === 'admin_dashboard') {
      if (role !== 'admin') {
        openAuthPrompt(
          'login',
          'Administrator credentials are required to open UrPlug Support & Governance.',
          (nextRole) => {
            if (nextRole === 'admin') commitViewTransition('admin_dashboard');
          }
        );
        return;
      }
      commitViewTransition('admin_dashboard');
      return;
    }

    if (view === 'seller_dashboard') {
      if (role === 'visitor') {
        openAuthPrompt('login', 'Sign in with a vendor account to open the Vendor Dashboard.', (nextRole) => {
          if (nextRole === 'seller_approved' || nextRole === 'seller_pending') {
            setVendorTab('overview');
            setIsNewVendorProduct(false);
            setSelectedVendorProductId(null);
            setActiveView('seller_dashboard');
            pushVendorHistoryPath('overview');
          }
        });
        return;
      }
      setIsNewVendorProduct(false);
      setSelectedVendorProductId(null);
      setActiveView('seller_dashboard');
      pushVendorHistoryPath(vendorTab);
      return;
    }

    if (view === 'profile') {
      if (role === 'visitor') {
        const targetSubTab = extra?.subScreen === 'orders' ? 'orders' : 'profile';
        openAuthPrompt(
          'login',
          'Sign in or create an account to view your orders and payment holds.',
          (nextRole) => {
            if (nextRole === 'buyer') {
              setCustomerSubScreen(extra?.subScreen || 'overview');
              commitViewTransition('profile');
            } else if (nextRole === 'seller_approved' || nextRole === 'seller_pending') {
              setVendorTab('overview');
              setActiveView('seller_dashboard');
              pushVendorHistoryPath('overview');
            } else if (nextRole === 'admin') {
              commitViewTransition('admin_dashboard');
            }
          },
          targetSubTab
        );
        return;
      }
      if (extra?.subScreen) setCustomerSubScreen(extra.subScreen);
      else setCustomerSubScreen('overview');
      commitViewTransition('profile');
      return;
    }

    if (view === 'messages') {
      let resolvedThreadId: string | undefined = selectedConversationId;
      if (typeof extra === 'string') {
        resolvedThreadId = extra;
      } else if (extra && typeof extra === 'object' && extra.conversationId) {
        resolvedThreadId = extra.conversationId;
      }
      if (role === 'visitor') {
        openAuthPrompt(
          'login',
          'Sign in to read messages and chat safely inside UrPlug.',
          (nextRole) => {
            if (nextRole === 'seller_approved') {
              setVendorTab('messages');
              setIsNewVendorProduct(false);
              setSelectedVendorProductId(null);
              setActiveView('seller_dashboard');
              pushVendorHistoryPath('messages', { threadId: resolvedThreadId });
            } else if (nextRole === 'admin') {
              commitViewTransition('admin_dashboard');
            } else {
              commitViewTransition('messages');
            }
          }
        );
        return;
      }
      if (typeof extra === 'string') {
        setSelectedConversationId(extra);
        setOpenDisputeInChatFlag(false);
      } else if (extra && typeof extra === 'object') {
        if (extra.conversationId) setSelectedConversationId(extra.conversationId);
        setOpenDisputeInChatFlag(Boolean(extra.openDisputeForm));
      } else {
        setOpenDisputeInChatFlag(false);
      }

      if (role === 'seller_approved') {
        setVendorTab('messages');
        setIsNewVendorProduct(false);
        setSelectedVendorProductId(null);
        setActiveView('seller_dashboard');
        pushVendorHistoryPath('messages', { threadId: resolvedThreadId });
      } else {
        commitViewTransition('messages');
      }
      return;
    }

    if (view === 'order_details' && typeof extra === 'string') {
      if (role === 'visitor') {
        openAuthPrompt('login', 'Sign in to view full order and payment hold details.', (nextRole) => {
          setSelectedOrderId(extra);
          setActiveView('order_details');
          if (nextRole === 'seller_approved') {
            pushVendorHistoryPath('orders', { orderId: extra });
          } else {
            commitViewTransition('order_details');
          }
        });
        return;
      }
      setSelectedOrderId(extra);
      if (role === 'seller_approved') {
        setViewHistory((hist) =>
          activeViewRef.current && activeViewRef.current !== 'order_details'
            ? [...hist.slice(-19), activeViewRef.current]
            : hist
        );
        setActiveView('order_details');
        pushVendorHistoryPath('orders', { orderId: extra });
      } else {
        commitViewTransition('order_details');
      }
      return;
    }

    if (view === 'resources') {
      const catSlug =
        typeof extra === 'string'
          ? extra
          : extra && typeof extra === 'object' && extra.categorySlug
            ? String(extra.categorySlug)
            : null;
      setActiveResourceCategorySlug(catSlug);
      setActiveResourceArticleSlug(null);
      if (typeof window !== 'undefined' && window.history?.pushState) {
        try {
          const url = catSlug ? `/resources/category/${encodeURIComponent(catSlug)}` : '/resources';
          window.history.pushState({ view: 'resources', categorySlug: catSlug }, '', url);
        } catch {
          // ignore
        }
      }
      commitViewTransition('resources', false);
      return;
    }

    if (view === 'resource_article') {
      const slug =
        typeof extra === 'string'
          ? extra
          : extra && typeof extra === 'object' && extra.slug
            ? String(extra.slug)
            : null;
      if (!slug) {
        handleNavigate('resources');
        return;
      }
      setActiveResourceArticleSlug(slug);
      if (typeof window !== 'undefined' && window.history?.pushState) {
        try {
          const url = `/resources/${encodeURIComponent(slug)}`;
          window.history.pushState({ view: 'resource_article', slug }, '', url);
        } catch {
          // ignore
        }
      }
      commitViewTransition('resource_article', false);
      return;
    }

    commitViewTransition(view);
  };

  // Start or open pre-purchase conversation with a vendor
  const startConversationWithVendor = (listing: DeviceListing) => {
    const existing = state.conversations.find(
      (c) =>
        c.buyerId === buyerProfile.id &&
        c.vendorId === listing.sellerId &&
        c.listingId === listing.id
    );
    if (existing) {
      setSelectedConversationId(existing.id);
      setOpenDisputeInChatFlag(false);
      setActiveView('messages');
      return;
    }

    const vendor = state.vendors.find((v) => v.id === listing.sellerId);
    const convId = `conv-${Date.now()}`;
    const newConv: MessageConversation = {
      id: convId,
      vendorId: listing.sellerId,
      vendorName: listing.sellerName,
      vendorAvatar: vendor?.logo || listing.images[0] || '',
      buyerId: buyerProfile.id,
      buyerName: buyerProfile.name,
      listingId: listing.id,
      listingTitle: listing.title,
      listingPrice: listing.price,
      listingImage: listing.images[0] || '',
      stage: 'pre_purchase',
      lastMessage: `Inquiry started for ${listing.title}`,
      lastMessageTime: 'Just now',
      unreadCount: 0,
      unreadCountVendor: 1,
      unreadCountBuyer: 0,
      messages: [
        {
          id: `msg-${Date.now()}`,
          sender: 'system',
          text: `Pre-purchase inquiry opened for ${listing.title}. Ask about battery, scratches, pickup, or delivery before ordering.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          productRef: {
            id: listing.id,
            title: listing.title,
            price: listing.price,
            image: listing.images[0] || '',
            condition: listing.condition,
          },
        },
      ],
    };

    setState((prev) => ({
      ...prev,
      conversations: [newConv, ...prev.conversations],
    }));
    setSelectedConversationId(convId);
    setOpenDisputeInChatFlag(false);
    setActiveView('messages');
  };

  const handleMessageSeller = (listing: DeviceListing) => {
    if (role === 'visitor') {
      openAuthPrompt(
        'login',
        `Sign in or create a free customer account to message ${listing.sellerName} safely inside UrPlug.`,
        (nextRole) => {
          if (nextRole === 'seller_approved') {
            setVendorTab('messages');
            setActiveView('seller_dashboard');
          } else {
            startConversationWithVendor(listing);
          }
        }
      );
      return;
    }
    startConversationWithVendor(listing);
  };

  const getCartItemKey = (item: CartItem, idx: number) =>
    item.id || `${item.listing.id}-${item.selectedVariation?.id || 'base'}-${item.selectedUnitId || 'any'}-${idx}`;

  const handleAddToCart = (
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation,
    selectedUnitId?: string
  ) => {
    setCartItems((prev) =>
      addOrMergeCartItem(prev, {
        listing,
        selectedAccessories,
        selectedVariation,
        selectedUnitId,
      })
    );
    setUndoRemovedItem(null);
    setIsCartOpen(true);
  };

  const handleAddStarterPackToCart = (pack: StarterPackDto) => {
    const mainItem = pack.items?.find((i) => (i.itemRole || i.componentRole) === 'main_device') || pack.items?.[0];
    const resolvedMain =
      resolvedListings.find((l) => l.id === mainItem?.listingId) ||
      resolvedListings.find((l) => l.sellerId === pack.vendorId) ||
      resolvedListings[0];
    if (!resolvedMain) return;
    const bundlePrice = pack.bundlePrice ?? pack.packagePriceNaira ?? resolvedMain.price;
    const combinedPrice = pack.combinedIndividualPrice ?? pack.combinedIndividualPriceNaira ?? bundlePrice;
    const packListing: DeviceListing = {
      ...resolvedMain,
      id: `pack-${pack.id}`,
      title: pack.title,
      price: bundlePrice,
      originalPrice: combinedPrice,
      compareAtPrice: combinedPrice,
      stockQuantity: Math.max(1, pack.availableStock),
      totalStock: Math.max(1, pack.availableStock),
      sellerId: pack.vendorId,
      sellerName: pack.vendorName || resolvedMain.sellerName,
      isComboBundle: true,
      bundleSavingsNaira: pack.savingsAmount ?? Math.max(0, combinedPrice - bundlePrice),
      promoBadge: pack.promoLabel || 'STARTER PACK',
    };
    const packCartItem: CartItem = {
      id: `pack-${pack.id}`,
      listing: packListing,
      quantity: 1,
      starterPackId: pack.id,
      starterPackTitle: pack.title,
      starterPackItems: (pack.items || []).map((it) => ({
        listingId: it.listingId,
        title: it.title || it.titleSnapshot || 'Pack Component',
        quantity: it.quantityRequired || it.quantity || 1,
        quantityRequired: it.quantityRequired || it.quantity || 1,
        unitPrice: it.price ?? it.unitPriceSnapshot ?? 0,
        role: (it.itemRole || it.componentRole || 'accessory') as 'main_device' | 'accessory',
      })),
    };
    setCartItems((prev) => {
      const existing = prev.find((it) => it.starterPackId === pack.id);
      if (existing) {
        return prev.map((it) =>
          it.starterPackId === pack.id
            ? { ...it, quantity: Math.min(Math.max(1, pack.availableStock), (it.quantity || 1) + 1) }
            : it
        );
      }
      return [...prev, packCartItem];
    });
    setUndoRemovedItem(null);
    setIsCartOpen(true);
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    setCartItems((prev) => {
      const target = prev.find((it, idx) => getCartItemKey(it, idx) === cartItemId) || null;
      if (target) setUndoRemovedItem(target);
      return prev.filter((it, idx) => getCartItemKey(it, idx) !== cartItemId);
    });
  };

  const handleUndoRemoveCartItem = () => {
    if (!undoRemovedItem) return;
    setCartItems((prev) => [...prev, undoRemovedItem]);
    setUndoRemovedItem(null);
  };

  const handleUpdateCartQuantity = (cartItemId: string, nextQuantity: number) => {
    setCartItems((prev) =>
      updateCartItemQuantityWithStockLimit(prev, cartItemId, nextQuantity, getCartItemKey)
    );
  };

  const handleEditCartItem = (item: CartItem) => {
    setIsCartOpen(false);
    setEditingCartItem(item);
    setSelectedListingId(item.listing.id);
    commitViewTransition('product_details');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveEditedCartItem = (
    cartItemId: string,
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation,
    selectedUnitId?: string
  ) => {
    setCartItems((prev) =>
      prev.map((it, idx) =>
        getCartItemKey(it, idx) === cartItemId
          ? {
              ...it,
              listing,
              selectedAccessories,
              selectedVariation,
              selectedUnitId,
              includedFreeGift: listing.freeGift,
            }
          : it
      )
    );
    setEditingCartItem(null);
    setIsCartOpen(true);
  };

  const handleSaveAddress = (address: CustomerAddress) => {
    setSavedAddresses((prev) => {
      const exists = prev.some(
        (a) =>
          a.street.trim().toLowerCase() === address.street.trim().toLowerCase() &&
          a.state === address.state
      );
      if (exists) return prev;
      return [address, ...prev];
    });
  };

  const handleBuyNow = (
    listing: DeviceListing,
    selectedAccessories: AccessoryItem[] = [],
    selectedVariation?: ProductVariation,
    selectedUnitId?: string
  ) => {
    setDirectCheckout({
      listing,
      accessories: selectedAccessories,
      variation: selectedVariation || null,
      unitId: selectedUnitId || null,
    });
    setIsCheckoutOpen(true);
  };

  const handleProceedCartCheckout = () => {
    setIsCartOpen(false);
    setDirectCheckout({ listing: null, accessories: [], variation: null, unitId: null });
    setIsCheckoutOpen(true);
  };

  const handleMultiVendorOrderCompleted = ({
    parentOrder,
    childOrders,
    isDirectBuyNow,
  }: {
    parentOrder: ParentOrderRecord;
    childOrders: Order[];
    isDirectBuyNow: boolean;
  }) => {
    const nowTimeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const convIds: string[] = [];

    const newHolds: PaymentHold[] = [];
    const newConvs: MessageConversation[] = [];
    const newNotifications: AppNotification[] = [];

    childOrders.forEach((child, idx) => {
      const convId = `conv-${Date.now()}-${idx}`;
      convIds.push(convId);
      const vendorId = child.vendorId || child.listing.sellerId;
      const vendorName = child.vendorName || child.listing.sellerName;
      const feeBase =
        child.feeBaseAmount ?? child.itemPrice + (child.accessoriesPrice || 0);
      const vendorFee =
        child.vendor_platform_service_fee ?? calculateSellerServiceCharge(feeBase);

      newHolds.push({
        id: `hold-${Date.now()}-${idx}`,
        orderId: child.id,
        orderNumber: child.orderNumber,
        transactionNumber: child.transactionNumber || parentOrder.transactionNumber,
        vendorId,
        vendorNumber: child.vendorNumber || vendorId,
        vendorName,
        buyerId: child.buyerId,
        buyerName: child.buyerName,
        deviceTitle:
          child.items && child.items.length > 1
            ? `${child.listing.title} + ${child.items.length - 1} more`
            : child.listing.title,
        itemTitle: child.listing.title,
        deviceImage: child.selectedVariation?.images?.[0] || child.listing.images[0],
        variationInfo: child.selectedVariation
          ? `${child.selectedVariation.color} · ${child.selectedVariation.grade}`
          : child.listing.cosmeticGrade,
        grossAmount: child.totalAmount,
        amount: child.totalAmount,
        platformFeeBuyer: child.customer_platform_service_fee ?? child.buyerServiceCharge,
        platformFeeVendor: vendorFee,
        customer_platform_service_fee:
          child.customer_platform_service_fee ?? child.buyerServiceCharge,
        vendor_platform_service_fee: vendorFee,
        customerFeeRate: child.customerFeeRate,
        vendorFeeRate: child.vendorFeeRate,
        deliveryFeeAllocated: child.deliveryFee,
        netVendorPayout: Math.max(0, feeBase - vendorFee),
        paymentReceivedAt: nowTimeLabel,
        createdAt: nowTimeLabel,
        inspectionHours: child.inspectionWindowHours || 24,
        remainingSeconds: child.inspectionRemainingSeconds ?? 86400,
        status: 'Payment Received',
        isDisputed: false,
      });

      newConvs.push({
        id: convId,
        vendorId,
        vendorName,
        vendorAvatar: child.listing.images[0],
        buyerId: child.buyerId,
        buyerName: child.buyerName,
        listingId: child.listing.id,
        listingTitle:
          child.items && child.items.length > 1
            ? `${child.listing.title} (+${child.items.length - 1})`
            : child.listing.title,
        listingPrice: feeBase,
        listingImage: child.selectedVariation?.images?.[0] || child.listing.images[0],
        orderId: child.id,
        orderNumber: child.orderNumber,
        stage: 'post_purchase',
        lastMessage: `Order ${child.orderNumber} paid (${child.transactionNumber}). Vendor notified to arrange fulfilment.`,
        lastMessageTime: 'Just now',
        unreadCount: 0,
        unreadCountVendor: 1,
        unreadCountBuyer: 0,
        messages: [
          {
            id: `msg-${Date.now()}-${idx}`,
            sender: 'system',
            orderNumber: child.orderNumber,
            text: `Sub-order ${child.orderNumber} under Parent Order ${parentOrder.parentOrderNumber} confirmed. ${vendorName} will arrange ${
              child.deliveryMethod === 'physical_pickup' ? 'store pickup' : 'vendor-managed dispatch'
            } and share tracking details.`,
            timestamp: nowTimeLabel,
            dateLabel: 'Today',
          },
        ],
      });

      newNotifications.push({
        id: `notif-vnd-ord-${Date.now()}-${idx}`,
        title: `New Paid Order ${child.orderNumber}`,
        message: `${child.buyerName} paid ₦${child.totalAmount.toLocaleString('en-NG')}. Arrange dispatch to send delivery verification code.`,
        time: 'Just now',
        read: false,
        type: 'order',
        recipientRole: 'vendor',
        orderId: child.id,
        conversationId: convId,
      });
    });

    newNotifications.unshift({
      id: `notif-buy-ord-${Date.now()}`,
      title: `Order ${parentOrder.parentOrderNumber} Confirmed`,
      message: `Paid ₦${parentOrder.totalPaid.toLocaleString('en-NG')} across ${parentOrder.vendorCount} vendor(s). Watch notifications for dispatch & Delivery Verification Code.`,
      time: 'Just now',
      read: false,
      type: 'order',
      recipientRole: 'buyer',
      orderId: childOrders[0]?.id,
    });

    setState((prev) => {
      if ((prev.parentOrders || []).some((p) => p.id === parentOrder.id)) {
        return prev;
      }
      const existingOrderIds = new Set(prev.orders.map((o) => o.id));
      const uniqueOrders = childOrders.filter((o) => !existingOrderIds.has(o.id));
      let nextListings = [...prev.listings];
      uniqueOrders.forEach((child) => {
        const lines = child.items && child.items.length > 0
          ? child.items
          : [{ listing: child.listing, selectedVariation: child.selectedVariation, quantity: 1 }];
        lines.forEach((line) => {
          const qty = line.quantity ?? 1;
          nextListings = nextListings.map((item) => {
            if (item.id !== line.listing.id) return item;
            if (line.selectedVariation && item.variations) {
              const nextVars = item.variations.map((v) =>
                v.id === line.selectedVariation?.id
                  ? {
                      ...v,
                      stockQuantity: Math.max(0, v.stockQuantity - qty),
                      isAvailable: Math.max(0, v.stockQuantity - qty) > 0,
                    }
                  : v
              );
              return {
                ...item,
                variations: nextVars,
                totalStock: nextVars.reduce((s, v) => s + v.stockQuantity, 0),
              };
            }
            const nextStock = Math.max(0, (item.stockQuantity ?? 1) - qty);
            return {
              ...item,
              stockQuantity: nextStock,
              totalStock: Math.max(0, (item.totalStock ?? nextStock + qty) - qty),
            };
          });
        });
      });

      return {
        ...prev,
        listings: nextListings,
        parentOrders: [parentOrder, ...(prev.parentOrders || [])],
        orders: [...uniqueOrders, ...prev.orders],
        paymentHolds: [...newHolds, ...prev.paymentHolds],
        conversations: [...newConvs, ...prev.conversations],
        notifications: [...newNotifications, ...prev.notifications],
        auditLog: [
          {
            id: `aud-pord-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorRole: 'buyer',
            actorName: parentOrder.buyerName,
            actionType: 'order_created',
            entityRef: parentOrder.parentOrderNumber,
            details: `Multi-vendor checkout completed (${parentOrder.vendorCount} vendor(s), total ₦${parentOrder.totalPaid.toLocaleString('en-NG')}).`,
          },
          ...prev.auditLog,
        ],
      };
    });

    if (!isDirectBuyNow) {
      setCartItems([]);
      setUndoRemovedItem(null);
    }
    setDirectCheckout({ listing: null, accessories: [], variation: null });
    return {
      conversationIds: convIds,
      primaryOrderId: childOrders[0]?.id || '',
    };
  };

  const handleSendMessage = (
    conversationId: string,
    text: string,
    senderRole: 'buyer' | 'vendor' | 'admin',
    extra?: {
      mediaAttachments?: ChatAttachmentRecord[];
      riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
      triggers?: string[];
    }
  ) => {
    const scan = scanMessageForDisallowedContent(text);
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        const msg = {
          id: `msg-${Date.now()}`,
          sender: senderRole,
          senderLabel: senderRole === 'admin' ? 'URPLUG SUPPORT' : undefined,
          isOfficialUpdate: senderRole === 'admin',
          text,
          timestamp,
          mediaAttachments: extra?.mediaAttachments,
          flaggedWarning: scan.isSafe ? undefined : scan.warningMessage,
        };
        const previewText =
          extra?.mediaAttachments && extra.mediaAttachments.length > 0
            ? `[${extra.mediaAttachments[0].mediaType.toUpperCase()}] ${text}`
            : text;
        return {
          ...c,
          lastMessage: senderRole === 'admin' ? `URPLUG SUPPORT: ${previewText}` : previewText,
          lastMessageTime: 'Just now',
          unreadCountBuyer:
            senderRole === 'vendor' || senderRole === 'admin'
              ? (c.unreadCountBuyer || 0) + 1
              : 0,
          unreadCountVendor:
            senderRole === 'buyer' || senderRole === 'admin'
              ? (c.unreadCountVendor || 0) + 1
              : 0,
          messages: [...c.messages, msg],
        };
      }),
    }));
    if (getAuthSessionToken()) {
      void sendPersistedChatMessageApi(conversationId, {
        text,
        isOfficialUpdate: senderRole === 'admin',
      }).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleOpenDispute = (payload: {
    orderId: string;
    conversationId: string;
    reason: DisputeReason;
    description: string;
    requestedResolution: DisputeResolutionType;
    evidenceFiles?: { fileName: string; type: 'image' | 'video' | 'document'; caption?: string }[];
  }) => {
    setState((prev) => openDisputeInChat(prev, payload).state);
    if (getAuthSessionToken()) {
      void openDisputeApi({
        orderId: payload.orderId,
        reason: payload.reason,
        description: payload.description,
        requestedResolution: payload.requestedResolution,
      }).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleUpdateOrderStatus = (orderId: string, status: OrderStatus) => {
    if (status === 'In transit' || status === 'Ready for Pickup') {
      setState((prev) => simulateDispatch(prev, orderId));
      return;
    }
    if (status === 'Delivered_In_Inspection' || status === 'Delivered') {
      setState((prev) => confirmPhysicalDeliveryOrReceipt(prev, orderId, 'courier'));
      return;
    }
    const eventTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const eventTitle =
      status === 'Vendor Accepted Order'
        ? 'Vendor accepted order'
        : status === 'Seller preparing device'
        ? 'Vendor started device preparation'
        : `Order status updated to ${status}`;

    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              fulfillmentStatus: status,
              events: [
                ...o.events,
                {
                  title: eventTitle,
                  time: eventTime,
                  done: true,
                },
              ],
            }
          : o
      ),
      paymentHolds: prev.paymentHolds.map((h) =>
        h.orderId === orderId && status === 'Seller preparing device'
          ? { ...h, status: 'Preparing Order' }
          : h
      ),
      conversations: prev.conversations.map((c) =>
        c.orderId === orderId
          ? {
              ...c,
              lastMessage: eventTitle,
              lastMessageTime: 'Just now',
              messages: [
                ...c.messages,
                {
                  id: `msg-${Date.now()}`,
                  sender: 'system',
                  text: `${eventTitle}. Funds remain safely protected on UrPlug.`,
                  timestamp: eventTime,
                  dateLabel: 'Today',
                  isOfficialUpdate: true,
                },
              ],
            }
          : c
      ),
    }));

    if (
      getAuthSessionToken() &&
      (status === 'Vendor Accepted Order' || status === 'Seller preparing device')
    ) {
      void updateOrderStatusApi(orderId, status).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleConfirmReceipt = (orderId: string) => {
    setState((prev) => confirmPhysicalDeliveryOrReceipt(prev, orderId, 'buyer'));
    if (getAuthSessionToken()) {
      void confirmOrderReceiptApi(orderId).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleAcceptOrder = (orderId: string) => {
    if (getAuthSessionToken()) {
      void acceptOrderEarlyApi(orderId).then((res) => {
        if (res.ok) {
          void refreshStateFromServer();
        }
      });
      return;
    }
    setState((prev) =>
      completeOrderSettlement(prev, orderId, 'Customer verified device condition and approved payout')
    );
  };

  const handleAdminUpdateDispute = (payload: {
    disputeId: string;
    adminName: string;
    newStatus?: DisputeStatus;
    publicMessage?: string;
    internalNote?: string;
  }) => {
    setState((prev) => adminJoinDisputeAndUpdate(prev, payload));
    if (getAuthSessionToken()) {
      void updateAdminDisputeApi(payload.disputeId, {
        newStatus: payload.newStatus,
        publicMessage: payload.publicMessage,
        internalNote: payload.internalNote,
      }).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleAdminResolveDispute = (payload: {
    disputeId: string;
    adminName: string;
    decision: 'refund_buyer' | 'release_vendor';
    outcomeSummary: string;
  }) => {
    setState((prev) => adminResolveDispute(prev, payload));
    if (getAuthSessionToken()) {
      void resolveAdminDisputeApi(payload.disputeId, {
        decision: payload.decision,
        outcomeSummary: payload.outcomeSummary,
      }).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleConfigureAdmin = (payload: {
    brandNewEnabled?: boolean;
    inspectionHours?: number;
    categories?: CategoryConfig[];
    adminName?: string;
  }) => {
    setState((prev) => configureAdminSettings(prev, payload));
  };

  const handleSubmitReport = (report: UserReport) => {
    setState((prev) => ({
      ...prev,
      reports: [report, ...prev.reports],
      auditLog: [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorRole: role,
          actorName: role === 'seller_approved' ? primaryVendor.name : buyerProfile.name,
          actionType: 'report_submitted',
          entityRef: report.targetName,
          details: `Report submitted (${report.reasonCategory}): ${report.details}`,
        },
        ...prev.auditLog,
      ],
    }));
  };

  const handleArrangeDispatch = (
    orderId: string,
    details: {
      dispatcherOrCourierName: string;
      dispatcherPhone?: string;
      dispatchReference: string;
      dispatchDate?: string;
      expectedDeliveryWindow: string;
      deliveryNotes?: string;
    }
  ): { error?: string } => {
    let errorResult: string | undefined;
    setState((prev) => {
      const res = vendorArrangeDispatch(prev, { orderId, ...details });
      errorResult = res.error;
      return res.state;
    });
    void submitVendorDispatchApi(orderId, details);
    return { error: errorResult };
  };

  const handleVerifyDeliveryCode = (
    orderId: string,
    code: string
  ): { verified: boolean; error?: string; remainingAttempts?: number } => {
    const res = verifyDeliveryCodeAndStartInspection(state, {
      orderId,
      enteredCode: code,
      actorVendorId: primaryVendor.id,
      actorName: primaryVendor.name,
    });
    setState(res.state);
    void verifyDeliveryOtpApi(orderId, {
      code,
      vendorId: primaryVendor.id,
      actorName: primaryVendor.name,
    });
    return {
      verified: res.verified,
      error: res.error,
      remainingAttempts: res.remainingAttempts,
    };
  };

  const handleAdminOverrideDelivery = (orderId: string, reason: string): { error?: string } => {
    const res = adminOverrideDeliveryConfirmation(state, {
      orderId,
      adminName: DEMO_ADMIN_CREDENTIALS.name,
      reason,
    });
    if (res.error) return { error: res.error };
    setState(res.state);
    void adminOverrideDeliveryApi(orderId, {
      role: 'admin',
      adminName: DEMO_ADMIN_CREDENTIALS.name,
      reason,
    });
    return {};
  };

  const handleReportDeliveryProblem = (payload: {
    orderId: string;
    type: DeliveryProblemType;
    details: string;
    requestedNewDate?: string;
  }) => {
    setState((prev) =>
      reportDeliveryProblemOrReschedule(prev, {
        ...payload,
        buyerName: buyerProfile.name,
      })
    );
    if (getAuthSessionToken()) {
      void reportDeliveryProblemApi(payload.orderId, {
        type: payload.type,
        details: payload.details,
        requestedNewDate: payload.requestedNewDate,
      }).then((res) => {
        if (res.ok) void refreshStateFromServer();
      });
    }
  };

  const handleAdminUpdateFees = (payload: {
    customerFeeRate: number;
    customerFeeMinNaira?: number;
    customerFeeCapNaira?: number;
    vendorFeeRate: number;
    vendorFeeMinNaira?: number;
    vendorFeeCapNaira?: number;
    vendorSpecificRates?: Record<string, number>;
    promotionalLabel?: string;
    effectiveDate?: string;
    expiryDate?: string;
    eligibilityRules?: string;
    reason: string;
    adminName: string;
  }): { errors: string[] } => {
    const res = adminUpdatePlatformFees(state, payload);
    if (res.errors.length === 0) {
      setState(res.state);
      void adminUpdateFeesApi({ role: 'admin', ...payload });
    }
    return { errors: res.errors };
  };

  const handleAdminUpdateDeliveryConfig = (
    payload: Partial<DeliveryConfig> & { adminName: string }
  ): { error?: string } => {
    const res = adminUpdateDeliveryConfig(state, payload);
    if (!res.error) {
      setState(res.state);
      void adminUpdateDeliveryConfigApi(payload);
    }
    return { error: res.error };
  };

  const handleAdminSavePolicy = (payload: {
    policyId?: string;
    title: string;
    summary: string;
    version: string;
    status: PolicyDocument['status'];
    effectiveDate: string;
    changeSummary: string;
    requiresVendorReacceptance?: boolean;
    sections: PolicyDocument['sections'];
    adminName: string;
  }) => {
    setState((prev) => adminSavePolicyVersion(prev, payload));
    void adminPublishPolicyApi(payload);
  };

  const handleAcceptVendorAgreement = (version: string) => {
    const declarations = VENDOR_REGISTRATION_DECLARATIONS.map(() => true);
    const termsPolicy = (state.policies || []).find((p) => p.slug === 'vendor-agreement');
    setState((prev) =>
      recordVendorAgreementAcceptance(prev, {
        vendorId: primaryVendor.id,
        vendorName: primaryVendor.name,
        agreementVersion: version,
        policyVersion: termsPolicy?.currentVersion || '1.0',
        declarationsAccepted: declarations,
        finalConsentAccepted: true,
        verifiedIdentityRef: primaryVendor.vendorNumber,
      })
    );
    void recordVendorAgreementAcceptApi({
      vendorId: primaryVendor.id,
      vendorName: primaryVendor.name,
      agreementVersion: version,
      policyVersion: termsPolicy?.currentVersion || '1.0',
      declarationsAccepted: declarations,
      finalConsentAccepted: true,
      verifiedIdentityRef: primaryVendor.vendorNumber,
    });
  };

  const handleResendDeliveryPin = (orderId: string) => {
    setState((prev) =>
      resendDeliveryVerificationCode(prev, {
        orderId,
        buyerId: buyerProfile.id,
      }).state
    );
    void resendDeliveryPinApi(orderId, buyerProfile.id);
  };

  const handleSetAlternativeRecipient = (
    orderId: string,
    recipient: { name: string; phone: string; relationship: string; note?: string }
  ): { error?: string } => {
    const res = setOrderAlternativeRecipient(state, {
      orderId,
      buyerId: buyerProfile.id,
      ...recipient,
    });
    if (res.error) return { error: res.error };
    setState(res.state);
    void setAlternativeRecipientApi(orderId, {
      buyerId: buyerProfile.id,
      ...recipient,
    });
    return {};
  };

  const handleMarkDeliveryFailed = (
    orderId: string,
    reason: string,
    rescheduledWindow?: string
  ): { error?: string } => {
    const res = markDeliveryAttemptFailed(state, {
      orderId,
      actorVendorId: primaryVendor.id,
      reason,
      rescheduledWindow,
    });
    if (res.error) return { error: res.error };
    setState(res.state);
    void markDeliveryFailedApi(orderId, {
      vendorId: primaryVendor.id,
      reason,
      rescheduledWindow,
    });
    return {};
  };

  const handleSubmitWarrantyClaim = (payload: {
    orderId: string;
    issueCategory: WarrantyClaimCategory;
    description: string;
    attachmentNames?: string[];
  }): { error?: string } => {
    const res = submitWarrantyClaim(state, {
      ...payload,
      buyerId: buyerProfile.id,
      buyerName: buyerProfile.name,
    });
    if (res.error) return { error: res.error };
    setState(res.state);
    void submitWarrantyClaimApi(payload.orderId, {
      buyerId: buyerProfile.id,
      buyerName: buyerProfile.name,
      issueCategory: payload.issueCategory,
      description: payload.description,
      attachmentNames: payload.attachmentNames,
    });
    return {};
  };

  const handleRespondWarrantyClaim = (payload: {
    orderId: string;
    claimId: string;
    proposedRemedy:
      | 'Repair'
      | 'Replacement'
      | 'Diagnostic Check'
      | 'Declined (Excluded Damage)'
      | undefined;
    vendorResponse: string;
    nextStatus: WarrantyClaimStatus;
  }): { error?: string } => {
    const res = vendorRespondWarrantyClaim(state, {
      claimId: payload.claimId,
      vendorId: primaryVendor.id,
      vendorName: primaryVendor.name,
      proposedRemedy: payload.proposedRemedy,
      vendorResponse: payload.vendorResponse,
      nextStatus: payload.nextStatus,
    });
    if (res.error) return { error: res.error };
    setState(res.state);
    void respondWarrantyClaimApi(payload.orderId, payload.claimId, {
      role: 'vendor',
      vendorId: primaryVendor.id,
      vendorName: primaryVendor.name,
      proposedRemedy: payload.proposedRemedy,
      vendorResponse: payload.vendorResponse,
      nextStatus: payload.nextStatus,
    });
    return {};
  };

  const handleAdminUpdateWarrantyConfig = (payload: {
    defaultDurationMonths: number;
    claimResponseSlaHours: number;
    coveredSummary: string[];
    excludedSummary: string[];
    adminName: string;
  }) => {
    setState((prev) => adminUpdateWarrantyConfig(prev, payload));
    void adminUpdateWarrantyPolicyApi({ role: 'admin', ...payload });
  };

  const handleAdminUpdateWarrantyClaim = (payload: {
    claimId: string;
    status: WarrantyClaimStatus;
    resolutionSummary?: string;
    adminNotes?: string;
    adminName: string;
  }) => {
    const targetClaim = (state.warrantyClaims || []).find((c) => c.id === payload.claimId);
    setState((prev) => adminUpdateWarrantyClaim(prev, payload));
    if (targetClaim) {
      void respondWarrantyClaimApi(targetClaim.orderId, payload.claimId, {
        role: 'admin',
        status: payload.status,
        resolutionSummary: payload.resolutionSummary,
        adminNotes: payload.adminNotes,
        adminName: payload.adminName,
      });
    }
  };

  const handleFlagOffPlatform = (payload: {
    conversationId: string;
    orderId?: string;
    orderNumber?: string;
    content: string;
    riskLevel: ModerationRiskLevel;
    triggers: string[];
  }) => {
    const isVendorActor = role === 'seller_approved';
    setState((prev) =>
      flagOffPlatformAttempt(prev, {
        userId: isVendorActor ? primaryVendor.id : buyerProfile.id,
        userName: isVendorActor ? primaryVendor.name : buyerProfile.name,
        userRole: isVendorActor ? 'vendor' : 'buyer',
        orderId: payload.orderId,
        orderNumber: payload.orderNumber,
        conversationId: payload.conversationId,
        contentType: 'chat_text',
        flaggedContent: payload.content,
        triggers: payload.triggers,
        riskLevel: payload.riskLevel,
      }).state
    );
  };

  const handleReportAttachment = (payload: {
    conversationId: string;
    messageId: string;
    attachmentId: string;
    reason: string;
  }) => {
    const conv = state.conversations.find((c) => c.id === payload.conversationId);
    const isVendorActor = role === 'seller_approved';
    setState((prev) =>
      flagOffPlatformAttempt(prev, {
        userId: isVendorActor ? conv?.buyerId || buyerProfile.id : conv?.vendorId || primaryVendor.id,
        userName: isVendorActor ? conv?.buyerName || buyerProfile.name : conv?.vendorName || primaryVendor.name,
        userRole: isVendorActor ? 'buyer' : 'vendor',
        orderId: conv?.orderId,
        orderNumber: conv?.orderNumber,
        conversationId: payload.conversationId,
        messageId: payload.messageId,
        contentType: 'chat_image',
        flaggedContent: `Reported attachment ${payload.attachmentId}: ${payload.reason}`,
        triggers: ['Reported media attachment'],
        riskLevel: 'MEDIUM',
      }).state
    );
  };

  const handleAdminModerateFlag = (payload: {
    flagId: string;
    action: 'warn' | 'restrict_messaging' | 'suspend_vendor' | 'dismiss';
    adminName: string;
    note?: string;
  }): { error?: string } => {
    setState((prev) => adminModerateFlag(prev, payload));
    void adminTakeModerationActionApi(payload.flagId, {
      role: 'admin',
      ...payload,
    });
    return {};
  };

  const handleAdminVerifyVendor = (payload: {
    vendorId: string;
    decision: 'Approved' | 'Rejected' | 'Needs Info';
    identityStatus?: 'Approved' | 'Under Review' | 'Rejected' | 'Needs Info';
    socialStatus?: 'Approved' | 'Under Review' | 'Rejected' | 'Needs Info';
    notes?: string;
    adminName: string;
  }): { error?: string } => {
    setState((prev) => adminReviewVendorVerification(prev, payload));
    void adminVerifyVendorApi(payload.vendorId, {
      role: 'admin',
      ...payload,
    });
    return {};
  };

  const handleToggleFollowVendor = (vendorId: string) => {
    setState((prev) => toggleFollowVendor(prev, vendorId).state);
    void toggleFollowVendorApi(vendorId);
  };

  const handleUpdatePendingSocialVerification = (payload: {
    socialLinks: VendorSocialLink[];
    alternativeManualVerification: boolean;
    alternativeManualReason?: string;
  }) => {
    setState((prev) => ({
      ...prev,
      pendingSellerState: {
        ...prev.pendingSellerState,
        socialLinks: payload.socialLinks,
        socialVerificationStatus: 'Under Review',
        alternativeManualVerification: payload.alternativeManualVerification,
        alternativeManualReason: payload.alternativeManualReason,
      },
    }));
  };

  const handleMarkNotificationRead = (id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n
      ),
    }));
    if (getAuthSessionToken()) {
      void markNotificationReadApi(id);
    }
  };

  const handleNotificationClick = (notif: AppNotification) => {
    handleMarkNotificationRead(notif.id);
    if (notif.orderId) {
      handleOpenOrderDetail(notif.orderId);
      return;
    }
    if (notif.conversationId) {
      handleNavigate('messages', { conversationId: notif.conversationId });
      return;
    }
    if (notif.category === 'vendor_demand' && role === 'seller_approved') {
      setVendorTab('products');
      commitViewTransition('seller_dashboard');
      return;
    }
    if (notif.category === 'verification') {
      if (role === 'seller_approved') {
        setVendorTab('settings');
        commitViewTransition('seller_dashboard');
        return;
      }
      if (role === 'admin') {
        commitViewTransition('admin_dashboard');
        return;
      }
    }
    if (notif.listingId) {
      const target = resolvedListings.find((l) => l.id === notif.listingId);
      if (target) {
        handleViewDetails(target);
        return;
      }
    }
    if (notif.vendorId) {
      handleViewVendorStorefront(notif.vendorId);
    }
  };

  const handleMarkAllNotificationsRead = () => {
    const targetRole =
      role === 'admin' ? 'admin' : role === 'seller_approved' ? 'vendor' : 'buyer';
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        !n.recipientRole || n.recipientRole === targetRole ? { ...n, read: true } : n
      ),
    }));
    if (getAuthSessionToken()) {
      void markAllNotificationsReadApi();
    }
  };

  const handleRefreshNotifications = async () => {
    if (!getAuthSessionToken()) return;
    await triggerWishlistSweepApi();
    const notifRes = await fetchNotificationsApi();
    if (notifRes.ok && notifRes.data) {
      setState((prev) => ({
        ...prev,
        notifications: notifRes.data!.notifications,
      }));
    }
    await refreshStateFromServer();
  };

  const handleResetDemoData = (opts?: { stayOnListingId?: string }) => {
    localStorage.removeItem(STORAGE_STATE_KEY);
    localStorage.removeItem(STORAGE_ADDRESSES_KEY);
    const fresh = createInitialMarketplaceState();
    setState(fresh);
    setCartItems([]);
    setEditingCartItem(null);
    setUndoRemovedItem(null);
    setSavedAddresses(DEFAULT_SAVED_ADDRESSES);
    setSelectedOrderId(null);
    setSelectedConversationId(undefined);
    if (opts?.stayOnListingId) {
      setSelectedListingId(opts.stayOnListingId);
      setActiveView('product_details');
    } else {
      setActiveView('home');
    }
    if (getAuthSessionToken()) {
      void resetServerDemoDatabase();
    }
  };

  const handleToggleSave = (id: string) => {
    setSavedItemIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    if (getAuthSessionToken()) {
      void toggleWishlistApi(id).then((res) => {
        if (res.ok && res.data) {
          setSavedItemIds(res.data.savedItemIds);
          setState((prev) => ({
            ...prev,
            wishlistItems: res.data!.items,
            listingWishlistCounts: res.data!.listingWishlistCounts,
          }));
        }
      });
    }
  };

  const handleUpdateWishlistPrefs = async (
    listingId: string,
    prefs: {
      priceDropAlertEnabled?: boolean;
      restockAlertEnabled?: boolean;
      targetPriceNaira?: number | null;
    }
  ) => {
    if (!getAuthSessionToken()) return;
    const res = await updateWishlistPrefsApi(listingId, prefs);
    if (res.ok && res.data?.item) {
      setState((prev) => ({
        ...prev,
        wishlistItems: (prev.wishlistItems || []).map((w) =>
          w.listingId === listingId ? res.data!.item : w
        ),
      }));
      await refreshStateFromServer();
    }
  };

  const handleViewDetails = (item: DeviceListing) => {
    if (activeView !== 'product_details') {
      setBrowseReturnState({
        view: activeView,
        scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      });
    }
    setSelectedListingId(item.id);
    commitViewTransition('product_details');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleOpenQuickView = (
    item: DeviceListing,
    triggerEl?: HTMLElement | null,
    source?: string
  ) => {
    quickViewTriggerRef.current = triggerEl || (document.activeElement as HTMLElement | null);
    setQuickViewSource(source || activeView || 'marketplace');
    setQuickViewListing(item);
  };

  const handleBackFromProductDetails = () => {
    const targetView = browseReturnState.view || 'home';
    const targetScrollY = browseReturnState.scrollY || 0;
    setViewHistory((hist) => hist.slice(0, -1));
    setActiveView(targetView);
    if (typeof window !== 'undefined') {
      if (parseDemoListingPathname(window.location.pathname) && window.history?.pushState) {
        try {
          window.history.pushState({ view: targetView }, '', '/');
        } catch {
          // ignore
        }
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.scrollTo({ top: targetScrollY, behavior: 'instant' as ScrollBehavior });
        });
      });
    }
  };

  const handleViewVendorStorefront = (vendorId: string) => {
    setSelectedVendorId(vendorId);
    commitViewTransition('vendor_storefront');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleOpenOrderDetail = (orderId: string) => {
    setSelectedOrderId(orderId);
    if (role === 'seller_approved') {
      setViewHistory((hist) =>
        activeViewRef.current && activeViewRef.current !== 'order_details'
          ? [...hist.slice(-19), activeViewRef.current]
          : hist
      );
      setActiveView('order_details');
      pushVendorHistoryPath('orders', { orderId });
    } else {
      commitViewTransition('order_details');
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  // ====== GIFT RECIPIENT PORTAL HANDLERS ======
  const handleOpenGiftRecipientPortal = (orderId: string, rtok?: string) => {
    setIsCheckoutOpen(false);
    const matchingOrder = state.orders.find((o) => o.id === orderId);
    const resolvedToken = rtok || matchingOrder?.giftDetails?.recipientPortalToken;
    setActiveGiftPortal({ orderId, rtok: resolvedToken });
    setActiveView('gift_recipient_portal');
    setViewHistory((hist) =>
      activeViewRef.current && activeViewRef.current !== 'gift_recipient_portal'
        ? [...hist.slice(-19), activeViewRef.current]
        : hist
    );
    if (typeof window !== 'undefined' && window.history?.pushState) {
      try {
        const qs = resolvedToken
          ? `?gift_order=${encodeURIComponent(orderId)}&rtok=${encodeURIComponent(resolvedToken)}`
          : `?gift_order=${encodeURIComponent(orderId)}`;
        window.history.pushState(
          { view: 'gift_recipient_portal' },
          '',
          `${window.location.pathname}${qs}`
        );
      } catch {
        // ignore sandbox restrictions
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitRecipientComplaint = (payload: {
    orderId: string;
    recipientToken?: string;
    category: RecipientComplaintCategory;
    description: string;
    attachmentNames?: string[];
  }): { error?: string; complaint?: RecipientComplaintRecord } => {
    const res = submitRecipientProblemReport(state, {
      orderId: payload.orderId,
      category: payload.category,
      description: payload.description,
    });
    if (res.error) return { error: res.error };
    setState(res.state);
    void submitGiftRecipientComplaintApi(payload.orderId, {
      rtok: payload.recipientToken,
      category: payload.category,
      description: payload.description,
      attachmentNames: payload.attachmentNames,
    });
    return { complaint: res.complaint };
  };

  // Unread messages badge count scoped to current user role
  const unreadMessagesCount = useMemo(() => {
    if (role === 'visitor') return 0;
    if (role === 'seller_approved') {
      return state.conversations
        .filter((c) => c.vendorId === primaryVendor.id)
        .reduce((sum, c) => sum + (c.unreadCountVendor || 0), 0);
    }
    if (role === 'admin') {
      return state.disputes.filter((d) => d.status !== 'Resolved' && d.status !== 'Closed').length;
    }
    return state.conversations
      .filter((c) => c.buyerId === buyerProfile.id)
      .reduce((sum, c) => sum + (c.unreadCountBuyer || 0), 0);
  }, [role, state.conversations, state.disputes, primaryVendor.id, buyerProfile.id]);

  // Role-scoped notifications
  const visibleNotifications = useMemo(() => {
    if (role === 'visitor') return [];
    const targetRole =
      role === 'admin' ? 'admin' : role === 'seller_approved' ? 'vendor' : 'buyer';
    return state.notifications.filter(
      (n) => !n.recipientRole || n.recipientRole === targetRole
    );
  }, [role, state.notifications]);

  const resolvedListings = useMemo(
    () => enrichListingsWithVendorState(state.listings, state.vendors),
    [state.listings, state.vendors]
  );

  const activeNationwideListings = useMemo(
    () => filterListings(resolvedListings, {}, state.platformConfig, state.vendors),
    [resolvedListings, state.platformConfig, state.vendors]
  );

  const locationCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    NIGERIAN_COMMERCIAL_HUBS.forEach((h) => {
      counts[h.value] = 0;
    });
    activeNationwideListings.forEach((item) => {
      const st = getListingVendorState(item, state.vendors);
      counts[st] = (counts[st] || 0) + 1;
    });
    return counts;
  }, [activeNationwideListings, state.vendors]);

  const currentListing =
    resolvedListings.find((l) => l.id === selectedListingId) || resolvedListings[0];
  const currentVendor =
    state.vendors.find((v) => v.id === selectedVendorId) || primaryVendor;
  const currentOrder = state.orders.find((o) => o.id === selectedOrderId);
  const savedDevices = resolvedListings.filter((l) => savedItemIds.includes(l.id));
  const wishlistAlertCount = useMemo(() => {
    const unreadDeals = visibleNotifications.filter(
      (n) =>
        !n.read &&
        (n.category === 'wishlist_deal' ||
          n.category === 'wishlist_restock' ||
          n.category === 'store_update')
    ).length;
    const savedDrops = (state.wishlistItems || []).filter((w) => {
      const l = resolvedListings.find((item) => item.id === w.listingId);
      return Boolean(l && l.status === 'Active' && l.price < w.savedPriceNaira);
    }).length;
    return Math.max(unreadDeals, savedDrops);
  }, [visibleNotifications, state.wishlistItems, resolvedListings]);
  const isCategoryRoute = activeCategories.some((c) => c.id === activeView);
  const showCatalogFilterBar = false;

  const showDemoControls = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const search = window.location.search || '';
    let hasSessionDemoFlag = false;
    try {
      if (/(?:\?|&)(?:demo|preview)=1(?:&|$)/.test(search)) {
        window.sessionStorage.setItem('usedright_demo_session', '1');
      }
      hasSessionDemoFlag = window.sessionStorage.getItem('usedright_demo_session') === '1';
    } catch {
      // ignore storage errors
    }
    return shouldShowDemoControls({
      role,
      isDev: Boolean(import.meta.env.DEV),
      search,
      hasSessionDemoFlag,
    });
  }, [role]);

  const matchingToolbarCount = useMemo(() => {
    if (!showCatalogFilterBar) return undefined;
    return applyCatalogToolbarFilters(
      resolvedListings,
      catalogFilters,
      state.platformConfig,
      {
        category: isCategoryRoute ? (activeView as Category) : 'all',
        dealsOnly: activeView === 'deals',
        starterPacksOnly: activeView === 'starter_packs',
        searchQuery: activeView === 'explore' ? searchQuery : undefined,
      },
      state.vendors
    ).length;
  }, [
    showCatalogFilterBar,
    resolvedListings,
    catalogFilters,
    state.platformConfig,
    state.vendors,
    isCategoryRoute,
    activeView,
    searchQuery,
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9FC] text-[#211B2B]">
      {!(activeView === 'admin_dashboard' && role === 'admin') && (
      <Navbar
        currentRole={role}
        activeView={authModalOpen ? 'profile' : activeView}
        customerSubScreen={authModalOpen ? (authNavTab === 'orders' ? 'orders' : 'overview') : customerSubScreen}
        isCartOpen={isCartOpen}
        hideVendorMobileNav={Boolean(
          (role === 'seller_approved' &&
            activeView === 'seller_dashboard' &&
            (isNewVendorProduct ||
              Boolean(selectedVendorProductId) ||
              (vendorTab === 'messages' && Boolean(selectedConversationId)) ||
              !['overview', 'products', 'orders', 'messages', 'tools'].includes(vendorTab))) ||
            (role === 'seller_approved' && activeView === 'order_details')
        )}
        onNavigate={handleNavigate}
        activeCategories={activeCategories}
        cartCount={cartItems.reduce((sum, it) => sum + Math.max(1, it.quantity || 1), 0)}
        onOpenCart={() => {
          setAuthModalOpen(false);
          setIsCartOpen(true);
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenSearchOverlay={() => setIsSearchOverlayOpen(true)}
        onOpenProtectionModal={() => setProtectionModalOpen(true)}
        onOpenHowItWorksModal={() => setHowItWorksOpen(true)}
        onOpenInspectionEducationModal={() => setInspectionGuideOpen(true)}
        onOpenAuthModal={(mode = 'login', msg) => openAuthPrompt(mode, msg)}
        onSignOut={handleSignOut}
        notifications={visibleNotifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onNotificationClick={handleNotificationClick}
        unreadMessagesCount={unreadMessagesCount}
        savedCount={savedItemIds.length}
        wishlistAlertCount={wishlistAlertCount}
        onOpenWishlist={() => setWishlistModalOpen(true)}
        onRefreshNotifications={() => void handleRefreshNotifications()}
        vendorTab={vendorTab}
        onSelectVendorTab={(tab) => {
          setVendorTab(tab);
          setIsNewVendorProduct(false);
          setSelectedVendorProductId(null);
          if (tab !== 'messages') {
            setSelectedConversationId(undefined);
          }
          setActiveView('seller_dashboard');
          pushVendorHistoryPath(tab);
        }}
      />
      )}

      {showCatalogFilterBar && (
        <CatalogFilterBar
          filters={catalogFilters}
          onChange={setCatalogFilters}
          totalCount={matchingToolbarCount}
          activeCategory={isCategoryRoute ? String(activeView) : 'all'}
          customerState={role === 'buyer' ? buyerProfile.state : undefined}
          locationCounts={locationCounts}
          totalActiveCount={activeNationwideListings.length}
        />
      )}

      <main className="flex-1 min-w-0">
        {activeView === 'home' && (
          <BuyerHome
            listings={resolvedListings}
            vendors={state.vendors}
            activeCampaigns={activeCampaigns}
            platformConfig={state.platformConfig}
            customerState={role === 'buyer' ? buyerProfile.state : undefined}
            catalogFilters={catalogFilters}
            onCatalogFiltersChange={setCatalogFilters}
            onSelectCategory={(cat) => {
              setCatalogFilters((prev) => ({ ...prev, brand: 'all' }));
              if (cat === 'all') handleNavigate('explore');
              else handleNavigate(cat);
            }}
            onSelectBrandCategory={(cat, brandFilter) => {
              setCatalogFilters({
                ...DEFAULT_CATALOG_TOOLBAR_FILTERS,
                brand: brandFilter,
              });
              handleNavigate(cat, { preserveBrandFilter: true });
            }}
            onSelectSpecialDiscovery={(discovery) => {
              setCatalogFilters({
                ...DEFAULT_CATALOG_TOOLBAR_FILTERS,
                specialDiscovery: discovery,
              });
              handleNavigate('explore', {
                preserveBrandFilter: true,
                preserveSpecialDiscovery: true,
              });
            }}
            onSelectDeals={() => handleNavigate('deals')}
            onSelectStarterPacks={() => handleNavigate('starter_packs')}
            onShopPreorders={() => {
              setCatalogFilters({
                ...DEFAULT_CATALOG_TOOLBAR_FILTERS,
                availability: 'preorder',
              });
              handleNavigate('explore');
            }}
            onSelectReadyStock={() => {
              setCatalogFilters({
                ...DEFAULT_CATALOG_TOOLBAR_FILTERS,
                availability: 'ready_stock',
              });
              handleNavigate('explore');
            }}
            onViewDetails={handleViewDetails}
            onQuickView={(item, el) => handleOpenQuickView(item, el, 'home')}
            onAddToCart={handleAddToCart}
            onOpenHowItWorks={() => setHowItWorksOpen(true)}
            onOpenBuyerProtection={() => setProtectionModalOpen(true)}
            onOpenInspectionEducationModal={() => setInspectionGuideOpen(true)}
            savedItemIds={savedItemIds}
            onToggleSave={handleToggleSave}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onNavigateToExplore={(cat) => handleNavigate(cat || 'explore')}
            onBrowseAllGuides={() => handleNavigate('resources')}
            onOpenArticle={(slug) => handleNavigate('resource_article', slug)}
          />
        )}

        {(activeView === 'explore' ||
          activeView === 'deals' ||
          activeView === 'starter_packs' ||
          isCategoryRoute) && (
          <ExploreView
            listings={resolvedListings}
            vendors={state.vendors}
            starterPacks={starterPacks}
            activeCampaigns={activeCampaigns}
            platformConfig={state.platformConfig}
            customerState={role === 'buyer' ? buyerProfile.state : undefined}
            initialCategory={isCategoryRoute ? (activeView as Category) : 'all'}
            dealsOnly={activeView === 'deals'}
            starterPacksOnly={activeView === 'starter_packs'}
            initialSearchQuery={searchQuery}
            catalogFilters={catalogFilters}
            onCatalogFiltersChange={setCatalogFilters}
            onSelectDealsRoute={() => handleNavigate('deals')}
            onSelectStarterPacksRoute={() => handleNavigate('starter_packs')}
            onSelectCategoryRoute={(cat) =>
              handleNavigate(cat === 'all' ? 'explore' : cat)
            }
            onViewDetails={handleViewDetails}
            onQuickView={(item, el) => handleOpenQuickView(item, el, 'explore')}
            onAddToCart={handleAddToCart}
            onAddStarterPackToCart={handleAddStarterPackToCart}
            onViewVendorStorefront={handleViewVendorStorefront}
            savedItemIds={savedItemIds}
            onToggleSave={handleToggleSave}
            onBack={handleUniversalBack}
          />
        )}

        {activeView === 'customise' && (
          <CustomiseView
            vendors={state.vendors}
            allListings={resolvedListings}
            viewerRole={role}
            onViewDetails={handleViewDetails}
            onAddToCart={(item) => handleAddToCart(item)}
            onOpenAuthModal={(mode = 'login', msg) => openAuthPrompt(mode, msg)}
            onOpenMyRequests={() => handleNavigate('profile', { subScreen: 'customise_requests' })}
            onBack={handleUniversalBack}
          />
        )}

        {activeView === 'product_details' && currentListing && (
          <ProductDetailsView
            listing={currentListing}
            allListings={resolvedListings}
            vendors={state.vendors}
            starterPacks={starterPacks}
            activeCampaigns={activeCampaigns}
            reviews={state.reviews}
            reviewerName={role !== 'visitor' ? buyerProfile.name : undefined}
            onSubmitReview={(review) =>
              setState((prev) => ({
                ...prev,
                reviews: [review, ...(prev.reviews || [])],
              }))
            }
            inspectionHours={state.platformConfig.inspectionHours}
            onBack={() => {
              setEditingCartItem(null);
              handleBackFromProductDetails();
            }}
            onAddToCart={handleAddToCart}
            onAddStarterPackToCart={handleAddStarterPackToCart}
            onBuyNow={handleBuyNow}
            onMessageSeller={handleMessageSeller}
            onViewVendorStorefront={handleViewVendorStorefront}
            editingCartItem={
              editingCartItem && editingCartItem.listing.id === currentListing.id
                ? editingCartItem
                : null
            }
            onSaveEditedCartItem={handleSaveEditedCartItem}
            onOpenHowItWorks={() => setHowItWorksOpen(true)}
            onOpenBuyerProtection={() => setProtectionModalOpen(true)}
            onOpenInspectionEducationModal={(cat?: string) => openInspectionGuide(cat)}
            isSaved={savedItemIds.includes(currentListing.id)}
            onToggleSave={handleToggleSave}
            onResetDemo={() => handleResetDemoData({ stayOnListingId: currentListing.id })}
          />
        )}

        {activeView === 'resources' && (
          <ResourcesHubView
            initialCategorySlug={activeResourceCategorySlug}
            onSelectCategorySlug={(slug) => {
              setActiveResourceCategorySlug(slug);
              if (typeof window !== 'undefined' && window.history?.pushState) {
                try {
                  const url = slug ? `/resources/category/${encodeURIComponent(slug)}` : '/resources';
                  window.history.pushState({ view: 'resources', categorySlug: slug }, '', url);
                } catch {
                  // ignore
                }
              }
            }}
            onOpenArticle={(slug) => handleNavigate('resource_article', slug)}
            onBackToMarketplace={() => handleNavigate('home')}
          />
        )}

        {activeView === 'resource_article' && activeResourceArticleSlug && (
          <ArticleDetailView
            slug={activeResourceArticleSlug}
            vendors={state.vendors}
            savedItemIds={savedItemIds}
            onToggleSave={handleToggleSave}
            onViewListing={handleViewDetails}
            onQuickView={(item, el) => handleOpenQuickView(item, el, 'article')}
            onAddToCart={handleAddToCart}
            onOpenArticle={(slug) => handleNavigate('resource_article', slug)}
            onBackToResources={(catSlug) => handleNavigate('resources', catSlug)}
            onBackToMarketplace={() => handleNavigate('home')}
          />
        )}

        {activeView === 'vendors' && (
          <VendorsDirectoryView
            vendors={state.vendors}
            onSelectVendor={handleViewVendorStorefront}
            onBackToMarketplace={handleUniversalBack}
            followedVendorIds={state.followedVendorIds || []}
            onToggleFollowVendor={handleToggleFollowVendor}
          />
        )}

        {activeView === 'vendor_storefront' && currentVendor && (
          <PublicVendorStorefront
            vendor={currentVendor}
            listings={resolvedListings}
            starterPacks={starterPacks}
            platformConfig={state.platformConfig}
            canEditStorefront={role === 'seller_approved' && currentVendor.id === primaryVendor.id}
            onStorefrontUpdated={() => void refreshStateFromServer()}
            onBack={handleUniversalBack}
            onViewDetails={handleViewDetails}
            onQuickView={(item, el) => handleOpenQuickView(item, el, 'storefront')}
            onAddToCart={handleAddToCart}
            onAddStarterPackToCart={handleAddStarterPackToCart}
            savedItemIds={savedItemIds}
            onToggleSave={handleToggleSave}
            onMessageVendor={handleMessageSeller}
            isFollowing={(state.followedVendorIds || []).includes(currentVendor.id)}
            onToggleFollow={handleToggleFollowVendor}
          />
        )}

        {activeView === 'messages' && role !== 'visitor' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-8 space-y-4">
            <button
              type="button"
              onClick={handleUniversalBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#211B2B] hover:text-[#A981FF]"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <UnifiedTransactionChat
              viewerRole={
                role === 'admin' ? 'admin' : role === 'seller_approved' ? 'vendor' : 'buyer'
              }
              viewerId={
                role === 'seller_approved'
                  ? primaryVendor.id
                  : role === 'admin'
                  ? 'admin-1'
                  : buyerProfile.id
              }
              conversations={
                role === 'admin'
                  ? state.conversations
                  : role === 'seller_approved'
                  ? state.conversations.filter((c) => c.vendorId === primaryVendor.id)
                  : state.conversations.filter((c) => c.buyerId === buyerProfile.id)
              }
              orders={state.orders}
              paymentHolds={state.paymentHolds}
              disputes={state.disputes}
              warrantyClaims={state.warrantyClaims || []}
              restrictedUserIds={state.restrictedMessagingUserIds || []}
              initialConversationId={selectedConversationId}
              initialOpenDisputeForm={openDisputeInChatFlag}
              onSendMessage={handleSendMessage}
              onFlagOffPlatform={handleFlagOffPlatform}
              onReportAttachment={handleReportAttachment}
              onBuyProduct={(listingId) => {
                const target = state.listings.find((l) => l.id === listingId);
                if (target) handleBuyNow(target);
              }}
              onViewProduct={(listingId) => {
                const target = state.listings.find((l) => l.id === listingId);
                if (target) handleViewDetails(target);
              }}
              onViewOrder={handleOpenOrderDetail}
              onViewVendorStorefront={handleViewVendorStorefront}
              onConfirmReceipt={handleConfirmReceipt}
              onAcceptOrder={handleAcceptOrder}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onOpenDispute={handleOpenDispute}
              onAdminUpdateDispute={handleAdminUpdateDispute}
              onAdminResolveDispute={handleAdminResolveDispute}
              onSubmitReport={handleSubmitReport}
              onOpenPolicyCentre={() => setPolicyModalSlug('about-urplug')}
            />
          </div>
        )}

        {activeView === 'profile' && role === 'buyer' && (
          <CustomerProfileView
            orders={state.orders.filter((o) => o.buyerId === buyerProfile.id)}
            warrantyClaims={(state.warrantyClaims || []).filter(
              (c) => c.buyerId === buyerProfile.id
            )}
            followedVendorIds={state.followedVendorIds || []}
            paymentHolds={state.paymentHolds.filter((h) => h.buyerId === buyerProfile.id)}
            conversations={state.conversations.filter((c) => c.buyerId === buyerProfile.id)}
            disputes={state.disputes.filter((d) => d.buyerId === buyerProfile.id)}
            savedDevices={savedDevices}
            wishlistItems={state.wishlistItems || []}
            vendors={state.vendors}
            onToggleSave={handleToggleSave}
            onUpdateWishlistPrefs={handleUpdateWishlistPrefs}
            onAddToCart={handleAddToCart}
            onToggleFollowVendor={handleToggleFollowVendor}
            savedAddresses={savedAddresses}
            onAddSavedAddress={handleSaveAddress}
            listings={resolvedListings}
            auditLog={state.auditLog}
            buyerId={buyerProfile.id}
            buyerName={buyerProfile.name}
            buyerEmail={buyerProfile.email}
            buyerPhone={buyerProfile.phone}
            buyerState={buyerProfile.state}
            ninThresholdNaira={state.ninThresholdConfig?.thresholdNaira}
            onUpdateBuyerProfile={({ name, email, phone, state: nextState }) => {
              const normalized = normalizeNigerianState(nextState);
              setBuyerProfile((prev) => ({
                ...prev,
                name,
                email: email || prev.email,
                phone,
                state: normalized,
              }));
              setCheckoutDraft((prev) => ({ ...prev, stateName: normalized }));
            }}
            inspectionHours={state.platformConfig.inspectionHours}
            initialSubScreen={customerSubScreen}
            initialConversationId={selectedConversationId}
            initialOpenDisputeForm={openDisputeInChatFlag}
            onNavigate={handleNavigate}
            onOpenOrderDetail={handleOpenOrderDetail}
            onOpenGiftRecipientPortal={handleOpenGiftRecipientPortal}
            onSendMessage={handleSendMessage}
            onOpenDispute={handleOpenDispute}
            onConfirmReceipt={handleConfirmReceipt}
            onAcceptOrder={handleAcceptOrder}
            onViewProductDetails={handleViewDetails}
            onViewVendorStorefront={handleViewVendorStorefront}
            onSubmitReport={handleSubmitReport}
            onOpenProtectionModal={() => setProtectionModalOpen(true)}
            onOpenHowItWorksModal={() => setHowItWorksOpen(true)}
            onOpenInspectionEducationModal={() => setInspectionGuideOpen(true)}
            onOpenPolicyCentre={(slug) => setPolicyModalSlug(slug || 'about-urplug')}
            initialCustomerSession={authSession?.user}
            onProfileSync={() => void refreshStateFromServer()}
            onSignOut={handleSignOut}
            onBack={handleUniversalBack}
          />
        )}

        {activeView === 'order_details' && currentOrder && (
          <OrderDetailView
            order={currentOrder}
            siblingSubOrders={
              currentOrder.parentOrderId
                ? state.orders.filter((o) => o.parentOrderId === currentOrder.parentOrderId)
                : []
            }
            paymentHold={state.paymentHolds.find((h) => h.orderId === currentOrder.id)}
            dispute={state.disputes.find((d) => d.orderId === currentOrder.id)}
            warrantyClaims={state.warrantyClaims || []}
            recipientComplaints={state.recipientComplaints || []}
            viewerRole={
              role === 'admin' ? 'admin' : role === 'seller_approved' ? 'vendor' : 'buyer'
            }
            onBack={() => {
              if (viewHistory.length > 0) {
                handleUniversalBack();
              } else if (role === 'admin') {
                setActiveView('admin_dashboard');
              } else if (role === 'seller_approved') {
                setVendorTab('orders');
                setActiveView('seller_dashboard');
                pushVendorHistoryPath('orders');
              } else {
                setCustomerSubScreen('orders');
                setActiveView('profile');
              }
            }}
            onSelectOrder={(orderId) => setSelectedOrderId(orderId)}
            onOpenChat={(orderId) => {
              const conv = state.conversations.find((c) => c.orderId === orderId);
              handleNavigate('messages', { conversationId: conv?.id, openDisputeForm: false });
            }}
            onUpdateStatus={handleUpdateOrderStatus}
            onConfirmReceipt={handleConfirmReceipt}
            onAcceptOrder={handleAcceptOrder}
            onOpenDisputeInChat={(orderId) => {
              const conv = state.conversations.find((c) => c.orderId === orderId);
              handleNavigate('messages', { conversationId: conv?.id, openDisputeForm: true });
            }}
            onResendDeliveryPin={handleResendDeliveryPin}
            onSetAlternativeRecipient={handleSetAlternativeRecipient}
            onSubmitWarrantyClaim={handleSubmitWarrantyClaim}
            onReportDeliveryProblem={handleReportDeliveryProblem}
            onViewVendorStorefront={handleViewVendorStorefront}
            onViewProduct={(listingId) => {
              const target = state.listings.find((l) => l.id === listingId);
              if (target) handleViewDetails(target);
            }}
            onOpenGiftRecipientPortal={handleOpenGiftRecipientPortal}
            onOpenPolicyCentre={() => setPolicyModalSlug('about-urplug')}
            onOpenHelp={() => {
              if (role === 'buyer') {
                setCustomerSubScreen('help');
                commitViewTransition('profile');
              } else {
                setProtectionModalOpen(true);
              }
            }}
            onOpenInspectionGuide={(cat) => openInspectionGuide(cat)}
            onPreorderUpdated={() => void refreshStateFromServer()}
          />
        )}

        {activeView === 'gift_recipient_portal' && activeGiftPortal && (
          <GiftRecipientPortalView
            orderId={activeGiftPortal.orderId}
            recipientToken={activeGiftPortal.rtok}
            state={state}
            onSubmitRecipientComplaint={handleSubmitRecipientComplaint}
            onBackToMarketplace={() => {
              setActiveGiftPortal(null);
              if (typeof window !== 'undefined' && window.history?.replaceState) {
                try {
                  window.history.replaceState({}, '', window.location.pathname);
                } catch {
                  // ignore
                }
              }
              setActiveView('home');
            }}
          />
        )}

        {activeView === 'seller_dashboard' && role === 'seller_approved' && (
          <SellerDashboard
            activeTab={vendorTab}
            onTabChange={(tab) => {
              setVendorTab(tab);
              setIsNewVendorProduct(false);
              setSelectedVendorProductId(null);
              if (tab !== 'messages') {
                setSelectedConversationId(undefined);
              }
              pushVendorHistoryPath(tab);
            }}
            isNewProductRoute={isNewVendorProduct}
            selectedProductId={selectedVendorProductId}
            selectedThreadId={selectedConversationId}
            onNewProductRoute={() => {
              setVendorTab('products');
              setIsNewVendorProduct(true);
              setSelectedVendorProductId(null);
              pushVendorHistoryPath('products', { isNewProduct: true });
            }}
            onSelectProductRoute={(productId) => {
              setVendorTab('products');
              setIsNewVendorProduct(false);
              setSelectedVendorProductId(productId);
              if (productId) {
                pushVendorHistoryPath('products', { productId });
              } else {
                pushVendorHistoryPath('products');
              }
            }}
            onSelectThreadRoute={(threadId) => {
              setSelectedConversationId(threadId);
              pushVendorHistoryPath('messages', { threadId });
            }}
            onRefreshState={() => void refreshStateFromServer()}
            vendor={primaryVendor}
            listings={state.listings}
            orders={state.orders}
            paymentHolds={state.paymentHolds}
            conversations={state.conversations}
            disputes={state.disputes}
            platformConfig={state.platformConfig}
            feeConfig={state.feeConfig}
            policies={state.policies}
            evidenceBatches={state.evidenceBatches}
            listingWishlistCounts={state.listingWishlistCounts || {}}
            auditLog={state.auditLog}
            onUpdateVendor={(updated: VendorStorefront) =>
              setState((prev) => {
                const prevVendor = prev.vendors.find((v) => v.id === updated.id);
                const bankUpdated =
                  updated.payoutBankAccount &&
                  (updated.payoutBankAccount.accountNumber !==
                    prevVendor?.payoutBankAccount?.accountNumber ||
                    updated.payoutBankAccount.bankName !==
                      prevVendor?.payoutBankAccount?.bankName);
                const normalizedState = updated.state
                  ? normalizeNigerianState(updated.state)
                  : prevVendor?.state || inferStateFromLocationText(updated.location);
                const nextVendor: VendorStorefront = {
                  ...updated,
                  state: normalizedState,
                };
                return {
                  ...prev,
                  vendors: prev.vendors.map((v) => (v.id === updated.id ? nextVendor : v)),
                  listings: prev.listings.map((l) =>
                    l.sellerId === updated.id ? { ...l, sellerState: normalizedState } : l
                  ),
                  auditLog: bankUpdated
                    ? [
                        {
                          id: `aud-${Date.now()}`,
                          timestamp: new Date().toISOString(),
                          actorRole: 'seller_approved',
                          actorName: updated.name,
                          actionType: 'admin_config_changed',
                          entityRef: updated.vendorNumber || updated.id,
                          details: `Updated payout bank account (${updated.payoutBankAccount?.bankName} · ${updated.payoutBankAccount?.accountNumber}).`,
                        },
                        ...prev.auditLog,
                      ]
                    : prev.auditLog,
                };
              })
            }
            onAddListing={async (newListing: DeviceListing) => {
              if (getAuthSessionToken()) {
                const res = await createVendorListingApi(newListing);
                if (!res.ok) {
                  console.error(res.error || 'Failed to save listing to server. Please check all fields.');
                  return;
                }
                await refreshStateFromServer();
                return;
              }
              setState((prev) => ({
                ...prev,
                listings: [newListing, ...prev.listings],
                auditLog: [
                  {
                    id: `aud-${Date.now()}`,
                    timestamp: new Date().toISOString(),
                    actorRole: 'seller_approved',
                    actorName: primaryVendor.name,
                    actionType: 'listing_updated',
                    entityRef: newListing.batchReference || newListing.id,
                    details: `Published listing "${newListing.title}" at ₦${newListing.price.toLocaleString('en-NG')}.`,
                  },
                  ...prev.auditLog,
                ],
              }));
            }}
            onAddMultipleListings={async (newListings: DeviceListing[]) => {
              if (getAuthSessionToken() && newListings.length > 0) {
                const results = await Promise.all(
                  newListings.map((l) => createVendorListingApi(l))
                );
                const failed = results.filter((r) => !r.ok);
                await refreshStateFromServer();
                if (failed.length > 0) {
                  return {
                    ok: false,
                    error: failed[0]?.error || `${failed.length} item(s) could not be saved.`,
                    savedCount: results.length - failed.length,
                  };
                }
                return { ok: true, savedCount: results.length };
              }
              setState((prev) => ({
                ...prev,
                listings: [...newListings, ...prev.listings],
                auditLog: [
                  {
                    id: `aud-${Date.now()}`,
                    timestamp: new Date().toISOString(),
                    actorRole: 'seller_approved',
                    actorName: primaryVendor.name,
                    actionType: 'listing_updated',
                    entityRef: newListings[0]?.batchReference || primaryVendor.id,
                    details: `Bulk uploaded ${newListings.length} accessory/gadget item(s): ${newListings
                      .map((l) => l.title)
                      .slice(0, 3)
                      .join(', ')}${newListings.length > 3 ? '…' : ''}.`,
                  },
                  ...prev.auditLog,
                ],
              }));
              return { ok: true, savedCount: newListings.length };
            }}
            onUpdateListing={(id, updates, reason) => {
              setState((prev) => updateListingSafely(prev, id, updates, reason));
              if (getAuthSessionToken()) {
                void updateVendorListingApi(id, { ...updates, reason }).then(() =>
                  refreshStateFromServer()
                );
              }
            }}
            onAddEvidenceBatch={(batch: ForeignUseEvidenceBatch) =>
              setState((prev) => ({
                ...prev,
                evidenceBatches: [batch, ...prev.evidenceBatches],
              }))
            }
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onArrangeDispatch={handleArrangeDispatch}
            onVerifyDeliveryCode={handleVerifyDeliveryCode}
            onMarkDeliveryFailed={handleMarkDeliveryFailed}
            warrantyClaims={state.warrantyClaims || []}
            restrictedUserIds={state.restrictedMessagingUserIds || []}
            onRespondWarrantyClaim={handleRespondWarrantyClaim}
            onFlagOffPlatform={handleFlagOffPlatform}
            onAcceptVendorAgreement={handleAcceptVendorAgreement}
            onOpenPolicyCentre={(slug) => setPolicyModalSlug(slug || 'vendor-agreement')}
            onOpenOrderDetail={handleOpenOrderDetail}
            onViewListingDetails={handleViewDetails}
            onSendMessage={handleSendMessage}
            onViewPublicStorefront={handleViewVendorStorefront}
            onReorderListings={(nextListings: DeviceListing[]) =>
              setState((prev) => ({ ...prev, listings: nextListings }))
            }
            onSubmitReport={handleSubmitReport}
            onSignOut={handleSignOut}
          />
        )}

        {activeView === 'seller_dashboard' && role === 'seller_pending' && (
          <PendingSellerView
            verificationState={state.pendingSellerState}
            onOpenHowItWorks={() => setHowItWorksOpen(true)}
            onRefreshState={refreshStateFromServer}
            onUpdateSocialVerification={handleUpdatePendingSocialVerification}
          />
        )}

        {activeView === 'seller_dashboard' &&
          role !== 'seller_approved' &&
          role !== 'seller_pending' && (
            <section
              data-testid="vendor-workspace-access-gate"
              className="max-w-xl mx-auto px-4 sm:px-6 py-16"
            >
              <div className="bg-white rounded-2xl border border-[#EAE6F0] p-6 sm:p-8 shadow-sm text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] flex items-center justify-center mx-auto">
                  <Store className="w-6 h-6 text-[#A981FF]" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-lg sm:text-xl font-semibold text-[#30102F]">
                    {role === 'visitor'
                      ? 'Vendor Account Sign-In Required'
                      : 'Vendor Portal Access Requires a Vendor Account'}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#4A4356] leading-relaxed">
                    {role === 'visitor'
                      ? 'Sign in with your approved UrPlug vendor account to manage listings, actual device units, orders, and Bachs payouts.'
                      : role === 'admin'
                        ? 'You are currently signed in to UrPlug Support & Governance. Switch to a vendor account to open the Vendor Portal, or return to the Admin Console.'
                        : 'You are currently signed in with a Customer account. Switch to an approved vendor account to manage storefront inventory and orders.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      openAuthPrompt(
                        'login',
                        'Sign in with a vendor account to open the Vendor Portal.',
                        (nextRole) => {
                          if (nextRole === 'seller_approved' || nextRole === 'seller_pending') {
                            setVendorTab('overview');
                            setIsNewVendorProduct(false);
                            setSelectedVendorProductId(null);
                            setActiveView('seller_dashboard');
                            pushVendorHistoryPath('overview');
                          }
                        }
                      );
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs sm:text-sm font-medium transition-colors"
                  >
                    {role === 'visitor' ? 'Sign In to Vendor Portal' : 'Switch to Vendor Account'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewVendorProduct(false);
                      setSelectedVendorProductId(null);
                      if (role === 'admin') {
                        commitViewTransition('admin_dashboard');
                      } else {
                        commitViewTransition('home');
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-[#30102F] text-xs sm:text-sm font-medium transition-colors"
                  >
                    {role === 'admin' ? 'Return to Admin Console' : 'Back to Marketplace'}
                  </button>
                </div>
              </div>
            </section>
          )}

        {activeView === 'admin_dashboard' && role === 'admin' && (
          <AdminDashboard
            state={state}
            currentUserUid={authSession?.user.uid}
            staffProfile={authSession?.staffProfile}
            adminName={authSession?.user.name || DEMO_ADMIN_CREDENTIALS.name}
            onRefreshState={refreshStateFromServer}
            onSendMessage={handleSendMessage}
            onAdminUpdateDispute={handleAdminUpdateDispute}
            onAdminResolveDispute={handleAdminResolveDispute}
            onConfigureAdmin={handleConfigureAdmin}
            onAdminUpdateFees={handleAdminUpdateFees}
            onAdminUpdateDeliveryConfig={handleAdminUpdateDeliveryConfig}
            onAdminSavePolicy={handleAdminSavePolicy}
            onAdminOverrideDelivery={handleAdminOverrideDelivery}
            onAdminVerifyVendor={handleAdminVerifyVendor}
            onAdminModerateFlag={handleAdminModerateFlag}
            onAdminUpdateWarrantyConfig={handleAdminUpdateWarrantyConfig}
            onAdminUpdateWarrantyClaim={handleAdminUpdateWarrantyClaim}
            onOpenPolicyCentre={(slug) => setPolicyModalSlug(slug || 'about-urplug')}
            onViewOrder={handleOpenOrderDetail}
            onExitAdmin={handleSignOut}
          />
        )}

        {activeView === 'admin_dashboard' && role !== 'admin' && (
          <section
            data-testid="admin-workspace-access-gate"
            className="max-w-xl mx-auto px-4 sm:px-6 py-16"
          >
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-6 sm:p-8 shadow-sm text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] flex items-center justify-center mx-auto">
                <ShieldCheck className="w-6 h-6 text-[#A981FF]" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg sm:text-xl font-semibold text-[#30102F]">
                  Administrator Credentials Required
                </h1>
                <p className="text-xs sm:text-sm text-[#4A4356] leading-relaxed">
                  UrPlug Support &amp; Governance is restricted to authorized staff accounts.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    openAuthPrompt(
                      'login',
                      'Administrator credentials are required to open UrPlug Support & Governance.',
                      (nextRole) => {
                        if (nextRole === 'admin') commitViewTransition('admin_dashboard');
                      }
                    );
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs sm:text-sm font-medium transition-colors"
                >
                  Sign In as Staff
                </button>
                <button
                  type="button"
                  onClick={() => commitViewTransition('home')}
                  className="px-4 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-[#30102F] text-xs sm:text-sm font-medium transition-colors"
                >
                  Back to Marketplace
                </button>
              </div>
            </div>
          </section>
        )}
      </main>

      {!(
        (activeView === 'admin_dashboard' && role === 'admin') ||
        (activeView === 'seller_dashboard' &&
          (role === 'seller_approved' || role === 'seller_pending')) ||
        (role === 'seller_approved' && activeView === 'order_details')
      ) && (
        <Footer
          onNavigate={handleNavigate}
          onOpenHowItWorks={() => setHowItWorksOpen(true)}
          onOpenBuyerProtection={() => setProtectionModalOpen(true)}
          onOpenInspectionEducationModal={() => setInspectionGuideOpen(true)}
          onOpenPolicyCentre={(slug) => setPolicyModalSlug(slug || 'about-urplug')}
          hideTopTrustBanner={shouldHideFooterTrustStack(activeView)}
          brandConfig={state.brandConfig}
        />
      )}

      {/* Cart & Checkout */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        listings={resolvedListings}
        vendors={state.vendors}
        starterPacks={starterPacks}
        feeConfig={state.feeConfig}
        deliveryConfig={state.deliveryConfig}
        undoRemovedItem={undoRemovedItem}
        onUndoRemove={handleUndoRemoveCartItem}
        onRemoveItem={handleRemoveCartItem}
        onUpdateQuantity={handleUpdateCartQuantity}
        onEditItem={handleEditCartItem}
        onContinueShopping={() => {
          setIsCartOpen(false);
          handleNavigate('explore');
        }}
        onQuickNavigate={(view) => {
          setIsCartOpen(false);
          handleNavigate(view);
        }}
        onOpenFeeInfo={() => setProtectionModalOpen(true)}
        onProceedToCheckout={handleProceedCartCheckout}
      />

      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        onBackToShopping={() => {
          setIsCheckoutOpen(false);
          handleNavigate('explore');
        }}
        viewerRole={role}
        isDemoMode={showDemoControls}
        draft={checkoutDraft}
        onDraftChange={setCheckoutDraft}
        onQuickOtpComplete={({ name, phone }) => {
          setRole('buyer');
          setBuyerProfile((prev) => ({
            ...prev,
            name: name || prev.name,
            phone: phone || prev.phone,
          }));
        }}
        cartItems={cartItems}
        directListing={directCheckout.listing}
        directAccessories={directCheckout.accessories}
        directVariation={directCheckout.variation}
        directUnitId={directCheckout.unitId}
        listings={resolvedListings}
        vendors={state.vendors}
        feeConfig={state.feeConfig}
        deliveryConfig={state.deliveryConfig}
        ninThresholdConfig={state.ninThresholdConfig}
        customerNinStatus={authSession?.user?.ninStatus}
        customerVerifiedLegalName={authSession?.user?.verifiedLegalName}
        onProfileSync={() => void refreshStateFromServer()}
        savedAddresses={savedAddresses}
        onSaveAddress={handleSaveAddress}
        inspectionHours={state.platformConfig.inspectionHours}
        buyerInfo={buyerProfile}
        onMultiVendorOrderCompleted={handleMultiVendorOrderCompleted}
        onOpenOrderChat={(convId) => {
          setIsCheckoutOpen(false);
          setSelectedConversationId(convId);
          setOpenDisputeInChatFlag(false);
          commitViewTransition('messages');
        }}
        onViewOrderDetail={(orderId) => {
          setIsCheckoutOpen(false);
          handleOpenOrderDetail(orderId);
        }}
        onOpenGiftRecipientPortal={handleOpenGiftRecipientPortal}
        onOpenFeeInfo={() => setProtectionModalOpen(true)}
      />

      {/* Live Search Overlay */}
      <LiveSearchOverlay
        isOpen={isSearchOverlayOpen}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        onClose={() => setIsSearchOverlayOpen(false)}
        listings={resolvedListings}
        vendors={state.vendors}
        platformConfig={state.platformConfig}
        onViewDetails={handleViewDetails}
        onQuickView={(item, el) => handleOpenQuickView(item, el, 'search')}
        onSelectVendor={handleViewVendorStorefront}
        onAddToCart={handleAddToCart}
        savedItemIds={savedItemIds}
        onToggleSave={handleToggleSave}
        followedVendorIds={state.followedVendorIds || []}
        onToggleFollowVendor={handleToggleFollowVendor}
      />

      {/* Modals */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAuthAction(null);
          setAuthContextMessage(undefined);
        }}
        onAuthSessionEstablished={handleAuthSessionEstablished}
        onLoginSuccess={handleLoginSuccess}
        onVendorAgreementAccepted={({
          vendorName,
          agreementVersion,
          declarationsAccepted,
          finalConsentAccepted,
          state: vendorState,
          socialLinks,
          alternativeManualVerification,
          alternativeManualReason,
        }) => {
          const termsPolicy = (state.policies || []).find((p) => p.slug === 'vendor-agreement');
          const vendorRegId = `vendor-reg-${Date.now()}`;
          setState((prev) => {
            const withPending = {
              ...prev,
              pendingSellerState: {
                ...prev.pendingSellerState,
                businessName: vendorName || prev.pendingSellerState.businessName,
                state: vendorState || prev.pendingSellerState.state,
                socialLinks:
                  socialLinks && socialLinks.length > 0
                    ? socialLinks
                    : prev.pendingSellerState.socialLinks,
                socialVerificationStatus: 'Under Review' as const,
                alternativeManualVerification: Boolean(alternativeManualVerification),
                alternativeManualReason,
              },
            };
            return recordVendorAgreementAcceptance(withPending, {
              vendorId: vendorRegId,
              vendorName,
              agreementVersion,
              policyVersion: termsPolicy?.currentVersion || '1.0',
              declarationsAccepted,
              finalConsentAccepted,
            });
          });
          void recordVendorAgreementAcceptApi({
            vendorId: vendorRegId,
            vendorName,
            agreementVersion,
            policyVersion: termsPolicy?.currentVersion || '1.0',
            declarationsAccepted,
            finalConsentAccepted,
          });
        }}
        onOpenPolicyCentre={(slug) => setPolicyModalSlug(slug || 'vendor-agreement')}
        initialMode={authModalMode}
        contextMessage={authContextMessage}
        onResetDemoData={handleResetDemoData}
      />

      <HowItWorksModal
        isOpen={howItWorksOpen}
        onClose={() => setHowItWorksOpen(false)}
        inspectionHours={state.platformConfig.inspectionHours}
      />

      <BuyerProtectionModal
        isOpen={protectionModalOpen}
        onClose={() => setProtectionModalOpen(false)}
        inspectionHours={state.platformConfig.inspectionHours}
        customerFeeRate={state.feeConfig?.customerFeeRate ?? BUYER_FEE_RATE}
        onOpenPolicyCentre={(slug) => {
          setProtectionModalOpen(false);
          setPolicyModalSlug(slug || 'customer-platform-service-fee-policy');
        }}
      />

      <InspectionEducationModal
        isOpen={inspectionGuideOpen}
        onClose={() => setInspectionGuideOpen(false)}
        defaultTab={inspectionGuideDefaultTab}
        inspectionHours={state.platformConfig.inspectionHours}
      />

      <PolicyCentreModal
        isOpen={policyModalSlug !== null}
        onClose={() => setPolicyModalSlug(null)}
        policies={state.policies || []}
        initialSlug={policyModalSlug || undefined}
      />

      <WishlistModal
        isOpen={wishlistModalOpen}
        onClose={() => setWishlistModalOpen(false)}
        currentRole={role}
        savedItemIds={savedItemIds}
        wishlistItems={state.wishlistItems || []}
        listings={resolvedListings}
        vendors={state.vendors}
        followedVendorIds={state.followedVendorIds || []}
        onToggleSave={handleToggleSave}
        onUpdatePrefs={handleUpdateWishlistPrefs}
        onAddToCart={handleAddToCart}
        onViewDetails={handleViewDetails}
        onViewVendorStorefront={handleViewVendorStorefront}
        onToggleFollowVendor={handleToggleFollowVendor}
        onRefreshAlerts={handleRefreshNotifications}
        onOpenAuthModal={(mode, msg) => openAuthPrompt(mode, msg)}
      />

      <ProductQuickViewModal
        listing={
          quickViewListing
            ? resolvedListings.find((l) => l.id === quickViewListing.id) || quickViewListing
            : null
        }
        isOpen={quickViewListing !== null}
        entrySource={quickViewSource}
        vendors={state.vendors}
        activeCampaigns={activeCampaigns}
        isSaved={quickViewListing ? savedItemIds.includes(quickViewListing.id) : false}
        onClose={() => setQuickViewListing(null)}
        onViewDetails={handleViewDetails}
        onAddToCart={(item, accessories, variation) =>
          handleAddToCart(item, accessories, variation)
        }
        onToggleSave={handleToggleSave}
        onViewVendorStorefront={handleViewVendorStorefront}
        returnFocusRef={quickViewTriggerRef}
      />

      {/* Floating Demo Controls (hidden from ordinary production customers) */}
      {showDemoControls && (
      <DemoControlsBar
        currentRole={role}
        activeView={activeView}
        onSelectRole={(nextRole) => void handleDemoRoleSwitch(nextRole)}
        orders={state.orders}
        onSimulatePayment={(orderId) => setState((prev) => simulatePayment(prev, orderId))}
        onSimulateDispatch={(orderId) => setState((prev) => simulateDispatch(prev, orderId))}
        onSimulateDelivery={(orderId) =>
          setState((prev) => confirmPhysicalDeliveryOrReceipt(prev, orderId, 'courier'))
        }
        onConfirmReceipt={handleConfirmReceipt}
        onAdvanceInspectionTimer={(orderId, secs) =>
          setState((prev) => advanceInspectionTimer(prev, orderId, secs))
        }
        onOpenDisputeDemo={(orderId) => {
          const conv = state.conversations.find((c) => c.orderId === orderId);
          setState((prev) =>
            openDisputeInChat(prev, {
              orderId,
              conversationId: conv?.id || '',
              reason: 'Device not working as advertised',
              description: 'Demo problem report opened for inspection review.',
              requestedResolution: 'Full Refund to Customer',
            }).state
          );
        }}
        onSimulateAdminResponse={(orderId) => {
          const dsp = state.disputes.find((d) => d.orderId === orderId);
          if (!dsp) return;
          setState((prev) =>
            adminJoinDisputeAndUpdate(prev, {
              disputeId: dsp.id,
              adminName: DEMO_ADMIN_CREDENTIALS.name,
              newStatus: 'Under Review',
              publicMessage:
                'UrPlug Support has joined this chat and paused vendor settlement while reviewing your photos and device record.',
              internalNote: 'Admin triage initiated via Demo Controls.',
            })
          );
        }}
        onResolveDisputeDemo={(orderId, decision) => {
          const dsp = state.disputes.find((d) => d.orderId === orderId);
          if (!dsp) return;
          setState((prev) =>
            adminResolveDispute(prev, {
              disputeId: dsp.id,
              adminName: DEMO_ADMIN_CREDENTIALS.name,
              decision,
              outcomeSummary:
                decision === 'refund_buyer'
                  ? 'Full refund approved to customer.'
                  : 'Payout approved for release to vendor.',
            })
          );
        }}
        onCompleteSettlement={(orderId) =>
          setState((prev) =>
            completeOrderSettlement(prev, orderId, 'Demo settlement completed cleanly')
          )
        }
        onSimulateWarrantyClaimDemo={(orderId) =>
          setState((prev) =>
            submitWarrantyClaim(prev, {
              orderId,
              buyerId: buyerProfile.id,
              buyerName: buyerProfile.name,
              issueCategory: 'Display or touch malfunction',
              description:
                'Demo warranty claim: touch digitizer freezes intermittently along the right edge after 14 days of use.',
              attachmentNames: ['touch_test_video.mp4'],
            }).state
          )
        }
        onSimulateModerationFlagDemo={() =>
          setState((prev) =>
            flagOffPlatformAttempt(prev, {
              userId: buyerProfile.id,
              userName: buyerProfile.name,
              userRole: 'buyer',
              orderId: state.orders[0]?.id,
              orderNumber: state.orders[0]?.orderNumber,
              conversationId: state.conversations[0]?.id,
              contentType: 'chat_text',
              flaggedContent: 'Demo Flag: Pay directly to 0123456789 OPay account outside escrow.',
              triggers: ['Direct bank transfer request', 'Off-platform payment bypass'],
              riskLevel: 'HIGH',
            }).state
          )
        }
        onResetDemoData={handleResetDemoData}
      />
      )}

      {pendingReacceptance && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Updated ${pendingReacceptance.title}`}
          data-testid="legal-reacceptance-modal"
          className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-white rounded-2xl border border-[#EAE6F0] max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-[#EAE6F0] bg-[#FAF9FC]">
              <h2 className="text-sm sm:text-base font-semibold text-[#211B2B]">
                Updated Legal Agreement: {pendingReacceptance.title}
              </h2>
              <p className="text-xs text-[#716B7B] mt-0.5">
                Version {pendingReacceptance.publishedVersionNumber} · Effective{' '}
                {pendingReacceptance.effectiveDateLabel}. Review and confirm acceptance to continue with updated terms.
              </p>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              {pendingReacceptance.version ? (
                <LegalMarkdownViewer markdown={pendingReacceptance.version.markdownContent} />
              ) : (
                <p className="text-xs text-[#4A4356]">
                  Updated terms are published in the UrPlug Policy Centre.
                </p>
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-[#EAE6F0] bg-[#FAF9FC] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingReacceptance(null)}
                className="px-4 py-2 rounded-xl border border-[#EAE6F0] bg-white text-xs font-medium text-[#4A4356]"
              >
                Remind Me Later
              </button>
              <button
                type="button"
                disabled={acceptingLegalDoc}
                onClick={() => {
                  setAcceptingLegalDoc(true);
                  void acceptLegalDocumentApi({
                    documentId: pendingReacceptance.documentId,
                    versionId: pendingReacceptance.publishedVersionId,
                    subjectRole:
                      role === 'seller_approved' || role === 'seller_pending' ? 'vendor' : 'customer',
                    context: 'reacceptance',
                  }).then(() => {
                    setAcceptingLegalDoc(false);
                    setPendingReacceptance(null);
                  });
                }}
                className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white text-xs font-semibold disabled:opacity-50"
              >
                {acceptingLegalDoc ? 'Recording...' : 'Accept Updated Terms'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
