import { bytesToBlobUrl, mimeFor } from "../../core/mime";
import { isUrl, resolveRelative } from "../../core/path";
import type { FileService } from "../../services/types";

/** Loads `<img data-local-src>` files from disk into blob URLs (cached per path). */
export class LocalImageLoader {
  private cache = new Map<string, string>();

  constructor(
    private files: FileService,
    private baseFile: () => string,
  ) {}

  async resolveAll(root: HTMLElement): Promise<void> {
    const imgs = [...root.querySelectorAll<HTMLImageElement>("img[data-local-src]")];
    await Promise.all(imgs.map((img) => this.resolveOne(img)));
  }

  private async resolveOne(img: HTMLImageElement): Promise<void> {
    const rel = img.getAttribute("data-local-src")!;
    if (isUrl(rel)) return;
    const path = resolveRelative(this.baseFile(), rel);
    let url = this.cache.get(path);
    if (!url) {
      try {
        url = bytesToBlobUrl(await this.files.readBytes(path), mimeFor(path));
        this.cache.set(path, url);
      } catch {
        img.classList.add("img-missing");
        img.title = `Image not found: ${rel}`;
        return;
      }
    }
    img.src = url;
  }

  dispose(): void {
    for (const url of this.cache.values()) URL.revokeObjectURL(url);
    this.cache.clear();
  }
}
