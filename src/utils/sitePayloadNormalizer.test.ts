import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearMissingColumnsCache,
  executeNormalizedSiteUpsert,
  mergeRowWithMetadataPayload,
  normalizeSiteWritePayload
} from './sitePayloadNormalizer.ts';

describe('normalizeSiteWritePayload (real siteSupabase schema)', () => {
  it('keeps only real academy_settings columns and packs extras into payload JSONB', () => {
    const res = normalizeSiteWritePayload('academy_settings', {
      id: 'default',
      domains: [{ id: 'informatique', label: 'Informatique' }],
      heroTitle: 'ELECTRO-MEN ACADÉMIQUE',
      heroImageUrl: 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/hero.webp',
      hero_cta_hidden: true,
      hero_cta: { enabled: false, label: 'Voir' },
      formations_video_url: 'https://youtu.be/abc',
      empty_state_title: 'Aucune formation',
      empty_state_message: ''
    });

    expect(res.payload.id).toBe('default');
    expect(res.payload.hero_title).toBe('ELECTRO-MEN ACADÉMIQUE');
    expect(res.payload.hero_image_url).toContain('hero.webp');
    expect(res.payload.hero_cta_hidden).toBe(true);
    expect(res.payload.empty_state_message).toBe('');
    expect(res.payload.hero_cta).toBeUndefined();
    expect(res.payload.formations_video_url).toBeUndefined();
    expect(res.payload.empty_state_title).toBeUndefined();
    expect(res.payload.payload).toEqual({
      hero_cta: { enabled: false, label: 'Voir' },
      formations_video_url: 'https://youtu.be/abc',
      empty_state_title: 'Aucune formation'
    });
  });

  it('keeps only real courses columns and packs accessUrl/imageUrl/syllabus into payload JSONB', () => {
    const res = normalizeSiteWritePayload('courses', {
      id: 'course-1',
      title: 'Solaire Pratique',
      description: 'Installation complète',
      domain: 'electrotechnique',
      category: 'Solaire',
      price: 50000,
      duration: '4 semaines',
      accessUrl: 'https://classroom.example/solaire',
      imageUrl: 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/c1.webp',
      syllabus: [{ title: 'Module 1' }],
      isPublished: true
    });

    expect(res.payload).toEqual({
      id: 'course-1',
      title: 'Solaire Pratique',
      description: 'Installation complète',
      domain: 'electrotechnique',
      category: 'Solaire',
      price: 50000,
      duration: '4 semaines',
      payload: {
        accessUrl: 'https://classroom.example/solaire',
        imageUrl: 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/c1.webp',
        syllabus: [{ title: 'Module 1' }],
        isPublished: true
      }
    });
  });

  it('strips non-UUID id for investment_operations, maps aliases, and packs subscribedShares in payload JSONB', () => {
    const res = normalizeSiteWritePayload('investment_operations', {
      id: 'op-local-1',
      ref: 'OP-2026-01',
      title: 'Atelier CMS',
      sector: 'Électronique',
      category: 'Industrie',
      status: 'published',
      targetAmount: 10000000,
      subscribedShares: 42,
      availableShares: 158,
      clauseDigest: 'sha256-xyz'
    });

    expect(res.payload.id).toBeUndefined();
    expect(res.payload.reference).toBe('OP-2026-01');
    expect(res.payload.domain).toBe('Électronique');
    expect(res.payload.target).toBe(10000000);
    expect(res.payload.payload).toEqual({
      legacy_id: 'op-local-1',
      subscribedShares: 42,
      availableShares: 158,
      clauseDigest: 'sha256-xyz'
    });
  });

  it('filters products strictly to real UUID schema columns', () => {
    const res = normalizeSiteWritePayload('products', {
      id: 'not-a-uuid',
      sku: 'EM-100',
      name: 'Onduleur 3kVA',
      brand: 'ELECTRO-MEN',
      category_id: 'also-not-uuid',
      price_fcfa: 150000,
      stock: 5,
      image_url: 'https://example.com/img.jpg'
    });

    expect(res.payload).toEqual({
      sku: 'EM-100',
      name: 'Onduleur 3kVA',
      brand: 'ELECTRO-MEN',
      price_fcfa: 150000
    });
    expect(res.payload.id).toBeUndefined();
    expect(res.payload.category_id).toBeUndefined();
  });

  it('strips non-UUID id for categories and keeps real columns only', () => {
    const res = normalizeSiteWritePayload('categories', {
      id: 'cat-solaire',
      name: 'Solaire',
      slug: 'solaire',
      display_order: 2,
      extra: 'ignored'
    });

    expect(res.payload).toEqual({ name: 'Solaire', slug: 'solaire', display_order: 2 });
    expect(res.payload.id).toBeUndefined();
  });
});

