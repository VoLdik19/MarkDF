import { h, replaceChildren } from "../core/dom";
import type { StatusItem } from "../viewers/viewer";
import { icon } from "./icons";

export interface StatusBarActions {
  toggleSidebar(): void;
  toggleTheme(): void;
  openSettings(): void;
  revealActive(): void;
}

export class StatusBar {
  readonly element = h("footer", { class: "statusbar" });
  private pathEl = h("button", { class: "status-path", title: "Show in folder", onclick: () => this.actions.revealActive() });
  private itemsEl = h("div", { class: "status-items" });
  private themeBtn = h("button", { class: "status-btn", title: "Toggle light / dark theme", "aria-label": "Toggle theme", onclick: () => this.actions.toggleTheme() });

  constructor(private actions: StatusBarActions) {
    this.element.append(
      h("button", { class: "status-btn", title: "Toggle explorer (Ctrl+Shift+B)", "aria-label": "Toggle explorer", onclick: () => actions.toggleSidebar() }, icon("panel-left", 14)),
      this.pathEl,
      h("span", { class: "spacer" }),
      this.itemsEl,
      this.themeBtn,
      h("button", { class: "status-btn", title: "Settings (Ctrl+,)", "aria-label": "Settings", onclick: () => actions.openSettings() }, icon("settings", 14)),
    );
  }

  setPath(path: string | undefined): void {
    this.pathEl.textContent = path ?? "";
    this.pathEl.hidden = !path;
  }

  setItems(items: StatusItem[]): void {
    replaceChildren(this.itemsEl, ...items.map((i) => h("span", { class: "status-item", title: i.title ?? "" }, i.text)));
  }

  setTheme(theme: "dark" | "light"): void {
    replaceChildren(this.themeBtn, icon(theme === "dark" ? "sun" : "moon", 14));
  }
}
