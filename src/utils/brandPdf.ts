import { Product, getProductStockStatus, getStockStatusLabel } from '../data/mockData.ts';
import { formatProductTitle } from './productFormat.ts';

export const BRAND_LOGO_PUBLIC_PATH = '/assets/aistudio/Image_1_397aca35.jpeg';

export interface PdfAuditEntry {
  id: string;
  author: string;
  authorRole?: string;
  date: string;
  actionType: string;
  description: string;
  entityType: string;
  targetId?: string;
  ipAddress?: string;
  isReverted?: boolean;
}

export interface ProductCatalogPdfOptions {
  title?: string;
  subtitle?: string;
  scopeLabel?: string;
  filename?: string;
  logoBytes?: Uint8Array | null;
  generatedAt?: Date;
}

export interface AuditLogPdfOptions {
  title?: string;
  exportedBy?: string;
  exportedByRole?: string;
  filterSummary?: string;
  filename?: string;
  logoBytes?: Uint8Array | null;
  generatedAt?: Date;
}

interface JpegMetadata {
  width: number;
  height: number;
  bitsPerComponent: number;
  colorSpace: '/DeviceRGB' | '/DeviceGray' | '/DeviceCMYK';
  bytes: Uint8Array;
}

interface TableColumn<T> {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  bold?: boolean;
  getValue: (row: T, index: number) => string;
}

const WINANSI_MAP: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85, // …
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c, // Œ
  0x017d: 0x8e,
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c, // œ
  0x017e: 0x9e,
  0x0178: 0x9f
};

const asciiEncoder = new TextEncoder();

// Official ELECTRO-MEN brand palette in PDF RGB [0..1] (black, white, gold, neutral warm tones — strictly NO blue)
const COLOR_BLACK = '0.067 0.067 0.067'; // #111111
const COLOR_DARK_HEADER = '0.090 0.090 0.090'; // #171717
const COLOR_WHITE = '1 1 1'; // #FFFFFF
const COLOR_GOLD = '0.831 0.686 0.216'; // #D4AF37
const COLOR_GOLD_DARK = '0.706 0.549 0.118'; // #B48C1E
const COLOR_CREAM = '0.988 0.976 0.937'; // #FCF9EF
const COLOR_MUTED = '0.360 0.360 0.360'; // #5C5C5C
const COLOR_BORDER = '0.820 0.785 0.680'; // Warm gold-gray border

export function sanitizePdfText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  // Strip control characters except newline/tab
  text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ');
  // Strip Unicode bidi overrides
  text = text.replace(/[\u202A-\u202E\u2066-\u2069]/g, '');
  // Normalize French non-breaking spaces (e.g. from fr-FR locale formatting) to standard ASCII space
  text = text.replace(/[\u00A0\u202F]/g, ' ');
  // Neutralize HTML/script tags if present in user-entered fields
  text = text.replace(/<[^>]{1,120}>/g, ' ');
  // Normalize bullet / dash / curly apostrophe symbols for clean rendering
  text = text.replace(/[✓✔]/g, '*').replace(/[→]/g, '->').replace(/[⚡🏷️👑📍📞•]/gu, (m) => (m === '•' ? '-' : ''));
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();
}

function encodePdfWinAnsiText(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x5c || code === 0x28 || code === 0x29) {
      bytes.push(0x5c, code); // escape \, (, )
    } else if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
    } else if (WINANSI_MAP[code] !== undefined) {
      bytes.push(WINANSI_MAP[code]);
    } else if (code === 0x09) {
      bytes.push(0x20, 0x20);
    } else {
      bytes.push(0x20);
    }
  }
  return new Uint8Array(bytes);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function parseJpegMetadata(bytes?: Uint8Array | null): JpegMetadata | null {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  let pos = 2;
  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    while (pos < bytes.length && bytes[pos] === 0xff) {
      pos += 1;
    }
    if (pos >= bytes.length) break;
    const marker = bytes[pos];
    pos += 1;

    if (marker === 0xd9 || marker === 0xda) {
      // EOI or SOS (Start of Scan)
      break;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (pos + 2 > bytes.length) break;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > bytes.length) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && segLen >= 8) {
      const bitsPerComponent = bytes[pos + 2];
      const height = (bytes[pos + 3] << 8) | bytes[pos + 4];
      const width = (bytes[pos + 5] << 8) | bytes[pos + 6];
      const components = bytes[pos + 7];
      if (width > 0 && height > 0) {
        const colorSpace: JpegMetadata['colorSpace'] =
          components === 1 ? '/DeviceGray' : components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
        return {
          width,
          height,
          bitsPerComponent: bitsPerComponent || 8,
          colorSpace,
          bytes
        };
      }
    }
    pos += segLen;
  }

  return null;
}

