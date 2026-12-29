import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileText,
  Info,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  RotateCcw,
  ShieldCheck,
  Store,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { DemoRole, VendorSocialLink } from '../../types/marketplace';
import { Logo } from '../common/Logo';
import { PasswordInput } from '../common/PasswordInput';
import {
  SocialAccountFieldErrors,
  SocialAccountFormEntry,
  SocialAccountsFields,
} from '../common/SocialAccountsFields';
import { validateTwoDistinctSocialAccounts } from '../../utils/socialVerification';
import { CustomerAccount3DIcon, ProtectionShield3DIcon, VendorRegister3DIcon } from '../common/UrPlug3DIcons';
import { NIGERIA_ALL_STATES, NIGERIAN_COMMERCIAL_HUBS } from '../../utils/nigerianStates';
import { shouldShowDemoControls } from '../../utils/homeUiPolicy';
import { signInWithGooglePopup } from '../../lib/firebase';
import {
  AuthSessionResponse,
  demoPersonaLoginApi,
  fetchLegalDocumentApi,
  firebaseLoginApi,
  forgotPasswordApi,
  loginWithPasswordApi,
  registerAccountApi,
  resetPasswordApi,
  setAuthSessionToken,
} from '../../utils/apiClient';
import { LegalMarkdownViewer } from '../legal/LegalMarkdownViewer';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSessionEstablished?: (session: AuthSessionResponse) => void;
  onLoginSuccess?: (
    role: DemoRole,
    userEmail?: string,
    userName?: string,
    userState?: string
  ) => void;
  onVendorAgreementAccepted?: (payload: {
    vendorName: string;
    agreementVersion: string;
    declarationsAccepted: boolean[];
    finalConsentAccepted: boolean;
    state: string;
    socialLinks?: VendorSocialLink[];
    alternativeManualVerification?: boolean;
    alternativeManualReason?: string;
  }) => void;
  onOpenPolicyCentre?: (slug?: string) => void;
  onSelectRole?: (role: DemoRole) => void;
  initialMode?: 'login' | 'register';
  contextMessage?: string;
  onResetDemoData?: () => void;
}

const CAC_TYPES: Array<{ value: 'BN' | 'RC' | 'IT' | 'LP' | 'LLP' | 'OTHER'; label: string }> = [
  { value: 'BN', label: 'BN (Business Name)' },
  { value: 'RC', label: 'RC (Limited Liability / Private Company)' },
  { value: 'IT', label: 'IT (Incorporated Trustees)' },
  { value: 'LP', label: 'LP (Limited Partnership)' },
  { value: 'LLP', label: 'LLP (Limited Liability Partnership)' },
  { value: 'OTHER', label: 'OTHER (Corporate Identifier)' },
];

