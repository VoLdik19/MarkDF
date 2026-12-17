import type { Command } from "./registry";

/** What the built-in commands need from the application. Keeps this file free of UI details. */
export interface AppActions {
  openFilesDialog(): Promise<void>;
  openFolderDialog(): Promise<void>;
  newMarkdownFile(): Promise<void>;
  saveActive(): Promise<void>;
  saveActiveAs(): Promise<void>;
  reloadActive(): Promise<void>;
  revealActive(): void;
  copyActivePath(): Promise<void>;
  newTab(): void;
  closeActive(): void;
  closeOthers(): void;
  reopenClosed(): Promise<void>;
  cycleTab(direction: 1 | -1): void;
  activateTabIndex(index: number): void;
  togglePinActive(): void;
  toggleSidebar(): void;
  toggleTheme(): void;
  toggleStatusBar(): void;
  toggleFullscreen(): void;
  openSettings(): void;
  openPalette(): void;
  closeWindow(): void;
  hasActiveFile(): boolean;
}

export function builtinCommands(a: AppActions): Command[] {
  const file = "File";
  const tab = "Tab";
  const view = "View";
  const cmds: Command[] = [
    { id: "file.open", title: "Open file…", category: file, keybinding: "Ctrl+O", run: () => a.openFilesDialog() },
    { id: "folder.open", title: "Open folder…", category: file, keybinding: "Ctrl+Shift+O", run: () => a.openFolderDialog() },
    { id: "file.newMarkdown", title: "New Markdown file…", category: file, keybinding: "Ctrl+N", run: () => a.newMarkdownFile() },
    { id: "file.save", title: "Save", category: file, keybinding: "Ctrl+S", run: () => a.saveActive() },
    { id: "file.saveAs", title: "Save as…", category: file, keybinding: "Ctrl+Shift+S", run: () => a.saveActiveAs() },
    { id: "file.reload", title: "Reload from disk", category: file, keybinding: "F5", enabled: () => a.hasActiveFile(), run: () => a.reloadActive() },
    { id: "file.reveal", title: "Show in folder", category: file, enabled: () => a.hasActiveFile(), run: () => a.revealActive() },
    { id: "file.copyPath", title: "Copy file path", category: file, enabled: () => a.hasActiveFile(), run: () => a.copyActivePath() },
    { id: "app.quit", title: "Quit", category: file, keybinding: "Ctrl+Q", run: () => a.closeWindow() },

    { id: "tab.new", title: "New tab", category: tab, keybinding: "Ctrl+T", run: () => a.newTab() },
    { id: "tab.close", title: "Close tab", category: tab, keybinding: "Ctrl+W", run: () => a.closeActive() },
    { id: "tab.closeOthers", title: "Close other tabs", category: tab, run: () => a.closeOthers() },
    { id: "tab.reopen", title: "Reopen closed tab", category: tab, keybinding: "Ctrl+Shift+T", run: () => a.reopenClosed() },
    { id: "tab.next", title: "Next tab", category: tab, keybinding: "Ctrl+Tab", run: () => a.cycleTab(1) },
    { id: "tab.prev", title: "Previous tab", category: tab, keybinding: "Ctrl+Shift+Tab", run: () => a.cycleTab(-1) },
    { id: "tab.next2", title: "Next tab", category: tab, keybinding: "Ctrl+PageDown", hidden: true, run: () => a.cycleTab(1) },
    { id: "tab.prev2", title: "Previous tab", category: tab, keybinding: "Ctrl+PageUp", hidden: true, run: () => a.cycleTab(-1) },
    { id: "tab.pin", title: "Pin / unpin tab", category: tab, run: () => a.togglePinActive() },

    { id: "view.sidebar", title: "Toggle explorer sidebar", category: view, keybinding: "Ctrl+Shift+B", run: () => a.toggleSidebar() },
    { id: "view.theme", title: "Toggle light / dark theme", category: view, keybinding: "Ctrl+Shift+L", run: () => a.toggleTheme() },
    { id: "view.statusbar", title: "Toggle status bar", category: view, run: () => a.toggleStatusBar() },
    { id: "view.fullscreen", title: "Toggle full screen", category: view, keybinding: "F11", run: () => a.toggleFullscreen() },
    { id: "app.settings", title: "Open settings", category: view, keybinding: "Ctrl+,", run: () => a.openSettings() },
    { id: "app.palette", title: "Command palette", category: view, keybinding: "Ctrl+Shift+P", run: () => a.openPalette() },
    { id: "app.palette2", title: "Command palette", category: view, keybinding: "F1", hidden: true, run: () => a.openPalette() },
  ];
  for (let i = 1; i <= 9; i++) {
    cmds.push({ id: `tab.goto${i}`, title: `Go to tab ${i}`, category: tab, keybinding: `Ctrl+${i}`, hidden: true, run: () => a.activateTabIndex(i - 1) });
  }
  return cmds;
}
