import { extname } from "../core/path";
import type { FileKind } from "./file";

const MAP: Record<FileKind, string[]> = {
  markdown: ["md", "markdown", "mdown", "mkd", "mdx"],
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif"],
  csv: ["csv", "tsv"],
  html: ["html", "htm"],
  text: ["txt", "log", "text"],
  code: ["json", "jsonc", "js", "mjs", "cjs", "ts", "tsx", "jsx", "rs", "py", "toml", "yaml", "yml", "css", "scss", "xml", "ini", "cfg", "conf", "sh", "ps1", "bat", "c", "h", "cpp", "hpp", "cs", "java", "go", "rb", "php", "sql", "lua", "kt", "swift", "vue", "svelte", "env", "gitignore"],
  unknown: [],
};

/** Mirrors the Rust-side detection so the UI can pick icons without a round trip. */
export function detectKindByName(path: string): FileKind {
  const ext = extname(path);
  for (const [kind, exts] of Object.entries(MAP) as [FileKind, string[]][]) {
    if (exts.includes(ext)) return kind;
  }
  return "unknown";
}
