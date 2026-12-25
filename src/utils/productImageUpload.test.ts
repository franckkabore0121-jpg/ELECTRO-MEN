import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compressAndUploadProductImage,
  deriveProductNameFromFilename,
  isValidImageFile,
  validateProductImageUrlInput
} from './productImageUpload.ts';

describe('productImageUpload helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('derives clean product names from image filenames without adding fake content', () => {
    expect(deriveProductNameFromFilename('disjoncteur-schneider-32a.webp')).toBe(
      'Disjoncteur schneider 32a'
    );
    expect(deriveProductNameFromFilename('routeur_mikrotik_hap.jpg')).toBe(
      'Routeur mikrotik hap'
    );
    expect(deriveProductNameFromFilename('.png')).toBe('');
  });

  it('validates HTTPS, Supabase Storage, local paths, and rejects unsafe or HTTP URLs', () => {
    expect(
      validateProductImageUrlInput(
        'https://xyz.supabase.co/storage/v1/object/public/electromen-image/uploads/test.webp'
      )
    ).toMatchObject({ valid: true, kind: 'supabase' });

    expect(validateProductImageUrlInput('https://cdn.exemple.com/produit.webp')).toMatchObject({
      valid: true,
      kind: 'https'
    });

    expect(validateProductImageUrlInput('http://cdn.exemple.com/produit.webp')).toMatchObject({
      valid: false,
      kind: 'invalid'
    });

    expect(validateProductImageUrlInput('javascript:alert(1)')).toMatchObject({
      valid: false,
      kind: 'invalid'
    });
  });

  it('detects valid image files even when browser omits MIME type', () => {
    const fileWithoutMime = new File([new Uint8Array([1, 2, 3])], 'oscilloscope.webp', {
      type: ''
    });
    const pdfFile = new File([new Uint8Array([1, 2, 3])], 'fiche.pdf', {
      type: 'application/pdf'
    });

    expect(isValidImageFile(fileWithoutMime)).toBe(true);
    expect(isValidImageFile(pdfFile)).toBe(false);
  });

  it('rejects SVG files and oversized images before upload', async () => {
    const svgFile = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'test.svg', {
      type: 'image/svg+xml'
    });
    expect(isValidImageFile(svgFile)).toBe(false);
    await expect(compressAndUploadProductImage(svgFile)).rejects.toMatchObject({
      code: 'SVG_NOT_ALLOWED'
    });

    const hugeFile = new File([new Uint8Array(15 * 1024 * 1024 + 1)], 'huge.png', {
      type: 'image/png'
    });
    await expect(compressAndUploadProductImage(hugeFile)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE'
    });
  });

  it('uploads compressed image to /api/upload and returns Supabase URL', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          url: 'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/media-1.webp',
          size: 24500,
          filename: 'media-1.webp',
          storage: 'supabase'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngFile = new File([pngBytes], 'test.png', {
      type: 'image/png'
    });
    const result = await compressAndUploadProductImage(pngFile);

    expect(result.storage).toBe('supabase');
    expect(result.url).toContain('electromen-image/uploads/media-1.webp');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('surfaces exact Supabase error details from HTTP 502 responses', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Le bucket Supabase Storage « electromen-image » est introuvable.'
        }),
        { status: 502, headers: { 'content-type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngFile = new File([pngBytes], 'test.png', { type: 'image/png' });
    await expect(compressAndUploadProductImage(pngFile)).rejects.toThrow(
      'Le bucket Supabase Storage « electromen-image » est introuvable.'
    );
  });
});
