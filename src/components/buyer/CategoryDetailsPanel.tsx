import React from 'react';
import {
  Gamepad2,
  Camera,
  Monitor,
  Smartphone,
  AlertTriangle,
  Globe,
  ShieldCheck,
  Info,
  Clock,
} from 'lucide-react';
import {
  formatCameraKitLabel,
  formatGameFormatBadge,
  formatShutterCountBadge,
  type ConsoleGameEntry,
  type ReplacedComponentEntry,
} from '../../utils/categorySchemas';
import {
  PREORDER_SOURCING_STATUS_LABELS,
  type PreorderListingMeta,
} from '../../utils/preorderEngine';

interface CategoryDetailsPanelProps {
  category: string;
  availabilityType?: string;
  conditionType?: string;
  categoryAttributes?: Record<string, unknown> | null;
  preorderMeta?: Partial<PreorderListingMeta> | null;
  onOpenInspectionGuide?: (categoryId: string) => void;
  onOpenPreorderPolicy?: () => void;
}

export const CategoryDetailsPanel: React.FC<CategoryDetailsPanelProps> = ({
  category,
  availabilityType = 'ready_stock',
  conditionType,
  categoryAttributes,
  preorderMeta,
  onOpenInspectionGuide,
  onOpenPreorderPolicy,
}) => {
  const cat = String(category || '').toLowerCase();
  const attrs = categoryAttributes && typeof categoryAttributes === 'object' ? categoryAttributes : {};
  const isPreorder = availabilityType === 'preorder';

  const hasGamingDetails = cat === 'gaming' && Object.keys(attrs).length > 0;
  const hasCameraDetails = cat === 'cameras' && Object.keys(attrs).length > 0;
  const hasMonitorDetails = cat === 'monitors' && Object.keys(attrs).length > 0;
  const hasPhoneDetails = cat === 'phones' && Object.keys(attrs).length > 0;

  if (!isPreorder && !hasGamingDetails && !hasCameraDetails && !hasMonitorDetails && !hasPhoneDetails && !conditionType) {
    return null;
  }

  return (
    <div className="space-y-4">
      {isPreorder && (
        <div className="rounded-2xl border border-[#A981FF]/50 bg-[#F5F0FF]/70 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#24212B]">
              <Globe className="w-4 h-4 text-[#5E3AB8]" />
              <span>Preorder Sourcing Item</span>
              <span className="text-[11px] font-semibold text-[#5E3AB8]">
                · {preorderMeta?.sourcingCountry || 'International'}
              </span>
            </div>
            {onOpenPreorderPolicy && (
              <button
                type="button"
                onClick={onOpenPreorderPolicy}
                className="text-xs font-semibold text-[#5E3AB8] hover:underline cursor-pointer"
              >
                Read Preorder Policy →
              </button>
            )}
          </div>
          {preorderMeta?.sourcingStatus && (
            <p className="text-xs text-[#24212B]">
              <strong>Current status:</strong>{' '}
              {PREORDER_SOURCING_STATUS_LABELS[preorderMeta.sourcingStatus] || preorderMeta.sourcingStatus}
            </p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#716B7B]">
            {preorderMeta?.estimatedDeliveryDaysMin && preorderMeta?.estimatedDeliveryDaysMax && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#5E3AB8]" />
                Est. {preorderMeta.estimatedDeliveryDaysMin}–{preorderMeta.estimatedDeliveryDaysMax} days (estimate, not guaranteed)
              </span>
            )}
            {preorderMeta?.photoKind && preorderMeta.photoKind !== 'actual_unit' && (
              <span className="inline-flex items-center gap-1 text-[#24212B] font-medium">
                <Info className="w-3.5 h-3.5 text-[#5E3AB8]" />
                {preorderMeta.photoKind === 'supplier_reference'
                  ? 'Supplier reference image shown'
                  : 'Representative model photo shown (actual QC photos before dispatch)'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#716B7B]">
            Your 24-hour inspection window starts strictly after verified physical delivery in Nigeria.
          </p>
        </div>
      )}

      {hasGamingDetails && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-[#A981FF]" />
              Console Configuration & Games Disclosure
            </h4>
            {onOpenInspectionGuide && (
              <button
                type="button"
                onClick={() => onOpenInspectionGuide('gaming')}
                className="text-[11px] font-semibold text-[#5E3AB8] hover:underline cursor-pointer"
              >
                Console Inspection Guide
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#24212B]">
            {Boolean(attrs.platform) && <span><strong>Platform:</strong> {String(attrs.platform)}</span>}
            {Boolean(attrs.modelVariant) && <span>· {String(attrs.modelVariant)}</span>}
            {Boolean(attrs.edition) && <span>· {String(attrs.edition)}</span>}
            {attrs.controllerCount !== undefined && attrs.controllerCount !== null && (
              <span>· <strong>{String(attrs.controllerCount)}</strong> controller(s)</span>
            )}
            {Boolean(attrs.onlineMultiplayerStatus) && (
              <span>· <strong>Online:</strong> {String(attrs.onlineMultiplayerStatus)}</span>
            )}
          </div>

          {attrs.modificationStatus === 'Modified / Jailbroken / Custom Firmware' && (
            <div className="rounded-xl border border-[#D9534F]/50 bg-[#D9534F]/5 p-3 text-xs text-[#24212B] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D9534F] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-[#D9534F]">Modified / Jailbroken Console Disclosed</p>
                <p className="mt-0.5">{String(attrs.modificationDetails || 'Custom firmware disclosed by vendor. Online services may be restricted or permanently banned.')}</p>
              </div>
            </div>
          )}

          {Array.isArray(attrs.gamesIncluded) && attrs.gamesIncluded.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-bold text-[#24212B]">Games Included (Physical Discs / Unused Codes)</p>
              <div className="space-y-1">
                {(attrs.gamesIncluded as ConsoleGameEntry[]).map((g, i) => {
                  const badge = formatGameFormatBadge(g.format);
                  return (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF8F4] px-3 py-1.5 text-xs">
                      <span className="font-medium text-[#24212B]">{g.title}</span>
                      <span className={badge.isRisky ? 'text-[#D9534F] font-semibold' : 'text-[#5E3AB8] font-medium'}>
                        {badge.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {Array.isArray(attrs.gamesInstalled) && attrs.gamesInstalled.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-[#EAE6F0]">
              <p className="text-xs font-bold text-[#24212B]">Games Installed on Console (Verify Ownership Limits)</p>
              <p className="text-[11px] text-[#716B7B]">
                Pre-installed digital games tied to a vendor/third-party account are NOT guaranteed permanent ownership after a reset.
              </p>
              <div className="space-y-1">
                {(attrs.gamesInstalled as ConsoleGameEntry[]).map((g, i) => {
                  const badge = formatGameFormatBadge(g.format);
                  return (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF8F4] px-3 py-1.5 text-xs">
                      <span className="font-medium text-[#24212B]">{g.title}</span>
                      <span className={badge.isRisky ? 'text-[#D9534F] font-semibold' : 'text-[#716B7B]'}>
                        {badge.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {hasCameraDetails && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#A981FF]" />
              Camera Kit & Shutter Count Details
            </h4>
            {onOpenInspectionGuide && (
              <button
                type="button"
                onClick={() => onOpenInspectionGuide('cameras')}
                className="text-[11px] font-semibold text-[#5E3AB8] hover:underline cursor-pointer"
              >
                Camera Check Guide
              </button>
            )}
          </div>
          <p className="text-xs font-semibold text-[#5E3AB8]">
            {formatCameraKitLabel(String(attrs.kitType || ''))}
            {attrs.includedLens ? ` · Lens: ${String(attrs.includedLens)}` : ''}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#24212B]">
            {Boolean(attrs.sensorFormat) && <span><strong>Sensor:</strong> {String(attrs.sensorFormat)}</span>}
            {Boolean(attrs.lensMount) && <span>· <strong>Mount:</strong> {String(attrs.lensMount)}</span>}
            {Boolean(attrs.autofocusStatus) && <span>· <strong>AF:</strong> {String(attrs.autofocusStatus)}</span>}
            {Boolean(attrs.stabilisationIbis) && <span>· <strong>IBIS:</strong> {String(attrs.stabilisationIbis)}</span>}
          </div>
          {(() => {
            const sc = formatShutterCountBadge(
              attrs.shutterCount as number | null | undefined,
              String(attrs.shutterCountStatus || 'unknown')
            );
            return (
              <div className="rounded-lg bg-[#FAF8F4] px-3 py-2 text-xs text-[#24212B] space-y-0.5">
                <p className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className={`w-3.5 h-3.5 ${sc.isVerified ? 'text-[#16A34A]' : 'text-[#716B7B]'}`} />
                  {sc.label}
                </p>
                {sc.warning && <p className="text-[11px] text-[#716B7B]">{sc.warning}</p>}
              </div>
            );
          })()}
        </div>
      )}

      {hasMonitorDetails && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-2">
          <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
            <Monitor className="w-4 h-4 text-[#A981FF]" />
            Display Specifications & Pixel Check
          </h4>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#24212B]">
            {Boolean(attrs.screenSizeInches) && <span><strong>{String(attrs.screenSizeInches)}"</strong></span>}
            {Boolean(attrs.panelType) && <span>· {String(attrs.panelType)}</span>}
            {Boolean(attrs.resolution) && <span>· {String(attrs.resolution)}</span>}
            {Boolean(attrs.refreshRateHz) && <span>· <strong>{String(attrs.refreshRateHz)}Hz</strong></span>}
            {Boolean(attrs.deadPixelCheck) && <span>· Dead pixels: {String(attrs.deadPixelCheck)}</span>}
          </div>
        </div>
      )}

      {hasPhoneDetails && (
        <div className="rounded-2xl border border-[#EAE6F0] bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[#24212B] flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#A981FF]" />
              Parts & Service History Disclosure
            </h4>
            {onOpenInspectionGuide && (
              <button
                type="button"
                onClick={() => onOpenInspectionGuide('phones')}
                className="text-[11px] font-semibold text-[#5E3AB8] hover:underline cursor-pointer"
              >
                How to verify on iPhone / Samsung / Pixel →
              </button>
            )}
          </div>
          {Boolean(attrs.repairHistoryDisclosure) && (
            <p className="text-xs text-[#24212B]">
              {String(attrs.repairHistoryDisclosure)}
            </p>
          )}
          {Array.isArray(attrs.replacedComponentsDetailed) && attrs.replacedComponentsDetailed.length > 0 && (
            <ul className="space-y-1 text-xs text-[#24212B]">
              {(attrs.replacedComponentsDetailed as ReplacedComponentEntry[]).map((p, i) => (
                <li key={i} className="flex items-center justify-between rounded-lg bg-[#FAF8F4] px-3 py-1.5">
                  <span className="font-medium">{p.component}</span>
                  <span className="text-[#716B7B]">{p.partStatus.replace(/_/g, ' ')}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
