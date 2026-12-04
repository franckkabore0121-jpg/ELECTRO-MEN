import { describe, expect, it } from 'vitest';
import { buildProductsXlsxBytes, computeExcelLegacyPasswordHash } from './xlsxExport.ts';
import type { Product } from '../data/mockData.ts';

describe('buildProductsXlsxBytes', () => {
  it('generates a strictly bounded PKZIP OOXML .xlsx catalog with title, frozen headers, real rows only, and a thick closing row', () => {
    const sampleProducts: Product[] = [
      {
        id: 'p-1',
        ref: 'EM-ESP32',
        name: 'Kit ESP32 Wi-Fi & BLE',
        brand: 'Espressif',
        category: 'kits',
        categoryLabel: 'Microcontrôleurs',
        domain: 'electronique',
        subGroupLabel: 'Cartes de développement',
        price: 16000,
        stock: 12,
        stockStatus: 'in_stock',
        inStock: true,
        description: 'Carte Wi-Fi + Bluetooth Dual Core',
        specs: ['240 MHz', '38 broches GPIO']
      },
      {
        id: 'p-2',
        ref: 'EM-DISJ-32A',
        name: 'Disjoncteur Modulaire 32A',
        category: 'protection',
        categoryLabel: 'Protection',
        domain: 'electrotechnique',
        price: 8500,
        stock: 0,
        stockStatus: 'on_order',
        inStock: false,
        description: '=SUM(A1:A2) Protection courbe C 400V <script>test</script>'
      }
    ];

    const bytes = buildProductsXlsxBytes(sampleProducts, {
      sheetName: 'Catalogue Client',
      subtitle: 'Catalogue complet',
      exportDate: new Date('2026-12-04T10:00:00Z')
    });

    // PKZIP local file header signature "PK\x03\x04"
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain('[Content_Types].xml');
    expect(decoded).toContain('xl/worksheets/sheet1.xml');

    // Bounded dimensions: Row 1 (Title) + Row 2 (Date/Subtitle) + Row 3 (Headers) + Rows 4..5 (2 Products) + Row 6 (Closing row)
    expect(decoded).toContain('<dimension ref="A1:E6"/>');
    expect(decoded).toContain('<autoFilter ref="A3:E5"/>');
    expect(decoded).not.toContain('<row r="7"');
    expect(decoded).not.toContain('r="F1"');

    // Empty gridlines hidden & trailing columns F..XFD hidden
    expect(decoded).toContain('<sheetView workbookViewId="0" showGridLines="0">');
    expect(decoded).toContain('<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>');
    expect(decoded).toContain('<col min="6" max="16384" width="0" hidden="1" customWidth="1"/>');
    expect(decoded).toContain("<definedName name=\"_xlnm.Print_Area\" localSheetId=\"0\">'Catalogue Client'!$A$1:$E$6</definedName>");

    // Title, export date, headers, and closing row with thick bottom border
    expect(decoded).toContain('Catalogue Produits - ELECTRO-MEN');
    expect(decoded).toContain('Date d&apos;exportation : 04/12/2026 · Catalogue complet');
    expect(decoded).toContain('Nom du produit');
    expect(decoded).toContain('Catégorie');
    expect(decoded).toContain('Prix (FCFA)');
    expect(decoded).toContain('Disponibilité');
    expect(decoded).toContain('Description courte');
    expect(decoded).toContain('Total des produits exportés : 2');
    expect(decoded).toContain('Fin du catalogue');
    expect(decoded).toContain('<bottom style="thick"><color rgb="FF0F172A"/></bottom>');

    // Product content + formula/XSS escaping
    expect(decoded).toContain('Kit ESP32 Wi-Fi &amp; BLE');
    expect(decoded).toContain('Électronique · Cartes de développement');
    expect(decoded).toContain('<v>16000</v>');
    expect(decoded).toContain('Disponible sur commande');
    expect(decoded).toContain('&apos;=SUM(A1:A2) Protection courbe C 400V &lt;script&gt;test&lt;/script&gt;');

    // Protection preserved
    expect(decoded).toContain('<protection locked="1"/>');
    expect(decoded).toMatch(/<sheetProtection password="[0-9A-F]{4}" sheet="1"/);
    expect(decoded).toContain('<fileSharing readOnlyRecommended="1"/>');
    expect(decoded).toMatch(/<workbookProtection workbookPassword="[0-9A-F]{4}" lockStructure="1" lockWindows="1"\/>/);
  });

  it('bounds !ref strictly to A1:E4 with closing row when exporting an empty product list', () => {
    const emptyBytes = buildProductsXlsxBytes([], {
      exportDate: new Date('2026-12-04T10:00:00Z')
    });
    const decoded = new TextDecoder().decode(emptyBytes);
    expect(decoded).toContain('<dimension ref="A1:E4"/>');
    expect(decoded).toContain('Total des produits exportés : 0');
    expect(decoded).toContain('Fin du catalogue');
    expect(decoded).not.toContain('<autoFilter');
    expect(decoded).not.toContain('<row r="5"');
    expect(computeExcelLegacyPasswordHash('test')).toBe('CBEB');
  });
});
