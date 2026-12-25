import { compressImageFile } from './imageCompression.ts';

export const PRODUCT_IMAGE_MAX_DIMENSION = 760;
export const PRODUCT_IMAGE_MAX_BYTES = 75 * 1024;

export interface ProductImageUploadResult {
  url: string;
  sizeBytes: number;
  width: number;
  height: number;
  storage: 'supabase' | 'local' | 'inline-webp';
  filename: string;
}

export interface ProductImageUrlValidation {
  valid: boolean;
  normalized: string;
  kind: 'empty' | 'https' | 'supabase' | 'local' | 'webp_inline' | 'invalid';
  error?: string;
}

const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
const PRODUCT_IMAGE_MAX_RAW_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp'
]);

export function isValidImageFile(file: File): boolean {
  if (!file) return false;
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/svg+xml' || /\.svgz?$/i.test(file.name || '')) return false;
  if (mime) return ALLOWED_IMAGE_MIMES.has(mime);
  return IMAGE_EXTENSION_RE.test(file.name || '');
}

export function deriveProductNameFromFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function validateProductImageUrlInput(rawUrl: string): ProductImageUrlValidation {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, normalized: '', kind: 'empty' };
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      kind: 'invalid',
      error: "L'URL d'image contient des caractères non autorisés."
    };
  }
  if (trimmed.startsWith('/uploads/') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return { valid: true, normalized: trimmed, kind: 'local' };
  }
  if (/^data:image\/(webp|jpeg|jpg|png|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    if (trimmed.length > 120000) {
      return {
        valid: false,
        normalized: trimmed,
        kind: 'invalid',
        error: 'Image Base64 trop volumineuse (> 80 Ko). Importez le fichier pour la compresser en WebP.'
      };
    }
    return { valid: true, normalized: trimmed, kind: 'webp_inline' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      const isSupabase =
        parsed.hostname.endsWith('.supabase.co') && parsed.pathname.includes('/storage/v1/object/');
      return {
        valid: true,
        normalized: trimmed,
        kind: isSupabase ? 'supabase' : 'https'
      };
    }
    if (parsed.protocol === 'http:') {
      return {
        valid: false,
        normalized: trimmed,
        kind: 'invalid',
        error: "Utilisez une URL sécurisée HTTPS (ou importez l'image vers Supabase Storage)."
      };
    }
  } catch {
    // Fall through to invalid
  }
  return {
    valid: false,
    normalized: trimmed,
    kind: 'invalid',
    error: "URL d'image invalide. Saisissez un lien https://... ou importez un fichier image."
  };
}

async function readFileAsDataUrl(file: Blob): Promise<string> {
  if (typeof FileReader === 'undefined') {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    const mime = file.type || 'application/octet-stream';
    return `data:${mime};base64,${btoa(binary)}`;
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier image.'));
    reader.readAsDataURL(file);
  });
}

export class ProductImageUploadError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly bucket?: string;

  constructor(
    message: string,
    meta?: { status?: number; code?: string; bucket?: string }
  ) {
    super(message);
    this.name = 'ProductImageUploadError';
    this.status = meta?.status;
    this.code = meta?.code;
    this.bucket = meta?.bucket;
  }
}

