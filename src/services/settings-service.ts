import { Store } from "../core/store";
import { debounce } from "../core/timing";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../domain/settings";
import { call } from "./ipc";

/** Holds the live settings and persists changes (debounced). */
export class SettingsService {
  readonly store = new Store<Settings>({ ...DEFAULT_SETTINGS });
  private persist = debounce(() => {
    call("save_settings", { settings: this.store.get() }).catch((e) =>
      console.error("Could not save settings", e),
    );
  }, 300);

  async load(): Promise<void> {
    try {
      const raw = await call<unknown>("load_settings");
      this.store.set(sanitizeSettings(raw));
    } catch (e) {
      console.error("Could not load settings", e);
    }
  }

  get value(): Settings {
    return this.store.get();
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.store.set({ ...this.store.get(), [key]: value });
    this.persist();
  }

  reset(): void {
    this.store.set({ ...DEFAULT_SETTINGS });
    this.persist();
  }
}
