import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  ImagePlus,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { uploadPublicImageApi } from '../../utils/apiClient';
import { SmartImage } from '../common/SmartImage';

export interface UploadedGalleryPhoto {
  photoType: 'front' | 'back' | 'frame' | 'screen_on' | 'defect' | 'other';
  url: string;
  fileAttachmentId?: string | null;
}

interface ProductMultiImageUploaderProps {
  photos: UploadedGalleryPhoto[];
  onChange: (next: UploadedGalleryPhoto[]) => void;
  category?: string;
  minPhotos?: number;
  maxPhotos?: number;
  label?: string;
  helperText?: string;
  uploadCategory?: 'catalog_photo' | 'storefront_media' | 'unit_photo';
  compact?: boolean;
  slotLabels?: string[];
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_FILE_BYTES = 12 * 1024 * 1024;
const COMPRESS_THRESHOLD_BYTES = 1.8 * 1024 * 1024;
const MAX_DIMENSION_PX = 1600;

async function compressImageIfNeeded(file: File): Promise<{
  imageBase64: string;
  mimeType: string;
  fileName: string;
}> {
  const mime = (file.type || 'image/jpeg').toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(mime)) {
    throw new Error('Only JPG, PNG, or WEBP images are supported.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image is too large (max 12MB before compression).');
  }

  const readDataUrl = () =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.readAsDataURL(file);
    });

  const dataUrl = await readDataUrl();

  // Attempt client-side resize/compression for oversized files or browsers with canvas
  if (file.size > COMPRESS_THRESHOLD_BYTES && typeof document !== 'undefined') {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decoding failed.'));
        el.src = dataUrl;
      });
      const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const targetMime = mime === 'image/png' ? 'image/png' : 'image/jpeg';
        const compressedUrl = canvas.toDataURL(targetMime, targetMime === 'image/jpeg' ? 0.84 : undefined);
        const commaIdx = compressedUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? compressedUrl.slice(commaIdx + 1) : compressedUrl;
        return {
          imageBase64: base64,
          mimeType: targetMime,
          fileName: file.name || `product-photo.${targetMime === 'image/png' ? 'png' : 'jpg'}`,
        };
      }
    } catch {
      // Fall back to original file bytes if canvas compression fails
    }
  }

  const commaIdx = dataUrl.indexOf(',');
  return {
    imageBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
    mimeType: mime,
    fileName: file.name || 'product-photo.jpg',
  };
}

