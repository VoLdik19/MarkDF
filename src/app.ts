import { h } from "./core/dom";
import { basename, dirname, join, stem } from "./core/path";
import { debounce } from "./core/timing";
import { CommandRegistry } from "./commands/registry";
import { KeyBinder } from "./commands/keymap";
import { builtinCommands, type AppActions } from "./commands/builtin";
import { TabManager } from "./domain/tab-manager";
import type { Tab, PageId } from "./domain/tab";
import { detectKindByName } from "./domain/kinds";
import type { AppServices } from "./services/container";
import { SettingsService } from "./services/settings-service";
import { TauriFileService } from "./services/file-service";
import { TauriDialogService } from "./services/dialog-service";
import { TauriShellService } from "./services/shell-service";
import { TauriRecentService } from "./services/recent-service";
import { WindowService } from "./services/window-service";
import { SessionService } from "./services/session-service";
import { ChangeWatcher } from "./services/change-watcher";
import { applyAppearance } from "./services/theme-service";
import { ToastHost } from "./ui/toast";
import { ModalPrompter } from "./ui/modal";
import { TitleBar } from "./ui/title-bar";
import { StatusBar } from "./ui/status-bar";
import { Sidebar } from "./ui/sidebar";
import { Workspace } from "./ui/workspace";
import { CommandPalette, type PaletteItem } from "./ui/command-palette";
import { ViewerRegistry } from "./viewers/registry";
import { codeViewerFactory } from "./viewers/code/code-viewer";
import { markdownViewerFactory } from "./viewers/markdown/markdown-viewer";
import { imageViewerFactory } from "./viewers/image/image-viewer";
import { csvViewerFactory } from "./viewers/csv/csv-viewer";
import { htmlViewerFactory } from "./viewers/html/html-viewer";
import { pdfViewerFactory } from "./viewers/pdf/pdf-viewer";
import { startPageFactory } from "./viewers/pages/start-page";
import { settingsPageFactory } from "./viewers/pages/settings-page";

const PAGE_TITLES: Record<PageId, string> = { start: "New tab", settings: "Settings" };

/** Composition root + application controller: wires services, UI and viewers together. */
export class App implements AppActions {
  private settings = new SettingsService();
  private commands = new CommandRegistry();
  private tabs = new TabManager();
  private win = new WindowService();
  private session = new SessionService();
  private toasts = new ToastHost();
  private prompter = new ModalPrompter();
  private files = new TauriFileService();
  private services: AppServices;
  private registry = new ViewerRegistry();
  private workspace!: Workspace;
  private titleBar!: TitleBar;
  private statusBar!: StatusBar;
  private sidebar!: Sidebar;
  private sidebarOpen = false;
  private palette: CommandPalette;
  private watcher: ChangeWatcher;
  private resolvedTheme: "dark" | "light" = "dark";
  private saveSession = debounce(() => this.persistSession(), 400);

  constructor(private root: HTMLElement) {
    this.services = {
      files: this.files,
      dialogs: new TauriDialogService(),
      shell: new TauriShellService(),
      recent: new TauriRecentService(),
      notifier: this.toasts,
      prompter: this.prompter,
      settings: this.settings,
      commands: this.commands,
    };
    this.registry
      .register(startPageFactory)
      .register(settingsPageFactory)
      .register(markdownViewerFactory)
      .register(pdfViewerFactory)
      .register(imageViewerFactory)
      .register(csvViewerFactory)
      .register(htmlViewerFactory)
      .register(codeViewerFactory);
    this.watcher = new ChangeWatcher(
      this.files,
      () => this.tabs.tabs.filter((t) => t.path).map((t) => t.path!),
      (path) => void this.onExternalChange(path),
    );
    this.palette = new CommandPalette(() => this.paletteItems());
  }

  // ------------------------------------------------------------------ startup

