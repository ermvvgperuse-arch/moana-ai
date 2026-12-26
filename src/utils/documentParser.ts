import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import { jsPDF } from 'jspdf';
import { isNativeApp, saveOrShareBlob } from './nativePlatform';
import type {
  DocumentEntityItem,
  ExtractedEntities,
  ParsedDocument,
  ParsedPage,
  ParsedTable,
} from '../types';
import { makeId } from './files';

if (typeof window !== 'undefined' && typeof pdfWorkerUrl === 'string' && pdfWorkerUrl) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_PDF_PAGES = 150;
const MAX_DOC_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

const HINDI_STOPWORDS = new Set([
  'के', 'की', 'का', 'में', 'से', 'को', 'है', 'हैं', 'था', 'थे', 'थी', 'और', 'या', 'पर',
  'ने', 'इस', 'उस', 'यह', 'वह', 'भी', 'तो', 'ही', 'एक', 'दो', 'लिए', 'साथ', 'बाद',
  'पहले', 'होता', 'होती', 'होते', 'किया', 'गया', 'गई', 'गए', 'रहा', 'रही', 'रहे', 'कर',
  'करने', 'जाता', 'जाती', 'जाते', 'वाला', 'वाली', 'वाले', 'नहीं', 'क्या', 'क्यों', 'कैसे',
  'कब', 'कहाँ', 'कौन', 'जब', 'तब', 'जो', 'अपने', 'अपनी', 'आप', 'हम', 'वे', 'मैं',
]);

const ENGLISH_STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now',
  'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too',
  'use', 'with', 'that', 'this', 'from', 'have', 'been', 'will', 'they', 'them', 'then',
  'than', 'into', 'over', 'such', 'only', 'also', 'each', 'more', 'most', 'some', 'very',
  'when', 'what', 'which', 'while', 'where', 'would', 'could', 'should', 'there', 'their',
  'about', 'after', 'before', 'between', 'under', 'above', 'these', 'those', 'being', 'does',
]);

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function getExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function normalizeWhitespace(s: string): string {
  return s.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

function reconstructPageTextAndTables(
  items: unknown[],
  pageNumber: number
): { text: string; tables: ParsedTable[] } {
  const positioned: PositionedTextItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as { str?: string; transform?: number[]; width?: number };
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    positioned.push({
      str: item.str.trim(),
      x: Number(transform[4]) || 0,
      y: Number(transform[5]) || 0,
      width: Number(item.width) || 0,
    });
  }

  // Sort top-to-bottom (descending Y in PDF coords), then left-to-right (ascending X)
  positioned.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedTextItem[][] = [];
  for (const item of positioned) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow[0].y - item.y) <= 4) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  const lines: string[] = [];
  const rowCellsList: string[][] = [];

  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let current = '';
    let prevEnd = -Infinity;

    for (const part of row) {
      if (prevEnd === -Infinity) {
        current = part.str;
      } else {
        const gap = part.x - prevEnd;
        if (gap > 22) {
          cells.push(current.trim());
          current = part.str;
        } else if (gap > 2) {
          current += ` ${part.str}`;
        } else {
          current += part.str;
        }
      }
      prevEnd = Math.max(prevEnd, part.x + part.width);
    }
    if (current.trim()) cells.push(current.trim());

    rowCellsList.push(cells);
    lines.push(cells.length > 1 ? cells.join('  |  ') : cells[0] ?? '');
  }

  // Detect contiguous table blocks (at least 3 consecutive rows with >= 2 aligned columns)
  const tables: ParsedTable[] = [];
  let block: string[][] = [];

  const flushBlock = () => {
    if (block.length >= 3) {
      const colCount = Math.max(...block.map((r) => r.length));
      if (colCount >= 2 && colCount <= 10) {
        const normalized = block.map((r) => {
          const copy = [...r];
          while (copy.length < colCount) copy.push('');
          return copy.slice(0, colCount);
        });
        tables.push({
          id: makeId(),
          pageNumber,
          headers: normalized[0],
          rows: normalized.slice(1, 51),
        });
      }
    }
    block = [];
  };

  for (const cells of rowCellsList) {
    if (cells.length >= 2 && cells.length <= 10) {
      block.push(cells);
    } else {
      flushBlock();
    }
  }
  flushBlock();

  return { text: normalizeWhitespace(lines.join('\n')), tables };
}

