import React, { useMemo, useRef, useState } from 'react';
import {
  CategoryGroup,
  ELECTRONIQUE_GROUPS,
  ELECTROTECHNIQUE_GROUPS,
  INFORMATIQUE_GROUPS,
  Product,
  ProductStockStatus
} from '../data/mockData.ts';
import {
  CsvImportParseResult,
  downloadProductsCsvTemplate,
  parseAndValidateProductsCsv
} from '../utils/csvProducts.ts';
import { useOnlineStatus } from '../utils/pwa.ts';
import { compressImageDataUrl } from '../utils/imageCompression.ts';
import {
  formatProductTitle,
  ProductSpecRow,
  serializeProductSpecRows
} from '../utils/productFormat.ts';
import { uploadProductDatasheetPdf } from '../utils/pdfUpload.ts';
import { sanitizeSafeNavigationUrl } from '../utils/validation.ts';
import {
  compressAndUploadProductImage,
  deriveProductNameFromFilename,
  isValidImageFile,
  PRODUCT_IMAGE_MAX_BYTES,
  PRODUCT_IMAGE_MAX_DIMENSION,
  validateProductImageUrlInput
} from '../utils/productImageUpload.ts';

export type ProductImportMode = 'csv' | 'single' | 'batch';
export type ShopDomainKey = 'electronique' | 'electrotechnique' | 'informatique';

export interface ImportProductsCsvModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingProducts: Product[];
  domainGroups?: Record<ShopDomainKey, CategoryGroup[]>;
  onConfirmImport: (
    productsToImport: Product[],
    options: { upsertByRef: boolean; filename: string; importMode?: ProductImportMode }
  ) => Promise<{ createdCount: number; updatedCount: number }>;
}

interface BatchDraftRow {
  rowKey: string;
  name: string;
  brand: string;
  ref: string;
  domain: ShopDomainKey;
  subGroup: string;
  price: string;
  oldPrice: string;
  stock: string;
  stockStatus: ProductStockStatus;
  description: string;
  specs: string;
  imageUrl: string;
  imageSizeKb?: number;
  imageStorage?: 'supabase' | 'local' | 'inline-webp' | 'https';
  imageUploadState: 'idle' | 'uploading' | 'ready' | 'error';
  imageUploadError?: string;
  pendingFile?: File;
  isPublished: boolean;
  isPromo: boolean;
  isNew: boolean;
}

const DOMAIN_LABELS: Record<ShopDomainKey, string> = {
  electronique: 'Électronique',
  electrotechnique: 'Électrotechnique',
  informatique: 'Informatique'
};

function getGroupsForDomain(
  domain: ShopDomainKey,
  domainGroups?: Record<ShopDomainKey, CategoryGroup[]>
): CategoryGroup[] {
  const source =
    domainGroups?.[domain] ||
    (domain === 'informatique'
      ? INFORMATIQUE_GROUPS
      : domain === 'electrotechnique'
      ? ELECTROTECHNIQUE_GROUPS
      : ELECTRONIQUE_GROUPS);
  return source.filter((g) => g.id !== 'all');
}

function createEmptyBatchRow(
  domain: ShopDomainKey,
  domainGroups?: Record<ShopDomainKey, CategoryGroup[]>,
  overrides?: Partial<BatchDraftRow>
): BatchDraftRow {
  const groups = getGroupsForDomain(domain, domainGroups);
  return {
    rowKey: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    brand: '',
    ref: '',
    domain,
    subGroup: groups[0]?.id || 'general',
    price: '',
    oldPrice: '',
    stock: '',
    stockStatus: 'in_stock',
    description: '',
    specs: '',
    imageUrl: '',
    imageUploadState: 'idle',
    isPublished: true,
    isPromo: false,
    isNew: false,
    ...overrides
  };
}

