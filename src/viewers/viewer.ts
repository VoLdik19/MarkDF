/** Contracts every viewer implements. New formats = new ViewerFactory registered in main.ts. */
import type { Store } from "../core/store";
import type { Command } from "../commands/registry";
import type { FileKind } from "../domain/file";
import type { Settings } from "../domain/settings";
import type { Tab, PageId } from "../domain/tab";
import type { AppServices } from "../services/container";

export interface StatusItem {
  text: string;
  title?: string;
}

/** What a viewer may ask of the application shell. */
export interface ViewerHost {
  readonly services: AppServices;
  readonly settings: Store<Settings>;
  setDirty(dirty: boolean): void;
  setStatus(items: StatusItem[]): void;
  /** Records the file's current modified time so our own writes are not seen as external changes. */
  syncMtime(path: string): Promise<void>;
  /** Called after "Save As" so the tab follows the new file. */
  renamed(newPath: string): void;
  openPath(path: string): Promise<void>;
  /** Re-reads the recent list etc. after state-changing actions. */
  requestCommandRefresh(): void;
}

export interface Viewer {
  readonly element: HTMLElement;
  load(): Promise<void>;
  dispose(): void;
  isDirty(): boolean;
  save(): Promise<boolean>;
  saveAs?(): Promise<boolean>;
  /** Re-read from disk (used by F5 and external-change handling). */
  reload?(): Promise<void>;
  /** Called every time the tab becomes visible. */
  onShow?(): void;
  focus?(): void;
  commands?(): Command[];
}

export interface ViewerFactory {
  id: string;
  label: string;
  kinds?: FileKind[];
  pages?: PageId[];
  create(tab: Tab, host: ViewerHost): Viewer;
}
