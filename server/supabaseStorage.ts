import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import path from 'node:path';

export const DEFAULT_STORAGE_BUCKET = 'media';
export const MAX_MEDIA_SIZE_BYTES = 50 * 1024 * 1024;

const extensionContentTypes: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.mov': 'video/quicktime',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.webp': 'image/webp'
};

const contentTypeExtensions = Object.fromEntries(
  Object.entries(extensionContentTypes).map(([extension, contentType]) => [contentType, extension])
) as Record<string, string>;

export class MediaStorageConfigurationError extends Error {}
export class InvalidMediaUploadError extends Error {}
export class SupabaseStorageUploadError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly bucket?: string;

  constructor(
    message: string,
    statusCode = 502,
    meta?: { code?: string; bucket?: string }
  ) {
    super(message);
    this.name = 'SupabaseStorageUploadError';
    this.statusCode = statusCode;
    this.code = meta?.code;
    this.bucket = meta?.bucket;
  }
}

export interface ParsedMediaUpload {
  buffer: Buffer;
  contentType: string;
  extension: string;
}

export interface SupabaseStorage {
  client: SupabaseClient;
  bucket: string;
  url: string;
}

let cachedStorage: (SupabaseStorage & { key: string }) | undefined;

function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isOpaqueSupabaseApiKey(key: string): boolean {
  return key.startsWith('sb_secret_') || key.startsWith('sb_publishable_');
}

function createSupabaseFetch(apiKey: string): typeof fetch | undefined {
  if (!isOpaqueSupabaseApiKey(apiKey)) {
    return undefined;
  }

  // @supabase/supabase-js <= 2.120 passes sb_secret_* inside Authorization: Bearer
  // on Storage requests (omitApiKeyAsBearer is only wired for functionsFetch).
  // New-format Supabase keys must be sent in the `apikey` header only.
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

export function getSupabaseStorage(env: NodeJS.ProcessEnv = process.env): SupabaseStorage | undefined {
  const rawUrl = cleanEnvValue(env.SUPABASE_URL);
  const key = cleanEnvValue(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!rawUrl && !key) return undefined;
  if (!rawUrl || !key) {
    throw new MediaStorageConfigurationError(
      'SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY doivent être configurées ensemble.'
    );
  }
  if (key.startsWith('sb_publishable_')) {
    throw new MediaStorageConfigurationError(
      'SUPABASE_SERVICE_ROLE_KEY contient une clé publique (sb_publishable_...). Utilisez la clé secrète (sb_secret_... ou service_role) du projet Supabase.'
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new MediaStorageConfigurationError('SUPABASE_URL doit être une URL valide.');
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new MediaStorageConfigurationError('SUPABASE_URL doit utiliser HTTP ou HTTPS.');
  }
  const url = parsedUrl.origin;

  const bucket = cleanEnvValue(env.SUPABASE_STORAGE_BUCKET) || DEFAULT_STORAGE_BUCKET;
  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(bucket)) {
    throw new MediaStorageConfigurationError('SUPABASE_STORAGE_BUCKET contient un nom invalide.');
  }

  if (cachedStorage?.url === url && cachedStorage.key === key && cachedStorage.bucket === bucket) {
    return cachedStorage;
  }

  const customFetch = createSupabaseFetch(key);
  cachedStorage = {
    url,
    key,
    bucket,
    client: createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false
      },
      ...(customFetch ? { global: { fetch: customFetch } } : {})
    })
  };
  return cachedStorage;
}

