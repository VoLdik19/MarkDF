import { basename } from "../../core/path";
import type { FileFilter } from "../../services/types";
import type { ViewerHost } from "../viewer";

/** Load / save / save-as / dirty tracking for one text file. Composed by text-based viewers. */
export class TextFileSession {
  private savedText = "";

  constructor(
    private currentPath: string,
    private host: ViewerHost,
  ) {}

  get path(): string {
    return this.currentPath;
  }

  get name(): string {
    return basename(this.currentPath);
  }

  async load(): Promise<string> {
    const text = await this.host.services.files.readText(this.currentPath);
    this.savedText = text;
    await this.host.syncMtime(this.currentPath);
    return text;
  }

  isDirty(currentText: string): boolean {
    return currentText !== this.savedText;
  }

  async save(text: string): Promise<void> {
    await this.host.services.files.writeText(this.currentPath, text);
    this.savedText = text;
    await this.host.syncMtime(this.currentPath);
  }

  /** Returns false when the user cancels the dialog. */
  async saveAs(text: string, filters?: FileFilter[]): Promise<boolean> {
    const target = await this.host.services.dialogs.pickSavePath(this.currentPath, filters);
    if (!target) return false;
    await this.host.services.files.writeText(target, text);
    this.currentPath = target;
    this.savedText = text;
    await this.host.syncMtime(target);
    this.host.renamed(target);
    return true;
  }
}
