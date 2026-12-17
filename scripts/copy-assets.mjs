// Copies runtime assets pdf.js needs (fonts, cmaps, wasm decoders) and the app icon into public/.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pdfjs = join(root, "node_modules", "pdfjs-dist");
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  const from = join(pdfjs, dir);
  if (existsSync(from)) cpSync(from, join(root, "public", "pdfjs", dir), { recursive: true });
}
mkdirSync(join(root, "public"), { recursive: true });
cpSync(join(root, "src-tauri", "icons", "128x128@2x.png"), join(root, "public", "app-icon.png"));
console.log("assets copied");
