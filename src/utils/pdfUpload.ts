import { formatSupabaseUploadError } from './videoUpload.ts';

export const MAX_DATASHEET_PDF_BYTES = 25 * 1024 * 1024; // 25 Mo
const MAX_BASE64_FALLBACK_PDF_BYTES = 12 * 1024 * 1024; // 12 Mo via /api/upload local

export interface PdfValidationResult {
  valid: boolean;
  error?: string;
}

export interface UploadedPdfResult {
  publicUrl: string;
  storage: 'supabase' | 'local';
  sizeBytes: number;
}

export function validatePdfFile(file: File): PdfValidationResult {
  const nameLower = (file.name || '').trim().toLowerCase();
  const rawMime = (file.type || '').split(';', 1)[0].trim().toLowerCase();
  const isPdfMime = rawMime === 'application/pdf' || rawMime === 'application/x-pdf';
  const isPdfExt = nameLower.endsWith('.pdf');

  if (!isPdfExt && !isPdfMime) {
    return {
      valid: false,
      error: 'Format non pris en charge. Veuillez sélectionner uniquement un fichier PDF (.pdf).'
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Le fichier PDF sélectionné est vide.'
    };
  }

  if (file.size > MAX_DATASHEET_PDF_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Le fichier PDF pèse ${sizeMb} Mo et dépasse la limite autorisée de 25 Mo.`
    };
  }

  return { valid: true };
}

function uploadSignedFormData(options: {
  url: string;
  body: FormData;
  onProgress?: (percent: number) => void;
}): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', options.url, true);
    xhr.setRequestHeader('x-upsert', 'false');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.max(5, Math.round((event.loaded / event.total) * 100)));
        options.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      resolve({ status: xhr.status, responseText: xhr.responseText || '' });
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'Connexion interrompue lors de l’envoi du PDF vers Supabase Storage.'
        )
      );
    };

    xhr.ontimeout = () => {
      reject(new Error('Le téléversement du PDF a expiré. Réessayez avec une connexion plus stable.'));
    };

    xhr.timeout = 3 * 60 * 1000;
    xhr.send(options.body);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Impossible de lire le fichier PDF sélectionné.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('Lecture du fichier PDF impossible.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadProductDatasheetPdf(
  file: File,
  onProgress?: (percent: number, stageLabel: string) => void
): Promise<UploadedPdfResult> {
  const check = validatePdfFile(file);
  if (!check.valid) {
    throw new Error(check.error || 'Fichier PDF invalide.');
  }

  onProgress?.(5, `Préparation du PDF « ${file.name} »…`);

  // 1. Try direct signed URL upload to Supabase Storage first (bypasses serverless body limit)
  const prepRes = await fetch('/api/upload/signed-url', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      mimeType: 'application/pdf',
      fileSize: file.size,
      mediaKind: 'pdf'
    })
  });

  const prepData = await prepRes.json().catch(() => ({} as Record<string, unknown>));

  if (
    prepRes.ok &&
    prepData.success &&
    typeof prepData.signedUrl === 'string' &&
    typeof prepData.publicUrl === 'string'
  ) {
    const typedFile =
      file.type === 'application/pdf'
        ? file
        : new File([file], file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`, {
            type: 'application/pdf'
          });

    const formData = new FormData();
    formData.append('cacheControl', '2592000');
    formData.append('', typedFile);

    const putResult = await uploadSignedFormData({
      url: prepData.signedUrl,
      body: formData,
      onProgress: (pct) => {
        onProgress?.(pct, `Envoi du PDF vers Supabase Storage : ${pct}%`);
      }
    });

    if (putResult.status < 200 || putResult.status >= 300) {
      throw new Error(formatSupabaseUploadError(putResult.status, putResult.responseText));
    }

    onProgress?.(100, 'Fiche technique PDF enregistrée sur Supabase Storage.');
    return {
      publicUrl: prepData.publicUrl,
      storage: 'supabase',
      sizeBytes: file.size
    };
  }

  // 2. Fallback to /api/upload in local development or small files if Storage signed URL isn't available
  if (prepRes.status === 503 && prepData.localDevFallback === true) {
    if (file.size > MAX_BASE64_FALLBACK_PDF_BYTES) {
      throw new Error(
        'Le fichier PDF dépasse 12 Mo en mode local. Réduisez sa taille ou configurez Supabase Storage.'
      );
    }
    onProgress?.(35, 'Envoi du PDF vers le serveur…');
    const fileBase64 = await readFileAsDataUrl(file);
    const res = await fetch('/api/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileBase64, mimeType: 'application/pdf' })
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok || !data.success || typeof data.url !== 'string') {
      throw new Error(
        (typeof data.error === 'string' && data.error) ||
          'Échec du téléversement de la fiche technique PDF.'
      );
    }
    onProgress?.(100, 'Fiche technique PDF enregistrée.');
    return {
      publicUrl: data.url,
      storage: data.storage === 'supabase' ? 'supabase' : 'local',
      sizeBytes: file.size
    };
  }

  throw new Error(
    (typeof prepData.error === 'string' && prepData.error) ||
      `Impossible d'envoyer la fiche technique PDF (HTTP ${prepRes.status}).`
  );
}
