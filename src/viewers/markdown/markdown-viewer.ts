import { keymap, EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { Prec } from "@codemirror/state";
import { h } from "../../core/dom";
import { DisposableBag } from "../../core/disposable";
import { countWords, readingMinutes } from "../../core/format";
import { debounce } from "../../core/timing";
import { isUrl, relativePath, resolveRelative, withExtension } from "../../core/path";
import type { Command } from "../../commands/registry";
import type { Tab } from "../../domain/tab";
import { showMenuBelow } from "../../ui/context-menu";
import { createEditor, type EditorHandle } from "../code/editor";
import { TextFileSession } from "../shared/text-file-session";
import { segmented, setActive, spacer, toolButton, toolSeparator, toolbar } from "../shared/toolbar";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";
import * as actions from "./edit-actions";
import { buildStandaloneHtml, embedLocalImages, printHtml } from "./export";
import { LocalImageLoader } from "./local-images";
import { OutlinePanel } from "./outline-panel";
import { renderMarkdown, toggleTaskInSource, type Heading } from "./renderer";

type Mode = "preview" | "split" | "source";
const MODES: Mode[] = ["preview", "split", "source"];

export class MarkdownViewer implements Viewer {
  readonly element = h("div", { class: "viewer md-viewer" });
  private session: TextFileSession;
  private editor?: EditorHandle;
  private bag = new DisposableBag();
  private mode: Mode;
  private editorPane = h("div", { class: "md-pane md-editor-pane" });
  private previewScroll = h("div", { class: "md-pane md-preview-pane" });
  private preview = h("article", { class: "markdown-body md-preview" });
  private outline = new OutlinePanel((hd) => this.goToHeading(hd));
  private images: LocalImageLoader;
  private modeControl?: ReturnType<typeof segmented<Mode>>;
  private outlineBtn?: HTMLButtonElement;
  private pos = { line: 1, col: 1 };
  private dirty = false;
  private syncLock = false;
  private renderSoon = debounce(() => this.renderPreview(), 120);
  private autosave = debounce(() => {
    if (this.host.settings.get().autoSave && this.isDirty()) void this.autoSave();
  }, 1500);

  constructor(
    tab: Tab,
    private host: ViewerHost,
  ) {
    this.session = new TextFileSession(tab.path!, host);
    this.mode = host.settings.get().markdownDefaultMode;
    this.images = new LocalImageLoader(host.services.files, () => this.session.path);
  }

  async load(): Promise<void> {
    const text = await this.session.load();
    this.buildUi(text);
    this.renderPreview();
  }

  // ---------------------------------------------------------------- UI

  private buildUi(text: string): void {
    this.modeControl = segmented<Mode>(
      [
        { value: "preview", title: "Preview", icon: "eye", label: "Preview" },
        { value: "split", title: "Split view", icon: "columns", label: "Split" },
        { value: "source", title: "Markdown code", icon: "code", label: "Code" },
      ],
      this.mode,
      (m) => this.setMode(m),
    );
    this.outlineBtn = toolButton({ icon: "list", title: "Toggle outline", onClick: () => this.toggleOutline() });

    const fmt = (icon: string, title: string, run: () => void) => toolButton({ icon, title, onClick: run });
    const format = h(
      "div",
      { class: "md-format" },
      fmt("bold", "Bold (Ctrl+B)", () => this.wrap("**")),
      fmt("italic", "Italic (Ctrl+I)", () => this.wrap("*")),
      fmt("strike", "Strikethrough", () => this.wrap("~~")),
      toolSeparator(),
      fmt("heading", "Heading (click again to change level)", () => this.cycleHeading()),
      fmt("quote", "Quote", () => this.linePrefix(/^>\s?/, () => "> ")),
      fmt("list-ul", "Bulleted list", () => this.linePrefix(/^[-*+]\s(?!\[)/, () => "- ")),
      fmt("list-ol", "Numbered list", () => this.linePrefix(/^\d+\.\s/, (i) => `${i + 1}. `)),
      fmt("check-square", "Task list", () => this.linePrefix(/^[-*+]\s\[[ xX]\]\s/, () => "- [ ] ")),
      toolSeparator(),
      fmt("code-inline", "Inline code", () => this.wrap("`")),
      fmt("code-block", "Code block", () => this.apply((d, f, t) => actions.codeFence(d, f, t))),
      fmt("link", "Link (Ctrl+K)", () => this.apply(actions.insertLink)),
      fmt("image-plus", "Insert image", () => void this.insertImage()),
      fmt("table", "Table", () => this.apply((d, f, t) => actions.insertBlock(d, f, t, actions.TABLE_TEMPLATE, 2, 8))),
      fmt("hr", "Horizontal rule", () => this.apply((d, f, t) => actions.insertBlock(d, f, t, "---"))),
    );

    const exportBtn = toolButton({
      icon: "download",
      title: "Export",
      label: "Export",
      onClick: () =>
        showMenuBelow(exportBtn, [
          { label: "Export as HTML…", icon: "globe", run: () => void this.exportHtml() },
          { label: "Print / Save as PDF…", icon: "printer", run: () => void this.print() },
          "separator",
          { label: "Copy rendered HTML", icon: "copy", run: () => void this.copyHtml() },
        ]),
    });

    this.element.append(
      toolbar(
        this.modeControl.element,
        toolSeparator(),
        format,
        spacer(),
        this.outlineBtn,
        exportBtn,
        toolButton({ icon: "save", title: "Save (Ctrl+S)", label: "Save", onClick: () => void this.save() }),
      ),
      h("div", { class: "md-body" }, this.outline.element, h("div", { class: "md-panes" }, this.editorPane, this.previewScroll)),
    );
    this.previewScroll.appendChild(this.preview);
    this.outline.element.hidden = true;

    const mdKeys = Prec.highest(
      keymap.of([
        { key: "Mod-b", run: () => (this.wrap("**"), true) },
        { key: "Mod-i", run: () => (this.wrap("*"), true) },
        { key: "Mod-k", run: () => (this.apply(actions.insertLink), true) },
      ]),
    );
    this.editor = createEditor({
      parent: this.editorPane,
      doc: text,
      filename: this.session.name,
      settings: this.host.settings.get(),
      markdownMode: true,
      extensions: [mdKeys],
      onChange: () => this.changed(),
      onSelection: (line, col) => {
        this.pos = { line, col };
        this.updateStatus();
      },
    });
    this.bag.add(() => this.editor?.destroy());
    this.bag.add(this.host.settings.subscribe((s) => this.editor?.applySettings(s)));

    this.applyMode();
    this.wireEvents();
    this.updateStatus();
  }

  private wireEvents(): void {
    // Link + checkbox handling in the preview.
    this.preview.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a) return;
      e.preventDefault();
      void this.handleLink(a.getAttribute("href") ?? "");
    });
    this.preview.addEventListener("change", (e) => {
      const el = e.target as HTMLInputElement;
      if (!el.classList.contains("task-checkbox") || !this.editor) return;
      const next = toggleTaskInSource(this.editor.getText(), Number(el.dataset.task));
      if (next !== null) this.editor.view.dispatch({ changes: { from: 0, to: this.editor.view.state.doc.length, insert: next } });
    });

    // Proportional scroll sync in split mode.
    const sync = (from: HTMLElement, to: HTMLElement) => {
      if (this.syncLock || this.mode !== "split") return;
      const max = from.scrollHeight - from.clientHeight;
      if (max <= 0) return;
      this.syncLock = true;
      to.scrollTop = (from.scrollTop / max) * (to.scrollHeight - to.clientHeight);
      requestAnimationFrame(() => (this.syncLock = false));
    };
    const cmScroller = this.editor!.view.scrollDOM;
    cmScroller.addEventListener("scroll", () => sync(cmScroller, this.previewScroll));
    this.previewScroll.addEventListener("scroll", () => sync(this.previewScroll, cmScroller));
  }

  // ---------------------------------------------------------------- modes

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.modeControl?.set(mode);
    this.applyMode();
    if (mode !== "source") this.renderPreview();
  }

  private applyMode(): void {
    this.element.dataset.mode = this.mode;
    requestAnimationFrame(() => this.editor?.view.requestMeasure());
  }

  private cycleMode(): void {
    this.setMode(MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]!);
  }

  private toggleOutline(): void {
    const panel = this.outline.element;
    panel.hidden = !panel.hidden;
    if (this.outlineBtn) setActive(this.outlineBtn, !panel.hidden);
  }

  // ---------------------------------------------------------------- rendering

  private renderPreview(): void {
    if (!this.editor) return;
    try {
      const result = renderMarkdown(this.editor.getText());
      this.preview.innerHTML = result.html;
      this.outline.update(result.headings);
      void this.images.resolveAll(this.preview);
    } catch (e) {
      this.preview.textContent = `Could not render preview: ${(e as Error).message}`;
    }
  }

  private changed(): void {
    const d = this.isDirty();
    if (d !== this.dirty) {
      this.dirty = d;
      this.host.setDirty(d);
    }
    this.updateStatus();
    this.renderSoon(); // also keeps the outline fresh in code mode
    if (d) this.autosave();
  }

  private updateStatus(): void {
    if (!this.editor) return;
    const text = this.editor.getText();
    const words = countWords(text);
    this.host.setStatus([
      { text: `Ln ${this.pos.line}, Col ${this.pos.col}` },
      { text: `${words.toLocaleString()} words`, title: `${text.length.toLocaleString()} characters` },
      { text: `${readingMinutes(words)} min read` },
      { text: "Markdown" },
    ]);
  }

  // ---------------------------------------------------------------- navigation

  private goToHeading(hd: Heading): void {
    if (this.mode !== "source") {
      this.preview.querySelector(`[id="${CSS.escape(hd.id)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    if (this.mode !== "preview" && hd.line !== undefined && this.editor) {
      const view = this.editor.view;
      const line = view.state.doc.line(Math.min(hd.line + 1, view.state.doc.lines));
      view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 20 }) });
      view.focus();
    }
  }

  private async handleLink(href: string): Promise<void> {
    if (!href) return;
    if (href.startsWith("#")) {
      const id = decodeURIComponent(href.slice(1));
      const el = this.preview.querySelector(`[id="${CSS.escape(id)}"]`) ?? this.preview.querySelector(`[id="md-${CSS.escape(id.toLowerCase())}"]`);
      el?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if (isUrl(href)) {
      try {
        await this.host.services.shell.openExternal(href);
      } catch (e) {
        this.host.services.notifier.toast((e as Error).message, "error");
      }
      return;
    }
    const target = resolveRelative(this.session.path, href);
    try {
      await this.host.openPath(target);
    } catch {
      this.host.services.notifier.toast(`Cannot open ${href}`, "error");
    }
  }

  // ---------------------------------------------------------------- editing actions

  private apply(fn: (doc: string, from: number, to: number) => actions.EditChange): void {
    if (!this.editor) return;
    if (this.mode === "preview") this.setMode("split");
    const view = this.editor.view;
    const sel = view.state.selection.main;
    const c = fn(view.state.doc.toString(), sel.from, sel.to);
    view.dispatch({ changes: { from: c.from, to: c.to, insert: c.insert }, selection: { anchor: c.selFrom, head: c.selTo }, scrollIntoView: true });
    view.focus();
  }

  private wrap(marker: string): void {
    this.apply((d, f, t) => actions.wrapSelection(d, f, t, marker));
  }

  private linePrefix(pattern: RegExp, make: (i: number) => string): void {
    this.apply((d, f, t) => actions.toggleLinePrefix(d, f, t, pattern, make));
  }

  private cycleHeading(): void {
    this.apply((d, f) => {
      const lineStart = d.lastIndexOf("\n", f - 1) + 1;
      const m = /^(#{1,6})\s/.exec(d.slice(lineStart, lineStart + 8));
      const current = m ? m[1]!.length : 0;
      // H1 -> H2 -> H3 -> H4, and one more click on H4 removes the heading.
      return actions.setHeading(d, f, current >= 4 ? current : current + 1);
    });
  }

  private async insertImage(): Promise<void> {
    const exts = ["png", "jpg", "jpeg", "gif", "webp", "svg"];
    const [picked] = await this.host.services.dialogs.pickFiles([{ name: "Images", extensions: exts }]);
    if (!picked) return;
    const rel = relativePath(this.session.path, picked).replace(/ /g, "%20");
    this.apply((d, f, t) => actions.insertImage(d, f, t, rel));
  }

  // ---------------------------------------------------------------- export

  private async renderedHtmlForExport(): Promise<string> {
    const { html } = renderMarkdown(this.editor!.getText());
    return embedLocalImages(html, this.session.path, this.host.services.files);
  }

  private async exportHtml(): Promise<void> {
    const target = await this.host.services.dialogs.pickSavePath(withExtension(this.session.path, "html"), [{ name: "HTML", extensions: ["html"] }]);
    if (!target) return;
    const doc = buildStandaloneHtml(this.session.name, await this.renderedHtmlForExport());
    await this.host.services.files.writeText(target, doc);
    this.host.services.notifier.toast("Exported HTML", "success");
  }

  private async print(): Promise<void> {
    printHtml(buildStandaloneHtml(this.session.name, await this.renderedHtmlForExport()));
  }

  private async copyHtml(): Promise<void> {
    await this.host.services.shell.copyText(renderMarkdown(this.editor!.getText()).html);
    this.host.services.notifier.toast("HTML copied", "success");
  }

  // ---------------------------------------------------------------- Viewer contract

  isDirty(): boolean {
    return !!this.editor && this.session.isDirty(this.editor.getText());
  }

  /** Never prompts while the user is typing: a stale tab waits for an explicit save. */
  private async autoSave(): Promise<void> {
    if (!(await this.host.isStale(this.session.path))) await this.save();
  }

  async save(): Promise<boolean> {
    if (!this.editor) return false;
    if (!(await this.session.save(this.editor.getText()))) return false;
    this.dirty = false;
    this.host.setDirty(false);
    return true;
  }

  async saveAs(): Promise<boolean> {
    if (!this.editor) return false;
    const ok = await this.session.saveAs(this.editor.getText(), [{ name: "Markdown", extensions: ["md", "markdown"] }]);
    if (ok) {
      this.dirty = false;
      this.host.setDirty(false);
    }
    return ok;
  }

  async reload(): Promise<void> {
    const text = await this.session.load();
    this.editor?.setText(text);
    this.dirty = false;
    this.host.setDirty(false);
    this.renderPreview();
    this.updateStatus();
  }

  onShow(): void {
    this.updateStatus();
    this.editor?.view.requestMeasure();
  }

  focus(): void {
    if (this.mode !== "preview") this.editor?.focus();
  }

  commands(): Command[] {
    const cat = "Markdown";
    return [
      { id: "md.cycleMode", title: "Cycle preview / split / code", category: cat, keybinding: "Ctrl+E", run: () => this.cycleMode() },
      { id: "md.preview", title: "Show preview only", category: cat, run: () => this.setMode("preview") },
      { id: "md.split", title: "Show split view", category: cat, run: () => this.setMode("split") },
      { id: "md.source", title: "Show Markdown code", category: cat, run: () => this.setMode("source") },
      { id: "md.outline", title: "Toggle outline", category: cat, run: () => this.toggleOutline() },
      { id: "md.find", title: "Find in document", category: cat, keybinding: "Ctrl+F", run: () => {
        if (this.mode === "preview") this.setMode("split");
        if (this.editor) { openSearchPanel(this.editor.view); this.editor.focus(); }
      } },
      { id: "md.exportHtml", title: "Export as HTML…", category: cat, run: () => this.exportHtml() },
      { id: "md.print", title: "Print / Save as PDF…", category: cat, keybinding: "Ctrl+P", run: () => this.print() },
      { id: "md.copyHtml", title: "Copy rendered HTML", category: cat, run: () => this.copyHtml() },
    ];
  }

  dispose(): void {
    this.renderSoon.cancel();
    this.autosave.cancel();
    this.images.dispose();
    this.bag.dispose();
  }
}

export const markdownViewerFactory: ViewerFactory = {
  kinds: ["markdown"],
  create: (tab, host) => new MarkdownViewer(tab, host),
};
