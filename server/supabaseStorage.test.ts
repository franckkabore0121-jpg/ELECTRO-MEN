import { describe, expect, it, vi } from 'vitest';
import {
  collectSupabaseObjectKeysFromValue,
  createMediaObjectKey,
  deleteSupabaseAuthUserByIdOrEmail,
  deleteSupabaseMirrorRows,
  extractSupabaseObjectKeyFromUrl,
  formatSupabaseUploadErrorMessage,
  getMediaContentType,
  getSupabaseStorage,
  InvalidMediaUploadError,
  MediaStorageConfigurationError,
  parseBase64MediaUpload,
  removeMediaFromSupabaseBucket,
  resolveAllowedMediaUpload,
  type SupabaseStorage,
  uploadMediaToSupabaseBucket
} from './supabaseStorage.ts';

describe('Supabase media storage helpers', () => {
  it('uses the configurable bucket with a safe default and cleans quotes/trailing slashes', () => {
    const storage = getSupabaseStorage({
      SUPABASE_URL: ' "https://electromen.supabase.co/" ',
      SUPABASE_SERVICE_ROLE_KEY: ' "test-service-role-key" ',
      SUPABASE_STORAGE_BUCKET: ' "electromen-image" '
    });

    expect(storage?.url).toBe('https://electromen.supabase.co');
    expect(storage?.bucket).toBe('electromen-image');
    expect(getSupabaseStorage({})).toBeUndefined();
  });

  it('rejects publishable keys in SUPABASE_SERVICE_ROLE_KEY', () => {
    expect(() =>
      getSupabaseStorage({
        SUPABASE_URL: 'https://electromen.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_example_key',
        SUPABASE_STORAGE_BUCKET: 'electromen-image'
      })
    ).toThrow(MediaStorageConfigurationError);
  });

  it('omits Authorization Bearer sb_secret_ while preserving apikey on storage requests', async () => {
    const secretKey = 'sb_secret_test_key_value';
    const originalFetch = globalThis.fetch;
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('apikey')).toBe(secretKey);
      expect(headers.get('authorization')).toBeNull();
      return new Response(JSON.stringify({ Key: 'electromen-image/uploads/test.webp', Id: '1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    });
    globalThis.fetch = mockFetch as typeof fetch;

    try {
      const storage = getSupabaseStorage({
        SUPABASE_URL: 'https://electromen.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: secretKey,
        SUPABASE_STORAGE_BUCKET: 'electromen-image'
      });
      expect(storage).toBeDefined();

      const webpBuffer = Buffer.from([
        0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
        0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20
      ]);
      const result = await uploadMediaToSupabaseBucket(
        storage!,
        'uploads/test.webp',
        webpBuffer,
        'image/webp'
      );
      expect(result.publicUrl).toContain('/storage/v1/object/public/electromen-image/uploads/test.webp');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('formats clear French diagnostics for common Supabase Storage upload errors', () => {
    expect(formatSupabaseUploadErrorMessage({ message: 'Bucket not found' }, 'electromen-image'))
      .toContain('introuvable');
    expect(formatSupabaseUploadErrorMessage({ message: 'Invalid Compact JWS' }, 'electromen-image'))
      .toContain('Authentification Supabase Storage refusée');
    expect(formatSupabaseUploadErrorMessage({ message: 'mime type image/webp is not supported' }, 'electromen-image'))
      .toContain('image/webp');
  });

  it('accepts a supported image with matching content bytes and WebP/JPG aliases', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const parsed = parseBase64MediaUpload(`data:image/png;base64,${png.toString('base64')}`, 'image/png');

    expect(parsed.contentType).toBe('image/png');
    expect(parsed.extension).toBe('.png');
    expect(parsed.buffer).toEqual(png);

    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const parsedJpg = parseBase64MediaUpload(`data:image/jpeg;base64,${jpg.toString('base64')}`, 'image/jpg');
    expect(parsedJpg.contentType).toBe('image/jpeg');
  });

  it('rejects MIME spoofing and unsafe object paths', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    expect(() => parseBase64MediaUpload(png.toString('base64'), 'image/jpeg'))
      .toThrow(InvalidMediaUploadError);
    expect(() => createMediaObjectKey('uploads', '../secret.png'))
      .toThrow(InvalidMediaUploadError);
    expect(getMediaContentType('intro.mp4')).toBe('video/mp4');
  });

  it('resolves MP4, WebM, and MOV video MIME types with filename fallback', () => {
    expect(resolveAllowedMediaUpload('video/mp4', 'demo.mp4')).toEqual({
      contentType: 'video/mp4',
      extension: '.mp4'
    });
    expect(resolveAllowedMediaUpload('video/webm', 'demo.webm')).toEqual({
      contentType: 'video/webm',
      extension: '.webm'
    });
    expect(resolveAllowedMediaUpload('', 'clip.mov')).toEqual({
      contentType: 'video/quicktime',
      extension: '.mov'
    });
    expect(resolveAllowedMediaUpload('video/x-quicktime', 'clip.mov')).toEqual({
      contentType: 'video/quicktime',
      extension: '.mov'
    });
  });

  it('extracts valid Supabase Storage keys from nested archived payloads and ignores external or traversal URLs', () => {
    const storageRef = { url: 'https://electromen.supabase.co', bucket: 'electromen-image' };

    expect(
      extractSupabaseObjectKeyFromUrl(
        'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/prod-1.webp',
        storageRef
      )
    ).toBe('uploads/prod-1.webp');

    expect(
      extractSupabaseObjectKeyFromUrl(
        'https://electromen.supabase.co/storage/v1/object/public/other-bucket/uploads/prod-1.webp',
        storageRef
      )
    ).toBeNull();

    expect(
      extractSupabaseObjectKeyFromUrl(
        'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/../secret.webp',
        storageRef
      )
    ).toBeNull();

    expect(
      collectSupabaseObjectKeysFromValue(
        {
          image: 'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/a.webp',
          images: [
            'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/a.webp',
            'https://electromen.supabase.co/storage/v1/object/public/electromen-image/uploads/b.webp',
            'https://cdn.other.example/photo.jpg'
          ]
        },
        storageRef
      )
    ).toEqual(['uploads/a.webp', 'uploads/b.webp']);
  });

  it('deletes object keys from Supabase Storage bucket cleanly via DELETE request', async () => {
    const secretKey = 'sb_secret_test_key_value';
    const originalFetch = globalThis.fetch;
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('apikey')).toBe(secretKey);
      expect(headers.get('authorization')).toBeNull();
      return new Response(JSON.stringify([{ name: 'uploads/old.webp' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    });
    globalThis.fetch = mockFetch as typeof fetch;

    try {
      const storage = getSupabaseStorage({
        SUPABASE_URL: 'https://electromen.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: secretKey,
        SUPABASE_STORAGE_BUCKET: 'electromen-image'
      });
      const result = await removeMediaFromSupabaseBucket(storage!, [
        'uploads/old.webp',
        'uploads/old.webp',
        '../invalid.webp'
      ]);
      expect(result.deletedKeys).toEqual(['uploads/old.webp']);
      expect(result.failedKeys).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('hard-deletes matching Supabase Auth users by UUID and email while ignoring 404s', async () => {
    const deleteUser = vi.fn(async (uid: string) => {
      if (uid === '11111111-1111-4111-8111-111111111111') {
        return { data: null, error: { status: 404, code: 'user_not_found', message: 'User not found' } };
      }
      return { data: { user: { id: uid } }, error: null };
    });
    const listUsers = vi.fn(async () => ({
      data: {
        users: [
          { id: '22222222-2222-4222-8222-222222222222', email: 'Gone@ElectroMen.bf' },
          { id: '33333333-3333-4333-8333-333333333333', email: 'other@electromen.bf' }
        ]
      },
      error: null
    }));

    const fakeStorage = {
      url: 'https://electromen.supabase.co',
      bucket: 'media',
      client: { auth: { admin: { deleteUser, listUsers } } }
    } as unknown as SupabaseStorage;

    const result = await deleteSupabaseAuthUserByIdOrEmail(
      { id: '11111111-1111-4111-8111-111111111111', email: 'gone@electromen.bf' },
      fakeStorage
    );

    expect(result.configured).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.deletedAuthUserIds).toEqual(['22222222-2222-4222-8222-222222222222']);
    expect(deleteUser).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', false);
    expect(deleteUser).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', false);
  });

  it('deletes mirror rows safely and ignores missing Supabase mirror tables', async () => {
    const from = vi.fn((table: string) => ({
      delete: () => ({
        eq: (column: string, value: string) => ({
          select: async () => {
            if (table === 'profiles') {
              return { data: null, error: { code: 'PGRST205', message: 'table does not exist' } };
            }
            if (table === 'products' && column === 'id' && value === 'prod-1') {
              return { data: [{ id: 'prod-1' }], error: null };
            }
            return { data: [], error: null };
          }
        })
      })
    }));
    const fakeStorage = {
      url: 'https://electromen.supabase.co',
      bucket: 'media',
      client: { from }
    } as unknown as SupabaseStorage;

    const ok = await deleteSupabaseMirrorRows('products', [{ column: 'id', value: 'prod-1' }], fakeStorage);
    expect(ok).toEqual({ configured: true, deletedCount: 1, errors: [] });

    const missing = await deleteSupabaseMirrorRows('profiles', [{ column: 'id', value: 'u-1' }], fakeStorage);
    expect(missing).toEqual({ configured: true, deletedCount: 0, errors: [] });

    const rejectedIdent = await deleteSupabaseMirrorRows('bad;drop', [{ column: 'id', value: '1' }], fakeStorage);
    expect(rejectedIdent.configured).toBe(false);
    expect(rejectedIdent.errors).toHaveLength(1);
  });
});
