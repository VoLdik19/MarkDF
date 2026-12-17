import type { FileKind } from "./file";

export type PageId = "start" | "settings";

export interface Tab {
  id: string;
  /** Absolute path for file tabs, undefined for built-in pages. */
  path?: string;
  /** Set for built-in pages such as the start page and settings. */
  page?: PageId;
  title: string;
  kind: FileKind | "page";
  dirty: boolean;
  pinned: boolean;
}
