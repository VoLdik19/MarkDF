import { h, replaceChildren } from "../core/dom";
import type { Tab } from "../domain/tab";
import type { TabManager } from "../domain/tab-manager";
import { icon, iconForKind } from "./icons";
import { showMenu, type MenuEntry } from "./context-menu";

export interface TitleBarActions {
  newTab(): void;
  requestClose(id: string): void;
  requestCloseMany(ids: string[]): void;
  reveal(path: string): void;
  copyPath(path: string): void;
  openPalette(): void;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  reopenClosed(): void;
}

/** Browser-style tab strip embedded in a custom window title bar. */
export class TitleBar {
  readonly element = h("header", { class: "titlebar", "data-tauri-drag-region": true });
  private strip = h("div", { class: "tab-strip", role: "tablist" });
  private maxBtn = h("button", { class: "win-btn", title: "Maximize", "aria-label": "Maximize", onclick: () => this.actions.toggleMaximize() }, icon("maximize", 12));
  private dropMarker = h("div", { class: "tab-drop-marker" });

  constructor(
    private tabs: TabManager,
    private actions: TitleBarActions,
  ) {
    const newBtn = h("button", { class: "tab-new", title: "New tab (Ctrl+T)", "aria-label": "New tab", onclick: () => actions.newTab() }, icon("plus", 16));
    this.element.append(
      h("div", { class: "titlebar-brand", "data-tauri-drag-region": true }, h("img", { src: "/app-icon.png", alt: "", draggable: false })),
      this.strip,
      newBtn,
      h("div", { class: "titlebar-spacer", "data-tauri-drag-region": true }),
      h("button", { class: "win-btn palette-btn", title: "Command palette (Ctrl+Shift+P)", "aria-label": "Command palette", onclick: () => actions.openPalette() }, icon("command", 15)),
      h(
        "div",
        { class: "win-controls" },
        h("button", { class: "win-btn", title: "Minimize", "aria-label": "Minimize", onclick: () => actions.minimize() }, icon("minus", 12)),
        this.maxBtn,
        h("button", { class: "win-btn win-close", title: "Close", "aria-label": "Close", onclick: () => actions.close() }, icon("x", 14)),
      ),
    );
    this.strip.addEventListener("wheel", (e) => {
      if (e.deltaY !== 0) { this.strip.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    tabs.events.on("change", () => this.render());
    this.render();
  }

  setMaximized(maximized: boolean): void {
    replaceChildren(this.maxBtn, icon(maximized ? "restore" : "maximize", 12));
    this.maxBtn.title = maximized ? "Restore" : "Maximize";
  }

  private render(): void {
    const active = this.tabs.active;
    replaceChildren(this.strip, ...this.tabs.tabs.map((t) => this.tabElement(t, t.id === active?.id)));
    this.strip.appendChild(this.dropMarker);
    this.strip.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  private tabElement(tab: Tab, isActive: boolean): HTMLElement {
    const el = h(
      "div",
      {
        class: `tab${isActive ? " active" : ""}${tab.pinned ? " pinned" : ""}${tab.dirty ? " dirty" : ""}`,
        role: "tab",
        "aria-selected": String(isActive),
        title: tab.path ?? tab.title,
        dataset: { id: tab.id },
      },
      h("span", { class: "tab-icon" }, icon(iconForKind(tab.kind), 15)),
      tab.pinned ? null : h("span", { class: "tab-title" }, tab.title),
      h(
        "button",
        {
          class: "tab-close",
          title: tab.pinned ? "Unpin" : "Close (Ctrl+W)",
          "aria-label": "Close tab",
          onpointerdown: (e: Event) => e.stopPropagation(),
          onclick: (e: Event) => { e.stopPropagation(); tab.pinned ? this.tabs.togglePin(tab.id) : this.actions.requestClose(tab.id); },
        },
        h("span", { class: "dirty-dot" }),
        icon(tab.pinned ? "pin" : "x", 13),
      ),
    );
    // Middle click closes the tab (like a browser). mousedown is cancelled so WebView2 doesn't start auto-scroll.
    el.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });
    el.addEventListener("mouseup", (e) => { if (e.button === 1) { e.preventDefault(); this.actions.requestClose(tab.id); } });
    el.addEventListener("auxclick", (e) => { if (e.button === 1) e.preventDefault(); });
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); this.showTabMenu(tab, e.clientX, e.clientY); });
    this.attachDrag(el, tab);
    return el;
  }

  private showTabMenu(tab: Tab, x: number, y: number): void {
    const others = this.tabs.idsOtherThan(tab.id);
    const right = this.tabs.idsToRightOf(tab.id);
    const entries: MenuEntry[] = [
      { label: "Close", icon: "x", shortcut: "Ctrl+W", run: () => this.actions.requestClose(tab.id) },
      { label: "Close others", disabled: others.length === 0, run: () => this.actions.requestCloseMany(others) },
      { label: "Close tabs to the right", disabled: right.length === 0, run: () => this.actions.requestCloseMany(right) },
      "separator",
      { label: tab.pinned ? "Unpin tab" : "Pin tab", icon: "pin", run: () => this.tabs.togglePin(tab.id) },
      { label: "Reopen closed tab", shortcut: "Ctrl+Shift+T", run: () => this.actions.reopenClosed() },
    ];
    if (tab.path) {
      entries.push("separator",
        { label: "Show in folder", icon: "folder", run: () => this.actions.reveal(tab.path!) },
        { label: "Copy path", icon: "copy", run: () => this.actions.copyPath(tab.path!) });
    }
    showMenu(entries, x, y);
  }

  /** Pointer-based reorder (HTML5 drag & drop is unreliable with native file-drop enabled). */
  private attachDrag(el: HTMLElement, tab: Tab): void {
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const startX = e.clientX;
      let dragging = false;
      el.setPointerCapture(e.pointerId);
      let target = this.tabs.tabs.findIndex((t) => t.id === tab.id);
      const others = () => [...this.strip.querySelectorAll<HTMLElement>(".tab")].filter((n) => n !== el);

      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        if (!dragging && Math.abs(dx) < 6) return;
        if (!dragging) { dragging = true; el.classList.add("dragging"); }
        el.style.transform = `translateX(${dx}px)`;
        const center = el.getBoundingClientRect().left + el.offsetWidth / 2;
        const list = others();
        target = list.filter((n) => n.getBoundingClientRect().left + n.offsetWidth / 2 < center).length;
        const ref = list[target];
        const stripRect = this.strip.getBoundingClientRect();
        const x = ref ? ref.getBoundingClientRect().left : (list.at(-1)?.getBoundingClientRect().right ?? stripRect.left);
        this.dropMarker.style.display = "block";
        this.dropMarker.style.left = `${x - stripRect.left + this.strip.scrollLeft}px`;
      };
      const up = (ev: PointerEvent) => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        this.dropMarker.style.display = "none";
        if (dragging) {
          el.style.transform = "";
          el.classList.remove("dragging");
          try { el.releasePointerCapture(ev.pointerId); } catch { /* already released */ }
          this.tabs.move(tab.id, target);
        } else this.tabs.activate(tab.id);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }
}
