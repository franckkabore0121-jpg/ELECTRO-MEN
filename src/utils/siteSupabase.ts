import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_ACADEMY_CONFIG,
  DEFAULT_ACADEMY_DOMAINS,
  type AcademyConfig,
  type AcademyDomainConfig,
  type Course,
  type CourseModule,
  type InvestmentOffer,
  type InvestmentProject,
  type InvestorActivity,
  type InvestorDocument,
  type MarketplaceBoutique,
  type Product,
  type ProductStockStatus
} from '../data/mockData.ts';
import { normalizeClientProduct } from './productFormat.ts';
import {
  ACADEMY_SETTINGS_ROW_ID,
  areEquivalentHeroImageUrls
} from './academyPersistence.ts';
import {
  clearMissingColumnsCache,
  executeNormalizedSiteUpsert,
  isUuidString,
  mergeRowWithMetadataPayload,
  type SiteSchemaColumnError
} from './sitePayloadNormalizer.ts';

export type { SiteSchemaColumnError };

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

function createSiteSupabaseFetch(apiKey: string): typeof fetch {
  const opaque = isOpaqueSupabaseApiKey(apiKey);
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    if (opaque) {
      if (!headers.has('apikey')) {
        headers.set('apikey', apiKey);
      }
      const authHeader = headers.get('authorization');
      if (authHeader && authHeader.trim() === `Bearer ${apiKey}`) {
        headers.delete('authorization');
      }
    }
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const isRestApi = urlStr.includes('/rest/v1/');
    return fetch(input, {
      ...init,
      headers,
      ...(isRestApi ? { cache: 'no-store' } : {})
    });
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
    global: { fetch: customFetch }
  });
}

const siteSupabaseUrl =
  import.meta.env?.VITE_SITE_SUPABASE_URL || import.meta.env?.VITE_SUPABASE_URL;
const siteSupabaseAnonKey =
  import.meta.env?.VITE_SITE_SUPABASE_ANON_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY;

export const siteSupabase: SupabaseClient | null = createSiteSupabaseClient(
  siteSupabaseUrl,
  siteSupabaseAnonKey
);

export function isSiteSupabaseConfigured(client: SupabaseClient | null = siteSupabase): boolean {
  return client !== null;
}

const SITE_SYNCED_PRODUCTS_STORAGE_KEY = 'electromen_site_synced_products_v1';
const SITE_PRODUCT_EXISTS_CACHE_TTL_MS = 60_000;
const siteProductExistenceCache = new Map<string, { exists: boolean; expiresAt: number }>();

function buildLocalSyncKeys(input: { id?: string; ref?: string; sku?: string }): string[] {
  const keys = new Set<string>();
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (id) keys.add(`id:${id}`);

  const ref = typeof input.ref === 'string' ? input.ref.trim().toUpperCase() : '';
  if (ref) keys.add(`ref:${ref}`);

  const skuRaw =
    typeof input.sku === 'string' && input.sku.trim()
      ? input.sku
      : typeof input.ref === 'string' && input.ref.trim()
      ? input.ref
      : '';
  if (skuRaw) {
    const normSku = skuRaw.trim().replace(/\s+/g, '-').toUpperCase();
    if (normSku && normSku !== 'SKU-ND') {
      keys.add(`sku:${normSku}`);
    }
  }
  return Array.from(keys);
}

function readLocalSyncedProductsMap(): Record<string, true> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(SITE_SYNCED_PRODUCTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, true>;
  } catch {
    return {};
  }
}

function writeLocalSyncedProductsMap(map: Record<string, true>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SITE_SYNCED_PRODUCTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function markSiteProductSyncedLocally(
  input: { id?: string; ref?: string; sku?: string },
  synced = true
): void {
  const keys = buildLocalSyncKeys(input);
  if (keys.length === 0) return;

  const map = readLocalSyncedProductsMap();
  for (const key of keys) {
    if (synced) {
      map[key] = true;
    } else {
      delete map[key];
    }
  }
  writeLocalSyncedProductsMap(map);

  const skuRaw =
    typeof input.sku === 'string' && input.sku.trim()
      ? input.sku
      : typeof input.ref === 'string' && input.ref.trim()
      ? input.ref
      : '';
  if (skuRaw) {
    const normSku = skuRaw.trim().replace(/\s+/g, '-').toUpperCase();
    if (normSku && normSku !== 'SKU-ND') {
      if (synced) {
        siteProductExistenceCache.set(normSku, {
          exists: true,
          expiresAt: Date.now() + SITE_PRODUCT_EXISTS_CACHE_TTL_MS
        });
      } else {
        siteProductExistenceCache.delete(normSku);
      }
    }
  }
}

export function isSiteProductSyncedLocally(
  input?: { id?: string; ref?: string; sku?: string } | null
): boolean {
  if (!input) return false;
  const keys = buildLocalSyncKeys(input);
  if (keys.length === 0) return false;
  const map = readLocalSyncedProductsMap();
  return keys.some((key) => map[key] === true);
}

export function clearSiteProductExistenceCache(): void {
  siteProductExistenceCache.clear();
}

export function clearLocalSiteSyncedProducts(): void {
  siteProductExistenceCache.clear();
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(SITE_SYNCED_PRODUCTS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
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
    } else if (code === 'PGRST205') {
      formatted += " — Table absente du cache schéma PostgREST sur siteSupabase.";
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
  'sku',
  'name',
  'brand',
  'price_fcfa',
  'stock',
  'short_description',
  'image_url',
  'specs',
  'is_active',
  'category'
] as const;

export type SiteSupabaseProductColumn = (typeof SITE_SUPABASE_PRODUCT_ALLOWLIST)[number];

const SITE_SUPABASE_PRODUCT_ALLOWLIST_SET = new Set<string>(SITE_SUPABASE_PRODUCT_ALLOWLIST);
const missingSiteColumns = new Set<string>();
const MAX_SITE_PRODUCT_SYNC_ATTEMPTS = 25;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUUID(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export const cleanPayloadForSite = (raw: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === '') continue; // AUCUNE chaîne vide "" ne doit jamais partir vers siteSupabase
    const lower = k.toLowerCase();
    if (
      (lower === 'id' || k.endsWith('_id') || lower.includes('uuid')) &&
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

export function normalizeSiteProductSku(raw: unknown): string {
  const cleaned = typeof raw === 'string'
    ? raw.trim().replace(/\s+/g, '-').toUpperCase()
    : raw !== null && raw !== undefined
    ? String(raw).trim().replace(/\s+/g, '-').toUpperCase()
    : '';
  return cleaned || 'SKU-ND';
}

function matchExplicitDomain(candidate: unknown): Product['domain'] | null {
  if (typeof candidate !== 'string') return null;
  const normalized = candidate
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!normalized) return null;
  if (normalized === 'informatique' || normalized === 'info' || normalized.startsWith('informat')) {
    return 'informatique';
  }
  if (normalized === 'electrotechnique' || normalized === 'electrotech' || normalized.startsWith('electrotech')) {
    return 'electrotechnique';
  }
  if (normalized === 'electronique' || normalized === 'electro' || normalized.startsWith('electron')) {
    return 'electronique';
  }
  return null;
}

function matchKeywordDomain(candidate: unknown): Product['domain'] | null {
  if (typeof candidate !== 'string') return null;
  const normalized = candidate
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!normalized) return null;
  if (normalized.includes('ordinateur') || normalized.includes('reseau')) {
    return 'informatique';
  }
  if (normalized.includes('puissance') || normalized.includes('onduleur') || normalized.includes('energie')) {
    return 'electrotechnique';
  }
  if (normalized.includes('composant')) {
    return 'electronique';
  }
  return null;
}

export function normalizeSiteProductCategory(
  rawCategory: unknown,
  rawDomain?: unknown
): Product['domain'] {
  return (
    matchExplicitDomain(rawCategory) ??
    matchExplicitDomain(rawDomain) ??
    matchKeywordDomain(rawCategory) ??
    matchKeywordDomain(rawDomain) ??
    'electronique'
  );
}

function resolveSiteProductDomainCategory(product: Product): Product['domain'] {
  return normalizeSiteProductCategory(product.category, product.domain);
}

function resolveProductSku(product: Product): string {
  const extra = product as unknown as Record<string, unknown>;
  const rawSku =
    typeof extra?.sku === 'string' && extra.sku.trim()
      ? extra.sku
      : product.ref || product.id || '';
  return normalizeSiteProductSku(rawSku);
}

function enforceStrictSiteProductPayload(
  raw: Record<string, unknown>
): Partial<Record<SiteSupabaseProductColumn, unknown>> {
  const strict: Partial<Record<SiteSupabaseProductColumn, unknown>> = {};
  for (const key of SITE_SUPABASE_PRODUCT_ALLOWLIST) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const value = raw[key];
    if (value === undefined) continue;

    if (key === 'sku') {
      strict.sku = normalizeSiteProductSku(value);
      continue;
    }
    if (key === 'name') {
      strict.name = typeof value === 'string' && value.trim() ? value.trim() : 'Produit';
      continue;
    }
    if (key === 'brand') {
      strict.brand = typeof value === 'string' && value.trim() ? value.trim() : 'ELECTRO-MEN';
      continue;
    }
    if (key === 'short_description') {
      strict.short_description =
        typeof value === 'string' && value.trim() ? value.trim() : 'Produit ELECTRO-MEN';
      continue;
    }
    if (key === 'image_url') {
      // image_url est NOT NULL sur ELECTROMEN-F : chaîne vide "" si absente, JAMAIS null
      strict.image_url = typeof value === 'string' ? value.trim() : '';
      continue;
    }
    if (key === 'price_fcfa') {
      strict.price_fcfa = Math.max(0, parseStrictNumber(value));
      continue;
    }
    if (key === 'stock') {
      strict.stock = Math.max(0, Math.trunc(parseStrictNumber(value)));
      continue;
    }
    if (key === 'specs') {
      strict.specs = value !== null && isValidJsonValue(value) ? value : [];
      continue;
    }
    if (key === 'is_active') {
      strict.is_active = Boolean(value);
      continue;
    }
    if (key === 'category') {
      strict.category = normalizeSiteProductCategory(value);
      continue;
    }
  }
  return strict;
}

export interface ProductImageUrlDiagnostic {
  rawUrl: string;
  publicUrl: string | null;
  status:
    | 'ok_public_https'
    | 'ok_resolved_relative'
    | 'empty'
    | 'local_blob'
    | 'inline_data_uri'
    | 'relative_no_base'
    | 'invalid_scheme';
  isExternallyServable: boolean;
  warning: string | null;
}

export function diagnoseProductImageUrl(
  rawUrl: unknown,
  options?: { publicBaseUrl?: string }
): ProductImageUrlDiagnostic {
  const value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!value) {
    return {
      rawUrl: '',
      publicUrl: null,
      status: 'empty',
      isExternallyServable: false,
      warning: 'Aucune URL image définie.'
    };
  }
  const lower = value.toLowerCase();
  if (lower.startsWith('blob:')) {
    return {
      rawUrl: value,
      publicUrl: null,
      status: 'local_blob',
      isExternallyServable: false,
      warning: 'URL locale blob: non accessible hors de cet onglet navigateur. Téléversez l’image vers un hébergement public HTTPS.'
    };
  }
  if (lower.startsWith('data:')) {
    return {
      rawUrl: value,
      publicUrl: null,
      status: 'inline_data_uri',
      isExternallyServable: false,
      warning: 'Image encodée en data: URI non recommandée pour la synchronisation externe. Utilisez une URL publique HTTPS.'
    };
  }
  if (value.startsWith('/') && !value.startsWith('//')) {
    const rawBase =
      options?.publicBaseUrl ||
      (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL) ||
      (typeof window !== 'undefined' ? window.location.origin : '');
    const cleanBase = typeof rawBase === 'string' ? rawBase.trim().replace(/\/+$/, '') : '';
    if (cleanBase && /^https?:\/\//i.test(cleanBase)) {
      const resolved = `${cleanBase}${value}`;
      const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(cleanBase);
      return {
        rawUrl: value,
        publicUrl: resolved,
        status: 'ok_resolved_relative',
        isExternallyServable: !isLocalhost,
        warning: isLocalhost
          ? 'URL résolue sur localhost : non accessible depuis le site public déployé.'
          : null
      };
    }
    return {
      rawUrl: value,
      publicUrl: null,
      status: 'relative_no_base',
      isExternallyServable: false,
      warning: 'Chemin relatif local sans URL de base publique (VITE_PUBLIC_APP_URL).'
    };
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      const isLocalhost = /^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname);
      return {
        rawUrl: value,
        publicUrl: parsed.toString(),
        status: 'ok_public_https',
        isExternallyServable: parsed.protocol === 'https:' && !isLocalhost,
        warning: isLocalhost
          ? 'URL pointant vers localhost : non accessible hors de cette machine.'
          : parsed.protocol === 'http:'
          ? 'URL HTTP non chiffrée : préférez HTTPS pour éviter le blocage mixed-content.'
          : null
      };
    }
    return {
      rawUrl: value,
      publicUrl: null,
      status: 'invalid_scheme',
      isExternallyServable: false,
      warning: `Protocole image non pris en charge (${parsed.protocol}).`
    };
  } catch {
    return {
      rawUrl: value,
      publicUrl: null,
      status: 'invalid_scheme',
      isExternallyServable: false,
      warning: 'Format d’URL image invalide.'
    };
  }
}

