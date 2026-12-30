import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileText,
  Info,
  Layers,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CatalogueModelDto,
  CatalogueModelRequestDto,
  CosmeticGrade,
  DeviceListing,
  ForeignUseEvidenceBatch,
  PlatformConfig,
  VendorStorefront,
} from '../../types/marketplace';
import {
  approveAiDescriptionApi,
  createGuidedVendorListingApi,
  createVendorCatalogueRequestApi,
  DescriptionGenerationResponseDto,
  fetchAiDescriptionQuotaApi,
  fetchCatalogueModelsApi,
  fetchVendorCatalogueRequestsApi,
  generateAiDescriptionApi,
  generateTemplateDescriptionApi,
  getAuthSessionToken,
  GuidedListingUnitPayload,
  uploadPublicImageApi,
} from '../../utils/apiClient';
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
import { formatNaira, getSubcategoriesForCategory } from '../../utils/marketplace';
import {
  ALL_16_ACCESSORY_TYPES,
  AUDIO_PRODUCT_TYPES,
  CAMERA_PRODUCT_TYPES,
  GAMING_PRODUCT_TYPES,
} from '../../utils/taxonomyAndCompatibility';
import {
  applyDeviceCheckSelection,
  buildDefaultDeviceChecks,
  getCategoryDeviceCheckItems,
  isBatteryTrackedCategory,
  normalizeSimpleDeviceCheckValue,
  SimpleDeviceCheckStatus,
} from '../../utils/deviceCondition';
import {
  REGIONAL_VERSION_EXPLANATION,
  resolveDeviceRegionalVersion,
  splitSingleModelNumberInput,
} from '../../utils/regionalVersion';
import { SmartImage } from '../common/SmartImage';
import {
  ProductMultiImageUploader,
  UploadedGalleryPhoto,
} from './ProductMultiImageUploader';

interface VendorGuidedProductWizardProps {
  vendor: VendorStorefront;
  platformConfig: PlatformConfig;
  evidenceBatches: ForeignUseEvidenceBatch[];
  initialCategory?: string;
  onPublished: (listing: DeviceListing, targetStatus: 'Active' | 'Draft') => void;
  onCancel: () => void;
}

interface AvailableOptionRow {
  configurationKey: string;
  label: string;
  storage?: string;
  ram?: string;
  color: string;
  caseSize?: string;
  connectivity?: string;
  edition?: string;
  compatibleDevices?: string;
  connectorOrSize?: string;
}

interface UnitDraftRow {
  localId: string;
  configurationKey: string;
  storage?: string;
  ram?: string;
  color: string;
  imeiOrSerial: string;
  maskImei: boolean;
  quantityAvailable: string;
  cosmeticGrade: CosmeticGrade;
  unitPriceNaira: string;
  batteryHealth: string;
  batteryCycleCount: string;
  batteryCycleCountStatus: 'available' | 'not_available' | 'not_disclosed';
  batteryCycleCountSource: string;
  hardwareModelNumber: string;
  applePartNumber: string;
  regionalVersionLabel: string;
  cameraShutterCount: string;
  unitChecklistJson: Record<string, string>;
  subcategorySpecsJson: Record<string, string>;
  vendorPhotoAuthenticityConfirmed: boolean;
  functionalStatus: string;
  simLockStatus: string;
  biometricStatus: string;
  screenOriginality: string;
  repairedMotherboard: boolean;
  replacedPartsList: string[];
  hasDefects: boolean;
  defectNotes: string;
  disclosedFaults: string[];
  unitNotes: string;
  photoEntries: UploadedGalleryPhoto[];
}

const REPLACED_PARTS_CHOICES = [
  'Battery',
  'Screen / Display',
  'Charging Port',
  'Rear Glass / Housing',
  'Camera Module',
  'Speaker / Mic',
  'Keyboard / Trackpad',
  'Lens / Optics',
];

const DISCLOSED_FAULT_PRESETS = [
  'Light frame scuffing',
  'Tiny screen hairline mark',
  'Face ID / Touch ID disabled',
  'True Tone unavailable',
  'Small camera glass mark',
  'Minor battery wear',
  'Missing original box',
];

const ACCESSORIES_INCLUDED_BY_CATEGORY: Record<string, string[]> = {
  phones: ['Original Charging Cable', 'Fast Charger Adapter', 'Protective Case', 'Tempered Screen Guard', 'Original Retail Box'],
  laptops: ['Original Power Adapter', 'Charging Cable', 'Laptop Sleeve', 'Original Retail Box'],
  tablets: ['Charging Cable', 'Power Adapter', 'Stylus / Pencil', 'Keyboard Folio', 'Original Retail Box'],
  cameras: ['Camera Battery', 'Battery Charger', 'Body Cap', 'Camera Strap', 'SD Card', 'Lens Hood', 'Camera Bag', 'Original Box'],
  smartwatches: ['Magnetic Charger Cable', 'Extra Watch Strap', 'Power Adapter', 'Original Retail Box'],
  audio: ['Charging Case', 'USB-C / Aux Cable', 'Extra Ear Tips', 'Carry Pouch', 'Original Retail Box'],
  gaming: ['HDMI Cable', 'Power Cable', 'Extra Controller', 'Charging Dock', 'Original Retail Box'],
  accessories: ['Retail Packaging', 'User Guide', 'Carry Pouch'],
};

const GAMING_PLATFORMS = [
  'PlayStation 5',
  'PlayStation 4',
  'Xbox Series X|S',
  'Xbox One',
  'Nintendo Switch',
  'PC / Steam Deck',
  'Universal / Multi-Platform',
];

function isConsoleOrHandheldSubtype(sub?: string): boolean {
  const s = (sub || '').toLowerCase();
  return s.includes('console') || s.includes('handheld') || s === '';
}

function maskImeiPreview(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 4) return clean ? '****' : '';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function readFileAsImagePayload(file: File): Promise<{
  imageBase64: string;
  mimeType: string;
  fileName: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({
        imageBase64: base64,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name || 'device-photo.jpg',
      });
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function containsSensitiveContactOrImei(text: string): string | null {
  if (!text.trim()) return null;
  if (/\b\d{14,16}\b/.test(text)) {
    return 'Remove any 15-digit IMEI or serial numbers from public descriptions.';
  }
  if (/(?:\+?234|0)[789][01]\d{8}/.test(text.replace(/[\s-]/g, ''))) {
    return 'Remove personal phone numbers from listing descriptions.';
  }
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text)) {
    return 'Remove email addresses from listing descriptions.';
  }
  return null;
}

function buildConfigurationKey(parts: {
  storage?: string;
  ram?: string;
  caseSize?: string;
  connectivity?: string;
  edition?: string;
  compatibleDevices?: string;
  connectorOrSize?: string;
  color: string;
}): string {
  const tokens = [
    parts.ram?.trim(),
    parts.storage?.trim(),
    parts.edition?.trim(),
    parts.caseSize?.trim(),
    parts.connectivity?.trim(),
    parts.connectorOrSize?.trim(),
    parts.compatibleDevices?.trim(),
    parts.color.trim(),
  ].filter(Boolean);
  return tokens.join(' · ') || 'Standard';
}

function getSubcategoryChoicesForCategory(cat: string): string[] {
  if (cat === 'cameras') return [...CAMERA_PRODUCT_TYPES];
  if (cat === 'audio') return [...AUDIO_PRODUCT_TYPES];
  if (cat === 'gaming') return [...GAMING_PRODUCT_TYPES];
  if (cat === 'accessories' || cat === 'computer_accessories') return [...ALL_16_ACCESSORY_TYPES];
  return getSubcategoriesForCategory(cat).map((s) => s.label);
}

function formatModelRequestStatusLabel(status?: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'approved') return 'Approved in catalogue';
  if (s === 'rejected') return 'Needs correction (listing preserved)';
  if (s === 'merged') return 'Merged into verified model';
  return 'Provisional · In catalogue review';
}

