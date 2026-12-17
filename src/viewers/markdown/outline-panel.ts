import { h, replaceChildren } from "../../core/dom";
import type { Heading } from "./renderer";

/** Table-of-contents side panel. Knows nothing about Markdown, only headings. */
export class OutlinePanel {
  readonly element = h("aside", { class: "md-outline", "aria-label": "Outline" });

  constructor(private onSelect: (heading: Heading) => void) {
    this.update([]);
  }

  update(headings: Heading[]): void {
    const minLevel = Math.min(6, ...headings.map((x) => x.level));
    replaceChildren(
      this.element,
      h("div", { class: "side-title" }, "Outline"),
      headings.length === 0
        ? h("div", { class: "side-empty" }, "No headings")
        : h(
            "ul",
            { class: "outline-list" },
            ...headings.map((hd) =>
              h(
                "li",
                null,
                h(
                  "button",
                  {
                    class: "outline-item",
                    style: { paddingLeft: `${10 + (hd.level - minLevel) * 14}px` },
                    title: hd.text,
                    onclick: () => this.onSelect(hd),
                  },
                  hd.text,
                ),
              ),
            ),
          ),
    );
  }
}
