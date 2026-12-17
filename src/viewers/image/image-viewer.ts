import { h } from "../../core/dom";
import { DisposableBag } from "../../core/disposable";
import { formatBytes } from "../../core/format";
import { bytesToBlobUrl, mimeFor } from "../../core/mime";
import { clamp } from "../../core/timing";
import type { Command } from "../../commands/registry";
import type { Tab } from "../../domain/tab";
import { setActive, spacer, toolButton, toolSeparator, toolbar } from "../shared/toolbar";
import type { Viewer, ViewerFactory, ViewerHost } from "../viewer";

type Background = "checker" | "dark" | "light";
const BACKGROUNDS: Background[] = ["checker", "dark", "light"];

export class ImageViewer implements Viewer {
  readonly element = h("div", { class: "viewer image-viewer" });
  private stage = h("div", { class: "image-stage", "data-bg": "checker" });
  private img = h("img", { class: "image-el", draggable: false, alt: "" });
  private url?: string;
  private bag = new DisposableBag();
  private scale = 1;
  private rotation = 0;
  private tx = 0;
  private ty = 0;
  private fit = true;
  private bg: Background = "checker";
  private size = 0;
  private fitBtn?: HTMLButtonElement;

  constructor(
    private tab: Tab,
    private host: ViewerHost,
  ) {}

  async load(): Promise<void> {
    const bytes = await this.host.services.files.readBytes(this.tab.path!);
    this.size = bytes.length;
    this.url = bytesToBlobUrl(bytes, mimeFor(this.tab.path!));
    await new Promise<void>((resolve, reject) => {
      this.img.onload = () => resolve();
      this.img.onerror = () => reject(new Error("This image could not be decoded."));
      this.img.src = this.url!;
    });
    this.buildUi();
    this.fitToView();
  }

  private buildUi(): void {
    this.fitBtn = toolButton({ icon: "expand", title: "Fit to window (F)", label: "Fit", onClick: () => this.fitToView() });
    this.element.append(
      toolbar(
        toolButton({ icon: "zoom-out", title: "Zoom out (Ctrl+-)", onClick: () => this.zoomBy(1 / 1.25) }),
        toolButton({ icon: "zoom-in", title: "Zoom in (Ctrl+=)", onClick: () => this.zoomBy(1.25) }),
        this.fitBtn,
        toolButton({ icon: "maximize", title: "Actual size (Ctrl+0)", label: "100%", onClick: () => this.actualSize() }),
        toolSeparator(),
        toolButton({ icon: "rotate-ccw", title: "Rotate left", onClick: () => this.rotate(-90) }),
        toolButton({ icon: "rotate-cw", title: "Rotate right", onClick: () => this.rotate(90) }),
        toolSeparator(),
        toolButton({ icon: "image", title: "Cycle background", label: "Background", onClick: () => this.cycleBackground() }),
        spacer(),
        toolButton({ icon: "folder", title: "Show in folder", label: "Show in folder", onClick: () => void this.host.services.shell.reveal(this.tab.path!) }),
      ),
      this.stage,
    );
    this.stage.appendChild(this.img);
    this.wirePointer();
    const ro = new ResizeObserver(() => this.fit && this.fitToView());
    ro.observe(this.stage);
    this.bag.add(() => ro.disconnect());
  }

