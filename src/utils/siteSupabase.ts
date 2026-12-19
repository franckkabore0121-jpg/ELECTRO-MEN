import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  Course,
  CourseModule,
  InvestmentOffer,
  InvestmentProject,
  InvestorActivity,
  InvestorDocument,
  MarketplaceBoutique,
  Product,
  ProductStockStatus
} from '../data/mockData.ts';
import { normalizeClientProduct } from './productFormat.ts';

export interface PublishDestinationSelection {
  mobile: boolean;
  website: boolean;
}

export type PublicationDestinationLabel = 'Mobile' | 'Site web' | 'Mobile + Site web';
export type ProductPublicationLabel = PublicationDestinationLabel;

export interface PublicationDestinationFlags {
  publishedOnMobile?: boolean;
  publishedOnWebsite?: boolean;
}

function cleanEnvString(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isValidHttpUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isOpaqueSupabaseApiKey(key: string): boolean {
  return key.startsWith('sb_publishable_') || key.startsWith('sb_secret_');
}

function createSiteSupabaseFetch(apiKey: string): typeof fetch | undefined {
  if (!isOpaqueSupabaseApiKey(apiKey)) {
    return undefined;
  }
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    if (!headers.has('apikey')) {
      headers.set('apikey', apiKey);
    }
    const authHeader = headers.get('authorization');
    if (authHeader && authHeader.trim() === `Bearer ${apiKey}`) {
      headers.delete('authorization');
    }
    return fetch(input, { ...init, headers });
  };
}

export function createSiteSupabaseClient(
  rawUrl?: string,
  rawAnonKey?: string
): SupabaseClient | null {
  const url = cleanEnvString(rawUrl);
  const anonKey = cleanEnvString(rawAnonKey);

  if (!url || !anonKey || !isValidHttpUrl(url)) {
    return null;
  }

  const customFetch = createSiteSupabaseFetch(anonKey);

  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false
    },
    ...(customFetch ? { global: { fetch: customFetch } } : {})
  });
}

const siteSupabaseUrl = import.meta.env?.VITE_SITE_SUPABASE_URL;
const siteSupabaseAnonKey = import.meta.env?.VITE_SITE_SUPABASE_ANON_KEY;

export const siteSupabase: SupabaseClient | null = createSiteSupabaseClient(
  siteSupabaseUrl,
  siteSupabaseAnonKey
);

export function isSiteSupabaseConfigured(client: SupabaseClient | null = siteSupabase): boolean {
  return client !== null;
}

export function getPublicationDestinations(
  item?: PublicationDestinationFlags | null
): PublishDestinationSelection {
  if (!item) {
    return { mobile: true, website: false };
  }
  const mobile = item.publishedOnMobile !== false;
  const website = Boolean(item.publishedOnWebsite);
  return {
    mobile: mobile || !website,
    website
  };
}

export function getPublicationBadge(
  item?: PublicationDestinationFlags | null
): {
  label: PublicationDestinationLabel;
  mobile: boolean;
  website: boolean;
} {
  const { mobile, website } = getPublicationDestinations(item);
  if (mobile && website) {
    return { label: 'Mobile + Site web', mobile: true, website: true };
  }
  if (website) {
    return { label: 'Site web', mobile: false, website: true };
  }
  return { label: 'Mobile', mobile: true, website: false };
}

export const getProductPublicationDestinations = (
  product: Pick<Product, 'publishedOnMobile' | 'publishedOnWebsite'>
): PublishDestinationSelection => getPublicationDestinations(product);

export const getProductPublicationBadge = (
  product: Pick<Product, 'publishedOnMobile' | 'publishedOnWebsite'>
) => getPublicationBadge(product);

export class SiteSupabaseError extends Error {
  readonly code?: string;
  readonly details?: string;
  readonly hint?: string;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    options: {
      code?: string;
      details?: string;
      hint?: string;
      isNetworkError?: boolean;
    } = {}
  ) {
    super(message);
    this.name = 'SiteSupabaseError';
    this.code = options.code;
    this.details = options.details;
    this.hint = options.hint;
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

function readOptionalErrorString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed : undefined;
}

function formatSiteSupabaseError(
  context: string,
  err: unknown,
  options: { operation?: 'select' | 'upsert' | 'delete' } = {}
): SiteSupabaseError {
  if (err instanceof SiteSupabaseError) {
    return err;
  }

  if (err instanceof Error) {
    const looksLikeNetwork =
      err instanceof TypeError ||
      /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(err.message);
    return new SiteSupabaseError(`${context} : ${err.message || 'Erreur inconnue'}`, {
      isNetworkError: looksLikeNetwork
    });
  }

  if (typeof err === 'object' && err !== null) {
    const errObj = err as Record<string, unknown>;
    const message = readOptionalErrorString(errObj, 'message') || 'Erreur Supabase inconnue';
    const code = readOptionalErrorString(errObj, 'code');
    const details = readOptionalErrorString(errObj, 'details');
    const hint = readOptionalErrorString(errObj, 'hint');

    const extraParts: string[] = [];
    if (code) extraParts.push(`code: ${code}`);
    if (details) extraParts.push(`détails: ${details}`);
    if (hint) extraParts.push(`indice: ${hint}`);

    let formatted = extraParts.length > 0
      ? `${context} : ${message} (${extraParts.join(' | ')})`
      : `${context} : ${message}`;

    if (code === '42501' || /permission denied/i.test(message)) {
      if (options.operation === 'delete') {
        formatted = `${context} : ${message} (code: 42501)\nVérifiez GRANT DELETE et les politiques RLS (FOR DELETE) sur siteSupabase, ainsi que VITE_SITE_SUPABASE_URL / VITE_SITE_SUPABASE_ANON_KEY.`;
      } else {
        formatted = `${context} : ${message} (code: 42501)\nVérifiez GRANT INSERT, UPDATE et les politiques RLS sur siteSupabase, ainsi que VITE_SITE_SUPABASE_URL / VITE_SITE_SUPABASE_ANON_KEY.`;
      }
    } else if (code === 'PGRST204' || /schema cache/i.test(message)) {
      formatted += " — Rechargez le cache schéma PostgREST sur siteSupabase (NOTIFY pgrst, 'reload schema';).";
    } else if (code === '23505') {
      formatted += ' — Conflit d’unicité (id, slug ou sku déjà présent sur siteSupabase).';
    } else if (code === '23502') {
      formatted += ' — Une colonne NOT NULL requise sur siteSupabase n’a pas reçu de valeur.';
    } else if (code === '22P02') {
      formatted += ' — Format de donnée invalide (type UUID, nombre, booléen ou JSON attendu).';
    } else if (code === '22001') {
      formatted += ' — Une valeur texte dépasse la longueur maximale autorisée sur siteSupabase.';
    } else if (code === '23503') {
      formatted += ' — Violation de clé étrangère sur siteSupabase.';
    } else if (code === '23514') {
      formatted += ' — Violation de contrainte de vérification (CHECK) sur siteSupabase.';
    }

    return new SiteSupabaseError(formatted, {
      code,
      details,
      hint,
      isNetworkError: false
    });
  }

  return new SiteSupabaseError(`${context} : Erreur réseau ou serveur inconnue`, {
    isNetworkError: true
  });
}

function assertSiteClient(client: SupabaseClient | null): SupabaseClient {
  if (!client) {
    throw new Error(
      'Le client Supabase du site officiel (siteSupabase) n’est pas configuré (VITE_SITE_SUPABASE_URL et VITE_SITE_SUPABASE_ANON_KEY requis).'
    );
  }
  return client;
}

export function mergeAdminEntitiesByDestination<
  T extends { id: string } & PublicationDestinationFlags
>(mobileItems: T[], websiteItems: T[], siteConfigured: boolean): T[] {
  const safeMobileItems = (Array.isArray(mobileItems) ? mobileItems : []).filter(
    (item): item is T => Boolean(item && typeof item === 'object' && typeof item.id === 'string')
  );
  const safeWebsiteItems = (Array.isArray(websiteItems) ? websiteItems : []).filter(
    (item): item is T => Boolean(item && typeof item === 'object' && typeof item.id === 'string')
  );

  if (!siteConfigured) {
    return safeMobileItems.map((item) => ({
      ...item,
      publishedOnMobile: item.publishedOnMobile !== false,
      publishedOnWebsite: Boolean(item.publishedOnWebsite)
    }));
  }

  const websiteById = new Map<string, T>();
  for (const webItem of safeWebsiteItems) {
    websiteById.set(webItem.id, webItem);
  }

  const seenIds = new Set<string>();
  const merged: T[] = [];

  for (const mobItem of safeMobileItems) {
    seenIds.add(mobItem.id);
    merged.push({
      ...mobItem,
      publishedOnMobile: true,
      publishedOnWebsite: websiteById.has(mobItem.id)
    });
  }

  for (const webItem of safeWebsiteItems) {
    if (seenIds.has(webItem.id)) continue;
    merged.push({
      ...webItem,
      publishedOnMobile: false,
      publishedOnWebsite: true
    });
  }

  return merged;
}

/* ============================================================================
 * 1. PRODUITS (table: products)
 * ============================================================================ */

export const SITE_SUPABASE_PRODUCT_ALLOWLIST = [
  'id',
  'ref',
  'name',
  'brand',
  'category',
  'categoryLabel',
  'domain',
  'price',
  'stock',
  'image',
  'images',
  'hasRealPhoto',
  'description',
  'details',
  'specs',
  'isPublished',
  'isDraft',
  'publishedOnWebsite',
  'publishedOnMobile',
  'isFeaturedOnHome',
  'isPremium',
  'isPromo',
  'isNew',
  'isNewArrival',
  'isFlashSale',
  'videoUrl',
  'youtubeUrl',
  'datasheetUrl',
  'pdfUrl',
  'updatedAt'
] as const;

export type SiteSupabaseProductColumn = (typeof SITE_SUPABASE_PRODUCT_ALLOWLIST)[number];

const SITE_SUPABASE_PRODUCT_ALLOWLIST_SET = new Set<string>(SITE_SUPABASE_PRODUCT_ALLOWLIST);
const missingSiteColumns = new Set<string>();
const MAX_SITE_PRODUCT_SYNC_ATTEMPTS = 25;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUUID(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export interface CleanPayloadForSiteOptions {
  allowTextId?: boolean;
}

export const cleanPayloadForSite = (
  raw: Record<string, unknown>,
  options?: CleanPayloadForSiteOptions
): Record<string, unknown> => {
  const allowTextId = options?.allowTextId === true;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === '') continue; // AUCUNE chaîne vide "" ne doit jamais partir vers siteSupabase
    const lower = k.toLowerCase();
    if (lower === 'id') {
      const idStr = typeof v === 'string' ? v.trim() : String(v ?? '').trim();
      if (!idStr) continue;
      if (!allowTextId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idStr)) {
        continue;
      }
      out[k] = idStr;
      continue;
    }
    if (
      (k.endsWith('_id') || lower.includes('uuid')) &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v))
    ) {
      continue;
    }
    out[k] = v;
  }
  return out;
};

function parseStrictNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/[\s\u00a0\u202f]+/g, '')
      .replace(',', '.')
      .trim();
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function normalizeNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function resolveRawProductTitle(product: Product): string {
  const extra = product as unknown as Record<string, unknown>;
  const name = typeof product?.name === 'string' ? product.name.trim() : '';
  if (name) return name;
  const title = typeof extra?.title === 'string' ? extra.title.trim() : '';
  if (title) return title;
  return 'Produit';
}

function resolveRawProductBrand(product: Product): string {
  const extra = product as unknown as Record<string, unknown>;
  const brand =
    normalizeNullableString(product?.brand) ??
    normalizeNullableString(extra?.marque) ??
    normalizeNullableString(extra?.manufacturer);
  return brand ?? '';
}

function isValidJsonValue(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value) || typeof value === 'object') {
    try {
      JSON.stringify(value);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getIgnoredSiteSupabaseProductColumns(): string[] {
  return Array.from(missingSiteColumns);
}

export function resetIgnoredSiteSupabaseProductColumns(): void {
  missingSiteColumns.clear();
}

export function buildProductSlug(name: string, ref: string, id: string): string {
  const source = name || ref || id;
  const slug = source
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug) return slug;
  return id.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'produit';
}

function resolveSiteProductDomainCategory(product: Product): Product['domain'] {
  const rawDomain = typeof product.domain === 'string' ? product.domain.trim().toLowerCase() : '';
  if (rawDomain === 'informatique' || rawDomain === 'electronique' || rawDomain === 'electrotechnique') {
    return rawDomain;
  }
  const rawCategory = typeof product.category === 'string' ? product.category.trim().toLowerCase() : '';
  if (rawCategory === 'informatique' || rawCategory === 'electronique' || rawCategory === 'electrotechnique') {
    return rawCategory;
  }
  return 'electronique';
}

export function buildSiteSupabaseProductPayload(
  product: Product
): Partial<Record<SiteSupabaseProductColumn, unknown>> {
  const normalized = normalizeClientProduct(product);
  const nowIso = new Date().toISOString();
  const specs = normalizeStringArray(normalized.specs);
  const details = Array.isArray(normalized.details) ? normalizeStringArray(normalized.details) : specs;
  const images = normalizeStringArray(normalized.images);
  const image = normalizeNullableString(normalized.image);
  const datasheetUrl = normalizeNullableString(normalized.datasheetUrl);
  const pdfUrl = normalizeNullableString(normalized.pdfUrl) ?? datasheetUrl;
  const videoUrl = normalizeNullableString(normalized.videoUrl);
  const youtubeUrl = normalizeNullableString(normalized.youtubeUrl);
  const rawPrice = parseStrictNumber(product?.price ?? normalized.price);
  const rawStock = Math.trunc(parseStrictNumber(product?.stock ?? normalized.stock));
  const resolvedDomainCategory = resolveSiteProductDomainCategory(normalized);
  const rawDescription =
    typeof normalized.description === 'string' ? normalized.description.trim() : '';
  const resolvedName = resolveRawProductTitle(normalized);
  const resolvedBrand = normalizeNullableString(resolveRawProductBrand(normalized));
  const resolvedId =
    typeof normalized.id === 'string' && normalized.id.trim().length > 0
      ? normalized.id.trim()
      : generateSafeUUID();
  const resolvedRef =
    typeof normalized.ref === 'string' && normalized.ref.trim().length > 0
      ? normalized.ref.trim()
      : resolvedId.toUpperCase();

  const isExplicitDraft = normalized.isDraft === true || normalized.isPublished === false;
  const isPublished = !isExplicitDraft;
  const isDraft = isExplicitDraft;
  const publishedOnWebsite = !isExplicitDraft;
  const publishedOnMobile = Boolean(normalized.publishedOnMobile);

  const candidate: Record<SiteSupabaseProductColumn, unknown> = {
    id: resolvedId,
    ref: resolvedRef,
    name: resolvedName,
    brand: resolvedBrand,
    category: resolvedDomainCategory,
    categoryLabel: normalizeNullableString(normalized.categoryLabel),
    domain: resolvedDomainCategory,
    price: rawPrice,
    stock: rawStock,
    image,
    images,
    hasRealPhoto: Boolean(normalized.hasRealPhoto !== false && image),
    description: rawDescription,
    details: isValidJsonValue(details) ? details : [],
    specs: isValidJsonValue(specs) ? specs : [],
    isPublished,
    isDraft,
    publishedOnWebsite,
    publishedOnMobile,
    isFeaturedOnHome: Boolean(normalized.isFeaturedOnHome),
    isPremium: Boolean(normalized.isPremium ?? normalized.isFeaturedOnHome),
    isPromo: Boolean(normalized.isPromo),
    isNew: Boolean(normalized.isNew ?? normalized.isNewArrival),
    isNewArrival: Boolean(normalized.isNewArrival ?? normalized.isNew),
    isFlashSale: Boolean(normalized.isFlashSale),
    videoUrl,
    youtubeUrl,
    datasheetUrl,
    pdfUrl,
    updatedAt: nowIso
  };

  const strictPayload: Partial<Record<SiteSupabaseProductColumn, unknown>> = {};
  for (const key of SITE_SUPABASE_PRODUCT_ALLOWLIST) {
    if (!SITE_SUPABASE_PRODUCT_ALLOWLIST_SET.has(key)) continue;
    const value = candidate[key];
    if (value === undefined) continue;
    strictPayload[key] = value;
  }
  return strictPayload;
}

export function toSiteSupabaseProductPayload(product: Product): Record<string, unknown> {
  return buildSiteSupabaseProductPayload(product);
}

export function normalizeSiteSupabaseProductRow(raw: unknown): Product | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const source =
    record.data && typeof record.data === 'object' && !Array.isArray(record.data)
      ? ({ ...(record.data as Record<string, unknown>), ...record } as Record<string, unknown>)
      : record;

  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const name = typeof source.name === 'string' ? source.name.trim() : '';
  if (!id || !name) return null;

  const rawDomain = source.domain;
  const rawCategory = typeof source.category === 'string' ? source.category.trim().toLowerCase() : '';
  const domain: Product['domain'] =
    rawDomain === 'informatique' || rawDomain === 'electrotechnique' || rawDomain === 'electronique'
      ? rawDomain
      : rawCategory === 'informatique' || rawCategory === 'electrotechnique' || rawCategory === 'electronique'
      ? rawCategory
      : 'electronique';

  const rawStockStatus = source.stockStatus ?? source.stock_status;
  const stock = Number.isFinite(Number(source.stock)) ? Number(source.stock) : 0;
  const stockStatus: ProductStockStatus =
    rawStockStatus === 'in_stock' || rawStockStatus === 'out_of_stock' || rawStockStatus === 'on_order'
      ? rawStockStatus
      : stock > 0
      ? 'in_stock'
      : 'out_of_stock';

  const oldPriceRaw = source.oldPrice ?? source.old_price;
  const oldPrice =
    oldPriceRaw !== null && oldPriceRaw !== undefined && Number(oldPriceRaw) > 0
      ? Number(oldPriceRaw)
      : undefined;

  const specsRaw = source.specs ?? source.details;
  const specs = Array.isArray(specsRaw)
    ? specsRaw.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : [];

  const imagesRaw = Array.isArray(source.images)
    ? source.images.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : undefined;

  const rawImageValue = source.image_url ?? source.image;
  const imageString = typeof rawImageValue === 'string' ? rawImageValue.trim() : '';

  const datasheetUrlRaw = source.datasheetUrl ?? source.datasheet_url;
  const pdfUrlRaw = source.pdfUrl ?? source.pdf_url;
  const youtubeUrlRaw = source.youtubeUrl ?? source.youtube_url;
  const badgeStyleRaw = source.badgeStyle ?? source.badge_style;
  const homeOrderRaw = source.homeOrder ?? source.home_order;
  const flashDiscountRaw = source.flashSaleDiscountPercent ?? source.flash_sale_discount_percent;

  const product: Product = {
    id,
    ref: typeof source.ref === 'string' && source.ref.trim() ? source.ref.trim() : id.toUpperCase(),
    name,
    ...(typeof source.brand === 'string' && source.brand.trim() ? { brand: source.brand.trim() } : {}),
    ...(typeof source.badge === 'string' && source.badge.trim() ? { badge: source.badge.trim() } : {}),
    ...(badgeStyleRaw === 'gold' || badgeStyleRaw === 'neutral' || badgeStyleRaw === 'cyan'
      ? { badgeStyle: badgeStyleRaw }
      : {}),
    category: typeof source.category === 'string' && source.category.trim() ? source.category.trim() : domain,
    categoryLabel:
      typeof (source.categoryLabel ?? source.category_label) === 'string'
        ? String(source.categoryLabel ?? source.category_label).trim()
        : '',
    domain,
    ...(typeof (source.subGroup ?? source.sub_group) === 'string' &&
    String(source.subGroup ?? source.sub_group).trim()
      ? { subGroup: String(source.subGroup ?? source.sub_group).trim() }
      : {}),
    ...(typeof (source.subGroupLabel ?? source.sub_group_label) === 'string' &&
    String(source.subGroupLabel ?? source.sub_group_label).trim()
      ? { subGroupLabel: String(source.subGroupLabel ?? source.sub_group_label).trim() }
      : {}),
    price: Number.isFinite(Number(source.price)) && Number(source.price) >= 0 ? Number(source.price) : 0,
    ...(oldPrice !== undefined ? { oldPrice } : {}),
    image: imageString,
    ...(imagesRaw && imagesRaw.length > 0 ? { images: imagesRaw } : {}),
    hasRealPhoto: Boolean(
      (source.hasRealPhoto ?? source.has_real_photo) !== false &&
        imageString.length > 0
    ),
    description: typeof source.description === 'string' ? source.description : '',
    specs,
    details: specs,
    stock,
    stockStatus,
    inStock: Boolean((source.inStock ?? source.in_stock) ?? (stockStatus === 'in_stock' && stock > 0)),
    ...(typeof (source.videoUrl ?? source.video_url) === 'string' &&
    String(source.videoUrl ?? source.video_url).trim()
      ? { videoUrl: String(source.videoUrl ?? source.video_url).trim() }
      : {}),
    ...(typeof youtubeUrlRaw === 'string' && youtubeUrlRaw.trim()
      ? { youtubeUrl: youtubeUrlRaw.trim() }
      : {}),
    ...(typeof datasheetUrlRaw === 'string' && datasheetUrlRaw.trim()
      ? { datasheetUrl: datasheetUrlRaw.trim() }
      : {}),
    ...(typeof pdfUrlRaw === 'string' && pdfUrlRaw.trim()
      ? { pdfUrl: pdfUrlRaw.trim() }
      : {}),
    isPublished: (source.isPublished ?? source.is_published) !== false && !(source.isDraft ?? source.is_draft),
    isDraft: Boolean(source.isDraft ?? source.is_draft),
    isFeaturedOnHome: Boolean(source.isFeaturedOnHome ?? source.is_featured_on_home),
    ...(homeOrderRaw !== null && homeOrderRaw !== undefined && Number.isFinite(Number(homeOrderRaw))
      ? { homeOrder: Number(homeOrderRaw) }
      : {}),
    isPremium: Boolean(source.isPremium ?? source.is_premium ?? source.isFeaturedOnHome ?? source.is_featured_on_home),
    isPromo: Boolean(source.isPromo ?? source.is_promo),
    isNew: Boolean(source.isNew ?? source.is_new ?? source.isNewArrival ?? source.is_new_arrival),
    isNewArrival: Boolean(source.isNewArrival ?? source.is_new_arrival ?? source.isNew ?? source.is_new),
    isFlashSale: Boolean(source.isFlashSale ?? source.is_flash_sale ?? source.flash_sale),
    ...(flashDiscountRaw !== null && flashDiscountRaw !== undefined && Number.isFinite(Number(flashDiscountRaw))
      ? { flashSaleDiscountPercent: Number(flashDiscountRaw) }
      : {}),
    createdAt: typeof (source.createdAt ?? source.created_at) === 'string'
      ? String(source.createdAt ?? source.created_at)
      : undefined,
    updatedAt: typeof (source.updatedAt ?? source.updated_at) === 'string'
      ? String(source.updatedAt ?? source.updated_at)
      : undefined,
    ...(typeof (source.publishedOnMobile ?? source.published_on_mobile) === 'boolean'
      ? { publishedOnMobile: Boolean(source.publishedOnMobile ?? source.published_on_mobile) }
      : {}),
    publishedOnWebsite: (source.publishedOnWebsite ?? source.published_on_website) !== false
  };

  return normalizeClientProduct(product);
}

