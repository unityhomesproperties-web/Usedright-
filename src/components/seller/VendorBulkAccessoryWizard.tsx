import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  PackagePlus,
} from 'lucide-react';
import { DeviceListing, ForeignUseEvidenceBatch, VendorStorefront } from '../../types/marketplace';
import {
  BULK_ACCESSORY_TYPES,
  BulkAccessoryRowDraft,
  BulkAccessoryType,
  buildListingsFromBulkAccessories,
  createEmptyAccessoryRow,
  validateBulkAccessoryRows,
} from '../../utils/vendorOperations';
import { formatNaira } from '../../utils/marketplace';
import {
  ProductMultiImageUploader,
  UploadedGalleryPhoto,
} from './ProductMultiImageUploader';

interface VendorBulkAccessoryWizardProps {
  vendor: VendorStorefront;
  evidenceBatches: ForeignUseEvidenceBatch[];
  onPublishAccessories: (
    newListings: DeviceListing[]
  ) => Promise<{ ok: boolean; error?: string; savedCount?: number } | void> | void;
  onCancel: () => void;
}

export const VendorBulkAccessoryWizard: React.FC<VendorBulkAccessoryWizardProps> = ({
  vendor,
  evidenceBatches,
  onPublishAccessories,
  onCancel,
}) => {
  const [rows, setRows] = useState<BulkAccessoryRowDraft[]>([
    createEmptyAccessoryRow(0),
  ]);
  const [batchRef, setBatchRef] = useState<string>(
    evidenceBatches[0]?.batchNumber || ''
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const handleAddRow = () => {
    setRows((prev) => [...prev, createEmptyAccessoryRow(prev.length)]);
  };

  const handleRemoveRow = (id: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const updateRow = (id: string, patch: Partial<BulkAccessoryRowDraft>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleSubmitAll = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateBulkAccessoryRows(rows);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    setErrors([]);
    setSubmitting(true);
    try {
      const createdListings = buildListingsFromBulkAccessories(
        rows,
        vendor,
        batchRef.trim() || 'ACC-BULK-2026'
      );
      const res = await onPublishAccessories(createdListings);
      if (res && res.ok === false) {
        setErrors([res.error || 'Could not publish accessory items. Please retry.']);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const totalInventoryValue = rows.reduce(
    (sum, r) => sum + (Number(r.price) || 0) * Math.max(1, Number(r.stockQuantity) || 1),
    0
  );

  return (
    <form
      onSubmit={(e) => void handleSubmitAll(e)}
      className="bg-white rounded-2xl border border-[#EAE6F0] shadow-sm p-5 space-y-5 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#EAE6F0]">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] flex items-center justify-center text-[#7E4EF2] shrink-0">
            <PackagePlus className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#24212B]">
              Accessories &amp; Gadgets — Bulk Multi-Item Upload
            </h3>
            <p className="text-xs text-[#665E73] mt-0.5">
              Upload multiple accessories in one batch — each item supports 1 to 3 real photos, all 16 accessory types, and device compatibility.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] text-[11px] font-semibold text-[#24212B] tabular-nums">
            {rows.length} Item{rows.length === 1 ? '' : 's'} · Stock Value{' '}
            {formatNaira(totalInventoryValue)}
          </span>
        </div>
      </div>

      {/* Batch Reference Header */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]">
        <div>
          <label className="block font-medium text-[#24212B] mb-1">
            Batch / Supplier Reference <span className="font-normal text-[#716B7B]">(Optional)</span>
          </label>
          <input
            type="text"
            value={batchRef}
            onChange={(e) => setBatchRef(e.target.value)}
            placeholder="e.g. ACC-2026-01"
            className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white font-mono text-[#24212B] min-h-[42px]"
          />
        </div>
        <div className="flex items-end">
          <p className="text-[11px] text-[#574D66] leading-relaxed">
            Laptop bags, sleeves, chargers, hubs, keyboards &amp; mice route to <strong>Computer Accessories</strong>; phone cases, screen guards, chargers, cables, power banks &amp; camera gear route to <strong>Accessories</strong>.
          </p>
        </div>
      </div>

      {/* Multi-Item Rows */}
      <div className="space-y-4">
        {rows.map((row, index) => {
          const uploadedPhotos: UploadedGalleryPhoto[] = (row.imageUrls || []).map((url, idx) => ({
            photoType: idx === 0 ? 'front' : idx === 1 ? 'back' : 'other',
            url,
          }));

          return (
            <div
              key={row.id}
              data-testid={`bulk-accessory-row-${index}`}
              className="p-4 rounded-2xl border border-[#EAE6F0] bg-[#FAF9FC] space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#24212B]">
                  <span className="w-5 h-5 rounded-full bg-[#A981FF] text-white text-[11px] flex items-center justify-center tabular-nums">
                    {index + 1}
                  </span>
                  Accessory Item #{index + 1}
                </span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(row.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#FED7D7] text-[#C53030] hover:bg-[#FFF5F5] text-[11px] font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                {/* 1. Accessory Type */}
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#24212B] mb-1">
                    Accessory Category *
                  </label>
                  <select
                    aria-label={`Item ${index + 1} accessory type`}
                    value={row.accessoryType}
                    onChange={(e) => {
                      const nextType = e.target.value as BulkAccessoryType;
                      updateRow(row.id, { accessoryType: nextType });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  >
                    {BULK_ACCESSORY_TYPES.map((typeOption) => (
                      <option key={typeOption} value={typeOption}>
                        {typeOption}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Title */}
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#24212B] mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    aria-label={`Item ${index + 1} title`}
                    value={row.title}
                    onChange={(e) => updateRow(row.id, { title: e.target.value })}
                    placeholder="e.g. MagSafe Matte Case for iPhone 16"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  />
                </div>

                {/* 3. Brand (Optional) */}
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Brand <span className="font-normal text-[#716B7B]">(Opt.)</span>
                  </label>
                  <input
                    type="text"
                    aria-label={`Item ${index + 1} brand`}
                    value={row.brand || ''}
                    onChange={(e) => updateRow(row.id, { brand: e.target.value })}
                    placeholder="e.g. Anker"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  />
                </div>

                {/* 4. Condition */}
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">Condition</label>
                  <select
                    aria-label={`Item ${index + 1} condition`}
                    value={row.condition}
                    onChange={(e) =>
                      updateRow(row.id, {
                        condition: e.target.value as 'New' | 'Foreign-Used',
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  >
                    <option value="New">Brand New</option>
                    <option value="Foreign-Used">Foreign-Used</option>
                  </select>
                </div>

                {/* 5. Compatible Models */}
                <div className="lg:col-span-2">
                  <label className="block font-medium text-[#24212B] mb-1">
                    Compatible Devices / Models *
                  </label>
                  <input
                    type="text"
                    required
                    aria-label={`Item ${index + 1} compatible models`}
                    value={row.compatibleModels}
                    onChange={(e) => updateRow(row.id, { compatibleModels: e.target.value })}
                    placeholder="e.g. iPhone 16 / 16 Pro, MacBook Air"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  />
                </div>

                {/* 6. Colour */}
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">Colour</label>
                  <input
                    type="text"
                    aria-label={`Item ${index + 1} colour`}
                    value={row.color || ''}
                    onChange={(e) => updateRow(row.id, { color: e.target.value })}
                    placeholder="e.g. Black"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  />
                </div>

                {/* 7. Size / Connector */}
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">
                    Size / Connector <span className="font-normal text-[#716B7B]">(Opt.)</span>
                  </label>
                  <input
                    type="text"
                    aria-label={`Item ${index + 1} size or connector`}
                    value={row.sizeOrConnector || ''}
                    onChange={(e) => updateRow(row.id, { sizeOrConnector: e.target.value })}
                    placeholder="e.g. USB-C 20W"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[42px]"
                  />
                </div>

                {/* 8. Price (₦) */}
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">Price (₦) *</label>
                  <input
                    type="number"
                    min={500}
                    required
                    aria-label={`Item ${index + 1} price`}
                    value={row.price}
                    onChange={(e) => updateRow(row.id, { price: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[42px]"
                  />
                </div>

                {/* 9. Stock Quantity */}
                <div>
                  <label className="block font-medium text-[#24212B] mb-1">Stock Qty *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    aria-label={`Item ${index + 1} stock quantity`}
                    value={row.stockQuantity}
                    onChange={(e) => updateRow(row.id, { stockQuantity: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[42px]"
                  />
                </div>
              </div>

              {/* 10. Multi-Image Uploader (1–3 real uploaded photos per product) */}
              <div className="pt-2 border-t border-[#EAE6F0]">
                <ProductMultiImageUploader
                  photos={uploadedPhotos}
                  onChange={(nextPhotos) => {
                    const urls = nextPhotos.map((p) => p.url);
                    updateRow(row.id, {
                      imageUrls: urls,
                      imageUrl: urls[0] || '',
                    });
                  }}
                  category="accessories"
                  minPhotos={1}
                  maxPhotos={3}
                  label={`Product Photos for Item #${index + 1}`}
                  helperText="Upload 1 to 3 real photos (main cover, alternate view, packaging/detail)."
                  compact
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Another Item Button */}
      <button
        type="button"
        onClick={handleAddRow}
        className="w-full py-2.5 px-4 rounded-xl border border-dashed border-[#A981FF] bg-[#F5F0FF] hover:bg-[#EDE4FF] text-[#30102F] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors min-h-[44px]"
      >
        <Plus className="w-4 h-4 text-[#7E4EF2]" />
        Add Another Accessory Item
      </button>

      {errors.length > 0 && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] space-y-1"
        >
          <div className="font-semibold flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            Please fix these accessory fields:
          </div>
          {errors.map((err, i) => (
            <div key={i} className="pl-5">
              • {err}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#EAE6F0]">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] font-medium min-h-[44px]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold shadow-sm min-h-[44px] disabled:opacity-50"
        >
          <CheckCircle2 className="w-4 h-4" />
          {submitting ? 'Publishing...' : `Publish All Accessories (${rows.length})`}
        </button>
      </div>
    </form>
  );
};

export default VendorBulkAccessoryWizard;
