import { renderAnnotation } from "../annotation-svg";
import { normalizeRect, type Annotation, type Point } from "../model";
import type { PageView } from "../page-view";
import { trackDrag, type Tool, type ToolContext, type ToolId } from "./tool";

type ShapeKind = "rect" | "ellipse" | "whiteout" | "line" | "arrow";

const SHAPES: Record<ShapeKind, { label: string; icon: string; shortcut?: string }> = {
  rect: { label: "Rectangle", icon: "rect", shortcut: "R" },
  ellipse: { label: "Ellipse", icon: "ellipse", shortcut: "O" },
  line: { label: "Line", icon: "line", shortcut: "L" },
  arrow: { label: "Arrow", icon: "arrow", shortcut: "A" },
  whiteout: { label: "Whiteout (cover content)", icon: "eraser", shortcut: "W" },
};

/** Drag to draw a rectangle, ellipse, line, arrow or whiteout box. */
export class ShapeTool implements Tool {
  readonly id: ToolId;
  readonly label: string;
  readonly icon: string;
  readonly shortcut?: string;
  readonly cursor = "crosshair";
  readonly capturesPointer = true;

  constructor(private kind: ShapeKind) {
    this.id = kind;
    this.label = SHAPES[kind].label;
    this.icon = SHAPES[kind].icon;
    this.shortcut = SHAPES[kind].shortcut;
  }

  pointerDown(ctx: ToolContext, page: PageView, e: PointerEvent): void {
    e.preventDefault();
    const [x0, y0] = page.pointFromEvent(e);
    const make = (x1: number, y1: number): Annotation => this.build(ctx, page.index, x0, y0, x1, y1);
    let current = make(x0, y0);
    trackDrag(
      (ev) => {
        const [x, y] = page.pointFromEvent(ev);
        current = make(x, y);
        page.draftGroup.replaceChildren(renderAnnotation(current));
      },
      () => {
        page.clearDraft();
        if (!this.isBigEnough(current)) return;
        ctx.session.add(current);
        ctx.select(current.id);
        ctx.setTool("select");
      },
    );
  }

  private build(ctx: ToolContext, pageIndex: number, x0: number, y0: number, x1: number, y1: number): Annotation {
    const id = ctx.session.newId();
    const o = ctx.options;
    if (this.kind === "line" || this.kind === "arrow") {
      return { id, page: pageIndex, type: this.kind, x1: x0, y1: y0, x2: x1, y2: y1, color: o.color, width: o.width };
    }
    const r = normalizeRect(x0, y0, x1, y1);
    if (this.kind === "whiteout") return { id, page: pageIndex, type: "whiteout", ...r, stroke: "#ffffff", fill: "#ffffff", width: 0 };
    return { id, page: pageIndex, type: this.kind, ...r, stroke: o.color, fill: o.fill ? o.color : null, width: o.width };
  }

  private isBigEnough(a: Annotation): boolean {
    if (a.type === "line" || a.type === "arrow") return Math.hypot(a.x2 - a.x1, a.y2 - a.y1) > 4;
    return "w" in a && a.w > 3 && a.h > 3;
  }
}

/** Freehand pen. */
export class InkTool implements Tool {
  readonly id = "ink" as const;
  readonly label = "Pen (freehand)";
  readonly icon = "pen";
  readonly shortcut = "P";
  readonly cursor = "crosshair";
  readonly capturesPointer = true;

  pointerDown(ctx: ToolContext, page: PageView, e: PointerEvent): void {
    e.preventDefault();
    const stroke: Point[] = [page.pointFromEvent(e)];
    const draft = (): Annotation => ({ id: "draft", page: page.index, type: "ink", strokes: [stroke], color: ctx.options.color, width: ctx.options.width });
    page.draftGroup.replaceChildren(renderAnnotation(draft()));
    trackDrag(
      (ev) => {
        const p = page.pointFromEvent(ev);
        const last = stroke[stroke.length - 1]!;
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.8) return;
        stroke.push(p);
        page.draftGroup.replaceChildren(renderAnnotation(draft()));
      },
      () => {
        page.clearDraft();
        ctx.session.add({ ...(draft() as Extract<Annotation, { type: "ink" }>), id: ctx.session.newId() });
      },
    );
  }
}

export const shapeTools = (): ShapeTool[] => (["rect", "ellipse", "line", "arrow", "whiteout"] as ShapeKind[]).map((k) => new ShapeTool(k));
