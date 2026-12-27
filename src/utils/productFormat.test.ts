import { describe, expect, it } from 'vitest';
import type { Product } from '../data/mockData.ts';
import {
  collectRealProductSpecs,
  formatProductTitle,
  hasProductRealImage,
  isProductVisibleOnChannel,
  normalizeClientProduct,
  parseProductSpecsToRows,
  resolveProductDatasheetUrl,
  resolveProductImageUrl,
  resolveProductPlacements,
  resolveProductVisibility,
  getProductPlacementBadges,
  serializeProductSpecRows,
  withNoCacheParam
} from './productFormat.ts';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    ref: 'ELM-001',
    name: 'Module ESP32-S3',
    domain: 'electronique',
    category: 'kits',
    categoryLabel: 'Microcontrôleurs',
    price: 7500,
    stock: 10,
    inStock: true,
    description: 'Description',
    specs: [],
    hasRealPhoto: true,
    image: '/uploads/esp32.jpg',
    ...overrides
  };
}

describe('productFormat', () => {
  it('strips stray trailing periods while preserving decimals and collapsed spaces', () => {
    expect(formatProductTitle('Module   ESP32-S3.')).toBe('Module ESP32-S3');
    expect(formatProductTitle('Régulateur 3.3V .. ')).toBe('Régulateur 3.3V');
    expect(formatProductTitle('Routeur Wi-Fi 2.4 GHz...')).toBe('Routeur Wi-Fi 2.4 GHz');
    expect(formatProductTitle('  Clé USB 64Go   ')).toBe('Clé USB 64Go');
    expect(formatProductTitle(null)).toBe('');
    expect(formatProductTitle(undefined)).toBe('');
  });

  it('detects real product images accurately', () => {
    expect(hasProductRealImage(makeProduct({ image: '/uploads/a.jpg', hasRealPhoto: true }))).toBe(true);
    expect(hasProductRealImage(makeProduct({ image: 'https://cdn.example.com/a.jpg', hasRealPhoto: undefined }))).toBe(true);
    expect(hasProductRealImage(makeProduct({ image: '/uploads/a.jpg', hasRealPhoto: false }))).toBe(false);
    expect(hasProductRealImage(makeProduct({ image: '   ', hasRealPhoto: true }))).toBe(false);
  });

  it('appends cache version to /uploads images when updatedAt is present and leaves external/data URLs untouched', () => {
    const localWithUpdate = makeProduct({
      image: '/uploads/esp32.jpg',
      updatedAt: '2026-11-26T10:00:00.000Z'
    });
    expect(resolveProductImageUrl(localWithUpdate)).toBe(
      '/uploads/esp32.jpg?v=2026-11-26T10%3A00%3A00.000Z'
    );

    const externalWithUpdate = makeProduct({
      image: 'https://supabase.co/storage/v1/object/public/img.png?token=abc',
      updatedAt: '2026-11-26T10:00:00.000Z'
    });
    expect(resolveProductImageUrl(externalWithUpdate)).toBe(
      'https://supabase.co/storage/v1/object/public/img.png?token=abc'
    );

    const dataUri = makeProduct({
      image: 'data:image/png;base64,AAAA',
      updatedAt: '2026-11-26T10:00:00.000Z'
    });
    expect(resolveProductImageUrl(dataUri)).toBe('data:image/png;base64,AAAA');
  });

  it('normalizes client product fields cleanly without inventing missing values', () => {
    const normalized = normalizeClientProduct(
      makeProduct({
        name: '  Disjoncteur   40A . ',
        categoryLabel: '  Protection  ',
        brand: '   ',
        badge: '  ',
        description: '   ',
        specs: ['  ', 'Courant nominal : 40 A'],
        details: ['Courant nominal : 40 A', ''],
        datasheetUrl: 'javascript:alert(1)',
        price: 12500,
        oldPrice: 0,
        image: '',
        hasRealPhoto: true
      })
    );

    expect(normalized.name).toBe('Disjoncteur 40A');
    expect(normalized.categoryLabel).toBe('Protection');
    expect(normalized.brand).toBeUndefined();
    expect(normalized.badge).toBeUndefined();
    expect(normalized.description).toBe('');
    expect(normalized.specs).toEqual(['Courant nominal : 40 A']);
    expect(normalized.details).toEqual(['Courant nominal : 40 A']);
    expect(normalized.datasheetUrl).toBeUndefined();
    expect(normalized.pdfUrl).toBeUndefined();
    expect(normalized.price).toBe(12500);
    expect(normalized.oldPrice).toBeUndefined();
    expect(normalized.hasRealPhoto).toBe(false);
    expect(normalized.image).toBe('');
  });

  it('parses, deduplicates, and serializes structured key-value specifications without fabricated defaults', () => {
    const rows = parseProductSpecsToRows(
      ['Tension : 24V DC', 'Puissance : 120W', '  '],
      ['tension : 24V DC', 'IP65']
    );
    expect(rows).toEqual([
      { key: 'Tension', value: '24V DC' },
      { key: 'Puissance', value: '120W' },
      { key: '', value: 'IP65' }
    ]);

    expect(
      serializeProductSpecRows([
        { key: 'Tension', value: '24V DC' },
        { key: '', value: '' },
        { key: 'tension', value: '24V DC' },
        { key: '', value: 'Norme CE' }
      ])
    ).toEqual(['Tension : 24V DC', 'Norme CE']);

    expect(collectRealProductSpecs(makeProduct({ specs: [], details: [] }))).toEqual([]);
  });

  it('resolves only valid http/https or local upload datasheet URLs', () => {
    expect(
      resolveProductDatasheetUrl({ datasheetUrl: 'https://cdn.example.com/fiche.pdf' })
    ).toBe('https://cdn.example.com/fiche.pdf');
    expect(
      resolveProductDatasheetUrl({ datasheetUrl: '', pdfUrl: '/uploads/fiche-reelle.pdf' })
    ).toBe('/uploads/fiche-reelle.pdf');
    expect(resolveProductDatasheetUrl({ datasheetUrl: 'javascript:alert(1)' })).toBeNull();
    expect(resolveProductDatasheetUrl({ datasheetUrl: '' })).toBeNull();
  });

  it('replaces or appends _t cache-busting query param safely', () => {
    expect(withNoCacheParam('/api/products', 12345)).toBe('/api/products?_t=12345');
    expect(withNoCacheParam('/api/products?domain=informatique', 12345)).toBe(
      '/api/products?domain=informatique&_t=12345'
    );
    expect(withNoCacheParam('/api/products?_t=111&domain=informatique#top', 999)).toBe(
      '/api/products?domain=informatique&_t=999#top'
    );
  });

  it('defaults show_on_web and show_on_app to true and filters channels accurately', () => {
    const defaults = normalizeClientProduct(makeProduct());
    expect(defaults.show_on_web).toBe(true);
    expect(defaults.show_on_app).toBe(true);
    expect(resolveProductVisibility(defaults)).toEqual({ showOnWeb: true, showOnApp: true });

    const webOnly = normalizeClientProduct(makeProduct({ show_on_web: true, show_on_app: false }));
    expect(isProductVisibleOnChannel(webOnly, 'web')).toBe(true);
    expect(isProductVisibleOnChannel(webOnly, 'app')).toBe(false);

    const appOnly = normalizeClientProduct(makeProduct({ show_on_web: false, show_on_app: true }));
    expect(isProductVisibleOnChannel(appOnly, 'web')).toBe(false);
    expect(isProductVisibleOnChannel(appOnly, 'app')).toBe(true);
  });

  it('normalizes website & mobile app placement flags and formats Admin badges accurately', () => {
    const product = normalizeClientProduct(
      makeProduct({
        show_on_web: true,
        show_on_app: true,
        is_carousel: true,
        is_seen_section: true,
        is_discover: false,
        is_promo: true,
        is_featured: false,
        is_more_choice: true,
        app_flash: true,
        app_new: true,
        app_featured: false,
        whatsappNumber: '  +226 65 00 11 22  '
      })
    );
    expect(product.whatsappNumber).toBe('+226 65 00 11 22');
    expect(resolveProductPlacements(product)).toEqual({
      web: {
        carousel: true,
        seenSection: true,
        discover: false,
        promo: true,
        featured: false,
        moreChoice: true
      },
      app: {
        flash: true,
        isNew: true,
        featured: false
      }
    });
    expect(getProductPlacementBadges(product)).toEqual({
      webLabels: ['Carrousel', 'Tu as vu ça ?', 'Bonnes affaires', 'Encore plus'],
      appLabels: ['Flash', 'Nouveauté']
    });

    const plain = normalizeClientProduct(makeProduct({ show_on_web: true, show_on_app: true }));
    expect(getProductPlacementBadges(plain)).toEqual({
      webLabels: ['Catalogue complet'],
      appLabels: ['Catalogue mobile']
    });
  });
});
