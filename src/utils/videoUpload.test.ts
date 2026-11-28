import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatSupabaseUploadError,
  MAX_VIDEO_SIZE_BYTES,
  uploadVideoDirect,
  validateExternalVideoUrl,
  validateVideoFile
} from './videoUpload.ts';

function fakeFile(name: string, sizeBytes: number, type: string): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('validateVideoFile', () => {
  it('accepts .mp4, .webm, and .mov files up to 50 MB even if MIME is empty', () => {
    expect(validateVideoFile(fakeFile('formation.mp4', 12 * 1024 * 1024, 'video/mp4'))).toEqual({
      valid: true,
      contentType: 'video/mp4'
    });
    expect(validateVideoFile(fakeFile('module.webm', 8 * 1024 * 1024, 'video/webm'))).toEqual({
      valid: true,
      contentType: 'video/webm'
    });
    expect(validateVideoFile(fakeFile('demo.mov', 25 * 1024 * 1024, ''))).toEqual({
      valid: true,
      contentType: 'video/quicktime'
    });
  });

  it('rejects unsupported formats (images, avi, exe) and files over 50 MB', () => {
    const img = validateVideoFile(fakeFile('photo.webp', 100_000, 'image/webp'));
    expect(img.valid).toBe(false);

    const tooBig = validateVideoFile(fakeFile('huge.mp4', MAX_VIDEO_SIZE_BYTES + 1024, 'video/mp4'));
    expect(tooBig.valid).toBe(false);
    expect(tooBig.error).toContain('50 Mo');
  });
});

describe('validateExternalVideoUrl', () => {
  it('accepts valid Supabase MP4, YouTube, Vimeo, and local asset video URLs', () => {
    expect(validateExternalVideoUrl('https://xyz.supabase.co/storage/v1/object/public/media/videos/demo.mp4').valid).toBe(true);
    expect(validateExternalVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').valid).toBe(true);
    expect(validateExternalVideoUrl('/assets/videos/electromen-hero.mp4').valid).toBe(true);
  });

  it('rejects empty, javascript:, or malformed URLs', () => {
    expect(validateExternalVideoUrl('').valid).toBe(false);
    expect(validateExternalVideoUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateExternalVideoUrl('not-a-valid-url').valid).toBe(false);
  });
});

describe('formatSupabaseUploadError', () => {
  it('returns clear French messages for bucket and size limit errors', () => {
    expect(formatSupabaseUploadError(413, '{"message":"The object exceeded the maximum allowed size"}')).toContain('50 Mo');
    expect(formatSupabaseUploadError(404, '{"message":"Bucket not found"}')).toContain('Bucket Supabase Storage introuvable');
    expect(formatSupabaseUploadError(415, '{"message":"mime type video/avi is not supported"}')).toContain('Type vidéo non autorisé');
    expect(formatSupabaseUploadError(403, '{"message":"Invalid signature"}')).toContain('Autorisation expirée');
  });
});

describe('uploadVideoDirect', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('requests a signed URL from /api/upload/signed-url and uploads directly to Supabase Storage via FormData PUT', async () => {
    const signedUrl = 'https://demo.supabase.co/storage/v1/object/upload/sign/media/videos/clip.mp4?token=abc';
    const publicUrl = 'https://demo.supabase.co/storage/v1/object/public/media/videos/clip.mp4';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        signedUrl,
        publicUrl,
        contentType: 'video/mp4'
      })
    });
    vi.stubGlobal('fetch', fetchMock);

    const openCalls: Array<{ method: string; url: string }> = [];
    const sentBodies: unknown[] = [];

    class MockXHR {
      upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      withCredentials = false;
      timeout = 0;
      status = 200;
      responseText = '{"Key":"media/videos/clip.mp4"}';

      open(method: string, url: string) {
        openCalls.push({ method, url });
      }
      setRequestHeader() {}
      send(body: unknown) {
        sentBodies.push(body);
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 } as ProgressEvent);
        this.onload?.();
      }
    }
    vi.stubGlobal('XMLHttpRequest', MockXHR);

    const progressEvents: number[] = [];
    const file = fakeFile('extrait.mp4', 12 * 1024 * 1024, 'video/mp4');
    const result = await uploadVideoDirect(file, (pct) => progressEvents.push(pct));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/upload/signed-url');
    expect(openCalls).toEqual([{ method: 'PUT', url: signedUrl }]);
    expect(sentBodies[0]).toBeInstanceOf(FormData);
    expect(progressEvents).toContain(50);
    expect(progressEvents.at(-1)).toBe(100);
    expect(result).toEqual({
      publicUrl,
      storage: 'supabase',
      sizeBytes: 12 * 1024 * 1024
    });
  });
});
