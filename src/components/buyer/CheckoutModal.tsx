import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ArrowLeft,
  Lock,
  AlertOctagon,
  MessageSquare,
  Smartphone,
  Info,
  RefreshCw,
  Clock,
  ChevronRight,
  Gift,
  EyeOff,
  ExternalLink,
  CheckCircle2,
  ShieldCheck,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import {
  DeliverToMe3DIcon,
  DeliveryTruck3DIcon,
  GiftBox3DIcon,
  InStorePickup3DIcon,
  PaymentCard3DIcon,
  PromoTag3DIcon,
  ProtectedBag3DIcon,
  ProtectionShield3DIcon,
  VendorStore3DIcon,
} from '../common/UrPlug3DIcons';
import { formatCustomerConditionLabel } from '../../utils/deviceSpecs';
import { formatVariationAttributesSummary } from '../../utils/productConfig';
import { resolveListingPackageContents } from '../../utils/packageContents';
import {
  AccessoryItem,
  CartItem,
  CustomerAddress,
  DeliveryConfig,
  DeliveryMethod,
  DemoRole,
  DeviceListing,
  GiftOrderDetails,
  GiftSenderVisibility,
  NinThresholdConfig,
  Order,
  ParentOrderRecord,
  PlatformFeeConfig,
  ProductVariation,
  ThirdPartyPayerDeclaration,
  VendorStorefront,
} from '../../types/marketplace';
import {
  calculateMultiVendorCheckoutQuote,
  DEFAULT_NIN_THRESHOLD_NAIRA,
  DEMO_OTP_CODE,
  formatNaira,
  generateRandomUrlToken,
  isValidNigerianPhone,
  MAX_CHECKOUT_DELIVERY_FEE,
  MAX_GIFT_MESSAGE_LENGTH,
  sanitizeGiftMessage,
  sha256Hex,
  validateGiftOrderDetails,
  verifySimulatedOtp,
} from '../../utils/marketplace';
import { createMultiVendorOrdersFromCheckout } from '../../utils/transactionEngine';
import { createInitialMarketplaceState } from '../../data/marketplaceCatalog';
import { toSimpleEnglish } from '../../utils/simpleEnglish';
import { filterActualDisclosedIssues } from '../../utils/deviceCondition';
import { NIGERIA_ALL_STATES } from '../../utils/nigerianStates';
import { formatEstimatedDeliveryWindow, formatPreorderSourcingLabel } from '../../utils/preorderEngine';
import { usePreferredDeliveryLocation } from '../../hooks/usePreferredDeliveryLocation';
import {
  CampaignCheckoutEvaluation,
  cancelPaymentSessionApi,
  confirmNinIdentityApi,
  fetchAuthoritativeQuote,
  fetchCampaignCheckoutQuoteApi,
  initializeCheckoutPayment,
  reportNinMismatchApi,
  submitNinVerificationApi,
  verifyCheckoutPayment,
} from '../../utils/apiClient';
import { SmartImage } from '../common/SmartImage';

