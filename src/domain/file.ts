export type FileKind = "markdown" | "pdf" | "image" | "csv" | "html" | "code" | "text" | "unknown";

export interface FileInfo {
  path: string;
  name: string;
  dir: string;
  ext: string;
  kind: FileKind;
  size: number;
  modified_ms: number;
}

export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  kind: FileKind;
}

/** Extensions offered in the "Open" dialog. */
export const OPEN_FILTERS = [
  { name: "All supported", extensions: ["md", "markdown", "pdf", "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "csv", "tsv", "html", "htm", "txt", "log", "json", "yaml", "yml", "toml", "xml", "js", "ts", "css", "rs", "py"] },
  { name: "Markdown", extensions: ["md", "markdown"] },
  { name: "PDF", extensions: ["pdf"] },
  { name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif"] },
  { name: "All files", extensions: ["*"] },
];
