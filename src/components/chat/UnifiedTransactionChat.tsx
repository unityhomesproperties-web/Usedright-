import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Send,
  ShieldCheck,
  AlertTriangle,
  AlertOctagon,
  Clock,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ExternalLink,
  MessageSquare,
  CheckCircle2,
  Ban,
  Flag,
  FileUp,
  X,
  Lock,
  Truck,
  Store,
  ShoppingBag,
  ImagePlus,
  Video,
  Film,
  Maximize2,
  Minimize2,
  Info,
} from 'lucide-react';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import {
  ChatAttachmentRecord,
  ChatEvidenceTag,
  DisputeReason,
  DisputeRecord,
  DisputeResolutionType,
  DisputeStatus,
  MessageConversation,
  Order,
  OrderStatus,
  PaymentHold,
  UserReport,
  WarrantyClaim,
} from '../../types/marketplace';
import {
  calculateSellerNetPayout,
  checkBlockingRestriction,
  formatCountdown,
  formatNaira,
  scanMessageForDisallowedContent,
} from '../../utils/marketplace';
import {
  APPROVED_DISPUTE_REASONS,
  validateAttachmentUpload,
} from '../../utils/warranty';
import { uploadChatAttachmentApi } from '../../utils/apiClient';
import { getRoleSafeDisputeView } from '../../utils/transactionEngine';
import { deriveOrderStatusSummary } from '../../utils/orderStatusUi';
import { SmartImage } from '../common/SmartImage';

type ThreadFilter =
  | 'all'
  | 'unread'
  | 'enquiries'
  | 'active_orders'
  | 'payment_holds'
  | 'disputes'
  | 'completed';

interface UnifiedTransactionChatProps {
  viewerRole: 'buyer' | 'vendor' | 'admin';
  viewerId: string;
  conversations: MessageConversation[];
  orders: Order[];
  paymentHolds: PaymentHold[];
  disputes: DisputeRecord[];
  warrantyClaims?: WarrantyClaim[];
  restrictedUserIds?: string[];
  initialConversationId?: string;
  initialOpenDisputeForm?: boolean;
  onSendMessage: (
    conversationId: string,
    text: string,
    senderRole: 'buyer' | 'vendor' | 'admin',
    extra?: {
      mediaAttachments?: ChatAttachmentRecord[];
      riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
      triggers?: string[];
    }
  ) => void;
  onFlagOffPlatform?: (payload: {
    conversationId: string;
    orderId?: string;
    orderNumber?: string;
    content: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
    triggers: string[];
  }) => void;
  onReportAttachment?: (payload: {
    conversationId: string;
    messageId: string;
    attachmentId: string;
    reason: string;
  }) => void;
  onBuyProduct?: (listingId: string) => void;
  onViewProduct?: (listingId: string) => void;
  onViewOrder?: (orderId: string) => void;
  onViewVendorStorefront?: (vendorId: string) => void;
  onConfirmReceipt?: (orderId: string) => void;
  onAcceptOrder?: (orderId: string) => void;
  onUpdateOrderStatus?: (orderId: string, status: OrderStatus) => void;
  onOpenDispute: (payload: {
    orderId: string;
    conversationId: string;
    reason: DisputeReason;
    description: string;
    requestedResolution: DisputeResolutionType;
    evidenceFiles?: { fileName: string; type: 'image' | 'video' | 'document'; caption?: string }[];
  }) => void;
  onAdminUpdateDispute?: (payload: {
    disputeId: string;
    adminName: string;
    newStatus?: DisputeStatus;
    publicMessage?: string;
    internalNote?: string;
  }) => void;
  onAdminResolveDispute?: (payload: {
    disputeId: string;
    adminName: string;
    decision: 'refund_buyer' | 'release_vendor';
    outcomeSummary: string;
  }) => void;
  onSubmitReport?: (report: UserReport) => void;
  onOpenPolicyCentre?: () => void;
}

const DISPUTE_REASONS: DisputeReason[] = APPROVED_DISPUTE_REASONS;

const EVIDENCE_TAG_LABELS: { id: ChatEvidenceTag; label: string }[] = [
  { id: 'general', label: 'General Photo/Video' },
  { id: 'pre_dispatch_packaging', label: 'Pre-Dispatch Packaging' },
  { id: 'delivery_handover', label: 'Delivery Handover Proof' },
  { id: 'unboxing_evidence', label: 'Unboxing Inspection' },
  { id: 'defect_proof', label: 'Defect / Issue Proof' },
  { id: 'warranty_proof', label: 'Warranty Evidence' },
];

const RESOLUTION_OPTIONS: DisputeResolutionType[] = [
  'Full Refund to Customer',
  'Partial Refund + Keep Device',
  'Replacement / Return Shipped',
  'Release Payout to Vendor',
];

