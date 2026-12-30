import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  User,
  ShoppingBag,
  Heart,
  MapPin,
  CreditCard,
  ShieldCheck,
  HelpCircle,
  LogOut,
  ChevronRight,
  ArrowLeft,
  CheckCircle2,
  Plus,
  Activity,
  Gift,
  BookOpen,
  ClipboardCheck,
  TrendingDown,
  ShoppingCart,
  Trash2,
  Store,
  Bell,
  BellOff,
  Cake,
  FileText,
  Package,
  RotateCcw,
  Scale,
  Wrench,
  X,
  Lock,
  AlertTriangle,
} from 'lucide-react';
import {
  applyReferralCodeApi,
  confirmNinIdentityApi,
  createReturnCaseApi,
  decideCustomiseQuoteApi,
  decideCustomiseScopeChangeApi,
  escalateReturnCaseApi,
  fetchCustomiseRequestsApi,
  fetchLegalDocumentApi,
  fetchLegalDocumentsPublicApi,
  fetchMyLegalAcceptancesApi,
  fetchMyPrivacyRequestsApi,
  fetchPromoCreditsApi,
  fetchReferralOverviewApi,
  fetchReturnCasesApi,
  fetchVerificationStatusApi,
  getAuthSessionToken,
  LegalDocumentWithVersionsDto,
  payCustomiseRequestApi,
  PromoCreditsSummaryDto,
  ReferralOverviewDto,
  reportNinMismatchApi,
  sendContactOtpApi,
  submitNinVerificationApi,
  submitPrivacyRightsRequestApi,
  updateBirthdayPrefsApi,
  updateCustomerProfileApi,
  verifyContactOtpApi,
  type PrivacyRightsRequestDto,
  VerificationStatusResponse,
} from '../../utils/apiClient';
import { LegalMarkdownViewer } from '../legal/LegalMarkdownViewer';
import { CustomerDeliveryPreferencesCard } from './CustomerDeliveryPreferencesCard';
import {
  AuditLogEntry,
  CustomerAddress,
  CustomiseRequestDto,
  DeviceListing,
  DisputeReason,
  DisputeRecord,
  DisputeResolutionType,
  MessageConversation,
  Order,
  PaymentHold,
  ReturnCaseDto,
  UserReport,
  VendorStorefront,
  WarrantyClaim,
  WishlistItemRecord,
} from '../../types/marketplace';
import { formatNaira } from '../../utils/marketplace';
import { getWarrantyDaysRemaining, isWarrantyActive } from '../../utils/warranty';
import { getShortStateLabel, NIGERIAN_COMMERCIAL_HUBS } from '../../utils/nigerianStates';
import { SmartImage } from '../common/SmartImage';
import { ActivityHistoryView } from '../common/ActivityHistoryView';

export type CustomerSubScreen =
  | 'overview'
  | 'personal_info'
  | 'security_identity'
  | 'addresses'
  | 'orders'
  | 'returns'
  | 'customise_requests'
  | 'legal'
  | 'gifts'
  | 'warranties'
  | 'notifications_preferences'
  | 'privacy_rights'
  | 'rewards'
  | 'activity'
  | 'saved'
  | 'payment_methods'
  | 'protection'
  | 'help';

interface CustomerProfileViewProps {
  orders: Order[];
  warrantyClaims?: WarrantyClaim[];
  followedVendorIds?: string[];
  paymentHolds: PaymentHold[];
  conversations: MessageConversation[];
  disputes: DisputeRecord[];
  savedDevices: DeviceListing[];
  wishlistItems?: WishlistItemRecord[];
  vendors?: VendorStorefront[];
  onToggleSave?: (listingId: string) => void;
  onUpdateWishlistPrefs?: (
    listingId: string,
    prefs: {
      priceDropAlertEnabled?: boolean;
      restockAlertEnabled?: boolean;
      targetPriceNaira?: number | null;
    }
  ) => void;
  onAddToCart?: (listing: DeviceListing) => void;
  onToggleFollowVendor?: (vendorId: string) => void;
  savedAddresses?: CustomerAddress[];
  onAddSavedAddress?: (address: CustomerAddress) => void;
  listings?: DeviceListing[];
  auditLog?: AuditLogEntry[];
  buyerId?: string;
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  buyerState?: string;
  ninThresholdNaira?: number;
  initialCustomerSession?: {
    uid?: string;
    emailVerified?: boolean;
    phoneVerified?: boolean;
    ninStatus?: string;
    ninLast4?: string | null;
    verifiedLegalName?: string | null;
    ninMismatchReported?: boolean;
    ninMismatchNotes?: string | null;
    birthDay?: number | null;
    birthMonth?: number | null;
    birthdayOptIn?: boolean;
  } | null;
  onProfileSync?: () => void;
  onUpdateBuyerProfile?: (updates: { name: string; email?: string; phone: string; state: string }) => void;
  inspectionHours?: number;
  initialSubScreen?: CustomerSubScreen;
  initialConversationId?: string;
  initialOpenDisputeForm?: boolean;
  onNavigate: (view: string, extra?: any) => void;
  onOpenOrderDetail: (orderId: string) => void;
  onOpenGiftRecipientPortal?: (orderId: string, token?: string) => void;
  onSendMessage: (
    conversationId: string,
    text: string,
    senderRole: 'buyer' | 'vendor' | 'admin'
  ) => void;
  onOpenDispute: (payload: {
    orderId: string;
    conversationId: string;
    reason: DisputeReason;
    description: string;
    requestedResolution: DisputeResolutionType;
    evidenceFiles?: { fileName: string; type: 'image' | 'video' | 'document'; caption?: string }[];
  }) => void;
  onConfirmReceipt: (orderId: string) => void;
  onAcceptOrder: (orderId: string) => void;
  onViewProductDetails: (item: DeviceListing) => void;
  onViewVendorStorefront: (vendorId: string) => void;
  onSubmitReport?: (report: UserReport) => void;
  onOpenProtectionModal: () => void;
  onOpenHowItWorksModal: () => void;
  onOpenInspectionEducationModal?: () => void;
  onOpenPolicyCentre?: (slug?: string) => void;
  onSignOut: () => void;
  onBack?: () => void;
}

