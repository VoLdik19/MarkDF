/** Service contracts. Viewers and UI depend on these interfaces, never on Tauri. */
import type { DirEntry, FileInfo } from "../domain/file";

export interface FileService {
  info(path: string): Promise<FileInfo>;
  readBytes(path: string): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  listDir(path: string): Promise<DirEntry[]>;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface DialogService {
  pickFiles(filters?: FileFilter[]): Promise<string[]>;
  pickFolder(): Promise<string | null>;
  pickSavePath(defaultPath: string, filters?: FileFilter[]): Promise<string | null>;
}

export interface ShellService {
  openExternal(url: string): Promise<void>;
  reveal(path: string): Promise<void>;
  copyText(text: string): Promise<void>;
}

export interface RecentService {
  list(): Promise<string[]>;
  push(path: string): Promise<string[]>;
  remove(path: string): Promise<string[]>;
  clear(): Promise<void>;
}

export type ToastKind = "info" | "success" | "error";

export interface Notifier {
  toast(message: string, kind?: ToastKind): void;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  /** Optional third choice (e.g. "Don't save"). */
  alternateLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export type ConfirmResult = "confirm" | "alternate" | "cancel";

export interface PromptOptions {
  title: string;
  label?: string;
  value?: string;
  placeholder?: string;
  type?: "text" | "password";
  confirmLabel?: string;
}

export interface Prompter {
  confirm(options: ConfirmOptions): Promise<ConfirmResult>;
  prompt(options: PromptOptions): Promise<string | null>;
}
