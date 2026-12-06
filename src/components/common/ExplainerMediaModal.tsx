import React, { useEffect, useState } from 'react';
import { Download, FileArchive, FileText, Film, X } from 'lucide-react';

interface MediaItem {
  name: string;
  sizeBytes: number;
  url: string;
}

interface MediaManifest {
  zip: MediaItem | null;
  videos: MediaItem[];
  docs: MediaItem[];
}

interface ExplainerMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function labelForVideo(name: string): string {
  const ratio = name.includes('_9x16') ? '9:16 Vertical' : '16:9 Widescreen';
  if (name.startsWith('urplug_explainer_full_')) return `Full Product Explainer (3:30) · ${ratio}`;
  if (name.startsWith('urplug_social_60s_')) return `60-Second Social Cut · ${ratio}`;
  if (name.startsWith('urplug_promo_30s_')) return `30-Second Short Promo · ${ratio}`;
  if (name.startsWith('urplug_clip1_')) return `Clip 1: Browse & Compare · ${ratio}`;
  if (name.startsWith('urplug_clip2_')) return `Clip 2: Condition & Red Disclosures · ${ratio}`;
  if (name.startsWith('urplug_clip3_')) return `Clip 3: Buying & Checkout · ${ratio}`;
  if (name.startsWith('urplug_clip4_')) return `Clip 4: PIN, 24h Inspection & Warranty · ${ratio}`;
  if (name.startsWith('urplug_clip5_')) return `Clip 5: Vendor Portal & Governance · ${ratio}`;
  return name;
}

export const ExplainerMediaModal: React.FC<ExplainerMediaModalProps> = ({ isOpen, onClose }) => {
  const [manifest, setManifest] = useState<MediaManifest | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    fetch('/api/explainer-media/manifest')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setManifest(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="UrPlug Explainer Video Package"
      className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl max-w-2xl w-full p-5 sm:p-6 border border-[#EAE6F0] shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between border-b border-[#EAE6F0] pb-3">
          <div>
            <h2 className="text-lg font-semibold text-[#24212B]">UrPlug Explainer Video Kit</h2>
            <p className="text-xs text-[#716B7B]">
              Download the complete 16-video bundle (.zip) or individual MP4s and production scripts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Explainer Video Kit modal"
            className="p-2 rounded-lg text-[#716B7B] hover:bg-[#FAF9FC]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Complete ZIP Package Download */}
        <div className="p-4 rounded-2xl bg-[#FAF8F4] border border-[#D0BCFC] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFE7FF] text-[#5B37B7] flex items-center justify-center shrink-0">
              <FileArchive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#24212B]">
                Complete Explainer Package (16 Videos + 3 Docs)
              </h3>
              <p className="text-xs text-[#716B7B] mt-0.5">
                urplug_explainer_package.zip · {manifest?.zip ? formatSize(manifest.zip.sizeBytes) : '65.7 MB'}
              </p>
            </div>
          </div>
          <a
            href={manifest?.zip?.url || '/api/explainer-media/zip'}
            download="urplug_explainer_package.zip"
            data-testid="download-explainer-zip"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold min-h-[44px] shrink-0 transition-colors"
          >
            <Download className="w-4 h-4" />
            Download All (.zip)
          </a>
        </div>

        {/* Individual Videos */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-[#24212B] uppercase tracking-wider">
            Individual MP4 Videos ({manifest?.videos?.length ?? 16})
          </h3>
          {loading && !manifest ? (
            <p className="text-xs text-[#716B7B] py-3">Loading available video files...</p>
          ) : (
            <div className="divide-y divide-[#EAE6F0] border border-[#EAE6F0] rounded-xl overflow-hidden bg-white">
              {(manifest?.videos || []).map((vid) => (
                <div
                  key={vid.name}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#FAF9FC]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Film className="w-4 h-4 text-[#5B37B7] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#24212B] truncate">
                        {labelForVideo(vid.name)}
                      </div>
                      <div className="text-[11px] text-[#716B7B] truncate">
                        {vid.name} · {formatSize(vid.sizeBytes)}
                      </div>
                    </div>
                  </div>
                  <a
                    href={vid.url}
                    download={vid.name}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#FAF9FC] hover:bg-[#EFE7FF] text-[#30102F] text-xs font-medium shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    MP4
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Production Documents */}
        {manifest?.docs && manifest.docs.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#24212B] uppercase tracking-wider">
              Voiceover Script &amp; Production Docs ({manifest.docs.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {manifest.docs.map((doc) => (
                <a
                  key={doc.name}
                  href={doc.url}
                  download={doc.name}
                  className="p-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] flex items-center justify-between gap-2 text-xs text-[#24212B]"
                >
                  <span className="flex items-center gap-1.5 truncate font-medium">
                    <FileText className="w-3.5 h-3.5 text-[#5B37B7] shrink-0" />
                    <span className="truncate">{doc.name}</span>
                  </span>
                  <Download className="w-3.5 h-3.5 text-[#716B7B] shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExplainerMediaModal;
