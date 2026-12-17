/**
 * PDF annotation model. Coordinates are in "view space": PDF points, origin at the
 * top-left of the page as displayed (after the page's /Rotate). The writer converts to PDF space.
 */

export type Point = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Base {
  id: string;
  /** 0-based page index. */
  page: number;
}

export interface TextAnnotation extends Base, Rect {
  type: "text";
  text: string;
  size: number;
  color: string;
  bold: boolean;
  /** Paint a white box behind the text, to cover and "replace" existing text. */
  cover: boolean;
}

export interface HighlightAnnotation extends Base {
  type: "highlight";
  rects: Rect[];
  color: string;
}

export interface ShapeAnnotation extends Base, Rect {
  type: "rect" | "ellipse" | "whiteout";
  stroke: string;
  /** null = no fill. */
  fill: string | null;
  width: number;
}

export interface LineAnnotation extends Base {
  type: "line" | "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
}

export interface InkAnnotation extends Base {
  type: "ink";
  strokes: Point[][];
  color: string;
  width: number;
}

export interface ImageAnnotation extends Base, Rect {
  type: "image";
  mime: "image/png" | "image/jpeg";
  data: Uint8Array;
}

export type Annotation =
  | TextAnnotation
  | HighlightAnnotation
  | ShapeAnnotation
  | LineAnnotation
  | InkAnnotation
  | ImageAnnotation;

export const TEXT_LINE_HEIGHT = 1.2;
export const TEXT_BASELINE = 0.95;
export const FONT_FAMILY = '"MarkDF Sans", "DejaVu Sans", "Segoe UI", sans-serif';

export function textLines(a: Pick<TextAnnotation, "text">): string[] {
  return a.text.split("\n");
}

/** Baseline y of line `i` in view space (shared by the preview and the PDF writer). */
export function textBaseline(a: Pick<TextAnnotation, "y" | "size">, i: number): number {
  return a.y + a.size * TEXT_BASELINE + i * a.size * TEXT_LINE_HEIGHT;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function unionRects(rects: Rect[]): Rect {
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function boundsOf(a: Annotation): Rect {
  switch (a.type) {
    case "highlight":
      return unionRects(a.rects);
    case "line":
    case "arrow":
      return normalizeRect(a.x1, a.y1, a.x2, a.y2);
    case "ink": {
      const pts = a.strokes.flat();
      if (pts.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const pad = a.width / 2;
      return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + a.width, h: Math.max(...ys) - Math.min(...ys) + a.width };
    }
    default:
      return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
}

export function translate(a: Annotation, dx: number, dy: number): Annotation {
  switch (a.type) {
    case "highlight":
      return { ...a, rects: a.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
    case "line":
    case "arrow":
      return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy };
    case "ink":
      return { ...a, strokes: a.strokes.map((s) => s.map(([x, y]): Point => [x + dx, y + dy])) };
    default:
      return { ...a, x: a.x + dx, y: a.y + dy };
  }
}

export type CornerName = "nw" | "ne" | "sw" | "se";
export type HandleName = CornerName | "p1" | "p2";

/** Resizes a rect-like annotation by dragging one corner; keeps a minimum size. */
export function resizeByHandle<T extends Rect>(a: T, handle: CornerName, px: number, py: number, min = 4): T {
  let { x, y } = a;
  let x2 = a.x + a.w;
  let y2 = a.y + a.h;
  if (handle.includes("w")) x = Math.min(px, x2 - min);
  else x2 = Math.max(px, x + min);
  if (handle.includes("n")) y = Math.min(py, y2 - min);
  else y2 = Math.max(py, y + min);
  return { ...a, x, y, w: x2 - x, h: y2 - y };
}

export function isResizable(a: Annotation): boolean {
  return a.type === "rect" || a.type === "ellipse" || a.type === "whiteout" || a.type === "image";
}

export function hexToRgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Merges client rects of a text selection into one rect per visual line. */
export function mergeLineRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].filter((r) => r.w > 0.5 && r.h > 0.5).sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Rect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - r.y) < Math.max(2, last.h * 0.5) && r.x <= last.x + last.w + 3) {
      const right = Math.max(last.x + last.w, r.x + r.w);
      const bottom = Math.max(last.y + last.h, r.y + r.h);
      last.y = Math.min(last.y, r.y);
      last.h = bottom - last.y;
      last.w = right - last.x;
    } else out.push({ ...r });
  }
  return out;
}