export function formatSupabaseUploadErrorMessage(error: unknown, bucket: string): string {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    message?: unknown;
    error?: unknown;
    statusCode?: unknown;
    status?: unknown;
  };
  const rawMessage = typeof errObj.message === 'string' ? errObj.message.trim() : '';
  const rawCode = typeof errObj.error === 'string' ? errObj.error.trim() : '';
  const detail = [rawMessage, rawCode].filter(Boolean).join(' ').toLowerCase();

  if (detail.includes('bucket') && (detail.includes('not found') || detail.includes('404') || detail.includes('does not exist'))) {
    return `Le bucket Supabase Storage « ${bucket} » est introuvable dans le projet configuré. Vérifiez SUPABASE_URL et SUPABASE_STORAGE_BUCKET.`;
  }
  if (
    detail.includes('invalid compact jws') ||
    detail.includes('jwt') ||
    detail.includes('invalid key') ||
    detail.includes('unauthorized') ||
    detail.includes('row-level security') ||
    detail.includes('rls') ||
    errObj.statusCode === '401' ||
    errObj.statusCode === '403' ||
    errObj.status === 401 ||
    errObj.status === 403
  ) {
    return `Authentification Supabase Storage refusée pour le bucket « ${bucket} ». Vérifiez que SUPABASE_SERVICE_ROLE_KEY contient bien la clé secrète (sb_secret_... ou service_role) du même projet que SUPABASE_URL.`;
  }
  if (detail.includes('mime') || detail.includes('content-type') || detail.includes('not supported')) {
    return `Le bucket Supabase Storage « ${bucket} » refuse ce type de fichier (${rawMessage || 'MIME non autorisé'}). Autorisez image/webp dans les paramètres du bucket.`;
  }
  if (detail.includes('payload') || detail.includes('too large') || detail.includes('size')) {
    return `Le fichier dépasse la taille maximale autorisée par le bucket « ${bucket} ».`;
  }
  if (rawMessage) {
    return `Échec de l’envoi du fichier vers Supabase Storage (${bucket}) : ${rawMessage}`;
  }
  return `Échec de l’envoi du fichier vers Supabase Storage (${bucket}).`;
}

const SUPABASE_UPLOAD_TIMEOUT_MS = 25_000;

function withStorageTimeout<T>(promise: Promise<T>, timeoutMs: number, bucket: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new SupabaseStorageUploadError(
          `Délai d’attente dépassé (${Math.round(timeoutMs / 1000)}s) lors de l’envoi vers le bucket Supabase Storage « ${bucket} ».`,
          504,
          { code: 'STORAGE_TIMEOUT', bucket }
        )
      );
    }, timeoutMs);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function uploadMediaToSupabaseBucket(
  storage: SupabaseStorage,
  objectKey: string,
  buffer: Buffer,
  contentType: string,
  cacheControl = '2592000'
): Promise<{ publicUrl: string }> {
  const payload = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const doUpload = () =>
    withStorageTimeout(
      storage.client.storage.from(storage.bucket).upload(objectKey, payload, {
        cacheControl,
        contentType,
        upsert: false
      }),
      SUPABASE_UPLOAD_TIMEOUT_MS,
      storage.bucket
    );

  let { error } = await doUpload();
  const initialMsg = (error?.message || '').toLowerCase();

  if (error && initialMsg.includes('bucket') && (initialMsg.includes('not found') || initialMsg.includes('does not exist'))) {
    const created = await storage.client.storage.createBucket(storage.bucket, {
      public: true,
      fileSizeLimit: MAX_MEDIA_SIZE_BYTES
    });
    if (!created.error) {
      ({ error } = await doUpload());
    }
  } else if (error && (initialMsg.includes('mime') || initialMsg.includes('not supported'))) {
    const updated = await storage.client.storage.updateBucket(storage.bucket, {
      public: true,
      fileSizeLimit: MAX_MEDIA_SIZE_BYTES,
      allowedMimeTypes: null as unknown as string[]
    });
    if (!updated.error) {
      ({ error } = await doUpload());
    }
  }

  if (error) {
    const errMeta = error as { statusCode?: unknown; status?: unknown; error?: unknown };
    const rawStatus = Number(errMeta.statusCode ?? errMeta.status);
    const httpStatus = Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 502;
    const rawCode = typeof errMeta.error === 'string' && errMeta.error.trim()
      ? errMeta.error.trim()
      : `STORAGE_${httpStatus}`;
    throw new SupabaseStorageUploadError(
      formatSupabaseUploadErrorMessage(error, storage.bucket),
      httpStatus,
      { code: rawCode, bucket: storage.bucket }
    );
  }

  const { data } = storage.client.storage.from(storage.bucket).getPublicUrl(objectKey);
  if (!data?.publicUrl) {
    throw new SupabaseStorageUploadError(
      `Fichier envoyé vers « ${storage.bucket} », mais URL publique introuvable.`,
      502,
      { code: 'PUBLIC_URL_MISSING', bucket: storage.bucket }
    );
  }
  return { publicUrl: data.publicUrl };
}

