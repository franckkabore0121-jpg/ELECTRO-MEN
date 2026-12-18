import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Course,
  InvestmentProject,
  InvestorActivity,
  InvestorDocument,
  MarketplaceBoutique,
  Product
} from '../data/mockData.ts';
import {
  SITE_SUPABASE_PRODUCT_ALLOWLIST,
  buildSiteSupabaseProductPayload,
  createSiteSupabaseClient,
  deleteActivityFromSiteSupabase,
  deleteBoutiqueFromSiteSupabase,
  deleteCourseFromSiteSupabase,
  deleteDocumentFromSiteSupabase,
  deleteOperationFromSiteSupabase,
  deleteProductFromSiteSupabase,
  fetchActivitiesFromSiteSupabase,
  fetchBoutiquesFromSiteSupabase,
  fetchCoursesFromSiteSupabase,
  fetchDocumentsFromSiteSupabase,
  fetchOperationsFromSiteSupabase,
  fetchProductsFromSiteSupabase,
  getIgnoredSiteSupabaseProductColumns,
  getProductPublicationBadge,
  getProductPublicationDestinations,
  getPublicationBadge,
  mergeAdminCatalogProducts,
  mergeAdminEntitiesByDestination,
  normalizeSiteSupabaseProductRow,
  resetIgnoredSiteSupabaseProductColumns,
  saveActivityToSiteSupabase,
  saveBoutiqueToSiteSupabase,
  saveCourseToSiteSupabase,
  saveDocumentToSiteSupabase,
  saveOperationToSiteSupabase,
  saveProductToSiteSupabase,
  toSiteSupabaseProductPayload
} from './siteSupabase.ts';

function buildSampleProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-sample-1',
    ref: 'REF-SAMPLE-1',
    name: 'Onduleur Hybride 5kVA',
    brand: 'ELECTRO-MEN',
    category: 'energie',
    categoryLabel: 'Énergie & Onduleurs',
    domain: 'electrotechnique',
    subGroup: 'energie',
    price: 450000,
    stock: 4,
    stockStatus: 'in_stock',
    inStock: true,
    description: 'Onduleur solaire hybride haute performance.',
    specs: ['5000W', '48V', 'MPPT 100A'],
    hasRealPhoto: false,
    ...overrides
  };
}

function buildSampleBoutique(overrides: Partial<MarketplaceBoutique> = {}): MarketplaceBoutique {
  return {
    id: 'btq-sample-1',
    name: 'ELECTRO-MEN Énergie',
    category: 'electrotechnique',
    categoryLabel: 'Électrotechnique',
    location: 'Ouagadougou',
    country: 'Burkina Faso',
    countryCode: 'BF',
    flag: '🇧🇫',
    activities: 'Onduleurs, tableaux industriels, solaire',
    tabId: 'boutique_electrotechnique',
    status: 'Actif',
    ...overrides
  };
}

function buildSampleCourse(overrides: Partial<Course> = {}): Course {
  return {
    id: 'course-sample-1',
    title: 'Automatisme Industriel Siemens S7',
    category: 'Électrotechnique',
    domain: 'electrotechnique',
    level: 'Intermédiaire',
    duration: '8 semaines',
    coursesCount: 10,
    modulesCount: 10,
    price: 75000,
    isFree: false,
    description: 'Programmation PLC et diagnostic de pannes.',
    syllabus: [],
    status: 'published',
    isPublished: true,
    ...overrides
  };
}

function buildSampleOperation(overrides: Partial<InvestmentProject> = {}): InvestmentProject {
  return {
    id: 'op-sample-1',
    ref: 'OP-2026-01',
    title: 'Déploiement Kits Solaires PME',
    category: 'Électrotechnique',
    sector: 'Électrotechnique',
    categoryStyle: 'cyan',
    yield: '18% / an',
    yieldType: 'Dividendes trimestriels',
    description: 'Approvisionnement et installation de systèmes hybrides.',
    duration: '12 Mois',
    risk: 'Faible',
    riskColor: 'emerald',
    targetAmount: 10000000,
    collectedAmount: 2500000,
    percent: 25,
    distribution: 'Trimestrielle',
    investorsCount: 12,
    isPublished: true,
    status: 'published',
    offerStatus: 'Ouvert',
    sharePrice: 50000,
    availableShares: 200,
    subscribedShares: 50,
    ...overrides
  };
}

