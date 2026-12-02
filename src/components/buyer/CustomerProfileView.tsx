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
  Camera,
  Cake,
  FileText,
  Package,
  RotateCcw,
  Scale,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  applyReferralCodeApi,
  cancelLivenessSessionApi,
  completeLivenessSessionApi,
  createLivenessSessionApi,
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
  requestLivenessManualFallbackApi,
  sendContactOtpApi,
  submitNinVerificationApi,
  submitPrivacyRightsRequestApi,
  updateBirthdayPrefsApi,
  uploadProfileAvatarApi,
  verifyContactOtpApi,
  type PrivacyRightsRequestDto,
  VerificationStatusResponse,
} from '../../utils/apiClient';
import { LegalMarkdownViewer } from '../legal/LegalMarkdownViewer';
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
  | 'addresses'
  | 'orders'
  | 'returns'
  | 'customise_requests'
  | 'legal'
  | 'gifts'
  | 'warranties'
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
  initialCustomerSession?: {
    uid?: string;
    ninStatus?: string;
    ninLast4?: string | null;
    livenessStatus?: string;
    faceMatchStatus?: string;
    profileAvatarFileId?: string | null;
    birthDay?: number | null;
    birthMonth?: number | null;
    birthdayOptIn?: boolean;
  } | null;
  onProfileSync?: () => void;
  onUpdateBuyerProfile?: (updates: { name: string; phone: string; state: string }) => void;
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
  const [phone, setPhone] = useState(buyerPhone);
  const [selectedState, setSelectedState] = useState(buyerState);
  const [profileSaved, setProfileSaved] = useState(false);

  // Customer Identity Verification & Privacy-Preserving Birthday state
  const [verifStatus, setVerifStatus] = useState<VerificationStatusResponse['customer'] | null>(() =>
    initialCustomerSession
      ? {
          uid: initialCustomerSession.uid || buyerId || '',
          ninStatus: initialCustomerSession.ninStatus || 'unverified',
          ninMasked: initialCustomerSession.ninLast4
            ? `*******${initialCustomerSession.ninLast4}`
            : 'Not submitted',
          ninVerifiedAt: null,
          livenessStatus: initialCustomerSession.livenessStatus || 'not_started',
          livenessVerifiedAt: null,
          faceMatchStatus: initialCustomerSession.faceMatchStatus || 'not_performed',
          profileAvatarFileId: initialCustomerSession.profileAvatarFileId || null,
          birthDay: initialCustomerSession.birthDay ?? null,
          birthMonth: initialCustomerSession.birthMonth ?? null,
          birthdayOptIn: Boolean(initialCustomerSession.birthdayOptIn),
          lastBirthdayNotifiedYear: null,
        }
      : null
  );
  const [ninInput, setNinInput] = useState('');
  const [ninConsentChecked, setNinConsentChecked] = useState(false);
  const [submittingNin, setSubmittingNin] = useState(false);
  const [verifFeedback, setVerifFeedback] = useState<{
    tone: 'info' | 'warn' | 'error';
    text: string;
  } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [livenessNonce, setLivenessNonce] = useState<string | null>(null);
  const [livenessSpoofDisclosure, setLivenessSpoofDisclosure] = useState<string | null>(null);
  const [livenessConsentChecked, setLivenessConsentChecked] = useState(false);
  const [saveLivenessAvatar, setSaveLivenessAvatar] = useState(false);
  const [blinkChecked, setBlinkChecked] = useState(false);
  const [headTurnChecked, setHeadTurnChecked] = useState(false);
  const [submittingSelfie, setSubmittingSelfie] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [livenessProviderConfigured, setLivenessProviderConfigured] = useState<boolean | null>(null);
  const [showManualLivenessForm, setShowManualLivenessForm] = useState(false);
  const [manualLivenessReason, setManualLivenessReason] = useState('');
  const [biometricModal, setBiometricModal] = useState<{ title: string; markdown: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Contact OTP state (post-signup verification)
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
      if (res.data.providerReadiness?.liveness) {
        setLivenessProviderConfigured(Boolean(res.data.providerReadiness.liveness.configured));
      }
      setBirthDayDraft(res.data.customer.birthDay ?? '');
      setBirthMonthDraft(res.data.customer.birthMonth ?? '');
      setBirthdayOptInDraft(Boolean(res.data.customer.birthdayOptIn));
      setMarketingOptInDraft(Boolean(res.data.customer.marketingOptIn));
    }
  }, []);

  useEffect(() => {
    void loadVerificationStatus();
  }, [loadVerificationStatus]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  const handleOpenCamera = async () => {
    setCameraError(null);
    setVerifFeedback(null);
    if (!livenessConsentChecked) {
      setCameraError('Please accept the live camera liveness disclosure before starting.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera capture is required for facial liveness and is unavailable in this browser. Switch to a device with a working camera to complete verification.'
      );
      return;
    }
    const sessRes = await createLivenessSessionApi({
      subjectRole: 'customer',
      consentAccepted: true,
    });
    if (!sessRes.ok || !sessRes.data?.nonceToken) {
      setCameraError(sessRes.data?.message || sessRes.error || 'Could not initialize camera liveness session.');
      return;
    }
    setLivenessNonce(sessRes.data.nonceToken);
    if (sessRes.data.spoofDisclosure) setLivenessSpoofDisclosure(sessRes.data.spoofDisclosure);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError(
        'Camera permission denied or no camera detected. File uploads cannot be substituted for live facial liveness.'
      );
    }
  };

  const handleCaptureCameraSelfie = async () => {
    if (!videoRef.current || !livenessNonce) return;
    if (!blinkChecked || !headTurnChecked) {
      setVerifFeedback({
        tone: 'warn',
        text: 'Confirm both blink and head-turn prompts while facing your live camera before capturing.',
      });
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] || '';
    stopCamera();
    setSubmittingSelfie(true);
    setVerifFeedback(null);
    try {
      const res = await completeLivenessSessionApi({
        nonceToken: livenessNonce,
        captureSource: 'live_camera',
        imageBase64: base64,
        mimeType: 'image/jpeg',
        subjectRole: 'customer',
        blinkDetected: blinkChecked,
        headTurnCompleted: headTurnChecked,
        headTurnDirection: 'left',
        saveAsProfileAvatar: saveLivenessAvatar,
      });
      setLivenessNonce(null);
      if (!res.ok) {
        setVerifFeedback({ tone: res.data?.livenessStatus === 'pending' ? 'warn' : 'error', text: res.data?.message || res.error || 'Could not complete camera liveness.' });
        await loadVerificationStatus();
        return;
      }
      setVerifFeedback({
        tone: 'info',
        text:
          res.data?.message ||
          'Live camera liveness passed. Biometric facial match status is reported separately.',
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setSubmittingSelfie(false);
    }
  };

  const handleUploadVoluntaryAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setVerifFeedback(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || '');
          const idx = res.indexOf(',');
          resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await uploadProfileAvatarApi({
        imageBase64: base64,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
      });
      if (!res.ok) {
        setVerifFeedback({ tone: 'error', text: res.error || 'Could not upload profile photo.' });
        return;
      }
      setVerifFeedback({
        tone: 'info',
        text: res.data?.message || 'Profile avatar uploaded. This does not alter identity verification status.',
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSubmitCustomerNin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ninConsentChecked) {
      setVerifFeedback({
        tone: 'warn',
        text: 'Please read the NDPA disclosure and check the consent box before submitting your NIN.',
      });
      return;
    }
    setSubmittingNin(true);
    setVerifFeedback(null);
    try {
      const res = await submitNinVerificationApi({
        nin: ninInput.trim(),
        subjectRole: 'customer',
        consentAccepted: true,
      });
      if (!res.ok) {
        setVerifFeedback({
          tone: res.data?.duplicateFlagged || res.data?.ninStatus === 'pending' ? 'warn' : 'error',
          text: res.data?.message || res.error || 'NIN verification did not succeed.',
        });
        await loadVerificationStatus();
        return;
      }
      setNinInput('');
      setVerifFeedback({
        tone: 'info',
        text: res.data?.message || `NIN verified (${res.data?.ninMasked || 'masked'}). Review your verified name below.`,
      });
      await loadVerificationStatus();
      onProfileSync?.();
    } finally {
      setSubmittingNin(false);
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

  const profileMenuRows: {
    id: CustomerSubScreen | 'sign_out';
    label: string;
    subtitle: string;
    icon: any;
    badge?: string | number;
    danger?: boolean;
    onClick: () => void;
  }[] = [
    {
      id: 'personal_info',
      label: 'Personal Info, Identity & Birthday',
      subtitle: `${fullName} · ${getShortStateLabel(selectedState)} · NIN: ${verifStatus?.ninStatus || 'unverified'}`,
      icon: User,
      onClick: () => setSubScreen('personal_info'),
    },
    {
      id: 'addresses',
      label: 'Delivery Addresses',
      subtitle: `${addresses.length} saved address${addresses.length === 1 ? '' : 'es'}`,
      icon: MapPin,
      onClick: () => setSubScreen('addresses'),
    },
    {
      id: 'orders',
      label: 'My Orders',
      subtitle: 'Track dispatch, delivery & 24-hour inspection',
      icon: ShoppingBag,
      badge: orders.length,
      onClick: () => setSubScreen('orders'),
    },
    {
      id: 'returns',
      label: '30-Day Returns & Refunds',
      subtitle: 'Mandatory vendor 30-day return guarantee & delivery share rules',
      icon: RotateCcw,
      badge: returnCases.length || undefined,
      onClick: () => setSubScreen('returns'),
    },
    {
      id: 'customise_requests',
      label: 'My Customisation Requests',
      subtitle: 'Quotes, masked serial handovers & scope-change approvals',
      icon: Wrench,
      badge: customiseRequests.length || undefined,
      onClick: () => setSubScreen('customise_requests'),
    },
    {
      id: 'gifts',
      label: 'Sent Gift Orders',
      subtitle: `${myGiftOrders.length} sent gift order${myGiftOrders.length === 1 ? '' : 's'} · Recipient Portal`,
      icon: Gift,
      badge: myGiftOrders.length || undefined,
      onClick: () => setSubScreen('gifts'),
    },
    {
      id: 'activity',
      label: 'Activity & History',
      subtitle: 'Past orders, price edits, chat logs & dispute history',
      icon: Activity,
      badge: orders.length + conversations.length + disputes.length,
      onClick: () => setSubScreen('activity'),
    },
    {
      id: 'warranties',
      label: '3-Month Hardware Warranties',
      subtitle: `${orders.filter((o) => o.warranty && isWarrantyActive(o.warranty)).length} active warranty certificates · ${warrantyClaims.length} claims`,
      icon: ShieldCheck,
      badge: orders.filter((o) => o.warranty && isWarrantyActive(o.warranty)).length || undefined,
      onClick: () => setSubScreen('warranties'),
    },
    {
      id: 'saved',
      label: 'Saved Devices & Stores',
      subtitle: `${savedDevices.length} saved devices · ${followedVendorIds.length} followed stores`,
      icon: Heart,
      badge: savedDevices.length > 0 ? savedDevices.length : undefined,
      onClick: () => setSubScreen('saved'),
    },
    {
      id: 'payment_methods',
      label: 'Payments, Refunds & Receipts',
      subtitle: 'Verified payment holds, Paystack checkout receipts & promo credits',
      icon: CreditCard,
      onClick: () => setSubScreen('payment_methods'),
    },
    {
      id: 'protection',
      label: 'Purchase Protection',
      subtitle: `Minimum ${inspectionHours}-hour inspection window guarantee`,
      icon: ShieldCheck,
      onClick: () => setSubScreen('protection'),
    },
    {
      id: 'legal',
      label: 'Legal Policies & Accepted Versions',
      subtitle: `Review all ${legalDocs.length || 7} UrPlug legal documents & your consent records`,
      icon: Scale,
      onClick: () => setSubScreen('legal'),
    },
    {
      id: 'help',
      label: 'Help & Support',
      subtitle: 'How UrPlug works & post-delivery inspection guide',
      icon: HelpCircle,
      onClick: () => setSubScreen('help'),
    },
    {
      id: 'sign_out',
      label: 'Sign Out',
      subtitle: 'Exit your customer account on this device',
      icon: LogOut,
      danger: true,
      onClick: onSignOut,
    },
  ];

  const profileMenuGroups: {
    groupTitle: string;
    rows: typeof profileMenuRows;
  }[] = [
    {
      groupTitle: 'Account & Orders',
      rows: profileMenuRows.filter((r) =>
        ['personal_info', 'addresses', 'orders', 'returns', 'customise_requests', 'activity'].includes(r.id)
      ),
    },
    {
      groupTitle: 'Saved & Payments',
      rows: profileMenuRows.filter((r) =>
        ['gifts', 'saved', 'payment_methods', 'warranties'].includes(r.id)
      ),
    },
    {
      groupTitle: 'Protection & Support',
      rows: profileMenuRows.filter((r) => ['protection', 'legal', 'help'].includes(r.id)),
    },
  ];
  const signOutRow = profileMenuRows.find((r) => r.id === 'sign_out');

  const isOrdersFullScreen = subScreen === 'orders';

  return (
    <div
      className={`mx-auto px-3 sm:px-6 lg:px-8 py-5 md:pb-12 space-y-4 ${
        isOrdersFullScreen
          ? 'max-w-5xl pb-[calc(8.5rem+env(safe-area-inset-bottom))]'
          : 'max-w-3xl pb-[calc(6.75rem+env(safe-area-inset-bottom))]'
      }`}
    >
      {/* Compact Account Header (Hidden on My Orders so orders fill the viewport cleanly) */}
      {!isOrdersFullScreen && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {(subScreen !== 'overview' || onBack) && (
              <button
                type="button"
                onClick={() => {
                  if (subScreen !== 'overview') setSubScreen('overview');
                  else onBack?.();
                }}
                aria-label="Go back"
                className="w-8 h-8 rounded-full border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] flex items-center justify-center text-[#211B2B] shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-12 h-12 rounded-full bg-[#F5F0FF] border border-[#D0BCFC] text-[#5B37B7] font-semibold flex items-center justify-center shrink-0">
              {fullName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-[#211B2B] truncate">{fullName}</h1>
              <p className="text-xs text-[#716B7B] truncate">{buyerEmail}</p>
            </div>
          </div>
          {subScreen !== 'overview' && (
            <button
              type="button"
              onClick={() => setSubScreen('overview')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] text-xs font-medium text-[#211B2B] shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Profile
            </button>
          )}
        </div>
      )}

      {/* OVERVIEW: CLEAN GROUPED VERTICAL SECTIONS */}
      {subScreen === 'overview' && (
        <div data-testid="customer-profile-overview" className="space-y-4">
          {profileMenuGroups.map((group) => (
            <div key={group.groupTitle} className="space-y-1.5">
              <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#716B7B]">
                {group.groupTitle}
              </h2>
              <div className="bg-white rounded-2xl border border-[#EAE6F0] divide-y divide-[#EAE6F0] overflow-hidden">
                {group.rows.map((row) => {
                  const Icon = row.icon;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={row.onClick}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors min-h-[56px] hover:bg-[#FAF8F4]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] border border-[#EAE6F0] text-[#7E4EF2] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#211B2B]">{row.label}</div>
                          <div className="text-xs text-[#716B7B] truncate">{row.subtitle}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {row.badge !== undefined && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F5F0FF] border border-[#D0BCFC] text-[#5B37B7] text-xs font-semibold tabular-nums">
                            {row.badge}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-[#716B7B]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {signOutRow && (
            <div className="bg-white rounded-2xl border border-[#EAE6F0] overflow-hidden">
              <button
                type="button"
                onClick={signOutRow.onClick}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors min-h-[56px] hover:bg-[#FFF5F5]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] flex items-center justify-center shrink-0">
                    <LogOut className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#C53030]">{signOutRow.label}</div>
                    <div className="text-xs text-[#716B7B] truncate">{signOutRow.subtitle}</div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#C53030]" />
              </button>
            </div>
          )}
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

      {/* PERSONAL INFORMATION */}
      {subScreen === 'personal_info' && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4 text-xs">
          <h2 className="text-base font-semibold text-[#211B2B]">Personal Information</h2>
          {profileSaved && (
            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#A981FF]" />
              Account details updated.
            </div>
          )}
          <div className="space-y-3">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-sm text-[#211B2B]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Email Address</label>
              <input
                type="email"
                disabled
                value={buyerEmail}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-sm text-[#716B7B]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Phone Number</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-sm text-[#211B2B]"
              />
            </div>
            <div>
              <label
                htmlFor="profile-customer-state"
                className="block font-medium text-[#211B2B] mb-1"
              >
                Current State in Nigeria (Local Vendor Discovery)
              </label>
              <select
                id="profile-customer-state"
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-sm text-[#211B2B]"
              >
                {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                  <option key={hub.value} value={hub.value}>
                    {hub.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                onUpdateBuyerProfile?.({
                  name: fullName.trim() || buyerName,
                  phone: phone.trim() || buyerPhone,
                  state: selectedState,
                });
                setProfileSaved(true);
                setTimeout(() => setProfileSaved(false), 2000);
              }}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-medium"
            >
              Save Changes
            </button>
          </div>

          {/* Optional Post-Signup Contact OTP Verification */}
          <div className="pt-5 border-t border-[#EAE6F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B]">
                  Contact Verification (Phone &amp; Email OTP)
                </h3>
                <p className="text-[#716B7B] mt-0.5">
                  Optional post-signup verification for delivery alerts and account recovery.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('phone');
                    setOtpFeedback(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg border font-medium ${
                    otpChannel === 'phone'
                      ? 'bg-[#24212B] text-white border-[#24212B]'
                      : 'bg-white text-[#4A4356] border-[#EAE6F0]'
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
                  className={`px-2.5 py-1 rounded-lg border font-medium ${
                    otpChannel === 'email'
                      ? 'bg-[#24212B] text-white border-[#24212B]'
                      : 'bg-white text-[#4A4356] border-[#EAE6F0]'
                  }`}
                >
                  Email OTP
                </button>
              </div>
            </div>

            {otpFeedback && (
              <div
                role="status"
                className={`p-2.5 rounded-xl border font-medium ${
                  otpFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : otpFeedback.tone === 'warn'
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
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
                className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] font-medium text-[#211B2B]"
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
                className="w-36 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white font-mono"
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
                className="px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold"
              >
                {verifyingOtp ? 'Checking...' : 'Verify Code'}
              </button>
            </div>
          </div>

          {/* Identity Verification (NIN & Live Camera Liveness — Zero Gallery Upload in Liveness) */}
          <div className="pt-5 border-t border-[#EAE6F0] space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                Identity Verification (NIN &amp; Live Liveness Check)
              </h3>
              <p className="text-[#716B7B] mt-0.5">
                NIN is stored encrypted with retention tracking and an HMAC digest. Face matching against government photos is reported honestly.
              </p>
            </div>

            {verifFeedback && (
              <div
                role="status"
                className={`p-3 rounded-xl border font-medium ${
                  verifFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : verifFeedback.tone === 'warn'
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
                }`}
              >
                {verifFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] text-[#716B7B]">NIN Verification</div>
                <div className="font-semibold text-[#211B2B] capitalize mt-0.5">
                  {(verifStatus?.ninStatus || 'not_started').replace(/_/g, ' ')}
                </div>
                <div className="font-mono text-[11px] text-[#716B7B]">
                  {verifStatus?.ninMasked || 'Not submitted'}
                </div>
                {verifStatus?.ninVerifiedName && (
                  <div className="text-[11px] text-[#238653] font-medium mt-1">
                    Verified Name: {verifStatus.ninVerifiedName}
                  </div>
                )}
              </div>
              <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] text-[#716B7B]">Live Camera Liveness</div>
                <div className="font-semibold text-[#211B2B] capitalize mt-0.5">
                  {(verifStatus?.livenessStatus || 'not_started').replace(/_/g, ' ')}
                </div>
                {livenessProviderConfigured === false && (
                  <div className="text-[11px] text-[#B45309] font-medium mt-0.5">
                    Provider status: Not configured
                  </div>
                )}
              </div>
              <div className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] text-[#716B7B]">Biometric Facial Match</div>
                <div className="font-semibold text-[#211B2B] capitalize mt-0.5">
                  {(verifStatus?.faceMatchStatus || 'not_performed').replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            <form
              onSubmit={handleSubmitCustomerNin}
              className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3"
            >
              <div className="text-[11px] text-[#4A4356] leading-relaxed">
                <strong>Why NIN is required:</strong> UrPlug submits your 11-digit NIN server-side to an authorised Nigerian NIMC verification provider to confirm identity and detect duplicate fraud accounts. Plaintext NIN is never shown in ordinary logs or directories.
              </div>
              <label className="flex items-start gap-2 text-[11px] text-[#24212B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ninConsentChecked}
                  onChange={(e) => setNinConsentChecked(e.target.checked)}
                  className="mt-0.5 accent-[#A981FF]"
                />
                <span>
                  I consent to UrPlug verifying my NIN against authorised identity records under NDPA rules and returning my verified legal name for confirmation.
                </span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={11}
                  required
                  value={ninInput}
                  onChange={(e) => setNinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 11-digit NIN"
                  className="flex-1 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white font-mono"
                />
                <button
                  type="submit"
                  disabled={submittingNin || ninInput.length !== 11 || !ninConsentChecked}
                  className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold whitespace-nowrap"
                >
                  {submittingNin ? 'Verifying...' : 'Verify NIN'}
                </button>
              </div>
            </form>

            {/* Camera-Only Liveness Container — ZERO file upload inputs inside */}
            <div
              data-testid="camera-only-liveness-box"
              className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#211B2B]">
                  Live Camera Verification
                </span>
                <span className="text-[11px] text-[#716B7B]">
                  {livenessProviderConfigured === false
                    ? 'Provider not configured · Camera-only · Expiring session'
                    : 'Camera-only · Single-use expiring session'}
                </span>
              </div>

              <p className="p-2.5 rounded-lg bg-white border border-[#EAE6F0] text-[11px] text-[#24212B] leading-relaxed">
                To help protect your account, we need to confirm that you are a real person. Please complete a quick live camera check.
              </p>

              <label className="flex items-start gap-2 text-[11px] text-[#211B2B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={livenessConsentChecked}
                  onChange={(e) => setLivenessConsentChecked(e.target.checked)}
                  className="mt-0.5 accent-[#A981FF]"
                />
                <span>
                  I have read and agree to the{' '}
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetchLegalDocumentApi('biometric-verification-notice');
                      setBiometricModal({
                        title: res.data?.document?.title || 'Biometric Verification Notice',
                        markdown:
                          res.data?.activeVersion?.markdownContent ||
                          '# Biometric Verification Notice\n\nLive camera facial liveness confirms you are physically present.',
                      });
                    }}
                    className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                  >
                    Biometric Verification Notice
                  </button>{' '}
                  and consent to a real-time camera liveness check.
                </span>
              </label>

              <label className="flex items-start gap-2 text-[11px] text-[#4A4356] cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveLivenessAvatar}
                  onChange={(e) => setSaveLivenessAvatar(e.target.checked)}
                  className="mt-0.5 accent-[#A981FF]"
                />
                <span>
                  Optional: Save this live capture as my private profile photo (leave unchecked to verify liveness without storing an avatar).
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#EAE6F0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blinkChecked}
                    onChange={(e) => setBlinkChecked(e.target.checked)}
                    className="accent-[#A981FF]"
                  />
                  <span>I blinked naturally facing camera</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#EAE6F0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={headTurnChecked}
                    onChange={(e) => setHeadTurnChecked(e.target.checked)}
                    className="accent-[#A981FF]"
                  />
                  <span>I turned my head slightly left &amp; right</span>
                </label>
              </div>

              {cameraError && (
                <div className="p-2.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                  {cameraError}
                </div>
              )}

              {cameraOpen && (
                <div className="space-y-2">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full max-w-xs rounded-xl border border-[#EAE6F0] bg-black aspect-video object-cover"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submittingSelfie}
                      onClick={() => void handleCaptureCameraSelfie()}
                      className="px-3.5 py-2 rounded-xl bg-[#A981FF] text-white font-semibold"
                    >
                      {submittingSelfie ? 'Verifying...' : 'Capture & Complete Liveness'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        stopCamera();
                        if (livenessNonce) {
                          await cancelLivenessSessionApi({
                            nonceToken: livenessNonce,
                            reason: 'User cancelled live camera verification',
                          });
                          setLivenessNonce(null);
                          setVerifFeedback({
                            tone: 'warn',
                            text: 'Live camera verification cancelled.',
                          });
                        }
                      }}
                      className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#716B7B]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {!cameraOpen && (
                  <button
                    type="button"
                    disabled={!livenessConsentChecked}
                    onClick={() => void handleOpenCamera()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#211B2B] disabled:opacity-50 text-white font-semibold"
                  >
                    <Camera className="w-4 h-4 text-[#D0BCFC]" />
                    Start Camera Verification
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowManualLivenessForm((v) => !v)}
                  className="text-[11px] font-medium text-[#5B37B7] hover:underline"
                >
                  Camera unavailable? Request manual review
                </button>
              </div>

              {showManualLivenessForm && (
                <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2">
                  <div className="text-[11px] text-[#4A4356]">
                    If your device has no working camera, request a manual compliance review instead of uploading gallery photos.
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={manualLivenessReason}
                      onChange={(e) => setManualLivenessReason(e.target.value)}
                      placeholder="Explain camera issue (min 6 characters)..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                    />
                    <button
                      type="button"
                      disabled={manualLivenessReason.trim().length < 6}
                      onClick={async () => {
                        const res = await requestLivenessManualFallbackApi({
                          subjectRole: 'customer',
                          reason: manualLivenessReason.trim(),
                        });
                        if (!res.ok) {
                          setVerifFeedback({ tone: 'error', text: res.error || 'Could not queue manual review.' });
                          return;
                        }
                        setManualLivenessReason('');
                        setShowManualLivenessForm(false);
                        setVerifFeedback({
                          tone: 'info',
                          text: res.data?.message || 'Account queued for manual verification review.',
                        });
                        await loadVerificationStatus();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#24212B] disabled:opacity-50 text-white font-medium"
                    >
                      Submit Request
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Voluntary Profile Avatar Upload (Clearly separated outside facial liveness) */}
            <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <div className="font-medium text-[#211B2B]">
                  Optional Profile Photo (Separate from Liveness Verification)
                </div>
                <div className="text-[11px] text-[#716B7B]">
                  {verifStatus?.profileAvatarFileId
                    ? 'Private profile photo saved.'
                    : 'Uploading a profile photo does not replace live camera verification.'}
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] cursor-pointer font-medium text-[#4A4356]">
                <Upload className="w-3.5 h-3.5 text-[#A981FF]" />
                {uploadingAvatar ? 'Saving Photo...' : 'Upload Profile Photo (Optional)'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleUploadVoluntaryAvatar(e)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Privacy-Preserving Birthday Preferences (Day + Month ONLY — never Birth Year) */}
          <form onSubmit={handleSaveBirthday} className="pt-5 border-t border-[#EAE6F0] space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <Cake className="w-4 h-4 text-[#A981FF]" />
                Birthday Notifications &amp; Preferences (Day &amp; Month Only)
              </h3>
              <p className="text-[#716B7B] mt-0.5">
                UrPlug never collects or stores your birth year. Choose only your birth month and day for annual Lagos-timezone birthday greetings. Marketing opt-in is managed separately.
              </p>
            </div>

            {birthdayFeedback && (
              <div
                role="status"
                className={`p-3 rounded-xl border font-medium ${
                  birthdayFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
                }`}
              >
                {birthdayFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="profile-birth-month" className="block font-medium text-[#211B2B] mb-1">
                  Birth Month
                </label>
                <select
                  id="profile-birth-month"
                  value={birthMonthDraft}
                  onChange={(e) =>
                    setBirthMonthDraft(e.target.value ? Number(e.target.value) : '')
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-sm text-[#211B2B]"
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
                <label htmlFor="profile-birth-day" className="block font-medium text-[#211B2B] mb-1">
                  Birth Day
                </label>
                <select
                  id="profile-birth-day"
                  value={birthDayDraft}
                  onChange={(e) =>
                    setBirthDayDraft(e.target.value ? Number(e.target.value) : '')
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-sm text-[#211B2B]"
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

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[#4A4356] cursor-pointer">
                <input
                  type="checkbox"
                  checked={birthdayOptInDraft}
                  onChange={(e) => setBirthdayOptInDraft(e.target.checked)}
                  className="accent-[#A981FF]"
                />
                <span>Opt in to receive an UrPlug birthday greeting on my special day</span>
              </label>
              <label className="flex items-center gap-2 text-[#4A4356] cursor-pointer">
                <input
                  type="checkbox"
                  checked={marketingOptInDraft}
                  onChange={(e) => setMarketingOptInDraft(e.target.checked)}
                  className="accent-[#A981FF]"
                />
                <span>Opt in to seasonal deals and promotional updates (separate from birthday greetings)</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingBirthday}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold"
            >
              {savingBirthday ? 'Saving Birthday Preferences...' : 'Save Birthday & Alert Preferences'}
            </button>
          </form>

          {/* Non-Withdrawable Promotional Credits & Referral Rewards */}
          <div className="pt-5 border-t border-[#EAE6F0] space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <Gift className="w-4 h-4 text-[#A981FF]" />
                Promotional Credits &amp; Referral Rewards
              </h3>
              <p className="text-[#716B7B] mt-0.5">
                Promotional, cashback, birthday, and referral credits are checkout-only and non-withdrawable.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] text-[#716B7B]">Available Checkout Credits</div>
                <div className="text-base font-bold text-[#211B2B] tabular-nums mt-0.5">
                  {formatNaira(promoCreditsSummary?.activeTotalNaira || 0)}
                </div>
                <div className="text-[11px] text-[#7E4EF2] mt-0.5">
                  Apply directly at checkout (non-withdrawable)
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                <div className="text-[11px] text-[#716B7B]">Your Referral Code</div>
                <div className="text-base font-bold font-mono text-[#211B2B] mt-0.5">
                  {referralOverview?.referralCode || 'Sign in to view'}
                </div>
                <div className="text-[11px] text-[#716B7B] mt-0.5">
                  Qualified referrals: {(referralOverview?.referralsMade || []).filter((r) => r.status === 'qualified').length}
                </div>
              </div>
            </div>

            {referralOverview && !referralOverview.referredByClaim && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={referralCodeDraft}
                  onChange={(e) => setReferralCodeDraft(e.target.value.toUpperCase())}
                  placeholder="Have a friend's referral code (e.g. UR-XXXXXX)?"
                  className="flex-1 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] uppercase font-mono text-xs"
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
                      text: `Referral code ${res.data?.claim.referralCode} linked! Credits unlock after your qualifying purchase.`,
                    });
                    await loadVerificationStatus();
                  }}
                  disabled={!referralCodeDraft.trim()}
                  className="px-4 py-2 rounded-xl bg-[#211B2B] disabled:opacity-40 text-white font-semibold"
                >
                  Apply Code
                </button>
              </div>
            )}

            {referralFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-[11px] font-medium ${
                  referralFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
                }`}
              >
                {referralFeedback.text}
              </div>
            )}
          </div>

          {/* NDPA Privacy & Data Rights Requests */}
          <div className="pt-5 border-t border-[#EAE6F0] space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#A981FF]" />
                Your Data &amp; Privacy Rights (NDPA)
              </h3>
              <p className="text-[#716B7B] mt-0.5">
                Request access, correction, deletion, restriction, or withdraw consent regarding your personal data.
              </p>
            </div>

            {privacyFeedback && (
              <div
                className={`p-2.5 rounded-xl border font-medium ${
                  privacyFeedback.tone === 'error'
                    ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                    : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
                }`}
              >
                {privacyFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                aria-label="Privacy request type"
                value={privacyReqType}
                onChange={(e) => setPrivacyReqType(e.target.value as PrivacyRightsRequestDto['requestType'])}
                className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              >
                <option value="access">Access My Data</option>
                <option value="correction">Correct Personal Data</option>
                <option value="deletion">Delete Account Data</option>
                <option value="restriction">Restrict Processing</option>
                <option value="withdraw_consent">Withdraw Consent</option>
                <option value="objection">Object to Processing</option>
              </select>
              <input
                type="text"
                value={privacyReqDetails}
                onChange={(e) => setPrivacyReqDetails(e.target.value)}
                placeholder="Describe your privacy request (8+ chars)..."
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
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
              className="px-4 py-2 rounded-xl bg-[#24212B] disabled:opacity-40 text-white font-semibold"
            >
              Submit Privacy Request
            </button>

            {privacyRequests.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {privacyRequests.slice(0, 4).map((pr) => (
                  <div key={pr.id} className="p-2.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] flex items-center justify-between gap-2">
                    <span className="capitalize font-medium text-[#211B2B]">
                      {pr.requestType.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] font-semibold text-[#5B37B7] capitalize">
                      {pr.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DELIVERY ADDRESSES */}
      {subScreen === 'addresses' && (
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
              UrPlug processes card, bank transfer, and USSD checkouts via verified Paystack sessions. Raw card numbers or bank credentials are never stored locally.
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
                No completed payments or receipts yet. Verified Paystack checkout references and payment hold statuses appear here once you place an order.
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
              <div className="font-semibold">Return Delivery Cost Sharing Rules</div>
              <div>
                • <strong>Vendor-Fault Returns</strong> (defective, wrong item, undisclosed fault, missing items): Vendor covers <strong>100%</strong> of return delivery cost.
              </div>
              <div>
                • <strong>Voluntary Goodwill Returns</strong> (changed mind within 30 days): Delivery cost is shared <strong>50% vendor goodwill share / 50% buyer share</strong>.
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
                      <option value="defective_or_damaged">Defective or Damaged (100% Vendor Delivery)</option>
                      <option value="undisclosed_fault">Undisclosed Fault (100% Vendor Delivery)</option>
                      <option value="wrong_item">Wrong Item Received (100% Vendor Delivery)</option>
                      <option value="missing_items">Missing Accessories/Items (100% Vendor Delivery)</option>
                      <option value="goodwill_change_of_mind">Voluntary Goodwill Return (50% Vendor / 50% Buyer Delivery)</option>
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
                      {rc.isVoluntaryGoodwill
                        ? `Voluntary Goodwill Split: Vendor ${formatNaira(rc.vendorDeliveryShareNaira)} (50%) · Buyer ${formatNaira(rc.buyerDeliveryShareNaira)} (50%)`
                        : `Vendor-Fault Coverage: Vendor covers 100% return delivery (${formatNaira(rc.vendorDeliveryShareNaira)})`}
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
                        setBiometricModal({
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
      {biometricModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={biometricModal.title}
          className="fixed inset-0 z-[60] bg-[#24212B]/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-[#EAE6F0] max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-[#EAE6F0] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#211B2B]">{biometricModal.title}</h3>
              <button
                type="button"
                onClick={() => setBiometricModal(null)}
                className="p-1.5 rounded-lg border border-[#EAE6F0] text-[#716B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1 bg-[#FAF8F4]">
              <LegalMarkdownViewer markdown={biometricModal.markdown} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerProfileView;
