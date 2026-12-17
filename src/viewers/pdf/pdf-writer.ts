/** Applies annotations to PDF bytes with pdf-lib (the "save" half of editing). */
import {
  BlendMode,
  LineCapStyle,
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  hexToRgb01,
  textBaseline,
  textLines,
  type Annotation,
  type ImageAnnotation,
  type TextAnnotation,
} from "./model";

export interface FontSource {
  regular(): Promise<Uint8Array>;
  bold(): Promise<Uint8Array>;
}

export interface Mapper {
  /** View-space point -> PDF user-space point. */
  map(vx: number, vy: number): { x: number; y: number };
  /** Page rotation in degrees (0/90/180/270). */
  rot: number;
}

export function normalizeRotation(angle: number): number {
  return ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
}

/** Builds the view->PDF mapping for a page, given its crop box and /Rotate. */
export function makeMapper(box: { x: number; y: number; width: number; height: number }, rotation: number): Mapper {
  const { x: x0, y: y0, width: W, height: H } = box;
  const rot = normalizeRotation(rotation);
  const map = (vx: number, vy: number) => {
    switch (rot) {
      case 90:
        return { x: x0 + vy, y: y0 + vx };
      case 180:
        return { x: x0 + W - vx, y: y0 + vy };
      case 270:
        return { x: x0 + W - vy, y: y0 + H - vx };
      default:
        return { x: x0 + vx, y: y0 + H - vy };
    }
  };
  return { map, rot };
}

const color = (hex: string) => {
  const [r, g, b] = hexToRgb01(hex);
  return rgb(r, g, b);
};

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  unicode: boolean;
}

/** Without an embedded Unicode font, standard fonts only know WinAnsi characters. */
function winAnsiSafe(text: string): string {
  return text.replace(/[^ -~ -ÿ€‘’“”•–—…\n]/g, "?");
}

async function loadFonts(doc: PDFDocument, source: FontSource | undefined, needed: boolean): Promise<Fonts | null> {
  if (!needed) return null;
  if (source) {
    try {
      doc.registerFontkit(fontkit);
      const [regular, bold] = await Promise.all([source.regular(), source.bold()]);
      return {
        regular: await doc.embedFont(regular, { subset: true }),
        bold: await doc.embedFont(bold, { subset: true }),
        unicode: true,
      };
    } catch (e) {
      console.warn("Falling back to standard fonts", e);
    }
  }
  return { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), unicode: false };
}

function drawText(page: PDFPage, a: TextAnnotation, m: Mapper, fonts: Fonts): void {
  const font = a.bold ? fonts.bold : fonts.regular;
  if (a.cover && a.w > 0) {
    const p1 = m.map(a.x, a.y);
    const p2 = m.map(a.x + a.w, a.y + a.h);
    page.drawRectangle({ x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), width: Math.abs(p2.x - p1.x), height: Math.abs(p2.y - p1.y), color: rgb(1, 1, 1) });
  }
  textLines(a).forEach((line, i) => {
    const text = fonts.unicode ? line : winAnsiSafe(line);
    if (!text.trim()) return;
    const p = m.map(a.x, textBaseline(a, i));
    page.drawText(text, { x: p.x, y: p.y, size: a.size, font, color: color(a.color), rotate: degrees(m.rot) });
  });
}

async function drawImageAnnotation(doc: PDFDocument, page: PDFPage, a: ImageAnnotation, m: Mapper): Promise<void> {
  const img = a.mime === "image/png" ? await doc.embedPng(a.data) : await doc.embedJpg(a.data);
  const origin = m.map(a.x, a.y + a.h); // bottom-left of the image as displayed
  page.drawImage(img, { x: origin.x, y: origin.y, width: a.w, height: a.h, rotate: degrees(m.rot) });
}

function drawAnnotation(page: PDFPage, a: Exclude<Annotation, ImageAnnotation>, m: Mapper, fonts: Fonts | null): void {
  switch (a.type) {
    case "text":
      if (fonts) drawText(page, a, m, fonts);
      break;
    case "highlight":
      for (const r of a.rects) {
        const p1 = m.map(r.x, r.y);
        const p2 = m.map(r.x + r.w, r.y + r.h);
        page.drawRectangle({ x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), width: Math.abs(p2.x - p1.x), height: Math.abs(p2.y - p1.y), color: color(a.color), opacity: 0.4, blendMode: BlendMode.Multiply });
      }
      break;
    case "rect":
    case "whiteout": {
      const p1 = m.map(a.x, a.y);
      const p2 = m.map(a.x + a.w, a.y + a.h);
      const fill = a.type === "whiteout" ? a.fill ?? "#ffffff" : a.fill;
      page.drawRectangle({
        x: Math.min(p1.x, p2.x),
        y: Math.min(p1.y, p2.y),
        width: Math.abs(p2.x - p1.x),
        height: Math.abs(p2.y - p1.y),
        color: fill ? color(fill) : undefined,
        borderColor: a.type === "whiteout" || a.width <= 0 ? undefined : color(a.stroke),
        borderWidth: a.type === "whiteout" ? 0 : a.width,
      });
      break;
    }
    case "ellipse": {
      const c = m.map(a.x + a.w / 2, a.y + a.h / 2);
      const swap = m.rot === 90 || m.rot === 270;
      page.drawEllipse({
        x: c.x,
        y: c.y,
        xScale: (swap ? a.h : a.w) / 2,
        yScale: (swap ? a.w : a.h) / 2,
        color: a.fill ? color(a.fill) : undefined,
        borderColor: a.width > 0 ? color(a.stroke) : undefined,
        borderWidth: a.width,
      });
      break;
    }
    case "line":
    case "arrow": {
      const thickness = a.width;
      const line = (x1: number, y1: number, x2: number, y2: number) => {
        const s = m.map(x1, y1);
        const e = m.map(x2, y2);
        page.drawLine({ start: s, end: e, thickness, color: color(a.color), lineCap: LineCapStyle.Round });
      };
      line(a.x1, a.y1, a.x2, a.y2);
      if (a.type === "arrow") {
        const angle = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
        const len = Math.max(8, a.width * 4);
        for (const s of [-1, 1]) {
          const t = angle + Math.PI + (s * Math.PI) / 7;
          line(a.x2, a.y2, a.x2 + Math.cos(t) * len, a.y2 + Math.sin(t) * len);
        }
      }
      break;
    }
    case "ink":
      for (const stroke of a.strokes) {
        for (let i = 1; i < stroke.length; i++) {
          const [x1, y1] = stroke[i - 1]!;
          const [x2, y2] = stroke[i]!;
          page.drawLine({ start: m.map(x1, y1), end: m.map(x2, y2), thickness: a.width, color: color(a.color), lineCap: LineCapStyle.Round });
        }
        if (stroke.length === 1) {
          const c = m.map(stroke[0]![0], stroke[0]![1]);
          page.drawCircle({ x: c.x, y: c.y, size: a.width / 2, color: color(a.color) });
        }
      }
      break;
  }
}

export async function applyAnnotations(bytes: Uint8Array, annotations: readonly Annotation[], fonts?: FontSource): Promise<Uint8Array> {
  if (annotations.length === 0) return bytes;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const embedded = await loadFonts(doc, fonts, annotations.some((a) => a.type === "text"));
  for (const a of annotations) {
    const page = pages[a.page];
    if (!page) continue;
    const m = makeMapper(page.getCropBox(), page.getRotation().angle);
    if (a.type === "image") await drawImageAnnotation(doc, page, a, m);
    else drawAnnotation(page, a, m, embedded);
  }
  return doc.save();
}
