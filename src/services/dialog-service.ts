import { open, save } from "@tauri-apps/plugin-dialog";
import { OPEN_FILTERS } from "../domain/file";
import type { DialogService, FileFilter } from "./types";

export class TauriDialogService implements DialogService {
  async pickFiles(filters: FileFilter[] = OPEN_FILTERS): Promise<string[]> {
    const result = await open({ multiple: true, directory: false, filters });
    if (!result) return [];
    return Array.isArray(result) ? result : [result];
  }

  async pickFolder(): Promise<string | null> {
    const result = await open({ directory: true, multiple: false });
    return typeof result === "string" ? result : null;
  }

  async pickSavePath(defaultPath: string, filters?: FileFilter[]): Promise<string | null> {
    return (await save({ defaultPath, filters })) ?? null;
  }
}
