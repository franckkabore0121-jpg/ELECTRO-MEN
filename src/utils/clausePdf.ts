import { sanitizeSafeNavigationUrl } from './validation.ts';

export interface ClausePdfParams {
  operationTitle: string;
  offerTitle?: string;
  category?: string;
  sharePrice?: number;
  clauseText?: string;
  clausePdfUrl?: string;
  clausePdfName?: string;
  investorName?: string;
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

function wrapClauseLines(text: string, maxChars = 84): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trimEnd();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let offset = 0; offset < word.length; offset += maxChars) {
            lines.push(word.slice(offset, offset + maxChars));
          }
        }
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        if (word.length <= maxChars) {
          current = word;
        } else {
          current = '';
          for (let offset = 0; offset < word.length; offset += maxChars) {
            const chunk = word.slice(offset, offset + maxChars);
            if (offset + maxChars >= word.length) current = chunk;
            else lines.push(chunk);
          }
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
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

const asciiEncoder = new TextEncoder();

function buildPdfBytesFromLines(lines: Array<{ text: string; bold?: boolean; size?: number }>): Uint8Array {
  const linesPerPage = 48;
  const pages: Array<Array<{ text: string; bold?: boolean; size?: number }>> = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push([{ text: 'Clause d’investissement ELECTRO-MEN', bold: true, size: 13 }]);

  const objectBodies: Uint8Array[] = [];
  const addObj = (body: Uint8Array | string): number => {
    objectBodies.push(typeof body === 'string' ? asciiEncoder.encode(body) : body);
    return objectBodies.length;
  };

  // Obj 1: Catalog (placeholder, updated after knowing Pages id)
  const catalogId = addObj('');
  // Obj 2: Pages (placeholder)
  const pagesId = addObj('');
  // Obj 3: Helvetica regular
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  // Obj 4: Helvetica-Bold
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx += 1) {
    const pageLines = pages[pageIdx];
    const streamChunks: Uint8Array[] = [];
    let y = 785;
    for (const line of pageLines) {
      const fontKey = line.bold ? 'F2' : 'F1';
      const fontSize = line.size || 10.5;
      streamChunks.push(asciiEncoder.encode(`BT /${fontKey} ${fontSize} Tf 48 ${y.toFixed(1)} Td (`));
      streamChunks.push(encodePdfWinAnsiText(line.text));
      streamChunks.push(asciiEncoder.encode(') Tj ET\n'));
      y -= fontSize >= 13 ? 20 : 14.5;
    }
    // Footer page number
    streamChunks.push(asciiEncoder.encode(`BT /F1 8.5 Tf 48 32 Td (`));
    streamChunks.push(encodePdfWinAnsiText(`ELECTRO-MEN — Clause contractuelle officielle • Page ${pageIdx + 1}/${pages.length}`));
    streamChunks.push(asciiEncoder.encode(') Tj ET\n'));

    const streamData = concatBytes(streamChunks);
    const contentId = addObj(
      concatBytes([
        asciiEncoder.encode(`<< /Length ${streamData.length} >>\nstream\n`),
        streamData,
        asciiEncoder.encode('endstream')
      ])
    );

    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objectBodies[catalogId - 1] = asciiEncoder.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  objectBodies[pagesId - 1] = asciiEncoder.encode(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  );

  const chunks: Uint8Array[] = [asciiEncoder.encode('%PDF-1.4\n')];
  const offsets: number[] = [0];
  let byteLength = chunks[0].length;

  for (let i = 0; i < objectBodies.length; i += 1) {
    offsets.push(byteLength);
    const header = asciiEncoder.encode(`${i + 1} 0 obj\n`);
    const footer = asciiEncoder.encode('\nendobj\n');
    chunks.push(header, objectBodies[i], footer);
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
  chunks.push(asciiEncoder.encode(xrefLines.join('')));

  return concatBytes(chunks);
}

export function generateClausePdfBlob(params: ClausePdfParams): Blob {
  const styledLines: Array<{ text: string; bold?: boolean; size?: number }> = [
    { text: "ELECTRO-MEN — CLAUSE DU CONTRAT D'INVESTISSEMENT", bold: true, size: 13.5 },
    { text: `Opération : ${params.operationTitle}`, bold: true, size: 11 },
    ...(params.offerTitle ? [{ text: `Offre sélectionnée : ${params.offerTitle}`, size: 10.5 }] : []),
    ...(params.category ? [{ text: `Secteur : ${params.category}`, size: 10.5 }] : []),
    ...(typeof params.sharePrice === 'number' && params.sharePrice > 0
      ? [{ text: `Valeur unitaire de la part : ${params.sharePrice.toLocaleString('fr-FR')} FCFA`, size: 10.5 }]
      : []),
    ...(params.investorName ? [{ text: `Investisseur : ${params.investorName}`, size: 10.5 }] : []),
    { text: `Document généré le : ${new Date().toLocaleDateString('fr-FR')}`, size: 10 },
    { text: '------------------------------------------------------------------------------------', size: 9.5 },
    { text: '' }
  ];

  const bodyText =
    params.clauseText?.trim() ||
    `Les conditions contractuelles complètes de l'opération "${params.operationTitle}" sont jointes dans le document PDF officiel publié par l'administration ELECTRO-MEN.`;

  for (const wrapped of wrapClauseLines(bodyText, 84)) {
    styledLines.push({ text: wrapped, size: 10 });
  }

  const pdfBytes = buildPdfBytesFromLines(styledLines);
  const copy = new Uint8Array(pdfBytes.length);
  copy.set(pdfBytes);
  return new Blob([copy], { type: 'application/pdf' });
}

export function downloadClausePdf(params: ClausePdfParams): void {
  const safeBaseName = (params.operationTitle || 'clause-investissement')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'clause-investissement';

  const safeExternalUrl = sanitizeSafeNavigationUrl(params.clausePdfUrl);
  if (safeExternalUrl) {
    const link = document.createElement('a');
    link.href = safeExternalUrl;
    link.download = params.clausePdfName || `Clause_${safeBaseName}.pdf`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  const blob = generateClausePdfBlob(params);
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `Clause_${safeBaseName}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15_000);
}
