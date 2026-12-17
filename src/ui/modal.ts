import { h } from "../core/dom";
import type { ConfirmOptions, ConfirmResult, PromptOptions, Prompter } from "../services/types";

export interface ModalHandle {
  body: HTMLElement;
  close(): void;
}

/** Opens a centred dialog over the app. Escape / backdrop click calls onDismiss. */
export function openModal(content: HTMLElement, onDismiss: () => void, wide = false): ModalHandle {
  const previousFocus = document.activeElement as HTMLElement | null;
  const dialog = h("div", { class: `modal${wide ? " modal-wide" : ""}`, role: "dialog", "aria-modal": "true" }, content);
  const backdrop = h("div", { class: "modal-backdrop" }, dialog);
  const keyHandler = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onDismiss();
    }
  };
  backdrop.addEventListener("mousedown", (e) => {
    if (e.target === backdrop) onDismiss();
  });
  document.addEventListener("keydown", keyHandler, true);
  document.body.appendChild(backdrop);
  return {
    body: dialog,
    close() {
      document.removeEventListener("keydown", keyHandler, true);
      backdrop.remove();
      previousFocus?.focus?.();
    },
  };
}

/** Confirm and prompt dialogs, implementing the Prompter contract. */
export class ModalPrompter implements Prompter {
  confirm(options: ConfirmOptions): Promise<ConfirmResult> {
    return new Promise((resolve) => {
      let handle: ModalHandle;
      const done = (r: ConfirmResult) => {
        handle.close();
        resolve(r);
      };
      const confirmBtn = h(
        "button",
        { class: `btn ${options.danger ? "btn-danger" : "btn-primary"}`, onclick: () => done("confirm") },
        options.confirmLabel ?? "OK",
      );
      const content = h(
        "div",
        { class: "modal-content" },
        h("h2", { class: "modal-title" }, options.title),
        h("p", { class: "modal-text" }, options.message),
        h(
          "div",
          { class: "modal-actions" },
          h("button", { class: "btn", onclick: () => done("cancel") }, options.cancelLabel ?? "Cancel"),
          options.alternateLabel
            ? h("button", { class: "btn", onclick: () => done("alternate") }, options.alternateLabel)
            : null,
          confirmBtn,
        ),
      );
      handle = openModal(content, () => done("cancel"));
      confirmBtn.focus();
    });
  }

  prompt(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => {
      let handle: ModalHandle;
      const done = (value: string | null) => {
        handle.close();
        resolve(value);
      };
      const input = h("input", {
        class: "input",
        type: options.type ?? "text",
        value: options.value ?? "",
        placeholder: options.placeholder ?? "",
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === "Enter") done(input.value);
        },
      });
      const content = h(
        "div",
        { class: "modal-content" },
        h("h2", { class: "modal-title" }, options.title),
        options.label ? h("label", { class: "modal-text" }, options.label) : null,
        input,
        h(
          "div",
          { class: "modal-actions" },
          h("button", { class: "btn", onclick: () => done(null) }, "Cancel"),
          h("button", { class: "btn btn-primary", onclick: () => done(input.value) }, options.confirmLabel ?? "OK"),
        ),
      );
      handle = openModal(content, () => done(null));
      input.focus();
      input.select();
    });
  }
}
