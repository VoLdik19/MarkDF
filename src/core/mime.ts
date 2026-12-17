import { extname } from "./path";

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  avif: "image/avif",
  pdf: "application/pdf",
};

export function mimeFor(path: string): string {
  return MIME[extname(path)] ?? "application/octet-stream";
}

export function bytesToBlobUrl(bytes: Uint8Array, mime: string): string {
  // Copy into a fresh ArrayBuffer-backed array so Blob typing is satisfied.
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
}

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}
