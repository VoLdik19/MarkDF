import { h } from "../../core/dom";
import { DisposableBag } from "../../core/disposable";
import { basename, withExtension } from "../../core/path";
import { clamp, debounce } from "../../core/timing";
import type { Command } from "../../commands/registry";
import type { Tab } from "../../domain/tab";
import { icon } from "../../ui/icons";
import { showMenu, showMenuBelow, type MenuEntry } from "../../ui/context-menu";
import { setActive, spacer, toolButton, toolSeparator, toolbar } from "../shared/toolbar";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";
import fontRegularUrl from "dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url";
import fontBoldUrl from "dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url";
import { PdfEditSession } from "./edit-session";
import { drawSignature, pickImageFile } from "./image-pick";
import { FONT_FAMILY, TEXT_LINE_HEIGHT, translate, type Annotation, type TextAnnotation } from "./model";
import * as pageOps from "./page-ops";
import { PageView, scaleToZoom, zoomToScale, type PageLink, type SearchHit } from "./page-view";
import { openPdf, resolveDestination, type PdfDocument } from "./pdf-engine";
import { PdfSidebar } from "./pdf-sidebar";
import { PdfTextSearch, type SearchMatch } from "./pdf-search";
import { applyAnnotations, type FontSource } from "./pdf-writer";
import { InkTool, shapeTools } from "./tools/draw-tools";
import { SelectTool } from "./tools/select-tool";
import { HighlightTool, ImageTool, TextTool } from "./tools/text-highlight-image-tools";
import { DEFAULT_TOOL_OPTIONS, type Tool, type ToolContext, type ToolId, type ToolOptions } from "./tools/tool";

const PAGE_GAP = 14;
const PAGE_PADDING = 24;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 6;
const STROKE_COLORS = ["#e11d48", "#f97316", "#eab308", "#16a34a", "#0ea5e9", "#6366f1", "#111827", "#ffffff"];
const HIGHLIGHT_COLORS = ["#facc15", "#4ade80", "#22d3ee", "#f472b6", "#fb923c"];

const fontSource: FontSource = {
  regular: () => fetchBytes(fontRegularUrl),
  bold: () => fetchBytes(fontBoldUrl),
};

