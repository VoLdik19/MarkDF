import { h, replaceChildren } from "../../core/dom";
import { setActive } from "../shared/toolbar";
import { icon } from "../../ui/icons";
import { renderGate, resolveDestination, type PdfDocument } from "./pdf-engine";

/** True when nothing at all was painted (not even the white page background). */
function isUntouched(c: HTMLCanvasElement): boolean {
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4 * 7) if (d[i] !== 0) return false;
  return true;
}

export interface PdfSidebarActions {
  goToPage(index: number): void;
  hide(): void;
  pageMenu(index: number, x: number, y: number): void;
}

interface OutlineNode {
  title: string;
  dest: string | unknown[] | null;
  items: OutlineNode[];
}

/** Left panel with page thumbnails and the document outline (bookmarks). */
export class PdfSidebar {
  readonly element = h("aside", { class: "pdf-sidebar" });
  private thumbs = h("div", { class: "thumb-list" });
  private outline = h("div", { class: "pdf-outline" });
  private pagesTab = h("button", { class: "side-tab" }, icon("page", 14), "Pages");
  private outlineTab = h("button", { class: "side-tab" }, icon("list", 14), "Outline");
  private doc: PdfDocument | null = null;
  private observer: IntersectionObserver | null = null;
  private current = 0;
  private generation = 0;

  constructor(private actions: PdfSidebarActions) {
    this.pagesTab.addEventListener("click", () => this.showTab("pages"));
    this.outlineTab.addEventListener("click", () => this.showTab("outline"));
    const hideBtn = h("button", { class: "tool-btn side-hide", title: "Hide panel (F4)", "aria-label": "Hide panel", onclick: () => actions.hide() }, icon("panel-left", 15));
    this.element.append(h("div", { class: "side-tabs" }, this.pagesTab, this.outlineTab, h("span", { class: "spacer" }), hideBtn), this.thumbs, this.outline);
    this.showTab("pages");
  }

  private showTab(tab: "pages" | "outline"): void {
    this.thumbs.hidden = tab !== "pages";
    this.outline.hidden = tab !== "outline";
    setActive(this.pagesTab, tab === "pages");
    setActive(this.outlineTab, tab === "outline");
  }

  async setDocument(doc: PdfDocument): Promise<void> {
    this.doc = doc;
    const gen = ++this.generation;
    this.observer?.disconnect();
    this.observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          this.observer?.unobserve(e.target);
          void this.renderThumb(e.target as HTMLElement, gen);
        }
      }
    }, { root: this.thumbs, rootMargin: "300px" });

    const cells: HTMLElement[] = [];
    for (let i = 0; i < doc.numPages; i++) {
      const cell = h(
        "button",
        {
          class: "thumb",
          dataset: { page: String(i) },
          title: `Page ${i + 1}`,
          onclick: () => this.actions.goToPage(i),
          oncontextmenu: (e: MouseEvent) => {
            e.preventDefault();
            this.actions.pageMenu(i, e.clientX, e.clientY);
          },
        },
        h("div", { class: "thumb-frame" }, h("canvas", { class: "thumb-canvas" })),
        h("span", { class: "thumb-label" }, String(i + 1)),
      );
      cells.push(cell);
    }
    replaceChildren(this.thumbs, ...cells);
    // Sizing needs page dimensions; read lazily but quickly from the first page for placeholders.
    const first = await doc.getPage(1);
    if (gen !== this.generation) return;
    const vp = first.getViewport({ scale: 1 });
    cells.forEach((c) => {
      (c.querySelector(".thumb-frame") as HTMLElement).style.aspectRatio = `${vp.width} / ${vp.height}`;
      this.observer!.observe(c);
    });
    this.setCurrent(this.current);
    void this.loadOutline(doc, gen);
  }

  /** Thumbnails render one at a time and retry, because the main view may cancel renders of the same page. */
  private queue: Promise<void> = Promise.resolve();
  private renderThumb(cell: HTMLElement, gen: number): Promise<void> {
    this.queue = this.queue.then(async () => {
      for (let attempt = 0; attempt < 4; attempt++) {
        if (gen !== this.generation) return;
        if (await this.drawThumb(cell, gen)) return;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    });
    return this.queue;
  }

  private async drawThumb(cell: HTMLElement, gen: number): Promise<boolean> {
    if (!this.doc || gen !== this.generation) return true;
    const index = Number(cell.dataset.page);
    try {
      const page = await this.doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const dpr = window.devicePixelRatio || 1;
      const scale = (116 * dpr) / base.width;
      const viewport = page.getViewport({ scale });
      const canvas = cell.querySelector("canvas") as HTMLCanvasElement;
      (cell.querySelector(".thumb-frame") as HTMLElement).style.aspectRatio = `${base.width} / ${base.height}`;
      // Render into a scratch canvas and copy the result, so nothing can clear the visible thumbnail mid-render.
      const buffer = document.createElement("canvas");
      buffer.width = Math.max(1, Math.floor(viewport.width));
      buffer.height = Math.max(1, Math.floor(viewport.height));
      await renderGate.run(() => (gen !== this.generation ? Promise.resolve() : page.render({ canvasContext: buffer.getContext("2d")!, canvas: buffer, viewport, background: "#ffffff" }).promise));
      if (isUntouched(buffer)) throw new Error("render produced nothing");
      if (gen !== this.generation) return true;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.getContext("2d")!.drawImage(buffer, 0, 0);
      if (isUntouched(canvas)) throw new Error("copy produced nothing");
      return true;
    } catch (e) {
      console.info("thumbnail render retry", index, String(e));
      return false;
    }
  }

  setCurrent(index: number): void {
    this.current = index;
    this.thumbs.querySelectorAll<HTMLElement>(".thumb").forEach((t) => t.classList.toggle("active", Number(t.dataset.page) === index));
    this.thumbs.querySelector(".thumb.active")?.scrollIntoView({ block: "nearest" });
  }

  private async loadOutline(doc: PdfDocument, gen: number): Promise<void> {
    const raw = (await doc.getOutline().catch(() => null)) as OutlineNode[] | null;
    if (gen !== this.generation) return;
    this.outlineTab.hidden = !raw || raw.length === 0;
    if (!raw || raw.length === 0) return replaceChildren(this.outline, h("div", { class: "side-empty" }, "This PDF has no outline."));
    const build = (nodes: OutlineNode[], depth: number): HTMLElement =>
      h("ul", { class: "outline-list" }, ...nodes.map((n) =>
        h("li", null,
          h("button", { class: "outline-item", style: { paddingLeft: `${10 + depth * 14}px` }, title: n.title, onclick: async () => {
            const page = await resolveDestination(doc, n.dest);
            if (page !== null) this.actions.goToPage(page);
          } }, n.title),
          n.items?.length ? build(n.items, depth + 1) : null)));
    replaceChildren(this.outline, build(raw, 0));
  }

  dispose(): void {
    this.generation++;
    this.observer?.disconnect();
  }
}
