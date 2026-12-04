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

export function isValidImageFile(file: File): boolean {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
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

export async function compressAndUploadProductImage(
  rawFile: File,
  options?: {
    maxWidth?: number;
    maxHeight?: number;
    maxSizeBytes?: number;
    onProgress?: (status: string) => void;
  }
): Promise<ProductImageUploadResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error("Connexion Internet requise pour envoyer l'image vers Supabase Storage.");
  }

  if (rawFile.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(rawFile.name || '')) {
    throw new Error('Sélectionnez un fichier image (PNG, JPG, WebP) et non une vidéo.');
  }

  if (!isValidImageFile(rawFile)) {
    throw new Error(`Format de fichier non pris en charge pour « ${rawFile.name} ».`);
  }

  const maxWidth = options?.maxWidth ?? PRODUCT_IMAGE_MAX_DIMENSION;
  const maxHeight = options?.maxHeight ?? PRODUCT_IMAGE_MAX_DIMENSION;
  const maxSizeBytes = options?.maxSizeBytes ?? PRODUCT_IMAGE_MAX_BYTES;

  let fileToUpload: File = rawFile;
  let compressedDataUrl: string | null = null;
  let finalWidth = 0;
  let finalHeight = 0;

  if (rawFile.type !== 'image/svg+xml') {
    options?.onProgress?.(`Compression WebP de « ${rawFile.name} »...`);
    try {
      const compressed = await compressImageFile(rawFile, {
        maxWidth,
        maxHeight,
        quality: 0.72,
        maxSizeBytes,
        preferWebP: true
      });
      fileToUpload = compressed.file;
      compressedDataUrl = compressed.dataUrl;
      finalWidth = compressed.width;
      finalHeight = compressed.height;
    } catch {
      // Keep raw file fallback if browser canvas decoding fails
    }
  }

  const sizeKb = Math.max(1, Math.round(fileToUpload.size / 1024));
  options?.onProgress?.(`Envoi vers Supabase Storage (${sizeKb} Ko)...`);

  if (fileToUpload.size > 3 * 1024 * 1024) {
    const prepRes = await fetch('/api/upload/signed-url', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: fileToUpload.name,
        mimeType: fileToUpload.type || undefined,
        fileSize: fileToUpload.size
      })
    });
    const prepData = await prepRes.json().catch(() => ({}));
    if (prepRes.ok && prepData.success && prepData.signedUrl && prepData.publicUrl) {
      const putRes = await fetch(prepData.signedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': prepData.contentType || fileToUpload.type || 'application/octet-stream'
        },
        body: fileToUpload
      });
      if (!putRes.ok) {
        throw new Error(`Échec du téléversement direct vers Supabase Storage (HTTP ${putRes.status}).`);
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
  }

  const base64 = compressedDataUrl || (await readFileAsDataUrl(fileToUpload));
  const res = await fetch('/api/upload', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: fileToUpload.name,
      fileBase64: base64,
      mimeType: fileToUpload.type || undefined
    })
  });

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
    throw new Error(data?.error || `Échec du téléversement vers le serveur (HTTP ${res.status}).`);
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
