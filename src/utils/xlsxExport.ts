import { Product, getProductStockStatus, getStockStatusLabel } from '../data/mockData.ts';

export interface ProductXlsxExportOptions {
  sheetName?: string;
  filename?: string;
  title?: string;
  subtitle?: string;
  exportDate?: Date;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function escapeXml(value: string): string {
  // Strip invalid XML 1.0 control characters before escaping entities
  const clean = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSpreadsheetFormulaText(value: string): string {
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';
  if (/^[=+\-@\t]/.test(normalized)) {
    return `'${normalized}`;
  }
  return normalized;
}

function toColumnLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').trim();
  return (cleaned || 'Catalogue Produits').slice(0, 31);
}

function formatBoutiqueShortLabel(domain?: string): string {
  switch (domain) {
    case 'electronique':
      return 'Électronique';
    case 'electrotechnique':
      return 'Électrotechnique';
    case 'informatique':
      return 'Informatique';
    default:
      return '';
  }
}

function formatProductCategory(product: Product): string {
  const boutique = formatBoutiqueShortLabel(product.domain);
  const category = (product.subGroupLabel || product.categoryLabel || product.category || 'Général').trim();
  if (boutique && category && !category.toLowerCase().includes(boutique.toLowerCase())) {
    return `${boutique} · ${category}`;
  }
  return category || boutique || 'Général';
}

function formatShortDescription(product: Product): string {
  const rawDesc = typeof product.description === 'string'
    ? product.description.replace(/\s+/g, ' ').trim()
    : '';
  const specs = Array.isArray(product.specs)
    ? product.specs.map((item) => item.replace(/\s+/g, ' ').trim()).filter(Boolean)
    : [];

  const baseText = rawDesc || specs.join(' · ');
  if (!baseText) return '—';
  if (baseText.length <= 160) return baseText;

  const sliced = baseText.slice(0, 157);
  const lastSpace = sliced.lastIndexOf(' ');
  const cleanCut = lastSpace > 90 ? sliced.slice(0, lastSpace) : sliced;
  return `${cleanCut.trimEnd()}…`;
}

function formatFrenchExportDate(date: Date): string {
  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function buildStoredZip(entries: ZipEntry[]): Uint8Array {
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.name);
    const data = entry.data;
    const checksum = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  archive.set(eocd, cursor);
  return archive;
}

export function computeExcelLegacyPasswordHash(password: string): string {
  const length = password.length;
  if (length === 0) return '0000';
  let hash = 0;
  for (let i = length - 1; i >= 0; i--) {
    const charCode = password.charCodeAt(i) & 0xff;
    hash = ((hash >> 14) & 0x01) | ((hash << 1) & 0x7fff);
    hash ^= charCode;
  }
  hash = ((hash >> 14) & 0x01) | ((hash << 1) & 0x7fff);
  hash ^= length ^ 0xce4b;
  return (hash & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

function generateRandomProtectionPassword(length = 24): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*_-+=';
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  const randomBytes = new Uint8Array(length);
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < length; i++) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let password = '';
  for (let i = 0; i < length; i++) {
    password += alphabet[randomBytes[i] % alphabet.length];
  }
  return password;
}

export function buildProductsXlsxBytes(
  productsToExport: Product[],
  options: ProductXlsxExportOptions = {}
): Uint8Array {
  const sheetName = sanitizeSheetName(options.sheetName || 'Catalogue Produits');
  const exportDate = options.exportDate instanceof Date && !Number.isNaN(options.exportDate.getTime())
    ? options.exportDate
    : new Date();
  const titleText = sanitizeSpreadsheetFormulaText(options.title || 'Catalogue Produits - ELECTRO-MEN');
  const subtitleParts = [`Date d'exportation : ${formatFrenchExportDate(exportDate)}`];
  if (options.subtitle && options.subtitle.trim()) {
    subtitleParts.push(options.subtitle.trim());
  }
  const subtitleText = sanitizeSpreadsheetFormulaText(subtitleParts.join(' · '));

  const headers = [
    'Nom du produit',
    'Catégorie',
    'Prix (FCFA)',
    'Disponibilité',
    'Description courte'
  ];

  type CellValue = string | number;
  const rows: CellValue[][] = productsToExport.map((product) => {
    const stockStatus = getProductStockStatus(product);
    const availabilityLabel = getStockStatusLabel(stockStatus);
    const price = Number.isFinite(Number(product.price)) ? Math.max(0, Math.round(Number(product.price))) : 0;

    return [
      sanitizeSpreadsheetFormulaText(product.name || ''),
      sanitizeSpreadsheetFormulaText(formatProductCategory(product)),
      price,
      sanitizeSpreadsheetFormulaText(availabilityLabel),
      sanitizeSpreadsheetFormulaText(formatShortDescription(product))
    ];
  });

  // Auto-fit column widths strictly based on header + real product rows (no spillover)
  const minWidths = [26, 22, 15, 20, 36];
  const maxWidths = [46, 36, 20, 26, 58];
  const colWidths = headers.map((header, colIdx) => {
    let widest = header.length;
    for (const row of rows) {
      const val = row[colIdx];
      const len = typeof val === 'number'
        ? val.toLocaleString('fr-FR').length
        : String(val).split('\n').reduce((m, line) => Math.max(m, line.length), 0);
      if (len > widest) widest = len;
    }
    return Math.min(maxWidths[colIdx], Math.max(minWidths[colIdx], widest + 4));
  });

  // Hide all unused trailing columns beyond the table (F..XFD) so Excel stops cleanly at column E
  const colsXml = [
    ...colWidths.map((width, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`),
    `<col min="${headers.length + 1}" max="16384" width="0" hidden="1" customWidth="1"/>`
  ].join('');

  const lastColLetter = toColumnLetter(headers.length - 1);
  const headerRowNum = 3;
  const firstProductRowNum = 4;
  const lastProductRowNum = rows.length > 0 ? headerRowNum + rows.length : headerRowNum;
  const closingRowNum = rows.length > 0 ? lastProductRowNum + 1 : headerRowNum + 1;
  const sheetRef = `A1:${lastColLetter}${closingRowNum}`;
  const sheetPasswordHash = computeExcelLegacyPasswordHash(generateRandomProtectionPassword());
  const workbookPasswordHash = computeExcelLegacyPasswordHash(generateRandomProtectionPassword());

  // Styles:
  // 0: Normal default (no border, no fill — cells outside the bounded table stay clean/blank)
  // 1: Row 1 Title banner (14pt bold white on #0F172A, thin #0F172A border)
  // 2: Row 2 Export date subtitle (10pt italic #334155 on #F1F5F9, medium bottom #0F172A)
  // 3: Row 3 Frozen column headers (11pt bold white on #1E293B, medium bottom #0F172A)
  // 4 / 5: Body text (left-aligned, wrapText, thin #CBD5E1 border, white / #F8FAFC zebra)
  // 6 / 7: Body price #,##0 (right-aligned, bold #0F172A, thin #CBD5E1 border, white / #F8FAFC zebra)
  // 8 / 9: Body availability (center-aligned, thin #CBD5E1 border, white / #F8FAFC zebra)
  // 10: Closing row left ("Total des produits exportés : X" — medium top + THICK bottom #0F172A, #E2E8F0)
  // 11: Closing row right ("Fin du catalogue" — medium top + THICK bottom #0F172A, #E2E8F0)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="7">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FF334155"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10.5"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF334155"/><name val="Calibri"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="6">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF0F172A"/></left>
      <right style="thin"><color rgb="FF0F172A"/></right>
      <top style="thin"><color rgb="FF0F172A"/></top>
      <bottom style="thin"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="medium"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF334155"/></left>
      <right style="thin"><color rgb="FF334155"/></right>
      <top style="thin"><color rgb="FF334155"/></top>
      <bottom style="medium"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="medium"><color rgb="FF0F172A"/></top>
      <bottom style="thick"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="12">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1">
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="right" vertical="center"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="164" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="right" vertical="center"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="5" fillId="6" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="left" vertical="center"/>
      <protection locked="1"/>
    </xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">
      <alignment horizontal="right" vertical="center"/>
      <protection locked="1"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;

  const titleRowCellsXml = headers
    .map((_, colIdx) => {
      const ref = `${toColumnLetter(colIdx)}1`;
      if (colIdx === 0) {
        return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(titleText)}</t></is></c>`;
      }
      return `<c r="${ref}" s="1"/>`;
    })
    .join('');

  const subtitleRowCellsXml = headers
    .map((_, colIdx) => {
      const ref = `${toColumnLetter(colIdx)}2`;
      if (colIdx === 0) {
        return `<c r="${ref}" t="inlineStr" s="2"><is><t xml:space="preserve">${escapeXml(subtitleText)}</t></is></c>`;
      }
      return `<c r="${ref}" s="2"/>`;
    })
    .join('');

  const headerCellsXml = headers
    .map((label, colIdx) => {
      const ref = `${toColumnLetter(colIdx)}${headerRowNum}`;
      return `<c r="${ref}" t="inlineStr" s="3"><is><t xml:space="preserve">${escapeXml(label)}</t></is></c>`;
    })
    .join('');

  const bodyRowsXml = rows
    .map((row, rowIdx) => {
      const rowNum = firstProductRowNum + rowIdx;
      const isEvenRow = rowIdx % 2 === 1;
      const textStyle = isEvenRow ? 5 : 4;
      const priceStyle = isEvenRow ? 7 : 6;
      const centerStyle = isEvenRow ? 9 : 8;

      // Estimate readable row height when wrapped text spans multiple lines
      let maxLines = 1;
      row.forEach((val, colIdx) => {
        if (typeof val === 'string') {
          const usableWidth = Math.max(12, colWidths[colIdx] - 3);
          const wrappedLines = Math.max(1, Math.ceil(val.length / usableWidth));
          if (wrappedLines > maxLines) maxLines = wrappedLines;
        }
      });
      const rowHeight = Math.min(68, Math.max(24, maxLines * 15 + 8));

      const cells = row
        .map((val, colIdx) => {
          const ref = `${toColumnLetter(colIdx)}${rowNum}`;
          if (typeof val === 'number') {
            return `<c r="${ref}" s="${priceStyle}"><v>${val}</v></c>`;
          }
          const styleId = colIdx === 3 ? centerStyle : textStyle;
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
        })
        .join('');

      return `<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cells}</row>`;
    })
    .join('');

  const totalLabel = `Total des produits exportés : ${rows.length}`;
  const closingLabel = 'Fin du catalogue';
  const closingCellsXml = [
    `<c r="A${closingRowNum}" t="inlineStr" s="10"><is><t xml:space="preserve">${escapeXml(totalLabel)}</t></is></c>`,
    `<c r="B${closingRowNum}" s="10"/>`,
    `<c r="C${closingRowNum}" s="10"/>`,
    `<c r="D${closingRowNum}" t="inlineStr" s="11"><is><t xml:space="preserve">${escapeXml(closingLabel)}</t></is></c>`,
    `<c r="E${closingRowNum}" s="11"/>`
  ].join('');

  const autoFilterXml = rows.length > 0
    ? `<autoFilter ref="A${headerRowNum}:${lastColLetter}${lastProductRowNum}"/>`
    : '';

  const mergeCells = [
    `<mergeCell ref="A1:${lastColLetter}1"/>`,
    `<mergeCell ref="A2:${lastColLetter}2"/>`,
    `<mergeCell ref="A${closingRowNum}:C${closingRowNum}"/>`,
    `<mergeCell ref="D${closingRowNum}:E${closingRowNum}"/>`
  ];

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="${sheetRef}"/>
  <sheetViews>
    <sheetView workbookViewId="0" showGridLines="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>
    <row r="1" ht="30" customHeight="1">${titleRowCellsXml}</row>
    <row r="2" ht="22" customHeight="1">${subtitleRowCellsXml}</row>
    <row r="${headerRowNum}" ht="26" customHeight="1">${headerCellsXml}</row>
    ${bodyRowsXml}
    <row r="${closingRowNum}" ht="26" customHeight="1">${closingCellsXml}</row>
  </sheetData>
  <sheetProtection password="${sheetPasswordHash}" sheet="1" objects="1" scenarios="1" formatCells="1" formatColumns="1" formatRows="1" insertColumns="1" insertRows="1" insertHyperlinks="1" deleteColumns="1" deleteRows="1" sort="1" autoFilter="1" pivotTables="1" selectLockedCells="0" selectUnlockedCells="0"/>
  ${autoFilterXml}
  <mergeCells count="${mergeCells.length}">${mergeCells.join('')}</mergeCells>
  <pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const formulaSheetName = sheetName.replace(/'/g, "''");
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <fileSharing readOnlyRecommended="1"/>
  <workbookProtection workbookPassword="${workbookPasswordHash}" lockStructure="1" lockWindows="1"/>
  <sheets>
    <sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
  <definedNames>
    <definedName name="_xlnm.Print_Area" localSheetId="0">'${escapeXml(formulaSheetName)}'!\x24A\x241:\x24${lastColLetter}\x24${closingRowNum}</definedName>
  </definedNames>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildStoredZip([
    { name: '[Content_Types].xml', data: encodeUtf8(contentTypesXml) },
    { name: '_rels/.rels', data: encodeUtf8(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encodeUtf8(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encodeUtf8(sheetXml) }
  ]);
}

export function exportProductsToXlsx(
  productsToExport: Product[],
  options: ProductXlsxExportOptions = {}
): void {
  const bytes = buildProductsXlsxBytes(productsToExport, options);
  const blobBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([blobBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  const filename = options.filename || `catalogue-produits-electromen-${today}.xlsx`;
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