const DEMO_STAFF_PERSONAS: Array<{ email: string; label: string; scope: string }> = [
  { email: 'admin@usedright.demo', label: 'Super Admin', scope: 'Full access across all Admin Command Centre groups and approvals.' },
  { email: 'staff-vendor@usedright.demo', label: 'Vendor Verification Admin', scope: 'Reviews CAC portals, private social links, and vendor applications.' },
  { email: 'staff-identity@usedright.demo', label: 'Identity Verification Officer', scope: 'Audits identity checks and masked/restricted NIN reveals.' },
  { email: 'staff-legal@usedright.demo', label: 'Legal / Content Admin', scope: 'Drafts and publishes versioned legal notices and NDPA privacy requests.' },
  { email: 'staff-orders@usedright.demo', label: 'Operations', scope: 'Manages sub-order fulfillment, dispatch SLAs, and delivery overrides.' },
  { email: 'staff-finance@usedright.demo', label: 'Finance Analyst (Maker)', scope: 'Initiates settlement releases, refunds, and ledger reconciliations.' },
  { email: 'staff-finance-checker@usedright.demo', label: 'Finance Lead (Checker)', scope: 'Second-approver sign-off for payouts, refunds, and fee changes.' },
  { email: 'staff-support@usedright.demo', label: 'Customer Support', scope: 'Handles order disputes, warranty claims, and customer assistance (no NIN access).' },
  { email: 'staff-risk@usedright.demo', label: 'Risk & Fraud', scope: 'Investigates duplicate NIN alerts, flags, and audited case chats.' },
  { email: 'staff-auditor@usedright.demo', label: 'Read-Only Auditor', scope: 'Inspects immutable audit trails, ledger, and logs with zero mutations.' },
  { email: 'staff-tech@usedright.demo', label: 'Technical & Platform', scope: 'Monitors system health, jobs, webhooks, and platform policies.' },
];

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onAuthSessionEstablished,
  onLoginSuccess,
  onVendorAgreementAccepted,
  onOpenPolicyCentre: _onOpenPolicyCentre,
  onSelectRole,
  initialMode = 'login',
  contextMessage,
  onResetDemoData,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [registerType, setRegisterType] = useState<'customer' | 'vendor'>('customer');
  const [showDemoAccounts, setShowDemoAccounts] = useState(false);

  // Shared & Customer 1-page signup state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedState, setSelectedState] = useState('Lagos State');
  const [customerTermsAccepted, setCustomerTermsAccepted] = useState(false);

  // Vendor 1-page application state
  const [registeredBusinessName, setRegisteredBusinessName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [cacType, setCacType] = useState<'BN' | 'RC' | 'IT' | 'LP' | 'LLP' | 'OTHER'>('RC');
  const [cacNumber, setCacNumber] = useState('');
  const [businessCity, setBusinessCity] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [applicantFullName, setApplicantFullName] = useState('');
  const [applicantPosition, setApplicantPosition] = useState('Director / Authorised Representative');
  const [authorityConfirmed, setAuthorityConfirmed] = useState(false);
  const [socialAccount1, setSocialAccount1] = useState<SocialAccountFormEntry>({
    platform: 'Instagram',
    value: '',
  });
  const [socialAccount2, setSocialAccount2] = useState<SocialAccountFormEntry>({
    platform: 'Facebook',
    value: '',
  });
  const [socialFieldErrors, setSocialFieldErrors] = useState<SocialAccountFieldErrors>({});
  const [operatingModel, setOperatingModel] = useState<'available_for_delivery' | 'preorder_only' | 'hybrid'>('available_for_delivery');
  const [operatingCountry, setOperatingCountry] = useState('Nigeria');
  const [sourcingRegionsInput, setSourcingRegionsInput] = useState('');
  const [nigerianPartnerName, setNigerianPartnerName] = useState('');
  const [vendorAgreementAccepted, setVendorAgreementAccepted] = useState(false);
  const [returnPolicy30DayAccepted, setReturnPolicy30DayAccepted] = useState(false);
  const [additionalWarrantyMonths, setAdditionalWarrantyMonths] = useState<0 | 3 | 6 | 12>(3);
  const [warrantyCoverage, setWarrantyCoverage] = useState('Motherboard, battery health, display digitizer, and charging port');
  const [warrantyExclusions, setWarrantyExclusions] = useState('Physical drops, liquid immersion, and unauthorised third-party tampering');
  const [warrantyCommitmentConfirmed, setWarrantyCommitmentConfirmed] = useState(false);

  // Legal modal reader state
  const [legalPreviewModal, setLegalPreviewModal] = useState<{
    title: string;
    markdown: string;
    versionNumber?: string;
    isDraftPreview?: boolean;
  } | null>(null);
  const [loadingLegalSlug, setLoadingLegalSlug] = useState<string | null>(null);

  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState(false);
  const [authFeedback, setAuthFeedback] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [passwordResetView, setPasswordResetView] = useState<'none' | 'request' | 'confirm'>('none');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetInfoMessage, setResetInfoMessage] = useState<string | null>(null);

  const demoModeEnabled = shouldShowDemoControls({
    role: 'visitor',
    isDev: Boolean(import.meta.env.DEV),
    search: typeof window !== 'undefined' ? window.location.search : '',
  });

  useEffect(() => {
    setMode(initialMode);
    setInlineNotice(null);
    setResetInfoMessage(null);
    setIsSubmitting(false);
    if (isOpen && typeof window !== 'undefined') {
      const qsToken = new URLSearchParams(window.location.search).get('resetToken')?.trim();
      if (qsToken) {
        setMode('login');
        setResetTokenInput(qsToken);
        setPasswordResetView('confirm');
        return;
      }
    }
    setPasswordResetView('none');
  }, [initialMode, isOpen]);

  if (!isOpen) return null;

  const openLegalPreview = async (
    slug:
      | 'customer-terms-and-conditions'
      | 'vendor-terms-and-conditions'
      | 'privacy-notice'
      | 'biometric-verification-notice'
      | 'returns-and-refund-policy'
      | 'warranty-policy'
      | 'customised-devices-policy',
    fallbackTitle: string
  ) => {
    setLoadingLegalSlug(slug);
    try {
      const res = await fetchLegalDocumentApi(slug);
      if (res.ok && res.data?.activeVersion) {
        setLegalPreviewModal({
          title: res.data.document.title || fallbackTitle,
          markdown: res.data.activeVersion.markdownContent,
          versionNumber: res.data.activeVersion.versionNumber,
          isDraftPreview: res.data.isDraftPreview,
        });
      } else {
        setLegalPreviewModal({
          title: fallbackTitle,
          markdown: `# ${fallbackTitle}\n\nUnable to retrieve live legal document right now. Please try again in a moment.`,
        });
      }
    } finally {
      setLoadingLegalSlug(null);
    }
  };

  const mapServerRoleToDemoRole = (role: string): DemoRole => {
    if (role === 'admin') return 'admin';
    if (role === 'seller_approved') return 'seller_approved';
    if (role === 'seller_pending') return 'seller_pending';
    return 'buyer';
  };

  const applyServerSession = (session: AuthSessionResponse, feedbackLabel?: string) => {
    setAuthSessionToken(session.token);
    if (onAuthSessionEstablished) {
      onAuthSessionEstablished(session);
    }
    const mappedRole = mapServerRoleToDemoRole(session.user.role);
    if (onLoginSuccess) {
      onLoginSuccess(
        mappedRole,
        session.user.email,
        session.user.name,
        session.user.state
      );
    } else if (onSelectRole) {
      onSelectRole(mappedRole);
    }

    setAuthSuccess(true);
    setAuthFeedback(feedbackLabel || `Signed in as ${session.user.name}`);
    setTimeout(() => {
      setAuthSuccess(false);
      onClose();
    }, 350);
  };

  const handleGoogleSignIn = async () => {
    setInlineNotice(null);
    setIsSubmitting(true);
    try {
      const { idToken } = await signInWithGooglePopup();
      const res = await firebaseLoginApi(idToken);
      if (!res.ok || !res.data) {
        setInlineNotice(res.error || 'Could not verify Google account with UrPlug server.');
        return;
      }
      applyServerSession(res.data, `Welcome, ${res.data.user.name}`);
    } catch (err) {
      const msg = (err as Error)?.message || 'Google sign-in was cancelled or blocked.';
      setInlineNotice(
        msg.includes('popup-closed')
          ? 'Google sign-in popup was closed before completion.'
          : msg
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoEmail: string, demoName: string) => {
    setInlineNotice(null);
    setIsSubmitting(true);
    try {
      const res = await demoPersonaLoginApi(demoEmail);
      if (res.ok && res.data) {
        applyServerSession(res.data, `Signing in as ${demoName}...`);
        return;
      }
      setInlineNotice(res.error || 'Unable to sign into demo persona.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineNotice(null);
    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        const res = await loginWithPasswordApi({
          email: email.trim(),
          password,
        });
        if (!res.ok || !res.data) {
          setInlineNotice(res.error || 'Invalid email or password.');
          return;
        }
        applyServerSession(res.data, `Welcome back, ${res.data.user.name}`);
        return;
      }

      if (registerType === 'vendor') {
        const regBiz = registeredBusinessName.trim();
        const pubStore = storeName.trim() || regBiz;
        const cleanCac = cacNumber.trim().toUpperCase();
        const cleanApplicant = applicantFullName.trim();

        if (regBiz.length < 2) {
          setInlineNotice('Enter your Registered Business Name.');
          return;
        }
        if (cleanCac.length < 4) {
          setInlineNotice('Enter a valid CAC Registration Number (e.g. RC1234567 or BN1234567).');
          return;
        }
        if (businessCity.trim().length < 2) {
          setInlineNotice('Enter the business city.');
          return;
        }
        if (cleanApplicant.length < 2) {
          setInlineNotice('Enter the applicant full legal name.');
          return;
        }
        if (!phone.trim() || phone.trim().length < 7) {
          setInlineNotice('Enter a valid business phone number.');
          return;
        }
        if (password.length < 8) {
          setInlineNotice('Password must be at least 8 characters long.');
          return;
        }
        if (!authorityConfirmed) {
          setInlineNotice('Confirm you are authorised to apply on behalf of this business.');
          return;
        }

        const socialValidation = validateTwoDistinctSocialAccounts(socialAccount1, socialAccount2);
        if (!socialValidation.valid || !socialValidation.accounts) {
          setSocialFieldErrors(socialValidation.fieldErrors);
          setInlineNotice(
            socialValidation.formError ||
              'Please provide two active business social media accounts on two different platforms.'
          );
          return;
        }
        setSocialFieldErrors({});

        if (operatingCountry !== 'Nigeria' && sourcingRegionsInput.trim().length < 2) {
          setInlineNotice('Specify your sourcing regions (e.g. Shenzhen, Dubai, London) for overseas operations.');
          return;
        }
        if (!returnPolicy30DayAccepted) {
          setInlineNotice('Confirm acceptance of UrPlug’s mandatory 30-day return policy before submitting.');
          return;
        }
        if (!warrantyCommitmentConfirmed) {
          setInlineNotice('Confirm your store additional warranty commitment before submitting.');
          return;
        }
        if (!vendorAgreementAccepted) {
          setInlineNotice('Confirm accuracy, business authority, Vendor Terms and Conditions, and Privacy Notice before submitting.');
          return;
        }

        const formattedLinks = socialValidation.accounts;

        const regRes = await registerAccountApi({
          email: email.trim(),
          businessEmail: email.trim(),
          password,
          fullName: cleanApplicant,
          phone: phone.trim(),
          businessPhone: phone.trim(),
          state: selectedState,
          city: businessCity.trim(),
          accountType: 'vendor',
          registeredBusinessName: regBiz,
          businessName: pubStore,
          storeName: pubStore,
          cacType,
          cacNumber: cleanCac,
          websiteUrl: websiteUrl.trim() || undefined,
          applicantFullName: cleanApplicant,
          applicantPosition: applicantPosition.trim() || 'Authorised Representative',
          authorityConfirmed: true,
          businessType: 'registered_business',
          socialAccounts: formattedLinks.map((acc) => ({
            platform: acc.platform,
            value: acc.submittedValue,
            handle: acc.handle,
            url: acc.normalizedUrl,
          })),
          socialLinks: formattedLinks,
          agreementAccepted: true,
          returnPolicy30DayAccepted: true,
          additionalWarrantyMonths,
          warrantyCoverage: warrantyCoverage.trim(),
          warrantyExclusions: warrantyExclusions.trim(),
          warrantyCommitmentConfirmed: true,
          operatingModel,
          country: operatingCountry.trim() || 'Nigeria',
          sourcingRegions: sourcingRegionsInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          nigerianPartnerName: nigerianPartnerName.trim() || undefined,
        });

        if (!regRes.ok || !regRes.data) {
          setInlineNotice(regRes.error || 'Unable to submit vendor application.');
          return;
        }

        onVendorAgreementAccepted?.({
          vendorName: pubStore,
          agreementVersion: '2026.2',
          declarationsAccepted: [true],
          finalConsentAccepted: true,
          state: selectedState,
          socialLinks: formattedLinks as VendorSocialLink[],
        });

        applyServerSession(
          regRes.data,
          `Vendor application submitted for ${pubStore} (${selectedState}).`
        );
      } else {
        if (fullName.trim().length < 2) {
          setInlineNotice('Enter your full name.');
          return;
        }
        if (!phone.trim() || phone.trim().length < 7) {
          setInlineNotice('Enter a valid phone number.');
          return;
        }
        if (password.length < 8) {
          setInlineNotice('Password must be at least 8 characters long.');
          return;
        }
        if (!customerTermsAccepted) {
          setInlineNotice('Agree to UrPlug’s Customer Terms and Conditions and acknowledge the Privacy Notice.');
          return;
        }
        const cName = fullName.trim();
        const regRes = await registerAccountApi({
          email: email.trim(),
          password,
          fullName: cName,
          phone: phone.trim(),
          state: selectedState,
          preferredDeliveryState: selectedState,
          accountType: 'customer',
          termsAccepted: true,
        } as any);

        if (!regRes.ok || !regRes.data) {
          setInlineNotice(regRes.error || 'Unable to create customer account.');
          return;
        }

        applyServerSession(regRes.data, `Welcome to UrPlug, ${cName}!`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account sign in or registration"
      data-testid="auth-fullscreen-view"
      className="fixed inset-0 z-50 w-full min-h-dvh bg-[#FAF8F4] overflow-y-auto flex flex-col"
    >
      {/* Clean Top Brand Strip (No "Back to Marketplace" bar; bottom nav handles mobile navigation) */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#EAE6F0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-3 min-w-0 text-left focus:outline-none"
            aria-label="Go to UrPlug Home"
          >
            <Logo size="md" showTagline={false} />
            <span className="hidden sm:inline text-xs text-[#716B7B] border-l border-[#EAE6F0] pl-3">
              Know Exactly What You’re Buying
            </span>
          </button>
          <span className="text-[11px] font-medium text-[#4A4356] bg-[#F5F0FF] border border-[#D0BCFC] px-2.5 py-1 rounded-lg whitespace-nowrap">
            Buyer Protection Active
          </span>
        </div>
      </header>

      {/* Full-Viewport Auth Shell with bottom nav clearance */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[auto_1fr] gap-6 lg:gap-x-12 lg:gap-y-6 items-start">
          {/* Headline & Subtitle */}
          <div className="lg:col-span-5 lg:col-start-1 lg:row-start-1 space-y-2.5 pt-1">
            <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#7E4EF2]">
              <ProtectionShield3DIcon className="w-6 h-6 shrink-0" />
              UrPlug Marketplace
            </span>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#24212B] tracking-tight leading-tight">
              {mode === 'login'
                ? 'Welcome back to verified pre-owned tech'
                : 'Join Nigeria’s transparent tech marketplace'}
            </h1>
            <p className="text-sm text-[#4A4356] leading-relaxed">
              Know Exactly What You’re Buying across phones, laptops, starter packs, and custom builds.
            </p>
          </div>

          {/* Primary Auth Form Workspace (appears right below heading on mobile, right column on desktop) */}
          <div className="lg:col-span-7 lg:col-start-6 lg:row-start-1 lg:row-span-2 bg-white rounded-2xl border border-[#EAE6F0] p-4 sm:p-8 shadow-xs">
            {contextMessage && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B] flex items-start gap-2">
                <Info className="w-4 h-4 text-[#A981FF] shrink-0 mt-0.5" />
                <span>{contextMessage}</span>
              </div>
            )}

            {inlineNotice && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-xs text-[#C53030]">
                {inlineNotice}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#FAF9FC] rounded-xl border border-[#EAE6F0] mb-5 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setInlineNotice(null);
                }}
                className={`py-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all min-h-[44px] ${
                  mode === 'login'
                    ? 'bg-white text-[#A981FF] shadow-2xs font-semibold'
                    : 'text-[#716B7B] hover:text-[#211B2B]'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Log In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setInlineNotice(null);
                }}
                className={`py-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all min-h-[44px] ${
                  mode === 'register'
                    ? 'bg-white text-[#A981FF] shadow-2xs font-semibold'
                    : 'text-[#716B7B] hover:text-[#211B2B]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Create Account
              </button>
            </div>

            {authSuccess ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-[#F5F0FF] text-[#A981FF] border border-[#D0BCFC] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-semibold text-[#211B2B]">{authFeedback}</h3>
                <p className="text-xs text-[#716B7B]">Opening your authenticated workspace...</p>
              </div>
            ) : (
              <div>
            {mode === 'login' ? (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-xl border border-[#EAE6F0] bg-white hover:bg-[#FAF9FC] text-[#211B2B] text-sm font-medium transition-colors min-h-[44px] flex items-center justify-center gap-2.5"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  Continue with Google
                </button>

                <div className="relative flex items-center text-[11px] text-[#716B7B]">
                  <div className="flex-1 border-t border-[#EAE6F0]" />
                  <span className="px-2.5 bg-white">or sign in with email</span>
                  <div className="flex-1 border-t border-[#EAE6F0]" />
                </div>

                {passwordResetView === 'request' ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setInlineNotice(null);
                      setResetInfoMessage(null);
                      setIsSubmitting(true);
                      try {
                        const res = await forgotPasswordApi(email.trim());
                        if (!res.ok || !res.data) {
                          setInlineNotice(res.error || 'Unable to process password reset request.');
                          return;
                        }
                        setResetInfoMessage(res.data.message);
                        if (res.data.demoPreviewResetToken) {
                          setResetTokenInput(res.data.demoPreviewResetToken);
                          setResetInfoMessage(
                            `${res.data.message} Email delivery is not configured in this demo environment — use the preview token pre-filled below.`
                          );
                          setPasswordResetView('confirm');
                        }
                      } finally {
                        setIsSubmitting(false);
                      }
                    }}
                    className="space-y-3"
                    data-testid="forgot-password-form"
                  >
                    <p className="text-xs text-[#4A4356] leading-relaxed">
                      Enter the email address for your account to request a single-use password reset token.
                    </p>
                    {resetInfoMessage && (
                      <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B]">
                        {resetInfoMessage}
                      </div>
                    )}
                    <div>
                      <label htmlFor="reset-email" className="block text-xs font-medium text-[#211B2B] mb-1">
                        Email Address
                      </label>
                      <input
                        id="reset-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="your.email@example.com"
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-sm font-medium transition-colors min-h-[44px] disabled:opacity-60"
                    >
                      {isSubmitting ? 'Sending...' : 'Request Reset Link'}
                    </button>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordResetView('confirm');
                          setInlineNotice(null);
                        }}
                        className="text-[#5B37B7] hover:underline"
                      >
                        I have a reset token
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordResetView('none');
                          setInlineNotice(null);
                          setResetInfoMessage(null);
                        }}
                        className="text-[#716B7B] hover:text-[#211B2B]"
                      >
                        Back to Log In
                      </button>
                    </div>
                  </form>
                ) : passwordResetView === 'confirm' ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setInlineNotice(null);
                      setResetInfoMessage(null);
                      setIsSubmitting(true);
                      try {
                        const res = await resetPasswordApi({
                          token: resetTokenInput.trim(),
                          newPassword: resetNewPassword,
                        });
                        if (!res.ok || !res.data) {
                          setInlineNotice(res.error || 'Unable to reset password.');
                          return;
                        }
                        setResetInfoMessage(res.data.message);
                        setPassword('');
                        setResetNewPassword('');
                        setResetTokenInput('');
                        setPasswordResetView('none');
                      } finally {
                        setIsSubmitting(false);
                      }
                    }}
                    className="space-y-3"
                    data-testid="reset-password-form"
                  >
                    {resetInfoMessage && (
                      <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B]">
                        {resetInfoMessage}
                      </div>
                    )}
                    <div>
                      <label htmlFor="reset-token" className="block text-xs font-medium text-[#211B2B] mb-1">
                        Reset Token
                      </label>
                      <input
                        id="reset-token"
                        type="text"
                        required
                        value={resetTokenInput}
                        onChange={(e) => setResetTokenInput(e.target.value)}
                        placeholder="urpw_..."
                        className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reset-new-password" className="block text-xs font-medium text-[#211B2B] mb-1">
                        New Password
                      </label>
                      <PasswordInput
                        id="reset-new-password"
                        toggleTestId="toggle-reset-new-password"
                        required
                        minLength={8}
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        autoComplete="new-password"
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-sm font-medium transition-colors min-h-[44px] disabled:opacity-60"
                    >
                      {isSubmitting ? 'Updating...' : 'Update Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPasswordResetView('none');
                        setInlineNotice(null);
                      }}
                      className="w-full text-xs text-[#716B7B] hover:text-[#211B2B] py-1"
                    >
                      Back to Log In
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleFormSubmit} className="space-y-3">
                    {resetInfoMessage && (
                      <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-xs text-[#211B2B]">
                        {resetInfoMessage}
                      </div>
                    )}
                    <div>
                      <label htmlFor="auth-email" className="block text-xs font-medium text-[#211B2B] mb-1">
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#716B7B] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="auth-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="your.email@example.com"
                          className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="auth-password" className="block text-xs font-medium text-[#211B2B]">
                          Password
                        </label>
                        <button
                          type="button"
                          data-testid="forgot-password-link"
                          onClick={() => {
                            setPasswordResetView('request');
                            setInlineNotice(null);
                            setResetInfoMessage(null);
                          }}
                          className="text-[11px] font-medium text-[#5B37B7] hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <PasswordInput
                        id="auth-password"
                        toggleTestId="toggle-login-password"
                        leadingIcon={<Lock className="w-4 h-4" />}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete="current-password"
                        className="w-full py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-sm font-medium transition-colors min-h-[44px] disabled:opacity-60"
                    >
                      {isSubmitting ? 'Signing In...' : 'Log In to Account'}
                    </button>
                  </form>
                )}

                {demoModeEnabled && (
                  <div className="pt-4 border-t border-[#EAE6F0] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        data-testid="toggle-demo-accounts"
                        aria-expanded={showDemoAccounts}
                        onClick={() => setShowDemoAccounts((v) => !v)}
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#FAF8F4] hover:bg-[#F5F0FF] border border-[#EAE6F0] hover:border-[#A981FF] text-xs font-semibold text-[#24212B] transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#A981FF]" />
                        <span>
                          {showDemoAccounts
                            ? 'Hide Demo Environment Previews'
                            : 'Preview Demo Accounts (Customer, Vendor & Staff)'}
                        </span>
                      </button>
                      {showDemoAccounts && onResetDemoData && (
                        <button
                          type="button"
                          onClick={onResetDemoData}
                          className="text-xs text-[#716B7B] hover:text-[#D9534F] flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset Demo Data
                        </button>
                      )}
                    </div>

                    {showDemoAccounts && (
                      <div className="space-y-4 pt-1">
                        {/* Section 1: Customer & Vendor Previews */}
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold text-[#716B7B]">
                            Customer &amp; Vendor Previews
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                            <button
                              type="button"
                              data-testid="demo-login-customer"
                              disabled={isSubmitting}
                              onClick={() => handleDemoLogin('customer@usedright.demo', 'Ayodele Olayinka')}
                              className="p-3 rounded-xl bg-[#FAF8F4] hover:bg-[#F5F0FF] border border-[#EAE6F0] hover:border-[#A981FF] text-left transition-colors flex flex-col justify-between gap-1"
                            >
                              <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
                                <span>Demo Customer</span>
                              </div>
                              <p className="text-[11px] text-[#716B7B] leading-snug">
                                Orders, checkout &amp; 24h inspection.
                              </p>
                            </button>

                            <button
                              type="button"
                              data-testid="demo-login-vendor"
                              disabled={isSubmitting}
                              onClick={() => handleDemoLogin('vendor@usedright.demo', 'Prime Mobile Store')}
                              className="p-3 rounded-xl bg-[#FAF8F4] hover:bg-[#F5F0FF] border border-[#EAE6F0] hover:border-[#A981FF] text-left transition-colors flex flex-col justify-between gap-1"
                            >
                              <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                                <Store className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
                                <span>Approved Vendor</span>
                              </div>
                              <p className="text-[11px] text-[#716B7B] leading-snug">
                                Inventory, PIN handovers &amp; payouts.
                              </p>
                            </button>

                            <button
                              type="button"
                              data-testid="demo-login-pending-vendor"
                              disabled={isSubmitting}
                              onClick={() => handleDemoLogin('pending@usedright.demo', 'Nordic Tech Ltd')}
                              className="p-3 rounded-xl bg-[#FAF8F4] hover:bg-[#F5F0FF] border border-[#EAE6F0] hover:border-[#A981FF] text-left transition-colors flex flex-col justify-between gap-1"
                            >
                              <div className="font-semibold text-[#24212B] flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 text-[#716B7B] shrink-0" />
                                <span>Pending Vendor</span>
                              </div>
                              <p className="text-[11px] text-[#716B7B] leading-snug">
                                CAC &amp; identity verification onboarding.
                              </p>
                            </button>
                          </div>
                        </div>

                        {/* Section 1b: Multi-Category Fulfilment Demo Credentials (standard login required — no bypass) */}
                        <div
                          data-testid="demo-fulfilment-credentials-card"
                          className="rounded-xl border border-[#D0BCFC] bg-[#FAF8F4] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                            <span className="font-semibold text-[#30102F]">
                              Fulfilment Model Demo Accounts (Use Login Form Above)
                            </span>
                            <span className="text-[#574D66] font-mono text-[10px]">
                              Password: UrPlugDemo!2026
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                            {[
                              { label: 'Demo A · Ready-Stock', name: 'Lekki Ready Gadgets', email: 'ready.vendor@usedright.demo' },
                              { label: 'Demo B · Pre-order Only', name: 'GlobalSource Direct', email: 'preorder.vendor@usedright.demo' },
                              { label: 'Demo C · Hybrid', name: 'Kora Hybrid Tech Hub', email: 'hybrid.vendor@usedright.demo' },
                              { label: 'Demo Buyer', name: 'Chidi Demo Buyer', email: 'demo.buyer@usedright.demo' },
                            ].map((acct) => (
                              <div
                                key={acct.email}
                                className="rounded-lg bg-white border border-[#EAE6F0] px-2.5 py-1.5 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#24212B] truncate">{acct.label}</div>
                                  <div className="text-[10px] text-[#574D66] truncate">{acct.email}</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEmail(acct.email);
                                    setInlineNotice(`Email pre-filled for ${acct.name}. Enter your password above to sign in.`);
                                  }}
                                  className="shrink-0 text-[10px] font-semibold text-[#4C2DA1] hover:underline"
                                >
                                  Fill Email
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Section 2: Admin Workspaces */}
                        <div className="space-y-2 pt-1">
                          <div className="text-[11px] font-semibold text-[#716B7B] flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-[#A981FF]" />
                            <span>Admin Workspaces ({DEMO_STAFF_PERSONAS.length} Roles)</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {DEMO_STAFF_PERSONAS.map((staff, idx) => (
                              <button
                                key={staff.email}
                                type="button"
                                data-testid={`demo-login-staff-${idx}`}
                                disabled={isSubmitting}
                                onClick={() => handleDemoLogin(staff.email, staff.label)}
                                className="p-2.5 rounded-xl bg-[#FAF9FC] hover:bg-[#F5F0FF] border border-[#EAE6F0] hover:border-[#A981FF] text-left transition-colors space-y-0.5"
                              >
                                <div className="text-xs font-semibold text-[#24212B] truncate">{staff.label}</div>
                                <div className="text-[11px] text-[#716B7B] line-clamp-2 leading-snug">{staff.scope}</div>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setRegisterType('customer')}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 min-w-0 ${
                      registerType === 'customer'
                        ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#211B2B]'
                        : 'border-[#EAE6F0] bg-white text-[#716B7B] hover:border-[#D0BCFC]'
                    }`}
                  >
                    <CustomerAccount3DIcon className="w-9 h-9 shrink-0" />
                    <div className="font-semibold text-[#211B2B] leading-snug">Customer Account</div>
                    <div className="text-[11px] text-[#716B7B] leading-snug">Buy quality pre-owned tech</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegisterType('vendor')}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 min-w-0 ${
                      registerType === 'vendor'
                        ? 'border-2 border-[#A981FF] bg-[#F5F0FF] text-[#211B2B]'
                        : 'border-[#EAE6F0] bg-white text-[#716B7B] hover:border-[#D0BCFC]'
                    }`}
                  >
                    <VendorRegister3DIcon className="w-9 h-9 shrink-0" />
                    <div className="font-semibold text-[#211B2B] leading-snug">Register as Vendor</div>
                    <div className="text-[11px] text-[#716B7B] leading-snug">Sell pre-owned tech &amp; accessories</div>
                  </button>
                </div>

                <form onSubmit={handleFormSubmit} className="space-y-4">
                  {registerType === 'customer' ? (
                    <div className="space-y-3" data-testid="customer-1page-signup">
                      <div>
                        <label htmlFor="cust-fullname" className="block text-xs font-medium text-[#211B2B] mb-1">
                          Full Name
                        </label>
                        <input
                          id="cust-fullname"
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g. Ayodele Olayinka"
                          className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] focus:outline-none focus:border-[#A981FF]"
                        />
                      </div>
                      <div>
                        <label htmlFor="cust-email" className="block text-xs font-medium text-[#211B2B] mb-1">
                          Email Address
                        </label>
                        <input
                          id="cust-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="your.email@example.com"
                          className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] focus:outline-none focus:border-[#A981FF]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="cust-phone" className="block text-xs font-medium text-[#211B2B] mb-1">
                            Phone Number
                          </label>
                          <input
                            id="cust-phone"
                            type="tel"
                            required
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="+234 803 000 0000"
                            className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] focus:outline-none focus:border-[#A981FF]"
                          />
                        </div>
                        <div>
                          <label htmlFor="auth-customer-state" className="block text-xs font-medium text-[#211B2B] mb-1">
                            Preferred Delivery State
                          </label>
                          <select
                            id="auth-customer-state"
                            value={selectedState}
                            onChange={(e) => setSelectedState(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                          >
                            {NIGERIA_ALL_STATES.map((st) => (
                              <option key={st.value} value={st.value}>
                                {st.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="cust-password" className="block text-xs font-medium text-[#211B2B] mb-1">
                          Password
                        </label>
                        <PasswordInput
                          id="cust-password"
                          toggleTestId="toggle-customer-password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="At least 8 characters"
                          autoComplete="new-password"
                          className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60"
                        />
                      </div>

                      <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-2">
                        <label className="flex items-start gap-2.5 text-xs text-[#211B2B] cursor-pointer leading-relaxed">
                          <input
                            type="checkbox"
                            checked={customerTermsAccepted}
                            onChange={(e) => setCustomerTermsAccepted(e.target.checked)}
                            className="mt-0.5 rounded border-[#A981FF] accent-[#A981FF] shrink-0"
                          />
                          <span>
                            I agree to UrPlug’s{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('customer-terms-and-conditions', 'Customer Terms and Conditions')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'customer-terms-and-conditions' ? 'Loading...' : 'Customer Terms and Conditions'}
                            </button>
                            ,{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('returns-and-refund-policy', 'Returns & Refund Policy')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'returns-and-refund-policy' ? 'Loading...' : 'Returns & Refund Policy'}
                            </button>
                            ,{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('warranty-policy', 'Warranty Policy')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'warranty-policy' ? 'Loading...' : 'Warranty Policy'}
                            </button>
                            ,{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('customised-devices-policy', 'Customised Devices Policy')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'customised-devices-policy' ? 'Loading...' : 'Customised Devices Policy'}
                            </button>
                            , and acknowledge the{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('privacy-notice', 'UrPlug Privacy Notice')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'privacy-notice' ? 'Loading...' : 'Privacy Notice'}
                            </button>
                            .
                          </span>
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4" data-testid="vendor-1page-application">
                      <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] flex items-start gap-2">
                        <Building2 className="w-4 h-4 text-[#A981FF] shrink-0 mt-0.5" />
                        <span>
                          <strong className="font-semibold text-[#24212B]">1-Page Business Application:</strong>{' '}
                          UrPlug reviews every CAC number and private social profile manually before approving vendor listings.
                        </span>
                      </div>

                      {/* Business Information */}
                      <div className="space-y-3 p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-xs font-semibold text-[#211B2B]">Business Information</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="vend-reg-name" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Registered Business Name
                            </label>
                            <input
                              id="vend-reg-name"
                              type="text"
                              required
                              value={registeredBusinessName}
                              onChange={(e) => setRegisteredBusinessName(e.target.value)}
                              placeholder="e.g. Apex Precision Tech Ltd"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                          <div>
                            <label htmlFor="vend-store-name" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Public Store Name
                            </label>
                            <input
                              id="vend-store-name"
                              type="text"
                              required
                              value={storeName}
                              onChange={(e) => setStoreName(e.target.value)}
                              placeholder="e.g. Apex Mobile Hub"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label htmlFor="vend-cac-type" className="block text-xs font-medium text-[#211B2B] mb-1">
                              CAC Type
                            </label>
                            <select
                              id="vend-cac-type"
                              value={cacType}
                              onChange={(e) => setCacType(e.target.value as any)}
                              className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            >
                              {CAC_TYPES.map((ct) => (
                                <option key={ct.value} value={ct.value}>
                                  {ct.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label htmlFor="vend-cac-number" className="block text-xs font-medium text-[#211B2B] mb-1">
                              CAC Registration Number
                            </label>
                            <input
                              id="vend-cac-number"
                              type="text"
                              required
                              value={cacNumber}
                              onChange={(e) => setCacNumber(e.target.value)}
                              placeholder={`e.g. ${cacType === 'OTHER' ? 'REG-2026-01' : `${cacType}1928371`}`}
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white font-mono focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label htmlFor="vend-city" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Business City
                            </label>
                            <input
                              id="vend-city"
                              type="text"
                              required
                              value={businessCity}
                              onChange={(e) => setBusinessCity(e.target.value)}
                              placeholder="e.g. Ikeja"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                          <div>
                            <label htmlFor="auth-vendor-state" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Business State
                            </label>
                            <select
                              id="auth-vendor-state"
                              value={selectedState}
                              onChange={(e) => setSelectedState(e.target.value)}
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            >
                              {NIGERIAN_COMMERCIAL_HUBS.map((hub) => (
                                <option key={hub.value} value={hub.value}>
                                  {hub.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="vend-website" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Website (Optional)
                            </label>
                            <input
                              id="vend-website"
                              type="url"
                              value={websiteUrl}
                              onChange={(e) => setWebsiteUrl(e.target.value)}
                              placeholder="https://store.ng"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </div>

                        {/* Fulfilment Operating Model & Country */}
                        <div className="pt-2 border-t border-[#EAE6F0] space-y-3">
                          <div>
                            <label htmlFor="vend-operating-model" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Store Operating Model
                            </label>
                            <select
                              id="vend-operating-model"
                              data-testid="vendor-operating-model-select"
                              value={operatingModel}
                              onChange={(e) =>
                                setOperatingModel(e.target.value as 'available_for_delivery' | 'preorder_only' | 'hybrid')
                              }
                              className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            >
                              <option value="available_for_delivery">Ready for Delivery (In-stock local dispatch)</option>
                              <option value="preorder_only">Pre-order / Sourcing (Source on demand after order)</option>
                              <option value="hybrid">Both — Ready for Delivery &amp; Pre-order / Sourcing</option>
                            </select>
                            {operatingModel !== 'available_for_delivery' && (
                              <p className="text-[11px] text-[#5B37B7] mt-1">
                                Pre-order publishing remains locked until Admin verifies your CAC, sourcing profile, and private Instagram handles.
                              </p>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="vend-country" className="block text-xs font-medium text-[#211B2B] mb-1">
                                Country of Operation
                              </label>
                              <select
                                id="vend-country"
                                data-testid="vendor-country-select"
                                value={operatingCountry}
                                onChange={(e) => setOperatingCountry(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                              >
                                <option value="Nigeria">Nigeria</option>
                                <option value="China">China</option>
                                <option value="United Arab Emirates">United Arab Emirates (Dubai)</option>
                                <option value="United Kingdom">United Kingdom</option>
                                <option value="United States">United States</option>
                                <option value="Other">Other International Hub</option>
                              </select>
                            </div>
                            <div>
                              <label htmlFor="vend-sourcing-regions" className="block text-xs font-medium text-[#211B2B] mb-1">
                                Sourcing Regions {operatingCountry !== 'Nigeria' || operatingModel !== 'available_for_delivery' ? '(Comma-separated)' : '(Optional)'}
                              </label>
                              <input
                                id="vend-sourcing-regions"
                                type="text"
                                value={sourcingRegionsInput}
                                onChange={(e) => setSourcingRegionsInput(e.target.value)}
                                placeholder="e.g. Shenzhen, Dubai, London"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                              />
                            </div>
                          </div>

                          {operatingCountry !== 'Nigeria' && (
                            <div className="p-2.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-2">
                              <p className="text-[11px] text-[#92400E] leading-relaxed">
                                <strong>Overseas Sourcing Eligibility Policy:</strong> UrPlug’s current programme eligibility policy requires eligible Nigerian CAC registration details (legal entity, responsible person, and any authorised Nigerian representative relationship). Cross-border entity arrangements are subject to manual legal review before approval.
                              </p>
                              <div>
                                <label htmlFor="vend-ng-partner" className="block text-[11px] font-medium text-[#211B2B] mb-1">
                                  Nigerian Registered Partner / Authorised Representative Name (Where Applicable)
                                </label>
                                <input
                                  id="vend-ng-partner"
                                  type="text"
                                  value={nigerianPartnerName}
                                  onChange={(e) => setNigerianPartnerName(e.target.value)}
                                  placeholder="e.g. Lagos Clearing & Distribution Partner Ltd"
                                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Applicant Information */}
                      <div className="space-y-3 p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-xs font-semibold text-[#211B2B]">Applicant Information</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="vend-app-name" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Full Legal Name
                            </label>
                            <input
                              id="vend-app-name"
                              type="text"
                              required
                              value={applicantFullName}
                              onChange={(e) => setApplicantFullName(e.target.value)}
                              placeholder="Authorised person full name"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                          <div>
                            <label htmlFor="vend-app-pos" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Position / Relationship
                            </label>
                            <input
                              id="vend-app-pos"
                              type="text"
                              required
                              value={applicantPosition}
                              onChange={(e) => setApplicantPosition(e.target.value)}
                              placeholder="Director, Founder, Manager"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="vend-email" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Business Email
                            </label>
                            <input
                              id="vend-email"
                              type="email"
                              required
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="sales@yourcompany.ng"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                          <div>
                            <label htmlFor="vend-phone" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Business Phone
                            </label>
                            <input
                              id="vend-phone"
                              type="tel"
                              required
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              placeholder="+234 802 000 0000"
                              className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </div>
                        <div>
                          <label htmlFor="vend-password" className="block text-xs font-medium text-[#211B2B] mb-1">
                            Password
                          </label>
                          <PasswordInput
                            id="vend-password"
                            toggleTestId="toggle-vendor-password"
                            required
                            minLength={8}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="At least 8 characters"
                            autoComplete="new-password"
                            className="w-full px-3 py-2 text-sm rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60"
                          />
                        </div>
                        <label className="flex items-start gap-2 text-[11px] text-[#211B2B] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={authorityConfirmed}
                            onChange={(e) => setAuthorityConfirmed(e.target.checked)}
                            className="mt-0.5 accent-[#A981FF] shrink-0"
                          />
                          <span>
                            I confirm I am authorised by the registered business above to submit this application and manage its UrPlug store.
                          </span>
                        </label>
                      </div>

                      {/* Mandatory Two-Platform Social Media Verification */}
                      <SocialAccountsFields
                        idPrefix="vendor-social"
                        account1={socialAccount1}
                        account2={socialAccount2}
                        errors={socialFieldErrors}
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

                      {/* Mandatory 30-Day Return & Store Additional Warranty */}
                      <div className="space-y-3 p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                        <div className="text-xs font-semibold text-[#211B2B]">
                          Mandatory 30-Day Returns &amp; Store Warranty Terms
                        </div>
                        <label className="flex items-start gap-2 text-[11px] text-[#211B2B] cursor-pointer leading-relaxed">
                          <input
                            type="checkbox"
                            checked={returnPolicy30DayAccepted}
                            onChange={(e) => setReturnPolicy30DayAccepted(e.target.checked)}
                            className="mt-0.5 accent-[#A981FF] shrink-0"
                          />
                          <span>
                            I confirm our store accepts UrPlug’s mandatory 30-day return policy (vendor pays 100% return delivery for vendor-fault cases; 50% vendor goodwill share on non-fault goodwill returns).
                          </span>
                        </label>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="vend-warranty-months" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Additional Vendor Warranty
                            </label>
                            <select
                              id="vend-warranty-months"
                              value={additionalWarrantyMonths}
                              onChange={(e) =>
                                setAdditionalWarrantyMonths(Number(e.target.value) as 0 | 3 | 6 | 12)
                              }
                              className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            >
                              <option value={0}>0 months (30-day mandatory return only)</option>
                              <option value={3}>3 months additional vendor warranty</option>
                              <option value={6}>6 months additional vendor warranty</option>
                              <option value={12}>12 months additional vendor warranty</option>
                            </select>
                          </div>
                          <div>
                            <label htmlFor="vend-warranty-coverage" className="block text-xs font-medium text-[#211B2B] mb-1">
                              Warranty Coverage Summary
                            </label>
                            <input
                              id="vend-warranty-coverage"
                              type="text"
                              value={warrantyCoverage}
                              onChange={(e) => setWarrantyCoverage(e.target.value)}
                              placeholder="Covered hardware & diagnostics"
                              className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="vend-warranty-exclusions" className="block text-xs font-medium text-[#211B2B] mb-1">
                            Warranty Exclusions
                          </label>
                          <input
                            id="vend-warranty-exclusions"
                            type="text"
                            value={warrantyExclusions}
                            onChange={(e) => setWarrantyExclusions(e.target.value)}
                            placeholder="Physical damage, liquid immersion, tampering"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#EAE6F0] bg-white focus:outline-none focus:border-[#A981FF]"
                          />
                        </div>

                        <label className="flex items-start gap-2 text-[11px] text-[#211B2B] cursor-pointer leading-relaxed">
                          <input
                            type="checkbox"
                            checked={warrantyCommitmentConfirmed}
                            onChange={(e) => setWarrantyCommitmentConfirmed(e.target.checked)}
                            className="mt-0.5 accent-[#A981FF] shrink-0"
                          />
                          <span>
                            I confirm these warranty commitments are accurate and will appear on our public storefront and order receipts.
                          </span>
                        </label>
                      </div>

                      {/* 1 Combined Vendor Agreement Checkbox */}
                      <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
                        <label className="flex items-start gap-2.5 text-xs text-[#211B2B] cursor-pointer leading-relaxed">
                          <input
                            type="checkbox"
                            checked={vendorAgreementAccepted}
                            onChange={(e) => setVendorAgreementAccepted(e.target.checked)}
                            className="mt-0.5 rounded border-[#A981FF] accent-[#A981FF] shrink-0"
                          />
                          <span>
                            I confirm that the information provided is accurate, I am authorised to represent this business, and I have read and agree to UrPlug’s{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('vendor-terms-and-conditions', 'Vendor Terms and Conditions')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'vendor-terms-and-conditions' ? 'Loading...' : 'Vendor Terms and Conditions'}
                            </button>
                            ,{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('returns-and-refund-policy', 'Returns & Refund Policy')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              Returns &amp; Refund Policy
                            </button>
                            ,{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('warranty-policy', 'Warranty Policy')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              Warranty Policy
                            </button>
                            ,{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('customised-devices-policy', 'Customised Devices Policy')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              Customised Devices Policy
                            </button>
                            , and acknowledge the{' '}
                            <button
                              type="button"
                              onClick={() => void openLegalPreview('privacy-notice', 'UrPlug Privacy Notice')}
                              className="font-semibold text-[#5B37B7] underline hover:text-[#A981FF]"
                            >
                              {loadingLegalSlug === 'privacy-notice' ? 'Loading...' : 'Privacy Notice'}
                            </button>
                            .
                          </span>
                        </label>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      isSubmitting ||
                      (registerType === 'customer' && !customerTermsAccepted) ||
                      (registerType === 'vendor' &&
                        (!vendorAgreementAccepted ||
                          !authorityConfirmed ||
                          !returnPolicy30DayAccepted ||
                          !warrantyCommitmentConfirmed))
                    }
                    className="w-full py-2.5 px-4 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] disabled:bg-[#D0BCFC] disabled:text-[#30102F] disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors min-h-[44px]"
                  >
                    {isSubmitting
                      ? 'Submitting...'
                      : registerType === 'customer'
                      ? 'Create Account'
                      : 'Submit Application'}
                  </button>
                </form>
              </div>
            )}
              </div>
            )}
          </div>

          {/* Clean, Unboxed URPLUG Value Highlights */}
          <div className="lg:col-span-5 lg:col-start-1 lg:row-start-2 divide-y divide-[#EAE6F0] border-t border-[#EAE6F0] pt-2">
            {[
              {
                title: 'Order Tracking & 6-Digit Delivery PIN',
                desc: 'Live updates from dispatch through physical handover PIN verification.',
              },
              {
                title: '24-Hour Post-Delivery Inspection',
                desc: 'Test battery, display, and disclosed condition before payout release.',
              },
              {
                title: '30-Day Return Policy & Saved Devices',
                desc: 'Return eligible items across CAC-verified stores and sync favourites.',
              },
              {
                title: 'Transparent Grade & Body Disclosures',
                desc: 'Every phone clearly lists grade, custom finishes, or replaced body parts.',
              },
            ].map((point) => (
              <div key={point.title} className="py-3 flex items-start gap-3">
                <span className="mt-0.5 w-6 h-6 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#7E4EF2]" />
                </span>
                <div className="space-y-0.5">
                  <div className="text-xs sm:text-[13px] font-semibold text-[#24212B]">
                    {point.title}
                  </div>
                  <p className="text-xs text-[#716B7B] leading-relaxed">{point.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      {/* Live Legal Document Modal Preview */}
      {legalPreviewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={legalPreviewModal.title}
          className="fixed inset-0 z-[60] bg-[#24212B]/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-[#EAE6F0] max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-[#EAE6F0] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[#A981FF] shrink-0" />
                <h2 className="text-sm font-semibold text-[#211B2B] truncate">
                  {legalPreviewModal.title}
                </h2>
                {legalPreviewModal.versionNumber && (
                  <span className="text-[11px] font-mono text-[#716B7B]">
                    {legalPreviewModal.versionNumber}
                    {legalPreviewModal.isDraftPreview ? ' (Draft)' : ''}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLegalPreviewModal(null)}
                className="p-1.5 rounded-lg border border-[#EAE6F0] text-[#716B7B] hover:text-[#211B2B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1 bg-[#FAF8F4]">
              <LegalMarkdownViewer markdown={legalPreviewModal.markdown} />
            </div>
            <div className="px-5 py-3 border-t border-[#EAE6F0] flex justify-end">
              <button
                type="button"
                onClick={() => setLegalPreviewModal(null)}
                className="px-4 py-2 rounded-xl bg-[#24212B] text-white text-xs font-semibold"
              >
                Close Document
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthModal;