function buildSampleActivity(overrides: Partial<InvestorActivity> = {}): InvestorActivity {
  return {
    id: 'act-sample-1',
    title: 'Réception conteneur onduleurs 5kVA',
    description: 'Arrivée de 120 unités au dépôt central.',
    sector: 'Électrotechnique',
    badge: 'Logistique',
    date: '2026-12-10',
    ...overrides
  };
}

function buildSampleDocument(overrides: Partial<InvestorDocument> = {}): InvestorDocument {
  return {
    id: 'doc-sample-1',
    title: 'Rapport Trimestriel T4 2026',
    description: 'Bilan complet des rendements distribués.',
    format: 'PDF',
    size: '1.4 Mo',
    url: 'https://example.com/rapport-t4.pdf',
    date: '2026-12-12',
    ...overrides
  };
}

function createMockSupabaseTableClient(rows: Record<string, unknown>[]) {
  const maybeSingleMock = vi.fn().mockImplementation(async () => ({
    data: rows[0] ?? null,
    error: null
  }));
  const selectAfterUpsertMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
  const upsertMock = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
    rows[0] = payload;
    return { select: selectAfterUpsertMock };
  });
  const selectAllMock = vi.fn().mockImplementation(async () => ({ data: rows, error: null }));
  const eqMock = vi.fn().mockResolvedValue({ error: null });
  const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });

  const fromMock = vi.fn().mockReturnValue({
    upsert: upsertMock,
    select: selectAllMock,
    delete: deleteMock
  });

  return {
    client: { from: fromMock } as unknown as SupabaseClient,
    fromMock,
    upsertMock,
    selectAllMock,
    deleteMock,
    eqMock
  };
}