function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  const factor = bold ? 0.56 : 0.52;
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ('ilIjtf.,:;\'|!'.includes(ch)) width += fontSize * (factor * 0.55);
    else if ('mwMWGOQD@'.includes(ch)) width += fontSize * (factor * 1.35);
    else width += fontSize * factor;
  }
  return width;
}

function wrapTextToWidth(text: string, maxWidthPt: number, fontSize: number, bold = false): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return ['—'];
  const safeMaxW = Math.max(16, maxWidthPt);
  const paragraphs = clean.split('\n');
  const lines: string[] = [];

  const splitLongWord = (word: string): string[] => {
    const chunks: string[] = [];
    let part = '';
    for (let i = 0; i < word.length; i += 1) {
      const next = part + word[i];
      if (part && estimateTextWidth(next, fontSize, bold) > safeMaxW) {
        chunks.push(part);
        part = word[i];
      } else {
        part = next;
      }
    }
    if (part) chunks.push(part);
    return chunks;
  };

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';
    for (const word of words) {
      if (!current) {
        if (estimateTextWidth(word, fontSize, bold) <= safeMaxW) {
          current = word;
        } else {
          const parts = splitLongWord(word);
          for (let i = 0; i < parts.length - 1; i += 1) {
            lines.push(parts[i]);
          }
          current = parts[parts.length - 1] || '';
        }
      } else {
        const candidate = `${current} ${word}`;
        if (estimateTextWidth(candidate, fontSize, bold) <= safeMaxW) {
          current = candidate;
        } else {
          lines.push(current);
          if (estimateTextWidth(word, fontSize, bold) <= safeMaxW) {
            current = word;
          } else {
            const parts = splitLongWord(word);
            for (let i = 0; i < parts.length - 1; i += 1) {
              lines.push(parts[i]);
            }
            current = parts[parts.length - 1] || '';
          }
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : ['—'];
}

function pushTextOp(
  chunks: Uint8Array[],
  text: string,
  x: number,
  y: number,
  fontSize: number,
  bold: boolean,
  rgb: string
): void {
  const fontKey = bold ? 'F2' : 'F1';
  chunks.push(
    asciiEncoder.encode(`BT /${fontKey} ${fontSize.toFixed(1)} Tf ${rgb} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (`)
  );
  chunks.push(encodePdfWinAnsiText(text));
  chunks.push(asciiEncoder.encode(') Tj ET\n'));
}

function pushRectFill(chunks: Uint8Array[], x: number, y: number, w: number, h: number, rgb: string): void {
  chunks.push(asciiEncoder.encode(`${rgb} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`));
}

function pushRectStroke(
  chunks: Uint8Array[],
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: string,
  lineWidth = 0.6
): void {
  chunks.push(
    asciiEncoder.encode(
      `${lineWidth.toFixed(2)} w ${rgb} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S\n`
    )
  );
}

function pushLine(
  chunks: Uint8Array[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rgb: string,
  lineWidth = 0.6
): void {
  chunks.push(
    asciiEncoder.encode(
      `${lineWidth.toFixed(2)} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S\n`
    )
  );
}

interface BrandedTableDocConfig<T> {
  title: string;
  subtitle: string;
  metaLines: string[];
  footerLabel: string;
  emptyMessage: string;
  rows: T[];
  columns: TableColumn<T>[];
  logoBytes?: Uint8Array | null;
}

function buildBrandedLandscapeTablePdf<T>(config: BrandedTableDocConfig<T>): Uint8Array {
  // A4 Landscape
  const pageWidth = 842;
  const pageHeight = 595;
  const marginX = 28;
  const topY = pageHeight - 24;
  const bottomMargin = 36;
  const tableWidth = config.columns.reduce((acc, c) => acc + c.width, 0);

  const jpeg = parseJpegMetadata(config.logoBytes);
  const fullHeaderHeight = 84;
  const compactHeaderHeight = 40;
  const tableHeaderHeight = 24;
  const cellFontSize = 7.8;
  const lineLeading = 10.2;
  const cellPadX = 5;
  const cellPadY = 5;

  interface PreparedRow {
    cells: string[][];
    height: number;
  }

  const preparedRows: PreparedRow[] = config.rows.map((row, rowIdx) => {
    const cells = config.columns.map((col) => {
      const value = col.getValue(row, rowIdx);
      return wrapTextToWidth(value, col.width - cellPadX * 2, cellFontSize, Boolean(col.bold));
    });
    const maxLines = Math.max(1, ...cells.map((c) => c.length));
    const height = Math.max(20, maxLines * lineLeading + cellPadY * 2);
    return { cells, height };
  });

  // Paginate cleanly without EVER splitting a row across pages
  const pagesRows: PreparedRow[][] = [];
  let currentPageRows: PreparedRow[] = [];
  let isFirstPage = true;
  let availableY = topY - fullHeaderHeight - 10 - tableHeaderHeight;

  for (const row of preparedRows) {
    if (availableY - row.height < bottomMargin && currentPageRows.length > 0) {
      pagesRows.push(currentPageRows);
      currentPageRows = [];
      isFirstPage = false;
      availableY = topY - compactHeaderHeight - 8 - tableHeaderHeight;
    }
    currentPageRows.push(row);
    availableY -= row.height;
  }
  if (currentPageRows.length > 0 || pagesRows.length === 0) {
    pagesRows.push(currentPageRows);
  }
  void isFirstPage;

  const totalPages = pagesRows.length;
  const objectBodies: Uint8Array[] = [];
  const addObj = (body: Uint8Array | string): number => {
    objectBodies.push(typeof body === 'string' ? asciiEncoder.encode(body) : body);
    return objectBodies.length;
  };

  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  let logoObjId: number | null = null;
  if (jpeg) {
    const headerStr = `<< /Type /XObject /Subtype /Image /Width ${jpeg.width} /Height ${jpeg.height} /ColorSpace ${jpeg.colorSpace} /BitsPerComponent ${jpeg.bitsPerComponent} /Filter /DCTDecode /Length ${jpeg.bytes.length} >>\nstream\n`;
    logoObjId = addObj(
      concatBytes([asciiEncoder.encode(headerStr), jpeg.bytes, asciiEncoder.encode('\nendstream')])
    );
  }

  const pageIds: number[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const pageRows = pagesRows[pageIdx];
    const chunks: Uint8Array[] = [];

    // Pure white page backdrop
    pushRectFill(chunks, 0, 0, pageWidth, pageHeight, COLOR_WHITE);

    let cursorY = topY;
    const isPageOne = pageIdx === 0;
    const hdrHeight = isPageOne ? fullHeaderHeight : compactHeaderHeight;
    const hdrBottom = cursorY - hdrHeight;

    // Header frame (white surface with black + gold accent bar)
    pushRectFill(chunks, marginX, hdrBottom, tableWidth, hdrHeight, COLOR_WHITE);
    pushRectStroke(chunks, marginX, hdrBottom, tableWidth, hdrHeight, COLOR_GOLD, 1.0);
    // Gold top accent stripe inside header
    pushRectFill(chunks, marginX, cursorY - 4, tableWidth, 4, COLOR_GOLD);
    // Dark brand pill-free bar on left when no logo, or subtle frame around logo
    let textStartX = marginX + 12;

    if (logoObjId && jpeg) {
      const targetH = isPageOne ? 56 : 26;
      const aspect = jpeg.width / jpeg.height;
      const targetW = Math.min(isPageOne ? 76 : 36, targetH * aspect);
      const drawY = hdrBottom + (hdrHeight - targetH) / 2 - 1;
      const drawX = marginX + 10;
      chunks.push(
        asciiEncoder.encode(
          `q ${targetW.toFixed(2)} 0 0 ${targetH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Logo Do Q\n`
        )
      );
      textStartX = drawX + targetW + 12;
    }

    if (isPageOne) {
      pushTextOp(chunks, 'ELECTRO-MEN', textStartX, cursorY - 22, 9.5, true, COLOR_GOLD_DARK);
      pushTextOp(chunks, sanitizePdfText(config.title), textStartX, cursorY - 39, 15.0, true, COLOR_BLACK);
      pushTextOp(chunks, sanitizePdfText(config.subtitle), textStartX, cursorY - 54, 8.8, false, COLOR_MUTED);
      const metaText = config.metaLines.map((m) => sanitizePdfText(m)).filter(Boolean).join('   |   ');
      if (metaText) {
        pushTextOp(chunks, metaText, textStartX, cursorY - 69, 8.0, true, COLOR_BLACK);
      }
    } else {
      pushTextOp(
        chunks,
        `ELECTRO-MEN — ${sanitizePdfText(config.title)} (Suite)`,
        textStartX,
        cursorY - 24,
        11.0,
        true,
        COLOR_BLACK
      );
    }

    cursorY = hdrBottom - (isPageOne ? 10 : 8);

    // Table header row (black background with gold text & gold bottom border)
    const thBottom = cursorY - tableHeaderHeight;
    pushRectFill(chunks, marginX, thBottom, tableWidth, tableHeaderHeight, COLOR_DARK_HEADER);
    pushLine(chunks, marginX, thBottom, marginX + tableWidth, thBottom, COLOR_GOLD, 1.4);

    let colX = marginX;
    for (let cIdx = 0; cIdx < config.columns.length; cIdx += 1) {
      const col = config.columns[cIdx];
      const headerLabel = sanitizePdfText(col.label);
      const labelW = estimateTextWidth(headerLabel, 8.0, true);
      let tx = colX + cellPadX;
      if (col.align === 'right') {
        tx = Math.max(colX + cellPadX, colX + col.width - cellPadX - labelW);
      } else if (col.align === 'center') {
        tx = Math.max(colX + cellPadX, colX + (col.width - labelW) / 2);
      }
      pushTextOp(chunks, headerLabel, tx, thBottom + 8, 8.0, true, COLOR_GOLD);
      if (cIdx > 0) {
        pushLine(chunks, colX, thBottom, colX, cursorY, COLOR_GOLD_DARK, 0.45);
      }
      colX += col.width;
    }

    cursorY = thBottom;

    if (pageRows.length === 0) {
      const emptyH = 44;
      const emptyBottom = cursorY - emptyH;
      pushRectFill(chunks, marginX, emptyBottom, tableWidth, emptyH, COLOR_CREAM);
      pushRectStroke(chunks, marginX, emptyBottom, tableWidth, emptyH, COLOR_BORDER, 0.6);
      pushTextOp(chunks, sanitizePdfText(config.emptyMessage), marginX + 14, emptyBottom + 18, 9.5, true, COLOR_MUTED);
      cursorY = emptyBottom;
    } else {
      for (let rIdx = 0; rIdx < pageRows.length; rIdx += 1) {
        const row = pageRows[rIdx];
        const rowBottom = cursorY - row.height;
        const bg = rIdx % 2 === 1 ? COLOR_CREAM : COLOR_WHITE;

        pushRectFill(chunks, marginX, rowBottom, tableWidth, row.height, bg);
        pushRectStroke(chunks, marginX, rowBottom, tableWidth, row.height, COLOR_BORDER, 0.45);

        let rx = marginX;
        for (let cIdx = 0; cIdx < config.columns.length; cIdx += 1) {
          const col = config.columns[cIdx];
          const lines = row.cells[cIdx];
          if (cIdx > 0) {
            pushLine(chunks, rx, rowBottom, rx, cursorY, COLOR_BORDER, 0.4);
          }

          let textY = cursorY - cellPadY - cellFontSize;
          for (const lineText of lines) {
            const lineW = estimateTextWidth(lineText, cellFontSize, Boolean(col.bold));
            let tx = rx + cellPadX;
            if (col.align === 'right') {
              tx = Math.max(rx + cellPadX, rx + col.width - cellPadX - lineW);
            } else if (col.align === 'center') {
              tx = Math.max(rx + cellPadX, rx + (col.width - lineW) / 2);
            }
            pushTextOp(chunks, lineText, tx, textY, cellFontSize, Boolean(col.bold), COLOR_BLACK);
            textY -= lineLeading;
          }
          rx += col.width;
        }
        cursorY = rowBottom;
      }
    }

    // Footer bar with gold hairline and Page X / Y numbering
    const footerY = 20;
    pushLine(chunks, marginX, footerY + 12, marginX + tableWidth, footerY + 12, COLOR_GOLD, 0.8);
    pushTextOp(
      chunks,
      `${sanitizePdfText(config.footerLabel)}   •   Ouagadougou, Burkina Faso`,
      marginX,
      footerY,
      7.8,
      false,
      COLOR_MUTED
    );
    const pageStr = `Page ${pageIdx + 1} / ${totalPages}`;
    const pageStrW = estimateTextWidth(pageStr, 8.2, true);
    pushTextOp(chunks, pageStr, marginX + tableWidth - pageStrW - 2, footerY, 8.2, true, COLOR_BLACK);

    const streamData = concatBytes(chunks);
    const contentId = addObj(
      concatBytes([
        asciiEncoder.encode(`<< /Length ${streamData.length} >>\nstream\n`),
        streamData,
        asciiEncoder.encode('endstream')
      ])
    );

    const xObjRes = logoObjId ? ` /XObject << /Logo ${logoObjId} 0 R >>` : '';
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>${xObjRes} >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objectBodies[catalogId - 1] = asciiEncoder.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  objectBodies[pagesId - 1] = asciiEncoder.encode(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  );

  const outChunks: Uint8Array[] = [asciiEncoder.encode('%PDF-1.4\n')];
  const offsets: number[] = [0];
  let byteLength = outChunks[0].length;

  for (let i = 0; i < objectBodies.length; i += 1) {
    offsets.push(byteLength);
    const header = asciiEncoder.encode(`${i + 1} 0 obj\n`);
    const footer = asciiEncoder.encode('\nendobj\n');
    outChunks.push(header, objectBodies[i], footer);
    byteLength += header.length + objectBodies[i].length + footer.length;
  }

  const xrefStart = byteLength;
  const xrefLines = [`xref\n0 ${objectBodies.length + 1}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i < offsets.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(
    `trailer\n<< /Size ${objectBodies.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  );
  outChunks.push(asciiEncoder.encode(xrefLines.join('')));

  return concatBytes(outChunks);
}

export function filterActiveCatalogProducts(products: Product[]): Product[] {
  return (Array.isArray(products) ? products : []).filter((p) => {
    if (!p || typeof p !== 'object') return false;
    const raw = p as Product & {
      isDeleted?: boolean;
      archived?: boolean;
      deletedAt?: string | null;
      status?: string;
    };
    if (raw.isPublished === false || (raw.isPublished as unknown) === 'false') return false;
    if (raw.isDraft) return false;
    if (raw.isDeleted || raw.archived || Boolean(raw.deletedAt)) return false;
    if (raw.status === 'archived' || raw.status === 'deleted' || raw.status === 'draft') return false;
    return true;
  });
}

function getDomainDisplayLabel(domain?: string): string {
  switch (domain) {
    case 'electronique':
      return 'Électronique';
    case 'electrotechnique':
      return 'Électrotechnique';
    case 'informatique':
      return 'Informatique';
    default:
      return 'Général';
  }
}

function buildProductFullDetails(product: Product): string {
  const parts: string[] = [];
  const desc = sanitizePdfText(product.description);
  if (desc) parts.push(desc);

  const specsRaw = [...(Array.isArray(product.details) ? product.details : []), ...(Array.isArray(product.specs) ? product.specs : [])];
  const seen = new Set<string>();
  const cleanSpecs: string[] = [];
  for (const item of specsRaw) {
    const clean = sanitizePdfText(item);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      cleanSpecs.push(clean);
    }
  }
  if (cleanSpecs.length > 0) {
    parts.push(`Specs : ${cleanSpecs.map((s) => `- ${s}`).join(' | ')}`);
  }
  return parts.join('\n') || 'Fiche technique disponible sur demande en boutique.';
}

function extractProductWarranty(product: Product): string {
  const raw = product as Product & { warranty?: string; garantie?: string };
  const direct = sanitizePdfText(raw.warranty || raw.garantie);
  if (direct) return direct;
  const combined = [...(product.details || []), ...(product.specs || []), product.description || ''];
  const match = combined.find((line) => /garanti/i.test(String(line || '')));
  if (match) {
    return sanitizePdfText(match).slice(0, 60);
  }
  return 'Garantie atelier ELECTRO-MEN';
}

export function generateProductCatalogPdfBytes(
  products: Product[],
  options: ProductCatalogPdfOptions = {}
): Uint8Array {
  const activeProducts = filterActiveCatalogProducts(products);
  const now = options.generatedAt || new Date();
  const formattedDate = `${now.toLocaleDateString('fr-FR')} à ${now.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;

  // Total width = 786 pt inside 842 pt landscape A4 (28 pt margins)
  const columns: TableColumn<Product>[] = [
    {
      key: 'ref',
      label: 'Réf.',
      width: 68,
      bold: true,
      getValue: (p) => sanitizePdfText(p.ref || p.id || '—')
    },
    {
      key: 'name',
      label: 'Nom du produit',
      width: 120,
      bold: true,
      getValue: (p) => formatProductTitle(p.name) || 'Produit ELECTRO-MEN'
    },
    {
      key: 'category',
      label: 'Catégorie / Domaine',
      width: 92,
      getValue: (p) => {
        const domainLbl = getDomainDisplayLabel(p.domain);
        const subLbl = sanitizePdfText(p.subGroupLabel || p.categoryLabel || p.category);
        return subLbl && subLbl.toLowerCase() !== domainLbl.toLowerCase()
          ? `${domainLbl}\n(${subLbl})`
          : domainLbl;
      }
    },
    {
      key: 'brand',
      label: 'Marque / Modèle',
      width: 78,
      getValue: (p) => {
        const brand = sanitizePdfText(p.brand);
        return brand || 'ELECTRO-MEN / Standard';
      }
    },
    {
      key: 'details',
      label: 'Description & Spécifications techniques',
      width: 214,
      getValue: (p) => buildProductFullDetails(p)
    },
    {
      key: 'price',
      label: 'Prix unitaire',
      width: 76,
      align: 'right',
      bold: true,
      getValue: (p) => {
        const priceNum = Number(p.price) || 0;
        const base = `${priceNum.toLocaleString('fr-FR').replace(/[\u00A0\u202F]/g, ' ')} FCFA`;
        if (typeof p.oldPrice === 'number' && p.oldPrice > priceNum) {
          const oldStr = p.oldPrice.toLocaleString('fr-FR').replace(/[\u00A0\u202F]/g, ' ');
          return `${base}\n(Anc. ${oldStr} F)`;
        }
        return base;
      }
    },
    {
      key: 'stock',
      label: 'Disponibilité',
      width: 72,
      align: 'center',
      getValue: (p) => {
        const status = getProductStockStatus(p);
        const label = getStockStatusLabel(status);
        if (status === 'in_stock' && typeof p.stock === 'number' && p.stock > 0) {
          return `${label}\n(${p.stock} u.)`;
        }
        return label;
      }
    },
    {
      key: 'warranty',
      label: 'Garantie',
      width: 66,
      getValue: (p) => extractProductWarranty(p)
    }
  ];

  return buildBrandedLandscapeTablePdf({
    title: options.title || 'Catalogue Produits ELECTRO-MEN',
    subtitle:
      options.subtitle ||
      'Matériels électroniques, électrotechniques et informatiques • Commandes & Devis : +226 65 48 47 38',
    metaLines: [
      `Édité le ${formattedDate}`,
      options.scopeLabel ? `Périmètre : ${options.scopeLabel}` : 'Catalogue actif officiel',
      `Articles actifs : ${activeProducts.length}`
    ],
    footerLabel: 'ELECTRO-MEN • Catalogue Produits Officiel',
    emptyMessage: 'Aucun produit actif disponible dans ce catalogue pour le moment.',
    rows: activeProducts,
    columns,
    logoBytes: options.logoBytes
  });
}

export function generateAuditLogPdfBytes(
  logs: PdfAuditEntry[],
  options: AuditLogPdfOptions = {}
): Uint8Array {
  const entries = Array.isArray(logs) ? logs : [];
  const now = options.generatedAt || new Date();
  const formattedDate = `${now.toLocaleDateString('fr-FR')} à ${now.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })}`;

  // Total width = 786 pt inside 842 pt landscape A4 (28 pt margins)
  const columns: TableColumn<PdfAuditEntry>[] = [
    {
      key: 'date',
      label: 'Date & Heure',
      width: 82,
      bold: true,
      getValue: (l) => sanitizePdfText(l.date || '—')
    },
    {
      key: 'author',
      label: 'Auteur',
      width: 88,
      bold: true,
      getValue: (l) => sanitizePdfText(l.author || 'Système')
    },
    {
      key: 'role',
      label: 'Rôle',
      width: 78,
      getValue: (l) => {
        if (l.authorRole) return sanitizePdfText(l.authorRole);
        const lower = (l.author || '').toLowerCase();
        if (lower.includes('principal')) return 'Admin Principal';
        if (lower.includes('système') || lower.includes('system')) return 'Système';
        if (lower.includes('secondaire')) return 'Admin Secondaire';
        return 'Opérateur / Admin';
      }
    },
    {
      key: 'actionType',
      label: "Type d'action",
      width: 96,
      getValue: (l) => sanitizePdfText(l.actionType || 'action')
    },
    {
      key: 'target',
      label: 'Élément ciblé',
      width: 102,
      getValue: (l) => {
        const parts = [sanitizePdfText(l.entityType), sanitizePdfText(l.targetId)].filter(Boolean);
        return parts.length > 0 ? parts.join('\n#') : 'Système global';
      }
    },
    {
      key: 'description',
      label: 'Détails & Modifications',
      width: 244,
      getValue: (l) => sanitizePdfText(l.description || '—')
    },
    {
      key: 'statusIp',
      label: 'IP / Statut',
      width: 96,
      align: 'center',
      getValue: (l) => {
        const status = l.isReverted ? 'Annulé' : 'Actif';
        const ip = sanitizePdfText(l.ipAddress);
        return ip ? `${status}\nIP: ${ip}` : status;
      }
    }
  ];

  return buildBrandedLandscapeTablePdf({
    title: options.title || "Journal d'Audit & Traçabilité ELECTRO-MEN",
    subtitle: 'Registre sécurisé des opérations administratives et événements système',
    metaLines: [
      `Exporté le ${formattedDate}`,
      options.exportedBy
        ? `Exportateur : ${options.exportedBy}${options.exportedByRole ? ` (${options.exportedByRole})` : ''}`
        : 'Accès Administrateur vérifié',
      options.filterSummary ? `Filtre : ${options.filterSummary}` : `Entrées enregistrées : ${entries.length}`
    ],
    footerLabel: "ELECTRO-MEN • Journal d'Audit Confidentiel Administrateur",
    emptyMessage: "Aucune entrée enregistrée dans le journal d'audit.",
    rows: entries,
    columns,
    logoBytes: options.logoBytes
  });
}

let cachedBrandLogoPromise: Promise<Uint8Array | null> | null = null;

export async function loadBrandLogoBytes(): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  if (!cachedBrandLogoPromise) {
    cachedBrandLogoPromise = fetch(BRAND_LOGO_PUBLIC_PATH, { cache: 'force-cache' })
      .then(async (res) => {
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        return parseJpegMetadata(bytes) ? bytes : null;
      })
      .catch(() => null);
  }
  return cachedBrandLogoPromise;
}

export function triggerPdfDownload(pdfBytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(pdfBytes.length);
  copy.set(pdfBytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15_000);
}

export async function exportProductCatalogPdf(
  products: Product[],
  options: ProductCatalogPdfOptions = {}
): Promise<number> {
  const activeProducts = filterActiveCatalogProducts(products);
  const logoBytes = options.logoBytes !== undefined ? options.logoBytes : await loadBrandLogoBytes();
  const pdfBytes = generateProductCatalogPdfBytes(activeProducts, { ...options, logoBytes });
  const today = (options.generatedAt || new Date()).toISOString().slice(0, 10);
  const filename = options.filename || `catalogue-produits-electromen-${today}.pdf`;
  triggerPdfDownload(pdfBytes, filename);
  return activeProducts.length;
}
