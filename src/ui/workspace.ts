import { h } from "../core/dom";
import type { Tab } from "../domain/tab";
import type { TabManager } from "../domain/tab-manager";
import type { AppServices } from "../services/container";
import { VersionTracker } from "../services/version-tracker";
import type { Store } from "../core/store";
import type { Settings } from "../domain/settings";
import type { StatusItem, Viewer, ViewerHost } from "../viewers/viewer";
import type { ViewerRegistry } from "../viewers/registry";

interface Entry {
  viewer: Viewer;
  container: HTMLElement;
  status: StatusItem[];
  loaded: boolean;
}

export interface WorkspaceHooks {
  openPath(path: string): Promise<void>;
  syncMtime(path: string): Promise<void>;
  renamed(tab: Tab, newPath: string): void;
  statusChanged(items: StatusItem[]): void;
}

/** Owns one live viewer per tab and shows only the active one. */
export class Workspace {
  readonly element = h("main", { class: "workspace" });
  private entries = new Map<string, Entry>();
  private versions = new VersionTracker(async (path) => (await this.services.files.info(path)).modified_ms);

  constructor(
    private tabs: TabManager,
    private registry: ViewerRegistry,
    private services: AppServices,
    private settings: Store<Settings>,
    private hooks: WorkspaceHooks,
  ) {}

  get activeViewer(): Viewer | undefined {
    const id = this.tabs.active?.id;
    return id ? this.entries.get(id)?.viewer : undefined;
  }

  viewerOf(tabId: string): Viewer | undefined {
    return this.entries.get(tabId)?.viewer;
  }

  private hostFor(tab: Tab): ViewerHost {
    return {
      services: this.services,
      settings: this.settings,
      setDirty: (dirty) => this.tabs.patch(tab.id, { dirty }),
      setStatus: (items) => {
        const entry = this.entries.get(tab.id);
        if (entry) entry.status = items;
        if (this.tabs.active?.id === tab.id) this.hooks.statusChanged(items);
      },
      syncMtime: (path) => this.track(tab.id, path),
      isStale: (path) => this.versions.isStale(tab.id, path),
      confirmWrite: (path) => this.confirmWrite(tab, path),
      saved: async (path) => {
        await this.track(tab.id, path);
        await this.refreshOthers(tab.id, path);
      },
      renamed: (newPath) => this.hooks.renamed(tab, newPath),
      openPath: (path) => this.hooks.openPath(path),
    };
  }

  private async track(tabId: string, path: string): Promise<void> {
    await this.versions.record(tabId, path);
    await this.hooks.syncMtime(path);
  }

  private async confirmWrite(tab: Tab, path: string): Promise<boolean> {
    if (!(await this.versions.isStale(tab.id, path))) return true;
    const choice = await this.services.prompter.confirm({
      title: "File changed",
      message: `"${tab.title}" was changed after this tab opened it (by another tab or another program). Saving now replaces those changes.`,
      confirmLabel: "Overwrite",
      danger: true,
    });
    return choice === "confirm";
  }

  /** Reloads other tabs of a just-saved file; tabs with their own edits are left alone and warned. */
  private async refreshOthers(tabId: string, path: string): Promise<void> {
    for (const id of this.versions.others(tabId, path)) {
      const viewer = this.entries.get(id)?.viewer;
      if (!viewer?.reload) continue;
      if (viewer.isDirty()) {
        this.services.notifier.toast("Another tab of this file still has unsaved edits made on the older version.", "info");
        continue;
      }
      try {
        await viewer.reload();
      } catch (e) {
        this.services.notifier.toast(`Could not refresh the other tab: ${(e as Error).message}`, "error");
      }
    }
  }

  /** Makes the tab's viewer visible, creating and loading it on first use. */
  async show(tab: Tab): Promise<void> {
    let entry = this.entries.get(tab.id);
    if (!entry) entry = await this.create(tab);
    for (const [id, e] of this.entries) e.container.hidden = id !== tab.id;
    if (this.tabs.active?.id === tab.id) {
      this.hooks.statusChanged(entry.status);
      entry.viewer.onShow?.();
      entry.viewer.focus?.();
    }
  }

  private async create(tab: Tab): Promise<Entry> {
    const container = h("div", { class: "viewer-slot" });
    container.hidden = true;
    this.element.appendChild(container);

    const factory = this.registry.resolve(tab);
    let viewer: Viewer;
    let loaded = true;
    if (!factory) {
      viewer = this.errorViewer(tab, new Error("No viewer is available for this file type."));
      loaded = false;
    } else {
      viewer = factory.create(tab, this.hostFor(tab));
      try {
        await viewer.load();
        if (tab.path) await this.track(tab.id, tab.path);
      } catch (e) {
        viewer.dispose();
        viewer = this.errorViewer(tab, e as Error);
        loaded = false;
      }
    }
    container.appendChild(viewer.element);
    const entry: Entry = { viewer, container, status: [], loaded };
    this.entries.set(tab.id, entry);
    return entry;
  }

  private errorViewer(tab: Tab, error: Error): Viewer {
    const element = h(
      "div",
      { class: "viewer page error-page" },
      h("div", { class: "error-card" }, h("h2", null, "Could not open this tab"), h("p", { class: "error-path" }, tab.path ?? tab.title), h("pre", { class: "error-message" }, error.message), h("button", { class: "btn btn-primary", onclick: () => this.retry(tab) }, "Try again")),
    );
    return { element, load: async () => {}, dispose() {}, isDirty: () => false, save: async () => true };
  }

  /** Drops the failed viewer and re-creates it. */
  async retry(tab: Tab): Promise<void> {
    this.remove(tab.id);
    await this.show(tab);
  }

  remove(tabId: string): void {
    const entry = this.entries.get(tabId);
    if (!entry) return;
    entry.viewer.dispose();
    entry.container.remove();
    this.entries.delete(tabId);
    this.versions.forget(tabId);
  }

  isLoaded(tabId: string): boolean {
    return this.entries.get(tabId)?.loaded ?? false;
  }
}
