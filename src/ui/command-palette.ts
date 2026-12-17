import { h, replaceChildren } from "../core/dom";
import { fuzzyFilter } from "../core/fuzzy";
import { openModal, type ModalHandle } from "./modal";
import { formatBinding } from "../commands/keymap";

export interface PaletteItem {
  title: string;
  subtitle?: string;
  keybinding?: string;
  group: string;
  run: () => void | Promise<void>;
}

/** Quick-open style palette. Items come from a provider so it never goes stale. */
export class CommandPalette {
  private handle: ModalHandle | null = null;

  constructor(private getItems: () => PaletteItem[]) {}

  get isOpen(): boolean {
    return this.handle !== null;
  }

  open(initialQuery = ""): void {
    if (this.handle) return this.close();
    const items = this.getItems();
    let filtered = items;
    let index = 0;
    const list = h("div", { class: "palette-list", role: "listbox" });
    const input = h("input", { class: "palette-input", type: "text", placeholder: "Type a command, tab or recent file…", value: initialQuery, spellcheck: false });

    const render = () => {
      filtered = fuzzyFilter(items, input.value, (i) => `${i.title} ${i.subtitle ?? ""}`).slice(0, 60);
      index = Math.min(index, Math.max(0, filtered.length - 1));
      replaceChildren(
        list,
        ...(filtered.length === 0
          ? [h("div", { class: "side-empty" }, "No matches")]
          : filtered.map((item, i) =>
              h(
                "div",
                {
                  class: `palette-item${i === index ? " active" : ""}`,
                  role: "option",
                  onmousemove: () => { if (index !== i) { index = i; mark(); } },
                  onclick: () => choose(i),
                },
                h("span", { class: "palette-group" }, item.group),
                h("span", { class: "palette-title" }, item.title),
                item.subtitle ? h("span", { class: "palette-sub" }, item.subtitle) : null,
                item.keybinding ? h("kbd", null, formatBinding(item.keybinding)) : null,
              ),
            )),
      );
    };
    const mark = () => {
      [...list.children].forEach((el, i) => el.classList.toggle("active", i === index));
      (list.children[index] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
    };
    const choose = (i: number) => {
      const item = filtered[i];
      this.close();
      if (item) setTimeout(() => void item.run(), 0);
    };
    input.addEventListener("input", () => { index = 0; render(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); index = Math.min(filtered.length - 1, index + 1); mark(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); index = Math.max(0, index - 1); mark(); }
      else if (e.key === "Enter") { e.preventDefault(); choose(index); }
    });

    this.handle = openModal(h("div", { class: "palette" }, input, list), () => this.close());
    this.handle.body.parentElement?.classList.add("palette-backdrop");
    render();
    input.focus();
  }

  close(): void {
    this.handle?.close();
    this.handle = null;
  }
}