export interface CheckoutDraftState {
  deliveryMethod: DeliveryMethod;
  fullName: string;
  phone: string;
  street: string;
  city: string;
  stateName: string;
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBackToShopping?: () => void;
  viewerRole?: DemoRole;
  isDemoMode?: boolean;
  draft?: CheckoutDraftState;
  onDraftChange?: (next: CheckoutDraftState) => void;
  onQuickOtpComplete?: (details: { name: string; phone: string }) => void;
  cartItems: CartItem[];
  directListing: DeviceListing | null;
  directAccessories: AccessoryItem[];
  directVariation: ProductVariation | null;
  directUnitId?: string | null;
  listings?: DeviceListing[];
  vendors?: VendorStorefront[];
  feeConfig?: PlatformFeeConfig;
  deliveryConfig?: DeliveryConfig;
  ninThresholdConfig?: NinThresholdConfig;
  customerNinStatus?: string;
  customerVerifiedLegalName?: string | null;
  onProfileSync?: () => void;
  savedAddresses?: CustomerAddress[];
  onSaveAddress?: (address: CustomerAddress) => void;
  inspectionHours?: number;
  buyerInfo: {
    id: string;
    name: string;
    email: string;
    phone: string;
    state?: string;
  };
  onMultiVendorOrderCompleted?: (payload: {
    parentOrder: ParentOrderRecord;
    childOrders: Order[];
    isDirectBuyNow: boolean;
  }) => { conversationIds: string[]; primaryOrderId: string };
  onOpenOrderChat: (conversationId: string) => void;
  onViewOrderDetail?: (orderId: string) => void;
  onOpenGiftRecipientPortal?: (orderId: string, recipientToken?: string) => void;
  onOpenFeeInfo?: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  onBackToShopping,
  viewerRole = 'buyer',
  isDemoMode = false,
  draft,
  onDraftChange,
  onQuickOtpComplete,
  cartItems,
  directListing,
  directAccessories,
  directVariation,
  directUnitId,
  listings = [],
  vendors = [],
  feeConfig,
  deliveryConfig,
  ninThresholdConfig,
  customerNinStatus,
  customerVerifiedLegalName,
  onProfileSync,
  savedAddresses = [],
  onSaveAddress,
  inspectionHours = 24,
  buyerInfo,
  onMultiVendorOrderCompleted,
  onOpenOrderChat,
  onViewOrderDetail,
  onOpenGiftRecipientPortal,
  onOpenFeeInfo,
}) => {
  void onOpenFeeInfo;
  const defaultSavedAddr = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];

  const [localDeliveryMethod, setLocalDeliveryMethod] = useState<DeliveryMethod>('usedright_delivery');
  const [localFullName, setLocalFullName] = useState(defaultSavedAddr?.fullName || buyerInfo.name);
  const [localPhone, setLocalPhone] = useState(
    viewerRole === 'visitor' ? '' : defaultSavedAddr?.phone || buyerInfo.phone
  );
  const [localStreet, setLocalStreet] = useState(
    defaultSavedAddr?.street || '14 Admiralty Way, Lekki Phase 1'
  );
  const [localCity, setLocalCity] = useState(defaultSavedAddr?.city || 'Lagos Island');
  const [localStateName, setLocalStateName] = useState(
    defaultSavedAddr?.state || buyerInfo.state || 'Lagos State'
  );
  const [selectedAddressId, setSelectedAddressId] = useState<string>(defaultSavedAddr?.id || 'custom');
  const [landmark, setLandmark] = useState(defaultSavedAddr?.landmark || '');

  // Send as a Gift mode & privacy configuration
  const [isGiftOrder, setIsGiftOrder] = useState(false);
  const [giftDeliveryInstructions, setGiftDeliveryInstructions] = useState('');
  const [giftMessage, setGiftMessage] = useState('');
  const [giftOccasion, setGiftOccasion] = useState('Birthday');
  const [giftSenderVisibility, setGiftSenderVisibility] = useState<GiftSenderVisibility>('show_name');
  const [giftSenderDisplayName, setGiftSenderDisplayName] = useState(buyerInfo.name);
  const [giftError, setGiftError] = useState<string | null>(null);

  // Payment-payer separation ("Who will make this payment?")
  const [expectedPayerType, setExpectedPayerType] = useState<'self' | 'someone_else'>('self');
  const [declaredPayerName, setDeclaredPayerName] = useState('');

  // Conditional NIN verification dialog state (orders >= thresholdNaira only)
  const [showNinModal, setShowNinModal] = useState(false);
  const [ninInput, setNinInput] = useState('');
  const [showNinChars, setShowNinChars] = useState(false);
  const [ninConsentChecked, setNinConsentChecked] = useState(false);
  const [ninBusy, setNinBusy] = useState(false);
  const [ninError, setNinError] = useState<string | null>(null);
  const [ninPendingNameConfirm, setNinPendingNameConfirm] = useState<string | null>(null);
  const [ninMismatchReported, setNinMismatchReported] = useState(false);
  const [verifiedNinThisSession, setVerifiedNinThisSession] = useState(false);

  const deliveryMethod = draft?.deliveryMethod ?? localDeliveryMethod;
  const fullName = draft?.fullName ?? localFullName;
  const phone = draft?.phone ?? localPhone;
  const street = draft?.street ?? localStreet;
  const city = draft?.city ?? localCity;
  const stateName = draft?.stateName ?? localStateName;

  const updateField = (patch: Partial<CheckoutDraftState>) => {
    const next: CheckoutDraftState = {
      deliveryMethod,
      fullName,
      phone,
      street,
      city,
      stateName,
      ...patch,
    };
    if (onDraftChange) {
      onDraftChange(next);
    } else {
      if (patch.deliveryMethod !== undefined) setLocalDeliveryMethod(patch.deliveryMethod);
      if (patch.fullName !== undefined) setLocalFullName(patch.fullName);
      if (patch.phone !== undefined) setLocalPhone(patch.phone);
      if (patch.street !== undefined) setLocalStreet(patch.street);
      if (patch.city !== undefined) setLocalCity(patch.city);
      if (patch.stateName !== undefined) setLocalStateName(patch.stateName);
    }
  };

  useEffect(() => {
    if (isOpen && viewerRole !== 'visitor' && defaultSavedAddr && (!draft?.street || !draft?.phone)) {
      setSelectedAddressId(defaultSavedAddr.id);
      updateField({
        fullName: draft?.fullName || defaultSavedAddr.fullName,
        phone: draft?.phone || defaultSavedAddr.phone,
        street: draft?.street || defaultSavedAddr.street,
        city: draft?.city || defaultSavedAddr.city,
        stateName: draft?.stateName || defaultSavedAddr.state,
      });
      setLandmark(defaultSavedAddr.landmark || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, viewerRole]);

  // Simulated 4-digit SMS OTP Popup State for visitors
  const [otpVerified, setOtpVerified] = useState(false);
  const [showOtpPopup, setShowOtpPopup] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);

  // Payment Simulator & Idempotency State
  const [demoOutcome, setDemoOutcome] = useState<'success' | 'pending' | 'failed' | 'cancelled'>('success');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(
    `idem-${Date.now()}-${Math.floor(Math.random() * 10000)}`
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingRef, setPendingRef] = useState<string | null>(null);
  const [bachsCheckoutUrl, setBachsCheckoutUrl] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Promo Code & Non-Withdrawable Promotional Credits State
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [applyPromoCredits, setApplyPromoCredits] = useState(false);
  const [campaignEval, setCampaignEval] = useState<CampaignCheckoutEvaluation | null>(null);
  const [promoQuoteLoading, setPromoQuoteLoading] = useState(false);
  const [showServiceFeeWhy, setShowServiceFeeWhy] = useState(false);
  const { location: preferredLoc } = usePreferredDeliveryLocation();
  const [checkoutBatchQuotes, setCheckoutBatchQuotes] = useState<Record<string, any>>({});
  const [serverQuoteState, setServerQuoteState] = useState<{
    deliveryPricingMode?: string;
    destinationState?: string | null;
    deliveryFeeTotal?: number;
    totalAmount?: number;
    unavailableDestinations: Array<{ vendorId: string; vendorName: string; reason: string }>;
    unconfiguredPreorderVendors?: Array<{ vendorId: string; vendorName: string; reason: string }>;
  } | null>(null);

  const [completedResult, setCompletedResult] = useState<{
    parentOrder: ParentOrderRecord;
    childOrders: Order[];
    conversationIds: string[];
    primaryOrderId: string;
  } | null>(null);

  const effectiveCartItems: CartItem[] = useMemo(() => {
    if (directListing) {
      return [
        {
          id: `buy-now-${directListing.id}`,
          listing: directListing,
          selectedVariation: directVariation || undefined,
          selectedUnitId: directUnitId || undefined,
          quantity: 1,
          selectedAccessories: directAccessories || [],
          includedFreeGift: directListing.freeGift,
        },
      ];
    }
    return cartItems;
  }, [directListing, directVariation, directUnitId, directAccessories, cartItems]);

  const checkoutListingIdsKey = useMemo(
    () =>
      Array.from(new Set(effectiveCartItems.map((it) => it.listing?.id).filter(Boolean)))
        .sort()
        .join(','),
    [effectiveCartItems]
  );

  useEffect(() => {
    if (!isOpen || !checkoutListingIdsKey || !stateName) return;
    let active = true;
    fetch('/api/delivery/quotes/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        destinationState: stateName || preferredLoc.state || 'Lagos State',
        destinationCity: city || preferredLoc.city || null,
        listingIds: checkoutListingIdsKey.split(','),
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.quotesByListingId) {
          setCheckoutBatchQuotes(data.quotesByListingId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, checkoutListingIdsKey, stateName, city, preferredLoc.state, preferredLoc.city]);

  const quote = useMemo(
    () =>
      calculateMultiVendorCheckoutQuote({
        cartItems: effectiveCartItems,
        deliveryMethod,
        listings,
        vendors,
        feeConfig,
        deliveryConfig,
        isDemo: isDemoMode,
      }),
    [effectiveCartItems, deliveryMethod, listings, vendors, feeConfig, deliveryConfig, isDemoMode]
  );

  useEffect(() => {
    if (!isOpen || effectiveCartItems.length === 0) return;
    let cancelled = false;
    setPromoQuoteLoading(true);
    const destState = deliveryMethod === 'physical_pickup' ? undefined : stateName || undefined;
    const destCity = deliveryMethod === 'physical_pickup' ? undefined : city || undefined;
    void Promise.all([
      fetchCampaignCheckoutQuoteApi({
        cartItems: effectiveCartItems,
        deliveryMethod,
        promoCode: appliedPromoCode,
        applyPromoCredits,
      }),
      fetchAuthoritativeQuote({
        cartItems: effectiveCartItems,
        deliveryMethod,
        destinationState: destState,
        destinationCity: destCity,
        promoCode: appliedPromoCode,
        applyPromoCredits,
      }),
    ])
      .then(([campRes, authRes]) => {
        if (cancelled) return;
        if (campRes.ok && campRes.data?.evaluation) {
          setCampaignEval(campRes.data.evaluation);
        }
        if (authRes.ok && authRes.data?.quote) {
          const q = authRes.data.quote;
          setServerQuoteState({
            deliveryPricingMode: authRes.data.deliveryPricingMode || q.deliveryPricingMode,
            destinationState: authRes.data.destinationState || q.destinationState || destState || null,
            deliveryFeeTotal: q.deliveryFeeTotal,
            totalAmount: q.totalAmount,
            unavailableDestinations:
              authRes.data.unavailableDestinations || q.unavailableDestinations || [],
            unconfiguredPreorderVendors:
              authRes.data.unconfiguredPreorderVendors || q.unconfiguredPreorderVendors || [],
          });
        } else {
          setServerQuoteState(null);
        }
      })
      .finally(() => {
        if (!cancelled) setPromoQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, effectiveCartItems, deliveryMethod, stateName, city, appliedPromoCode, applyPromoCredits]);

  if (!isOpen) return null;
  if (!completedResult && effectiveCartItems.length === 0) return null;

  const isGuestSession = viewerRole === 'visitor' && !otpVerified;
  const effectiveQuote = campaignEval?.recalculatedQuote || quote;
  const unavailableDestinations =
    deliveryMethod === 'physical_pickup'
      ? []
      : serverQuoteState?.unavailableDestinations || [];
  const hasUnavailableDestination = unavailableDestinations.length > 0;
  const unconfiguredPreorderVendors =
    deliveryMethod === 'physical_pickup'
      ? []
      : serverQuoteState?.unconfiguredPreorderVendors || [];
  const hasUnconfiguredPreorderDispatch = unconfiguredPreorderVendors.length > 0;
  const isVendorManagedDelivery =
    deliveryMethod !== 'physical_pickup' &&
    serverQuoteState?.deliveryPricingMode === 'vendor_managed' &&
    typeof serverQuoteState.deliveryFeeTotal === 'number';
  const displayedDeliveryFeeTotal = isVendorManagedDelivery
    ? serverQuoteState!.deliveryFeeTotal!
    : quote.deliveryFeeTotal;
  const deliveryFeeDelta = isVendorManagedDelivery
    ? displayedDeliveryFeeTotal - quote.deliveryFeeTotal
    : 0;
  const basePayableNaira = campaignEval ? campaignEval.finalPayableNaira : effectiveQuote.totalAmount;
  const finalPayableNaira = Math.max(0, basePayableNaira + deliveryFeeDelta);
  const ninThresholdNaira = ninThresholdConfig?.thresholdNaira ?? DEFAULT_NIN_THRESHOLD_NAIRA;
  const ninThresholdEnabled = ninThresholdConfig?.enabled !== false;
  const isAlreadyNinVerified =
    verifiedNinThisSession ||
    customerNinStatus === 'verified' ||
    customerNinStatus === 'passed';
  const requiresNinVerification =
    ninThresholdEnabled && finalPayableNaira >= ninThresholdNaira && !isAlreadyNinVerified;

  const disclosedIssues = filterActualDisclosedIssues(
    Array.from(
      new Set(
        effectiveCartItems.flatMap((it) =>
          it.selectedVariation
            ? it.selectedVariation.disclosedFaults || []
            : it.listing.disclosedFaults || []
        )
      )
    )
  );

  const handleSelectSavedAddress = (addrId: string) => {
    setSelectedAddressId(addrId);
    setAddressError(null);
    const addr = savedAddresses.find((a) => a.id === addrId);
    if (addr) {
      updateField({
        fullName: addr.fullName,
        phone: addr.phone,
        street: addr.street,
        city: addr.city,
        stateName: addr.state,
      });
      setLandmark(addr.landmark || '');
    }
  };

  const handleRequestOtp = () => {
    if (!isValidNigerianPhone(phone)) {
      setPhoneError('Enter a valid Nigerian phone number.');
      return;
    }
    setPhoneError(null);
    setOtpInput('');
    setOtpError(null);
    setShowOtpPopup(true);
  };

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifySimulatedOtp(otpInput)) {
      setOtpError(`Invalid code. Enter the demo SMS code ${DEMO_OTP_CODE}.`);
      return;
    }
    setOtpError(null);
    setOtpVerified(true);
    setShowOtpPopup(false);
    onQuickOtpComplete?.({
      name: fullName.trim() || 'Verified Customer',
      phone: phone.trim(),
    });
  };

  const finalizeVerifiedOrder = (parentOrder: ParentOrderRecord, childOrders: Order[]) => {
    const syncInfo = onMultiVendorOrderCompleted?.({
      parentOrder,
      childOrders,
      isDirectBuyNow: Boolean(directListing),
    });
    setCompletedResult({
      parentOrder,
      childOrders,
      conversationIds: syncInfo?.conversationIds || [],
      primaryOrderId: syncInfo?.primaryOrderId || childOrders[0]?.id || '',
    });
  };

  const executePaymentSubmission = async (skipNinGate = false) => {
    setPaymentError(null);
    setAddressError(null);

    if (!isValidNigerianPhone(phone)) {
      setPhoneError('Enter a valid Nigerian phone number.');
      return;
    }
    setPhoneError(null);

    if (expectedPayerType === 'someone_else' && declaredPayerName.trim().length < 2) {
      setPaymentError("Enter the payer's full name as it appears on their payment account.");
      return;
    }

    if (deliveryMethod === 'usedright_delivery') {
      if (!street.trim() || !city.trim() || !stateName.trim()) {
        setAddressError('Please complete your street address, city, and state for delivery.');
        return;
      }
      if (selectedAddressId === 'custom' && onSaveAddress && viewerRole !== 'visitor') {
        onSaveAddress({
          id: `addr-${Date.now()}`,
          label: `${city.trim()} Address`,
          fullName: fullName.trim() || buyerInfo.name,
          phone: phone.trim(),
          street: street.trim(),
          city: city.trim(),
          state: stateName.trim(),
          landmark: landmark.trim() || undefined,
          isDefault: savedAddresses.length === 0,
        });
      }
    }

    if (isGuestSession) {
      handleRequestOtp();
      return;
    }

    if (quote.unavailableItemIds.length > 0) {
      setPaymentError('One or more items in your cart are no longer available. Please review your cart before paying.');
      return;
    }

    if (hasUnavailableDestination) {
      setPaymentError(
        `Delivery is unavailable to ${stateName} for ${unavailableDestinations
          .map((d) => d.vendorName)
          .join(', ')}. Choose another state or switch to In-Store Pickup.`
      );
      return;
    }

    if (hasUnconfiguredPreorderDispatch) {
      setPaymentError(
        `Nigerian dispatch location and delivery pricing are not configured for ${unconfiguredPreorderVendors
          .map((d) => d.vendorName)
          .join(', ')}. Checkout cannot invent a delivery fee.`
      );
      return;
    }

    if (!isDemoMode && finalPayableNaira > 0 && !quote.processingSplitReady) {
      setPaymentError(
        quote.processingSplitBlockReason ||
          'Live checkout is blocked until Super Admin configures and explicitly approves the 3-party Bachs processing fee allocation.'
      );
      return;
    }

    if (!skipNinGate && requiresNinVerification) {
      setNinError(null);
      setNinPendingNameConfirm(customerVerifiedLegalName || null);
      setShowNinModal(true);
      return;
    }

    if (isDemoMode && demoOutcome === 'cancelled') {
      setPaymentError(
        'Payment cancelled in Bachs checkout. Your cart and delivery details are preserved — switch outcome or retry safely.'
      );
      setIdempotencyKey(`idem-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
      return;
    }

    setIsSubmitting(true);
    try {
      const addressPayload =
        deliveryMethod === 'physical_pickup'
          ? {
              fullName: fullName.trim() || buyerInfo.name,
              phone: phone.trim() || buyerInfo.phone,
              street: quote.vendorGroups[0]?.pickupLocation || 'Verified Vendor Pickup Desk',
              city: 'In-Store Pickup',
              state: quote.vendorGroups[0]?.vendorState || stateName || 'Lagos State',
            }
          : {
              fullName: fullName.trim() || buyerInfo.name,
              phone: phone.trim() || buyerInfo.phone,
              street: street.trim(),
              city: city.trim(),
              state: stateName.trim(),
              landmark: landmark.trim() || undefined,
            };

      const thirdPartyPayload: ThirdPartyPayerDeclaration =
        expectedPayerType === 'someone_else'
          ? {
              relationship: 'Approved Third-Party Payer',
              payerFullName: declaredPayerName.trim(),
              acknowledgedNameGuidance: true,
              requiresVerificationFlag: false,
            }
          : {
              relationship: 'Self',
              payerFullName: buyerInfo.name || fullName.trim(),
              acknowledgedNameGuidance: true,
              requiresVerificationFlag: false,
            };

      let giftPayload: GiftOrderDetails | undefined;
      if (isGiftOrder) {
        const rawPortalToken = generateRandomUrlToken(10);
        const sanitizedMsg = sanitizeGiftMessage(giftMessage);
        giftPayload = {
          isGift: true,
          recipientName: fullName.trim(),
          recipientPhone: phone.trim(),
          recipientAddress: addressPayload,
          deliveryInstructions:
            giftDeliveryInstructions.trim() ||
            'Call recipient on arrival and confirm Delivery Verification PIN at handover.',
          giftMessage: sanitizedMsg || undefined,
          senderDisplayName:
            giftSenderVisibility === 'show_name'
              ? giftSenderDisplayName.trim() || buyerInfo.name
              : undefined,
          occasion: giftOccasion.trim() || undefined,
          senderVisibility: giftSenderVisibility,
          hidePriceFromPackage: true,
          specialPackagingGuaranteed: false,
          recipientPortalToken: rawPortalToken,
          recipientAccessTokenHash: sha256Hex(rawPortalToken),
        };
        const giftValidation = validateGiftOrderDetails(giftPayload, deliveryMethod);
        if (!giftValidation.valid) {
          setGiftError(giftValidation.errors.join(' '));
          setIsSubmitting(false);
          return;
        }
        setGiftError(null);
      }

      const runLocalDemoFallbackCheckout = (refId: string) => {
        const baseState = createInitialMarketplaceState();
        const fallbackState = {
          ...baseState,
          listings: listings.length > 0 ? listings : baseState.listings,
          vendors: vendors.length > 0 ? vendors : baseState.vendors,
          feeConfig: feeConfig || baseState.feeConfig,
          deliveryConfig: deliveryConfig || baseState.deliveryConfig,
          ninThresholdConfig: ninThresholdConfig || baseState.ninThresholdConfig,
          platformConfig: {
            ...baseState.platformConfig,
            inspectionHours: Math.max(24, inspectionHours || baseState.platformConfig.inspectionHours),
          },
        };
        const created = createMultiVendorOrdersFromCheckout(fallbackState, {
          buyerId: buyerInfo.id,
          orderOwnerId: buyerInfo.id,
          buyerName: buyerInfo.name,
          buyerEmail: buyerInfo.email,
          buyerPhone: buyerInfo.phone || phone.trim(),
          thirdPartyPayer: thirdPartyPayload,
          expectedPayerType,
          declaredPayerName:
            expectedPayerType === 'someone_else' ? declaredPayerName.trim() : buyerInfo.name,
          isGift: isGiftOrder,
          giftDetails: giftPayload,
          cartItems: effectiveCartItems,
          deliveryMethod,
          idempotencyKey,
          paymentProviderRef: refId,
          isDemoTransaction: true,
          deliveryAddress: addressPayload,
        });
        finalizeVerifiedOrder(created.parentOrder, created.childOrders);
      };

      const initRes = await initializeCheckoutPayment({
        cartItems: effectiveCartItems,
        deliveryMethod,
        buyerId: buyerInfo.id,
        orderOwnerId: buyerInfo.id,
        buyerName: buyerInfo.name,
        buyerEmail: buyerInfo.email,
        buyerPhone: buyerInfo.phone || phone.trim(),
        thirdPartyPayer: thirdPartyPayload,
        expectedPayerType,
        declaredPayerName:
          expectedPayerType === 'someone_else' ? declaredPayerName.trim() : buyerInfo.name,
        isGift: isGiftOrder,
        giftDetails: giftPayload,
        deliveryAddress: addressPayload,
        promoCode: appliedPromoCode,
        applyPromoCredits,
        idempotencyKey,
        demoOutcome: demoOutcome === 'cancelled' ? 'failed' : demoOutcome,
        forceDemoMode: isDemoMode,
        acceptedPriceChanges: true,
      });

      if (initRes.backendUnavailable) {
        if (!isDemoMode) {
          setPaymentError(
            'Live checkout verification server is currently unavailable. No order was created and no charge was made.'
          );
          return;
        }
        if (demoOutcome === 'failed') {
          setPaymentError(
            'Simulated Bachs payment declined. Your cart is preserved — switch outcome or retry safely.'
          );
          setIdempotencyKey(`idem-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
          return;
        }
        if (demoOutcome === 'pending') {
          setPendingRef(`LOCAL-PEND-${Date.now()}`);
          return;
        }
        runLocalDemoFallbackCheckout(`LOCAL-PAY-${Date.now()}`);
        return;
      }

      if (!initRes.ok || !initRes.data) {
        if (initRes.status === 428 || initRes.code === 'NIN_REQUIRED') {
          setNinError(null);
          setNinPendingNameConfirm(customerVerifiedLegalName || null);
          setShowNinModal(true);
          return;
        }
        setPaymentError(
          initRes.error || 'Payment initialization failed. No order was created and you were not charged.'
        );
        return;
      }

      if (initRes.data.status === 'failed') {
        setPaymentError(
          initRes.data.message ||
            'Simulated Bachs payment declined. Your cart is preserved — switch outcome or retry safely.'
        );
        setIdempotencyKey(`idem-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
        return;
      }

      if (initRes.data.status === 'pending') {
        setPendingRef(initRes.data.reference);
        return;
      }

      const hostedUrl = initRes.data.checkoutUrl || initRes.data.authorizationUrl;
      if (
        hostedUrl &&
        initRes.data.mode !== 'demo_isolated' &&
        initRes.data.mode !== 'promo_credits_settled'
      ) {
        setPendingRef(initRes.data.reference);
        setBachsCheckoutUrl(hostedUrl);
        return;
      }

      const verifyRes = await verifyCheckoutPayment({ reference: initRes.data.reference });
      if (verifyRes.backendUnavailable) {
        runLocalDemoFallbackCheckout(initRes.data.reference);
        return;
      }
      if (!verifyRes.ok || !verifyRes.data?.verified || !verifyRes.data.parentOrder || !verifyRes.data.childOrders) {
        setPaymentError(
          verifyRes.error || verifyRes.data?.error || 'Could not verify payment. Please retry.'
        );
        return;
      }

      setBachsCheckoutUrl(null);
      finalizeVerifiedOrder(verifyRes.data.parentOrder, verifyRes.data.childOrders);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    await executePaymentSubmission(false);
  };

  const handleVerifyNinInCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setNinError(null);
    const cleanNin = ninInput.replace(/\D/g, '');
    if (!/^\d{11}$/.test(cleanNin)) {
      setNinError('Enter a valid 11-digit NIN (leading zeroes are preserved).');
      return;
    }
    if (!ninConsentChecked) {
      setNinError('Please review and accept the NDPA identity verification consent before proceeding.');
      return;
    }
    setNinBusy(true);
    try {
      const res = await submitNinVerificationApi({
        nin: cleanNin,
        subjectRole: 'customer',
        consentAccepted: true,
      });
      if (!res.ok || !res.data?.ok) {
        setNinError(res.error || res.data?.error || 'NIN check could not be completed.');
        return;
      }
      const legalName = res.data.ninVerifiedName || buyerInfo.name;
      setNinPendingNameConfirm(legalName);
      setNinInput('');
      setNinMismatchReported(false);
      onProfileSync?.();
    } finally {
      setNinBusy(false);
    }
  };

  const handleConfirmNinAndContinue = async () => {
    setNinBusy(true);
    setNinError(null);
    try {
      const res = await confirmNinIdentityApi();
      if (!res.ok) {
        setNinError(res.error || 'Could not confirm identity match.');
        return;
      }
      setVerifiedNinThisSession(true);
      setShowNinModal(false);
      onProfileSync?.();
      await executePaymentSubmission(true);
    } finally {
      setNinBusy(false);
    }
  };

  const handleReportNinMismatchInCheckout = async () => {
    setNinBusy(true);
    setNinError(null);
    try {
      const res = await reportNinMismatchApi('Customer reported legal name mismatch during checkout verification.');
      if (!res.ok) {
        setNinError(res.error || 'Could not log mismatch report.');
        return;
      }
      setNinMismatchReported(true);
      onProfileSync?.();
    } finally {
      setNinBusy(false);
    }
  };

  const handleReverifyPending = async () => {
    if (!pendingRef) return;
    setIsSubmitting(true);
    setPaymentError(null);
    try {
      if (pendingRef.startsWith('LOCAL-PEND-')) {
        const baseState = createInitialMarketplaceState();
        const fallbackState = {
          ...baseState,
          listings: listings.length > 0 ? listings : baseState.listings,
          vendors: vendors.length > 0 ? vendors : baseState.vendors,
          feeConfig: feeConfig || baseState.feeConfig,
          deliveryConfig: deliveryConfig || baseState.deliveryConfig,
          platformConfig: {
            ...baseState.platformConfig,
            inspectionHours: Math.max(24, inspectionHours || baseState.platformConfig.inspectionHours),
          },
        };
        const created = createMultiVendorOrdersFromCheckout(fallbackState, {
          buyerId: buyerInfo.id,
          orderOwnerId: buyerInfo.id,
          buyerName: buyerInfo.name,
          buyerEmail: buyerInfo.email,
          buyerPhone: buyerInfo.phone || phone.trim(),
          cartItems: effectiveCartItems,
          deliveryMethod,
          idempotencyKey,
          paymentProviderRef: pendingRef,
          isDemoTransaction: true,
          deliveryAddress: {
            fullName: fullName.trim() || buyerInfo.name,
            phone: phone.trim() || buyerInfo.phone,
            street: street.trim() || 'Verified Vendor Pickup Desk',
            city: city.trim() || 'In-Store Pickup',
            state: stateName.trim() || 'Lagos State',
          },
        });
        setPendingRef(null);
        finalizeVerifiedOrder(created.parentOrder, created.childOrders);
        return;
      }

      const verifyRes = await verifyCheckoutPayment({
        reference: pendingRef,
        forceCompletePending: true,
      });
      if (verifyRes.ok && verifyRes.data?.verified && verifyRes.data.parentOrder && verifyRes.data.childOrders) {
        setPendingRef(null);
        finalizeVerifiedOrder(verifyRes.data.parentOrder, verifyRes.data.childOrders);
      } else {
        setPaymentError(verifyRes.data?.message || verifyRes.error || 'Payment is still awaiting confirmation.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseReset = () => {
    if (pendingRef && !pendingRef.startsWith('LOCAL-PEND-')) {
      void cancelPaymentSessionApi(pendingRef);
    }
    setCompletedResult(null);
    setShowOtpPopup(false);
    setOtpVerified(false);
    setPendingRef(null);
    setPaymentError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Protected UrPlug checkout"
      data-testid="fullscreen-checkout-view"
      className="fixed inset-0 z-[70] bg-[#FAF8F4] overflow-y-auto overflow-x-hidden overscroll-contain"
    >
      {/* Sticky Full-Screen Header */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-[#EAE6F0]">
        <div className="max-w-3xl mx-auto px-3 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {!completedResult && (
              <button
                type="button"
                onClick={handleCloseReset}
                aria-label="Go back"
                data-testid="checkout-back-button"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-semibold text-[#24212B] shrink-0 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-[#24212B] truncate">
                {completedResult ? 'Order Confirmed & Payment Verified' : 'UrPlug Checkout'}
              </h2>
              <p className="text-xs text-[#716B7B] truncate">
                Server-verified order summary · Delivery PIN &amp; {inspectionHours}-hour inspection window
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseReset}
            aria-label="Close checkout"
            className="p-2 rounded-xl border border-[#EAE6F0] bg-white text-[#716B7B] hover:border-[#A981FF] hover:text-[#24212B] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-20 min-w-0">
        <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-sm p-3.5 sm:p-6 space-y-5 relative min-w-0 overflow-hidden">

        {completedResult ? (
          <div className="space-y-4 py-1">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-[#F5F0FF] border border-[#D0BCFC] text-[#A981FF] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-[#211B2B]">
                Payment Confirmed · {completedResult.parentOrder.paymentStatus}
              </h3>
              <p className="text-xs text-[#4A4356]">
                Parent Order{' '}
                <strong className="font-mono text-[#211B2B]">
                  {completedResult.parentOrder.parentOrderNumber}
                </strong>{' '}
                · Transaction{' '}
                <strong className="font-mono text-[#211B2B]">
                  {completedResult.parentOrder.transactionNumber}
                </strong>
              </p>
            </div>

            {/* Child Vendor Sub-Orders Summary */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-[#211B2B]">
                Vendor Fulfilment Groups ({completedResult.childOrders.length})
              </div>
              {completedResult.childOrders.map((child) => (
                <div
                  key={child.id}
                  className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-mono font-semibold text-[#211B2B]">
                      {child.subOrderNumber || child.orderNumber}
                    </div>
                    <div className="text-[#4A4356] truncate">
                      {child.vendorName || child.listing.sellerName} · {child.listing.title}
                      {child.items && child.items.length > 1 ? ` (+${child.items.length - 1} more)` : ''}
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      Delivery Fee: {formatNaira(child.deliveryFee)} · Dispatch by vendor
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-semibold text-[#211B2B] tabular-nums">
                      {formatNaira(child.totalAmount)}
                    </div>
                    {onViewOrderDetail && (
                      <button
                        type="button"
                        onClick={() => {
                          handleCloseReset();
                          onViewOrderDetail(child.id);
                        }}
                        className="text-[11px] font-medium text-[#A981FF] hover:underline"
                      >
                        Track Sub-Order →
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Exact Matching Payment Breakdown */}
            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#716B7B]">Product Subtotal</span>
                <span className="tabular-nums">{formatNaira(completedResult.parentOrder.subtotalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#716B7B]">Service fee</span>
                <span className="tabular-nums">
                  {formatNaira(completedResult.parentOrder.customer_platform_service_fee)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#716B7B]">
                  {(completedResult.parentOrder.deliverySubsidyTotal ?? 0) > 0
                    ? `Delivery Total (${formatNaira(quote.deliveryCapLimit || MAX_CHECKOUT_DELIVERY_FEE)} Parent Cap Applied)`
                    : 'Delivery Total'}
                </span>
                <span className="tabular-nums">{formatNaira(completedResult.parentOrder.deliveryFeeTotal)}</span>
              </div>
              {(completedResult.parentOrder.customerProcessingShareNaira ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#716B7B]">Payment Processing Share</span>
                  <span className="tabular-nums">
                    {formatNaira(completedResult.parentOrder.customerProcessingShareNaira || 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-semibold text-[#211B2B] pt-1.5 border-t border-[#EAE6F0]">
                <span>Total Paid</span>
                <span data-testid="confirmation-total-paid" className="tabular-nums">
                  {formatNaira(completedResult.parentOrder.totalPaid)}
                </span>
              </div>
            </div>

            {completedResult.childOrders[0]?.isGift ? (
              <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] space-y-2">
                <div className="font-semibold flex items-center gap-1.5 text-[#211B2B]">
                  <Gift className="w-4 h-4 text-[#A981FF]" />
                  Gift Order Confirmed · Privacy &amp; PIN Routed to Recipient
                </div>
                <p>
                  Recipient:{' '}
                  <strong>{completedResult.childOrders[0]?.giftDetails?.recipientName}</strong> ·{' '}
                  Visibility:{' '}
                  <strong>
                    {completedResult.childOrders[0]?.giftDetails?.senderVisibility === 'anonymous'
                      ? 'Anonymous (sender hidden)'
                      : `Visible (${
                          completedResult.childOrders[0]?.giftDetails?.senderDisplayName ||
                          buyerInfo.name
                        })`}
                  </strong>
                  . All prices &amp; payment receipts are omitted from the package and recipient
                  portal.
                </p>
                {onOpenGiftRecipientPortal && completedResult.childOrders[0] && (
                  <button
                    type="button"
                    onClick={() => {
                      const ord = completedResult.childOrders[0];
                      handleCloseReset();
                      onOpenGiftRecipientPortal(ord.id, ord.giftDetails?.recipientPortalToken);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {isDemoMode ? 'Preview Gift Recipient Portal (Demo)' : 'View Gift Recipient Portal'}
                  </button>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F]">
                Once each vendor arranges dispatch or marks your order ready for pickup, you will receive a confidential{' '}
                <strong>Delivery Verification Code</strong> inside Order Details &amp; your Notifications Bell. Never share the code before physically receiving your package.
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              {onViewOrderDetail && (
                <button
                  type="button"
                  onClick={() => {
                    const ordId = completedResult.primaryOrderId;
                    handleCloseReset();
                    onViewOrderDetail(ordId);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-3 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold min-h-[44px]"
                >
                  View Order &amp; Track Delivery
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
              {completedResult.conversationIds[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const convId = completedResult.conversationIds[0];
                    handleCloseReset();
                    onOpenOrderChat(convId);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-3 px-4 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] text-[#30102F] text-xs font-medium min-h-[44px]"
                >
                  <MessageSquare className="w-4 h-4 text-[#A981FF]" />
                  Transaction Chat
                </button>
              )}
              <button
                type="button"
                onClick={handleCloseReset}
                className="py-3 px-4 rounded-xl border border-[#EAE6F0] text-xs font-medium text-[#211B2B] min-h-[44px]"
              >
                Continue Browsing
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitCheckout} className="space-y-4">
            {/* Visitor OTP Quick Verification */}
            {(viewerRole === 'visitor' || otpVerified) && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-2.5 ${
                  otpVerified ? 'bg-[#ECFDF5] border-[#A7F3D0]' : 'bg-[#F5F0FF] border-[#D0BCFC]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[#211B2B]">
                    <Smartphone className="w-4 h-4 text-[#A981FF]" />
                    <span>
                      {otpVerified
                        ? 'Phone Verified & Buyer Account Created'
                        : 'Quick Mobile Verification (Guest Checkout)'}
                    </span>
                  </div>
                  {otpVerified && (
                    <span className="px-2 py-0.5 rounded-full bg-white text-[#238653] border border-[#A7F3D0] text-[10px] font-semibold">
                      Verified
                    </span>
                  )}
                </div>

                {!otpVerified && (
                  <>
                    <p className="text-[11px] text-[#4A4356]">
                      Verify your Nigerian phone number so we can send your Delivery Verification Code and inspection alerts.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="checkout-otp-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        required
                        aria-label="Mobile number for OTP"
                        value={phone}
                        onChange={(e) => {
                          setPhoneError(null);
                          updateField({ phone: e.target.value });
                        }}
                        placeholder="0803 123 4567"
                        className="flex-1 px-3 py-2.5 rounded-xl border border-[#D0BCFC] bg-white text-[#211B2B] text-base sm:text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleRequestOtp}
                        className="px-3.5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold whitespace-nowrap min-h-[42px]"
                      >
                        Send Verification Code
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Multi-Vendor / Fulfilment-Grouped Itemized Breakdown */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#211B2B]">
                  Order Summary ({quote.totalItemsCount} {quote.totalItemsCount === 1 ? 'item' : 'items'} across{' '}
                  {quote.vendorCount} {quote.vendorCount === 1 ? 'shipment' : 'shipments'})
                </span>
              </div>

              {quote.isMixedCart && (
                <div
                  data-testid="checkout-mixed-shipment-banner"
                  className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] space-y-0.5"
                >
                  <div className="font-semibold">
                    Mixed Checkout: Ready-for-Delivery &amp; Pre-order Shipments Separated
                  </div>
                  <p className="text-[#574D66]">
                    Paid together under one checkout (with the ₦3,500 maximum delivery cap), tracked and fulfilled independently with separate timelines and inspection timers.
                  </p>
                </div>
              )}

              {quote.hasPreorderItems && (
                <div
                  data-testid="checkout-preorder-disclosure-notice"
                  className="p-3 rounded-xl bg-[#FEF3C7]/60 border border-[#FDE68A] text-[11px] text-[#92400E] space-y-0.5"
                >
                  <div className="font-semibold">Pre-order Fulfilment Disclosure</div>
                  <p>
                    Pre-order items are sourced after checkout confirmation and follow milestone tracking. Estimated windows are not guaranteed exact dates. Your 24-hour inspection window starts only after verified physical receipt.
                  </p>
                </div>
              )}

              {quote.vendorGroups.map((group) => {
                const isPreorderGroup = group.fulfillmentType === 'preorder';
                return (
                <div
                  key={group.shipmentKey || group.vendorId}
                  data-testid={`checkout-shipment-group-${isPreorderGroup ? 'preorder' : 'ready'}`}
                  className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
                >
                  <div className="space-y-1.5 text-xs pb-2 border-b border-[#EAE6F0] min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-[#211B2B] min-w-0 flex-1">
                        <VendorStore3DIcon className="w-6 h-6 shrink-0" />
                        <span className="truncate">{group.vendorName}</span>
                      </div>
                      {(() => {
                        const firstId = group.items[0]?.listing?.id;
                        const bq = firstId ? checkoutBatchQuotes[firstId] : null;
                        const est = bq?.deliveryEstimate;
                        const unavail = bq?.authoritative && est?.available === false;
                        const authFee =
                          bq?.authoritative && est?.available !== false && typeof est?.totalDeliveryFeeNaira === 'number'
                            ? est.totalDeliveryFeeNaira
                            : group.vendorDeliveryFee;
                        return (
                          <span
                            data-testid={`checkout-shipment-fee-${group.vendorId}`}
                            className={`text-[11px] font-semibold tabular-nums ${
                              unavail
                                ? 'text-rose-700'
                                : deliveryMethod === 'physical_pickup' || authFee === 0
                                ? 'text-emerald-700'
                                : 'text-[#4B4457]'
                            }`}
                          >
                            {deliveryMethod === 'physical_pickup'
                              ? 'Pickup Fee: ₦0'
                              : unavail
                              ? 'Unavailable to this state'
                              : authFee === 0
                              ? 'Free Delivery'
                              : `Delivery: ${formatNaira(authFee)}`}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] min-w-0">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded font-semibold tracking-wide max-w-full truncate ${
                          isPreorderGroup
                            ? 'bg-[#30102F] text-white'
                            : 'bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653]'
                        }`}
                      >
                        Shipment {group.shipmentNumber || 1} ·{' '}
                        {(() => {
                          if (!isPreorderGroup) return 'READY FOR DELIVERY';
                          const firstId = group.items[0]?.listing?.id;
                          const bq = firstId ? checkoutBatchQuotes[firstId] : null;
                          const meta = (group.items[0]?.listing as any)?.preorderMeta;
                          return `PRE-ORDER | ${
                            bq?.preorderSourcingLabel ||
                            formatPreorderSourcingLabel(meta?.sourcingStatus, { short: true })
                          }`;
                        })()}
                      </span>
                      <span className="text-[#716B7B]">
                        {(() => {
                          const firstId = group.items[0]?.listing?.id;
                          const bq = firstId ? checkoutBatchQuotes[firstId] : null;
                          const meta = (group.items[0]?.listing as any)?.preorderMeta;
                          if (isPreorderGroup) {
                            return (
                              bq?.estimatedDeliveryWindowLabel ||
                              formatEstimatedDeliveryWindow(meta) ||
                              bq?.deliveryEstimate?.estimatedArrivalLabel ||
                              group.estimatedDeliveryWindow
                            );
                          }
                          return (
                            bq?.deliveryEstimate?.estimatedArrivalLabel ||
                            bq?.deliveryEstimate?.etaLabel ||
                            group.estimatedDeliveryWindow
                          );
                        })()}
                      </span>
                    </div>
                    {isPreorderGroup && (
                      <div className="text-[10px] text-[#574D66] flex flex-wrap items-center justify-between gap-1 pt-0.5">
                        <span>
                          Sourcing country:{' '}
                          <strong className="text-[#30102F]">
                            {(() => {
                              const firstId = group.items[0]?.listing?.id;
                              const bq = firstId ? checkoutBatchQuotes[firstId] : null;
                              const meta = (group.items[0]?.listing as any)?.preorderMeta;
                              return (
                                bq?.sourcingCountry ||
                                meta?.sourcingCountry ||
                                meta?.sourcingRegion ||
                                'International'
                              );
                            })()}
                          </strong>
                        </span>
                        <span className="text-[#5E3AB8] font-medium">
                          Paid once at checkout · No second delivery fee in Nigeria
                        </span>
                      </div>
                    )}
                  </div>

                  {group.items.map((item) => {
                    const pkg = resolveListingPackageContents(item.listing);
                    return (
                      <div key={item.cartItemId} className="flex gap-3 items-start">
                        <SmartImage
                          src={item.selectedVariation?.images?.[0] || item.listing.images[0]}
                          alt={item.starterPackTitle || item.listing.title}
                          category={item.listing.category}
                          className="w-12 h-12 rounded-lg object-cover border border-[#EAE6F0] shrink-0"
                        />
                        <div className="flex-1 min-w-0 text-xs space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-[#211B2B] truncate">
                              {item.starterPackTitle || item.listing.title}
                            </span>
                            {(item.listing as { availabilityType?: string }).availabilityType === 'preorder' ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#30102F] text-white text-[9px] font-semibold tracking-wide shrink-0">
                                PRE-ORDER
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[#238653] text-[9px] font-semibold tracking-wide shrink-0">
                                READY FOR DELIVERY
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#716B7B] truncate">
                            {item.starterPackId
                              ? `Starter Pack (${item.starterPackItems?.length || 1} items) · Qty ${item.quantity}`
                              : `${
                                  formatVariationAttributesSummary(
                                    item.selectedVariation
                                      ? { ...item.selectedVariation, category: item.listing.category }
                                      : item.listing,
                                    item.listing.category
                                  ) ||
                                  `${item.listing.color} · ${formatCustomerConditionLabel(item.listing.cosmeticGrade)}`
                                } · Qty ${item.quantity}`}
                          </div>
                          {!item.starterPackId && (
                            <div
                              data-testid="checkout-package-contents"
                              className="text-[10px] text-[#716B7B] truncate"
                            >
                              {pkg.kind === 'device_only'
                                ? 'Package: Device only'
                                : pkg.kind === 'combo_deal'
                                  ? `Includes: ${pkg.items.join(' + ')}`
                                  : `Includes: ${pkg.items.length > 0 ? pkg.items.join(', ') : pkg.summaryLabel}`}
                            </div>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-[#211B2B] tabular-nums shrink-0">
                          {formatNaira(item.lineSubtotal)}
                        </div>
                      </div>
                    );
                  })}
                </div>
                );
              })}
            </div>

            {disclosedIssues.length > 0 && (
              <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertOctagon className="w-4 h-4" />
                  Acknowledged Product Disclosures
                </div>
                {disclosedIssues.map((issue, idx) => (
                  <div key={idx}>• {toSimpleEnglish(issue).label}</div>
                ))}
              </div>
            )}

            {/* Delivery or Collection Method */}
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-[#211B2B]">Delivery or In-Store Pickup</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => updateField({ deliveryMethod: 'usedright_delivery' })}
                  className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 ${
                    deliveryMethod === 'usedright_delivery'
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                      : 'border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#D0BCFC]'
                  }`}
                >
                  <DeliveryTruck3DIcon className="w-8 h-8 shrink-0" />
                  <div className="font-semibold text-[#211B2B]">Vendor-Managed Delivery</div>
                  <div className="text-[11px] text-[#716B7B]">
                    {quote.vendorCount > 1
                      ? `${formatNaira(quote.deliveryFeeTotal)} total (${formatNaira(quote.deliveryCapLimit || MAX_CHECKOUT_DELIVERY_FEE)} parent checkout cap)`
                      : `${formatNaira(quote.fixedDeliveryFeePerVendor)} · Code protected`}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => updateField({ deliveryMethod: 'physical_pickup' })}
                  className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 ${
                    deliveryMethod === 'physical_pickup'
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                      : 'border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#D0BCFC]'
                  }`}
                >
                  <InStorePickup3DIcon className="w-8 h-8 shrink-0" />
                  <div className="font-semibold text-[#211B2B]">In-Store Pickup</div>
                  <div className="text-[11px] text-[#716B7B]">₦0 fee · Collect with Pickup Code</div>
                </button>
              </div>
            </div>

            {/* Who is receiving this order? Deliver to Me vs Send as a Gift */}
            <div className="space-y-2.5 text-xs">
              <div className="font-semibold text-[#211B2B]">Who is receiving this order?</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="checkout-mode-self"
                  onClick={() => {
                    setIsGiftOrder(false);
                    setGiftError(null);
                    if (defaultSavedAddr) {
                      handleSelectSavedAddress(defaultSavedAddr.id);
                    } else {
                      updateField({ fullName: buyerInfo.name, phone: buyerInfo.phone });
                    }
                  }}
                  className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 ${
                    !isGiftOrder
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                      : 'border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#D0BCFC]'
                  }`}
                >
                  <DeliverToMe3DIcon className="w-8 h-8 shrink-0" />
                  <div className="font-semibold text-[#211B2B]">Deliver to Me</div>
                  <div className="text-[11px] text-[#716B7B]">
                    PIN &amp; order updates come straight to you
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="checkout-mode-gift"
                  onClick={() => {
                    setIsGiftOrder(true);
                    setSelectedAddressId('custom');
                    updateField({
                      fullName: '',
                      phone: '',
                      street: '',
                      city: '',
                    });
                    setLandmark('');
                  }}
                  className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 ${
                    isGiftOrder
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                      : 'border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#D0BCFC]'
                  }`}
                >
                  <GiftBox3DIcon className="w-8 h-8 shrink-0" />
                  <div className="font-semibold text-[#211B2B]">Send as a Gift</div>
                  <div className="text-[11px] text-[#716B7B]">
                    Hide price on package · Route PIN to recipient
                  </div>
                </button>
              </div>
            </div>

            {/* Recipient Contact + Saved Address Selector (Delivery) OR Pickup Desk Guide (In-Store Pickup) */}
            <div className="space-y-3 text-xs">
              {!isGiftOrder && deliveryMethod === 'usedright_delivery' && savedAddresses.length > 0 && viewerRole !== 'visitor' && (
                <div className="space-y-1.5">
                  <div className="font-medium text-[#211B2B]">Saved Delivery Addresses</div>
                  <div className="flex flex-wrap gap-2">
                    {savedAddresses.map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => handleSelectSavedAddress(addr.id)}
                        className={`px-3 py-2 rounded-xl border text-left transition-colors ${
                          selectedAddressId === addr.id
                            ? 'border-[#A981FF] bg-[#F5F0FF] text-[#30102F] font-semibold'
                            : 'border-[#EAE6F0] bg-[#FAF9FC] text-[#211B2B]'
                        }`}
                      >
                        <div>{addr.label}</div>
                        <div className="text-[10px] text-[#716B7B] truncate max-w-[180px]">
                          {addr.street}, {addr.city}
                        </div>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAddressId('custom');
                        updateField({ street: '', city: '' });
                      }}
                      className={`px-3 py-2 rounded-xl border text-xs font-medium ${
                        selectedAddressId === 'custom'
                          ? 'border-[#A981FF] bg-[#F5F0FF] text-[#30102F]'
                          : 'border-[#EAE6F0] bg-white text-[#716B7B]'
                      }`}
                    >
                      + Use New Address
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="checkout-full-name" className="block font-medium text-[#211B2B] mb-1">
                    {isGiftOrder ? 'Gift Recipient Full Name *' : 'Recipient Full Name'}
                  </label>
                  <input
                    id="checkout-full-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => updateField({ fullName: e.target.value })}
                    placeholder={isGiftOrder ? 'e.g. Tomiwa Adeyemi' : ''}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] text-base sm:text-xs scroll-mb-24"
                  />
                </div>
                <div>
                  <label htmlFor="checkout-phone" className="block font-medium text-[#211B2B] mb-1">
                    {isGiftOrder ? 'Recipient Nigerian Phone *' : 'Nigerian Mobile Number'}
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    value={phone}
                    onChange={(e) => {
                      setPhoneError(null);
                      updateField({ phone: e.target.value });
                    }}
                    placeholder="0803 123 4567"
                    className={`w-full px-3 py-2.5 rounded-xl border text-base sm:text-xs scroll-mb-24 ${
                      phoneError ? 'border-[#D9534F]' : 'border-[#EAE6F0]'
                    }`}
                  />
                  {phoneError && (
                    <p data-testid="checkout-phone-error" className="text-[11px] text-[#D9534F] mt-1 font-medium">
                      {phoneError}
                    </p>
                  )}
                </div>

                {deliveryMethod === 'usedright_delivery' && (
                  <>
                    <div className="sm:col-span-2">
                      <label htmlFor="checkout-street" className="block font-medium text-[#211B2B] mb-1">
                        Street Address
                      </label>
                      <input
                        id="checkout-street"
                        type="text"
                        autoComplete="street-address"
                        required
                        value={street}
                        onChange={(e) => updateField({ street: e.target.value })}
                        placeholder="House number, street name, estate"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] text-base sm:text-xs scroll-mb-24"
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-city" className="block font-medium text-[#211B2B] mb-1">
                        City / Area
                      </label>
                      <input
                        id="checkout-city"
                        type="text"
                        autoComplete="address-level2"
                        required
                        value={city}
                        onChange={(e) => updateField({ city: e.target.value })}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] text-base sm:text-xs scroll-mb-24"
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-state" className="block font-medium text-[#211B2B] mb-1">
                        State
                      </label>
                      <select
                        id="checkout-state"
                        value={stateName}
                        onChange={(e) => updateField({ stateName: e.target.value })}
                        className="w-full min-w-0 max-w-full truncate px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs scroll-mb-24"
                      >
                        {NIGERIA_ALL_STATES.map((st) => (
                          <option key={st.value} value={st.value}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="checkout-landmark" className="block font-medium text-[#211B2B] mb-1">
                        Nearest Landmark (Optional)
                      </label>
                      <input
                        id="checkout-landmark"
                        type="text"
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                        placeholder="e.g. Opposite Admiralty Plaza"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] text-base sm:text-xs scroll-mb-24"
                      />
                    </div>
                  </>
                )}
              </div>

              {deliveryMethod === 'physical_pickup' && (
                <div
                  data-testid="pickup-desk-instructions"
                  className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] space-y-2 text-[#30102F]"
                >
                  <div className="font-semibold flex items-center gap-2">
                    <InStorePickup3DIcon className="w-6 h-6 shrink-0" />
                    <span>Vendor Pickup Locations &amp; Collection Instructions</span>
                  </div>
                  {quote.vendorGroups.map((group) => (
                    <div key={group.shipmentKey || group.vendorId} className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] space-y-0.5">
                      <div className="font-semibold text-[#211B2B]">{group.vendorName}</div>
                      <div className="text-[11px] text-[#4A4356]">{group.pickupLocation}</div>
                      <div className="text-[11px] text-[#716B7B]">Hours: {group.pickupHours}</div>
                      <div className="text-[11px] text-[#716B7B]">{group.pickupInstructions}</div>
                    </div>
                  ))}
                </div>
              )}

              {addressError && (
                <div className="p-2.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-medium">
                  {addressError}
                </div>
              )}

              {isGiftOrder && (
                <div
                  data-testid="checkout-gift-options-card"
                  className="p-4 rounded-xl bg-[#FAF9FC] border border-[#D0BCFC] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <span className="font-semibold text-[#211B2B] flex items-center gap-1.5 min-w-0">
                      <Gift className="w-4 h-4 text-[#A981FF] shrink-0" />
                      <span className="truncate">Gift Delivery Instructions, Note &amp; Privacy</span>
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F5F0FF] text-[#30102F] font-medium shrink-0">
                      Prices Hidden From Box
                    </span>
                  </div>

                  <div>
                    <label htmlFor="checkout-gift-instructions" className="block font-medium text-[#211B2B] mb-1">
                      Delivery Instructions for Courier *
                    </label>
                    <input
                      id="checkout-gift-instructions"
                      type="text"
                      required={isGiftOrder}
                      value={giftDeliveryInstructions}
                      onChange={(e) => setGiftDeliveryInstructions(e.target.value)}
                      placeholder="e.g. Call recipient at reception; confirm PIN in person"
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">
                        Sender Visibility Preference
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setGiftSenderVisibility('show_name')}
                          className={`py-2 px-2.5 rounded-lg border text-[11px] font-medium ${
                            giftSenderVisibility === 'show_name'
                              ? 'border-[#A981FF] bg-[#A981FF] text-white'
                              : 'border-[#EAE6F0] bg-white text-[#211B2B]'
                          }`}
                        >
                          Show My Name
                        </button>
                        <button
                          type="button"
                          onClick={() => setGiftSenderVisibility('anonymous')}
                          className={`py-2 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 ${
                            giftSenderVisibility === 'anonymous'
                              ? 'border-[#211B2B] bg-[#211B2B] text-white'
                              : 'border-[#EAE6F0] bg-white text-[#211B2B]'
                          }`}
                        >
                          <EyeOff className="w-3 h-3" />
                          Send Anonymously
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="checkout-gift-occasion" className="block font-medium text-[#211B2B] mb-1">
                        Occasion (Optional)
                      </label>
                      <select
                        id="checkout-gift-occasion"
                        value={giftOccasion}
                        onChange={(e) => setGiftOccasion(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs"
                      >
                        <option value="Birthday">Birthday</option>
                        <option value="Graduation">Graduation</option>
                        <option value="Work Upgrade">Work Upgrade</option>
                        <option value="Congratulations">Congratulations</option>
                        <option value="Anniversary">Anniversary</option>
                        <option value="Appreciation">Appreciation</option>
                        <option value="Just Because">Just Because</option>
                      </select>
                    </div>
                  </div>

                  {giftSenderVisibility === 'show_name' && (
                    <div>
                      <label htmlFor="checkout-gift-sender-name" className="block font-medium text-[#211B2B] mb-1">
                        Sender Display Name Shown to Recipient
                      </label>
                      <input
                        id="checkout-gift-sender-name"
                        type="text"
                        value={giftSenderDisplayName}
                        onChange={(e) => setGiftSenderDisplayName(e.target.value)}
                        placeholder={buyerInfo.name}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs"
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between mb-1">
                      <label htmlFor="checkout-gift-message" className="font-medium text-[#211B2B]">
                        Gift Message (Optional)
                      </label>
                      <span className="text-[11px] text-[#716B7B] tabular-nums">
                        {giftMessage.length}/{MAX_GIFT_MESSAGE_LENGTH}
                      </span>
                    </div>
                    <textarea
                      id="checkout-gift-message"
                      rows={2}
                      maxLength={MAX_GIFT_MESSAGE_LENGTH}
                      value={giftMessage}
                      onChange={(e) => setGiftMessage(e.target.value.slice(0, MAX_GIFT_MESSAGE_LENGTH))}
                      placeholder="Write a personal note for the recipient..."
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs"
                    />
                  </div>

                  <div className="p-2.5 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] space-y-1">
                    <div>
                      <strong>Privacy &amp; Packaging Notice:</strong> Vendors are instructed never to put item prices, service fees, or payment receipts inside gift packages.
                    </div>
                    <div>
                      <strong>Special Gift Wrap Not Guaranteed:</strong> Standard protective UrPlug/courier packaging is used; decorative wrapping is not guaranteed. Refunds &amp; dispute authority remain with the purchaser.
                    </div>
                  </div>

                  {giftError && (
                    <div className="p-2.5 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-medium">
                      {giftError}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Payment-Payer Separation ("Who will make this payment?") */}
            <div
              data-testid="checkout-payer-separation"
              className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3 text-xs"
            >
              <div className="font-semibold text-[#211B2B]">Who will make this payment?</div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="checkout-payer-self"
                  onClick={() => {
                    setExpectedPayerType('self');
                    setPaymentError(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    expectedPayerType === 'self'
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#30102F]'
                      : 'border-[#EAE6F0] bg-white text-[#211B2B] hover:border-[#D0BCFC]'
                  }`}
                >
                  <div className="font-semibold">I will make the payment.</div>
                  <div className="text-[11px] text-[#716B7B] mt-0.5">
                    Paying from your own bank account or card
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="checkout-payer-someone-else"
                  onClick={() => {
                    setExpectedPayerType('someone_else');
                    setPaymentError(null);
                  }}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    expectedPayerType === 'someone_else'
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#30102F]'
                      : 'border-[#EAE6F0] bg-white text-[#211B2B] hover:border-[#D0BCFC]'
                  }`}
                >
                  <div className="font-semibold">Someone else will make the payment.</div>
                  <div className="text-[11px] text-[#716B7B] mt-0.5">
                    A relative, friend, or sponsor is paying for you
                  </div>
                </button>
              </div>

              {expectedPayerType === 'someone_else' && (
                <div className="pt-1 space-y-1.5">
                  <label htmlFor="checkout-declared-payer-name" className="block font-medium text-[#211B2B]">
                    Payer’s full name *
                  </label>
                  <input
                    id="checkout-declared-payer-name"
                    data-testid="checkout-declared-payer-name"
                    type="text"
                    required
                    value={declaredPayerName}
                    onChange={(e) => setDeclaredPayerName(e.target.value)}
                    placeholder="e.g. Chinedu Olayinka"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs"
                  />
                  <p className="text-[11px] text-[#716B7B]">
                    Enter the name on the person’s payment account. This helps us identify and reconcile the payment.
                  </p>
                </div>
              )}
            </div>

            {/* Promo Code & Non-Withdrawable Credits */}
            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#211B2B] flex items-center gap-2">
                  <PromoTag3DIcon className="w-6 h-6 shrink-0" />
                  Promo Code &amp; Promotional Credits
                </span>
                {promoQuoteLoading && <span className="text-[11px] text-[#716B7B]">Updating...</span>}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder="Enter store or campaign promo code"
                  aria-label="Promo code"
                  className="flex-1 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white uppercase font-mono text-xs"
                />
                {appliedPromoCode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedPromoCode(null);
                      setPromoInput('');
                    }}
                    className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#211B2B] font-medium"
                  >
                    Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAppliedPromoCode(promoInput.trim().toUpperCase() || null)}
                    disabled={!promoInput.trim()}
                    className="px-3.5 py-2 rounded-xl bg-[#211B2B] disabled:opacity-40 text-white font-semibold"
                  >
                    Apply
                  </button>
                )}
              </div>

              {campaignEval?.promoCodeStatus === 'applied' && (
                <div className="text-[11px] text-[#238653] font-medium">
                  {campaignEval.promoCodeMessage}
                </div>
              )}
              {campaignEval?.promoCodeStatus === 'invalid' && (
                <div className="text-[11px] text-[#C53030] font-medium">
                  {campaignEval.promoCodeMessage}
                </div>
              )}

              {(campaignEval?.availablePromoCreditsNaira || 0) > 0 && (
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white border border-[#D0BCFC] cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={applyPromoCredits}
                      onChange={(e) => setApplyPromoCredits(e.target.checked)}
                      className="accent-[#A981FF]"
                    />
                    <span className="text-[#211B2B] font-medium">
                      Use Promotional Credits ({formatNaira(campaignEval!.availablePromoCreditsNaira)} available · non-withdrawable)
                    </span>
                  </span>
                  <span className="text-[11px] font-semibold text-[#7E4EF2] tabular-nums">
                    {applyPromoCredits
                      ? `-${formatNaira(campaignEval!.promoCreditsAppliedNaira)}`
                      : 'Optional'}
                  </span>
                </label>
              )}

              {campaignEval && campaignEval.appliedCampaigns.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-[#EAE6F0]">
                  {campaignEval.appliedCampaigns.map((ac) => (
                    <div key={`${ac.campaignId}-${ac.vendorId || 'p'}`} className="flex items-center justify-between text-[11px] text-[#30102F]">
                      <span className="inline-flex items-center gap-1.5">
                        {ac.campaignTitle}
                        {ac.freeGiftTitle ? ` (+ Free ${ac.freeGiftTitle})` : ''}
                      </span>
                      <span className="font-semibold tabular-nums text-[#238653]">
                        {ac.discountAppliedNaira > 0 && `-${formatNaira(ac.discountAppliedNaira)}`}
                        {ac.freeDeliveryCoveredNaira > 0 && `-${formatNaira(ac.freeDeliveryCoveredNaira)} delivery`}
                        {ac.cashbackAwardedNaira > 0 && `+${formatNaira(ac.cashbackAwardedNaira)} credit`}
                        {ac.freeGiftTitle && ac.discountAppliedNaira === 0 && 'Included'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Totals Breakdown */}
            <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#716B7B]">Product Subtotal</span>
                <span className="tabular-nums">{formatNaira(quote.subtotal)}</span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[#716B7B] inline-flex items-center gap-1.5">
                    <span>Service fee</span>
                    <button
                      type="button"
                      aria-label="About service fee"
                      aria-expanded={showServiceFeeWhy}
                      onClick={() => setShowServiceFeeWhy((prev) => !prev)}
                      data-testid="checkout-service-fee-info-btn"
                      className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[#7E4EF2] hover:bg-[#F5F0FF] transition-colors"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </span>
                  <span data-testid="checkout-service-fee" className="tabular-nums">
                    {formatNaira(effectiveQuote.customer_platform_service_fee)}
                  </span>
                </div>
                {showServiceFeeWhy && (
                  <p
                    data-testid="checkout-service-fee-popover"
                    className="text-[11px] text-[#30102F] bg-white border border-[#D0BCFC] rounded-xl px-3 py-2 leading-relaxed"
                  >
                    Supports secure transaction processing, order coordination, buyer support, and marketplace operations.
                  </p>
                )}
              </div>
              <div className="flex justify-between">
                <span className="text-[#716B7B]">
                  {deliveryMethod === 'physical_pickup'
                    ? 'In-Store Pickup'
                    : isVendorManagedDelivery
                    ? `Vendor Delivery to ${serverQuoteState?.destinationState || stateName}`
                    : quote.deliveryCapApplied && quote.deliverySubsidyTotal > 0
                    ? `Vendor-Managed Delivery (${formatNaira(quote.deliveryCapLimit || MAX_CHECKOUT_DELIVERY_FEE)} parent checkout cap · ${formatNaira(quote.deliverySubsidyTotal)} subsidized)`
                    : `Vendor-Managed Delivery (${formatNaira(quote.fixedDeliveryFeePerVendor)} × ${quote.vendorCount})`}
                </span>
                <span
                  data-testid="checkout-delivery-fee"
                  className={`tabular-nums ${
                    !hasUnavailableDestination && displayedDeliveryFeeTotal === 0
                      ? 'font-semibold text-[#166534]'
                      : ''
                  }`}
                >
                  {hasUnavailableDestination
                    ? 'Unavailable'
                    : displayedDeliveryFeeTotal === 0
                    ? 'Free (₦0)'
                    : formatNaira(displayedDeliveryFeeTotal)}
                </span>
              </div>
              {quote.customerProcessingShareNaira > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#716B7B]">
                    Payment Processing Share ({quote.customerProcessingSharePct}%)
                  </span>
                  <span className="tabular-nums">
                    {formatNaira(quote.customerProcessingShareNaira)}
                  </span>
                </div>
              )}
              {(campaignEval?.campaignDiscountTotal || 0) > 0 && (
                <div className="flex justify-between text-[#238653] font-medium">
                  <span>Campaign Discounts</span>
                  <span className="tabular-nums">-{formatNaira(campaignEval!.campaignDiscountTotal)}</span>
                </div>
              )}
              {(campaignEval?.freeDeliverySavingsTotal || 0) > 0 && (
                <div className="flex justify-between text-[#238653] font-medium">
                  <span>Free Delivery Promotion</span>
                  <span className="tabular-nums">-{formatNaira(campaignEval!.freeDeliverySavingsTotal)}</span>
                </div>
              )}
              {(campaignEval?.promoCreditsAppliedNaira || 0) > 0 && (
                <div className="flex justify-between text-[#7E4EF2] font-medium">
                  <span>Promotional Credits Applied</span>
                  <span className="tabular-nums">-{formatNaira(campaignEval!.promoCreditsAppliedNaira)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-semibold text-[#211B2B] pt-2 border-t border-[#EAE6F0]">
                <span>Total Payable</span>
                <span data-testid="checkout-total-payable" className="tabular-nums">
                  {formatNaira(finalPayableNaira)}
                </span>
              </div>
              {(campaignEval?.projectedCashbackNaira || 0) > 0 && (
                <div className="text-[11px] text-[#7E4EF2] pt-1">
                  Cashback reward on completion: {formatNaira(campaignEval!.projectedCashbackNaira)} non-withdrawable checkout credit.
                </div>
              )}
            </div>

            {requiresNinVerification && (
              <div
                data-testid="checkout-nin-threshold-notice"
                className="p-3 rounded-xl bg-[#FEF3C7]/60 border border-[#FDE68A] text-[11px] text-[#92400E] flex items-start gap-2"
              >
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#92400E]" />
                <span>
                  Single checkouts of <strong>{formatNaira(ninThresholdNaira)}</strong> or above require quick NIN identity confirmation before payment. You can verify in seconds right after reviewing your order total.
                </span>
              </div>
            )}

            {/* Isolated Demo Payment Simulator (Shown only in authorized Demo / Preview / Admin mode) */}
            {isDemoMode && (
              <div
                data-testid="checkout-demo-outcome-panel"
                className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#D0BCFC] space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#211B2B] flex items-center gap-2">
                    <PaymentCard3DIcon className="w-6 h-6 shrink-0" />
                    Bachs Payment Outcome
                  </span>
                  <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-[#F5F0FF] text-[#30102F] font-medium whitespace-nowrap shrink-0">
                    Preview Simulator
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'success', label: 'Success' },
                      { id: 'pending', label: 'Pending' },
                      { id: 'failed', label: 'Failed' },
                      { id: 'cancelled', label: 'Cancelled' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`checkout-demo-outcome-${opt.id}`}
                      onClick={() => {
                        setDemoOutcome(opt.id);
                        setPaymentError(null);
                      }}
                      className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors min-h-[40px] ${
                        demoOutcome === opt.id
                          ? 'border-[#A981FF] bg-[#A981FF] text-white'
                          : 'border-[#EAE6F0] bg-white text-[#211B2B]'
                      }`}
                    >
                      Simulate {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {pendingRef && (
              <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#A981FF] text-xs space-y-2">
                <div className="font-semibold text-[#30102F] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#A981FF]" />
                  {bachsCheckoutUrl
                    ? `Bachs Hosted Checkout Ready (${pendingRef})`
                    : `Payment Pending Confirmation (${pendingRef})`}
                </div>
                <p className="text-[#4A4356]">
                  {bachsCheckoutUrl
                    ? 'Complete your NGN card or bank transfer on Bachs, then return here and click Verify Completed Payment.'
                    : 'Payment has not cleared yet — no paid order has been issued. Re-verify once bank transfer completes or cancel to release your reserved stock.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {bachsCheckoutUrl && (
                    <a
                      href={bachsCheckoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#30102F] text-white font-semibold"
                    >
                      Open Bachs Checkout
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleReverifyPending}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A981FF] text-white font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Re-verify &amp; Complete Payment
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={async () => {
                      if (!pendingRef.startsWith('LOCAL-PEND-')) {
                        await cancelPaymentSessionApi(pendingRef);
                      }
                      setPendingRef(null);
                      setBachsCheckoutUrl(null);
                      setIdempotencyKey(`idem-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#211B2B] font-medium"
                  >
                    Cancel Session &amp; Release Stock
                  </button>
                </div>
              </div>
            )}

            {paymentError && (
              <div
                data-testid="checkout-payment-error"
                className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] font-medium"
              >
                {paymentError}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] flex items-center gap-2.5">
              <ProtectionShield3DIcon className="w-7 h-7 shrink-0" />
              <span>
                Protected by a {inspectionHours}-hour post-delivery inspection window starting only after verified physical delivery or pickup confirmation.
              </span>
            </div>

            {hasUnavailableDestination && (
              <div
                data-testid="checkout-unavailable-destination-banner"
                role="alert"
                className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FEB2B2] text-xs text-[#9B2C2C] space-y-1"
              >
                <div className="font-semibold">
                  Delivery unavailable to {stateName}
                </div>
                <p className="text-[11px] leading-relaxed">
                  {unavailableDestinations.map((d) => `${d.vendorName}: ${d.reason}`).join(' · ')}
                </p>
                <p className="text-[11px]">
                  Please select a different delivery state or switch to In-Store Pickup to continue.
                </p>
              </div>
            )}

            {hasUnconfiguredPreorderDispatch && (
              <div
                data-testid="checkout-unconfigured-dispatch-banner"
                role="alert"
                className="p-3 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] text-xs text-[#30102F] space-y-1"
              >
                <div className="font-semibold">
                  Nigerian Dispatch Location Required Before Checkout
                </div>
                <p className="text-[11px] leading-relaxed text-[#574D66]">
                  {unconfiguredPreorderVendors.map((d) => d.reason).join(' · ')}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="submit"
                disabled={isSubmitting || hasUnavailableDestination || hasUnconfiguredPreorderDispatch}
                data-testid="checkout-submit-payment"
                className="w-full py-3 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[48px] tabular-nums"
              >
                <Lock className="w-4 h-4" />
                {isSubmitting
                  ? 'Verifying Payment...'
                  : hasUnconfiguredPreorderDispatch
                  ? 'Delivery Rate Not Configured'
                  : hasUnavailableDestination
                  ? `Delivery Unavailable to ${stateName}`
                  : isGuestSession
                  ? `Verify Phone & Continue (${formatNaira(finalPayableNaira)})`
                  : finalPayableNaira === 0
                  ? 'Confirm Order (Covered by Credits)'
                  : `Pay ${formatNaira(finalPayableNaira)}`}
              </button>

              <button
                type="button"
                onClick={onBackToShopping || handleCloseReset}
                className="w-full py-2.5 px-4 rounded-xl border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-xs font-medium text-[#211B2B] inline-flex items-center justify-center gap-1.5"
              >
                <ProtectedBag3DIcon className="w-5 h-5 shrink-0" />
                ← Continue Shopping / Add More Items
              </button>
            </div>
          </form>
        )}

        {/* Simulated 4-Digit SMS OTP Popup for Visitor Sign-up */}
        {showOtpPopup && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Enter 4-digit SMS verification code"
            className="fixed inset-0 z-[75] bg-black/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleVerifyOtp}
              className="bg-white rounded-2xl max-w-sm w-full border border-[#D0BCFC] shadow-2xl p-5 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-[#F5F0FF] text-[#A981FF] flex items-center justify-center">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#211B2B]">
                      Enter code sent to your phone
                    </h3>
                    <p className="text-[11px] text-[#716B7B]">Sent to {phone || 'your mobile'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOtpPopup(false)}
                  aria-label="Close OTP verification"
                  className="p-1.5 rounded-lg text-[#716B7B] hover:bg-[#FAF9FC]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]">
                Simulated SMS Demo Code: <strong className="font-mono text-sm">{DEMO_OTP_CODE}</strong>
              </div>

              <div>
                <label htmlFor="checkout-sms-otp" className="block font-medium text-[#211B2B] mb-1">
                  4-Digit SMS Code
                </label>
                <input
                  id="checkout-sms-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={4}
                  required
                  value={otpInput}
                  onChange={(e) => {
                    setOtpError(null);
                    setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  placeholder="4829"
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-[#A981FF] text-center font-mono text-lg tracking-[0.5em] text-[#211B2B] focus:outline-none"
                />
                {otpError && <p className="text-[#D9534F] mt-1 font-medium">{otpError}</p>}
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[42px]"
              >
                Verify &amp; Continue Checkout
              </button>
            </form>
          </div>
        )}
        {/* Conditional High-Value Order NIN Verification Modal (>= thresholdNaira) */}
        {showNinModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Verify your identity"
            data-testid="checkout-nin-modal"
            className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4"
          >
            <div className="bg-white rounded-2xl max-w-md w-full border border-[#D0BCFC] shadow-2xl p-5 space-y-4 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] text-[#A981FF] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#211B2B]">
                      Verify your identity
                    </h3>
                    <p className="text-[11px] text-[#716B7B]">
                      Required for purchases of {formatNaira(ninThresholdNaira)} or above
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNinModal(false)}
                  aria-label="Close identity verification"
                  className="p-1.5 rounded-lg text-[#716B7B] hover:bg-[#FAF9FC]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[11px] text-[#4A4356] leading-relaxed">
                Your order total is <strong>{formatNaira(finalPayableNaira)}</strong>. To protect high-value transactions and comply with Nigerian identity rules, please confirm your 11-digit National Identification Number (NIN) before payment.
              </p>

              {ninMismatchReported ? (
                <div className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] space-y-2">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Legal name mismatch reported
                  </div>
                  <p className="text-[11px]">
                    We have flagged this NIN check for review and kept your order details intact. No payment was charged. Contact Support@urplug.app or complete a purchase under {formatNaira(ninThresholdNaira)}.
                  </p>
                </div>
              ) : ninPendingNameConfirm ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] space-y-1">
                    <div className="text-[11px] font-medium">Verified Legal Name Returned by NIMC Check</div>
                    <div className="text-sm font-semibold text-[#211B2B]">{ninPendingNameConfirm}</div>
                    <div className="text-[11px] text-[#4A4356]">
                      Confirm that this legal name belongs to you to proceed straight to payment.
                    </div>
                  </div>
                  {ninError && (
                    <div className="p-2.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-medium">
                      {ninError}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={ninBusy}
                      data-testid="checkout-nin-confirm-btn"
                      onClick={handleConfirmNinAndContinue}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold min-h-[42px]"
                    >
                      {ninBusy ? 'Confirming...' : `Confirm & Pay ${formatNaira(finalPayableNaira)}`}
                    </button>
                    <button
                      type="button"
                      disabled={ninBusy}
                      data-testid="checkout-nin-mismatch-btn"
                      onClick={handleReportNinMismatchInCheckout}
                      className="py-2.5 px-3.5 rounded-xl border border-[#FED7D7] bg-white text-[#C53030] font-medium min-h-[42px]"
                    >
                      Report Mismatch
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleVerifyNinInCheckout} className="space-y-3">
                  <div>
                    <label htmlFor="checkout-nin-input" className="block font-medium text-[#211B2B] mb-1">
                      11-Digit National Identification Number (NIN)
                    </label>
                    <div className="relative">
                      <input
                        id="checkout-nin-input"
                        data-testid="checkout-nin-input"
                        type={showNinChars ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={11}
                        required
                        value={ninInput}
                        onChange={(e) => {
                          setNinError(null);
                          setNinInput(e.target.value.replace(/\D/g, '').slice(0, 11));
                        }}
                        placeholder="Enter 11 digits (e.g. 01234567890)"
                        className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-[#D0BCFC] bg-white font-mono text-sm text-[#211B2B] focus:outline-none focus:border-[#A981FF]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNinChars((v) => !v)}
                        aria-label={showNinChars ? 'Hide NIN digits' : 'Show NIN digits'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#716B7B] hover:text-[#211B2B]"
                      >
                        {showNinChars ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-start gap-2 text-[11px] text-[#4A4356] cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="checkout-nin-consent"
                      checked={ninConsentChecked}
                      onChange={(e) => {
                        setNinError(null);
                        setNinConsentChecked(e.target.checked);
                      }}
                      className="mt-0.5 rounded border-[#D0BCFC] accent-[#A981FF] shrink-0"
                    />
                    <span>
                      I consent under NDPA to UrPlug Tech Ltd. verifying my 11-digit NIN against an authorised NIMC identity verification provider solely for high-value order protection.
                    </span>
                  </label>

                  {ninError && (
                    <div className="p-2.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-medium">
                      {ninError}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={ninBusy}
                      data-testid="checkout-nin-submit"
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold min-h-[42px]"
                    >
                      {ninBusy ? 'Verifying...' : 'Verify my identity'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNinModal(false)}
                      className="py-2.5 px-4 rounded-xl border border-[#EAE6F0] bg-white text-[#211B2B] font-medium"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

export default CheckoutModal;
