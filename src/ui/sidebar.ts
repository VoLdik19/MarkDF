import { h, replaceChildren } from "../core/dom";
import { basename, samePath } from "../core/path";
import type { DirEntry } from "../domain/file";
import type { FileService } from "../services/types";
import { icon, iconForKind } from "./icons";

export interface SidebarActions {
  openFile(path: string): void;
  pickFolder(): void;
  closeFolder(): void;
  hide(): void;
  onRootChanged(root: string | null): void;
}

/** Folder explorer with lazy-loaded tree. */
export class Sidebar {
  readonly element = h("aside", { class: "sidebar", "aria-label": "Explorer" });
  private tree = h("div", { class: "tree", role: "tree" });
  private title = h("span", { class: "side-title-text" });
  private root: string | null = null;
  private activePath: string | undefined;
  private expanded = new Set<string>();
  private refreshBtn = h("button", { class: "tool-btn", title: "Refresh", onclick: () => void this.refreshWithFeedback() }, icon("refresh", 15));
  private closeBtn = h("button", { class: "tool-btn", title: "Close folder (keep explorer open)", hidden: true, onclick: () => this.actions.closeFolder() }, icon("folder", 15));

  constructor(
    private files: FileService,
    private actions: SidebarActions,
  ) {
    this.element.append(
      h(
        "div",
        { class: "side-header" },
        this.title,
        h("span", { class: "spacer" }),
        h("button", { class: "tool-btn", title: "Open folder…", onclick: () => actions.pickFolder() }, icon("folder-open", 15)),
        this.refreshBtn,
        this.closeBtn,
        h("button", { class: "tool-btn", title: "Hide explorer (Ctrl+B)", "aria-label": "Hide explorer", onclick: () => actions.hide() }, icon("x", 15)),
      ),
      this.tree,
    );
    this.renderEmpty();
  }

  get rootPath(): string | null {
    return this.root;
  }

  async setRoot(root: string | null): Promise<void> {
    this.root = root;
    this.expanded.clear();
    this.actions.onRootChanged(root);
    await this.refresh();
  }

  setActive(path: string | undefined): void {
    this.activePath = path;
    this.tree.querySelectorAll<HTMLElement>(".tree-file").forEach((el) => {
      el.classList.toggle("active", !!path && samePath(el.dataset.path ?? "", path));
    });
  }

  /** Refresh triggered by the button: spins while working, then briefly shows a check mark. */
  private async refreshWithFeedback(): Promise<void> {
    const btn = this.refreshBtn;
    if (btn.classList.contains("spinning")) return;
    btn.classList.add("spinning");
    await Promise.all([this.refresh(), new Promise((r) => setTimeout(r, 700))]);
    btn.classList.remove("spinning");
    btn.classList.add("done");
    replaceChildren(btn, icon("check", 15));
    btn.title = "Refreshed";
    setTimeout(() => {
      btn.classList.remove("done");
      replaceChildren(btn, icon("refresh", 15));
      btn.title = "Refresh";
    }, 1000);
  }

  async refresh(): Promise<void> {
    this.closeBtn.hidden = !this.root;
    if (!this.root) return this.renderEmpty();
    this.title.textContent = basename(this.root).toUpperCase();
    try {
      replaceChildren(this.tree, ...(await this.renderLevel(this.root, 0)));
    } catch (e) {
      replaceChildren(this.tree, h("div", { class: "side-empty" }, `Cannot read folder: ${(e as Error).message}`));
    }
  }

  private renderEmpty(): void {
    this.title.textContent = "EXPLORER";
    replaceChildren(
      this.tree,
      h("div", { class: "side-empty" }, "No folder open.", h("br"), h("button", { class: "btn btn-primary", style: { marginTop: "10px" }, onclick: () => this.actions.pickFolder() }, "Open folder")),
    );
  }

  private async renderLevel(dir: string, depth: number): Promise<HTMLElement[]> {
    const entries = await this.files.listDir(dir);
    const out: HTMLElement[] = [];
    for (const entry of entries) {
      out.push(this.row(entry, depth));
      if (entry.is_dir && this.expanded.has(entry.path)) {
        try {
          out.push(...(await this.renderLevel(entry.path, depth + 1)));
        } catch { /* unreadable folder */ }
      }
    }
    if (entries.length === 0 && depth === 0) out.push(h("div", { class: "side-empty" }, "No supported files here."));
    return out;
  }

  private row(entry: DirEntry, depth: number): HTMLElement {
    const open = this.expanded.has(entry.path);
    const el = h(
      "div",
      {
        class: `tree-row ${entry.is_dir ? "tree-dir" : "tree-file"}${!entry.is_dir && this.activePath && samePath(entry.path, this.activePath) ? " active" : ""}`,
        style: { paddingLeft: `${8 + depth * 14}px` },
        role: "treeitem",
        title: entry.path,
        dataset: { path: entry.path },
        onclick: () => {
          if (!entry.is_dir) return this.actions.openFile(entry.path);
          if (open) this.expanded.delete(entry.path);
          else this.expanded.add(entry.path);
          void this.refresh();
        },
      },
      entry.is_dir ? icon(open ? "chevron-down" : "chevron-right", 14) : h("span", { class: "tree-gap" }),
      icon(entry.is_dir ? (open ? "folder-open" : "folder") : iconForKind(entry.kind), 15),
      h("span", { class: "tree-name" }, entry.name),
    );
    return el;
  }
}
