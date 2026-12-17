import type { FileService } from "./types";

/**
 * Polls file modification times and reports files changed by something else.
 * Viewers call `markSynced` after loading or saving so their own writes are ignored.
 */
export class ChangeWatcher {
  private known = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private files: FileService,
    private getWatchedPaths: () => string[],
    private onChanged: (path: string) => void,
    private intervalMs = 2000,
  ) {}

  markSynced(path: string, modifiedMs: number): void {
    this.known.set(path.toLowerCase(), modifiedMs);
  }

  forget(path: string): void {
    this.known.delete(path.toLowerCase());
  }

  start(): void {
    this.stop();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async tick(): Promise<void> {
    for (const path of this.getWatchedPaths()) {
      const key = path.toLowerCase();
      const known = this.known.get(key);
      if (known === undefined) continue;
      try {
        const info = await this.files.info(path);
        if (info.modified_ms !== known) {
          this.known.set(key, info.modified_ms);
          this.onChanged(path);
        }
      } catch {
        /* file may be temporarily locked or deleted; ignore */
      }
    }
  }
}
