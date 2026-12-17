import { call } from "./ipc";
import type { RecentService } from "./types";

export class TauriRecentService implements RecentService {
  list(): Promise<string[]> {
    return call<string[]>("get_recent");
  }

  push(path: string): Promise<string[]> {
    return call<string[]>("push_recent", { path });
  }

  remove(path: string): Promise<string[]> {
    return call<string[]>("remove_recent", { path });
  }

  async clear(): Promise<void> {
    await call<void>("clear_recent");
  }
}
