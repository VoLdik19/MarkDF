import type { PdfEditSession } from "../edit-session";
import type { TextAnnotation } from "../model";
import type { PageView } from "../page-view";

export type ToolId = "select" | "highlight" | "text" | "rect" | "ellipse" | "line" | "arrow" | "ink" | "whiteout" | "image" | "signature";

export interface ToolOptions {
  color: string;
  highlightColor: string;
  width: number;
  fontSize: number;
  bold: boolean;
  fill: boolean;
  cover: boolean;
}

export const DEFAULT_TOOL_OPTIONS: ToolOptions = {
  color: "#e11d48",
  highlightColor: "#facc15",
  width: 2,
  fontSize: 14,
  bold: false,
  fill: false,
  cover: false,
};

export interface PickedImage {
  data: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
}

/** Everything a tool may use; supplied by the PDF viewer. */
export interface ToolContext {
  readonly session: PdfEditSession;
  readonly options: ToolOptions;
  readonly selectedId: string | null;
  select(id: string | null): void;
  editText(page: PageView, x: number, y: number, existing?: TextAnnotation): void;
  /** Replaces a piece of the PDF's own text: covers it and opens an editor with the same words. */
  replaceOriginalText(page: PageView, span: HTMLElement): void;
  pickImage(): Promise<PickedImage | null>;
  pickSignature(): Promise<PickedImage | null>;
  setTool(id: ToolId): void;
}

export interface Tool {
  readonly id: ToolId;
  readonly label: string;
  readonly icon: string;
  readonly shortcut?: string;
  readonly cursor: string;
  /** True when the tool needs the SVG overlay to receive pointer events (drawing tools). */
  readonly capturesPointer: boolean;
  onActivate?(ctx: ToolContext): void | Promise<void>;
  onDeactivate?(): void;
  pointerDown(ctx: ToolContext, page: PageView, e: PointerEvent): void;
}

/** Runs `move`/`up` on the window for the duration of a drag, then cleans up. */
export function trackDrag(move: (e: PointerEvent) => void, up: (e: PointerEvent) => void): void {
  const onMove = (e: PointerEvent) => move(e);
  const finish = (e: PointerEvent) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    up(e);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}
