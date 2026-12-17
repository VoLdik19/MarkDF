import { h } from "../../core/dom";
import { DisposableBag } from "../../core/disposable";
import { debounce } from "../../core/timing";
import type { Command } from "../../commands/registry";
import type { Tab } from "../../domain/tab";
import { createEditor, type EditorHandle } from "../code/editor";
import { TextFileSession } from "../shared/text-file-session";
import { segmented, spacer, toolButton, toolSeparator, toolbar } from "../shared/toolbar";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";

type Mode = "preview" | "split" | "source";

/** HTML files: sandboxed preview (scripts disabled) next to an editable source. */
export class HtmlViewer implements Viewer {
  readonly element = h("div", { class: "viewer html-viewer", "data-mode": "preview" });
  private session: TextFileSession;
  private editor?: EditorHandle;
  private bag = new DisposableBag();
  private frame = h("iframe", { class: "html-frame", sandbox: "", title: "HTML preview" });
  private editorHost = h("div", { class: "editor-host" });
  private dirty = false;
  private refresh = debounce(() => this.updateFrame(), 250);

  constructor(
    tab: Tab,
    private host: ViewerHost,
  ) {
    this.session = new TextFileSession(tab.path!, host);
  }

  async load(): Promise<void> {
    const text = await this.session.load();
    const seg = segmented<Mode>(
      [
        { value: "preview", title: "Preview", icon: "eye", label: "Preview" },
        { value: "split", title: "Split view", icon: "columns", label: "Split" },
        { value: "source", title: "Source", icon: "code", label: "Code" },
      ],
      "preview",
      (m) => { this.element.dataset.mode = m; this.editor?.view.requestMeasure(); },
    );
    this.element.append(
      toolbar(
        seg.element,
        toolSeparator(),
        h("span", { class: "tool-note" }, "Scripts are disabled in the preview for safety."),
        spacer(),
        toolButton({ icon: "save", title: "Save (Ctrl+S)", label: "Save", onClick: () => void this.save() }),
      ),
      h("div", { class: "split-body" }, this.editorHost, h("div", { class: "html-frame-wrap" }, this.frame)),
    );
    this.editor = createEditor({
      parent: this.editorHost,
      doc: text,
      filename: this.session.name,
      settings: this.host.settings.get(),
      onChange: () => this.changed(),
    });
    this.bag.add(() => this.editor?.destroy());
    this.bag.add(this.host.settings.subscribe((s) => this.editor?.applySettings(s)));
    this.updateFrame();
    this.host.setStatus([{ text: "HTML" }]);
  }

  private updateFrame(): void {
    this.frame.srcdoc = this.editor?.getText() ?? "";
  }

  private changed(): void {
    const d = this.isDirty();
    if (d !== this.dirty) { this.dirty = d; this.host.setDirty(d); }
    this.refresh();
  }

  isDirty(): boolean {
    return !!this.editor && this.session.isDirty(this.editor.getText());
  }

  async save(): Promise<boolean> {
    if (!this.editor) return false;
    await this.session.save(this.editor.getText());
    this.dirty = false;
    this.host.setDirty(false);
    return true;
  }

  async saveAs(): Promise<boolean> {
    if (!this.editor) return false;
    const ok = await this.session.saveAs(this.editor.getText());
    if (ok) { this.dirty = false; this.host.setDirty(false); }
    return ok;
  }

  async reload(): Promise<void> {
    this.editor?.setText(await this.session.load());
    this.dirty = false;
    this.host.setDirty(false);
    this.updateFrame();
  }

  onShow(): void {
    this.host.setStatus([{ text: "HTML" }]);
    this.editor?.view.requestMeasure();
  }

  commands(): Command[] {
    return [];
  }

  dispose(): void {
    this.refresh.cancel();
    this.bag.dispose();
  }
}

export const htmlViewerFactory: ViewerFactory = {
  id: "html",
  label: "HTML",
  kinds: ["html"],
  create: (tab, host) => new HtmlViewer(tab, host),
};
