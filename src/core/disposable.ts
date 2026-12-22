/** Collects cleanup callbacks and runs them once. */
export class DisposableBag {
  private items: Array<() => void> = [];

  add(fn: () => void): void {
    this.items.push(fn);
  }

  dispose(): void {
    const items = this.items;
    this.items = [];
    for (const fn of items.reverse()) {
      try {
        fn();
      } catch (e) {
        console.error("dispose failed", e);
      }
    }
  }
}
