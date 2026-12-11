import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Product } from '../data/mockData.ts';
import {
  filterActiveCatalogProducts,
  generateAuditLogPdfBytes,
  generateProductCatalogPdfBytes,
  parseJpegMetadata,
  sanitizePdfText
} from './brandPdf.ts';
import app, { ensureServerInitialized } from '../../server.ts';
import { initializeApplicationStore, writeApplicationData } from '../../server/applicationStore.ts';
import { createUser, createUserSession, initializeUserStore } from '../../server/investorStore.ts';

function readOfficialLogoBytes(): Uint8Array {
  const logoPath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'Image_1_397aca35.jpeg');
  return new Uint8Array(fs.readFileSync(logoPath));
}

function decodePdfAsciiChunks(pdfBytes: Uint8Array): string {
  return Buffer.from(pdfBytes).toString('latin1');
}

describe('brandPdf product catalog & audit PDF generation', () => {
  it('parses the real ELECTRO-MEN JPEG logo metadata cleanly', () => {
    const logoBytes = readOfficialLogoBytes();
    const meta = parseJpegMetadata(logoBytes);
    expect(meta).not.toBeNull();
    expect(meta?.width).toBeGreaterThan(100);
    expect(meta?.height).toBeGreaterThan(100);
    expect(meta?.colorSpace).toBe('/DeviceRGB');
    expect(meta?.bitsPerComponent).toBe(8);
  });

  it('filters out inactive, draft, archived, and deleted products from client catalog PDF export', () => {
    const sampleProducts: Array<Product & Record<string, unknown>> = [
      {
        id: 'prod-active-1',
        ref: 'ELM-101',
        name: 'Variateur de Vitesse Industriel 5.5 kW',
        brand: 'Schneider Electric',
        category: 'variateurs',
        categoryLabel: 'Variateurs',
        domain: 'electrotechnique',
        price: 285000,
        description: 'Variateur triphasé haute performance pour moteurs asynchrones.',
        details: ['Tension : 380-480V', 'Puissance : 5.5 kW', 'Garantie constructeur : 12 mois'],
        stock: 6,
        isPublished: true
      },
      {
        id: 'prod-draft-2',
        ref: 'ELM-102',
        name: 'Produit Brouillon Non Publié',
        category: 'modules',
        categoryLabel: 'Modules',
        domain: 'electronique',
        price: 15000,
        description: 'Brouillon interne',
        stock: 2,
        isDraft: true,
        isPublished: true
      },
      {
        id: 'prod-unpub-3',
        ref: 'ELM-103',
        name: 'Produit Masqué',
        category: 'modules',
        categoryLabel: 'Modules',
        domain: 'electronique',
        price: 19000,
        description: 'Masqué',
        stock: 3,
        isPublished: false
      },
      {
        id: 'prod-deleted-4',
        ref: 'ELM-104',
        name: 'Produit En Corbeille',
        category: 'reseaux',
        categoryLabel: 'Réseaux',
        domain: 'informatique',
        price: 45000,
        description: 'Supprimé',
        stock: 1,
        isPublished: true,
        isDeleted: true
      }
    ];

    const activeOnly = filterActiveCatalogProducts(sampleProducts);
    expect(activeOnly.map((p) => p.id)).toEqual(['prod-active-1']);

    const pdfBytes = generateProductCatalogPdfBytes(sampleProducts, {
      logoBytes: readOfficialLogoBytes(),
      scopeLabel: 'Boutique Officielle ELECTRO-MEN'
    });
    const pdfText = decodePdfAsciiChunks(pdfBytes);

    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('/Subtype /Image');
    expect(pdfText).toContain('/Filter /DCTDecode');
    expect(pdfText).toContain('Catalogue Produits ELECTRO-MEN');
    expect(pdfText).toContain('ELM-101');
    expect(pdfText).toContain('Schneider Electric');
    expect(pdfText).toContain('285 000 FCFA');
    expect(pdfText).toContain('En stock');
    expect(pdfText).toContain('Garantie constructeur : 12 mois');
    expect(pdfText).not.toContain('Produit Brouillon Non Publié');
    expect(pdfText).not.toContain('Produit Masqué');
    expect(pdfText).not.toContain('Produit En Corbeille');
    expect(pdfText).toContain('Page 1 / 1');
  });

  it('paginates multi-page catalogs cleanly with repeated table headers and zero blue RGB operators', () => {
    const manyProducts: Product[] = Array.from({ length: 42 }, (_, idx) => ({
      id: `p-${idx + 1}`,
      ref: `ELM-${String(idx + 1).padStart(3, '0')}`,
      name: `Module Industriel Série ${idx + 1}`,
      brand: 'ELECTRO-MEN Pro',
      category: 'capteurs',
      categoryLabel: 'Capteurs & Mesures',
      domain: idx % 3 === 0 ? 'electronique' : idx % 3 === 1 ? 'electrotechnique' : 'informatique',
      price: 12000 + idx * 1500,
      description: `Description technique complète de l'équipement ${idx + 1} pour installations professionnelles.`,
      details: ['Alimentation 24V DC', 'Protection IP65', 'Garantie 12 mois'],
      stock: idx % 4 === 0 ? 0 : 8,
      stockStatus: idx % 4 === 0 ? 'on_order' : 'in_stock',
      isPublished: true
    }));

    const pdfBytes = generateProductCatalogPdfBytes(manyProducts, {
      logoBytes: readOfficialLogoBytes()
    });
    const pdfText = decodePdfAsciiChunks(pdfBytes);

    expect(pdfText).toContain('Page 1 / ');
    expect(pdfText).toContain('Page 2 / ');
    // Repeated header markers across pages
    const pageMatches = pdfText.match(/\/Type \/Page\b/g) || [];
    expect(pageMatches.length).toBeGreaterThanOrEqual(2);
    const headerLabelMatches = pdfText.match(/Nom du produit/g) || [];
    expect(headerLabelMatches.length).toBe(pageMatches.length);

    // Ensure zero blue RGB colors (B must never exceed R or G in any PDF color op)
    const colorMatches = [...pdfText.matchAll(/(\d(?:\.\d+)?)\s+(\d(?:\.\d+)?)\s+(\d(?:\.\d+)?)\s+(?:rg|RG)\b/g)];
    expect(colorMatches.length).toBeGreaterThan(0);
    for (const match of colorMatches) {
      const r = Number(match[1]);
      const g = Number(match[2]);
      const b = Number(match[3]);
      expect(b).toBeLessThanOrEqual(Math.max(r, g) + 0.001);
    }
  });

  it('sanitizes XSS/HTML/control characters before embedding text in PDF', () => {
    const cleaned = sanitizePdfText('<script>alert("xss")</script>Oscilloscope\x07 (200MHz) \\ PRO');
    expect(cleaned).not.toContain('<script>');
    expect(cleaned).not.toContain('\x07');

    const pdfBytes = generateProductCatalogPdfBytes([
      {
        id: 'xss-1',
        ref: 'XSS-01',
        name: '<img src=x onerror=alert(1)> Multimètre Pro',
        category: 'mesure',
        categoryLabel: 'Mesure',
        domain: 'electronique',
        price: 45000,
        description: '<script>steal()</script> Mesure TRMS précise (AC/DC) \\ fiable',
        stock: 4,
        isPublished: true
      }
    ]);
    const pdfText = decodePdfAsciiChunks(pdfBytes);
    expect(pdfText).not.toContain('<script>');
    expect(pdfText).not.toContain('<img');
    expect(pdfText).toContain('Multim');
  });

  it('generates structured admin audit PDF with all required traceability columns', () => {
    const pdfBytes = generateAuditLogPdfBytes(
      [
        {
          id: 'aud-1',
          date: '11/12/2026 10:15',
          author: 'Franck Kabore',
          authorRole: 'Administrateur Principal',
          actionType: 'update_product',
          entityType: 'product',
          targetId: 'prod-55',
          description: 'Mise à jour tarif disjoncteur 63A',
          ipAddress: '197.239.10.5',
          isReverted: false
        }
      ],
      {
        exportedBy: 'Franck Kabore',
        exportedByRole: 'Administrateur Principal',
        filterSummary: 'Toutes les actions • 1 entrée(s)',
        logoBytes: readOfficialLogoBytes()
      }
    );
    const pdfText = decodePdfAsciiChunks(pdfBytes);
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('/Subtype /Image');
    expect(pdfText).toContain('Franck Kabore');
    expect(pdfText).toContain('Administrateur Principal');
    expect(pdfText).toContain('update_product');
    expect(pdfText).toContain('prod-55');
    expect(pdfText).toContain('197.239.10.5');
    expect(pdfText).toContain('Actif');
  });
});

