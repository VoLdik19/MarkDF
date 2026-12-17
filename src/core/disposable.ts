/** Collects cleanup callbacks and runs them once. */
export class DisposableBag {
  private items: Array<() => void> = [];

  add(fn: () => void): void {
    this.items.push(fn);
  }

  listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement | Window | Document,
    type: K | string,
    handler: (e: never) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler as EventListener, options);
    this.add(() => target.removeEventListener(type, handler as EventListener, options));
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
