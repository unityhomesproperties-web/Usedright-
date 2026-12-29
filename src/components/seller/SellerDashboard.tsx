import React, { useEffect, useMemo, useState } from 'react';
import {
  Cake,
  Store,
  PlusCircle,
  Package,
  FileCheck,
  ShieldCheck,
  Tag,
  Truck,
  Settings,
  CheckCircle2,
  AlertOctagon,
  Clock,
  Globe,
  Edit3,
  Megaphone,
  MessageSquare,
  Star,
  CreditCard,
  LayoutGrid,
  ClipboardList,
  LogOut,
  ExternalLink,
  X,
  Lock,
  Plus,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Pause,
  Play,
  Layers,
  Landmark,
  Gift,
  Activity,
  MapPin,
  BookOpen,
  KeyRound,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import { VendorToolGraphic, VendorToolGraphicKey } from '../common/TrustGraphics';
import {
  isOrderActionRequiredForVendor,
  matchesVendorOrderQueue,
  type VendorOrderQueueFilter,
} from '../../utils/fulfilmentEngine';
import {
  inferStateFromLocationText,
  NIGERIAN_COMMERCIAL_HUBS,
  normalizeNigerianState,
} from '../../utils/nigerianStates';
import {
  AuditLogEntry,
  CatalogueModelRequestDto,
  Category,
  CosmeticGrade,
  CustomiseRequestDto,
  CustomiseServiceDto,
  DeviceCondition,
  DeviceListing,
  DisputeRecord,
  ForeignUseEvidenceBatch,
  FunctionalTestStatus,
  MessageConversation,
  Order,
  OrderStatus,
  PaymentHold,
  PlatformConfig,
  PlatformFeeConfig,
  PolicyDocument,
  ProductVariation,
  ReplacedBodyComponent,
  ReplacedBodyPartOrigin,
  ReplacedBodySpec,
  ReturnCaseDto,
  StarterPackDto,
  UserReport,
  VendorPayoutSummaryDto,
  VendorPromotion,
  VendorStorefront,
  WarrantyClaim,
  WarrantyClaimStatus,
  YearMadePrecision,
} from '../../types/marketplace';
import {
  buildComboBundleListing,
  calculateSellerNetPayout,
  calculateSellerServiceCharge,
  formatCountdown,
  formatNaira,
  getSubcategoriesForCategory,
  MAX_VENDOR_FEE_NAIRA,
  MIN_VENDOR_FEE_NAIRA,
  NIGERIAN_BANKS,
  SELLER_FEE_RATE,
  validateCustomisedDeviceIdentity,
  validateDeviceListing,
  validateNigerianBankAccount,
} from '../../utils/marketplace';
import {
  formatVariationAttributesSummary,
  getListingStartingPrice,
  getVariationAvailableStock,
  isBodyReplacedListing,
  isCustomisedListing,
} from '../../utils/productConfig';
import { PLAIN_ENGLISH_ISSUE_PRESETS, toSimpleEnglish } from '../../utils/simpleEnglish';
import { buildAutoPopulatedCategorySpecs, formatCustomerConditionLabel } from '../../utils/deviceSpecs';
import { VendorNavTab } from '../common/Navbar';
import { SmartImage } from '../common/SmartImage';
import { UnifiedTransactionChat } from '../chat/UnifiedTransactionChat';
import { VendorBulkListingWizard } from './VendorBulkListingWizard';
import { VendorBulkAccessoryWizard } from './VendorBulkAccessoryWizard';
import { VendorGuidedProductWizard } from './VendorGuidedProductWizard';
import { ActivityHistoryView } from '../common/ActivityHistoryView';
import { reorderVendorListingSequence } from '../../utils/vendorBulk';
import { computeVendorFinancialLedger } from '../../utils/vendorOperations';
import { canRolePerformOrderAction } from '../../utils/transactionEngine';
import { SAMPLE_COLLABORATION_CAMPAIGNS } from '../../data/marketingData';
import {
  CampaignDto,
  CampaignType,
  createVendorCampaignApi,
  createVendorCustomisedListingApi,
  createVendorCustomiseServiceApi,
  createVendorStarterPackApi,
  fetchCustomiseRequestsApi,
  fetchCustomiseServicesApi,
  fetchNigerianBanksApi,
  fetchPublicListingUnitsApi,
  fetchReturnCasesApi,
  fetchVendorCampaignsApi,
  fetchVendorCatalogueRequestsApi,
  fetchVendorOverviewMetricsApi,
  fetchVendorPayoutSummaryApi,
  fetchVendorStarterPacksApi,
  fetchVerificationStatusApi,
  getAuthSessionToken,
  linkVendorCompatibleAccessoryApi,
  proposeCustomiseScopeChangeApi,
  PublicDeviceUnitDto,
  quoteCustomiseRequestApi,
  recordCustomiseHandoverApi,
  respondReturnCaseApi,
  saveVendorOnboardingPoliciesApi,
  setVendorCampaignStatusApi,
  submitVendorPromotionApi,
  updateBirthdayPrefsApi,
  updateCustomiseProgressApi,
  updateVendorStarterPackApi,
  updateVendorStorefrontApi,
  updateVendorUnitApi,
  uploadPublicImageApi,
  VendorOverviewMetricsResponse,
  VendorOperatingProfileDto,
  fetchVendorOperatingProfileApi,
  requestVendorOperatingModelApi,
  verifyVendorBankNubanApi,
} from '../../utils/apiClient';
import { ListingExtendedEditModal } from './ListingExtendedEditModal';
import { PreorderTimelinePanel } from '../orders/PreorderTimelinePanel';
import { VendorDeliverySettingsPanel } from './VendorDeliverySettingsPanel';
import { VendorAvailabilityPanel } from './VendorAvailabilityPanel';
import { VendorSameDayRulesPanel } from './VendorSameDayRulesPanel';

const NIGERIAN_BANK_CODE_MAP: Record<string, string> = {
  'Access Bank': '044',
  'GTBank (Guaranty Trust Bank)': '058',
  'Guaranty Trust Bank (GTBank)': '058',
  'Zenith Bank': '057',
  'UBA (United Bank for Africa)': '033',
  'United Bank for Africa (UBA)': '033',
  'First Bank of Nigeria': '011',
  'Fidelity Bank': '070',
  'Stanbic IBTC Bank': '221',
  'Kuda Microfinance Bank': '50211',
  'Moniepoint MFB': '50515',
  'Moniepoint Microfinance Bank': '50515',
  'OPay Digital Services': '999992',
  'Wema Bank (ALAT)': '035',
  'Wema Bank': '035',
  'Providus Bank': '101',
  'Sterling Bank': '232',
  'First City Monument Bank (FCMB)': '214',
  'Polaris Bank': '076',
  'Union Bank of Nigeria': '032',
  PalmPay: '999991',
};

interface SellerDashboardProps {
  activeTab: VendorNavTab;
  onTabChange: (tab: VendorNavTab) => void;
  isNewProductRoute?: boolean;
  selectedProductId?: string | null;
  selectedThreadId?: string | undefined;
  onNewProductRoute?: () => void;
  onSelectProductRoute?: (productId: string | null) => void;
  onSelectThreadRoute?: (threadId: string | undefined) => void;
  onRefreshState?: () => void;
  vendor: VendorStorefront;
  listings: DeviceListing[];
  orders: Order[];
  paymentHolds: PaymentHold[];
  conversations: MessageConversation[];
  disputes: DisputeRecord[];
  platformConfig: PlatformConfig;
  feeConfig?: PlatformFeeConfig;
  policies?: PolicyDocument[];
  evidenceBatches: ForeignUseEvidenceBatch[];
  listingWishlistCounts?: Record<string, number>;
  auditLog?: AuditLogEntry[];
  onUpdateVendor: (updated: VendorStorefront) => void;
  onAddListing: (newListing: DeviceListing) => Promise<void> | void;
  onAddMultipleListings?: (
    newListings: DeviceListing[]
  ) => Promise<{ ok: boolean; error?: string; savedCount?: number } | void> | void;
  onUpdateListing: (id: string, updates: Partial<DeviceListing>, reason?: string) => void;
  onAddEvidenceBatch: (batch: ForeignUseEvidenceBatch) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
  onArrangeDispatch?: (
    orderId: string,
    details: {
      dispatcherOrCourierName: string;
      dispatcherPhone?: string;
      dispatchReference: string;
      dispatchDate?: string;
      expectedDeliveryWindow: string;
      deliveryNotes?: string;
    }
  ) => { error?: string };
  onVerifyDeliveryCode?: (
    orderId: string,
    code: string
  ) => { verified: boolean; error?: string; remainingAttempts?: number };
  onAcceptVendorAgreement?: (version: string) => void;
  onOpenPolicyCentre?: (slug?: string) => void;
  onOpenOrderDetail: (orderId: string) => void;
  onViewListingDetails?: (listing: DeviceListing) => void;
  onSendMessage: (
    conversationId: string,
    text: string,
    senderRole: 'buyer' | 'vendor' | 'admin',
    extra?: any
  ) => void;
  warrantyClaims?: WarrantyClaim[];
  restrictedUserIds?: string[];
  onMarkDeliveryFailed?: (
    orderId: string,
    reason: string,
    rescheduledWindow?: string
  ) => { error?: string };
  onRespondWarrantyClaim?: (payload: {
    orderId: string;
    claimId: string;
    proposedRemedy: WarrantyClaim['proposedRemedy'];
    vendorResponse: string;
    nextStatus: WarrantyClaimStatus;
  }) => { error?: string };
  onFlagOffPlatform?: (payload: any) => void;
  onViewPublicStorefront?: (vendorId: string) => void;
  onReorderListings?: (nextListings: DeviceListing[]) => void;
  onSubmitReport?: (report: UserReport) => void;
  onSignOut: () => void;
}

export const SellerDashboard: React.FC<SellerDashboardProps> = ({
  activeTab,
  onTabChange,
  isNewProductRoute = false,
  selectedProductId = null,
  selectedThreadId,
  onNewProductRoute,
  onSelectProductRoute,
  onSelectThreadRoute,
  onRefreshState,
  vendor,
  listings,
  orders,
  paymentHolds,
  conversations,
  disputes,
  platformConfig,
  feeConfig,
  policies = [],
  evidenceBatches,
  listingWishlistCounts = {},
  auditLog = [],
  onUpdateVendor,
  onAddListing,
  onAddMultipleListings,
  onUpdateListing,
  onAddEvidenceBatch,
  onUpdateOrderStatus,
  onArrangeDispatch,
  onVerifyDeliveryCode,
  onAcceptVendorAgreement,
  onOpenPolicyCentre,
  onOpenOrderDetail,
  onViewListingDetails,
  onSendMessage,
  warrantyClaims = [],
  restrictedUserIds = [],
  onMarkDeliveryFailed,
  onRespondWarrantyClaim,
  onFlagOffPlatform,
  onViewPublicStorefront,
  onReorderListings,
  onSubmitReport,
  onSignOut,
}) => {
  const [tabHistory, setTabHistory] = useState<VendorNavTab[]>([activeTab]);
  const prevActiveTabRef = React.useRef<VendorNavTab>(activeTab);

  useEffect(() => {
    if (prevActiveTabRef.current !== activeTab) {
      prevActiveTabRef.current = activeTab;
      setTabHistory((hist) => (hist[hist.length - 1] === activeTab ? hist : [...hist, activeTab]));
    }
  }, [activeTab]);

  // Authenticated vendor presence heartbeat (Online Now indicator is distinct from Store Hours)
  useEffect(() => {
    if (!vendor?.id) return;
    const ping = () => {
      void fetch('/api/vendor/presence/heartbeat', {
        method: 'POST',
        credentials: 'include',
      }).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, 45_000);
    return () => window.clearInterval(timer);
  }, [vendor?.id]);

  const handleSubViewBack = () => {
    if (isNewProductRoute || (selectedProductId && editingListing)) {
      if (onSelectProductRoute) {
        onSelectProductRoute(null);
      }
      setEditingListing(null);
      return;
    }
    if (tabHistory.length > 1) {
      const nextHistory = tabHistory.slice(0, -1);
      const prevTab = nextHistory[nextHistory.length - 1] || 'overview';
      setTabHistory(nextHistory);
      prevActiveTabRef.current = prevTab;
      onTabChange(prevTab);
      return;
    }
    onTabChange('overview');
  };

  const handleDashboardHome = () => {
    if (onSelectProductRoute) {
      onSelectProductRoute(null);
    }
    setEditingListing(null);
    setShowAddForm(false);
    setTabHistory(['overview']);
    prevActiveTabRef.current = 'overview';
    onTabChange('overview');
  };

  const vendorListings = useMemo(
    () =>
      listings
        .filter((l) => l.sellerId === vendor.id)
        .sort(
          (a, b) =>
            (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999) ||
            b.sellerRating * 100 - a.sellerRating * 100 ||
            (b.views || 0) - (a.views || 0)
        ),
    [listings, vendor.id]
  );
  const vendorOrders = useMemo(
    () => orders.filter((o) => o.listing.sellerId === vendor.id),
    [orders, vendor.id]
  );
  const vendorHolds = useMemo(
    () => paymentHolds.filter((h) => h.vendorId === vendor.id),
    [paymentHolds, vendor.id]
  );
  const vendorConversations = useMemo(
    () => conversations.filter((c) => c.vendorId === vendor.id),
    [conversations, vendor.id]
  );
  const vendorDisputes = useMemo(
    () => disputes.filter((d) => d.vendorId === vendor.id),
    [disputes, vendor.id]
  );

  // Products & Inventory sub-state
  const [productStatusFilter, setProductStatusFilter] = useState<
    'All' | 'Active' | 'Paused' | 'Pending Review' | 'Draft' | 'Sold' | 'Archived'
  >('All');
  const [productFulfillmentFilter, setProductFulfillmentFilter] = useState<'All' | 'ready_stock' | 'preorder'>('All');
  const [orderQueueFilter, setOrderQueueFilter] = useState<VendorOrderQueueFilter>('all');
  const [operatingProfile, setOperatingProfile] = useState<VendorOperatingProfileDto | null>(null);
  const [reqModel, setReqModel] = useState<'available_for_delivery' | 'preorder_only' | 'hybrid'>('hybrid');
  const [reqRegions, setReqRegions] = useState('');
  const [reqCountry, setReqCountry] = useState('Nigeria');
  const [reqPartnerName, setReqPartnerName] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqFeedback, setReqFeedback] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [addFormMode, setAddFormMode] = useState<'grouped' | 'accessories' | 'single'>('grouped');
  const [draggedListingId, setDraggedListingId] = useState<string | null>(null);
  const [inlinePriceDrafts, setInlinePriceDrafts] = useState<Record<string, string>>({});
  const [expandedVariantIds, setExpandedVariantIds] = useState<Record<string, boolean>>({});
  const [inventoryToast, setInventoryToast] = useState<string | null>(null);

  // Immutable-snapshot-safe Price/Stock/Variation edit modal state
  const [editingListing, setEditingListing] = useState<DeviceListing | null>(null);
  const [extendedEditListing, setExtendedEditListing] = useState<DeviceListing | null>(null);
  const [editPrice, setEditPrice] = useState<number>(0);
  const [editStock, setEditStock] = useState<number>(1);
  const [editStatus, setEditStatus] = useState<DeviceListing['status']>('Active');
  const [editReason, setEditReason] = useState<string>('Market price update');
  const [editVariations, setEditVariations] = useState<ProductVariation[]>([]);
  const [editColorImages, setEditColorImages] = useState<Record<string, string[]>>({});
  const [newModalColorImgUrl, setNewModalColorImgUrl] = useState<Record<string, string>>({});
  const [newModalColorName, setNewModalColorName] = useState<string>('');
  const [editSavedMsg, setEditSavedMsg] = useState<string | null>(null);
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [newVarGrade, setNewVarGrade] = useState<CosmeticGrade>('Grade B');
  const [newVarColor, setNewVarColor] = useState<string>('');
  const [newVarStorage, setNewVarStorage] = useState<string>('128GB');
  const [newVarRam, setNewVarRam] = useState<string>('16GB');
  const [newVarCaseSize, setNewVarCaseSize] = useState<string>('45mm');
  const [newVarBandSize, setNewVarBandSize] = useState<string>('M/L');
  const [newVarConnectivity, setNewVarConnectivity] = useState<string>('Wi-Fi Only');
  const [newVarEdition, setNewVarEdition] = useState<string>('');
  const [newVarPrice, setNewVarPrice] = useState<string>('');
  const [newVarStock, setNewVarStock] = useState<string>('1');
  const [newVarBattery, setNewVarBattery] = useState<string>('88');
  const [addVarError, setAddVarError] = useState<string | null>(null);
  const [editSpecs, setEditSpecs] = useState<Record<string, string>>({});

  // Vendor Representative Birthday & Alert Preferences (Day & Month only)
  const [vendorBirthDay, setVendorBirthDay] = useState('');
  const [vendorBirthMonth, setVendorBirthMonth] = useState('');
  const [vendorBirthdayOptIn, setVendorBirthdayOptIn] = useState(false);
  const [vendorMarketingOptIn, setVendorMarketingOptIn] = useState(false);
  const [vendorBdaySavedMsg, setVendorBdaySavedMsg] = useState<string | null>(null);
  const [savingVendorBday, setSavingVendorBday] = useState(false);

  useEffect(() => {
    if (activeTab !== 'settings' || !getAuthSessionToken()) return;
    let cancelled = false;
    void fetchVerificationStatusApi().then((res) => {
      if (cancelled || !res.ok || !res.data?.customer) return;
      const c = res.data.customer;
      setVendorBirthDay(c.birthDay ? String(c.birthDay) : '');
      setVendorBirthMonth(c.birthMonth ? String(c.birthMonth) : '');
      setVendorBirthdayOptIn(Boolean(c.birthdayOptIn));
      setVendorMarketingOptIn(Boolean(c.marketingOptIn));
    });
    void fetchVendorOperatingProfileApi().then((res) => {
      if (cancelled || !res.ok || !res.data?.profile) return;
      setOperatingProfile(res.data.profile);
      setReqModel(
        res.data.profile.operatingModel === 'available_for_delivery'
          ? 'hybrid'
          : res.data.profile.operatingModel
      );
      setReqCountry(res.data.profile.country || 'Nigeria');
      setReqRegions((res.data.profile.sourcingRegions || []).join(', '));
      setReqPartnerName(res.data.profile.nigerianPartnerName || '');
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  // Add Product wizard state
  const activeCategories = useMemo(
    () => platformConfig.categories.filter((c) => c.enabled),
    [platformConfig.categories]
  );
  const [newCategory, setNewCategory] = useState<Category>(activeCategories[0]?.id || 'phones');
  const [newSubcategory, setNewSubcategory] = useState<string>(
    getSubcategoriesForCategory(activeCategories[0]?.id || 'phones')[0]?.id || ''
  );
  const [newIsCustomised, setNewIsCustomised] = useState(false);
  const [newOrigManufacturer, setNewOrigManufacturer] = useState('Apple');
  const [newOrigModel, setNewOrigModel] = useState('');
  const [newRequestedFinish, setNewRequestedFinish] = useState('');
  const [newModifiedParts, setNewModifiedParts] = useState('Back glass / outer housing');
  const [newOriginalPartsRetained, setNewOriginalPartsRetained] = useState('Logic board, Face ID, display & cameras');
  const [newWarrantyImpactNotes, setNewWarrantyImpactNotes] = useState(
    'Original Apple manufacturer warranty no longer applies; UrPlug vendor workmanship warranty covers modification.'
  );
  const [newCustomDisclosureStatement, setNewCustomDisclosureStatement] = useState('');
  const [newIsBodyReplaced, setNewIsBodyReplaced] = useState(false);
  const [newReplacedComponents, setNewReplacedComponents] = useState<ReplacedBodyComponent[]>(['rear_housing']);
  const [newBodyPartOrigin, setNewBodyPartOrigin] = useState<ReplacedBodyPartOrigin>('Original');
  const [newBodyEvidenceAvailable, setNewBodyEvidenceAvailable] = useState(true);
  const [newBodyAffectsFit, setNewBodyAffectsFit] = useState(false);
  const [newBodyDisclosureSummary, setNewBodyDisclosureSummary] = useState('');
  const [newBodyLimitations, setNewBodyLimitations] = useState('');
  const [newCondition, setNewCondition] = useState<DeviceCondition>('Foreign-Used');
  const [newTitle, setNewTitle] = useState('');
  const [newBrand, setNewBrand] = useState('Apple');
  const [newModel, setNewModel] = useState('');
  const [newModelYear, setNewModelYear] = useState<string>('2022');
  const [newYearMadePrecision, setNewYearMadePrecision] = useState<YearMadePrecision>('known');
  const [newYearMade, setNewYearMade] = useState<string>('2022');
  const [newYearPurchased, setNewYearPurchased] = useState<string>('');
  const [newColor, setNewColor] = useState('Midnight');
  const [newStorage, setNewStorage] = useState('128GB');
  const [newRam, setNewRam] = useState('8GB');
  const [newPrice, setNewPrice] = useState<string>('320000');
  const [newStock, setNewStock] = useState<string>('1');
  const [newGrade, setNewGrade] = useState<CosmeticGrade>('Grade A');
  const [newFunctionalStatus, setNewFunctionalStatus] =
    useState<FunctionalTestStatus>('Fully Functional');
  const [newSimLockStatus, setNewSimLockStatus] = useState<
    'Unlocked' | 'Carrier Locked' | 'Wi-Fi Only'
  >('Unlocked');
  const [newBatteryReplaced, setNewBatteryReplaced] = useState<
    'Original' | 'Replaced' | 'Unknown'
  >('Original');
  const [newScreenOriginality, setNewScreenOriginality] = useState<
    'Original, verified' | 'Replaced OEM' | 'Replaced Aftermarket'
  >('Original, verified');
  const [newBatteryHealth, setNewBatteryHealth] = useState<string>('90');
  const [newSourceCountry, setNewSourceCountry] = useState('United States');
  const [newBatchRef, setNewBatchRef] = useState(evidenceBatches[0]?.batchNumber || 'US-BATCH-2026-041');
  const [newImeiOrSerial, setNewImeiOrSerial] = useState('');
  const [newOverview, setNewOverview] = useState('');
  const [newIncludedItems, setNewIncludedItems] = useState('Device only');
  const [newPreviousRepairs, setNewPreviousRepairs] = useState('No internal repairs recorded.');
  const [newKnownLimitations, setNewKnownLimitations] = useState('');
  const [newSelectedIssues, setNewSelectedIssues] = useState<string[]>([]);
  const [newCustomIssue, setNewCustomIssue] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newSeries, setNewSeries] = useState('');
  const [newScreenSize, setNewScreenSize] = useState('');
  const [newScreenType, setNewScreenType] = useState('');
  const [newOsChip, setNewOsChip] = useState('');
  const [newReleaseDate, setNewReleaseDate] = useState('');
  const [newConnectivity, setNewConnectivity] = useState('');
  const [newWeight, setNewWeight] = useState('');
  const [specsManuallyEdited, setSpecsManuallyEdited] = useState(false);
  const [addFormErrors, setAddFormErrors] = useState<string[]>([]);
  const [addFormSuccess, setAddFormSuccess] = useState<string | null>(null);
  const [vendorCatalogueRequests, setVendorCatalogueRequests] = useState<CatalogueModelRequestDto[]>([]);

  useEffect(() => {
    if (activeTab !== 'products' || !getAuthSessionToken()) return;
    let cancelled = false;
    fetchVendorCatalogueRequestsApi()
      .then((res) => {
        if (!cancelled && res.ok && res.data?.requests) {
          setVendorCatalogueRequests(res.data.requests);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeTab, listings.length]);

  const syncAutoPopulatedAddSpecs = () => {
    const autoSpecs = buildAutoPopulatedCategorySpecs({
      category: newCategory,
      brand: newBrand,
      model: newModel,
      title: newTitle,
      storage: newStorage,
      ram: newRam,
      color: newColor,
      modelYear: newModelYear ? Number(newModelYear) : undefined,
      yearMade: newYearMade ? Number(newYearMade) : undefined,
      isWifiOnly: newSimLockStatus === 'Wi-Fi Only',
      simStatus:
        newSimLockStatus === 'Wi-Fi Only'
          ? 'Wi-Fi Only'
          : newSimLockStatus === 'Carrier Locked'
          ? 'Carrier Locked'
          : 'Unlocked (Physical + eSIM)',
    });
    setNewSeries(autoSpecs.Series || '');
    setNewScreenSize(autoSpecs['Screen Size'] || '');
    setNewScreenType(autoSpecs['Screen Type'] || '');
    setNewOsChip(autoSpecs['Operating System / Chip'] || '');
    setNewReleaseDate(autoSpecs['Release Date'] || '');
    setNewConnectivity(autoSpecs['Connectivity / 5G'] || '');
    setNewWeight(autoSpecs.Weight || '');
  };

  useEffect(() => {
    if (specsManuallyEdited) return;
    syncAutoPopulatedAddSpecs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newCategory, newBrand, newModel, newModelYear, newStorage, newRam, newSimLockStatus, specsManuallyEdited]);

  // Evidence inline form state (no window.prompt)
  const [showEvidenceForm, setShowEvidenceForm] = useState(false);
  const [evSourceCountry, setEvSourceCountry] = useState('United States');
  const [evSupplierName, setEvSupplierName] = useState('');
  const [evShipmentRef, setEvShipmentRef] = useState('');
  const [evDeviceCount, setEvDeviceCount] = useState('10');
  const [evImeis, setEvImeis] = useState('');
  const [evFileName, setEvFileName] = useState('');
  const [evFeedback, setEvFeedback] = useState<string | null>(null);

  // Storefront & Return/Warranty Policy edit state
  const [storeDesc, setStoreDesc] = useState(vendor.description);
  const [storeLocation, setStoreLocation] = useState(vendor.location);
  const [storeState, setStoreState] = useState(
    vendor.state
      ? normalizeNigerianState(vendor.state)
      : inferStateFromLocationText(vendor.location)
  );
  const [storeWarranty, setStoreWarranty] = useState(vendor.warrantyPolicy);
  const [storeDelivery, setStoreDelivery] = useState(vendor.deliveryPolicy);
  const [storeOffersPickup, setStoreOffersPickup] = useState(Boolean(vendor.offersPickup));
  const [storePickupLoc, setStorePickupLoc] = useState(vendor.pickupLocation || '');
  const [storeSaved, setStoreSaved] = useState(false);
  const [savingStorefront, setSavingStorefront] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [settingsLocationSaved, setSettingsLocationSaved] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [storeAddWarrantyMonths, setStoreAddWarrantyMonths] = useState<0 | 3 | 6 | 12>(
    ([0, 3, 6, 12].includes(Number(vendor.additionalWarrantyMonths))
      ? Number(vendor.additionalWarrantyMonths)
      : 3) as 0 | 3 | 6 | 12
  );
  const [storeWarrantyCoverage, setStoreWarrantyCoverage] = useState(
    vendor.warrantyCoverage || 'Motherboard, display failure (non-impact), battery, charging port, speakers & mic'
  );
  const [storeWarrantyExclusions, setStoreWarrantyExclusions] = useState(
    vendor.warrantyExclusions || 'Cracked screens, drops, liquid spills, and pre-disclosed listing faults'
  );
  const [storeWarrantyClaimProcess, setStoreWarrantyClaimProcess] = useState(
    vendor.warrantyClaimProcess || 'Message vendor via Order Chat with photo/video within warranty window'
  );
  const [storePoliciesFeedback, setStorePoliciesFeedback] = useState<string | null>(null);

  // Compatible Accessories Linker & Starter Packs state
  const [compatDeviceId, setCompatDeviceId] = useState('');
  const [compatAccId, setCompatAccId] = useState('');
  const [compatNote, setCompatNote] = useState('Tested exact fit & charging power compatibility');
  const [compatFeedback, setCompatFeedback] = useState<string | null>(null);

  const [vendorStarterPacks, setVendorStarterPacks] = useState<
    Array<StarterPackDto & { ordersCount?: number; revenueNaira?: number }>
  >([]);
  const [spLoading, setSpLoading] = useState(false);
  const [spTitle, setSpTitle] = useState('');
  const [spMainId, setSpMainId] = useState('');
  const [spAccessoryIds, setSpAccessoryIds] = useState<string[]>([]);
  const [spPrice, setSpPrice] = useState('');
  const [spStock, setSpStock] = useState('5');
  const [spPromoLabel, setSpPromoLabel] = useState('Starter Pack');
  const [spError, setSpError] = useState<string | null>(null);
  const [spSuccess, setSpSuccess] = useState<string | null>(null);
  const [editingSpId, setEditingSpId] = useState<string | null>(null);
  const [editSpPrice, setEditSpPrice] = useState('');
  const [editSpStock, setEditSpStock] = useState('');
  const [editSpPromoLabel, setEditSpPromoLabel] = useState('');
  const [editSpSaving, setEditSpSaving] = useState(false);

  // 30-Day Return Queue state
  const [vendorReturns, setVendorReturns] = useState<ReturnCaseDto[]>([]);
  const [returnRespDraft, setReturnRespDraft] = useState<Record<string, string>>({});
  const [returnCostDraft, setReturnCostDraft] = useState<Record<string, string>>({});
  const [returnFeedback, setReturnFeedback] = useState<string | null>(null);

  // Customise Studio Tools state
  const [customiseServices, setCustomiseServices] = useState<CustomiseServiceDto[]>([]);
  const [customiseRequests, setCustomiseRequests] = useState<CustomiseRequestDto[]>([]);
  const [csTitle, setCsTitle] = useState('');
  const [csDesc, setCsDesc] = useState('');
  const [csModels, setCsModels] = useState('iPhone 13 Pro Max, iPhone 14 Pro Max');
  const [csPricingType, setCsPricingType] = useState<'fixed' | 'quote_based'>('fixed');
  const [csPrice, setCsPrice] = useState('85000');
  const [csTurnaround, setCsTurnaround] = useState('5');
  const [csWorkMonths, setCsWorkMonths] = useState('3');
  const [csPartsMonths, setCsPartsMonths] = useState('3');
  const [csFeedback, setCsFeedback] = useState<string | null>(null);

  const [clTitle, setClTitle] = useState('');
  const [clCategory, setClCategory] = useState<'phones' | 'laptops' | 'tablets' | 'smartwatches' | 'gaming'>('phones');
  const [clBrand, setClBrand] = useState('Apple');
  const [clModel, setClModel] = useState('iPhone 13 Pro Max');
  const [clOrigMfr, setClOrigMfr] = useState('Apple');
  const [clOrigModel, setClOrigModel] = useState('iPhone 13 Pro Max');
  const [clFinish, setClFinish] = useState('17 Pro Cosmic Orange Style Housing');
  const [clPrice, setClPrice] = useState('690000');
  const [clStock, setClStock] = useState('2');
  const [clModParts, setClModParts] = useState('Custom rear chassis housing & camera bezel');
  const [clRetainedParts, setClRetainedParts] = useState('Original Apple A15 logic board, Face ID, display & cameras');
  const [clWarrantyImpact, setClWarrantyImpact] = useState('Original OEM warranty void; 3-month vendor workmanship warranty applies.');
  const [clDisclosure, setClDisclosure] = useState('Built on an original foreign-used iPhone 13 Pro Max logic board with custom rear housing conversion.');
  const [clFeedback, setClFeedback] = useState<string | null>(null);

  const [quoteAmountDraft, setQuoteAmountDraft] = useState<Record<string, string>>({});
  const [quoteNotesDraft, setQuoteNotesDraft] = useState<Record<string, string>>({});
  const [handoverDirDraft, setHandoverDirDraft] = useState<Record<string, 'inbound_to_vendor' | 'outbound_to_customer'>>({});
  const [handoverImeiDraft, setHandoverImeiDraft] = useState<Record<string, string>>({});
  const [handoverCondDraft, setHandoverCondDraft] = useState<Record<string, string>>({});
  const [scopeDescDraft, setScopeDescDraft] = useState<Record<string, string>>({});
  const [scopeCostDraft, setScopeCostDraft] = useState<Record<string, string>>({});
  const [custReqFeedback, setCustReqFeedback] = useState<string | null>(null);

  // Promotions & Combo Deal state (Full 9-type Independent Vendor Campaign Centre)
  const [vendorCampaigns, setVendorCampaigns] = useState<CampaignDto[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);
  const [campTitle, setCampTitle] = useState('');
  const [campType, setCampType] = useState<CampaignType>('product_discount');
  const [campDiscountType, setCampDiscountType] = useState<'percentage' | 'fixed' | 'free_delivery' | 'cashback' | 'free_gift'>('percentage');
  const [campDiscountValue, setCampDiscountValue] = useState('10');
  const [campPromoCode, setCampPromoCode] = useState('');
  const [campBudgetNaira, setCampBudgetNaira] = useState('100000');
  const [campMaxUses, setCampMaxUses] = useState('50');
  const [campMinQty, setCampMinQty] = useState('1');
  const [campCashbackPct, setCampCashbackPct] = useState('5');
  const [campFreeDelThresh, setCampFreeDelThresh] = useState('150000');
  const [campFreeGiftListingId, setCampFreeGiftListingId] = useState('');
  const [campStartsAt, setCampStartsAt] = useState('');
  const [campEndsAt, setCampEndsAt] = useState('');
  const [campLaunchDraft, setCampLaunchDraft] = useState(false);
  const [promoNotice, setPromoNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [comboPrimaryId, setComboPrimaryId] = useState<string>(vendorListings[0]?.id || '');
  const [comboSecondaryId, setComboSecondaryId] = useState<string>(vendorListings[1]?.id || '');
  const [comboBundlePrice, setComboBundlePrice] = useState<string>('');
  const [comboTag, setComboTag] = useState<'COMBO DEAL' | 'GIFT PACK'>('COMBO DEAL');
  const [comboTitle, setComboTitle] = useState<string>('');
  const [comboError, setComboError] = useState<string | null>(null);
  const [comboSuccess, setComboSuccess] = useState<string | null>(null);

  const loadVendorCampaigns = async () => {
    if (!getAuthSessionToken()) return;
    setCampaignsLoading(true);
    try {
      const res = await fetchVendorCampaignsApi();
      if (res.ok && res.data?.campaigns) {
        setVendorCampaigns(res.data.campaigns);
      }
    } finally {
      setCampaignsLoading(false);
    }
  };

  const loadVendorStarterPacks = async () => {
    if (!getAuthSessionToken()) return;
    setSpLoading(true);
    try {
      const res = await fetchVendorStarterPacksApi(vendor.id);
      if (res.ok && res.data?.starterPacks) {
        setVendorStarterPacks(res.data.starterPacks);
      }
    } finally {
      setSpLoading(false);
    }
  };

  const loadVendorReturns = async () => {
    if (!getAuthSessionToken()) return;
    const res = await fetchReturnCasesApi();
    if (res.ok && res.data?.returnCases) {
      setVendorReturns(res.data.returnCases.filter((r) => r.vendorId === vendor.id));
    }
  };

  const loadVendorCustomiseStudio = async () => {
    if (!getAuthSessionToken()) return;
    const [svcRes, reqRes] = await Promise.all([
      fetchCustomiseServicesApi(vendor.id, true),
      fetchCustomiseRequestsApi(),
    ]);
    if (svcRes.ok && svcRes.data?.services) setCustomiseServices(svcRes.data.services);
    if (reqRes.ok && reqRes.data?.requests) {
      setCustomiseRequests(reqRes.data.requests.filter((r) => r.vendorId === vendor.id));
    }
  };

  const [bachsPayoutSummary, setBachsPayoutSummary] = useState<VendorPayoutSummaryDto | null>(null);
  const [overviewMetrics, setOverviewMetrics] = useState<VendorOverviewMetricsResponse | null>(null);
  const [editingListingUnits, setEditingListingUnits] = useState<PublicDeviceUnitDto[]>([]);
  const [loadingEditUnits, setLoadingEditUnits] = useState(false);
  const [unitEditToast, setUnitEditToast] = useState<string | null>(null);
  const [uploadingModalPhotoCol, setUploadingModalPhotoCol] = useState<string | null>(null);

  const loadVendorPayoutSummary = async () => {
    if (!getAuthSessionToken()) return;
    const res = await fetchVendorPayoutSummaryApi(vendor.id);
    if (res.ok && res.data?.summary) {
      setBachsPayoutSummary(res.data.summary);
    }
  };

  const loadVendorOverviewMetrics = async () => {
    if (!getAuthSessionToken()) return;
    const res = await fetchVendorOverviewMetricsApi(vendor.id);
    if (res.ok && res.data) {
      setOverviewMetrics(res.data);
    }
  };

  useEffect(() => {
    if (activeTab === 'promotions' || activeTab === 'marketing') {
      void loadVendorCampaigns();
      if (activeTab === 'promotions') {
        void loadVendorStarterPacks();
      }
    } else if (activeTab === 'orders') {
      void loadVendorReturns();
      void loadVendorCustomiseStudio();
      void loadVendorOverviewMetrics();
    } else if (activeTab === 'products') {
      void loadVendorCustomiseStudio();
    } else if (activeTab === 'holds' || activeTab === 'overview') {
      void loadVendorPayoutSummary();
      void loadVendorOverviewMetrics();
      if (activeTab === 'holds') {
        void fetchNigerianBanksApi().then((res) => {
          if (res.ok && res.data?.banks && res.data.banks.length > 0) {
            setBankDirectory(res.data.banks);
          }
        });
      }
    }
  }, [activeTab, vendor.id]);

  useEffect(() => {
    setStoreDesc(vendor.description);
    setStoreLocation(vendor.location);
    setStoreState(
      vendor.state ? normalizeNigerianState(vendor.state) : inferStateFromLocationText(vendor.location)
    );
    setStoreWarranty(vendor.warrantyPolicy);
    setStoreDelivery(vendor.deliveryPolicy);
    setStoreOffersPickup(Boolean(vendor.offersPickup));
    setStorePickupLoc(vendor.pickupLocation || '');
    if (vendor.payoutBankAccount?.bankName) {
      setPayoutBankName(vendor.payoutBankAccount.bankName);
    }
    if (vendor.payoutBankAccount?.accountNumber) {
      setPayoutAccountNumber(vendor.payoutBankAccount.accountNumber);
    }
    if (vendor.payoutBankAccount?.accountName) {
      setPayoutAccountName(vendor.payoutBankAccount.accountName);
    }
  }, [
    vendor.id,
    vendor.description,
    vendor.location,
    vendor.state,
    vendor.warrantyPolicy,
    vendor.deliveryPolicy,
    vendor.offersPickup,
    vendor.pickupLocation,
    vendor.payoutBankAccount?.bankName,
    vendor.payoutBankAccount?.accountNumber,
    vendor.payoutBankAccount?.accountName,
  ]);

  // Bank Payouts & Escrow state
  const [bankDirectory, setBankDirectory] = useState<Array<{ code: string; name: string }>>([]);
  const [payoutBankName, setPayoutBankName] = useState<string>(
    vendor.payoutBankAccount?.bankName || NIGERIAN_BANKS[0]
  );
  const [payoutAccountNumber, setPayoutAccountNumber] = useState<string>(
    vendor.payoutBankAccount?.accountNumber || ''
  );
  const [payoutAccountName, setPayoutAccountName] = useState<string>(
    vendor.payoutBankAccount?.accountName || vendor.legalName || ''
  );
  const [payoutErrors, setPayoutErrors] = useState<string[]>([]);
  const [payoutSavedMsg, setPayoutSavedMsg] = useState<string | null>(null);
  const [savingPayoutBank, setSavingPayoutBank] = useState(false);

  // Marketing collaboration state
  const [collabFeedback, setCollabFeedback] = useState<string | null>(null);
  const [collabError, setCollabError] = useState<string | null>(null);
  const [submittingCollabId, setSubmittingCollabId] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState(SAMPLE_COLLABORATION_CAMPAIGNS);

  // Order chat deep link & vendor-managed dispatch / delivery verification code state
  const [selectedOrderChatId, setSelectedOrderChatId] = useState<string | undefined>(undefined);
  const [dispatchFormOrderId, setDispatchFormOrderId] = useState<string | null>(null);
  const [dispatchCourierName, setDispatchCourierName] = useState('');
  const [dispatchPhone, setDispatchPhone] = useState('');
  const [dispatchReference, setDispatchReference] = useState('');
  const [dispatchDate, setDispatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dispatchWindow, setDispatchWindow] = useState('1–2 business days');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [otpFeedback, setOtpFeedback] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [failedAttemptOrderId, setFailedAttemptOrderId] = useState<string | null>(null);
  const [failedReasonDraft, setFailedReasonDraft] = useState('');
  const [failedWindowDraft, setFailedWindowDraft] = useState('Tomorrow 12:00 PM – 4:00 PM');

  // Vendor 3-Month Warranty Claims state
  const [claimRemedyDraft, setClaimRemedyDraft] = useState<
    Record<string, NonNullable<WarrantyClaim['proposedRemedy']>>
  >({});
  const [claimResponseDraft, setClaimResponseDraft] = useState<Record<string, string>>({});
  const [claimFeedback, setClaimFeedback] = useState<Record<string, string>>({});

  const effectiveVendorFeeRate =
    vendor.negotiatedVendorFeeRate ??
    feeConfig?.vendorSpecificRates?.[vendor.id] ??
    feeConfig?.vendorFeeRate ??
    SELLER_FEE_RATE;
  const effectiveVendorFeeMin = feeConfig?.vendorFeeMinNaira ?? MIN_VENDOR_FEE_NAIRA;
  const effectiveVendorFeeCap = feeConfig?.vendorFeeCapNaira ?? MAX_VENDOR_FEE_NAIRA;
  const vendorFeeRateDisplay = `${(effectiveVendorFeeRate * 100)
    .toFixed(2)
    .replace(/\.?0+$/, '')}%`;
  const vendorFeeRuleSummary = `${vendorFeeRateDisplay} · min ${formatNaira(effectiveVendorFeeMin)} · max ${formatNaira(effectiveVendorFeeCap)}`;

  const policyNeedingReaccept = useMemo(() => {
    const agreementPol = policies.find((p) => p.slug === 'vendor-agreement');
    if (
      agreementPol &&
      agreementPol.status === 'Published' &&
      agreementPol.requiresVendorReacceptance &&
      vendor.agreementAcceptedVersion &&
      agreementPol.currentVersion !== vendor.agreementAcceptedVersion
    ) {
      return agreementPol;
    }
    return policies.find(
      (p) =>
        p.status === 'Published' &&
        p.requiresVendorReacceptance &&
        vendor.agreementAcceptedVersion &&
        p.currentVersion !== vendor.agreementAcceptedVersion
    );
  }, [policies, vendor.agreementAcceptedVersion]);

  // Financial & KPI metrics
  const activeListingsCount = vendorListings.filter((l) => l.status === 'Active').length;
  const openOrdersLocalCount = vendorOrders.filter(
    (o) => !['Completed', 'Refunded'].includes(o.fulfillmentStatus)
  ).length;
  const openOrdersCount = overviewMetrics?.openOrdersCount ?? openOrdersLocalCount;
  const inInspectionCount = vendorOrders.filter(
    (o) =>
      o.fulfillmentStatus === 'Delivered_In_Inspection' ||
      o.fulfillmentStatus === 'Delivered' ||
      o.fulfillmentStatus === 'Buyer inspection'
  ).length;
  const activeDisputesCount = vendorDisputes.filter(
    (d) => d.status !== 'Resolved' && d.status !== 'Closed'
  ).length;
  const unreadMessagesCount = vendorConversations.reduce(
    (sum, c) => sum + (c.unreadCountVendor || 0),
    0
  );

  // Hold vs Expected vs Settled separation + Financial Ledger
  const financialLedger = useMemo(
    () => computeVendorFinancialLedger(vendorHolds),
    [vendorHolds]
  );
  const heldUnavailableAmount =
    financialLedger.activeEscrowAmount + financialLedger.readyForPayoutAmount;
  const frozenDisputedAmount = financialLedger.frozenDisputeAmount;
  const expectedCleanPayout = Math.max(
    0,
    financialLedger.activeEscrowAmount - financialLedger.frozenDisputeAmount + financialLedger.readyForPayoutAmount
  );
  const settledTotal = financialLedger.settledAmount;

  const openEditModal = (listing: DeviceListing) => {
    setEditingListing(listing);
    setEditPrice(listing.price);
    setEditStock(listing.stockQuantity ?? listing.totalStock ?? 1);
    setEditStatus(listing.status);
    setEditReason('Market adjustment');
    setUnitEditToast(null);
    setLoadingEditUnits(true);
    void fetchPublicListingUnitsApi(listing.id).then((res) => {
      setLoadingEditUnits(false);
      if (res.ok && res.data?.units) {
        setEditingListingUnits(res.data.units);
      } else {
        setEditingListingUnits([]);
      }
    });
    setEditVariations(
      listing.variations ? listing.variations.map((v) => ({ ...v })) : []
    );
    setEditColorImages(
      listing.colorImages
        ? Object.fromEntries(
            Object.entries(listing.colorImages).map(([k, urls]) => [k, [...urls]])
          )
        : {}
    );
    setNewModalColorImgUrl({});
    setNewModalColorName('');
    setNewVarGrade('Grade B');
    setNewVarColor(listing.color || 'Space Black');
    setNewVarStorage(listing.storage || '128GB');
    setNewVarRam(listing.ram || '16GB');
    setNewVarCaseSize(listing.caseSize || '45mm');
    setNewVarBandSize('M/L');
    setNewVarConnectivity(
      listing.connectivity ||
        (listing.category === 'smartwatches' ? 'GPS + Cellular' : 'Wi-Fi Only')
    );
    setNewVarEdition(listing.edition || '');
    setNewVarPrice(String(listing.price));
    setNewVarStock('1');
    setNewVarBattery(String(listing.batteryHealth || 88));
    setAddVarError(null);
    setEditFormError(null);
    setEditSavedMsg(null);
    const baseAuto = buildAutoPopulatedCategorySpecs({
      category: listing.category,
      brand: listing.brand,
      model: listing.model,
      title: listing.title,
      storage: listing.storage,
      ram: listing.ram,
      color: listing.color,
      modelYear: listing.modelYear,
      yearMade: listing.yearMade,
      operatingSystem: listing.operatingSystem,
      processor: listing.processor,
      screenSize: listing.screenSize,
      simStatus: listing.simStatus,
      isWifiOnly: listing.isWifiOnly,
      categorySpecs: listing.categorySpecs,
    });
    setEditSpecs({
      ...baseAuto,
      ...(listing.categorySpecs || {}),
    });
  };

  useEffect(() => {
    if (activeTab === 'products' && selectedProductId) {
      const target = vendorListings.find((l) => l.id === selectedProductId);
      if (target && editingListing?.id !== target.id) {
        openEditModal(target);
      }
    } else if (!selectedProductId && editingListing && onSelectProductRoute) {
      setEditingListing(null);
    }
  }, [activeTab, selectedProductId, vendorListings]);

  const handleAddVariationInModal = () => {
    if (!editingListing) return;
    setAddVarError(null);
    const cat = (editingListing.category || 'phones').toLowerCase();
    const parsedPrice = Number(newVarPrice);
    const parsedStock = Math.max(0, Math.floor(Number(newVarStock) || 0));
    const parsedBattery = Math.min(100, Math.max(40, Number(newVarBattery) || 88));
    if (!newVarColor.trim()) {
      setAddVarError('Enter a colour name for the new configuration.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 1000) {
      setAddVarError('Enter a valid Naira price (at least ₦1,000).');
      return;
    }
    const newVar: ProductVariation = {
      id: `var-${editingListing.id}-${Date.now()}`,
      color: newVarColor.trim(),
      ...(cat !== 'smartwatches' && cat !== 'audio' && newVarStorage.trim()
        ? { storage: newVarStorage.trim() }
        : {}),
      ...(cat === 'laptops' || cat === 'tablets'
        ? { ram: newVarRam.trim() || '16GB' }
        : {}),
      ...(cat === 'smartwatches'
        ? {
            caseSize: newVarCaseSize.trim() || '45mm',
            bandSize: newVarBandSize.trim() || 'M/L',
            connectivity: newVarConnectivity.trim() || 'GPS + Cellular',
          }
        : {}),
      ...(cat === 'tablets' || cat === 'audio'
        ? { connectivity: newVarConnectivity.trim() || 'Wi-Fi Only' }
        : {}),
      ...(cat === 'audio' && newVarEdition.trim() ? { edition: newVarEdition.trim() } : {}),
      grade: newVarGrade,
      cosmeticGrade: newVarGrade,
      price: Math.round(parsedPrice),
      stockQuantity: parsedStock,
      reservedQuantity: 0,
      soldQuantity: 0,
      disabled: false,
      isAvailable: parsedStock > 0,
      batteryHealth: parsedBattery,
      conditionSummary: `${formatCustomerConditionLabel(newVarGrade)} (${newVarGrade}) configuration added by vendor`,
    };
    setEditVariations((prev) => [...prev, newVar]);
    setNewVarStock('1');
  };

  const handleSaveListingEdits = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingListing) return;
    setEditFormError(null);

    if (editVariations.length > 0) {
      for (const v of editVariations) {
        if (!Number.isFinite(v.price) || v.price < 1000) {
          setEditFormError(
            `Configuration "${v.color} ${v.storage || v.caseSize || v.edition || ''}" must have a price of at least ₦1,000.`
          );
          return;
        }
        if (!Number.isFinite(v.stockQuantity) || v.stockQuantity < 0) {
          setEditFormError(
            `Configuration "${v.color}" cannot have negative stock.`
          );
          return;
        }
      }
    }

    const nextVariations =
      editVariations.length > 0
        ? editVariations.map((v) => {
            const cleanStock = Math.max(0, Math.floor(v.stockQuantity));
            const isDis = Boolean(v.disabled);
            return {
              ...v,
              stockQuantity: cleanStock,
              disabled: isDis,
              isAvailable: !isDis && getVariationAvailableStock({ ...v, stockQuantity: cleanStock, disabled: isDis, isAvailable: true }) > 0,
            };
          })
        : undefined;
    const totalStock = nextVariations
      ? nextVariations.reduce(
          (sum, v) => sum + (!v.disabled ? Math.max(0, v.stockQuantity) : 0),
          0
        )
      : Math.max(0, editStock);

    const availableVarPrices = nextVariations
      ? nextVariations
          .filter((v) => !v.disabled && getVariationAvailableStock(v) > 0 && v.price >= 1000)
          .map((v) => v.price)
      : [];
    const fallbackVarPrices = nextVariations
      ? nextVariations.filter((v) => !v.disabled && v.price >= 1000).map((v) => v.price)
      : [];
    const effectiveBasePrice =
      availableVarPrices.length > 0
        ? Math.min(...availableVarPrices)
        : fallbackVarPrices.length > 0
          ? Math.min(...fallbackVarPrices)
          : Math.max(1000, editPrice);

    const cleanedColorImages: Record<string, string[]> = {};
    for (const [col, urls] of Object.entries(editColorImages)) {
      const valid = (urls || []).map((u) => u.trim()).filter(Boolean);
      if (valid.length > 0) cleanedColorImages[col] = Array.from(new Set(valid));
    }

    onUpdateListing(
      editingListing.id,
      {
        price: effectiveBasePrice,
        stockQuantity: totalStock,
        totalStock,
        status: editStatus,
        variations: nextVariations,
        colorImages: Object.keys(cleanedColorImages).length > 0 ? cleanedColorImages : undefined,
        categorySpecs: editSpecs,
        screenSize: editSpecs['Screen Size'] || editingListing.screenSize,
      },
      editReason
    );
    setEditSavedMsg('Saved. Confirmed order snapshots remain untouched.');
    setTimeout(() => {
      setEditSavedMsg(null);
      if (selectedProductId && onSelectProductRoute) {
        onSelectProductRoute(null);
      } else {
        setEditingListing(null);
      }
    }, 800);
  };

  const handleToggleIssuePreset = (label: string) => {
    setNewSelectedIssues((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    );
  };

  const submitNewListing = (targetStatus: 'Active' | 'Draft') => {
    setAddFormErrors([]);
    setAddFormSuccess(null);

    const issues = [
      ...newSelectedIssues,
      ...(newCustomIssue.trim() ? [newCustomIssue.trim()] : []),
    ];

    const isCarrierLocked =
      newSimLockStatus === 'Carrier Locked' ||
      issues.some((i) => /\blocked\b/i.test(i));
    const isWifiOnly =
      newSimLockStatus === 'Wi-Fi Only' ||
      issues.some((i) => i.toLowerCase().includes('wi-fi only'));
    const effectiveSimStatus = isWifiOnly
      ? 'SIM Not Working (Wi-Fi Only)'
      : isCarrierLocked
      ? 'Carrier Locked'
      : 'Unlocked (Physical + eSIM)';

    const conditionReportCandidate = {
      touchscreen: (newFunctionalStatus === 'Not Tested' ? 'Not tested' : 'Working') as
        | 'Working'
        | 'Not tested',
      batteryHealth: Number(newBatteryHealth) || 88,
      batteryReplaced: newBatteryReplaced,
      screenOriginality: newScreenOriginality,
      screenReplacementHistory:
        newScreenOriginality === 'Original, verified'
          ? 'No screen replacement recorded'
          : `${newScreenOriginality} disclosed`,
      faceIdOrFingerprint: (issues.some((i) => i.toLowerCase().includes('face id'))
        ? 'Not working'
        : newFunctionalStatus === 'Not Tested'
        ? 'Not tested'
        : 'Working') as 'Working' | 'Not working' | 'Not tested',
      frontCamera: (newFunctionalStatus === 'Not Tested' ? 'Not tested' : 'Working') as
        | 'Working'
        | 'Not tested',
      rearCamera: (newFunctionalStatus === 'Not Tested' ? 'Not tested' : 'Working') as
        | 'Working'
        | 'Not tested',
      speakers: 'Working' as const,
      microphone: 'Working' as const,
      chargingPort: 'Working' as const,
      wifi: 'Working' as const,
      bluetooth: 'Working' as const,
      simFunctionality: (isWifiOnly || issues.some((i) => i.toLowerCase().includes('sim'))
        ? 'Not working'
        : newFunctionalStatus === 'Not Tested'
        ? 'Not tested'
        : 'Working') as 'Working' | 'Not working' | 'Not tested',
      networkLockStatus: (isCarrierLocked
        ? 'Carrier Locked'
        : newFunctionalStatus === 'Not Tested'
        ? 'Not tested'
        : 'Unlocked') as 'Unlocked' | 'Carrier Locked' | 'Not tested',
      icloudOrGoogleLock: 'Clean & Removed' as const,
      mdmStatus: 'No MDM / Clean' as const,
      imeiVerificationStatus: 'Verified Clean' as const,
      otherRepairsNotes: newPreviousRepairs.trim() || 'Tested clean.',
    };

    const replacedBodySpecCandidate: ReplacedBodySpec | undefined = newIsBodyReplaced
      ? {
          hasReplacedBody: true,
          replacedComponents: newReplacedComponents,
          partOrigin: newBodyPartOrigin,
          evidenceAvailable: newBodyEvidenceAvailable,
          affectsStandardAccessoryFit: newBodyAffectsFit,
          disclosureSummary:
            newBodyDisclosureSummary.trim() ||
            `Device body/housing component(s) (${newReplacedComponents.map((c) => c.replace(/_/g, ' ')).join(', ')}) replaced; ${newBodyPartOrigin} part origin.`,
          limitations: newBodyLimitations.trim() || undefined,
        }
      : undefined;

    const candidate: Partial<DeviceListing> = {
      title: newTitle.trim() || `${newBrand} ${newModel} (Pre-Owned)`,
      category: newCategory,
      subcategory: newSubcategory || undefined,
      condition: newCondition,
      brand: newBrand.trim(),
      model: newModel.trim(),
      modelYear: newModelYear ? Number(newModelYear) : undefined,
      yearMade:
        newYearMadePrecision === 'unknown'
          ? undefined
          : newYearMade
          ? Number(newYearMade)
          : undefined,
      yearMadePrecision: newYearMadePrecision,
      yearPurchased: newYearPurchased ? Number(newYearPurchased) : undefined,
      color: newColor.trim() || 'Black',
      storage: newStorage.trim() || undefined,
      ram: newRam.trim() || undefined,
      price: Number(newPrice) || 0,
      cosmeticGrade: newGrade,
      cosmeticDescription: newOverview.trim(),
      functionalTestStatus: newFunctionalStatus,
      isWifiOnly,
      simStatus: effectiveSimStatus,
      disclosedFaults: issues,
      conditionReport: conditionReportCandidate,
      structuredDescription: {
        overview: newOverview.trim(),
        includedItems: newIncludedItems.trim(),
        previousRepairs: newPreviousRepairs.trim(),
        knownLimitations: newKnownLimitations.trim(),
      },
      batteryHealth: newCategory === 'phones' ? Number(newBatteryHealth) || 85 : undefined,
      batchReference: newBatchRef.trim(),
      imeiOrSerial: newImeiOrSerial.trim(),
      isBodyReplaced: newIsBodyReplaced,
      replacedBodySpec: replacedBodySpecCandidate,
    };

    const customCheck = newIsCustomised
      ? validateCustomisedDeviceIdentity({
          isCustomised: true,
          title: candidate.title || '',
          brand: candidate.brand,
          model: candidate.model,
          originalManufacturer: newOrigManufacturer,
          originalModel: newOrigModel || newModel,
          customisationSpec: {
            originalManufacturer: newOrigManufacturer,
            originalModel: newOrigModel || newModel,
            requestedFinish: newRequestedFinish,
          },
        })
      : { valid: true, errors: [] as string[] };

    if (targetStatus === 'Draft') {
      const draftErrors: string[] = [...customCheck.errors];
      if (!candidate.brand?.trim() || !candidate.model?.trim()) {
        draftErrors.push('Brand and Model are required even when saving a draft.');
      }
      if (!candidate.price || candidate.price < 1000) {
        draftErrors.push('Enter a valid starting Naira price (at least ₦1,000) for your draft.');
      }
      if (newIsBodyReplaced && newReplacedComponents.length === 0) {
        draftErrors.push('Select at least one replaced body component for Replaced-Body disclosure.');
      }
      if (draftErrors.length > 0) {
        setAddFormErrors(draftErrors);
        return;
      }
    } else {
      const validation = validateDeviceListing(candidate, platformConfig);
      if (!validation.valid || !customCheck.valid) {
        setAddFormErrors([...customCheck.errors, ...validation.errors]);
        return;
      }
    }

    const newListing: DeviceListing = {
      id: `dev-${Date.now()}`,
      category: newCategory,
      subcategory: newSubcategory || undefined,
      condition: newCondition,
      title: candidate.title!,
      brand: candidate.brand!,
      model: candidate.model!,
      modelYear: candidate.modelYear,
      yearMade: candidate.yearMade,
      yearMadePrecision: newYearMadePrecision,
      yearPurchased: candidate.yearPurchased,
      color: candidate.color!,
      storage: candidate.storage,
      ram: candidate.ram,
      price: candidate.price!,
      cosmeticGrade: newGrade,
      cosmeticDescription:
        newOverview.trim() ||
        'Tested and clearly described for everyday use.',
      functionalTestStatus: newFunctionalStatus,
      isWifiOnly,
      simStatus: effectiveSimStatus,
      batteryHealth: candidate.batteryHealth,
      images: newImageUrl.trim() ? [newImageUrl.trim()] : [],
      sellerId: vendor.id,
      sellerName: vendor.name,
      sellerState: vendor.state || storeState || 'Lagos State',
      sellerVerified: vendor.verificationBadge,
      sellerRating: vendor.rating,
      sellerSalesCount: vendor.completedOrders,
      foreignUsedStatus: 'Verified Foreign-Used',
      originEvidenceReviewed: evidenceBatches.some(
        (b) => b.batchNumber === newBatchRef.trim() && b.status === 'Verified'
      ),
      sourceCountry: newSourceCountry,
      batchReference: newBatchRef.trim(),
      imeiOrSerial: newImeiOrSerial.trim(),
      disclosedFaults: issues,
      disclosedFaultsList: issues.map((label, idx) => ({
        id: `flt-${Date.now()}-${idx}`,
        label: toSimpleEnglish(label).label,
        description:
          PLAIN_ENGLISH_ISSUE_PRESETS.find((p) => p.label === label)?.description ||
          toSimpleEnglish(label).explanation,
        isCritical: true,
      })),
      structuredDescription: {
        overview:
          newOverview.trim() ||
          `Pre-owned ${newBrand} ${newModel} inspected and clearly described.`,
        includedItems: newIncludedItems.trim(),
        previousRepairs: newPreviousRepairs.trim(),
        knownLimitations:
          newKnownLimitations.trim() ||
          (issues.length > 0 ? issues.join('; ') : 'None disclosed.'),
      },
      conditionReport: conditionReportCandidate,
      repairHistory: [],
      warrantyDays: 90,
      warrantyPolicyNotes: vendor.warrantyPolicy,
      deliveryFee: 3000,
      freeDeliveryEligible: candidate.price! >= 500000,
      status: targetStatus,
      createdAt: new Date().toISOString().slice(0, 10),
      views: 1,
      stockQuantity: Math.max(1, Number(newStock) || 1),
      totalStock: Math.max(1, Number(newStock) || 1),
      isCustomised: newIsCustomised,
      customisationSpec: newIsCustomised
        ? {
            originalManufacturer: newOrigManufacturer.trim(),
            originalModel: (newOrigModel || newModel).trim(),
            requestedFinish: newRequestedFinish.trim() || 'Custom Finish',
            modifiedParts: newModifiedParts
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            originalPartsRetained: newOriginalPartsRetained
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            warrantyImpactNotes: newWarrantyImpactNotes.trim(),
            disclosureStatement:
              newCustomDisclosureStatement.trim() ||
              `Customised ${newOrigManufacturer} ${newOrigModel || newModel} with ${newRequestedFinish || 'custom housing'}.`,
          }
        : undefined,
      isBodyReplaced: newIsBodyReplaced,
      replacedBodySpec: replacedBodySpecCandidate,
      screenSize: newScreenSize.trim() || undefined,
      operatingSystem: newOsChip.split('·')[0]?.trim() || undefined,
      processor: newOsChip.split('·')[1]?.trim() || undefined,
      categorySpecs: {
        ...(newSeries.trim() ? { Series: newSeries.trim() } : {}),
        ...(newScreenSize.trim() ? { 'Screen Size': newScreenSize.trim() } : {}),
        ...(newScreenType.trim() ? { 'Screen Type': newScreenType.trim() } : {}),
        ...(newOsChip.trim() ? { 'Operating System / Chip': newOsChip.trim() } : {}),
        ...(newReleaseDate.trim() ? { 'Release Date': newReleaseDate.trim() } : {}),
        ...(newConnectivity.trim() ? { 'Connectivity / 5G': newConnectivity.trim() } : {}),
        ...(newWeight.trim() ? { Weight: newWeight.trim() } : {}),
        ...(newRam.trim() ? { 'RAM / Memory': newRam.trim() } : {}),
      },
    };

    onAddListing(newListing);
    setAddFormSuccess(
      targetStatus === 'Draft'
        ? `Saved "${newListing.title}" as a Draft in your inventory.`
        : `Published "${newListing.title}" cleanly to the marketplace.`
    );
    setNewTitle('');
    setNewModel('');
    setNewImeiOrSerial('');
    setNewSelectedIssues([]);
    setNewCustomIssue('');
    setNewIsCustomised(false);
    setNewIsBodyReplaced(false);
    setNewBodyDisclosureSummary('');
    setNewBodyLimitations('');
    setSpecsManuallyEdited(false);
    setShowAddForm(false);
  };

  const handleCreateListing = (e: React.FormEvent) => {
    e.preventDefault();
    submitNewListing('Active');
  };

  const handleSubmitEvidenceBatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evSupplierName.trim() || !evShipmentRef.trim()) return;
    const newBatch: ForeignUseEvidenceBatch = {
      id: `batch-${Date.now()}`,
      batchNumber: `${evSourceCountry.slice(0, 2).toUpperCase()}-BATCH-2026-${Math.floor(100 + Math.random() * 899)}`,
      sourceCountry: evSourceCountry,
      supplierName: evSupplierName.trim(),
      purchaseDate: new Date().toISOString().slice(0, 10),
      shipmentReference: evShipmentRef.trim(),
      shippingDate: new Date().toISOString().slice(0, 10),
      deviceCount: Math.max(1, Number(evDeviceCount) || 1),
      documentTypes: ['Airway Bill', 'Overseas Supplier Invoice'],
      imeiList: evImeis
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      status: 'Evidence Submitted',
      fileNames: [evFileName.trim() || 'import_manifest_2026.pdf'],
      submittedAt: new Date().toLocaleDateString(),
    };
    onAddEvidenceBatch(newBatch);
    setEvSupplierName('');
    setEvShipmentRef('');
    setEvImeis('');
    setEvFileName('');
    setShowEvidenceForm(false);
    setEvFeedback(`Batch ${newBatch.batchNumber} submitted for verification.`);
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campTitle.trim()) return;
    setPromoNotice(null);

    if (getAuthSessionToken()) {
      const res = await createVendorCampaignApi({
        title: campTitle.trim(),
        campaignType: campType,
        discountType: campDiscountType,
        discountValue: Number(campDiscountValue) || 0,
        status: campLaunchDraft ? 'draft' : 'active',
        fundingSource: 'vendor_funded',
        fundingShares: { vendorPct: 100, platformPct: 0 },
        promoCode: campPromoCode.trim() ? campPromoCode.trim().toUpperCase() : null,
        budgetNaira: Math.max(0, Number(campBudgetNaira) || 0),
        maxUses: Math.max(0, Number(campMaxUses) || 0),
        perBuyerLimit: 1,
        minPurchaseQuantity:
          campType === 'buy_more_save_more' ? Math.max(2, Number(campMinQty) || 2) : Math.max(1, Number(campMinQty) || 1),
        cashbackPercent: campType === 'cashback' ? Math.max(1, Number(campCashbackPct) || 5) : 0,
        freeDeliveryThresholdNaira:
          campType === 'free_delivery' || campType === 'discounted_delivery'
            ? Math.max(0, Number(campFreeDelThresh) || 0)
            : 0,
        freeGiftListingId:
          campType === 'free_gift_accessory' && campFreeGiftListingId ? campFreeGiftListingId : null,
        startsAt: campStartsAt ? new Date(campStartsAt).toISOString() : null,
        endsAt: campEndsAt ? new Date(campEndsAt).toISOString() : null,
      });
      if (!res.ok) {
        setPromoNotice({ tone: 'error', text: res.error || 'Could not launch vendor campaign.' });
        return;
      }
      setPromoNotice({
        tone: 'info',
        text: `Campaign "${res.data?.campaign.title}" is ${res.data?.campaign.status === 'draft' ? 'saved as draft' : 'live immediately'} (100% Vendor-Funded · No pre-approval required).`,
      });
      setCampTitle('');
      setCampPromoCode('');
      await loadVendorCampaigns();
      return;
    }

    const nextPromo: VendorPromotion = {
      id: `promo-${Date.now()}`,
      name: campTitle.trim(),
      description: `Vendor-funded ${campType.replace(/_/g, ' ')} campaign.`,
      code: campPromoCode.trim().toUpperCase() || undefined,
      discountType: campDiscountType === 'fixed' ? 'fixed' : 'percentage',
      discountValue: Math.max(1, Number(campDiscountValue) || 5),
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '2026-12-31',
      active: !campLaunchDraft,
      eligibleCategories: ['phones', 'laptops'],
    };
    onUpdateVendor({
      ...vendor,
      promotions: [nextPromo, ...vendor.promotions],
    });
    setCampTitle('');
    setCampPromoCode('');
    setPromoNotice({ tone: 'info', text: `Campaign "${nextPromo.name}" is now active on your storefront.` });
  };

  const handleToggleVendorCampaignStatus = async (
    id: string,
    nextStatus: 'active' | 'paused' | 'ended'
  ) => {
    const res = await setVendorCampaignStatusApi(id, nextStatus);
    if (!res.ok) {
      setPromoNotice({ tone: 'error', text: res.error || 'Unable to update campaign status.' });
      return;
    }
    setPromoNotice({ tone: 'info', text: `Campaign status updated to ${nextStatus}.` });
    await loadVendorCampaigns();
  };

  const comboPrimaryListing =
    vendorListings.find((l) => l.id === comboPrimaryId) || vendorListings[0];
  const comboSecondaryListing =
    vendorListings.find((l) => l.id === comboSecondaryId && l.id !== comboPrimaryListing?.id) ||
    vendorListings.find((l) => l.id !== comboPrimaryListing?.id);
  const comboCombinedSum =
    (comboPrimaryListing?.price || 0) + (comboSecondaryListing?.price || 0);
  const comboSuggestedPrice =
    comboCombinedSum > 0 ? Math.round((comboCombinedSum * 0.9) / 1000) * 1000 : 0;

  const handleCreateComboBundle = (e: React.FormEvent) => {
    e.preventDefault();
    setComboError(null);
    setComboSuccess(null);
    if (!comboPrimaryListing || !comboSecondaryListing) {
      setComboError('You need at least two separate products in your catalog to bundle.');
      return;
    }
    const targetPrice = Number(comboBundlePrice) || comboSuggestedPrice;
    const res = buildComboBundleListing({
      vendor,
      primaryListing: comboPrimaryListing,
      secondaryListings: [comboSecondaryListing],
      bundlePrice: targetPrice,
      promoTag: comboTag,
      customTitle: comboTitle,
    });
    if (!res.valid || !res.listing) {
      setComboError(res.error || 'Could not create combo bundle.');
      return;
    }
    onAddListing(res.listing);
    setComboBundlePrice('');
    setComboTitle('');
    setComboSuccess(
      `Published "${res.listing.title}" (${comboTag}) saving customers ${formatNaira(
        res.savings || 0
      )} (${res.discountPercent || 0}% off).`
    );
  };

  const resolveBankCodeByName = (bankName: string): string => {
    const clean = bankName.trim().toLowerCase();
    const fromDir = bankDirectory.find(
      (b) =>
        b.name.trim().toLowerCase() === clean ||
        b.name.trim().toLowerCase().includes(clean) ||
        clean.includes(b.name.trim().toLowerCase())
    );
    if (fromDir?.code) return fromDir.code;
    if (NIGERIAN_BANK_CODE_MAP[bankName.trim()]) return NIGERIAN_BANK_CODE_MAP[bankName.trim()];
    const matchedEntry = Object.entries(NIGERIAN_BANK_CODE_MAP).find(
      ([label]) => label.toLowerCase() === clean || clean.includes(label.toLowerCase().split(' ')[0])
    );
    return matchedEntry?.[1] || '058';
  };

  const handleSavePayoutBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutErrors([]);
    setPayoutSavedMsg(null);
    const validation = validateNigerianBankAccount({
      bankName: payoutBankName,
      accountNumber: payoutAccountNumber,
      accountName: payoutAccountName,
    });
    if (!validation.valid) {
      setPayoutErrors(validation.errors);
      return;
    }
    const cleanAcct = payoutAccountNumber.replace(/\s+/g, '');
    const bankCode = resolveBankCodeByName(payoutBankName);

    if (getAuthSessionToken()) {
      setSavingPayoutBank(true);
      try {
        const res = await verifyVendorBankNubanApi({
          accountNumber: cleanAcct,
          bankCode,
          bankName: payoutBankName.trim(),
        });
        if (!res.ok || !res.data?.vendor) {
          setPayoutErrors([res.error || 'Could not verify and persist bank payout details.']);
          return;
        }
        onUpdateVendor(res.data.vendor);
        setPayoutAccountNumber(cleanAcct);
        setPayoutAccountName(res.data.accountName || payoutAccountName.trim());
        setPayoutSavedMsg(
          `Verified payout bank saved: ${payoutBankName.trim()} · ${cleanAcct} (${res.data.accountName || payoutAccountName.trim()}).`
        );
        void loadVendorPayoutSummary();
        onRefreshState?.();
      } finally {
        setSavingPayoutBank(false);
      }
      return;
    }

    onUpdateVendor({
      ...vendor,
      payoutBankAccount: {
        bankName: payoutBankName.trim(),
        bankCode,
        accountNumber: cleanAcct,
        accountName: payoutAccountName.trim(),
        verified: true,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
    });
    setPayoutAccountNumber(cleanAcct);
    setPayoutSavedMsg(
      `Verified payout bank saved: ${payoutBankName} · ${cleanAcct} (${payoutAccountName.trim()}).`
    );
  };

  const bankSelectOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...NIGERIAN_BANKS,
        ...bankDirectory.map((b) => b.name),
        ...(vendor.payoutBankAccount?.bankName ? [vendor.payoutBankAccount.bankName] : []),
      ])
    );
    return names;
  }, [bankDirectory, vendor.payoutBankAccount?.bankName]);

  const renderBankPayoutPanel = () => (
    <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-center text-[#A981FF]">
            <Landmark className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#211B2B]">Bank Payouts & Escrow Settlement</h2>
            <p className="text-[11px] text-[#716B7B]">
              Verified Nigerian NUBAN settlement account (released after {platformConfig.inspectionHours}h inspection hold)
            </p>
          </div>
        </div>
        {vendor.payoutBankAccount?.verified && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E9F7EF] text-[#238653] font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Verified Payout Account
          </span>
        )}
      </div>

      {vendor.payoutBankAccount && (
        <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[#211B2B]">
              {vendor.payoutBankAccount.bankName} ·{' '}
              <span className="font-mono">{vendor.payoutBankAccount.accountNumber}</span>
            </div>
            <div className="text-[11px] text-[#716B7B]">
              Account Name: {vendor.payoutBankAccount.accountName} · Last updated{' '}
              {vendor.payoutBankAccount.updatedAt || 'Today'}
            </div>
          </div>
          <span className="text-[11px] font-medium text-[#238653]">Active NUBAN</span>
        </div>
      )}

      {payoutErrors.length > 0 && (
        <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#D9534F] space-y-1">
          {payoutErrors.map((err, i) => (
            <div key={i}>{err}</div>
          ))}
        </div>
      )}

      {payoutSavedMsg && (
        <div className="p-3 rounded-xl bg-[#E9F7EF] border border-[#B7E4C7] text-[#238653] font-medium">
          {payoutSavedMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSavePayoutBank(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block font-medium text-[#211B2B] mb-1">Nigerian Bank</label>
          <select
            value={payoutBankName}
            onChange={(e) => setPayoutBankName(e.target.value)}
            aria-label="Select Nigerian bank"
            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
          >
            {bankSelectOptions.map((bank) => (
              <option key={bank} value={bank}>
                {bank}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-medium text-[#211B2B] mb-1">10-Digit NUBAN Account</label>
          <input
            type="text"
            inputMode="numeric"
            maxLength={10}
            value={payoutAccountNumber}
            onChange={(e) => setPayoutAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
            placeholder="0123456789"
            aria-label="NUBAN account number"
            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono text-[#211B2B]"
          />
        </div>
        <div>
          <label className="block font-medium text-[#211B2B] mb-1">Account Holder Name</label>
          <input
            type="text"
            value={payoutAccountName}
            onChange={(e) => setPayoutAccountName(e.target.value)}
            placeholder="Registered business or personal name"
            aria-label="Bank account holder name"
            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
          />
        </div>
        <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[#716B7B]">
            24-hour settlement payouts settle in ₦ after the Vendor Platform Service Fee ({vendorFeeRuleSummary} per vendor sub-order).
          </span>
          <button
            type="submit"
            disabled={savingPayoutBank}
            className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-medium min-h-[40px]"
          >
            {savingPayoutBank ? 'Verifying & Saving...' : 'Save & Verify Payout Bank'}
          </button>
        </div>
      </form>
    </div>
  );

  const vendorClaims = useMemo(
    () => warrantyClaims.filter((c) => c.vendorId === vendor.id),
    [warrantyClaims, vendor.id]
  );

  const desktopTabs: { id: VendorNavTab; label: string; icon: any; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'products', label: 'Products', icon: Package, badge: vendorListings.length },
    { id: 'orders', label: 'Orders', icon: ClipboardList, badge: openOrdersCount },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessagesCount },
    { id: 'tools', label: 'Tools', icon: Wrench },
    { id: 'holds', label: 'Payments & Settlements', icon: CreditCard },
    { id: 'warranties', label: 'Warranties', icon: ShieldCheck, badge: vendorClaims.length },
    { id: 'activity', label: 'Activity & History', icon: Activity, badge: vendorOrders.length + vendorDisputes.length },
    { id: 'evidence', label: 'Foreign-Use Proof', icon: FileCheck },
    { id: 'promotions', label: 'Promotions & Bundles', icon: Tag },
    { id: 'storefront', label: 'Storefront', icon: Store },
    { id: 'reviews', label: 'Reviews', icon: Star },
    { id: 'marketing', label: 'Marketing', icon: Megaphone },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const shortcuts: { label: string; desc: string; graphic: VendorToolGraphicKey; action: () => void }[] = [
    { label: 'Overview', desc: 'Store performance', graphic: 'overview', action: () => onTabChange('overview') },
    { label: 'Add Product', desc: '4-stage guided flow', graphic: 'add_product', action: () => { if (onNewProductRoute) { onNewProductRoute(); } else { onTabChange('products'); setAddFormMode('grouped'); setShowAddForm(true); } } },
    { label: 'Bulk Accessories', desc: 'Chargers, pouches & gear', graphic: 'bulk_accessories', action: () => { if (onNewProductRoute) { setAddFormMode('accessories'); onNewProductRoute(); } else { onTabChange('products'); setAddFormMode('accessories'); setShowAddForm(true); } } },
    { label: 'Manage Products', desc: 'Prices, stock & grades', graphic: 'manage_products', action: () => { onTabChange('products'); setShowAddForm(false); } },
    { label: 'View Orders', desc: 'Dispatch & tracking', graphic: 'orders', action: () => onTabChange('orders') },
    { label: 'Messages', desc: 'Buyer & support chat', graphic: 'messages', action: () => onTabChange('messages') },
    { label: 'Payments & Settlements', desc: 'Financial ledger & NUBAN', graphic: 'holds', action: () => onTabChange('holds') },
    { label: '3-Month Warranties', desc: 'Active cover & claims', graphic: 'orders', action: () => onTabChange('warranties') },
    { label: 'Activity & History', desc: 'Orders, edits & logs', graphic: 'activity', action: () => onTabChange('activity') },
    { label: 'Foreign-Use Proof', desc: 'Import batch records', graphic: 'evidence', action: () => onTabChange('evidence') },
    { label: 'Promotions & Bundles', desc: 'Combo deals & codes', graphic: 'promotions', action: () => onTabChange('promotions') },
    { label: 'Storefront', desc: 'Policies & pickup desk', graphic: 'storefront', action: () => onTabChange('storefront') },
    { label: 'Customer Reviews', desc: 'Verified ratings', graphic: 'reviews', action: () => onTabChange('reviews') },
    { label: 'Marketing', desc: 'Featured deal campaigns', graphic: 'marketing', action: () => onTabChange('marketing') },
    { label: 'Settings', desc: 'Account & payouts', graphic: 'settings', action: () => onTabChange('settings') },
    {
      label: 'View Public Store',
      desc: 'Buyer view preview',
      graphic: 'public_store',
      action: () => onViewPublicStorefront && onViewPublicStorefront(vendor.id),
    },
  ];

  const filteredProducts = vendorListings.filter((item) => {
    const statusOk = productStatusFilter === 'All' ? true : item.status === productStatusFilter;
    const isPre = item.availabilityType === 'preorder';
    const fulfillOk =
      productFulfillmentFilter === 'All'
        ? true
        : productFulfillmentFilter === 'preorder'
        ? isPre
        : !isPre;
    return statusOk && fulfillOk;
  });
  const readyStockOrdersCount = vendorOrders.filter((o) => o.fulfillmentType !== 'preorder' && o.listing?.availabilityType !== 'preorder').length;
  const preorderOrdersList = vendorOrders.filter((o) => o.fulfillmentType === 'preorder' || o.listing?.availabilityType === 'preorder');
  const preorderOrdersCount = preorderOrdersList.length;
  const preorderDelayedCount = preorderOrdersList.filter((o) => Number(o.delayCount || 0) > 0).length;
  const preorderListingsCount = vendorListings.filter((l) => l.availabilityType === 'preorder').length;
  const awaitingSourcingCount = preorderOrdersList.filter(
    (o) => !o.preorderStage || ['preorder_placed', 'awaiting_sourcing'].includes(o.preorderStage)
  ).length;
  const filteredVendorOrders = vendorOrders.filter((o) =>
    matchesVendorOrderQueue(o, orderQueueFilter)
  );
  const queueCount = (key: VendorOrderQueueFilter) =>
    vendorOrders.filter((o) => matchesVendorOrderQueue(o, key)).length;

  const currentSubViewTitle = isNewProductRoute
    ? 'Add Pre-Owned Product'
    : selectedProductId && editingListing
    ? `Edit Product · ${editingListing.title}`
    : desktopTabs.find((t) => t.id === activeTab)?.label || 'Vendor Section';

  const showSubViewNavBar =
    activeTab !== 'overview' || isNewProductRoute || Boolean(selectedProductId && editingListing);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-12 space-y-6">
      {/* Vendor Header */}
      <div className="bg-gradient-to-br from-white via-[#FAF8F4] to-[#F5F0FF] rounded-2xl border border-[#D0BCFC]/75 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <SmartImage
            src={vendor.logo}
            alt={vendor.name}
            category="phones"
            className="w-12 h-12 rounded-2xl object-cover border border-[#D0BCFC] shrink-0 bg-white"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#24212B] truncate">{vendor.name}</h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#D0BCFC] text-[11px] font-semibold text-[#30102F]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#30102F]" />
                Approved Vendor
              </span>
              {vendor.vendorNumber && (
                <span className="font-mono text-[11px] text-[#574D66] tabular-nums">{vendor.vendorNumber}</span>
              )}
            </div>
            <p className="text-xs text-[#574D66] flex flex-wrap items-center gap-1.5 mt-0.5 tabular-nums">
              <span className="inline-flex items-center gap-1 text-[#24212B] font-semibold">
                <MapPin className="w-3.5 h-3.5 text-[#7E4EF2]" />
                {vendor.state || inferStateFromLocationText(vendor.location)}
              </span>
              <span>·</span>
              <span className="truncate">{vendor.location}</span>
              <span>· {vendor.completedOrders ?? 0} completed orders · {Number(vendor.rating ?? 0).toFixed(1)}★</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onViewPublicStorefront && (
            <button
              type="button"
              onClick={() => onViewPublicStorefront(vendor.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#211B2B] min-h-[40px]"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#A981FF]" />
              Public Store
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (onNewProductRoute) {
                onNewProductRoute();
              } else {
                onTabChange('products');
                setShowAddForm(true);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-medium min-h-[40px]"
          >
            <PlusCircle className="w-4 h-4" />
            Add Product
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#D9534F] text-xs font-medium min-h-[40px]"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Vendor Policy Re-acceptance Banner (when Admin publishes material update) */}
      {policyNeedingReaccept && onAcceptVendorAgreement && (
        <div
          data-testid="vendor-reaccept-banner"
          className="rounded-2xl bg-[#FFF5F5] border-2 border-[#D9534F] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <div className="space-y-1">
            <div className="font-semibold text-[#C53030] flex items-center gap-1.5">
              <AlertOctagon className="w-4 h-4" />
              Updated {policyNeedingReaccept.title} (v{policyNeedingReaccept.currentVersion}) Requires Re-acceptance
            </div>
            <p className="text-[#4A4356]">
              You previously accepted v{vendor.agreementAcceptedVersion}. Review the updated terms and confirm acceptance to keep publishing and fulfilling orders without interruption.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {onOpenPolicyCentre && (
              <button
                type="button"
                onClick={() => onOpenPolicyCentre(policyNeedingReaccept.slug)}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#EAE6F0] text-[#211B2B] font-medium"
              >
                Read Updated Policy
              </button>
            )}
            <button
              type="button"
              onClick={() => onAcceptVendorAgreement(policyNeedingReaccept.currentVersion)}
              className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
            >
              Confirm &amp; Accept v{policyNeedingReaccept.currentVersion}
            </button>
          </div>
        </div>
      )}

      {/* Desktop Tab Strip */}
      <div className="hidden md:flex flex-wrap items-center gap-1.5 pb-1">
        {desktopTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors min-h-[40px] border ${
                isActive
                  ? 'bg-[#A981FF] text-white border-[#A981FF]'
                  : 'bg-white text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] ${
                    isActive ? 'bg-white/20 text-white' : 'bg-[#F5F0FF] text-[#211B2B]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Consistent Sub-View Back & Dashboard Home Navigation Bar */}
      {showSubViewNavBar && (
        <div
          data-testid="vendor-subview-nav"
          className="bg-white rounded-2xl border border-[#EAE6F0] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleSubViewBack}
              data-testid="vendor-subview-back-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-xs font-semibold text-[#30102F] min-h-[44px] shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 text-[#7E4EF2]" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#716B7B]">Vendor Workspace</div>
              <div className="text-sm font-semibold text-[#30102F] truncate">
                {currentSubViewTitle}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDashboardHome}
            data-testid="vendor-dashboard-home-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D0BCFC]/55 hover:bg-[#D0BCFC] text-[#30102F] text-xs font-semibold min-h-[44px] shrink-0 transition-colors"
          >
            <LayoutGrid className="w-4 h-4 text-[#7E4EF2]" />
            <span>Dashboard Home</span>
          </button>
        </div>
      )}

      {/* OVERVIEW: 9 KPIs + 15 Shortcuts */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 gap-3.5 tabular-nums">
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#5B4F6B]">Active Products</span>
              <div className="text-xl font-bold text-[#24212B]">{activeListingsCount}</div>
              <span className="text-[11px] text-[#665E73]">Live across storefront</span>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#5B4F6B]">Open Orders</span>
              <div className="text-xl font-bold text-[#24212B]">{openOrdersCount}</div>
              <span className="text-[11px] text-[#665E73]">Preparing or in transit</span>
            </div>
            <div className="bg-gradient-to-br from-[#F5F0FF] to-white rounded-2xl border border-[#D0BCFC] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#30102F]">Orders in Inspection</span>
              <div className="text-xl font-bold text-[#7E4EF2]">{inInspectionCount}</div>
              <span className="text-[11px] text-[#5B4F6B]">Minimum {platformConfig.inspectionHours}h hold</span>
            </div>
            <div className="bg-gradient-to-br from-[#ECFDF5]/65 to-white rounded-2xl border border-[#A7F3D0] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#1E6B43]">Expected Payout (Clean Holds)</span>
              <div className="text-xl font-bold text-[#24212B]">{formatNaira(expectedCleanPayout)}</div>
              <span className="text-[11px] text-[#4A4356]">Releases after inspection</span>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#5B4F6B]">Amount Held (Protected)</span>
              <div className="text-xl font-bold text-[#24212B]">{formatNaira(heldUnavailableAmount)}</div>
              <span className="text-[11px] text-[#665E73]">Protected until delivery + timer</span>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#5B4F6B]">Settled Payouts</span>
              <div className="text-xl font-bold text-[#24212B]">{formatNaira(settledTotal)}</div>
              <span className="text-[11px] text-[#665E73]">
                After Vendor Platform Service Fee ({vendorFeeRuleSummary})
              </span>
            </div>
            <div className="bg-gradient-to-br from-[#F5F0FF] to-white rounded-2xl border border-[#D0BCFC] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#30102F]">Unread Messages</span>
              <div className="text-xl font-bold text-[#7E4EF2]">{unreadMessagesCount}</div>
              <span className="text-[11px] text-[#5B4F6B]">Unified buyer & support threads</span>
            </div>
            <div
              className={`rounded-2xl border shadow-xs p-4 space-y-1 ${
                activeDisputesCount > 0 ? 'bg-[#FFF5F5] border-[#FED7D7]' : 'bg-white border-[#EAE6F0]'
              }`}
            >
              <span className="text-[11px] font-semibold text-[#5B4F6B]">Active Disputes</span>
              <div
                className={`text-xl font-bold ${
                  activeDisputesCount > 0 ? 'text-[#C53030]' : 'text-[#24212B]'
                }`}
              >
                {activeDisputesCount}
              </div>
              <span className="text-[11px] text-[#665E73]">
                {activeDisputesCount > 0 ? 'Payout frozen during review' : 'No open disputes'}
              </span>
            </div>
            <div className="bg-gradient-to-br from-[#FFFBEB]/75 to-white rounded-2xl border border-[#FDE68A] shadow-xs p-4 space-y-1">
              <span className="text-[11px] font-semibold text-[#784F08]">Customer Rating</span>
              <div className="text-xl font-bold text-[#24212B]">{Number(vendor.rating ?? 0).toFixed(1)} / 5.0</div>
              <span className="text-[11px] text-[#5B4F6B]">Verified orders only</span>
            </div>
          </div>

          {/* Fulfilment Breakdown Strip (Ready-Stock & Pre-order / Sourcing) */}
          <div
            data-testid="vendor-fulfillment-summary"
            className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums"
          >
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <span className="text-[11px] text-[#716B7B]">Ready-Stock Orders</span>
              <div className="text-lg font-bold text-[#24212B]">{readyStockOrdersCount}</div>
            </div>
            <div className="bg-white rounded-2xl border border-[#D0BCFC] p-3.5">
              <span className="text-[11px] text-[#5B37B7] font-medium">Pre-order Orders</span>
              <div className="text-lg font-bold text-[#30102F]">{preorderOrdersCount}</div>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <span className="text-[11px] text-[#716B7B]">Pre-order Listings</span>
              <div className="text-lg font-bold text-[#24212B]">{preorderListingsCount}</div>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <span className="text-[11px] text-[#716B7B]">Awaiting Sourcing</span>
              <div className="text-lg font-bold text-[#7E4EF2]">{awaitingSourcingCount}</div>
            </div>
            <div className={`rounded-2xl border p-3.5 col-span-2 sm:col-span-1 ${preorderDelayedCount > 0 ? 'bg-[#FFF5F5] border-[#FED7D7]' : 'bg-white border-[#EAE6F0]'}`}>
              <span className="text-[11px] text-[#716B7B]">Delayed Pre-orders</span>
              <div className={`text-lg font-bold ${preorderDelayedCount > 0 ? 'text-[#C53030]' : 'text-[#24212B]'}`}>
                {preorderDelayedCount}
              </div>
            </div>
          </div>

          {/* 15 Quick Functional Shortcuts */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3.5">
            <h2 className="text-sm font-semibold text-[#211B2B]">Vendor Quick Shortcuts</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {shortcuts.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  onClick={sc.action}
                  className="p-3.5 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] hover:bg-white hover:border-[#A981FF] hover:shadow-sm text-left transition-all duration-200 flex flex-col justify-between gap-3 min-h-[104px]"
                >
                  <VendorToolGraphic tool={sc.graphic} />
                  <div>
                    <div className="text-xs font-semibold text-[#211B2B]">{sc.label}</div>
                    <div className="text-[11px] text-[#716B7B] truncate mt-0.5">{sc.desc}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VENDOR TOOLS WORKSPACE (/vendor/tools) */}
      {activeTab === 'tools' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5">
            <h2 className="text-base font-semibold text-[#30102F]">Vendor Tools &amp; Workspace</h2>
            <p className="text-xs text-[#716B7B] mt-0.5">
              Access payouts, warranties, import verification batches, storefront settings, and promotional tools.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[
              { title: 'Payments & Settlements', desc: 'Escrow holds, Bachs payouts, NUBAN & ledger', graphic: 'holds' as VendorToolGraphicKey, tab: 'holds' as VendorNavTab },
              { title: '3-Month Warranties', desc: 'Respond to warranty claims & certificates', graphic: 'orders' as VendorToolGraphicKey, tab: 'warranties' as VendorNavTab },
              { title: 'Activity & History', desc: 'Order logs, edits & audit timeline', graphic: 'activity' as VendorToolGraphicKey, tab: 'activity' as VendorNavTab },
              { title: 'Foreign-Use Proof', desc: 'Upload import manifests & batch IMEIs', graphic: 'evidence' as VendorToolGraphicKey, tab: 'evidence' as VendorNavTab },
              { title: 'Promotions & Bundles', desc: 'Create starter packs & vendor discounts', graphic: 'promotions' as VendorToolGraphicKey, tab: 'promotions' as VendorNavTab },
              { title: 'Storefront Profile', desc: 'Location city/state, policies & pickup desk', graphic: 'storefront' as VendorToolGraphicKey, tab: 'storefront' as VendorNavTab },
              { title: 'Customer Reviews', desc: 'Verified buyer ratings & feedback', graphic: 'reviews' as VendorToolGraphicKey, tab: 'reviews' as VendorNavTab },
              { title: 'Marketing Campaigns', desc: 'Co-funded UrPlug campaigns & spotlights', graphic: 'marketing' as VendorToolGraphicKey, tab: 'marketing' as VendorNavTab },
              { title: 'Store Settings', desc: 'Verification details, alerts & account', graphic: 'settings' as VendorToolGraphicKey, tab: 'settings' as VendorNavTab },
            ].map((tool) => (
              <button
                key={tool.tab}
                type="button"
                onClick={() => onTabChange(tool.tab)}
                className="bg-white rounded-2xl border border-[#EAE6F0] hover:border-[#A981FF] hover:shadow-sm p-4 text-left flex items-start gap-3.5 transition-all min-h-[88px]"
              >
                <VendorToolGraphic tool={tool.graphic} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#30102F]">{tool.title}</div>
                  <div className="text-xs text-[#716B7B] mt-0.5">{tool.desc}</div>
                </div>
              </button>
            ))}
            {onViewPublicStorefront && (
              <button
                type="button"
                onClick={() => onViewPublicStorefront(vendor.id)}
                className="bg-[#FAF8F4] rounded-2xl border border-[#D0BCFC] hover:border-[#A981FF] p-4 text-left flex items-start gap-3.5 transition-all min-h-[88px]"
              >
                <VendorToolGraphic tool="public_store" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#30102F]">View Public Storefront</div>
                  <div className="text-xs text-[#4A4356] mt-0.5">Preview what buyers see on UrPlug</div>
                </div>
              </button>
            )}
          </div>
        </div>
      )}

      {/* FULL-PAGE /vendor/products/new */}
      {activeTab === 'products' && isNewProductRoute && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAddFormMode('grouped')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                addFormMode !== 'accessories'
                  ? 'bg-[#A981FF] text-white border-[#A981FF]'
                  : 'bg-white text-[#30102F] border-[#EAE6F0] hover:border-[#A981FF]'
              }`}
            >
              4-Stage Guided Product Upload
            </button>
            <button
              type="button"
              onClick={() => setAddFormMode('accessories')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                addFormMode === 'accessories'
                  ? 'bg-[#A981FF] text-white border-[#A981FF]'
                  : 'bg-white text-[#30102F] border-[#EAE6F0] hover:border-[#A981FF]'
              }`}
            >
              Accessories &amp; Gadgets (Bulk Upload)
            </button>
          </div>
          {addFormMode === 'accessories' ? (
            <VendorBulkAccessoryWizard
              vendor={vendor}
              evidenceBatches={evidenceBatches}
              onPublishAccessories={async (newAccessoryListings) => {
                if (onAddMultipleListings) {
                  const res = await onAddMultipleListings(newAccessoryListings);
                  if (res && res.ok === false) {
                    return res;
                  }
                } else {
                  for (const item of newAccessoryListings) {
                    await onAddListing(item);
                  }
                }
                setAddFormSuccess(
                  `Published ${newAccessoryListings.length} accessory & gadget item(s) directly to your storefront.`
                );
                onSelectProductRoute?.(null);
                return { ok: true, savedCount: newAccessoryListings.length };
              }}
              onCancel={() => onSelectProductRoute?.(null)}
            />
          ) : (
            <VendorGuidedProductWizard
              vendor={vendor}
              platformConfig={platformConfig}
              evidenceBatches={evidenceBatches}
              onPublished={(createdListing, targetStatus) => {
                setAddFormSuccess(
                  targetStatus === 'Draft'
                    ? `Saved "${createdListing.title}" as Draft with ${createdListing.stockQuantity} unit(s).`
                    : `Published "${createdListing.title}" live with ${createdListing.stockQuantity} Actual Device(s).`
                );
                onRefreshState?.();
                onSelectProductRoute?.(null);
              }}
              onCancel={() => onSelectProductRoute?.(null)}
            />
          )}
        </div>
      )}

      {/* PRODUCTS & INVENTORY MANAGEMENT */}
      {activeTab === 'products' && !isNewProductRoute && !(selectedProductId && editingListing) && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">Products & Inventory Management</h2>
              <p className="text-xs text-[#716B7B]">
                Reorder your storefront display, edit prices or stock in place, pause/resume units, or launch guided product upload.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onViewPublicStorefront && (
                <button
                  type="button"
                  onClick={() => onViewPublicStorefront(vendor.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#211B2B] min-h-[40px]"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#A981FF]" />
                  Preview Store Order
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (onNewProductRoute) {
                    onNewProductRoute();
                  } else {
                    setAddFormMode('grouped');
                    setShowAddForm((prev) => !prev);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-medium min-h-[40px]"
              >
                <Layers className="w-3.5 h-3.5" />
                {showAddForm ? 'Close Product Upload' : '+ Add New Product'}
              </button>
            </div>
          </div>

          {/* Inventory Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <div className="text-[11px] text-[#716B7B]">Total Listings</div>
              <div className="text-lg font-semibold text-[#211B2B]">{vendorListings.length}</div>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <div className="text-[11px] text-[#716B7B]">Active Live</div>
              <div className="text-lg font-semibold text-[#238653]">
                {vendorListings.filter((l) => l.status === 'Active').length}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <div className="text-[11px] text-[#716B7B]">Paused</div>
              <div className="text-lg font-semibold text-[#716B7B]">
                {vendorListings.filter((l) => l.status === 'Paused').length}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5">
              <div className="text-[11px] text-[#716B7B]">Pending Review</div>
              <div className="text-lg font-semibold text-[#A981FF]">
                {vendorListings.filter((l) => l.status === 'Pending Review').length}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-3.5 col-span-2 sm:col-span-1">
              <div className="text-[11px] text-[#716B7B]">Total Stock Units</div>
              <div className="text-lg font-semibold text-[#211B2B]">
                {vendorListings.reduce((sum, l) => sum + (l.stockQuantity ?? l.totalStock ?? 1), 0)}
              </div>
            </div>
          </div>

          {addFormSuccess && (
            <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#A981FF]" />
              {addFormSuccess}
            </div>
          )}

          {(() => {
            const rejectedModelNotices = vendorCatalogueRequests
              .filter((r) => r.status === 'rejected' && (r.provisionalModelId || r.brand))
              .map((reqItem) => {
                const linkedListings = vendorListings.filter(
                  (l) =>
                    (reqItem.provisionalModelId &&
                      (l as DeviceListing & { catalogueModelId?: string }).catalogueModelId ===
                        reqItem.provisionalModelId) ||
                    (l.brand.toLowerCase() === reqItem.brand.toLowerCase() &&
                      l.model.toLowerCase() === reqItem.model.toLowerCase())
                );
                return { reqItem, linkedListings };
              })
              .filter((entry) => entry.linkedListings.length > 0);
            if (rejectedModelNotices.length === 0) return null;
            return (
              <div
                data-testid="vendor-rejected-model-notice"
                className="p-4 rounded-2xl bg-[#FFFBEB] border border-[#F59E0B]/40 text-xs text-[#211B2B] space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertOctagon className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1">
                    <div className="font-semibold text-[#92400E]">
                      Catalogue Model Needs Update (Listings Preserved)
                    </div>
                    <p className="text-[11px] text-[#78350F]">
                      Admin rejected the submitted provisional model entry below. Your existing listing(s) remain preserved and live—update or re-link the model details when convenient.
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 pl-6">
                  {rejectedModelNotices.map(({ reqItem, linkedListings }) => (
                    <div
                      key={reqItem.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-[#FDE68A]"
                    >
                      <div>
                        <span className="font-semibold text-[#211B2B]">
                          {reqItem.brand} {reqItem.model}
                        </span>
                        <span className="text-[#716B7B] ml-1.5">
                          · {linkedListings.length} listing{linkedListings.length === 1 ? '' : 's'} preserved
                        </span>
                        {reqItem.reviewNotes && (
                          <div className="text-[11px] text-[#92400E] mt-0.5">
                            Reason: {reqItem.reviewNotes}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const target = linkedListings[0];
                          if (onSelectProductRoute && target) {
                            onSelectProductRoute(target.id);
                          } else if (target) {
                            setEditingListing(target);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#FEF3C7] hover:bg-[#FDE68A] border border-[#F59E0B]/40 text-[#92400E] font-semibold min-h-[36px]"
                      >
                        Update / Re-link Model
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {inventoryToast && (
            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B] flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#A981FF]" />
                {inventoryToast}
              </span>
              <button
                type="button"
                onClick={() => setInventoryToast(null)}
                className="text-[#716B7B] hover:text-[#211B2B]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showAddForm && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddFormMode('grouped')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                    addFormMode === 'grouped'
                      ? 'bg-[#A981FF] text-white border-[#A981FF]'
                      : 'bg-white text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
                  }`}
                >
                  Grouped Model Bulk Upload (+ Add Another Device)
                </button>
                <button
                  type="button"
                  onClick={() => setAddFormMode('accessories')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                    addFormMode === 'accessories'
                      ? 'bg-[#A981FF] text-white border-[#A981FF]'
                      : 'bg-white text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
                  }`}
                >
                  Accessories &amp; Gadgets (Bulk Upload)
                </button>
                <button
                  type="button"
                  onClick={() => setAddFormMode('single')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                    addFormMode === 'single'
                      ? 'bg-[#A981FF] text-white border-[#A981FF]'
                      : 'bg-white text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
                  }`}
                >
                  Quick Single Unit Form
                </button>
              </div>

              {addFormMode === 'grouped' ? (
                <VendorBulkListingWizard
                  vendor={vendor}
                  platformConfig={platformConfig}
                  evidenceBatches={evidenceBatches}
                  onPublishGroupedListing={(groupedListing) => {
                    onAddListing(groupedListing);
                    setAddFormSuccess(
                      `Published "${groupedListing.title}" (${groupedListing.variations?.length || 1} unit(s), total stock ${groupedListing.totalStock}) cleanly to your storefront.`
                    );
                    setShowAddForm(false);
                  }}
                  onCancel={() => setShowAddForm(false)}
                />
              ) : addFormMode === 'accessories' ? (
                <VendorBulkAccessoryWizard
                  vendor={vendor}
                  evidenceBatches={evidenceBatches}
                  onPublishAccessories={async (newAccessoryListings) => {
                    if (onAddMultipleListings) {
                      const res = await onAddMultipleListings(newAccessoryListings);
                      if (res && res.ok === false) {
                        return res;
                      }
                    } else {
                      for (const item of newAccessoryListings) {
                        await onAddListing(item);
                      }
                    }
                    setAddFormSuccess(
                      `Published ${newAccessoryListings.length} accessory & gadget item(s) directly to your storefront and live marketplace.`
                    );
                    setShowAddForm(false);
                    return { ok: true, savedCount: newAccessoryListings.length };
                  }}
                  onCancel={() => setShowAddForm(false)}
                />
              ) : (
            <form
              onSubmit={handleCreateListing}
              className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EAE6F0]">
                <div>
                  <h3 className="text-sm font-semibold text-[#211B2B]">List Pre-Owned Technology</h3>
                  <p className="text-[#716B7B]">
                    Use everyday English, separate cosmetic grade from functionality, and keep Model Year separate from Year Made.
                  </p>
                </div>
                {!platformConfig.brandNewEnabled && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] font-medium text-[#30102F]">
                    <Lock className="w-3.5 h-3.5 text-[#A981FF]" />
                    Foreign-Origin Pre-Owned Policy
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Category</label>
                  <select
                    value={newCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as Category;
                      setNewCategory(nextCat);
                      setNewSubcategory(getSubcategoriesForCategory(nextCat)[0]?.id || '');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                {getSubcategoriesForCategory(newCategory).length > 0 && (
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Subcategory</label>
                    <select
                      aria-label="Subcategory"
                      value={newSubcategory}
                      onChange={(e) => setNewSubcategory(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                    >
                      {getSubcategoriesForCategory(newCategory).map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="sm:col-span-2 lg:col-span-3 p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5">
                  <label className="flex items-center gap-2 font-semibold text-[#211B2B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newIsCustomised}
                      onChange={(e) => setNewIsCustomised(e.target.checked)}
                      className="accent-[#A981FF]"
                    />
                    <span>Customised / Body-Converted Device (e.g. iPhone 13 Pro Max in 17 Pro Housing)</span>
                  </label>
                  {newIsCustomised && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                      <div>
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Original Manufacturer *</label>
                        <input
                          type="text"
                          value={newOrigManufacturer}
                          onChange={(e) => setNewOrigManufacturer(e.target.value)}
                          placeholder="e.g. Apple"
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Original Base Model *</label>
                        <input
                          type="text"
                          value={newOrigModel}
                          onChange={(e) => setNewOrigModel(e.target.value)}
                          placeholder="e.g. iPhone 13 Pro Max"
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Custom Finish / Style *</label>
                        <input
                          type="text"
                          value={newRequestedFinish}
                          onChange={(e) => setNewRequestedFinish(e.target.value)}
                          placeholder="e.g. 17 Pro Cosmic Orange Style"
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Modified Parts (comma separated)</label>
                        <input
                          type="text"
                          value={newModifiedParts}
                          onChange={(e) => setNewModifiedParts(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Original Parts Retained</label>
                        <input
                          type="text"
                          value={newOriginalPartsRetained}
                          onChange={(e) => setNewOriginalPartsRetained(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Warranty Impact Disclosure</label>
                        <input
                          type="text"
                          value={newWarrantyImpactNotes}
                          onChange={(e) => setNewWarrantyImpactNotes(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2 lg:col-span-3">
                        <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Honest Customer Disclosure Statement</label>
                        <input
                          type="text"
                          value={newCustomDisclosureStatement}
                          onChange={(e) => setNewCustomDisclosureStatement(e.target.value)}
                          placeholder="e.g. Original Apple iPhone 13 Pro Max internals inside custom rear housing."
                          className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#EAE6F0] space-y-2.5">
                    <label className="flex items-center gap-2 font-semibold text-[#211B2B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newIsBodyReplaced}
                        onChange={(e) => setNewIsBodyReplaced(e.target.checked)}
                        className="accent-[#A981FF]"
                      />
                      <span>Replaced-Body Device (Back Glass, Frame, Housing, or Hinge Replaced)</span>
                    </label>
                    {newIsBodyReplaced && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                        <div className="sm:col-span-2 lg:col-span-3">
                          <div className="text-[11px] font-medium text-[#211B2B] mb-1">Replaced Body Components *</div>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: 'full_body', label: 'Full Body / Housing' },
                                { id: 'rear_housing', label: 'Rear Housing' },
                                { id: 'front_frame', label: 'Front Frame' },
                                { id: 'back_cover', label: 'Back Glass / Cover' },
                              ] as Array<{ id: ReplacedBodyComponent; label: string }>
                            ).map((comp) => {
                              const active = newReplacedComponents.includes(comp.id);
                              return (
                                <button
                                  key={comp.id}
                                  type="button"
                                  onClick={() =>
                                    setNewReplacedComponents((prev) =>
                                      active ? prev.filter((c) => c !== comp.id) : [...prev, comp.id]
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                                    active
                                      ? 'bg-[#24212B] text-white border-[#24212B]'
                                      : 'bg-white text-[#4A4356] border-[#EAE6F0]'
                                  }`}
                                >
                                  {comp.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Part Origin *</label>
                          <select
                            value={newBodyPartOrigin}
                            onChange={(e) => setNewBodyPartOrigin(e.target.value as ReplacedBodyPartOrigin)}
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                          >
                            <option value="Original">Original / OEM Donor Part</option>
                            <option value="Aftermarket">Aftermarket Replacement Part</option>
                            <option value="Unknown">Unknown / Undisclosed Origin</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Replaced-Body Disclosure Summary</label>
                          <input
                            type="text"
                            value={newBodyDisclosureSummary}
                            onChange={(e) => setNewBodyDisclosureSummary(e.target.value)}
                            placeholder="e.g. Rear glass and titanium frame replaced with OEM donor housing; Face ID original."
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-[11px] text-[#211B2B]">
                          <input
                            type="checkbox"
                            checked={newBodyEvidenceAvailable}
                            onChange={(e) => setNewBodyEvidenceAvailable(e.target.checked)}
                            className="accent-[#A981FF]"
                          />
                          <span>Repair / part invoice evidence available</span>
                        </label>
                        <label className="flex items-center gap-2 text-[11px] text-[#211B2B]">
                          <input
                            type="checkbox"
                            checked={newBodyAffectsFit}
                            onChange={(e) => setNewBodyAffectsFit(e.target.checked)}
                            className="accent-[#A981FF]"
                          />
                          <span>Affects standard case/water-resistance fit</span>
                        </label>
                        <div>
                          <input
                            type="text"
                            value={newBodyLimitations}
                            onChange={(e) => setNewBodyLimitations(e.target.value)}
                            placeholder="Optional water-resistance / fit note"
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Condition</label>
                  <select
                    value={newCondition}
                    onChange={(e) => setNewCondition(e.target.value as DeviceCondition)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Foreign-Used">Foreign-Used</option>
                    <option value="Brand-New" disabled={!platformConfig.brandNewEnabled}>
                      Brand-New {!platformConfig.brandNewEnabled ? '(Disabled by Admin)' : ''}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Brand</label>
                  <input
                    type="text"
                    required
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    placeholder="e.g. Apple, Dell, Sony"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Model Name</label>
                  <input
                    type="text"
                    required
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    placeholder="e.g. iPhone 13, XPS 13"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#211B2B] mb-1">Listing Title</label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Auto-filled if left blank (e.g. Apple iPhone 13 128GB Pre-Owned)"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Model Year</label>
                  <input
                    type="number"
                    value={newModelYear}
                    onChange={(e) => setNewModelYear(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Year Made Certainty</label>
                  <select
                    value={newYearMadePrecision}
                    onChange={(e) => setNewYearMadePrecision(e.target.value as YearMadePrecision)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="known">Known exact year</option>
                    <option value="approximate">Approximate year</option>
                    <option value="unknown">Not sure</option>
                  </select>
                </div>

                {newYearMadePrecision !== 'unknown' && (
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Year Made</label>
                    <input
                      type="number"
                      value={newYearMade}
                      onChange={(e) => setNewYearMade(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Year Purchased (Optional)</label>
                  <input
                    type="number"
                    value={newYearPurchased}
                    onChange={(e) => setNewYearPurchased(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Price (NGN)</label>
                  <input
                    type="number"
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Cosmetic Grade (Appearance Only)</label>
                  <select
                    aria-label="Cosmetic Grade"
                    value={newGrade}
                    onChange={(e) => setNewGrade(e.target.value as CosmeticGrade)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Grade A">Excellent (Grade A) — Nearly flawless appearance</option>
                    <option value="Grade B">Very Good (Grade B) — Minor scratches or cosmetic marks</option>
                    <option value="Grade C">Good (Grade C) — Visible scratches, dents or signs of use</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Functionality Status</label>
                  <select
                    aria-label="Functionality Status"
                    value={newFunctionalStatus}
                    onChange={(e) => setNewFunctionalStatus(e.target.value as FunctionalTestStatus)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Fully Functional">Fully Functional (All checks tested & passed)</option>
                    <option value="Functional With Disclosed Limitations">Functional With Disclosed Limitations</option>
                    <option value="Not Tested">Not Tested / Partially Tested</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">SIM / Network Status</label>
                  <select
                    aria-label="SIM and Network Status"
                    value={newSimLockStatus}
                    onChange={(e) =>
                      setNewSimLockStatus(e.target.value as 'Unlocked' | 'Carrier Locked' | 'Wi-Fi Only')
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Unlocked">SIM Unlocked (All Networks)</option>
                    <option value="Carrier Locked">Carrier / SIM Locked</option>
                    <option value="Wi-Fi Only">Wi-Fi Only (No SIM)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Battery History</label>
                  <select
                    aria-label="Battery Replacement History"
                    value={newBatteryReplaced}
                    onChange={(e) =>
                      setNewBatteryReplaced(e.target.value as 'Original' | 'Replaced' | 'Unknown')
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Original">Original Battery</option>
                    <option value="Replaced">Battery Replaced</option>
                    <option value="Unknown">Not Disclosed / Unknown</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Screen History</label>
                  <select
                    aria-label="Screen Originality History"
                    value={newScreenOriginality}
                    onChange={(e) =>
                      setNewScreenOriginality(
                        e.target.value as 'Original, verified' | 'Replaced OEM' | 'Replaced Aftermarket'
                      )
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Original, verified">Original Screen (Verified)</option>
                    <option value="Replaced OEM">Screen Replaced (OEM)</option>
                    <option value="Replaced Aftermarket">Screen Replaced (Aftermarket)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Color</label>
                  <input
                    type="text"
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Storage / Capacity</label>
                  <input
                    type="text"
                    value={newStorage}
                    onChange={(e) => setNewStorage(e.target.value)}
                    placeholder="e.g. 128GB or N/A"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">RAM / Memory</label>
                  <input
                    type="text"
                    value={newRam}
                    onChange={(e) => setNewRam(e.target.value)}
                    placeholder="e.g. 8GB or 16GB"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                {newCategory === 'phones' && (
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Battery Health (%)</label>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={newBatteryHealth}
                      onChange={(e) => setNewBatteryHealth(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Available Stock</label>
                  <input
                    type="number"
                    min={1}
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Source Country</label>
                  <input
                    type="text"
                    value={newSourceCountry}
                    onChange={(e) => setNewSourceCountry(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Import Batch Reference *</label>
                  <input
                    type="text"
                    required
                    value={newBatchRef}
                    onChange={(e) => setNewBatchRef(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">IMEI or Serial Number *</label>
                  <input
                    type="text"
                    required
                    value={newImeiOrSerial}
                    onChange={(e) => setNewImeiOrSerial(e.target.value)}
                    placeholder="e.g. 358911240981122"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#211B2B] mb-1">Product Image URL (Optional)</label>
                  <input
                    type="url"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="Leave blank to use clean category graphic"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
              </div>

              {/* Automatic Product Specifications (Vendor-Editable) */}
              <div
                data-testid="vendor-auto-specs-panel"
                className="p-4 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#24212B]">
                      Product Specifications (Auto-Populated — Editable)
                    </div>
                    <p className="text-[11px] text-[#716B7B]">
                      Automatically matched from Brand &amp; Model for the Product Detail specs table. Adjust any field if needed.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSpecsManuallyEdited(false);
                      syncAutoPopulatedAddSpecs();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-white hover:bg-[#F5F0FF] text-[11px] font-semibold text-[#5B37B7]"
                  >
                    Reset to Auto Specs
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">Series</label>
                    <input
                      type="text"
                      aria-label="Specification Series"
                      value={newSeries}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewSeries(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">Screen Size</label>
                    <input
                      type="text"
                      aria-label="Specification Screen Size"
                      value={newScreenSize}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewScreenSize(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">Screen Type</label>
                    <input
                      type="text"
                      aria-label="Specification Screen Type"
                      value={newScreenType}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewScreenType(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">
                      Operating System / Chip
                    </label>
                    <input
                      type="text"
                      aria-label="Specification Operating System and Chip"
                      value={newOsChip}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewOsChip(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">Release Date</label>
                    <input
                      type="text"
                      aria-label="Specification Release Date"
                      value={newReleaseDate}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewReleaseDate(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">
                      Connectivity / 5G
                    </label>
                    <input
                      type="text"
                      aria-label="Specification Connectivity"
                      value={newConnectivity}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewConnectivity(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#24212B] mb-1">Weight</label>
                    <input
                      type="text"
                      aria-label="Specification Weight"
                      value={newWeight}
                      onChange={(e) => {
                        setSpecsManuallyEdited(true);
                        setNewWeight(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Plain-English Disclosed Issues */}
              <div className="p-4 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] space-y-2.5">
                <div className="font-semibold text-[#C53030] flex items-center gap-1.5">
                  <AlertOctagon className="w-4 h-4" />
                  Disclosed Issues or Repairs (Highlighted Clearly in Red for Buyers)
                </div>
                <div className="flex flex-wrap gap-2">
                  {PLAIN_ENGLISH_ISSUE_PRESETS.map((preset) => {
                    const selected = newSelectedIssues.includes(preset.label);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleToggleIssuePreset(preset.label)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                          selected
                            ? 'bg-[#D9534F] text-white border-[#D9534F]'
                            : 'bg-white text-[#211B2B] border-[#FED7D7]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={newCustomIssue}
                  onChange={(e) => setNewCustomIssue(e.target.value)}
                  placeholder="Optional extra disclosure in simple English (e.g. Charger port replaced)"
                  className="w-full px-3 py-2 rounded-xl border border-[#FED7D7] bg-white text-[#211B2B]"
                />
              </div>

              {/* Structured Description */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Overview (Simple English)</label>
                  <textarea
                    rows={2}
                    value={newOverview}
                    onChange={(e) => setNewOverview(e.target.value)}
                    placeholder="Describe overall performance and condition simply."
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Included in Box</label>
                  <textarea
                    rows={2}
                    value={newIncludedItems}
                    onChange={(e) => setNewIncludedItems(e.target.value)}
                    placeholder="Device only (list extra items only if genuinely included)"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Previous Repairs</label>
                  <input
                    type="text"
                    value={newPreviousRepairs}
                    onChange={(e) => setNewPreviousRepairs(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Known Limitations</label>
                  <input
                    type="text"
                    value={newKnownLimitations}
                    onChange={(e) => setNewKnownLimitations(e.target.value)}
                    placeholder="Leave blank if none"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
              </div>

              {addFormErrors.length > 0 && (
                <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] space-y-1">
                  {addFormErrors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="px-4 py-2.5 rounded-xl border border-[#EAE6F0] text-[#211B2B] font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => submitNewListing('Draft')}
                    className="px-4 py-2.5 rounded-xl border border-[#D0BCFC] bg-[#FAF8F4] hover:bg-[#F5F0FF] text-[#24212B] font-semibold"
                  >
                    Save as Draft
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-medium"
                  >
                    Publish Pre-Owned Product
                  </button>
                </div>
              </form>
              )}
            </div>
          )}

          {/* Status Filter Tabs */}
          <div className="flex flex-wrap gap-2">
            {(['All', 'Active', 'Paused', 'Pending Review', 'Draft', 'Sold', 'Archived'] as const).map(
              (st) => {
                const count =
                  st === 'All'
                    ? vendorListings.length
                    : vendorListings.filter((l) => l.status === st).length;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setProductStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                      productStatusFilter === st
                        ? 'bg-[#A981FF] text-white border-[#A981FF]'
                        : 'bg-white text-[#4A4356] border-[#EAE6F0]'
                    }`}
                  >
                    {st} ({count})
                  </button>
                );
              }
            )}
            <span className="w-px h-6 bg-[#EAE6F0] mx-1 hidden sm:inline-block" aria-hidden="true" />
            {(
              [
                { key: 'All', label: 'All Fulfilment' },
                { key: 'ready_stock', label: `Ready Stock (${vendorListings.length - preorderListingsCount})` },
                { key: 'preorder', label: `Pre-order (${preorderListingsCount})` },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                data-testid={`vendor-listing-fulfillment-filter-${chip.key}`}
                onClick={() => setProductFulfillmentFilter(chip.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                  productFulfillmentFilter === chip.key
                    ? 'bg-[#30102F] text-white border-[#30102F]'
                    : 'bg-[#FAF9FC] text-[#30102F] border-[#D0BCFC]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Products & Inventory Management Table */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EAE6F0] bg-[#FAF9FC] flex flex-wrap items-center justify-between gap-2 text-xs text-[#716B7B]">
              <span>Drag rows or use Move Up / Move Down to control public storefront display order.</span>
              <span className="font-medium text-[#211B2B]">{filteredProducts.length} shown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#EAE6F0] text-[11px] text-[#716B7B] bg-white">
                    <th className="py-3 px-3 font-medium">Order</th>
                    <th className="py-3 px-3 font-medium">Device & Grade</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-3 font-medium">Price (₦)</th>
                    <th className="py-3 px-3 font-medium">Stock</th>
                    <th className="py-3 px-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6F0]">
                  {filteredProducts.map((item, idx) => {
                    const currentStock = item.stockQuantity ?? item.totalStock ?? 1;
                    const draftPriceStr =
                      inlinePriceDrafts[item.id] ?? String(item.price);
                    const isPaused = item.status === 'Paused';
                    const prevItem = filteredProducts[idx - 1];
                    const nextItem = filteredProducts[idx + 1];

                    const commitInlinePrice = (valStr: string) => {
                      const numeric = Number(valStr.replace(/[^\d]/g, ''));
                      if (numeric >= 1000 && numeric !== item.price) {
                        onUpdateListing(item.id, { price: numeric }, 'Inline inventory price edit');
                        setInventoryToast(`Updated price for ${item.title} to ${formatNaira(numeric)}.`);
                      }
                      setInlinePriceDrafts((prev) => {
                        const copy = { ...prev };
                        delete copy[item.id];
                        return copy;
                      });
                    };

                    const stepStock = (delta: number) => {
                      const nextStock = Math.max(0, currentStock + delta);
                      onUpdateListing(
                        item.id,
                        { stockQuantity: nextStock, totalStock: nextStock },
                        'Inline inventory stock adjustment'
                      );
                      setInventoryToast(`Updated stock for ${item.title} to ${nextStock} unit(s).`);
                    };

                    const variantsExpanded = Boolean(expandedVariantIds[item.id]);

                    return (
                      <React.Fragment key={item.id}>
                      <tr
                        draggable={Boolean(onReorderListings)}
                        onDragStart={() => setDraggedListingId(item.id)}
                        onDragOver={(e) => {
                          if (draggedListingId) e.preventDefault();
                        }}
                        onDrop={() => {
                          if (draggedListingId && draggedListingId !== item.id && onReorderListings) {
                            const next = reorderVendorListingSequence(
                              listings,
                              vendor.id,
                              draggedListingId,
                              item.id
                            );
                            onReorderListings(next);
                            setInventoryToast('Updated public storefront display order.');
                          }
                          setDraggedListingId(null);
                        }}
                        className={`hover:bg-[#FAF9FC] transition-colors ${
                          draggedListingId === item.id ? 'opacity-50 bg-[#F5F0FF]' : ''
                        }`}
                      >
                        <td className="py-3 px-3 align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <GripVertical
                              className="w-4 h-4 text-[#716B7B] cursor-grab"
                              aria-hidden="true"
                            />
                            <button
                              type="button"
                              disabled={!prevItem || !onReorderListings}
                              aria-label={`Move ${item.title} up`}
                              onClick={() => {
                                if (!prevItem || !onReorderListings) return;
                                onReorderListings(
                                  reorderVendorListingSequence(
                                    listings,
                                    vendor.id,
                                    item.id,
                                    prevItem.id
                                  )
                                );
                                setInventoryToast(`Moved "${item.title}" up in storefront order.`);
                              }}
                              className="p-1 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] disabled:opacity-35 hover:border-[#A981FF]"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!nextItem || !onReorderListings}
                              aria-label={`Move ${item.title} down`}
                              onClick={() => {
                                if (!nextItem || !onReorderListings) return;
                                onReorderListings(
                                  reorderVendorListingSequence(
                                    listings,
                                    vendor.id,
                                    item.id,
                                    nextItem.id
                                  )
                                );
                                setInventoryToast(`Moved "${item.title}" down in storefront order.`);
                              }}
                              className="p-1 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] disabled:opacity-35 hover:border-[#A981FF]"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <div className="flex items-center gap-2.5 min-w-[200px]">
                            <SmartImage
                              src={item.images[0]}
                              alt={item.title}
                              category={item.category}
                              className="w-11 h-11 rounded-xl object-cover border border-[#EAE6F0] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[#211B2B] truncate max-w-[220px]">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-[#716B7B] flex flex-wrap items-center gap-1.5">
                                <span>
                                  {item.availabilityType === 'preorder' ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-[#30102F] text-white text-[9px] font-semibold uppercase tracking-wide">
                                      Pre-order
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-1.5 py-0.5 mr-1 rounded bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0] text-[9px] font-semibold uppercase tracking-wide">
                                      Ready Stock
                                    </span>
                                  )}
                                  {item.cosmeticGrade}
                                  {item.variations && item.variations.length > 0
                                    ? ` · ${item.variations.length} variants (From ${formatNaira(getListingStartingPrice(item).price)})`
                                    : ''}
                                  {item.batchReference ? ` · ${item.batchReference}` : ''}
                                </span>
                                {item.variations && item.variations.length > 0 && (
                                  <button
                                    type="button"
                                    data-testid={`vendor-expand-variants-${item.id}`}
                                    onClick={() =>
                                      setExpandedVariantIds((prev) => ({
                                        ...prev,
                                        [item.id]: !prev[item.id],
                                      }))
                                    }
                                    className="px-1.5 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] text-[#6B3FA0] font-semibold hover:border-[#A981FF]"
                                  >
                                    {variantsExpanded ? 'Hide Variants' : `Manage Variants (${item.variations.length})`}
                                  </button>
                                )}
                              </div>
                              {(isCustomisedListing(item) || isBodyReplacedListing(item)) && (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {isCustomisedListing(item) && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#24212B] text-[#D0BCFC] text-[9px] font-bold uppercase tracking-wider">
                                      Customised
                                    </span>
                                  )}
                                  {isBodyReplacedListing(item) && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] text-[#24212B] text-[9px] font-bold uppercase tracking-wider">
                                      Body Replaced
                                    </span>
                                  )}
                                </div>
                              )}
                              {item.disclosedFaults && item.disclosedFaults.length > 0 && (
                                <div className="text-[10px] text-[#C53030] truncate max-w-[220px]">
                                  Disclosed: {item.disclosedFaults.join(', ')}
                                </div>
                              )}
                              {(listingWishlistCounts[item.id] ?? 0) > 0 && (
                                <div className="text-[10px] font-medium text-[#6B3FA0] tabular-nums">
                                  ♥ {listingWishlistCounts[item.id]} buyer{listingWishlistCounts[item.id] === 1 ? '' : 's'} saved
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-medium border ${
                              item.status === 'Active'
                                ? 'bg-[#F0F9F4] text-[#238653] border-[#CBEAD8]'
                                : item.status === 'Paused'
                                ? 'bg-[#FAF9FC] text-[#716B7B] border-[#EAE6F0]'
                                : 'bg-[#F5F0FF] text-[#211B2B] border-[#D0BCFC]'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <span className="text-[#716B7B] font-medium">₦</span>
                            <input
                              type="number"
                              min={1000}
                              aria-label={`Price for ${item.title}`}
                              value={draftPriceStr}
                              onChange={(e) =>
                                setInlinePriceDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              onBlur={(e) => commitInlinePrice(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlinePrice((e.target as HTMLInputElement).value);
                                }
                              }}
                              className="w-24 px-2 py-1 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-medium text-[#211B2B] focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </td>
                        <td className="py-3 px-3 align-middle whitespace-nowrap">
                          <div className="inline-flex items-center rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]">
                            <button
                              type="button"
                              aria-label={`Decrease stock for ${item.title}`}
                              onClick={() => stepStock(-1)}
                              className="px-2 py-1 text-[#211B2B] hover:bg-white rounded-l-lg"
                            >
                              -
                            </button>
                            <span className="px-2.5 py-1 font-semibold text-[#211B2B] min-w-[28px] text-center">
                              {currentStock}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase stock for ${item.title}`}
                              onClick={() => stepStock(1)}
                              className="px-2 py-1 text-[#211B2B] hover:bg-white rounded-r-lg"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-middle whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {item.status === 'Draft' ? (
                              <button
                                type="button"
                                data-testid={`vendor-publish-draft-${item.id}`}
                                onClick={() => {
                                  onUpdateListing(
                                    item.id,
                                    { status: 'Active' },
                                    'Vendor published draft listing'
                                  );
                                  setInventoryToast(`${item.title} is now published live on the marketplace.`);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                              >
                                <Play className="w-3 h-3" />
                                Publish
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextStatus = isPaused ? 'Active' : 'Paused';
                                  onUpdateListing(
                                    item.id,
                                    { status: nextStatus },
                                    `Vendor toggled status to ${nextStatus}`
                                  );
                                  setInventoryToast(
                                    `${item.title} is now ${nextStatus === 'Paused' ? 'Paused (hidden from buyers)' : 'Active live on storefront'}.`
                                  );
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium ${
                                  isPaused
                                    ? 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
                                    : 'bg-white border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
                                }`}
                              >
                                {isPaused ? (
                                  <>
                                    <Play className="w-3 h-3 text-[#A981FF]" />
                                    Resume
                                  </>
                                ) : (
                                  <>
                                    <Pause className="w-3 h-3 text-[#716B7B]" />
                                    Pause
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (onSelectProductRoute) {
                                  onSelectProductRoute(item.id);
                                } else {
                                  openEditModal(item);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#211B2B]"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#A981FF]" />
                              Edit
                            </button>
                            <button
                              type="button"
                              data-testid={`vendor-listing-specs-history-${item.id}`}
                              onClick={() => setExtendedEditListing(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D0BCFC] hover:border-[#A981FF] font-medium text-[#5E3AB8]"
                            >
                              Specs &amp; History
                            </button>
                          </div>
                        </td>
                      </tr>
                      {item.variations && item.variations.length > 0 && variantsExpanded && (
                        <tr className="bg-[#FAF8F4]">
                          <td colSpan={6} className="px-4 py-3 border-b border-[#EAE6F0]">
                            <div className="rounded-xl bg-white border border-[#EAE6F0] p-3 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[#211B2B]">
                                  Child Configuration Inventory ({item.variations.length} options) — Sibling options stay unaffected when editing one row
                                </span>
                                <span className="text-[11px] text-[#716B7B]">
                                  Use Stock +/- or Enable/Disable per configuration
                                </span>
                              </div>
                              <div className="divide-y divide-[#EAE6F0]">
                                {item.variations.map((v) => {
                                  const avail = getVariationAvailableStock(v);
                                  const statusLabel = v.disabled
                                    ? 'Disabled'
                                    : avail <= 0
                                    ? 'Sold Out'
                                    : 'In Stock';
                                  const applySingleVarPatch = (patch: Partial<ProductVariation>, reason: string) => {
                                    const nextVars = (item.variations || []).map((cur) => {
                                      if (cur.id !== v.id) return cur;
                                      const merged = { ...cur, ...patch };
                                      const nextStock = Math.max(0, Math.floor(merged.stockQuantity));
                                      const isDis = Boolean(merged.disabled);
                                      return {
                                        ...merged,
                                        stockQuantity: nextStock,
                                        isAvailable: !isDis && getVariationAvailableStock({ ...merged, stockQuantity: nextStock, disabled: isDis, isAvailable: true }) > 0,
                                      };
                                    });
                                    const totalActive = nextVars.reduce(
                                      (s, x) => s + (!x.disabled ? Math.max(0, x.stockQuantity) : 0),
                                      0
                                    );
                                    const inStockPrices = nextVars
                                      .filter((x) => !x.disabled && getVariationAvailableStock(x) > 0)
                                      .map((x) => x.price);
                                    const fallbackPrices = nextVars
                                      .filter((x) => !x.disabled)
                                      .map((x) => x.price);
                                    const nextPrice =
                                      inStockPrices.length > 0
                                        ? Math.min(...inStockPrices)
                                        : fallbackPrices.length > 0
                                        ? Math.min(...fallbackPrices)
                                        : item.price;
                                    onUpdateListing(
                                      item.id,
                                      {
                                        variations: nextVars,
                                        stockQuantity: totalActive,
                                        totalStock: totalActive,
                                        price: nextPrice,
                                      },
                                      reason
                                    );
                                  };
                                  return (
                                    <div
                                      key={v.id}
                                      className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                    >
                                      <div className="min-w-[200px]">
                                        <div className="font-semibold text-[#211B2B]">
                                          {formatVariationAttributesSummary(v, item.category)}
                                        </div>
                                        <div className="text-[#716B7B] font-mono">
                                          Avail: {avail} · Reserved: {v.reservedQuantity ?? 0} · Sold: {v.soldQuantity ?? 0} · Price: {formatNaira(v.price)}
                                        </div>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span
                                          className={`px-2 py-0.5 rounded font-semibold ${
                                            statusLabel === 'In Stock'
                                              ? 'bg-[#F0F9F4] text-[#238653]'
                                              : statusLabel === 'Disabled'
                                              ? 'bg-[#24212B] text-white'
                                              : 'bg-[#FFF5F5] text-[#C53030]'
                                          }`}
                                        >
                                          {statusLabel}
                                        </span>
                                        <div className="inline-flex items-center rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]">
                                          <button
                                            type="button"
                                            aria-label={`Decrease variant stock ${v.id}`}
                                            onClick={() =>
                                              applySingleVarPatch(
                                                { stockQuantity: Math.max(0, v.stockQuantity - 1) },
                                                `Vendor decreased stock for ${v.id}`
                                              )
                                            }
                                            className="px-2 py-1 hover:bg-white rounded-l-lg font-semibold"
                                          >
                                            -
                                          </button>
                                          <span className="px-2 py-1 font-mono font-semibold text-[#211B2B]">
                                            {v.stockQuantity}
                                          </span>
                                          <button
                                            type="button"
                                            aria-label={`Increase variant stock ${v.id}`}
                                            onClick={() =>
                                              applySingleVarPatch(
                                                { stockQuantity: v.stockQuantity + 1 },
                                                `Vendor increased stock for ${v.id}`
                                              )
                                            }
                                            className="px-2 py-1 hover:bg-white rounded-r-lg font-semibold"
                                          >
                                            +
                                          </button>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            applySingleVarPatch(
                                              { disabled: !v.disabled },
                                              `Vendor ${v.disabled ? 'enabled' : 'disabled'} variant ${v.id}`
                                            )
                                          }
                                          className="px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-white hover:border-[#A981FF] font-medium text-[#211B2B]"
                                        >
                                          {v.disabled ? 'Enable' : 'Disable'}
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Compatible Accessories Linker (Same-Vendor Priority) */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#A981FF]" />
                  Link Compatible Accessories (Complete Your Setup)
                </h3>
                <p className="text-[#716B7B] mt-0.5">
                  Explicitly pair your devices with chargers, cases, audio gear, or sleeves so they appear first in buyers&apos; Complete Your Setup panel.
                </p>
              </div>
            </div>
            {compatFeedback && (
              <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                {compatFeedback}
              </div>
            )}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCompatFeedback(null);
                const dId =
                  compatDeviceId ||
                  vendorListings.find(
                    (l) => !['accessories', 'computer_accessories', 'audio'].includes(l.category)
                  )?.id;
                const aId =
                  compatAccId ||
                  vendorListings.find((l) =>
                    ['accessories', 'computer_accessories', 'audio'].includes(l.category)
                  )?.id;
                if (!dId || !aId) {
                  setCompatFeedback('Add at least one device and one accessory listing to link them.');
                  return;
                }
                const res = await linkVendorCompatibleAccessoryApi(dId, {
                  accessoryListingId: aId,
                  compatibilityNotes: compatNote.trim() || undefined,
                });
                if (!res.ok) {
                  setCompatFeedback(res.error || 'Could not link compatible accessory.');
                  return;
                }
                setCompatFeedback('Linked compatible accessory cleanly — now prioritized on product page.');
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
            >
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Device Listing</label>
                <select
                  value={compatDeviceId}
                  onChange={(e) => setCompatDeviceId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                >
                  <option value="">Select device...</option>
                  {vendorListings
                    .filter((l) => !['accessories', 'computer_accessories', 'audio'].includes(l.category))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Compatible Accessory</label>
                <select
                  value={compatAccId}
                  onChange={(e) => setCompatAccId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                >
                  <option value="">Select accessory...</option>
                  {vendorListings
                    .filter((l) => ['accessories', 'computer_accessories', 'audio'].includes(l.category))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({formatNaira(l.price)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Compatibility Note</label>
                <input
                  type="text"
                  value={compatNote}
                  onChange={(e) => setCompatNote(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
              >
                Link Accessory
              </button>
            </form>
          </div>

          {/* Customise Studio: Services & Verified Customised Listings */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE6F0] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#A981FF]" />
                  UrPlug Customise Studio (Bespoke Services &amp; Converted Builds)
                </h3>
                <p className="text-[#716B7B] mt-0.5">
                  Offer transparent conversion/customisation services or list ready-made customised builds while always naming the original base model.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#FAF8F4] border border-[#D0BCFC] text-[#24212B] font-medium">
                {customiseServices.length} Service(s) · {customiseRequests.length} Request(s)
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Publish Customise Service */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCsFeedback(null);
                  const res = await createVendorCustomiseServiceApi({
                    title: csTitle.trim(),
                    description: csDesc.trim(),
                    compatibleModels: csModels
                      .split(',')
                      .map((m) => m.trim())
                      .filter(Boolean),
                    pricingType: csPricingType,
                    basePriceNaira: Math.max(0, Number(csPrice) || 0),
                    turnaroundDays: Math.max(1, Number(csTurnaround) || 5),
                    workmanshipWarrantyMonths: Math.max(0, Number(csWorkMonths) || 3),
                    partsWarrantyMonths: Math.max(0, Number(csPartsMonths) || 3),
                    isActive: true,
                  });
                  if (!res.ok) {
                    setCsFeedback(res.error || 'Could not publish customise service.');
                    return;
                  }
                  setCsTitle('');
                  setCsDesc('');
                  setCsFeedback('Customisation service published to UrPlug Customise Marketplace.');
                  await loadVendorCustomiseStudio();
                }}
                className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
              >
                <div className="font-semibold text-[#211B2B]">Publish Customisation Service</div>
                {csFeedback && (
                  <div className="p-2 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                    {csFeedback}
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={csTitle}
                  onChange={(e) => setCsTitle(e.target.value)}
                  placeholder="Service Title (e.g. iPhone 13 Pro -> 17 Pro Titanium Housing)"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <textarea
                  rows={2}
                  required
                  value={csDesc}
                  onChange={(e) => setCsDesc(e.target.value)}
                  placeholder="Describe housing swap, tolerances, retained OEM parts..."
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  required
                  value={csModels}
                  onChange={(e) => setCsModels(e.target.value)}
                  placeholder="Compatible base models (comma separated)"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={csPricingType}
                    onChange={(e) => setCsPricingType(e.target.value as 'fixed' | 'quote_based')}
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  >
                    <option value="fixed">Fixed Price</option>
                    <option value="quote_based">Quote-Based</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={csPrice}
                    onChange={(e) => setCsPrice(e.target.value)}
                    placeholder="Base ₦"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={csTurnaround}
                    onChange={(e) => setCsTurnaround(e.target.value)}
                    placeholder="Days"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <input
                    type="number"
                    min={0}
                    value={csWorkMonths}
                    onChange={(e) => setCsWorkMonths(e.target.value)}
                    placeholder="Work Warranty (mo)"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                >
                  Publish Customise Service
                </button>
              </form>

              {/* Publish Ready Customised Device Listing */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setClFeedback(null);
                  const res = await createVendorCustomisedListingApi({
                    title: clTitle.trim(),
                    category: clCategory,
                    brand: clBrand.trim(),
                    model: clModel.trim(),
                    price: Math.max(1000, Number(clPrice) || 0),
                    stockQuantity: Math.max(1, Number(clStock) || 1),
                    cosmeticGrade: 'Grade A',
                    images: [],
                    originalManufacturer: clOrigMfr.trim(),
                    originalModel: clOrigModel.trim(),
                    requestedFinish: clFinish.trim(),
                    modifiedParts: clModParts.split(',').map((s) => s.trim()).filter(Boolean),
                    originalPartsRetained: clRetainedParts.split(',').map((s) => s.trim()).filter(Boolean),
                    warrantyImpactNotes: clWarrantyImpact.trim(),
                    disclosureStatement: clDisclosure.trim(),
                  });
                  if (!res.ok) {
                    setClFeedback(res.error || 'Could not publish customised device listing.');
                    return;
                  }
                  setClTitle('');
                  setClFeedback('Verified customised device published with honest original base model disclosure.');
                }}
                className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
              >
                <div className="font-semibold text-[#211B2B]">Publish Ready-Made Customised Device</div>
                {clFeedback && (
                  <div className="p-2 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                    {clFeedback}
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={clTitle}
                  onChange={(e) => setClTitle(e.target.value)}
                  placeholder="Title MUST include base model (e.g. Customised iPhone 13 Pro Max — 17 Pro Finish)"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <select
                    value={clCategory}
                    onChange={(e) => setClCategory(e.target.value as any)}
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  >
                    <option value="phones">Phones</option>
                    <option value="laptops">Laptops</option>
                    <option value="tablets">Tablets</option>
                    <option value="smartwatches">Smartwatches</option>
                    <option value="gaming">Gaming</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={clOrigMfr}
                    onChange={(e) => {
                      setClOrigMfr(e.target.value);
                      setClBrand(e.target.value);
                    }}
                    placeholder="Original Brand"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <input
                    type="text"
                    required
                    value={clOrigModel}
                    onChange={(e) => {
                      setClOrigModel(e.target.value);
                      setClModel(e.target.value);
                    }}
                    placeholder="Original Base Model"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={clFinish}
                    onChange={(e) => setClFinish(e.target.value)}
                    placeholder="Custom finish"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <input
                    type="number"
                    required
                    value={clPrice}
                    onChange={(e) => setClPrice(e.target.value)}
                    placeholder="Price ₦"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={clStock}
                    onChange={(e) => setClStock(e.target.value)}
                    placeholder="Stock"
                    className="px-2 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={clDisclosure}
                  onChange={(e) => setClDisclosure(e.target.value)}
                  placeholder="Disclosure statement"
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#24212B] hover:bg-[#3A3545] text-white font-semibold"
                >
                  Publish Customised Build
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ROLE-LOCKED VENDOR ORDERS ACTION CENTRE */}
      {activeTab === 'orders' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">
                Vendor Orders Action Centre ({vendorOrders.length})
              </h2>
              <p className="text-xs text-[#716B7B]">
                Accept new orders, prepare devices, arrange your own dispatchers, and confirm delivery using the customer&apos;s one-time Delivery Verification Code.
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#211B2B]">
              <Lock className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
              <span>Vendors cannot manually mark Delivered; customer OTP or buyer confirmation starts 24h inspection</span>
            </div>
          </div>

          <div
            data-testid="vendor-order-queue-filters"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                { key: 'all', label: `All (${vendorOrders.length})` },
                { key: 'awaiting_action', label: `Awaiting Action (${queueCount('awaiting_action')})` },
                { key: 'ready_stock', label: `Ready for Delivery (${queueCount('ready_stock')})` },
                { key: 'preorder', label: `Pre-orders (${queueCount('preorder')})` },
                { key: 'sourcing', label: `Sourcing (${queueCount('sourcing')})` },
                { key: 'ready_for_dispatch', label: `Ready for Dispatch (${queueCount('ready_for_dispatch')})` },
                { key: 'in_transit', label: `In Transit (${queueCount('in_transit')})` },
                { key: 'delayed', label: `Delayed (${queueCount('delayed')})` },
                { key: 'completed', label: `Completed (${queueCount('completed')})` },
                { key: 'cancelled', label: `Cancelled (${queueCount('cancelled')})` },
                { key: 'disputed', label: `Disputed (${queueCount('disputed')})` },
              ] as Array<{ key: VendorOrderQueueFilter; label: string }>
            ).map((q) => (
              <button
                key={q.key}
                type="button"
                data-testid={`vendor-order-filter-${q.key}`}
                onClick={() => setOrderQueueFilter(q.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  orderQueueFilter === q.key
                    ? 'bg-[#30102F] text-white border-[#30102F]'
                    : 'bg-[#FAF9FC] text-[#30102F] border-[#EAE6F0] hover:border-[#A981FF]'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filteredVendorOrders.map((ord) => {
              const linkedConv = vendorConversations.find((c) => c.orderId === ord.id);
              const isPostDispatch = [
                'In transit',
                'Ready for Pickup',
                'Delivered',
                'Delivered_In_Inspection',
                'Buyer inspection',
                'Completed',
                'Disputed',
                'Dispute_Opened',
                'Refunded',
              ].includes(ord.fulfillmentStatus);
              const awaitingOtpVerification =
                (ord.fulfillmentStatus === 'In transit' ||
                  ord.fulfillmentStatus === 'Ready for Pickup') &&
                !ord.deliveryCodeUsedAt;
              const isDispatchOpen = dispatchFormOrderId === ord.id;
              const otpStatus = otpFeedback[ord.id];
              const isPickupOrder = ord.deliveryMethod === 'physical_pickup';

              return (
                <div
                  key={ord.id}
                  data-testid={`vendor-order-card-${ord.id}`}
                  className="p-4 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#211B2B]">
                        {ord.subOrderNumber || ord.orderNumber}
                      </span>
                      {ord.parentOrderNumber && ord.parentOrderNumber !== ord.orderNumber && (
                        <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] font-mono text-[10px] text-[#716B7B]">
                          Parent: {ord.parentOrderNumber}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded font-medium border ${
                          ord.disputePaused
                            ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                            : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                        }`}
                      >
                        {ord.fulfillmentStatus.replace(/_/g, ' ')}
                      </span>
                      {ord.isGift && (
                        <span className="px-2 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] text-[#7E4EF2] font-semibold">
                          GIFT ORDER · HIDE PRICES
                        </span>
                      )}
                      {(ord.fulfillmentType === 'preorder' || ord.listing?.availabilityType === 'preorder') && (
                        <span className="px-2 py-0.5 rounded bg-[#30102F] text-white text-[10px] font-semibold">
                          PRE-ORDER{ord.delayCount ? ` · ${ord.delayCount} DELAY` : ''}
                        </span>
                      )}
                      {isOrderActionRequiredForVendor(ord) && (
                        <span className="px-2 py-0.5 rounded bg-[#FEF3C7] border border-[#FDE68A] text-[#92400E] text-[10px] font-semibold">
                          Action Required
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-[#211B2B] tabular-nums">
                      {formatNaira(ord.itemPrice + (ord.accessoriesPrice || 0))}
                    </span>
                  </div>

                  {ord.isGift && ord.giftDetails && (
                    <div
                      data-testid={`vendor-gift-packing-note-${ord.id}`}
                      className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] space-y-1"
                    >
                      <div className="font-semibold">
                        Gift Packing Rules: Exclude prices, fees &amp; receipts from parcel
                      </div>
                      <div>
                        Recipient: <strong>{ord.giftDetails.recipientName}</strong> (
                        {ord.giftDetails.recipientAddress.city},{' '}
                        {ord.giftDetails.recipientAddress.state}) · Special gift wrapping is NOT guaranteed.
                      </div>
                      {ord.giftDetails.senderVisibility === 'anonymous' ? (
                        <div className="font-semibold text-[#C53030]">
                          ANONYMOUS SENDER: Do NOT write purchaser/sender name on box, invoice, or greeting note.
                        </div>
                      ) : (
                        <div>
                          Sender to show: <strong>{ord.giftDetails.senderDisplayName || ord.buyerName}</strong>
                        </div>
                      )}
                      {ord.giftDetails.giftMessage && (
                        <div className="italic">Note for recipient: &ldquo;{ord.giftDetails.giftMessage}&rdquo;</div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[#211B2B]">{ord.listing.title}</div>
                      <div className="text-[#716B7B]">
                        {ord.isGift && ord.giftDetails?.senderVisibility === 'anonymous'
                          ? `Gift Recipient: ${ord.giftDetails.recipientName} (Anonymous Sender)`
                          : ord.isGift && ord.giftDetails
                          ? `Gift Recipient: ${ord.giftDetails.recipientName} (from ${ord.giftDetails.senderDisplayName || ord.buyerName})`
                          : `Customer: ${ord.buyerName}`}{' '}
                        ({ord.deliveryAddress.city}, {ord.deliveryAddress.state}) ·{' '}
                        {isPickupOrder ? 'In-Store Pickup' : 'Vendor-Managed Delivery'}
                      </div>
                      {ord.dispatchDetails?.dispatcherOrCourierName && (
                        <div className="text-[11px] text-[#4A4356] mt-0.5">
                          Dispatcher: <strong>{ord.dispatchDetails.dispatcherOrCourierName}</strong> · Ref:{' '}
                          <span className="font-mono">{ord.dispatchDetails.dispatchReference}</span> · ETA:{' '}
                          {ord.dispatchDetails.expectedDeliveryWindow}
                        </div>
                      )}
                    </div>
                  </div>
                  {(ord.fulfillmentType === 'preorder' || ord.listing?.availabilityType === 'preorder') && (
                    <div className="pt-2 border-t border-[#EAE6F0]">
                      <PreorderTimelinePanel
                        orderId={ord.id}
                        viewerRole="vendor"
                        onUpdated={onRefreshState}
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                      {ord.fulfillmentStatus === 'Order placed' && (
                        <button
                          type="button"
                          onClick={() => onUpdateOrderStatus(ord.id, 'Vendor Accepted Order')}
                          className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                        >
                          Accept Order
                        </button>
                      )}
                      {ord.fulfillmentStatus === 'Vendor Accepted Order' && (
                        <button
                          type="button"
                          onClick={() => onUpdateOrderStatus(ord.id, 'Seller preparing device')}
                          className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                        >
                          Start Preparation
                        </button>
                      )}
                      {(ord.fulfillmentStatus === 'Seller preparing device' ||
                        ord.fulfillmentStatus === 'Vendor Accepted Order') && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isDispatchOpen) {
                              setDispatchFormOrderId(null);
                            } else {
                              setDispatchFormOrderId(ord.id);
                              setDispatchCourierName(
                                isPickupOrder
                                  ? `${vendor.name} Pickup Desk`
                                  : 'Vendor Personal Rider'
                              );
                              setDispatchPhone('+234 803 555 0199');
                              setDispatchReference(
                                isPickupOrder
                                  ? `PKP-${ord.orderNumber.slice(-4)}`
                                  : `DSP-${ord.orderNumber.slice(-4)}`
                              );
                              setDispatchWindow(
                                isPickupOrder
                                  ? 'Ready today (9 AM – 6 PM)'
                                  : 'Same-day / Next business day'
                              );
                              setDispatchNotes('');
                              setDispatchError(null);
                            }
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#211B2B] hover:bg-[#4A4356] text-white font-semibold"
                        >
                          {isPickupOrder ? 'Mark Ready for Pickup' : 'Arrange Delivery'}
                        </button>
                      )}
                      {isPostDispatch && (
                        <button
                          type="button"
                          onClick={() => onTabChange('holds')}
                          className="px-3 py-1.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] font-medium text-[#211B2B]"
                        >
                          View Settlement
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(ord.id)}
                        className="px-3 py-1.5 rounded-xl bg-white border border-[#EAE6F0] font-medium text-[#211B2B]"
                      >
                        Order Details
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderChatId(linkedConv?.id);
                          onSelectThreadRoute?.(linkedConv?.id);
                          onTabChange('messages');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#211B2B]"
                      >
                        Open Chat
                      </button>
                    </div>

                  {/* Vendor-Managed Dispatch Form */}
                  {isDispatchOpen && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!dispatchCourierName.trim()) {
                          setDispatchError('Enter your dispatcher or logistics partner name.');
                          return;
                        }
                        if (onArrangeDispatch) {
                          const res = onArrangeDispatch(ord.id, {
                            dispatcherOrCourierName: dispatchCourierName.trim(),
                            dispatcherPhone: dispatchPhone.trim() || undefined,
                            dispatchReference:
                              dispatchReference.trim() ||
                              `DSP-${Math.floor(100000 + Math.random() * 899999)}`,
                            dispatchDate,
                            expectedDeliveryWindow: dispatchWindow.trim() || '1–2 business days',
                            deliveryNotes: dispatchNotes.trim() || undefined,
                          });
                          if (res?.error) {
                            setDispatchError(res.error);
                            return;
                          }
                        } else {
                          onUpdateOrderStatus(
                            ord.id,
                            isPickupOrder ? 'Ready for Pickup' : 'In transit'
                          );
                        }
                        setDispatchFormOrderId(null);
                      }}
                      className="p-3.5 rounded-xl bg-white border border-[#D0BCFC] space-y-2.5"
                    >
                      <div className="font-semibold text-[#211B2B] flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-[#A981FF]" />
                        {isPickupOrder
                          ? 'Confirm Store Pickup Readiness'
                          : 'Enter Vendor-Managed Dispatch Details'}
                      </div>
                      {dispatchError && (
                        <div className="p-2 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                          {dispatchError}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                            Dispatcher / Courier Name *
                          </label>
                          <input
                            type="text"
                            required
                            value={dispatchCourierName}
                            onChange={(e) => setDispatchCourierName(e.target.value)}
                            placeholder="e.g. GIG Logistics / Chinedu Rider"
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                            Dispatcher Phone
                          </label>
                          <input
                            type="tel"
                            value={dispatchPhone}
                            onChange={(e) => setDispatchPhone(e.target.value)}
                            placeholder="+234 803 ..."
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                            Dispatch / Waybill Ref
                          </label>
                          <input
                            type="text"
                            value={dispatchReference}
                            onChange={(e) => setDispatchReference(e.target.value)}
                            placeholder="e.g. GIG-88291"
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                            Dispatch Date
                          </label>
                          <input
                            type="date"
                            value={dispatchDate}
                            onChange={(e) => setDispatchDate(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                            Expected Delivery Window
                          </label>
                          <input
                            type="text"
                            value={dispatchWindow}
                            onChange={(e) => setDispatchWindow(e.target.value)}
                            placeholder="e.g. 1–2 business days"
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                            Notes for Customer
                          </label>
                          <input
                            type="text"
                            value={dispatchNotes}
                            onChange={(e) => setDispatchNotes(e.target.value)}
                            placeholder="Rider will call on arrival"
                            className="w-full px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDispatchFormOrderId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] text-[#4A4356]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                        >
                          Confirm Dispatch &amp; Send Delivery Code to Customer
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Confidential Customer Delivery Verification Code Entry */}
                  {awaitingOtpVerification && (
                    <div className="p-3.5 rounded-xl bg-white border border-[#D0BCFC] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-[#211B2B] flex items-center gap-1.5">
                          <KeyRound className="w-4 h-4 text-[#A981FF]" />
                          Confirm Handover with Customer&apos;s 6-Digit Delivery PIN
                        </div>
                        <span className="text-[11px] text-[#716B7B] tabular-nums">
                          Attempts: {ord.deliveryCodeAttempts || 0}/5 · PIN never shown to vendor
                        </span>
                      </div>

                      {ord.alternativeRecipient && (
                        <div className="p-2.5 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F]">
                          <strong>Authorised Alternative Recipient:</strong>{' '}
                          {ord.alternativeRecipient.name} ({ord.alternativeRecipient.relationship}) ·{' '}
                          {ord.alternativeRecipient.phone}
                          {ord.alternativeRecipient.note ? ` · ${ord.alternativeRecipient.note}` : ''}
                        </div>
                      )}

                      {ord.deliveryAttemptFailedReason && (
                        <div className="p-2 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[11px] text-[#C53030]">
                          Last attempt logged failed: {ord.deliveryAttemptFailedReason}
                        </div>
                      )}

                      {onVerifyDeliveryCode && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const code = (otpInputs[ord.id] || '').trim();
                            if (!code) return;
                            const res = onVerifyDeliveryCode(ord.id, code);
                            setOtpFeedback((prev) => ({
                              ...prev,
                              [ord.id]: {
                                ok: res.verified,
                                message: res.verified
                                  ? 'Delivery verified! 24-hour customer inspection window & 3-month warranty are now active.'
                                  : res.error || 'Verification failed.',
                              },
                            }));
                          }}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            maxLength={6}
                            inputMode="numeric"
                            value={otpInputs[ord.id] || ''}
                            onChange={(e) =>
                              setOtpInputs((prev) => ({
                                ...prev,
                                [ord.id]: e.target.value.replace(/\D/g, '').slice(0, 6),
                              }))
                            }
                            placeholder="Enter 6-digit numeric PIN"
                            aria-label={`Delivery verification code for ${ord.orderNumber}`}
                            className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-mono text-xs w-52 tabular-nums"
                          />
                          <button
                            type="submit"
                            className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                          >
                            Verify Delivery PIN
                          </button>
                          {onMarkDeliveryFailed && (
                            <button
                              type="button"
                              onClick={() => {
                                setFailedAttemptOrderId(
                                  failedAttemptOrderId === ord.id ? null : ord.id
                                );
                                setFailedReasonDraft('');
                              }}
                              className="px-3 py-2 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                            >
                              Mark Attempt Failed
                            </button>
                          )}
                        </form>
                      )}

                      {failedAttemptOrderId === ord.id && onMarkDeliveryFailed && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!failedReasonDraft.trim()) return;
                            const res = onMarkDeliveryFailed(
                              ord.id,
                              failedReasonDraft.trim(),
                              failedWindowDraft.trim() || undefined
                            );
                            if (res.error) {
                              setOtpFeedback((prev) => ({
                                ...prev,
                                [ord.id]: { ok: false, message: res.error! },
                              }));
                            } else {
                              setOtpFeedback((prev) => ({
                                ...prev,
                                [ord.id]: {
                                  ok: true,
                                  message: 'Failed attempt logged & buyer notified to reschedule.',
                                },
                              }));
                              setFailedAttemptOrderId(null);
                            }
                          }}
                          className="p-3 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] space-y-2 text-[11px]"
                        >
                          <div className="font-semibold text-[#211B2B]">
                            Log Failed Delivery Attempt &amp; Reschedule
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              value={failedReasonDraft}
                              onChange={(e) => setFailedReasonDraft(e.target.value)}
                              placeholder="Reason (e.g. Buyer phone unreachable at Lekki gate)"
                              className="px-2.5 py-1.5 rounded border border-[#EAE6F0] bg-white"
                            />
                            <input
                              type="text"
                              value={failedWindowDraft}
                              onChange={(e) => setFailedWindowDraft(e.target.value)}
                              placeholder="Proposed new delivery window"
                              className="px-2.5 py-1.5 rounded border border-[#EAE6F0] bg-white"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setFailedAttemptOrderId(null)}
                              className="px-2.5 py-1 rounded border border-[#EAE6F0]"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-3 py-1 rounded bg-[#C53030] text-white font-semibold"
                            >
                              Notify Buyer &amp; Reschedule
                            </button>
                          </div>
                        </form>
                      )}

                      {otpStatus && (
                        <div
                          className={`p-2 rounded-lg text-[11px] font-medium ${
                            otpStatus.ok
                              ? 'bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653]'
                              : 'bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]'
                          }`}
                        >
                          {otpStatus.message}
                        </div>
                      )}
                    </div>
                  )}

                  {ord.fulfillmentStatus === 'Delivered_In_Inspection' && (
                    <div className="p-2.5 rounded-xl bg-white border border-[#EAE6F0] text-[11px] text-[#716B7B] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
                      <span>
                        24-hour inspection timer active: {formatCountdown(ord.inspectionRemainingSeconds ?? ord.inspectionSecondsRemaining ?? 0)} remaining before automatic settlement.
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 30-Day Return Requests Queue */}
          <div className="pt-4 border-t border-[#EAE6F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-[#A981FF]" />
                  Mandatory 30-Day Returns &amp; Delivery Cost Queue ({vendorReturns.length})
                </h3>
                <p className="text-[11px] text-[#716B7B]">
                  Defective, wrong, missing, or undisclosed-fault returns carry 100% vendor return delivery responsibility. Voluntary goodwill change-of-mind returns split delivery 50% vendor / 50% buyer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadVendorReturns()}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[11px] font-medium text-[#211B2B]"
              >
                Refresh Returns
              </button>
            </div>
            {returnFeedback && (
              <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B]">
                {returnFeedback}
              </div>
            )}
            {vendorReturns.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs text-[#716B7B]">
                No 30-day return requests filed for your storefront orders.
              </div>
            ) : (
              <div className="space-y-2.5">
                {vendorReturns.map((ret) => (
                  <div
                    key={ret.id}
                    className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-[#211B2B]">
                          {ret.orderNumber}
                        </span>{' '}
                        · {ret.reason.replace(/_/g, ' ')}
                      </div>
                      <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] text-[11px] font-medium capitalize">
                        {ret.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-[#4A4356]">{ret.description}</p>
                    <div className="text-[11px] text-[#716B7B]">
                      {ret.isVoluntaryGoodwill
                        ? 'Voluntary Goodwill Return · 50% / 50% delivery split'
                        : 'Vendor-Responsible Return · 100% vendor delivery share'}{' '}
                      · Refund: {formatNaira(ret.refundAmountNaira)}
                    </div>
                    {['requested', 'vendor_responded'].includes(ret.status) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={returnRespDraft[ret.id] || ''}
                          onChange={(e) =>
                            setReturnRespDraft((p) => ({ ...p, [ret.id]: e.target.value }))
                          }
                          placeholder="Response & return drop-off/pickup instructions..."
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                        <input
                          type="number"
                          min={0}
                          value={returnCostDraft[ret.id] || ''}
                          onChange={(e) =>
                            setReturnCostDraft((p) => ({ ...p, [ret.id]: e.target.value }))
                          }
                          placeholder="Delivery ₦"
                          className="w-28 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await respondReturnCaseApi(ret.id, {
                              decision: 'approved',
                              response:
                                (returnRespDraft[ret.id] || '').trim() ||
                                'Return approved under 30-day policy.',
                              returnDeliveryCostNaira: returnCostDraft[ret.id]
                                ? Number(returnCostDraft[ret.id])
                                : undefined,
                            });
                            setReturnFeedback(
                              res.ok ? 'Return approved.' : res.error || 'Failed to update return.'
                            );
                            await loadVendorReturns();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                        >
                          Approve Return
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await respondReturnCaseApi(ret.id, {
                              decision: 'rejected',
                              response:
                                (returnRespDraft[ret.id] || '').trim() ||
                                'Rejected with inspection evidence.',
                            });
                            setReturnFeedback(
                              res.ok ? 'Response recorded.' : res.error || 'Failed to update return.'
                            );
                            await loadVendorReturns();
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Incoming Customise Requests Queue */}
          <div className="pt-4 border-t border-[#EAE6F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[#A981FF]" />
                Bespoke Customisation Requests ({customiseRequests.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadVendorCustomiseStudio()}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[11px] font-medium text-[#211B2B]"
              >
                Sync Requests
              </button>
            </div>
            {custReqFeedback && (
              <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B]">
                {custReqFeedback}
              </div>
            )}
            {customiseRequests.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs text-[#716B7B]">
                No customisation requests received yet.
              </div>
            ) : (
              <div className="space-y-3">
                {customiseRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong className="text-[#211B2B]">
                          {req.originalManufacturer} {req.originalModel} → {req.requestedFinish}
                        </strong>
                        <span className="ml-2 text-[#716B7B]">({req.customerName})</span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] capitalize font-medium">
                        {req.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-[#4A4356]">{req.workScope}</p>

                    {req.status === 'submitted' && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="number"
                          min={1000}
                          value={quoteAmountDraft[req.id] || ''}
                          onChange={(e) =>
                            setQuoteAmountDraft((p) => ({ ...p, [req.id]: e.target.value }))
                          }
                          placeholder="Quote ₦"
                          className="w-32 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                        <input
                          type="text"
                          value={quoteNotesDraft[req.id] || ''}
                          onChange={(e) =>
                            setQuoteNotesDraft((p) => ({ ...p, [req.id]: e.target.value }))
                          }
                          placeholder="Scope & turnaround notes..."
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await quoteCustomiseRequestApi(req.id, {
                              quoteAmountNaira: Number(quoteAmountDraft[req.id]) || 85000,
                              quoteNotes:
                                (quoteNotesDraft[req.id] || '').trim() ||
                                'Includes housing, seals, and workmanship warranty.',
                            });
                            setCustReqFeedback(
                              res.ok ? 'Quote sent to buyer.' : res.error || 'Quote failed.'
                            );
                            await loadVendorCustomiseStudio();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                        >
                          Send Quote
                        </button>
                      </div>
                    )}

                    {['paid', 'in_progress', 'quote_accepted'].includes(req.status) && (
                      <div className="space-y-2 pt-1 border-t border-[#EAE6F0]">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={handoverDirDraft[req.id] || 'inbound_to_vendor'}
                            onChange={(e) =>
                              setHandoverDirDraft((p) => ({
                                ...p,
                                [req.id]: e.target.value as any,
                              }))
                            }
                            className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                          >
                            <option value="inbound_to_vendor">Inbound Handover</option>
                            <option value="outbound_to_customer">Outbound Return</option>
                          </select>
                          <input
                            type="text"
                            value={handoverImeiDraft[req.id] || ''}
                            onChange={(e) =>
                              setHandoverImeiDraft((p) => ({ ...p, [req.id]: e.target.value }))
                            }
                            placeholder="IMEI / Serial (stored masked)"
                            className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-mono"
                          />
                          <input
                            type="text"
                            value={handoverCondDraft[req.id] || ''}
                            onChange={(e) =>
                              setHandoverCondDraft((p) => ({ ...p, [req.id]: e.target.value }))
                            }
                            placeholder="Condition check notes"
                            className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await recordCustomiseHandoverApi(req.id, {
                                direction: handoverDirDraft[req.id] || 'inbound_to_vendor',
                                deviceIdentity: `${req.originalManufacturer} ${req.originalModel}`,
                                imeiOrSerial: handoverImeiDraft[req.id] || undefined,
                                existingCondition:
                                  (handoverCondDraft[req.id] || '').trim() ||
                                  'Verified power on & Face ID intact',
                              });
                              setCustReqFeedback(
                                res.ok
                                  ? 'Handover logged with masked device serial.'
                                  : res.error || 'Handover failed.'
                              );
                              await loadVendorCustomiseStudio();
                            }}
                            className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                          >
                            Log Handover
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextStage =
                                req.status === 'in_progress' ? 'completed' : 'in_progress';
                              const res = await updateCustomiseProgressApi(req.id, {
                                stage: nextStage,
                                note: `Marked ${nextStage.replace(/_/g, ' ')} by workshop`,
                              });
                              setCustReqFeedback(
                                res.ok ? `Progress updated to ${nextStage}.` : res.error || 'Update failed.'
                              );
                              await loadVendorCustomiseStudio();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#24212B] text-white font-semibold"
                          >
                            {req.status === 'in_progress' ? 'Mark Completed' : 'Start Work'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={scopeDescDraft[req.id] || ''}
                            onChange={(e) =>
                              setScopeDescDraft((p) => ({ ...p, [req.id]: e.target.value }))
                            }
                            placeholder="Scope change reason (requires customer approval)"
                            className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                          />
                          <input
                            type="number"
                            min={1000}
                            value={scopeCostDraft[req.id] || ''}
                            onChange={(e) =>
                              setScopeCostDraft((p) => ({ ...p, [req.id]: e.target.value }))
                            }
                            placeholder="Extra ₦"
                            className="w-28 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await proposeCustomiseScopeChangeApi(req.id, {
                                description:
                                  (scopeDescDraft[req.id] || '').trim() ||
                                  'Additional internal flex replacement',
                                additionalCostNaira: Number(scopeCostDraft[req.id]) || 15000,
                              });
                              setCustReqFeedback(
                                res.ok
                                  ? 'Scope change sent to buyer for explicit approval.'
                                  : res.error || 'Could not propose scope change.'
                              );
                              await loadVendorCustomiseStudio();
                            }}
                            className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[#24212B] font-medium"
                          >
                            Propose Scope Change
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* EMBEDDED UNIFIED CHAT */}
      {activeTab === 'messages' && (
        <UnifiedTransactionChat
          viewerRole="vendor"
          viewerId={vendor.id}
          conversations={vendorConversations}
          orders={vendorOrders}
          paymentHolds={vendorHolds}
          disputes={vendorDisputes}
          warrantyClaims={vendorClaims}
          restrictedUserIds={restrictedUserIds}
          initialConversationId={selectedThreadId || selectedOrderChatId}
          onSendMessage={onSendMessage}
          onFlagOffPlatform={onFlagOffPlatform}
          onViewOrder={onOpenOrderDetail}
          onUpdateOrderStatus={onUpdateOrderStatus}
          onOpenDispute={() => {}}
          onSubmitReport={onSubmitReport}
        />
      )}

      {/* 3-MONTH VENDOR WARRANTIES & CLAIMS */}
      {activeTab === 'warranties' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">
                3-Month Vendor Hardware Warranties &amp; Claims
              </h2>
              <p className="text-[#716B7B] mt-0.5">
                Every verified foreign-used device carries an immutable 3-month vendor hardware warranty starting at delivery. Respond to buyer warranty claims within 48 hours with Repair, Diagnostic Check, Replacement, or Excluded-Damage reasoning.
              </p>
            </div>

            {vendorClaims.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[#716B7B]">
                No buyer warranty claims submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {vendorClaims.map((claim) => {
                  const selectedRemedy = claimRemedyDraft[claim.id] || claim.proposedRemedy || 'Diagnostic Check';
                  const draftMsg = claimResponseDraft[claim.id] || claim.vendorResponse || '';
                  return (
                    <div
                      key={claim.id}
                      className="p-4 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-[#211B2B]">
                            {claim.claimNumber}
                          </span>{' '}
                          · {claim.deviceTitle} ({claim.buyerName})
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] font-medium text-[#30102F]">
                          {claim.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#716B7B]">
                        Category: <strong className="text-[#211B2B]">{claim.issueCategory}</strong> · Order:{' '}
                        <span className="font-mono">{claim.orderNumber}</span>
                      </div>
                      <p className="text-[#4A4356]">{claim.description}</p>

                      {onRespondWarrantyClaim && claim.status !== 'Resolved' && claim.status !== 'Rejected' && (
                        <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select
                              value={selectedRemedy}
                              onChange={(e) =>
                                setClaimRemedyDraft((prev) => ({
                                  ...prev,
                                  [claim.id]: e.target.value as NonNullable<
                                    WarrantyClaim['proposedRemedy']
                                  >,
                                }))
                              }
                              className="px-2.5 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                            >
                              <option value="Diagnostic Check">Diagnostic Check</option>
                              <option value="Repair">Vendor Hardware Repair</option>
                              <option value="Replacement">Unit Replacement</option>
                              <option value="Declined (Excluded Damage)">
                                Declined (Excluded Physical / Liquid Damage)
                              </option>
                            </select>
                            <input
                              type="text"
                              value={draftMsg}
                              onChange={(e) =>
                                setClaimResponseDraft((prev) => ({
                                  ...prev,
                                  [claim.id]: e.target.value,
                                }))
                              }
                              placeholder="Write clear drop-off/pickup diagnostic instructions for buyer..."
                              className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenOrderDetail(claim.orderId)}
                              className="text-[11px] font-medium text-[#7E4EF2] hover:underline"
                            >
                              View Order &amp; Warranty Snapshot →
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!draftMsg.trim()) return;
                                const res = onRespondWarrantyClaim({
                                  orderId: claim.orderId,
                                  claimId: claim.id,
                                  proposedRemedy: selectedRemedy,
                                  vendorResponse: draftMsg.trim(),
                                  nextStatus:
                                    selectedRemedy === 'Declined (Excluded Damage)'
                                      ? 'Escalated to Admin'
                                      : 'Repair / Remedy Proposed',
                                });
                                setClaimFeedback((prev) => ({
                                  ...prev,
                                  [claim.id]: res.error || 'Response sent to buyer & logged.',
                                }));
                              }}
                              className="px-4 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                            >
                              Send Remedy Response
                            </button>
                          </div>
                          {claimFeedback[claim.id] && (
                            <div className="text-[11px] text-[#7E4EF2] font-medium">
                              {claimFeedback[claim.id]}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-[#EAE6F0] space-y-2">
              <div className="font-semibold text-[#211B2B]">
                Active Order Warranty Certificates ({vendorOrders.filter((o) => o.warranty).length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {vendorOrders
                  .filter((o) => o.warranty)
                  .map((o) => (
                    <div
                      key={o.id}
                      className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-[#211B2B]">
                          {o.warranty!.warrantyId}
                        </div>
                        <div className="text-[11px] text-[#4A4356] truncate">{o.listing.title}</div>
                        <div className="text-[10px] text-[#716B7B]">
                          {o.warranty!.status}
                          {o.warranty!.expiryDate
                            ? ` · Ends ${new Date(o.warranty!.expiryDate).toLocaleDateString()}`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(o.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[11px] font-medium shrink-0"
                      >
                        Inspect
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENTS ON HOLD — FINANCIAL LEDGER & PAYOUT TRACKING */}
      {activeTab === 'holds' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-5 space-y-1.5">
              <span className="text-xs font-medium text-[#716B7B]">Pending Vendor Payout</span>
              <div className="text-2xl font-semibold text-[#30102F] tabular-nums">
                {formatNaira(bachsPayoutSummary?.totalPendingPayoutNaira ?? expectedCleanPayout)}
              </div>
              <p className="text-xs text-[#716B7B]">Net payout queued across open orders</p>
            </div>
            <div className="bg-[#D0BCFC]/35 rounded-2xl border border-[#D0BCFC] shadow-xs p-5 space-y-1.5">
              <span className="text-xs font-medium text-[#30102F]">
                Funds Held During Inspection
              </span>
              <div className="text-2xl font-semibold text-[#30102F] tabular-nums">
                {formatNaira(financialLedger.activeEscrowAmount)}
              </div>
              <p className="text-xs text-[#30102F]/80 tabular-nums">
                Frozen disputes: {formatNaira(financialLedger.frozenDisputeAmount)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-5 space-y-1.5">
              <span className="text-xs font-medium text-[#716B7B]">Released to Vendor</span>
              <div className="text-2xl font-semibold text-[#7E4EF2] tabular-nums">
                {formatNaira(financialLedger.readyForPayoutAmount)}
              </div>
              <p className="text-xs text-[#716B7B]">Inspection cleared · Queued for Bachs</p>
            </div>
            <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-5 space-y-1.5">
              <span className="text-xs font-medium text-[#716B7B]">Successfully Paid Out</span>
              <div className="text-2xl font-semibold text-[#238653] tabular-nums">
                {formatNaira(financialLedger.settledAmount)}
              </div>
              <p className="text-xs text-[#716B7B]">
                Settled to NUBAN after vendor fee
              </p>
            </div>
          </div>

          {renderBankPayoutPanel()}

          <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs p-5 sm:p-6 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[#30102F]">
                  Bachs Daily Payouts &amp; Reserves
                </h2>
                <p className="text-xs text-[#716B7B]">
                  {bachsPayoutSummary?.payoutSchedule ||
                    'Daily automated Bachs payout after delivery and 24-hour buyer inspection.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] font-medium text-xs tabular-nums">
                  Vendor Fee: {vendorFeeRuleSummary}
                </span>
                <span className="px-3 py-1.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-[#4A4356] font-medium text-xs tabular-nums">
                  {feeConfig?.processingSplitApproved
                    ? `Gateway Split: ${feeConfig.customerProcessingSharePct ?? 0}% / ${feeConfig.vendorProcessingSharePct ?? 0}% / ${feeConfig.urplugProcessingSharePct ?? 100}%`
                    : 'Gateway Split: Standard'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                <div className="text-xs text-[#716B7B]">Bachs Transfer Fee</div>
                <div className="font-semibold text-[#30102F] mt-1 font-mono tabular-nums">
                  {formatNaira(bachsPayoutSummary?.payoutFeeNaira ?? 50)} (
                  {bachsPayoutSummary?.payoutFeeBearer || 'vendor'} borne)
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                <div className="text-xs text-[#716B7B]">Active Reserve Hold</div>
                <div className="font-semibold text-[#30102F] mt-1 font-mono tabular-nums">
                  {formatNaira(
                    bachsPayoutSummary?.activeReserveNaira ?? vendor.reserveBalanceNaira ?? 0
                  )}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                <div className="text-xs text-[#716B7B]">Post-Payout Refund Offset</div>
                <div className="font-semibold text-[#30102F] mt-1 font-mono tabular-nums">
                  {formatNaira(bachsPayoutSummary?.negativeLiabilityNaira ?? 0)}
                </div>
              </div>
            </div>

            {bachsPayoutSummary && bachsPayoutSummary.payoutItems.length > 0 && (
              <div className="pt-3 border-t border-[#EAE6F0] space-y-2">
                <div className="text-xs font-semibold text-[#30102F]">
                  Recent Bachs Payout Batches ({bachsPayoutSummary.payoutItems.length})
                </div>
                {bachsPayoutSummary.payoutItems.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-x-2">
                      <span className="font-mono font-semibold text-[#30102F] tabular-nums">
                        {item.batchId}
                      </span>
                      <span className="text-[#716B7B] tabular-nums">
                        {item.holdIds.length} order(s) · Gateway -{formatNaira(item.processingShareNaira)} · Transfer -
                        {formatNaira(item.payoutFeeNaira)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-semibold text-[#238653] tabular-nums">
                        {formatNaira(item.netPayoutNaira)}
                      </span>
                      <span className="text-xs capitalize font-medium text-[#4A4356]">
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs overflow-hidden">
            <div className="p-5 sm:px-6 pb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6F0]">
              <div className="space-y-0.5">
                <h2 className="text-base font-semibold text-[#30102F]">
                  Transaction History
                </h2>
                <p className="text-xs text-[#716B7B]">
                  Itemized ledger per sub-order showing subtotal, vendor fee, gateway share, and net payout.
                </p>
              </div>
              <span className="px-3 py-1 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-xs font-medium text-[#30102F] tabular-nums">
                {financialLedger.rows.length} entries
              </span>
            </div>

            {financialLedger.rows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#716B7B]">
                No transaction holds recorded for your storefront yet.
              </div>
            ) : (
              <>
                {/* Desktop / Tablet Responsive Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#EAE6F0] bg-[#FAF9FC] text-[11px] text-[#716B7B]">
                        <th className="py-3 px-4 font-medium">Order Reference</th>
                        <th className="py-3 px-4 font-medium">Device / Item</th>
                        <th className="py-3 px-4 font-medium text-right">Eligible Subtotal</th>
                        <th className="py-3 px-4 font-medium text-right">
                          Vendor Fee ({vendorFeeRuleSummary})
                        </th>
                        <th className="py-3 px-4 font-medium text-right">Net Expected Payout</th>
                        <th className="py-3 px-4 font-medium">Disbursement Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE6F0]">
                      {financialLedger.rows.map((row) => {
                        const statusPillClass =
                          row.disbursementStatus === 'Successfully Settled'
                            ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#238653]'
                            : row.disbursementStatus === 'Ready for Payout'
                            ? 'bg-[#F5F0FF] border-[#D0BCFC] text-[#7E4EF2]'
                            : row.disbursementStatus === 'Frozen (Dispute)' ||
                              row.disbursementStatus === 'Refunded to Customer'
                            ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                            : 'bg-[#FAF9FC] border-[#EAE6F0] text-[#211B2B]';
                        const rowRatePct = `${(row.vendorFeeRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`;

                        return (
                          <tr key={row.id} className="hover:bg-[#FAF9FC] transition-colors">
                            <td className="py-3 px-4 align-middle whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onOpenOrderDetail(row.orderId)}
                                className="font-mono font-semibold text-[#211B2B] hover:text-[#A981FF] block text-left"
                              >
                                {row.orderNumber}
                              </button>
                              <span className="font-mono text-[10px] text-[#716B7B]">
                                {row.transactionNumber}
                              </span>
                            </td>
                            <td className="py-3 px-4 align-middle">
                              <div className="font-medium text-[#211B2B] truncate max-w-[230px]">
                                {row.deviceTitle}
                              </div>
                              {row.variationInfo && (
                                <div className="text-[11px] text-[#716B7B]">{row.variationInfo}</div>
                              )}
                            </td>
                            <td className="py-3 px-4 align-middle text-right font-medium text-[#211B2B] tabular-nums whitespace-nowrap">
                              <div>{formatNaira(row.eligibleSubtotalNaira)}</div>
                              {row.grossAmount !== row.eligibleSubtotalNaira && (
                                <div className="text-[10px] text-[#716B7B]">
                                  Gross: {formatNaira(row.grossAmount)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 align-middle text-right text-[#716B7B] tabular-nums whitespace-nowrap">
                              <div className="font-medium text-[#211B2B]">-{formatNaira(row.feeDeduction)}</div>
                              <div className="text-[10px] text-[#716B7B]">
                                {rowRatePct} (raw {formatNaira(row.calculatedBeforeClampNaira)})
                                {row.clampApplied === 'min'
                                  ? ' · Min ₦500'
                                  : row.clampApplied === 'max'
                                  ? ' · Cap ₦1,800'
                                  : ''}
                              </div>
                              {row.processingShareNaira > 0 && (
                                <div className="text-[10px] text-[#716B7B]">
                                  Gateway share: -{formatNaira(row.processingShareNaira)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 align-middle text-right font-semibold text-[#211B2B] tabular-nums whitespace-nowrap">
                              {formatNaira(row.netExpectedPayout)}
                            </td>
                            <td className="py-3 px-4 align-middle whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-medium ${statusPillClass}`}
                              >
                                {row.disbursementStatus}
                              </span>
                              {!row.isDisputed &&
                                row.disbursementStatus === 'In Escrow (Under 24h Inspection)' &&
                                row.deliveredAt && (
                                  <div className="text-[10px] text-[#7E4EF2] font-medium mt-0.5 tabular-nums">
                                    Timer: {formatCountdown(row.remainingSeconds)}
                                  </div>
                                )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards View */}
                <div className="md:hidden divide-y divide-[#EAE6F0]">
                  {financialLedger.rows.map((row) => {
                    const rowRatePct = `${(row.vendorFeeRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
                    return (
                      <div key={row.id} className="p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenOrderDetail(row.orderId)}
                            className="font-mono font-semibold text-[#211B2B] hover:text-[#A981FF] text-left"
                          >
                            {row.orderNumber} · {row.transactionNumber}
                          </button>
                          <span className="px-2 py-0.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] text-[10px] font-medium text-[#211B2B]">
                            {row.disbursementStatus}
                          </span>
                        </div>
                        <div className="font-medium text-[#211B2B]">{row.deviceTitle}</div>
                        <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
                          <div>
                            <span className="text-[#716B7B] block text-[10px]">Eligible</span>
                            <span className="font-medium text-[#211B2B]">
                              {formatNaira(row.eligibleSubtotalNaira)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#716B7B] block text-[10px]">
                              Fee ({rowRatePct})
                            </span>
                            <span className="text-[#211B2B]">-{formatNaira(row.feeDeduction)}</span>
                          </div>
                          <div>
                            <span className="text-[#716B7B] block text-[10px]">Net Payout</span>
                            <span className="font-semibold text-[#211B2B]">
                              {formatNaira(row.netExpectedPayout)}
                            </span>
                          </div>
                        </div>
                        <div className="text-[10px] text-[#716B7B] flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>Pre-clamp: {formatNaira(row.calculatedBeforeClampNaira)}</span>
                          {row.clampApplied === 'min' && <span>· Min ₦500 applied</span>}
                          {row.clampApplied === 'max' && <span>· Max ₦1,800 cap applied</span>}
                          {row.processingShareNaira > 0 && (
                            <span>· Gateway share: -{formatNaira(row.processingShareNaira)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ACTIVITY & HISTORY TAB */}
      {activeTab === 'activity' && (
        <ActivityHistoryView
          role="seller_approved"
          orders={vendorOrders}
          listings={vendorListings}
          conversations={vendorConversations}
          disputes={vendorDisputes}
          auditLog={auditLog}
          onOpenOrder={onOpenOrderDetail}
          onOpenChat={(convId) => {
            setSelectedOrderChatId(convId);
            onTabChange('messages');
          }}
          onOpenListing={(lid) => {
            const target = listings.find((l) => l.id === lid);
            if (target && onViewListingDetails) onViewListingDetails(target);
          }}
        />
      )}

      {/* FOREIGN-USE EVIDENCE TAB */}
      {activeTab === 'evidence' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">Foreign-Use Origin Proof</h2>
              <p className="text-[#716B7B]">
                Submit import manifests, airway bills, and overseas supplier invoices before listing batch items.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEvidenceForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A981FF] text-white font-medium"
            >
              <Plus className="w-4 h-4" />
              {showEvidenceForm ? 'Cancel' : 'Submit New Import Batch'}
            </button>
          </div>

          {evFeedback && (
            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
              {evFeedback}
            </div>
          )}

          {showEvidenceForm && (
            <form onSubmit={handleSubmitEvidenceBatch} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={evSourceCountry}
                  onChange={(e) => setEvSourceCountry(e.target.value)}
                  placeholder="Source country (e.g. United States, UK)"
                  className="px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  required
                  value={evSupplierName}
                  onChange={(e) => setEvSupplierName(e.target.value)}
                  placeholder="Overseas supplier name"
                  className="px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  required
                  value={evShipmentRef}
                  onChange={(e) => setEvShipmentRef(e.target.value)}
                  placeholder="Airway bill / Shipment ref"
                  className="px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white font-mono"
                />
                <input
                  type="number"
                  min={1}
                  value={evDeviceCount}
                  onChange={(e) => setEvDeviceCount(e.target.value)}
                  placeholder="Device count"
                  className="px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  value={evImeis}
                  onChange={(e) => setEvImeis(e.target.value)}
                  placeholder="IMEI / Serial numbers (comma separated)"
                  className="sm:col-span-2 px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white font-mono"
                />
                <input
                  type="text"
                  value={evFileName}
                  onChange={(e) => setEvFileName(e.target.value)}
                  placeholder="Manifest filename (e.g. DHL_Batch_2026.pdf)"
                  className="sm:col-span-2 px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white"
                />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#A981FF] text-white font-medium">
                Submit Batch Proof
              </button>
            </form>
          )}

          <div className="space-y-3">
            {evidenceBatches.map((b) => (
              <div key={b.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#211B2B]">{b.batchNumber}</span>
                  <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] font-medium text-[#211B2B]">
                    {b.status}
                  </span>
                </div>
                <div className="text-[#4A4356]">
                  Origin: {b.sourceCountry} · Supplier: {b.supplierName} · Devices: {b.deviceCount}
                </div>
                <div className="text-[#716B7B] font-mono">Waybill: {b.shipmentReference}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PROMOTIONS & BUNDLES TAB */}
      {activeTab === 'promotions' && (
        <div className="space-y-4">
          {/* Combo Deal Creator */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-center text-[#A981FF]">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#211B2B]">
                    Promotions &amp; Bundles — Combo Deal Creator
                  </h2>
                  <p className="text-[11px] text-[#716B7B]">
                    Pair two verified items into a discounted COMBO DEAL or GIFT PACK with 1-tap cart add.
                  </p>
                </div>
              </div>
              {comboCombinedSum > 0 && (
                <div className="px-3 py-1.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[11px]">
                  Combined value:{' '}
                  <strong className="text-[#211B2B]">{formatNaira(comboCombinedSum)}</strong>
                  {Number(comboBundlePrice) > 0 && Number(comboBundlePrice) < comboCombinedSum && (
                    <span className="ml-2 text-[#238653] font-semibold">
                      Save {formatNaira(comboCombinedSum - Number(comboBundlePrice))}
                    </span>
                  )}
                </div>
              )}
            </div>

            {comboError && (
              <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#D9534F]">
                {comboError}
              </div>
            )}
            {comboSuccess && (
              <div className="p-3 rounded-xl bg-[#E9F7EF] border border-[#B7E4C7] text-[#238653] font-medium">
                {comboSuccess}
              </div>
            )}

            <form onSubmit={handleCreateComboBundle} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Primary Device</label>
                <select
                  value={comboPrimaryListing?.id || ''}
                  onChange={(e) => setComboPrimaryId(e.target.value)}
                  aria-label="Primary combo device"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  {vendorListings.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.model || l.title} ({formatNaira(l.price)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Companion Item</label>
                <select
                  value={comboSecondaryListing?.id || ''}
                  onChange={(e) => setComboSecondaryId(e.target.value)}
                  aria-label="Companion combo item"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  {vendorListings
                    .filter((l) => l.id !== comboPrimaryListing?.id)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.model || l.title} ({formatNaira(l.price)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Bundle Price (₦)</label>
                <input
                  type="number"
                  min={1000}
                  value={comboBundlePrice}
                  onChange={(e) => setComboBundlePrice(e.target.value)}
                  placeholder={comboSuggestedPrice ? String(comboSuggestedPrice) : 'e.g. 880000'}
                  aria-label="Bundle price in Naira"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Badge Style</label>
                <select
                  value={comboTag}
                  onChange={(e) => setComboTag(e.target.value as 'COMBO DEAL' | 'GIFT PACK')}
                  aria-label="Combo badge style"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  <option value="COMBO DEAL">COMBO DEAL</option>
                  <option value="GIFT PACK">GIFT PACK</option>
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <input
                  type="text"
                  value={comboTitle}
                  onChange={(e) => setComboTitle(e.target.value)}
                  placeholder="Optional custom bundle headline (e.g. iPhone + AirPods Lagos Work Pack)"
                  aria-label="Custom bundle headline"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-medium min-h-[40px]"
              >
                Publish Combo Bundle
              </button>
            </form>
          </div>

          {/* Independent Vendor Campaign Centre (Direct Launch — Zero Pre-Approval) */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#211B2B]">
                  Independent Vendor Campaign Centre
                </h2>
                <p className="text-[11px] text-[#716B7B]">
                  Launch 100% vendor-funded storefront campaigns directly without waiting for admin approval. Platform/shared subsidies remain restricted to UrPlug authorization.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] font-semibold text-[#30102F]">
                Funding Attribution: 100% Vendor-Funded
              </span>
            </div>

            {promoNotice && (
              <div
                className={`p-3 rounded-xl border font-medium ${
                  promoNotice.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
                }`}
              >
                {promoNotice.text}
              </div>
            )}

            <form onSubmit={handleCreatePromo} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#211B2B] mb-1">Campaign Headline</label>
                <input
                  type="text"
                  required
                  value={campTitle}
                  onChange={(e) => setCampTitle(e.target.value)}
                  placeholder="e.g. Weekend Flagship Flash Drop"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Campaign Type</label>
                <select
                  value={campType}
                  onChange={(e) => {
                    const nextType = e.target.value as CampaignType;
                    setCampType(nextType);
                    if (nextType === 'free_delivery') setCampDiscountType('free_delivery');
                    else if (nextType === 'discounted_delivery') setCampDiscountType('fixed');
                    else if (nextType === 'cashback') setCampDiscountType('cashback');
                    else if (nextType === 'free_gift_accessory') setCampDiscountType('free_gift');
                    else setCampDiscountType('percentage');
                  }}
                  aria-label="Campaign type"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                >
                  <option value="product_discount">Product Discount / Markdown</option>
                  <option value="black_friday">Black Friday Deal</option>
                  <option value="starter_pack">Starter Pack Bundle</option>
                  <option value="flash_sale">Flash Sale</option>
                  <option value="free_delivery">Free Delivery Campaign</option>
                  <option value="discounted_delivery">Discounted Delivery Offer</option>
                  <option value="combo_deal">Combo / Bundle Deal</option>
                  <option value="free_gift_accessory">Free Gift Accessory</option>
                  <option value="buy_more_save_more">Buy More Save More (Multi-Qty)</option>
                  <option value="cashback">Store Cashback (Credit)</option>
                  <option value="loyalty_seasonal">Seasonal / Loyalty Offer</option>
                  <option value="referral_reward">Referral Reward Offer</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Promo Code (Optional)</label>
                <input
                  type="text"
                  value={campPromoCode}
                  onChange={(e) => setCampPromoCode(e.target.value.toUpperCase())}
                  placeholder="Leave blank for auto-apply"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] uppercase font-mono placeholder:normal-case placeholder:font-sans"
                />
              </div>

              {campType !== 'free_delivery' && campType !== 'cashback' && campType !== 'free_gift_accessory' && (
                <>
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Discount Basis</label>
                    <select
                      value={campDiscountType}
                      onChange={(e) => setCampDiscountType(e.target.value as any)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                    >
                      <option value="percentage">Percentage (% off)</option>
                      <option value="fixed">Fixed Naira (₦ off)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">
                      Discount Value ({campDiscountType === 'percentage' ? '%' : '₦'})
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={campDiscountType === 'percentage' ? 85 : 500000}
                      value={campDiscountValue}
                      onChange={(e) => setCampDiscountValue(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                    />
                  </div>
                </>
              )}

              {campType === 'cashback' && (
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Cashback % (Max 30%)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={campCashbackPct}
                    onChange={(e) => setCampCashbackPct(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
              )}

              {(campType === 'free_delivery' || campType === 'discounted_delivery') && (
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">
                    Min Order for {campType === 'free_delivery' ? 'Free' : 'Discounted'} Delivery (₦)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={campFreeDelThresh}
                    onChange={(e) => setCampFreeDelThresh(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
              )}

              {campType === 'free_gift_accessory' && (
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Free Gift Listing</label>
                  <select
                    value={campFreeGiftListingId}
                    onChange={(e) => setCampFreeGiftListingId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="">Select gift item from catalog</option>
                    {vendorListings.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({formatNaira(l.price)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {campType === 'buy_more_save_more' && (
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Minimum Quantity</label>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={campMinQty}
                    onChange={(e) => setCampMinQty(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                  />
                </div>
              )}

              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Budget Cap (₦, 0 = unlimited)</label>
                <input
                  type="number"
                  min={0}
                  value={campBudgetNaira}
                  onChange={(e) => setCampBudgetNaira(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Max Redemptions (0 = unlimited)</label>
                <input
                  type="number"
                  min={0}
                  value={campMaxUses}
                  onChange={(e) => setCampMaxUses(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Start Date (Optional)</label>
                <input
                  type="datetime-local"
                  value={campStartsAt}
                  onChange={(e) => setCampStartsAt(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">End Date (Optional)</label>
                <input
                  type="datetime-local"
                  value={campEndsAt}
                  onChange={(e) => setCampEndsAt(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-[#4A4356] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campLaunchDraft}
                    onChange={(e) => setCampLaunchDraft(e.target.checked)}
                    className="accent-[#A981FF]"
                  />
                  <span>Save as Draft first (uncheck to publish live immediately)</span>
                </label>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                >
                  {campLaunchDraft ? 'Save Campaign Draft' : 'Launch Campaign Immediately'}
                </button>
              </div>
            </form>

            {/* Live Server-Backed Vendor Campaigns List */}
            <div className="space-y-2.5 pt-2 border-t border-[#EAE6F0]">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-[#211B2B]">Your Storefront Campaigns</h3>
                {campaignsLoading && <span className="text-[#716B7B]">Loading campaigns...</span>}
              </div>

              {vendorCampaigns.map((c) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap justify-between items-center gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#211B2B]">{c.title}</span>
                      <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] text-[10px] uppercase font-medium">
                        {c.campaignType.replace(/_/g, ' ')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          c.status === 'active'
                            ? 'bg-[#E9F7EF] text-[#238653]'
                            : c.status === 'flagged'
                            ? 'bg-[#FFF5F5] text-[#C53030]'
                            : 'bg-[#EAE6F0] text-[#4A4356]'
                        }`}
                      >
                        {c.status}
                      </span>
                      {c.promoCode && (
                        <span className="px-2 py-0.5 rounded bg-[#F5F0FF] text-[#7E4EF2] font-mono text-[10px]">
                          Code: {c.promoCode}
                        </span>
                      )}
                    </div>
                    <div className="text-[#716B7B]">
                      100% Vendor-Funded · Uses: {c.usesCount}
                      {c.maxUses > 0 ? ` / ${c.maxUses}` : ''} · Spent: {formatNaira(c.spentNaira)}
                      {c.budgetNaira > 0 ? ` / ${formatNaira(c.budgetNaira)}` : ''}
                    </div>
                    {c.flagReason && (
                      <div className="text-[#C53030] font-medium">Compliance Flag: {c.flagReason}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {c.status !== 'active' && c.status !== 'flagged' && c.status !== 'ended' && (
                      <button
                        type="button"
                        onClick={() => void handleToggleVendorCampaignStatus(c.id, 'active')}
                        className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-medium"
                      >
                        Publish / Resume
                      </button>
                    )}
                    {c.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void handleToggleVendorCampaignStatus(c.id, 'paused')}
                        className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#211B2B] font-medium"
                      >
                        Pause
                      </button>
                    )}
                    {c.status !== 'ended' && (
                      <button
                        type="button"
                        onClick={() => void handleToggleVendorCampaignStatus(c.id, 'ended')}
                        className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                      >
                        End
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {vendorCampaigns.length === 0 &&
                vendor.promotions.map((p) => (
                  <div key={p.id} className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex justify-between items-center">
                    <div>
                      <div className="font-semibold text-[#211B2B]">{p.name}</div>
                      <div className="text-[#716B7B]">{p.description}</div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] font-medium text-[#211B2B]">
                      {p.discountValue}% off
                    </span>
                  </div>
                ))}
            </div>
          </div>

          {/* My Starter Packs Manager */}
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#211B2B]">
                  My Starter Packs &amp; Bundled Setups ({vendorStarterPacks.length})
                </h2>
                <p className="text-[11px] text-[#716B7B]">
                  Combine one of your main devices with compatible accessories from your own inventory at a discounted bundle price. Stock automatically caps to the lowest component stock.
                </p>
              </div>
              {spLoading && <span className="text-[11px] text-[#716B7B]">Syncing...</span>}
            </div>
            {spError && (
              <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                {spError}
              </div>
            )}
            {spSuccess && (
              <div className="p-3 rounded-xl bg-[#E9F7EF] border border-[#B7E4C7] text-[#238653] font-medium">
                {spSuccess}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSpError(null);
                setSpSuccess(null);
                const mainId =
                  spMainId ||
                  vendorListings.find(
                    (l) => !['accessories', 'computer_accessories', 'audio'].includes(l.category)
                  )?.id;
                if (!mainId || spAccessoryIds.length === 0) {
                  setSpError('Select a main device and at least one companion accessory from your inventory.');
                  return;
                }
                const res = await createVendorStarterPackApi({
                  title: spTitle.trim(),
                  mainListingId: mainId,
                  accessories: spAccessoryIds.map((id) => ({ listingId: id, quantity: 1 })),
                  packagePriceNaira: Math.max(1000, Number(spPrice) || 0),
                  stockQuantity: Math.max(1, Number(spStock) || 1),
                  promoLabel: spPromoLabel.trim() || 'Starter Pack',
                  isComboDeal: true,
                });
                if (!res.ok) {
                  setSpError(res.error || 'Could not create starter pack.');
                  return;
                }
                setSpTitle('');
                setSpPrice('');
                setSpAccessoryIds([]);
                setSpSuccess(`Starter pack "${res.data?.starterPack.title}" is now live!`);
                await loadVendorStarterPacks();
              }}
              className="space-y-3 p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#211B2B] mb-1">Starter Pack Title *</label>
                  <input
                    type="text"
                    required
                    value={spTitle}
                    onChange={(e) => setSpTitle(e.target.value)}
                    placeholder="e.g. iPhone 13 Pro + MagSafe Charger & Case Pack"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Main Device *</label>
                  <select
                    value={spMainId}
                    onChange={(e) => setSpMainId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                  >
                    <option value="">Select device...</option>
                    {vendorListings
                      .filter((l) => !['accessories', 'computer_accessories', 'audio'].includes(l.category))
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.title} ({formatNaira(l.price)})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">Pack Price (₦) *</label>
                  <input
                    type="number"
                    min={1000}
                    required
                    value={spPrice}
                    onChange={(e) => setSpPrice(e.target.value)}
                    placeholder="Must be below combined value"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                  />
                </div>
              </div>
              <div>
                <div className="font-medium text-[#211B2B] mb-1.5">Included Same-Vendor Accessories:</div>
                <div className="flex flex-wrap gap-2">
                  {vendorListings
                    .filter((l) => ['accessories', 'computer_accessories', 'audio'].includes(l.category))
                    .map((acc) => {
                      const checked = spAccessoryIds.includes(acc.id);
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() =>
                            setSpAccessoryIds((prev) =>
                              checked ? prev.filter((x) => x !== acc.id) : [...prev, acc.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                            checked
                              ? 'bg-[#A981FF] text-white border-[#A981FF]'
                              : 'bg-white text-[#211B2B] border-[#EAE6F0]'
                          }`}
                        >
                          {acc.title} ({formatNaira(acc.price)})
                        </button>
                      );
                    })}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="number"
                  min={1}
                  value={spStock}
                  onChange={(e) => setSpStock(e.target.value)}
                  className="w-28 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                  aria-label="Starter pack stock limit"
                />
                <input
                  type="text"
                  value={spPromoLabel}
                  onChange={(e) => setSpPromoLabel(e.target.value)}
                  placeholder="Badge label"
                  className="w-40 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                >
                  Create Starter Pack
                </button>
              </div>
            </form>

            {vendorStarterPacks.length > 0 && (
              <div className="space-y-2">
                {vendorStarterPacks.map((sp) => {
                  const isEditingThisSp = editingSpId === sp.id;
                  return (
                    <div
                      key={sp.id}
                      className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-[#211B2B] flex flex-wrap items-center gap-2">
                            <span>{sp.title}</span>
                            {sp.promoLabel && (
                              <span className="px-2 py-0.5 rounded bg-[#24212B] text-white text-[10px] font-bold uppercase tracking-wider">
                                {sp.promoLabel}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] text-[#7E4EF2] text-[10px] font-semibold">
                              Save {formatNaira(sp.savingsAmount ?? sp.savingsNaira ?? 0)} ({sp.savingsPercent ?? 0}%)
                            </span>
                          </div>
                          <div className="text-[#716B7B] mt-0.5">
                            Pack: {formatNaira(sp.bundlePrice ?? sp.packagePriceNaira ?? 0)} · Individual: {formatNaira(sp.combinedIndividualPrice ?? sp.combinedIndividualPriceNaira ?? 0)} · Stock: {sp.availableStock} · Orders: {sp.ordersCount ?? 0} · Revenue: {formatNaira(sp.revenueNaira ?? 0)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingThisSp) {
                                setEditingSpId(null);
                              } else {
                                setEditingSpId(sp.id);
                                setEditSpPrice(String(sp.bundlePrice ?? sp.packagePriceNaira ?? ''));
                                setEditSpStock(String(sp.stockQuantity ?? sp.availableStock ?? 1));
                                setEditSpPromoLabel(sp.promoLabel || 'Starter Pack');
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] font-medium text-[#24212B]"
                          >
                            {isEditingThisSp ? 'Close Edit' : 'Edit Pack'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateVendorStarterPackApi(sp.id, {
                                status: sp.status === 'active' ? 'paused' : 'active',
                              });
                              await loadVendorStarterPacks();
                            }}
                            className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white font-medium text-[#211B2B]"
                          >
                            {sp.status === 'active' ? 'Pause' : 'Activate'}
                          </button>
                        </div>
                      </div>
                      {isEditingThisSp && (
                        <div className="pt-2 border-t border-[#EAE6F0] grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                          <div>
                            <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                              Pack Price (₦)
                            </label>
                            <input
                              type="number"
                              min={1000}
                              value={editSpPrice}
                              onChange={(e) => setEditSpPrice(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                              Stock Limit
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={editSpStock}
                              onChange={(e) => setEditSpStock(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#211B2B] mb-1">
                              Promo Badge Label
                            </label>
                            <input
                              type="text"
                              value={editSpPromoLabel}
                              onChange={(e) => setEditSpPromoLabel(e.target.value)}
                              placeholder="e.g. Starter Pack"
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={editSpSaving}
                            onClick={async () => {
                              setSpError(null);
                              setSpSuccess(null);
                              setEditSpSaving(true);
                              try {
                                const res = await updateVendorStarterPackApi(sp.id, {
                                  packagePriceNaira: Math.max(1000, Number(editSpPrice) || 0),
                                  stockQuantity: Math.max(0, Number(editSpStock) || 0),
                                  promoLabel: editSpPromoLabel.trim() || 'Starter Pack',
                                });
                                if (!res.ok) {
                                  setSpError(res.error || 'Could not update starter pack.');
                                  return;
                                }
                                setSpSuccess(`Updated starter pack "${sp.title}".`);
                                setEditingSpId(null);
                                await loadVendorStarterPacks();
                              } finally {
                                setEditSpSaving(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#24212B] hover:bg-[#3A3545] text-white font-semibold"
                          >
                            {editSpSaving ? 'Saving...' : 'Save Pack'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STOREFRONT POLICIES TAB */}
      {activeTab === 'storefront' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <h2 className="text-base font-semibold text-[#211B2B]">Storefront & Pickup Policy</h2>
          {storeError && (
            <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
              {storeError}
            </div>
          )}
          {storeSaved && (
            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
              Storefront details saved cleanly.
            </div>
          )}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="storefront-vendor-state"
                  className="block font-medium text-[#211B2B] mb-1"
                >
                  Business State / Base Location in Nigeria
                </label>
                <select
                  id="storefront-vendor-state"
                  value={storeState}
                  onChange={(e) => setStoreState(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                    <option key={hub.value} value={hub.value}>
                      {hub.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="storefront-vendor-address"
                  className="block font-medium text-[#211B2B] mb-1"
                >
                  Storefront Street / Commercial Hub Address
                </label>
                <input
                  id="storefront-vendor-address"
                  type="text"
                  value={storeLocation}
                  onChange={(e) => setStoreLocation(e.target.value)}
                  placeholder="e.g. 12 Kodesoh Street, Ikeja Computer Village"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Store Description</label>
              <textarea
                rows={2}
                value={storeDesc}
                onChange={(e) => setStoreDesc(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Warranty Policy</label>
              <input
                type="text"
                value={storeWarranty}
                onChange={(e) => setStoreWarranty(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Delivery Policy</label>
              <input
                type="text"
                value={storeDelivery}
                onChange={(e) => setStoreDelivery(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>
            <label className="flex items-center gap-2 font-medium text-[#211B2B]">
              <input
                type="checkbox"
                checked={storeOffersPickup}
                onChange={(e) => setStoreOffersPickup(e.target.checked)}
                className="accent-[#A981FF]"
              />
              Offer in-store physical pickup (inspection still begins only upon pickup confirmation)
            </label>
            {storeOffersPickup && (
              <input
                type="text"
                value={storePickupLoc}
                onChange={(e) => setStorePickupLoc(e.target.value)}
                placeholder="Verified pickup address"
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            )}
            <button
              type="button"
              disabled={savingStorefront}
              onClick={async () => {
                setStoreError(null);
                setStoreSaved(false);
                const payload = {
                  state: storeState,
                  location: storeLocation.trim() || vendor.location,
                  description: storeDesc,
                  warrantyPolicy: storeWarranty,
                  deliveryPolicy: storeDelivery,
                  offersPickup: storeOffersPickup,
                  pickupLocation: storeOffersPickup ? storePickupLoc.trim() || null : null,
                };
                if (getAuthSessionToken()) {
                  setSavingStorefront(true);
                  try {
                    const res = await updateVendorStorefrontApi(payload);
                    if (!res.ok) {
                      setStoreError(res.error || 'Could not save storefront settings.');
                      return;
                    }
                    onUpdateVendor(
                      res.data?.vendor || {
                        ...vendor,
                        ...payload,
                        pickupLocation: payload.pickupLocation ?? undefined,
                      }
                    );
                    setStoreSaved(true);
                    onRefreshState?.();
                    setTimeout(() => setStoreSaved(false), 3000);
                  } finally {
                    setSavingStorefront(false);
                  }
                  return;
                }
                onUpdateVendor({
                  ...vendor,
                  ...payload,
                  pickupLocation: payload.pickupLocation ?? undefined,
                });
                setStoreSaved(true);
                setTimeout(() => setStoreSaved(false), 2000);
              }}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-medium"
            >
              {savingStorefront ? 'Saving...' : 'Save Storefront Settings'}
            </button>
          </div>

          <div className="pt-4 border-t border-[#EAE6F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                  Mandatory 30-Day Return Policy &amp; Vendor Hardware Warranty
                </h3>
                <p className="text-[#716B7B] mt-0.5">
                  Every UrPlug listing includes the mandatory 30-day eligible return policy. Vendors pay return delivery for vendor faults/inaccurate listings; voluntary goodwill change-of-mind returns split delivery 50%/50%.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#E9F7EF] border border-[#B7E4C7] text-[#238653] font-semibold">
                30-Day Return Policy Active
              </span>
            </div>
            {storePoliciesFeedback && (
              <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                {storePoliciesFeedback}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Additional Vendor Warranty</label>
                <select
                  value={storeAddWarrantyMonths}
                  onChange={(e) => setStoreAddWarrantyMonths(Number(e.target.value) as 0 | 3 | 6 | 12)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                >
                  <option value={0}>0 Months (30-Day Return Only)</option>
                  <option value={3}>3 Months Hardware Warranty</option>
                  <option value={6}>6 Months Hardware Warranty</option>
                  <option value={12}>12 Months Hardware Warranty</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Warranty Coverage Summary</label>
                <input
                  type="text"
                  value={storeWarrantyCoverage}
                  onChange={(e) => setStoreWarrantyCoverage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Warranty Exclusions</label>
                <input
                  type="text"
                  value={storeWarrantyExclusions}
                  onChange={(e) => setStoreWarrantyExclusions(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                setStorePoliciesFeedback(null);
                const res = await saveVendorOnboardingPoliciesApi({
                  returnPolicy30DayAccepted: true,
                  additionalWarrantyMonths: storeAddWarrantyMonths,
                  warrantyCoverage: storeWarrantyCoverage.trim(),
                  warrantyExclusions: storeWarrantyExclusions.trim(),
                  warrantyClaimProcess: storeWarrantyClaimProcess.trim(),
                  warrantyCommitmentConfirmed: true,
                });
                if (!res.ok) {
                  setStorePoliciesFeedback(res.error || 'Could not update policy snapshot.');
                  return;
                }
                onUpdateVendor({
                  ...vendor,
                  additionalWarrantyMonths: storeAddWarrantyMonths,
                  warrantyCoverage: storeWarrantyCoverage.trim(),
                  warrantyExclusions: storeWarrantyExclusions.trim(),
                  warrantyClaimProcess: storeWarrantyClaimProcess.trim(),
                });
                setStorePoliciesFeedback('30-day return commitment & vendor warranty terms saved.');
              }}
              className="px-4 py-2 rounded-xl bg-[#24212B] hover:bg-[#3A3545] text-white font-semibold"
            >
              Confirm 30-Day Return &amp; Warranty Policy
            </button>
          </div>
        </div>
      )}

      {/* REVIEWS TAB */}
      {activeTab === 'reviews' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
          <h2 className="text-base font-semibold text-[#211B2B]">Verified Customer Reviews</h2>
          <p className="text-[#716B7B]">
            Average score: <strong className="text-[#211B2B]">{Number(vendor.rating ?? 0).toFixed(1)}★</strong> from {vendor.completedOrders ?? 0} completed orders.
          </p>
          {(vendor.reviews || []).length === 0 ? (
            <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[#4A4356]">
              Reviews appear here as buyers complete orders and verify device condition accuracy.
            </div>
          ) : (
            (vendor.reviews || []).map((rev) => (
              <div key={rev.id} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
                <div className="flex justify-between font-semibold text-[#211B2B]">
                  <span>{rev.buyerName}</span>
                  <span>{rev.rating}★</span>
                </div>
                <p className="text-[#4A4356]">{rev.comment}</p>
              </div>
            ))
          )}
        </div>
      )}

      {/* MARKETING WITH URPLUG */}
      {activeTab === 'marketing' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">Marketing with UrPlug</h2>
              <p className="text-[#716B7B]">
                Apply to participate in marketplace-wide featured deals with clear stock and discount commitments.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onTabChange('promotions')}
              className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-[#211B2B] font-medium"
            >
              Open Full Campaign Centre
            </button>
          </div>
          {collabError && (
            <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
              {collabError}
            </div>
          )}
          {collabFeedback && (
            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
              {collabFeedback}
            </div>
          )}
          {getAuthSessionToken() && vendorCampaigns.length > 0 && (
            <div className="space-y-2">
              <div className="font-semibold text-[#211B2B]">Active Storefront Campaigns (Persisted)</div>
              {vendorCampaigns.map((vc) => (
                <div
                  key={vc.id}
                  className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap justify-between items-center gap-3"
                >
                  <div>
                    <div className="font-semibold text-[#211B2B]">
                      {vc.title}{' '}
                      <span className="ml-1.5 px-2 py-0.5 rounded bg-[#F5F0FF] border border-[#D0BCFC] text-[10px] uppercase">
                        {vc.status}
                      </span>
                    </div>
                    <div className="text-[#716B7B]">
                      {vc.campaignType.replace(/_/g, ' ')} ·{' '}
                      {vc.discountType === 'percentage'
                        ? `${vc.discountValue}% off`
                        : vc.discountType === 'fixed'
                        ? `${formatNaira(vc.discountValue)} off`
                        : vc.discountType.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleToggleVendorCampaignStatus(
                        vc.id,
                        vc.status === 'active' ? 'paused' : 'active'
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-[#EAE6F0] bg-white hover:border-[#A981FF] font-medium text-[#211B2B]"
                  >
                    {vc.status === 'active' ? 'Pause Campaign' : 'Activate Campaign'}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-3">
            {campaigns.map((c) => {
              const existingPersisted = vendorCampaigns.find(
                (vc) =>
                  vc.title.toLowerCase().includes(c.campaignType.toLowerCase()) ||
                  vc.title.toLowerCase().includes(c.listingTitle.toLowerCase())
              );
              const isApplied = Boolean(existingPersisted) || c.status === 'Submitted';
              return (
                <div
                  key={c.id}
                  className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap justify-between items-center gap-3"
                >
                  <div>
                    <div className="font-semibold text-[#211B2B]">
                      {c.campaignType} — {c.listingTitle}
                    </div>
                    <div className="text-[#716B7B]">
                      {c.objective} · {c.promotionalStock} units
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submittingCollabId === c.id}
                    onClick={async () => {
                      setCollabError(null);
                      setCollabFeedback(null);
                      if (getAuthSessionToken()) {
                        setSubmittingCollabId(c.id);
                        try {
                          const mappedType:
                            | 'discount_blitz'
                            | 'free_accessory'
                            | 'featured_deals'
                            | 'weekend_shopping' =
                            c.campaignType.toLowerCase().includes('weekend')
                              ? 'weekend_shopping'
                              : c.campaignType.toLowerCase().includes('free') ||
                                c.campaignType.toLowerCase().includes('accessory')
                              ? 'free_accessory'
                              : c.campaignType.toLowerCase().includes('flash') ||
                                c.campaignType.toLowerCase().includes('discount')
                              ? 'discount_blitz'
                              : 'featured_deals';
                          const res = await submitVendorPromotionApi({
                            title: `${c.campaignType} — ${c.listingTitle}`.slice(0, 120),
                            campaignType: mappedType,
                            discountType: 'percentage',
                            discountValue: 5,
                          });
                          if (!res.ok) {
                            setCollabError(res.error || 'Could not submit campaign participation.');
                            return;
                          }
                          setCampaigns((prev) =>
                            prev.map((x) => (x.id === c.id ? { ...x, status: 'Submitted' } : x))
                          );
                          setCollabFeedback(
                            `Submitted and activated "${c.campaignType}" campaign on your storefront.`
                          );
                          await loadVendorCampaigns();
                        } finally {
                          setSubmittingCollabId(null);
                        }
                        return;
                      }
                      setCampaigns((prev) =>
                        prev.map((x) => (x.id === c.id ? { ...x, status: 'Submitted' } : x))
                      );
                      setCollabFeedback(`Updated campaign "${c.campaignType}" status to Submitted.`);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-medium"
                  >
                    {submittingCollabId === c.id
                      ? 'Submitting...'
                      : isApplied
                      ? 'Submitted / Active'
                      : c.status === 'Active'
                      ? 'Join Featured Campaign'
                      : 'Renew Participation'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="space-y-4">
          <VendorAvailabilityPanel vendorId={vendor.id} />
          <VendorSameDayRulesPanel vendorId={vendor.id} />
          <VendorDeliverySettingsPanel
            vendorId={vendor.id}
            defaultState={vendor.state || 'Lagos State'}
            defaultCity={(vendor as any).city || ''}
          />
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#A981FF]" />
              <h2 className="text-base font-semibold text-[#211B2B]">
                Business Location &amp; Regional Hub
              </h2>
            </div>
            <p className="text-[#716B7B]">
              All of your active product listings automatically display this Nigerian state badge so local customers can find and filter your stock.
            </p>
            {locationError && (
              <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                {locationError}
              </div>
            )}
            {settingsLocationSaved && (
              <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                Business state updated across your storefront and active listings.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="settings-vendor-state"
                  className="block font-medium text-[#211B2B] mb-1"
                >
                  Business State / Base Location in Nigeria
                </label>
                <select
                  id="settings-vendor-state"
                  value={storeState}
                  onChange={(e) => setStoreState(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                    <option key={hub.value} value={hub.value}>
                      {hub.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="settings-vendor-address"
                  className="block font-medium text-[#211B2B] mb-1"
                >
                  Street / Shop Address
                </label>
                <input
                  id="settings-vendor-address"
                  type="text"
                  value={storeLocation}
                  onChange={(e) => setStoreLocation(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={savingLocation}
              onClick={async () => {
                setLocationError(null);
                setSettingsLocationSaved(false);
                const payload = {
                  state: storeState,
                  location: storeLocation.trim() || vendor.location,
                };
                if (getAuthSessionToken()) {
                  setSavingLocation(true);
                  try {
                    const res = await updateVendorStorefrontApi(payload);
                    if (!res.ok) {
                      setLocationError(res.error || 'Could not update business location.');
                      return;
                    }
                    onUpdateVendor(res.data?.vendor || { ...vendor, ...payload });
                    setSettingsLocationSaved(true);
                    onRefreshState?.();
                    setTimeout(() => setSettingsLocationSaved(false), 3000);
                  } finally {
                    setSavingLocation(false);
                  }
                  return;
                }
                onUpdateVendor({
                  ...vendor,
                  ...payload,
                });
                setSettingsLocationSaved(true);
                setTimeout(() => setSettingsLocationSaved(false), 2000);
              }}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-medium"
            >
              {savingLocation ? 'Saving...' : 'Update Business Location'}
            </button>
          </div>

          {/* Operating Model & Pre-order Sourcing Capabilities */}
          <div
            data-testid="vendor-operating-model-card"
            className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#A981FF]" />
                <h2 className="text-base font-semibold text-[#211B2B]">
                  Operating Model &amp; Pre-order Capabilities
                </h2>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                  operatingProfile?.preorderEnabled
                    ? 'bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0]'
                    : 'bg-[#FAF9FC] text-[#4A4356] border border-[#EAE6F0]'
                }`}
              >
                {operatingProfile?.preorderEnabled ? 'Pre-order Approved' : 'Ready Stock Only (Locked)'}
              </span>
            </div>
            <p className="text-[#716B7B]">
              Current model:{' '}
              <strong className="text-[#30102F] capitalize">
                {(operatingProfile?.operatingModel || (vendor as any).operatingModel || 'available_for_delivery').replace(/_/g, ' ')}
              </strong>{' '}
              · Country: <strong>{operatingProfile?.country || 'Nigeria'}</strong> · Programme CAC Policy:{' '}
              <strong>Required for eligible vendors (overseas entity/representative subject to legal review)</strong>.
              {operatingProfile?.operatingModelRequestStatus === 'pending' && (
                <span className="block mt-1 text-[#5B37B7] font-medium">
                  Pending admin review for requested model:{' '}
                  {operatingProfile.requestedOperatingModel?.replace(/_/g, ' ')}
                </span>
              )}
            </p>
            {reqFeedback && (
              <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F]">
                {reqFeedback}
              </div>
            )}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setReqFeedback(null);
                setReqBusy(true);
                try {
                  const res = await requestVendorOperatingModelApi({
                    requestedOperatingModel: reqModel,
                    country: reqCountry.trim() || 'Nigeria',
                    sourcingRegions: reqRegions
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    nigerianPartnerName: reqPartnerName.trim() || undefined,
                    notes: reqNotes.trim(),
                  });
                  if (!res.ok) {
                    setReqFeedback(res.error || 'Could not submit operating-model request.');
                    return;
                  }
                  if (res.data?.profile) setOperatingProfile(res.data.profile);
                  setReqNotes('');
                  setReqFeedback('Request submitted to Admin Compliance. Pre-order access stays locked until approved.');
                } finally {
                  setReqBusy(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EAE6F0]"
            >
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Request Model</label>
                <select
                  value={reqModel}
                  onChange={(e) => setReqModel(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                >
                  <option value="available_for_delivery">Ready for Delivery</option>
                  <option value="preorder_only">Pre-order / Sourcing</option>
                  <option value="hybrid">Both (Ready for Delivery &amp; Pre-order)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Sourcing Regions (comma-separated)</label>
                <input
                  type="text"
                  value={reqRegions}
                  onChange={(e) => setReqRegions(e.target.value)}
                  placeholder="e.g. Shenzhen, Dubai, London"
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#211B2B] mb-1">
                  Compliance Note / Sourcing Capability Description
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={10}
                  value={reqNotes}
                  onChange={(e) => setReqNotes(e.target.value)}
                  placeholder="Describe your supplier network, lead times, and fulfilment workflow..."
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={reqBusy}
                  className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold disabled:opacity-50"
                >
                  {reqBusy ? 'Submitting...' : 'Request Operating Model Review'}
                </button>
              </div>
            </form>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setVendorBdaySavedMsg(null);
              if ((vendorBirthDay && !vendorBirthMonth) || (!vendorBirthDay && vendorBirthMonth)) {
                setVendorBdaySavedMsg('Select both Day and Month together.');
                return;
              }
              setSavingVendorBday(true);
              try {
                const res = await updateBirthdayPrefsApi({
                  birthDay: vendorBirthDay ? Number(vendorBirthDay) : null,
                  birthMonth: vendorBirthMonth ? Number(vendorBirthMonth) : null,
                  birthdayOptIn: vendorBirthdayOptIn,
                  marketingOptIn: vendorMarketingOptIn,
                });
                if (!res.ok) {
                  setVendorBdaySavedMsg(res.error || 'Could not save birthday preferences.');
                  return;
                }
                setVendorBdaySavedMsg('Vendor birthday (Day & Month only) and alert preferences saved.');
              } finally {
                setSavingVendorBday(false);
              }
            }}
            className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <Cake className="w-4 h-4 text-[#A981FF]" />
              <h2 className="text-base font-semibold text-[#211B2B]">
                Vendor Birthday &amp; Alert Preferences (Day &amp; Month Only)
              </h2>
            </div>
            <p className="text-[#716B7B]">
              Privacy-preserving — UrPlug never collects or stores birth year. Separate opt-ins for annual vendor birthday greetings/rewards vs. promotional newsletters.
            </p>
            {vendorBdaySavedMsg && (
              <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                {vendorBdaySavedMsg}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="settings-vendor-bday-day" className="block font-medium text-[#211B2B] mb-1">
                  Birth Day (1–31)
                </label>
                <select
                  id="settings-vendor-bday-day"
                  value={vendorBirthDay}
                  onChange={(e) => setVendorBirthDay(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  <option value="">Not set</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={String(d)}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="settings-vendor-bday-month" className="block font-medium text-[#211B2B] mb-1">
                  Birth Month
                </label>
                <select
                  id="settings-vendor-bday-month"
                  value={vendorBirthMonth}
                  onChange={(e) => setVendorBirthMonth(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]"
                >
                  <option value="">Not set</option>
                  {[
                    'January',
                    'February',
                    'March',
                    'April',
                    'May',
                    'June',
                    'July',
                    'August',
                    'September',
                    'October',
                    'November',
                    'December',
                  ].map((m, idx) => (
                    <option key={m} value={String(idx + 1)}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-[#211B2B] cursor-pointer">
              <input
                type="checkbox"
                checked={vendorBirthdayOptIn}
                onChange={(e) => setVendorBirthdayOptIn(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Opt in to UrPlug vendor birthday greetings &amp; annual credits</span>
            </label>
            <label className="flex items-center gap-2 text-[#4A4356] cursor-pointer">
              <input
                type="checkbox"
                checked={vendorMarketingOptIn}
                onChange={(e) => setVendorMarketingOptIn(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Separate option: Receive marketplace campaign spotlights &amp; seller updates</span>
            </label>
            <button
              type="submit"
              disabled={savingVendorBday}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-medium"
            >
              {savingVendorBday ? 'Saving...' : 'Save Vendor Birthday Preferences'}
            </button>
          </form>

          {renderBankPayoutPanel()}

          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
            <h2 className="text-base font-semibold text-[#211B2B]">Vendor Account, ID &amp; Verification</h2>
            <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1.5">
              <div><strong className="text-[#211B2B]">Permanent Vendor ID:</strong> <span className="font-mono">{vendor.vendorNumber || 'Assigned'}</span></div>
              <div><strong className="text-[#211B2B]">Legal Entity:</strong> {vendor.legalName}</div>
              <div><strong className="text-[#211B2B]">Base State:</strong> {vendor.state || storeState}</div>
              <div><strong className="text-[#211B2B]">CAC / Identity Status:</strong> {vendor.identityVerificationStatus || 'Approved'} ({vendor.cacNumber || 'Individual Verified Vendor'})</div>
              <div>
                <strong className="text-[#211B2B]">Social Media Verification:</strong>{' '}
                {vendor.socialVerificationStatus || 'Approved'}
                {vendor.socialLinks && vendor.socialLinks.length > 0 && (
                  <span> · {vendor.socialLinks.map((s) => `${s.platform}: ${s.handleOrUrl}`).join(', ')}</span>
                )}
              </div>
              <div>
                <strong className="text-[#211B2B]">Vendor Platform Service Fee:</strong> {vendorFeeRuleSummary} deducted per vendor sub-order on eligible merchandise subtotal (delivery charges excluded)
              </div>
              <div>
                <strong className="text-[#211B2B]">Inspection Floor:</strong> Minimum {platformConfig.inspectionHours} hours after verified delivery or pickup
              </div>
              {vendor.agreementAcceptedVersion && (
                <div>
                  <strong className="text-[#211B2B]">Accepted Agreement Version:</strong> v{vendor.agreementAcceptedVersion}
                </div>
              )}
            </div>
            {onOpenPolicyCentre && (
              <button
                type="button"
                onClick={() => onOpenPolicyCentre('vendor-agreement')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] hover:border-[#A981FF] text-[#211B2B] font-medium"
              >
                <BookOpen className="w-4 h-4 text-[#A981FF]" />
                Read Vendor Agreement &amp; All 22 Policies
              </button>
            )}
          </div>
        </div>
      )}

      {/* FULL-PAGE /vendor/products/:id OR FALLBACK EDIT PAGE */}
      {editingListing && (activeTab === 'products' || !onSelectProductRoute) && (
        <div
          className={
            selectedProductId && onSelectProductRoute
              ? 'space-y-4'
              : 'fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4 overflow-y-auto'
          }
        >
          <form
            onSubmit={handleSaveListingEdits}
            className={
              selectedProductId && onSelectProductRoute
                ? 'bg-white w-full rounded-2xl border border-[#EAE6F0] shadow-xs p-5 space-y-4 text-xs'
                : 'bg-white w-full max-w-2xl rounded-2xl border border-[#EAE6F0] shadow-xl p-5 space-y-4 text-xs my-auto'
            }
          >
            <div className="flex items-center justify-between border-b border-[#EAE6F0] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B]">
                  {selectedProductId ? 'Edit Product & Actual Devices' : 'Update Price, Configurations & Stock'}
                </h3>
                <p className="text-[#716B7B] truncate max-w-md">{editingListing.title}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (selectedProductId && onSelectProductRoute) {
                    onSelectProductRoute(null);
                  } else {
                    setEditingListing(null);
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#EAE6F0] text-[#30102F] hover:bg-[#FAF9FC] font-medium"
                aria-label="Back to products"
              >
                {selectedProductId ? '← Back to Products' : <X className="w-4 h-4" />}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B] flex flex-wrap items-center justify-between gap-2">
              <span>Existing placed orders keep their original purchase price and product snapshot safely.</span>
              <button
                type="button"
                onClick={() => setExtendedEditListing(editingListing)}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#A981FF] text-[#5E3AB8] font-semibold hover:bg-[#FAF8F4]"
              >
                Specs, Preorder &amp; Change History
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Base Price (NGN)</label>
                <input
                  type="number"
                  required
                  min={1000}
                  value={editPrice}
                  onChange={(e) => setEditPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Total Stock</label>
                <input
                  type="number"
                  min={0}
                  value={
                    editVariations.length > 0
                      ? editVariations.reduce((sum, v) => sum + Math.max(0, v.stockQuantity), 0)
                      : editStock
                  }
                  disabled={editVariations.length > 0}
                  onChange={(e) => setEditStock(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] disabled:opacity-70"
                />
              </div>
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Listing Status</label>
                <select
                  aria-label="Edit listing status"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as DeviceListing['status'])}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
                >
                  <option value="Active">Active (Live)</option>
                  <option value="Draft">Draft (Unpublished)</option>
                  <option value="Paused">Paused (Hidden)</option>
                  <option value="Archived">Archived</option>
                </select>
              </div>
            </div>

            {editVariations.length > 0 && (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                <div className="font-medium text-[#211B2B]">
                  Existing Configurations ({editVariations.length})
                </div>
                {editVariations.map((v, idx) => (
                  <div
                    key={v.id}
                    className={`p-2.5 rounded-xl border grid grid-cols-12 gap-2 items-center ${
                      v.disabled ? 'bg-[#F5F0FF]/50 border-[#D0BCFC]' : 'bg-[#FAF9FC] border-[#EAE6F0]'
                    }`}
                  >
                    <div className="col-span-5 min-w-0">
                      <div className="truncate font-medium text-[#211B2B]">
                        {formatVariationAttributesSummary(v, editingListing.category)}{' '}
                        <span className="text-[#7E4EF2]">({v.grade})</span>
                      </div>
                      <div className="text-[10px] text-[#716B7B] font-mono">
                        Avail {getVariationAvailableStock(v)} · Res {v.reservedQuantity ?? 0} · Sold {v.soldQuantity ?? 0}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={1000}
                      aria-label={`Price for ${v.color} ${v.grade}`}
                      value={v.price}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEditVariations((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, price: val } : item))
                        );
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                    <input
                      type="number"
                      min={0}
                      aria-label={`Stock for ${v.color} ${v.grade}`}
                      value={v.stockQuantity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEditVariations((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, stockQuantity: val } : item))
                        );
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                    <label className="col-span-2 inline-flex items-center gap-1 text-[11px] text-[#211B2B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(v.disabled)}
                        onChange={(e) =>
                          setEditVariations((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, disabled: e.target.checked } : item
                            )
                          )
                        }
                        className="accent-[#A981FF]"
                      />
                      <span>Disable</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setEditVariations((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 px-1.5 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium text-center"
                      aria-label={`Remove configuration ${v.id}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Add Category-Aware Configuration */}
            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-2">
              <div className="font-semibold text-[#24212B]">Add New Configuration</div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <select
                  aria-label="New configuration grade"
                  value={newVarGrade}
                  onChange={(e) => setNewVarGrade(e.target.value as CosmeticGrade)}
                  className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                >
                  <option value="Grade A">Excellent (Grade A)</option>
                  <option value="Grade B">Very Good (Grade B)</option>
                  <option value="Grade C">Good (Grade C)</option>
                </select>
                <input
                  type="text"
                  aria-label="New configuration colour"
                  value={newVarColor}
                  onChange={(e) => setNewVarColor(e.target.value)}
                  placeholder="Colour"
                  className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                {(editingListing.category === 'laptops' || editingListing.category === 'tablets') && (
                  <input
                    type="text"
                    aria-label="New configuration RAM"
                    value={newVarRam}
                    onChange={(e) => setNewVarRam(e.target.value)}
                    placeholder="RAM (e.g. 16GB)"
                    className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                )}
                {editingListing.category !== 'smartwatches' && editingListing.category !== 'audio' && (
                  <input
                    type="text"
                    aria-label="New configuration storage"
                    value={newVarStorage}
                    onChange={(e) => setNewVarStorage(e.target.value)}
                    placeholder="Storage"
                    className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                )}
                {editingListing.category === 'smartwatches' && (
                  <>
                    <input
                      type="text"
                      aria-label="New configuration case size"
                      value={newVarCaseSize}
                      onChange={(e) => setNewVarCaseSize(e.target.value)}
                      placeholder="Case Size (45mm)"
                      className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                    <input
                      type="text"
                      aria-label="New configuration band size"
                      value={newVarBandSize}
                      onChange={(e) => setNewVarBandSize(e.target.value)}
                      placeholder="Band (M/L)"
                      className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                    />
                  </>
                )}
                {editingListing.category === 'audio' && (
                  <input
                    type="text"
                    aria-label="New configuration edition"
                    value={newVarEdition}
                    onChange={(e) => setNewVarEdition(e.target.value)}
                    placeholder="Edition (USB-C)"
                    className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                )}
                {(editingListing.category === 'tablets' ||
                  editingListing.category === 'smartwatches' ||
                  editingListing.category === 'audio') && (
                  <input
                    type="text"
                    aria-label="New configuration connectivity"
                    value={newVarConnectivity}
                    onChange={(e) => setNewVarConnectivity(e.target.value)}
                    placeholder="Connectivity"
                    className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                )}
                <input
                  type="number"
                  min={1000}
                  aria-label="New configuration price"
                  value={newVarPrice}
                  onChange={(e) => setNewVarPrice(e.target.value)}
                  placeholder="Price ₦"
                  className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <input
                  type="number"
                  min={0}
                  aria-label="New configuration stock"
                  value={newVarStock}
                  onChange={(e) => setNewVarStock(e.target.value)}
                  placeholder="Stock"
                  className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <button
                  type="button"
                  data-testid="modal-add-variation-btn"
                  onClick={handleAddVariationInModal}
                  className="px-2.5 py-1.5 rounded-lg bg-[#24212B] text-white font-semibold hover:bg-[#3A3545]"
                >
                  + Add
                </button>
              </div>
              {addVarError && <div className="text-[11px] text-[#C53030]">{addVarError}</div>}
            </div>

            {/* Per-Colour Gallery Photos */}
            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#24212B]">Colour-Specific Gallery Images</div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newModalColorName}
                    onChange={(e) => setNewModalColorName(e.target.value)}
                    placeholder="Add colour..."
                    className="px-2 py-1 rounded-lg border border-[#EAE6F0] bg-white text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const c = newModalColorName.trim();
                      if (!c) return;
                      setEditColorImages((prev) => ({ ...prev, [c]: prev[c] || [] }));
                      setNewModalColorName('');
                    }}
                    className="px-2 py-1 rounded-lg bg-[#24212B] text-white text-[11px] font-medium"
                  >
                    + Colour
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Array.from(
                  new Set([
                    editingListing.color,
                    ...editVariations.map((v) => v.color),
                    ...Object.keys(editColorImages),
                  ].filter(Boolean))
                ).map((col) => {
                  const urls = editColorImages[col] || [];
                  return (
                    <div key={col} className="p-2 rounded-lg bg-white border border-[#EAE6F0] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#211B2B]">{col} ({urls.length})</span>
                        <label className="cursor-pointer text-[10px] font-medium text-[#7E4EF2] hover:underline">
                          {uploadingModalPhotoCol === col ? 'Uploading...' : '+ Upload'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              setUploadingModalPhotoCol(col);
                              const reader = new FileReader();
                              reader.onload = () => {
                                const raw = String(reader.result || '');
                                const commaIdx = raw.indexOf(',');
                                const imageBase64 = commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw;
                                void uploadPublicImageApi({
                                  imageBase64,
                                  mimeType: f.type || 'image/jpeg',
                                  fileName: f.name || 'product-photo.jpg',
                                  category: 'catalog_photo',
                                }).then((res) => {
                                  setUploadingModalPhotoCol(null);
                                  if (res.ok && res.data?.url) {
                                    setEditColorImages((prev) => ({
                                      ...prev,
                                      [col]: [...(prev[col] || []), res.data!.url],
                                    }));
                                  }
                                });
                              };
                              reader.readAsDataURL(f);
                            }}
                          />
                        </label>
                      </div>
                      {urls.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {urls.map((u, idx) => (
                            <div key={`${col}-${idx}`} className="relative">
                              <img src={u} alt={`${col} ${idx + 1}`} className="w-9 h-9 rounded object-cover border border-[#EAE6F0]" />
                              <button
                                type="button"
                                aria-label={`Remove ${col} photo ${idx + 1}`}
                                onClick={() =>
                                  setEditColorImages((prev) => ({
                                    ...prev,
                                    [col]: (prev[col] || []).filter((x) => x !== u),
                                  }))
                                }
                                className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#24212B] text-white text-[9px] flex items-center justify-center"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={newModalColorImgUrl[col] || ''}
                          onChange={(e) =>
                            setNewModalColorImgUrl((prev) => ({ ...prev, [col]: e.target.value }))
                          }
                          placeholder={`Image URL for ${col}`}
                          className="flex-1 px-2 py-1 rounded border border-[#EAE6F0] bg-[#FAF9FC] text-[10px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const draft = (newModalColorImgUrl[col] || '').trim();
                            if (!draft) return;
                            setEditColorImages((prev) => ({
                              ...prev,
                              [col]: Array.from(new Set([...(prev[col] || []), draft])),
                            }));
                            setNewModalColorImgUrl((prev) => ({ ...prev, [col]: '' }));
                          }}
                          className="px-2 py-1 rounded border border-[#D0BCFC] bg-[#F5F0FF] text-[10px] font-medium"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {Object.keys(editSpecs).length > 0 && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2">
                <div className="font-semibold text-[#24212B]">Product Specifications (Editable)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {['Series', 'Screen Size', 'Screen Type', 'Operating System / Chip', 'Release Date', 'Connectivity / 5G', 'Weight'].map(
                    (key) => (
                      <div key={key}>
                        <label className="block text-[10px] font-medium text-[#716B7B] mb-0.5">{key}</label>
                        <input
                          type="text"
                          value={editSpecs[key] || ''}
                          onChange={(e) =>
                            setEditSpecs((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#24212B]"
                        />
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Change Reason</label>
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>

            {editFormError && (
              <div className="p-2.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                {editFormError}
              </div>
            )}

            {editSavedMsg && (
              <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                {editSavedMsg}
              </div>
            )}

            {/* Physical Actual Devices (device_units) on /vendor/products/:id */}
            {editingListing && (loadingEditUnits || editingListingUnits.length > 0) && (
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#30102F]">
                    Actual Devices Attached ({editingListingUnits.length})
                  </div>
                  {unitEditToast && (
                    <span className="text-[11px] font-medium text-[#238653]">{unitEditToast}</span>
                  )}
                </div>
                {loadingEditUnits ? (
                  <div className="text-[11px] text-[#716B7B]">Loading individual physical units...</div>
                ) : (
                  <div className="space-y-2">
                    {editingListingUnits.map((u) => (
                      <div
                        key={u.id}
                        className="p-2.5 rounded-xl bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#30102F]">
                            {u.unitCode} · {u.configurationKey} · {u.cosmeticGrade}
                          </div>
                          <div className="text-[11px] text-[#716B7B] font-mono">
                            {u.imeiMasked} · {u.unitStatus}
                            {u.batteryHealth ? ` · Battery ${u.batteryHealth}%` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1000}
                            defaultValue={u.unitPriceNaira}
                            aria-label={`Price for ${u.unitCode}`}
                            onBlur={(e) => {
                              const nextPrice = Number(e.target.value);
                              if (!Number.isFinite(nextPrice) || nextPrice < 1000 || nextPrice === u.unitPriceNaira) {
                                return;
                              }
                              void updateVendorUnitApi(u.id, { unitPriceNaira: Math.round(nextPrice) }).then((res) => {
                                if (res.ok) {
                                  setUnitEditToast(`Updated ${u.unitCode} price to ${formatNaira(nextPrice)}.`);
                                  onRefreshState?.();
                                }
                              });
                            }}
                            className="w-28 px-2 py-1 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] font-mono font-semibold text-[#30102F]"
                          />
                          {u.unitStatus === 'available' && (
                            <button
                              type="button"
                              onClick={() => {
                                void updateVendorUnitApi(u.id, { unitStatus: 'archived' }).then((res) => {
                                  if (res.ok) {
                                    setEditingListingUnits((prev) =>
                                      prev.map((x) => (x.id === u.id ? { ...x, unitStatus: 'archived' } : x))
                                    );
                                    setUnitEditToast(`${u.unitCode} archived; derived stock recalculated.`);
                                    onRefreshState?.();
                                  }
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] font-medium"
                            >
                              Archive Unit
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  if (selectedProductId && onSelectProductRoute) {
                    onSelectProductRoute(null);
                  } else {
                    setEditingListing(null);
                  }
                }}
                className="px-4 py-2 rounded-xl border border-[#EAE6F0] text-[#211B2B]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#A981FF] text-white font-medium"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      <ListingExtendedEditModal
        listing={extendedEditListing}
        onClose={() => setExtendedEditListing(null)}
        onSaved={() => {
          setInventoryToast('Listing details updated — past order snapshots remain unchanged.');
          void onRefreshState?.();
        }}
      />
    </div>
  );
};

export default SellerDashboard;
