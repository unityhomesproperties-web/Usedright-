import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  Camera,
  CheckCircle2,
  AlertOctagon,
  Layers,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  Category,
  CosmeticGrade,
  DeviceListing,
  ForeignUseEvidenceBatch,
  PlatformConfig,
  ReplacedBodyComponent,
  ReplacedBodyPartOrigin,
  VendorStorefront,
} from '../../types/marketplace';
import {
  BulkDeviceUnitDraft,
  buildGroupedListingFromBulkUnits,
  CENTRAL_PARENT_MODELS,
  CentralModelTemplate,
  createEmptyUnitDraft,
  generateReviewedCombinationDrafts,
  GroupedParentDraft,
  validateBulkUnitMatrix,
} from '../../utils/vendorBulk';
import { PLAIN_ENGLISH_ISSUE_PRESETS } from '../../utils/simpleEnglish';
import { buildAutoPopulatedCategorySpecs, formatCustomerConditionLabel } from '../../utils/deviceSpecs';
import { getCategoryVariantProfile } from '../../utils/productConfig';
import { SmartImage } from '../common/SmartImage';

interface VendorBulkListingWizardProps {
  vendor: VendorStorefront;
  platformConfig: PlatformConfig;
  evidenceBatches: ForeignUseEvidenceBatch[];
  onPublishGroupedListing: (listing: DeviceListing) => void;
  onCancel: () => void;
}