async function fetchBytes(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

type FitMode = "fit-width" | "fit-page" | "custom";

export class PdfViewer implements Viewer {
  readonly element = h("div", { class: "viewer pdf-viewer" });
  private path: string;
  private bag = new DisposableBag();
  private session!: PdfEditSession;
  private doc: PdfDocument | null = null;
  private closeDoc: (() => Promise<void>) | null = null;
  private loadedBytes: Uint8Array | null = null;
  private encrypted = false;
  private pages: PageView[] = [];
  private observer: IntersectionObserver | null = null;
  private fitMode: FitMode;
  private zoom = 1;
  private currentPage = 0;
  private selectedId: string | null = null;
  private tools = new Map<ToolId, Tool>();
  private tool!: Tool;
  private options: ToolOptions = { ...DEFAULT_TOOL_OPTIONS };
  private sidebar: PdfSidebar;
  private sidebarOpen = true;
  private search: PdfTextSearch | null = null;
  private matches: SearchMatch[] = [];
  private activeMatch = -1;
  private searchToken = 0;
  private reloadToken = 0;
  private editingText: { cleanup: () => void } | null = null;

  // DOM
  private scroll = h("div", { class: "pdf-scroll", tabIndex: 0 });
  private pagesEl = h("div", { class: "pdf-pages" });
  private toolsRow = h("div", { class: "pdf-tools" });
  private propsEl = h("div", { class: "pdf-props" });
  private pageInput = h("input", { class: "page-input", type: "text", value: "1", "aria-label": "Page number", onchange: () => this.onPageInput(), onkeydown: (e: KeyboardEvent) => e.stopPropagation() });
  private pageTotal = h("span", { class: "page-total" }, "/ 1");
  private zoomLabel = h("button", { class: "zoom-label", title: "Click to enter zoom", onclick: () => void this.promptZoom() }, "100%");
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private sidebarBtn!: HTMLButtonElement;
  private searchBtn!: HTMLButtonElement;
  private fitWidthBtn!: HTMLButtonElement;
  private fitPageBtn!: HTMLButtonElement;
  private toolButtons = new Map<ToolId, HTMLButtonElement>();
  private searchBar = h("div", { class: "pdf-search", hidden: true });
  private searchInput = h("input", { class: "input", type: "search", placeholder: "Find in document", "aria-label": "Find in document" });
  private searchCount = h("span", { class: "search-count" });
  private busy = h("div", { class: "busy", hidden: true }, h("div", { class: "spinner" }), h("span", null, "Working…"));

  private reRender = debounce(() => this.renderVisible(), 120);
  private runSearch = debounce(() => void this.doSearch(), 250);

  constructor(
    tab: Tab,
    private host: ViewerHost,
  ) {
    this.path = tab.path!;
    this.fitMode = host.settings.get().pdfDefaultZoom === "100" ? "custom" : (host.settings.get().pdfDefaultZoom as FitMode);
    this.sidebar = new PdfSidebar({
      goToPage: (i) => this.scrollToPage(i),
      hide: () => this.toggleSidebar(false),
      pageMenu: (i, x, y) => showMenu(this.pageMenuEntries(i), x, y),
    });
  }

  // ------------------------------------------------------------------ loading

  async load(): Promise<void> {
    const bytes = await this.host.services.files.readBytes(this.path);
    this.session = new PdfEditSession(bytes);
    const opened = await openPdf(bytes, (wasWrong) =>
      this.host.services.prompter.prompt({ title: "Password required", label: wasWrong ? "Wrong password, try again:" : `"${basename(this.path)}" is protected.`, type: "password", confirmLabel: "Open" }),
    );
    this.doc = opened.doc;
    this.closeDoc = opened.destroy;
    this.encrypted = opened.encrypted;
    this.loadedBytes = bytes;
    this.search = new PdfTextSearch(opened.doc);
    this.buildUi();
    await this.buildPages();
    this.layout(true);
    void this.sidebar.setDocument(opened.doc);
    this.bag.add(this.session.events.on("change", () => this.onSessionChange()));
    if (this.encrypted) this.host.services.notifier.toast("This PDF is password-protected: viewing only (editing is not supported).", "info");
  }

  private buildUi(): void {
    this.tools.clear();
    const list: Tool[] = [new SelectTool(), new HighlightTool(), new TextTool(), ...shapeTools(), new InkTool(), new ImageTool("image"), new ImageTool("signature")];
    list.forEach((t) => this.tools.set(t.id, t));
    this.tool = this.tools.get("select")!;

    this.sidebarBtn = toolButton({ icon: "panel-left", title: "Toggle sidebar (F4)", onClick: () => this.toggleSidebar() });
    this.undoBtn = toolButton({ icon: "undo", title: "Undo (Ctrl+Z)", onClick: () => this.session.undo() });
    this.redoBtn = toolButton({ icon: "redo", title: "Redo (Ctrl+Y)", onClick: () => this.session.redo() });
    this.searchBtn = toolButton({ icon: "search", title: "Find (Ctrl+F)", onClick: () => this.toggleSearch() });
    this.fitWidthBtn = toolButton({ icon: "fit-width", title: "Fit width", onClick: () => this.setFit("fit-width") });
    this.fitPageBtn = toolButton({ icon: "fit-page", title: "Fit page", onClick: () => this.setFit("fit-page") });
    const pagesBtn = toolButton({ icon: "file-plus", title: "Page tools", label: "Pages", onClick: () => showMenuBelow(pagesBtn, this.pageMenuEntries(this.currentPage)) });

    const nav = h(
      "div",
      { class: "page-nav" },
      toolButton({ icon: "chevron-up", title: "Previous page", onClick: () => this.scrollToPage(this.currentPage - 1) }),
      this.pageInput,
      this.pageTotal,
      toolButton({ icon: "chevron-down", title: "Next page", onClick: () => this.scrollToPage(this.currentPage + 1) }),
    );

    const top = toolbar(
      this.sidebarBtn,
      toolSeparator(),
      nav,
      toolSeparator(),
      toolButton({ icon: "zoom-out", title: "Zoom out (Ctrl+-)", onClick: () => this.zoomBy(1 / 1.2) }),
      this.zoomLabel,
      toolButton({ icon: "zoom-in", title: "Zoom in (Ctrl+=)", onClick: () => this.zoomBy(1.2) }),
      this.fitWidthBtn,
      this.fitPageBtn,
      toolSeparator(),
      this.searchBtn,
      spacer(),
      pagesBtn,
      toolSeparator(),
      this.undoBtn,
      this.redoBtn,
      toolButton({ icon: "save", title: "Save (Ctrl+S)", label: "Save", onClick: () => void this.runSave() }),
    );

    // Tool row
    for (const t of this.tools.values()) {
      const btn = toolButton({ icon: t.icon, title: t.shortcut ? `${t.label} (${t.shortcut})` : t.label, onClick: () => this.setTool(t.id) });
      this.toolButtons.set(t.id, btn);
    }
    const order: ToolId[] = ["select", "highlight", "text", "rect", "ellipse", "line", "arrow", "ink", "whiteout", "image", "signature"];
    this.toolsRow.append(
      h("span", { class: "tools-label" }, icon("pen", 14), "Edit"),
      ...order.flatMap((id, i) => (i === 3 || i === 7 ? [toolSeparator(), this.toolButtons.get(id)!] : [this.toolButtons.get(id)!])),
      toolSeparator(),
      this.propsEl,
    );
    if (this.encrypted) this.toolsRow.hidden = true;

    // Search bar
    this.searchInput.addEventListener("input", () => this.runSearch());
    this.searchInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") this.stepSearch(e.shiftKey ? -1 : 1);
      if (e.key === "Escape") this.toggleSearch(false);
    });
    this.searchBar.append(
      icon("search", 14),
      this.searchInput,
      this.searchCount,
      toolButton({ icon: "chevron-up", title: "Previous match (Shift+Enter)", onClick: () => this.stepSearch(-1) }),
      toolButton({ icon: "chevron-down", title: "Next match (Enter)", onClick: () => this.stepSearch(1) }),
      toolButton({ icon: "x", title: "Close (Esc)", onClick: () => this.toggleSearch(false) }),
    );

    this.scroll.appendChild(this.pagesEl);
    this.element.append(
      top,
      this.toolsRow,
      h("div", { class: "pdf-body" }, this.sidebar.element, h("div", { class: "pdf-main" }, this.searchBar, this.scroll, this.busy)),
    );

    this.scroll.addEventListener("scroll", () => this.onScroll(), { passive: true });
    this.scroll.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });
    const ro = new ResizeObserver(() => {
      if (this.fitMode !== "custom" && this.pages.length) this.layout(false);
    });
    ro.observe(this.scroll);
    this.bag.add(() => ro.disconnect());
    this.bag.add(this.host.settings.subscribe(() => undefined));

    this.setTool("select");
    this.updateToolbarState();
  }

  /** Creates PageViews for every page of the current document. */
  private async buildPages(): Promise<void> {
    const doc = this.doc!;
    this.observer?.disconnect();
    this.pages.forEach((p) => p.dispose());
    this.pages = [];
    const proxies = [];
    for (let i = 1; i <= doc.numPages; i += 100) {
      const batch = await Promise.all(Array.from({ length: Math.min(100, doc.numPages - i + 1) }, (_, k) => doc.getPage(i + k)));
      proxies.push(...batch);
    }
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const page = this.pages[Number((e.target as HTMLElement).dataset.page)];
          if (!page) continue;
          if (e.isIntersecting) void this.renderPage(page);
          else page.release();
        }
      },
      { root: this.scroll, rootMargin: "1400px 0px" },
    );
    this.pages = proxies.map((p, i) => new PageView(i, p, (link) => void this.onLink(link)));
    for (const page of this.pages) {
      this.attachPage(page);
      this.observer.observe(page.element);
    }
    this.pagesEl.replaceChildren(...this.pages.map((p) => p.element));
    this.pageTotal.textContent = `/ ${this.pages.length}`;
    this.refreshAnnotations();
  }

  private attachPage(page: PageView): void {
    page.element.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || this.encrypted) return;
      if (this.editingText) return;
      this.tool.pointerDown(this.toolContext, page, e);
    });
    // Double-click the PDF's own text in Select mode to edit it.
    page.element.addEventListener("dblclick", (e) => {
      if (this.encrypted || this.editingText || this.tool.id !== "select") return;
      if ((e.target as HTMLElement).closest("[data-aid]")) return;
      const span = page.textSpanAt(e.clientX, e.clientY);
      if (span) this.replaceOriginalText(page, span);
    });
  }

  private async renderPage(page: PageView): Promise<void> {
    try {
      page.setScale(page.scale || zoomToScale(this.zoom));
      await page.render();
    } catch (e) {
      console.error("page render failed", e);
    }
  }

  private renderVisible(): void {
    for (const p of this.pages) if (!p.isRendered) continue;
    // Re-render every page that is currently rendered or visible; others render when they scroll in.
    const box = this.scroll.getBoundingClientRect();
    for (const p of this.pages) {
      const r = p.element.getBoundingClientRect();
      if (r.bottom > box.top - 1400 && r.top < box.bottom + 1400) void this.renderPage(p);
    }
  }

  // ------------------------------------------------------------------ layout & zoom

  private layout(initial: boolean): void {
    if (this.pages.length === 0) return;
    const availW = Math.max(100, this.scroll.clientWidth - PAGE_PADDING * 2);
    const maxW = Math.max(...this.pages.map((p) => p.width));
    let scale: number;
    if (this.fitMode === "fit-width") scale = availW / maxW;
    else if (this.fitMode === "fit-page") {
      const page = this.pages[this.currentPage] ?? this.pages[0]!;
      scale = Math.min(availW / maxW, Math.max(100, this.scroll.clientHeight - PAGE_PADDING * 2) / page.height);
    } else scale = zoomToScale(this.zoom);
    this.applyScale(clamp(scale, zoomToScale(MIN_ZOOM), zoomToScale(MAX_ZOOM)), initial);
  }

  private applyScale(scale: number, initial = false): void {
    const ratio = this.scroll.scrollHeight > 0 && !initial ? (this.scroll.scrollTop + this.scroll.clientHeight / 2) / this.scroll.scrollHeight : 0;
    this.zoom = scaleToZoom(scale);
    this.pagesEl.style.gap = `${PAGE_GAP}px`;
    this.pagesEl.style.padding = `${PAGE_PADDING}px`;
    for (const p of this.pages) p.setScale(scale);
    this.refreshAnnotations(); // selection handles depend on scale
    if (!initial) this.scroll.scrollTop = ratio * this.scroll.scrollHeight - this.scroll.clientHeight / 2;
    this.zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;
    setActive(this.fitWidthBtn, this.fitMode === "fit-width");
    setActive(this.fitPageBtn, this.fitMode === "fit-page");
    this.reRender();
    this.updateStatus();
  }

  private zoomBy(factor: number): void {
    this.fitMode = "custom";
    this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.layout(false);
  }

  private setZoom(zoom: number): void {
    this.fitMode = "custom";
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this.layout(false);
  }

  private setFit(mode: FitMode): void {
    this.fitMode = mode;
    this.layout(false);
  }

  private async promptZoom(): Promise<void> {
    const v = await this.host.services.prompter.prompt({ title: "Zoom", label: "Zoom percentage (10 – 600):", value: String(Math.round(this.zoom * 100)) });
    const n = Number(v);
    if (v !== null && Number.isFinite(n) && n > 0) this.setZoom(n / 100);
  }

  // ------------------------------------------------------------------ navigation

  private onScroll(): void {
    if (this.pages.length === 0) return;
    const mid = this.scroll.getBoundingClientRect().top + this.scroll.clientHeight * 0.35;
    let best = this.currentPage;
    // Binary-ish scan: pages are laid out in order, so stop at the first page whose bottom passes the probe line.
    for (let i = 0; i < this.pages.length; i++) {
      if (this.pages[i]!.element.getBoundingClientRect().bottom >= mid) {
        best = i;
        break;
      }
    }
    if (best !== this.currentPage) {
      this.currentPage = best;
      this.pageInput.value = String(best + 1);
      this.sidebar.setCurrent(best);
      this.updateStatus();
    }
  }

  scrollToPage(index: number): void {
    const i = clamp(index, 0, this.pages.length - 1);
    const page = this.pages[i];
    if (!page) return;
    this.scroll.scrollTop += page.element.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top - PAGE_PADDING / 2;
    this.currentPage = i;
    this.pageInput.value = String(i + 1);
    this.sidebar.setCurrent(i);
    this.updateStatus();
  }

  private onPageInput(): void {
    const n = parseInt(this.pageInput.value, 10);
    if (Number.isFinite(n)) this.scrollToPage(n - 1);
    this.pageInput.value = String(this.currentPage + 1);
  }

  private toggleSidebar(force?: boolean): void {
    this.sidebarOpen = force ?? !this.sidebarOpen;
    this.sidebar.element.hidden = !this.sidebarOpen;
    setActive(this.sidebarBtn, this.sidebarOpen);
    if (this.fitMode !== "custom") requestAnimationFrame(() => this.layout(false));
  }

  private async onLink(link: PageLink): Promise<void> {
    if (link.url) {
      try {
        await this.host.services.shell.openExternal(link.url);
      } catch (e) {
        this.host.services.notifier.toast((e as Error).message, "error");
      }
      return;
    }
    const target = this.doc ? await resolveDestination(this.doc, link.dest ?? null) : null;
    if (target !== null) this.scrollToPage(target);
  }

  private updateStatus(): void {
    this.host.setStatus([
      { text: `Page ${this.currentPage + 1} of ${this.pages.length}` },
      { text: `${Math.round(this.zoom * 100)}%` },
      ...(this.session?.dirty ? [{ text: "Edited" }] : []),
    ]);
  }

  // ------------------------------------------------------------------ tools & properties

  private get toolContext(): ToolContext {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return {
      get session() { return self.session; },
      get options() { return self.options; },
      get selectedId() { return self.selectedId; },
      select: (id) => self.select(id),
      editText: (page, x, y, existing) => self.editText(page, x, y, existing),
      replaceOriginalText: (page, span) => self.replaceOriginalText(page, span),
      pickImage: () => pickImageFile(self.host.services).catch((e) => (self.host.services.notifier.toast(`Could not load image: ${(e as Error).message}`, "error"), null)),
      pickSignature: () => drawSignature(),
      setTool: (id) => self.setTool(id),
    };
  }

  private setTool(id: ToolId): void {
    this.finishTextEdit();
    this.tool.onDeactivate?.();
    this.tool = this.tools.get(id)!;
    this.toolButtons.forEach((btn, tid) => setActive(btn, tid === id));
    this.element.dataset.tool = id;
    this.pagesEl.dataset.capture = String(this.tool.capturesPointer);
    this.pagesEl.style.setProperty("--tool-cursor", this.tool.cursor);
    if (id !== "select") this.select(null);
    void this.tool.onActivate?.(this.toolContext);
    this.renderProps();
  }

  private select(id: string | null): void {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.refreshAnnotations();
    this.renderProps();
  }

  private get selected(): Annotation | undefined {
    return this.selectedId ? this.session.get(this.selectedId) : undefined;
  }

  private swatches(colors: string[], current: string, onPick: (c: string) => void): HTMLElement {
    return h("div", { class: "swatches small" }, ...colors.map((c) => h("button", { class: `swatch${c.toLowerCase() === current.toLowerCase() ? " selected" : ""}`, style: { background: c }, title: c, "aria-label": c, onclick: () => onPick(c) })));
  }

  /** Context controls for the active tool or the selected annotation. */
  private renderProps(): void {
    const sel = this.selected;
    const kind = sel?.type ?? this.tool.id;
    const apply = (patch: Partial<Annotation>, opt: Partial<ToolOptions>) => {
      Object.assign(this.options, opt);
      if (sel) this.session.update(sel.id, patch);
      else this.renderProps();
    };
    const parts: (HTMLElement | null)[] = [];
    const color = (sel && "color" in sel ? sel.color : sel && "stroke" in sel ? sel.stroke : null) ?? this.options.color;

    if (kind === "highlight") {
      const cur = sel?.type === "highlight" ? sel.color : this.options.highlightColor;
      parts.push(this.swatches(HIGHLIGHT_COLORS, cur, (c) => apply({ color: c } as Partial<Annotation>, { highlightColor: c })));
    } else if (["text", "rect", "ellipse", "line", "arrow", "ink"].includes(kind)) {
      const key = kind === "rect" || kind === "ellipse" ? "stroke" : "color";
      parts.push(this.swatches(STROKE_COLORS, color, (c) => apply({ [key]: c, ...(sel && "fill" in sel && sel.fill ? { fill: c } : {}) } as Partial<Annotation>, { color: c })));
    }
    if (["rect", "ellipse", "line", "arrow", "ink"].includes(kind)) {
      const width = sel && "width" in sel ? sel.width : this.options.width;
      parts.push(
        h("label", { class: "prop" }, "Width", h("select", { class: "select compact", onchange: (e: Event) => { const w = Number((e.target as HTMLSelectElement).value); apply({ width: w } as Partial<Annotation>, { width: w }); } },
          ...[1, 2, 3, 5, 8, 12].map((w) => h("option", { value: String(w), selected: w === width }, `${w} pt`)))),
      );
    }
    if (kind === "rect" || kind === "ellipse") {
      const filled = sel && "fill" in sel ? !!sel.fill : this.options.fill;
      parts.push(this.toggle("Filled", filled, (v) => apply({ fill: v ? color : null } as Partial<Annotation>, { fill: v })));
    }
    if (kind === "text") {
      const t = sel?.type === "text" ? sel : null;
      const size = t?.size ?? this.options.fontSize;
      parts.push(
        h("label", { class: "prop" }, "Size", h("select", { class: "select compact", onchange: (e: Event) => { const s = Number((e.target as HTMLSelectElement).value); this.applyTextPatch(t, { size: s }, { fontSize: s }); } },
          ...[8, 10, 12, 14, 16, 18, 24, 32, 48].map((s) => h("option", { value: String(s), selected: s === size }, `${s} pt`)))),
        this.toggle("Bold", t?.bold ?? this.options.bold, (v) => this.applyTextPatch(t, { bold: v }, { bold: v })),
        this.toggle("White background", t?.cover ?? this.options.cover, (v) => this.applyTextPatch(t, { cover: v }, { cover: v })),
      );
    }
    if (sel) {
      parts.push(
        toolSeparator(),
        toolButton({ icon: "copy", title: "Duplicate (Ctrl+D)", onClick: () => this.duplicateSelected() }),
        toolButton({ icon: "trash", title: "Delete (Del)", onClick: () => this.deleteSelected() }),
      );
    } else if (parts.length === 0) {
      parts.push(h("span", { class: "tool-note" }, this.hint()));
    }
    this.propsEl.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
  }

  private hint(): string {
    switch (this.tool.id) {
      case "select": return "Double-click any text in the PDF to edit it, or click an annotation to move it.";
      case "highlight": return "Select text to highlight it.";
      case "image": case "signature": return "Click on the page to place it.";
      case "whiteout": return "Drag to cover content with a white box.";
      case "text": return "Click empty space to add text, or click existing PDF text to replace it.";
      default: return "";
    }
  }

  private toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
    return h("label", { class: "prop check" }, h("input", { type: "checkbox", checked: value, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }), label);
  }

  private applyTextPatch(t: TextAnnotation | null, patch: Partial<TextAnnotation>, opt: Partial<ToolOptions>): void {
    Object.assign(this.options, opt);
    if (!t) return this.renderProps();
    const next = { ...t, ...patch };
    // Re-measure the box because size/bold change its dimensions.
    const lines = next.text.split("\n");
    const factor = (patch.size ?? t.size) / t.size;
    const boldFactor = patch.bold === undefined ? 1 : patch.bold ? 1.08 : 1 / 1.08;
    this.session.update(t.id, { ...patch, w: t.w * factor * boldFactor, h: lines.length * next.size * TEXT_LINE_HEIGHT } as Partial<Annotation>);
  }

  private deleteSelected(): void {
    if (!this.selectedId) return;
    const id = this.selectedId;
    this.selectedId = null;
    this.session.remove(id);
  }

  private duplicateSelected(): void {
    const a = this.selected;
    if (!a) return;
    const copy = { ...translate(a, 12, 12), id: this.session.newId() } as Annotation;
    this.session.add(copy);
    this.selectedId = copy.id;
    this.refreshAnnotations();
    this.renderProps();
  }

  // ------------------------------------------------------------------ text editing overlay

  private editText(page: PageView, x: number, y: number, existing?: TextAnnotation): void {
    this.finishTextEdit();
    const o = this.options;
    const size = existing?.size ?? o.fontSize;
    const color = existing?.color ?? o.color;
    const bold = existing?.bold ?? o.bold;
    const cover = existing?.cover ?? o.cover;
    const scale = page.scale;

    const input = h("div", { class: "pdf-text-input", contentEditable: "plaintext-only", spellcheck: false, role: "textbox", "aria-label": "Annotation text" });
    input.style.cssText = `left:${x * scale}px;top:${y * scale}px;font-size:${size * scale}px;color:${color};font-weight:${bold ? 700 : 400};font-family:${FONT_FAMILY};line-height:${TEXT_LINE_HEIGHT};${cover ? "background:#fff;" : ""}`;
    input.textContent = existing?.text ?? "";
    page.element.appendChild(input);
    if (existing) page.setAnnotations(this.session.forPage(page.index), null, existing.id);

    let done = false;
    const commit = (save: boolean) => {
      if (done) return;
      done = true;
      this.editingText = null;
      const text = (input.innerText ?? "").replace(/ /g, " ").replace(/\n+$/, "");
      const w = Math.max(8, input.scrollWidth / scale);
      input.remove();
      if (save && existing) {
        if (!text.trim()) this.session.remove(existing.id);
        else if (text !== existing.text) this.session.update(existing.id, { text, w, h: text.split("\n").length * size * TEXT_LINE_HEIGHT } as Partial<Annotation>);
      } else if (save && text.trim()) {
        const id = this.session.newId();
        this.session.add({ id, page: page.index, type: "text", x, y, w, h: text.split("\n").length * size * TEXT_LINE_HEIGHT, text, size, color, bold, cover });
        this.selectedId = id;
        this.setToolQuiet("select");
      }
      this.refreshAnnotations();
      this.renderProps();
    };
    input.addEventListener("blur", () => commit(true));
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); commit(false); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(true); }
    });
    this.editingText = { cleanup: () => commit(true) };
    // Focus after the pointer event that created the box has finished, or it would blur immediately.
    setTimeout(() => {
      input.focus();
      const range = document.createRange();
      range.selectNodeContents(input);
      range.collapse(false);
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(range);
    }, 0);
  }

  /** Covers an original text run with a white box and opens an editable text annotation with the same words. */
  private replaceOriginalText(page: PageView, span: HTMLElement): void {
    const text = (span.textContent ?? "").replace(/ /g, " ");
    const r = page.rectFromClient(span.getBoundingClientRect());
    const pad = 1.5;
    const look = page.describeText(span, FONT_FAMILY);
    const size = Math.max(4, look.size);
    const cover: Annotation = { id: this.session.newId(), page: page.index, type: "whiteout", x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, stroke: "#ffffff", fill: "#ffffff", width: 0 };
    const id = this.session.newId();
    const note: TextAnnotation = { id, page: page.index, type: "text", x: r.x, y: r.y + (r.h - size * TEXT_LINE_HEIGHT) / 2, w: r.w, h: size * TEXT_LINE_HEIGHT, text, size, color: look.color, bold: look.bold, cover: false };
    window.getSelection()?.removeAllRanges();
    this.session.addMany([cover, note]);
    this.selectedId = id;
    this.refreshAnnotations();
    this.editText(page, note.x, note.y, note);
  }

  private finishTextEdit(): void {
    this.editingText?.cleanup();
  }

  /** Switches tool without clearing the selection (used after creating text). */
  private setToolQuiet(id: ToolId): void {
    this.tool.onDeactivate?.();
    this.tool = this.tools.get(id)!;
    this.toolButtons.forEach((btn, tid) => setActive(btn, tid === id));
    this.element.dataset.tool = id;
    this.pagesEl.dataset.capture = String(this.tool.capturesPointer);
    this.pagesEl.style.setProperty("--tool-cursor", this.tool.cursor);
  }

  // ------------------------------------------------------------------ session sync

  private refreshAnnotations(): void {
    const sel = this.selected ?? null;
    if (this.selectedId && !sel) this.selectedId = null;
    for (const p of this.pages) p.setAnnotations(this.session.forPage(p.index), sel);
  }

  private onSessionChange(): void {
    this.host.setDirty(this.session.dirty);
    this.updateToolbarState();
    this.updateStatus();
    if (this.session.bytes !== this.loadedBytes) {
      void this.reloadDocument();
      return;
    }
    this.refreshAnnotations();
    this.renderProps();
  }

  private updateToolbarState(): void {
    if (!this.undoBtn) return;
    this.undoBtn.disabled = !this.session.canUndo;
    this.redoBtn.disabled = !this.session.canRedo;
  }

  /** Re-opens the document after the file bytes changed (page operations, undo of them, saving). */
  private async reloadDocument(): Promise<void> {
    const token = ++this.reloadToken;
    const bytes = this.session.bytes;
    const keepPage = this.currentPage;
    try {
      const opened = await openPdf(bytes, async () => null);
      if (token !== this.reloadToken) return void opened.destroy();
      const oldClose = this.closeDoc;
      this.doc = opened.doc;
      this.closeDoc = opened.destroy;
      this.loadedBytes = bytes;
      this.search = new PdfTextSearch(opened.doc);
      this.matches = [];
      this.currentPage = Math.min(keepPage, opened.doc.numPages - 1);
      await this.buildPages();
      this.layout(true);
      this.scrollToPage(this.currentPage);
      void this.sidebar.setDocument(opened.doc);
      void oldClose?.();
    } catch (e) {
      this.host.services.notifier.toast(`Could not refresh the document: ${(e as Error).message}`, "error");
    }
  }

  // ------------------------------------------------------------------ page operations

  private pageMenuEntries(i: number): MenuEntry[] {
    const n = this.pages.length;
    const ro = this.encrypted;
    return [
      { label: `Rotate page ${i + 1} right`, icon: "rotate-cw", disabled: ro, run: () => void this.pageOp("Rotate", (b) => pageOps.rotatePages(b, [i], 90)) },
      { label: `Rotate page ${i + 1} left`, icon: "rotate-ccw", disabled: ro, run: () => void this.pageOp("Rotate", (b) => pageOps.rotatePages(b, [i], -90)) },
      { label: "Rotate all pages right", icon: "rotate-cw", disabled: ro, run: () => void this.pageOp("Rotate", (b) => pageOps.rotatePages(b, Array.from({ length: n }, (_, k) => k), 90)) },
      "separator",
      { label: "Move page up", icon: "arrow-up", disabled: ro || i === 0, run: () => void this.pageOp("Move", (b) => pageOps.movePage(b, i, i - 1), i - 1) },
      { label: "Move page down", icon: "arrow-down", disabled: ro || i >= n - 1, run: () => void this.pageOp("Move", (b) => pageOps.movePage(b, i, i + 1), i + 1) },
      { label: "Insert blank page after", icon: "file-plus", disabled: ro, run: () => void this.pageOp("Insert", (b) => pageOps.insertBlankAfter(b, i), i + 1) },
      { label: "Insert pages from another PDF…", icon: "merge", disabled: ro, run: () => void this.insertFromPdf(i) },
      "separator",
      { label: `Extract page ${i + 1} to new PDF…`, icon: "scissors", run: () => void this.extractPage(i) },
      { label: `Delete page ${i + 1}`, icon: "trash", danger: true, disabled: ro || n <= 1, run: () => void this.pageOp("Delete", (b) => pageOps.deletePage(b, i), Math.max(0, i - 1)) },
    ];
  }

  private async withBusy<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy.hidden = false;
    try {
      return await fn();
    } catch (e) {
      this.host.services.notifier.toast((e as Error).message, "error");
      return undefined;
    } finally {
      this.busy.hidden = true;
    }
  }

  /** Bytes with all pending annotations burned in. */
  private async flattened(): Promise<Uint8Array> {
    return applyAnnotations(this.session.bytes, this.session.annotations, fontSource);
  }

  private async pageOp(_label: string, op: (bytes: Uint8Array) => Promise<Uint8Array>, goTo?: number): Promise<void> {
    await this.withBusy(async () => {
      this.finishTextEdit();
      const base = this.session.annotations.length ? await this.flattened() : this.session.bytes;
      const out = await op(base);
      this.selectedId = null;
      this.session.replaceBytes(out);
      if (goTo !== undefined) this.currentPage = goTo;
    });
  }

  private async insertFromPdf(after: number): Promise<void> {
    const [picked] = await this.host.services.dialogs.pickFiles([{ name: "PDF", extensions: ["pdf"] }]);
    if (!picked) return;
    await this.withBusy(async () => {
      const other = await this.host.services.files.readBytes(picked);
      const base = this.session.annotations.length ? await this.flattened() : this.session.bytes;
      const out = await pageOps.insertPdfAfter(base, other, after);
      this.session.replaceBytes(out);
      this.currentPage = after + 1;
      this.host.services.notifier.toast("Pages inserted", "success");
    });
  }

  private async extractPage(i: number): Promise<void> {
    const target = await this.host.services.dialogs.pickSavePath(withExtension(this.path, "pdf").replace(/\.pdf$/i, `-page-${i + 1}.pdf`), [{ name: "PDF", extensions: ["pdf"] }]);
    if (!target) return;
    await this.withBusy(async () => {
      const base = this.session.annotations.length ? await this.flattened() : this.session.bytes;
      await this.host.services.files.writeBytes(target, await pageOps.extractPages(base, [i]));
      this.host.services.notifier.toast(`Saved ${basename(target)}`, "success");
    });
  }

  // ------------------------------------------------------------------ search

  private toggleSearch(force?: boolean): void {
    const show = force ?? this.searchBar.hidden;
    this.searchBar.hidden = !show;
    setActive(this.searchBtn, show);
    if (show) {
      this.searchInput.focus();
      this.searchInput.select();
    } else {
      this.clearSearch();
      this.scroll.focus();
    }
  }

  private clearSearch(): void {
    this.searchToken++;
    this.matches = [];
    this.activeMatch = -1;
    this.searchCount.textContent = "";
    this.pages.forEach((p) => p.setSearch([]));
  }

  private async doSearch(): Promise<void> {
    const query = this.searchInput.value;
    const token = ++this.searchToken;
    if (!query.trim() || !this.search) return this.clearSearch();
    this.searchCount.textContent = "Searching…";
    const results = await this.search.search(query, () => token !== this.searchToken, (done, total) => {
      if (token === this.searchToken && total > 20) this.searchCount.textContent = `Searching… ${Math.round((done / total) * 100)}%`;
    });
    if (token !== this.searchToken) return;
    this.matches = results;
    this.activeMatch = results.length ? 0 : -1;
    this.paintSearch(true);
  }

  private stepSearch(dir: 1 | -1): void {
    if (this.matches.length === 0) return;
    this.activeMatch = (this.activeMatch + dir + this.matches.length) % this.matches.length;
    this.paintSearch(true);
  }

  private paintSearch(scrollTo: boolean): void {
    this.searchCount.textContent = this.matches.length ? `${this.activeMatch + 1} of ${this.matches.length}` : this.searchInput.value.trim() ? "No results" : "";
    const byPage = new Map<number, SearchHit[]>();
    this.matches.forEach((m, mi) => {
      const list = byPage.get(m.page) ?? [];
      m.rects.forEach((rect) => list.push({ rect, active: mi === this.activeMatch }));
      byPage.set(m.page, list);
    });
    this.pages.forEach((p) => p.setSearch(byPage.get(p.index) ?? []));
    const active = this.matches[this.activeMatch];
    if (scrollTo && active) {
      const page = this.pages[active.page]!;
      const r = active.rects[0]!;
      const top = page.element.offsetTop + r.y * page.scale;
      this.scroll.scrollTop = top - this.scroll.clientHeight / 3;
    }
  }

  // ------------------------------------------------------------------ keyboard helpers

  private nudge(dx: number, dy: number): void {
    const a = this.selected;
    if (!a) return;
    this.session.update(a.id, translate(a, dx, dy) as Partial<Annotation>);
  }

  // ------------------------------------------------------------------ Viewer contract

  isDirty(): boolean {
    return !!this.session && this.session.dirty;
  }

  private async runSave(): Promise<void> {
    try {
      if (await this.save()) this.host.services.notifier.toast("Saved", "success");
    } catch (e) {
      this.host.services.notifier.toast(`Save failed: ${(e as Error).message}`, "error");
    }
  }

  async save(): Promise<boolean> {
    if (!this.session.dirty) return true;
    if (this.encrypted) throw new Error("Saving password-protected PDFs is not supported.");
    this.finishTextEdit();
    if (!(await this.host.confirmWrite(this.path))) return false;
    const out = await this.withBusy(async () => {
      const bytes = this.session.annotations.length ? await this.flattened() : this.session.bytes;
      await this.host.services.files.writeBytes(this.path, bytes);
      return bytes;
    });
    if (!out) return false;
    this.selectedId = null;
    this.session.markSaved(out);
    await this.host.saved(this.path);
    return true;
  }

  async saveAs(): Promise<boolean> {
    if (this.encrypted) throw new Error("Saving password-protected PDFs is not supported.");
    const target = await this.host.services.dialogs.pickSavePath(this.path, [{ name: "PDF", extensions: ["pdf"] }]);
    if (!target) return false;
    this.finishTextEdit();
    const out = await this.withBusy(async () => {
      const bytes = this.session.annotations.length ? await this.flattened() : this.session.bytes;
      await this.host.services.files.writeBytes(target, bytes);
      return bytes;
    });
    if (!out) return false;
    this.path = target;
    this.selectedId = null;
    this.session.markSaved(out);
    await this.host.saved(target);
    this.host.renamed(target);
    return true;
  }

  async reload(): Promise<void> {
    const bytes = await this.host.services.files.readBytes(this.path);
    this.selectedId = null;
    this.session.markSaved(bytes);
    await this.host.syncMtime(this.path);
  }

  onShow(): void {
    this.updateStatus();
    if (this.fitMode !== "custom") requestAnimationFrame(() => this.layout(false));
    this.renderVisible();
  }

  focus(): void {
    this.scroll.focus({ preventScroll: true });
  }

  commands(): Command[] {
    const cat = "PDF";
    const noEdit = () => !this.encrypted;
    const cmds: Command[] = [
      { id: "pdf.undo", title: "PDF: undo", category: cat, keybinding: "Ctrl+Z", inEditable: false, run: () => this.session.undo() },
      { id: "pdf.redo", title: "PDF: redo", category: cat, keybinding: "Ctrl+Y", inEditable: false, run: () => this.session.redo() },
      { id: "pdf.redo2", title: "PDF: redo", category: cat, keybinding: "Ctrl+Shift+Z", inEditable: false, hidden: true, run: () => this.session.redo() },
      { id: "pdf.find", title: "PDF: find in document", category: cat, keybinding: "Ctrl+F", run: () => this.toggleSearch(true) },
      { id: "pdf.findNext", title: "PDF: next match", category: cat, keybinding: "F3", hidden: true, run: () => this.stepSearch(1) },
      { id: "pdf.zoomIn", title: "PDF: zoom in", category: cat, keybinding: "Ctrl+=", run: () => this.zoomBy(1.2) },
      { id: "pdf.zoomIn2", title: "PDF: zoom in", category: cat, keybinding: "Ctrl+Shift+=", hidden: true, run: () => this.zoomBy(1.2) },
      { id: "pdf.zoomOut", title: "PDF: zoom out", category: cat, keybinding: "Ctrl+-", run: () => this.zoomBy(1 / 1.2) },
      { id: "pdf.zoomReset", title: "PDF: actual size (100%)", category: cat, keybinding: "Ctrl+0", run: () => this.setZoom(1) },
      { id: "pdf.fitWidth", title: "PDF: fit width", category: cat, run: () => this.setFit("fit-width") },
      { id: "pdf.fitPage", title: "PDF: fit page", category: cat, run: () => this.setFit("fit-page") },
      { id: "pdf.sidebar", title: "PDF: toggle thumbnails sidebar", category: cat, keybinding: "F4", run: () => this.toggleSidebar() },
      { id: "pdf.goto", title: "PDF: go to page…", category: cat, keybinding: "Ctrl+G", run: async () => {
        const v = await this.host.services.prompter.prompt({ title: "Go to page", label: `Page number (1 – ${this.pages.length}):`, value: String(this.currentPage + 1) });
        const n = Number(v);
        if (v !== null && Number.isFinite(n)) this.scrollToPage(n - 1);
      } },
      { id: "pdf.firstPage", title: "PDF: first page", category: cat, keybinding: "Ctrl+Home", run: () => this.scrollToPage(0) },
      { id: "pdf.lastPage", title: "PDF: last page", category: cat, keybinding: "Ctrl+End", run: () => this.scrollToPage(this.pages.length - 1) },
      { id: "pdf.saveCopy", title: "PDF: extract current page…", category: cat, run: () => this.extractPage(this.currentPage) },
    ];
    const edit: Command[] = [
      { id: "pdf.delete", title: "PDF: delete selected annotation", category: cat, keybinding: "Delete", inEditable: false, enabled: () => !!this.selectedId, run: () => this.deleteSelected() },
      { id: "pdf.delete2", title: "PDF: delete selected annotation", category: cat, keybinding: "Backspace", inEditable: false, hidden: true, enabled: () => !!this.selectedId, run: () => this.deleteSelected() },
      { id: "pdf.deselect", title: "PDF: deselect", category: cat, keybinding: "Escape", inEditable: false, hidden: true, enabled: () => !!this.selectedId || this.tool.id !== "select", run: () => (this.selectedId ? this.select(null) : this.setTool("select")) },
      { id: "pdf.duplicate", title: "PDF: duplicate selected annotation", category: cat, keybinding: "Ctrl+D", enabled: () => !!this.selectedId, run: () => this.duplicateSelected() },
      { id: "pdf.nudgeL", title: "Nudge left", category: cat, keybinding: "ArrowLeft", inEditable: false, hidden: true, enabled: () => !!this.selectedId, run: () => this.nudge(-1, 0) },
      { id: "pdf.nudgeR", title: "Nudge right", category: cat, keybinding: "ArrowRight", inEditable: false, hidden: true, enabled: () => !!this.selectedId, run: () => this.nudge(1, 0) },
      { id: "pdf.nudgeU", title: "Nudge up", category: cat, keybinding: "ArrowUp", inEditable: false, hidden: true, enabled: () => !!this.selectedId, run: () => this.nudge(0, -1) },
      { id: "pdf.nudgeD", title: "Nudge down", category: cat, keybinding: "ArrowDown", inEditable: false, hidden: true, enabled: () => !!this.selectedId, run: () => this.nudge(0, 1) },
      { id: "pdf.rotate", title: "PDF: rotate current page right", category: cat, run: () => this.pageOp("Rotate", (b) => pageOps.rotatePages(b, [this.currentPage], 90)) },
      { id: "pdf.deletePage", title: "PDF: delete current page", category: cat, run: () => this.pageOp("Delete", (b) => pageOps.deletePage(b, this.currentPage), Math.max(0, this.currentPage - 1)) },
      { id: "pdf.insertBlank", title: "PDF: insert blank page after current", category: cat, run: () => this.pageOp("Insert", (b) => pageOps.insertBlankAfter(b, this.currentPage), this.currentPage + 1) },
      { id: "pdf.insertPdf", title: "PDF: insert pages from another PDF…", category: cat, run: () => this.insertFromPdf(this.currentPage) },
    ];
    for (const t of this.tools.values()) {
      edit.push({ id: `pdf.tool.${t.id}`, title: `PDF tool: ${t.label}`, category: cat, keybinding: t.shortcut, inEditable: false, hidden: !t.shortcut, run: () => this.setTool(t.id) });
    }
    return noEdit() ? [...cmds, ...edit] : cmds;
  }

  dispose(): void {
    this.reRender.cancel();
    this.runSearch.cancel();
    this.finishTextEdit();
    this.observer?.disconnect();
    this.sidebar.dispose();
    this.pages.forEach((p) => p.dispose());
    void this.closeDoc?.();
    this.bag.dispose();
  }
}

export const pdfViewerFactory: ViewerFactory = {
  kinds: ["pdf"],
  create: (tab, host) => new PdfViewer(tab, host),
};