function parsePlainTextTables(text: string): ParsedTable[] {
  const tables: ParsedTable[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');

  let block: string[][] = [];
  const flush = () => {
    if (block.length >= 2) {
      const colCount = Math.max(...block.map((r) => r.length));
      if (colCount >= 2 && colCount <= 10) {
        const clean = block
          .filter((r) => !r.every((c) => /^[-:\s]+$/.test(c)))
          .map((r) => {
            const copy = [...r];
            while (copy.length < colCount) copy.push('');
            return copy.slice(0, colCount);
          });
        if (clean.length >= 2) {
          tables.push({
            id: makeId(),
            headers: clean[0],
            rows: clean.slice(1, 51),
          });
        }
      }
    }
    block = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    if (trimmed.includes('|') && trimmed.split('|').length >= 3) {
      const cells = trimmed
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
      block.push(cells);
    } else if (trimmed.includes('\t') && trimmed.split('\t').length >= 2) {
      block.push(trimmed.split('\t').map((c) => c.trim()));
    } else {
      flush();
    }
  }
  flush();
  return tables;
}

function parseCsvTable(text: string): ParsedTable[] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 52);
  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const cols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  };

  const rows = lines.map(splitRow);
  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount < 2 || colCount > 15) return [];
  const normalized = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy.slice(0, colCount);
  });
  return [
    {
      id: makeId(),
      headers: normalized[0],
      rows: normalized.slice(1, 51),
    },
  ];
}

function pushEntity(
  map: Map<string, Set<number>>,
  value: string,
  pageNum?: number
) {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 90) return;
  let pages = map.get(cleaned);
  if (!pages) {
    pages = new Set<number>();
    map.set(cleaned, pages);
  }
  if (pageNum && pageNum > 0) pages.add(pageNum);
}

function finalizeEntityMap(
  map: Map<string, Set<number>>,
  limit = 20
): DocumentEntityItem[] {
  return Array.from(map.entries())
    .map(([value, pages]) => ({
      value,
      pages: Array.from(pages).sort((a, b) => a - b),
    }))
    .slice(0, limit);
}

const DATE_PATTERNS = [
  /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g,
  /\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g,
  /\b(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b/gi,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}\b/gi,
  /\d{1,2}\s*(?:जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर)(?:\s*,?\s*\d{4})?/g,
];

const NAME_PATTERNS = [
  /\b(?:Dr|Mr|Mrs|Ms|Prof|Shri|Smt|Er|Adv)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\b/g,
  /(?:डॉ\.?|श्री|श्रीमती|सुश्री|प्रो\.?)\s+[\u0900-\u097F]+(?:\s+[\u0900-\u097F]+){0,2}/g,
];

const ORG_PATTERNS = [
  /\b(?:Ministry|Department|University|Institute|Commission|Authority|Board|Council|Foundation|Hospital|College|Bank)\s+of\s+[A-Z][A-Za-z&,\s]{2,40}/g,
  /\b[A-Z][A-Za-z&]+(?:\s+[A-Z][A-Za-z&]+){0,4}\s+(?:Ltd\.?|Pvt\.?\s*Ltd\.?|LLP|Inc\.?|Corp\.?|Corporation|University|Institute|College|Bank|Hospital|Foundation|Technologies|Systems|Solutions)\b/g,
];

const AMOUNT_PATTERN = /(?:₹|Rs\.?|INR|\$|USD|€|EUR)\s*[\d,]+(?:\.\d{1,2})?(?:\s*(?:lakh|lakhs|crore|crores|million|billion|thousand|करोड़|लाख|हज़ार))?/gi;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4}\b/g;