export async function fetchProductsFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<Product[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('products').select('*');
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture produits sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return data
      .map(normalizeSiteSupabaseProductRow)
      .filter((item): item is Product => Boolean(item));
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture produits sur siteSupabase', err);
  }
}

function extractMissingPostgrestColumnName(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const msg = [errObj.message, errObj.details, errObj.hint]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const matchPostgrest = msg.match(/Could not find the '([^']+)' column/i);
  if (matchPostgrest?.[1]) return matchPostgrest[1].trim();
  const matchPostgrestDouble = msg.match(/Could not find the "([^"]+)" column/i);
  if (matchPostgrestDouble?.[1]) return matchPostgrestDouble[1].trim();
  const matchPg = msg.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (matchPg?.[1]) return matchPg[1].trim();
  const matchPgUnquoted = msg.match(/column ([A-Za-z0-9_]+) does not exist/i);
  if (matchPgUnquoted?.[1]) return matchPgUnquoted[1].trim();
  return null;
}

function extractNotNullColumnName(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { message?: unknown; details?: unknown };
  const msg = [errObj.message, errObj.details]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const match = msg.match(/column "([^"]+)"/i);
  if (match?.[1]) return match[1].trim();
  return null;
}

function extractUniqueConflictColumn(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { message?: unknown; details?: unknown };
  const msg = [errObj.message, errObj.details]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const keyMatch = msg.match(/Key \(([^)]+)\)=/i);
  if (keyMatch?.[1]) return keyMatch[1].split(',')[0].trim();
  if (/products_slug_key|slug/i.test(msg)) return 'slug';
  if (/products_sku_key|\bsku\b/i.test(msg)) return 'sku';
  if (/products_pkey|\bid\b/i.test(msg)) return 'id';
  return null;
}

function extractForeignKeyColumn(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { message?: unknown; details?: unknown };
  const msg = [errObj.message, errObj.details]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const match = msg.match(/Key \(([^)]+)\)=/i);
  if (match?.[1]) return match[1].split(',')[0].trim();
  return null;
}

function extractCheckConstraintColumn(
  error: unknown,
  payload: Record<string, unknown>
): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { message?: unknown; details?: unknown };
  const msg = [errObj.message, errObj.details]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const constraintMatch = msg.match(/constraint "([^"]+)"/i);
  if (constraintMatch?.[1]) {
    const rawConstraint = constraintMatch[1].toLowerCase();
    const candidateKeys = Object.keys(payload)
      .filter((k) => k !== 'id' && k !== 'name')
      .sort((a, b) => b.length - a.length);
    for (const key of candidateKeys) {
      if (rawConstraint.includes(key.toLowerCase())) {
        return key;
      }
    }
  }
  const colMatch = msg.match(/column "([^"]+)"/i);
  if (colMatch?.[1]) return colMatch[1].trim();
  return null;
}

function isUuidColumn(lowerKey: string): boolean {
  return lowerKey.endsWith('_id') || lowerKey.includes('uuid');
}

function isDateColumn(lowerKey: string): boolean {
  return (
    lowerKey.endsWith('_at') ||
    lowerKey.endsWith('date') ||
    lowerKey === 'updatedat' ||
    lowerKey === 'createdat' ||
    lowerKey === 'publishedat'
  );
}

function isValidDateValue(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !Number.isNaN(Date.parse(trimmed));
}

function generateSafeUUID(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const rand = Math.floor(Math.random() * 16);
    const val = ch === 'x' ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

function getSafeNotNullFallback(
  column: string,
  product: Product,
  writeModeKind: 'insert' | 'update' | 'upsert'
): { stop: true; reason: string } | { stop: false; skip?: true; value?: unknown } {
  const lower = column.toLowerCase();
  const extra = product as unknown as Record<string, unknown>;

  if (lower === 'category_id') {
    return { stop: false, skip: true };
  }
  if (lower === 'id') {
    if (writeModeKind === 'insert' || writeModeKind === 'upsert') {
      const textId = normalizeNullableString(product.id);
      return { stop: false, value: textId ?? generateSafeUUID() };
    }
    return { stop: false, skip: true };
  }
  if (isUuidColumn(lower)) {
    return {
      stop: true,
      reason: `Colonne UUID NOT NULL requise « ${column} » (clé étrangère ou identifiant requis non fourni).`
    };
  }
  if (isDateColumn(lower)) {
    return { stop: false, value: new Date().toISOString() };
  }
  if (lower === 'brand' || lower === 'marque' || lower === 'manufacturer') {
    return { stop: false, value: resolveRawProductBrand(product) || 'ELECTRO-MEN' };
  }
  if (lower === 'name' || lower === 'title') {
    return { stop: false, value: resolveRawProductTitle(product) };
  }
  if (lower === 'ref') {
    const fallbackId = normalizeNullableString(product.id) ?? generateSafeUUID();
    return { stop: false, value: normalizeNullableString(product.ref) ?? fallbackId.toUpperCase() };
  }
  if (lower === 'slug') {
    return {
      stop: false,
      value: buildProductSlug(resolveRawProductTitle(product), product.ref || '', product.id || '')
    };
  }
  if (lower === 'price' || lower === 'old_price' || lower === 'promo_price' || lower === 'stock') {
    if (lower === 'price') return { stop: false, value: parseStrictNumber(product.price) };
    if (lower === 'old_price') return { stop: false, value: parseStrictNumber(product.oldPrice) };
    if (lower === 'promo_price') {
      return { stop: false, value: parseStrictNumber(extra?.promo_price ?? extra?.promoPrice) };
    }
    return { stop: false, value: Math.trunc(parseStrictNumber(product.stock)) };
  }
  if (
    lower === 'quantity' ||
    lower === 'amount' ||
    lower.endsWith('_count') ||
    lower.endsWith('_price') ||
    lower.endsWith('_qty')
  ) {
    return { stop: false, value: 0 };
  }
  if (lower === 'in_stock' || lower === 'instock') {
    return { stop: false, value: Boolean(product.inStock ?? parseStrictNumber(product.stock) > 0) };
  }
  if (lower === 'is_draft' || lower === 'isdraft') {
    return { stop: false, value: Boolean(product.isDraft === true || product.isPublished === false) };
  }
  if (lower === 'is_published' || lower === 'ispublished') {
    return { stop: false, value: !(product.isDraft === true || product.isPublished === false) };
  }
  if (lower === 'publishedonwebsite' || lower === 'published_on_website') {
    return { stop: false, value: !(product.isDraft === true || product.isPublished === false) };
  }
  if (lower === 'publishedonmobile' || lower === 'published_on_mobile') {
    return { stop: false, value: Boolean(product.publishedOnMobile) };
  }
  if (lower === 'hasrealphoto' || lower === 'has_real_photo') {
    return {
      stop: false,
      value: Boolean(product.hasRealPhoto !== false && normalizeNullableString(product.image))
    };
  }
  if (
    BOOLEAN_COLUMNS.has(lower) ||
    lower.startsWith('is_') ||
    lower.startsWith('has_') ||
    lower.endsWith('_enabled') ||
    lower.endsWith('_active')
  ) {
    return { stop: false, value: false };
  }
  if (lower === 'images') {
    return {
      stop: false,
      value: Array.isArray(product.images) ? normalizeStringArray(product.images) : []
    };
  }
  if (lower === 'tags') {
    return { stop: false, value: [] };
  }
  if (lower === 'specs' || lower === 'details' || lower === 'metadata') {
    return { stop: false, value: {} };
  }
  if (lower === 'category' || lower === 'domain') {
    return { stop: false, value: resolveSiteProductDomainCategory(product) };
  }
  if (lower === 'categorylabel' || lower === 'category_label') {
    return { stop: false, value: normalizeNullableString(product.categoryLabel) ?? 'N/A' };
  }
  return { stop: false, value: 'N/A' };
}

function findPayloadColumnKey(payload: Record<string, unknown>, column: string): string | null {
  if (Object.prototype.hasOwnProperty.call(payload, column)) return column;
  const lower = column.toLowerCase();
  const matched = Object.keys(payload).find((key) => key.toLowerCase() === lower);
  return matched ?? null;
}

const BOOLEAN_COLUMNS = new Set([
  'is_promo',
  'is_new',
  'is_premium',
  'flash_sale',
  'is_draft',
  'in_stock',
  'active',
  'hasrealphoto',
  'ispublished',
  'isdraft',
  'publishedonwebsite',
  'publishedonmobile',
  'isfeaturedonhome',
  'ispremium',
  'ispromo',
  'isnew',
  'isnewarrival',
  'isflashsale'
]);
const NUMERIC_COLUMNS = new Set(['price', 'old_price', 'oldprice', 'promo_price', 'stock', 'quantity', 'amount']);
const URL_COLUMNS = new Set([
  'image',
  'image_url',
  'datasheeturl',
  'datasheet_url',
  'pdfurl',
  'pdf_url',
  'videourl',
  'video_url',
  'youtubeurl',
  'youtube_url'
]);
const NULLABLE_STRING_COLUMNS = new Set([
  'brand',
  'image',
  'image_url',
  'categorylabel',
  'category_label',
  'datasheeturl',
  'datasheet_url',
  'pdfurl',
  'pdf_url',
  'videourl',
  'video_url',
  'youtubeurl',
  'youtube_url'
]);

export interface SanitizePayloadForPostgresOptions {
  allowTextId?: boolean;
}

export function sanitizePayloadForPostgres(
  payload: Record<string, unknown>,
  mode: 'insert' | 'update' | 'upsert' = 'upsert',
  options?: SanitizePayloadForPostgresOptions
): Record<string, unknown> {
  const allowTextId = options?.allowTextId === true;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();

    if (mode === 'update' && (lower === 'id' || lower === 'created_at' || lower === 'createdat')) {
      continue;
    }

    if (lower === 'id') {
      const idStr = typeof value === 'string' ? value.trim() : '';
      if (!idStr) continue;
      if (!allowTextId && !isValidUUID(idStr)) continue;
      cleaned[key] = idStr;
      continue;
    }

    if (isUuidColumn(lower)) {
      if (!isValidUUID(value)) continue;
      cleaned[key] = value.trim();
      continue;
    }

    if (isDateColumn(lower)) {
      if (!isValidDateValue(value)) continue;
      cleaned[key] = String(value).trim();
      continue;
    }

    if (URL_COLUMNS.has(lower)) {
      cleaned[key] = normalizeNullableString(value);
      continue;
    }

    if (NULLABLE_STRING_COLUMNS.has(lower)) {
      cleaned[key] = normalizeNullableString(value);
      continue;
    }

    if (lower === 'price' || lower === 'old_price' || lower === 'oldprice' || lower === 'promo_price' || lower === 'amount') {
      const parsed = parseStrictNumber(value);
      cleaned[key] = Number.isFinite(parsed) ? parsed : 0;
      continue;
    }

    if (lower === 'stock' || lower === 'quantity') {
      const parsed = Math.trunc(parseStrictNumber(value));
      cleaned[key] = Number.isFinite(parsed) ? parsed : 0;
      continue;
    }

    if (BOOLEAN_COLUMNS.has(lower) || lower.startsWith('is_') || lower.startsWith('has_')) {
      cleaned[key] = Boolean(value);
      continue;
    }

    if (lower === 'specs' || lower === 'details' || lower === 'images' || lower === 'metadata') {
      if (value === null || isValidJsonValue(value)) {
        cleaned[key] = value;
      } else {
        cleaned[key] = lower === 'images' ? [] : {};
      }
      continue;
    }

    cleaned[key] = value;
  }
  return cleaned;
}

