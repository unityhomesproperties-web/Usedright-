import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  FileText,
  Film,
  Loader2,
  Play,
  X,
} from 'lucide-react';

interface MediaItem {
  name: string;
  sizeBytes: number;
  url: string;
}

interface MediaManifest {
  zip: MediaItem | null;
  packs?: MediaItem[];
  videos: MediaItem[];
  docs: MediaItem[];
}

interface ExplainerMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEV_MEDIA_BASE = 'https://ais-dev-ppe6fi452hqfvw7jkeiymr-427834235034.europe-west2.run.app';

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function labelForVideo(name: string): { title: string; subtitle: string; project: 'walkthrough' | '3d' } {
  const ratio = name.includes('_9x16') ? '9:16 Vertical (720×1280)' : '16:9 Widescreen (1280×720)';
  const voice = name.includes('_ng_') ? 'Nigerian English Narration' : name.includes('_us_') ? 'American English Narration' : '';
  if (name.startsWith('urplug_walkthrough_6m19s_')) {
    return {
      title: `6:19 Full Product Walkthrough · ${voice}`,
      subtitle: `${ratio} · 23 live UI chapters with synchronized voiceover & background music`,
      project: 'walkthrough',
    };
  }
  if (name.startsWith('urplug_3d_ad_')) {
    return {
      title: `0:46 Cinematic 3D Commercial · ${voice}`,
      subtitle: `${ratio} · Three.js 3D hardware, live UI screens & kinetic product story`,
      project: '3d',
    };
  }
  return {
    title: name,
    subtitle: `${ratio}${voice ? ` · ${voice}` : ''}`,
    project: 'walkthrough',
  };
}

function labelForPack(name: string): string {
  if (name === 'urplug_walkthrough_ng_pack.zip') return 'Project 1: Nigerian English 6:19 Walkthrough + Scripts (.zip)';
  if (name === 'urplug_walkthrough_us_pack.zip') return 'Project 1: American English 6:19 Walkthrough + Scripts (.zip)';
  if (name === 'urplug_3d_ad_9x16_pack.zip') return 'Project 2: 3D Commercials 9:16 Vertical (NG + US + Scripts)';
  if (name === 'urplug_3d_ad_16x9_pack.zip') return 'Project 2: 3D Commercials 16:9 Widescreen (NG + US + Scripts)';
  return name;
}

