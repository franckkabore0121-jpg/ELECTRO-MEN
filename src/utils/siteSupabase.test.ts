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
  cleanPayloadForSite,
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
  isValidUUID,
  mergeAdminCatalogProducts,
  mergeAdminEntitiesByDestination,
  normalizeSiteSupabaseProductRow,
  resetIgnoredSiteSupabaseProductColumns,
  sanitizePayloadForPostgres,
  saveActivityToSiteSupabase,
  saveBoutiqueToSiteSupabase,
  saveCourseToSiteSupabase,
  saveDocumentToSiteSupabase,
  saveOperationToSiteSupabase,
  saveProductToSiteSupabase,
  syncProductToSiteSupabase,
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
    const validUuid = '11111111-2222-4333-8444-555555555555';
    const sample = buildSampleProduct({ id: validUuid, name: 'Automate PLC S7' });
    const mock = createMockSupabaseTableClient([{ ...sample, isPublished: true }]);

    const saved = await saveProductToSiteSupabase(sample, mock.client);
    expect(mock.fromMock).toHaveBeenCalledWith('products');
    expect(mock.upsertMock).toHaveBeenCalledTimes(1);
    expect(saved.publishedOnWebsite).toBe(true);

    const fetched = await fetchProductsFromSiteSupabase(mock.client);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].id).toBe(validUuid);
    expect(fetched[0].publishedOnWebsite).toBe(true);

    await deleteProductFromSiteSupabase(validUuid, mock.client);
    expect(mock.deleteMock).toHaveBeenCalledTimes(1);
    expect(mock.eqMock).toHaveBeenCalledWith('id', validUuid);
  });

  it('saves, fetches, and deletes boutiques, courses, operations, activities, and documents on siteSupabase', async () => {
    const boutique = buildSampleBoutique({ id: '11111111-1111-4111-8111-111111111111' });
    const boutiqueMock = createMockSupabaseTableClient([]);
    const savedBoutique = await saveBoutiqueToSiteSupabase(boutique, boutiqueMock.client);
    expect(boutiqueMock.fromMock).toHaveBeenCalledWith('boutiques');
    expect(savedBoutique.publishedOnWebsite).toBe(true);
    expect((await fetchBoutiquesFromSiteSupabase(boutiqueMock.client))[0].id).toBe(boutique.id);
    await deleteBoutiqueFromSiteSupabase(boutique.id, boutiqueMock.client);
    expect(boutiqueMock.eqMock).toHaveBeenCalledWith('id', boutique.id);

    const course = buildSampleCourse({ id: '22222222-2222-4222-8222-222222222222' });
    const courseMock = createMockSupabaseTableClient([]);
    const savedCourse = await saveCourseToSiteSupabase(course, courseMock.client);
    expect(courseMock.fromMock).toHaveBeenCalledWith('courses');
    expect(savedCourse.publishedOnWebsite).toBe(true);
    expect((await fetchCoursesFromSiteSupabase(courseMock.client))[0].id).toBe(course.id);
    await deleteCourseFromSiteSupabase(course.id, courseMock.client);
    expect(courseMock.eqMock).toHaveBeenCalledWith('id', course.id);

    const operation = buildSampleOperation({ id: '33333333-3333-4333-8333-333333333333' });
    const opMock = createMockSupabaseTableClient([]);
    const savedOp = await saveOperationToSiteSupabase(operation, opMock.client);
    expect(opMock.fromMock).toHaveBeenCalledWith('investment_operations');
    expect(savedOp.publishedOnWebsite).toBe(true);
    expect((await fetchOperationsFromSiteSupabase(opMock.client))[0].id).toBe(operation.id);
    await deleteOperationFromSiteSupabase(operation.id, opMock.client);
    expect(opMock.eqMock).toHaveBeenCalledWith('id', operation.id);

    const activity = buildSampleActivity({ id: '44444444-4444-4444-8444-444444444444' });
    const actMock = createMockSupabaseTableClient([]);
    const savedAct = await saveActivityToSiteSupabase(activity, actMock.client);
    expect(actMock.fromMock).toHaveBeenCalledWith('investor_activities');
    expect(savedAct.publishedOnWebsite).toBe(true);
    expect((await fetchActivitiesFromSiteSupabase(actMock.client))[0].id).toBe(activity.id);
    await deleteActivityFromSiteSupabase(activity.id, actMock.client);
    expect(actMock.eqMock).toHaveBeenCalledWith('id', activity.id);

    const doc = buildSampleDocument({ id: '55555555-5555-4555-8555-555555555555' });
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

  it('validates UUIDs strictly, omits non-UUID id, and builds the camelCase site payload with forced publication flags', () => {
    resetIgnoredSiteSupabaseProductColumns();
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(isValidUUID(validUuid)).toBe(true);
    expect(isValidUUID('prod-1796406396331-2-337')).toBe(false);
    expect(isValidUUID('')).toBe(false);
    expect(isValidUUID(null)).toBe(false);

    const publishedWithUuid = buildSampleProduct({
      id: validUuid,
      ref: 'REF-OND-5K',
      name: 'Onduleur Hybride 5 kVA',
      brand: 'Victron',
      category: 'energie',
      categoryLabel: 'Énergie Solaire',
      domain: 'electrotechnique',
      datasheetUrl: 'https://cdn.example.com/onduleur-5kva.pdf',
      videoUrl: 'https://youtu.be/demo123',
      youtubeUrl: 'https://youtube.com/watch?v=demo123',
      description: '',
      specs: ['5000W', '48V'],
      details: ['MPPT 100A'],
      isPromo: true,
      isNew: true,
      isPremium: true,
      isFlashSale: true
    });
    const payload = buildSiteSupabaseProductPayload(publishedWithUuid);
    expect(Object.keys(payload).sort()).toEqual([...SITE_SUPABASE_PRODUCT_ALLOWLIST].sort());
    expect('category_id' in payload).toBe(false);
    expect('category_label' in payload).toBe(false);
    expect('image_url' in payload).toBe(false);
    expect('is_new' in payload).toBe(false);
    expect('updated_at' in payload).toBe(false);

    expect(payload.id).toBe(validUuid);
    expect(payload.ref).toBe('REF-OND-5K');
    expect(payload.brand).toBe('Victron');
    expect(payload.category).toBe('electrotechnique');
    expect(payload.domain).toBe('electrotechnique');
    expect(payload.categoryLabel).toBe('Énergie Solaire');
    expect(payload.datasheetUrl).toBe('https://cdn.example.com/onduleur-5kva.pdf');
    expect(payload.pdfUrl).toBe('https://cdn.example.com/onduleur-5kva.pdf');
    expect(payload.videoUrl).toBe('https://youtu.be/demo123');
    expect(payload.youtubeUrl).toBe('https://youtube.com/watch?v=demo123');
    expect(payload.image).toBeNull();
    expect(payload.images).toEqual([]);
    expect(payload.hasRealPhoto).toBe(false);
    expect(payload.description).toBe('');
    expect(payload.isPublished).toBe(true);
    expect(payload.isDraft).toBe(false);
    expect(payload.publishedOnWebsite).toBe(true);
    expect(payload.publishedOnMobile).toBe(false);
    expect(payload.isPromo).toBe(true);
    expect(payload.isNew).toBe(true);
    expect(payload.isNewArrival).toBe(true);
    expect(payload.isPremium).toBe(true);
    expect(payload.isFlashSale).toBe(true);

    // Explicit draft preserves draft state instead of forcing publishedOnWebsite: true
    const draftPayload = buildSiteSupabaseProductPayload(
      buildSampleProduct({
        id: 'prod-draft-1',
        isDraft: true,
        isPublished: false,
        publishedOnMobile: true
      })
    );
    expect('id' in draftPayload).toBe(false);
    expect(draftPayload.isDraft).toBe(true);
    expect(draftPayload.isPublished).toBe(false);
    expect(draftPayload.publishedOnWebsite).toBe(false);
    expect(draftPayload.publishedOnMobile).toBe(true);

    // Non-UUID id is NEVER sent and dirty numeric/string fields are strictly sanitized
    const nonUuidProduct = buildSampleProduct({
      id: 'prod-1796406396331-2-337',
      price: ' 12 500,50 ' as unknown as number,
      stock: '' as unknown as number,
      brand: '   ',
      image: '   ',
      datasheetUrl: '  ',
      videoUrl: '',
      isPromo: undefined,
      isNew: undefined
    });
    const nonUuidPayload = buildSiteSupabaseProductPayload(nonUuidProduct);
    expect('id' in nonUuidPayload).toBe(false);
    expect(nonUuidPayload.brand).toBeNull();
    expect(nonUuidPayload.price).toBe(12500.5);
    expect(nonUuidPayload.stock).toBe(0);
    expect(nonUuidPayload.image).toBeNull();
    expect(nonUuidPayload.datasheetUrl).toBeNull();
    expect(nonUuidPayload.pdfUrl).toBeNull();
    expect(nonUuidPayload.videoUrl).toBeNull();
    expect(nonUuidPayload.youtubeUrl).toBeNull();
    expect(nonUuidPayload.isPromo).toBe(false);
    expect(nonUuidPayload.isNew).toBe(false);

    const row = normalizeSiteSupabaseProductRow({
      ...payload,
      description: '',
      specs: []
    });
    expect(row?.datasheetUrl).toBe('https://cdn.example.com/onduleur-5kva.pdf');
    expect(row?.description).toBe('');
    expect(row?.specs).toEqual([]);
    expect(row?.isPublished).toBe(true);
    expect(row?.publishedOnWebsite).toBe(true);
  });

  it('auto-adapts to PGRST204 missing camelCase columns in a session Set without failing the save', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const submittedPayloads: Record<string, unknown>[] = [];
    const onSchemaWarning = vi.fn();
    const missingColumns = [
      'categoryLabel',
      'datasheetUrl',
      'details',
      'isFlashSale',
      'image',
      'isNew',
      'isNewArrival',
      'isPremium',
      'isPromo',
      'pdfUrl',
      'youtubeUrl',
      'videoUrl'
    ];

    const retryFromMock = vi.fn().mockImplementation(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
          })
        })
      }),
      insert: vi.fn().mockImplementation((submitted: Record<string, unknown>) => {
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
              return { data: { ...submitted, id: '11111111-2222-4333-8444-555555555551' }, error: null };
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
    expect('id' in submittedPayloads[0]).toBe(false);
    expect(saved.id).toBe('11111111-2222-4333-8444-555555555551');
    expect(saved.publishedOnWebsite).toBe(true);
    expect(getIgnoredSiteSupabaseProductColumns()).toEqual(missingColumns);
    expect(onSchemaWarning).toHaveBeenCalledTimes(1);
    expect(onSchemaWarning.mock.calls[0][0]).toContain('isNew');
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

  it('runs adaptive PGRST204 retries inside the 25-attempt loop and surfaces NOTIFY pgrst hint when all columns fail', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const missingOrder = [
      'categoryLabel',
      'isFlashSale',
      'videoUrl',
      'youtubeUrl',
      'datasheetUrl',
      'pdfUrl',
      'specs',
      'details',
      'images',
      'image',
      'hasRealPhoto',
      'isNew',
      'isNewArrival',
      'isPremium',
      'isPromo',
      'publishedOnMobile',
      'publishedOnWebsite',
      'isDraft',
      'isPublished',
      'description',
      'updatedAt',
      'stock',
      'price',
      'domain',
      'category',
      'ref',
      'name'
    ];
    let callCount = 0;
    const exhaustiveClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockImplementation((submitted: Record<string, unknown>) => ({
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
      syncProductToSiteSupabase(buildSampleProduct({ id: 'p-exhaust-1' }), exhaustiveClient)
    ).rejects.toThrow(/NOTIFY pgrst, 'reload schema';/i);
    expect(callCount).toBeLessThanOrEqual(25);
    expect(callCount).toBeGreaterThan(15);

    resetIgnoredSiteSupabaseProductColumns();
  });

  it('surfaces explicit 2-line GRANT DELETE, RLS and URL/key guidance on DELETE 42501 without mislabeling as network error', async () => {
    const validUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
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
      await deleteProductFromSiteSupabase(validUuid, rlsClient);
      expect.fail('Expected deleteProductFromSiteSupabase to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      const msg = (err as Error).message;
      expect(msg.split('\n')).toHaveLength(2);
      expect(msg).toContain('permission denied for table products');
      expect(msg).toContain('code: 42501');
      expect(msg).toContain('GRANT DELETE');
      expect(msg).toContain('RLS');
      expect(msg).toContain('VITE_SITE_SUPABASE_URL');
      expect(msg).toContain('VITE_SITE_SUPABASE_ANON_KEY');
      expect(msg).not.toContain('Erreur réseau');
    }
  });

  it('self-heals 23502, 22P02, 22001, 23503, 23514 inside syncProductToSiteSupabase and stops immediately on 42501', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onSchemaWarning = vi.fn();
    const longName = 'Onduleur Industrielle Haute Puissance '.repeat(5);
    let step = 0;
    const seenPayloads: Record<string, unknown>[] = [];

    const healingClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          seenPayloads.push({ ...payload });
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockImplementation(async () => {
                step += 1;
                if (step === 1) {
                  return {
                    data: null,
                    error: { code: '23502', message: 'null value in column "brand" violates not-null constraint' }
                  };
                }
                if (step === 2) {
                  return {
                    data: null,
                    error: { code: '23502', message: 'null value in column "metadata" violates not-null constraint' }
                  };
                }
                if (step === 3) {
                  return {
                    data: null,
                    error: { code: '22001', message: 'value too long for type character varying(100)' }
                  };
                }
                if (step === 4) {
                  return {
                    data: null,
                    error: {
                      code: '23503',
                      message: 'insert or update on table "products" violates foreign key constraint',
                      details: 'Key (category)=(electrotechnique) is not present in table "categories".'
                    }
                  };
                }
                if (step === 5) {
                  return {
                    data: null,
                    error: {
                      code: '23514',
                      message: 'new row for relation "products" violates check constraint "products_price_check"'
                    }
                  };
                }
                if (step === 6) {
                  return {
                    data: null,
                    error: {
                      code: '22P02',
                      message: 'invalid input syntax for type json on column "specs"'
                    }
                  };
                }
                return { data: { ...payload, id: '12345678-1234-4234-8234-1234567890ab' }, error: null };
              })
            })
          };
        })
      }))
    } as unknown as SupabaseClient;

    const saved = await syncProductToSiteSupabase(
      buildSampleProduct({
        id: 'prod-1796406396331-99',
        brand: undefined,
        name: longName,
        price: -500
      }),
      healingClient,
      { onSchemaWarning }
    );

    expect(saved.id).toBe('12345678-1234-4234-8234-1234567890ab');
    expect('id' in seenPayloads[0]).toBe(false);
    expect(seenPayloads[1].brand).toBe('ELECTRO-MEN');
    expect(seenPayloads[2].metadata).toEqual({});
    expect(String(seenPayloads[3].name).length).toBeLessThanOrEqual(100);
    expect(seenPayloads[4].category).toBeNull();
    expect(seenPayloads[5].price).toBe(0);
    expect(seenPayloads[6].specs).toEqual({});
    expect(onSchemaWarning).toHaveBeenCalledTimes(1);

    // 42501 stops immediately on attempt 1 with concise 2-line error
    let rlsAttempts = 0;
    const rlsWriteClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockImplementation(() => {
          rlsAttempts += 1;
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null,
                error: { code: '42501', message: 'permission denied for table products' }
              })
            })
          };
        })
      }))
    } as unknown as SupabaseClient;

    await expect(
      syncProductToSiteSupabase(buildSampleProduct({ id: 'prod-rls-write' }), rlsWriteClient)
    ).rejects.toThrow(/GRANT INSERT, UPDATE[\s\S]*RLS/i);
    expect(rlsAttempts).toBe(1);

    warnSpy.mockRestore();
    resetIgnoredSiteSupabaseProductColumns();
  });

  it('never sends non-UUID id on insert/update/delete, resolves UUID by ref first then slug/name, and handles 23505 cleanly', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const realUuid = '99999999-8888-4777-8666-555555555555';
    const lookupOrder: Array<[string, string]> = [];
    const insertCalls: Record<string, unknown>[] = [];
    const updateCalls: Array<{ col: string; val: string; payload: Record<string, unknown> }> = [];
    const deleteEqCalls: Array<[string, string]> = [];

    const mockClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: string) => {
            lookupOrder.push([col, val]);
            return {
              limit: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockImplementation(async () => {
                  if (col === 'ref' && val === 'REF-EXISTING') {
                    return { data: { id: realUuid }, error: null };
                  }
                  if (col === 'slug' && val === 'regulateur-mppt-60a') {
                    return { data: { id: realUuid }, error: null };
                  }
                  return { data: null, error: null };
                })
              })
            };
          })
        }),
        insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          insertCalls.push({ ...payload });
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockImplementation(async () => {
                if (!('brand_label' in payload)) {
                  return {
                    data: null,
                    error: {
                      code: '23502',
                      message: 'null value in column "brand_label" of relation "products" violates not-null constraint'
                    }
                  };
                }
                return {
                  data: null,
                  error: {
                    code: '23505',
                    message: 'duplicate key value violates unique constraint "products_ref_key"',
                    details: 'Key (ref)=(REF-SAMPLE-1) already exists.'
                  }
                };
              })
            })
          };
        }),
        update: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
          eq: vi.fn().mockImplementation((col: string, val: string) => {
            updateCalls.push({ col, val, payload: { ...payload } });
            return {
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { ...payload, id: realUuid },
                  error: null
                })
              })
            };
          })
        })),
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation(async (col: string, val: string) => {
            deleteEqCalls.push([col, val]);
            return { error: null };
          })
        })
      }))
    } as unknown as SupabaseClient;

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // Case 1: New non-UUID product -> INSERT without id, handles 23502 then 23505 -> UPDATE by ref
    const saved = await saveProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-1796406396331-2-337', name: 'Onduleur Hybride 5kVA' }),
      mockClient
    );
    expect(lookupOrder[0]).toEqual(['ref', 'REF-SAMPLE-1']);
    expect(saved.id).toBe(realUuid);
    expect(insertCalls).toHaveLength(2);
    expect('id' in insertCalls[0]).toBe(false);
    expect(insertCalls[1].brand_label).toBe('N/A');
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].col).toBe('ref');
    expect(updateCalls[0].val).toBe('REF-SAMPLE-1');
    expect('id' in updateCalls[0].payload).toBe(false);

    // Case 2: Non-UUID product matched by ref FIRST -> direct UPDATE by real UUID (no id in body)
    lookupOrder.length = 0;
    updateCalls.length = 0;
    await saveProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-mobile-ref', ref: 'REF-EXISTING', name: 'Régulateur MPPT 60A' }),
      mockClient
    );
    expect(lookupOrder).toEqual([['ref', 'REF-EXISTING']]);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].col).toBe('id');
    expect(updateCalls[0].val).toBe(realUuid);
    expect('id' in updateCalls[0].payload).toBe(false);

    // Case 3: Delete non-UUID product resolves real UUID by ref FIRST before deleting
    lookupOrder.length = 0;
    await deleteProductFromSiteSupabase('prod-mobile-ref', mockClient, {
      ref: 'REF-EXISTING',
      slug: 'regulateur-mppt-60a',
      name: 'Régulateur MPPT 60A'
    });
    expect(lookupOrder).toEqual([['ref', 'REF-EXISTING']]);
    expect(deleteEqCalls).toEqual([['id', realUuid]]);

    // Case 4: Delete non-UUID product not present on siteSupabase skips cleanly without 22P02
    deleteEqCalls.length = 0;
    await deleteProductFromSiteSupabase('prod-unknown-999', mockClient, {
      ref: 'REF-UNKNOWN',
      slug: 'produit-inexistant',
      name: 'Produit Inexistant'
    });
    expect(deleteEqCalls).toEqual([]);

    warnSpy.mockRestore();
    resetIgnoredSiteSupabaseProductColumns();
  });

  it('does not block on category_id (23502/22P02), sanitizes payloads strictly, and stops repeated errors via seenErrors', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 1. sanitizePayloadForPostgres rules
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sanitizedInsert = sanitizePayloadForPostgres(
      {
        id: 'prod-not-uuid',
        category_id: '',
        owner_uuid: 'bad',
        created_at: '2026-12-18T10:00:00.000Z',
        updatedAt: '',
        release_date: 'not-a-date',
        image: '',
        datasheetUrl: '   ',
        pdfUrl: '',
        videoUrl: '',
        youtubeUrl: '',
        price: 'NaN',
        stock: '',
        quantity: Number.POSITIVE_INFINITY,
        isPromo: 1,
        hasRealPhoto: 0,
        isFlashSale: 'yes',
        isPublished: null,
        extra_undef: undefined
      },
      'insert'
    );
    expect('id' in sanitizedInsert).toBe(false);
    expect('category_id' in sanitizedInsert).toBe(false);
    expect('owner_uuid' in sanitizedInsert).toBe(false);
    expect(sanitizedInsert.created_at).toBe('2026-12-18T10:00:00.000Z');
    expect('updatedAt' in sanitizedInsert).toBe(false);
    expect('release_date' in sanitizedInsert).toBe(false);
    expect(sanitizedInsert.image).toBeNull();
    expect(sanitizedInsert.datasheetUrl).toBeNull();
    expect(sanitizedInsert.pdfUrl).toBeNull();
    expect(sanitizedInsert.videoUrl).toBeNull();
    expect(sanitizedInsert.youtubeUrl).toBeNull();
    expect(sanitizedInsert.price).toBe(0);
    expect(sanitizedInsert.stock).toBe(0);
    expect(sanitizedInsert.quantity).toBe(0);
    expect(sanitizedInsert.isPromo).toBe(true);
    expect(sanitizedInsert.hasRealPhoto).toBe(false);
    expect(sanitizedInsert.isFlashSale).toBe(true);
    expect(sanitizedInsert.isPublished).toBe(false);
    expect('extra_undef' in sanitizedInsert).toBe(false);

    // UPDATE always strips id and created_at/createdAt
    const sanitizedUpdate = sanitizePayloadForPostgres(
      {
        id: validUuid,
        createdAt: '2026-12-18T10:00:00.000Z',
        name: 'Produit MAJ'
      },
      'update'
    );
    expect('id' in sanitizedUpdate).toBe(false);
    expect('createdAt' in sanitizedUpdate).toBe(false);
    expect(sanitizedUpdate.name).toBe('Produit MAJ');

    // 2. category_id reported in 23502 or 22P02 is removed/ignored and adaptive loop continues
    let catStep = 0;
    const categoryIdClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
          select: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockImplementation(async () => {
              catStep += 1;
              if (catStep === 1) {
                return {
                  data: null,
                  error: {
                    code: '23502',
                    message: 'null value in column "category_id" of relation "products" violates not-null constraint'
                  }
                };
              }
              if (catStep === 2) {
                return {
                  data: null,
                  error: {
                    code: '22P02',
                    message: 'invalid input syntax for type uuid on column "category_id"'
                  }
                };
              }
              return { data: { ...payload, id: validUuid }, error: null };
            })
          })
        }))
      }))
    } as unknown as SupabaseClient;

    const savedWithoutCategoryId = await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-cat-id-tolerant' }),
      categoryIdClient
    );
    expect(savedWithoutCategoryId.id).toBe(validUuid);
    expect(catStep).toBe(3);
    expect(getIgnoredSiteSupabaseProductColumns()).toContain('category_id');

    // 3. 23502 on PK id in INSERT generates a valid UUID (never prod-...)
    const pkPayloads: Record<string, unknown>[] = [];
    let pkStep = 0;
    const pkClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          pkPayloads.push({ ...payload });
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockImplementation(async () => {
                pkStep += 1;
                if (pkStep === 1) {
                  return {
                    data: null,
                    error: {
                      code: '23502',
                      message: 'null value in column "id" of relation "products" violates not-null constraint'
                    }
                  };
                }
                return { data: payload, error: null };
              })
            })
          };
        })
      }))
    } as unknown as SupabaseClient;

    const savedWithGeneratedUuid = await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-no-default-uuid' }),
      pkClient
    );
    expect('id' in pkPayloads[0]).toBe(false);
    expect(isValidUUID(pkPayloads[1].id)).toBe(true);
    expect(isValidUUID(savedWithGeneratedUuid.id)).toBe(true);

    // 4. seenErrors stops immediately when exact same error repeats twice
    let repeatAttempts = 0;
    const repeatingClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockImplementation(() => {
          repeatAttempts += 1;
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null,
                error: {
                  code: '22P02',
                  message: 'invalid input syntax for type numeric on column "price"'
                }
              })
            })
          };
        })
      }))
    } as unknown as SupabaseClient;

    await expect(
      syncProductToSiteSupabase(buildSampleProduct({ id: 'prod-repeat-loop' }), repeatingClient)
    ).rejects.toThrow(/erreur répétée 22P02/i);
    expect(repeatAttempts).toBe(2);

    // 5. cleanPayloadForSite strictly strips non-UUID id, empty strings, and undefined
    const cleanedRaw = cleanPayloadForSite({
      id: 'prod-abc',
      category_id: '',
      owner_uuid: 'bad',
      description: '',
      price: 0,
      isPromo: false,
      extra_undef: undefined,
      name: 'Produit test'
    });
    expect(cleanedRaw).toEqual({
      price: 0,
      isPromo: false,
      name: 'Produit test'
    });

    warnSpy.mockRestore();
    resetIgnoredSiteSupabaseProductColumns();
  });

  it('uses product domain as category for electromen-site-officiel and keeps alias compatibility', () => {
    const emptyCategoryPayload = toSiteSupabaseProductPayload(
      buildSampleProduct({ category: '', domain: 'electrotechnique' })
    );
    expect(emptyCategoryPayload.category).toBe('electrotechnique');
    expect(emptyCategoryPayload.domain).toBe('electrotechnique');
    expect('categoryLabel' in emptyCategoryPayload).toBe(true);
    expect('category_id' in emptyCategoryPayload).toBe(false);
  });
});