const UPLOAD_REQUEST_TIMEOUT_MS = 25_000;
const DIRECT_PUT_TIMEOUT_MS = 45_000;
const COMPRESSION_TIMEOUT_MS = 12_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutLabel: string
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new ProductImageUploadError(
        `${timeoutLabel} : délai d’attente dépassé (${Math.round(timeoutMs / 1000)}s). Vérifiez la connexion réseau et le bucket Supabase Storage.`,
        { status: 408, code: 'UPLOAD_TIMEOUT' }
      );
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new ProductImageUploadError(
      `${timeoutLabel} : erreur réseau (${rawMsg}).`,
      { status: 0, code: 'NETWORK_ERROR' }
    );
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function compressAndUploadProductImage(
  rawFile: File,
  options?: {
    maxWidth?: number;
    maxHeight?: number;
    maxSizeBytes?: number;
    timeoutMs?: number;
    onProgress?: (status: string) => void;
  }
): Promise<ProductImageUploadResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ProductImageUploadError(
      "Connexion Internet requise pour envoyer l'image vers Supabase Storage.",
      { status: 0, code: 'OFFLINE' }
    );
  }

  if (rawFile.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(rawFile.name || '')) {
    throw new ProductImageUploadError(
      'Sélectionnez un fichier image (PNG, JPG, WebP) et non une vidéo.',
      { status: 400, code: 'INVALID_MIME' }
    );
  }

  if (rawFile.type === 'image/svg+xml' || /\.svgz?$/i.test(rawFile.name || '')) {
    throw new ProductImageUploadError(
      'Le format SVG n’est pas autorisé pour les produits. Utilisez PNG, JPG, WebP, GIF ou AVIF.',
      { status: 400, code: 'SVG_NOT_ALLOWED' }
    );
  }

  if (!isValidImageFile(rawFile)) {
    throw new ProductImageUploadError(
      `Format de fichier non pris en charge pour « ${rawFile.name} ». Utilisez PNG, JPG, WebP, GIF ou AVIF.`,
      { status: 400, code: 'UNSUPPORTED_FORMAT' }
    );
  }

  if (rawFile.size <= 0 || rawFile.size > PRODUCT_IMAGE_MAX_RAW_BYTES) {
    throw new ProductImageUploadError(
      `Taille de fichier invalide pour « ${rawFile.name} » (maximum 15 Mo avant compression).`,
      { status: 400, code: 'FILE_TOO_LARGE' }
    );
  }

  const maxWidth = options?.maxWidth ?? PRODUCT_IMAGE_MAX_DIMENSION;
  const maxHeight = options?.maxHeight ?? PRODUCT_IMAGE_MAX_DIMENSION;
  const maxSizeBytes = options?.maxSizeBytes ?? PRODUCT_IMAGE_MAX_BYTES;
  const requestTimeoutMs = options?.timeoutMs ?? UPLOAD_REQUEST_TIMEOUT_MS;

  let fileToUpload: File = rawFile;
  let compressedDataUrl: string | null = null;
  let finalWidth = 0;
  let finalHeight = 0;

  options?.onProgress?.(`Compression WebP de « ${rawFile.name} »...`);
  try {
    const compressed = await runWithTimeout(
      compressImageFile(rawFile, {
        maxWidth,
        maxHeight,
        quality: 0.72,
        maxSizeBytes,
        preferWebP: true
      }),
      COMPRESSION_TIMEOUT_MS,
      'Délai de compression dépassé'
    );
    fileToUpload = compressed.file;
    compressedDataUrl = compressed.dataUrl;
    finalWidth = compressed.width;
    finalHeight = compressed.height;
  } catch {
    // Keep raw file fallback if browser canvas decoding fails or times out
  }

  const sizeKb = Math.max(1, Math.round(fileToUpload.size / 1024));
  options?.onProgress?.(`Envoi vers Supabase Storage (${sizeKb} Ko)...`);

  if (fileToUpload.size > 3 * 1024 * 1024) {
    const prepRes = await fetchWithTimeout(
      '/api/upload/signed-url',
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: fileToUpload.name,
          mimeType: fileToUpload.type || undefined,
          fileSize: fileToUpload.size
        })
      },
      requestTimeoutMs,
      'Préparation de l’envoi signé'
    );
    const prepData = await prepRes.json().catch(() => ({}));
    if (prepRes.ok && prepData.success && prepData.signedUrl && prepData.publicUrl) {
      const putRes = await fetchWithTimeout(
        prepData.signedUrl,
        {
          method: 'PUT',
          headers: {
            'Content-Type': prepData.contentType || fileToUpload.type || 'application/octet-stream'
          },
          body: fileToUpload
        },
        DIRECT_PUT_TIMEOUT_MS,
        `Téléversement direct vers Supabase Storage${prepData.bucket ? ` (${prepData.bucket})` : ''}`
      );
      if (!putRes.ok) {
        const putBody = await putRes.text().catch(() => '');
        const detail = putBody.trim().slice(0, 240);
        throw new ProductImageUploadError(
          `Échec du téléversement direct vers Supabase Storage (HTTP ${putRes.status})${detail ? ` : ${detail}` : ''}`,
          {
            status: putRes.status,
            code: `STORAGE_PUT_${putRes.status}`,
            bucket: typeof prepData.bucket === 'string' ? prepData.bucket : undefined
          }
        );
      }
      return {
        url: prepData.publicUrl as string,
        sizeBytes: fileToUpload.size,
        width: finalWidth,
        height: finalHeight,
        storage: 'supabase',
        filename: (prepData.filename as string) || fileToUpload.name
      };
    }
    throw new ProductImageUploadError(
      prepData?.error || `Échec de préparation de l’envoi signé vers Supabase Storage (HTTP ${prepRes.status}).`,
      {
        status: prepRes.status,
        code: typeof prepData?.code === 'string' ? prepData.code : `HTTP_${prepRes.status}`,
        bucket: typeof prepData?.bucket === 'string' ? prepData.bucket : undefined
      }
    );
  }

  const base64 = compressedDataUrl || (await readFileAsDataUrl(fileToUpload));
  const res = await fetchWithTimeout(
    '/api/upload',
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: fileToUpload.name,
        fileBase64: base64,
        mimeType: fileToUpload.type || undefined
      })
    },
    requestTimeoutMs,
    'Envoi de l’image vers le serveur'
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.url) {
    if (
      res.status === 503 &&
      compressedDataUrl &&
      (fileToUpload.size <= 80 * 1024 || compressedDataUrl.length <= 120000)
    ) {
      return {
        url: compressedDataUrl,
        sizeBytes: fileToUpload.size,
        width: finalWidth,
        height: finalHeight,
        storage: 'inline-webp',
        filename: fileToUpload.name
      };
    }
    const bucket = typeof data?.bucket === 'string' ? data.bucket : undefined;
    const code = typeof data?.code === 'string' ? data.code : `HTTP_${res.status}`;
    const message = data?.error || `Échec du téléversement vers le serveur (HTTP ${res.status}).`;
    throw new ProductImageUploadError(message, {
      status: res.status,
      code,
      bucket
    });
  }

  return {
    url: data.url as string,
    sizeBytes: Number(data.size || fileToUpload.size),
    width: finalWidth,
    height: finalHeight,
    storage: data.storage === 'supabase' ? 'supabase' : 'local',
    filename: (data.filename as string) || fileToUpload.name
  };
}
