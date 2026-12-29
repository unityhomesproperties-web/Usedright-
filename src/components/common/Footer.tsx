import React, { useState } from 'react';
import { Phone, Mail, AtSign } from 'lucide-react';
import { Logo } from './Logo';
import { TrustTileIcon } from './TrustGraphics';
import { ExplainerMediaModal } from './ExplainerMediaModal';
import type { BrandConfigDto } from '../../types/marketplace';

interface FooterProps {
  onNavigate: (view: string) => void;
  onOpenHowItWorks: () => void;
  onOpenBuyerProtection: () => void;
  onOpenInspectionEducationModal?: () => void;
  onOpenPolicyCentre?: (slug?: string) => void;
  hideTopTrustBanner?: boolean;
  brandConfig?: BrandConfigDto;
}

export const Footer: React.FC<FooterProps> = ({
  onNavigate,
  onOpenHowItWorks,
  onOpenBuyerProtection,
  onOpenInspectionEducationModal,
  onOpenPolicyCentre,
  hideTopTrustBanner = false,
  brandConfig,
}) => {
  const [explainerKitOpen, setExplainerKitOpen] = useState(false);

  const supportEmail = brandConfig?.supportEmail || 'Support@urplug.app';
  const contactPhone = brandConfig?.contactPhone || '0704 556 3622';
  const phoneHref = `tel:${contactPhone.replace(/\s+/g, '')}`;
  const tagline = brandConfig?.tagline || 'Know Exactly What You’re Buying.';
  const socialHandle = brandConfig?.socialHandle || '@urplugapp';
  const legalEntity = brandConfig?.legalEntityName || 'UrPlug Tech Ltd.';
  const attribution = brandConfig?.attribution || `Powered by ${legalEntity}`;

  const socialUrls = [
    { label: 'Instagram', url: brandConfig?.socialLinks?.instagram },
    { label: 'X', url: brandConfig?.socialLinks?.x },
    { label: 'TikTok', url: brandConfig?.socialLinks?.tiktok },
    { label: 'Facebook', url: brandConfig?.socialLinks?.facebook },
    { label: 'LinkedIn', url: brandConfig?.socialLinks?.linkedin },
  ].filter((item) => Boolean(item.url && /^https?:\/\//i.test(item.url)));

  return (
    <footer className="bg-white text-[#211B2B] border-t border-[#EAE6F0] pt-8 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Trust Banner */}
        {!hideTopTrustBanner && (
          <div className="mb-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] shadow-[0_1px_2px_rgba(33,27,43,0.03)] flex items-start gap-3.5">
              <TrustTileIcon variant="provenance" />
              <div>
                <h4 className="text-xs sm:text-sm font-semibold text-[#211B2B]">Origin &amp; Batch Records</h4>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Declared origin and batch documentation shown clearly per listing when reviewed.
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] shadow-[0_1px_2px_rgba(33,27,43,0.03)] flex items-start gap-3.5">
              <TrustTileIcon variant="disclosure" />
              <div>
                <h4 className="text-xs sm:text-sm font-semibold text-[#211B2B]">Clear Condition Disclosures</h4>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Known hardware limits, battery health, and repair history reported in clear everyday English.
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] shadow-[0_1px_2px_rgba(33,27,43,0.03)] flex items-start gap-3.5">
              <TrustTileIcon variant="vendor" />
              <div>
                <h4 className="text-xs sm:text-sm font-semibold text-[#211B2B]">Vetted Vendors</h4>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Business documents and identity checked before vendors are approved to sell.
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF9FC] border border-[#EAE6F0] shadow-[0_1px_2px_rgba(33,27,43,0.03)] flex items-start gap-3.5">
              <TrustTileIcon variant="escrow" />
              <div>
                <h4 className="text-xs sm:text-sm font-semibold text-[#211B2B]">24-Hour Post-Delivery Inspection</h4>
                <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                  Minimum 24-hour check window starting only after verified physical delivery or pickup.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Links & Authoritative Brand Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 pb-10 border-b border-[#EAE6F0]">
          <div className="sm:col-span-2">
            <div className="mb-3">
              <Logo size="md" showTagline={false} />
            </div>
            <p className="text-xs sm:text-sm font-semibold text-[#5B37B7] mb-2">
              {tagline}
            </p>
            <p className="text-xs text-[#716B7B] max-w-sm leading-relaxed mb-4">
              UrPlug connects buyers with verified Nigerian vendors offering pre-owned technology with transparent condition disclosures, Delivery Verification Codes, and a 24-hour post-delivery inspection window.
            </p>
            <div className="space-y-1.5 text-xs text-[#4A4356]">
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
                <a
                  href={`mailto:${supportEmail}`}
                  className="hover:text-[#5B37B7] font-medium transition-colors"
                >
                  {supportEmail}
                </a>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
                <a
                  href={phoneHref}
                  className="hover:text-[#5B37B7] font-medium transition-colors"
                >
                  {contactPhone}
                </a>
              </div>
              <div className="flex items-center gap-2">
                <AtSign className="w-3.5 h-3.5 text-[#A981FF] shrink-0" />
                <span className="font-medium text-[#4A4356]" data-testid="footer-social-handle">
                  {socialHandle}
                </span>
              </div>
              {socialUrls.length > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  {socialUrls.map((s) => (
                    <a
                      key={s.label}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-medium text-[#5B37B7] hover:underline"
                    >
                      {s.label} ({socialHandle})
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#211B2B] uppercase tracking-wider mb-3">
              Shop
            </h4>
            <ul className="space-y-2 text-xs text-[#716B7B]">
              <li>
                <button type="button" onClick={() => onNavigate('phones')} className="hover:text-[#5B37B7] transition-colors">
                  Phones
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('laptops')} className="hover:text-[#5B37B7] transition-colors">
                  Laptops
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('tablets')} className="hover:text-[#5B37B7] transition-colors">
                  Tablets &amp; Smartwatches
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('audio')} className="hover:text-[#5B37B7] transition-colors">
                  Audio, Gaming &amp; Cameras
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('accessories')} className="hover:text-[#5B37B7] transition-colors">
                  Accessories
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#211B2B] uppercase tracking-wider mb-3">
              Help &amp; Policies
            </h4>
            <ul className="space-y-2 text-xs text-[#716B7B]">
              <li>
                <button type="button" onClick={onOpenHowItWorks} className="hover:text-[#5B37B7] transition-colors">
                  How UrPlug Works
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenBuyerProtection} className="hover:text-[#5B37B7] transition-colors">
                  Buyer Protection
                </button>
              </li>
              {onOpenPolicyCentre && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('about-urplug')}
                      className="hover:text-[#5B37B7] font-medium text-[#211B2B] transition-colors"
                    >
                      Policy Centre
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('vendor-agreement')}
                      className="hover:text-[#5B37B7] transition-colors"
                    >
                      Vendor Agreement
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('returns-and-refunds-policy')}
                      className="hover:text-[#5B37B7] transition-colors"
                    >
                      Returns &amp; Refunds
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('privacy-policy')}
                      className="hover:text-[#5B37B7] transition-colors"
                    >
                      Privacy Policy
                    </button>
                  </li>
                </>
              )}
              {onOpenInspectionEducationModal && (
                <li>
                  <button type="button" onClick={onOpenInspectionEducationModal} className="hover:text-[#5B37B7] transition-colors">
                    10-Point Inspection Guide
                  </button>
                </li>
              )}
              <li>
                <a
                  href="/resources"
                  data-testid="footer-guides-insights-link"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('resources');
                  }}
                  className="hover:text-[#5B37B7] transition-colors"
                >
                  Guides &amp; Insights
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setExplainerKitOpen(true)}
                  data-testid="footer-explainer-kit-btn"
                  className="hover:text-[#5B37B7] font-medium text-[#5B37B7] transition-colors"
                >
                  Video Production Kit (.mp4 / .zip)
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#211B2B] uppercase tracking-wider mb-3">
              Account
            </h4>
            <ul className="space-y-2 text-xs text-[#716B7B]">
              <li>
                <button type="button" onClick={() => onNavigate('explore')} className="hover:text-[#5B37B7] transition-colors">
                  Browse All Products
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('vendors')} className="hover:text-[#5B37B7] transition-colors">
                  Verified Vendor Directory
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('messages')} className="hover:text-[#5B37B7] transition-colors">
                  Transaction Messages
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('profile')} className="hover:text-[#5B37B7] transition-colors">
                  Customer Dashboard
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('seller_dashboard')} className="hover:text-[#5B37B7] transition-colors">
                  Vendor Portal
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#716B7B]">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-center sm:text-left">
            <span>© 2026 {legalEntity} All rights reserved.</span>
            <span className="text-[#D0BCFC]">•</span>
            <span className="font-medium text-[#4A4356]">{attribution}</span>
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3">
            <button
              type="button"
              onClick={() => setExplainerKitOpen(true)}
              className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#FAF9FC] hover:bg-[#EFE7FF] text-[#30102F] text-[11px] font-medium transition-colors"
            >
              Watch &amp; Download Videos (.mp4 / .zip)
            </button>
          </div>
        </div>
      </div>

      <ExplainerMediaModal
        isOpen={explainerKitOpen}
        onClose={() => setExplainerKitOpen(false)}
      />
    </footer>
  );
};

export default Footer;
