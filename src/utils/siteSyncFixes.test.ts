import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_ACADEMY_CONFIG, type InvestmentProject } from '../data/mockData.ts';
import { areEquivalentHeroImageUrls } from './academyPersistence.ts';
import {
  clearMissingSiteOperationColumnsCache,
  fetchBoutiquesFromSiteSupabase,
  saveAcademySettingsToSiteSupabase,
  saveBoutiqueToSiteSupabase,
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

describe('saveOperationToSiteSupabase real schema alignment', () => {
  beforeEach(() => {
    clearMissingSiteOperationColumnsCache();
  });

  it('never sends non-UUID id, maps reference/domain/target, and packs variable fields in payload JSONB', async () => {
    const insertedPayloads: Array<Record<string, unknown>> = [];
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: null, error: null }))
          }))
        })),
        insert: vi.fn((payload: Record<string, unknown>) => {
          insertedPayloads.push(JSON.parse(JSON.stringify(payload)));
          return {
            select: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: { id: '22222222-3333-4444-8555-666666666666', ...payload },
                error: null
              }))
            }))
          };
        })
      }))
    } as unknown as SupabaseClient;

    const saved = await saveOperationToSiteSupabase(buildProject(), client);

    expect(insertedPayloads).toHaveLength(1);
    const sent = insertedPayloads[0];
    expect(sent.id).toBeUndefined();
    expect(sent.reference).toBe('OP-TEST-1');
    expect(sent.domain).toBe('Électronique');
    expect(sent.target).toBe(10000000);
    expect(sent.availableShares).toBeUndefined();
    expect(sent.clauseDigest).toBeUndefined();
    expect((sent.payload as Record<string, unknown>).availableShares).toBe(200);
    expect((sent.payload as Record<string, unknown>).clauseDigest).toBe('sha256-abc123');
    expect((sent.payload as Record<string, unknown>).closeDate).toBe('2027-06-30');
    expect(saved.id).toBe('op-test-1');
    expect(saved.availableShares).toBe(200);
    expect(saved.clauseDigest).toBe('sha256-abc123');
    expect(saved.closeDate).toBe('2027-06-30');
    expect(saved.publishedOnWebsite).toBe(true);
  });

  it('fails loudly on PGRST205 missing table with SQL migration guidance', async () => {
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: null, error: null }))
          }))
        })),
        insert: vi.fn(() => ({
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

describe('public.boutiques PGRST205 diagnostics', () => {
  it('surfaces explicit migration guidance when public.boutiques is missing on read or write', async () => {
    const missingTableError = {
      code: 'PGRST205',
      message: "Could not find the table 'public.boutiques' in the schema cache"
    };
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(async () => ({ data: null, error: missingTableError })),
        upsert: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: null, error: missingTableError }))
          }))
        }))
      }))
    } as unknown as SupabaseClient;

    await expect(fetchBoutiquesFromSiteSupabase(client)).rejects.toThrow(/20261226_create_boutiques_table\.sql/);
    await expect(
      saveBoutiqueToSiteSupabase(
        {
          id: 'btq-test-1',
          name: 'Boutique Test',
          category: 'electronique',
          categoryLabel: 'Électronique',
          location: 'Ouagadougou',
          country: 'Burkina Faso',
          countryCode: 'BF',
          flag: '🇧🇫',
          activities: 'Composants électroniques',
          tabId: 'boutique_electronique',
          status: 'Actif'
        },
        client
      )
    ).rejects.toThrow(/NOTIFY pgrst, 'reload schema'/i);
  });
});
