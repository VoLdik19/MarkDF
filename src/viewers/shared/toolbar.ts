import { h, type Child } from "../../core/dom";
import { icon } from "../../ui/icons";

export interface ToolbarButtonOptions {
  icon: string;
  title: string;
  label?: string;
  onClick: (e: MouseEvent) => void;
  active?: boolean;
}

export function toolButton(opts: ToolbarButtonOptions): HTMLButtonElement {
  const btn = h(
    "button",
    {
      class: `tool-btn${opts.active ? " active" : ""}${opts.label ? " with-label" : ""}`,
      title: opts.title,
      "aria-label": opts.title,
      onclick: opts.onClick,
    },
    icon(opts.icon, 16),
    opts.label ? h("span", null, opts.label) : null,
  );
  return btn;
}

export function setActive(btn: HTMLElement, active: boolean): void {
  btn.classList.toggle("active", active);
  btn.setAttribute("aria-pressed", String(active));
}

export function toolSeparator(): HTMLElement {
  return h("span", { class: "tool-sep" });
}

export function toolbar(...children: Child[]): HTMLElement {
  return h("div", { class: "toolbar" }, ...children);
}

export function spacer(): HTMLElement {
  return h("span", { class: "spacer" });
}

export interface SegmentOption<T extends string> {
  value: T;
  title: string;
  icon: string;
  label?: string;
}

/** A segmented control (radio-like button group). */
export function segmented<T extends string>(
  options: SegmentOption<T>[],
  initial: T,
  onChange: (value: T) => void,
): { element: HTMLElement; set(value: T): void } {
  const buttons = new Map<T, HTMLButtonElement>();
  const element = h("div", { class: "segmented", role: "group" });
  const set = (value: T) => buttons.forEach((b, v) => setActive(b, v === value));
  for (const o of options) {
    const b = toolButton({ icon: o.icon, title: o.title, label: o.label, onClick: () => { set(o.value); onChange(o.value); } });
    buttons.set(o.value, b);
    element.appendChild(b);
  }
  set(initial);
  return { element, set };
}
