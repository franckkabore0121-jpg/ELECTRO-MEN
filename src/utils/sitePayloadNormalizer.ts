import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Registre unique aligné STRICTEMENT sur le schéma réel de siteSupabase
 * (d'après le résultat information_schema.columns) :
 *
 * - academy_settings      : id, domains, updated_at, empty_state_message
 *                           (+ hero_title, hero_subtitle, hero_image_url, hero_animation, hero_cta_hidden, payload)
 * - app_contents          : id, section, payload, updated_at
 * - categories            : id (uuid), name, slug, display_order, created_at
 * - courses               : id, title, description, domain, category, price, duration
 *                           (+ payload, updated_at)
 * - investment_operations : id (uuid), title, reference, domain, category, status, target
 *                           (+ payload, updated_at)
 * - products              : id (uuid), sku, name, brand, category_id (uuid), price_fcfa
 *
 * Tout champ variable hors colonnes SQL réelles (ex: accessUrl, subscribedShares,
 * hero_cta, formations_video_url, syllabus, offers, etc.) est automatiquement rangé
 * dans la colonne JSONB `payload` (si la table en dispose) au lieu de provoquer PGRST204 / 400.
 */
export interface SiteTableSchemaSpec {
  readonly columns: readonly string[];
  readonly requiredColumns: readonly string[];
  readonly metadataColumn?: 'payload';
  readonly uuidColumns?: readonly string[];
  readonly aliases?: Readonly<Record<string, string>>;
  readonly preserveEmptyKeys?: readonly string[];
}

export const SITE_SUPABASE_TABLE_SCHEMAS = {
  academy_settings: {
    columns: [
      'id',
      'domains',
      'updated_at',
      'empty_state_message',
      'hero_title',
      'hero_subtitle',
      'hero_image_url',
      'hero_animation',
      'hero_cta_hidden',
      'payload'
    ],
    requiredColumns: ['id'],
    metadataColumn: 'payload',
    aliases: {
      heroTitle: 'hero_title',
      heroSubtitle: 'hero_subtitle',
      heroImageUrl: 'hero_image_url',
      heroAnimation: 'hero_animation',
      heroCtaHidden: 'hero_cta_hidden',
      emptyStateMessage: 'empty_state_message',
      updatedAt: 'updated_at'
    },
    preserveEmptyKeys: ['hero_subtitle', 'empty_state_message']
  },
  app_contents: {
    columns: ['id', 'section', 'payload', 'updated_at'],
    requiredColumns: ['id'],
    metadataColumn: 'payload',
    aliases: {
      updatedAt: 'updated_at'
    }
  },
  categories: {
    columns: ['id', 'name', 'slug', 'display_order', 'created_at'],
    requiredColumns: ['name', 'slug'],
    uuidColumns: ['id'],
    aliases: {
      displayOrder: 'display_order',
      createdAt: 'created_at'
    }
  },
  courses: {
    columns: [
      'id',
      'title',
      'description',
      'domain',
      'category',
      'price',
      'duration',
      'payload',
      'updated_at'
    ],
    requiredColumns: ['id', 'title'],
    metadataColumn: 'payload',
    aliases: {
      updatedAt: 'updated_at'
    },
    preserveEmptyKeys: ['category', 'description']
  },
  investment_operations: {
    columns: [
      'id',
      'title',
      'reference',
      'domain',
      'category',
      'status',
      'target',
      'payload',
      'updated_at'
    ],
    requiredColumns: ['title'],
    metadataColumn: 'payload',
    uuidColumns: ['id'],
    aliases: {
      ref: 'reference',
      sector: 'domain',
      targetAmount: 'target',
      target_amount: 'target',
      updatedAt: 'updated_at'
    }
  },
  products: {
    columns: ['id', 'sku', 'name', 'brand', 'category_id', 'price_fcfa'],
    requiredColumns: ['sku', 'name'],
    uuidColumns: ['id', 'category_id'],
    aliases: {
      ref: 'sku',
      price: 'price_fcfa',
      categoryId: 'category_id'
    }
  },
  boutiques: {
    columns: [
      'id',
      'slug',
      'name',
      'category',
      'categoryLabel',
      'location',
      'country',
      'countryCode',
      'flag',
      'activities',
      'tabId',
      'status',
      'logoUrl',
      'phone',
      'payload',
      'updatedAt',
      'is_deleted',
      'deleted_at'
    ],
    requiredColumns: ['name'],
    uuidColumns: ['id'],
    metadataColumn: 'payload',
    aliases: {
      category_label: 'categoryLabel',
      country_code: 'countryCode',
      tab_id: 'tabId',
      logo_url: 'logoUrl',
      updated_at: 'updatedAt'
    },
    preserveEmptyKeys: ['location', 'country', 'countryCode', 'flag', 'activities']
  },
  investor_activities: {
    columns: [
      'id',
      'title',
      'description',
      'sector',
      'badge',
      'imageUrl',
      'date',
      'payload',
      'updatedAt'
    ],
    requiredColumns: ['id', 'title'],
    metadataColumn: 'payload',
    aliases: {
      desc: 'description',
      image_url: 'imageUrl',
      photoUrl: 'imageUrl',
      photo_url: 'imageUrl',
      updated_at: 'updatedAt'
    },
    preserveEmptyKeys: ['description']
  },
  investor_documents: {
    columns: [
      'id',
      'title',
      'description',
      'format',
      'size',
      'url',
      'date',
      'payload',
      'updatedAt'
    ],
    requiredColumns: ['id', 'title'],
    metadataColumn: 'payload',
    aliases: {
      desc: 'description',
      fileUrl: 'url',
      file_url: 'url',
      updated_at: 'updatedAt'
    }
  }
} as const satisfies Record<string, SiteTableSchemaSpec>;

export type SiteManagedTableName = keyof typeof SITE_SUPABASE_TABLE_SCHEMAS;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidString(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isSerializableValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value) || isPlainObject(value)) {
    try {
      JSON.stringify(value);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Fusionne les métadonnées stockées dans la colonne JSONB `payload`
 * avec les colonnes SQL de premier niveau (les colonnes SQL explicites non nulles priment).
 */
export function mergeRowWithMetadataPayload(raw: Record<string, unknown>): Record<string, unknown> {
  if (!isPlainObject(raw.payload)) return raw;
  const merged: Record<string, unknown> = { ...raw.payload };
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'payload') continue;
    if (v !== undefined && v !== null) {
      merged[k] = v;
    } else if (!(k in merged)) {
      merged[k] = v;
    }
  }
  return merged;
}