function buildNormalizedProductFromFields(
  fields: {
    index: number;
    name: string;
    brand?: string;
    ref?: string;
    domain: ShopDomainKey;
    subGroup?: string;
    price: number;
    oldPrice?: number;
    stock: number;
    stockStatus: ProductStockStatus;
    description?: string;
    specsText?: string;
    specsList?: string[];
    datasheetUrl?: string;
    imageUrl?: string;
    videoUrl?: string;
    isPublished: boolean;
    isPromo: boolean;
    isNew: boolean;
    isFeaturedOnHome?: boolean;
  },
  domainGroups?: Record<ShopDomainKey, CategoryGroup[]>
): Product {
  const groups = getGroupsForDomain(fields.domain, domainGroups);
  const matchedGroup = groups.find((g) => g.id === fields.subGroup) || groups[0];
  const effectiveSubGroup = matchedGroup?.id || fields.subGroup || 'general';
  const effectiveCategory =
    fields.domain === 'informatique' ? 'informatique' : matchedGroup?.id || 'general';
  const effectiveCategoryLabel = matchedGroup?.label || DOMAIN_LABELS[fields.domain];

  let effectiveStockStatus: ProductStockStatus = fields.stockStatus;
  let effectiveStock = Math.max(0, Math.round(fields.stock));
  if (effectiveStockStatus === 'in_stock' && effectiveStock <= 0) {
    effectiveStockStatus = 'out_of_stock';
  } else if (effectiveStockStatus === 'out_of_stock') {
    effectiveStock = 0;
  }

  const parsedSpecs = Array.isArray(fields.specsList)
    ? fields.specsList.map((s) => s.trim()).filter(Boolean)
    : (fields.specsText || '')
        .split(/\s*\|\s*|,\s*|\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
  const specs = parsedSpecs;

  const nowStamp = Date.now();
  const cleanImage = (fields.imageUrl || '').trim();
  const cleanDatasheetUrl = sanitizeSafeNavigationUrl(fields.datasheetUrl) || undefined;
  const cleanName = formatProductTitle(fields.name) || fields.name.trim();
  const effectiveRef =
    fields.ref?.trim() || `ELM-${String(nowStamp).slice(-5)}-${String(fields.index + 1).padStart(2, '0')}`;

  return {
    id: `prod-${nowStamp}-${fields.index}-${Math.floor(100 + Math.random() * 900)}`,
    ref: effectiveRef,
    name: cleanName,
    brand: fields.brand?.trim() || undefined,
    domain: fields.domain,
    category: effectiveCategory,
    categoryLabel: effectiveCategoryLabel,
    subGroup: effectiveSubGroup,
    subGroupLabel: matchedGroup?.label,
    price: Math.max(0, Math.round(fields.price)),
    oldPrice: fields.oldPrice && fields.oldPrice > 0 ? Math.round(fields.oldPrice) : undefined,
    stock: effectiveStock,
    stockStatus: effectiveStockStatus,
    inStock: effectiveStockStatus === 'in_stock' && effectiveStock > 0,
    description: (fields.description || '').trim(),
    specs,
    details: specs,
    image: cleanImage,
    hasRealPhoto: Boolean(cleanImage),
    videoUrl: fields.videoUrl?.trim() || undefined,
    ...(cleanDatasheetUrl ? { datasheetUrl: cleanDatasheetUrl, pdfUrl: cleanDatasheetUrl } : {}),
    isPublished: fields.isPublished,
    isDraft: !fields.isPublished,
    isPromo: Boolean(fields.isPromo || (fields.oldPrice && fields.oldPrice > fields.price)),
    isNew: fields.isNew,
    isNewArrival: fields.isNew,
    isFlashSale: false,
    isFeaturedOnHome: Boolean(fields.isFeaturedOnHome),
    isPremium: Boolean(fields.isFeaturedOnHome)
  };
}

export const ImportProductsCsvModal: React.FC<ImportProductsCsvModalProps> = ({
  isOpen,
  onClose,
  existingProducts,
  domainGroups,
  onConfirmImport
}) => {
  const [activeMode, setActiveMode] = useState<ProductImportMode>('csv');
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  // --- Mode 1 : CSV ---
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [defaultDomain, setDefaultDomain] = useState<'auto' | ShopDomainKey>('auto');
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'errors'>('all');
  const [upsertByRef, setUpsertByRef] = useState<boolean>(true);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [csvRowImages, setCsvRowImages] = useState<Record<number, string>>({});
  const [csvUploadingLine, setCsvUploadingLine] = useState<number | null>(null);
  const [csvEditingUrlLine, setCsvEditingUrlLine] = useState<number | null>(null);

  // --- Mode 2 : Ajout unitaire ---
  const [singleName, setSingleName] = useState<string>('');
  const [singleBrand, setSingleBrand] = useState<string>('');
  const [singleRef, setSingleRef] = useState<string>('');
  const [singleDomain, setSingleDomain] = useState<ShopDomainKey>('electronique');
  const [singleSubGroup, setSingleSubGroup] = useState<string>(
    () => getGroupsForDomain('electronique', domainGroups)[0]?.id || 'general'
  );
  const [singlePrice, setSinglePrice] = useState<string>('');
  const [singleOldPrice, setSingleOldPrice] = useState<string>('');
  const [singleStock, setSingleStock] = useState<string>('');
  const [singleStockStatus, setSingleStockStatus] = useState<ProductStockStatus>('in_stock');
  const [singleDescription, setSingleDescription] = useState<string>('');
  const [singleSpecRows, setSingleSpecRows] = useState<ProductSpecRow[]>([]);
  const [singleDatasheetUrl, setSingleDatasheetUrl] = useState<string>('');
  const [singlePdfUploading, setSinglePdfUploading] = useState<boolean>(false);
  const [singlePdfStatus, setSinglePdfStatus] = useState<string>('');
  const [singleImageUrl, setSingleImageUrl] = useState<string>('');
  const [singleImageStatus, setSingleImageStatus] = useState<string>('');
  const [singleImageUploading, setSingleImageUploading] = useState<boolean>(false);
  const [singlePublished, setSinglePublished] = useState<boolean>(true);
  const [singlePromo, setSinglePromo] = useState<boolean>(false);
  const [singleNew, setSingleNew] = useState<boolean>(false);
  const [singleFeatured, setSingleFeatured] = useState<boolean>(false);

  // --- Mode 3 : Import multiple / par lot ---
  const [batchDefaultDomain, setBatchDefaultDomain] = useState<ShopDomainKey>('electronique');
  const [batchRows, setBatchRows] = useState<BatchDraftRow[]>(() => [
    createEmptyBatchRow('electronique', domainGroups)
  ]);
  const [batchUpsertByRef, setBatchUpsertByRef] = useState<boolean>(true);
  const [batchImageProgress, setBatchImageProgress] = useState<{ done: number; total: number } | null>(
    null
  );

  const parseResult = useMemo<CsvImportParseResult | null>(() => {
    if (!rawBuffer) return null;
    return parseAndValidateProductsCsv(rawBuffer, existingProducts, domainGroups, {
      defaultDomain: defaultDomain === 'auto' ? undefined : defaultDomain
    });
  }, [rawBuffer, existingProducts, domainGroups, defaultDomain]);

  const filteredPreviewRows = useMemo(() => {
    if (!parseResult) return [];
    if (previewFilter === 'valid') return parseResult.rows.filter((r) => r.isValid);
    if (previewFilter === 'errors') return parseResult.rows.filter((r) => !r.isValid);
    return parseResult.rows;
  }, [parseResult, previewFilter]);

  const singleSubGroups = useMemo(
    () => getGroupsForDomain(singleDomain, domainGroups),
    [singleDomain, domainGroups]
  );

  const singleImageCheck = useMemo(
    () => validateProductImageUrlInput(singleImageUrl),
    [singleImageUrl]
  );

  const batchReadyStats = useMemo(() => {
    let validCount = 0;
    let uploadingCount = 0;
    let errorImageCount = 0;
    for (const row of batchRows) {
      if (row.imageUploadState === 'uploading') uploadingCount += 1;
      if (row.imageUploadState === 'error') errorImageCount += 1;
      const cleanName = formatProductTitle(row.name);
      const parsedPrice = row.price.trim() !== '' ? Number(row.price) : NaN;
      const urlCheck = validateProductImageUrlInput(row.imageUrl);
      if (cleanName && Number.isFinite(parsedPrice) && parsedPrice >= 0 && urlCheck.valid) {
        validCount += 1;
      }
    }
    return { validCount, uploadingCount, errorImageCount };
  }, [batchRows]);

  if (!isOpen) return null;

  const resetCsvState = () => {
    setSelectedFileName('');
    setRawBuffer(null);
    setDefaultDomain('auto');
    setPreviewFilter('all');
    setCsvRowImages({});
    setCsvUploadingLine(null);
    setCsvEditingUrlLine(null);
    setImportError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const resetSingleState = () => {
    setSingleName('');
    setSingleBrand('');
    setSingleRef('');
    setSingleDomain('electronique');
    setSingleSubGroup(getGroupsForDomain('electronique', domainGroups)[0]?.id || 'general');
    setSinglePrice('');
    setSingleOldPrice('');
    setSingleStock('');
    setSingleStockStatus('in_stock');
    setSingleDescription('');
    setSingleSpecRows([]);
    setSingleDatasheetUrl('');
    setSinglePdfUploading(false);
    setSinglePdfStatus('');
    setSingleImageUrl('');
    setSingleImageStatus('');
    setSingleImageUploading(false);
    setSinglePublished(true);
    setSinglePromo(false);
    setSingleNew(false);
    setSingleFeatured(false);
  };

  const resetBatchState = () => {
    setBatchRows([createEmptyBatchRow(batchDefaultDomain, domainGroups)]);
    setBatchImageProgress(null);
  };

  const handleClose = () => {
    if (isImporting || singleImageUploading || batchReadyStats.uploadingCount > 0) return;
    resetCsvState();
    resetSingleState();
    resetBatchState();
    onClose();
  };

  // --- CSV handlers ---
  const processCsvFile = async (file: File) => {
    setImportError(null);
    if (
      !file.name.toLowerCase().endsWith('.csv') &&
      file.type &&
      !file.type.includes('csv') &&
      !file.type.includes('text')
    ) {
      setImportError('Format non supporté. Veuillez sélectionner un fichier .csv.');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseAndValidateProductsCsv(buffer, existingProducts, domainGroups, {
        defaultDomain: defaultDomain === 'auto' ? undefined : defaultDomain
      });
      setSelectedFileName(file.name);
      setRawBuffer(buffer);
      setCsvRowImages({});
      setPreviewFilter(parsed.errorCount > 0 && parsed.validCount === 0 ? 'errors' : 'all');
    } catch {
      setImportError('Impossible de lire ce fichier CSV.');
    }
  };

  const handleCsvRowImageUpload = async (lineNumber: number, file: File) => {
    if (!isValidImageFile(file)) {
      setImportError(`Le fichier « ${file.name} » n'est pas une image valide.`);
      return;
    }
    setImportError(null);
    setCsvUploadingLine(lineNumber);
    try {
      const uploaded = await compressAndUploadProductImage(file, {
        maxWidth: PRODUCT_IMAGE_MAX_DIMENSION,
        maxHeight: PRODUCT_IMAGE_MAX_DIMENSION,
        maxSizeBytes: PRODUCT_IMAGE_MAX_BYTES
      });
      setCsvRowImages((prev) => ({ ...prev, [lineNumber]: uploaded.url }));
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Échec de l'envoi de l'image vers Supabase Storage."
      );
    } finally {
      setCsvUploadingLine(null);
    }
  };

  const handleConfirmCsv = async () => {
    if (!parseResult || parseResult.validProducts.length === 0 || isImporting) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setImportError(
        "Connexion Internet requise : l'importation CSV vers la base PostgreSQL est indisponible en mode hors ligne."
      );
      return;
    }
    setIsImporting(true);
    setImportError(null);
    try {
      const validRowsById = new Map<string, number>();
      parseResult.rows.forEach((r) => {
        if (r.isValid && r.product) {
          validRowsById.set(r.product.id, r.lineNumber);
        }
      });

      const optimizedProducts = await Promise.all(
        parseResult.validProducts.map(async (prod) => {
          const lineNumber = validRowsById.get(prod.id);
          const overriddenImage =
            lineNumber !== undefined && csvRowImages[lineNumber] !== undefined
              ? csvRowImages[lineNumber]
              : prod.image;

          if (!overriddenImage || !overriddenImage.startsWith('data:image/')) {
            return {
              ...prod,
              image: overriddenImage || '',
              hasRealPhoto: Boolean(overriddenImage && overriddenImage.trim())
            };
          }
          const compressed = await compressImageDataUrl(overriddenImage, {
            maxWidth: PRODUCT_IMAGE_MAX_DIMENSION,
            maxHeight: PRODUCT_IMAGE_MAX_DIMENSION,
            quality: 0.72,
            maxSizeBytes: PRODUCT_IMAGE_MAX_BYTES,
            preferWebP: true
          });
          return {
            ...prod,
            image: compressed,
            hasRealPhoto: Boolean(compressed)
          };
        })
      );

      await onConfirmImport(optimizedProducts, {
        upsertByRef,
        filename: selectedFileName || 'import.csv',
        importMode: 'csv'
      });
      resetCsvState();
      onClose();
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : 'Erreur lors de l’enregistrement des produits CSV dans PostgreSQL.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  // --- Single Product handlers ---
  const handleSingleImageUpload = async (file: File) => {
    setImportError(null);
    setSingleImageUploading(true);
    setSingleImageStatus(`Compression WebP (< 80 Ko) de « ${file.name} »...`);
    try {
      const uploaded = await compressAndUploadProductImage(file, {
        maxWidth: PRODUCT_IMAGE_MAX_DIMENSION,
        maxHeight: PRODUCT_IMAGE_MAX_DIMENSION,
        maxSizeBytes: PRODUCT_IMAGE_MAX_BYTES,
        onProgress: (msg) => setSingleImageStatus(msg)
      });
      const kb = Math.max(1, Math.round(uploaded.sizeBytes / 1024));
      setSingleImageUrl(uploaded.url);
      setSingleImageStatus(
        uploaded.storage === 'supabase'
          ? `Image WebP (${kb} Ko) enregistrée dans Supabase Storage (bucket electromen-image).`
          : uploaded.storage === 'inline-webp'
          ? `Image WebP (${kb} Ko) compressée prête.`
          : `Image WebP (${kb} Ko) enregistrée.`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Échec de l'envoi vers Supabase Storage.";
      setSingleImageStatus('');
      setImportError(msg);
    } finally {
      setSingleImageUploading(false);
    }
  };

  const handleSinglePdfUpload = async (file: File) => {
    setImportError(null);
    setSinglePdfUploading(true);
    setSinglePdfStatus(`Envoi du PDF « ${file.name} »…`);
    try {
      const uploaded = await uploadProductDatasheetPdf(file, (_pct, stageLabel) =>
        setSinglePdfStatus(stageLabel)
      );
      setSingleDatasheetUrl(uploaded.publicUrl);
      setSinglePdfStatus(`Fiche PDF « ${file.name} » prête.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Échec du téléversement du PDF.';
      setSinglePdfStatus('');
      setImportError(msg);
    } finally {
      setSinglePdfUploading(false);
    }
  };

  const handleConfirmSingle = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isImporting || singleImageUploading || singlePdfUploading) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setImportError("Connexion Internet requise pour enregistrer le produit.");
      return;
    }

    const cleanName = formatProductTitle(singleName);
    if (!cleanName) {
      setImportError('Veuillez saisir un nom de produit valide.');
      return;
    }
    const parsedPrice = singlePrice.trim() !== '' ? Number(singlePrice) : NaN;
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 500_000_000) {
      setImportError('Veuillez saisir un prix valide en FCFA.');
      return;
    }
    const parsedOldPrice = singleOldPrice.trim() !== '' ? Number(singleOldPrice) : undefined;
    if (
      parsedOldPrice !== undefined &&
      (!Number.isFinite(parsedOldPrice) || parsedOldPrice < 0 || parsedOldPrice > 500_000_000)
    ) {
      setImportError('Ancien prix invalide.');
      return;
    }
    if (!singleImageCheck.valid) {
      setImportError(singleImageCheck.error || "URL d'image invalide.");
      return;
    }

    const rawDatasheet = singleDatasheetUrl.trim();
    const safeDatasheet = rawDatasheet ? sanitizeSafeNavigationUrl(rawDatasheet) : null;
    if (rawDatasheet && !safeDatasheet) {
      setImportError('URL de fiche technique PDF invalide.');
      return;
    }

    const parsedStock = singleStock.trim() !== '' ? Number(singleStock) : 0;
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setImportError('Quantité en stock invalide.');
      return;
    }

    setIsImporting(true);
    setImportError(null);
    try {
      const product = buildNormalizedProductFromFields(
        {
          index: 0,
          name: cleanName,
          brand: singleBrand,
          ref: singleRef,
          domain: singleDomain,
          subGroup: singleSubGroup,
          price: parsedPrice,
          oldPrice: parsedOldPrice,
          stock: parsedStock,
          stockStatus: singleStockStatus,
          description: singleDescription,
          specsList: serializeProductSpecRows(singleSpecRows),
          datasheetUrl: safeDatasheet || undefined,
          imageUrl: singleImageCheck.normalized,
          isPublished: singlePublished,
          isPromo: singlePromo,
          isNew: singleNew,
          isFeaturedOnHome: singleFeatured
        },
        domainGroups
      );

      await onConfirmImport([product], {
        upsertByRef: Boolean(singleRef.trim()),
        filename: cleanName,
        importMode: 'single'
      });
      resetSingleState();
      onClose();
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Erreur lors de l'enregistrement du produit."
      );
    } finally {
      setIsImporting(false);
    }
  };

  // --- Batch / Multi-Product handlers ---
  const uploadBatchRowImage = async (rowKey: string, file: File): Promise<boolean> => {
    setBatchRows((prev) =>
      prev.map((r) =>
        r.rowKey === rowKey
          ? { ...r, imageUploadState: 'uploading', imageUploadError: undefined, pendingFile: file }
          : r
      )
    );
    try {
      const uploaded = await compressAndUploadProductImage(file, {
        maxWidth: PRODUCT_IMAGE_MAX_DIMENSION,
        maxHeight: PRODUCT_IMAGE_MAX_DIMENSION,
        maxSizeBytes: PRODUCT_IMAGE_MAX_BYTES
      });
      const sizeKb = Math.max(1, Math.round(uploaded.sizeBytes / 1024));
      setBatchRows((prev) =>
        prev.map((r) =>
          r.rowKey === rowKey
            ? {
                ...r,
                imageUrl: uploaded.url,
                imageSizeKb: sizeKb,
                imageStorage: uploaded.storage,
                imageUploadState: 'ready',
                imageUploadError: undefined,
                pendingFile: undefined
              }
            : r
        )
      );
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Échec de l'envoi vers Supabase Storage.";
      setBatchRows((prev) =>
        prev.map((r) =>
          r.rowKey === rowKey
            ? {
                ...r,
                imageUploadState: 'error',
                imageUploadError: msg,
                pendingFile: file
              }
            : r
        )
      );
      return false;
    }
  };

  const handleBatchMultiImagesSelected = async (filesList: FileList | File[]) => {
    const files = Array.from(filesList).filter(isValidImageFile);
    if (files.length === 0) {
      setImportError('Aucun fichier image valide sélectionné.');
      return;
    }
    setImportError(null);

    const newDrafts: BatchDraftRow[] = files.map((file) =>
      createEmptyBatchRow(batchDefaultDomain, domainGroups, {
        name: deriveProductNameFromFilename(file.name),
        imageUploadState: 'uploading',
        pendingFile: file
      })
    );

    setBatchRows((prev) => {
      const onlyInitialBlank =
        prev.length === 1 && !prev[0].name.trim() && !prev[0].price.trim() && !prev[0].imageUrl.trim();
      return onlyInitialBlank ? newDrafts : [...prev, ...newDrafts];
    });

    setBatchImageProgress({ done: 0, total: newDrafts.length });
    for (let i = 0; i < newDrafts.length; i += 1) {
      await uploadBatchRowImage(newDrafts[i].rowKey, files[i]);
      setBatchImageProgress({ done: i + 1, total: newDrafts.length });
    }
    setTimeout(() => setBatchImageProgress(null), 1500);
  };

  const handleRetryFailedBatchImages = async () => {
    const failedRows = batchRows.filter((r) => r.imageUploadState === 'error' && r.pendingFile);
    if (failedRows.length === 0) return;
    setImportError(null);
    setBatchImageProgress({ done: 0, total: failedRows.length });
    for (let i = 0; i < failedRows.length; i += 1) {
      const row = failedRows[i];
      if (row.pendingFile) {
        await uploadBatchRowImage(row.rowKey, row.pendingFile);
      }
      setBatchImageProgress({ done: i + 1, total: failedRows.length });
    }
    setTimeout(() => setBatchImageProgress(null), 1500);
  };

  const handleConfirmBatch = async () => {
    if (isImporting || batchReadyStats.uploadingCount > 0) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setImportError("Connexion Internet requise pour enregistrer le lot dans PostgreSQL.");
      return;
    }

    const rowErrors: string[] = [];
    const productsToSave: Product[] = [];

    batchRows.forEach((row, index) => {
      const cleanName = formatProductTitle(row.name);
      const hasAnyValue = Boolean(
        cleanName || row.price.trim() || row.ref.trim() || row.imageUrl.trim() || row.brand.trim()
      );
      if (!hasAnyValue) return;

      if (!cleanName) {
        rowErrors.push(`Ligne ${index + 1} : nom du produit manquant.`);
        return;
      }
      const parsedPrice = row.price.trim() !== '' ? Number(row.price) : NaN;
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 500_000_000) {
        rowErrors.push(`Ligne ${index + 1} (« ${cleanName} ») : prix valide requis.`);
        return;
      }
      const urlCheck = validateProductImageUrlInput(row.imageUrl);
      if (!urlCheck.valid) {
        rowErrors.push(`Ligne ${index + 1} (« ${cleanName} ») : ${urlCheck.error}`);
        return;
      }
      const parsedOldPrice = row.oldPrice.trim() !== '' ? Number(row.oldPrice) : undefined;
      const parsedStock = row.stock.trim() !== '' ? Number(row.stock) : 0;

      productsToSave.push(
        buildNormalizedProductFromFields(
          {
            index,
            name: cleanName,
            brand: row.brand,
            ref: row.ref,
            domain: row.domain,
            subGroup: row.subGroup,
            price: parsedPrice,
            oldPrice: parsedOldPrice && Number.isFinite(parsedOldPrice) ? parsedOldPrice : undefined,
            stock: Number.isFinite(parsedStock) ? parsedStock : 0,
            stockStatus: row.stockStatus,
            description: row.description,
            specsText: row.specs,
            imageUrl: urlCheck.normalized,
            isPublished: row.isPublished,
            isPromo: row.isPromo,
            isNew: row.isNew
          },
          domainGroups
        )
      );
    });

    if (rowErrors.length > 0) {
      setImportError(rowErrors[0]);
      return;
    }
    if (productsToSave.length === 0) {
      setImportError('Ajoutez au moins un produit valide (nom et prix) avant de confirmer.');
      return;
    }

    setIsImporting(true);
    setImportError(null);
    try {
      await onConfirmImport(productsToSave, {
        upsertByRef: batchUpsertByRef,
        filename: `${productsToSave.length}-produits`,
        importMode: 'batch'
      });
      resetBatchState();
      onClose();
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Erreur lors de l'importation du lot."
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-6xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* En-tête */}
        <div className="px-4 py-3.5 sm:px-6 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-xl">inventory_2</span>
            </div>
            <div className="min-w-0">
              <h3 className="font-syne text-sm sm:text-base font-bold text-white truncate">
                Importer des produits
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                Images compressées WebP (&lt; 80 Ko, max 760 px) sur Supabase Storage · Catalogue PostgreSQL
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2">
            {/* Sélecteur des 3 modes d'import */}
            <div
              role="tablist"
              aria-label="Modes d'importation des produits"
              className="flex items-center gap-1 p-1 rounded-lg bg-slate-800 border border-slate-700"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'csv'}
                disabled={isImporting}
                onClick={() => {
                  setImportError(null);
                  setActiveMode('csv');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMode === 'csv'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Import CSV
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'single'}
                disabled={isImporting}
                onClick={() => {
                  setImportError(null);
                  setActiveMode('single');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMode === 'single'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Ajout unitaire
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'batch'}
                disabled={isImporting}
                onClick={() => {
                  setImportError(null);
                  setActiveMode('batch');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMode === 'batch'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Import multiple
              </button>
            </div>

            <button
              type="button"
              disabled={isImporting || singleImageUploading || batchReadyStats.uploadingCount > 0}
              onClick={handleClose}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
              aria-label="Fermer la fenêtre d'importation"
            >
              <span className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>
        </div>

        {/* Bandeau réseau / erreur commun */}
        {(!isOnline || importError) && (
          <div className="px-4 sm:px-6 pt-3 space-y-2 bg-slate-50 border-b border-slate-200 pb-3">
            {!isOnline && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-base text-amber-700 shrink-0">
                  wifi_off
                </span>
                <span>
                  Mode hors ligne détecté : l’envoi d’images et l’enregistrement PostgreSQL nécessitent une connexion Internet.
                </span>
              </div>
            )}
            {importError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-base text-rose-600 shrink-0">
                    error
                  </span>
                  <span>{importError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setImportError(null)}
                  className="text-rose-700 hover:text-rose-900 font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== MODE 1 : IMPORT CSV ==================== */}
        {activeMode === 'csv' && (
          <>
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  Colonnes reconnues automatiquement :{' '}
                  <span className="font-mono font-bold text-slate-900">nom/name</span>,{' '}
                  <span className="font-mono font-bold text-slate-900">prix/price</span>,{' '}
                  <span className="font-mono font-bold text-slate-900">boutique/category</span>,{' '}
                  <span className="font-mono font-bold text-slate-900">image_url</span> (URL HTTPS ou Supabase).
                </div>
                <button
                  type="button"
                  onClick={() => downloadProductsCsvTemplate()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-base text-[#8A6304]">download</span>
                  <span>Télécharger un modèle CSV</span>
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processCsvFile(file);
                }}
                className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
                  isDragOver
                    ? 'border-[#C59B27] bg-[#FBF7EC]'
                    : 'border-slate-300 bg-white hover:border-[#D4AF37]/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processCsvFile(file);
                  }}
                  className="hidden"
                  id="csv-products-file-input"
                />
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <span className="material-symbols-outlined text-3xl text-[#9A6F07]">csv</span>
                  <div className="text-left">
                    <p className="text-xs font-bold text-slate-900">
                      {selectedFileName
                        ? `Fichier sélectionné : ${selectedFileName}`
                        : 'Glissez-déposez un fichier .csv ici ou choisissez-le depuis votre appareil'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Séparateurs : ; ou , · UTF-8 / Windows-1252 · Images associables directement dans l’aperçu
                    </p>
                  </div>
                  <div className="flex items-center gap-2 sm:ml-auto">
                    <label
                      htmlFor="csv-products-file-input"
                      className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      {selectedFileName ? 'Changer de fichier' : 'Choisir un fichier .csv'}
                    </label>
                    {rawBuffer && (
                      <button
                        type="button"
                        disabled={isImporting}
                        onClick={resetCsvState}
                        className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Réinitialiser
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {!parseResult ? (
                <div className="py-10 text-center text-xs text-slate-500 space-y-2">
                  <span className="material-symbols-outlined text-4xl text-slate-300">fact_check</span>
                  <p className="font-semibold text-slate-700">
                    Sélectionnez un fichier CSV pour vérifier les lignes et associer des images avant l’enregistrement.
                  </p>
                </div>
              ) : parseResult.fileError ? (
                <div
                  role="alert"
                  className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1"
                >
                  <p className="font-bold flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-base text-rose-600">warning</span>
                    <span>Fichier CSV invalide</span>
                  </p>
                  <p>{parseResult.fileError}</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                      <span className="font-bold text-slate-900">
                        {parseResult.rows.length} ligne{parseResult.rows.length > 1 ? 's' : ''}
                      </span>
                      <span className="font-bold text-emerald-700">
                        {parseResult.validCount} valide{parseResult.validCount > 1 ? 's' : ''}
                      </span>
                      <span
                        className={`font-bold ${
                          parseResult.errorCount > 0 ? 'text-rose-700' : 'text-slate-500'
                        }`}
                      >
                        {parseResult.errorCount} erreur{parseResult.errorCount > 1 ? 's' : ''}
                      </span>
                      <span className="text-slate-600">
                        Séparateur :{' '}
                        <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono font-bold">
                          {parseResult.detectedDelimiter}
                        </code>
                      </span>
                      <span className="text-slate-600">{parseResult.detectedEncoding}</span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        id="csv-default-domain-select"
                        value={defaultDomain}
                        onChange={(e) => setDefaultDomain(e.target.value as 'auto' | ShopDomainKey)}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-800"
                        title="Boutique par défaut si absente du CSV"
                      >
                        <option value="auto">Boutique : auto</option>
                        <option value="electronique">Défaut : Électronique</option>
                        <option value="electrotechnique">Défaut : Électrotechnique</option>
                        <option value="informatique">Défaut : Informatique</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => setPreviewFilter('all')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                          previewFilter === 'all'
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-700'
                        }`}
                      >
                        Toutes ({parseResult.rows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('valid')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                          previewFilter === 'valid'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white border border-slate-200 text-emerald-700'
                        }`}
                      >
                        Valides ({parseResult.validCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('errors')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                          previewFilter === 'errors'
                            ? 'bg-rose-600 text-white'
                            : 'bg-white border border-slate-200 text-rose-700'
                        }`}
                      >
                        Erreurs ({parseResult.errorCount})
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none px-1">
                    <input
                      type="checkbox"
                      checked={upsertByRef}
                      onChange={(e) => setUpsertByRef(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-0"
                    />
                    <span>
                      Mettre à jour automatiquement les produits existants si la référence (
                      <code className="font-mono">ref</code>) correspond déjà dans PostgreSQL
                    </span>
                  </label>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-[11px] text-slate-700">
                          <th className="py-2 px-2.5 font-bold whitespace-nowrap">Ligne</th>
                          <th className="py-2 px-2.5 font-bold whitespace-nowrap">Statut</th>
                          <th className="py-2 px-2.5 font-bold whitespace-nowrap">Image</th>
                          <th className="py-2 px-2.5 font-bold whitespace-nowrap">Réf.</th>
                          <th className="py-2 px-2.5 font-bold">Nom du produit</th>
                          <th className="py-2 px-2.5 font-bold whitespace-nowrap">Boutique</th>
                          <th className="py-2 px-2.5 font-bold text-right whitespace-nowrap">
                            Prix (FCFA)
                          </th>
                          <th className="py-2 px-2.5 font-bold text-right whitespace-nowrap">Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPreviewRows.map((row) => {
                          const prod = row.product;
                          const effectiveImage =
                            csvRowImages[row.lineNumber] !== undefined
                              ? csvRowImages[row.lineNumber]
                              : prod?.image || '';
                          const isUploadingThisRow = csvUploadingLine === row.lineNumber;
                          const isEditingUrl = csvEditingUrlLine === row.lineNumber;

                          return (
                            <tr
                              key={row.lineNumber}
                              className={row.isValid ? 'bg-white hover:bg-slate-50' : 'bg-rose-50/70'}
                            >
                              <td className="py-2 px-2.5 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                #{row.lineNumber}
                              </td>
                              <td className="py-2 px-2.5 min-w-[140px]">
                                {row.isValid ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                                    <span className="material-symbols-outlined text-sm">
                                      check_circle
                                    </span>
                                    <span>
                                      {row.matchedExistingId && upsertByRef ? 'Mise à jour' : 'Nouveau'}
                                    </span>
                                  </span>
                                ) : (
                                  <div className="text-[11px] font-semibold text-rose-700 space-y-0.5">
                                    {row.errors.map((err, idx) => (
                                      <div key={idx} className="flex items-start gap-1">
                                        <span className="material-symbols-outlined text-xs mt-0.5 shrink-0">
                                          error
                                        </span>
                                        <span>{err}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-2.5 min-w-[190px]">
                                {row.isValid ? (
                                  <div className="space-y-1.5">
                                    <div className="flex items-center gap-2">
                                      <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                                        {effectiveImage ? (
                                          <img
                                            src={effectiveImage}
                                            alt={prod?.name || 'Aperçu'}
                                            referrerPolicy="no-referrer"
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <span className="material-symbols-outlined text-sm text-slate-400">
                                            image
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1 flex-wrap">
                                        <label
                                          className={`px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[10px] font-bold text-slate-800 cursor-pointer whitespace-nowrap ${
                                            isUploadingThisRow ? 'opacity-50 pointer-events-none' : ''
                                          }`}
                                          title="Importer & compresser en WebP (< 80 Ko) vers Supabase Storage"
                                        >
                                          {isUploadingThisRow ? 'Envoi…' : effectiveImage ? 'Changer' : 'WebP'}
                                          <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) => {
                                              const f = e.target.files?.[0];
                                              if (f) void handleCsvRowImageUpload(row.lineNumber, f);
                                              e.target.value = '';
                                            }}
                                          />
                                        </label>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCsvEditingUrlLine(isEditingUrl ? null : row.lineNumber)
                                          }
                                          className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                                        >
                                          URL
                                        </button>
                                      </div>
                                    </div>
                                    {isEditingUrl && (
                                      <input
                                        type="url"
                                        value={effectiveImage}
                                        onChange={(e) =>
                                          setCsvRowImages((prev) => ({
                                            ...prev,
                                            [row.lineNumber]: e.target.value
                                          }))
                                        }
                                        placeholder="https://..."
                                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-[11px] text-slate-900"
                                      />
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                {prod?.ref || row.mappedRaw.ref || '—'}
                              </td>
                              <td className="py-2 px-2.5 max-w-[200px]">
                                <div className="font-semibold text-slate-900 truncate">
                                  {prod?.name || row.mappedRaw.nom || '—'}
                                </div>
                                {(prod?.description || row.mappedRaw.description) && (
                                  <div className="text-[10px] text-slate-500 truncate">
                                    {prod?.description || row.mappedRaw.description}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-2.5 text-[11px] text-slate-700 whitespace-nowrap">
                                {prod
                                  ? DOMAIN_LABELS[prod.domain]
                                  : row.mappedRaw.boutique || row.mappedRaw.categorie || '—'}
                              </td>
                              <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                {prod ? prod.price.toLocaleString('fr-FR') : row.mappedRaw.prix || '—'}
                              </td>
                              <td className="py-2 px-2.5 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                                {prod ? prod.stock : row.mappedRaw.stock || '0'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="px-4 py-3 sm:px-6 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-[11px] text-slate-500">
                {parseResult &&
                  !parseResult.fileError &&
                  parseResult.errorCount > 0 &&
                  parseResult.validCount > 0 && (
                    <span className="text-amber-700 font-semibold">
                      Seules les {parseResult.validCount} ligne(s) valide(s) seront enregistrées dans PostgreSQL.
                    </span>
                  )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleClose}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={
                    isImporting ||
                    !isOnline ||
                    csvUploadingLine !== null ||
                    !parseResult ||
                    Boolean(parseResult.fileError) ||
                    parseResult.validCount === 0
                  }
                  onClick={() => void handleConfirmCsv()}
                  className="px-4 py-2 rounded-lg btn-gold-prestige text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {isImporting
                    ? 'Importation dans PostgreSQL…'
                    : parseResult && parseResult.validCount > 0
                    ? `Confirmer l'import (${parseResult.validCount} produit${
                        parseResult.validCount > 1 ? 's' : ''
                      })`
                    : 'Confirmer l’import'}
                </button>
              </div>
            </div>
          </>
        )}

        {/* ==================== MODE 2 : AJOUT UNITAIRE ==================== */}
        {activeMode === 'single' && (
          <form onSubmit={(e) => void handleConfirmSingle(e)} className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Colonne formulaire principal */}
                <div className="lg:col-span-8 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Nom du produit *
                      </label>
                      <input
                        type="text"
                        required
                        value={singleName}
                        onChange={(e) => setSingleName(e.target.value)}
                        placeholder="Ex: Disjoncteur différentiel 32A"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Boutique *
                      </label>
                      <select
                        value={singleDomain}
                        onChange={(e) => {
                          const next = e.target.value as ShopDomainKey;
                          setSingleDomain(next);
                          const groups = getGroupsForDomain(next, domainGroups);
                          setSingleSubGroup(groups[0]?.id || 'general');
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 font-semibold outline-none focus:border-slate-900"
                      >
                        <option value="electronique">Électronique</option>
                        <option value="electrotechnique">Électrotechnique</option>
                        <option value="informatique">Informatique</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Sous-catégorie
                      </label>
                      <select
                        value={singleSubGroup}
                        onChange={(e) => setSingleSubGroup(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                      >
                        {singleSubGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Marque
                      </label>
                      <input
                        type="text"
                        value={singleBrand}
                        onChange={(e) => setSingleBrand(e.target.value)}
                        placeholder="Ex: Schneider Electric, Hikvision..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Référence (optionnelle)
                      </label>
                      <input
                        type="text"
                        value={singleRef}
                        onChange={(e) => setSingleRef(e.target.value)}
                        placeholder="Auto-générée si vide"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Prix (FCFA) *
                      </label>
                      <input
                        type="number"
                        required
                        min={0}
                        value={singlePrice}
                        onChange={(e) => setSinglePrice(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold tabular-nums text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Ancien prix barré (FCFA)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={singleOldPrice}
                        onChange={(e) => setSingleOldPrice(e.target.value)}
                        placeholder="Optionnel"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Disponibilité
                      </label>
                      <select
                        value={singleStockStatus}
                        onChange={(e) => {
                          const nextStatus = e.target.value as ProductStockStatus;
                          setSingleStockStatus(nextStatus);
                          if (nextStatus === 'out_of_stock') setSingleStock('0');
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                      >
                        <option value="in_stock">En stock</option>
                        <option value="on_order">Sur commande</option>
                        <option value="out_of_stock">Rupture de stock</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Quantité en stock
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={singleStockStatus === 'out_of_stock'}
                        value={singleStock}
                        onChange={(e) => setSingleStock(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-slate-900 outline-none focus:border-slate-900 disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Description (optionnelle)
                      </label>
                      <textarea
                        rows={2}
                        value={singleDescription}
                        onChange={(e) => setSingleDescription(e.target.value)}
                        placeholder="Description réelle du produit (laisser vide si non renseignée)..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-800">
                          Caractéristiques techniques (Clé / Valeur)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSingleSpecRows((prev) => [...prev, { key: '', value: '' }])
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-slate-800 cursor-pointer"
                        >
                          + Ajouter une ligne
                        </button>
                      </div>
                      {singleSpecRows.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          Aucune caractéristique saisie (aucune valeur inventée).
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {singleSpecRows.map((row, idx) => (
                            <div key={idx} className="flex flex-col sm:flex-row gap-1.5">
                              <input
                                type="text"
                                value={row.key}
                                onChange={(e) => {
                                  const nextKey = e.target.value;
                                  setSingleSpecRows((prev) =>
                                    prev.map((item, rIdx) => (rIdx === idx ? { ...item, key: nextKey } : item))
                                  );
                                }}
                                placeholder="Critère (ex: Tension)"
                                className="sm:w-2/5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none"
                              />
                              <input
                                type="text"
                                value={row.value}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setSingleSpecRows((prev) =>
                                    prev.map((item, rIdx) => (rIdx === idx ? { ...item, value: nextVal } : item))
                                  );
                                }}
                                placeholder="Valeur (ex: 220V AC)"
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setSingleSpecRows((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                                }
                                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 text-xs cursor-pointer"
                                title="Supprimer"
                              >
                                <span className="material-symbols-outlined text-sm">delete</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                      <label className="block text-[11px] font-bold text-slate-800">
                        Fiche technique PDF (URL ou fichier réel — optionnel)
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={singleDatasheetUrl}
                          onChange={(e) => {
                            setSingleDatasheetUrl(e.target.value);
                            setSinglePdfStatus('');
                          }}
                          placeholder="https://.../fiche-technique.pdf"
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                        />
                        <label
                          className={`px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                            singlePdfUploading ? 'opacity-60 pointer-events-none' : ''
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm">picture_as_pdf</span>
                          <span>{singlePdfUploading ? 'Envoi…' : 'Importer PDF'}</span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleSinglePdfUpload(f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                      {singlePdfStatus && (
                        <p className="text-[11px] font-semibold text-emerald-700">{singlePdfStatus}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={singlePublished}
                        onChange={(e) => setSinglePublished(e.target.checked)}
                        className="rounded text-slate-900"
                      />
                      <span>Publier immédiatement</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={singlePromo}
                        onChange={(e) => setSinglePromo(e.target.checked)}
                        className="rounded text-slate-900"
                      />
                      <span>En promotion</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={singleNew}
                        onChange={(e) => setSingleNew(e.target.checked)}
                        className="rounded text-slate-900"
                      />
                      <span>Nouveauté</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={singleFeatured}
                        onChange={(e) => setSingleFeatured(e.target.checked)}
                        className="rounded text-slate-900"
                      />
                      <span>Mettre à l’accueil</span>
                    </label>
                  </div>
                </div>

                {/* Colonne Image Produit (Supabase WebP < 80 Ko / 760 px ou URL HTTPS) */}
                <div className="lg:col-span-4 space-y-3 border border-slate-200 rounded-xl p-3.5 bg-slate-50 h-fit">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">Image produit propre</span>
                    <span className="text-[11px] text-slate-500">WebP &lt; 80 Ko · 760 px</span>
                  </div>

                  <div className="aspect-square w-full max-w-[220px] mx-auto rounded-xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                    {singleImageCheck.valid && singleImageCheck.normalized ? (
                      <img
                        src={singleImageCheck.normalized}
                        alt={singleName || 'Aperçu du produit'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center p-4 text-slate-400 space-y-1">
                        <span className="material-symbols-outlined text-3xl">add_photo_alternate</span>
                        <p className="text-[11px] font-medium">Aucune image sélectionnée</p>
                      </div>
                    )}
                  </div>

                  <label
                    className={`w-full px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      singleImageUploading ? 'opacity-60 pointer-events-none' : ''
                    }`}
                  >
                    <span className="material-symbols-outlined text-base">cloud_upload</span>
                    <span>
                      {singleImageUploading
                        ? 'Envoi vers Supabase…'
                        : 'Importer image (WebP -> Supabase)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleSingleImageUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {singleImageStatus && (
                    <p className="text-[11px] font-semibold text-emerald-700 leading-snug">
                      {singleImageStatus}
                    </p>
                  )}

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-700">
                      Ou URL d&apos;image HTTPS
                    </label>
                    <input
                      type="url"
                      value={singleImageUrl}
                      onChange={(e) => {
                        setSingleImageUrl(e.target.value);
                        setSingleImageStatus('');
                      }}
                      placeholder="https://.../electromen-image/..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-slate-900"
                    />
                    {!singleImageCheck.valid && singleImageCheck.error && (
                      <p className="text-[11px] font-semibold text-rose-700">
                        {singleImageCheck.error}
                      </p>
                    )}
                    {singleImageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setSingleImageUrl('');
                          setSingleImageStatus('');
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Retirer l&apos;image
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-4 py-3 sm:px-6 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isImporting || singleImageUploading}
                onClick={handleClose}
                className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={
                  isImporting ||
                  singleImageUploading ||
                  !isOnline ||
                  !singleName.trim() ||
                  singlePrice.trim() === '' ||
                  !singleImageCheck.valid
                }
                className="px-4 py-2 rounded-lg btn-gold-prestige text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {isImporting ? 'Enregistrement dans PostgreSQL…' : 'Enregistrer le produit'}
              </button>
            </div>
          </form>
        )}

        {/* ==================== MODE 3 : IMPORT MULTIPLE / PAR LOT ==================== */}
        {activeMode === 'batch' && (
          <>
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="text-xs text-slate-700">
                  Importez plusieurs images d&apos;un coup (compression WebP &lt; 80 Ko, 760 px et envoi un par un vers{' '}
                  <code className="font-mono font-bold text-slate-900">electromen-image</code>) ou ajoutez des lignes manuellement.
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={batchDefaultDomain}
                    onChange={(e) => setBatchDefaultDomain(e.target.value as ShopDomainKey)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                    title="Boutique par défaut pour les nouvelles lignes"
                  >
                    <option value="electronique">Boutique : Électronique</option>
                    <option value="electrotechnique">Boutique : Électrotechnique</option>
                    <option value="informatique">Boutique : Informatique</option>
                  </select>

                  <label className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <span className="material-symbols-outlined text-base text-amber-400">
                      add_photo_alternate
                    </span>
                    <span>Importer un lot d&apos;images</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          void handleBatchMultiImagesSelected(e.target.files);
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      setBatchRows((prev) => [
                        ...prev,
                        createEmptyBatchRow(batchDefaultDomain, domainGroups)
                      ])
                    }
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-base">add</span>
                    <span>Ajouter une ligne</span>
                  </button>
                </div>
              </div>

              {(batchImageProgress || batchReadyStats.errorImageCount > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white border border-slate-200 text-xs">
                  <div className="font-semibold text-slate-800 tabular-nums">
                    {batchImageProgress
                      ? `Envoi des images vers Supabase Storage : ${batchImageProgress.done} / ${batchImageProgress.total}…`
                      : `${batchReadyStats.errorImageCount} image(s) ont échoué lors de l'envoi vers Supabase Storage.`}
                  </div>
                  {batchReadyStats.errorImageCount > 0 && batchReadyStats.uploadingCount === 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRetryFailedBatchImages()}
                      className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      Réessayer les images en échec
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={batchUpsertByRef}
                  onChange={(e) => setBatchUpsertByRef(e.target.checked)}
                  className="rounded text-amber-600 focus:ring-0"
                />
                <span>
                  Mettre à jour un produit existant si la référence (<code className="font-mono">ref</code>) correspond déjà dans PostgreSQL
                </span>
              </label>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-[11px] text-slate-700">
                      <th className="py-2 px-2.5 font-bold whitespace-nowrap">#</th>
                      <th className="py-2 px-2.5 font-bold min-w-[230px]">Image (WebP / URL HTTPS)</th>
                      <th className="py-2 px-2.5 font-bold min-w-[180px]">Nom du produit *</th>
                      <th className="py-2 px-2.5 font-bold min-w-[140px]">Boutique & Catégorie</th>
                      <th className="py-2 px-2.5 font-bold min-w-[110px]">Prix (FCFA) *</th>
                      <th className="py-2 px-2.5 font-bold min-w-[115px]">Stock</th>
                      <th className="py-2 px-2.5 font-bold min-w-[110px]">Réf. / Marque</th>
                      <th className="py-2 px-2.5 font-bold text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchRows.map((row, idx) => {
                      const groups = getGroupsForDomain(row.domain, domainGroups);
                      const urlCheck = validateProductImageUrlInput(row.imageUrl);
                      return (
                        <tr key={row.rowKey} className="bg-white hover:bg-slate-50/70 align-top">
                          <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-2.5 space-y-1.5">
                            <div className="flex items-start gap-2">
                              <div className="w-11 h-11 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                                {urlCheck.valid && urlCheck.normalized ? (
                                  <img
                                    src={urlCheck.normalized}
                                    alt={row.name || `Produit ${idx + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span className="material-symbols-outlined text-base text-slate-400">
                                    image
                                  </span>
                                )}
                              </div>
                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <label
                                    className={`px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                                      row.imageUploadState === 'uploading'
                                        ? 'opacity-50 pointer-events-none'
                                        : ''
                                    }`}
                                  >
                                    {row.imageUploadState === 'uploading'
                                      ? 'Envoi…'
                                      : row.imageUrl
                                      ? 'Remplacer'
                                      : 'Importer WebP'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) void uploadBatchRowImage(row.rowKey, f);
                                        e.target.value = '';
                                      }}
                                    />
                                  </label>
                                  {row.imageUploadState === 'ready' && row.imageSizeKb && (
                                    <span className="text-[10px] font-bold text-emerald-700 tabular-nums">
                                      WebP {row.imageSizeKb} Ko
                                    </span>
                                  )}
                                  {row.imageUploadState === 'error' && row.pendingFile && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (row.pendingFile) {
                                          void uploadBatchRowImage(row.rowKey, row.pendingFile);
                                        }
                                      }}
                                      className="text-[10px] font-bold text-rose-700 underline cursor-pointer"
                                    >
                                      Réessayer
                                    </button>
                                  )}
                                </div>
                                <input
                                  type="url"
                                  value={row.imageUrl}
                                  onChange={(e) => {
                                    const nextUrl = e.target.value;
                                    setBatchRows((prev) =>
                                      prev.map((item) =>
                                        item.rowKey === row.rowKey
                                          ? {
                                              ...item,
                                              imageUrl: nextUrl,
                                              imageUploadState: nextUrl.trim() ? 'ready' : 'idle',
                                              imageUploadError: undefined
                                            }
                                          : item
                                      )
                                    );
                                  }}
                                  placeholder="Ou URL https://..."
                                  className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-[11px] text-slate-900"
                                />
                                {row.imageUploadError && (
                                  <p className="text-[10px] font-semibold text-rose-700">
                                    {row.imageUploadError}
                                  </p>
                                )}
                                {!urlCheck.valid && urlCheck.error && (
                                  <p className="text-[10px] font-semibold text-rose-700">
                                    {urlCheck.error}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 space-y-1.5">
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, name: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="Nom du produit"
                              className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                            />
                            <input
                              type="text"
                              value={row.description}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, description: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="Description courte (optionnelle)"
                              className="w-full px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700"
                            />
                          </td>
                          <td className="py-2.5 px-2.5 space-y-1.5">
                            <select
                              value={row.domain}
                              onChange={(e) => {
                                const nextDomain = e.target.value as ShopDomainKey;
                                const nextGroups = getGroupsForDomain(nextDomain, domainGroups);
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? {
                                          ...item,
                                          domain: nextDomain,
                                          subGroup: nextGroups[0]?.id || 'general'
                                        }
                                      : item
                                  )
                                )
                              }}
                              className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-900"
                            >
                              <option value="electronique">Électronique</option>
                              <option value="electrotechnique">Électrotechnique</option>
                              <option value="informatique">Informatique</option>
                            </select>
                            <select
                              value={row.subGroup}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, subGroup: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full px-2 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700"
                            >
                              {groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-2.5 space-y-1.5">
                            <input
                              type="number"
                              min={0}
                              value={row.price}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, price: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="Prix"
                              className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white text-xs font-mono font-bold tabular-nums text-slate-900"
                            />
                            <input
                              type="number"
                              min={0}
                              value={row.oldPrice}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, oldPrice: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="Ancien prix"
                              className="w-full px-2 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] font-mono tabular-nums text-slate-700"
                            />
                          </td>
                          <td className="py-2.5 px-2.5 space-y-1.5">
                            <select
                              value={row.stockStatus}
                              onChange={(e) => {
                                const nextStatus = e.target.value as ProductStockStatus;
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? {
                                          ...item,
                                          stockStatus: nextStatus,
                                          stock: nextStatus === 'out_of_stock' ? '0' : item.stock
                                        }
                                      : item
                                  )
                                )
                              }}
                              className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white text-[11px] text-slate-900"
                            >
                              <option value="in_stock">En stock</option>
                              <option value="on_order">Sur commande</option>
                              <option value="out_of_stock">Rupture</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              disabled={row.stockStatus === 'out_of_stock'}
                              value={row.stock}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, stock: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-mono tabular-nums text-slate-800 disabled:bg-slate-100"
                            />
                          </td>
                          <td className="py-2.5 px-2.5 space-y-1.5">
                            <input
                              type="text"
                              value={row.ref}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, ref: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="Réf. (auto)"
                              className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white text-[11px] font-mono text-slate-900"
                            />
                            <input
                              type="text"
                              value={row.brand}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, brand: e.target.value }
                                      : item
                                  )
                                )
                              }
                              placeholder="Marque"
                              className="w-full px-2 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700"
                            />
                          </td>
                          <td className="py-2.5 px-2.5 text-right whitespace-nowrap space-x-1">
                            <button
                              type="button"
                              title="Dupliquer cette ligne"
                              onClick={() =>
                                setBatchRows((prev) => {
                                  const copy = {
                                    ...row,
                                    rowKey: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                    ref: ''
                                  };
                                  const next = [...prev];
                                  next.splice(idx + 1, 0, copy);
                                  return next;
                                })
                              }
                              className="p-1.5 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-base">content_copy</span>
                            </button>
                            <button
                              type="button"
                              title="Supprimer cette ligne"
                              onClick={() =>
                                setBatchRows((prev) =>
                                  prev.length <= 1
                                    ? [createEmptyBatchRow(batchDefaultDomain, domainGroups)]
                                    : prev.filter((item) => item.rowKey !== row.rowKey)
                                )
                              }
                              className="p-1.5 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-base">delete</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-4 py-3 sm:px-6 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs text-slate-600 tabular-nums">
                <span className="font-bold text-slate-900">{batchReadyStats.validCount}</span> produit(s) prêt(s) à enregistrer
                {batchReadyStats.uploadingCount > 0 && (
                  <span className="ml-2 font-semibold text-amber-700">
                    · {batchReadyStats.uploadingCount} image(s) en cours d&apos;envoi…
                  </span>
                )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isImporting || batchReadyStats.uploadingCount > 0}
                  onClick={handleClose}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={
                    isImporting ||
                    batchReadyStats.uploadingCount > 0 ||
                    !isOnline ||
                    batchReadyStats.validCount === 0
                  }
                  onClick={() => void handleConfirmBatch()}
                  className="px-4 py-2 rounded-lg btn-gold-prestige text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {isImporting
                    ? 'Enregistrement dans PostgreSQL…'
                    : `Importer le lot (${batchReadyStats.validCount} produit${
                        batchReadyStats.validCount > 1 ? 's' : ''
                      })`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
