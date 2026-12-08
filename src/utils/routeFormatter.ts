import type { ExtractedSectionResponse, RouteItem, RouteSection } from '../types/survey';

let uidCounter = 0;
export function createUid(prefix = 'id'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export function normalizeSectionLabel(label: string, kind?: 'tramo' | 'subtramo'): {
  label: string;
  kind: 'tramo' | 'subtramo';
} {
  const cleaned = label.trim().replace(/\s+/g, ' ');
  const isSubtramo = kind === 'subtramo' || /^tramo\s+\d+\.\d+/i.test(cleaned);

  if (isSubtramo) {
    // Subtramo: "Tramo 1.1" (without trailing colon per required format)
    const withoutColon = cleaned.replace(/:+$/, '').trim();
    return { label: withoutColon, kind: 'subtramo' };
  }

  // General Tramo: "Tramo 1:" (ensure trailing colon if it looks like "Tramo N")
  if (/^tramo\s+\d+$/i.test(cleaned)) {
    return { label: `${cleaned}:`, kind: 'tramo' };
  }

  return {
    label: cleaned.endsWith(':') ? cleaned : `${cleaned}:`,
    kind: 'tramo',
  };
}

export function sectionsToTxt(sections: RouteSection[]): string {
  const lines: string[] = [];

  for (const section of sections) {
    const header = section.label.trim();
    if (header) {
      lines.push(header);
    }
    for (const item of section.items) {
      const text = item.rawText.trim();
      if (text) {
        lines.push(text);
      }
    }
  }

  return lines.join('\n');
}

export function txtToSections(txt: string, previousSections: RouteSection[] = []): RouteSection[] {
  const rawLines = txt.split(/\r?\n/);
  const parsed: RouteSection[] = [];

  // Map previous items by normalized text to retain metadata (pageNumber, needsReview) when editing raw text
  const prevItemMeta = new Map<string, RouteItem>();
  const prevSectionMeta = new Map<string, RouteSection>();

  for (const sec of previousSections) {
    prevSectionMeta.set(sec.label.trim().toLowerCase(), sec);
    for (const it of sec.items) {
      prevItemMeta.set(it.rawText.trim().toLowerCase(), it);
    }
  }

  let currentSection: RouteSection | null = null;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const looksLikeSubtramo = /^tramo\s+\d+\.\d+/i.test(line);
    const looksLikeTramo = /^tramo\s+\d+(\s*:)?$/i.test(line) || /^tramo\b/i.test(line);

    if (looksLikeSubtramo || looksLikeTramo) {
      const kind: 'tramo' | 'subtramo' = looksLikeSubtramo ? 'subtramo' : 'tramo';
      const existing = prevSectionMeta.get(line.toLowerCase());
      currentSection = {
        id: existing?.id ?? createUid('sec'),
        label: line,
        kind,
        pageNumber: existing?.pageNumber,
        items: [],
      };
      parsed.push(currentSection);
      continue;
    }

    if (!currentSection) {
      currentSection = {
        id: createUid('sec'),
        label: 'Tramo 1:',
        kind: 'tramo',
        items: [],
      };
      parsed.push(currentSection);
    }

    const existingItem = prevItemMeta.get(line.toLowerCase());
    currentSection.items.push({
      id: existingItem?.id ?? createUid('item'),
      rawText: line,
      elementType:
        existingItem?.elementType ??
        (/^CR/i.test(line) ? 'CR' : /^L\d+/i.test(line) ? 'Poste' : 'Otro'),
      needsReview: existingItem?.needsReview ?? line.includes('[REVISAR]'),
      reviewReason: existingItem?.reviewReason ?? (line.includes('[REVISAR]') ? 'Marcado para revisión' : ''),
      pageNumber: existingItem?.pageNumber ?? currentSection.pageNumber,
    });
  }

  return parsed;
}

export function mergeExtractedSections(
  currentSections: RouteSection[],
  pageNumber: number,
  incomingSections: ExtractedSectionResponse[],
  replacePageMode: boolean
): RouteSection[] {
  // Remove prior items belonging strictly to this page if re-analyzing the page
  let working: RouteSection[] = replacePageMode
    ? currentSections
        .map((sec) => ({
          ...sec,
          items: sec.items.filter((item) => item.pageNumber !== pageNumber),
        }))
        .filter((sec) => sec.items.length > 0 || sec.pageNumber !== pageNumber)
    : currentSections.map((sec) => ({ ...sec, items: [...sec.items] }));

  for (const incoming of incomingSections) {
    const normalized = normalizeSectionLabel(incoming.label, incoming.kind);
    const newItems: RouteItem[] = incoming.items.map((it) => ({
      id: createUid('item'),
      rawText: it.rawText.trim(),
      elementType: it.elementType || 'Otro',
      needsReview: Boolean(it.needsReview),
      reviewReason: it.reviewReason || '',
      pageNumber,
    }));

    if (newItems.length === 0) {
      continue;
    }

    const lastSection = working[working.length - 1];
    const matchesExistingLast =
      lastSection &&
      lastSection.label.trim().toLowerCase() === normalized.label.trim().toLowerCase();

    if ((incoming.isContinuation && lastSection) || matchesExistingLast) {
      lastSection.items = [...lastSection.items, ...newItems];
    } else {
      working.push({
        id: createUid('sec'),
        label: normalized.label,
        kind: normalized.kind,
        pageNumber,
        items: newItems,
      });
    }
  }

  return working;
}

export function buildTxtFilename(pdfFileName: string | null): string {
  if (!pdfFileName) {
    return 'replanteo_suc.txt';
  }
  const base = pdfFileName.replace(/\.pdf$/i, '').trim() || 'replanteo_suc';
  const safeBase = base.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
  return `${safeBase || 'replanteo_suc'}_recorrido.txt`;
}