async function queryProductIdByColumn(
  client: SupabaseClient,
  column: 'id' | 'slug' | 'name' | 'sku' | 'ref',
  value: string,
  allowTextId = true
): Promise<string | null> {
  const cleanValue = value.trim();
  if (!cleanValue || (column !== 'id' && missingSiteColumns.has(column))) return null;
  if (column === 'id' && !allowTextId && !isValidUUID(cleanValue)) return null;
  try {
    const table = client.from('products');
    if (typeof table?.select !== 'function') return null;
    const selectBuilder = table.select('id') as unknown as {
      eq?: (col: string, val: string) => {
        limit?: (count: number) => {
          maybeSingle?: () => Promise<{ data?: { id?: unknown } | null; error?: unknown }>;
        };
        maybeSingle?: () => Promise<{ data?: { id?: unknown } | null; error?: unknown }>;
      };
    };
    if (typeof selectBuilder?.eq !== 'function') return null;
    const eqBuilder = selectBuilder.eq(column, cleanValue);
    const runner = typeof eqBuilder?.limit === 'function' ? eqBuilder.limit(1) : eqBuilder;
    if (typeof runner?.maybeSingle !== 'function') return null;
    const { data, error } = await runner.maybeSingle();
    if (error) {
      const errObj = error as { code?: unknown; message?: unknown };
      if (errObj.code === 'PGRST204') {
        const missingCol = extractMissingPostgrestColumnName(error);
        if (missingCol && missingCol !== 'id') {
          missingSiteColumns.add(missingCol);
        }
      }
      return null;
    }
    if (data && typeof data.id === 'string' && data.id.trim().length > 0) {
      const foundId = data.id.trim();
      return allowTextId || isValidUUID(foundId) ? foundId : null;
    }
    return null;
  } catch {
    return null;
  }
}

export interface SiteProductLookupHint {
  id?: string;
  ref?: string;
  slug?: string;
  name?: string;
  sku?: string;
  websiteId?: string;
}

export async function findExistingSiteProductId(
  client: SupabaseClient,
  hint: SiteProductLookupHint,
  options?: { allowTextId?: boolean }
): Promise<string | null> {
  const allowTextId = options?.allowTextId !== false;
  if (typeof hint.websiteId === 'string' && hint.websiteId.trim().length > 0) {
    if (allowTextId || isValidUUID(hint.websiteId)) {
      return hint.websiteId.trim();
    }
  }
  if (typeof hint.id === 'string' && hint.id.trim().length > 0) {
    if (allowTextId || isValidUUID(hint.id)) {
      const foundById = await queryProductIdByColumn(client, 'id', hint.id, allowTextId);
      if (foundById) return foundById;
    }
  }
  if (typeof hint.ref === 'string' && hint.ref.trim()) {
    const foundByRef = await queryProductIdByColumn(client, 'ref', hint.ref, allowTextId);
    if (foundByRef) return foundByRef;
  }
  if (typeof hint.slug === 'string' && hint.slug.trim()) {
    const foundBySlug = await queryProductIdByColumn(client, 'slug', hint.slug, allowTextId);
    if (foundBySlug) return foundBySlug;
  }
  if (typeof hint.name === 'string' && hint.name.trim()) {
    const foundByName = await queryProductIdByColumn(client, 'name', hint.name, allowTextId);
    if (foundByName) return foundByName;
  }
  if (typeof hint.sku === 'string' && hint.sku.trim()) {
    const foundBySku = await queryProductIdByColumn(client, 'sku', hint.sku, allowTextId);
    if (foundBySku) return foundBySku;
  }
  return null;
}

export interface SaveProductToSiteSupabaseOptions {
  onSchemaWarning?: (message: string, skippedColumns: string[]) => void;
}

type SiteProductWriteMode =
  | { kind: 'upsert' }
  | { kind: 'insert' }
  | { kind: 'update'; column: 'id' | 'slug' | 'sku' | 'ref'; value: string };

async function runSiteProductWrite(
  client: SupabaseClient,
  mode: SiteProductWriteMode,
  payload: Record<string, unknown>,
  allowTextId = true
): Promise<{ data: unknown; error: unknown }> {
  const table = client.from('products') as unknown as {
    upsert?: (
      values: Record<string, unknown>,
      opts?: { onConflict?: string }
    ) => { select: () => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } };
    insert?: (
      values: Record<string, unknown>
    ) => { select: () => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } };
    update?: (
      values: Record<string, unknown>
    ) => {
      eq: (
        col: string,
        val: string
      ) => { select: () => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } };
    };
  };

  if (mode.kind === 'update' && typeof table.update === 'function') {
    const updatePayload = cleanPayloadForSite(
      sanitizePayloadForPostgres(payload, 'update', { allowTextId }),
      { allowTextId }
    );
    return table.update(updatePayload).eq(mode.column, mode.value).select().maybeSingle();
  }
  if (mode.kind === 'insert' && typeof table.insert === 'function') {
    const insertPayload = cleanPayloadForSite(
      sanitizePayloadForPostgres(payload, 'insert', { allowTextId }),
      { allowTextId }
    );
    return table.insert(insertPayload).select().maybeSingle();
  }
  if (typeof table.upsert === 'function') {
    const upsertPayload = cleanPayloadForSite(
      sanitizePayloadForPostgres(payload, 'upsert', { allowTextId }),
      { allowTextId }
    );
    return table.upsert(upsertPayload, { onConflict: 'id' }).select().maybeSingle();
  }
  if (typeof table.insert === 'function') {
    const insertPayload = cleanPayloadForSite(
      sanitizePayloadForPostgres(payload, 'insert', { allowTextId }),
      { allowTextId }
    );
    return table.insert(insertPayload).select().maybeSingle();
  }
  throw new SiteSupabaseError('Méthode d’écriture Supabase indisponible sur la table products.');
}

function truncateTextField(value: unknown, maxLen: number, isSlug: boolean): string {
  const raw = typeof value === 'string' ? value : '';
  if (raw.length <= maxLen) return raw;
  const sliced = raw.slice(0, maxLen);
  return isSlug ? sliced.replace(/-+$/g, '') || 'produit' : sliced.trim();
}

