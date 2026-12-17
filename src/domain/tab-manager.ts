import { Emitter } from "../core/emitter";
import { uid } from "../core/timing";
import { samePath } from "../core/path";
import type { Tab } from "./tab";

export type TabInit = Pick<Tab, "title" | "kind"> & Partial<Pick<Tab, "path" | "page" | "pinned">>;

type Events = {
  change: void;
  activated: Tab | null;
  closed: Tab;
};

/** Pure tab state (no DOM). Pinned tabs are kept grouped at the front. */
export class TabManager {
  readonly events = new Emitter<Events>();
  private _tabs: Tab[] = [];
  private _activeId: string | null = null;
  private closedPaths: string[] = [];

  get tabs(): readonly Tab[] {
    return this._tabs;
  }

  get active(): Tab | null {
    return this._tabs.find((t) => t.id === this._activeId) ?? null;
  }

  get(id: string): Tab | undefined {
    return this._tabs.find((t) => t.id === id);
  }

  findByPath(path: string): Tab | undefined {
    return this._tabs.find((t) => t.path !== undefined && samePath(t.path, path));
  }

  findByPage(page: string): Tab | undefined {
    return this._tabs.find((t) => t.page === page);
  }

  /** Opens a tab, or activates the existing one for the same file/page. */
  findAllByPath(path: string): Tab[] {
    return this.tabs.filter((t) => t.path !== undefined && samePath(t.path, path));
  }

  open(init: TabInit, activate = true, allowDuplicate = false): Tab {
    const existing =
      (!allowDuplicate && init.path !== undefined && this.findByPath(init.path)) ||
      (init.page !== undefined && this.findByPage(init.page)) ||
      undefined;
    if (existing) {
      if (activate) this.activate(existing.id);
      return existing;
    }
    const tab: Tab = {
      id: uid("tab"),
      title: init.title,
      kind: init.kind,
      path: init.path,
      page: init.page,
      dirty: false,
      pinned: init.pinned ?? false,
    };
    const insertAt = tab.pinned ? this._tabs.filter((t) => t.pinned).length : this._tabs.length;
    this._tabs.splice(insertAt, 0, tab);
    this.events.emit("change", undefined);
    if (activate || !this._activeId) this.activate(tab.id);
    return tab;
  }

  activate(id: string): void {
    if (!this.get(id) || this._activeId === id) return;
    this._activeId = id;
    this.events.emit("change", undefined);
    this.events.emit("activated", this.active);
  }

  close(id: string): Tab | undefined {
    const index = this._tabs.findIndex((t) => t.id === id);
    if (index < 0) return undefined;
    const [tab] = this._tabs.splice(index, 1);
    if (tab!.path) this.closedPaths.push(tab!.path);
    if (this._activeId === id) {
      const next = this._tabs[Math.min(index, this._tabs.length - 1)];
      this._activeId = next?.id ?? null;
      this.events.emit("closed", tab!);
      this.events.emit("change", undefined);
      this.events.emit("activated", this.active);
    } else {
      this.events.emit("closed", tab!);
      this.events.emit("change", undefined);
    }
    return tab;
  }

  /** Path of the most recently closed file tab (removed from the stack), if any. */
  popClosedPath(): string | undefined {
    return this.closedPaths.pop();
  }

  move(id: string, toIndex: number): void {
    const from = this._tabs.findIndex((t) => t.id === id);
    if (from < 0) return;
    const tab = this._tabs[from]!;
    const pinnedCount = this._tabs.filter((t) => t.pinned).length;
    const lo = tab.pinned ? 0 : pinnedCount;
    const hi = tab.pinned ? pinnedCount - 1 : this._tabs.length - 1;
    const target = Math.min(hi, Math.max(lo, toIndex));
    if (target === from) return;
    this._tabs.splice(from, 1);
    this._tabs.splice(target, 0, tab);
    this.events.emit("change", undefined);
  }

  cycle(direction: 1 | -1): void {
    if (this._tabs.length < 2) return;
    const i = this._tabs.findIndex((t) => t.id === this._activeId);
    const next = (i + direction + this._tabs.length) % this._tabs.length;
    this.activate(this._tabs[next]!.id);
  }

  activateIndex(index: number): void {
    const tab = index === 8 ? this._tabs[this._tabs.length - 1] : this._tabs[index];
    if (tab) this.activate(tab.id);
  }

  patch(id: string, changes: Partial<Pick<Tab, "title" | "dirty" | "path" | "kind">>): void {
    const tab = this.get(id);
    if (!tab) return;
    const changed = (Object.keys(changes) as Array<keyof typeof changes>).some(
      (k) => tab[k] !== changes[k],
    );
    if (!changed) return;
    Object.assign(tab, changes);
    this.events.emit("change", undefined);
  }

  togglePin(id: string): void {
    const tab = this.get(id);
    if (!tab) return;
    tab.pinned = !tab.pinned;
    const index = this._tabs.indexOf(tab);
    this._tabs.splice(index, 1);
    const pinnedCount = this._tabs.filter((t) => t.pinned).length;
    this._tabs.splice(pinnedCount, 0, tab);
    this.events.emit("change", undefined);
  }

  /** Ids of tabs that would be closed by "close others" etc. (pinned are kept). */
  idsOtherThan(id: string): string[] {
    return this._tabs.filter((t) => t.id !== id && !t.pinned).map((t) => t.id);
  }

  idsToRightOf(id: string): string[] {
    const i = this._tabs.findIndex((t) => t.id === id);
    return this._tabs.slice(i + 1).filter((t) => !t.pinned).map((t) => t.id);
  }
}