  private wirePointer(): void {
    this.stage.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = this.stage.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      this.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, cx, cy);
    }, { passive: false });

    let drag: { x: number; y: number; tx: number; ty: number } | null = null;
    this.stage.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty };
      this.stage.setPointerCapture(e.pointerId);
      this.stage.classList.add("grabbing");
    });
    this.stage.addEventListener("pointermove", (e) => {
      if (!drag) return;
      this.tx = drag.tx + e.clientX - drag.x;
      this.ty = drag.ty + e.clientY - drag.y;
      this.fit = false;
      this.applyTransform();
    });
    const end = () => { drag = null; this.stage.classList.remove("grabbing"); };
    this.stage.addEventListener("pointerup", end);
    this.stage.addEventListener("pointercancel", end);
    this.stage.addEventListener("dblclick", () => (this.fit ? this.actualSize() : this.fitToView()));
  }

  private get rotatedSize(): { w: number; h: number } {
    const swap = Math.abs(this.rotation) % 180 === 90;
    return { w: swap ? this.img.naturalHeight : this.img.naturalWidth, h: swap ? this.img.naturalWidth : this.img.naturalHeight };
  }

  private fitToView(): void {
    const { w, h: ih } = this.rotatedSize;
    const rect = this.stage.getBoundingClientRect();
    if (!w || !ih || !rect.width) return;
    this.scale = Math.min(1, Math.min((rect.width - 32) / w, (rect.height - 32) / ih));
    this.tx = 0;
    this.ty = 0;
    this.fit = true;
    this.applyTransform();
  }

  private actualSize(): void {
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.fit = false;
    this.applyTransform();
  }

  private zoomBy(factor: number, cx = 0, cy = 0): void {
    const next = clamp(this.scale * factor, 0.02, 32);
    const k = next / this.scale;
    this.tx = cx - (cx - this.tx) * k;
    this.ty = cy - (cy - this.ty) * k;
    this.scale = next;
    this.fit = false;
    this.applyTransform();
  }

  private rotate(delta: number): void {
    this.rotation = (this.rotation + delta + 360) % 360;
    this.fitToView();
  }

  private cycleBackground(): void {
    this.bg = BACKGROUNDS[(BACKGROUNDS.indexOf(this.bg) + 1) % BACKGROUNDS.length]!;
    this.stage.dataset.bg = this.bg;
  }

  private applyTransform(): void {
    this.img.style.transform = `translate(calc(-50% + ${this.tx}px), calc(-50% + ${this.ty}px)) rotate(${this.rotation}deg) scale(${this.scale})`;
    if (this.fitBtn) setActive(this.fitBtn, this.fit);
    this.updateStatus();
  }

  private updateStatus(): void {
    this.host.setStatus([
      { text: `${this.img.naturalWidth} × ${this.img.naturalHeight}px` },
      { text: formatBytes(this.size) },
      { text: `${Math.round(this.scale * 100)}%` },
    ]);
  }

  isDirty = () => false;
  save = async () => true;

  async reload(): Promise<void> {
    if (this.url) URL.revokeObjectURL(this.url);
    const bytes = await this.host.services.files.readBytes(this.tab.path!);
    this.size = bytes.length;
    this.url = bytesToBlobUrl(bytes, mimeFor(this.tab.path!));
    this.img.src = this.url;
  }

  onShow(): void {
    this.updateStatus();
    if (this.fit) requestAnimationFrame(() => this.fitToView());
  }

  commands(): Command[] {
    return [
      { id: "image.zoomIn", title: "Image: zoom in", category: "Image", keybinding: "Ctrl+=", hidden: true, run: () => this.zoomBy(1.25) },
      { id: "image.zoomOut", title: "Image: zoom out", category: "Image", keybinding: "Ctrl+-", hidden: true, run: () => this.zoomBy(1 / 1.25) },
      { id: "image.actual", title: "Image: actual size", category: "Image", keybinding: "Ctrl+0", run: () => this.actualSize() },
      { id: "image.fit", title: "Image: fit to window", category: "Image", keybinding: "F", inEditable: false, run: () => this.fitToView() },
      { id: "image.rotate", title: "Image: rotate right", category: "Image", keybinding: "R", inEditable: false, run: () => this.rotate(90) },
    ];
  }

  dispose(): void {
    this.bag.dispose();
    if (this.url) URL.revokeObjectURL(this.url);
  }
}

export const imageViewerFactory: ViewerFactory = {
  id: "image",
  label: "Image",
  kinds: ["image"],
  create: (tab, host) => new ImageViewer(tab, host),
};