export async function syncProductToSiteSupabase(
  product: Product,
  client: SupabaseClient | null = siteSupabase,
  options?: SaveProductToSiteSupabaseOptions
): Promise<Product> {
  const resolvedClient = assertSiteClient(client);
  let allowTextId = true;
  let workingPayload = sanitizePayloadForPostgres(
    { ...buildSiteSupabaseProductPayload(product) },
    'upsert',
    { allowTextId }
  );

  const normalizedProduct = normalizeClientProduct(product);
  const productTitle = resolveRawProductTitle(normalizedProduct);
  const productRef =
    typeof workingPayload.ref === 'string' && workingPayload.ref.trim()
      ? workingPayload.ref.trim()
      : normalizedProduct.ref?.trim() || '';
  const productSlug = buildProductSlug(productTitle, productRef, normalizedProduct.id);
  const productSku =
    typeof (product as unknown as Record<string, unknown>)?.sku === 'string'
      ? String((product as unknown as Record<string, unknown>).sku).trim()
      : '';
  const textId =
    typeof workingPayload.id === 'string' && workingPayload.id.trim().length > 0
      ? workingPayload.id.trim()
      : generateSafeUUID();
  workingPayload.id = textId;

  const existingId = await findExistingSiteProductId(
    resolvedClient,
    {
      id: textId,
      ref: productRef,
      slug: productSlug,
      name: productTitle,
      sku: productSku
    },
    { allowTextId }
  );

  let writeMode: SiteProductWriteMode = existingId
    ? { kind: 'update', column: 'id', value: existingId }
    : { kind: 'upsert' };

  const skippedColumnsSet = new Set<string>();
  for (const ignoredCol of missingSiteColumns) {
    if (ignoredCol === 'id') continue;
    const matchedKey = findPayloadColumnKey(workingPayload, ignoredCol);
    if (matchedKey && matchedKey !== 'id') {
      delete workingPayload[matchedKey];
      skippedColumnsSet.add(matchedKey);
    }
  }

  const autoFixes: string[] = [];
  const notNullPatchedColumns = new Set<string>();
  const fkPatchedColumns = new Set<string>();
  const checkPatchedColumns = new Set<string>();
  const numericSanitizedColumns = new Set<string>();
  const booleanSanitizedColumns = new Set<string>();
  const jsonSanitizedColumns = new Set<string>();
  const seenErrors = new Set<string>();
  let lastErrorSignature = '';
  let duplicateFallbackTried = false;
  let truncationPass = 0;

  try {
    let lastError: unknown = null;
    let attempt = 0;

    while (attempt < MAX_SITE_PRODUCT_SYNC_ATTEMPTS) {
      attempt += 1;
      if ((writeMode.kind === 'insert' || writeMode.kind === 'upsert') && allowTextId) {
        const currentId = typeof workingPayload.id === 'string' ? workingPayload.id.trim() : '';
        if (!currentId) {
          workingPayload.id = textId;
        }
      }
      workingPayload = sanitizePayloadForPostgres(workingPayload, writeMode.kind, { allowTextId });

      const { data, error } = await runSiteProductWrite(
        resolvedClient,
        writeMode,
        workingPayload,
        allowTextId
      );

      if (!error) {
        const skippedColumns = Array.from(skippedColumnsSet);
        if (skippedColumns.length > 0 || autoFixes.length > 0) {
          const summaryParts: string[] = [];
          if (skippedColumns.length > 0) {
            summaryParts.push(
              `colonnes absentes ignorées (${skippedColumns.join(', ')})`
            );
          }
          if (autoFixes.length > 0) {
            summaryParts.push(`auto-corrections (${Array.from(new Set(autoFixes)).join(', ')})`);
          }
          const notifyHint = skippedColumns.length > 0
            ? " Exécutez NOTIFY pgrst, 'reload schema'; sur siteSupabase si ces colonnes existent."
            : '';
          const warningMessage = `Synchronisation siteSupabase effectuée avec ${summaryParts.join(' et ')}.${notifyHint}`;
          console.warn(warningMessage);
          options?.onSchemaWarning?.(warningMessage, skippedColumns);
        }
        const normalized = normalizeSiteSupabaseProductRow(data ?? workingPayload);
        return {
          ...(normalized ?? normalizedProduct),
          publishedOnWebsite: normalized ? Boolean(normalized.publishedOnWebsite) : !normalizedProduct.isDraft
        };
      }

      lastError = error;
      const errObj = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
      const errCode = typeof errObj.code === 'string' ? errObj.code.trim() : '';
      const errMessage = typeof errObj.message === 'string' ? errObj.message.trim() : '';
      const errText = [errMessage, errObj.details, errObj.hint]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join(' ');
      const errorSignature = `${errCode}:${errMessage || errText}`;

      // Anti-boucle infinie : arrêt immédiat si la même erreur exacte se répète
      if (errorSignature === lastErrorSignature || seenErrors.has(errorSignature)) {
        const suspectCol =
          extractMissingPostgrestColumnName(error) ??
          extractNotNullColumnName(error) ??
          extractForeignKeyColumn(error) ??
          extractCheckConstraintColumn(error, workingPayload);
        const suspectVal =
          suspectCol && Object.prototype.hasOwnProperty.call(workingPayload, suspectCol)
            ? JSON.stringify(workingPayload[suspectCol])
            : 'non présent';
        throw new SiteSupabaseError(
          `Synchronisation siteSupabase interrompue (erreur répétée ${errCode || 'inconnue'}) : ${errMessage || errText}${suspectCol ? ` — colonne « ${suspectCol} » (valeur: ${suspectVal})` : ''}.`,
          { code: errCode || undefined }
        );
      }
      seenErrors.add(errorSignature);
      lastErrorSignature = errorSignature;

      // 1) Permissions / RLS (42501) : arrêt immédiat avec message clair
      if (errCode === '42501' || /permission denied/i.test(errText)) {
        break;
      }

      // 2) Colonne absente du cache PostgREST (PGRST204)
      const isSchemaCacheMissingColumn =
        errCode === 'PGRST204' ||
        /Could not find the ['"][^'"]+['"] column|schema cache|does not exist/i.test(errText);
      const missingColumn = isSchemaCacheMissingColumn ? extractMissingPostgrestColumnName(error) : null;

      if (missingColumn && missingColumn !== 'id') {
        missingSiteColumns.add(missingColumn);
        const matchedKey = findPayloadColumnKey(workingPayload, missingColumn);
        if (matchedKey && matchedKey !== 'id') {
          delete workingPayload[matchedKey];
          skippedColumnsSet.add(matchedKey);
          continue;
        }
      }

      // 3) Colonne NOT NULL manquante (23502) — zéro "" sur UUID/date/nombre/booléen/JSON
      if (errCode === '23502') {
        const notNullCol = extractNotNullColumnName(error);
        if (notNullCol && notNullCol.toLowerCase() === 'category_id') {
          const matchedKey = findPayloadColumnKey(workingPayload, 'category_id');
          if (matchedKey) {
            delete workingPayload[matchedKey];
          }
          missingSiteColumns.add('category_id');
          skippedColumnsSet.add('category_id');
          autoFixes.push('category_id ignorée (23502)');
          console.warn('[siteSupabase] Colonne « category_id » retirée/ignorée (23502) : la boucle auto-adaptative continue.');
          continue;
        }
        if (notNullCol && !notNullPatchedColumns.has(notNullCol)) {
          notNullPatchedColumns.add(notNullCol);
          const fallback = getSafeNotNullFallback(notNullCol, normalizedProduct, writeMode.kind);
          if (fallback.stop) {
            console.error(`[siteSupabase] ${fallback.reason}`);
            throw new SiteSupabaseError(fallback.reason, { code: '23502' });
          }
          if (fallback.skip) {
            const matchedKey = findPayloadColumnKey(workingPayload, notNullCol);
            if (matchedKey) delete workingPayload[matchedKey];
            skippedColumnsSet.add(notNullCol);
            autoFixes.push(`${notNullCol} ignorée (23502)`);
            continue;
          }
          console.warn(
            `[siteSupabase] Colonne NOT NULL « ${notNullCol} » complétée avec une valeur sûre (${JSON.stringify(fallback.value)}).`
          );
          if (!missingSiteColumns.has(notNullCol)) {
            workingPayload[notNullCol] = fallback.value;
            autoFixes.push(`${notNullCol}=défaut`);
            continue;
          }
        }
      }

      // 4) Syntaxe invalide / mauvais type (22P02)
      if (errCode === '22P02' || /invalid input syntax/i.test(errText)) {
        const faultyCol = extractNotNullColumnName(error);
        if (faultyCol && faultyCol.toLowerCase() === 'category_id') {
          const matchedKey = findPayloadColumnKey(workingPayload, 'category_id');
          if (matchedKey) {
            delete workingPayload[matchedKey];
          }
          missingSiteColumns.add('category_id');
          skippedColumnsSet.add('category_id');
          autoFixes.push('category_id retirée (22P02)');
          console.warn('[siteSupabase] Colonne « category_id » retirée/ignorée (22P02) : la boucle auto-adaptative continue.');
          continue;
        }
        if (/uuid/i.test(errText)) {
          let removedAny = false;
          for (const key of Object.keys(workingPayload)) {
            const lower = key.toLowerCase();
            if (isUuidColumn(lower) && !isValidUUID(workingPayload[key])) {
              delete workingPayload[key];
              autoFixes.push(`${key} retiré (UUID invalide)`);
              removedAny = true;
            }
          }
          if (faultyCol) {
            const matchedKey = findPayloadColumnKey(workingPayload, faultyCol);
            if (matchedKey) {
              delete workingPayload[matchedKey];
              autoFixes.push(`${matchedKey} retiré (UUID invalide)`);
              removedAny = true;
            }
          }
          if (!isValidUUID(workingPayload.id) && ('id' in workingPayload || !isValidUUID(normalizedProduct.id))) {
            allowTextId = false;
            delete workingPayload.id;
            const existingUuid = await findExistingSiteProductId(
              resolvedClient,
              {
                ref: productRef,
                slug: productSlug,
                name: productTitle,
                sku: productSku
              },
              { allowTextId: false }
            );
            writeMode = existingUuid
              ? { kind: 'update', column: 'id', value: existingUuid }
              : { kind: 'insert' };
            autoFixes.push('id non-UUID retiré');
            removedAny = true;
          }
          if (removedAny) continue;
        }
        if (/timestamp|date/i.test(errText)) {
          let removedAny = false;
          for (const key of Object.keys(workingPayload)) {
            const lower = key.toLowerCase();
            if (isDateColumn(lower) && !isValidDateValue(workingPayload[key])) {
              delete workingPayload[key];
              autoFixes.push(`${key} retiré (date invalide)`);
              removedAny = true;
            }
          }
          if (faultyCol) {
            const matchedKey = findPayloadColumnKey(workingPayload, faultyCol);
            if (matchedKey && !isValidDateValue(workingPayload[matchedKey])) {
              delete workingPayload[matchedKey];
              autoFixes.push(`${matchedKey} retiré (date invalide)`);
              removedAny = true;
            }
          }
          if (removedAny) continue;
        }
        if (/integer|numeric|double|bigint|real/i.test(errText)) {
          let changed = false;
          if (faultyCol && faultyCol !== 'id') {
            const matchedKey = findPayloadColumnKey(workingPayload, faultyCol);
            if (matchedKey) {
              if (!numericSanitizedColumns.has(matchedKey)) {
                numericSanitizedColumns.add(matchedKey);
                workingPayload[matchedKey] = 0;
              } else {
                delete workingPayload[matchedKey];
              }
              autoFixes.push(`${matchedKey}=0`);
              changed = true;
            }
          }
          if (!changed) {
            for (const key of Object.keys(workingPayload)) {
              const lower = key.toLowerCase();
              const val = workingPayload[key];
              const isBadNum =
                NUMERIC_COLUMNS.has(lower) &&
                (val === '' || typeof val !== 'number' || !Number.isFinite(val));
              if (isBadNum || (NUMERIC_COLUMNS.has(lower) && !numericSanitizedColumns.has(key))) {
                numericSanitizedColumns.add(key);
                workingPayload[key] = 0;
                autoFixes.push(`${key}=0`);
                changed = true;
              }
            }
          }
          if (changed) continue;
        }
        if (/boolean/i.test(errText)) {
          let changed = false;
          const targetCol = faultyCol ? findPayloadColumnKey(workingPayload, faultyCol) : null;
          if (targetCol) {
            if (!booleanSanitizedColumns.has(targetCol)) {
              booleanSanitizedColumns.add(targetCol);
              workingPayload[targetCol] = false;
              autoFixes.push(`${targetCol}=false`);
            } else {
              delete workingPayload[targetCol];
              autoFixes.push(`${targetCol} retiré (booléen)`);
            }
            changed = true;
          } else {
            for (const key of Object.keys(workingPayload)) {
              if (BOOLEAN_COLUMNS.has(key.toLowerCase()) && !booleanSanitizedColumns.has(key)) {
                booleanSanitizedColumns.add(key);
                workingPayload[key] = false;
                autoFixes.push(`${key}=false`);
                changed = true;
              }
            }
          }
          if (changed) continue;
        }
        if (/json/i.test(errText)) {
          const targetCol = faultyCol ? findPayloadColumnKey(workingPayload, faultyCol) : null;
          if (targetCol) {
            if (!jsonSanitizedColumns.has(targetCol)) {
              jsonSanitizedColumns.add(targetCol);
              workingPayload[targetCol] = targetCol.toLowerCase() === 'images' ? [] : {};
              autoFixes.push(`${targetCol}={}`);
            } else {
              workingPayload[targetCol] = null;
              autoFixes.push(`${targetCol}=null`);
            }
            continue;
          }
          let changed = false;
          for (const key of ['specs', 'details', 'metadata', 'images']) {
            if (key in workingPayload && workingPayload[key] !== null && !jsonSanitizedColumns.has(key)) {
              jsonSanitizedColumns.add(key);
              workingPayload[key] = key === 'images' ? [] : {};
              autoFixes.push(`${key} corrigé`);
              changed = true;
            }
          }
          if (changed) continue;
        }
      }

      // 5) Doublon sur slug, id ou sku (23505) -> bascule immédiate sur UPDATE
      if (errCode === '23505' && !duplicateFallbackTried) {
        duplicateFallbackTried = true;
        const conflictCol = extractUniqueConflictColumn(error);
        if (conflictCol === 'slug' && productSlug && !missingSiteColumns.has('slug')) {
          delete workingPayload.id;
          writeMode = { kind: 'update', column: 'slug', value: productSlug };
          autoFixes.push('UPDATE par slug (23505)');
          continue;
        }
        if (conflictCol === 'sku' && productSku && !missingSiteColumns.has('sku')) {
          delete workingPayload.id;
          writeMode = { kind: 'update', column: 'sku', value: productSku };
          autoFixes.push('UPDATE par sku (23505)');
          continue;
        }
        if (conflictCol === 'ref' && productRef && !missingSiteColumns.has('ref')) {
          delete workingPayload.id;
          writeMode = { kind: 'update', column: 'ref', value: productRef };
          autoFixes.push('UPDATE par ref (23505)');
          continue;
        }
        if (conflictCol === 'id' && typeof workingPayload.id === 'string' && workingPayload.id.trim().length > 0) {
          writeMode = { kind: 'update', column: 'id', value: workingPayload.id.trim() };
          autoFixes.push('UPDATE par id (23505)');
          continue;
        }
        const existingResolvedId = await findExistingSiteProductId(
          resolvedClient,
          {
            ref: productRef,
            slug: productSlug,
            name: productTitle,
            sku: productSku
          },
          { allowTextId }
        );
        if (existingResolvedId) {
          delete workingPayload.id;
          writeMode = { kind: 'update', column: 'id', value: existingResolvedId };
          autoFixes.push('UPDATE par id résolu (23505)');
          continue;
        }
        if (productSlug && !missingSiteColumns.has('slug')) {
          delete workingPayload.id;
          writeMode = { kind: 'update', column: 'slug', value: productSlug };
          autoFixes.push('UPDATE par slug (23505)');
          continue;
        }
      }

      // 6) Valeur texte trop longue (22001)
      if (errCode === '22001' && truncationPass < 2) {
        truncationPass += 1;
        const maxLen = truncationPass === 1 ? 100 : 50;
        let truncatedAny = false;
        for (const field of ['slug', 'brand', 'category', 'categoryLabel', 'category_label', 'ref', 'name']) {
          if (typeof workingPayload[field] === 'string' && (workingPayload[field] as string).length > maxLen) {
            workingPayload[field] = truncateTextField(workingPayload[field], maxLen, field === 'slug');
            truncatedAny = true;
          }
        }
        if (truncatedAny) {
          autoFixes.push(`troncature<=${maxLen}`);
          console.warn(`[siteSupabase] Valeur trop longue (22001) : champs texte tronqués à ${maxLen} caractères.`);
          continue;
        }
      }

      // 7) Violation de clé étrangère (23503)
      if (errCode === '23503') {
        const fkCol = extractForeignKeyColumn(error);
        if (fkCol && fkCol !== 'id') {
          const matchedKey = findPayloadColumnKey(workingPayload, fkCol);
          if (matchedKey) {
            if (!fkPatchedColumns.has(matchedKey)) {
              fkPatchedColumns.add(matchedKey);
              workingPayload[matchedKey] = null;
              autoFixes.push(`${matchedKey}=null (23503)`);
            } else {
              delete workingPayload[matchedKey];
              autoFixes.push(`${matchedKey} retiré (23503)`);
            }
            continue;
          }
        }
      }

      // 8) Violation de contrainte CHECK (23514)
      if (errCode === '23514') {
        let adjusted = false;
        for (const key of ['price', 'old_price', 'promo_price', 'stock']) {
          if (key in workingPayload && typeof workingPayload[key] === 'number' && (workingPayload[key] as number) < 0) {
            workingPayload[key] = 0;
            autoFixes.push(`${key}>=0 (23514)`);
            adjusted = true;
          }
        }
        if (!adjusted) {
          const checkCol = extractCheckConstraintColumn(error, workingPayload);
          if (checkCol && checkCol !== 'id' && checkCol !== 'name' && !checkPatchedColumns.has(checkCol)) {
            checkPatchedColumns.add(checkCol);
            delete workingPayload[checkCol];
            autoFixes.push(`${checkCol} retiré (23514)`);
            adjusted = true;
          }
        }
        if (adjusted) continue;
      }

      break;
    }

    throw formatSiteSupabaseError(
      'Erreur enregistrement produit sur le site officiel (siteSupabase)',
      lastError,
      { operation: 'upsert' }
    );
  } catch (err) {
    if (err instanceof SiteSupabaseError) {
      throw err;
    }
    throw formatSiteSupabaseError(
      'Erreur réseau lors de l’enregistrement produit sur siteSupabase',
      err,
      { operation: 'upsert' }
    );
  }
}

