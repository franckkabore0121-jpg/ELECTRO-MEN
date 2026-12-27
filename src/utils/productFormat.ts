import { Product } from '../data/mockData.ts';
import { sanitizeSafeNavigationUrl } from './validation.ts';

export const NO_CACHE_FETCH_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-cache, no-store, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0'
};

export const NO_CACHE_FETCH_INIT: RequestInit = {
  cache: 'no-store',
  credentials: 'same-origin',
  headers: NO_CACHE_FETCH_HEADERS
};

export interface ProductSpecRow {
  key: string;
  value: string;
}

export function parseProductSpecsToRows(
  specs?: unknown,
  details?: unknown
): ProductSpecRow[] {
  const combined: string[] = [];
  const seen = new Set<string>();

  const pushEntries = (source: unknown) => {
    if (!Array.isArray(source)) return;
    for (const entry of source) {
      const clean = typeof entry === 'string' ? entry.trim() : '';
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      combined.push(clean);
    }
  };

  pushEntries(specs);
  pushEntries(details);

  return combined.map((line) => {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trim();
      if (key && value) {
        return { key, value };
      }
      if (key && !value) {
        return { key: '', value: key };
      }
    }
    return { key: '', value: line };
  });
}

export function serializeProductSpecRows(rows: ProductSpecRow[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const cleanKey = (row.key || '').trim();
    const cleanValue = (row.value || '').trim();
    if (!cleanKey && !cleanValue) continue;
    const formatted =
      cleanKey && cleanValue
        ? `${cleanKey} : ${cleanValue}`
        : cleanValue || cleanKey;
    const lower = formatted.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(formatted);
  }

  return result;
}

export function collectRealProductSpecs(
  product?: Pick<Product, 'specs' | 'details'> | null
): string[] {
  if (!product) return [];
  const combined: string[] = [];
  const seen = new Set<string>();
  const sources = [product.details, product.specs];
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const clean = typeof entry === 'string' ? entry.trim() : '';
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      combined.push(clean);
    }
  }
  return combined;
}

export function resolveProductDatasheetUrl(
  product?: Pick<Product, 'datasheetUrl' | 'pdfUrl'> | null
): string | null {
  if (!product) return null;
  return (
    sanitizeSafeNavigationUrl(product.datasheetUrl) ||
    sanitizeSafeNavigationUrl(product.pdfUrl) ||
    null
  );
}

export function withNoCacheParam(url: string, timestamp: number = Date.now()): string {
  const [base, hash] = url.split('#');
  const cleanedBase = base
    .replace(/([?&])_t=\d+(&?)/g, (_match, prefix, suffix) => {
      if (prefix === '?' && suffix === '&') return '?';
      if (prefix === '&' && suffix === '&') return '&';
      return '';
    })
    .replace(/[?&]$/, '');
  const separator = cleanedBase.includes('?') ? '&' : '?';
  const busted = `${cleanedBase}${separator}_t=${timestamp}`;
  return hash ? `${busted}#${hash}` : busted;
}

export function getRealProductRef(ref: unknown): string {
  if (typeof ref !== 'string') return '';
  const trimmed = ref.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (upper === 'SKU-ND' || upper === 'N/A' || upper === 'NA' || trimmed === '-' || trimmed === '—') {
    return '';
  }
  return trimmed;
}

export function formatProductTitle(rawTitle: unknown): string {
  if (rawTitle === null || rawTitle === undefined) return '';
  const collapsed = String(rawTitle).replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.replace(/(?:\s*\.+)+\s*$/, '').trim();
}

export function hasProductRealImage(product: Pick<Product, 'image' | 'hasRealPhoto'>): boolean {
  const img = typeof product.image === 'string' ? product.image.trim() : '';
  return img.length > 0 && product.hasRealPhoto !== false;
}

export function resolveProductImageUrl(
  product: Pick<Product, 'image' | 'hasRealPhoto' | 'updatedAt'>
): string {
  if (!hasProductRealImage(product)) return '';
  const rawImage = (product.image || '').trim();
  if (rawImage.startsWith('/uploads/') && product.updatedAt) {
    const versionToken = encodeURIComponent(String(product.updatedAt));
    if (!/[?&]v=/.test(rawImage)) {
      return `${rawImage}${rawImage.includes('?') ? '&' : '?'}v=${versionToken}`;
    }
  }
  return rawImage;
}