export function buildProductImageDiagnostic(
  product: Partial<Product> | null | undefined,
  publicBaseUrl?: string
): ProductImageUrlDiagnostic {
  const candidate =
    (typeof product?.image === 'string' && product.image.trim()) ||
    (Array.isArray(product?.images) && typeof product.images[0] === 'string' ? product.images[0].trim() : '') ||
    '';
  return diagnoseProductImageUrl(candidate, { publicBaseUrl });
}

export function buildSiteSupabaseProductPayload(
  product: Product
): Record<SiteSupabaseProductColumn, unknown> {
  const normalized = normalizeClientProduct(product);
  const rawImage =
    product.image ||
    (Array.isArray(product.images) && product.images.length > 0 ? product.images[0] : '') ||
    normalized.image ||
    (Array.isArray(normalized.images) && normalized.images.length > 0 ? normalized.images[0] : '') ||
    '';
  const rawSpecs = Array.isArray(product.specs)
    ? product.specs
    : Array.isArray(product.details)
    ? product.details
    : Array.isArray(normalized.specs)
    ? normalized.specs
    : Array.isArray(normalized.details)
    ? normalized.details
    : [];
  const rawDescription =
    typeof product.description === 'string' && product.description.trim()
      ? product.description.trim()
      : typeof normalized.description === 'string' && normalized.description.trim()
      ? normalized.description.trim()
      : String(product.name || normalized.name || '').trim() || 'Produit ELECTRO-MEN';

  const payload: Record<SiteSupabaseProductColumn, unknown> = {
    sku: resolveProductSku(product),
    name: String(product.name || normalized.name || '').trim() || 'Produit',
    brand: String(product.brand || resolveRawProductBrand(normalized) || '').trim() || 'ELECTRO-MEN',
    price_fcfa: Math.max(0, parseStrictNumber(product.price ?? normalized.price)),
    stock: Math.max(0, Math.trunc(parseStrictNumber(product.stock ?? normalized.stock))),
    short_description: rawDescription,
    image_url: String(rawImage).trim(),
    specs: isValidJsonValue(rawSpecs) ? rawSpecs : [],
    is_active: Boolean(!product.isDraft && product.isPublished !== false && product.show_on_web !== false),
    category: normalizeSiteProductCategory(
      product.category || normalized.category,
      product.domain
    )
  };

  return payload;
}

export function toSiteSupabaseProductPayload(product: Product): Record<string, unknown> {
  return buildSiteSupabaseProductPayload(product);
}

function isSoftDeletedRow(source: Record<string, unknown>): boolean {
  if (source.is_deleted === true || source.isDeleted === true) return true;
  const deletedAt = source.deleted_at ?? source.deletedAt;
  if (typeof deletedAt === 'string' && deletedAt.trim().length > 0) return true;
  if (deletedAt instanceof Date && !Number.isNaN(deletedAt.getTime())) return true;
  return false;
}

