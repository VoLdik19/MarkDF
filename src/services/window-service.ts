import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { call } from "./ipc";

/** Window chrome and OS-level integration (custom title bar, drag-drop, launch args). */
export class WindowService {
  private win = getCurrentWindow();

  minimize = () => this.win.minimize();
  toggleMaximize = () => this.win.toggleMaximize();
  close = () => this.win.close();
  destroy = () => this.win.destroy();
  isMaximized = () => this.win.isMaximized();
  show = () => this.win.show();
  setTitle = (title: string) => this.win.setTitle(title);

  setZoom = (factor: number) => getCurrentWebview().setZoom(factor);

  async toggleFullscreen(): Promise<void> {
    await this.win.setFullscreen(!(await this.win.isFullscreen()));
  }

  onResized(handler: () => void): Promise<() => void> {
    return this.win.onResized(handler);
  }

  onCloseRequested(handler: (preventClose: () => void) => Promise<void> | void): Promise<() => void> {
    return this.win.onCloseRequested(async (event) => {
      let prevented = false;
      event.preventDefault();
      await handler(() => (prevented = true));
      if (!prevented) await this.win.destroy();
    });
  }

  onFilesDropped(handler: (paths: string[]) => void, onHover: (over: boolean) => void): Promise<() => void> {
    return getCurrentWebview().onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter" || p.type === "over") onHover(true);
      else if (p.type === "leave") onHover(false);
      else if (p.type === "drop") {
        onHover(false);
        handler(p.paths);
      }
    });
  }

  /** Files passed on the command line at startup (consumed once). */
  takeLaunchFiles(): Promise<string[]> {
    return call<string[]>("take_launch_files");
  }

  /** Files sent by a second app instance (e.g. double-clicking another file). */
  onOpenFiles(handler: (paths: string[]) => void): Promise<() => void> {
    return listen<string[]>("open-files", (e) => handler(e.payload));
  }
}
