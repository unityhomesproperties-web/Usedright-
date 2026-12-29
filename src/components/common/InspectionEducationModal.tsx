import React, { useEffect, useState } from 'react';
import {
  X,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Info,
  Smartphone,
  Laptop,
  Gamepad2,
  Camera,
  Tablet,
  Watch,
  Headphones,
  Monitor,
  HardDrive,
} from 'lucide-react';
import {
  INSPECTION_GUIDES_BY_CATEGORY,
  type CategoryInspectionGuide,
} from '../../utils/inspectionGuides';

interface InspectionEducationModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: string;
  inspectionHours?: number;
}

const CATEGORY_ICON_MAP: Record<string, React.ReactNode> = {
  phones: <Smartphone className="w-3.5 h-3.5" />,
  laptops: <Laptop className="w-3.5 h-3.5" />,
  gaming: <Gamepad2 className="w-3.5 h-3.5" />,
  cameras: <Camera className="w-3.5 h-3.5" />,
  tablets: <Tablet className="w-3.5 h-3.5" />,
  smartwatches: <Watch className="w-3.5 h-3.5" />,
  audio: <Headphones className="w-3.5 h-3.5" />,
  monitors: <Monitor className="w-3.5 h-3.5" />,
  storage: <HardDrive className="w-3.5 h-3.5" />,
};

export const InspectionEducationModal: React.FC<InspectionEducationModalProps> = ({
  isOpen,
  onClose,
  defaultTab = 'phones',
  inspectionHours = 24,
}) => {
  const initialId =
    INSPECTION_GUIDES_BY_CATEGORY.some((g) => g.categoryId === defaultTab)
      ? defaultTab
      : defaultTab === 'phone'
      ? 'phones'
      : defaultTab === 'laptop'
      ? 'laptops'
      : 'phones';

  const [tab, setTab] = useState<string>(initialId);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isOpen) {
      setTab(initialId);
    }
  }, [isOpen, initialId]);

  if (!isOpen) return null;

  const activeGuide: CategoryInspectionGuide =
    INSPECTION_GUIDES_BY_CATEGORY.find((g) => g.categoryId === tab) ||
    INSPECTION_GUIDES_BY_CATEGORY[0];

  const completedCount = activeGuide.steps.filter(
    (_, idx) => checkedSteps[`${activeGuide.categoryId}-${idx}`]
  ).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#24212B]/60 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${inspectionHours}-Hour Buyer Inspection Guide`}
        className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-[#EAE6F0] overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-[#24212B] text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#A981FF] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg leading-tight text-white">
                {inspectionHours}-Hour Buyer Inspection Guide
              </h3>
              <p className="text-[11px] sm:text-xs text-[#D0BCFC]">
                Timer starts strictly after verified physical delivery via your PIN
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspection guide"
            className="p-2 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 sm:px-6 pt-3 pb-2 bg-[#FAF8F4] border-b border-[#EAE6F0] overflow-x-auto shrink-0">
          <div className="flex gap-1.5 min-w-max">
            {INSPECTION_GUIDES_BY_CATEGORY.map((g) => {
              const active = tab === g.categoryId;
              return (
                <button
                  key={g.categoryId}
                  type="button"
                  onClick={() => setTab(g.categoryId)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#24212B] text-white'
                      : 'bg-white border border-[#EAE6F0] text-[#716B7B] hover:text-[#24212B] hover:border-[#A981FF]'
                  }`}
                >
                  {CATEGORY_ICON_MAP[g.categoryId]}
                  <span>{g.categoryLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-y-auto px-5 sm:px-6 py-4 space-y-5 flex-1">
          <div className="rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] p-3.5 text-xs text-[#24212B] space-y-1">
            <p className="font-semibold text-[#5E3AB8]">
              {activeGuide.categoryLabel} · Interactive Checklist ({completedCount}/
              {activeGuide.steps.length} checked)
            </p>
            <p className="text-[#24212B]/90 leading-relaxed">{activeGuide.intro}</p>
            <p className="text-[11px] text-[#716B7B] flex items-center gap-1.5 pt-0.5">
              <Info className="w-3.5 h-3.5 text-[#5E3AB8] shrink-0" />
              <span>{activeGuide.durationTip}</span>
            </p>
          </div>

          <div className="space-y-2.5">
            {activeGuide.steps.map((step, idx) => {
              const key = `${activeGuide.categoryId}-${idx}`;
              const done = Boolean(checkedSteps[key]);
              return (
                <div
                  key={key}
                  onClick={() =>
                    setCheckedSteps((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                  className={`rounded-xl border p-3.5 cursor-pointer transition-colors ${
                    done
                      ? 'border-[#16A34A]/40 bg-[#16A34A]/5'
                      : 'border-[#EAE6F0] bg-white hover:border-[#A981FF]/60'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        done ? 'text-[#16A34A]' : 'text-[#EAE6F0]'
                      }`}
                    />
                    <div className="space-y-1 min-w-0">
                      <h4 className="text-xs sm:text-sm font-bold text-[#24212B]">
                        {step.title}
                      </h4>
                      <p className="text-xs text-[#24212B]/85 leading-relaxed">
                        <strong className="font-semibold text-[#24212B]">How to check:</strong>{' '}
                        {step.howToCheck}
                      </p>
                      <p className="text-[11px] text-[#716B7B] leading-relaxed">
                        <strong className="font-semibold text-[#D9534F]">Watch for:</strong>{' '}
                        {step.whatToWatchFor}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {activeGuide.brandGuides && activeGuide.brandGuides.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-[#EAE6F0]">
              <h4 className="text-sm font-bold text-[#24212B]">
                Official Manufacturer Diagnostic & Repair-History Checks
              </h4>
              {activeGuide.brandGuides.map((bg) => (
                <div
                  key={bg.brand}
                  className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-4 space-y-2"
                >
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-[#24212B]">{bg.brand}</p>
                    <p className="text-[11px] font-mono text-[#5E3AB8] mt-0.5">{bg.menuPath}</p>
                  </div>
                  <p className="text-xs text-[#24212B]/90 leading-relaxed">{bg.summary}</p>
                  <ul className="space-y-1 text-xs text-[#24212B]/85 list-disc pl-4">
                    {bg.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                  <div className="rounded-lg bg-white border border-[#D9534F]/30 p-2.5 flex items-start gap-2 text-[11px] text-[#24212B]">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#D9534F] shrink-0 mt-0.5" />
                    <span>
                      <strong>Honest Limit:</strong> {bg.honestLimitation}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#716B7B] italic">{bg.sourceNote}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-3.5 bg-[#FAF8F4] border-t border-[#EAE6F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
          <p className="text-[11px] text-[#716B7B]">
            Spot an undisclosed mismatch? Open a dispute from your Order page before the 24-hour
            window ends to pause payout release.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#24212B] px-5 py-2 text-xs font-semibold text-white hover:bg-[#A981FF] transition-colors shrink-0 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