export function extractSupabaseObjectKeyFromUrl(
  rawUrl: unknown,
  storage: Pick<SupabaseStorage, 'url' | 'bucket'>
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;

  let rawDecoded = trimmed;
  try {
    rawDecoded = decodeURIComponent(trimmed);
  } catch {
    return null;
  }
  if (/(^|[\\/])\.\.([\\/]|$)/.test(rawDecoded)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.origin !== storage.url) return null;

  const prefixes = [
    `/storage/v1/object/public/${storage.bucket}/`,
    `/storage/v1/object/authenticated/${storage.bucket}/`,
    `/storage/v1/object/sign/${storage.bucket}/`
  ];
  const matchedPrefix = prefixes.find((prefix) => parsed.pathname.startsWith(prefix));
  if (!matchedPrefix) return null;

  let decodedKey: string;
  try {
    decodedKey = decodeURIComponent(parsed.pathname.slice(matchedPrefix.length));
  } catch {
    return null;
  }

  const normalizedKey = decodedKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalizedKey) return null;
  const segments = normalizedKey.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    return null;
  }
  return normalizedKey;
}

export function collectSupabaseObjectKeysFromValue(
  value: unknown,
  storage: Pick<SupabaseStorage, 'url' | 'bucket'>
): string[] {
  const keys = new Set<string>();
  const visited = new Set<unknown>();

  const walk = (node: unknown, depth: number) => {
    if (depth > 12 || node === null || node === undefined) return;
    if (typeof node === 'string') {
      const key = extractSupabaseObjectKeyFromUrl(node, storage);
      if (key) keys.add(key);
      return;
    }
    if (typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }

    for (const child of Object.values(node as Record<string, unknown>)) {
      walk(child, depth + 1);
    }
  };

  walk(value, 0);
  return Array.from(keys);
}

export async function removeMediaFromSupabaseBucket(
  storage: SupabaseStorage,
  objectKeys: string[]
): Promise<{ deletedKeys: string[]; failedKeys: Array<{ key: string; message: string }> }> {
  const cleanKeys = Array.from(
    new Set(
      objectKeys
        .map((key) => (typeof key === 'string' ? key.replace(/\\/g, '/').replace(/^\/+/, '').trim() : ''))
        .filter((key) => key.length > 0 && !key.split('/').some((seg) => !seg || seg === '.' || seg === '..'))
    )
  );

  if (cleanKeys.length === 0) {
    return { deletedKeys: [], failedKeys: [] };
  }

  const deletedKeys: string[] = [];
  const failedKeys: Array<{ key: string; message: string }> = [];
  const BATCH_SIZE = 100;

  for (let i = 0; i < cleanKeys.length; i += BATCH_SIZE) {
    const batch = cleanKeys.slice(i, i + BATCH_SIZE);
    try {
      const { error } = await storage.client.storage.from(storage.bucket).remove(batch);
      if (error) {
        const message = formatSupabaseUploadErrorMessage(error, storage.bucket);
        for (const key of batch) {
          failedKeys.push({ key, message });
        }
      } else {
        deletedKeys.push(...batch);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erreur réseau Supabase Storage';
      for (const key of batch) {
        failedKeys.push({ key, message });
      }
    }
  }

  return { deletedKeys, failedKeys };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SupabaseAuthDeleteResult {
  configured: boolean;
  deletedAuthUserIds: string[];
  errors: string[];
}

function isSupabaseNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { status?: unknown; code?: unknown; message?: unknown };
  if (errObj.status === 404 || errObj.code === 'user_not_found') return true;
  const msg = typeof errObj.message === 'string' ? errObj.message.toLowerCase() : '';
  return msg.includes('user not found') || msg.includes('not found');
}

function isSupabaseMissingRelationOrColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; message?: unknown };
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  if (code === 'PGRST205' || code === '42P01' || code === '42703' || code === 'PGRST204') return true;
  const msg = typeof errObj.message === 'string' ? errObj.message.toLowerCase() : '';
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