export const VendorBulkListingWizard: React.FC<VendorBulkListingWizardProps> = ({
  vendor,
  platformConfig,
  evidenceBatches,
  onPublishGroupedListing,
  onCancel,
}) => {
  const [selectedTemplate, setSelectedTemplate] = useState<CentralModelTemplate>(
    CENTRAL_PARENT_MODELS[0]
  );
  const [useCustomModel, setUseCustomModel] = useState(false);

  const [parentDraft, setParentDraft] = useState<GroupedParentDraft>({
    category: CENTRAL_PARENT_MODELS[0].category,
    brand: CENTRAL_PARENT_MODELS[0].brand,
    model: CENTRAL_PARENT_MODELS[0].model,
    modelYear: CENTRAL_PARENT_MODELS[0].modelYear,
    yearMade: CENTRAL_PARENT_MODELS[0].modelYear,
    sourceCountry: 'United States',
    batchReference: evidenceBatches[0]?.batchNumber || 'US-BATCH-2026-041',
    overview: '',
    warrantyDays: 30,
  });

  const [units, setUnits] = useState<BulkDeviceUnitDraft[]>([
    createEmptyUnitDraft(CENTRAL_PARENT_MODELS[0], 0),
  ]);
  const [colorImages, setColorImages] = useState<Record<string, string[]>>({});
  const [colorPhotoUrlDraft, setColorPhotoUrlDraft] = useState<Record<string, string>>({});
  const [customColorNameDraft, setCustomColorNameDraft] = useState('');
  const [showMatrixGenerator, setShowMatrixGenerator] = useState(false);
  const [matrixColors, setMatrixColors] = useState<string[]>(
    CENTRAL_PARENT_MODELS[0].colorOptions.slice(0, 2).map((c) => c.name)
  );
  const [matrixSecondaries, setMatrixSecondaries] = useState<string[]>(
    CENTRAL_PARENT_MODELS[0].storageOptions.slice(0, 2)
  );
  const [matrixRams, setMatrixRams] = useState<string[]>(['16GB', '32GB']);
  const [matrixGrades, setMatrixGrades] = useState<CosmeticGrade[]>(['Grade A', 'Grade B']);
  const [matrixBasePrice, setMatrixBasePrice] = useState<number>(480000);
  const [matrixNeedsReview, setMatrixNeedsReview] = useState(false);
  const [matrixReviewedConfirmed, setMatrixReviewedConfirmed] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const [isCustomised, setIsCustomised] = useState(false);
  const [origManufacturer, setOrigManufacturer] = useState('Apple');
  const [origModel, setOrigModel] = useState('');
  const [requestedFinish, setRequestedFinish] = useState('');
  const [modifiedParts, setModifiedParts] = useState('Rear housing / custom outer shell');
  const [originalPartsRetained, setOriginalPartsRetained] = useState('Logic board, Face ID, display & cameras');
  const [warrantyImpactNotes, setWarrantyImpactNotes] = useState(
    'Original manufacturer warranty no longer applies; vendor workmanship warranty applies.'
  );
  const [customDisclosureStatement, setCustomDisclosureStatement] = useState('');

  const [isBodyReplaced, setIsBodyReplaced] = useState(false);
  const [replacedComponents, setReplacedComponents] = useState<ReplacedBodyComponent[]>(['rear_housing']);
  const [partOrigin, setPartOrigin] = useState<ReplacedBodyPartOrigin>('Aftermarket');
  const [evidenceAvailable, setEvidenceAvailable] = useState(true);
  const [affectsAccessoryFit, setAffectsAccessoryFit] = useState(false);
  const [bodyDisclosureSummary, setBodyDisclosureSummary] = useState('');
  const [bodyLimitations, setBodyLimitations] = useState('');

  const activeCategories = platformConfig.categories.filter((c) => c.enabled);

  const toggleReplacedComponent = (comp: ReplacedBodyComponent) => {
    setReplacedComponents((prev) =>
      prev.includes(comp) ? (prev.length > 1 ? prev.filter((c) => c !== comp) : prev) : [...prev, comp]
    );
  };

  const handleSelectParentTemplate = (tpl: CentralModelTemplate) => {
    setSelectedTemplate(tpl);
    setUseCustomModel(false);
    setParentDraft((prev) => ({
      ...prev,
      category: tpl.category,
      brand: tpl.brand,
      model: tpl.model,
      modelYear: tpl.modelYear,
      yearMade: tpl.modelYear,
    }));
    setUnits([createEmptyUnitDraft(tpl, 0)]);
    setColorImages({});
    setColorPhotoUrlDraft({});
    setMatrixColors(tpl.colorOptions.slice(0, 2).map((c) => c.name));
    setMatrixSecondaries(
      tpl.category === 'smartwatches'
        ? ['49mm', '45mm']
        : tpl.category === 'audio'
        ? ['USB-C MagSafe Case', 'Lightning MagSafe Case']
        : tpl.storageOptions.slice(0, 2)
    );
    setMatrixBasePrice(
      tpl.category === 'laptops' ? 880000 : tpl.category === 'audio' ? 195000 : 420000
    );
    setMatrixNeedsReview(false);
    setMatrixReviewedConfirmed(false);
    setErrors([]);
  };

  const handleAddAnotherDevice = () => {
    setUnits((prev) => [
      ...prev,
      createEmptyUnitDraft(useCustomModel ? undefined : selectedTemplate, prev.length),
    ]);
  };

  const handleDuplicateUnit = (unit: BulkDeviceUnitDraft) => {
    setUnits((prev) => [
      ...prev,
      {
        ...unit,
        id: `unit-dup-${Date.now()}-${prev.length}`,
        imeiOrSerial: '',
      },
    ]);
  };

  const handleRemoveUnit = (id: string) => {
    if (units.length <= 1) return;
    setUnits((prev) => prev.filter((u) => u.id !== id));
  };

  const updateUnit = (id: string, patch: Partial<BulkDeviceUnitDraft>) => {
    setUnits((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));
  };

  const toggleUnitFault = (id: string, faultLabel: string) => {
    setUnits((prev) =>
      prev.map((u) => {
        if (u.id !== id) return u;
        const exists = u.disclosedFaults.includes(faultLabel);
        return {
          ...u,
          disclosedFaults: exists
            ? u.disclosedFaults.filter((f) => f !== faultLabel)
            : [...u.disclosedFaults, faultLabel],
        };
      })
    );
  };

  const handlePhotoUpload = (
    unitId: string,
    slot: 'front' | 'back' | 'sides' | 'defect',
    file?: File
  ) => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setErrors(['Each device photo must be 4MB or smaller.']);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setUnits((prev) =>
        prev.map((u) =>
          u.id === unitId
            ? {
                ...u,
                photos: { ...u.photos, [slot]: dataUrl },
              }
            : u
        )
      );
    };
    reader.readAsDataURL(file);
  };

  const addColorGalleryUrl = (colorName: string, url: string) => {
    const clean = url.trim();
    if (!clean) return;
    setColorImages((prev) => {
      const existing = prev[colorName] || [];
      if (existing.includes(clean)) return prev;
      return { ...prev, [colorName]: [...existing, clean] };
    });
  };

  const removeColorGalleryUrl = (colorName: string, url: string) => {
    setColorImages((prev) => {
      const nextList = (prev[colorName] || []).filter((item) => item !== url);
      const copy = { ...prev };
      if (nextList.length > 0) {
        copy[colorName] = nextList;
      } else {
        delete copy[colorName];
      }
      return copy;
    });
  };

  const handleGenerateMatrixForReview = () => {
    const generated = generateReviewedCombinationDrafts({
      category: parentDraft.category,
      colors: matrixColors,
      secondaryOptions: matrixSecondaries,
      rams: parentDraft.category === 'laptops' ? matrixRams : undefined,
      grades: matrixGrades,
      basePrice: Math.max(1000, matrixBasePrice),
      colorImages,
      template: useCustomModel ? undefined : selectedTemplate,
    });
    setUnits(generated);
    setMatrixNeedsReview(true);
    setMatrixReviewedConfirmed(false);
    setShowMatrixGenerator(false);
    setErrors([]);
  };

  const submitWithStatus = (targetStatus: 'Active' | 'Draft') => {
    if (targetStatus === 'Active' && matrixNeedsReview && !matrixReviewedConfirmed) {
      setErrors([
        'Review and confirm all matrix-generated combinations, stock quantities, and Naira prices before publishing.',
      ]);
      return;
    }

    const resolvedOrigModel = (origModel || parentDraft.model).trim();
    const resolvedOrigMfr = (origManufacturer || parentDraft.brand).trim();
    const enrichedDraft: GroupedParentDraft = {
      ...parentDraft,
      status: targetStatus,
      colorImages: Object.keys(colorImages).length > 0 ? colorImages : undefined,
      templateRef: useCustomModel ? undefined : selectedTemplate,
      isCustomised,
      customisationSpec: isCustomised
        ? {
            originalManufacturer: resolvedOrigMfr,
            originalModel: resolvedOrigModel,
            requestedFinish: requestedFinish.trim() || 'Custom Finish',
            modifiedParts: modifiedParts.split(',').map((s) => s.trim()).filter(Boolean),
            originalPartsRetained: originalPartsRetained.split(',').map((s) => s.trim()).filter(Boolean),
            warrantyImpactNotes: warrantyImpactNotes.trim(),
            disclosureStatement:
              customDisclosureStatement.trim() ||
              `Customised ${resolvedOrigMfr} ${resolvedOrigModel} (${requestedFinish.trim() || 'Custom Finish'}).`,
          }
        : undefined,
      isBodyReplaced,
      replacedBodySpec: isBodyReplaced
        ? {
            hasReplacedBody: true,
            replacedComponents,
            partOrigin,
            evidenceAvailable,
            affectsStandardAccessoryFit: affectsAccessoryFit,
            disclosureSummary:
              bodyDisclosureSummary.trim() ||
              `Body replacement disclosed (${replacedComponents.join(', ')}, ${partOrigin} parts).`,
            limitations: bodyLimitations.trim() || undefined,
          }
        : undefined,
    };

    const check = validateBulkUnitMatrix(enrichedDraft, units, platformConfig);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }
    setErrors([]);
    const grouped = buildGroupedListingFromBulkUnits(
      enrichedDraft,
      units,
      vendor,
      useCustomModel ? undefined : selectedTemplate
    );
    const autoSpecs = buildAutoPopulatedCategorySpecs({
      category: grouped.category,
      brand: grouped.brand,
      model: grouped.model,
      title: grouped.title,
      storage: grouped.storage,
      ram: grouped.ram,
      color: grouped.color,
      modelYear: grouped.modelYear,
      yearMade: grouped.yearMade,
      operatingSystem: grouped.operatingSystem,
      processor: grouped.processor,
      screenSize: grouped.screenSize,
      simStatus: grouped.simStatus,
      isWifiOnly: grouped.isWifiOnly,
      categorySpecs: grouped.categorySpecs,
    });
    onPublishGroupedListing({
      ...grouped,
      categorySpecs: {
        ...autoSpecs,
        ...(grouped.categorySpecs || {}),
      },
      screenSize: grouped.screenSize || autoSpecs['Screen Size'],
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitWithStatus('Active');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-6 text-xs"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAE6F0]">
        <div>
          <h3 className="text-base font-semibold text-[#211B2B] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#A981FF]" />
            Grouped Model & Bulk Unit Upload
          </h3>
          <p className="text-[#716B7B] mt-0.5">
            Select a parent model once, then add every individual device with its own grade, battery %, component test status, faults, price, IMEI, and actual photos.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-xl border border-[#EAE6F0] text-[#4A4356] hover:border-[#A981FF] font-medium"
        >
          Cancel
        </button>
      </div>

      {/* STEP 1: SELECT PARENT MODEL ONCE */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-[#211B2B] text-sm">
            Step 1: Select Parent Model (Central Catalogue)
          </div>
          <button
            type="button"
            onClick={() => setUseCustomModel((v) => !v)}
            className="text-xs font-medium text-[#A981FF] hover:underline"
          >
            {useCustomModel ? '← Choose from Central Catalogue' : 'Enter Custom Model Instead'}
          </button>
        </div>

        {!useCustomModel ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {CENTRAL_PARENT_MODELS.map((tpl) => {
              const active = selectedTemplate.id === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectParentTemplate(tpl)}
                  className={`p-2.5 rounded-xl border text-left transition-all flex flex-col gap-2 ${
                    active
                      ? 'border-2 border-[#A981FF] bg-[#F5F0FF]'
                      : 'border-[#EAE6F0] bg-[#FAF9FC] hover:border-[#A981FF]'
                  }`}
                >
                  <SmartImage
                    src={tpl.defaultImage}
                    alt={`${tpl.brand} ${tpl.model}`}
                    category={tpl.category}
                    className="w-full h-16 object-contain rounded-lg bg-white p-1"
                  />
                  <div>
                    <div className="text-[11px] text-[#716B7B]">{tpl.brand}</div>
                    <div className="text-xs font-semibold text-[#211B2B] leading-tight">
                      {tpl.model}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0]">
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Category</label>
              <select
                value={parentDraft.category}
                onChange={(e) =>
                  setParentDraft((p) => ({ ...p, category: e.target.value as Category }))
                }
                className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
              >
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Brand</label>
              <input
                type="text"
                value={parentDraft.brand}
                onChange={(e) => setParentDraft((p) => ({ ...p, brand: e.target.value }))}
                placeholder="e.g. Apple, Dell, Google"
                className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
              />
            </div>
            <div>
              <label className="block font-medium text-[#211B2B] mb-1">Parent Model</label>
              <input
                type="text"
                value={parentDraft.model}
                onChange={(e) => setParentDraft((p) => ({ ...p, model: e.target.value }))}
                placeholder="e.g. iPhone 13 Pro Max"
                className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white"
              />
            </div>
          </div>
        )}

        {/* Shared Batch & Origin Metadata */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Source Country</label>
            <input
              type="text"
              value={parentDraft.sourceCountry}
              onChange={(e) => setParentDraft((p) => ({ ...p, sourceCountry: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            />
          </div>
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">
              Import Batch Reference *
            </label>
            <input
              type="text"
              required
              value={parentDraft.batchReference}
              onChange={(e) => setParentDraft((p) => ({ ...p, batchReference: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Model Year / Made <span className="font-normal text-[#716B7B]">(Optional)</span></label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                value={parentDraft.modelYear ?? ''}
                placeholder="Optional"
                onChange={(e) =>
                  setParentDraft((p) => ({
                    ...p,
                    modelYear: e.target.value.trim() ? Number(e.target.value) : undefined,
                  }))
                }
                aria-label="Model year"
                className="px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
              <input
                type="number"
                value={parentDraft.yearMade ?? ''}
                placeholder="Optional"
                onChange={(e) =>
                  setParentDraft((p) => ({
                    ...p,
                    yearMade: e.target.value.trim() ? Number(e.target.value) : undefined,
                  }))
                }
                aria-label="Year made"
                className="px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-[#211B2B] mb-1">Warranty (Days)</label>
            <input
              type="number"
              min={7}
              value={parentDraft.warrantyDays}
              onChange={(e) =>
                setParentDraft((p) => ({ ...p, warrantyDays: Number(e.target.value) || 30 }))
              }
              className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC]"
            />
          </div>
        </div>

        {/* Device Classification (Combinable: Standard, Customised, Replaced-Body) */}
        <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3">
          <div className="font-semibold text-[#211B2B]">
            Device Classification (Select any applicable disclosures)
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 font-medium text-[#211B2B] cursor-pointer">
              <input
                type="checkbox"
                checked={!isCustomised && !isBodyReplaced}
                onChange={() => {
                  setIsCustomised(false);
                  setIsBodyReplaced(false);
                }}
                className="accent-[#A981FF]"
              />
              <span>Standard Pre-Owned</span>
            </label>
            <label className="inline-flex items-center gap-2 font-medium text-[#211B2B] cursor-pointer">
              <input
                type="checkbox"
                data-testid="bulk-toggle-customised"
                checked={isCustomised}
                onChange={(e) => setIsCustomised(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Customised Device</span>
            </label>
            <label className="inline-flex items-center gap-2 font-medium text-[#211B2B] cursor-pointer">
              <input
                type="checkbox"
                data-testid="bulk-toggle-body-replaced"
                checked={isBodyReplaced}
                onChange={(e) => setIsBodyReplaced(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>Replaced-Body Device</span>
            </label>
          </div>

          {isCustomised && (
            <div className="p-3 rounded-xl bg-white border border-[#D0BCFC] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Original Manufacturer *</label>
                <input
                  type="text"
                  value={origManufacturer}
                  onChange={(e) => setOrigManufacturer(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Original Base Model *</label>
                <input
                  type="text"
                  value={origModel}
                  onChange={(e) => setOrigModel(e.target.value)}
                  placeholder={parentDraft.model}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Custom Finish / Style *</label>
                <input
                  type="text"
                  value={requestedFinish}
                  onChange={(e) => setRequestedFinish(e.target.value)}
                  placeholder="e.g. Titanium Gold Custom Shell"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Honest Customer Disclosure *</label>
                <input
                  type="text"
                  value={customDisclosureStatement}
                  onChange={(e) => setCustomDisclosureStatement(e.target.value)}
                  placeholder="State clearly what original hardware is inside and what outer shell/finish was applied."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
              </div>
            </div>
          )}

          {isBodyReplaced && (
            <div className="p-3 rounded-xl bg-white border-2 border-[#24212B]/30 space-y-2.5">
              <div className="font-semibold text-[#211B2B]">Mandatory Body Replacement Disclosure</div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'front_frame', label: 'Front Frame' },
                    { id: 'rear_housing', label: 'Rear Housing' },
                    { id: 'back_cover', label: 'Back Cover' },
                    { id: 'full_body', label: 'Full Body Housing' },
                  ] as Array<{ id: ReplacedBodyComponent; label: string }>
                ).map((comp) => (
                  <label
                    key={comp.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={replacedComponents.includes(comp.id)}
                      onChange={() => toggleReplacedComponent(comp.id)}
                      className="accent-[#A981FF]"
                    />
                    <span>{comp.label}</span>
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-[#211B2B] mb-1">Part Origin *</label>
                  <select
                    value={partOrigin}
                    onChange={(e) => setPartOrigin(e.target.value as ReplacedBodyPartOrigin)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                  >
                    <option value="Original">Original OEM Part</option>
                    <option value="Aftermarket">Aftermarket Replacement</option>
                    <option value="Unknown">Unknown Origin</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evidenceAvailable}
                    onChange={(e) => setEvidenceAvailable(e.target.checked)}
                    className="accent-[#A981FF]"
                  />
                  <span>Repair / conversion evidence available</span>
                </label>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={affectsAccessoryFit}
                    onChange={(e) => setAffectsAccessoryFit(e.target.checked)}
                    className="accent-[#A981FF]"
                  />
                  <span>Affects standard case / accessory fit</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={bodyDisclosureSummary}
                  onChange={(e) => setBodyDisclosureSummary(e.target.value)}
                  placeholder="Body replacement summary (e.g. Rear housing swapped with OEM pull)"
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
                <input
                  type="text"
                  value={bodyLimitations}
                  onChange={(e) => setBodyLimitations(e.target.value)}
                  placeholder="Limitations (e.g. Water resistance reseal not factory-rated)"
                  className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0]"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PER-COLOUR GALLERY IMAGES (NO MIXING BETWEEN COLOURS) */}
      <div className="p-4 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[#211B2B]">
              Colour-Specific Gallery Images (Strict Per-Colour Mapping)
            </div>
            <p className="text-[#716B7B] text-[11px]">
              Upload or link dedicated photos per colour. When customers pick a colour on the product page, the main photo and gallery switch cleanly to that colour&apos;s images.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={customColorNameDraft}
              onChange={(e) => setCustomColorNameDraft(e.target.value)}
              placeholder="Add colour swatch..."
              className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-white text-[11px]"
            />
            <button
              type="button"
              onClick={() => {
                const c = customColorNameDraft.trim();
                if (!c) return;
                setColorImages((prev) => ({ ...prev, [c]: prev[c] || [] }));
                setCustomColorNameDraft('');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#24212B] text-white text-[11px] font-semibold"
            >
              + Add Colour
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Array.from(
            new Set([
              ...units.map((u) => u.color),
              ...Object.keys(colorImages),
              ...(!useCustomModel ? selectedTemplate.colorOptions.map((c) => c.name) : []),
            ].filter(Boolean))
          ).map((colorName) => {
            const imgs = colorImages[colorName] || [];
            return (
              <div
                key={colorName}
                className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#211B2B]">{colorName}</span>
                  <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5F0FF] border border-[#D0BCFC] text-[#211B2B] text-[11px] font-medium hover:border-[#A981FF]">
                    <Upload className="w-3 h-3 text-[#A981FF]" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) addColorGalleryUrl(colorName, URL.createObjectURL(f));
                      }}
                    />
                  </label>
                </div>

                {imgs.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {imgs.map((imgUrl, i) => (
                      <div key={`${colorName}-${i}`} className="relative group">
                        <img
                          src={imgUrl}
                          alt={`${colorName} view ${i + 1}`}
                          className="w-12 h-12 rounded-lg object-cover border border-[#EAE6F0]"
                        />
                        <button
                          type="button"
                          aria-label={`Remove ${colorName} image ${i + 1}`}
                          onClick={() => removeColorGalleryUrl(colorName, imgUrl)}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#24212B] text-white text-[10px] flex items-center justify-center"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#716B7B]">
                    No dedicated gallery image yet — fallback notice shows to buyers if omitted.
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={colorPhotoUrlDraft[colorName] || ''}
                    onChange={(e) =>
                      setColorPhotoUrlDraft((prev) => ({
                        ...prev,
                        [colorName]: e.target.value,
                      }))
                    }
                    placeholder={`Paste image URL for ${colorName}...`}
                    className="flex-1 px-2 py-1 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const draft = colorPhotoUrlDraft[colorName] || '';
                      addColorGalleryUrl(colorName, draft);
                      setColorPhotoUrlDraft((prev) => ({ ...prev, [colorName]: '' }));
                    }}
                    className="px-2 py-1 rounded-lg border border-[#D0BCFC] bg-[#F5F0FF] text-[#211B2B] text-[11px] font-medium"
                  >
                    Add URL
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* STEP 2: INDIVIDUAL DEVICE MATRIX */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[#211B2B] text-sm">
              Step 2: Individual Configuration &amp; Device Matrix ({units.length} config
              {units.length === 1 ? '' : 's'} under {parentDraft.brand} {parentDraft.model})
            </div>
            <p className="text-[#716B7B]">
              Active category axes:{' '}
              {getCategoryVariantProfile(parentDraft.category)
                .map((a) => a.shortLabel)
                .join(' → ')}
              . Disclose component status &amp; stock separately per configuration.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="bulk-toggle-matrix-generator"
              onClick={() => setShowMatrixGenerator((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D0BCFC] bg-white text-[#24212B] font-semibold hover:border-[#A981FF]"
            >
              <Layers className="w-3.5 h-3.5 text-[#A981FF]" />
              {showMatrixGenerator ? 'Close Matrix Generator' : 'Generate Combinations for Review'}
            </button>
            <button
              type="button"
              onClick={handleAddAnotherDevice}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F5F0FF] border border-[#A981FF] text-[#211B2B] font-semibold hover:bg-[#EAE1FF]"
            >
              <Plus className="w-4 h-4 text-[#A981FF]" />
              Add Configuration
            </button>
          </div>
        </div>

        {showMatrixGenerator && (
          <div className="p-4 rounded-2xl bg-[#F5F0FF] border border-[#A981FF] space-y-3">
            <div className="font-semibold text-[#24212B]">
              Controlled Combination Generator (Generated rows start at 0 stock until you review them)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Colours</label>
                <div className="flex flex-wrap gap-1.5">
                  {(useCustomModel
                    ? ['Space Black', 'Silver', 'Deep Purple', 'Blue']
                    : selectedTemplate.colorOptions.map((c) => c.name)
                  ).map((c) => {
                    const active = matrixColors.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          setMatrixColors((prev) =>
                            prev.includes(c)
                              ? prev.length > 1
                                ? prev.filter((x) => x !== c)
                                : prev
                              : [...prev, c]
                          )
                        }
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium ${
                          active
                            ? 'bg-[#24212B] text-white border-[#24212B]'
                            : 'bg-white text-[#24212B] border-[#EAE6F0]'
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#211B2B] mb-1">
                  {parentDraft.category === 'smartwatches'
                    ? 'Case Sizes'
                    : parentDraft.category === 'audio'
                    ? 'Editions'
                    : 'Storage Tiers'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(parentDraft.category === 'smartwatches'
                    ? ['41mm', '45mm', '49mm']
                    : parentDraft.category === 'audio'
                    ? ['USB-C MagSafe Case', 'Lightning MagSafe Case']
                    : useCustomModel
                    ? ['128GB', '256GB', '512GB']
                    : selectedTemplate.storageOptions
                  ).map((sec) => {
                    const active = matrixSecondaries.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          setMatrixSecondaries((prev) =>
                            prev.includes(sec)
                              ? prev.length > 1
                                ? prev.filter((x) => x !== sec)
                                : prev
                              : [...prev, sec]
                          )
                        }
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium ${
                          active
                            ? 'bg-[#A981FF] text-white border-[#A981FF]'
                            : 'bg-white text-[#24212B] border-[#EAE6F0]'
                        }`}
                      >
                        {sec}
                      </button>
                    );
                  })}
                </div>
              </div>

              {parentDraft.category === 'laptops' && (
                <div>
                  <label className="block font-medium text-[#211B2B] mb-1">RAM Tiers</label>
                  <div className="flex flex-wrap gap-1.5">
                    {['8GB', '16GB', '32GB', '64GB'].map((r) => {
                      const active = matrixRams.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() =>
                            setMatrixRams((prev) =>
                              prev.includes(r)
                                ? prev.length > 1
                                  ? prev.filter((x) => x !== r)
                                  : prev
                                : [...prev, r]
                            )
                          }
                          className={`px-2 py-1 rounded-lg border text-[11px] font-medium ${
                            active
                              ? 'bg-[#24212B] text-white border-[#24212B]'
                              : 'bg-white text-[#24212B] border-[#EAE6F0]'
                          }`}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-medium text-[#211B2B] mb-1">Conditions &amp; Base Price (₦)</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {(['Grade A', 'Grade B', 'Grade C'] as CosmeticGrade[]).map((g) => {
                    const active = matrixGrades.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() =>
                          setMatrixGrades((prev) =>
                            prev.includes(g)
                              ? prev.length > 1
                                ? prev.filter((x) => x !== g)
                                : prev
                              : [...prev, g]
                          )
                        }
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium ${
                          active
                            ? 'bg-[#24212B] text-white border-[#24212B]'
                            : 'bg-white text-[#24212B] border-[#EAE6F0]'
                        }`}
                      >
                        {formatCustomerConditionLabel(g)} ({g})
                      </button>
                    );
                  })}
                </div>
                <input
                  type="number"
                  min={1000}
                  value={matrixBasePrice}
                  onChange={(e) => setMatrixBasePrice(Number(e.target.value) || 0)}
                  aria-label="Matrix base price in Naira"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#D0BCFC] bg-white font-semibold"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                data-testid="bulk-generate-matrix-btn"
                onClick={handleGenerateMatrixForReview}
                className="px-4 py-2 rounded-xl bg-[#24212B] text-white font-semibold hover:bg-[#3A3545]"
              >
                Populate Un-Stocked Rows for Review
              </button>
            </div>
          </div>
        )}

        {matrixNeedsReview && (
          <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#F59E0B] flex flex-wrap items-center justify-between gap-2 text-[#24212B]">
            <span>
              Matrix rows start at <strong>0 stock</strong>. Set real stock quantities, delete any combination you do not sell, and confirm review below.
            </span>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                data-testid="bulk-matrix-review-confirm"
                checked={matrixReviewedConfirmed}
                onChange={(e) => setMatrixReviewedConfirmed(e.target.checked)}
                className="accent-[#A981FF]"
              />
              <span>I have reviewed all generated combinations, prices, and stock quantities</span>
            </label>
          </div>
        )}

        <div className="space-y-4">
          {units.map((unit, idx) => {
            const cat = (parentDraft.category || 'phones').toLowerCase();
            const storageList = useCustomModel
              ? ['64GB', '128GB', '256GB', '512GB', '1TB', '2TB SSD']
              : selectedTemplate.storageOptions;
            const colorList = Array.from(
              new Set([
                ...(useCustomModel
                  ? ['Space Black', 'Silver', 'Deep Purple', 'Sierra Blue', 'Gold', 'White']
                  : selectedTemplate.colorOptions.map((c) => c.name)),
                ...Object.keys(colorImages),
                unit.color,
              ].filter(Boolean))
            );
            const unitSummaryParts = [
              unit.color,
              cat === 'laptops' || cat === 'tablets' ? unit.ram : undefined,
              cat !== 'smartwatches' && cat !== 'audio' ? unit.storage : undefined,
              cat === 'smartwatches' ? unit.caseSize : undefined,
              cat === 'smartwatches' ? unit.bandSize : undefined,
              cat === 'audio' ? unit.edition : undefined,
              cat === 'laptops' ? unit.processor : undefined,
              unit.grade,
            ].filter(Boolean);

            return (
              <div
                key={unit.id}
                className={`p-4 rounded-2xl border space-y-4 ${
                  unit.disabled
                    ? 'bg-[#F8F6FB] border-[#D0BCFC] opacity-75'
                    : 'bg-[#FAF9FC] border-[#EAE6F0]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#EAE6F0]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="w-6 h-6 rounded-full bg-[#A981FF] text-white text-[11px] font-semibold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="font-semibold text-[#211B2B] flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-[#A981FF]" />
                      {parentDraft.brand} {parentDraft.model} — Config #{idx + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-[#EAE6F0] text-[11px] text-[#4A4356]">
                      {unitSummaryParts.join(' · ')}
                    </span>
                    {unit.disabled && (
                      <span className="px-2 py-0.5 rounded bg-[#24212B] text-white text-[10px] font-semibold">
                        DISABLED
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <label className="inline-flex items-center gap-1 text-[11px] text-[#4A4356] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(unit.disabled)}
                        onChange={(e) => updateUnit(unit.id, { disabled: e.target.checked })}
                        className="accent-[#A981FF]"
                      />
                      <span>Disable Config</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleDuplicateUnit(unit)}
                      className="text-[#7E4EF2] hover:underline font-medium"
                    >
                      Duplicate
                    </button>
                    {units.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveUnit(unit.id)}
                        className="inline-flex items-center gap-1 text-[#D9534F] hover:underline font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {/* Category-Aware Spec & Price Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">
                      {cat === 'smartwatches' ? 'Case Finish' : 'Colour'}
                    </label>
                    <select
                      value={unit.color}
                      onChange={(e) => updateUnit(unit.id, { color: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                    >
                      {colorList.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(cat === 'laptops' || cat === 'tablets') && (
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">RAM</label>
                      <select
                        value={unit.ram || '16GB'}
                        onChange={(e) => updateUnit(unit.id, { ram: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                      >
                        {['4GB', '8GB', '16GB', '24GB', '32GB', '64GB'].map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {cat !== 'smartwatches' && cat !== 'audio' && (
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">Storage</label>
                      <select
                        value={unit.storage}
                        onChange={(e) => updateUnit(unit.id, { storage: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                      >
                        {storageList.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {cat === 'laptops' && (
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">Processor</label>
                      <input
                        type="text"
                        value={unit.processor || ''}
                        onChange={(e) => updateUnit(unit.id, { processor: e.target.value })}
                        placeholder="e.g. Apple M1 Pro / Core i7"
                        className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                      />
                    </div>
                  )}

                  {(cat === 'laptops' || cat === 'tablets') && (
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">Screen Size</label>
                      <input
                        type="text"
                        value={unit.screenSize || ''}
                        onChange={(e) => updateUnit(unit.id, { screenSize: e.target.value })}
                        placeholder={cat === 'laptops' ? '14.2-inch Liquid Retina' : '11-inch'}
                        className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                      />
                    </div>
                  )}

                  {cat === 'smartwatches' && (
                    <>
                      <div>
                        <label className="block font-medium text-[#211B2B] mb-1">Case Size</label>
                        <select
                          value={unit.caseSize || '45mm'}
                          onChange={(e) => updateUnit(unit.id, { caseSize: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                        >
                          {['40mm', '41mm', '44mm', '45mm', '46mm', '49mm'].map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-[#211B2B] mb-1">Band Size</label>
                        <select
                          value={unit.bandSize || 'M/L'}
                          onChange={(e) => updateUnit(unit.id, { bandSize: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                        >
                          {['S/M', 'M/L', 'One Size', 'Alpine Loop'].map((bs) => (
                            <option key={bs} value={bs}>
                              {bs}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-[#211B2B] mb-1">Connectivity</label>
                        <select
                          value={unit.connectivity || 'GPS + Cellular'}
                          onChange={(e) => updateUnit(unit.id, { connectivity: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                        >
                          <option value="GPS + Cellular">GPS + Cellular</option>
                          <option value="GPS Only">GPS Only</option>
                        </select>
                      </div>
                    </>
                  )}

                  {cat === 'tablets' && (
                    <div>
                      <label className="block font-medium text-[#211B2B] mb-1">Connectivity</label>
                      <select
                        value={unit.connectivity || 'Wi-Fi Only'}
                        onChange={(e) => updateUnit(unit.id, { connectivity: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                      >
                        <option value="Wi-Fi Only">Wi-Fi Only</option>
                        <option value="Wi-Fi + Cellular">Wi-Fi + Cellular</option>
                      </select>
                    </div>
                  )}

                  {cat === 'audio' && (
                    <>
                      <div>
                        <label className="block font-medium text-[#211B2B] mb-1">Edition</label>
                        <input
                          type="text"
                          value={unit.edition || ''}
                          onChange={(e) => updateUnit(unit.id, { edition: e.target.value })}
                          placeholder="e.g. USB-C MagSafe Case"
                          className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-[#211B2B] mb-1">Connectivity</label>
                        <input
                          type="text"
                          value={unit.connectivity || ''}
                          onChange={(e) => updateUnit(unit.id, { connectivity: e.target.value })}
                          placeholder="Bluetooth 5.3 Wireless"
                          className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Cosmetic Grade</label>
                    <select
                      value={unit.grade}
                      onChange={(e) =>
                        updateUnit(unit.id, { grade: e.target.value as CosmeticGrade })
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                    >
                      <option value="Grade A">Excellent (Grade A)</option>
                      <option value="Grade B">Very Good (Grade B)</option>
                      <option value="Grade C">Good (Grade C)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Price (₦) *</label>
                    <input
                      type="number"
                      min={1000}
                      required
                      value={unit.price}
                      onChange={(e) =>
                        updateUnit(unit.id, { price: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">Stock Qty</label>
                    <input
                      type="number"
                      min={0}
                      value={unit.stockQuantity}
                      onChange={(e) =>
                        updateUnit(unit.id, { stockQuantity: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-[#211B2B] mb-1">IMEI / Serial *</label>
                    <input
                      type="text"
                      required
                      value={unit.imeiOrSerial}
                      onChange={(e) => updateUnit(unit.id, { imeiOrSerial: e.target.value })}
                      placeholder="358911240..."
                      className="w-full px-2.5 py-2 rounded-xl border border-[#EAE6F0] bg-white font-mono"
                    />
                  </div>
                </div>

                {/* Separate Component Functional Status */}
                <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2.5">
                  <div className="font-semibold text-[#211B2B] text-[11px] uppercase tracking-wide">
                    Component Functional Status (Separate from Cosmetic Grade)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#716B7B] mb-1">
                        Battery Health (%)
                      </label>
                      <input
                        type="number"
                        min={50}
                        max={100}
                        value={unit.batteryHealth}
                        onChange={(e) =>
                          updateUnit(unit.id, { batteryHealth: Number(e.target.value) || 85 })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                      />
                    </div>
                    {cat === 'laptops' && (
                      <div>
                        <label className="block text-[11px] text-[#716B7B] mb-1">
                          Battery Cycles
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={3000}
                          value={unit.batteryCycles ?? 0}
                          onChange={(e) =>
                            updateUnit(unit.id, {
                              batteryCycles: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] text-[#716B7B] mb-1">Screen</label>
                      <select
                        value={unit.screenStatus}
                        onChange={(e) =>
                          updateUnit(unit.id, { screenStatus: e.target.value as any })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                      >
                        <option value="Original, verified">Original, verified</option>
                        <option value="Replaced OEM">Replaced OEM</option>
                        <option value="Replaced Aftermarket">Replaced Aftermarket</option>
                        <option value="Minor Dead Pixels">Minor Dead Pixels</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#716B7B] mb-1">
                        Face ID / Biometrics
                      </label>
                      <select
                        value={unit.biometricStatus}
                        onChange={(e) =>
                          updateUnit(unit.id, { biometricStatus: e.target.value as any })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                      >
                        <option value="Working">Working</option>
                        <option value="Not working">Not working</option>
                        <option value="Not applicable">Not applicable</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#716B7B] mb-1">Cameras</label>
                      <select
                        value={unit.cameraStatus}
                        onChange={(e) =>
                          updateUnit(unit.id, { cameraStatus: e.target.value as any })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                      >
                        <option value="Working">Working</option>
                        <option value="Faulty">Faulty</option>
                        <option value="Not working">Not working</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#716B7B] mb-1">
                        SIM / Network Lock
                      </label>
                      <select
                        value={unit.simStatus}
                        onChange={(e) => updateUnit(unit.id, { simStatus: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC]"
                      >
                        <option value="Unlocked (Physical + eSIM)">Unlocked (Physical + eSIM)</option>
                        <option value="Unlocked (eSIM Only)">Unlocked (eSIM Only)</option>
                        <option value="Carrier Locked">Carrier Locked</option>
                        <option value="SIM Not Working (Wi-Fi Only)">SIM Not Working (Wi-Fi Only)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Disclosed Faults & Repairs */}
                <div className="p-3 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] space-y-2">
                  <div className="font-semibold text-[#C53030] flex items-center gap-1.5">
                    <AlertOctagon className="w-3.5 h-3.5" />
                    Disclosed Faults / Repairs (Unit #{idx + 1})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PLAIN_ENGLISH_ISSUE_PRESETS.slice(0, 6).map((preset) => {
                      const active = unit.disclosedFaults.includes(preset.label);
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => toggleUnitFault(unit.id, preset.label)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                            active
                              ? 'bg-[#D9534F] text-white border-[#D9534F]'
                              : 'bg-white text-[#211B2B] border-[#FED7D7]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={unit.customFaultNote}
                    onChange={(e) => updateUnit(unit.id, { customFaultNote: e.target.value })}
                    placeholder="Optional custom fault or repair note for this unit (leave blank if none)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#FED7D7] bg-white text-[#211B2B]"
                  />
                </div>

                {/* Actual Device Photographs per Unit */}
                <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#211B2B] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#A981FF]" />
                      Actual Device Photographs (Unit #{idx + 1})
                    </span>
                    <span className="text-[11px] text-[#716B7B]">
                      Required to publish Active · Model stock images do not satisfy this check
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {(
                      [
                        { key: 'front', label: 'Front View' },
                        { key: 'back', label: 'Back View' },
                        { key: 'sides', label: 'Sides / Frame' },
                        { key: 'defect', label: 'Defect Close-up' },
                      ] as const
                    ).map((slot) => {
                      const currentUrl = unit.photos[slot.key];
                      return (
                        <label
                          key={slot.key}
                          className="cursor-pointer rounded-xl border border-dashed border-[#D0BCFC] bg-[#FAF9FC] hover:border-[#A981FF] p-2 flex flex-col items-center justify-center gap-1.5 text-center min-h-[92px]"
                        >
                          {currentUrl ? (
                            <img
                              src={currentUrl}
                              alt={`${slot.label} preview`}
                              className="w-full h-14 object-contain rounded-lg bg-white"
                            />
                          ) : (
                            <Upload className="w-4 h-4 text-[#A981FF]" />
                          )}
                          <span className="text-[11px] font-medium text-[#211B2B]">
                            {currentUrl ? `Change ${slot.label}` : `+ ${slot.label}`}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) =>
                              handlePhotoUpload(unit.id, slot.key, e.target.files?.[0])
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] space-y-1">
          {errors.map((err, i) => (
            <div key={i}>• {err}</div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EAE6F0]">
        <button
          type="button"
          onClick={handleAddAnotherDevice}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#A981FF] bg-[#F5F0FF] text-[#211B2B] font-semibold"
        >
          <Plus className="w-4 h-4 text-[#A981FF]" />
          Add Physical Unit
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl border border-[#EAE6F0] text-[#211B2B] font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="bulk-save-draft-btn"
            onClick={() => submitWithStatus('Draft')}
            className="px-4 py-2.5 rounded-xl border border-[#D0BCFC] bg-[#F5F0FF] hover:bg-[#EAE1FF] text-[#24212B] font-semibold"
          >
            Save as Draft
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold"
          >
            <CheckCircle2 className="w-4 h-4" />
            Publish Grouped Listing ({units.length} Unit{units.length === 1 ? '' : 's'})
          </button>
        </div>
      </div>
    </form>
  );
};

export default VendorBulkListingWizard;
