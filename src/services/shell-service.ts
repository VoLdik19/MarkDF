import { call } from "./ipc";
import type { ShellService } from "./types";

export class TauriShellService implements ShellService {
  async openExternal(url: string): Promise<void> {
    await call<void>("open_external", { url });
  }

  async reveal(path: string): Promise<void> {
    await call<void>("reveal_in_folder", { path });
  }

  async copyText(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
  }
}
