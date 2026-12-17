import type { CommandRegistry } from "../commands/registry";
import type { SettingsService } from "./settings-service";
import type { DialogService, FileService, Notifier, Prompter, RecentService, ShellService } from "./types";

/** Everything a viewer or UI part may depend on, injected (no globals). */
export interface AppServices {
  files: FileService;
  dialogs: DialogService;
  shell: ShellService;
  recent: RecentService;
  notifier: Notifier;
  prompter: Prompter;
  settings: SettingsService;
  commands: CommandRegistry;
}