export interface NormalizeSitePayloadOptions {
  preserveEmptyKeys?: readonly string[];
  allowEmptyStrings?: boolean;
  /** Colonnes déjà détectées comme absentes sur la base distante (redirigées vers `payload` JSONB). */
  knownMissingColumns?: ReadonlySet<string>;
}

export interface NormalizeSitePayloadResult {
  payload: Record<string, unknown>;
  extraMetadata: Record<string, unknown>;
  strippedKeys: string[];
  packedKeys: string[];
}

export function extractMissingColumnFromPostgrestError(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { message?: unknown; details?: unknown; hint?: unknown };
  const msg = [errObj.message, errObj.details, errObj.hint]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const m1 = msg.match(/Could not find the '([^']+)' column/i);
  if (m1?.[1]) return m1[1].trim();
  const m2 = msg.match(/Could not find the "([^"]+)" column/i);
  if (m2?.[1]) return m2[1].trim();
  const m3 = msg.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (m3?.[1]) return m3[1].trim();
  const m4 = msg.match(/column ([A-Za-z0-9_]+) does not exist/i);
  if (m4?.[1]) return m4[1].trim();
  return null;
}

export function isPostgrestMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as { code?: unknown; message?: unknown };
  const code = String(rec.code || '');
  const msg = String(rec.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    (msg.includes('could not find the') && msg.includes('column')) ||
    (msg.includes('column') && msg.includes('does not exist'))
  );
}

