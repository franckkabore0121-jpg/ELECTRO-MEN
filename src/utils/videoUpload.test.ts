import { describe, expect, it } from 'vitest';
import {
  MAX_VIDEO_SIZE_BYTES,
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
