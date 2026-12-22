import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { PdfEditSession } from "../src/viewers/pdf/edit-session";
import { boundsOf, mergeLineRects, resizeByHandle, translate, type Annotation } from "../src/viewers/pdf/model";
import { makeMapper, applyAnnotations, normalizeRotation } from "../src/viewers/pdf/pdf-writer";
import { deletePage, extractPages, insertBlankAfter, insertPdfAfter, movePage, rotatePages } from "../src/viewers/pdf/page-ops";
import { findMatches, partRect } from "../src/viewers/pdf/pdf-search";

async function makePdf(pages = 3): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([200 + i * 10, 300]);
  return doc.save();
}

const pos = (a: Annotation | undefined) => a as unknown as { x: number; y: number };
const rect = (id: string, page = 0): Annotation => ({ id, page, type: "rect", x: 10, y: 20, w: 50, h: 30, stroke: "#ff0000", fill: null, width: 2 });

const pageCount = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

describe("annotation model", () => {
  it("translates and measures", () => {
    const moved = pos(translate(rect("a"), 5, -5));
    expect([moved.x, moved.y]).toEqual([15, 15]);
    expect(boundsOf({ id: "l", page: 0, type: "line", x1: 10, y1: 50, x2: 0, y2: 20, color: "#000", width: 1 })).toEqual({ x: 0, y: 20, w: 10, h: 30 });
    expect(boundsOf({ id: "i", page: 0, type: "ink", strokes: [[[0, 0], [10, 10]]], color: "#000", width: 2 }).w).toBe(12);
  });
  it("resizes from a corner with a minimum size", () => {
    const r = resizeByHandle({ x: 10, y: 10, w: 20, h: 20 }, "se", 50, 40);
    expect(r).toEqual({ x: 10, y: 10, w: 40, h: 30 });
    const small = resizeByHandle({ x: 10, y: 10, w: 20, h: 20 }, "nw", 100, 100);
    expect(small.w).toBe(4);
  });
  it("merges selection rects per line", () => {
    const merged = mergeLineRects([{ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 1, w: 10, h: 10 }, { x: 0, y: 30, w: 5, h: 10 }]);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.w).toBe(21);
  });
});

describe("edit session", () => {
  it("tracks dirty state, undo/redo and transient drags", async () => {
    const bytes = await makePdf(1);
    const s = new PdfEditSession(bytes);
    expect(s.dirty).toBe(false);
    s.add(rect("a"));
    expect(s.dirty).toBe(true);
    s.undo();
    expect(s.dirty).toBe(false);
    s.redo();
    s.beginTransient();
    s.setTransient("a", translate(rect("a"), 1, 1));
    s.setTransient("a", translate(rect("a"), 2, 2));
    s.endTransient();
    expect(pos(s.get("a")).x).toBe(12);
    s.undo();
    expect(pos(s.get("a")).x).toBe(10);
    s.markSaved(bytes);
    expect(s.dirty).toBe(false);
    expect(s.canUndo).toBe(false);
  });
});

describe("coordinate mapping", () => {
  const box = { x: 0, y: 0, width: 200, height: 300 };
  it("maps view space to PDF space for each rotation", () => {
    expect(makeMapper(box, 0).map(10, 20)).toEqual({ x: 10, y: 280 });
    expect(makeMapper(box, 90).map(10, 20)).toEqual({ x: 20, y: 10 });
    expect(makeMapper(box, 180).map(10, 20)).toEqual({ x: 190, y: 20 });
    expect(makeMapper(box, 270).map(10, 20)).toEqual({ x: 180, y: 290 });
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
  });
  it("round-trips the corners of a rotated page", () => {
    // Bottom-left of the unrotated page (0,0) must land at the top-left of a 90° rotated view.
    const m = makeMapper(box, 90);
    expect(m.map(0, 0)).toEqual({ x: 0, y: 0 });
    expect(m.map(300, 0)).toEqual({ x: 0, y: 300 });
  });
});