export function isPostgrestMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as { code?: unknown; message?: unknown };
  const code = String(rec.code || '');
  const msg = String(rec.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

export function isPostgrestPermissionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as { code?: unknown; message?: unknown };
  const code = String(rec.code || '');
  const msg = String(rec.message || '').toLowerCase();
  return (
    code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security policy')
  );
}

function findKeyInsensitive(obj: Record<string, unknown>, target: string): string | null {
  if (Object.prototype.hasOwnProperty.call(obj, target)) return target;
  const lower = target.toLowerCase();
  return Object.keys(obj).find((k) => k.toLowerCase() === lower) ?? null;
}

/**
 * Helper unique de normalisation et filtrage avant `.insert()` / `.upsert()` / `.update()`
 * vers siteSupabase :
 * - Mappe les alias (ex: `ref` -> `reference`, `sector` -> `domain`, `targetAmount` -> `target`).
 * - N'envoie QUE les colonnes SQL existantes de la table cible.
 * - Ignore tout `id` / `category_id` non-UUID sur les tables typées UUID (en gardant
 *   la clé métier dans `payload` JSONB si disponible).
 * - Range automatiquement tous les champs variables (ex: `accessUrl`, `subscribedShares`,
 *   `hero_cta`, `syllabus`, `offers`) dans `payload` JSONB.
 */
export function normalizeSiteWritePayload(
  table: SiteManagedTableName,
  raw: Record<string, unknown>,
  options: NormalizeSitePayloadOptions = {}
): NormalizeSitePayloadResult {
  const spec: SiteTableSchemaSpec = SITE_SUPABASE_TABLE_SCHEMAS[table];
  const allowedSet = new Set<string>(spec.columns);
  const preserveEmptySet = new Set<string>([
    ...(spec.preserveEmptyKeys || []),
    ...(options.preserveEmptyKeys || [])
  ]);
  const uuidSet = new Set<string>(spec.uuidColumns || []);
  const aliases = spec.aliases || {};
  const missingSet = options.knownMissingColumns;

  const payload: Record<string, unknown> = {};
  const extraMetadata: Record<string, unknown> = {};
  const strippedKeys: string[] = [];
  const packedKeys: string[] = [];

  if (isPlainObject(raw.payload)) {
    for (const [mk, mv] of Object.entries(raw.payload)) {
      if (mv !== undefined && isSerializableValue(mv)) {
        extraMetadata[mk] = mv;
      }
    }
  }

  for (const [rawKey, value] of Object.entries(raw)) {
    if (rawKey === 'payload') continue;
    if (value === undefined) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) {
      strippedKeys.push(rawKey);
      continue;
    }

    const mappedKey = aliases[rawKey] ?? rawKey;
    const allowEmpty =
      options.allowEmptyStrings === true ||
      preserveEmptySet.has(mappedKey) ||
      preserveEmptySet.has(rawKey);
    if (value === '' && !allowEmpty) {
      continue;
    }

    if (!isSerializableValue(value)) {
      strippedKeys.push(rawKey);
      continue;
    }

    // Protection stricte des colonnes UUID (ex: investment_operations.id, categories.id, products.id, boutiques.id)
    if (uuidSet.has(mappedKey) || (mappedKey.toLowerCase().endsWith('_id') && value !== null && !isUuidString(value))) {
      if (value === null || !isUuidString(value)) {
        if (spec.metadataColumn && rawKey === 'id' && value !== null && String(value).trim()) {
          const slugValue = String(value).trim();
          extraMetadata.legacy_id = slugValue;
          if (!extraMetadata.slug) extraMetadata.slug = slugValue;
          packedKeys.push('legacy_id');
        } else if (spec.metadataColumn && value !== null && String(value).trim()) {
          extraMetadata[`legacy_${rawKey}`] = String(value).trim();
          packedKeys.push(`legacy_${rawKey}`);
        }
        strippedKeys.push(rawKey);
        continue;
      }
    }

    const isKnownMissing = Boolean(
      missingSet && (missingSet.has(mappedKey) || missingSet.has(rawKey))
    );

    if (allowedSet.has(mappedKey) && !isKnownMissing) {
      if (rawKey !== mappedKey && Object.prototype.hasOwnProperty.call(payload, mappedKey)) {
        continue;
      }
      payload[mappedKey] = value;
    } else if (spec.metadataColumn) {
      extraMetadata[rawKey] = value;
      packedKeys.push(rawKey);
    } else {
      strippedKeys.push(rawKey);
    }
  }

  const hasExtraMetadata = Object.keys(extraMetadata).length > 0;
  const metadataColMissing = Boolean(
    spec.metadataColumn && missingSet && missingSet.has(spec.metadataColumn)
  );
  if (spec.metadataColumn && hasExtraMetadata && !metadataColMissing) {
    payload[spec.metadataColumn] = extraMetadata;
  }

  return {
    payload,
    extraMetadata,
    strippedKeys,
    packedKeys
  };
}

