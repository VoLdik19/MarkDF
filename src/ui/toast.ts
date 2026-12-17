import { h } from "../core/dom";
import type { Notifier, ToastKind } from "../services/types";

export class ToastHost implements Notifier {
  private root = h("div", { class: "toasts", role: "status", "aria-live": "polite" });

  mount(parent: HTMLElement): void {
    parent.appendChild(this.root);
  }

  toast(message: string, kind: ToastKind = "info"): void {
    const el = h("div", { class: `toast toast-${kind}` }, message);
    this.root.appendChild(el);
    const ttl = kind === "error" ? 6000 : 2800;
    setTimeout(() => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 250);
    }, ttl);
    while (this.root.children.length > 4) this.root.firstElementChild?.remove();
  }
}
