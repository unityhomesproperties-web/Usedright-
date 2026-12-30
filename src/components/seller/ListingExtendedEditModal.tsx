import React, { useEffect, useState } from 'react';
import { X, History, Archive, RotateCcw, Save, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { CosmeticGrade, DeviceListing } from '../../types/marketplace';
import { getAuthSessionToken } from '../../utils/apiClient';
import {
  CONDITION_CLASSIFICATIONS,
  validateCategoryAttributes,
  type ConditionClassification,
} from '../../utils/categorySchemas';
import {
  validatePreorderListingMeta,
  type PreorderListingMeta,
} from '../../utils/preorderEngine';
import { CategoryAttributeFields } from './CategoryAttributeFields';
import { PreorderListingFields } from './PreorderListingFields';
import { PreorderPolicyModal } from '../buyer/PreorderPolicyModal';
import { formatNaira } from '../../utils/marketplace';

interface ListingHistoryRow {
  id: string;
  changeType: string;
  changedByRole: string;
  changedFields: string[];
  beforeSummary: Record<string, unknown>;
  afterSummary: Record<string, unknown>;
  reason: string;
  appliesToFutureOrdersOnly: boolean;
  createdAt: string;
}

interface ListingExtendedEditModalProps {
  listing: DeviceListing | null;
  onClose: () => void;
  onSaved: () => void;
}

export const ListingExtendedEditModal: React.FC<ListingExtendedEditModalProps> = ({
  listing,
  onClose,
  onSaved,
}) => {
  const [tab, setTab] = useState<'edit' | 'history'>('edit');
  const [title, setTitle] = useState('');
  const [priceNaira, setPriceNaira] = useState('');
  const [stockQuantity, setStockQuantity] = useState('');
  const [cosmeticGrade, setCosmeticGrade] = useState<CosmeticGrade>('Grade A');
  const [conditionType, setConditionType] = useState<ConditionClassification>('pre_owned');
  const [availabilityType, setAvailabilityType] = useState<'ready_stock' | 'preorder'>('ready_stock');
  const [listingStatus, setListingStatus] = useState<'active' | 'paused' | 'draft' | 'archived'>('active');
  const [categoryAttributes, setCategoryAttributes] = useState<Record<string, unknown>>({});
  const [preorderMeta, setPreorderMeta] = useState<Partial<PreorderListingMeta>>({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [history, setHistory] = useState<ListingHistoryRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showPreorderPolicy, setShowPreorderPolicy] = useState(false);
  const [operatingProfile, setOperatingProfile] = useState<{
    canPublishPreorder: boolean;
    cannotPublishReason: string | null;
  } | null>(null);

  useEffect(() => {
    if (!listing) return;
    setTab('edit');
    setTitle(listing.title || '');
    setPriceNaira(String(Math.round(listing.price || 0)));
    setStockQuantity(String(listing.stockQuantity ?? listing.totalStock ?? 1));
    setCosmeticGrade((listing.cosmeticGrade as CosmeticGrade) || 'Grade A');
    setConditionType((listing.conditionType as ConditionClassification) || 'pre_owned');
    setAvailabilityType(listing.availabilityType === 'preorder' ? 'preorder' : 'ready_stock');
    const st = String(listing.listingStatus || listing.status || 'active').toLowerCase();
    setListingStatus(
      st === 'archived' ? 'archived' : st === 'paused' ? 'paused' : st === 'draft' ? 'draft' : 'active'
    );
    setCategoryAttributes((listing.categoryAttributes as Record<string, unknown>) || {});
    const existingMeta = (listing.preorderMeta as Partial<PreorderListingMeta> | undefined) || {};
    setPreorderMeta({
      sourcingStatus: 'not_yet_ordered',
      photoKind: 'supplier_reference',
      estimatedDeliveryUnit: 'days',
      estimatedDeliveryMin: existingMeta.estimatedDeliveryMin ?? existingMeta.estimatedDeliveryDaysMin ?? 10,
      estimatedDeliveryMax: existingMeta.estimatedDeliveryMax ?? existingMeta.estimatedDeliveryDaysMax ?? 17,
      ...existingMeta,
    });
    setReason('');
    setError(null);
    setSuccess(null);

    const token = getAuthSessionToken();
    fetch('/api/vendor/operating-profile', {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setOperatingProfile({
            canPublishPreorder: Boolean(data.canPublishPreorder),
            cannotPublishReason: data.cannotPublishReason || null,
          });
        }
      })
      .catch(() => undefined);
  }, [listing]);

  const loadHistory = async (listingId: string) => {
    setLoadingHistory(true);
    try {
      const token = getAuthSessionToken();
      const res = await fetch(`/api/vendor/listings/${listingId}/history`, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (res.ok && Array.isArray(json.history)) {
        setHistory(json.history);
      } else {
        setError(json?.error || 'Could not load listing change history.');
      }
    } catch {
      setError('Network error while loading change history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (listing && tab === 'history') {
      void loadHistory(listing.id);
    }
  }, [listing, tab]);

  if (!listing) return null;

  const catCheck = validateCategoryAttributes(
    listing.category,
    categoryAttributes,
    conditionType
  );

  const handleSave = async () => {
    setError(null);
    setSuccess(null);
    const numPrice = Math.round(Number(priceNaira));
    const numStock = Math.round(Number(stockQuantity));
    if (!Number.isFinite(numPrice) || numPrice < 100) {
      setError('Enter a valid price of at least ₦100.');
      return;
    }
    if (!Number.isFinite(numStock) || numStock < 0) {
      setError('Stock quantity cannot be negative.');
      return;
    }
    if (Object.keys(categoryAttributes).length > 0 && !catCheck.valid) {
      setError(catCheck.errors.join(' '));
      return;
    }
    let preorderMetaToSave: Partial<PreorderListingMeta> | null = null;
    if (availabilityType === 'preorder') {
      const metaCheck = validatePreorderListingMeta(preorderMeta);
      if (!metaCheck.valid) {
        setError(metaCheck.errors.join(' '));
        return;
      }
      preorderMetaToSave = metaCheck.normalizedMeta || preorderMeta;
    }
    setSaving(true);
    try {
      const token = getAuthSessionToken();
      const res = await fetch(`/api/vendor/listings/${listing.id}/details`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: title.trim(),
          priceNaira: numPrice,
          stockQuantity: numStock,
          cosmeticGrade,
          conditionType,
          availabilityType,
          listingStatus,
          categoryAttributes,
          preorderMeta: availabilityType === 'preorder' ? preorderMetaToSave : null,
          reason: reason.trim() || 'Vendor listing update',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not update listing.');
        return;
      }
      setSuccess('Listing updated. Past paid order snapshots remain completely unchanged.');
      onSaved();
    } catch {
      setError('Network error while saving listing changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    const isArchived = listingStatus === 'archived';
    const endpoint = isArchived
      ? `/api/vendor/listings/${listing.id}/restore`
      : `/api/vendor/listings/${listing.id}/archive`;
    try {
      const token = getAuthSessionToken();
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          reason: reason.trim() || (isArchived ? 'Restored by vendor' : 'Archived by vendor'),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not update listing archive state.');
        return;
      }
      setListingStatus(isArchived ? 'active' : 'archived');
      setSuccess(isArchived ? 'Listing restored to Active.' : 'Listing archived safely.');
      onSaved();
    } catch {
      setError('Network error while changing archive status.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-[#EAE6F0] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EAE6F0] bg-[#FAF8F4]">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-[#24212B] truncate">
              Manage Listing Details &amp; History
            </h3>
            <p className="text-[11px] text-[#716B7B] truncate">
              {listing.title} · {listing.category.replace(/_/g, ' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-xl hover:bg-white text-[#716B7B] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-5 pt-3 border-b border-[#EAE6F0]">
          <button
            type="button"
            data-testid="listing-edit-tab-details"
            onClick={() => setTab('edit')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'edit'
                ? 'border-[#A981FF] text-[#24212B]'
                : 'border-transparent text-[#716B7B] hover:text-[#24212B]'
            }`}
          >
            Edit Specs &amp; Stock
          </button>
          <button
            type="button"
            data-testid="listing-edit-tab-history"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'history'
                ? 'border-[#A981FF] text-[#24212B]'
                : 'border-transparent text-[#716B7B] hover:text-[#24212B]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Change History
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-[#D9534F]/40 bg-[#D9534F]/5 p-3 text-[#D9534F]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          {tab === 'edit' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#24212B] mb-1">Listing Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs text-[#24212B]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#24212B] mb-1">Price (₦)</label>
                  <input
                    type="number"
                    min={100}
                    data-testid="listing-edit-price-input"
                    value={priceNaira}
                    onChange={(e) => setPriceNaira(e.target.value)}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs text-[#24212B]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#24212B] mb-1">Stock Quantity</label>
                  <input
                    type="number"
                    min={0}
                    data-testid="listing-edit-stock-input"
                    value={stockQuantity}
                    onChange={(e) => setStockQuantity(e.target.value)}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs text-[#24212B]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#24212B] mb-1">Condition Classification</label>
                  <select
                    value={conditionType}
                    onChange={(e) => setConditionType(e.target.value as ConditionClassification)}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs bg-white text-[#24212B]"
                  >
                    {CONDITION_CLASSIFICATIONS.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#24212B] mb-1">Cosmetic Grade</label>
                  <select
                    value={cosmeticGrade}
                    onChange={(e) => setCosmeticGrade(e.target.value as CosmeticGrade)}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs bg-white text-[#24212B]"
                  >
                    <option value="Grade A">Grade A (Excellent)</option>
                    <option value="Grade B">Grade B (Very Good)</option>
                    <option value="Grade C">Grade C (Good)</option>
                    <option value="Grade D">Grade D (Fair / Heavy Wear)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#24212B] mb-1">Availability Mode</label>
                  <select
                    value={availabilityType}
                    onChange={(e) => setAvailabilityType(e.target.value as 'ready_stock' | 'preorder')}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs bg-white text-[#24212B]"
                  >
                    <option value="ready_stock">Ready Stock</option>
                    <option value="preorder">Preorder Sourcing</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#24212B] mb-1">Listing Status</label>
                  <select
                    value={listingStatus}
                    onChange={(e) => setListingStatus(e.target.value as any)}
                    className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs bg-white text-[#24212B]"
                  >
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <PreorderListingFields
                enabled={availabilityType === 'preorder'}
                canPublishPreorder={Boolean(operatingProfile?.canPublishPreorder)}
                cannotPublishReason={operatingProfile?.cannotPublishReason}
                priceNaira={Number(priceNaira || 0)}
                dispatchLocationLabel={listing.sellerState || undefined}
                meta={preorderMeta}
                onChange={setPreorderMeta}
                onAcceptAgreement={() => setShowPreorderPolicy(true)}
              />

              <div className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-3 space-y-2">
                <div className="font-bold text-[#24212B]">Category Specifications</div>
                <CategoryAttributeFields
                  category={listing.category}
                  values={categoryAttributes}
                  onChange={setCategoryAttributes}
                  validationErrors={Object.keys(categoryAttributes).length > 0 ? catCheck.errors : []}
                  validationWarnings={catCheck.warnings}
                />
              </div>

              <div>
                <label className="block font-semibold text-[#24212B] mb-1">
                  Reason for Change (recorded in audit history)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Updated stock count after Lagos arrival"
                  className="w-full rounded-xl border border-[#EAE6F0] px-3 py-2 text-xs text-[#24212B]"
                />
              </div>
            </div>
          ) : loadingHistory ? (
            <div className="py-8 text-center text-[#716B7B]">Loading change history...</div>
          ) : history.length === 0 ? (
            <div className="py-8 text-center text-[#716B7B]">
              No edits recorded yet for this listing.
            </div>
          ) : (
            <div className="space-y-2.5">
              {history.map((h) => (
                <div key={h.id} className="rounded-xl border border-[#EAE6F0] bg-[#FAF8F4] p-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#24212B] capitalize">
                      {h.changeType.replace(/_/g, ' ')} · {h.changedByRole}
                    </span>
                    <span className="text-[11px] text-[#716B7B]">
                      {new Date(h.createdAt).toLocaleString('en-NG')}
                    </span>
                  </div>
                  {h.reason && <p className="text-[#4A4356]">{h.reason}</p>}
                  <div className="text-[11px] text-[#716B7B]">
                    Fields: {(h.changedFields || []).join(', ') || '—'}
                    {h.appliesToFutureOrdersOnly ? ' · Past order snapshots preserved' : ''}
                  </div>
                  {h.afterSummary?.priceNaira !== undefined && (
                    <div className="text-[11px] text-[#5E3AB8] font-medium">
                      Price: {h.beforeSummary?.priceNaira ? formatNaira(Number(h.beforeSummary.priceNaira)) : '—'} → {formatNaira(Number(h.afterSummary.priceNaira))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[#EAE6F0] bg-[#FAF8F4]">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleArchiveToggle()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EAE6F0] bg-white hover:bg-[#F5F0FF] text-[#24212B] font-semibold text-xs disabled:opacity-50"
          >
            {listingStatus === 'archived' ? (
              <>
                <RotateCcw className="w-3.5 h-3.5" /> Restore Listing
              </>
            ) : (
              <>
                <Archive className="w-3.5 h-3.5" /> Archive Listing
              </>
            )}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#4A4356] font-semibold text-xs"
            >
              Close
            </button>
            {tab === 'edit' && (
              <button
                type="button"
                disabled={saving}
                data-testid="listing-edit-save-btn"
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold text-xs disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            )}
          </div>
        </div>
      </div>

      <PreorderPolicyModal
        isOpen={showPreorderPolicy}
        policyType="vendor"
        onClose={() => setShowPreorderPolicy(false)}
        onAccepted={() => {
          const token = getAuthSessionToken();
          fetch('/api/vendor/operating-profile', {
            credentials: 'include',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (data) {
                setOperatingProfile({
                  canPublishPreorder: Boolean(data.canPublishPreorder),
                  cannotPublishReason: data.cannotPublishReason || null,
                });
              }
            })
            .catch(() => undefined);
        }}
      />
    </div>
  );
};
