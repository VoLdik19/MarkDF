import { h, replaceChildren } from "../../core/dom";
import { DisposableBag } from "../../core/disposable";
import { debounce } from "../../core/timing";
import type { Command } from "../../commands/registry";
import type { Tab } from "../../domain/tab";
import { createEditor, type EditorHandle } from "../code/editor";
import { TextFileSession } from "../shared/text-file-session";
import { segmented, spacer, toolButton, toolSeparator, toolbar } from "../shared/toolbar";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";
import { compareCells, detectDelimiter, parseCsv } from "./csv-parse";

const MAX_RENDERED_ROWS = 2000;
type Mode = "table" | "text";

export class CsvViewer implements Viewer {
  readonly element = h("div", { class: "viewer csv-viewer" });
  private session: TextFileSession;
  private editor?: EditorHandle;
  private bag = new DisposableBag();
  private tableHost = h("div", { class: "csv-table-wrap" });
  private editorHost = h("div", { class: "editor-host" });
  private rows: string[][] = [];
  private delimiter = ",";
  private sort: { col: number; dir: 1 | -1 } | null = null;
  private filter = "";
  private mode: Mode = "table";
  private dirty = false;
  private reparse = debounce(() => { this.parse(); this.renderTable(); }, 200);

  constructor(
    tab: Tab,
    private host: ViewerHost,
  ) {
    this.session = new TextFileSession(tab.path!, host);
  }

  async load(): Promise<void> {
    const text = await this.session.load();
    this.delimiter = detectDelimiter(text, this.session.name);
    const search = h("input", { class: "input search-input", type: "search", placeholder: "Filter rows…", oninput: (e: Event) => { this.filter = (e.target as HTMLInputElement).value.toLowerCase(); this.renderTable(); } });
    const seg = segmented<Mode>(
      [
        { value: "table", title: "Table view", icon: "table", label: "Table" },
        { value: "text", title: "Edit as text", icon: "code", label: "Text" },
      ],
      "table",
      (m) => this.setMode(m),
    );
    this.element.append(
      toolbar(seg.element, toolSeparator(), search, spacer(), toolButton({ icon: "save", title: "Save (Ctrl+S)", label: "Save", onClick: () => void this.save() })),
      this.tableHost,
      this.editorHost,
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
    this.parse();
    this.renderTable();
    this.setMode("table");
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.element.dataset.mode = mode;
    if (mode === "table") {
      this.parse();
      this.renderTable();
    } else this.editor?.view.requestMeasure();
  }

  private parse(): void {
    this.rows = parseCsv(this.editor?.getText() ?? "", this.delimiter);
  }

  private renderTable(): void {
    const [header = [], ...body] = this.rows;
    let data = body;
    if (this.filter) data = data.filter((r) => r.some((c) => c.toLowerCase().includes(this.filter)));
    if (this.sort) {
      const { col, dir } = this.sort;
      data = [...data].sort((a, b) => dir * compareCells(a[col] ?? "", b[col] ?? ""));
    }
    const shown = data.slice(0, MAX_RENDERED_ROWS);
    const cols = Math.max(header.length, ...shown.map((r) => r.length), 1);
    const th = (i: number) =>
      h("th", { title: "Click to sort", onclick: () => {
        this.sort = this.sort?.col === i ? (this.sort.dir === 1 ? { col: i, dir: -1 } : null) : { col: i, dir: 1 };
        this.renderTable();
      } }, header[i] ?? `Column ${i + 1}`, this.sort?.col === i ? h("span", { class: "sort-mark" }, this.sort.dir === 1 ? " ▲" : " ▼") : null);
    replaceChildren(
      this.tableHost,
      h(
        "table",
        { class: "csv-table" },
        h("thead", null, h("tr", null, h("th", { class: "rownum" }, "#"), ...Array.from({ length: cols }, (_, i) => th(i)))),
        h("tbody", null, ...shown.map((r, ri) => h("tr", null, h("td", { class: "rownum" }, String(ri + 1)), ...Array.from({ length: cols }, (_, i) => h("td", { title: r[i] ?? "" }, r[i] ?? ""))))),
      ),
      data.length > shown.length ? h("div", { class: "csv-note" }, `Showing the first ${MAX_RENDERED_ROWS.toLocaleString()} of ${data.length.toLocaleString()} rows. Use the filter to narrow down.`) : null,
    );
    this.host.setStatus([
      { text: `${body.length.toLocaleString()} rows` },
      { text: `${cols} columns` },
      { text: `Delimiter: ${this.delimiter === "\t" ? "tab" : this.delimiter}` },
    ]);
  }

  private changed(): void {
    const d = this.isDirty();
    if (d !== this.dirty) { this.dirty = d; this.host.setDirty(d); }
    if (this.mode === "table") this.reparse();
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
    const text = await this.session.load();
    this.editor?.setText(text);
    this.dirty = false;
    this.host.setDirty(false);
    this.parse();
    this.renderTable();
  }

  onShow(): void {
    this.renderTable();
  }

  commands(): Command[] {
    return [{ id: "csv.toggleMode", title: "CSV: toggle table / text", category: "CSV", keybinding: "Ctrl+E", run: () => this.setMode(this.mode === "table" ? "text" : "table") }];
  }

  dispose(): void {
    this.reparse.cancel();
    this.bag.dispose();
  }
}

export const csvViewerFactory: ViewerFactory = {
  id: "csv",
  label: "CSV / TSV",
  kinds: ["csv"],
  create: (tab, host) => new CsvViewer(tab, host),
};
