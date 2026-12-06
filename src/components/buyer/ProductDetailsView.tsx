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
import {
  FLAGSHIP_IPHONE_15_PRO_MAX_LISTING,
  FLAGSHIP_SETUP_ACCESSORIES,
  IPHONE_15_PRO_MODELS,
} from '../../data/flagshipIphone15Data';
import { INITIAL_REVIEWS } from '../../data/mockData';
import { sanitizeConditionText, toSimpleEnglish } from '../../utils/simpleEnglish';
import {
  applyVariantAxisSelection,
  buildConfiguredVariation,
  buildFlagshipGradeOptions,
  buildGenuineUnitOption,
  calculateConfiguredTotal,
  ColorOptionConfig,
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
import {
  resolveListingWarrantyDisplay,
  RETURN_POLICY_30_DAY_DETAILS,
} from '../../utils/warranty';
import {
  fetchCompatibleAccessoriesApi,
  type CampaignDto,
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
    selectedVariation?: ProductVariation
  ) => void;
  onAddStarterPackToCart?: (pack: StarterPackDto) => void;
  onBuyNow: (
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation
  ) => void;
  onMessageSeller: (listing: DeviceListing) => void;
  onViewVendorStorefront: (vendorId: string) => void;
  editingCartItem?: CartItem | null;
  onSaveEditedCartItem?: (
    cartItemId: string,
    listing: DeviceListing,
    selectedAccessories?: AccessoryItem[],
    selectedVariation?: ProductVariation
  ) => void;
  onOpenHowItWorks: () => void;
  onOpenBuyerProtection: () => void;
  onOpenInspectionEducationModal?: () => void;
  isSaved?: boolean;
  onToggleSave?: (listingId: string) => void;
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
}) => {
  const isFlagshipSeries =
    listing.id === FLAGSHIP_IPHONE_15_PRO_MAX_LISTING.id ||
    listing.model.toLowerCase().includes('iphone 15 pro');

  const effectiveVariations = useMemo(
    () => (isFlagshipSeries ? [] : getEffectiveListingVariations(listing)),
    [isFlagshipSeries, listing]
  );
  const isMultiVariation = !isFlagshipSeries && effectiveVariations.length > 0;

  // Flagship state
  const [selectedModelId, setSelectedModelId] = useState<
    'iphone-15-pro-max-256' | 'iphone-15-pro-128'
  >('iphone-15-pro-max-256');
  const [selectedColorName, setSelectedColorName] = useState<string>(
    isFlagshipSeries ? 'Natural Titanium' : listing.color
  );
  const [selectedGrade, setSelectedGrade] = useState<ConfiguratorGradeKey>(
    (listing.cosmeticGrade as ConfiguratorGradeKey) === 'Grade A' ||
      (listing.cosmeticGrade as ConfiguratorGradeKey) === 'Grade B' ||
      (listing.cosmeticGrade as ConfiguratorGradeKey) === 'Grade C'
      ? (listing.cosmeticGrade as ConfiguratorGradeKey)
      : 'Grade B'
  );

  // Universal Category-Aware Multi-Variation State
  const [variantSelection, setVariantSelection] = useState<VariantSelectionState>({});
  const [variantNotice, setVariantNotice] = useState<string | undefined>(undefined);

  // Gallery, accessories, and expandable UI state
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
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
  const [submittedReviews, setSubmittedReviews] = useState<CustomerReview[]>([]);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewAuthor, setReviewAuthor] = useState<string>(reviewerName || 'Verified Customer');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSubmittedToast, setReviewSubmittedToast] = useState<boolean>(false);
  const [showAllReviews, setShowAllReviews] = useState<boolean>(false);

  useEffect(() => {
    if (reviewerName) {
      setReviewAuthor(reviewerName);
    }
  }, [reviewerName]);

  const sellerVendor = useMemo(
    () => vendors.find((v) => v.id === listing.sellerId),
    [vendors, listing.sellerId]
  );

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
    const flagship =
      listing.id === FLAGSHIP_IPHONE_15_PRO_MAX_LISTING.id ||
      listing.model.toLowerCase().includes('iphone 15 pro');
    const vars = flagship ? [] : getEffectiveListingVariations(listing);

    if (editingCartItem && editingCartItem.listing.id === listing.id) {
      if (flagship && editingCartItem.selectedVariation?.storage?.includes('128')) {
        setSelectedModelId('iphone-15-pro-128');
      } else {
        setSelectedModelId('iphone-15-pro-max-256');
      }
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
      setSelectedColorName(
        editingCartItem.selectedVariation?.color || editingCartItem.listing.color || 'Black'
      );
      const editGrade = editingCartItem.selectedVariation?.grade || editingCartItem.listing.cosmeticGrade;
      setSelectedGrade(
        editGrade === 'Grade A' || editGrade === 'Grade B' || editGrade === 'Grade C'
          ? editGrade
          : 'Grade B'
      );
      setSelectedAccessories(editingCartItem.selectedAccessories || []);
      setSelectedImageIndex(0);
      setHardwareBreakdownExpanded(false);
      setReturnPolicyExpanded(false);
      setWarrantyTermsExpanded(false);
      setVerificationExpanded(false);
      return;
    }

    setSelectedModelId('iphone-15-pro-max-256');
    const preferredVar =
      vars.find((v) => !v.disabled && getVariationAvailableStock(v) > 0) || vars[0];
    setVariantSelection(vars.length > 0 ? getInitialVariantSelection(listing, vars) : {});
    setVariantNotice(undefined);
    setSelectedColorName(
      flagship ? 'Natural Titanium' : preferredVar?.color || listing.color || 'Black'
    );
    const defaultGrade = preferredVar?.grade || listing.cosmeticGrade;
    setSelectedGrade(
      defaultGrade === 'Grade A' ||
        defaultGrade === 'Grade B' ||
        defaultGrade === 'Grade C'
        ? defaultGrade
        : 'Grade B'
    );
    setSelectedImageIndex(0);
    setSelectedAccessories([]);
    setHardwareBreakdownExpanded(false);
    setReturnPolicyExpanded(false);
    setWarrantyTermsExpanded(false);
    setVerificationExpanded(false);
    setOverviewExpanded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.id, editingCartItem?.id]);

  const activeFlagshipModel = useMemo(
    () =>
      IPHONE_15_PRO_MODELS.find((m) => m.id === selectedModelId) ||
      IPHONE_15_PRO_MODELS[0],
    [selectedModelId]
  );

  // Flagship color & grade config
  const flagshipColorOptions = useMemo<
    Array<{
      name: string;
      hex: string;
      images: string[];
      totalStock: number;
      flagshipConfig: ColorOptionConfig;
    }>
  >(() => {
    if (!isFlagshipSeries) return [];
    return activeFlagshipModel.colors.map((c) => ({
      name: c.name,
      hex: c.hex,
      images: c.images,
      totalStock: c.gradeStock['Grade C'] + c.gradeStock['Grade B'] + c.gradeStock['Grade A'],
      flagshipConfig: c,
    }));
  }, [isFlagshipSeries, activeFlagshipModel]);

  const activeFlagshipColor =
    flagshipColorOptions.find((c) => c.name.toLowerCase() === selectedColorName.toLowerCase()) ||
    flagshipColorOptions[0];

  const flagshipGradeOptions = useMemo(() => {
    if (!isFlagshipSeries || !activeFlagshipColor) return [];
    return buildFlagshipGradeOptions(activeFlagshipModel, activeFlagshipColor.flagshipConfig);
  }, [isFlagshipSeries, activeFlagshipColor, activeFlagshipModel]);

  const activeFlagshipGradeCard = useMemo(() => {
    if (!isFlagshipSeries) return null;
    const chosen = flagshipGradeOptions.find((g) => g.grade === selectedGrade);
    if (chosen && chosen.stock > 0) return chosen;
    return flagshipGradeOptions.find((g) => g.stock > 0) || chosen || flagshipGradeOptions[0];
  }, [isFlagshipSeries, flagshipGradeOptions, selectedGrade]);

  // Keep selectedGrade synced on flagship if user picks a color where previous grade is sold out
  useEffect(() => {
    if (!isFlagshipSeries) return;
    const exact = flagshipGradeOptions.find((g) => g.grade === selectedGrade);
    if (exact && exact.stock === 0) {
      const fallback = flagshipGradeOptions.find((g) => g.stock > 0);
      if (fallback) {
        setSelectedGrade(fallback.grade);
      }
    }
  }, [isFlagshipSeries, activeFlagshipColor?.name, selectedModelId, flagshipGradeOptions, selectedGrade]);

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
    if (isFlagshipSeries || isMultiVariation) return null;
    return buildGenuineUnitOption(listing, undefined);
  }, [isFlagshipSeries, isMultiVariation, listing]);

  const activeVariationMatch: ProductVariation | undefined =
    categoryVariantState?.matchedVariation;

  const activeMatchedUnit = categoryVariantState?.matchedUnit;

  // Unified active configuration facts
  const activeColorName = isFlagshipSeries
    ? activeFlagshipColor?.name || listing.color
    : categoryVariantState
    ? categoryVariantState.selection.color ||
      activeVariationMatch?.color ||
      listing.color
    : singleUnitConfig?.color || listing.color;

  const activeStorage = isFlagshipSeries
    ? activeFlagshipModel.storage
    : categoryVariantState
    ? categoryVariantState.selection.storage ||
      activeVariationMatch?.storage ||
      listing.storage ||
      listing.storageCapacity ||
      'Standard'
    : singleUnitConfig?.storage || listing.storage || listing.storageCapacity || 'Standard';

  const activeGradeKey: ConfiguratorGradeKey = isFlagshipSeries
    ? activeFlagshipGradeCard?.grade || 'Grade B'
    : categoryVariantState
    ? categoryVariantState.selection.grade ||
      activeMatchedUnit?.grade ||
      (listing.cosmeticGrade as ConfiguratorGradeKey) ||
      'Grade B'
    : singleUnitConfig?.grade || 'Grade B';

  const activeStock = isFlagshipSeries
    ? activeFlagshipGradeCard?.stock ?? 0
    : categoryVariantState
    ? activeVariationMatch
      ? getVariationAvailableStock(activeVariationMatch)
      : 0
    : singleUnitConfig
    ? Math.max(0, singleUnitConfig.stock - (listing.reservedQuantity ?? 0))
    : 0;

  const isSelectionIncomplete = Boolean(
    isMultiVariation && categoryVariantState && !categoryVariantState.isSelectionComplete
  );

  const canPurchaseSelection = isFlagshipSeries
    ? listing.status === 'Active' && activeStock > 0
    : categoryVariantState
    ? categoryVariantState.isPurchaseAllowed
    : listing.status === 'Active' && activeStock > 0;

  const activeDevicePrice = isFlagshipSeries
    ? activeFlagshipGradeCard?.price ?? listing.price
    : categoryVariantState
    ? activeMatchedUnit?.price ?? listing.price
    : singleUnitConfig?.price ?? listing.price;

  const activeRetailPrice = isFlagshipSeries
    ? activeFlagshipModel.retailReferencePrice
    : categoryVariantState
    ? activeMatchedUnit?.originalPrice || Math.round(activeDevicePrice * 1.25)
    : singleUnitConfig?.originalPrice || Math.round(activeDevicePrice * 1.25);

  const activeBatteryHealth = isFlagshipSeries
    ? activeFlagshipGradeCard?.batteryHealth ?? 0
    : categoryVariantState
    ? activeMatchedUnit?.batteryHealth ?? listing.batteryHealth ?? 0
    : singleUnitConfig?.batteryHealth ?? 0;

  const activeBatteryCycles =
    activeVariationMatch?.batteryCycles ??
    (listing.conditionReport as { batteryCycleCount?: number } | undefined)?.batteryCycleCount;

  const activeScreenOriginality = isFlagshipSeries
    ? activeFlagshipGradeCard?.screenOriginality || 'Original, verified'
    : categoryVariantState
    ? activeMatchedUnit?.screenOriginality || 'Original, verified'
    : singleUnitConfig?.screenOriginality || 'Original, verified';

  const activeFaceIdStatus = isFlagshipSeries
    ? activeFlagshipGradeCard?.faceIdStatus || 'Working'
    : categoryVariantState
    ? activeMatchedUnit?.faceIdStatus || 'Working'
    : singleUnitConfig?.faceIdStatus || 'Working';

  const activeCosmeticNotes = isFlagshipSeries
    ? activeFlagshipGradeCard?.cosmeticNotes || listing.cosmeticDescription
    : categoryVariantState
    ? activeMatchedUnit?.cosmeticNotes || listing.cosmeticDescription
    : singleUnitConfig?.cosmeticNotes || listing.cosmeticDescription;

  const activeTitle = isFlagshipSeries ? activeFlagshipModel.title : listing.title;

  const activeSelectionSummaryLabel = useMemo(() => {
    if (isFlagshipSeries) {
      return `${activeTitle} · ${activeColorName} · ${activeStorage} · ${formatCustomerConditionLabel(activeGradeKey)}`;
    }
    if (categoryVariantState) {
      const attrs = formatVariationAttributesSummary(
        activeVariationMatch
          ? { ...activeVariationMatch, category: listing.category }
          : { ...categoryVariantState.selection, category: listing.category },
        listing.category
      );
      return attrs ? `${listing.title} · ${attrs}` : listing.title;
    }
    return `${listing.title} · ${activeStorage} · ${activeColorName} · ${formatCustomerConditionLabel(activeGradeKey)}`;
  }, [
    isFlagshipSeries,
    activeTitle,
    categoryVariantState,
    activeVariationMatch,
    listing,
    activeColorName,
    activeStorage,
    activeGradeKey,
  ]);

  const galleryResolution = categoryVariantState?.gallery;

  const galleryImages = useMemo(() => {
    const imgs = isFlagshipSeries
      ? activeFlagshipColor?.images || listing.images
      : galleryResolution?.images?.length
      ? galleryResolution.images
      : listing.images;
    return imgs.length > 0 ? imgs : [''];
  }, [isFlagshipSeries, activeFlagshipColor, galleryResolution, listing.images]);

  const safeImageIndex = Math.min(selectedImageIndex, Math.max(0, galleryImages.length - 1));

  // Prioritize actual device photos first if present
  const orderedGalleryIndices = useMemo(() => {
    const actual: number[] = [];
    const rep: number[] = [];
    galleryImages.forEach((src, i) => {
      const isActual =
        Boolean(src) &&
        (src.startsWith('data:') ||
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
        activeGallerySrc.includes('actual') ||
        activeGallerySrc.includes('/assets/aistudio/'));
    return isActual ? 'Actual Unit Photo' : 'Representative Model Photo';
  }, [activeGallerySrc]);

  const modelRatingDisplay = isFlagshipSeries
    ? activeFlagshipModel.rating
    : typeof listing.modelRating === 'number' && listing.modelRating > 0
    ? listing.modelRating
    : null;
  const modelReviewCountDisplay = isFlagshipSeries
    ? activeFlagshipModel.reviewCount
    : typeof listing.modelReviewCount === 'number' && listing.modelReviewCount > 0
    ? listing.modelReviewCount
    : null;

  const liveTotalPrice = calculateConfiguredTotal(activeDevicePrice, selectedAccessories);

  const combinedDisclosedIssues = useMemo(() => {
    const rawIssues = isFlagshipSeries
      ? activeFlagshipGradeCard?.disclosedIssues || []
      : categoryVariantState
      ? activeMatchedUnit?.disclosedIssues || []
      : singleUnitConfig?.disclosedIssues || [];

    const list: { label: string; description: string }[] = [];
    const pushIssue = (label: string, description: string) => {
      if (!label) return;
      if (!list.some((x) => x.label.toLowerCase() === label.toLowerCase())) {
        list.push({ label, description });
      }
    };

    if (isFlagshipSeries) {
      rawIssues.forEach((issue) => {
        pushIssue(issue.label, sanitizeConditionText(issue.description));
      });
    } else {
      rawIssues.forEach((issue) => {
        const translated = toSimpleEnglish(issue.label);
        pushIssue(
          translated.label,
          sanitizeConditionText(issue.description || translated.explanation)
        );
      });
      if (listing.isWifiOnly) {
        const wifiTranslated = toSimpleEnglish('Wi-Fi Only');
        pushIssue(wifiTranslated.label, wifiTranslated.explanation);
      }
    }
    return list;
  }, [
    isFlagshipSeries,
    activeFlagshipGradeCard,
    categoryVariantState,
    activeMatchedUnit,
    singleUnitConfig,
    listing.isWifiOnly,
  ]);

  // Genuine Free Gift ONLY when eligible on the listing (never fabricated)
  const genuineFreeGift = useMemo(() => {
    if (isFlagshipSeries) {
      return {
        title: FLAGSHIP_SETUP_ACCESSORIES.screenProtectorGift.name,
        description: FLAGSHIP_SETUP_ACCESSORIES.screenProtectorGift.description,
        value: 5000,
        eligible: true,
        image: FLAGSHIP_SETUP_ACCESSORIES.screenProtectorGift.image,
      };
    }
    if (listing.freeGift?.eligible && listing.freeGift.title) {
      return {
        ...listing.freeGift,
        image: FLAGSHIP_SETUP_ACCESSORIES.screenProtectorGift.image,
      };
    }
    return null;
  }, [isFlagshipSeries, listing.freeGift]);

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
    const listingAddons = isFlagshipSeries
      ? [FLAGSHIP_SETUP_ACCESSORIES.charger]
      : listing.availableAccessories || [];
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
  }, [compatibleAccessories, listing, isFlagshipSeries]);

  const configuredVariation: ProductVariation | undefined = useMemo(() => {
    if (isFlagshipSeries && activeFlagshipGradeCard) {
      return buildConfiguredVariation({
        id: `cfg-${activeFlagshipModel.id}-${activeColorName
          .toLowerCase()
          .replace(/\s+/g, '-')}-${activeFlagshipGradeCard.grade
          .toLowerCase()
          .replace(/\s+/g, '')}`,
        color: activeColorName,
        storage: activeFlagshipModel.storage,
        ram: listing.ram,
        grade: activeFlagshipGradeCard.grade,
        price: activeFlagshipGradeCard.price,
        originalPrice: activeFlagshipModel.retailReferencePrice,
        stockQuantity: activeFlagshipGradeCard.stock,
        batteryHealth: activeFlagshipGradeCard.batteryHealth,
        images: galleryImages,
        disclosedFaults: combinedDisclosedIssues.map((i) => i.label),
        conditionSummary: activeFlagshipGradeCard.cosmeticNotes,
        simStatus: listing.simStatus || 'Unlocked (Physical + eSIM)',
      });
    }
    if (isMultiVariation && activeVariationMatch) {
      return {
        ...activeVariationMatch,
        images: galleryImages,
      };
    }
    // Single-configuration listing: do not emit a synthetic variation
    return undefined;
  }, [
    isFlagshipSeries,
    activeFlagshipGradeCard,
    activeFlagshipModel,
    activeColorName,
    listing.ram,
    listing.simStatus,
    galleryImages,
    combinedDisclosedIssues,
    isMultiVariation,
    activeVariationMatch,
  ]);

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

  const reviewPool = reviewsProp ?? [...submittedReviews, ...INITIAL_REVIEWS];
  const reviews = useMemo(
    () =>
      reviewPool.filter(
        (r) => r.listingId === listing.id || r.vendorId === listing.sellerId
      ),
    [reviewPool, listing.id, listing.sellerId]
  );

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
        model: isFlagshipSeries ? activeFlagshipModel.shortLabel : listing.model,
        chipset: isFlagshipSeries
          ? activeFlagshipModel.chipset
          : activeVariationMatch?.processor || listing.processor,
        screenSize: isFlagshipSeries
          ? activeFlagshipModel.screenSize
          : activeVariationMatch?.screenSize || listing.screenSize,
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
      isFlagshipSeries,
      activeFlagshipModel.shortLabel,
      activeFlagshipModel.chipset,
      activeFlagshipModel.screenSize,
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
      { label: 'Release Date', value: resolvedSpecs.releaseDate },
      { label: 'Connectivity / 5G', value: resolvedSpecs.connectivity },
      { label: 'Weight', value: resolvedSpecs.weight },
    ];
    if (resolvedSpecs.ram) {
      rows.push({ label: 'RAM / Memory', value: resolvedSpecs.ram });
    }
    for (const ex of resolvedSpecs.extras) {
      rows.push({ label: ex.label, value: ex.value });
    }
    return rows;
  }, [resolvedSpecs]);

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedComment = reviewComment.trim();
    if (trimmedComment.length < 4) {
      setReviewError('Please enter a short review before submitting.');
      return;
    }
    setReviewError(null);
    const newReview: CustomerReview = {
      id: `rev-user-${Date.now()}`,
      orderId: `pdp-review-${Date.now()}`,
      listingId: listing.id,
      vendorId: listing.sellerId,
      buyerName: reviewAuthor.trim() || 'Verified Customer',
      rating: reviewRating,
      criteriaRatings: {
        conditionAccuracy: reviewRating,
        deliverySpeed: reviewRating,
        communication: reviewRating,
        packaging: reviewRating,
      },
      comment: trimmedComment,
      verifiedPurchase: true,
      date: 'Just now',
    };
    if (onSubmitReview) {
      onSubmitReview(newReview);
    } else {
      setSubmittedReviews((prev) => [newReview, ...prev]);
    }
    setReviewComment('');
    setReviewRating(5);
    setReviewSubmittedToast(true);
    setTimeout(() => setReviewSubmittedToast(false), 3000);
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

  const handleAddToCartAction = () => {
    if (!canPurchaseSelection) return;
    if (isEditingThisCartItem && editingCartItem?.id && onSaveEditedCartItem) {
      onSaveEditedCartItem(
        editingCartItem.id,
        configuredListingForCart,
        selectedAccessories,
        configuredVariation
      );
      setJustAddedToast(true);
      setTimeout(() => setJustAddedToast(false), 2000);
      return;
    }
    onAddToCart(configuredListingForCart, selectedAccessories, configuredVariation);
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
                {listing.sellerRating.toFixed(1)} ({listing.sellerSalesCount} sales)
              </span>
            </div>

            <h1 className="text-lg font-semibold text-[#24212B] leading-snug">
              {activeTitle}
            </h1>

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
                className={`text-[11px] font-medium px-2 py-0.5 rounded-lg ${
                  activeStock > 0
                    ? 'text-[#238653] bg-[#ECFDF5] border border-[#A7F3D0]'
                    : 'text-[#C53030] bg-[#FFF5F5] border border-[#FED7D7]'
                }`}
              >
                {activeStock > 0 ? `${activeStock} ready` : 'Sold out'}
              </span>
            </div>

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
                  src={activeGallerySrc}
                  alt={`${activeTitle} - ${activeColorName}`}
                  category={listing.category}
                  className="w-full h-full object-contain bg-white p-3 transition-transform duration-300"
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
                      className="w-full h-full object-cover"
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
            {!isFlagshipSeries &&
              galleryResolution &&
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
                        {listing.sellerRating.toFixed(1)} ({listing.sellerSalesCount} sales)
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

                {/* Device Name + Optional Promo Callout */}
                <div className="space-y-2">
                  {(listing.promoBadge || matchedCampaign) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#24212B] text-white font-semibold">
                        {matchedCampaign?.title || listing.promoBadge}
                      </span>
                      {activeRetailPrice > activeDevicePrice && (
                        <span className="px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[#5B37B7] font-semibold tabular-nums">
                          Save {formatNaira(activeRetailPrice - activeDevicePrice)}
                        </span>
                      )}
                    </div>
                  )}
                  <h1 className="text-xl sm:text-2xl font-semibold text-[#24212B] leading-snug">
                    {activeTitle}
                  </h1>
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
                          ? 'text-[#238653] bg-[#ECFDF5] border border-[#A7F3D0]'
                          : 'text-[#C53030] bg-[#FFF5F5] border border-[#FED7D7]'
                      }`}
                    >
                      {isSelectionIncomplete
                        ? 'Select options below'
                        : activeStock > 0
                        ? `${activeStock} ready for dispatch`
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
              </div>
            </div>

            {/* 2. Configuration Selection Card (Immediately After Gallery & Header: Colour -> Options -> Condition) */}
            <div
              data-testid="pdp-configuration-selector"
              className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5"
            >
              {/* MODE A: FLAGSHIP iPhone 15 Pro Series (Colour -> Storage/Model -> Condition) */}
              {isFlagshipSeries && activeFlagshipColor && activeFlagshipGradeCard && (
                <>
                  {/* Color Swatches First */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#24212B]">
                        Choose Your Colour:{' '}
                        <span className="font-normal text-[#716B7B]">{activeColorName}</span>
                      </span>
                      <span className="text-[#716B7B] tabular-nums">
                        {flagshipGradeOptions.reduce((s, g) => s + g.stock, 0)} available
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {flagshipColorOptions.map((c) => {
                        const isSelected =
                          c.name.toLowerCase() === activeColorName.toLowerCase();
                        return (
                          <button
                            key={c.name}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSelectedColorName(c.name);
                              setSelectedImageIndex(0);
                            }}
                            className={`rounded-full px-3 py-2 flex items-center gap-2 text-xs font-medium min-h-[42px] ${
                              isSelected
                                ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#24212B]'
                                : 'border border-[#EAE6F0] bg-white text-[#24212B] hover:border-[#B796FE]'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="w-4 h-4 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: c.hex }}
                            />
                            <span>{c.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Storage / Model Switcher */}
                  <div className="space-y-2 pt-3 border-t border-[#EAE6F0]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#24212B]">
                        Choose Your Storage:{' '}
                        <span className="font-normal text-[#716B7B]">
                          {activeFlagshipModel.storage}
                        </span>
                      </span>
                      <span className="text-[#716B7B]">{activeFlagshipModel.chipset}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {IPHONE_15_PRO_MODELS.map((model) => {
                        const active = model.id === activeFlagshipModel.id;
                        return (
                          <button
                            key={model.id}
                            type="button"
                            onClick={() => {
                              setSelectedModelId(model.id);
                              setSelectedImageIndex(0);
                            }}
                            className={`p-3 rounded-xl text-left transition-all min-h-[54px] ${
                              active
                                ? 'border-2 border-[#A981FF] bg-[#F5F0FF]/50'
                                : 'border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#B796FE]'
                            }`}
                          >
                            <div className="text-xs font-semibold text-[#24212B]">
                              {model.shortLabel}
                            </div>
                            <div className="text-[11px] text-[#716B7B] mt-0.5 tabular-nums">
                              From {formatNaira(model.baseGradeCPrice)} ·{' '}
                              {model.screenSize.split(' ')[0]}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Condition Selector */}
                  <div className="space-y-2.5 pt-3 border-t border-[#EAE6F0]">
                    <div>
                      <h2 className="text-sm font-semibold text-[#24212B]">
                        Choose Your Condition
                      </h2>
                      <p className="text-xs text-[#716B7B] mt-0.5">
                        Cosmetic appearance varies by condition; technical limitations are disclosed per unit.
                      </p>
                    </div>
                    <div className="space-y-2">
                      {flagshipGradeOptions.map((option) => {
                        const isSelected = activeFlagshipGradeCard.grade === option.grade;
                        const isSoldOut = option.stock <= 0;
                        return (
                          <button
                            key={option.grade}
                            type="button"
                            disabled={isSoldOut}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSelectedGrade(option.grade);
                              setSelectedImageIndex(0);
                            }}
                            className={`w-full p-3.5 rounded-xl text-left flex items-center justify-between gap-3 min-h-[60px] ${
                              isSelected
                                ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                                : isSoldOut
                                ? 'border border-[#EAE6F0] bg-[#FAF8F4] opacity-55 cursor-not-allowed'
                                : 'border border-[#EAE6F0] bg-white hover:border-[#B796FE]'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-[#24212B]">
                                  {option.badgeLabel || formatCustomerConditionLabel(option.grade)}
                                </span>
                                <span className="text-[11px] text-[#716B7B]">
                                  · {option.batteryHealth}% battery
                                </span>
                              </div>
                              <p className="text-xs text-[#716B7B]">{option.description}</p>
                            </div>
                            <div className="text-right shrink-0">
                              {isSoldOut ? (
                                <span className="inline-block px-2.5 py-1 rounded-lg bg-[#EAE6F0] text-[#716B7B] text-xs font-medium">
                                  Sold out
                                </span>
                              ) : (
                                <>
                                  <div className="text-sm font-semibold text-[#24212B] tabular-nums">
                                    {formatNaira(option.price)}
                                  </div>
                                  <div className="text-[11px] text-[#716B7B] tabular-nums">
                                    {option.stock} left
                                  </div>
                                </>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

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
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={soldOutEverywhere}
                                  aria-pressed={isSelected}
                                  data-testid={`pdp-color-swatch-${opt.value
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]+/g, '-')}`}
                                  onClick={() => handleSelectAxisOption(ax.key, opt.value)}
                                  className={`rounded-full px-3 py-2 flex items-center gap-2 text-xs font-medium min-h-[42px] transition-all ${
                                    isSelected
                                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#24212B]'
                                      : soldOutEverywhere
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
                              const unit = opt.unitOption;
                              const cycles = unit?.variation?.batteryCycles;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={isSoldOut}
                                  aria-pressed={isSelected}
                                  data-testid={`pdp-grade-pill-${opt.value
                                    .replace(/\s+/g, '-')
                                    .toLowerCase()}`}
                                  onClick={() => handleSelectAxisOption('grade', opt.value)}
                                  className={`w-full p-3.5 rounded-xl text-left flex items-center justify-between gap-3 min-h-[58px] transition-all ${
                                    isSelected
                                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                                      : isSoldOut
                                      ? 'border border-[#EAE6F0] bg-[#FAF8F4] opacity-55 cursor-not-allowed'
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
                                      <span className="inline-block px-2.5 py-1 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] text-xs font-medium">
                                        Sold out
                                      </span>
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
                            const disabled = isUnavailableInPrior || isSoldOut;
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
                </>
              )}

              {/* MODE C: SINGLE-UNIT / FIXED CONFIGURATION (No Fabricated Upgrades) */}
              {!isFlagshipSeries && !isMultiVariation && singleUnitConfig && (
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
                        onClick={onOpenInspectionEducationModal}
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
                      effectiveFunctionalStatus === 'Fully Functional'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#238653]'
                        : effectiveFunctionalStatus === 'Not Tested'
                        ? 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'
                        : 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    }`}
                  >
                    {effectiveFunctionalStatus}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    <span className="text-[10px] text-[#716B7B] block">Battery Health</span>
                    <span
                      className={`font-semibold mt-0.5 block tabular-nums ${
                        batteryReplaced ? 'text-[#D9534F]' : 'text-[#24212B]'
                      }`}
                    >
                      {isPhone || isLaptop
                        ? activeBatteryHealth > 0
                          ? `${activeBatteryHealth}%${batteryReplaced ? ' (Replaced)' : ''}${
                              activeBatteryCycles ? ` · ${activeBatteryCycles} cycles` : ''
                            }`
                          : 'Not reported'
                        : listing.batteryEstimatedHours ||
                          listing.batteryAssessmentType ||
                          'Not applicable'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    <span className="text-[10px] text-[#716B7B] block">SIM &amp; Network</span>
                    <span
                      className={`font-semibold mt-0.5 block truncate ${
                        simRestriction.type !== 'unlocked' ? 'text-[#D9534F]' : 'text-[#24212B]'
                      }`}
                    >
                      {simRestriction.label}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    <span className="text-[10px] text-[#716B7B] block">Screen</span>
                    <span
                      className={`font-semibold mt-0.5 block truncate ${
                        screenReplaced ? 'text-[#D9534F]' : 'text-[#24212B]'
                      }`}
                    >
                      {screenReplaced ? 'Replaced (tested)' : activeScreenOriginality}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                    <span className="text-[10px] text-[#716B7B] block">Repairs</span>
                    <span className="font-semibold text-[#24212B] mt-0.5 block truncate" title={repairSummaryText}>
                      {repairSummaryText}
                    </span>
                  </div>
                </div>

                {/* Single Plain-English Condition & Appearance Statement */}
                <div
                  data-testid="pdp-condition-statement"
                  className={`p-3 rounded-xl border text-xs leading-relaxed ${
                    worksLikeNewAllowed
                      ? 'bg-[#ECFDF5]/60 border-[#A7F3D0] text-[#24212B]'
                      : effectiveFunctionalStatus === 'Not Tested'
                      ? 'bg-[#FEF3C7]/60 border-[#FDE68A] text-[#92400E]'
                      : 'bg-[#FFF5F5] border-[#FED7D7] text-[#24212B]'
                  }`}
                >
                  <p className="font-medium text-[#24212B]">{conditionStatement}</p>
                  {activeCosmeticNotes && (
                    <p className="text-[11px] text-[#4A4356] mt-1">
                      {sanitizeVendorFreeText(activeCosmeticNotes, worksLikeNewAllowed).cleaned}
                    </p>
                  )}
                </div>
              </section>
            </div>

            {/* 6. Consolidated What's Included & Optional Compatible Accessories */}
            {(genuineFreeGift ||
              listing.structuredDescription?.includedItems ||
              (listing.bundleItems && listing.bundleItems.length >= 2) ||
              consolidatedAccessoryOptions.sameVendor.length > 0 ||
              consolidatedAccessoryOptions.crossVendor.length > 0) && (
              <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
                {/* Consolidated What's Included */}
                {(genuineFreeGift ||
                  listing.structuredDescription?.includedItems ||
                  (listing.bundleItems && listing.bundleItems.length >= 2)) && (
                  <div className="space-y-2.5">
                    <h2 className="text-sm font-semibold text-[#24212B]">What’s Included</h2>
                    {listing.structuredDescription?.includedItems && (
                      <p className="text-xs text-[#4A4356]">
                        {listing.structuredDescription.includedItems}
                      </p>
                    )}

                    {/* Bundle Items (if Combo Deal) */}
                    {listing.bundleItems && listing.bundleItems.length >= 2 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {listing.bundleItems.map((bi, bIdx) => (
                          <div
                            key={`${bi.listingId}-${bIdx}`}
                            className="flex items-center gap-2 p-2 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]"
                          >
                            <SmartImage
                              src={bi.image}
                              alt={bi.title}
                              category={listing.category}
                              className="w-10 h-10 rounded-lg object-contain shrink-0 bg-white"
                            />
                            <div className="min-w-0 text-xs">
                              <div className="font-medium text-[#24212B] truncate">{bi.title}</div>
                              <div className="text-[11px] text-[#716B7B] tabular-nums">
                                Value: {formatNaira(bi.price)}
                              </div>
                            </div>
                          </div>
                        ))}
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
                )}

                {/* Optional Compatible Accessories (Same-Vendor First, Non-Intrusive) */}
                {(consolidatedAccessoryOptions.sameVendor.length > 0 ||
                  consolidatedAccessoryOptions.crossVendor.length > 0) && (
                  <div
                    data-testid="pdp-compatible-accessories"
                    className={`space-y-2.5 ${
                      genuineFreeGift ||
                      listing.structuredDescription?.includedItems ||
                      (listing.bundleItems && listing.bundleItems.length >= 2)
                        ? 'pt-3 border-t border-[#EAE6F0]'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[#24212B]">
                        Optional Compatible Accessories
                      </h2>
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
            )}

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
                          {isFlagshipSeries
                            ? `${activeFlagshipModel.screenSize}, ${activeFlagshipModel.chipset}, ${activeStorage} storage, Unlocked.`
                            : listing.structuredDescription.specsSummary}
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
                      {listing.sellerRating} ★ · {listing.sellerSalesCount} completed sales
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
                  {reviews.length === 0
                    ? 'Be the first to review this unit'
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

          {/* Interactive Write a Review Form */}
          <form
            data-testid="pdp-write-review-form"
            onSubmit={handleReviewSubmit}
            className="p-4 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#24212B]">Write a Buyer Review</span>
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#716B7B] mb-1">
                  Your Name
                </label>
                <input
                  type="text"
                  value={reviewAuthor}
                  onChange={(e) => setReviewAuthor(e.target.value)}
                  placeholder="Your name"
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#716B7B] mb-1">
                  Review Comment
                </label>
                <textarea
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share how condition, battery health, and delivery matched the listing..."
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF]"
                />
              </div>
            </div>

            {reviewError && <p className="text-[11px] text-[#C53030] font-medium">{reviewError}</p>}
            {reviewSubmittedToast && (
              <p className="text-[11px] text-[#238653] font-semibold">
                Thank you — your review is now live on this device page.
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                data-testid="pdp-submit-review-btn"
                className="px-4 py-2 rounded-xl bg-[#24212B] hover:bg-[#3A3545] text-white font-semibold transition-colors min-h-[38px]"
              >
                Submit Review
              </button>
            </div>
          </form>

          {/* Reviews Cards */}
          {reviews.length === 0 ? (
            <p className="text-xs text-[#716B7B]">
              No buyer reviews for this unit yet. Every order includes a {inspectionHours}-hour post-delivery inspection window.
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2.5 sm:gap-4">
          <div className="hidden md:flex flex-col min-w-0">
            <span className="text-xs font-semibold text-[#24212B] truncate">
              {activeSelectionSummaryLabel}
            </span>
            <span className="text-[11px] text-[#716B7B]">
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

          <div className="flex items-center gap-2 sm:gap-2.5 w-full md:w-auto flex-1 md:flex-initial justify-end min-w-0">
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(listing.id)}
                aria-label={isSaved ? 'Remove from saved watchlist' : 'Save to watchlist'}
                aria-pressed={isSaved}
                className={`p-3 rounded-xl border transition-colors shrink-0 min-w-[46px] min-h-[46px] flex items-center justify-center ${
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
              onClick={() => onMessageSeller(configuredListingForCart)}
              className="px-2.5 sm:px-3.5 py-3 rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] hover:border-[#A981FF] text-xs font-medium text-[#24212B] inline-flex items-center justify-center gap-1.5 shrink-0 min-h-[46px] whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4 text-[#A981FF] shrink-0" />
              <span className="hidden sm:inline">Chat with Vendor</span>
              <span className="sm:hidden">Chat</span>
            </button>

            <button
              type="button"
              disabled={!canPurchaseSelection}
              onClick={handleAddToCartAction}
              data-testid="sticky-add-to-cart"
              className="flex-1 min-w-0 md:min-w-[210px] bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-medium py-3 px-3 sm:px-4 rounded-xl text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-colors min-h-[46px] tabular-nums whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              {isSelectionIncomplete ? (
                <span>Select Options</span>
              ) : activeStock <= 0 ? (
                <span>Sold Out</span>
              ) : isEditingThisCartItem ? (
                <>
                  <span className="sm:hidden">
                    {justAddedToast ? 'Saved' : 'Save Changes'}
                  </span>
                  <span className="hidden sm:inline truncate">
                    {justAddedToast
                      ? 'Cart Updated'
                      : `Save Cart Changes — ${formatNaira(liveTotalPrice)}`}
                  </span>
                </>
              ) : (
                <>
                  <span className="sm:hidden">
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
                onBuyNow(configuredListingForCart, selectedAccessories, configuredVariation);
              }}
              data-testid="sticky-buy-now"
              className="px-3 sm:px-4 py-3 rounded-xl border-2 border-[#A981FF] bg-[#F5F0FF] hover:bg-[#D0BCFC]/40 disabled:opacity-40 text-[#24212B] font-semibold text-xs sm:text-sm inline-flex items-center justify-center shrink-0 min-h-[46px] whitespace-nowrap"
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
    </div>
  );
};

export default ProductDetailsView;