  async start(): Promise<void> {
    await this.settings.load();
    this.buildShell();
    this.registerCommands();
    this.applySettings();
    this.settings.store.subscribe(() => this.applySettings());
    new KeyBinder(this.commands).attach();
    this.watcher.start();
    this.bindTabEvents();
    this.bindWindowEvents();

    await this.restoreSession();
    const launch = await this.win.takeLaunchFiles();
    for (const path of launch) await this.openPath(path).catch((e) => this.toasts.toast(String(e.message ?? e), "error"));
    if (this.tabs.tabs.length === 0) this.openPage("start");
    await this.win.show();
  }

  private buildShell(): void {
    this.workspace = new Workspace(this.tabs, this.registry, this.services, this.settings.store, {
      openPath: (p) => this.openPath(p),
      syncMtime: (p) => this.syncMtime(p),
      renamed: (tab, newPath) => this.onRenamed(tab, newPath),
      statusChanged: (items) => this.statusBar.setItems(items),
      commandsChanged: () => undefined,
    });
    this.commands.addProvider(() => this.workspace.activeViewer?.commands?.() ?? []);

    this.titleBar = new TitleBar(this.tabs, {
      newTab: () => this.newTab(),
      requestClose: (id) => void this.requestClose([id]),
      requestCloseMany: (ids) => void this.requestClose(ids),
      reveal: (p) => void this.services.shell.reveal(p),
      copyPath: (p) => void this.services.shell.copyText(p),
      openPalette: () => this.palette.open(),
      minimize: () => void this.win.minimize(),
      toggleMaximize: () => void this.win.toggleMaximize(),
      close: () => void this.closeWindow(),
      reopenClosed: () => void this.reopenClosed(),
    });
    this.statusBar = new StatusBar({
      toggleSidebar: () => this.toggleSidebar(),
      toggleTheme: () => this.toggleTheme(),
      openSettings: () => this.openSettings(),
      revealActive: () => this.revealActive(),
    });
    this.sidebar = new Sidebar(this.files, {
      openFile: (p) => void this.openPath(p).catch((e) => this.toasts.toast(e.message, "error")),
      pickFolder: () => void this.openFolderDialog(),
      closeFolder: () => void this.sidebar.setRoot(null),
      hide: () => this.toggleSidebar(false),
      onRootChanged: () => this.saveSession(),
    });

    const resizer = h("div", { class: "sidebar-resizer", role: "separator", "aria-orientation": "vertical" });
    this.makeResizable(resizer);
    const body = h("div", { class: "app-body" }, this.sidebar.element, resizer, this.workspace.element);
    this.sidebar.element.hidden = true;
    resizer.hidden = true;
    this.root.append(h("div", { class: "app-shell" }, this.titleBar.element, body, this.statusBar.element));
    this.toasts.mount(document.body);
    this.sidebarResizer = resizer;
  }

  private sidebarResizer!: HTMLElement;