export function normalizeClientProduct(product: Product): Product {
  const safeProduct: Partial<Product> =
    product && typeof product === 'object' ? product : {};
  const cleanName = formatProductTitle(safeProduct.name);
  const cleanBrand =
    typeof safeProduct.brand === 'string' && safeProduct.brand.trim()
      ? safeProduct.brand.trim()
      : undefined;
  const cleanBadge =
    typeof safeProduct.badge === 'string' && safeProduct.badge.trim()
      ? safeProduct.badge.trim()
      : undefined;
  const cleanCategoryLabel =
    typeof safeProduct.categoryLabel === 'string' ? safeProduct.categoryLabel.trim() : '';
  const cleanSubGroupLabel =
    typeof safeProduct.subGroupLabel === 'string' && safeProduct.subGroupLabel.trim()
      ? safeProduct.subGroupLabel.trim()
      : undefined;
  const cleanDescription =
    typeof safeProduct.description === 'string' ? safeProduct.description.trim() : '';
  const hasReal = hasProductRealImage({
    image: typeof safeProduct.image === 'string' ? safeProduct.image : '',
    hasRealPhoto: safeProduct.hasRealPhoto
  });
  const cleanImage = hasReal && typeof safeProduct.image === 'string' ? safeProduct.image.trim() : '';
  const cleanVideoUrl =
    typeof safeProduct.videoUrl === 'string' && safeProduct.videoUrl.trim()
      ? safeProduct.videoUrl.trim()
      : undefined;
  const cleanYoutubeUrl =
    typeof safeProduct.youtubeUrl === 'string' && safeProduct.youtubeUrl.trim()
      ? safeProduct.youtubeUrl.trim()
      : undefined;
  const cleanDatasheetUrl = resolveProductDatasheetUrl({
    datasheetUrl: safeProduct.datasheetUrl,
    pdfUrl: safeProduct.pdfUrl
  }) || undefined;
  const cleanSpecs = collectRealProductSpecs({
    specs: safeProduct.specs,
    details: safeProduct.details
  });
  const numericPrice = Number(safeProduct.price);
  const numericOldPrice =
    safeProduct.oldPrice !== undefined && safeProduct.oldPrice !== null
      ? Number(safeProduct.oldPrice)
      : undefined;

  return {
    ...(safeProduct as Product),
    id: typeof safeProduct.id === 'string' ? safeProduct.id : '',
    ref: typeof safeProduct.ref === 'string' ? safeProduct.ref : '',
    brand: cleanBrand,
    badge: cleanBadge,
    domain: safeProduct.domain || 'electronique',
    category: typeof safeProduct.category === 'string' ? safeProduct.category : 'electronique',
    description: cleanDescription,
    specs: cleanSpecs,
    details: cleanSpecs,
    stock: Number.isFinite(Number(safeProduct.stock)) ? Number(safeProduct.stock) : 0,
    inStock: Boolean(safeProduct.inStock),
    name: cleanName || (typeof safeProduct.name === 'string' ? safeProduct.name.trim() : ''),
    categoryLabel: cleanCategoryLabel,
    ...(cleanSubGroupLabel ? { subGroupLabel: cleanSubGroupLabel } : {}),
    price: Number.isFinite(numericPrice) && numericPrice >= 0 ? numericPrice : 0,
    ...(numericOldPrice !== undefined && Number.isFinite(numericOldPrice) && numericOldPrice > 0
      ? { oldPrice: numericOldPrice }
      : { oldPrice: undefined }),
    hasRealPhoto: hasReal,
    image: cleanImage,
    videoUrl: cleanVideoUrl,
    youtubeUrl: cleanYoutubeUrl,
    datasheetUrl: cleanDatasheetUrl,
    pdfUrl: cleanDatasheetUrl,
    ...(() => {
      const visibility = resolveProductVisibility(safeProduct);
      const placements = resolveProductPlacements(safeProduct);
      const cleanWhatsapp =
        typeof safeProduct.whatsappNumber === 'string' && safeProduct.whatsappNumber.trim()
          ? safeProduct.whatsappNumber.trim().slice(0, 40)
          : undefined;
      return {
        show_on_web: visibility.showOnWeb,
        show_on_app: visibility.showOnApp,
        publishedOnWebsite: visibility.showOnWeb,
        publishedOnMobile: visibility.showOnApp,
        is_carousel: placements.web.carousel,
        is_seen_section: placements.web.seenSection,
        is_discover: placements.web.discover,
        is_promo: placements.web.promo,
        is_featured: placements.web.featured,
        is_more_choice: placements.web.moreChoice,
        app_flash: placements.app.flash,
        app_new: placements.app.isNew,
        app_featured: placements.app.featured,
        isPromo: placements.web.promo,
        isFlashSale: placements.app.flash,
        isNew: placements.app.isNew,
        isNewArrival: placements.app.isNew,
        isFeaturedOnHome: placements.app.featured || placements.web.featured,
        isPremium: placements.app.featured || placements.web.featured,
        ...(cleanWhatsapp ? { whatsappNumber: cleanWhatsapp } : { whatsappNumber: undefined })
      };
    })()
  };
}

export type StorefrontChannel = 'web' | 'app';

