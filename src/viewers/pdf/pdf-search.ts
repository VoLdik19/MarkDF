/** Full-text search over a pdf.js document, producing highlight rectangles in view space. */
import type { PdfDocument } from "./pdf-engine";
import type { Rect } from "./model";

export interface TextItem {
  str: string;
  hasEOL?: boolean;
  transform: number[];
  width: number;
  height: number;
}

export interface MatchPart {
  item: number;
  start: number;
  end: number;
}

/** Finds `query` in the concatenated text of `items`; a match may span several items. */
export function findMatches(items: { str: string; hasEOL?: boolean }[], query: string): MatchPart[][] {
  const q = query.toLowerCase();
  if (!q.trim()) return [];
  let text = "";
  const starts: number[] = [];
  for (const it of items) {
    starts.push(text.length);
    text += it.str + (it.hasEOL ? " " : "");
  }
  const hay = text.toLowerCase();
  const matches: MatchPart[][] = [];
  let from = 0;
  for (;;) {
    const at = hay.indexOf(q, from);
    if (at === -1) break;
    const end = at + q.length;
    const parts: MatchPart[] = [];
    for (let i = 0; i < items.length; i++) {
      const s = starts[i]!;
      const e = s + items[i]!.str.length;
      if (e <= at || s >= end) continue;
      parts.push({ item: i, start: Math.max(at, s) - s, end: Math.min(end, e) - s });
    }
    if (parts.length) matches.push(parts);
    from = at + Math.max(1, q.length);
  }
  return matches;
}

export function multiply(m1: number[], m2: number[]): number[] {
  return [
    m1[0]! * m2[0]! + m1[2]! * m2[1]!,
    m1[1]! * m2[0]! + m1[3]! * m2[1]!,
    m1[0]! * m2[2]! + m1[2]! * m2[3]!,
    m1[1]! * m2[2]! + m1[3]! * m2[3]!,
    m1[0]! * m2[4]! + m1[2]! * m2[5]! + m1[4]!,
    m1[1]! * m2[4]! + m1[3]! * m2[5]! + m1[5]!,
  ];
}

/** Bounding box (view space) of a sub-range of a text item. `viewTransform` is the scale-1 viewport matrix. */
export function partRect(item: TextItem, part: MatchPart, viewTransform: number[]): Rect {
  const t = multiply(viewTransform, item.transform);
  const len = Math.max(1, item.str.length);
  const dirLen = Math.hypot(t[0]!, t[1]!) || 1;
  const upLen = Math.hypot(t[2]!, t[3]!) || 1;
  const ux = t[0]! / dirLen, uy = t[1]! / dirLen;
  const vx = t[2]! / upLen, vy = t[3]! / upLen;
  const a = (item.width * part.start) / len;
  const b = (item.width * part.end) / len;
  const hgt = item.height || upLen;
  const pts = [
    [t[4]! + ux * a, t[5]! + uy * a],
    [t[4]! + ux * b, t[5]! + uy * b],
    [t[4]! + ux * b + vx * hgt, t[5]! + uy * b + vy * hgt],
    [t[4]! + ux * a + vx * hgt, t[5]! + uy * a + vy * hgt],
  ];
  const xs = pts.map((p) => p[0]!);
  const ys = pts.map((p) => p[1]!);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export interface SearchMatch {
  page: number;
  rects: Rect[];
}

export class PdfTextSearch {
  private cache = new Map<number, TextItem[]>();

  constructor(private doc: PdfDocument) {}

  private async itemsOf(pageIndex: number): Promise<{ items: TextItem[]; transform: number[] }> {
    const page = await this.doc.getPage(pageIndex + 1);
    const transform = page.getViewport({ scale: 1 }).transform as number[];
    let items = this.cache.get(pageIndex);
    if (!items) {
      const content = await page.getTextContent();
      items = content.items.filter((i): i is typeof i & TextItem => "str" in i) as unknown as TextItem[];
      this.cache.set(pageIndex, items);
    }
    return { items, transform };
  }

  async search(query: string, isCancelled: () => boolean, onProgress?: (page: number, total: number) => void): Promise<SearchMatch[]> {
    const out: SearchMatch[] = [];
    if (!query.trim()) return out;
    for (let p = 0; p < this.doc.numPages; p++) {
      if (isCancelled()) return out;
      const { items, transform } = await this.itemsOf(p);
      for (const parts of findMatches(items, query)) {
        out.push({ page: p, rects: parts.map((part) => partRect(items[part.item]!, part, transform)) });
      }
      onProgress?.(p + 1, this.doc.numPages);
    }
    return out;
  }
}
