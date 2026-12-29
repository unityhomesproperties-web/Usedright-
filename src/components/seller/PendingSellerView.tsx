import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  Building2,
  Cake,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck,
  Globe,
  Landmark,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { SellerVerificationState, VendorSocialLink } from '../../types/marketplace';
import {
  SocialAccountFieldErrors,
  SocialAccountFormEntry,
  SocialAccountsFields,
} from '../common/SocialAccountsFields';
import {
  isSafePublicSocialHref,
  normalizeSocialPlatformName,
  validateTwoDistinctSocialAccounts,
} from '../../utils/socialVerification';
import {
  cancelLivenessSessionApi,
  completeLivenessSessionApi,
  createLivenessSessionApi,
  fetchLegalDocumentApi,
  fetchMyVendorApplicationApi,
  fetchNigerianBanksApi,
  fetchVendorOnboardingStatusApi,
  fetchVerificationStatusApi,
  getAuthSessionToken,
  requestLivenessManualFallbackApi,
  respondVendorMoreInfoApi,
  resubmitVendorOnboardingApi,
  submitNinVerificationApi,
  updateBirthdayPrefsApi,
  uploadVendorKycDocumentApi,
  type VendorApplicationDto,
  type VendorOnboardingDocDto,
  type VendorOnboardingStatusResponse,
  type VerificationStatusResponse,
  verifyVendorBankNubanApi,
} from '../../utils/apiClient';
import { LegalMarkdownViewer } from '../legal/LegalMarkdownViewer';

interface PendingSellerViewProps {
  verificationState: SellerVerificationState;
  onOpenHowItWorks: () => void;
  onRefreshState?: () => Promise<void>;
  onUpdateSocialVerification?: (payload: {
    socialLinks: VendorSocialLink[];
    alternativeManualVerification: boolean;
    alternativeManualReason?: string;
  }) => void;
}

const NIGERIAN_BANKS_FALLBACK: Array<{ code: string; name: string }> = [
  { code: '058', name: 'Guaranty Trust Bank (GTBank)' },
  { code: '044', name: 'Access Bank' },
  { code: '057', name: 'Zenith Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa (UBA)' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '035', name: 'Wema Bank' },
  { code: '214', name: 'First City Monument Bank (FCMB)' },
  { code: '999992', name: 'OPay Digital Services' },
  { code: '50211', name: 'Kuda Microfinance Bank' },
  { code: '999991', name: 'PalmPay' },
  { code: '50515', name: 'Moniepoint Microfinance Bank' },
];

