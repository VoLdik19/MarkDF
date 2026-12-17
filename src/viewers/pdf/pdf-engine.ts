/** Thin wrapper around pdf.js: worker setup and password-aware document opening. */
import * as pdfjs from "pdfjs-dist";
import { Mutex } from "../../core/mutex";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDocument = pdfjs.PDFDocumentProxy;
export type PdfPage = pdfjs.PDFPageProxy;
export type PdfViewport = pdfjs.PageViewport;
export const { TextLayer, Util } = pdfjs;

/** CSS pixels per PDF point at "100%" zoom (matches other PDF readers). */
export const CSS_UNITS = 96 / 72;

export interface OpenedPdf {
  doc: PdfDocument;
  encrypted: boolean;
  /** Releases the worker-side resources of this document. */
  destroy(): Promise<void>;
}

export type PasswordPrompt = (wasWrong: boolean) => Promise<string | null>;

export async function openPdf(bytes: Uint8Array, askPassword: PasswordPrompt): Promise<OpenedPdf> {
  // pdf.js transfers the buffer to its worker, so always hand it a copy.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
  });
  let encrypted = false;
  task.onPassword = (update: (pw: string) => void, reason: number) => {
    encrypted = true;
    void askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((pw) => {
      if (pw === null) void task.destroy();
      else update(pw);
    });
  };
  try {
    return { doc: await task.promise, encrypted, destroy: () => task.destroy() };
  } catch (e) {
    if (encrypted) throw new Error("A password is required to open this PDF.");
    throw e;
  }
}

/** Resolves an outline / link destination to a 0-based page index (or null). */
export async function resolveDestination(doc: PdfDocument, dest: string | unknown[] | null): Promise<number | null> {
  if (!dest) return null;
  const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(explicit) || explicit.length === 0) return null;
  const target = explicit[0];
  if (typeof target === "number") return target;
  try {
    return await doc.getPageIndex(target as Parameters<PdfDocument["getPageIndex"]>[0]);
  } catch {
    return null;
  }
}

/** pdf.js renders of the same document must not overlap (concurrent renders of shared fonts can leave pages blank). */
export const renderGate = new Mutex();