/**
 * Deletes matching user(s) from Supabase Auth using the server-side service-role key ONLY.
 * Never call or import this from client-side code.
 */
export async function deleteSupabaseAuthUserByIdOrEmail(
  target: { id?: string; email?: string },
  storageOverride?: SupabaseStorage | null
): Promise<SupabaseAuthDeleteResult> {
  let storage: SupabaseStorage | undefined;
  if (storageOverride !== undefined) {
    storage = storageOverride ?? undefined;
  } else {
    try {
      storage = getSupabaseStorage();
    } catch (error) {
      return {
        configured: false,
        deletedAuthUserIds: [],
        errors: [error instanceof Error ? error.message : 'Configuration Supabase invalide.']
      };
    }
  }
  if (!storage) {
    return { configured: false, deletedAuthUserIds: [], errors: [] };
  }

  const deletedAuthUserIds = new Set<string>();
  const errors: string[] = [];
  const candidateId = typeof target.id === 'string' ? target.id.trim() : '';
  const candidateEmail = typeof target.email === 'string' ? target.email.trim().toLowerCase() : '';

  if (candidateId && UUID_REGEX.test(candidateId)) {
    try {
      const { error } = await storage.client.auth.admin.deleteUser(candidateId, false);
      if (!error) {
        deletedAuthUserIds.add(candidateId);
      } else if (!isSupabaseNotFoundError(error)) {
        errors.push(error.message || `Échec suppression Auth (${candidateId}).`);
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Erreur réseau lors de la suppression Supabase Auth.');
    }
  }

  if (candidateEmail) {
    try {
      const PER_PAGE = 1000;
      const MAX_PAGES = 20;
      const matchingIds: string[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const { data, error } = await storage.client.auth.admin.listUsers({
          page,
          perPage: PER_PAGE
        });
        if (error) {
          errors.push(error.message || 'Impossible de lister les utilisateurs Supabase Auth.');
          break;
        }
        const users = Array.isArray(data?.users) ? data.users : [];
        for (const user of users) {
          const userEmail = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
          if (userEmail === candidateEmail && typeof user?.id === 'string' && !deletedAuthUserIds.has(user.id)) {
            matchingIds.push(user.id);
          }
        }
        if (users.length < PER_PAGE) break;
      }

      for (const matchedId of matchingIds) {
        const { error: deleteError } = await storage.client.auth.admin.deleteUser(matchedId, false);
        if (!deleteError) {
          deletedAuthUserIds.add(matchedId);
        } else if (!isSupabaseNotFoundError(deleteError)) {
          errors.push(deleteError.message || `Échec suppression Auth (${matchedId}).`);
        }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Erreur réseau lors de la recherche Supabase Auth.');
    }
  }

  return {
    configured: true,
    deletedAuthUserIds: Array.from(deletedAuthUserIds),
    errors
  };
}

/**
 * Deletes matching rows from an optional Supabase mirror table using the server-side service-role key.
 * Safely skips when Supabase is unconfigured or when the mirror table/column does not exist.
 */
export async function deleteSupabaseMirrorRows(
  table: string,
  filters: Array<{ column: string; value: string }>,
  storageOverride?: SupabaseStorage | null
): Promise<{ configured: boolean; deletedCount: number; errors: string[] }> {
  const safeIdent = /^[a-z_][a-z0-9_]*$/;
  if (!safeIdent.test(table)) {
    return { configured: false, deletedCount: 0, errors: ['Nom de table Supabase invalide.'] };
  }
  const cleanFilters = filters.filter(
    (f) => safeIdent.test(f.column) && typeof f.value === 'string' && f.value.trim().length > 0
  );
  if (cleanFilters.length === 0) {
    return { configured: false, deletedCount: 0, errors: [] };
  }

  let storage: SupabaseStorage | undefined;
  if (storageOverride !== undefined) {
    storage = storageOverride ?? undefined;
  } else {
    try {
      storage = getSupabaseStorage();
    } catch {
      storage = undefined;
    }
  }
  if (!storage) {
    return { configured: false, deletedCount: 0, errors: [] };
  }

  let deletedCount = 0;
  const errors: string[] = [];

  for (const filter of cleanFilters) {
    try {
      const { data, error } = await storage.client
        .from(table)
        .delete()
        .eq(filter.column, filter.value.trim())
        .select('id');
      if (error) {
        if (!isSupabaseMissingRelationOrColumnError(error)) {
          errors.push(`${table}.${filter.column}: ${error.message || 'Erreur suppression'}`);
        }
        continue;
      }
      if (Array.isArray(data)) {
        deletedCount += data.length;
      }
    } catch (error) {
      errors.push(`${table}.${filter.column}: ${error instanceof Error ? error.message : 'Erreur réseau'}`);
    }
  }

  return { configured: true, deletedCount, errors };
}

/**
 * Deletes every matching user across Supabase Auth (by id/email) when purging accounts in batch.
 */
export async function deleteAllSupabaseAuthUsersByEmails(
  targets: Array<{ id?: string; email?: string }>,
  storageOverride?: SupabaseStorage | null
): Promise<SupabaseAuthDeleteResult> {
  const deleted = new Set<string>();
  const errors: string[] = [];
  let configured = false;
  for (const target of targets) {
    const res = await deleteSupabaseAuthUserByIdOrEmail(target, storageOverride);
    if (res.configured) configured = true;
    for (const uid of res.deletedAuthUserIds) deleted.add(uid);
    errors.push(...res.errors);
  }
  return { configured, deletedAuthUserIds: Array.from(deleted), errors };
}

export function getMediaContentType(filename: string): string | undefined {
  return extensionContentTypes[path.extname(filename).toLowerCase()];
}

export function createMediaObjectKey(folder: 'uploads' | 'videos' | 'voice', filename: string): string {
  const normalizedFilename = filename.replace(/\\/g, '/');
  const segments = normalizedFilename.split('/');
  if (
    segments.length === 0 ||
    segments.some((segment) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(segment))
  ) {
    throw new InvalidMediaUploadError('Nom de fichier invalide.');
  }
  return `${folder}/${segments.join('/')}`;
}

const mimeTypeAliases: Record<string, string> = {
  'application/mp4': 'video/mp4',
  'video/x-quicktime': 'video/quicktime',
  'image/jpg': 'image/jpeg'
};

export function resolveAllowedMediaUpload(
  declaredMimeType: unknown,
  filename?: unknown
): { contentType: string; extension: string } {
  const rawMime = typeof declaredMimeType === 'string'
    ? declaredMimeType.split(';', 1)[0].trim().toLowerCase()
    : '';
  const normalizedMime = mimeTypeAliases[rawMime] || rawMime;

  const inferredFromName =
    typeof filename === 'string' && filename.trim()
      ? getMediaContentType(filename.trim())
      : undefined;

  const contentType =
    normalizedMime && normalizedMime !== 'application/octet-stream'
      ? normalizedMime
      : inferredFromName || '';

  const extension = contentType ? contentTypeExtensions[contentType] : undefined;
  if (!contentType || !extension) {
    throw new InvalidMediaUploadError(
      'Format de fichier non pris en charge. Formats acceptés : PNG, JPG, WebP, GIF, AVIF, PDF, MP4, WebM et MOV.'
    );
  }
  return { contentType, extension };
}

function detectContentType(buffer: Buffer): string | undefined {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) return 'image/webp';
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'video/webm';

  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'qt  ') return 'video/quicktime';
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    return 'video/mp4';
  }
  return undefined;
}

