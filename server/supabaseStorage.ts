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

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'SupabaseStorageUploadError';
    this.statusCode = statusCode;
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

export async function uploadMediaToSupabaseBucket(
  storage: SupabaseStorage,
  objectKey: string,
  buffer: Buffer,
  contentType: string,
  cacheControl = '2592000'
): Promise<{ publicUrl: string }> {
  const payload = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const doUpload = () =>
    storage.client.storage.from(storage.bucket).upload(objectKey, payload, {
      cacheControl,
      contentType,
      upsert: false
    });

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
    throw new SupabaseStorageUploadError(formatSupabaseUploadErrorMessage(error, storage.bucket), 502);
  }

  const { data } = storage.client.storage.from(storage.bucket).getPublicUrl(objectKey);
  if (!data?.publicUrl) {
    throw new SupabaseStorageUploadError(
      `Fichier envoyé vers « ${storage.bucket} », mais URL publique introuvable.`,
      502
    );
  }
  return { publicUrl: data.publicUrl };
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
      'Format de fichier non pris en charge. Formats vidéo acceptés : MP4, WebM et MOV.'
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