const DOC_TYPE_LABELS: Record<VendorOnboardingDocDto['docType'], string> = {
  cac_certificate: 'CAC Certificate of Incorporation / BN Certificate',
  status_report: 'CAC Status Report / Form CAC 1.1',
  rep_id: 'Authorized Representative Government ID',
  proof_of_address: 'Business Premises / Utility Bill Proof',
  bank_proof: 'Corporate Bank Statement / Letter',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export const PendingSellerView: React.FC<PendingSellerViewProps> = ({
  verificationState,
  onOpenHowItWorks,
  onRefreshState,
  onUpdateSocialVerification,
}) => {
  const [onboarding, setOnboarding] = useState<VendorOnboardingStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(
    null
  );

  // Step 1: CAC Registration & Compliance Docs
  const [businessNameInput, setBusinessNameInput] = useState(
    verificationState.businessName || ''
  );
  const [cacNumberInput, setCacNumberInput] = useState(verificationState.cacNumber || '');
  const [docType, setDocType] = useState<VendorOnboardingDocDto['docType']>('cac_certificate');
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const [verificationStatus, setVerificationStatus] = useState<VerificationStatusResponse | null>(null);
  const [vendorApplication, setVendorApplication] = useState<VendorApplicationDto | null>(null);
  const [moreInfoNote, setMoreInfoNote] = useState('');
  const [moreInfoWebsite, setMoreInfoWebsite] = useState('');
  const [moreInfoCacNumber, setMoreInfoCacNumber] = useState('');
  const [submittingMoreInfo, setSubmittingMoreInfo] = useState(false);

  // Step 2: Authorized Rep NIN & Camera-Only Liveness
  const [repNinInput, setRepNinInput] = useState('');
  const [repNinConsentChecked, setRepNinConsentChecked] = useState(false);
  const [submittingNin, setSubmittingNin] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [repLivenessNonce, setRepLivenessNonce] = useState<string | null>(null);
  const [repLivenessConsentChecked, setRepLivenessConsentChecked] = useState(false);
  const [repSaveAvatarChecked, setRepSaveAvatarChecked] = useState(false);
  const [repSpoofDisclosure, setRepSpoofDisclosure] = useState<string | null>(null);
  const [blinkChecked, setBlinkChecked] = useState(false);
  const [headTurnChecked, setHeadTurnChecked] = useState(false);
  const [submittingSelfie, setSubmittingSelfie] = useState(false);
  const [biometricModalOpen, setBiometricModalOpen] = useState(false);
  const [biometricDoc, setBiometricDoc] = useState<{
    title: string;
    version: string;
    markdown: string;
  } | null>(null);
  const [manualFallbackReason, setManualFallbackReason] = useState('');
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [submittingFallback, setSubmittingFallback] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Step 3: Payout Bank NUBAN
  const [bankDirectory, setBankDirectory] = useState<Array<{ code: string; name: string }>>(
    NIGERIAN_BANKS_FALLBACK
  );
  const [selectedBankCode, setSelectedBankCode] = useState('058');
  const [accountNumberInput, setAccountNumberInput] = useState('');
  const [verifyingBank, setVerifyingBank] = useState(false);

  useEffect(() => {
    void fetchNigerianBanksApi().then((res) => {
      if (res.ok && res.data?.banks && res.data.banks.length > 0) {
        setBankDirectory(res.data.banks);
      }
    });
  }, []);

  // Step 4: Business Social Links & Resubmit (mandatory two distinct platforms)
  const [socialAccount1, setSocialAccount1] = useState<SocialAccountFormEntry>({
    platform: normalizeSocialPlatformName(verificationState.socialLinks?.[0]?.platform) || 'Instagram',
    value: verificationState.socialLinks?.[0]?.handleOrUrl || '',
  });
  const [socialAccount2, setSocialAccount2] = useState<SocialAccountFormEntry>({
    platform: (() => {
      const p1 = normalizeSocialPlatformName(verificationState.socialLinks?.[0]?.platform) || 'Instagram';
      const p2 = normalizeSocialPlatformName(verificationState.socialLinks?.[1]?.platform);
      if (p2 && p2 !== p1) return p2;
      return p1 === 'Facebook' ? 'TikTok' : 'Facebook';
    })(),
    value: verificationState.socialLinks?.[1]?.handleOrUrl || '',
  });
  const [socialFieldErrors, setSocialFieldErrors] = useState<SocialAccountFieldErrors>({});
  const [resubmitNote, setResubmitNote] = useState('');
  const [resubmitting, setResubmitting] = useState(false);

  // Representative Birthday & Marketing Preferences (Day & Month only)
  const [repBirthDay, setRepBirthDay] = useState('');
  const [repBirthMonth, setRepBirthMonth] = useState('');
  const [repBirthdayOptIn, setRepBirthdayOptIn] = useState(false);
  const [repMarketingOptIn, setRepMarketingOptIn] = useState(false);
  const [savingRepBirthday, setSavingRepBirthday] = useState(false);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const loadOnboardingStatus = useCallback(async () => {
    if (!getAuthSessionToken()) return;
    setLoadingStatus(true);
    const [res, verRes, appRes] = await Promise.all([
      fetchVendorOnboardingStatusApi(),
      fetchVerificationStatusApi(),
      fetchMyVendorApplicationApi(),
    ]);
    setLoadingStatus(false);
    if (verRes.ok && verRes.data) {
      setVerificationStatus(verRes.data);
    }
    if (appRes.ok && appRes.data?.application) {
      const app = appRes.data.application;
      setVendorApplication(app);
      setMoreInfoWebsite(app.websiteUrl || '');
      setMoreInfoCacNumber(app.cacNumber || '');
      if (Array.isArray(app.socialLinks) && app.socialLinks.length > 0) {
        const s1 = app.socialLinks[0];
        const p1 = normalizeSocialPlatformName(s1?.platform) || 'Instagram';
        setSocialAccount1({ platform: p1, value: s1?.submittedValue || s1?.handle || s1?.url || '' });
        const s2 = app.socialLinks[1];
        const p2 = normalizeSocialPlatformName(s2?.platform);
        setSocialAccount2({
          platform: p2 && p2 !== p1 ? p2 : p1 === 'Facebook' ? 'TikTok' : 'Facebook',
          value: s2?.submittedValue || s2?.handle || s2?.url || '',
        });
      }
    }
    if (res.ok && res.data) {
      setOnboarding(res.data);
      if (res.data.vendor.name) setBusinessNameInput(res.data.vendor.name);
      if (res.data.vendor.cacNumber) setCacNumberInput(res.data.vendor.cacNumber);
      if (res.data.vendor.payoutBankAccount?.bankCode) {
        setSelectedBankCode(res.data.vendor.payoutBankAccount.bankCode);
      }
      if (res.data.vendor.payoutBankAccount?.accountNumber) {
        setAccountNumberInput(res.data.vendor.payoutBankAccount.accountNumber);
      }
      if (res.data.representative) {
        setRepBirthDay(res.data.representative.birthDay ? String(res.data.representative.birthDay) : '');
        setRepBirthMonth(
          res.data.representative.birthMonth ? String(res.data.representative.birthMonth) : ''
        );
        setRepBirthdayOptIn(Boolean(res.data.representative.birthdayOptIn));
        setRepMarketingOptIn(Boolean(res.data.representative.marketingOptIn));
      }
    }
  }, []);

  useEffect(() => {
    void loadOnboardingStatus();
  }, [loadOnboardingStatus]);

  const handleOpenBiometricNotice = async () => {
    setBiometricModalOpen(true);
    const res = await fetchLegalDocumentApi('biometric-verification-notice');
    if (res.ok && res.data?.document) {
      setBiometricDoc({
        title: res.data.document.title,
        version: res.data.activeVersion?.versionNumber || 'Draft',
        markdown:
          res.data.activeVersion?.markdownContent ||
          res.data.document.latestDraftPreview?.markdownContent ||
          res.data.document.summary,
      });
    }
  };

  const handleCancelLiveness = async () => {
    stopCameraStream();
    if (repLivenessNonce) {
      await cancelLivenessSessionApi({
        nonceToken: repLivenessNonce,
        reason: 'Representative cancelled camera liveness check',
      });
      setRepLivenessNonce(null);
      await loadOnboardingStatus();
    }
  };

  const handleRequestLivenessFallback = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingFallback(true);
    setFeedback(null);
    try {
      const res = await requestLivenessManualFallbackApi({
        subjectRole: 'vendor_rep',
        reason: manualFallbackReason.trim() || 'Camera unavailable on vendor representative device',
      });
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error || 'Could not request manual review.' });
        return;
      }
      setShowManualFallback(false);
      setManualFallbackReason('');
      setFeedback({
        tone: 'info',
        text: res.data?.message || 'Camera fallback noted for manual compliance review.',
      });
      await loadOnboardingStatus();
    } finally {
      setSubmittingFallback(false);
    }
  };

  const handleSubmitMoreInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendorApplication) return;
    setSubmittingMoreInfo(true);
    setFeedback(null);
    try {
      const res = await respondVendorMoreInfoApi(vendorApplication.id, {
        responseNote: moreInfoNote.trim(),
        cacNumber: moreInfoCacNumber.trim() || undefined,
        websiteUrl: moreInfoWebsite.trim() || undefined,
      });
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error || 'Could not submit clarification response.' });
        return;
      }
      setMoreInfoNote('');
      setFeedback({
        tone: 'info',
        text: 'Clarification submitted. Application returned to Under Review by UrPlug Compliance.',
      });
      await loadOnboardingStatus();
      if (onRefreshState) await onRefreshState();
    } finally {
      setSubmittingMoreInfo(false);
    }
  };

  const handleUploadKycDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedDocFile) {
      setFeedback({ tone: 'error', text: 'Select a PDF, JPEG, PNG, or WebP document to upload.' });
      return;
    }
    setUploadingDoc(true);
    try {
      const fileBase64 = await readFileAsBase64(selectedDocFile);
      const res = await uploadVendorKycDocumentApi({
        cacNumber: cacNumberInput.trim() || undefined,
        businessName: businessNameInput.trim() || undefined,
        docType,
        fileName: selectedDocFile.name,
        mimeType: selectedDocFile.type || 'application/pdf',
        fileBase64,
      });
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error || 'Could not upload compliance document.' });
        return;
      }
      setSelectedDocFile(null);
      setFeedback({
        tone: 'info',
        text: `Uploaded ${DOC_TYPE_LABELS[docType]} cleanly for CAC compliance verification.`,
      });
      await loadOnboardingStatus();
      if (onRefreshState) await onRefreshState();
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to read document file.',
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmitRepNin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!repNinConsentChecked) {
      setFeedback({
        tone: 'warn',
        text: 'Please read the NDPA disclosure and confirm representative consent before submitting NIN.',
      });
      return;
    }
    setSubmittingNin(true);
    try {
      const res = await submitNinVerificationApi({
        nin: repNinInput.trim(),
        subjectRole: 'vendor_rep',
        consentAccepted: true,
      });
      if (!res.ok) {
        setFeedback({
          tone: res.data?.duplicateFlagged || res.data?.ninStatus === 'pending' ? 'warn' : 'error',
          text:
            res.data?.message ||
            res.error ||
            'Representative NIN verification could not be completed.',
        });
        await loadOnboardingStatus();
        return;
      }
      setRepNinInput('');
      setFeedback({
        tone: 'info',
        text: res.data?.message || `Representative NIN verified (${res.data?.ninMasked || 'masked'}).`,
      });
      await loadOnboardingStatus();
    } finally {
      setSubmittingNin(false);
    }
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    setFeedback(null);
    if (!repLivenessConsentChecked) {
      setCameraError('Accept the live camera liveness disclosure before starting verification.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Live device camera access is required for representative facial liveness and cannot be bypassed by image uploads.'
      );
      return;
    }
    const sessRes = await createLivenessSessionApi({
      subjectRole: 'vendor_rep',
      consentAccepted: true,
    });
    if (!sessRes.ok || !sessRes.data?.nonceToken) {
      setCameraError(sessRes.data?.message || sessRes.error || 'Could not initialize representative liveness session.');
      return;
    }
    setRepLivenessNonce(sessRes.data.nonceToken);
    if (sessRes.data.spoofDisclosure) setRepSpoofDisclosure(sessRes.data.spoofDisclosure);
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
        'Camera permission denied or unavailable. Please grant webcam permission and retry.'
      );
    }
  };

  const handleCaptureFromCamera = async () => {
    if (!videoRef.current || !repLivenessNonce) return;
    if (!blinkChecked || !headTurnChecked) {
      setFeedback({
        tone: 'warn',
        text: 'Confirm both blink and head-turn liveness checks while facing your camera before capturing.',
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
    stopCameraStream();
    setSubmittingSelfie(true);
    setFeedback(null);
    try {
      const res = await completeLivenessSessionApi({
        nonceToken: repLivenessNonce,
        captureSource: 'live_camera',
        imageBase64: base64,
        mimeType: 'image/jpeg',
        subjectRole: 'vendor_rep',
        blinkDetected: blinkChecked,
        headTurnCompleted: headTurnChecked,
        headTurnDirection: 'left',
        saveAsProfileAvatar: repSaveAvatarChecked,
      });
      setRepLivenessNonce(null);
      if (!res.ok) {
        setFeedback({
          tone: res.data?.livenessStatus === 'pending' ? 'warn' : 'error',
          text: res.data?.message || res.error || 'Could not complete representative liveness.',
        });
        await loadOnboardingStatus();
        return;
      }
      setFeedback({
        tone: 'info',
        text:
          res.data?.message ||
          'Representative live camera liveness passed. Biometric facial match status is reported separately.',
      });
      await loadOnboardingStatus();
    } finally {
      setSubmittingSelfie(false);
    }
  };

  const handleVerifyBankNuban = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const bank = bankDirectory.find((b) => b.code === selectedBankCode);
    setVerifyingBank(true);
    try {
      const res = await verifyVendorBankNubanApi({
        accountNumber: accountNumberInput.trim(),
        bankCode: selectedBankCode,
        bankName: bank?.name || 'Nigerian Bank',
      });
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error || 'Bank account verification failed.' });
        return;
      }
      setFeedback({
        tone: 'info',
        text: `NUBAN verified: ${res.data?.accountName} (${bank?.name}).`,
      });
      await loadOnboardingStatus();
      if (onRefreshState) await onRefreshState();
    } finally {
      setVerifyingBank(false);
    }
  };

  const handleSaveSocials = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const check = validateTwoDistinctSocialAccounts(socialAccount1, socialAccount2);
    if (!check.valid || !check.accounts) {
      setSocialFieldErrors(check.fieldErrors);
      setFeedback({
        tone: 'error',
        text:
          check.formError ||
          'Please provide two active business social media accounts on two different platforms.',
      });
      return;
    }
    setSocialFieldErrors({});

    if (vendorApplication && getAuthSessionToken()) {
      setResubmitting(true);
      try {
        const res = await respondVendorMoreInfoApi(vendorApplication.id, {
          responseNote:
            resubmitNote.trim() ||
            'Updated two-platform social media verification accounts for compliance review.',
          socialAccounts: check.accounts.map((a) => ({
            platform: a.platform,
            value: a.submittedValue,
          })),
        });
        if (!res.ok) {
          setFeedback({
            tone: 'error',
            text: res.error || 'Could not update social verification details.',
          });
          return;
        }
        onUpdateSocialVerification?.({
          socialLinks: check.accounts as VendorSocialLink[],
          alternativeManualVerification: false,
        });
        setFeedback({
          tone: 'info',
          text: 'Both social media accounts have been saved and submitted for private verification review.',
        });
        await loadOnboardingStatus();
        if (onRefreshState) await onRefreshState();
      } finally {
        setResubmitting(false);
      }
      return;
    }

    if (onUpdateSocialVerification) {
      onUpdateSocialVerification({
        socialLinks: check.accounts as VendorSocialLink[],
        alternativeManualVerification: false,
      });
      setFeedback({
        tone: 'info',
        text: 'Both social media accounts have been updated for UrPlug compliance review.',
      });
    }
  };

  const handleResubmitOnboarding = async () => {
    setResubmitting(true);
    setFeedback(null);
    try {
      const res = await resubmitVendorOnboardingApi(
        resubmitNote.trim() || 'Updated CAC and representative onboarding package for compliance review.'
      );
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error || 'Could not resubmit onboarding.' });
        return;
      }
      setResubmitNote('');
      setFeedback({
        tone: 'info',
        text: 'Resubmitted to the UrPlug Vendor Compliance Queue.',
      });
      await loadOnboardingStatus();
      if (onRefreshState) await onRefreshState();
    } finally {
      setResubmitting(false);
    }
  };

  const handleSaveRepBirthdayPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if ((repBirthDay && !repBirthMonth) || (!repBirthDay && repBirthMonth)) {
      setFeedback({ tone: 'error', text: 'Provide both birth day and birth month together.' });
      return;
    }
    setSavingRepBirthday(true);
    try {
      const res = await updateBirthdayPrefsApi({
        birthDay: repBirthDay ? Number(repBirthDay) : null,
        birthMonth: repBirthMonth ? Number(repBirthMonth) : null,
        birthdayOptIn: repBirthdayOptIn,
        marketingOptIn: repMarketingOptIn,
      });
      if (!res.ok) {
        setFeedback({ tone: 'error', text: res.error || 'Could not update birthday preferences.' });
        return;
      }
      setFeedback({
        tone: 'info',
        text: 'Representative birthday (Day & Month only) and alert preferences saved.',
      });
      await loadOnboardingStatus();
    } finally {
      setSavingRepBirthday(false);
    }
  };

  const vendorRec = onboarding?.vendor;
  const repRec = onboarding?.representative;
  const uploadedDocs = onboarding?.documents || [];
  const effectiveStatus = vendorRec?.verificationStatus || verificationState.status;
  const cacStatus = vendorRec?.cacStatus || 'not_submitted';
  const repNinStatus = repRec?.ninStatus || vendorRec?.repNinStatus || 'unverified';
  const repLivenessStatus = repRec?.livenessStatus || vendorRec?.repLivenessStatus || 'not_started';
  const repFaceMatchStatus =
    repRec?.faceMatchStatus || vendorRec?.repFaceMatchStatus || 'not_performed';
  const bankStatus = vendorRec?.bankVerificationStatus || 'unverified';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 space-y-6">
      {/* Header Summary Card */}
      <div className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#7E4EF2] flex items-center justify-center shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-[#211B2B]">
                  {vendorRec?.name || verificationState.businessName || 'Registered Business'} — CAC Onboarding
                </h1>
                {(vendorRec?.vendorNumber || verificationState.vendorNumber) && (
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#FAF9FC] border border-[#EAE6F0] text-[#7E4EF2]">
                    {vendorRec?.vendorNumber || verificationState.vendorNumber}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#716B7B] flex flex-wrap items-center gap-1.5 mt-0.5">
                <span>Registered Business Only</span>
                <span>· CAC: {vendorRec?.cacNumber || verificationState.cacNumber || 'Pending upload'}</span>
                {(vendorRec?.state || verificationState.state) && (
                  <span className="inline-flex items-center gap-1 text-[#211B2B] font-medium">
                    · <MapPin className="w-3 h-3 text-[#A981FF]" />
                    {vendorRec?.state || verificationState.state}
                  </span>
                )}
                {vendorRec?.resubmissionCount ? (
                  <span>· Resubmissions: {vendorRec.resubmissionCount}</span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOnboardingStatus()}
              disabled={loadingStatus}
              className="px-3 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-xs font-medium text-[#211B2B] inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#A981FF] ${loadingStatus ? 'animate-spin' : ''}`} />
              Sync Status
            </button>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs font-medium text-[#211B2B]">
              <Clock className="w-4 h-4 text-[#A981FF]" />
              {effectiveStatus}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <div className="font-semibold text-[#211B2B]">1. CAC Business Docs</div>
            <div className="text-[#4A4356] capitalize">{cacStatus.replace(/_/g, ' ')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <div className="font-semibold text-[#211B2B]">2. Rep NIN Check</div>
            <div className="text-[#4A4356] capitalize">
              {repNinStatus.replace(/_/g, ' ')} {repRec?.ninMasked && repRec.ninMasked !== 'Not submitted' ? `(${repRec.ninMasked})` : ''}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <div className="font-semibold text-[#211B2B]">3. Liveness &amp; Selfie</div>
            <div className="text-[#4A4356] capitalize">{repLivenessStatus.replace(/_/g, ' ')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-1">
            <div className="font-semibold text-[#211B2B]">4. NUBAN Payout Bank</div>
            <div className="text-[#4A4356] capitalize">{bankStatus.replace(/_/g, ' ')}</div>
          </div>
        </div>

        {vendorApplication && (
          <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[#211B2B]">
                  1-Page Vendor Application Status:{' '}
                  <span className="capitalize text-[#7E4EF2]">
                    {vendorApplication.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="text-[11px] text-[#716B7B] mt-0.5">
                  CAC Type: {vendorApplication.cacType} · Store: {vendorApplication.storeName} ·{' '}
                  {vendorApplication.city}, {vendorApplication.state} · Social links stored privately for admin review only
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white border border-[#EAE6F0] font-medium capitalize">
                {vendorApplication.status.replace(/_/g, ' ')}
              </span>
            </div>

            {vendorApplication.reviewNotes && (
              <div className="p-3 rounded-lg bg-white border border-[#D0BCFC] text-[#211B2B]">
                <strong>Review Note:</strong> {vendorApplication.reviewNotes}
              </div>
            )}

            {(vendorApplication.status === 'more_info_required' ||
              verificationState.status === 'Additional Information Required') && (
              <form onSubmit={handleSubmitMoreInfo} className="pt-2 border-t border-[#EAE6F0] space-y-2.5">
                <div className="font-semibold text-[#211B2B]">
                  Respond to Admin Request for More Information
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={moreInfoCacNumber}
                    onChange={(e) => setMoreInfoCacNumber(e.target.value)}
                    placeholder="Updated CAC number (if requested)"
                    className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white font-mono"
                  />
                  <input
                    type="url"
                    value={moreInfoWebsite}
                    onChange={(e) => setMoreInfoWebsite(e.target.value)}
                    placeholder="Updated business website URL (optional)"
                    className="px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  minLength={6}
                  value={moreInfoNote}
                  onChange={(e) => setMoreInfoNote(e.target.value)}
                  placeholder="Provide requested clarifications, CAC confirmation notes, or updated social verification context..."
                  className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-white"
                />
                <button
                  type="submit"
                  disabled={submittingMoreInfo}
                  className="px-4 py-2 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
                >
                  {submittingMoreInfo ? 'Submitting Response...' : 'Send Response & Resume Review'}
                </button>
              </form>
            )}
          </div>
        )}

        {(vendorRec?.lastVerificationNotes || vendorRec?.verificationReview?.notes) && (
          <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#D0BCFC] text-xs text-[#211B2B]">
            <strong>Compliance Reviewer Note:</strong>{' '}
            {vendorRec.lastVerificationNotes || vendorRec.verificationReview?.notes}
          </div>
        )}

        <div className="p-4 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030] flex items-start gap-2.5">
          <AlertOctagon className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Listing Creation Locked Until CAC Compliance Approval</div>
            <p className="mt-0.5">
              UrPlug only onboards registered Nigerian businesses with valid CAC documentation. Storefront listings are strictly blocked server-side until UrPlug Compliance approves your CAC submission, representative identity checks, and payout bank NUBAN.
            </p>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs font-medium ${
              feedback.tone === 'error'
                ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                : feedback.tone === 'warn'
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                : 'bg-[#F5F0FF] border-[#D0BCFC] text-[#211B2B]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Step 1: Registered Business CAC & Document Upload */}
      <form
        onSubmit={handleUploadKycDoc}
        className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-4 text-xs"
      >
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-[#A981FF]" />
            Step 1 · Registered Business CAC Number &amp; Compliance Documents
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Upload PDF, JPEG, PNG, or WebP files (max 10 MB). Stored privately for authorized compliance inspection only.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Registered Business Name</label>
            <input
              type="text"
              required
              value={businessNameInput}
              onChange={(e) => setBusinessNameInput(e.target.value)}
              placeholder="e.g. PrimeGadgets Lagos Ltd"
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            />
          </div>
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">CAC Registration Number</label>
            <input
              type="text"
              required
              value={cacNumberInput}
              onChange={(e) => setCacNumberInput(e.target.value)}
              placeholder="RC1234567, BN1234567, or IT123456"
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Document Category</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as VendorOnboardingDocDto['docType'])}
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            >
              {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Select File (PDF / Image)</label>
            <input
              type="file"
              accept=".pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => setSelectedDocFile(e.target.files?.[0] || null)}
              className="w-full px-3 py-1.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={uploadingDoc}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold"
        >
          <Upload className="w-4 h-4" />
          {uploadingDoc ? 'Uploading Document...' : 'Upload Compliance Document'}
        </button>

        {uploadedDocs.length > 0 && (
          <div className="pt-3 border-t border-[#EAE6F0] space-y-2">
            <div className="font-semibold text-[#211B2B]">Uploaded Compliance Files ({uploadedDocs.length})</div>
            {uploadedDocs.map((doc) => (
              <div
                key={doc.id}
                className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="font-medium text-[#211B2B]">
                    {DOC_TYPE_LABELS[doc.docType] || doc.docType}
                  </div>
                  <div className="text-[11px] text-[#716B7B]">
                    {doc.fileName} · {new Date(doc.createdAt).toLocaleString()}
                    {doc.reviewNotes ? ` · Note: ${doc.reviewNotes}` : ''}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-white border border-[#EAE6F0] text-[11px] font-medium capitalize">
                  {doc.reviewStatus.replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </form>

      {/* Step 2: Authorized Representative NIN & Live Liveness/Selfie */}
      <div className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-5 text-xs">
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
            Step 2 · Authorized Representative NIN &amp; Live Liveness Capture
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Plaintext NIN is never persisted—only a cryptographic HMAC digest and last 4 digits are stored. Face comparison status is reported honestly.
          </p>
        </div>

        <form onSubmit={handleSubmitRepNin} className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#211B2B]">Representative 11-Digit NIN Verification (Separate from Business CAC)</span>
            <span className="font-mono text-[#716B7B]">
              Status: {repNinStatus.replace(/_/g, ' ')} {repRec?.ninMasked ? `(${repRec.ninMasked})` : ''}
            </span>
          </div>
          {repRec?.ninVerifiedName && (
            <div className="p-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] font-medium">
              Verified Representative Name: <strong>{repRec.ninVerifiedName}</strong>
            </div>
          )}
          <div className="text-[11px] text-[#4A4356]">
            UrPlug verifies the individual representative separately from the business entity’s CAC certificate. Plaintext NIN is never saved or logged.
          </div>
          <label className="flex items-start gap-2 text-[11px] text-[#211B2B] cursor-pointer">
            <input
              type="checkbox"
              checked={repNinConsentChecked}
              onChange={(e) => setRepNinConsentChecked(e.target.checked)}
              className="mt-0.5 accent-[#A981FF]"
            />
            <span>
              I consent as the authorised business representative to verify my NIN under NDPA guidelines and review my verified name.
            </span>
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={11}
              required
              value={repNinInput}
              onChange={(e) => setRepNinInput(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter 11-digit NIN (never stored in plaintext)"
              className="flex-1 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white font-mono"
            />
            <button
              type="submit"
              disabled={submittingNin || repNinInput.length !== 11 || !repNinConsentChecked}
              className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold whitespace-nowrap"
            >
              {submittingNin ? 'Verifying...' : 'Verify Representative NIN'}
            </button>
          </div>
        </form>

        <div
          data-testid="rep-camera-only-liveness-box"
          className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[#211B2B]">
                Live Camera Facial Liveness Check (Camera-Only)
              </div>
              <div className="text-[11px] text-[#716B7B]">
                Liveness: <strong className="text-[#211B2B]">{repLivenessStatus.replace(/_/g, ' ')}</strong> · Provider:{' '}
                <strong className="text-[#211B2B]">
                  {verificationStatus?.providerReadiness?.liveness?.configured
                    ? verificationStatus.providerReadiness.liveness.provider
                    : 'Not configured'}
                </strong>{' '}
                · Biometric match:{' '}
                <strong className="text-[#211B2B]">
                  {repFaceMatchStatus === 'not_performed' ? 'Not performed' : repFaceMatchStatus.replace(/_/g, ' ')}
                </strong>
              </div>
            </div>
            {repRec?.profileAvatarFileId && (
              <span className="inline-flex items-center gap-1 text-[#238653] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Private Photo Stored
              </span>
            )}
          </div>

          <div className="p-3 rounded-lg bg-white border border-[#EAE6F0] text-[11px] text-[#211B2B]">
            <p className="font-medium">
              To help protect your account, we need to confirm that you are a real person. Please complete a quick live camera check.
            </p>
            <p className="text-[#716B7B] mt-1">
              {repSpoofDisclosure ||
                'Live device camera verification only. Photo gallery or file uploads are disabled and rejected.'}
            </p>
          </div>

          <label className="flex items-start gap-2 text-[11px] text-[#211B2B] cursor-pointer">
            <input
              type="checkbox"
              checked={repLivenessConsentChecked}
              onChange={(e) => setRepLivenessConsentChecked(e.target.checked)}
              className="mt-0.5 accent-[#A981FF]"
            />
            <span>
              I accept the{' '}
              <button
                type="button"
                onClick={() => void handleOpenBiometricNotice()}
                className="text-[#7E4EF2] font-semibold underline"
              >
                Biometric Verification Notice
              </button>{' '}
              and consent to a live camera facial liveness check.
            </span>
          </label>

          <label className="flex items-start gap-2 text-[11px] text-[#4A4356] cursor-pointer">
            <input
              type="checkbox"
              checked={repSaveAvatarChecked}
              onChange={(e) => setRepSaveAvatarChecked(e.target.checked)}
              className="mt-0.5 accent-[#A981FF]"
            />
            <span>Optional: Save live frame privately as representative avatar</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-[#EAE6F0] cursor-pointer">
              <input
                type="checkbox"
                checked={blinkChecked}
                onChange={(e) => setBlinkChecked(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>I blinked naturally facing the camera</span>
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
                className="w-full max-w-sm rounded-xl border border-[#EAE6F0] bg-black aspect-video object-cover"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submittingSelfie}
                  onClick={() => void handleCaptureFromCamera()}
                  className="px-4 py-2 rounded-xl bg-[#A981FF] text-white font-semibold"
                >
                  {submittingSelfie ? 'Verifying...' : 'Capture & Complete Live Liveness'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCancelLiveness()}
                  className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#716B7B]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {!cameraOpen && (
                <button
                  type="button"
                  disabled={!repLivenessConsentChecked}
                  onClick={() => void handleOpenCamera()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#211B2B] disabled:opacity-50 text-white font-semibold"
                >
                  <Camera className="w-4 h-4 text-[#D0BCFC]" />
                  Start Camera Verification
                </button>
              )}
              {repLivenessNonce && !cameraOpen && (
                <button
                  type="button"
                  onClick={() => void handleCancelLiveness()}
                  className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#716B7B] font-medium"
                >
                  Cancel
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowManualFallback((prev) => !prev)}
              className="text-[11px] font-medium text-[#7E4EF2] hover:underline"
            >
              Camera unavailable? Request manual review
            </button>
          </div>

          {showManualFallback && (
            <form onSubmit={handleRequestLivenessFallback} className="p-3 rounded-lg bg-white border border-[#EAE6F0] space-y-2">
              <textarea
                rows={2}
                required
                minLength={6}
                value={manualFallbackReason}
                onChange={(e) => setManualFallbackReason(e.target.value)}
                placeholder="Explain why a live camera check cannot be completed right now..."
                className="w-full px-3 py-2 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
              />
              <button
                type="submit"
                disabled={submittingFallback}
                className="px-3 py-1.5 rounded-lg bg-[#211B2B] text-white font-semibold"
              >
                {submittingFallback ? 'Submitting...' : 'Submit Manual Review Request'}
              </button>
            </form>
          )}
        </div>
      </div>

      {biometricModalOpen && (
        <div className="fixed inset-0 z-[70] bg-[#1B1724]/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] max-w-2xl w-full max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EAE6F0] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#211B2B]">
                  {biometricDoc?.title || 'Biometric Verification Notice'}
                </h3>
                <p className="text-[11px] text-[#716B7B]">
                  Version {biometricDoc?.version || 'Draft'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBiometricModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-[#EAE6F0] text-xs font-medium text-[#211B2B]"
              >
                Close
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              <LegalMarkdownViewer markdown={biometricDoc?.markdown || 'Loading notice...'} />
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Payout Bank NUBAN Verification */}
      <form
        onSubmit={handleVerifyBankNuban}
        className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-4 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#A981FF]" />
              Step 3 · Corporate Payout Bank NUBAN Verification
            </h2>
            <p className="text-[#716B7B] mt-0.5">
              Resolved via Bachs Nigerian NUBAN lookup so daily payouts only disburse to a verified business bank account.
            </p>
          </div>
          {vendorRec?.payoutBankAccount?.verified && (
            <span className="inline-flex items-center gap-1 text-[#238653] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {vendorRec.payoutBankAccount.accountName}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Nigerian Bank</label>
            <select
              value={selectedBankCode}
              onChange={(e) => setSelectedBankCode(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            >
              {bankDirectory.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">10-Digit NUBAN Account Number</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              required
              value={accountNumberInput}
              onChange={(e) => setAccountNumberInput(e.target.value.replace(/\D/g, ''))}
              placeholder="0123456789"
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={verifyingBank || accountNumberInput.length !== 10}
          className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold"
        >
          {verifyingBank ? 'Resolving NUBAN...' : 'Verify Payout Bank Account'}
        </button>
      </form>

      {/* Step 4: Social Presence & Compliance Resubmission */}
      <div className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-5 text-xs">
        <form onSubmit={(e) => void handleSaveSocials(e)} className="space-y-3">
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-[#A981FF]" />
            Step 4 · Social Media Verification &amp; Resubmission
          </h2>

          {verificationState.socialLinks && verificationState.socialLinks.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {verificationState.socialLinks.map((link) => {
                const safeHref = isSafePublicSocialHref(link.normalizedUrl) ? link.normalizedUrl : null;
                return safeHref ? (
                  <a
                    key={link.id}
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]"
                  >
                    <strong>{link.platform}:</strong> {link.handle || link.handleOrUrl}
                    <ExternalLink className="w-3 h-3 text-[#7E4EF2]" />
                  </a>
                ) : (
                  <span
                    key={link.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B]"
                  >
                    <strong>{link.platform}:</strong> {link.handle || link.handleOrUrl}
                  </span>
                );
              })}
            </div>
          )}

          <SocialAccountsFields
            idPrefix="pending-vendor-social"
            account1={socialAccount1}
            account2={socialAccount2}
            errors={socialFieldErrors}
            disabled={resubmitting}
            onChangeAccount1={(next) => {
              setSocialAccount1(next);
              if (socialFieldErrors.platform1 || socialFieldErrors.value1 || socialFieldErrors.platform2) {
                setSocialFieldErrors((prev) => ({
                  ...prev,
                  platform1: undefined,
                  value1: undefined,
                  platform2: undefined,
                }));
              }
            }}
            onChangeAccount2={(next) => {
              setSocialAccount2(next);
              if (socialFieldErrors.platform2 || socialFieldErrors.value2) {
                setSocialFieldErrors((prev) => ({
                  ...prev,
                  platform2: undefined,
                  value2: undefined,
                }));
              }
            }}
          />

          <button
            type="submit"
            disabled={resubmitting}
            className="px-4 py-2.5 rounded-xl border border-[#A981FF] bg-white hover:bg-[#FAF8F4] text-[#24212B] font-semibold disabled:opacity-50"
          >
            {resubmitting ? 'Saving...' : 'Save Social Media Verification Details'}
          </button>
        </form>

        <div className="pt-4 border-t border-[#EAE6F0] space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={resubmitNote}
              onChange={(e) => setResubmitNote(e.target.value)}
              placeholder="Optional note for UrPlug Compliance Reviewer..."
              className="flex-1 px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            />
            <button
              type="button"
              disabled={resubmitting}
              onClick={() => void handleResubmitOnboarding()}
              className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold whitespace-nowrap"
            >
              {resubmitting ? 'Submitting...' : 'Submit / Resubmit for Compliance Review'}
            </button>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={onOpenHowItWorks}
              className="text-xs font-medium text-[#A981FF] hover:underline flex items-center gap-1"
            >
              <ShieldCheck className="w-4 h-4" />
              Read UrPlug Vendor Compliance Policy
            </button>
            <span className="text-[11px] text-[#716B7B]">
              Approval is issued exclusively by authorized UrPlug Verification staff.
            </span>
          </div>
        </div>
      </div>

      {/* Representative Birthday & Alert Preferences (Day & Month Only) */}
      <form
        onSubmit={handleSaveRepBirthdayPrefs}
        className="bg-white rounded-2xl border border-[#EAE6F0] p-6 space-y-4 text-xs"
      >
        <div>
          <h2 className="text-sm font-semibold text-[#211B2B] flex items-center gap-2">
            <Cake className="w-4 h-4 text-[#A981FF]" />
            Representative Birthday &amp; Alert Preferences (Day &amp; Month Only)
          </h2>
          <p className="text-[#716B7B] mt-0.5">
            Optional and privacy-preserving — UrPlug never collects or stores your birth year. Manage birthday greetings separately from marketing updates.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Birth Day (1–31)</label>
            <select
              aria-label="Vendor representative birth day"
              value={repBirthDay}
              onChange={(e) => setRepBirthDay(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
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
            <label className="block font-medium text-[#211B2B] mb-1">Birth Month</label>
            <select
              aria-label="Vendor representative birth month"
              value={repBirthMonth}
              onChange={(e) => setRepBirthMonth(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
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
            checked={repBirthdayOptIn}
            onChange={(e) => setRepBirthdayOptIn(e.target.checked)}
            className="accent-[#A981FF]"
          />
          <span>Receive automated UrPlug vendor birthday greetings &amp; rewards</span>
        </label>

        <label className="flex items-center gap-2 text-[#4A4356] cursor-pointer">
          <input
            type="checkbox"
            checked={repMarketingOptIn}
            onChange={(e) => setRepMarketingOptIn(e.target.checked)}
            className="accent-[#A981FF]"
          />
          <span>Separate preference: Receive vendor growth campaigns &amp; marketplace newsletters</span>
        </label>

        <button
          type="submit"
          disabled={savingRepBirthday}
          className="px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-50 text-white font-semibold"
        >
          {savingRepBirthday ? 'Saving...' : 'Save Birthday & Alert Preferences'}
        </button>
      </form>
    </div>
  );
};

export default PendingSellerView;
