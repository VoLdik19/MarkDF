/** Structural PDF edits. Each function takes bytes and returns new bytes (pure, testable). */
import { PDFDocument, degrees } from "pdf-lib";
import { normalizeRotation } from "./pdf-writer";

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { ignoreEncryption: true });

function assertIndex(doc: PDFDocument, index: number): void {
  if (index < 0 || index >= doc.getPageCount()) throw new Error(`Page ${index + 1} does not exist`);
}

export async function pageCount(bytes: Uint8Array): Promise<number> {
  return (await load(bytes)).getPageCount();
}

export async function rotatePages(bytes: Uint8Array, indices: number[], delta: 90 | -90 | 180): Promise<Uint8Array> {
  const doc = await load(bytes);
  for (const i of indices) {
    assertIndex(doc, i);
    const page = doc.getPage(i);
    page.setRotation(degrees(normalizeRotation(page.getRotation().angle + delta)));
  }
  return doc.save();
}

export async function deletePage(bytes: Uint8Array, index: number): Promise<Uint8Array> {
  const doc = await load(bytes);
  assertIndex(doc, index);
  if (doc.getPageCount() === 1) throw new Error("A PDF must keep at least one page");
  doc.removePage(index);
  return doc.save();
}

/** Moves a page so it ends up at `toIndex` in the resulting document. */
export async function movePage(bytes: Uint8Array, from: number, toIndex: number): Promise<Uint8Array> {
  const doc = await load(bytes);
  assertIndex(doc, from);
  const to = Math.min(Math.max(toIndex, 0), doc.getPageCount() - 1);
  if (from === to) return bytes;
  const [copy] = await doc.copyPages(doc, [from]);
  doc.removePage(from);
  doc.insertPage(to, copy!);
  return doc.save();
}

/** Inserts a blank page after `index`, sized like that page. */
export async function insertBlankAfter(bytes: Uint8Array, index: number): Promise<Uint8Array> {
  const doc = await load(bytes);
  assertIndex(doc, index);
  const { width, height } = doc.getPage(index).getSize();
  doc.insertPage(index + 1, [width, height]);
  return doc.save();
}

/** Inserts all pages of `other` after page `index` (use -1 to insert at the start). */
export async function insertPdfAfter(bytes: Uint8Array, other: Uint8Array, index: number): Promise<Uint8Array> {
  const doc = await load(bytes);
  const src = await load(other);
  const copies = await doc.copyPages(src, src.getPageIndices());
  copies.forEach((p, i) => doc.insertPage(index + 1 + i, p));
  return doc.save();
}

export async function extractPages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
  const doc = await load(bytes);
  indices.forEach((i) => assertIndex(doc, i));
  const out = await PDFDocument.create();
  const copies = await out.copyPages(doc, indices);
  copies.forEach((p) => out.addPage(p));
  return out.save();
}
