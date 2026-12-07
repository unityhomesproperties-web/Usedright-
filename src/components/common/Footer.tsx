import React, { useState } from 'react';
import { Logo } from './Logo';
import { TrustTileIcon } from './TrustGraphics';
import { ExplainerMediaModal } from './ExplainerMediaModal';

interface FooterProps {
  onNavigate: (view: string) => void;
  onOpenHowItWorks: () => void;
  onOpenBuyerProtection: () => void;
  onOpenInspectionEducationModal?: () => void;
  onOpenPolicyCentre?: (slug?: string) => void;
  hideTopTrustBanner?: boolean;
  showInnerSupportBar?: boolean;
}

export const Footer: React.FC<FooterProps> = ({
  onNavigate,
  onOpenHowItWorks,
  onOpenBuyerProtection,
  onOpenInspectionEducationModal,
  onOpenPolicyCentre,
  hideTopTrustBanner = false,
  showInnerSupportBar = false,
}) => {
  const [explainerKitOpen, setExplainerKitOpen] = useState(false);

  return (
    <footer className="bg-white text-[#211B2B] border-t border-[#EAE6F0] pt-8 pb-[calc(7.25rem+env(safe-area-inset-bottom))] md:pb-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Clean Single-Line Support Bar for Inner Screens */}
        {hideTopTrustBanner && showInnerSupportBar && (
          <div
            data-testid="footer-inner-support-bar"
            className="mb-8 px-4 py-3 rounded-2xl bg-[#FAF8F4] border border-[#EAE6F0] flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <span className="font-medium text-[#24212B]">
              UrPlug Buyer Protection &amp; Marketplace Rules
            </span>
            <div className="flex flex-wrap items-center gap-4">
              {onOpenPolicyCentre && (
                <button
                  type="button"
                  onClick={() => onOpenPolicyCentre('about-urplug')}
                  className="font-semibold text-[#5B37B7] hover:underline"
                >
                  Policies &amp; Guidelines
                </button>
              )}
              <button
                type="button"
                onClick={onOpenBuyerProtection}
                className="font-semibold text-[#5B37B7] hover:underline"
              >
                Help &amp; Support
              </button>
            </div>
          </div>
        )}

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
              <h4 className="text-xs sm:text-sm font-semibold text-[#211B2B]">Clear Red Disclosures</h4>
              <p className="text-xs text-[#716B7B] mt-1 leading-relaxed">
                Any known issue or repair is highlighted in clear red everyday English before you pay.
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

        {/* Links & Brand */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-8 pb-10 border-b border-[#EAE6F0]">
          <div className="md:col-span-2">
            <div className="mb-3">
              <Logo size="md" showTagline={false} />
            </div>
            <p className="text-xs sm:text-sm font-medium text-[#A981FF] mb-2">
              Know Exactly What You’re Buying.
            </p>
            <p className="text-xs text-[#716B7B] max-w-sm leading-relaxed mb-4">
              UrPlug is the trusted Nigerian technology marketplace connecting verified vendors and informed buyers with transparent product history, Delivery Verification Codes, and post-delivery inspection protection.
            </p>
            <div className="flex items-center gap-2 text-xs text-[#716B7B]">
              <span className="font-medium text-[#24212B]">Support:</span>
              <span>support@urplug.ng</span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#211B2B] uppercase tracking-wider mb-3">
              Categories
            </h4>
            <ul className="space-y-2 text-xs text-[#716B7B]">
              <li>
                <button type="button" onClick={() => onNavigate('phones')} className="hover:text-[#A981FF] transition-colors">
                  Phones
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('laptops')} className="hover:text-[#A981FF] transition-colors">
                  Laptops
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('tablets')} className="hover:text-[#A981FF] transition-colors">
                  Tablets &amp; Smartwatches
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('audio')} className="hover:text-[#A981FF] transition-colors">
                  Audio, Gaming &amp; Cameras
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('computer_accessories')} className="hover:text-[#A981FF] transition-colors">
                  Laptop &amp; Phone Accessories
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#211B2B] uppercase tracking-wider mb-3">
              Policies &amp; Protection
            </h4>
            <ul className="space-y-2 text-xs text-[#716B7B]">
              <li>
                <button type="button" onClick={onOpenHowItWorks} className="hover:text-[#A981FF] transition-colors">
                  How UrPlug Works
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenBuyerProtection} className="hover:text-[#A981FF] transition-colors">
                  Buyer Protection &amp; Fee Rules
                </button>
              </li>
              {onOpenPolicyCentre && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('about-urplug')}
                      className="hover:text-[#A981FF] font-medium text-[#211B2B] transition-colors"
                    >
                      Public Policy Centre (22 Policies)
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('customer-platform-service-fee-policy')}
                      className="hover:text-[#A981FF] transition-colors"
                    >
                      Service Fee &amp; Delivery Cap
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('vendor-agreement')}
                      className="hover:text-[#A981FF] transition-colors"
                    >
                      Vendor Agreement
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenPolicyCentre('delivery-and-dispatch-policy')}
                      className="hover:text-[#A981FF] transition-colors"
                    >
                      Delivery &amp; Inspection Policy
                    </button>
                  </li>
                </>
              )}
              {onOpenInspectionEducationModal && (
                <li>
                  <button type="button" onClick={onOpenInspectionEducationModal} className="hover:text-[#A981FF] transition-colors">
                    10-Point Inspection Guide
                  </button>
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => setExplainerKitOpen(true)}
                  data-testid="footer-explainer-kit-btn"
                  className="hover:text-[#A981FF] font-medium text-[#5B37B7] transition-colors"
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
                <button type="button" onClick={() => onNavigate('explore')} className="hover:text-[#A981FF] transition-colors">
                  Browse All Products
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('vendors')} className="hover:text-[#A981FF] transition-colors">
                  Verified Vendor Directory
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('messages')} className="hover:text-[#A981FF] transition-colors">
                  Transaction Messages
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('profile')} className="hover:text-[#A981FF] transition-colors">
                  Customer Dashboard
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('seller_dashboard')} className="hover:text-[#A981FF] transition-colors">
                  Vendor Portal
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#716B7B]">
          <p>© 2026 UrPlug Marketplace. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3">
            <button
              type="button"
              onClick={() => setExplainerKitOpen(true)}
              className="px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#FAF9FC] hover:bg-[#EFE7FF] text-[#30102F] text-[11px] font-medium transition-colors"
            >
              Watch &amp; Download Videos (.mp4 / .zip)
            </button>
            <p className="text-[11px] text-center sm:text-right">
              Up to 0.5% Service Fee • Up to 1.0% Vendor Platform Service Fee • Minimum 24-hour post-delivery assessment window
            </p>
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
