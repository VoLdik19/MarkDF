import { h, replaceChildren } from "../../core/dom";
import { basename, dirname } from "../../core/path";
import { iconForKind, icon } from "../../ui/icons";
import { detectKindByName } from "../../domain/kinds";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";

/** The "new tab" page: quick actions and recent files. */
export class StartPage implements Viewer {
  readonly element = h("div", { class: "viewer page start-page" });
  private recentHost = h("div", { class: "recent-list" });

  constructor(private host: ViewerHost) {}

  async load(): Promise<void> {
    const run = (id: string) => () => void this.host.services.commands.execute(id);
    this.element.append(
      h(
        "div",
        { class: "start-inner" },
        h("div", { class: "start-hero" }, h("img", { class: "start-logo", src: "/app-icon.png", alt: "" }), h("div", null, h("h1", null, "MarkDF"), h("p", null, "Markdown, PDF and more — in tabs."))),
        h(
          "div",
          { class: "start-actions" },
          this.action("folder-open", "Open file", "Ctrl+O", run("file.open")),
          this.action("panel-left", "Open folder", "Ctrl+Shift+O", run("folder.open")),
          this.action("file-plus", "New Markdown file", "Ctrl+N", run("file.newMarkdown")),
          this.action("settings", "Settings", "Ctrl+,", run("app.settings")),
        ),
        h("h2", { class: "start-heading" }, "Recent"),
        this.recentHost,
        h("p", { class: "start-hint" }, "Tip: drag files onto the window to open them. Press Ctrl+Shift+P for the command palette."),
      ),
    );
    await this.refreshRecent();
  }

  private action(iconName: string, label: string, shortcut: string, onClick: () => void): HTMLElement {
    return h("button", { class: "start-action", onclick: onClick }, icon(iconName, 20), h("span", { class: "start-action-label" }, label), h("kbd", null, shortcut));
  }

  private async refreshRecent(): Promise<void> {
    const list = await this.host.services.recent.list();
    if (list.length === 0) {
      replaceChildren(this.recentHost, h("div", { class: "side-empty" }, "No recent files yet."));
      return;
    }
    replaceChildren(
      this.recentHost,
      ...list.slice(0, 12).map((path) =>
        h(
          "button",
          { class: "recent-item", title: path, onclick: () => void this.open(path) },
          icon(iconForKind(detectKindByName(path)), 18),
          h("span", { class: "recent-name" }, basename(path)),
          h("span", { class: "recent-dir" }, dirname(path)),
        ),
      ),
    );
  }

  private async open(path: string): Promise<void> {
    try {
      await this.host.openPath(path);
    } catch (e) {
      this.host.services.notifier.toast((e as Error).message, "error");
      await this.host.services.recent.remove(path);
      await this.refreshRecent();
    }
  }

  onShow(): void {
    this.host.setStatus([]);
    void this.refreshRecent();
  }

  isDirty = () => false;
  save = async () => true;
  dispose(): void {}
}

export const startPageFactory: ViewerFactory = {
  id: "start",
  label: "Start page",
  pages: ["start"],
  create: (_tab, host) => new StartPage(host),
};