const missingColumnsCache = new Map<SiteManagedTableName, Set<string>>();

export function getMissingColumnsCache(table?: SiteManagedTableName): string[] {
  if (table) {
    return Array.from(missingColumnsCache.get(table) || []);
  }
  const all: string[] = [];
  for (const [tbl, set] of missingColumnsCache.entries()) {
    for (const col of set) all.push(`${tbl}.${col}`);
  }
  return all;
}

export function clearMissingColumnsCache(table?: SiteManagedTableName): void {
  if (table) {
    missingColumnsCache.delete(table);
  } else {
    missingColumnsCache.clear();
  }
}

export interface SiteSchemaColumnError {
  table: SiteManagedTableName;
  column: string;
  code: string;
  message: string;
  details?: string;
  hint?: string;
}

export interface ExecuteNormalizedSiteUpsertOptions extends NormalizeSitePayloadOptions {
  onConflict?: string;
  selectClause?: string;
  maxAttempts?: number;
  /** Clés à ne jamais retirer ni déplacer en cas de PGRST204. */
  protectedKeys?: readonly string[];
  /** Colonne métier pour retrouver/mettre à jour une ligne lorsque `id` n'est pas un UUID (ex: `reference`, `slug`). */
  lookupKey?: string;
  onSchemaWarning?: (
    message: string,
    skippedColumns: string[],
    columnErrors?: SiteSchemaColumnError[]
  ) => void;
}

export interface ExecuteNormalizedSiteUpsertResult {
  data: unknown;
  error: unknown;
  skippedColumns: string[];
  packedIntoPayload: string[];
  attempts: number;
  operation: 'upsert' | 'insert' | 'update';
  table: SiteManagedTableName;
  failedColumn?: string;
  lastErrorCode?: string;
  columnErrors: SiteSchemaColumnError[];
}

function readErrorMeta(error: unknown): {
  code: string;
  message: string;
  details?: string;
  hint?: string;
} {
  if (!error || typeof error !== 'object') {
    return { code: 'UNKNOWN', message: String(error ?? 'Erreur Supabase inconnue') };
  }
  const rec = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : 'UNKNOWN';
  const message =
    typeof rec.message === 'string' && rec.message.trim()
      ? rec.message.trim()
      : 'Erreur Supabase sans message';
  const details = typeof rec.details === 'string' && rec.details.trim() ? rec.details.trim() : undefined;
  const hint = typeof rec.hint === 'string' && rec.hint.trim() ? rec.hint.trim() : undefined;
  return { code, message, details, hint };
}

async function runSingleWriteAttempt(
  client: SupabaseClient,
  table: SiteManagedTableName,
  workingPayload: Record<string, unknown>,
  mode: { kind: 'upsert'; onConflict: string } | { kind: 'update'; column: string; value: string } | { kind: 'insert' },
  selectClause: string
): Promise<{ data: unknown; error: unknown }> {
  const tableRef = client.from(table);
  if (mode.kind === 'update') {
    return tableRef.update(workingPayload).eq(mode.column, mode.value).select(selectClause).maybeSingle();
  }
  if (mode.kind === 'insert') {
    return tableRef.insert(workingPayload).select(selectClause).maybeSingle();
  }
  return tableRef.upsert(workingPayload, { onConflict: mode.onConflict }).select(selectClause).maybeSingle();
}

