import { mergeLineRects, type Rect } from "../model";
import type { PageView } from "../page-view";
import type { PickedImage, Tool, ToolContext } from "./tool";

/** Click to add text, or click existing text to edit it. */
export class TextTool implements Tool {
  readonly id = "text" as const;
  readonly label = "Add text (also covers old text)";
  readonly icon = "type";
  readonly shortcut = "T";
  readonly cursor = "text";
  readonly capturesPointer = true;

  pointerDown(ctx: ToolContext, page: PageView, e: PointerEvent): void {
    e.preventDefault();
    const aid = (e.target as Element).closest("[data-aid]")?.getAttribute("data-aid");
    const existing = aid ? ctx.session.get(aid) : undefined;
    if (existing?.type === "text") return ctx.editText(page, existing.x, existing.y, existing);
    // Clicking the PDF's own text replaces it (the text layer sits below the drawing overlay).
    const span = page.textSpanAt(e.clientX, e.clientY);
    if (span) return ctx.replaceOriginalText(page, span);
    const [x, y] = page.pointFromEvent(e);
    ctx.editText(page, x, y);
  }
}

/** Select text with the mouse, release to highlight it. */
export class HighlightTool implements Tool {
  readonly id = "highlight" as const;
  readonly label = "Highlight text";
  readonly icon = "highlighter";
  readonly shortcut = "H";
  readonly cursor = "text";
  readonly capturesPointer = false;

  pointerDown(ctx: ToolContext, page: PageView): void {
    const up = () => {
      window.removeEventListener("pointerup", up);
      // Let the browser finalise the selection first.
      setTimeout(() => this.commit(ctx, page), 0);
    };
    window.addEventListener("pointerup", up);
  }

  private commit(ctx: ToolContext, page: PageView): void {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const pageBox = page.element.getBoundingClientRect();
    const rects: Rect[] = [];
    for (let i = 0; i < sel.rangeCount; i++) {
      for (const c of sel.getRangeAt(i).getClientRects()) {
        const inside = c.right > pageBox.left && c.left < pageBox.right && c.bottom > pageBox.top && c.top < pageBox.bottom;
        if (inside) rects.push(page.rectFromClient(c));
      }
    }
    const merged = mergeLineRects(rects);
    sel.removeAllRanges();
    if (merged.length === 0) return;
    ctx.session.add({ id: ctx.session.newId(), page: page.index, type: "highlight", rects: merged, color: ctx.options.highlightColor });
  }
}

/** Click to place an image (or signature) chosen when the tool is activated. */
export class ImageTool implements Tool {
  readonly id: "image" | "signature";
  readonly label: string;
  readonly icon: string;
  readonly cursor = "copy";
  readonly capturesPointer = true;
  private pending: PickedImage | null = null;

  constructor(private kind: "image" | "signature") {
    this.id = kind;
    this.label = kind === "image" ? "Insert image…" : "Insert signature…";
    this.icon = kind === "image" ? "image-plus" : "signature";
  }

  async onActivate(ctx: ToolContext): Promise<void> {
    this.pending = await (this.kind === "image" ? ctx.pickImage() : ctx.pickSignature());
    if (!this.pending) ctx.setTool("select");
  }

  onDeactivate(): void {
    this.pending = null;
  }

  pointerDown(ctx: ToolContext, page: PageView, e: PointerEvent): void {
    const img = this.pending;
    if (!img) return;
    e.preventDefault();
    const [cx, cy] = page.pointFromEvent(e);
    const maxW = Math.min(this.kind === "signature" ? 180 : 260, page.width * 0.6);
    const w = Math.min(maxW, img.width);
    const h = (img.height / img.width) * w;
    const id = ctx.session.newId();
    ctx.session.add({
      id, page: page.index, type: "image", mime: img.mime, data: img.data,
      x: Math.max(0, Math.min(page.width - w, cx - w / 2)),
      y: Math.max(0, Math.min(page.height - h, cy - h / 2)),
      w, h,
    });
    ctx.select(id);
    ctx.setTool("select");
  }
}
