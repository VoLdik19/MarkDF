import type { Tab } from "../domain/tab";
import type { ViewerFactory } from "./viewer";

export class ViewerRegistry {
  private factories: ViewerFactory[] = [];

  register(factory: ViewerFactory): this {
    this.factories.push(factory);
    return this;
  }

  resolve(tab: Pick<Tab, "kind" | "page">): ViewerFactory | undefined {
    if (tab.page) return this.factories.find((f) => f.pages?.includes(tab.page!));
    return this.factories.find((f) => f.kinds?.includes(tab.kind as never));
  }

  all(): readonly ViewerFactory[] {
    return this.factories;
  }
}