export const UnifiedTransactionChat: React.FC<UnifiedTransactionChatProps> = ({
  viewerRole,
  viewerId,
  conversations,
  orders,
  paymentHolds,
  disputes,
  warrantyClaims = [],
  restrictedUserIds = [],
  initialConversationId,
  initialOpenDisputeForm = false,
  onSendMessage,
  onFlagOffPlatform,
  onReportAttachment,
  onBuyProduct,
  onViewProduct,
  onViewOrder,
  onViewVendorStorefront,
  onConfirmReceipt,
  onAcceptOrder,
  onUpdateOrderStatus,
  onOpenDispute,
  onAdminUpdateDispute,
  onAdminResolveDispute,
  onSubmitReport,
  onOpenPolicyCentre,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<ThreadFilter>('all');
  const [selectedConvId, setSelectedConvId] = useState<string>(
    initialConversationId || conversations[0]?.id || ''
  );
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(!!initialConversationId);
  const [isFullScreenDesktop, setIsFullScreenDesktop] = useState<boolean>(false);
  const [panelExpanded, setPanelExpanded] = useState<boolean>(false);
  const [draftMessage, setDraftMessage] = useState('');
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );

  const messagesScrollRef = React.useRef<HTMLDivElement>(null);
  const isNearBottomRef = React.useRef<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewportFlag = () => setIsMobileViewport(window.innerWidth < 1024);
    syncViewportFlag();
    window.addEventListener('resize', syncViewportFlag);
    return () => window.removeEventListener('resize', syncViewportFlag);
  }, []);

  const isOverlayActive = isFullScreenDesktop || (mobileShowThread && isMobileViewport);
  const {
    height: vvHeight,
    offsetTop: vvOffsetTop,
    isKeyboardOpen,
  } = useVisualViewport(isOverlayActive);
  const isCompactKeyboardMode = isMobileViewport && (isKeyboardOpen || isComposerFocused);

  // Auto-collapse details drawer when the software keyboard opens so messages never collapse
  useEffect(() => {
    if (isKeyboardOpen && isMobileViewport) {
      setPanelExpanded(false);
    }
  }, [isKeyboardOpen, isMobileViewport]);

  // Keep message list scrolled to the latest message when keyboard opens, input focuses, or messages arrive
  const scrollToLatestMessage = React.useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  useEffect(() => {
    if (!isOverlayActive) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullScreenDesktop) {
        setIsFullScreenDesktop(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOverlayActive, isFullScreenDesktop]);

  // Attachment & Evidence Room state
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [pendingUploadFile, setPendingUploadFile] = useState<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    mediaType: 'image' | 'video';
    dataBase64: string;
    previewUrl: string;
  } | null>(null);
  const [selectedEvidenceTag, setSelectedEvidenceTag] = useState<ChatEvidenceTag>('general');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [viewingAttachment, setViewingAttachment] = useState<ChatAttachmentRecord | null>(null);
  const [highRiskAlertSent, setHighRiskAlertSent] = useState(false);

  // Full-screen Report a Problem (Dispute) overlay state
  const disputeFileInputRef = React.useRef<HTMLInputElement>(null);
  const [showDisputeForm, setShowDisputeForm] = useState<boolean>(initialOpenDisputeForm);
  const [disputeReason, setDisputeReason] = useState<DisputeReason>('Device not working as advertised');
  const [disputeDescription, setDisputeDescription] = useState('');
  const [disputeResolution, setDisputeResolution] =
    useState<DisputeResolutionType>('Full Refund to Customer');
  const [disputeEvidenceName, setDisputeEvidenceName] = useState('');
  const [disputeEvidenceFile, setDisputeEvidenceFile] = useState<{
    fileName: string;
    mediaType: 'image' | 'video';
    previewUrl: string;
  } | null>(null);
  const [disputeEvidenceError, setDisputeEvidenceError] = useState<string | null>(null);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  // Admin inline controls inside chat
  const [adminStatusDraft, setAdminStatusDraft] = useState<DisputeStatus>('Under Review');
  const [adminInternalNoteDraft, setAdminInternalNoteDraft] = useState('');

  // Block / Report inline modal
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] =
    useState<UserReport['reasonCategory']>('Suspicious behaviour');
  const [reportDetails, setReportDetails] = useState('');
  const [blockNotice, setBlockNotice] = useState<string | null>(null);
  const [confirmReceiptModalOpen, setConfirmReceiptModalOpen] = useState(false);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
      setMobileShowThread(true);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (initialOpenDisputeForm) {
      setShowDisputeForm(true);
    }
  }, [initialOpenDisputeForm]);

  const roleFilteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (viewerRole === 'vendor' && c.vendorId !== viewerId) return false;
      if (viewerRole === 'buyer' && c.buyerId !== viewerId) return false;

      const linkedOrder = orders.find((o) => o.id === c.orderId);
      const linkedHold = paymentHolds.find((h) => h.orderId === c.orderId);
      const linkedDispute = disputes.find(
        (d) => d.conversationId === c.id || (c.orderId && d.orderId === c.orderId)
      );

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          c.vendorName.toLowerCase().includes(q) ||
          c.buyerName.toLowerCase().includes(q) ||
          (c.listingTitle || '').toLowerCase().includes(q) ||
          (c.orderNumber || '').toLowerCase().includes(q) ||
          c.lastMessage.toLowerCase().includes(q);
        if (!hit) return false;
      }

      switch (filterTab) {
        case 'unread':
          return viewerRole === 'vendor'
            ? (c.unreadCountVendor ?? c.unreadCount) > 0
            : (c.unreadCountBuyer ?? c.unreadCount) > 0;
        case 'enquiries':
          return !c.orderId || c.stage === 'pre_purchase';
        case 'active_orders':
          return (
            !!linkedOrder &&
            linkedOrder.fulfillmentStatus !== 'Completed' &&
            linkedOrder.fulfillmentStatus !== 'Refunded'
          );
        case 'payment_holds':
          return (
            !!linkedHold &&
            linkedHold.status !== 'Settled' &&
            linkedHold.status !== 'Refunded'
          );
        case 'disputes':
          return !!linkedDispute;
        case 'completed':
          return (
            linkedOrder?.fulfillmentStatus === 'Completed' ||
            linkedOrder?.fulfillmentStatus === 'Refunded'
          );
        default:
          return true;
      }
    });
  }, [conversations, viewerRole, viewerId, orders, paymentHolds, disputes, searchQuery, filterTab]);

  const activeConv =
    conversations.find((c) => c.id === selectedConvId) || roleFilteredConversations[0] || null;

  const activeOrder = activeConv?.orderId
    ? orders.find((o) => o.id === activeConv.orderId) || null
    : null;
  const activeHold = activeOrder
    ? paymentHolds.find((h) => h.orderId === activeOrder.id) || null
    : null;
  const rawDispute = activeConv
    ? disputes.find(
        (d) => d.conversationId === activeConv.id || (activeOrder && d.orderId === activeOrder.id)
      ) || null
    : null;
  const activeDispute = rawDispute
    ? getRoleSafeDisputeView(
        rawDispute,
        viewerRole === 'admin' ? 'admin' : viewerRole === 'vendor' ? 'seller_approved' : 'buyer'
      )
    : null;

  const safetyScan = useMemo(
    () => scanMessageForDisallowedContent(draftMessage),
    [draftMessage]
  );

  const blockingCheck = useMemo(() => {
    if (!activeConv) return { isRestricted: false, allowed: true };
    return checkBlockingRestriction(
      viewerRole === 'buyer' ? activeConv.buyerId : activeConv.vendorId,
      viewerRole === 'buyer' ? activeConv.vendorId : activeConv.buyerId,
      orders
    );
  }, [activeConv, viewerRole, orders]);

  const remainingSeconds =
    activeOrder?.inspectionRemainingSeconds ??
    activeOrder?.inspectionSecondsRemaining ??
    activeHold?.remainingSeconds ??
    0;

  const orderSummary = useMemo(() => {
    if (!activeOrder) return null;
    return deriveOrderStatusSummary({
      order: activeOrder,
      paymentHold: activeHold,
      dispute: rawDispute,
      viewerRole,
      remainingSeconds,
    });
  }, [activeOrder, activeHold, rawDispute, viewerRole, remainingSeconds]);

  const activeOrderWarrantyClaims = useMemo(
    () => (activeOrder ? warrantyClaims.filter((c) => c.orderId === activeOrder.id) : []),
    [warrantyClaims, activeOrder]
  );

  const isEvidenceLocked = Boolean(
    activeDispute || activeOrderWarrantyClaims.length > 0
  );

  const isMessagingRestricted =
    viewerRole !== 'admin' && restrictedUserIds.includes(viewerId);

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const check = validateAttachmentUpload({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    });
    if (!check.valid || !check.mediaType) {
      setUploadError(check.error || 'Unsupported file.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const resultStr = typeof reader.result === 'string' ? reader.result : '';
      if (!resultStr) {
        setUploadError('Could not read file contents.');
        return;
      }
      setPendingUploadFile({
        fileName: file.name,
        mimeType: file.type || (check.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
        sizeBytes: file.size,
        mediaType: check.mediaType!,
        dataBase64: resultStr,
        previewUrl: resultStr,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || isSending || isMessagingRestricted) return;
    const text = draftMessage.trim();
    if (!text && !pendingUploadFile) return;

    const scan = scanMessageForDisallowedContent(text);
    if (scan.shouldBlock) {
      if (!highRiskAlertSent) {
        onFlagOffPlatform?.({
          conversationId: activeConv.id,
          orderId: activeOrder?.id,
          orderNumber: activeOrder?.orderNumber,
          content: text,
          riskLevel: scan.riskLevel,
          triggers: scan.triggers,
        });
        setHighRiskAlertSent(true);
      }
      return;
    }

    setIsSending(true);
    setUploadError(null);
    try {
      let uploadedAttachments: ChatAttachmentRecord[] | undefined;
      if (pendingUploadFile) {
        const res = await uploadChatAttachmentApi({
          conversationId: activeConv.id,
          orderId: activeOrder?.id,
          senderId: viewerId,
          senderRole: viewerRole,
          fileName: pendingUploadFile.fileName,
          mimeType: pendingUploadFile.mimeType,
          dataBase64: pendingUploadFile.dataBase64,
          evidenceTag: selectedEvidenceTag,
        });
        if (res.ok && res.data?.attachment) {
          uploadedAttachments = [res.data.attachment];
        } else {
          // Local deterministic fallback if server upload fails in standalone mode
          uploadedAttachments = [
            {
              id: `att-${Date.now()}`,
              conversationId: activeConv.id,
              orderId: activeOrder?.id,
              senderRole: viewerRole,
              senderId: viewerId,
              mediaType: pendingUploadFile.mediaType,
              mimeType: pendingUploadFile.mimeType,
              fileName: pendingUploadFile.fileName,
              sizeBytes: pendingUploadFile.sizeBytes,
              url: pendingUploadFile.previewUrl,
              evidenceTag: selectedEvidenceTag,
              uploadedAt: new Date().toISOString(),
              immutableLocked: isEvidenceLocked,
            },
          ];
        }
      }

      const fallbackCaption =
        text ||
        `Uploaded ${EVIDENCE_TAG_LABELS.find((t) => t.id === selectedEvidenceTag)?.label || 'evidence'}: ${
          pendingUploadFile?.fileName || ''
        }`;

      if (!scan.isSafe && scan.riskLevel !== 'LOW') {
        onFlagOffPlatform?.({
          conversationId: activeConv.id,
          orderId: activeOrder?.id,
          orderNumber: activeOrder?.orderNumber,
          content: fallbackCaption,
          riskLevel: scan.riskLevel,
          triggers: scan.triggers,
        });
      }

      onSendMessage(activeConv.id, fallbackCaption, viewerRole, {
        mediaAttachments: uploadedAttachments,
        riskLevel: scan.isSafe ? undefined : scan.riskLevel,
        triggers: scan.triggers,
      });
      setDraftMessage('');
      setPendingUploadFile(null);
      setHighRiskAlertSent(false);
    } finally {
      setIsSending(false);
    }
  };

  const handleDisputeFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDisputeEvidenceError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const check = validateAttachmentUpload({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    });
    if (!check.valid || !check.mediaType) {
      setDisputeEvidenceError(check.error || 'Unsupported photo or video file.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const resultStr = typeof reader.result === 'string' ? reader.result : '';
      if (!resultStr) {
        setDisputeEvidenceError('Could not read uploaded file.');
        return;
      }
      setDisputeEvidenceFile({
        fileName: file.name,
        mediaType: check.mediaType!,
        previewUrl: resultStr,
      });
      setDisputeEvidenceName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleDisputeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !activeOrder) return;
    if (disputeDescription.trim().length < 10) {
      setDisputeError('Please explain what happened (at least 10 characters).');
      return;
    }
    setDisputeError(null);
    const resolvedFileName = disputeEvidenceFile?.fileName || disputeEvidenceName.trim();
    const resolvedType: 'image' | 'video' =
      disputeEvidenceFile?.mediaType ||
      (resolvedFileName.toLowerCase().endsWith('.mp4') ||
      resolvedFileName.toLowerCase().endsWith('.webm')
        ? 'video'
        : 'image');

    onOpenDispute({
      orderId: activeOrder.id,
      conversationId: activeConv.id,
      reason: disputeReason,
      description: disputeDescription.trim(),
      requestedResolution: disputeResolution,
      evidenceFiles: resolvedFileName
        ? [
            {
              fileName: resolvedFileName,
              type: resolvedType,
              caption: 'Uploaded via Report a Problem',
            },
          ]
        : [],
    });
    setDisputeDescription('');
    setDisputeEvidenceName('');
    setDisputeEvidenceFile(null);
    setDisputeEvidenceError(null);
    setShowDisputeForm(false);
  };

  const handleSaveInternalNote = () => {
    if (!activeDispute || !onAdminUpdateDispute || !adminInternalNoteDraft.trim()) return;
    onAdminUpdateDispute({
      disputeId: activeDispute.id,
      adminName: 'Adaobi Nwosu',
      newStatus: adminStatusDraft,
      internalNote: adminInternalNoteDraft.trim(),
    });
    setAdminInternalNoteDraft('');
  };

  const handleReportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !onSubmitReport || !reportDetails.trim()) return;
    onSubmitReport({
      id: `rep-${Date.now()}`,
      reporterId: viewerId,
      targetId: viewerRole === 'buyer' ? activeConv.vendorId : activeConv.buyerId,
      targetName: viewerRole === 'buyer' ? activeConv.vendorName : activeConv.buyerName,
      targetType: viewerRole === 'buyer' ? 'vendor' : 'buyer',
      orderReference: activeOrder?.orderNumber,
      reasonCategory: reportCategory,
      details: reportDetails.trim(),
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'Pending Review',
    });
    setReportDetails('');
    setShowReportModal(false);
    setBlockNotice('Your safety report has been submitted to UrPlug Support.');
  };

  const getCustomerPaymentStatusLabel = () => {
    if (activeOrder?.fulfillmentStatus === 'Refunded' || activeHold?.status === 'Refunded') {
      return 'Payment refunded';
    }
    if (activeDispute && activeDispute.status !== 'Resolved' && activeDispute.status !== 'Closed') {
      return 'Payment paused (Dispute open)';
    }
    if (activeOrder?.fulfillmentStatus === 'Completed' || activeHold?.status === 'Settled') {
      return 'Payment released to vendor';
    }
    return 'Payment protected';
  };

  const getVendorPaymentStatusLabel = () => {
    if (activeHold?.status === 'Refunded') return 'Payment refunded to customer';
    if (activeDispute && activeDispute.status !== 'Resolved' && activeDispute.status !== 'Closed') {
      return 'Payout paused — Dispute under review';
    }
    if (activeHold?.status === 'Settled') return 'Payment settled';
    if (activeHold?.status === 'Payment Approved for Release') return 'Payment approved for release';
    if (activeOrder?.fulfillmentStatus === 'Delivered_In_Inspection' || activeOrder?.fulfillmentStatus === 'Delivered') {
      return 'Awaiting 24h inspection completion';
    }
    return 'Awaiting verified delivery & inspection';
  };

  const activeConvMessageCount = activeConv?.messages.length || 0;
  useEffect(() => {
    if (isNearBottomRef.current) {
      const raf = requestAnimationFrame(() => scrollToLatestMessage('auto'));
      return () => cancelAnimationFrame(raf);
    }
  }, [selectedConvId, activeConvMessageCount, scrollToLatestMessage]);

  useEffect(() => {
    if ((isKeyboardOpen || isComposerFocused) && isNearBottomRef.current) {
      const timer = window.setTimeout(() => scrollToLatestMessage('smooth'), 60);
      return () => window.clearTimeout(timer);
    }
  }, [isKeyboardOpen, isComposerFocused, vvHeight, scrollToLatestMessage]);

  const dynamicOverlayStyle: React.CSSProperties | undefined =
    isOverlayActive && vvHeight
      ? {
          height: `${vvHeight}px`,
          top: `${vvOffsetTop}px`,
        }
      : undefined;

  return (
    <div
      data-testid="unified-chat-shell"
      data-keyboard-open={isKeyboardOpen ? 'true' : 'false'}
      style={dynamicOverlayStyle}
      className={
        isFullScreenDesktop
          ? 'fixed inset-x-0 top-0 z-[75] grid grid-cols-1 lg:grid-cols-12 bg-white h-[100dvh] w-full overflow-hidden'
          : `grid grid-cols-1 lg:grid-cols-12 lg:bg-white lg:rounded-2xl lg:border lg:border-[#EAE6F0] lg:overflow-hidden lg:h-[calc(100dvh-7.5rem)] lg:min-h-[640px] lg:shadow-xs ${
              mobileShowThread
                ? 'fixed inset-x-0 top-0 z-[75] bg-white h-[100dvh] w-full overflow-hidden lg:static lg:z-auto lg:rounded-2xl'
                : 'bg-transparent border-0 rounded-none shadow-none h-auto'
            }`
      }
    >
      {/* LEFT SIDEBAR: CONVERSATIONS & FILTERS */}
      <aside
        data-testid="chat-thread-list-aside"
        className={`lg:col-span-4 lg:border-r lg:border-[#EAE6F0] flex flex-col lg:bg-[#FAF8F4] min-h-0 ${
          mobileShowThread ? 'hidden lg:flex' : 'flex pb-28 lg:pb-0'
        }`}
      >
        <div className="px-0 pt-0 pb-4 lg:p-5 border-b border-[#EAE6F0] bg-transparent lg:bg-white space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#30102F]">Transaction Messages</h2>
            <span className="text-xs font-medium text-[#716B7B] tabular-nums">
              {roleFilteredConversations.length} threads
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-[#716B7B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search conversations"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, product, or UR-ORD..."
              className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] text-base sm:text-xs rounded-xl border border-[#EAE6F0] bg-white lg:bg-[#FAF8F4] text-[#30102F] focus:outline-none focus:border-[#A981FF] focus:bg-white"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread' },
              { id: 'enquiries', label: 'Enquiries' },
              { id: 'active_orders', label: 'Active Orders' },
              { id: 'payment_holds', label: 'Inspection' },
              { id: 'disputes', label: 'Disputes' },
              { id: 'completed', label: 'Completed' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id as ThreadFilter)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors min-h-[34px] ${
                  filterTab === tab.id
                    ? 'bg-[#A981FF] text-white'
                    : 'bg-white lg:bg-[#FAF8F4] text-[#30102F] border border-[#EAE6F0] hover:border-[#A981FF]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 lg:overflow-y-auto divide-y divide-[#EAE6F0] bg-transparent lg:bg-white">
          {roleFilteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#716B7B]">
              No matching conversations found.
            </div>
          ) : (
            roleFilteredConversations.map((c) => {
              const linkedDispute = disputes.find(
                (d) => d.conversationId === c.id || (c.orderId && d.orderId === c.orderId)
              );
              const linkedOrder = orders.find((o) => o.id === c.orderId);
              const unread =
                viewerRole === 'vendor'
                  ? c.unreadCountVendor ?? c.unreadCount
                  : c.unreadCountBuyer ?? c.unreadCount;
              const isSelected = activeConv?.id === c.id;
              const partyName =
                viewerRole === 'vendor'
                  ? c.buyerName
                  : viewerRole === 'admin'
                  ? `${c.buyerName} ↔ ${c.vendorName}`
                  : c.vendorName;

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedConvId(c.id);
                    setMobileShowThread(true);
                    setShowDisputeForm(false);
                    setBlockNotice(null);
                  }}
                  className={`w-full text-left p-3.5 transition-colors flex items-start gap-3 ${
                    isSelected ? 'bg-[#F5F0FF]' : 'bg-white hover:bg-[#FAF9FC]'
                  }`}
                >
                  <SmartImage
                    src={c.listingImage || c.vendorAvatar}
                    alt={c.listingTitle || partyName}
                    className="w-11 h-11 rounded-xl object-cover shrink-0 border border-[#EAE6F0]"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#211B2B] truncate">
                        {partyName}
                      </span>
                      <span className="text-[11px] text-[#4A4356] tabular-nums shrink-0">
                        {c.lastMessageTime}
                      </span>
                    </div>
                    {c.listingTitle && (
                      <p className="text-[11px] font-medium text-[#4A4356] truncate">
                        {c.listingTitle}
                      </p>
                    )}
                    <p className="text-xs text-[#716B7B] truncate">{c.lastMessage}</p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {c.orderNumber && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] text-[10px] font-mono text-[#211B2B]">
                          {c.orderNumber}
                        </span>
                      )}
                      {linkedOrder && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F5F0FF] text-[#4A4356] text-[10px] font-medium">
                          {linkedOrder.fulfillmentStatus.replace(/_/g, ' ')}
                        </span>
                      )}
                      {linkedDispute && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] text-[10px] font-medium">
                          {linkedDispute.status}
                        </span>
                      )}
                      {unread > 0 && (
                        <span className="ml-auto px-1.5 py-0.5 rounded-full bg-[#A981FF] text-white text-[10px] font-medium">
                          {unread} new
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT WORKSPACE: PINNED TRANSACTION PANEL + MESSAGES + SHORTCUTS */}
      <section
        data-testid="chat-thread-workspace"
        className={`lg:col-span-8 flex flex-col bg-white min-h-0 h-full overflow-hidden ${
          !mobileShowThread ? 'hidden lg:flex' : 'flex pt-[env(safe-area-inset-top)] lg:pt-0'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#716B7B]">
            <MessageSquare className="w-10 h-10 text-[#D0BCFC] mb-2" />
            <p className="text-sm font-medium text-[#211B2B]">Select a conversation</p>
            <p className="text-xs mt-1">
              Every pre-purchase question, order update, inspection window, and dispute lives in one place.
            </p>
          </div>
        ) : (
          <>
            {/* Compact Single-Row Sticky Header */}
            <div
              data-testid="chat-top-bar"
              className="px-2.5 sm:px-4 h-13 min-h-[52px] border-b border-[#EAE6F0] flex items-center justify-between gap-2 bg-white shrink-0"
            >
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="lg:hidden p-1.5 rounded-lg text-[#4A4356] hover:bg-[#FAF9FC] min-w-[38px] min-h-[38px] flex items-center justify-center shrink-0"
                  aria-label="Back to conversations"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-[#211B2B] truncate">
                      {viewerRole === 'vendor'
                        ? activeConv.buyerName
                        : viewerRole === 'admin'
                        ? `${activeConv.buyerName} & ${activeConv.vendorName}`
                        : activeConv.vendorName}
                    </span>
                    {isEvidenceLocked && (
                      <span
                        title="Evidence Lock Active (Immutable Record)"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#C53030] shrink-0"
                      >
                        <Lock className="w-3 h-3" />
                        <span className="hidden lg:inline">Locked</span>
                      </span>
                    )}
                  </div>
                  <div className="hidden lg:block text-xs text-[#4A4356] truncate">
                    {activeConv.listingTitle}
                    {activeConv.listingPrice ? ` · ${formatNaira(activeConv.listingPrice)}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Mobile Single-Tap Details / Order Info Drawer Trigger */}
                <button
                  type="button"
                  data-testid="chat-mobile-details-toggle"
                  aria-expanded={panelExpanded}
                  aria-label={panelExpanded ? 'Hide order details' : 'Show order details'}
                  onClick={() => setPanelExpanded((p) => !p)}
                  className={`lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium min-h-[36px] transition-colors ${
                    panelExpanded
                      ? 'bg-[#F5F0FF] border-[#A981FF] text-[#30102F]'
                      : 'bg-white border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF]'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 text-[#7E4EF2] shrink-0" />
                  <span>{panelExpanded ? 'Close' : 'Details'}</span>
                </button>

                {viewerRole === 'buyer' && onViewVendorStorefront && (
                  <button
                    type="button"
                    onClick={() => onViewVendorStorefront(activeConv.vendorId)}
                    className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] text-xs font-medium text-[#4A4356] hover:border-[#A981FF] min-h-[36px]"
                  >
                    <Store className="w-3.5 h-3.5 text-[#7E4EF2]" />
                    Store
                  </button>
                )}
                {viewerRole !== 'admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (blockingCheck.isRestricted) {
                        setBlockNotice(
                          blockingCheck.reason ||
                            'You cannot block this account while an active order or dispute is being handled by UrPlug.'
                        );
                      } else {
                        setBlockNotice('Account blocked for future enquiries.');
                      }
                    }}
                    className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] text-xs font-medium text-[#4A4356] hover:border-[#D9534F] hover:text-[#D9534F] min-h-[36px]"
                    title="Block user"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Block</span>
                  </button>
                )}
                {viewerRole !== 'admin' && onSubmitReport && (
                  <button
                    type="button"
                    onClick={() => setShowReportModal(true)}
                    className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-xs font-medium text-[#C53030] min-h-[36px]"
                    title="Report account behaviour"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Report</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="chat-fullscreen-toggle"
                  onClick={() => setIsFullScreenDesktop((v) => !v)}
                  className="hidden lg:inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] text-xs font-medium text-[#4A4356] hover:border-[#A981FF] hover:text-[#30102F] min-h-[36px]"
                  title={isFullScreenDesktop ? 'Exit full screen' : 'Expand chat full screen'}
                  aria-label={isFullScreenDesktop ? 'Exit full screen chat' : 'Expand chat full screen'}
                >
                  {isFullScreenDesktop ? (
                    <Minimize2 className="w-3.5 h-3.5 text-[#7E4EF2]" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5 text-[#7E4EF2]" />
                  )}
                </button>
              </div>
            </div>

            {blockNotice && (
              <div className="px-4 py-2 bg-[#FFF5F5] border-b border-[#FED7D7] text-xs text-[#C53030] flex items-center justify-between gap-2 shrink-0">
                <span>{blockNotice}</span>
                <button
                  type="button"
                  onClick={() => setBlockNotice(null)}
                  className="text-xs font-medium underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* COLLAPSIBLE TRANSACTION & SAFETY DRAWER (Always visible on desktop, collapsed by default on mobile) */}
            <div
              data-testid="chat-order-header"
              className={`bg-[#FAF9FC] border-b border-[#EAE6F0] px-3 sm:px-4 py-2.5 shrink-0 space-y-2 max-h-[45%] overflow-y-auto overscroll-contain ${
                panelExpanded ? 'block' : 'hidden lg:block'
              }`}
            >
              {activeOrder && orderSummary ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-semibold font-mono text-[#211B2B]">
                        {activeOrder.subOrderNumber || activeOrder.orderNumber}
                      </span>
                      <span aria-hidden="true" className="text-[#D0BCFC]">·</span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#D0BCFC] font-medium text-[#30102F]">
                        {orderSummary.orderStatusLabel}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-medium border ${
                          orderSummary.paymentTone === 'paused' || orderSummary.paymentTone === 'refunded'
                            ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                            : orderSummary.paymentTone === 'released'
                            ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#238653]'
                            : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#5E38C2]'
                        }`}
                      >
                        {orderSummary.paymentStatusLabel}
                      </span>
                      {activeDispute && (
                        <span className="px-2 py-0.5 rounded-md bg-[#FFF5F5] border border-[#FED7D7] font-semibold text-[#C53030]">
                          {activeDispute.disputeNumber} · {activeDispute.status}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setPanelExpanded((p) => !p)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#5E38C2] hover:underline shrink-0"
                    >
                      {panelExpanded ? (
                        <>
                          Less <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          Details <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>

                  {/* Compact Key Metrics Strip (visible on desktop or when Details is expanded on mobile) */}
                  <div
                    className={`rounded-lg bg-white border border-[#EAE6F0] divide-x divide-[#EAE6F0] grid-cols-3 text-[11px] overflow-hidden ${
                      panelExpanded ? 'grid' : 'hidden sm:grid'
                    }`}
                  >
                    <div className="px-2.5 py-1.5">
                      <span className="text-[10px] text-[#716B7B] block">
                        {viewerRole === 'vendor' ? 'Expected Payout' : 'Amount Paid'}
                      </span>
                      <span className="font-semibold text-[#211B2B] tabular-nums">
                        {viewerRole === 'vendor'
                          ? formatNaira(
                              activeHold?.netVendorPayout ??
                                calculateSellerNetPayout(activeOrder.itemPrice)
                            )
                          : formatNaira(activeOrder.totalAmount)}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5">
                      <span className="text-[10px] text-[#716B7B] block">Delivery</span>
                      <span className="font-medium text-[#211B2B] truncate block">
                        {orderSummary.deliveryStatusLabel}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5">
                      <span className="text-[10px] text-[#716B7B] block">Inspection</span>
                      <span className="font-semibold text-[#5E38C2] flex items-center gap-1 tabular-nums truncate">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span className="truncate">{orderSummary.inspectionRemainingText}</span>
                      </span>
                    </div>
                  </div>

                  {/* Expanded Breakdown */}
                  {panelExpanded && (
                    <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] text-xs space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-[#716B7B]">Product:</span>
                        <span className="font-medium text-[#211B2B]">{activeOrder.listing.title}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#716B7B]">Transaction Ref:</span>
                        <span className="font-mono text-[#211B2B]">{activeOrder.transactionNumber || activeHold?.transactionNumber}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#716B7B]">Courier / Method:</span>
                        <span className="text-[#211B2B]">
                          {activeOrder.courierName} ({activeOrder.trackingNumber})
                        </span>
                      </div>
                      {viewerRole === 'vendor' && activeHold && activeHold.status !== 'Settled' && activeHold.status !== 'Refunded' && (
                        <p className="text-[11px] text-[#4A4356] bg-[#F5F0FF] p-2 rounded-lg border border-[#D0BCFC]">
                          Payout settles after verified delivery and completion of the post-delivery inspection window without an open dispute.
                        </p>
                      )}
                      {activeDispute && (
                        <div className="p-2 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                          <div className="font-semibold">
                            {activeDispute.disputeNumber} · {activeDispute.reason}
                          </div>
                          <p className="mt-0.5">{activeDispute.description}</p>
                        </div>
                      )}
                      {viewerRole === 'admin' && activeDispute && (
                        <div className="p-2.5 rounded-lg bg-[#FAF9FC] border border-[#EAE6F0] space-y-2 mt-2">
                          <div className="text-xs font-semibold text-[#211B2B]">
                            Admin Internal Notes (Hidden from Customer & Vendor)
                          </div>
                          {activeDispute.internalNotes.map((n) => (
                            <div key={n.id} className="text-[11px] text-[#4A4356] bg-white p-2 rounded border border-[#EAE6F0]">
                              <span className="font-medium">{n.adminName} ({n.createdAt}):</span> {n.note}
                            </div>
                          ))}
                          <div className="flex flex-wrap gap-2">
                            <select
                              value={adminStatusDraft}
                              onChange={(e) => setAdminStatusDraft(e.target.value as DisputeStatus)}
                              className="px-2 py-1.5 text-xs rounded-lg border border-[#EAE6F0] bg-white"
                            >
                              {[
                                'Problem Reported',
                                'Under Review',
                                'Waiting for Customer',
                                'Waiting for Vendor',
                                'Resolution Proposed',
                                'Resolved',
                                'Closed',
                              ].map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={adminInternalNoteDraft}
                              onChange={(e) => setAdminInternalNoteDraft(e.target.value)}
                              placeholder="Add private internal note..."
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#EAE6F0] bg-white"
                            />
                            <button
                              type="button"
                              onClick={handleSaveInternalNote}
                              className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white text-xs font-medium"
                            >
                              Save Note
                            </button>
                          </div>
                          {onAdminResolveDispute &&
                            activeDispute.status !== 'Resolved' &&
                            activeDispute.status !== 'Closed' && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAdminResolveDispute({
                                      disputeId: activeDispute.id,
                                      adminName: 'Adaobi Nwosu',
                                      decision: 'refund_buyer',
                                      outcomeSummary:
                                        'Evidence verified — full refund approved for customer.',
                                    })
                                  }
                                  className="px-3 py-1.5 rounded-lg border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030] text-xs font-medium"
                                >
                                  Approve Refund to Customer
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAdminResolveDispute({
                                      disputeId: activeDispute.id,
                                      adminName: 'Adaobi Nwosu',
                                      decision: 'release_vendor',
                                      outcomeSummary:
                                        'Dispute reviewed — release payout approved for vendor.',
                                    })
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-[#A981FF] text-white text-xs font-medium"
                                >
                                  Release Payout to Vendor
                                </button>
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Status-Relevant In-Chat Shortcuts */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [&>button]:shrink-0 [&>button]:whitespace-nowrap">
                    {onViewOrder && (
                      <button
                        type="button"
                        onClick={() => onViewOrder(activeOrder.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#EAE6F0] hover:border-[#A981FF] text-xs font-medium text-[#211B2B]"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#A981FF]" />
                        View Order
                      </button>
                    )}

                    {viewerRole === 'buyer' &&
                      (activeOrder.fulfillmentStatus === 'In transit' ||
                        activeOrder.fulfillmentStatus === 'Ready for Pickup') &&
                      !activeOrder.buyerConfirmedReceipt &&
                      onConfirmReceipt && (
                        <button
                          type="button"
                          onClick={() => setConfirmReceiptModalOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A981FF] text-white text-xs font-medium"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          I've Received My Order
                        </button>
                      )}

                    {viewerRole === 'buyer' &&
                      (activeOrder.fulfillmentStatus === 'Delivered_In_Inspection' ||
                        activeOrder.fulfillmentStatus === 'Delivered') &&
                      !activeOrder.disputePaused &&
                      onAcceptOrder && (
                        <button
                          type="button"
                          onClick={() => onAcceptOrder(activeOrder.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A981FF] text-white text-xs font-medium"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Accept & Release Payment
                        </button>
                      )}

                    {viewerRole === 'vendor' &&
                      activeOrder.fulfillmentStatus === 'Order placed' &&
                      onUpdateOrderStatus && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateOrderStatus(activeOrder.id, 'Vendor Accepted Order')
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A981FF] text-white text-xs font-medium"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          Accept Order
                        </button>
                      )}

                    {viewerRole === 'vendor' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEvidenceTag('pre_dispatch_packaging');
                          fileInputRef.current?.click();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D0BCFC] text-[#30102F] text-xs font-medium hover:border-[#A981FF]"
                      >
                        <Video className="w-3.5 h-3.5 text-[#7E4EF2]" />
                        Pre-Dispatch Video
                      </button>
                    )}

                    {viewerRole === 'buyer' &&
                      activeOrder.fulfillmentStatus !== 'Completed' &&
                      activeOrder.fulfillmentStatus !== 'Refunded' &&
                      !activeDispute && (
                        <button
                          type="button"
                          onClick={() => setShowDisputeForm((s) => !s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] text-xs font-medium"
                        >
                          <AlertOctagon className="w-3.5 h-3.5" />
                          Open Dispute
                        </button>
                      )}

                    {/* Mobile-only safety actions moved into collapsible drawer */}
                    {viewerRole === 'buyer' && onViewVendorStorefront && (
                      <button
                        type="button"
                        onClick={() => onViewVendorStorefront(activeConv.vendorId)}
                        className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#EAE6F0] text-xs font-medium text-[#4A4356]"
                      >
                        <Store className="w-3.5 h-3.5 text-[#7E4EF2]" />
                        Store
                      </button>
                    )}
                    {viewerRole !== 'admin' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (blockingCheck.isRestricted) {
                            setBlockNotice(
                              blockingCheck.reason ||
                                'You cannot block this account while an active order or dispute is being handled by UrPlug.'
                            );
                          } else {
                            setBlockNotice('Account blocked for future enquiries.');
                          }
                        }}
                        className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#EAE6F0] text-xs font-medium text-[#4A4356]"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Block
                      </button>
                    )}
                    {viewerRole !== 'admin' && onSubmitReport && (
                      <button
                        type="button"
                        onClick={() => setShowReportModal(true)}
                        className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-xs font-medium text-[#C53030]"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Report
                      </button>
                    )}
                  </div>
                  {onOpenPolicyCentre && (
                    <div className="lg:hidden flex items-center justify-between pt-1 border-t border-[#EAE6F0] text-[11px] text-[#4A4356]">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 text-[#7E4EF2]" />
                        Protected on UrPlug
                      </span>
                      <button
                        type="button"
                        onClick={onOpenPolicyCentre}
                        className="font-medium text-[#5E38C2] hover:underline"
                      >
                        Policies &amp; Guidelines
                      </button>
                    </div>
                  )}
                </>
              ) : (
                /* Pre-purchase Product Summary Card */
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {activeConv.listingImage && (
                      <SmartImage
                        src={activeConv.listingImage}
                        alt={activeConv.listingTitle || 'Product'}
                        className="w-10 h-10 rounded-lg object-cover border border-[#EAE6F0]"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#211B2B] truncate">
                        {activeConv.listingTitle}
                      </div>
                      <div className="text-xs text-[#716B7B]">
                        {activeConv.listingPrice ? formatNaira(activeConv.listingPrice) : ''} · Pre-Owned · Pre-purchase enquiry
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeConv.listingId && onViewProduct && (
                      <button
                        type="button"
                        onClick={() => onViewProduct(activeConv.listingId!)}
                        className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-xs font-medium text-[#211B2B] hover:border-[#A981FF]"
                      >
                        View Product
                      </button>
                    )}
                    {viewerRole === 'buyer' && activeConv.listingId && onBuyProduct && (
                      <button
                        type="button"
                        onClick={() => onBuyProduct(activeConv.listingId!)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-medium"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        Buy This Product
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* FULL-SCREEN / FULL-HEIGHT "REPORT A PROBLEM" OVERLAY */}
            {showDisputeForm && activeOrder && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`Report a Problem on ${activeOrder.orderNumber}`}
                data-testid="report-problem-modal"
                className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-xs flex items-center justify-center sm:p-6"
              >
                <form
                  onSubmit={handleDisputeSubmit}
                  className="bg-white w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-2xl sm:rounded-2xl border border-[#EAE6F0] shadow-2xl flex flex-col overflow-hidden"
                >
                  {/* Sticky Header */}
                  <div className="px-5 sm:px-6 py-4 border-b border-[#EAE6F0] bg-[#FAF8F4] flex items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm sm:text-base font-semibold text-[#30102F]">
                        <AlertOctagon className="w-5 h-5 text-[#D9534F] shrink-0" />
                        <span className="whitespace-nowrap">Report a Problem</span>
                        <span className="px-2 py-0.5 rounded-lg bg-white border border-[#EAE6F0] font-mono text-xs text-[#30102F] tabular-nums whitespace-nowrap shrink-0">
                          {activeOrder.subOrderNumber || activeOrder.orderNumber}
                        </span>
                      </div>
                      <p className="text-xs text-[#716B7B] mt-0.5">
                        Order details are attached automatically and payout stays paused during review.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDisputeForm(false)}
                      aria-label="Close Report a Problem"
                      className="min-w-[44px] min-h-[44px] rounded-xl border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#30102F] flex items-center justify-center shrink-0"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Spacious Scrollable Form Body */}
                  <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5 text-sm sm:text-xs">
                    {/* Auto-attached Order Context Card */}
                    <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#30102F] truncate">
                          {activeOrder.listing.title}
                        </div>
                        <div className="text-xs text-[#716B7B] mt-0.5">
                          Vendor: {activeOrder.vendorName || activeOrder.listing.sellerName}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-xs text-[#716B7B]">Protected Total</div>
                        <div className="text-sm font-semibold text-[#30102F]">
                          {formatNaira(activeOrder.totalAmount)}
                        </div>
                      </div>
                    </div>

                    {disputeError && (
                      <div className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] font-medium">
                        {disputeError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="chat-dispute-reason"
                          className="block font-semibold text-[#30102F] mb-1.5"
                        >
                          Problem Category
                        </label>
                        <select
                          id="chat-dispute-reason"
                          value={disputeReason}
                          onChange={(e) => setDisputeReason(e.target.value as DisputeReason)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#EAE6F0] bg-white text-[#30102F] text-base sm:text-xs focus:outline-none focus:border-[#A981FF]"
                        >
                          {DISPUTE_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="chat-dispute-resolution"
                          className="block font-semibold text-[#30102F] mb-1.5"
                        >
                          Preferred Outcome
                        </label>
                        <select
                          id="chat-dispute-resolution"
                          value={disputeResolution}
                          onChange={(e) =>
                            setDisputeResolution(e.target.value as DisputeResolutionType)
                          }
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#EAE6F0] bg-white text-[#30102F] text-base sm:text-xs focus:outline-none focus:border-[#A981FF]"
                        >
                          {RESOLUTION_OPTIONS.map((res) => (
                            <option key={res} value={res}>
                              {res}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="chat-dispute-description"
                        className="block font-semibold text-[#30102F] mb-1.5"
                      >
                        What went wrong?
                      </label>
                      <textarea
                        id="chat-dispute-description"
                        aria-label="Describe the issue"
                        rows={4}
                        required
                        value={disputeDescription}
                        onChange={(e) => setDisputeDescription(e.target.value)}
                        placeholder="Describe clearly what is wrong with the device or delivery so UrPlug Support can review quickly..."
                        className="w-full px-3.5 py-3 text-base sm:text-xs rounded-xl border border-[#EAE6F0] bg-white text-[#30102F] leading-relaxed focus:outline-none focus:border-[#A981FF]"
                      />
                    </div>

                    {/* Evidence Upload + Live Preview */}
                    <div className="space-y-3">
                      <label className="block font-semibold text-[#30102F]">
                        Supporting Photo or Video (Optional)
                      </label>
                      <input
                        ref={disputeFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                        onChange={handleDisputeFileSelected}
                        data-testid="dispute-evidence-file-input"
                        className="hidden"
                      />
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          type="button"
                          onClick={() => disputeFileInputRef.current?.click()}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border-2 border-dashed border-[#D0BCFC] bg-[#FAF8F4] hover:border-[#A981FF] text-xs font-semibold text-[#30102F] shrink-0 transition-colors"
                        >
                          <FileUp className="w-4 h-4 text-[#7E4EF2]" />
                          Upload Photo / Video
                        </button>
                        <input
                          type="text"
                          aria-label="Evidence attachment filename"
                          value={disputeEvidenceName}
                          onChange={(e) => setDisputeEvidenceName(e.target.value)}
                          placeholder="Or enter evidence note/filename (e.g. battery_test.jpg)"
                          className="flex-1 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#EAE6F0] bg-white text-base sm:text-xs text-[#30102F] focus:outline-none focus:border-[#A981FF]"
                        />
                      </div>

                      {disputeEvidenceError && (
                        <p className="text-xs text-[#C53030] font-medium">{disputeEvidenceError}</p>
                      )}

                      {disputeEvidenceFile && (
                        <div
                          data-testid="dispute-evidence-preview"
                          className="p-3 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {disputeEvidenceFile.mediaType === 'image' ? (
                              <img
                                src={disputeEvidenceFile.previewUrl}
                                alt={disputeEvidenceFile.fileName}
                                className="w-16 h-16 rounded-lg object-cover border border-[#EAE6F0] shrink-0"
                              />
                            ) : (
                              <video
                                src={disputeEvidenceFile.previewUrl}
                                className="w-16 h-16 rounded-lg object-cover border border-[#EAE6F0] bg-black shrink-0"
                                muted
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#30102F] truncate">
                                {disputeEvidenceFile.fileName}
                              </div>
                              <div className="text-[11px] text-[#716B7B] capitalize">
                                {disputeEvidenceFile.mediaType} ready to attach
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDisputeEvidenceFile(null);
                              setDisputeEvidenceName('');
                            }}
                            aria-label="Remove uploaded evidence"
                            className="min-w-[44px] min-h-[44px] rounded-xl border border-[#EAE6F0] bg-white text-[#716B7B] hover:text-[#C53030] flex items-center justify-center shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sticky Unclipped Footer */}
                  <div className="px-5 sm:px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-[#EAE6F0] bg-white flex flex-wrap items-center justify-end gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowDisputeForm(false)}
                      className="px-5 py-2.5 min-h-[44px] rounded-xl border border-[#EAE6F0] bg-white text-xs font-semibold text-[#30102F] hover:border-[#A981FF]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      data-testid="submit-dispute-btn"
                      className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#D9534F] hover:bg-[#C53030] text-white text-xs font-semibold"
                    >
                      Submit Problem &amp; Pause Settlement
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* MESSAGE TIMELINE */}
            <div
              ref={messagesScrollRef}
              data-testid="chat-message-timeline"
              onScroll={(e) => {
                const el = e.currentTarget;
                isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
              }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-6 space-y-3 bg-[#FAF8F4]"
            >
              {/* Scrollable Order Summary Card (Mobile only — scrolls naturally so it never steals keyboard height) */}
              <div
                data-testid="chat-inline-order-card"
                className="lg:hidden rounded-xl bg-white border border-[#EAE6F0] p-3 space-y-2 text-[11px]"
              >
                {activeOrder && orderSummary ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold font-mono text-[#211B2B]">
                        {activeOrder.subOrderNumber || activeOrder.orderNumber}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="px-2 py-0.5 rounded-md bg-[#FAF8F4] border border-[#D0BCFC] font-medium text-[#30102F]">
                          {orderSummary.orderStatusLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md font-medium border ${
                            orderSummary.paymentTone === 'paused' || orderSummary.paymentTone === 'refunded'
                              ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                              : orderSummary.paymentTone === 'released'
                              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#238653]'
                              : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#5E38C2]'
                          }`}
                        >
                          {orderSummary.paymentStatusLabel}
                        </span>
                      </div>
                    </div>
                    <div className="text-[#4A4356] truncate">
                      {activeConv.listingTitle}
                      {activeConv.listingPrice ? ` · ${formatNaira(activeConv.listingPrice)}` : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onViewOrder && (
                        <button
                          type="button"
                          onClick={() => onViewOrder(activeOrder.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0] text-[#211B2B] font-medium"
                        >
                          <ExternalLink className="w-3 h-3 text-[#7E4EF2]" />
                          View Order
                        </button>
                      )}
                      {viewerRole === 'buyer' &&
                        activeOrder.fulfillmentStatus !== 'Completed' &&
                        activeOrder.fulfillmentStatus !== 'Refunded' &&
                        !activeDispute && (
                          <button
                            type="button"
                            onClick={() => setShowDisputeForm(true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-medium"
                          >
                            <AlertOctagon className="w-3 h-3" />
                            Open Dispute
                          </button>
                        )}
                      {viewerRole === 'vendor' &&
                        activeOrder.fulfillmentStatus === 'Order placed' &&
                        onUpdateOrderStatus && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateOrderStatus(activeOrder.id, 'Vendor Accepted Order')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#A981FF] text-white font-medium"
                          >
                            Accept Order
                          </button>
                        )}
                    </div>
                  </>
                ) : (
                  <div className="text-[#4A4356] truncate">
                    {activeConv.listingTitle}
                    {activeConv.listingPrice ? ` · ${formatNaira(activeConv.listingPrice)}` : ''}
                  </div>
                )}
                <div className="pt-1.5 border-t border-[#EAE6F0] flex items-center justify-between gap-2 text-[10px] text-[#574D66]">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3 text-[#7E4EF2] shrink-0" />
                    Keep all chats &amp; payments on UrPlug.
                  </span>
                  {onOpenPolicyCentre && (
                    <button
                      type="button"
                      onClick={onOpenPolicyCentre}
                      className="font-medium text-[#5E38C2] hover:underline shrink-0"
                    >
                      Policies
                    </button>
                  )}
                </div>
              </div>

              {activeConv.messages.map((m, idx) => {
                const currentDate = m.dateLabel || 'Today';
                const prevDate =
                  idx > 0 ? activeConv.messages[idx - 1].dateLabel || 'Today' : null;
                const showDateDivider = idx === 0 || currentDate !== prevDate;

                const dateSeparatorNode = showDateDivider ? (
                  <div className="flex items-center justify-center py-1">
                    <span className="px-3 py-0.5 rounded-full bg-white border border-[#EAE6F0] text-[10px] font-medium text-[#4A4356]">
                      {currentDate}
                    </span>
                  </div>
                ) : null;

                if (m.sender === 'system') {
                  if (m.isArrivalWelcomeCard) {
                    return (
                      <React.Fragment key={m.id}>
                        {dateSeparatorNode}
                        <div className="flex justify-center">
                          <div className="max-w-xl w-full p-3.5 sm:p-4 rounded-2xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B] space-y-2 shadow-[0_1px_2px_rgba(33,27,43,0.04)]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-xs sm:text-sm text-[#211B2B]">
                                <ShieldCheck className="w-4 h-4 text-[#5E38C2]" />
                                Arrival &amp; Inspection Guide
                              </span>
                              <span className="text-[11px] font-medium text-[#4A4356] tabular-nums shrink-0">
                                {m.timestamp}
                              </span>
                            </div>
                            <p className="leading-relaxed whitespace-pre-line text-[#30102F]">
                              {m.text}
                            </p>
                            {viewerRole === 'buyer' && activeOrder && !activeDispute && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {onViewOrder && (
                                  <button
                                    type="button"
                                    onClick={() => onViewOrder(activeOrder.id)}
                                    className="px-3 py-1.5 rounded-lg bg-white border border-[#D0BCFC] hover:border-[#A981FF] text-[#30102F] font-semibold"
                                  >
                                    View Order &amp; 3-Month Warranty
                                  </button>
                                )}
                                {activeOrder.fulfillmentStatus !== 'Completed' &&
                                  activeOrder.fulfillmentStatus !== 'Refunded' && (
                                    <button
                                      type="button"
                                      onClick={() => setShowDisputeForm(true)}
                                      className="px-3 py-1.5 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] font-semibold"
                                    >
                                      Open Dispute
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  }
                  return (
                    <React.Fragment key={m.id}>
                      {dateSeparatorNode}
                      <div
                        data-testid="chat-system-event"
                        className="flex items-center gap-2.5 py-0.5"
                      >
                        <div className="hidden sm:block flex-1 h-px bg-[#EAE6F0]" />
                        <div className="mx-auto max-w-lg px-3 py-1.5 rounded-xl bg-white/95 border border-[#EAE6F0] text-[11px] text-[#4A4356] flex items-start gap-2 shadow-[0_1px_1px_rgba(33,27,43,0.02)]">
                          <Clock className="w-3.5 h-3.5 text-[#7E4EF2] shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="leading-snug whitespace-pre-line text-[#211B2B]">
                              {m.text}
                            </p>
                            <div className="text-[10px] font-medium text-[#4A4356] tabular-nums">
                              Order Milestone · {m.timestamp}
                            </div>
                          </div>
                        </div>
                        <div className="hidden sm:block flex-1 h-px bg-[#EAE6F0]" />
                      </div>
                    </React.Fragment>
                  );
                }

                if (m.sender === 'admin') {
                  return (
                    <React.Fragment key={m.id}>
                      {dateSeparatorNode}
                      <div className="flex justify-center">
                        <div className="max-w-xl w-full p-3 rounded-xl bg-white border border-[#A981FF] text-xs text-[#211B2B] shadow-[0_1px_2px_rgba(33,27,43,0.04)]">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#30102F]">
                              <ShieldCheck className="w-4 h-4 text-[#7E4EF2]" />
                              {m.senderLabel || 'URPLUG SUPPORT'}
                            </span>
                            <span className="text-[11px] font-medium text-[#4A4356] tabular-nums shrink-0">
                              {m.timestamp}
                            </span>
                          </div>
                          <p className="leading-relaxed">{m.text}</p>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                }

                const isOwn =
                  (viewerRole === 'buyer' && m.sender === 'buyer') ||
                  (viewerRole === 'vendor' && m.sender === 'vendor');

                return (
                  <React.Fragment key={m.id}>
                    {dateSeparatorNode}
                    <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[72%] px-3.5 py-2.5 rounded-2xl text-xs space-y-1.5 shadow-[0_1px_2px_rgba(33,27,43,0.04)] ${
                          isOwn
                            ? 'bg-[#F5F0FF] border border-[#CBB5FC] text-[#211B2B]'
                            : 'bg-white border border-[#EAE6F0] text-[#211B2B]'
                        }`}
                      >
                        <div
                          className={`flex items-center justify-between gap-3 text-[10px] font-semibold ${
                            isOwn ? 'text-[#5B37B7]' : 'text-[#4A4356]'
                          }`}
                        >
                          <span>
                            {m.sender === 'buyer' ? activeConv.buyerName : activeConv.vendorName}
                          </span>
                          <span className="shrink-0 tabular-nums">{m.timestamp}</span>
                        </div>
                        <p className="leading-relaxed text-[#211B2B]">{m.text}</p>

                        {/* Uploaded Media Attachments */}
                        {m.mediaAttachments && m.mediaAttachments.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {m.mediaAttachments.map((att) => (
                              <div
                                key={att.id}
                                className="rounded-xl overflow-hidden border border-[#EAE6F0] bg-white text-[#211B2B]"
                              >
                                {att.mediaType === 'image' ? (
                                  <button
                                    type="button"
                                    onClick={() => setViewingAttachment(att)}
                                    className="block w-full text-left relative group"
                                    aria-label={`View image ${att.fileName}`}
                                  >
                                    <img
                                      src={att.url}
                                      alt={att.fileName}
                                      className="w-full max-h-48 object-cover"
                                    />
                                    <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-black/70 text-white text-[10px] inline-flex items-center gap-1">
                                      <Maximize2 className="w-2.5 h-2.5" /> Zoom
                                    </span>
                                  </button>
                                ) : (
                                  <div className="bg-black">
                                    <video
                                      src={att.url}
                                      controls
                                      className="w-full max-h-48"
                                    />
                                  </div>
                                )}
                                <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] bg-[#FAF9FC]">
                                  <div className="min-w-0">
                                    <div className="font-medium text-[#211B2B] truncate">
                                      {att.fileName}
                                    </div>
                                    <div className="text-[#716B7B]">
                                      {att.evidenceTag.replace(/_/g, ' ')}
                                      {isEvidenceLocked || att.immutableLocked ? ' · Locked' : ''}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setViewingAttachment(att)}
                                      className="px-1.5 py-0.5 rounded border border-[#EAE6F0] text-[#211B2B] hover:border-[#A981FF]"
                                    >
                                      Expand
                                    </button>
                                    {onReportAttachment && !isOwn && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onReportAttachment({
                                            conversationId: activeConv.id,
                                            messageId: m.id,
                                            attachmentId: att.id,
                                            reason: 'Suspicious or off-platform attachment content',
                                          })
                                        }
                                        className="px-1.5 py-0.5 rounded border border-[#FED7D7] bg-[#FFF5F5] text-[#C53030]"
                                      >
                                        Report
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {m.flaggedWarning && (
                          <div className="p-1.5 rounded bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] text-[11px]">
                            {m.flaggedWarning}
                          </div>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>

            {/* MESSAGE INPUT BAR */}
            <form
              data-testid="chat-composer-form"
              onSubmit={handleSend}
              className={`px-2.5 pt-2 lg:p-3 border-t border-[#EAE6F0] bg-[#FAF9FC] shrink-0 space-y-1.5 ${
                isCompactKeyboardMode
                  ? 'pb-2'
                  : 'pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:pb-3'
              }`}
            >
              {isMessagingRestricted && (
                <div className="px-3 py-2 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] font-medium">
                  Messaging has been temporarily restricted by UrPlug Moderation. Contact UrPlug Support via your notifications or order view.
                </div>
              )}

              {!safetyScan.isSafe && (
                <div className="px-3 py-2 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        {safetyScan.riskLevel === 'HIGH'
                          ? 'Blocked — High-Risk Off-Platform Diversion Detected'
                          : `${safetyScan.riskLevel} Risk Warning`}
                      </div>
                      <div>{safetyScan.warningMessage}</div>
                    </div>
                  </div>
                  {safetyScan.shouldBlock && onFlagOffPlatform && !highRiskAlertSent && (
                    <button
                      type="button"
                      onClick={() => {
                        onFlagOffPlatform({
                          conversationId: activeConv.id,
                          orderId: activeOrder?.id,
                          orderNumber: activeOrder?.orderNumber,
                          content: draftMessage.trim(),
                          riskLevel: safetyScan.riskLevel,
                          triggers: safetyScan.triggers,
                        });
                        setHighRiskAlertSent(true);
                      }}
                      className="px-2.5 py-1 rounded bg-[#C53030] text-white text-[11px] font-medium shrink-0"
                    >
                      Report Attempt
                    </button>
                  )}
                </div>
              )}

              {uploadError && (
                <div className="px-3 py-2 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] flex items-center justify-between">
                  <span>{uploadError}</span>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    className="underline text-[11px]"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {pendingUploadFile && (
                <div className="p-2.5 rounded-xl bg-white border border-[#D0BCFC] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pendingUploadFile.mediaType === 'image' ? (
                      <img
                        src={pendingUploadFile.previewUrl}
                        alt={pendingUploadFile.fileName}
                        className="w-11 h-11 rounded-lg object-cover border border-[#EAE6F0] shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-lg bg-[#211B2B] text-white flex items-center justify-center shrink-0">
                        <Film className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-[#211B2B] truncate">
                        {pendingUploadFile.fileName}
                      </div>
                      <div className="text-[11px] text-[#716B7B]">
                        {(pendingUploadFile.sizeBytes / (1024 * 1024)).toFixed(2)} MB ·{' '}
                        {pendingUploadFile.mediaType.toUpperCase()}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Evidence category tag"
                      value={selectedEvidenceTag}
                      onChange={(e) => setSelectedEvidenceTag(e.target.value as ChatEvidenceTag)}
                      className="px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[11px]"
                    >
                      {EVIDENCE_TAG_LABELS.map((tag) => (
                        <option key={tag.id} value={tag.id}>
                          {tag.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setPendingUploadFile(null)}
                      aria-label="Cancel pending upload"
                      className="p-1.5 rounded-lg text-[#716B7B] hover:bg-[#FAF9FC]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                onChange={handleFileSelected}
                className="hidden"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isMessagingRestricted || isSending}
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload Photo (max 8MB) or Video (max 25MB)"
                  aria-label="Attach photo or video evidence"
                  className="p-2.5 rounded-xl border border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#4A4356] min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 disabled:opacity-50"
                >
                  <ImagePlus className="w-4 h-4 text-[#A981FF]" />
                </button>
                <input
                  type="text"
                  disabled={isMessagingRestricted}
                  value={draftMessage}
                  onChange={(e) => {
                    setDraftMessage(e.target.value);
                    setHighRiskAlertSent(false);
                  }}
                  onFocus={() => {
                    setIsComposerFocused(true);
                    window.setTimeout(() => {
                      if (isNearBottomRef.current) scrollToLatestMessage('smooth');
                    }, 80);
                  }}
                  onBlur={() => setIsComposerFocused(false)}
                  placeholder={
                    viewerRole === 'admin'
                      ? 'Official support message...'
                      : 'Write a message...'
                  }
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-base sm:text-sm rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] placeholder:text-[#716B7B] focus:outline-none focus:border-[#A981FF] disabled:bg-[#FAF9FC]"
                />
                <button
                  type="submit"
                  disabled={
                    isMessagingRestricted ||
                    isSending ||
                    (!draftMessage.trim() && !pendingUploadFile) ||
                    safetyScan.shouldBlock
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white text-xs font-medium min-h-[44px] shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">
                    {isSending ? 'Uploading...' : viewerRole === 'admin' ? 'Send as Support' : 'Send'}
                  </span>
                </button>
              </div>
              {!isCompactKeyboardMode && (
                <div
                  data-testid="chat-composer-safety-footer"
                  className="hidden lg:flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4A4356]"
                >
                  <span className="flex items-center gap-1">
                    <Lock className="w-3 h-3 text-[#7E4EF2]" />
                    Protected on UrPlug — Keep all chats &amp; payments on UrPlug.
                  </span>
                  {onOpenPolicyCentre && (
                    <button
                      type="button"
                      onClick={onOpenPolicyCentre}
                      className="text-[11px] font-medium text-[#5E38C2] hover:underline"
                    >
                      Policies &amp; Guidelines
                    </button>
                  )}
                </div>
              )}
            </form>
          </>
        )}
      </section>

      {/* Media Lightbox / Video Player Modal */}
      {viewingAttachment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Attachment preview lightbox"
          className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden border border-[#EAE6F0] shadow-2xl">
            <div className="px-4 py-3 border-b border-[#EAE6F0] flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#211B2B]">
                  {viewingAttachment.fileName}
                </div>
                <div className="text-[11px] text-[#716B7B]">
                  {viewingAttachment.evidenceTag.replace(/_/g, ' ')} ·{' '}
                  {new Date(viewingAttachment.uploadedAt).toLocaleString()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingAttachment(null)}
                aria-label="Close lightbox"
                className="p-1.5 rounded-lg text-[#716B7B] hover:bg-[#FAF9FC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[70vh]">
              {viewingAttachment.mediaType === 'image' ? (
                <img
                  src={viewingAttachment.url}
                  alt={viewingAttachment.fileName}
                  className="max-h-[70vh] w-auto object-contain"
                />
              ) : (
                <video
                  src={viewingAttachment.url}
                  controls
                  autoPlay
                  className="max-h-[70vh] w-full"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inline Report Account Modal */}
      {showReportModal && activeConv && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleReportSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-5 border border-[#EAE6F0] space-y-3 max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#211B2B]">Report Account Behaviour</h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-1 text-[#716B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#716B7B]">
              Reporting{' '}
              <span className="font-medium text-[#211B2B]">
                {viewerRole === 'buyer' ? activeConv.vendorName : activeConv.buyerName}
              </span>{' '}
              for UrPlug Support review.
            </p>
            <select
              aria-label="Report reason category"
              value={reportCategory}
              onChange={(e) => setReportCategory(e.target.value as UserReport['reasonCategory'])}
              className="w-full px-3 py-2 text-base sm:text-xs rounded-xl border border-[#EAE6F0]"
            >
              {[
                'Suspicious behaviour',
                'Off-platform payment requests',
                'Misleading listings',
                'Fraud attempts',
                'Harassment',
                'Other policy violations',
              ].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <textarea
              aria-label="Report details"
              rows={3}
              required
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Explain what happened..."
              className="w-full px-3 py-2 text-base sm:text-xs rounded-xl border border-[#EAE6F0]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="px-3 py-2 rounded-lg border border-[#EAE6F0] text-xs font-medium"
              >
                Cancel
              </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#D9534F] text-white text-xs font-medium"
                >
                  Submit Report
                </button>
              </div>
            </form>
          </div>
        )}

      {/* Confirm Physical Receipt Modal */}
      {confirmReceiptModalOpen && activeOrder && onConfirmReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm device receipt in chat"
          className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-5 border border-[#EAE6F0] space-y-3 shadow-xl max-h-[92dvh] overflow-y-auto overscroll-contain">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#211B2B]">
                Confirm You Received {activeOrder.orderNumber}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmReceiptModalOpen(false)}
                className="p-1 text-[#716B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#4A4356] leading-relaxed">
              Have you received your device? Confirming starts your 24-hour post-delivery inspection window while your order remains protected.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmReceiptModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-[#EAE6F0] text-xs font-medium text-[#211B2B]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirmReceipt(activeOrder.id);
                  setConfirmReceiptModalOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-[#A981FF] text-white text-xs font-semibold"
              >
                Start 24-Hour Inspection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UnifiedTransactionChat;