export const saveProductToSiteSupabase = syncProductToSiteSupabase;

export async function deleteProductFromSiteSupabase(
  productId: string,
  client: SupabaseClient | null = siteSupabase,
  hint?: SiteProductLookupHint
): Promise<void> {
  const resolvedClient = assertSiteClient(client);
  try {
    let targetId: string | null = isValidUUID(productId) ? productId.trim() : null;
    if (!targetId) {
      targetId = await findExistingSiteProductId(
        resolvedClient,
        {
          id: productId,
          websiteId: hint?.websiteId,
          ref: hint?.ref,
          slug: hint?.slug,
          name: hint?.name,
          sku: hint?.sku
        },
        { allowTextId: true }
      );
    }

    if (!targetId) {
      console.warn(
        `[siteSupabase] Suppression ignorée : aucun produit correspondant trouvé pour « ${productId} »${hint?.slug ? ` (slug: ${hint.slug})` : ''}.`
      );
      return;
    }

    const { error } = await resolvedClient.from('products').delete().eq('id', targetId);
    if (error) {
      const errObj = error as { code?: unknown; message?: unknown };
      if (errObj.code === '22P02' && !isValidUUID(targetId)) {
        console.warn(
          `[siteSupabase] Suppression ignorée (id texte non compatible UUID) pour « ${targetId} ».`
        );
        return;
      }
      throw formatSiteSupabaseError(
        'Erreur suppression produit sur le site officiel (siteSupabase)',
        error,
        { operation: 'delete' }
      );
    }
  } catch (err) {
    if (err instanceof SiteSupabaseError) {
      throw err;
    }
    throw formatSiteSupabaseError(
      'Erreur réseau lors de la suppression produit sur siteSupabase',
      err,
      { operation: 'delete' }
    );
  }
}

export function mergeAdminCatalogProducts(
  mobileProducts: Product[],
  websiteProducts: Product[],
  siteConfigured: boolean
): Product[] {
  return mergeAdminEntitiesByDestination(
    Array.isArray(mobileProducts) ? mobileProducts : [],
    Array.isArray(websiteProducts) ? websiteProducts : [],
    siteConfigured
  );
}

/* ============================================================================
 * 2. BOUTIQUES (table: boutiques)
 * ============================================================================ */

export function toSiteSupabaseBoutiquePayload(boutique: MarketplaceBoutique): Record<string, unknown> {
  return {
    id: boutique.id,
    name: boutique.name,
    category: boutique.category,
    categoryLabel: boutique.categoryLabel,
    location: boutique.location || 'Ouagadougou',
    country: boutique.country || '',
    countryCode: boutique.countryCode || '',
    flag: boutique.flag || '',
    activities: boutique.activities || '',
    tabId: boutique.tabId,
    status: boutique.status === 'Inactif' ? 'Inactif' : 'Actif',
    logoUrl: boutique.logoUrl || null,
    phone: boutique.phone || null,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseBoutiqueRow(raw: unknown): MarketplaceBoutique | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const name = typeof source.name === 'string' ? source.name.trim() : '';
  if (!id || !name) return null;

  const rawCategory = source.category;
  const category: MarketplaceBoutique['category'] =
    rawCategory === 'electronique' || rawCategory === 'electrotechnique' || rawCategory === 'informatique'
      ? rawCategory
      : 'electronique';

  const categoryLabel: MarketplaceBoutique['categoryLabel'] =
    category === 'electrotechnique'
      ? 'Électrotechnique'
      : category === 'informatique'
      ? 'Informatique'
      : 'Électronique';

  const tabId: MarketplaceBoutique['tabId'] =
    category === 'electrotechnique'
      ? 'boutique_electrotechnique'
      : category === 'informatique'
      ? 'boutique_informatique'
      : 'boutique_electronique';

  const logoRaw = source.logoUrl ?? source.logo_url;
  return {
    id,
    name,
    category,
    categoryLabel:
      typeof (source.categoryLabel ?? source.category_label) === 'string' &&
      String(source.categoryLabel ?? source.category_label).trim()
        ? (String(source.categoryLabel ?? source.category_label).trim() as MarketplaceBoutique['categoryLabel'])
        : categoryLabel,
    location: typeof source.location === 'string' && source.location.trim() ? source.location.trim() : 'Ouagadougou',
    country: typeof source.country === 'string' ? source.country : '',
    countryCode: typeof (source.countryCode ?? source.country_code) === 'string'
      ? String(source.countryCode ?? source.country_code)
      : '',
    flag: typeof source.flag === 'string' ? source.flag : '',
    activities: typeof source.activities === 'string' ? source.activities : '',
    tabId:
      typeof (source.tabId ?? source.tab_id) === 'string' &&
      ['boutique_electronique', 'boutique_electrotechnique', 'boutique_informatique'].includes(
        String(source.tabId ?? source.tab_id)
      )
        ? (String(source.tabId ?? source.tab_id) as MarketplaceBoutique['tabId'])
        : tabId,
    status: source.status === 'Inactif' ? 'Inactif' : 'Actif',
    ...(typeof logoRaw === 'string' && logoRaw.trim() ? { logoUrl: logoRaw.trim() } : {}),
    ...(typeof source.phone === 'string' && source.phone.trim() ? { phone: source.phone.trim() } : {}),
    publishedOnWebsite: true
  };
}

export async function fetchBoutiquesFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<MarketplaceBoutique[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('boutiques').select('*');
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture boutiques sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return data
      .map(normalizeSiteSupabaseBoutiqueRow)
      .filter((item): item is MarketplaceBoutique => Boolean(item));
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture boutiques sur siteSupabase', err);
  }
}

