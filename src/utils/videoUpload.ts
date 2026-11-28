export const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 Mo

const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov'] as const;
const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  'video/mp4': 'video/mp4',
  'application/mp4': 'video/mp4',
  'video/webm': 'video/webm',
  'video/quicktime': 'video/quicktime',
  'video/x-quicktime': 'video/quicktime'
};

export interface VideoFileValidation {
  valid: boolean;
  contentType?: string;
  error?: string;
}

export function validateVideoFile(file: File): VideoFileValidation {
  const nameLower = (file.name || '').trim().toLowerCase();
  const hasAllowedExtension = ALLOWED_VIDEO_EXTENSIONS.some((ext) => nameLower.endsWith(ext));
  const rawMime = (file.type || '').split(';', 1)[0].trim().toLowerCase();
  const mappedMime = ALLOWED_VIDEO_MIMES[rawMime];

  let inferredMime = mappedMime;
  if (!inferredMime && hasAllowedExtension) {
    if (nameLower.endsWith('.mp4')) inferredMime = 'video/mp4';
    else if (nameLower.endsWith('.webm')) inferredMime = 'video/webm';
    else if (nameLower.endsWith('.mov')) inferredMime = 'video/quicktime';
  }

  if (!inferredMime || (!hasAllowedExtension && !mappedMime)) {
    return {
      valid: false,
      error: 'Format vidéo non pris en charge. Utilisez uniquement un fichier .mp4, .webm ou .mov.'
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Le fichier vidéo sélectionné est vide.'
    };
  }

  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `La vidéo pèse ${sizeMb} Mo et dépasse la limite autorisée de 50 Mo.`
    };
  }

  return {
    valid: true,
    contentType: inferredMime
  };
}

export function validateExternalVideoUrl(rawUrl: string): { valid: boolean; cleanUrl?: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Veuillez coller ou saisir une URL vidéo valide.' };
  }

  if (trimmed.startsWith('/assets/videos/') || trimmed.startsWith('/uploads/')) {
    return { valid: true, cleanUrl: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'L’URL vidéo doit commencer par https:// ou http://.' };
    }
    return { valid: true, cleanUrl: trimmed };
  } catch {
    return {
      valid: false,
      error: 'Lien vidéo invalide. Collez une URL MP4 Supabase ou un lien YouTube / Vimeo complet.'
    };
  }
}

export interface DirectVideoUploadResult {
  publicUrl: string;
  storage: 'supabase' | 'local';
  sizeBytes: number;
}

function uploadWithProgress(options: {
  url: string;
  method: 'PUT' | 'POST';
  body: File;
  headers: Record<string, string>;
  withCredentials?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method, options.url, true);
    if (options.withCredentials) {
      xhr.withCredentials = true;
    }

    for (const [headerName, headerValue] of Object.entries(options.headers)) {
      xhr.setRequestHeader(headerName, headerValue);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100)));
        options.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      resolve({
        status: xhr.status,
        responseText: xhr.responseText || ''
      });
    };

    xhr.onerror = () => {
      reject(new Error('Connexion interrompue pendant le transfert de la vidéo. Vérifiez votre réseau et réessayez.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Le téléversement de la vidéo a expiré. Réessayez avec une connexion plus stable.'));
    };

    xhr.timeout = 5 * 60 * 1000; // 5 minutes for up to 50 MB
    xhr.send(options.body);
  });
}

/**
 * Uploads a video directly from the browser to Supabase Storage via signed URL,
 * bypassing Vercel's 4.5 MB serverless body limit entirely.
 */
export async function uploadVideoDirect(
  file: File,
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<DirectVideoUploadResult> {
  const check = validateVideoFile(file);
  if (!check.valid || !check.contentType) {
    throw new Error(check.error || 'Fichier vidéo invalide.');
  }

  onProgress?.(2, 'Préparation du transfert direct vers Supabase Storage…');

  const prepRes = await fetch('/api/upload/signed-url', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mimeType: check.contentType,
      fileSize: file.size
    })
  });

  const prepData = await prepRes.json().catch(() => ({} as Record<string, unknown>));

  if (prepRes.ok && prepData.success && typeof prepData.signedUrl === 'string' && typeof prepData.publicUrl === 'string') {
    const contentType = typeof prepData.contentType === 'string' ? prepData.contentType : check.contentType;
    const putResult = await uploadWithProgress({
      url: prepData.signedUrl,
      method: 'PUT',
      body: file,
      headers: {
        'Content-Type': contentType,
        'x-upsert': 'false',
        'cache-control': 'max-age=2592000'
      },
      onProgress: (pct) => {
        onProgress?.(pct, `Envoi direct vers Supabase Storage : ${pct}%`);
      }
    });

    if (putResult.status < 200 || putResult.status >= 300) {
      let detail = `HTTP ${putResult.status}`;
      try {
        const errJson = JSON.parse(putResult.responseText) as { message?: string; error?: string };
        if (errJson.message || errJson.error) {
          detail = errJson.message || errJson.error || detail;
        }
      } catch {
        // Keep HTTP code
      }
      throw new Error(`Échec du téléversement direct vers Supabase Storage (${detail}).`);
    }

    onProgress?.(100, 'Vidéo enregistrée sur Supabase Storage.');
    return {
      publicUrl: prepData.publicUrl,
      storage: 'supabase',
      sizeBytes: file.size
    };
  }

  // Local development fallback (never used on Vercel serverless)
  if (prepRes.status === 503 && prepData.localDevFallback === true) {
    const localResult = await uploadWithProgress({
      url: '/api/upload/local-video',
      method: 'POST',
      body: file,
      withCredentials: true,
      headers: {
        'Content-Type': check.contentType,
        'x-video-mime': check.contentType,
        'x-video-filename': file.name
      },
      onProgress: (pct) => {
        onProgress?.(pct, `Envoi de la vidéo en local : ${pct}%`);
      }
    });

    let localJson: { success?: boolean; url?: string; error?: string } = {};
    try {
      localJson = JSON.parse(localResult.responseText);
    } catch {
      localJson = {};
    }

    if (localResult.status < 200 || localResult.status >= 300 || !localJson.success || !localJson.url) {
      throw new Error(localJson.error || `Échec du téléversement local de la vidéo (HTTP ${localResult.status}).`);
    }

    onProgress?.(100, 'Vidéo enregistrée.');
    return {
      publicUrl: localJson.url,
      storage: 'local',
      sizeBytes: file.size
    };
  }

  throw new Error(
    (typeof prepData.error === 'string' && prepData.error) ||
      `Impossible d'initialiser l'envoi de la vidéo (HTTP ${prepRes.status}). Vérifiez la configuration Supabase Storage ou collez une URL vidéo externe.`
  );
}