const VOICE_MAX_SIZE_BYTES = 5 * 1024 * 1024;

const voiceContentTypeExtensions: Record<string, string> = {
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/aac': '.aac'
};

function detectVoiceAudioContainer(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  // WebM / Matroska (EBML header)
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return true;
  // OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') return true;
  // RIFF / WAVE
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') return true;
  // MP4 / M4A ftyp
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') return true;
  // MP3 ID3 or MPEG sync frame, or AAC ADTS frame
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') return true;
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return true;
  return false;
}

export function validateMediaBuffer(buffer: Buffer, contentType: string): void {
  if (!contentTypeExtensions[contentType]) {
    throw new InvalidMediaUploadError('Type de fichier non pris en charge.');
  }
  if (buffer.length === 0 || buffer.length > MAX_MEDIA_SIZE_BYTES) {
    throw new InvalidMediaUploadError('Le fichier doit peser au maximum 50 Mo.');
  }
  if (detectContentType(buffer) !== contentType) {
    throw new InvalidMediaUploadError('Le contenu du fichier ne correspond pas à son type annoncé.');
  }
}

export function parseBase64MediaUpload(
  fileBase64: unknown,
  declaredMimeType: unknown
): ParsedMediaUpload {
  if (typeof fileBase64 !== 'string' || fileBase64.length === 0) {
    throw new InvalidMediaUploadError('Données de fichier invalides.');
  }

  const dataUrlMatch = /^data:([^;,]+)(?:;[^;,]+)*;base64,/.exec(fileBase64);
  const rawDataUrlMime = dataUrlMatch?.[1].toLowerCase();
  const dataUrlMimeType = rawDataUrlMime ? (mimeTypeAliases[rawDataUrlMime] || rawDataUrlMime) : undefined;
  const rawSuppliedMime = typeof declaredMimeType === 'string'
    ? declaredMimeType.split(';', 1)[0].trim().toLowerCase()
    : undefined;
  const suppliedMimeType = rawSuppliedMime && rawSuppliedMime !== 'application/octet-stream'
    ? (mimeTypeAliases[rawSuppliedMime] || rawSuppliedMime)
    : undefined;
  if (dataUrlMimeType && suppliedMimeType && dataUrlMimeType !== suppliedMimeType) {
    throw new InvalidMediaUploadError('Le type MIME du fichier est incohérent.');
  }

  const contentType = dataUrlMimeType || suppliedMimeType;
  const extension = contentType ? contentTypeExtensions[contentType] : undefined;
  if (!contentType || !extension) {
    throw new InvalidMediaUploadError('Type de fichier non pris en charge.');
  }

  const base64 = dataUrlMatch ? fileBase64.slice(dataUrlMatch[0].length) : fileBase64;
  if (
    base64.length > Math.ceil(MAX_MEDIA_SIZE_BYTES / 3) * 4 + 4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
  ) {
    throw new InvalidMediaUploadError('Encodage base64 invalide ou fichier trop volumineux.');
  }

  const buffer = Buffer.from(base64, 'base64');
  validateMediaBuffer(buffer, contentType);

  return { buffer, contentType, extension };
}