export async function saveBoutiqueToSiteSupabase(
  boutique: MarketplaceBoutique,
  client: SupabaseClient | null = siteSupabase
): Promise<MarketplaceBoutique> {
  const resolvedClient = assertSiteClient(client);
  const payload = cleanPayloadForSite(toSiteSupabaseBoutiquePayload(boutique));
  try {
    const { data, error } = await resolvedClient
      .from('boutiques')
      .upsert(cleanPayloadForSite(payload), { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error) {
      throw formatSiteSupabaseError('Erreur enregistrement boutique sur le site officiel (siteSupabase)', error);
    }

    const normalized = normalizeSiteSupabaseBoutiqueRow(data ?? payload);
    return {
      ...(normalized ?? boutique),
      publishedOnWebsite: true
    };
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lors de l’enregistrement boutique sur siteSupabase', err);
  }
}

export async function deleteBoutiqueFromSiteSupabase(
  boutiqueId: string,
  client: SupabaseClient | null = siteSupabase
): Promise<void> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { error } = await resolvedClient.from('boutiques').delete().eq('id', boutiqueId);
    if (error) {
      throw formatSiteSupabaseError('Erreur suppression boutique sur le site officiel (siteSupabase)', error);
    }
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lors de la suppression boutique sur siteSupabase', err);
  }
}

/* ============================================================================
 * 3. ESPACE ACADÉMIQUE — FORMATIONS (table: courses)
 * ============================================================================ */

export function toSiteSupabaseCoursePayload(course: Course): Record<string, unknown> {
  const isDraft = course.status === 'draft';
  return {
    id: course.id,
    title: course.title,
    category: course.category || '',
    domain: course.domain,
    level: course.level ?? null,
    duration: course.duration ?? null,
    coursesCount: course.coursesCount ?? course.modulesCount ?? null,
    modulesCount: course.modulesCount ?? course.coursesCount ?? null,
    rating: course.rating ?? null,
    price: typeof course.price === 'number' ? course.price : 0,
    isFree: Boolean(course.isFree || course.price === 0),
    badge: course.badge ?? null,
    description: course.description || '',
    instructor: course.instructor ?? null,
    imageUrl: course.imageUrl ?? null,
    videoUrl: course.videoUrl ?? course.promoVideoUrl ?? null,
    accessUrl: course.accessUrl ?? null,
    hasAccessUrl: Boolean(course.accessUrl || course.hasAccessUrl),
    pdfUrl: course.pdfUrl ?? null,
    pdfTitle: course.pdfTitle ?? null,
    syllabus: Array.isArray(course.syllabus) ? course.syllabus : [],
    status: course.status || 'published',
    isPublished: !isDraft && course.isPublished !== false,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseCourseRow(raw: unknown): Course | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const title = typeof source.title === 'string' ? source.title.trim() : '';
  if (!id || !title) return null;

  const rawDomain = source.domain;
  const domain: Course['domain'] =
    rawDomain === 'informatique' || rawDomain === 'electrotechnique' || rawDomain === 'electronique'
      ? rawDomain
      : 'informatique';

  const price =
    typeof source.price === 'number' && Number.isFinite(source.price)
      ? source.price
      : Number.isFinite(Number(source.price))
      ? Number(source.price)
      : 0;
  const isFree = Boolean((source.isFree ?? source.is_free) || price === 0);
  const rawCount = source.coursesCount ?? source.courses_count ?? source.modulesCount ?? source.modules_count;
  const coursesCount =
    rawCount !== null && rawCount !== undefined && Number.isFinite(Number(rawCount)) && Number(rawCount) >= 1
      ? Math.floor(Number(rawCount))
      : undefined;

  const rawStatus = source.status;
  const status: Course['status'] =
    rawStatus === 'draft' || rawStatus === 'published' || rawStatus === 'suspended' || rawStatus === 'archived'
      ? rawStatus
      : 'published';

  const accessUrlRaw = source.accessUrl ?? source.access_url;
  const imageUrlRaw = source.imageUrl ?? source.image_url;
  const videoUrlRaw = source.videoUrl ?? source.video_url;
  const pdfUrlRaw = source.pdfUrl ?? source.pdf_url;
  const pdfTitleRaw = source.pdfTitle ?? source.pdf_title;
  const syllabus = Array.isArray(source.syllabus) ? (source.syllabus as CourseModule[]) : [];

  return {
    id,
    title,
    category: typeof source.category === 'string' ? source.category : '',
    domain,
    ...(typeof source.level === 'string' && source.level.trim() ? { level: source.level.trim() } : {}),
    ...(typeof source.duration === 'string' && source.duration.trim() ? { duration: source.duration.trim() } : {}),
    ...(coursesCount !== undefined ? { coursesCount, modulesCount: coursesCount } : {}),
    price,
    isFree,
    ...(typeof source.description === 'string' ? { description: source.description } : {}),
    ...(typeof imageUrlRaw === 'string' && imageUrlRaw.trim() ? { imageUrl: imageUrlRaw.trim() } : {}),
    ...(typeof videoUrlRaw === 'string' && videoUrlRaw.trim() ? { videoUrl: videoUrlRaw.trim() } : {}),
    ...(typeof accessUrlRaw === 'string' && accessUrlRaw.trim() ? { accessUrl: accessUrlRaw.trim() } : {}),
    hasAccessUrl: Boolean((source.hasAccessUrl ?? source.has_access_url) || (typeof accessUrlRaw === 'string' && accessUrlRaw.trim())),
    ...(typeof pdfUrlRaw === 'string' && pdfUrlRaw.trim() ? { pdfUrl: pdfUrlRaw.trim() } : {}),
    ...(typeof pdfTitleRaw === 'string' && pdfTitleRaw.trim() ? { pdfTitle: pdfTitleRaw.trim() } : {}),
    syllabus,
    status,
    isPublished: status === 'published' && (source.isPublished ?? source.is_published) !== false,
    publishedOnWebsite: true
  };
}

export async function fetchCoursesFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<Course[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('courses').select('*');
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture formations sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return data
      .map(normalizeSiteSupabaseCourseRow)
      .filter((item): item is Course => Boolean(item));
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture formations sur siteSupabase', err);
  }
}

export async function saveCourseToSiteSupabase(
  course: Course,
  client: SupabaseClient | null = siteSupabase
): Promise<Course> {
  const resolvedClient = assertSiteClient(client);
  const payload = cleanPayloadForSite(toSiteSupabaseCoursePayload(course));
  try {
    const { data, error } = await resolvedClient
      .from('courses')
      .upsert(cleanPayloadForSite(payload), { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error) {
      throw formatSiteSupabaseError('Erreur enregistrement formation sur le site officiel (siteSupabase)', error);
    }

    const normalized = normalizeSiteSupabaseCourseRow(data ?? payload);
    return {
      ...(normalized ?? course),
      publishedOnWebsite: true
    };
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lors de l’enregistrement formation sur siteSupabase', err);
  }
}

export async function deleteCourseFromSiteSupabase(
  courseId: string,
  client: SupabaseClient | null = siteSupabase
): Promise<void> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { error } = await resolvedClient.from('courses').delete().eq('id', courseId);
    if (error) {
      throw formatSiteSupabaseError('Erreur suppression formation sur le site officiel (siteSupabase)', error);
    }
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lors de la suppression formation sur siteSupabase', err);
  }
}

/* ============================================================================
 * 4. ESPACE INVESTISSEMENT — OPÉRATIONS / PROJETS (table: investment_operations)
 * ============================================================================ */

