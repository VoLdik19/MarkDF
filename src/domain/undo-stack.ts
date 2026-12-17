/** Generic snapshot-based undo/redo. Snapshots should be treated as immutable. */
export class UndoStack<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(
    private current: T,
    private readonly limit = 100,
  ) {}

  get value(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Records a new state, discarding any redo history. */
  push(next: T): void {
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.current = next;
    this.future = [];
  }

  undo(): T | undefined {
    const previous = this.past.pop();
    if (previous === undefined) return undefined;
    this.future.push(this.current);
    this.current = previous;
    return previous;
  }

  redo(): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.past.push(this.current);
    this.current = next;
    return next;
  }

  /** Swaps the current value without recording history (for live drags). */
  replaceCurrent(next: T): void {
    this.current = next;
  }

  /** Records `previous` as an undo step (pairs with replaceCurrent after a drag). */
  pushPast(previous: T): void {
    this.past.push(previous);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  reset(value: T): void {
    this.past = [];
    this.future = [];
    this.current = value;
  }
}