export function parseBase64VoiceUpload(
  fileBase64: unknown,
  declaredMimeType: unknown
): ParsedMediaUpload {
  if (typeof fileBase64 !== 'string' || fileBase64.length === 0) {
    throw new InvalidMediaUploadError('Données audio invalides.');
  }

  const dataUrlMatch = /^data:([^;,]+)(?:;[^;,]+)*;base64,/.exec(fileBase64);
  const dataUrlMimeType = dataUrlMatch?.[1].toLowerCase();
  const suppliedMimeType = typeof declaredMimeType === 'string'
    ? declaredMimeType.split(';', 1)[0].trim().toLowerCase()
    : undefined;

  const rawType = suppliedMimeType || dataUrlMimeType;
  const normalizedType = rawType === 'video/webm' ? 'audio/webm' : rawType;
  const extension = normalizedType ? voiceContentTypeExtensions[normalizedType] : undefined;
  if (!normalizedType || !extension) {
    throw new InvalidMediaUploadError('Format audio non pris en charge (WebM, OGG, MP4/M4A, MP3 ou WAV requis).');
  }

  const base64 = dataUrlMatch ? fileBase64.slice(dataUrlMatch[0].length) : fileBase64;
  if (
    base64.length > Math.ceil(VOICE_MAX_SIZE_BYTES / 3) * 4 + 4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
  ) {
    throw new InvalidMediaUploadError('Message vocal trop volumineux (5 Mo maximum) ou encodage invalide.');
  }

  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0 || buffer.length > VOICE_MAX_SIZE_BYTES) {
    throw new InvalidMediaUploadError('Le message vocal doit peser au maximum 5 Mo.');
  }
  if (!detectVoiceAudioContainer(buffer)) {
    throw new InvalidMediaUploadError('Le contenu audio est invalide ou corrompu.');
  }

  return { buffer, contentType: normalizedType, extension };
}
