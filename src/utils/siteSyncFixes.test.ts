import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_ACADEMY_CONFIG, type InvestmentProject } from '../data/mockData.ts';
import { areEquivalentHeroImageUrls } from './academyPersistence.ts';
import {
  clearMissingSiteOperationColumnsCache,
  saveAcademySettingsToSiteSupabase,
  saveOperationToSiteSupabase
} from './siteSupabase.ts';

const SAMPLE_HERO_URL =
  'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/uploads/hero-main.webp';

const buildProject = (): InvestmentProject => ({
  id: 'op-test-1',
  ref: 'OP-TEST-1',
  title: 'Ligne CMS Industrielle',
  category: 'Électronique',
  sector: 'Électronique',
  categoryStyle: 'gold',
  yield: '15% à 18%',
  yieldType: 'Dividendes directs',
  description: 'Extension atelier',
  objective: 'Financer la ligne CMS',
  duration: '12 Mois',
  risk: 'Faible',
  riskColor: 'emerald',
  targetAmount: 10000000,
  collectedAmount: 0,
  percent: 0,
  distribution: 'Trimestrielle',
  investorsCount: 0,
  isPublished: true,
  status: 'published',
  offerStatus: 'Ouvert',
  sharePrice: 50000,
  availableShares: 200,
  subscribedShares: 0,
  closeDate: '2027-06-30',
  clauseDigest: 'sha256-abc123',
  offers: []
});

describe('areEquivalentHeroImageUrls', () => {
  it('accepts identical URLs, whitespace differences, and canonical URL equivalence', () => {
    expect(areEquivalentHeroImageUrls(SAMPLE_HERO_URL, `  ${SAMPLE_HERO_URL}  `)).toBe(true);
    expect(
      areEquivalentHeroImageUrls(
        'https://SEPXMQHQLLKSEULTSEIS.supabase.co/storage/v1/object/public/electromen-image/uploads/hero-main.webp',
        SAMPLE_HERO_URL
      )
    ).toBe(true);
    expect(areEquivalentHeroImageUrls('', '   ')).toBe(true);
  });

  it('rejects genuinely different URLs or empty vs non-empty', () => {
    expect(areEquivalentHeroImageUrls(SAMPLE_HERO_URL, '')).toBe(false);
    expect(
      areEquivalentHeroImageUrls(
        SAMPLE_HERO_URL,
        'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/uploads/other.webp'
      )
    ).toBe(false);
  });
});

describe('saveOperationToSiteSupabase schema resilience', () => {
  beforeEach(() => {
    clearMissingSiteOperationColumnsCache();
  });

  it('strips missing PGRST204 camelCase columns iteratively, succeeds, and emits a schema warning', async () => {
    const sentPayloads: Array<Record<string, unknown>> = [];
    const client = {
      from: vi.fn(() => ({
        upsert: vi.fn((payload: Record<string, unknown>) => {
          sentPayloads.push({ ...payload });
          return {
            select: vi.fn(() => ({
              maybeSingle: vi.fn(async () => {
                if ('availableShares' in payload) {
                  return {
                    data: null,
                    error: {
                      code: 'PGRST204',
                      message: "Could not find the 'availableShares' column of 'investment_operations' in the schema cache"
                    }
                  };
                }
                if ('clauseDigest' in payload) {
                  return {
                    data: null,
                    error: {
                      code: 'PGRST204',
                      message: "Could not find the 'clauseDigest' column of 'investment_operations' in the schema cache"
                    }
                  };
                }
                if ('closeDate' in payload) {
                  return {
                    data: null,
                    error: {
                      code: 'PGRST204',
                      message: "Could not find the 'closeDate' column of 'investment_operations' in the schema cache"
                    }
                  };
                }
                return { data: { ...payload }, error: null };
              })
            }))
          };
        })
      }))
    } as unknown as SupabaseClient;

    const warnSpy = vi.fn();
    const saved = await saveOperationToSiteSupabase(buildProject(), client, {
      onSchemaWarning: warnSpy
    });

    expect(sentPayloads.length).toBe(4);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const skipped = warnSpy.mock.calls[0][1] as string[];
    expect(skipped).toEqual(expect.arrayContaining(['availableShares', 'clauseDigest', 'closeDate']));
    expect(saved.availableShares).toBe(200);
    expect(saved.clauseDigest).toBe('sha256-abc123');
    expect(saved.closeDate).toBe('2027-06-30');
    expect(saved.publishedOnWebsite).toBe(true);
  });

  it('fails loudly on PGRST205 missing table with SQL migration guidance', async () => {
    const client = {
      from: vi.fn(() => ({
        upsert: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: null,
              error: {
                code: 'PGRST205',
                message: "Could not find the table 'public.investment_operations' in the schema cache"
              }
            }))
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    await expect(saveOperationToSiteSupabase(buildProject(), client)).rejects.toThrow(/PGRST205/);
  });
});

describe('saveAcademySettingsToSiteSupabase diagnostics', () => {
  it('surfaces explicit 42501 RLS guidance and preserves hero_image_url on success', async () => {
    const denyClient = {
      from: vi.fn(() => ({
        upsert: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: null,
              error: { code: '42501', message: 'permission denied for table academy_settings' }
            }))
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    await expect(
      saveAcademySettingsToSiteSupabase({ ...DEFAULT_ACADEMY_CONFIG, heroImageUrl: SAMPLE_HERO_URL }, denyClient)
    ).rejects.toThrow(/42501/);

    const okClient = {
      from: vi.fn(() => ({
        upsert: vi.fn((payload: Record<string, unknown>) => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { ...payload, id: 'default' },
              error: null
            }))
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    const okRes = await saveAcademySettingsToSiteSupabase(
      { ...DEFAULT_ACADEMY_CONFIG, heroImageUrl: SAMPLE_HERO_URL },
      okClient
    );
    expect(okRes.synced).toBe(true);
    expect(okRes.verifiedHeroImageUrl).toBe(SAMPLE_HERO_URL);

    const mismatchClient = {
      from: vi.fn(() => ({
        upsert: vi.fn((payload: Record<string, unknown>) => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { ...payload, id: 'default', hero_image_url: '' },
              error: null
            }))
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    await expect(
      saveAcademySettingsToSiteSupabase({ ...DEFAULT_ACADEMY_CONFIG, heroImageUrl: SAMPLE_HERO_URL }, mismatchClient)
    ).rejects.toThrow(/Incohérence de persistance/);
  });
});
