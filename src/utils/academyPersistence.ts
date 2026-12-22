import {
  DEFAULT_ACADEMY_CONFIG,
  DEFAULT_ACADEMY_DOMAINS,
  type AcademyConfig,
  type AcademyDomainConfig
} from '../data/mockData.ts';

export interface AcademySaveOptions {
  clearHeroImage?: boolean;
}

export interface AcademySaveResult {
  siteSynced?: boolean;
  missingSiteTable?: boolean;
  siteError?: string;
  verifiedHeroImageUrl?: string;
  savedConfig?: AcademyConfig;
}

export interface AcademySchemaDiagnostic {
  isMissingSchema: boolean;
  code?: string;
  table?: string;
  column?: string;
  message: string;
}

/**
 * Parse an ISO date string safely into epoch milliseconds (0 if absent/invalid).
 */
export function parseAcademyTimestamp(iso?: string | null): number {
  if (typeof iso !== 'string' || !iso.trim()) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export const ACADEMY_SETTINGS_ROW_ID = 'default';

export function normalizeAcademyHeroImageUrl(raw?: string | null): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Compare two Hero image URLs safely:
 * - Both empty -> equivalent
 * - Exact trimmed match -> equivalent
 * - Same HTTP(S) origin/pathname/search/hash after canonical URL parsing -> equivalent
 * - Any genuinely different path, query, filename, or empty vs non-empty -> NOT equivalent
 */
export function areEquivalentHeroImageUrls(a?: string | null, b?: string | null): boolean {
  const cleanA = normalizeAcademyHeroImageUrl(a);
  const cleanB = normalizeAcademyHeroImageUrl(b);
  if (cleanA === cleanB) return true;
  if (!cleanA || !cleanB) return false;
  try {
    const urlA = new URL(cleanA);
    const urlB = new URL(cleanB);
    if (urlA.protocol !== 'http:' && urlA.protocol !== 'https:') return false;
    if (urlB.protocol !== 'http:' && urlB.protocol !== 'https:') return false;
    return urlA.toString() === urlB.toString();
  } catch {
    return false;
  }
}

function normalizeDomainsForComparison(domains?: AcademyDomainConfig[]): AcademyDomainConfig[] {
  if (!Array.isArray(domains) || domains.length === 0) return DEFAULT_ACADEMY_DOMAINS;
  return domains.map((d) => ({
    id: d.id,
    label: d.label || '',
    description: d.description || '',
    isActive: d.isActive !== false,
    categories: Array.isArray(d.categories) ? [...d.categories] : []
  }));
}

/**
 * Compute a deterministic content signature for all editable Academy settings,
 * excluding volatile audit metadata (`updatedAt`, `updatedBy`).
 */
export function getAcademyConfigSignature(config?: Partial<AcademyConfig> | null): string {
  const safe = config || {};
  return JSON.stringify({
    heroTitle: typeof safe.heroTitle === 'string' ? safe.heroTitle.trim() : DEFAULT_ACADEMY_CONFIG.heroTitle,
    heroSubtitle: typeof safe.heroSubtitle === 'string' ? safe.heroSubtitle : DEFAULT_ACADEMY_CONFIG.heroSubtitle,
    heroImageUrl: normalizeAcademyHeroImageUrl(safe.heroImageUrl),
    heroAnimation: safe.heroAnimation || DEFAULT_ACADEMY_CONFIG.heroAnimation,
    heroCta: {
      enabled: Boolean(safe.heroCta?.enabled),
      label: safe.heroCta?.label || 'Découvrir nos formations',
      actionType: safe.heroCta?.actionType || 'whatsapp',
      targetUrl: (safe.heroCta?.targetUrl || '').trim(),
      whatsappNumber: (safe.heroCta?.whatsappNumber || '').trim() || '+22667314605',
      whatsappMessage: (safe.heroCta?.whatsappMessage || '').trim()
    },
    domains: normalizeDomainsForComparison(safe.domains),
    emptyStateTitle:
      typeof safe.emptyStateTitle === 'string'
        ? safe.emptyStateTitle
        : DEFAULT_ACADEMY_CONFIG.emptyStateTitle || '',
    emptyStateMessage:
      typeof safe.emptyStateMessage === 'string'
        ? safe.emptyStateMessage
        : DEFAULT_ACADEMY_CONFIG.emptyStateMessage || ''
  });
}

export interface MergeAcademyOptions {
  source: 'save' | 'poll' | 'realtime' | 'bootstrap';
  allowClearHeroImage?: boolean;
}

/**
 * Monotonic, non-destructive merge of Academy configuration updates.
 * Guarantees that:
 * - An older snapshot (by `updatedAt`) never overwrites a newer one during polling,
 *   bootstrap, or Realtime sync.
 * - A non-empty `heroImageUrl` is never silently cleared by an empty/stale payload
 *   unless the user explicitly requested removal (`source === 'save'` with
 *   `allowClearHeroImage === true`).
 * - Valid non-empty `domains` are preserved when an incoming payload omits them.
 */
export function mergeAcademyConfigByRecency(
  current: AcademyConfig | null | undefined,
  incoming: Partial<AcademyConfig> | null | undefined,
  options: MergeAcademyOptions
): AcademyConfig {
  const baseCurrent: AcademyConfig = {
    ...DEFAULT_ACADEMY_CONFIG,
    ...(current || {})
  };
  if (!incoming || typeof incoming !== 'object') {
    return baseCurrent;
  }

  const currentTs = parseAcademyTimestamp(baseCurrent.updatedAt);
  const incomingTs = parseAcademyTimestamp(incoming.updatedAt);
  const currentImg = normalizeAcademyHeroImageUrl(baseCurrent.heroImageUrl);
  const hasIncomingImgProp = Object.prototype.hasOwnProperty.call(incoming, 'heroImageUrl');
  const incomingImg = hasIncomingImgProp ? normalizeAcademyHeroImageUrl(incoming.heroImageUrl) : undefined;

  if (options.source === 'save') {
    const resolvedHeroImageUrl =
      options.allowClearHeroImage === true
        ? ''
        : incomingImg !== undefined && incomingImg !== ''
        ? incomingImg
        : hasIncomingImgProp && incomingImg === '' && !currentImg
        ? ''
        : currentImg;

    return {
      ...baseCurrent,
      ...incoming,
      heroImageUrl: resolvedHeroImageUrl,
      domains:
        Array.isArray(incoming.domains) && incoming.domains.length > 0
          ? incoming.domains
          : baseCurrent.domains || DEFAULT_ACADEMY_DOMAINS
    };
  }

  // Never let an older timestamp overwrite a newer persisted state
  if (currentTs > 0 && incomingTs > 0 && incomingTs < currentTs) {
    return baseCurrent;
  }

  // If current has a timestamped saved state and incoming has no timestamp at all,
  // avoid silently wiping non-empty fields with an unversioned fallback payload
  if (currentTs > 0 && incomingTs === 0 && currentImg && !incomingImg) {
    return baseCurrent;
  }

  // Never silently wipe a non-empty Hero poster on poll/realtime/bootstrap unless
  // incoming is strictly newer AND explicitly carries a valid non-empty URL or
  // explicit newer server state confirmed removal via updatedAt > currentTs.
  let resolvedHeroImageUrl = currentImg;
  if (incomingImg !== undefined) {
    if (incomingImg.length > 0) {
      resolvedHeroImageUrl = incomingImg;
    } else if (!currentImg) {
      resolvedHeroImageUrl = '';
    } else if (incomingTs > currentTs && currentTs > 0) {
      // Strictly newer server commit intentionally cleared the image
      resolvedHeroImageUrl = '';
    }
  }

  return {
    ...baseCurrent,
    ...incoming,
    heroImageUrl: resolvedHeroImageUrl,
    domains:
      Array.isArray(incoming.domains) && incoming.domains.length > 0
        ? incoming.domains
        : baseCurrent.domains || DEFAULT_ACADEMY_DOMAINS
  };
}

/**
 * Inspect Supabase / PostgREST errors for missing tables or columns so we can
 * report exact diagnostics instead of silently returning null / fake success.
 */
export function extractAcademySchemaDiagnostic(err: unknown): AcademySchemaDiagnostic {
  const rec = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : undefined;
  const message =
    err instanceof Error && err.message
      ? err.message
      : typeof rec.message === 'string' && rec.message.trim()
      ? rec.message.trim()
      : 'Erreur de schéma Supabase inconnue';
  const lower = message.toLowerCase();

  const isMissingSchema =
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === '42P01' ||
    lower.includes('could not find the') ||
    lower.includes('does not exist');

  let column: string | undefined;
  const colMatch =
    message.match(/could not find the ['"]([^'"]+)['"] column of ['"]([^'"]+)['"]/i) ||
    message.match(/column\s+(?:[a-z0-9_]+\.)?["']?([a-z0-9_]+)["']?\s+does not exist/i);
  if (colMatch?.[1]) {
    column = colMatch[1];
  }

  let table: string | undefined;
  const tblMatch =
    message.match(/['"][^'"]+['"]\s+column\s+of\s+['"]([^'"]+)['"]/i) ||
    message.match(/column\s+['"][^'"]+['"]\s+of\s+['"]([^'"]+)['"]/i) ||
    message.match(/could not find the table ['"]([^'"]+)['"]/i) ||
    message.match(/relation\s+["']?([a-z0-9_.]+)["']?\s+does not exist/i);
  if (tblMatch?.[1]) {
    table = tblMatch[1];
  }

  return {
    isMissingSchema,
    code,
    table,
    column,
    message
  };
}

/**
 * Merge incoming rows (from Realtime or polling) into the current local list
 * without ever rolling back a row whose local `updatedAt` timestamp is strictly
 * newer than the incoming row's `updatedAt`.
 */
export function mergeRowsByUpdatedAt<T extends { id: string; updatedAt?: string }>(
  current: T[],
  incoming: T[]
): T[] {
  if (!Array.isArray(current) || current.length === 0) return incoming;
  const currentById = new Map<string, T>();
  for (const row of current) {
    if (row && typeof row.id === 'string') {
      currentById.set(row.id, row);
    }
  }
  return incoming.map((inc) => {
    const existing = currentById.get(inc.id);
    if (!existing) return inc;
    const existingTs = parseAcademyTimestamp(existing.updatedAt);
    const incomingTs = parseAcademyTimestamp(inc.updatedAt);
    if (existingTs > 0 && incomingTs > 0 && incomingTs < existingTs) {
      return existing;
    }
    return inc;
  });
}