export const VendorGuidedProductWizard: React.FC<VendorGuidedProductWizardProps> = ({
  vendor,
  platformConfig,
  evidenceBatches,
  initialCategory = 'all',
  onPublished,
  onCancel,
}) => {
  // Show all 8 core storefront categories (fold legacy computer_accessories into Accessories cleanly)
  const activeCategories = useMemo(() => {
    const enabled = platformConfig.categories.filter(
      (c) => c.enabled && c.id !== 'computer_accessories'
    );
    const hasAccessories = enabled.some((c) => c.id === 'accessories');
    if (!hasAccessories) {
      enabled.push({
        id: 'accessories',
        label: 'Accessories',
        shortLabel: 'Accessories',
        description: 'Chargers, cases, bags, hubs, power banks, mounts, and peripherals.',
        brands: [],
        enabled: true,
        sortOrder: enabled.length + 1,
      });
    }
    return enabled;
  }, [platformConfig.categories]);

  const [stage, setStage] = useState<1 | 2 | 3 | 4>(1);
  const [stageError, setStageError] = useState<string | null>(null);
  const [provisionalNotice, setProvisionalNotice] = useState<string | null>(null);

  // Stage 1: Product Model selection + Non-Blocking Add Missing Model
  const [categoryFilter, setCategoryFilter] = useState<string>(initialCategory || 'all');
  const [modelSearch, setModelSearch] = useState<string>('');
  const [catalogueModels, setCatalogueModels] = useState<CatalogueModelDto[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [selectedModel, setSelectedModel] = useState<CatalogueModelDto | null>(null);
  const [customTitle, setCustomTitle] = useState<string>('');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('');
  const [deviceClassification, setDeviceClassification] = useState<
    'standard_preowned' | 'customised_converted'
  >('standard_preowned');
  const [customDisplayModelName, setCustomDisplayModelName] = useState('');
  const [customConversionType, setCustomConversionType] = useState('Rear Housing Conversion');
  const [customShellSwapNotes, setCustomShellSwapNotes] = useState('');

  // Non-blocking Missing Model state (Release Year is BLANK and OPTIONAL)
  const [showRequestModelForm, setShowRequestModelForm] = useState(false);
  const [reqCategory, setReqCategory] = useState<string>(
    initialCategory !== 'all' ? initialCategory : activeCategories[0]?.id || 'phones'
  );
  const [reqSubcategory, setReqSubcategory] = useState<string>('');
  const [reqBrand, setReqBrand] = useState('');
  const [reqModelName, setReqModelName] = useState('');
  const [reqModelYear, setReqModelYear] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [myRequests, setMyRequests] = useState<CatalogueModelRequestDto[]>([]);
  const [reqFeedback, setReqFeedback] = useState<string | null>(null);
  const [submittingModelReq, setSubmittingModelReq] = useState(false);

  // Stage 2: Available Options builder (single-config by default, multi-variant optional)
  const [availableOptions, setAvailableOptions] = useState<AvailableOptionRow[]>([]);
  const [showMultiVariantBuilder, setShowMultiVariantBuilder] = useState(false);
  const [optStorage, setOptStorage] = useState('128GB');
  const [optRam, setOptRam] = useState('16GB');
  const [optCaseSize, setOptCaseSize] = useState('45mm');
  const [optConnectivity, setOptConnectivity] = useState('Wi-Fi + Cellular');
  const [optEdition, setOptEdition] = useState('Body Only');
  const [optCompatibleDevices, setOptCompatibleDevices] = useState('');
  const [optConnectorOrSize, setOptConnectorOrSize] = useState('');
  const [optColor, setOptColor] = useState('Black');

  // Stage 3: Actual Devices / Configurations & Photos
  const [units, setUnits] = useState<UnitDraftRow[]>([]);
  const [uploadingPhotoKey, setUploadingPhotoKey] = useState<string | null>(null);
  const [expandedMoreDetails, setExpandedMoreDetails] = useState<Record<string, boolean>>({});

  // Stage 4: Description, Warranty & Publish
  const [descriptionText, setDescriptionText] = useState('');
  const [descriptionSource, setDescriptionSource] = useState<'manual' | 'template' | 'gemini'>('manual');
  const [aiResult, setAiResult] = useState<DescriptionGenerationResponseDto | null>(null);
  const [aiApproved, setAiApproved] = useState(false);
  const [aiQuota, setAiQuota] = useState<{
    geminiConfigured: boolean;
    model: string;
    monthlyQuota: number;
    monthlyUsed: number;
    remainingMonthly: number;
  } | null>(null);
  const [generatingDesc, setGeneratingDesc] = useState<'template' | 'ai' | null>(null);
  const [vendorNotesForAi, setVendorNotesForAi] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState<number>(3);
  const [accessoriesIncluded, setAccessoriesIncluded] = useState<string[]>([]);
  const [vendorPhotoAuthenticityConfirmed, setVendorPhotoAuthenticityConfirmed] =
    useState<boolean>(false);
  const [submittingListing, setSubmittingListing] = useState<'Active' | 'Draft' | null>(null);

  // Category-adaptive disclosures, Condition Classification & Preorder governance
  const [conditionType, setConditionType] = useState<ConditionClassification>('pre_owned');
  const [availabilityType, setAvailabilityType] = useState<'ready_stock' | 'preorder'>('ready_stock');
  const [categoryAttributes, setCategoryAttributes] = useState<Record<string, unknown>>({});
  const [preorderMeta, setPreorderMeta] = useState<Partial<PreorderListingMeta>>({
    sourcingStatus: 'not_yet_ordered',
    photoKind: 'supplier_reference',
    estimatedDeliveryMin: 10,
    estimatedDeliveryMax: 17,
    estimatedDeliveryUnit: 'days',
    estimatedDeliveryDaysMin: 10,
    estimatedDeliveryDaysMax: 17,
    conditionExpectation: 'Verified prior to local dispatch under UrPlug 24-hour inspection window.',
    cancellationRules:
      'Eligible for cancellation/refund if vendor exceeds maximum delay limit or fails to source.',
    delayDisclosure: 'Up to 2 disclosed ETA extensions allowed before buyer cancellation eligibility.',
  });
  const [vendorOperatingProfile, setVendorOperatingProfile] = useState<{
    operatingModel: string;
    preorderEnabled: boolean;
    canPublishPreorder: boolean;
    cannotPublishReason: string | null;
    preorderAgreementAccepted: boolean;
  } | null>(null);
  const [showVendorPreorderModal, setShowVendorPreorderModal] = useState(false);

  const selectedCategory = selectedModel?.category || categoryFilter;
  const isPhoneCategory = selectedCategory === 'phones';
  const isAccessoryCategory =
    selectedCategory === 'accessories' || selectedCategory === 'computer_accessories';
  const isCameraCategory = selectedCategory === 'cameras';
  const isSmartwatchCategory = selectedCategory === 'smartwatches';
  const isAudioCategory = selectedCategory === 'audio';
  const isGamingCategory = selectedCategory === 'gaming';
  const isLaptopCategory = selectedCategory === 'laptops';
  const isTabletCategory = selectedCategory === 'tablets';
  const isGamingConsoleOrHandheld = isGamingCategory && isConsoleOrHandheldSubtype(selectedSubcategory);

  useEffect(() => {
    let cancelled = false;
    setLoadingModels(true);
    void fetchCatalogueModelsApi({
      q: modelSearch.trim() || undefined,
      category: categoryFilter !== 'all' ? categoryFilter : undefined,
    }).then((res) => {
      if (cancelled) return;
      setLoadingModels(false);
      if (res.ok && res.data?.models) {
        setCatalogueModels(res.data.models);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [modelSearch, categoryFilter]);

  useEffect(() => {
    void fetchVendorCatalogueRequestsApi().then((res) => {
      if (res.ok && res.data?.requests) {
        setMyRequests(res.data.requests);
      }
    });
    void fetchAiDescriptionQuotaApi().then((res) => {
      if (res.ok && res.data?.quota) {
        setAiQuota(res.data.quota);
      }
    });
    const loadOperatingProfile = async () => {
      try {
        const token = getAuthSessionToken();
        const r = await fetch('/api/vendor/operating-profile', {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (r.ok) {
          const data = await r.json();
          setVendorOperatingProfile({
            operatingModel: data.operatingModel || 'available_for_delivery',
            preorderEnabled: Boolean(data.preorderEnabled),
            canPublishPreorder: Boolean(data.canPublishPreorder),
            cannotPublishReason: data.cannotPublishReason || null,
            preorderAgreementAccepted: Boolean(data.preorderAgreementAccepted),
          });
        }
      } catch {
        // leave null; backend remains authoritative
      }
    };
    void loadOperatingProfile();
  }, []);

  // Keep request category synced with active filter when opening the inline form
  useEffect(() => {
    if (categoryFilter !== 'all' && !showRequestModelForm) {
      setReqCategory(categoryFilter);
    }
  }, [categoryFilter, showRequestModelForm]);

  const buildInitialSpecsForCategory = (cat: string, sub?: string): Record<string, string> => {
    if (cat === 'cameras') {
      return {
        'Camera Type': sub || 'Mirrorless Camera',
        'Lens Included': 'No (Body Only)',
        'Battery & Charger': 'Battery + Charger Included',
      };
    }
    if (cat === 'smartwatches') {
      return {
        'Watch Type': sub || 'Smartwatch',
        Connectivity: 'Bluetooth / GPS',
        Compatibility: 'iOS & Android',
      };
    }
    if (cat === 'audio') {
      return {
        'Audio Type': sub || 'Wireless Earbuds',
        'Connection Mode': 'Wireless',
        'Active Noise Cancellation': 'Not Applicable',
      };
    }
    if (cat === 'gaming') {
      if (isConsoleOrHandheldSubtype(sub)) {
        return {
          'Gaming Type': sub || 'Consoles',
          Edition: 'Standard Disc Edition',
          'Included Controllers': '1 Controller',
        };
      }
      return {
        'Gaming Type': sub || 'Controllers',
        Platform: 'PlayStation 5',
      };
    }
    if (cat === 'laptops') {
      return {
        Processor: '',
        'Screen Size': '',
        Graphics: '',
      };
    }
    if (cat === 'tablets') {
      return {
        'Screen Size': '',
        Connectivity: 'Wi-Fi Only',
      };
    }
    if (cat === 'accessories' || cat === 'computer_accessories') {
      return {
        'Accessory Category': sub || 'Phone Cases',
        'Compatible Devices': '',
        'Size / Connector': '',
      };
    }
    return {};
  };

  const handleSelectModel = (model: CatalogueModelDto, overrideSubcategory?: string) => {
    const isSwitchingModel = selectedModel?.id !== model.id;
    setSelectedModel(model);
    setStageError(null);
    setCustomTitle(`${model.brand} ${model.model}`);

    const cat = model.category;
    const subChoices = getSubcategoryChoicesForCategory(cat);
    const nextSub = overrideSubcategory || model.subcategory || subChoices[0] || '';
    setSelectedSubcategory(nextSub);

    const defaultAccessories = ACCESSORIES_INCLUDED_BY_CATEGORY[cat] || [];
    setAccessoriesIncluded(defaultAccessories.slice(0, 1));

    const firstStorage =
      cat === 'cameras'
        ? 'Body Only'
        : model.storageOptions?.[0] || (cat === 'laptops' ? '512GB SSD' : '128GB');
    const firstRam = model.ramOptions?.[0] || '16GB';
    const rawFirstColor = model.colorOptions?.[0];
    const firstColor =
      typeof rawFirstColor === 'string'
        ? rawFirstColor
        : rawFirstColor?.name || (cat === 'phones' ? 'Space Black' : 'Black');
    const firstConn =
      model.connectivityOptions?.[0] ||
      (cat === 'smartwatches' ? 'Bluetooth / GPS' : cat === 'tablets' ? 'Wi-Fi Only' : 'Wireless');
    const firstCase = model.caseSizeOptions?.[0] || '45mm';
    const firstEdition =
      model.editionOptions?.[0] ||
      (cat === 'cameras' ? 'Body Only' : cat === 'gaming' ? 'Disc Edition' : '');

    setOptStorage(firstStorage);
    setOptRam(firstRam);
    setOptColor(firstColor);
    setOptConnectivity(firstConn);
    setOptCaseSize(firstCase);
    setOptEdition(firstEdition);

    const defaultKey = buildConfigurationKey({
      storage:
        cat === 'phones' || cat === 'tablets' || cat === 'laptops' || (cat === 'gaming' && isConsoleOrHandheldSubtype(nextSub))
          ? firstStorage
          : undefined,
      ram: cat === 'laptops' ? firstRam : undefined,
      caseSize: cat === 'smartwatches' ? firstCase : undefined,
      connectivity: cat === 'tablets' || cat === 'smartwatches' ? firstConn : undefined,
      edition: cat === 'cameras' || (cat === 'gaming' && isConsoleOrHandheldSubtype(nextSub)) ? firstEdition : undefined,
      color: firstColor,
    });

    if (isSwitchingModel || availableOptions.length === 0) {
      setAvailableOptions([
        {
          configurationKey: defaultKey,
          label: defaultKey,
          storage:
            cat === 'phones' || cat === 'tablets' || cat === 'laptops' || (cat === 'gaming' && isConsoleOrHandheldSubtype(nextSub))
              ? firstStorage
              : undefined,
          ram: cat === 'laptops' ? firstRam : undefined,
          caseSize: cat === 'smartwatches' ? firstCase : undefined,
          connectivity: cat === 'tablets' || cat === 'smartwatches' ? firstConn : undefined,
          edition: cat === 'cameras' || (cat === 'gaming' && isConsoleOrHandheldSubtype(nextSub)) ? firstEdition : undefined,
          color: firstColor,
        },
      ]);
      setUnits([
        {
          localId: `unit-draft-${Date.now()}`,
          configurationKey: defaultKey,
          storage:
            cat === 'phones' || cat === 'tablets' || cat === 'laptops' || (cat === 'gaming' && isConsoleOrHandheldSubtype(nextSub))
              ? firstStorage
              : undefined,
          ram: cat === 'laptops' ? firstRam : undefined,
          color: firstColor,
          imeiOrSerial: '',
          maskImei: true,
          quantityAvailable: '1',
          cosmeticGrade: 'Grade B',
          unitPriceNaira: '',
          batteryHealth: cat === 'phones' ? '89' : '',
          batteryCycleCount: '',
          batteryCycleCountStatus: 'not_disclosed',
          batteryCycleCountSource: '',
          hardwareModelNumber: '',
          applePartNumber: '',
          regionalVersionLabel: '',
          cameraShutterCount: '',
          unitChecklistJson: buildDefaultDeviceChecks(cat),
          subcategorySpecsJson: buildInitialSpecsForCategory(cat, nextSub),
          vendorPhotoAuthenticityConfirmed: false,
          functionalStatus: 'All Hardware Verified Working',
          simLockStatus: cat === 'tablets' ? 'Wi-Fi Only' : 'Factory Unlocked',
          biometricStatus: cat === 'phones' ? 'Face ID / Biometrics Working' : 'Verified Working',
          screenOriginality: 'Original Factory Screen',
          repairedMotherboard: false,
          replacedPartsList: [],
          hasDefects: false,
          defectNotes: '',
          disclosedFaults: [],
          unitNotes: '',
          photoEntries: [],
        },
      ]);
    }
  };

  const handleSubmitMissingModelRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqBrand.trim() || !reqModelName.trim()) {
      setReqFeedback('Enter both the brand and model name to continue.');
      return;
    }
    const cleanYear = reqModelYear.trim();
    let parsedYear: number | null = null;
    if (cleanYear !== '') {
      const y = Number(cleanYear);
      if (!Number.isInteger(y) || y < 1995 || y > 2035) {
        setReqFeedback('Leave Release Year blank if unknown, or enter a valid 4-digit year (1995–2035).');
        return;
      }
      parsedYear = y;
    }

    setSubmittingModelReq(true);
    setReqFeedback(null);
    setStageError(null);
    const res = await createVendorCatalogueRequestApi({
      category: reqCategory,
      subcategory: reqSubcategory || undefined,
      brand: reqBrand.trim(),
      model: reqModelName.trim(),
      modelYear: parsedYear,
      notes: reqNotes.trim() || undefined,
    });
    setSubmittingModelReq(false);
    if (!res.ok || !res.data?.model) {
      setReqFeedback(res.error || 'Could not add product model details. Please check the fields and retry.');
      return;
    }

    const returnedModel = res.data.model;
    const isProvisional = Boolean(res.data.provisional);
    setCategoryFilter(returnedModel.category === 'computer_accessories' ? 'accessories' : returnedModel.category);
    setModelSearch(`${returnedModel.brand} ${returnedModel.model}`);
    setShowRequestModelForm(false);
    setReqBrand('');
    setReqModelName('');
    setReqModelYear('');
    setReqSubcategory('');
    setReqNotes('');

    handleSelectModel(returnedModel, reqSubcategory || undefined);
    setCatalogueModels((prev) =>
      prev.some((m) => m.id === returnedModel.id) ? prev : [returnedModel, ...prev]
    );
    setProvisionalNotice(
      res.data.existingModelId
        ? `Matched existing catalogue model "${returnedModel.brand} ${returnedModel.model}". You can continue immediately.`
        : isProvisional
        ? `"${returnedModel.brand} ${returnedModel.model}" has been added provisionally so you can continue and publish your listing now. UrPlug staff reviews central catalogue records separately.`
        : `Selected "${returnedModel.brand} ${returnedModel.model}". Continue to options and photos.`
    );

    const refreshed = await fetchVendorCatalogueRequestsApi();
    if (refreshed.ok && refreshed.data?.requests) {
      setMyRequests(refreshed.data.requests);
    }
  };

  const handleAddOption = () => {
    if (!selectedModel) return;
    if (!optColor.trim() && !isAccessoryCategory) {
      setStageError('Enter a colour name before adding an option.');
      return;
    }
    const cat = selectedModel.category;
    const key = buildConfigurationKey({
      storage:
        isPhoneCategory || isTabletCategory || isLaptopCategory || isGamingConsoleOrHandheld
          ? optStorage
          : undefined,
      ram: isLaptopCategory ? optRam : undefined,
      caseSize: isSmartwatchCategory ? optCaseSize : undefined,
      connectivity: isTabletCategory || isSmartwatchCategory ? optConnectivity : undefined,
      edition: isCameraCategory || isGamingConsoleOrHandheld ? optEdition : undefined,
      compatibleDevices: isAccessoryCategory ? optCompatibleDevices : undefined,
      connectorOrSize: isAccessoryCategory ? optConnectorOrSize : undefined,
      color: optColor.trim() || 'Standard',
    });
    if (availableOptions.some((o) => o.configurationKey === key)) {
      setStageError(`"${key}" is already in Available Options.`);
      return;
    }
    setStageError(null);
    setAvailableOptions((prev) => [
      ...prev,
      {
        configurationKey: key,
        label: key,
        storage:
          isPhoneCategory || isTabletCategory || isLaptopCategory || isGamingConsoleOrHandheld
            ? optStorage
            : undefined,
        ram: isLaptopCategory ? optRam : undefined,
        caseSize: isSmartwatchCategory ? optCaseSize : undefined,
        connectivity: isTabletCategory || isSmartwatchCategory ? optConnectivity : undefined,
        edition: isCameraCategory || isGamingConsoleOrHandheld ? optEdition : undefined,
        compatibleDevices: isAccessoryCategory ? optCompatibleDevices : undefined,
        connectorOrSize: isAccessoryCategory ? optConnectorOrSize : undefined,
        color: optColor.trim() || 'Standard',
      },
    ]);
  };

  const handleAddUnitRow = () => {
    const firstOpt = availableOptions[0];
    if (!firstOpt || !selectedModel) return;
    setUnits((prev) => [
      ...prev,
      {
        localId: `unit-draft-${Date.now()}-${prev.length + 1}`,
        configurationKey: firstOpt.configurationKey,
        storage: firstOpt.storage,
        ram: firstOpt.ram,
        color: firstOpt.color,
        imeiOrSerial: '',
        maskImei: true,
        quantityAvailable: '1',
        cosmeticGrade: 'Grade B',
        unitPriceNaira: prev[prev.length - 1]?.unitPriceNaira || '',
        batteryHealth: isPhoneCategory ? '88' : '',
        batteryCycleCount: '',
        batteryCycleCountStatus: 'not_disclosed',
        batteryCycleCountSource: '',
        hardwareModelNumber: '',
        applePartNumber: '',
        regionalVersionLabel: '',
        cameraShutterCount: '',
        unitChecklistJson: buildDefaultDeviceChecks(selectedModel.category),
        subcategorySpecsJson: buildInitialSpecsForCategory(selectedModel.category, selectedSubcategory),
        vendorPhotoAuthenticityConfirmed: false,
        functionalStatus: 'All Hardware Verified Working',
        simLockStatus: isTabletCategory ? 'Wi-Fi Only' : 'Factory Unlocked',
        biometricStatus: isPhoneCategory ? 'Face ID / Biometrics Working' : 'Verified Working',
        screenOriginality: 'Original Factory Screen',
        repairedMotherboard: false,
        replacedPartsList: [],
        hasDefects: false,
        defectNotes: '',
        disclosedFaults: [],
        unitNotes: '',
        photoEntries: [],
      },
    ]);
  };

  const updateUnitField = (localId: string, patch: Partial<UnitDraftRow>) => {
    setUnits((prev) => prev.map((u) => (u.localId === localId ? { ...u, ...patch } : u)));
  };

  const updateUnitSpec = (localId: string, key: string, value: string) => {
    setUnits((prev) =>
      prev.map((u) =>
        u.localId === localId
          ? {
              ...u,
              subcategorySpecsJson: {
                ...u.subcategorySpecsJson,
                [key]: value,
              },
            }
          : u
      )
    );
  };

  const handleRemoveUnitPhoto = (localId: string, photoType: UploadedGalleryPhoto['photoType'], index?: number) => {
    setUnits((prev) =>
      prev.map((u) => {
        if (u.localId !== localId) return u;
        if (typeof index === 'number') {
          return { ...u, photoEntries: u.photoEntries.filter((_, i) => i !== index) };
        }
        return { ...u, photoEntries: u.photoEntries.filter((p) => p.photoType !== photoType) };
      })
    );
  };

  const handleReorderUnitPhoto = (localId: string, fromIdx: number, direction: -1 | 1) => {
    setUnits((prev) =>
      prev.map((u) => {
        if (u.localId !== localId) return u;
        const toIdx = fromIdx + direction;
        if (toIdx < 0 || toIdx >= u.photoEntries.length) return u;
        const copy = [...u.photoEntries];
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        return { ...u, photoEntries: copy };
      })
    );
  };

  const handleUploadUnitPhoto = async (
    localId: string,
    photoType: UploadedGalleryPhoto['photoType'],
    file: File
  ) => {
    const key = `${localId}-${photoType}`;
    setUploadingPhotoKey(key);
    setStageError(null);
    try {
      const payload = await readFileAsImagePayload(file);
      const res = await uploadPublicImageApi({
        ...payload,
        category: 'unit_photo',
      });
      if (!res.ok || !res.data?.url) {
        setStageError(res.error || 'Could not upload photo. Please upload a valid PNG/JPG/WEBP image.');
        return;
      }
      setUnits((prev) =>
        prev.map((u) => {
          if (u.localId !== localId) return u;
          const filtered =
            photoType === 'defect'
              ? u.photoEntries
              : u.photoEntries.filter((p) => p.photoType !== photoType);
          return {
            ...u,
            photoEntries: [
              ...filtered,
              {
                photoType,
                url: res.data!.url,
                fileAttachmentId: res.data!.fileId,
              },
            ],
          };
        })
      );
    } catch (err) {
      setStageError((err as Error).message || 'Image upload failed.');
    } finally {
      setUploadingPhotoKey(null);
    }
  };

  const validateUnitsBeforeNext = (): string | null => {
    if (units.length === 0) {
      return isAccessoryCategory
        ? 'Add at least one accessory item with photos before continuing.'
        : 'Add at least one device with real photographs before continuing.';
    }
    const seenImeis = new Set<string>();
    for (let idx = 0; idx < units.length; idx++) {
      const u = units[idx];
      const num = idx + 1;
      const itemLabel = isAccessoryCategory ? `Item #${num}` : `Actual Device #${num}`;
      const cleanImei = u.imeiOrSerial.trim();

      if (isPhoneCategory) {
        if (cleanImei.length < 6) {
          return `${itemLabel} requires a valid IMEI or Serial Number (at least 6 characters).`;
        }
        const normImei = cleanImei.toUpperCase();
        if (seenImeis.has(normImei)) {
          return `Duplicate IMEI / Serial Number detected on ${itemLabel}. Each phone must be unique.`;
        }
        seenImeis.add(normImei);
      } else if (cleanImei.length > 0 && cleanImei.length < 3) {
        return `${itemLabel}: Leave Serial/SKU blank if unavailable, or enter at least 3 characters.`;
      }

      const priceNum = Number(u.unitPriceNaira);
      const minPrice = isAccessoryCategory ? 500 : 1000;
      if (!Number.isFinite(priceNum) || priceNum < minPrice) {
        return `${itemLabel} requires a valid price of at least ${formatNaira(minPrice)}.`;
      }

      if (!isPhoneCategory) {
        const qty = Number(u.quantityAvailable);
        if (!Number.isInteger(qty) || qty < 1 || qty > 500) {
          return `${itemLabel} requires a valid available stock quantity (1–500).`;
        }
      }

      if (isBatteryTrackedCategory(selectedCategory) && u.batteryCycleCount.trim() !== '') {
        const cycles = Number(u.batteryCycleCount);
        if (!Number.isFinite(cycles) || cycles < 0 || cycles > 5000) {
          return `${itemLabel} requires a valid battery cycle count (0–5000) or leave it blank.`;
        }
      }

      if (isPhoneCategory) {
        const photoTypes = new Set(u.photoEntries.map((p) => p.photoType));
        if (!photoTypes.has('front') || !photoTypes.has('back') || !photoTypes.has('frame')) {
          return `${itemLabel} requires Front, Back, and Frame actual device photographs.`;
        }
        if ((u.hasDefects || u.disclosedFaults.length > 0) && !photoTypes.has('defect')) {
          return `${itemLabel} discloses defects — upload at least one close-up Defect photograph.`;
        }
      } else {
        if (u.photoEntries.length < 1) {
          return `${itemLabel} requires at least 1 real product photograph (up to 3 supported).`;
        }
      }

      if (u.hasDefects && !u.defectNotes.trim() && u.disclosedFaults.length === 0) {
        return `${itemLabel} is marked with defects — explain the issue clearly for buyers.`;
      }
      if (!u.vendorPhotoAuthenticityConfirmed) {
        return `Confirm photo authenticity on ${itemLabel} before proceeding.`;
      }
      if (
        isPhoneCategory &&
        u.cosmeticGrade === 'Grade A' &&
        (u.hasDefects ||
          u.repairedMotherboard ||
          u.replacedPartsList.length > 0 ||
          u.disclosedFaults.length > 0)
      ) {
        return `${itemLabel} cannot be Grade A while disclosing defects, motherboard repair, or replaced parts. Choose Grade B, C, or D.`;
      }
    }
    return null;
  };

  const totalDerivedStock = useMemo(() => {
    if (isPhoneCategory) return units.length;
    return units.reduce((sum, u) => sum + Math.max(1, Math.round(Number(u.quantityAvailable) || 1)), 0);
  }, [units, isPhoneCategory]);

  const handleGenerateDescription = async (kind: 'template' | 'ai') => {
    if (!selectedModel) return;
    setStageError(null);
    const piiIssue =
      containsSensitiveContactOrImei(vendorNotesForAi) ||
      containsSensitiveContactOrImei(descriptionText);
    if (piiIssue) {
      setStageError(piiIssue);
      return;
    }

    const firstUnit = units[0];
    setGeneratingDesc(kind);
    try {
      const specSnippet = Object.entries(firstUnit?.subcategorySpecsJson || {})
        .filter(([, v]) => Boolean(String(v || '').trim()))
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      const mergedNotes = [vendorNotesForAi.trim(), specSnippet].filter(Boolean).join('. ');

      const payload = {
        mode: descriptionText.trim() ? ('improve' as const) : ('generate' as const),
        existingDraft: descriptionText.trim() || undefined,
        category: selectedModel.category,
        brand: selectedModel.brand,
        model: selectedModel.model,
        title: customTitle.trim() || `${selectedModel.brand} ${selectedModel.model}`,
        cosmeticGrade: firstUnit?.cosmeticGrade || 'Grade B',
        deviceClassification,
        storage: firstUnit?.storage,
        ram: firstUnit?.ram,
        color: firstUnit?.color,
        batteryHealth: firstUnit?.batteryHealth ? Number(firstUnit.batteryHealth) : null,
        functionalStatus: firstUnit?.functionalStatus,
        simLockStatus: firstUnit?.simLockStatus,
        screenOriginality: firstUnit?.screenOriginality,
        repairedMotherboard: firstUnit?.repairedMotherboard,
        replacedPartsList: firstUnit?.replacedPartsList,
        hasDefects: units.some((u) => u.hasDefects || u.disclosedFaults.length > 0),
        defectNotes: units
          .map((u) => u.defectNotes.trim())
          .filter(Boolean)
          .join('; '),
        accessoriesIncluded,
        warrantyMonths,
        vendorNotes: mergedNotes || undefined,
        priceNaira: Number(firstUnit?.unitPriceNaira) || undefined,
      };

      if (kind === 'template') {
        const res = await generateTemplateDescriptionApi(payload);
        if (!res.ok || !res.data?.result) {
          setStageError(res.error || 'Could not generate template summary.');
          return;
        }
        setAiResult(res.data.result);
        setDescriptionText(res.data.result.plainText);
        setDescriptionSource('template');
        setAiApproved(true);
      } else {
        const res = await generateAiDescriptionApi(payload);
        if (!res.ok || !res.data?.result) {
          setStageError(
            res.error ||
              'AI description helper is unavailable right now — use Build Structured Summary instead.'
          );
          return;
        }
        setAiResult(res.data.result);
        setDescriptionText(res.data.result.plainText);
        setDescriptionSource(res.data.result.source === 'gemini' ? 'gemini' : 'template');
        setAiApproved(res.data.result.source !== 'gemini');
        const quotaRes = await fetchAiDescriptionQuotaApi();
        if (quotaRes.ok && quotaRes.data?.quota) {
          setAiQuota(quotaRes.data.quota);
        }
      }
    } finally {
      setGeneratingDesc(null);
    }
  };

  const handleSubmitFinalListing = async (targetStatus: 'Active' | 'Draft') => {
    if (!selectedModel) {
      setStageError('Select or add a Product Model first.');
      return;
    }
    const unitErr = validateUnitsBeforeNext();
    if (unitErr) {
      setStageError(unitErr);
      setStage(3);
      return;
    }
    if (!descriptionText.trim()) {
      setStageError('Generate or write a clear buyer description before publishing.');
      return;
    }
    const piiIssue = containsSensitiveContactOrImei(descriptionText);
    if (piiIssue) {
      setStageError(piiIssue);
      return;
    }
    if (descriptionSource === 'gemini' && !aiApproved) {
      setStageError('Tick the review confirmation checkbox before publishing an AI-assisted description.');
      return;
    }
    if (targetStatus === 'Active' && !vendorPhotoAuthenticityConfirmed) {
      setStageError('Confirm the Listing Photo Authenticity Declaration before publishing.');
      return;
    }

    const hasCustomCatAttrs = Object.keys(categoryAttributes).length > 0;
    if (hasCustomCatAttrs) {
      const catCheck = validateCategoryAttributes(
        selectedModel.category,
        categoryAttributes,
        conditionType
      );
      if (!catCheck.valid) {
        setStageError(catCheck.errors.join(' '));
        setStage(3);
        return;
      }
    }

    let preorderMetaToSave: Partial<PreorderListingMeta> | null = null;
    if (availabilityType === 'preorder') {
      const metaCheck = validatePreorderListingMeta(preorderMeta);
      if (!metaCheck.valid) {
        setStageError(metaCheck.errors.join(' '));
        setStage(1);
        return;
      }
      preorderMetaToSave = metaCheck.normalizedMeta || preorderMeta;
    }

    setStageError(null);
    setSubmittingListing(targetStatus);
    try {
      if (descriptionSource === 'gemini' && aiResult?.logId) {
        await approveAiDescriptionApi(aiResult.logId);
      }

      const unitPayloads: GuidedListingUnitPayload[] = units.map((u) => {
        const parsedCycle =
          isBatteryTrackedCategory(selectedModel.category) &&
          u.batteryCycleCount.trim() !== '' &&
          Number.isFinite(Number(u.batteryCycleCount))
            ? Math.round(Number(u.batteryCycleCount))
            : null;
        const cleanSpecs: Record<string, string> = {};
        Object.entries(u.subcategorySpecsJson || {}).forEach(([k, v]) => {
          if (String(v || '').trim()) {
            cleanSpecs[k] = String(v).trim();
          }
        });
        if (selectedSubcategory && !cleanSpecs['Product Type']) {
          cleanSpecs['Product Type'] = selectedSubcategory;
        }
        return {
          configurationKey: u.configurationKey,
          imeiOrSerial: u.imeiOrSerial.trim() || undefined,
          quantityAvailable: isPhoneCategory
            ? 1
            : Math.max(1, Math.min(500, Math.round(Number(u.quantityAvailable) || 1))),
          storage: u.storage,
          ram: u.ram,
          color: u.color || 'Standard',
          cosmeticGrade: u.cosmeticGrade,
          unitPriceNaira: Math.round(Number(u.unitPriceNaira)),
          batteryHealth:
            (isPhoneCategory || isLaptopCategory || isTabletCategory || isSmartwatchCategory) &&
            u.batteryHealth.trim() !== ''
              ? Math.min(100, Math.max(40, Number(u.batteryHealth)))
              : null,
          batteryCycleCount: parsedCycle,
          batteryCycleCountStatus: parsedCycle !== null ? 'available' : 'not_disclosed',
          batteryCycleCountSource: null,
          hardwareModelNumber: u.hardwareModelNumber.trim() || null,
          applePartNumber: u.applePartNumber.trim() || null,
          regionalVersionLabel: u.regionalVersionLabel.trim() || null,
          cameraShutterCount:
            isCameraCategory && u.cameraShutterCount.trim() !== ''
              ? Math.round(Number(u.cameraShutterCount))
              : null,
          unitChecklistJson: isAccessoryCategory ? {} : u.unitChecklistJson,
          subcategorySpecsJson: cleanSpecs,
          vendorPhotoAuthenticityConfirmed: u.vendorPhotoAuthenticityConfirmed,
          functionalStatus: u.functionalStatus,
          simLockStatus: isPhoneCategory || isTabletCategory ? u.simLockStatus : 'Factory Unlocked',
          biometricStatus: isPhoneCategory || isTabletCategory ? u.biometricStatus : 'Verified Working',
          screenOriginality:
            isPhoneCategory || isLaptopCategory || isTabletCategory ? u.screenOriginality : 'Not Applicable',
          repairedMotherboard: isAccessoryCategory ? false : u.repairedMotherboard,
          replacedPartsList: isAccessoryCategory ? [] : u.replacedPartsList,
          hasDefects: u.hasDefects,
          defectNotes: u.defectNotes.trim(),
          disclosedFaults: u.disclosedFaults,
          unitNotes: u.unitNotes.trim(),
          photoEntries: u.photoEntries.map((p) => ({
            photoType: p.photoType,
            url: p.url,
            fileAttachmentId: p.fileAttachmentId ?? null,
          })),
        };
      });

      const res = await createGuidedVendorListingApi({
        catalogueModelId: selectedModel.id,
        category: selectedModel.category,
        subcategory: selectedSubcategory || selectedModel.subcategory || undefined,
        brand: selectedModel.brand,
        model: selectedModel.model,
        title: customTitle.trim() || `${selectedModel.brand} ${selectedModel.model}`,
        deviceClassification: isPhoneCategory ? deviceClassification : 'standard_preowned',
        customisationSpec:
          isPhoneCategory && deviceClassification === 'customised_converted'
            ? {
                baseOriginalModel: `${selectedModel.brand} ${selectedModel.model}`,
                displayModelName:
                  customDisplayModelName.trim() ||
                  customTitle.trim() ||
                  `${selectedModel.brand} ${selectedModel.model}`,
                customisationType: customConversionType.trim(),
                shellSwapNotes: customShellSwapNotes.trim(),
              }
            : undefined,
        description: descriptionText.trim(),
        descriptionSource,
        aiDescriptionLogId: aiResult?.logId ?? null,
        warrantyMonths,
        accessoriesIncluded,
        vendorPhotoAuthenticityConfirmed,
        targetStatus,
        sellerId: vendor.id,
        conditionType,
        availabilityType,
        categoryAttributes,
        preorderMeta:
          availabilityType === 'preorder'
            ? ((preorderMetaToSave || preorderMeta) as Record<string, unknown>)
            : null,
        units: unitPayloads,
      });

      if (!res.ok || !res.data?.listing) {
        setStageError(res.error || 'Could not publish listing. Please verify all required fields.');
        return;
      }

      onPublished(res.data.listing, targetStatus);
    } finally {
      setSubmittingListing(null);
    }
  };

  const currentSubcategoryChoices = selectedModel
    ? getSubcategoryChoicesForCategory(selectedModel.category)
    : [];
  const reqSubcategoryChoices = getSubcategoryChoicesForCategory(reqCategory);
  const includedAccessoryChoices =
    ACCESSORIES_INCLUDED_BY_CATEGORY[selectedCategory] || ACCESSORIES_INCLUDED_BY_CATEGORY.accessories;

  const isSelectedProvisional = selectedModel?.status === 'provisional';

  return (
    <div className="space-y-5 text-xs">
      {/* Header Bar */}
      <div className="bg-gradient-to-br from-white via-[#FAF8F4] to-[#F5F0FF] rounded-2xl border border-[#D0BCFC]/75 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D0BCFC] bg-white hover:border-[#A981FF] text-[#30102F] font-semibold min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4 text-[#7E4EF2]" />
            Back
          </button>
          <div>
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#24212B]">
              Add Product Listing
            </h2>
            <p className="text-[11px] text-[#574D66]">
              Category-aware 4-stage upload · Non-blocking catalogue · Up to 3 real photos
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D0BCFC] text-[#30102F] font-semibold tabular-nums">
            <Layers className="w-3.5 h-3.5" />
            Stock: {totalDerivedStock} {totalDerivedStock === 1 ? 'Unit' : 'Units'}
          </span>
        </div>
      </div>

      {/* 4-Stage Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { step: 1 as const, label: '1. Choose Product' },
          { step: 2 as const, label: '2. Product Options' },
          { step: 3 as const, label: isPhoneCategory ? '3. Devices & Photos' : '3. Details & Photos' },
          { step: 4 as const, label: '4. Preview & Publish' },
        ].map((item) => {
          const isCurrent = stage === item.step;
          const isDone = stage > item.step;
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => {
                if (item.step < stage || (selectedModel && item.step === 2)) {
                  setStageError(null);
                  setStage(item.step);
                }
              }}
              className={`px-3 py-2.5 rounded-xl border text-left font-semibold transition-colors min-h-[44px] flex items-center justify-between ${
                isCurrent
                  ? 'bg-[#A981FF] text-white border-[#A981FF]'
                  : isDone
                  ? 'bg-[#D0BCFC] text-[#30102F] border-[#B796FE]'
                  : 'bg-white text-[#665E73] border-[#EAE6F0]'
              }`}
            >
              <span className="truncate">{item.label}</span>
              {isDone && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            </button>
          );
        })}
      </div>

      {stageError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030] flex items-start gap-2"
        >
          <AlertOctagon className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{stageError}</span>
        </div>
      )}

      {provisionalNotice && (
        <div
          data-testid="provisional-model-notice"
          className="p-3.5 rounded-xl bg-[#F5F0FF] border border-[#A981FF]/60 text-[#30102F] flex items-start gap-2"
        >
          <Info className="w-4 h-4 text-[#7E4EF2] shrink-0 mt-0.5" />
          <span>{provisionalNotice}</span>
        </div>
      )}

      {/* STAGE 1: CATEGORY & PRODUCT MODEL */}
      {stage === 1 && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#24212B]">
                Stage 1 — Choose Category &amp; Product
              </h3>
              <p className="text-[11px] text-[#665E73]">
                Pick a category, search the UrPlug catalogue, or add missing model details right away to continue without waiting.
              </p>
            </div>
            <button
              type="button"
              data-testid="toggle-add-missing-model-btn"
              onClick={() => {
                setReqFeedback(null);
                setShowRequestModelForm((prev) => !prev);
              }}
              className="px-3.5 py-2 rounded-xl bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] font-semibold min-h-[44px]"
            >
              {showRequestModelForm ? 'Hide Missing Model Form' : "Can't find your product? Add its details"}
            </button>
          </div>

          {/* 8 Category Quick Selector */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Product categories">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold min-h-[38px] transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-[#24212B] text-white border-[#24212B]'
                  : 'bg-[#FAF9FC] text-[#4A4356] border-[#EAE6F0] hover:border-[#A981FF]'
              }`}
            >
              All Categories
            </button>
            {activeCategories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategoryFilter(c.id);
                  setReqCategory(c.id);
                }}
                className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold min-h-[38px] transition-colors ${
                  categoryFilter === c.id
                    ? 'bg-[#A981FF] text-white border-[#A981FF]'
                    : 'bg-white text-[#30102F] border-[#EAE6F0] hover:border-[#A981FF]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Non-Blocking Path B: Add Missing Product Model */}
          {showRequestModelForm && (
            <form
              onSubmit={handleSubmitMissingModelRequest}
              data-testid="missing-model-form"
              className="p-4 rounded-2xl bg-[#FAF8F4] border border-[#A981FF]/60 space-y-3"
            >
              <div>
                <div className="font-bold text-[#24212B] text-sm">
                  Can’t find your product? Add its details to continue.
                </div>
                <p className="text-[11px] text-[#574D66] mt-0.5">
                  We will attach a provisional model record immediately so you can finish uploading and publishing your listing right now. Release year is optional—leave blank if unknown.
                </p>
              </div>
              {reqFeedback && (
                <div className="p-2.5 rounded-xl bg-[#FFF5F5] border border-[#FED7D7] text-[#C53030]">
                  {reqFeedback}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">Category *</label>
                  <select
                    aria-label="Missing model category"
                    value={reqCategory}
                    onChange={(e) => {
                      setReqCategory(e.target.value);
                      setReqSubcategory('');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">Brand *</label>
                  <input
                    type="text"
                    required
                    aria-label="Missing model brand"
                    value={reqBrand}
                    onChange={(e) => setReqBrand(e.target.value)}
                    placeholder="e.g. Canon, Sony, Apple"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">Model Name *</label>
                  <input
                    type="text"
                    required
                    aria-label="Missing model name"
                    value={reqModelName}
                    onChange={(e) => setReqModelName(e.target.value)}
                    placeholder="e.g. Eis60, WH-1000XM4"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">
                    Release Year <span className="font-normal text-[#716B7B]">(Optional)</span>
                  </label>
                  <input
                    type="number"
                    aria-label="Missing model release year (optional)"
                    value={reqModelYear}
                    onChange={(e) => setReqModelYear(e.target.value)}
                    placeholder="Leave blank if unknown"
                    min={1995}
                    max={2035}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[44px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                {reqSubcategoryChoices.length > 0 && (
                  <div>
                    <label className="block font-medium text-[#30102F] mb-1">
                      Product Type <span className="font-normal text-[#716B7B]">(Optional)</span>
                    </label>
                    <select
                      aria-label="Missing model subtype"
                      value={reqSubcategory}
                      onChange={(e) => setReqSubcategory(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      <option value="">Select type...</option>
                      {reqSubcategoryChoices.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className={reqSubcategoryChoices.length > 0 ? 'sm:col-span-2' : 'sm:col-span-3'}>
                  <label className="block font-medium text-[#30102F] mb-1">
                    Key Variants / Notes <span className="font-normal text-[#716B7B]">(Optional)</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={reqNotes}
                      onChange={(e) => setReqNotes(e.target.value)}
                      placeholder="e.g. Body only, 24MP, black finish"
                      className="flex-1 min-w-[180px] px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    />
                    <button
                      type="submit"
                      data-testid="submit-missing-model-btn"
                      disabled={submittingModelReq}
                      className="px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold disabled:opacity-50 min-h-[44px] whitespace-nowrap"
                    >
                      {submittingModelReq ? 'Adding...' : 'Add Model & Continue'}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}

          {/* Catalogue Model Requests History */}
          {myRequests.length > 0 && (
            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-1.5">
              <div className="font-semibold text-[#30102F]">Your Submitted Catalogue Models</div>
              <div className="flex flex-wrap gap-2">
                {myRequests.slice(0, 6).map((r) => (
                  <span
                    key={r.id}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] text-[#30102F] ${
                      r.status === 'rejected'
                        ? 'bg-[#FFF5F5] border-[#FED7D7] text-[#C53030]'
                        : r.status === 'approved'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#1E6B43]'
                        : 'bg-white border-[#D0BCFC]'
                    }`}
                  >
                    {r.brand} {r.model} · <strong>{formatModelRequestStatusLabel(r.status)}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#716B7B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-testid="catalogue-model-search-input"
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              placeholder="Search Product Model (e.g. iPhone 15 Pro, Canon EOS R6 II, Sony WH-1000XM5, PS5 Slim)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B] min-h-[44px]"
            />
          </div>

          {loadingModels ? (
            <div className="p-6 text-center text-[#716B7B]">Loading central Product Models...</div>
          ) : catalogueModels.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#FAF8F4] border border-dashed border-[#D0BCFC] text-center space-y-2.5">
              <div className="font-semibold text-[#24212B]">
                No exact catalogue match found for &ldquo;{modelSearch.trim() || categoryFilter}&rdquo;.
              </div>
              <p className="text-[11px] text-[#665E73]">
                You do not need to wait for approval—add the model details directly and finish creating your listing right now.
              </p>
              <button
                type="button"
                onClick={() => {
                  const clean = modelSearch.trim();
                  if (clean) {
                    const parts = clean.split(/\s+/);
                    if (parts.length >= 2) {
                      setReqBrand(parts[0]);
                      setReqModelName(parts.slice(1).join(' '));
                    } else {
                      setReqModelName(clean);
                    }
                  }
                  if (categoryFilter !== 'all') setReqCategory(categoryFilter);
                  setShowRequestModelForm(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                Can’t find your product? Add its details to continue.
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[340px] overflow-y-auto pr-1">
              {catalogueModels.map((model) => {
                const isSelected = selectedModel?.id === model.id;
                const isProv = model.status === 'provisional';
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => handleSelectModel(model)}
                    className={`p-3.5 rounded-2xl border text-left transition-colors space-y-1.5 ${
                      isSelected
                        ? 'bg-[#D0BCFC]/45 border-[#A981FF] ring-1 ring-[#A981FF]'
                        : 'bg-[#FAF9FC] border-[#EAE6F0] hover:border-[#A981FF] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-[#24212B]">
                        {model.brand} {model.model}
                      </span>
                      {isProv ? (
                        <span className="px-1.5 py-0.5 rounded bg-[#D0BCFC] text-[#30102F] text-[9px] font-semibold shrink-0">
                          Provisional
                        </span>
                      ) : model.modelYear ? (
                        <span className="text-[10px] font-mono text-[#716B7B] tabular-nums shrink-0">
                          {model.modelYear}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-[#665E73] capitalize">
                      {model.category.replace(/_/g, ' ')}
                      {model.subcategory ? ` · ${model.subcategory}` : ''}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {selectedModel && (
            <div className="p-4 rounded-2xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[#24212B]">
                  Selected: {selectedModel.brand} {selectedModel.model}
                </div>
                {isSelectedProvisional && (
                  <span className="px-2 py-0.5 rounded bg-[#D0BCFC] text-[#30102F] text-[10px] font-semibold">
                    Provisional Model · Continue Freely
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#30102F] mb-1">
                    Listing Title *
                  </label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder={`${selectedModel.brand} ${selectedModel.model}`}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                  />
                </div>
                {currentSubcategoryChoices.length > 0 && (
                  <div>
                    <label className="block font-medium text-[#30102F] mb-1">
                      {isCameraCategory
                        ? 'Camera Type *'
                        : isAudioCategory
                        ? 'Audio Product Type *'
                        : isGamingCategory
                        ? 'Gaming Product Type *'
                        : isAccessoryCategory
                        ? 'Accessory Category *'
                        : 'Subcategory'}
                    </label>
                    <select
                      aria-label="Product subtype"
                      value={selectedSubcategory}
                      onChange={(e) => {
                        const nextSub = e.target.value;
                        setSelectedSubcategory(nextSub);
                        setUnits((prev) =>
                          prev.map((u) => ({
                            ...u,
                            subcategorySpecsJson: {
                              ...buildInitialSpecsForCategory(selectedModel.category, nextSub),
                              ...u.subcategorySpecsJson,
                              ...(isCameraCategory
                                ? { 'Camera Type': nextSub }
                                : isAudioCategory
                                ? { 'Audio Type': nextSub }
                                : isGamingCategory
                                ? { 'Gaming Type': nextSub }
                                : isAccessoryCategory
                                ? { 'Accessory Category': nextSub }
                                : {}),
                            },
                          }))
                        );
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      {currentSubcategoryChoices.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {isPhoneCategory && (
                <div className="space-y-2">
                  <label className="block font-medium text-[#30102F]">
                    Device Classification
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setDeviceClassification('standard_preowned')}
                      className={`p-3 rounded-xl border text-left min-h-[44px] ${
                        deviceClassification === 'standard_preowned'
                          ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F] font-semibold'
                          : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                      }`}
                    >
                      Standard Foreign-Used Device
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeviceClassification('customised_converted')}
                      className={`p-3 rounded-xl border text-left min-h-[44px] ${
                        deviceClassification === 'customised_converted'
                          ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F] font-semibold'
                          : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                      }`}
                    >
                      Customised / Body-Converted Build
                    </button>
                  </div>
                  {deviceClassification === 'customised_converted' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                      <input
                        type="text"
                        value={customDisplayModelName}
                        onChange={(e) => setCustomDisplayModelName(e.target.value)}
                        placeholder={`Display Build Name (includes ${selectedModel.model})`}
                        className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B]"
                      />
                      <input
                        type="text"
                        value={customConversionType}
                        onChange={(e) => setCustomConversionType(e.target.value)}
                        placeholder="Conversion Type"
                        className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B]"
                      />
                      <input
                        type="text"
                        value={customShellSwapNotes}
                        onChange={(e) => setCustomShellSwapNotes(e.target.value)}
                        placeholder="Retained OEM parts & housing notes"
                        className="px-3 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B]"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Unified Condition Classification & Availability Mode (Ready Stock vs Preorder) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#EAE6F0]">
                <div className="space-y-1.5">
                  <label className="block font-medium text-[#30102F]">
                    Condition Classification
                  </label>
                  <select
                    data-testid="wizard-condition-type-select"
                    value={conditionType}
                    onChange={(e) => setConditionType(e.target.value as ConditionClassification)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                  >
                    {CONDITION_CLASSIFICATIONS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[#665E73]">
                    {CONDITION_CLASSIFICATIONS.find((c) => c.id === conditionType)?.summary}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-medium text-[#30102F]">
                    Fulfillment / Availability Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="wizard-availability-ready-btn"
                      onClick={() => setAvailabilityType('ready_stock')}
                      className={`px-3 py-2.5 rounded-xl border text-left text-xs min-h-[44px] ${
                        availabilityType === 'ready_stock'
                          ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F] font-semibold'
                          : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                      }`}
                    >
                      Ready Stock
                    </button>
                    <button
                      type="button"
                      data-testid="wizard-availability-preorder-btn"
                      onClick={() => setAvailabilityType('preorder')}
                      className={`px-3 py-2.5 rounded-xl border text-left text-xs min-h-[44px] ${
                        availabilityType === 'preorder'
                          ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F] font-semibold'
                          : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                      }`}
                    >
                      Preorder Sourcing
                    </button>
                  </div>
                </div>
              </div>

              <PreorderListingFields
                enabled={availabilityType === 'preorder'}
                canPublishPreorder={Boolean(vendorOperatingProfile?.canPublishPreorder)}
                cannotPublishReason={vendorOperatingProfile?.cannotPublishReason}
                priceNaira={Number(units[0]?.unitPriceNaira || 0)}
                dispatchLocationLabel={
                  vendor.state
                    ? `${vendor.city ? `${vendor.city}, ` : ''}${vendor.state}`
                    : undefined
                }
                meta={preorderMeta}
                onChange={setPreorderMeta}
                onAcceptAgreement={() => setShowVendorPreorderModal(true)}
              />

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  data-testid="wizard-stage1-continue-btn"
                  onClick={() => {
                    if (!customTitle.trim()) {
                      setStageError('Enter a clear Listing Title before proceeding.');
                      return;
                    }
                    setStageError(null);
                    setStage(2);
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[44px]"
                >
                  Continue to Product Options
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STAGE 2: PRODUCT OPTIONS (Simple single-config default + optional multi-variant) */}
      {stage === 2 && selectedModel && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#24212B]">
                Stage 2 — Product Options ({selectedModel.brand} {selectedModel.model})
              </h3>
              <p className="text-[11px] text-[#665E73]">
                Selling just one configuration? Keep the default option below and continue straight to details &amp; photos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowMultiVariantBuilder((prev) => !prev)}
              className="px-3.5 py-2 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] hover:border-[#A981FF] text-[#30102F] font-semibold min-h-[40px]"
            >
              {showMultiVariantBuilder ? 'Hide Variant Builder' : '+ Add More Options / Variants'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="font-semibold text-[#30102F]">
              Selected Options ({availableOptions.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {availableOptions.map((opt) => (
                <div
                  key={opt.configurationKey}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F]"
                >
                  <span className="font-semibold">{opt.label}</span>
                  {availableOptions.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAvailableOptions((prev) =>
                          prev.filter((o) => o.configurationKey !== opt.configurationKey)
                        )
                      }
                      className="text-[#C53030] hover:underline text-[11px]"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {showMultiVariantBuilder && (
            <div className="p-4 rounded-2xl bg-[#FAF8F4] border border-[#D0BCFC] space-y-3">
              <div className="font-semibold text-[#30102F]">Add Another Configuration Option</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {(isPhoneCategory || isTabletCategory || isLaptopCategory || isGamingConsoleOrHandheld) && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                      Storage
                    </label>
                    <select
                      value={optStorage}
                      onChange={(e) => setOptStorage(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      {(selectedModel.storageOptions?.length
                        ? selectedModel.storageOptions
                        : isLaptopCategory
                        ? ['256GB SSD', '512GB SSD', '1TB SSD', '2TB SSD']
                        : ['64GB', '128GB', '256GB', '512GB', '1TB']
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isLaptopCategory && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                      RAM / Memory
                    </label>
                    <select
                      value={optRam}
                      onChange={(e) => setOptRam(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      {(selectedModel.ramOptions?.length
                        ? selectedModel.ramOptions
                        : ['8GB', '16GB', '24GB', '32GB', '64GB']
                      ).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isCameraCategory && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                      Body / Lens Option
                    </label>
                    <select
                      value={optEdition}
                      onChange={(e) => setOptEdition(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      <option value="Body Only">Body Only</option>
                      <option value="Kit Lens Included">Kit Lens Included</option>
                      <option value="Dual Lens Bundle">Dual Lens Bundle</option>
                    </select>
                  </div>
                )}

                {isGamingConsoleOrHandheld && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                      Edition
                    </label>
                    <select
                      value={optEdition}
                      onChange={(e) => setOptEdition(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      {(selectedModel.editionOptions?.length
                        ? selectedModel.editionOptions
                        : ['Disc Edition', 'Digital Edition', 'OLED', 'Slim', 'Standard']
                      ).map((ed) => (
                        <option key={ed} value={ed}>
                          {ed}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isSmartwatchCategory && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                      Case Size
                    </label>
                    <select
                      value={optCaseSize}
                      onChange={(e) => setOptCaseSize(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      {(selectedModel.caseSizeOptions?.length
                        ? selectedModel.caseSizeOptions
                        : ['40mm', '41mm', '42mm', '44mm', '45mm', '46mm', '49mm']
                      ).map((cs) => (
                        <option key={cs} value={cs}>
                          {cs}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(isTabletCategory || isSmartwatchCategory) && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                      Connectivity
                    </label>
                    <select
                      value={optConnectivity}
                      onChange={(e) => setOptConnectivity(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                    >
                      {(selectedModel.connectivityOptions?.length
                        ? selectedModel.connectivityOptions
                        : isSmartwatchCategory
                        ? ['Bluetooth / GPS', 'GPS + Cellular / LTE']
                        : ['Wi-Fi Only', 'Wi-Fi + Cellular']
                      ).map((cn) => (
                        <option key={cn} value={cn}>
                          {cn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isAccessoryCategory && (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                        Compatible Device / Model
                      </label>
                      <input
                        type="text"
                        value={optCompatibleDevices}
                        onChange={(e) => setOptCompatibleDevices(e.target.value)}
                        placeholder="e.g. iPhone 16 Pro, MacBook Air"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                        Size / Connector
                      </label>
                      <input
                        type="text"
                        value={optConnectorOrSize}
                        onChange={(e) => setOptConnectorOrSize(e.target.value)}
                        placeholder="e.g. USB-C 65W, 14-inch"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                    Colour
                  </label>
                  <input
                    type="text"
                    value={optColor}
                    onChange={(e) => setOptColor(e.target.value)}
                    list="urplug-model-colors"
                    placeholder="e.g. Black, Silver"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                  />
                  <datalist id="urplug-model-colors">
                    {(selectedModel.colorOptions || ['Black', 'Silver', 'White', 'Blue']).map((col) => {
                      const colName = typeof col === 'string' ? col : col.name;
                      return <option key={colName} value={colName} />;
                    })}
                  </datalist>
                </div>
              </div>

              <button
                type="button"
                onClick={handleAddOption}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] font-semibold min-h-[40px]"
              >
                <Plus className="w-4 h-4" />
                Add Option
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE6F0]">
            <button
              type="button"
              onClick={() => {
                setStageError(null);
                setStage(1);
              }}
              className="px-4 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#30102F] font-medium min-h-[44px]"
            >
              Back
            </button>
            <button
              type="button"
              data-testid="wizard-stage2-continue-btn"
              onClick={() => {
                if (availableOptions.length === 0) {
                  setStageError('Add at least one option first.');
                  return;
                }
                setStageError(null);
                setStage(3);
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[44px]"
            >
              Continue to {isPhoneCategory ? 'Actual Devices & Photos' : 'Details & Photos'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STAGE 3: CATEGORY-SPECIFIC DETAILS & PHOTOS */}
      {stage === 3 && selectedModel && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#24212B]">
                Stage 3 —{' '}
                {isPhoneCategory
                  ? 'Add Actual Devices & Mandatory Photos'
                  : isAccessoryCategory
                  ? 'Accessory Details, Stock & Photos (1–3)'
                  : `${selectedModel.category.charAt(0).toUpperCase() + selectedModel.category.slice(1)} Details & Photos (1–3)`}
              </h3>
              <p className="text-[11px] text-[#665E73]">
                {isPhoneCategory
                  ? 'Each phone requires Front, Back, and Frame actual photos plus a unique IMEI or Serial.'
                  : 'Upload 1 to 3 clear product photographs. Only essential fields are required—optional specs can be left blank.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddUnitRow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] font-semibold min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              {isPhoneCategory ? 'Add Another Device' : 'Add Another Variant / Item'}
            </button>
          </div>

          {/* Category-Specific Structured Attributes (Gaming games/mods, Camera kit/shutter, Laptop specs, Monitor panel, Phone parts history, etc.) */}
          {(() => {
            const catVal = validateCategoryAttributes(
              selectedModel.category,
              categoryAttributes,
              conditionType
            );
            return (
              <div className="bg-[#FAF8F4] rounded-2xl border border-[#EAE6F0] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#24212B]">
                      Category-Specific Specifications &amp; Disclosures
                    </h4>
                    <p className="text-[11px] text-[#665E73]">
                      Tailored strictly to {selectedModel.category.replace(/_/g, ' ')} listings — irrelevant specs stay hidden.
                    </p>
                  </div>
                </div>
                <CategoryAttributeFields
                  category={selectedModel.category}
                  values={categoryAttributes}
                  onChange={setCategoryAttributes}
                  validationErrors={Object.keys(categoryAttributes).length > 0 ? catVal.errors : []}
                  validationWarnings={catVal.warnings}
                />
              </div>
            );
          })()}

          {units.map((unit, idx) => {
            const frontPhoto = unit.photoEntries.find((p) => p.photoType === 'front');
            const backPhoto = unit.photoEntries.find((p) => p.photoType === 'back');
            const framePhoto = unit.photoEntries.find((p) => p.photoType === 'frame');
            const defectPhotos = unit.photoEntries.filter((p) => p.photoType === 'defect');
            const specs = unit.subcategorySpecsJson || {};

            return (
              <div
                key={unit.localId}
                className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EAE6F0]">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-[#D0BCFC] text-[#30102F] font-semibold">
                      {isPhoneCategory ? `Actual Device #${idx + 1}` : `Configuration #${idx + 1}`}
                    </span>
                    <span className="font-medium text-[#24212B]">{unit.configurationKey}</span>
                  </div>
                  {units.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setUnits((prev) => prev.filter((u) => u.localId !== unit.localId))
                      }
                      className="inline-flex items-center gap-1 text-[#C53030] font-medium hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>

                {/* Core Pricing, Condition, Stock & Identifier */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-[#30102F] mb-1">
                      Option
                    </label>
                    <select
                      value={unit.configurationKey}
                      onChange={(e) => {
                        const matched = availableOptions.find((o) => o.configurationKey === e.target.value);
                        if (matched) {
                          updateUnitField(unit.localId, {
                            configurationKey: matched.configurationKey,
                            storage: matched.storage,
                            ram: matched.ram,
                            color: matched.color,
                          });
                        }
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B] min-h-[44px]"
                    >
                      {availableOptions.map((o) => (
                        <option key={o.configurationKey} value={o.configurationKey}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-[#30102F] mb-1">
                      Condition Grade *
                    </label>
                    <select
                      aria-label="Condition grade"
                      value={unit.cosmeticGrade}
                      onChange={(e) =>
                        updateUnitField(unit.localId, {
                          cosmeticGrade: e.target.value as CosmeticGrade,
                        })
                      }
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B] min-h-[44px]"
                    >
                      <option value="Grade A">
                        {isAccessoryCategory ? 'New / Like New (Grade A)' : 'Grade A (Excellent · Clean Only)'}
                      </option>
                      <option value="Grade B">Grade B (Very Good)</option>
                      <option value="Grade C">Grade C (Good)</option>
                      <option value="Grade D">Grade D (Fair / Visible Wear)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-[#30102F] mb-1">
                      Price (₦) *
                    </label>
                    <input
                      type="number"
                      min={isAccessoryCategory ? 500 : 1000}
                      aria-label="Unit price in Naira"
                      value={unit.unitPriceNaira}
                      onChange={(e) =>
                        updateUnitField(unit.localId, { unitPriceNaira: e.target.value })
                      }
                      placeholder={isAccessoryCategory ? 'e.g. 15000' : 'e.g. 480000'}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] font-semibold tabular-nums min-h-[44px]"
                    />
                  </div>

                  {isPhoneCategory ? (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-medium text-[#30102F]">
                          IMEI / Serial Number *
                        </label>
                        <button
                          type="button"
                          onClick={() => updateUnitField(unit.localId, { maskImei: !unit.maskImei })}
                          className="text-[11px] text-[#5E38C2] inline-flex items-center gap-0.5 font-medium"
                        >
                          {unit.maskImei ? (
                            <>
                              <Eye className="w-3 h-3" /> Show
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3 h-3" /> Mask
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type={unit.maskImei ? 'password' : 'text'}
                        value={unit.imeiOrSerial}
                        onChange={(e) => updateUnitField(unit.localId, { imeiOrSerial: e.target.value })}
                        placeholder="15-digit IMEI or serial"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B] font-mono min-h-[44px]"
                      />
                      {unit.imeiOrSerial.trim().length >= 5 && (
                        <div className="text-[10px] text-[#716B7B] mt-1 flex items-center gap-1">
                          <Lock className="w-3 h-3 text-[#A981FF]" />
                          Encrypted · {maskImeiPreview(unit.imeiOrSerial)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="block font-medium text-[#30102F] mb-1">
                        Available Quantity *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        aria-label="Available stock quantity"
                        value={unit.quantityAvailable}
                        onChange={(e) =>
                          updateUnitField(unit.localId, { quantityAvailable: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] font-semibold tabular-nums min-h-[44px]"
                      />
                    </div>
                  )}
                </div>

                {/* CATEGORY-SPECIFIC FIELDS */}

                {/* A. CAMERAS */}
                {isCameraCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Camera Details (Only essential details required)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Lens Included?
                        </label>
                        <select
                          aria-label="Lens included"
                          value={specs['Lens Included'] || 'No (Body Only)'}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Lens Included', e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="No (Body Only)">No — Body Only</option>
                          <option value="Yes (Lens Included)">Yes — Lens Included</option>
                        </select>
                      </div>
                      {specs['Lens Included'] === 'Yes (Lens Included)' && (
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Included Lens Model
                          </label>
                          <input
                            type="text"
                            value={specs['Lens Model'] || ''}
                            onChange={(e) => updateUnitSpec(unit.localId, 'Lens Model', e.target.value)}
                            placeholder="e.g. 24-105mm f/4 IS USM"
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Lens Mount (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Lens Mount'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Lens Mount', e.target.value)}
                          placeholder="e.g. Canon RF / EF, Sony E"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Megapixels (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Megapixels'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Megapixels', e.target.value)}
                          placeholder="e.g. 24.2MP"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Video Capability (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Video Resolution'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Video Resolution', e.target.value)}
                          placeholder="e.g. 4K 60fps"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Sensor Size (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Sensor Size'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Sensor Size', e.target.value)}
                          placeholder="e.g. Full Frame, APS-C"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Shutter Count (Optional)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={unit.cameraShutterCount}
                          onChange={(e) =>
                            updateUnitField(unit.localId, { cameraShutterCount: e.target.value })
                          }
                          placeholder="Leave blank if unknown"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Battery &amp; Charger
                        </label>
                        <select
                          value={specs['Battery & Charger'] || 'Battery + Charger Included'}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Battery & Charger', e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Battery + Charger Included">Battery + Charger Included</option>
                          <option value="Battery Only (No Charger)">Battery Only (No Charger)</option>
                          <option value="Body Only (No Battery/Charger)">No Battery / Charger</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Serial Number (Optional)
                        </label>
                        <input
                          type="text"
                          value={unit.imeiOrSerial}
                          onChange={(e) => updateUnitField(unit.localId, { imeiOrSerial: e.target.value })}
                          placeholder="Optional serial / SKU"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] font-mono min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* B. SMARTWATCHES */}
                {isSmartwatchCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Smartwatch Details
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Case Size (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Case Size'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Case Size', e.target.value)}
                          placeholder="e.g. 44mm, 45mm, 49mm"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Connectivity
                        </label>
                        <select
                          aria-label="Smartwatch connectivity"
                          value={specs['Connectivity'] || 'Bluetooth / GPS'}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Connectivity', e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Bluetooth / GPS">Bluetooth / GPS</option>
                          <option value="GPS + Cellular / LTE">GPS + Cellular / LTE</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Phone Compatibility
                        </label>
                        <select
                          aria-label="Smartwatch compatibility"
                          value={specs['Compatibility'] || 'iOS & Android'}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Compatibility', e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="iOS & Android">iOS &amp; Android</option>
                          <option value="iOS (iPhone) Only">iOS (iPhone) Only</option>
                          <option value="Android Only">Android Only</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Colour
                        </label>
                        <input
                          type="text"
                          value={unit.color}
                          onChange={(e) => updateUnitField(unit.localId, { color: e.target.value })}
                          placeholder="e.g. Midnight, Starlight"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Strap / Band Info (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Strap / Band'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Strap / Band', e.target.value)}
                          placeholder="e.g. Sport Loop included"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Battery Health % (Optional)
                        </label>
                        <input
                          type="number"
                          min={40}
                          max={100}
                          value={unit.batteryHealth}
                          onChange={(e) => updateUnitField(unit.localId, { batteryHealth: e.target.value })}
                          placeholder="Optional"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* C. AUDIO */}
                {isAudioCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Audio Equipment Details
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Wired or Wireless
                        </label>
                        <select
                          aria-label="Audio connection mode"
                          value={specs['Connection Mode'] || 'Wireless'}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Connection Mode', e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Wireless">Wireless (Bluetooth)</option>
                          <option value="Wired">Wired</option>
                          <option value="Both (Wired & Wireless)">Both (Wired &amp; Wireless)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Connectivity Details (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Connectivity'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Connectivity', e.target.value)}
                          placeholder="e.g. Bluetooth 5.3, USB-C, 3.5mm, XLR"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Noise Cancellation (Optional)
                        </label>
                        <select
                          value={specs['Active Noise Cancellation'] || 'Not Applicable'}
                          onChange={(e) =>
                            updateUnitSpec(unit.localId, 'Active Noise Cancellation', e.target.value)
                          }
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Yes (ANC Supported)">Yes (Active Noise Cancellation)</option>
                          <option value="No">No</option>
                          <option value="Not Applicable">Not Applicable</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Colour
                        </label>
                        <input
                          type="text"
                          value={unit.color}
                          onChange={(e) => updateUnitField(unit.localId, { color: e.target.value })}
                          placeholder="e.g. Black, Silver"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Included Cables / Case / Accessories (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Included Accessories'] || ''}
                          onChange={(e) =>
                            updateUnitSpec(unit.localId, 'Included Accessories', e.target.value)
                          }
                          placeholder="e.g. Charging case, USB-C cable, extra ear tips"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* D. GAMING (Dynamic split: Console/Handheld vs Controller/Accessory/Game) */}
                {isGamingCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      {isGamingConsoleOrHandheld
                        ? 'Console / Handheld Details'
                        : 'Platform Compatibility & Accessory Details'}
                    </div>
                    {isGamingConsoleOrHandheld ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Storage Capacity (Optional)
                          </label>
                          <input
                            type="text"
                            value={unit.storage || specs['Storage'] || ''}
                            onChange={(e) => {
                              updateUnitField(unit.localId, { storage: e.target.value });
                              updateUnitSpec(unit.localId, 'Storage', e.target.value);
                            }}
                            placeholder="e.g. 825GB, 1TB"
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Edition / Version
                          </label>
                          <select
                            aria-label="Console edition"
                            value={specs['Edition'] || 'Standard Disc Edition'}
                            onChange={(e) => updateUnitSpec(unit.localId, 'Edition', e.target.value)}
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          >
                            <option value="Standard Disc Edition">Disc Edition</option>
                            <option value="Digital Edition">Digital Edition</option>
                            <option value="OLED Model">OLED Model</option>
                            <option value="Slim / Special Edition">Slim / Special Edition</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Included Controllers
                          </label>
                          <input
                            type="text"
                            value={specs['Included Controllers'] || ''}
                            onChange={(e) =>
                              updateUnitSpec(unit.localId, 'Included Controllers', e.target.value)
                            }
                            placeholder="e.g. 1 DualSense, 2 Joy-Cons"
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Included Games (Optional)
                          </label>
                          <input
                            type="text"
                            value={specs['Included Games'] || ''}
                            onChange={(e) => updateUnitSpec(unit.localId, 'Included Games', e.target.value)}
                            placeholder="e.g. FC 25, Spider-Man 2"
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Power &amp; Network Accessories (Optional)
                          </label>
                          <input
                            type="text"
                            value={specs['Power & Cables'] || ''}
                            onChange={(e) => updateUnitSpec(unit.localId, 'Power & Cables', e.target.value)}
                            placeholder="e.g. Original power cord + HDMI 2.1 cable"
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Compatible Platform *
                          </label>
                          <select
                            aria-label="Compatible gaming platform"
                            value={specs['Platform'] || 'PlayStation 5'}
                            onChange={(e) => updateUnitSpec(unit.localId, 'Platform', e.target.value)}
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          >
                            {GAMING_PLATFORMS.map((pl) => (
                              <option key={pl} value={pl}>
                                {pl}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            Colour / Edition (Optional)
                          </label>
                          <input
                            type="text"
                            value={unit.color}
                            onChange={(e) => updateUnitField(unit.localId, { color: e.target.value })}
                            placeholder="e.g. Cosmic Red, Midnight Black"
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* E. LAPTOPS */}
                {isLaptopCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Laptop Specifications
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Processor / Chip (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Processor'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Processor', e.target.value)}
                          placeholder="e.g. Apple M2, Intel Core i7-1365U"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          RAM (Optional)
                        </label>
                        <input
                          type="text"
                          value={unit.ram || ''}
                          onChange={(e) => updateUnitField(unit.localId, { ram: e.target.value })}
                          placeholder="e.g. 16GB"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Storage (Optional)
                        </label>
                        <input
                          type="text"
                          value={unit.storage || ''}
                          onChange={(e) => updateUnitField(unit.localId, { storage: e.target.value })}
                          placeholder="e.g. 512GB SSD"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Screen Size (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Screen Size'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Screen Size', e.target.value)}
                          placeholder="e.g. 13.6-inch, 14-inch"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Graphics / GPU (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Graphics'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Graphics', e.target.value)}
                          placeholder="e.g. Integrated, RTX 4060"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Battery Health % (Optional)
                        </label>
                        <input
                          type="number"
                          min={40}
                          max={100}
                          value={unit.batteryHealth}
                          onChange={(e) => updateUnitField(unit.localId, { batteryHealth: e.target.value })}
                          placeholder="Leave blank if unknown"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* F. TABLETS */}
                {isTabletCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Tablet Details
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Storage (Optional)
                        </label>
                        <input
                          type="text"
                          value={unit.storage || ''}
                          onChange={(e) => updateUnitField(unit.localId, { storage: e.target.value })}
                          placeholder="e.g. 128GB, 256GB"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Screen Size (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Screen Size'] || ''}
                          onChange={(e) => updateUnitSpec(unit.localId, 'Screen Size', e.target.value)}
                          placeholder="e.g. 10.9-inch, 11-inch"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Connectivity
                        </label>
                        <select
                          value={specs['Connectivity'] || 'Wi-Fi Only'}
                          onChange={(e) => {
                            updateUnitSpec(unit.localId, 'Connectivity', e.target.value);
                            if (e.target.value === 'Wi-Fi Only') {
                              updateUnitField(unit.localId, { simLockStatus: 'Wi-Fi Only' });
                            }
                          }}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Wi-Fi Only">Wi-Fi Only</option>
                          <option value="Wi-Fi + Cellular">Wi-Fi + Cellular</option>
                        </select>
                      </div>
                      {specs['Connectivity'] === 'Wi-Fi + Cellular' && (
                        <div>
                          <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                            SIM Status
                          </label>
                          <select
                            value={unit.simLockStatus}
                            onChange={(e) => updateUnitField(unit.localId, { simLockStatus: e.target.value })}
                            className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                          >
                            <option value="Factory Unlocked">Factory Unlocked</option>
                            <option value="eSIM Only (Unlocked)">eSIM Only (Unlocked)</option>
                            <option value="Carrier Locked (Disclosed)">Carrier Locked (Disclosed)</option>
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* G. ACCESSORIES */}
                {isAccessoryCategory && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Accessory Compatibility &amp; Specs
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Compatible Devices / Models *
                        </label>
                        <input
                          type="text"
                          aria-label="Compatible devices"
                          value={specs['Compatible Devices'] || ''}
                          onChange={(e) =>
                            updateUnitSpec(unit.localId, 'Compatible Devices', e.target.value)
                          }
                          placeholder="e.g. iPhone 16 / 16 Pro, MacBook Air M2/M3"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Colour
                        </label>
                        <input
                          type="text"
                          value={unit.color}
                          onChange={(e) => updateUnitField(unit.localId, { color: e.target.value })}
                          placeholder="e.g. Matte Black, Clear"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Size / Connector / Wattage (Optional)
                        </label>
                        <input
                          type="text"
                          value={specs['Size / Connector'] || ''}
                          onChange={(e) =>
                            updateUnitSpec(unit.localId, 'Size / Connector', e.target.value)
                          }
                          placeholder="e.g. 20W USB-C, 14-inch, 256GB SD"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          SKU / Serial (Optional)
                        </label>
                        <input
                          type="text"
                          value={unit.imeiOrSerial}
                          onChange={(e) => updateUnitField(unit.localId, { imeiOrSerial: e.target.value })}
                          placeholder="Optional internal SKU"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] font-mono min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* H. PHONES — Keep FULL existing checks intact */}
                {isPhoneCategory && (
                  <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0] space-y-4">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#5B4F6B]">
                      Phone Condition &amp; Device Checks
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Battery Health (%)
                        </label>
                        <input
                          type="number"
                          min={40}
                          max={100}
                          value={unit.batteryHealth}
                          onChange={(e) => updateUnitField(unit.localId, { batteryHealth: e.target.value })}
                          placeholder="e.g. 91"
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] tabular-nums min-h-[44px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          SIM / Network Status
                        </label>
                        <select
                          value={unit.simLockStatus}
                          onChange={(e) => updateUnitField(unit.localId, { simLockStatus: e.target.value })}
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Factory Unlocked">Factory Unlocked</option>
                          <option value="Physical SIM + eSIM Unlocked">Physical SIM + eSIM Unlocked</option>
                          <option value="eSIM Only (Unlocked)">eSIM Only (Unlocked)</option>
                          <option value="Carrier Locked (Disclosed)">Carrier Locked (Disclosed)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Screen Originality
                        </label>
                        <select
                          value={unit.screenOriginality}
                          onChange={(e) =>
                            updateUnitField(unit.localId, { screenOriginality: e.target.value })
                          }
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        >
                          <option value="Original Factory Screen">Original Factory Screen</option>
                          <option value="OEM Replacement Screen">OEM Replacement Screen</option>
                          <option value="Third-Party Replacement Screen">Third-Party Replacement Screen</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                          Biometrics / Sensors
                        </label>
                        <input
                          type="text"
                          value={unit.biometricStatus}
                          onChange={(e) =>
                            updateUnitField(unit.localId, { biometricStatus: e.target.value })
                          }
                          className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-white text-[#24212B] min-h-[44px]"
                        />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#EAE6F0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {getCategoryDeviceCheckItems('phones').map((item) => {
                        const currentVal = normalizeSimpleDeviceCheckValue(unit.unitChecklistJson[item.key]);
                        return (
                          <div
                            key={item.key}
                            className="p-2.5 rounded-xl bg-white border border-[#EAE6F0] flex items-center justify-between gap-2"
                          >
                            <div className="text-[11px] font-medium text-[#30102F] truncate">
                              {item.label}
                            </div>
                            <select
                              aria-label={`${item.label} status`}
                              value={currentVal}
                              onChange={(e) => {
                                const nextStatus = e.target.value as SimpleDeviceCheckStatus;
                                const synced = applyDeviceCheckSelection({
                                  category: 'phones',
                                  currentChecklist: unit.unitChecklistJson,
                                  checkKey: item.key,
                                  nextStatus,
                                  currentReplacedParts: unit.replacedPartsList,
                                  currentCosmeticGrade: unit.cosmeticGrade,
                                });
                                updateUnitField(unit.localId, {
                                  unitChecklistJson: synced.unitChecklistJson,
                                  replacedPartsList: synced.replacedPartsList,
                                  cosmeticGrade: synced.cosmeticGrade,
                                  functionalStatus: synced.functionalStatus,
                                  ...(nextStatus === 'Does Not Work' ? { hasDefects: true } : {}),
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-[#EAE6F0] bg-[#FAF9FC] text-[11px] font-medium text-[#30102F] min-h-[36px] shrink-0"
                            >
                              <option value="Works">Works</option>
                              <option value="Does Not Work">Does Not Work</option>
                              <option value="Replaced">Replaced</option>
                              <option value="Not Checked">Not Checked</option>
                            </select>
                          </div>
                        );
                      })}
                    </div>

                    {/* Collapsible Phone More Details (Model number, Region, Cycle Count) */}
                    {(() => {
                      const rvPreview = resolveDeviceRegionalVersion({
                        brand: selectedModel.brand,
                        model: selectedModel.model,
                        hardwareModelNumber: unit.hardwareModelNumber,
                        applePartNumber: unit.applePartNumber,
                        explicitRegionalLabel: unit.regionalVersionLabel,
                      });
                      const isMoreOpen = Boolean(expandedMoreDetails[unit.localId]);
                      const combinedModelValue = unit.applePartNumber || unit.hardwareModelNumber;
                      return (
                        <div className="rounded-xl bg-white border border-[#EAE6F0] overflow-hidden">
                          <button
                            type="button"
                            aria-expanded={isMoreOpen}
                            onClick={() =>
                              setExpandedMoreDetails((prev) => ({
                                ...prev,
                                [unit.localId]: !isMoreOpen,
                              }))
                            }
                            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#F5F0FF]/50 min-h-[44px]"
                          >
                            <span className="font-semibold text-[#30102F] text-xs">
                              More Details (Optional) — Model number, region, battery cycles
                            </span>
                            {isMoreOpen ? (
                              <ChevronUp className="w-4 h-4 text-[#716B7B]" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-[#716B7B]" />
                            )}
                          </button>
                          {isMoreOpen && (
                            <div className="px-4 pb-4 pt-2 border-t border-[#EAE6F0] space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                  <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                                    Model Number (Optional)
                                  </label>
                                  <input
                                    type="text"
                                    value={combinedModelValue}
                                    onChange={(e) => {
                                      const split = splitSingleModelNumberInput(e.target.value);
                                      updateUnitField(unit.localId, split);
                                    }}
                                    placeholder="e.g. MQ9T3LL/A"
                                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono min-h-[44px]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                                    Phone Region (Optional)
                                  </label>
                                  <input
                                    type="text"
                                    value={unit.regionalVersionLabel}
                                    onChange={(e) =>
                                      updateUnitField(unit.localId, {
                                        regionalVersionLabel: e.target.value,
                                      })
                                    }
                                    placeholder="e.g. US, UK, Hong Kong"
                                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] min-h-[44px]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-[#30102F] mb-1">
                                    Battery Cycle Count (Optional)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={5000}
                                    value={unit.batteryCycleCount}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      updateUnitField(unit.localId, {
                                        batteryCycleCount: val,
                                        batteryCycleCountStatus:
                                          val.trim() !== '' ? 'available' : 'not_disclosed',
                                      });
                                    }}
                                    placeholder="e.g. 142"
                                    className="w-full px-3 py-2 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] font-mono tabular-nums min-h-[44px]"
                                  />
                                </div>
                              </div>
                              <div className="text-[10px] text-[#716B7B]">
                                Region Preview: {rvPreview.isConfirmed ? rvPreview.label : 'Not confirmed'} · {REGIONAL_VERSION_EXPLANATION}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Shared Repairs & Defects Disclosure (optional for non-accessories) */}
                <div className="p-3.5 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] space-y-3">
                  <div className="flex flex-wrap gap-4">
                    {!isAccessoryCategory && (
                      <label className="inline-flex items-center gap-2 font-medium text-[#30102F] cursor-pointer min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={unit.repairedMotherboard}
                          onChange={(e) =>
                            updateUnitField(unit.localId, {
                              repairedMotherboard: e.target.checked,
                              ...(e.target.checked && unit.cosmeticGrade === 'Grade A'
                                ? { cosmeticGrade: 'Grade B' }
                                : {}),
                            })
                          }
                          className="accent-[#A981FF]"
                        />
                        <span>Mainboard / Motherboard Repaired</span>
                      </label>
                    )}
                    <label className="inline-flex items-center gap-2 font-medium text-[#30102F] cursor-pointer min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={unit.hasDefects}
                        onChange={(e) =>
                          updateUnitField(unit.localId, {
                            hasDefects: e.target.checked,
                            ...(e.target.checked && isPhoneCategory && unit.cosmeticGrade === 'Grade A'
                              ? { cosmeticGrade: 'Grade B' }
                              : {}),
                          })
                        }
                        className="accent-[#A981FF]"
                      />
                      <span>Disclose Marks, Faults or Missing Items</span>
                    </label>
                  </div>

                  {!isAccessoryCategory && (
                    <div className="flex flex-wrap gap-1.5">
                      {REPLACED_PARTS_CHOICES.map((part) => {
                        const checked = unit.replacedPartsList.includes(part);
                        return (
                          <button
                            key={part}
                            type="button"
                            onClick={() => {
                              const nextParts = checked
                                ? unit.replacedPartsList.filter((p) => p !== part)
                                : [...unit.replacedPartsList, part];
                              updateUnitField(unit.localId, {
                                replacedPartsList: nextParts,
                                ...(nextParts.length > 0 && isPhoneCategory && unit.cosmeticGrade === 'Grade A'
                                  ? { cosmeticGrade: 'Grade B' }
                                  : {}),
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium min-h-[34px] ${
                              checked
                                ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F]'
                                : 'bg-white border-[#EAE6F0] text-[#4A4356]'
                            }`}
                          >
                            {part}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {unit.hasDefects && (
                    <div className="space-y-2 pt-2 border-t border-[#EAE6F0]">
                      <div className="flex flex-wrap gap-1.5">
                        {DISCLOSED_FAULT_PRESETS.map((fault) => {
                          const selected = unit.disclosedFaults.includes(fault);
                          return (
                            <button
                              key={fault}
                              type="button"
                              onClick={() =>
                                updateUnitField(unit.localId, {
                                  disclosedFaults: selected
                                    ? unit.disclosedFaults.filter((f) => f !== fault)
                                    : [...unit.disclosedFaults, fault],
                                })
                              }
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] min-h-[34px] ${
                                selected
                                  ? 'bg-[#D9534F] text-white border-[#D9534F]'
                                  : 'bg-white text-[#30102F] border-[#FED7D7]'
                              }`}
                            >
                              {fault}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={unit.defectNotes}
                        onChange={(e) => updateUnitField(unit.localId, { defectNotes: e.target.value })}
                        placeholder="Explain any mark, fault, or missing accessory in plain English"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#FED7D7] bg-white text-[#24212B] min-h-[44px]"
                      />
                    </div>
                  )}
                </div>

                {/* PHOTO UPLOADER: Strict 3-slot + defect for Phones; Flexible 1–3 Photo Gallery for all other categories */}
                {isPhoneCategory ? (
                  <div className="space-y-2">
                    <div className="font-semibold text-[#30102F] flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-[#A981FF]" />
                      Required Actual Device Photographs (Front, Back, Frame + Defect if disclosed)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {(
                        [
                          { type: 'front', label: 'Front Photo *', current: frontPhoto },
                          { type: 'back', label: 'Back Photo *', current: backPhoto },
                          { type: 'frame', label: 'Frame / Edges *', current: framePhoto },
                          {
                            type: 'defect',
                            label: unit.hasDefects ? 'Defect Close-up *' : 'Defect / Extra Photo',
                            current: defectPhotos[0],
                          },
                        ] as const
                      ).map((slot) => {
                        const isUploading = uploadingPhotoKey === `${unit.localId}-${slot.type}`;
                        return (
                          <div
                            key={slot.type}
                            className="p-3 rounded-xl bg-[#FAF9FC] border border-[#EAE6F0] flex flex-col items-center justify-between gap-2 text-center"
                          >
                            <div className="text-[11px] font-medium text-[#30102F]">{slot.label}</div>
                            {slot.current ? (
                              <div className="relative w-full h-24 rounded-lg overflow-hidden border border-[#D0BCFC]">
                                <SmartImage
                                  src={slot.current.url}
                                  alt={slot.label}
                                  category="phones"
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            ) : (
                              <div className="w-full h-24 rounded-lg border border-dashed border-[#D0BCFC] bg-white flex flex-col items-center justify-center text-[#716B7B] text-[10px]">
                                <Upload className="w-4 h-4 text-[#A981FF] mb-1" />
                                <span>JPG / PNG / WEBP</span>
                              </div>
                            )}
                            <div className="w-full flex items-center gap-1.5">
                              <label className="flex-1 cursor-pointer px-2.5 py-1.5 rounded-lg bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] font-semibold text-[11px] text-center">
                                {isUploading ? 'Uploading...' : slot.current ? 'Replace' : 'Upload'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="sr-only"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) void handleUploadUnitPhoto(unit.localId, slot.type, file);
                                  }}
                                />
                              </label>
                              {slot.current && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveUnitPhoto(unit.localId, slot.type)}
                                  aria-label={`Remove ${slot.label}`}
                                  className="px-2 py-1.5 rounded-lg border border-[#FED7D7] bg-white text-[#C53030] text-[11px] font-medium"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {unit.photoEntries.length > 1 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {unit.photoEntries.map((pe, pIdx) => (
                          <div
                            key={`${pe.photoType}-${pIdx}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF8F4] border border-[#EAE6F0] text-[11px]"
                          >
                            <span className="font-medium capitalize text-[#30102F]">
                              #{pIdx + 1} {pe.photoType}
                            </span>
                            <button
                              type="button"
                              disabled={pIdx === 0}
                              onClick={() => handleReorderUnitPhoto(unit.localId, pIdx, -1)}
                              className="px-1 text-[#30102F] disabled:opacity-30"
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              disabled={pIdx === unit.photoEntries.length - 1}
                              onClick={() => handleReorderUnitPhoto(unit.localId, pIdx, 1)}
                              className="px-1 text-[#30102F] disabled:opacity-30"
                            >
                              →
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <ProductMultiImageUploader
                    photos={unit.photoEntries}
                    onChange={(next) => updateUnitField(unit.localId, { photoEntries: next })}
                    category={selectedModel.category}
                    minPhotos={1}
                    maxPhotos={3}
                    label="Actual Product Photographs"
                    helperText="Upload 1 to 3 clear photos showing different angles of the item. At least 1 photo is required; the first photo is the cover image."
                  />
                )}

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] text-[#30102F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unit.vendorPhotoAuthenticityConfirmed}
                    onChange={(e) =>
                      updateUnitField(unit.localId, {
                        vendorPhotoAuthenticityConfirmed: e.target.checked,
                      })
                    }
                    className="mt-0.5 accent-[#A981FF]"
                  />
                  <span className="text-[11px]">
                    <strong>Photo Authenticity Confirmation *:</strong> I confirm these photographs are genuine, unedited pictures of this actual product in my inventory.
                  </span>
                </label>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setStageError(null);
                setStage(2);
              }}
              className="px-4 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#30102F] font-medium min-h-[44px]"
            >
              Back to Product Options
            </button>
            <button
              type="button"
              data-testid="wizard-stage3-continue-btn"
              onClick={() => {
                const err = validateUnitsBeforeNext();
                if (err) {
                  setStageError(err);
                  return;
                }
                setStageError(null);
                if (!descriptionText.trim()) {
                  void handleGenerateDescription('template');
                }
                setStage(4);
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[44px]"
            >
              Continue to Preview &amp; Publish
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STAGE 4: PREVIEW, DESCRIPTION & PUBLISH */}
      {stage === 4 && selectedModel && (
        <div className="bg-white rounded-2xl border border-[#EAE6F0] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#24212B]">
                Stage 4 — Preview, Description &amp; Publish
              </h3>
              <p className="text-[11px] text-[#665E73]">
                Review how buyers will see your product, polish the description, and publish live or save as a draft.
              </p>
            </div>
            {aiQuota && (
              <span className="px-2.5 py-1 rounded-lg bg-[#FAF8F4] border border-[#D0BCFC] text-[11px] text-[#30102F] tabular-nums">
                AI Helper Quota: {aiQuota.remainingMonthly} / {aiQuota.monthlyQuota} left
              </span>
            )}
          </div>

          {/* Buyer Preview Strip */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#FAF8F4] to-[#F5F0FF] border border-[#D0BCFC] flex flex-wrap gap-4 items-center">
            <div className="flex gap-2">
              {(units[0]?.photoEntries || []).slice(0, 3).map((p, idx) => (
                <div
                  key={`${p.url}-${idx}`}
                  className="w-16 h-16 rounded-xl overflow-hidden border border-[#D0BCFC] bg-white shrink-0 relative"
                >
                  <SmartImage
                    src={p.url}
                    alt={`Preview photo ${idx + 1}`}
                    category={selectedModel.category}
                    className="w-full h-full object-cover"
                  />
                  {idx === 0 && (
                    <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-[#24212B]/80 text-white text-[8px] font-semibold">
                      Cover
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex-1 min-w-[200px] space-y-0.5">
              <div className="text-sm font-bold text-[#24212B]">{customTitle}</div>
              <div className="text-[11px] text-[#574D66] capitalize">
                {selectedModel.category.replace(/_/g, ' ')}
                {selectedSubcategory ? ` · ${selectedSubcategory}` : ''}
                {selectedModel.modelYear ? ` · ${selectedModel.modelYear}` : ''}
              </div>
              <div className="text-sm font-bold text-[#7E4EF2] tabular-nums">
                {formatNaira(
                  Math.min(...units.map((u) => Math.max(500, Number(u.unitPriceNaira) || 500)))
                )}{' '}
                <span className="text-[11px] font-normal text-[#574D66]">
                  · {totalDerivedStock} in stock · {units[0]?.photoEntries.length || 0} photo(s)
                </span>
              </div>
              <div className="text-[11px] text-[#574D66] flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
                <span>
                  Condition: <strong>{CONDITION_CLASSIFICATIONS.find((c) => c.id === conditionType)?.label || conditionType}</strong>
                </span>
                <span>·</span>
                <span>
                  Availability: <strong>{availabilityType === 'preorder' ? 'Preorder Sourcing' : 'Ready Stock'}</strong>
                </span>
                {Object.keys(categoryAttributes).length > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      {Object.keys(categoryAttributes).length} category detail(s) added
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#30102F] mb-1">
                Optional Vendor Notes
              </label>
              <input
                type="text"
                value={vendorNotesForAi}
                onChange={(e) => setVendorNotesForAi(e.target.value)}
                placeholder="Condition highlights, pickup readiness, or extra details"
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B] min-h-[44px]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#30102F] mb-1">
                Vendor Warranty
              </label>
              <select
                value={warrantyMonths}
                onChange={(e) => setWarrantyMonths(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B] min-h-[44px]"
              >
                <option value={0}>0 Months (30-Day Return Policy Applies)</option>
                <option value={3}>3 Months Standard Warranty</option>
                <option value={6}>6 Months Extended Warranty</option>
                <option value={12}>12 Months Warranty</option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-[#30102F] mb-1.5">
              Included Accessories:
            </div>
            <div className="flex flex-wrap gap-2">
              {includedAccessoryChoices.map((acc) => {
                const active = accessoriesIncluded.includes(acc);
                return (
                  <button
                    key={acc}
                    type="button"
                    onClick={() =>
                      setAccessoriesIncluded((prev) =>
                        active ? prev.filter((x) => x !== acc) : [...prev, acc]
                      )
                    }
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-medium min-h-[36px] ${
                      active
                        ? 'bg-[#D0BCFC] border-[#A981FF] text-[#30102F]'
                        : 'bg-[#FAF9FC] border-[#EAE6F0] text-[#4A4356]'
                    }`}
                  >
                    {acc}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generatingDesc !== null}
              onClick={() => void handleGenerateDescription('template')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D0BCFC] hover:bg-[#B796FE] text-[#30102F] font-semibold min-h-[40px] disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              {generatingDesc === 'template' ? 'Building...' : 'Build Structured Summary'}
            </button>
            <button
              type="button"
              disabled={generatingDesc !== null}
              onClick={() => void handleGenerateDescription('ai')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[40px] disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              {generatingDesc === 'ai' ? 'Generating...' : 'Draft Smart Description'}
            </button>
          </div>

          <div>
            <label className="block font-medium text-[#30102F] mb-1">
              Buyer-Facing Description ({descriptionSource === 'gemini' ? 'AI-Assisted Draft' : descriptionSource === 'template' ? 'Structured Summary' : 'Custom'})
            </label>
            <textarea
              rows={5}
              value={descriptionText}
              onChange={(e) => {
                setDescriptionText(e.target.value);
                if (descriptionSource === 'gemini') setAiApproved(false);
              }}
              placeholder="Write or generate a clear, honest description for buyers..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#EAE6F0] bg-[#FAF9FC] text-[#24212B]"
            />
          </div>

          {descriptionSource === 'gemini' && (
            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[#30102F] cursor-pointer">
              <input
                type="checkbox"
                checked={aiApproved}
                onChange={(e) => setAiApproved(e.target.checked)}
                className="mt-0.5 accent-[#A981FF]"
              />
              <span>
                <strong>Vendor Accuracy Approval:</strong> I reviewed this AI-assisted description and confirm it matches my product accurately.
              </span>
            </label>
          )}

          <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FAF8F4] border border-[#D0BCFC] text-[#30102F] cursor-pointer">
            <input
              type="checkbox"
              checked={vendorPhotoAuthenticityConfirmed}
              onChange={(e) => setVendorPhotoAuthenticityConfirmed(e.target.checked)}
              className="mt-0.5 accent-[#A981FF]"
            />
            <span>
              <strong>Listing Photo Authenticity Declaration *:</strong> I confirm all uploaded photographs accurately represent the actual item(s) listed here.
            </span>
          </label>

          {isSelectedProvisional && (
            <div className="p-3 rounded-xl bg-[#F5F0FF] border border-[#D0BCFC] text-[11px] text-[#30102F] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#7E4EF2] shrink-0" />
              <span>
                Your listing will publish with status <strong>Active</strong> immediately (or <strong>Draft</strong> if saved). The provisional catalogue model &ldquo;{selectedModel.brand} {selectedModel.model}&rdquo; stays in a separate admin catalogue-review queue and does not block this listing.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE6F0]">
            <button
              type="button"
              onClick={() => {
                setStageError(null);
                setStage(3);
              }}
              className="px-4 py-2 rounded-xl border border-[#EAE6F0] bg-white text-[#30102F] font-medium min-h-[44px]"
            >
              Back to Details
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="wizard-save-draft-btn"
                disabled={submittingListing !== null}
                onClick={() => void handleSubmitFinalListing('Draft')}
                className="px-4 py-2.5 rounded-xl border border-[#D0BCFC] bg-white hover:bg-[#FAF8F4] text-[#30102F] font-semibold min-h-[44px] disabled:opacity-50"
              >
                {submittingListing === 'Draft' ? 'Saving Draft...' : 'Save as Draft'}
              </button>
              <button
                type="button"
                data-testid="wizard-publish-btn"
                disabled={submittingListing !== null}
                onClick={() => void handleSubmitFinalListing('Active')}
                className="px-5 py-2.5 rounded-xl bg-[#A981FF] hover:bg-[#B796FE] text-white font-semibold min-h-[44px] disabled:opacity-50"
              >
                {submittingListing === 'Active' ? 'Publishing...' : 'Publish Listing'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PreorderPolicyModal
        isOpen={showVendorPreorderModal}
        policyType="vendor"
        onClose={() => setShowVendorPreorderModal(false)}
        onAccepted={() => {
          const token = getAuthSessionToken();
          fetch('/api/vendor/operating-profile', {
            credentials: 'include',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (data) {
                setVendorOperatingProfile({
                  operatingModel: data.operatingModel || 'available_for_delivery',
                  preorderEnabled: Boolean(data.preorderEnabled),
                  canPublishPreorder: Boolean(data.canPublishPreorder),
                  cannotPublishReason: data.cannotPublishReason || null,
                  preorderAgreementAccepted: Boolean(data.preorderAgreementAccepted),
                });
              }
            })
            .catch(() => undefined);
        }}
      />
    </div>
  );
};
