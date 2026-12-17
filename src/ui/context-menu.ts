import { h } from "../core/dom";
import { icon } from "./icons";

export interface MenuItem {
  label: string;
  icon?: string;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  run?: () => void;
}
export type MenuEntry = MenuItem | "separator";

let current: { el: HTMLElement; cleanup: () => void } | null = null;

export function closeContextMenu(): void {
  current?.cleanup();
  current = null;
}

/** Shows a floating menu at viewport coords (x, y), kept inside the window. */
export function showMenu(entries: MenuEntry[], x: number, y: number): void {
  closeContextMenu();
  const el = h("div", { class: "menu", role: "menu" });
  for (const entry of entries) {
    if (entry === "separator") {
      el.appendChild(h("div", { class: "menu-sep" }));
      continue;
    }
    const item = h(
      "button",
      {
        class: `menu-item${entry.danger ? " danger" : ""}`,
        role: "menuitem",
        disabled: entry.disabled ?? false,
        onclick: () => {
          closeContextMenu();
          entry.run?.();
        },
      },
      h("span", { class: "menu-icon" }, entry.checked ? icon("check-square", 14) : entry.icon ? icon(entry.icon, 14) : null),
      h("span", { class: "menu-label" }, entry.label),
      entry.shortcut ? h("span", { class: "menu-shortcut" }, entry.shortcut) : null,
    );
    el.appendChild(item);
  }
  document.body.appendChild(el);
  const rect = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - rect.width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - rect.height - 4))}px`;

  const onDown = (e: Event) => {
    if (!el.contains(e.target as Node)) closeContextMenu();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") closeContextMenu();
  };
  setTimeout(() => {
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", closeContextMenu);
  });
  current = {
    el,
    cleanup: () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", closeContextMenu);
      el.remove();
    },
  };
}

/** Opens a menu directly beneath an element (for toolbar dropdowns). */
export function showMenuBelow(anchor: HTMLElement, entries: MenuEntry[]): void {
  const r = anchor.getBoundingClientRect();
  showMenu(entries, r.left, r.bottom + 4);
}
