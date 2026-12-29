import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  AlertOctagon,
  MessageSquare,
  ShoppingCart,
  Share2,
  Star,
  Plus,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  BadgeCheck,
  HelpCircle,
  Heart,
  FileCheck2,
  Info,
  Globe,
  Clock,
} from 'lucide-react';
import {
  AccessoryItem,
  CartItem,
  CompatibleAccessoryCandidateDto,
  CustomerReview,
  DeviceListing,
  PhoneConditionReport,
  ProductVariation,
  StarterPackDto,
  VendorStorefront,
} from '../../types/marketplace';
import { formatNaira, matchCompatibleAccessoriesPure } from '../../utils/marketplace';
import { getListingVendorState, getShortStateLabel } from '../../utils/nigerianStates';
import { FLAGSHIP_SETUP_ACCESSORIES } from '../../data/flagshipIphone15Data';
import { sanitizeConditionText, toSimpleEnglish } from '../../utils/simpleEnglish';
import {
  REGIONAL_VERSION_EXPLANATION,
  resolveDeviceRegionalVersion,
} from '../../utils/regionalVersion';
import { resolveListingPackageContents } from '../../utils/packageContents';
import {
  applyVariantAxisSelection,
  buildGenuineUnitOption,
  calculateConfiguredTotal,
  ConfiguratorGradeKey,
  formatVariationAttributesSummary,
  getActiveVariantAxes,
  getEffectiveListingVariations,
  getInitialVariantSelection,
  getVariationAxisValue,
  getVariationAvailableStock,
  GRADE_COPY,
  isBodyReplacedListing,
  resolveCategoryVariantSelection,
  VariantAxisKey,
  VariantSelectionState,
} from '../../utils/productConfig';
import {
  buildConditionStatement,
  buildFunctionalityChecklistRows,
  buildGroupedHardwareChecks,
  buildVerificationLayers,
  getEffectiveFunctionalStatus,
  getSimRestrictionDetails,
  hasReplacedBattery,
  hasReplacedScreen,
  mapCosmeticGrade,
  qualifiesForWorksLikeNew,
  sanitizeVendorFreeText,
} from '../../utils/deviceCondition';
import { CategoryDetailsPanel } from './CategoryDetailsPanel';
import { PreorderPolicyModal } from './PreorderPolicyModal';
import { DeliveryCheckerCard } from './DeliveryCheckerCard';
import {
  PREORDER_SOURCING_STATUS_LABELS,
  type PreorderSourcingStatus,
} from '../../utils/preorderEngine';
import {
  resolveListingWarrantyDisplay,
  RETURN_POLICY_30_DAY_DETAILS,
} from '../../utils/warranty';
import {
  fetchCompatibleAccessoriesApi,
  fetchListingReviewsApi,
  fetchPublicListingUnitsApi,
  submitListingReviewApi,
  type CampaignDto,
  type PublicDeviceUnitDto,
} from '../../utils/apiClient';
import { SmartImage } from '../common/SmartImage';
import { TrustTileIcon } from '../common/TrustGraphics';
import {
  EligibleReturns3DIcon,
  GiftBox3DIcon,
  InspectionClock3DIcon,
  ProtectionShield3DIcon,
  RatingStar3DIcon,
  SpecsChip3DIcon,
  StarterPack3DIcon,
  VendorStore3DIcon,
} from '../common/UrPlug3DIcons';
import {
  formatCustomerConditionLabel,
  mergeDeviceSpecifications,
} from '../../utils/deviceSpecs';

interface ProductDetailsViewProps {
  listing: DeviceListing;
  allListings?: DeviceListing[];
  vendors?: VendorStorefront[];
  starterPacks?: StarterPackDto[];
  activeCampaigns?: CampaignDto[];
  reviews?: CustomerReview[];
  reviewerName?: string;
  onSubmitReview?: (review: CustomerReview) => void;
  inspectionHours?: number;
  onBack: () => void;
  onAddToCart: (
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation,
    selectedUnitId?: string
  ) => void;
  onAddStarterPackToCart?: (pack: StarterPackDto) => void;
  onBuyNow: (
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation,
    selectedUnitId?: string
  ) => void;
  onMessageSeller: (listing: DeviceListing) => void;
  onViewVendorStorefront: (vendorId: string) => void;
  editingCartItem?: CartItem | null;
  onSaveEditedCartItem?: (
    cartItemId: string,
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation,
    selectedUnitId?: string
  ) => void;
  onOpenHowItWorks: () => void;
  onOpenBuyerProtection: () => void;
  onOpenInspectionEducationModal?: (category?: string) => void;
  isSaved?: boolean;
  onToggleSave?: (listingId: string) => void;
  onResetDemo?: () => void;
}