export function toSiteSupabaseOperationPayload(project: InvestmentProject): Record<string, unknown> {
  return {
    id: project.id,
    ref: project.ref,
    title: project.title,
    category: project.category,
    sector: project.sector || project.category,
    categoryStyle: project.categoryStyle,
    yield: project.yield,
    yieldType: project.yieldType,
    description: project.description,
    objective: project.objective ?? null,
    conditions: project.conditions ?? null,
    duration: project.duration,
    risk: project.risk,
    riskColor: project.riskColor,
    targetAmount: project.targetAmount,
    collectedAmount: project.collectedAmount,
    percent: project.percent,
    distribution: project.distribution,
    investorsCount: project.investorsCount,
    privilege: project.privilege ?? null,
    isPublished: project.isPublished !== false,
    cycleNumber: project.cycleNumber ?? 1,
    status: project.status || (project.isPublished !== false ? 'published' : 'draft'),
    offerStatus: project.offerStatus || (project.isPublished !== false ? 'Ouvert' : 'Brouillon'),
    sharePrice: project.sharePrice ?? project.offers?.[0]?.sharePrice ?? 0,
    availableShares: project.availableShares ?? 0,
    subscribedShares: project.subscribedShares ?? 0,
    openDate: project.openDate ?? null,
    closeDate: project.closeDate ?? null,
    contractClauseText: project.contractClauseText ?? null,
    contractClausePdfUrl: project.contractClausePdfUrl ?? null,
    contractClausePdfName: project.contractClausePdfName ?? null,
    contractClauseUpdatedAt: project.contractClauseUpdatedAt ?? null,
    clauseDigest: project.clauseDigest ?? null,
    offers: Array.isArray(project.offers) ? project.offers : [],
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseOperationRow(raw: unknown): InvestmentProject | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const title = typeof source.title === 'string' ? source.title.trim() : '';
  if (!id || !title) return null;

  const category =
    typeof source.category === 'string' && source.category.trim() ? source.category.trim() : 'Électronique';
  const rawStyle = source.categoryStyle ?? source.category_style;
  const categoryStyle: InvestmentProject['categoryStyle'] =
    rawStyle === 'gold' || rawStyle === 'cyan' || rawStyle === 'neutral'
      ? rawStyle
      : category === 'Électronique'
      ? 'gold'
      : category === 'Électrotechnique'
      ? 'cyan'
      : 'neutral';

  const offerStatusRaw = source.offerStatus ?? source.offer_status;
  const offerStatus: InvestmentProject['offerStatus'] =
    offerStatusRaw === 'Brouillon' ||
    offerStatusRaw === 'Ouvert' ||
    offerStatusRaw === 'Suspendu' ||
    offerStatusRaw === 'Fermé'
      ? offerStatusRaw
      : (source.isPublished ?? source.is_published) === false
      ? 'Brouillon'
      : 'Ouvert';

  const rawStatus = source.status;
  const status: InvestmentProject['status'] =
    rawStatus === 'draft' || rawStatus === 'published' || rawStatus === 'completed'
      ? rawStatus
      : offerStatus === 'Brouillon'
      ? 'draft'
      : 'published';

  const targetAmount = Number(source.targetAmount ?? source.target_amount ?? 0) || 0;
  const collectedAmount = Number(source.collectedAmount ?? source.collected_amount ?? 0) || 0;
  const percent =
    typeof source.percent === 'number' && Number.isFinite(source.percent)
      ? source.percent
      : targetAmount > 0
      ? Math.min(100, Math.round((collectedAmount / targetAmount) * 100))
      : 0;

  return {
    id,
    ref: typeof source.ref === 'string' && source.ref.trim() ? source.ref.trim() : `OP-${id.slice(-4)}`,
    title,
    category,
    ...(typeof source.sector === 'string' &&
    ['Électronique', 'Électrotechnique', 'Informatique'].includes(source.sector)
      ? { sector: source.sector as InvestmentProject['sector'] }
      : {}),
    categoryStyle,
    yield: typeof source.yield === 'string' && source.yield.trim() ? source.yield.trim() : '15% à 18%',
    yieldType:
      typeof (source.yieldType ?? source.yield_type) === 'string'
        ? String(source.yieldType ?? source.yield_type)
        : 'Dividendes directs',
    description: typeof source.description === 'string' ? source.description : '',
    ...(typeof source.objective === 'string' ? { objective: source.objective } : {}),
    ...(typeof source.conditions === 'string' ? { conditions: source.conditions } : {}),
    duration: typeof source.duration === 'string' && source.duration.trim() ? source.duration.trim() : '12 Mois',
    risk: typeof source.risk === 'string' && source.risk.trim() ? source.risk.trim() : 'Faible',
    riskColor:
      typeof (source.riskColor ?? source.risk_color) === 'string'
        ? String(source.riskColor ?? source.risk_color)
        : 'emerald',
    targetAmount,
    collectedAmount,
    percent,
    distribution:
      typeof source.distribution === 'string' && source.distribution.trim()
        ? source.distribution.trim()
        : 'Trimestrielle',
    investorsCount: Number(source.investorsCount ?? source.investors_count ?? 0) || 0,
    isPublished: offerStatus !== 'Brouillon' && (source.isPublished ?? source.is_published) !== false,
    status,
    offerStatus,
    sharePrice: Number(source.sharePrice ?? source.share_price ?? 0) || 0,
    availableShares: Number(source.availableShares ?? source.available_shares ?? 0) || 0,
    subscribedShares: Number(source.subscribedShares ?? source.subscribed_shares ?? 0) || 0,
    ...(typeof (source.openDate ?? source.open_date) === 'string'
      ? { openDate: String(source.openDate ?? source.open_date) }
      : {}),
    ...(typeof (source.contractClauseText ?? source.contract_clause_text) === 'string'
      ? { contractClauseText: String(source.contractClauseText ?? source.contract_clause_text) }
      : {}),
    ...(typeof (source.contractClausePdfUrl ?? source.contract_clause_pdf_url) === 'string'
      ? { contractClausePdfUrl: String(source.contractClausePdfUrl ?? source.contract_clause_pdf_url) }
      : {}),
    ...(typeof (source.contractClausePdfName ?? source.contract_clause_pdf_name) === 'string'
      ? { contractClausePdfName: String(source.contractClausePdfName ?? source.contract_clause_pdf_name) }
      : {}),
    ...(typeof (source.contractClauseUpdatedAt ?? source.contract_clause_updated_at) === 'string'
      ? { contractClauseUpdatedAt: String(source.contractClauseUpdatedAt ?? source.contract_clause_updated_at) }
      : {}),
    offers: Array.isArray(source.offers) ? (source.offers as InvestmentOffer[]) : [],
    publishedOnWebsite: true
  };
}

export async function fetchOperationsFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<InvestmentProject[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('investment_operations').select('*');
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture opérations d’investissement sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return data
      .map(normalizeSiteSupabaseOperationRow)
      .filter((item): item is InvestmentProject => Boolean(item));
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture opérations sur siteSupabase', err);
  }
}

export async function saveOperationToSiteSupabase(
  project: InvestmentProject,
  client: SupabaseClient | null = siteSupabase
): Promise<InvestmentProject> {
  const resolvedClient = assertSiteClient(client);
  const payload = cleanPayloadForSite(toSiteSupabaseOperationPayload(project));
  try {
    const { data, error } = await resolvedClient
      .from('investment_operations')
      .upsert(cleanPayloadForSite(payload), { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error) {
      throw formatSiteSupabaseError(
        'Erreur enregistrement opération d’investissement sur le site officiel (siteSupabase)',
        error
      );
    }

    const normalized = normalizeSiteSupabaseOperationRow(data ?? payload);
    return {
      ...(normalized ?? project),
      publishedOnWebsite: true
    };
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(
      'Erreur réseau lors de l’enregistrement de l’opération sur siteSupabase',
      err
    );
  }
}

export async function deleteOperationFromSiteSupabase(
  projectId: string,
  client: SupabaseClient | null = siteSupabase
): Promise<void> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { error } = await resolvedClient
      .from('investment_operations')
      .delete()
      .eq('id', projectId);
    if (error) {
      throw formatSiteSupabaseError(
        'Erreur suppression opération d’investissement sur le site officiel (siteSupabase)',
        error
      );
    }
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(
      'Erreur réseau lors de la suppression de l’opération sur siteSupabase',
      err
    );
  }
}

/* ============================================================================
 * 5. ESPACE INVESTISSEMENT — ACTIVITÉS & DOCUMENTS
 * ============================================================================ */

export function toSiteSupabaseActivityPayload(activity: InvestorActivity): Record<string, unknown> {
  return {
    id: activity.id,
    title: activity.title,
    description: activity.description ?? activity.desc ?? '',
    sector: activity.sector ?? null,
    badge: activity.badge ?? null,
    imageUrl: activity.imageUrl ?? activity.photoUrl ?? null,
    date: activity.date ?? null,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseActivityRow(raw: unknown): InvestorActivity | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const title = typeof source.title === 'string' ? source.title.trim() : '';
  if (!id || !title) return null;

  const imageUrlRaw = source.imageUrl ?? source.image_url ?? source.photoUrl ?? source.photo_url;
  return {
    id,
    title,
    description: typeof (source.description ?? source.desc) === 'string'
      ? String(source.description ?? source.desc)
      : '',
    ...(typeof source.sector === 'string' && source.sector.trim() ? { sector: source.sector.trim() } : {}),
    ...(typeof source.badge === 'string' && source.badge.trim() ? { badge: source.badge.trim() } : {}),
    ...(typeof imageUrlRaw === 'string' && imageUrlRaw.trim() ? { imageUrl: imageUrlRaw.trim() } : {}),
    ...(typeof source.date === 'string' && source.date.trim() ? { date: source.date.trim() } : {}),
    publishedOnWebsite: true
  };
}

export async function fetchActivitiesFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<InvestorActivity[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('investor_activities').select('*');
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture activités investisseurs sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return data
      .map(normalizeSiteSupabaseActivityRow)
      .filter((item): item is InvestorActivity => Boolean(item));
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture activités investisseurs sur siteSupabase', err);
  }
}

export async function saveActivityToSiteSupabase(
  activity: InvestorActivity,
  client: SupabaseClient | null = siteSupabase
): Promise<InvestorActivity> {
  const resolvedClient = assertSiteClient(client);
  const payload = cleanPayloadForSite(toSiteSupabaseActivityPayload(activity));
  try {
    const { data, error } = await resolvedClient
      .from('investor_activities')
      .upsert(cleanPayloadForSite(payload), { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error) {
      throw formatSiteSupabaseError(
        'Erreur enregistrement activité investisseur sur le site officiel (siteSupabase)',
        error
      );
    }

    const normalized = normalizeSiteSupabaseActivityRow(data ?? payload);
    return {
      ...(normalized ?? activity),
      publishedOnWebsite: true
    };
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(
      'Erreur réseau lors de l’enregistrement activité investisseur sur siteSupabase',
      err
    );
  }
}

export async function deleteActivityFromSiteSupabase(
  activityId: string,
  client: SupabaseClient | null = siteSupabase
): Promise<void> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { error } = await resolvedClient
      .from('investor_activities')
      .delete()
      .eq('id', activityId);
    if (error) {
      throw formatSiteSupabaseError(
        'Erreur suppression activité investisseur sur le site officiel (siteSupabase)',
        error
      );
    }
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(
      'Erreur réseau lors de la suppression activité investisseur sur siteSupabase',
      err
    );
  }
}

export function toSiteSupabaseDocumentPayload(doc: InvestorDocument): Record<string, unknown> {
  return {
    id: doc.id,
    title: doc.title,
    description: doc.description ?? doc.desc ?? null,
    format: doc.format ?? 'PDF',
    size: doc.size ?? null,
    url: doc.url ?? doc.fileUrl ?? null,
    date: doc.date ?? null,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseDocumentRow(raw: unknown): InvestorDocument | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const title = typeof source.title === 'string' ? source.title.trim() : '';
  if (!id || !title) return null;

  const urlRaw = source.url ?? source.fileUrl ?? source.file_url;
  return {
    id,
    title,
    ...(typeof (source.description ?? source.desc) === 'string'
      ? { description: String(source.description ?? source.desc) }
      : {}),
    ...(typeof source.format === 'string' && source.format.trim() ? { format: source.format.trim() } : {}),
    ...(typeof source.size === 'string' && source.size.trim() ? { size: source.size.trim() } : {}),
    ...(typeof urlRaw === 'string' && urlRaw.trim() ? { url: urlRaw.trim() } : {}),
    ...(typeof source.date === 'string' && source.date.trim() ? { date: source.date.trim() } : {}),
    publishedOnWebsite: true
  };
}

export async function fetchDocumentsFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<InvestorDocument[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('investor_documents').select('*');
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture documents investisseurs sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return data
      .map(normalizeSiteSupabaseDocumentRow)
      .filter((item): item is InvestorDocument => Boolean(item));
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture documents investisseurs sur siteSupabase', err);
  }
}

export async function saveDocumentToSiteSupabase(
  doc: InvestorDocument,
  client: SupabaseClient | null = siteSupabase
): Promise<InvestorDocument> {
  const resolvedClient = assertSiteClient(client);
  const payload = cleanPayloadForSite(toSiteSupabaseDocumentPayload(doc));
  try {
    const { data, error } = await resolvedClient
      .from('investor_documents')
      .upsert(cleanPayloadForSite(payload), { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error) {
      throw formatSiteSupabaseError(
        'Erreur enregistrement document investisseur sur le site officiel (siteSupabase)',
        error
      );
    }

    const normalized = normalizeSiteSupabaseDocumentRow(data ?? payload);
    return {
      ...(normalized ?? doc),
      publishedOnWebsite: true
    };
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(
      'Erreur réseau lors de l’enregistrement document investisseur sur siteSupabase',
      err
    );
  }
}

export async function deleteDocumentFromSiteSupabase(
  docId: string,
  client: SupabaseClient | null = siteSupabase
): Promise<void> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { error } = await resolvedClient
      .from('investor_documents')
      .delete()
      .eq('id', docId);
    if (error) {
      throw formatSiteSupabaseError(
        'Erreur suppression document investisseur sur le site officiel (siteSupabase)',
        error
      );
    }
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(
      'Erreur réseau lors de la suppression document investisseur sur siteSupabase',
      err
    );
  }
}
