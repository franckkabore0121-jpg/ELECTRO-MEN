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
  checkProductExistsOnSiteSupabaseBySku,
  cleanPayloadForSite,
  clearLocalSiteSyncedProducts,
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
  isSiteProductSyncedLocally,
  isValidUUID,
  markSiteProductSyncedLocally,
  mergeAdminCatalogProducts,
  mergeAdminEntitiesByDestination,
  normalizeSiteProductCategory,
  normalizeSiteProductSku,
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
  const selectAfterWriteMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
  const upsertMock = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
    rows[0] = payload;
    return { select: selectAfterWriteMock };
  });
  const insertMock = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
    const inserted = { id: '11111111-2222-4333-8444-555555555555', ...payload };
    rows[0] = inserted;
    return {
      select: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: inserted, error: null })
      })
    };
  });
  const updateEqMock = vi.fn().mockImplementation((_col: string, val: string) => ({
    select: vi.fn().mockReturnValue({
      maybeSingle: vi.fn().mockResolvedValue({ data: { ...rows[0], id: val }, error: null })
    })
  }));
  const updateMock = vi.fn().mockImplementation((payload: Record<string, unknown>) => {
    rows[0] = { ...(rows[0] ?? {}), ...payload };
    return { eq: updateEqMock };
  });
  const selectAllMock = vi.fn().mockImplementation(async () => ({ data: rows, error: null }));
  const eqMock = vi.fn().mockResolvedValue({ error: null });
  const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });

  const fromMock = vi.fn().mockReturnValue({
    upsert: upsertMock,
    insert: insertMock,
    update: updateMock,
    select: selectAllMock,
    delete: deleteMock
  });

  return {
    client: { from: fromMock } as unknown as SupabaseClient,
    fromMock,
    upsertMock,
    insertMock,
    updateMock,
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
    const mobileOnly = buildSampleProduct({ id: 'p-mobile', ref: 'REF-MOBILE', name: 'Produit Mobile' });
    const sharedMobile = buildSampleProduct({ id: 'p-shared', ref: 'REF-SHARED', name: 'Produit Partagé' });
    const sharedWebsite = buildSampleProduct({
      id: 'p-shared',
      ref: 'REF-SHARED',
      name: 'Produit Partagé',
      publishedOnWebsite: true
    });
    const websiteOnly = buildSampleProduct({
      id: 'p-web',
      ref: 'REF-WEB',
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
    const mock = createMockSupabaseTableClient([]);

    const saved = await saveProductToSiteSupabase(sample, mock.client);
    expect(mock.fromMock).toHaveBeenCalledWith('products');
    expect(mock.insertMock).toHaveBeenCalledTimes(1);
    expect(saved.publishedOnWebsite).toBe(true);

    const fetched = await fetchProductsFromSiteSupabase(mock.client);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].id).toBe(validUuid);
    expect(fetched[0].ref).toBe('REF-SAMPLE-1');
    expect(fetched[0].price).toBe(450000);
    expect(fetched[0].description).toBe('Onduleur solaire hybride haute performance.');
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

  it('maps strictly to the exact 10 ELECTROMEN-F columns, sends image_url as "" when empty, and forbids id/category_id/created_at/non-existent columns', () => {
    resetIgnoredSiteSupabaseProductColumns();
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(isValidUUID(validUuid)).toBe(true);
    expect(isValidUUID('prod-1796406396331-2-337')).toBe(false);
    expect(isValidUUID('')).toBe(false);
    expect(isValidUUID(null)).toBe(false);

    const publishedProduct = buildSampleProduct({
      id: validUuid,
      ref: 'REF-OND-5K',
      name: 'Onduleur Hybride 5 kVA',
      brand: 'Victron',
      category: 'energie',
      categoryLabel: 'Énergie Solaire',
      domain: 'electrotechnique',
      price: 450000,
      stock: 4,
      image: '',
      images: [],
      datasheetUrl: 'https://cdn.example.com/onduleur-5kva.pdf',
      videoUrl: 'https://youtu.be/demo123',
      description: 'Onduleur haute efficacité',
      specs: ['5000W', '48V'],
      details: ['MPPT 100A'],
      isDraft: false,
      isPublished: true
    });
    const payload = buildSiteSupabaseProductPayload(publishedProduct);
    expect(Object.keys(payload).sort()).toEqual([...SITE_SUPABASE_PRODUCT_ALLOWLIST].sort());

    const forbiddenColumns = [
      'id',
      'category_id',
      'created_at',
      'price',
      'description',
      'image',
      'slug',
      'categoryLabel',
      'category_label',
      'isPublished',
      'is_published',
      'isDraft',
      'is_draft',
      'publishedOnWebsite',
      'videoUrl',
      'video_url',
      'datasheetUrl',
      'pdfUrl',
      'details',
      'updated_at',
      'updatedAt'
    ];
    for (const col of forbiddenColumns) {
      expect(col in payload).toBe(false);
    }

    expect(payload).toEqual({
      sku: 'REF-OND-5K',
      name: 'Onduleur Hybride 5 kVA',
      brand: 'Victron',
      price_fcfa: 450000,
      stock: 4,
      short_description: 'Onduleur haute efficacité',
      image_url: '',
      specs: ['5000W', '48V'],
      is_active: true,
      category: 'electrotechnique'
    });

    // Empty fields apply exact required defaults (never null for image_url)
    const fallbackPayload = buildSiteSupabaseProductPayload(
      buildSampleProduct({
        id: 'prod-fallback-1',
        ref: '',
        name: '',
        brand: '   ',
        price: -120,
        stock: -3,
        description: '   ',
        image: undefined,
        images: ['https://cdn.example.com/img-1.jpg'],
        specs: undefined,
        details: ['230V'],
        category: '',
        domain: 'informatique',
        isDraft: true
      })
    );
    expect(fallbackPayload).toEqual({
      sku: 'PROD-FALLBACK-1',
      name: 'Produit',
      brand: 'ELECTRO-MEN',
      price_fcfa: 0,
      stock: 0,
      short_description: 'Produit ELECTRO-MEN',
      image_url: 'https://cdn.example.com/img-1.jpg',
      specs: ['230V'],
      is_active: false,
      category: 'informatique'
    });

    // When image & images are absent, image_url is "" (never null)
    const noImagePayload = buildSiteSupabaseProductPayload(
      buildSampleProduct({ image: undefined, images: [] })
    );
    expect(noImagePayload.image_url).toBe('');
    expect(noImagePayload.image_url).not.toBeNull();

    // Bidirectional read normalization from ELECTROMEN-F row
    const row = normalizeSiteSupabaseProductRow({
      id: validUuid,
      ...payload,
      created_at: '2026-12-18T12:00:00Z'
    });
    expect(row?.id).toBe(validUuid);
    expect(row?.ref).toBe('REF-OND-5K');
    expect(row?.price).toBe(450000);
    expect(row?.description).toBe('Onduleur haute efficacité');
    expect(row?.image).toBe('');
    expect(row?.specs).toEqual(['5000W', '48V']);
    expect(row?.isPublished).toBe(true);
    expect(row?.isDraft).toBe(false);
    expect(row?.publishedOnWebsite).toBe(true);
  });

  it('auto-adapts to PGRST204 missing allowed columns in a session Set without failing the save', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const submittedPayloads: Record<string, unknown>[] = [];
    const onSchemaWarning = vi.fn();
    const missingColumns = ['brand', 'category', 'short_description', 'specs'];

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
      buildSampleProduct({ id: 'p-adapt-1' }),
      retryClient,
      { onSchemaWarning }
    );

    expect(submittedPayloads).toHaveLength(missingColumns.length + 1);
    expect('id' in submittedPayloads[0]).toBe(false);
    expect(submittedPayloads[0].image_url).toBe('');
    expect(saved.id).toBe('11111111-2222-4333-8444-555555555551');
    expect(saved.publishedOnWebsite).toBe(true);
    expect(getIgnoredSiteSupabaseProductColumns()).toEqual(missingColumns);
    expect(onSchemaWarning).toHaveBeenCalledTimes(1);
    expect(onSchemaWarning.mock.calls[0][0]).toContain("NOTIFY pgrst, 'reload schema';");

    submittedPayloads.length = 0;
    await saveProductToSiteSupabase(buildSampleProduct({ id: 'p-adapt-2' }), retryClient);
    expect(submittedPayloads).toHaveLength(1);
    for (const col of missingColumns) {
      expect(col in submittedPayloads[0]).toBe(false);
    }

    resetIgnoredSiteSupabaseProductColumns();
  });

  it('chooses UPDATE vs INSERT via id (if UUID) or sku/name lookup, never sends id in body, and handles 23505/42501 cleanly', async () => {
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
                  if (col === 'id' && val === realUuid) {
                    return { data: { id: realUuid }, error: null };
                  }
                  if (col === 'sku' && val === 'SKU-EXISTING') {
                    return { data: { id: realUuid }, error: null };
                  }
                  if (col === 'name' && val === 'Produit Existant Par Nom') {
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
              maybeSingle: vi.fn().mockResolvedValue({
                data: { ...payload, id: realUuid },
                error: null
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

    // 1) Valid UUID existing -> lookup by id, UPDATE without id in body
    await syncProductToSiteSupabase(
      buildSampleProduct({ id: realUuid, ref: 'REF-UUID-1' }),
      mockClient
    );
    expect(lookupOrder).toEqual([['id', realUuid]]);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].col).toBe('id');
    expect(updateCalls[0].val).toBe(realUuid);
    expect('id' in updateCalls[0].payload).toBe(false);
    expect(updateCalls[0].payload.image_url).toBe('');

    // 2) Non-UUID existing by sku -> lookup by sku, UPDATE by resolved id
    lookupOrder.length = 0;
    updateCalls.length = 0;
    await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-1796406396331-2-337', ref: 'SKU-EXISTING' }),
      mockClient
    );
    expect(lookupOrder).toEqual([['sku', 'SKU-EXISTING']]);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].col).toBe('id');
    expect(updateCalls[0].val).toBe(realUuid);

    // 3) Non-UUID existing by name fallback -> lookup sku then name, UPDATE by resolved id
    lookupOrder.length = 0;
    updateCalls.length = 0;
    await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-by-name', ref: 'SKU-ABSENT', name: 'Produit Existant Par Nom' }),
      mockClient
    );
    expect(lookupOrder).toEqual([
      ['sku', 'SKU-ABSENT'],
      ['name', 'Produit Existant Par Nom']
    ]);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].col).toBe('id');
    expect(updateCalls[0].val).toBe(realUuid);

    // 4) Non-UUID not found -> INSERT without id, category_id, or created_at, and image_url: ""
    lookupOrder.length = 0;
    await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-new-1', ref: 'SKU-NEW', name: 'Nouveau Produit' }),
      mockClient
    );
    expect(insertCalls).toHaveLength(1);
    expect('id' in insertCalls[0]).toBe(false);
    expect('category_id' in insertCalls[0]).toBe(false);
    expect('created_at' in insertCalls[0]).toBe(false);
    expect(insertCalls[0].image_url).toBe('');
    expect(insertCalls[0].sku).toBe('SKU-NEW');

    // 5) Delete non-UUID product resolves UUID by sku before calling delete().eq('id', uuid)
    await deleteProductFromSiteSupabase('prod-del-1', mockClient, {
      sku: 'SKU-EXISTING',
      name: 'Régulateur MPPT'
    });
    expect(deleteEqCalls).toEqual([['id', realUuid]]);

    // 6) 23505 on INSERT falls back immediately to UPDATE by sku
    const duplicateUpdateCalls: Array<{ col: string; val: string }> = [];
    const dupClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
            })
          })
        }),
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: {
                code: '23505',
                message: 'duplicate key value violates unique constraint "products_sku_key"',
                details: 'Key (sku)=(SKU-DUP) already exists.'
              }
            })
          })
        }),
        update: vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
          eq: vi.fn().mockImplementation((col: string, val: string) => {
            duplicateUpdateCalls.push({ col, val });
            return {
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: { ...payload, id: realUuid }, error: null })
              })
            };
          })
        }))
      }))
    } as unknown as SupabaseClient;

    await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-dup', ref: 'SKU-DUP' }),
      dupClient
    );
    expect(duplicateUpdateCalls).toEqual([{ col: 'sku', val: 'SKU-DUP' }]);

    // 7) 42501 stops immediately on attempt 1 with concise 2-line error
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

  it('keeps cleanPayloadForSite and sanitizePayloadForPostgres intact for shared helper contracts', () => {
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sanitizedInsert = sanitizePayloadForPostgres(
      { id: 'prod-not-uuid', category_id: '', name: 'Test', price: 'NaN' },
      'insert'
    );
    expect('id' in sanitizedInsert).toBe(false);
    expect('category_id' in sanitizedInsert).toBe(false);
    expect(sanitizedInsert.price).toBe(0);

    const sanitizedUpdate = sanitizePayloadForPostgres(
      { id: validUuid, created_at: '2026-12-18T10:00:00.000Z', name: 'MAJ' },
      'update'
    );
    expect('id' in sanitizedUpdate).toBe(false);
    expect('created_at' in sanitizedUpdate).toBe(false);

    expect(
      cleanPayloadForSite({ id: 'prod-abc', category_id: '', description: '', price: 0, name: 'Test' })
    ).toEqual({ price: 0, name: 'Test' });

    const aliasPayload = toSiteSupabaseProductPayload(
      buildSampleProduct({ category: '', domain: 'electrotechnique' })
    );
    expect(aliasPayload.category).toBe('electrotechnique');
    expect('category_id' in aliasPayload).toBe(false);
  });

  it('normalizes SKU and category, emits sober onSyncSuccess confirmation, re-reads sku on 23505, and deduplicates synced catalog items by SKU', async () => {
    resetIgnoredSiteSupabaseProductColumns();

    expect(normalizeSiteProductSku('  esp 32-wroom  ')).toBe('ESP-32-WROOM');
    expect(normalizeSiteProductCategory('Électrotechnique')).toBe('electrotechnique');
    expect(normalizeSiteProductCategory('Informatique & Réseaux')).toBe('informatique');
    expect(normalizeSiteProductCategory('Électronique CMS')).toBe('electronique');
    expect(normalizeSiteProductCategory('unknown', 'Info')).toBe('informatique');

    const payload = buildSiteSupabaseProductPayload(
      buildSampleProduct({
        id: 'prod-norm-1',
        ref: '  abb var 5kw  ',
        category: 'Électrotechnique',
        domain: undefined as unknown as Product['domain']
      })
    );
    expect(payload.sku).toBe('ABB-VAR-5KW');
    expect(payload.category).toBe('electrotechnique');

    // Deduplicate mobile (prod-...) + website (UUID) sharing the same normalized SKU
    const merged = mergeAdminCatalogProducts(
      [buildSampleProduct({ id: 'prod-mob-1', ref: ' esp 32-wroom ', domain: 'electronique' })],
      [
        buildSampleProduct({
          id: 'aaaaaaaa-1111-4222-8333-444444444444',
          ref: 'ESP-32-WROOM',
          domain: 'electronique',
          publishedOnWebsite: true
        })
      ],
      true
    );
    expect(merged).toHaveLength(1);
    expect(getProductPublicationBadge(merged[0]).label).toBe('Mobile + Site web');

    // 23505 on INSERT re-reads existing row by sku and performs clean UPDATE by its UUID
    const existingUuid = '77777777-6666-4555-8444-333333333333';
    let skuSelectCount = 0;
    const updateTargets: Array<{ col: string; val: string }> = [];
    const onSyncSuccess = vi.fn();

    const conflictClient = {
      from: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: string) => ({
            limit: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockImplementation(async () => {
                if (col === 'sku' && val === 'SKU-RACE') {
                  skuSelectCount += 1;
                  // First lookup returns null (simulates race), re-read after 23505 returns real UUID
                  return skuSelectCount >= 2
                    ? { data: { id: existingUuid }, error: null }
                    : { data: null, error: null };
                }
                return { data: null, error: null };
              })
            })
          }))
        }),
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: {
                code: '23505',
                message: 'duplicate key value violates unique constraint "products_sku_key"',
                details: 'Key (sku)=(SKU-RACE) already exists.'
              }
            })
          })
        }),
        update: vi.fn().mockImplementation((updatePayload: Record<string, unknown>) => ({
          eq: vi.fn().mockImplementation((col: string, val: string) => {
            updateTargets.push({ col, val });
            return {
              select: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { ...updatePayload, id: existingUuid },
                  error: null
                })
              })
            };
          })
        }))
      }))
    } as unknown as SupabaseClient;

    await syncProductToSiteSupabase(
      buildSampleProduct({ id: 'prod-race', ref: '  sku race  ' }),
      conflictClient,
      { onSyncSuccess }
    );

    expect(skuSelectCount).toBe(2);
    expect(updateTargets).toEqual([{ col: 'id', val: existingUuid }]);
    expect(onSyncSuccess).toHaveBeenCalledTimes(1);
    expect(onSyncSuccess.mock.calls[0][0]).toMatchObject({
      operation: 'update',
      status: 'mis à jour',
      sku: 'SKU-RACE',
      autoCorrected: true
    });
    expect(onSyncSuccess.mock.calls[0][0].message).toBe('OK (UPDATE confirmé) — SKU-RACE mis à jour');

    resetIgnoredSiteSupabaseProductColumns();
  });

  it('persists synced status locally by id/ref/sku, caches lightweight SKU existence checks, and never resets publishedOnWebsite to false', async () => {
    resetIgnoredSiteSupabaseProductColumns();
    const originalWindow = (globalThis as { window?: unknown }).window;
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        }
      }
    };

    try {
      clearLocalSiteSyncedProducts();
      const prod = buildSampleProduct({ id: 'prod-persist-1', ref: '  esp 8266 mod  ' });

      expect(isSiteProductSyncedLocally(prod)).toBe(false);
      markSiteProductSyncedLocally({ id: prod.id, ref: prod.ref, sku: 'ESP-8266-MOD' }, true);
      expect(isSiteProductSyncedLocally({ id: 'prod-persist-1' })).toBe(true);
      expect(isSiteProductSyncedLocally({ ref: 'ESP 8266 MOD' })).toBe(true);
      expect(isSiteProductSyncedLocally({ sku: 'esp-8266-mod' })).toBe(true);

      // Even if siteProducts is empty on reload, mergeAdminCatalogProducts keeps publishedOnWebsite = true
      const mergedReloaded = mergeAdminCatalogProducts([prod], [], true);
      expect(mergedReloaded).toHaveLength(1);
      expect(mergedReloaded[0].publishedOnWebsite).toBe(true);

      // Cached SKU existence check only hits Supabase once within TTL
      clearLocalSiteSyncedProducts();
      let selectCalls = 0;
      const existingUuid = '12121212-3434-4567-8901-abcdefabcdef';
      const existsClient = {
        from: vi.fn().mockImplementation(() => ({
          select: vi.fn().mockImplementation(() => {
            selectCalls += 1;
            return {
              eq: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: { id: existingUuid }, error: null })
                })
              })
            };
          })
        }))
      } as unknown as SupabaseClient;

      const first = await checkProductExistsOnSiteSupabaseBySku(
        { id: 'prod-check-1', ref: '  sku cache 1 ' },
        existsClient
      );
      const second = await checkProductExistsOnSiteSupabaseBySku(
        { id: 'prod-check-1', ref: 'SKU-CACHE-1' },
        existsClient
      );
      expect(first).toBe(true);
      expect(second).toBe(true);
      expect(selectCalls).toBe(1);
      expect(isSiteProductSyncedLocally({ id: 'prod-check-1' })).toBe(true);
    } finally {
      clearLocalSiteSyncedProducts();
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });
});