export const ProductMultiImageUploader: React.FC<ProductMultiImageUploaderProps> = ({
  photos,
  onChange,
  category = 'accessories',
  minPhotos = 1,
  maxPhotos = 3,
  label = 'Product Photos',
  helperText = 'Upload 1 to 3 clear photos (JPG, PNG, or WEBP). First photo is the cover image.',
  uploadCategory = 'unit_photo',
  compact = false,
  slotLabels = ['Main Photo (Cover)', 'Second Photo', 'Third Photo'],
}) => {
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [slotProgress, setSlotProgress] = useState<Record<number, number>>({});
  const [slotError, setSlotError] = useState<{ index: number; message: string; file?: File } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const performUpload = async (file: File, targetIndex: number | 'append') => {
    const resolvedIndex = targetIndex === 'append' ? photos.length : targetIndex;
    setSlotError(null);
    setUploadingSlot(resolvedIndex);
    setSlotProgress((prev) => ({ ...prev, [resolvedIndex]: 18 }));

    try {
      const payload = await compressImageIfNeeded(file);
      setSlotProgress((prev) => ({ ...prev, [resolvedIndex]: 52 }));

      const res = await uploadPublicImageApi({
        ...payload,
        category: uploadCategory,
      });
      setSlotProgress((prev) => ({ ...prev, [resolvedIndex]: 92 }));

      if (!res.ok || !res.data?.url) {
        setSlotError({
          index: resolvedIndex,
          message: res.error || 'Upload failed. Check the image format (JPG, PNG, WEBP) and try again.',
          file,
        });
        return;
      }

      const uploadedUrl = res.data.url;
      // Avoid duplicate references pointing to the exact same uploaded URL
      const duplicateExists = photos.some((p, i) => p.url === uploadedUrl && i !== resolvedIndex);
      if (duplicateExists) {
        setSlotError({
          index: resolvedIndex,
          message: 'This photo is already attached to this product.',
        });
        return;
      }

      const newEntry: UploadedGalleryPhoto = {
        photoType: resolvedIndex === 0 ? 'front' : resolvedIndex === 1 ? 'back' : 'other',
        url: uploadedUrl,
        fileAttachmentId: res.data.fileId,
      };

      if (targetIndex === 'append' || targetIndex >= photos.length) {
        if (photos.length < maxPhotos) {
          onChange([...photos, newEntry]);
        }
      } else {
        const next = [...photos];
        next[targetIndex] = newEntry;
        onChange(next);
      }
      setSlotProgress((prev) => ({ ...prev, [resolvedIndex]: 100 }));
    } catch (err) {
      setSlotError({
        index: resolvedIndex,
        message: (err as Error).message || 'Could not upload image. Please retry.',
        file,
      });
    } finally {
      setUploadingSlot(null);
      setTimeout(() => {
        setSlotProgress((prev) => {
          const copy = { ...prev };
          delete copy[resolvedIndex];
          return copy;
        });
      }, 350);
    }
  };

  const handleFilesSelected = async (files: FileList | null, targetIndex: number | 'append') => {
    if (!files || files.length === 0) return;
    if (targetIndex !== 'append') {
      await performUpload(files[0], targetIndex);
      return;
    }
    const availableSlots = Math.max(0, maxPhotos - photos.length);
    const list = Array.from(files).slice(0, availableSlots);
    let current = [...photos];
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const slotIdx = current.length;
      setSlotError(null);
      setUploadingSlot(slotIdx);
      setSlotProgress((prev) => ({ ...prev, [slotIdx]: 20 }));
      try {
        const payload = await compressImageIfNeeded(f);
        setSlotProgress((prev) => ({ ...prev, [slotIdx]: 60 }));
        const res = await uploadPublicImageApi({
          ...payload,
          category: uploadCategory,
        });
        if (!res.ok || !res.data?.url) {
          setSlotError({
            index: slotIdx,
            message: res.error || 'Upload failed. Please retry.',
            file: f,
          });
          break;
        }
        const entry: UploadedGalleryPhoto = {
          photoType: slotIdx === 0 ? 'front' : slotIdx === 1 ? 'back' : 'other',
          url: res.data.url,
          fileAttachmentId: res.data.fileId,
        };
        current = [...current, entry];
        onChange(current);
      } catch (err) {
        setSlotError({
          index: slotIdx,
          message: (err as Error).message || 'Upload failed.',
          file: f,
        });
        break;
      } finally {
        setUploadingSlot(null);
      }
    }
  };

  const handleRemove = (index: number) => {
    setSlotError(null);
    const next = photos
      .filter((_, i) => i !== index)
      .map((p, i) => ({
        ...p,
        photoType: (i === 0 ? 'front' : i === 1 ? 'back' : 'other') as UploadedGalleryPhoto['photoType'],
      }));
    onChange(next);
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= photos.length) return;
    const copy = [...photos];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, moved);
    onChange(
      copy.map((p, i) => ({
        ...p,
        photoType: (i === 0 ? 'front' : i === 1 ? 'back' : 'other') as UploadedGalleryPhoto['photoType'],
      }))
    );
  };

  const slots = Array.from({ length: maxPhotos }, (_, i) => i);

  return (
    <div
      className="space-y-2.5"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (photos.length < maxPhotos) {
          void handleFilesSelected(e.dataTransfer.files, 'append');
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-[#24212B] text-xs">
          <Camera className="w-4 h-4 text-[#7E4EF2] shrink-0" />
          <span>
            {label}
            {minPhotos > 0 ? ' *' : ''}
          </span>
          <span className="font-normal text-[#665E73] tabular-nums">
            ({photos.length}/{maxPhotos})
          </span>
        </div>
        {photos.length < maxPhotos && (
          <button
            type="button"
            onClick={() => addInputRef.current?.click()}
            disabled={uploadingSlot !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] text-[11px] font-semibold transition-colors min-h-[36px] disabled:opacity-50"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Add Photo
          </button>
        )}
        <input
          ref={addInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple={maxPhotos - photos.length > 1}
          className="sr-only"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'append');
            e.target.value = '';
          }}
        />
      </div>

      {!compact && (
        <p className="text-[11px] text-[#665E73]">
          {helperText}
        </p>
      )}

      <div
        className={`grid gap-2.5 ${
          compact ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'
        } ${dragActive ? 'ring-2 ring-[#A981FF] ring-offset-2 rounded-xl' : ''}`}
      >
        {slots.map((slotIdx) => {
          const photo = photos[slotIdx];
          const isUploading = uploadingSlot === slotIdx;
          const progress = slotProgress[slotIdx] ?? 0;
          const isCover = slotIdx === 0;
          const slotTitle = slotLabels[slotIdx] || `Photo ${slotIdx + 1}`;
          const canUploadDirectly = slotIdx <= photos.length;

          return (
            <div
              key={slotIdx}
              className={`rounded-xl border transition-colors flex flex-col justify-between ${
                compact ? 'p-2 gap-1.5' : 'p-3 gap-2'
              } ${
                photo
                  ? 'bg-white border-[#D0BCFC]'
                  : canUploadDirectly
                  ? 'bg-[#FAF9FC] border-dashed border-[#D0BCFC] hover:border-[#A981FF]'
                  : 'bg-[#FAF9FC]/60 border-dashed border-[#EAE6F0]'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold">
                <span className="text-[#30102F] truncate">
                  {slotTitle}
                  {isCover && minPhotos > 0 ? ' *' : ''}
                </span>
                {isCover && photo && (
                  <span className="px-1.5 py-0.5 rounded bg-[#D0BCFC] text-[#30102F] text-[9px] shrink-0">
                    Cover
                  </span>
                )}
              </div>

              {photo ? (
                <div
                  className={`relative w-full rounded-lg overflow-hidden border border-[#EAE6F0] bg-[#FAF8F4] ${
                    compact ? 'h-20' : 'h-32'
                  }`}
                >
                  <SmartImage
                    src={photo.url}
                    alt={`${slotTitle} preview`}
                    category={category}
                    className="w-full h-full object-cover"
                  />
                  {isUploading && (
                    <div className="absolute inset-0 bg-[#24212B]/65 flex flex-col items-center justify-center text-white text-[10px] gap-1">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span className="tabular-nums">{progress}%</span>
                    </div>
                  )}
                </div>
              ) : (
                <label
                  className={`w-full rounded-lg border border-transparent flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                    compact ? 'h-20' : 'h-32'
                  } ${
                    canUploadDirectly && !isUploading
                      ? 'bg-white hover:bg-[#F5F0FF]/70 text-[#5B4F6B]'
                      : 'bg-white/60 text-[#9B94A6] cursor-default'
                  }`}
                >
                  {isUploading ? (
                    <div className="flex flex-col items-center gap-1.5 px-2 w-full">
                      <Loader2 className="w-5 h-5 text-[#7E4EF2] animate-spin" />
                      <span className="text-[10px] font-medium text-[#30102F] tabular-nums">
                        Uploading {progress}%
                      </span>
                      <div className="w-full h-1.5 rounded-full bg-[#EAE6F0] overflow-hidden">
                        <div
                          className="h-full bg-[#A981FF] transition-all duration-200"
                          style={{ width: `${Math.min(100, progress)}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 text-[#A981FF] mb-1" />
                      <span className="text-[10px] font-medium">
                        {canUploadDirectly
                          ? compact
                            ? 'Add'
                            : 'Tap to upload photo'
                          : 'Optional'}
                      </span>
                      {!compact && (
                        <span className="text-[9px] text-[#716B7B] mt-0.5">JPG, PNG or WEBP</span>
                      )}
                    </>
                  )}
                  {canUploadDirectly && !isUploading && (
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        void handleFilesSelected(e.target.files, slotIdx);
                        e.target.value = '';
                      }}
                    />
                  )}
                </label>
              )}

              {photo && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="inline-flex items-center gap-1">
                    {photos.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={slotIdx === 0}
                          onClick={() => handleMove(slotIdx, -1)}
                          aria-label={`Move ${slotTitle} left`}
                          className="p-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[#30102F] disabled:opacity-30 hover:border-[#A981FF]"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={slotIdx === photos.length - 1}
                          onClick={() => handleMove(slotIdx, 1)}
                          aria-label={`Move ${slotTitle} right`}
                          className="p-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[#30102F] disabled:opacity-30 hover:border-[#A981FF]"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <label className="cursor-pointer px-2 py-1 rounded-lg bg-[#F5F0FF] hover:bg-[#D0BCFC] text-[#30102F] text-[10px] font-semibold">
                      Replace
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          void handleFilesSelected(e.target.files, slotIdx);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRemove(slotIdx)}
                      aria-label={`Remove ${slotTitle}`}
                      className="p-1.5 rounded-lg border border-[#FED7D7] bg-white text-[#C53030] hover:bg-[#FFF5F5]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {slotError && (
        <div
          role="alert"
          className="p-2.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] text-[11px] flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {slotError.message}
          </span>
          {slotError.file && (
            <button
              type="button"
              onClick={() => void performUpload(slotError.file!, slotError.index)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#FED7D7] text-[#C53030] font-semibold hover:bg-[#FFF0F0]"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default ProductMultiImageUploader;