export const ExplainerMediaModal: React.FC<ExplainerMediaModalProps> = ({ isOpen, onClose }) => {
  const [manifest, setManifest] = useState<MediaManifest | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewVideo, setPreviewVideo] = useState<MediaItem | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [downloadedBytes, setDownloadedBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [completedFile, setCompletedFile] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<{ message: string; url: string; name: string } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPreviewVideo(null);
      return;
    }
    let active = true;
    setLoading(true);
    setDownloadError(null);
    fetch('/api/explainer-media/manifest')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MediaManifest | null) => {
        if (active && data) {
          setManifest(data);
          if (data.videos && data.videos.length > 0) {
            const first3d = data.videos.find((v) => v.name.startsWith('urplug_3d_ad_ng_16x9')) || data.videos[0];
            setPreviewVideo(first3d);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const handleBlobDownload = async (url: string, filename: string, expectedBytes?: number) => {
    if (activeFile) return;
    setDownloadError(null);
    setCompletedFile(null);
    setActiveFile(filename);
    setProgressPct(0);
    setDownloadedBytes(0);
    setTotalBytes(expectedBytes || 0);

    try {
      const downloadUrl = url.includes('/video/') ? `${url}?download=1` : url;
      const res = await fetch(downloadUrl, { cache: 'no-store' });
      const contentType = res.headers.get('Content-Type') || '';
      if (!res.ok || contentType.includes('application/json')) {
        throw new Error(`Server returned HTTP ${res.status} for ${filename}`);
      }

      const headerLen = Number(res.headers.get('Content-Length') || expectedBytes || 0);
      if (headerLen > 0) setTotalBytes(headerLen);

      let blob: Blob;
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            setDownloadedBytes(received);
            if (headerLen > 0) {
              setProgressPct(Math.min(99, Math.round((received / headerLen) * 100)));
            }
          }
        }
        blob = new Blob(chunks, { type: contentType || 'application/octet-stream' });
      } else {
        blob = await res.blob();
      }

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);

      setProgressPct(100);
      setCompletedFile(filename);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download interrupted';
      setDownloadError({
        message: `${msg}. Use the direct link below to save the file in a new browser tab.`,
        url,
        name: filename,
      });
    } finally {
      setActiveFile(null);
    }
  };

  if (!isOpen) return null;

  const packs = manifest?.packs || [];
  const walkthroughVideos = (manifest?.videos || []).filter((v) => labelForVideo(v.name).project === 'walkthrough');
  const adVideos = (manifest?.videos || []).filter((v) => labelForVideo(v.name).project === '3d');
  const fallbackExternalZipUrl = `${DEV_MEDIA_BASE}/api/explainer-media/zip`;

  const renderVideoRow = (vid: MediaItem) => {
    const info = labelForVideo(vid.name);
    const isPreviewing = previewVideo?.name === vid.name;
    return (
      <div
        key={vid.name}
        className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
          isPreviewing ? 'bg-[#FAF8F4]' : 'hover:bg-[#FAF9FC]'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Film className="w-4 h-4 text-[#5B37B7] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#24212B] truncate">{info.title}</div>
            <div className="text-[11px] text-[#716B7B] truncate">{info.subtitle}</div>
            <div className="text-[10px] text-[#716B7B] mt-0.5">
              {vid.name} · {formatSize(vid.sizeBytes)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setPreviewVideo(vid)}
            data-testid={`preview-video-${vid.name}`}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
              isPreviewing
                ? 'border-[#A981FF] bg-[#A981FF] text-white'
                : 'border-[#EAE6F0] bg-white hover:border-[#A981FF] text-[#24212B]'
            }`}
          >
            <Play className="w-3.5 h-3.5" />
            {isPreviewing ? 'Playing' : 'Watch'}
          </button>
          <button
            type="button"
            disabled={Boolean(activeFile)}
            onClick={() => handleBlobDownload(vid.url, vid.name, vid.sizeBytes)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D0BCFC] bg-[#FAF9FC] hover:bg-[#EFE7FF] disabled:opacity-60 text-[#30102F] text-xs font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            MP4
          </button>
          <a
            href={`${vid.url}?download=1`}
            target="_blank"
            rel="noopener noreferrer"
            title={`Direct download ${vid.name}`}
            aria-label={`Direct download ${vid.name} in new tab`}
            className="inline-flex items-center justify-center p-1.5 rounded-lg border border-[#EAE6F0] bg-white hover:bg-[#FAF9FC] text-[#716B7B]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="UrPlug Video Production Kit"
      className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl max-w-3xl w-full p-5 sm:p-6 border border-[#EAE6F0] shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between border-b border-[#EAE6F0] pb-3">
          <div>
            <h2 className="text-lg font-semibold text-[#24212B]">UrPlug Video Production Kit</h2>
            <p className="text-xs text-[#716B7B]">
              Watch or download the narrated 6:19 UI walkthroughs, cinematic 3D ads, ZIP bundles, and voiceover scripts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Video Production Kit modal"
            className="p-2 rounded-lg text-[#716B7B] hover:bg-[#FAF9FC]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Inline Streaming Preview Player */}
        {previewVideo && (
          <div className="rounded-2xl border border-[#EAE6F0] bg-[#14101D] overflow-hidden">
            <div className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-white/10">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {labelForVideo(previewVideo.name).title}
                </div>
                <div className="text-[10px] text-[#D0BCFC] truncate">
                  {previewVideo.name} · {formatSize(previewVideo.sizeBytes)}
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(activeFile)}
                onClick={() => handleBlobDownload(previewVideo.url, previewVideo.name, previewVideo.sizeBytes)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save MP4
              </button>
            </div>
            <div className="bg-black flex items-center justify-center">
              <video
                key={previewVideo.name}
                data-testid="explainer-video-player"
                src={previewVideo.url}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[360px] object-contain"
              />
            </div>
          </div>
        )}

        {/* Live download progress / status */}
        {activeFile && (
          <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#A981FF] space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#24212B]">
              <span className="flex items-center gap-2 truncate">
                <Loader2 className="w-4 h-4 text-[#5B37B7] animate-spin shrink-0" />
                Downloading {activeFile}...
              </span>
              <span className="shrink-0 text-[#5B37B7]">
                {totalBytes > 0
                  ? `${formatSize(downloadedBytes)} / ${formatSize(totalBytes)} (${progressPct}%)`
                  : formatSize(downloadedBytes)}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#EFE7FF] overflow-hidden">
              <div
                className="h-full bg-[#A981FF] transition-all duration-150"
                style={{ width: `${Math.max(8, progressPct)}%` }}
              />
            </div>
          </div>
        )}

        {completedFile && !activeFile && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              <strong>{completedFile}</strong> downloaded cleanly. Check your browser Downloads folder.
            </span>
          </div>
        )}

        {downloadError && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-2 text-xs text-red-900">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{downloadError.message}</span>
            </div>
            <a
              href={downloadError.url.startsWith('http') ? downloadError.url : `${DEV_MEDIA_BASE}${downloadError.url}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-800 font-semibold hover:bg-red-100"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Direct Download for {downloadError.name}
            </a>
          </div>
        )}

        {/* Compact Downloadable ZIP Packs */}
        <div className="p-4 rounded-2xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EFE7FF] text-[#5B37B7] flex items-center justify-center shrink-0">
              <FileArchive className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#24212B]">Downloadable Production Packs (.zip)</h3>
              <p className="text-[11px] text-[#716B7B]">
                Split under 20 MB per archive so every bundle downloads cleanly over browser or mobile connections.
              </p>
            </div>
          </div>

          {packs.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {packs.map((pack) => (
                <div
                  key={pack.name}
                  className="p-3 rounded-xl border border-[#EAE6F0] bg-white flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#24212B] truncate">
                      {labelForPack(pack.name)}
                    </div>
                    <div className="text-[10px] text-[#716B7B] truncate mt-0.5">
                      {pack.name} · {formatSize(pack.sizeBytes)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(activeFile)}
                      onClick={() => handleBlobDownload(pack.url, pack.name, pack.sizeBytes)}
                      data-testid={`download-zip-${pack.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A981FF] hover:bg-[#B796FE] disabled:opacity-60 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      ZIP
                    </button>
                    <a
                      href={pack.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${pack.name} in new tab`}
                      className="p-1.5 rounded-lg border border-[#EAE6F0] hover:bg-[#FAF9FC] text-[#716B7B]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <a
              href={fallbackExternalZipUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#A981FF] text-white text-xs font-semibold"
            >
              <ExternalLink className="w-4 h-4" />
              Download Primary Archive (.zip)
            </a>
          )}
        </div>

        {/* Project 1 Videos */}
        {loading && !manifest ? (
          <p className="text-xs text-[#716B7B] py-3">Loading available video files...</p>
        ) : (
          <>
            {walkthroughVideos.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#24212B] uppercase tracking-wider">
                  Project 1 · 6:19 Product Walkthroughs ({walkthroughVideos.length})
                </h3>
                <div className="divide-y divide-[#EAE6F0] border border-[#EAE6F0] rounded-xl overflow-hidden bg-white">
                  {walkthroughVideos.map(renderVideoRow)}
                </div>
              </div>
            )}

            {adVideos.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#24212B] uppercase tracking-wider">
                  Project 2 · Cinematic 3D Commercials ({adVideos.length})
                </h3>
                <div className="divide-y divide-[#EAE6F0] border border-[#EAE6F0] rounded-xl overflow-hidden bg-white">
                  {adVideos.map(renderVideoRow)}
                </div>
              </div>
            )}
          </>
        )}

        {/* Production Documents */}
        {manifest?.docs && manifest.docs.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#24212B] uppercase tracking-wider">
              Voiceover Scripts &amp; Production Docs ({manifest.docs.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {manifest.docs.map((doc) => (
                <button
                  key={doc.name}
                  type="button"
                  disabled={Boolean(activeFile)}
                  onClick={() => handleBlobDownload(doc.url, doc.name, doc.sizeBytes)}
                  className="p-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF] disabled:opacity-60 flex items-center justify-between gap-2 text-xs text-[#24212B] cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 truncate font-medium">
                    <FileText className="w-3.5 h-3.5 text-[#5B37B7] shrink-0" />
                    <span className="truncate">{doc.name}</span>
                  </span>
                  <Download className="w-3.5 h-3.5 text-[#716B7B] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExplainerMediaModal;
