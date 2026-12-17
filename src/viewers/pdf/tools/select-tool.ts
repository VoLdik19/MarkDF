import {
  resizeByHandle,
  translate,
  type Annotation,
  type CornerName,
  type HandleName,
  type Rect,
} from "../model";
import type { PageView } from "../page-view";
import { trackDrag, type Tool, type ToolContext } from "./tool";

/** Selects, moves and resizes annotations; clicking elsewhere keeps normal text selection. */
export class SelectTool implements Tool {
  readonly id = "select" as const;
  readonly label = "Select";
  readonly icon = "pointer";
  readonly shortcut = "V";
  readonly cursor = "default";
  readonly capturesPointer = false;

  pointerDown(ctx: ToolContext, page: PageView, e: PointerEvent): void {
    const target = e.target as Element;
    const handle = target.closest("[data-handle]")?.getAttribute("data-handle") as HandleName | null | undefined;
    const aid = target.closest("[data-aid]")?.getAttribute("data-aid");

    if (handle && ctx.selectedId) {
      const original = ctx.session.get(ctx.selectedId);
      if (original) return this.drag(ctx, page, e, original, handle);
    }
    if (!aid) {
      ctx.select(null);
      return;
    }
    const annotation = ctx.session.get(aid);
    if (!annotation) return;
    ctx.select(aid);
    if (annotation.type === "text" && e.detail >= 2) {
      e.preventDefault();
      ctx.editText(page, annotation.x, annotation.y, annotation);
      return;
    }
    this.drag(ctx, page, e, annotation, null);
  }

  private drag(ctx: ToolContext, page: PageView, e: PointerEvent, original: Annotation, handle: HandleName | null): void {
    e.preventDefault();
    const [sx, sy] = page.pointFromEvent(e);
    let started = false;
    trackDrag(
      (ev) => {
        const [px, py] = page.pointFromEvent(ev);
        if (!started) {
          if (Math.hypot(px - sx, py - sy) < 2) return;
          started = true;
          ctx.session.beginTransient();
        }
        ctx.session.setTransient(original.id, handle ? this.resized(original, handle, px, py) : translate(original, px - sx, py - sy));
      },
      () => {
        if (started) ctx.session.endTransient();
      },
    );
  }

  private resized(a: Annotation, handle: HandleName, px: number, py: number): Annotation {
    if ((a.type === "line" || a.type === "arrow") && (handle === "p1" || handle === "p2")) {
      return handle === "p1" ? { ...a, x1: px, y1: py } : { ...a, x2: px, y2: py };
    }
    if (a.type === "rect" || a.type === "ellipse" || a.type === "whiteout" || a.type === "image") {
      return resizeByHandle<Annotation & Rect>(a, handle as CornerName, px, py);
    }
    return a;
  }
}