async function withServerRequest(
  pathWithQuery: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    return await new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: pathWithQuery,
          method: 'GET',
          headers
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            resolve({
              status: res.statusCode || 0,
              headers: res.headers,
              body: Buffer.concat(chunks)
            });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('GET /api/admin/audit-logs/export-pdf security & RBAC', () => {
  it('blocks unauthenticated (401) and non-view_audit admins (403), and returns valid PDF for authorized admin', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      await ensureServerInitialized();
      await initializeUserStore({
        legacyInvestorFile: 'data/__nonexistent_investors_audit_pdf__.json',
        legacyClientFile: 'data/__nonexistent_clients_audit_pdf__.json',
        legacyAdmins: () => []
      });
      await initializeApplicationStore('data/__nonexistent_app_store_audit_pdf__', {});

      await writeApplicationData('audit-logs', [
        {
          id: 'aud-test-1',
          author: 'Admin Test',
          authorRole: 'Admin Principal',
          date: '11/12/2026 09:30',
          actionType: 'create_product',
          description: 'Création multimètre Fluke 117',
          entityType: 'product',
          targetId: 'prod-117',
          ipAddress: '10.0.0.12'
        }
      ]);

      // 1. Unauthenticated -> 401
      const unauth = await withServerRequest('/api/admin/audit-logs/export-pdf');
      expect(unauth.status).toBe(401);

      // 2. Secondary admin without view_audit permission -> 403
      const noAuditAdminId = `admin-no-audit-${Date.now()}`;
      const noAuditUser = {
        id: noAuditAdminId,
        role: 'admin_secondaire' as const,
        name: 'Gestionnaire Produits',
        email: `noperm-${Date.now()}@electromen.test`,
        phone: '+22656283526',
        permissions: ['manage_products']
      };
      await createUser(noAuditUser);
      const noAuditToken = `tok-noaudit-${crypto.randomBytes(8).toString('hex')}`;
      const noAuditHash = crypto.createHash('sha256').update(noAuditToken).digest('hex');
      await createUserSession(noAuditHash, noAuditAdminId, new Date(Date.now() + 60_000));

      const forbidden = await withServerRequest('/api/admin/audit-logs/export-pdf', {
        Cookie: `electromen_admin_session=${noAuditToken}`
      });
      expect(forbidden.status).toBe(403);

      // 3. Authorized admin with view_audit -> 200 application/pdf
      const auditAdminId = `admin-audit-${Date.now()}`;
      const auditUser = {
        id: auditAdminId,
        role: 'admin_secondaire' as const,
        name: 'Auditeur Habilité',
        email: `audit-${Date.now()}@electromen.test`,
        phone: '+22665484738',
        permissions: ['view_audit']
      };
      await createUser(auditUser);
      const auditToken = `tok-audit-${crypto.randomBytes(8).toString('hex')}`;
      const auditHash = crypto.createHash('sha256').update(auditToken).digest('hex');
      await createUserSession(auditHash, auditAdminId, new Date(Date.now() + 60_000));

      const allowed = await withServerRequest('/api/admin/audit-logs/export-pdf', {
        Cookie: `electromen_admin_session=${auditToken}`
      });
      expect(allowed.status).toBe(200);
      expect(allowed.headers['content-type']).toContain('application/pdf');
      expect(allowed.headers['content-disposition']).toMatch(/journal-audit-electromen-.*\.pdf/);

      const pdfStr = allowed.body.toString('latin1');
      expect(pdfStr.startsWith('%PDF-1.4\n')).toBe(true);
      expect(pdfStr).toContain('/Subtype /Image');
      expect(pdfStr).toContain('Auditeur Habilit');
      expect(pdfStr).toContain('Fluke 117');
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      else delete process.env.DATABASE_URL;
    }
  });
});