describe('executeNormalizedSiteUpsert (UUID lookup & PGRST204 handling)', () => {
  beforeEach(() => {
    clearMissingColumnsCache();
  });

  it('looks up investment_operations by reference and updates existing UUID without sending non-UUID id', async () => {
    const existingUuid = '11111111-2222-4333-8444-555555555555';
    const updateCalls: Array<{ payload: Record<string, unknown>; col: string; val: string }> = [];

    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: { id: existingUuid }, error: null }))
          }))
        })),
        update: vi.fn((payload: Record<string, unknown>) => ({
          eq: vi.fn((col: string, val: string) => {
            updateCalls.push({ payload: { ...payload }, col, val });
            return {
              select: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: { id: existingUuid, ...payload },
                  error: null
                }))
              }))
            };
          })
        }))
      }))
    } as unknown as SupabaseClient;

    const result = await executeNormalizedSiteUpsert(
      client,
      'investment_operations',
      {
        id: 'op-local-1',
        ref: 'OP-2026-01',
        title: 'Atelier CMS',
        targetAmount: 10000000,
        subscribedShares: 42
      },
      { lookupKey: 'reference' }
    );

    expect(result.error).toBeNull();
    expect(result.operation).toBe('update');
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].col).toBe('id');
    expect(updateCalls[0].val).toBe(existingUuid);
    expect(updateCalls[0].payload.id).toBeUndefined();
    const merged = mergeRowWithMetadataPayload(result.data as Record<string, unknown>);
    expect(merged.subscribedShares).toBe(42);
    expect(merged.target).toBe(10000000);
  });

  it('inserts categories without non-UUID id when slug does not exist yet', async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: null, error: null }))
          }))
        })),
        insert: vi.fn((payload: Record<string, unknown>) => {
          inserted.push({ ...payload });
          return {
            select: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', ...payload },
                error: null
              }))
            }))
          };
        })
      }))
    } as unknown as SupabaseClient;

    const result = await executeNormalizedSiteUpsert(
      client,
      'categories',
      { id: 'cat-1', name: 'Électronique', slug: 'electronique', display_order: 1 },
      { lookupKey: 'slug' }
    );

    expect(result.error).toBeNull();
    expect(result.operation).toBe('insert');
    expect(inserted).toEqual([{ name: 'Électronique', slug: 'electronique', display_order: 1 }]);
  });

  it('reports exact table and column on unrecoverable PGRST204 and strips payload if missing', async () => {
    const client = {
      from: vi.fn(() => ({
        upsert: vi.fn((payload: Record<string, unknown>) => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => {
              if ('payload' in payload) {
                return {
                  data: null,
                  error: {
                    code: 'PGRST204',
                    message: "Could not find the 'payload' column of 'courses' in the schema cache"
                  }
                };
              }
              return { data: { ...payload }, error: null };
            })
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    const result = await executeNormalizedSiteUpsert(client, 'courses', {
      id: 'course-1',
      title: 'Solaire Pratique',
      accessUrl: 'https://example.com'
    });

    expect(result.error).toBeNull();
    expect(result.attempts).toBe(2);
    expect(result.failedColumn).toBeUndefined();
    expect((result.data as Record<string, unknown>).payload).toBeUndefined();
  });

  it('never strips protected hero_image_url when explicitly protected', async () => {
    const client = {
      from: vi.fn(() => ({
        upsert: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: null,
              error: {
                code: 'PGRST204',
                message: "Could not find the 'hero_image_url' column of 'academy_settings' in the schema cache"
              }
            }))
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    const result = await executeNormalizedSiteUpsert(
      client,
      'academy_settings',
      {
        id: 'default',
        hero_image_url: 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/hero.webp'
      },
      { protectedKeys: ['id', 'hero_image_url'] }
    );

    expect(result.error).toBeTruthy();
    expect(result.failedColumn).toBe('hero_image_url');
    expect(result.attempts).toBe(1);
    expect(result.lastErrorCode).toBe('PGRST204');
    expect(result.columnErrors).toEqual([
      {
        table: 'academy_settings',
        column: 'hero_image_url',
        code: 'PGRST204',
        message: "Could not find the 'hero_image_url' column of 'academy_settings' in the schema cache"
      }
    ]);
  });

  it('preserves exact Supabase code, message, and public.investment_operations.target on recovered PGRST204', async () => {
    const warnings: Array<{ message: string; skipped: string[]; errors?: unknown[] }> = [];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rawMsg = "Could not find the 'target' column of 'investment_operations' in the schema cache";

    const client = {
      from: vi.fn(() => ({
        insert: vi.fn((payload: Record<string, unknown>) => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => {
              if ('target' in payload) {
                return {
                  data: null,
                  error: {
                    code: 'PGRST204',
                    message: rawMsg
                  }
                };
              }
              return {
                data: { id: '11111111-2222-4333-8444-555555555555', ...payload },
                error: null
              };
            })
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    try {
      const result = await executeNormalizedSiteUpsert(
        client,
        'investment_operations',
        {
          id: 'op-local-99',
          title: 'Recrutement de fonds',
          target: 10000000
        },
        {
          onSchemaWarning: (message, skipped, columnErrors) => {
            warnings.push({ message, skipped, errors: columnErrors });
          }
        }
      );

      expect(result.error).toBeNull();
      expect(result.lastErrorCode).toBe('PGRST204');
      expect(result.columnErrors).toEqual([
        {
          table: 'investment_operations',
          column: 'target',
          code: 'PGRST204',
          message: rawMsg
        }
      ]);
      expect(warnings).toHaveLength(1);
      expect(warnings[0].message).toContain('[PGRST204]');
      expect(warnings[0].message).toContain('public.investment_operations.target');
      expect(warnings[0].message).toContain(rawMsg);
      expect(warnSpy).toHaveBeenCalled();
      expect(String(warnSpy.mock.calls[0]?.[0])).toContain('[PGRST204]');
      expect(String(warnSpy.mock.calls[0]?.[0])).toContain('public.investment_operations.target');
    } finally {
      warnSpy.mockRestore();
    }
  });
});