export function normalizeSiteSupabaseProductRow(raw: unknown): Product | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const source =
    record.data && typeof record.data === 'object' && !Array.isArray(record.data)
      ? ({ ...(record.data as Record<string, unknown>), ...record } as Record<string, unknown>)
      : record;

  if (isSoftDeletedRow(source)) return null;

  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const name = typeof source.name === 'string' ? source.name.trim() : '';
  if (!id || !name) return null;

  const domain = normalizeSiteProductCategory(source.category, source.domain);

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

  const rawPriceValue = source.price_fcfa ?? source.price;
  const rawDescriptionValue = source.short_description ?? source.description;
  const rawRefValue = source.sku ?? source.ref;
  const rawIsActive = source.is_active;
  const isActiveDefined = typeof rawIsActive === 'boolean';
  const resolvedIsDraft = isActiveDefined ? !rawIsActive : Boolean(source.isDraft ?? source.is_draft);
  const resolvedIsPublished = isActiveDefined
    ? rawIsActive
    : (source.isPublished ?? source.is_published) !== false && !resolvedIsDraft;

  const product: Product = {
    id,
    ref:
      typeof rawRefValue === 'string' &&
      rawRefValue.trim() &&
      rawRefValue.trim().toUpperCase() !== 'SKU-ND'
        ? rawRefValue.trim()
        : '',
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
    price: Number.isFinite(Number(rawPriceValue)) && Number(rawPriceValue) >= 0 ? Number(rawPriceValue) : 0,
    ...(oldPrice !== undefined ? { oldPrice } : {}),
    image: imageString,
    ...(imagesRaw && imagesRaw.length > 0 ? { images: imagesRaw } : {}),
    hasRealPhoto: Boolean(
      (source.hasRealPhoto ?? source.has_real_photo) !== false &&
        imageString.length > 0
    ),
    description: typeof rawDescriptionValue === 'string' ? rawDescriptionValue : '',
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
    isPublished: resolvedIsPublished,
    isDraft: resolvedIsDraft,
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
    ...(typeof (source.show_on_app ?? source.showOnApp) === 'boolean'
      ? { show_on_app: Boolean(source.show_on_app ?? source.showOnApp) }
      : {}),
    show_on_web:
      typeof (source.show_on_web ?? source.showOnWeb) === 'boolean'
        ? Boolean(source.show_on_web ?? source.showOnWeb)
        : isActiveDefined
        ? rawIsActive
        : (source.publishedOnWebsite ?? source.published_on_website) !== false,
    publishedOnWebsite: isActiveDefined
      ? rawIsActive
      : (source.publishedOnWebsite ?? source.published_on_website) !== false,
    ...(typeof (source.is_carousel ?? source.isCarousel) === 'boolean'
      ? { is_carousel: Boolean(source.is_carousel ?? source.isCarousel) }
      : {}),
    ...(typeof (source.is_seen_section ?? source.isSeenSection) === 'boolean'
      ? { is_seen_section: Boolean(source.is_seen_section ?? source.isSeenSection) }
      : {}),
    ...(typeof (source.is_discover ?? source.isDiscover) === 'boolean'
      ? { is_discover: Boolean(source.is_discover ?? source.isDiscover) }
      : {}),
    ...(typeof (source.is_promo ?? source.isPromo) === 'boolean'
      ? { is_promo: Boolean(source.is_promo ?? source.isPromo) }
      : {}),
    ...(typeof (source.is_featured ?? source.isFeatured) === 'boolean'
      ? { is_featured: Boolean(source.is_featured ?? source.isFeatured) }
      : {}),
    ...(typeof (source.is_more_choice ?? source.isMoreChoice) === 'boolean'
      ? { is_more_choice: Boolean(source.is_more_choice ?? source.isMoreChoice) }
      : {}),
    ...(typeof (source.app_flash ?? source.appFlash) === 'boolean'
      ? { app_flash: Boolean(source.app_flash ?? source.appFlash) }
      : {}),
    ...(typeof (source.app_new ?? source.appNew) === 'boolean'
      ? { app_new: Boolean(source.app_new ?? source.appNew) }
      : {}),
    ...(typeof (source.app_featured ?? source.appFeatured) === 'boolean'
      ? { app_featured: Boolean(source.app_featured ?? source.appFeatured) }
      : {}),
    ...(typeof (source.whatsappNumber ?? source.whatsapp_number) === 'string' &&
    String(source.whatsappNumber ?? source.whatsapp_number).trim()
      ? { whatsappNumber: String(source.whatsappNumber ?? source.whatsapp_number).trim() }
      : {}),
    ...(typeof (source.countryCode ?? source.country_code) === 'string' &&
    String(source.countryCode ?? source.country_code).trim()
      ? { countryCode: String(source.countryCode ?? source.country_code).trim().toUpperCase() }
      : {}),
    ...(typeof source.country === 'string' && source.country.trim()
      ? { country: source.country.trim() }
      : {}),
    ...(typeof source.flag === 'string' && source.flag.trim()
      ? { flag: source.flag.trim() }
      : {})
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
  return lowerKey === 'id' || lowerKey.endsWith('_id') || lowerKey.includes('uuid');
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
      return { stop: false, value: generateSafeUUID() };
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
  if (lower === 'sku') {
    return { stop: false, value: resolveProductSku(product) };
  }
  if (lower === 'image_url') {
    const rawImg =
      product.image ||
      (Array.isArray(product.images) && product.images.length > 0 ? product.images[0] : '') ||
      '';
    return { stop: false, value: String(rawImg).trim() };
  }
  if (lower === 'short_description') {
    return {
      stop: false,
      value: String(product.description || product.name || '').trim() || 'Produit ELECTRO-MEN'
    };
  }
  if (lower === 'price_fcfa') {
    return { stop: false, value: Math.max(0, parseStrictNumber(product.price)) };
  }
  if (lower === 'is_active') {
    return { stop: false, value: Boolean(!product.isDraft && product.isPublished !== false) };
  }
  if (lower === 'specs' || lower === 'details' || lower === 'metadata') {
    return { stop: false, value: lower === 'specs' ? [] : {} };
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

export function sanitizePayloadForPostgres(
  payload: Record<string, unknown>,
  mode: 'insert' | 'update' | 'upsert' = 'upsert'
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();

    if (mode === 'update' && (lower === 'id' || lower === 'created_at' || lower === 'createdat')) {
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
  value: string
): Promise<string | null> {
  const cleanValue = column === 'sku' ? normalizeSiteProductSku(value) : value.trim();
  if (!cleanValue || (column !== 'id' && missingSiteColumns.has(column))) return null;
  if (column === 'id' && !isValidUUID(cleanValue)) return null;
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
    return data && isValidUUID(data.id) ? data.id.trim() : null;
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
  hint: SiteProductLookupHint
): Promise<string | null> {
  if (isValidUUID(hint.websiteId)) {
    return hint.websiteId.trim();
  }
  if (isValidUUID(hint.id)) {
    const foundById = await queryProductIdByColumn(client, 'id', hint.id);
    if (foundById) return foundById;
  }
  if (typeof hint.sku === 'string' && hint.sku.trim()) {
    const foundBySku = await queryProductIdByColumn(client, 'sku', hint.sku);
    if (foundBySku) return foundBySku;
  }
  if (typeof hint.name === 'string' && hint.name.trim()) {
    const foundByName = await queryProductIdByColumn(client, 'name', hint.name);
    if (foundByName) return foundByName;
  }
  if (typeof hint.ref === 'string' && hint.ref.trim() && hint.ref.trim() !== hint.sku?.trim()) {
    const foundByRef = await queryProductIdByColumn(client, 'sku', hint.ref);
    if (foundByRef) return foundByRef;
  }
  return null;
}

export async function checkProductExistsOnSiteSupabaseBySku(
  skuOrProduct: string | { id?: string; ref?: string; sku?: string },
  client: SupabaseClient | null = siteSupabase,
  options?: { force?: boolean; ttlMs?: number }
): Promise<boolean> {
  if (!client) return false;
  const rawSku =
    typeof skuOrProduct === 'string'
      ? skuOrProduct
      : (typeof skuOrProduct?.sku === 'string' && skuOrProduct.sku.trim()) ||
        (typeof skuOrProduct?.ref === 'string' && skuOrProduct.ref.trim()) ||
        '';
  const normalizedSku = rawSku ? normalizeSiteProductSku(rawSku) : '';
  if (!normalizedSku || normalizedSku === 'SKU-ND') return false;

  const ttlMs =
    typeof options?.ttlMs === 'number' && options.ttlMs >= 0
      ? options.ttlMs
      : SITE_PRODUCT_EXISTS_CACHE_TTL_MS;
  const now = Date.now();
  if (!options?.force) {
    const cached = siteProductExistenceCache.get(normalizedSku);
    if (cached && cached.expiresAt > now) {
      return cached.exists;
    }
  }

  try {
    const foundUuid = await queryProductIdByColumn(client, 'sku', normalizedSku);
    const exists = Boolean(foundUuid);
    siteProductExistenceCache.set(normalizedSku, {
      exists,
      expiresAt: now + ttlMs
    });
    if (exists) {
      markSiteProductSyncedLocally(
        typeof skuOrProduct === 'string'
          ? { sku: normalizedSku, id: foundUuid ?? undefined }
          : { id: skuOrProduct.id, ref: skuOrProduct.ref, sku: normalizedSku },
        true
      );
    }
    return exists;
  } catch {
    return false;
  }
}

export interface SiteProductSyncResult {
  operation: 'insert' | 'update';
  status: 'créé' | 'mis à jour';
  sku: string;
  autoCorrected: boolean;
  skippedColumns: string[];
  autoFixes: string[];
  message: string;
}

export interface SaveProductToSiteSupabaseOptions {
  onSchemaWarning?: (message: string, skippedColumns: string[]) => void;
  onSyncSuccess?: (result: SiteProductSyncResult) => void;
}

type SiteProductWriteMode =
  | { kind: 'insert' }
  | { kind: 'update'; column: 'id' | 'sku'; value: string };

async function runSiteProductWrite(
  client: SupabaseClient,
  mode: SiteProductWriteMode,
  payload: Record<string, unknown>
): Promise<{ data: unknown; error: unknown }> {
  const table = client.from('products') as unknown as {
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

  // Enforce STRICT ELECTROMEN-F allowlist: never send id, category_id, created_at, or non-existent columns,
  // and keep image_url as "" (never null) when absent.
  const strictPayload = enforceStrictSiteProductPayload(payload);

  if (mode.kind === 'update' && typeof table.update === 'function') {
    return table.update(strictPayload).eq(mode.column, mode.value).select().maybeSingle();
  }
  if (typeof table.insert === 'function') {
    return table.insert(strictPayload).select().maybeSingle();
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
  let workingPayload: Record<string, unknown> = { ...buildSiteSupabaseProductPayload(product) };

  const normalizedProduct = normalizeClientProduct(product);
  const productTitle = String(workingPayload.name || '').trim() || 'Produit';
  const productSku = String(workingPayload.sku || '').trim() || 'SKU-ND';

  let existingUuid: string | null = null;
  if (isValidUUID(product.id)) {
    existingUuid = await queryProductIdByColumn(resolvedClient, 'id', product.id);
  } else {
    existingUuid = await findExistingSiteProductId(resolvedClient, {
      sku: productSku,
      name: productTitle
    });
  }

  let writeMode: SiteProductWriteMode = existingUuid
    ? { kind: 'update', column: 'id', value: existingUuid }
    : { kind: 'insert' };

  const skippedColumnsSet = new Set<string>();
  for (const ignoredCol of missingSiteColumns) {
    if (!SITE_SUPABASE_PRODUCT_ALLOWLIST_SET.has(ignoredCol)) continue;
    const matchedKey = findPayloadColumnKey(workingPayload, ignoredCol);
    if (matchedKey) {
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
      workingPayload = { ...enforceStrictSiteProductPayload(workingPayload) };

      const { data, error } = await runSiteProductWrite(
        resolvedClient,
        writeMode,
        workingPayload
      );

      if (!error) {
        const skippedColumns = Array.from(skippedColumnsSet);
        const uniqueAutoFixes = Array.from(new Set(autoFixes));
        const autoCorrected = skippedColumns.length > 0 || uniqueAutoFixes.length > 0;
        const operation: 'insert' | 'update' = writeMode.kind === 'insert' ? 'insert' : 'update';
        const status: 'créé' | 'mis à jour' = operation === 'insert' ? 'créé' : 'mis à jour';
        const confirmedMessage = `OK (${operation.toUpperCase()} confirmé) — ${productSku} ${status}`;

        if (autoCorrected) {
          const summaryParts: string[] = [];
          if (skippedColumns.length > 0) {
            summaryParts.push(
              `colonnes absentes ignorées (${skippedColumns.join(', ')})`
            );
          }
          if (uniqueAutoFixes.length > 0) {
            summaryParts.push(`auto-corrections (${uniqueAutoFixes.join(', ')})`);
          }
          const notifyHint = skippedColumns.length > 0
            ? " Exécutez NOTIFY pgrst, 'reload schema'; sur siteSupabase si ces colonnes existent."
            : '';
          const warningMessage = `${confirmedMessage} après ${summaryParts.join(' et ')}.${notifyHint}`;
          console.warn(warningMessage);
          options?.onSchemaWarning?.(warningMessage, skippedColumns);
        }

        options?.onSyncSuccess?.({
          operation,
          status,
          sku: productSku,
          autoCorrected,
          skippedColumns,
          autoFixes: uniqueAutoFixes,
          message: confirmedMessage
        });

        const normalized = normalizeSiteSupabaseProductRow(data ?? workingPayload);
        markSiteProductSyncedLocally(
          {
            id: product.id,
            ref: product.ref,
            sku: productSku
          },
          true
        );
        if (normalized?.id && normalized.id !== product.id) {
          markSiteProductSyncedLocally(
            {
              id: normalized.id,
              ref: normalized.ref,
              sku: productSku
            },
            true
          );
        }
        // Persistance additive du drapeau pays si la migration SQL country_code est appliquée
        const hasCountryMeta =
          Boolean(product.countryCode?.trim()) ||
          Boolean(product.country?.trim()) ||
          Boolean(product.flag?.trim());
        const targetId = normalized?.id || existingUuid;
        if (hasCountryMeta && targetId) {
          try {
            const flagPatch: Record<string, unknown> = {
              country_code: product.countryCode ? product.countryCode.trim().toUpperCase() : null,
              country: product.country ? product.country.trim() : null,
              flag: product.flag ? product.flag.trim() : null
            };
            const flagResult = await resolvedClient.from('products').update(flagPatch).eq('id', targetId);
            if (flagResult && typeof flagResult === 'object' && 'error' in flagResult && flagResult.error) {
              const flagErr = formatSiteSupabaseError(
                'Colonnes pays/drapeau non enregistrées sur public.products',
                flagResult.error
              );
              console.warn(flagErr.message);
              options?.onSchemaWarning?.(flagErr.message, ['country_code', 'country', 'flag']);
            }
          } catch (flagErr) {
            const msg = flagErr instanceof Error ? flagErr.message : String(flagErr);
            console.warn('Avertissement mise à jour drapeau produit sur siteSupabase :', msg);
            options?.onSchemaWarning?.(
              `Métadonnées pays/drapeau non enregistrées sur siteSupabase : ${msg}`,
              ['country_code', 'country', 'flag']
            );
          }
        }
        return {
          ...(normalized ?? normalizedProduct),
          ...(product.countryCode ? { countryCode: product.countryCode } : {}),
          ...(product.country ? { country: product.country } : {}),
          ...(product.flag ? { flag: product.flag } : {}),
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
            delete workingPayload.id;
            const existingUuid = await findExistingSiteProductId(resolvedClient, {
              sku: productSku,
              name: productTitle
            });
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

      // 5) Doublon sur sku ou id (23505) -> relit la ligne existante par sku puis bascule proprement sur UPDATE
      if (errCode === '23505' && !duplicateFallbackTried) {
        duplicateFallbackTried = true;
        if (productSku && !missingSiteColumns.has('sku')) {
          const existingBySkuUuid = await queryProductIdByColumn(resolvedClient, 'sku', productSku);
          if (existingBySkuUuid) {
            writeMode = { kind: 'update', column: 'id', value: existingBySkuUuid };
            autoFixes.push('UPDATE par id relu via sku (23505)');
            continue;
          }
        }
        const conflictCol = extractUniqueConflictColumn(error);
        const existingResolvedUuid = await findExistingSiteProductId(resolvedClient, {
          sku: productSku,
          name: productTitle
        });
        if (existingResolvedUuid) {
          writeMode = { kind: 'update', column: 'id', value: existingResolvedUuid };
          autoFixes.push('UPDATE par id résolu (23505)');
          continue;
        }
        if ((conflictCol === 'sku' || productSku) && productSku && !missingSiteColumns.has('sku')) {
          writeMode = { kind: 'update', column: 'sku', value: productSku };
          autoFixes.push('UPDATE par sku (23505)');
          continue;
        }
      }

      // 6) Valeur texte trop longue (22001)
      if (errCode === '22001' && truncationPass < 2) {
        truncationPass += 1;
        const maxLen = truncationPass === 1 ? 100 : 50;
        let truncatedAny = false;
        for (const field of ['sku', 'brand', 'category', 'name', 'short_description']) {
          if (typeof workingPayload[field] === 'string' && (workingPayload[field] as string).length > maxLen) {
            workingPayload[field] = truncateTextField(workingPayload[field], maxLen, false);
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
        for (const key of ['price_fcfa', 'stock']) {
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

export interface SiteProductDeleteResult {
  deleted: boolean;
  alreadyAbsent: boolean;
  deletedBy?: 'id' | 'sku';
  message: string;
}

export async function deleteProductFromSiteSupabase(
  productId: string,
  client: SupabaseClient | null = siteSupabase,
  hint?: SiteProductLookupHint
): Promise<SiteProductDeleteResult> {
  const resolvedClient = assertSiteClient(client);
  try {
    let targetUuid: string | null = isValidUUID(productId) ? productId.trim() : null;
    if (!targetUuid && isValidUUID(hint?.websiteId)) {
      targetUuid = hint!.websiteId!.trim();
    }
    if (!targetUuid) {
      targetUuid = await findExistingSiteProductId(resolvedClient, {
        websiteId: hint?.websiteId,
        sku: hint?.sku ?? hint?.ref ?? productId,
        name: hint?.name
      });
    }

    const rawSkuCandidate =
      typeof hint?.sku === 'string' && hint.sku.trim()
        ? hint.sku.trim()
        : typeof hint?.ref === 'string' && hint.ref.trim()
        ? hint.ref.trim()
        : '';
    const normalizedSkuCandidate = rawSkuCandidate
      ? normalizeSiteProductSku(rawSkuCandidate)
      : '';
    const validSkuCandidate =
      normalizedSkuCandidate && normalizedSkuCandidate !== 'SKU-ND'
        ? normalizedSkuCandidate
        : '';

    let deletedBy: 'id' | 'sku' | undefined;

    if (targetUuid) {
      const { data: deletedRows, error } = await resolvedClient
        .from('products')
        .delete()
        .eq('id', targetUuid)
        .select('id');
      if (error) {
        throw formatSiteSupabaseError(
          'Erreur suppression produit sur le site officiel (siteSupabase)',
          error,
          { operation: 'delete' }
        );
      }
      if (Array.isArray(deletedRows) && deletedRows.length > 0) {
        deletedBy = 'id';
      }
    }

    if (!deletedBy && validSkuCandidate) {
      const { data: deletedBySku, error: skuError } = await resolvedClient
        .from('products')
        .delete()
        .eq('sku', validSkuCandidate)
        .select('id');
      if (skuError) {
        throw formatSiteSupabaseError(
          'Erreur suppression produit par SKU sur le site officiel (siteSupabase)',
          skuError,
          { operation: 'delete' }
        );
      }
      if (Array.isArray(deletedBySku) && deletedBySku.length > 0) {
        deletedBy = 'sku';
      } else if (rawSkuCandidate && rawSkuCandidate !== validSkuCandidate) {
        const { data: deletedByRawSku, error: rawSkuError } = await resolvedClient
          .from('products')
          .delete()
          .eq('sku', rawSkuCandidate)
          .select('id');
        if (rawSkuError) {
          throw formatSiteSupabaseError(
            'Erreur suppression produit par SKU sur le site officiel (siteSupabase)',
            rawSkuError,
            { operation: 'delete' }
          );
        }
        if (Array.isArray(deletedByRawSku) && deletedByRawSku.length > 0) {
          deletedBy = 'sku';
        }
      }
    }

    markSiteProductSyncedLocally(
      {
        id: productId,
        ref: hint?.ref,
        sku: hint?.sku ?? hint?.ref ?? productId
      },
      false
    );
    if (targetUuid && targetUuid !== productId) {
      markSiteProductSyncedLocally(
        {
          id: targetUuid,
          ref: hint?.ref,
          sku: hint?.sku ?? hint?.ref
        },
        false
      );
    }

    if (deletedBy) {
      return {
        deleted: true,
        alreadyAbsent: false,
        deletedBy,
        message: `Produit supprimé du site officiel (${deletedBy === 'sku' ? 'par SKU' : 'par ID'}).`
      };
    }

    // Vérifie si le produit existe encore sur siteSupabase (blocage RLS silencieux)
    const remainingIds: string[] = [];
    if (targetUuid) {
      const { data: existingById, error: checkIdError } = await resolvedClient
        .from('products')
        .select('id')
        .eq('id', targetUuid)
        .maybeSingle();
      if (checkIdError) {
        throw formatSiteSupabaseError(
          'Impossible de vérifier la suppression du produit sur siteSupabase',
          checkIdError,
          { operation: 'delete' }
        );
      }
      if (existingById?.id) {
        remainingIds.push(String(existingById.id));
      }
    }
    if (remainingIds.length === 0 && validSkuCandidate) {
      const { data: existingBySku, error: checkSkuError } = await resolvedClient
        .from('products')
        .select('id')
        .eq('sku', validSkuCandidate)
        .limit(5);
      if (checkSkuError) {
        throw formatSiteSupabaseError(
          'Impossible de vérifier la suppression du produit par SKU sur siteSupabase',
          checkSkuError,
          { operation: 'delete' }
        );
      }
      if (Array.isArray(existingBySku)) {
        for (const row of existingBySku) {
          if (row && typeof row === 'object' && 'id' in row && row.id) {
            remainingIds.push(String(row.id));
          }
        }
      }
    }

    if (remainingIds.length === 0) {
      return {
        deleted: false,
        alreadyAbsent: true,
        message: 'Produit déjà absent sur le site officiel'
      };
    }

    throw new SiteSupabaseError(
      `Suppression définitive refusée par le site officiel (RLS) : le produit « ${remainingIds[0]} » est toujours présent sur siteSupabase. Vérifiez GRANT DELETE et les politiques FOR DELETE.`,
      { code: '403' }
    );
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
  const safeMobile = (Array.isArray(mobileProducts) ? mobileProducts : []).filter(
    (item): item is Product => Boolean(item && typeof item === 'object' && typeof item.id === 'string')
  );
  const safeWebsite = (Array.isArray(websiteProducts) ? websiteProducts : []).filter(
    (item): item is Product => Boolean(item && typeof item === 'object' && typeof item.id === 'string')
  );

  if (!siteConfigured) {
    return safeMobile.map((item) => {
      const showOnWeb =
        typeof item.show_on_web === 'boolean' ? item.show_on_web : Boolean(item.publishedOnWebsite ?? true);
      const showOnApp =
        typeof item.show_on_app === 'boolean' ? item.show_on_app : item.publishedOnMobile !== false;
      return {
        ...item,
        domain: normalizeSiteProductCategory(item.category, item.domain),
        show_on_web: showOnWeb,
        show_on_app: showOnApp,
        publishedOnMobile: showOnApp,
        publishedOnWebsite: showOnWeb
      };
    });
  }

  const websiteById = new Map<string, Product>();
  const websiteBySku = new Map<string, Product>();
  for (const webItem of safeWebsite) {
    websiteById.set(webItem.id, webItem);
    const webSku = typeof webItem.ref === 'string' && webItem.ref.trim()
      ? normalizeSiteProductSku(webItem.ref)
      : '';
    if (webSku && webSku !== 'SKU-ND') {
      websiteBySku.set(webSku, webItem);
    }
  }

  const matchedWebsiteIds = new Set<string>();
  const matchedByMobileId = new Map<string, Product>();

  // Pass 1: exact ID matches take strict priority
  for (const mobItem of safeMobile) {
    const exactMatch = websiteById.get(mobItem.id);
    if (exactMatch) {
      matchedWebsiteIds.add(exactMatch.id);
      matchedByMobileId.set(mobItem.id, exactMatch);
    }
  }

  // Pass 2: for unmatched mobile items, match remaining unmatched website items by normalized SKU
  const merged: Product[] = [];
  for (const mobItem of safeMobile) {
    let match = matchedByMobileId.get(mobItem.id);
    if (!match) {
      const mobSku = typeof mobItem.ref === 'string' && mobItem.ref.trim()
        ? normalizeSiteProductSku(mobItem.ref)
        : '';
      if (mobSku && mobSku !== 'SKU-ND') {
        const skuCandidate = websiteBySku.get(mobSku);
        if (skuCandidate && !matchedWebsiteIds.has(skuCandidate.id)) {
          match = skuCandidate;
          matchedWebsiteIds.add(skuCandidate.id);
        }
      }
    }

    const resolvedShowOnApp =
      typeof mobItem.show_on_app === 'boolean'
        ? mobItem.show_on_app
        : mobItem.publishedOnMobile !== false;
    const resolvedShowOnWeb =
      typeof mobItem.show_on_web === 'boolean'
        ? mobItem.show_on_web
        : Boolean(match) ||
          Boolean(mobItem.publishedOnWebsite) ||
          isSiteProductSyncedLocally(mobItem);

    merged.push({
      ...mobItem,
      domain: normalizeSiteProductCategory(mobItem.category, mobItem.domain),
      show_on_app: resolvedShowOnApp,
      show_on_web: resolvedShowOnWeb,
      publishedOnMobile: resolvedShowOnApp,
      publishedOnWebsite: resolvedShowOnWeb
    });
  }

  for (const webItem of safeWebsite) {
    if (matchedWebsiteIds.has(webItem.id)) continue;
    merged.push({
      ...webItem,
      domain: normalizeSiteProductCategory(webItem.category, webItem.domain),
      show_on_app: false,
      show_on_web: webItem.show_on_web !== false,
      publishedOnMobile: false,
      publishedOnWebsite: true
    });
  }

  return merged;
}

/* ============================================================================
 * 2. BOUTIQUES (table: boutiques)
 * ============================================================================ */

export function toSiteSupabaseBoutiquePayload(
  boutique: MarketplaceBoutique & { slug?: string }
): Record<string, unknown> {
  const rawId = typeof boutique.id === 'string' ? boutique.id.trim() : '';
  const hasUuidId = isUuidString(rawId);
  const resolvedSlug =
    (typeof boutique.slug === 'string' && boutique.slug.trim()) ||
    (!hasUuidId && rawId ? rawId : '') ||
    undefined;
  return {
    id: hasUuidId ? rawId : generateSafeUUID(),
    ...(resolvedSlug ? { slug: resolvedSlug } : {}),
    name: boutique.name,
    category: boutique.category,
    categoryLabel: boutique.categoryLabel,
    location: boutique.location || '',
    country: boutique.country ?? '',
    countryCode: boutique.countryCode ?? '',
    flag: boutique.flag ?? '',
    activities: boutique.activities ?? '',
    tabId: boutique.tabId,
    status: boutique.status === 'Inactif' ? 'Inactif' : 'Actif',
    logoUrl: boutique.logoUrl ? boutique.logoUrl : null,
    phone: boutique.phone ? boutique.phone : null,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseBoutiqueRow(raw: unknown): MarketplaceBoutique | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = mergeRowWithMetadataPayload(raw as Record<string, unknown>);
  if (isSoftDeletedRow(source)) return null;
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
  const slugRaw =
    typeof source.slug === 'string' && source.slug.trim()
      ? source.slug.trim()
      : typeof source.legacy_id === 'string' && source.legacy_id.trim()
      ? source.legacy_id.trim()
      : '';
  return {
    id,
    ...(slugRaw ? { slug: slugRaw } : {}),
    name,
    category,
    categoryLabel:
      typeof (source.categoryLabel ?? source.category_label) === 'string' &&
      String(source.categoryLabel ?? source.category_label).trim()
        ? (String(source.categoryLabel ?? source.category_label).trim() as MarketplaceBoutique['categoryLabel'])
        : categoryLabel,
    location: typeof source.location === 'string' ? source.location.trim() : '',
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

function formatBoutiquesSchemaError(
  context: string,
  err: unknown,
  options: { operation?: 'read' | 'write' | 'delete' } = {}
): SiteSupabaseError {
  if (isMissingTableError(err)) {
    const formatted = formatSiteSupabaseError(
      'Table public.boutiques absente sur siteSupabase',
      err,
      options.operation === 'delete' ? { operation: 'delete' } : undefined
    );
    const errOut = new SiteSupabaseError(
      `${formatted.message} — Exécutez supabase/migrations/20261229_catchup_boutiques_activities_documents.sql puis NOTIFY pgrst, 'reload schema'; dans le SQL Editor de siteSupabase.`,
      {
        code: formatted.code || 'PGRST205',
        details: formatted.details,
        hint: formatted.hint
      }
    );
    console.error(
      `[siteSupabase] public.boutiques [${errOut.code || 'PGRST205'}] : ${errOut.message}`,
      err
    );
    return errOut;
  }
  if (isPermissionDeniedError(err)) {
    const formatted = formatSiteSupabaseError(
      'Permissions insuffisantes sur public.boutiques (siteSupabase)',
      err,
      options.operation === 'delete' ? { operation: 'delete' } : undefined
    );
    console.error(
      `[siteSupabase] public.boutiques [${formatted.code || '42501'}] : ${formatted.message}`,
      err
    );
    return formatted;
  }
  return formatSiteSupabaseError(
    context,
    err,
    options.operation === 'delete' ? { operation: 'delete' } : undefined
  );
}

export async function fetchBoutiquesFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<MarketplaceBoutique[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('boutiques').select('*');
    if (error) {
      throw formatBoutiquesSchemaError('Erreur lecture boutiques sur siteSupabase', error, {
        operation: 'read'
      });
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
  boutique: MarketplaceBoutique & { slug?: string },
  client: SupabaseClient | null = siteSupabase
): Promise<MarketplaceBoutique> {
  const resolvedClient = assertSiteClient(client);
  const rawPayload = toSiteSupabaseBoutiquePayload(boutique);
  const rawSlug = typeof rawPayload.slug === 'string' ? rawPayload.slug.trim() : '';

  if (rawSlug) {
    try {
      const existingRes = await resolvedClient
        .from('boutiques')
        .select('id,name,category,payload')
        .eq('name', boutique.name)
        .limit(5);
      if (!existingRes.error && Array.isArray(existingRes.data)) {
        const match = existingRes.data.find((row) => {
          const rec = row as { id?: unknown; name?: unknown; category?: unknown; payload?: unknown };
          const payloadObj =
            rec.payload && typeof rec.payload === 'object'
              ? (rec.payload as Record<string, unknown>)
              : {};
          return (
            isUuidString(rec.id) &&
            (payloadObj.slug === rawSlug ||
              payloadObj.legacy_id === rawSlug ||
              (String(rec.name || '').trim().toLowerCase() === boutique.name.trim().toLowerCase() &&
                String(rec.category || '') === boutique.category))
          );
        });
        if (match && isUuidString((match as { id?: unknown }).id)) {
          rawPayload.id = String((match as { id: string }).id);
        }
      }
    } catch {
      // Safe fallback to freshly generated UUID
    }
  }

  try {
    const { data, error } = await executeNormalizedSiteUpsert(
      resolvedClient,
      'boutiques',
      rawPayload,
      {
        onConflict: 'id',
        selectClause: '*',
        ...(rawSlug ? { lookupKey: 'slug' } : {})
      }
    );

    if (error) {
      throw formatBoutiquesSchemaError(
        'Erreur enregistrement boutique sur le site officiel (siteSupabase)',
        error,
        { operation: 'write' }
      );
    }
    if (!data) {
      throw new SiteSupabaseError(
        'Enregistrement boutique non confirmé par Supabase (aucune ligne retournée — vérifiez les droits GRANT/RLS sur public.boutiques).',
        { code: '403' }
      );
    }

    const normalized = normalizeSiteSupabaseBoutiqueRow(data);
    return {
      ...(normalized ?? { ...boutique, id: String(rawPayload.id) }),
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
  let targetId = boutiqueId.trim();
  if (!isUuidString(targetId)) {
    try {
      const lookup = await resolvedClient
        .from('boutiques')
        .select('id,payload')
        .limit(50);
      if (!lookup.error && Array.isArray(lookup.data)) {
        const found = lookup.data.find((row) => {
          const rec = row as { id?: unknown; payload?: unknown };
          const payloadObj =
            rec.payload && typeof rec.payload === 'object'
              ? (rec.payload as Record<string, unknown>)
              : {};
          return (
            isUuidString(rec.id) &&
            (rec.id === targetId ||
              payloadObj.slug === targetId ||
              payloadObj.legacy_id === targetId)
          );
        });
        if (found && isUuidString((found as { id?: unknown }).id)) {
          targetId = String((found as { id: string }).id);
        }
      }
    } catch {
      // Ignore lookup failures and fall through to standard delete
    }
  }
  if (!isUuidString(targetId)) {
    return;
  }
  try {
    const { data: deletedRows, error } = await resolvedClient
      .from('boutiques')
      .delete()
      .eq('id', targetId)
      .select('id');
    if (error) {
      throw formatBoutiquesSchemaError(
        'Erreur suppression boutique sur le site officiel (siteSupabase)',
        error,
        { operation: 'delete' }
      );
    }
    if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
      const { data: existingRow, error: checkError } = await resolvedClient
        .from('boutiques')
        .select('id')
        .eq('id', targetId)
        .maybeSingle();
      if (checkError) {
        throw formatBoutiquesSchemaError(
          'Impossible de vérifier la suppression de la boutique sur siteSupabase',
          checkError,
          { operation: 'delete' }
        );
      }
      if (!existingRow) {
        return;
      }
      throw new SiteSupabaseError(
        `Suppression refusée par le site officiel (RLS) : boutique « ${targetId} » toujours présente sur siteSupabase.`,
        { code: '403' }
      );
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
    category: course.category ?? '',
    domain: course.domain,
    level: course.level ? course.level : null,
    duration: course.duration ? course.duration : null,
    coursesCount: course.coursesCount ?? course.modulesCount ?? null,
    modulesCount: course.modulesCount ?? course.coursesCount ?? null,
    rating: course.rating ?? null,
    price: typeof course.price === 'number' ? course.price : 0,
    isFree: Boolean(course.isFree || course.price === 0),
    badge: course.badge ? course.badge : null,
    description: course.description ?? '',
    instructor: course.instructor ? course.instructor : null,
    imageUrl: course.imageUrl ? course.imageUrl : null,
    videoUrl: course.videoUrl ?? course.promoVideoUrl ?? null,
    accessUrl: course.accessUrl ? course.accessUrl : null,
    hasAccessUrl: Boolean(course.accessUrl || course.hasAccessUrl),
    pdfUrl: course.pdfUrl ? course.pdfUrl : null,
    pdfTitle: course.pdfTitle ? course.pdfTitle : null,
    syllabus: Array.isArray(course.syllabus) ? course.syllabus : [],
    status: course.status || 'published',
    isPublished: !isDraft && course.isPublished !== false,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeSiteSupabaseCourseRow(raw: unknown): Course | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = mergeRowWithMetadataPayload(raw as Record<string, unknown>);
  if (isSoftDeletedRow(source)) return null;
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

  const rawOrder = source.displayOrder ?? source.display_order;
  const displayOrder =
    rawOrder !== null && rawOrder !== undefined && Number.isFinite(Number(rawOrder))
      ? Math.floor(Number(rawOrder))
      : undefined;
  const rawIsActive = source.isActive ?? source.is_active;
  const isActive = typeof rawIsActive === 'boolean' ? rawIsActive : undefined;
  const rawPrereq = source.prerequisites;
  const prerequisites = Array.isArray(rawPrereq)
    ? rawPrereq.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : undefined;
  const rawDeliverables = source.deliverables;
  const deliverables = Array.isArray(rawDeliverables)
    ? rawDeliverables.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : undefined;
  const rawCta = source.cta;
  const cta =
    rawCta && typeof rawCta === 'object' && !Array.isArray(rawCta)
      ? (rawCta as Course['cta'])
      : undefined;
  const updatedByRaw = source.updatedBy ?? source.updated_by;
  const updatedAtRaw = source.updatedAt ?? source.updated_at;

  return {
    id,
    title,
    category: typeof source.category === 'string' ? source.category : '',
    domain,
    ...(typeof source.level === 'string' && source.level.trim() ? { level: source.level.trim() } : {}),
    ...(typeof source.duration === 'string' && source.duration.trim() ? { duration: source.duration.trim() } : {}),
    ...(coursesCount !== undefined ? { coursesCount, modulesCount: coursesCount } : {}),
    price,
    ...(typeof source.currency === 'string' && source.currency.trim() ? { currency: source.currency.trim() } : {}),
    isFree,
    ...(typeof source.summary === 'string' && source.summary.trim() ? { summary: source.summary.trim() } : {}),
    ...(typeof source.description === 'string' ? { description: source.description } : {}),
    ...(prerequisites && prerequisites.length > 0 ? { prerequisites } : {}),
    ...(deliverables && deliverables.length > 0 ? { deliverables } : {}),
    ...(cta ? { cta } : {}),
    ...(typeof imageUrlRaw === 'string' && imageUrlRaw.trim() ? { imageUrl: imageUrlRaw.trim() } : {}),
    ...(typeof videoUrlRaw === 'string' && videoUrlRaw.trim() ? { videoUrl: videoUrlRaw.trim() } : {}),
    ...(typeof accessUrlRaw === 'string' && accessUrlRaw.trim() ? { accessUrl: accessUrlRaw.trim() } : {}),
    hasAccessUrl: Boolean((source.hasAccessUrl ?? source.has_access_url) || (typeof accessUrlRaw === 'string' && accessUrlRaw.trim())),
    ...(typeof pdfUrlRaw === 'string' && pdfUrlRaw.trim() ? { pdfUrl: pdfUrlRaw.trim() } : {}),
    ...(typeof pdfTitleRaw === 'string' && pdfTitleRaw.trim() ? { pdfTitle: pdfTitleRaw.trim() } : {}),
    syllabus,
    ...(displayOrder !== undefined ? { displayOrder } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
    status,
    isPublished: status === 'published' && (source.isPublished ?? source.is_published) !== false,
    publishedOnWebsite: true,
    ...(typeof updatedByRaw === 'string' && updatedByRaw.trim() ? { updatedBy: updatedByRaw.trim() } : {}),
    ...(typeof updatedAtRaw === 'string' && updatedAtRaw.trim() ? { updatedAt: updatedAtRaw.trim() } : {})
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

function rowToAcademyConfig(rawRow: Record<string, unknown>): AcademyConfig {
  const row = mergeRowWithMetadataPayload(rawRow);
  const rawDomains = Array.isArray(row.domains) && row.domains.length > 0
    ? (row.domains as AcademyDomainConfig[])
    : DEFAULT_ACADEMY_DOMAINS;
  const heroImageRaw = row.hero_image_url ?? row.heroImageUrl;
  const heroCtaBase =
    row.hero_cta && typeof row.hero_cta === 'object' && !Array.isArray(row.hero_cta)
      ? (row.hero_cta as AcademyConfig['heroCta'])
      : DEFAULT_ACADEMY_CONFIG.heroCta;
  const hasCtaHiddenFlag = typeof row.hero_cta_hidden === 'boolean';
  const heroCtaResolved = hasCtaHiddenFlag
    ? {
        ...(heroCtaBase || DEFAULT_ACADEMY_CONFIG.heroCta!),
        enabled: !row.hero_cta_hidden
      }
    : heroCtaBase;
  return {
    ...DEFAULT_ACADEMY_CONFIG,
    heroTitle: typeof row.hero_title === 'string' && row.hero_title.trim()
      ? row.hero_title.trim()
      : DEFAULT_ACADEMY_CONFIG.heroTitle,
    heroSubtitle: typeof row.hero_subtitle === 'string'
      ? row.hero_subtitle
      : DEFAULT_ACADEMY_CONFIG.heroSubtitle,
    heroImageUrl: typeof heroImageRaw === 'string' ? heroImageRaw.trim() : '',
    heroAnimation:
      row.hero_animation === 'floating' ||
      row.hero_animation === 'parallax' ||
      row.hero_animation === 'gold-shimmer' ||
      row.hero_animation === 'none'
        ? row.hero_animation
        : DEFAULT_ACADEMY_CONFIG.heroAnimation,
    heroCta: heroCtaResolved,
    formationsVideoUrl:
      typeof row.formations_video_url === 'string' && row.formations_video_url.trim()
        ? row.formations_video_url.trim()
        : undefined,
    domains: rawDomains,
    emptyStateTitle:
      typeof row.empty_state_title === 'string'
        ? row.empty_state_title
        : DEFAULT_ACADEMY_CONFIG.emptyStateTitle,
    emptyStateMessage:
      typeof row.empty_state_message === 'string'
        ? row.empty_state_message
        : DEFAULT_ACADEMY_CONFIG.emptyStateMessage,
    updatedBy: typeof row.updated_by === 'string' ? row.updated_by : undefined,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined
  };
}

function isMissingSchemaError(err: unknown): boolean {
  const rec = err as { code?: string; message?: string } | null;
  const code = String(rec?.code || '');
  const msg = String(rec?.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === '42P01' ||
    msg.includes('could not find the') ||
    msg.includes('does not exist')
  );
}

function isMissingTableError(err: unknown): boolean {
  const rec = err as { code?: string; message?: string } | null;
  const code = String(rec?.code || '');
  const msg = String(rec?.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

function isPermissionDeniedError(err: unknown): boolean {
  const rec = err as { code?: string; message?: string } | null;
  const code = String(rec?.code || '');
  const msg = String(rec?.message || '').toLowerCase();
  return (
    code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security policy')
  );
}

function formatAcademySchemaError(context: string, err: unknown): SiteSupabaseError {
  const formatted = formatSiteSupabaseError(context, err);
  if (isPermissionDeniedError(err)) {
    const rec = err as { code?: string; message?: string; details?: string; hint?: string } | null;
    const rawMsg = typeof rec?.message === 'string' ? rec.message : formatted.message;
    return new SiteSupabaseError(
      `${context} : ${rawMsg} (code: 42501) — Droits insuffisants sur public.academy_settings (le client utilise une clé sans session Supabase authentifiée ou une politique RLS bloque INSERT/UPDATE). Exécutez supabase/migrations/20261223_real_schema_alignment.sql sur siteSupabase et vérifiez la session/politique RLS.`,
      {
        code: '42501',
        details: formatted.details || rawMsg,
        hint: formatted.hint
      }
    );
  }
  if (isMissingSchemaError(err)) {
    const rec = err as { code?: string; message?: string; details?: string; hint?: string } | null;
    const rawMsg = typeof rec?.message === 'string' ? rec.message : formatted.message;
    const colMatch = rawMsg.match(/could not find the ['"]([^'"]+)['"] column of ['"]([^'"]+)['"]/i);
    const missingHint = colMatch?.[1]
      ? `Colonne manquante : public.${colMatch[2] || 'academy_settings'}.${colMatch[1]}. `
      : '';
    return new SiteSupabaseError(
      `${formatted.message} — ${missingHint}Exécutez supabase/migrations/20261223_real_schema_alignment.sql puis NOTIFY pgrst, 'reload schema'; sur siteSupabase.`,
      {
        code: formatted.code || (typeof rec?.code === 'string' ? rec.code : 'SCHEMA_MISMATCH'),
        details: formatted.details || rawMsg,
        hint: formatted.hint
      }
    );
  }
  return formatted;
}

export async function fetchAppContentFromSiteSupabase(
  id: string,
  client: SupabaseClient | null = siteSupabase
): Promise<Record<string, unknown> | null> {
  if (!client || !id.trim()) return null;
  try {
    const { data, error } = await client
      .from('app_contents')
      .select('*')
      .eq('id', id.trim())
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw formatSiteSupabaseError(`Erreur lecture public.app_contents (id='${id}')`, error);
    }
    if (!data || typeof data !== 'object') return null;
    return mergeRowWithMetadataPayload(data as Record<string, unknown>);
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError(`Erreur réseau lecture public.app_contents (id='${id}')`, err);
  }
}

export async function saveAppContentToSiteSupabase(
  id: string,
  payloadData: Record<string, unknown>,
  options?: { section?: string; client?: SupabaseClient | null }
): Promise<Record<string, unknown> | null> {
  const resolvedClient = assertSiteClient(options?.client ?? siteSupabase);
  const { data, error, failedColumn } = await executeNormalizedSiteUpsert(
    resolvedClient,
    'app_contents',
    {
      id: id.trim(),
      section: (options?.section || id).trim(),
      payload: payloadData,
      updated_at: new Date().toISOString()
    },
    { onConflict: 'id', selectClause: '*', protectedKeys: ['id'] }
  );
  if (error) {
    const colHint = failedColumn ? ` (colonne public.app_contents.${failedColumn})` : '';
    const formatted = formatSiteSupabaseError(`Erreur sauvegarde public.app_contents (${id})${colHint}`, error);
    console.error(`[siteSupabase] public.app_contents${failedColumn ? `.${failedColumn}` : ''} [${formatted.code || 'UNKNOWN'}] : ${formatted.message}`, error);
    throw formatted;
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
}

export interface SiteSupabaseCategory {
  id?: string;
  name: string;
  slug: string;
  display_order?: number;
  created_at?: string;
}

export async function fetchCategoriesFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<SiteSupabaseCategory[]> {
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('categories')
      .select('id, name, slug, display_order, created_at')
      .order('display_order', { ascending: true });
    if (error) {
      throw formatSiteSupabaseError('Erreur lecture public.categories sur siteSupabase', error);
    }
    if (!Array.isArray(data)) return [];
    return (data as unknown[]).filter(
      (row): row is SiteSupabaseCategory =>
        Boolean(row && typeof row === 'object' && typeof (row as { name?: unknown }).name === 'string')
    );
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatSiteSupabaseError('Erreur réseau lecture public.categories sur siteSupabase', err);
  }
}

/**
 * Enregistre une catégorie sur public.categories (ID UUID strict) :
 * - Si `id` n'est pas un UUID valide, ne l'envoie jamais et fait un lookup/update par `slug` ou insert.
 */
export async function saveCategoryToSiteSupabase(
  category: SiteSupabaseCategory,
  client: SupabaseClient | null = siteSupabase
): Promise<SiteSupabaseCategory> {
  const resolvedClient = assertSiteClient(client);
  const { data, error, failedColumn } = await executeNormalizedSiteUpsert(
    resolvedClient,
    'categories',
    {
      ...(isUuidString(category.id) ? { id: category.id } : {}),
      name: category.name.trim(),
      slug: category.slug.trim().toLowerCase(),
      ...(typeof category.display_order === 'number' && Number.isFinite(category.display_order)
        ? { display_order: Math.floor(category.display_order) }
        : {})
    },
    { onConflict: 'id', lookupKey: 'slug', selectClause: 'id, name, slug, display_order, created_at' }
  );
  if (error) {
    const colHint = failedColumn ? ` (colonne public.categories.${failedColumn})` : '';
    const formatted = formatSiteSupabaseError(`Erreur sauvegarde public.categories${colHint}`, error);
    console.error(`[siteSupabase] public.categories${failedColumn ? `.${failedColumn}` : ''} [${formatted.code || 'UNKNOWN'}] : ${formatted.message}`, error);
    throw formatted;
  }
  if (!data || typeof data !== 'object') {
    throw new SiteSupabaseError(
      'Sauvegarde public.categories non confirmée par Supabase (vérifiez GRANT/RLS).',
      { code: '42501' }
    );
  }
  return data as SiteSupabaseCategory;
}

export async function fetchAcademySettingsFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<AcademyConfig | null> {
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('academy_settings')
      .select('*')
      .eq('id', ACADEMY_SETTINGS_ROW_ID)
      .maybeSingle();
    if (error) {
      throw formatAcademySchemaError('Erreur lecture configuration Académie (public.academy_settings)', error);
    }
    if (data && typeof data === 'object') {
      return rowToAcademyConfig(data as Record<string, unknown>);
    }
    // Repli propre sur public.app_contents (id = 'academy') si la ligne academy_settings n'est pas encore créée
    const appContent = await fetchAppContentFromSiteSupabase('academy', client).catch(() => null);
    if (appContent) {
      return rowToAcademyConfig(appContent);
    }
    return null;
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatAcademySchemaError('Erreur réseau lecture configuration Académie (public.academy_settings)', err);
  }
}

export async function saveAcademySettingsToSiteSupabase(
  config: AcademyConfig,
  client: SupabaseClient | null = siteSupabase
): Promise<{
  synced: boolean;
  missingTable?: boolean;
  config?: AcademyConfig;
  verifiedHeroImageUrl?: string;
}> {
  if (!client) return { synced: false };
  const expectedHeroImageUrl =
    typeof config.heroImageUrl === 'string' && config.heroImageUrl.trim()
      ? config.heroImageUrl.trim()
      : '';
  const payload: Record<string, unknown> = {
    id: ACADEMY_SETTINGS_ROW_ID,
    domains: Array.isArray(config.domains) ? config.domains : DEFAULT_ACADEMY_DOMAINS,
    empty_state_message: typeof config.emptyStateMessage === 'string' ? config.emptyStateMessage : '',
    hero_title: typeof config.heroTitle === 'string' ? config.heroTitle.trim() : DEFAULT_ACADEMY_CONFIG.heroTitle,
    hero_subtitle: typeof config.heroSubtitle === 'string' ? config.heroSubtitle : '',
    hero_image_url: expectedHeroImageUrl || null,
    hero_animation: config.heroAnimation || 'none',
    hero_cta_hidden: !(config.heroCta?.enabled),
    // Champs variables rangés automatiquement dans payload JSONB par normalizeSiteWritePayload :
    hero_cta: config.heroCta || DEFAULT_ACADEMY_CONFIG.heroCta,
    formations_video_url:
      config.formationsVideoUrl && config.formationsVideoUrl.trim() ? config.formationsVideoUrl.trim() : null,
    empty_state_title: typeof config.emptyStateTitle === 'string' ? config.emptyStateTitle : '',
    updated_by: config.updatedBy || null,
    updated_at: config.updatedAt || new Date().toISOString()
  };
  try {
    const { data, error, failedColumn } = await executeNormalizedSiteUpsert(
      client,
      'academy_settings',
      payload,
      {
        onConflict: 'id',
        selectClause: '*',
        protectedKeys: ['id'],
        preserveEmptyKeys: ['hero_subtitle', 'empty_state_message']
      }
    );
    if (error) {
      const colHint = failedColumn ? ` (colonne public.academy_settings.${failedColumn})` : '';
      const formatted = formatAcademySchemaError(`Erreur sauvegarde public.academy_settings${colHint}`, error);
      console.error(`[siteSupabase] public.academy_settings${failedColumn ? `.${failedColumn}` : ''} [${formatted.code || 'UNKNOWN'}] : ${formatted.message}`, error);
      throw formatted;
    }
    if (!data || typeof data !== 'object') {
      throw new SiteSupabaseError(
        'Sauvegarde academy_settings non confirmée par Supabase (aucune ligne retournée — vérifiez les droits GRANT/RLS).',
        { code: '42501' }
      );
    }
    const rawRow = data as Record<string, unknown>;
    const returnedId = typeof rawRow.id === 'string' ? rawRow.id.trim() : '';
    if (returnedId && returnedId !== ACADEMY_SETTINGS_ROW_ID) {
      throw new SiteSupabaseError(
        `Incohérence d’identifiant sur public.academy_settings : attendu « ${ACADEMY_SETTINGS_ROW_ID} », retourné « ${returnedId} ».`,
        { code: 'PERSISTENCE_MISMATCH' }
      );
    }
    const persisted = rowToAcademyConfig(rawRow);
    const persistedHeroUrl = typeof persisted.heroImageUrl === 'string'
      ? persisted.heroImageUrl.trim()
      : '';
    if (!areEquivalentHeroImageUrls(expectedHeroImageUrl, persistedHeroUrl)) {
      throw new SiteSupabaseError(
        `Incohérence de persistance sur public.academy_settings.hero_image_url (ligne id='${ACADEMY_SETTINGS_ROW_ID}') : attendu « ${expectedHeroImageUrl || '(vide)'} », retourné par Supabase « ${persistedHeroUrl || '(vide)'} ».`,
        { code: 'PERSISTENCE_MISMATCH' }
      );
    }
    return {
      synced: true,
      config: {
        ...persisted,
        heroImageUrl: expectedHeroImageUrl || persistedHeroUrl
      },
      verifiedHeroImageUrl: expectedHeroImageUrl || persistedHeroUrl
    };
  } catch (err) {
    if (err instanceof SiteSupabaseError) throw err;
    throw formatAcademySchemaError('Erreur réseau lors de la sauvegarde public.academy_settings', err);
  }
}

export async function saveCourseToSiteSupabase(
  course: Course,
  client: SupabaseClient | null = siteSupabase,
  options?: {
    onSchemaWarning?: (
      message: string,
      skippedColumns: string[],
      columnErrors?: SiteSchemaColumnError[]
    ) => void;
  }
): Promise<Course> {
  const resolvedClient = assertSiteClient(client);
  const rawBase = toSiteSupabaseCoursePayload(course);
  const extendedPayload: Record<string, unknown> = {
    ...rawBase,
    category: typeof course.category === 'string' ? course.category : '',
    description: typeof course.description === 'string' ? course.description : '',
    summary: typeof course.summary === 'string' ? (course.summary.trim() ? course.summary : null) : null,
    currency: course.currency || 'FCFA',
    prerequisites: Array.isArray(course.prerequisites) ? course.prerequisites : [],
    deliverables: Array.isArray(course.deliverables) ? course.deliverables : [],
    cta: course.cta ?? null,
    display_order: typeof course.displayOrder === 'number' && Number.isFinite(course.displayOrder) ? course.displayOrder : 0,
    is_active: course.isActive !== false,
    updated_by: course.updatedBy ?? null,
    updated_at: course.updatedAt || new Date().toISOString()
  };
  try {
    const { data, error, skippedColumns, failedColumn } = await executeNormalizedSiteUpsert(
      resolvedClient,
      'courses',
      extendedPayload,
      {
        onConflict: 'id',
        selectClause: '*',
        preserveEmptyKeys: ['category', 'description'],
        onSchemaWarning: options?.onSchemaWarning
      }
    );

    if (error) {
      const colHint = failedColumn ? ` (colonne public.courses.${failedColumn})` : '';
      const formatted = formatSiteSupabaseError(
        `Erreur enregistrement formation sur public.courses${colHint}`,
        error
      );
      console.error(
        `[siteSupabase] public.courses${failedColumn ? `.${failedColumn}` : ''} [${formatted.code || 'UNKNOWN'}] : ${formatted.message}`,
        error
      );
      throw formatted;
    }
    if (!data) {
      throw new SiteSupabaseError(
        'Enregistrement formation non confirmé par Supabase (aucune ligne retournée — vérifiez les droits GRANT/RLS sur public.courses).',
        { code: '403' }
      );
    }

    const normalized = normalizeSiteSupabaseCourseRow(data);
    return {
      ...(normalized ?? course),
      ...(skippedColumns.includes('summary') ? { summary: course.summary ?? normalized?.summary } : {}),
      ...(skippedColumns.includes('currency') ? { currency: course.currency ?? normalized?.currency } : {}),
      ...(skippedColumns.includes('prerequisites') ? { prerequisites: course.prerequisites ?? normalized?.prerequisites } : {}),
      ...(skippedColumns.includes('deliverables') ? { deliverables: course.deliverables ?? normalized?.deliverables } : {}),
      ...(skippedColumns.includes('cta') ? { cta: course.cta ?? normalized?.cta } : {}),
      ...(skippedColumns.includes('display_order') ? { displayOrder: course.displayOrder ?? normalized?.displayOrder } : {}),
      ...(skippedColumns.includes('is_active') ? { isActive: course.isActive ?? normalized?.isActive } : {}),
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
): Promise<{ alreadyAbsent?: boolean; softDeleted?: boolean }> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { data: deletedRows, error } = await resolvedClient
      .from('courses')
      .delete()
      .eq('id', courseId)
      .select('id');
    if (error) {
      throw formatSiteSupabaseError('Erreur suppression formation sur le site officiel (siteSupabase)', error, {
        operation: 'delete'
      });
    }
    if (Array.isArray(deletedRows) && deletedRows.length > 0) {
      return {};
    }

    // Vérifie si la formation existe encore avant de tenter un soft-delete ou lever une erreur
    const { data: existingRow, error: checkError } = await resolvedClient
      .from('courses')
      .select('id')
      .eq('id', courseId)
      .maybeSingle();

    if (checkError) {
      throw formatSiteSupabaseError(
        'Impossible de vérifier la suppression de la formation sur siteSupabase',
        checkError,
        { operation: 'delete' }
      );
    }

    if (!existingRow) {
      return { alreadyAbsent: true };
    }

    throw new SiteSupabaseError(
      `Suppression définitive refusée par le site officiel (RLS) : formation « ${courseId} » toujours présente sur siteSupabase. Vérifiez GRANT DELETE et les politiques FOR DELETE.`,
      { code: '403' }
    );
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
  const source = mergeRowWithMetadataPayload(raw as Record<string, unknown>);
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

  const targetAmount = Number(source.target ?? source.targetAmount ?? source.target_amount ?? 0) || 0;
  const collectedAmount = Number(source.collectedAmount ?? source.collected_amount ?? 0) || 0;
  const percent =
    typeof source.percent === 'number' && Number.isFinite(source.percent)
      ? source.percent
      : targetAmount > 0
      ? Math.min(100, Math.round((collectedAmount / targetAmount) * 100))
      : 0;
  const resolvedRef =
    typeof source.reference === 'string' && source.reference.trim()
      ? source.reference.trim()
      : typeof source.ref === 'string' && source.ref.trim()
      ? source.ref.trim()
      : `OP-${id.slice(-4)}`;
  const resolvedSector = source.domain ?? source.sector;

  return {
    id,
    ref: resolvedRef,
    title,
    category,
    ...(typeof resolvedSector === 'string' &&
    ['Électronique', 'Électrotechnique', 'Informatique'].includes(resolvedSector)
      ? { sector: resolvedSector as InvestmentProject['sector'] }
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
    ...(typeof (source.closeDate ?? source.close_date) === 'string'
      ? { closeDate: String(source.closeDate ?? source.close_date) }
      : {}),
    ...(typeof source.privilege === 'string' && source.privilege.trim()
      ? { privilege: source.privilege.trim() }
      : {}),
    ...(Number.isFinite(Number(source.cycleNumber ?? source.cycle_number)) &&
    Number(source.cycleNumber ?? source.cycle_number) >= 1
      ? { cycleNumber: Math.floor(Number(source.cycleNumber ?? source.cycle_number)) }
      : {}),
    ...(typeof (source.clauseDigest ?? source.clause_digest) === 'string'
      ? { clauseDigest: String(source.clauseDigest ?? source.clause_digest) }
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

const CORE_SITE_OPERATION_KEYS = new Set(['id', 'title']);
const MAX_SITE_OPERATION_SYNC_ATTEMPTS = 25;
const missingSiteOperationColumns = new Set<string>();

export function clearMissingSiteOperationColumnsCache(): void {
  clearMissingColumnsCache('investment_operations');
}

export interface SaveOperationToSiteSupabaseOptions {
  onSchemaWarning?: (
    message: string,
    skippedColumns: string[],
    columnErrors?: SiteSchemaColumnError[]
  ) => void;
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
  client: SupabaseClient | null = siteSupabase,
  options?: SaveOperationToSiteSupabaseOptions
): Promise<InvestmentProject> {
  const resolvedClient = assertSiteClient(client);
  try {
    const { data, error, skippedColumns, failedColumn } = await executeNormalizedSiteUpsert(
      resolvedClient,
      'investment_operations',
      toSiteSupabaseOperationPayload(project),
      {
        onConflict: 'id',
        lookupKey: 'reference',
        selectClause: '*',
        onSchemaWarning: options?.onSchemaWarning
      }
    );

    if (!error) {
      if (!data) {
        throw new SiteSupabaseError(
          'Enregistrement opération non confirmé par Supabase (aucune ligne retournée — vérifiez les droits GRANT/RLS sur public.investment_operations).',
          { code: '42501' }
        );
      }
      const normalized = normalizeSiteSupabaseOperationRow(data);
      return {
        ...project,
        ...(normalized ?? {}),
        // Conserve toujours l'id local si siteSupabase a attribué son propre UUID (mapping via reference)
        id: isUuidString(project.id) ? (normalized?.id || project.id) : project.id,
        ...(skippedColumns.includes('availableShares') ? { availableShares: project.availableShares } : {}),
        ...(skippedColumns.includes('subscribedShares') ? { subscribedShares: project.subscribedShares } : {}),
        ...(skippedColumns.includes('sharePrice') ? { sharePrice: project.sharePrice } : {}),
        ...(skippedColumns.includes('clauseDigest') ? { clauseDigest: project.clauseDigest } : {}),
        ...(skippedColumns.includes('closeDate') ? { closeDate: project.closeDate } : {}),
        ...(skippedColumns.includes('openDate') ? { openDate: project.openDate } : {}),
        ...(skippedColumns.includes('contractClauseText') ? { contractClauseText: project.contractClauseText } : {}),
        ...(skippedColumns.includes('contractClausePdfUrl') ? { contractClausePdfUrl: project.contractClausePdfUrl } : {}),
        ...(skippedColumns.includes('contractClausePdfName') ? { contractClausePdfName: project.contractClausePdfName } : {}),
        ...(skippedColumns.includes('contractClauseUpdatedAt') ? { contractClauseUpdatedAt: project.contractClauseUpdatedAt } : {}),
        publishedOnWebsite: true
      };
    }

    if (isMissingTableError(error)) {
      const formatted = formatSiteSupabaseError(
        'Table public.investment_operations absente sur siteSupabase',
        error
      );
      const errOut = new SiteSupabaseError(
        `${formatted.message} — Exécutez supabase/migrations/20261223_real_schema_alignment.sql puis NOTIFY pgrst, 'reload schema'; sur siteSupabase.`,
        {
          code: formatted.code || 'PGRST205',
          details: formatted.details,
          hint: formatted.hint
        }
      );
      console.error(
        `[siteSupabase] public.investment_operations [${errOut.code || 'PGRST205'}] : ${errOut.message}`,
        error
      );
      throw errOut;
    }

    if (isPermissionDeniedError(error)) {
      const formatted = formatSiteSupabaseError(
        'Permissions insuffisantes sur public.investment_operations (siteSupabase)',
        error
      );
      console.error(
        `[siteSupabase] public.investment_operations [${formatted.code || '42501'}] : ${formatted.message}`,
        error
      );
      throw formatted;
    }

    const colHint = failedColumn ? ` (colonne public.investment_operations.${failedColumn})` : '';
    const formatted = formatSiteSupabaseError(
      `Erreur enregistrement opération sur public.investment_operations${colHint}`,
      error
    );
    console.error(
      `[siteSupabase] public.investment_operations${failedColumn ? `.${failedColumn}` : ''} [${formatted.code || 'UNKNOWN'}] : ${formatted.message}`,
      error
    );
    throw formatted;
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
  const matchColumn = isUuidString(projectId) ? 'id' : 'reference';
  try {
    const { data: deletedRows, error } = await resolvedClient
      .from('investment_operations')
      .delete()
      .eq(matchColumn, projectId)
      .select('id');
    if (error) {
      throw formatSiteSupabaseError(
        'Erreur suppression opération d’investissement sur le site officiel (siteSupabase)',
        error,
        { operation: 'delete' }
      );
    }
    if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
      const { data: existingRow, error: checkError } = await resolvedClient
        .from('investment_operations')
        .select('id')
        .eq(matchColumn, projectId)
        .maybeSingle();
      if (checkError) {
        throw formatSiteSupabaseError(
          'Impossible de vérifier la suppression de l’opération sur siteSupabase',
          checkError,
          { operation: 'delete' }
        );
      }
      if (!existingRow) return;
      throw new SiteSupabaseError(
        `Suppression refusée par le site officiel (RLS) : opération « ${projectId} » toujours présente sur siteSupabase.`,
        { code: '403' }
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
  const source = mergeRowWithMetadataPayload(raw as Record<string, unknown>);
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

function formatInvestorTableSchemaError(
  table: 'investor_activities' | 'investor_documents',
  context: string,
  err: unknown,
  options: { operation?: 'read' | 'write' | 'delete' } = {}
): SiteSupabaseError {
  if (isMissingTableError(err)) {
    const formatted = formatSiteSupabaseError(
      `Table public.${table} absente sur siteSupabase`,
      err,
      options.operation === 'delete' ? { operation: 'delete' } : undefined
    );
    const errOut = new SiteSupabaseError(
      `${formatted.message} — Exécutez supabase/migrations/20261229_catchup_boutiques_activities_documents.sql puis NOTIFY pgrst, 'reload schema'; dans le SQL Editor de siteSupabase.`,
      {
        code: formatted.code || 'PGRST205',
        details: formatted.details,
        hint: formatted.hint
      }
    );
    console.error(`[siteSupabase] public.${table} [${errOut.code || 'PGRST205'}] : ${errOut.message}`, err);
    return errOut;
  }
  return formatSiteSupabaseError(
    context,
    err,
    options.operation === 'delete' ? { operation: 'delete' } : undefined
  );
}

export async function fetchActivitiesFromSiteSupabase(
  client: SupabaseClient | null = siteSupabase
): Promise<InvestorActivity[]> {
  if (!client) return [];
  try {
    const { data, error } = await client.from('investor_activities').select('*');
    if (error) {
      throw formatInvestorTableSchemaError(
        'investor_activities',
        'Erreur lecture activités investisseurs sur siteSupabase',
        error,
        { operation: 'read' }
      );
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
  try {
    const { data, error } = await executeNormalizedSiteUpsert(
      resolvedClient,
      'investor_activities',
      toSiteSupabaseActivityPayload(activity),
      { onConflict: 'id', selectClause: '*' }
    );

    if (error) {
      throw formatInvestorTableSchemaError(
        'investor_activities',
        'Erreur enregistrement activité investisseur sur le site officiel (siteSupabase)',
        error,
        { operation: 'write' }
      );
    }
    if (!data) {
      throw new SiteSupabaseError(
        'Enregistrement activité non confirmé par Supabase (aucune ligne retournée — vérifiez les droits RLS).',
        { code: '403' }
      );
    }

    const normalized = normalizeSiteSupabaseActivityRow(data);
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
    const { data: deletedRows, error } = await resolvedClient
      .from('investor_activities')
      .delete()
      .eq('id', activityId)
      .select('id');
    if (error) {
      throw formatInvestorTableSchemaError(
        'investor_activities',
        'Erreur suppression activité investisseur sur le site officiel (siteSupabase)',
        error,
        { operation: 'delete' }
      );
    }
    if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
      const { data: existingRow, error: checkError } = await resolvedClient
        .from('investor_activities')
        .select('id')
        .eq('id', activityId)
        .maybeSingle();
      if (checkError) {
        throw formatSiteSupabaseError(
          'Impossible de vérifier la suppression de l’activité sur siteSupabase',
          checkError,
          { operation: 'delete' }
        );
      }
      if (!existingRow) return;
      throw new SiteSupabaseError(
        `Suppression refusée par le site officiel (RLS) : activité « ${activityId} » toujours présente sur siteSupabase.`,
        { code: '403' }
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
  const source = mergeRowWithMetadataPayload(raw as Record<string, unknown>);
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
      throw formatInvestorTableSchemaError(
        'investor_documents',
        'Erreur lecture documents investisseurs sur siteSupabase',
        error,
        { operation: 'read' }
      );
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
  try {
    const { data, error } = await executeNormalizedSiteUpsert(
      resolvedClient,
      'investor_documents',
      toSiteSupabaseDocumentPayload(doc),
      { onConflict: 'id', selectClause: '*' }
    );

    if (error) {
      throw formatInvestorTableSchemaError(
        'investor_documents',
        'Erreur enregistrement document investisseur sur le site officiel (siteSupabase)',
        error,
        { operation: 'write' }
      );
    }
    if (!data) {
      throw new SiteSupabaseError(
        'Enregistrement document non confirmé par Supabase (aucune ligne retournée — vérifiez les droits RLS).',
        { code: '403' }
      );
    }

    const normalized = normalizeSiteSupabaseDocumentRow(data);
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
    const { data: deletedRows, error } = await resolvedClient
      .from('investor_documents')
      .delete()
      .eq('id', docId)
      .select('id');
    if (error) {
      throw formatInvestorTableSchemaError(
        'investor_documents',
        'Erreur suppression document investisseur sur le site officiel (siteSupabase)',
        error,
        { operation: 'delete' }
      );
    }
    if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
      const { data: existingRow, error: checkError } = await resolvedClient
        .from('investor_documents')
        .select('id')
        .eq('id', docId)
        .maybeSingle();
      if (checkError) {
        throw formatSiteSupabaseError(
          'Impossible de vérifier la suppression du document sur siteSupabase',
          checkError,
          { operation: 'delete' }
        );
      }
      if (!existingRow) return;
      throw new SiteSupabaseError(
        `Suppression refusée par le site officiel (RLS) : document « ${docId} » toujours présent sur siteSupabase.`,
        { code: '403' }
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

/* ============================================================================
 * 7. SYNCHRONISATION TEMPS RÉEL (Supabase Realtime postgres_changes)
 * ============================================================================ */

export interface SiteRealtimeChangeEvent {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  id?: string;
  isDeleted?: boolean;
}

export interface SiteRealtimeHandlers {
  onProductsChange?: (event: SiteRealtimeChangeEvent) => void;
  onBoutiquesChange?: (event: SiteRealtimeChangeEvent) => void;
  onCoursesChange?: (event: SiteRealtimeChangeEvent) => void;
  onAcademySettingsChange?: (event: SiteRealtimeChangeEvent) => void;
  onAppContentsChange?: (event: SiteRealtimeChangeEvent) => void;
  onStatusChange?: (status: string, err?: Error) => void;
}

function extractRealtimeEvent(payload: {
  eventType?: string;
  new?: Record<string, unknown> | null;
  old?: Record<string, unknown> | null;
}): SiteRealtimeChangeEvent {
  const rawType = payload.eventType;
  const eventType: SiteRealtimeChangeEvent['eventType'] =
    rawType === 'INSERT' || rawType === 'UPDATE' || rawType === 'DELETE' ? rawType : 'UPDATE';
  const nextRow = payload.new && typeof payload.new === 'object' ? payload.new : null;
  const prevRow = payload.old && typeof payload.old === 'object' ? payload.old : null;
  const idRaw = nextRow?.id ?? prevRow?.id;
  const id = typeof idRaw === 'string' && idRaw.trim() ? idRaw.trim() : undefined;
  const isDeleted =
    eventType === 'DELETE' || (nextRow ? isSoftDeletedRow(nextRow) : false);
  return { eventType, id, isDeleted };
}

let realtimeChannelSeq = 0;

export function subscribeToSiteSupabaseRealtime(
  handlers: SiteRealtimeHandlers,
  client: SupabaseClient | null = siteSupabase
): () => void {
  if (!client || typeof client.channel !== 'function') {
    return () => {};
  }

  realtimeChannelSeq += 1;
  const channelName = `electromen-live-sync-${realtimeChannelSeq}-${Date.now().toString(36)}`;
  let channel: ReturnType<SupabaseClient['channel']> | null = null;

  try {
    channel = client.channel(channelName);

    // Tous les listeners postgres_changes DOIVENT être attachés avant .subscribe()
    if (handlers.onProductsChange) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        (payload) => handlers.onProductsChange?.(extractRealtimeEvent(payload))
      );
    }

    if (handlers.onBoutiquesChange) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'boutiques' },
        (payload) => handlers.onBoutiquesChange?.(extractRealtimeEvent(payload))
      );
    }

    if (handlers.onCoursesChange) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'courses' },
        (payload) => handlers.onCoursesChange?.(extractRealtimeEvent(payload))
      );
    }

    if (handlers.onAcademySettingsChange) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'academy_settings' },
        (payload) => handlers.onAcademySettingsChange?.(extractRealtimeEvent(payload))
      );
    }

    if (handlers.onAppContentsChange) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_contents' },
        (payload) => handlers.onAppContentsChange?.(extractRealtimeEvent(payload))
      );
    }

    channel.subscribe((status, err) => {
      try {
        handlers.onStatusChange?.(status, err);
      } catch {
        // Ignore handler callback errors
      }
    });
  } catch (err) {
    console.warn('[siteSupabase] Échec initialisation Realtime :', err);
    if (channel) {
      try {
        void client.removeChannel(channel);
      } catch {
        // Ignore teardown errors
      }
      channel = null;
    }
    try {
      handlers.onStatusChange?.(
        'CHANNEL_ERROR',
        err instanceof Error ? err : new Error(String(err))
      );
    } catch {
      // Ignore callback error
    }
    return () => {};
  }

  const activeChannel = channel;
  return () => {
    try {
      if (activeChannel) {
        void client.removeChannel(activeChannel);
      }
    } catch {
      // Ignore teardown errors
    }
  };
}

export interface SiteSupabaseTableDiagnostic {
  table: string;
  status: 'ok' | 'missing' | 'rls' | 'error';
  code?: string;
  count?: number | null;
  message?: string;
}

const CORE_SITE_TABLES = [
  'boutiques',
  'products',
  'courses',
  'investment_operations',
  'investor_activities',
  'investor_documents',
  'app_contents',
  'academy_settings'
] as const;

export async function diagnoseSiteSupabaseTables(
  client: SupabaseClient | null = siteSupabase
): Promise<SiteSupabaseTableDiagnostic[]> {
  if (!client) {
    return CORE_SITE_TABLES.map((table) => ({
      table,
      status: 'error',
      code: 'UNCONFIGURED',
      message: 'VITE_SITE_SUPABASE_URL / VITE_SITE_SUPABASE_ANON_KEY non configurés.'
    }));
  }

  return Promise.all(
    CORE_SITE_TABLES.map(async (table): Promise<SiteSupabaseTableDiagnostic> => {
      try {
        const { count, error } = await client
          .from(table)
          .select('*', { count: 'exact', head: true });
        if (error) {
          const code = typeof error.code === 'string' ? error.code : undefined;
          const message = typeof error.message === 'string' ? error.message : 'Erreur Supabase';
          if (code === 'PGRST205' || code === '42P01') {
            return {
              table,
              status: 'missing',
              code: code || 'PGRST205',
              message: `${message} — Exécutez la migration SQL puis NOTIFY pgrst, 'reload schema';`
            };
          }
          if (code === '42501' || /permission denied|row-level security/i.test(message)) {
            return {
              table,
              status: 'rls',
              code: code || '42501',
              message: `${message} — Vérifiez les GRANT et politiques RLS sur public.${table}.`
            };
          }
          return { table, status: 'error', code, message };
        }
        return { table, status: 'ok', count: typeof count === 'number' ? count : null };
      } catch (err) {
        return {
          table,
          status: 'error',
          code: 'NETWORK',
          message: err instanceof Error ? err.message : 'Erreur réseau'
        };
      }
    })
  );
}