function extractEntities(
  pages: ParsedPage[],
  pageNumbersAvailable: boolean
): ExtractedEntities {
  const dates = new Map<string, Set<number>>();
  const names = new Map<string, Set<number>>();
  const organizations = new Map<string, Set<number>>();
  const amounts = new Map<string, Set<number>>();
  const contacts = new Map<string, Set<number>>();

  for (const page of pages) {
    const pNum = pageNumbersAvailable ? page.pageNumber : undefined;
    const text = page.text;

    for (const pattern of DATE_PATTERNS) {
      pattern.lastIndex = 0;
      const matches = text.match(pattern);
      if (matches) matches.forEach((m) => pushEntity(dates, m, pNum));
    }

    for (const pattern of NAME_PATTERNS) {
      pattern.lastIndex = 0;
      const matches = text.match(pattern);
      if (matches) matches.forEach((m) => pushEntity(names, m, pNum));
    }

    for (const pattern of ORG_PATTERNS) {
      pattern.lastIndex = 0;
      const matches = text.match(pattern);
      if (matches) matches.forEach((m) => pushEntity(organizations, m, pNum));
    }

    AMOUNT_PATTERN.lastIndex = 0;
    const amtMatches = text.match(AMOUNT_PATTERN);
    if (amtMatches) amtMatches.forEach((m) => pushEntity(amounts, m, pNum));

    EMAIL_PATTERN.lastIndex = 0;
    const emailMatches = text.match(EMAIL_PATTERN);
    if (emailMatches) emailMatches.forEach((m) => pushEntity(contacts, m, pNum));

    PHONE_PATTERN.lastIndex = 0;
    const phoneMatches = text.match(PHONE_PATTERN);
    if (phoneMatches) {
      phoneMatches.forEach((m) => {
        const digits = m.replace(/\D/g, '');
        if (digits.length >= 10 && digits.length <= 13) {
          pushEntity(contacts, m, pNum);
        }
      });
    }
  }

  return {
    dates: finalizeEntityMap(dates, 24),
    names: finalizeEntityMap(names, 20),
    organizations: finalizeEntityMap(organizations, 20),
    amounts: finalizeEntityMap(amounts, 20),
    contacts: finalizeEntityMap(contacts, 15),
  };
}

function tokenizeForScoring(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u0900-\u097F\s]/gu, ' ')
    .split(/\s+/)
    .filter(
      (tok) =>
        tok.length >= 3 &&
        !ENGLISH_STOPWORDS.has(tok) &&
        !HINDI_STOPWORDS.has(tok)
    );
}

