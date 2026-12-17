import { h, replaceChildren } from "../../core/dom";
import { DisposableBag } from "../../core/disposable";
import { DEFAULT_SETTINGS, SETTING_DEFS, type SettingDef, type Settings } from "../../domain/settings";
import { formatBinding } from "../../commands/keymap";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";

/** Generated entirely from SETTING_DEFS; add a descriptor and it shows up here. */
export class SettingsPage implements Viewer {
  readonly element = h("div", { class: "viewer page settings-page" });
  private bag = new DisposableBag();

  constructor(private host: ViewerHost) {}

  async load(): Promise<void> {
    const body = h("div", { class: "settings-inner" });
    this.element.appendChild(body);
    this.render(body);
  }

  private render(body: HTMLElement): void {
    const svc = this.host.services.settings;
    const groups = new Map<string, SettingDef[]>();
    for (const def of SETTING_DEFS) groups.set(def.group, [...(groups.get(def.group) ?? []), def]);

    const sections = [...groups].map(([group, defs]) =>
      h("section", { class: "settings-group" }, h("h2", null, group), ...defs.map((d) => this.row(d, svc.value))),
    );

    const shortcuts = this.host.services.commands
      .all()
      .filter((c) => c.keybinding)
      .sort((a, b) => a.title.localeCompare(b.title));

    replaceChildren(
      body,
      h("h1", null, "Settings"),
      h("p", { class: "settings-sub" }, "Changes are saved automatically."),
      ...sections,
      h(
        "section",
        { class: "settings-group" },
        h("h2", null, "Keyboard shortcuts"),
        h("div", { class: "shortcut-grid" }, ...shortcuts.flatMap((c) => [h("span", null, c.title), h("kbd", null, formatBinding(c.keybinding!))])),
      ),
      h("div", { class: "settings-footer" }, h("button", { class: "btn", onclick: () => { svc.reset(); this.render(body); } }, "Reset to defaults")),
    );
  }

  private row(def: SettingDef, values: Settings): HTMLElement {
    const svc = this.host.services.settings;
    const current = values[def.key];
    const set = (v: unknown) => svc.set(def.key, v as never);
    let control: HTMLElement;

    switch (def.type) {
      case "toggle":
        control = h("label", { class: "switch" }, h("input", { type: "checkbox", checked: Boolean(current), onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), h("span", { class: "switch-track" }));
        break;
      case "select":
        control = h(
          "select",
          { class: "select", onchange: (e: Event) => {
            const raw = (e.target as HTMLSelectElement).value;
            set(typeof DEFAULT_SETTINGS[def.key] === "number" ? Number(raw) : raw);
          } },
          ...def.options.map((o) => h("option", { value: o.value, selected: o.value === String(current) }, o.label)),
        );
        break;
      case "number": {
        const out = h("span", { class: "range-value" }, `${current}${def.unit ?? ""}`);
        const range = h("input", { class: "range", type: "range", min: def.min, max: def.max, step: def.step, value: String(current), oninput: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value);
          out.textContent = `${v}${def.unit ?? ""}`;
          set(v);
        } });
        control = h("div", { class: "range-wrap" }, range, out);
        break;
      }
      case "color":
        control = h(
          "div",
          { class: "swatches" },
          ...def.presets.map((c) => h("button", { class: `swatch${c === current ? " selected" : ""}`, style: { background: c }, title: c, "aria-label": c, onclick: () => { set(c); this.refreshSwatches(control, c); } })),
          h("input", { class: "swatch-custom", type: "color", value: String(current), title: "Custom color", oninput: (e: Event) => set((e.target as HTMLInputElement).value) }),
        );
        break;
      case "text":
        control = h("input", { class: "input", type: "text", value: String(current), placeholder: def.placeholder ?? "", onchange: (e: Event) => set((e.target as HTMLInputElement).value) });
        break;
    }
    return h("div", { class: "setting-row" }, h("div", { class: "setting-text" }, h("div", { class: "setting-label" }, def.label), def.description ? h("div", { class: "setting-desc" }, def.description) : null), control);
  }

  private refreshSwatches(container: HTMLElement, color: string): void {
    container.querySelectorAll<HTMLElement>(".swatch").forEach((s) => s.classList.toggle("selected", s.title === color));
  }

  onShow(): void {
    this.host.setStatus([]);
  }

  isDirty = () => false;
  save = async () => true;
  dispose(): void {
    this.bag.dispose();
  }
}

export const settingsPageFactory: ViewerFactory = {
  id: "settings",
  label: "Settings",
  pages: ["settings"],
  create: (_tab, host) => new SettingsPage(host),
};
