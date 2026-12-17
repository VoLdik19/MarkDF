import { h } from "../../core/dom";
import { extname } from "../../core/path";
import { openModal } from "../../ui/modal";
import type { AppServices } from "../../services/container";
import type { PickedImage } from "./tools/tool";

const SIGNATURE_KEY = "markdf.signature.v1";

async function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not encode image");
  return new Uint8Array(await blob.arrayBuffer());
}

/** Lets the user choose an image file; returns PNG/JPEG bytes (other formats are converted to PNG). */
export async function pickImageFile(services: AppServices): Promise<PickedImage | null> {
  const [path] = await services.dialogs.pickFiles([{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"] }]);
  if (!path) return null;
  const bytes = await services.files.readBytes(path);
  const ext = extname(path);
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: ext === "svg" ? "image/svg+xml" : undefined }));
  const native = ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : null;
  if (native) return { data: bytes, mime: native, width: bitmap.width, height: bitmap.height };
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return { data: await canvasToPng(canvas), mime: "image/png", width: bitmap.width, height: bitmap.height };
}

/** Modal with a drawing pad; returns a tightly-cropped transparent PNG of the signature. */
export function drawSignature(): Promise<PickedImage | null> {
  return new Promise((resolve) => {
    const W = 520;
    const H = 200;
    const canvas = h("canvas", { class: "sig-canvas", width: W * 2, height: H * 2 });
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(2, 2);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
    let drawing = false;
    let dirty = false;
    const pos = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    canvas.addEventListener("pointerdown", (e) => {
      drawing = true;
      dirty = true;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.01, y);
      ctx.stroke();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const [x, y] = pos(e);
      ctx.lineTo(x, y);
      ctx.stroke();
    });
    canvas.addEventListener("pointerup", () => (drawing = false));

    const saved = localStorage.getItem(SIGNATURE_KEY);
    let handle: ReturnType<typeof openModal>;
    const done = (v: PickedImage | null) => {
      handle.close();
      resolve(v);
    };
    const useDrawn = async () => {
      if (!dirty) return done(null);
      const { width, height } = canvas;
      const data = ctx.getImageData(0, 0, width, height);
      // The context is scaled by 2, but getImageData works in device pixels.
      let minX = width, minY = height, maxX = 0, maxY = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (data.data[(y * width + x) * 4 + 3]! > 8) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
      }
      if (maxX <= minX) return done(null);
      const pad = 6;
      const cw = maxX - minX + 1 + pad * 2;
      const ch = maxY - minY + 1 + pad * 2;
      const out = document.createElement("canvas");
      out.width = cw;
      out.height = ch;
      out.getContext("2d")!.drawImage(canvas, minX - pad, minY - pad, cw, ch, 0, 0, cw, ch);
      const bytes = await canvasToPng(out);
      try {
        localStorage.setItem(SIGNATURE_KEY, out.toDataURL("image/png"));
      } catch { /* storage full: ignore */ }
      done({ data: bytes, mime: "image/png", width: cw, height: ch });
    };
    const useSaved = async () => {
      if (!saved) return;
      const blob = await (await fetch(saved)).blob();
      const bmp = await createImageBitmap(blob);
      done({ data: new Uint8Array(await blob.arrayBuffer()), mime: "image/png", width: bmp.width, height: bmp.height });
    };

    const content = h(
      "div",
      { class: "modal-content" },
      h("h2", { class: "modal-title" }, "Draw your signature"),
      h("p", { class: "modal-text" }, "Sign inside the box using the mouse, pen or touch."),
      canvas,
      h(
        "div",
        { class: "modal-actions" },
        h("button", { class: "btn", onclick: () => { ctx.clearRect(0, 0, W, H); dirty = false; } }, "Clear"),
        saved ? h("button", { class: "btn", onclick: () => void useSaved() }, "Use saved signature") : null,
        h("button", { class: "btn", onclick: () => done(null) }, "Cancel"),
        h("button", { class: "btn btn-primary", onclick: () => void useDrawn() }, "Use signature"),
      ),
    );
    handle = openModal(content, () => done(null));
  });
}