function buildExtractiveSummary(
  pages: ParsedPage[],
  pageNumbersAvailable: boolean,
  maxSentences = 7
): { text: string; pageNumber?: number }[] {
  const candidates: { text: string; pageNumber?: number; idx: number; tokens: string[] }[] = [];
  const freq = new Map<string, number>();

  let globalIdx = 0;
  for (const page of pages) {
    const rawSentences = page.text
      .replace(/\n+/g, '. ')
      .split(/(?<=[.!?।])\s+/);

    for (const s of rawSentences) {
      const cleaned = s.replace(/\s+/g, ' ').trim();
      if (cleaned.length < 35 || cleaned.length > 360) continue;
      if (cleaned.split('|').length >= 4) continue;
      const tokens = tokenizeForScoring(cleaned);
      if (tokens.length < 4) continue;
      for (const t of tokens) {
        freq.set(t, (freq.get(t) ?? 0) + 1);
      }
      candidates.push({
        text: cleaned,
        pageNumber: pageNumbersAvailable ? page.pageNumber : undefined,
        idx: globalIdx++,
        tokens,
      });
    }
  }

  if (candidates.length === 0) return [];

  const scored = candidates.map((c) => {
    let score = 0;
    const seen = new Set<string>();
    for (const t of c.tokens) {
      if (seen.has(t)) continue;
      seen.add(t);
      score += freq.get(t) ?? 0;
    }
    const normalizedScore = score / Math.sqrt(c.tokens.length + 1);
    return { ...c, score: normalizedScore };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: typeof scored = [];
  for (const cand of scored) {
    if (selected.length >= maxSentences) break;
    const dup = selected.some(
      (s) => s.text.slice(0, 40).toLowerCase() === cand.text.slice(0, 40).toLowerCase()
    );
    if (!dup) selected.push(cand);
  }

  selected.sort((a, b) => a.idx - b.idx);
  return selected.map((s) => ({ text: s.text, pageNumber: s.pageNumber }));
}

export async function parseDocumentFile(
  file: File
): Promise<{ document?: ParsedDocument; error?: string }> {
  if (file.size > MAX_DOC_FILE_BYTES) {
    return {
      error: `"${file.name}" is larger than 15 MB. Please upload a smaller document.`,
    };
  }

  const ext = getExt(file.name);

  if (file.type === 'application/pdf' || ext === 'pdf') {
    try {
      const buffer = await file.arrayBuffer();
      const base64Pdf =
        file.size <= 10 * 1024 * 1024 ? arrayBufferToBase64(buffer) : undefined;
      const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
      const pdf = await loadingTask.promise;

      const totalPages = pdf.numPages;
      const pagesToRead = Math.min(totalPages, MAX_PDF_PAGES);
      const pages: ParsedPage[] = [];
      const tables: ParsedTable[] = [];

      for (let p = 1; p <= pagesToRead; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const reconstructed = reconstructPageTextAndTables(content.items, p);
        pages.push({ pageNumber: p, text: reconstructed.text });
        tables.push(...reconstructed.tables);
      }

      const fullText = pages
        .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
        .join('\n\n');
      const wordCount = countWords(pages.map((p) => p.text).join(' '));
      const isScannedLike = totalPages > 0 && wordCount < Math.max(15, pagesToRead * 5);

      return {
        document: {
          id: makeId(),
          name: file.name,
          kind: 'pdf',
          mimeType: 'application/pdf',
          size: file.size,
          pages,
          pageCount: totalPages,
          pageNumbersAvailable: true,
          fullText,
          wordCount,
          tables: tables.slice(0, 20),
          entities: extractEntities(pages, true),
          extractiveSummary: buildExtractiveSummary(pages, true),
          isScannedLike,
          truncatedPages: totalPages > MAX_PDF_PAGES,
          base64Pdf,
          uploadedAt: Date.now(),
        },
      };
    } catch (err) {
      console.error('[MOANA PDF parse error]', err);
      return {
        error: `Could not read PDF "${file.name}". It may be password-protected or corrupted.`,
      };
    }
  }

  if (
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    try {
      const buffer = await file.arrayBuffer();
      const [rawRes, htmlRes] = await Promise.all([
        mammoth.extractRawText({ arrayBuffer: buffer }),
        mammoth.convertToHtml({ arrayBuffer: buffer }),
      ]);

      const tables: ParsedTable[] = [];
      let structuredText = normalizeWhitespace(rawRes.value || '');

      // Parse HTML safely via DOMParser (never injected into DOM) to extract real tables
      if (typeof DOMParser !== 'undefined' && htmlRes.value) {
        const doc = new DOMParser().parseFromString(htmlRes.value, 'text/html');
        const tableEls = Array.from(doc.querySelectorAll('table'));
        for (const tEl of tableEls.slice(0, 20)) {
          const trEls = Array.from(tEl.querySelectorAll('tr'));
          const matrix: string[][] = [];
          for (const tr of trEls.slice(0, 52)) {
            const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
              (c.textContent || '').replace(/\s+/g, ' ').trim()
            );
            if (cells.some(Boolean)) matrix.push(cells);
          }
          if (matrix.length >= 2) {
            const colCount = Math.max(...matrix.map((r) => r.length));
            if (colCount >= 2 && colCount <= 15) {
              const norm = matrix.map((r) => {
                const copy = [...r];
                while (copy.length < colCount) copy.push('');
                return copy.slice(0, colCount);
              });
              tables.push({
                id: makeId(),
                headers: norm[0],
                rows: norm.slice(1, 51),
              });
            }
          }
        }

        if (!structuredText) {
          structuredText = normalizeWhitespace(doc.body?.textContent || '');
        }
      }

      const pages: ParsedPage[] = [{ pageNumber: 1, text: structuredText }];
      const wordCount = countWords(structuredText);

      return {
        document: {
          id: makeId(),
          name: file.name,
          kind: 'docx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          size: file.size,
          pages,
          pageCount: 1,
          pageNumbersAvailable: false,
          fullText: structuredText,
          wordCount,
          tables,
          entities: extractEntities(pages, false),
          extractiveSummary: buildExtractiveSummary(pages, false),
          isScannedLike: wordCount === 0,
          uploadedAt: Date.now(),
        },
      };
    } catch (err) {
      console.error('[MOANA DOCX parse error]', err);
      return {
        error: `Could not read DOCX "${file.name}". Please ensure it is a valid .docx file.`,
      };
    }
  }

  if (
    file.type.startsWith('text/') ||
    ext === 'txt' ||
    ext === 'md' ||
    ext === 'markdown' ||
    ext === 'csv' ||
    ext === 'log'
  ) {
    try {
      const rawText = await file.text();
      const cleaned = normalizeWhitespace(rawText);
      const pages: ParsedPage[] = [{ pageNumber: 1, text: cleaned }];
      const tables =
        ext === 'csv' ? parseCsvTable(rawText) : parsePlainTextTables(rawText);
      const wordCount = countWords(cleaned);

      return {
        document: {
          id: makeId(),
          name: file.name,
          kind: 'txt',
          mimeType: file.type || 'text/plain',
          size: file.size,
          pages,
          pageCount: 1,
          pageNumbersAvailable: false,
          fullText: cleaned,
          wordCount,
          tables,
          entities: extractEntities(pages, false),
          extractiveSummary: buildExtractiveSummary(pages, false),
          isScannedLike: wordCount === 0,
          uploadedAt: Date.now(),
        },
      };
    } catch {
      return { error: `Could not read text file "${file.name}".` };
    }
  }

  return {
    error: `Unsupported file "${file.name}". Please upload PDF, DOCX, or TXT files.`,
  };
}

export function buildFormattedDocumentContext(
  docs: ParsedDocument[],
  maxTotalChars = 90000
): string {
  const parts: string[] = [];
  let used = 0;

  for (const doc of docs) {
    const header = `=== DOCUMENT: ${doc.name} (${doc.kind.toUpperCase()}${
      doc.pageNumbersAvailable ? `, ${doc.pageCount} pages` : ', no fixed page numbers'
    }) ===`;
    parts.push(header);
    used += header.length + 2;

    if (doc.isScannedLike) {
      parts.push(
        '(Note: Little or no selectable text was extracted from this document; it may be scanned or image-based.)'
      );
      continue;
    }

    for (const page of doc.pages) {
      if (used >= maxTotalChars) {
        parts.push('[Remaining pages omitted due to length limit.]');
        break;
      }
      const prefix = doc.pageNumbersAvailable ? `[Page ${page.pageNumber}]\n` : '';
      const remaining = Math.max(0, maxTotalChars - used - prefix.length);
      const slice = page.text.slice(0, remaining);
      if (slice.trim()) {
        parts.push(`${prefix}${slice}`);
        used += prefix.length + slice.length + 2;
      }
    }

    if (doc.tables.length > 0 && used < maxTotalChars - 500) {
      parts.push('--- Extracted Tables ---');
      for (const table of doc.tables.slice(0, 5)) {
        const tblHeader = table.pageNumber
          ? `Table (Page ${table.pageNumber}):`
          : 'Table:';
        const lines = [
          tblHeader,
          `| ${table.headers.join(' | ')} |`,
          ...table.rows.slice(0, 15).map((r) => `| ${r.join(' | ')} |`),
        ].join('\n');
        if (used + lines.length < maxTotalChars) {
          parts.push(lines);
          used += lines.length + 2;
        }
      }
    }
  }

  return parts.join('\n\n');
}

export interface LocalSearchMatch {
  docName: string;
  pageNumber?: number;
  snippet: string;
  score: number;
}

export function answerLocallyFromDocuments(
  docs: ParsedDocument[],
  query: string,
  isHi: boolean
): { answer: string; matches: LocalSearchMatch[]; found: boolean } {
  const tokens = tokenizeForScoring(query);
  const rawQuery = query.trim().toLowerCase();

  if (docs.length === 0) {
    return {
      found: false,
      matches: [],
      answer: isHi
        ? 'पहले कृपया कम से कम एक PDF, DOCX या TXT दस्तावेज़ अपलोड करें।'
        : 'Please upload at least one PDF, DOCX, or TXT document first.',
    };
  }

  // Handle explicit entity requests cleanly locally
  const asksDates =
    /\b(dates?|deadlines?|when)\b/i.test(rawQuery) || /(तारीख|तिथि|दिनांक|कब)/.test(rawQuery);
  const asksNames =
    /\b(names?|people|persons?|authors?)\b/i.test(rawQuery) || /(नाम|व्यक्ति|लेखक)/.test(rawQuery);
  const asksTables =
    /\b(tables?|rows?|columns?)\b/i.test(rawQuery) || /(तालिका|टेबल|सारणी)/.test(rawQuery);

  if (asksDates && tokens.length <= 3) {
    const lines: string[] = [];
    for (const d of docs) {
      if (d.entities.dates.length > 0) {
        lines.push(`**${d.name}**`);
        for (const item of d.entities.dates) {
          const ref = item.pages.length > 0 ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${item.pages.join(', ')})` : '';
          lines.push(`- ${item.value}${ref}`);
        }
      }
    }
    if (lines.length > 0) {
      return {
        found: true,
        matches: [],
        answer: `${isHi ? 'दस्तावेज़ों में मिली महत्वपूर्ण तारीखें:' : 'Dates found in the uploaded document(s):'}\n\n${lines.join('\n')}`,
      };
    }
  }

  if (asksNames && tokens.length <= 3) {
    const lines: string[] = [];
    for (const d of docs) {
      if (d.entities.names.length > 0 || d.entities.organizations.length > 0) {
        lines.push(`**${d.name}**`);
        for (const item of [...d.entities.names, ...d.entities.organizations]) {
          const ref = item.pages.length > 0 ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${item.pages.join(', ')})` : '';
          lines.push(`- ${item.value}${ref}`);
        }
      }
    }
    if (lines.length > 0) {
      return {
        found: true,
        matches: [],
        answer: `${isHi ? 'दस्तावेज़ों में मिले नाम और संस्थाएँ:' : 'Names & organizations found in the uploaded document(s):'}\n\n${lines.join('\n')}`,
      };
    }
  }

  if (asksTables && tokens.length <= 3) {
    const lines: string[] = [];
    for (const d of docs) {
      for (const t of d.tables.slice(0, 4)) {
        const ref = t.pageNumber ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${t.pageNumber})` : '';
        lines.push(`**${d.name}**${ref}`);
        lines.push(`| ${t.headers.join(' | ')} |`);
        lines.push(`| ${t.headers.map(() => '---').join(' | ')} |`);
        for (const row of t.rows.slice(0, 10)) {
          lines.push(`| ${row.join(' | ')} |`);
        }
        lines.push('');
      }
    }
    if (lines.length > 0) {
      return {
        found: true,
        matches: [],
        answer: lines.join('\n'),
      };
    }
  }

  const effectiveTokens = tokens.length > 0 ? tokens : rawQuery.split(/\s+/).filter((t) => t.length >= 2);
  const matches: LocalSearchMatch[] = [];

  for (const doc of docs) {
    for (const page of doc.pages) {
      const segments = page.text
        .split(/\n+|(?<=[.!?।])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 12);

      for (const seg of segments) {
        const lower = seg.toLowerCase();
        let score = 0;
        for (const tok of effectiveTokens) {
          if (lower.includes(tok)) score += 1;
        }
        if (score > 0 && rawQuery.length >= 4 && lower.includes(rawQuery)) {
          score += 2;
        }
        if (score > 0) {
          matches.push({
            docName: doc.name,
            pageNumber: doc.pageNumbersAvailable ? page.pageNumber : undefined,
            snippet: seg.length > 320 ? `${seg.slice(0, 320)}…` : seg,
            score,
          });
        }
      }
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const top = matches.slice(0, 5);

  if (top.length === 0) {
    return {
      found: false,
      matches: [],
      answer: isHi
        ? 'अपलोड किए गए दस्तावेज़(ों) में इस प्रश्न से जुड़ी कोई जानकारी नहीं मिली। मोआना बिना प्रमाण के कोई उत्तर या पृष्ठ संख्या नहीं बनाती।'
        : 'This information was not found in the uploaded document(s). MOANA does not invent document contents or page references.',
    };
  }

  const formatted = top
    .map((m) => {
      const pageLabel = m.pageNumber
        ? ` · ${isHi ? 'पृष्ठ' : 'Page'} ${m.pageNumber}`
        : '';
      return `- **${m.docName}${pageLabel}:** ${m.snippet}`;
    })
    .join('\n');

  return {
    found: true,
    matches: top,
    answer: isHi
      ? `अपलोड किए गए दस्तावेज़ों में मिली सबसे संबंधित जानकारी:\n\n${formatted}`
      : `Most relevant excerpts found directly in your uploaded document(s):\n\n${formatted}`,
  };
}

export function buildLocalSummaryMarkdown(
  docs: ParsedDocument[],
  isHi: boolean
): string {
  const sections: string[] = [];

  for (const doc of docs) {
    const meta = doc.pageNumbersAvailable
      ? `${doc.pageCount} ${isHi ? 'पृष्ठ' : 'pages'} · ${doc.wordCount} ${isHi ? 'शब्द' : 'words'}`
      : `${doc.wordCount} ${isHi ? 'शब्द' : 'words'}`;
    sections.push(`## ${doc.name}\n*${doc.kind.toUpperCase()} · ${meta}*`);

    if (doc.isScannedLike) {
      sections.push(
        isHi
          ? 'इस PDF में बहुत कम या कोई चयन योग्य टेक्स्ट नहीं मिला (यह स्कैन की गई छवि-आधारित PDF हो सकती है)।'
          : 'Little or no selectable text was found in this document (it may be a scanned image-only PDF).'
      );
      continue;
    }

    if (doc.extractiveSummary.length > 0) {
      sections.push(isHi ? '### मुख्य सारांश' : '### Key Summary');
      for (const s of doc.extractiveSummary) {
        const ref = s.pageNumber ? ` [${isHi ? 'पृष्ठ' : 'Page'} ${s.pageNumber}]` : '';
        sections.push(`- ${s.text}${ref}`);
      }
    } else {
      sections.push(
        isHi
          ? 'इस दस्तावेज़ से सारांश निकालने के लिए पर्याप्त वाक्य नहीं मिले।'
          : 'Not enough sentences were found to generate an automatic summary.'
      );
    }

    const { dates, names, organizations, amounts, contacts } = doc.entities;
    if (dates.length > 0) {
      sections.push(isHi ? '### महत्वपूर्ण तारीखें' : '### Important Dates');
      sections.push(
        dates
          .map(
            (d) =>
              `- ${d.value}${d.pages.length ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${d.pages.join(', ')})` : ''}`
          )
          .join('\n')
      );
    }

    if (names.length > 0 || organizations.length > 0) {
      sections.push(isHi ? '### नाम और संस्थाएँ' : '### Names & Organizations');
      sections.push(
        [...names, ...organizations]
          .map(
            (d) =>
              `- ${d.value}${d.pages.length ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${d.pages.join(', ')})` : ''}`
          )
          .join('\n')
      );
    }

    if (amounts.length > 0) {
      sections.push(isHi ? '### राशियाँ / संख्यात्मक मान' : '### Key Amounts');
      sections.push(
        amounts
          .map(
            (d) =>
              `- ${d.value}${d.pages.length ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${d.pages.join(', ')})` : ''}`
          )
          .join('\n')
      );
    }

    if (contacts.length > 0) {
      sections.push(isHi ? '### संपर्क जानकारी' : '### Contacts');
      sections.push(
        contacts
          .map(
            (d) =>
              `- ${d.value}${d.pages.length ? ` (${isHi ? 'पृष्ठ' : 'Page'} ${d.pages.join(', ')})` : ''}`
          )
          .join('\n')
      );
    }

    if (doc.tables.length > 0) {
      sections.push(isHi ? '### निकाली गई तालिकाएँ' : '### Extracted Tables');
      for (const tbl of doc.tables.slice(0, 5)) {
        if (tbl.pageNumber) {
          sections.push(`*${isHi ? 'पृष्ठ' : 'Page'} ${tbl.pageNumber}*`);
        }
        sections.push(`| ${tbl.headers.join(' | ')} |`);
        sections.push(`| ${tbl.headers.map(() => '---').join(' | ')} |`);
        for (const r of tbl.rows.slice(0, 15)) {
          sections.push(`| ${r.join(' | ')} |`);
        }
      }
    }
  }

  return sections.join('\n\n');
}

function triggerDownload(blob: Blob, fileName: string) {
  void saveOrShareBlob(blob, fileName, blob.type || undefined, 'MOANA AI Document Export');
}

function sanitizeExportName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097f]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'moana-document-summary'
  );
}

export function exportSummaryAsTxt(title: string, content: string): void {
  const cleanText = `${title}\n${'='.repeat(Math.min(60, title.length))}\nGenerated by MOANA AI · ${new Date().toLocaleString()}\n\n${content}\n`;
  const blob = new Blob([cleanText], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${sanitizeExportName(title)}.txt`);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');

  for (const para of paragraphs) {
    if (!para.trim()) {
      result.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        result.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) result.push(line);
  }
  return result;
}

/**
 * Exports document summaries as a clean multi-page PDF.
 * Uses Canvas 2D Unicode text rendering so both Hindi (Devanagari) and English
 * render sharply without missing-glyph boxes in standard jsPDF fonts.
 */
export function exportSummaryAsPdf(title: string, content: string): void {
  const hasUnicode = /[^\x00-\x7F]/.test(`${title} ${content}`);

  if (!hasUnicode) {
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 44;
    const maxW = pageW - margin * 2;
    let y = margin + 8;

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    const titleLines = pdf.splitTextToSize(title, maxW) as string[];
    for (const tl of titleLines) {
      pdf.text(tl, margin, y);
      y += 22;
    }

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(95, 115, 125);
    pdf.text(`MOANA AI Document Summary  |  ${new Date().toLocaleString()}`, margin, y);
    y += 18;
    pdf.setDrawColor(210, 222, 226);
    pdf.line(margin, y, pageW - margin, y);
    y += 20;

    pdf.setFontSize(10.5);
    pdf.setTextColor(20, 38, 46);
    const cleanBody = content.replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
    const bodyLines = pdf.splitTextToSize(cleanBody, maxW) as string[];

    for (const line of bodyLines) {
      if (y > pageH - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += 15;
    }

    pdf.save(`${sanitizeExportName(title)}.pdf`);
    return;
  }

  // Unicode / Devanagari-safe Canvas -> multi-page A4 PDF export
  const pageWidthPx = 1240; // ~150 DPI A4
  const pageHeightPx = 1754;
  const margin = 84;
  const maxWidth = pageWidthPx - margin * 2;
  const lineHeight = 36;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) {
    exportSummaryAsTxt(title, content);
    return;
  }

  const fontStack =
    '"Noto Sans Devanagari", "Noto Sans", "Segoe UI", system-ui, sans-serif';
  measureCtx.font = `24px ${fontStack}`;

  const cleanBody = content.replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
  const wrappedLines = wrapCanvasText(measureCtx, cleanBody, maxWidth);

  const pages: string[][] = [];
  const linesPerFirstPage = Math.floor((pageHeightPx - margin * 2 - 110) / lineHeight);
  const linesPerNextPage = Math.floor((pageHeightPx - margin * 2 - 40) / lineHeight);

  let cursor = 0;
  pages.push(wrappedLines.slice(0, linesPerFirstPage));
  cursor = linesPerFirstPage;
  while (cursor < wrappedLines.length) {
    pages.push(wrappedLines.slice(cursor, cursor + linesPerNextPage));
    cursor += linesPerNextPage;
  }

  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  pages.forEach((lines, pageIndex) => {
    if (pageIndex > 0) pdf.addPage();
    const canvas = document.createElement('canvas');
    canvas.width = pageWidthPx;
    canvas.height = pageHeightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageWidthPx, pageHeightPx);

    let y = margin;
    if (pageIndex === 0) {
      ctx.fillStyle = '#0F222B';
      ctx.font = `bold 34px ${fontStack}`;
      ctx.fillText(title.slice(0, 72), margin, y + 26);
      y += 50;

      ctx.fillStyle = '#5D7580';
      ctx.font = `20px ${fontStack}`;
      ctx.fillText(
        `MOANA AI  ·  ${new Date().toLocaleString()}`,
        margin,
        y + 18
      );
      y += 34;

      ctx.strokeStyle = '#DCE5E9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(pageWidthPx - margin, y);
      ctx.stroke();
      y += 32;
    }

    ctx.fillStyle = '#182C35';
    ctx.font = `24px ${fontStack}`;
    for (const line of lines) {
      if (line) ctx.fillText(line, margin, y + 20);
      y += lineHeight;
    }

    ctx.fillStyle = '#7B9099';
    ctx.font = `18px ${fontStack}`;
    ctx.fillText(
      `${pageIndex + 1} / ${pages.length}`,
      pageWidthPx - margin - 60,
      pageHeightPx - 42
    );

    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH);
  });

  const pdfFileName = `${sanitizeExportName(title)}.pdf`;
  if (isNativeApp()) {
    const pdfBlob = pdf.output('blob');
    void saveOrShareBlob(pdfBlob, pdfFileName, 'application/pdf', 'MOANA AI PDF Summary');
  } else {
    pdf.save(pdfFileName);
  }
}