describe('siteSupabase secondary client and destination helpers', () => {
  it('returns null when VITE_SITE_SUPABASE_URL or VITE_SITE_SUPABASE_ANON_KEY is missing or invalid', () => {
    expect(createSiteSupabaseClient(undefined, undefined)).toBeNull();
    expect(createSiteSupabaseClient('https://site.supabase.co', '')).toBeNull();
    expect(createSiteSupabaseClient('', 'anon-key')).toBeNull();
    expect(createSiteSupabaseClient('not-a-valid-url', 'anon-key')).toBeNull();

    const validClient = createSiteSupabaseClient(
      'https://example-site.supabase.co',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test'
    );
    expect(validClient).not.toBeNull();
  });

  it('computes Mobile, Site web, and Mobile + Site web badges accurately', () => {
    const mobileOnly = buildSampleProduct({
      publishedOnMobile: true,
      publishedOnWebsite: false
    });
    const websiteOnly = buildSampleProduct({
      publishedOnMobile: false,
      publishedOnWebsite: true
    });
    const both = buildSampleProduct({
      publishedOnMobile: true,
      publishedOnWebsite: true
    });

    expect(getProductPublicationDestinations(mobileOnly)).toEqual({
      mobile: true,
      website: false
    });
    expect(getProductPublicationBadge(mobileOnly).label).toBe('Mobile');

    expect(getProductPublicationDestinations(websiteOnly)).toEqual({
      mobile: false,
      website: true
    });
    expect(getProductPublicationBadge(websiteOnly).label).toBe('Site web');

    expect(getProductPublicationDestinations(both)).toEqual({
      mobile: true,
      website: true
    });
    expect(getProductPublicationBadge(both).label).toBe('Mobile + Site web');
  });

  it('merges mobile and website catalogs cleanly for the admin product list', () => {
    const mobileOnly = buildSampleProduct({ id: 'p-mobile', name: 'Produit Mobile' });
    const sharedMobile = buildSampleProduct({ id: 'p-shared', name: 'Produit Partagé' });
    const sharedWebsite = buildSampleProduct({
      id: 'p-shared',
      name: 'Produit Partagé',
      publishedOnWebsite: true
    });
    const websiteOnly = buildSampleProduct({
      id: 'p-web',
      name: 'Produit Site Web',
      publishedOnWebsite: true
    });

    const merged = mergeAdminCatalogProducts(
      [mobileOnly, sharedMobile],
      [sharedWebsite, websiteOnly],
      true
    );

    expect(merged).toHaveLength(3);
    expect(getProductPublicationBadge(merged.find((p) => p.id === 'p-mobile')!).label).toBe('Mobile');
    expect(getProductPublicationBadge(merged.find((p) => p.id === 'p-shared')!).label).toBe(
      'Mobile + Site web'
    );
    expect(getProductPublicationBadge(merged.find((p) => p.id === 'p-web')!).label).toBe('Site web');
  });

  it('merges boutiques, courses, operations, activities, and documents across Mobile and Site web destinations', () => {
    const mergedBoutiques = mergeAdminEntitiesByDestination(
      [buildSampleBoutique({ id: 'b-mob' }), buildSampleBoutique({ id: 'b-both' })],
      [buildSampleBoutique({ id: 'b-both' }), buildSampleBoutique({ id: 'b-web' })],
      true
    );
    expect(mergedBoutiques).toHaveLength(3);
    expect(getPublicationBadge(mergedBoutiques.find((b) => b.id === 'b-mob')).label).toBe('Mobile');
    expect(getPublicationBadge(mergedBoutiques.find((b) => b.id === 'b-both')).label).toBe('Mobile + Site web');
    expect(getPublicationBadge(mergedBoutiques.find((b) => b.id === 'b-web')).label).toBe('Site web');

    const mergedCourses = mergeAdminEntitiesByDestination(
      [buildSampleCourse({ id: 'c-mob' })],
      [buildSampleCourse({ id: 'c-web' })],
      true
    );
    expect(mergedCourses).toHaveLength(2);
    expect(getPublicationBadge(mergedCourses.find((c) => c.id === 'c-mob')).label).toBe('Mobile');
    expect(getPublicationBadge(mergedCourses.find((c) => c.id === 'c-web')).label).toBe('Site web');

    const mergedOperations = mergeAdminEntitiesByDestination(
      [buildSampleOperation({ id: 'op-both' })],
      [buildSampleOperation({ id: 'op-both' })],
      true
    );
    expect(mergedOperations).toHaveLength(1);
    expect(getPublicationBadge(mergedOperations[0]).label).toBe('Mobile + Site web');

    const mergedWithoutSiteConfig = mergeAdminEntitiesByDestination(
      [buildSampleActivity({ id: 'act-1' })],
      [buildSampleActivity({ id: 'act-web-ignored' })],
      false
    );
    expect(mergedWithoutSiteConfig).toHaveLength(1);
    expect(getPublicationBadge(mergedWithoutSiteConfig[0]).label).toBe('Mobile');
  });

  it('saves, fetches, and deletes products cleanly on siteSupabase without touching primary DB', async () => {
    const sample = buildSampleProduct({ id: 'p-web-1', name: 'Automate PLC S7' });
    const mock = createMockSupabaseTableClient([{ ...sample, isPublished: true }]);

    const saved = await saveProductToSiteSupabase(sample, mock.client);
    expect(mock.fromMock).toHaveBeenCalledWith('products');
    expect(mock.upsertMock).toHaveBeenCalledTimes(1);
    expect(saved.publishedOnWebsite).toBe(true);

    const fetched = await fetchProductsFromSiteSupabase(mock.client);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].id).toBe('p-web-1');
    expect(fetched[0].publishedOnWebsite).toBe(true);

    await deleteProductFromSiteSupabase('p-web-1', mock.client);
    expect(mock.deleteMock).toHaveBeenCalledTimes(1);
    expect(mock.eqMock).toHaveBeenCalledWith('id', 'p-web-1');
  });

  it('saves, fetches, and deletes boutiques, courses, operations, activities, and documents on siteSupabase', async () => {
    const boutique = buildSampleBoutique();
    const boutiqueMock = createMockSupabaseTableClient([]);
    const savedBoutique = await saveBoutiqueToSiteSupabase(boutique, boutiqueMock.client);
    expect(boutiqueMock.fromMock).toHaveBeenCalledWith('boutiques');
    expect(savedBoutique.publishedOnWebsite).toBe(true);
    expect((await fetchBoutiquesFromSiteSupabase(boutiqueMock.client))[0].id).toBe(boutique.id);
    await deleteBoutiqueFromSiteSupabase(boutique.id, boutiqueMock.client);
    expect(boutiqueMock.eqMock).toHaveBeenCalledWith('id', boutique.id);

    const course = buildSampleCourse();
    const courseMock = createMockSupabaseTableClient([]);
    const savedCourse = await saveCourseToSiteSupabase(course, courseMock.client);
    expect(courseMock.fromMock).toHaveBeenCalledWith('courses');
    expect(savedCourse.publishedOnWebsite).toBe(true);
    expect((await fetchCoursesFromSiteSupabase(courseMock.client))[0].id).toBe(course.id);
    await deleteCourseFromSiteSupabase(course.id, courseMock.client);
    expect(courseMock.eqMock).toHaveBeenCalledWith('id', course.id);

    const operation = buildSampleOperation();
    const opMock = createMockSupabaseTableClient([]);
    const savedOp = await saveOperationToSiteSupabase(operation, opMock.client);
    expect(opMock.fromMock).toHaveBeenCalledWith('investment_operations');
    expect(savedOp.publishedOnWebsite).toBe(true);
    expect((await fetchOperationsFromSiteSupabase(opMock.client))[0].id).toBe(operation.id);
    await deleteOperationFromSiteSupabase(operation.id, opMock.client);
    expect(opMock.eqMock).toHaveBeenCalledWith('id', operation.id);

    const activity = buildSampleActivity();
    const actMock = createMockSupabaseTableClient([]);
    const savedAct = await saveActivityToSiteSupabase(activity, actMock.client);
    expect(actMock.fromMock).toHaveBeenCalledWith('investor_activities');
    expect(savedAct.publishedOnWebsite).toBe(true);
    expect((await fetchActivitiesFromSiteSupabase(actMock.client))[0].id).toBe(activity.id);
    await deleteActivityFromSiteSupabase(activity.id, actMock.client);
    expect(actMock.eqMock).toHaveBeenCalledWith('id', activity.id);

    const doc = buildSampleDocument();
    const docMock = createMockSupabaseTableClient([]);
    const savedDoc = await saveDocumentToSiteSupabase(doc, docMock.client);
    expect(docMock.fromMock).toHaveBeenCalledWith('investor_documents');
    expect(savedDoc.publishedOnWebsite).toBe(true);
    expect((await fetchDocumentsFromSiteSupabase(docMock.client))[0].id).toBe(doc.id);
    await deleteDocumentFromSiteSupabase(doc.id, docMock.client);
    expect(docMock.eqMock).toHaveBeenCalledWith('id', doc.id);
  });

  it('rejects explicitly when siteSupabase is null on write or delete across all entities', async () => {
    const sample = buildSampleProduct();
    await expect(saveProductToSiteSupabase(sample, null)).rejects.toThrow(/siteSupabase/i);
    await expect(deleteProductFromSiteSupabase(sample.id, null)).rejects.toThrow(/siteSupabase/i);

    const boutique = buildSampleBoutique();
    await expect(saveBoutiqueToSiteSupabase(boutique, null)).rejects.toThrow(/siteSupabase/i);
    await expect(deleteBoutiqueFromSiteSupabase(boutique.id, null)).rejects.toThrow(/siteSupabase/i);

    const course = buildSampleCourse();
    await expect(saveCourseToSiteSupabase(course, null)).rejects.toThrow(/siteSupabase/i);
    await expect(deleteCourseFromSiteSupabase(course.id, null)).rejects.toThrow(/siteSupabase/i);

    const operation = buildSampleOperation();
    await expect(saveOperationToSiteSupabase(operation, null)).rejects.toThrow(/siteSupabase/i);
    await expect(deleteOperationFromSiteSupabase(operation.id, null)).rejects.toThrow(/siteSupabase/i);

    const activity = buildSampleActivity();
    await expect(saveActivityToSiteSupabase(activity, null)).rejects.toThrow(/siteSupabase/i);
    await expect(deleteActivityFromSiteSupabase(activity.id, null)).rejects.toThrow(/siteSupabase/i);

    const doc = buildSampleDocument();
    await expect(saveDocumentToSiteSupabase(doc, null)).rejects.toThrow(/siteSupabase/i);
    await expect(deleteDocumentFromSiteSupabase(doc.id, null)).rejects.toThrow(/siteSupabase/i);
  });

  it('surfaces explicit non-crashing French errors when Supabase returns an error or network rejects', async () => {
    const failingFromMock = vi.fn().mockReturnValue({
      select: vi.fn().mockRejectedValue(new Error('Failed to fetch')),
      upsert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } })
        })
      }),
      delete: vi.fn().mockReturnValue({
        eq: vi.fn().mockRejectedValue(new TypeError('NetworkError when attempting to fetch resource'))
      })
    });
    const failingClient = { from: failingFromMock } as unknown as SupabaseClient;

    await expect(fetchCoursesFromSiteSupabase(failingClient)).rejects.toThrow(/Failed to fetch/i);
    await expect(saveOperationToSiteSupabase(buildSampleOperation(), failingClient)).rejects.toThrow(
      /permission denied/i
    );
    await expect(deleteBoutiqueFromSiteSupabase('btq-1', failingClient)).rejects.toThrow(/NetworkError/i);
  });

  it('builds a strict snake_case allowlist payload with zero camelCase keys and real datasheet/PDF URLs', () => {
    resetIgnoredSiteSupabaseProductColumns();
    const withDatasheet = buildSampleProduct({
      id: 'p-doc-1',
      name: 'Onduleur Hybride 5 kVA',
      category: 'energie',
      categoryLabel: 'Énergie Solaire',
      datasheetUrl: 'https://cdn.example.com/onduleur-5kva.pdf',
      videoUrl: 'https://youtu.be/demo123',
      description: '',
      specs: ['5000W', '48V'],
      details: ['MPPT 100A'],
      isPromo: true,
      isNew: true,
      isPremium: true,
      isFlashSale: true
    });
    const payload = buildSiteSupabaseProductPayload(withDatasheet);
    const keys = Object.keys(payload).sort();
    expect(keys).toEqual([...SITE_SUPABASE_PRODUCT_ALLOWLIST].sort());
    expect('categoryLabel' in payload).toBe(false);
    expect('datasheetUrl' in payload).toBe(false);
    expect('pdfUrl' in payload).toBe(false);
    expect('videoUrl' in payload).toBe(false);
    expect('isPromo' in payload).toBe(false);
    expect('updatedAt' in payload).toBe(false);

    expect(payload.slug).toBe('onduleur-hybride-5-kva');
    expect(payload.category).toBe('energie');
    expect(payload.category_label).toBe('Énergie Solaire');
    expect(payload.datasheet_url).toBe('https://cdn.example.com/onduleur-5kva.pdf');
    expect(payload.pdf_url).toBe('https://cdn.example.com/onduleur-5kva.pdf');
    expect(payload.video_url).toBe('https://youtu.be/demo123');
    expect(payload.image_url).toBeNull();
    expect(payload.description).toBe('');
    expect(payload.is_promo).toBe(true);
    expect(payload.is_new).toBe(true);
    expect(payload.is_premium).toBe(true);
    expect(payload.flash_sale).toBe(true);

    const row = normalizeSiteSupabaseProductRow({
      ...payload,
      description: '',
      specs: []
    });
    expect(row?.datasheetUrl).toBe('https://cdn.example.com/onduleur-5kva.pdf');
    expect(row?.description).toBe('');
    expect(row?.specs).toEqual([]);
  });

  it('auto-adapts to PGRST204 missing columns in a session Set (including is_new beyond 6 columns) without failing the save', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const submittedPayloads: Record<string, unknown>[] = [];
    const onSchemaWarning = vi.fn();
    const missingColumns = [
      'category_label',
      'datasheet_url',
      'details',
      'flash_sale',
      'image_url',
      'is_new',
      'is_premium',
      'is_promo',
      'pdf_url',
      'slug',
      'video_url'
    ];

    const retryFromMock = vi.fn().mockImplementation(() => ({
      upsert: vi.fn().mockImplementation((submitted: Record<string, unknown>) => {
        submittedPayloads.push({ ...submitted });
        return {
          select: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockImplementation(async () => {
              const firstMissing = missingColumns.find((col) => col in submitted);
              if (firstMissing) {
                return {
                  data: null,
                  error: {
                    code: 'PGRST204',
                    message: `Could not find the '${firstMissing}' column of 'products' in the schema cache`
                  }
                };
              }
              return { data: submitted, error: null };
            })
          })
        };
      })
    }));

    const retryClient = { from: retryFromMock } as unknown as SupabaseClient;
    const saved = await saveProductToSiteSupabase(
      buildSampleProduct({ id: 'p-adapt-1', categoryLabel: 'Énergie', isNew: true }),
      retryClient,
      { onSchemaWarning }
    );

    expect(submittedPayloads).toHaveLength(missingColumns.length + 1);
    expect(saved.id).toBe('p-adapt-1');
    expect(saved.publishedOnWebsite).toBe(true);
    expect(getIgnoredSiteSupabaseProductColumns()).toEqual(missingColumns);
    expect(onSchemaWarning).toHaveBeenCalledTimes(1);
    expect(onSchemaWarning.mock.calls[0][0]).toContain('is_new');
    expect(onSchemaWarning.mock.calls[0][0]).toContain("NOTIFY pgrst, 'reload schema';");

    // Next save immediately omits remembered missing columns on first attempt
    submittedPayloads.length = 0;
    await saveProductToSiteSupabase(
      buildSampleProduct({ id: 'p-adapt-2', categoryLabel: 'Solaire', isNew: true }),
      retryClient
    );
    expect(submittedPayloads).toHaveLength(1);
    for (const col of missingColumns) {
      expect(col in submittedPayloads[0]).toBe(false);
    }

    resetIgnoredSiteSupabaseProductColumns();
  });

  it('caps PGRST204 adaptive retries at 15 attempts and surfaces NOTIFY pgrst hint on exhaustion', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const missingOrder = [
      'slug',
      'category_label',
      'flash_sale',
      'video_url',
      'datasheet_url',
      'pdf_url',
      'specs',
      'details',
      'image_url',
      'is_new',
      'is_premium',
      'is_promo',
      'description',
      'updated_at',
      'stock',
      'price'
    ];
    let callCount = 0;
    const exhaustiveClient = {
      from: vi.fn().mockImplementation(() => ({
        upsert: vi.fn().mockImplementation((submitted: Record<string, unknown>) => ({
          select: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockImplementation(async () => {
              callCount += 1;
              const col = missingOrder.find((c) => c in submitted);
              return {
                data: null,
                error: {
                  code: 'PGRST204',
                  message: `Could not find the '${col}' column of 'products' in the schema cache`
                }
              };
            })
          })
        }))
      }))
    } as unknown as SupabaseClient;

    await expect(
      saveProductToSiteSupabase(buildSampleProduct({ id: 'p-exhaust-1' }), exhaustiveClient)
    ).rejects.toThrow(/NOTIFY pgrst, 'reload schema';/i);
    expect(callCount).toBe(15);

    resetIgnoredSiteSupabaseProductColumns();
  });

  it('surfaces explicit GRANT DELETE, RLS and URL/key guidance on DELETE 42501 without mislabeling as network error', async () => {
    const rlsClient = {
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({
            error: {
              code: '42501',
              message: 'permission denied for table products',
              details: 'RLS policy forbids anon delete',
              hint: null
            }
          })
        })
      })
    } as unknown as SupabaseClient;

    try {
      await deleteProductFromSiteSupabase('prod-rls-1', rlsClient);
      expect.fail('Expected deleteProductFromSiteSupabase to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      const msg = (err as Error).message;
      expect(msg).toContain('permission denied for table products');
      expect(msg).toContain('code: 42501');
      expect(msg).toContain('RLS policy forbids anon delete');
      expect(msg).toContain('GRANT DELETE');
      expect(msg).toContain('RLS');
      expect(msg).toContain('VITE_SITE_SUPABASE_URL');
      expect(msg).toContain('VITE_SITE_SUPABASE_ANON_KEY');
      expect(msg).not.toContain('Erreur réseau');
    }
  });

  it('uses product domain fallback when category is empty and preserves strict snake_case alias compatibility', () => {
    const emptyCategoryPayload = toSiteSupabaseProductPayload(
      buildSampleProduct({ category: '', domain: 'electrotechnique' })
    );
    expect(emptyCategoryPayload.category).toBe('electrotechnique');
    expect('categoryLabel' in emptyCategoryPayload).toBe(false);
  });
});

