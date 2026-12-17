import { bytesToDataUrl, mimeFor } from "../../core/mime";
import { escapeHtml } from "../../core/format";
import { isUrl, resolveRelative } from "../../core/path";
import type { FileService } from "../../services/types";
import exportCss from "../../styles/markdown-export.css?inline";

/** Replaces `data-local-src` images with embedded data URLs so the HTML is self-contained. */
export async function embedLocalImages(html: string, baseFile: string, files: FileService): Promise<string> {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const imgs = [...doc.querySelectorAll<HTMLImageElement>("img[data-local-src]")];
  await Promise.all(
    imgs.map(async (img) => {
      const rel = img.getAttribute("data-local-src")!;
      if (isUrl(rel)) return;
      try {
        const path = resolveRelative(baseFile, rel);
        img.setAttribute("src", bytesToDataUrl(await files.readBytes(path), mimeFor(path)));
      } catch {
        /* leave broken image as-is */
      }
      img.removeAttribute("data-local-src");
    }),
  );
  return doc.body.innerHTML;
}

export function buildStandaloneHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${exportCss}</style></head>
<body><article class="markdown-body">${bodyHtml}</article></body></html>`;
}

/** Prints an HTML document through a hidden iframe (the OS print dialog offers "Save as PDF"). */
export function printHtml(html: string): void {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.srcdoc = html;
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return frame.remove();
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}
