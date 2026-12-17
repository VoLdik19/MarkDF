import { h, svgEl } from "../../core/dom";
import { CSS_UNITS, TextLayer, renderGate, type PdfPage, type PdfViewport } from "./pdf-engine";
import { renderAnnotation, renderSearchRects, renderSelection } from "./annotation-svg";
import type { Annotation, Rect } from "./model";

const MAX_CANVAS_PIXELS = 24_000_000;

export interface SearchHit {
  rect: Rect;
  active: boolean;
}

export interface PageLink {
  rect: Rect;
  url?: string;
  dest?: string | unknown[] | null;
}

/** One page: canvas + text layer + link layer + SVG annotation overlay. */
export class PageView {
  readonly element = h("div", { class: "pdf-page" });
  readonly svg = svgEl("svg", { class: "anno-layer" });
  private canvas = h("canvas", { class: "pdf-canvas" });
  private textDiv = h("div", { class: "textLayer" });
  private linkDiv = h("div", { class: "link-layer" });
  private annoGroup = svgEl("g", { class: "annos" });
  private searchGroup = svgEl("g", { class: "search-layer" });
  private selectionGroup = svgEl("g", { class: "sel-layer" });
  readonly draftGroup = svgEl("g", { class: "draft-layer" });
  readonly baseViewport: PdfViewport;
  private renderTask: { cancel(): void; promise: Promise<unknown> } | null = null;
  private rendered = false;
  private renderedScale = 0;
  private generation = 0;
  scale = 1;

  constructor(
    readonly index: number,
    private page: PdfPage,
    private onLink: (link: PageLink) => void,
  ) {
    this.baseViewport = page.getViewport({ scale: 1 });
    this.svg.setAttribute("viewBox", `0 0 ${this.width} ${this.height}`);
    this.svg.append(this.searchGroup, this.annoGroup, this.selectionGroup, this.draftGroup);
    this.element.dataset.page = String(index);
    this.element.append(this.canvas, this.textDiv, this.linkDiv, this.svg);
  }

  /** Page size in PDF points (after rotation). */
  get width(): number {
    return this.baseViewport.width;
  }
  get height(): number {
    return this.baseViewport.height;
  }

  get isRendered(): boolean {
    return this.rendered;
  }

  /** Sets the CSS scale (css px per point). Rendering happens separately. */
  setScale(scale: number): void {
    this.scale = scale;
    this.element.style.width = `${this.width * scale}px`;
    this.element.style.height = `${this.height * scale}px`;
    this.element.style.setProperty("--scale-factor", String(scale));
    this.element.style.setProperty("--total-scale-factor", String(scale));
    this.element.style.setProperty("--scale-round-x", "1px");
    this.element.style.setProperty("--scale-round-y", "1px");
  }

  async render(): Promise<void> {
    if (this.rendered && this.renderedScale === this.scale) return;
    const gen = ++this.generation;
    this.renderTask?.cancel();

    const viewport = this.page.getViewport({ scale: this.scale });
    let dpr = window.devicePixelRatio || 1;
    const pixels = viewport.width * viewport.height * dpr * dpr;
    if (pixels > MAX_CANVAS_PIXELS) dpr *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);

    // Draw into an offscreen canvas first so the visible one never flashes blank while re-rendering.
    const buffer = document.createElement("canvas");
    buffer.width = Math.max(1, Math.floor(viewport.width * dpr));
    buffer.height = Math.max(1, Math.floor(viewport.height * dpr));
    const ctx = buffer.getContext("2d", { alpha: false })!;
    let cancelled = false;
    try {
      await renderGate.run(async () => {
        if (gen !== this.generation) { cancelled = true; return; }
        const task = this.page.render({ canvasContext: ctx, canvas: buffer, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined, background: "#ffffff" });
        this.renderTask = task;
        await task.promise;
      });
    } catch (e) {
      if ((e as Error)?.name === "RenderingCancelledException") return;
      throw e;
    }
    if (cancelled) return;
    if (gen !== this.generation) return;

    this.canvas.width = buffer.width;
    this.canvas.height = buffer.height;
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.getContext("2d")!.drawImage(buffer, 0, 0);
    this.rendered = true;
    this.renderedScale = this.scale;

