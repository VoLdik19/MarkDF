import { samePath } from "../core/path";

/**
 * Remembers which on-disk version of a file each tab is showing, so a tab never silently overwrites
 * a newer one (saved by another tab of the same file, or by another program).
 */
export class VersionTracker {
  private seen = new Map<string, { path: string; mtime: number }>();

  constructor(private modifiedMs: (path: string) => Promise<number>) {}

  /** The tab has just loaded or written `path`. */
  async record(tabId: string, path: string): Promise<void> {
    try {
      this.seen.set(tabId, { path, mtime: await this.modifiedMs(path) });
    } catch {
      this.seen.delete(tabId);
    }
  }

  /** True when the file changed on disk after this tab last loaded or wrote it. */
  async isStale(tabId: string, path: string): Promise<boolean> {
    const known = this.seen.get(tabId);
    if (!known || !samePath(known.path, path)) return false;
    try {
      return (await this.modifiedMs(path)) !== known.mtime;
    } catch {
      return false; // deleted: writing it again loses nothing
    }
  }

  /** Other tabs showing the same file. */
  others(tabId: string, path: string): string[] {
    return [...this.seen].filter(([id, v]) => id !== tabId && samePath(v.path, path)).map(([id]) => id);
  }

  forget(tabId: string): void {
    this.seen.delete(tabId);
  }
}