export const CustomerProfileView: React.FC<CustomerProfileViewProps> = ({
  orders,
  warrantyClaims = [],
  followedVendorIds = [],
  paymentHolds = [],
  conversations,
  disputes,
  savedDevices,
  wishlistItems = [],
  vendors = [],
  onToggleSave,
  onUpdateWishlistPrefs,
  onAddToCart,
  onToggleFollowVendor,
  savedAddresses,
  onAddSavedAddress,
  listings = [],
  auditLog = [],
  buyerId,
  buyerName = 'Ayodele Olayinka',
  buyerEmail = 'customer@usedright.demo',
  buyerPhone = '+234 803 892 4192',
  buyerState = 'Lagos State',
  ninThresholdNaira = 1_000_000,
  initialCustomerSession,
  onProfileSync,
  onUpdateBuyerProfile,
  inspectionHours = 24,
  initialSubScreen = 'overview',
  onNavigate,
  onOpenOrderDetail,
  onOpenGiftRecipientPortal,
  onViewProductDetails,
  onViewVendorStorefront,
  onOpenProtectionModal,
  onOpenHowItWorksModal,
  onOpenInspectionEducationModal,
  onOpenPolicyCentre,
  onSignOut,
  onBack,
}) => {
  const [subScreen, setSubScreen] = useState<CustomerSubScreen>(initialSubScreen);
  const [ordersFilter, setOrdersFilter] = useState<
    'all' | 'active' | 'inspection' | 'completed' | 'disputes'
  >('all');

  // Personal Information editable state
  const [fullName, setFullName] = useState(buyerName);
  const [emailInput, setEmailInput] = useState(buyerEmail);
  const [phone, setPhone] = useState(buyerPhone);
  const [selectedState, setSelectedState] = useState(buyerState);
  const [emailVerifiedState, setEmailVerifiedState] = useState(Boolean(initialCustomerSession?.emailVerified ?? true));
  const [phoneVerifiedState, setPhoneVerifiedState] = useState(Boolean(initialCustomerSession?.phoneVerified ?? true));
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(null);

  // Conditional NIN Identity Verification state (ZERO customer selfie or fake camera verification)
  const [verifStatus, setVerifStatus] = useState<VerificationStatusResponse['customer'] | null>(() =>
    initialCustomerSession
      ? {
          uid: initialCustomerSession.uid || buyerId || '',
          ninStatus: initialCustomerSession.ninStatus || 'not_started',
          ninMasked: initialCustomerSession.ninLast4
            ? `*******${initialCustomerSession.ninLast4}`
            : 'Not submitted',
          ninVerifiedName: initialCustomerSession.verifiedLegalName || null,
          verifiedLegalName: initialCustomerSession.verifiedLegalName || null,
          ninMismatchReported: Boolean(initialCustomerSession.ninMismatchReported),
          ninMismatchNotes: initialCustomerSession.ninMismatchNotes || null,
          ninVerifiedAt: null,
          livenessStatus: 'not_started',
          livenessVerifiedAt: null,
          faceMatchStatus: 'not_performed',
          profileAvatarFileId: null,
          birthDay: initialCustomerSession.birthDay ?? null,
          birthMonth: initialCustomerSession.birthMonth ?? null,
          birthdayOptIn: Boolean(initialCustomerSession.birthdayOptIn),
          lastBirthdayNotifiedYear: null,
        }
      : null
  );
  const [ninProviderConfigured, setNinProviderConfigured] = useState<boolean | null>(null);
  const [ninInput, setNinInput] = useState('');
  const [ninMaskedPreview, setNinMaskedPreview] = useState(false);
  const [ninConsentChecked, setNinConsentChecked] = useState(false);
  const [submittingNin, setSubmittingNin] = useState(false);
  const [confirmingNin, setConfirmingNin] = useState(false);
  const [reportingMismatch, setReportingMismatch] = useState(false);
  const [mismatchReason, setMismatchReason] = useState('');
  const [showMismatchBox, setShowMismatchBox] = useState(false);
  const [verifFeedback, setVerifFeedback] = useState<{
    tone: 'info' | 'warn' | 'error';
    text: string;
  } | null>(null);
  const [legalDocModal, setLegalDocModal] = useState<{ title: string; markdown: string } | null>(null);

  // Contact OTP state (verification required when email or phone changes)
  const [otpChannel, setOtpChannel] = useState<'phone' | 'email'>('phone');
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [otpFeedback, setOtpFeedback] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [otpPreviewCode, setOtpPreviewCode] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // NDPA Privacy Rights requests
  const [privacyReqType, setPrivacyReqType] = useState<PrivacyRightsRequestDto['requestType']>('access');
  const [privacyReqDetails, setPrivacyReqDetails] = useState('');
  const [privacyRequests, setPrivacyRequests] = useState<PrivacyRightsRequestDto[]>([]);
  const [privacyFeedback, setPrivacyFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const [birthDayDraft, setBirthDayDraft] = useState<number | ''>(
    initialCustomerSession?.birthDay ?? ''
  );
  const [birthMonthDraft, setBirthMonthDraft] = useState<number | ''>(
    initialCustomerSession?.birthMonth ?? ''
  );
  const [birthdayOptInDraft, setBirthdayOptInDraft] = useState<boolean>(
    Boolean(initialCustomerSession?.birthdayOptIn)
  );
  const [marketingOptInDraft, setMarketingOptInDraft] = useState<boolean>(false);
  const [savingBirthday, setSavingBirthday] = useState(false);
  const [birthdayFeedback, setBirthdayFeedback] = useState<{
    tone: 'info' | 'error';
    text: string;
  } | null>(null);
  const [promoCreditsSummary, setPromoCreditsSummary] = useState<PromoCreditsSummaryDto | null>(null);
  const [referralOverview, setReferralOverview] = useState<ReferralOverviewDto | null>(null);
  const [referralCodeDraft, setReferralCodeDraft] = useState('');
  const [referralFeedback, setReferralFeedback] = useState<{
    tone: 'info' | 'error';
    text: string;
  } | null>(null);

  const [returnCases, setReturnCases] = useState<ReturnCaseDto[]>([]);
  const [returnOrderId, setReturnOrderId] = useState<string>('');
  const [returnReason, setReturnReason] = useState<ReturnCaseDto['reason']>('defective_or_damaged');
  const [returnDescription, setReturnDescription] = useState('');
  const [returnFeedback, setReturnFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [submittingReturn, setSubmittingReturn] = useState(false);

  const [customiseRequests, setCustomiseRequests] = useState<CustomiseRequestDto[]>([]);
  const [customiseFeedback, setCustomiseFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [legalDocs, setLegalDocs] = useState<LegalDocumentWithVersionsDto[]>([]);
  const [legalAcceptances, setLegalAcceptances] = useState<any[]>([]);

  const loadVerificationStatus = useCallback(async () => {
    const pubDocsPromise = fetchLegalDocumentsPublicApi();
    if (!getAuthSessionToken()) {
      const pubDocsRes = await pubDocsPromise;
      if (pubDocsRes.ok && pubDocsRes.data?.documents) {
        setLegalDocs(pubDocsRes.data.documents);
      }
      return;
    }
    const [res, credRes, refRes, privRes, retRes, cusRes, pubDocsRes, accRes] = await Promise.all([
      fetchVerificationStatusApi(),
      fetchPromoCreditsApi(),
      fetchReferralOverviewApi(),
      fetchMyPrivacyRequestsApi(),
      fetchReturnCasesApi(),
      fetchCustomiseRequestsApi(),
      pubDocsPromise,
      fetchMyLegalAcceptancesApi(),
    ]);
    if (credRes.ok && credRes.data) setPromoCreditsSummary(credRes.data);
    if (refRes.ok && refRes.data) setReferralOverview(refRes.data);
    if (privRes.ok && privRes.data) setPrivacyRequests(privRes.data.requests || []);
    if (retRes.ok && retRes.data?.returnCases) setReturnCases(retRes.data.returnCases);
    if (cusRes.ok && cusRes.data?.requests) setCustomiseRequests(cusRes.data.requests);
    if (pubDocsRes.ok && pubDocsRes.data?.documents) setLegalDocs(pubDocsRes.data.documents);
    if (accRes.ok && accRes.data?.acceptances) setLegalAcceptances(accRes.data.acceptances);
    if (res.ok && res.data?.customer) {
      setVerifStatus(res.data.customer);
      if (res.data.providerReadiness?.nin) {
        setNinProviderConfigured(Boolean(res.data.providerReadiness.nin.configured));
      }
      setBirthDayDraft(res.data.customer.birthDay ?? '');
      setBirthMonthDraft(res.data.customer.birthMonth ?? '');
      setBirthdayOptInDraft(Boolean(res.data.customer.birthdayOptIn));
      setMarketingOptInDraft(Boolean(res.data.customer.marketingOptIn));
    }
  }, []);

  useEffect(() => {
    void loadVerificationStatus();
  }, [loadVerificationStatus, initialCustomerSession?.uid]);

  useEffect(() => {
    if (!initialCustomerSession) return;
    if (typeof initialCustomerSession.emailVerified === 'boolean') {
      setEmailVerifiedState(initialCustomerSession.emailVerified);
    }
    if (typeof initialCustomerSession.phoneVerified === 'boolean') {
      setPhoneVerifiedState(initialCustomerSession.phoneVerified);
    }
    if (initialCustomerSession.ninStatus) {
      setVerifStatus((prev) => ({
        uid: initialCustomerSession.uid || prev?.uid || buyerId || '',
        ninStatus: initialCustomerSession.ninStatus || prev?.ninStatus || 'not_started',
        ninMasked: initialCustomerSession.ninLast4
          ? `*******${initialCustomerSession.ninLast4}`
          : prev?.ninMasked || 'Not submitted',
        ninVerifiedName:
          initialCustomerSession.verifiedLegalName || prev?.ninVerifiedName || null,
        verifiedLegalName:
          initialCustomerSession.verifiedLegalName || prev?.verifiedLegalName || null,
        ninMismatchReported: Boolean(
          initialCustomerSession.ninMismatchReported ?? prev?.ninMismatchReported
        ),
        ninMismatchNotes:
          initialCustomerSession.ninMismatchNotes ?? prev?.ninMismatchNotes ?? null,
        ninVerifiedAt: prev?.ninVerifiedAt ?? null,
        livenessStatus: prev?.livenessStatus || 'not_started',
        livenessVerifiedAt: prev?.livenessVerifiedAt ?? null,
        faceMatchStatus: prev?.faceMatchStatus || 'not_performed',
        profileAvatarFileId: prev?.profileAvatarFileId ?? null,
        birthDay: initialCustomerSession.birthDay ?? prev?.birthDay ?? null,
        birthMonth: initialCustomerSession.birthMonth ?? prev?.birthMonth ?? null,
        birthdayOptIn: Boolean(initialCustomerSession.birthdayOptIn ?? prev?.birthdayOptIn),
        lastBirthdayNotifiedYear: prev?.lastBirthdayNotifiedYear ?? null,
      }));
    }
  }, [initialCustomerSession, buyerId]);

  useEffect(() => {
    setFullName(buyerName);
    setEmailInput(buyerEmail);
    setPhone(buyerPhone);
    setSelectedState(buyerState);
  }, [buyerName, buyerEmail, buyerPhone, buyerState]);

  const hasPendingContactEdit =
    emailInput.trim().toLowerCase() !== buyerEmail.trim().toLowerCase() ||
    phone.trim() !== buyerPhone.trim();

  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      const res = await updateCustomerProfileApi({
        name: fullName.trim() || buyerName,
        email: emailInput.trim() || buyerEmail,
        phone: phone.trim() || buyerPhone,
        shoppingLocation: selectedState,
      });
      if (res.backendUnavailable) {
        onUpdateBuyerProfile?.({
          name: fullName.trim() || buyerName,
          email: emailInput.trim() || buyerEmail,
          phone: phone.trim() || buyerPhone,
          state: selectedState,
        });
        setProfileFeedback({ tone: 'info', text: 'Personal information updated.' });
        return;
      }
      if (!res.ok || !res.data?.user) {
        setProfileFeedback({ tone: 'error', text: res.error || 'Could not update personal details.' });
        return;
      }
      onUpdateBuyerProfile?.({
        name: res.data.user.name,
        email: res.data.user.email,
        phone: res.data.user.phone,
        state: res.data.user.state,
      });
      setEmailVerifiedState(Boolean(res.data.user.emailVerified));
      setPhoneVerifiedState(Boolean(res.data.user.phoneVerified));
      const resets: string[] = [];
      if (res.data.verificationReset.email) resets.push('email');
      if (res.data.verificationReset.phone) resets.push('phone');
      if (resets.length > 0) {
        setOtpChannel(res.data.verificationReset.phone ? 'phone' : 'email');
        setProfileFeedback({
          tone: 'warn',
          text: `Saved. Because your ${resets.join(' and ')} changed, please verify with OTP below before treating it as trusted.`,
        });
      } else {
        setProfileFeedback({ tone: 'info', text: 'Personal information saved.' });
      }
      onProfileSync?.();
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitCustomerNin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = ninInput.replace(/\D/g, '');
    if (cleaned.length !== 11) {
      setVerifFeedback({
        tone: 'warn',
        text: 'Enter your complete 11-digit National Identification Number (leading zeroes preserved).',
      });
      return;
    }
    if (!ninConsentChecked) {
      setVerifFeedback({
        tone: 'warn',
        text: 'Please read the privacy notice and check the consent box before submitting.',
      });
      return;
    }
    setSubmittingNin(true);
    setVerifFeedback(null);
    try {
      const res = await submitNinVerificationApi({
        nin: cleaned,
        subjectRole: 'customer',
        consentAccepted: true,
      });
      if (!res.ok) {
        setVerifFeedback({
          tone: res.data?.duplicateFlagged || res.data?.ninStatus === 'pending' ? 'warn' : 'error',
          text: res.data?.message || res.error || 'NIN verification could not be completed.',
        });
        await loadVerificationStatus();
        return;
      }
      setNinInput('');
      setNinMaskedPreview(false);
      setVerifFeedback({
        tone: 'info',
        text:
          res.data?.message ||
          `NIN lookup succeeded (${res.data?.ninMasked || 'masked'}). Confirm your legal name below.`,
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setSubmittingNin(false);
    }
  };

  const handleConfirmVerifiedLegalName = async () => {
    setConfirmingNin(true);
    setVerifFeedback(null);
    try {
      const res = await confirmNinIdentityApi();
      if (!res.ok) {
        setVerifFeedback({ tone: 'error', text: res.error || 'Could not confirm verified legal name.' });
        return;
      }
      setVerifFeedback({
        tone: 'info',
        text: 'Verified legal name confirmed. Your public display name remains unchanged.',
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setConfirmingNin(false);
    }
  };

  const handleReportNinMismatch = async () => {
    setReportingMismatch(true);
    setVerifFeedback(null);
    try {
      const res = await reportNinMismatchApi(
        mismatchReason.trim() || 'Customer reported returned NIN legal name does not match.'
      );
      if (!res.ok) {
        setVerifFeedback({ tone: 'error', text: res.error || 'Could not report identity mismatch.' });
        return;
      }
      setShowMismatchBox(false);
      setMismatchReason('');
      setVerifFeedback({
        tone: 'warn',
        text:
          res.data?.message ||
          'Identity mismatch logged for support review. Purchases above the threshold require verified matching.',
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setReportingMismatch(false);
    }
  };

  const handleSaveBirthday = async (e: React.FormEvent) => {
    e.preventDefault();
    setBirthdayFeedback(null);
    setSavingBirthday(true);
    try {
      const dayVal = birthDayDraft === '' ? null : Number(birthDayDraft);
      const monthVal = birthMonthDraft === '' ? null : Number(birthMonthDraft);
      const res = await updateBirthdayPrefsApi({
        birthDay: dayVal,
        birthMonth: monthVal,
        birthdayOptIn: birthdayOptInDraft,
        marketingOptIn: marketingOptInDraft,
      });
      if (!res.ok) {
        setBirthdayFeedback({
          tone: 'error',
          text: res.error || 'Could not update birthday preferences.',
        });
        return;
      }
      setBirthdayFeedback({
        tone: 'info',
        text: 'Birthday day & month saved (no birth year collected or stored).',
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setSavingBirthday(false);
    }
  };

  // Delivery Addresses state (synced with lifted savedAddresses when provided)
  const [localAddresses, setLocalAddresses] = useState<CustomerAddress[]>([
    {
      id: 'addr-1',
      label: 'Home (Lekki)',
      fullName: buyerName,
      street: '14 Admiralty Way, Lekki Phase 1',
      city: 'Lagos Island',
      state: 'Lagos State',
      phone: '+234 803 892 4192',
      isDefault: true,
    },
  ]);
  const addresses = savedAddresses && savedAddresses.length > 0 ? savedAddresses : localAddresses;
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [newAddrLabel, setNewAddrLabel] = useState('');
  const [newAddrStreet, setNewAddrStreet] = useState('');
  const [newAddrCity, setNewAddrCity] = useState('Lagos');
  const [newAddrState, setNewAddrState] = useState(buyerState || 'Lagos State');
  const [newAddrPhone, setNewAddrPhone] = useState('');

  const myGiftOrders = orders.filter((o) => o.isGift);
  const eligibleReturnOrders = orders.filter((ord) => {
    if (!ord.deliveredAt) return false;
    const deliveredMs = new Date(ord.deliveredAt).getTime();
    return Date.now() - deliveredMs <= 30 * 24 * 60 * 60 * 1000;
  });

  useEffect(() => {
    setSubScreen(initialSubScreen);
  }, [initialSubScreen]);

  useEffect(() => {
    setSelectedState(buyerState);
  }, [buyerState]);

  const openChatForOrder = (orderId: string) => {
    const conv = conversations.find((c) => c.orderId === orderId);
    onNavigate('messages', {
      conversationId: conv?.id,
      openDisputeForm: false,
    });
  };

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAddrStreet.trim()) return;
    const newAddr: CustomerAddress = {
      id: `addr-${Date.now()}`,
      label: newAddrLabel.trim() || 'Additional Address',
      fullName: fullName.trim() || buyerName,
      street: newAddrStreet.trim(),
      city: newAddrCity.trim() || 'Lagos',
      state: newAddrState || selectedState || 'Lagos State',
      phone: newAddrPhone.trim() || phone,
    };
    if (onAddSavedAddress) {
      onAddSavedAddress(newAddr);
    } else {
      setLocalAddresses((prev) => [...prev, newAddr]);
    }
    setNewAddrLabel('');
    setNewAddrStreet('');
    setNewAddrPhone('');
    setShowAddAddress(false);
  };

  const handleSubmitReturnRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReturnFeedback(null);
    const targetOrderId = returnOrderId || eligibleReturnOrders[0]?.id || '';
    if (!targetOrderId) {
      setReturnFeedback({ tone: 'error', text: 'Select a delivered order within 30 days first.' });
      return;
    }
    setSubmittingReturn(true);
    try {
      const res = await createReturnCaseApi({
        orderId: targetOrderId,
        reason: returnReason,
        description: returnDescription.trim(),
      });
      if (!res.ok || !res.data?.returnCase) {
        setReturnFeedback({ tone: 'error', text: res.error || 'Could not submit return request.' });
        return;
      }
      setReturnDescription('');
      setReturnFeedback({
        tone: 'info',
        text: `Return request ${res.data.returnCase.caseNumber} submitted under UrPlug's mandatory 30-day vendor return guarantee.`,
      });
      await loadVerificationStatus();
    } finally {
      setSubmittingReturn(false);
    }
  };

  const getHonestNinLabel = (raw?: string): string => {
    const s = String(raw || 'not_started').toLowerCase();
    if (s === 'verified' || s === 'passed') return 'Verified';
    if (s === 'not_configured') return 'Not Configured';
    if (s === 'pending') return 'Verification Pending';
    if (s === 'failed') return 'Verification Failed';
    if (s === 'mismatch') return 'Identity Mismatch';
    if (s === 'temporarily_unavailable') return 'Provider Unavailable';
    if (s === 'manual_review') return 'Manual Review Required';
    return 'Identity not verified';
  };

  const hasMeaningfulRewards = Boolean(
    (promoCreditsSummary && (promoCreditsSummary.activeTotalNaira > 0 || promoCreditsSummary.credits.length > 0)) ||
      (referralOverview && (referralOverview.referralsMade.length > 0 || referralOverview.referredByClaim))
  );

  const initials = (fullName || buyerName || 'UR')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || 'UR';

  const accountSectionRows = [
    {
      id: 'personal_info' as CustomerSubScreen,
      label: 'Personal Information',
      subtitle: `${fullName} · Shopping Location: ${getShortStateLabel(selectedState)}`,
      icon: User,
      onClick: () => setSubScreen('personal_info'),
    },
    {
      id: 'security_identity' as CustomerSubScreen,
      label: 'Security and Identity',
      subtitle: getHonestNinLabel(verifStatus?.ninStatus),
      icon: Lock,
      onClick: () => setSubScreen('security_identity'),
    },
    {
      id: 'addresses' as CustomerSubScreen,
      label: 'Delivery Addresses',
      subtitle: `${addresses.length} saved address${addresses.length === 1 ? '' : 'es'}`,
      icon: MapPin,
      onClick: () => setSubScreen('addresses'),
    },
  ];

  const ordersSupportRows = [
    {
      id: 'orders' as CustomerSubScreen,
      label: 'My Orders',
      subtitle: 'Track dispatch, delivery & 24-hour inspection',
      icon: ShoppingBag,
      badge: orders.length > 0 ? orders.length : undefined,
      onClick: () => setSubScreen('orders'),
    },
    {
      id: 'returns' as CustomerSubScreen,
      label: 'Returns and Refunds',
      subtitle: '30-day return requests & delivery fee sharing rules',
      icon: RotateCcw,
      badge: returnCases.length > 0 ? returnCases.length : undefined,
      onClick: () => setSubScreen('returns'),
    },
    {
      id: 'warranties' as CustomerSubScreen,
      label: 'Warranties',
      subtitle: `${orders.filter((o) => o.warranty && isWarrantyActive(o.warranty)).length} active warranty certificates`,
      icon: ShieldCheck,
      badge: orders.filter((o) => o.warranty && isWarrantyActive(o.warranty)).length || undefined,
      onClick: () => setSubScreen('warranties'),
    },
    {
      id: 'customise_requests' as CustomerSubScreen,
      label: 'Customisation Requests',
      subtitle: 'Quotes, masked serial handovers & approvals',
      icon: Wrench,
      badge: customiseRequests.length > 0 ? customiseRequests.length : undefined,
      onClick: () => setSubScreen('customise_requests'),
    },
    ...(myGiftOrders.length > 0
      ? [
          {
            id: 'gifts' as CustomerSubScreen,
            label: 'Gift Orders',
            subtitle: `${myGiftOrders.length} sent gift order${myGiftOrders.length === 1 ? '' : 's'} · Recipient Portal`,
            icon: Gift,
            badge: myGiftOrders.length,
            onClick: () => setSubScreen('gifts'),
          },
        ]
      : []),
    {
      id: 'payment_methods' as CustomerSubScreen,
      label: 'Payments & Receipts',
      subtitle: 'Bachs transaction receipts & protected holds',
      icon: CreditCard,
      onClick: () => setSubScreen('payment_methods'),
    },
    {
      id: 'saved' as CustomerSubScreen,
      label: 'Saved Devices & Stores',
      subtitle: `${savedDevices.length} saved devices · ${followedVendorIds.length} stores`,
      icon: Heart,
      badge: savedDevices.length > 0 ? savedDevices.length : undefined,
      onClick: () => setSubScreen('saved'),
    },
  ];

  const preferencesPrivacyRows = [
    {
      id: 'notifications_preferences' as CustomerSubScreen,
      label: 'Notifications and Preferences',
      subtitle: 'Birthday greetings (day & month only) and deal updates',
      icon: Bell,
      onClick: () => setSubScreen('notifications_preferences'),
    },
    {
      id: 'privacy_rights' as CustomerSubScreen,
      label: 'Privacy and Data Rights',
      subtitle: 'NDPA data access, correction & deletion requests',
      icon: FileText,
      onClick: () => setSubScreen('privacy_rights'),
    },
    {
      id: 'activity' as CustomerSubScreen,
      label: 'Activity History',
      subtitle: 'Order events, chat logs & dispute timeline',
      icon: Activity,
      onClick: () => setSubScreen('activity'),
    },
    {
      id: 'legal' as CustomerSubScreen,
      label: 'Legal & Protection',
      subtitle: `${legalDocs.length || 7} UrPlug legal policies & ${inspectionHours}h inspection rules`,
      icon: Scale,
      onClick: () => setSubScreen('legal'),
    },
    {
      id: 'help' as CustomerSubScreen,
      label: 'Help & Support',
      subtitle: 'Guides, inspection checklist & dispute assistance',
      icon: HelpCircle,
      onClick: () => setSubScreen('help'),
    },
  ];

  const profileMenuGroups: {
    groupTitle: string;
    rows: {
      id: CustomerSubScreen;
      label: string;
      subtitle: string;
      icon: any;
      badge?: string | number;
      onClick: () => void;
    }[];
  }[] = [
    { groupTitle: 'Account', rows: accountSectionRows },
    { groupTitle: 'Orders and Support', rows: ordersSupportRows },
    { groupTitle: 'Preferences and Privacy', rows: preferencesPrivacyRows },
    ...(hasMeaningfulRewards
      ? [
          {
            groupTitle: 'Rewards',
            rows: [
              {
                id: 'rewards' as CustomerSubScreen,
                label: 'Promotional Credits & Referral Rewards',
                subtitle: `${formatNaira(promoCreditsSummary?.activeTotalNaira || 0)} available checkout credits`,
                icon: Gift,
                onClick: () => setSubScreen('rewards'),
              },
            ],
          },
        ]
      : []),
  ];

  const isOrdersFullScreen = subScreen === 'orders';

  return (
    <div
      className={`mx-auto px-3 sm:px-6 lg:px-8 py-5 md:pb-12 space-y-4 font-sans ${
        isOrdersFullScreen
          ? 'max-w-5xl pb-[calc(8.5rem+env(safe-area-inset-bottom))]'
          : 'max-w-3xl pb-[calc(6.75rem+env(safe-area-inset-bottom))]'
      }`}
    >
      {/* Clean Mobile-First Account Header */}
      {!isOrdersFullScreen && (
        <div className="bg-gradient-to-br from-white via-[#FAF8F4] to-[#F5F0FF] rounded-2xl border border-[#D0BCFC]/70 shadow-sm p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {(subScreen !== 'overview' || onBack) && (
              <button
                type="button"
                onClick={() => {
                  if (subScreen !== 'overview') setSubScreen('overview');
                  else onBack?.();
                }}
                aria-label="Go back"
                className="w-10 h-10 rounded-full border border-[#D0BCFC] bg-white hover:border-[#A981FF] flex items-center justify-center text-[#30102F] shrink-0 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div
              aria-hidden="true"
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#D0BCFC] to-[#B796FE] text-[#30102F] text-base font-bold flex items-center justify-center shrink-0 ring-2 ring-white shadow-xs"
            >
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[20px] sm:text-[22px] font-bold tracking-tight text-[#24212B] truncate leading-tight">
                  {fullName}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-[#D0BCFC] text-[11px] font-semibold text-[#30102F]">
                  Active
                </span>
              </div>
              <p className="text-[13px] text-[#574D66] truncate mt-0.5">{emailInput}</p>
            </div>
          </div>
          {subScreen !== 'overview' && (
            <button
              type="button"
              onClick={() => setSubScreen('overview')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D0BCFC] bg-white hover:border-[#A981FF] text-[13px] font-semibold text-[#30102F] shrink-0 min-h-[40px] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#7E4EF2]" />
              Profile
            </button>
          )}
        </div>
      )}

      {/* OVERVIEW: CLEAN MOBILE-FIRST ACCOUNT HUB */}
      {subScreen === 'overview' && (
        <div data-testid="customer-profile-overview" className="space-y-5">
          {profileMenuGroups.map((group) => (
            <section key={group.groupTitle} className="space-y-2">
              <h2 className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#5B4F6B]">
                {group.groupTitle}
              </h2>
              <div className="bg-white rounded-2xl border border-[#EAE6F0] shadow-xs divide-y divide-[#EAE6F0] overflow-hidden">
                {group.rows.map((row) => {
                  const Icon = row.icon;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={row.onClick}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors min-h-[60px] hover:bg-[#F5F0FF]/55"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F5F0FF] to-[#EDE4FF] border border-[#D0BCFC]/60 text-[#30102F] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4 text-[#7E4EF2]" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[15px] font-semibold text-[#24212B]">{row.label}</div>
                          <div className="text-[13px] text-[#665E73] truncate">{row.subtitle}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {row.badge !== undefined && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#D0BCFC] text-[#30102F] text-xs font-bold tabular-nums">
                            {row.badge}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-[#716B7B]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <div className="bg-white rounded-2xl border border-[#EAE6F0] overflow-hidden">
            <button
              type="button"
              onClick={onSignOut}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors min-h-[60px] hover:bg-[#FFF5F5]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] flex items-center justify-center shrink-0">
                  <LogOut className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-medium text-[#C53030]">Sign Out</div>
                  <div className="text-[13px] text-[#716B7B] truncate">
                    Exit your customer account on this device
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#C53030]" />
            </button>
          </div>
        </div>
      )}

      {subScreen === 'warranties' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
          <div>
            <h2 className="text-base font-semibold text-[#211B2B]">
              My 3-Month Hardware Warranties
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Immutable 3-month vendor warranty certificates activated automatically upon verified delivery.
            </p>
          </div>
          {orders.filter((o) => o.warranty).length === 0 ? (
            <p className="text-[#716B7B]">
              No warranty certificates yet. Certificates activate automatically once an order is delivered.
            </p>
          ) : (
            <div className="space-y-2.5">
              {orders
                .filter((o) => o.warranty)
                .map((ord) => {
                  const w = ord.warranty!;
                  const daysLeft = getWarrantyDaysRemaining(w);
                  const active = isWarrantyActive(w);
                  return (
                    <div
                      key={ord.id}
                      className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-mono font-semibold text-[#211B2B]">
                          {w.warrantyId} · {w.deviceTitle}
                        </div>
                        <div className="text-[11px] text-[#716B7B]">
                          {w.vendorName} ({w.vendorNumber}) · Status: {w.status}
                          {active && daysLeft > 0 ? ` · ${daysLeft} days left` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(ord.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                      >
                        View / Claim
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* SENT GIFT ORDERS */}
      {subScreen === 'gifts' && (
        <div data-testid="profile-gifts-view" className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3 text-xs">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">
                Sent Gift Orders ({myGiftOrders.length})
              </h2>
              <p className="text-[#716B7B] mt-0.5">
                Preview the price-free Gift Recipient Portal for any gift order you sent.
              </p>
            </div>
            {myGiftOrders.length === 0 ? (
              <p className="text-[#716B7B]">No sent gift orders yet.</p>
            ) : (
              <div className="space-y-2.5">
                {myGiftOrders.map((gOrd) => (
                  <div
                    key={gOrd.id}
                    className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-[#211B2B]">
                        {gOrd.listing.title} → {gOrd.giftDetails?.recipientName || gOrd.deliveryAddress.fullName}
                      </div>
                      <div className="text-[11px] text-[#716B7B]">
                        {gOrd.orderNumber} ·{' '}
                        {gOrd.giftDetails?.senderVisibility === 'anonymous'
                          ? 'Anonymous Sender'
                          : 'Named Sender'}{' '}
                        · {gOrd.fulfillmentStatus.replace(/_/g, ' ')}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(gOrd.id)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-[#EAE6F0] font-medium text-[#211B2B]"
                      >
                        Order Detail
                      </button>
                      {onOpenGiftRecipientPortal && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenGiftRecipientPortal(
                              gOrd.id,
                              gOrd.giftDetails?.recipientPortalToken
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          Recipient Portal
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PERSONAL INFORMATION (Dedicated Page — Display Name, Contact, Shopping Location + Contact OTP) */}
      {subScreen === 'personal_info' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#30102F]">
              Personal Information
            </h2>
            <p className="text-[13px] text-[#716B7B] mt-1">
              Manage your UrPlug display name, contact details, and Shopping Location. Delivery addresses live separately under Delivery Addresses.
            </p>
          </div>

          {profileFeedback && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-[14px] flex items-center gap-2 ${
                profileFeedback.tone === 'error'
                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                  : profileFeedback.tone === 'warn'
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{profileFeedback.text}</span>
            </div>
          )}

          <form onSubmit={handleSavePersonalInfo} className="space-y-4">
            <div>
              <label htmlFor="profile-display-name" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                Full Name (Display Name)
              </label>
              <input
                id="profile-display-name"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="profile-email-input" className="text-[13px] font-medium text-[#30102F]">
                  Email Address
                </label>
                <span
                  className={`text-xs font-medium ${
                    emailVerifiedState ? 'text-[#238653]' : 'text-[#B45309]'
                  }`}
                >
                  {emailVerifiedState ? 'OTP Verified' : 'Needs OTP verification'}
                </span>
              </div>
              <input
                id="profile-email-input"
                data-testid="profile-email-input"
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="profile-phone-input" className="text-[13px] font-medium text-[#30102F]">
                  Phone Number
                </label>
                <span
                  className={`text-xs font-medium ${
                    phoneVerifiedState ? 'text-[#238653]' : 'text-[#B45309]'
                  }`}
                >
                  {phoneVerifiedState ? 'OTP Verified' : 'Needs OTP verification'}
                </span>
              </div>
              <input
                id="profile-phone-input"
                data-testid="profile-phone-input"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
              />
            </div>

            <div>
              <label htmlFor="profile-customer-state" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                Shopping Location
              </label>
              <select
                id="profile-customer-state"
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
              >
                {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                  <option key={hub.value} value={hub.value}>
                    {hub.label}
                  </option>
                ))}
              </select>
              <p className="text-[13px] text-[#716B7B] mt-1.5">
                We use your location to help show relevant vendors and products.
              </p>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white text-[15px] font-semibold min-h-[46px]"
            >
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </form>

          {/* Contact OTP Verification (only visible when contact needs verification or is edited) */}
          {(!emailVerifiedState || !phoneVerifiedState || hasPendingContactEdit) && (
          <div data-testid="profile-contact-otp-section" className="pt-5 border-t border-[#EAE6F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-semibold text-[#30102F]">
                  Verify Contact Changes via OTP
                </h3>
                <p className="text-[13px] text-[#716B7B] mt-0.5">
                  Changed email addresses or phone numbers remain unverified until confirmed with a 6-digit OTP.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('phone');
                    setOtpFeedback(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium min-h-[36px] ${
                    otpChannel === 'phone'
                      ? 'bg-[#30102F] text-white border-[#30102F]'
                      : 'bg-white text-[#30102F] border-[#EAE6F0]'
                  }`}
                >
                  Phone OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('email');
                    setOtpFeedback(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium min-h-[36px] ${
                    otpChannel === 'email'
                      ? 'bg-[#30102F] text-white border-[#30102F]'
                      : 'bg-white text-[#30102F] border-[#EAE6F0]'
                  }`}
                >
                  Email OTP
                </button>
              </div>
            </div>

            {otpFeedback && (
              <div
                role="status"
                className={`p-3 rounded-xl border text-[13px] font-medium ${
                  otpFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : otpFeedback.tone === 'warn'
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
                }`}
              >
                {otpFeedback.text}
                {otpPreviewCode && (
                  <span className="ml-2 font-mono font-bold">Preview Code: {otpPreviewCode}</span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sendingOtp}
                onClick={async () => {
                  setSendingOtp(true);
                  setOtpFeedback(null);
                  setOtpPreviewCode(null);
                  try {
                    const res = await sendContactOtpApi(otpChannel);
                    if (!res.ok) {
                      setOtpFeedback({
                        tone: 'warn',
                        text: res.error || `${otpChannel.toUpperCase()} OTP delivery provider not configured.`,
                      });
                      return;
                    }
                    setOtpPreviewCode(res.data?.demoPreviewCode || null);
                    setOtpFeedback({
                      tone: 'info',
                      text: res.data?.message || `Verification code sent to your ${otpChannel}.`,
                    });
                  } finally {
                    setSendingOtp(false);
                  }
                }}
                className="px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-[13px] font-medium text-[#30102F] min-h-[44px]"
              >
                {sendingOtp ? 'Sending...' : `Send ${otpChannel === 'phone' ? 'SMS' : 'Email'} Code`}
              </button>

              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCodeInput}
                onChange={(e) => setOtpCodeInput(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code"
                className="w-36 px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-white font-mono text-[15px] min-h-[44px]"
              />
              <button
                type="button"
                disabled={verifyingOtp || otpCodeInput.length !== 6}
                onClick={async () => {
                  setVerifyingOtp(true);
                  setOtpFeedback(null);
                  try {
                    const res = await verifyContactOtpApi({ channel: otpChannel, code: otpCodeInput });
                    if (!res.ok) {
                      setOtpFeedback({ tone: 'error', text: res.error || 'Incorrect code.' });
                      return;
                    }
                    if (otpChannel === 'email') setEmailVerifiedState(true);
                    else setPhoneVerifiedState(true);
                    setOtpCodeInput('');
                    setOtpPreviewCode(null);
                    setOtpFeedback({
                      tone: 'info',
                      text: res.data?.message || `${otpChannel} verified!`,
                    });
                    onProfileSync?.();
                  } finally {
                    setVerifyingOtp(false);
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white text-[13px] font-semibold min-h-[44px]"
              >
                {verifyingOtp ? 'Checking...' : 'Verify Code'}
              </button>
            </div>
          </div>
          )}
        </div>
      )}

      {/* SECURITY & IDENTITY (Dedicated Page — Conditional NIN Only, ZERO Selfie or Fake Liveness) */}
      {subScreen === 'security_identity' && (
        <div data-testid="customer-security-identity-page" className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#30102F]">
              Security and Identity
            </h2>
            <p className="text-[14px] text-[#716B7B] mt-1">
              NIN verification is required for individual purchases of {formatNaira(ninThresholdNaira)} or above.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[#716B7B]">Identity Verification Status</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  verifStatus?.ninStatus === 'verified'
                    ? 'bg-[#ECFDF5] text-[#238653] border border-[#A7F3D0]'
                    : verifStatus?.ninStatus === 'mismatch' || verifStatus?.ninStatus === 'failed'
                    ? 'bg-[#FFF5F5] text-[#C53030] border border-[#FED7D7]'
                    : 'bg-[#D0BCFC] text-[#30102F]'
                }`}
              >
                {getHonestNinLabel(verifStatus?.ninStatus)}
              </span>
            </div>
            <div className="text-[15px] font-semibold text-[#30102F]">
              {getHonestNinLabel(verifStatus?.ninStatus)}
            </div>
            {verifStatus?.ninMasked && verifStatus.ninMasked !== 'Not submitted' && (
              <div className="text-[13px] font-mono text-[#716B7B]">
                Masked NIN: {verifStatus.ninMasked}
              </div>
            )}
            {(verifStatus?.verifiedLegalName || verifStatus?.ninVerifiedName) && (
              <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2">
                <div className="text-[13px] text-[#716B7B]">Verified Legal Name (Private)</div>
                <div className="text-[15px] font-semibold text-[#30102F]">
                  {verifStatus.verifiedLegalName || verifStatus.ninVerifiedName}
                </div>
                <p className="text-[12px] text-[#716B7B]">
                  Stored separately from your display name ({fullName}). Never shared publicly.
                </p>
                {verifStatus.ninStatus === 'verified' && !verifStatus.ninMismatchReported && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={confirmingNin}
                      onClick={() => void handleConfirmVerifiedLegalName()}
                      className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold min-h-[38px]"
                    >
                      {confirmingNin ? 'Confirming...' : 'Confirm Legal Name'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMismatchBox((v) => !v)}
                      className="px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#C53030] text-xs font-medium min-h-[38px]"
                    >
                      Report a mismatch
                    </button>
                  </div>
                )}
              </div>
            )}
            {ninProviderConfigured === false && verifStatus?.ninStatus !== 'verified' && (
              <div className="text-[13px] text-[#92400E] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Live NIMC verification provider is currently Not Configured in this environment.
              </div>
            )}
          </div>

          {showMismatchBox && (
            <div className="p-4 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] space-y-2.5">
              <label htmlFor="nin-mismatch-note" className="block text-[13px] font-medium text-[#C53030]">
                Explain the identity mismatch
              </label>
              <input
                id="nin-mismatch-note"
                type="text"
                value={mismatchReason}
                onChange={(e) => setMismatchReason(e.target.value)}
                placeholder="e.g. Returned legal name does not belong to me"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#FED7D7] bg-white text-[15px] text-[#30102F]"
              />
              <button
                type="button"
                disabled={reportingMismatch}
                onClick={() => void handleReportNinMismatch()}
                className="px-4 py-2.5 rounded-xl bg-[#C53030] text-white text-xs font-semibold min-h-[40px]"
              >
                {reportingMismatch ? 'Submitting...' : 'Submit Mismatch Report'}
              </button>
            </div>
          )}

          {verifFeedback && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-[13px] font-medium ${
                verifFeedback.tone === 'error'
                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                  : verifFeedback.tone === 'warn'
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
              }`}
            >
              {verifFeedback.text}
            </div>
          )}

          {verifStatus?.ninStatus !== 'verified' && (
            <form onSubmit={handleSubmitCustomerNin} className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3.5">
              <div>
                <h3 className="text-[16px] font-semibold text-[#30102F]">Verify your identity</h3>
                <p className="text-[13px] text-[#716B7B] mt-1 leading-relaxed">
                  Optional unless you place an order of {formatNaira(ninThresholdNaira)} or above. Your 11-digit NIN is encrypted at rest and checked with an authorised NIMC verification partner solely to confirm legal name identity and prevent duplicate-account fraud.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-[13px] text-[#30102F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ninConsentChecked}
                  onChange={(e) => setNinConsentChecked(e.target.checked)}
                  className="mt-1 accent-[#A981FF] shrink-0"
                />
                <span>
                  I consent to UrPlug processing my NIN under NDPA privacy rules strictly for identity verification and returning my masked NIN reference and verified legal name.
                </span>
              </label>

              <div>
                <label htmlFor="profile-nin-input" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                  National Identification Number (NIN)
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="profile-nin-input"
                    type={ninMaskedPreview ? 'password' : 'text'}
                    inputMode="numeric"
                    maxLength={11}
                    required
                    value={ninInput}
                    onBlur={() => {
                      if (ninInput.length === 11) setNinMaskedPreview(true);
                    }}
                    onFocus={() => setNinMaskedPreview(false)}
                    onChange={(e) => setNinInput(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="11-digit NIN (e.g. 01234567890)"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-white font-mono text-[16px] text-[#30102F] min-h-[46px]"
                  />
                  <button
                    type="submit"
                    disabled={submittingNin || ninInput.length !== 11 || !ninConsentChecked}
                    className="px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white text-[15px] font-semibold whitespace-nowrap min-h-[46px]"
                  >
                    {submittingNin ? 'Verifying...' : 'Verify my identity'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* NOTIFICATIONS & PREFERENCES (Dedicated Sub-Page — Day & Month Birthday Only + Marketing) */}
      {subScreen === 'notifications_preferences' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#30102F] flex items-center gap-2">
              <Cake className="w-5 h-5 text-[#A981FF]" />
              Notifications and Preferences
            </h2>
            <p className="text-[13px] text-[#716B7B] mt-1">
              UrPlug never collects or stores your birth year. Select your birth month and day for annual Lagos-timezone birthday greetings.
            </p>
          </div>

          {birthdayFeedback && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-[13px] font-medium ${
                birthdayFeedback.tone === 'error'
                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
              }`}
            >
              {birthdayFeedback.text}
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBirthdayFeedback(null);
              setSavingBirthday(true);
              try {
                const dayVal = birthDayDraft === '' ? null : Number(birthDayDraft);
                const monthVal = birthMonthDraft === '' ? null : Number(birthMonthDraft);
                const res = await updateBirthdayPrefsApi({
                  birthDay: dayVal,
                  birthMonth: monthVal,
                  birthdayOptIn: birthdayOptInDraft,
                  marketingOptIn: marketingOptInDraft,
                });
                if (!res.ok) {
                  setBirthdayFeedback({
                    tone: 'error',
                    text: res.error || 'Could not update notification preferences.',
                  });
                  return;
                }
                setBirthdayFeedback({
                  tone: 'info',
                  text: 'Notification preferences saved (day and month only).',
                });
                await loadVerificationStatus();
                onProfileSync?.();
              } finally {
                setSavingBirthday(false);
              }
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="profile-birth-month" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                  Birth Month
                </label>
                <select
                  id="profile-birth-month"
                  value={birthMonthDraft}
                  onChange={(e) => setBirthMonthDraft(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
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
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="profile-birth-day" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                  Birth Day
                </label>
                <select
                  id="profile-birth-day"
                  value={birthDayDraft}
                  onChange={(e) => setBirthDayDraft(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
                >
                  <option value="">Not set</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center gap-2.5 text-[14px] text-[#30102F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={birthdayOptInDraft}
                  onChange={(e) => setBirthdayOptInDraft(e.target.checked)}
                  className="accent-[#A981FF]"
                />
                <span>Receive an UrPlug birthday greeting on my special day</span>
              </label>
              <label className="flex items-center gap-2.5 text-[14px] text-[#30102F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={marketingOptInDraft}
                  onChange={(e) => setMarketingOptInDraft(e.target.checked)}
                  className="accent-[#A981FF]"
                />
                <span>Receive verified deal alerts and seasonal promotions</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingBirthday}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white text-[15px] font-semibold min-h-[46px]"
            >
              {savingBirthday ? 'Saving...' : 'Save Preferences'}
            </button>
          </form>
        </div>
      )}

      {/* PRIVACY & DATA RIGHTS (NDPA Dedicated Sub-Page) */}
      {subScreen === 'privacy_rights' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#30102F] flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#A981FF]" />
              Privacy and Data Rights (NDPA)
            </h2>
            <p className="text-[13px] text-[#716B7B] mt-1">
              Request access, correction, deletion, restriction, or withdraw consent regarding your personal data.
            </p>
          </div>

          {privacyFeedback && (
            <div
              className={`p-3.5 rounded-xl border text-[13px] font-medium ${
                privacyFeedback.tone === 'error'
                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
              }`}
            >
              {privacyFeedback.text}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label htmlFor="privacy-req-type" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                Request Type
              </label>
              <select
                id="privacy-req-type"
                value={privacyReqType}
                onChange={(e) => setPrivacyReqType(e.target.value as PrivacyRightsRequestDto['requestType'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F] min-h-[46px]"
              >
                <option value="access">Access My Data</option>
                <option value="correction">Correct Personal Data</option>
                <option value="deletion">Delete Account Data</option>
                <option value="restriction">Restrict Processing</option>
                <option value="withdraw_consent">Withdraw Consent</option>
                <option value="objection">Object to Processing</option>
              </select>
            </div>
            <div>
              <label htmlFor="privacy-req-details" className="block text-[13px] font-medium text-[#30102F] mb-1.5">
                Details
              </label>
              <textarea
                id="privacy-req-details"
                rows={3}
                value={privacyReqDetails}
                onChange={(e) => setPrivacyReqDetails(e.target.value)}
                placeholder="Describe your privacy request (at least 8 characters)..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[16px] text-[#30102F]"
              />
            </div>
            <button
              type="button"
              disabled={privacyReqDetails.trim().length < 8}
              onClick={async () => {
                setPrivacyFeedback(null);
                const res = await submitPrivacyRightsRequestApi({
                  requestType: privacyReqType,
                  details: privacyReqDetails.trim(),
                });
                if (!res.ok) {
                  setPrivacyFeedback({ tone: 'error', text: res.error || 'Could not submit privacy request.' });
                  return;
                }
                setPrivacyReqDetails('');
                setPrivacyFeedback({
                  tone: 'info',
                  text: 'Privacy rights request submitted to UrPlug Legal & Privacy team.',
                });
                await loadVerificationStatus();
              }}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-40 text-white text-[15px] font-semibold min-h-[46px]"
            >
              Submit Privacy Request
            </button>
          </div>

          {privacyRequests.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-[#EAE6F0]">
              {privacyRequests.slice(0, 6).map((pr) => (
                <div key={pr.id} className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex items-center justify-between gap-2 text-[13px]">
                  <span className="capitalize font-medium text-[#30102F]">
                    {pr.requestType.replace(/_/g, ' ')}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#D0BCFC] text-[#30102F] text-xs font-semibold capitalize">
                    {pr.status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* REWARDS (Only rendered when meaningful promotional credits or referral data exist) */}
      {subScreen === 'rewards' && hasMeaningfulRewards && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#30102F] flex items-center gap-2">
              <Gift className="w-5 h-5 text-[#A981FF]" />
              Promotional Credits &amp; Referral Rewards
            </h2>
            <p className="text-[13px] text-[#716B7B] mt-1">
              Promotional, cashback, and referral credits apply directly at checkout and are non-withdrawable.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
              <div className="text-xs text-[#716B7B]">Available Checkout Credits</div>
              <div className="text-xl font-semibold text-[#30102F] tabular-nums mt-1">
                {formatNaira(promoCreditsSummary?.activeTotalNaira || 0)}
              </div>
            </div>
            {referralOverview?.referralCode && (
              <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                <div className="text-xs text-[#716B7B]">Referral Code</div>
                <div className="text-lg font-bold font-mono text-[#30102F] mt-1">
                  {referralOverview.referralCode}
                </div>
                <div className="text-xs text-[#716B7B] mt-0.5">
                  Qualified referrals: {referralOverview.referralsMade.filter((r) => r.status === 'qualified').length}
                </div>
              </div>
            )}
          </div>

          {referralOverview && !referralOverview.referredByClaim && (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={referralCodeDraft}
                onChange={(e) => setReferralCodeDraft(e.target.value.toUpperCase())}
                placeholder="Enter referral code (e.g. UR-XXXXXX)"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] uppercase font-mono text-[15px] min-h-[46px]"
              />
              <button
                type="button"
                onClick={async () => {
                  setReferralFeedback(null);
                  const res = await applyReferralCodeApi(referralCodeDraft.trim());
                  if (!res.ok) {
                    setReferralFeedback({ tone: 'error', text: res.error || 'Invalid referral code.' });
                    return;
                  }
                  setReferralCodeDraft('');
                  setReferralFeedback({
                    tone: 'info',
                    text: `Referral code ${res.data?.claim.referralCode} linked!`,
                  });
                  await loadVerificationStatus();
                }}
                disabled={!referralCodeDraft.trim()}
                className="px-5 py-2.5 rounded-xl bg-[#A981FF] disabled:opacity-40 text-white text-[15px] font-semibold min-h-[46px]"
              >
                Apply Code
              </button>
            </div>
          )}

          {referralFeedback && (
            <div
              className={`p-3 rounded-xl border text-[13px] font-medium ${
                referralFeedback.tone === 'error'
                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#30102F]'
              }`}
            >
              {referralFeedback.text}
            </div>
          )}
        </div>
      )}

      {/* DELIVERY ADDRESSES */}
      {subScreen === 'addresses' && (
        <div className="space-y-4">
          <CustomerDeliveryPreferencesCard isAuthenticated />
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#211B2B]">Delivery Addresses</h2>
            <button
              type="button"
              onClick={() => setShowAddAddress((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#A981FF] text-white font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Address
            </button>
          </div>

          {showAddAddress && (
            <form
              onSubmit={handleAddAddress}
              className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Address label (e.g. Office)"
                  value={newAddrLabel}
                  onChange={(e) => setNewAddrLabel(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  placeholder="City (e.g. Victoria Island)"
                  value={newAddrCity}
                  onChange={(e) => setNewAddrCity(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <input
                  type="text"
                  required
                  placeholder="Full street address"
                  value={newAddrStreet}
                  onChange={(e) => setNewAddrStreet(e.target.value)}
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <input
                  type="tel"
                  placeholder="Phone number"
                  value={newAddrPhone}
                  onChange={(e) => setNewAddrPhone(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                />
                <select
                  aria-label="Address state in Nigeria"
                  value={newAddrState}
                  onChange={(e) => setNewAddrState(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                >
                  {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                    <option key={hub.value} value={hub.value}>
                      {hub.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#A981FF] text-white font-medium"
              >
                Save Address
              </button>
            </form>
          )}

          <div className="space-y-2.5">
            {addresses.map((a) => (
              <div key={a.id} className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="font-semibold text-[#211B2B]">{a.label}</div>
                <div className="text-[#4A4356] mt-0.5">
                  {a.street}, {a.city}, {a.state}
                </div>
                <div className="text-[#716B7B] mt-0.5">{a.phone}</div>
              </div>
            ))}
          </div>
        </div>
        </div>
      )}

      {/* MY ORDERS (Full-Screen Viewport Layout) */}
      {subScreen === 'orders' && (() => {
        const filteredOrders = orders.filter((ord) => {
          const st = ord.fulfillmentStatus;
          if (ordersFilter === 'all') return true;
          if (ordersFilter === 'inspection') {
            return st === 'Delivered' || st === 'Delivered_In_Inspection' || st === 'Buyer inspection';
          }
          if (ordersFilter === 'completed') {
            return st === 'Completed';
          }
          if (ordersFilter === 'disputes') {
            return (
              st === 'Disputed' ||
              st === 'Dispute_Opened' ||
              st === 'Refunded' ||
              disputes.some((d) => d.orderId === ord.id && d.status !== 'Closed')
            );
          }
          return !['Completed', 'Refunded', 'Disputed', 'Dispute_Opened'].includes(st);
        });

        const filterCounts = {
          all: orders.length,
          active: orders.filter(
            (o) => !['Completed', 'Refunded', 'Disputed', 'Dispute_Opened'].includes(o.fulfillmentStatus)
          ).length,
          inspection: orders.filter((o) =>
            ['Delivered', 'Delivered_In_Inspection', 'Buyer inspection'].includes(o.fulfillmentStatus)
          ).length,
          completed: orders.filter((o) => o.fulfillmentStatus === 'Completed').length,
          disputes: orders.filter(
            (o) =>
              o.fulfillmentStatus === 'Disputed' ||
              o.fulfillmentStatus === 'Dispute_Opened' ||
              o.fulfillmentStatus === 'Refunded' ||
              disputes.some((d) => d.orderId === o.id && d.status !== 'Closed')
          ).length,
        };

        return (
          <div data-testid="customer-orders-fullscreen" className="space-y-4 sm:space-y-5">
            <div>
              <h1 className="text-xl sm:text-2xl font-semibold text-[#24212B] tracking-tight">
                My Orders ({orders.length})
              </h1>
              <p className="text-xs sm:text-sm text-[#716B7B] mt-0.5">
                Track deliveries, verify 6-digit handover PINs, and manage your {inspectionHours}-hour inspection window.
              </p>
            </div>

            {/* Order Status Filter Tabs */}
            <div
              role="tablist"
              aria-label="Order status filter"
              className="flex items-center gap-1.5 overflow-x-auto pb-1"
            >
              {(
                [
                  { id: 'all', label: 'All Orders' },
                  { id: 'active', label: 'Active' },
                  { id: 'inspection', label: '24h Inspection' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'disputes', label: 'Disputes' },
                ] as const
              ).map((tab) => {
                const active = ordersFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setOrdersFilter(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 transition-colors min-h-[38px] tabular-nums ${
                      active
                        ? 'bg-[#A981FF] border-[#A981FF] text-white'
                        : 'bg-white border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
                    }`}
                  >
                    {tab.label} ({filterCounts[tab.id]})
                  </button>
                );
              })}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#EAE6F0] p-8 sm:p-10 text-center space-y-3">
                <Package className="w-8 h-8 text-[#A981FF] mx-auto" />
                <h2 className="text-sm font-semibold text-[#24212B]">
                  No {ordersFilter === 'all' ? '' : `${ordersFilter} `}orders found
                </h2>
                <p className="text-xs text-[#716B7B] max-w-sm mx-auto">
                  {ordersFilter === 'all'
                    ? 'When you place an order on UrPlug, your delivery PIN, tracking updates, and 24-hour inspection countdown will appear here.'
                    : 'Switch filter tabs to view orders in other stages.'}
                </p>
                {ordersFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setOrdersFilter('all')}
                    className="px-4 py-2 rounded-xl bg-[#F5F0FF] text-[#30102F] border border-[#D0BCFC] text-xs font-medium min-h-[40px]"
                  >
                    Show All Orders
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('explore')}
                    className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white text-xs font-medium min-h-[40px]"
                  >
                    Explore Marketplace
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="bg-white p-4 sm:p-5 rounded-2xl border border-[#EAE6F0] hover:border-[#D0BCFC] transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <SmartImage
                        src={ord.listing.images[0]}
                        alt={ord.listing.title}
                        category={ord.listing.category}
                        className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-contain bg-[#FAF8F4] border border-[#EAE6F0] p-1 shrink-0"
                      />
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[#24212B] tabular-nums">
                            {ord.subOrderNumber || ord.orderNumber}
                          </span>
                          {ord.parentOrderNumber && ord.parentOrderNumber !== ord.orderNumber && (
                            <span className="text-[11px] font-mono text-[#7E4EF2]">
                              Parent {ord.parentOrderNumber}
                            </span>
                          )}
                          {ord.isGift && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5F0FF] border border-[#D0BCFC] text-[10px] font-semibold text-[#7E4EF2]">
                              <Gift className="w-3 h-3" />
                              Gift → {ord.giftDetails?.recipientName || 'Recipient'}
                            </span>
                          )}
                          <span className="px-2.5 py-0.5 rounded-md bg-[#FAF8F4] border border-[#EAE6F0] font-semibold text-[#24212B]">
                            {ord.fulfillmentStatus.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-[#24212B] leading-snug">
                          {ord.listing.title}
                        </div>
                        <div className="text-xs text-[#716B7B] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                          <span>Vendor: {ord.vendorName || ord.listing.sellerName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#24212B]">
                            {formatNaira(ord.totalAmount)}
                          </span>
                          {ord.createdAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{new Date(ord.createdAt).toLocaleDateString()}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0 pt-1 md:pt-0">
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(ord.id)}
                        className="px-4 py-2.5 rounded-xl bg-white border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#24212B] min-h-[40px] whitespace-nowrap"
                      >
                        View Order
                      </button>
                      {ord.isGift && onOpenGiftRecipientPortal && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenGiftRecipientPortal(ord.id, ord.giftDetails?.recipientPortalToken)
                          }
                          className="px-4 py-2.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] font-medium text-[#30102F] min-h-[40px] whitespace-nowrap"
                        >
                          Gift Portal
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openChatForOrder(ord.id)}
                        className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white font-medium min-h-[40px] whitespace-nowrap"
                      >
                        Transaction Chat
                      </button>
                      {ord.deliveredAt &&
                        Date.now() - new Date(ord.deliveredAt).getTime() <= 30 * 24 * 60 * 60 * 1000 && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturnOrderId(ord.id);
                              setSubScreen('returns');
                            }}
                            className="px-3.5 py-2.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#24212B] min-h-[40px] whitespace-nowrap"
                          >
                            30-Day Return
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* ACTIVITY & HISTORY */}
      {subScreen === 'activity' && (
        <ActivityHistoryView
          role="buyer"
          orders={orders}
          listings={listings}
          conversations={conversations}
          disputes={disputes}
          auditLog={auditLog}
          onOpenOrder={onOpenOrderDetail}
          onOpenChat={(convId) =>
            onNavigate('messages', {
              conversationId: convId,
              openDisputeForm: false,
            })
          }
          onOpenListing={(lid) => {
            const target =
              listings.find((l) => l.id === lid) ||
              savedDevices.find((d) => d.id === lid);
            if (target) onViewProductDetails(target);
          }}
        />
      )}

      {/* SAVED DEVICES & FOLLOWED STORES */}
      {subScreen === 'saved' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#211B2B]">
                Saved Devices &amp; Price Alerts ({savedDevices.length})
              </h2>
              <p className="text-xs text-[#716B7B]">
                Receive instant alerts when a saved device drops in price or returns to stock.
              </p>
            </div>
            {savedDevices.length === 0 ? (
              <p className="text-xs text-[#716B7B]">No saved devices yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {savedDevices.map((d) => {
                  const rec = wishlistItems.find((w) => w.listingId === d.id);
                  const savedPrice = rec?.savedPriceNaira ?? d.price;
                  const savingsNaira = savedPrice > d.price ? savedPrice - d.price : 0;
                  const stock = Math.max(0, Number(d.stockQuantity ?? 0));
                  const isSoldOut = stock <= 0 || d.status !== 'Active';
                  const priceAlertOn = rec?.priceDropAlertEnabled ?? true;
                  const restockAlertOn = rec?.restockAlertEnabled ?? true;

                  return (
                    <div
                      key={d.id}
                      className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-col gap-3 text-xs"
                    >
                      <div className="flex items-start gap-3">
                        <SmartImage
                          src={d.images[0]}
                          alt={d.title}
                          category={d.category}
                          className="w-16 h-16 rounded-xl object-cover border border-[#EAE6F0] shrink-0"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-semibold text-[#211B2B] truncate">{d.title}</div>
                            {onToggleSave && (
                              <button
                                type="button"
                                onClick={() => onToggleSave(d.id)}
                                aria-label={`Remove ${d.title}`}
                                className="text-[#716B7B] hover:text-[#C53030] p-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 tabular-nums">
                            <span className="font-semibold text-[#211B2B]">
                              {formatNaira(d.price)}
                            </span>
                            {savingsNaira > 0 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F0F9F4] text-[#238653] border border-[#CBEAD8] text-[10px] font-semibold">
                                <TrendingDown className="w-3 h-3" />
                                -{formatNaira(savingsNaira)}
                              </span>
                            )}
                            {isSoldOut ? (
                              <span className="text-[10px] text-[#716B7B] px-1.5 py-0.5 rounded bg-white border border-[#EAE6F0]">
                                Sold Out
                              </span>
                            ) : stock === 1 ? (
                              <span className="text-[10px] text-[#C53030] px-1.5 py-0.5 rounded bg-[#FFF5F5] border border-[#FED7D7]">
                                Last unit
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#238653] px-1.5 py-0.5 rounded bg-[#F0F9F4] border border-[#CBEAD8]">
                                {stock} in stock
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {rec && onUpdateWishlistPrefs && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateWishlistPrefs(d.id, { priceDropAlertEnabled: !priceAlertOn })
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-medium ${
                              priceAlertOn
                                ? 'bg-[#F5F0FF] text-[#30102F] border-[#D0BCFC]'
                                : 'bg-white text-[#716B7B] border-[#EAE6F0]'
                            }`}
                          >
                            {priceAlertOn ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
                            Price Alerts
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateWishlistPrefs(d.id, { restockAlertEnabled: !restockAlertOn })
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-medium ${
                              restockAlertOn
                                ? 'bg-[#F0F9F4] text-[#238653] border-[#CBEAD8]'
                                : 'bg-white text-[#716B7B] border-[#EAE6F0]'
                            }`}
                          >
                            Restock Alerts
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#EAE6F0]">
                        <button
                          type="button"
                          onClick={() => onViewProductDetails(d)}
                          className="text-[#A981FF] font-medium hover:underline"
                        >
                          View Details →
                        </button>
                        {onAddToCart && (
                          <button
                            type="button"
                            disabled={isSoldOut}
                            onClick={() => onAddToCart(d)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-45 text-white font-medium"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            {isSoldOut ? 'Out of Stock' : 'Add to Cart'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#211B2B]">
              Followed Stores ({followedVendorIds.length})
            </h3>
            {followedVendorIds.length === 0 ? (
              <p className="text-xs text-[#716B7B]">No followed vendor storefronts yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {followedVendorIds.map((vid) => {
                  const vendor = vendors.find((v) => v.id === vid);
                  return (
                    <div
                      key={vid}
                      className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Store className="w-4 h-4 text-[#A981FF] shrink-0" />
                        <span className="font-medium text-[#211B2B] truncate">
                          {vendor?.name || vid}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onViewVendorStorefront(vid)}
                          className="text-[#A981FF] font-medium hover:underline"
                        >
                          Visit
                        </button>
                        {onToggleFollowVendor && (
                          <button
                            type="button"
                            onClick={() => onToggleFollowVendor(vid)}
                            className="text-[#716B7B] hover:text-[#C53030]"
                          >
                            Unfollow
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PAYMENTS, REFUNDS & RECEIPTS (REAL LEDGER-BACKED HISTORY ONLY) */}
      {subScreen === 'payment_methods' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-base font-semibold text-[#24212B]">Payments, Refunds &amp; Receipts</h2>
            <p className="text-[#716B7B] mt-0.5">
              UrPlug processes card and bank transfer checkouts via verified Bachs sessions. Raw card numbers or bank credentials are never stored locally.
            </p>
          </div>

          {promoCreditsSummary && (
            <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[#24212B]">Available Checkout Promotional Credits</div>
                <div className="text-[11px] text-[#4A4356]">
                  Non-withdrawable checkout credits automatically eligible at payment
                </div>
              </div>
              <div className="text-base font-semibold text-[#7E4EF2] tabular-nums">
                {formatNaira(promoCreditsSummary.activeTotalNaira)}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <h3 className="font-semibold text-[#24212B]">Order Payment Receipts &amp; Holds ({orders.length})</h3>
            {orders.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-[#716B7B]">
                No completed payments or receipts yet. Verified Bachs checkout references and payment hold statuses appear here once you place an order.
              </div>
            ) : (
              orders.map((ord) => {
                const hold = paymentHolds.find((h) => h.orderId === ord.id);
                return (
                  <div
                    key={ord.id}
                    className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[#24212B]">
                        {ord.listing.title}
                      </div>
                      <div className="font-mono text-[11px] text-[#716B7B]">
                        {ord.orderNumber}
                        {ord.transactionNumber ? ` · Ref: ${ord.transactionNumber}` : ''}
                      </div>
                      <div className="text-[11px] text-[#4A4356]">
                        Payment Status: <strong>{ord.paymentStatus}</strong>
                        {hold ? ` · Hold State: ${hold.status}` : ''}
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <div className="font-semibold text-[#24212B] tabular-nums">
                        {formatNaira(ord.totalAmount)}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(ord.id)}
                        className="text-[11px] font-medium text-[#7E4EF2] hover:underline"
                      >
                        View Receipt
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {returnCases.some((r) => r.status === 'refunded') && (
            <div className="space-y-2 pt-2 border-t border-[#EAE6F0]">
              <h3 className="font-semibold text-[#24212B]">Return Refunds Issued</h3>
              {returnCases
                .filter((r) => r.status === 'refunded')
                .map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-[#065F46]">{r.caseNumber}</div>
                      <div className="text-[11px] text-[#065F46]">
                        Ref: {r.refundReference || 'Processed'}
                      </div>
                    </div>
                    <div className="font-semibold text-[#065F46] tabular-nums">
                      {formatNaira(r.refundAmountNaira)}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* 30-DAY RETURNS & REFUNDS */}
      {subScreen === 'returns' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#24212B]">
                Mandatory 30-Day Return Policy
              </h2>
              <p className="text-[#716B7B] mt-0.5">
                Every UrPlug vendor honours a 30-day return window from verified delivery.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] space-y-1">
              <div className="font-semibold">Return Delivery Responsibility</div>
              <div>
                For every approved return within 30 days of verified delivery (wrong product, spec mismatch, wrong size or model, inaccurate condition, missing items, defect, delayed/unfulfilled preorder, or approved goodwill return), the <strong>vendor pays 100%</strong> of the return delivery fee and the <strong>customer pays ₦0</strong>.
              </div>
              <div className="text-[11px] text-[#574D66]">
                Return delivery charges are tracked separately from your original Nigerian domestic delivery fee.
              </div>
            </div>

            {returnFeedback && (
              <div
                className={`p-3 rounded-xl border ${
                  returnFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                }`}
              >
                {returnFeedback.text}
              </div>
            )}

            {eligibleReturnOrders.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-[#716B7B]">
                No delivered orders are currently within the 30-day return window. Once an order is delivered, you can request a return here.
              </div>
            ) : (
              <form onSubmit={handleSubmitReturnRequest} className="space-y-3 p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[#24212B] mb-1">Delivered Order *</label>
                    <select
                      value={returnOrderId || eligibleReturnOrders[0]?.id || ''}
                      onChange={(e) => setReturnOrderId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white"
                    >
                      {eligibleReturnOrders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.orderNumber} — {o.listing.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#24212B] mb-1">Return Reason *</label>
                    <select
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value as ReturnCaseDto['reason'])}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white"
                    >
                      <option value="defective_or_damaged">Defective or Damaged (₦0 customer return delivery)</option>
                      <option value="undisclosed_fault">Undisclosed Fault (₦0 customer return delivery)</option>
                      <option value="wrong_item">Wrong Product Received (₦0 customer return delivery)</option>
                      <option value="spec_mismatch">Spec Mismatch vs Listing (₦0 customer return delivery)</option>
                      <option value="wrong_size_or_dimensions">Wrong Size or Dimensions (₦0 customer return delivery)</option>
                      <option value="wrong_model_or_configuration">Wrong Model or Configuration (₦0 customer return delivery)</option>
                      <option value="inaccurate_condition">Inaccurate Condition Grade (₦0 customer return delivery)</option>
                      <option value="missing_items">Missing Accessories/Items (₦0 customer return delivery)</option>
                      <option value="preorder_delay_or_unfulfilled">Pre-order Delayed or Unfulfilled (₦0 customer return delivery)</option>
                      <option value="goodwill_change_of_mind">Voluntary Goodwill Return (Vendor covers 100% if approved)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">Issue Description *</label>
                  <textarea
                    rows={3}
                    required
                    minLength={10}
                    value={returnDescription}
                    onChange={(e) => setReturnDescription(e.target.value)}
                    placeholder="Describe why you are returning the device..."
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingReturn}
                  className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white font-semibold disabled:opacity-50"
                >
                  {submittingReturn ? 'Submitting...' : 'Submit 30-Day Return Request'}
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              <h3 className="font-semibold text-[#24212B]">Your Return Cases ({returnCases.length})</h3>
              {returnCases.length === 0 ? (
                <div className="text-[#716B7B]">No return cases opened yet.</div>
              ) : (
                returnCases.map((rc) => (
                  <div
                    key={rc.id}
                    className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#24212B]">{rc.caseNumber}</span>
                      <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#EAE6F0] font-semibold capitalize">
                        {rc.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-[#4A4356]">{rc.description}</p>
                    <div className="text-[11px] text-[#716B7B]">
                      Return Delivery: Vendor covers 100% ({formatNaira(rc.vendorDeliveryShareNaira)}) · Customer pays ₦0 (tracked separately from original delivery fee)
                    </div>
                    {rc.vendorResponse && (
                      <div className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] text-[#24212B]">
                        <strong>Vendor Response:</strong> {rc.vendorResponse}
                      </div>
                    )}
                    {rc.adminDecision && (
                      <div className="p-2.5 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#24212B]">
                        <strong>UrPlug Admin Decision:</strong> {rc.adminDecision}
                      </div>
                    )}
                    {rc.status !== 'escalated' && rc.status !== 'refunded' && rc.status !== 'closed' && (
                      <button
                        type="button"
                        onClick={() => {
                          void escalateReturnCaseApi(rc.id).then((res) => {
                            if (res.ok) {
                              setReturnFeedback({
                                tone: 'info',
                                text: `Escalated ${rc.caseNumber} to UrPlug Admin Review.`,
                              });
                              void loadVerificationStatus();
                            }
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#24212B]"
                      >
                        Escalate to UrPlug Admin
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMISATION REQUESTS */}
      {subScreen === 'customise_requests' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#24212B]">My Customisation Requests</h2>
              <p className="text-[#716B7B] mt-0.5">
                Review quotations, approve or reject scope changes, verify masked intake IMEIs, and pay securely.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('customise')}
              className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white font-semibold"
            >
              New Request
            </button>
          </div>

          {customiseFeedback && (
            <div
              className={`p-3 rounded-xl border ${
                customiseFeedback.tone === 'error'
                  ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                  : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#24212B]'
              }`}
            >
              {customiseFeedback.text}
            </div>
          )}

          {customiseRequests.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-center text-[#716B7B]">
              No customisation requests submitted yet. Visit UrPlug Customise to request a bespoke build or conversion.
            </div>
          ) : (
            <div className="space-y-3">
              {customiseRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#24212B] mr-2">
                        {req.requestNumber}
                      </span>
                      <span className="font-semibold text-[#24212B]">
                        {req.originalManufacturer} {req.originalModel} → {req.requestedFinish}
                      </span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#EAE6F0] font-semibold capitalize">
                      {req.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-[#4A4356]">
                    Vendor: <strong>{req.vendorName || req.vendorId}</strong> · Mode:{' '}
                    {req.mode === 'customer_owned' ? 'Customer-Owned Device' : 'Vendor-Supplied Base'} ·
                    Payment: <strong>{req.paymentStatus.replace(/_/g, ' ')}</strong>
                  </div>
                  <p className="text-[#4A4356]">{req.workScope}</p>

                  {req.quoteAmountNaira && (
                    <div className="p-3 rounded-xl bg-white border border-[#D0BCFC] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#24212B]">
                          Vendor Quote: {formatNaira(req.quoteAmountNaira)}
                        </div>
                        {req.quoteNotes && <div className="text-[11px] text-[#716B7B]">{req.quoteNotes}</div>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'quoted' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                void decideCustomiseQuoteApi(req.id, 'accept').then((r) => {
                                  setCustomiseFeedback({
                                    tone: r.ok ? 'info' : 'error',
                                    text: r.ok ? 'Quote accepted. Complete payment to start work.' : r.error || 'Failed.',
                                  });
                                  void loadVerificationStatus();
                                });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                            >
                              Approve Quote
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void decideCustomiseQuoteApi(req.id, 'reject').then(() =>
                                  void loadVerificationStatus()
                                );
                              }}
                              className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[#24212B]"
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {req.status === 'quote_accepted' && req.paymentStatus === 'unpaid' && (
                          <button
                            type="button"
                            onClick={() => {
                              void payCustomiseRequestApi(req.id).then((r) => {
                                if (!r.ok) {
                                  setCustomiseFeedback({
                                    tone: 'error',
                                    text: r.error || 'Payment could not be completed.',
                                  });
                                } else if (r.data?.authorizationUrl) {
                                  window.location.assign(r.data.authorizationUrl);
                                } else {
                                  setCustomiseFeedback({
                                    tone: 'info',
                                    text: 'Payment verified cleanly for this customisation order.',
                                  });
                                  void loadVerificationStatus();
                                }
                              });
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-[#24212B] text-white font-semibold"
                          >
                            Pay {formatNaira(req.quoteAmountNaira)}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {(req.handovers || []).length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-[#24212B]">Handover Logs (Masked Serials)</div>
                      {(req.handovers || []).map((h) => (
                        <div key={h.id} className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] text-[11px]">
                          <strong>{h.direction.replace(/_/g, ' ')}</strong> · {h.deviceIdentity}
                          {h.imeiLast4 ? ` · Serial/IMEI ****${h.imeiLast4}` : ''} — {h.existingCondition}
                        </div>
                      ))}
                    </div>
                  )}

                  {(req.scopeChanges || []).map((sc) => (
                    <div
                      key={sc.id}
                      className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-[#24212B]">
                          Scope Change ({sc.status.replace(/_/g, ' ')}) · +{formatNaira(sc.additionalCostNaira)}
                        </div>
                        <div className="text-[#4A4356]">{sc.description}</div>
                      </div>
                      {sc.status === 'pending_customer' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void decideCustomiseScopeChangeApi(req.id, sc.id, 'approve').then(() =>
                                void loadVerificationStatus()
                              );
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white font-semibold"
                          >
                            Approve +{formatNaira(sc.additionalCostNaira)}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void decideCustomiseScopeChangeApi(req.id, sc.id, 'reject').then(() =>
                                void loadVerificationStatus()
                              );
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white border border-[#EAE6F0] text-[#24212B]"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* LEGAL POLICIES & ACCEPTED VERSIONS */}
      {subScreen === 'legal' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-base font-semibold text-[#24212B]">
              Legal Policies &amp; Accepted Versions
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              All published UrPlug legal agreements and your recorded acceptance versions.
            </p>
          </div>

          <div className="space-y-2.5">
            {legalDocs.map((doc) => {
              const active = doc.publishedVersion || doc.activeVersion || doc.currentPublishedVersion;
              const acc = legalAcceptances.find((a) => a.documentId === doc.id);
              return (
                <div
                  key={doc.id}
                  className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-[#24212B]">{doc.title}</div>
                    <div className="text-[11px] text-[#716B7B]">
                      Audience: {doc.audience} · Published:{' '}
                      {active ? `v${active.versionNumber}` : 'Draft'}
                      {acc ? ` · Accepted v${acc.versionNumber || active?.versionNumber}` : ''}
                    </div>
                  </div>
                  {active && (
                    <button
                      type="button"
                      onClick={() =>
                        setLegalDocModal({
                          title: `${doc.title} (v${active.versionNumber})`,
                          markdown: active.markdownContent,
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-white border border-[#EAE6F0] hover:border-[#A981FF] font-medium text-[#24212B]"
                    >
                      Read Document
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PURCHASE PROTECTION */}
      {subScreen === 'protection' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <h2 className="text-base font-semibold text-[#24212B]">UrPlug Purchase Protection</h2>
          <div className="p-4 rounded-2xl bg-[#FAF8F4] border border-[#EAE6F0] flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#7E4EF2] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <div className="font-semibold text-sm text-[#211B2B]">
                Minimum {inspectionHours}-Hour Physical Inspection Guarantee
              </div>
              <p className="text-[#4A4356] leading-relaxed">
                Your payment remains protected until your device arrives and you confirm receipt. If any undisclosed fault appears within your {inspectionHours}-hour inspection window, open a report directly in your transaction chat to pause payout release immediately.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenProtectionModal}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-medium transition-colors"
            >
              Read Fee &amp; Protection Summary
            </button>
            {onOpenPolicyCentre && (
              <button
                type="button"
                onClick={() => onOpenPolicyCentre('customer-platform-service-fee-policy')}
                className="px-4 py-2.5 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] hover:border-[#A981FF] text-[#211B2B] font-medium transition-colors"
              >
                Open Public Policy Centre (22 Policies)
              </button>
            )}
          </div>
        </div>
      )}

      {/* HELP & SUPPORT */}
      {subScreen === 'help' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-base font-semibold text-[#211B2B]">Help &amp; Support</h2>
            <p className="text-[#716B7B] mt-0.5">
              Guides, post-delivery inspection rules, and official UrPlug disclosures.
            </p>
          </div>
          <div className="rounded-2xl border border-[#EAE6F0] divide-y divide-[#EAE6F0] overflow-hidden">
            <button
              type="button"
              onClick={onOpenHowItWorksModal}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F4] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] border border-[#EAE6F0] text-[#7E4EF2] flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#24212B]">How UrPlug Works</div>
                  <div className="text-[11px] text-[#716B7B]">Step-by-step order &amp; inspection flow</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#716B7B]" />
            </button>

            <button
              type="button"
              onClick={onOpenProtectionModal}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F4] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] border border-[#EAE6F0] text-[#7E4EF2] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#211B2B]">Payment Protection Rules</div>
                  <div className="text-[11px] text-[#716B7B]">
                    {inspectionHours}h inspection &amp; dispute window
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#716B7B]" />
            </button>

            {onOpenInspectionEducationModal && (
              <button
                type="button"
                onClick={onOpenInspectionEducationModal}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F4] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] border border-[#EAE6F0] text-[#7E4EF2] flex items-center justify-center shrink-0">
                    <ClipboardCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-[#211B2B]">10-Point Inspection Guide</div>
                    <div className="text-[11px] text-[#716B7B]">
                      Interactive phone &amp; laptop handover checks
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#716B7B]" />
              </button>
            )}

            {onOpenPolicyCentre && (
              <button
                type="button"
                onClick={() => onOpenPolicyCentre()}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F4] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] border border-[#EAE6F0] text-[#7E4EF2] flex items-center justify-center shrink-0">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-semibold text-[#211B2B]">
                      Public Policy Centre (22 Policies)
                    </div>
                    <div className="text-[11px] text-[#716B7B]">
                      All UrPlug marketplace policies &amp; fee rules
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#716B7B]" />
              </button>
            )}
          </div>
          <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] text-[11px] text-[#4A4356]">
            Need direct help with an active order? Open any order and message Support inside its Transaction Chat.
          </div>
        </div>
      )}
      {legalDocModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={legalDocModal.title}
          className="fixed inset-0 z-[70] bg-[#24212B]/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-[#EAE6F0] max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-[#EAE6F0] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#30102F]">{legalDocModal.title}</h3>
              <button
                type="button"
                onClick={() => setLegalDocModal(null)}
                className="p-1.5 rounded-lg border border-[#EAE6F0] text-[#716B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1 bg-[#FAF8F4]">
              <LegalMarkdownViewer markdown={legalDocModal.markdown} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerProfileView;