export const ProductDetailsView: React.FC<ProductDetailsViewProps> = ({
  listing,
  allListings = [],
  vendors = [],
  starterPacks = [],
  activeCampaigns = [],
  reviews: reviewsProp,
  reviewerName,
  onSubmitReview,
  inspectionHours = 24,
  onBack,
  onAddToCart,
  onAddStarterPackToCart,
  onBuyNow,
  onMessageSeller,
  onViewVendorStorefront,
  editingCartItem = null,
  onSaveEditedCartItem,
  onOpenHowItWorks,
  onOpenBuyerProtection,
  onOpenInspectionEducationModal,
  isSaved = false,
  onToggleSave,
  onResetDemo,
}) => {
  const effectiveVariations = useMemo(
    () => getEffectiveListingVariations(listing),
    [listing]
  );
  const isMultiVariation = effectiveVariations.length > 0;
  const [showPreorderPolicyModal, setShowPreorderPolicyModal] = useState(false);

  // Universal Category-Aware Multi-Variation State (initialized synchronously to prevent flash)
  const [variantSelection, setVariantSelection] = useState<VariantSelectionState>(() => {
    const vars = getEffectiveListingVariations(listing);
    if (vars.length === 0) return {};
    if (editingCartItem && editingCartItem.listing.id === listing.id && editingCartItem.selectedVariation) {
      const axes = getActiveVariantAxes(listing, vars);
      const restored: VariantSelectionState = {
        variationId: editingCartItem.selectedVariation.id,
      };
      for (const ax of axes) {
        const val = getVariationAxisValue(editingCartItem.selectedVariation, ax.key, listing.category);
        if (val) (restored as Record<string, string | undefined>)[ax.key] = val;
      }
      return restored;
    }
    return getInitialVariantSelection(listing, vars);
  });
  const [variantNotice, setVariantNotice] = useState<string | undefined>(undefined);

  // Gallery, accessories, bundle tabs, and expandable UI state
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [bundleActiveItemIdx, setBundleActiveItemIdx] = useState(0);
  const [showAllBundleSpecs, setShowAllBundleSpecs] = useState(false);
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedAccessories, setSelectedAccessories] = useState<AccessoryItem[]>([]);
  const [hardwareBreakdownExpanded, setHardwareBreakdownExpanded] = useState(false);
  const [returnPolicyExpanded, setReturnPolicyExpanded] = useState(false);
  const [warrantyTermsExpanded, setWarrantyTermsExpanded] = useState(false);
  const [verificationExpanded, setVerificationExpanded] = useState(false);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [justAddedToast, setJustAddedToast] = useState(false);
  const [countdownNowMs, setCountdownNowMs] = useState(() => Date.now());
  const [compatibleAccessories, setCompatibleAccessories] = useState<CompatibleAccessoryCandidateDto[]>([]);
  const [addedCrossVendorIds, setAddedCrossVendorIds] = useState<string[]>([]);
  const [fetchedReviews, setFetchedReviews] = useState<CustomerReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState<boolean>(false);
  const [canSubmitReview, setCanSubmitReview] = useState<boolean>(false);
  const [eligibleOrderIds, setEligibleOrderIds] = useState<string[]>([]);
  const [reviewSubmitting, setReviewSubmitting] = useState<boolean>(false);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewAuthor, setReviewAuthor] = useState<string>(reviewerName || 'Verified Customer');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSubmittedToast, setReviewSubmittedToast] = useState<boolean>(false);
  const [showAllReviews, setShowAllReviews] = useState<boolean>(false);
  const [deviceUnits, setDeviceUnits] = useState<PublicDeviceUnitDto[]>([]);
  const [selectedUnitId, setSelectedUnitId] = useState<string | undefined>(
    editingCartItem?.listing.id === listing.id ? editingCartItem.selectedUnitId : undefined
  );
  const [unitsLoading, setUnitsLoading] = useState<boolean>(false);

  useEffect(() => {
    if (reviewerName) {
      setReviewAuthor(reviewerName);
    }
  }, [reviewerName]);

  const sellerVendor = useMemo(
    () => vendors.find((v) => v.id === listing.sellerId),
    [vendors, listing.sellerId]
  );

  const resolvedSellerRating =
    typeof listing.sellerRating === 'number' && Number.isFinite(listing.sellerRating)
      ? listing.sellerRating
      : typeof sellerVendor?.rating === 'number' && Number.isFinite(sellerVendor.rating)
        ? sellerVendor.rating
        : 0;
  const resolvedSellerSalesCount =
    typeof listing.sellerSalesCount === 'number' && Number.isFinite(listing.sellerSalesCount)
      ? listing.sellerSalesCount
      : typeof sellerVendor?.completedOrders === 'number' &&
          Number.isFinite(sellerVendor.completedOrders)
        ? sellerVendor.completedOrders
        : 0;

  const warrantyInfo = useMemo(
    () => resolveListingWarrantyDisplay(listing, sellerVendor),
    [listing, sellerVendor]
  );

  const matchingStarterPacks = useMemo(
    () =>
      starterPacks.filter(
        (p) =>
          (p.status || '').toLowerCase() === 'active' &&
          p.availableStock > 0 &&
          p.items.some((pi) => pi.listingId === listing.id)
      ),
    [starterPacks, listing.id]
  );

  useEffect(() => {
    let cancelled = false;
    setAddedCrossVendorIds([]);
    const localFallback = matchCompatibleAccessoriesPure({
      deviceListing: listing,
      allListings,
      vendors,
      limit: 6,
    });
    setCompatibleAccessories(localFallback);
    void fetchCompatibleAccessoriesApi(listing.id).then((res) => {
      if (!cancelled && res.ok && Array.isArray(res.data?.accessories)) {
        setCompatibleAccessories(res.data.accessories);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [listing, allListings, vendors]);

  const matchedCampaign = useMemo(() => {
    const eligible = activeCampaigns.filter((c) => {
      if (c.status !== 'active') return false;
      if (c.vendorId && c.vendorId !== listing.sellerId) return false;
      if (c.eligibleListingIds.length > 0) return c.eligibleListingIds.includes(listing.id);
      if (c.eligibleCategories.length > 0) return c.eligibleCategories.includes(listing.category);
      return true;
    });
    return (
      eligible.find((c) => c.campaignType === 'starter_pack') ||
      eligible.find((c) => c.campaignType === 'black_friday') ||
      eligible.find((c) => c.campaignType === 'flash_sale') ||
      eligible[0] ||
      null
    );
  }, [activeCampaigns, listing.id, listing.sellerId, listing.category]);

  useEffect(() => {
    if (!matchedCampaign?.endsAt) return;
    const t = setInterval(() => setCountdownNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [matchedCampaign?.endsAt]);

  const touchStartXRef = useRef<number | null>(null);
  const isEditingThisCartItem = Boolean(editingCartItem && editingCartItem.listing.id === listing.id);

  // Sync defaults cleanly when navigating to a different listing or entering Edit Cart Item mode
  useEffect(() => {
    const vars = getEffectiveListingVariations(listing);

    if (editingCartItem && editingCartItem.listing.id === listing.id) {
      if (vars.length > 0 && editingCartItem.selectedVariation) {
        const axes = getActiveVariantAxes(listing, vars);
        const restored: VariantSelectionState = {
          variationId: editingCartItem.selectedVariation.id,
        };
        for (const ax of axes) {
          const val = getVariationAxisValue(
            editingCartItem.selectedVariation,
            ax.key,
            listing.category
          );
          if (val) {
            (restored as Record<string, string | undefined>)[ax.key] = val;
          }
        }
        setVariantSelection(restored);
        setVariantNotice(undefined);
      } else {
        setVariantSelection(vars.length > 0 ? getInitialVariantSelection(listing, vars) : {});
        setVariantNotice(undefined);
      }
      setSelectedAccessories(editingCartItem.selectedAccessories || []);
      setSelectedImageIndex(0);
      setHardwareBreakdownExpanded(false);
      setReturnPolicyExpanded(false);
      setWarrantyTermsExpanded(false);
      setVerificationExpanded(false);
      return;
    }

    setVariantSelection(vars.length > 0 ? getInitialVariantSelection(listing, vars) : {});
    setVariantNotice(undefined);
    setSelectedUnitId(undefined);
    setSelectedImageIndex(0);
    setBundleActiveItemIdx(0);
    setShowAllBundleSpecs(false);
    setSelectedAccessories([]);
    setHardwareBreakdownExpanded(false);
    setReturnPolicyExpanded(false);
    setWarrantyTermsExpanded(false);
    setVerificationExpanded(false);
    setOverviewExpanded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.id, editingCartItem?.id]);

  // Fetch physical device_units for this listing
  useEffect(() => {
    let cancelled = false;
    setUnitsLoading(true);
    void fetchPublicListingUnitsApi(listing.id)
      .then((res) => {
        if (cancelled) return;
        const fetched = res.ok && Array.isArray(res.data?.units) ? res.data.units : [];
        setDeviceUnits(fetched);
        if (editingCartItem?.listing.id === listing.id && editingCartItem.selectedUnitId) {
          setSelectedUnitId(editingCartItem.selectedUnitId);
        } else if (fetched.length > 0) {
          const firstAvail = fetched.find((u) => u.unitStatus === 'available') || fetched[0];
          setSelectedUnitId((prev) =>
            prev && fetched.some((u) => u.id === prev) ? prev : firstAvail?.id
          );
        }
      })
      .catch(() => {
        if (!cancelled) setDeviceUnits([]);
      })
      .finally(() => {
        if (!cancelled) setUnitsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listing.id, editingCartItem?.id, editingCartItem?.listing.id, editingCartItem?.selectedUnitId]);

  // Fetch verified database reviews & buyer review eligibility
  useEffect(() => {
    let cancelled = false;
    setReviewsLoading(true);
    setReviewError(null);
    void fetchListingReviewsApi(listing.id)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.data) {
          setFetchedReviews(Array.isArray(res.data.reviews) ? res.data.reviews : []);
          setCanSubmitReview(Boolean(res.data.canSubmitReview));
          setEligibleOrderIds(
            Array.isArray(res.data.eligibleOrderIds) ? res.data.eligibleOrderIds : []
          );
        } else {
          setFetchedReviews([]);
          setCanSubmitReview(false);
          setEligibleOrderIds([]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFetchedReviews([]);
          setCanSubmitReview(false);
          setEligibleOrderIds([]);
        }
      })
      .finally(() => {
        if (!cancelled) setReviewsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [listing.id]);

  // Universal Category-Aware Multi-Variation configuration
  const categoryVariantState = useMemo(() => {
    if (!isMultiVariation) return null;
    return resolveCategoryVariantSelection(
      listing,
      effectiveVariations,
      variantSelection,
      variantNotice
    );
  }, [isMultiVariation, listing, effectiveVariations, variantSelection, variantNotice]);

  // Single-unit / Single-configuration (no variations)
  const singleUnitConfig = useMemo(() => {
    if (isMultiVariation) return null;
    return buildGenuineUnitOption(listing, undefined);
  }, [isMultiVariation, listing]);

  const activeVariationMatch: ProductVariation | undefined =
    categoryVariantState?.matchedVariation;

  const activeMatchedUnit = categoryVariantState?.matchedUnit;

  const availableUnits = useMemo(
    () => deviceUnits.filter((u) => u.unitStatus === 'available'),
    [deviceUnits]
  );

  const matchingUnitsForConfig = useMemo(() => {
    if (availableUnits.length === 0) return [];
    if (!isMultiVariation || !activeVariationMatch) return availableUnits;
    const byConfigKey = availableUnits.filter(
      (u) => u.configurationKey === activeVariationMatch.id
    );
    if (byConfigKey.length > 0) return byConfigKey;
    const byAttrs = availableUnits.filter((u) => {
      const storageMatch =
        !activeVariationMatch.storage ||
        !u.storage ||
        u.storage.toLowerCase() === activeVariationMatch.storage.toLowerCase();
      const colorMatch =
        !activeVariationMatch.color ||
        !u.color ||
        u.color.toLowerCase() === activeVariationMatch.color.toLowerCase();
      const gradeMatch =
        !activeVariationMatch.grade ||
        !u.cosmeticGrade ||
        u.cosmeticGrade.toLowerCase() === activeVariationMatch.grade.toLowerCase();
      return storageMatch && colorMatch && gradeMatch;
    });
    return byAttrs.length > 0 ? byAttrs : availableUnits;
  }, [availableUnits, isMultiVariation, activeVariationMatch]);

  const activeUnit: PublicDeviceUnitDto | null = useMemo(() => {
    if (availableUnits.length === 0) return null;
    if (selectedUnitId) {
      const exact = matchingUnitsForConfig.find((u) => u.id === selectedUnitId);
      if (exact) return exact;
      const anywhere = availableUnits.find((u) => u.id === selectedUnitId);
      if (anywhere && !isMultiVariation) return anywhere;
    }
    return matchingUnitsForConfig[0] || availableUnits[0] || null;
  }, [availableUnits, matchingUnitsForConfig, selectedUnitId, isMultiVariation]);

  // Unified active configuration facts
  const activeColorName = categoryVariantState
    ? categoryVariantState.selection.color ||
      activeVariationMatch?.color ||
      activeUnit?.color ||
      listing.color
    : activeUnit?.color || singleUnitConfig?.color || listing.color;

  const activeStorage = categoryVariantState
    ? categoryVariantState.selection.storage ||
      activeVariationMatch?.storage ||
      activeUnit?.storage ||
      listing.storage ||
      listing.storageCapacity ||
      'Standard'
    : activeUnit?.storage || singleUnitConfig?.storage || listing.storage || listing.storageCapacity || 'Standard';

  const activeGradeKey: ConfiguratorGradeKey = categoryVariantState
    ? categoryVariantState.selection.grade ||
      activeMatchedUnit?.grade ||
      (activeUnit?.cosmeticGrade as ConfiguratorGradeKey) ||
      (listing.cosmeticGrade as ConfiguratorGradeKey) ||
      'Grade B'
    : (activeUnit?.cosmeticGrade as ConfiguratorGradeKey) || singleUnitConfig?.grade || 'Grade B';

  const activeStock = categoryVariantState
    ? activeVariationMatch
      ? Math.max(getVariationAvailableStock(activeVariationMatch), matchingUnitsForConfig.length)
      : 0
    : singleUnitConfig
    ? Math.max(availableUnits.length, Math.max(0, singleUnitConfig.stock - (listing.reservedQuantity ?? 0)))
    : availableUnits.length;

  const isSelectionIncomplete = Boolean(
    isMultiVariation && categoryVariantState && !categoryVariantState.isSelectionComplete
  );

  const canPurchaseSelection = categoryVariantState
    ? categoryVariantState.isPurchaseAllowed || (activeUnit !== null && activeStock > 0)
    : listing.status === 'Active' && activeStock > 0;

  const activeDevicePrice = activeUnit?.unitPriceNaira
    ? activeUnit.unitPriceNaira
    : categoryVariantState
    ? activeMatchedUnit?.price ?? listing.price
    : singleUnitConfig?.price ?? listing.price;

  const rawOriginalPrice = categoryVariantState
    ? activeMatchedUnit?.originalPrice ?? listing.originalPrice ?? listing.originalEstimatedPrice
    : singleUnitConfig?.originalPrice ?? listing.originalPrice ?? listing.originalEstimatedPrice;
  const activeRetailPrice =
    typeof rawOriginalPrice === 'number' &&
    Number.isFinite(rawOriginalPrice) &&
    rawOriginalPrice > activeDevicePrice
      ? Math.round(rawOriginalPrice)
      : 0;

  const activeBatteryHealth =
    typeof activeUnit?.batteryHealth === 'number' && activeUnit.batteryHealth > 0
      ? activeUnit.batteryHealth
      : categoryVariantState
      ? activeMatchedUnit?.batteryHealth ?? listing.batteryHealth ?? 0
      : singleUnitConfig?.batteryHealth ?? 0;

  const activeBatteryCycleStatus =
    activeUnit?.batteryCycleCountStatus ?? listing.batteryCycleCountStatus;

  const rawBatteryCycles =
    activeUnit?.batteryCycleCount ??
    activeVariationMatch?.batteryCycles ??
    listing.batteryCycleCount ??
    (listing.conditionReport as { batteryCycleCount?: number } | undefined)?.batteryCycleCount;

  const activeBatteryCycles =
    activeBatteryCycleStatus === 'not_available' ||
    activeBatteryCycleStatus === 'not_disclosed'
      ? undefined
      : typeof rawBatteryCycles === 'number' &&
          Number.isFinite(rawBatteryCycles) &&
          rawBatteryCycles >= 0
        ? Math.round(rawBatteryCycles)
        : undefined;

  const batteryCycleDisplay =
    typeof activeBatteryCycles === 'number'
      ? `${activeBatteryCycles} CC`
      : activeBatteryCycleStatus === 'not_available'
        ? 'Cycle count not available'
        : 'Cycle count not disclosed';

  const activeBatteryCycleSource =
    activeUnit?.batteryCycleCountSource ?? listing.batteryCycleCountSource;

  const activeShutterCount =
    activeUnit?.cameraShutterCount ?? listing.cameraShutterCount ?? null;

  const resolvedRegionalVersion = useMemo(
    () =>
      resolveDeviceRegionalVersion({
        brand: listing.brand,
        model: listing.model,
        hardwareModelNumber: activeUnit?.hardwareModelNumber ?? listing.hardwareModelNumber,
        applePartNumber: activeUnit?.applePartNumber ?? listing.applePartNumber,
        explicitRegionalLabel: activeUnit?.regionalVersionLabel ?? listing.regionalVersionLabel,
      }),
    [
      listing.brand,
      listing.model,
      listing.hardwareModelNumber,
      listing.applePartNumber,
      listing.regionalVersionLabel,
      activeUnit?.hardwareModelNumber,
      activeUnit?.applePartNumber,
      activeUnit?.regionalVersionLabel,
    ]
  );

  const showRegionalBadge =
    listing.category === 'phones' ||
    listing.category === 'tablets' ||
    resolvedRegionalVersion.isConfirmed;

  const isPreorderListing =
    (listing as { availabilityType?: string }).availabilityType === 'preorder';
  const preorderMeta = useMemo(
    () =>
      ((listing as { preorderMeta?: Record<string, any>; preorderMetaJson?: Record<string, any> })
        .preorderMeta ||
        (listing as { preorderMetaJson?: Record<string, any> }).preorderMetaJson ||
        {}) as Record<string, any>,
    [listing]
  );
  const preorderSourcingStatus = String(
    preorderMeta?.sourcingStatus || 'not_yet_ordered'
  ) as PreorderSourcingStatus;
  const isPreorderNotYetInspected =
    isPreorderListing && preorderSourcingStatus !== 'arrived_vendor_warehouse';

  const rawScreenOriginality =
    activeUnit?.screenOriginality ||
    (categoryVariantState
      ? activeMatchedUnit?.screenOriginality ||
        (isPreorderNotYetInspected ? 'Pending post-sourcing QC' : 'Original, verified')
      : singleUnitConfig?.screenOriginality ||
        (isPreorderNotYetInspected ? 'Pending post-sourcing QC' : 'Original, verified'));

  const activeScreenOriginality =
    isPreorderNotYetInspected && /original,\s*verified/i.test(rawScreenOriginality)
      ? 'Pending post-sourcing QC'
      : rawScreenOriginality;

  const rawFaceIdStatus =
    activeUnit?.biometricStatus ||
    (categoryVariantState
      ? activeMatchedUnit?.faceIdStatus || 'Working'
      : singleUnitConfig?.faceIdStatus || 'Working');
  const activeFaceIdStatus: 'Working' | 'Not working' = String(rawFaceIdStatus)
    .toLowerCase()
    .includes('not working')
    ? 'Not working'
    : 'Working';

  const activeCosmeticNotes =
    [activeUnit?.defectNotes, activeUnit?.unitNotes].filter(Boolean).join(' · ') ||
    (categoryVariantState
      ? activeMatchedUnit?.cosmeticNotes || listing.cosmeticDescription
      : singleUnitConfig?.cosmeticNotes || listing.cosmeticDescription);

  const activeTitle = listing.title;

  const activeSelectionSummaryLabel = useMemo(() => {
    const unitSuffix = activeUnit
      ? ` · Unit ${activeUnit.unitCode} (${activeUnit.imeiMasked})`
      : '';
    if (categoryVariantState) {
      const attrs = formatVariationAttributesSummary(
        activeVariationMatch
          ? { ...activeVariationMatch, category: listing.category }
          : { ...categoryVariantState.selection, category: listing.category },
        listing.category
      );
      return `${attrs ? `${listing.title} · ${attrs}` : listing.title}${unitSuffix}`;
    }
    return `${listing.title} · ${activeStorage} · ${activeColorName} · ${formatCustomerConditionLabel(activeGradeKey)}${unitSuffix}`;
  }, [
    categoryVariantState,
    activeVariationMatch,
    listing,
    activeColorName,
    activeStorage,
    activeGradeKey,
    activeUnit,
  ]);

  const galleryResolution = categoryVariantState?.gallery;

  const galleryImages = useMemo(() => {
    const baseImgs = galleryResolution?.images?.length
      ? galleryResolution.images
      : listing.images;
    const unitImgs = activeUnit?.unitPhotos?.filter(Boolean) || [];
    const combined = Array.from(new Set([...unitImgs, ...baseImgs].filter(Boolean)));
    return combined.length > 0 ? combined : [''];
  }, [galleryResolution, listing.images, activeUnit]);

  const safeImageIndex = Math.min(selectedImageIndex, Math.max(0, galleryImages.length - 1));

  // Prioritize actual device photos first if present
  const orderedGalleryIndices = useMemo(() => {
    const actual: number[] = [];
    const rep: number[] = [];
    galleryImages.forEach((src, i) => {
      const isActual =
        Boolean(src) &&
        (src.startsWith('data:') ||
          src.includes('/api/files/') ||
          src.includes('actual') ||
          src.includes('/assets/aistudio/'));
      if (isActual) actual.push(i);
      else rep.push(i);
    });
    return [...actual, ...rep];
  }, [galleryImages]);

  const activeGallerySrc =
    galleryImages[orderedGalleryIndices[safeImageIndex] ?? safeImageIndex] || galleryImages[0] || '';

  const photoEvidenceLabel = useMemo(() => {
    const isActual =
      Boolean(activeGallerySrc) &&
      (activeGallerySrc.startsWith('data:') ||
        activeGallerySrc.includes('/api/files/') ||
        activeGallerySrc.includes('actual') ||
        activeGallerySrc.includes('/assets/aistudio/'));
    return isActual ? 'Actual Unit Photo' : 'Representative Model Photo';
  }, [activeGallerySrc]);

  const modelRatingDisplay =
    typeof listing.modelRating === 'number' && listing.modelRating > 0
      ? listing.modelRating
      : null;
  const modelReviewCountDisplay =
    typeof listing.modelReviewCount === 'number' && listing.modelReviewCount > 0
      ? listing.modelReviewCount
      : null;

  const liveTotalPrice = calculateConfiguredTotal(activeDevicePrice, selectedAccessories);

  const combinedDisclosedIssues = useMemo(() => {
    const rawIssues = categoryVariantState
      ? activeMatchedUnit?.disclosedIssues || []
      : singleUnitConfig?.disclosedIssues || [];

    const list: { label: string; description: string }[] = [];
    const pushIssue = (label: string, description: string) => {
      if (!label) return;
      if (!list.some((x) => x.label.toLowerCase() === label.toLowerCase())) {
        list.push({ label, description });
      }
    };

    rawIssues.forEach((issue) => {
      const translated = toSimpleEnglish(issue.label);
      pushIssue(
        translated.label,
        sanitizeConditionText(issue.description || translated.explanation)
      );
    });
    if (activeUnit) {
      if (activeUnit.repairedMotherboard) {
        pushIssue(
          'Motherboard Repair Disclosed',
          'Vendor declared a previous motherboard repair on this specific physical unit.'
        );
      }
      if (activeUnit.replacedPartsList?.length > 0) {
        pushIssue(
          'Replaced Parts Disclosed',
          `Parts replaced on this unit: ${activeUnit.replacedPartsList.join(', ')}.`
        );
      }
      for (const f of activeUnit.disclosedFaults || []) {
        const translated = toSimpleEnglish(f);
        pushIssue(translated.label, activeUnit.defectNotes || translated.explanation);
      }
      if (activeUnit.hasDefects && activeUnit.defectNotes && (activeUnit.disclosedFaults || []).length === 0) {
        pushIssue('Disclosed Unit Defect', sanitizeConditionText(activeUnit.defectNotes));
      }
    }
    if (listing.isWifiOnly) {
      const wifiTranslated = toSimpleEnglish('Wi-Fi Only');
      pushIssue(wifiTranslated.label, wifiTranslated.explanation);
    }
    return list;
  }, [
    categoryVariantState,
    activeMatchedUnit,
    singleUnitConfig,
    listing.isWifiOnly,
    activeUnit,
  ]);

  // Genuine Free Gift ONLY when eligible on the listing (never fabricated)
  const genuineFreeGift = useMemo(() => {
    if (listing.freeGift?.eligible && listing.freeGift.title) {
      return {
        ...listing.freeGift,
        image: FLAGSHIP_SETUP_ACCESSORIES.screenProtectorGift.image,
      };
    }
    return null;
  }, [listing.freeGift]);

  const packageContents = useMemo(
    () =>
      resolveListingPackageContents({
        title: listing.title,
        promoBadge: listing.promoBadge,
        bundleItems: listing.bundleItems,
        accessoriesIncluded: listing.accessoriesIncluded,
        structuredDescription: listing.structuredDescription,
        freeGift: genuineFreeGift || undefined,
      }),
    [
      listing.title,
      listing.promoBadge,
      listing.bundleItems,
      listing.accessoriesIncluded,
      listing.structuredDescription,
      genuineFreeGift,
    ]
  );

  // Consolidated, deduplicated Optional Accessories (same-vendor toggleable + cross-vendor add-separately)
  const consolidatedAccessoryOptions = useMemo(() => {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const sameVendorList: Array<{
      accessory: AccessoryItem;
      matchReason: string;
      stockQuantity: number;
    }> = [];
    const crossVendorList: Array<{
      candidate: CompatibleAccessoryCandidateDto;
    }> = [];

    // 1. Compatible engine accessories (already sorted same-vendor first)
    for (const cand of compatibleAccessories) {
      if (cand.listing.id === listing.id) continue;
      const id = cand.listing.id;
      const normName = cand.listing.title.trim().toLowerCase();
      if (seenIds.has(id) || seenNames.has(normName)) continue;
      if (cand.availableStock <= 0) continue;
      seenIds.add(id);
      seenNames.add(normName);

      if (cand.sameVendor) {
        sameVendorList.push({
          accessory: {
            id: cand.listing.id,
            name: cand.listing.title,
            price: cand.listing.price,
            description: cand.matchReason,
            image: cand.listing.images[0] || '',
            category: 'adapter',
            vendorId: cand.listing.sellerId,
            vendorName: cand.vendorName,
            stockQuantity: cand.availableStock,
            inStock: cand.availableStock > 0,
          },
          matchReason: cand.matchReason,
          stockQuantity: cand.availableStock,
        });
      } else {
        crossVendorList.push({ candidate: cand });
      }
    }

    // 2. Listing's own same-vendor setup accessories (avoid duplicates with compatible engine)
    const listingAddons = listing.availableAccessories || [];
    for (const acc of listingAddons) {
      if (!acc || acc.price <= 0) continue;
      if (acc.inStock === false || (acc.stockQuantity !== undefined && acc.stockQuantity <= 0)) {
        continue;
      }
      if (acc.vendorId && acc.vendorId !== listing.sellerId) continue;
      const normName = acc.name.trim().toLowerCase();
      if (seenIds.has(acc.id) || seenNames.has(normName)) continue;
      seenIds.add(acc.id);
      seenNames.add(normName);
      sameVendorList.push({
        accessory: { ...acc, vendorId: acc.vendorId || listing.sellerId },
        matchReason: `Ships together from ${listing.sellerName}`,
        stockQuantity: acc.stockQuantity ?? 5,
      });
    }

    return {
      sameVendor: sameVendorList.slice(0, 3),
      crossVendor: crossVendorList.slice(0, 2),
    };
  }, [compatibleAccessories, listing]);

  const configuredVariation: ProductVariation | undefined = useMemo(() => {
    if (isMultiVariation && activeVariationMatch) {
      return {
        ...activeVariationMatch,
        images: galleryImages,
      };
    }
    // Single-configuration listing: do not emit a synthetic variation
    return undefined;
  }, [galleryImages, isMultiVariation, activeVariationMatch]);

  const configuredListingForCart: DeviceListing = useMemo(
    () => ({
      ...listing,
      title: activeTitle,
      storage: activeStorage,
      color: activeColorName,
      price: activeDevicePrice,
      cosmeticGrade: activeGradeKey,
      batteryHealth: activeBatteryHealth || listing.batteryHealth,
      disclosedFaults: combinedDisclosedIssues.map((i) => i.label),
      disclosedFaultsList: combinedDisclosedIssues,
      images: galleryImages,
      freeGift: genuineFreeGift
        ? {
            title: genuineFreeGift.title,
            description: genuineFreeGift.description,
            value: genuineFreeGift.value,
            eligible: true,
          }
        : undefined,
    }),
    [
      listing,
      activeTitle,
      activeStorage,
      activeColorName,
      activeDevicePrice,
      activeGradeKey,
      activeBatteryHealth,
      combinedDisclosedIssues,
      galleryImages,
      genuineFreeGift,
    ]
  );

  const isPhone = listing.category === 'phones';
  const isLaptop = listing.category === 'laptops';
  const phoneReport = isPhone ? (listing.conditionReport as PhoneConditionReport) : null;

  const conditionInput = useMemo(
    () => ({
      listing,
      variation: activeVariationMatch || configuredVariation,
      faceIdOverride: activeFaceIdStatus,
      batteryHealthOverride: activeBatteryHealth || undefined,
      screenOriginalityOverride: activeScreenOriginality,
      gradeOverride: activeGradeKey,
      disclosedLabelsOverride: combinedDisclosedIssues.map(
        (i) => `${i.label} ${i.description}`
      ),
    }),
    [
      listing,
      activeVariationMatch,
      configuredVariation,
      activeFaceIdStatus,
      activeBatteryHealth,
      activeScreenOriginality,
      activeGradeKey,
      combinedDisclosedIssues,
    ]
  );

  const mappedGrade = useMemo(() => mapCosmeticGrade(activeGradeKey), [activeGradeKey]);
  const effectiveFunctionalStatus = useMemo(
    () => getEffectiveFunctionalStatus(conditionInput),
    [conditionInput]
  );
  const worksLikeNewAllowed = useMemo(
    () => qualifiesForWorksLikeNew(conditionInput),
    [conditionInput]
  );
  const conditionStatement = useMemo(
    () => buildConditionStatement(conditionInput),
    [conditionInput]
  );
  const checklistRows = useMemo(
    () => buildFunctionalityChecklistRows(conditionInput),
    [conditionInput]
  );
  const groupedHardwareChecks = useMemo(
    () => buildGroupedHardwareChecks(conditionInput),
    [conditionInput]
  );
  const simRestriction = useMemo(
    () => getSimRestrictionDetails(listing, activeVariationMatch || configuredVariation),
    [listing, activeVariationMatch, configuredVariation]
  );
  const batteryReplaced = useMemo(
    () => hasReplacedBattery(listing, activeVariationMatch || configuredVariation),
    [listing, activeVariationMatch, configuredVariation]
  );
  const screenReplaced = useMemo(
    () =>
      hasReplacedScreen(
        listing,
        activeVariationMatch || configuredVariation,
        activeScreenOriginality
      ),
    [listing, activeVariationMatch, configuredVariation, activeScreenOriginality]
  );
  const verificationLayers = useMemo(
    () => buildVerificationLayers(listing, sellerVendor),
    [listing, sellerVendor]
  );

  const reviews = useMemo(() => {
    const merged = [...fetchedReviews, ...(reviewsProp || [])];
    const seen = new Set<string>();
    return merged.filter((r) => {
      if (r.listingId !== listing.id) return false;
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  }, [fetchedReviews, reviewsProp, listing.id]);

  const reviewStats = useMemo(() => {
    if (reviews.length === 0) {
      return {
        avgRating: 0,
        counts: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: 0, pct: 0 })),
      };
    }
    const total = reviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0);
    const avgRating = total / reviews.length;
    const counts = [5, 4, 3, 2, 1].map((stars) => {
      const count = reviews.filter((r) => Math.round(Number(r.rating) || 5) === stars).length;
      const pct = Math.round((count / reviews.length) * 100);
      return { stars, count, pct };
    });
    return { avgRating, counts };
  }, [reviews]);

  const resolvedSpecs = useMemo(
    () =>
      mergeDeviceSpecifications(listing, {
        storage: activeStorage,
        color: activeColorName,
        model: listing.model,
        chipset: activeVariationMatch?.processor || listing.processor,
        screenSize: activeVariationMatch?.screenSize || listing.screenSize,
        ram: activeVariationMatch?.ram || categoryVariantState?.selection.ram || listing.ram,
        simStatus: activeVariationMatch?.simStatus || listing.simStatus,
        connectivity:
          activeVariationMatch?.connectivity ||
          categoryVariantState?.selection.connectivity ||
          listing.connectivity,
        caseSize:
          activeVariationMatch?.caseSize ||
          categoryVariantState?.selection.caseSize ||
          listing.caseSize,
        edition:
          activeVariationMatch?.edition ||
          categoryVariantState?.selection.edition ||
          listing.edition,
      }),
    [
      listing,
      activeStorage,
      activeColorName,
      activeVariationMatch,
      categoryVariantState?.selection,
    ]
  );

  const specTableRows = useMemo(() => {
    const rows: Array<{ label: string; value: string }> = [
      { label: 'Model', value: resolvedSpecs.model },
      { label: 'Brand', value: resolvedSpecs.brand },
      { label: 'Series', value: resolvedSpecs.series },
      { label: 'Screen Size', value: resolvedSpecs.screenSize },
      { label: 'Screen Type', value: resolvedSpecs.screenType },
      { label: 'Storage Size', value: resolvedSpecs.storageSize },
      { label: 'Operating System / Chip', value: resolvedSpecs.operatingSystemChip },
      { label: 'Color', value: resolvedSpecs.color },
    ];
    if (resolvedSpecs.releaseDate && resolvedSpecs.releaseDate.trim() !== '') {
      rows.push({ label: 'Release Date', value: resolvedSpecs.releaseDate });
    }
    rows.push(
      { label: 'Connectivity / 5G', value: resolvedSpecs.connectivity },
      { label: 'Weight', value: resolvedSpecs.weight }
    );
    if (showRegionalBadge) {
      rows.push({
        label: 'Phone Region',
        value: resolvedRegionalVersion.isConfirmed ? resolvedRegionalVersion.label : 'Not confirmed',
      });
    }
    const hwModel = activeUnit?.hardwareModelNumber ?? listing.hardwareModelNumber;
    const applePart = activeUnit?.applePartNumber ?? listing.applePartNumber;
    const combinedModelNumber =
      hwModel && applePart && !hwModel.includes(applePart)
        ? `${hwModel} (${applePart})`
        : applePart || hwModel;
    if (combinedModelNumber) {
      rows.push({ label: 'Model Number', value: combinedModelNumber });
    }
    if (
      listing.category === 'phones' ||
      listing.category === 'laptops' ||
      listing.category === 'tablets' ||
      listing.category === 'smartwatches'
    ) {
      rows.push({
        label: 'Battery Cycle Count (CC)',
        value: batteryCycleDisplay,
      });
    }
    if (listing.category === 'cameras') {
      rows.push({
        label: 'Camera Shutter Count',
        value:
          typeof activeShutterCount === 'number'
            ? `${activeShutterCount.toLocaleString()} actuations`
            : 'Not disclosed',
      });
    }
    if (resolvedSpecs.ram) {
      rows.push({ label: 'RAM / Memory', value: resolvedSpecs.ram });
    }
    if (listing.imeiOrSerial && (listing.imeiOrSerial.includes('*') || listing.id === 'ur-demo-iphone-16')) {
      const rawImei = String(listing.imeiOrSerial).trim();
      const masked = rawImei.includes('*')
        ? rawImei
        : rawImei.length > 4
          ? `${'*'.repeat(Math.max(4, rawImei.length - 4))}${rawImei.slice(-4)}`
          : rawImei;
      rows.push({ label: 'Masked IMEI', value: masked });
    }
    const seenLabels = new Set(rows.map((r) => r.label.toLowerCase()));
    if (activeUnit?.subcategorySpecsJson && typeof activeUnit.subcategorySpecsJson === 'object') {
      for (const [k, v] of Object.entries(activeUnit.subcategorySpecsJson)) {
        const cleanVal = String(v ?? '').trim();
        if (cleanVal && !seenLabels.has(k.toLowerCase())) {
          rows.push({ label: k, value: cleanVal });
          seenLabels.add(k.toLowerCase());
        }
      }
    }
    for (const ex of resolvedSpecs.extras) {
      if (ex.value && String(ex.value).trim() && !seenLabels.has(ex.label.toLowerCase())) {
        rows.push({ label: ex.label, value: ex.value });
        seenLabels.add(ex.label.toLowerCase());
      }
    }
    return rows.filter((r) => Boolean(r.value && String(r.value).trim() !== ''));
  }, [
    resolvedSpecs,
    showRegionalBadge,
    resolvedRegionalVersion.label,
    activeUnit?.hardwareModelNumber,
    activeUnit?.applePartNumber,
    listing.hardwareModelNumber,
    listing.applePartNumber,
    listing.category,
    batteryCycleDisplay,
    activeBatteryCycleSource,
    activeShutterCount,
  ]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitReview || eligibleOrderIds.length === 0) {
      setReviewError('Only verified buyers who have received this item can submit a review.');
      return;
    }
    const trimmedComment = reviewComment.trim();
    if (trimmedComment.length < 4) {
      setReviewError('Please enter a short review before submitting.');
      return;
    }
    setReviewError(null);
    setReviewSubmitting(true);
    const targetOrderId = eligibleOrderIds[0];
    try {
      const res = await submitListingReviewApi(listing.id, {
        orderId: targetOrderId,
        rating: reviewRating,
        comment: trimmedComment,
      });
      if (!res.ok || !res.data?.review) {
        setReviewError(res.error || 'Unable to submit review right now.');
        return;
      }
      const created = res.data.review;
      setFetchedReviews((prev) => [created, ...prev]);
      const remainingEligible = eligibleOrderIds.filter((id) => id !== targetOrderId);
      setEligibleOrderIds(remainingEligible);
      setCanSubmitReview(remainingEligible.length > 0);
      if (onSubmitReview) {
        onSubmitReview(created);
      }
      setReviewComment('');
      setReviewRating(5);
      setReviewSubmittedToast(true);
      setTimeout(() => setReviewSubmittedToast(false), 3000);
    } finally {
      setReviewSubmitting(false);
    }
  };

  const toggleSameVendorAccessory = (acc: AccessoryItem) => {
    setSelectedAccessories((prev) =>
      prev.some((a) => a.id === acc.id)
        ? prev.filter((a) => a.id !== acc.id)
        : [...prev, acc]
    );
  };

  const handleCopyShare = () => {
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleSelectAxisOption = (axisKey: VariantAxisKey, value: string) => {
    if (!isMultiVariation) return;
    const next = applyVariantAxisSelection(
      listing,
      effectiveVariations,
      variantSelection,
      axisKey,
      value
    );
    setVariantSelection(next.selection);
    setVariantNotice(next.notice);
    if (axisKey === 'color') {
      setSelectedImageIndex(0);
    }
  };

  const handleGalleryPrev = () => {
    setSelectedImageIndex((prev) => (prev <= 0 ? galleryImages.length - 1 : prev - 1));
  };

  const handleGalleryNext = () => {
    setSelectedImageIndex((prev) => (prev >= galleryImages.length - 1 ? 0 : prev + 1));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const diff = touchStartXRef.current - endX;
    if (Math.abs(diff) > 36) {
      if (diff > 0) handleGalleryNext();
      else handleGalleryPrev();
    }
    touchStartXRef.current = null;
  };

  const handleSelectPhysicalUnit = (unit: PublicDeviceUnitDto) => {
    setSelectedUnitId(unit.id);
    setSelectedImageIndex(0);
    if (isMultiVariation) {
      const matchVar =
        effectiveVariations.find((v) => v.id === unit.configurationKey) ||
        effectiveVariations.find(
          (v) =>
            (!unit.storage || (v.storage || '').toLowerCase() === unit.storage.toLowerCase()) &&
            (!unit.color || (v.color || '').toLowerCase() === unit.color.toLowerCase()) &&
            (!unit.cosmeticGrade || (v.grade || v.cosmeticGrade || '').toLowerCase() === unit.cosmeticGrade.toLowerCase())
        );
      if (matchVar) {
        const axes = getActiveVariantAxes(listing, effectiveVariations);
        const nextSel: VariantSelectionState = { variationId: matchVar.id };
        for (const ax of axes) {
          const val = getVariationAxisValue(matchVar, ax.key, listing.category);
          if (val) (nextSel as Record<string, string | undefined>)[ax.key] = val;
        }
        setVariantSelection(nextSel);
        setVariantNotice(undefined);
      }
    }
  };

  const handleAddToCartAction = () => {
    if (!canPurchaseSelection) return;
    if (isEditingThisCartItem && editingCartItem?.id && onSaveEditedCartItem) {
      onSaveEditedCartItem(
        editingCartItem.id,
        configuredListingForCart,
        selectedAccessories,
        configuredVariation,
        activeUnit?.id
      );
      setJustAddedToast(true);
      setTimeout(() => setJustAddedToast(false), 2000);
      return;
    }
    onAddToCart(
      configuredListingForCart,
      selectedAccessories,
      configuredVariation,
      activeUnit?.id
    );
    setJustAddedToast(true);
    setTimeout(() => setJustAddedToast(false), 2000);
  };

  const repairSummaryText = useMemo(() => {
    if (listing.repairHistory && listing.repairHistory.length > 0) {
      return listing.repairHistory
        .map((r) => `${r.component} (${r.status}${r.notes ? `: ${r.notes}` : ''})`)
        .join('; ');
    }
    if (screenReplaced || batteryReplaced) {
      const parts: string[] = [];
      if (screenReplaced) parts.push('Screen replaced (tested)');
      if (batteryReplaced) parts.push('Battery replaced');
      return parts.join(' · ');
    }
    return phoneReport?.otherRepairsNotes || listing.structuredDescription?.previousRepairs || 'None reported';
  }, [listing.repairHistory, listing.structuredDescription?.previousRepairs, phoneReport?.otherRepairsNotes, screenReplaced, batteryReplaced]);

  const sanitizedOverview = useMemo(() => {
    if (!listing.structuredDescription?.overview) return '';
    return sanitizeVendorFreeText(
      sanitizeConditionText(listing.structuredDescription.overview),
      worksLikeNewAllowed
    ).cleaned;
  }, [listing.structuredDescription?.overview, worksLikeNewAllowed]);

  return (
    <div className="bg-[#FAF8F4] min-h-screen overflow-x-clip">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-[calc(9.5rem+env(safe-area-inset-bottom))] space-y-6 min-w-0">
        {/* Top Navigation Bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#24212B] hover:text-[#7E4EF2] min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Marketplace
          </button>

          <div className="flex items-center gap-2">
            {listing.id === 'ur-demo-iphone-16' && (
              <button
                type="button"
                data-testid="pdp-demo-reset-btn"
                onClick={() => {
                  const vars = getEffectiveListingVariations(listing);
                  setVariantSelection(vars.length > 0 ? getInitialVariantSelection(listing, vars) : {});
                  setVariantNotice(undefined);
                  setSelectedImageIndex(0);
                  setSelectedAccessories([]);
                  onResetDemo?.();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] text-xs font-semibold text-[#30102F] hover:bg-[#D0BCFC]/50 min-h-[44px]"
              >
                Reset Demo
              </button>
            )}
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EAE6F0] text-xs font-medium text-[#716B7B]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A981FF]" />
              Know Exactly What You’re Buying.
            </span>
            <button
              type="button"
              onClick={handleCopyShare}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-xs font-medium text-[#24212B] hover:border-[#A981FF] min-h-[44px]"
            >
              <Share2 className="w-3.5 h-3.5 text-[#A981FF]" />
              {copiedLink ? 'Link Copied' : 'Share'}
            </button>
          </div>
        </div>

        {listing.id === 'ur-demo-iphone-16' && (
          <div
            data-testid="pdp-iphone16-demo-banner"
            className="rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] px-4 py-2.5 text-xs text-[#30102F] flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              <strong>Interactive Pre-Owned Demo Listing</strong> · Explore 5 colours, 3 storage sizes, and 3 cosmetic grades (45 variants). Demo prices &amp; condition notes are illustrative seller descriptions, not UrPlug lab inspection.
            </span>
          </div>
        )}

        {/* Main Split Layout: Gallery (Left) + Primary Buying Flow (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
          {/* Mobile Top Header Summary: Immediate Device Identity, Naira Price & Promo Alongside Gallery */}
          <div
            data-testid="pdp-mobile-header-summary"
            className="lg:hidden bg-white rounded-2xl border border-[#EAE6F0] p-4 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#716B7B]">
              <button
                type="button"
                onClick={() => onViewVendorStorefront(listing.sellerId)}
                className="inline-flex items-center gap-1.5 font-semibold text-[#24212B]"
              >
                <VendorStore3DIcon className="w-5 h-5 shrink-0" />
                <span>{listing.sellerName}</span>
                {verificationLayers.vendorVerification.verified && (
                  <BadgeCheck className="w-3.5 h-3.5 text-[#238653]" aria-label="Verified Vendor" />
                )}
              </button>
              <span className="inline-flex items-center gap-1 font-medium text-[#24212B]">
                <Star className="w-3.5 h-3.5 fill-[#A981FF] text-[#A981FF]" />
                {resolvedSellerRating > 0
                  ? `${resolvedSellerRating.toFixed(1)} (${resolvedSellerSalesCount} sales)`
                  : `${resolvedSellerSalesCount} sales`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {isPreorderListing ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#30102F] border border-[#A981FF]/60 text-white font-semibold tracking-wide">
                  <Globe className="w-3 h-3 text-[#D0BCFC] shrink-0" aria-hidden="true" />
                  PRE-ORDER
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653] font-semibold tracking-wide">
                  <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  READY FOR DELIVERY
                </span>
              )}
            </div>

            <h1 className="text-lg font-semibold text-[#24212B] leading-snug">
              {activeTitle}
            </h1>
            {showRegionalBadge && (
              <div data-testid="pdp-regional-version-mobile" className="space-y-1">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#D0BCFC] text-[#30102F] text-[11px] font-semibold">
                  {resolvedRegionalVersion.isConfirmed ? resolvedRegionalVersion.label : 'Not confirmed'}
                </span>
                <p className="text-[11px] text-[#716B7B] leading-snug">
                  {REGIONAL_VERSION_EXPLANATION}
                  {resolvedRegionalVersion.simHardwareNote ? ` ${resolvedRegionalVersion.simHardwareNote}` : ''}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-semibold text-[#24212B] tabular-nums">
                  {formatNaira(liveTotalPrice)}
                </span>
                {activeRetailPrice > activeDevicePrice && (
                  <span className="text-xs text-[#716B7B] line-through tabular-nums">
                    {formatNaira(activeRetailPrice)}
                  </span>
                )}
                {activeRetailPrice > activeDevicePrice && (
                  <span className="px-2 py-0.5 rounded-md bg-[#24212B] text-white text-[10px] font-semibold">
                    Save {formatNaira(activeRetailPrice - activeDevicePrice)}
                  </span>
                )}
              </div>
              <span
                data-testid="pdp-mobile-stock-badge"
                className={`text-[11px] font-medium px-2 py-0.5 rounded-lg ${
                  activeStock > 0
                    ? isPreorderListing
                      ? 'text-[#30102F] bg-[#F5F0FF] border border-[#D0BCFC]'
                      : 'text-[#238653] bg-[#ECFDF5] border border-[#A7F3D0]'
                    : 'text-[#C53030] bg-[#FFF5F5] border border-[#FED7D7]'
                }`}
              >
                {activeStock > 0
                  ? isPreorderListing
                    ? `${activeStock} for pre-order`
                    : `${activeStock} ready`
                  : 'Sold out'}
              </span>
            </div>

            {isPreorderListing && (
              <div className="rounded-xl bg-[#F7F3FF] border border-[#D0BCFC] px-3 py-2 text-[11px] text-[#30102F] flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="font-medium">
                  Sourced: {preorderMeta?.sourcingCountry || preorderMeta?.sourcingRegion || 'International'}
                  {(preorderMeta?.estimatedDeliveryDaysMin ?? preorderMeta?.sourcingDaysMin) &&
                  (preorderMeta?.estimatedDeliveryDaysMax ?? preorderMeta?.sourcingDaysMax)
                    ? ` · Est. ${preorderMeta?.estimatedDeliveryDaysMin ?? preorderMeta?.sourcingDaysMin}–${preorderMeta?.estimatedDeliveryDaysMax ?? preorderMeta?.sourcingDaysMax}d (estimate)`
                    : ''}
                </span>
                <span className="text-[#5B37B7] font-semibold">
                  {PREORDER_SOURCING_STATUS_LABELS[preorderSourcingStatus] ||
                    preorderSourcingStatus.replace(/_/g, ' ')}
                </span>
              </div>
            )}

            {(matchedCampaign || listing.promoBadge) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#24212B] text-white font-semibold">
                  {matchedCampaign?.title || listing.promoBadge}
                </span>
                {matchedCampaign?.promoCode && (
                  <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#5B37B7] font-mono font-semibold">
                    Code: {matchedCampaign.promoCode}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* LEFT COLUMN: Clean Uncluttered Photo Gallery */}
          <div className="lg:col-span-6 lg:sticky lg:top-24 space-y-3 min-w-0">
            <div
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-white border border-[#EAE6F0] group"
            >
              <button
                type="button"
                onClick={() => setIsZoomOpen(true)}
                className="w-full h-full block focus:outline-none"
                aria-label={`Enlarge ${activeTitle} in ${activeColorName}`}
              >
                <SmartImage
                  key={activeGallerySrc}
                  src={activeGallerySrc}
                  alt={`${activeTitle} - ${activeColorName}`}
                  category={listing.category}
                  loading="eager"
                  className={`w-full h-full object-contain bg-white p-3 transition-transform duration-300 ${
                    activeGallerySrc.includes('view=camera')
                      ? 'scale-[1.75] origin-[36%_24%]'
                      : activeGallerySrc.includes('view=finish')
                      ? 'scale-[1.4] origin-[50%_62%]'
                      : 'scale-100'
                  }`}
                />
              </button>

              {/* Single Uncluttered Photo Evidence Indicator */}
              <div className="absolute top-3 right-3 pointer-events-none">
                <span
                  data-testid="pdp-photo-evidence-badge"
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border shadow-xs ${
                    photoEvidenceLabel === 'Actual Unit Photo'
                      ? 'bg-[#ECFDF5]/95 border-[#A7F3D0] text-[#238653]'
                      : 'bg-white/95 border-[#EAE6F0] text-[#4A4356]'
                  }`}
                >
                  {photoEvidenceLabel}
                </span>
              </div>

              {/* Prev / Next Gallery Arrows */}
              {galleryImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handleGalleryPrev}
                    aria-label="Previous photo"
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white border border-[#EAE6F0] text-[#24212B] flex items-center justify-center shadow-sm transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleGalleryNext}
                    aria-label="Next photo"
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 hover:bg-white border border-[#EAE6F0] text-[#24212B] flex items-center justify-center shadow-sm transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}

              {/* Pagination Dots */}
              {galleryImages.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Gallery photo indicators"
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/95 border border-[#EAE6F0] shadow-xs"
                >
                  {orderedGalleryIndices.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={safeImageIndex === idx}
                      aria-label={`View photo ${idx + 1}`}
                      onClick={() => setSelectedImageIndex(idx)}
                      className={`h-2 rounded-full transition-all ${
                        safeImageIndex === idx
                          ? 'w-5 bg-[#A981FF]'
                          : 'w-2 bg-[#D0BCFC] hover:bg-[#B796FE]'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Thumbnail Strip */}
            {galleryImages.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {orderedGalleryIndices.map((rawIdx, pos) => (
                  <button
                    key={`${activeColorName}-${rawIdx}`}
                    type="button"
                    onClick={() => setSelectedImageIndex(pos)}
                    aria-label={`Select gallery image ${pos + 1}`}
                    className={`w-20 h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all bg-white ${
                      safeImageIndex === pos
                        ? 'border-[#A981FF] ring-2 ring-[#D0BCFC]/50'
                        : 'border-[#EAE6F0] hover:border-[#D0BCFC]'
                    }`}
                  >
                    <SmartImage
                      src={galleryImages[rawIdx]}
                      alt={`${activeTitle} thumbnail ${pos + 1}`}
                      category={listing.category}
                      loading="eager"
                      className={`w-full h-full object-contain bg-white ${
                        galleryImages[rawIdx].includes('view=camera')
                          ? 'scale-[1.85] origin-[36%_24%]'
                          : galleryImages[rawIdx].includes('view=finish')
                          ? 'scale-[1.45] origin-[50%_62%]'
                          : ''
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Honest Photo Context Caption */}
            <p className="text-[11px] text-[#716B7B] px-1">
              {photoEvidenceLabel === 'Actual Unit Photo'
                ? 'Actual unit photos supplied by the vendor. Tap image to enlarge.'
                : 'Representative model photo shown. Cosmetic grade, battery health, and disclosures describe the listed device.'}
            </p>
            {galleryResolution &&
              !galleryResolution.hasDedicatedColorImages &&
              galleryResolution.fallbackReason && (
                <div
                  data-testid="pdp-color-gallery-fallback-notice"
                  className="px-3 py-2 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#24212B] flex items-start gap-2"
                >
                  <Info className="w-3.5 h-3.5 text-[#7E4EF2] shrink-0 mt-0.5" />
                  <span>{galleryResolution.fallbackReason}</span>
                </div>
              )}
          </div>

          {/* RIGHT COLUMN: Focused Product Information & Configuration Hierarchy */}
          <div className="lg:col-span-6 space-y-5 min-w-0">
            {/* 1. Product Header Card: Vendor, Rating, Title, Price, Stock */}
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-4">
              {/* Vendor & Rating Row (Desktop/Large — shown in mobile top card above gallery) */}
              <div className="hidden lg:block space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#716B7B]">
                  <button
                    type="button"
                    onClick={() => onViewVendorStorefront(listing.sellerId)}
                    className="inline-flex items-center gap-2 font-semibold text-[#24212B] hover:text-[#7E4EF2] transition-colors"
                  >
                    <VendorStore3DIcon className="w-6 h-6 shrink-0" />
                    <span>{listing.sellerName}</span>
                    {verificationLayers.vendorVerification.verified && (
                      <BadgeCheck className="w-3.5 h-3.5 text-[#238653]" aria-label="Verified Vendor" />
                    )}
                    <span className="text-[#716B7B] font-normal">
                      · {getShortStateLabel(getListingVendorState(listing))}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      data-testid="pdp-vendor-rating-summary"
                      className="inline-flex items-center gap-1 font-medium text-[#24212B]"
                    >
                      <Star className="w-3.5 h-3.5 fill-[#A981FF] text-[#A981FF]" />
                      <span>
                        {resolvedSellerRating > 0
                          ? `${resolvedSellerRating.toFixed(1)} (${resolvedSellerSalesCount} sales)`
                          : `${resolvedSellerSalesCount} sales`}
                      </span>
                    </span>
                    {modelRatingDisplay !== null ? (
                      <span
                        data-testid="pdp-model-rating"
                        className="inline-flex items-center gap-1 font-medium text-[#24212B]"
                      >
                        <Star className="w-3.5 h-3.5 fill-[#238653] text-[#238653]" />
                        <span>Model {modelRatingDisplay.toFixed(1)}</span>
                        {modelReviewCountDisplay !== null && (
                          <span className="text-[#716B7B] font-normal">
                            ({modelReviewCountDisplay})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span
                        data-testid="pdp-unit-reviews-status"
                        className="inline-flex items-center gap-1 font-medium text-[#4A4356]"
                      >
                        <Star className="w-3.5 h-3.5 text-[#A981FF]" />
                        <span>
                          {reviews.length > 0
                            ? `${reviews.length} Unit Review${reviews.length > 1 ? 's' : ''}`
                            : 'No unit reviews yet'}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Fulfilment Clarity + Device Name + Optional Promo Callout */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {isPreorderListing ? (
                      <span
                        data-testid="pdp-fulfilment-badge-preorder"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#30102F] border border-[#A981FF]/60 text-white font-semibold tracking-wide"
                      >
                        <Globe className="w-3.5 h-3.5 text-[#D0BCFC] shrink-0" aria-hidden="true" />
                        PRE-ORDER
                      </span>
                    ) : (
                      <span
                        data-testid="pdp-fulfilment-badge-ready"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653] font-semibold tracking-wide"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        READY FOR DELIVERY
                      </span>
                    )}
                    {(listing.promoBadge || matchedCampaign) && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#24212B] text-white font-semibold">
                        {matchedCampaign?.title || listing.promoBadge}
                      </span>
                    )}
                    {(listing.promoBadge || matchedCampaign) && activeRetailPrice > activeDevicePrice && (
                      <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#5B37B7] font-semibold tabular-nums">
                        Save {formatNaira(activeRetailPrice - activeDevicePrice)}
                      </span>
                    )}
                  </div>
                  <h1 className="text-xl sm:text-2xl font-semibold text-[#24212B] leading-snug">
                    {activeTitle}
                  </h1>
                  {showRegionalBadge && (
                    <div data-testid="pdp-regional-version-desktop" className="space-y-1 pt-0.5">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#D0BCFC] text-[#30102F] text-xs font-semibold">
                        {resolvedRegionalVersion.isConfirmed ? resolvedRegionalVersion.label : 'Not confirmed'}
                      </span>
                      <p className="text-[11px] text-[#716B7B] leading-snug">
                        {REGIONAL_VERSION_EXPLANATION}
                        {resolvedRegionalVersion.simHardwareNote ? ` ${resolvedRegionalVersion.simHardwareNote}` : ''}
                      </p>
                    </div>
                  )}
                </div>

                {/* Price, Retail Savings & Stock */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span
                      data-testid="pdp-live-price"
                      className="text-2xl sm:text-3xl font-semibold text-[#24212B] tabular-nums"
                    >
                      {formatNaira(liveTotalPrice)}
                    </span>
                    {activeRetailPrice > activeDevicePrice && (
                      <span className="text-sm text-[#716B7B] line-through tabular-nums">
                        {formatNaira(activeRetailPrice)}
                      </span>
                    )}
                    {!listing.promoBadge && !matchedCampaign && activeRetailPrice > activeDevicePrice && (
                      <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#5B37B7] text-[11px] font-semibold tabular-nums">
                        Save {formatNaira(activeRetailPrice - activeDevicePrice)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-xs font-medium px-2.5 py-1 rounded-lg ${
                        isSelectionIncomplete
                          ? 'text-[#5B37B7] bg-[#F5F0FF] border border-[#D0BCFC]'
                          : activeStock > 0
                          ? (listing as any).availabilityType === 'preorder'
                            ? 'text-[#30102F] bg-[#F5F0FF] border border-[#D0BCFC]'
                            : 'text-[#238653] bg-[#ECFDF5] border border-[#A7F3D0]'
                          : 'text-[#C53030] bg-[#FFF5F5] border border-[#FED7D7]'
                      }`}
                    >
                      {isSelectionIncomplete
                        ? 'Select options below'
                        : activeStock > 0
                        ? (listing as any).availabilityType === 'preorder'
                          ? `${activeStock} available for pre-order`
                          : `${activeStock} ready for dispatch`
                        : 'Sold out in this combination'}
                    </span>
                    {onToggleSave && (
                      <button
                        type="button"
                        onClick={() => onToggleSave(listing.id)}
                        data-testid="pdp-wishlist-toggle"
                        aria-pressed={isSaved}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors min-h-[38px] ${
                          isSaved
                            ? 'bg-[#F5F0FF] text-[#6B3FA0] border-[#D0BCFC]'
                            : 'bg-[#FAF8F4] text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${isSaved ? 'fill-[#A981FF] text-[#A981FF]' : ''}`}
                        />
                        {isSaved ? 'Saved' : 'Save'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Above-the-Fold Pre-order Sourcing & Delivery Summary */}
                {isPreorderListing && (
                  <div
                    data-testid="pdp-preorder-above-fold-summary"
                    className="rounded-2xl border border-[#A981FF]/60 bg-[#F7F3FF] p-3.5 sm:p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[#30102F]">
                        <Globe className="w-4 h-4 text-[#7E4EF2] shrink-0" aria-hidden="true" />
                        <span>Sourced After Checkout</span>
                        <span className="text-[#5B37B7]">
                          · {preorderMeta?.sourcingCountry || preorderMeta?.sourcingRegion || 'International'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPreorderPolicyModal(true)}
                        className="text-[11px] font-semibold text-[#5B37B7] hover:underline whitespace-nowrap"
                      >
                        Preorder Policy →
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-xl bg-white/90 border border-[#D0BCFC]/70 px-2.5 py-2">
                        <span className="text-[#716B7B] block">Sourcing Status</span>
                        <span className="font-semibold text-[#30102F]">
                          {PREORDER_SOURCING_STATUS_LABELS[preorderSourcingStatus] ||
                            preorderSourcingStatus.replace(/_/g, ' ')}
                        </span>
                      </div>

                      <div className="rounded-xl bg-white/90 border border-[#D0BCFC]/70 px-2.5 py-2">
                        <span className="text-[#716B7B] block">Estimated Delivery (Not Guaranteed)</span>
                        <span className="font-semibold text-[#30102F] inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#7E4EF2] shrink-0" aria-hidden="true" />
                          {(preorderMeta?.estimatedDeliveryDaysMin ?? preorderMeta?.sourcingDaysMin) &&
                          (preorderMeta?.estimatedDeliveryDaysMax ?? preorderMeta?.sourcingDaysMax)
                            ? `${preorderMeta?.estimatedDeliveryDaysMin ?? preorderMeta?.sourcingDaysMin}–${preorderMeta?.estimatedDeliveryDaysMax ?? preorderMeta?.sourcingDaysMax} business days (estimate)`
                            : 'Confirmed by vendor after checkout'}
                        </span>
                      </div>

                      <div className="rounded-xl bg-white/90 border border-[#D0BCFC]/70 px-2.5 py-2">
                        <span className="text-[#716B7B] block">Photo Type</span>
                        <span className="font-semibold text-[#30102F]">
                          {preorderMeta?.photoKind === 'actual_unit'
                            ? 'Actual Unit Photo'
                            : preorderMeta?.photoKind === 'supplier_reference'
                            ? 'Supplier Reference Image'
                            : 'Representative Model Photo'}
                        </span>
                      </div>

                      <div className="rounded-xl bg-white/90 border border-[#D0BCFC]/70 px-2.5 py-2">
                        <span className="text-[#716B7B] block">Expected Condition</span>
                        <span className="font-semibold text-[#30102F]">
                          {mappedGrade.label}
                          {isPreorderNotYetInspected ? ' (QC pending)' : ''}
                        </span>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#4A4356] leading-relaxed">
                      <strong>Delivery &amp; shipping:</strong> Upfront Nigeria delivery fee is calculated at checkout (capped where applicable).{' '}
                      {preorderMeta?.customsIncluded === true || preorderMeta?.shippingIncluded === true
                        ? 'Vendor notes international shipping/customs are included in the listed price.'
                        : 'Confirm international freight & customs terms with the vendor before checkout if not stated below.'}{' '}
                      Your 24-hour inspection window starts only after verified physical delivery in Nigeria.
                    </p>
                  </div>
                )}

                <DeliveryCheckerCard
                  vendorId={listing.sellerId}
                  listingId={listing.id}
                  productPriceNaira={listing.price}
                  fulfillmentType={isPreorderListing ? 'preorder' : 'ready_stock'}
                  sourcingCountry={preorderMeta?.sourcingCountry || preorderMeta?.sourcingRegion || null}
                  defaultDestinationState={listing.sellerState || 'Lagos State'}
                />
              </div>
            </div>

            {/* 2. Configuration Selection Card (Immediately After Gallery & Header: Colour -> Options -> Condition) */}
            <div
              data-testid="pdp-configuration-selector"
              className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5"
            >
              {/* MODE B: UNIVERSAL CATEGORY-AWARE MULTI-VARIATION CONFIGURATOR */}
              {isMultiVariation && categoryVariantState && (
                <>
                  {categoryVariantState.selectionNotice && (
                    <div
                      data-testid="pdp-variant-notice"
                      role="status"
                      className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#24212B] flex items-start gap-2"
                    >
                      <Info className="w-4 h-4 text-[#7E4EF2] shrink-0 mt-0.5" />
                      <span>{categoryVariantState.selectionNotice}</span>
                    </div>
                  )}

                  {categoryVariantState.axes.map((ax, axIdx) => {
                    const selectedDisplay =
                      ax.selectedValue
                        ? ax.key === 'grade'
                          ? formatCustomerConditionLabel(ax.selectedValue)
                          : ax.selectedValue
                        : 'Select an option';

                    if (ax.key === 'color') {
                      return (
                        <div
                          key={ax.key}
                          data-testid={`pdp-axis-${ax.key}`}
                          className={`space-y-2.5 ${axIdx > 0 ? 'pt-3 border-t border-[#EAE6F0]' : ''}`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#24212B]">
                              {ax.customerHeading}:{' '}
                              <span className="font-normal text-[#716B7B]">{selectedDisplay}</span>
                            </span>
                            {ax.options.length > 1 && (
                              <span className="text-[#716B7B]">
                                {ax.options.filter((o) => o.totalStockAnywhere > 0).length} available
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {ax.options.map((opt) => {
                              const isSelected =
                                ax.selectedValue?.toLowerCase() === opt.value.toLowerCase();
                              const soldOutEverywhere = opt.totalStockAnywhere <= 0;
                              const colorDisabled = !listing.allowSoldOutSelection && soldOutEverywhere;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={colorDisabled}
                                  aria-pressed={isSelected}
                                  data-testid={`pdp-color-swatch-${opt.value
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]+/g, '-')}`}
                                  onClick={() => handleSelectAxisOption(ax.key, opt.value)}
                                  className={`rounded-full px-3 py-2 flex items-center gap-2 text-xs font-medium min-h-[42px] transition-all ${
                                    isSelected
                                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#24212B]'
                                      : colorDisabled
                                      ? 'border border-[#EAE6F0] bg-[#FAF8F4] text-[#716B7B] opacity-55 cursor-not-allowed'
                                      : 'border border-[#EAE6F0] bg-white text-[#24212B] hover:border-[#B796FE]'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="w-4 h-4 rounded-full border border-black/15 shrink-0"
                                    style={{ backgroundColor: opt.hex || '#716B7B' }}
                                  />
                                  <span>{opt.displayLabel}</span>
                                  {soldOutEverywhere && (
                                    <span className="text-[10px] text-[#C53030]">(Sold out)</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    if (ax.key === 'grade') {
                      return (
                        <div
                          key={ax.key}
                          data-testid="pdp-axis-grade"
                          className={`space-y-2.5 ${axIdx > 0 ? 'pt-3 border-t border-[#EAE6F0]' : ''}`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <div>
                              <h2 className="text-sm font-semibold text-[#24212B]">
                                {ax.customerHeading}
                              </h2>
                              <p className="text-[11px] text-[#716B7B] mt-0.5">
                                Each configuration carries its own price, battery health, and stock.
                              </p>
                            </div>
                            <span className="text-[#716B7B] font-medium">{selectedDisplay}</span>
                          </div>
                          <div className="space-y-2">
                            {ax.options.map((opt) => {
                              const isSelected =
                                ax.selectedValue?.toLowerCase() === opt.value.toLowerCase();
                              const isSoldOut = !opt.existsInPriorSelection || opt.stockCount <= 0;
                              const gradeDisabled = listing.allowSoldOutSelection
                                ? !opt.existsInPriorSelection
                                : isSoldOut;
                              const unit = opt.unitOption;
                              const cycles = unit?.variation?.batteryCycles;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={gradeDisabled}
                                  aria-pressed={isSelected}
                                  data-testid={`pdp-grade-pill-${opt.value
                                    .replace(/\s+/g, '-')
                                    .toLowerCase()}`}
                                  onClick={() => handleSelectAxisOption('grade', opt.value)}
                                  className={`w-full p-3.5 rounded-xl text-left flex items-center justify-between gap-3 min-h-[58px] transition-all ${
                                    isSelected
                                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                                      : gradeDisabled
                                      ? 'border border-[#EAE6F0] bg-[#FAF8F4] opacity-55 cursor-not-allowed'
                                      : isSoldOut
                                      ? 'border border-[#FED7D7] bg-[#FFFDFD] hover:border-[#C53030]'
                                      : 'border border-[#EAE6F0] bg-white hover:border-[#B796FE]'
                                  }`}
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-[#24212B]">
                                        {opt.displayLabel}
                                      </span>
                                      {unit && unit.batteryHealth > 0 && (
                                        <span className="text-[11px] text-[#716B7B]">
                                          · {unit.batteryHealth}% battery
                                          {cycles ? ` · ${cycles} cycles` : ''}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-[#716B7B]">
                                      {unit
                                        ? unit.description.replace(/\s*\(?\bGrade\s+[ABCD]\b\)?/gi, '')
                                        : GRADE_COPY[opt.value as ConfiguratorGradeKey]?.appearanceDescription ||
                                          'Inspected pre-owned unit.'}
                                    </p>
                                  </div>
                                  <div className="text-right shrink-0">
                                    {!opt.existsInPriorSelection ? (
                                      <span className="inline-block px-2.5 py-1 rounded-lg bg-[#EAE6F0] text-[#716B7B] text-xs font-medium">
                                        Unavailable
                                      </span>
                                    ) : opt.stockCount <= 0 ? (
                                      <div className="space-y-0.5">
                                        {opt.minPrice && (
                                          <div className="text-xs font-semibold text-[#716B7B] line-through tabular-nums">
                                            {formatNaira(opt.minPrice)}
                                          </div>
                                        )}
                                        <span className="inline-block px-2.5 py-1 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] text-xs font-medium">
                                          Sold out
                                        </span>
                                      </div>
                                    ) : (
                                      <>
                                        <div className="text-sm font-semibold text-[#24212B] tabular-nums">
                                          {opt.minPrice ? formatNaira(opt.minPrice) : '—'}
                                        </div>
                                        <div className="text-[11px] text-[#716B7B] tabular-nums">
                                          {opt.stockCount} left
                                        </div>
                                      </>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={ax.key}
                        data-testid={`pdp-axis-${ax.key}`}
                        className={`space-y-2 ${axIdx > 0 ? 'pt-3 border-t border-[#EAE6F0]' : ''}`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#24212B]">
                            {ax.customerHeading}:{' '}
                            <span className="font-normal text-[#716B7B]">{selectedDisplay}</span>
                          </span>
                          {ax.options.length > 1 && (
                            <span className="text-[#716B7B]">
                              {ax.options.length} options
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {ax.options.map((opt) => {
                            const isSelected =
                              ax.selectedValue?.toLowerCase() === opt.value.toLowerCase();
                            const isUnavailableInPrior = !opt.existsInPriorSelection;
                            const isSoldOut = opt.existsInPriorSelection && opt.stockCount <= 0;
                            const disabled = listing.allowSoldOutSelection
                              ? isUnavailableInPrior
                              : isUnavailableInPrior || isSoldOut;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={disabled}
                                aria-pressed={isSelected}
                                data-testid={`pdp-option-${ax.key}-${opt.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9]+/g, '-')}`}
                                onClick={() => handleSelectAxisOption(ax.key, opt.value)}
                                className={`px-3.5 py-2.5 rounded-xl text-left min-h-[44px] transition-all ${
                                  isSelected
                                    ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#24212B]'
                                    : disabled
                                    ? 'border border-[#EAE6F0] bg-[#FAF8F4] text-[#716B7B] opacity-55 cursor-not-allowed'
                                    : 'border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#B796FE] text-[#24212B]'
                                }`}
                              >
                                <div className="text-xs font-semibold">{opt.displayLabel}</div>
                                <div className="text-[11px] text-[#716B7B] tabular-nums">
                                  {isUnavailableInPrior
                                    ? 'Unavailable'
                                    : isSoldOut
                                    ? 'Sold out'
                                    : opt.minPrice
                                    ? formatNaira(opt.minPrice)
                                    : `${opt.stockCount} left`}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {isSelectionIncomplete && categoryVariantState.missingAxes.length > 0 && (
                    <div
                      data-testid="pdp-incomplete-selection-prompt"
                      className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] font-medium"
                    >
                      Please select {categoryVariantState.missingAxes.map((a) => a.shortLabel).join(' & ')} to confirm price and availability before checkout.
                    </div>
                  )}

                  {!isSelectionIncomplete && activeStock <= 0 && (
                    <div
                      data-testid="pdp-sold-out-combination-notice"
                      role="status"
                      className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] font-medium flex items-start gap-2"
                    >
                      <AlertOctagon className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Sold out in this combination:</strong> {activeColorName} · {activeStorage} · {mappedGrade.label} currently has 0 units available. Select another colour, storage, or condition grade to continue to checkout.
                      </span>
                    </div>
                  )}
                </>
              )}

              {/* MODE C: SINGLE-UNIT / FIXED CONFIGURATION (No Fabricated Upgrades) */}
              {!isMultiVariation && singleUnitConfig && (
                <div data-testid="pdp-single-config-summary" className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <h2 className="text-sm font-semibold text-[#24212B]">Device Configuration</h2>
                    <span className="text-[#716B7B]">Single vendor specification</span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[#24212B]">
                        {singleUnitConfig.storage} · {singleUnitConfig.color} · {mappedGrade.label}
                      </div>
                      <div className="text-[#716B7B]">
                        {singleUnitConfig.batteryHealth > 0
                          ? `Reported battery health: ${singleUnitConfig.batteryHealth}%`
                          : 'Listed as a single configured unit by the vendor.'}
                      </div>
                    </div>
                    <span className="font-semibold text-[#24212B] tabular-nums">
                      {formatNaira(singleUnitConfig.price)}
                    </span>
                  </div>
                </div>
              )}

              {/* MODE D: SELECTABLE ACTUAL PHYSICAL UNITS (device_units) */}
              {availableUnits.length > 0 && (
                <div
                  data-testid="pdp-physical-units-selector"
                  className="pt-4 border-t border-[#EAE6F0] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#24212B]">
                        Choose Actual Unit ({matchingUnitsForConfig.length > 0 ? matchingUnitsForConfig.length : availableUnits.length} available)
                      </h2>
                      <p className="text-[11px] text-[#716B7B]">
                        Vendor-Reported Device Checks — select a specific unit to inspect its own photos, battery health, and masked serial.
                      </p>
                    </div>
                  </div>
                  {unitsLoading ? (
                    <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-xs text-[#716B7B]">
                      Loading available physical units...
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(matchingUnitsForConfig.length > 0 ? matchingUnitsForConfig : availableUnits).map((unit) => {
                        const isPicked = activeUnit?.id === unit.id;
                        const hasDisclosure =
                          unit.hasDefects ||
                          unit.repairedMotherboard ||
                          unit.replacedPartsList.length > 0 ||
                          unit.disclosedFaults.length > 0;
                        return (
                          <button
                            key={unit.id}
                            type="button"
                            onClick={() => handleSelectPhysicalUnit(unit)}
                            aria-pressed={isPicked}
                            data-testid={`pdp-unit-card-${unit.id}`}
                            className={`w-full p-3 rounded-xl text-left flex items-center justify-between gap-3 transition-all ${
                              isPicked
                                ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                                : 'border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#B796FE]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {unit.unitPhotos[0] && (
                                <SmartImage
                                  src={unit.unitPhotos[0]}
                                  alt={`${unit.unitCode} photo`}
                                  category={listing.category}
                                  className="w-12 h-12 rounded-lg object-cover border border-[#EAE6F0] bg-white shrink-0"
                                />
                              )}
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className="font-mono font-semibold text-[#30102F]">
                                    {unit.unitCode}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md bg-[#D0BCFC] text-[#30102F] text-[10px] font-semibold">
                                    {formatCustomerConditionLabel(unit.cosmeticGrade)}
                                  </span>
                                  {unit.imeiMasked && (
                                    <span className="font-mono text-[11px] text-[#716B7B]">
                                      IMEI/SN: {unit.imeiMasked}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#4A4356] flex flex-wrap gap-x-2">
                                  {unit.storage && <span>{unit.storage}</span>}
                                  {unit.color && <span>· {unit.color}</span>}
                                  {typeof unit.batteryHealth === 'number' && unit.batteryHealth > 0 && (
                                    <span>· {unit.batteryHealth}% battery</span>
                                  )}
                                  <span>· {unit.simLockStatus}</span>
                                </div>
                                {(hasDisclosure || unit.conditionSummary) && (
                                  <p
                                    className={`text-[11px] truncate ${
                                      hasDisclosure ? 'text-[#C53030] font-medium' : 'text-[#716B7B]'
                                    }`}
                                  >
                                    {unit.defectNotes || unit.conditionSummary}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-sm font-semibold text-[#30102F] tabular-nums">
                                {formatNaira(unit.unitPriceNaira)}
                              </div>
                              <div className="text-[10px] font-medium text-[#238653]">
                                {isPicked ? 'Selected' : 'Select unit'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Pre-Purchase Selection Summary */}
              <div
                data-testid="pdp-selection-summary"
                className="pt-4 border-t border-[#EAE6F0]"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-[#716B7B] block text-[11px]">Your selection</span>
                    <span className="font-semibold text-[#24212B] block truncate">
                      {activeSelectionSummaryLabel}
                      {activeBatteryCycles ? ` · ${activeBatteryCycles} cycles` : ''}
                    </span>
                    {selectedAccessories.length > 0 && (
                      <span className="text-[11px] text-[#5B37B7] block">
                        + {selectedAccessories.length} optional add-on
                        {selectedAccessories.length > 1 ? 's' : ''} (
                        {selectedAccessories.map((a) => a.name).join(', ')})
                      </span>
                    )}
                    {genuineFreeGift && (
                      <span className="text-[11px] text-[#238653] block">
                        Includes free gift: {genuineFreeGift.title}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between sm:block sm:text-right shrink-0 pt-1 sm:pt-0">
                    <span className="text-[11px] text-[#716B7B] sm:block">Total</span>
                    <span className="text-base font-semibold text-[#24212B] tabular-nums">
                      {formatNaira(liveTotalPrice)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Returns, Warranty, Disclosures & Key Facts (Placed Cleanly Below Configuration Selectors) */}
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5">
              {/* Prominent 30-Day Eligible Returns & Actual Vendor Warranty */}
              <section
                data-testid="pdp-returns-warranty-card"
                aria-label="Returns and Warranty Coverage"
                className="rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] p-4 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* 30-Day Return Policy Summary */}
                  <div className="space-y-1">
                    <div className="font-semibold text-[#24212B] flex items-center gap-2">
                      <EligibleReturns3DIcon className="w-6 h-6 shrink-0" />
                      <span>30-Day Eligible Returns</span>
                    </div>
                    <p className="text-[11px] text-[#4A4356] leading-relaxed">
                      Eligible for return within 30 days of delivery. Vendor pays return delivery for undisclosed faults or mismatched items.
                    </p>
                    <button
                      type="button"
                      aria-expanded={returnPolicyExpanded}
                      onClick={() => setReturnPolicyExpanded((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B37B7] hover:underline pt-0.5 min-h-[28px]"
                    >
                      <span>{returnPolicyExpanded ? 'Hide return policy' : 'Return policy details'}</span>
                      {returnPolicyExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Actual Vendor Warranty Summary */}
                  <div className="space-y-1 sm:border-l sm:border-[#EAE6F0] sm:pl-3">
                    <div className="font-semibold text-[#24212B] flex items-center gap-2">
                      <ProtectionShield3DIcon className="w-6 h-6 shrink-0" />
                      <span>{warrantyInfo.shortBadgeLabel}</span>
                    </div>
                    <p className="text-[11px] text-[#4A4356] leading-relaxed">
                      {warrantyInfo.hasVendorWarranty
                        ? `Provided by ${warrantyInfo.responsibleParty}. Covers qualifying non-accidental hardware defects.`
                        : '0 months additional warranty from vendor. Your 30-day eligible return policy and statutory protections still apply.'}
                    </p>
                    <button
                      type="button"
                      aria-expanded={warrantyTermsExpanded}
                      onClick={() => setWarrantyTermsExpanded((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B37B7] hover:underline pt-0.5 min-h-[28px]"
                    >
                      <span>
                        {warrantyTermsExpanded
                          ? 'Hide warranty terms'
                          : 'Warranty terms & claim process'}
                      </span>
                      {warrantyTermsExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expandable 30-Day Return Policy Details */}
                {returnPolicyExpanded && (
                  <div
                    data-testid="pdp-return-policy-details"
                    className="pt-3 border-t border-[#EAE6F0] space-y-2 text-[11px] text-[#4A4356]"
                  >
                    <div>
                      <span className="font-semibold text-[#24212B] block mb-1">
                        Eligible return situations:
                      </span>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {RETURN_POLICY_30_DAY_DETAILS.eligibleSituations.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <span className="font-semibold text-[#24212B] block mb-1">
                        Return conditions:
                      </span>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {RETURN_POLICY_30_DAY_DETAILS.returnConditions.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <p>
                      <strong className="text-[#24212B]">How to request:</strong>{' '}
                      {RETURN_POLICY_30_DAY_DETAILS.howToRequest}
                    </p>
                    <p>
                      <strong className="text-[#24212B]">Review &amp; resolution:</strong>{' '}
                      {RETURN_POLICY_30_DAY_DETAILS.reviewAndResolution}
                    </p>
                    <p className="p-2 rounded-lg bg-white border border-[#EAE6F0] text-[#24212B]">
                      {RETURN_POLICY_30_DAY_DETAILS.inspectionVsReturnNote}
                    </p>
                  </div>
                )}

                {/* Expandable Vendor Warranty Terms & Claim Process */}
                {warrantyTermsExpanded && (
                  <div
                    data-testid="pdp-warranty-terms-details"
                    className="pt-3 border-t border-[#EAE6F0] space-y-2 text-[11px] text-[#4A4356]"
                  >
                    <div className="font-semibold text-[#24212B]">
                      {warrantyInfo.headline} — Responsible Vendor: {warrantyInfo.responsibleParty}
                    </div>
                    <div>
                      <span className="font-semibold text-[#24212B] block mb-1">What’s covered:</span>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {warrantyInfo.coveredItems.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <span className="font-semibold text-[#24212B] block mb-1">Exclusions:</span>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {warrantyInfo.exclusions.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <p>
                      <strong className="text-[#24212B]">How to claim:</strong>{' '}
                      {warrantyInfo.claimProcess}
                    </p>
                  </div>
                )}

                {/* Explicit Distinction Bar for 24h Post-Delivery Inspection Hold */}
                <div className="pt-2.5 border-t border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4A4356]">
                  <span className="inline-flex items-center gap-2">
                    <InspectionClock3DIcon className="w-6 h-6 shrink-0" />
                    <span>
                      Plus <strong className="text-[#24212B]">{inspectionHours}h post-delivery inspection</strong> before vendor payout release.
                    </span>
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={onOpenBuyerProtection}
                      className="text-[#5B37B7] font-medium hover:underline"
                    >
                      Payment Protection
                    </button>
                    {onOpenInspectionEducationModal && (
                      <button
                        type="button"
                        onClick={() => onOpenInspectionEducationModal(listing.category)}
                        className="text-[#4A4356] font-medium hover:underline"
                      >
                        How Inspection Works
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Customised Device Honesty Disclosure (if applicable) */}
              {(listing.isCustomised || listing.customisationSpec) && (
                <div
                  data-testid="pdp-customised-disclosure"
                  className="rounded-xl p-3.5 border border-[#D0BCFC] bg-[#F5F0FF] text-xs space-y-1.5"
                >
                  <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                    <Info className="w-4 h-4 text-[#A981FF] shrink-0" />
                    Customised Device — Original Model Disclosure
                  </div>
                  <p className="text-[#24212B] leading-relaxed">
                    {listing.customisationSpec?.disclosureStatement ||
                      `Customised build based on original ${listing.customisationSpec?.originalManufacturer || listing.brand} ${listing.customisationSpec?.originalModel || listing.model}.`}
                  </p>
                  <div className="text-[11px] text-[#4A4356]">
                    <strong>Original Base:</strong>{' '}
                    {listing.customisationSpec?.originalManufacturer || listing.brand}{' '}
                    {listing.customisationSpec?.originalModel || listing.model}
                    {listing.customisationSpec?.warrantyImpactNotes
                      ? ` · Warranty Impact: ${listing.customisationSpec.warrantyImpactNotes}`
                      : ''}
                  </div>
                </div>
              )}

              {/* Prominent Body Replacement Disclosure (Always Visible Near Top) */}
              {isBodyReplacedListing(listing) && (
                <div
                  data-testid="pdp-body-replaced-disclosure"
                  className="rounded-xl p-4 border-2 border-[#24212B] bg-[#FAF8F4] text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                      <AlertOctagon className="w-4 h-4 text-[#7E4EF2] shrink-0" />
                      <span>Body Replacement Disclosure</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-[#24212B] text-white text-[10px] font-semibold">
                      Part Origin: {listing.replacedBodySpec?.partOrigin || 'Disclosed'}
                    </span>
                  </div>

                  {listing.replacedBodySpec?.replacedComponents &&
                    listing.replacedBodySpec.replacedComponents.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-[#4A4356]">
                          Replaced Components:
                        </span>
                        {listing.replacedBodySpec.replacedComponents.map((comp) => {
                          const labelMap: Record<string, string> = {
                            front_frame: 'Front Frame',
                            rear_housing: 'Rear Housing',
                            back_cover: 'Back Cover',
                            full_body: 'Full Body Housing',
                          };
                          return (
                            <span
                              key={comp}
                              className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[10px] font-semibold text-[#24212B]"
                            >
                              {labelMap[comp] || comp}
                            </span>
                          );
                        })}
                      </div>
                    )}

                  {listing.replacedBodySpec?.disclosureSummary && (
                    <p className="text-[#24212B] leading-relaxed">
                      {listing.replacedBodySpec.disclosureSummary}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#4A4356]">
                    <span>
                      <strong>Evidence:</strong>{' '}
                      {listing.replacedBodySpec?.evidenceAvailable
                        ? 'Vendor repair/conversion photos & logs available'
                        : 'Vendor declaration only (no extra photos uploaded)'}
                    </span>
                    {listing.replacedBodySpec?.affectsStandardAccessoryFit && (
                      <span className="text-[#C53030] font-semibold">
                        Accessory Fit Notice: Standard cases/bumpers for the original model may not fit this housing.
                      </span>
                    )}
                  </div>

                  {listing.replacedBodySpec?.limitations && (
                    <div className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] text-[11px] text-[#24212B]">
                      <strong>Known Limitations:</strong> {listing.replacedBodySpec.limitations}
                    </div>
                  )}
                </div>
              )}

              {/* Matching Active Starter Packs */}
              {matchingStarterPacks.length > 0 && (
                <div
                  data-testid="pdp-starter-pack-callout"
                  className="rounded-xl p-3.5 border border-[#D0BCFC] bg-[#FAF8F4] text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#24212B] flex items-center gap-2">
                      <StarterPack3DIcon className="w-6 h-6 shrink-0" />
                      Available in a Vendor Starter Pack
                    </span>
                    <span className="text-[11px] font-semibold text-[#238653]">
                      Save up to{' '}
                      {formatNaira(
                        Math.max(
                          ...matchingStarterPacks.map(
                            (p) => p.savingsAmount ?? p.savingsNaira ?? 0
                          )
                        )
                      )}
                    </span>
                  </div>
                  {matchingStarterPacks.map((pack) => (
                    <div
                      key={pack.id}
                      className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#24212B] truncate">{pack.title}</div>
                        <div className="text-[11px] text-[#716B7B] truncate">
                          Includes{' '}
                          {pack.items
                            .map((pi) => `${pi.quantityRequired}× ${pi.titleSnapshot}`)
                            .join(' + ')}
                        </div>
                        <div className="text-[11px] font-semibold text-[#7E4EF2] tabular-nums mt-0.5">
                          {formatNaira(pack.bundlePrice ?? pack.packagePriceNaira ?? 0)}{' '}
                          <span className="text-[#716B7B] line-through font-normal">
                            {formatNaira(
                              pack.combinedIndividualPrice ??
                                pack.combinedIndividualPriceNaira ??
                                0
                            )}
                          </span>{' '}
                          · {pack.availableStock} left
                        </div>
                      </div>
                      {onAddStarterPackToCart && (
                        <button
                          type="button"
                          onClick={() => onAddStarterPackToCart(pack)}
                          className="px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold shrink-0 min-h-[36px]"
                        >
                          Add Pack
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Live Campaign Callout */}
              {matchedCampaign && (
                <div
                  data-testid="pdp-campaign-callout"
                  className={`rounded-xl p-3.5 border text-xs space-y-1 ${
                    matchedCampaign.campaignType === 'black_friday'
                      ? 'bg-[#24212B] text-white border-[#A981FF]/45'
                      : 'bg-[#F5F0FF] text-[#24212B] border-[#D0BCFC]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        matchedCampaign.campaignType === 'black_friday'
                          ? 'text-[#D0BCFC]'
                          : 'text-[#24212B]'
                      }`}
                    >
                      {matchedCampaign.title}
                    </span>
                    {matchedCampaign.promoCode && (
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold ${
                          matchedCampaign.campaignType === 'black_friday'
                            ? 'bg-white/10 text-white border border-[#A981FF]/40'
                            : 'bg-white text-[#7E4EF2] border border-[#D0BCFC]'
                        }`}
                      >
                        Code: {matchedCampaign.promoCode}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span>
                      {matchedCampaign.discountType === 'percentage'
                        ? `Save ${matchedCampaign.discountValue}% (${formatNaira(
                            Math.round((liveTotalPrice * matchedCampaign.discountValue) / 100)
                          )}) at checkout`
                        : matchedCampaign.discountValue > 0
                        ? `Save ${formatNaira(matchedCampaign.discountValue)} at checkout`
                        : matchedCampaign.termsSummary || 'Active storefront promotion'}
                    </span>
                    {matchedCampaign.endsAt && (
                      <span className="font-mono tabular-nums opacity-85">
                        {(() => {
                          const sec = Math.max(
                            0,
                            Math.floor(
                              (new Date(matchedCampaign.endsAt).getTime() - countdownNowMs) / 1000
                            )
                          );
                          const d = Math.floor(sec / 86400);
                          const h = Math.floor((sec % 86400) / 3600);
                          const m = Math.floor((sec % 3600) / 60);
                          const s = sec % 60;
                          return `Ends in ${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(
                            2,
                            '0'
                          )}m ${String(s).padStart(2, '0')}s`;
                        })()}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* 3. Always-Visible Important Disclosures, Faults, Repairs & Limitations */}
              {combinedDisclosedIssues.length > 0 && (
                <div
                  data-testid="disclosed-issues-alert"
                  className="p-3.5 rounded-xl bg-[#D9534F]/8 border border-[#D9534F]/35 space-y-1.5"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#D9534F]">
                    <AlertOctagon className="w-4 h-4 shrink-0" />
                    Important Disclosures, Repairs &amp; Limitations ({mappedGrade.label})
                  </div>
                  <ul className="space-y-1 text-xs text-[#24212B]">
                    {combinedDisclosedIssues.map((issue, idx) => (
                      <li key={idx} className="leading-relaxed">
                        <span className="font-semibold text-[#D9534F]">• {issue.label}:</span>{' '}
                        {issue.description}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 4. Compact Condition & Key Facts (Zero Duplicate Model/Price/Origin/Batch) */}
              <section
                data-testid="pdp-key-facts-summary"
                aria-label="Condition and Key Facts"
                className="pt-3 border-t border-[#EAE6F0] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#24212B]">Condition &amp; Key Facts</h2>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[10px] font-bold text-[#24212B]">
                      {mappedGrade.label}
                    </span>
                  </div>
                  <span
                    data-testid="pdp-functional-status-pill"
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${
                      isPreorderNotYetInspected
                        ? 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
                        : effectiveFunctionalStatus === 'Fully Functional'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#238653]'
                        : effectiveFunctionalStatus === 'Not Tested'
                        ? 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'
                        : 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    }`}
                  >
                    {isPreorderNotYetInspected
                      ? 'Post-sourcing QC pending'
                      : effectiveFunctionalStatus}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    <span className="text-[10px] text-[#716B7B] block">
                      {isPhone || isLaptop || listing.category === 'tablets' || listing.category === 'smartwatches'
                        ? 'Battery Health & Cycles'
                        : 'Battery / Runtime'}
                    </span>
                    <span
                      className={`font-semibold mt-0.5 block tabular-nums ${
                        batteryReplaced ? 'text-[#D9534F]' : 'text-[#24212B]'
                      }`}
                    >
                      {isPhone || isLaptop || listing.category === 'tablets' || listing.category === 'smartwatches'
                        ? activeBatteryHealth > 0
                          ? `${activeBatteryHealth}%${batteryReplaced ? ' (Replaced)' : ''}`
                          : 'Not reported'
                        : listing.batteryEstimatedHours ||
                          listing.batteryAssessmentType ||
                          'Not applicable'}
                    </span>
                    {(isPhone || isLaptop || listing.category === 'tablets' || listing.category === 'smartwatches') && (
                      <span
                        data-testid="pdp-battery-cycle-count"
                        className="text-[10px] text-[#716B7B] mt-0.5 block tabular-nums"
                      >
                        {batteryCycleDisplay}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    {isPhone || listing.category === 'tablets' || listing.category === 'smartwatches' ? (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">SIM &amp; Network</span>
                        <span
                          className={`font-semibold mt-0.5 block truncate ${
                            simRestriction.type !== 'unlocked' ? 'text-[#D9534F]' : 'text-[#24212B]'
                          }`}
                        >
                          {simRestriction.label}
                        </span>
                      </>
                    ) : listing.category === 'cameras' ? (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">Shutter Count</span>
                        <span className="font-semibold text-[#24212B] mt-0.5 block tabular-nums">
                          {typeof activeShutterCount === 'number'
                            ? `${activeShutterCount.toLocaleString()} shots`
                            : 'Not disclosed'}
                        </span>
                      </>
                    ) : isLaptop ? (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">Firmware &amp; MDM</span>
                        <span className="font-semibold text-[#24212B] mt-0.5 block truncate">
                          {(listing.conditionReport as { biosOrFirmwareLock?: string } | undefined)
                            ?.biosOrFirmwareLock || 'Clean / Unlocked'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">Compatibility / Type</span>
                        <span className="font-semibold text-[#24212B] mt-0.5 block truncate">
                          {listing.subcategory ||
                            listing.connectivity ||
                            listing.structuredDescription?.compatibilityInfo ||
                            listing.compatibilityProfile?.deviceModels?.[0] ||
                            'Standard accessory'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    {isPhone || isLaptop || listing.category === 'tablets' || listing.category === 'smartwatches' ? (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">Screen</span>
                        <span
                          className={`font-semibold mt-0.5 block truncate ${
                            screenReplaced ? 'text-[#D9534F]' : 'text-[#24212B]'
                          }`}
                        >
                          {screenReplaced ? 'Replaced (tested)' : activeScreenOriginality}
                        </span>
                      </>
                    ) : listing.category === 'cameras' ? (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">Sensor &amp; Mount</span>
                        <span className="font-semibold text-[#24212B] mt-0.5 block truncate">
                          {resolvedSpecs.extras.find((e) => /sensor|mount/i.test(e.label))?.value ||
                            String(
                              listing.subcategorySpecs?.sensorSize ||
                                listing.subcategorySpecs?.lensMount ||
                                (isPreorderNotYetInspected ? 'Pending QC' : 'Inspected')
                            )}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-[10px] text-[#716B7B] block">Functional Status</span>
                        <span className="font-semibold text-[#24212B] mt-0.5 block truncate">
                          {isPreorderNotYetInspected
                            ? 'Post-sourcing QC pending'
                            : effectiveFunctionalStatus}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    <span className="text-[10px] text-[#716B7B] block">Repairs</span>
                    <span className="font-semibold text-[#24212B] mt-0.5 block truncate" title={repairSummaryText}>
                      {isPreorderNotYetInspected && /none/i.test(repairSummaryText)
                        ? 'Pending post-sourcing QC'
                        : repairSummaryText}
                    </span>
                  </div>
                </div>

                {(listing.id === 'ur-demo-iphone-16' ||
                  (listing.imeiOrSerial && listing.imeiOrSerial.includes('*'))) &&
                  listing.imeiOrSerial && (
                  <div
                    data-testid="pdp-masked-imei-row"
                    className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#716B7B] font-medium">Masked IMEI</span>
                    <span className="font-mono font-semibold text-[#24212B]">
                      {listing.imeiOrSerial.includes('*')
                        ? listing.imeiOrSerial
                        : `${'*'.repeat(Math.max(4, listing.imeiOrSerial.length - 4))}${listing.imeiOrSerial.slice(-4)}`}
                    </span>
                  </div>
                )}

                {/* Single Plain-English Condition & Appearance Statement */}
                <div
                  data-testid="pdp-condition-statement"
                  className={`p-3 rounded-xl border text-xs leading-relaxed ${
                    isPreorderNotYetInspected
                      ? 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
                      : worksLikeNewAllowed
                      ? 'bg-[#ECFDF5]/60 border-[#A7F3D0] text-[#24212B]'
                      : effectiveFunctionalStatus === 'Not Tested'
                      ? 'bg-[#FEF3C7]/60 border-[#FDE68A] text-[#92400E]'
                      : 'bg-[#FFF5F5] border-[#FED7D7] text-[#24212B]'
                  }`}
                >
                  <p className="font-medium text-[#24212B]">
                    {isPreorderNotYetInspected
                      ? `Expected to match the vendor's stated ${mappedGrade.label} condition. This pre-order unit has not yet been physically sourced or inspected — final QC photos and verification take place before dispatch.`
                      : conditionStatement}
                  </p>
                  {activeCosmeticNotes && !isPreorderNotYetInspected && (
                    <p className="text-[11px] text-[#4A4356] mt-1">
                      {sanitizeVendorFreeText(activeCosmeticNotes, worksLikeNewAllowed).cleaned}
                    </p>
                  )}
                </div>

                {/* Condition Comparison (Excellent vs Very Good vs Good) */}
                {(listing.id === 'ur-demo-iphone-16' || isMultiVariation) && isPhone && (
                  <div
                    data-testid="pdp-condition-comparison"
                    className="pt-3 border-t border-[#EAE6F0] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-[#24212B]">
                        Condition Comparison ({activeStorage})
                      </h3>
                      <span className="text-[10px] text-[#716B7B]">
                        Seller-supplied descriptions
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      {(
                        [
                          {
                            gradeKey: 'Grade A' as const,
                            title: 'Excellent',
                            body: 'Very clean physical appearance. Minimal signs of previous use. Discloses any scratches, repairs, or battery sample.',
                          },
                          {
                            gradeKey: 'Grade B' as const,
                            title: 'Very Good',
                            body: 'Light scratches or minor cosmetic marks. No major cosmetic damage. Discloses any repairs or faults.',
                          },
                          {
                            gradeKey: 'Grade C' as const,
                            title: 'Good',
                            body: 'Noticeable signs of use (scratches or minor dents). Exact functionality & any replaced parts disclosed.',
                          },
                        ] as const
                      ).map((tier) => {
                        const tierOption = categoryVariantState?.axes
                          .find((a) => a.key === 'grade')
                          ?.options.find((o) => o.value === tier.gradeKey);
                        const isActiveTier = activeGradeKey === tier.gradeKey;
                        return (
                          <div
                            key={tier.gradeKey}
                            className={`p-2.5 rounded-xl border space-y-1 ${
                              isActiveTier
                                ? 'bg-[#F5F0FF] border-[#A981FF]'
                                : 'bg-[#FAF8F4] border-[#EAE6F0]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 font-semibold text-[#24212B]">
                              <span>{tier.title}</span>
                              {tierOption?.minPrice && (
                                <span className="tabular-nums">
                                  {formatNaira(tierOption.minPrice)}
                                </span>
                              )}
                            </div>
                            <p className="text-[#4A4356] leading-snug">{tier.body}</p>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-[#716B7B] leading-snug">
                      Condition grades and battery figures are supplied by the seller as part of the listing — they are not proof of independent UrPlug physical certification.
                    </p>
                  </div>
                )}
              </section>
            </div>

            {/* Category-Specific Disclosures (Gaming Games/Mods, Camera Kit/Shutter, Monitor Specs, Phone Parts History, Preorder Sourcing) */}
            <CategoryDetailsPanel
              category={listing.category}
              availabilityType={(listing as any).availabilityType}
              conditionType={(listing as any).conditionType}
              categoryAttributes={(listing as any).categoryAttributes || (listing as any).categoryAttributesJson}
              preorderMeta={(listing as any).preorderMeta || (listing as any).preorderMetaJson}
              onOpenInspectionGuide={
                onOpenInspectionEducationModal
                  ? () => onOpenInspectionEducationModal(listing.category)
                  : undefined
              }
              onOpenPreorderPolicy={() => setShowPreorderPolicyModal(true)}
            />

            {/* 6. Consolidated Package Contents / What's Included, Multi-Item Bundle Breakdown & Optional Compatible Accessories */}
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
              {packageContents.showWhatsIncludedSection ? (
                <div data-testid="pdp-whats-included" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#24212B]">What’s Included</h2>
                    {packageContents.kind === 'starter_pack' && (
                      <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[10px] font-semibold text-[#5B37B7]">
                        Starter Pack
                      </span>
                    )}
                    {packageContents.kind === 'combo_deal' && (
                      <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[10px] font-semibold text-[#5B37B7]">
                        Combo Deal ({listing.bundleItems?.length || packageContents.items.length} items)
                      </span>
                    )}
                  </div>
                  {packageContents.items.length > 0 && packageContents.kind !== 'combo_deal' ? (
                    <ul className="space-y-1.5 text-xs text-[#4A4356]">
                      {packageContents.items.map((itemText, idx) => (
                        <li key={`${itemText}-${idx}`} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-[#238653] shrink-0 mt-0.5" />
                          <span>{itemText}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    packageContents.kind !== 'combo_deal' &&
                    packageContents.summaryLabel !== 'Device only' && (
                      <p className="text-xs text-[#4A4356]">{packageContents.summaryLabel}</p>
                    )
                  )}

                  {/* Multi-Item Bundle Breakdown with Preview Strip + Category-Isolated Tabs */}
                  {listing.bundleItems && listing.bundleItems.length >= 2 && (
                      <div data-testid="pdp-bundle-breakdown" className="space-y-3">
                        {/* Clickable Visual Preview Strip */}
                        <div
                          data-testid="bundle-preview-strip"
                          className={`grid gap-2 ${
                            listing.bundleItems.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
                          }`}
                        >
                          {listing.bundleItems.map((bi, bIdx) => {
                            const isActive = bundleActiveItemIdx === bIdx;
                            return (
                              <button
                                key={`${bi.listingId}-preview-${bIdx}`}
                                type="button"
                                onClick={() => setBundleActiveItemIdx(bIdx)}
                                className={`p-2 rounded-xl border text-left transition-all flex flex-col items-center gap-1.5 min-h-[44px] ${
                                  isActive
                                    ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                                    : 'border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#B796FE]'
                                }`}
                              >
                                <SmartImage
                                  src={bi.image}
                                  alt={bi.title}
                                  category={bi.category || listing.category}
                                  className="w-12 h-12 rounded-lg object-contain bg-white p-1"
                                />
                                <span className="text-[11px] font-semibold text-[#24212B] text-center line-clamp-1">
                                  {bi.title}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Segmented Item Tabs */}
                        <div
                          role="tablist"
                          aria-label="Included bundle items"
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          {listing.bundleItems.map((bi, bIdx) => {
                            const isActive = bundleActiveItemIdx === bIdx;
                            return (
                              <button
                                key={`${bi.listingId}-tab-${bIdx}`}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                data-testid={`bundle-item-tab-${bIdx}`}
                                onClick={() => setBundleActiveItemIdx(bIdx)}
                                className={`px-3 py-2 rounded-xl text-xs font-semibold min-h-[44px] transition-colors flex items-center gap-1.5 ${
                                  isActive
                                    ? 'bg-[#30102F] text-white'
                                    : 'bg-[#FAF8F4] border border-[#EAE6F0] text-[#30102F] hover:border-[#A981FF]'
                                }`}
                              >
                                <span className="truncate">{bi.title}</span>
                                <span
                                  className={`text-[10px] tabular-nums ${
                                    isActive ? 'text-[#D0BCFC]' : 'text-[#716B7B]'
                                  }`}
                                >
                                  {formatNaira(bi.price)}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Active Bundle Item Category-Isolated Specs */}
                        {(() => {
                          const activeItem =
                            listing.bundleItems![bundleActiveItemIdx] || listing.bundleItems![0];
                          const activeSpecsEntries = activeItem.specs
                            ? Object.entries(activeItem.specs)
                            : [
                                ['Item', activeItem.title],
                                ['Individual Value', formatNaira(activeItem.price)],
                              ];
                          return (
                            <div
                              data-testid="bundle-active-item-specs"
                              className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="font-semibold text-[#24212B]">
                                  {activeItem.title} Specs
                                </div>
                                <span className="text-[11px] font-semibold text-[#5B37B7] tabular-nums">
                                  Value: {formatNaira(activeItem.price)}
                                </span>
                              </div>
                              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {activeSpecsEntries.map(([k, v]) => (
                                  <div
                                    key={k}
                                    className="px-2.5 py-2 rounded-lg bg-white border border-[#EAE6F0] flex items-center justify-between gap-2"
                                  >
                                    <dt className="text-[#716B7B] text-[11px] shrink-0">{k}</dt>
                                    <dd className="text-[#24212B] font-semibold text-right truncate">
                                      {v}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                          );
                        })()}

                        <div className="flex justify-end">
                          <button
                            type="button"
                            data-testid="bundle-view-all-specs-btn"
                            onClick={() => setShowAllBundleSpecs((prev) => !prev)}
                            className="text-xs font-semibold text-[#5B37B7] hover:underline min-h-[36px]"
                          >
                            {showAllBundleSpecs
                              ? 'Hide All Item Specs'
                              : `View All ${listing.bundleItems.length} Item Specs`}
                          </button>
                        </div>

                        {showAllBundleSpecs && (
                          <div
                            data-testid="bundle-all-specs-panel"
                            className="space-y-2.5 pt-2 border-t border-[#EAE6F0]"
                          >
                            {listing.bundleItems.map((bi, bIdx) => (
                              <div
                                key={`${bi.listingId}-all-${bIdx}`}
                                className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2 text-xs"
                              >
                                <div className="flex items-center justify-between font-semibold text-[#24212B]">
                                  <span>{bi.title}</span>
                                  <span className="tabular-nums text-[#5B37B7]">
                                    {formatNaira(bi.price)}
                                  </span>
                                </div>
                                {bi.specs && (
                                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {Object.entries(bi.specs).map(([k, v]) => (
                                      <div
                                        key={k}
                                        className="px-2.5 py-1.5 rounded-lg bg-white border border-[#EAE6F0] flex items-center justify-between gap-2"
                                      >
                                        <dt className="text-[#716B7B] text-[11px]">{k}</dt>
                                        <dd className="text-[#24212B] font-medium text-right">
                                          {v}
                                        </dd>
                                      </div>
                                    ))}
                                  </dl>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Genuine Free Gift (only when vendor offers one) */}
                    {genuineFreeGift && (
                      <div className="p-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <GiftBox3DIcon className="w-6 h-6 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#24212B] truncate">
                              {genuineFreeGift.title}
                            </div>
                            <p className="text-[11px] text-[#4A4356] line-clamp-1">
                              {genuineFreeGift.description}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#238653] shrink-0">
                          Free Gift
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    data-testid="pdp-device-only-label"
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-[#24212B]">Package Contents</span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0] text-[#4A4356] font-medium">
                      Device only
                    </span>
                  </div>
                )}

                {/* Optional Compatible Accessories (Same-Vendor First, Non-Intrusive) */}
                {(consolidatedAccessoryOptions.sameVendor.length > 0 ||
                  consolidatedAccessoryOptions.crossVendor.length > 0) && (
                  <div
                    data-testid="pdp-compatible-accessories"
                    className="space-y-2.5 pt-3 border-t border-[#EAE6F0]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-[#24212B]">
                          Optional Compatible Accessories
                        </h2>
                        <p className="text-[11px] text-[#716B7B]">
                          Sold separately · Not included with this purchase
                        </p>
                      </div>
                      <span className="text-[11px] text-[#716B7B]">Same-vendor items first</span>
                    </div>

                    <div className="space-y-2">
                      {/* Same-vendor add-ons toggle cleanly in selectedAccessories without losing configuration */}
                      {consolidatedAccessoryOptions.sameVendor.map(
                        ({ accessory, matchReason }) => {
                          const isAdded = selectedAccessories.some((a) => a.id === accessory.id);
                          return (
                            <div
                              key={accessory.id}
                              data-testid={`compat-accessory-${accessory.id}`}
                              className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                                isAdded
                                  ? 'border-2 border-[#A981FF] bg-[#F5F0FF]/40'
                                  : 'border-[#EAE6F0] bg-[#FAF8F4]'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <SmartImage
                                  src={accessory.image}
                                  alt={accessory.name}
                                  category="accessories"
                                  className="w-11 h-11 rounded-xl object-cover border border-[#EAE6F0] shrink-0 bg-white"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-semibold text-[#24212B] truncate">
                                      {accessory.name}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[10px] font-medium text-[#238653]">
                                      Same vendor
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-[#716B7B] truncate">
                                    {matchReason} ·{' '}
                                    <strong className="text-[#24212B] tabular-nums">
                                      +{formatNaira(accessory.price)}
                                    </strong>
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleSameVendorAccessory(accessory)}
                                aria-pressed={isAdded}
                                data-testid={`add-compat-accessory-${accessory.id}`}
                                className={`px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1 shrink-0 min-h-[38px] ${
                                  isAdded
                                    ? 'bg-[#A981FF] text-white'
                                    : 'bg-white border border-[#EAE6F0] hover:border-[#A981FF] text-[#24212B]'
                                }`}
                              >
                                {isAdded ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    Added
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-3.5 h-3.5 text-[#A981FF]" />
                                    Add
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        }
                      )}

                      {/* Cross-vendor compatible accessories add cleanly without resetting device config */}
                      {consolidatedAccessoryOptions.crossVendor.map(({ candidate: acc }) => {
                        const isJustAdded = addedCrossVendorIds.includes(acc.listing.id);
                        return (
                          <div
                            key={acc.listing.id}
                            data-testid={`compat-accessory-${acc.listing.id}`}
                            className="p-3 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <SmartImage
                                src={acc.listing.images[0]}
                                alt={acc.listing.title}
                                category={acc.listing.category}
                                className="w-11 h-11 rounded-xl object-cover border border-[#EAE6F0] shrink-0 bg-white"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-[#24212B] truncate">
                                    {acc.listing.title}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-[#EAE6F0] text-[10px] font-medium text-[#716B7B]">
                                    {acc.vendorName}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#716B7B] truncate">
                                  {acc.matchReason} ·{' '}
                                  <strong className="text-[#24212B] tabular-nums">
                                    {formatNaira(acc.listing.price)}
                                  </strong>
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onAddToCart(acc.listing);
                                setAddedCrossVendorIds((prev) =>
                                  prev.includes(acc.listing.id) ? prev : [...prev, acc.listing.id]
                                );
                              }}
                              data-testid={`add-compat-accessory-${acc.listing.id}`}
                              className={`px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1 shrink-0 min-h-[38px] ${
                                isJustAdded
                                  ? 'bg-[#A981FF] text-white'
                                  : 'bg-white border border-[#EAE6F0] hover:border-[#A981FF] text-[#24212B]'
                              }`}
                            >
                              {isJustAdded ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  In Cart
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5 text-[#A981FF]" />
                                  Add to Cart
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

            {/* 7. Secondary Verification, Vendor-Reported Checks & Vendor Storefront */}
            <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-5">
              {/* Vendor-Reported Hardware Checks (Collapsed Full Breakdown by Default) */}
              <section
                data-testid="pdp-section-functionality"
                aria-label="Vendor-Reported Device Checks"
                className="space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#24212B]">
                      Vendor-Reported Device Checks ({checklistRows.length} items)
                    </h2>
                    <p className="text-[11px] text-[#716B7B]">
                      Reported by {listing.sellerName} — not physically inspected by UrPlug.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="pdp-toggle-hardware-breakdown"
                    aria-expanded={hardwareBreakdownExpanded}
                    onClick={() => setHardwareBreakdownExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5B37B7] hover:underline min-h-[36px]"
                  >
                    {hardwareBreakdownExpanded ? (
                      <>
                        Hide Details <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Full Breakdown <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>

                {/* Compact Category Overview Pills */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                  {groupedHardwareChecks.map((group) => (
                    <div
                      key={group.id}
                      className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-1.5 ${
                        group.hasIssue
                          ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                          : group.hasUntested
                          ? 'bg-[#FEF3C7]/60 border-[#FDE68A] text-[#92400E]'
                          : 'bg-[#FAF8F4] border-[#EAE6F0] text-[#24212B]'
                      }`}
                    >
                      <span className="font-medium truncate">{group.title}</span>
                      {group.hasIssue ? (
                        <AlertOctagon className="w-3.5 h-3.5 text-[#D9534F] shrink-0" />
                      ) : group.hasUntested ? (
                        <HelpCircle className="w-3.5 h-3.5 text-[#92400E] shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#238653] shrink-0" />
                      )}
                    </div>
                  ))}
                </div>

                {hardwareBreakdownExpanded && (
                  <div
                    data-testid="pdp-hardware-grouped-breakdown"
                    className="pt-2 space-y-3 border-t border-[#EAE6F0]"
                  >
                    {groupedHardwareChecks.map((group) => (
                      <div key={group.id} className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#24212B]">
                          {group.title}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                          {group.rows.map((item) => (
                            <div
                              key={item.label}
                              className="p-2.5 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0] flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <span className="text-[#716B7B] block text-[11px]">
                                  {item.label}
                                </span>
                                <span
                                  className={`font-medium mt-0.5 block ${
                                    item.state === 'issue'
                                      ? 'text-[#D9534F]'
                                      : item.state === 'not_tested'
                                      ? 'text-[#92400E]'
                                      : 'text-[#24212B]'
                                  }`}
                                >
                                  {item.value}
                                </span>
                              </div>
                              {item.state === 'working' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#238653] shrink-0 mt-0.5" />
                              ) : item.state === 'issue' ? (
                                <AlertOctagon className="w-3.5 h-3.5 text-[#D9534F] shrink-0 mt-0.5" />
                              ) : (
                                <HelpCircle className="w-3.5 h-3.5 text-[#92400E] shrink-0 mt-0.5" />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Verification & Protection (Collapsed by default, expandable) */}
              <section
                data-testid="pdp-section-verification"
                aria-label="Verification and Protection"
                className="pt-4 border-t border-[#EAE6F0] space-y-2.5"
              >
                <button
                  type="button"
                  data-testid="pdp-verification-toggle"
                  aria-expanded={verificationExpanded}
                  onClick={() => setVerificationExpanded((prev) => !prev)}
                  className="w-full flex items-center justify-between text-left min-h-[34px]"
                >
                  <span className="text-sm font-semibold text-[#24212B] flex items-center gap-2">
                    <ProtectionShield3DIcon className="w-6 h-6 shrink-0" />
                    <span>Verification &amp; Buyer Protection</span>
                  </span>
                  {verificationExpanded ? (
                    <ChevronUp className="w-4 h-4 text-[#716B7B]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#716B7B]" />
                  )}
                </button>
                {verificationExpanded && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div
                      data-testid="pdp-verify-vendor"
                      className={`p-3 rounded-xl border ${
                        verificationLayers.vendorVerification.verified
                          ? 'bg-[#ECFDF5]/60 border-[#A7F3D0]'
                          : 'bg-[#FAF8F4] border-[#EAE6F0]'
                      }`}
                    >
                      <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                        <BadgeCheck
                          className={`w-3.5 h-3.5 shrink-0 ${
                            verificationLayers.vendorVerification.verified
                              ? 'text-[#238653]'
                              : 'text-[#716B7B]'
                          }`}
                        />
                        <span>{verificationLayers.vendorVerification.label}</span>
                      </div>
                      <p className="text-[11px] text-[#4A4356] mt-1 leading-snug">
                        {verificationLayers.vendorVerification.detail}
                      </p>
                    </div>

                    <div
                      data-testid="pdp-verify-origin"
                      className={`p-3 rounded-xl border ${
                        verificationLayers.originEvidence.reviewed
                          ? 'bg-[#ECFDF5]/60 border-[#A7F3D0]'
                          : 'bg-[#FEF3C7]/50 border-[#FDE68A]'
                      }`}
                    >
                      <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                        <FileCheck2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            verificationLayers.originEvidence.reviewed
                              ? 'text-[#238653]'
                              : 'text-[#92400E]'
                          }`}
                        />
                        <span>
                          {verificationLayers.originEvidence.reviewed
                            ? 'Documentation Reviewed'
                            : 'Documentation Not Reviewed'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#4A4356] mt-1 leading-snug">
                        {verificationLayers.originEvidence.detail}
                      </p>
                    </div>

                    <div
                      data-testid="pdp-verify-condition"
                      className="p-3 rounded-xl border bg-[#FAF8F4] border-[#EAE6F0]"
                    >
                      <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#7E4EF2]" />
                        <span>Vendor-Reported Checks</span>
                      </div>
                      <p className="text-[11px] text-[#4A4356] mt-1 leading-snug">
                        {verificationLayers.conditionDisclosure.detail}
                      </p>
                    </div>
                  </div>
                )}
              </section>

              {/* Expandable Overview & Specs + Payment Hold Link */}
              {sanitizedOverview && (
                <section className="pt-4 border-t border-[#EAE6F0] space-y-2 text-xs">
                  <button
                    type="button"
                    aria-expanded={overviewExpanded}
                    onClick={() => setOverviewExpanded((prev) => !prev)}
                    className="w-full flex items-center justify-between text-left font-semibold text-[#24212B] min-h-[32px]"
                  >
                    <span>Device Overview &amp; Specifications</span>
                    {overviewExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#716B7B]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#716B7B]" />
                    )}
                  </button>
                  {overviewExpanded && (
                    <div className="space-y-2 text-[#4A4356] leading-relaxed">
                      <p>{sanitizedOverview}</p>
                      {listing.structuredDescription?.specsSummary && (
                        <p>
                          <strong className="text-[#24212B]">Specifications:</strong>{' '}
                          {listing.structuredDescription.specsSummary}
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Vendor Storefront Row */}
              <div className="pt-4 border-t border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <TrustTileIcon variant="escrow" size="sm" />
                  <div>
                    <div className="font-semibold text-[#24212B] flex flex-wrap items-center gap-1.5">
                      <span>{listing.sellerName}</span>
                      <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] text-[#4A4356] text-[11px] font-medium">
                        {getShortStateLabel(getListingVendorState(listing))}
                      </span>
                    </div>
                    <div className="text-[#716B7B] mt-0.5">
                      {resolvedSellerRating > 0 ? `${resolvedSellerRating.toFixed(1)} ★ · ` : ''}
                      {resolvedSellerSalesCount} completed sales
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenHowItWorks}
                    className="px-3 py-2 rounded-xl border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#4A4356] min-h-[38px]"
                  >
                    How UrPlug Works
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewVendorStorefront(listing.sellerId)}
                    className="px-3 py-2 rounded-xl border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#24212B] min-h-[38px]"
                  >
                    Visit Storefront
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Product Specifications (Structured Hardware Spec Sheet at Bottom) */}
        <section
          data-testid="pdp-product-specifications"
          aria-label="Product Specifications"
          className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#24212B] flex items-center gap-2">
              <SpecsChip3DIcon className="w-6 h-6 shrink-0" />
              <span>Product Specifications</span>
            </h2>
            <span className="text-xs text-[#716B7B]">
              Reflects your selected configuration
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {specTableRows.map((row) => (
              <div
                key={row.label}
                className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]"
              >
                <dt className="text-[#716B7B] font-medium shrink-0">{row.label}</dt>
                <dd className="text-[#24212B] font-semibold text-right break-words">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Verified Buyer Reviews (Immediately After Product Specifications) */}
        <section
          data-testid="pdp-customer-reviews"
          aria-label="Customer Reviews"
          className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#24212B] flex items-center gap-2">
              <RatingStar3DIcon className="w-6 h-6 shrink-0" />
              <span>Verified Buyer Reviews ({reviews.length})</span>
            </h2>
            <span className="text-xs text-[#716B7B]">
              Protected by {inspectionHours}-hour inspection &amp; 30-day eligible returns
            </span>
          </div>

          {/* Rating Summary & Star Distribution Bars */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
            <div className="md:col-span-4 flex items-center gap-4">
              <div className="text-center">
                <div className="text-3xl font-bold text-[#24212B] tabular-nums">
                  {reviews.length > 0 ? reviewStats.avgRating.toFixed(1) : '—'}
                </div>
                <div className="text-[11px] text-[#716B7B]">out of 5.0</div>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`w-4 h-4 ${
                        s <= Math.round(reviewStats.avgRating)
                          ? 'fill-[#A981FF] text-[#A981FF]'
                          : 'text-[#D0BCFC]'
                      }`}
                    />
                  ))}
                </div>
                <div className="text-xs font-medium text-[#24212B]">
                  {reviewsLoading
                    ? 'Loading verified buyer reviews...'
                    : reviews.length === 0
                    ? 'No verified reviews yet'
                    : `Based on ${reviews.length} verified buyer review${reviews.length > 1 ? 's' : ''}`}
                </div>
              </div>
            </div>

            <div className="md:col-span-8 space-y-1.5">
              {reviewStats.counts.map((row) => (
                <div key={row.stars} className="flex items-center gap-2.5 text-xs">
                  <span className="w-10 text-[#24212B] font-medium tabular-nums shrink-0">
                    {row.stars} ★
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-white border border-[#EAE6F0] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#A981FF] transition-all duration-300"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                  <span className="w-8 text-right text-[#716B7B] tabular-nums shrink-0">
                    {row.count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Write a Review Form (Verified Eligible Buyers Only) */}
          {canSubmitReview && eligibleOrderIds.length > 0 ? (
            <form
              data-testid="pdp-write-review-form"
              onSubmit={handleReviewSubmit}
              className="p-4 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#24212B]">
                  Write a Verified Buyer Review ({reviewAuthor})
                </span>
                <div className="flex items-center gap-1" role="group" aria-label="Select star rating">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                      aria-pressed={reviewRating === star}
                      onClick={() => setReviewRating(star)}
                      className="p-1 rounded-lg hover:bg-[#F5F0FF] transition-colors"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          star <= reviewRating
                            ? 'fill-[#A981FF] text-[#A981FF]'
                            : 'text-[#D0BCFC]'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-1.5 font-semibold text-[#24212B] tabular-nums">
                    {reviewRating}.0
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="pdp-review-comment" className="block text-[11px] font-medium text-[#716B7B] mb-1">
                  Review Comment
                </label>
                <textarea
                  id="pdp-review-comment"
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share how condition, battery health, and delivery matched the listing..."
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF]"
                />
              </div>

              {reviewError && <p className="text-[11px] text-[#C53030] font-medium">{reviewError}</p>}
              {reviewSubmittedToast && (
                <p className="text-[11px] text-[#238653] font-semibold">
                  Thank you — your verified review is now live on this device page.
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={reviewSubmitting}
                  data-testid="pdp-submit-review-btn"
                  className="px-4 py-2 rounded-xl bg-[#24212B] hover:bg-[#3A3545] disabled:opacity-50 text-white font-semibold transition-colors min-h-[38px]"
                >
                  {reviewSubmitting ? 'Submitting...' : 'Submit Verified Review'}
                </button>
              </div>
            </form>
          ) : (
            <p
              data-testid="pdp-reviews-eligibility-note"
              className="text-[11px] text-[#716B7B]"
            >
              Only verified buyers with a completed or delivered order for this listing can submit a review.
            </p>
          )}

          {/* Reviews Cards */}
          {reviews.length === 0 ? (
            <p className="text-xs text-[#716B7B]">
              No verified reviews yet for this listing. Every order includes a {inspectionHours}-hour post-delivery inspection window.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(showAllReviews ? reviews : reviews.slice(0, 6)).map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#24212B]">{r.buyerName}</div>
                        <div className="text-[10px] text-[#716B7B]">
                          {r.verifiedPurchase ? 'Verified Buyer · ' : ''}
                          {r.date}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#D0BCFC] font-semibold text-[#24212B] tabular-nums shrink-0">
                        {r.rating}.0 ★
                      </span>
                    </div>
                    <p className="text-[#4A4356] leading-relaxed">{r.comment}</p>
                    {r.vendorReply && (
                      <div className="p-2 rounded-lg bg-white border border-[#EAE6F0] text-[11px] text-[#4A4356]">
                        <span className="font-semibold text-[#24212B]">Vendor reply: </span>
                        {r.vendorReply.text}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {reviews.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllReviews((prev) => !prev)}
                  className="text-xs font-semibold text-[#5B37B7] hover:underline"
                >
                  {showAllReviews ? 'Show fewer reviews' : `Show all ${reviews.length} reviews`}
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div
        data-testid="sticky-bottom-action-bar"
        className="fixed bottom-0 inset-x-0 z-40 pb-[env(safe-area-inset-bottom)] bg-white/95 backdrop-blur-md border-t border-[#EAE6F0] shadow-[0_-4px_20px_rgba(36,33,43,0.06)]"
      >
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4">
          <div className="hidden md:flex flex-col min-w-0">
            <span className="text-xs font-semibold text-[#24212B] truncate">
              {activeSelectionSummaryLabel}
            </span>
            <span className="text-[11px] text-[#716B7B]">
              {isPreorderListing ? 'PRE-ORDER · ' : 'READY FOR DELIVERY · '}
              {selectedAccessories.length > 0
                ? `+${selectedAccessories.length} add-on${selectedAccessories.length > 1 ? 's' : ''}`
                : warrantyInfo.shortBadgeLabel}
              {genuineFreeGift
                ? ` · ${
                    /^free\b/i.test(genuineFreeGift.title.trim())
                      ? genuineFreeGift.title.trim()
                      : `Free ${genuineFreeGift.title.trim()}`
                  }`
                : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 w-full md:w-auto flex-1 md:flex-initial justify-end min-w-0">
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(listing.id)}
                aria-label={isSaved ? 'Remove from saved watchlist' : 'Save to watchlist'}
                aria-pressed={isSaved}
                className={`p-2.5 sm:p-3 rounded-xl border transition-colors shrink-0 min-w-[42px] min-h-[44px] flex items-center justify-center ${
                  isSaved
                    ? 'border-[#D0BCFC] bg-[#F5F0FF] text-[#A981FF]'
                    : 'border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-[#4A4356]'
                }`}
              >
                <Heart className={`w-4 h-4 ${isSaved ? 'fill-[#A981FF]' : ''}`} />
              </button>
            )}

            <button
              type="button"
              aria-label="Chat with vendor"
              onClick={() => onMessageSeller(configuredListingForCart)}
              className="px-2.5 sm:px-3.5 py-2.5 sm:py-3 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-xs font-medium text-[#24212B] inline-flex items-center justify-center gap-1.5 shrink-0 min-w-[42px] min-h-[44px] whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4 text-[#A981FF] shrink-0" />
              <span className="hidden sm:inline">Chat with Vendor</span>
              <span className="hidden min-[390px]:inline sm:hidden">Chat</span>
            </button>

            <button
              type="button"
              disabled={!canPurchaseSelection}
              onClick={handleAddToCartAction}
              data-testid="sticky-add-to-cart"
              className="flex-1 min-w-0 md:min-w-[210px] bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold py-2.5 sm:py-3 px-2.5 sm:px-4 rounded-xl text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-colors min-h-[44px] tabular-nums whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              {isSelectionIncomplete ? (
                <span>Select</span>
              ) : activeStock <= 0 ? (
                <span>Sold Out</span>
              ) : isEditingThisCartItem ? (
                <>
                  <span className="sm:hidden">
                    {justAddedToast ? 'Saved' : 'Save'}
                  </span>
                  <span className="hidden sm:inline truncate">
                    {justAddedToast
                      ? 'Cart Updated'
                      : `Save Cart Changes — ${formatNaira(liveTotalPrice)}`}
                  </span>
                </>
              ) : (
                <>
                  <span className="sm:hidden truncate">
                    {justAddedToast ? 'Added' : 'Add to Cart'}
                  </span>
                  <span className="hidden sm:inline truncate">
                    {justAddedToast
                      ? `Added — ${formatNaira(liveTotalPrice)}`
                      : `Add to Cart — ${formatNaira(liveTotalPrice)}`}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!canPurchaseSelection}
              onClick={() => {
                if (!canPurchaseSelection) return;
                onBuyNow(
                  configuredListingForCart,
                  selectedAccessories,
                  configuredVariation,
                  activeUnit?.id
                );
              }}
              data-testid="sticky-buy-now"
              className="px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl border-2 border-[#A981FF] bg-[#F5F0FF] hover:bg-[#D0BCFC]/40 disabled:opacity-40 text-[#24212B] font-semibold text-xs sm:text-sm inline-flex items-center justify-center shrink-0 min-h-[44px] whitespace-nowrap"
            >
              Buy Now
            </button>
          </div>
        </div>
      </div>

      {/* Image Zoom Modal */}
      {isZoomOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged product image preview"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setIsZoomOpen(false)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white text-[#24212B] min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <SmartImage
            src={activeGallerySrc}
            alt={activeTitle}
            category={listing.category}
            className="max-w-3xl max-h-[85vh] rounded-2xl object-contain bg-white"
          />
        </div>
      )}
      <PreorderPolicyModal
        isOpen={showPreorderPolicyModal}
        policyType="customer"
        onClose={() => setShowPreorderPolicyModal(false)}
      />
    </div>
  );
};

export default ProductDetailsView;