describe("page operations", () => {
  it("rotates, moves, deletes, inserts and extracts", async () => {
    const pdf = await makePdf(3);
    const rotated = await PDFDocument.load(await rotatePages(pdf, [1], 90));
    expect(rotated.getPage(1).getRotation().angle).toBe(90);
    expect(rotated.getPage(0).getRotation().angle).toBe(0);

    const moved = await PDFDocument.load(await movePage(pdf, 0, 2));
    expect(moved.getPage(2).getWidth()).toBe(200);
    expect(moved.getPage(0).getWidth()).toBe(210);

    expect(await pageCount(await deletePage(pdf, 1))).toBe(2);
    await expect(deletePage(await makePdf(1), 0)).rejects.toThrow();

    const blank = await PDFDocument.load(await insertBlankAfter(pdf, 0));
    expect(blank.getPageCount()).toBe(4);
    expect(blank.getPage(1).getWidth()).toBe(200);

    const merged = await insertPdfAfter(pdf, await makePdf(2), 0);
    expect(await pageCount(merged)).toBe(5);

    const extracted = await PDFDocument.load(await extractPages(pdf, [2]));
    expect(extracted.getPageCount()).toBe(1);
    expect(extracted.getPage(0).getWidth()).toBe(220);
  });
});

describe("applyAnnotations", () => {
  it("burns shapes, text (standard font fallback) and highlights into a valid PDF", async () => {
    const pdf = await makePdf(2);
    const out = await applyAnnotations(pdf, [
      rect("r"),
      { id: "e", page: 0, type: "ellipse", x: 5, y: 5, w: 40, h: 20, stroke: "#0000ff", fill: "#00ff00", width: 1 },
      { id: "l", page: 1, type: "arrow", x1: 0, y1: 0, x2: 50, y2: 50, color: "#000000", width: 2 },
      { id: "w", page: 1, type: "whiteout", x: 0, y: 0, w: 20, h: 20, stroke: "#fff", fill: "#ffffff", width: 0 },
      { id: "h", page: 0, type: "highlight", rects: [{ x: 1, y: 1, w: 30, h: 10 }], color: "#facc15" },
      { id: "i", page: 0, type: "ink", strokes: [[[0, 0], [5, 5], [9, 3]]], color: "#111111", width: 2 },
      { id: "t", page: 0, type: "text", x: 20, y: 100, w: 80, h: 30, text: "Hello\nWorld ěš", size: 12, color: "#000000", bold: true, cover: true },
    ]);
    expect(out.length).toBeGreaterThan(pdf.length);
    const reloaded = await PDFDocument.load(out);
    expect(reloaded.getPageCount()).toBe(2);
  });
  it("embeds a PNG image annotation", async () => {
    const pdf = await makePdf(1);
    // 1x1 transparent PNG
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const out = await applyAnnotations(pdf, [{ id: "p", page: 0, type: "image", x: 10, y: 10, w: 40, h: 40, mime: "image/png", data: png }]);
    expect(out.length).toBeGreaterThan(pdf.length);
  });
  it("returns the original bytes when there is nothing to apply", async () => {
    const pdf = await makePdf(1);
    expect(await applyAnnotations(pdf, [])).toBe(pdf);
  });
});

describe("pdf search", () => {
  it("finds matches inside and across text items, case-insensitively", () => {
    const items = [{ str: "Hello wor" }, { str: "ld again, hello" }];
    const m = findMatches(items, "WORLD");
    expect(m).toHaveLength(1);
    expect(m[0]).toEqual([{ item: 0, start: 6, end: 9 }, { item: 1, start: 0, end: 2 }]);
    expect(findMatches(items, "hello")).toHaveLength(2);
    expect(findMatches(items, "  ")).toEqual([]);
  });
  it("computes a rect for part of an upright text item", () => {
    const viewTransform = [1, 0, 0, -1, 0, 300]; // scale-1 viewport, unrotated page height 300
    const item = { str: "abcd", transform: [10, 0, 0, 10, 50, 100], width: 40, height: 10 };
    const r = partRect(item, { item: 0, start: 1, end: 3 }, viewTransform);
    expect(r.x).toBeCloseTo(60);
    expect(r.w).toBeCloseTo(20);
    expect(r.y).toBeCloseTo(190);
    expect(r.h).toBeCloseTo(10);
  });
});
