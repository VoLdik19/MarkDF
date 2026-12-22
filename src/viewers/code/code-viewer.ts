import { h } from "../../core/dom";
import { debounce } from "../../core/timing";
import { DisposableBag } from "../../core/disposable";
import { countWords } from "../../core/format";
import type { Command } from "../../commands/registry";
import type { Tab } from "../../domain/tab";
import { setActive, spacer, toolButton, toolbar, toolSeparator } from "../shared/toolbar";
import { TextFileSession } from "../shared/text-file-session";
import type { StatusItem, Viewer, ViewerFactory, ViewerHost } from "../viewer";
import { createEditor, languageFor, type EditorHandle } from "./editor";

/** Plain text and source code: editable, syntax highlighted, auto-detected language. */
export class CodeViewer implements Viewer {
  readonly element = h("div", { class: "viewer code-viewer" });
  private editor?: EditorHandle;
  private session: TextFileSession;
  private bag = new DisposableBag();
  private pos = { line: 1, col: 1 };
  private dirty = false;
  private autosave = debounce(() => {
    if (this.host.settings.get().autoSave && this.isDirty()) void this.autoSave();
  }, 1500);

  constructor(
    private tab: Tab,
    private host: ViewerHost,
  ) {
    this.session = new TextFileSession(tab.path!, host);
  }

  async load(): Promise<void> {
    const bytes = await this.host.services.files.readBytes(this.tab.path!);
    if (bytes.subarray(0, 8192).includes(0)) throw new Error("This looks like a binary file and cannot be shown as text.");
    const text = await this.session.load();
    this.buildUi(text);
  }

  private buildUi(text: string): void {
    const editorHost = h("div", { class: "editor-host" });
    const wrapBtn = toolButton({ icon: "list", title: "Toggle word wrap", label: "Wrap", onClick: () => {
      const s = this.host.settings.get();
      this.host.services.settings.set("lineWrap", !s.lineWrap);
    } });
    const syncWrap = () => setActive(wrapBtn, this.host.settings.get().lineWrap);
    syncWrap();
    this.bag.add(this.host.settings.subscribe((s) => { syncWrap(); this.editor?.applySettings(s); this.updateStatus(); }));

    const isJson = /^jsonc?$/.test(this.tab.path!.split(".").pop()!.toLowerCase());
    this.element.append(
      toolbar(
        h("span", { class: "tool-title" }, this.session.name),
        toolSeparator(),
        wrapBtn,
        isJson
          ? toolButton({ icon: "code", title: "Format JSON", label: "Format", onClick: () => this.formatJson() })
          : null,
        spacer(),
        toolButton({ icon: "save", title: "Save (Ctrl+S)", label: "Save", onClick: () => void this.save() }),
      ),
      editorHost,
    );
    this.editor = createEditor({
      parent: editorHost,
      doc: text,
      filename: this.session.name,
      settings: this.host.settings.get(),
      onChange: () => this.changed(),
      onSelection: (line, col) => { this.pos = { line, col }; this.updateStatus(); },
    });
    this.updateStatus();
  }

  private changed(): void {
    const d = this.isDirty();
    if (d !== this.dirty) {
      this.dirty = d;
      this.host.setDirty(d);
    }
    this.updateStatus();
    if (d) this.autosave();
  }

  private updateStatus(): void {
    if (!this.editor) return;
    const text = this.editor.getText();
    const lang = languageFor(this.session.name)?.name ?? "Plain text";
    const items: StatusItem[] = [
      { text: `Ln ${this.pos.line}, Col ${this.pos.col}` },
      { text: `${countWords(text).toLocaleString()} words` },
      { text: lang },
    ];
    this.host.setStatus(items);
  }

  private formatJson(): void {
    if (!this.editor) return;
    try {
      const formatted = JSON.stringify(JSON.parse(this.editor.getText()), null, this.host.settings.get().tabSize) + "\n";
      this.editor.view.dispatch({ changes: { from: 0, to: this.editor.view.state.doc.length, insert: formatted } });
      this.host.services.notifier.toast("JSON formatted", "success");
    } catch (e) {
      this.host.services.notifier.toast(`Invalid JSON: ${(e as Error).message}`, "error");
    }
  }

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
    const ok = await this.session.saveAs(this.editor.getText());
    if (ok) { this.dirty = false; this.host.setDirty(false); }
    return ok;
  }

  async reload(): Promise<void> {
    const text = await this.session.load();
    this.editor?.setText(text);
    this.dirty = false;
    this.host.setDirty(false);
    this.updateStatus();
  }

  onShow(): void {
    this.updateStatus();
  }

  focus(): void {
    this.editor?.focus();
  }

  commands(): Command[] {
    return [
      { id: "code.toggleWrap", title: "Toggle word wrap", category: "Editor", run: () => this.host.services.settings.set("lineWrap", !this.host.settings.get().lineWrap) },
      ...(this.tab.path!.toLowerCase().endsWith(".json") ? [{ id: "code.formatJson", title: "Format JSON", category: "Editor", run: () => this.formatJson() }] : []),
    ];
  }

  dispose(): void {
    this.autosave.cancel();
    this.bag.dispose();
    this.editor?.destroy();
  }
}

export const codeViewerFactory: ViewerFactory = {
  kinds: ["code", "text", "unknown"],
  create: (tab, host) => new CodeViewer(tab, host),
};