/**
 * Exécute une écriture normalisée (`.upsert()` / `.update()` / `.insert()`) vers siteSupabase :
 * - Filtre strictement les colonnes existantes et range le reste dans `payload` JSONB.
 * - Pour les tables à ID UUID (`investment_operations`, `categories`) : si `id` n'est pas un UUID,
 *   cherche une ligne existante par `lookupKey` (`reference` ou `slug`) puis fait `UPDATE` ou `INSERT`
 *   sans jamais envoyer d'ID non-UUID à PostgreSQL.
 * - Si PostgREST retourne `PGRST204` pour une colonne pas encore ajoutée, la déplace dans `payload` JSONB
 *   et retente automatiquement en conservant le code exact, le message Supabase et `public.<table>.<colonne>`.
 */
export async function executeNormalizedSiteUpsert(
  client: SupabaseClient,
  table: SiteManagedTableName,
  rawPayload: Record<string, unknown>,
  options: ExecuteNormalizedSiteUpsertOptions = {}
): Promise<ExecuteNormalizedSiteUpsertResult> {
  const spec: SiteTableSchemaSpec = SITE_SUPABASE_TABLE_SCHEMAS[table];
  let tableMissingSet = missingColumnsCache.get(table);
  if (!tableMissingSet) {
    tableMissingSet = new Set<string>();
    missingColumnsCache.set(table, tableMissingSet);
  }

  const protectedSet = new Set<string>([
    ...spec.requiredColumns,
    ...(options.protectedKeys || [])
  ]);

  const combinedMissing = new Set<string>(tableMissingSet);
  if (options.knownMissingColumns) {
    for (const c of options.knownMissingColumns) combinedMissing.add(c);
  }

  const { payload: workingPayload, extraMetadata, packedKeys } = normalizeSiteWritePayload(
    table,
    rawPayload,
    {
      preserveEmptyKeys: options.preserveEmptyKeys,
      allowEmptyStrings: options.allowEmptyStrings,
      knownMissingColumns: combinedMissing
    }
  );

  const skippedColumnsSet = new Set<string>();
  const packedIntoPayloadSet = new Set<string>(packedKeys);
  const columnErrors: SiteSchemaColumnError[] = [];
  const metadataObj: Record<string, unknown> = { ...extraMetadata };
  const onConflict = options.onConflict ?? 'id';
  const selectClause = options.selectClause ?? '*';
  const maxAttempts = options.maxAttempts ?? 25;
  const seenErrors = new Set<string>();

  const tableUsesUuidId = Boolean(spec.uuidColumns && spec.uuidColumns.includes('id'));
  const hasValidId = isUuidString(workingPayload.id);
  let writeMode:
    | { kind: 'upsert'; onConflict: string }
    | { kind: 'update'; column: string; value: string }
    | { kind: 'insert' } = { kind: 'upsert', onConflict };

  if (tableUsesUuidId && !hasValidId) {
    const lookupCol = options.lookupKey;
    const lookupVal = lookupCol && typeof workingPayload[lookupCol] === 'string'
      ? (workingPayload[lookupCol] as string).trim()
      : '';
    let existingId: string | null = null;
    if (lookupCol && lookupVal) {
      try {
        const lookupRes = await client
          .from(table)
          .select('id')
          .eq(lookupCol, lookupVal)
          .maybeSingle();
        if (!lookupRes.error && lookupRes.data && typeof lookupRes.data === 'object') {
          const foundId = (lookupRes.data as { id?: unknown }).id;
          if (isUuidString(foundId)) {
            existingId = foundId;
          }
        }
      } catch {
        // Ignore lookup failures and fall back to insert/upsert error reporting
      }
    }
    if (existingId) {
      writeMode = { kind: 'update', column: 'id', value: existingId };
    } else {
      delete workingPayload.id;
      writeMode = { kind: 'insert' };
    }
  }

  for (const col of combinedMissing) {
    if (protectedSet.has(col)) continue;
    const rawMatched = findKeyInsensitive(rawPayload, col);
    if (rawMatched && rawPayload[rawMatched] !== undefined) {
      skippedColumnsSet.add(rawMatched);
    }
  }

  let lastError: unknown = null;
  let lastErrorCode: string | undefined;
  let failedColumn: string | undefined;
  let attempts = 0;

  for (let i = 0; i < maxAttempts; i += 1) {
    attempts += 1;
    const { data, error } = await runSingleWriteAttempt(
      client,
      table,
      workingPayload,
      writeMode,
      selectClause
    );

    if (!error) {
      const skippedColumns = Array.from(skippedColumnsSet);
      if (skippedColumns.length > 0) {
        const qualifiedCols = skippedColumns.map((c) => `public.${table}.${c}`).join(', ');
        const diagDetails = columnErrors
          .map((entry) => `[${entry.code}] public.${entry.table}.${entry.column} : ${entry.message}`)
          .join(' | ');
        const fallbackCode = lastErrorCode || 'PGRST204';
        const msg = diagDetails
          ? `Synchronisation partielle sur public.${table} (siteSupabase) — ${diagDetails}. Colonne(s) déplacée(s) dans payload JSONB ou ignorée(s) (${qualifiedCols}). Exécutez supabase/migrations/20261223_real_schema_alignment.sql puis NOTIFY pgrst, 'reload schema'; sur siteSupabase.`
          : `Synchronisation partielle sur public.${table} (siteSupabase) [${fallbackCode}] : colonne(s) déjà en cache absente(s) déplacée(s) dans payload JSONB ou ignorée(s) (${qualifiedCols}). Exécutez supabase/migrations/20261223_real_schema_alignment.sql puis NOTIFY pgrst, 'reload schema'; sur siteSupabase.`;
        console.warn(`[siteSupabase] public.${table} [${fallbackCode}] ${msg}`, {
          table: `public.${table}`,
          operation: writeMode.kind,
          skippedColumns,
          columnErrors
        });
        options.onSchemaWarning?.(msg, skippedColumns, columnErrors);
      }
      return {
        data,
        error: null,
        skippedColumns,
        packedIntoPayload: Array.from(packedIntoPayloadSet),
        attempts,
        operation: writeMode.kind,
        table,
        lastErrorCode,
        columnErrors
      };
    }

    lastError = error;
    const meta = readErrorMeta(error);
    lastErrorCode = meta.code;

    if (isPostgrestMissingTableError(error) || isPostgrestPermissionError(error)) {
      console.error(`[siteSupabase] public.${table} [${meta.code}] : ${meta.message}`, {
        table: `public.${table}`,
        operation: writeMode.kind,
        code: meta.code,
        details: meta.details,
        hint: meta.hint,
        rawError: error
      });
      break;
    }

    const sig = `${meta.code}:${meta.message}`;
    if (seenErrors.has(sig)) {
      console.error(`[siteSupabase] public.${table} [${meta.code}] : ${meta.message}`, {
        table: `public.${table}`,
        operation: writeMode.kind,
        code: meta.code,
        details: meta.details,
        hint: meta.hint,
        rawError: error
      });
      break;
    }
    seenErrors.add(sig);

    if (isPostgrestMissingColumnError(error)) {
      const missingCol = extractMissingColumnFromPostgrestError(error);
      if (!missingCol) {
        console.error(`[siteSupabase] public.${table} [${meta.code}] : ${meta.message}`, {
          table: `public.${table}`,
          operation: writeMode.kind,
          code: meta.code,
          details: meta.details,
          hint: meta.hint,
          rawError: error
        });
        break;
      }
      failedColumn = missingCol;
      columnErrors.push({
        table,
        column: missingCol,
        code: meta.code,
        message: meta.message,
        ...(meta.details ? { details: meta.details } : {}),
        ...(meta.hint ? { hint: meta.hint } : {})
      });
      console.warn(
        `[siteSupabase] public.${table}.${missingCol} [${meta.code}] : ${meta.message}`,
        {
          table: `public.${table}`,
          column: missingCol,
          operation: writeMode.kind,
          code: meta.code,
          details: meta.details,
          hint: meta.hint,
          rawError: error
        }
      );

      const matchedKey = findKeyInsensitive(workingPayload, missingCol);
      if (!matchedKey || protectedSet.has(matchedKey)) {
        console.error(
          `[siteSupabase] public.${table}.${missingCol} [${meta.code}] (colonne protégée ou introuvable dans payload) : ${meta.message}`,
          { rawError: error }
        );
        break;
      }

      const removedValue = workingPayload[matchedKey];
      delete workingPayload[matchedKey];
      tableMissingSet.add(matchedKey);

      if (spec.metadataColumn && matchedKey === spec.metadataColumn) {
        continue;
      }

      skippedColumnsSet.add(matchedKey);
      const canPackIntoMetadata = Boolean(
        spec.metadataColumn &&
          !tableMissingSet.has(spec.metadataColumn) &&
          removedValue !== undefined &&
          isSerializableValue(removedValue) &&
          Object.prototype.hasOwnProperty.call(workingPayload, spec.metadataColumn)
      );
      if (canPackIntoMetadata && spec.metadataColumn) {
        metadataObj[matchedKey] = removedValue;
        workingPayload[spec.metadataColumn] = { ...metadataObj };
        packedIntoPayloadSet.add(matchedKey);
      } else if (spec.metadataColumn && !tableMissingSet.has(spec.metadataColumn) && isSerializableValue(removedValue)) {
        metadataObj[matchedKey] = removedValue;
        workingPayload[spec.metadataColumn] = { ...metadataObj };
        packedIntoPayloadSet.add(matchedKey);
      }
      continue;
    }

    if (meta.code === '22P02' || /invalid input syntax for type uuid/i.test(meta.message)) {
      let fixedUuid = false;
      for (const key of Object.keys(workingPayload)) {
        const lower = key.toLowerCase();
        if ((lower === 'id' || lower.endsWith('_id') || Boolean(spec.uuidColumns?.includes(key))) && !isUuidString(workingPayload[key])) {
          const badVal = workingPayload[key];
          delete workingPayload[key];
          if (spec.metadataColumn && !tableMissingSet.has(spec.metadataColumn) && badVal !== null && badVal !== undefined) {
            if (lower === 'id') {
              metadataObj.legacy_id = String(badVal).trim();
              if (!metadataObj.slug) metadataObj.slug = String(badVal).trim();
            } else {
              metadataObj[`legacy_${key}`] = String(badVal).trim();
            }
            workingPayload[spec.metadataColumn] = { ...metadataObj };
            packedIntoPayloadSet.add(key);
          }
          skippedColumnsSet.add(key);
          fixedUuid = true;
        }
      }
      if (writeMode.kind === 'upsert' && !isUuidString(workingPayload.id)) {
        writeMode = { kind: 'insert' };
        fixedUuid = true;
      }
      if (fixedUuid) {
        continue;
      }
    }

    console.error(`[siteSupabase] public.${table} [${meta.code}] : ${meta.message}`, {
      table: `public.${table}`,
      operation: writeMode.kind,
      code: meta.code,
      details: meta.details,
      hint: meta.hint,
      rawError: error
    });
    break;
  }

  return {
    data: null,
    error: lastError,
    skippedColumns: Array.from(skippedColumnsSet),
    packedIntoPayload: Array.from(packedIntoPayloadSet),
    attempts,
    operation: writeMode.kind,
    table,
    failedColumn,
    lastErrorCode,
    columnErrors
  };
}