export function resolveProductVisibility(
  product?: Partial<Pick<Product, 'show_on_web' | 'show_on_app' | 'publishedOnWebsite' | 'publishedOnMobile'>> | null
): { showOnWeb: boolean; showOnApp: boolean } {
  if (!product || typeof product !== 'object') {
    return { showOnWeb: true, showOnApp: true };
  }
  const hasExplicitWeb = typeof product.show_on_web === 'boolean';
  const hasExplicitApp = typeof product.show_on_app === 'boolean';
  const showOnWeb = hasExplicitWeb
    ? Boolean(product.show_on_web)
    : typeof product.publishedOnWebsite === 'boolean'
    ? Boolean(product.publishedOnWebsite)
    : true;
  const showOnApp = hasExplicitApp
    ? Boolean(product.show_on_app)
    : typeof product.publishedOnMobile === 'boolean'
    ? Boolean(product.publishedOnMobile)
    : true;
  return { showOnWeb, showOnApp };
}

export function isProductVisibleOnChannel(
  product: Partial<Product> | null | undefined,
  channel: StorefrontChannel
): boolean {
  if (!product || typeof product !== 'object') return false;
  if (product.isDraft === true || product.isPublished === false) return false;
  const { showOnWeb, showOnApp } = resolveProductVisibility(product);
  return channel === 'app' ? showOnApp : showOnWeb;
}

export interface ProductPlacementFlags {
  web: {
    carousel: boolean;
    seenSection: boolean;
    discover: boolean;
    promo: boolean;
    featured: boolean;
    moreChoice: boolean;
  };
  app: {
    flash: boolean;
    isNew: boolean;
    featured: boolean;
  };
}

export function resolveProductPlacements(product?: Partial<Product> | null): ProductPlacementFlags {
  if (!product || typeof product !== 'object') {
    return {
      web: {
        carousel: false,
        seenSection: false,
        discover: false,
        promo: false,
        featured: false,
        moreChoice: false
      },
      app: {
        flash: false,
        isNew: false,
        featured: false
      }
    };
  }
  const hasExplicitPromo = typeof product.is_promo === 'boolean';
  const hasExplicitWebFeatured = typeof product.is_featured === 'boolean';
  const hasExplicitAppFlash = typeof product.app_flash === 'boolean';
  const hasExplicitAppNew = typeof product.app_new === 'boolean';
  const hasExplicitAppFeatured = typeof product.app_featured === 'boolean';

  const legacyFeatured = Boolean(product.isFeaturedOnHome || product.isPremium);
  const legacyNew = Boolean(product.isNew || product.isNewArrival);

  return {
    web: {
      carousel: Boolean(product.is_carousel),
      seenSection: Boolean(product.is_seen_section),
      discover: Boolean(product.is_discover),
      promo: hasExplicitPromo ? Boolean(product.is_promo) : Boolean(product.isPromo),
      featured: hasExplicitWebFeatured ? Boolean(product.is_featured) : legacyFeatured,
      moreChoice: Boolean(product.is_more_choice)
    },
    app: {
      flash: hasExplicitAppFlash ? Boolean(product.app_flash) : Boolean(product.isFlashSale),
      isNew: hasExplicitAppNew ? Boolean(product.app_new) : legacyNew,
      featured: hasExplicitAppFeatured ? Boolean(product.app_featured) : legacyFeatured
    }
  };
}

export function getProductPlacementBadges(product?: Partial<Product> | null): {
  webLabels: string[];
  appLabels: string[];
} {
  const { showOnWeb, showOnApp } = resolveProductVisibility(product);
  const placements = resolveProductPlacements(product);
  const webLabels: string[] = [];
  const appLabels: string[] = [];

  if (showOnWeb) {
    if (placements.web.carousel) webLabels.push('Carrousel');
    if (placements.web.seenSection) webLabels.push('Tu as vu ça ?');
    if (placements.web.discover) webLabels.push('À découvrir');
    if (placements.web.promo) webLabels.push('Bonnes affaires');
    if (placements.web.featured) webLabels.push('Vedette');
    if (placements.web.moreChoice) webLabels.push('Encore plus');
    if (webLabels.length === 0) webLabels.push('Catalogue complet');
  }

  if (showOnApp) {
    if (placements.app.flash) appLabels.push('Flash');
    if (placements.app.isNew) appLabels.push('Nouveauté');
    if (placements.app.featured) appLabels.push('Vedette');
    if (appLabels.length === 0) appLabels.push('Catalogue mobile');
  }

  return { webLabels, appLabels };
}

export function detectStorefrontChannel(): StorefrontChannel {
  if (typeof window === 'undefined') return 'web';
  try {
    const params = new URLSearchParams(window.location.search);
    const explicit = (params.get('channel') || params.get('platform') || '').trim().toLowerCase();
    if (explicit === 'app' || explicit === 'apk' || explicit === 'mobile') return 'app';
    if (explicit === 'web' || explicit === 'site') return 'web';
  } catch {
    // Ignore malformed query string
  }
  try {
    const isStandaloneMedia =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches);
    const isIosStandalone =
      typeof window.navigator === 'object' &&
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    const hasCapacitor =
      typeof (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform ===
        'function' &&
      Boolean(
        (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
    if (isStandaloneMedia || isIosStandalone || hasCapacitor) {
      return 'app';
    }
  } catch {
    // Keep web default
  }
  return 'web';
}