    await Promise.all([this.renderText(viewport, gen), this.renderLinks(gen)]);
  }

  private async renderText(viewport: PdfViewport, gen: number): Promise<void> {
    this.textDiv.replaceChildren();
    try {
      const layer = new TextLayer({ textContentSource: this.page.streamTextContent(), container: this.textDiv, viewport });
      await layer.render();
      if (gen !== this.generation) this.textDiv.replaceChildren();
    } catch {
      /* text layer is optional */
    }
  }

  private async renderLinks(gen: number): Promise<void> {
    this.linkDiv.replaceChildren();
    try {
      const annotations = await this.page.getAnnotations({ intent: "display" });
      if (gen !== this.generation) return;
      for (const an of annotations as Array<{ subtype: string; rect: number[]; url?: string; unsafeUrl?: string; dest?: string | unknown[] }>) {
        if (an.subtype !== "Link" || (!an.url && !an.dest)) continue;
        const [x1, y1] = this.baseViewport.convertToViewportPoint(an.rect[0]!, an.rect[1]!) as [number, number];
        const [x2, y2] = this.baseViewport.convertToViewportPoint(an.rect[2]!, an.rect[3]!) as [number, number];
        const rect: Rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
        const a = h("a", {
          class: "pdf-link",
          href: "#",
          title: an.url ?? "Go to destination",
          style: { left: `${(rect.x / this.width) * 100}%`, top: `${(rect.y / this.height) * 100}%`, width: `${(rect.w / this.width) * 100}%`, height: `${(rect.h / this.height) * 100}%` },
          onclick: (e: Event) => {
            e.preventDefault();
            this.onLink({ rect, url: an.url, dest: an.dest });
          },
        });
        this.linkDiv.appendChild(a);
      }
    } catch {
      /* links are optional */
    }
  }

  /** Frees the canvas bitmap and text layer for pages scrolled far away. */
  release(): void {
    this.generation++;
    this.renderTask?.cancel();
    this.canvas.width = 0;
    this.canvas.height = 0;
    this.textDiv.replaceChildren();
    this.linkDiv.replaceChildren();
    this.rendered = false;
    this.renderedScale = 0;
  }

  setAnnotations(list: readonly Annotation[], selected: Annotation | null, hidden?: string | null): void {
    this.annoGroup.replaceChildren(...list.filter((a) => a.id !== hidden).map(renderAnnotation));
    this.selectionGroup.replaceChildren(...(selected && selected.page === this.index ? [renderSelection(selected, this.scale)] : []));
  }

  setSearch(hits: SearchHit[]): void {
    this.searchGroup.replaceChildren(...(hits.length ? [renderSearchRects(hits)] : []));
  }

  clearDraft(): void {
    this.draftGroup.replaceChildren();
  }

  /** Converts a pointer event to view-space coordinates (PDF points). */
  pointFromEvent(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.element.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * this.width, ((e.clientY - r.top) / r.height) * this.height];
  }

  /** The PDF's own text run under a screen point (other layers sit on top of the text layer). */
  textSpanAt(clientX: number, clientY: number): HTMLElement | null {
    const hit = document.elementsFromPoint(clientX, clientY).find((n) => n instanceof HTMLElement && n.tagName === "SPAN" && this.textDiv.contains(n) && !!n.textContent?.trim());
    return (hit as HTMLElement | undefined) ?? null;
  }

  /** Best-effort look of an original text run: its real font size, whether it is bold, and its ink colour. */
  describeText(span: HTMLElement, fontFamily: string): { size: number; bold: boolean; color: string } {
    const px = parseFloat(getComputedStyle(span).fontSize) || 12;
    const size = Math.round((px / this.scale) * 10) / 10;
    const text = (span.textContent ?? "").replace(/\u00a0/g, " ");
    const box = span.getBoundingClientRect();
    // Bold: compare the real run width with our regular / bold widths.
    const ctx = document.createElement("canvas").getContext("2d")!;
    const target = box.width / this.scale;
    ctx.font = `400 ${size}px ${fontFamily}`;
    const regular = ctx.measureText(text).width;
    ctx.font = `700 ${size}px ${fontFamily}`;
    const bold = Math.abs(ctx.measureText(text).width - target) < Math.abs(regular - target);
    // Colour: darkest pixel of the run on the page canvas.
    let color = "#111111";
    try {
      const c = this.canvas, r = this.element.getBoundingClientRect();
      const sx = c.width / r.width, sy = c.height / r.height;
      const x = Math.max(0, Math.floor((box.left - r.left) * sx)), y = Math.max(0, Math.floor((box.top - r.top) * sy));
      const w = Math.max(1, Math.min(c.width - x, Math.floor(box.width * sx))), h = Math.max(1, Math.min(c.height - y, Math.floor(box.height * sy)));
      const d = c.getContext("2d")!.getImageData(x, y, w, h).data;
      let best = 999, bi = -1;
      for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; if (l < best) { best = l; bi = i; } }
      if (bi >= 0 && best < 200) color = "#" + [d[bi], d[bi + 1], d[bi + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
    } catch { /* keep default */ }
    return { size, bold, color };
  }

  /** Client rect -> view-space rect. */
  rectFromClient(c: { left: number; top: number; width: number; height: number }): Rect {
    const r = this.element.getBoundingClientRect();
    const sx = this.width / r.width;
    const sy = this.height / r.height;
    return { x: (c.left - r.left) * sx, y: (c.top - r.top) * sy, w: c.width * sx, h: c.height * sy };
  }

  get textLayerElement(): HTMLElement {
    return this.textDiv;
  }

  /** Raw pdf.js page (for search and thumbnails). */
  get pdfPage(): PdfPage {
    return this.page;
  }

  dispose(): void {
    this.generation++;
    this.renderTask?.cancel();
    this.element.remove();
  }
}

/** Zoom value to CSS scale. 1.0 zoom = 100%. */
export const zoomToScale = (zoom: number): number => zoom * CSS_UNITS;
export const scaleToZoom = (scale: number): number => scale / CSS_UNITS;