  private makeResizable(handle: HTMLElement): void {
    handle.addEventListener("pointerdown", (e) => {
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const w = Math.min(520, Math.max(160, ev.clientX));
        this.sidebar.element.style.width = `${w}px`;
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }

  private registerCommands(): void {
    this.commands.register(...builtinCommands(this));
  }

  private applySettings(): void {
    this.resolvedTheme = applyAppearance(this.settings.value);
    this.statusBar.setTheme(this.resolvedTheme);
    const zoom = this.settings.value.uiScale / 100;
    if (zoom !== this.appliedZoom) {
      this.appliedZoom = zoom;
      void this.win.setZoom(zoom).catch(() => undefined);
    }
  }

  private appliedZoom = 1;

  private bindTabEvents(): void {
    this.tabs.events.on("activated", (tab) => {
      if (tab) void this.workspace.show(tab);
      this.sidebar.setActive(tab?.path);
      this.updateChrome();
    });
    this.tabs.events.on("closed", (tab) => {
      this.workspace.remove(tab.id);
      if (tab.path) this.watcher.forget(tab.path);
      if (this.tabs.tabs.length === 0) this.openPage("start");
    });
    this.tabs.events.on("change", () => {
      this.updateChrome();
      this.saveSession();
    });
  }

  private bindWindowEvents(): void {
    void this.win.onResized(async () => this.titleBar.setMaximized(await this.win.isMaximized()));
    void this.win.onCloseRequested(async (prevent) => {
      const ok = await this.confirmDiscardAll();
      if (!ok) prevent();
    });
    void this.win.onFilesDropped(
      (paths) => void this.openMany(paths),
      (over) => document.body.classList.toggle("drop-active", over),
    );
    void this.win.onOpenFiles((paths) => void this.openMany(paths));
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.applySettings());
  }

  private updateChrome(): void {
    const tab = this.tabs.active;
    this.statusBar.setPath(tab?.path);
    void this.win.setTitle(tab ? `${tab.dirty ? "● " : ""}${tab.title} — MarkDF` : "MarkDF");
  }

  // ------------------------------------------------------------------ opening

  async openMany(paths: string[]): Promise<void> {
    for (const p of paths) {
      try {
        await this.openPath(p);
      } catch (e) {
        this.toasts.toast((e as Error).message, "error");
      }
    }
  }

  async openPath(path: string): Promise<void> {
    const info = await this.files.info(path);
    const existing = this.tabs.findByPath(info.path);
    let duplicate = false;
    if (existing) {
      this.tabs.activate(existing.id);
      const choice = await this.prompter.confirm({
        title: "Already open",
        message: `"${info.name}" is already open in another tab. Do you want a second copy of it, or is one enough?`,
        confirmLabel: "Open a second tab",
        alternateLabel: "One is enough",
        cancelLabel: "Cancel",
      });
      if (choice !== "confirm") return;
      duplicate = true;
    }
    // A lone, untouched start page is replaced by the first real document.
    const active = this.tabs.active;
    const replaceStart = active?.page === "start" && this.tabs.tabs.length === 1 ? active : undefined;
    this.tabs.open({ path: info.path, title: info.name, kind: info.kind }, true, duplicate);
    if (replaceStart) this.tabs.close(replaceStart.id);
    void this.services.recent.push(info.path);
  }

  openPage(page: PageId): void {
    this.tabs.open({ page, title: PAGE_TITLES[page], kind: "page" });
  }

  private async syncMtime(path: string): Promise<void> {
    try {
      this.watcher.markSynced(path, (await this.files.info(path)).modified_ms);
    } catch {
      /* file may not exist yet */
    }
  }

  private onRenamed(tab: Tab, newPath: string): void {
    this.tabs.patch(tab.id, { path: newPath, title: basename(newPath), kind: detectKindByName(newPath) });
    void this.services.recent.push(newPath);
    this.sidebar.setActive(newPath);
    void this.sidebar.refresh();
  }

  private async onExternalChange(path: string): Promise<void> {
    if (!this.settings.value.watchExternalChanges) return;
    for (const tab of this.tabs.findAllByPath(path)) {
      const viewer = this.workspace.viewerOf(tab.id);
      if (!viewer?.reload) continue;
      if (viewer.isDirty()) {
        this.toasts.toast(`${tab.title} changed on disk. You have unsaved edits — use File → Reload to discard them.`, "info");
        continue;
      }
      try {
        await viewer.reload();
        this.toasts.toast(`${tab.title} reloaded (changed on disk)`, "info");
      } catch (e) {
        this.toasts.toast(`Could not reload ${tab.title}: ${(e as Error).message}`, "error");
      }
    }
  }

  // ------------------------------------------------------------------ closing

  private async requestClose(ids: string[]): Promise<void> {
    for (const id of ids) {
      const tab = this.tabs.get(id);
      if (!tab) continue;
      const viewer = this.workspace.viewerOf(id);
      if (viewer?.isDirty()) {
        this.tabs.activate(id);
        const choice = await this.prompter.confirm({
          title: "Unsaved changes",
          message: `"${tab.title}" has changes that are not saved yet.`,
          confirmLabel: "Save",
          alternateLabel: "Don't save",
          danger: false,
        });
        if (choice === "cancel") return;
        if (choice === "confirm") {
          try {
            if (!(await viewer.save())) return;
          } catch (e) {
            this.toasts.toast(`Save failed: ${(e as Error).message}`, "error");
            return;
          }
        }
      }
      this.tabs.close(id);
    }
  }

  private async confirmDiscardAll(): Promise<boolean> {
    const dirty = this.tabs.tabs.filter((t) => this.workspace.viewerOf(t.id)?.isDirty());
    if (dirty.length === 0) return true;
    const choice = await this.prompter.confirm({
      title: "Quit with unsaved changes?",
      message: `${dirty.length} tab${dirty.length > 1 ? "s have" : " has"} unsaved changes: ${dirty.map((t) => t.title).join(", ")}.`,
      confirmLabel: "Quit without saving",
      cancelLabel: "Go back",
      danger: true,
    });
    return choice === "confirm";
  }

  // ------------------------------------------------------------------ session

  private persistSession(): void {
    if (!this.sidebar) return;
    const paths = this.tabs.tabs.filter((t) => t.path).map((t) => t.path!);
    this.session.save({
      paths,
      active: this.tabs.active?.path ?? null,
      sidebarRoot: this.sidebar.rootPath,
      sidebarOpen: this.sidebarOpen,
    });
  }

  private async restoreSession(): Promise<void> {
    const data = this.session.load();
    if (data.sidebarRoot) await this.sidebar.setRoot(data.sidebarRoot);
    if (data.sidebarOpen) this.toggleSidebar(true);
    if (!this.settings.value.restoreSession) return;
    for (const path of data.paths) {
      try {
        const info = await this.files.info(path);
        this.tabs.open({ path: info.path, title: info.name, kind: info.kind }, false);
      } catch {
        /* file no longer exists */
      }
    }
    const active = data.active ? this.tabs.findByPath(data.active) : undefined;
    const target = active ?? this.tabs.tabs[0];
    if (target) this.tabs.activate(target.id);
  }

  // ------------------------------------------------------------------ palette

  private paletteItems(): PaletteItem[] {
    const items: PaletteItem[] = [];
    for (const t of this.tabs.tabs) {
      items.push({ group: "Tab", title: t.title, subtitle: t.path, run: () => this.tabs.activate(t.id) });
    }
    for (const c of this.commands.all()) {
      if (c.hidden || (c.enabled && !c.enabled())) continue;
      items.push({ group: c.category ?? "Command", title: c.title, keybinding: c.keybinding, run: () => c.run() });
    }
    // Recent files are appended asynchronously-free: use the cached list.
    for (const p of this.recentCache) {
      items.push({ group: "Recent", title: basename(p), subtitle: p, run: () => this.openPath(p).catch((e) => this.toasts.toast(e.message, "error")) });
    }
    return items;
  }

  private recentCache: string[] = [];

  // ------------------------------------------------------------------ AppActions

  async openFilesDialog(): Promise<void> {
    const paths = await this.services.dialogs.pickFiles();
    await this.openMany(paths);
  }

  async openFolderDialog(): Promise<void> {
    const folder = await this.services.dialogs.pickFolder();
    if (!folder) return;
    await this.sidebar.setRoot(folder);
    this.toggleSidebar(true);
  }

  async newMarkdownFile(): Promise<void> {
    const base = this.sidebar.rootPath ?? (this.tabs.active?.path ? dirname(this.tabs.active.path) : "");
    const target = await this.services.dialogs.pickSavePath(base ? join(base, "untitled.md") : "untitled.md", [{ name: "Markdown", extensions: ["md"] }]);
    if (!target) return;
    await this.files.writeText(target, `# ${stem(target)}\n\n`);
    await this.openPath(target);
    void this.sidebar.refresh();
  }

  async saveActive(): Promise<void> {
    const viewer = this.workspace.activeViewer;
    if (!viewer || !this.tabs.active?.path) return;
    try {
      if (await viewer.save()) this.toasts.toast("Saved", "success");
    } catch (e) {
      this.toasts.toast(`Save failed: ${(e as Error).message}`, "error");
    }
  }

  async saveActiveAs(): Promise<void> {
    const viewer = this.workspace.activeViewer;
    if (!viewer?.saveAs || !this.tabs.active?.path) return;
    try {
      if (await viewer.saveAs()) this.toasts.toast("Saved", "success");
    } catch (e) {
      this.toasts.toast(`Save failed: ${(e as Error).message}`, "error");
    }
  }

  async reloadActive(): Promise<void> {
    const tab = this.tabs.active;
    const viewer = tab && this.workspace.viewerOf(tab.id);
    if (!tab || !viewer) return;
    if (!this.workspace.isLoaded(tab.id)) return void this.workspace.retry(tab);
    if (!viewer.reload) return;
    if (viewer.isDirty()) {
      const r = await this.prompter.confirm({ title: "Discard changes?", message: `Reload "${tab.title}" from disk and lose your unsaved edits?`, confirmLabel: "Reload", danger: true });
      if (r !== "confirm") return;
    }
    try {
      await viewer.reload();
      this.toasts.toast("Reloaded", "info");
    } catch (e) {
      this.toasts.toast((e as Error).message, "error");
    }
  }

  revealActive(): void {
    const p = this.tabs.active?.path;
    if (p) void this.services.shell.reveal(p);
  }

  async copyActivePath(): Promise<void> {
    const p = this.tabs.active?.path;
    if (!p) return;
    await this.services.shell.copyText(p);
    this.toasts.toast("Path copied", "success");
  }

  newTab(): void {
    // Always a fresh start page; the manager de-duplicates, so reuse the existing one.
    this.openPage("start");
  }

  closeActive(): void {
    const t = this.tabs.active;
    if (t) void this.requestClose([t.id]);
  }

  closeOthers(): void {
    const t = this.tabs.active;
    if (t) void this.requestClose(this.tabs.idsOtherThan(t.id));
  }

  async reopenClosed(): Promise<void> {
    const path = this.tabs.popClosedPath();
    if (!path) return void this.toasts.toast("No closed tabs to reopen", "info");
    await this.openPath(path).catch((e) => this.toasts.toast(e.message, "error"));
  }

  cycleTab(direction: 1 | -1): void {
    this.tabs.cycle(direction);
  }

  activateTabIndex(index: number): void {
    this.tabs.activateIndex(index);
  }

  togglePinActive(): void {
    const t = this.tabs.active;
    if (t) this.tabs.togglePin(t.id);
  }

  toggleSidebar(force?: boolean): void {
    this.sidebarOpen = force ?? !this.sidebarOpen;
    this.sidebar.element.hidden = !this.sidebarOpen;
    this.sidebarResizer.hidden = !this.sidebarOpen;
    this.saveSession();
  }

  toggleTheme(): void {
    this.settings.set("theme", this.resolvedTheme === "dark" ? "light" : "dark");
  }

  toggleStatusBar(): void {
    this.settings.set("showStatusBar", !this.settings.value.showStatusBar);
  }

  toggleFullscreen(): void {
    void this.win.toggleFullscreen();
  }

  openSettings(): void {
    this.openPage("settings");
  }

  openPalette(): void {
    void this.services.recent.list().then((l) => (this.recentCache = l)).finally(() => this.palette.open());
  }

  async closeWindow(): Promise<void> {
    await this.win.close();
  }

  hasActiveFile(): boolean {
    return !!this.tabs.active?.path;
  }
}
