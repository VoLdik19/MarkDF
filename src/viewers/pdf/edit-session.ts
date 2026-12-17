import { Emitter } from "../../core/emitter";
import { uid } from "../../core/timing";
import { UndoStack } from "../../domain/undo-stack";
import type { Annotation } from "./model";

export interface PdfState {
  readonly bytes: Uint8Array;
  readonly annotations: readonly Annotation[];
}

type Events = { change: void };

/**
 * The editable state of one PDF: current file bytes + pending annotations, with undo/redo.
 * Page operations replace the bytes (and clear annotations, which are flattened first).
 */
export class PdfEditSession {
  readonly events = new Emitter<Events>();
  private stack: UndoStack<PdfState>;
  private saved: PdfState;
  private transientBase: PdfState | null = null;

  constructor(bytes: Uint8Array) {
    const initial: PdfState = { bytes, annotations: [] };
    this.stack = new UndoStack(initial, 200);
    this.saved = initial;
  }

  get bytes(): Uint8Array {
    return this.stack.value.bytes;
  }

  get annotations(): readonly Annotation[] {
    return this.stack.value.annotations;
  }

  get dirty(): boolean {
    return this.stack.value !== this.saved;
  }

  get canUndo(): boolean {
    return this.stack.canUndo;
  }

  get canRedo(): boolean {
    return this.stack.canRedo;
  }

  get(id: string): Annotation | undefined {
    return this.annotations.find((a) => a.id === id);
  }

  forPage(page: number): Annotation[] {
    return this.annotations.filter((a) => a.page === page);
  }

  private emit(): void {
    this.events.emit("change", undefined);
  }

  newId(): string {
    return uid("an");
  }

  add(annotation: Annotation): void {
    this.stack.push({ bytes: this.bytes, annotations: [...this.annotations, annotation] });
    this.emit();
  }

  /** Adds several annotations as one undo step. */
  addMany(list: Annotation[]): void {
    this.stack.push({ bytes: this.bytes, annotations: [...this.annotations, ...list] });
    this.emit();
  }

  update(id: string, patch: Partial<Annotation>): void {
    this.stack.push({ bytes: this.bytes, annotations: this.annotations.map((a) => (a.id === id ? ({ ...a, ...patch } as Annotation) : a)) });
    this.emit();
  }

  remove(id: string): void {
    if (!this.get(id)) return;
    this.stack.push({ bytes: this.bytes, annotations: this.annotations.filter((a) => a.id !== id) });
    this.emit();
  }

  // ---- live (drag) edits: one undo step for the whole gesture ----

  beginTransient(): void {
    this.transientBase = this.stack.value;
  }

  setTransient(id: string, next: Annotation): void {
    if (!this.transientBase) return;
    this.stack.replaceCurrent({ bytes: this.bytes, annotations: this.annotations.map((a) => (a.id === id ? next : a)) });
    this.emit();
  }

  endTransient(): void {
    const base = this.transientBase;
    this.transientBase = null;
    if (base && base !== this.stack.value) this.stack.pushPast(base);
    this.emit();
  }

  // ---- history ----

  undo(): void {
    if (this.stack.undo()) this.emit();
  }

  redo(): void {
    if (this.stack.redo()) this.emit();
  }

  /** Replaces the file bytes (after a page operation or flatten). Counts as one undo step. */
  replaceBytes(bytes: Uint8Array): void {
    this.stack.push({ bytes, annotations: [] });
    this.emit();
  }

  /** After writing to disk: the given bytes become the clean baseline. */
  markSaved(bytes: Uint8Array): void {
    const clean: PdfState = { bytes, annotations: [] };
    this.stack.reset(clean);
    this.saved = clean;
    this.emit();
  }
}
